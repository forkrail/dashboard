/*
 * Jobs with sample data (FORKRAIL_DATA=sample): a booking app's four
 * workflows and three topics, the same for every project. Runs and messages
 * are made from a fixed seed, around the time asked, so the pages look alive.
 * Cancel, run again and send again answer as the live service will. The
 * weather project has none, so the pages a new project sees can be looked at.
 */

import type { ControlResult } from './control.ts'
import type { Attempt, Consumer, Deploy, GaveUp, JobsOp, RunDetail, RunList, RunStatus, RunSummary, Step, StepKind, StepMark, Topic, TopicDetail } from '../lib/jobs.ts'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

function seeded(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const runId = (r: () => number) => `wrun_${Array.from({ length: 26 }, () => B32[Math.floor(r() * 32)]).join('')}`
const msgId = (r: () => number) => `msg_${Array.from({ length: 26 }, () => '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[Math.floor(r() * 32)]).join('')}`

const PROD: Deploy = { id: '7f3a91c2', target: 'production' }
const PREVIEW: Deploy = { id: 'c04be7d1', target: 'preview', branch: 'refund-flow' }

/* ── workflows ───────────────────────────────────────────────── */

type Plan = { name: string; kind: StepKind; ms: [number, number]; input?: string; output?: string }
type Flow = { name: string; file: string; startedBy: string; input: (r: () => number) => string; output: string; plan: Plan[] }

const FLOWS: Flow[] = [
  {
    name: 'confirmBooking',
    file: 'workflows/confirm-booking.ts',
    startedBy: 'POST /api/bookings',
    input: (r) => `{ "bookingId": "bk_${Math.floor(r() * 9e5 + 1e5)}", "guest": "g_${Math.floor(r() * 9e4 + 1e4)}" }`,
    output: '{ "status": "confirmed", "reminded": true }',
    plan: [
      { name: 'reserveSlot', kind: 'step', ms: [90, 260], input: '["bk_372588", "2027-01-09T10:00:00Z"]', output: '{ "slot": "2027-01-09T10:00:00Z", "held": true }' },
      { name: 'chargeCard', kind: 'step', ms: [600, 1900], input: '["g_51920", 12900]', output: '{ "paymentId": "pi_3QxL9", "amount": 12900, "currency": "usd" }' },
      { name: 'sendConfirmation', kind: 'step', ms: [180, 520], input: '["bk_372588"]', output: '{ "messageId": "em_81f2" }' },
      { name: 'sleep', kind: 'sleep', ms: [2 * DAY, 2 * DAY] },
      { name: 'sendReminder', kind: 'step', ms: [160, 480], input: '["bk_372588"]', output: '{ "messageId": "em_9a07" }' },
    ],
  },
  {
    name: 'hostPayout',
    file: 'workflows/host-payout.ts',
    startedBy: 'Schedule nightly-payouts',
    input: (r) => `{ "hostId": "h_${Math.floor(r() * 9e3 + 1e3)}", "period": "2026-12" }`,
    output: '{ "transferId": "tr_1Qp7", "amount": 84210 }',
    plan: [
      { name: 'sumEarnings', kind: 'step', ms: [300, 1100], input: '["h_4821", "2026-12"]', output: '{ "bookings": 37, "amount": 84210 }' },
      { name: 'approval', kind: 'hook', ms: [40 * MIN, 9 * HOUR] },
      { name: 'transfer', kind: 'step', ms: [800, 2400], input: '["h_4821", 84210]', output: '{ "transferId": "tr_1Qp7" }' },
      { name: 'sendReceipt', kind: 'step', ms: [150, 400], input: '["h_4821", "tr_1Qp7"]', output: '{ "messageId": "em_4c11" }' },
    ],
  },
  {
    name: 'refundBooking',
    file: 'workflows/refund-booking.ts',
    startedBy: 'POST /api/bookings/:id/refund',
    input: (r) => `{ "bookingId": "bk_${Math.floor(r() * 9e5 + 1e5)}", "reason": "host_cancelled" }`,
    output: '{ "refundId": "re_3QyA1", "amount": 12900 }',
    plan: [
      { name: 'lookupPayment', kind: 'step', ms: [80, 240], input: '["bk_503714"]', output: '{ "paymentId": "pi_3QxL9", "amount": 12900 }' },
      { name: 'refund', kind: 'step', ms: [700, 2100], input: '["pi_3QxL9", 12900]', output: '{ "refundId": "re_3QyA1" }' },
      { name: 'releaseSlot', kind: 'step', ms: [60, 180], input: '["bk_503714"]', output: '{ "released": true }' },
      { name: 'notifyGuest', kind: 'step', ms: [170, 450], input: '["bk_503714", "refunded"]', output: '{ "messageId": "em_77b0" }' },
    ],
  },
  {
    name: 'importCalendar',
    file: 'workflows/import-calendar.ts',
    startedBy: 'Run importCalendar',
    input: (r) => `{ "feed": "https://calendar.example.org/ical/${Math.floor(r() * 9e3 + 1e3)}.ics" }`,
    output: '{ "events": 214, "changed": 12 }',
    plan: [
      { name: 'fetchFeed', kind: 'step', ms: [400, 3200], input: '["https://calendar.example.org/ical/4410.ics"]', output: '{ "bytes": 48211 }' },
      { name: 'parseEvents', kind: 'step', ms: [120, 600], input: '[{ "bytes": 48211 }]', output: '{ "events": 214 }' },
      { name: 'upsertSlots', kind: 'step', ms: [900, 2600], input: '[214]', output: '{ "changed": 12 }' },
    ],
  },
]

const ERRORS: Record<string, { name: string; message: string }> = {
  chargeCard: { name: 'CardError', message: 'Your card was declined. (card_declined)' },
  sendConfirmation: { name: 'FetchError', message: 'request to https://api.mail.example.org/send failed, reason: socket hang up' },
  refund: { name: 'StripeError', message: 'Charge ch_3QxL9 has already been refunded.' },
  fetchFeed: { name: 'FatalError', message: 'Feed answered 404 Not Found' },
  transfer: { name: 'StripeError', message: 'Insufficient funds in Stripe account.' },
}

type Shape = { flow: Flow; status: RunStatus; startedAt: number; seed: number; deployment: Deploy }

/** The runs of the last 24 hours that the list shows, newest first. */
function shapes(now: number): Shape[] {
  const r = seeded(7)
  const out: Shape[] = []
  let t = now - 40_000
  // A confirmBooking sleeps 2 days before its reminder, so none of the last day's has completed yet.
  const pick: Array<[number, RunStatus]> = [
    [0, 'running'], [3, 'completed'], [0, 'waiting'], [2, 'completed'], [1, 'waiting'], [0, 'failed'], [2, 'completed'], [3, 'completed'],
    [0, 'waiting'], [3, 'completed'], [1, 'waiting'], [2, 'failed'], [0, 'waiting'], [3, 'failed'], [2, 'completed'], [2, 'completed'],
    [0, 'cancelled'], [1, 'completed'], [0, 'waiting'], [3, 'completed'], [3, 'completed'], [2, 'completed'], [0, 'waiting'], [1, 'waiting'],
    [2, 'completed'], [3, 'completed'], [0, 'waiting'], [2, 'completed'],
  ]
  for (const [i, status] of pick) {
    const flow = FLOWS[i]!
    const startedAt = t
    out.push({ flow, status, startedAt, seed: Math.floor(r() * 1e9), deployment: i === 2 && r() < 0.5 ? PREVIEW : PROD })
    t -= Math.floor(4 * MIN + r() * 38 * MIN)
  }
  return out
}

/** Where a run of this status stops in its plan: steps before it are done. */
function stopAt(flow: Flow, status: RunStatus, r: () => number) {
  const n = flow.plan.length
  if (status === 'completed') return n
  if (status === 'waiting') return Math.max(0, flow.plan.findIndex((p) => p.kind !== 'step'))
  if (status === 'running') return Math.min(n - 1, Math.floor(r() * 2))
  if (status === 'cancelled') return Math.max(0, flow.plan.findIndex((p) => p.kind !== 'step'))
  const failing = flow.plan.findIndex((p) => ERRORS[p.name])
  return failing < 0 ? 1 : failing
}

function build(shape: Shape): RunDetail {
  const { flow, status, startedAt, deployment } = shape
  const r = seeded(shape.seed)
  const id = runId(r)
  const stop = stopAt(flow, status, r)
  const steps: Step[] = []
  let t = startedAt + 40 + Math.floor(r() * 80)
  flow.plan.forEach((p, i) => {
    if (i > stop) return
    const span = Math.floor(p.ms[0] + r() * (p.ms[1] - p.ms[0]))
    const sid = `step_${String(i + 1).padStart(2, '0')}${id.slice(-6).toLowerCase()}`
    const base: Step = { id: sid, name: p.name, kind: p.kind, status: 'done', startedAt: t, endedAt: t + span, attempts: [], maxAttempts: p.kind === 'step' ? 4 : 1 }
    if (p.kind === 'sleep') base.until = t + span
    if (p.kind === 'hook') base.token = `${flow.name === 'hostPayout' ? 'payout' : 'hook'}:${id.slice(5, 13).toLowerCase()}`
    if (p.input) base.input = p.input
    if (p.output) base.output = p.output
    const here = i === stop
    if (p.kind === 'step') base.attempts = [{ at: t, ms: span }]
    if (here && status !== 'completed') {
      if (status === 'failed') {
        const err = ERRORS[p.name] ?? { name: 'Error', message: 'Something went wrong' }
        const fatal = err.name === 'FatalError' || err.name === 'CardError'
        const tries: Attempt[] = []
        let at = t
        const n = fatal ? 1 : 4
        for (let k = 0; k < n; k++) {
          const took = Math.floor(span * (0.6 + r() * 0.5))
          tries.push({ at, ms: took, error: err.message })
          at += took + (k + 1 < n ? 2 ** k * 1000 : 0)
        }
        base.attempts = tries
        base.status = 'failed'
        base.endedAt = at
        delete base.output
        base.error = {
          ...err,
          stack: `${err.name}: ${err.message}\n    at ${p.name} (${flow.file}:${18 + i * 7}:11)\n    at async Object.run (node_modules/workflow/dist/step.js:212:9)`,
        }
      } else if (status === 'cancelled') {
        base.status = 'cancelled'
        base.endedAt = t + Math.floor(span * 0.3)
        delete base.output
      } else if (status === 'waiting') {
        base.status = 'waiting'
        base.endedAt = null
        if (p.kind === 'sleep') base.until = t + span
        if (p.kind === 'hook') base.until = undefined
      } else {
        // running: a step on its second try after a timeout, or on its first
        const retry = r() < 0.5
        base.status = retry ? 'retrying' : 'running'
        base.endedAt = null
        delete base.output
        base.attempts = retry ? [{ at: t, ms: 30_000, error: 'Step timed out after 30 s' }] : []
      }
    }
    steps.push(base)
    t = (base.endedAt ?? t + span) + 20 + Math.floor(r() * 60)
  })

  const last = steps[steps.length - 1]
  const over = status === 'completed' || status === 'failed' || status === 'cancelled'
  const endedAt = over ? (last?.endedAt ?? startedAt) + 30 : null
  const failedStep = steps.find((s) => s.status === 'failed')
  const marks: StepMark[] = flow.plan.map((p, i) => ({ kind: p.kind, status: steps[i]?.status ?? (status === 'failed' || status === 'cancelled' ? 'cancelled' : 'waiting') }))
  const current = steps.find((s) => s.status === 'running' || s.status === 'retrying' || s.status === 'waiting')
  const at = current
    ? current.kind === 'sleep'
      ? 'sleep'
      : current.kind === 'hook'
        ? `hook ${current.name}`
        : current.name
    : failedStep
      ? failedStep.name
      : null
  const events = steps.reduce((n, s) => n + (s.kind === 'step' ? 2 + s.attempts.length : 2), 2) + (over ? 1 : 0)
  return {
    id,
    workflow: flow.name,
    status,
    startedAt,
    endedAt,
    at,
    wakeAt: current?.kind === 'sleep' ? current.until! : null,
    marks,
    deployment,
    file: flow.file,
    startedBy: flow.startedBy,
    input: flow.input(seeded(shape.seed)),
    output: status === 'completed' ? flow.output : undefined,
    error: failedStep?.error ? { name: failedStep.error.name, message: failedStep.error.message, step: failedStep.name } : undefined,
    steps,
    events,
    bytes: 1800 + Math.floor(r() * 9000),
    keptUntil: endedAt ? endedAt + 7 * DAY : null,
  }
}

function runs(now: number): RunDetail[] {
  return shapes(now).map((s) => build(s))
}

const summary = (d: RunDetail): RunSummary => ({ id: d.id, workflow: d.workflow, status: d.status, startedAt: d.startedAt, endedAt: d.endedAt, at: d.at, wakeAt: d.wakeAt, marks: d.marks, deployment: d.deployment })

function list(now: number): RunList {
  const all = runs(now)
  return {
    counts: { running: 3, waiting: 41, completed: 1_284, failed: 9, cancelled: 2 },
    workflows: FLOWS.map((f) => f.name),
    runs: all.map(summary),
  }
}

/* ── queues ──────────────────────────────────────────────────── */

function hourly(seed: number, base: number, spike?: number): number[] {
  const r = seeded(seed)
  return Array.from({ length: 24 }, (_, i) => {
    const day = 0.55 + 0.45 * Math.sin(((i - 6) / 24) * Math.PI * 2)
    return Math.round(base * day * (0.8 + r() * 0.4) * (spike != null && i >= spike ? 2.6 : 1))
  })
}

function topics(now: number): Topic[] {
  const consumer = (c: Partial<Consumer> & Pick<Consumer, 'group' | 'route' | 'file'>): Consumer => ({
    retryAfterSeconds: 60,
    maxDeliveries: null,
    maxConcurrency: null,
    initialDelaySeconds: 0,
    waiting: 0,
    inFlight: 0,
    avgMs: null,
    lastError: null,
    ...c,
  })
  const bc = hourly(11, 140)
  const pay = hourly(12, 52)
  const cal = hourly(13, 90, 20)
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)
  return [
    {
      name: 'booking-created',
      consumers: [
        consumer({ group: 'api-queues-booking-emails', route: '/api/queues/booking-emails', file: 'app/api/queues/booking-emails/route.ts', avgMs: 412, inFlight: 2 }),
        consumer({ group: 'api-queues-search-index', route: '/api/queues/search-index', file: 'app/api/queues/search-index/route.ts', avgMs: 96, retryAfterSeconds: 10 }),
      ],
      hourly: bc,
      sent: sum(bc),
      delivered: sum(bc) * 2 - 3,
      retried: 14,
      waiting: 3,
      gaveUp: 0,
    },
    {
      name: 'payments',
      consumers: [
        consumer({
          group: 'api-queues-ledger',
          route: '/api/queues/ledger',
          file: 'app/api/queues/ledger/route.ts',
          maxDeliveries: 5,
          retryAfterSeconds: 30,
          avgMs: 238,
          lastError: { at: now - 3 * HOUR - 12 * MIN, message: 'duplicate key value violates unique constraint "ledger_entry_pkey"' },
        }),
      ],
      hourly: pay,
      sent: sum(pay),
      delivered: sum(pay),
      retried: 11,
      waiting: 0,
      gaveUp: 3,
    },
    {
      name: 'calendar-sync',
      consumers: [
        consumer({
          group: 'api-queues-calendar',
          route: '/api/queues/calendar',
          file: 'app/api/queues/calendar/route.ts',
          maxConcurrency: 4,
          maxDeliveries: 8,
          retryAfterSeconds: 120,
          waiting: 312,
          inFlight: 4,
          avgMs: 2_840,
          lastError: { at: now - 6 * MIN, message: 'Feed answered 429 Too Many Requests' },
        }),
      ],
      hourly: cal,
      sent: sum(cal),
      delivered: sum(cal) - 312,
      retried: 188,
      waiting: 312,
      gaveUp: 9,
    },
  ]
}

function gaveUpList(topic: string, now: number): GaveUp[] {
  const r = seeded(topic.length * 97)
  const n = topic === 'payments' ? 3 : topic === 'calendar-sync' ? 9 : 0
  return Array.from({ length: n }, (_, i) => {
    const at = now - Math.floor((i + 1) * (5 * HOUR + r() * 19 * HOUR))
    const id = msgId(r)
    const ref = `${String(9_999_999_999_999 - at).padStart(13, '0')}-${id}-${(i + 1).toString(16).padStart(16, '0')}`
    return topic === 'payments'
      ? {
          ref,
          id,
          group: 'api-queues-ledger',
          attempts: 5,
          error: 'duplicate key value violates unique constraint "ledger_entry_pkey"',
          at,
          expiresAt: at + 7 * DAY,
          bytes: 212 + Math.floor(r() * 80),
          preview: `{ "paymentId": "pi_3Q${Math.floor(r() * 9e4 + 1e4)}", "amount": ${Math.floor(r() * 30000 + 2000)}, "kind": "charge" }`,
        }
      : {
          ref,
          id,
          group: 'api-queues-calendar',
          attempts: 8,
          error: i % 3 === 0 ? 'Task timed out after 60 s' : 'Feed answered 429 Too Many Requests',
          at,
          expiresAt: at + 7 * DAY,
          bytes: 140 + Math.floor(r() * 60),
          preview: `{ "feed": "https://calendar.example.org/ical/${Math.floor(r() * 9e3 + 1e3)}.ics" }`,
        }
  })
}

/* ── answers ─────────────────────────────────────────────────── */

const ok = <T>(result: T): ControlResult<T> => ({ ok: true, result }) as ControlResult<T>
const no = (error: string) => ({ ok: false, error }) as ControlResult<never>

export async function run(data: JobsOp, _login: string): Promise<ControlResult<unknown>> {
  const now = Date.now()
  if (data.project === 'weather') {
    if (data.op === 'runs') return ok({ counts: { running: 0, waiting: 0, completed: 0, failed: 0, cancelled: 0 }, workflows: [], runs: [] })
    if (data.op === 'topics') return ok({ topics: [] })
    return no('Not found')
  }
  switch (data.op) {
    case 'runs':
      return ok(list(now))
    case 'run': {
      const found = runs(now).find((x) => x.id === data.id)
      return found ? ok(found) : no('No such run in this project')
    }
    case 'cancel':
      return ok({ id: data.id, status: 'cancelled' })
    case 'rerun': {
      const found = runs(now).find((x) => x.id === data.id)
      return found ? ok({ id: runId(seeded(now % 1e9)) }) : no('No such run in this project')
    }
    case 'topics':
      return ok({ topics: topics(now) })
    case 'topic': {
      const t = topics(now).find((x) => x.name === data.topic)
      if (!t) return no('No such topic in this project')
      const detail: TopicDetail = { ...t, gaveUpList: gaveUpList(t.name, now), deployment: PROD }
      return ok(detail)
    }
    case 'resend':
      return ok({ sent: data.refs.length, gone: [] })
  }
}

