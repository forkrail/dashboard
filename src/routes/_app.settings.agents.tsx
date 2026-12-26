import { createFileRoute } from '@tanstack/react-router'

import { AgentsSettings } from '#/components/agents-page'
import { q } from '#/lib/api'
import { mcpGrants } from '#/lib/mcp-apps'

/** Team settings, Agents & CLI: the CLI, coding agents and chat apps. */
export const Route = createFileRoute('/_app/settings/agents')({
  head: () => ({ meta: [{ title: 'Agents & CLI – forkrail' }] }),
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(q.account())
    void context.queryClient.prefetchQuery(mcpGrants())
  },
  component: AgentsSettings,
})
