import { createFileRoute } from '@tanstack/react-router'

import { jobsQ } from '#/lib/jobs-api'
import { QueuesPage, WORKFLOWS_DESCRIPTION } from '#/components/workflows-view'
import { Page } from '#/components/common'
import { projectTitle } from '#/components/project-name'
import { PageSkeleton, PanelSkeleton } from '#/components/skeletons'

/** A project's queue topics and their consumers. */
export const Route = createFileRoute('/_app/projects/$project/workflows/queues/')({
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(jobsQ.topics(params.project))
  },
  head: ({ params, matches }) => ({ meta: [{ title: `Queues – ${projectTitle(matches, params.project)} – forkrail` }] }),
  pendingComponent: () => (
    <PageSkeleton title="Workflows" description={WORKFLOWS_DESCRIPTION}>
      <PanelSkeleton rows={4} />
    </PageSkeleton>
  ),
  component: Queues,
})

function Queues() {
  const { project } = Route.useParams()
  return (
    <Page>
      <QueuesPage project={project} />
    </Page>
  )
}
