import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'

import { useDashboard } from '#/components/agents-ui'
import { ConnectedApps } from '#/components/connected-apps'
import { Face } from '#/components/project-logo'
import { SettingCard } from '#/components/settings'
import { SettingsSkeleton } from '#/components/skeletons'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { endSessions, q, revokeTerminal } from '#/lib/api'
import { loginLine } from '#/lib/agents'
import { ago, dateTime, useNow } from '#/lib/format'
import { mcpGrants } from '#/lib/mcp-apps'

/** Your own account: who you are here, and the browsers you're signed in from. */
export const Route = createFileRoute('/_app/account/')({
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(q.account())
    void context.queryClient.prefetchQuery(mcpGrants())
  },
  pendingComponent: () => <SettingsSkeleton />,
  component: Account,
})

const ROLE = { owner: 'Owner', member: 'Member', developer: 'Developer', viewer: 'Viewer' }

/** A browser and system from a user-agent string, as much as a person needs to recognise it. */
function device(agent: string | null) {
  if (!agent) return 'A browser'
  const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'A browser'
  const system = /iPhone|iPad/.test(agent) ? 'iOS' : /Android/.test(agent) ? 'Android' : /Mac OS X/.test(agent) ? 'macOS' : /Windows/.test(agent) ? 'Windows' : /Linux/.test(agent) ? 'Linux' : ''
  return system ? `${browser} on ${system}` : browser
}

function Account() {
  const { data } = useSuspenseQuery(q.account())
  const dashboard = useDashboard()
  const client = useQueryClient()
  const now = useNow(data.now, 60_000)
  const [busy, setBusy] = useState<string | null>(null)
  const { viewer, sessions, terminals } = data
  const others = sessions.filter((s) => !s.current)

  const signOutTerminal = async (id: string, name: string) => {
    setBusy(id)
    try {
      await revokeTerminal({ data: { id } })
      toast.success(`${name} is signed out`)
      await client.invalidateQueries({ queryKey: ['account'] })
    } catch (e) {
      toast.error('Not signed out', { description: (e as Error).message, duration: 15_000 })
    } finally {
      setBusy(null)
    }
  }

  const end = async (which: { id: string } | { others: true }, done: string) => {
    setBusy('id' in which ? which.id : 'others')
    try {
      await endSessions({ data: which })
      toast.success(done)
      await client.invalidateQueries({ queryKey: ['account'] })
    } catch (e) {
      toast.error('Not signed out', { description: (e as Error).message, duration: 15_000 })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <SettingCard
        title="You"
        hint={
          viewer.via === 'github'
            ? 'Your name and picture come from your GitHub profile, each time you sign in.'
            : 'This dashboard is running on your own machine, without sign-in.'
        }
      >
        <div className="flex items-center gap-4">
          <Face name={viewer.name} src={viewer.avatar} className="size-14" />
          <div className="min-w-0">
            <p className="flex items-center gap-2 font-medium">
              <span className="truncate">{viewer.name}</span>
              <Badge variant="outline" className="font-normal">
                {ROLE[viewer.role]}
              </Badge>
            </p>
            <a href={`https://github.com/${viewer.login}`} target="_blank" rel="noreferrer" className="text-sm text-muted-foreground hover:text-foreground">
              github.com/{viewer.login}
            </a>
          </div>
        </div>
      </SettingCard>


      {viewer.via === 'github' && (
        <section className="overflow-hidden rounded-2xl bg-card shadow-card">
          <div className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
            <div>
              <h2 className="title">Where you’re signed in</h2>
              <p className="mt-1 text-sm text-muted-foreground">A browser stays signed in for 30 days after you last used it.</p>
            </div>
            <Button size="sm" variant="outline" disabled={!others.length || busy !== null} onClick={() => end({ others: true }, 'Signed out everywhere else')}>
              {busy === 'others' && <Loader2 className="animate-spin" />}
              Sign out the others
            </Button>
          </div>
          {sessions.map((s) => (
            <div key={s.id} className="flex items-center gap-3 border-b px-5 py-3 last:border-0">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <span className="truncate">{device(s.agent)}</span>
                  {s.current && (
                    <Badge variant="secondary" className="font-normal">
                      This browser
                    </Badge>
                  )}
                </p>
                <p className="truncate text-xs text-muted-foreground" title={`Signed in ${dateTime(s.createdAt)}`}>
                  {s.ip ? `${s.ip} · ` : ''}
                  {s.current ? 'in use now' : `last used ${ago(s.lastSeenAt, now)}`} · signed in {ago(s.createdAt, now)}
                </p>
              </div>
              {!s.current && (
                <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => end({ id: s.id }, 'That browser is signed out')}>
                  {busy === s.id && <Loader2 className="animate-spin" />}
                  Sign out
                </Button>
              )}
            </div>
          ))}
        </section>
      )}

      {viewer.via === 'github' && (
        <section className="overflow-hidden rounded-2xl bg-card shadow-card">
          <div className="border-b px-5 py-3.5">
            <h2 className="title">Terminals</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Machines where you ran <code className="font-mono text-[0.92em] text-foreground">forkrail login</code>. Each deploys as you, with your role, and stays signed in for 90 days after it was last used.
            </p>
          </div>
          {terminals.length === 0 && (
            <p className="px-5 py-4 text-sm text-muted-foreground">
              None yet. In a terminal, run <code className="font-mono text-[0.92em] text-foreground">{loginLine(dashboard)}</code> and approve it here.
            </p>
          )}
          {terminals.map((t) => (
            <div key={t.id} className="flex items-center gap-3 border-b px-5 py-3 last:border-0">
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-sm font-medium">{t.name}</p>
                <p className="truncate text-xs text-muted-foreground" title={`Signed in ${dateTime(t.createdAt)}`}>
                  {t.ip ? `${t.ip} · ` : ''}
                  {t.lastUsedAt ? `last used ${ago(t.lastUsedAt, now)}` : 'not used yet'} · signed in {ago(t.createdAt, now)}
                </p>
              </div>
              <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => signOutTerminal(t.id, t.name)}>
                {busy === t.id && <Loader2 className="animate-spin" />}
                Sign out
              </Button>
            </div>
          ))}
        </section>
      )}

      {viewer.via === 'github' && <ConnectedApps />}
    </div>
  )
}
