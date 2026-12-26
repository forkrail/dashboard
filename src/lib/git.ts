/*
 * Small things the pages that connect repositories share.
 */

/**
 * The `state` sent with someone to GitHub's install page from the New project
 * page, so they come back to it. Not a project's name: those have no underscore.
 */
export const NEW_PROJECT = '_new'

/**
 * Why a Git branch's name won't do, or null: git's rules near enough
 * (crates/cli/src/connect.rs, `check_branch`).
 */
export function branchProblem(branch: string): string | null {
  if (!branch) return null
  const bad =
    new TextEncoder().encode(branch).length > 255 ||
    branch.startsWith('/') ||
    branch.endsWith('/') ||
    branch.includes('..') ||
    branch.includes('//') ||
    /[\u0000-\u001f\u007f ~^:?*[\\]/.test(branch)
  return bad ? 'Not a branch name git allows: no spaces, ~ ^ : ? * [ \\ or .., and no / at either end.' : null
}

/** Names no project takes: as `<name>.<base>` they'd stand for the install's own addresses. */
export const RESERVED_PROJECT_NAMES: readonly string[] = ['www', 'api', 'app', 'docs', 'dashboard', 'admin', 'status', 'mail', 'storage']

/**
 * Why a project's name won't do, or null: 1-40 of a-z, 0-9 and -, not starting
 * or ending with a dash (crates/cli/src/deploy.rs, `check_project`), and nothing
 * that reads like another address. `taken` holds the other projects' ids and
 * the names they were renamed to: a rename's display name follows the same rules.
 */
export function projectNameProblem(name: string, taken: string[]): string | null {
  if (!name) return null
  if (!/^[a-z0-9-]{1,40}$/.test(name) || name.startsWith('-') || name.endsWith('-')) return 'Lowercase letters, digits and dashes, up to 40, not starting or ending with a dash.'
  if (/-[0-9a-f]{8}$/.test(name)) return "It ends like a deployment's id (a dash and 8 hex digits), so its address could be another project's deployment."
  if (name.includes('-git-')) return "It holds -git-, which a branch's address has (<project>-git-<branch>), so it could be another project's branch."
  if (RESERVED_PROJECT_NAMES.includes(name)) return `${name} is kept for the install's own addresses.`
  if (taken.includes(name)) return `A project named ${name} exists already.`
  return null
}
