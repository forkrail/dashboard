/*
 * The Infrastructure page's Live traffic tab: the last five minutes of public
 * requests (entry `https`) from the access log in ClickHouse, by the
 * visitor's country, the router that took them and what answered them, and
 * the functions' invocations by region. Read-only, as `reader`.
 */

import type { Traffic, TrafficAnswers } from '../lib/data/types.ts'
import { query } from './clickhouse.ts'

const WINDOW_S = 300
const BUCKET_S = 10

/** What answered: a function (it had a worker), the router's files, its cache, a redirect, a gate, or something else. */
const ANSWERED = `multiIf(r.worker != '', 'functions',
  r.outcome IN ('static', 'image'), 'files',
  r.outcome = 'cache', 'cache',
  r.outcome IN ('redirect', 'external', 'redirect_failed'), 'redirects',
  r.outcome IN ('firewall', 'protected', 'challenge_failed', 'too_large', 'method'), 'blocked',
  'other')`

export async function traffic(): Promise<Traffic> {
  // The window ends a few seconds back: lines reach the store a second or two after the request.
  const through = Math.floor(Date.now() / 1000 / BUCKET_S) * BUCKET_S - BUCKET_S
  const from = through - WINDOW_S
  const range = `r.time >= toDateTime(${from}) AND r.time < toDateTime(${through})`
  const [countries, routers, series, functions, projects, totals] = await Promise.all([
    query<{ country: string; router_region: string; requests: number; lat: number | null; lon: number | null; p50: number; errors: number }>(
      `SELECT r.country AS country, r.router_region AS router_region, count() AS requests,
              avg(r.latitude) AS lat, avg(r.longitude) AS lon,
              quantileTDigest(0.5)(r.total_ms) AS p50, countIf(r.status >= 500) AS errors
       FROM forkrail.requests AS r WHERE ${range} AND r.entry = 'https'
       GROUP BY country, router_region`,
    ),
    query<{ router_region: string; answered: string; requests: number; last_minute: number; p50: number; errors: number; bytes_out: number }>(
      `SELECT r.router_region AS router_region, ${ANSWERED} AS answered, count() AS requests,
              countIf(r.time >= toDateTime(${through - 60})) AS last_minute,
              quantileTDigest(0.5)(r.total_ms) AS p50, countIf(r.status >= 500) AS errors, sum(r.bytes_out) AS bytes_out
       FROM forkrail.requests AS r WHERE ${range} AND r.entry = 'https'
       GROUP BY router_region, answered`,
    ),
    query<{ t: number; router_region: string; requests: number }>(
      `SELECT toUnixTimestamp(toStartOfInterval(r.time, INTERVAL ${BUCKET_S} SECOND)) * 1000 AS t, r.router_region AS router_region, count() AS requests
       FROM forkrail.requests AS r WHERE ${range} AND r.entry = 'https'
       GROUP BY t, router_region ORDER BY t`,
    ),
    query<{ region: string; requests: number; invocations: number; cold: number; projects: number }>(
      `SELECT i.region AS region, sum(i.requests) AS requests, count() AS invocations, countIf(i.cold) AS cold, uniqExact(i.project) AS projects
       FROM forkrail.invocations AS i WHERE i.time >= toDateTime(${from}) AND i.time < toDateTime(${through})
       GROUP BY region`,
    ),
    query<{ project: string; requests: number; p50: number; errors: number }>(
      `SELECT r.project AS project, count() AS requests, quantileTDigest(0.5)(r.total_ms) AS p50, countIf(r.status >= 500) AS errors
       FROM forkrail.requests AS r WHERE ${range} AND r.entry = 'https'
       GROUP BY project ORDER BY requests DESC LIMIT 8`,
    ),
    query<{ requests: number; p50: number; p95: number; errors: number; bytes_out: number; countries: number }>(
      `SELECT count() AS requests, quantileTDigest(0.5)(r.total_ms) AS p50, quantileTDigest(0.95)(r.total_ms) AS p95,
              countIf(r.status >= 500) AS errors, sum(r.bytes_out) AS bytes_out, uniqExactIf(r.country, r.country != '') AS countries
       FROM forkrail.requests AS r WHERE ${range} AND r.entry = 'https'`,
    ),
  ])

  const byCountry = new Map<string, Traffic['countries'][number] & { weight: number }>()
  for (const c of countries) {
    const e = byCountry.get(c.country) ?? { code: c.country, lat: null, lon: null, requests: 0, p50Ms: 0, errors: 0, byRouter: {}, weight: 0 }
    // Each router's visitors from the country were somewhere: the country's place is their average, weighed by requests.
    if (c.lat != null && c.lon != null) {
      e.lat = ((e.lat ?? 0) * e.weight + c.lat * c.requests) / (e.weight + c.requests)
      e.lon = ((e.lon ?? 0) * e.weight + c.lon * c.requests) / (e.weight + c.requests)
      e.weight += c.requests
    }
    e.p50Ms = (e.p50Ms * e.requests + c.p50 * c.requests) / Math.max(1, e.requests + c.requests)
    e.requests += c.requests
    e.errors += c.errors
    e.byRouter[c.router_region] = (e.byRouter[c.router_region] ?? 0) + c.requests
    byCountry.set(c.country, e)
  }

  const regions = [...new Set(routers.map((r) => r.router_region))].sort()
  const empty = (): TrafficAnswers => ({ functions: 0, files: 0, cache: 0, redirects: 0, blocked: 0, other: 0 })
  const t = totals[0]
  return {
    windowS: WINDOW_S,
    through: through * 1000,
    totals: {
      requests: t?.requests ?? 0,
      perSecond: routers.reduce((a, r) => a + r.last_minute, 0) / 60,
      countries: t?.countries ?? 0,
      p50Ms: t?.p50 ?? 0,
      p95Ms: t?.p95 ?? 0,
      errors: t?.errors ?? 0,
      bytesOut: t?.bytes_out ?? 0,
    },
    countries: [...byCountry.values()].map(({ weight: _, ...c }) => c).sort((a, b) => b.requests - a.requests),
    routers: regions.map((region) => {
      const rows = routers.filter((r) => r.router_region === region)
      const requests = rows.reduce((a, r) => a + r.requests, 0)
      const answered = empty()
      for (const r of rows) answered[r.answered as keyof TrafficAnswers] = r.requests
      return {
        region,
        requests,
        perSecond: rows.reduce((a, r) => a + r.last_minute, 0) / 60,
        p50Ms: rows.reduce((a, r) => a + r.p50 * r.requests, 0) / Math.max(1, requests),
        errors: rows.reduce((a, r) => a + r.errors, 0),
        bytesOut: rows.reduce((a, r) => a + r.bytes_out, 0),
        answered,
      }
    }),
    functions: functions.map((f) => ({ region: f.region, requests: f.requests, invocations: f.invocations, coldStarts: f.cold, projects: f.projects })),
    projects: projects.map((p) => ({ name: p.project, requests: p.requests, p50Ms: p.p50, errors: p.errors })),
    series: fill(series, from * 1000, through * 1000),
  }
}

/** Every 10-second step of the window, empty ones included. */
function fill(rows: { t: number; router_region: string; requests: number }[], from: number, through: number): Traffic['series'] {
  const out = new Map<number, Record<string, number>>()
  for (let t = from; t < through; t += BUCKET_S * 1000) out.set(t, {})
  for (const r of rows) {
    const b = out.get(r.t)
    if (b) b[r.router_region] = r.requests
  }
  return [...out].map(([t, byRouter]) => ({ t, byRouter }))
}
