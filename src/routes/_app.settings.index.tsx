import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { toast } from 'sonner'

import { Copyable, Soon } from '#/components/common'
import { SaveButton, SettingCard } from '#/components/settings'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '#/components/ui/input-group'
import { q, renameTeam } from '#/lib/api'
import { dateTime } from '#/lib/format'
import { SettingsSkeleton } from '#/components/skeletons'

export const Route = createFileRoute('/_app/settings/')({
  pendingComponent: () => <SettingsSkeleton />,
  component: General,
})

function General() {
  const { data } = useSuspenseQuery(q.teamSettings())
  const client = useQueryClient()
  const { team } = data
  const [name, setName] = useState(team.name)
  const [busy, setBusy] = useState(false)
  const clean = name.trim().replace(/\s+/g, ' ')
  const save = async () => {
    setBusy(true)
    try {
      await renameTeam({ data: { name: clean } })
      toast.success(`The team is now “${clean}”`)
      await Promise.all([client.invalidateQueries({ queryKey: ['team-settings'] }), client.invalidateQueries({ queryKey: ['shell'] })])
    } catch (e) {
      toast.error('Name not saved', { description: (e as Error).message, duration: 15_000 })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-6">
      <SettingCard
        title="Team name"
        description="The name shown in the sidebar and at the top of every page."
        hint={data.manage ? 'Up to 32 characters.' : data.stored ? 'An owner of the team can change it.' : 'It can be changed once an owner has signed in with GitHub.'}
        action={data.manage ? <SaveButton dirty={!!clean && clean !== team.name} busy={busy} onClick={save} /> : undefined}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (data.manage && clean && clean !== team.name) void save()
          }}
        >
          <Input value={name} onChange={(e) => setName(e.target.value.slice(0, 32))} disabled={!data.manage || busy} className="max-w-sm" aria-label="Team name" />
        </form>
      </SettingCard>
      <SettingCard
        title="Team URL"
        description="Your team's address on forkrail. Changing it moves the dashboard URL; project domains stay as they are."
        hint="Lowercase letters, digits and dashes."
        action={<Soon />}
      >
        <InputGroup className="max-w-sm">
          <InputGroupAddon>
            <InputGroupText>forkrail.com/</InputGroupText>
          </InputGroupAddon>
          <InputGroupInput value={team.slug} disabled readOnly aria-label="Team URL" />
        </InputGroup>
      </SettingCard>
      <SettingCard title="Team ID" description="Used by the CLI and the API to refer to this team." hint={team.createdAt ? `Created ${dateTime(team.createdAt)}` : undefined}>
        <div className="inline-flex rounded-lg border bg-muted/40 px-3 py-1.5">
          <Copyable text={`team_${team.slug}`} />
        </div>
      </SettingCard>
      <SettingCard
        danger
        title="Delete team"
        description={`Removes the team, its ${data.projects} projects, their deployments, domains and logs. The Lambda functions and routers in your AWS account are deleted too.`}
        hint="This can't be undone."
        action={
          <span className="flex items-center gap-2">
            <Soon />
            <Button variant="destructive" size="sm" disabled>
              Delete team
            </Button>
          </span>
        }
      />
    </div>
  )
}
