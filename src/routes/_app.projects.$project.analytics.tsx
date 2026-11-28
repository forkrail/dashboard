import { Suspense } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'

import { AnalyticsControls, AnalyticsSkeleton, AnalyticsView, type AnalyticsAsk, type AnalyticsNav } from '#/components/analytics-view'
import { Page, PageHeader } from '#/components/common'
import { projectTitle } from '#/components/project-name'
import { q } from '#/lib/api'
import {
  WEB_DIMENSIONS,
  WEB_RANGE_DEFAULT,
  type WebDimension,
  type WebEnv,
  type WebFilters,
  type WebMetric,
  type WebRange,
  isWebEnv,
  isWebMetric,
  isWebRange,
  webFilters,
} from '#/lib/web-analytics'

/** What the address keeps: the window, the environment and the figure when they aren't the default, and each filter by its name. */
type AnalyticsSearch = { range?: WebRange; env?: WebEnv; metric?: WebMetric } & WebFilters

/** A filter typed into the address may read as a number or true: it's text all the same. */
const asText = (s: Record<string, unknown>) =>
  Object.fromEntries(WEB_DIMENSIONS.map((d) => [d, typeof s[d] === 'number' || typeof s[d] === 'boolean' ? String(s[d]) : s[d]]))

/** A project's Web Analytics (lib/web-analytics.ts). */
export const Route = createFileRoute('/_app/projects/$project/analytics')({
  validateSearch: (s: Record<string, unknown>): AnalyticsSearch => ({
    ...(isWebRange(s.range) && s.range !== WEB_RANGE_DEFAULT ? { range: s.range } : {}),
    ...(isWebEnv(s.env) && s.env !== 'production' ? { env: s.env } : {}),
    ...(isWebMetric(s.metric) && s.metric !== 'visitors' ? { metric: s.metric } : {}),
    ...webFilters(asText(s)),
  }),
  loaderDeps: ({ search }) => ({ range: search.range ?? WEB_RANGE_DEFAULT, env: search.env ?? 'production', filters: webFilters(search) }),
  loader: async ({ context, params, deps }) => {
    void context.queryClient.prefetchQuery(q.webStats(params.project, deps.range, deps.env, deps.filters))
    // Whether it's on, and the framework the guide starts with: read before the page is drawn, so the server draws what the client hydrates.
    await context.queryClient.ensureQueryData(q.projectNames()).catch(() => undefined)
  },
  head: ({ params, matches }) => ({ meta: [{ title: `Analytics – ${projectTitle(matches, params.project)} – forkrail` }] }),
  component: AnalyticsPage,
})

function AnalyticsPage() {
  const { project } = Route.useParams()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const set = (patch: Partial<AnalyticsSearch>, replace = false) => void navigate({ search: (s) => ({ ...s, ...patch }), replace, resetScroll: false })
  const nav: AnalyticsNav = {
    setRange: (range) => set({ range: range === WEB_RANGE_DEFAULT ? undefined : range }, true),
    setEnv: (env) => set({ env: env === 'production' ? undefined : env }, true),
    setMetric: (metric) => set({ metric: metric === 'visitors' ? undefined : metric }, true),
    setFilter: (d: WebDimension, v) => set({ [d]: v }),
    clearFilters: () => set(Object.fromEntries(WEB_DIMENSIONS.map((d) => [d, undefined]))),
  }
  const ask: AnalyticsAsk = {
    project,
    range: search.range ?? WEB_RANGE_DEFAULT,
    env: search.env ?? 'production',
    metric: search.metric ?? 'visitors',
    filters: webFilters(search),
  }
  return (
    <Page>
      <PageHeader
        title="Analytics"
        description="Who visits this project's pages, where they came from and what they did."
        actions={<AnalyticsControls ask={ask} nav={nav} />}
        // The pickers stay at the top right, level with the title, whether it's on or off: the description wraps
        // beside them instead. Below a laptop's width they go under it, still on the right.
        className="lg:flex-nowrap lg:items-start"
        actionsClassName="sm:ml-auto lg:shrink-0 lg:flex-nowrap"
      />
      <Suspense fallback={<AnalyticsSkeleton />}>
        <AnalyticsView ask={ask} nav={nav} />
      </Suspense>
    </Page>
  )
}
