/*
 * People, the install's team, its members and their sessions, in the dashboard's table
 * (`web-table.ts`; deploy/install/web.yaml).
 *
 * An install has one team. It's made the first time one of the install's
 * owners signs in, and everyone who can sign in is a member of it with a role:
 * owner, member, developer or viewer. Someone an owner adds before they've ever
 * signed in gets their user at once (from their public GitHub profile), so
 * adding and signing in are one path; `seen` stays unset until they come.
 *
 * A person's id is forkrail's own, a number from a counter, and they sign in
 * through an identity that points at it: their GitHub account for now
 * (`identity#github#<id>`, unique by its key, as GitHub's id never changes while
 * a username can). Another way of signing in would add its own kind of
 * identity for the same person.
 *
 * Every change is one transaction whose conditions are made from what was just
 * read; one that lost a race with another change is read and tried again. The
 * team item counts its owners, so the last one can't be demoted or removed. A
 * membership has a start (`created`): a session older than it isn't the
 * member's, so someone removed and added again never gets an old session back.
 */

import { createHash, randomBytes } from 'node:crypto'

import { Cancelled, add, check, get, getMany, keys, ofUser, partition, put, remove, transact, ttl, update, write, writeMany, type Item } from './web-table.ts'

export type Role = 'owner' | 'member' | 'developer' | 'viewer'
export const ROLES: Role[] = ['owner', 'member', 'developer', 'viewer']

/** A GitHub account, as GitHub describes it. */
export type Profile = { id: number; login: string; name: string | null; avatar: string | null }

/** Someone who may use the dashboard, and as what. */
export type Account = { userId: number; githubId: number; login: string; name: string | null; avatar: string | null; role: Role }

/** Who is making a change, for the audit trail. */
export type Actor = { userId: number | null; login: string; ip?: string | null }

export type MemberRow = Account & { joinedAt: number; lastSeenAt: number | null }
export type TeamRow = { id: number; slug: string; name: string; createdAt: number }
export type SessionRow = { id: string; createdAt: number; lastSeenAt: number; ip: string | null; agent: string | null; current: boolean }

/** A session lasts this long after it was last used. */
export const SESSION_DAYS = 30
/** How often a session in use is marked as seen (and its end pushed out). */
const TOUCH_MINUTES = 10
const DAY = 86_400_000
/** How many times a change that lost a race is read and tried again. */
const ATTEMPTS = 4

/** What's stored for a session, a terminal's token or a login's secret: its SHA-256, in hex. */
export function digest(text: string) {
  return createHash('sha256').update(text).digest('hex')
}

/** A user and their membership as an account. */
export function accountOf(user: Item, member: Item): Account {
  return { userId: user.id, githubId: user.github_id, login: user.login, name: user.name ?? null, avatar: user.avatar ?? null, role: member.role as Role }
}

/** An entry of the audit trail, for a transaction: who did what, kept for good, one partition a day. */
export function audited(by: Actor, action: string, subject: string | null, detail?: Record<string, unknown>) {
  const at = Date.now()
  const iso = new Date(at).toISOString()
  return put({ pk: `audit#${iso.slice(0, 10)}`, sk: `${iso}#${randomBytes(4).toString('hex')}`, at, actor_id: by.userId ?? undefined, actor: by.login, action, subject: subject ?? undefined, detail, ip: by.ip ?? undefined })
}

/** Run `attempt` again while a change it raced with cancels it. */
export async function retrying<T>(attempt: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await attempt()
    } catch (e) {
      if (!(e instanceof Cancelled) || i >= ATTEMPTS - 1) throw e
      await new Promise((done) => setTimeout(done, 15 * 2 ** i + Math.random() * 15))
    }
  }
}

/** Who a GitHub account signs in as: their user id, or null if it's new here. */
async function githubUser(githubId: number): Promise<number | null> {
  const found = await get(keys.github(githubId))
  return typeof found?.id === 'number' ? found.id : null
}

/**
 * A GitHub account's role in the team, read now: `owner` for one of the install's owners, the
 * member's role for a member, null for anyone else. For pushes (`pushes.ts`), whose pusher is
 * whoever GitHub says, by their account's id.
 */
export async function roleOfGithub(githubId: number, installOwner: boolean): Promise<Role | null> {
  if (installOwner) return 'owner'
  const userId = await githubUser(githubId)
  if (userId === null) return null
  const member = await get(keys.member(userId))
  return member && (ROLES as string[]).includes(member.role) ? (member.role as Role) : null
}

/** A new person's id, the next number. One a lost race took is skipped. */
function newUserId(): Promise<number> {
  return add(keys.userIds, 'n', 1)
}

function newIdentity(githubId: number, id: number, now: number) {
  return put({ ...keys.github(githubId), id, github_id: githubId, created: now }, { condition: 'attribute_not_exists(#pk)' })
}

/** A person's GitHub profile as it is now, onto their user (made if new). A name or picture GitHub no longer gives is kept. */
function profileWrite(id: number, profile: Profile, now: number, seen: boolean) {
  const set = ['#id = :id', '#github_id = :github', '#login = :login', '#created = if_not_exists(#created, :now)']
  const values: Record<string, unknown> = { ':id': id, ':github': profile.id, ':login': profile.login, ':now': now }
  if (profile.name !== null) {
    set.push('#name = :name')
    values[':name'] = profile.name
  }
  if (profile.avatar !== null) {
    set.push('#avatar = :avatar')
    values[':avatar'] = profile.avatar
  }
  if (seen) set.push('#seen = :now')
  return update(keys.user(id), `SET ${set.join(', ')}`, { values })
}

/** The install's team, the first time: named after whoever comes first. */
function newTeam(login: string, now: number, owners: number, name = `${login}'s projects`) {
  const slug = login.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40) || 'team'
  return put({ ...keys.team, id: 1, slug, name, created: now, owners }, { condition: 'attribute_not_exists(#pk)' })
}

/** One owner more or fewer. Fewer only while another is left. */
function owners(by: 1 | -1) {
  return by < 0 ? update(keys.team, 'ADD #owners :by', { condition: '#owners > :one', values: { ':by': -1, ':one': 1 } }) : update(keys.team, 'ADD #owners :by', { condition: 'attribute_exists(#pk)', values: { ':by': 1 } })
}

const NEEDS_OWNER = 'The team needs an owner: make someone else one first'

/**
 * Sign a GitHub account in: a session's token and who they are, or null if
 * they may not come in. One of the install's owners always may, and is made an
 * owner of the team (and the team itself, the first time). Anyone else must
 * already be a member.
 */
export async function signIn(profile: Profile, installOwner: boolean, from: { ip: string | null; agent: string | null }): Promise<{ token: string; account: Account } | null> {
  const token = randomBytes(32).toString('base64url')
  const hash = digest(token)
  return retrying(async () => {
    const now = Date.now()
    let userId = await githubUser(profile.id)
    const known = userId !== null
    const [team, member = null] = await getMany([keys.team, ...(known ? [keys.member(userId!)] : [])])
    if (!installOwner && !member) {
      await write(audited({ userId: null, login: profile.login, ip: from.ip }, 'sign_in_refused', `github:${profile.id}`))
      return null
    }
    if (!known) userId = await newUserId()
    const id = userId!
    const items = known ? [] : [newIdentity(profile.id, id, now)]
    items.push(profileWrite(id, profile, now, true))
    let role: Role
    if (installOwner) {
      const wasOwner = member?.role === 'owner'
      if (!team) items.push(newTeam(profile.login, now, 1))
      else if (!wasOwner) items.push(owners(1))
      if (!member) items.push(put({ ...keys.member(id), id, role: 'owner', created: now }, { condition: 'attribute_not_exists(#pk)' }))
      else if (!wasOwner) items.push(update(keys.member(id), 'SET #role = :owner', { condition: '#role = :was AND #created = :created', values: { ':owner': 'owner', ':was': member.role, ':created': member.created } }))
      role = 'owner'
    } else {
      // Still the membership just read: a removal in between leaves no session behind.
      items.push(check(keys.member(id), '#created = :created', { values: { ':created': member!.created } }))
      role = member!.role
    }
    const expires = now + SESSION_DAYS * DAY
    items.push(put({ ...keys.session(hash), uid: id, created: now, seen: now, expires, ttl: ttl(expires), ip: from.ip ?? undefined, agent: from.agent?.slice(0, 300) }, { condition: 'attribute_not_exists(#pk)' }))
    items.push(audited({ userId: id, login: profile.login, ip: from.ip }, 'sign_in', null))
    await transact(items)
    return { token, account: { userId: id, githubId: profile.id, login: profile.login, name: profile.name, avatar: profile.avatar, role } }
  })
}

/** Who a session's token belongs to, if the session is live and they're still a member. */
export async function sessionAccount(token: string): Promise<Account | null> {
  const key = keys.session(digest(token))
  const now = Date.now()
  const session = await get(key)
  if (!session || !(session.expires > now)) return null
  const [user, member] = await getMany([keys.user(session.uid), keys.member(session.uid)])
  if (!user || !member || member.created > session.created) return null
  if (session.seen < now - TOUCH_MINUTES * 60_000) {
    const expires = now + SESSION_DAYS * DAY
    await Promise.all([
      // Only while it's there: a session ended meanwhile stays ended.
      write(update(key, 'SET #seen = :now, #expires = :expires, #ttl = :ttl', { condition: 'attribute_exists(#pk)', values: { ':now': now, ':expires': expires, ':ttl': ttl(expires) } })),
      write(update(keys.user(user.id), 'SET #seen = :now', { condition: 'attribute_exists(#pk)', values: { ':now': now } })),
    ])
  }
  return accountOf(user, member)
}

export async function signOut(token: string) {
  await write(remove(keys.session(digest(token))))
}

/** A session's or token's name on the pages: the first 16 hex digits of its stored hash. */
const shortId = (item: Item, kind: string) => (item.pk as string).slice(kind.length + 1, kind.length + 17)

/** A person's live sessions, newest use first. Each is named by the start of its stored hash. */
export async function sessionsOf(userId: number, currentToken: string | null): Promise<SessionRow[]> {
  const current = currentToken ? digest(currentToken).slice(0, 16) : null
  const now = Date.now()
  const live = (await ofUser(userId, 'session#')).filter((s) => s.expires > now)
  live.sort((a, b) => b.seen - a.seen)
  return live.slice(0, 100).map((s) => {
    const id = shortId(s, 'session')
    return { id, createdAt: s.created, lastSeenAt: s.seen, ip: s.ip ?? null, agent: s.agent ?? null, current: id === current }
  })
}

/** End one of a person's sessions, or all but the one `keepToken` names. The count ended. */
export async function endSessions(userId: number, which: { id: string } | { keepToken: string }): Promise<number> {
  const keep = 'keepToken' in which ? keys.session(digest(which.keepToken)).pk : null
  const gone = (await ofUser(userId, 'id' in which ? `session#${which.id}` : 'session#')).filter((s) => s.pk !== keep)
  await writeMany(gone.map((s) => ({ delete: { pk: s.pk, sk: s.sk } })))
  return gone.length
}

export async function team(): Promise<TeamRow | null> {
  const t = await get(keys.team)
  return t ? { id: t.id, slug: t.slug, name: t.name, createdAt: t.created } : null
}

export async function members(): Promise<MemberRow[]> {
  const rows = await partition('team', 'member#')
  const users = await getMany(rows.map((m) => keys.user(m.id)))
  const out: MemberRow[] = []
  rows.forEach((m, i) => {
    const u = users[i]
    if (u) out.push({ ...accountOf(u, m), joinedAt: m.created, lastSeenAt: u.seen ?? null })
  })
  return out.sort((a, b) => a.joinedAt - b.joinedAt || a.userId - b.userId)
}

/** Add a GitHub account to the team; false if it's a member already (its role is left alone). */
export async function addMember(profile: Profile, role: Role, by: Actor): Promise<boolean> {
  return retrying(async () => {
    const now = Date.now()
    let userId = await githubUser(profile.id)
    const known = userId !== null
    const [team, member = null] = await getMany([keys.team, ...(known ? [keys.member(userId!)] : [])])
    if (member) return false
    if (!known) userId = await newUserId()
    const id = userId!
    const items = known ? [] : [newIdentity(profile.id, id, now)]
    items.push(profileWrite(id, profile, now, false))
    if (!team) items.push(newTeam(by.login, now, role === 'owner' ? 1 : 0))
    else if (role === 'owner') items.push(owners(1))
    const at = items.length
    items.push(put({ ...keys.member(id), id, role, added_by: by.userId ?? undefined, created: now }, { condition: 'attribute_not_exists(#pk)' }))
    items.push(audited(by, 'member_added', profile.login, { github_id: profile.id, role }))
    try {
      await transact(items)
    } catch (e) {
      // Someone else added them a moment ago.
      if (e instanceof Cancelled && e.failed(at)) return false
      throw e
    }
    return true
  })
}

export async function setRole(userId: number, role: Role, by: Actor): Promise<void> {
  await retrying(async () => {
    const [member, user] = await getMany([keys.member(userId), keys.user(userId)])
    if (!member) throw new Error("That person isn't a member any more")
    const was = member.role as Role
    if (was === role) return
    const items = [update(keys.member(userId), 'SET #role = :role', { condition: '#role = :was AND #created = :created', values: { ':role': role, ':was': was, ':created': member.created } })]
    if (was === 'owner') items.push(owners(-1))
    if (role === 'owner') items.push(owners(1))
    items.push(audited(by, 'member_role', user?.login ?? String(userId), { from: was, to: role }))
    try {
      await transact(items)
    } catch (e) {
      if (e instanceof Cancelled && was === 'owner' && e.failed(1) && !e.failed(0)) throw new Error(NEEDS_OWNER)
      throw e
    }
  })
}

/** Take someone out of the team and end their sessions, their terminals' logins and the apps they connected. They can't sign in again until added. */
export async function removeMember(userId: number, by: Actor): Promise<void> {
  const removed = await retrying(async () => {
    const [member, user] = await getMany([keys.member(userId), keys.user(userId)])
    if (!member) return false
    const items = [remove(keys.member(userId), { condition: '#role = :was AND #created = :created', values: { ':was': member.role, ':created': member.created } })]
    if (member.role === 'owner') items.push(owners(-1))
    items.push(audited(by, 'member_removed', user?.login ?? String(userId), { role: member.role }))
    try {
      await transact(items)
    } catch (e) {
      if (e instanceof Cancelled && member.role === 'owner' && e.failed(1) && !e.failed(0)) throw new Error(NEEDS_OWNER)
      throw e
    }
    return true
  })
  if (!removed) return
  // They count for nothing once the membership is gone (none is older than a new one would be);
  // deleted so they don't linger. One made in the last second may be missed by the index.
  const left = (await Promise.all(['session#', 'token#', 'mcpgrant#'].map((kind) => ofUser(userId, kind)))).flat()
  await writeMany(left.map((s) => ({ delete: { pk: s.pk, sk: s.sk } })))
}

export async function renameTeam(name: string, by: Actor): Promise<void> {
  await retrying(async () => {
    const team = await get(keys.team)
    if (team?.name === name) return
    await transact([
      team ? update(keys.team, 'SET #name = :name', { condition: '#name = :was', values: { ':name': name, ':was': team.name } }) : newTeam(by.login, Date.now(), 0, name),
      audited(by, 'team_renamed', name),
    ])
  })
}
