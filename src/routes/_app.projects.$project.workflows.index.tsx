import { createFileRoute } from '@tanstack/react-router'

import { jobsQ } from '#/lib/jobs-api'
import { WORKFLOWS_DESCRIPTION, WorkflowsPage } from '#/components/workflows-view'
import { Page } from '#/components/common'
import { projectTitle } from '#/components/project-name'
import { PageSkeleton, PanelSkeleton } from '#/components/skeletons'

/** A project's workflow runs of the last 30 days. */
export const Route = createFileRoute('/_app/projects/$project/workflows/')({
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(jobsQ.runs(params.project))
  },
  head: ({ params, matches }) => ({ meta: [{ title: `Workflows – ${projectTitle(matches, params.project)} – forkrail` }] }),
  pendingComponent: () => (
    <PageSkeleton title="Workflows" description={WORKFLOWS_DESCRIPTION}>
      <PanelSkeleton rows={8} />
    </PageSkeleton>
  ),
  component: Workflows,
})

function Workflows() {
  const { project } = Route.useParams()
  return (
    <Page>
      <WorkflowsPage project={project} />
    </Page>
  )
}
