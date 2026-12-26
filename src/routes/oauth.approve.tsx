import { useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useQuery } from '#/lib/react-query'
import { Check, Loader2, MessagesSquare, TriangleAlert, X } from 'lucide-react'

import { Logo } from '#/components/common'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import { useArmed } from '#/lib/armed'
import { decideMcpAsk, mcpAsk } from '#/lib/mcp-apps'
import type { AskingApp } from '#/server/mcp/oauth'

/*
 * What a person sees when a chat app (claude.ai, ChatGPT, …) asks to use forkrail as them
 * (server/mcp/oauth.ts): which app, where it takes them back to, and what it could do. They
 * connect it or not; either way the browser goes back to the app.
 *
 * Anyone can register an app under any name, so the title says where it goes back to, which can't
 * be made up, and the name is only what the app calls itself. Only a few sites are asked about
 * without a warning (oauth.ts KNOWN_SITES), and a no sends nobody on to any other.
 */
export const Route = createFileRoute('/oauth/approve')({
  head: () => ({ meta: [{ title: 'Connect an app – forkrail' }] }),
  validateSearch: (search: Record<string, unknown>): { ask: string } => ({ ask: typeof search.ask === 'string' ? search.ask : '' }),
  component: Approve,
})

const CAN = {
  member: 'deploy, promote and roll back any project, set env vars and add domains',
  developer: 'deploy previews of any project, change their env vars, and read deployments and logs. It can’t change production',
  viewer: 'list projects and deployments, and read their logs. It can’t deploy',
}

function Shell({ title, description, children }: { title: string; description?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <main className="flex min-h-svh items-center justify-center bg-canvas px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <Logo className="mb-4 size-9" />
          <CardTitle className="display text-2xl [overflow-wrap:anywhere]">{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        {children && <CardContent className="flex flex-col gap-4">{children}</CardContent>}
      </Card>
    </main>
  )
}

function Problem({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-lg bg-error-soft px-3 py-2.5 text-sm text-foreground ring-1 ring-error/25">
      {children}
    </p>
  )
}

/** Where the app is, never what it calls itself. */
const placeOf = (app: AskingApp) => (app.kind === 'site' ? app.back : app.kind === 'local' ? 'a program on this computer' : 'an app on this computer')

const warningOf = (app: AskingApp) =>
  app.known ? null : `Anyone can give an app this name. Connect it only if you started this ${app.kind === 'site' ? `at ${app.back}` : 'from it'} just now.`

function Approve() {
  const { ask } = Route.useSearch()
  const client = useQueryClient()
  const { data, isPending, error } = useQuery(mcpAsk(ask))
  const armed = useArmed()
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null)
  const [done, setDone] = useState<{ approved: boolean; to: string } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  if (isPending) {
    return (
      <Shell title="Connect an app">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Reading what the app asks for…
        </p>
      </Shell>
    )
  }
  if (error) return <Shell title="Connect an app" description={error.message} />

  const { checked, as, role, team } = data
  if (!checked.ok) {
    return (
      <Shell title="This app can’t connect">
        <Problem>{checked.error}</Problem>
        {checked.back && (
          <Button variant="outline" onClick={() => window.location.assign(checked.back!)}>
            Back to the app
          </Button>
        )}
      </Shell>
    )
  }

  const { app } = checked
  const warning = warningOf(app)

  if (done) {
    return (
      <Shell
        title={done.approved ? 'Connected' : 'Not connected'}
        description={done.approved ? 'Going back to the app. If nothing happens, you can close this tab.' : 'You can close this tab.'}
      >
        {done.approved ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Check className="size-4 shrink-0 text-success" />
            <span>
              It’s listed under{' '}
              <Link to="/account" className="text-foreground underline underline-offset-4">
                Account
              </Link>
              , where you can disconnect it.
            </span>
          </p>
        ) : (
          <Button variant="outline" onClick={() => window.location.assign(done.to)}>
            Back to the app
          </Button>
        )}
      </Shell>
    )
  }

  const decide = async (approve: boolean) => {
    setBusy(approve ? 'yes' : 'no')
    setFailed(null)
    try {
      const { redirect } = await decideMcpAsk({ data: { ask, approve } })
      setDone({ approved: approve, to: redirect })
      void client.invalidateQueries({ queryKey: ['account'] })
      // Someone who said no to a stranger isn't sent on to it.
      if (approve || !warning) window.location.assign(redirect)
    } catch (e) {
      setFailed((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Shell title={`Connect ${placeOf(app)}?`} description="An app asks to use Forkrail as you.">
      <div className="rounded-xl bg-muted/60 px-4 py-3.5 ring-1 ring-border">
        <p className="flex items-center gap-2 text-sm font-medium">
          <MessagesSquare className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{app.known ? app.name : `Calls itself “${app.name}”`}</span>
        </p>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Takes you back to <span className="font-mono text-foreground [overflow-wrap:anywhere]">{app.back}</span>
        </p>
      </div>
      {warning && (
        <p className="flex gap-2 rounded-lg bg-warning-soft px-3 py-2.5 text-sm text-foreground ring-1 ring-warning/25">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{warning}</span>
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        It will act as <b className="font-medium text-foreground">@{as}</b> in <b className="font-medium text-foreground">{team}</b>, with a {role}’s rights: it can {CAN[role]}. Disconnect it under Account at any time; it ends by itself
        90 days after it was last used.
      </p>
      {failed && <Problem>{failed}</Problem>}
      <div className="flex gap-2">
        <Button className="flex-1" disabled={busy !== null || !armed} onClick={() => decide(true)}>
          {busy === 'yes' ? <Loader2 className="animate-spin" /> : <Check />}
          Connect
        </Button>
        <Button variant="outline" disabled={busy !== null} onClick={() => decide(false)}>
          {busy === 'no' ? <Loader2 className="animate-spin" /> : <X />}
          Cancel
        </Button>
      </div>
    </Shell>
  )
}
