/*
 * Sign-in for chat apps (claude.ai, ChatGPT, Cursor, …) that reach the dashboard's own MCP server
 * (server.ts): OAuth 2.1 with PKCE, as the MCP authorization spec asks.
 *
 * An app is a public client: it names itself either by an HTTPS address that serves its details
 * (a Client ID Metadata Document, which Claude and ChatGPT use) or by an id it got from `register`
 * (Dynamic Client Registration, which other apps use). Anyone may register an app under any name,
 * so a name proves nothing: the page that asks (routes/oauth.approve.tsx) goes by the address
 * the app sends its person back to. That person approves it there, as they approve a terminal on
 * /cli/login (tokens.ts), and the approval is a grant.
 *
 * The app trades a one-time code for an access token that lasts an hour and a refresh token that
 * lasts 90 days after its last use and is replaced on each use. A code or a refresh token used a
 * second time means someone copied it: its grant ends. All of them work only at the address they
 * were asked for (`resource`), so one issued on a preview of the dashboard is nothing here.
 *
 * A grant is the person: every use reads their membership and role again, so leaving the team, or
 * a changed role, applies to their apps at once. One from before they joined (removed, then added
 * again) counts for nothing. An owner's app works as a member: what's an owner's alone (who's in
 * the team, what it may spend, the dashboard's own code) is never an app's to change, however it's
 * talked into it. Grants are listed on the Account page and under Agents & CLI, where
 * they can be ended. Only hashes of codes and tokens are stored.
 */

import { createHash, randomBytes } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { request as httpsRequest } from 'node:https'
import { isIP } from 'node:net'

import { networkOf, publicAddress } from '../../lib/addresses.ts'
import { accountOf, audited, digest, retrying, type Actor } from '../accounts.ts'
import { memberOf } from '../tokens.ts'
import type { Role, TerminalAccount } from '../auth.ts'
import { Cancelled, check, get, keys, ofUser, put, remove, transact, ttl, update, write, type Item } from '../web-table.ts'

/** The one scope: what the person's role lets them do with the tools there are (tools.ts). */
export const SCOPE = 'forkrail'
export const ACCESS_PREFIX = 'frm_'
const REFRESH_PREFIX = 'frr_'
const CLIENT_PREFIX = 'frc_'

const MINUTE = 60_000
const DAY = 86_400_000
const CODE_MS = 5 * MINUTE
export const ACCESS_MS = 60 * MINUTE
export const GRANT_DAYS = 90
/** An app that registered itself is kept a day; once someone approves it, as long after its last use as a grant, and a month more. */
const CLIENT_NEW_MS = DAY
const CLIENT_USED_MS = (GRANT_DAYS + 30) * DAY
/** Registrations in one window from one network, and from anywhere: anyone may ask, and each is an item in the table. */
const REGISTER_WINDOW_MS = 10 * MINUTE
export const REGISTER_FROM_ONE = 20
export const REGISTER_IN_ALL = 2_000
/** Apps one person may have connected: the oldest-used go when a new one would pass it. */
export const GRANTS_PER_PERSON = 50
const TOUCH_MS = 10 * MINUTE

const secret = (prefix: string) => prefix + randomBytes(32).toString('base64url')
/** What `secret` makes: nothing else is worth looking up. */
const SECRET = /^(?:fr[mr]_)?[\w-]{43}$/

/* ── where it is ─────────────────────────────────────────────── */

/** The dashboard's own address, the issuer: what the request came to (the routers set the host they matched, whatever a visitor sent). */
export function issuerOf(request: Request): string {
  const url = new URL(request.url)
  const named = (request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? url.host).toLowerCase()
  const host = /^[a-z0-9.-]+(:\d{1,5})?$/.test(named) ? named : url.host
  const proto = process.env.AWS_LAMBDA_FUNCTION_NAME ? 'https' : (request.headers.get('x-forwarded-proto') ?? url.protocol.replace(':', ''))
  return `${proto === 'https' ? 'https' : 'http'}://${host}`
}

/** The MCP server's address, the resource its tokens are for. */
export const resourceOf = (issuer: string) => `${issuer}/mcp`

/** The protected resource's metadata (RFC 9728), at /.well-known/oauth-protected-resource[/mcp]. */
export function resourceMetadata(issuer: string) {
  return {
    resource: resourceOf(issuer),
    authorization_servers: [issuer],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ['header'],
    resource_name: 'Forkrail',
    resource_documentation: 'https://www.forkrail.com/docs/agents',
  }
}

/** The authorization server's metadata (RFC 8414), at /.well-known/oauth-authorization-server. */
export function serverMetadata(issuer: string) {
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    registration_endpoint: `${issuer}/oauth/register`,
    revocation_endpoint: `${issuer}/oauth/revoke`,
    scopes_supported: [SCOPE],
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    service_documentation: 'https://www.forkrail.com/docs/agents',
  }
}

/* ── apps ────────────────────────────────────────────────────── */

export type Client = { id: string; name: string; redirects: string[]; by: 'document' | 'registered' }

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])
/**
 * Desktop apps' own schemes. Any other must be a domain name turned around (`com.example.app:`), as
 * RFC 8252 7.1 has it: a short one may be a browser's (`microsoft-edge:https://…`), which would
 * carry the code on to a website the page never showed.
 */
const APP_SCHEMES = new Set(['cursor:', 'vscode:', 'vscode-insiders:', 'windsurf:', 'zed:', 'warp:', 'kiro:', 'trae:', 'raycast:'])

/**
 * Whether an app may be sent back to `uri`: HTTPS, an HTTP loopback address (a CLI's or desktop
 * app's own listener), or a desktop app's own scheme (`cursor://…`, `com.example.app:/…`). Never a fragment.
 */
export function redirectAllowed(uri: unknown): uri is string {
  if (typeof uri !== 'string' || uri.length > 2000 || uri.includes('#')) return false
  let u: URL
  try {
    u = new URL(uri)
  } catch {
    return false
  }
  if (u.username || u.password) return false
  if (u.protocol === 'https:') return !!u.hostname
  if (u.protocol === 'http:') return LOOPBACK.has(u.hostname)
  return APP_SCHEMES.has(u.protocol) || /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+:$/.test(u.protocol)
}

/** Whether `asked` is one of the app's addresses: exactly, except a loopback's port, which may be any (RFC 8252 7.3). */
export function redirectMatches(registered: string[], asked: string): boolean {
  if (!redirectAllowed(asked)) return false
  if (registered.includes(asked)) return true
  const a = new URL(asked)
  if (a.protocol !== 'http:') return false
  const portless = (u: URL) => `${u.protocol}//${u.hostname}${u.pathname}${u.search}`
  return registered.some((r) => redirectAllowed(r) && portless(new URL(r)) === portless(a))
}

/** An app's name for a page: one line, without marks that hide or turn around what's written. */
const cleanName = (value: unknown, fallback: string) =>
  (typeof value === 'string' ? value : '')
    .replace(/[\p{C}\p{Zl}\p{Zp}<>]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || fallback

type Answer = { status: number; json: Record<string, unknown> }

/** Dynamic Client Registration (RFC 7591): a public client. Open to anyone, so counted per network and in all. */
export async function register(body: Record<string, unknown>, ip: string | null): Promise<Answer> {
  const bad = (description: string): Answer => ({ status: 400, json: { error: 'invalid_client_metadata', error_description: description } })
  const redirects = body.redirect_uris
  if (!Array.isArray(redirects) || redirects.length === 0 || redirects.length > 10) return bad('redirect_uris: 1 to 10 addresses')
  for (const r of redirects) if (!redirectAllowed(r)) return { status: 400, json: { error: 'invalid_redirect_uri', error_description: `not an address to send a sign-in back to: ${String(r).slice(0, 200)}` } }
  const grants = Array.isArray(body.grant_types) ? body.grant_types : ['authorization_code']
  if (!grants.includes('authorization_code')) return bad('grant_types: authorization_code is the only way in')
  const id = secret(CLIENT_PREFIX).slice(0, 36)
  const now = Date.now()
  const name = cleanName(body.client_name, 'An app')
  const window = Math.floor(now / REGISTER_WINDOW_MS)
  const counted = (where: string, most: number) =>
    update(keys.mcpClients(where, window), 'ADD #n :one SET #ttl = :ttl', { condition: 'attribute_not_exists(#n) OR #n < :most', values: { ':one': 1, ':most': most, ':ttl': ttl((window + 2) * REGISTER_WINDOW_MS) } })
  try {
    await transact([counted('all', REGISTER_IN_ALL), counted(ip ? networkOf(ip) : '-', REGISTER_FROM_ONE), put({ ...keys.mcpClient(id), name, redirects, created: now, used: now, ttl: ttl(now + CLIENT_NEW_MS) })])
  } catch (e) {
    if (e instanceof Cancelled && (e.failed(0) || e.failed(1))) return { status: 429, json: { error: 'temporarily_unavailable' } }
    throw e
  }
  return {
    status: 201,
    json: {
      client_id: id,
      client_id_issued_at: Math.floor(now / 1000),
      client_name: name,
      redirect_uris: redirects,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: SCOPE,
    },
  }
}

/** A registered app someone uses is kept on: a write a day at most. Not for one named by its document. */
async function keepClient(id: string, now: number) {
  if (!id.startsWith(CLIENT_PREFIX)) return
  await write(update(keys.mcpClient(id), 'SET #used = :now, #ttl = :ttl', { condition: 'attribute_exists(#pk) AND (#used < :before OR #ttl < :least)', values: { ':now': now, ':ttl': ttl(now + CLIENT_USED_MS), ':before': now - DAY, ':least': ttl(now + 2 * CLIENT_NEW_MS) } })).catch((e) =>
    console.error(`oauth: keeping ${id}: ${(e as Error).message}`),
  )
}

const documents = new Map<string, { until: number; client: Client | null }>()

/** On a laptop's sample dashboard, the apps people use most, so the approve page can be seen. */
const SAMPLE_CLIENTS: Record<string, Client> = {
  'https://claude.ai/oauth/mcp-oauth-client-metadata': { id: 'https://claude.ai/oauth/mcp-oauth-client-metadata', name: 'Claude', redirects: ['https://claude.ai/api/mcp/auth_callback'], by: 'document' },
  'https://chatgpt.com/oauth/client.json': { id: 'https://chatgpt.com/oauth/client.json', name: 'ChatGPT', redirects: ['https://chatgpt.com/connector_platform_oauth_redirect'], by: 'document' },
  frc_sample_local: { id: 'frc_sample_local', name: 'Cursor', redirects: ['http://localhost/callback', 'cursor://anysphere.cursor-mcp/oauth/callback'], by: 'registered' },
  frc_sample_web: { id: 'frc_sample_web', name: 'Claude', redirects: ['https://agent.example.com/callback'], by: 'registered' },
}

/** The app `clientId` names: its metadata document, or one registered here. */
export async function clientOf(clientId: string): Promise<Client | null> {
  if (typeof clientId !== 'string' || !clientId || clientId.length > 500) return null
  if (process.env.FORKRAIL_DATA === 'sample') return SAMPLE_CLIENTS[clientId] ?? null
  if (clientId.startsWith('https://')) {
    const hit = documents.get(clientId)
    if (hit && Date.now() < hit.until) return hit.client
    const client = await readDocument(clientId).catch((e) => {
      console.warn(`oauth: client document ${JSON.stringify(clientId)}: ${(e as Error).message}`)
      return null
    })
    if (documents.size > 500) documents.clear()
    // One that couldn't be read is asked for again soon.
    documents.set(clientId, { until: Date.now() + (client ? 10 * MINUTE : 15_000), client })
    return client
  }
  if (!/^frc_[\w-]{20,60}$/.test(clientId)) return null
  const item = await get(keys.mcpClient(clientId))
  return item ? { id: clientId, name: item.name, redirects: item.redirects ?? [], by: 'registered' } : null
}

/** Whether an app's id can be a metadata document's address: HTTPS at a name, with a path, and nothing that hides where it is. */
export function documentAddress(clientId: string): URL | null {
  let u: URL
  try {
    u = new URL(clientId)
  } catch {
    return null
  }
  // As written, so that the page shows the address that's asked: no `..`, no port, no other spelling of it.
  if (u.protocol !== 'https:' || u.href !== clientId || u.hash || u.username || u.password || u.port || u.pathname === '/') return null
  const host = u.hostname
  return isIP(host.replace(/^\[|\]$/g, '')) || !host.includes('.') || host.endsWith('.') ? null : u
}

/**
 * Read an app's metadata document. Whoever sends a member to the approve page names the address,
 * so: HTTPS on a public address only (checked as the connection is made, so a name can't point
 * elsewhere between a check and the request), no redirects, at most 16 KB, five seconds in all.
 */
async function readDocument(url: string): Promise<Client | null> {
  const u = documentAddress(url)
  if (!u) return null
  const text = await new Promise<string>((resolve, reject) => {
    const req = httpsRequest(
      u,
      {
        method: 'GET',
        headers: { accept: 'application/json', 'user-agent': 'forkrail-oauth' },
        agent: false,
        signal: AbortSignal.timeout(5000),
        lookup: (host, options, done) => {
          lookups
            .resolve(host, { all: true })
            .then((addresses) => {
              if (!addresses.length || addresses.some((a) => !publicAddress(a.address))) return done(new Error('not a public address'), '', 4)
              if ((options as { all?: boolean }).all) return (done as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, addresses)
              done(null, addresses[0].address, addresses[0].family)
            })
            .catch((e: Error) => done(e as NodeJS.ErrnoException, '', 4))
        },
      },
      (res) => {
        if (res.statusCode !== 200) {
          req.destroy(new Error(`answered ${res.statusCode}`))
          return
        }
        let size = 0
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => {
          size += c.length
          if (size > 16_384) req.destroy(new Error('more than 16 KB'))
          else chunks.push(c)
        })
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
        res.on('error', reject)
      },
    )
    req.on('error', reject)
    req.end()
  })
  return documentClient(url, text)
}

/** The app a metadata document describes; null unless it names its own address and somewhere to go back to. */
export function documentClient(url: string, text: string): Client | null {
  const doc = JSON.parse(text) as Record<string, unknown> | null
  if (!doc || typeof doc !== 'object' || doc.client_id !== url) return null
  const redirects = Array.isArray(doc.redirect_uris) ? doc.redirect_uris.filter(redirectAllowed) : []
  return redirects.length ? { id: url, name: cleanName(doc.client_name, new URL(url).hostname), redirects, by: 'document' } : null
}

/* ── asking ──────────────────────────────────────────────────── */

export type Ask = { response_type?: string; client_id?: string; redirect_uri?: string; code_challenge?: string; code_challenge_method?: string; state?: string; scope?: string; resource?: string }

/** What an app may ask at most, as it's written in the address. */
const ASK_MAX = 4000

/**
 * /oauth/authorize's query for the page that asks, in one piece: a page's address is read as values
 * (`state=1e3` as 1000), and an app must get its state back as it wrote it. Null when it's too long.
 */
export function packAsk(query: string): string | null {
  const text = query.replace(/^\?/, '')
  return text.length > ASK_MAX ? null : Buffer.from(text).toString('base64url')
}

/** What the app asked, out of `packAsk`'s piece; null when it isn't one, or says something twice (RFC 6749 3.1). */
export function askOf(packed: unknown): Ask | null {
  if (typeof packed !== 'string' || !/^[\w-]{1,6000}$/.test(packed)) return null
  const given = new URLSearchParams(Buffer.from(packed, 'base64url').toString('utf8'))
  const out: Ask = {}
  for (const k of ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource'] as const) {
    const all = given.getAll(k)
    if (all.length > 1) return null
    if (all[0]) out[k] = all[0]
  }
  return out
}

/** Sites whose apps the page asks about without a warning, when the site itself publishes the app's details and takes the person back. */
const KNOWN_SITES = new Set(['claude.ai', 'claude.com', 'chatgpt.com'])

/**
 * The app as the approve page shows it. `name` is only what it calls itself, unless it's `known`.
 * `back` is where it sends its person: a site's host, a program on their own computer (`local`,
 * its host and port), or an app there by its own scheme (`scheme`, the whole address).
 */
export type AskingApp = { name: string; back: string; kind: 'site' | 'local' | 'scheme'; known: boolean }

/** What the page shows: who asks and where it goes back to, or why it can't go on. */
export type Checked = { ok: true; app: AskingApp; redirect: string; resource: string } | { ok: false; error: string; back?: string }

/** The address the app is sent back to with `params`, with the issuer (RFC 9207) and its state. */
export function backTo(redirect: string, params: Record<string, string>, state: string | undefined, issuer: string): string {
  const u = new URL(redirect)
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
  if (state) u.searchParams.set('state', state)
  u.searchParams.set('iss', issuer)
  return u.toString()
}

function appOf(client: Client, redirect: string): AskingApp {
  const u = new URL(redirect)
  const kind = u.protocol === 'https:' ? 'site' : u.protocol === 'http:' ? 'local' : 'scheme'
  return { name: client.name, back: kind === 'scheme' ? redirect : u.host, kind, known: client.by === 'document' && KNOWN_SITES.has(u.host) && KNOWN_SITES.has(new URL(client.id).host) }
}

/**
 * Check an authorization request. Until the app and its address are known nothing is sent back
 * to it (an error there is the page's to show); after, a bad request goes back as an error.
 */
export async function checkAsk(ask: Ask, issuer: string): Promise<Checked> {
  return (await examine(ask, issuer)).checked
}

async function examine(ask: Ask, issuer: string): Promise<{ checked: Checked; client: Client | null }> {
  const no = (error: string) => ({ checked: { ok: false as const, error }, client: null })
  if (!ask.client_id) return no('The app didn’t say who it is (no client_id).')
  const client = await lookups.client(ask.client_id)
  if (!client) return no('That app isn’t known here: its registration has ended, or its details couldn’t be read. Add Forkrail to it again.')
  // Always said, never filled in from the app's details: those could change between the page and the yes.
  const redirect = ask.redirect_uri
  if (!redirect) return no('The app didn’t say where to go back to (no redirect_uri).')
  if (!redirectMatches(client.redirects, redirect)) return no('The app asked to be sent back to an address it didn’t register.')
  const fail = (error: string, description: string) => ({ checked: { ok: false as const, error: description, back: backTo(redirect, { error, error_description: description }, ask.state, issuer) }, client })
  if (ask.response_type !== 'code') return fail('unsupported_response_type', 'response_type: code')
  if (!ask.code_challenge || !/^[A-Za-z0-9_-]{43}$/.test(ask.code_challenge)) return fail('invalid_request', 'code_challenge: PKCE is required')
  if (ask.code_challenge_method !== 'S256') return fail('invalid_request', 'code_challenge_method: S256')
  const resource = resourceOf(issuer)
  if (ask.resource && !sameResource(ask.resource, issuer)) return fail('invalid_target', `resource: this server signs in to ${resource}`)
  return { checked: { ok: true, app: appOf(client, redirect), redirect, resource }, client }
}

/** Whether `asked` names this server: its MCP address or the dashboard itself, any case in scheme and host. */
function sameResource(asked: string, issuer: string): boolean {
  try {
    const plain = (text: string) => {
      const u = new URL(text)
      return u.search || u.hash || u.username || u.password ? null : `${u.protocol}//${u.host}${u.pathname.replace(/\/$/, '')}`
    }
    const a = plain(asked)
    return a !== null && (a === plain(resourceOf(issuer)) || a === plain(issuer))
  } catch {
    return false
  }
}

/** The person said yes: a one-time code for the app, bound to its PKCE challenge, its address and this server's. */
export async function approve(ask: Ask, issuer: string, by: Actor & { userId: number }): Promise<string> {
  const { checked, client } = await examine(ask, issuer)
  if (!checked.ok || !client) throw new Error(checked.ok ? 'That app isn’t known here.' : checked.error)
  const code = secret('')
  const now = Date.now()
  await write(
    put({
      ...keys.mcpCode(digest(code)),
      client: client.id,
      name: client.name,
      from: checked.app.kind === 'scheme' ? `${new URL(checked.redirect).protocol}//` : checked.app.back,
      redirect: checked.redirect,
      challenge: ask.code_challenge,
      resource: checked.resource,
      uid: by.userId,
      created: now,
      expires: now + CODE_MS,
      ttl: ttl(now + CODE_MS),
    }),
  )
  await keepClient(client.id, now)
  return backTo(checked.redirect, { code }, ask.state, issuer)
}

/** The person said no. */
export async function refuse(ask: Ask, issuer: string): Promise<string> {
  const checked = await checkAsk(ask, issuer)
  if (!checked.ok) throw new Error(checked.error)
  return backTo(checked.redirect, { error: 'access_denied', error_description: 'The person said no.' }, ask.state, issuer)
}

/* ── tokens ──────────────────────────────────────────────────── */

const refused = (error: string, description: string): Answer => ({ status: 400, json: { error, error_description: description } })
const noGrant = (description: string) => refused('invalid_grant', description)

const pkce = (verifier: string) => createHash('sha256').update(verifier).digest('base64url')

/** Where an app, a person's place in the team and a name's addresses are found: tests put their own in. */
export const lookups = { client: clientOf, member: memberOf, resolve: lookup }

/** The grant's person as they are now, or null: gone from the team, or a member only since after it was made. */
async function personOf(grant: Item) {
  const who = await lookups.member(grant.uid)
  return who && who.member.created <= grant.created ? who : null
}

/** Still the membership just read: a removal in between leaves no token behind. */
const stillMember = (uid: number, member: Item) => check(keys.member(uid), '#created = :created', { values: { ':created': member.created } })

/** A new access token and refresh token for a grant, as writes. */
function minted(grantId: string, client: string, now: number) {
  const access = secret(ACCESS_PREFIX)
  const refresh = secret(REFRESH_PREFIX)
  const ends = now + GRANT_DAYS * DAY
  return {
    writes: [
      put({ ...keys.mcpAccess(digest(access)), grant: grantId, expires: now + ACCESS_MS, ttl: ttl(now + ACCESS_MS) }),
      put({ ...keys.mcpRefresh(digest(refresh)), grant: grantId, client, expires: ends, ttl: ttl(ends) }),
    ],
    answer: { status: 200, json: { access_token: access, token_type: 'Bearer', expires_in: ACCESS_MS / 1000, refresh_token: refresh, scope: SCOPE } } satisfies Answer,
  }
}

/** Something that works once was used twice: whoever holds the copy loses what it gave, with the app itself. */
async function endCopied(grantId: string, what: string) {
  const grant = await get(keys.mcpGrant(grantId))
  if (!grant) return
  await retrying(() => transact([remove(keys.mcpGrant(grantId)), audited({ userId: null, login: 'forkrail' }, 'mcp_ended', grant.name, { why: `${what} was used twice`, user: grant.uid })]))
  console.warn(`oauth: ${what} was used a second time; grant ${grantId} ended`)
}

/** What a transaction that lost means: used a moment ago by someone else, or a clash worth trying again (thrown). */
function lost(e: unknown, answer: Answer): Answer {
  if (e instanceof Cancelled && e.reasons.includes('ConditionalCheckFailed')) return answer
  throw e
}

/** The token endpoint: a code for tokens, or a refresh token for new ones. */
export async function token(form: URLSearchParams, issuer: string, ip: string | null): Promise<Answer> {
  // A value sent twice could be read one way here and another way elsewhere (RFC 6749 3.2).
  if (new Set(form.keys()).size !== [...form.keys()].length) return refused('invalid_request', 'each parameter once')
  const resource = form.get('resource')
  if (resource && !sameResource(resource, issuer)) return refused('invalid_target', `resource: this server's tokens are for ${resourceOf(issuer)}`)
  switch (form.get('grant_type')) {
    case 'authorization_code':
      return firstTokens(form, issuer, ip)
    case 'refresh_token':
      return nextTokens(form, issuer)
    default:
      return refused('unsupported_grant_type', 'grant_type: authorization_code or refresh_token')
  }
}

async function firstTokens(form: URLSearchParams, issuer: string, ip: string | null): Promise<Answer> {
  const code = form.get('code') ?? ''
  const verifier = form.get('code_verifier') ?? ''
  if (!code || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return refused('invalid_request', 'code and code_verifier are required')
  const key = keys.mcpCode(digest(code))
  const item = SECRET.test(code) ? await get(key) : null
  const now = Date.now()
  if (!item || !(item.expires > now)) return noGrant('the code has ended or was used')
  if (item.client !== form.get('client_id')) return noGrant('the code is another app’s')
  if (item.resource !== resourceOf(issuer)) return noGrant('the code was asked for at another address')
  // OAuth 2.1 leaves it out here (PKCE does its work); one that's sent must be the same.
  if (form.has('redirect_uri') && form.get('redirect_uri') !== item.redirect) return noGrant('redirect_uri isn’t the one the code was asked with')
  if (pkce(verifier) !== item.challenge) return noGrant('code_verifier doesn’t match the code_challenge')
  if (item.grant) {
    await endCopied(item.grant, 'a code')
    return noGrant('the code was used already')
  }
  const who = await personOf(item)
  if (!who) return noGrant('the person who approved it is no longer in the team')

  const grant = randomBytes(12).toString('base64url')
  const fresh = minted(grant, item.client, now)
  const ends = now + GRANT_DAYS * DAY
  const theirs = await ofUser(item.uid, 'mcpgrant#')
  theirs.sort((a, b) => (b.used ?? b.created) - (a.used ?? a.created))
  const beyond = theirs.slice(GRANTS_PER_PERSON - 1, GRANTS_PER_PERSON - 1 + 50)
  try {
    await transact([
      // Kept, marked, until it would have ended: a second use of it shows a copy.
      update(key, 'SET #grant = :grant', { condition: 'attribute_exists(#pk) AND attribute_not_exists(#grant)', values: { ':grant': grant } }),
      stillMember(item.uid, who.member),
      put({ ...keys.mcpGrant(grant), uid: item.uid, client: item.client, name: item.name, from: item.from, resource: item.resource, created: now, used: now, expires: ends, ttl: ttl(ends), ip: ip ?? undefined }),
      ...fresh.writes,
      audited({ userId: item.uid, login: who.user.login, ip }, 'mcp_connected', item.name, { from: item.from }),
      ...beyond.map((g) => remove({ pk: g.pk, sk: g.sk })),
    ])
  } catch (e) {
    return lost(e, noGrant('the code was used already'))
  }
  return fresh.answer
}

async function nextTokens(form: URLSearchParams, issuer: string): Promise<Answer> {
  const presented = form.get('refresh_token') ?? ''
  const key = keys.mcpRefresh(digest(presented))
  const item = presented.startsWith(REFRESH_PREFIX) && SECRET.test(presented) ? await get(key) : null
  const now = Date.now()
  if (!item || !(item.expires > now)) return noGrant('the refresh token has ended: sign in again')
  if (item.replaced) {
    await endCopied(item.grant, 'a refresh token')
    return noGrant('the refresh token was used already: sign in again')
  }
  const client = form.get('client_id')
  if (client && item.client !== client) return noGrant('the refresh token is another app’s')
  const grant = await get(keys.mcpGrant(item.grant))
  if (!grant || !(grant.expires > now)) return noGrant('the connection was ended: sign in again')
  if (grant.resource !== resourceOf(issuer)) return noGrant('the refresh token is for another address')
  const who = await personOf(grant)
  if (!who) return noGrant('the person who approved it is no longer in the team')

  const fresh = minted(item.grant, item.client, now)
  const ends = now + GRANT_DAYS * DAY
  try {
    await transact([
      // Kept, marked, until it would have ended: a second use of it shows a copy.
      update(key, 'SET #replaced = :now', { condition: 'attribute_exists(#pk) AND attribute_not_exists(#replaced)', values: { ':now': now } }),
      update(keys.mcpGrant(item.grant), 'SET #used = :now, #expires = :ends, #ttl = :ttl', { condition: 'attribute_exists(#pk)', values: { ':now': now, ':ends': ends, ':ttl': ttl(ends) } }),
      stillMember(grant.uid, who.member),
      ...fresh.writes,
    ])
  } catch (e) {
    return lost(e, noGrant('the refresh token was used already, or the connection was ended: sign in again'))
  }
  await keepClient(item.client, now)
  return fresh.answer
}

/** RFC 7009: an app signs itself out, with either token. Whether it was one of ours (the app isn't told). */
export async function revoke(form: URLSearchParams): Promise<boolean> {
  const t = form.get('token') ?? ''
  if (!SECRET.test(t)) return false
  const item = await get(t.startsWith(REFRESH_PREFIX) ? keys.mcpRefresh(digest(t)) : keys.mcpAccess(digest(t)))
  if (!item?.grant) return false
  const grant = await get(keys.mcpGrant(item.grant))
  if (grant) {
    const user = await get(keys.user(grant.uid))
    await transact([remove(keys.mcpGrant(item.grant)), audited({ userId: grant.uid, login: user?.login ?? String(grant.uid) }, 'mcp_disconnected', grant.name, { by: 'the app' })])
  }
  return true
}

/* ── using a token ───────────────────────────────────────────── */

/**
 * Who a chat app acts as: as a terminal's account, with the app's name as its machine's, the grant
 * it works under, and whether its person is an owner, which it isn't itself.
 */
export type McpAccount = TerminalAccount & { grant: string; owners: boolean }

/** The most an app may do for someone with `role`: an owner's works as a member, here and in the control function. */
export const appRole = (role: Role): Exclude<Role, 'owner'> => (role === 'owner' ? 'member' : role)

/** Who an access token acts as at `issuer`, now: null if it ended, its grant was ended, it's for another address, or they left the team. */
export async function accessAccount(access: string, issuer: string): Promise<McpAccount | null> {
  if (!access.startsWith(ACCESS_PREFIX) || !SECRET.test(access)) return null
  const a = await get(keys.mcpAccess(digest(access)))
  if (!a || !(a.expires > Date.now())) return null
  return grantAccount(a.grant, issuer)
}

/** Who a grant acts as, now: for a call that goes on for minutes, asked again on the way (internal.ts). */
export async function grantAccount(id: string, issuer: string): Promise<McpAccount | null> {
  const now = Date.now()
  const grant = await get(keys.mcpGrant(id))
  if (!grant || !(grant.expires > now) || grant.resource !== resourceOf(issuer)) return null
  const who = await personOf(grant)
  if (!who) return null
  if (!(grant.used > now - TOUCH_MS)) {
    const touched = (key: { pk: string; sk: string }, field: string) => write(update(key, `SET #${field} = :now`, { condition: 'attribute_exists(#pk)', values: { ':now': now } }))
    await Promise.all([touched(keys.mcpGrant(id), 'used'), touched(keys.user(grant.uid), 'seen')]).catch((e) => console.error(`mcp: marking ${id} as used: ${(e as Error).message}`))
  }
  const account = accountOf(who.user, who.member)
  return { ...account, role: appRole(account.role), owners: account.role === 'owner', machine: grant.name, team: who.team?.name ?? '', createdAt: grant.created, grant: id }
}

/* ── the Account page ────────────────────────────────────────── */

export type GrantRow = { id: string; name: string; from: string; createdAt: number; lastUsedAt: number }

/** The apps a person connected, the most recently used first. One connected in the last second may be missing. */
export async function grantsOf(userId: number): Promise<GrantRow[]> {
  const now = Date.now()
  const live = (await ofUser(userId, 'mcpgrant#')).filter((g) => g.expires > now)
  live.sort((a, b) => b.used - a.used)
  return live.slice(0, 100).map((g) => ({ id: (g.pk as string).slice('mcpgrant#'.length), name: g.name, from: g.from ?? '', createdAt: g.created, lastUsedAt: g.used }))
}

/** End one of a person's connections: its tokens stop working at once. Whether there was one. */
export async function endGrant(userId: number, id: string, by: Actor): Promise<boolean> {
  if (!/^[\w-]{8,40}$/.test(id)) return false
  const g = await get(keys.mcpGrant(id))
  if (!g || g.uid !== userId) return false
  try {
    await transact([remove(keys.mcpGrant(id), { condition: '#uid = :uid', values: { ':uid': userId } }), audited(by, 'mcp_disconnected', g.name)])
    return true
  } catch (e) {
    if (e instanceof Cancelled) return false
    throw e
  }
}
