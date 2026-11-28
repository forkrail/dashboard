import { useEffect, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Loader2, Lock, UserMinus } from 'lucide-react'
import { toast } from 'sonner'

import { SettingCard } from '#/components/settings'
import { Face } from '#/components/project-logo'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { Input } from '#/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/components/ui/select'
import { addMember, findGithubUser, q, removeMember, setMemberRole } from '#/lib/api'
import type { Member } from '#/lib/data/types'
import { ago, useNow } from '#/lib/format'
import { SettingsSkeleton } from '#/components/skeletons'

export const Route = createFileRoute('/_app/settings/members')({
  pendingComponent: () => <SettingsSkeleton />,
  component: Members,
})

const ROLES = [
  { value: 'member', label: 'Member', can: 'Deploys, promotes and rolls back, and changes settings and env vars.' },
  { value: 'developer', label: 'Developer', can: 'Deploys previews and changes their env vars. Reaches production only by merging to the production branch.' },
  { value: 'viewer', label: 'Viewer', can: 'Sees everything and changes nothing.' },
  { value: 'owner', label: 'Owner', can: 'Does everything a member does, and manages members and the team.' },
]

/** One line for each role, in the order of how much it may do. */
function WhatRolesDo() {
  return (
    <dl className="grid max-w-2xl gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[6.5rem_1fr]">
      {['owner', 'member', 'developer', 'viewer'].map((value) => {
        const r = ROLES.find((x) => x.value === value)!
        return (
          <div key={r.value} className="contents">
            <dt className="font-medium">{r.label}</dt>
            <dd className="text-muted-foreground">{r.can}</dd>
          </div>
        )
      })}
    </dl>
  )
}

/** `value`, once it has stopped changing for `ms`. */
function useSettled<T>(value: T, ms: number) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return settled
}

function useRefresh() {
  const client = useQueryClient()
  return () => Promise.all([client.invalidateQueries({ queryKey: ['team-settings'] }), client.invalidateQueries({ queryKey: ['shell'] })])
}

function Members() {
  const { data } = useSuspenseQuery(q.teamSettings())
  const now = useNow(data.now, 60_000)
  const [removing, setRemoving] = useState<Member | null>(null)
  return (
    <div className="flex flex-col gap-6">
      {data.manage ? (
        <AddMember />
      ) : (
        <SettingCard
          title="Members"
          description="Everyone here signs in with their GitHub account, with one of four roles."
          hint={data.stored ? 'An owner of the team adds and removes members.' : 'Members are kept in the install’s database, which this deployment can’t reach yet.'}
        >
          <WhatRolesDo />
        </SettingCard>
      )}

      <section className="overflow-hidden rounded-2xl bg-card shadow-card">
        <div className="border-b px-5 py-3.5">
          <h2 className="title">
            {data.members.length} {data.members.length === 1 ? 'person' : 'people'}
          </h2>
        </div>
        {data.members.map((m) => (
          <MemberRow key={m.github} m={m} now={now} manage={data.manage} me={data.me} onRemove={() => setRemoving(m)} />
        ))}
      </section>
      {removing && <RemoveDialog m={removing} self={removing.id === data.me} onClose={() => setRemoving(null)} />}
    </div>
  )
}

function AddMember() {
  const refresh = useRefresh()
  const [typed, setTyped] = useState('')
  const [role, setRole] = useState('member')
  const [busy, setBusy] = useState(false)
  const login = typed.trim().replace(/^@/, '')
  const valid = /^[A-Za-z0-9-]{1,39}$/.test(login)
  const settled = useSettled(login, 400)
  const ready = valid && settled === login
  // Shown before anything is added: a mistyped username is somebody else's account.
  const found = useQuery({
    queryKey: ['github-user', settled.toLowerCase()],
    queryFn: () => findGithubUser({ data: { login: settled } }),
    enabled: ready,
    staleTime: 60_000,
    retry: false,
  })
  const person = ready && found.data && !found.data.organization && !found.data.already ? found.data : null

  const add = async () => {
    if (!person) return
    setBusy(true)
    try {
      await addMember({ data: { login: person.login, role } })
      toast.success(`${person.name ?? person.login} can sign in now`, { description: `With the GitHub account ${person.login}, as ${role === 'owner' ? 'an owner' : `a ${role}`}.` })
      setTyped('')
      await refresh()
    } catch (e) {
      toast.error('Not added', { description: (e as Error).message, duration: 15_000 })
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingCard
      title="Add a member"
      description="Anyone you add signs in with their GitHub account; nobody else can. Each role is described below."
      hint="They need no invitation: once added, they open the dashboard and choose Continue with GitHub."
      action={
        <Button size="sm" disabled={!person || busy} onClick={add}>
          {busy && <Loader2 className="animate-spin" />}
          Add
        </Button>
      }
    >
      <form
        className="flex max-w-xl flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void add()
        }}
      >
        <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="GitHub username" autoComplete="off" spellCheck={false} className="min-w-0 flex-1" aria-label="GitHub username" aria-describedby="found-user" />
        <Select value={role} onValueChange={setRole}>
          <SelectTrigger className="w-36" aria-label="Role">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ROLES.map((r) => (
              <SelectItem key={r.value} value={r.value}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </form>
      <div id="found-user" aria-live="polite" className="mt-3 flex min-h-10 items-center gap-3 text-sm">
        {!login ? null : !valid ? (
          <span className="text-muted-foreground">A GitHub username has letters, digits and dashes.</span>
        ) : !ready || found.isPending ? (
          <span className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Looking on GitHub…
          </span>
        ) : found.isError ? (
          <span className="text-error">{(found.error as Error).message}</span>
        ) : !found.data ? (
          <span className="text-muted-foreground">GitHub has no account named {login}.</span>
        ) : (
          <>
            <Face name={found.data.name ?? found.data.login} src={found.data.avatar} className="size-10" />
            <span className="min-w-0">
              <span className="block truncate font-medium">{found.data.name ?? found.data.login}</span>
              <span className="block truncate text-xs text-muted-foreground">
                github.com/{found.data.login}
                {found.data.organization ? ' · an organization, not a person' : found.data.already ? ' · already a member' : ''}
              </span>
            </span>
          </>
        )}
      </div>
      <div className="mt-2 border-t pt-4">
        <WhatRolesDo />
      </div>
    </SettingCard>
  )
}

function MemberRow({ m, now, manage, me, onRemove }: { m: Member; now: number; manage: boolean; me: number | null; onRemove: () => void }) {
  const refresh = useRefresh()
  const [busy, setBusy] = useState(false)
  const self = m.id !== undefined && m.id === me
  const changeable = manage && m.id !== undefined && !m.install
  const change = async (role: string) => {
    if (m.id === undefined) return
    setBusy(true)
    try {
      await setMemberRole({ data: { id: m.id, role } })
      toast.success(`${m.name} is now ${role === 'owner' ? 'an owner' : `a ${role}`}`)
      await refresh()
    } catch (e) {
      toast.error('Role not changed', { description: (e as Error).message, duration: 15_000 })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex items-center gap-3 border-b px-5 py-3 last:border-0">
      <Face name={m.name} src={m.avatar} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-medium">
          <span className="truncate">{m.name}</span>
          {self && (
            <Badge variant="secondary" className="font-normal">
              You
            </Badge>
          )}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          github.com/{m.github}
          {m.pending ? ' · hasn’t signed in yet' : m.lastSeenAt ? ` · last here ${ago(m.lastSeenAt, now)}` : ''}
          {m.joinedAt ? ` · added ${ago(m.joinedAt, now)}` : ''}
        </p>
      </div>
      {m.install && (
        <span className="hidden items-center gap-1 text-xs text-muted-foreground sm:flex" title={`One of the install's owners. Only someone with the AWS account changes that: forkrail owners rm ${m.github}`}>
          <Lock className="size-3.5" />
          Install owner
        </span>
      )}
      {changeable ? (
        <Select value={m.role.toLowerCase()} onValueChange={change} disabled={busy}>
          <SelectTrigger size="sm" className="w-32" aria-label={`${m.name}'s role`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ROLES.map((r) => (
              <SelectItem key={r.value} value={r.value}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Badge variant="outline" className="font-normal">
          {m.role}
        </Badge>
      )}
      {m.id !== undefined && !m.install && (manage || self) && (
        <Button variant="ghost" size="icon-sm" onClick={onRemove} aria-label={self ? 'Leave the team' : `Remove ${m.name}`} title={self ? 'Leave the team' : `Remove ${m.name}`}>
          <UserMinus />
        </Button>
      )}
    </div>
  )
}

function RemoveDialog({ m, self, onClose }: { m: Member; self: boolean; onClose: () => void }) {
  const refresh = useRefresh()
  const [busy, setBusy] = useState(false)
  const remove = async () => {
    if (m.id === undefined) return
    setBusy(true)
    try {
      await removeMember({ data: { id: m.id } })
      if (self) {
        window.location.assign('/sign-in')
        return
      }
      toast.success(`${m.name} is removed`, { description: 'They’re signed out everywhere within half a minute.' })
      await refresh()
      onClose()
    } catch (e) {
      toast.error('Not removed', { description: (e as Error).message, duration: 15_000 })
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{self ? 'Leave the team?' : `Remove ${m.name}?`}</DialogTitle>
          <DialogDescription>
            {self
              ? 'You’ll be signed out and can’t sign in again until an owner adds you.'
              : `${m.name} (github.com/${m.github}) is signed out and can’t sign in again until someone adds them. What they deployed stays as it is.`}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={remove} disabled={busy}>
            {busy && <Loader2 className="animate-spin" />}
            {self ? 'Leave' : 'Remove'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
