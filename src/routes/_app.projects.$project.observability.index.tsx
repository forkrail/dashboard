import { createFileRoute } from '@tanstack/react-router'

import { ObservabilityView } from '#/components/observability-view'
import { useObsRange } from '#/components/observability-tabs'
import { projectTitle } from '#/components/project-name'
import { q } from '#/lib/api'

/** A project's Observability: Overview. */
export const Route = createFileRoute('/_app/projects/$project/observability/')({
  loaderDeps: ({ search }) => ({ range: search.range ?? '24h' }),
  loader: ({ context, params, deps }) => {
    void context.queryClient.prefetchQuery(q.observability(params.project, deps.range))
    void context.queryClient.prefetchQuery(q.starts(params.project, deps.range))
  },
  head: ({ params, matches }) => ({ meta: [{ title: `Observability – ${projectTitle(matches, params.project)} – forkrail` }] }),
  component: ProjectTab,
})

function ProjectTab() {
  const { project } = Route.useParams()
  return <ObservabilityView project={project} range={useObsRange()} />
}
