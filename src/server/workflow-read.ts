/*
 * What `live.ts` reads for a project's workflow runs, and how it makes runs of
 * the rows: no I/O here, so the tests run it (test/workflows.test.ts).
 *
 * The rows are `forkrail.workflow_events` (forkrail `deploy/aws/clickhouse/
 * schema.sql`): one per event of a run, as the app's workflow backend reported
 * each write to the router, with the event's place in the run (`slot`). What a
 * run was given and returned stays in the run's own storage, so it isn't here.
 */

import type { Attempt, Deploy, RunDetail, RunList, RunStatus, RunSummary, Step, StepKind, StepMark, StepStatus } from '../lib/jobs.ts'

/** How far back runs are listed: as long as the rows are kept. */
export const RUN_DAYS = 30
/** Runs a list shows, newest first. */
export const LIST_MAX = 200
/** Events a run page reads, at most: the SDK stops a run at 25,000. */
const EVENTS_MAX = 25_000
/** Events a listed run's strip is made of, at most. */
const MARK_EVENTS = 300
/** How long a finished run's data is kept (the router's workflow.rs `KEPT_S`). */
export const KEPT_MS = 7 * 86_400_000

const ENDED = "('completed', 'failed', 'cancelled')"
const WAITS = "('wait_created', 'hook_created')"
const since = `time > fromUnixTimestamp64Milli({now:Int64}, 'UTC') - INTERVAL ${RUN_DAYS} DAY`
/** A run's status as the dashboard says it, from its last status and event. */
const STATUS = `multiIf(argMax(status, slot) IN ${ENDED}, argMax(status, slot), argMax(event, slot) IN ${WAITS}, 'waiting', 'running')`

export type ListedRow = {
  run: string
  workflow: string
  status: string
  step: string
  until: number
  started: number
  last: number
  deployment: string
  environment: string
  /** `[slot, event, correlation]`, in no order. */
  events: [number, string, string][]
}
export type CountRow = { s: string; n: number }
export type EventRow = { at: number; slot: number; event: string; step: string; correlation: string; status: string; workflow: string; deployment: string; environment: string; until: number; bytes: number }

/** The reads: a project's runs, their counts by status and their workflows; one run's events. */
export const workflowSql = {
  runs: `SELECT run, argMax(workflow, slot) AS workflow, ${STATUS} AS status, argMaxIf(step, slot, step != '') AS step,
            argMaxIf(until, slot, event = 'wait_created') AS until,
            toUnixTimestamp64Milli(min(time)) AS started, toUnixTimestamp64Milli(max(time)) AS last,
            argMax(deployment, slot) AS deployment, argMax(environment, slot) AS environment,
            groupArray(${MARK_EVENTS})((slot, event, correlation)) AS events
     FROM forkrail.workflow_events WHERE project = {project:String} AND ${since}
     GROUP BY run ORDER BY started DESC LIMIT ${LIST_MAX}`,
  counts: `SELECT s, count() AS n FROM (SELECT run, ${STATUS} AS s FROM forkrail.workflow_events WHERE project = {project:String} AND ${since} GROUP BY run) GROUP BY s`,
  workflows: `SELECT DISTINCT workflow FROM forkrail.workflow_events WHERE project = {project:String} AND ${since} AND workflow != '' ORDER BY workflow LIMIT 200`,
  run: `SELECT toUnixTimestamp64Milli(time) AS at, slot, event, step, correlation, status, workflow, deployment, environment, until, bytes
     FROM forkrail.workflow_events WHERE project = {project:String} AND run = {run:String} AND ${since}
     ORDER BY slot, time LIMIT ${EVENTS_MAX}`,
}

/** `workflow//./src/flows/signup//signup` → its function's name and its file. */
export function nameOf(id: string): { name: string; file: string } {
  const parts = id.split('//')
  if (parts.length >= 3) return { name: parts[parts.length - 1] || id, file: parts.slice(1, -1).join('//').replace(/^\.\//, '') }
  return { name: id, file: '' }
}

const kindOf = (event: string): StepKind | null => (event.startsWith('step_') ? 'step' : event.startsWith('wait_') ? 'sleep' : event.startsWith('hook_') ? 'hook' : null)

/** Where a step, sleep or hook is, after its events so far (newest last). */
function stateOf(kind: StepKind, events: string[], runEnded: RunStatus | null): StepStatus {
  const last = events[events.length - 1]
  let status: StepStatus
  if (kind === 'sleep') status = events.includes('wait_completed') ? 'done' : 'waiting'
  else if (kind === 'hook') status = events.includes('hook_disposed') || events.includes('hook_received') ? 'done' : 'waiting'
  else if (last === 'step_completed') status = 'done'
  else if (last === 'step_failed') status = 'failed'
  else if (last === 'step_retrying') status = 'retrying'
  else if (last === 'step_started') status = 'running'
  else status = 'waiting'
  // A run that ended leaves nothing going.
  if (runEnded && status !== 'done' && status !== 'failed') return 'cancelled'
  return status
}

const statusOf = (s: string): RunStatus => (s === 'completed' || s === 'failed' || s === 'cancelled' || s === 'waiting' ? s : 'running')
const ended = (s: RunStatus) => s === 'completed' || s === 'failed' || s === 'cancelled'
const deployOf = (id: string, environment: string): Deploy => ({ id, target: environment === 'preview' ? 'preview' : 'production' })

/** A run's strip: one mark per step, sleep and hook, in the order it reached them. */
export function marksOf(events: [number, string, string][], status: RunStatus): StepMark[] {
  const by = new Map<string, { kind: StepKind; first: number; events: [number, string][] }>()
  for (const [slot, event, corr] of events) {
    const kind = kindOf(event)
    if (!kind || !corr) continue
    const at = by.get(corr) ?? { kind, first: slot, events: [] }
    at.first = Math.min(at.first, slot)
    at.events.push([slot, event])
    by.set(corr, at)
  }
  return [...by.values()]
    .sort((a, b) => a.first - b.first)
    .map((m) => ({ kind: m.kind, status: stateOf(m.kind, m.events.sort((a, b) => a[0] - b[0]).map(([, e]) => e), ended(status) ? status : null) }))
}

/** What the run is on now or stopped at. */
function atOf(status: RunStatus, step: string, marks: StepMark[]): string | null {
  if (status === 'waiting') {
    const last = marks[marks.length - 1]
    if (last?.kind === 'sleep') return 'sleep'
    if (last?.kind === 'hook') return 'hook'
  }
  if (status === 'completed') return null
  return step ? nameOf(step).name : null
}

/** The list: runs newest first, the counts of all runs in the window, the workflows seen. */
export function runListOf(rows: ListedRow[], counts: CountRow[], workflows: { workflow: string }[]): RunList {
  const by: Record<RunStatus, number> = { running: 0, waiting: 0, completed: 0, failed: 0, cancelled: 0 }
  for (const c of counts) by[statusOf(c.s)] += Number(c.n)
  return {
    counts: by,
    workflows: [...new Set(workflows.map((w) => nameOf(w.workflow).name))].sort(),
    runs: rows.map((r) => summaryOf(r)),
  }
}

function summaryOf(r: ListedRow): RunSummary {
  const status = statusOf(r.status)
  const marks = marksOf(r.events, status)
  const done = ended(status)
  return {
    id: r.run,
    workflow: nameOf(r.workflow).name,
    status,
    startedAt: Number(r.started),
    endedAt: done ? Number(r.last) : null,
    at: atOf(status, r.step, marks),
    wakeAt: status === 'waiting' && marks[marks.length - 1]?.kind === 'sleep' && Number(r.until) > 0 ? Number(r.until) : null,
    marks,
    deployment: deployOf(r.deployment, r.environment),
  }
}

/** One run from its events, oldest first; null when it has none. */
export function runOf(id: string, rows: EventRow[]): RunDetail | null {
  if (!rows.length) return null
  const events = [...rows].sort((a, b) => a.slot - b.slot || a.at - b.at)
  const lastRow = events[events.length - 1]!
  const runStatus = lastRow.status
  const lastEvent = lastRow.event
  const status: RunStatus = ['completed', 'failed', 'cancelled'].includes(runStatus) ? statusOf(runStatus) : lastEvent === 'wait_created' || lastEvent === 'hook_created' ? 'waiting' : 'running'
  const done = ended(status)
  const startedAt = Number(events[0]!.at)
  const endedAt = done ? Number(lastRow.at) : null
  const workflowId = events.find((e) => e.workflow)?.workflow ?? ''
  const { name, file } = nameOf(workflowId)

  // Each step, sleep and hook, in the order the run reached them.
  const order: string[] = []
  const of = new Map<string, EventRow[]>()
  for (const e of events) {
    const kind = kindOf(e.event)
    if (!kind || !e.correlation) continue
    if (!of.has(e.correlation)) (order.push(e.correlation), of.set(e.correlation, []))
    of.get(e.correlation)!.push(e)
  }
  const steps: Step[] = order.map((corr) => {
    const list = of.get(corr)!
    const kind = kindOf(list[0]!.event)!
    const named = list.find((e) => e.step)?.step ?? ''
    const state = stateOf(kind, list.map((e) => e.event), done ? status : null)
    const attempts: Attempt[] = []
    let open: number | null = null
    for (const e of list) {
      if (e.event === 'step_started') open = Number(e.at)
      if ((e.event === 'step_completed' || e.event === 'step_failed' || e.event === 'step_retrying') && open != null) {
        attempts.push({ at: open, ms: Number(e.at) - open, ...(e.event !== 'step_completed' && { error: e.event === 'step_failed' ? 'Failed' : 'Failed, tried again' }) })
        open = null
      }
    }
    if (open != null) attempts.push({ at: open, ms: 0 })
    const closing = [...list].reverse().find((e) => ['step_completed', 'step_failed', 'wait_completed', 'hook_received', 'hook_disposed'].includes(e.event))
    const until = kind === 'sleep' ? list.find((e) => e.event === 'wait_created' && Number(e.until) > 0)?.until : undefined
    return {
      id: corr,
      name: kind === 'step' ? nameOf(named).name || 'step' : '',
      kind,
      status: state,
      startedAt: Number(list[0]!.at),
      endedAt: state === 'done' || state === 'failed' ? Number((closing ?? list[list.length - 1]!).at) : state === 'cancelled' ? endedAt : null,
      attempts,
      // A step's own limit is in its code, not in its events.
      maxAttempts: 0,
      ...(until != null && { until: Number(until) }),
    }
  })
  const marks = steps.map((s) => ({ kind: s.kind, status: s.status }))
  const failedAt = status === 'failed' ? [...steps].reverse().find((s) => s.status === 'failed') : undefined
  const keep = KEPT_MS
  const lastStep = [...steps].reverse().find((s) => s.kind === 'step')
  return {
    id,
    workflow: name,
    status,
    startedAt,
    endedAt,
    at: atOf(status, lastStep?.name ?? '', marks),
    wakeAt: status === 'waiting' && steps[steps.length - 1]?.kind === 'sleep' ? (steps[steps.length - 1]!.until ?? null) : null,
    marks,
    deployment: deployOf(lastRow.deployment, lastRow.environment),
    file,
    startedBy: '',
    input: '',
    // Why it failed is in the run's own storage and its logs: here, only where.
    ...(status === 'failed' && { error: { name: '', message: '', ...(failedAt && { step: failedAt.name }) } }),
    steps,
    events: events.length,
    bytes: events.reduce((n, e) => n + Number(e.bytes), 0),
    keptUntil: endedAt != null ? endedAt + keep : null,
    keepDays: keep / 86_400_000,
  }
}
