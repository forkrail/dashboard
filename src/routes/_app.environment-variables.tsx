import { createFileRoute } from '@tanstack/react-router'

import { Page } from '#/components/common'
import { EnvView } from '#/components/env-view'
import { q } from '#/lib/api'
import { PageSkeleton, PanelSkeleton, ToolbarSkeleton } from '#/components/skeletons'

export const Route = createFileRoute('/_app/environment-variables')({
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(q.env())
  },
  pendingComponent: EnvPending,
  head: () => ({ meta: [{ title: 'Environment variables – forkrail' }] }),
  component: () => (
    <Page>
      <EnvView />
    </Page>
  ),
})

function EnvPending() {
  return (
    <PageSkeleton title="Environment variables" description="Every variable your projects set, and which projects set it. Values stay on the server.">
      <PanelSkeleton rows={2} className="mb-6" />
      <ToolbarSkeleton />
      <PanelSkeleton rows={10} />
    </PageSkeleton>
  )
}
