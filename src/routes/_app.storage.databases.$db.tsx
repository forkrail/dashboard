import { createFileRoute } from '@tanstack/react-router'

import { Page } from '#/components/common'
import { DB_TABS, type DbTab, DatabasePage } from '#/components/databases-view'
import { PageSkeleton, PanelSkeleton } from '#/components/skeletons'
import { q } from '#/lib/api'

/** One Postgres, Redis or SQLite database: how to use it, the projects it's connected to, its settings. `tab` is the section. */
export const Route = createFileRoute('/_app/storage/databases/$db')({
  validateSearch: (search: Record<string, unknown>): { tab?: DbTab } => ((DB_TABS as readonly unknown[]).includes(search.tab) ? { tab: search.tab as DbTab } : {}),
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(q.database(params.db))
  },
  pendingComponent: () => (
    <PageSkeleton title="Database">
      <PanelSkeleton rows={8} />
    </PageSkeleton>
  ),
  head: () => ({ meta: [{ title: 'Database – forkrail' }] }),
  component: DbPage,
})

function DbPage() {
  const { db } = Route.useParams()
  const { tab } = Route.useSearch()
  return (
    <Page>
      <DatabasePage id={db} tab={tab} />
    </Page>
  )
}
