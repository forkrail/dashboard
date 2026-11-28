import { createFileRoute } from '@tanstack/react-router'

import { ObservabilityView } from '#/components/observability-view'
import { useObsRange } from '#/components/observability-tabs'
import { q } from '#/lib/api'

/** Every project's Observability: Overview. */
export const Route = createFileRoute('/_app/observability/')({
  loaderDeps: ({ search }) => ({ range: search.range ?? '24h' }),
  loader: ({ context, deps }) => {
    void context.queryClient.prefetchQuery(q.observability(undefined, deps.range))
    void context.queryClient.prefetchQuery(q.starts(undefined, deps.range))
  },
  head: () => ({ meta: [{ title: 'Observability – forkrail' }] }),
  component: TeamTab,
})

function TeamTab() {
  return <ObservabilityView range={useObsRange()} />
}
