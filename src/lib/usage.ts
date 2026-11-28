/*
 * The lines of the bill, shared by the live data (server/metrics.ts), the
 * sample data and the usage page. They're named for what they do for a
 * project, not for the cloud service underneath: someone reading their bill
 * wants "function duration", not the name of the machine that ran it.
 */

import type { UsageItem, UsageUnit } from './data/types'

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
    key: 'transfer',
    label: 'Data transfer',
    group: 'transfer',
    fixed: false,
    unit: 'gb',
    rate: '$0.09 per GB',
    about: 'Everything sent out to whoever called your projects, as the network counted it: responses with their headers, encryption and connections.',
    price: 0.09, // internet egress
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
    about: "Everything kept for your projects, in each region: every deployment's code and source, sites' static files, build caches, archived logs and database backups.",
    price: 0.023, // object storage in us-east-1; the live bill prices each region, and the builder's images at $0.10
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
  // The fixed items' prices here are a 30-day month of what forkrail runs today, for the sample data and for when the
  // account can't be read; the live bill adds up what is running (server/costs.ts).
  {
    key: 'routing',
    label: 'Request routing',
    group: 'platform',
    fixed: true,
    unit: 'days',
    rate: '$35.10 a month',
    about: 'The routers that take every request, in each region: their machines, disks and public addresses.',
    price: 35.1, // 2 × t4g.small, each with a public address and an 8 GB disk
  },
  {
    key: 'network',
    label: 'Global network',
    group: 'platform',
    fixed: true,
    unit: 'days',
    rate: '$25.20 a month',
    about: 'The two fixed addresses that bring each caller in at the nearest point of the global network.',
    price: 25.2, // Global Accelerator, $0.025 an hour, and its two public addresses
  },
  {
    key: 'logs',
    label: 'Logs and metrics',
    group: 'platform',
    fixed: true,
    unit: 'days',
    rate: '$31.79 a month',
    about: 'The store behind logs, observability and this page: its machine, disk and public address.',
    price: 31.79, // the analytics box: t4g.medium, a public address, 50 GB
  },
  {
    key: 'upkeep',
    label: 'Keys and monitoring',
    group: 'platform',
    fixed: true,
    unit: 'days',
    rate: '$5.60 a month',
    about: 'The small things with a monthly price: the keys your env var values are encrypted under, and the health check, alarms and metrics that watch the platform.',
    price: 5.6, // 2 KMS keys, a Route 53 health check with HTTPS and latency, 2 alarms, 3 custom metrics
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

/** The bill's groups, in order. `short` names a group where room is tight (the by-day table); `closed` ones start folded. */
export const USAGE_GROUPS: { key: UsageItem['group']; label: string; short?: string; note: string; closed?: boolean }[] = [
  { key: 'functions', label: 'Functions', note: 'Grows with traffic' },
  { key: 'transfer', label: 'Data transfer', note: 'Grows with traffic' },
  { key: 'content', label: 'Content, caching & optimization', short: 'Caching', note: 'Pages and images kept and served again' },
  { key: 'storage', label: 'Storage', note: 'Grows with what you deploy and keep' },
  { key: 'database', label: 'Database', note: 'Grows with how often records are read and written', closed: true },
  { key: 'platform', label: 'Platform', note: 'Fixed, shared by every project', closed: true },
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
    case 'days':
      return `${q.toFixed(1)} days`
  }
}

/** What the unit is called in a heading or a switch: "GB-hours", "Invocations", "GB". */
export function usageUnitName(unit: UsageUnit) {
  return { 'gb-hours': 'GB-hours', invocations: 'Invocations', gb: 'GB', days: 'Days', requests: 'Requests', images: 'Resizes' }[unit]
}
