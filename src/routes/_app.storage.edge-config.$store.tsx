import { createFileRoute } from '@tanstack/react-router'

import { Page } from '#/components/common'
import { EDGE_CONFIG_TABS, type EdgeConfigTab, EdgeConfigPage } from '#/components/edge-config-view'
import { PageSkeleton, PanelSkeleton } from '#/components/skeletons'
import { q } from '#/lib/api'

/** One Edge Config store: its items, how to read it, the projects that read it, its tokens, backups and settings. `tab` is the section. */
export const Route = createFileRoute('/_app/storage/edge-config/$store')({
  validateSearch: (search: Record<string, unknown>): { tab?: EdgeConfigTab } => ((EDGE_CONFIG_TABS as readonly unknown[]).includes(search.tab) ? { tab: search.tab as EdgeConfigTab } : {}),
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(q.edgeConfig(params.store))
    void context.queryClient.prefetchQuery(q.edgeConfigVersions(params.store))
  },
  pendingComponent: () => (
    <PageSkeleton title="Edge Config">
      <PanelSkeleton rows={8} />
    </PageSkeleton>
  ),
  head: () => ({ meta: [{ title: 'Edge Config – forkrail' }] }),
  component: StorePage,
})

function StorePage() {
  const { store } = Route.useParams()
  const { tab } = Route.useSearch()
  return (
    <Page>
      <EdgeConfigPage id={store} tab={tab} />
    </Page>
  )
}
