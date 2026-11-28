import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useSuspenseQuery } from '@tanstack/react-query'

import { Soon } from '#/components/common'
import { HostingChoice } from '#/components/dialogs'
import { SettingCard } from '#/components/settings'
import { Badge } from '#/components/ui/badge'
import { q } from '#/lib/api'
import { SettingsSkeleton } from '#/components/skeletons'

export const Route = createFileRoute('/_app/settings/hosting')({
  pendingComponent: () => <SettingsSkeleton />,
  head: () => ({ meta: [{ title: 'Hosting – forkrail' }] }),
  component: HostingPage,
})

const REGION_NAMES: Record<string, string> = { 'us-east-1': 'Washington, D.C., USA', 'us-west-1': 'San Francisco, USA' }

function HostingPage() {
  const { data } = useSuspenseQuery(q.teamSettings())
  const { team } = data
  const [hosting, setHosting] = useState(team.hosting.kind)
  return (
    <div className="flex flex-col gap-6">
      <SettingCard
        title="Where your apps run"
        description="In your own AWS account, where you pay AWS directly, or in ours at the same prices. Moving between them keeps every domain and URL."
        hint={`Connected with the AWS profile "${team.hosting.profile}". forkrail Cloud comes later.`}
        action={<Soon />}
      >
        <HostingChoice value={hosting} onChange={(v) => v === 'own-aws' && setHosting(v)} />
      </SettingCard>
      <SettingCard title="Regions" description="Where your functions can run. Each project picks from these in its settings." hint="More regions are coming.">
        <div className="grid max-w-lg gap-2">
          {team.hosting.regions.map((r) => (
            <div key={r} className="flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm">
              <span className="font-mono text-xs">{r}</span>
              <span className="text-muted-foreground">{REGION_NAMES[r] ?? r}</span>
              <Badge variant="outline" className="ml-auto font-normal">
                Active
              </Badge>
            </div>
          ))}
        </div>
      </SettingCard>
    </div>
  )
}
