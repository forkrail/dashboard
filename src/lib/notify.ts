/*
 * Deploy hooks, notifications, the team's email and its webhooks, as the pages
 * and the server check them. The control function checks deploy hooks again
 * (crates/cli/src/deploy_hooks.rs); the sender function (`forkrail-notify`,
 * deploy/notify) reads what the dashboard stores here. Nothing here reaches
 * AWS: the pages use it too.
 */

import type { DeployHooksOp } from '../server/control'
import { validBranch } from './domains'

/* ── deploy hooks ────────────────────────────────────────────── */

export const DEPLOY_HOOK_OPS = ['list', 'create', 'remove'] as const
/** The op that only looks: anyone's. The rest are a member's (server/roles.ts). */
export const DEPLOY_HOOK_LOOKS: readonly string[] = ['list']
/** A project's hooks at most, and the triggers it takes in one clock hour, across them (as the control function and the endpoint count). */
export const MAX_DEPLOY_HOOKS = 5
export const DEPLOY_HOOK_HOURLY = 60
export const DEPLOY_HOOK_ID = /^[0-9a-f]{12}$/

const PROJECT = /^[a-z0-9-]{1,40}$/

/** One op on a project's deploy hooks, checked: refuses anything the control function wouldn't take. */
export function checkDeployHooksOp(d: unknown): DeployHooksOp {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
  const op = DEPLOY_HOOK_OPS.find((x) => x === o.op)
  if (!op) throw new Error(`op: one of ${DEPLOY_HOOK_OPS.join(', ')}`)
  if (typeof o.project !== 'string' || !PROJECT.test(o.project)) throw new Error('Not a valid project name')
  const project = o.project
  if (op === 'list') return { op, project }
  if (op === 'remove') {
    if (typeof o.id !== 'string' || !DEPLOY_HOOK_ID.test(o.id)) throw new Error('Not a deploy hook')
    return { op, project, id: o.id }
  }
  const name = typeof o.name === 'string' ? o.name.trim() : ''
  if (!name || name.length > 100) throw new Error('A name of 1 to 100 characters')
  // None given (the CLI without --branch): the control function takes the production branch.
  if (o.branch == null || o.branch === '') return { op, project, name }
  const branch = typeof o.branch === 'string' ? o.branch.trim() : ''
  if (!validBranch(branch)) throw new Error('Not a valid branch name')
  return { op, project, name, branch }
}

/** A hook's address: the dashboard's own origin, then the project and the secret. */
export const deployHookUrl = (origin: string, project: string, secret: string) => `${origin}/api/deploy-hooks/${project}/${secret}`

/* ── notifications ───────────────────────────────────────────── */

export type NotifyType = 'deployment_failed' | 'certificate_failed' | 'attack_detected' | 'budget_reached' | 'project_paused' | 'spend_fast' | 'spend_blind' | 'budget_raised'
export type Channel = 'web' | 'email'
export const CHANNELS: Channel[] = ['web', 'email']

/** The kinds, in the order the page lists them. `owners`: only owners get it, so only they see its switches. */
export const NOTIFY_KINDS: { type: NotifyType; label: string; what: string; owners: boolean }[] = [
  { type: 'deployment_failed', label: 'Deployment failures', what: "A deployment you made failed to build or publish. Owners also get those of people who aren't members.", owners: false },
  { type: 'certificate_failed', label: 'Certificate renewal failed', what: "A custom domain's certificate couldn't be renewed and will run out.", owners: true },
  { type: 'attack_detected', label: 'Attack detected', what: "The routers' own limits started refusing an address that floods them.", owners: true },
  { type: 'budget_reached', label: 'Budget thresholds', what: "The team budget or a project's own reached 50%, 75% or 100%.", owners: true },
  { type: 'project_paused', label: 'Projects paused', what: 'A budget was reached and its projects were paused: nothing of them runs or is served until resumed.', owners: true },
  { type: 'spend_fast', label: 'Fast spending', what: 'A project spent more than a tenth of its monthly budget in an hour. Nothing is paused for it.', owners: true },
  { type: 'spend_blind', label: "Spend can't be read", what: "A router can't read the month's spend and counts its own twice over meanwhile, so a project may pause early.", owners: true },
  { type: 'budget_raised', label: 'Default budget raised', what: "The default monthly budget took its step up for the next month (it grows while nobody sets one).", owners: true },
]
export const isNotifyType = (v: unknown): v is NotifyType => NOTIFY_KINDS.some((k) => k.type === v)

/** One notification as the bell shows it. `id` is its item's sort key. */
export type Notification = {
  id: string
  type: NotifyType | string
  title: string
  body: string
  link: string | null
  project: string | null
  at: number
  readAt: number | null
  archivedAt: number | null
}

/** What the bell shows: the newest not archived, the newest archived, and how many of them aren't read. `account`: false without a signed-in account. */
export type NotificationFeed = { account: boolean; unread: number; inbox: Notification[]; archived: Notification[] }

/** The bell lists this many, of the newest it reads. */
export const BELL_SHOWS = 30
export const BELL_READS = 50

/** A notification's sort key: `<ISO time with ms>#<8 hex>`. */
export const NOTIFICATION_ID = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z#[0-9a-f]{8}$/

/** A person's notification settings, as the page shows them. `off` lists the channels turned off; a kind not in it has both on. */
export type NotifyPrefs = {
  account: boolean
  owner: boolean
  email: string | null
  emailVerifiedAt: number | null
  pending: { email: string; expires: number } | null
  off: Partial<Record<NotifyType, Channel[]>>
  /** Whether the install sends email at all (Settings → Email). */
  teamEmail: boolean
}

export function channelOn(prefs: Pick<NotifyPrefs, 'off'>, type: NotifyType, channel: Channel) {
  return !(prefs.off[type] ?? []).includes(channel)
}

/** A verification link lasts this long. */
export const VERIFY_HOURS = 24

const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/

/** An email address someone typed, trimmed, or null if it can't be one. */
export function cleanEmail(text: unknown): string | null {
  const email = typeof text === 'string' ? text.trim() : ''
  return email.length <= 254 && EMAIL.test(email) ? email : null
}

/** The domain an address is at. */
export const emailDomain = (email: string) => email.slice(email.lastIndexOf('@') + 1).toLowerCase()

/** Where a notification's link may go: a page of the dashboard, or an https address. */
export function safeLink(link: unknown): string | null {
  if (typeof link !== 'string' || !link) return null
  if (link.startsWith('/') && !link.startsWith('//') && !link.startsWith('/\\')) return link
  try {
    return new URL(link).protocol === 'https:' ? link : null
  } catch {
    return null
  }
}

/* ── the team's email ────────────────────────────────────────── */

export type EmailMode = 'off' | 'ses' | 'smtp'
export type SmtpSecurity = 'starttls' | 'tls'

/** How the install sends email, as the page shows it: the SMTP password never leaves the server, only whether one is saved. */
export type EmailConfig = {
  mode: EmailMode
  fromEmail: string
  fromName: string
  sesRegion: string
  smtpHost: string
  smtpPort: number
  smtpSecurity: SmtpSecurity
  smtpUser: string
  passwordSaved: boolean
  updatedAt: number | null
  updatedBy: string | null
}

/** What the page sends: a password only when it's replaced (empty keeps the saved one). */
export type EmailInput = {
  mode: EmailMode
  fromEmail?: string
  fromName?: string
  sesRegion?: string
  smtpHost?: string
  smtpPort?: number
  smtpSecurity?: SmtpSecurity
  smtpUser?: string
  smtpPassword?: string
}

export const SES_REGIONS = ['us-east-1', 'us-east-2', 'us-west-1', 'us-west-2', 'ca-central-1', 'eu-west-1', 'eu-west-2', 'eu-west-3', 'eu-central-1', 'eu-north-1', 'eu-south-1', 'ap-south-1', 'ap-southeast-1', 'ap-southeast-2', 'ap-northeast-1', 'ap-northeast-2', 'sa-east-1']

const HOST = /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/

/** The email settings someone sent, checked. A field that doesn't apply to the mode is dropped. */
export function checkEmailInput(d: unknown): EmailInput {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
  const mode = (['off', 'ses', 'smtp'] as const).find((m) => m === o.mode)
  if (!mode) throw new Error('Choose Off, Amazon SES or SMTP')
  if (mode === 'off') return { mode }
  const fromEmail = cleanEmail(o.fromEmail)
  if (!fromEmail) throw new Error('A From address, such as notifications@example.com')
  const fromName = typeof o.fromName === 'string' ? o.fromName.replace(/[\r\n"<>]/g, '').trim().slice(0, 100) : ''
  if (mode === 'ses') {
    const sesRegion = typeof o.sesRegion === 'string' && SES_REGIONS.includes(o.sesRegion) ? o.sesRegion : null
    if (!sesRegion) throw new Error('A region SES sends from')
    return { mode, fromEmail, fromName, sesRegion }
  }
  const smtpHost = typeof o.smtpHost === 'string' ? o.smtpHost.trim().toLowerCase() : ''
  if (!HOST.test(smtpHost)) throw new Error('An SMTP host, such as smtp.example.com')
  const smtpPort = o.smtpPort
  if (typeof smtpPort !== 'number' || !Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65_535) throw new Error('A port from 1 to 65535')
  if (smtpPort === 25) throw new Error('Port 25 is blocked on AWS Lambda: use 587 (STARTTLS) or 465 (TLS)')
  const smtpSecurity = (['starttls', 'tls'] as const).find((s) => s === o.smtpSecurity)
  if (!smtpSecurity) throw new Error('STARTTLS or TLS')
  const smtpUser = typeof o.smtpUser === 'string' ? o.smtpUser.trim().slice(0, 256) : ''
  const smtpPassword = typeof o.smtpPassword === 'string' && o.smtpPassword ? o.smtpPassword : undefined
  if (smtpPassword && smtpPassword.length > 1024) throw new Error('A password of at most 1,024 characters')
  return { mode, fromEmail, fromName, smtpHost, smtpPort, smtpSecurity, smtpUser, ...(smtpPassword ? { smtpPassword } : {}) }
}

/** What the sender says of SES for the From address's domain (`ses_status`). */
export type SesStatus = {
  region: string
  identity: { verified: boolean; dkimStatus: string; tokens: string[] } | null
  account: { production: boolean; max24h: number; sent24h: number; maxPerSecond: number }
}

/** What a test answers: sent, or why not, in the sender's words. */
export type Sent = { ok: true; messageId?: string } | { ok: false; error: string }

/* ── webhooks ────────────────────────────────────────────────── */

export type WebhookGroup = 'Deployments' | 'Spend' | 'Install'
export const WEBHOOK_GROUPS: { group: WebhookGroup; label: string }[] = [
  { group: 'Deployments', label: 'Deployments' },
  { group: 'Spend', label: "Spend (a project's budget, or the team budget: that reaches every webhook that asks)" },
  { group: 'Install', label: 'The install (no project: sent to every webhook that asks)' },
]
/** Kept in step with what the sender knows (deploy/notify/lib.mjs `EVENTS`). */
export const WEBHOOK_EVENTS: { value: string; label: string; group: WebhookGroup; project: boolean }[] = [
  { value: 'deployment.created', label: 'Deployment created', group: 'Deployments', project: true },
  { value: 'deployment.succeeded', label: 'Deployment succeeded', group: 'Deployments', project: true },
  { value: 'deployment.error', label: 'Deployment failed', group: 'Deployments', project: true },
  { value: 'deployment.canceled', label: 'Deployment canceled', group: 'Deployments', project: true },
  { value: 'deployment.promoted', label: 'Deployment promoted', group: 'Deployments', project: true },
  { value: 'deployment.rollback', label: 'Deployment rolled back', group: 'Deployments', project: true },
  { value: 'attack.detected', label: 'Attack detected', group: 'Install', project: false },
  { value: 'domain.certificate.renew.failed', label: 'Certificate renewal failed', group: 'Install', project: false },
  { value: 'budget.reached', label: 'Budget threshold reached (50%, 75%, 100% and on)', group: 'Spend', project: true },
  { value: 'spend.paused', label: 'Projects paused at a budget', group: 'Spend', project: true },
  { value: 'spend.fast', label: 'Fast spending', group: 'Spend', project: true },
  { value: 'budget.raised', label: 'Default budget raised', group: 'Spend', project: false },
]
export const eventLabel = (value: string) => WEBHOOK_EVENTS.find((e) => e.value === value)?.label ?? value

export const MAX_WEBHOOKS = 20
export const WEBHOOK_ID = /^[0-9a-f]{12}$/

/** A webhook as the page shows it: never its secret. */
export type Webhook = {
  id: string
  url: string
  events: string[]
  projects: 'all' | string[]
  createdAt: number
  createdBy: string
  last: { at: number; type: string; status: number | null; ok: boolean; ms: number; error: string | null } | null
}

/** One delivery's try, as the sender wrote it. `id` is its item's sort key. */
export type WebhookDelivery = { id: string; eventId: string; type: string; status: number | null; ok: boolean; ms: number; error: string | null; attempt: number; at: number }

/** What Send test event answers. */
export type WebhookTest = { ok: boolean; status: number | null; ms: number; error?: string }

export type WebhookInput = { url: string; events: string[]; projects: 'all' | string[] }

/** A webhook's settings someone sent, checked (the address too: `webhookUrlProblem`). */
export function checkWebhookInput(d: unknown): WebhookInput {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
  const url = typeof o.url === 'string' ? o.url.trim() : ''
  const problem = webhookUrlProblem(url)
  if (problem) throw new Error(problem)
  const list = Array.isArray(o.events) ? o.events : []
  const events = WEBHOOK_EVENTS.map((e) => e.value).filter((v) => list.includes(v))
  if (!events.length || events.length !== new Set(list).size) throw new Error('Choose at least one event')
  let projects: 'all' | string[]
  if (o.projects === 'all') projects = 'all'
  else {
    const chosen = Array.isArray(o.projects) ? [...new Set(o.projects)] : []
    if (!chosen.length || chosen.length > 200 || !chosen.every((p) => typeof p === 'string' && PROJECT.test(p))) throw new Error('Choose all projects, or at least one')
    projects = (chosen as string[]).sort()
  }
  return { url, events, projects }
}

/** Why `text` can't be a webhook's address, or null if it can: https, to a public host. */
export function webhookUrlProblem(text: string): string | null {
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return 'A full address, starting with https://'
  }
  if (url.protocol !== 'https:') return 'The address must start with https://'
  if (text.length > 2048) return 'An address of at most 2,048 characters'
  if (url.username || url.password) return 'The address may not carry a username or password'
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  if (!host) return 'The address needs a host'
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.home.arpa')) return `${host} is a private name: use an address the internet can reach`
  if (host.startsWith('[')) return privateV6(host.slice(1, -1)) ? `${host} is a private or reserved address` : null
  const v4 = ipv4(host)
  if (v4) return privateV4(v4) ? `${host} is a private or reserved address` : null
  if (!host.includes('.')) return `${host} isn't a public host name`
  return null
}

/** A dotted IPv4 address (the URL parser has already turned other spellings into this one), or null. */
function ipv4(host: string): number[] | null {
  const parts = host.split('.')
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p))) return null
  const n = parts.map(Number)
  return n.every((x) => x <= 255) ? n : null
}

/** In a private, shared, loopback, link-local, documentation, benchmarking, multicast or reserved range. */
function privateV4([a, b, c]: number[]) {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  )
}

/** An IPv6 address's eight groups, `::` filled in and an IPv4 tail turned into two groups; null if it isn't one. */
function groups(text: string): number[] | null {
  let s = text.toLowerCase().split('%')[0]
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(s)
  if (tail) {
    const v4 = ipv4(tail[1])
    if (!v4) return null
    s = s.slice(0, -tail[1].length) + `${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`
  }
  const halves = s.split('::')
  if (halves.length > 2) return null
  const parse = (h: string) => (h ? h.split(':').map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN)) : [])
  const head = parse(halves[0])
  const rest = halves.length === 2 ? parse(halves[1]) : []
  const missing = 8 - head.length - rest.length
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null
  const all = [...head, ...Array(halves.length === 2 ? missing : 0).fill(0), ...rest]
  return all.every((g) => Number.isFinite(g)) ? all : null
}

function privateV6(text: string) {
  const g = groups(text)
  if (!g) return true
  const zeroTo = (n: number) => g.slice(0, n).every((x) => x === 0)
  if (zeroTo(8)) return true // ::
  if (zeroTo(7) && g[7] === 1) return true // ::1
  if (zeroTo(5) && g[5] === 0xffff) return privateV4([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255]) // ::ffff:a.b.c.d
  if (zeroTo(6)) return true // ::a.b.c.d, deprecated
  if (g[0] === 0x64 && g[1] === 0xff9b) return privateV4([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255]) // NAT64
  if ((g[0] & 0xfe00) === 0xfc00) return true // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true // fe80::/10 link-local
  if ((g[0] & 0xff00) === 0xff00) return true // multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true // documentation
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true // 100::/64 discard
  return false
}

/** The verification snippet the create dialog shows. */
export const VERIFY_SNIPPET = `import crypto from 'node:crypto'

// rawBody: the request's body exactly as it arrived (a Buffer or string)
function verify(rawBody, signature, secret) {
  const expected = crypto.createHmac('sha1', secret).update(rawBody).digest('hex')
  const a = Buffer.from(expected)
  const b = Buffer.from(signature ?? '')
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

// verify(rawBody, request.headers['x-forkrail-signature'], process.env.FORKRAIL_WEBHOOK_SECRET)`
