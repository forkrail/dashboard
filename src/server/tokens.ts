/*
 * Terminals signed in with `forkrail login`, in the dashboard's table
 * (`web-table.ts`), and the logins on their way there.
 *
 * A login goes like a TV asking to be linked to an account. The terminal asks
 * to begin and gets two things: a secret it keeps, and a short code it shows.
 * It opens the dashboard at that code; whoever is signed in there sees which
 * machine is asking, checks the code against their terminal, and says yes or
 * no. The terminal, which has been asking meanwhile, then gets a token, once.
 * Nothing secret passes through the browser, and it works over SSH, where the
 * browser is on another machine.
 *
 * A token is the person: their role as it is now, looked up on each use, so a
 * changed role or a removal applies to their terminals as it does to their
 * browsers. Only its SHA-256 is stored. It ends 90 days after its last use, or
 * when it's revoked (Account, or `forkrail logout`).
 *
 * A login is two items: the login itself, by its secret's hash, and its code,
 * which makes codes unique and finds the login from the page. Logins under way
 * are limited per address (an item listing them) and in all (a count per ten
 * minutes, the time a login lasts).
 */

import { createHash, randomBytes, randomInt } from 'node:crypto'

import { accountOf, audited, digest, retrying, type Account, type Actor } from './accounts.ts'
import { Cancelled, check, get, getMany, keys, ofUser, put, remove, transact, ttl, update, write, type Item } from './web-table.ts'

/** A token lasts this long after it was last used. */
export const TOKEN_DAYS = 90
/** How long a login may take, from the terminal asking to someone saying yes. */
export const LOGIN_SECONDS = 600
/** How often a token in use is marked as used. */
const TOUCH_MINUTES = 10
/** Logins under way at once from one address, and started in all in one LOGIN_SECONDS: beyond these, asking to begin is refused. */
const PENDING_PER_IP = 10
const PENDING_IN_ALL = 2_000
/** Tokens one person may hold: the oldest-used go when a new one would pass it. */
const TOKENS_PER_PERSON = 50
/** What a token starts with, so one found in a log or a commit can be told for what it is. */
export const TOKEN_PREFIX = 'frk_'
/** No vowels (no words), and none of the letters and digits people mix up. */
const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'
const DAY = 86_400_000
const WINDOW_MS = LOGIN_SECONDS * 1000

export type TokenRow = { id: string; name: string; createdAt: number; lastUsedAt: number | null; ip: string | null }
export type PendingLogin = { name: string; ip: string | null; createdAt: number; expiresAt: number; state: 'waiting' | 'approved' | 'denied' }
export type Claim = { state: 'waiting' | 'denied' | 'expired' } | { state: 'approved'; token: string; account: Account; team: string }

/** `BCDF-GHJK`: eight letters, 25 billion codes, for the ten minutes one lasts. */
function userCode() {
  let code = ''
  for (let i = 0; i < 8; i++) code += CODE_LETTERS[randomInt(CODE_LETTERS.length)]
  return `${code.slice(0, 4)}-${code.slice(4)}`
}

/** A code as someone typed it: letters only, upper case, with its dash. Null if it can't be one. */
export function cleanCode(typed: string): string | null {
  const letters = typed.toUpperCase().replace(/[^A-Z]/g, '')
  return letters.length === 8 && [...letters].every((c) => CODE_LETTERS.includes(c)) ? `${letters.slice(0, 4)}-${letters.slice(4)}` : null
}

/** A machine's name as it's kept and shown: printable, one line, not long. */
export function cleanName(name: unknown): string {
  const text = typeof name === 'string' ? name.replace(/[^\x20-\x7e]/g, '').trim().slice(0, 64) : ''
  return text || 'a terminal'
}

export class TooManyLogins extends Error {}

/** A person, their membership and the team, if they're still a member. */
export async function memberOf(userId: number) {
  const [user, member, team] = await getMany([keys.user(userId), keys.member(userId), keys.team])
  return user && member ? { user, member, team } : null
}

/** A login's place among its address's logins under way, given back once it's claimed or refused. */
async function freeSlot(login: Item) {
  await write(update(keys.pending(login.ip ?? null), 'SET #v = #v + :one REMOVE #logins.#login', { condition: 'attribute_exists(#pk)', values: { ':one': 1 }, names: { '#login': login.pk.slice('login#'.length) } })).catch((e) =>
    console.error(`cli login: freeing a slot: ${(e as Error).message}`),
  )
}

/** A terminal asks to sign in: the secret it keeps and the code it shows. */
export async function startLogin(name: string, ip: string | null): Promise<{ deviceCode: string; userCode: string }> {
  const deviceCode = randomBytes(32).toString('base64url')
  const id = digest(deviceCode)
  for (let attempt = 0; ; attempt++) {
    const code = userCode()
    const now = Date.now()
    const expires = now + WINDOW_MS
    const pending = await get(keys.pending(ip))
    const live = Object.entries((pending?.logins ?? {}) as Record<string, number>).filter(([, end]) => end > now)
    if (live.length >= PENDING_PER_IP) throw new TooManyLogins()
    const window = Math.floor(now / WINDOW_MS)
    try {
      await transact([
        put({ ...keys.pending(ip), logins: Object.fromEntries([...live, [id, expires]]), v: (pending?.v ?? 0) + 1, ttl: ttl(expires) }, pending ? { condition: '#v = :v', values: { ':v': pending.v ?? 0 } } : { condition: 'attribute_not_exists(#pk)' }),
        update(keys.pendingAll(window), 'ADD #n :one SET #ttl = :ttl', { condition: 'attribute_not_exists(#n) OR #n < :most', values: { ':one': 1, ':most': PENDING_IN_ALL, ':ttl': ttl((window + 2) * WINDOW_MS) } }),
        put({ ...keys.login(id), code, name, ip: ip ?? undefined, created: now, expires, ttl: ttl(expires) }, { condition: 'attribute_not_exists(#pk)' }),
        // A code is one login's while that lasts; an ended one's item may linger until DynamoDB deletes it.
        put({ ...keys.code(code), login: id, expires, ttl: ttl(expires) }, { condition: 'attribute_not_exists(#pk) OR #expires < :now', values: { ':now': now } }),
      ])
      return { deviceCode, userCode: code }
    } catch (e) {
      if (!(e instanceof Cancelled)) throw e
      if (e.failed(1)) throw new TooManyLogins()
      // Another login from this address at the same moment, or a code in use: again, with a new code.
      if (attempt >= 4) throw e
    }
  }
}

/** The login a code belongs to, while it lasts. */
async function loginByCode(code: string, now: number): Promise<Item | null> {
  const pointer = await get(keys.code(code))
  if (!pointer || !(pointer.expires > now)) return null
  const login = await get(keys.login(pointer.login))
  return login && login.expires > now && login.code === code ? login : null
}

/** The login a code belongs to, for the page that asks about it. */
export async function pendingLogin(code: string): Promise<PendingLogin | null> {
  const login = await loginByCode(code, Date.now())
  if (!login) return null
  return { name: login.name, ip: login.ip ?? null, createdAt: login.created, expiresAt: login.expires, state: login.denied ? 'denied' : login.approver === undefined ? 'waiting' : 'approved' }
}

/** Someone signed in says yes or no to a code. False if there's no such login still waiting. */
export async function decideLogin(code: string, userId: number, approve: boolean, by: Actor): Promise<boolean> {
  return retrying(async () => {
    const now = Date.now()
    const login = await loginByCode(code, now)
    if (!login) return false
    // Decided already: the same answer again is fine (a retry), another isn't.
    const denied = login.denied === true
    if (denied || login.approver !== undefined) return denied === !approve && (denied || login.approver === userId)
    await transact([
      update({ pk: login.pk, sk: login.sk }, approve ? 'SET #approver = :user' : 'SET #denied = :yes', {
        condition: 'attribute_not_exists(#approver) AND attribute_not_exists(#denied) AND #expires > :now',
        values: { ...(approve ? { ':user': userId } : { ':yes': true }), ':now': now },
      }),
      audited(by, approve ? 'cli_login_approved' : 'cli_login_denied', login.name),
    ])
    return true
  })
}

/**
 * The terminal asks whether its login was decided. Once someone said yes, it
 * gets its token, and the login is gone: the secret works once.
 */
export async function claimLogin(deviceCode: string, ip: string | null): Promise<Claim> {
  const id = digest(deviceCode)
  // Made from the secret, so a second run of this (a connection lost after the write) finds the
  // token it made the first time instead of an already-used login.
  const token = TOKEN_PREFIX + createHash('sha256').update(`forkrail-cli-token:${deviceCode}`).digest('base64url')
  const tokenKey = keys.token(digest(token))
  const approved = (who: { user: Item; member: Item; team: Item | null }): Claim => ({ state: 'approved', token, team: who.team?.name ?? '', account: accountOf(who.user, who.member) })
  return retrying(async (): Promise<Claim> => {
    const now = Date.now()
    const made = await get(tokenKey)
    if (made && made.created > now - 5 * 60_000) {
      const who = await memberOf(made.uid)
      return who && who.member.created <= made.created ? approved(who) : { state: 'expired' }
    }
    const login = await get(keys.login(id))
    if (!login || !(login.expires > now)) return { state: 'expired' }
    const ours = { condition: 'attribute_not_exists(#pk) OR #login = :id', values: { ':id': id } }
    const end = async () => {
      await transact([remove(keys.login(id)), remove(keys.code(login.code), ours)])
      await freeSlot(login)
    }
    if (login.denied) {
      await end()
      return { state: 'denied' }
    }
    if (login.approver === undefined) return { state: 'waiting' }
    const who = await memberOf(login.approver)
    // Removed from the team between saying yes and now.
    if (!who) {
      await end()
      return { state: 'denied' }
    }
    const expires = now + TOKEN_DAYS * DAY
    const theirs = (await ofUser(login.approver, 'token#')).filter((t) => t.pk !== tokenKey.pk)
    theirs.sort((a, b) => (b.used ?? b.created) - (a.used ?? a.created))
    const beyond = theirs.slice(TOKENS_PER_PERSON - 1, TOKENS_PER_PERSON - 1 + 90)
    await transact([
      remove(keys.login(id), { condition: '#approver = :user', values: { ':user': login.approver } }),
      remove(keys.code(login.code), ours),
      put({ ...tokenKey, uid: login.approver, name: login.name, created: now, expires, ttl: ttl(expires), ip: ip ?? undefined }, { condition: 'attribute_not_exists(#pk)' }),
      check(keys.member(login.approver), '#created = :created', { values: { ':created': who.member.created } }),
      audited({ userId: login.approver, login: who.user.login, ip }, 'cli_login', login.name),
      ...beyond.map((t) => remove({ pk: t.pk, sk: t.sk })),
    ])
    await freeSlot(login)
    return approved(who)
  })
}

/** Who a token belongs to and the machine it was made for, if it's live and they're still a member. */
export async function tokenAccount(token: string): Promise<(Account & { machine: string; team: string; createdAt: number }) | null> {
  const key = keys.token(digest(token))
  const now = Date.now()
  const t = await get(key)
  if (!t || !(t.expires > now)) return null
  const who = await memberOf(t.uid)
  if (!who || who.member.created > t.created) return null
  if (t.used === undefined || t.used < now - TOUCH_MINUTES * 60_000) {
    const expires = now + TOKEN_DAYS * DAY
    await Promise.all([
      write(update(key, 'SET #used = :now, #expires = :expires, #ttl = :ttl', { condition: 'attribute_exists(#pk)', values: { ':now': now, ':expires': expires, ':ttl': ttl(expires) } })),
      write(update(keys.user(t.uid), 'SET #seen = :now', { condition: 'attribute_exists(#pk)', values: { ':now': now } })),
    ])
  }
  return { ...accountOf(who.user, who.member), machine: t.name, team: who.team?.name ?? '', createdAt: t.created }
}

/** A person's terminals, the most recently used first. Each is named by the start of its stored hash. */
export async function tokensOf(userId: number): Promise<TokenRow[]> {
  const now = Date.now()
  const live = (await ofUser(userId, 'token#')).filter((t) => t.expires > now)
  live.sort((a, b) => (b.used ?? b.created) - (a.used ?? a.created))
  return live.slice(0, 100).map((t) => ({ id: (t.pk as string).slice(6, 22), name: t.name, createdAt: t.created, lastUsedAt: t.used ?? null, ip: t.ip ?? null }))
}

/** Sign one of a person's terminals out, by the name `tokensOf` gave it. Whether there was one. */
export async function revokeToken(userId: number, shortId: string, by: Actor): Promise<boolean> {
  let gone = 0
  for (const t of await ofUser(userId, `token#${shortId}`)) {
    try {
      await transact([remove({ pk: t.pk, sk: t.sk }, { condition: '#uid = :uid', values: { ':uid': userId } }), audited(by, 'cli_token_revoked', t.name)])
      gone++
    } catch (e) {
      // Signed out a moment ago.
      if (!(e instanceof Cancelled)) throw e
    }
  }
  return gone > 0
}

/** `forkrail logout`: the token ends itself. */
export async function endToken(token: string) {
  await write(remove(keys.token(digest(token))))
}
