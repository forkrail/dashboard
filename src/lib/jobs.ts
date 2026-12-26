/*
 * A project's background work. Workflows are runs of `'use workflow'`
 * functions (the `workflow` package), each a list of steps, sleeps and hooks.
 * Queues are the topics its deployments send to with `@vercel/queue`, each
 * with the consumers its `vercel.json` sets, and the messages that gave up
 * after their last try.
 */

export type RunStatus = 'running' | 'waiting' | 'completed' | 'failed' | 'cancelled'
export const RUN_STATUSES: readonly RunStatus[] = ['running', 'waiting', 'completed', 'failed', 'cancelled']

export type StepStatus = 'done' | 'failed' | 'running' | 'retrying' | 'waiting' | 'cancelled'
/** A step runs code; a sleep waits for a time; a hook waits for something to call it back. */
export type StepKind = 'step' | 'sleep' | 'hook'

/** One mark per step on a run's strip, in order. */
export type StepMark = { kind: StepKind; status: StepStatus }

export type Deploy = { id: string; target: 'production' | 'preview'; branch?: string }

export type RunSummary = {
  id: string
  /** The workflow function's name. */
  workflow: string
  status: RunStatus
  startedAt: number
  endedAt: number | null
  /** The step it's on now or stopped at; `sleep` while it sleeps, `hook <name>` while it waits for one. */
  at: string | null
  /** When a sleeping run wakes. */
  wakeAt: number | null
  marks: StepMark[]
  deployment: Deploy
}

export type Attempt = { at: number; ms: number; error?: string }

export type Step = {
  id: string
  name: string
  kind: StepKind
  status: StepStatus
  startedAt: number
  endedAt: number | null
  /** Tries so far, and the most it gets (`maxRetries` + 1). */
  attempts: Attempt[]
  /** Tries it may have, at most; 0 when not known. */
  maxAttempts: number
  /** A sleep's end, a hook's deadline if any. */
  until?: number
  /** A hook's token, as `createHook` or `createWebhook` made it. */
  token?: string
  input?: string
  output?: string
  error?: { name: string; message: string; stack?: string }
}

export type RunDetail = RunSummary & {
  file: string
  /** Where `start()` was called: a route, another run, the dashboard. */
  startedBy: string
  input: string
  output?: string
  error?: { name: string; message: string; step?: string }
  steps: Step[]
  events: number
  bytes: number
  /** When its data goes, once it's over: 7 days after the end. */
  keptUntil: number | null
  /** Days its data is kept after the end, while it runs (7 if not said). */
  keepDays?: number
}

export type RunList = {
  counts: Record<RunStatus, number>
  workflows: string[]
  runs: RunSummary[]
}

export type Consumer = {
  /** The consumer group: the route it's set on, as `vercel.json` names it. */
  group: string
  route: string
  file: string
  retryAfterSeconds: number
  maxDeliveries: number | null
  maxConcurrency: number | null
  initialDelaySeconds: number
  waiting: number
  inFlight: number
  avgMs: number | null
  /** The last error a delivery got, and when. */
  lastError: { at: number; message: string } | null
}

export type Topic = {
  name: string
  consumers: Consumer[]
  /** The last 24 hours, a value an hour, oldest first. */
  hourly: number[]
  sent: number
  delivered: number
  retried: number
  waiting: number
  gaveUp: number
}

/** The workflow a topic of the Workflow SDK's carries the steps of (`__wkf_workflow_workflow----src-flows--signup` → `signup`), or null for a topic of the app's own. */
export function workflowOf(topic: string): string | null {
  const rest = /^__(?:[a-z0-9]+_)?wkf_workflow_(.+)$/.exec(topic)?.[1]
  return rest ? rest.split('--').at(-1) || rest : null
}

/** The topic Cancel run and Run again ask a workflow's app on (crates/cli/src/workflows.rs). */
export const ASKS = 'forkrail-dashboard'

export type GaveUp = {
  /** What sending it again names: where it's kept. */
  ref: string
  id: string
  group: string
  attempts: number
  error: string
  at: number
  expiresAt: number
  bytes: number
  preview: string
}

export type TopicDetail = Topic & { gaveUpList: GaveUp[]; deployment: Deploy }

export type JobsOp =
  | { op: 'runs'; project: string }
  | { op: 'run'; project: string; id: string }
  | { op: 'cancel'; project: string; id: string }
  | { op: 'rerun'; project: string; id: string }
  | { op: 'topics'; project: string }
  | { op: 'topic'; project: string; topic: string }
  | { op: 'resend'; project: string; topic: string; refs: string[] }

/** What control's `queues` action takes (crates/cli/src/queues.rs `QueuesOp`). */
export type QueuesOp = { op: 'gave_up'; project: string; topic: string } | { op: 'resend'; project: string; topic: string; refs: string[] }
/** What control's `workflows` action takes (crates/cli/src/workflows.rs `WorkflowsOp`). */
export type WorkflowsOp = { op: 'cancel' | 'rerun'; project: string; run: string; deployment: string }

export const JOBS_LOOKS: readonly string[] = ['runs', 'run', 'topics', 'topic']

const OPS = ['runs', 'run', 'cancel', 'rerun', 'topics', 'topic', 'resend'] as const
const PROJECT = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const RUN_ID = /^wrun_[0-9A-Z]{26}$/
/** A message given up on, as it's kept (crates/cli/src/queues.rs `valid_ref`). */
const GAVE_UP_REF = /^\d{13}-msg_[0-9A-Z]{26}-[0-9a-f]{16}$/
/** A topic name as `@vercel/queue` takes it. */
export const TOPIC = /^[A-Za-z0-9_-]{1,255}$/

function text(o: Record<string, unknown>, key: string, re: RegExp, what: string): string {
  const v = o[key]
  if (typeof v !== 'string' || !re.test(v)) throw new Error(`Not a ${what}`)
  return v
}

export function checkJobsOp(d: unknown): JobsOp {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
  const op = OPS.find((x) => x === o.op)
  if (!op) throw new Error(`op: one of ${OPS.join(', ')}`)
  const project = text(o, 'project', PROJECT, 'project name')
  switch (op) {
    case 'runs':
    case 'topics':
      return { op, project }
    case 'run':
    case 'cancel':
    case 'rerun':
      return { op, project, id: text(o, 'id', RUN_ID, 'run id') }
    case 'topic':
      return { op, project, topic: text(o, 'topic', TOPIC, 'topic') }
    case 'resend': {
      const refs = Array.isArray(o.refs) ? o.refs : []
      if (!refs.length || refs.length > 1000 || refs.some((x) => typeof x !== 'string' || !GAVE_UP_REF.test(x))) throw new Error('refs: 1 to 1,000 messages given up on')
      return { op, project, topic: text(o, 'topic', TOPIC, 'topic'), refs: refs as string[] }
    }
  }
}

/* ── words ───────────────────────────────────────────────────── */

export const RUN_WORDS: Record<RunStatus, string> = {
  running: 'Running',
  waiting: 'Waiting',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
}

export type Tone = 'signal' | 'success' | 'warning' | 'error' | 'plain'

export const RUN_TONE: Record<RunStatus, Tone> = {
  running: 'signal',
  waiting: 'plain',
  completed: 'success',
  failed: 'error',
  cancelled: 'plain',
}

export const STEP_TONE: Record<StepStatus, Tone> = {
  done: 'success',
  failed: 'error',
  running: 'signal',
  retrying: 'warning',
  waiting: 'plain',
  cancelled: 'plain',
}

export const STEP_WORDS: Record<StepStatus, string> = {
  done: 'Done',
  failed: 'Failed',
  running: 'Running',
  retrying: 'Retrying',
  waiting: 'Waiting',
  cancelled: 'Cancelled',
}

/** How a consumer retries, in a few words. */
export function retryWords(c: Consumer) {
  const parts = [`retry after ${seconds(c.retryAfterSeconds)}`]
  if (c.maxDeliveries) parts.push(`${c.maxDeliveries} tries`)
  if (c.maxConcurrency) parts.push(`${c.maxConcurrency} at once`)
  if (c.initialDelaySeconds) parts.push(`starts after ${seconds(c.initialDelaySeconds)}`)
  return parts.join(' · ')
}

export function seconds(s: number) {
  if (s < 60) return `${s} s`
  if (s < 3600) return `${Math.round(s / 60)} min`
  return `${Math.round(s / 3600)} h`
}

export const QUEUE_EXAMPLE = `// app/api/orders/route.ts
import { send } from '@vercel/queue'

await send('orders', { id: order.id })

// vercel.json
{
  "functions": {
    "app/api/queues/orders/route.ts": {
      "experimentalTriggers": [
        { "type": "queue/v2beta", "topic": "orders" }
      ]
    }
  }
}`

export const WORKFLOW_EXAMPLE = `import { sleep } from 'workflow'

export async function welcome(email: string) {
  'use workflow'
  await sendEmail(email, 'welcome')
  await sleep('3 days')
  await sendEmail(email, 'tips')
}

async function sendEmail(to: string, kind: string) {
  'use step'
  // ...
}`
