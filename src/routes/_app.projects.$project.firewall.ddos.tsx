import { createFileRoute } from '@tanstack/react-router'

import { FirewallDdos } from '#/components/firewall-ddos'
import { q } from '#/lib/api'

export const Route = createFileRoute('/_app/projects/$project/firewall/ddos')({
  loaderDeps: ({ search }) => ({ range: search.range ?? '24h' }),
  loader: ({ context, params, deps }) => {
    void context.queryClient.prefetchQuery(q.firewallShield(deps.range))
    void context.queryClient.prefetchQuery(q.project(params.project))
  },
  component: Ddos,
})

function Ddos() {
  const { project } = Route.useParams()
  const { range } = Route.useSearch()
  return <FirewallDdos project={project} range={range ?? '24h'} />
}
