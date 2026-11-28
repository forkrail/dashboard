import type { Framework, ProjectRef } from './data/types'

/*
 * Web Analytics: who visits a project's pages, from where, on what, and the
 * events its pages send. It's off until someone switches it on for the project
 * (the routing table's `projects.<name>.analytics`, crates/common/src/routes.rs);
 * then the routers answer `/_forkrail/insights/*` and `/_vercel/insights/*`
 * themselves (crates/router/src/insights.rs), so pages load the script with
 * `@forkrail/analytics`, or `@vercel/analytics` unchanged, and nothing goes to Vercel. Each page view lands in ClickHouse's
 * `web_events`: server/web-analytics.ts reads it, and
 * server/web-analytics-sample.ts makes it up for FORKRAIL_DATA=sample.
 *
 * No cookies: a visitor is a number the routers derive from the address, the
 * browser and the project with a salt that changes every day (UTC), so the same
 * person is a new visitor the next day, and neither is stored.
 */

const HOUR = 3_600_000
const DAY = 24 * HOUR

export const WEB_RANGES = [
  { value: '24h', label: 'Last 24 hours', bucketMs: HOUR, count: 24 },
  { value: '7d', label: 'Last 7 days', bucketMs: DAY, count: 7 },
  { value: '30d', label: 'Last 30 days', bucketMs: DAY, count: 30 },
  { value: '90d', label: 'Last 3 months', bucketMs: DAY, count: 90 },
  { value: '12m', label: 'Last 12 months', bucketMs: 7 * DAY, count: 53 },
] as const
export type WebRange = (typeof WEB_RANGES)[number]['value']
export const WEB_RANGE_DEFAULT: WebRange = '7d'
export const isWebRange = (v: unknown): v is WebRange => WEB_RANGES.some((r) => r.value === v)

/**
 * The window a range covers: whole buckets from the epoch (UTC), the last one
 * still filling, and the window as long before it that the change compares with.
 */
export function webWindow(range: WebRange, now: number) {
  const { bucketMs, count } = WEB_RANGES.find((r) => r.value === range)!
  const end = Math.floor(now / bucketMs) * bucketMs
  const from = end - (count - 1) * bucketMs
  return { bucketMs, count, from, to: now, previousFrom: from - (now - from) }
}

export const WEB_ENVS = [
  { value: 'production', label: 'Production' },
  { value: 'preview', label: 'Preview' },
  { value: 'all', label: 'All environments' },
] as const
export type WebEnv = (typeof WEB_ENVS)[number]['value']
export const isWebEnv = (v: unknown): v is WebEnv => WEB_ENVS.some((e) => e.value === v)

/** What the chart draws and the lists count: bounce rate's lists count visitors. */
export const WEB_METRICS = ['visitors', 'views', 'bounce'] as const
export type WebMetric = (typeof WEB_METRICS)[number]
export const isWebMetric = (v: unknown): v is WebMetric => WEB_METRICS.some((m) => m === v)

/**
 * What a row of the page can filter by, as the address names it (`?country=DE`).
 * `event` keeps the visitors who sent that event; `flag` (`name=value`) those
 * whose events carried that flag's value.
 */
export const WEB_DIMENSIONS = [
  'path',
  'route',
  'host',
  'referrer',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'country',
  'device',
  'browser',
  'os',
  'event',
  'flag',
] as const
export type WebDimension = (typeof WEB_DIMENSIONS)[number]
export type WebFilters = Partial<Record<WebDimension, string>>

export const DIMENSION_WORDS: Record<WebDimension, string> = {
  path: 'Page',
  route: 'Route',
  host: 'Hostname',
  referrer: 'Referrer',
  utm_source: 'UTM source',
  utm_medium: 'UTM medium',
  utm_campaign: 'UTM campaign',
  utm_term: 'UTM term',
  utm_content: 'UTM content',
  country: 'Country',
  device: 'Device',
  browser: 'Browser',
  os: 'OS',
  event: 'Event',
  flag: 'Flag',
}

/** The longest value a filter takes: the routers cut paths at 512 characters (insights.rs `MAX_PATH`). */
const MAX_FILTER = 512

/** The filters in a request or an address, the rest dropped. */
export function webFilters(v: unknown): WebFilters {
  const out: WebFilters = {}
  if (!v || typeof v !== 'object') return out
  for (const d of WEB_DIMENSIONS) {
    const x = (v as Record<string, unknown>)[d]
    if (typeof x === 'string' && x.length > 0 && x.length <= MAX_FILTER) out[d] = x
  }
  return out
}

/** A flag filter's name and value (`name=value`); null for one without `=`. */
export function flagOf(v: string): { name: string; value: string } | null {
  const i = v.indexOf('=')
  return i > 0 ? { name: v.slice(0, i), value: v.slice(i + 1) } : null
}

/** A list row: how many visitors, and how many page views (an event's: how many times it was sent). */
export type WebRow = { key: string; visitors: number; views: number }

/** The lists the page shows, one per dimension. */
export type WebLists = Record<WebDimension, WebRow[]>

export type WebTotals = { visitors: number; views: number; bounce: number | null }

export type WebStats = {
  range: WebRange
  env: WebEnv
  bucketMs: number
  /** False where this install's ClickHouse has no `web_events` table yet (deploy/aws/clickhouse/schema.sql). */
  recorded: boolean
  /** When the project's first page view or event came in; null if none ever has, for the setup guide. */
  first: number | null
  /** When these were read. Each server keeps its own copy a few seconds, so a page keeps the newer of two (lib/api.ts `newer`). */
  at: number
  totals: WebTotals
  /** The window as long just before, for the change. */
  previous: WebTotals
  /** Visitors and page views per bucket, and the share of the sessions started in it that saw one page. */
  series: { t: number; visitors: number; views: number; bounce: number | null }[]
  lists: WebLists
  /** The properties of the event filtered by, by key and value. */
  properties: { key: string; value: string; visitors: number; count: number }[]
}

/** How many rows a list keeps: the panel shows the first, the dialog all of them. */
export const LIST_ROWS = 100

export const noLists = (): WebLists => Object.fromEntries(WEB_DIMENSIONS.map((d) => [d, []])) as unknown as WebLists

/** The change from the window before, in percent; null when there's nothing to compare with. */
export function change(now: number | null, before: number | null): number | null {
  if (now == null || before == null || before === 0) return null
  return ((now - before) / before) * 100
}

/* ── which projects show it ──────────────────────────────────── */

/** Frameworks that serve an API, not pages people visit: no page loads the script. */
const BACKENDS = new Set<Framework>(['fastapi', 'django', 'flask', 'express', 'hono', 'fastify', 'koa', 'nestjs', 'python', 'node', 'go', 'rust'])

/**
 * Whether a project's sidebar shows Analytics: a website (its framework, or
 * static files), or one with Analytics switched on whatever it is. An API
 * (FastAPI, Express...) has no pages to count, so it doesn't.
 */
export const showsAnalytics = (ref: Pick<ProjectRef, 'site' | 'framework' | 'analytics'>) => ref.analytics || ref.site || !BACKENDS.has(ref.framework)

/* ── getting started ─────────────────────────────────────────── */

/**
 * The package pages load the script with: forkrail's own (forkrail's
 * packages/analytics). Vercel's MIT `@vercel/analytics` works unchanged too: the
 * routers answer its requests as Vercel would.
 */
export const PACKAGE = '@forkrail/analytics'
export const VERCEL_PACKAGE = '@vercel/analytics'

export const MANAGERS = [
  { value: 'npm', label: 'npm', install: `npm i ${PACKAGE}` },
  { value: 'pnpm', label: 'pnpm', install: `pnpm add ${PACKAGE}` },
  { value: 'yarn', label: 'yarn', install: `yarn add ${PACKAGE}` },
  { value: 'bun', label: 'bun', install: `bun add ${PACKAGE}` },
] as const
export type Manager = (typeof MANAGERS)[number]['value']

/** The script tag a page without a package loads (served by the routers). */
export const SCRIPT_TAG = `<script>
  window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
</script>
<script defer src="/_forkrail/insights/script.js"></script>`

/**
 * How a framework loads it: where, and the lines to add there, as short as
 * they can be (the import and the component, or the one call).
 */
export type Guide = { key: string; label: string; file: string; where?: string; code: string; package: boolean }

const component = (entry: string) => `import { Analytics } from '${PACKAGE}/${entry}'

<Analytics />`

export const GUIDES: Guide[] = [
  { key: 'nextjs', label: 'Next.js', file: 'app/layout.tsx', where: 'in <body>', package: true, code: component('next') },
  { key: 'nextjs-pages', label: 'Next.js (Pages Router)', file: 'pages/_app.tsx', where: 'after <Component />', package: true, code: component('next') },
  {
    key: 'tanstack',
    label: 'TanStack Start',
    file: 'src/routes/__root.tsx',
    package: true,
    code: `import { inject } from '${PACKAGE}'

inject()`,
  },
  { key: 'react', label: 'React', file: 'src/App.tsx', package: true, code: component('react') },
  { key: 'remix', label: 'React Router / Remix', file: 'app/root.tsx', where: 'in <body>', package: true, code: component('remix') },
  {
    key: 'sveltekit',
    label: 'SvelteKit',
    file: 'src/routes/+layout.ts',
    package: true,
    code: `import { injectAnalytics } from '${PACKAGE}/sveltekit'

injectAnalytics()`,
  },
  {
    key: 'nuxt',
    label: 'Nuxt',
    file: 'nuxt.config.ts',
    package: true,
    code: `export default defineNuxtConfig({
  modules: ['${PACKAGE}/nuxt'],
})`,
  },
  { key: 'vue', label: 'Vue', file: 'src/App.vue', where: 'in the template', package: true, code: component('vue') },
  {
    key: 'astro',
    label: 'Astro',
    file: 'src/layouts/Layout.astro',
    where: 'in <body>',
    package: true,
    code: `---
import Analytics from '${PACKAGE}/astro'
---

<Analytics />`,
  },
  { key: 'html', label: 'Other (script tag)', file: 'each page', where: 'in <head>', package: false, code: SCRIPT_TAG },
]

/** The guide for a project's framework, the script tag for one without a package of its own. */
export function guideFor(framework: Framework | undefined): Guide['key'] {
  switch (framework) {
    case 'nextjs':
      return 'nextjs'
    case 'tanstack-start':
      return 'tanstack'
    case 'sveltekit':
      return 'sveltekit'
    case 'nuxt':
      return 'nuxt'
    case 'vue':
      return 'vue'
    case 'astro':
      return 'astro'
    case 'remix':
    case 'react-router':
      return 'remix'
    case 'vite':
    case 'create-react-app':
    case 'gatsby':
    case 'preact':
      return 'react'
    default:
      return 'html'
  }
}

/** How a custom event is sent from the browser and from the server, with the package. */
export const EVENT_CODE = `import { track } from '${PACKAGE}'

track('Signup', { plan: 'pro' })`

export const SERVER_EVENT_CODE = `import { track } from '${PACKAGE}/server'

await track('Checkout', { total: 42 })`
