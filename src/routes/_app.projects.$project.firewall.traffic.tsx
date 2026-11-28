import { createFileRoute } from '@tanstack/react-router'

import { FirewallTraffic, type TrafficSearch } from '#/components/firewall-traffic'
import { q } from '#/lib/api'
import { type Dimension, type TrafficAction, TRAFFIC_ACTIONS, isDimension } from '#/lib/firewall'

/** What a link may open the page with: which requests (`show`), and a value to look at (`dim`, `value`, by `by`). */
export const Route = createFileRoute('/_app/projects/$project/firewall/traffic')({
  validateSearch: (search: Record<string, unknown>): TrafficSearch => {
    const show = search.show === 'acted' || (TRAFFIC_ACTIONS as readonly string[]).includes(String(search.show)) ? (search.show as 'acted' | TrafficAction) : undefined
    const value = typeof search.value === 'string' || typeof search.value === 'number' ? String(search.value).slice(0, 2000) : undefined
    return {
      ...(show ? { show } : {}),
      ...(isDimension(search.dim) && value !== undefined ? { dim: search.dim as Dimension, value } : {}),
      ...(isDimension(search.by) ? { by: search.by as Dimension } : {}),
    }
  },
  loaderDeps: ({ search }) => ({ range: search.range ?? '24h' }),
  loader: ({ context, params, deps }) => {
    void context.queryClient.prefetchQuery(q.firewallTop(params.project, deps.range, 'ip'))
  },
  component: Traffic,
})

function Traffic() {
  const { project } = Route.useParams()
  const search = Route.useSearch()
  return <FirewallTraffic project={project} search={search} />
}
