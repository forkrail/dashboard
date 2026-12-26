/*
 * Team settings → Agents & CLI: everything a person needs to deploy from outside the dashboard, in
 * one place. The CLI (install, sign in to this dashboard, and the terminals signed in as them),
 * the coding agents that run its MCP server (`lib/agents.ts`: pick one, copy its setup), and the
 * chat apps that sign in to the dashboard's own MCP server (`server/mcp/`). The top bar's Agents
 * button (`agents-button.tsx`) opens it. The Account page lists the terminals and apps too.
 */

import { Suspense, useState, type ReactNode } from 'react'
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Bot, ChevronDown, ExternalLink, Loader2 } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '#/components/ui/button'
import { q, revokeTerminal } from '#/lib/api'
import { ago, dateTime } from '#/lib/format'
import { ANY_OTHER, CHAT_APPS, SHOWN, agentsFor, loginLine, remoteOf } from '#/lib/agents'
import { cn } from '#/lib/utils'

import { AgentLogo, CopyChip, INSTALL, Line, StepText, useDashboard, useOs } from './agents-ui'
import { ConnectedAppList } from './connected-apps'

const CARD = 'overflow-hidden rounded-2xl bg-card shadow-card'

export function AgentsSettings() {
  return (
    <div className="flex flex-col gap-6">
      <CliCard />
      <AgentsCard />
      <ChatAppsCard />
    </div>
  )
}

/** A card's heading: its title and one line, with a link to the docs on the right. */
function Head({ title, children, docs }: { title: string; children: ReactNode; docs: string }) {
  return (
    <div className="flex items-start justify-between gap-3 px-5 pt-4">
      <div className="min-w-0">
        <h2 className="title">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{children}</p>
      </div>
      <Button asChild variant="ghost" size="sm" className="-mr-2 shrink-0 text-muted-foreground">
        <a href={docs} target="_blank" rel="noreferrer">
          Docs
          <ExternalLink />
        </a>
      </Button>
    </div>
  )
}

/** Above a card's list: what the rows are. */
function ListHead({ children }: { children: ReactNode }) {
  return <p className="border-t bg-muted/40 px-5 py-2 text-xs font-medium text-muted-foreground">{children}</p>
}

/* ── the CLI ─────────────────────────────────────────────────── */

function CliCard() {
  const dashboard = useDashboard()
  const [os, setOs] = useOs()
  const other = os === 'windows' ? 'unix' : 'windows'
  return (
    <section className={CARD}>
      <Head title="Forkrail CLI" docs="https://forkrail.com/docs/cli">
        Deploy any folder from your terminal, no Git needed. Coding agents use it too.
      </Head>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-2 px-5 pt-3 pb-4">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-medium">Install</span>
          <button type="button" className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" onClick={() => setOs(other)}>
            On {other === 'windows' ? 'Windows' : 'macOS or Linux'}?
          </button>
        </div>
        <Line text={INSTALL[os].line} />
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          Then, in your app’s folder:
          <CopyChip text={loginLine(dashboard)} />
          <CopyChip text="forkrail --prod" />
        </p>
      </div>
      <ListHead>Signed-in terminals</ListHead>
      <Suspense fallback={<p className="px-5 py-3 text-sm text-muted-foreground">Loading…</p>}>
        <Terminals />
      </Suspense>
    </section>
  )
}

/** The machines signed in as this person, newest use first: each deploys as them, until it's signed out. */
function Terminals() {
  const client = useQueryClient()
  const dashboard = useDashboard()
  const { data } = useSuspenseQuery(q.account())
  const [busy, setBusy] = useState<string | null>(null)

  const signOut = async (id: string, name: string) => {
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

  const { terminals } = data
  if (!terminals.length) {
    return (
      <p className="px-5 py-3 text-sm text-muted-foreground">
        None yet. Run <code className="font-mono text-[0.92em] text-foreground">{loginLine(dashboard)}</code> and approve it here.
      </p>
    )
  }
  return (
    <div>
      {terminals.map((t) => (
        <div key={t.id} className="flex items-center gap-3 border-t px-5 py-2.5 first:border-t-0">
          <div className="min-w-0 flex-1">
            <p className="truncate font-mono text-sm font-medium">{t.name}</p>
            <p className="truncate text-xs text-muted-foreground" title={`Signed in ${dateTime(t.createdAt)}${t.ip ? ` from ${t.ip}` : ''}`}>
              {t.lastUsedAt ? `Last used ${ago(t.lastUsedAt, data.now)}` : 'Not used yet'} · signed in {ago(t.createdAt, data.now)}
            </p>
          </div>
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => signOut(t.id, t.name)}>
            {busy === t.id && <Loader2 className="animate-spin" />}
            Sign out
          </Button>
        </div>
      ))}
    </div>
  )
}

/* ── coding agents ───────────────────────────────────────────── */

const OTHER = 'other'

function AgentsCard() {
  const dashboard = useDashboard()
  const [chosen, setChosen] = useState(SHOWN[0])
  const [more, setMore] = useState(false)
  // The chat apps have a card of their own below; every other agent is a choice here.
  const coding = agentsFor(dashboard).filter((a) => a.id !== CHAT_APPS)
  const first = coding.filter((a) => SHOWN.includes(a.id))
  const agent = coding.find((a) => a.id === chosen)
  const shown = more ? coding : first
  return (
    <section className={CARD}>
      <Head title="Coding agents" docs="https://forkrail.com/docs/agents">
        Add Forkrail to your agent. It deploys, reads build and runtime logs, and rolls back, as you.
      </Head>
      <div className="flex flex-wrap gap-1.5 px-5 pt-3">
        {shown.map((a) => (
          <Choice key={a.id} on={chosen === a.id} onClick={() => setChosen(a.id)}>
            <AgentLogo agent={a} className="size-4 shrink-0" />
            {a.name}
          </Choice>
        ))}
        {more ? (
          <Choice on={chosen === OTHER} onClick={() => setChosen(OTHER)}>
            <Bot className="size-4 shrink-0" />
            Another agent
          </Choice>
        ) : (
          <button
            type="button"
            onClick={() => setMore(true)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {coding.length - first.length} more
            <ChevronDown className="size-3.5" />
          </button>
        )}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 px-5 pt-4 pb-4">
        {agent?.open && (
          <Button asChild size="sm" variant="outline" className="justify-self-start">
            <a href={agent.open}>
              <AgentLogo agent={agent} className="size-4" />
              Add to {agent.name}
            </a>
          </Button>
        )}
        {(agent ? agent.steps : [ANY_OTHER]).map((step, i) => (
          <StepText key={`${chosen}-${i}`} step={step} />
        ))}
      </div>
      <p className="border-t bg-muted/40 px-5 py-3 text-xs text-muted-foreground">
        Agents sign in through the CLI, or ask you to when they first need to. Their deploys are previews unless you ask for production.
      </p>
    </section>
  )
}

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-sm transition-colors hover:border-foreground/30',
        on ? 'border-foreground/40 bg-muted font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {children}
    </button>
  )
}

/* ── chat apps ───────────────────────────────────────────────── */

function ChatAppsCard() {
  const dashboard = useDashboard()
  return (
    <section className={CARD}>
      <Head title="Claude and ChatGPT" docs="https://forkrail.com/docs/agents#chat-apps">
        Add Forkrail as a custom connector in Claude or ChatGPT. No CLI needed: the app signs in here and works as you, with a member’s rights at most.
      </Head>
      <div className="px-5 pt-3 pb-4">
        <Line text={remoteOf(dashboard)} />
      </div>
      <ListHead>Connected apps</ListHead>
      <ConnectedAppList className="[&>div]:py-2.5" empty="None yet." />
    </section>
  )
}
