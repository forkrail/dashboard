/*
 * A project's queue topics from what the routers recorded: their consumers from
 * production's routing-table entry (from `vercel.json`), what was sent and what
 * happened to each copy from `forkrail.queue_events`, and the deliveries
 * themselves from `forkrail.requests` (entry `queue`). Messages given up on are
 * read through the control function, which keeps them (crates/cli/src/queues.rs).
 *
 * Whoever asks has had their role checked first: the dashboard's `jobsOp`
 * (src/lib/jobs-api.ts) and the CLI's `POST jobs` (api-v1.ts) both answer with
 * `answer` here, as `forkrail --aws queues …` does from crates/cli/src/jobs.rs:
 * a read or a shape changed here changes there too.
 *
 * Waiting is counted, not looked up: each copy a send made, less the copies
 * that finished (done, gave up, expired) in the 7 days a message can live. Gave
 * up counts the copies not delivered since: sent again and done, one is off it.
 * Running is the deliveries' time over the last 5 minutes, as an average.
 *
 * Workflow runs are read from `forkrail.workflow_events` (`workflow-read.ts`).
 */

import { cached } from './aws.ts'
import { query } from './clickhouse.ts'
import type { AskedVia } from './control.ts'
import { consumersOf, getProject } from './state.ts'
import type { GaveUp, JobsOp, RunDetail, RunList, Topic, TopicDetail } from '../lib/jobs.ts'
import { HOUR, NOTHING, type Counts, type Deliveries, type GaveUpCounts, type Hourly, type PerConsumer, type Read, queueSql, topicsOf } from './queue-read.ts'
import { type CountRow, type EventRow, type ListedRow, runListOf, runOf, workflowSql } from './workflow-read.ts'

/** Whether the routers record queues here yet: the table and the requests' columns. */
const recorded = cached(60_000, async () => {
  const rows = await query<{ n: number }>(
    `SELECT count() AS n FROM system.columns AS c
     WHERE c.database = currentDatabase() AND ((c.table = 'queue_events' AND c.name = 'event') OR (c.table = 'requests' AND c.name IN ('queue_topic', 'queue_consumer', 'queue_delivery')))`,
  )
  return rows[0]?.n === 4
})

async function read(project: string, only: string | null, now: number): Promise<Read> {
  const params = { project, topic: only ?? '', now, hour: Math.floor(now / HOUR) * HOUR - 23 * HOUR }
  const sql = queueSql(only != null)
  const [counts, consumers, gaveUp, deliveries, hourly] = await Promise.all([
    query<Counts>(sql.counts, params),
    query<PerConsumer>(sql.consumers, params),
    query<GaveUpCounts>(sql.gaveUp, params),
    query<Deliveries>(sql.deliveries, params),
    query<Hourly>(sql.hourly, params),
  ])
  return { counts, consumers, gaveUp, deliveries, hourly }
}

/** A project's topics: production's, and any that had messages in the last 7 days. */
export async function liveTopics(project: string): Promise<{ topics: Topic[] }> {
  const p = await getProject(project)
  if (!p) throw new Error('Not found')
  const defs = p.production ? await consumersOf(p.production) : []
  if (!(await recorded())) return { topics: topicsOf(defs, NOTHING, Date.now(), null) }
  const now = Date.now()
  return { topics: topicsOf(defs, await read(project, null, now), now, null) }
}

/** What a topic's gave-up list looks like through control (crates/cli/src/queues.rs `Listed`). */
type Listed = GaveUp & { why: string }

/** One topic, with its messages given up on: from control, which reads them where they're kept. */
export async function liveTopic(project: string, topic: string, actor: string, role: string, via: AskedVia = 'dashboard'): Promise<TopicDetail> {
  const p = await getProject(project)
  if (!p) throw new Error('Not found')
  const defs = p.production ? await consumersOf(p.production) : []
  const now = Date.now()
  const on = (await recorded()) ? await read(project, topic, now) : NOTHING
  const [t] = topicsOf(defs, on, now, topic)
  if (!t!.consumers.length && !t!.sent && !t!.gaveUp) throw new Error('Not found')
  const { control } = await import('./control.ts')
  const listed = await control<{ messages: Listed[]; more: boolean }>({ action: 'queues', op: 'gave_up', project, topic }, actor, via, role)
  const gaveUpList = listed.ok ? listed.result.messages : []
  return { ...t!, gaveUpList, deployment: { id: p.production ?? '', target: 'production' } }
}

/** Messages given up on back on the line, each to the consumer that gave up on it. */
export async function liveResend(project: string, topic: string, refs: string[], actor: string, role: string, via: AskedVia = 'dashboard'): Promise<{ sent: number; gone: string[] }> {
  const { control } = await import('./control.ts')
  const r = await control<{ sent: number; gone: string[] }>({ action: 'queues', op: 'resend', project, topic, refs }, actor, via, role)
  if (!r.ok) throw new Error(r.error)
  return r.result
}

/** Whether the routers record workflow runs here yet. */
const runsRecorded = cached(60_000, async () => {
  const rows = await query<{ n: number }>(
    `SELECT count() AS n FROM system.columns AS c WHERE c.database = currentDatabase() AND c.table = 'workflow_events' AND c.name IN ('slot', 'until')`,
  )
  return rows[0]?.n === 2
})

/** A project's workflow runs of the last 30 days, newest first. */
export async function liveRuns(project: string): Promise<RunList> {
  if (!(await getProject(project))) throw new Error('Not found')
  if (!(await runsRecorded())) return runListOf([], [], [])
  const params = { project, now: Date.now() }
  const [rows, counts, workflows] = await Promise.all([
    query<ListedRow>(workflowSql.runs, params),
    query<CountRow>(workflowSql.counts, params),
    query<{ workflow: string }>(workflowSql.workflows, params),
  ])
  return runListOf(rows, counts, workflows)
}

/** One run, from its events. */
export async function liveRun(project: string, id: string): Promise<RunDetail> {
  if (!(await getProject(project))) throw new Error('Not found')
  if (!(await runsRecorded())) throw new Error('Not found')
  const rows = await query<EventRow>(workflowSql.run, { project, run: id, now: Date.now() })
  const run = runOf(id, rows)
  if (!run) throw new Error('Not found')
  return run
}

/**
 * Cancel a run, or start it again: control puts the ask on the line to the deployment the run
 * ran on (crates/cli/src/workflows.rs), whose backend answers it. The run's deployment is the
 * one its events were last written from.
 */
export async function liveAsk(op: 'cancel' | 'rerun', project: string, id: string, actor: string, role: string, via: AskedVia = 'dashboard'): Promise<{ asked: boolean }> {
  if (!(await getProject(project))) throw new Error('Not found')
  if (!(await runsRecorded())) throw new Error('Not found')
  const rows = await query<EventRow>(workflowSql.run, { project, run: id, now: Date.now() })
  const last = [...rows].sort((a, b) => b.slot - a.slot)[0]
  if (!last?.deployment) throw new Error('Not found')
  const { control } = await import('./control.ts')
  const r = await control<{ asked: boolean }>({ action: 'workflows', op, project, run: id, deployment: last.deployment }, actor, via, role)
  if (!r.ok) throw new Error(r.error)
  return r.result
}

/** One op, for someone whose role allows it (`JOBS_LOOKS` are anyone's, the rest a member's), from the dashboard or a terminal. */
export async function answer(op: JobsOp, actor: string, role: string, via: AskedVia = 'dashboard'): Promise<unknown> {
  switch (op.op) {
    case 'runs':
      return liveRuns(op.project)
    case 'run':
      return liveRun(op.project, op.id)
    case 'cancel':
    case 'rerun':
      return liveAsk(op.op, op.project, op.id, actor, role, via)
    case 'topics':
      return liveTopics(op.project)
    case 'topic':
      return liveTopic(op.project, op.topic, actor, role, via)
    case 'resend':
      return liveResend(op.project, op.topic, op.refs, actor, role, via)
  }
}
