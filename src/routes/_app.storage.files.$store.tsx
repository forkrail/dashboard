import { createFileRoute } from '@tanstack/react-router'

import { Page } from '#/components/common'
import { FILES_TABS, type FilesTab, FilesStorePage } from '#/components/files-view'
import { PageSkeleton, PanelSkeleton } from '#/components/skeletons'
import { q } from '#/lib/api'

type Search = { folder?: string; tab?: FilesTab }

/** One Files store: its files, how to use it, the projects that use it, its tokens and settings. `folder` is the folder open, `tab` the section. */
export const Route = createFileRoute('/_app/storage/files/$store')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(typeof search.folder === 'string' && search.folder.endsWith('/') ? { folder: search.folder } : {}),
    ...((FILES_TABS as readonly unknown[]).includes(search.tab) ? { tab: search.tab as FilesTab } : {}),
  }),
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(q.filesStore(params.store))
  },
  pendingComponent: () => (
    <PageSkeleton title="Files">
      <PanelSkeleton rows={8} />
    </PageSkeleton>
  ),
  head: () => ({ meta: [{ title: 'Files – forkrail' }] }),
  component: StorePage,
})

function StorePage() {
  const { store } = Route.useParams()
  const { folder, tab } = Route.useSearch()
  return (
    <Page>
      <FilesStorePage id={store} folder={folder ?? ''} tab={tab ?? (folder ? 'browse' : undefined)} />
    </Page>
  )
}
