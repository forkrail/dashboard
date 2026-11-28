/*
 * Deployment protection (C3), the dashboard's half. The routers check every
 * request to a protected host (crates/router/src/protection.rs); this server
 * grants access by signing a token they can verify but never make, with the
 * install's key (SSM `/forkrail/web/protection-key`, `forkrail protection
 * setup`). Tokens are EdDSA JWTs for one host:
 *
 * - a team member's, from `/protection` once they're signed in here (12 h);
 * - the password's, from the same page (12 h; a new password ends them);
 * - a share link's, made from a deployment's page (until it's taken back);
 * - `forkrail curl`'s, through the API (1 h).
 *
 * The settings the routers apply are in the routing table, changed through the
 * control function (crates/cli/src/protection.rs). What they never see stays
 * in this server's table: the password's scrypt hash, the bypass secrets'
 * names, the share links' details. Neither a secret nor a token is stored: a
 * share link is signed again from its details when it's asked for (Ed25519
 * signs the same claims the same way), which takes the key as well.
 */

import { createPrivateKey, randomBytes, scrypt, sign, timingSafeEqual, createHash, type KeyObject } from 'node:crypto'
import { promisify } from 'node:util'

import { cached, secret } from './aws.ts'
import { control, type ControlResult } from './control.ts'
import { routesNow, settings, type Routes } from './state.ts'
import { add, get, keys, partition, put, remove, ttl, write } from './web-table.ts'

export type ProtectionScope = 'standard' | 'all' | 'off'
export type TrustedScope = 'standard' | 'all' | 'production'
export type TrustedIps = { scope: TrustedScope; addresses: string[] }

/** One project's settings as the routers apply them (crates/common/src/protection.rs, `Protection`). */
export type ProtectionSettings = {
  scope: ProtectionScope
  members?: boolean
  password_version?: number
  trusted_ips?: TrustedIps
  options_paths?: string[]
  exceptions?: string[]
  bypass?: string[]
  revoked_before?: number
  revoked_shares?: string[]
}

/** How the control function answers (crates/cli/src/protection.rs, `View`). */
export type ProtectionView = { project: string; protection: ProtectionSettings; own: boolean; default: ProtectionScope; login?: string; ready: boolean }

/** What the control function may be asked (crates/cli/src/protection.rs, `ProtectionOp`). */
export type ProtectionOp =
  | { op: 'get'; project: string }
  | {
      op: 'update'
      project: string
      scope?: ProtectionScope
      members?: boolean
      password?: boolean
      trusted_ips?: TrustedIps | null
      options_paths?: string[]
      exceptions?: string[]
      sign_out?: boolean
    }
  | { op: 'bypass_add'; project: string; hash: string; secret?: string }
  | { op: 'bypass_remove'; project: string; hash: string; env?: boolean }
  | { op: 'share_revoke'; project: string; id: string }
  | { op: 'default'; scope: ProtectionScope }

export const KEY_PARAM = '/forkrail/web/protection-key'
/** The system env var the chosen bypass secret reaches deployments as. */
export const BYPASS_ENV = 'FORKRAIL_AUTOMATION_BYPASS_SECRET'
/** A sign-in's token lasts this long: 12 hours, then the browser comes back here. */
const SIGN_IN_S = 12 * 3600
/** A share link's, unless taken back first. */
const SHARE_S = 10 * 365 * 86_400
/** Passwords tried from one address (an IPv6 address's /64), per project and ten minutes. */
const TRIES = 10
/** Wrong ones from every address together: many addresses don't make many guesses. High enough
 * that a few addresses can't shut the password out for everyone. */
const TRIES_ALL = 1000
const TRIES_WINDOW_MS = 10 * 60_000

/** Who is guessing: an IPv4 address, or the /64 an IPv6 address is in (one machine is often handed a whole /64). */
function guesser(ip: string | null) {
  const a = ip?.trim().toLowerCase()
  if (!a) return '-'
  if (!a.includes(':') || a.includes('.')) return a.slice(a.lastIndexOf(':') + 1)
  const [head, tail] = a.split('::')
  const h = head ? head.split(':') : []
  const t = tail ? tail.split(':') : []
  const groups = tail === undefined ? h : [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t]
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`
}

/* ── tokens ──────────────────────────────────────────────────── */

/** The install's signing key; on a laptop, FORKRAIL_PROTECTION_KEY (a PEM) may stand in. */
const signingKey = cached(10 * 60_000, async (): Promise<KeyObject> => {
  const pem = (!process.env.AWS_LAMBDA_FUNCTION_NAME && process.env.FORKRAIL_PROTECTION_KEY) || (await secret(KEY_PARAM))
  return createPrivateKey(pem.replace(/\\n/g, '\n'))
})

const b64 = (data: string | Buffer) => Buffer.from(data).toString('base64url')

/** `nh`: the SHA-256 of the nonce the router gave the browser that began the sign-in; the token works only beside it. */
type Claims = { aud: string; project: string; via: 'member' | 'password' | 'share'; sub?: string; pv?: number; share?: string; nh?: string; iat: number; exp: number }

/** A JWT of `claims`, signed with the install's key. */
async function mint(claims: Claims): Promise<string> {
  const signed = `${b64(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' }))}.${b64(JSON.stringify(claims))}`
  return `${signed}.${b64(sign(null, Buffer.from(signed), await signingKey()))}`
}

const now = () => Math.floor(Date.now() / 1000)

/* ── which hosts are protected ───────────────────────────────── */

/** What a request to `host` must pass, as the routers decide it; null for a host that isn't the install's. */
export type HostAccess = {
  host: string
  project: string
  /** One of the project's production names (its own, or a custom domain that follows production). */
  production: boolean
  /** Sign-in (or the password) is needed. */
  auth: boolean
  /** Only trusted addresses may in. */
  ip: boolean
  members: boolean
  passwordVersion: number | null
  login: string | null
  ready: boolean
}

function normalize(host: string) {
  return host.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '')
}

function wildcardAbove(host: string) {
  const at = host.indexOf('.')
  const parent = host.slice(at + 1)
  return at > 0 && parent.includes('.') ? `*.${parent}` : null
}

export function settingsOf(routes: Routes, project: string): ProtectionSettings {
  return routes.projects?.[project]?.protection ?? { scope: routes.protection?.default ?? 'off' }
}

/** A DNS name: letters, digits and hyphens in dot-separated labels, nothing that could end a host in a URL. */
const HOST_NAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/

/**
 * As the router's `Gates::for_host`. The host goes into the addresses this hands
 * out (`https://<host>/…`), so anything but a plain DNS name is no host of ours:
 * `evil%2ecom/.example.com` would otherwise pass for `*.example.com`.
 */
export async function hostAccess(input: string): Promise<HostAccess | null> {
  const host = normalize(input)
  if (!HOST_NAME.test(host)) return null
  const [routes, s] = await Promise.all([routesNow(), settings()])
  const wild = wildcardAbove(host)
  const id = routes.hosts[host] ?? (wild ? routes.hosts[wild] : undefined)
  const domain = routes.domains?.[host] ?? (wild ? routes.domains?.[wild] : undefined)
  const project = (id ? routes.deployments[id]?.project : undefined) ?? domain?.project
  if (!project) return null
  const p = settingsOf(routes, project)
  const config = routes.protection
  const base = s.base_domain
  const ownName = host === `${project}.${base}`
  const production = ownName || (!!domain && domain.project === project && !domain.redirect && !domain.branch)
  const excepted = (p.exceptions ?? []).includes(host)
  const auth = !excepted && (p.scope === 'all' || (p.scope === 'standard' && !production))
  const t = p.trusted_ips
  const ip = !excepted && !!t && (t.scope === 'all' || (t.scope === 'standard' ? !production : production))
  return {
    host,
    project,
    production,
    auth,
    ip,
    members: p.members !== false,
    passwordVersion: p.password_version ?? null,
    login: config?.login ?? null,
    ready: !!config?.keys?.length && !!config?.login,
  }
}

/** Where the routers take a token back for `host`, then go to `path`. */
function authUrl(host: string, token: string, path: string) {
  return `https://${host}/_forkrail/auth?token=${token}&path=${encodeURIComponent(safePath(path))}`
}

/** A sign-in's nonce hash as the router sent it, or null. */
export function nonceHash(value: string | null | undefined) {
  return value && /^[0-9a-f]{64}$/.test(value) ? value : null
}

export function safePath(path: string | null | undefined) {
  // Tabs and line breaks vanish from a URL and `\` reads as `/`: either could make `//host`.
  return path && path.startsWith('/') && !path.startsWith('//') && !/[\x00-\x1f\x7f\\]/.test(path) ? path : '/'
}

/** A team member's way into `host` (any role: every member of the team may open them). Null when members can't sign in there. */
export async function memberEntry(access: HostAccess, login: string, path: string, nh: string): Promise<string | null> {
  if (!access.members) return null
  const iat = now()
  const token = await mint({ aud: access.host, project: access.project, via: 'member', sub: login, nh, iat, exp: iat + SIGN_IN_S })
  return authUrl(access.host, token, path)
}

/** A token for `forkrail curl`: a member's, for an hour. */
export async function curlToken(host: string, login: string): Promise<string> {
  const access = await hostAccess(host)
  if (!access) throw new Error(`${normalize(host)} isn't a host of this install`)
  const iat = now()
  return mint({ aud: access.host, project: access.project, via: 'member', sub: login, iat, exp: iat + 3600 })
}

/** A token for the dashboard's own preview of `host` (server/page-preview.ts): five minutes, not tied to a browser. */
export async function previewToken(access: HostAccess): Promise<string> {
  const iat = now()
  return mint({ aud: access.host, project: access.project, via: 'member', sub: 'forkrail-preview', iat, exp: iat + 300 })
}

/* ── the password ────────────────────────────────────────────── */

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keylen: number, options: { N: number; r: number; p: number }) => Promise<Buffer>
const SCRYPT = { N: 16_384, r: 8, p: 1 }

async function hashPassword(password: string) {
  const salt = randomBytes(16)
  const hash = await scryptAsync(password, salt, 32, SCRYPT)
  return `scrypt$${SCRYPT.N}$${salt.toString('base64url')}$${hash.toString('base64url')}`
}

async function passwordMatches(password: string, stored: string) {
  const [kind, n, salt, hash] = stored.split('$')
  if (kind !== 'scrypt' || !salt || !hash) return false
  const got = await scryptAsync(password, Buffer.from(salt, 'base64url'), 32, { ...SCRYPT, N: Number(n) })
  const want = Buffer.from(hash, 'base64url')
  return got.length === want.length && timingSafeEqual(got, want)
}

export type PasswordResult = { ok: true; url: string } | { ok: false; error: 'wrong' | 'tries' | 'none' }

/** The password's way into `host`, if `password` is it. Ten wrong ones from an address in ten minutes wait for the next ten. */
export async function passwordEntry(access: HostAccess, password: string, ip: string | null, path: string, nh: string): Promise<PasswordResult> {
  if (access.passwordVersion === null) return { ok: false, error: 'none' }
  const window = Math.floor(Date.now() / TRIES_WINDOW_MS)
  const expires = ttl((window + 2) * TRIES_WINDOW_MS)
  // An address's try is counted before the password is checked: guesses sent all at once each
  // take one. One over its own limit counts for nothing else.
  const mine = await add(keys.protectionTries(access.project, `tries#${guesser(ip)}#${window}`), 'n', 1, expires)
  if (mine > TRIES) return { ok: false, error: 'tries' }
  const allKey = keys.protectionTries(access.project, `tries-all#${window}`)
  if (((await get(allKey))?.n ?? 0) >= TRIES_ALL) return { ok: false, error: 'tries' }
  const stored = await get(keys.protection(access.project, 'password'))
  // The table's password is for the version the routers check, or it's on its way (a change in flight).
  if (!stored || stored.version !== access.passwordVersion || !(await passwordMatches(password.slice(0, 256), stored.hash))) {
    await add(allKey, 'n', 1, expires)
    return { ok: false, error: 'wrong' }
  }
  const iat = now()
  const token = await mint({ aud: access.host, project: access.project, via: 'password', pv: access.passwordVersion, nh, iat, exp: iat + SIGN_IN_S })
  return { ok: true, url: authUrl(access.host, token, path) }
}

/* ── the settings page ───────────────────────────────────────── */

export type BypassRow = { hash: string; name: string; env: boolean; createdAt: number; createdBy: string }
export type ShareRow = { id: string; host: string; deployment?: string; createdAt: number; createdBy: string }
export type ProtectionPage = ProtectionView & { password: boolean; bypassRows: BypassRow[]; shares: ShareRow[] }

type Result<T> = ControlResult<T>

async function ask<T>(op: ProtectionOp, actor: string, role?: string): Promise<T> {
  const r: Result<T> = await control<T>({ action: 'protection', ...op }, actor, 'dashboard', role)
  if (!r.ok) throw new Error(r.error)
  return r.result
}

/** A project's protection and what this server keeps of it. */
export async function page(project: string, actor: string, role?: string): Promise<ProtectionPage> {
  const [view, items] = await Promise.all([ask<ProtectionView>({ op: 'get', project }, actor, role), partition(`protection#${project}`, '')])
  const live = new Set(view.protection.bypass ?? [])
  const bypassRows: BypassRow[] = items
    .filter((i) => i.sk.startsWith('bypass#') && live.has(i.sk.slice(7)))
    .map((i) => ({ hash: i.sk.slice(7), name: i.name, env: !!i.env, createdAt: i.createdAt, createdBy: i.createdBy }))
  // Secrets set some other way (`forkrail protection bypass add`) have no name here.
  for (const hash of live) if (!bypassRows.some((r) => r.hash === hash)) bypassRows.push({ hash, name: '', env: false, createdAt: 0, createdBy: '' })
  const shares: ShareRow[] = items
    .filter((i) => i.sk.startsWith('share#'))
    .map((i) => ({ id: i.sk.slice(6), host: i.host, deployment: i.deployment, createdAt: i.createdAt, createdBy: i.createdBy }))
    .sort((a, b) => b.createdAt - a.createdAt)
  const password = items.some((i) => i.sk === 'password' && i.version === view.protection.password_version)
  return { ...view, password, bypassRows, shares }
}

export type Patch = Omit<Extract<ProtectionOp, { op: 'update' }>, 'op' | 'project' | 'password'>

export async function update(project: string, patch: Patch, actor: string, role?: string) {
  return ask<ProtectionView>({ op: 'update', project, ...patch }, actor, role)
}

/** Set the password (null removes it): a new version first, so access by the old one ends, then its hash for that version. */
export async function setPassword(project: string, password: string | null, actor: string, role?: string) {
  if (password !== null && (password.length < 8 || password.length > 256)) throw new Error('A password is 8 to 256 characters.')
  const view = await ask<ProtectionView>({ op: 'update', project, password: password !== null }, actor, role)
  const key = keys.protection(project, 'password')
  if (password === null) await write(remove(key))
  else await write(put({ ...key, hash: await hashPassword(password), version: view.protection.password_version, setAt: Date.now(), setBy: actor }))
  return view
}

/** A new bypass secret, shown once. With `env`, it becomes FORKRAIL_AUTOMATION_BYPASS_SECRET from the next deploy (and no other keeps that role). */
export async function addBypass(project: string, name: string, env: boolean, actor: string, role?: string): Promise<{ secret: string; view: ProtectionView }> {
  const secret = randomBytes(24).toString('base64url')
  const hash = createHash('sha256').update(secret).digest('hex')
  const view = await ask<ProtectionView>({ op: 'bypass_add', project, hash, ...(env ? { secret } : {}) }, actor, role)
  if (env) {
    for (const i of await partition(`protection#${project}`, 'bypass#')) if (i.env) await write(put({ ...(i as any), env: false }))
  }
  await write(put({ ...keys.protection(project, `bypass#${hash}`), name: name.trim().slice(0, 100) || 'Automation', env, createdAt: Date.now(), createdBy: actor }))
  return { secret, view }
}

export async function removeBypass(project: string, hash: string, actor: string, role?: string) {
  const key = keys.protection(project, `bypass#${hash}`)
  const env = !!(await get(key))?.env
  const view = await ask<ProtectionView>({ op: 'bypass_remove', project, hash, env }, actor, role)
  await write(remove(key))
  return view
}

/** A link that opens `host` for anyone holding it, until it's taken back. */
export async function share(host: string, deployment: string | undefined, actor: string, role: string): Promise<{ id: string; url: string }> {
  const access = await hostAccess(host)
  if (!access) throw new Error(`${host} isn't a host of this install`)
  // A link opens its host to anyone for years: a developer shares previews, as on Vercel; a
  // production name is a member's to open to outsiders, as who may open it is theirs to change.
  if (role !== 'owner' && role !== 'member' && access.production) throw new Error(`${host} serves production: sharing it is a member's`)
  const id = randomBytes(9).toString('base64url')
  const iat = now()
  await write(put({ ...keys.protection(access.project, `share#${id}`), host: access.host, deployment, iat, createdAt: Date.now(), createdBy: actor }))
  return { id, url: await shareUrl(access.project, access.host, id, iat) }
}

async function shareUrl(project: string, host: string, id: string, iat: number) {
  const token = await mint({ aud: host, project, via: 'share', share: id, iat, exp: iat + SHARE_S })
  return `https://${host}/?_forkrail_share=${token}`
}

/** A share link again, from its details. */
export async function shareLink(project: string, id: string): Promise<string> {
  const item = await get(keys.protection(project, `share#${id}`))
  if (!item) throw new Error('That link was taken back.')
  return shareUrl(project, item.host, id, item.iat)
}

export async function revokeShare(project: string, id: string, actor: string, role?: string) {
  await ask<ProtectionView>({ op: 'share_revoke', project, id }, actor, role)
  await write(remove(keys.protection(project, `share#${id}`)))
}

export { ask as protectionOp }
