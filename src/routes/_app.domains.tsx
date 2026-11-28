import { createFileRoute } from '@tanstack/react-router'

import { Page } from '#/components/common'
import { DomainsView } from '#/components/domains-view'
import { q } from '#/lib/api'
import { PageSkeleton, PanelSkeleton, ToolbarSkeleton } from '#/components/skeletons'

export const Route = createFileRoute('/_app/domains')({
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(q.domains())
  },
  pendingComponent: DomainsPending,
  head: () => ({ meta: [{ title: 'Domains – forkrail' }] }),
  component: () => (
    <Page>
      <DomainsView />
    </Page>
  ),
})

function DomainsPending() {
  return (
    <PageSkeleton title="Domains" description="Every domain across your projects.">
      <ToolbarSkeleton />
      <PanelSkeleton rows={10} />
    </PageSkeleton>
  )
}
