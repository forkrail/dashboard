/*
 * The dashboard's changes go through forkrail's control function
 * (crates/control, deploy/install/control.yaml), never straight to AWS: this
 * server's role may only read, and invoke that one function. It does a fixed
 * list of things with the CLI's own code, under a role this server doesn't have.
 *
 * Env var values pass through here on their way in and are never logged,
 * returned or kept.
 */

import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda'
import type { CacheOp } from '../lib/next.ts'

import { HOME_REGION, credentials } from './aws.ts'
import type { ProtectionOp } from './protection.ts'
import type { RetentionOp } from '../lib/retention.ts'
import type { SpendOp } from '../lib/spend.ts'
import type { DbOp } from '../lib/databases.ts'
import type { EdgeConfigOp } from '../lib/edge-config.ts'
import type { FilesOp } from '../lib/files.ts'
import type { DrainsOp } from '../lib/drains.ts'
import type { UpgradeOp } from '../lib/updates.ts'
import type { QueuesOp, WorkflowsOp } from '../lib/jobs.ts'
import type { Role } from './accounts.ts'

const FUNCTION = process.env.FORKRAIL_CONTROL_FUNCTION ?? 'forkrail-control'

/**
 * Never retried: a redeploy whose answer was lost may still have published,
 * and a second one would publish again. A publish can wait for another of the
 * same project, so the answer may take minutes.
 */
const lambda = new LambdaClient({ region: HOME_REGION, credentials, maxAttempts: 1, requestHandler: { requestTimeout: 14 * 60_000 } })

export type Target = 'production' | 'preview'
/** Where an env var applies: a deployment's target, or Development, which no deployment uses (`forkrail env pull`). */
export type EnvTarget = Target | 'development'

/** What the function does, as it reads it (crates/control/src/main.rs). */
export type ControlRequest =
  | { action: 'promote'; id: string; preview_env?: 'refuse' | 'keep' | 'republish' }
  | { action: 'rollback'; project: string; to?: string }
  | { action: 'redeploy'; id: string; production?: boolean; no_cache?: boolean; skip_domain?: boolean }
  | { action: 'upload_url'; project: string; sha256: string; bytes: number }
  | {
      action: 'deploy'
      project: string
      production?: boolean
      upload: { sha256: string; files: number; bytes: number }
      git?: { repo: string; branch: string; sha: string; message: string; full_sha?: string; author?: string }
      memory?: number
      /** Concurrent compute, under the key control reads (vercel.json's). */
      fluid?: boolean
      skip_domain?: boolean
      same_source?: boolean
      no_cache?: boolean
    }
  | { action: 'build_cancel'; id: string }
  | {
      action: 'settings'
      project: string
      memory_mb?: number | null
      max_duration_s?: number | null
      /** Concurrent compute, under the key control reads (vercel.json's). */
      fluid?: boolean | null
      /** With concurrent compute on, requests per worker (2-50), null the router's default: applied at once to the deployments running concurrent compute (crates/cli/src/project.rs). Answered with `max_inflight` by a control function that knows it. */
      max_inflight?: number | null
      framework?: string | null
      /** Build and Output Settings (crates/cli/src/build_settings.rs): a command or folder ("" runs no command), null for the framework's own. Answered with them by a control function that knows them. */
      build_command?: string | null
      output_directory?: string | null
      install_command?: string | null
      auto_assign_domains?: boolean | null
      /** Skew protection (crates/cli/src/skew.rs), applied at once: null max age is the default, null threshold none. */
      skew_protection?: boolean
      skew_max_age_s?: number | null
      skew_threshold?: string | null
      skew_allowed_domains?: string[]
      /** Environments the routers keep ready per region for production (crates/cli/src/warm.rs): 0 none, `'auto'` as many as its busiest moment of the last day, null the default. Applied at once. */
      keep_warm?: number | 'auto' | null
      /** Web Analytics (crates/cli/src/web_analytics.rs): the routers collect within seconds, no redeploy. */
      analytics?: boolean
      /** The regions its functions run in from the next deployment (crates/cli/src/regions.rs), by AWS's or Vercel's names; null for none: where production runs, the home region for a new project. Answered with `regions` and `home_region`. */
      regions?: string[] | null
    }
  /** Every region functions may run in, whether it has a router, and what functions there still need (crates/cli/src/regions.rs `views`). */
  | { action: 'regions' }
  /**
   * With `branch`, for that Git branch's previews, and no targets: a control
   * function from before branches finds none and refuses, rather than change
   * Preview's own values.
   */
  | { action: 'env_set'; project: string; values: Record<string, string>; targets?: EnvTarget[]; branch?: string }
  | { action: 'env_remove'; project: string; key: string; targets?: EnvTarget[]; branch?: string }
  /** Development's values, and only the names of production's and previews' (crates/cli/src/env.rs, `pull`); with `branch` (no target), the names its previews get. */
  | { action: 'env_pull'; project: string; target?: EnvTarget; branch?: string }
  | { action: 'source_list'; id: string }
  | { action: 'source_file'; id: string; path: string }
  | { action: 'git_repos'; query?: string; fresh?: boolean }
  | { action: 'git_folders'; repo: string; branch?: string }
  | { action: 'git_connect'; project: string; repo: string; branch?: string; root?: string; workspace?: boolean }
  | { action: 'git_disconnect'; project: string }
  | {
      action: 'project_create'
      project: string
      repo: string
      branch?: string
      root?: string
      /** Builds of `root` get the rest of the repository too (crates/cli/src/connect.rs `GitLink::workspace`). */
      workspace?: boolean
      env?: Record<string, string>
      framework?: string
      /** Build and Output Settings; null or absent for the framework's own. */
      build_command?: string | null
      output_directory?: string | null
      install_command?: string | null
    }
  | { action: 'project_new'; project: string; template?: string }
  | { action: 'project_delete'; project: string }
  /**
   * A new name to show the project by. Only that changes: its id stays in its
   * addresses, its stored keys and its functions. The id as `name` clears it.
   * Answers `Renamed`.
   */
  | { action: 'project_rename'; project: string; name: string }
  | { action: 'remove'; id: string }
  | { action: 'git_push'; project: string; repo_id: number; branch: string; sha: string; before?: string; pusher?: string; pusher_role: Role | 'none' }
  | { action: 'git_branch_deleted'; project: string; repo_id: number; branch: string }
  | { action: 'git_pull_request'; project: string; repo_id: number; number: number; branch: string }
  | ({ action: 'redirects'; project: string } & RedirectsOp)
  | ({ action: 'routes'; project: string } & RoutesOp)
  | ({ action: 'domains' } & DomainsOp)
  | ({ action: 'protection' } & ProtectionOp)
  | ({ action: 'schedules' } & SchedulesOp)
  | ({ action: 'firewall'; project?: string } & FirewallOp)
  | ({ action: 'deploy_hooks' } & DeployHooksOp)
  /** A deploy hook called: sent only by its public address (server/deploy-hooks.ts), with no role, as a push is. */
  | { action: 'deploy_hook'; project: string; id: string; secret: string; no_cache: boolean }
  /** How long deployments are kept, and restoring a deleted one (crates/cli/src/retention.rs). */
  | ({ action: 'retention' } & RetentionOp)
  /** A project's response cache: its latest purges, or a purge by tag (crates/cli/src/purge.rs `CacheOp`). */
  | ({ action: 'cache' } & CacheOp)
  /** Spend protection: the install's budget, projects' own, pauses and resumes (crates/cli/src/spend.rs `SpendOp`); an owner's but `get`. */
  | ({ action: 'spend' } & SpendOp)
  /** Databases at providers in the install's own accounts there, and connecting projects to them (crates/cli/src/databases.rs `DbOp`). */
  | ({ action: 'databases' } & DbOp)
  /** Edge Config stores (crates/cli/src/edge_config.rs): anyone looks; changes, read tokens and connections are a member's. */
  | ({ action: 'edge_config' } & EdgeConfigOp)
  /** Files stores (crates/cli/src/files.rs): anyone looks into one; changes, tokens, connections, uploads and deletes are a member's. */
  | ({ action: 'files' } & FilesOp)
  /** A project's drains: list, make, change, test, delete (crates/cli/src/drains.rs `DrainsOp`); a member's but `list` and `tested`. */
  | ({ action: 'drains' } & DrainsOp)
  /** An upgrade, a going back, a try again or a look for a newer release, handed to the install's upgrader (crates/cli/src/install/upgrade.rs); an owner's only. Answers `{ started, op }`: what it does shows in state/upgrade.json. */
  | ({ action: 'upgrade' } & UpgradeOp)
  /** A topic's messages given up on, or some of them sent again (crates/cli/src/queues.rs `QueuesOp`); looking is anyone's. */
  | ({ action: 'queues' } & QueuesOp)
  /** Cancel a workflow run or run it again, on the deployment it ran on (crates/cli/src/workflows.rs `WorkflowsOp`); a member's. */
  | ({ action: 'workflows' } & WorkflowsOp)

/**
 * What may be asked of a project's deploy hooks (crates/cli/src/deploy_hooks.rs).
 * `list` answers `DeployHookList`, `create` `DeployHookCreated` (its secret, this
 * once), `remove` `{ project, id, removed }`. At most 5 a project, and only once
 * it's connected to a repository.
 */
export type DeployHooksOp =
  | { op: 'list'; project: string }
  | { op: 'create'; project: string; name: string; branch?: string }
  | { op: 'remove'; project: string; id: string }

/** A deploy hook as the control function shows it: never its secret's hash. `created` is RFC 3339. */
export type DeployHookView = { id: string; name: string; branch: string; created: string; created_by: string }
export type DeployHookList = { project: string; connected: boolean; production_branch: string | null; hooks: DeployHookView[] }
/** A new hook, its secret (shown once, kept nowhere) and its address, which the dashboard fills in from its own origin. */
export type DeployHookCreated = { hook: DeployHookView; secret: string; url: string | null }
/** What a hook's call answers: the deployment it started (as a push's), or why its branch was skipped. */
export type DeployHookStarted = { id: string; project: string; target: string; urls: string[]; building: true } | { project: string; skipped: string }

/**
 * What may be asked of a project's firewall, or the install's without `project`
 * (crates/cli/src/firewall.rs). Changes are Vercel's PATCH actions
 * (`rules.insert`, `rules.update`, `rules.remove`, `rules.priority`,
 * `rules.active`, `ip.insert`, `ip.update`, `ip.remove`, `firewallEnabled`,
 * `lists.set`, `lists.remove`), staged as a draft until `publish`. Attack mode,
 * system bypasses and the install's pause apply at once; they answer the
 * `mitigations` view.
 */
export type FirewallOp =
  | { op: 'get'; version?: string }
  | { op: 'versions' }
  | { op: 'change'; changes: { action: string; id?: string; value?: unknown }[] }
  | { op: 'replace'; config: unknown }
  | { op: 'diff'; from?: string; to?: string }
  | { op: 'publish'; version?: string }
  | { op: 'restore'; version: string }
  | { op: 'discard' }
  | {
      op: 'test'
      url: string
      method?: string
      headers?: Record<string, string>
      ip?: string
      country?: string
      asn?: number
      environment?: string
      version?: string
    }
  | { op: 'mitigations' }
  | { op: 'attack_mode'; duration?: '1h' | '6h' | '24h'; off?: boolean }
  | { op: 'system_bypass_add'; source_ip: string; domain?: string; note?: string }
  | { op: 'limits'; connections?: number; requests?: number; block_s?: number; reset?: boolean }
  | { op: 'default_rules'; on: boolean } // lib/default-rules.ts: the project's as a whole
  | { op: 'default_rule'; id: string; on: boolean }
  | { op: 'system_bypass_remove'; id: string }
  | { op: 'pause' }
  | { op: 'resume' }

/**
 * What may be asked of a project's schedules (crates/cli/src/schedules.rs):
 * list them, run one now (whatever its state), turn one or all on or off (no
 * `key`: "Enable all" also turns each one back on), or write them again from
 * production. `list` answers a `ScheduleList`, `run` `{ project, key, run }`,
 * `enable` and `disable` the list, `sync` `{ project, written, deleted, schedules }`.
 */
export type SchedulesOp =
  | { op: 'list'; project: string }
  | { op: 'run'; project: string; key: string }
  | { op: 'enable'; project: string; key?: string }
  | { op: 'disable'; project: string; key?: string }
  | { op: 'sync'; project: string }

/** What Run now answers: the run's id, which its request's log line carries (`schedule_run`). */
export type ScheduleStarted = { project: string; key: string; run: string }

/** A bulk redirect, as the control function takes and gives it (crates/common/src/rules/bulk.rs). */
export type BulkRedirect = { source: string; destination: string; statusCode: number; caseSensitive?: boolean; preserveQueryParams?: boolean }

/** Where a routing rule goes in the list. */
export type RulePosition = { placement: 'start' | 'end' } | { placement: 'before' | 'after'; id: string } | { placement: 'at'; index: number }

/** What may be asked of a project's own redirects (crates/cli/src/project_routing.rs). */
export type RedirectsOp =
  | { op: 'list'; version?: string; query?: string; offset?: number; limit?: number }
  | { op: 'versions' }
  | { op: 'add'; redirects: BulkRedirect[] }
  | { op: 'remove'; sources: string[] }
  | { op: 'import'; name: string; text: string; replace?: boolean }
  | { op: 'export'; version?: string }
  | { op: 'publish'; version?: string }
  | { op: 'restore'; version: string }
  | { op: 'discard' }
  | { op: 'test'; url: string; version?: string }

/** And of its routing rules. A rule's shape: { name, description?, enabled?, srcSyntax?, route }. */
export type RoutesOp =
  | { op: 'list'; version?: string }
  | { op: 'versions' }
  | { op: 'add'; rule: unknown; position?: RulePosition }
  | { op: 'update'; id: string; rule: unknown }
  | { op: 'remove'; ids: string[] }
  | { op: 'enable'; id: string; enabled: boolean }
  | { op: 'move'; id: string; position: RulePosition }
  | { op: 'replace'; rules: unknown[] }
  | { op: 'publish'; version?: string }
  | { op: 'restore'; version: string }
  | { op: 'discard' }
  | { op: 'test'; url: string; method?: string; headers?: Record<string, string>; version?: string }

/** Where a redirecting domain sends every request, path and query kept (crates/common/src/routes.rs, `DomainRedirect`). */
export type DomainRedirect = { to: string; status: number }

/**
 * What may be asked of the install's custom domains (crates/cli/src/domains.rs).
 * In `update`, an absent field is left as it is and null clears it; a redirect
 * clears the branch and a branch the redirect, and both null serve production.
 */
export type DomainsOp =
  | { op: 'list'; project?: string }
  | { op: 'inspect'; domain: string }
  | { op: 'add'; domain: string; project: string; redirect?: DomainRedirect; branch?: string }
  | { op: 'remove'; domain: string }
  | { op: 'update'; domain: string; redirect?: DomainRedirect | null; branch?: string | null }
  | { op: 'check'; domain: string }

/**
 * A DNS record a domain needs at its provider. `name` is relative to the
 * registered domain (`@` for itself). `serve` points it here; `certificate` lets
 * its certificate be issued before that, which a wildcard can't do without.
 */
export type DnsRecord = { type: 'A' | 'CNAME'; fqdn: string; name: string; value: string; purpose: 'serve' | 'certificate'; required: boolean }

/**
 * A custom domain's certificate as the issuing router last saw it:
 * `state/certs/<domain>/status.json` (crates/common/src/domains.rs). Times are RFC 3339.
 */
export type CertStatus = {
  state: 'issued' | 'pending' | 'invalid' | 'renewal_failed'
  /** How Let's Encrypt is told the domain is ours: the way used, or to be used; none while no way works. */
  method?: 'cloudflare' | 'delegated' | 'http'
  checked_at: string
  next_check_at?: string
  /** How often the router looks, in seconds: it rewrites the file only when something changes, when asked, or every 10 minutes (hourly once issued). */
  every_s?: number
  not_after?: string
  not_before?: string
  /** Why the last try failed, or why none could be made, in words for the domain's owner. */
  error?: string
  /** What the domain's own nameservers said at that look. */
  dns?: { points_here?: boolean; cname?: string; addresses?: string[]; delegated?: boolean; cloudflare?: boolean }
}

/** How a domain stands, as the control function answers `inspect`, `add`, `update`, `check` and `remove` (crates/cli/src/domains.rs, `View`). */
export type DomainView = {
  name: string
  project: string
  added_at?: string
  added_by?: string
  redirect?: DomainRedirect
  branch?: string
  checked_at?: string
  /** The deployment it serves now: none for a redirect, or a branch with no ready preview. */
  serves?: string
  certificate?: CertStatus
  has_certificate: boolean
  records: DnsRecord[]
}

/** The requests that change something at someone's asking. */
export type ActRequest = Exclude<
  ControlRequest,
  { action: 'source_list' | 'source_file' | 'git_repos' | 'git_folders' | 'git_push' | 'git_branch_deleted' | 'git_pull_request' | 'upload_url' | 'deploy' | 'project_create' | 'project_new' | 'project_delete' | 'deploy_hook' }
>

/** How something was asked for: a button here, or the person's terminal through the API (`api-v1.ts`). */
export type AskedVia = 'dashboard' | 'cli'

/** What a rename answers: the project's id, the name it's shown by now, and the one before. */
export type Renamed = { project: string; name: string; previous: string }

/** What deleting a project took out of the install (crates/cli/src/project.rs `Deleted`). */
export type DeletedProject = {
  project: string
  deployments: number
  canceled: string[]
  hosts: number
  domains: string[]
  functions: string[]
  env_vars: number
  schedules: boolean
  files: number
}

export type ControlResult<T = unknown> = { ok: true; result: T } | { ok: false; error: string; code?: string; keys?: string[] }

/** What a change answers: the deployment it made or now serves, and where it applies. */
export type Changed = {
  /** A new deployment (a redeploy, a promote that published again), or the one promoted. */
  id?: string
  /** `instant` or `republished`, for a promote. */
  kind?: string
  production?: string
  urls?: string[]
  live?: boolean
  /** A redeploy building in the builder, not published yet. */
  building?: boolean
}

export type ActResult = { ok: true; result: Changed } | { ok: false; error: string; code?: string; keys?: string[] }

/**
 * Development only, never read on Lambda: a command that answers one request
 * from stdin (`target/debug/forkrail-control --once`), in place of the function
 * on AWS, for trying a change to it before it's released.
 */
const LOCAL = process.env.AWS_LAMBDA_FUNCTION_NAME ? undefined : process.env.FORKRAIL_CONTROL_CMD

async function local(command: string, payload: string): Promise<string> {
  const { spawn } = await import('node:child_process')
  return new Promise((resolve, reject) => {
    const child = spawn(command, ['--once'], { stdio: ['pipe', 'pipe', 'inherit'] })
    let out = ''
    child.stdout.on('data', (chunk) => (out += chunk))
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${command} --once exited ${code}`))))
    child.stdin.end(payload)
  })
}

/**
 * Hand the control function something to do without waiting for it (Lambda's
 * asynchronous invoke): for a push, whose build is started after GitHub has its
 * answer. What it did is in its own log, and in the deployment it makes.
 */
export async function controlLater(request: ControlRequest, actor: string): Promise<void> {
  const payload = JSON.stringify({ ...request, actor })
  if (LOCAL) {
    void local(LOCAL, payload).then(
      (text) => console.log(`control (local): ${text.trim().slice(0, 500)}`),
      (e) => console.error(`control (local): ${(e as Error).message}`),
    )
    return
  }
  await lambda.send(new InvokeCommand({ FunctionName: FUNCTION, InvocationType: 'Event', Payload: new TextEncoder().encode(payload) }))
}

/**
 * Ask the control function to do something, as `actor`. Expected refusals come
 * back as `ok: false`. `role` is the asker's role in the team: this server has
 * checked it already, and the function checks it again (a function from before
 * roles were sent ignores it). `via` null sends none: nobody in the team asked
 * (a deploy hook, as a push).
 */
export async function control<T = unknown>(request: ControlRequest, actor: string, via: AskedVia | null = 'dashboard', role?: string): Promise<ControlResult<T>> {
  const payload = JSON.stringify({ ...request, actor, ...(via ? { via } : {}), ...(role ? { role } : {}) })
  if (LOCAL) return JSON.parse(await local(LOCAL, payload)) as ControlResult<T>
  const out = await lambda.send(new InvokeCommand({ FunctionName: FUNCTION, Payload: new TextEncoder().encode(payload) }))
  const text = out.Payload ? new TextDecoder().decode(out.Payload) : ''
  if (out.FunctionError) {
    let message = text
    try {
      message = (JSON.parse(text) as { errorMessage?: string }).errorMessage ?? text
    } catch {
      /* not JSON: show it as it came */
    }
    return { ok: false, error: `The control function failed: ${message.slice(0, 500)}` }
  }
  return JSON.parse(text) as ControlResult<T>
}
