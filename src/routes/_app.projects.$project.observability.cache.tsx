import { createFileRoute } from '@tanstack/react-router'

import { CacheTab } from '#/components/obs-cache'
import { useObsRange } from '#/components/observability-tabs'
import { projectTitle } from '#/components/project-name'
import { q } from '#/lib/api'

/** A project's Observability: Cache. */
export const Route = createFileRoute('/_app/projects/$project/observability/cache')({
  loaderDeps: ({ search }) => ({ range: search.range ?? '24h' }),
  loader: ({ context, params, deps }) => {
    void context.queryClient.prefetchQuery(q.cacheSplit(params.project, deps.range))
    void context.queryClient.prefetchQuery(q.cachePaths(params.project, deps.range))
  },
  head: ({ params, matches }) => ({ meta: [{ title: `Cache – Observability – ${projectTitle(matches, params.project)} – forkrail` }] }),
  component: ProjectTab,
})

function ProjectTab() {
  const { project } = Route.useParams()
  return <CacheTab project={project} range={useObsRange()} />
}
