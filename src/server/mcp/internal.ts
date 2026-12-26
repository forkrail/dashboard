/*
 * A chat app's tool calls (tools.ts) go through the dashboard's own API (api-v1.ts `handle`), as a
 * terminal's would: the same routes, the same checks of each project, deployment and domain, the
 * same role rules. The request is made here, in this process, never sent over the network, and
 * carries the account the MCP server (server.ts) found for the app's access token.
 *
 * Only such a request is a chat app's: `bearerFor` knows them by the object itself. An access
 * token sent to /api/v1 from outside is nobody's, so an app reaches what the tools reach and
 * nothing else of the API.
 */

import { grantAccount, type McpAccount } from './oauth.ts'

const made = new WeakMap<Request, { account: McpAccount; token: string }>()

/**
 * For `bearer` (auth.ts): undefined when the request carries no chat app's token (a terminal's, or
 * none), null when it does but wasn't made here, else whose it is.
 */
export function bearerFor(request: Request): { account: McpAccount; token: string } | null | undefined {
  if (!/^\s*Bearer\s+frm_/i.test(request.headers.get('authorization') ?? '')) return undefined
  return made.get(request) ?? null
}

/** The API's refusal of a call: its HTTP status, its words, and its stable reason when it gave one. */
export class ApiRefused extends Error {
  status: number
  code: string | null
  extra: Record<string, unknown>
  constructor(status: number, message: string, code: string | null, extra: Record<string, unknown> = {}) {
    super(message)
    this.status = status
    this.code = code
    this.extra = extra
  }
}

/** Who a tool acts as, and when that was last read from the table. */
export type Caller = { account: McpAccount; token: string; issuer: string; readAt: number }

/** A tool may wait minutes for a build: who it acts as is read again after this long, as a terminal's token is (auth.ts). */
const REMEMBER_MS = 30_000

async function stillAllowed(who: Caller) {
  if (Date.now() - who.readAt < REMEMBER_MS) return
  const account = await grantAccount(who.account.grant, who.issuer)
  if (!account) throw new ApiRefused(401, 'this app was disconnected from Forkrail, or its person left the team: connect it again', 'sign_in')
  who.account = account
  who.readAt = Date.now()
}

/** The API (api-v1.ts), loaded at the first call. Replaced in tests. */
export const api = { handle: async (request: Request, path: string): Promise<Response> => (await import('../api-v1.ts')).handle(request, path) }

/** Ask the API at `path` (`projects/shop/deployments`, `deployments/abc/log?after=3`) as the app's person. */
export async function callApi<T = Record<string, unknown>>(who: Caller, method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  await stillAllowed(who)
  const url = new URL(`${who.issuer}/api/v1/${path}`)
  const request = new Request(url, {
    method,
    headers: { authorization: `Bearer ${who.token}`, accept: 'application/json', ...(method === 'POST' ? { 'content-type': 'application/json' } : {}) },
    body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
  })
  made.set(request, { account: who.account, token: who.token })
  const response = await api.handle(request, url.pathname.slice('/api/v1/'.length))
  const text = await response.text()
  let parsed: Record<string, unknown> = {}
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    parsed = { error: text.slice(0, 500) }
  }
  if (!response.ok) {
    const { error, code, ...extra } = parsed
    throw new ApiRefused(response.status, typeof error === 'string' ? error : `the API answered ${response.status}`, typeof code === 'string' ? code : null, extra)
  }
  return parsed as T
}
