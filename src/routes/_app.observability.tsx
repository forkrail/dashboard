import { Suspense } from 'react'
import { Outlet, createFileRoute } from '@tanstack/react-router'

import { ObsSkeleton, ObsTabs, ObsToolbar, rangeSearch } from '#/components/observability-tabs'
import { Page, PageHeader } from '#/components/common'

/** Every project's Observability: its tabs (lib/observability.ts), each over the window in the address. */
export const Route = createFileRoute('/_app/observability')({
  validateSearch: rangeSearch,
  component: TeamObservability,
})

function TeamObservability() {
  return (
    <Page>
      <PageHeader title="Observability" description="Traffic, functions, the calls apps make and the cache, across every project." />
      <ObsTabs />
      <ObsToolbar />
      <Suspense fallback={<ObsSkeleton />}>
        <Outlet />
      </Suspense>
    </Page>
  )
}
