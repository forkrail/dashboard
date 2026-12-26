import type { Range } from './data/types'

/*
 * The Observability section's tabs and the data each one reads. Every tab
 * covers the same window (`Range`, kept in the address as the tabs change);
 * the numbers come from the routers' request log (server/metrics.ts), or from
 * sample data (server/observability-sample.ts).
 */

export const OBS_TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'functions', label: 'Functions' },
  { key: 'requests', label: 'Requests' },
  { key: 'external-apis', label: 'External APIs' },
  { key: 'middleware', label: 'Middleware' },
  { key: 'cache', label: 'Cache' },
] as const
export type ObsTab = (typeof OBS_TABS)[number]['key']

export const OBS_RANGES: { value: Range; label: string }[] = [
  { value: '1h', label: 'Last hour' },
  { value: '24h', label: 'Last 24 hours' },
  { value: '7d', label: 'Last 7 days' },
]

export const isRange = (v: unknown): v is Range => OBS_RANGES.some((r) => r.value === v)

/* ── Functions ───────────────────────────────────────────────── */

/**
 * The requests a function answered (`requests.start` set), by bucket and by
 * route. CPU and memory are measured only for a request that had its worker
 * to itself, so they are null where none did. How the requests got their
 * worker is `StartStats` (lib/next.ts), read beside this.
 */
export type FunctionStats = {
  range: Range
  bucketMs: number
  series: { t: number; ok: number; client: number; server: number; p50: number; p75: number; p95: number }[]
  totals: {
    requests: number
    errors: number
    p50Ms: number
    p75Ms: number
    p95Ms: number
    /** Time to the response's first byte, p75. */
    ttfbP75Ms: number | null
    cpuP75Ms: number | null
    /** The worker's memory when it answered, on average, and what the function is given. */
    memoryMb: number | null
    configuredMb: number | null
  }
  /** By the app's route template (a project), or by project (every project). */
  routes: { key: string; requests: number; errors: number; p75Ms: number; cpuP75Ms: number | null; memoryMb: number | null; cold: number }[]
}

/* ── Requests ────────────────────────────────────────────────── */

/** What answered a public request, from the access log's `outcome` (crates/router/src/proxy.rs) and `start`. */
export const SERVED = ['function', 'cache', 'static', 'image', 'middleware', 'redirect', 'external', 'firewall', 'not_found', 'other'] as const
export type Served = (typeof SERVED)[number]

export const SERVED_WORDS: Record<Served, { label: string; about: string; color: string }> = {
  function: { label: 'Function', about: 'A function ran for it', color: 'var(--series)' },
  cache: { label: 'Cache', about: 'Served from what the response cache kept, no function run', color: 'var(--tint-teal)' },
  static: { label: 'Static file', about: "A file of the deployment's build, served by the routers", color: 'var(--tint-blue)' },
  image: { label: 'Image', about: 'An optimized image', color: 'var(--chart-4)' },
  middleware: { label: 'Middleware', about: 'The middleware answered or redirected it itself', color: 'var(--chart-5)' },
  redirect: { label: 'Redirect', about: 'A routing rule redirected it', color: 'var(--warning)' },
  external: { label: 'External origin', about: 'Rewritten to another site, which answered', color: 'var(--chart-3)' },
  firewall: { label: 'Firewall', about: 'Denied, challenged or rate limited by the firewall', color: 'var(--tint-rose)' },
  not_found: { label: 'Not found', about: 'Nothing matched: answered 404 (or a routing rule\'s error status)', color: 'var(--baseline)' },
  other: { label: 'Other', about: 'Deployment protection, requests too large or malformed, and the rest', color: 'var(--muted-foreground)' },
}

export const noneServed = (): Record<Served, number> => Object.fromEntries(SERVED.map((k) => [k, 0])) as Record<Served, number>

export type RequestStats = {
  range: Range
  bucketMs: number
  series: { t: number; served: Record<Served, number>; bytesOut: number; bytesIn: number }[]
  totals: { requests: number; served: Record<Served, number>; bytesOut: number; bytesIn: number }
  /** The busiest paths (a project), with what answered most of them. Empty for every project. */
  paths: { path: string; requests: number; errors: number; bytesOut: number; served: Served }[]
  /** The busiest hosts: the project's domains and deployment addresses. */
  hosts: { host: string; requests: number; bytesOut: number }[]
}

/* ── External APIs ───────────────────────────────────────────── */

/** Calls the apps made (`outgoing`): failed is no answer, or a 4xx or 5xx. */
export type ExternalStats = {
  range: Range
  bucketMs: number
  series: { t: number; ok: number; failed: number; p50: number; p95: number }[]
  totals: { calls: number; failed: number; p50Ms: number; p95Ms: number; bytes: number }
  hosts: { host: string; calls: number; failed: number; p50Ms: number; p95Ms: number; bytes: number }[]
  /** The busiest paths of every host. */
  paths: { host: string; path: string; calls: number; failed: number; p50Ms: number; p95Ms: number }[]
}

/* ── Middleware ──────────────────────────────────────────────── */

/** What a Next.js middleware did with a request (`requests.middleware`, crates/router/src/proxy/middleware.rs). */
export const MW_RESULTS = ['next', 'rewrite', 'redirect', 'answer', 'external', 'failed'] as const
export type MwResult = (typeof MW_RESULTS)[number]

export const MW_WORDS: Record<MwResult, { label: string; about: string; color: string }> = {
  next: { label: 'Continued', about: 'Let through to the page or route', color: 'var(--series)' },
  rewrite: { label: 'Rewrite', about: 'Rewritten to another path of the app', color: 'var(--tint-teal)' },
  redirect: { label: 'Redirect', about: 'Redirected', color: 'var(--warning)' },
  answer: { label: 'Answered', about: 'The middleware answered it itself', color: 'var(--tint-blue)' },
  external: { label: 'External rewrite', about: 'Rewritten to another site', color: 'var(--chart-3)' },
  failed: { label: 'Failed', about: 'The middleware threw or timed out', color: 'var(--error)' },
}

export const noneMw = (): Record<MwResult, number> => Object.fromEntries(MW_RESULTS.map((k) => [k, 0])) as Record<MwResult, number>

export type MiddlewareStats = {
  range: Range
  bucketMs: number
  /** False where this install's request log doesn't record the middleware yet. */
  recorded: boolean
  series: { t: number; results: Record<MwResult, number>; p50: number; p95: number }[]
  totals: { requests: number; results: Record<MwResult, number>; p50Ms: number; p95Ms: number }
  /** By path (a project), or by project (every project). */
  paths: { path: string; requests: number; failed: number; p95Ms: number; result: MwResult }[]
}

/* ── Cache ───────────────────────────────────────────────────── */

/** The paths the response cache had the most say in, and what it did with each. */
export type CachePaths = {
  recorded: boolean
  paths: { path: string; requests: number; served: number; hit: number; stale: number; miss: number }[]
}

/** The routes' search: a range a link names, but 24h (the default) left out. */
export const rangeSearch = (s: Record<string, unknown>): { range?: Range } => (isRange(s.range) && s.range !== '24h' ? { range: s.range } : {})
