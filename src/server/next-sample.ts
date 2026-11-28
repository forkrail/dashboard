/*
 * The sample's Next.js data (FORKRAIL_DATA=sample): what a deployment's build
 * made, what the routers keep for it, keep-warm and how requests got their
 * worker. Keep-warm settings and purges are held in this server's memory, so
 * the controls can be tried; a restart starts over.
 */

import * as fx from '../lib/data/fixtures.ts'
import type { Range, Target } from '../lib/data/types.ts'
import {
  CACHE_RESULTS,
  KEEP_WARM,
  PATH_TAG,
  type CacheEntry,
  type CacheKind,
  type CacheOp,
  type CachePurge,
  type CacheSplit,
  type CacheStore,
  isKeepWarm,
  keepWarmView,
  type KeepWarm,
  type KeepWarmSetting,
  type KeepWarmState,
  type NextBuild,
  type StartStats,
} from '../lib/next.ts'
import type { ControlResult } from './control.ts'
import { buildOf } from './next-manifest.ts'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

/** What a Next deployment's build made, through the same reader a real manifest goes through. */
export function nextBuild(project: string, _id: string): NextBuild | null {
  const site = fx.nextSite(project)
  return site ? buildOf(site.manifest, site.server) : null
}

/* ── keep-warm ───────────────────────────────────────────────── */

/** Projects that set their own: the shop keeps two, the handbook follows its busiest moment, a test app none; the rest follow the default. */
const keep = new Map<string, KeepWarmSetting>([
  ['marketplace', 2],
  ['handbook', 'auto'],
  ['standin', 0],
])

export function keepWarmOf(project: string): KeepWarm {
  return keepWarmView(keep.get(project) ?? null)
}

/** As the control function's `settings` answers a keep-warm change. */
export function setKeepWarm(project: string, environments: KeepWarmSetting | null): ControlResult {
  if (!fx.getProject(project, Date.now())) return { ok: false, error: `no project ${project}` }
  if (environments !== null && !isKeepWarm(environments)) return { ok: false, error: `keep_warm is at most ${KEEP_WARM.MAX}` }
  if (environments === null) keep.delete(project)
  else keep.set(project, environments)
  return { ok: true, result: { project, keep_warm: keepWarmOf(project) } }
}

/** What the keeper is doing for production now: steady for most, one region paused, one kept by its traffic. */
export function keepWarmState(project: string, now: number): KeepWarmState | null {
  const p = fx.getProject(project, now)
  const k = keepWarmOf(project)
  if (!p || !k.on || p.runtime === 'static') return null
  const production = fx.deploymentsOf(project, now).find((d) => d.current)
  if (!production) return null
  const setting = k.environments ?? k.default
  const live = production.readyAt ?? production.createdAt
  return {
    deployment: production.id,
    regions: p.regions.map((region, i) => {
      const r = fx.rng(`keep:${project}:${region}`)
      // Automatic keeps as many as the region's busiest moment of the last day: a few where most readers are, one in the other.
      const n = setting === 'auto' ? Math.min(KEEP_WARM.MAX, i === 0 ? 3 + Math.floor(r() * 3) : 1) : setting
      const last = now - Math.floor(r() * KEEP_WARM.EVERY_S * 1000)
      // The handbook's readers are all near one region: the other's router hasn't had a request in over a week.
      if (project === 'handbook' && i === 1) return { region, state: 'paused' as const, environments: n, since: null, lastKeepAlive: now - 2 * DAY - 3 * HOUR, lastRequest: now - 9 * DAY - 3 * HOUR, restarted: 0 }
      // A busy region's traffic keeps more environments than the setting asks for.
      const busy = fx.bucketCount(project, now - HOUR, HOUR) * (i === 0 ? 0.72 : 0.28) > 600
      return {
        region,
        state: busy ? ('busy' as const) : ('kept' as const),
        environments: n,
        since: live + Math.floor(r() * 9_000),
        lastKeepAlive: busy ? now - Math.floor((2 + r() * 5) * HOUR) : last,
        lastRequest: now - Math.floor(r() * (busy ? 4_000 : 14 * MIN)),
        restarted: Math.floor((now - live) / (2.2 * HOUR)),
      }
    }),
  }
}

/* ── the cache ───────────────────────────────────────────────── */

const purges = new Map<string, CachePurge[]>()

/** A project's latest purges, newest last, as the routing table keeps them; a few made up to begin with. */
function purgesOf(project: string, now: number): CachePurge[] {
  let list = purges.get(project)
  if (!list) {
    list = fx.nextSite(project)
      ? [
          { op: 'invalidate', tags: ['posts'], at_ms: now - 3 * DAY - 5 * HOUR, by: 'ada' },
          { op: 'invalidate', tags: [`${PATH_TAG}/collections/autumn`], target: 'production', at_ms: now - 26 * HOUR, by: 'maya' },
          { op: 'delete', tags: ['products', 'collections'], target: 'production', deadline_s: 3_600, at_ms: now - 7 * HOUR, by: 'maya' },
          { op: 'invalidate', tags: ['home'], at_ms: now - 38 * MIN, by: 'dashboard' },
        ]
      : []
    purges.set(project, list)
  }
  return list
}

/** One op on a project's cache, applied as crates/cli/src/purge.rs applies it: the latest 50 are kept. */
export function cacheOp(op: CacheOp, actor: string): ControlResult {
  const now = Date.now()
  if (!fx.getProject(op.project, now)) return { ok: false, error: `no project ${op.project}` }
  const list = purgesOf(op.project, now)
  if (op.op === 'list') return { ok: true, result: { project: op.project, purges: list } }
  const purge: CachePurge =
    op.op === 'purge'
      ? { op: 'invalidate', tags: ['*'], ...(op.target ? { target: op.target } : {}), at_ms: now, by: actor }
      : { op: op.op, tags: op.tags, ...(op.target ? { target: op.target } : {}), ...(op.op === 'delete' && op.deadline_s ? { deadline_s: op.deadline_s } : {}), at_ms: now, by: actor }
  list.push(purge)
  list.splice(0, Math.max(0, list.length - 50))
  return { ok: true, result: { project: op.project, purge, purges: list } }
}

/** How many entries one answer lists; the totals count them all. */
export const ENTRIES_LISTED = 1_000

const DATA_KEYS: [string, string[], number, number][] = [
  ['https://cdn.sanity.io/v2025-02-19/data/query/production?query=*[_type=="product"]', ['products'], 900, 184_000],
  ['https://cdn.sanity.io/v2025-02-19/data/query/production?query=*[_type=="collection"]', ['collections'], 3_600, 42_000],
  ['https://cdn.sanity.io/v2025-02-19/data/query/production?query=*[_type=="post"]', ['posts'], 86_400, 310_000],
  ['https://cdn.sanity.io/v2025-02-19/data/query/production?query=*[_type=="settings"][0]', ['home'], 300, 2_400],
  ['https://api.stripe.com/v1/prices?active=true&limit=100', ['prices'], 600, 61_000],
  ['https://api.example-reviews.com/v1/summary', ['reviews'], 1_800, 9_300],
  ['unstable_cache getInventory ["sku"]', ['inventory'], 60, 1_100],
  ['unstable_cache getNavigation []', ['home', 'collections'], 3_600, 5_700],
  ['unstable_cache getStoreHours ["city"]', ['stores'], 86_400, 780],
]

/**
 * What the routers keep for a sample deployment: every path its build made
 * (still the build's own until it's been made again), route handlers'
 * answers, the data cache and `'use cache'` results. Tags purged since an
 * entry was written mark it invalidated, so a purge made here shows.
 */
export function cacheStore(project: string, deployment: string, environment: Target, now: number): CacheStore | null {
  const site = fx.nextSite(project)
  const d = fx.getDeployment(project, deployment, now)
  if (!site || !d || d.status !== 'ready') return null
  const published = d.readyAt ?? d.createdAt
  const marks = purgesOf(project, now).filter((p) => !p.target || p.target === environment)
  const stale = (tags: string[], path: string | null, storedAt: number) =>
    marks.some((p) => p.at_ms > storedAt && p.tags.some((t) => t === '*' || tags.includes(t) || (path !== null && t === `${PATH_TAG}${path}`)))
  const entries: CacheEntry[] = []
  const add = (kind: CacheKind, key: string, path: string | null, tags: string[], bytes: number, revalidateS: number | null) => {
    const r = fx.rng(`entry:${project}:${deployment}:${kind}:${key}`)
    // Timed entries have been made again since the build, somewhere in their window; the rest are the build's.
    const cycles = revalidateS ? Math.floor((now - published) / (revalidateS * 1000)) : 0
    const fromBuild = kind !== 'data' && kind !== 'use-cache' && (cycles === 0 || r() < 0.12)
    const storedAt = fromBuild ? published : Math.max(published, now - Math.floor(r() * (revalidateS ?? 6 * 3600) * 1000 * 1.15))
    entries.push({ id: fx.hash(`${deployment}:${kind}:${key}`).toString(16).padStart(8, '0'), kind, key, path, tags, bytes, storedAt, staleAt: revalidateS ? storedAt + revalidateS * 1000 : null, invalidated: stale(tags, path, storedAt), fromBuild })
  }
  for (const p of site.manifest.prerenders) {
    if (p.kind === 'fallback' || p.kind === 'data') continue
    const own = (p.tags ?? []).filter((t) => !t.startsWith(PATH_TAG))
    const size = fx.hash(`size:${p.pathname}`)
    add(p.kind === 'route' ? 'route' : 'page', p.pathname, p.pathname, own, p.kind === 'route' ? 400 + (size % 9_000) : 18_000 + (size % 140_000), p.revalidate)
  }
  if (site.manifest.nextVersion.startsWith('16')) {
    for (const [key, tags, rev, bytes] of DATA_KEYS) add('data', key, null, tags, bytes, rev)
    for (const [name, tags, rev] of [['getProduct', ['products'], 900], ['getRelated', ['products'], 900], ['getCollection', ['collections'], 3_600], ['getHeader', ['home'], null]] as const) {
      for (let i = 0; i < (name === 'getHeader' ? 1 : 14); i++) add('use-cache', `${name}(${name === 'getHeader' ? '' : `"${['linen-shirt', 'canvas-tote', 'trail-shoe', 'wool-cap', 'field-notes', 'blue-tee', 'rain-shell'][i % 7]}${i >= 7 ? '-autumn' : ''}"`})`, null, [...tags], 900 + (fx.hash(`${name}${i}`) % 22_000), rev)
    }
  } else {
    for (const [key, tags, rev, bytes] of DATA_KEYS.slice(0, 2)) add('data', key.replace('cdn.sanity.io/v2025-02-19/data/query/production', 'cdn.contentful.com/spaces/h4ndb00k/entries'), null, tags.map(() => 'docs'), bytes, rev)
  }
  const totals = { page: { entries: 0, bytes: 0 }, route: { entries: 0, bytes: 0 }, data: { entries: 0, bytes: 0 }, 'use-cache': { entries: 0, bytes: 0 }, image: { entries: 0, bytes: 0 } }
  for (const e of entries) {
    totals[e.kind].entries++
    totals[e.kind].bytes += e.bytes
  }
  entries.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  return { deployment, environment, totals, dataLimitBytes: 256 * 1024 * 1024, entries: entries.slice(0, ENTRIES_LISTED), readAt: now }
}

const RANGES: Record<Range, [number, number]> = { '1h': [MIN, 60], '24h': [HOUR, 24], '7d': [6 * HOUR, 28] }

/** What the cache did with a sample project's requests: nothing for an API, most pages from what's kept for a site. */
export function cacheSplit(project: string, range: Range, now: number): CacheSplit {
  const [bucketMs, count] = RANGES[range]
  const end = Math.floor(now / bucketMs) * bucketMs
  const site = fx.SITES[project]
  const zero = () => ({ HIT: 0, STALE: 0, PRERENDER: 0, REVALIDATED: 0, MISS: 0, BYPASS: 0 })
  const totals = zero()
  const series = Array.from({ length: count }, (_, i) => {
    const t = end - (count - 1 - i) * bucketMs
    const point = { t, ...zero() }
    if (!site) return point
    const r = fx.rng(`cache:${project}:${t}`)
    const n = fx.bucketCount(project, t, bucketMs)
    // Under half its requests are for pages the routers keep; a fifth reach a function that keeps nothing.
    const pages = n * (0.38 + r() * 0.08)
    const other = n * (0.16 + r() * 0.06)
    // A purge shows as a dip: for a while pages are made again instead of served.
    const dip = project === 'marketplace' && now - t < 8 * HOUR && now - t > 6 * HOUR ? 0.35 : 0
    point.HIT = Math.round(pages * (0.86 - dip) * (0.97 + r() * 0.06))
    point.STALE = Math.round(pages * (0.065 + dip * 0.5))
    point.PRERENDER = Math.round(pages * 0.008)
    point.REVALIDATED = Math.round(pages * (0.006 + dip * 0.3))
    point.MISS = Math.round(pages * (0.05 + dip * 0.2) + other * 0.6)
    point.BYPASS = Math.round(other * 0.4)
    for (const k of CACHE_RESULTS) totals[k] += point[k]
    return point
  })
  return { range, bucketMs, recorded: true, series, totals }
}

/* ── how requests got their worker ───────────────────────────── */

/**
 * A sample project's starts over a window. The shop shows what keep-warm and
 * direct handlers do: three days ago its cold starts went from a couple in a
 * hundred function requests, a second or more each, to a few in a thousand at
 * about half the length.
 */
function startsOf(project: string, t: number, bucketMs: number, now: number) {
  const site = fx.SITES[project]
  if (fx.STATIC_SAMPLES.has(project)) return null
  const r = fx.rng(`starts:${project}:${t}`)
  const n = fx.bucketCount(project, t, bucketMs)
  // Only requests a function answered got a worker: all of an API's, about a third of a site's.
  const ran = Math.round(n * (site ? 0.3 + r() * 0.05 : 1))
  const next = !!site?.next
  const kept = next && t >= now - (project === 'marketplace' ? 3 : 5) * DAY
  const coldRate = kept ? 0.0012 + r() * 0.0016 : next ? 0.019 + r() * 0.012 : 0.008 + r() * 0.014
  const cold = Math.round(ran * coldRate)
  const thaw = Math.round(ran * (kept ? 0.05 : 0.09) * (0.8 + r() * 0.4))
  const base = kept ? (project === 'marketplace' ? 610 : 1_180) : next ? 1_720 : site ? 940 : 820 + (fx.hash(`cold:${project}`) % 500)
  const p50 = cold ? Math.round(base * (0.9 + r() * 0.2)) : 0
  return { warm: Math.max(0, ran - cold - thaw), thaw, cold, p50, p95: cold ? Math.round(p50 * (1.35 + r() * 0.4)) : 0, app: Math.round(p50 * 0.52) }
}

export function starts(project: string | undefined, range: Range, now: number): StartStats {
  const [bucketMs, count] = RANGES[range]
  const end = Math.floor(now / bucketMs) * bucketMs
  const projects = project ? [project] : fx.listProjects(now).map((p) => p.name)
  let weighted50 = 0
  let weighted95 = 0
  let app = 0
  const totals = { warm: 0, thaw: 0, cold: 0, coldP50Ms: 0, coldP95Ms: 0 }
  const series = Array.from({ length: count }, (_, i) => {
    const t = end - (count - 1 - i) * bucketMs
    const point = { t, warm: 0, thaw: 0, cold: 0, coldP50Ms: 0, coldP95Ms: 0 }
    let p50 = 0
    let p95 = 0
    for (const p of projects) {
      const s = startsOf(p, t, bucketMs, now)
      if (!s) continue
      point.warm += s.warm
      point.thaw += s.thaw
      point.cold += s.cold
      p50 += s.p50 * s.cold
      p95 += s.p95 * s.cold
      app += s.app * s.cold
    }
    if (point.cold) {
      point.coldP50Ms = Math.round(p50 / point.cold)
      point.coldP95Ms = Math.round(p95 / point.cold)
    }
    totals.warm += point.warm
    totals.thaw += point.thaw
    totals.cold += point.cold
    weighted50 += p50
    weighted95 += p95
    return point
  })
  if (totals.cold) {
    totals.coldP50Ms = Math.round(weighted50 / totals.cold)
    totals.coldP95Ms = Math.round(weighted95 / totals.cold)
  }
  // A new environment serves the request that waited for it: one start a cold request, give or take a hedge.
  const started = Math.round(totals.cold * 1.04)
  return {
    range,
    bucketMs,
    series,
    totals,
    environments: totals.cold ? { started, readyP50Ms: Math.round(totals.coldP50Ms * 0.97), readyP95Ms: Math.round(totals.coldP95Ms * 0.97), appStartMs: Math.round(app / totals.cold) } : { started: 0, readyP50Ms: 0, readyP95Ms: 0, appStartMs: 0 },
  }
}
