import { Suspense } from 'react'
import { Outlet, createFileRoute } from '@tanstack/react-router'

import { ObsSkeleton, ObsTabs, ObsToolbar, rangeSearch } from '#/components/observability-tabs'
import { Page, PageHeader } from '#/components/common'
import { q } from '#/lib/api'

/** A project's Observability: its tabs (lib/observability.ts), each over the window in the address. */
export const Route = createFileRoute('/_app/projects/$project/observability')({
  validateSearch: rangeSearch,
  loader: async ({ context, params }) => {
    // Its tabs show Middleware, and Cache what's kept, for a Next.js project: the project is read before the page is drawn,
    // so the server draws what the client hydrates (a project the parent finds missing says so there).
    await context.queryClient.ensureQueryData(q.project(params.project)).catch(() => undefined)
  },
  component: ProjectObservability,
})

function ProjectObservability() {
  const { project } = Route.useParams()
  return (
    <Page>
      <PageHeader title="Observability" description="Traffic, functions, the calls the app makes and the cache, for this project." />
      <ObsTabs project={project} />
      <ObsToolbar />
      <Suspense fallback={<ObsSkeleton />}>
        <Outlet />
      </Suspense>
    </Page>
  )
}
