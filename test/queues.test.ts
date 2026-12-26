import assert from 'node:assert/strict'
import { test } from 'node:test'

import { checkJobsOp, workflowOf } from '../src/lib/jobs.ts'
import { HOUR, NOTHING, queueSql, topicsOf } from '../src/server/queue-read.ts'

/** The tables a read names, in the order it names them first. */
const tablesNamed = (sql: string) => [...new Set([...sql.matchAll(/\bforkrail\.(\w+)/g)].map((m) => m[1]))]

const NOW = 1_798_000_000_000

test('the queue reads read only the two tables, every one narrowed to the project', () => {
  for (const one of [false, true]) {
    for (const [name, sql] of Object.entries(queueSql(one))) {
      assert.deepEqual(tablesNamed(sql), [name === 'deliveries' ? 'requests' : 'queue_events'], name)
      assert.match(sql, /project = \{project:String\}/, name)
      if (one) assert.match(sql, /topic = \{topic:String\}/, name)
    }
  }
})

const defs = [
  { path: '/api/orders', group: 'api_Sorders', topic: 'orders', retry_after_s: 5, max_deliveries: 3 },
  { path: '/api/audit', group: 'api_Saudit', topic: 'orders-*', max_concurrency: 2 },
]

test('a topic is made of its consumers, what was sent and what was delivered', () => {
  const topics = topicsOf(
    defs,
    {
      counts: [{ topic: 'orders', sent: 5 }],
      consumers: [
        { topic: 'orders', consumer: 'api_Sorders', copies: 5, finished: 3 },
        { topic: 'orders-eu', consumer: 'api_Saudit', copies: 2, finished: 2 },
      ],
      gaveUp: [{ topic: 'orders', consumer: 'api_Sorders', gave_up: 1, again: 0 }],
      deliveries: [{ topic: 'orders', consumer: 'api_Sorders', delivered: 4, retried: 1, avg_ms: 120.4, busy_ms: 600_000, error_at: NOW - 1000, error_status: 500, error_outcome: 'ok' }],
      hourly: [
        { topic: 'orders', h: Math.floor(NOW / HOUR) * HOUR, n: 4 },
        { topic: 'orders', h: Math.floor(NOW / HOUR) * HOUR - 23 * HOUR, n: 1 },
      ],
    },
    NOW,
    null,
  )
  assert.deepEqual(
    topics.map((t) => t.name),
    ['orders', 'orders-eu'],
  )
  const [orders, eu] = topics
  assert.equal(orders!.sent, 5)
  assert.equal(orders!.gaveUp, 1)
  assert.equal(orders!.delivered, 4)
  assert.equal(orders!.retried, 1)
  assert.equal(orders!.waiting, 2)
  assert.equal(orders!.hourly.length, 24)
  assert.equal(orders!.hourly[23], 4)
  assert.equal(orders!.hourly[0], 1)
  const c = orders!.consumers[0]!
  assert.deepEqual([c.route, c.retryAfterSeconds, c.maxDeliveries, c.waiting, c.avgMs], ['/api/orders', 5, 3, 2, 120])
  // Two minutes of work in the last five: two running at once, no more than are waiting.
  assert.equal(c.inFlight, 2)
  assert.deepEqual(c.lastError, { at: NOW - 1000, message: 'Answered 500' })
  // A prefix consumer takes the topics it matches.
  assert.deepEqual(
    eu!.consumers.map((x) => [x.group, x.maxConcurrency, x.waiting]),
    [['api_Saudit', 2, 0]],
  )
})

test('with nothing recorded, production’s topics are there, empty; a prefix alone makes none', () => {
  const topics = topicsOf(defs, NOTHING, NOW, null)
  assert.deepEqual(
    topics.map((t) => [t.name, t.sent, t.waiting, t.consumers.length]),
    [['orders', 0, 0, 1]],
  )
  // Waiting is never below none, when more finished than the window's sends (a resend).
  const [t] = topicsOf(defs, { ...NOTHING, consumers: [{ topic: 'orders', consumer: 'api_Sorders', copies: 1, finished: 3 }] }, NOW, 'orders')
  assert.equal(t!.waiting, 0)
})

test('a message sent again and delivered is given up on no more, and hides none that waits', () => {
  // Three sent: one done, one given up on, sent again and done, one still waiting.
  const [t] = topicsOf(
    defs,
    { ...NOTHING, counts: [{ topic: 'orders', sent: 3 }], consumers: [{ topic: 'orders', consumer: 'api_Sorders', copies: 3, finished: 3 }], gaveUp: [{ topic: 'orders', consumer: 'api_Sorders', gave_up: 0, again: 1 }] },
    NOW,
    'orders',
  )
  assert.deepEqual([t!.gaveUp, t!.waiting], [0, 1])
})

test('a workflow’s topic is named after its workflow, an app’s own is not', () => {
  assert.equal(workflowOf('__wkf_workflow_workflow----src-flows--signup'), 'signup')
  assert.equal(workflowOf('__shop2_wkf_workflow_workflow----src-flows--signup'), 'signup')
  assert.equal(workflowOf('__wkf_workflow_forkrail-dashboard'), 'forkrail-dashboard')
  assert.equal(workflowOf('orders'), null)
})

test('a delivery with no answer says what happened instead', () => {
  const [t] = topicsOf(defs, { ...NOTHING, deliveries: [{ topic: 'orders', consumer: 'api_Sorders', delivered: 0, retried: 0, avg_ms: null, busy_ms: 0, error_at: NOW, error_status: 0, error_outcome: 'timeout' }] }, NOW, 'orders')
  assert.equal(t!.consumers[0]!.lastError!.message, 'Timed out')
  const [busy] = topicsOf(defs, { ...NOTHING, deliveries: [{ topic: 'orders', consumer: 'api_Sorders', delivered: 0, retried: 0, avg_ms: null, busy_ms: 0, error_at: NOW, error_status: 503, error_outcome: 'unavailable' }] }, NOW, 'orders')
  assert.match(busy!.consumers[0]!.lastError!.message, /^No function was free/)
  assert.equal(t!.consumers[0]!.avgMs, null)
})

test('sending again takes only references to messages kept as given up on', () => {
  const ref = `${String(9_999_999_999_999 - NOW).padStart(13, '0')}-msg_${'0123456789ABCDEFGHJKMNPQRS'}-00000000000000ab`
  assert.deepEqual(checkJobsOp({ op: 'resend', project: 'shop', topic: 'orders', refs: [ref] }), { op: 'resend', project: 'shop', topic: 'orders', refs: [ref] })
  for (const bad of ['../x', `${ref}/..`, ref.replace('msg_', 'msg/'), 'msg_0123456789ABCDEFGHJKMNPQRS']) {
    assert.throws(() => checkJobsOp({ op: 'resend', project: 'shop', topic: 'orders', refs: [bad] }), bad)
  }
  assert.throws(() => checkJobsOp({ op: 'resend', project: 'shop', topic: 'orders', refs: [] }))
})
