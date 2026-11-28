import { createFileRoute } from '@tanstack/react-router'

import { RoutingOverview } from '#/components/routing-section'
import { q } from '#/lib/api'

export const Route = createFileRoute('/_app/projects/$project/routing/')({
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(q.routingTraffic(params.project))
    void context.queryClient.prefetchQuery(q.routingVersions(params.project, 'redirects'))
    void context.queryClient.prefetchQuery(q.routingVersions(params.project, 'routes'))
    void context.queryClient.prefetchQuery(q.project(params.project))
  },
  component: Overview,
})

function Overview() {
  const { project } = Route.useParams()
  return <RoutingOverview project={project} />
}
