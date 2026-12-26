/*
 * What `live.ts` reads for a project's queue topics, and how it makes topics of
 * the rows: no I/O here, so the tests run it (test/queues.test.ts).
 */

import type { RouteConsumer } from './state.ts'
import type { Consumer, Topic } from '../lib/jobs.ts'

export const HOUR = 3_600_000
const FINISHED = "('done', 'gave_up', 'expired', 'deployment_gone', 'consumer_gone', 'unreadable')"
/** Kept for Send again: given up on, past retention, or its deployment deleted. */
const GAVE_UP = "('gave_up', 'expired', 'deployment_gone')"
/** Running at once, averaged over this long. */
const RUNNING_OVER_S = 300

/** Whether `pattern` (a topic, or a prefix ending in `*`) takes `topic`. */
const takes = (pattern: string, topic: string) => (pattern.endsWith('*') ? topic.startsWith(pattern.slice(0, -1)) : pattern === topic)

export type Counts = { topic: string; sent: number }
export type PerConsumer = { topic: string; consumer: string; copies: number; finished: number }
export type Deliveries = { topic: string; consumer: string; delivered: number; retried: number; avg_ms: number | null; busy_ms: number; error_at: number; error_status: number; error_outcome: string }
export type Hourly = { topic: string; h: number; n: number }
/** Copies given up on and not delivered since, and how often one finished again after Send again. */
export type GaveUpCounts = { topic: string; consumer: string; gave_up: number; again: number }

/** The five reads, for one topic or all: counts, each consumer's copies, those given up on, deliveries, sends an hour. */
export function queueSql(one: boolean) {
  const topic = one ? 'AND topic = {topic:String}' : ''
  const since = (days: number) => `time > fromUnixTimestamp64Milli({now:Int64}, 'UTC') - INTERVAL ${days} DAY`
  return {
    counts: `SELECT topic, countIf(event = 'sent' AND ${since(1)}) AS sent
       FROM forkrail.queue_events WHERE project = {project:String} AND ${since(7)} ${topic} AND event IN ('sent', 'gave_up', 'expired', 'deployment_gone')
       GROUP BY topic`,
    consumers: `SELECT topic, c AS consumer, countIf(event = 'sent') AS copies, countIf(event != 'sent') AS finished
       FROM forkrail.queue_events ARRAY JOIN splitByChar('\\n', consumer) AS c
       WHERE project = {project:String} AND ${since(7)} ${topic} AND (event = 'sent' OR event IN ${FINISHED}) AND consumer != ''
       GROUP BY topic, c`,
    gaveUp: `SELECT topic, consumer, countIf(last IN ${GAVE_UP}) AS gave_up, sum(n) - count() AS again FROM (
         SELECT topic, consumer, message, count() AS n, argMax(event, time) AS last
         FROM forkrail.queue_events WHERE project = {project:String} AND ${since(7)} ${topic} AND event IN ${FINISHED}
           AND message IN (SELECT message FROM forkrail.queue_events WHERE project = {project:String} AND ${since(7)} ${topic} AND event IN ${GAVE_UP})
         GROUP BY topic, consumer, message)
       GROUP BY topic, consumer`,
    deliveries: `SELECT q.queue_topic AS topic, q.queue_consumer AS consumer,
              countIf(q.status >= 200 AND q.status < 300) AS delivered, countIf(q.queue_delivery > 1) AS retried,
              ifNotFinite(avg(q.total_ms), -1) AS avg_ms,
              sumIf(q.total_ms, q.time > fromUnixTimestamp64Milli({now:Int64}, 'UTC') - INTERVAL ${RUNNING_OVER_S} SECOND) AS busy_ms,
              toUnixTimestamp64Milli(maxIf(q.time, q.status = 0 OR q.status >= 400)) AS error_at,
              argMaxIf(q.status, q.time, q.status = 0 OR q.status >= 400) AS error_status,
              argMaxIf(q.outcome, q.time, q.status = 0 OR q.status >= 400) AS error_outcome
       FROM forkrail.requests AS q
       WHERE q.project = {project:String} AND q.entry = 'queue' AND q.time > fromUnixTimestamp64Milli({now:Int64}, 'UTC') - INTERVAL 1 DAY ${one ? 'AND q.queue_topic = {topic:String}' : ''}
       GROUP BY topic, consumer`,
    hourly: `SELECT topic, toUnixTimestamp(toStartOfHour(time)) * 1000 AS h, count() AS n
       FROM forkrail.queue_events WHERE project = {project:String} AND event = 'sent' AND time >= fromUnixTimestamp64Milli({hour:Int64}, 'UTC') ${topic}
       GROUP BY topic, h`,
  }
}

export type Read = { counts: Counts[]; consumers: PerConsumer[]; gaveUp: GaveUpCounts[]; deliveries: Deliveries[]; hourly: Hourly[] }
export const NOTHING: Read = { counts: [], consumers: [], gaveUp: [], deliveries: [], hourly: [] }

/** What a failed delivery got, in words. */
function errorWords(status: number, outcome: string): string {
  // The router's 503 when no worker could start: the account's (or the project's) limit on functions running at once. New AWS accounts start at 10.
  if (outcome === 'unavailable') return "No function was free in time: too many were running at once (Infrastructure shows the account’s limit)"
  if (status) return `Answered ${status}`
  const words: Record<string, string> = { timeout: 'Timed out', worker_timeout: 'Timed out', crashed: 'The function crashed', client_gone: 'The delivery was cut off' }
  return words[outcome] ?? (outcome ? `No answer (${outcome.replace(/_/g, ' ')})` : 'No answer')
}

export function topicsOf(defs: RouteConsumer[], data: Read, now: number, only: string | null): Topic[] {
  const names = new Set<string>()
  for (const c of defs) if (!c.topic.endsWith('*')) names.add(c.topic)
  for (const r of [...data.counts, ...data.consumers, ...data.deliveries]) if (r.topic) names.add(r.topic)
  if (only != null) {
    names.clear()
    names.add(only)
  }
  const first = Math.floor(now / HOUR) * HOUR - 23 * HOUR
  return [...names].sort().map((name) => {
    const counts = data.counts.find((r) => r.topic === name)
    const hourly = new Array<number>(24).fill(0)
    for (const r of data.hourly) if (r.topic === name) hourly[Math.round((r.h - first) / HOUR)] = (hourly[Math.round((r.h - first) / HOUR)] ?? 0) + r.n
    // Production's consumers of it, then any other that took its messages lately (an older deployment's).
    const groups = new Map<string, Consumer>()
    const blank = (group: string, def?: RouteConsumer): Consumer => ({
      group,
      route: def?.path ?? group,
      file: def?.file ?? '',
      retryAfterSeconds: def?.retry_after_s ?? 60,
      maxDeliveries: def?.max_deliveries ?? null,
      maxConcurrency: def?.max_concurrency ?? null,
      initialDelaySeconds: def?.initial_delay_s ?? 0,
      waiting: 0,
      inFlight: 0,
      avgMs: null,
      lastError: null,
    })
    for (const d of defs) if (takes(d.topic, name)) groups.set(d.group, blank(d.group, d))
    for (const r of data.consumers) if (r.topic === name && !groups.has(r.consumer)) groups.set(r.consumer, blank(r.consumer))
    let delivered = 0
    let retried = 0
    let gaveUp = 0
    for (const [group, c] of groups) {
      const pc = data.consumers.find((r) => r.topic === name && r.consumer === group)
      // A copy sent again finishes once more: once is what its send is owed.
      const g = data.gaveUp.find((r) => r.topic === name && r.consumer === group)
      gaveUp += g?.gave_up ?? 0
      c.waiting = Math.max(0, (pc?.copies ?? 0) - (pc?.finished ?? 0) + (g?.again ?? 0))
      const d = data.deliveries.find((r) => r.topic === name && r.consumer === group)
      if (d) {
        delivered += d.delivered
        retried += d.retried
        c.avgMs = d.avg_ms != null && d.avg_ms >= 0 ? Math.round(d.avg_ms) : null
        c.inFlight = Math.min(c.waiting, Math.round(d.busy_ms / (RUNNING_OVER_S * 1000)))
        if (d.error_at > 0) c.lastError = { at: d.error_at, message: errorWords(d.error_status, d.error_outcome) }
      }
    }
    const consumers = [...groups.values()]
    return {
      name,
      consumers,
      hourly,
      sent: counts?.sent ?? 0,
      delivered,
      retried,
      waiting: consumers.reduce((n, c) => n + c.waiting, 0),
      gaveUp,
    }
  })
}
