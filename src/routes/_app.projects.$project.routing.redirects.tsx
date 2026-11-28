import { createFileRoute } from '@tanstack/react-router'

import { RedirectsView } from '#/components/redirects-view'
import { q } from '#/lib/api'
import { PanelSkeleton, ToolbarSkeleton } from '#/components/skeletons'

export const Route = createFileRoute('/_app/projects/$project/routing/redirects')({
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(q.routingVersions(params.project, 'redirects'))
    void context.queryClient.prefetchInfiniteQuery(q.redirects(params.project))
  },
  pendingComponent: RedirectsPending,
  component: ProjectRedirects,
})

function ProjectRedirects() {
  const { project } = Route.useParams()
  return <RedirectsView project={project} />
}

function RedirectsPending() {
  return (
    <>
      <ToolbarSkeleton />
      <PanelSkeleton rows={6} />
    </>
  )
}
