/*
 * The sample's two Next.js sites, each as its build's manifest (`next.json`,
 * as crates/cli/src/next.rs writes it), so the pages read them through the
 * same code a real manifest goes through (server/next-manifest.ts):
 *
 * - `marketplace`: Next.js 16.4, App Router with Cache Components, a proxy in
 *   front of its admin and account pages, a few hundred routes, served by
 *   direct handlers.
 * - `handbook`: Next.js 14.2, Pages Router, a middleware with no matcher,
 *   served by Next's own server.
 *
 * Nothing here imports the other fixtures, which import this.
 */

import type { NextServer } from '../next'
import type { Manifest, ManifestFunction, ManifestPrerender } from '../../server/next-manifest'
import type { DeploymentOutline } from './types'

export type NextSite = {
  framework: 'Next.js'
  build: string[]
  outline: DeploymentOutline
  files: [number, number]
  skew: boolean
  pages: string[]
  assets: string
  calls: string[]
  env: string[]
  next: { manifest: Manifest; server: NextServer; warnings: string[] }
}

/** A stable number for a name, so sizes are the same on every load. */
function seed(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
const sized = (name: string, base: number, spread: number) => base + (seed(name) % spread)
const hex8 = (name: string) => seed(name).toString(16).padStart(8, '0')

type FnOptions = { edge?: boolean; maxDuration?: number; memory?: number }

const appPage = (pathname: string, o: FnOptions = {}): ManifestFunction => fn(pathname, `${pathname === '/' ? '' : pathname}/page`, 'appPage', o)
const appRoute = (pathname: string, o: FnOptions = {}): ManifestFunction => fn(pathname, `${pathname}/route`, 'appRoute', o)
const fn = (pathname: string, page: string, kind: ManifestFunction['kind'], o: FnOptions): ManifestFunction => ({
  pathname,
  page,
  kind,
  runtime: o.edge ? 'edge' : 'nodejs',
  ...(o.maxDuration ? { maxDuration: o.maxDuration } : {}),
  ...(o.memory ? { memory: o.memory } : {}),
})

/** Next's own tags for a path: one per layout above it, and the path itself. */
function pathTags(route: string, pathname: string) {
  const parts = route.split('/').filter(Boolean)
  const layouts = ['_N_T_/layout', ...parts.map((_, i) => `_N_T_/${parts.slice(0, i + 1).join('/')}/layout`)]
  return [...layouts, `_N_T_${route}/page`, `_N_T_${pathname}`]
}

const pre = (router: 'app' | 'pages', pathname: string, route: string, kind: ManifestPrerender['kind'], revalidate: number | null, tags: string[] = []): ManifestPrerender => ({
  pathname,
  route,
  router,
  kind,
  revalidate,
  ...(router === 'app' && kind !== 'route' ? { tags: [...tags, ...pathTags(route, pathname)] } : tags.length ? { tags } : {}),
  ...(kind === 'shell' ? { renderingMode: 'PARTIALLY_STATIC' } : {}),
})

const SLUGS = ['linen-shirt', 'canvas-tote', 'trail-shoe', 'wool-cap', 'field-notes', 'blue-tee', 'rain-shell', 'desk-lamp', 'oak-stool', 'travel-mug', 'merino-sock', 'day-pack']
const WORDS = ['autumn', 'winter', 'spring', 'summer', 'outdoor', 'studio', 'travel', 'home', 'office', 'trail', 'city', 'coast']
const names = (n: number, a: string[], b: string[]) => Array.from({ length: n }, (_, i) => `${a[i % a.length]}${i >= a.length ? `-${b[Math.floor(i / a.length) % b.length]}${i >= a.length * b.length ? `-${Math.floor(i / (a.length * b.length))}` : ''}` : ''}`)

/** The static files of a build: hashed chunks and styles under `/_next/static`, and `public/`. */
function staticFiles(name: string, buildId: string, chunks: number, publics: string[], throughFunction: boolean): Manifest['staticFiles'] {
  const out: Manifest['staticFiles'] = []
  for (let i = 0; i < chunks; i++) {
    const kind = i % 9 === 0 ? 'css' : 'js'
    const dir = kind === 'css' ? 'css' : i % 5 === 0 ? 'chunks/app' : 'chunks'
    out.push({ pathname: `/_next/static/${dir}/${hex8(`${name}:${i}`)}${hex8(`${name}#${i}`)}.${kind}`, size: sized(`${name}:${i}`, kind === 'css' ? 6_000 : 9_000, kind === 'css' ? 30_000 : 140_000), router: !throughFunction, server: throughFunction })
  }
  out.push({ pathname: `/_next/static/${buildId}/_buildManifest.js`, size: 1_840, router: !throughFunction, server: throughFunction })
  out.push({ pathname: `/_next/static/${buildId}/_ssgManifest.js`, size: 77, router: !throughFunction, server: throughFunction })
  for (const p of publics) out.push({ pathname: p, size: sized(p, /\.(jpg|png|webp|avif)$/.test(p) ? 40_000 : 600, /\.(jpg|png|webp|avif)$/.test(p) ? 260_000 : 9_000), router: !throughFunction, server: throughFunction || /\.(jpg|png|webp|avif)$/.test(p) })
  return out
}

/** What N1's build writes into a deployment's record of a Next build: the first 200 functions and prerenders (crates/cli/src/next.rs `outline`). */
function outlineOf(m: Manifest): DeploymentOutline {
  return {
    functions: m.functions.slice(0, 200).map((f) => ({ path: f.pathname, routes: [], runtime: f.runtime, memoryMb: f.memory ?? null, maxDurationS: f.maxDuration ?? null, streams: true })),
    prerenders: m.prerenders.slice(0, 200).map((p) => ({ path: p.pathname, expirationS: p.revalidate, group: null, fallback: true, allowQuery: null })),
    middleware: m.middleware ? [{ function: '/_middleware', entry: null, matcher: m.middleware.matchers.map((x) => x.source ?? x.regexp), edge: m.middleware.runtime === 'edge' }] : [],
    images: null,
  }
}

/* ── marketplace: Next.js 16.4, App Router ───────────────────── */

const ADMIN = [
  'orders', 'products', 'customers', 'discounts', 'collections', 'inventory', 'returns', 'shipping', 'taxes', 'reports', 'reviews', 'gift-cards', 'staff', 'webhooks',
  'pages', 'posts', 'menus', 'media', 'redirects', 'channels', 'markets', 'payments', 'payouts', 'subscriptions', 'segments', 'campaigns', 'automations', 'audit-log',
]

function marketplace(): Manifest {
  const buildId = 'q3VwT8mXc1nLr0aKd2ePz'
  const functions: ManifestFunction[] = []
  const prerenders: ManifestPrerender[] = []
  const page = (path: string, revalidate: number | null, tags: string[] = []) => {
    functions.push(appPage(path))
    prerenders.push(pre('app', path, path, 'page', revalidate, tags))
  }
  const many = (route: string, paths: string[], revalidate: number | null, tags: string[], kind: ManifestPrerender['kind'] = 'page') => {
    functions.push(appPage(route))
    for (const p of paths) prerenders.push(pre('app', p, route, kind, revalidate, tags))
  }
  // ○ made once at build.
  for (const p of ['/about', '/careers', '/contact', '/press', '/legal/privacy', '/legal/terms', '/legal/cookies', '/shipping', '/returns', '/size-guide', '/sustainability', '/stores']) page(p, null)
  // ● made at build, then again on a timer or when their tags are revalidated.
  page('/', 300, ['home', 'products'])
  page('/blog', 600, ['posts'])
  page('/collections', 3_600, ['collections'])
  many('/blog/[slug]', names(86, WORDS, SLUGS).map((s) => `/blog/${s}`), 86_400, ['posts'])
  many('/collections/[handle]', names(24, WORDS, SLUGS).map((s) => `/collections/${s}`), 3_600, ['collections', 'products'])
  many('/guides/[topic]', names(18, SLUGS, WORDS).map((s) => `/guides/${s}`), null, ['guides'])
  many('/docs/[...slug]', names(140, WORDS, SLUGS).map((s, i) => `/docs/${['start', 'orders', 'payments', 'shipping', 'accounts'][i % 5]}/${s}`), null, ['docs'])
  many('/stores/[city]', names(32, ['berlin', 'lisbon', 'oslo', 'kyoto', 'austin', 'leeds', 'turin', 'ghent'], WORDS).map((s) => `/stores/${s}`), 86_400, ['stores'])
  many('/lookbook/[season]', names(8, WORDS, SLUGS).map((s) => `/lookbook/${s}`), null, ['lookbook'])
  // ◐ a static shell, the rest rendered per request.
  many('/products/[slug]', names(180, SLUGS, WORDS).map((s) => `/products/${s}`), 900, ['products'], 'shell')
  for (const p of ['/search', '/account', '/cart']) many(p, [p], null, [], 'shell')
  // ƒ rendered per request.
  for (const p of ['/checkout', '/checkout/[step]', '/account/orders', '/account/orders/[id]', '/account/addresses', '/account/settings', '/account/wishlist', '/orders/[id]/track', '/login', '/register', '/reset-password', '/gift-cards/[code]', '/help/[category]/[article]', '/admin']) {
    functions.push(appPage(p))
  }
  for (const s of ADMIN) for (const tail of ['', '/[id]', '/[id]/edit', '/new']) functions.push(appPage(`/admin/${s}${tail}`))
  // Route handlers: three answered from the build, the rest run.
  for (const [p, revalidate] of [['/robots.txt', null], ['/sitemap.xml', 3_600], ['/manifest.webmanifest', null]] as const) {
    functions.push(appRoute(p))
    prerenders.push(pre('app', p, p, 'route', revalidate))
  }
  const handlers: [string, FnOptions?][] = [
    ['/api/cart'], ['/api/cart/items'], ['/api/cart/items/[id]'], ['/api/checkout', { maxDuration: 30 }], ['/api/checkout/confirm', { maxDuration: 30 }],
    ['/api/webhooks/stripe', { maxDuration: 60 }], ['/api/webhooks/sanity', { maxDuration: 60 }], ['/api/revalidate'], ['/api/search'], ['/api/search/suggest', { edge: true }],
    ['/api/geo', { edge: true }], ['/api/newsletter'], ['/api/reviews'], ['/api/reviews/[id]'], ['/api/wishlist'], ['/api/inventory/[sku]'],
    ['/api/export/orders', { maxDuration: 300, memory: 2048 }], ['/api/export/customers', { maxDuration: 300, memory: 2048 }], ['/api/og/[slug]', { edge: true }], ['/api/health'], ['/api/auth/[...nextauth]'],
  ]
  for (const [p, o] of handlers) functions.push(appRoute(p, o))
  for (const s of ADMIN) for (const tail of ['', '/[id]']) functions.push(appRoute(`/api/admin/${s}${tail}`, s === 'reports' ? { maxDuration: 120 } : {}))
  // The shared not-found page's file, listed once for every path that isn't found.
  prerenders.push({ pathname: '/_not-found', route: '/_not-found', router: 'app', kind: 'data', revalidate: null })

  const matcher = (source: string) => ({
    source,
    regexp: `^(?:\\/(_next\\/data\\/[^/]{1,}))?${source.replace('/:path*', '').replace(/\//g, '\\/')}(?:\\/((?:[^\\/#\\?]+?)(?:\\/(?:[^\\/#\\?]+?))*))?(\\.json)?[\\/#\\?]?$`,
    missing: [{ type: 'header', key: 'x-prerender-revalidate' }],
  })
  return {
    format: 1,
    nextVersion: '16.4.6',
    buildId,
    basePath: '',
    middleware: { runtime: 'nodejs', matchers: [matcher('/admin/:path*'), matcher('/account/:path*'), matcher('/api/admin/:path*')] },
    routes: {
      redirects: [{ source: '/:path+/', destination: '/:path+', internal: true }, { source: '/shop', destination: '/collections' }, { source: '/sale', destination: '/collections/autumn' }, { source: '/p/:slug', destination: '/products/:slug' }],
      headers: [{ source: '/(.*)', headers: [{ key: 'x-frame-options', value: 'DENY' }] }, { source: '/api/(.*)', headers: [{ key: 'cache-control', value: 'no-store' }] }],
      rewrites: { beforeFiles: [], afterFiles: [{ source: '/feed.xml', destination: '/api/feed' }], fallback: [] },
    },
    cacheComponents: true,
    functions,
    prerenders,
    images: {
      deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
      imageSizes: [32, 48, 64, 96, 128, 256, 384],
      formats: ['image/avif', 'image/webp'],
      qualities: [75, 90],
      minimumCacheTTL: 14_400,
      remotePatterns: [{ protocol: 'https', hostname: 'cdn.sanity.io', pathname: '/images/**' }, { protocol: 'https', hostname: 'images.example-cdn.com', pathname: '/**' }],
      loader: 'default',
      unoptimized: false,
      dangerouslyAllowSVG: false,
    },
    staticFiles: staticFiles('marketplace', buildId, 396, ['/favicon.ico', '/icon.svg', '/apple-icon.png', '/og.png', '/fonts/inter-var.woff2', ...SLUGS.map((s) => `/images/${s}.jpg`), '/images/hero.avif', '/images/team.webp'], false),
  }
}

/* ── handbook: Next.js 14.2, Pages Router ────────────────────── */

function handbook(): Manifest {
  const buildId = 'Yt5hKb2sQe9wLm4vXc7uA'
  const p = (pathname: string, o: FnOptions = {}) => fn(pathname, pathname, 'page', o)
  const api = (pathname: string, o: FnOptions = {}) => fn(pathname, pathname, 'api', o)
  const docs = names(64, ['install', 'deploy', 'domains', 'env', 'logs', 'limits', 'teams', 'billing'], ['cli', 'api', 'guide', 'faq', 'reference', 'tutorial', 'recipes', 'changes']).map((s, i) => `/docs/${['start', 'platform', 'account'][i % 3]}/${s}`)
  const posts = names(22, WORDS, SLUGS).map((s) => `/blog/${s}`)
  return {
    format: 1,
    nextVersion: '14.2.35',
    buildId,
    basePath: '',
    // No `matcher` in the project: Next's pattern takes every path, its static files included.
    middleware: { runtime: 'edge', matchers: [{ regexp: '^/.*$' }] },
    routes: { redirects: [{ source: '/:path+/', destination: '/:path+', internal: true }, { source: '/handbook', destination: '/docs/start/install' }], headers: [], rewrites: [] },
    functions: [p('/'), p('/pricing'), p('/changelog'), p('/docs/[...slug]'), p('/blog/[slug]'), p('/account'), p('/account/tokens'), p('/login'), api('/api/search'), api('/api/feedback', { maxDuration: 10 }), api('/api/revalidate'), api('/api/og', { edge: true })],
    prerenders: [
      pre('pages', '/', '/', 'page', null),
      pre('pages', '/pricing', '/pricing', 'page', null),
      pre('pages', '/changelog', '/changelog', 'page', 600),
      ...docs.map((d) => pre('pages', d, '/docs/[...slug]', 'page', 3_600)),
      pre('pages', '/docs/[...slug]', '/docs/[...slug]', 'fallback', null),
      ...posts.map((b) => pre('pages', b, '/blog/[slug]', 'page', null)),
      pre('pages', '/blog/[slug]', '/blog/[slug]', 'fallback', null),
      { pathname: '/404', route: '/404', router: 'pages', kind: 'data', revalidate: null },
    ],
    images: { deviceSizes: [640, 750, 828, 1080, 1200, 1920], imageSizes: [16, 32, 48, 64, 96, 128, 256], formats: ['image/webp'], minimumCacheTTL: 60, domains: ['images.ctfassets.net'], remotePatterns: [], loader: 'default', unoptimized: false, dangerouslyAllowSVG: false },
    staticFiles: staticFiles('handbook', buildId, 118, ['/favicon.ico', '/robots.txt', '/logo.svg', '/screens/dashboard.png', '/screens/logs.png'], true),
  }
}

const MARKETPLACE = marketplace()
const HANDBOOK = handbook()

const megabytes = (m: Manifest) => Math.round((m.staticFiles.reduce((n, f) => n + f.size, 0) / 1024 / 1024) * 10) / 10

export const NEXT_SITES: Record<string, NextSite> = {
  marketplace: {
    framework: 'Next.js',
    build: [
      '$ pnpm install --frozen-lockfile',
      'Done in 9.4s using pnpm v10.20.0',
      '$ next build',
      '▲ Next.js 16.4.6 (Turbopack, Cache Components)',
      '  Creating an optimized production build ...',
      '✓ Compiled successfully in 11.8s',
      '✓ Generating static pages using 3 workers (512/512) in 6.2s',
      '  Finalizing page optimization ...',
    ],
    outline: outlineOf(MARKETPLACE),
    files: [MARKETPLACE.staticFiles.length, megabytes(MARKETPLACE)],
    skew: false,
    pages: ['/products/:slug', '/', '/collections/:handle', '/blog/:slug'],
    assets: '/_next/static/:file',
    calls: ['api.stripe.com', 'cdn.sanity.io', 'db.example-postgres.com'],
    env: ['DATABASE_URL', 'STRIPE_SECRET_KEY', 'SANITY_TOKEN', 'NEXT_PUBLIC_SITE_URL', 'AUTH_SECRET'],
    next: {
      manifest: MARKETPLACE,
      server: 'handlers',
      warnings: ["warning: .env.production isn't packaged (forkrail never packages .env files): the build read it, but the running app won't; set what the app reads at run time with `forkrail env add`"],
    },
  },
  handbook: {
    framework: 'Next.js',
    build: ['$ npm ci', 'added 318 packages in 6s', '$ next build', '  ▲ Next.js 14.2.35', '   Creating an optimized production build ...', ' ✓ Compiled successfully', ' ✓ Generating static pages (91/91)', '   Finalizing page optimization ...'],
    outline: outlineOf(HANDBOOK),
    files: [HANDBOOK.staticFiles.length, megabytes(HANDBOOK)],
    skew: false,
    pages: ['/docs/:topic', '/', '/changelog'],
    assets: '/_next/static/:file',
    calls: ['cdn.contentful.com'],
    env: ['CONTENTFUL_TOKEN', 'REVALIDATE_SECRET'],
    next: {
      manifest: HANDBOOK,
      server: 'standalone',
      warnings: [
        'warning: Next.js 14.2.35 optimizes images in its standalone server only when the project installs `sharp` (nextjs.org/docs/messages/sharp-missing-in-production); this one doesn\'t, so /_next/image answers the images as they are. Add `sharp` to the project\'s dependencies',
      ],
    },
  },
}

/** The sample's request routes for each site, the busiest first (as the other sites' specs list theirs). */
export const NEXT_ROUTES: Record<string, string[]> = {
  marketplace: ['/products/:slug', '/_next/static/:file', '/', '/collections/:handle', '/search', '/blog/:slug', '/api/cart', '/cart', '/account/orders', '/api/search/suggest', '/checkout', '/admin/orders'],
  handbook: ['/docs/:topic', '/_next/static/:file', '/', '/changelog', '/api/search', '/pricing', '/account'],
}
