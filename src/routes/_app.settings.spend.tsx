import { createFileRoute } from '@tanstack/react-router'

import { SpendSettings, SpendSettingsPending } from '#/components/spend'
import { q } from '#/lib/api'

export const Route = createFileRoute('/_app/settings/spend')({
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(q.spend())
  },
  pendingComponent: SpendSettingsPending,
  head: () => ({ meta: [{ title: 'Spend Management – forkrail' }] }),
  component: SpendSettings,
})
