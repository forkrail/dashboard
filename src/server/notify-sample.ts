/*
 * Notifications, the team's email, webhooks and deploy hooks with
 * FORKRAIL_DATA=sample: the same functions as `notifications.ts`, kept in this
 * server's memory (seeded from `lib/data/fixtures.ts`), so the pages can be
 * tried. Nothing is sent and nothing reaches AWS; a restart starts over.
 */

import { randomBytes } from 'node:crypto'

import * as fx from '../lib/data/fixtures.ts'
import type { DeployHook, DeployHooks } from '../lib/data/types.ts'
import {
  BELL_SHOWS,
  type Channel,
  type EmailConfig,
  type EmailInput,
  MAX_DEPLOY_HOOKS,
  MAX_WEBHOOKS,
  type Notification,
  type NotificationFeed,
  type NotifyPrefs,
  type NotifyType,
  NOTIFY_KINDS,
  type SesStatus,
  type Sent,
  VERIFY_HOURS,
  type Webhook,
  type WebhookDelivery,
  type WebhookInput,
  type WebhookTest,
  emailDomain,
} from '../lib/notify.ts'
import { need } from './auth.ts'
import type { ControlResult, DeployHooksOp } from './control.ts'
import type { Verified } from './notifications.ts'

type State = {
  notifications: Notification[]
  prefs: { email: string | null; verifiedAt: number | null; pending: { email: string; expires: number } | null; off: NotifyPrefs['off'] }
  email: EmailConfig
  sesTokens: Map<string, string[]>
  webhooks: Webhook[]
  deliveries: Map<string, WebhookDelivery[]>
  hooks: Map<string, DeployHook[]>
}

let state: State | null = null

function s(): State {
  if (state) return state
  const now = Date.now()
  state = {
    notifications: fx.notifications(now),
    prefs: { email: 'maya@acme.dev', verifiedAt: now - 4 * 86_400_000, pending: null, off: { attack_detected: ['email'] } },
    email: fx.emailConfig(now),
    sesTokens: new Map(),
    webhooks: fx.webhooks(now),
    deliveries: new Map(fx.webhooks(now).map((w) => [w.id, fx.webhookDeliveries(w.id, now)])),
    hooks: new Map(),
  }
  return state
}

/* ── the bell ────────────────────────────────────────────────── */

export async function feed(): Promise<NotificationFeed> {
  const inbox = s().notifications.filter((n) => n.archivedAt === null)
  return { account: true, unread: inbox.filter((n) => n.readAt === null).length, inbox: inbox.slice(0, BELL_SHOWS), archived: s().notifications.filter((n) => n.archivedAt !== null).slice(0, BELL_SHOWS) }
}

export async function markRead(list: string[]): Promise<void> {
  const now = Date.now()
  for (const n of s().notifications) if (list.includes(n.id) && n.readAt === null) n.readAt = now
}

export async function archive(id: string, archived: boolean): Promise<void> {
  const n = s().notifications.find((x) => x.id === id)
  if (!n) throw new Error('That notification is gone')
  n.archivedAt = archived ? Date.now() : null
  n.readAt ??= Date.now()
}

/* ── a person's settings ─────────────────────────────────────── */

export async function prefs(): Promise<NotifyPrefs> {
  const viewer = await need('viewer')
  const p = s().prefs
  return {
    account: true,
    owner: viewer.role === 'owner',
    email: p.email,
    emailVerifiedAt: p.verifiedAt,
    pending: p.pending && p.pending.expires > Date.now() ? p.pending : null,
    off: p.off,
    teamEmail: s().email.mode !== 'off',
  }
}

export async function setChannel(type: NotifyType, channel: Channel, on: boolean): Promise<NotifyPrefs> {
  const viewer = await need('viewer')
  if (NOTIFY_KINDS.find((k) => k.type === type)?.owners && viewer.role !== 'owner') throw new Error('Only owners get these notifications.')
  const off = s().prefs.off
  const list = new Set(off[type] ?? [])
  if (on) list.delete(channel)
  else list.add(channel)
  if (list.size) off[type] = [...list].sort()
  else delete off[type]
  return prefs()
}

export async function sendVerification(email: string, _origin: string): Promise<{ email: string; expires: number }> {
  if (s().email.mode === 'off') throw new Error('This install sends no email yet: an owner sets it up in Settings → Email.')
  const expires = Date.now() + VERIFY_HOURS * 3_600_000
  s().prefs.pending = { email, expires }
  return { email, expires }
}

/** Any token opens the sample's pending address: nothing was sent to carry a real one. */
export async function verify(_token: string): Promise<Verified> {
  const p = s().prefs
  if (!p.pending) return { ok: false, reason: 'none' }
  if (p.pending.expires <= Date.now()) return { ok: false, reason: 'expired' }
  const email = p.pending.email
  Object.assign(p, { email, verifiedAt: Date.now(), pending: null })
  return { ok: true, email }
}

/* ── the team's email ────────────────────────────────────────── */

export async function emailConfig(): Promise<EmailConfig> {
  return { ...s().email }
}

export async function saveEmail(input: EmailInput): Promise<EmailConfig> {
  const viewer = await need('owner')
  const e = s().email
  if (input.mode === 'smtp' && !input.smtpUser) throw new Error("The SMTP server's username")
  if (input.mode === 'smtp' && !input.smtpPassword && !e.passwordSaved) throw new Error("The SMTP server's password")
  Object.assign(e, { mode: input.mode, updatedAt: Date.now(), updatedBy: viewer.login })
  if (input.mode !== 'off') Object.assign(e, { fromEmail: input.fromEmail, fromName: input.fromName ?? '' })
  if (input.mode === 'ses') e.sesRegion = input.sesRegion!
  if (input.mode === 'smtp') Object.assign(e, { smtpHost: input.smtpHost, smtpPort: input.smtpPort, smtpSecurity: input.smtpSecurity, smtpUser: input.smtpUser, passwordSaved: e.passwordSaved || !!input.smtpPassword })
  return { ...e }
}

export async function sesStatus(domain: string): Promise<SesStatus> {
  const status = fx.sesStatus(domain)
  const made = s().sesTokens.get(domain)
  return made && !status.identity ? { ...status, identity: { verified: false, dkimStatus: 'PENDING', tokens: made } } : status
}

export async function sesSetup(domain: string): Promise<string[]> {
  const tokens = Array.from({ length: 3 }, () => randomBytes(16).toString('hex'))
  s().sesTokens.set(domain, tokens)
  return tokens
}

export async function testEmail(to: string | null): Promise<Sent & { to: string }> {
  const address = to ?? s().prefs.email
  if (!address) throw new Error('Type an address to send it to, or verify your own in My notifications.')
  // As SES in its sandbox answers for an address it hasn't verified.
  if (s().email.mode === 'ses' && emailDomain(address) !== 'acme.dev') return { ok: false, error: `Email address is not verified. The following identities failed the check in region US-EAST-1: ${address}`, to: address }
  return { ok: true, messageId: `0100019a-sample-${randomBytes(4).toString('hex')}`, to: address }
}

/* ── webhooks ────────────────────────────────────────────────── */

export async function webhooks(): Promise<Webhook[]> {
  return s().webhooks.map((w) => ({ ...w }))
}

export async function createWebhook(input: WebhookInput): Promise<{ webhook: Webhook; secret: string }> {
  const viewer = await need('owner')
  if (s().webhooks.length >= MAX_WEBHOOKS) throw new Error(`A team has ${MAX_WEBHOOKS} webhooks at most: delete one first.`)
  const webhook: Webhook = { id: randomBytes(6).toString('hex'), ...input, createdAt: Date.now(), createdBy: viewer.login, last: null }
  s().webhooks.push(webhook)
  return { webhook, secret: randomBytes(32).toString('hex') }
}

export async function updateWebhook(id: string, input: WebhookInput): Promise<Webhook> {
  const w = s().webhooks.find((x) => x.id === id)
  if (!w) throw new Error('That webhook was deleted')
  Object.assign(w, input)
  return { ...w }
}

export async function deleteWebhook(id: string): Promise<void> {
  s().webhooks = s().webhooks.filter((w) => w.id !== id)
  s().deliveries.delete(id)
}

export async function deliveries(id: string): Promise<WebhookDelivery[]> {
  return s().deliveries.get(id) ?? []
}

/** A made-up answer, written down as the sender writes a delivery. */
export async function testWebhook(id: string): Promise<WebhookTest> {
  const w = s().webhooks.find((x) => x.id === id)
  if (!w) throw new Error('That webhook was deleted')
  const at = Date.now()
  const ms = 90 + Math.round(Math.random() * 120)
  const answer: WebhookTest = { ok: true, status: 200, ms }
  w.last = { at, type: 'test', status: 200, ok: true, ms, error: null }
  s().deliveries.set(id, [{ id: `${new Date(at).toISOString()}#${randomBytes(4).toString('hex')}`, eventId: `evt_${randomBytes(8).toString('hex')}`, type: 'test', status: 200, ok: true, ms, error: null, attempt: 1, at }, ...(s().deliveries.get(id) ?? [])].slice(0, 20))
  return answer
}

/* ── deploy hooks ────────────────────────────────────────────── */

function hooksOf(project: string): DeployHook[] {
  let list = s().hooks.get(project)
  if (!list) {
    list = fx.deployHooksOf(project, Date.now())
    s().hooks.set(project, list)
  }
  return list
}

export async function deployHooks(project: string): Promise<DeployHooks | null> {
  const p = fx.getProject(project, Date.now())
  if (!p) return null
  return { connected: !!p.git, productionBranch: p.git?.branch ?? null, hooks: hooksOf(project).map((h) => ({ ...h })) }
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

/** The control function's answers, made here: a new hook's secret is 40 letters and digits. */
export async function deployHookChange(op: DeployHooksOp, actor: string): Promise<ControlResult> {
  const p = fx.getProject(op.project, Date.now())
  if (!p) return { ok: false, error: `no project ${op.project}` }
  const list = hooksOf(op.project)
  const view = (h: DeployHook) => ({ id: h.id, name: h.name, branch: h.branch, created: new Date(h.createdAt).toISOString(), created_by: h.createdBy })
  if (op.op === 'list') return { ok: true, result: { project: op.project, connected: !!p.git, production_branch: p.git?.branch ?? null, hooks: list.map(view) } }
  if (op.op === 'remove') {
    s().hooks.set(op.project, list.filter((h) => h.id !== op.id))
    return { ok: true, result: { project: op.project, id: op.id, removed: true } }
  }
  if (!p.git) return { ok: false, error: `${op.project} isn't connected to a repository: connect one first` }
  if (list.length >= MAX_DEPLOY_HOOKS) return { ok: false, error: `a project has ${MAX_DEPLOY_HOOKS} deploy hooks at most` }
  const hook: DeployHook = { id: randomBytes(6).toString('hex'), name: op.name, branch: op.branch ?? p.git.branch, createdAt: Date.now(), createdBy: actor }
  list.push(hook)
  const bytes = randomBytes(40)
  const secret = Array.from(bytes, (b) => LETTERS[b % LETTERS.length]).join('')
  return { ok: true, result: { hook: view(hook), secret, url: null } }
}
