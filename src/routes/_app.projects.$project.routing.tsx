import { Outlet, createFileRoute } from '@tanstack/react-router'

import { Page, PageHeader } from '#/components/common'
import { ROUTING_SECTION_DESCRIPTION, RoutingTabs } from '#/components/routing-section'

/** A project's Routing section: the order requests go through, its bulk redirects and its routing rules. */
export const Route = createFileRoute('/_app/projects/$project/routing')({
  component: ProjectRouting,
})

function ProjectRouting() {
  const { project } = Route.useParams()
  return (
    <Page>
      <PageHeader title="Routing" description={ROUTING_SECTION_DESCRIPTION} />
      <RoutingTabs project={project} />
      <Outlet />
    </Page>
  )
}
