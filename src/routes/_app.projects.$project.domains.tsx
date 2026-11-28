import { createFileRoute } from '@tanstack/react-router'

import { Page } from '#/components/common'
import { DomainsView } from '#/components/domains-view'
import { q } from '#/lib/api'
import { PageSkeleton, PanelSkeleton } from '#/components/skeletons'

export const Route = createFileRoute('/_app/projects/$project/domains')({
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(q.domains(params.project))
  },
  pendingComponent: DomainsPending,
  component: ProjectDomains,
})

function ProjectDomains() {
  const { project } = Route.useParams()
  return (
    <Page>
      <DomainsView project={project} />
    </Page>
  )
}

function DomainsPending() {
  return (
    <PageSkeleton title="Domains" description="Production, a branch or a redirect, on your own domains.">
      <PanelSkeleton rows={3} />
    </PageSkeleton>
  )
}
