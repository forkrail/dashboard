import { createFileRoute } from '@tanstack/react-router'

import { FirewallSettings } from '#/components/firewall-settings'
import { q } from '#/lib/api'

export const Route = createFileRoute('/_app/projects/$project/firewall/settings')({
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(q.firewallVersions(params.project))
    void context.queryClient.prefetchQuery(q.domains(params.project))
  },
  component: Settings,
})

function Settings() {
  const { project } = Route.useParams()
  return <FirewallSettings project={project} />
}
