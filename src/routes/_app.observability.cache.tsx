import { createFileRoute } from '@tanstack/react-router'

import { CacheTab } from '#/components/obs-cache'
import { useObsRange } from '#/components/observability-tabs'
import { q } from '#/lib/api'

/** Every project's Observability: Cache. */
export const Route = createFileRoute('/_app/observability/cache')({
  loaderDeps: ({ search }) => ({ range: search.range ?? '24h' }),
  loader: ({ context, deps }) => {
    void context.queryClient.prefetchQuery(q.cacheSplit(undefined, deps.range))
    void context.queryClient.prefetchQuery(q.cachePaths(undefined, deps.range))
  },
  head: () => ({ meta: [{ title: 'Cache – Observability – forkrail' }] }),
  component: TeamTab,
})

function TeamTab() {
  return <CacheTab range={useObsRange()} />
}
