import { useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '#/lib/react-query'
import { Check, Loader2, SquareTerminal, X } from 'lucide-react'

import { Logo } from '#/components/common'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import { Input } from '#/components/ui/input'
import { decideCliLogin, q } from '#/lib/api'
import { useArmed } from '#/lib/armed'

type Search = { code?: string }

/*
 * Where `forkrail login` sends its person: the terminal shows a code and opens
 * this page at it, and whoever is signed in here says whether that terminal may
 * act as them (server/tokens.ts). Behind the sign-in like every page, so someone
 * not signed in passes through GitHub first and lands back here.
 */
export const Route = createFileRoute('/cli/login')({
  head: () => ({ meta: [{ title: 'Sign in a terminal – forkrail' }] }),
  validateSearch: (search: Record<string, unknown>): Search => ({ code: typeof search.code === 'string' ? search.code.slice(0, 40) : undefined }),
  component: CliLogin,
})

const ROLE = { owner: 'an owner', member: 'a member', developer: 'a developer', viewer: 'a viewer' }
const CAN = {
  owner: 'deploy, promote and roll back any project',
  member: 'deploy, promote and roll back any project',
  developer: 'deploy previews of any project, and read its deployments and logs. It can’t deploy to production, promote or roll back',
  viewer: 'list projects and deployments, and read build logs. It can’t deploy',
}

function Shell({ title, description, children }: { title: string; description?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <main className="flex min-h-svh items-center justify-center bg-canvas px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <Logo className="mb-4 size-9" />
          <CardTitle className="display text-2xl">{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        {children && <CardContent className="flex flex-col gap-4">{children}</CardContent>}
      </Card>
    </main>
  )
}

/** No code in the address: type the one the terminal shows. */
function AskCode({ wrong }: { wrong?: boolean }) {
  const navigate = Route.useNavigate()
  const [typed, setTyped] = useState('')
  return (
    <Shell title="Sign in a terminal" description="Run forkrail login in a terminal, then type the code it shows.">
      {wrong && (
        <p role="alert" className="rounded-lg bg-error-soft px-3 py-2.5 text-sm text-foreground ring-1 ring-error/25">
          No login is waiting with that code. Codes last ten minutes and work once: run <code className="font-mono">forkrail login</code> again.
        </p>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (typed.trim()) void navigate({ search: { code: typed.trim() } })
        }}
      >
        <Input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="BCDF-GHJK" aria-label="The code your terminal shows" className="font-mono tracking-widest uppercase" maxLength={12} />
        <Button type="submit" disabled={!typed.trim()}>
          Continue
        </Button>
      </form>
    </Shell>
  )
}

function CliLogin() {
  const { code } = Route.useSearch()
  if (!code) return <AskCode />
  return <Decide code={code} />
}

function Decide({ code }: { code: string }) {
  const client = useQueryClient()
  const { data, isPending, error } = useQuery(q.cliLogin(code))
  const armed = useArmed()
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null)
  const [done, setDone] = useState<'yes' | 'no' | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  if (isPending) {
    return (
      <Shell title="Sign in a terminal">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Looking for that login…
        </p>
      </Shell>
    )
  }
  if (error) return <Shell title="Sign in a terminal" description={error.message} />

  const login = data.login
  const state = done ?? (login?.state === 'approved' ? 'yes' : login?.state === 'denied' ? 'no' : null)
  if (state === 'yes') {
    return (
      <Shell title="The terminal is signed in" description="Go back to it: forkrail is ready there. You can close this tab.">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Check className="size-4 text-success" />
          It’s listed under{' '}
          <Link to="/account" className="text-foreground underline underline-offset-4">
            Account
          </Link>
          , where you can sign it out.
        </p>
      </Shell>
    )
  }
  if (state === 'no') return <Shell title="Refused" description="That terminal wasn’t signed in. You can close this tab." />
  if (!login) return <AskCode wrong />

  const decide = async (approve: boolean) => {
    setBusy(approve ? 'yes' : 'no')
    setFailed(null)
    try {
      await decideCliLogin({ data: { code: login.code, approve } })
      setDone(approve ? 'yes' : 'no')
      void client.invalidateQueries({ queryKey: ['account'] })
    } catch (e) {
      setFailed((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Shell title="Sign in this terminal?" description="A terminal ran forkrail login and is waiting for your answer.">
      <div className="rounded-xl bg-muted/60 px-4 py-3.5 ring-1 ring-border">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <SquareTerminal className="size-4" />
          <span className="truncate font-mono text-foreground">{login.name}</span>
          {login.ip && <span className="shrink-0">· {login.ip}</span>}
        </p>
        <p id="cli-code" className="display mt-2 font-mono text-3xl tracking-[0.18em]">
          {login.code}
        </p>
      </div>
      <p className="text-sm text-muted-foreground">
        Say yes only if <b className="font-medium text-foreground">your own terminal</b> shows this code. It will act as <b className="font-medium text-foreground">@{login.as}</b>, {ROLE[login.role]} of this team: it can{' '}
        {CAN[login.role]}. You can sign it out under Account at any time.
      </p>
      {failed && (
        <p role="alert" className="rounded-lg bg-error-soft px-3 py-2.5 text-sm text-foreground ring-1 ring-error/25">
          {failed}
        </p>
      )}
      <div className="flex gap-2">
        <Button className="flex-1" disabled={busy !== null || !armed} onClick={() => decide(true)}>
          {busy === 'yes' ? <Loader2 className="animate-spin" /> : <Check />}
          Yes, sign it in
        </Button>
        <Button variant="outline" disabled={busy !== null} onClick={() => decide(false)}>
          {busy === 'no' ? <Loader2 className="animate-spin" /> : <X />}
          No
        </Button>
      </div>
    </Shell>
  )
}
