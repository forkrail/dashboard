/* The chat apps (claude.ai, ChatGPT, …) connected to Forkrail through its MCP server (server/mcp/): the Account page's, and Team settings → Agents & CLI's. */

import { Suspense, useState, type ReactNode } from 'react'
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '#/components/ui/button'
import { ago, dateTime } from '#/lib/format'
import { remoteOf } from '#/lib/agents'
import { endMcpGrant, mcpGrants } from '#/lib/mcp-apps'
import { useDashboard } from './agents-ui'

export function ConnectedApps() {
  const dashboard = useDashboard()
  return (
    <section className="overflow-hidden rounded-2xl bg-card shadow-card">
      <div className="border-b px-5 py-3.5">
        <h2 className="title">Connected apps</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Chat apps such as Claude and ChatGPT that you connected to Forkrail. Each works as you, with a member’s rights at most, and stays connected for 90 days after it was last used.
        </p>
      </div>
      <ConnectedAppList
        empty={
          <>
            None yet. In the app’s connector settings, add <code className="font-mono text-[0.92em] text-foreground">{remoteOf(dashboard)}</code> and approve it here.
          </>
        }
      />
    </section>
  )
}

/** The apps alone, a row each with Disconnect: also Team settings → Agents & CLI's (`agents-page.tsx`). */
export function ConnectedAppList({ empty, className }: { empty: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <Suspense fallback={<p className="px-5 py-4 text-sm text-muted-foreground">Loading…</p>}>
        <Apps empty={empty} />
      </Suspense>
    </div>
  )
}

function Apps({ empty }: { empty: ReactNode }) {
  const client = useQueryClient()
  const { data } = useSuspenseQuery(mcpGrants())
  const [busy, setBusy] = useState<string | null>(null)

  const disconnect = async (id: string, name: string) => {
    setBusy(id)
    try {
      await endMcpGrant({ data: { id } })
      toast.success(`${name} is disconnected`)
      await client.invalidateQueries({ queryKey: mcpGrants().queryKey })
    } catch (e) {
      toast.error('Not disconnected', { description: (e as Error).message, duration: 15_000 })
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      {data.grants.length === 0 && <p className="px-5 py-4 text-sm text-muted-foreground">{empty}</p>}
      {data.grants.map((g) => (
        <div key={g.id} className="flex items-center gap-3 border-b px-5 py-3 last:border-0">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{g.name}</p>
            <p className="truncate text-xs text-muted-foreground" title={`Connected ${dateTime(g.createdAt)}`}>
              {g.from ? `${g.from} · ` : ''}last used {ago(g.lastUsedAt, data.now)} · connected {ago(g.createdAt, data.now)}
            </p>
          </div>
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => disconnect(g.id, g.name)}>
            {busy === g.id && <Loader2 className="animate-spin" />}
            Disconnect
          </Button>
        </div>
      ))}
    </>
  )
}
