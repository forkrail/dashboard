/*
 * Notifications, the team's email and its webhooks, in the dashboard's table
 * (`web-table.ts` lists the items). The sender function, `forkrail-notify`
 * (deploy/notify in forkrail/forkrail), writes the notifications and the
 * webhooks' deliveries and does every sending; this server reads them, keeps
 * each person's settings, and asks the sender for tests (`notifier.ts`).
 *
 * Two things are secret: the SMTP password and each webhook's signing secret.
 * Both are encrypted here with KMS (`alias/forkrail-notify`, with an encryption
 * context naming what each is) and stored as ciphertext; this server's role may
 * encrypt with that key and never decrypt, so neither ever comes back to a page.
 * A webhook's secret is shown once, when it's made.
 *
 * Without a signed-in account (a laptop with no sign-in) there's nobody to
 * notify: the bell and the settings say so.
 */

import { randomBytes, timingSafeEqual } from 'node:crypto'

import { EncryptCommand, KMSClient } from '@aws-sdk/client-kms'

import {
  BELL_READS,
  BELL_SHOWS,
  type Channel,
  type EmailConfig,
  type EmailInput,
  MAX_WEBHOOKS,
  NOTIFICATION_ID,
  type Notification,
  type NotificationFeed,
  type NotifyPrefs,
  type NotifyType,
  NOTIFY_KINDS,
  type SesStatus,
  type Sent,
  VERIFY_HOURS,
  WEBHOOK_ID,
  type Webhook,
  type WebhookDelivery,
  type WebhookInput,
  type WebhookTest,
  cleanEmail,
  safeLink,
} from '../lib/notify.ts'
import { audited, digest } from './accounts.ts'
import { actor, need, type Viewer } from './auth.ts'
import { HOME_REGION, client } from './aws.ts'
import { askNotifier } from './notifier.ts'
import { add, get, keys, newest, partition, put, remove, ttl, update, write, writeMany, type Item } from './web-table.ts'

/** The key the secrets are encrypted with; only the sender may decrypt with it. */
const NOTIFY_KEY = 'alias/forkrail-notify'
const HOUR = 3_600_000
/** Verification emails one person may ask for in a clock hour. */
const VERIFY_PER_HOUR = 5

const NO_ACCOUNT = "This dashboard is running without sign-in, so there's no account to notify."

/** The asker's own user id, or an error for a dashboard without sign-in. */
async function me(): Promise<{ viewer: Viewer; uid: number }> {
  const viewer = await need('viewer')
  if (viewer.userId === null) throw new Error(NO_ACCOUNT)
  return { viewer, uid: viewer.userId }
}

/* ── the bell ────────────────────────────────────────────────── */

function toNotification(i: Item): Notification {
  return {
    id: i.sk,
    type: String(i.type ?? ''),
    title: String(i.title ?? ''),
    body: String(i.body ?? ''),
    link: safeLink(i.link),
    project: typeof i.project === 'string' ? i.project : null,
    at: typeof i.at === 'number' ? i.at : Date.parse(String(i.sk).slice(0, 24)),
    readAt: typeof i.read_at === 'number' ? i.read_at : null,
    archivedAt: typeof i.archived_at === 'number' ? i.archived_at : null,
  }
}

/** What the bell shows, from the asker's newest notifications. */
export async function feed(): Promise<NotificationFeed> {
  const viewer = await need('viewer')
  if (viewer.userId === null) return { account: false, unread: 0, inbox: [], archived: [] }
  const items = (await newest(keys.notifications(viewer.userId), BELL_READS)).map(toNotification)
  const inbox = items.filter((n) => n.archivedAt === null)
  return { account: true, unread: inbox.filter((n) => n.readAt === null).length, inbox: inbox.slice(0, BELL_SHOWS), archived: items.filter((n) => n.archivedAt !== null).slice(0, BELL_SHOWS) }
}

const ids = (list: string[]) => [...new Set(list)].filter((id) => NOTIFICATION_ID.test(id)).slice(0, BELL_READS)

/** Mark some of the asker's notifications read (the ones the bell just showed). */
export async function markRead(list: string[]): Promise<void> {
  const { uid } = await me()
  const now = Date.now()
  await Promise.all(ids(list).map((id) => write(update(keys.notification(uid, id), 'SET #read_at = if_not_exists(#read_at, :now)', { condition: 'attribute_exists(#pk)', values: { ':now': now } }))))
}

/** Archive one of the asker's notifications (read too), or put it back. */
export async function archive(id: string, archived: boolean): Promise<void> {
  const { uid } = await me()
  if (!NOTIFICATION_ID.test(id)) throw new Error('Not a notification')
  const key = keys.notification(uid, id)
  const now = Date.now()
  const done = archived
    ? await write(update(key, 'SET #archived_at = :now, #read_at = if_not_exists(#read_at, :now)', { condition: 'attribute_exists(#pk)', values: { ':now': now } }))
    : await write(update(key, 'REMOVE #archived_at', { condition: 'attribute_exists(#pk)' }))
  if (!done) throw new Error('That notification is gone')
}

/* ── a person's settings ─────────────────────────────────────── */

async function teamEmailOn() {
  const config = await get(keys.emailConfig)
  return config?.mode === 'ses' || config?.mode === 'smtp'
}

function prefsOf(item: Item | null, owner: boolean, teamEmail: boolean): NotifyPrefs {
  const pending = item?.email_pending
  const off: NotifyPrefs['off'] = {}
  for (const k of NOTIFY_KINDS) {
    const list = item?.off?.[k.type]
    if (Array.isArray(list)) off[k.type] = list.filter((c): c is Channel => c === 'web' || c === 'email')
  }
  return {
    account: true,
    owner,
    email: typeof item?.email === 'string' ? item.email : null,
    emailVerifiedAt: typeof item?.email_verified_at === 'number' ? item.email_verified_at : null,
    pending: pending && pending.expires > Date.now() ? { email: pending.email, expires: pending.expires } : null,
    off,
    teamEmail,
  }
}

/** The asker's notification settings. */
export async function prefs(): Promise<NotifyPrefs> {
  const viewer = await need('viewer')
  const owner = viewer.role === 'owner'
  if (viewer.userId === null) return { account: false, owner, email: null, emailVerifiedAt: null, pending: null, off: {}, teamEmail: false }
  const [item, teamEmail] = await Promise.all([get(keys.notifyPrefs(viewer.userId)), teamEmailOn()])
  return prefsOf(item, owner, teamEmail)
}

/**
 * Turn one kind's channel on or off for the asker. Only owners get the
 * owners' kinds, so only they change them. The `off` map is written whole,
 * under a version, so two switches flipped at once don't undo each other.
 */
export async function setChannel(type: NotifyType, channel: Channel, on: boolean): Promise<NotifyPrefs> {
  const { viewer, uid } = await me()
  if (NOTIFY_KINDS.find((k) => k.type === type)?.owners && viewer.role !== 'owner') throw new Error('Only owners get these notifications.')
  const key = keys.notifyPrefs(uid)
  for (let attempt = 0; attempt < 4; attempt++) {
    const item = await get(key)
    const off: Record<string, Channel[]> = { ...(item?.off ?? {}) }
    const list = new Set<Channel>(off[type] ?? [])
    if (on) list.delete(channel)
    else list.add(channel)
    if (list.size) off[type] = [...list].sort()
    else delete off[type]
    const v = typeof item?.v === 'number' ? item.v : 0
    const written = await write(update(key, 'SET #off = :off, #v = :next', { condition: 'attribute_not_exists(#v) OR #v = :v', values: { ':off': off, ':next': v + 1, ':v': v } }))
    if (written) return prefs()
  }
  throw new Error('Your settings changed meanwhile: try again')
}

/**
 * Send a link to `email` that proves it's the asker's. Its token is kept as a
 * SHA-256 for 24 hours; opening the link signed in as them makes the address
 * theirs (`verify`).
 */
export async function sendVerification(email: string, origin: string): Promise<{ email: string; expires: number }> {
  const { viewer, uid } = await me()
  if (!(await teamEmailOn())) throw new Error('This install sends no email yet: an owner sets it up in Settings → Email.')
  const now = Date.now()
  const asked = await add(keys.verifyRate(uid, new Date(now).toISOString().slice(0, 13)), 'n', 1, ttl(now + 2 * HOUR))
  if (asked > VERIFY_PER_HOUR) throw new Error(`At most ${VERIFY_PER_HOUR} verification emails an hour: try again later.`)
  const token = randomBytes(32).toString('base64url')
  const hash = digest(token)
  const expires = now + VERIFY_HOURS * HOUR
  const key = keys.notifyPrefs(uid)
  await write(update(key, 'SET #email_pending = :pending', { values: { ':pending': { email, token_sha256: hash, expires } } }))
  let sent: Sent
  try {
    sent = await askNotifier<Sent>({ kind: 'verify_email', to: email, link: `${origin}/account/notifications/verify?token=${token}`, name: viewer.name })
  } catch (e) {
    sent = { ok: false, error: (e as Error).message }
  }
  if (!sent.ok) {
    // Nothing went out: no link waits for it.
    await write(update(key, 'REMOVE #email_pending', { condition: '#email_pending.#token_sha256 = :hash', values: { ':hash': hash } })).catch(() => false)
    throw new Error(`The verification email wasn't sent: ${sent.error}`)
  }
  return { email, expires }
}

export type Verified = { ok: true; email: string } | { ok: false; reason: 'none' | 'expired' | 'wrong' }

/** Open a verification link: the token must be the asker's own pending one, and not past its 24 hours. */
export async function verify(token: string): Promise<Verified> {
  const { viewer, uid } = await me()
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return { ok: false, reason: 'wrong' }
  const key = keys.notifyPrefs(uid)
  const pending = (await get(key))?.email_pending
  if (!pending?.token_sha256) return { ok: false, reason: 'none' }
  const got = Buffer.from(digest(token), 'hex')
  const want = Buffer.from(String(pending.token_sha256), 'hex')
  if (got.length !== want.length || !timingSafeEqual(got, want)) return { ok: false, reason: 'wrong' }
  if (!(pending.expires > Date.now())) return { ok: false, reason: 'expired' }
  const done = await write(
    update(key, 'SET #email = :email, #email_verified_at = :now REMOVE #email_pending', {
      condition: '#email_pending.#token_sha256 = :hash',
      values: { ':email': pending.email, ':now': Date.now(), ':hash': pending.token_sha256 },
    }),
  )
  if (!done) return { ok: false, reason: 'none' }
  const { by } = await actor()
  await write(audited(by, 'notify_email_verified', viewer.login)).catch(() => false)
  return { ok: true, email: pending.email }
}

/* ── the team's email ────────────────────────────────────────── */

/** A secret as KMS ciphertext, base64, that only the sender can open. */
async function encrypt(plain: string, context: Record<string, string>): Promise<string> {
  try {
    const out = await client(KMSClient).send(new EncryptCommand({ KeyId: NOTIFY_KEY, Plaintext: new TextEncoder().encode(plain), EncryptionContext: context }))
    if (!out.CiphertextBlob) throw new Error('KMS gave no ciphertext')
    return Buffer.from(out.CiphertextBlob).toString('base64')
  } catch (e) {
    const name = (e as { name?: string }).name
    if (name === 'NotFoundException') throw new Error(`The notifier's key (${NOTIFY_KEY}) isn't set up yet: an administrator deploys forkrail-notify first.`)
    if (name === 'AccessDeniedException') throw new Error(`This dashboard may not encrypt with ${NOTIFY_KEY} yet: its role needs kms:Encrypt on that key.`)
    throw e
  }
}

function configOf(i: Item | null): EmailConfig {
  return {
    mode: i?.mode === 'ses' || i?.mode === 'smtp' ? i.mode : 'off',
    fromEmail: i?.from_email ?? '',
    fromName: i?.from_name ?? '',
    sesRegion: i?.ses_region ?? HOME_REGION,
    smtpHost: i?.smtp_host ?? '',
    smtpPort: typeof i?.smtp_port === 'number' ? i.smtp_port : 587,
    smtpSecurity: i?.smtp_security === 'tls' ? 'tls' : 'starttls',
    smtpUser: i?.smtp_user ?? '',
    passwordSaved: typeof i?.smtp_password === 'string' && i.smtp_password.length > 0,
    updatedAt: typeof i?.updated_at === 'number' ? i.updated_at : null,
    updatedBy: i?.updated_by ?? null,
  }
}

/** How the install sends email (an owner's to see). */
export async function emailConfig(): Promise<EmailConfig> {
  await need('owner')
  return configOf(await get(keys.emailConfig))
}

/** Save how the install sends email. The other mode's settings are kept, so switching back finds them; a password left out keeps the saved one. */
export async function saveEmail(input: EmailInput): Promise<EmailConfig> {
  await need('owner')
  const { by } = await actor()
  const now = Date.now()
  const was = await get(keys.emailConfig)
  const item: Item = { ...(was ?? {}), ...keys.emailConfig, mode: input.mode, updated_at: now, updated_by: by.login }
  if (input.mode !== 'off') {
    item.from_email = input.fromEmail
    item.from_name = input.fromName || undefined
  }
  if (input.mode === 'ses') item.ses_region = input.sesRegion
  if (input.mode === 'smtp') {
    if (!input.smtpUser) throw new Error("The SMTP server's username")
    // A saved password goes only to the server, port and user it was saved for: sending it anywhere
    // else would hand it to whoever runs that server, so a change there needs it typed again.
    const same = was?.smtp_host === input.smtpHost && Number(was?.smtp_port) === Number(input.smtpPort) && was?.smtp_security === input.smtpSecurity && was?.smtp_user === input.smtpUser
    Object.assign(item, { smtp_host: input.smtpHost, smtp_port: input.smtpPort, smtp_security: input.smtpSecurity, smtp_user: input.smtpUser })
    if (input.smtpPassword) item.smtp_password = await encrypt(input.smtpPassword, { forkrail: 'smtp-password' })
    else if (!item.smtp_password) throw new Error("The SMTP server's password")
    else if (!same) throw new Error("The SMTP server's password, again: the saved one is only sent to the server and user it was saved for")
  }
  await write(put(item as Item & { pk: string; sk: string }))
  await write(audited(by, 'email_settings', input.mode, { from: input.mode === 'off' ? undefined : input.fromEmail, password: input.smtpPassword ? 'replaced' : undefined })).catch(() => false)
  return configOf(item)
}

type SesAnswer =
  | { ok: true; region: string; identity: null | { verified: boolean; dkim_status: string; tokens: string[] }; account: { production: boolean; max_24h: number; sent_24h: number; max_per_second: number } }
  | { ok: false; error: string }

/** What SES says of a domain: its identity and DKIM, and whether the account may send to anyone yet. */
export async function sesStatus(domain: string): Promise<SesStatus> {
  await need('owner')
  const r = await askNotifier<SesAnswer>({ kind: 'ses_status', domain })
  if (!r.ok) throw new Error(r.error)
  return {
    region: r.region,
    identity: r.identity ? { verified: r.identity.verified, dkimStatus: r.identity.dkim_status, tokens: r.identity.tokens ?? [] } : null,
    account: { production: r.account.production, max24h: r.account.max_24h, sent24h: r.account.sent_24h, maxPerSecond: r.account.max_per_second },
  }
}

/** Make the domain an identity in SES: the DKIM tokens whose records it then needs. */
export async function sesSetup(domain: string): Promise<string[]> {
  await need('owner')
  const { by } = await actor()
  const r = await askNotifier<{ ok: true; tokens: string[] } | { ok: false; error: string }>({ kind: 'ses_setup', domain })
  if (!r.ok) throw new Error(r.error)
  await write(audited(by, 'ses_setup', domain)).catch(() => false)
  return r.tokens
}

/** A test email to `to`, or to the asker's own verified address. */
export async function testEmail(to: string | null): Promise<Sent & { to: string }> {
  const viewer = await need('owner')
  const address = to ?? (viewer.userId === null ? null : cleanEmail((await get(keys.notifyPrefs(viewer.userId)))?.email))
  if (!address) throw new Error('Type an address to send it to, or verify your own in My notifications.')
  try {
    return { ...(await askNotifier<Sent>({ kind: 'test_email', to: address })), to: address }
  } catch (e) {
    return { ok: false, error: (e as Error).message, to: address }
  }
}

/* ── webhooks ────────────────────────────────────────────────── */

function toWebhook(i: Item): Webhook {
  const last = i.last
  return {
    id: i.id,
    url: i.url,
    events: Array.isArray(i.events) ? i.events : [],
    projects: i.projects === 'all' || !Array.isArray(i.projects) ? 'all' : i.projects,
    createdAt: i.created_at ?? 0,
    createdBy: i.created_by ?? '',
    last: last && typeof last === 'object' ? { at: last.at ?? 0, type: last.type ?? '', status: typeof last.status === 'number' ? last.status : null, ok: !!last.ok, ms: last.ms ?? 0, error: last.error ?? null } : null,
  }
}

/** The team's webhooks, oldest first (an owner's to see). */
export async function webhooks(): Promise<Webhook[]> {
  await need('owner')
  return (await partition('notify', 'webhook#')).map(toWebhook).sort((a, b) => a.createdAt - b.createdAt)
}

/** A new webhook and its signing secret, shown this once (kept only as ciphertext the sender can open). */
export async function createWebhook(input: WebhookInput): Promise<{ webhook: Webhook; secret: string }> {
  await need('owner')
  const { by } = await actor()
  if ((await partition('notify', 'webhook#')).length >= MAX_WEBHOOKS) throw new Error(`A team has ${MAX_WEBHOOKS} webhooks at most: delete one first.`)
  const id = randomBytes(6).toString('hex')
  const secret = randomBytes(32).toString('hex')
  const item = { ...keys.webhook(id), id, url: input.url, events: input.events, projects: input.projects, secret: await encrypt(secret, { forkrail: 'webhook-secret', webhook: id }), created_at: Date.now(), created_by: by.login }
  if (!(await write(put(item, { condition: 'attribute_not_exists(#pk)' })))) throw new Error('Try again')
  await write(audited(by, 'webhook_added', id, { url: new URL(input.url).host, events: input.events })).catch(() => false)
  return { webhook: toWebhook(item), secret }
}

/** Change where a webhook goes and what it's sent; its secret stays. */
export async function updateWebhook(id: string, input: WebhookInput): Promise<Webhook> {
  await need('owner')
  const { by } = await actor()
  if (!WEBHOOK_ID.test(id)) throw new Error('Not a webhook')
  const done = await write(update(keys.webhook(id), 'SET #url = :url, #events = :events, #projects = :projects', { condition: 'attribute_exists(#pk)', values: { ':url': input.url, ':events': input.events, ':projects': input.projects } }))
  if (!done) throw new Error('That webhook was deleted')
  await write(audited(by, 'webhook_changed', id, { url: new URL(input.url).host, events: input.events })).catch(() => false)
  return toWebhook((await get(keys.webhook(id)))!)
}

/** Delete a webhook; its deliveries go with it. */
export async function deleteWebhook(id: string): Promise<void> {
  await need('owner')
  const { by } = await actor()
  if (!WEBHOOK_ID.test(id)) throw new Error('Not a webhook')
  await write(remove(keys.webhook(id)))
  await write(audited(by, 'webhook_removed', id)).catch(() => false)
  try {
    const left = await partition(keys.webhookDeliveries(id), '')
    await writeMany(left.map((d) => ({ delete: { pk: d.pk, sk: d.sk } })))
  } catch (e) {
    // They end on their own within 30 days.
    console.warn(`webhook ${id}: deleting its deliveries: ${(e as Error).message}`)
  }
}

/** A webhook's latest deliveries, newest first. */
export async function deliveries(id: string): Promise<WebhookDelivery[]> {
  await need('owner')
  if (!WEBHOOK_ID.test(id)) throw new Error('Not a webhook')
  return (await newest(keys.webhookDeliveries(id), 20)).map((d) => ({
    id: d.sk,
    eventId: d.event_id ?? '',
    type: d.type ?? '',
    status: typeof d.status === 'number' ? d.status : null,
    ok: !!d.ok,
    ms: d.ms ?? 0,
    error: d.error ?? null,
    attempt: d.attempt ?? 1,
    at: d.at ?? 0,
  }))
}

/** Send a webhook a test event now and say how it answered. */
export async function testWebhook(id: string): Promise<WebhookTest> {
  await need('owner')
  if (!WEBHOOK_ID.test(id)) throw new Error('Not a webhook')
  return askNotifier<WebhookTest>({ kind: 'test_webhook', webhook: id })
}
