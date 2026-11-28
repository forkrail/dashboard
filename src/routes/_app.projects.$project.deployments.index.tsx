import { Suspense } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useSuspenseQuery } from '@tanstack/react-query'

import { DeploymentsTable } from '#/components/deployments-table'
import { Page, PageHeader } from '#/components/common'
import { PanelSkeleton, ToolbarSkeleton } from '#/components/skeletons'
import { q } from '#/lib/api'
import { useNow } from '#/lib/format'

export const Route = createFileRoute('/_app/projects/$project/deployments/')({
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(q.deployments(params.project))
  },
  component: ProjectDeployments,
})

function ProjectDeployments() {
  const { project } = Route.useParams()
  return (
    <Page>
      <PageHeader title="Deployments" description="Each deployment keeps its own URL and function version, so any of them can serve production again." />
      <Suspense
        fallback={
          <>
            <ToolbarSkeleton />
            <PanelSkeleton rows={8} />
          </>
        }
      >
        <Deployments project={project} />
      </Suspense>
    </Page>
  )
}

function Deployments({ project }: { project: string }) {
  const { data } = useSuspenseQuery(q.deployments(project))
  const now = useNow(data.now, 1_000)
  return <DeploymentsTable deployments={data.deployments} now={now} />
}
