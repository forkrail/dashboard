import { createFileRoute } from '@tanstack/react-router'

import { MiddlewareTab } from '#/components/obs-middleware'
import { useObsRange } from '#/components/observability-tabs'
import { projectTitle } from '#/components/project-name'
import { q } from '#/lib/api'

/** A project's Observability: Middleware. */
export const Route = createFileRoute('/_app/projects/$project/observability/middleware')({
  loaderDeps: ({ search }) => ({ range: search.range ?? '24h' }),
  loader: ({ context, params, deps }) => {
    void context.queryClient.prefetchQuery(q.middlewareStats(params.project, deps.range))
  },
  head: ({ params, matches }) => ({ meta: [{ title: `Middleware – Observability – ${projectTitle(matches, params.project)} – forkrail` }] }),
  component: ProjectTab,
})

function ProjectTab() {
  const { project } = Route.useParams()
  return <MiddlewareTab project={project} range={useObsRange()} />
}
