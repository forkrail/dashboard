import { createFileRoute } from '@tanstack/react-router'

import { FirewallSettings } from '#/components/firewall-settings'
import { q } from '#/lib/api'

export const Route = createFileRoute('/_app/projects/$project/firewall/settings')({
  // A group of rules open, or the default rules (`default`), on a page of its own (components/firewall-groups.tsx).
  validateSearch: (search: Record<string, unknown>): { group?: string } => (typeof search.group === 'string' && /^[\w-]{1,64}$/.test(search.group) ? { group: search.group } : {}),
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(q.firewallVersions(params.project))
    void context.queryClient.prefetchQuery(q.domains(params.project))
  },
  component: Settings,
})

function Settings() {
  const { project } = Route.useParams()
  const { group } = Route.useSearch()
  return <FirewallSettings project={project} group={group} />
}
