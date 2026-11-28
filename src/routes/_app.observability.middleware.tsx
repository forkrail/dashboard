import { createFileRoute } from '@tanstack/react-router'

import { MiddlewareTab } from '#/components/obs-middleware'
import { useObsRange } from '#/components/observability-tabs'
import { q } from '#/lib/api'

/** Every project's Observability: Middleware. */
export const Route = createFileRoute('/_app/observability/middleware')({
  loaderDeps: ({ search }) => ({ range: search.range ?? '24h' }),
  loader: ({ context, deps }) => {
    void context.queryClient.prefetchQuery(q.middlewareStats(undefined, deps.range))
  },
  head: () => ({ meta: [{ title: 'Middleware – Observability – forkrail' }] }),
  component: TeamTab,
})

function TeamTab() {
  return <MiddlewareTab range={useObsRange()} />
}
