import { Link, createFileRoute } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'

import { RoutingOverview } from '#/components/routing-section'
import { q } from '#/lib/api'

/** The steps every request goes through, in order, and what each answered: from CDN → Overview's button. */
export const Route = createFileRoute('/_app/projects/$project/cdn/routing-order')({
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(q.routingTraffic(params.project))
    void context.queryClient.prefetchQuery(q.routingVersions(params.project, 'redirects'))
    void context.queryClient.prefetchQuery(q.routingVersions(params.project, 'routes'))
    void context.queryClient.prefetchQuery(q.project(params.project))
  },
  component: Order,
})

function Order() {
  const { project } = Route.useParams()
  return (
    <>
      <Link to="/projects/$project/cdn" params={{ project }} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" />
        Overview
      </Link>
      <RoutingOverview project={project} />
    </>
  )
}
