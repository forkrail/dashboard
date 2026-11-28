/*
 * Sample numbers for the Observability tabs (lib/observability.ts), drawn from
 * the same per-project traffic as the Overview's (lib/data/fixtures.ts
 * `observability`) and the same starts (server/next-sample.ts), so a tab and
 * the Overview agree: an API's requests nearly all run a function, a site's
 * about a third, the rest its files and the routers' cache.
 */

import * as fx from '../lib/data/fixtures.ts'
import type { Range } from '../lib/data/types.ts'
import { CACHE_RESULTS, type CacheSplit } from '../lib/next.ts'
import { MW_RESULTS, SERVED, noneMw, noneServed, type CachePaths, type ExternalStats, type FunctionStats, type MiddlewareStats, type RequestStats, type Served } from '../lib/observability.ts'
import * as nx from './next-sample.ts'

const projectsOf = (project: string | undefined, now: number) => (project ? [project] : fx.listProjects(now).map((p) => p.name))
const site = (p: string) => !!fx.SITES[p]
const next = (p: string) => !!fx.SITES[p]?.next
const filesOnly = (p: string) => fx.STATIC_SAMPLES.has(p)

/** Of a project's requests, the share a function answers. */
const ranShare = (p: string) => (filesOnly(p) ? 0 : site(p) ? 0.32 : 1)

/* ── Functions ───────────────────────────────────────────────── */

export function functionStats(project: string | undefined, range: Range, now: number): FunctionStats {
  const projects = projectsOf(project, now).filter((p) => !filesOnly(p))
  const base = fx.observability(project, range, now)
  const series = base.series.map((s) => ({ t: s.t, ok: 0, client: 0, server: 0, p50: 0, p75: 0, p95: 0 }))
  const weight = series.map(() => 0)
  const routes: FunctionStats['routes'] = []
  let ttfbW = 0
  let cpuW = 0
  let memW = 0
  for (const p of projects) {
    const o = project ? base : fx.observability(p, range, now)
    const share = ranShare(p)
    const slower = site(p) ? 1.25 : 1.05
    const cold = nx.starts(p, range, now).totals.cold
    const conf = fx.getProject(p, now)?.memoryMb ?? 1024
    const used = Math.round(conf * (0.24 + (fx.hash(`mem:${p}`) % 22) / 100))
    o.series.forEach((s, i) => {
      const pt = series[i]
      const [ok, client, server] = [s.ok, s.client, s.server].map((n) => Math.round(n * share))
      const w = ok + client + server
      pt.ok += ok
      pt.client += client
      pt.server += Math.min(server, s.server)
      pt.p50 += s.p50 * slower * w
      pt.p75 += s.p75 * slower * w
      pt.p95 += s.p95 * slower * w
      weight[i] += w
    })
    const n = Math.round(o.totals.requests * share)
    ttfbW += o.totals.p75Ms * slower * 0.74 * n
    cpuW += o.totals.cpuMs * 1.3 * n
    memW += used * n
    if (project) {
      const all = o.routes.reduce((a, r) => a + r.requests, 0) || 1
      for (const r of o.routes) {
        const req = Math.round(r.requests * share)
        routes.push({ key: r.route, requests: req, errors: Math.round(r.errors * share), p75Ms: Math.round(r.p95Ms * 0.62), cpuP75Ms: Math.round(r.cpuMs * 13) / 10, memoryMb: Math.round(used * (0.9 + (fx.hash(r.route) % 20) / 100)), cold: Math.round((cold * r.requests) / all) })
      }
    } else {
      routes.push({ key: p, requests: n, errors: Math.round(o.totals.errors * share), p75Ms: Math.round(o.totals.p75Ms * slower), cpuP75Ms: Math.round(o.totals.cpuMs * 13) / 10, memoryMb: used, cold })
    }
  }
  series.forEach((pt, i) => {
    const w = weight[i] || 1
    pt.p50 = Math.round(pt.p50 / w)
    pt.p75 = Math.round(pt.p75 / w)
    pt.p95 = Math.round(pt.p95 / w)
  })
  const requests = series.reduce((a, s) => a + s.ok + s.client + s.server, 0)
  const avg = (k: 'p50' | 'p75' | 'p95') => Math.round(series.reduce((a, s, i) => a + s[k] * weight[i], 0) / (weight.reduce((a, b) => a + b, 0) || 1))
  return {
    range,
    bucketMs: base.bucketMs,
    series,
    totals: {
      requests,
      errors: series.reduce((a, s) => a + s.server, 0),
      p50Ms: avg('p50'),
      p75Ms: avg('p75'),
      p95Ms: avg('p95'),
      ttfbP75Ms: requests ? Math.round(ttfbW / requests) : null,
      cpuP75Ms: requests ? Math.round((cpuW / requests) * 10) / 10 : null,
      memoryMb: requests ? Math.round(memW / requests) : null,
      configuredMb: project ? (fx.getProject(project, now)?.memoryMb ?? null) : null,
    },
    routes: routes.sort((a, b) => b.requests - a.requests).slice(0, 50),
  }
}

/* ── Requests ────────────────────────────────────────────────── */

/** What answers a project's requests, as shares, and a response's size by what answered it (KB). */
function mixOf(p: string): Partial<Record<Served, number>> {
  if (filesOnly(p)) return { static: 0.93, redirect: 0.02, not_found: 0.03, other: 0.02 }
  if (next(p)) return { function: 0.3, static: 0.43, cache: 0.16, image: 0.045, middleware: 0.012, redirect: 0.015, external: 0.003, firewall: 0.004, not_found: 0.012, other: 0.019 }
  if (site(p)) return { function: 0.32, static: 0.56, cache: 0.06, redirect: 0.02, firewall: 0.004, not_found: 0.02, other: 0.016 }
  return { function: 0.975, redirect: 0.003, firewall: 0.006, not_found: 0.012, other: 0.004 }
}
const SIZE_KB: Record<Served, number> = { function: 7, cache: 26, static: 44, image: 58, middleware: 0.4, redirect: 0.3, external: 18, firewall: 1.2, not_found: 0.6, other: 0.5 }

export function requestStats(project: string | undefined, range: Range, now: number): RequestStats {
  const base = fx.observability(project, range, now)
  const projects = projectsOf(project, now)
  const series = base.series.map((s) => ({ t: s.t, served: noneServed(), bytesOut: 0, bytesIn: 0 }))
  const totals = { requests: 0, served: noneServed(), bytesOut: 0, bytesIn: 0 }
  for (const p of projects) {
    const mix = mixOf(p)
    const kb = site(p) ? 1 : 0.55
    for (const pt of series) {
      const r = fx.rng(`served:${p}:${pt.t}`)
      const n = fx.bucketCount(p, pt.t, base.bucketMs)
      for (const k of SERVED) {
        const v = Math.round(n * (mix[k] ?? 0) * (0.85 + r() * 0.3))
        if (!v) continue
        pt.served[k] += v
        totals.served[k] += v
        const out = Math.round(v * SIZE_KB[k] * (k === 'function' ? kb : 1) * 1024)
        pt.bytesOut += out
        totals.bytesOut += out
      }
      const into = Math.round(n * (site(p) ? 0.6 : 1.4) * 1024)
      pt.bytesIn += into
      totals.bytesIn += into
    }
  }
  totals.requests = SERVED.reduce((a, k) => a + totals.served[k], 0)
  const paths: RequestStats['paths'] = []
  if (project) {
    const share = ranShare(project)
    for (const r of base.routes) paths.push({ path: r.route, requests: Math.round(r.requests * share), errors: Math.round(r.errors * share), bytesOut: Math.round(r.requests * share * SIZE_KB.function * 1024), served: 'function' })
    if (site(project)) {
      const files = next(project) ? ['/_next/static/chunks/main-app.js', '/_next/static/css/app.css', '/_next/static/chunks/webpack.js', '/favicon.ico', '/_next/image'] : ['/assets/index.js', '/assets/index.css', '/favicon.ico', '/logo.svg']
      files.forEach((f, i) => {
        const served: Served = f === '/_next/image' ? 'image' : 'static'
        const n = Math.round(totals.served[served] * (served === 'image' ? 1 : [0.24, 0.2, 0.14, 0.09][i] ?? 0.05))
        paths.push({ path: f, requests: n, errors: 0, bytesOut: Math.round(n * SIZE_KB[served] * 1024), served })
      })
      if (totals.served.cache) for (const pg of fx.SITES[project].pages.slice(0, 4)) paths.push({ path: pg, requests: Math.round(totals.served.cache * 0.22), errors: 0, bytesOut: Math.round(totals.served.cache * 0.22 * SIZE_KB.cache * 1024), served: 'cache' })
    }
    // One row a path, as the store groups them: a page both kept and run adds up.
    const merged = new Map<string, RequestStats['paths'][number]>()
    for (const row of paths) {
      const had = merged.get(row.path)
      if (!had) merged.set(row.path, { ...row })
      else {
        if (row.requests > had.requests) had.served = row.served
        had.requests += row.requests
        had.errors += row.errors
        had.bytesOut += row.bytesOut
      }
    }
    paths.splice(0, paths.length, ...[...merged.values()].sort((a, b) => b.requests - a.requests))
  }
  const hosts = projects
    .map((p) => {
      const pr = fx.getProject(p, now)
      const n = projects.length === 1 ? totals.requests : fx.observability(p, range, now).totals.requests
      return { p, pr, n }
    })
    .sort((a, b) => b.n - a.n)
    .slice(0, 12)
    .flatMap(({ p, pr, n }) => {
      const custom = pr?.domains[0]
      const out = Math.round((totals.bytesOut * n) / (totals.requests || 1))
      return custom
        ? [
            { host: custom, requests: Math.round(n * 0.9), bytesOut: Math.round(out * 0.9) },
            { host: `${p}.forkrail.com`, requests: Math.round(n * 0.1), bytesOut: Math.round(out * 0.1) },
          ]
        : [{ host: `${p}.forkrail.com`, requests: n, bytesOut: out }]
    })
    .sort((a, b) => b.requests - a.requests)
    .slice(0, 12)
  return { range, bucketMs: base.bucketMs, series, totals, paths: paths.slice(0, 20), hosts }
}

/* ── External APIs ───────────────────────────────────────────── */

export function externalStats(project: string | undefined, range: Range, now: number): ExternalStats {
  const base = fx.observability(project, range, now)
  const all = base.series.reduce((a, s) => a + s.ok + s.client + s.server, 0) || 1
  const calls = base.outgoing.reduce((a, o) => a + o.value, 0)
  const failed = base.outgoing.reduce((a, o) => a + o.errors, 0)
  const p95 = calls ? Math.round(base.outgoing.reduce((a, o) => a + o.p95Ms * o.value, 0) / calls) : 0
  const series = base.series.map((s) => {
    const r = fx.rng(`ext:${project ?? '*'}:${s.t}`)
    const n = s.ok + s.client + s.server
    const c = Math.round((calls * n) / all)
    const f = Math.round((failed * n) / all * (0.5 + r()))
    const q95 = Math.round(p95 * (0.85 + r() * 0.3))
    return { t: s.t, ok: Math.max(0, c - f), failed: Math.min(c, f), p50: Math.round(q95 * 0.42), p95: q95 }
  })
  const PATHS = ['/api/v1/search', '/graphql', '/api/v1/listing', '/v2/autocomplete']
  return {
    range,
    bucketMs: base.bucketMs,
    series,
    totals: { calls, failed, p50Ms: Math.round(p95 * 0.42), p95Ms: p95, bytes: Math.round(calls * 38 * 1024) },
    hosts: base.outgoing.map((o) => ({ host: o.key, calls: o.value, failed: o.errors, p50Ms: Math.round(o.p95Ms * 0.42), p95Ms: o.p95Ms, bytes: Math.round(o.value * 38 * 1024) })),
    paths: base.outgoing
      .flatMap((o) =>
        PATHS.slice(0, 3).map((path, i) => {
          const c = Math.round(o.value * [0.55, 0.3, 0.15][i])
          return { host: o.key, path, calls: c, failed: Math.round(o.errors * [0.6, 0.3, 0.1][i]), p50Ms: Math.round(o.p95Ms * 0.4 * (1 + i * 0.15)), p95Ms: Math.round(o.p95Ms * (0.9 + i * 0.2)) }
        }),
      )
      .sort((a, b) => b.calls - a.calls)
      .slice(0, 25),
  }
}

/* ── Middleware ──────────────────────────────────────────────── */

const MW_MIX: Record<(typeof MW_RESULTS)[number], number> = { next: 0.862, rewrite: 0.07, redirect: 0.045, answer: 0.018, external: 0.004, failed: 0.001 }

export function middlewareStats(project: string | undefined, range: Range, now: number): MiddlewareStats {
  const base = fx.observability(project, range, now)
  const projects = projectsOf(project, now).filter(next)
  const series = base.series.map((s) => ({ t: s.t, results: noneMw(), p50: 0, p95: 0 }))
  const results = noneMw()
  for (const p of projects) {
    for (const pt of series) {
      const r = fx.rng(`mw:${p}:${pt.t}`)
      const n = fx.bucketCount(p, pt.t, base.bucketMs) * 0.58
      for (const k of MW_RESULTS) {
        const v = Math.round(n * MW_MIX[k] * (0.8 + r() * 0.4))
        pt.results[k] += v
        results[k] += v
      }
      pt.p50 = Math.round(3 + r() * 2)
      pt.p95 = Math.round(14 + r() * 9)
    }
  }
  const requests = MW_RESULTS.reduce((a, k) => a + results[k], 0)
  const paths: MiddlewareStats['paths'] = []
  if (!project) for (const p of projects) paths.push({ path: p, requests: Math.round(requests / projects.length), failed: Math.round((results.failed / projects.length) * 0.9), p95Ms: 19, result: 'next' })
  else for (const p of projects) {
    const pages = [...new Set(['/', ...fx.SITES[p].pages.filter((pg) => pg !== '/').slice(0, 4), '/account', '/api/session', '/old-pricing'])]
    pages.forEach((path, i) => {
      const n = Math.round((requests / projects.length) * [0.34, 0.16, 0.12, 0.09, 0.07, 0.06, 0.04, 0.01][i])
      const result = path === '/account' ? 'redirect' : path === '/old-pricing' ? 'redirect' : path === '/api/session' ? 'answer' : i === 2 ? 'rewrite' : 'next'
      paths.push({ path, requests: n, failed: i === 1 ? Math.round(n * 0.002) : 0, p95Ms: 12 + (fx.hash(path) % 14), result })
    })
  }
  return {
    range,
    bucketMs: base.bucketMs,
    recorded: true,
    series: projects.length ? series : series.map((s) => ({ ...s, p50: 0, p95: 0 })),
    totals: { requests, results, p50Ms: requests ? 4 : 0, p95Ms: requests ? 19 : 0 },
    paths: paths.sort((a, b) => b.requests - a.requests).slice(0, 20),
  }
}

/* ── Cache ───────────────────────────────────────────────────── */

/** The response cache over every project: each one's split, added up. */
export function cacheSplit(project: string | undefined, range: Range, now: number): CacheSplit {
  if (project) return nx.cacheSplit(project, range, now)
  const each = projectsOf(undefined, now).map((p) => nx.cacheSplit(p, range, now))
  const first = each[0]
  const series = first.series.map((s, i) => {
    const point = { ...s }
    for (const k of CACHE_RESULTS) point[k] = each.reduce((a, e) => a + (e.series[i]?.[k] ?? 0), 0)
    return point
  })
  const totals = { ...first.totals }
  for (const k of CACHE_RESULTS) totals[k] = each.reduce((a, e) => a + e.totals[k], 0)
  return { ...first, series, totals }
}

export function cachePaths(project: string | undefined, range: Range, now: number): CachePaths {
  const rows: CachePaths['paths'] = []
  for (const p of projectsOf(project, now)) {
    const split = nx.cacheSplit(p, range, now)
    const n = CACHE_RESULTS.reduce((a, k) => a + split.totals[k], 0)
    if (!n) continue
    const entry = (path: string, share: number, hitBias: number) => {
      const requests = Math.round(n * share)
      const hit = Math.round(requests * Math.min(0.97, (split.totals.HIT / n) * hitBias))
      const stale = Math.round(requests * (split.totals.STALE / n))
      const served = Math.min(requests, hit + stale + Math.round(requests * (split.totals.PRERENDER / n)))
      return { path, requests, served, hit, stale, miss: Math.max(0, requests - served) }
    }
    if (project) {
      const pages = fx.SITES[p]?.pages ?? []
      ;[...new Set(['/', ...pages])].slice(0, 8).forEach((path, i) => rows.push(entry(path, [0.3, 0.18, 0.14, 0.1, 0.08, 0.06, 0.05, 0.04][i], [1.08, 1.05, 0.9, 1.02, 0.7, 1, 0.95, 0.6][i])))
      rows.push(entry('/api/checkout', 0.05, 0))
    } else rows.push(entry(p, 1, 1))
  }
  return { recorded: true, paths: rows.sort((a, b) => b.requests - a.requests).slice(0, 20) }
}
