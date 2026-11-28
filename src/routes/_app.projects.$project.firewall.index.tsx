import { createFileRoute } from '@tanstack/react-router'

import { FirewallOverview } from '#/components/firewall-overview'
import { q } from '#/lib/api'

export const Route = createFileRoute('/_app/projects/$project/firewall/')({
  loaderDeps: ({ search }) => ({ range: search.range ?? '24h' }),
  loader: ({ context, params, deps }) => {
    void context.queryClient.prefetchQuery(q.firewallOverview(params.project, deps.range))
  },
  component: Overview,
})

function Overview() {
  const { project } = Route.useParams()
  const { range } = Route.useSearch()
  return <FirewallOverview project={project} range={range ?? '24h'} />
}
