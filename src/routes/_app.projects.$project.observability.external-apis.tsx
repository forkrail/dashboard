import { createFileRoute } from '@tanstack/react-router'

import { ExternalTab } from '#/components/obs-external'
import { useObsRange } from '#/components/observability-tabs'
import { projectTitle } from '#/components/project-name'
import { q } from '#/lib/api'

/** A project's Observability: External APIs. */
export const Route = createFileRoute('/_app/projects/$project/observability/external-apis')({
  loaderDeps: ({ search }) => ({ range: search.range ?? '24h' }),
  loader: ({ context, params, deps }) => {
    void context.queryClient.prefetchQuery(q.externalStats(params.project, deps.range))
  },
  head: ({ params, matches }) => ({ meta: [{ title: `External APIs – Observability – ${projectTitle(matches, params.project)} – forkrail` }] }),
  component: ProjectTab,
})

function ProjectTab() {
  const { project } = Route.useParams()
  return <ExternalTab project={project} range={useObsRange()} />
}
