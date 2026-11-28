import { createFileRoute } from '@tanstack/react-router'

import { FunctionsTab } from '#/components/obs-functions'
import { useObsRange } from '#/components/observability-tabs'
import { projectTitle } from '#/components/project-name'
import { q } from '#/lib/api'

/** A project's Observability: Functions. */
export const Route = createFileRoute('/_app/projects/$project/observability/functions')({
  loaderDeps: ({ search }) => ({ range: search.range ?? '24h' }),
  loader: ({ context, params, deps }) => {
    void context.queryClient.prefetchQuery(q.functionStats(params.project, deps.range))
    void context.queryClient.prefetchQuery(q.starts(params.project, deps.range))
  },
  head: ({ params, matches }) => ({ meta: [{ title: `Functions – Observability – ${projectTitle(matches, params.project)} – forkrail` }] }),
  component: ProjectTab,
})

function ProjectTab() {
  const { project } = Route.useParams()
  return <FunctionsTab project={project} range={useObsRange()} />
}
