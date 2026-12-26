/*
 * What a developer may ask of the control function. The other roles need no
 * rule of their own: a viewer changes nothing, and a member or an owner may ask
 * for anything here (`auth.ts` ranks them).
 *
 * A developer deploys previews, from a terminal or by pushing,
 * and change previews' env vars. Production is not theirs to move by hand: it
 * moves when a commit reaches the production branch, and who may merge there is
 * GitHub's to say (branch protection). So a push is never checked against
 * anyone's role, and everything that would touch production from the dashboard
 * or the CLI is refused here.
 *
 * The control function makes the same check again from the role sent with each
 * request (crates/control/src/main.rs, `allowed`): change one, change both.
 */

import type { ControlRequest, Target } from './control.ts'
import { looksOnly } from '../lib/retention.ts'
import { DB_LOOKS } from '../lib/databases.ts'
import { EDGE_CONFIG_LOOKS } from '../lib/edge-config.ts'
import { FILES_LOOKS } from '../lib/files.ts'
import { DRAINS_LOOKS } from '../lib/drains.ts'

/** What may be asked of a project's redirects and routing rules that only looks: anyone's. */
export const LOOKING_OPS: readonly string[] = ['list', 'versions', 'export', 'test']

/** What may be asked of the custom domains that only looks: anyone's. */
export const DOMAIN_LOOKING_OPS: readonly string[] = ['list', 'inspect']

/** What may be asked of a project's schedules that only looks: anyone's. */
export const SCHEDULE_LOOKING_OPS: readonly string[] = ['list']

/** What may be asked of a firewall that only looks: anyone's. */
export const FIREWALL_LOOKING_OPS: readonly string[] = ['get', 'versions', 'diff', 'test', 'mitigations']

/** What may be asked of a project's deploy hooks that only looks: anyone's. */
export const DEPLOY_HOOK_LOOKING_OPS: readonly string[] = ['list']

export const PRODUCTION_BY_MERGE =
  'Your role is developer: it deploys previews. Production moves when a commit is merged to the production branch, or when a member moves it.'
export const A_MEMBERS = "Your role is developer: it deploys previews and changes their env vars. This is a member's to change."
const PRODUCTION_ENV = "Your role is developer: it changes previews' env vars. Production's are a member's to change."
const DOMAINS_MEMBERS = "Your role is developer: it deploys previews. Domains are a member's to change."
const FIREWALL_MEMBERS = "Your role is developer: it deploys previews. The firewall stands in front of production too, so it's a member's to change."
const SCHEDULES_MEMBERS = "Your role is developer: it deploys previews. Schedules run on production, so they're a member's to run or change."
const CACHE_MEMBERS = "Your role is developer: it deploys previews. Purging the cache is a member's."
const RETENTION_MEMBERS = "Your role is developer: it deploys previews. How long deployments are kept is a member's to change."
const DATABASES_MEMBERS = "Your role is developer: it deploys previews. Databases are production's too, so they're a member's to change."
const EDGE_CONFIG_MEMBERS = "Your role is developer: it deploys previews. Edge Config is read by production too, so it's a member's to change."
const FILES_MEMBERS = "Your role is developer: it deploys previews. Files stores are production's too, so they're a member's to change."
const DRAINS_MEMBERS = "Your role is developer: it deploys previews. Drains send production's logs too, so they're a member's to change."
export const SPEND_OWNERS = "What the install may spend, and pausing or resuming projects for it, is an owner's to change."

const JOBS_MEMBERS = "Your role is developer: it deploys previews. Sending queue messages again and cancelling or rerunning workflow runs reach production's deployments too, so they're a member's."

/** Upgrading forkrail, going back and checking for a newer release (the control function's words). */
export const UPGRADE_OWNERS = "Upgrading forkrail, or going back, is an owner's to do."

/**
 * Why a developer may not ask for `request`, or null if they may. `targetOf`
 * says whether a deployment is production's or a preview (null if there's no
 * such deployment), for the two requests that depend on it.
 */
export async function developerRefusal(request: ControlRequest, targetOf: (id: string) => Promise<Target | null>): Promise<string | null> {
  switch (request.action) {
    case 'source_list':
    case 'source_file':
    case 'upload_url':
    case 'regions':
      return null
    case 'deploy':
      return request.production || request.skip_domain ? PRODUCTION_BY_MERGE : null
    case 'redeploy':
      // Made again as it was unless asked for production: a production deployment's is production.
      return request.production || (await targetOf(request.id)) !== 'preview' ? PRODUCTION_BY_MERGE : null
    case 'build_cancel':
    case 'remove':
      // A preview; never a production deployment.
      return (await targetOf(request.id)) !== 'preview' ? PRODUCTION_BY_MERGE : null
    case 'env_set':
    case 'env_remove':
      // A branch's are previews' (no targets).
      return request.targets?.includes('production') ? PRODUCTION_ENV : null
    case 'env_pull':
      // Development's values and every environment's names: a developer sets and reads both.
      return null
    case 'promote':
    case 'rollback':
      return PRODUCTION_BY_MERGE
    case 'redirects':
    case 'routes':
      // Looking and testing are anyone's; a change reaches every deployment, production's too.
      return LOOKING_OPS.includes(request.op) ? null : A_MEMBERS
    case 'domains':
      // Looking is anyone's, and asking for a domain to be looked at again changes nothing it serves.
      return DOMAIN_LOOKING_OPS.includes(request.op) || request.op === 'check' ? null : DOMAINS_MEMBERS
    case 'protection':
      // Anyone may look; who may open the deployments is a member's to change.
      return request.op === 'get' || request.op === 'share_revoke' ? null : A_MEMBERS
    case 'schedules':
      // Anyone may look; running one or turning them on and off acts on production.
      return SCHEDULE_LOOKING_OPS.includes(request.op) ? null : SCHEDULES_MEMBERS
    case 'firewall':
      // Anyone may look and test; the firewall stands in front of production too.
      return FIREWALL_LOOKING_OPS.includes(request.op) ? null : FIREWALL_MEMBERS
    case 'deploy_hooks':
      // Anyone may look; a hook deploys its branch, the production branch too, for whoever holds it.
      return DEPLOY_HOOK_LOOKING_OPS.includes(request.op) ? null : A_MEMBERS
    case 'drains':
      // Anyone may look; a drain receives production's requests and lines too.
      return DRAINS_LOOKS.includes(request.op) ? null : DRAINS_MEMBERS
    case 'cache':
      // Anyone sees the latest purges; a purge reaches production's pages too.
      return request.op === 'list' ? null : CACHE_MEMBERS
    case 'project_rename':
      // The name everyone in the team sees it by: a member's, as its other settings are.
      return A_MEMBERS
    case 'spend':
      // Anyone may look; budgets, pauses and resumes are an owner's (the control function checks too).
      return request.op === 'get' ? null : SPEND_OWNERS
    case 'databases':
      // Anyone may look at the databases; a connection string, a link or a change is a member's.
      return DB_LOOKS.includes(request.op) ? null : DATABASES_MEMBERS
    case 'edge_config':
      // Anyone may look; a store is read by production too.
      return EDGE_CONFIG_LOOKS.includes(request.op) ? null : EDGE_CONFIG_MEMBERS
    case 'files':
      // Anyone may look into a store; the rest is a member's.
      return FILES_LOOKS.includes(request.op) ? null : FILES_MEMBERS
    case 'upgrade':
      // Which release of forkrail runs is an owner's (the control function checks too).
      return UPGRADE_OWNERS
    case 'queues':
      // Anyone may look at the messages given up on; sending them again delivers to production's consumers too.
      return request.op === 'gave_up' ? null : JOBS_MEMBERS
    case 'workflows':
      // Cancelling a run or running it again acts on the deployment it ran on, production's too.
      return JOBS_MEMBERS
    case 'retention':
      // Anyone may look and see a dry run; a deleted preview back is a developer's, as deleting one is.
      if (looksOnly(request)) return null
      if (request.op === 'restore') return (await targetOf(request.id)) !== 'preview' ? PRODUCTION_BY_MERGE : null
      return RETENTION_MEMBERS
    default:
      return A_MEMBERS
  }
}
