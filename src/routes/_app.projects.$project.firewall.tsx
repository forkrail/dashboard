import { Outlet, createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import { Page, PageHeader } from '#/components/common'
import { AttackModeButton, FIREWALL_DESCRIPTION, FirewallTabs } from '#/components/firewall-section'
import { projectTitle } from '#/components/project-name'
import { q } from '#/lib/api'
import { type FwRange, isFwRange } from '#/lib/firewall'

/** The window the section's traffic pages show, kept as the tabs change. */
type Search = { range?: FwRange }

/** A project's Firewall section: what it did (Overview, Traffic, Blocked), the routers' own limits (DDoS), and its rules (Settings). */
export const Route = createFileRoute('/_app/projects/$project/firewall')({
  validateSearch: (search: Record<string, unknown>): Search => (isFwRange(search.range) ? { range: search.range } : {}),
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(q.firewall(params.project))
    void context.queryClient.prefetchQuery(q.firewallMitigations(params.project))
  },
  head: ({ params, matches }) => ({ meta: [{ title: `Firewall – ${projectTitle(matches, params.project)} – forkrail` }] }),
  component: ProjectFirewall,
})

function ProjectFirewall() {
  const { project } = Route.useParams()
  const { range } = Route.useSearch()
  const view = useQuery(q.firewall(project))
  return (
    <Page>
      <PageHeader title="Firewall" description={FIREWALL_DESCRIPTION} actions={<AttackModeButton project={project} />} />
      <FirewallTabs project={project} range={range} pending={view.data?.pending.length} />
      <Outlet />
    </Page>
  )
}
