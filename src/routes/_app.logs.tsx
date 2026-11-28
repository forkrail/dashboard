import { createFileRoute, useNavigate } from '@tanstack/react-router'

import { LogsExplorer, startFilters, startLineFilters, viewOf } from '#/components/logs-explorer'
import { q } from '#/lib/api'
import type { LogView } from '#/lib/data/types'

/** The team's logs, in the view a link names (`view`: requests, all, runtime). */
type Search = { view?: LogView }

export const Route = createFileRoute('/_app/logs')({
  validateSearch: (search: Record<string, unknown>): Search => {
    const view = viewOf(search.view)
    return view ? { view } : {}
  },
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) => {
    if (deps.view === 'runtime') {
      void context.queryClient.prefetchQuery(q.lines(undefined, undefined, startLineFilters()))
      void context.queryClient.prefetchQuery(q.lineStats(undefined, undefined, startLineFilters()))
      return
    }
    void context.queryClient.prefetchQuery(q.logs(undefined, undefined, startFilters({ view: deps.view })))
    void context.queryClient.prefetchQuery(q.logStats(undefined, undefined, startFilters({ view: deps.view })))
  },
  head: () => ({ meta: [{ title: 'Logs – forkrail' }] }),
  component: TeamLogs,
})

function TeamLogs() {
  const { view } = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  return <LogsExplorer start={{ view }} onView={(v) => void navigate({ search: { view: v }, replace: true, resetScroll: false })} />
}
