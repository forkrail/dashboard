import { createFileRoute, useNavigate } from '@tanstack/react-router'

import { LogsExplorer, rangeFor, startFilters, startLineFilters, viewOf, type LogsStart } from '#/components/logs-explorer'
import { LOG_RANGES, q, type LogRange } from '#/lib/api'
import type { LogView } from '#/lib/data/types'
import { SCHEDULE_KEY } from '#/lib/schedules'

/**
 * What a link may open the logs with: a view (`view`: requests, all,
 * runtime), a schedule's runs (`schedule`, keys joined by commas), a request
 * to open (`request`, finishing at `at`), a search (`q`), a range, and one
 * deployment's requests (`deployment`).
 */
type Search = { view?: LogView; schedule?: string; request?: string; at?: number; q?: string; range?: LogRange; deployment?: string }

function startOf(search: Search): LogsStart {
  const keys = search.schedule?.split(',').filter((k) => SCHEDULE_KEY.test(k)) ?? []
  const open = search.request && search.at ? { id: search.request, at: search.at } : undefined
  return {
    // A link to one request opens it among every request, whatever answered it.
    view: search.view ?? (open ? 'all' : undefined),
    range: search.range ?? (open ? rangeFor(open.at, Date.now()) : undefined),
    facets: keys.length ? { schedule: keys } : undefined,
    text: search.q,
    open,
    deployment: search.deployment,
  }
}

export const Route = createFileRoute('/_app/projects/$project/logs')({
  validateSearch: (search: Record<string, unknown>): Search => {
    const schedule = typeof search.schedule === 'number' ? String(search.schedule) : search.schedule
    const range = typeof search.range === 'string' && Object.hasOwn(LOG_RANGES, search.range) ? (search.range as LogRange) : undefined
    const view = viewOf(search.view)
    return {
      ...(view ? { view } : {}),
      ...(typeof schedule === 'string' && schedule.length <= 1000 ? { schedule } : {}),
      ...(typeof search.request === 'string' && /^[\w-]{1,64}$/.test(search.request) ? { request: search.request } : {}),
      ...(typeof search.at === 'number' && Number.isFinite(search.at) ? { at: search.at } : {}),
      ...(typeof search.q === 'string' || typeof search.q === 'number' ? { q: String(search.q).slice(0, 200) } : {}),
      ...(range ? { range } : {}),
      ...(/^[a-z0-9-]{1,64}$/.test(String(search.deployment ?? '')) ? { deployment: String(search.deployment) } : {}),
    }
  },
  loaderDeps: ({ search }) => search,
  loader: ({ context, params, deps }) => {
    const start = startOf(deps)
    if (start.view === 'runtime') {
      void context.queryClient.prefetchQuery(q.lines(params.project, start.range, startLineFilters(start)))
      void context.queryClient.prefetchQuery(q.lineStats(params.project, start.range, startLineFilters(start)))
      return
    }
    void context.queryClient.prefetchQuery(q.logs(params.project, start.range, startFilters(start)))
    void context.queryClient.prefetchQuery(q.logStats(params.project, start.range, startFilters(start)))
  },
  component: ProjectLogs,
})

function ProjectLogs() {
  const { project } = Route.useParams()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  // A new link (another schedule, another request) starts the page again; a view picked here only
  // goes in the address, so a reload or a copied link opens it.
  const { view: _view, ...link } = search
  return (
    <LogsExplorer
      key={JSON.stringify(link)}
      project={project}
      start={startOf(search)}
      onView={(view) => void navigate({ search: (s) => ({ ...s, view }), replace: true, resetScroll: false })}
    />
  )
}
