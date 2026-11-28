/*
 * A Next.js build's manifest, read as the pages show it.
 *
 * `forkrail build` leaves `next.json` in a Next build's folder (format 1,
 * crates/cli/src/next.rs `Manifest`; its fields are listed in
 * docs/deploying.md, "Next.js"). `buildOf` turns one into the dashboard's
 * `NextBuild`: its routes grouped the way `next build` prints them, the
 * middleware's matchers, the image settings. Only the fields named in
 * `Manifest` here are read; the rest of the file (the routing lists, every
 * prerender's files) is for the routers.
 *
 * `preview.id` is a secret of the build and is never read here.
 */

import { PATH_TAG, type NextBuild, type NextImages, type NextRoute, type NextRouteKind, type NextServer } from '../lib/next.ts'

/** The manifest's fields the dashboard reads, named as the CLI writes them. */
export type Manifest = {
  format: number
  nextVersion: string
  buildId: string
  basePath: string
  i18n?: { locales?: string[] } | null
  middleware?: { runtime: string; matchers: { source?: string; regexp: string; has?: unknown; missing?: unknown }[] }
  routes?: { redirects?: unknown[]; headers?: unknown[]; rewrites?: unknown }
  cacheComponents?: boolean
  cacheHandler?: boolean
  functions: ManifestFunction[]
  prerenders: ManifestPrerender[]
  images?: Record<string, unknown> | null
  staticFiles: { pathname: string; size: number; router: boolean; server?: boolean }[]
}

export type ManifestFunction = {
  /** `/blog/[slug]`, without the base path. */
  pathname: string
  page: string
  kind: 'page' | 'api' | 'appPage' | 'appRoute'
  runtime: string
  maxDuration?: number
  memory?: number
}

export type ManifestPrerender = {
  pathname: string
  route: string
  router: 'app' | 'pages'
  kind: 'page' | 'route' | 'shell' | 'fallback' | 'data'
  /** Seconds until stale; null never. */
  revalidate: number | null
  tags?: string[]
  renderingMode?: string
}

/** The newest manifest format this dashboard reads: fields are added to a format, never changed in meaning. */
export const FORMAT = 1

/** Example paths kept for a route with parameters. */
const EXAMPLES = 6

const numbers = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : [])
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** `images-manifest.json`'s `images`, as Next wrote it. */
function imagesOf(images: Record<string, unknown> | null | undefined): NextImages | null {
  if (!images) return null
  const remote = (Array.isArray(images.remotePatterns) ? images.remotePatterns : [])
    .map((p) => (p && typeof p === 'object' ? (p as Record<string, unknown>) : {}))
    .filter((p) => typeof p.hostname === 'string')
    .map((p) => `${typeof p.protocol === 'string' ? `${p.protocol.replace(/:$/, '')}://` : ''}${p.hostname}${typeof p.port === 'string' && p.port ? `:${p.port}` : ''}${typeof p.pathname === 'string' ? p.pathname : ''}`)
  return {
    unoptimized: images.unoptimized === true,
    loader: typeof images.loader === 'string' ? images.loader : 'default',
    deviceSizes: numbers(images.deviceSizes),
    imageSizes: numbers(images.imageSizes),
    formats: strings(images.formats),
    qualities: Array.isArray(images.qualities) ? numbers(images.qualities) : null,
    minimumCacheTtlS: typeof images.minimumCacheTTL === 'number' ? images.minimumCacheTTL : null,
    remote: [...remote, ...strings(images.domains)],
    allowSvg: images.dangerouslyAllowSVG === true,
  }
}

/** How many rewrites `routes-manifest.json` lists: a list, or `beforeFiles` / `afterFiles` / `fallback`. */
function rewriteCount(rewrites: unknown): number {
  if (Array.isArray(rewrites)) return rewrites.length
  if (!rewrites || typeof rewrites !== 'object') return 0
  return Object.values(rewrites as Record<string, unknown>).reduce<number>((n, list) => n + (Array.isArray(list) ? list.length : 0), 0)
}

/** Redirects and headers of the project's own: Next adds a few of its own, marked `internal`. */
const own = (list: unknown[] | undefined) => (list ?? []).filter((r) => !(r && typeof r === 'object' && (r as { internal?: unknown }).internal)).length

const hasParams = (route: string) => route.includes('[')

/**
 * A matcher's own `has` or `missing` conditions. Next 16.4 gives every matcher
 * one of its own (`missing` the `x-prerender-revalidate` header, so its own
 * revalidations skip the middleware): that one isn't the project's.
 */
function conditionsOf(list: unknown) {
  if (!Array.isArray(list)) return 0
  return list.filter((c) => !(c && typeof c === 'object' && (c as { key?: unknown }).key === 'x-prerender-revalidate')).length
}

/**
 * The manifest as the pages show it. `server` is which way the deployment
 * runs, which the manifest doesn't say (one build serves both ways): it comes
 * from the deployment's record.
 */
export function buildOf(m: Manifest, server: NextServer | null): NextBuild {
  const routes = new Map<string, NextRoute>()
  const at = (path: string, router: 'app' | 'pages'): NextRoute => {
    let r = routes.get(path)
    if (!r) {
      r = { path, kind: 'dynamic', router, runtime: null, maxDurationS: null, memoryMb: null, paths: 0, examples: [], tags: [], fallback: false }
      routes.set(path, r)
    }
    return r
  }
  for (const f of m.functions) {
    const r = at(f.pathname, f.kind === 'page' || f.kind === 'api' ? 'pages' : 'app')
    r.runtime = f.runtime === 'edge' ? 'edge' : 'nodejs'
    r.maxDurationS = f.maxDuration ?? null
    r.memoryMb = f.memory ?? null
    r.kind = f.kind === 'api' || f.kind === 'appRoute' ? 'handler' : 'dynamic'
  }
  let prerenderedPaths = 0
  for (const p of m.prerenders) {
    // Files without a page of their own in the build's list (a shared 404 page's): nothing of a route.
    if (p.kind === 'data') continue
    const r = at(p.route, p.router)
    if (p.kind === 'fallback') {
      r.fallback = true
      continue
    }
    prerenderedPaths++
    r.paths++
    if (hasParams(p.route) && r.examples.length < EXAMPLES) r.examples.push(p.pathname)
    // The soonest any of its paths goes stale; one made only on demand doesn't shorten a timed one.
    if (r.revalidateS === undefined || r.revalidateS === null) r.revalidateS = p.revalidate
    else if (p.revalidate !== null) r.revalidateS = Math.min(r.revalidateS, p.revalidate)
    for (const tag of p.tags ?? []) if (!tag.startsWith(PATH_TAG) && !r.tags.includes(tag)) r.tags.push(tag)
    const kind: NextRouteKind =
      p.kind === 'shell' || p.renderingMode === 'PARTIALLY_STATIC' ? 'partial' : p.kind === 'route' ? 'handler' : hasParams(p.route) || p.revalidate !== null ? 'prerendered' : 'static'
    // A route's paths agree on what it is, but a shell beats a page (a PPR route lists both).
    if (r.kind !== 'partial') r.kind = kind
  }
  const files = m.staticFiles.filter((f) => f.router || f.server)
  return {
    version: m.nextVersion,
    server,
    buildId: m.buildId,
    basePath: m.basePath,
    cacheComponents: m.cacheComponents === true,
    ownCacheHandler: m.cacheHandler === true,
    locales: strings(m.i18n?.locales),
    middleware: m.middleware
      ? {
          runtime: m.middleware.runtime === 'edge' ? 'edge' : 'nodejs',
          matchers: m.middleware.matchers.map((x) => ({
            source: x.source ?? null,
            regexp: x.regexp,
            conditions: conditionsOf(x.has) + conditionsOf(x.missing),
          })),
        }
      : null,
    routes: [...routes.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
    prerenderedPaths,
    images: imagesOf(m.images),
    staticFiles: { files: files.length, bytes: files.reduce((n, f) => n + f.size, 0), throughFunction: files.filter((f) => f.server && !f.router).length },
    redirects: own(m.routes?.redirects),
    rewrites: rewriteCount(m.routes?.rewrites),
    headers: own(m.routes?.headers),
  }
}

/** A manifest this dashboard can read, or null: another format, or not a manifest at all. */
export function readManifest(value: unknown): Manifest | null {
  const m = value as Manifest | null
  if (!m || typeof m !== 'object' || m.format !== FORMAT || typeof m.nextVersion !== 'string') return null
  if (!Array.isArray(m.functions) || !Array.isArray(m.prerenders) || !Array.isArray(m.staticFiles)) return null
  return m
}
