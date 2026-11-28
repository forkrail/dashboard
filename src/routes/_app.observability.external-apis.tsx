import { createFileRoute } from '@tanstack/react-router'

import { ExternalTab } from '#/components/obs-external'
import { useObsRange } from '#/components/observability-tabs'
import { q } from '#/lib/api'

/** Every project's Observability: External APIs. */
export const Route = createFileRoute('/_app/observability/external-apis')({
  loaderDeps: ({ search }) => ({ range: search.range ?? '24h' }),
  loader: ({ context, deps }) => {
    void context.queryClient.prefetchQuery(q.externalStats(undefined, deps.range))
  },
  head: () => ({ meta: [{ title: 'External APIs – Observability – forkrail' }] }),
  component: TeamTab,
})

function TeamTab() {
  return <ExternalTab range={useObsRange()} />
}
