/*
 * The person's side of a chat app's sign-in (server/mcp/oauth.ts): /oauth/approve asks whether they
 * connect the app that sent them there; the Account page and Agents & CLI list the apps they
 * connected and end one. Each is about the asker's own account, whatever their role.
 */

import { queryOptions } from '@tanstack/react-query'
import { createServerFn } from '@tanstack/react-start'

import type { Role } from '../server/auth'
import type { Checked, GrantRow } from '../server/mcp/oauth'

const SAMPLE = process.env.FORKRAIL_DATA === 'sample'
const NO_ACCOUNT = 'This dashboard is running without sign-in, so there’s no account for an app to act as.'
const BROKEN = 'The link is broken. Start again from the app.'

/** The sign-in's code, and the address this dashboard is asked at. */
async function here() {
  const [{ getRequest }, oauth] = await Promise.all([import('@tanstack/react-start/server'), import('../server/mcp/oauth.ts')])
  return { oauth, issuer: oauth.issuerOf(getRequest()) }
}

/** `role`: what the app would work as, an owner's as a member (oauth.ts `appRole`). */
export type McpAsk = { checked: Checked; as: string; role: Exclude<Role, 'owner'>; team: string }

/** What the app asks (`ask`, as the page's address carries it): who it is and where it goes back to, and who it would act as. */
export const fetchMcpAsk = createServerFn({ method: 'GET' })
  .validator((d: { ask: string }) => ({ ask: String(d?.ask ?? '') }))
  .handler(async ({ data }): Promise<McpAsk> => {
    const { needNow } = await import('../server/auth.ts')
    const viewer = await needNow()
    const { oauth, issuer } = await here()
    const ask = oauth.askOf(data.ask)
    const [checked, team] = await Promise.all([ask ? oauth.checkAsk(ask, issuer) : ({ ok: false, error: BROKEN } satisfies Checked), SAMPLE ? null : import('../server/accounts.ts').then((a) => a.team())])
    return { checked, as: SAMPLE ? 'maya' : viewer.login, role: oauth.appRole(viewer.role), team: SAMPLE ? 'Acme' : (team?.name ?? 'this team') }
  })

/** Yes or no: where the browser goes next, back to the app. */
export const decideMcpAsk = createServerFn({ method: 'POST' })
  .validator((d: { ask: string; approve: boolean }) => ({ ask: String(d?.ask ?? ''), approve: d?.approve === true }))
  .handler(async ({ data }): Promise<{ redirect: string }> => {
    const { actor, needNow } = await import('../server/auth.ts')
    // Read now, not remembered: someone just removed can't use the last seconds to connect one.
    const viewer = await needNow()
    const { oauth, issuer } = await here()
    const ask = oauth.askOf(data.ask)
    if (!ask) throw new Error(BROKEN)
    if (!data.approve) return { redirect: await oauth.refuse(ask, issuer) }
    if (viewer.userId === null) throw new Error(NO_ACCOUNT)
    const { by } = await actor()
    return { redirect: await oauth.approve(ask, issuer, { ...by, userId: viewer.userId }) }
  })

const HOUR = 3_600_000
const sampleGrants = (now: number): GrantRow[] => [
  { id: 'sample-claude', name: 'Claude', from: 'claude.ai', createdAt: now - 144 * HOUR, lastUsedAt: now - HOUR / 3 },
  { id: 'sample-chatgpt', name: 'ChatGPT', from: 'chatgpt.com', createdAt: now - 720 * HOUR, lastUsedAt: now - 72 * HOUR },
]

/** The chat apps the person connected, the most recently used first. */
export const fetchMcpGrants = createServerFn({ method: 'GET' }).handler(async (): Promise<{ now: number; grants: GrantRow[] }> => {
  const { current } = await import('../server/auth.ts')
  const viewer = await current()
  const now = Date.now()
  if (SAMPLE) return { now, grants: sampleGrants(now) }
  if (viewer.userId === null) return { now, grants: [] }
  return { now, grants: await (await import('../server/mcp/oauth.ts')).grantsOf(viewer.userId) }
})

/** Disconnect one of them: its tokens stop working at once. */
export const endMcpGrant = createServerFn({ method: 'POST' })
  .validator((d: { id: string }) => ({ id: String(d?.id ?? '').slice(0, 64) }))
  .handler(async ({ data }) => {
    if (SAMPLE) throw new Error('This is sample data: changes apply to a live install only.')
    const { actor } = await import('../server/auth.ts')
    const { viewer, by } = await actor()
    if (viewer.userId === null || !(await (await import('../server/mcp/oauth.ts')).endGrant(viewer.userId, data.id, by))) throw new Error('That app is disconnected already')
  })

export const mcpGrants = () => queryOptions({ queryKey: ['account', 'mcp-grants'], queryFn: () => fetchMcpGrants() })
export const mcpAsk = (ask: string) => queryOptions({ queryKey: ['mcp-ask', ask], queryFn: () => fetchMcpAsk({ data: { ask } }), staleTime: Infinity, retry: false })
