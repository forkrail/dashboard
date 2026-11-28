import { createFileRoute } from '@tanstack/react-router'

import { Page } from '#/components/common'
import { EnvView } from '#/components/env-view'
import { q } from '#/lib/api'
import { PageSkeleton, PanelSkeleton, ToolbarSkeleton } from '#/components/skeletons'

export const Route = createFileRoute('/_app/projects/$project/environment-variables')({
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(q.env(params.project))
  },
  pendingComponent: EnvPending,
  component: ProjectEnv,
})

function ProjectEnv() {
  const { project } = Route.useParams()
  return (
    <Page>
      <EnvView project={project} />
    </Page>
  )
}

function EnvPending() {
  return (
    <PageSkeleton title="Environment variables" description="Set when a deployment is created. Change one and redeploy for it to apply.">
      <PanelSkeleton rows={2} className="mb-6" />
      <ToolbarSkeleton />
      <PanelSkeleton rows={6} />
    </PageSkeleton>
  )
}
