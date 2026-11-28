/*
 * A project's schedule runs, from the analytics store: every run is a row of
 * `requests` with its schedule's key (`schedule`), the run's id
 * (`schedule_run`, `manual-…` for Run now) and how late the router had it
 * (`schedule_delay_ms`). A run that didn't start has status 0 and the outcome
 * `schedule_expired` or `schedule_gone`. Asked as `reader`, with the project
 * and a time range, like every other read of the raw table (metrics.ts).
 */

import type { ScheduleRun, ScheduleStats } from '../lib/data/types.ts'
import { LAST_RUNS, LAST_RUNS_DAYS, RUNS_PAGE, type RunsQuery, detailWindow, fillBuckets } from '../lib/schedules.ts'
import { cached } from './aws.ts'
import { query, type Params } from './clickhouse.ts'

const MIN = 60_000
const DAY = 24 * 60 * MIN

/** Whether `requests` has the schedule columns (schema of 2026-11-14): the dashboard may be newer than the store. */
export const hasScheduleColumns = cached(60_000, async () => {
  const cols = await query<{ name: string }>(
    `SELECT c.name AS name FROM system.columns AS c
     WHERE c.database = currentDatabase() AND c.table = 'requests' AND c.name IN ('schedule', 'schedule_run', 'schedule_delay_ms')`,
  )
  return cols.length === 3
})

type RawRun = { id: string; key: string; run: string; t: number; total_ms: number; status: number; outcome: string; delay_ms: number | null; method: string; path: string; deployment: string }

const RUN_COLS = `q.request AS id, q.schedule AS key, q.schedule_run AS run, toUnixTimestamp64Milli(q.time) AS t, q.total_ms AS total_ms,
            q.status AS status, q.outcome AS outcome, q.schedule_delay_ms AS delay_ms, q.method AS method, q.path AS path, q.deployment AS deployment`
const IN_WINDOW = "q.project = {project:String} AND q.time > fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND q.time <= fromUnixTimestamp64Milli({to:Int64}, 'UTC')"
const FAILED = '(q.status = 0 OR q.status >= 400)'
const MANUAL = "startsWith(q.schedule_run, 'manual-')"
const STARTED = "q.outcome NOT IN ('schedule_expired', 'schedule_gone')"

const runOf = (r: RawRun): ScheduleRun => ({
  id: r.id,
  key: r.key,
  run: r.run,
  manual: r.run.startsWith('manual-'),
  time: r.t,
  totalMs: r.total_ms,
  status: r.status,
  outcome: r.outcome,
  delayMs: r.delay_ms ?? null,
  method: r.method,
  path: r.path,
  deployment: r.deployment,
})

/** Each schedule's last runs (up to `LAST_RUNS`, oldest first) over the last `LAST_RUNS_DAYS` days, by key. */
export async function lastRuns(project: string, now: number): Promise<Record<string, ScheduleRun[]>> {
  if (!(await hasScheduleColumns())) return {}
  const rows = await query<RawRun>(
    `SELECT ${RUN_COLS} FROM forkrail.requests AS q
     WHERE ${IN_WINDOW} AND q.schedule != ''
     ORDER BY q.time DESC LIMIT {per:UInt32} BY q.schedule`,
    { project, from: now - LAST_RUNS_DAYS * DAY, to: now + MIN, per: LAST_RUNS },
  )
  const out: Record<string, ScheduleRun[]> = {}
  for (const r of rows.reverse()) (out[r.key] ??= []).push(runOf(r))
  return out
}

/** Finite and not below zero, else none: ClickHouse's averages of nothing. */
const amount = (v: number | null) => (v != null && Number.isFinite(v) && v >= 0 ? v : null)

/** One schedule over the last `DETAIL_DAYS` days: its figures and its runs by bucket and status. */
export async function scheduleDetail(project: string, key: string, now: number) {
  const w = detailWindow(now)
  const empty = { ...w, stats: { runs: 0, failed: 0, manual: 0, avgMs: null, p95Ms: null, avgDelayMs: null } as ScheduleStats, buckets: fillBuckets(w, []) }
  if (!(await hasScheduleColumns())) return empty
  const params: Params = { project, key, from: w.from, to: w.to }
  const where = `${IN_WINDOW} AND q.schedule = {key:String}`
  const sec = Math.round(w.bucketMs / 1000)
  const [stats, rows] = await Promise.all([
    query<{ runs: number; failed: number; manual: number; avg_ms: number | null; p95_ms: number | null; avg_delay_ms: number | null }>(
      `SELECT count() AS runs, countIf(${FAILED}) AS failed, countIf(${MANUAL}) AS manual,
              ifNotFinite(avgIf(q.total_ms, ${STARTED}), -1) AS avg_ms,
              ifNotFinite(quantileIf(0.95)(q.total_ms, ${STARTED}), -1) AS p95_ms,
              ifNull(ifNotFinite(avg(q.schedule_delay_ms), -1), -1) AS avg_delay_ms
       FROM forkrail.requests AS q WHERE ${where}`,
      params,
    ),
    query<{ t: number; ok: number; client: number; server: number }>(
      `SELECT toUnixTimestamp(toStartOfInterval(q.time, INTERVAL ${sec} SECOND)) * 1000 AS t,
              countIf(q.status < 400 AND q.status != 0) AS ok, countIf(q.status BETWEEN 400 AND 499) AS client,
              countIf(q.status >= 500 OR q.status = 0) AS server
       FROM forkrail.requests AS q WHERE ${where} GROUP BY t ORDER BY t`,
      params,
    ),
  ])
  const s = stats[0]
  if (!s) return empty
  return {
    ...w,
    stats: { runs: s.runs, failed: s.failed, manual: s.manual, avgMs: amount(s.avg_ms), p95Ms: amount(s.p95_ms), avgDelayMs: amount(s.avg_delay_ms) },
    buckets: fillBuckets(w, rows),
  }
}

/** A page of a schedule's runs, newest first. */
export async function runsPage(o: RunsQuery): Promise<ScheduleRun[]> {
  if (!(await hasScheduleColumns())) return []
  const where = [IN_WINDOW, 'q.schedule = {key:String}']
  const params: Params = { project: o.project, key: o.key, from: o.from, to: o.to, limit: RUNS_PAGE }
  if (o.before != null) {
    params.before = o.before
    where.push("q.time < fromUnixTimestamp64Milli({before:Int64}, 'UTC')")
  }
  if (o.kind === 'manual') where.push(MANUAL)
  if (o.kind === 'scheduled') where.push(`NOT ${MANUAL}`)
  if (o.result === 'failed') where.push(FAILED)
  if (o.result === 'succeeded') where.push(`NOT ${FAILED}`)
  const rows = await query<RawRun>(`SELECT ${RUN_COLS} FROM forkrail.requests AS q WHERE ${where.join(' AND ')} ORDER BY q.time DESC LIMIT {limit:UInt32}`, params)
  return rows.map(runOf)
}
