/*
 * Schedules as the pages and the server check them before anything goes to
 * the control function, which checks them again (crates/cli/src/schedules.rs).
 * Nothing here reaches AWS: the pages use it too.
 */

import type { SchedulesOp } from '../server/control'
import type { ScheduleRun } from './data/types'

export const SCHEDULE_OPS = ['list', 'run', 'enable', 'disable', 'sync'] as const
/** The op that only looks: anyone's. The rest are a member's (server/roles.ts). */
export const SCHEDULE_LOOKS: readonly string[] = ['list']

const PROJECT = /^[a-z0-9-]{1,40}$/
/** A schedule's key: a name of `A-Za-z0-9._-`, or `c-`/`s-` and 16 hex digits (crates/common/src/schedules.rs). */
export const SCHEDULE_KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

/** One op on a project's schedules, checked: refuses anything the control function wouldn't take. */
export function checkSchedulesOp(d: unknown): SchedulesOp {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
  const op = SCHEDULE_OPS.find((x) => x === o.op)
  if (!op) throw new Error(`op: one of ${SCHEDULE_OPS.join(', ')}`)
  if (typeof o.project !== 'string' || !PROJECT.test(o.project)) throw new Error('Not a valid project name')
  const project = o.project
  const key = o.key === undefined || o.key === null ? undefined : typeof o.key === 'string' && SCHEDULE_KEY.test(o.key) ? o.key : null
  if (key === null) throw new Error('Not a valid schedule key')
  switch (op) {
    case 'run':
      if (!key) throw new Error('Run now needs the schedule’s key')
      return { op, project, key }
    case 'enable':
    case 'disable':
      return key ? { op, project, key } : { op, project }
    default:
      return { op, project }
  }
}

/** A run failed when it got no answer (it didn't start, or the function didn't reply) or an answer of 400 and up. */
export const runFailed = (r: Pick<ScheduleRun, 'status'>) => r.status === 0 || r.status >= 400

/** A run that never started: too late, or production no longer had its schedule. */
export const runSkipped = (r: Pick<ScheduleRun, 'outcome'>) => r.outcome === 'schedule_expired' || r.outcome === 'schedule_gone'

/** What happened to a run, in a few words. */
export function runResult(r: Pick<ScheduleRun, 'status' | 'outcome'>) {
  if (r.outcome === 'schedule_expired') return 'Too late to start'
  if (r.outcome === 'schedule_gone') return 'Production no longer has it'
  if (r.status === 0) return 'No answer'
  return String(r.status)
}

/** The colour of a run: the status lamps. */
export function runTone(r: Pick<ScheduleRun, 'status'>): 'success' | 'warning' | 'error' {
  if (r.status === 0 || r.status >= 500) return 'error'
  if (r.status >= 400) return 'warning'
  return 'success'
}

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** How far back a schedule's last runs are looked for: a monthly one's included. */
export const LAST_RUNS_DAYS = 35
/** How many of each schedule's runs its row shows, oldest first. */
export const LAST_RUNS = 12
/** A schedule's own page covers this long, in buckets of `DETAIL_BUCKET_MS`. */
export const DETAIL_DAYS = 7
export const DETAIL_BUCKET_MS = 6 * HOUR
/** The runs a page of a schedule's list has. */
export const RUNS_PAGE = 50

/** The window a schedule's page covers: whole buckets, the last one still filling. */
export function detailWindow(now: number) {
  const to = Math.ceil(now / DETAIL_BUCKET_MS) * DETAIL_BUCKET_MS
  return { from: to - DETAIL_DAYS * DAY, to, bucketMs: DETAIL_BUCKET_MS }
}

/** Every bucket of a window, the empty ones too. */
export function fillBuckets(w: { from: number; to: number; bucketMs: number }, rows: { t: number; ok: number; client: number; server: number }[]) {
  const byT = new Map(rows.map((b) => [b.t, b]))
  return Array.from({ length: Math.ceil((w.to - w.from) / w.bucketMs) }, (_, i) => {
    const t = w.from + i * w.bucketMs
    const b = byT.get(t)
    return { t, ok: b?.ok ?? 0, client: b?.client ?? 0, server: b?.server ?? 0 }
  })
}

/** Which of a schedule's runs to list: scheduled ones, Run now's, or both; succeeded, failed, or both. */
export type RunKind = 'all' | 'scheduled' | 'manual'
export type RunResult = 'all' | 'succeeded' | 'failed'

/** A page of a schedule's runs: in (`from`, `to`], older than `before` for the pages after the first. */
export type RunsQuery = { project: string; key: string; kind: RunKind; result: RunResult; from: number; to: number; before?: number }

/** The example the empty page offers, as a project's config would have it. */
export const CRONS_EXAMPLE = '{\n  "crons": [\n    { "path": "/api/cron", "schedule": "0 5 * * *" }\n  ]\n}'
