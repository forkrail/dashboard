import { createFileRoute } from '@tanstack/react-router'

import { jobsQ } from '#/lib/jobs-api'
import { RunPage } from '#/components/workflows-view'
import { Page } from '#/components/common'
import { PageSkeleton, PanelSkeleton } from '#/components/skeletons'

/** One workflow run: its steps top to bottom, and cancelling or running it again. */
export const Route = createFileRoute('/_app/projects/$project/workflows/$run')({
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(jobsQ.run(params.project, params.run))
  },
  head: () => ({ meta: [{ title: 'Workflow run – forkrail' }] }),
  pendingComponent: () => (
    <PageSkeleton title="Workflow run">
      <PanelSkeleton rows={8} />
    </PageSkeleton>
  ),
  component: Run,
})

function Run() {
  const { project, run } = Route.useParams()
  return (
    <Page>
      <RunPage project={project} run={run} />
    </Page>
  )
}
