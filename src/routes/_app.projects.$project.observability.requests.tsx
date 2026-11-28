import { createFileRoute } from '@tanstack/react-router'

import { RequestsTab } from '#/components/obs-requests'
import { useObsRange } from '#/components/observability-tabs'
import { projectTitle } from '#/components/project-name'
import { q } from '#/lib/api'

/** A project's Observability: Requests. */
export const Route = createFileRoute('/_app/projects/$project/observability/requests')({
  loaderDeps: ({ search }) => ({ range: search.range ?? '24h' }),
  loader: ({ context, params, deps }) => {
    void context.queryClient.prefetchQuery(q.requestStats(params.project, deps.range))
  },
  head: ({ params, matches }) => ({ meta: [{ title: `Requests – Observability – ${projectTitle(matches, params.project)} – forkrail` }] }),
  component: ProjectTab,
})

function ProjectTab() {
  const { project } = Route.useParams()
  return <RequestsTab project={project} range={useObsRange()} />
}
