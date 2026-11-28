import { createFileRoute } from '@tanstack/react-router'

import { FirewallBlocked, type BlockedSearch } from '#/components/firewall-blocked'
import { q } from '#/lib/api'
import { ACTED, type TrafficAction } from '#/lib/firewall'

/** What a link may open the list with: one action (`action`), one rule or IP block by id (`rule`). */
export const Route = createFileRoute('/_app/projects/$project/firewall/blocked')({
  validateSearch: (search: Record<string, unknown>): BlockedSearch => ({
    ...(ACTED.includes(search.action as TrafficAction) ? { action: search.action as TrafficAction } : {}),
    ...(typeof search.rule === 'string' && /^[\w-]{1,64}$/.test(search.rule) ? { rule: search.rule } : {}),
  }),
  loaderDeps: ({ search }) => ({ range: search.range ?? '24h', action: search.action, rule: search.rule }),
  loader: ({ context, params, deps }) => {
    void context.queryClient.prefetchInfiniteQuery(q.firewallEvents(params.project, deps.range, deps.action ? [deps.action] : undefined, deps.rule))
  },
  component: Blocked,
})

function Blocked() {
  const { project } = Route.useParams()
  const search = Route.useSearch()
  return <FirewallBlocked project={project} search={search} />
}
