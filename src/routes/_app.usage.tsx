import { createFileRoute } from '@tanstack/react-router'

import { UsagePending, UsageRoutePage } from '#/components/usage-page'
import { q } from '#/lib/api'
import { periodFromSearch, validateUsageSearch } from '#/lib/usage-search'

/*
 * What the period has cost, by what was used and by project. Scope controls
 * (billing period or custom date range, environment, single/multi-project) sit
 * at the top right so they visibly govern the summary figures, chart and
 * breakdown below. Only period changes fetch from the server; environment and
 * project filters run instantaneously on the client against the period's slices.
 * The page is components/usage-page.tsx.
 */
export const Route = createFileRoute('/_app/usage')({
  validateSearch: validateUsageSearch,
  loaderDeps: ({ search }) => periodFromSearch(search),
  loader: ({ context, deps }) => {
    void context.queryClient.prefetchQuery(q.usage(deps))
    void context.queryClient.prefetchQuery(q.spend())
    void context.queryClient.prefetchQuery(q.projectNames())
  },
  pendingComponent: UsagePending,
  head: () => ({ meta: [{ title: 'Usage – forkrail' }] }),
  component: UsageRoutePage,
})
