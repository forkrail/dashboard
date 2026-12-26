/*
 * The lines of the bill, shared by the live data (server/metrics.ts), the
 * sample data and the usage page. They're named for what they do for a
 * project, not for the cloud service underneath: someone reading their bill
 * wants "function duration", not the name of the machine that ran it.
 */

import type { ProjectUsage, Usage, UsageEnv, UsageItem, UsagePeriodQuery, UsageProjectBreakdown, UsageQuery, UsageUnit } from './data/types'

export type UsageItemSpec = Pick<UsageItem, 'key' | 'label' | 'group' | 'fixed' | 'unit' | 'rate' | 'about'> & {
  /** Dollars per unit (GB-hour, invocation, GB), or per month for a fixed item. */
  price: number
}

/** AWS list prices in us-east-1, as checked in November 2026. */
export const USAGE_ITEMS: UsageItemSpec[] = [
  {
    key: 'duration',
    label: 'Function duration',
    group: 'functions',
    fixed: false,
    unit: 'gb-hours',
    rate: '$0.048 per GB-hour',
    about: "How long your functions' workers were open, times their memory size.",
    price: 0.0000133334 * 3600, // Lambda arm64, per GB-second
  },
  {
    key: 'invocations',
    label: 'Function invocations',
    group: 'functions',
    fixed: false,
    unit: 'invocations',
    rate: '$0.20 per million',
    about: 'Each time a worker was started. One worker serves many requests.',
    price: 0.2 / 1e6,
  },
  {
    key: 'builds',
    label: 'Builds and actions',
    group: 'functions',
    fixed: false,
    unit: 'gb-hours',
    rate: '$0.048 per GB-hour',
    about: "forkrail's own functions at work for you: the builder that builds each deployment, and the one that carries out what you do in the dashboard.",
    price: 0.0000133334 * 3600, // the builder and control functions, per GB-second; the live bill adds their starts and scratch disk
  },
  {
    key: 'jobs',
    label: 'Queues and workflows',
    group: 'functions',
    fixed: false,
    unit: 'operations',
    rate: 'From $0.40 per million messages',
    about: 'What your queues and workflows send, keep and read again: messages, the records behind them, and messages due later. The function time they start is in Function duration.',
    price: 1.8 / 1e6, // about three message requests and a record written; the live bill prices each (lib/ledger.ts)
  },
  {
    key: 'transfer',
    label: 'Data transfer',
    group: 'transfer',
    fixed: false,
    unit: 'gb',
    rate: 'From $0.09 per GB, by region',
    about: 'Everything sent out to whoever called your projects, as the network counted it: responses with their headers, encryption and connections.',
    price: 0.09, // internet egress in the US and Europe; the live bill prices each region (server/costs.ts)
  },
  {
    key: 'function-transfer',
    label: 'Sent by your functions',
    group: 'transfer',
    fixed: false,
    unit: 'gb',
    rate: 'From $0.09 per GB, by region',
    about: 'What your functions send out to the internet themselves: the bodies of requests to other APIs, databases and storage elsewhere. What they receive is free.',
    price: 0.09,
  },
  {
    key: 'region-transfer',
    label: 'Between regions',
    group: 'transfer',
    fixed: false,
    unit: 'gb',
    rate: 'From $0.02 per GB',
    about: "Requests and responses passed between two regions' routers, when a function runs in another region than the one its caller came in at, and each deployment's code and files copied to your other regions.",
    price: 0.02,
  },
  {
    key: 'network-transfer',
    label: 'Global network transfer',
    group: 'transfer',
    fixed: false,
    unit: 'gb',
    rate: 'From $0.015 per GB, by where the caller is',
    about: 'The same traffic, carried on the global network to the point nearest each caller. Charged once, for whichever direction carried more, at a price set by where the caller is.',
    price: 0.015, // Global Accelerator DT-Premium, North America and Europe; the live bill prices each destination (server/costs.ts)
  },
  {
    key: 'origin-transfer',
    label: 'Origin transfer',
    group: 'transfer',
    fixed: false,
    unit: 'gb',
    rate: '$0.01 per GB, each way',
    about: 'Everything passing between the routers and your functions, as the routers counted it: requests and responses with their headers and encryption, and what your functions logged and called.',
    price: 0.01, // Lambda ↔ router, each direction
  },
  // The CDN, on an install that has one in front of its routers.
  {
    key: 'cdn-requests',
    label: 'CDN requests',
    group: 'content',
    fixed: false,
    unit: 'requests',
    rate: 'From $1.00 per million, by where the caller is',
    about: 'Requests that came in through the CDN, with the small function that routes each at the edge and the log line it leaves.',
    price: 1.124 / 1e6,
  },
  {
    key: 'cdn-transfer',
    label: 'CDN transfer',
    group: 'content',
    fixed: false,
    unit: 'gb',
    rate: 'From $0.085 per GB, by where the caller is',
    about: 'What the CDN sent to visitors, and the requests it carried on to your projects.',
    price: 0.085,
  },
  // What the routers keep and serve again: pages and answers (ISR and cached responses) and optimized images.
  // Keeping a page costs nothing of its own: it's on the routers' disks, part of their fixed price, and the
  // function time that made it is in Function duration. An optimized image is made by its own function and
  // kept once in storage: each one made has a price; serving it again doesn't.
  {
    key: 'cache-reads',
    label: 'Cache reads',
    group: 'content',
    fixed: false,
    unit: 'requests',
    rate: "No charge: kept on the routers' own disks",
    about: "Pages and answers the routers served from what they kept, fresh or stale, and a build's own pages, so no function ran for them.",
    price: 0,
  },
  {
    key: 'cache-writes',
    label: 'Cache writes',
    group: 'content',
    fixed: false,
    unit: 'requests',
    rate: 'Its function time is in Function duration',
    about: "Pages the cache made again itself: behind a stale page, or for the other region's router. Each is a run of the page's function, billed there; keeping the page costs nothing more.",
    price: 0,
  },
  {
    key: 'images',
    label: 'Image optimization',
    group: 'content',
    fixed: false,
    unit: 'images',
    rate: '$0.011 per 1,000 resizes',
    about: "Each image the optimizer made: a width and format of a picture that wasn't kept yet, or one made again once it went stale. Every request after that is served from what's kept, for nothing more.",
    price: 0.011 / 1_000, // the optimizer function's time for a WebP (more for AVIF) and one write to storage, measured
  },
  {
    key: 'image-cache-reads',
    label: 'Optimized images served',
    group: 'content',
    fixed: false,
    unit: 'requests',
    rate: "No charge: served from what's kept",
    about: 'Optimized images served from what was kept, so none had to be made again. What they take up is in Stored files.',
    price: 0,
  },
  {
    key: 'storage',
    label: 'Stored files',
    group: 'storage',
    fixed: false,
    unit: 'gb',
    rate: 'From $0.023 per GB a month, by region',
    about: "Everything kept for your projects, in each region: every deployment's code and source, sites' static files, the files your apps store, build caches, archived logs and database backups.",
    price: 0.023, // object storage in us-east-1; the live bill prices each region, and the builder's images at $0.10
  },
  {
    key: 'storage-requests',
    label: 'Storage and key requests',
    group: 'storage',
    fixed: false,
    unit: 'requests',
    rate: 'From $0.40 per million',
    about: 'Files read from and written to storage while serving your projects and their Files stores, and env vars opened with their encryption key each time a worker starts.',
    price: 1.5 / 1e6, // reads, writes and keys together, roughly; the live bill prices each (lib/ledger.ts)
  },
  {
    key: 'database-requests',
    label: 'Database reads and writes',
    group: 'database',
    fixed: false,
    unit: 'requests',
    rate: '$0.125 per million reads, $0.625 per million writes',
    about: "Every read and write of your projects' and deployments' records: the dashboard showing them, and deploys changing them. Each read is up to 4 KB, each write up to 1 KB; nothing is charged while nobody looks or deploys.",
    price: 0.125 / 1e6, // a read unit, on demand; the live bill prices reads and writes apart (server/costs.ts)
  },
  {
    key: 'database-storage',
    label: 'Database storage',
    group: 'database',
    fixed: false,
    unit: 'gb',
    rate: '$0.25 per GB a month, backups $0.20',
    about: 'The records themselves, with their indexes, and the backups that can restore them to any second of the last 35 days.',
    price: 0.25 + 0.2, // table and indexes, and point-in-time recovery, per GB a month
  },
  {
    key: 'running',
    label: 'Background work',
    group: 'database',
    fixed: false,
    unit: 'mixed',
    rate: 'Mostly within what is free every month',
    about: "What forkrail does whether or not anyone visits: its functions' own logs, its queues being watched, the audit trail of changes, extra processor time on a busy machine, and reading your bill for this page.",
    price: 0, // each part has its own price (server/upkeep.ts)
  },
  // The fixed items' prices here are a 30-day month of a new install in us-east-1, for when the account can't be read;
  // the live bill adds up what is running (server/costs.ts).
  {
    key: 'routing',
    label: 'Request routing',
    group: 'platform',
    fixed: true,
    unit: 'days',
    rate: '$17.30 a month',
    about: 'The routers that take every request, in each region: their machines, disks and public addresses.',
    price: 17.3, // a t4g.small with a public address and a 20 GB disk
  },
  {
    key: 'network',
    label: 'Global network',
    group: 'platform',
    fixed: true,
    unit: 'days',
    rate: '$25.20 a month',
    about: 'The two fixed addresses that bring each caller in at the nearest point of the global network.',
    price: 0, // $25.20 where there is one, which is up to the install: Global Accelerator, $0.025 an hour, and its two public addresses
  },
  {
    key: 'logs',
    label: 'Logs and metrics',
    group: 'platform',
    fixed: true,
    unit: 'days',
    rate: '$31.79 a month',
    about: "The store behind logs, observability and this page: its machine, disk and public address, and the CDN's live log stream where there is one.",
    price: 31.79, // the analytics box: t4g.medium, a public address, 50 GB
  },
  {
    key: 'upkeep',
    label: 'Keys and monitoring',
    group: 'platform',
    fixed: true,
    unit: 'days',
    rate: '$5.20 a month',
    about: 'The small things with a monthly price: the keys your env var values are encrypted under, and the health check, alarms and metrics that watch the platform.',
    price: 5.2, // 5 KMS keys and 2 alarms
  },
  {
    key: 'other',
    label: 'Other machines',
    group: 'platform',
    fixed: true,
    unit: 'days',
    rate: '$0 a month',
    about: "Machines of this install that aren't part of serving requests, a load-test box for instance. They cost for as long as they're left running.",
    price: 0, // listed only when something is running
  },
]

/**
 * What the month comes to at the rate so far. Costs count from `since` (the
 * first day with traffic, in a first month), and the days left run at the same
 * daily rate. The projects page and the usage page both say this figure.
 */
export function monthPace(soFar: number, m: { from: number; to: number; since: number; daysInMonth: number }) {
  const day = 86_400_000
  const elapsed = Math.max(0.05, (m.to - m.since) / day)
  const left = Math.max(0, (m.from + m.daysInMonth * day - m.to) / day)
  return soFar + (soFar / elapsed) * left
}

/**
 * The same for the whole bill. What grows with traffic runs on at its daily
 * rate; what's fixed has a known price for the days left, which matters when
 * part of it started mid-month (`fixedMonthly` is absent when that isn't known).
 */
export function billPace(usage: number, fixed: number, fixedMonthly: number | undefined, m: { from: number; to: number; since: number; daysInMonth: number }) {
  if (fixedMonthly == null) return monthPace(usage + fixed, m)
  const left = Math.max(0, (m.from + m.daysInMonth * 86_400_000 - m.to) / 86_400_000)
  return monthPace(usage, m) + fixed + (fixedMonthly / m.daysInMonth) * left
}

/** The fixed items' price for a whole month, or nothing when any of them doesn't know what's running. */
export function fixedMonthly(u: { items: Pick<UsageItem, 'fixed' | 'monthly'>[] }) {
  const fixed = u.items.filter((i) => i.fixed)
  return fixed.every((i) => i.monthly != null) ? fixed.reduce((a, i) => a + (i.monthly ?? 0), 0) : undefined
}

/**
 * What Concurrent compute took off an item, against a worker for every request
 * (`UsageItem.alone`). Null when it has nothing to compare, or saved nothing.
 */
export function savedOn(i: Pick<UsageItem, 'usd' | 'alone'>) {
  if (!i.alone || i.alone.usd <= i.usd) return null
  return { without: i.alone.usd, usd: i.alone.usd - i.usd, share: (i.alone.usd - i.usd) / i.alone.usd, quantity: i.alone.quantity }
}

/** The bill's groups, in order. `short` names a group where room is tight (the by-day table); `closed` ones start folded. */
export const USAGE_GROUPS: { key: UsageItem['group']; label: string; short?: string; note: string; closed?: boolean }[] = [
  { key: 'functions', label: 'Functions', note: 'Grows with traffic' },
  { key: 'transfer', label: 'Data transfer', note: 'Grows with traffic' },
  { key: 'content', label: 'Content, caching & optimization', short: 'Caching', note: 'Pages and images kept and served again' },
  { key: 'storage', label: 'Storage', note: 'Grows with what you deploy and keep' },
  { key: 'database', label: "The platform's own use", short: 'Platform', note: 'Shared by every project', closed: true },
  { key: 'platform', label: 'Fixed costs', short: 'Fixed', note: 'The same every month, whatever the traffic', closed: true },
]

const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const short = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 })

/** Enough digits to tell small amounts apart, no more. */
function digits(q: number) {
  if (q === 0) return '0'
  if (q >= 100) return whole.format(q)
  if (q >= 10) return q.toFixed(1)
  return q.toFixed(2)
}

/** A quantity in its item's unit: "113 GB-hours", "1.54M", "62.1 GB", "9.4 days". */
export function usageQuantity(unit: UsageUnit, q: number) {
  switch (unit) {
    case 'gb-hours':
      return `${digits(q)} GB-hours`
    case 'invocations':
    case 'requests':
      return q < 10_000 ? whole.format(q) : short.format(q)
    case 'images':
      return `${q < 10_000 ? whole.format(q) : short.format(q)} ${Math.round(q) === 1 ? 'resize' : 'resizes'}`
    case 'gb':
      return q > 0 && q < 0.1 ? `${digits(q * 1024)} MB` : `${digits(q)} GB`
    case 'operations':
      return `${q < 10_000 ? whole.format(q) : short.format(q)} ${Math.round(q) === 1 ? 'operation' : 'operations'}`
    case 'days':
      return `${q.toFixed(1)} days`
    case 'mixed':
      return ''
  }
}

/** What the unit is called in a heading or a switch: "GB-hours", "Invocations", "GB". */
export function usageUnitName(unit: UsageUnit) {
  return { 'gb-hours': 'GB-hours', invocations: 'Invocations', gb: 'GB', days: 'Days', requests: 'Requests', images: 'Resizes', operations: 'Operations', mixed: '' }[unit]
}

/* ── periods, date ranges & filters ──────────────────────────── */

const DAY_MS = 86_400_000
const MONTH_KEY = /^(\d{4})-(0[1-9]|1[0-2])$/
const ISO_DATE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const PROJECT_KEY = /^[a-z0-9-]{1,40}$/

export const USAGE_ENVS: { value: UsageEnv; label: string }[] = [
  { value: 'all', label: 'All environments' },
  { value: 'production', label: 'Production' },
  { value: 'preview', label: 'Preview' },
]

export const isUsageEnv = (v: unknown): v is UsageEnv => v === 'all' || v === 'production' || v === 'preview'

export const USAGE_ROLLING = [
  { value: '7d', label: 'Last 7 days', days: 7 },
  { value: '14d', label: 'Last 14 days', days: 14 },
  { value: '30d', label: 'Last 30 days', days: 30 },
] as const

export type UsageRolling = (typeof USAGE_ROLLING)[number]['value']
export const isUsageRolling = (v: unknown): v is UsageRolling => USAGE_ROLLING.some((r) => r.value === v)

const monthLabelFmt = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const shortDayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const shortDayYearFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

/** UTC `YYYY-MM` key for a timestamp. */
export function monthKeyOf(ms: number) {
  const d = new Date(ms)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** Number of calendar days in the UTC month containing `ms` (28–31), for accurate daily proration of monthly prices. */
export function daysInCalendarMonthOf(ms: number) {
  const d = new Date(ms)
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
}

/** UTC `YYYY-MM-DD` date string for a timestamp. */
export function isoDateOf(ms: number) {
  const d = new Date(ms)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

/** Parse a UTC `YYYY-MM-DD` string into midnight UTC ms, or null if invalid (e.g. Feb 30). */
export function parseIsoDate(s: unknown): number | null {
  if (typeof s !== 'string') return null
  const m = ISO_DATE.exec(s.trim())
  if (!m) return null
  const [y, mo, day] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])]
  const t = Date.UTC(y, mo, day)
  const check = new Date(t)
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo || check.getUTCDate() !== day) return null
  return t
}

/** Available billing months (current month first, plus previous `count - 1` calendar months). */
export function billingMonths(now: number, count = 6): { key: string; label: string; range: string; current: boolean }[] {
  const d = new Date(now)
  const y = d.getUTCFullYear()
  const mo = d.getUTCMonth()
  return Array.from({ length: count }, (_, i) => {
    const start = Date.UTC(y, mo - i, 1)
    const end = Date.UTC(y, mo - i + 1, 0)
    const current = i === 0
    return {
      key: monthKeyOf(start),
      label: monthLabelFmt.format(start),
      range: current ? `${shortDayFmt.format(start)} – today` : `${shortDayFmt.format(start)} – ${shortDayFmt.format(end)}`,
      current,
    }
  })
}

/** Normalize only the period fields (used for server fetching so project/env changes never trigger network fetches). */
export function normalizeUsagePeriodQuery(raw?: UsagePeriodQuery | null, now = Date.now()): UsagePeriodQuery {
  if (!raw) return {}
  const curMonth = monthKeyOf(now)
  const out: UsagePeriodQuery = {}
  if (typeof raw.period === 'string') {
    if (raw.period === 'custom') {
      const f = parseIsoDate(raw.from)
      const t = parseIsoDate(raw.to)
      if (f != null && t != null && f <= t) {
        out.period = 'custom'
        out.from = isoDateOf(f)
        out.to = isoDateOf(t)
      }
    } else if (isUsageRolling(raw.period)) {
      out.period = raw.period
    } else if (MONTH_KEY.test(raw.period) && raw.period !== curMonth) {
      out.period = raw.period
    }
  }
  return out
}

/** Normalize a raw UsageQuery from URL search params or server inputs. */
export function normalizeUsageQuery(raw?: UsageQuery | null, now = Date.now()): UsageQuery {
  if (!raw) return {}
  const out: UsageQuery = normalizeUsagePeriodQuery(raw, now)
  if (isUsageEnv(raw.env) && raw.env !== 'all') out.env = raw.env
  if (Array.isArray(raw.projects)) {
    const clean = [...new Set(raw.projects.filter((p): p is string => typeof p === 'string' && PROJECT_KEY.test(p)))].sort()
    if (clean.length) out.projects = clean
  }
  return out
}

export type ResolvedUsageWindow = {
  kind: 'month' | 'rolling' | 'custom'
  periodKey: string
  label: string
  shortRange: string
  from: number
  to: number
  days: number[]
  daysInMonth: number
  isCurrentMonth: boolean
  complete: boolean
  startDate: string
  endDate: string
}

/**
 * Turn a UsageQuery into concrete UTC bounds, day buckets and human labels.
 * Calendar months show every day of the month (so the current month keeps future days
 * empty as a progress frame); rolling and custom ranges show only their selected days.
 */
export function resolveUsageWindow(query: UsageQuery | undefined, now: number): ResolvedUsageWindow {
  const todayStart = Math.floor(now / DAY_MS) * DAY_MS
  const curMonthKey = monthKeyOf(now)
  const curYear = new Date(now).getUTCFullYear()
  const period = query?.period

  if (period === 'custom') {
    const rawFrom = parseIsoDate(query?.from)
    const rawTo = parseIsoDate(query?.to)
    if (rawFrom != null && rawTo != null) {
      const endDay = Math.min(todayStart, Math.max(rawFrom, rawTo))
      const startDay = Math.max(endDay - 92 * DAY_MS, Math.min(rawFrom, endDay))
      const count = Math.round((endDay - startDay) / DAY_MS) + 1
      const days = Array.from({ length: count }, (_, i) => startDay + i * DAY_MS)
      const includesToday = endDay === todayStart
      const to = includesToday ? now : endDay + DAY_MS
      const sameYear = new Date(startDay).getUTCFullYear() === curYear && new Date(endDay).getUTCFullYear() === curYear
      const fmt = sameYear ? shortDayFmt : shortDayYearFmt
      const label = count === 1 ? fmt.format(startDay) : `${fmt.format(startDay)} – ${fmt.format(endDay)}`
      return {
        kind: 'custom',
        periodKey: 'custom',
        label,
        shortRange: count === 1 ? '1 day' : `${count} days`,
        from: startDay,
        to,
        days,
        daysInMonth: count,
        isCurrentMonth: false,
        complete: !includesToday,
        startDate: isoDateOf(startDay),
        endDate: isoDateOf(endDay),
      }
    }
  }

  if (isUsageRolling(period)) {
    const spec = USAGE_ROLLING.find((r) => r.value === period)!
    const startDay = todayStart - (spec.days - 1) * DAY_MS
    const days = Array.from({ length: spec.days }, (_, i) => startDay + i * DAY_MS)
    return {
      kind: 'rolling',
      periodKey: spec.value,
      label: spec.label,
      shortRange: `${shortDayFmt.format(startDay)} – today`,
      from: startDay,
      to: now,
      days,
      daysInMonth: spec.days,
      isCurrentMonth: false,
      complete: false,
      startDate: isoDateOf(startDay),
      endDate: isoDateOf(todayStart),
    }
  }

  const m = typeof period === 'string' ? MONTH_KEY.exec(period) : null
  const d = new Date(now)
  let year = d.getUTCFullYear()
  let month = d.getUTCMonth()
  if (m) {
    const [py, pm] = [Number(m[1]), Number(m[2]) - 1]
    const requestedStart = Date.UTC(py, pm, 1)
    const oldestAllowed = Date.UTC(year, month - 12, 1)
    if (requestedStart <= Date.UTC(year, month, 1) && requestedStart >= oldestAllowed) {
      year = py
      month = pm
    }
  }
  const from = Date.UTC(year, month, 1)
  const nextMonth = Date.UTC(year, month + 1, 1)
  const daysInMonth = Math.round((nextMonth - from) / DAY_MS)
  const days = Array.from({ length: daysInMonth }, (_, i) => from + i * DAY_MS)
  const key = monthKeyOf(from)
  const isCurrentMonth = key === curMonthKey
  const to = isCurrentMonth ? now : nextMonth
  const endDay = isCurrentMonth ? todayStart : nextMonth - DAY_MS
  return {
    kind: 'month',
    periodKey: key,
    label: monthLabelFmt.format(from),
    shortRange: isCurrentMonth ? `${shortDayFmt.format(from)} – today` : `${shortDayFmt.format(from)} – ${shortDayFmt.format(endDay)}`,
    from,
    to,
    days,
    daysInMonth,
    isCurrentMonth,
    complete: !isCurrentMonth,
    startDate: isoDateOf(from),
    endDate: isoDateOf(endDay),
  }
}

/**
 * Filter a period's `Usage` instantaneously on the client by environment
 * (`production` / `preview`) and selected projects. Fixed platform costs,
 * account-wide free allowances and tax rate stay unchanged from the period.
 */
export function filterUsage(base: Usage, env: UsageEnv = 'all', projects: string[] = []): Usage {
  const selectedList = projects.length ? [...new Set(projects)].sort() : []
  const selectedSet = selectedList.length ? new Set(selectedList) : null
  const scoped = env !== 'all' || selectedSet !== null
  if (!scoped) return base

  const slices = base.slices
  if (!slices) return { ...base, env, selectedProjects: selectedList }

  const nDays = base.days.length
  const matchEnv = (sliceEnv: 'production' | 'preview' | 'all') => (env === 'all' ? true : sliceEnv === env)

  // Per-project totals in the selected environment (for the Projects picker), plus prod/preview splits across all slices.
  const envTotals = new Map<string, number>()
  const prodTotals = new Map<string, number>()
  const prevTotals = new Map<string, number>()
  for (const p of base.allProjects ?? []) envTotals.set(p.project, 0)
  for (const s of slices) {
    let u = 0
    for (let d = 0; d < s.daily.length; d++) u += s.daily[d]
    if (s.env === 'production') prodTotals.set(s.project, (prodTotals.get(s.project) ?? 0) + u)
    else if (s.env === 'preview') prevTotals.set(s.project, (prevTotals.get(s.project) ?? 0) + u)
    if (matchEnv(s.env)) envTotals.set(s.project, (envTotals.get(s.project) ?? 0) + u)
  }
  const allProjects = [...envTotals]
    .map(([project, usd]) => ({ project, usd }))
    .sort((a, b) => b.usd - a.usd || a.project.localeCompare(b.project))

  // Active slices matching both environment and selected projects.
  const activeSlices = slices.filter((s) => matchEnv(s.env) && (!selectedSet || selectedSet.has(s.project)))
  const slicesByItem = new Map<string, typeof activeSlices>()
  for (const s of activeSlices) {
    const arr = slicesByItem.get(s.item)
    if (arr) arr.push(s)
    else slicesByItem.set(s.item, [s])
  }

  // Concurrent-compute savings for the filtered scope.
  const aloneSlices = (base.aloneSlices ?? []).filter((a) => (env === 'all' || a.env === env) && (!selectedSet || selectedSet.has(a.project)))
  const aloneDurationQty = aloneSlices.reduce((sum, a) => sum + a.durationGbHours, 0)
  const aloneInvQty = aloneSlices.reduce((sum, a) => sum + a.invocations, 0)
  const durationPrice = USAGE_ITEMS.find((i) => i.key === 'duration')?.price ?? 0
  const invPrice = USAGE_ITEMS.find((i) => i.key === 'invocations')?.price ?? 0

  const specByKey = new Map(USAGE_ITEMS.map((s) => [s.key, s]))

  // Rebuild items: keep fixed items untouched; omit the platform's own use; aggregate metered items from slices.
  const items: UsageItem[] = []
  for (const orig of base.items) {
    if (orig.fixed) {
      items.push(orig)
      continue
    }
    if (orig.group === 'database') continue
    const list = slicesByItem.get(orig.key) ?? []
    if (!list.length) {
      // Keep zeroed core items that have a price or were present? Preserve core items (functions/transfer) at $0; drop empty optional items like images/cache/storage.
      if (orig.group === 'functions' || orig.group === 'transfer') {
        if (orig.key === 'builds' && orig.projects.length === 0) continue
        items.push({
          ...orig,
          quantity: 0,
          usd: 0,
          daily: Array(nDays).fill(0),
          dailyQuantity: Array(nDays).fill(0),
          projects: [],
          alone: undefined,
          parts: undefined,
        })
      }
      continue
    }

    const daily = Array<number>(nDays).fill(0)
    const dailyQuantity = Array<number>(nDays).fill(0)
    const perProject = new Map<string, { quantity: number; usd: number }>()
    for (const s of list) {
      let pq = 0
      let pu = 0
      for (let d = 0; d < nDays; d++) {
        const q = s.dailyQuantity[d] ?? 0
        const u = s.daily[d] ?? 0
        dailyQuantity[d] += q
        daily[d] += u
        pq += q
        pu += u
      }
      const cur = perProject.get(s.project) ?? { quantity: 0, usd: 0 }
      perProject.set(s.project, { quantity: cur.quantity + pq, usd: cur.usd + pu })
    }
    const projList: ProjectUsage[] = [...perProject]
      .map(([project, m]) => ({ project, ...m }))
      .filter((p) => p.quantity > 0 || p.usd > 0)
      .sort((a, b) => b.usd - a.usd || b.quantity - a.quantity)
    const quantity = projList.reduce((a, p) => a + p.quantity, 0)
    const usd = projList.reduce((a, p) => a + p.usd, 0)
    let alone: UsageItem['alone']
    if (orig.key === 'duration' && usd > 0 && aloneDurationQty > 0) alone = { quantity: aloneDurationQty, usd: aloneDurationQty * durationPrice }
    else if (orig.key === 'invocations' && usd > 0 && aloneInvQty > 0) alone = { quantity: aloneInvQty, usd: aloneInvQty * invPrice }

    // Scale parts proportionally only for cache-reads (fresh/stale/prerender shares) when non-zero; drop unattributed account parts on scoped views.
    let parts: UsageItem['parts']
    if (orig.key === 'cache-reads' && orig.parts && orig.quantity > 0 && quantity > 0) {
      const ratio = quantity / orig.quantity
      parts = orig.parts.map((pt) => ({ ...pt, quantity: pt.quantity != null ? Math.round(pt.quantity * ratio) : undefined }))
    }
    items.push({ ...orig, quantity, usd, daily, dailyQuantity, projects: projList, alone, parts })
  }

  // Rebuild per-project breakdowns for the `By project` table & project-stacked chart.
  const projMap = new Map<
    string,
    {
      usd: number
      functionsUsd: number
      transferUsd: number
      otherUsd: number
      daily: number[]
      items: Map<string, { quantity: number; usd: number }>
    }
  >()
  for (const s of activeSlices) {
    let entry = projMap.get(s.project)
    if (!entry) {
      entry = { usd: 0, functionsUsd: 0, transferUsd: 0, otherUsd: 0, daily: Array(nDays).fill(0), items: new Map() }
      projMap.set(s.project, entry)
    }
    let sq = 0
    let su = 0
    for (let d = 0; d < nDays; d++) {
      const u = s.daily[d] ?? 0
      entry.daily[d] += u
      sq += s.dailyQuantity[d] ?? 0
      su += u
    }
    entry.usd += su
    const spec = specByKey.get(s.item)
    if (spec?.group === 'functions') entry.functionsUsd += su
    else if (spec?.group === 'transfer') entry.transferUsd += su
    else entry.otherUsd += su
    const prev = entry.items.get(s.item) ?? { quantity: 0, usd: 0 }
    entry.items.set(s.item, { quantity: prev.quantity + sq, usd: prev.usd + su })
  }

  const projectBreakdowns: UsageProjectBreakdown[] = [...projMap]
    .map(([project, e]) => {
      const pItems: UsageProjectBreakdown['items'] = []
      for (const [key, m] of e.items) {
        if (m.quantity <= 0 && m.usd <= 0) continue
        const spec = specByKey.get(key)
        if (!spec) continue
        pItems.push({ key, label: spec.label, group: spec.group, unit: spec.unit, quantity: m.quantity, usd: m.usd })
      }
      pItems.sort((a, b) => b.usd - a.usd || b.quantity - a.quantity)
      return {
        project,
        usd: e.usd,
        functionsUsd: e.functionsUsd,
        transferUsd: e.transferUsd,
        otherUsd: e.otherUsd,
        productionUsd: prodTotals.get(project) ?? 0,
        previewUsd: prevTotals.get(project) ?? 0,
        daily: e.daily,
        items: pItems,
      }
    })
    .filter((p) => p.usd > 0 || p.items.length > 0)
    .sort((a, b) => b.usd - a.usd || a.project.localeCompare(b.project))

  return {
    ...base,
    items,
    projects: projectBreakdowns,
    allProjects,
    env,
    selectedProjects: selectedList,
  }
}

/** An item's use and cost by project in the page's scope, day by day, the most used first. Empty for what isn't split by project. */
export function usageByProject(u: Usage, item: string): { project: string; quantity: number; usd: number; daily: number[]; dailyQuantity: number[] }[] {
  const env = u.env ?? 'all'
  const selected = u.selectedProjects?.length ? new Set(u.selectedProjects) : null
  const out = new Map<string, { project: string; quantity: number; usd: number; daily: number[]; dailyQuantity: number[] }>()
  for (const s of u.slices ?? []) {
    if (s.item !== item || (env !== 'all' && s.env !== env) || (selected && !selected.has(s.project))) continue
    const row = out.get(s.project) ?? { project: s.project, quantity: 0, usd: 0, daily: u.days.map(() => 0), dailyQuantity: u.days.map(() => 0) }
    out.set(s.project, row)
    for (let d = 0; d < u.days.length; d++) {
      row.daily[d] += s.daily[d] ?? 0
      row.dailyQuantity[d] += s.dailyQuantity[d] ?? 0
      row.usd += s.daily[d] ?? 0
      row.quantity += s.dailyQuantity[d] ?? 0
    }
  }
  return [...out.values()].filter((p) => p.quantity > 0 || p.usd > 0).sort((a, b) => b.quantity - a.quantity || b.usd - a.usd || a.project.localeCompare(b.project))
}
