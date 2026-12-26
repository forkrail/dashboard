/*
 * What the whole account used each day this month of each kind a free
 * allowance covers, and what it was charged, from its own bill (Cost
 * Explorer), for lib/allowances.ts to work out these projects' share; and the
 * tax the bill adds, for the usage page's tax line.
 *
 * The tax is booked on the month's first day and estimated again as the month
 * goes, so it isn't kept by day: each reading asks the month's usage and tax
 * again, a second call.
 *
 * Only whole days are read: the bill's latest day keeps filling for about a
 * day after it ends, so the days counted end a day before now. A whole day
 * doesn't change, so each is read once and kept in the dashboard's table; a
 * call costs $0.01, and there's about one a day, made by whichever of the
 * dashboard's environments asks first once another day is whole.
 */

import { CostExplorerClient, GetCostAndUsageCommand } from '@aws-sdk/client-cost-explorer'

import type { AccountUse } from '../lib/allowances.ts'
import { cachedBy, client } from './aws.ts'
import * as web from './web-table.ts'

const DAY = 86_400_000
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10)

/** The bill's names for each allowance's kind, and the factor to its unit. */
const KINDS: Record<string, { match: (service: string, type: string) => boolean; scale?: number }> = {
  // Every region's, both architectures'; not Lambda@Edge's, storage or provisioned time, which aren't covered.
  'function-time': { match: (s, t) => s === 'AWS Lambda' && /(^|-)Lambda-GB-Second(-ARM)?$/.test(t), scale: 1 / 3600 },
  invocations: { match: (s, t) => s === 'AWS Lambda' && /(^|-)Request(-ARM)?$/.test(t) },
  // Out to the internet from every service but the CDN, which has an allowance of its own.
  transfer: { match: (s, t) => t.endsWith('DataTransfer-Out-Bytes') && s !== 'Amazon CloudFront' },
  machines: { match: (_s, t) => t.endsWith('BoxUsage:t4g.small') },
  alarms: { match: (s, t) => s === 'AmazonCloudWatch' && t.endsWith('CW:AlarmMonitorUsage') },
  metrics: { match: (s, t) => s === 'AmazonCloudWatch' && t.endsWith('CW:MetricMonitorUsage') },
  'health-checks': { match: (s, t) => s === 'Amazon Route 53' && t === 'Health-Check-AWS' },
  'database-storage': { match: (s, t) => s === 'Amazon DynamoDB' && /(^|-)TimedStorage-ByteHrs$/.test(t) },
  'cdn-transfer': { match: (s, t) => s === 'Amazon CloudFront' && t.endsWith('DataTransfer-Out-Bytes') },
  'cdn-requests': { match: (s, t) => s === 'Amazon CloudFront' && /Requests-(Tier1|Tier2-HTTPS)$/.test(t) },
  'cdn-functions': { match: (s, t) => s === 'Amazon CloudFront' && t.endsWith('Executions-CloudFrontFunctions') },
  'queue-requests': { match: (s, t) => s === 'Amazon Simple Queue Service' && /Requests/.test(t) },
  schedules: { match: (s, t) => /EventBridge|CloudWatch Events/.test(s) && /ScheduledInvocation/i.test(t) },
  'key-requests': { match: (s, t) => s === 'AWS Key Management Service' && t.endsWith('KMS-Requests') },
  'own-logs': { match: (s, t) => s === 'AmazonCloudWatch' && t.endsWith('DataProcessing-Bytes') },
}
/** Goes up when a kind is added above: days read before it don't have it, so the month is read again, once. */
const READING = 2

type Days = AccountUse['days']

/** One question to the bill: AWS charges $0.01 for each, answered or paged. */
async function ask(input: ConstructorParameters<typeof GetCostAndUsageCommand>[0]) {
  // Cost Explorer has one endpoint, in us-east-1, whatever the install's home region.
  const res = await client(CostExplorerClient, 'us-east-1').send(new GetCostAndUsageCommand(input))
  const now = Date.now()
  const today = ymd(now)
  await web.add(web.keys.billQuestions(today.slice(0, 7)), `d${today.slice(8)}`, 1, web.ttl(now + 400 * DAY)).catch(() => {})
  return res
}

/** The questions asked, by day (its start), in the months from `from` to `to`; empty when none was counted. */
export async function billQuestions(from: number, to: number): Promise<Map<number, number>> {
  const months: string[] = []
  for (let t = from; t < to; t = Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth() + 1, 1)) months.push(ymd(t).slice(0, 7))
  const out = new Map<number, number>()
  const items = await web.getMany(months.map((m) => web.keys.billQuestions(m)))
  items.forEach((item, i) => {
    for (const [field, n] of Object.entries(item ?? {})) if (/^d\d\d$/.test(field)) out.set(Date.parse(`${months[i]}-${field.slice(1)}T00:00:00Z`), Number(n))
  })
  return out
}

/** Whole days `from` to `through` from the bill, by day, use only (no taxes or credits). */
async function readBill(from: number, through: number): Promise<Days> {
  const days: Days = []
  let token: string | undefined
  do {
    const res = await ask({
      TimePeriod: { Start: ymd(from), End: ymd(through) },
      Granularity: 'DAILY',
      Metrics: ['UsageQuantity', 'UnblendedCost'],
      Filter: { Dimensions: { Key: 'RECORD_TYPE', Values: ['Usage'] } },
      GroupBy: [
        { Type: 'DIMENSION', Key: 'SERVICE' },
        { Type: 'DIMENSION', Key: 'USAGE_TYPE' },
      ],
      NextPageToken: token,
    })
    for (const r of res.ResultsByTime ?? []) {
      const day = Date.parse(`${r.TimePeriod?.Start}T00:00:00Z`)
      let entry = days.find((d) => d.day === day)
      if (!entry) days.push((entry = { day, use: {} }))
      for (const g of r.Groups ?? []) {
        const [service = '', type = ''] = g.Keys ?? []
        for (const [key, kind] of Object.entries(KINDS)) {
          if (!kind.match(service, type)) continue
          const u = (entry.use[key] ??= { quantity: 0, cost: 0 })
          u.quantity += Number(g.Metrics?.UsageQuantity?.Amount ?? 0) * (kind.scale ?? 1)
          u.cost += Number(g.Metrics?.UnblendedCost?.Amount ?? 0)
        }
      }
    }
    token = res.NextPageToken
  } while (token)
  return days
}

/**
 * What the month has been charged for use so far, and the tax on it. The tax
 * is booked on the first day for all the month's use the bill has, the day
 * still filling included, so the use is read to the same end (`until`), not
 * only over whole days.
 */
async function readTax(from: number, until: number): Promise<{ usage: number; tax: number }> {
  const res = await ask({
    TimePeriod: { Start: ymd(from), End: ymd(until) },
    Granularity: 'MONTHLY',
    Metrics: ['UnblendedCost'],
    GroupBy: [{ Type: 'DIMENSION', Key: 'RECORD_TYPE' }],
  })
  const of = (type: string) =>
    (res.ResultsByTime ?? []).reduce((a, r) => a + Number(r.Groups?.find((g) => g.Keys?.[0] === type)?.Metrics?.UnblendedCost?.Amount ?? 0), 0)
  return { usage: of('Usage'), tax: of('Tax') }
}

/** What's kept for a month, if the dashboard's table is there to keep it. */
async function kept(month: string): Promise<AccountUse | null> {
  try {
    const item = await web.get(web.keys.accountUse(month))
    if (!item) return null
    // Days as lib/allowances.ts reads them; anything else (an older reading) is read again.
    const days = Array.isArray(item.days) && item.reading === READING ? (item.days as Days) : []
    return { through: days.length ? Number(item.through) : 0, days, tax: item.tax as AccountUse['tax'] }
  } catch {
    return null
  }
}

const reading = cachedBy(
  60 * 60_000,
  async (key: string): Promise<AccountUse | null> => {
    const [from, through] = key.split('|').map(Number)
    const month = ymd(from).slice(0, 7)
    const was = await kept(month)
    if (was && was.through >= through && was.tax) return was
    try {
      // Only the days not kept yet; the tax every time.
      const start = was && was.through > from ? Math.min(was.through, through) : from
      const monthEnd = Date.UTC(new Date(from).getUTCFullYear(), new Date(from).getUTCMonth() + 1, 1)
      const [fresh, tax] = await Promise.all([start < through ? readBill(start, through) : Promise.resolve([]), readTax(from, Math.min(monthEnd, through + 2 * DAY))])
      const days = [...(was?.days ?? []).filter((d) => d.day < start), ...fresh].sort((a, b) => a.day - b.day)
      const now: AccountUse = { through, days, tax }
      await web.write(web.put({ ...web.keys.accountUse(month), through, days, tax, reading: READING, read_at: Date.now(), ttl: web.ttl(Date.now() + 62 * DAY) })).catch(() => {})
      return now
    } catch {
      // No right to read the bill, or it didn't answer: what's kept if anything, else nothing.
      return was
    }
  },
  60 * 60_000,
)

/**
 * The account's use, day by day, over the whole days so far of the month `at`
 * is in; null when the bill can't be read. Before the month has a whole day,
 * none is known. Always from the month's first day, whatever period is looked
 * at: that's how the days are kept, and what the free use starts from.
 */
export async function accountUse(at: number, now: number): Promise<AccountUse | null> {
  const from = Date.UTC(new Date(at).getUTCFullYear(), new Date(at).getUTCMonth(), 1)
  const through = Math.floor((now - DAY) / DAY) * DAY
  if (through <= from) {
    // No whole day yet: last month's tax stands in for this month's.
    const last = await kept(ymd(from - DAY).slice(0, 7))
    return { through: from, days: [], tax: last?.tax }
  }
  return reading(`${from}|${through}`)
}
