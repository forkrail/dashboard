import assert from 'node:assert/strict'
import { test } from 'node:test'

import { type EventRow, KEPT_MS, marksOf, nameOf, runListOf, runOf, workflowSql } from '../src/server/workflow-read.ts'

/** The tables a read names, in the order it names them first. */
const tablesNamed = (sql: string) => [...new Set([...sql.matchAll(/\bforkrail\.(\w+)/g)].map((m) => m[1]))]

const T = 1_798_000_000_000
const WF = 'workflow//./src/flows/signup//signup'

test('the run reads read only the run events, every one narrowed to the project', () => {
  for (const [name, sql] of Object.entries(workflowSql)) {
    assert.deepEqual(tablesNamed(sql), ['workflow_events'], name)
    assert.match(sql, /project = \{project:String\}/, name)
  }
  assert.match(workflowSql.run, /run = \{run:String\}/)
})

test('a workflow or step id reads as its function and its file', () => {
  assert.deepEqual(nameOf(WF), { name: 'signup', file: 'src/flows/signup' })
  assert.deepEqual(nameOf('step//./src/flows/signup//sendWelcome'), { name: 'sendWelcome', file: 'src/flows/signup' })
  assert.deepEqual(nameOf('plain'), { name: 'plain', file: '' })
})

const row = (slot: number, event: string, more: Partial<EventRow> = {}): EventRow => ({
  at: T + slot * 1000,
  slot,
  event,
  step: '',
  correlation: '',
  status: 'running',
  workflow: WF,
  deployment: '8a146169',
  environment: 'production',
  until: 0,
  bytes: 100,
  ...more,
})

const finished = [
  row(1, 'run_created', { status: 'pending' }),
  row(2, 'run_started'),
  row(3, 'step_started', { step: 'step//./src/flows/signup//createUser', correlation: 'step_1' }),
  row(4, 'step_retrying', { correlation: 'step_1' }),
  row(5, 'step_started', { correlation: 'step_1' }),
  row(6, 'step_completed', { correlation: 'step_1' }),
  row(7, 'wait_created', { correlation: 'wait_1', until: T + 86_400_000 }),
  row(8, 'wait_completed', { correlation: 'wait_1' }),
  row(9, 'step_started', { step: 'step//./src/flows/signup//sendWelcome', correlation: 'step_2' }),
  row(10, 'step_completed', { correlation: 'step_2' }),
  row(11, 'run_completed', { status: 'completed' }),
]

test('a run page is its steps, sleeps and hooks in order, with their tries', () => {
  // Rows can come in any order; slots put them back.
  const run = runOf('wrun_1', [...finished].reverse())!
  assert.equal(run.status, 'completed')
  assert.equal(run.workflow, 'signup')
  assert.equal(run.file, 'src/flows/signup')
  assert.equal(run.endedAt, T + 11_000)
  assert.equal(run.keptUntil, T + 11_000 + KEPT_MS)
  assert.equal(run.events, 11)
  assert.equal(run.bytes, 1100)
  assert.deepEqual(
    run.steps.map((s) => [s.kind, s.name, s.status]),
    [
      ['step', 'createUser', 'done'],
      ['sleep', '', 'done'],
      ['step', 'sendWelcome', 'done'],
    ],
  )
  assert.deepEqual(run.steps[0]!.attempts, [
    { at: T + 3000, ms: 1000, error: 'Failed, tried again' },
    { at: T + 5000, ms: 1000 },
  ])
  assert.equal(run.steps[1]!.until, T + 86_400_000)
  assert.equal(run.error, undefined)
  assert.equal(runOf('wrun_1', finished)!.keptUntil, T + 11_000 + KEPT_MS)
  assert.equal(runOf('wrun_none', []), null)
})

test('a run asleep is waiting, with when it wakes; one that failed says where', () => {
  const asleep = runOf('wrun_2', finished.slice(0, 7))!
  assert.equal(asleep.status, 'waiting')
  assert.equal(asleep.wakeAt, T + 86_400_000)
  assert.equal(asleep.at, 'sleep')
  assert.equal(asleep.keptUntil, null)
  assert.equal(asleep.keepDays, 7)

  const failed = runOf('wrun_3', [...finished.slice(0, 2), row(3, 'step_started', { step: 'step//./a//charge', correlation: 'step_1' }), row(4, 'step_failed', { correlation: 'step_1' }), row(5, 'run_failed', { status: 'failed' })])!
  assert.equal(failed.status, 'failed')
  assert.deepEqual(failed.error, { name: '', message: '', step: 'charge' })
  assert.deepEqual(failed.marks, [{ kind: 'step', status: 'failed' }])

  // A run cancelled while asleep: the sleep didn't end, it was cut short.
  const cancelled = runOf('wrun_4', [...finished.slice(0, 7), row(8, 'run_cancelled', { status: 'cancelled' })])!
  assert.equal(cancelled.status, 'cancelled')
  assert.deepEqual(cancelled.marks.at(-1), { kind: 'sleep', status: 'cancelled' })
})

test('the list counts every run and shows the newest with their strips', () => {
  const list = runListOf(
    [
      { run: 'wrun_2', workflow: WF, status: 'waiting', step: 'step//./src/flows/signup//createUser', until: T + 86_400_000, started: T, last: T + 7000, deployment: '8a146169', environment: 'preview', events: [[7, 'wait_created', 'wait_1'], [3, 'step_started', 'step_1'], [6, 'step_completed', 'step_1']] },
      { run: 'wrun_1', workflow: WF, status: 'completed', step: 'step//./src/flows/signup//sendWelcome', until: 0, started: T - 5000, last: T + 6000, deployment: '8a146169', environment: 'production', events: [[1, 'run_created', '']] },
    ],
    [
      { s: 'waiting', n: 1 },
      { s: 'completed', n: 41 },
    ],
    [{ workflow: WF }, { workflow: 'workflow//./src/flows/digest//digest' }],
  )
  assert.deepEqual(list.counts, { running: 0, waiting: 1, completed: 41, failed: 0, cancelled: 0 })
  assert.deepEqual(list.workflows, ['digest', 'signup'])
  const [waiting, done] = list.runs
  assert.equal(waiting!.status, 'waiting')
  assert.equal(waiting!.wakeAt, T + 86_400_000)
  assert.equal(waiting!.endedAt, null)
  assert.deepEqual(waiting!.deployment, { id: '8a146169', target: 'preview' })
  assert.deepEqual(waiting!.marks, [
    { kind: 'step', status: 'done' },
    { kind: 'sleep', status: 'waiting' },
  ])
  assert.equal(done!.endedAt, T + 6000)
  assert.equal(done!.at, null)
})

test('a run that ended leaves no mark going', () => {
  assert.deepEqual(marksOf([[3, 'step_started', 'step_1']], 'cancelled'), [{ kind: 'step', status: 'cancelled' }])
  assert.deepEqual(marksOf([[3, 'hook_created', 'hook_1'], [4, 'hook_received', 'hook_1']], 'completed'), [{ kind: 'hook', status: 'done' }])
})
