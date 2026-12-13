/*
 * The two parts of the bill that the request logs can't tell us.
 *
 * What's fixed: each machine, its disk and its public address, and the
 * accelerator with its two addresses, priced from what is running (fleet.ts)
 * so the bill follows the account, not a number typed here.
 *
 * What the network counted: the accelerator's own byte counts by where the
 * caller is. A request's log has its body's bytes; the network also carries
 * the headers, the encryption and every connection's handshake, and that is
 * what's billed.
 *
 * Prices are AWS's price list as read in November 2026 (on demand, Linux).
 */

import { CloudWatchClient, DescribeAlarmsCommand, GetMetricStatisticsCommand, ListMetricsCommand } from '@aws-sdk/client-cloudwatch'
import { DescribeTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { KMSClient, ListAliasesCommand } from '@aws-sdk/client-kms'
import { GetFunctionConfigurationCommand, LambdaClient } from '@aws-sdk/client-lambda'
import { GetHealthCheckCommand, Route53Client } from '@aws-sdk/client-route-53'

import { HOME_REGION, cachedBy, client } from './aws.ts'
import { accelerator, machines, regions } from './fleet.ts'
import { storeConfig } from './state-table.ts'
import { table as webTable } from './web-table.ts'

const HOUR = 3_600_000
const GB = 1_073_741_824

/* ── prices ──────────────────────────────────────────────────── */

/** A t4g.small's hour by region; the family's other sizes are multiples of it. */
const SMALL_HOUR: Record<string, number> = {
  'us-east-1': 0.0168,
  'us-east-2': 0.0168,
  'us-west-1': 0.02,
  'us-west-2': 0.0168,
  'ca-central-1': 0.0184,
  'eu-central-1': 0.0192,
  'eu-west-1': 0.0184,
  'eu-west-2': 0.0188,
  'ap-south-1': 0.0112,
  'ap-southeast-1': 0.0212,
  'ap-southeast-2': 0.0212,
  'ap-northeast-1': 0.0216,
  'sa-east-1': 0.0268,
}
const SIZE: Record<string, number> = { nano: 0.25, micro: 0.5, small: 1, medium: 2, large: 4, xlarge: 8, '2xlarge': 16 }

/** A gp3 disk's GB for a month, by region. */
const DISK_GB_MONTH: Record<string, number> = {
  'us-east-1': 0.08,
  'us-east-2': 0.08,
  'us-west-1': 0.096,
  'us-west-2': 0.08,
  'ca-central-1': 0.088,
  'eu-central-1': 0.0952,
  'eu-west-1': 0.088,
  'eu-west-2': 0.0928,
  'ap-south-1': 0.0912,
  'ap-southeast-1': 0.096,
  'ap-southeast-2': 0.096,
  'ap-northeast-1': 0.096,
  'sa-east-1': 0.152,
}

/** A gp3 disk's GB for a month in the region, or null where this table has no figure. */
export function diskGbMonth(region: string): number | null {
  return DISK_GB_MONTH[region] ?? null
}

/** Every public IPv4 address, attached or not, an accelerator's two included. */
const ADDRESS_HOUR = 0.005
const ACCELERATOR_HOUR = 0.025

/** A machine's hour, or null for a type or region this table doesn't have. */
export function machineHour(type: string, region: string): number | null {
  const [family, size] = type.split('.')
  const base = SMALL_HOUR[region]
  return family === 't4g' && base != null && SIZE[size] != null ? base * SIZE[size] : null
}

/**
 * The accelerator's price per GB, by where the routers are (rows) and where
 * the caller came in (columns). Charged on whichever direction carried more.
 */
const NETWORK_GB: Record<string, Record<string, number>> = {
  NA: { NA: 0.015, EU: 0.015, AP: 0.035, IN: 0.035, KR: 0.035, ME: 0.035, SA: 0.04, ZA: 0.079, AU: 0.105 },
  EU: { NA: 0.015, EU: 0.015, AP: 0.033, IN: 0.033, KR: 0.035, ME: 0.035, SA: 0.043, ZA: 0.067, AU: 0.105 },
  AP: { NA: 0.012, EU: 0.043, AP: 0.01, IN: 0.032, KR: 0.058, ME: 0.055, SA: 0.049, ZA: 0.065, AU: 0.08 },
  IN: { NA: 0.025, EU: 0.023, AP: 0.023, IN: 0.023, KR: 0.072, ME: 0.074, SA: 0.057, ZA: 0.058, AU: 0.094 },
  KR: { NA: 0.017, EU: 0.02, AP: 0.043, IN: 0.067, KR: 0.043, ME: 0.05, SA: 0.049, ZA: 0.06, AU: 0.08 },
  ME: { NA: 0.032, EU: 0.029, AP: 0.029, IN: 0.029, KR: 0.047, ME: 0.057, SA: 0.061, ZA: 0.067, AU: 0.082 },
  SA: { NA: 0.032, EU: 0.035, AP: 0.041, IN: 0.059, KR: 0.056, ME: 0.057, SA: 0.024, ZA: 0.067, AU: 0.083 },
  ZA: { NA: 0.043, EU: 0.038, AP: 0.045, IN: 0.058, KR: 0.057, ME: 0.067, SA: 0.071, ZA: 0.01, AU: 0.091 },
  AU: { NA: 0.07, EU: 0.07, AP: 0.074, IN: 0.101, KR: 0.091, ME: 0.084, SA: 0.088, ZA: 0.093, AU: 0.007 },
}
const EDGE_NAME: Record<string, string> = {
  NA: 'North America',
  EU: 'Europe',
  AP: 'Asia Pacific',
  IN: 'India',
  KR: 'South Korea',
  ME: 'Middle East',
  SA: 'South America',
  ZA: 'South Africa',
  AU: 'Australia',
}

/** Which row of the table a region's routers are in. */
function networkSource(region: string) {
  if (region.startsWith('eu-')) return 'EU'
  if (region.startsWith('ap-south-')) return 'IN'
  if (region === 'ap-northeast-2') return 'KR'
  if (region === 'ap-southeast-2' || region === 'ap-southeast-4') return 'AU'
  if (region.startsWith('ap-')) return 'AP'
  if (region.startsWith('sa-')) return 'SA'
  if (region.startsWith('me-') || region.startsWith('il-')) return 'ME'
  if (region.startsWith('af-')) return 'ZA'
  return 'NA'
}

/** A price: cents when it's whole cents, as many decimals as it needs when it's finer. */
const dollars = (v: number) => (Number.isInteger(Math.round(v * 1e6) / 1e4) ? `$${v.toFixed(2)}` : `$${Number(v.toFixed(4))}`)

/* ── what's fixed ────────────────────────────────────────────── */

export type FixedPart = {
  /** The usage item it belongs to: routing, network, logs, upkeep, or other. */
  item: 'routing' | 'network' | 'logs' | 'upkeep' | 'other'
  label: string
  detail: string
  /** The price in words. */
  rate: string
  /** Dollars for a whole month of `daysInMonth` days. */
  monthly: number
  /** When it started costing. */
  since: number
  /**
   * The free allowance it draws on (lib/allowances.ts), if any: how many of the
   * allowance's units a whole month of it is, and one unit's price.
   */
  free?: { key: 'machines' | 'alarms' | 'metrics' | 'health-checks'; perMonth: number; price: number }
}

async function loadFixedParts(daysInMonth: number): Promise<FixedPart[]> {
  const [fleet, acc] = await Promise.all([machines(), accelerator().catch(() => null)])
  const hours = daysInMonth * 24
  const parts: FixedPart[] = []
  for (const m of [...fleet.values()].sort((a, b) => a.launchedAt - b.launchedAt)) {
    const item = m.name === 'forkrail-router' ? 'routing' : m.name === 'forkrail-analytics' ? 'logs' : 'other'
    const what = item === 'routing' ? `Router in ${m.region}` : item === 'logs' ? 'Logs and metrics store' : `${m.name || m.id} in ${m.region}`
    const hour = machineHour(m.type, m.region)
    // A stopped machine keeps its disk, and its address if that's a fixed one.
    // The routers' size has hours free a month while the offer lasts (lib/allowances.ts).
    const free = m.type === 't4g.small' && hour != null ? { key: 'machines' as const, perMonth: hours, price: hour } : undefined
    if (m.state !== 'stopped')
      parts.push({ item, label: what, detail: `Machine, ${m.type}`, rate: hour == null ? 'price not known here' : `${dollars(hour)} an hour`, monthly: (hour ?? 0) * hours, since: m.launchedAt, free })
    if (m.ip) parts.push({ item, label: what, detail: `Public address, ${m.ip}`, rate: `${dollars(ADDRESS_HOUR)} an hour`, monthly: ADDRESS_HOUR * hours, since: m.launchedAt })
    if (m.diskGb) {
      const gb = DISK_GB_MONTH[m.region] ?? DISK_GB_MONTH[HOME_REGION] ?? 0.08
      parts.push({ item, label: what, detail: `Disk, ${m.diskGb} GB`, rate: `${dollars(gb)} per GB a month`, monthly: gb * m.diskGb, since: m.launchedAt })
    }
  }
  if (acc) {
    parts.push({ item: 'network', label: 'Global network', detail: 'Entry points around the world', rate: `${dollars(ACCELERATOR_HOUR)} an hour`, monthly: ACCELERATOR_HOUR * hours, since: acc.createdAt })
    for (const ip of acc.ips)
      parts.push({ item: 'network', label: 'Global network', detail: `Public address, ${ip}`, rate: `${dollars(ADDRESS_HOUR)} an hour`, monthly: ADDRESS_HOUR * hours, since: acc.createdAt })
  }
  return [...parts, ...(await upkeepParts().catch(() => []))]
}

const fixedCached = cachedBy(10 * 60_000, (daysInMonth: string) => loadFixedParts(Number(daysInMonth)), 60 * 60_000)

/** Everything that costs the same whatever the traffic, one line each. */
export function fixedParts(daysInMonth: number): Promise<FixedPart[]> {
  return fixedCached(String(daysInMonth))
}

/* ── what the network counted ────────────────────────────────── */

export type NetworkHour = {
  /** The hour's start. */
  t: number
  /** Bytes sent out to callers, and received from them, every destination together. */
  out: number
  in: number
  /** What the hour is billed for: by destination, the direction that carried more. */
  billed: number
  usd: number
}

export type NetworkTraffic = {
  hours: NetworkHour[]
  /** Month to date by where callers came in, the costliest first. */
  edges: { edge: string; name: string; bytes: number; usd: number; perGb: number }[]
}

async function edgeSums(id: string, metric: 'ProcessedBytesOut' | 'ProcessedBytesIn', edge: string, from: number, to: number, period = 3600) {
  // The accelerator's metrics are in us-west-2, wherever its routers are.
  const res = await client(CloudWatchClient, 'us-west-2').send(
    new GetMetricStatisticsCommand({
      Namespace: 'AWS/GlobalAccelerator',
      MetricName: metric,
      Dimensions: [
        { Name: 'Accelerator', Value: id },
        { Name: 'DestinationEdge', Value: edge },
      ],
      StartTime: new Date(from),
      EndTime: new Date(to),
      Period: period,
      Statistics: ['Sum'],
    }),
  )
  return new Map((res.Datapoints ?? []).map((d) => [d.Timestamp?.getTime() ?? 0, d.Sum ?? 0]))
}

/**
 * The accelerator's traffic since `from`, by the hour. Null when there is no
 * accelerator; an error when its counts can't be read (the caller then falls
 * back to the request logs). The price row is the home region's: CloudWatch
 * doesn't split a destination's bytes by which region's routers sent them.
 */
async function loadNetwork(from: number, until?: number): Promise<NetworkTraffic | null> {
  const acc = await accelerator()
  if (!acc?.id) return null
  const prices = NETWORK_GB[networkSource(HOME_REGION)]
  const nowCeil = Math.ceil(Date.now() / HOUR) * HOUR
  const to = until ? Math.min(Math.ceil(until / HOUR) * HOUR, nowCeil) : nowCeil
  // CloudWatch GetMetricStatistics allows at most 1,440 datapoints per call: step up to daily buckets for spans > 55 days.
  const period = to - from > 55 * 24 * HOUR ? 86_400 : 3600
  const edges = Object.keys(prices)
  const sums = await Promise.all(edges.flatMap((e) => [edgeSums(acc.id, 'ProcessedBytesOut', e, from, to, period), edgeSums(acc.id, 'ProcessedBytesIn', e, from, to, period)]))
  const hours = new Map<number, NetworkHour>()
  const totals = edges.map((edge) => ({ edge, name: EDGE_NAME[edge] ?? edge, bytes: 0, usd: 0, perGb: prices[edge] }))
  edges.forEach((edge, k) => {
    const out = sums[2 * k]
    const inn = sums[2 * k + 1]
    for (const t of new Set([...out.keys(), ...inn.keys()])) {
      const o = out.get(t) ?? 0
      const i = inn.get(t) ?? 0
      const billed = Math.max(o, i)
      const usd = (billed / GB) * prices[edge]
      const h = hours.get(t) ?? { t, out: 0, in: 0, billed: 0, usd: 0 }
      h.out += o
      h.in += i
      h.billed += billed
      h.usd += usd
      hours.set(t, h)
      totals[k].bytes += billed
      totals[k].usd += usd
    }
  })
  return {
    hours: [...hours.values()].sort((a, b) => a.t - b.t),
    edges: totals.filter((e) => e.bytes > 0).sort((a, b) => b.usd - a.usd),
  }
}

// The counts trail by a few minutes and a refresh is 18 calls: cache per (from, to) window so switching months never thrashes.
const networkCached = cachedBy(
  10 * 60_000,
  (key: string) => {
    const [from, to] = key.split('|').map(Number)
    return loadNetwork(from, to || undefined)
  },
  60 * 60_000,
)
export function networkTraffic(from: number, to?: number) {
  const endKey = to && to < Date.now() - HOUR ? Math.ceil(to / HOUR) * HOUR : 0
  return networkCached(`${from}|${endKey}`)
}

/* ── builds and the dashboard's actions ──────────────────────── */

/** forkrail's own functions: the builder that builds deployments, and the one behind the dashboard's actions. */
const OWN_FUNCTIONS: [name: string, label: string, detail: string][] = [
  ['forkrail-builder', 'Builds', 'Installing, building and packaging your deployments'],
  // A build that ran out of the builder's memory, and its project's builds after it (builder.yaml `LargeMemorySize`).
  ['forkrail-builder-large', 'Large builds', 'Builds that needed more memory than the builder has'],
  ['forkrail-control', 'Dashboard actions', 'Promote, roll back, redeploy, settings and env vars'],
]
const GB_SECOND = 0.0000133334
const INVOCATION = 0.2 / 1e6
/** Each GB of scratch disk past the first 512 MB, for a second. */
const SCRATCH_GB_SECOND = 0.0000000309

export type OwnFunction = {
  label: string
  detail: string
  memoryGb: number
  /** By the day's start: seconds run, and times started. */
  days: Map<number, { seconds: number; runs: number; usd: number }>
}

async function daily(fn: string, metric: 'Duration' | 'Invocations', from: number, until?: number) {
  const nowCeil = Math.ceil(Date.now() / HOUR) * HOUR
  const end = until ? Math.min(Math.ceil(until / HOUR) * HOUR, nowCeil) : nowCeil
  const res = await client(CloudWatchClient, HOME_REGION).send(
    new GetMetricStatisticsCommand({
      Namespace: 'AWS/Lambda',
      MetricName: metric,
      Dimensions: [{ Name: 'FunctionName', Value: fn }],
      StartTime: new Date(from),
      EndTime: new Date(end),
      Period: 86_400,
      Statistics: ['Sum'],
    }),
  )
  return new Map((res.Datapoints ?? []).map((d) => [d.Timestamp?.getTime() ?? 0, d.Sum ?? 0]))
}

async function loadOwnFunctions(from: number, until?: number): Promise<OwnFunction[]> {
  const lc = client(LambdaClient, HOME_REGION)
  return Promise.all(
    OWN_FUNCTIONS.map(async ([name, label, detail]) => {
      const [conf, ms, runs] = await Promise.all([
        lc.send(new GetFunctionConfigurationCommand({ FunctionName: name })).catch(() => null),
        daily(name, 'Duration', from, until),
        daily(name, 'Invocations', from, until),
      ])
      const memoryGb = (conf?.MemorySize ?? 1024) / 1024
      const scratchGb = Math.max(0, (conf?.EphemeralStorage?.Size ?? 512) - 512) / 1024
      const days = new Map<number, { seconds: number; runs: number; usd: number }>()
      for (const t of new Set([...ms.keys(), ...runs.keys()])) {
        const seconds = (ms.get(t) ?? 0) / 1000
        const n = runs.get(t) ?? 0
        days.set(t, { seconds, runs: n, usd: seconds * (memoryGb * GB_SECOND + scratchGb * SCRATCH_GB_SECOND) + n * INVOCATION })
      }
      return { label, detail, memoryGb, days, missing: !conf && days.size === 0 }
    }),
  ).then((all) => all.filter((f) => !f.missing).map(({ missing: _, ...f }) => f))
}

const ownCached = cachedBy(
  10 * 60_000,
  (key: string) => {
    const [from, to] = key.split('|').map(Number)
    return loadOwnFunctions(from, to || undefined)
  },
  60 * 60_000,
)
export function ownFunctions(from: number, to?: number) {
  const endKey = to && to < Date.now() - HOUR ? Math.ceil(to / HOUR) * HOUR : 0
  return ownCached(`${from}|${endKey}`)
}

/* ── the state table ─────────────────────────────────────────── */

/** DynamoDB on demand (us-east-1): a read unit is up to 4 KB, a write unit up to 1 KB, an index's writes counted too. */
export const READ_UNIT = 0.125 / 1e6
export const WRITE_UNIT = 0.625 / 1e6
export const TABLE_GB_MONTH = 0.25
/** Point-in-time recovery: any second of the last 35 days, by the table's size. */
export const BACKUP_GB_MONTH = 0.2

export type DatabaseUse = {
  table: string
  createdAt: number
  /** By the day's start: read and write units, the table's and its indexes' together, as they're billed. */
  days: Map<number, { reads: number; writes: number }>
  /** What it keeps now, its indexes included (DynamoDB updates this every few hours), and how many records. */
  bytes: number
  records: number
}

/** One table's use. */
async function loadTable(table: string, from: number, until?: number): Promise<DatabaseUse | null> {
  const described = await client(DynamoDBClient, HOME_REGION)
    .send(new DescribeTableCommand({ TableName: table }))
    .catch((e) => {
      // An install that hasn't made its table yet.
      if ((e as { name?: string }).name === 'ResourceNotFoundException') return null
      throw e
    })
  const t = described?.Table
  if (!t) return null
  const indexes = (t.GlobalSecondaryIndexes ?? []).map((i) => i.IndexName ?? '').filter(Boolean)
  const cw = client(CloudWatchClient, HOME_REGION)
  const nowCeil = Math.ceil(Date.now() / HOUR) * HOUR
  const end = until ? Math.min(Math.ceil(until / HOUR) * HOUR, nowCeil) : nowCeil
  const perDay = async (metric: string, index?: string) => {
    const res = await cw.send(
      new GetMetricStatisticsCommand({
        Namespace: 'AWS/DynamoDB',
        MetricName: metric,
        Dimensions: [{ Name: 'TableName', Value: table }, ...(index ? [{ Name: 'GlobalSecondaryIndexName', Value: index }] : [])],
        StartTime: new Date(from),
        EndTime: new Date(end),
        Period: 86_400,
        Statistics: ['Sum'],
      }),
    )
    return res.Datapoints ?? []
  }
  const [reads, writes] = await Promise.all(
    ['ConsumedReadCapacityUnits', 'ConsumedWriteCapacityUnits'].map(async (metric) => (await Promise.all([undefined, ...indexes].map((i) => perDay(metric, i)))).flat()),
  )
  const days = new Map<number, { reads: number; writes: number }>()
  const add = (points: typeof reads, field: 'reads' | 'writes') => {
    for (const p of points) {
      const day = p.Timestamp?.getTime() ?? 0
      const d = days.get(day) ?? { reads: 0, writes: 0 }
      d[field] += p.Sum ?? 0
      days.set(day, d)
    }
  }
  add(reads, 'reads')
  add(writes, 'writes')
  return {
    table,
    createdAt: t.CreationDateTime?.getTime() ?? from,
    days,
    bytes: (t.TableSizeBytes ?? 0) + (t.GlobalSecondaryIndexes ?? []).reduce((a, i) => a + (i.IndexSizeBytes ?? 0), 0),
    records: t.ItemCount ?? 0,
  }
}

/** The state table's use and the dashboard's own (people, sessions, tokens: `web-table.ts`), added up. */
async function loadDatabase(from: number, until?: number): Promise<DatabaseUse | null> {
  const names = [(await storeConfig()).table]
  try {
    names.push(webTable())
  } catch {
    // A dev server still set up for the dashboard's Postgres: its use isn't this install's to show.
  }
  const found = (await Promise.all(names.map((t) => loadTable(t, from, until)))).filter((t): t is DatabaseUse => !!t)
  if (!found.length) return null
  const days = new Map<number, { reads: number; writes: number }>()
  for (const t of found) {
    for (const [day, d] of t.days) {
      const was = days.get(day) ?? { reads: 0, writes: 0 }
      days.set(day, { reads: was.reads + d.reads, writes: was.writes + d.writes })
    }
  }
  return {
    table: found.map((t) => t.table).join(', '),
    createdAt: Math.min(...found.map((t) => t.createdAt)),
    days,
    bytes: found.reduce((a, t) => a + t.bytes, 0),
    records: found.reduce((a, t) => a + t.records, 0),
  }
}

const databaseCached = cachedBy(
  10 * 60_000,
  (key: string) => {
    const [from, to] = key.split('|').map(Number)
    return loadDatabase(from, to || undefined)
  },
  60 * 60_000,
)
/** The tables' reads, writes and size for a period; null when the install has none. */
export function databaseUse(from: number, to?: number) {
  const endKey = to && to < Date.now() - HOUR ? Math.ceil(to / HOUR) * HOUR : 0
  return databaseCached(`${from}|${endKey}`)
}

/* ── keys and monitoring ─────────────────────────────────────── */

/** What each of forkrail's keys encrypts, by its alias. */
const KEY_USE: Record<string, string> = {
  'alias/forkrail-env': 'Key for env var values',
  'alias/forkrail-state': 'Key for the database',
  'alias/forkrail-web': 'Key for the sign-in database',
}

const KEY_MONTH = 1
const ALARM_MONTH = 0.1
const METRIC_MONTH = 0.3
/** A health check of an endpoint in the account, and each extra it has on (HTTPS, latency, string matching, a 10 s interval). */
const CHECK_MONTH = 0.5
const CHECK_OPTION_MONTH = 1

/**
 * The small things with a monthly price: the keys env var values are encrypted
 * under, the alarms that mail the operator, the metrics they watch, and the
 * health check behind one of them. Each is read on its own, so a role that
 * may not list one kind still shows the rest.
 */
export async function upkeepParts(): Promise<FixedPart[]> {
  const month = (v: number) => `${dollars(v)} a month`
  const cw = client(CloudWatchClient, HOME_REGION)
  const [keys, alarms, metrics] = await Promise.all([
    Promise.all(
      (await regions()).map(async (region) => {
        const res = await client(KMSClient, region).send(new ListAliasesCommand({}))
        return (res.Aliases ?? []).filter((a) => a.AliasName?.startsWith('alias/forkrail')).map((a) => ({ region, alias: a.AliasName ?? '', since: a.CreationDate?.getTime() ?? 0 }))
      }),
    )
      .then((list) => list.flat())
      .catch(() => []),
    cw
      .send(new DescribeAlarmsCommand({ AlarmNamePrefix: 'forkrail-' }))
      .then((r) => r.MetricAlarms ?? [])
      .catch(() => []),
    cw
      .send(new ListMetricsCommand({ Namespace: 'forkrail' }))
      .then((r) => r.Metrics ?? [])
      .catch(() => []),
  ])
  const parts: FixedPart[] = []
  for (const k of keys)
    parts.push({ item: 'upkeep', label: 'Encryption keys', detail: `${KEY_USE[k.alias] ?? k.alias}, ${k.region}`, rate: month(KEY_MONTH), monthly: KEY_MONTH, since: k.since })
  for (const a of alarms)
    parts.push({
      item: 'upkeep',
      label: 'Alarms',
      detail: a.AlarmName ?? 'Alarm',
      rate: month(ALARM_MONTH),
      monthly: ALARM_MONTH,
      since: a.AlarmConfigurationUpdatedTimestamp?.getTime() ?? 0,
      free: { key: 'alarms', perMonth: 1, price: ALARM_MONTH },
    })
  for (const m of metrics)
    parts.push({ item: 'upkeep', label: 'Metrics the alarms watch', detail: m.MetricName ?? 'Metric', rate: month(METRIC_MONTH), monthly: METRIC_MONTH, since: 0, free: { key: 'metrics', perMonth: 1, price: METRIC_MONTH } })
  // The health checks are the ones forkrail's alarms watch: the account may have others.
  const r53 = client(Route53Client, 'us-east-1')
  for (const a of alarms) {
    const id = a.Namespace === 'AWS/Route53' ? a.Dimensions?.find((d) => d.Name === 'HealthCheckId')?.Value : undefined
    if (!id) continue
    const c = await r53
      .send(new GetHealthCheckCommand({ HealthCheckId: id }))
      .then((r) => r.HealthCheck?.HealthCheckConfig)
      .catch(() => null)
    if (!c) continue
    const options = [c.Type?.startsWith('HTTPS') && 'HTTPS', c.MeasureLatency && 'latency', c.Type?.endsWith('STR_MATCH') && 'string matching', c.RequestInterval === 10 && 'every 10 s'].filter(
      (o): o is string => !!o,
    )
    const monthly = CHECK_MONTH + options.length * CHECK_OPTION_MONTH
    parts.push({
      item: 'upkeep',
      label: 'Health checks',
      detail: `${c.FullyQualifiedDomainName ?? c.IPAddress ?? id}${options.length ? `, with ${options.join(' and ')}` : ''}`,
      rate: month(monthly),
      monthly,
      since: a.AlarmConfigurationUpdatedTimestamp?.getTime() ?? 0,
      // Only the check itself is free; its extras aren't.
      free: { key: 'health-checks', perMonth: 1, price: CHECK_MONTH },
    })
  }
  // Grouped by kind, in the order above.
  const order = ['Encryption keys', 'Health checks', 'Alarms', 'Metrics the alarms watch']
  return parts.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label))
}
