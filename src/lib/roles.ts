/*
 * The signed-in person's role, for the pages: what to offer and what to explain
 * instead. The server decides every request on its own (server/auth.ts,
 * server/roles.ts); this only saves someone a click that would be refused.
 */

import { useQuery } from '@tanstack/react-query'

import { q } from './api'
import type { Deployment, Member } from './data/types'

export type RoleLabel = Member['role']

/** The asker's role, once the shell has loaded. */
export function useRole(): RoleLabel | null {
  return useQuery(q.shell()).data?.user.role ?? null
}

const VIEWER = 'Your role is viewer: it can look, not change. An owner of the team can make you a member.'
const DEVELOPER = 'Your role is developer: it deploys previews. Production moves when a commit is merged to the production branch, or when a member moves it.'

/** Whether `role` may change projects themselves (their repository, their settings, their name, a new one): members and owners. */
export function changesProjects(role: RoleLabel | null) {
  return role !== 'Viewer' && role !== 'Developer'
}

/** What someone who can't is told in place of the controls. */
export function membersOnly(role: RoleLabel | null, what: string) {
  return `Your role is ${role === 'Developer' ? 'developer' : 'viewer'}: ${what} is a member's to do. An owner of the team can make you one.`
}

/** Why someone with `role` can't take `action` on a deployment, or null if they can. */
export function cantDo(role: RoleLabel | null, action: 'promote' | 'rollback' | 'redeploy' | 'cancel' | 'delete', d: Pick<Deployment, 'target'>): string | null {
  if (role === 'Viewer') return VIEWER
  if (role !== 'Developer') return null
  // A preview is a developer's to build again, stop or delete; anything that is or becomes production isn't.
  return (action === 'redeploy' || action === 'cancel' || action === 'delete') && d.target === 'preview' ? null : DEVELOPER
}
