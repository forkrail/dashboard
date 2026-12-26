import { createFileRoute } from '@tanstack/react-router'

import { CdnOverviewView } from '#/components/cdn-section'
import { useObsRange } from '#/components/observability-tabs'
import { q } from '#/lib/api'

export const Route = createFileRoute('/_app/projects/$project/cdn/')({
  loaderDeps: ({ search }) => ({ range: search.range ?? '24h' }),
  loader: ({ context, params, deps }) => {
    void context.queryClient.prefetchQuery(q.cdnOverview(params.project, deps.range))
  },
  component: Overview,
})

function Overview() {
  const { project } = Route.useParams()
  const range = useObsRange()
  return <CdnOverviewView project={project} range={range} />
}
