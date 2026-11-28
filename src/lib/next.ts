/*
 * Next.js on forkrail, as the pages show it: what a deployment's build made
 * (its manifest), what the routers keep for it (Next's shared cache), the
 * environments kept ready for production (keep-warm), and how requests got
 * their worker. The shapes here are the dashboard's; where each is read from
 * is in server/next-manifest.ts, server/state.ts and server/metrics.ts.
 */

import type { Range, Target } from './data/types'

/* ── what a build made ───────────────────────────────────────── */

/**
 * How a route is served, as `next build` groups its own list: made at build
 * and never again (static), made at build and again on a timer or on demand
 * (prerendered), a static shell with the rest rendered per request (partial),
 * rendered per request (dynamic), or a route handler / API route.
 */
export type NextRouteKind = 'static' | 'prerendered' | 'partial' | 'dynamic' | 'handler'

export const ROUTE_KINDS: { value: NextRouteKind; label: string; mark: string; about: string }[] = [
  { value: 'static', label: 'Static', mark: '○', about: 'Made at build and served as it is' },
  { value: 'prerendered', label: 'Prerendered', mark: '●', about: 'Made at build, then again once stale or when revalidated' },
  { value: 'partial', label: 'Partial prerender', mark: '◐', about: 'A static shell served at once, the rest rendered for each request' },
  { value: 'dynamic', label: 'Dynamic', mark: 'ƒ', about: 'Rendered for each request' },
  { value: 'handler', label: 'Route handlers', mark: 'λ', about: 'Route handlers and API routes' },
]

export type NextRoute = {
  /** The route as the project names it: `/blog/[slug]`, without the base path. */
  path: string
  kind: NextRouteKind
  router: 'app' | 'pages'
  /** What runs it; null for a route no request ever runs code for. */
  runtime: 'nodejs' | 'edge' | null
  /** Its own `maxDuration` and memory, where the route or the project's config set them. */
  maxDurationS: number | null
  memoryMb: number | null
  /** Paths made at build: 1 for a route without parameters, more for one with them. */
  paths: number
  /** The first of them, for a route with parameters. */
  examples: string[]
  /** Seconds a page stays fresh; null until it's revalidated on demand; undefined for a route nothing was made of. */
  revalidateS?: number | null
  /** Its cache tags, the app's own (Next's per-path tags left out). */
  tags: string[]
  /** A page from the build is served for paths not made yet. */
  fallback: boolean
}

export type NextMatcher = {
  /** As written in the project (`/dashboard/:path*`); null when Next kept only its pattern. */
  source: string | null
  regexp: string
  /** It also looks at headers, cookies or the query (`has` / `missing`). */
  conditions: number
}

/** `images` in next.config, as the build wrote it down. */
export type NextImages = {
  unoptimized: boolean
  /** `default` is Next's own optimizer; anything else is the project's loader. */
  loader: string
  deviceSizes: number[]
  imageSizes: number[]
  formats: string[]
  qualities: number[] | null
  minimumCacheTtlS: number | null
  /** Where images may come from besides the site itself: `https://cdn.example.com/images/**`. */
  remote: string[]
  allowSvg: boolean
}

/**
 * Which server answers a Next deployment's requests. `standalone`: Next's own
 * server, as under `next start`. `handlers`: forkrail calls each route's
 * entry itself, with no Next server in between, which starts faster (Next
 * 16.2 and later, on the release lines it's verified for).
 */
export type NextServer = 'standalone' | 'handlers'

export const SERVER_WORDS: Record<NextServer, { label: string; about: string }> = {
  standalone: { label: "Next's own server", about: 'Next routes, runs the middleware and renders, as under next start.' },
  handlers: { label: 'Direct handlers', about: "forkrail's own server calls each route's entry, with no Next server in between: a shorter cold start." },
}

export type NextBuild = {
  version: string
  /** Null where the deployment's record doesn't say (see server/next-manifest.ts). */
  server: NextServer | null
  buildId: string
  basePath: string
  /** Cache Components (and with it Partial Prerendering) is on. */
  cacheComponents: boolean
  /** The project names a cache handler of its own, so its pages aren't in forkrail's shared cache. */
  ownCacheHandler: boolean
  locales: string[]
  /** `middleware.ts` (Edge) or `proxy.ts` (Node.js), and the paths it runs on. */
  middleware: { runtime: 'edge' | 'nodejs'; matchers: NextMatcher[] } | null
  routes: NextRoute[]
  /** Every path made at build, over all routes. */
  prerenderedPaths: number
  images: NextImages | null
  /** Its static files, and how many of them the function answers too because the middleware may match them. */
  staticFiles: { files: number; bytes: number; throughFunction: number }
  redirects: number
  rewrites: number
  headers: number
}

/** 60 → "60 s", 3600 → "1 hour", 86400 → "1 day". */
export function spanWords(s: number) {
  const unit = (n: number, u: string) => `${n} ${u}${n === 1 ? '' : 's'}`
  if (s >= 86_400 && s % 86_400 === 0) return unit(s / 86_400, 'day')
  if (s >= 3_600 && s % 3_600 === 0) return unit(s / 3_600, 'hour')
  if (s >= 60 && s % 60 === 0) return unit(s / 60, 'minute')
  return `${s} s`
}

/* ── what the routers keep ───────────────────────────────────── */

/**
 * What an entry of Next's cache is: a page (App Router or Pages Router), a
 * route handler's answer, a `fetch` or `unstable_cache` result (the data
 * cache, kept across deployments), a `'use cache'` result, or an optimized
 * image.
 */
export type CacheKind = 'page' | 'route' | 'data' | 'use-cache' | 'image'

export const CACHE_KINDS: { value: CacheKind; label: string }[] = [
  { value: 'page', label: 'Pages' },
  { value: 'route', label: 'Route handlers' },
  { value: 'data', label: 'Data cache' },
  { value: 'use-cache', label: "'use cache'" },
  { value: 'image', label: 'Images' },
]

export type CacheEntry = {
  /** Its name in the store. */
  id: string
  kind: CacheKind
  /** What it's shown by: a page's path, a fetch's address, a function's name. */
  key: string
  /** The path a purge by path names; none for data entries. */
  path: string | null
  /** The app's tags (Next's per-path ones left out). */
  tags: string[]
  bytes: number
  /** When it was last written (Unix ms). */
  storedAt: number
  /** When it goes stale; null never by time (until revalidated). */
  staleAt: number | null
  /** A tag of it was purged since: served once more while it's made again. */
  invalidated: boolean
  /** It came with the build and hasn't been made again since. */
  fromBuild: boolean
}

/** One scope of the store: a deployment's own entries, or the project and environment's data cache. */
export type CacheStore = {
  /** The deployment whose pages these are. */
  deployment: string
  environment: Target
  /** Counts and sizes of everything held, by kind, whatever `entries` lists. */
  totals: Record<CacheKind, { entries: number; bytes: number }>
  /** The data cache's size limit for a project and environment, in bytes. */
  dataLimitBytes: number
  /** The first `ENTRIES_LISTED` by path. */
  entries: CacheEntry[]
  /** When this was read from the routers. */
  readAt: number
}

/** A purge as the routing table keeps it (crates/common/src/purge.rs `Purge`). */
export type CachePurge = {
  op: 'invalidate' | 'delete'
  tags: string[]
  src_images?: boolean
  target?: string
  deadline_s?: number
  at_ms: number
  by?: string
}

/** What may be asked of a project's cache (crates/cli/src/purge.rs `CacheOp`). */
export type CacheOp =
  | { op: 'list'; project: string }
  | { op: 'invalidate'; project: string; tags: string[]; target?: Target }
  | { op: 'delete'; project: string; tags: string[]; target?: Target; deadline_s?: number }
  | { op: 'purge'; project: string; target?: Target }

export const CACHE_LOOKS: readonly string[] = ['list']

/** Tags in one purge, a tag's length, and a delete's longest deadline (crates/common/src/purge.rs). */
export const MAX_PURGE_TAGS = 16
export const MAX_TAG_BYTES = 256
export const MAX_DEADLINE_S = 31_536_000

/**
 * The tag Next gives everything it makes for a path, which `revalidatePath`
 * marks: purging it is purging the path. (Next's `NEXT_CACHE_IMPLICIT_TAG_ID`.)
 */
export const PATH_TAG = '_N_T_'
export const pathTag = (path: string) => `${PATH_TAG}${path.length > 1 ? path.replace(/\/$/, '') : path}`
/** A tag as a person reads it: a path purge says its path. */
export const tagWords = (tag: string) => (tag === '*' ? 'Everything' : tag.startsWith(PATH_TAG) ? tag.slice(PATH_TAG.length) : tag)

const bytesOf = (s: string) => new TextEncoder().encode(s).length

/** Why a tag can't be purged, or null: the control function's rules, checked before it's asked. */
export function tagProblem(tag: string): string | null {
  if (!tag) return 'A tag, please'
  if (tag.includes(',')) return 'A tag has no comma: commas separate tags'
  if (bytesOf(tag) > MAX_TAG_BYTES) return `A tag is at most ${MAX_TAG_BYTES} bytes`
  return null
}

/** A path as a purge names it, or why it isn't one. */
export function pathProblem(path: string): string | null {
  if (!path.startsWith('/')) return 'A path starts with /'
  if (/[\s,?#]/.test(path)) return 'A path alone: no query, no spaces or commas'
  return tagProblem(pathTag(path))
}

/** A `CacheOp` as sent, checked; throws what's wrong with it. */
export function checkCacheOp(d: unknown): CacheOp {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
  const project = typeof o.project === 'string' && /^[a-z0-9-]{1,40}$/.test(o.project) ? o.project : null
  if (!project) throw new Error('Not a valid project')
  const target = o.target === 'production' || o.target === 'preview' ? o.target : undefined
  if (o.target !== undefined && o.target !== null && !target) throw new Error('target: production or preview')
  if (o.op === 'list') return { op: 'list', project }
  if (o.op === 'purge') return { op: 'purge', project, ...(target ? { target } : {}) }
  if (o.op !== 'invalidate' && o.op !== 'delete') throw new Error('Not something that can be asked of the cache')
  const tags = [...new Set((Array.isArray(o.tags) ? o.tags : []).map((t) => (typeof t === 'string' ? t.trim() : '')).filter(Boolean))]
  if (!tags.length) throw new Error('One tag or path at least')
  if (tags.length > MAX_PURGE_TAGS) throw new Error(`At most ${MAX_PURGE_TAGS} tags or paths at once`)
  for (const t of tags) {
    const problem = tagProblem(t)
    if (problem) throw new Error(`${tagWords(t)}: ${problem}`)
  }
  if (o.op === 'invalidate') return { op: 'invalidate', project, tags, ...(target ? { target } : {}) }
  const deadline = o.deadline_s
  if (deadline !== undefined && deadline !== null && (typeof deadline !== 'number' || !Number.isInteger(deadline) || deadline < 1 || deadline > MAX_DEADLINE_S)) {
    throw new Error(`A deadline is from 1 to ${MAX_DEADLINE_S} seconds`)
  }
  return { op: 'delete', project, tags, ...(target ? { target } : {}), ...(typeof deadline === 'number' ? { deadline_s: deadline } : {}) }
}

/** What the cache did with requests, in the order the chart stacks them (`requests.cache`). */
export const CACHE_RESULTS = ['HIT', 'STALE', 'PRERENDER', 'REVALIDATED', 'MISS', 'BYPASS'] as const
export type CacheResult = (typeof CACHE_RESULTS)[number]

export const CACHE_RESULT_WORDS: Record<CacheResult, { label: string; about: string; color: string }> = {
  HIT: { label: 'Hit', about: 'Served from what was kept', color: 'var(--series)' },
  STALE: { label: 'Stale', about: 'Served from what was kept while it was made again', color: 'var(--tint-teal)' },
  PRERENDER: { label: 'From the build', about: "The build's page, served until one was made", color: 'var(--tint-blue)' },
  REVALIDATED: { label: 'Revalidated', about: 'Made again while the visitor waited', color: 'var(--warning)' },
  MISS: { label: 'Miss', about: 'Nothing kept: the function answered', color: 'var(--baseline)' },
  BYPASS: { label: 'Bypass', about: 'Not for keeping: the function answered', color: 'var(--tint-rose)' },
}

export type CacheSplit = {
  range: Range
  bucketMs: number
  /** False where the request log has no cache column yet: nothing to show, not zero. */
  recorded: boolean
  series: ({ t: number } & Record<CacheResult, number>)[]
  totals: Record<CacheResult, number>
}

/** Of the requests the cache had a say in, the share it answered itself. */
export function servedShare(t: Record<CacheResult, number>) {
  const served = t.HIT + t.STALE + t.PRERENDER
  const all = served + t.MISS + t.REVALIDATED
  return all ? (served / all) * 100 : null
}

/* ── keep-warm ───────────────────────────────────────────────── */

/**
 * How many environments the routers keep ready per region (`keep_warm` in the
 * routing table, crates/common/src/routes.rs `KeepWarm`): a number, 0 for none,
 * or `'auto'`, as many as production had in use at once at its busiest moment
 * of the last day (at least 1, at most `KEEP_WARM.MAX`).
 */
export type KeepWarmSetting = number | 'auto'

/**
 * A project's keep-warm setting (crates/cli/src/warm.rs `KeepView`): the
 * routers keep that many environments ready per region for its production
 * deployment, so a request after a quiet spell doesn't wait for a cold start.
 */
export type KeepWarm = {
  /** Its own setting: environments per region (0 for none) or `'auto'`; null follows the default. */
  environments: KeepWarmSetting | null
  /** What applies when it has none of its own. */
  default: number
  on: boolean
}

/**
 * The routers' own numbers (crates/router/src/keepwarm.rs and
 * crates/common/src/routes.rs): a keep-alive every `EVERY_S`, paused for a
 * deployment nobody has asked for in `UNUSED_AFTER_S`, `MAX` environments a
 * region at most. An install may change the first two on its routers
 * (`FORKRAIL_KEEP_WARM_EVERY_S`, `FORKRAIL_KEEP_WARM_UNUSED_S`), which the
 * dashboard has no way to read. The default is none: keep-warm is off unless a
 * project turns it on.
 */
export const KEEP_WARM = { DEFAULT: 0, MAX: 20, EVERY_S: 120, UNUSED_AFTER_S: 7 * 86_400 } as const

/** Whether a value is a keep-warm setting the routers take: 0 to `KEEP_WARM.MAX`, or `'auto'`. */
export function isKeepWarm(v: unknown): v is KeepWarmSetting {
  return v === 'auto' || (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= KEEP_WARM.MAX)
}

/** A setting as the CLI's `keep_view` shows it: `'auto'` is always on, null follows `fallback`. */
export function keepWarmView(environments: KeepWarmSetting | null, fallback: number = KEEP_WARM.DEFAULT): KeepWarm {
  return { environments, default: fallback, on: environments === 'auto' || (environments ?? fallback) > 0 }
}

/** What the keeper is doing for production in one region, as a router last said. */
export type KeepWarmRegion = {
  region: string
  /** `kept`: environments are being kept ready. `paused`: no request for a long time. `busy`: traffic keeps them, so no keep-alive is needed. */
  state: 'kept' | 'paused' | 'busy'
  environments: number
  /** Since when without a gap (Unix ms); null while paused. */
  since: number | null
  /** The last keep-alive sent, and the last request a visitor made. */
  lastKeepAlive: number | null
  lastRequest: number | null
  /** Environments it found gone and started again since `since`. */
  restarted: number
}

export type KeepWarmState = { deployment: string; regions: KeepWarmRegion[] }

/* ── how requests got their worker ───────────────────────────── */

/**
 * Requests by how they got their worker (`requests.start`): one already
 * running (warm), a ready environment woken for it (a quick start, about 20
 * ms), or a new environment started for it (a cold start), with how long the
 * cold ones waited.
 */
export type StartStats = {
  range: Range
  bucketMs: number
  series: { t: number; warm: number; thaw: number; cold: number; coldP50Ms: number; coldP95Ms: number }[]
  totals: { warm: number; thaw: number; cold: number; coldP50Ms: number; coldP95Ms: number }
  /** Environments started for a request in the window: how long each took to be ready, and how much of that was the app starting. Null where it couldn't be read. */
  environments: { started: number; readyP50Ms: number; readyP95Ms: number; appStartMs: number } | null
}
