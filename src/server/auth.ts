/*
 * Who is asking. Every request passes `gate` (from `src/start.ts`) before any
 * page or server function runs, and every server function asks `need` for the
 * person and their role.
 *
 * People sign in with GitHub, through the install's own GitHub App
 * (`github.ts`): `/auth/github` sends them there, GitHub sends them back to
 * `/auth/github/callback`, and whoever they turn out to be is let in if they are
 * one of the install's owners or a member of its team (`accounts.ts`). A session
 * is a random token in an HttpOnly cookie; the dashboard's table keeps its hash. Each worker
 * remembers a session for 30 seconds, so a page isn't one database query per
 * request, and so someone removed is out everywhere within that time.
 *
 * GitHub sends people back only to addresses the app lists, and a preview
 * deployment's address isn't one. So a preview names itself in the `state` it
 * sends, the listed address (production) passes GitHub's answer on to it
 * untouched, and the preview finishes the sign-in against its own cookie.
 *
 * A terminal signs in another way (`forkrail login`, `tokens.ts`) and then
 * talks to `/api/v1` only, with its token in an Authorization header and never
 * a cookie: `bearer` says whose it is. A chat app a person connected (`mcp/oauth.ts`) has a token
 * of its own too, for the MCP server at `/mcp` and nothing else.
 *
 * On a laptop there is no gate unless FORKRAIL_AUTH=github asks for one: the
 * developer is the install's first owner (or FORKRAIL_DEV_LOGIN).
 */

import { randomBytes, timingSafeEqual } from 'node:crypto'

import { getRequest } from '@tanstack/react-start/server'

import * as accounts from './accounts.ts'
import type { Account, Actor, Role } from './accounts.ts'
import * as github from './github.ts'
import { bearerFor } from './mcp/internal.ts'
import { MCP_OPEN } from './mcp/paths.ts'
import * as tokens from './tokens.ts'
import { OWN_PROJECT } from './own.ts'
import { orLast } from './ride-out.ts'

export type { Role } from './accounts.ts'

export type Viewer = {
  /** Null on a developer's laptop: nobody's account. */
  userId: number | null
  githubId: number | null
  login: string
  name: string
  avatar: string | null
  role: Role
  via: 'github' | 'local'
}

export const CALLBACK_PATH = '/auth/github/callback'
/** The browser keeps the cookie this long; the session itself ends 30 days after its last use. */
const COOKIE_DAYS = 180
/** How long a sign-in may take between leaving for GitHub and coming back. */
const OAUTH_SECONDS = 600
const REMEMBER_MS = 30_000
const RANK: Record<Role, number> = { viewer: 0, developer: 1, member: 2, owner: 3 }
/** What a role that isn't enough is told. */
const TOO_LITTLE: Record<Role, string> = {
  viewer: 'Your role is viewer: it can look, not change. An owner can make you a member.',
  developer: "Your role is developer: it deploys previews and changes their env vars. Production and a project's settings are a member's to change.",
  member: 'Only an owner of the team can do that.',
  owner: 'Only an owner of the team can do that.',
}

const onLambda = !!process.env.AWS_LAMBDA_FUNCTION_NAME
const sample = process.env.FORKRAIL_DATA === 'sample'
/** Whether requests must be signed in: always on forkrail, on a laptop only when asked. */
export const enforced = !sample && (onLambda || process.env.FORKRAIL_AUTH === 'github')

/* ── cookies and small answers ───────────────────────────────── */

/** A request's cookies. One sent twice (set from two places) counts as not sent: which is ours can't be told. */
function cookiesOf(request: Request): Record<string, string> {
  const out: Record<string, string> = {}
  const twice = new Set<string>()
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const at = part.indexOf('=')
    if (at <= 0) continue
    const name = part.slice(0, at).trim()
    if (name in out) twice.add(name)
    out[name] = part.slice(at + 1).trim()
  }
  for (const name of twice) delete out[name]
  return out
}

function hostOf(request: Request) {
  return (request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? new URL(request.url).host).toLowerCase()
}

/** Cookies are Secure wherever the page is: always on forkrail, not on http://localhost. */
function secure(request: Request) {
  return onLambda || (request.headers.get('x-forwarded-proto') ?? new URL(request.url).protocol.replace(':', '')) === 'https'
}

/*
 * Every deployed app is on this site, and a cookie one of them sets for the whole
 * domain would come here too, in place of ours. A `__Host-` cookie is taken only
 * from this host itself (Secure, Path=/, no Domain), so none of them can set one.
 * Plain http (a laptop) can't have the prefix.
 */
function sessionCookie(request: Request) {
  return secure(request) ? '__Host-forkrail_sid' : 'forkrail_sid'
}

function oauthCookie(request: Request) {
  return secure(request) ? '__Host-forkrail_oauth' : 'forkrail_oauth'
}

/** This dashboard's own address as the asker reached it, `https://dashboard.example.com`: for the links and addresses it hands out. */
export function originOf(request: Request): string {
  return `${secure(request) ? 'https' : 'http'}://${hostOf(request)}`
}

function cookie(request: Request, name: string, value: string, maxAge: number) {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure(request) ? '; Secure' : ''}`
}

/** The cookies from before the prefix, gone once someone signs in again. */
const UNPREFIXED_GONE = ['forkrail_sid=; Path=/; Max-Age=0', 'forkrail_oauth=; Path=/auth; Max-Age=0']

function redirect(location: string, cookies: string[] = [], status = 303) {
  const headers = new Headers({ location, 'cache-control': 'no-store' })
  for (const c of cookies) headers.append('set-cookie', c)
  return new Response(null, { status, headers })
}

/** A cookie's percent-encoded part, or nothing if it isn't one (cookies are the browser's to send). */
function decoded(part: string) {
  try {
    return decodeURIComponent(part)
  } catch {
    return ''
  }
}

/**
 * A same-site path to go back to after signing in, or `/`. Browsers drop tabs and
 * line breaks from a Location and read `\` as `/`, so either could turn a path
 * into another host: a path with them is refused, and what's left must resolve
 * on this origin.
 */
function safeNext(next: string | null | undefined) {
  if (!next || !next.startsWith('/') || /[\x00-\x1f\x7f\\]/.test(next) || next.startsWith('//') || next.startsWith('/sign-in')) return '/'
  try {
    const url = new URL(next, 'https://here.invalid')
    return url.origin === 'https://here.invalid' ? next : '/'
  } catch {
    return '/'
  }
}

function same(a: string, b: string) {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/* ── who a request is from ───────────────────────────────────── */

const remembered = new Map<string, { at: number; account: Account | null }>()
const identified = new WeakMap<Request, { viewer: Viewer; token: string | null } | null>()

async function accountOf(token: string): Promise<Account | null> {
  const hit = remembered.get(token)
  if (hit && Date.now() - hit.at < REMEMBER_MS) return hit.account
  // A read that fails for a moment doesn't sign out someone seen signed in minutes ago (ride-out.ts).
  // What it stood in for isn't remembered as new: the next request reads again.
  let read = false
  const account = await orLast(
    async () => {
      const found = await accounts.sessionAccount(token)
      read = true
      return found
    },
    hit?.account ? { at: hit.at, value: hit.account } : undefined,
    'sessions',
  )
  if (!read) return account
  if (remembered.size > 5_000) remembered.clear()
  remembered.set(token, { at: Date.now(), account })
  return account
}

/** Forget what's remembered of a person's sessions and terminals, after their role or membership changed. */
export function forget(userId: number) {
  for (const [token, hit] of remembered) if (hit.account?.userId === userId) remembered.delete(token)
  for (const [token, hit] of rememberedTokens) if (hit.account?.userId === userId) rememberedTokens.delete(token)
}

/* ── a terminal's token ──────────────────────────────────────── */

export type TerminalAccount = NonNullable<Awaited<ReturnType<typeof tokens.tokenAccount>>>
const rememberedTokens = new Map<string, { at: number; account: TerminalAccount | null }>()

/**
 * Who a request to the API is from: the person its `Authorization: Bearer`
 * token belongs to, with their role as it is now, or null. Remembered for 30
 * seconds like a session. Cookies are never read here, so no page a browser
 * visits can make a request that counts as its user's.
 */
export async function bearer(request: Request): Promise<{ viewer: Viewer; account: TerminalAccount; token: string } | null> {
  // A chat app's call, made for it by the dashboard's own MCP server; its token from anywhere else is nobody's.
  const app = bearerFor(request)
  if (app !== undefined) return app && { viewer: viewerOf(app.account), account: app.account, token: app.token }
  const token = /^Bearer (frk_[\w-]{40,100})$/.exec(request.headers.get('authorization') ?? '')?.[1]
  if (!token) return null
  let hit = rememberedTokens.get(token)
  if (!hit || Date.now() - hit.at >= REMEMBER_MS) {
    hit = { at: Date.now(), account: await tokens.tokenAccount(token) }
    if (rememberedTokens.size > 5_000) rememberedTokens.clear()
    rememberedTokens.set(token, hit)
  }
  return hit.account ? { viewer: viewerOf(hit.account), account: hit.account, token } : null
}

/** A token that was just made or ended: what's remembered of it is out of date. */
export function forgetToken(token: string) {
  rememberedTokens.delete(token)
}

/** Whether `role` may do what needs `min`. A role this build doesn't know may do nothing. */
export function allows(role: Role, min: Role) {
  return (RANK[role] ?? -1) >= RANK[min]
}

/** What someone whose `role` isn't `min` is told. */
export function tooLittle(role: Role, min: Role) {
  return min === 'owner' ? TOO_LITTLE.owner : (TOO_LITTLE[role] ?? TOO_LITTLE.viewer)
}

function viewerOf(account: Account): Viewer {
  return { userId: account.userId, githubId: account.githubId, login: account.login, name: account.name ?? account.login, avatar: account.avatar, role: account.role, via: 'github' }
}

/** The person behind a request's cookies, or null. Asked once per request. */
async function identify(request: Request): Promise<{ viewer: Viewer; token: string | null } | null> {
  if (identified.has(request)) return identified.get(request)!
  const token = cookiesOf(request)[sessionCookie(request)]
  let found: { viewer: Viewer; token: string | null } | null = null
  if (token && /^[\w-]{20,100}$/.test(token)) {
    const account = await accountOf(token)
    if (account) found = { viewer: viewerOf(account), token }
  }
  identified.set(request, found)
  return found
}

let developer: Promise<Viewer> | null = null
/** With no gate (a laptop, or sample data): the developer, as an owner. */
function localViewer(): Promise<Viewer> {
  developer ??= (async () => {
    const wanted = process.env.FORKRAIL_DEV_LOGIN
    const owners = sample ? [] : await github.installOwners().catch(() => [])
    const owner = owners.find((o) => o.login.toLowerCase() === wanted?.toLowerCase()) ?? (wanted ? undefined : owners[0])
    const login = owner?.login ?? wanted ?? 'local'
    return { userId: null, githubId: owner?.id ?? null, login, name: owner?.name ?? login, avatar: owner ? `https://avatars.githubusercontent.com/u/${owner.id}?v=4` : null, role: 'owner', via: 'local' } satisfies Viewer
  })()
  return developer
}

/** Who `request` is from, or null if nobody's signed in: for routes the gate lets through unsigned (`/protection`). */
export async function signedIn(request: Request): Promise<Viewer | null> {
  if (!enforced) return localViewer()
  return (await identify(request))?.viewer ?? null
}

/** Who is asking, inside a server function or route. */
export async function current(): Promise<Viewer> {
  if (!enforced) return localViewer()
  const found = await identify(getRequest())
  if (!found) throw new Error('Sign in again')
  return found.viewer
}

/** The person asking, if their role is at least `min`; otherwise an error they can read. */
export async function need(min: Role = 'viewer'): Promise<Viewer> {
  const viewer = await current()
  if (!allows(viewer.role, min)) throw new Error(tooLittle(viewer.role, min))
  await viewOnly(min)
  return viewer
}

/**
 * With demo values or blur on and changes not allowed (lib/view-mode.ts), a change is
 * refused whoever asks: anything that needs more than a viewer, sent as a POST.
 */
async function viewOnly(min: Role) {
  if (min === 'viewer') return
  const demo = await import('./demo.ts')
  if (demo.refusesChange()) throw new Error(demo.VIEW_ONLY_MESSAGE)
}

/**
 * `need`, with the asker's role read from storage now rather than remembered:
 * for changes to who's in the team and what they may do, so an owner removed
 * or demoted a moment ago (whose role another instance still remembers) can't
 * use those seconds to change the team back.
 */
export async function needNow(min: Role = 'viewer'): Promise<Viewer> {
  if (!enforced) return need(min)
  const found = await identify(getRequest())
  if (!found?.token) throw new Error('Sign in again')
  const account = await accounts.sessionAccount(found.token)
  remembered.set(found.token, { at: Date.now(), account })
  if (!account) throw new Error('Sign in again')
  const viewer = viewerOf(account)
  if (!allows(viewer.role, min)) throw new Error(tooLittle(viewer.role, min))
  await viewOnly(min)
  return viewer
}

/** The asker as the audit table records them, and their session's token. */
export async function actor(): Promise<{ viewer: Viewer; by: Actor; token: string | null }> {
  const viewer = await current()
  const request = enforced ? getRequest() : null
  const token = request ? ((await identify(request))?.token ?? null) : null
  return { viewer, by: { userId: viewer.userId, login: viewer.login, ip: request?.headers.get('x-real-ip') ?? null }, token }
}

/* ── signing in with GitHub ──────────────────────────────────── */


/** Whether `host` is one of this project's own deployments (`<project>-<id>.<base domain>`). */
async function ownDeployment(host: string): Promise<boolean> {
  const { routesNow, settings } = await import('./state.ts')
  const base = (await settings()).base_domain
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (!new RegExp(`^${escape(OWN_PROJECT)}-[0-9a-f]{8}\\.${escape(base)}$`).test(host)) return false
  // And the routers serve it as one: a sign-in's answer goes only to a deployment of this project,
  // never to whatever else could hold a host of that shape.
  const routes = await routesNow()
  const id = routes.hosts[host]
  return !!id && routes.deployments[id]?.project === OWN_PROJECT
}

/**
 * The dashboard's address is where GitHub sends people back to first (the app's `callback`, set
 * by `forkrail git setup`). A page asked for on the project's built-in `<project>.<base>` address
 * moves there, so everyone signs in on one host; sign-in, webhooks, builds' logs, deploy hooks,
 * the terminal's API, protection and server functions answer on both. Nothing moves while the
 * first callback is the built-in address itself.
 */
async function moved(request: Request, pathname: string, handlerType: string, app: github.App): Promise<Response | null> {
  // Chat apps' addresses move whatever the method: the app's sign-in names one address, and it's the pages' (mcp/oauth.ts).
  if (handlerType === 'serverFn' || (request.method !== 'GET' && request.method !== 'HEAD' && !MCP_OPEN.test(pathname))) return null
  if (/^\/(auth|api|_serverFn)\//.test(pathname) || pathname === '/protection' || pathname === CALLBACK_PATH) return null
  const home = new URL(app.callback)
  if (home.protocol !== 'https:') return null
  const host = hostOf(request)
  if (host === home.host) return null
  const { settings } = await import('./state.ts')
  if (host !== `${OWN_PROJECT}.${(await settings()).base_domain}`) return null
  const url = new URL(request.url)
  return redirect(`https://${home.host}${url.pathname}${url.search}`, [], 308)
}

/** The address GitHub is told to come back to: this host's own if the app lists it, else the app's first. */
function redirectUri(app: github.App, host: string) {
  const mine = app.callbacks.find((c) => new URL(c).host === host)
  return { uri: mine ?? app.callback, listed: !!mine }
}

function startGithub(request: Request, app: github.App): Response {
  const url = new URL(request.url)
  const next = safeNext(url.searchParams.get('next'))
  const nonce = randomBytes(16).toString('base64url')
  const verifier = randomBytes(32).toString('base64url')
  const host = hostOf(request)
  const { uri, listed } = redirectUri(app, host)
  // A host GitHub won't come back to (a preview) names itself, for the listed one to pass the answer on.
  const state = listed ? nonce : `${nonce}.${host}`
  const saved = cookie(request, oauthCookie(request), `${nonce}.${verifier}.${encodeURIComponent(next)}`, OAUTH_SECONDS)
  return redirect(github.authorizeUrl(app, uri, state, verifier), [saved], 302)
}

async function finishGithub(request: Request, app: github.App): Promise<Response> {
  const url = new URL(request.url)
  const host = hostOf(request)
  const state = url.searchParams.get('state') ?? ''
  const dot = state.indexOf('.')
  const nonce = dot < 0 ? state : state.slice(0, dot)
  const forHost = dot < 0 ? '' : state.slice(dot + 1)
  if (forHost && forHost !== host) {
    // Another of this project's deployments began this sign-in: it holds the cookie that finishes it.
    if (!(await ownDeployment(forHost))) return redirect('/sign-in?error=expired')
    return redirect(`https://${forHost}${CALLBACK_PATH}${url.search}`, [], 302)
  }
  const clear = cookie(request, oauthCookie(request), '', 0)
  // The nonce and verifier are base64url, without dots; where they were going may have some (a host in `/protection?host=…`).
  const [savedNonce, verifier, ...rest] = (cookiesOf(request)[oauthCookie(request)] ?? '').split('.')
  const savedNext = rest.join('.')
  // Where they were going, kept through a failure so the next try still lands there.
  const next = safeNext(decoded(savedNext ?? ''))
  const fail = (error: string, extra = '') => redirect(`/sign-in?error=${error}${extra}${next === '/' ? '' : `&next=${encodeURIComponent(next)}`}`, [clear])
  if (url.searchParams.get('error')) return fail('denied')
  const code = url.searchParams.get('code')
  if (!code || !nonce || !savedNonce || !verifier || !same(savedNonce, nonce)) return fail('expired')

  let profile
  try {
    profile = await github.whoSignedIn(app, code, redirectUri(app, host).uri, verifier)
  } catch (e) {
    console.error(`sign-in: ${(e as Error).message}`)
    return fail('github')
  }
  const from = { ip: request.headers.get('x-real-ip'), agent: request.headers.get('user-agent') }
  let result
  try {
    const owner = (await github.installOwners()).some((o) => o.id === profile.id)
    result = await accounts.signIn(profile, owner, from)
  } catch (e) {
    console.error(`sign-in: the database: ${(e as Error).message}`)
    return fail('database')
  }
  if (!result) return fail('not-member', `&login=${encodeURIComponent(profile.login)}`)
  remembered.set(result.token, { at: Date.now(), account: result.account })
  return redirect(next, [cookie(request, sessionCookie(request), result.token, COOKIE_DAYS * 86_400), clear, ...(secure(request) ? UNPREFIXED_GONE : [])])
}

async function signOut(request: Request): Promise<Response> {
  const token = cookiesOf(request)[sessionCookie(request)]
  if (token) {
    remembered.delete(token)
    await accounts.signOut(token).catch((e) => console.error(`sign-out: ${(e as Error).message}`))
  }
  return redirect('/sign-in', [cookie(request, sessionCookie(request), '', 0)])
}

/**
 * A request on the public site's host for something that isn't a site page: to the same path on
 * the dashboard's own address (the GitHub App's callback host), where signing in happens.
 */
async function toDashboard(request: Request, pathname: string, handlerType: string): Promise<Response> {
  const app = enforced ? await github.app().catch(() => null) : null
  const home = app ? new URL(app.callback) : null
  if (!home || handlerType === 'serverFn' || (request.method !== 'GET' && request.method !== 'HEAD') || home.host === hostOf(request)) {
    return new Response('Not found\n', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
  }
  const url = new URL(request.url)
  return redirect(`https://${home.host}${pathname}${url.search}`, [], 308)
}

/* ── the gate ────────────────────────────────────────────────── */

/**
 * Decide a request before anything else runs: an answer of the gate's own (a
 * redirect to sign in, the sign-in flow's steps, a refusal), or null to let it
 * through to the page or function it asked for.
 */
export async function gate(request: Request, pathname: string, handlerType: string): Promise<Response | null> {
  // The public site (server/site.ts) has a host of its own (www.forkrail.com); the dashboard keeps its own.
  const site = await import('./site.ts')
  const host = hostOf(request)
  const reading = request.method === 'GET' || request.method === 'HEAD'
  if (handlerType !== 'serverFn') {
    const discovery = await import('./site-discovery.ts')
    const found = discovery.serveDiscovery(request, pathname, host)
    if (found) return found
  }
  if (site.isPublicHost(host)) {
    // Its pages are anyone's; anything else there (sign-in, the dashboard) is the dashboard's, at the dashboard's address.
    if (handlerType !== 'serverFn' && reading && (pathname === '/' || site.sitePage(pathname))) return null
    return toDashboard(request, pathname, handlerType)
  }
  if (handlerType !== 'serverFn' && reading && pathname === '/robots.txt') {
    // The dashboard's own address, and every preview of it, stay out of search engines.
    return new Response('User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } })
  }
  if (handlerType !== 'serverFn' && site.sitePage(pathname)) {
    // On the dashboard's address the site's pages move to the site's; with no site, there are none.
    if (!site.publicSite || !reading) return new Response('Not found\n', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
    const url = new URL(request.url)
    return redirect(`https://${site.publicHosts[0]}${url.pathname}${url.search}`, [], 308)
  }
  if (!enforced) return null
  const app = await github.app().catch((e) => {
    console.error(`the GitHub App's record: ${(e as Error).message}`)
    return null
  })
  if (!app) {
    return new Response('This install has no GitHub App yet, so nobody can sign in. Run `forkrail git setup`.\n', { status: 503 })
  }
  const url = new URL(request.url)
  const method = request.method

  const elsewhere = await moved(request, pathname, handlerType, app)
  if (elsewhere) return elsewhere

  if (pathname === '/auth/github' && method === 'GET') return startGithub(request, app)
  if (pathname === CALLBACK_PATH && method === 'GET') return finishGithub(request, app)
  if (pathname === '/sign-out' && method === 'POST') return signOut(request)
  if (pathname === '/sign-in' && method !== 'GET' && method !== 'HEAD') return new Response(null, { status: 404 })

  // These prove themselves another way: a build with its deployment's key (sending lines, or asking
  // how far the log got: server/builds.ts), GitHub with its signature.
  if ((method === 'POST' || method === 'GET') && /^\/api\/builds\/[0-9a-f]{8}\/log$/.test(pathname)) return null
  if (method === 'POST' && pathname === '/api/github/webhook') return null
  // A deploy hook's address is its own proof: the secret in it (server/deploy-hooks.ts).
  if ((method === 'GET' || method === 'POST') && /^\/api\/deploy-hooks\/[^/]+\/[^/]+$/.test(pathname)) return null
  // A terminal with its token, or one asking to sign in (routes/api.v1.$.ts checks which).
  if (pathname.startsWith('/api/v1/')) return null
  // A chat app with its token, or signing in: each address checks what it's sent (server/mcp/). The page that approves one isn't among them.
  if (MCP_OPEN.test(pathname)) return null
  // Where the routers send visitors of a protected deployment: a member is let in once signed in,
  // anyone with the password at once (routes/protection.ts decides).
  if (pathname === '/protection' && (method === 'GET' || method === 'HEAD' || method === 'POST')) return null

  let found
  try {
    found = await identify(request)
  } catch (e) {
    console.error(`sessions: ${(e as Error).message}`)
    if (handlerType === 'serverFn') return Response.json({ error: "The dashboard can't reach its database right now." }, { status: 503 })
    if (pathname !== '/sign-in') return redirect('/sign-in?error=database')
    found = null
  }
  if (pathname === '/sign-in') return found ? redirect(safeNext(url.searchParams.get('next'))) : null
  if (found) return null
  if (handlerType === 'serverFn') return Response.json({ error: 'Sign in again' }, { status: 401 })
  return redirect(`/sign-in?next=${encodeURIComponent(url.pathname + url.search)}`)
}
