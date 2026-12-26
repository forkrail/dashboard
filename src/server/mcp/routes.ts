/* What the sign-in's routes share (src/routes/oauth.*.ts, src/routes/[.]well-known.$.ts). */

import { waitFor, wasWrong } from './limits.ts'
import { issuerOf, register, resourceMetadata, revoke, serverMetadata, token } from './oauth.ts'
import { OPEN_CORS } from './paths.ts'

/** A request's body at most: an OAuth form or a registration is small. */
const MAX = 8192

/** Never kept by anything on the way: an answer may hold tokens. */
const HEADERS = { 'cache-control': 'no-store', pragma: 'no-cache', ...OPEN_CORS }

const answer = (status: number, json: Record<string, unknown>, headers: Record<string, string> = {}) => Response.json(json, { status, headers: { ...HEADERS, ...headers } })

async function text(request: Request): Promise<string | null> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX) return null
  const t = await request.text()
  return t.length > MAX ? null : t
}

const object = (t: string): Record<string, unknown> | null => {
  try {
    const o = JSON.parse(t) as unknown
    return o && typeof o === 'object' && !Array.isArray(o) ? (o as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** The form a token or revoke request sends; JSON too, which some apps send instead. */
export async function formOf(request: Request): Promise<URLSearchParams | null> {
  const t = await text(request)
  if (t === null) return null
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) return new URLSearchParams(t)
  const o = object(t)
  return o && new URLSearchParams(Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' || typeof v === 'number' ? [[k, String(v)]] : [])))
}

/** OPTIONS: a browser's preflight. */
export const preflight = () => new Response(null, { status: 204, headers: OPEN_CORS })

/** An endpoint's answer, or that it can't answer now: never an error's own words, which go to the dashboard's log. */
async function guarded(what: string, run: () => Promise<Response>): Promise<Response> {
  try {
    return await run()
  } catch (e) {
    console.error(`oauth: ${what}: ${(e as Error).stack ?? (e as Error).message}`)
    return answer(503, { error: 'temporarily_unavailable', error_description: 'The dashboard can’t answer right now; try again in a moment.' })
  }
}

const slowDown = (seconds: number) => answer(429, { error: 'temporarily_unavailable', error_description: 'Too many tries from this address; try again later.' }, { 'retry-after': String(seconds) })

const from = (request: Request) => request.headers.get('x-real-ip')

/** POST /oauth/token: an app trades its one-time code, or its refresh token, for tokens. */
export const tokenRoute = (request: Request) =>
  guarded('token', async () => {
    const ip = from(request)
    const wait = waitFor(ip)
    if (wait) return slowDown(wait)
    const form = await formOf(request)
    if (!form) return answer(400, { error: 'invalid_request', error_description: 'a form (application/x-www-form-urlencoded) of at most 8 KB' })
    const a = await token(form, issuerOf(request), ip)
    if (a.json.error === 'invalid_grant') wasWrong(ip)
    return answer(a.status, a.json)
  })

/** POST /oauth/register: an app without a metadata address of its own names itself. */
export const registerRoute = (request: Request) =>
  guarded('register', async () => {
    const t = await text(request)
    const body = t === null ? null : object(t)
    if (!body) return answer(400, { error: 'invalid_client_metadata', error_description: 'a JSON object of at most 8 KB' })
    const a = await register(body, from(request))
    return a.status === 429 ? slowDown(600) : answer(a.status, a.json)
  })

/** POST /oauth/revoke (RFC 7009): an app signs itself out. The same 200 whether there was such a token or not. */
export const revokeRoute = (request: Request) =>
  guarded('revoke', async () => {
    const ip = from(request)
    const wait = waitFor(ip)
    if (wait) return slowDown(wait)
    const form = await formOf(request)
    if (!form || !(await revoke(form))) wasWrong(ip)
    return new Response(null, { status: 200, headers: HEADERS })
  })

/** /.well-known/<path>: the two metadata documents, at their own path and with the MCP server's path after it. */
export function wellKnown(request: Request, path: string): Response {
  const issuer = issuerOf(request)
  // Kept by the app that asked, never on the way: it names the address it was asked at.
  const headers = { ...OPEN_CORS, 'cache-control': 'private, max-age=300' }
  if (path === 'oauth-protected-resource' || path === 'oauth-protected-resource/mcp') return Response.json(resourceMetadata(issuer), { headers })
  if (path === 'oauth-authorization-server' || path === 'oauth-authorization-server/mcp') return Response.json(serverMetadata(issuer), { headers })
  return new Response('Not found\n', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', ...OPEN_CORS } })
}
