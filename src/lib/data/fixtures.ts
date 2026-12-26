/*
 * Sample data, shaped like the real thing and seeded so that the same
 * question gets the same answer: ids, histories and log lines are stable
 * across reloads, and only "now" moves. Names, memory sizes, regions and
 * domains look like a real install's; the numbers are made up. Everything
 * here is replaced by the install's state, its tables and ClickHouse queries.
 */

import type {
  Activity,
  AppLine,
  BuildLine,
  BuildStep,
  DeployHook,
  Deployment,
  DeploymentOutline,
  DeploymentSchedule,
  Domain,
  EnvVar,
  Infrastructure,
  Machine,
  LogRow,
  Member,
  Observability,
  OutgoingCall,
  Project,
  ProjectSummary,
  ProjectUsage,
  Range,
  PagePreview,
  Region,
  RouteStat,
  ScheduleList,
  ScheduleRun,
  SeriesPoint,
  Environment,
  SharedEnvVar,
  SkewSettings,
  StartType,
  StaticAssets,
  Team,
  Usage,
  UsageAloneSlice,
  UsageItem,
  UsageProjectBreakdown,
  UsageQuery,
  UsageSlice,
} from './types'
import { USAGE_ITEMS, daysInCalendarMonthOf, filterUsage, resolveUsageWindow } from '../usage'
import type { EmailConfig, Notification, SesStatus, Webhook, WebhookDelivery } from '../notify'
import { freeAllowances, type AccountUse, type Meter } from '../allowances'
import { T4G } from '../capacity'
import { NEXT_ROUTES, NEXT_SITES, type NextSite } from './next-sites'

/* ── seeded randomness ───────────────────────────────────────── */

export function hash(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

export function rng(seed: number | string) {
  let a = typeof seed === 'string' ? hash(seed) : seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pick = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]
function weighted<T>(r: () => number, xs: readonly (readonly [T, number])[]): T {
  const total = xs.reduce((s, [, w]) => s + w, 0)
  let x = r() * total
  for (const [v, w] of xs) {
    x -= w
    if (x <= 0) return v
  }
  return xs[xs.length - 1][0]
}
const hex = (r: () => number, n: number) =>
  Array.from({ length: n }, () => Math.floor(r() * 16).toString(16)).join('')

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

/* ── projects ────────────────────────────────────────────────── */

type Spec = { name: string; perDay: number; memory: number; maxDuration?: number; site: string; routes: string[]; movedDay: number }

const GENERIC = ['/v1/search', '/v1/items/:id', '/v1/items/lookup', '/v1/autocomplete', '/v1/health']

/** [name, requests per day, memory MB, upstream site, routes?] */
const SPECS: Spec[] = [
  { name: 'listings', perDay: 52_000, memory: 768, site: 'listings.example.org', movedDay: 5, routes: ['/v1/listings', '/v1/listings/:id', '/v1/listings/lookup', '/v1/autocomplete', '/v1/agents', '/v1/agents/:id', '/v1/agents/:id/listings', '/v1/agents/:id/reviews'] },
  { name: 'search', perDay: 31_000, memory: 768, site: 'search.example.org', movedDay: 5, routes: ['/v1/search', '/v1/search/suggest', '/v1/documents/:id', '/v1/documents/batch', '/v1/index', '/v1/facets', '/v1/stats', '/v1/autocomplete'] },
  { name: 'reviews', perDay: 12_400, memory: 256, site: 'reviews.example.org', movedDay: 6, routes: ['/v1/reviews', '/v1/reviews/:id', '/v1/places/:id/reviews', '/v1/places/lookup', '/v1/menus/:id', '/v1/highlights', '/v1/categories'] },
  { name: 'pricing', perDay: 9_100, memory: 768, site: 'pricing.example.org', movedDay: 7, routes: ['/v1/quote', '/v1/quote/:id', '/v1/plans', '/v1/autocomplete', '/v1/estimates', '/v1/regions', '/v1/regions/:id'] },
  { name: 'insights', perDay: 8_200, memory: 768, site: 'insights.example.org', movedDay: 7, routes: ['/v1/reports', '/v1/reports/:id', '/v1/trends', '/v1/autocomplete', '/v1/compare', '/v1/segments/:id'] },
  { name: 'bookings', perDay: 7_300, memory: 384, maxDuration: 10, site: 'bookings.example.org', movedDay: 6, routes: ['/v1/availability', '/v1/bookings/:id', '/v1/bookings/:id/reviews', '/v1/autocomplete', '/v1/experiences/:id', '/v1/categories'] },
  { name: 'rentals', perDay: 6_100, memory: 320, maxDuration: 10, site: 'rentals.example.org', movedDay: 6, routes: ['/v1/rentals', '/v1/sales', '/v1/rentals/:id', '/v1/sales/:id', '/v1/rentals/lookup', '/v1/schools'] },
  { name: 'ratings', perDay: 5_200, memory: 768, site: 'ratings.example.org', movedDay: 7, routes: ['/v1/ratings', '/v1/ratings/:id', '/v1/ratings/lookup', '/v1/autocomplete', '/v1/nearby', '/v1/sources/:id'] },
  { name: 'mortgage', perDay: 4_300, memory: 448, site: 'mortgage.example.org', movedDay: 6, routes: ['/v1/rates', '/v1/rates/:id', '/v1/rates/lookup', '/v1/autocomplete', '/v1/fees/:id', '/v1/calculator'] },
  { name: 'geo', perDay: 4_100, memory: 384, site: 'geo.example.org', movedDay: 6, routes: GENERIC },
  { name: 'catalog', perDay: 3_100, memory: 768, site: 'catalog.example.org', movedDay: 7, routes: GENERIC },
  { name: 'quotes', perDay: 2_600, memory: 768, site: 'quotes.example.org', movedDay: 8, routes: GENERIC },
  { name: 'inventory', perDay: 2_200, memory: 768, site: 'inventory.example.org', movedDay: 7, routes: GENERIC },
  { name: 'weather', perDay: 1_900, memory: 768, site: 'weather.example.org', movedDay: 7, routes: GENERIC },
  { name: 'payments', perDay: 1_700, memory: 768, site: 'payments.example.org', movedDay: 8, routes: GENERIC },
  { name: 'reports', perDay: 1_500, memory: 768, maxDuration: 60, site: 'reports.example.org', movedDay: 8, routes: GENERIC },
  { name: 'calendar', perDay: 1_400, memory: 768, site: 'calendar.example.org', movedDay: 7, routes: GENERIC },
  { name: 'leads', perDay: 1_300, memory: 768, site: 'leads.example.org', movedDay: 7, routes: GENERIC },
  { name: 'billing', perDay: 1_250, memory: 768, site: 'billing.example.org', movedDay: 8, routes: GENERIC },
  { name: 'events', perDay: 1_100, memory: 768, site: 'events.example.org', movedDay: 8, routes: GENERIC },
  { name: 'media', perDay: 980, memory: 768, site: 'media.example.org', movedDay: 8, routes: GENERIC },
  { name: 'shipping', perDay: 940, memory: 768, site: 'shipping.example.org', movedDay: 8, routes: GENERIC },
  { name: 'translate', perDay: 900, memory: 768, site: 'translate.example.org', movedDay: 8, routes: GENERIC },
  { name: 'forms', perDay: 860, memory: 768, site: 'forms.example.org', movedDay: 8, routes: GENERIC },
  { name: 'alerts', perDay: 790, memory: 768, site: 'alerts.example.org', movedDay: 8, routes: GENERIC },
  { name: 'feeds', perDay: 720, memory: 768, site: 'feeds.example.org', movedDay: 8, routes: GENERIC },
  { name: 'exports', perDay: 650, memory: 768, site: 'exports.example.org', movedDay: 8, routes: GENERIC },
  { name: 'chat', perDay: 600, memory: 768, site: 'chat.example.org', movedDay: 8, routes: GENERIC },
  { name: 'stats', perDay: 540, memory: 768, site: 'stats.example.org', movedDay: 8, routes: GENERIC },
  { name: 'tickets', perDay: 480, memory: 768, site: 'tickets.example.org', movedDay: 8, routes: GENERIC },
  { name: 'travel', perDay: 460, memory: 768, site: 'travel.example.org', movedDay: 8, routes: ['/v1/search', '/v1/hotels/:id', '/v1/hotels/:id/reviews', '/v1/autocomplete'] },
  { name: 'places', perDay: 420, memory: 768, site: 'places.example.org', movedDay: 8, routes: ['/v1/search', '/v1/hotels/:id', '/v1/restaurants/:id', '/v1/reviews'] },
  { name: 'flights', perDay: 380, memory: 768, site: 'flights.example.org', movedDay: 8, routes: ['/v1/search', '/v1/flights/:id', '/v1/fares', '/v1/autocomplete'] },
  { name: 'market', perDay: 330, memory: 768, site: 'market.example.org', movedDay: 8, routes: ['/v1/search', '/v1/items/:id', '/v1/price-history', '/v1/performance'] },
  { name: 'auctions', perDay: 290, memory: 768, site: 'auctions.example.org', movedDay: 8, routes: GENERIC },
]

const MEMORY: Record<string, number> = { reviews: 256, rentals: 320, bookings: 384, geo: 384, mortgage: 448 }

const TEST_SPECS: Spec[] = [
  { name: 'pyapp', perDay: 140, memory: 512, site: 'httpbin.org', movedDay: 3, routes: ['/sleep', '/cpu', '/work', '/heap', '/log', '/ip'] },
  { name: 'nodeapp', perDay: 120, memory: 512, site: 'httpbin.org', movedDay: 3, routes: ['/sleep', '/cpu', '/work', '/stream', '/log', '/ip'] },
  { name: 'listings-v', perDay: 90, memory: 768, site: 'listings-v.example.org', movedDay: 4, routes: ['/v1/listings', '/v1/listings/:id', '/v1/autocomplete'] },
  { name: 'standin', perDay: 40, memory: 256, site: 'example.com', movedDay: 4, routes: ['/', '/health'] },
  // A Vite site with no function: its files are served by the routers.
  { name: 'docs', perDay: 300, memory: 0, site: 'docs.example.com', movedDay: 9, routes: ['/', '/guide/install', '/assets/index-4f1a.js', '/old-docs/:page', '/blog/:slug'] },
]

/** Sample projects that are websites with no function. */
export const STATIC_SAMPLES = new Set(['docs'])
/** The sample project with "Auto-assign custom domains" off. */
export const STAGED_SAMPLE = 'pricing'

/**
 * Sites built with frameworks, as forkrail deploys them: the framework's own
 * adapter writes its output, which becomes several functions in one Lambda,
 * prerendered pages the routers keep, images resized on demand, middleware.
 */
/** Where the sample sites' pages ask for resized images (the routers answer it, as the path frameworks write). */
const IMAGE_PATH = '/_next/image'

const SITE_SPECS: Spec[] = [
  { name: 'storefront', perDay: 18_000, memory: 1024, site: 'shop.example.com', movedDay: 4, routes: ['/products/:slug', '/_app/immutable/:file', IMAGE_PATH, '/_serverFn/e2206f06a91c47d3b0f5e8c2d61a7b94', '/', '/products', '/cart', '/blog', '/api/checkout'] },
  { name: 'journal', perDay: 9_500, memory: 640, site: 'journal.example.com', movedDay: 5, routes: ['/posts/:slug', '/_astro/:file', IMAGE_PATH, '/', '/tags/:tag', '/about', '/api/subscribe'] },
  { name: 'outfitters', perDay: 6_200, memory: 768, site: 'outfitters.example.com', movedDay: 6, routes: ['/products/:id', '/_nuxt/:file', IMAGE_PATH, '/', '/collections/:handle', '/api/cart'] },
  { name: 'console', perDay: 4_800, memory: 640, site: 'console.example.com', movedDay: 7, routes: ['/dashboard', '/assets/:file', '/dashboard/:team', '/api/reports', '/', '/settings', '/login'] },
  { name: 'atlas', perDay: 3_400, memory: 2048, site: 'atlas.example.com', movedDay: 8, routes: ['/places/:id', '/assets/:file', '/', '/search', '/places/:id.data', '/api/export'] },
  // Next.js: an App Router shop on direct handlers, and a Pages Router handbook on Next's own server (next-sites.ts).
  { name: 'marketplace', perDay: 26_000, memory: 1024, site: 'market.example.com', movedDay: 10, routes: NEXT_ROUTES.marketplace },
  { name: 'handbook', perDay: 2_900, memory: 1024, site: 'handbook.example.com', movedDay: 11, routes: NEXT_ROUTES.handbook },
]

type SiteSample = {
  framework: string
  /** How the build ran and what its adapter wrote, for the build log. */
  build: string[]
  outline: DeploymentOutline
  /** Its static files: how many, and MB. */
  files: [number, number]
  /** Built with skew protection on. */
  skew: boolean
  /** Its pages the routers keep (ISR), by route. */
  pages: string[]
  /** Its static files' routes. */
  assets: string
  /** Where its functions call out to. */
  calls: string[]
  env: string[]
  /** A Next.js site: its build's manifest, which server runs it, and what its build warned of. */
  next?: NextSite['next']
}

const node = (path: string, routes: string[], o: { memoryMb?: number; maxDurationS?: number; streams?: boolean; runtime?: string } = {}) => ({
  path,
  routes,
  runtime: o.runtime ?? 'nodejs24.x',
  memoryMb: o.memoryMb ?? null,
  maxDurationS: o.maxDurationS ?? null,
  streams: o.streams ?? true,
})

export const SITES: Record<string, SiteSample> = {
  storefront: {
    framework: 'SvelteKit',
    build: ['$ npm ci', 'added 186 packages in 5s', '$ vite build', 'vite v7.2.2 building SSR bundle for production...', '✓ 412 modules transformed.', '> Writing the build output', '✔ done'],
    outline: {
      functions: [
        node('/![-]/0', [
          '/',
          '/__data.json',
          '/api/cron',
          '/api/hello',
          '/api/stock',
          '/cart',
          '/cart/__data.json',
          '/form',
          '/form/__data.json',
          '/headers',
          '/products',
          '/products/__data.json',
          '/search',
          '/search/__data.json',
        ]),
        node('/![-]/1', ['/api/checkout', '/api/export'], { memoryMb: 1024, maxDurationS: 30 }),
        node('/![-]/2', ['/blog', '/products/[slug]', '/products/[slug]/__data.json'], { streams: false }),
        node('/![-]/catchall', []),
      ],
      prerenders: [
        { path: '/blog', expirationS: null, group: 2, fallback: true, allowQuery: ['__pathname'] },
        { path: '/products/[slug]', expirationS: 60, group: 1, fallback: false, allowQuery: ['__pathname', 'variant'] },
        { path: '/products/[slug]/__data.json', expirationS: 60, group: 1, fallback: false, allowQuery: ['__pathname', 'variant'] },
      ],
      middleware: [],
      images: { sizes: [640, 1080, 1920], formats: ['image/avif', 'image/webp'] },
    },
    files: [214, 6.8],
    skew: true,
    pages: ['/products/:slug', '/blog'],
    assets: '/_app/immutable/:file',
    calls: ['api.stripe.com', 'cdn.sanity.io'],
    env: ['STRIPE_SECRET_KEY', 'PUBLIC_STORE_ID', 'SANITY_TOKEN'],
  },
  journal: {
    framework: 'Astro',
    build: ['$ npm ci', 'added 341 packages in 7s', '$ astro build', '[build] Bundling the server function', '[build] 64 page(s) built in 6.21s', '[build] Complete!'],
    outline: {
      functions: [node('/_render', ['/about', '/api/subscribe', '/tags/[tag]']), node('/_isr', [])],
      prerenders: [{ path: '/_isr', expirationS: 300, group: 1, fallback: false, allowQuery: ['x_astro_path'] }],
      middleware: [],
      images: { sizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840], formats: ['image/webp'] },
    },
    files: [388, 14.2],
    skew: true,
    pages: ['/posts/:slug', '/'],
    assets: '/_astro/:file',
    calls: ['cdn.sanity.io'],
    env: ['SANITY_TOKEN', 'NEWSLETTER_API_KEY'],
  },
  outfitters: {
    framework: 'Nuxt',
    build: ['$ npm ci', 'added 702 packages in 11s', '$ nuxt build', 'Nuxt 4.6.4 with Nitro 2.13.6', '✔ Server built in 3.84s', '[nitro] ✔ Generated the build output'],
    outline: {
      functions: [node('/__fallback', ['/__fallback-isr', '/collections/[handle]-isr', '/index-isr'])],
      prerenders: [
        { path: '/collections/[handle]-isr', expirationS: 3_600, group: 1, fallback: false, allowQuery: ['__isr_route'] },
        { path: '/index-isr', expirationS: null, group: 2, fallback: false, allowQuery: ['__isr_route'] },
      ],
      middleware: [],
      images: { sizes: [320, 640, 768, 1024, 1280, 1536], formats: ['image/webp'] },
    },
    files: [146, 4.9],
    skew: true,
    pages: ['/', '/collections/:handle'],
    assets: '/_nuxt/:file',
    calls: ['api.shopify.com'],
    env: ['NUXT_SHOPIFY_TOKEN', 'NUXT_PUBLIC_STORE'],
  },
  console: {
    framework: 'TanStack Start',
    build: ['$ npm ci', 'added 418 packages in 6s', '$ vite build', 'vite v7.2.2 building for production...', '✓ 1,204 modules transformed.', '[nitro] ✔ Generated the build output'],
    outline: {
      functions: [node('/__server', [])],
      prerenders: [],
      middleware: [{ function: '/middleware', entry: 'middleware.ts', matcher: ['/dashboard/:path*', '/api/:path*'], edge: false }],
      images: null,
    },
    files: [92, 2.4],
    skew: false,
    pages: [],
    assets: '/assets/:file',
    calls: ['api.github.com', 'db.example-postgres.com'],
    env: ['DATABASE_URL', 'SESSION_SECRET', 'GITHUB_TOKEN'],
  },
  atlas: {
    framework: 'React Router',
    build: ['$ npm ci', 'added 287 packages in 5s', '$ react-router build', 'vite v7.2.2 building for production...', '✓ built in 4.02s', 'Bundling 2 functions, one per route config'],
    outline: {
      functions: [
        node('/_server', ['/', '/places/[id]', '/places/[id].data', '/search']),
        node('/_server-export', ['/api/export'], { memoryMb: 2048, maxDurationS: 120 }),
      ],
      prerenders: [],
      middleware: [{ function: '/_middleware', entry: null, matcher: ['/search'], edge: true }],
      images: null,
    },
    files: [118, 3.6],
    skew: true,
    pages: [],
    assets: '/assets/:file',
    calls: ['api.mapbox.com', 'tiles.example-maps.com'],
    env: ['MAPBOX_TOKEN', 'EXPORT_BUCKET'],
  },
  ...NEXT_SITES,
}

/** The sample's Next.js sites, by project: their manifests and how each runs. */
export const nextSite = (project: string) => SITES[project]?.next ?? null

/** What a sample site's deployments record of their vercel.json. */
export const SAMPLE_CONFIG: Record<string, unknown> = {
  docs: {
    cleanUrls: true,
    trailingSlash: false,
    redirects: [
      { source: '/old-docs/:page', destination: '/guide/:page', permanent: true },
      { source: '/beta', has: [{ type: 'cookie', key: 'beta', value: '1' }], destination: '/guide/beta', permanent: false },
    ],
    rewrites: [{ source: '/blog/:slug', destination: '/post' }, { source: '/(.*)', destination: '/index.html' }],
    headers: [{ source: '/assets/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] }],
  },
}

/** What a sample site's function starts: a Build Output's functions, or Next's entry (crates/cli/src/next.rs `ENTRY`). */
const siteEntry = (project: string) => (SITES[project]?.next ? '.forkrail/next.mjs' : '.forkrail/functions.mjs')

const ALL_SPECS = [...SPECS, ...SITE_SPECS, ...TEST_SPECS]
const specOf = (name: string) => ALL_SPECS.find((s) => s.name === name)

/** Midnight UTC of 2026-11-01, the month's first day: histories hang off it. */
function monthStart(now: number) {
  const d = new Date(now)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)
}

/** The sample's renamed projects, id → the name they're shown by, so a display name can be seen without an install. */
export const SAMPLE_TITLES: Record<string, string> = { reviews: 'reviews-api' }

function projectOf(spec: Spec, now: number, isTest: boolean): Project {
  const memory = MEMORY[spec.name] ?? spec.memory
  const deployments = deploymentsOf(spec.name, now)
  const prod = deployments.find((d) => d.current)!
  const runtime = STATIC_SAMPLES.has(spec.name) ? 'static' : spec.name === 'nodeapp' || SITES[spec.name] ? 'nodejs24.x' : 'python3.13'
  return {
    name: spec.name,
    ...(SAMPLE_TITLES[spec.name] ? { title: SAMPLE_TITLES[spec.name] } : {}),
    kind: isTest ? 'test' : 'api',
    runtime,
    entry: SITES[spec.name] ? siteEntry(spec.name) : runtime === 'nodejs24.x' ? 'server.mjs' : runtime === 'static' ? '' : 'api/main.py',
    domains: spec.name === 'docs' ? ['example.com'] : SITES[spec.name] ? [spec.site] : isTest ? [] : spec.name === 'reviews' ? ['reviews.forkrail.com'] : [`${spec.name}.acme.dev`],
    memoryMb: memory,
    maxDurationS: spec.maxDuration ?? 300,
    concurrent: true,
    regions: isTest ? ['us-east-1'] : ['us-east-1', 'us-west-1'],
    production: prod.id,
    autoAssignDomains: spec.name !== STAGED_SAMPLE,
    createdAt: monthStart(now) + (spec.movedDay - 1) * DAY + 9 * HOUR,
    host: `${spec.name}.forkrail.com`,
    origin: isTest ? `test-apps/${spec.name === 'nodeapp' ? 'node-http' : 'python-fastapi'}` : SITES[spec.name] ? `../sites/${spec.name}` : `../apps/${spec.name}`,
    // The site deploys from its repository, so its domains can follow a branch.
    ...(spec.name === 'docs'
      ? { git: { repo: 'maya/docs', repoId: 9003, branch: 'main', root: null, workspace: false, private: false, connectedAt: monthStart(now) + (spec.movedDay - 1) * DAY + 10 * HOUR, connectedBy: 'maya' } }
      : {}),
  }
}

export function listProjects(now: number): Project[] {
  return [...SPECS.map((s) => projectOf(s, now, false)), ...SITE_SPECS.map((s) => projectOf(s, now, false)), ...TEST_SPECS.map((s) => projectOf(s, now, true))]
}

export function getProject(name: string, now: number): Project | null {
  const spec = specOf(name)
  if (!spec) return null
  return projectOf(spec, now, TEST_SPECS.includes(spec))
}

/* ── deployments ─────────────────────────────────────────────── */

const MACHINE = "Maya's MacBook Pro"

const COMMITS = [
  'Retry the search once when the upstream stalls',
  'Return 404 for listings that were removed',
  'Cache agent details for ten minutes',
  'Fix pagination past page 20',
  'Add lookup by URL',
  'Send gzip for large responses',
  'Raise the upstream timeout to 10 s',
  'Parse the new price history format',
  'Drop the unused proxy pool',
]

/**
 * A believable history: a first preview, a few fixes, the move to production
 * on the day the API moved, small changes after, and today's runtime-only
 * redeploy (`--same-source`). A few projects have a preview building now.
 */
export function deploymentsOf(project: string, now: number): Deployment[] {
  const spec = specOf(project)
  if (!spec) return []
  const r = rng(`deploys:${project}`)
  const isTest = TEST_SPECS.includes(spec)
  const memory = MEMORY[spec.name] ?? spec.memory
  const start = monthStart(now) + (spec.movedDay - 2) * DAY + (9 + Math.floor(r() * 8)) * HOUR
  const out: Deployment[] = []
  let t = start
  let vEast = 1 + Math.floor(r() * 3)
  let vWest = 0
  const plan: { target: 'production' | 'preview'; status: Deployment['status']; cmd: string; error?: string; promote?: boolean; redeploy?: boolean }[] = []

  plan.push({ target: 'preview', status: 'error', cmd: 'forkrail deploy', error: pick(r, SITES[project] ? SITE_ERRORS : ERRORS) })
  plan.push({ target: 'preview', status: 'ready', cmd: 'forkrail deploy' })
  if (r() < 0.6) plan.push({ target: 'preview', status: 'ready', cmd: 'forkrail deploy --memory 768' })
  plan.push({ target: 'production', status: 'ready', cmd: 'forkrail promote', promote: true })
  const extra = 1 + Math.floor(r() * 4)
  for (let i = 0; i < extra; i++) {
    const roll = r()
    if (roll < 0.25) plan.push({ target: 'preview', status: 'ready', cmd: 'forkrail deploy' })
    else if (roll < 0.35) plan.push({ target: 'preview', status: 'canceled', cmd: 'forkrail deploy' })
    else if (roll < 0.45) {
      plan.push({ target: 'preview', status: 'ready', cmd: 'forkrail deploy' })
      plan.push({ target: 'production', status: 'ready', cmd: 'forkrail promote', promote: true })
    } else plan.push({ target: 'production', status: 'ready', cmd: 'forkrail deploy --prod' })
  }
  const sameSource = !isTest
  if (sameSource) plan.push({ target: 'production', status: 'ready', cmd: project === 'listings' ? 'forkrail deploy --prod --same-source --memory 768' : 'forkrail deploy --prod --same-source' })
  const buildingNow = ['listings', 'pricing', 'pyapp'].includes(project)
  if (buildingNow) plan.push({ target: 'preview', status: 'building', cmd: 'forkrail deploy' })
  // Redeploys of builder-built previews, which build again from their kept source: one done, one building.
  if (project === 'marketplace') {
    plan.push({ target: 'preview', status: 'ready', cmd: 'forkrail redeploy', redeploy: true })
    plan.push({ target: 'preview', status: 'building', cmd: 'forkrail redeploy', redeploy: true })
  }

  const span = Math.max(HOUR, now - start - 40 * MIN)
  const sameSourceAt = Math.min(now - (2 + r() * 5) * HOUR, monthStart(now) + 8 * DAY + 15 * HOUR + Math.floor(r() * 90) * MIN)
  let lastPreview: Deployment | null = null
  plan.forEach((p, i) => {
    const isLast = i === plan.length - 1
    // A preview that's always somewhere in its build: it starts again every
    // 150 s, so watching the page shows it run, finish and start over.
    if (p.status === 'building') t = now - ((now + hash(project)) % BUILD_CYCLE)
    else if (p.cmd.includes('--same-source')) t = Math.max(t + 10 * MIN, sameSourceAt)
    else t = Math.min(t + (span / plan.length) * (0.4 + r() * 0.9), now - 3 * HOUR)
    const dr = rng(`dep:${project}:${i}`)
    const id = hex(dr, 8)
    const ready = p.status === 'ready'
    if (ready) {
      vEast += 1
      if (!isTest) vWest += 1
    }
    const d: Deployment = {
      id,
      project,
      target: p.target,
      status: p.status,
      current: false,
      createdAt: Math.round(t),
      readyAt: null,
      creator: 'maya',
      source: {
        kind: p.cmd.includes('--same-source') ? 'same-source' : 'cli',
        command: p.cmd,
        packageSha: hex(dr, 12),
        machine: MACHINE,
      },
      runtime: STATIC_SAMPLES.has(project) ? 'static' : project === 'nodeapp' || SITES[project] ? 'nodejs24.x' : 'python3.13',
      entry: STATIC_SAMPLES.has(project) ? '' : SITES[project] ? siteEntry(project) : project === 'nodeapp' ? 'server.mjs' : 'api/main.py',
      memoryMb: p.cmd.includes('--memory 768') ? 768 : memory,
      maxDurationS: spec.maxDuration ?? 300,
      concurrent: true,
      versions: ready ? (isTest ? { 'us-east-1': String(vEast) } : { 'us-east-1': String(vEast), 'us-west-1': String(vWest) }) : {},
      packageBytes: Math.round((9 + dr() * 22) * 1024 * 1024),
      promotedFrom: p.promote && lastPreview ? lastPreview.id : null,
      error: p.error ?? null,
      url: `${project}-${id}.forkrail.com`,
      // Two projects in three have their repository connected, to show both kinds of card.
      ...(hash(`git:${project}`) % 3 ? { git: { repo: `maya/${project}`, branch: p.target === 'production' ? 'main' : 'fix', sha: hex(dr, 7), message: pick(dr, COMMITS) } } : {}),
    }
    const siteOf = SITES[project]
    if (siteOf) {
      d.framework = siteOf.framework
      d.outline = siteOf.outline
      d.functions = siteOf.outline.functions.map((f) => f.path)
      d.images = !!siteOf.outline.images
      if (siteOf.skew) d.skewProtection = true
      d.staticFiles = { files: siteOf.files[0] + Math.floor(dr() * 6), bytes: Math.round((siteOf.files[1] + dr() * 0.4) * 1024 * 1024) }
      d.routing = true
      if (siteOf.next) {
        // Its static files are the manifest's, exactly; its record names the Next that built it and the server it runs.
        d.staticFiles = { files: siteOf.files[0], bytes: Math.round(siteOf.files[1] * 1024 * 1024) }
        d.next = { version: siteOf.next.manifest.nextVersion, server: siteOf.next.server }
      }
    }
    if (STATIC_SAMPLES.has(project)) {
      d.framework = 'Vite'
      d.staticFiles = { files: 38 + Math.floor(dr() * 10), bytes: Math.round((1.2 + dr()) * 1024 * 1024) }
      d.routing = true
      d.versions = {}
      d.packageBytes = 0
    }
    if (p.promote && lastPreview) {
      // A promotion reuses the preview's package and versions.
      d.source = { ...lastPreview.source, command: 'forkrail promote' }
      d.versions = lastPreview.versions
      d.packageBytes = lastPreview.packageBytes
      d.memoryMb = lastPreview.memoryMb
    }
    if (p.redeploy) {
      const of = [...out].reverse().find((x) => x.target === p.target && x.status === 'ready' && !x.redeployOf)
      // Asked for in the dashboard, as next-swr's a80f3bbe was: no command of its own.
      if (of) d.redeployOf = of.id
      d.source = { ...d.source, command: '' }
      d.remote = true
      d.rebuilds = true
      d.via = 'dashboard'
    }
    const total = buildTotal(d)
    if (ready) d.readyAt = d.createdAt + total
    if (p.status === 'error') d.readyAt = d.createdAt + Math.round(total * 0.35)
    // The demo preview builds, sits ready for 20 s, then starts again.
    if (p.status === 'building') d.createdAt = now - ((now + hash(project)) % (total + 20_000))
    if (p.status === 'building' && now - d.createdAt >= total) {
      d.status = 'ready'
      d.readyAt = d.createdAt + total
      d.versions = { 'us-east-1': String(vEast + 1), ...(isTest ? {} : { 'us-west-1': String(vWest + 1) }) }
    }
    if (p.target === 'preview' && ready && !p.redeploy) lastPreview = d
    out.push(d)
    void isLast
  })
  // One project has "Auto-assign custom domains" off: its newest production deployment waits for Promote.
  const readyProd = out.filter((d) => d.target === 'production' && d.status === 'ready')
  const waiting = project === STAGED_SAMPLE && readyProd.length > 1 ? readyProd[readyProd.length - 1] : null
  const prod = [...readyProd].reverse().find((d) => d !== waiting)
  if (prod) prod.current = true
  if (waiting) waiting.staged = true
  out.sort((a, b) => b.createdAt - a.createdAt)
  // The site's newest ready preview was asked for by its nightly deploy hook.
  const hooked = project === 'docs' ? out.find((d) => d.target === 'preview' && d.status === 'ready') : undefined
  if (hooked) {
    hooked.via = 'hook'
    hooked.deployHook = { id: SAMPLE_HOOKS[1].id, name: SAMPLE_HOOKS[1].name }
    hooked.source = { ...hooked.source, command: '', machine: '' }
    if (hooked.git) hooked.git = { ...hooked.git, branch: SAMPLE_HOOKS[1].branch }
  }
  return out
}

/** What a site's build can stop at. */
const SITE_ERRORS = [
  'build: `vite build` exited with 1: [vite]: Rollup failed to resolve import "$lib/server/stripe" from "src/routes/cart/+page.server.ts"',
  "build: the Build Output's function /api/legacy runs on `python3.12`; forkrail runs a Build Output's Node and Edge functions",
  'install: npm ci: package-lock.json is out of date with package.json (npm install to update it)',
]

const ERRORS = [
  'pip: no wheel for lzstring==1.0.4 on manylinux_2_34_aarch64 (only sdists); add it to the allow-list or pin 1.0.3',
  'vercel.json: "rewrites" is not supported yet (milestone 8)',
  'app did not listen within 9 s: uvicorn still importing api/main.py',
  'requirements.txt: curl_cffi 0.16.0 dropped okhttp4; pin curl_cffi==0.15.0',
]

export function getDeployment(project: string, id: string, now: number): Deployment | null {
  return deploymentsOf(project, now).find((d) => d.id === id) ?? null
}

const BUILD_CYCLE = 150_000
const isTestProject = (name: string) => TEST_SPECS.some((s) => s.name === name)

/** The steps a deployment goes through, with how long each takes (0: skipped). */
function stepPlan(d: Deployment): { name: string; ms: number }[] {
  const r = rng(`build:${d.id}`)
  // A redeploy built again from its kept source, in the builder: forkrail's own steps
  // (crates/cli/src/buildlog.rs), as its log has them.
  if (d.redeployOf && d.remote) {
    const own: [string, number][] = [
      ['Preparing', 900 + r() * 900],
      ['Installing dependencies', 4_000 + r() * 4_000],
      ['Building', 18_000 + r() * 12_000],
      ['Packaging', 2_500 + r() * 2_000],
      ['Publishing', 7_000 + r() * 5_000],
    ]
    return own.map(([name, ms]) => ({ name, ms: Math.round(ms) }))
  }
  const promote = d.source.command === 'forkrail promote'
  const same = d.source.kind === 'same-source'
  // A static site builds with its framework and has no function to publish.
  const steps: [string, number][] = SITES[d.project] ? [
    ['Read vercel.json', 40 + r() * 80],
    ['Install and build', same || promote ? 0 : 14_000 + r() * 16_000],
    [SITES[d.project].next ? 'Read the build' : 'Import Build Output', promote ? 0 : 500 + r() * 900],
    ['Package', promote ? 0 : 1_800 + r() * 2_500],
    ['Upload', promote ? 0 : 1_400 + r() * 2_400],
    ['Publish version', promote ? 0 : 4_000 + r() * 5_000],
  ] : STATIC_SAMPLES.has(d.project) ? [
    ['Read vercel.json', 40 + r() * 80],
    ['Install and build', same || promote ? 0 : 6_000 + r() * 9_000],
    ['Static files', promote ? 0 : 600 + r() * 1_400],
    ['Upload', promote ? 0 : 900 + r() * 1_800],
  ] : [
    ['Read vercel.json', 40 + r() * 80],
    ['Install requirements', same || promote ? 0 : 9_000 + r() * 14_000],
    ['Package', promote ? 0 : 2_500 + r() * 4_000],
    ['Upload', promote ? 0 : 1_200 + r() * 2_500],
    ['Publish version', promote ? 0 : 4_000 + r() * 6_000],
  ]
  if (!isTestProject(d.project)) steps.push(['Replicate to us-west-1', promote ? 0 : 3_000 + r() * 4_000])
  steps.push(['Route', 400 + r() * 900])
  return steps.map(([name, ms]) => ({ name, ms: Math.round(ms) }))
}

function buildTotal(d: Deployment) {
  return stepPlan(d).reduce((a, s) => a + s.ms, 0)
}

/** Which step a failed deployment stopped at. */
function failedStep(d: Deployment) {
  if (d.status !== 'error') return -1
  if (d.error?.startsWith('vercel.json')) return 0
  if (d.error?.startsWith("build: the Build Output")) return 2
  if (d.error?.startsWith('app did not')) return 4
  return 1
}

export function buildOf(d: Deployment, now: number): { steps: BuildStep[]; lines: BuildLine[]; elapsedMs: number } {
  const plan = stepPlan(d)
  const starts: number[] = []
  plan.reduce((acc, s, i) => ((starts[i] = acc), acc + s.ms), 0)
  const total = plan.reduce((a, s) => a + s.ms, 0)
  const failAt = failedStep(d)
  const elapsed =
    d.status === 'building' ? now - d.createdAt
    : d.status === 'canceled' ? starts[2] + plan[2].ms * 0.4
    : failAt >= 0 ? starts[failAt] + Math.max(plan[failAt].ms, 60) * 0.8
    : total

  const steps: BuildStep[] = plan.map((s, i) => {
    const begin = starts[i]
    const end = begin + s.ms
    if (s.ms === 0 && (elapsed >= begin || d.status !== 'building')) return { name: s.name, status: 'skipped', ms: null }
    if (failAt === i || (d.status === 'canceled' && i === 2)) return { name: s.name, status: 'failed', ms: Math.round(elapsed - begin) }
    if (elapsed >= end) return { name: s.name, status: 'done', ms: s.ms }
    if (elapsed >= begin && d.status === 'building') return { name: s.name, status: 'running', ms: Math.round(elapsed - begin) }
    return { name: s.name, status: 'waiting', ms: null }
  })

  // Each line belongs to a step and appears a fraction of the way through it.
  const r = rng(`lines:${d.id}`)
  const raw: [number, number, string, BuildLine['level']][] = []
  const at = (step: number, frac: number, text: string, level: BuildLine['level'] = 'info') => raw.push([step, frac, text, level])
  const promote = d.source.command === 'forkrail promote'
  at(0, 0, d.source.command ? `$ ${d.source.command}` : d.redeployOf ? `Redeploy of ${d.redeployOf}, from the dashboard` : '$ forkrail deploy', 'muted')
  at(0, 0.1, `forkrail 0.9.0 on ${d.source.machine}: ${d.project}, ${d.target}`, 'muted')
  if (d.redeployOf && d.remote) {
    // Built again in the builder: its lines under forkrail's own steps.
    at(0, 0.4, "Building in forkrail's builder: 4096 MB, linux aarch64, Node 24.22.3, Python 3.13.18")
    at(0, 0.8, `source: ${(1 + r() * 3).toFixed(1)} MB, read in 0.3 s`)
    at(1, 0.1, '$ pnpm install --frozen-lockfile', 'muted')
    at(1, 0.9, `Done in ${(3 + r() * 3).toFixed(1)}s using pnpm v10.20.0`, 'muted')
    const lines = SITES[d.project]?.build ?? ['$ npm run build']
    lines.forEach((line, i) => at(2, 0.05 + (i / lines.length) * 0.85, line, 'muted'))
    at(3, 0.3, `Package: ${(d.packageBytes / 1024 / 1024).toFixed(1)} MB zip, ${d.memoryMb} MB for its functions`)
    at(4, 0.1, `Publishing forkrail-app-${d.project} in us-east-1`)
    at(4, 0.5, `Version ${d.versions['us-east-1'] ?? 'next'} is live in us-east-1`)
  } else if (promote) {
    at(0, 0.6, `Promoting ${d.promotedFrom}: no build, its Lambda versions as they are`)
  } else if (SITES[d.project]) {
    const site = SITES[d.project]
    const o = site.outline
    at(0, 0.8, site.next ? `framework: Next.js ${site.next.manifest.nextVersion}, from package.json; its own build, read through forkrail's adapter` : `framework: ${site.framework}, from package.json; its adapter writes the build output`)
    if (failAt === 0) at(0, 0.9, `Error: ${d.error}`, 'error')
    if (d.source.kind === 'same-source') {
      at(1, 0, 'Same files as production: reusing its build')
    } else {
      site.build.forEach((line, i) => at(1, 0.05 + (i / site.build.length) * 0.85, line, line.startsWith('$') ? 'muted' : 'muted'))
      if (failAt === 1) at(1, 0.95, `Error: ${d.error}`, 'error')
    }
    const named = o.functions.reduce((a, f) => a + 1 + f.routes.length, 0)
    if (site.next) {
      // A Next build: what its manifest lists, how it will run, and what the build warned of.
      const m = site.next.manifest
      at(2, 0.2, `Next.js ${m.nextVersion}: ${m.functions.length} routes that run code, ${m.prerenders.length} paths made at build, ${m.staticFiles.length} static files`)
      if (m.middleware) at(2, 0.4, `${m.middleware.runtime === 'edge' ? 'middleware' : 'proxy'}: ${m.middleware.matchers.map((x) => x.source ?? 'every path').join(', ')}`)
      at(2, 0.6, site.next.server === 'handlers' ? "server: direct handlers (each route's entry called by forkrail, no Next server in between)" : "server: Next's own (.next/standalone)")
      site.next.warnings.forEach((w, i) => at(2, 0.7 + i * 0.05, w, 'warn'))
    } else {
      at(2, 0.2, `${site.framework}'s Build Output: ${o.functions.length} ${o.functions.length === 1 ? 'function' : 'functions'} (${named} names), ${12 + o.prerenders.length * 3} routes`)
      if (o.prerenders.length) at(2, 0.4, `prerendered pages: ${o.prerenders.map((p) => `${p.path} (${p.expirationS ? `${p.expirationS} s` : 'on demand'})`).join(', ')}`)
      if (o.images) at(2, 0.6, `image optimization: widths ${o.images.sizes.join(', ')}, ${o.images.formats.join(', ')}`)
      for (const m of o.middleware) at(2, 0.7, `Routing Middleware: ${m.entry ?? m.function} on ${m.matcher?.join(', ') ?? 'every path'}`)
    }
    if (site.skew) at(2, 0.8, 'skew protection: on (FORKRAIL_SKEW_PROTECTION_ENABLED=1)')
    if (failAt === 2) at(2, 0.9, `Error: ${d.error}`, 'error')
    at(3, 0.3, `Package: ${(d.packageBytes / 1024 / 1024).toFixed(1)} MB zip, ${d.memoryMb} MB for its functions (the most any asks for)`)
    if (d.status === 'canceled') at(3, 0.39, 'Canceled by maya', 'warn')
    at(4, 0.2, `static files: ${d.staticFiles?.files ?? 0} uploaded, and the routing program`)
    at(5, 0.1, `Publishing forkrail-app-${d.project} in us-east-1`)
    at(5, 0.95, `Version ${d.versions['us-east-1'] ?? 'next'} is live in us-east-1`)
    if (!isTestProject(d.project)) at(6, 0.9, `Version ${d.versions['us-west-1'] ?? 'next'} is live in us-west-1`)
  } else if (STATIC_SAMPLES.has(d.project)) {
    at(0, 0.8, 'vercel.json: cleanUrls, 3 redirects, 1 rewrite; framework Vite, output dist')
    if (failAt === 0) at(0, 0.9, `Error: ${d.error}`, 'error')
    if (d.source.kind === 'same-source') {
      at(1, 0, 'Same files as production: reusing its build')
    } else {
      at(1, 0, '$ npm ci', 'muted')
      at(1, 0.3, 'added 212 packages in 4s', 'muted')
      at(1, 0.4, '$ vite build', 'muted')
      at(1, 0.6, 'vite v7.2.2 building for production...', 'muted')
      at(1, 0.8, '✓ 38 modules transformed.', 'muted')
      if (failAt === 1) at(1, 0.85, `Error: ${d.error}`, 'error')
      else at(1, 0.95, '✓ built in 1.84s', 'muted')
    }
    at(2, 0.3, `static files: 24 (${(d.packageBytes / 1024 / 1024).toFixed(1)} MB), manifest ${d.source.packageSha.slice(0, 12)}`)
    at(2, 0.8, 'routing rules: 9 (cleanUrls, redirects, rewrites)')
    if (d.status === 'canceled') at(2, 0.39, 'Canceled by maya', 'warn')
    at(3, 0.2, 'static files: 24 objects uploaded')
    at(3, 0.9, `routing rules: in us-east-1${isTestProject(d.project) ? '' : ', us-west-1'}`)
    if (!isTestProject(d.project)) at(4, 0.9, 'Static files and rules are in us-west-1')
  } else {
    at(0, 0.8, `vercel.json: memory ${d.memoryMb} MB, maxDuration ${d.maxDurationS} s, concurrent compute`)
    if (failAt === 0) at(0, 0.9, `Error: ${d.error}`, 'error')
    if (d.source.kind === 'same-source') {
      at(1, 0, 'Same files and settings as production: reusing its requirements, new runtime only')
    } else {
      at(1, 0, 'Resolving 14 requirements for Python 3.13, manylinux 2.17 to 2.34, aarch64')
      PKGS.forEach(([p, v], i) => at(1, 0.05 + (i / PKGS.length) * 0.6 + r() * 0.04, `  ${p} ${v}`, 'muted'))
      if (failAt === 1) at(1, 0.75, `Error: ${d.error}`, 'error')
      else at(1, 0.8, 'Compiling bytecode: 412 files')
    }
    at(2, 0.1, `Package: ${(d.packageBytes / 1024 / 1024).toFixed(1)} MB zip, sha256 ${d.source.packageSha}`)
    if (d.status === 'canceled') at(2, 0.39, 'Canceled by maya', 'warn')
    at(3, 0.1, `Uploading to s3://forkrail-artifacts-us-east-1/${d.project}/${d.source.packageSha}.zip`)
    at(4, 0.05, `Publishing forkrail-app-${d.project} in us-east-1`)
    at(4, 0.6, 'Smoke test: a fresh worker starts the app and answers GET /')
    if (failAt === 4) at(4, 0.79, `Error: ${d.error}`, 'error')
    else at(4, 0.95, `Version ${d.versions['us-east-1'] ?? 'next'} is live in us-east-1, app listening after ${(0.6 + r() * 0.5).toFixed(2)} s`)
    if (!isTestProject(d.project)) at(5, 0.9, `Version ${d.versions['us-west-1'] ?? 'next'} is live in us-west-1`)
  }
  const routeStep = plan.length - 1
  at(routeStep, 0.2, `Routing ${d.url}`)
  if (d.target === 'production') {
    const p = getProject(d.project, now)
    at(routeStep, 0.7, `Production now answers on ${[...(p?.domains ?? []), `${d.project}.forkrail.com`].join(', ')}`)
  }
  at(routeStep, 1, `Ready in ${(total / 1000).toFixed(1)} s`)

  const lines = raw
    .map(([step, frac, text, level]) => ({ t: Math.round(starts[step] + plan[step].ms * frac), text, level }))
    .filter((l) => l.t <= elapsed)
  return { steps, lines, elapsedMs: Math.round(Math.min(elapsed, total)) }
}

const PKGS: [string, string][] = [
  ['fastapi', '0.121.1'],
  ['uvicorn', '0.38.0'],
  ['starlette', '0.49.3'],
  ['pydantic', '2.12.4'],
  ['httpx', '0.28.1'],
  ['curl_cffi', '0.15.0'],
  ['orjson', '3.11.4'],
  ['selectolax', '0.4.0'],
]

/* ── traffic ─────────────────────────────────────────────────── */

/** A day's shape: quiet at 07:00 UTC, busiest around 17:00 UTC (US afternoon). */
function diurnal(t: number) {
  const h = new Date(t).getUTCHours() + new Date(t).getUTCMinutes() / 60
  return 0.55 + 0.45 * Math.sin(((h - 11) / 24) * 2 * Math.PI) + 0.08
}

function rateAt(project: string, t: number): number {
  const spec = specOf(project)
  if (!spec) return 0
  const p = getProjectStart(project, t)
  if (t < p) return 0
  return (spec.perDay / DAY) * diurnal(t)
}

function getProjectStart(project: string, now: number) {
  const spec = specOf(project)!
  return monthStart(now) + (spec.movedDay - 1) * DAY
}

/** How many requests a sample project had in the `ms` from `from`: the same answer every time. */
export function bucketCount(project: string, from: number, ms: number) {
  const r = rng(`n:${project}:${from}:${ms}`)
  const mean = rateAt(project, from + ms / 2) * ms
  return Math.max(0, Math.round(mean * (0.85 + r() * 0.3)))
}

const errRate = (project: string) => 0.0004 + ((hash(`e:${project}`) % 100) / 100) * 0.004
const clientErrRate = (project: string) => 0.008 + (hash(`c:${project}`) % 100) / 100 / 20
const baseMs = (project: string) => 140 + (hash(`l:${project}`) % 420)

export function summaries(now: number): ProjectSummary[] {
  return listProjects(now).map((project) => {
    const deployments = deploymentsOf(project.name, now)
    const hourStart = Math.floor(now / HOUR) * HOUR
    const spark = Array.from({ length: 24 }, (_, i) => bucketCount(project.name, hourStart - (23 - i) * HOUR, HOUR))
    const requests24h = spark.reduce((a, b) => a + b, 0)
    return {
      project,
      deployment: deployments.find((d) => d.current)!,
      requests24h,
      errors24h: Math.round(requests24h * errRate(project.name)),
      p95Ms: Math.round(baseMs(project.name) * 2.4),
      spark,
      building: deployments.find((d) => d.status === 'building') ?? null,
    }
  })
}

const COUNTRIES: [string, string, string, number][] = [
  ['US', 'Ashburn', 'Amazon.com, Inc.', 38],
  ['US', 'New York', 'Comcast Cable', 12],
  ['GB', 'London', 'British Telecommunications', 9],
  ['IN', 'Mumbai', 'Reliance Jio', 7],
  ['DE', 'Frankfurt am Main', 'Hetzner Online GmbH', 7],
  ['CA', 'Toronto', 'Rogers Communications', 5],
  ['AU', 'Sydney', 'Telstra', 4],
  ['NL', 'Amsterdam', 'DigitalOcean, LLC', 4],
  ['SG', 'Singapore', 'Google LLC', 3],
  ['FR', 'Paris', 'OVH SAS', 3],
  ['AE', 'Dubai', 'Emirates Telecommunications', 2],
  ['BR', 'São Paulo', 'Claro S.A.', 2],
]

const AGENTS = ['python-requests/2.32.3', 'PostmanRuntime/7.43.0', 'axios/1.7.9', 'node-fetch/3.3.2', 'curl/8.7.1', 'n8n/1.84.0', 'Go-http-client/2.0', 'okhttp/4.12.0']

function startOf(r: () => number): StartType {
  return weighted(r, [['warm', 88], ['thaw', 10], ['cold', 2]] as const)
}

const currentIds = new Map<string, string>()
/** The production deployment's id; the history doesn't depend on "now" past the building preview. */
function currentId(project: string, now: number) {
  let id = currentIds.get(project)
  if (!id) {
    id = deploymentsOf(project, now).find((d) => d.current)?.id ?? ''
    currentIds.set(project, id)
  }
  return id
}

const BROWSERS = [
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0',
  'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
  'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
]
const IMAGES = ['hero.jpg', 'blue-tee.jpg', 'canvas-tote.png', 'trail-shoe.jpg', 'cover-autumn.jpg', 'team.webp']

/** The deployment production ran before this one: what a page loaded earlier still names (skew protection). */
const previousIds = new Map<string, string>()
function previousId(project: string, now: number) {
  let id = previousIds.get(project)
  if (id === undefined) {
    const prod = deploymentsOf(project, now).filter((d) => d.target === 'production' && d.status === 'ready')
    id = prod.find((d) => !d.current && d.createdAt < (prod.find((x) => x.current)?.createdAt ?? 0))?.id ?? ''
    previousIds.set(project, id)
  }
  return id
}

/**
 * A request to one of the framework sites: its static files, resized images,
 * pages the routers keep, its functions' answers, middleware on the paths it
 * matches, and now and then a page loaded before the last deployment, pinned
 * to the one it came from.
 */
function makeSiteRow(project: string, site: SiteSample, t: number, seed: string, now: number): LogRow {
  const spec = specOf(project)!
  const r = rng(seed)
  const route = weighted(r, spec.routes.map((x, i) => [x, spec.routes.length - i] as const))
  const [country, city, asOrg] = weighted(r, COUNTRIES.map((c) => [c, c[3]] as const))
  const region: Region = r() < 0.72 ? 'us-east-1' : 'us-west-1'
  const slug = pick(r, ['blue-tee', 'canvas-tote', 'trail-shoe', 'linen-shirt', 'wool-cap', 'field-notes'])
  const path = route.replace(':slug', slug).replace(':id', String(100 + Math.floor(r() * 900))).replace(':handle', pick(r, ['summer', 'outdoor', 'new'])).replace(':tag', pick(r, ['travel', 'notes', 'design'])).replace(':topic', `${pick(r, ['start', 'platform', 'account'])}/${pick(r, ['install', 'deploy', 'domains', 'env', 'logs'])}`).replace(':team', pick(r, ['acme', 'umbrella', 'initech'])).replace(':file', `${pick(r, ['entry', 'app', 'chunk', 'index'])}.${hex(r, 8)}.${pick(r, ['js', 'css'])}`)
  const base = {
    id: hex(r, 16),
    time: Math.round(t),
    project,
    deployment: currentId(project, now),
    environment: 'production' as const,
    method: 'GET',
    host: spec.site,
    path,
    query: '',
    route,
    region,
    routerRegion: region,
    country,
    city,
    asOrg,
    agent: pick(r, BROWSERS),
    attempts: 1,
    start: 'warm' as const,
    appLines: [] as AppLine[],
    outgoing: [] as OutgoingCall[],
  }
  // What the router answers itself has no function, so no function region (as the access log has it).
  const quick = (ms: number) => ({ totalMs: ms, workerMs: 0, queueMs: 0, ttfbMs: Math.max(1, ms - 1), cpuMs: null, memMb: null, region: '' as Region })
  // Static files: the routers answer from their memory or the region's bucket.
  if (route === site.assets) {
    return { ...base, ...quick(Math.round(1 + r() * 5)), status: 200, outcome: 'static', bytesOut: Math.round(4_000 + r() * 120_000) }
  }
  // Images: resized once by the optimizer, then served from what's kept.
  if (route === IMAGE_PATH) {
    const roll = r()
    const outcome = roll < 0.8 ? 'image_hit' : roll < 0.93 ? 'image_miss' : roll < 0.98 ? 'image_stale' : 'image_refused'
    const width = pick(r, site.outline.images?.sizes ?? [640])
    const ms = outcome === 'image_miss' ? Math.round(140 + r() * 380) : Math.round(2 + r() * 7)
    return {
      ...base,
      ...quick(ms),
      query: `?url=${encodeURIComponent(`/images/${pick(r, IMAGES)}`)}&w=${width}&q=${pick(r, [75, 75, 80])}`,
      status: outcome === 'image_refused' ? 400 : 200,
      outcome,
      bytesOut: outcome === 'image_refused' ? 140 : Math.round(width * (14 + r() * 40)),
    }
  }
  const page = site.pages.includes(route)
  // Middleware runs before anything else on the paths it matches.
  const mw = site.outline.middleware.find((m) => !m.matcher || m.matcher.some((x) => route.startsWith(x.replace('/:path*', ''))))
  let middleware: string | undefined
  let middlewareMs: number | null = null
  if (mw) {
    const m = r()
    middleware = m < 0.9 ? 'next' : m < 0.96 ? 'redirect' : m < 0.995 ? 'rewrite' : 'timeout'
    middlewareMs = Math.round(2 + r() * 11)
  }
  // A page loaded before the last deployment names the one it came from.
  const k = r()
  const skew = site.skew ? (k < 0.035 ? 'pinned' : k < 0.045 ? 'document' : k < 0.048 ? 'expired' : undefined) : undefined
  const deployment = skew === 'pinned' ? previousId(project, now) || base.deployment : base.deployment
  if (middleware === 'redirect') {
    return { ...base, ...quick(Math.round(middlewareMs! + 2 + r() * 4)), deployment, status: 307, outcome: 'redirect', bytesOut: 0, middleware, middlewareMs }
  }
  // A page the routers keep: from memory or disk, made again behind a stale one.
  if (page) {
    const c = r()
    const cache = c < 0.86 ? 'HIT' : c < 0.93 ? 'STALE' : c < 0.94 ? 'PRERENDER' : c < 0.995 ? 'MISS' : 'REVALIDATED'
    if (cache !== 'MISS' && cache !== 'REVALIDATED') {
      return { ...base, ...quick(Math.round(2 + r() * 10)), deployment, status: 200, outcome: 'cache', cache, bytesOut: Math.round(9_000 + r() * 60_000), ...(skew ? { skew } : {}) }
    }
  }
  const status = r() < 0.004 ? 500 : r() < 0.02 ? 404 : 200
  const start = startOf(r)
  const startMs = start === 'cold' ? 700 + r() * 900 : start === 'thaw' ? 15 + r() * 15 : 0
  const outgoing: OutgoingCall[] = []
  let at = startMs + 2 + r() * 4
  if (r() < 0.7) {
    const ms = Math.round(30 + r() * 160)
    outgoing.push({ at: Math.round(at), method: route.startsWith('/api/') ? 'POST' : 'GET', host: pick(r, site.calls), path: pick(r, ['/v1/query', '/graphql', '/v1/products', '/v1/payment_intents']), status: 200, ms, bytes: Math.round(2_000 + r() * 40_000) })
    at += ms + 1
  }
  const workerMs = Math.round(at + 4 + r() * 40 - startMs)
  const queueMs = Math.round(startMs + r() * 2)
  const totalMs = workerMs + queueMs + (middlewareMs ?? 0) + Math.round(1 + r() * 3)
  const appLines: AppLine[] = []
  if (status >= 500) appLines.push({ at: Math.round(at), stream: 'stderr', line: `Error: fetch failed: ${outgoing[0]?.host ?? 'upstream'} answered 503\n    at load (src/routes${route}/+page.server.ts:14:11)` })
  else if (route.startsWith('/api/') && r() < 0.6) appLines.push({ at: Math.round(at), stream: 'stdout', line: `${route} ${JSON.stringify({ ok: true, items: 1 + Math.floor(r() * 4) })}` })
  return {
    ...base,
    deployment,
    method: route.startsWith('/api/') ? 'POST' : 'GET',
    totalMs,
    workerMs,
    queueMs,
    ttfbMs: Math.max(1, totalMs - Math.round(r() * 20)),
    status,
    outcome: status >= 500 ? 'app_error' : 'ok',
    // A function's answer the cache looked at and didn't keep; a kept page made now.
    cache: page ? (r() < 0.9 ? 'MISS' : 'REVALIDATED') : route.startsWith('/api/') ? 'BYPASS' : 'MISS',
    bytesOut: Math.round(3_000 + r() * 80_000),
    start,
    cpuMs: Math.round((6 + r() * 30) * 10) / 10,
    memMb: Math.round(80 + r() * 90),
    appLines,
    outgoing,
    ...(middleware ? { middleware, middlewareMs } : {}),
    ...(skew ? { skew } : {}),
  }
}

function makeRow(project: string, t: number, seed: string, now: number): LogRow {
  const site = SITES[project]
  if (site) return makeSiteRow(project, site, t, seed, now)
  const spec = specOf(project)!
  const r = rng(seed)
  const route = weighted(r, spec.routes.map((x, i) => [x, spec.routes.length - i] as const))
  const [country, city, asOrg] = weighted(r, COUNTRIES.map((c) => [c, c[3]] as const))
  const roll = r()
  const status =
    roll < errRate(project) ? pick(r, [500, 502, 504, 500])
    : roll < errRate(project) + clientErrRate(project) ? pick(r, [400, 404, 422, 429, 403])
    : 200
  const start = startOf(r)
  const startMs = start === 'cold' ? 900 + r() * 1200 : start === 'thaw' ? 15 + r() * 15 : 0
  const upstreamMs = baseMs(project) * (0.5 + r() * 1.2) * (route.includes('autocomplete') ? 0.35 : 1)
  const outgoing: OutgoingCall[] = []
  const calls = route.includes('autocomplete') ? 1 : 1 + Math.floor(r() * 3)
  let at = startMs + 3 + r() * 6
  for (let i = 0; i < calls; i++) {
    const ms = Math.round((upstreamMs / calls) * (0.7 + r() * 0.6))
    const failed = status >= 500 && i === calls - 1
    outgoing.push({
      at: Math.round(at),
      method: route.includes('search') && i === 0 && r() < 0.5 ? 'POST' : 'GET',
      host: i === 0 || r() < 0.6 ? spec.site : `api.${spec.site.replace(/^www\./, '')}`,
      path: i === 0 ? apiPathFor(route, r) : pick(r, ['/graphql', '/api/v1/listing', '/api/v2/search', '/_next/data/build/search.json']),
      status: failed ? pick(r, [403, 429, 503, 0]) : 200,
      ms,
      bytes: Math.round(8_000 + r() * 160_000),
    })
    at += ms + 1 + r() * 3
  }
  const workerMs = Math.round(at + 2 + r() * 8 - startMs)
  const queueMs = Math.round(startMs + (r() < 0.05 ? r() * 40 : r() * 2))
  const totalMs = workerMs + queueMs + Math.round(1 + r() * 3)
  const appLines: AppLine[] = []
  if (status >= 500) {
    appLines.push({ at: Math.round(at - 2), stream: 'stderr', line: `upstream ${outgoing[outgoing.length - 1].host} answered ${outgoing[outgoing.length - 1].status || 'nothing'} after ${outgoing[outgoing.length - 1].ms} ms` })
    appLines.push({ at: Math.round(at), stream: 'stderr', line: 'Traceback (most recent call last): … curl_cffi.requests.exceptions.HTTPError: HTTP Error 403' })
  } else if (r() < 0.25) {
    appLines.push({ at: Math.round(startMs + 2), stream: 'stdout', line: `INFO  ${route} ${JSON.stringify(sampleParams(route, r))}` })
  }
  if (status === 429) appLines.push({ at: Math.round(at), stream: 'stdout', line: 'WARN  rate limited by key quota, retry-after 1' })
  const region: Region = r() < 0.72 ? 'us-east-1' : 'us-west-1'
  const row: LogRow = {
    id: hex(r, 16),
    time: Math.round(t),
    project,
    deployment: currentId(project, now),
    environment: 'production',
    method: route.startsWith('/search') && r() < 0.15 ? 'POST' : 'GET',
    host: project === 'reviews' ? 'reviews.forkrail.com' : TEST_SPECS.includes(spec) ? `${project}.forkrail.com` : `${project}.acme.dev`,
    path: concretePath(route, r),
    query: queryFor(route, r),
    route,
    status,
    outcome: STATIC_SAMPLES.has(project) ? (route.startsWith('/old-docs') ? 'redirect' : 'static') : status >= 500 ? 'app_error' : 'ok',
    ...(STATIC_SAMPLES.has(project) && route.startsWith('/old-docs') ? { rule: 'redirects[0]' } : {}),
    totalMs,
    workerMs,
    queueMs,
    ttfbMs: Math.max(1, totalMs - Math.round(r() * 4)),
    bytesOut: status >= 400 ? 120 + Math.round(r() * 200) : Math.round(2_000 + r() * 90_000),
    region,
    routerRegion: region,
    start,
    attempts: status >= 500 && r() < 0.3 ? 2 : 1,
    cpuMs: Math.round((8 + r() * 30) * 10) / 10,
    memMb: Math.round(70 + r() * 60),
    country,
    city,
    asOrg,
    agent: pick(r, AGENTS),
    appLines,
    outgoing,
  }
  // About one request in forty ran while its deployment was over its log budget
  // (drawn last, so every other field of every row stays as it was).
  if (r() < 0.025) {
    row.linesDropped = 3 + Math.floor(r() * 40)
    if (outgoing.length > 1 && r() < 0.5) row.callsDropped = 1 + Math.floor(r() * 3)
  }
  return row
}

function sampleParams(route: string, r: () => number) {
  if (route.includes('autocomplete')) return { query: pick(r, ['brooklyn', 'austin tx', 'london se1', '94103', 'miami beach']) }
  if (route.includes('byid') || route.includes('details')) return { id: String(Math.floor(r() * 9e9)) }
  return { location: pick(r, ['Austin, TX', 'Brooklyn, NY', 'London', 'Madrid', 'Sydney NSW']), page: 1 + Math.floor(r() * 3) }
}

function concretePath(route: string, r: () => number) {
  return route.replace(/\{[^}]+\}/g, () => String(Math.floor(r() * 9e6)))
}

function queryFor(route: string, r: () => number) {
  if (route.includes('autocomplete')) return `?query=${pick(r, ['brooklyn', 'austin%20tx', 'se1', '94103', 'miami'])}`
  if (route.includes('byid') || route.includes('Details') || route.includes('detailsbyid')) return `?id=${Math.floor(r() * 9e9)}`
  if (route.includes('byurl')) return `?url=https%3A%2F%2F…`
  if (route.includes('search')) return `?location=${pick(r, ['Austin%2C%20TX', 'Brooklyn', 'London', 'Madrid', 'Sydney'])}&page=${1 + Math.floor(r() * 4)}`
  return ''
}

function apiPathFor(route: string, r: () => number) {
  if (route.includes('autocomplete')) return '/api/v1/suggest'
  if (route.includes('search')) return pick(r, ['/v2/search', '/graphql', '/v1/query'])
  return pick(r, ['/graphql', '/v1/items', '/v2/records'])
}

/**
 * Requests from `project` (or all projects) with time in (after, before], newest
 * first, at most `limit`. Minute buckets are seeded, so the same minute always
 * holds the same requests.
 */
export function logRows(opts: { project?: string; after?: number; before: number; limit: number; now: number }): LogRow[] {
  const projects = opts.project ? [opts.project] : listProjects(opts.now).map((p) => p.name)
  const out: LogRow[] = []
  const floor = opts.after ?? opts.before - 6 * HOUR
  let m = Math.floor(opts.before / MIN) * MIN
  while (m >= floor - MIN && out.length < opts.limit * 3) {
    for (const p of projects) {
      const n = bucketCount(p, m, MIN)
      const r = rng(`times:${p}:${m}`)
      for (let i = 0; i < n; i++) {
        const t = Math.round(m + r() * MIN)
        if (t > opts.before || t <= floor) continue
        out.push(makeRow(p, t, `row:${p}:${m}:${i}`, opts.now))
      }
    }
    if (out.length >= opts.limit && opts.after === undefined) break
    m -= MIN
  }
  return out.sort((a, b) => b.time - a.time).slice(0, opts.limit)
}

/* ── observability ───────────────────────────────────────────── */

const RANGE_BUCKETS: Record<Range, [number, number]> = {
  '1h': [MIN, 60],
  '24h': [HOUR, 24],
  '7d': [6 * HOUR, 28],
}

export function observability(project: string | undefined, range: Range, now: number): Observability {
  const [bucketMs, count] = RANGE_BUCKETS[range]
  const projects = project ? [project] : listProjects(now).map((p) => p.name)
  const end = Math.floor(now / bucketMs) * bucketMs
  const series: SeriesPoint[] = []
  for (let i = count - 1; i >= 0; i--) {
    const t = end - i * bucketMs
    let ok = 0
    let client = 0
    let server = 0
    let latW = 0
    let lat = 0
    for (const p of projects) {
      const n = bucketCount(p, t, bucketMs)
      const r = rng(`obs:${p}:${t}`)
      const s = Math.round(n * errRate(p) * (0.4 + r() * 1.3))
      const c = Math.round(n * clientErrRate(p) * (0.6 + r() * 0.8))
      server += s
      client += c
      ok += n - s - c
      lat += baseMs(p) * n
      latW += n
    }
    const r = rng(`obs-lat:${project ?? 'all'}:${t}`)
    const base = latW ? lat / latW : 300
    const total = ok + client + server
    series.push({
      t,
      ok,
      client,
      server,
      p50: Math.round(base * (0.85 + r() * 0.3)),
      p75: Math.round(base * (1.3 + r() * 0.4)),
      p95: Math.round(base * (2.1 + r() * 0.9)),
      cold: Math.round(total * (0.008 + r() * 0.02)),
      cpuMs: Math.round((14 + r() * 8) * 10) / 10,
      memMb: Math.round(78 + r() * 30),
    })
  }
  const totals = series.reduce(
    (a, s) => ({ requests: a.requests + s.ok + s.client + s.server, errors: a.errors + s.server, cold: a.cold + s.cold }),
    { requests: 0, errors: 0, cold: 0 },
  )
  const r = rng(`obs-agg:${project ?? 'all'}:${range}`)
  const routeSource = project ? specOf(project)!.routes : ['listings', 'search', 'reviews', 'pricing', 'insights', 'bookings', 'rentals'].map((p) => p)
  const shares = routeSource.map((_, i) => (routeSource.length - i) ** 1.6 * (0.7 + r() * 0.6))
  const shareSum = shares.reduce((a, b) => a + b, 0)
  const routes: RouteStat[] = routeSource.map((route, i) => {
    const req = Math.round((totals.requests * shares[i]) / shareSum)
    return {
      route,
      requests: req,
      errors: Math.round(req * (0.002 + r() * 0.012)),
      p95Ms: Math.round(baseMs(project ?? route) * (1.6 + r() * 1.8) * (route.includes('autocomplete') ? 0.4 : 1)),
      cpuMs: Math.round((9 + r() * 30) * 10) / 10,
      bytesOut: Math.round(req * (6_000 + r() * 40_000)),
    }
  }).sort((a, b) => b.requests - a.requests)
  const countryTotals = new Map<string, number>()
  for (const [code, , , w] of COUNTRIES) countryTotals.set(code, (countryTotals.get(code) ?? 0) + w * (0.8 + r() * 0.4))
  const cSum = [...countryTotals.values()].reduce((a, b) => a + b, 0)
  const countries = [...countryTotals.entries()]
    .map(([key, w]) => ({ key, label: key, value: Math.round((totals.requests * w) / cSum) }))
    .sort((a, b) => b.value - a.value)
  const coldN = totals.cold
  const thawN = Math.round(totals.requests * (0.08 + r() * 0.04))
  const spec = project ? specOf(project)! : null
  const outgoingHosts = spec
    ? [spec.site, `api.${spec.site.replace(/^www\./, '')}`]
    : ['listings.example.org', 'search.example.org', 'reviews.example.org', 'pricing.example.org', 'insights.example.org']
  const outgoing = outgoingHosts.map((h, i) => ({
    key: h,
    label: h,
    value: Math.round(totals.requests * (i === 0 ? 1.3 : 0.4) * (0.8 + r() * 0.4)),
    p95Ms: Math.round(baseMs(project ?? h) * (1.8 + r())),
    errors: Math.round(totals.errors * (i === 0 ? 0.7 : 0.3)),
  }))
  return {
    range,
    bucketMs,
    series,
    routes,
    countries,
    starts: [
      { key: 'warm', label: 'Warm', value: totals.requests - coldN - thawN },
      { key: 'thaw', label: 'Quick start', value: thawN },
      { key: 'cold', label: 'Cold', value: coldN },
    ],
    outgoing,
    regions: [
      { key: 'us-east-1', label: 'us-east-1', value: Math.round(totals.requests * 0.71) },
      { key: 'us-west-1', label: 'us-west-1', value: Math.round(totals.requests * 0.29) },
    ],
    totals: {
      requests: totals.requests,
      errors: totals.errors,
      p50Ms: Math.round(series.reduce((a, s) => a + s.p50, 0) / series.length),
      p75Ms: Math.round(series.reduce((a, s) => a + s.p75, 0) / series.length),
      p95Ms: Math.round(series.reduce((a, s) => a + s.p95, 0) / series.length),
      coldPct: totals.requests ? (coldN / totals.requests) * 100 : 0,
      cpuMs: Math.round((series.reduce((a, s) => a + s.cpuMs, 0) / series.length) * 10) / 10,
      bytesOut: routes.reduce((a, x) => a + x.bytesOut, 0),
    },
  }
}

/* ── usage and cost ──────────────────────────────────────────── */

/** What each fixed item is made of, as a 30-day month prices it: label, detail, price, a month. */
const FIXED_PARTS: Record<string, [string, string, string, number][]> = {
  routing: [
    ['Router in us-east-1', 'Machine, t4g.small', '$0.0168 an hour', 12.1],
    ['Router in us-east-1', 'Public address, 203.0.113.11', '$0.005 an hour', 3.6],
    ['Router in us-east-1', 'Disk, 8 GB', '$0.08 per GB a month', 0.64],
    ['Router in us-west-1', 'Machine, t4g.small', '$0.02 an hour', 14.4],
    ['Router in us-west-1', 'Public address, 203.0.113.12', '$0.005 an hour', 3.6],
    ['Router in us-west-1', 'Disk, 8 GB', '$0.096 per GB a month', 0.76],
  ],
  network: [
    ['Global network', 'Entry points around the world', '$0.025 an hour', 18],
    ['Global network', 'Public address, 203.0.113.10', '$0.005 an hour', 3.6],
    ['Global network', 'Public address, 203.0.113.20', '$0.005 an hour', 3.6],
  ],
  logs: [
    ['Logs and metrics store', 'Machine, t4g.medium', '$0.0336 an hour', 24.19],
    ['Logs and metrics store', 'Public address, 203.0.113.30', '$0.005 an hour', 3.6],
    ['Logs and metrics store', 'Disk, 50 GB', '$0.08 per GB a month', 4],
  ],
  upkeep: [
    ['Encryption keys', 'Key for env var values, us-east-1', '$1 a month', 1],
    ['Encryption keys', 'Key for env var values, us-west-1', '$1 a month', 1],
    ['Health checks', 'listings.acme.dev, with HTTPS and latency', '$2.5 a month', 2.5],
    ['Alarms', 'forkrail-5xx', '$0.1 a month', 0.1],
    ['Alarms', 'forkrail-health-listings.acme.dev', '$0.1 a month', 0.1],
    ['Metrics the alarms watch', 'Requests', '$0.3 a month', 0.3],
    ['Metrics the alarms watch', 'Errors5xx', '$0.3 a month', 0.3],
    ['Metrics the alarms watch', 'P95', '$0.3 a month', 0.3],
  ],
}

/** What an install does in the background each day: label, detail, price, how much, of what, and its cost. */
const BACKGROUND: [string, string, string, number, string, number][] = [
  ['Watching the queues', "forkrail's own queues being asked for work, day and night", '$0.40 per million', 52_000, 'requests', 0.0208],
  ["forkrail's own logs", "What its own functions write down, not your projects' logs", '$0.50 per GB', 9, 'MB', 0.0044],
  ['Opening its own settings', 'About 15 requests an hour to the encryption keys', '$3.00 per million', 360, 'requests', 0.0011],
  ['Audit trail', 'A record of each change to your projects and deployments', '$1.00 per million', 940, 'events', 0.0009],
  ['Reading your bill', 'For the free use and the tax on this page, once a day', '$0.01 a question', 2, 'requests', 0.02],
]
/** What an install keeps and reads: label, detail, price, and its share of the item's quantity and cost. */
const STORED: Record<string, [string, string, string, number, number][]> = {
  storage: [
    ['Kept in us-east-1', "Deployments' function code, 2,184 files", '$0.023 per GB a month', 0.46, 0.46],
    ['Kept in us-east-1', 'Files your apps store, 1,320 files', '$0.023 per GB a month', 0.24, 0.24],
    ['Kept in us-east-1', "Sites' static files, 6,412 files", '$0.023 per GB a month', 0.13, 0.13],
    ['Kept in us-east-1', "Deployments' source, 418 files", '$0.023 per GB a month', 0.09, 0.09],
    ['Kept in us-east-1', 'Request log archive, 96 files', '$0.023 per GB a month', 0.08, 0.08],
  ],
  'storage-requests': [
    ['Storage reads', '', 'From $0.40 per million', 0.55, 0.15],
    ['Files read', '', 'From $0.40 per million', 0.14, 0.04],
    ['Storage writes', '', 'From $5.00 per million', 0.21, 0.69],
    ['Files written and listed', '', 'From $5.00 per million', 0.02, 0.07],
    ['Env vars opened', 'Once for each worker that starts', '$3.00 per million', 0.08, 0.05],
  ],
}
const num1 = (n: number) => Math.round(n).toLocaleString('en-US')

const round6 = (v: number) => (v === 0 ? 0 : Math.round(v * 1e6) / 1e6)

export function usage(now: number, query?: UsageQuery): Usage {
  const w = resolveUsageWindow(query, now)
  const { from, to, days, daysInMonth, isCurrentMonth, complete } = w

  const price = (key: string) => USAGE_ITEMS.find((i) => i.key === key)!.price
  /** Fraction of day `t` inside `[from, to]`. */
  const part = (t: number) => (t >= to ? 0 : Math.max(0, Math.min(1, (Math.min(to, t + DAY) - t) / DAY)))
  const dayParts = days.map(part)
  const elapsedDays = Math.max(0.05, dayParts.reduce((a, b) => a + b, 0))
  const dayScale = days.map((t, d) => {
    const p = dayParts[d]
    if (p <= 0) return 0
    const dow = new Date(t).getUTCDay()
    const weekend = dow === 0 || dow === 6 ? 0.8 : 1.07
    const r = rng(`daily:${t}`)()
    return (0.84 + r * 0.34) * weekend * p
  })
  const dayScaleSum = dayScale.reduce((a, b) => a + b, 0) || 1
  const monthIdx = (new Date(from).getUTCFullYear() - 2026) * 12 + new Date(from).getUTCMonth()
  const monthTrend = Math.max(0.72, Math.min(1.12, 1 + (monthIdx - 11) * 0.055))

  const meteredSpecs = USAGE_ITEMS.filter((i) => !i.fixed && i.group !== 'database')
  const slices: UsageSlice[] = []
  const aloneSlices: UsageAloneSlice[] = []

  const projectRows = listProjects(now).map((p) => {
    const spec = specOf(p.name)!
    const r = rng(`usage:${p.name}`)
    const weight = (baseMs(p.name) / 350) * (0.85 + r() * 0.3) * monthTrend
    const baseInvDiv = 6 + r() * 6
    const baseBuildsPerDay = (0.05 + r() * 0.25) / 30
    const baseStorageGb = 0.12 + r() * 0.55
    const basePreviewShare = p.kind === 'test' ? 0.28 + r() * 0.14 : SITES[p.name] ? 0.11 + r() * 0.08 : 0.05 + r() * 0.07
    const hasImages = !!SITES[p.name]?.outline.images
    const sitePages = SITES[p.name]?.pages.length ?? 0

    const prodDailyQty: Record<string, number[]> = {}
    const prevDailyQty: Record<string, number[]> = {}
    for (const s of meteredSpecs) {
      prodDailyQty[s.key] = days.map(() => 0)
      prevDailyQty[s.key] = days.map(() => 0)
    }

    let prodTotalUsd = 0
    let prevTotalUsd = 0
    const totalDailyUsd = days.map(() => 0)

    days.forEach((t, d) => {
      const f = dayParts[d]
      if (f <= 0) return
      const dr = rng(`usage:${p.name}:${t}`)
      const dow = new Date(t).getUTCDay()
      const weekend = dow === 0 || dow === 6 ? 0.78 : 1.08
      const burst = dr() > 0.91 ? 1.48 : 1
      const mult = (0.78 + dr() * 0.44) * weekend * burst * f
      const requests = spec.perDay * mult
      const dayUsd = requests * 0.000051 * weight * Math.sqrt(p.memoryMb / 768)
      const invocations = requests / baseInvDiv
      const outGb = (dayUsd * 0.3) / (price('transfer') + price('network-transfer') + price('origin-transfer') * 1.04)
      const gbHours = Math.max(0, dayUsd * 0.7 - invocations * price('invocations')) / price('duration')
      const builds = baseBuildsPerDay * (0.6 + dr() * 1.2) * f
      const storage = baseStorageGb * (f / daysInCalendarMonthOf(t))
      const jobs = p.kind === 'test' ? 0 : requests * 0.06
      const sent = (dayUsd * 0.02) / price('function-transfer')
      const between = outGb * 0.08
      const reads = requests * 0.22 + invocations
      const images = hasImages ? spec.perDay * 0.18 * 0.15 * mult : 0
      const imageCacheReads = hasImages ? spec.perDay * 0.18 * 0.85 * mult : 0
      const looked = sitePages ? spec.perDay * (0.3 + sitePages * 0.08) * mult : 0
      const cacheReads = looked * 0.94
      const cacheWrites = (looked * 0.07) / 9

      const prevShare = Math.min(0.6, Math.max(0.015, basePreviewShare * (dow === 0 || dow === 6 ? 0.55 : 1.15) * (0.7 + dr() * 0.6)))
      const prodShare = 1 - prevShare
      const buildPrevShare = Math.min(0.75, Math.max(0.2, prevShare * 2.4))

      const add = (key: string, totalQty: number, pShare = prodShare, pvShare = prevShare) => {
        const pq = totalQty * pShare
        const vq = totalQty * pvShare
        prodDailyQty[key][d] = pq
        prevDailyQty[key][d] = vq
        const each = price(key)
        const pu = pq * each
        const vu = vq * each
        prodTotalUsd += pu
        prevTotalUsd += vu
        totalDailyUsd[d] += pu + vu
      }
      add('duration', gbHours)
      add('invocations', invocations)
      add('builds', builds, 1 - buildPrevShare, buildPrevShare)
      add('transfer', outGb)
      add('network-transfer', outGb)
      add('origin-transfer', outGb * 1.04)
      add('storage', storage, 0.78, 0.22)
      add('jobs', jobs)
      add('function-transfer', sent)
      add('region-transfer', between)
      add('storage-requests', reads)
      if (hasImages) {
        add('images', images)
        add('image-cache-reads', imageCacheReads)
      }
      if (sitePages) {
        add('cache-reads', cacheReads)
        add('cache-writes', cacheWrites)
      }
    })

    for (const s of meteredSpecs) {
      const pSum = prodDailyQty[s.key].reduce((a, b) => a + b, 0)
      if (pSum > 0) {
        slices.push({
          project: p.name,
          env: 'production',
          item: s.key,
          dailyQuantity: prodDailyQty[s.key].map(round6),
          daily: prodDailyQty[s.key].map((q) => round6(q * s.price)),
        })
      }
      const vSum = prevDailyQty[s.key].reduce((a, b) => a + b, 0)
      if (vSum > 0) {
        slices.push({
          project: p.name,
          env: 'preview',
          item: s.key,
          dailyQuantity: prevDailyQty[s.key].map(round6),
          daily: prevDailyQty[s.key].map((q) => round6(q * s.price)),
        })
      }
    }

    const prodDur = prodDailyQty.duration.reduce((a, b) => a + b, 0)
    const prodInv = prodDailyQty.invocations.reduce((a, b) => a + b, 0)
    if (prodDur > 0 || prodInv > 0) aloneSlices.push({ project: p.name, env: 'production', durationGbHours: round6(prodDur / 0.68), invocations: Math.round(prodInv * 9) })
    const prevDur = prevDailyQty.duration.reduce((a, b) => a + b, 0)
    const prevInv = prevDailyQty.invocations.reduce((a, b) => a + b, 0)
    if (prevDur > 0 || prevInv > 0) aloneSlices.push({ project: p.name, env: 'preview', durationGbHours: round6(prevDur / 0.68), invocations: Math.round(prevInv * 9) })

    const allDailyQty: Record<string, number[]> = Object.fromEntries(
      meteredSpecs.map((s) => [s.key, days.map((_, d) => prodDailyQty[s.key][d] + prevDailyQty[s.key][d])]),
    )
    const allEnvUsd = prodTotalUsd + prevTotalUsd

    return {
      project: p.name,
      prodTotalUsd,
      prevTotalUsd,
      allEnvUsd,
      totalDailyUsd,
      allDailyQty,
    }
  })

  const allUsageUsd = projectRows.reduce((a, p) => a + p.allEnvUsd, 0)
  const allProjects = projectRows
    .map((p) => ({ project: p.project, usd: p.allEnvUsd }))
    .sort((a, b) => b.usd - a.usd || a.project.localeCompare(b.project))

  // Compute shared fixed + database items. Monthly prices are prorated per UTC day using each day's actual calendar month length (28–31).
  const fixedAndDbItems: UsageItem[] = USAGE_ITEMS.filter((i) => FIXED_PARTS[i.key] || i.group === 'database').map(({ price: listed, ...spec }) => {
    const each = spec.fixed ? FIXED_PARTS[spec.key].reduce((a, p) => a + p[3], 0) : listed
    if (spec.fixed) {
      spec.rate = `$${each.toFixed(2)} a month`
      const dailyQuantity = dayParts
      const quantity = dailyQuantity.reduce((a, b) => a + b, 0)
      const monthFrac = days.map((t, d) => dailyQuantity[d] / daysInCalendarMonthOf(t))
      const totalFrac = monthFrac.reduce((a, b) => a + b, 0)
      const daily = monthFrac.map((f) => each * f)
      const parts = (FIXED_PARTS[spec.key] ?? []).map(([label, detail, rate, monthly]) => ({
        label,
        detail,
        rate,
        monthly,
        usd: monthly * totalFrac,
      }))
      return { ...spec, quantity, usd: each * totalFrac, daily, dailyQuantity, projects: [], parts, monthly: each }
    }
    if (spec.key === 'running') {
      const parts = BACKGROUND.map(([label, detail, rate, perDay, unit, usdPerDay]) => ({ label, detail, rate, quantity: 0, used: `${num1(perDay * elapsedDays)} ${unit}`, usd: usdPerDay * elapsedDays }))
      const perDay = BACKGROUND.reduce((a, p) => a + p[5], 0)
      const daily = dayParts.map((p) => perDay * p)
      return { ...spec, quantity: 0, usd: perDay * elapsedDays, daily, dailyQuantity: days.map(() => 0), projects: [], parts }
    }
    const requests = spec.key === 'database-requests'
    const quantity = requests ? 60_000 * elapsedDays * monthTrend : 0.0005
    const dailyQuantity = requests ? dayScale.map((s) => (quantity * s) / dayScaleSum) : dayParts.map((p) => (p > 0 ? quantity : 0))
    const daily = requests ? dailyQuantity.map((q) => q * (0.75 * each + 0.25 * each * 5)) : days.map((t, d) => (quantity * each * dayParts[d]) / daysInCalendarMonthOf(t))
    const usd = daily.reduce((a, b) => a + b, 0)
    const parts = requests
      ? [
          { label: 'Reads', detail: 'The dashboard and deploys reading records, a unit for each 4 KB', rate: '$0.125 per million', quantity: quantity * 0.75, usd: quantity * 0.75 * each },
          { label: 'Writes', detail: 'Deploys and changes writing records and their indexes, a unit for each 1 KB', rate: '$0.625 per million', quantity: quantity * 0.25, usd: quantity * 0.25 * each * 5 },
        ]
      : [
          { label: 'Records', detail: '302 records and their indexes', rate: '$0.25 per GB a month', quantity, usd: (usd * 0.25) / 0.45 },
          { label: 'Backups', detail: 'Any second of the last 35 days can be restored', rate: '$0.20 per GB a month', quantity, usd: (usd * 0.2) / 0.45 },
        ]
    return { ...spec, quantity, usd, daily, dailyQuantity, projects: [], parts }
  })
  const sharedFixedUsd = fixedAndDbItems.reduce((a, i) => a + i.usd, 0)

  const meteredItems: UsageItem[] = meteredSpecs.map(({ price: each, ...spec }) => {
    const dailyQuantity = days.map(() => 0)
    const projects: ProjectUsage[] = []
    for (const p of projectRows) {
      const dq = p.allDailyQty[spec.key]
      let qty = 0
      for (let d = 0; d < days.length; d++) {
        dailyQuantity[d] += dq[d]
        qty += dq[d]
      }
      if (qty > 0) projects.push({ project: p.project, quantity: qty, usd: qty * each })
    }
    projects.sort((a, b) => b.usd - a.usd || b.quantity - a.quantity)
    const quantity = projects.reduce((a, p) => a + p.quantity, 0)
    const daily = dailyQuantity.map((q) => q * each)
    const item: UsageItem = { ...spec, quantity, usd: quantity * each, daily, dailyQuantity, projects }
    if (STORED[spec.key] && quantity > 0)
      item.parts = STORED[spec.key].map(([label, detail, rate, q, usd]) => ({ label, detail: detail || undefined, rate, quantity: quantity * q, usd: item.usd * usd }))
    if (spec.key === 'cache-reads' && quantity > 0) {
      const [stale, prerender] = [Math.round(quantity * 0.075), Math.round(quantity * 0.011)]
      item.parts = [
        { label: 'Fresh', detail: '86% of the requests the cache looked at', rate: 'No charge', quantity: quantity - stale - prerender, usd: 0 },
        { label: 'Stale', detail: 'Served at once while the page was made again behind it', rate: 'No charge', quantity: stale, usd: 0 },
        { label: "The build's pages", detail: 'Served until a function made the page', rate: 'No charge', quantity: prerender, usd: 0 },
      ]
    }
    return item
  })

  const durationItem = meteredItems.find((i) => i.key === 'duration')
  const invocationsItem = meteredItems.find((i) => i.key === 'invocations')
  if (durationItem && durationItem.usd > 0) durationItem.alone = { quantity: durationItem.quantity / 0.68, usd: durationItem.usd / 0.68 }
  if (invocationsItem && invocationsItem.usd > 0) invocationsItem.alone = { quantity: invocationsItem.quantity * 9, usd: invocationsItem.usd * 9 }

  const items: UsageItem[] = USAGE_ITEMS.flatMap((spec) => {
    const found = meteredItems.find((i) => i.key === spec.key) ?? fixedAndDbItems.find((i) => i.key === spec.key)
    return found ? [found] : []
  })

  const projectBreakdowns: UsageProjectBreakdown[] = projectRows
    .map((p) => {
      let functionsUsd = 0
      let transferUsd = 0
      let otherUsd = 0
      const pItems: UsageProjectBreakdown['items'] = []
      for (const spec of meteredSpecs) {
        const qty = p.allDailyQty[spec.key].reduce((a, b) => a + b, 0)
        if (qty <= 0) continue
        const u = qty * spec.price
        if (spec.group === 'functions') functionsUsd += u
        else if (spec.group === 'transfer') transferUsd += u
        else otherUsd += u
        pItems.push({ key: spec.key, label: spec.label, group: spec.group, unit: spec.unit, quantity: qty, usd: u })
      }
      pItems.sort((a, b) => b.usd - a.usd || b.quantity - a.quantity)
      return {
        project: p.project,
        usd: p.allEnvUsd,
        functionsUsd,
        transferUsd,
        otherUsd,
        productionUsd: p.prodTotalUsd,
        previewUsd: p.prevTotalUsd,
        daily: p.totalDailyUsd,
        items: pItems,
      }
    })
    .filter((p) => p.usd > 0 || p.items.length > 0)
    .sort((a, b) => b.usd - a.usd || a.project.localeCompare(b.project))

  const fullMeters: Record<string, Meter> = {}
  const fullMeter = (key: string, keys: string[]) => {
    const mine = days.map((_, d) =>
      projectRows.reduce((a, p) => a + keys.reduce((s, k) => s + p.allDailyQty[k][d], 0), 0),
    )
    const costs: Record<string, number[]> = {}
    for (const k of keys) {
      const each = price(k)
      costs[k] = days.map((_, d) => projectRows.reduce((a, p) => a + p.allDailyQty[k][d] * each, 0))
    }
    fullMeters[key] = { mine, costs }
  }
  fullMeter('function-time', ['duration', 'builds'])
  fullMeter('invocations', ['invocations'])
  fullMeter('transfer', ['transfer', 'function-transfer'])
  // Of a queue's price per operation, the message requests' part is what's free; so is watching the queues.
  const messages = days.map((_, d) => projectRows.reduce((a, p) => a + p.allDailyQty.jobs[d] * 3, 0))
  fullMeters['queue-requests'] = {
    mine: messages.map((q, d) => q + BACKGROUND[0][3] * dayParts[d]),
    costs: { jobs: messages.map((q) => q * 0.4e-6), running: dayParts.map((p) => BACKGROUND[0][5] * p) },
  }
  const hours = dayParts.map((p) => 48 * p)
  fullMeters.machines = { mine: hours, costs: { routing: hours.map((h) => h * 0.0184) } }
  const elsewhere: Record<string, number> = { 'function-time': 0.4, invocations: 2_000, transfer: 1.2 }
  const through = complete ? to : Math.floor((now - DAY) / DAY) * DAY
  const account: AccountUse = {
    through,
    days: days
      .filter((t) => t < through)
      .map((day, d) => ({ day, use: Object.fromEntries(Object.entries(fullMeters).map(([k, m]) => [k, { quantity: m.mine[d] + (elsewhere[k] ?? 0), cost: 0 }])) })),
  }
  const free = freeAllowances(fullMeters, account, { from, to, since: from, daysInMonth })

  const base: Usage = {
    from,
    to,
    daysInMonth,
    since: from,
    days,
    items,
    free,
    freeKnown: true,
    taxRate: 0.15,
    accountUsd: w.kind === 'month' ? items.reduce((a, i) => a + i.usd, 0) - free.reduce((a, f) => a + f.usd, 0) + 1.84 : undefined,
    isCurrentMonth,
    complete,
    env: 'all',
    selectedProjects: [],
    allProjects,
    allUsageUsd,
    sharedFixedUsd,
    projects: projectBreakdowns,
    slices,
    aloneSlices,
  }
  return query?.env || query?.projects?.length ? filterUsage(base, query.env, query.projects) : base
}

/* ── infrastructure ──────────────────────────────────────────── */

export function infrastructure(now: number): Infrastructure {
  const mk = (region: Region, instance: string, ip: string, share: number): Infrastructure['routers'][number] => {
    const r = rng(`router:${region}`)
    const series = Array.from({ length: 60 }, (_, i) => {
      const t = Math.floor(now / MIN) * MIN - (59 - i) * MIN
      const rr = rng(`host:${region}:${t}`)
      const rps = 2.1 * share * diurnal(t) * (0.8 + rr() * 0.4)
      return { t, cpu: 3 + rps * 1.6 + rr() * 2.5, mem: 41 + rr() * 3, rps, netMbps: rps * 0.38 + rr() * 0.2 }
    })
    const last = series[series.length - 1]
    return {
      region,
      instance,
      type: 't4g.small',
      ip,
      color: r() < 0.5 ? 'blue' : 'green',
      version: '6f8d2e1',
      // Restarted (blue/green) by the last push, about a day ago.
      uptimeS: Math.round((26 * HOUR + (hash(region) % 90) * MIN + (now % HOUR)) / 1000),
      cpuPct: last.cpu,
      memPct: last.mem,
      load: [0.08 + r() * 0.2, 0.07 + r() * 0.15, 0.06 + r() * 0.1],
      rps: last.rps,
      tunnels: Math.round(4 + last.rps * 1.5),
      workers: Math.round(3 + last.rps * 1.2),
      certs: region === 'us-east-1' ? 38 : 38,
      dial: 100,
      healthy: true,
      series,
      services: [
        { name: 'forkrail-router', cpuPct: last.cpu * 0.62, memMb: 96 + r() * 20 },
        { name: 'forkrail-vector', cpuPct: last.cpu * 0.21, memMb: 142 + r() * 30 },
        { name: 'amazon-ssm-agent', cpuPct: 0.3, memMb: 38 },
        { name: 'systemd-journald', cpuPct: 0.1, memMb: 21 },
      ],
    }
  }
  return {
    routers: [mk('us-east-1', 'i-0a1b2c3d4e5f60718', '203.0.113.11', 0.72), mk('us-west-1', 'i-0b2c3d4e5f6071829', '203.0.113.12', 0.28)],
    accelerator: { name: 'forkrail', ips: ['203.0.113.10', '203.0.113.20'], ports: 'TCP 80, 443', healthCheck: 'HTTP :80 /_forkrail/health every 10 s', status: 'deployed' },
    analytics: { ok: true, version: 'ClickHouse 26.8.9.10', diskUsedGb: 6.8, diskGb: 50, storedGb: 0.84, totalRows: 41_870_000, lagS: 2.1 },
    lambda: [
      { region: 'us-east-1', concurrencyNow: 7, concurrencyPeak24h: 41, limit: 400, functions: 47, codeBytes: 9.9 * 2 ** 30, codeLimitBytes: 300 * 2 ** 30 },
      { region: 'us-west-1', concurrencyNow: 2, concurrencyPeak24h: 12, limit: 400, functions: 40, codeBytes: 8.1 * 2 ** 30, codeLimitBytes: 300 * 2 ** 30 },
    ],
    machines: [
      sampleMachine('i-0a1b2c3d4e5f60718', 'us-east-1', 'forkrail-router', 't4g.small', 20),
      sampleMachine('i-0b2c3d4e5f6071829', 'us-west-1', 'forkrail-router', 't4g.small', 20),
      sampleMachine('i-0c3d4e5f607182930', 'us-east-1', 'forkrail-analytics', 't4g.medium', 50),
    ],
    regionOptions: [
      ['us-east-2', 0.0168], ['us-west-2', 0.0168], ['ca-central-1', 0.0184], ['eu-central-1', 0.0192], ['eu-west-1', 0.0184], ['eu-west-2', 0.0188],
      ['ap-south-1', 0.0112], ['ap-southeast-1', 0.0212], ['ap-southeast-2', 0.0212], ['ap-northeast-1', 0.0216], ['sa-east-1', 0.0268],
    ].map(([region, hourly]) => ({ region: region as string, hourly: hourly as number })),
    certificates: [
      { name: '*.forkrail.com', domains: 2, expiresAt: monthStart(now) + 81 * DAY, issuer: "Let's Encrypt R13" },
      { name: '*.acme.dev', domains: 2, expiresAt: monthStart(now) + 84 * DAY, issuer: "Let's Encrypt R12" },
    ],
  }
}

/** A machine with its family's sizes, priced as server/costs.ts prices them. */
function sampleMachine(id: string, region: string, name: string, type: string, diskGb: number): Machine {
  const small = region === 'us-west-1' ? 0.02 : 0.0168
  const times: Record<string, number> = { small: 1, medium: 2, large: 4, xlarge: 8, '2xlarge': 16 }
  return {
    id,
    region,
    name,
    type,
    diskGb,
    hourly: small * times[type.split('.')[1]],
    diskGbMonth: region === 'us-west-1' ? 0.096 : 0.08,
    sizes: T4G.map((t) => ({ ...t, hourly: small * times[t.type.split('.')[1]] })),
  }
}

/* ── activity, domains, env ──────────────────────────────────── */

export function activity(now: number, limit = 14): Activity[] {
  const all: Activity[] = []
  for (const p of listProjects(now)) {
    for (const d of deploymentsOf(p.name, now)) {
      all.push({
        id: `a-${d.id}`,
        time: d.createdAt,
        project: p.name,
        kind: d.status === 'error' ? 'error' : d.promotedFrom ? 'promote' : 'deploy',
        text:
          d.status === 'error' ? 'deployment failed'
          : d.promotedFrom ? `promoted ${d.promotedFrom} to production`
          : d.status === 'building' ? `is deploying a preview`
          : d.source.kind === 'same-source' ? 'redeployed production on the new runtime'
          : `deployed to ${d.target}`,
        deployment: d.id,
        status: d.status,
      })
    }
  }
  return all.sort((a, b) => b.time - a.time).slice(0, limit)
}

/** The install's public addresses, which a registered domain's A records name. */
export const SAMPLE_ADDRESSES = ['203.0.113.10', '203.0.113.20']

const ISSUER = "Let's Encrypt R12"

/**
 * The sample's custom domains beyond each API's own, so that every state
 * shows: the site's registered domain with www redirecting to it, a branch's
 * domain whose certificate is on its way, a wildcard with no records yet, a
 * domain whose certificate was issued before DNS moved, still behind
 * Cloudflare's proxy, and a renewal that failed. `records` are filled in by the
 * server (server/sample.ts): they need the public suffix list.
 */
function sampleDomains(project: string, now: number): Domain[] {
  const p = getProject(project, now)
  if (!p) return []
  const base = { project, kind: 'custom' as const, wildcard: false, records: [], checkRequestedAt: null, addedBy: 'maya' }
  const here = (cname: string | null, addresses: string[] = SAMPLE_ADDRESSES) => ({ pointsHere: true, cname, addresses, delegated: false, cloudflare: false, proxied: false, problem: null, zone: null, host: null })
  const issued = (issuedDaysAgo: number) => ({ issuer: ISSUER, issuedAt: now - issuedDaysAgo * DAY, expiresAt: now + (90 - issuedDaysAgo) * DAY })
  const looked = (agoMs: number, nextMs: number, method: 'cloudflare' | 'delegated' | 'http' | null, error: string | null = null) => ({ method, at: now - agoMs, next: now + nextMs, every: Math.round(nextMs / 1000), error })
  const production = { kind: 'production' } as const
  if (project === 'docs') {
    const preview = deploymentsOf(project, now).find((d) => d.target === 'preview' && d.status === 'ready')
    return [
      { ...base, name: 'example.com', mode: production, config: 'valid', certificate: 'issued', serves: p.production, dns: here(null), cert: issued(12), check: looked(5 * HOUR, 7 * HOUR, 'http'), addedAt: p.createdAt + 3 * HOUR },
      {
        ...base,
        name: 'www.example.com',
        mode: { kind: 'redirect', to: 'example.com', status: 308 },
        config: 'valid',
        certificate: 'issued',
        serves: null,
        dns: here('docs.forkrail.com'),
        cert: issued(12),
        check: looked(5 * HOUR, 7 * HOUR, 'http'),
        addedAt: p.createdAt + 3 * HOUR,
      },
      {
        ...base,
        name: 'staging.example.com',
        mode: { kind: 'branch', branch: 'staging' },
        config: 'valid',
        certificate: 'pending',
        serves: preview?.id ?? null,
        dns: here('docs.forkrail.com'),
        cert: null,
        check: looked(40_000, 20_000, 'http'),
        addedAt: now - 3 * MIN,
      },
      {
        ...base,
        name: '*.example.com',
        wildcard: true,
        mode: production,
        config: 'invalid',
        certificate: 'none',
        serves: p.production,
        dns: { pointsHere: false, cname: null, addresses: [], delegated: false, cloudflare: false, proxied: false, problem: 'No DNS records yet', zone: 'example.com', host: null },
        cert: null,
        check: looked(
          4 * MIN,
          56 * MIN,
          null,
          "_acme-challenge.example.com isn't a CNAME to the install's challenge name: a wildcard's certificate needs it",
        ),
        addedAt: now - 6 * MIN,
      },
    ]
  }
  if (project === 'pricing') {
    return [
      {
        ...base,
        name: 'feeds.acme.co.uk',
        mode: production,
        config: 'invalid',
        certificate: 'issued',
        serves: p.production,
        dns: { pointsHere: false, cname: null, addresses: ['104.21.48.7', '172.67.150.3'], delegated: true, cloudflare: false, proxied: true, problem: "Turn off Cloudflare's proxy for this record (DNS only)", zone: 'pricing-feed.co.uk', host: 'cloudflare' },
        cert: issued(0.02),
        check: looked(25 * MIN, 11 * HOUR, 'delegated'),
        addedAt: now - 40 * MIN,
      },
    ]
  }
  return []
}

export function domainsOf(project: string, now: number): Domain[] {
  const p = getProject(project, now)
  if (!p) return []
  const created = p.createdAt
  // Each API's own, added before domains recorded who added them, and before the router said how each stands.
  const own: Domain[] = p.domains
    .filter((d) => !d.endsWith('.forkrail.com') && d.endsWith('.acme.dev'))
    .map((name) => {
      const failed = project === 'catalog'
      const checked = project === 'listings' || failed
      return {
        name,
        project,
        kind: 'custom',
        mode: { kind: 'production' },
        wildcard: false,
        config: 'valid',
        certificate: failed ? 'renewal-failed' : 'issued',
        serves: p.production,
        records: [],
        dns: { pointsHere: true, cname: `${project}.forkrail.com`, addresses: SAMPLE_ADDRESSES, delegated: false, cloudflare: checked, proxied: false, problem: null, zone: 'acme.dev', host: 'cloudflare' },
        cert: failed ? { issuer: ISSUER, issuedAt: now - 84 * DAY, expiresAt: now + 6 * DAY } : { issuer: ISSUER, issuedAt: monthStart(now) - 6 * DAY, expiresAt: monthStart(now) + 84 * DAY },
        check: !checked
          ? null
          : failed
            ? { method: 'cloudflare', at: now - 2 * HOUR, next: now + HOUR, every: 3600, error: "Let's Encrypt refused the order: too many failed authorizations for catalog.acme.dev in the last hour. Trying again in an hour." }
            : { method: 'cloudflare', at: now - 9 * HOUR, next: now + 3 * HOUR, every: 300, error: null },
        checkRequestedAt: null,
        addedAt: null,
        addedBy: null,
      }
    })
  return [
    ...own,
    ...sampleDomains(project, now),
    {
      name: `${project}.forkrail.com`,
      project,
      kind: 'forkrail',
      mode: { kind: 'production' },
      wildcard: false,
      config: 'valid',
      certificate: 'issued',
      serves: p.production,
      records: SAMPLE_ADDRESSES.map((ip) => ({ type: 'A', fqdn: '*.forkrail.com', name: '*', value: ip, purpose: 'serve', required: true })),
      dns: { pointsHere: true, cname: null, addresses: SAMPLE_ADDRESSES, delegated: false, cloudflare: false, proxied: false, problem: null, zone: null, host: null },
      cert: { issuer: "Let's Encrypt R13", issuedAt: monthStart(now) - 9 * DAY, expiresAt: monthStart(now) + 81 * DAY },
      check: null,
      checkRequestedAt: null,
      addedAt: created,
      addedBy: null,
    },
  ]
}

export function envOf(project: string, now: number): EnvVar[] {
  const r = rng(`env:${project}`)
  const p = getProject(project, now)
  if (!p) return []
  const base = p.createdAt
  const keys: [string, boolean, string][] = [
    ['UPSTREAM_API_KEY', true, 'sk_live_••••'],
    ['PROXY_URL', true, 'http://user:••••@'],
    ['UPSTREAM_TIMEOUT_S', false, '20'],
    ['LOG_LEVEL', false, 'info'],
  ]
  if (project === 'translate') keys.push(['RELAY_URL', true, 'https://203.0.113.••••'])
  if (project === 'inventory') keys.push(['BROKER_SECRET', true, '••••'])
  const vars: EnvVar[] = keys.map(([key, secret, preview]) => ({
    key,
    secret,
    preview,
    targets: r() < 0.7 ? ['production', 'preview'] : ['production'],
    updatedAt: base + Math.floor(r() * 3 * DAY),
  }))
  // One branch's own value, over Preview's.
  vars.splice(2, 0, { key: 'PROXY_URL', secret: true, preview: 'http://user:••••@', targets: ['preview'], branch: 'feature/residential-proxies', updatedAt: base + Math.floor(r() * 3 * DAY) })
  return vars
}

/**
 * A sample project's skew protection: on for the sites built with it, off and
 * set for the APIs (moved before it existed), and one site with a threshold
 * and a site allowed to send requests from elsewhere.
 */
export function skewOf(project: string): SkewSettings {
  const site = SITES[project]
  if (!site) return { enabled: false, set: true, maxAgeS: 43_200, maxAgeDefault: true, threshold: null, allowedDomains: [], onForNew: false }
  if (!site.skew) return { enabled: false, set: true, maxAgeS: 43_200, maxAgeDefault: true, threshold: null, allowedDomains: [], onForNew: false }
  if (project === 'storefront') {
    return { enabled: true, set: true, maxAgeS: 7 * 86_400, maxAgeDefault: false, threshold: null, allowedDomains: ['checkout.example.com', '*.example-partners.com'], onForNew: false }
  }
  return { enabled: true, set: true, maxAgeS: 43_200, maxAgeDefault: true, threshold: null, allowedDomains: [], onForNew: false }
}

/** The env var names a sample site's deployments were made with. */
export const siteEnv = (project: string) => SITES[project]?.env ?? []

/**
 * A sample deployment's static files, as its manifest would list them: its
 * pages, the framework's hashed scripts and styles, images, fonts and the rest,
 * as many as its summary counts.
 */
export function staticAssetsOf(d: Deployment): StaticAssets | null {
  if (!d.staticFiles) return null
  const r = rng(`assets:${d.id}`)
  const dir = (SITES[d.project]?.assets ?? '/assets/:file').replace('/:file', '')
  const shares: [string, string, number, number][] = [
    ['html', 'text/html; charset=utf-8', 0.05, 9_000],
    ['js', 'text/javascript; charset=utf-8', 0.55, 28_000],
    ['css', 'text/css; charset=utf-8', 0.08, 14_000],
    ['webp', 'image/webp', 0.16, 60_000],
    ['woff2', 'font/woff2', 0.06, 24_000],
    ['json', 'application/json', 0.05, 3_000],
  ]
  const list: StaticAssets['list'] = []
  let left = d.staticFiles.files
  for (const [ext, type, share, size] of shares) {
    const n = Math.min(left, Math.max(1, Math.round(d.staticFiles.files * share)))
    for (let i = 0; i < n; i++) {
      const path = ext === 'html' ? (i === 0 ? '/index.html' : `/${pick(r, ['about', 'pricing', 'docs', 'blog', 'contact', 'legal', 'faq'])}-${i}.html`) : ext === 'json' && i === 0 ? '/manifest.json' : `${dir}/${pick(r, ['app', 'chunk', 'entry', 'page', 'vendor', 'layout'])}-${hex(r, 8)}.${ext}`
      list.push({ path, size: Math.round(size * (0.2 + r() * 1.6)), type })
    }
    left -= n
  }
  for (let i = 0; i < left; i++) list.push({ path: i === 0 ? '/favicon.ico' : i === 1 ? '/robots.txt' : `/static/file-${hex(r, 6)}.txt`, size: Math.round(400 + r() * 4_000), type: i === 0 ? 'image/x-icon' : 'text/plain; charset=utf-8' })
  list.sort((a, b) => a.path.localeCompare(b.path))
  return { files: list.length, bytes: d.staticFiles.bytes, list }
}

/* ── team, members, shared env, every domain ─────────────────── */

export function team(): Team {
  return {
    slug: 'acme',
    name: 'Acme',
    hosting: { kind: 'own-aws', profile: 'forkrail', regions: ['us-east-1', 'us-west-1'] },
    createdAt: Date.UTC(2026, 10, 3, 10),
  }
}

export function members(): Member[] {
  return [{ handle: 'maya', name: 'Maya Chen', role: 'Owner', joinedAt: Date.UTC(2026, 10, 3, 10), github: 'mayachen' }]
}

/** Variables shared by many projects, set once for the team. */
export function sharedEnv(now: number): SharedEnvVar[] {
  const apis = listProjects(now).filter((p) => p.kind === 'api').map((p) => p.name)
  const r = rng('shared-env')
  const base = monthStart(now) + 4 * DAY
  const rows: [string, boolean, string, string[], Environment[]][] = [
    ['UPSTREAM_API_KEY', true, 'sk_live_••••', apis, ['production', 'preview']],
    ['PROXY_URL', true, 'http://user:••••@', apis.filter((n) => !['translate', 'inventory', 'reviews'].includes(n)), ['production', 'preview']],
    ['LOG_LEVEL', false, 'info', apis, ['production', 'preview', 'development']],
    ['UPSTREAM_TIMEOUT_S', false, '20', apis.slice(0, 22), ['production']],
  ]
  return rows.map(([key, secret, preview, projects, targets]) => ({
    key,
    secret,
    preview,
    targets,
    projects,
    updatedAt: base + Math.floor(r() * 4 * DAY),
  }))
}

export function allDomains(now: number): Domain[] {
  return listProjects(now).flatMap((p) => domainsOf(p.name, now))
}

/* ── response preview ────────────────────────────────────────── */

const PLACES: Record<string, [string, string]> = {
  pricing: ['London', 'SE1'], insights: ['London', 'SE1'], ratings: ['Madrid', 'Centro'], geo: ['Sydney', 'NSW'], weather: ['Sydney', 'NSW'],
  chat: ['Sydney', 'NSW'], billing: ['Berlin', 'Mitte'], exports: ['Berlin', 'Mitte'], inventory: ['Amsterdam', 'Centrum'], events: ['Paris', '75011'],
  shipping: ['Milano', 'MI'], media: ['Warszawa', 'Mokotów'], feeds: ['Moskva', 'Arbat'], reports: ['Dubai', 'Dubai Marina'], alerts: ['Dubai', 'Dubai Marina'],
  payments: ['Dubai', 'Dubai Marina'], translate: ['Toronto', 'ON'], stats: ['Montréal', 'QC'], 'tickets': ['Singapore', 'Tanjong Pagar'],
}

/** A small, plausible JSON answer for a route: the shape, not any site's real data. */
function sampleBody(project: string, route: string, r: () => number): unknown {
  const [city, area] = PLACES[project] ?? ['Austin', 'TX']
  const id = () => String(Math.floor(1e7 + r() * 9e7))
  if (route === '/sleep') return { slept_ms: 200, worker: 'warm', pid: 8 }
  if (route === '/' || route === '/health') return { ok: true, service: project, region: 'us-east-1' }
  if (route.includes('autocomplete'))
    return {
      success: true,
      query: city.toLowerCase(),
      results: [
        { id: id(), type: 'city', label: `${city}, ${area}` },
        { id: id(), type: 'neighborhood', label: `${PLACES[project] ? area : 'Downtown'}, ${city}` },
        { id: id(), type: 'postal_code', label: `${city} ${Math.floor(10 + r() * 89)}` },
      ],
    }
  if (project === 'reviews')
    return {
      success: true,
      total: 240,
      businesses: [
        { id: id(), name: 'Corner Slice', rating: 4.5, review_count: 2810, categories: ['Pizza'], city: 'New York' },
        { id: id(), name: 'Little Kitchen', rating: 4.0, review_count: 932, categories: ['Thai'], city: 'New York' },
      ],
    }
  if (route.includes('search'))
    return {
      success: true,
      location: `${city}, ${area}`,
      total: 1000 + Math.floor(r() * 4000),
      page: 1,
      results: [
        { id: id(), address: `${Math.floor(10 + r() * 900)} Oak Street, ${city}`, price: Math.round(300 + r() * 900) * 1000, beds: 3, baths: 2 },
        { id: id(), address: `${Math.floor(10 + r() * 900)} Park Avenue, ${city}`, price: Math.round(300 + r() * 900) * 1000, beds: 2, baths: 1 },
      ],
    }
  return { success: true, data: { id: id(), address: `${Math.floor(10 + r() * 900)} Oak Street, ${city}`, price: Math.round(300 + r() * 900) * 1000, beds: 3, baths: 2, sqft: 1840 } }
}

/** A sample deployment's preview: the docs site as a screenshot, an API's answer at its address. */
export function pagePreview(project: string, id: string | undefined, now: number): PagePreview | null {
  const p = getProject(project, now)
  const d = id ? deploymentsOf(project, now).find((x) => x.id === id) : deploymentsOf(project, now).find((x) => x.current)
  if (!p || !d || d.status !== 'ready') return null
  const r = rng(`preview:${project}:${d.id}`)
  const url = d.current ? `https://${project}.forkrail.com/` : `https://${d.url}/`
  const at = Math.floor(now / (5 * MIN)) * 5 * MIN - Math.floor(r() * 30) * MIN
  if (project === 'docs' || SITES[project]) {
    const title = project === 'docs' ? 'Docs' : `${project[0].toUpperCase()}${project.slice(1)}`
    return { deployment: d.id, url, finalUrl: url, status: 200, ms: Math.round(80 + r() * 120), bytes: 48_213 + Math.floor(r() * 30_000), contentType: 'text/html', at, body: null, image: true, title }
  }
  const spec = specOf(project)
  const body = spec ? JSON.stringify(sampleBody(project, spec.routes[0], r), null, 2) : JSON.stringify({ ok: true, service: project }, null, 2)
  return { deployment: d.id, url, finalUrl: url, status: 200, ms: Math.round(baseMs(project) * (0.3 + r() * 0.3)), bytes: body.length, contentType: 'application/json', at, body, image: false }
}

/** A sample screenshot: a drawing of a docs page, as an SVG. */
export function sampleShot(project: string): string {
  const lines = Array.from({ length: 9 }, (_, i) => `<rect x="360" y="${250 + i * 34}" width="${520 - (i % 3) * 90}" height="12" rx="6" fill="#d4d4d8"/>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800" viewBox="0 0 1280 800"><rect width="1280" height="800" fill="#fafafa"/><rect width="1280" height="64" fill="#fff"/><rect x="40" y="22" width="120" height="20" rx="6" fill="#18181b"/><text x="40" y="38" fill="#fff" font-family="sans-serif" font-size="14" dx="10">${project}</text><rect x="40" y="96" width="240" height="660" rx="12" fill="#f4f4f5"/><rect x="360" y="110" width="460" height="40" rx="8" fill="#27272a"/><rect x="360" y="170" width="620" height="16" rx="8" fill="#a1a1aa"/>${lines}</svg>`
}

/* ── schedules ───────────────────────────────────────────────── */

/** A sample schedule: what its project's config says, and how its runs go. */
type ScheduleSpec = {
  /** From `schedules` when named; from `crons` otherwise. */
  name?: string
  path: string
  method?: 'GET' | 'POST'
  expression: string
  description: string
  timezone?: string
  jitter?: number
  /** Turned off on its own. */
  off?: boolean
  /** How often a run fails, and about how long one takes. */
  failRate: number
  ms: number
  /** What the app prints on a run. */
  line: string
}

const SCHEDULE_SPECS: Record<string, { disabled?: boolean; schedules: ScheduleSpec[] }> = {
  listings: {
    schedules: [
      { path: '/api/cron/refresh-sessions', expression: '*/15 * * * *', description: 'Every 15 minutes', failRate: 0.012, ms: 850, line: 'INFO  refreshed 24 upstream sessions' },
      { name: 'daily-report', path: '/api/reports/daily', method: 'POST', expression: '0 5 * * *', description: 'Every day at 05:00', failRate: 0.15, ms: 14_000, line: 'INFO  daily report: 51,204 requests, 0.31% errors, sent to 3 recipients' },
      { name: 'weekly-digest', path: '/api/digest/weekly', method: 'POST', expression: '30 9 * * 1', description: 'On Monday at 09:30', timezone: 'America/New_York', jitter: 10, failRate: 0, ms: 4_200, line: 'INFO  weekly digest queued for 128 subscribers' },
    ],
  },
  storefront: {
    schedules: [{ path: '/api/cron', expression: '0 5 * * *', description: 'Every day at 05:00', failRate: 0, ms: 640, line: 'cron: rebuilt the sitemap (412 pages)' }],
  },
  nodeapp: {
    schedules: [
      { path: '/api/cron', expression: '0 * * * *', description: 'Every hour at minute 0', failRate: 0.08, ms: 320, line: 'cron: pruned 14 expired sessions' },
      { name: 'cleanup', path: '/api/cleanup', expression: '0 3 * * 1-5', description: 'On weekdays at 03:00', off: true, failRate: 0, ms: 2_100, line: 'cleanup: removed 3 temporary files' },
    ],
  },
  pricing: {
    disabled: true,
    schedules: [{ name: 'sync-agents', path: '/api/agents/sync', expression: '0 */6 * * *', description: 'Every 6 hours at minute 0', failRate: 0.02, ms: 6_800, line: 'INFO  synced 412 agents' }],
  },
}

/** 16 hex digits of FNV-1a 64, as the CLI names a cron (crates/common/src/schedules.rs). */
function fnv64(text: string) {
  let h = 0xcbf29ce484222325n
  for (const b of new TextEncoder().encode(text)) h = ((h ^ BigInt(b)) * 0x100000001b3n) & 0xffffffffffffffffn
  return h.toString(16).padStart(16, '0')
}

/** A schedule's key: its name, or for a cron `c-` and a hash of its path and expression. */
const scheduleKey = (s: ScheduleSpec) => (s.name ? (/^[A-Za-z0-9._-]{1,64}$/.test(s.name) && !/^[cs]-/.test(s.name) ? s.name : `s-${fnv64(s.name)}`) : `c-${fnv64(`${s.path} ${s.expression}`)}`)

type Cron = { minutes: Set<number>; hours: Set<number>; days: Set<number>; months: Set<number>; weekdays: Set<number>; anyDay: boolean; anyWeekday: boolean }

/** One field of a cron expression: any (`*`), a value, a range, any of them with a step, and lists of them. A weekday of 7 is Sunday. */
function cronField(text: string, lo: number, hi: number): Set<number> {
  const out = new Set<number>()
  for (const part of text.split(',')) {
    const [range, stepText] = part.split('/')
    const step = stepText ? Number(stepText) : 1
    const [a, b] = range === '*' ? [lo, hi] : range.split('-').map(Number)
    const end = b ?? (stepText ? hi : a)
    for (let v = a; v <= end; v += step) out.add(hi === 6 && v === 7 ? 0 : v)
  }
  return out
}

function parseCron(expression: string): Cron {
  const [m, h, dom, mon, dow] = expression.split(' ')
  return { minutes: cronField(m, 0, 59), hours: cronField(h, 0, 23), days: cronField(dom, 1, 31), months: cronField(mon, 1, 12), weekdays: cronField(dow, 0, 6), anyDay: dom === '*', anyWeekday: dow === '*' }
}

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const zoneFormats = new Map<string, Intl.DateTimeFormat>()

/** The wall clock in `timezone` at `t`. */
function wallClock(t: number, timezone: string) {
  if (timezone === 'UTC') {
    const d = new Date(t)
    return { minute: d.getUTCMinutes(), hour: d.getUTCHours(), day: d.getUTCDate(), month: d.getUTCMonth() + 1, weekday: d.getUTCDay() }
  }
  let f = zoneFormats.get(timezone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hourCycle: 'h23', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short' })
    zoneFormats.set(timezone, f)
  }
  const parts = f.formatToParts(t)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '0'
  return { minute: Number(get('minute')), hour: Number(get('hour')) % 24, day: Number(get('day')), month: Number(get('month')), weekday: WEEKDAY_NAMES.indexOf(get('weekday')) }
}

/** The times an expression runs in (`from`, `to`], oldest first: a minute at a time, skipping the rest of an hour or a day that can't match. */
function cronTimes(expression: string, timezone: string, from: number, to: number, max = Infinity): number[] {
  const c = parseCron(expression)
  const out: number[] = []
  let t = Math.floor(from / MIN) * MIN + MIN
  while (t <= to && out.length < max) {
    const w = wallClock(t, timezone)
    const dayOk = c.months.has(w.month) && (c.anyDay && c.anyWeekday ? true : c.anyDay ? c.weekdays.has(w.weekday) : c.anyWeekday ? c.days.has(w.day) : c.days.has(w.day) || c.weekdays.has(w.weekday))
    if (!dayOk) t += ((23 - w.hour) * 60 + (60 - w.minute)) * MIN
    else if (!c.hours.has(w.hour)) t += (60 - w.minute) * MIN
    else {
      if (c.minutes.has(w.minute)) out.push(t)
      t += MIN
    }
  }
  return out
}

const rfc3339 = (t: number) => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z')

/** A sample project's schedules, as the control function lists them. */
/** A sample deployment's schedules, as its record keeps them. */
export function deploymentSchedules(project: string): DeploymentSchedule[] {
  return (SCHEDULE_SPECS[project]?.schedules ?? []).map((s) => ({
    key: scheduleKey(s),
    ...(s.name ? { name: s.name } : {}),
    path: s.path,
    method: s.method ?? 'GET',
    expression: s.expression,
    ...(s.timezone ? { timezone: s.timezone } : {}),
  }))
}

export function scheduleList(project: string, now: number): ScheduleList {
  const set = SCHEDULE_SPECS[project]
  const production = currentId(project, now)
  return {
    project,
    ...(production ? { production } : {}),
    disabled: !!set?.disabled,
    schedules: (set?.schedules ?? []).map((s) => {
      const active = !set?.disabled && !s.off
      const timezone = s.timezone ?? 'UTC'
      return {
        key: scheduleKey(s),
        kind: s.name ? ('schedule' as const) : ('cron' as const),
        label: s.name ?? s.path,
        ...(s.name ? { name: s.name } : {}),
        path: s.path,
        method: s.method ?? 'GET',
        expression: s.expression,
        description: s.description,
        timezone,
        ...(s.jitter ? { jitter: s.jitter } : {}),
        active,
        on: !s.off,
        next: active ? cronTimes(s.expression, timezone, now, now + 40 * DAY, 3).map(rfc3339) : [],
      }
    }),
  }
}

/** One run's request, as the router logs it: a visitor's path through the proxy, from the router itself. */
function runRow(project: string, s: ScheduleSpec, key: string, at: number, manual: boolean, now: number): LogRow {
  const spec = specOf(project)!
  const r = rng(`run:${project}:${key}:${at}:${manual ? 'manual' : 'scheduled'}`)
  const delay = manual ? null : Math.round(110 + r() * 1_300 + (s.jitter ? r() * s.jitter * MIN : 0))
  const skipped = !manual && r() < 0.008
  const status = skipped ? 0 : r() < s.failRate ? pick(r, [500, 500, 504, 401]) : 200
  const start: StartType = !skipped && r() < 0.2 ? 'cold' : 'warm'
  const startMs = start === 'cold' ? Math.round(650 + r() * 900) : 0
  const workerMs = skipped ? 0 : status === 504 ? (spec.maxDuration ?? 300) * 1000 : Math.round(s.ms * (0.55 + r() * 0.9))
  const totalMs = skipped ? 0 : workerMs + startMs + Math.round(1 + r() * 3)
  const region: Region = r() < 0.7 ? 'us-east-1' : 'us-west-1'
  const id = hex(r, 16)
  const run = manual ? `manual-${hex(r, 8)}` : `${hex(r, 8)}-${hex(r, 4)}-${hex(r, 4)}-${hex(r, 4)}-${hex(r, 12)}`
  const lines: AppLine[] = skipped
    ? []
    : status === 401
      ? [{ at: startMs + 2, stream: 'stderr', line: 'cron: refused, the Authorization header doesn’t match CRON_SECRET' }]
      : status >= 500
        ? [
            { at: startMs + 3, stream: 'stdout', line: `${s.line.split(':')[0]}: starting` },
            { at: totalMs - 2, stream: 'stderr', line: status === 504 ? 'still waiting on the upstream when the time ran out' : 'Error: upstream answered 503 Service Unavailable' },
          ]
        : [{ at: startMs + 3, stream: 'stdout', line: s.line }]
  return {
    id,
    time: at + (delay ?? 0) + totalMs,
    project,
    deployment: currentId(project, now),
    environment: 'production',
    method: s.method ?? 'GET',
    host: `${project}.forkrail.com`,
    path: s.path,
    query: '',
    route: s.path,
    status,
    outcome: skipped ? 'schedule_expired' : status >= 500 ? 'app_error' : 'ok',
    totalMs,
    workerMs,
    queueMs: startMs,
    ttfbMs: totalMs,
    bytesOut: skipped ? 0 : Math.round(40 + r() * 600),
    region: (skipped ? '' : region) as Region,
    routerRegion: region,
    start,
    startKnown: !skipped,
    attempts: skipped ? 0 : 1,
    cpuMs: skipped ? null : Math.round((4 + r() * 40) * 10) / 10,
    memMb: skipped ? null : Math.round(80 + r() * 70),
    entry: 'schedule',
    country: '-',
    city: '',
    asOrg: '',
    agent: 'forkrail-cron/1.0',
    appLines: lines,
    outgoing: [],
    schedule: key,
    scheduleRun: run,
    scheduleDelayMs: delay,
  }
}

/** The requests a sample project's schedules made in (`from`, `to`], newest first: their runs, and Run now's now and then. */
export function scheduleRows(project: string, from: number, to: number, now: number): LogRow[] {
  const set = SCHEDULE_SPECS[project]
  if (!set) return []
  const spec = specOf(project)!
  const until = Math.min(to, now)
  // Nothing ran before the project moved here; what's off stopped a few days ago.
  const since = Math.max(from - HOUR, monthStart(now) + (spec.movedDay - 1) * DAY + 10 * HOUR)
  const out: LogRow[] = []
  for (const s of set.schedules) {
    const key = scheduleKey(s)
    const stopped = s.off ? Math.floor(now / DAY) * DAY - 4 * DAY : set.disabled ? Math.floor(now / DAY) * DAY - 2 * DAY : Infinity
    for (const at of cronTimes(s.expression, s.timezone ?? 'UTC', since, Math.min(until, stopped))) out.push(runRow(project, s, key, at, false, now))
    for (let d = Math.floor(since / DAY) * DAY; d <= until; d += DAY) {
      const r = rng(`manual:${project}:${key}:${d}`)
      if (r() < 0.3) out.push(runRow(project, s, key, d + Math.floor(r() * DAY), true, now))
    }
  }
  return out.filter((row) => row.time > from && row.time <= until).sort((a, b) => b.time - a.time)
}

/** A run's request as a schedule's history lists it. */
export function runOf(row: LogRow): ScheduleRun {
  const run = row.scheduleRun ?? ''
  return {
    id: row.id,
    key: row.schedule ?? '',
    run,
    manual: run.startsWith('manual-'),
    time: row.time,
    totalMs: row.totalMs,
    status: row.status,
    outcome: row.outcome,
    delayMs: row.scheduleDelayMs ?? null,
    method: row.method,
    path: row.path,
    deployment: row.deployment,
  }
}

/* ── log search ──────────────────────────────────────────────── */

export type { LogFacet, LogFilters } from './types'
import type { LineFacet, LineFilters, LineLevel, LineStats, LogFacet, LogFilters, LogLine } from './types'
import { RAN_CODE, SERVER_FN_PREFIX, type RequestType } from './types'
export const LOG_FACETS: LogFacet[] = ['status', 'environment', 'start', 'project', 'route', 'type', 'method', 'host', 'deploy', 'region', 'country', 'served', 'output', 'schedule', 'cache', 'middleware', 'skew']

export const statusClass = (s: number) => (s >= 500 || s === 0 ? '5xx' : s >= 400 ? '4xx' : s >= 300 ? '3xx' : '2xx')

/** What answered a request, from the router's outcome (as the `served` facet in server/metrics.ts). */
export function servedBy(outcome: string) {
  if (outcome === 'static' || outcome === 'static_failed') return 'static'
  if (outcome === 'redirect' || outcome === 'redirect_failed') return 'redirect'
  if (outcome === 'external' || outcome === 'external_failed') return 'external'
  if (outcome === 'firewall' || outcome === 'rate_limit_api') return 'blocked'
  if (outcome.startsWith('insights')) return 'analytics'
  if (outcome === 'paused') return 'paused'
  if (['not_found', 'routed', 'rules_unavailable', 'bad_request', 'loop', 'too_large', 'headers_too_large'].includes(outcome)) return 'router'
  if (outcome === 'cache') return 'cache'
  if (outcome === 'middleware') return 'middleware'
  if (outcome.startsWith('image_')) return 'image'
  return 'function'
}

export function facetValue(r: LogRow, k: LogFacet): string {
  switch (k) {
    case 'status':
      return statusClass(r.status)
    case 'environment':
      return r.environment
    case 'start':
      return r.start
    case 'project':
      return r.project
    case 'route':
      return r.route
    case 'region':
      return r.region
    case 'country':
      return r.country
    case 'served':
      return servedBy(r.outcome)
    case 'output':
      return outputOf(r)
    case 'schedule':
      return r.schedule ?? ''
    case 'cache':
      return r.cache ?? ''
    case 'middleware':
      return r.middleware ?? ''
    case 'skew':
      return r.skew ?? ''
    case 'type':
      return requestTypeOf(r)
    case 'method':
      return r.method
    case 'host':
      return r.host
    case 'deploy':
      return r.deployment
  }
}

/** What kind of request ran the app's code, as the `type` facet in server/metrics.ts; the sample's sites draw pages, its APIs don't. */
export function requestTypeOf(r: LogRow): RequestType | '' {
  if (!(RAN_CODE as readonly string[]).includes(servedBy(r.outcome))) return ''
  if (r.schedule) return 'cron'
  if (r.path.startsWith(SERVER_FN_PREFIX)) return 'server_fn'
  if (r.query.includes('_rsc=')) return 'rsc'
  if (r.path === '/api' || r.path.startsWith('/api/') || !SITES[r.project]) return 'api'
  return r.method === 'GET' || r.method === 'HEAD' ? 'page' : 'server_fn'
}

/** A printed line's level from its words, as the store's `app_logs.level` has it. */
export function lineLevel(line: string): LineLevel {
  return /\b(error|exception|traceback|fatal|critical)\b/i.test(line) ? 'error' : /\bwarn(ing)?\b/i.test(line) ? 'warning' : 'info'
}

/** The worst a request's printed lines say (the `output` facet); '' when it printed nothing. */
export function outputOf(r: LogRow): string {
  if (!r.appLines.length) return ''
  const levels = r.appLines.map((l) => lineLevel(l.line))
  return levels.includes('error') ? 'error' : levels.includes('warning') ? 'warning' : 'info'
}

/** What Requests lists: the app's code ran (`RAN_CODE`), and it isn't a page's server function call. */
const ranCode = (r: LogRow) => (RAN_CODE as readonly string[]).includes(servedBy(r.outcome)) && !r.path.startsWith(SERVER_FN_PREFIX)

function matches(r: LogRow, f: LogFilters, skip?: LogFacet) {
  if (f.deployment !== undefined && r.deployment !== f.deployment) return false
  if (f.view === 'requests' && !ranCode(r)) return false
  for (const k of LOG_FACETS) {
    if (k === skip) continue
    const vals = f[k]
    if (vals?.length && !vals.includes(facetValue(r, k))) return false
  }
  const q = f.q?.trim().toLowerCase()
  if (q) {
    return (
      r.path.toLowerCase().includes(q) ||
      r.query.toLowerCase().includes(q) ||
      r.route.toLowerCase().includes(q) ||
      r.id.includes(q) ||
      r.scheduleRun === f.q?.trim() ||
      r.project.includes(q) ||
      r.appLines.some((l) => l.line.toLowerCase().includes(q))
    )
  }
  return true
}

/** Requests with time in (from, to], newest first: the same rows, ids and seeds as `logRows`. */
function* rowsNewestFirst(project: string | undefined, from: number, to: number, now: number): Generator<LogRow> {
  const projects = project ? [project] : listProjects(now).map((p) => p.name)
  // Schedules' runs, newest first, taken into each minute's batch as the walk reaches them.
  const runs = projects.flatMap((p) => scheduleRows(p, from, to, now)).sort((a, b) => b.time - a.time)
  let next = 0
  let m = Math.floor(to / MIN) * MIN
  while (m >= Math.floor(from / MIN) * MIN - MIN) {
    const batch: LogRow[] = []
    while (next < runs.length && runs[next].time >= m) batch.push(runs[next++])
    for (const p of projects) {
      const n = bucketCount(p, m, MIN)
      const r = rng(`times:${p}:${m}`)
      for (let i = 0; i < n; i++) {
        const t = Math.round(m + r() * MIN)
        if (t > to || t <= from) continue
        batch.push(makeRow(p, t, `row:${p}:${m}:${i}`, now))
      }
    }
    batch.sort((a, b) => b.time - a.time)
    yield* batch
    m -= MIN
  }
}

export function logSearch(opts: { project?: string; from: number; to: number; limit: number; filters: LogFilters; now: number }): LogRow[] {
  const out: LogRow[] = []
  for (const r of rowsNewestFirst(opts.project, opts.from, Math.min(opts.to, opts.now), opts.now)) {
    if (!matches(r, opts.filters)) continue
    out.push(r)
    if (out.length >= opts.limit) break
  }
  return out
}

export type LogStats = {
  buckets: { t: number; ok: number; client: number; server: number }[]
  total: number
  errors: number
  /** Per facet, counts under every other filter: what choosing a value would show. */
  facets: Record<LogFacet, { value: string; count: number }[]>
}

export function logStats(opts: { project?: string; from: number; to: number; bucketMs: number; filters: LogFilters; now: number; sel?: { from: number; to: number } }): LogStats {
  const { from, bucketMs } = opts
  const count = Math.ceil((opts.to - from) / bucketMs)
  const buckets = Array.from({ length: count }, (_, i) => ({ t: from + i * bucketMs, ok: 0, client: 0, server: 0 }))
  const facetCounts = Object.fromEntries(LOG_FACETS.map((k) => [k, new Map<string, number>()])) as Record<LogFacet, Map<string, number>>
  let total = 0
  let errors = 0
  for (const r of rowsNewestFirst(opts.project, from, Math.min(opts.to, opts.now), opts.now)) {
    const inSel = !opts.sel || (r.time > opts.sel.from && r.time <= opts.sel.to)
    for (const k of LOG_FACETS) {
      if (inSel && matches(r, opts.filters, k)) {
        const v = facetValue(r, k)
        // Only runs have a schedule; only what printed, or the cache, middleware or skew protection had a say in, has theirs.
        if ((k === 'type' || k === 'output' || k === 'schedule' || k === 'cache' || k === 'middleware' || k === 'skew') && !v) continue
        facetCounts[k].set(v, (facetCounts[k].get(v) ?? 0) + 1)
      }
    }
    if (!matches(r, opts.filters)) continue
    if (inSel) total++
    const b = buckets[Math.min(count - 1, Math.floor((r.time - from) / bucketMs))]
    if (!b) continue
    if (r.status >= 500 || r.status === 0) {
      b.server++
      if (inSel) errors++
    } else if (r.status >= 400) b.client++
    else b.ok++
  }
  const facets = Object.fromEntries(
    LOG_FACETS.map((k) => [k, [...facetCounts[k].entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count)]),
  ) as LogStats['facets']
  return { buckets, total, errors, facets }
}

/* ── printed lines (the Runtime logs view) ───────────────────── */

/** The sample's printed lines in (from, to], newest first: each request's own, timed from when it started. */
function* linesNewestFirst(project: string | undefined, from: number, to: number, now: number): Generator<LogLine> {
  for (const r of rowsNewestFirst(project, from, Math.min(to + 15 * MIN, now), now)) {
    const started = r.time - r.totalMs
    const lines = r.appLines
      .map((l, i) => {
        const time = Math.round(started + l.at)
        const us = time * 1000 + i
        return {
          id: `${us}.${r.id}`,
          time,
          us,
          project: r.project,
          deployment: r.deployment,
          level: lineLevel(l.line),
          stream: l.stream,
          line: l.line,
          request: r.id,
          source: { method: r.method, path: r.path, status: r.status, time: r.time, totalMs: r.totalMs },
        } satisfies LogLine
      })
      .filter((l) => l.time > from && l.time <= to)
      .reverse()
    yield* lines
  }
}

function lineMatches(l: LogLine, f: LineFilters, skip?: LineFacet) {
  if (f.deployment !== undefined && l.deployment !== f.deployment) return false
  if (skip !== 'level' && f.level?.length && !f.level.includes(l.level)) return false
  if (skip !== 'project' && f.project?.length && !f.project.includes(l.project)) return false
  const q = f.q?.trim().toLowerCase()
  return !q || l.line.toLowerCase().includes(q) || l.request === f.q?.trim()
}

export function lineSearch(opts: { project?: string; from: number; to: number; limit: number; filters: LineFilters; beforeUs?: number; now: number }): LogLine[] {
  const out: LogLine[] = []
  for (const l of linesNewestFirst(opts.project, opts.from, Math.min(opts.to, opts.now), opts.now)) {
    if (opts.beforeUs && l.us >= opts.beforeUs) continue
    if (!lineMatches(l, opts.filters)) continue
    out.push(l)
    if (out.length >= opts.limit) break
  }
  // A request's lines come in its order; across requests, newest first.
  return out.sort((a, b) => b.us - a.us)
}

export function lineStats(opts: { project?: string; from: number; to: number; bucketMs: number; filters: LineFilters; now: number; sel?: { from: number; to: number } }): LineStats {
  const { from, bucketMs } = opts
  const count = Math.ceil((opts.to - from) / bucketMs)
  const buckets = Array.from({ length: count }, (_, i) => ({ t: from + i * bucketMs, info: 0, warning: 0, error: 0 }))
  const counts: Record<LineFacet, Map<string, number>> = { level: new Map(), project: new Map() }
  let total = 0
  let errors = 0
  for (const l of linesNewestFirst(opts.project, from, Math.min(opts.to, opts.now), opts.now)) {
    const inSel = !opts.sel || (l.time > opts.sel.from && l.time <= opts.sel.to)
    if (inSel) for (const k of ['level', 'project'] as const) if (lineMatches(l, opts.filters, k)) counts[k].set(l[k], (counts[k].get(l[k]) ?? 0) + 1)
    if (!lineMatches(l, opts.filters)) continue
    const b = buckets[Math.min(count - 1, Math.floor((l.time - from) / bucketMs))]
    if (b) b[l.level]++
    if (inSel) {
      total++
      if (l.level === 'error') errors++
    }
  }
  const list = (m: Map<string, number>) => [...m.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count)
  return { buckets, total, errors, facets: { level: list(counts.level), project: opts.project ? [] : list(counts.project) } }
}

/* ── deploy hooks, notifications, the team's email, webhooks ─── */

/** The site's deploy hooks: its CMS publishing to production, and a nightly preview of the staging branch. */
const SAMPLE_HOOKS = [
  { id: '3f9a0c1b2d4e', name: 'Sanity', branch: 'main', day: 9, hour: 14 },
  { id: '8b21e07d4c95', name: 'Nightly rebuild', branch: 'staging', day: 10, hour: 2 },
] as const

export function deployHooksOf(project: string, now: number): DeployHook[] {
  if (project !== 'docs') return []
  return SAMPLE_HOOKS.map((h) => ({ id: h.id, name: h.name, branch: h.branch, createdAt: monthStart(now) + (h.day - 1) * DAY + h.hour * HOUR, createdBy: 'maya' }))
}

/** A notification's sort key, as the sender writes it. */
const notificationId = (at: number, seed: string) => `${new Date(at).toISOString()}#${hex(rng(seed), 8)}`

/** A few notifications, newest first: one unread, one archived. */
export function notifications(now: number): Notification[] {
  const failed = deploymentsOf('listings', now).find((d) => d.status === 'error')
  const make = (minutesAgo: number, n: Omit<Notification, 'id' | 'at' | 'readAt' | 'archivedAt'>, read: boolean, archived = false): Notification => {
    const at = now - minutesAgo * MIN
    return { ...n, id: notificationId(at, `${n.type}:${minutesAgo}`), at, readAt: read ? at + 5 * MIN : null, archivedAt: archived ? at + 10 * MIN : null }
  }
  return [
    make(
      18,
      {
        type: 'deployment_failed',
        title: 'Deployment failed: listings',
        body: failed?.error ?? 'The build failed.',
        link: failed ? `/projects/listings/deployments/${failed.id}` : '/projects/listings/deployments',
        project: 'listings',
      },
      false,
    ),
    // The notifier's words (deploy/notify/lib.mjs `message`).
    make(
      7,
      {
        type: 'spend_fast',
        title: 'Fast spending: journal',
        body: 'journal spent $16.20 in the last hour, more than 10% of its monthly budget of $150.00. Nothing is paused for this; the budget still pauses it if reached.',
        link: '/settings/spend',
        project: 'journal',
      },
      false,
    ),
    make(
      3 * 60,
      {
        type: 'project_paused',
        title: 'Paused: bookings',
        body: 'bookings is paused because its monthly budget of $5.00 is reached ($5.00 spent): no function runs and no file is served, so nothing more is spent. Raise the budget, then resume in Settings → Spend.',
        link: '/settings/spend',
        project: 'bookings',
      },
      false,
    ),
    make(
      5 * 60,
      { type: 'budget_reached', title: '75% of budget: storefront', body: "$15.02 of storefront's budget of $20.00 for November is spent (75%). At 100% storefront is paused.", link: '/settings/spend', project: 'storefront' },
      true,
    ),
    make(3 * 60 + 12, { type: 'attack_detected', title: 'Attack detected', body: '198.51.100.180 sent 9,812 requests in 10 seconds and is blocked for 10 minutes.', link: '/projects/search/firewall/ddos', project: null }, true),
    make(26 * 60, { type: 'certificate_failed', title: 'Certificate renewal failed: shop.example.com', body: "The domain's DNS doesn't point here any more, so Let's Encrypt couldn't check it. The certificate runs out in 12 days.", link: '/projects/docs/domains', project: 'docs' }, true),
    make(3 * 24 * 60, { type: 'deployment_failed', title: 'Deployment failed: pyapp', body: 'app did not listen within 9 s: uvicorn still importing api/main.py', link: '/projects/pyapp/deployments', project: 'pyapp' }, true),
    make(6 * 24 * 60, { type: 'deployment_failed', title: 'Deployment failed: nodeapp', body: 'requirements.txt: curl_cffi 0.16.0 dropped okhttp4; pin curl_cffi==0.15.0', link: '/projects/nodeapp/deployments', project: 'nodeapp' }, true, true),
  ]
}

/** The install sends through SES from the team's domain. */
export function emailConfig(now: number): EmailConfig {
  return {
    mode: 'ses',
    fromEmail: 'notifications@acme.dev',
    fromName: 'forkrail',
    sesRegion: 'us-east-1',
    smtpHost: '',
    smtpPort: 587,
    smtpSecurity: 'starttls',
    smtpUser: '',
    passwordSaved: false,
    updatedAt: now - 2 * DAY,
    updatedBy: 'maya',
  }
}

/** SES with the domain verified but DKIM still waiting on its records, and the account in the sandbox. */
export function sesStatus(domain: string): SesStatus {
  const r = rng(`dkim:${domain}`)
  const token = () => Array.from({ length: 32 }, () => 'abcdefghijklmnopqrstuvwxyz234567'[Math.floor(r() * 32)]).join('')
  return {
    region: 'us-east-1',
    identity: domain === 'acme.dev' ? { verified: true, dkimStatus: 'PENDING', tokens: [token(), token(), token()] } : null,
    account: { production: false, max24h: 200, sent24h: 3, maxPerSecond: 1 },
  }
}

/** One webhook, for deployments of every project and attacks. */
export function webhooks(now: number): Webhook[] {
  return [
    {
      id: 'a7c3e9f01b24',
      url: 'https://hooks.acme.dev/forkrail',
      events: ['deployment.succeeded', 'deployment.error', 'deployment.promoted', 'attack.detected'],
      projects: 'all',
      createdAt: now - 5 * DAY,
      createdBy: 'maya',
      last: { at: now - 41 * MIN, type: 'deployment.succeeded', status: 200, ok: true, ms: 142, error: null },
    },
  ]
}

/** A webhook's last tries, newest first: one that failed and was tried again. */
export function webhookDeliveries(id: string, now: number): WebhookDelivery[] {
  const r = rng(`deliveries:${id}`)
  const rows: [number, string, number | null, number, string | null, number][] = [
    [41, 'deployment.succeeded', 200, 142, null, 1],
    [3 * 60 + 12, 'attack.detected', 200, 188, null, 1],
    [5 * 60 + 2, 'deployment.error', 200, 131, null, 2],
    [5 * 60 + 3, 'deployment.error', 502, 30_000, 'timed out after 30 s', 1],
    [26 * 60, 'deployment.promoted', 200, 97, null, 1],
    [2 * 24 * 60, 'deployment.succeeded', 200, 154, null, 1],
  ]
  return rows.map(([minutesAgo, type, status, ms, error, attempt]) => {
    const at = now - minutesAgo * MIN
    return { id: notificationId(at, `${id}:${minutesAgo}`), eventId: `evt_${hex(r, 16)}`, type, status: error ? null : status, ok: !error && status !== null && status < 300, ms, error, attempt, at }
  })
}
