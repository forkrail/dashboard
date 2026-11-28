/*
 * The team and its members as the pages show and change them: `accounts.ts`
 * (the dashboard's table) put together with the install's owners (SSM, `forkrail owners`)
 * and GitHub's public profiles, with each change checked against the asker's
 * role first.
 *
 * The install's owners are always owners here and can't be changed from the
 * dashboard: only someone with the AWS account can (`forkrail owners add|rm`),
 * which is what makes them the way back in.
 */

import * as accounts from './accounts.ts'
import type { Role } from './accounts.ts'
import { actor, forget, needNow } from './auth.ts'
import { cached } from './aws.ts'
import * as github from './github.ts'
import * as tokens from './tokens.ts'
import type { Member } from '../lib/data/types.ts'

const LABEL: Record<Role, Member['role']> = { owner: 'Owner', member: 'Member', developer: 'Developer', viewer: 'Viewer' }
const photo = (githubId: number) => `https://avatars.githubusercontent.com/u/${githubId}?v=4`

export type Roster = { team: accounts.TeamRow | null; members: Member[]; /** False when the table can't be read (an install without one yet): nothing can be changed. */ stored: boolean }

const load = cached(15_000, async (): Promise<Roster> => {
  const owners = await github.installOwners().catch(() => [])
  const pendingOwner = (o: github.InstallOwner): Member => ({ handle: o.login, name: o.name ?? o.login, role: 'Owner', joinedAt: 0, github: o.login, avatar: photo(o.id), pending: true, install: true })
  let team: accounts.TeamRow | null
  let rows: accounts.MemberRow[]
  try {
    ;[team, rows] = await Promise.all([accounts.team(), accounts.members()])
  } catch (e) {
    console.error(`the team: ${(e as Error).message}`)
    return { team: null, members: owners.map(pendingOwner), stored: false }
  }
  const members: Member[] = rows.map((m) => {
    const install = owners.some((o) => o.id === m.githubId)
    return { id: m.userId, handle: m.login, name: m.name ?? m.login, role: install ? 'Owner' : LABEL[m.role], joinedAt: m.joinedAt, github: m.login, avatar: m.avatar ?? photo(m.githubId), lastSeenAt: m.lastSeenAt, pending: m.lastSeenAt === null, install }
  })
  // An owner of the install who hasn't signed in yet has no row; they're still let in when they come.
  for (const o of owners) if (!rows.some((m) => m.githubId === o.id)) members.push(pendingOwner(o))
  return { team, members, stored: true }
})

export function roster(): Promise<Roster> {
  return load()
}

async function isInstallOwner(userId: number): Promise<string | null> {
  const [owners, rows] = await Promise.all([github.installOwners(), accounts.members()])
  const row = rows.find((m) => m.userId === userId)
  return row && owners.some((o) => o.id === row.githubId) ? row.login : null
}

const INSTALL_OWNER = (login: string) => `${login} is one of the install's owners, set with the forkrail CLI: \`forkrail owners rm ${login}\` changes that.`

function role(value: unknown): Role {
  const r = String(value).toLowerCase() as Role
  if (!accounts.ROLES.includes(r)) throw new Error('Choose owner, member, developer or viewer')
  return r
}

/** A GitHub username looked up before adding: who it is, and whether they're in already. */
export async function find(login: string) {
  await needNow('owner')
  const profile = await github.lookup(login)
  if (!profile) return null
  const members = (await roster()).members
  return { login: profile.login, name: profile.name, avatar: profile.avatar, organization: profile.organization, already: members.some((m) => m.github.toLowerCase() === profile.login.toLowerCase()) }
}

export async function add(login: string, as: unknown) {
  await needNow('owner')
  const { by } = await actor()
  const profile = await github.lookup(login)
  if (!profile) throw new Error(`GitHub has no account named ${login}`)
  if (profile.organization) throw new Error(`${profile.login} is an organization: add a person's account`)
  const added = await accounts.addMember(profile, role(as), by)
  load.clear()
  if (!added) throw new Error(`${profile.login} is already a member`)
  return { login: profile.login }
}

export async function changeRole(userId: number, to: unknown) {
  await needNow('owner')
  const { by } = await actor()
  const fixed = await isInstallOwner(userId)
  if (fixed) throw new Error(INSTALL_OWNER(fixed))
  await accounts.setRole(userId, role(to), by)
  forget(userId)
  load.clear()
}

/** Remove a member (an owner may), or leave the team (anyone may, themselves). */
export async function remove(userId: number) {
  const { viewer, by } = await actor()
  if (viewer.userId !== userId) await needNow('owner')
  const fixed = await isInstallOwner(userId)
  if (fixed) throw new Error(INSTALL_OWNER(fixed))
  await accounts.removeMember(userId, by)
  forget(userId)
  load.clear()
}

export async function rename(name: string) {
  await needNow('owner')
  const { by } = await actor()
  const clean = name.trim().replace(/\s+/g, ' ')
  if (!clean || clean.length > 32) throw new Error('A team name is 1 to 32 characters')
  await accounts.renameTeam(clean, by)
  load.clear()
}

/** The asker's own account: who they are, where they're signed in, and their terminals. */
export async function mine() {
  const { viewer, token } = await actor()
  const [sessions, terminals] = viewer.userId === null ? [[], []] : await Promise.all([accounts.sessionsOf(viewer.userId, token), tokens.tokensOf(viewer.userId)])
  return { viewer, sessions, terminals }
}

const NO_ACCOUNT = "This dashboard is running without sign-in, so there's no account for a terminal to sign in as."

/** A `forkrail login` waiting for an answer, by the code its terminal shows; null if there's none. */
export async function cliLogin(code: string) {
  const { viewer } = await actor()
  const clean = tokens.cleanCode(code)
  const login = clean && viewer.userId !== null ? await tokens.pendingLogin(clean) : null
  return login && clean ? { code: clean, ...login, as: viewer.login, role: viewer.role } : null
}

/** Say yes or no to a terminal's login: yes makes it you, with your role, until it's signed out. */
export async function decideCliLogin(code: string, approve: boolean) {
  const { viewer, by } = await actor()
  if (viewer.userId === null) throw new Error(NO_ACCOUNT)
  const clean = tokens.cleanCode(code)
  if (!clean || !(await tokens.decideLogin(clean, viewer.userId, approve, by))) throw new Error('That code isn’t waiting any more. Run `forkrail login` again.')
}

/** Sign one of the asker's terminals out. */
export async function revokeTerminal(id: string) {
  const { viewer, by } = await actor()
  if (viewer.userId === null) throw new Error(NO_ACCOUNT)
  if (!/^[0-9a-f]{16}$/.test(id) || !(await tokens.revokeToken(viewer.userId, id, by))) throw new Error('That terminal is signed out already')
  forget(viewer.userId)
}

/** End one of the asker's sessions, or every one but this. */
export async function endSessions(which: { id: string } | 'others') {
  const { viewer, token } = await actor()
  if (viewer.userId === null) throw new Error("This sign-in isn't an account's: there are no sessions to end")
  if (which === 'others') {
    if (!token) throw new Error('Sign in with GitHub first')
    await accounts.endSessions(viewer.userId, { keepToken: token })
  } else {
    if (!/^[0-9a-f]{16}$/.test(which.id)) throw new Error('Not a session')
    await accounts.endSessions(viewer.userId, { id: which.id })
  }
  forget(viewer.userId)
}
