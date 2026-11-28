import { Suspense } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useSuspenseQuery } from '@tanstack/react-query'

import { DeploymentsTable } from '#/components/deployments-table'
import { Page, PageHeader } from '#/components/common'
import { PanelSkeleton, ToolbarSkeleton } from '#/components/skeletons'
import { q } from '#/lib/api'
import { useNow } from '#/lib/format'

export const Route = createFileRoute('/_app/deployments')({
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(q.deployments())
  },
  head: () => ({ meta: [{ title: 'Deployments – forkrail' }] }),
  component: TeamDeployments,
})

function TeamDeployments() {
  return (
    <Page>
      <PageHeader title="Deployments" description="Every deployment across your projects, newest first." />
      <Suspense
        fallback={
          <>
            <ToolbarSkeleton />
            <PanelSkeleton rows={10} />
          </>
        }
      >
        <Deployments />
      </Suspense>
    </Page>
  )
}

function Deployments() {
  const { data } = useSuspenseQuery(q.deployments())
  const now = useNow(data.now, 1_000)
  return <DeploymentsTable deployments={data.deployments} now={now} showProject />
}
