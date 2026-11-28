import { createFileRoute } from '@tanstack/react-router'

import { RoutingRulesView } from '#/components/routing-rules-view'
import { q } from '#/lib/api'
import { PanelSkeleton } from '#/components/skeletons'

export const Route = createFileRoute('/_app/projects/$project/routing/rules')({
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(q.routingVersions(params.project, 'routes'))
    void context.queryClient.prefetchQuery(q.routingRules(params.project))
  },
  pendingComponent: RulesPending,
  component: ProjectRules,
})

function ProjectRules() {
  const { project } = Route.useParams()
  return <RoutingRulesView project={project} />
}

function RulesPending() {
  return <PanelSkeleton rows={4} />
}
