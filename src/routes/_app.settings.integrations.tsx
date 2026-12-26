import { createFileRoute } from '@tanstack/react-router'

import { IntegrationsSettings } from '#/components/databases-view'
import { SettingsSkeleton } from '#/components/skeletons'
import { q } from '#/lib/api'

/** Team settings → Integrations: your accounts at database providers, which the Storage page makes databases in. */
export const Route = createFileRoute('/_app/settings/integrations')({
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(q.databases())
  },
  pendingComponent: () => <SettingsSkeleton />,
  head: () => ({ meta: [{ title: 'Integrations – forkrail' }] }),
  component: IntegrationsSettings,
})
