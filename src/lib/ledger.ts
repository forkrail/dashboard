/*
 * The routers' spend ledger (`usage_1h`, crates/common/src/prices.rs `Meter`)
 * on the usage page. The ledger counts everything a project's traffic costs as
 * it's spent, and budgets are checked against it, so whatever it counts has to
 * be on the page too: each of its meters belongs to one item here, or is
 * already counted by another reading (`ELSEWHERE`). One nothing here knows
 * still counts, under "Running the platform", so a new meter is never left out.
 */

import type { UsagePart } from './data/types'

const GB = 1_073_741_824
const short = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 })
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const count = (n: number) => (n < 10_000 ? whole.format(n) : short.format(n))
const gb = (bytes: number) => {
  const v = bytes / GB
  return v >= 0.1 || v === 0 ? `${v >= 100 ? whole.format(v) : v.toFixed(1)} GB` : `${(v * 1024).toFixed(1)} MB`
}
const amount = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`

type LedgerMeter = {
  /** The usage item it's part of (lib/usage.ts). */
  item: string
  /** What one unit of the meter adds to the item's quantity; nothing when it only adds cost. */
  per?: number
  part: string
  detail?: string
  /** The price in words. */
  rate: string
  /** How much of it, in its own words. */
  words: (quantity: number) => string
}

const free = 'No charge of its own'

export const LEDGER: Record<string, LedgerMeter> = {
  // Two that add to an item read elsewhere: x86 time is in the function log's, at the other price, so only the difference is
  // here; what was sent out is from here since the ledger began, and from the request log before (server/metrics.ts).
  fn_x86_mb_ms: { item: 'duration', part: 'x86 functions', detail: 'What their processor costs over the usual one', rate: '$0.012 per GB-hour', words: (n) => `${count(n / 1024 / 1000 / 3600)} GB-hours` },
  egress_bytes: { item: 'transfer', per: 1 / GB, part: 'Sent to visitors', rate: 'From $0.09 per GB', words: gb },
  fn_egress_bytes: { item: 'function-transfer', per: 1 / GB, part: 'Sent by your functions', rate: 'From $0.09 per GB', words: gb },
  inter_region_bytes: { item: 'region-transfer', per: 1 / GB, part: 'Sent between regions', rate: 'From $0.02 per GB', words: gb },
  // Not a router's count: what the buckets of the other regions got (server/storage.ts).
  region_copies: { item: 'region-transfer', per: 1 / GB, part: 'Copied to your other regions', detail: "Each deployment's code and files", rate: 'From $0.02 per GB', words: gb },
  edge_requests: { item: 'cdn-requests', per: 1, part: 'Requests', rate: 'From $1.00 per million', words: (n) => amount(n, 'request') },
  edge_functions: { item: 'cdn-requests', part: 'Routing at the edge', detail: 'A small function that runs on each request', rate: '$0.10 per million', words: (n) => amount(n, 'run') },
  edge_log_lines: { item: 'cdn-requests', part: 'Live log lines', detail: 'How requests the CDN answers itself are counted', rate: '$0.024 per million', words: (n) => amount(n, 'line') },
  edge_bytes: { item: 'cdn-transfer', per: 1 / GB, part: 'To visitors', rate: 'From $0.085 per GB', words: gb },
  edge_origin_bytes: { item: 'cdn-transfer', per: 1 / GB, part: 'From the CDN to your apps', rate: 'From $0.02 per GB', words: gb },
  s3_get: { item: 'storage-requests', per: 1, part: 'Storage reads', rate: 'From $0.40 per million', words: (n) => amount(n, 'read') },
  s3_put: { item: 'storage-requests', per: 1, part: 'Storage writes', rate: 'From $5.00 per million', words: (n) => amount(n, 'write') },
  kms_decrypts: { item: 'storage-requests', per: 1, part: 'Env vars opened', detail: 'Once for each worker that starts', rate: '$3.00 per million', words: (n) => amount(n, 'time') },
  queue_operations: { item: 'jobs', per: 1, part: 'Queue operations', rate: free, words: count },
  queue_requests: { item: 'jobs', part: 'Queue messages', rate: '$0.40 per million', words: (n) => amount(n, 'request') },
  scheduler_runs: { item: 'jobs', part: 'Messages due later', rate: '$1.00 per million', words: count },
  workflow_events: { item: 'jobs', per: 1, part: 'Workflow events', rate: free, words: count },
  workflow_bytes: { item: 'jobs', part: 'Workflow data written', rate: free, words: gb },
  table_writes: { item: 'jobs', part: 'Records written', rate: '$0.625 per million', words: count },
  table_reads: { item: 'jobs', part: 'Records read', rate: '$0.125 per million', words: count },
  workflow_storage_mb_h: { item: 'jobs', part: 'Workflow data kept', rate: '$0.25 per GB a month', words: (n) => gb((n / 730) * 1024 * 1024) },
}

/** What the Files stores used, apart from what the projects did: the routers count each store as `files:<id>`. */
export const FILES = 'files:'
const FILES_PARTS: Record<string, { part: string; detail?: string }> = {
  egress_bytes: { part: 'Files sent to visitors' },
  edge_bytes: { part: 'Files to visitors' },
  inter_region_bytes: { part: 'Files sent between regions' },
  s3_get: { part: 'Files read' },
  s3_put: { part: 'Files written and listed' },
}

/** What the page reads from somewhere finer: the function log, the network's own counts, the builder's own time (server/metrics.ts). */
export const ELSEWHERE: ReadonlySet<string> = new Set(['fn_mb_ms', 'fn_requests', 'ingress_bytes', 'tunnel_bytes', 'builds'])

/** The meters whose free use a month is taken off (lib/allowances.ts), by allowance. */
export const LEDGER_FREE: Record<string, { allowance: string; item: string; per: number }> = {
  edge_bytes: { allowance: 'cdn-transfer', item: 'cdn-transfer', per: 1 / GB },
  edge_requests: { allowance: 'cdn-requests', item: 'cdn-requests', per: 1 },
  edge_functions: { allowance: 'cdn-functions', item: 'cdn-requests', per: 1 },
  queue_requests: { allowance: 'queue-requests', item: 'jobs', per: 1 },
  scheduler_runs: { allowance: 'schedules', item: 'jobs', per: 1 },
  kms_decrypts: { allowance: 'key-requests', item: 'storage-requests', per: 1 },
}

export type LedgerRow = { day: number; project: string; env: 'production' | 'preview'; meter: string; quantity: number; usd: number }

/** One item's use from the ledger. */
export type LedgerItem = {
  /** By day, the install's own use included. */
  daily: number[]
  dailyQuantity: number[]
  /** By project and environment; the install's own use has none. */
  slices: { project: string; env: 'production' | 'preview'; daily: number[]; dailyQuantity: number[] }[]
  parts: UsagePart[]
}

/** The item for what no project is charged with (lib/usage.ts): the platform's own. */
const SHARED = 'running'
/** The item a meter is on, one nothing here knows included. Null for what's counted elsewhere. */
export const itemOf = (meter: string) => LEDGER[meter]?.item ?? (ELSEWHERE.has(meter) ? null : SHARED)

/**
 * The ledger's rows as the page's items. `day` counts from the period's start;
 * a row outside it is dropped. A project is named only where it's one of the
 * projects': the install's own rows (none), and what isn't an app, stay shared.
 */
export function ledgerItems(rows: LedgerRow[], nDays: number): Map<string, LedgerItem> {
  const out = new Map<string, LedgerItem>()
  const slices = new Map<string, LedgerItem['slices'][number]>()
  const parts = new Map<string, { item: string; meter: string; files: boolean; quantity: number; usd: number }>()
  const zero = () => Array<number>(nDays).fill(0)
  for (const r of rows) {
    const item = itemOf(r.meter)
    if (!item || r.day < 0 || r.day >= nDays || (r.quantity === 0 && r.usd === 0)) continue
    const of = out.get(item) ?? { daily: zero(), dailyQuantity: zero(), slices: [], parts: [] }
    out.set(item, of)
    const quantity = r.quantity * (LEDGER[r.meter]?.per ?? 0)
    of.daily[r.day] += r.usd
    of.dailyQuantity[r.day] += quantity
    if (item !== SHARED && r.project && !r.project.includes(':')) {
      const key = `${item}\0${r.project}\0${r.env}`
      let s = slices.get(key)
      if (!s) {
        s = { project: r.project, env: r.env, daily: zero(), dailyQuantity: zero() }
        slices.set(key, s)
        of.slices.push(s)
      }
      s.daily[r.day] += r.usd
      s.dailyQuantity[r.day] += quantity
    }
    const files = r.project.startsWith(FILES) && r.meter in FILES_PARTS
    const partKey = files ? `${FILES}${r.meter}` : r.meter
    const p = parts.get(partKey) ?? { item, meter: r.meter, files, quantity: 0, usd: 0 }
    p.quantity += r.quantity
    p.usd += r.usd
    parts.set(partKey, p)
  }
  // In the order above; what nothing here knows comes last, by its own name.
  const order = Object.keys(LEDGER)
  const at = (m: string) => (order.includes(m) ? order.indexOf(m) : order.length)
  for (const p of [...parts.values()].sort((a, b) => at(a.meter) - at(b.meter) || Number(a.files) - Number(b.files))) {
    const spec = LEDGER[p.meter]
    out.get(p.item)!.parts.push(
      spec
        ? { label: p.files ? FILES_PARTS[p.meter].part : spec.part, detail: p.files ? FILES_PARTS[p.meter].detail : spec.detail, rate: spec.rate, quantity: p.quantity * (spec.per ?? 0), used: spec.words(p.quantity), usd: p.usd }
        : { label: 'Other use', detail: p.meter.replaceAll('_', ' '), used: count(p.quantity), usd: p.usd },
    )
  }
  return out
}
