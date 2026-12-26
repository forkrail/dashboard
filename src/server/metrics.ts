/*
 * The analytics store, asked what each page shows. The same tables and rules
 * as the CLI (crates/cli/src/observe.rs): the raw tables only with a time
 * range (logs, one request), rollups for charts and totals, `entry = 'https'`
 * for public traffic. Prices are the CLI's too (lib/usage.ts).
 */

import type { AppLine, LineFacet, LineFilters, LineStats, LogFacet, LogFilters, LogLine, LogRow, LogUpdate, Observability, OutgoingCall, Range, RequestLog, RouteStat, SeriesPoint, Share, Usage, UsageAloneSlice, UsageItem, UsageProjectBreakdown, UsageQuery, UsageSlice } from '../lib/data/types.ts'
import { RAN_CODE, SERVER_FN_PREFIX } from '../lib/data/types.ts'
import { USAGE_ITEMS, daysInCalendarMonthOf, filterUsage, resolveUsageWindow } from '../lib/usage.ts'
import { CACHE_RESULTS, type CacheSplit, type StartStats } from '../lib/next.ts'
import type { CdnOverview, CdnPoint, CdnTotals, IsrPoint, IsrTotals, NotCached, PathStep } from '../lib/cdn.ts'
import { MW_RESULTS, SERVED, noneMw, noneServed, type CachePaths, type ExternalStats, type FunctionStats, type MiddlewareStats, type MwResult, type RequestStats, type Served } from '../lib/observability.ts'
import { freeAllowances, type Meter } from '../lib/allowances.ts'
import { FILES, LEDGER_FREE, ledgerItems, type LedgerRow } from '../lib/ledger.ts'
import { accountUse, billQuestions } from './account-use.ts'
import { background, keyRequests, type BackgroundPart } from './background.ts'
import { HOME_REGION, cached } from './aws.ts'
import { BACKUP_GB_MONTH, READ_UNIT, TABLE_GB_MONTH, WRITE_UNIT, databaseUse, fixedParts, logStreamPart, networkTraffic, ownFunctions } from './costs.ts'
import { ARM_GB_SECOND, X86_GB_SECOND, betweenGb, egressGb } from './prices.ts'
import { keptOn, stored } from './storage.ts'
import { query, type Params } from './clickhouse.ts'
import { deploymentRecord, deploymentTargets, getProject, listProjects } from './state.ts'
import { PAGE_FRAMEWORKS, frameworkOf } from '../lib/frameworks.ts'
import { hasScheduleColumns } from './schedules.ts'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const GB = 1_073_741_824

const q4 = 'arrayMap(x -> if(isNaN(x), 0, x), quantilesTDigestMerge(0.5, 0.75, 0.95, 0.99)(r.duration))'
const projectIs = (col: string) => `({project:String} = '' OR ${col} = {project:String})`

/* ── projects page ───────────────────────────────────────────── */

export async function summaries24h(now: number) {
  const params = { from: Math.floor(now / HOUR) * HOUR - 23 * HOUR }
  const [hours, totals] = await Promise.all([
    query<{ project: string; t: number; requests: number }>(
      `SELECT r.project AS project, toUnixTimestamp(toStartOfHour(r.minute)) * 1000 AS t, sum(r.requests) AS requests
       FROM forkrail.requests_1m AS r
       WHERE r.minute >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND r.entry = 'https'
       GROUP BY project, t`,
      params,
    ),
    query<{ project: string; requests: number; errors: number; q: number[] }>(
      `SELECT r.project AS project, sum(r.requests) AS requests, sumIf(r.requests, r.status >= 500) AS errors, ${q4} AS q
       FROM forkrail.requests_1m AS r
       WHERE r.minute >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND r.entry = 'https'
       GROUP BY project`,
      params,
    ),
  ])
  const out = new Map<string, { requests24h: number; errors24h: number; p95Ms: number; spark: number[] }>()
  for (const t of totals) out.set(t.project, { requests24h: t.requests, errors24h: t.errors, p95Ms: Math.round(t.q[2] ?? 0), spark: Array(24).fill(0) })
  for (const h of hours) {
    const s = out.get(h.project)
    const i = Math.round((h.t - params.from) / HOUR)
    if (s && i >= 0 && i < 24) s.spark[i] = h.requests
  }
  return out
}

/* ── observability ───────────────────────────────────────────── */

const RANGES: Record<Range, { bucketMs: number; count: number; sql: string }> = {
  '1h': { bucketMs: MIN, count: 60, sql: 'toStartOfMinute(r.minute)' },
  '24h': { bucketMs: HOUR, count: 24, sql: 'toStartOfHour(r.minute)' },
  '7d': { bucketMs: 6 * HOUR, count: 28, sql: 'toStartOfInterval(r.minute, INTERVAL 6 HOUR)' },
}

export async function observability(project: string | undefined, range: Range, now: number): Promise<Observability> {
  const { bucketMs, count, sql } = RANGES[range]
  const end = Math.floor(now / bucketMs) * bucketMs
  const from = end - (count - 1) * bucketMs
  const p: Params = { project: project ?? '', from, hourFrom: Math.floor(from / HOUR) * HOUR }
  const window = `r.minute >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND r.entry = 'https' AND ${projectIs('r.project')}`

  const [series, totals, byRoute, cpu, countries, starts, regions, outgoing] = await Promise.all([
    query<{ t: number; ok: number; client: number; server: number; q: number[] }>(
      `SELECT toUnixTimestamp(${sql}) * 1000 AS t, sumIf(r.requests, r.status < 400) AS ok,
              sumIf(r.requests, r.status BETWEEN 400 AND 499) AS client, sumIf(r.requests, r.status >= 500) AS server,
              ${q4} AS q
       FROM forkrail.requests_1m AS r WHERE ${window} GROUP BY t ORDER BY t`,
      p,
    ),
    query<{ requests: number; errors: number; bytes_out: number; q: number[] }>(
      `SELECT sum(r.requests) AS requests, sumIf(r.requests, r.status >= 500) AS errors,
              sum(r.bytes_out) AS bytes_out, ${q4} AS q
       FROM forkrail.requests_1m AS r WHERE ${window}`,
      p,
    ),
    project
      ? query<{ route: string; requests: number; errors: number; bytes_out: number; cpu_ms: number; q: number[] }>(
          `SELECT p.path AS route, sum(p.requests) AS requests, sumIf(p.requests, p.status >= 500) AS errors, sum(p.bytes_out) AS bytes_out,
                  sum(p.cpu_us) / greatest(sum(p.cpu_measured), 1) / 1000 AS cpu_ms,
                  arrayMap(x -> if(isNaN(x), 0, x), quantilesTDigestMerge(0.5, 0.75, 0.95, 0.99)(p.duration)) AS q
           FROM forkrail.requests_paths_1h AS p
           WHERE p.project = {project:String} AND p.hour >= fromUnixTimestamp64Milli({hourFrom:Int64}, 'UTC')
           GROUP BY route ORDER BY requests DESC LIMIT 15`,
          p,
        )
      : query<{ route: string; requests: number; errors: number; bytes_out: number; cpu_ms: number; q: number[] }>(
          `SELECT r.project AS route, sum(r.requests) AS requests, sumIf(r.requests, r.status >= 500) AS errors, sum(r.bytes_out) AS bytes_out,
                  0 AS cpu_ms, ${q4} AS q
           FROM forkrail.requests_1m AS r WHERE ${window} GROUP BY route ORDER BY requests DESC LIMIT 40`,
          p,
        ),
    query<{ project: string; cpu_ms: number }>(
      `SELECT p.project AS project, sum(p.cpu_us) / greatest(sum(p.cpu_measured), 1) / 1000 AS cpu_ms
       FROM forkrail.requests_paths_1h AS p
       WHERE ${projectIs('p.project')} AND p.hour >= fromUnixTimestamp64Milli({hourFrom:Int64}, 'UTC')
       GROUP BY project`,
      p,
    ),
    query<{ key: string; value: number }>(
      `SELECT if(g.country = '', '-', g.country) AS key, sum(g.requests) AS value
       FROM forkrail.requests_geo_1h AS g
       WHERE ${projectIs('g.project')} AND g.hour >= fromUnixTimestamp64Milli({hourFrom:Int64}, 'UTC')
       GROUP BY key ORDER BY value DESC LIMIT 12`,
      p,
    ),
    // How each request got its worker, by bucket: the cold starts below are counted from it, as `starts` counts them.
    query<{ t: number; key: string; value: number }>(
      `SELECT toUnixTimestamp(${WINDOW_SQL[range]}) * 1000 AS t, if(q.start = '', 'unknown', q.start) AS key, count() AS value
       FROM forkrail.requests AS q
       WHERE ${projectIs('q.project')} AND q.time >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND q.entry = 'https'
       GROUP BY t, key`,
      p,
    ),
    query<{ key: string; value: number }>(
      `SELECT r.region AS key, sum(r.requests) AS value FROM forkrail.requests_1m AS r WHERE ${window} AND r.region != ''
       GROUP BY key ORDER BY value DESC`,
      p,
    ),
    query<{ key: string; value: number; errors: number; p95: number }>(
      `SELECT o.host AS key, sum(o.calls) AS value, sum(o.failed) + sumIf(o.calls, o.status >= 400) AS errors,
              arrayMap(x -> if(isNaN(x), 0, x), quantilesTDigestMerge(0.5, 0.75, 0.95, 0.99)(o.duration))[3] AS p95
       FROM forkrail.outgoing_1h AS o
       WHERE ${projectIs('o.project')} AND o.hour >= fromUnixTimestamp64Milli({hourFrom:Int64}, 'UTC')
       GROUP BY key ORDER BY value DESC LIMIT 10`,
      p,
    ),
  ])

  const byT = new Map(series.map((s) => [s.t, s]))
  // A cold start is a request whose worker was a new environment started while it waited (the
  // router's `start`), out of the requests a function answered: the observability page's card
  // (`starts`) counts the same. Not `requests_1m.waited_cold`, which is any wait of 300 ms or
  // more, for a new environment or for room on a busy one, out of every request.
  const coldAt = new Map<number, number>()
  const byStart = new Map<string, number>()
  for (const s of starts) {
    byStart.set(s.key, (byStart.get(s.key) ?? 0) + s.value)
    if (s.key === 'cold') coldAt.set(s.t, s.value)
  }
  const cold = byStart.get('cold') ?? 0
  const ran = (byStart.get('warm') ?? 0) + (byStart.get('thaw') ?? 0) + cold
  const points: SeriesPoint[] = Array.from({ length: count }, (_, i) => {
    const t = from + i * bucketMs
    const s = byT.get(t)
    return { t, ok: s?.ok ?? 0, client: s?.client ?? 0, server: s?.server ?? 0, p50: Math.round(s?.q[0] ?? 0), p75: Math.round(s?.q[1] ?? 0), p95: Math.round(s?.q[2] ?? 0), cold: coldAt.get(t) ?? 0, cpuMs: 0, memMb: 0 }
  })
  const t = totals[0] ?? { requests: 0, errors: 0, bytes_out: 0, q: [0, 0, 0, 0] }
  const cpuByProject = new Map(cpu.map((c) => [c.project, c.cpu_ms]))
  const cpuAll = cpu.length ? cpu.reduce((a, c) => a + c.cpu_ms, 0) / cpu.length : 0
  const routes: RouteStat[] = byRoute.map((r) => ({
    route: r.route,
    requests: r.requests,
    errors: r.errors,
    p95Ms: Math.round(r.q[2] ?? 0),
    cpuMs: Math.round((project ? r.cpu_ms : (cpuByProject.get(r.route) ?? 0)) * 10) / 10,
    bytesOut: r.bytes_out,
  }))
  const START: Record<string, string> = { warm: 'Warm', thaw: 'Quick start', cold: 'Cold start', unknown: 'Not recorded' }
  return {
    range,
    bucketMs,
    series: points,
    routes,
    countries: countries.map((c) => ({ key: c.key, label: c.key, value: c.value })),
    starts: [...byStart].sort((a, b) => b[1] - a[1]).map(([key, value]): Share => ({ key, label: START[key] ?? key, value })),
    outgoing: outgoing.map((o) => ({ key: o.key, label: o.key, value: o.value, p95Ms: Math.round(o.p95), errors: o.errors })),
    regions: regions.map((r) => ({ key: r.key, label: r.key, value: r.value })),
    totals: {
      requests: t.requests,
      errors: t.errors,
      p50Ms: Math.round(t.q[0] ?? 0),
      p75Ms: Math.round(t.q[1] ?? 0),
      p95Ms: Math.round(t.q[2] ?? 0),
      coldPct: ran ? (cold / ran) * 100 : 0,
      cpuMs: Math.round((project ? (cpuByProject.get(project) ?? 0) : cpuAll) * 10) / 10,
      bytesOut: t.bytes_out,
    },
  }
}

/* ── starts, and the response cache over time ────────────────── */

const WINDOW_SQL: Record<Range, string> = {
  '1h': 'toStartOfMinute(q.time)',
  '24h': 'toStartOfHour(q.time)',
  '7d': 'toStartOfInterval(q.time, INTERVAL 6 HOUR)',
}

/** The window a range covers: whole buckets, the last one still filling, as `observability` has it. */
function windowOf(range: Range, now: number) {
  const { bucketMs, count } = RANGES[range]
  const end = Math.floor(now / bucketMs) * bucketMs
  return { bucketMs, count, from: end - (count - 1) * bucketMs }
}

/**
 * How public requests got their worker over a window (`requests.start`: warm,
 * thaw, cold), and how long the cold ones waited for theirs (`queue_ms`:
 * a new environment starting, the app's own start included). Requests no
 * function answered (files, the cache, redirects) have no start and aren't
 * counted. With it, the environments that were started in the window
 * (`invocations`, `env_invocations = 1`): how long each took to be ready and
 * how much of that was the app starting.
 *
 * The dashboard's own queries: `forkrail logs` (crates/cli/src/observe.rs) has none like them.
 */
export async function starts(project: string | undefined, range: Range, now: number): Promise<StartStats> {
  const { bucketMs, count, from } = windowOf(range, now)
  const p: Params = { project: project ?? '', from }
  const [rows, envs] = await Promise.all([
    query<{ t: number; warm: number; thaw: number; cold: number; cq: number[] }>(
      `SELECT toUnixTimestamp(${WINDOW_SQL[range]}) * 1000 AS t,
              countIf(q.start = 'warm') AS warm, countIf(q.start = 'thaw') AS thaw, countIf(q.start = 'cold') AS cold,
              arrayMap(x -> if(isNaN(x), 0, x), quantilesTDigestIf(0.5, 0.95)(q.queue_ms, q.start = 'cold')) AS cq
       FROM forkrail.requests AS q
       WHERE ${projectIs('q.project')} AND q.time >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND q.entry = 'https' AND q.start != ''
       GROUP BY t ORDER BY t`,
      p,
    ),
    query<{ started: number; cq: number[]; app: number }>(
      `SELECT countIf(i.env_invocations = 1) AS started,
              arrayMap(x -> if(isNaN(x), 0, x), quantilesTDigestIf(0.5, 0.95)(ifNull(i.connect_ms, 0), i.env_invocations = 1)) AS cq,
              ifNotFinite(avgIf(i.app_start_ms, i.env_invocations = 1 AND i.app_start_ms > 0), 0) AS app
       FROM forkrail.invocations AS i
       WHERE ${projectIs('i.project')} AND i.time >= fromUnixTimestamp64Milli({from:Int64}, 'UTC')`,
      p,
    ).catch(() => null),
  ])
  // One query more for the window's own quantiles: a bucket's can't be added up.
  const whole = await query<{ cq: number[] }>(
    `SELECT arrayMap(x -> if(isNaN(x), 0, x), quantilesTDigestIf(0.5, 0.95)(q.queue_ms, q.start = 'cold')) AS cq
     FROM forkrail.requests AS q
     WHERE ${projectIs('q.project')} AND q.time >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND q.entry = 'https' AND q.start = 'cold'`,
    p,
  )
  const byT = new Map(rows.map((r) => [r.t, r]))
  const series = Array.from({ length: count }, (_, i) => {
    const t = from + i * bucketMs
    const r = byT.get(t)
    return { t, warm: r?.warm ?? 0, thaw: r?.thaw ?? 0, cold: r?.cold ?? 0, coldP50Ms: Math.round(r?.cq[0] ?? 0), coldP95Ms: Math.round(r?.cq[1] ?? 0) }
  })
  const sum = (k: 'warm' | 'thaw' | 'cold') => series.reduce((n, s) => n + s[k], 0)
  const e = envs?.[0]
  return {
    range,
    bucketMs,
    series,
    totals: { warm: sum('warm'), thaw: sum('thaw'), cold: sum('cold'), coldP50Ms: Math.round(whole[0]?.cq[0] ?? 0), coldP95Ms: Math.round(whole[0]?.cq[1] ?? 0) },
    environments: e ? { started: e.started, readyP50Ms: Math.round(e.cq[0] ?? 0), readyP95Ms: Math.round(e.cq[1] ?? 0), appStartMs: Math.round(e.app) } : null,
  }
}

/**
 * What the response cache did with a project's public requests over a window
 * (`requests.cache`: HIT, STALE, PRERENDER, REVALIDATED, MISS, BYPASS), by
 * bucket. The router's own regenerations (`background`, `peer`) are no
 * visitor's request and are left out. A store without the column answers
 * `recorded: false`. The dashboard's own query, as `starts` is.
 */
export async function cacheSplit(project: string | undefined, range: Range, now: number): Promise<CacheSplit> {
  const { bucketMs, count, from } = windowOf(range, now)
  const zero = () => ({ HIT: 0, STALE: 0, PRERENDER: 0, REVALIDATED: 0, MISS: 0, BYPASS: 0 })
  const blank = () => Array.from({ length: count }, (_, i) => ({ t: from + i * bucketMs, ...zero() }))
  const has = await c16Columns().catch(() => ({ cache: false }))
  if (!has.cache) return { range, bucketMs, recorded: false, series: blank(), totals: zero() }
  const rows = await query<{ t: number; cache: string; n: number }>(
    `SELECT toUnixTimestamp(${WINDOW_SQL[range]}) * 1000 AS t, q.cache AS cache, count() AS n
     FROM forkrail.requests AS q
     WHERE ${projectIs('q.project')} AND q.time >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND q.entry = 'https'
       AND q.cache IN {results:Array(String)}
     GROUP BY t, cache ORDER BY t`,
    { project: project ?? '', from, results: [...CACHE_RESULTS] },
  )
  const series = blank()
  const totals = zero()
  for (const r of rows) {
    const point = series[Math.round((r.t - from) / bucketMs)]
    const key = CACHE_RESULTS.find((k) => k === r.cache)
    if (!point || !key) continue
    point[key] += r.n
    totals[key] += r.n
  }
  return { range, bucketMs, recorded: true, series, totals }
}

/* ── the Observability tabs (lib/observability.ts) ───────────── */

/**
 * What answered a request, from the router's outcome (crates/router/src/proxy.rs), as the logs'
 * `served` facet has it, with the firewall's own answers apart: its files, the response cache, an
 * image, the middleware's own answer, a redirect, a site elsewhere, the firewall, the router's 404
 * (or a rule's status), else the function (`start` set, or an outcome only a function's request has).
 */
const SERVED_SQL = `multiIf(
  q.outcome IN ('static', 'static_failed'), 'static', q.outcome = 'cache', 'cache', startsWith(q.outcome, 'image_'), 'image',
  q.outcome = 'middleware', 'middleware', q.outcome IN ('redirect', 'redirect_failed'), 'redirect',
  q.outcome IN ('external', 'external_failed'), 'external', q.outcome IN ('firewall', 'rate_limit_api'), 'firewall',
  q.outcome IN ('not_found', 'routed', 'rules_unavailable'), 'not_found',
  q.start != '' OR q.outcome IN ('ok', 'timeout', 'worker_failed', 'unavailable', 'client_gone'), 'function', 'other')`

/**
 * For a top list grouped by path: past 200,000 distinct keys, the rest of the rows go only to the
 * keys already seen (`group_by_overflow_mode = 'any'`), so an app calling a URL per listing can't
 * make one query hold the analytics box's memory. The busiest come first either way.
 */
const TOP_LIST = "SETTINGS max_rows_to_group_by = 200000, group_by_overflow_mode = 'any'"

const quantiles = (col: string) => `arrayMap(x -> if(isNaN(x), 0, x), quantilesTDigest(0.5, 0.75, 0.95)(${col}))`
/** `p75` or the mean of a column measured on some rows only (the `If` combinator over the rows that have it): -1 where none has it. */
const measured = (how: 'p75' | 'avg', col: string) =>
  `ifNotFinite(${how === 'p75' ? 'quantileTDigestIf(0.75)' : 'avgIf'}(ifNull(${col}, 0), ${col} IS NOT NULL), -1)`
const orNull = (v: number) => (v < 0 ? null : v)
const round1 = (v: number) => Math.round(v * 10) / 10

/** The window's buckets, empty, for a series to fill by `t`. */
function blankSeries<T>(range: Range, now: number, empty: () => T): { bucketMs: number; from: number; points: ({ t: number } & T)[] } {
  const { bucketMs, count, from } = windowOf(range, now)
  return { bucketMs, from, points: Array.from({ length: count }, (_, i) => ({ t: from + i * bucketMs, ...empty() })) }
}

/**
 * The requests a function answered: by status and how long they took, by bucket; CPU, memory and
 * time to first byte over the window; and by route (a project's templates) or by project. How
 * they got their worker is `starts`.
 */
export async function functionStats(project: string | undefined, range: Range, now: number): Promise<FunctionStats> {
  const { bucketMs, from, points } = blankSeries(range, now, () => ({ ok: 0, client: 0, server: 0, p50: 0, p75: 0, p95: 0 }))
  const p: Params = { project: project ?? '', from }
  const where = `${projectIs('q.project')} AND q.time >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND q.entry = 'https' AND q.start != ''`
  const key = project ? "if(q.route != '', q.route, q.path)" : 'q.project'
  const [series, totals, routes] = await Promise.all([
    query<{ t: number; ok: number; client: number; server: number; q: number[] }>(
      `SELECT toUnixTimestamp(${WINDOW_SQL[range]}) * 1000 AS t, countIf(q.status < 400) AS ok, countIf(q.status BETWEEN 400 AND 499) AS client,
              countIf(q.status >= 500) AS server, ${quantiles('q.total_ms')} AS q
       FROM forkrail.requests AS q WHERE ${where} GROUP BY t ORDER BY t`,
      p,
    ),
    query<{ requests: number; errors: number; q: number[]; ttfb: number; cpu: number; mem: number; configured: number }>(
      `SELECT count() AS requests, countIf(q.status >= 500) AS errors, ${quantiles('q.total_ms')} AS q,
              ${measured('p75', 'q.ttfb_ms')} AS ttfb, ${measured('p75', 'q.cpu_us')} AS cpu,
              ${measured('avg', 'q.rss_kb')} AS mem, argMax(q.memory_mb, q.time) AS configured
       FROM forkrail.requests AS q WHERE ${where}`,
      p,
    ),
    query<{ key: string; requests: number; errors: number; p75: number; cpu: number; mem: number; cold: number }>(
      `SELECT ${key} AS key, count() AS requests, countIf(q.status >= 500) AS errors, ifNotFinite(quantileTDigest(0.75)(q.total_ms), 0) AS p75,
              ${measured('p75', 'q.cpu_us')} AS cpu, ${measured('avg', 'q.rss_kb')} AS mem, countIf(q.start = 'cold') AS cold
       FROM forkrail.requests AS q WHERE ${where} GROUP BY key ORDER BY requests DESC LIMIT 50 ${TOP_LIST}`,
      p,
    ),
  ])
  const byT = new Map(series.map((s) => [s.t, s]))
  const t = totals[0]
  return {
    range,
    bucketMs,
    series: points.map((pt) => {
      const s = byT.get(pt.t)
      return s ? { t: pt.t, ok: s.ok, client: s.client, server: s.server, p50: Math.round(s.q[0] ?? 0), p75: Math.round(s.q[1] ?? 0), p95: Math.round(s.q[2] ?? 0) } : pt
    }),
    totals: {
      requests: t?.requests ?? 0,
      errors: t?.errors ?? 0,
      p50Ms: Math.round(t?.q[0] ?? 0),
      p75Ms: Math.round(t?.q[1] ?? 0),
      p95Ms: Math.round(t?.q[2] ?? 0),
      ttfbP75Ms: t && t.requests ? orNull(Math.round(t.ttfb)) : null,
      cpuP75Ms: t && t.requests && t.cpu >= 0 ? round1(t.cpu / 1000) : null,
      memoryMb: t && t.requests && t.mem >= 0 ? Math.round(t.mem / 1024) : null,
      // Every project's functions are given different amounts: only one project's says something.
      configuredMb: project && t?.configured ? t.configured : null,
    },
    routes: routes.map((r) => ({
      key: r.key,
      requests: r.requests,
      errors: r.errors,
      p75Ms: Math.round(r.p75),
      cpuP75Ms: r.cpu < 0 ? null : round1(r.cpu / 1000),
      memoryMb: r.mem < 0 ? null : Math.round(r.mem / 1024),
      cold: r.cold,
    })),
  }
}

/** Every public request: what answered it and the data each way, by bucket; the busiest paths (a project's) and hosts. */
export async function requestStats(project: string | undefined, range: Range, now: number): Promise<RequestStats> {
  const { bucketMs, from, points } = blankSeries(range, now, () => ({ served: noneServed(), bytesOut: 0, bytesIn: 0 }))
  const p: Params = { project: project ?? '', from }
  const where = `${projectIs('q.project')} AND q.time >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND q.entry = 'https'`
  const [rows, paths, hosts] = await Promise.all([
    query<{ t: number; served: string; n: number; bytes_out: number; bytes_in: number }>(
      `SELECT toUnixTimestamp(${WINDOW_SQL[range]}) * 1000 AS t, ${SERVED_SQL} AS served, count() AS n,
              sum(q.bytes_out) AS bytes_out, sum(ifNull(q.bytes_in, 0)) AS bytes_in
       FROM forkrail.requests AS q WHERE ${where} GROUP BY t, served`,
      p,
    ),
    project
      ? query<{ path: string; requests: number; errors: number; bytes_out: number; served: string }>(
          `SELECT q.path AS path, count() AS requests, countIf(q.status >= 500) AS errors, sum(q.bytes_out) AS bytes_out, topK(1)(${SERVED_SQL})[1] AS served
           FROM forkrail.requests AS q WHERE ${where} GROUP BY path ORDER BY requests DESC LIMIT 20 ${TOP_LIST}`,
          p,
        )
      : Promise.resolve([]),
    query<{ host: string; requests: number; bytes_out: number }>(
      `SELECT r.host AS host, sum(r.requests) AS requests, sum(r.bytes_out) AS bytes_out
       FROM forkrail.requests_1m AS r
       WHERE ${projectIs('r.project')} AND r.minute >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND r.entry = 'https'
       GROUP BY host ORDER BY requests DESC LIMIT 12`,
      p,
    ),
  ])
  const servedOf = (v: string): Served => SERVED.find((k) => k === v) ?? 'other'
  const totals = { requests: 0, served: noneServed(), bytesOut: 0, bytesIn: 0 }
  for (const r of rows) {
    const point = points[Math.round((r.t - from) / bucketMs)]
    if (!point) continue
    const k = servedOf(r.served)
    point.served[k] += r.n
    point.bytesOut += r.bytes_out
    point.bytesIn += r.bytes_in
    totals.requests += r.n
    totals.served[k] += r.n
    totals.bytesOut += r.bytes_out
    totals.bytesIn += r.bytes_in
  }
  return {
    range,
    bucketMs,
    series: points,
    totals,
    paths: paths.map((r) => ({ path: r.path, requests: r.requests, errors: r.errors, bytesOut: r.bytes_out, served: servedOf(r.served) })),
    hosts: hosts.map((h) => ({ host: h.host, requests: h.requests, bytesOut: h.bytes_out })),
  }
}

/**
 * The calls apps made, by bucket and by host, and their busiest paths. Over a day or a week the
 * hourly rollup answers (`outgoing_1h`); the last hour, by the minute, the calls themselves.
 */
export async function externalStats(project: string | undefined, range: Range, now: number): Promise<ExternalStats> {
  const { bucketMs, from, points } = blankSeries(range, now, () => ({ ok: 0, failed: 0, p50: 0, p95: 0 }))
  const p: Params = { project: project ?? '', from }
  const rolled = range !== '1h'
  const src = rolled
    ? {
        from: `forkrail.outgoing_1h AS o WHERE ${projectIs('o.project')} AND o.hour >= fromUnixTimestamp64Milli({from:Int64}, 'UTC')`,
        t: range === '24h' ? 'toStartOfHour(o.hour)' : 'toStartOfInterval(o.hour, INTERVAL 6 HOUR)',
        calls: 'sum(o.calls)',
        failed: 'sum(o.failed) + sumIf(o.calls, o.status >= 400)',
        bytes: 'sum(o.bytes)',
        q: 'arrayMap(x -> if(isNaN(x), 0, x), quantilesTDigestMerge(0.5, 0.75, 0.95, 0.99)(o.duration))',
      }
    : {
        from: `forkrail.outgoing AS o WHERE ${projectIs('o.project')} AND o.time >= fromUnixTimestamp64Milli({from:Int64}, 'UTC')`,
        t: 'toStartOfMinute(o.time)',
        calls: 'count()',
        failed: 'countIf(o.status = 0 OR o.status >= 400)',
        bytes: 'sum(ifNull(o.bytes, 0))',
        q: 'arrayMap(x -> if(isNaN(x), 0, x), quantilesTDigest(0.5, 0.75, 0.95, 0.99)(o.duration_ms))',
      }
  type Row = { calls: number; failed: number; bytes: number; q: number[] }
  const [series, totals, hosts, paths] = await Promise.all([
    query<Row & { t: number }>(`SELECT toUnixTimestamp(${src.t}) * 1000 AS t, ${src.calls} AS calls, ${src.failed} AS failed, ${src.bytes} AS bytes, ${src.q} AS q FROM ${src.from} GROUP BY t ORDER BY t`, p),
    query<Row>(`SELECT ${src.calls} AS calls, ${src.failed} AS failed, ${src.bytes} AS bytes, ${src.q} AS q FROM ${src.from}`, p),
    query<Row & { host: string }>(
      `SELECT o.host AS host, ${src.calls} AS calls, ${src.failed} AS failed, ${src.bytes} AS bytes, ${src.q} AS q FROM ${src.from} GROUP BY host ORDER BY calls DESC LIMIT 25`,
      p,
    ),
    query<{ host: string; path: string; calls: number; failed: number; q: number[] }>(
      `SELECT o.host AS host, o.path AS path, count() AS calls, countIf(o.status = 0 OR o.status >= 400) AS failed,
              arrayMap(x -> if(isNaN(x), 0, x), quantilesTDigest(0.5, 0.95)(o.duration_ms)) AS q
       FROM forkrail.outgoing AS o
       WHERE ${projectIs('o.project')} AND o.time >= fromUnixTimestamp64Milli({from:Int64}, 'UTC')
       GROUP BY host, path ORDER BY calls DESC LIMIT 25 ${TOP_LIST}`,
      p,
    ),
  ])
  const byT = new Map(series.map((s) => [s.t, s]))
  const t = totals[0]
  return {
    range,
    bucketMs,
    series: points.map((pt) => {
      const s = byT.get(pt.t)
      return s ? { t: pt.t, ok: Math.max(0, s.calls - s.failed), failed: s.failed, p50: Math.round(s.q[0] ?? 0), p95: Math.round(s.q[2] ?? 0) } : pt
    }),
    totals: { calls: t?.calls ?? 0, failed: t?.failed ?? 0, p50Ms: Math.round(t?.q[0] ?? 0), p95Ms: Math.round(t?.q[2] ?? 0), bytes: t?.bytes ?? 0 },
    hosts: hosts.map((h) => ({ host: h.host, calls: h.calls, failed: h.failed, p50Ms: Math.round(h.q[0] ?? 0), p95Ms: Math.round(h.q[2] ?? 0), bytes: h.bytes })),
    paths: paths.map((r) => ({ host: r.host, path: r.path, calls: r.calls, failed: r.failed, p50Ms: Math.round(r.q[0] ?? 0), p95Ms: Math.round(r.q[1] ?? 0) })),
  }
}

/** What Next.js middleware did with requests (`requests.middleware`, `middleware_ms`), by bucket, and by path (a project's) or project. */
export async function middlewareStats(project: string | undefined, range: Range, now: number): Promise<MiddlewareStats> {
  const { bucketMs, from, points } = blankSeries(range, now, () => ({ results: noneMw(), p50: 0, p95: 0 }))
  const blank: MiddlewareStats = { range, bucketMs, recorded: false, series: points, totals: { requests: 0, results: noneMw(), p50Ms: 0, p95Ms: 0 }, paths: [] }
  const has = await c16Columns().catch(() => ({ middleware: false }))
  if (!has.middleware) return blank
  const p: Params = { project: project ?? '', from }
  const where = `${projectIs('q.project')} AND q.time >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND q.entry = 'https' AND q.middleware != ''`
  const took = 'arrayMap(x -> if(isNaN(x), 0, x), quantilesTDigestIf(0.5, 0.95)(ifNull(q.middleware_ms, 0), q.middleware_ms IS NOT NULL))'
  const [rows, timing, totals, paths] = await Promise.all([
    query<{ t: number; result: string; n: number }>(
      `SELECT toUnixTimestamp(${WINDOW_SQL[range]}) * 1000 AS t, q.middleware AS result, count() AS n FROM forkrail.requests AS q WHERE ${where} GROUP BY t, result`,
      p,
    ),
    query<{ t: number; q: number[] }>(`SELECT toUnixTimestamp(${WINDOW_SQL[range]}) * 1000 AS t, ${took} AS q FROM forkrail.requests AS q WHERE ${where} GROUP BY t`, p),
    query<{ requests: number; q: number[] }>(`SELECT count() AS requests, ${took} AS q FROM forkrail.requests AS q WHERE ${where}`, p),
    query<{ key: string; requests: number; failed: number; p95: number; result: string }>(
      `SELECT ${project ? 'q.path' : 'q.project'} AS key, count() AS requests, countIf(q.middleware = 'failed') AS failed,
              ifNotFinite(quantileTDigestIf(0.95)(ifNull(q.middleware_ms, 0), q.middleware_ms IS NOT NULL), 0) AS p95, topK(1)(q.middleware)[1] AS result
       FROM forkrail.requests AS q WHERE ${where} GROUP BY key ORDER BY requests DESC LIMIT 20 ${TOP_LIST}`,
      p,
    ),
  ])
  const resultOf = (v: string): MwResult | undefined => MW_RESULTS.find((k) => k === v)
  const results = noneMw()
  for (const r of rows) {
    const point = points[Math.round((r.t - from) / bucketMs)]
    const k = resultOf(r.result)
    if (!point || !k) continue
    point.results[k] += r.n
    results[k] += r.n
  }
  for (const s of timing) {
    const point = points[Math.round((s.t - from) / bucketMs)]
    if (!point) continue
    point.p50 = Math.round(s.q[0] ?? 0)
    point.p95 = Math.round(s.q[1] ?? 0)
  }
  const t = totals[0]
  return {
    ...blank,
    recorded: true,
    totals: { requests: t?.requests ?? 0, results, p50Ms: Math.round(t?.q[0] ?? 0), p95Ms: Math.round(t?.q[1] ?? 0) },
    paths: paths.map((r) => ({ path: r.key, requests: r.requests, failed: r.failed, p95Ms: Math.round(r.p95), result: resultOf(r.result) ?? 'next' })),
  }
}

/** The paths (a project) or projects the response cache had the most say in, and what it did with each. */
export async function cachePaths(project: string | undefined, range: Range, now: number): Promise<CachePaths> {
  const { from } = windowOf(range, now)
  const has = await c16Columns().catch(() => ({ cache: false }))
  if (!has.cache) return { recorded: false, paths: [] }
  const rows = await query<{ key: string; requests: number; served: number; hit: number; stale: number; miss: number }>(
    `SELECT ${project ? 'q.path' : 'q.project'} AS key, count() AS requests, countIf(q.cache IN ('HIT', 'STALE', 'PRERENDER')) AS served,
            countIf(q.cache = 'HIT') AS hit, countIf(q.cache = 'STALE') AS stale, countIf(q.cache IN ('MISS', 'BYPASS')) AS miss
     FROM forkrail.requests AS q
     WHERE ${projectIs('q.project')} AND q.time >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND q.entry = 'https'
       AND q.cache IN {results:Array(String)}
     GROUP BY key ORDER BY requests DESC LIMIT 20 ${TOP_LIST}`,
    { project: project ?? '', from, results: [...CACHE_RESULTS] },
  )
  return { recorded: true, paths: rows.map(({ key, ...r }) => ({ path: key, ...r })) }
}

/* ── logs ────────────────────────────────────────────────────── */

export type { LogFacet, LogFilters } from '../lib/data/types.ts'
const FACETS: LogFacet[] = ['status', 'environment', 'start', 'project', 'route', 'type', 'method', 'host', 'deploy', 'region', 'country', 'served', 'output', 'schedule', 'cache', 'middleware', 'skew']
/** Facets whose column the store may not have yet, and only rows that have a value list. */
const NEWER: Partial<Record<LogFacet, keyof C16Columns>> = { cache: 'cache', middleware: 'middleware', skew: 'skew' }
const SPARSE: LogFacet[] = ['type', 'output', 'schedule', 'cache', 'middleware', 'skew']

/**
 * The requests in the window that printed a line (`cond` narrows which). Lines
 * are printed while a request runs, before the router logs it as finished, so
 * the window reaches back a quarter of an hour for long ones.
 */
const printed = (cond: string) => `q.request IN (SELECT a.request FROM forkrail.app_logs AS a
    WHERE ${projectIs('a.project')} AND a.time > fromUnixTimestamp64Milli({from:Int64}, 'UTC') - INTERVAL 15 MINUTE
      AND a.time <= fromUnixTimestamp64Milli({to:Int64}, 'UTC') + INTERVAL 1 MINUTE AND a.request != ''${cond})`

/**
 * Which of C16's columns `requests` has (deploy/aws/clickhouse/schema.sql,
 * 2026-11-16: `skew`, `middleware` and `middleware_ms`, `cache`): the dashboard
 * may be newer than the store, and a query naming a column it lacks fails.
 */
type C16Columns = { cache: boolean; middleware: boolean; skew: boolean }
export const c16Columns = cached(60_000, async (): Promise<C16Columns> => {
  const cols = await query<{ name: string }>(
    `SELECT c.name AS name FROM system.columns AS c
     WHERE c.database = currentDatabase() AND c.table = 'requests' AND c.name IN ('cache', 'middleware', 'middleware_ms', 'skew')`,
  )
  const has = new Set(cols.map((c) => c.name))
  return { cache: has.has('cache'), middleware: has.has('middleware') && has.has('middleware_ms'), skew: has.has('skew') }
})

const FACET_SQL: Record<LogFacet, string> = {
  status: "multiIf(q.status >= 500 OR q.status = 0, '5xx', q.status >= 400, '4xx', q.status >= 300, '3xx', '2xx')",
  // Rows from before the router tagged them get their deployment's target from routes.json.
  environment: "if(q.environment != '', q.environment, transform(q.deployment, {depIds:Array(String)}, {depTargets:Array(String)}, 'production'))",
  start: "if(q.start = '', 'unknown', q.start)",
  project: 'q.project',
  route: "if(q.route != '', q.route, q.path)",
  region: 'q.region',
  country: "if(q.country = '', '-', q.country)",
  // What answered, from the router's outcome (crates/router/src/proxy.rs): its files, a redirect, a
  // site elsewhere (an external rewrite), the firewall (a rule, a rate limit), Web Analytics' own
  // paths, a paused project, the router itself (a 404, a rule's status, a request it refused), or else
  // the function. The response cache (`cache`), image optimization (`image_*`) and Routing
  // Middleware's own answers have theirs. As `servedBy` in lib/data/fixtures.ts.
  served: `multiIf(q.outcome IN ('static', 'static_failed'), 'static', q.outcome IN ('redirect', 'redirect_failed'), 'redirect',
    q.outcome IN ('external', 'external_failed'), 'external', q.outcome IN ('firewall', 'rate_limit_api'), 'blocked',
    startsWith(q.outcome, 'insights'), 'analytics', q.outcome = 'paused', 'paused',
    q.outcome IN ('not_found', 'routed', 'rules_unavailable', 'bad_request', 'loop', 'too_large', 'headers_too_large'), 'router',
    q.outcome = 'cache', 'cache', q.outcome = 'middleware', 'middleware', startsWith(q.outcome, 'image_'), 'image', 'function')`,
  // The worst its printed lines say: an error, a warning, only info; '' for a request that printed nothing.
  output: `multiIf(${printed(" AND a.level = 'error'")}, 'error', ${printed(" AND a.level = 'warning'")}, 'warning', ${printed('')}, 'info', '')`,
  // A schedule's runs, by its key; visitors' requests have none, so choosing one shows runs only.
  schedule: 'q.schedule',
  // What the response cache did (its cache-status header's value), Routing Middleware said, skew protection made of it.
  cache: 'q.cache',
  middleware: 'q.middleware',
  skew: 'q.skew',
  // Set per query by `facetSql`: it needs the projects that draw pages, and the schedule columns if the store has them.
  type: '',
  method: 'q.method',
  host: 'q.host',
  deploy: 'q.deployment',
}

/** The projects built with a framework that draws pages (`PAGE_FRAMEWORKS`), by their production deployment's record. */
const pageProjects = cached(5 * 60_000, async (): Promise<string[]> => {
  const projects = await listProjects()
  const named = await Promise.all(projects.map((p) => (p.production ? deploymentRecord(p.production).then((r) => frameworkOf(r?.framework), () => undefined) : undefined)))
  return projects.filter((_, i) => named[i] && PAGE_FRAMEWORKS.has(named[i]!)).map((p) => p.name)
})

/** What kind of request ran the app's code (`RequestType` in lib/data/types.ts; `requestTypeOf` in lib/data/fixtures.ts), '' for any other. */
const typeSql = (schedules: boolean) => `multiIf(${FACET_SQL.served} NOT IN ('${RAN_CODE.join("', '")}'), '',${schedules ? " q.schedule != '', 'cron'," : ''}
    startsWith(q.path, '${SERVER_FN_PREFIX}'), 'server_fn', position(q.query, '_rsc=') > 0, 'rsc',
    q.path = '/api' OR startsWith(q.path, '/api/') OR NOT has({pages:Array(String)}, q.project), 'api',
    q.method NOT IN ('GET', 'HEAD'), 'server_fn', 'page')`
const facetSql = (k: LogFacet, schedules: boolean) => (k === 'type' ? typeSql(schedules) : FACET_SQL[k])

async function filterSql(project: string | undefined, f: LogFilters, from: number, to: number, skip?: LogFacet) {
  const [targets, schedules, c16, pages] = await Promise.all([
    deploymentTargets(),
    hasScheduleColumns(),
    c16Columns().catch(() => ({ cache: false, middleware: false, skew: false })),
    pageProjects().catch(() => [] as string[]),
  ])
  const params: Params = {
    project: project ?? '',
    from,
    to,
    depIds: [...targets.keys()],
    depTargets: [...targets.values()],
    pages,
  }
  const where = [projectIs('q.project'), "q.time > fromUnixTimestamp64Milli({from:Int64}, 'UTC')", "q.time <= fromUnixTimestamp64Milli({to:Int64}, 'UTC')"]
  for (const k of FACETS) {
    if (k === skip) continue
    const vals = f[k]
    if (!vals?.length) continue
    // A store without the schedule columns has no runs to choose; nor one without C16's columns their values.
    if ((k === 'schedule' && !schedules) || (NEWER[k] && !c16[NEWER[k]])) {
      where.push('0')
      continue
    }
    params[`f_${k}`] = vals
    where.push(`${facetSql(k, schedules)} IN {f_${k}:Array(String)}`)
  }
  // Requests: only what ran the app's code (its function, its middleware, a page the cache kept from it),
  // less its pages' server function calls.
  if (f.view === 'requests') where.push(`${FACET_SQL.served} IN ('${RAN_CODE.join("', '")}')`, `NOT startsWith(q.path, '${SERVER_FN_PREFIX}')`)
  // One deployment's requests (its Logs tab); an id the store couldn't hold matches nothing.
  if (f.deployment !== undefined) {
    if (typeof f.deployment === 'string' && /^[a-z0-9-]{1,64}$/.test(f.deployment)) {
      params.dep = f.deployment
      where.push('q.deployment = {dep:String}')
    } else where.push('0')
  }
  const text = f.q?.trim()
  if (text) {
    params.q = text
    where.push(`(positionCaseInsensitive(q.path, {q:String}) > 0 OR positionCaseInsensitive(q.query, {q:String}) > 0
      OR q.request = {q:String} OR positionCaseInsensitive(q.project, {q:String}) > 0${schedules ? ' OR q.schedule_run = {q:String}' : ''}
      OR q.request IN (SELECT a.request FROM forkrail.app_logs AS a
                       WHERE ${projectIs('a.project')} AND a.time > fromUnixTimestamp64Milli({from:Int64}, 'UTC') - INTERVAL 15 MINUTE
                         AND a.time <= fromUnixTimestamp64Milli({to:Int64}, 'UTC') + INTERVAL 1 MINUTE
                         AND a.request != '' AND positionCaseInsensitive(a.line, {q:String}) > 0))`)
  }
  return { where: where.join(' AND '), params, targets, schedules, c16 }
}

type RawRow = {
  t: number
  request: string
  project: string
  deployment: string
  environment: string
  method: string
  host: string
  path: string
  query: string
  route: string
  status: number
  outcome: string
  rule: string
  total_ms: number
  worker_ms: number | null
  queue_ms: number
  ttfb_ms: number | null
  bytes_out: number
  region: string
  router_region: string
  start: string
  attempts: number
  cpu_us: number | null
  rss_kb: number | null
  country: string
  city: string
  subdivision: string
  as_org: string
  asn: number
  agent: string
  entry: string
  lines_dropped: number
  calls_dropped: number
  schedule: string
  schedule_run: string
  schedule_delay_ms: number | null
  cache: string
  middleware: string
  middleware_ms: number | null
  skew: string
}

/**
 * A row in the list carries this many of its request's lines, and as many of its
 * calls: what a request may always log (256 lines, 1 MB). A request
 * with more has them all in its panel (`requestLog`). Capped per request, not over
 * the page: one cap over the page (`LIMIT 20000`) left the newest requests of a
 * chatty app without theirs.
 */
const PER_REQUEST = 256
/** In the list a line of more than four times this many bytes (one may be 256 KB) is cut to this many characters; the panel has it whole. */
const LIST_LINE = 4_000
/** What one request's panel reads at most. */
const PANEL_LINES = 5_000

/**
 * Whether `requests` has the columns that say what a request's log is missing
 * (`lines_dropped`, `calls_dropped`): the dashboard may be newer than the schema.
 */
/** Whether `requests` has the routing rule's column (schema of 2026-11-13). */
const hasRuleColumn = cached(60_000, async () => {
  const cols = await query<{ name: string }>(
    `SELECT c.name AS name FROM system.columns AS c WHERE c.database = currentDatabase() AND c.table = 'requests' AND c.name = 'rule'`,
  )
  return cols.length === 1
})

const hasDropColumns = cached(60_000, async () => {
  const cols = await query<{ name: string }>(
    `SELECT c.name AS name FROM system.columns AS c
     WHERE c.database = currentDatabase() AND c.table = 'requests' AND c.name IN ('lines_dropped', 'calls_dropped')`,
  )
  return cols.length === 2
})

type LineRow = { request: string; t: number; stream: string; line: string }
type CallRow = { request: string; t: number; method: string; host: string; path: string; status: number; ms: number; bytes: number | null }

const LINE_COLS = 'a.request AS request, toUnixTimestamp64Milli(a.time) AS t, a.stream AS stream, a.line AS line'
const LIST_LINE_COLS = `a.request AS request, toUnixTimestamp64Milli(a.time) AS t, a.stream AS stream,
              if(length(a.line) > ${LIST_LINE * 4}, concat(substringUTF8(a.line, 1, ${LIST_LINE}), ' …'), a.line) AS line`
const CALL_COLS = `o.request AS request, toUnixTimestamp64Milli(o.time) AS t, o.method AS method, o.host AS host, o.path AS path,
              o.status AS status, o.duration_ms AS ms, o.bytes AS bytes`
const inWindow = (col: string) => `${col} >= fromUnixTimestamp64Milli({lo:Int64}, 'UTC') AND ${col} <= fromUnixTimestamp64Milli({hi:Int64}, 'UTC')`

const appLine = (l: LineRow, started: number): AppLine => ({ at: Math.max(0, l.t - started), stream: l.stream === 'stderr' ? 'stderr' : 'stdout', line: l.line })
const outgoingCall = (c: CallRow, started: number): OutgoingCall => ({
  at: Math.max(0, c.t - started),
  method: c.method,
  host: c.host,
  path: c.path,
  status: c.status,
  ms: Math.round(c.ms),
  bytes: c.bytes ?? 0,
})

function byRequest<T extends { request: string }>(rows: T[]) {
  const out = new Map<string, T[]>()
  for (const r of rows) {
    const list = out.get(r.request)
    if (list) list.push(r)
    else out.set(r.request, [r])
  }
  return out
}

/**
 * The lines and calls of these requests, each one's first `PER_REQUEST`, oldest
 * first. With `have`, only those of requests that now have more than the caller
 * holds (`have[i]` of `ids[i]`), so the live tail re-reads only what changed.
 */
async function linesAndCalls(project: string | undefined, ids: string[], lo: number, hi: number, have?: { lines: number[]; calls: number[] }) {
  if (!ids.length) return { lines: new Map<string, LineRow[]>(), calls: new Map<string, CallRow[]>() }
  const p: Params = { project: project ?? '', ids, lo, hi, per: PER_REQUEST }
  if (have) Object.assign(p, { haveLines: have.lines, haveCalls: have.calls })
  // Only requests whose count differs from what the caller holds.
  const changed = (alias: string, table: string, held: string) =>
    have
      ? `AND ${alias}.request IN (SELECT b.request FROM forkrail.${table} AS b
           WHERE ${projectIs('b.project')} AND ${inWindow('b.time')} AND b.request IN {ids:Array(String)}
           GROUP BY b.request
           HAVING least(count(), {per:UInt32}) != transform(b.request, {ids:Array(String)}, {${held}:Array(UInt32)}, toUInt32(0)))`
      : ''
  const [lines, calls] = await Promise.all([
    query<LineRow>(
      `SELECT ${LIST_LINE_COLS} FROM forkrail.app_logs AS a
       WHERE ${projectIs('a.project')} AND ${inWindow('a.time')} AND a.request IN {ids:Array(String)} ${changed('a', 'app_logs', 'haveLines')}
       ORDER BY a.time LIMIT {per:UInt32} BY a.request`,
      p,
    ),
    query<CallRow>(
      `SELECT ${CALL_COLS} FROM forkrail.outgoing AS o
       WHERE ${projectIs('o.project')} AND ${inWindow('o.time')} AND o.request IN {ids:Array(String)} ${changed('o', 'outgoing', 'haveCalls')}
       ORDER BY o.time LIMIT {per:UInt32} BY o.request`,
      p,
    ),
  ])
  return { lines: byRequest(lines), calls: byRequest(calls) }
}

export async function logSearch(opts: { project?: string; from: number; to: number; limit: number; filters: LogFilters; known?: string[] }): Promise<LogRow[]> {
  const [{ where: filtered, params, targets, schedules, c16 }, drops, rule] = await Promise.all([filterSql(opts.project, opts.filters, opts.from, opts.to), hasDropColumns(), hasRuleColumn()])
  params.limit = Math.min(500, opts.limit)
  // The live tail asks again for a window it has seen: without the requests it already has.
  let where = filtered
  if (opts.known?.length) {
    params.known = opts.known
    where += ' AND q.request NOT IN {known:Array(String)}'
  }
  const rows = await query<RawRow>(
    `SELECT toUnixTimestamp64Milli(q.time) AS t, q.request AS request, q.project AS project, q.deployment AS deployment,
            q.environment AS environment, q.method AS method, q.host AS host, q.path AS path, q.query AS query,
            q.route AS route, q.status AS status, q.outcome AS outcome, q.total_ms AS total_ms, q.worker_ms AS worker_ms,
            q.queue_ms AS queue_ms, q.ttfb_ms AS ttfb_ms, q.bytes_out AS bytes_out, q.region AS region,
            q.router_region AS router_region, q.start AS start, q.attempts AS attempts, q.cpu_us AS cpu_us,
            q.rss_kb AS rss_kb, q.country AS country, q.city AS city, q.subdivision AS subdivision, q.as_org AS as_org,
            q.asn AS asn, q.agent AS agent, q.entry AS entry,
            ${drops ? 'q.lines_dropped' : '0'} AS lines_dropped, ${drops ? 'q.calls_dropped' : '0'} AS calls_dropped,
            ${rule ? 'q.rule' : "''"} AS rule,
            ${schedules ? 'q.schedule' : "''"} AS schedule, ${schedules ? 'q.schedule_run' : "''"} AS schedule_run,
            ${schedules ? 'q.schedule_delay_ms' : 'NULL'} AS schedule_delay_ms,
            ${c16.cache ? 'q.cache' : "''"} AS cache, ${c16.middleware ? 'q.middleware' : "''"} AS middleware,
            ${c16.middleware ? 'q.middleware_ms' : 'NULL'} AS middleware_ms, ${c16.skew ? 'q.skew' : "''"} AS skew
     FROM forkrail.requests AS q WHERE ${where}
     ORDER BY q.time DESC LIMIT {limit:UInt32}`,
    params,
  )
  if (!rows.length) return []
  const ids = rows.map((r) => r.request).filter(Boolean)
  const lo = Math.min(...rows.map((r) => r.t - r.total_ms)) - MIN
  const hi = Math.max(...rows.map((r) => r.t)) + MIN
  const { lines: linesBy, calls: callsBy } = await linesAndCalls(opts.project, ids, lo, hi)

  return rows.map((r) => {
    const started = r.t - r.total_ms
    return {
      id: r.request,
      time: r.t,
      project: r.project,
      deployment: r.deployment,
      // Rows from before the router tagged them: their deployment's target, from routes.json.
      environment: ((r.environment || targets.get(r.deployment)) === 'preview' ? 'preview' : 'production') as LogRow['environment'],
      method: r.method,
      host: r.host,
      path: r.path,
      query: r.query ? (r.query.startsWith('?') ? r.query : `?${r.query}`) : '',
      route: r.route || r.path,
      status: r.status,
      outcome: r.outcome,
      ...(r.rule ? { rule: r.rule } : {}),
      totalMs: r.total_ms,
      workerMs: r.worker_ms ?? 0,
      queueMs: r.queue_ms,
      ttfbMs: r.ttfb_ms ?? r.total_ms,
      bytesOut: r.bytes_out,
      region: r.region as LogRow['region'],
      routerRegion: r.router_region as LogRow['routerRegion'],
      start: (r.start || 'warm') as LogRow['start'],
      startKnown: !!r.start,
      attempts: r.attempts,
      cpuMs: r.cpu_us != null ? Math.round(r.cpu_us / 100) / 10 : null,
      memMb: r.rss_kb != null ? Math.round(r.rss_kb / 1024) : null,
      country: r.country,
      city: [r.city, r.subdivision].filter(Boolean).join(', '),
      asOrg: r.asn ? `AS${r.asn} ${r.as_org}` : '',
      agent: r.agent,
      entry: r.entry,
      linesDropped: r.lines_dropped,
      callsDropped: r.calls_dropped,
      ...(r.schedule ? { schedule: r.schedule, scheduleRun: r.schedule_run, scheduleDelayMs: r.schedule_delay_ms ?? null } : {}),
      ...(r.cache ? { cache: r.cache } : {}),
      ...(r.middleware ? { middleware: r.middleware, middlewareMs: r.middleware_ms ?? null } : {}),
      ...(r.skew ? { skew: r.skew } : {}),
      appLines: (linesBy.get(r.request) ?? []).map((l) => appLine(l, started)),
      outgoing: (callsBy.get(r.request) ?? []).map((c) => outgoingCall(c, started)),
    } as LogRow
  })
}

/** A request the live tail already shows: when it started, and how many lines and calls the tail has of it. */
export type KnownRow = { id: string; started: number; lines: number; calls: number }

/**
 * For requests the tail already shows: the lines and calls of those that have
 * more by now. Vector sends requests, lines and calls to ClickHouse in batches of
 * their own, so a request can be there seconds before its lines.
 */
export async function logUpdates(opts: { project?: string; known: KnownRow[]; now: number }): Promise<LogUpdate[]> {
  const known = opts.known.filter((k) => k.id)
  if (!known.length) return []
  const lo = Math.min(...known.map((k) => k.started)) - MIN
  const { lines, calls } = await linesAndCalls(opts.project, known.map((k) => k.id), lo, opts.now + MIN, {
    lines: known.map((k) => Math.min(k.lines, PER_REQUEST)),
    calls: known.map((k) => Math.min(k.calls, PER_REQUEST)),
  })
  return known
    .filter((k) => lines.has(k.id) || calls.has(k.id))
    .map((k) => ({
      id: k.id,
      appLines: lines.get(k.id)?.map((l) => appLine(l, k.started)),
      outgoing: calls.get(k.id)?.map((c) => outgoingCall(c, k.started)),
    }))
}

/**
 * Everything one request wrote, for its panel: all its lines and calls as they
 * are now, and what the router dropped of them after the request's own log line
 * was written (`late drops`), which that line's counts can't include.
 */
export async function requestLog(opts: { project: string; id: string; time: number; totalMs: number }): Promise<RequestLog> {
  const started = opts.time - opts.totalMs
  const p: Params = { project: opts.project, id: opts.id, lo: started - MIN, hi: opts.time + 15 * MIN, limit: PANEL_LINES }
  const [lines, calls, late] = await Promise.all([
    query<LineRow>(
      `SELECT ${LINE_COLS} FROM forkrail.app_logs AS a
       WHERE a.project = {project:String} AND ${inWindow('a.time')} AND a.request = {id:String} ORDER BY a.time LIMIT {limit:UInt32}`,
      p,
    ),
    query<CallRow>(
      `SELECT ${CALL_COLS} FROM forkrail.outgoing AS o
       WHERE o.project = {project:String} AND ${inWindow('o.time')} AND o.request = {id:String} ORDER BY o.time LIMIT {limit:UInt32}`,
      p,
    ),
    query<{ lines: number; calls: number }>(
      `SELECT sum(JSONExtractUInt(e.fields, 'lines_dropped')) AS lines, sum(JSONExtractUInt(e.fields, 'calls_dropped')) AS calls
       FROM forkrail.router_events AS e
       WHERE e.time >= fromUnixTimestamp64Milli({t:Int64}, 'UTC') AND e.time <= fromUnixTimestamp64Milli({t:Int64}, 'UTC') + INTERVAL 2 MINUTE
         AND e.message = 'late drops' AND e.request = {id:String}`,
      { id: opts.id, t: opts.time },
    ),
  ])
  return {
    id: opts.id,
    appLines: lines.map((l) => appLine(l, started)),
    outgoing: calls.map((c) => outgoingCall(c, started)),
    lateLinesDropped: late[0]?.lines ?? 0,
    lateCallsDropped: late[0]?.calls ?? 0,
  }
}

export async function logStats(opts: { project?: string; from: number; to: number; bucketMs: number; filters: LogFilters; sel?: { from: number; to: number } }) {
  const { from, to, bucketMs } = opts
  const count = Math.ceil((to - from) / bucketMs)
  const sec = Math.round(bucketMs / 1000)
  const all = await filterSql(opts.project, opts.filters, from, to)
  // Each facet counts with every filter but its own, over the selection. All of
  // them go in one query: one round trip instead of seven.
  const facetParams: Params = { ...all.params, sfrom: opts.sel?.from ?? from, sto: opts.sel?.to ?? to }
  // Schedules are a project's own (and need the store's schedule columns): counted, runs only, on its page.
  // C16's are counted where the store has their columns, rows that have a value only.
  const counted = FACETS.filter((k) => (k !== 'schedule' || (opts.project && all.schedules)) && (!NEWER[k] || all.c16[NEWER[k]]))
  const parts = await Promise.all(
    counted.map(async (k) => {
      const w = await filterSql(opts.project, opts.filters, from, to, k)
      for (const [name, v] of Object.entries(w.params)) if (name.startsWith('f_')) facetParams[name] = v
      const where = w.where.replaceAll('{from:Int64}', '{sfrom:Int64}').replaceAll('{to:Int64}', '{sto:Int64}')
      const sql = facetSql(k, all.schedules)
      return `(SELECT '${k}' AS facet, ${sql} AS value, count() AS count FROM forkrail.requests AS q WHERE ${where}${SPARSE.includes(k) ? ` AND ${sql} != ''` : ''}
               GROUP BY value ORDER BY count DESC LIMIT ${k === 'schedule' || k === 'host' || k === 'deploy' ? 50 : 12})`
    }),
  )
  const [buckets, facetRows] = await Promise.all([
    query<{ t: number; ok: number; client: number; server: number }>(
      `SELECT toUnixTimestamp(toStartOfInterval(q.time, INTERVAL ${sec} SECOND)) * 1000 AS t,
              countIf(q.status < 400 AND q.status != 0) AS ok, countIf(q.status BETWEEN 400 AND 499) AS client,
              countIf(q.status >= 500 OR q.status = 0) AS server
       FROM forkrail.requests AS q WHERE ${all.where} GROUP BY t ORDER BY t`,
      all.params,
    ),
    query<{ facet: LogFacet; value: string; count: number }>(parts.join('\nUNION ALL\n'), facetParams),
  ])
  const byT = new Map(buckets.map((b) => [b.t, b]))
  const series = Array.from({ length: count }, (_, i) => {
    const t = from + i * bucketMs
    const b = byT.get(t)
    return { t, ok: b?.ok ?? 0, client: b?.client ?? 0, server: b?.server ?? 0 }
  })
  const inSel = (t: number) => !opts.sel || (t + bucketMs > opts.sel.from && t < opts.sel.to)
  const total = series.filter((b) => inSel(b.t)).reduce((a, b) => a + b.ok + b.client + b.server, 0)
  const errors = series.filter((b) => inSel(b.t)).reduce((a, b) => a + b.server, 0)
  const facets = Object.fromEntries(
    FACETS.map((k) => [k, facetRows.filter((r) => r.facet === k).sort((a, b) => b.count - a.count).map(({ value, count }) => ({ value, count }))]),
  ) as Record<LogFacet, { value: string; count: number }[]>
  return { buckets: series, total, errors, facets }
}

/* ── printed lines (the Runtime logs view) ───────────────────── */

export type { LineFacet, LineFilters } from '../lib/data/types.ts'
const LINE_FACETS: LineFacet[] = ['level', 'project']
const LINE_FACET_SQL: Record<LineFacet, string> = { level: 'a.level', project: 'a.project' }

function lineWhere(project: string | undefined, f: LineFilters, from: number, to: number, skip?: LineFacet) {
  const params: Params = { project: project ?? '', from, to }
  const where = [projectIs('a.project'), "a.time > fromUnixTimestamp64Milli({from:Int64}, 'UTC')", "a.time <= fromUnixTimestamp64Milli({to:Int64}, 'UTC')"]
  for (const k of LINE_FACETS) {
    const vals = f[k]
    if (k === skip || !vals?.length) continue
    params[`f_${k}`] = vals
    where.push(`${LINE_FACET_SQL[k]} IN {f_${k}:Array(String)}`)
  }
  if (f.deployment !== undefined) {
    if (typeof f.deployment === 'string' && /^[a-z0-9-]{1,64}$/.test(f.deployment)) {
      params.dep = f.deployment
      where.push('a.deployment = {dep:String}')
    } else where.push('0')
  }
  const text = f.q?.trim()
  if (text) {
    params.q = text
    where.push('(positionCaseInsensitive(a.line, {q:String}) > 0 OR a.request = {q:String})')
  }
  return { where: where.join(' AND '), params }
}

type RawLine = { us: number; h: string; project: string; deployment: string; request: string; stream: string; level: string; line: string }

/**
 * Printed lines, newest first: the newest `limit` in (from, to], or before `beforeUs`
 * (microseconds, for Load more), each with the request it was printed for where the store has it.
 */
export async function lineSearch(opts: { project?: string; from: number; to: number; limit: number; filters: LineFilters; beforeUs?: number }): Promise<LogLine[]> {
  const w = lineWhere(opts.project, opts.filters, opts.from, opts.to)
  w.params.limit = Math.min(500, opts.limit)
  let where = w.where
  if (opts.beforeUs) {
    w.params.before = Math.floor(opts.beforeUs)
    where += " AND a.time < fromUnixTimestamp64Micro({before:Int64}, 'UTC')"
  }
  const rows = await query<RawLine>(
    `SELECT toUnixTimestamp64Micro(a.time) AS us, toString(cityHash64(a.worker, a.stream, a.line)) AS h, a.project AS project,
            a.deployment AS deployment, a.request AS request, a.stream AS stream, a.level AS level,
            if(length(a.line) > ${LIST_LINE * 4}, concat(substringUTF8(a.line, 1, ${LIST_LINE}), ' …'), a.line) AS line
     FROM forkrail.app_logs AS a WHERE ${where}
     ORDER BY a.time DESC LIMIT {limit:UInt32}`,
    w.params,
  )
  if (!rows.length) return []
  // The requests they were printed for: each is logged when it finishes, after its lines.
  const ids = [...new Set(rows.map((r) => r.request).filter(Boolean))]
  const lo = Math.min(...rows.map((r) => r.us)) / 1000 - MIN
  const hi = Math.max(...rows.map((r) => r.us)) / 1000 + 15 * MIN
  const sources = ids.length
    ? await query<{ request: string; method: string; path: string; status: number; t: number; total_ms: number }>(
        `SELECT q.request AS request, q.method AS method, q.path AS path, q.status AS status, toUnixTimestamp64Milli(q.time) AS t, q.total_ms AS total_ms
         FROM forkrail.requests AS q
         WHERE ${projectIs('q.project')} AND q.time >= fromUnixTimestamp64Milli({lo:Int64}, 'UTC') AND q.time <= fromUnixTimestamp64Milli({hi:Int64}, 'UTC')
           AND q.request IN {ids:Array(String)}
         LIMIT 1 BY q.request`,
        { project: opts.project ?? '', lo: Math.floor(lo), hi: Math.ceil(hi), ids },
      )
    : []
  const by = new Map(sources.map((x) => [x.request, x]))
  return rows.map((r) => {
    const src = r.request ? by.get(r.request) : undefined
    return {
      id: `${r.us}.${r.h}`,
      time: Math.floor(r.us / 1000),
      us: r.us,
      project: r.project,
      deployment: r.deployment,
      level: (r.level === 'error' || r.level === 'warning' ? r.level : 'info') as LogLine['level'],
      stream: r.stream === 'stderr' ? 'stderr' : 'stdout',
      line: r.line,
      request: r.request,
      ...(src ? { source: { method: src.method, path: src.path, status: src.status, time: src.t, totalMs: src.total_ms } } : {}),
    }
  })
}

/** The Runtime logs view's chart and filters: lines by level over time, and each facet's counts under the other filters. */
export async function lineStats(opts: { project?: string; from: number; to: number; bucketMs: number; filters: LineFilters; sel?: { from: number; to: number } }): Promise<LineStats> {
  const { from, to, bucketMs } = opts
  const count = Math.ceil((to - from) / bucketMs)
  const sec = Math.round(bucketMs / 1000)
  const all = lineWhere(opts.project, opts.filters, from, to)
  const sfrom = opts.sel?.from ?? from
  const sto = opts.sel?.to ?? to
  const counted = LINE_FACETS.filter((k) => k !== 'project' || !opts.project)
  const [buckets, ...facetRows] = await Promise.all([
    query<{ t: number; info: number; warning: number; error: number }>(
      `SELECT toUnixTimestamp(toStartOfInterval(a.time, INTERVAL ${sec} SECOND)) * 1000 AS t,
              countIf(a.level NOT IN ('warning', 'error')) AS info, countIf(a.level = 'warning') AS warning, countIf(a.level = 'error') AS error
       FROM forkrail.app_logs AS a WHERE ${all.where} GROUP BY t ORDER BY t`,
      all.params,
    ),
    ...counted.map((k) => {
      const w = lineWhere(opts.project, opts.filters, sfrom, sto, k)
      return query<{ value: string; count: number }>(
        `SELECT ${LINE_FACET_SQL[k]} AS value, count() AS count FROM forkrail.app_logs AS a WHERE ${w.where} GROUP BY value ORDER BY count DESC LIMIT 50`,
        w.params,
      )
    }),
  ])
  const byT = new Map(buckets.map((b) => [b.t, b]))
  const series = Array.from({ length: count }, (_, i) => {
    const t = from + i * bucketMs
    const b = byT.get(t)
    return { t, info: b?.info ?? 0, warning: b?.warning ?? 0, error: b?.error ?? 0 }
  })
  const inSel = (t: number) => !opts.sel || (t + bucketMs > opts.sel.from && t < opts.sel.to)
  const total = series.filter((b) => inSel(b.t)).reduce((a, b) => a + b.info + b.warning + b.error, 0)
  const errors = series.filter((b) => inSel(b.t)).reduce((a, b) => a + b.error, 0)
  const facets = Object.fromEntries(LINE_FACETS.map((k) => [k, facetRows[counted.indexOf(k)] ?? []])) as LineStats['facets']
  return { buckets: series, total, errors, facets }
}

/* ── usage ───────────────────────────────────────────────────── */

type UsageRow = {
  day: string
  project: string
  deployment: string
  requests: number
  bytes_out: number
  /** Of `bytes_out`, what went before the routers' ledger began, which counts it from then on. */
  out_before: number
  bytes_in: number
  invocations: number
  gb_s: number
  /** Request and response bodies from the hours before the routers counted what crosses to the functions. */
  hop_bodies: number
  /** What the routers counted to the functions and back from them, on each worker's connection. */
  hop_out: number
  hop_in: number
}

/**
 * Whether the hourly rollup has what crossed between the routers and the
 * functions (`tunnel_bytes_in`, `tunnel_bytes_out`): the dashboard may be
 * newer than the schema.
 */
const hasTunnelColumns = cached(60_000, async () => {
  const cols = await query<{ name: string }>(
    `SELECT c.name AS name FROM system.columns AS c
     WHERE c.database = 'forkrail' AND c.table = 'invocations_1h' AND c.name IN ('tunnel_bytes_in', 'tunnel_bytes_out')`,
  )
  return cols.length === 2
})

/**
 * Whether a function's time was near its router: what passed between regions instead is the ledger's, at that price
 * (`inter_region_bytes`), so it isn't counted here again. A deployment both routers ran that hour stays here.
 */
const near = (ledger: boolean) =>
  ledger
    ? `(i.hour, i.deployment, i.region) NOT IN (
                     SELECT f.hour, f.deployment, f.region FROM forkrail.usage_1h AS f
                     WHERE f.hour >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND f.hour < fromUnixTimestamp64Milli({to:Int64}, 'UTC') AND f.meter IN ('inter_region_bytes', 'tunnel_bytes')
                     GROUP BY f.hour, f.deployment, f.region HAVING countIf(f.meter = 'tunnel_bytes') = 0)`
    : '1'

/**
 * Traffic and billed function time over `[from, to)`, by day, project and
 * deployment: the two rollups, nothing raw.
 */
const usageSql = (tunnel: boolean, ledger: boolean) => `WITH
    ${
      tunnel
        ? `(SELECT ifNull(minOrNull(c.hour), toDateTime('2100-01-01 00:00:00', 'UTC'))
        FROM forkrail.invocations_1h AS c
        WHERE c.hour >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') - INTERVAL 1 DAY AND c.hour < fromUnixTimestamp64Milli({to:Int64}, 'UTC') AND c.tunnel_bytes_in + c.tunnel_bytes_out > 0)`
        : `toDateTime('2100-01-01 00:00:00', 'UTC')`
    } AS counted_from,
    req AS (SELECT toString(toDate(r.minute)) AS d, r.project AS p, r.deployment AS dep, sum(r.requests) AS requests, sum(r.bytes_out) AS bytes_out, sum(r.bytes_in) AS bytes_in,
                   sumIf(r.bytes_out, r.minute < fromUnixTimestamp64Milli({ledger_from:Int64}, 'UTC')) AS out_before,
                   sumIf(r.bytes_out + r.bytes_in, r.minute < counted_from) AS hop_bodies
            FROM forkrail.requests_1m AS r
            WHERE r.minute >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND r.minute < fromUnixTimestamp64Milli({to:Int64}, 'UTC') AND r.entry = 'https'
            GROUP BY d, p, dep),
    inv AS (SELECT toString(toDate(i.hour)) AS d, i.project AS p, i.deployment AS dep, sum(i.invocations) AS invocations,
                   sum(i.duration_ms * i.memory_mb) / 1024 / 1000 AS gb_s,
                   ${tunnel ? `sumIf(i.tunnel_bytes_out, ${near(ledger)})` : '0'} AS hop_out, ${tunnel ? `sumIf(i.tunnel_bytes_in, ${near(ledger)})` : '0'} AS hop_in
            FROM forkrail.invocations_1h AS i
            WHERE i.hour >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND i.hour < fromUnixTimestamp64Milli({to:Int64}, 'UTC')
            GROUP BY d, p, dep)
  SELECT if(req.p != '', req.d, inv.d) AS day, if(req.p != '', req.p, inv.p) AS project, if(req.p != '', req.dep, inv.dep) AS deployment,
         req.requests AS requests, req.bytes_out AS bytes_out, req.out_before AS out_before, req.bytes_in AS bytes_in,
         inv.invocations AS invocations, inv.gb_s AS gb_s,
         req.hop_bodies AS hop_bodies, inv.hop_out AS hop_out, inv.hop_in AS hop_in
  FROM req FULL OUTER JOIN inv ON req.d = inv.d AND req.p = inv.p AND req.dep = inv.dep
  WHERE project != ''`

/** Response bodies by the hour, to set beside what the network counted in the same hour. */
const HOURLY_SQL = `SELECT toUnixTimestamp(toStartOfHour(r.minute)) * 1000 AS t, sum(r.bytes_out) AS bytes_out
  FROM forkrail.requests_1m AS r
  WHERE r.minute >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND r.minute < fromUnixTimestamp64Milli({to:Int64}, 'UTC') AND r.entry = 'https'
  GROUP BY t`

/** When the routers' ledger of every cost (`usage_1h`) began, and the CDN's first log line in it; null for what isn't there. */
const ledgerStart = cached(10 * 60_000, async (): Promise<{ from: number | null; cdn: number | null }> => {
  const [r] = await query<{ t: number; cdn: number }>(
    `SELECT toUnixTimestamp(min(u.hour)) * 1000 AS t, toUnixTimestamp(minIf(u.hour, u.meter = 'edge_log_lines')) * 1000 AS cdn FROM forkrail.usage_1h AS u`,
  )
  return { from: Number(r?.t) || null, cdn: Number(r?.cdn) || null }
})
/** Later than any request: nothing is the ledger's to count. */
const NEVER = Date.UTC(2100, 0, 1)

/** What the ledger has that the other readings don't (lib/ledger.ts). */
const LEDGER_SQL = `SELECT toString(toDate(u.hour)) AS day, u.project AS project, u.deployment AS deployment, u.region AS region, u.meter AS meter,
         toFloat64(sum(u.quantity)) AS quantity, toFloat64(sum(u.cost_n)) / 1e9 AS usd
  FROM forkrail.usage_1h AS u
  WHERE u.hour >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND u.hour < fromUnixTimestamp64Milli({to:Int64}, 'UTC')
    AND u.meter NOT IN ('fn_mb_ms', 'fn_requests', 'ingress_bytes', 'tunnel_bytes', 'builds')
  GROUP BY day, project, deployment, region, meter`

/**
 * The same requests with a worker each, as functions are usually billed: only
 * those a function answered, for as long as each had its worker. Files, kept
 * pages and what the firewall stopped need no function either way.
 */
const ALONE_SQL = `SELECT q.project AS project, q.deployment AS deployment, sum(toFloat64(ifNull(q.worker_ms, 0)) * q.memory_mb) / 1024 / 1000 AS gb_s, count() AS requests
  FROM forkrail.requests AS q
  WHERE q.time >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND q.time < fromUnixTimestamp64Milli({to:Int64}, 'UTC') AND q.worker_ms IS NOT NULL AND q.memory_mb > 0
  GROUP BY project, deployment`

async function imagesAndCache(from: number, to: number) {
  const c16 = await c16Columns().catch(() => ({ cache: false, middleware: false, skew: false }))
  const detailed = c16.cache
  const rows = await query<{ day: string; project: string; environment: string; resizes: number; images_served: number; served: number; stale: number; prerender: number; renders: number; looked: number }>(
    `SELECT toString(toDate(q.time)) AS day, q.project AS project, if(q.environment = 'preview', 'preview', 'production') AS environment,
            countIf(q.outcome IN ('image_miss', 'image_stale')) AS resizes,
            countIf(q.outcome IN ('image_hit', 'image_stale')) AS images_served,
            countIf(q.outcome = 'cache'${detailed ? " AND q.cache IN ('HIT', 'STALE', 'PRERENDER')" : ''}) AS served,
            ${detailed ? "countIf(q.outcome = 'cache' AND q.cache = 'STALE')" : '0'} AS stale,
            ${detailed ? "countIf(q.outcome = 'cache' AND q.cache = 'PRERENDER')" : '0'} AS prerender,
            ${detailed ? "countIf(q.cache IN ('background', 'peer'))" : '0'} AS renders,
            ${detailed ? "countIf(q.cache NOT IN ('', 'background', 'peer'))" : "countIf(q.outcome = 'cache')"} AS looked
     FROM forkrail.requests AS q
     WHERE q.time >= fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND q.time < fromUnixTimestamp64Milli({to:Int64}, 'UTC')
       AND (startsWith(q.outcome, 'image_') OR q.outcome = 'cache'${detailed ? " OR q.cache != ''" : ''})
     GROUP BY day, project, environment`,
    { from, to },
  )
  return { rows, detailed }
}

/** A day and project's row with what the network counted shared out to it. */
type Metered = UsageRow & {
  t: number
  env: 'production' | 'preview'
  /** Bytes sent to callers: the bodies, and this row's share of the headers, encryption and connections around them. */
  wire_out: number
  /** The same, only from before the ledger began. */
  wire_before: number
  /** Its share of what the global network billed that day. */
  net_bytes: number
  net_usd: number
}

/** Each metered item's quantity, in its own unit, and its cost, from a row. */
const MEASURE: Record<string, (u: Metered, price: number) => { quantity: number; usd: number }> = {
  duration: (u, price) => ({ quantity: u.gb_s / 3600, usd: (u.gb_s / 3600) * price }),
  invocations: (u, price) => ({ quantity: u.invocations, usd: u.invocations * price }),
  transfer: (u) => ({ quantity: u.wire_before / GB, usd: (u.wire_before / GB) * egressGb(HOME_REGION) }),
  'network-transfer': (u) => ({ quantity: u.net_bytes / GB, usd: u.net_usd }),
  'origin-transfer': (u, price) => ({ quantity: (u.hop_bodies + u.hop_out + u.hop_in) / GB, usd: ((u.hop_bodies + u.hop_out + u.hop_in) / GB) * price }),
}

const perGb = (v: number) => `$${Number.isInteger(Math.round(v * 1e6) / 1e4) ? v.toFixed(2) : Number(v.toFixed(4))} per GB`

/** One question to the account's bill (server/account-use.ts). */
const BILL_QUESTION = 0.01

/** A background part's amount: "648,000 requests". */
function backgroundWords(unit: BackgroundPart['unit'], n: number) {
  if (unit === 'gb') return n >= 0.1 ? `${n.toFixed(1)} GB` : `${(n * 1024).toFixed(1)} MB`
  return `${Math.round(n).toLocaleString('en-US')} ${unit}`
}

const round6 = (v: number) => (v === 0 ? 0 : Math.round(v * 1e6) / 1e6)

export async function usage(now: number, filter?: UsageQuery): Promise<Usage> {
  const w = resolveUsageWindow(filter, now)
  const { from, to, days, daysInMonth, isCurrentMonth, complete } = w

  // A database from before the ledger has none of it: the items it alone counts are left out.
  const ledger = await ledgerStart().catch(() => ({ from: null, cdn: null }))
  const ledgerFrom = ledger.from ?? NEVER
  const [grid, hourly, alone, targets, running, network, kept, own, db, pics, bill, questions, spent, ground] = await Promise.all([
    hasTunnelColumns()
      .catch(() => false)
      .then((tunnel) => query<UsageRow>(usageSql(tunnel, ledger.from !== null), { from, to, ledger_from: ledgerFrom })),
    query<{ t: number; bytes_out: number }>(HOURLY_SQL, { from, to }),
    query<{ project: string; deployment: string; gb_s: number; requests: number }>(ALONE_SQL, { from, to }).catch(() => []),
    deploymentTargets().catch(() => new Map<string, string>()),
    fixedParts(daysInMonth).catch(() => null),
    networkTraffic(from, to).then((n) => ({ read: true, traffic: n })).catch(() => ({ read: false, traffic: null })),
    stored(from, to).catch(() => null),
    ownFunctions(from, to).catch(() => null),
    databaseUse(from, to).catch(() => null),
    imagesAndCache(from, to).catch(() => null),
    accountUse(from, to).catch(() => null),
    billQuestions(from, to).catch(() => new Map<number, number>()),
    ledgerFrom < to ? query<{ day: string; project: string; deployment: string; region: string; meter: string; quantity: number; usd: number }>(LEDGER_SQL, { from, to }) : [],
    background(from, to).catch(() => []),
  ])

  const envOf = (deployment: string): 'production' | 'preview' => (targets.get(deployment) === 'preview' ? 'preview' : 'production')

  // What only the ledger has. It prices what goes out with the global network's part, which is counted by itself: here it's
  // the region's own price. x86 time is in the function log at the usual price: here it's what it costs over that.
  const ledgerRows = spent.map((r) => ({
    day: Math.round((Date.parse(`${r.day}T00:00:00Z`) - from) / DAY),
    project: r.project,
    env: envOf(r.deployment),
    // (Routers before 0.4.0 left their own region out.)
    region: r.region || HOME_REGION,
    meter: r.meter,
    quantity: r.quantity,
    usd:
      r.meter === 'egress_bytes'
        ? (r.quantity / GB) * egressGb(r.region || HOME_REGION)
        : r.meter === 'fn_x86_mb_ms'
          ? (r.quantity / 1024 / 1000) * (X86_GB_SECOND - ARM_GB_SECOND)
          : r.usd,
  }))
  const copies = (kept?.regions ?? []).flatMap((r) =>
    [...(r.copied ?? [])].flatMap(([t, by]) =>
      [...by].map(([project, quantity]) => ({ day: Math.round((t - from) / DAY), project, env: 'production' as const, meter: 'region_copies', quantity, usd: (quantity / GB) * betweenGb(HOME_REGION) })),
    ),
  )
  const fromLedger = ledgerItems([...ledgerRows, ...copies] satisfies LedgerRow[], days.length)

  // What's fixed; with a CDN in front, its live log stream too, there from its first line.
  const cdnLines = ledgerRows.some((r) => r.meter === 'edge_log_lines')
  const fixed = running && cdnLines ? [...running, logStreamPart(ledger.cdn ?? from, daysInMonth)] : running

  // What the network counted beyond the bodies, and what the global network billed, by day.
  const bodies = new Map(hourly.map((h) => [h.t, h.bytes_out ?? 0]))
  const extra = new Map<number, number>()
  const extraBefore = new Map<number, number>()
  const billed = new Map<number, { bytes: number; usd: number }>()
  for (const h of network.traffic?.hours ?? []) {
    if (h.t < from || h.t >= to) continue
    const t = Math.floor(h.t / DAY) * DAY
    const around = Math.max(0, h.out - (bodies.get(h.t) ?? 0))
    extra.set(t, (extra.get(t) ?? 0) + around)
    if (h.t < ledgerFrom) extraBefore.set(t, (extraBefore.get(t) ?? 0) + around)
    const b = billed.get(t) ?? { bytes: 0, usd: 0 }
    billed.set(t, { bytes: b.bytes + h.billed, usd: b.usd + h.usd })
  }

  const allRows: Metered[] = grid.map((r) => ({
    day: r.day,
    project: r.project,
    deployment: r.deployment ?? '',
    env: envOf(r.deployment ?? ''),
    t: Date.parse(`${r.day}T00:00:00Z`),
    requests: r.requests ?? 0,
    bytes_out: r.bytes_out ?? 0,
    bytes_in: r.bytes_in ?? 0,
    invocations: r.invocations ?? 0,
    gb_s: r.gb_s ?? 0,
    hop_bodies: r.hop_bodies ?? 0,
    hop_out: r.hop_out ?? 0,
    hop_in: r.hop_in ?? 0,
    out_before: r.out_before ?? 0,
    wire_out: r.bytes_out ?? 0,
    wire_before: r.out_before ?? 0,
    net_bytes: 0,
    net_usd: 0,
  }))
  const byDay = new Map<number, Metered[]>()
  for (const r of allRows) byDay.set(r.t, [...(byDay.get(r.t) ?? []), r])
  for (const [t, list] of byDay) {
    const requests = list.reduce((a, r) => a + r.requests, 0)
    if (requests > 0)
      for (const r of list) {
        r.wire_out += ((extra.get(t) ?? 0) * r.requests) / requests
        r.wire_before += ((extraBefore.get(t) ?? 0) * r.requests) / requests
      }
    const wire = list.reduce((a, r) => a + r.wire_out, 0)
    const b = billed.get(t)
    for (const r of list) {
      if (network.read) {
        r.net_bytes = b && wire > 0 ? (b.bytes * r.wire_out) / wire : 0
        r.net_usd = b && wire > 0 ? (b.usd * r.wire_out) / wire : 0
      } else {
        r.net_bytes = r.bytes_out
        r.net_usd = (r.bytes_out / GB) * (USAGE_ITEMS.find((i) => i.key === 'network-transfer')?.price ?? 0)
      }
    }
  }

  // Per-project totals and compact (project, env, item) daily slices for instant client-side filtering.
  const prodByProject = new Map<string, number>()
  const prevByProject = new Map<string, number>()
  const totalByProject = new Map<string, number>()
  const meterKeys = Object.keys(MEASURE)
  const priceByKey = new Map(USAGE_ITEMS.map((i) => [i.key, i.price]))

  const sliceMap = new Map<string, UsageSlice>()
  const addSlice = (project: string, sliceEnv: UsageSlice['env'], item: string, dayIdx: number, qty: number, usd: number) => {
    if (dayIdx < 0 || dayIdx >= days.length || (qty === 0 && usd === 0)) return
    const key = `${project}\0${sliceEnv}\0${item}`
    let s = sliceMap.get(key)
    if (!s) {
      s = { project, env: sliceEnv, item, dailyQuantity: days.map(() => 0), daily: days.map(() => 0) }
      sliceMap.set(key, s)
    }
    s.dailyQuantity[dayIdx] += qty
    s.daily[dayIdx] += usd
  }

  for (const r of allRows) {
    const k = Math.round((r.t - from) / DAY)
    let u = 0
    for (const mk of meterKeys) {
      const m = MEASURE[mk](r, priceByKey.get(mk) ?? 0)
      u += m.usd
      addSlice(r.project, r.env, mk, k, m.quantity, m.usd)
    }
    if (r.env === 'preview') prevByProject.set(r.project, (prevByProject.get(r.project) ?? 0) + u)
    else prodByProject.set(r.project, (prodByProject.get(r.project) ?? 0) + u)
    totalByProject.set(r.project, (totalByProject.get(r.project) ?? 0) + u)
  }

  for (const [key, item] of fromLedger)
    for (const s of item.slices) {
      let u = 0
      s.daily.forEach((usd, k) => {
        addSlice(s.project, s.env, key, k, s.dailyQuantity[k], usd)
        u += usd
      })
      const by = s.env === 'preview' ? prevByProject : prodByProject
      by.set(s.project, (by.get(s.project) ?? 0) + u)
      totalByProject.set(s.project, (totalByProject.get(s.project) ?? 0) + u)
    }

  const picRows = pics?.rows ?? []
  const imgPrice = priceByKey.get('images') ?? 0
  for (const r of picRows) {
    const k = Math.round((Date.parse(`${r.day}T00:00:00Z`) - from) / DAY)
    const sliceEnv: 'production' | 'preview' = r.environment === 'preview' ? 'preview' : 'production'
    const resizes = Number(r.resizes)
    if (resizes > 0) {
      const u = resizes * imgPrice
      addSlice(r.project, sliceEnv, 'images', k, resizes, u)
      if (sliceEnv === 'preview') prevByProject.set(r.project, (prevByProject.get(r.project) ?? 0) + u)
      else prodByProject.set(r.project, (prodByProject.get(r.project) ?? 0) + u)
      totalByProject.set(r.project, (totalByProject.get(r.project) ?? 0) + u)
    }
    if (Number(r.images_served) > 0) addSlice(r.project, sliceEnv, 'image-cache-reads', k, Number(r.images_served), 0)
    if (Number(r.served) > 0) addSlice(r.project, sliceEnv, 'cache-reads', k, Number(r.served), 0)
    if (pics?.detailed && Number(r.renders) > 0) addSlice(r.project, sliceEnv, 'cache-writes', k, Number(r.renders), 0)
  }

  const since = byDay.size ? Math.max(from, Math.min(...byDay.keys())) : from
  const part = (t: number, start = since) => Math.max(0, Math.min(1, (Math.min(to, t + DAY) - Math.max(t, start, since)) / DAY))
  const total = (list: number[]) => list.reduce((a, b) => a + b, 0)
  const quiet = db ? [...ground, keyRequests(new Map(days.map((t) => [t, 24 * part(t, db.createdAt)])))] : ground

  let sharedFixedUsd = 0
  const items: UsageItem[] = USAGE_ITEMS.flatMap(({ price, ...spec }) => {
    if (spec.fixed) {
      const mine = fixed?.filter((p) => p.item === spec.key)
      let item: UsageItem | null = null
      if (!mine) {
        if (price) {
          const dailyQuantity = days.map((t) => part(t))
          const daily = days.map((t, d) => (dailyQuantity[d] * price) / daysInCalendarMonthOf(t))
          item = { ...spec, quantity: total(dailyQuantity), usd: total(daily), daily, dailyQuantity, projects: [] }
        }
      } else if (mine.length) {
        const daily = days.map((t) => total(mine.map((p) => (p.monthly / daysInCalendarMonthOf(t)) * part(t, p.since))))
        const dailyQuantity = days.map((t) => Math.max(...mine.map((p) => part(t, p.since))))
        const parts = mine.map((p) => ({
          label: p.label,
          detail: p.detail,
          rate: p.rate,
          monthly: p.monthly,
          usd: total(days.map((t) => (p.monthly / daysInCalendarMonthOf(t)) * part(t, p.since))),
        }))
        const monthly = total(mine.map((p) => p.monthly))
        item = { ...spec, rate: `$${monthly.toFixed(2)} a month`, quantity: total(dailyQuantity), usd: total(daily), daily, dailyQuantity, projects: [], parts, monthly }
      }
      if (!item) return []
      sharedFixedUsd += item.usd
      return [item]
    }
    if (spec.key === 'storage') {
      if (!kept || (!kept.regions.length && !kept.images.length)) return []
      const regionDay = (r: (typeof kept.regions)[number], t: number) => (keptOn(r, t, to) / GB) * (r.perGb / daysInCalendarMonthOf(t)) * part(t)
      const imageDay = (i: (typeof kept.images)[number], t: number) => (i.bytes / GB) * (kept.imagePerGb / daysInCalendarMonthOf(t)) * part(t, i.since)
      const daily = days.map((t) => total(kept.regions.map((r) => regionDay(r, t))) + total(kept.images.map((i) => imageDay(i, t))))
      const dailyQuantity = days.map((t) =>
        part(t) > 0 ? (total(kept.regions.map((r) => keptOn(r, t, to))) + total(kept.images.filter((i) => i.since < t + DAY).map((i) => i.bytes))) / GB : 0,
      )
      const perProject = new Map<string, { quantity: number; usd: number }>()
      const parts = kept.regions.flatMap((r) => {
        const regionDailyUsd = days.map((t) => regionDay(r, t))
        const usd = total(regionDailyUsd)
        const there = r.now ?? keptOn(r, Math.floor(Math.min(now, to) / DAY) * DAY, to)
        for (const [project, bytes] of r.projects) {
          const share = there > 0 ? bytes / there : 0
          const p = perProject.get(project) ?? { quantity: 0, usd: 0 }
          perProject.set(project, { quantity: p.quantity + bytes / GB, usd: p.usd + usd * share })
          totalByProject.set(project, (totalByProject.get(project) ?? 0) + usd * share)
          days.forEach((t, d) => {
            if (regionDailyUsd[d] > 0 && share > 0) addSlice(project, 'all', 'storage', d, (keptOn(r, t, to) / GB) * share * (part(t) / daysInCalendarMonthOf(t)), regionDailyUsd[d] * share)
          })
        }
        const label = `Kept in ${r.region}`
        const rate = `${perGb(r.perGb)} a month`
        if (!r.kinds.length) return [{ label, detail: r.only ?? 'Everything kept there', rate, quantity: there / GB, usd }]
        return r.kinds.map((k) => ({ label, detail: k.files === null ? k.kind : `${k.kind}, ${k.files.toLocaleString('en-US')} ${k.files === 1 ? 'file' : 'files'}`, rate, quantity: k.bytes / GB, usd: there > 0 ? (usd * k.bytes) / there : 0 }))
      })
      if (kept.images.length)
        parts.push({
          label: "The builder's images",
          detail: `${kept.images.length} ${kept.images.length === 1 ? 'version' : 'versions'} of what your builds run in`,
          rate: `${perGb(kept.imagePerGb)} a month`,
          quantity: total(kept.images.map((i) => i.bytes)) / GB,
          usd: total(kept.images.map((i) => total(days.map((t) => imageDay(i, t))))),
        })
      const projects = [...perProject].map(([project, m]) => ({ project, ...m })).sort((a, b) => b.usd - a.usd)
      return [{ ...spec, quantity: total(parts.map((p) => p.quantity)), usd: total(daily), daily, dailyQuantity, projects, parts }]
    }
    if (spec.key === 'database-requests') {
      if (!db) return []
      const at = (t: number) => (t >= since ? db.days.get(t) : undefined)
      const dailyQuantity = days.map((t) => (at(t)?.reads ?? 0) + (at(t)?.writes ?? 0))
      const daily = days.map((t) => (at(t)?.reads ?? 0) * READ_UNIT + (at(t)?.writes ?? 0) * WRITE_UNIT)
      const usd = total(daily)
      sharedFixedUsd += usd
      const [reads, writes] = [total(days.map((t) => at(t)?.reads ?? 0)), total(days.map((t) => at(t)?.writes ?? 0))]
      const parts = [
        { label: 'Reads', detail: 'Deploys and the dashboard reading records, sessions and members, a unit for each 4 KB', rate: '$0.125 per million', quantity: reads, usd: reads * READ_UNIT },
        { label: 'Writes', detail: 'Deploys, changes and sign-ins writing records and their indexes, a unit for each 1 KB', rate: '$0.625 per million', quantity: writes, usd: writes * WRITE_UNIT },
      ]
      return [{ ...spec, quantity: reads + writes, usd, daily, dailyQuantity, projects: [], parts }]
    }
    if (spec.key === 'database-storage') {
      if (!db) return []
      const gb = db.bytes / GB
      const keptDay = (t: number) => part(t, db.createdAt)
      const daily = days.map((t) => (gb * (TABLE_GB_MONTH + BACKUP_GB_MONTH) * keptDay(t)) / daysInCalendarMonthOf(t))
      const usd = total(daily)
      sharedFixedUsd += usd
      const dailyQuantity = days.map((t) => (keptDay(t) > 0 ? gb : 0))
      const share = (perGbMonth: number) => total(days.map((t) => (gb * perGbMonth * keptDay(t)) / daysInCalendarMonthOf(t)))
      const records = db.records.toLocaleString('en-US')
      const parts = [
        { label: 'Records', detail: `${records} ${db.records === 1 ? 'record' : 'records'} and their indexes`, rate: `${perGb(TABLE_GB_MONTH)} a month`, quantity: gb, usd: share(TABLE_GB_MONTH) },
        { label: 'Backups', detail: 'Any second of the last 35 days can be restored', rate: `${perGb(BACKUP_GB_MONTH)} a month`, quantity: gb, usd: share(BACKUP_GB_MONTH) },
      ]
      return [{ ...spec, quantity: gb, usd, daily, dailyQuantity, projects: [], parts }]
    }
    if (spec.key === 'running') {
      // Reading the account's bill for the free use and the tax. Before 0.4.0 the questions weren't counted: two a day, then.
      const counted = Math.min(...questions.keys())
      const asked = new Map(
        [...(bill?.days ?? []).filter((d) => d.day < counted).map((d) => [d.day, 2] as const), ...questions].map(([day, n]) => [day, { quantity: n, usd: n * BILL_QUESTION }]),
      )
      const list = [...quiet, ...(asked.size ? [{ label: 'Reading your bill', detail: 'For the free use and the tax on this page, once a day', rate: '$0.01 a question', unit: 'requests' as const, days: asked }] : [])]
      const at = (p: (typeof list)[number], t: number) => (t >= since ? p.days.get(t) : undefined)
      // And anything the ledger counts that this page has no item for.
      const more = fromLedger.get(spec.key)
      const daily = days.map((t, k) => total(list.map((p) => at(p, t)?.usd ?? 0)) + (more?.daily[k] ?? 0))
      const usd = total(daily)
      if (usd <= 0) return []
      sharedFixedUsd += usd
      const parts = list.map((p) => {
        const quantity = total(days.map((t) => at(p, t)?.quantity ?? 0))
        return { label: p.label, detail: p.detail, rate: p.rate, quantity: 0, used: backgroundWords(p.unit, quantity), usd: total(days.map((t) => at(p, t)?.usd ?? 0)) }
      })
      return [{ ...spec, quantity: 0, usd, daily, dailyQuantity: days.map(() => 0), projects: [], parts: [...parts, ...(more?.parts ?? [])] }]
    }
    if (spec.key === 'cache-reads' || spec.key === 'cache-writes' || spec.key === 'image-cache-reads') {
      if (!pics || (spec.key === 'cache-writes' && !pics.detailed)) return []
      const of = (r: (typeof picRows)[number]) => Number(spec.key === 'cache-reads' ? r.served : spec.key === 'cache-writes' ? r.renders : r.images_served)
      const perProject = new Map<string, number>()
      const dailyQuantity = days.map(() => 0)
      for (const r of picRows) {
        perProject.set(r.project, (perProject.get(r.project) ?? 0) + of(r))
        const k = Math.round((Date.parse(`${r.day}T00:00:00Z`) - from) / DAY)
        if (k >= 0 && k < days.length) dailyQuantity[k] += of(r)
      }
      const quantity = total(dailyQuantity)
      if (quantity <= 0) return []
      const projects = [...perProject]
        .filter(([, n]) => n > 0)
        .map(([project, n]) => ({ project, quantity: n, usd: 0 }))
        .sort((a, b) => b.quantity - a.quantity)
      const item: UsageItem = { ...spec, quantity, usd: 0, daily: days.map(() => 0), dailyQuantity, projects }
      if (spec.key === 'cache-reads' && pics.detailed) {
        const [stale, prerender] = [total(picRows.map((r) => Number(r.stale))), total(picRows.map((r) => Number(r.prerender)))]
        const looked = total(picRows.map((r) => Number(r.looked)))
        item.parts = [
          { label: 'Fresh', detail: looked ? `${Math.round(((quantity - stale - prerender) / looked) * 100)}% of the requests the cache looked at` : undefined, rate: 'No charge', quantity: quantity - stale - prerender, usd: 0 },
          { label: 'Stale', detail: 'Served at once while the page was made again behind it', rate: 'No charge', quantity: stale, usd: 0 },
          { label: "The build's pages", detail: 'Served until a function made the page', rate: 'No charge', quantity: prerender, usd: 0 },
        ]
      }
      return [item]
    }
    if (spec.key === 'images') {
      if (!pics) return []
      const perProject = new Map<string, number>()
      const dailyQuantity = days.map(() => 0)
      for (const r of picRows) {
        perProject.set(r.project, (perProject.get(r.project) ?? 0) + Number(r.resizes))
        const k = Math.round((Date.parse(`${r.day}T00:00:00Z`) - from) / DAY)
        if (k >= 0 && k < days.length) dailyQuantity[k] += Number(r.resizes)
      }
      const quantity = total(dailyQuantity)
      if (quantity <= 0) return []
      const projects = [...perProject]
        .filter(([, n]) => n > 0)
        .map(([project, n]) => ({ project, quantity: n, usd: n * price }))
        .sort((a, b) => b.usd - a.usd)
      return [{ ...spec, quantity, usd: quantity * price, daily: dailyQuantity.map((q) => q * price), dailyQuantity, projects }]
    }
    if (spec.key === 'builds') {
      if (!own) return []
      const at = (t: number) => (t >= since ? own.map((f) => ({ f, d: f.days.get(t) })) : [])
      const daily = days.map((t) => total(at(t).map(({ d }) => d?.usd ?? 0)))
      const dailyQuantity = days.map((t) => total(at(t).map(({ f, d }) => ((d?.seconds ?? 0) * f.memoryGb) / 3600)))
      if (total(daily) <= 0) return []
      const parts = own.map((f) => {
        const mine = days.filter((t) => t >= since).map((t) => f.days.get(t))
        const runs = total(mine.map((d) => d?.runs ?? 0))
        return {
          label: f.label,
          detail: `${f.detail}: ${runs.toLocaleString('en-US')} ${runs === 1 ? 'run' : 'runs'} at ${Number(f.memoryGb.toFixed(2))} GB`,
          rate: spec.rate,
          quantity: total(mine.map((d) => ((d?.seconds ?? 0) * f.memoryGb) / 3600)),
          usd: total(mine.map((d) => d?.usd ?? 0)),
        }
      })
      return [{ ...spec, quantity: total(dailyQuantity), usd: total(daily), daily, dailyQuantity, projects: [], parts }]
    }
    // From the logs, from the ledger, or from both, each for its own hours.
    const of = MEASURE[spec.key] as (typeof MEASURE)[string] | undefined
    const counted = fromLedger.get(spec.key)
    if (!of && !counted) return []
    const perProject = new Map<string, { quantity: number; usd: number }>()
    const dailyQuantity = days.map((_, k) => counted?.dailyQuantity[k] ?? 0)
    const daily = days.map((_, k) => counted?.daily[k] ?? 0)
    for (const s of counted?.slices ?? []) {
      const p = perProject.get(s.project) ?? { quantity: 0, usd: 0 }
      perProject.set(s.project, { quantity: p.quantity + total(s.dailyQuantity), usd: p.usd + total(s.daily) })
    }
    if (of) for (const r of allRows) {
      const m = of(r, price)
      const p = perProject.get(r.project) ?? { quantity: 0, usd: 0 }
      perProject.set(r.project, { quantity: p.quantity + m.quantity, usd: p.usd + m.usd })
      const k = Math.round((r.t - from) / DAY)
      if (k >= 0 && k < days.length) {
        dailyQuantity[k] += m.quantity
        daily[k] += m.usd
      }
    }
    const projects = [...perProject]
      .map(([project, m]) => ({ project, ...m }))
      .filter((p) => p.quantity > 0 || p.usd > 0)
      .sort((a, b) => b.usd - a.usd)
    // The days' sums, not the projects': some of it may be nobody's in particular (an address with no project).
    const item: UsageItem = { ...spec, quantity: total(dailyQuantity), usd: total(daily), daily, dailyQuantity, projects }
    if (!of) {
      item.parts = counted?.parts
      return [item]
    }
    if (spec.key === 'transfer') {
      const regions = new Map<string, number>()
      const files = new Map<string, number>()
      for (const r of ledgerRows) {
        if (r.meter !== 'egress_bytes' || r.day < 0 || r.day >= days.length) continue
        const of = r.project.startsWith(FILES) ? files : regions
        of.set(r.region, (of.get(r.region) ?? 0) + r.quantity / GB)
      }
      const before = total(allRows.map((r) => r.wire_before)) / GB
      if (regions.size + files.size > 0)
        item.parts = [
          ...[...regions].sort((a, b) => b[1] - a[1]).map(([region, quantity]) => ({ label: `From ${region}`, rate: perGb(egressGb(region)), quantity, usd: quantity * egressGb(region) })),
          ...[...files].sort((a, b) => b[1] - a[1]).map(([region, quantity]) => ({ label: 'Files your apps store', detail: `From ${region}`, rate: perGb(egressGb(region)), quantity, usd: quantity * egressGb(region) })),
          ...(before > 0 ? [{ label: 'Before the routers counted it', detail: 'From the request logs', rate: perGb(egressGb(HOME_REGION)), quantity: before, usd: before * egressGb(HOME_REGION) }] : []),
        ]
    }
    if (spec.key === 'origin-transfer') {
      const [out, back, bodies] = [total(allRows.map((r) => r.hop_out)) / GB, total(allRows.map((r) => r.hop_in)) / GB, total(allRows.map((r) => r.hop_bodies)) / GB]
      if (out + back > 0) {
        item.parts = [
          { label: 'To your functions', detail: 'Requests, with their headers and encryption', rate: perGb(price), quantity: out, usd: out * price },
          { label: 'From your functions', detail: 'Responses, and what your functions logged and called', rate: perGb(price), quantity: back, usd: back * price },
          ...(bodies > 0 ? [{ label: 'Before the routers counted it', detail: 'Request and response bodies alone', rate: perGb(price), quantity: bodies, usd: bodies * price }] : []),
        ]
      }
    }
    if (spec.key === 'network-transfer' && network.traffic) {
      const all = total(network.traffic.edges.map((e) => e.usd))
      const scale = all > 0 ? item.usd / all : 0
      item.parts = network.traffic.edges.map((e) => ({ label: e.name, rate: perGb(e.perGb), quantity: (e.bytes / GB) * scale, usd: e.usd * scale }))
    }
    return [item]
  })

  // Per-(project, env) "without concurrent compute" totals for both the full period and client-side filtering.
  const aloneMap = new Map<string, UsageAloneSlice>()
  for (const a of alone) {
    const aEnv = envOf(a.deployment)
    const key = `${a.project}\0${aEnv}`
    const cur = aloneMap.get(key) ?? { project: a.project, env: aEnv, durationGbHours: 0, invocations: 0 }
    cur.durationGbHours += (a.gb_s ?? 0) / 3600
    cur.invocations += a.requests ?? 0
    aloneMap.set(key, cur)
  }
  const aloneSlices = [...aloneMap.values()].map((a) => ({
    ...a,
    durationGbHours: round6(a.durationGbHours),
    invocations: Math.round(a.invocations),
  }))
  const compare = (key: string, quantity: number) => {
    const item = items.find((i) => i.key === key)
    // At what the item's own use cost on average, so both are at the same mix of processors.
    if (item && item.usd > 0 && item.quantity > 0 && quantity > 0) item.alone = { quantity, usd: quantity * (item.usd / item.quantity) }
  }
  compare('duration', total(aloneSlices.map((a) => a.durationGbHours)))
  compare('invocations', total(aloneSlices.map((a) => a.invocations)))

  // Compact rounded slices for instant client-side filtering.
  const slices: UsageSlice[] = [...sliceMap.values()].map((s) => ({
    ...s,
    dailyQuantity: s.dailyQuantity.map(round6),
    daily: s.daily.map(round6),
  }))

  const allProjects = [...totalByProject]
    .map(([project, usd]) => ({ project, usd }))
    .sort((a, b) => b.usd - a.usd || a.project.localeCompare(b.project))
  const allUsageUsd = allProjects.reduce((a, p) => a + p.usd, 0)

  // Per-project breakdown for `By project` view and chart grouping.
  const projMap = new Map<string, UsageProjectBreakdown>()
  const ensureProj = (project: string): UsageProjectBreakdown => {
    let p = projMap.get(project)
    if (!p) {
      p = {
        project,
        usd: 0,
        functionsUsd: 0,
        transferUsd: 0,
        otherUsd: 0,
        productionUsd: prodByProject.get(project) ?? 0,
        previewUsd: prevByProject.get(project) ?? 0,
        daily: days.map(() => 0),
        items: [],
      }
      projMap.set(project, p)
    }
    return p
  }
  for (const s of slices) {
    const p = ensureProj(s.project)
    for (let d = 0; d < days.length; d++) p.daily[d] += s.daily[d]
  }
  for (const item of items) {
    if (item.fixed || !item.projects.length) continue
    for (const pu of item.projects) {
      const p = ensureProj(pu.project)
      p.usd += pu.usd
      if (item.group === 'functions') p.functionsUsd += pu.usd
      else if (item.group === 'transfer') p.transferUsd += pu.usd
      else p.otherUsd += pu.usd
      p.items.push({ key: item.key, label: item.label, group: item.group, unit: item.unit, quantity: pu.quantity, usd: pu.usd })
    }
  }
  const projectBreakdowns = [...projMap.values()]
    .map((p) => ({ ...p, items: p.items.sort((a, b) => b.usd - a.usd || b.quantity - a.quantity) }))
    .sort((a, b) => b.usd - a.usd || a.project.localeCompare(b.project))

  // Account-wide free allowances for the period.
  const meters: Record<string, Meter> = {}
  const metered = (allowance: string, keys: string[]) => {
    const mine = items.filter((i) => keys.includes(i.key))
    if (mine.length) meters[allowance] = { mine: days.map((_, d) => total(mine.map((i) => i.dailyQuantity[d] ?? 0))), costs: Object.fromEntries(mine.map((i) => [i.key, i.daily])) }
  }
  metered('function-time', ['duration', 'builds'])
  metered('invocations', ['invocations'])
  metered('transfer', ['transfer', 'function-transfer'])
  for (const p of fixed ?? []) {
    if (!p.free) continue
    const { key, perMonth, price } = p.free
    const meter = (meters[key] ??= { mine: days.map(() => 0), costs: {} })
    const costs = (meter.costs[p.item] ??= days.map(() => 0))
    days.forEach((t, d) => {
      const q = (perMonth / daysInCalendarMonthOf(t)) * part(t, p.since)
      meter.mine[d] += q
      costs[d] += q * price
    })
  }
  // The ledger's own, and the background's, each by the allowance it draws on.
  const draw = (allowance: string, item: string, d: number, quantity: number, usd: number) => {
    if (d < 0 || d >= days.length || quantity <= 0) return
    const meter = (meters[allowance] ??= { mine: days.map(() => 0), costs: {} })
    meter.mine[d] += quantity
    const costs = (meter.costs[item] ??= days.map(() => 0))
    costs[d] += usd
  }
  for (const r of ledgerRows) {
    const f = LEDGER_FREE[r.meter]
    if (f) draw(f.allowance, f.item, r.day, r.quantity * f.per, r.usd)
  }
  for (const p of quiet) if (p.free) for (const [t, d] of p.days) if (t >= since) draw(p.free, 'running', Math.round((t - from) / DAY), d.quantity, d.usd)
  if (db) {
    const gbMonths = days.map((t) => ((db.bytes / GB) * part(t, db.createdAt)) / daysInCalendarMonthOf(t))
    meters['database-storage'] = { mine: gbMonths, costs: { 'database-storage': gbMonths.map((q) => q * TABLE_GB_MONTH) } }
  }
  const free = freeAllowances(meters, bill, { from, to, since, daysInMonth })
  const taxRate = bill?.tax && bill.tax.usage > 0 ? bill.tax.tax / bill.tax.usage : undefined
  const base: Usage = {
    from,
    to,
    daysInMonth,
    since,
    days,
    items,
    free,
    freeKnown: !!bill,
    taxRate,
    accountUsd: w.kind === 'month' && bill?.tax?.usage ? bill.tax.usage : undefined,
    isCurrentMonth,
    complete,
    env: 'all',
    selectedProjects: [],
    allProjects,
    allUsageUsd,
    sharedFixedUsd,
    projects: projectBreakdowns,
    slices,
    aloneSlices,
  }
  return filter?.env || filter?.projects?.length ? filterUsage(base, filter.env, filter.projects) : base
}

/* ── what an API is built with ───────────────────────────────── */

/**
 * Projects that have answered `/openapi.json`: FastAPI serves it unless told
 * not to, and nothing else on the Python runtime does by default. From the
 * hourly rollup, so it costs the same however much traffic there is.
 */
export async function fastapiProjects(): Promise<Set<string>> {
  const rows = await query<{ project: string }>(
    `SELECT p.project AS project FROM forkrail.requests_paths_1h AS p
     WHERE p.path = '/openapi.json' AND p.status = 200
     GROUP BY p.project`,
    {},
  )
  return new Set(rows.map((r) => r.project))
}

/* ── routing: what decided each request ──────────────────────── */

/** The steps of a request's routing, in the router's order (crates/router/src/proxy.rs). */
export type RoutingStep = 'firewall' | 'project_bulk' | 'project_rules' | 'bulk' | 'rules' | 'static' | 'external' | 'cache' | 'function' | 'router'

export type RoutingTraffic = { from: number; to: number; steps: Partial<Record<RoutingStep, number>>; rules: { rule: string; requests: number }[] }

/**
 * A project's public requests over the last day by the step that decided them,
 * from the access log's `rule` (its name, as the router logs it) and outcome,
 * and the rules that decided the most. A redirect without a rule is the
 * router's own (`//` to `/`), before any step. Files, the cache and the
 * router's own answers are counted as the CDN overview counts them (`PATH_STEP`).
 */
export async function routingTraffic(project: string, now: number): Promise<RoutingTraffic> {
  const from = now - DAY
  const where = `q.project = {project:String} AND q.time > fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND q.entry = 'https'`
  const [steps, rules] = await Promise.all([
    query<{ step: RoutingStep; n: number }>(
      `SELECT multiIf(q.outcome IN ('firewall', 'rate_limit_api'), 'firewall', q.rule = 'project bulk redirects', 'project_bulk', startsWith(q.rule, 'project rule '), 'project_rules',
              q.rule = 'bulk redirects', 'bulk', q.rule != '', 'rules', q.outcome IN ('static', 'static_failed') OR startsWith(q.outcome, 'image_'), 'static',
              q.outcome IN ('external', 'external_failed'), 'external', q.outcome = 'cache', 'cache',
              q.outcome IN ('not_found', 'routed', 'rules_unavailable', 'bad_request', 'loop', 'too_large', 'headers_too_large', 'paused', 'redirect', 'redirect_failed')
                OR startsWith(q.outcome, 'insights'), 'router',
              'function') AS step, count() AS n
       FROM forkrail.requests AS q WHERE ${where} GROUP BY step`,
      { project, from },
    ),
    query<{ rule: string; requests: number }>(
      `SELECT q.rule AS rule, count() AS requests FROM forkrail.requests AS q WHERE ${where} AND q.rule != ''
       GROUP BY rule ORDER BY requests DESC, rule LIMIT 8`,
      { project, from },
    ),
  ])
  return { from, to: now, steps: Object.fromEntries(steps.map((s) => [s.step, Number(s.n)])), rules: rules.map((r) => ({ rule: r.rule, requests: Number(r.requests) })) }
}

/* ── CDN: where requests ended, and the edge's cache ─────────── */

/** Where a request the routers saw ended, as `CdnOverview.path` names it. */
const PATH_STEP = `multiIf(q.outcome IN ('firewall', 'rate_limit_api'), 'firewall',
  q.outcome IN ('redirect', 'redirect_failed', 'external', 'external_failed', 'routed'), 'rules',
  q.outcome IN ('static', 'static_failed') OR startsWith(q.outcome, 'image_'), 'files',
  q.outcome = 'cache', 'server',
  q.outcome IN ('not_found', 'rules_unavailable', 'bad_request', 'loop', 'too_large', 'headers_too_large', 'paused') OR startsWith(q.outcome, 'insights'), 'other',
  'app')`

/** A p90 of the routers' time to first byte where `cond` holds; -1 where nothing did. */
const p90 = (cond: string) => `if(countIf(q.ttfb_ms IS NOT NULL AND ${cond}) = 0, -1, quantileIf(0.9)(ifNull(q.ttfb_ms, 0), q.ttfb_ms IS NOT NULL AND ${cond}))`
const ms90 = (v: number) => (v < 0 || !Number.isFinite(v) ? null : Math.round(v))

/**
 * What the box records for the CDN tab, beyond what every install has: how a request came
 * (`requests.via`), the routers' word on what CloudFront may keep (`requests.edge`) and
 * CloudFront's own lines (`edge_requests`), the last two from 0.3.0 (schema.sql).
 */
const cdnRecorded = cached(60_000, async () => {
  const [cols, tables] = await Promise.all([
    query<{ name: string }>(`SELECT c.name AS name FROM system.columns AS c WHERE c.database = currentDatabase() AND c.table = 'requests' AND c.name IN ('via', 'edge')`),
    query<{ name: string }>(`SELECT t.name AS name FROM system.tables AS t WHERE t.database = currentDatabase() AND t.name = 'edge_requests'`),
  ])
  return { via: cols.some((c) => c.name === 'via'), edge: cols.length === 2, lines: tables.length === 1 }
})

/**
 * The routers' `requests.edge` in the tab's words, anything newer not shown. A request the visitor
 * left before its answer says none (`gone`, from its outcome); any other that says none (`''`) is
 * from before the routers said, in the window the recording began in. So the reasons add up to
 * the misses and bypasses.
 */
const NOT_CACHED: Record<string, NotCached> = {
  kept: 'miss', no_header: 'no_header', private: 'private', cookie: 'cookie', visitor: 'visitor', method: 'method', error: 'error', page: 'page', tags: 'tags',
  off: 'off', gone: 'gone', '': 'unrecorded',
}
const EDGE_REASON = "if(q.edge = '' AND q.outcome = 'client_gone', 'gone', q.edge)"

/**
 * A project's CDN numbers over a window and the one before it. The edge's own
 * answers come from the spend ledger (`usage`: what the edge's log stream
 * charged under deployment `edge`, crates/router/src/edge_stream.rs); every
 * other request from the routers' log. Where the box has them, CloudFront's own
 * lines (`edge_requests`) give the hits, where visitors were answered and the
 * edge's time to first byte, and the routers' `requests.edge` tells misses from
 * bypasses and says why an answer wasn't kept; before that those come back empty
 * and the routers' times stand in.
 */
export async function cdnOverview(project: string, range: Range, now: number): Promise<CdnOverview> {
  const { bucketMs, count, from } = windowOf(range, now)
  const span = bucketMs * count
  const prev = from - span
  const p: Params = { project, from, prev }
  const routed = `${projectIs('q.project')} AND q.time >= fromUnixTimestamp64Milli({prev:Int64}, 'UTC') AND q.entry = 'https'`
  const edge = `${projectIs('u.project')} AND u.time >= fromUnixTimestamp64Milli({prev:Int64}, 'UTC') AND u.deployment = 'edge' AND u.meter = 'edge_requests'`
  const cur = `q.time >= fromUnixTimestamp64Milli({from:Int64}, 'UTC')`
  const has = await cdnRecorded().catch(() => ({ via: false, edge: false, lines: false }))
  // `edged`: the requests that came through the edge and reached a router, the edge's misses and
  // bypasses together; where the routers don't say how each came, every request.
  // `fronted`: the requests CloudFront sent. `cached` and `app`: answered from the routers' own
  // cache and by the app, which stand in for the edge's figures on an install without CloudFront.
  type Row = { t: number; n: number; edged: number; errors: number; blocked: number; p90: number; p90c: number; p90f: number; misses: number; labelled: number; fronted: number; cached: number; app: number }
  const figures = `count() AS n, ${has.edge ? "countIf(q.via = 'cloudfront')" : 'count()'} AS edged, countIf(q.status >= 500) AS errors, countIf(q.outcome IN ('firewall', 'rate_limit_api')) AS blocked,
            ${p90('1')} AS p90, ${p90("q.outcome = 'cache'")} AS p90c, ${p90("q.outcome != 'cache'")} AS p90f,
            ${has.edge ? "countIf(q.via = 'cloudfront' AND q.edge = 'kept')" : '0'} AS misses, ${has.edge ? "countIf(q.edge != '')" : '0'} AS labelled,
            ${has.via ? "countIf(q.via = 'cloudfront')" : '0'} AS fronted, countIf(q.outcome = 'cache') AS cached, countIf(${PATH_STEP} = 'app') AS app`
  // CloudFront's own lines: its hits, and its time to first byte (all, from its copy, the rest).
  type Lines = { t: number; lines: number; hits: number; timed: number; p90: number; p90c: number; p90f: number }
  const e90 = (cond: string) => `if(countIf(e.ttfb_ms IS NOT NULL AND ${cond}) = 0, -1, quantileIf(0.9)(ifNull(e.ttfb_ms, 0), e.ttfb_ms IS NOT NULL AND ${cond}))`
  const lineFigures = `sum(e.requests) AS lines, sumIf(e.requests, e.result = 'Hit') AS hits, countIf(e.ttfb_ms IS NOT NULL) AS timed,
            ${e90('1')} AS p90, ${e90("e.result = 'Hit'")} AS p90c, ${e90("e.result != 'Hit'")} AS p90f`
  const lined = `${projectIs('e.project')} AND e.time >= fromUnixTimestamp64Milli({prev:Int64}, 'UTC')`
  const eCur = `e.time >= fromUnixTimestamp64Milli({from:Int64}, 'UTC')`
  const none = Promise.resolve([] as never[])
  const [buckets, windows, hits, steps, regions, settings, isrNow, isrBefore, reasons, reasonPaths, lineBuckets, lineWindows, places] = await Promise.all([
    query<Row>(
      `SELECT toUnixTimestamp(${WINDOW_SQL[range]}) * 1000 AS t, ${figures}
       FROM forkrail.requests AS q WHERE ${routed} AND ${cur} GROUP BY t ORDER BY t`,
      p,
    ),
    query<Row>(`SELECT if(${cur}, 1, 0) AS t, ${figures} FROM forkrail.requests AS q WHERE ${routed} GROUP BY t`, p),
    query<{ t: number; n: number }>(
      `SELECT toUnixTimestamp(${WINDOW_SQL[range].replaceAll('q.', 'u.')}) * 1000 AS t, sum(u.quantity) AS n
       FROM forkrail.usage AS u WHERE ${edge} GROUP BY t`,
      p,
    ),
    query<{ cur: number; step: PathStep; n: number }>(`SELECT if(${cur}, 1, 0) AS cur, ${PATH_STEP} AS step, count() AS n FROM forkrail.requests AS q WHERE ${routed} GROUP BY cur, step`, p),
    query<{ region: string; n: number }>(
      `SELECT q.region AS region, count() AS n FROM forkrail.requests AS q
       WHERE ${routed} AND ${cur} AND q.region != '' AND ${PATH_STEP} = 'app' GROUP BY region ORDER BY n DESC`,
      p,
    ),
    getProject(project),
    cacheSplit(project, range, now),
    cacheSplit(project, range, now - span),
    has.edge
      ? query<{ reason: string; n: number }>(
          `SELECT ${EDGE_REASON} AS reason, count() AS n FROM forkrail.requests AS q
           WHERE ${routed} AND ${cur} AND q.via = 'cloudfront' GROUP BY reason`,
          p,
        )
      : none,
    has.edge
      ? query<{ path: string; reason: string; n: number }>(
          `SELECT q.path AS path, ${EDGE_REASON} AS reason, count() AS n FROM forkrail.requests AS q
           WHERE ${routed} AND ${cur} AND q.via = 'cloudfront' AND reason IN {reasons:Array(String)}
           GROUP BY path, reason ORDER BY n DESC LIMIT 8`,
          { ...p, reasons: Object.keys(NOT_CACHED).filter(Boolean) },
        )
      : none,
    has.lines
      ? query<Lines>(
          `SELECT toUnixTimestamp(${WINDOW_SQL[range].replaceAll('q.', 'e.')}) * 1000 AS t, ${lineFigures}
           FROM forkrail.edge_requests AS e WHERE ${lined} AND ${eCur} GROUP BY t ORDER BY t`,
          p,
        )
      : none,
    has.lines ? query<Lines>(`SELECT if(${eCur}, 1, 0) AS t, ${lineFigures} FROM forkrail.edge_requests AS e WHERE ${lined} GROUP BY t`, p) : none,
    has.lines
      ? query<{ code: string; n: number; hits: number; p90: number }>(
          `SELECT upper(substring(e.location, 1, 3)) AS code, sum(e.requests) AS n, sumIf(e.requests, e.result = 'Hit') AS hits, ${e90('1')} AS p90
           FROM forkrail.edge_requests AS e WHERE ${lined} AND ${eCur} AND e.location != '' AND e.location != '-'
           GROUP BY code ORDER BY n DESC`,
          p,
        )
      : none,
  ])

  // CloudFront in front of the routers, in this window or the one before: its own answers in the
  // ledger, its lines, or requests that came through it. An install has none until its owner adds
  // a distribution (deploy/aws/cloudfront.sh); until then the routers' own cache is the cache the
  // figures are about: its answers the hits, the app's the rest.
  const atEdge = hits.some((h) => Number(h.n) > 0) || lineWindows.some((l) => Number(l.lines) > 0) || windows.some((w) => Number(w.fronted) > 0)

  const series: CdnPoint[] = Array.from({ length: count }, (_, i) => ({
    t: from + i * bucketMs, requests: 0, errors: 0, ttfbP90: null, ttfbCachedP90: null, ttfbFreshP90: null, hits: 0, misses: 0, bypasses: 0, blocked: 0,
  }))
  const at = (t: number) => series[Math.round((t - from) / bucketMs)]
  // Misses told apart from bypasses only where the routers said, in this window (and in the one
  // before, for how they moved: the first window that has them has nothing to compare with).
  const split = atEdge && windows.some((w) => Number(w.t) === 1 && Number(w.labelled) > 0)
  const beforeSplit = atEdge && windows.some((w) => Number(w.t) === 0 && Number(w.labelled) > 0)
  const routerN = new Map<number, number>()
  for (const r of buckets) {
    const pt = at(Number(r.t))
    if (!pt) continue
    routerN.set(pt.t, Number(r.n))
    pt.misses = split ? Number(r.misses) : 0
    pt.bypasses = atEdge ? Number(r.edged) - pt.misses : Number(r.app)
    if (!atEdge) pt.hits = Number(r.cached)
    pt.errors = Number(r.errors)
    pt.blocked = Number(r.blocked)
    pt.ttfbP90 = ms90(Number(r.p90))
    pt.ttfbCachedP90 = ms90(Number(r.p90c))
    pt.ttfbFreshP90 = ms90(Number(r.p90f))
  }
  // The ledger's hours and minutes: the window's go to their bucket, the one before's to its total.
  let hitsBefore = 0
  let ledgerNow = 0
  for (const h of hits) {
    const t = Number(h.t)
    if (t < from) hitsBefore += Number(h.n)
    else {
      const pt = at(t)
      if (pt) {
        pt.hits += Number(h.n)
        ledgerNow += Number(h.n)
      }
    }
  }
  // CloudFront's own lines, where a bucket has them: its hits alone (not its redirects or errors),
  // and its time to first byte, which is what the visitor waited.
  const linesAt = new Map(lineBuckets.map((l) => [Number(l.t), l]))
  for (const pt of series) {
    pt.requests = (atEdge ? pt.hits : 0) + (routerN.get(pt.t) ?? 0)
    const l = linesAt.get(pt.t)
    if (!l || !Number(l.lines)) continue
    pt.hits = Number(l.hits)
    if (Number(l.timed) > 0) {
      pt.ttfbP90 = ms90(Number(l.p90))
      pt.ttfbCachedP90 = ms90(Number(l.p90c))
      pt.ttfbFreshP90 = ms90(Number(l.p90f))
    }
  }

  // `routerTimes`: the routers' times where CloudFront's aren't there; off for the window before
  // where this one has CloudFront's, since the two don't measure the same wait.
  const totalsOf = (r: Row | undefined, edgeHits: number, l: Lines | undefined, routerTimes: boolean): CdnTotals => {
    const misses = split ? Number(r?.misses ?? 0) : 0
    const timed = l && Number(l.timed) > 0
    const router = (v: number | undefined) => (routerTimes && r ? ms90(Number(v)) : null)
    return {
      requests: Number(r?.n ?? 0) + edgeHits,
      errors: Number(r?.errors ?? 0),
      ttfbP90: timed ? ms90(Number(l.p90)) : router(r?.p90),
      ttfbCachedP90: timed ? ms90(Number(l.p90c)) : router(r?.p90c),
      ttfbFreshP90: timed ? ms90(Number(l.p90f)) : router(r?.p90f),
      hits: !atEdge ? Number(r?.cached ?? 0) : l && Number(l.lines) ? Number(l.hits) : edgeHits,
      misses,
      bypasses: atEdge ? Number(r?.edged ?? 0) - misses : Number(r?.app ?? 0),
      blocked: Number(r?.blocked ?? 0),
    }
  }
  // The ledger's edge answers for the requests and where they ended; the buckets' hits (CloudFront's
  // own where it has lines) for the cache's figures.
  const linesNow = lineWindows.find((l) => Number(l.t) === 1)
  const totals = totalsOf(windows.find((w) => Number(w.t) === 1), ledgerNow, linesNow, true)
  totals.hits = series.reduce((a, pt) => a + pt.hits, 0)
  const wasRow = windows.find((w) => Number(w.t) === 0)
  const timedNow = !!linesNow && Number(linesNow.timed) > 0
  const before = wasRow || hitsBefore ? totalsOf(wasRow, hitsBefore, lineWindows.find((l) => Number(l.t) === 0), !timedNow) : null

  const ORDER: PathStep[] = ['edge', 'firewall', 'rules', 'files', 'server', 'app', 'other']
  const stepOf = (c: number) => {
    const out: Record<PathStep, number> = { edge: c ? ledgerNow : hitsBefore, firewall: 0, rules: 0, files: 0, server: 0, app: 0, other: 0 }
    for (const s of steps) if (Number(s.cur) === c && s.step in out) out[s.step] += Number(s.n)
    return out
  }
  const nowPath = stepOf(1)
  const wasPath = stepOf(0)
  const path = ORDER.filter((s) => nowPath[s] > 0).map((step) => ({ step, requests: nowPath[step], before: before ? wasPath[step] : null }))

  const isrOf = (c: CacheSplit) => {
    const series: IsrPoint[] = c.series.map((s) => ({ t: s.t, hits: s.HIT + s.STALE + s.PRERENDER, revalidations: s.REVALIDATED + s.STALE, misses: s.MISS }))
    const totals: IsrTotals = { hits: 0, revalidations: 0, misses: 0 }
    for (const pt of series) {
      totals.hits += pt.hits
      totals.revalidations += pt.revalidations
      totals.misses += pt.misses
    }
    return { series, totals }
  }
  const isr = isrNow.recorded ? { ...isrOf(isrNow), before: isrOf(isrBefore).totals } : null

  const notCachedOf = new Map<NotCached, number>()
  for (const r of reasons) {
    const reason = NOT_CACHED[r.reason]
    if (reason) notCachedOf.set(reason, (notCachedOf.get(reason) ?? 0) + Number(r.n))
  }
  const notCached = split ? [...notCachedOf].map(([reason, requests]) => ({ reason, requests })).sort((a, b) => b.requests - a.requests) : null
  const notCachedPaths = split ? reasonPaths.map((r) => ({ path: r.path, reason: NOT_CACHED[r.reason], requests: Number(r.n) })).filter((r) => r.reason) : null
  const edges = places.length ? places.map((e) => ({ code: e.code, requests: Number(e.n), hits: Number(e.hits), ttfbP90: ms90(Number(e.p90)) })) : null

  return {
    range,
    bucketMs,
    edge: atEdge,
    series,
    totals,
    before,
    split,
    beforeSplit: split && beforeSplit,
    path,
    notCached: notCached?.length ? notCached : null,
    notCachedPaths,
    edges,
    functions: regions.map((r) => ({ region: r.region, requests: Number(r.n) })),
    functionRegions: settings?.regions ?? [],
    isr,
  }
}
