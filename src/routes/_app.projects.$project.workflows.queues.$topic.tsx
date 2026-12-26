import { createFileRoute } from '@tanstack/react-router'

import { jobsQ } from '#/lib/jobs-api'
import { TopicPage } from '#/components/workflows-view'
import { Page } from '#/components/common'
import { PageSkeleton, PanelSkeleton } from '#/components/skeletons'

/** One queue topic: its numbers, its consumers and the messages that gave up. */
export const Route = createFileRoute('/_app/projects/$project/workflows/queues/$topic')({
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(jobsQ.topic(params.project, params.topic))
  },
  head: ({ params }) => ({ meta: [{ title: `${params.topic} – Queues – forkrail` }] }),
  pendingComponent: () => (
    <PageSkeleton title="Queue">
      <PanelSkeleton rows={6} />
    </PageSkeleton>
  ),
  component: TopicRoute,
})

function TopicRoute() {
  const { project, topic } = Route.useParams()
  return (
    <Page>
      <TopicPage project={project} topic={topic} />
    </Page>
  )
}
