import { createFileRoute } from '@tanstack/react-router'

import { Page } from '#/components/common'
import { PageSkeleton, PanelSkeleton } from '#/components/skeletons'
import { StorageList } from '#/components/storage-view'
import { q } from '#/lib/api'

/** The install's storage: its Files and Edge Config stores, and its Postgres, Redis and SQLite databases, made at providers in your own accounts there. */
export const Route = createFileRoute('/_app/storage/')({
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(q.edgeConfigs())
    void context.queryClient.prefetchQuery(q.filesStores())
    void context.queryClient.prefetchQuery(q.databases())
  },
  pendingComponent: () => (
    <PageSkeleton title="Storage">
      <PanelSkeleton rows={4} />
    </PageSkeleton>
  ),
  head: () => ({ meta: [{ title: 'Storage – forkrail' }] }),
  component: () => (
    <Page>
      <StorageList />
    </Page>
  ),
})
