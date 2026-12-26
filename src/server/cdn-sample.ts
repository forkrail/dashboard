/*
 * A sample project's CDN numbers (lib/cdn.ts), made up from the same seeded
 * traffic as the rest of the sample: a site's files are mostly answered at the
 * edge, an API's answers mostly pass through to its function.
 *
 * The sample install has no CloudFront, as an install has none until its owner
 * adds one (`EDGE`): what the edge would have answered is answered by the
 * routers, from their files or their cache (`withoutEdge`).
 */

import * as fx from '../lib/data/fixtures.ts'
import type { Range } from '../lib/data/types.ts'
import { type CdnOverview, type CdnPoint, type CdnTotals, type IsrPoint, type IsrTotals, type NotCached, type PathStep, EDGE_PLACES } from '../lib/cdn.ts'
import * as nx from './next-sample.ts'

const MIN = 60_000
const HOUR = 60 * MIN
/** Buckets per window: fine enough for a sparkline. */
const RANGES: Record<Range, [number, number]> = { '1h': [MIN, 60], '24h': [15 * MIN, 96], '7d': [2 * HOUR, 84] }

/** Where a project's visitors are, by edge location: a worldwide crowd, mostly North America and Europe. */
const AUDIENCE: [string, number][] = [
  ['IAD', 22], ['JFK', 9], ['ORD', 6], ['DFW', 5], ['SFO', 5], ['LAX', 4], ['SEA', 3], ['YYZ', 2.5], ['ATL', 2.4],
  ['FRA', 8], ['LHR', 7], ['CDG', 4], ['AMS', 3], ['ARN', 1.4], ['MAD', 1.2],
  ['BOM', 3], ['CCU', 2.2], ['SIN', 2.6], ['NRT', 3.2], ['ICN', 1], ['SYD', 1.1], ['HKG', 0.7],
  ['GRU', 1.1], ['DXB', 0.4], ['JNB', 0.2],
]

type Kind = 'static' | 'next' | 'site' | 'api'

function kindOf(project: string): Kind {
  const site = fx.SITES[project]
  if (fx.STATIC_SAMPLES.has(project)) return 'static'
  if (site?.next) return 'next'
  return site ? 'site' : 'api'
}

/** A site's share of requests the edge can keep (its files), and of those how many it answers itself. */
const MIX: Record<Kind, { keepable: number; hit: number }> = {
  static: { keepable: 0.97, hit: 0.9 },
  next: { keepable: 0.62, hit: 0.84 },
  site: { keepable: 0.55, hit: 0.86 },
  // An API: a few GET answers with s-maxage.
  api: { keepable: 0.12, hit: 0.7 },
}

/** Of the requests past the edge, the share each step answered; the app takes the rest. */
const PAST_EDGE: Record<Kind, Partial<Record<PathStep, number>>> = {
  static: { firewall: 0.012, rules: 0.12, files: 0.84, other: 0.028 },
  next: { firewall: 0.01, rules: 0.04, files: 0.12, server: 0.34, other: 0.006 },
  site: { firewall: 0.01, rules: 0.06, files: 0.3, server: 0.05, other: 0.01 },
  api: { firewall: 0.025, server: 0.03, other: 0.003 },
}

/** Why what wasn't kept wasn't, by share of the passes (a miss is counted on its own). */
const BYPASS: Record<Kind, Partial<Record<NotCached, number>>> = {
  static: { method: 0.3, no_header: 0.2, error: 0.5 },
  next: { no_header: 0.45, cookie: 0.2, private: 0.15, method: 0.1, visitor: 0.05, error: 0.05 },
  site: { no_header: 0.55, cookie: 0.15, method: 0.2, error: 0.1 },
  api: { no_header: 0.6, private: 0.2, method: 0.15, error: 0.05 },
}

/** The paths most often not answered from a copy, with their share of their reason. */
const PATHS: Record<Kind, [string, NotCached, number][]> = {
  static: [['/', 'miss', 0.3], ['/contact', 'method', 0.9], ['/feed.xml', 'no_header', 0.8], ['/docs/search-index.json', 'miss', 0.2], ['/old-page', 'error', 0.6]],
  next: [['/api/auth/session', 'cookie', 0.7], ['/', 'no_header', 0.35], ['/dashboard', 'private', 0.6], ['/api/cart', 'method', 0.8], ['/products/linen-shirt', 'miss', 0.08], ['/account', 'visitor', 0.9]],
  site: [['/', 'no_header', 0.4], ['/login', 'cookie', 0.8], ['/api/subscribe', 'method', 0.9], ['/blog/launch-week', 'miss', 0.1]],
  api: [['/v1/search', 'no_header', 0.38], ['/v1/users/me', 'private', 0.7], ['/v1/orders', 'method', 0.85], ['/v1/listings', 'no_header', 0.21], ['/v1/health', 'no_header', 0.06]],
}

/** The app's time to first byte, p90, from its own region. */
const APP_MS: Record<Kind, number> = { static: 120, next: 380, site: 300, api: 260 }

/** Great-circle kilometres between two places. */
function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const rad = Math.PI / 180
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2
  return 12_742 * Math.asin(Math.sqrt(h))
}

function window(project: string, range: Range, end: number) {
  const [bucketMs, count] = RANGES[range]
  const kind = kindOf(project)
  const m = MIX[kind]
  const series: CdnPoint[] = Array.from({ length: count }, (_, i) => {
    const t = end - (count - 1 - i) * bucketMs
    const r = fx.rng(`cdn:${project}:${t}:${bucketMs}`)
    const requests = fx.bucketCount(project, t, bucketMs)
    const keepable = requests * m.keepable
    const hits = Math.round(keepable * m.hit * (0.94 + r() * 0.08))
    const misses = Math.round(Math.max(0, keepable - hits))
    const bypasses = Math.max(0, requests - hits - misses)
    const errors = r() < 0.06 ? Math.round(requests * r() * 0.004) : 0
    // A kept copy answers in tens of ms; the app in a few hundred, more after a quiet spell.
    const cached = requests ? Math.round(28 + r() * 26) : null
    const fresh = requests ? Math.round(APP_MS[kind] * (0.85 + r() * 0.3) + (r() < 0.05 ? 500 : 0)) : null
    const ttfbP90 = requests ? (m.keepable > 0.5 ? Math.round((cached ?? 0) * 1.6 + r() * 40) : fresh) : null
    const blocked = Math.round((misses + bypasses) * (PAST_EDGE[kind].firewall ?? 0) * (0.5 + r() * 1.2) + (r() < 0.03 ? requests * 0.02 : 0))
    return { t, requests, errors, ttfbP90, ttfbCachedP90: cached, ttfbFreshP90: fresh, hits, misses, bypasses, blocked }
  })
  const totals: CdnTotals = { requests: 0, errors: 0, ttfbP90: null, ttfbCachedP90: null, ttfbFreshP90: null, hits: 0, misses: 0, bypasses: 0, blocked: 0 }
  for (const p of series) {
    totals.requests += p.requests
    totals.blocked += p.blocked
    totals.errors += p.errors
    totals.hits += p.hits
    totals.misses += p.misses
    totals.bypasses += p.bypasses
  }
  const p90 = (pick: (p: CdnPoint) => number | null) => {
    const v = series.map(pick).filter((x): x is number => x != null).sort((a, b) => a - b)
    return v.length ? v[Math.floor(v.length * 0.9)] : null
  }
  totals.ttfbP90 = p90((p) => p.ttfbP90)
  totals.ttfbCachedP90 = p90((p) => p.ttfbCachedP90)
  totals.ttfbFreshP90 = p90((p) => p.ttfbFreshP90)
  return { bucketMs, series, totals }
}

/** Where a window's requests ended: the edge's hits, then each step's share of the rest. */
function pathOf(kind: Kind, t: CdnTotals): Record<PathStep, number> {
  const past = t.misses + t.bypasses
  const shares = PAST_EDGE[kind]
  const out: Record<PathStep, number> = { edge: t.hits, firewall: 0, rules: 0, files: 0, server: 0, app: 0, other: 0 }
  let left = past
  for (const [step, f] of Object.entries(shares) as [PathStep, number][]) {
    out[step] = step === 'firewall' ? t.blocked : Math.round(past * f)
    left -= out[step]
  }
  if (kind === 'static') out.files += Math.max(0, left)
  else out.app = Math.max(0, left)
  return out
}

function isrWindow(project: string, range: Range, now: number) {
  const split = nx.cacheSplit(project, range, now)
  const series: IsrPoint[] = split.series.map((s) => ({ t: s.t, hits: s.HIT + s.STALE + s.PRERENDER, revalidations: s.REVALIDATED + Math.round(s.STALE * 0.9), misses: s.MISS }))
  const totals: IsrTotals = { hits: 0, revalidations: 0, misses: 0 }
  for (const p of series) {
    totals.hits += p.hits
    totals.revalidations += p.revalidations
    totals.misses += p.misses
  }
  return { series, totals }
}

const ORDER: PathStep[] = ['edge', 'firewall', 'rules', 'files', 'server', 'app', 'other']

/** Whether the sample install has CloudFront in front of its routers. */
const EDGE = false

/**
 * The same traffic with no edge: its hits answered by the routers (a site's from its files,
 * an app's from their cache), the routers' cache the one the figures are about.
 */
function withoutEdge(kind: Kind, o: CdnOverview): CdnOverview {
  const to: PathStep = kind === 'static' || kind === 'site' ? 'files' : 'server'
  const move = (path: CdnOverview['path']) => {
    const out = new Map(path.filter((p) => p.step !== 'edge').map((p) => [p.step, { ...p }]))
    const edge = path.find((p) => p.step === 'edge')
    if (edge) {
      const at = out.get(to) ?? { step: to, requests: 0, before: 0 }
      at.requests += edge.requests
      at.before = (at.before ?? 0) + (edge.before ?? 0)
      out.set(to, at)
    }
    return ORDER.flatMap((s) => out.get(s) ?? [])
  }
  const path = move(o.path)
  const n = (step: PathStep, before?: boolean) => path.find((p) => p.step === step)?.[before ? 'before' : 'requests'] ?? 0
  const all = path.reduce((a, p) => a + p.requests, 0)
  const allBefore = path.reduce((a, p) => a + (p.before ?? 0), 0)
  const servedShare = all ? n('server') / all : 0
  const appShare = all ? n('app') / all : 0
  // Without an edge, a kept answer comes from the routers' region, further than a nearby edge; and
  // where the app answers much, its time is the p90 of all.
  const slower = (v: number | null) => (v == null ? null : Math.round(v * 2.4))
  const all90 = (t: { ttfbCachedP90: number | null; ttfbFreshP90: number | null }) => (appShare > 0.1 ? t.ttfbFreshP90 : slower(t.ttfbCachedP90))
  const series = o.series.map((p) => {
    // The share kept moves a little from bucket to bucket, as a real one does.
    const r = fx.rng(`cdn-server:${p.t}`)
    const hits = Math.round(p.requests * servedShare * (0.92 + r() * 0.16))
    return { ...p, hits, misses: 0, bypasses: Math.max(0, Math.round(p.requests * (servedShare + appShare)) - hits), ttfbP90: all90(p), ttfbCachedP90: slower(p.ttfbCachedP90) }
  })
  const totals = { ...o.totals, hits: n('server'), misses: 0, bypasses: n('app'), ttfbP90: all90(o.totals), ttfbCachedP90: slower(o.totals.ttfbCachedP90) }
  const before = o.before && allBefore ? { ...o.before, hits: n('server', true), misses: 0, bypasses: n('app', true), ttfbP90: all90(o.before), ttfbCachedP90: slower(o.before.ttfbCachedP90) } : o.before
  return { ...o, edge: false, series, totals, before, split: false, beforeSplit: false, path, notCached: null, notCachedPaths: null, edges: null }
}

export function cdnOverview(project: string, range: Range, now: number): CdnOverview {
  const o = withEdge(project, range, now)
  return EDGE ? o : withoutEdge(kindOf(project), o)
}

function withEdge(project: string, range: Range, now: number): CdnOverview {
  const [bucketMs, count] = RANGES[range]
  const end = Math.floor(now / bucketMs) * bucketMs
  const span = bucketMs * count
  const kind = kindOf(project)
  const cur = window(project, range, end)
  const before = window(project, range, end - span)

  const nowPath = pathOf(kind, cur.totals)
  const wasPath = pathOf(kind, before.totals)
  const path = ORDER.filter((s) => nowPath[s] > 0).map((step) => ({ step, requests: nowPath[step], before: wasPath[step] }))

  const bypass = BYPASS[kind]
  const notCached = [
    { reason: 'miss' as NotCached, requests: cur.totals.misses },
    ...(Object.entries(bypass) as [NotCached, number][]).map(([reason, f]) => ({ reason, requests: Math.round(cur.totals.bypasses * f) })),
  ]
    .filter((n) => n.requests > 0)
    .sort((a, b) => b.requests - a.requests)
  const byReason = Object.fromEntries(notCached.map((n) => [n.reason, n.requests]))
  const notCachedPaths = PATHS[kind].map(([path, reason, f]) => ({ path, reason, requests: Math.round((byReason[reason] ?? 0) * f) })).filter((p) => p.requests > 0).sort((a, b) => b.requests - a.requests)

  // Visitors by edge location: nearer ones busier and better kept; the app's answers cross the ocean to Virginia.
  const r = fx.rng(`cdn-edges:${project}`)
  const weights = AUDIENCE.map(([code, w]) => [code, w * (0.6 + r() * 0.8)] as const)
  const sum = weights.reduce((a, [, w]) => a + w, 0)
  const hitShare = cur.totals.requests ? cur.totals.hits / cur.totals.requests : 0
  const home = EDGE_PLACES.IAD
  const edges = weights
    .map(([code, w]) => {
      const requests = Math.round((cur.totals.requests * w) / sum)
      const busy = Math.min(1, (w / sum) * 12)
      const hits = Math.round(requests * Math.min(0.995, hitShare * (0.86 + 0.14 * busy) + (r() - 0.5) * 0.03))
      const place = EDGE_PLACES[code]
      const away = place ? km(place, home) / 70 : 0
      const kept = requests ? hits / requests : 0
      const ttfbP90 = requests ? Math.round(kept >= 0.9 ? 24 + r() * 30 + away * 0.15 : APP_MS[kind] + away) : null
      return { code, requests, hits, ttfbP90 }
    })
    .filter((e) => e.requests > 0)
    .sort((a, b) => b.requests - a.requests)

  const p = fx.getProject(project, now)
  const regions = p?.regions ?? ['us-east-1']
  const ran = nowPath.app
  const functions =
    kind === 'static'
      ? []
      : regions.map((region, i) => ({ region, requests: Math.round(ran * (regions.length === 1 ? 1 : i === 0 ? 0.71 : 0.29 / (regions.length - 1))) })).sort((a, b) => b.requests - a.requests)

  const isr =
    kind === 'next'
      ? (() => {
          const now0 = isrWindow(project, range, now)
          const was = isrWindow(project, range, now - span)
          return { series: now0.series, totals: now0.totals, before: was.totals }
        })()
      : null

  return { range, bucketMs: cur.bucketMs, edge: true, series: cur.series, totals: cur.totals, before: before.totals, split: true, beforeSplit: true, path, notCached, notCachedPaths, edges, functions, functionRegions: regions, isr }
}
