import { createFileRoute } from '@tanstack/react-router'

import { RequestsTab } from '#/components/obs-requests'
import { useObsRange } from '#/components/observability-tabs'
import { q } from '#/lib/api'

/** Every project's Observability: Requests. */
export const Route = createFileRoute('/_app/observability/requests')({
  loaderDeps: ({ search }) => ({ range: search.range ?? '24h' }),
  loader: ({ context, deps }) => {
    void context.queryClient.prefetchQuery(q.requestStats(undefined, deps.range))
  },
  head: () => ({ meta: [{ title: 'Requests – Observability – forkrail' }] }),
  component: TeamTab,
})

function TeamTab() {
  return <RequestsTab range={useObsRange()} />
}
