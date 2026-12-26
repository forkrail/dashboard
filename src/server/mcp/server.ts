/*
 * The dashboard's MCP server for chat apps, at /mcp (Streamable HTTP, JSON answers, no sessions):
 * claude.ai, ChatGPT, and any MCP client that signs in with OAuth (oauth.ts). Its tools are in
 * tools.ts.
 *
 * It speaks both eras of the protocol, as the 2026-07-28 revision lets a server: a request whose
 * `_meta` names its protocol version is served statelessly by that revision (with
 * `server/discover`, and its headers checked against the body); a client that opens with
 * `initialize` is served by the revision it asks for, 2025-03-26 to 2025-11-25. Nothing is
 * kept between requests either way, so no session id is made.
 *
 * Every request needs an access token: without one the answer is 401 with where to sign in
 * (RFC 9728), which is how an app knows to start the sign-in.
 */

import { waitFor, wasWrong } from './limits.ts'
import { SCOPE, accessAccount, issuerOf } from './oauth.ts'
import { OPEN_CORS } from './paths.ts'
import { INSTRUCTIONS, TOOLS, callTool, isTool } from './tools.ts'

export const MODERN = '2026-07-28'
/** The handshake revisions, newest first. */
export const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26']
const SUPPORTED = [MODERN, ...LEGACY]
const VERSION_KEY = 'io.modelcontextprotocol/protocolVersion'
/** A request's body at most: deploy_files's few MB of files, in JSON. */
const MAX_BODY = 4_500_000
const SERVER_INFO = { name: 'forkrail', title: 'Forkrail', version: '1.0.0', websiteUrl: 'https://www.forkrail.com' }

type Message = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown>; result?: unknown; error?: unknown }

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...OPEN_CORS, ...headers } })

const rpcError = (id: Message['id'], code: number, message: string, data?: unknown) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data === undefined ? {} : { data }) } })

/** Where to sign in, for an app that came without a token or with one that ended. */
function unauthorized(request: Request, sent: boolean): Response {
  const issuer = issuerOf(request)
  const challenge = [
    `Bearer resource_metadata="${issuer}/.well-known/oauth-protected-resource/mcp"`,
    `scope="${SCOPE}"`,
    ...(sent ? ['error="invalid_token"', 'error_description="The access token has ended or was ended: sign in again"'] : []),
  ].join(', ')
  return json(401, { error: sent ? 'invalid_token' : 'unauthorized', error_description: 'Sign in to Forkrail: this server needs an access token.' }, { 'www-authenticate': challenge })
}

/** A page of another site may call it with a token (CORS), but not as a local server would be reached: only web origins. */
function badOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  if (origin === null) return false
  try {
    const u = new URL(origin)
    return !(u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)))
  } catch {
    return true
  }
}

/** The `Mcp-Name` header's value as sent: plain, or the base64 form for anything else. */
function decodedHeader(value: string | null): string | null {
  if (value === null) return null
  const m = /^=\?base64\?([A-Za-z0-9+/=]*)\?=$/.exec(value)
  return m ? Buffer.from(m[1], 'base64').toString('utf8') : value
}

/** GET and DELETE: there's no stream to open and no session to end. */
export function notAllowed(): Response {
  return new Response(null, { status: 405, headers: { allow: 'POST, OPTIONS', ...OPEN_CORS } })
}

/** POST /mcp: one JSON-RPC message. */
export async function post(request: Request): Promise<Response> {
  if (badOrigin(request)) return json(403, rpcError(null, -32600, 'This origin may not call this server'))

  const token = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1] ?? null
  if (!token) return unauthorized(request, false)
  const ip = request.headers.get('x-real-ip')
  const wait = waitFor(ip)
  if (wait) return json(429, rpcError(null, -32600, 'Too many tries from this address; try again later'), { 'retry-after': String(wait) })
  const issuer = issuerOf(request)
  const account = await accessAccount(token, issuer).catch((e) => (console.error(`mcp: tokens: ${(e as Error).message}`), undefined))
  if (account === undefined) return json(503, rpcError(null, -32603, 'The dashboard can’t reach its database right now; try again in a moment'))
  if (!account) {
    wasWrong(ip)
    return unauthorized(request, true)
  }

  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return json(413, rpcError(null, -32600, `A request is at most ${Math.floor(MAX_BODY / 1_000_000)} MB`))
  const text = await request.text()
  if (text.length > MAX_BODY) return json(413, rpcError(null, -32600, `A request is at most ${Math.floor(MAX_BODY / 1_000_000)} MB`))
  let message: Message
  try {
    message = JSON.parse(text) as Message
  } catch {
    return json(400, rpcError(null, -32700, 'Not JSON'))
  }
  if (!message || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0') return json(400, rpcError(null, -32600, 'One JSON-RPC 2.0 message a request'))

  // An answer or a notification: nothing to say back.
  if (message.method === undefined || message.id === undefined || message.id === null) return new Response(null, { status: 202, headers: OPEN_CORS })

  const id = message.id
  const method = message.method
  const params = message.params && typeof message.params === 'object' ? message.params : {}
  const meta = params._meta && typeof params._meta === 'object' ? (params._meta as Record<string, unknown>) : {}
  const asked = typeof meta[VERSION_KEY] === 'string' ? (meta[VERSION_KEY] as string) : null
  const who = { account, token, issuer, readAt: Date.now() }

  if (asked !== null) {
    // The stateless revision: the version on every request, its headers the same as its body.
    if (asked !== MODERN) return json(400, rpcError(id, -32022, 'Unsupported protocol version', { supported: SUPPORTED, requested: asked }))
    const mismatch = (what: string) => json(400, rpcError(id, -32020, `Header mismatch: ${what}`))
    if (request.headers.get('mcp-protocol-version') !== asked) return mismatch('MCP-Protocol-Version must name the version in _meta')
    if (request.headers.get('mcp-method') !== method) return mismatch('Mcp-Method must name the method')
    if (method === 'tools/call' && decodedHeader(request.headers.get('mcp-name')) !== params.name) return mismatch('Mcp-Name must name the tool')
    const done = (result: Record<string, unknown>) => json(200, { jsonrpc: '2.0', id, result: { resultType: 'complete', ...result } }, { 'mcp-protocol-version': MODERN })
    switch (method) {
      case 'server/discover':
        return done({ supportedVersions: SUPPORTED, capabilities: { tools: {} }, _meta: { 'io.modelcontextprotocol/serverInfo': SERVER_INFO }, instructions: INSTRUCTIONS, ttlMs: 3_600_000, cacheScope: 'public' })
      case 'tools/list':
        return done({ tools: TOOLS, ttlMs: 3_600_000, cacheScope: 'public' })
      case 'tools/call':
        return isTool(String(params.name))
          ? done(await callTool(who, String(params.name), (params.arguments as Record<string, unknown>) ?? {}, request.signal))
          : json(200, rpcError(id, -32602, `No tool ${String(params.name)}`))
      default:
        return json(404, rpcError(id, -32601, `Method not found: ${method}`))
    }
  }

  // The handshake revisions.
  const version = request.headers.get('mcp-protocol-version')
  if (version !== null && method !== 'initialize' && !LEGACY.includes(version)) return json(400, rpcError(id, -32600, `Unsupported MCP-Protocol-Version ${version}: one of ${SUPPORTED.join(', ')}`))
  const done = (result: unknown) => json(200, { jsonrpc: '2.0', id, result })
  switch (method) {
    case 'initialize': {
      const wanted = typeof params.protocolVersion === 'string' ? params.protocolVersion : ''
      return done({ protocolVersion: LEGACY.includes(wanted) ? wanted : LEGACY[0], capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS })
    }
    case 'ping':
      return done({})
    case 'server/discover':
      return done({ supportedVersions: SUPPORTED, capabilities: { tools: {} }, _meta: { 'io.modelcontextprotocol/serverInfo': SERVER_INFO }, instructions: INSTRUCTIONS })
    case 'tools/list':
      return done({ tools: TOOLS })
    case 'tools/call':
      return isTool(String(params.name))
        ? done(await callTool(who, String(params.name), (params.arguments as Record<string, unknown>) ?? {}, request.signal))
        : json(200, rpcError(id, -32602, `No tool ${String(params.name)}`))
    case 'resources/list':
      return done({ resources: [] })
    case 'resources/templates/list':
      return done({ resourceTemplates: [] })
    case 'prompts/list':
      return done({ prompts: [] })
    default:
      return json(200, rpcError(id, -32601, `Method not found: ${method}`))
  }
}
