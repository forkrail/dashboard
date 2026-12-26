import { createFileRoute } from '@tanstack/react-router'

import { CdnCachesView } from '#/components/cdn-section'
import { useObsRange } from '#/components/observability-tabs'
import { q } from '#/lib/api'

export const Route = createFileRoute('/_app/projects/$project/cdn/caches')({
  loaderDeps: ({ search }) => ({ range: search.range ?? '24h' }),
  loader: ({ context, params, deps }) => {
    void context.queryClient.prefetchQuery(q.cdnOverview(params.project, deps.range))
    void context.queryClient.prefetchQuery(q.cachePurges(params.project))
  },
  component: Caches,
})

function Caches() {
  const { project } = Route.useParams()
  const range = useObsRange()
  return <CdnCachesView project={project} range={range} />
}
