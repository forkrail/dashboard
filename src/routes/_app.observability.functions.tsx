import { createFileRoute } from '@tanstack/react-router'

import { FunctionsTab } from '#/components/obs-functions'
import { useObsRange } from '#/components/observability-tabs'
import { q } from '#/lib/api'

/** Every project's Observability: Functions. */
export const Route = createFileRoute('/_app/observability/functions')({
  loaderDeps: ({ search }) => ({ range: search.range ?? '24h' }),
  loader: ({ context, deps }) => {
    void context.queryClient.prefetchQuery(q.functionStats(undefined, deps.range))
    void context.queryClient.prefetchQuery(q.starts(undefined, deps.range))
  },
  head: () => ({ meta: [{ title: 'Functions – Observability – forkrail' }] }),
  component: TeamTab,
})

function TeamTab() {
  return <FunctionsTab range={useObsRange()} />
}
