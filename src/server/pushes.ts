/*
 * What GitHub's webhook tells of a connected repository (routes/api.github.
 * webhook.ts, which has checked that GitHub signed it), handed on to the
 * control function for every project connected to that repository:
 *
 * - a push: a deployment of the pushed commit;
 * - a branch deleted: its previews and its `<project>-git-<branch>` host go;
 * - a pull request opened: it gets the project's comment.
 *
 * This server only says which projects. The control function asks GitHub
 * itself, checks each project really is connected to that repository, and does
 * the work.
 */

import { roleOfGithub } from './accounts.ts'
import type { Role } from './accounts.ts'
import { controlLater } from './control.ts'
import { installOwners } from './github.ts'
import { connectedTo } from './state.ts'

type Repository = { id?: number; full_name?: string }

/** The parts of GitHub's `push` event that are read. */
export type PushEvent = {
  ref?: string
  /** The commit the branch was at before; all zeros for a new branch. */
  before?: string
  /** The commit the branch is at now; all zeros when it was deleted. */
  after?: string
  deleted?: boolean
  repository?: Repository
  sender?: { login?: string; id?: number }
  pusher?: { name?: string }
}

/** The parts of GitHub's `delete` event that are read: a branch or a tag that's gone. */
export type DeleteEvent = { ref?: string; ref_type?: string; repository?: Repository; sender?: { login?: string } }

/** The parts of GitHub's `pull_request` event that are read. */
export type PullRequestEvent = {
  action?: string
  number?: number
  pull_request?: { head?: { ref?: string; repo?: { id?: number } | null } }
  repository?: Repository
  sender?: { login?: string }
}

const SHA = /^[0-9a-f]{40}$/

/** GitHub's id of the repository an event is about, and its name for the answer. */
function repositoryOf(event: { repository?: Repository }, what: string) {
  const id = event.repository?.id
  if (typeof id !== 'number' || !Number.isSafeInteger(id)) throw new Error(`not a ${what} event as GitHub sends them`)
  return { repoId: id, repo: event.repository?.full_name ?? 'this repository' }
}

/** The role in the team of the GitHub account that pushed (`sender`, by its id), or `none`. */
async function pusherRole(githubId: number | undefined): Promise<Role | 'none'> {
  if (typeof githubId !== 'number' || !Number.isSafeInteger(githubId)) return 'none'
  const owner = (await installOwners()).some((o) => o.id === githubId)
  return (await roleOfGithub(githubId, owner)) ?? 'none'
}

/** Start a deployment of what was pushed for every project connected to the repository; what was done, for GitHub's delivery log. */
export async function pushed(event: PushEvent): Promise<string> {
  const branch = event.ref?.startsWith('refs/heads/') ? event.ref.slice('refs/heads/'.length) : null
  if (!branch) return 'not a push to a branch: nothing to deploy'
  // Its previews go at the `delete` event, which GitHub sends for every deleted branch.
  if (event.deleted || !event.after || /^0+$/.test(event.after)) return `${branch} was deleted: nothing to deploy`
  const sha = event.after
  if (!SHA.test(sha)) throw new Error('not a push event as GitHub sends them')
  const { repoId, repo } = repositoryOf(event, 'push')
  const projects = await connectedTo(repoId)
  if (!projects.length) return `no project is connected to ${repo}`
  const pusher = event.sender?.login ?? event.pusher?.name
  const before = event.before && SHA.test(event.before) && !/^0+$/.test(event.before) ? event.before : undefined
  // Who pushed, as the team knows them: write access to the repository is anyone's GitHub gives
  // it to, and a project whose code acts with an AWS role, private egress or forkrail's own role
  // builds only a member's or an owner's push (crates/cli/src/connect.rs `push_refused`).
  const pusher_role = await pusherRole(event.sender?.id)
  await Promise.all(projects.map((project) => controlLater({ action: 'git_push', project, repo_id: repoId, branch, sha, before, pusher, pusher_role }, pusher ?? 'github')))
  return `${repo} ${branch} at ${sha.slice(0, 7)}: deploying ${projects.join(', ')}`
}

/** A branch was deleted: every project connected to the repository drops that branch's previews. */
export async function deleted(event: DeleteEvent): Promise<string> {
  if (event.ref_type !== 'branch' || !event.ref) return 'not a branch: nothing to remove'
  const { repoId, repo } = repositoryOf(event, 'delete')
  const projects = await connectedTo(repoId)
  if (!projects.length) return `no project is connected to ${repo}`
  const branch = event.ref
  await Promise.all(projects.map((project) => controlLater({ action: 'git_branch_deleted', project, repo_id: repoId, branch }, event.sender?.login ?? 'github')))
  return `${repo} ${branch} was deleted: removing its previews of ${projects.join(', ')}`
}

/** A pull request was opened, or opened again: every project connected to the repository comments on it. */
export async function pullRequest(event: PullRequestEvent): Promise<string> {
  if (event.action !== 'opened' && event.action !== 'reopened') return `pull request ${event.action ?? 'event'}: nothing to do`
  const { repoId, repo } = repositoryOf(event, 'pull_request')
  const number = event.number
  const branch = event.pull_request?.head?.ref
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || !branch) throw new Error('not a pull_request event as GitHub sends them')
  // From a fork: its commits are never built here, so there is nothing to say.
  if (event.pull_request?.head?.repo?.id !== repoId) return `pull request ${number} comes from another repository: nothing to do`
  const projects = await connectedTo(repoId)
  if (!projects.length) return `no project is connected to ${repo}`
  await Promise.all(projects.map((project) => controlLater({ action: 'git_pull_request', project, repo_id: repoId, number, branch }, event.sender?.login ?? 'github')))
  return `${repo} pull request ${number}: commenting for ${projects.join(', ')}`
}
