/*
 * The install's API, for the forkrail CLI of someone signed in with `forkrail
 * login` (crates/cli/src/api.rs). It's how a person deploys without AWS
 * credentials: they hold a token (`tokens.ts`), and everything they ask is
 * checked against their role here, exactly as the dashboard's buttons are, and
 * done by the same control function under their name.
 *
 * Every request carries the token in `Authorization: Bearer`; cookies count for
 * nothing here. Only the two steps of signing in are open: beginning a login,
 * and a terminal asking whether its login was approved.
 *
 * A deploy is three requests. The CLI zips the project and asks where to put
 * it (`POST uploads`): the control function signs an address in S3 that takes
 * that one zip and nothing else, and the CLI uploads straight to it, so the
 * source never passes through this server. Then `POST deployments` starts its
 * build in the install's builder, and the CLI follows the build's log
 * (`GET deployments/<id>/log`) as the dashboard's page does.
 *
 * `forkrail domains …` sends its op to `POST domains`: the same request for a
 * look (asked again if the dashboard couldn't be reached) and for a change
 * (asked once). `forkrail schedules …` does the same with `POST schedules`.
 *
 * `forkrail env …` lists names (`GET projects/<name>/env`), sets and removes
 * values (`POST projects/<name>/env`) and pulls them (`POST
 * projects/<name>/env/pull`): Development's values come back, production's and
 * previews' never do, only their names. A Git branch's previews' own values
 * (`--git-branch`) come as `branch` with no target, which a dashboard from
 * before branches refuses for want of one. `forkrail project NAME` reads and
 * changes the function settings (`projects/<name>/settings`); a project's IAM
 * role and egress stay the administrator's, with AWS credentials.
 *
 * `forkrail deploy-hooks …` lists a project's deploy hooks (`GET
 * projects/<name>/deploy-hooks`) and makes or removes one (`POST`, with `op`):
 * a new hook's secret comes back this once, with its address on this dashboard.
 *
 * `forkrail retention …` and `forkrail restore ID` send their op to `POST
 * retention`: anyone looks and sees a dry run; a project's policy is a
 * member's, the install's default and a sweep of every project an owner's, a
 * deleted preview back a developer's too. `forkrail project NAME
 * --auto-assign-domains` and `--skew-protection` (and its max age, threshold and
 * allowed domains) go with the settings, which `skew` answers with.
 *
 * `forkrail queues …` and `forkrail workflows …` send their op to `POST jobs`
 * (crates/cli/src/jobs.rs `JobsOp`), answered as the Workflows page is
 * (`jobs.ts`): anyone looks; sending messages given up on again, cancelling a
 * run and running it again are a member's.
 *
 * `forkrail spend …` sends its op to `POST spend` (crates/cli/src/spend.rs):
 * anyone looks; a budget, a project kept running at the install's budget, a
 * pause or a resume is an owner's. The answer is the settings after it.
 *
 * `forkrail db …` sends its op to `POST databases/op` (crates/cli/src/databases.rs):
 * anyone looks; a database made, renamed, deleted, connected or disconnected,
 * its connection string, or a provider account linked is a member's.
 *
 * `forkrail edge-config …` sends its op to `POST edge-config/op`; Vercel's own
 * Edge Config REST API is answered under `edge-config` too (`edgeConfigRoute`).
 * `forkrail files …` sends its op to `POST files/op` (crates/cli/src/files.rs).
 * Anyone looks; a change, a token, a connection, an upload or a delete is a
 * member's.
 *
 * `forkrail drains …` sends its op to `POST projects/<name>/drains`
 * (crates/cli/src/drains.rs): anyone lists them, with each one's last day of
 * deliveries, and follows a test; making, changing, testing or deleting one is
 * a member's. A new drain's signing secret comes back this once.
 *
 * A renamed project keeps its id in every address; a terminal may name it
 * either way, in `projects/<name>/…` as in a request's `project`, and is
 * answered with its id. `POST projects/<name>/rename` (`{ name }`; the id as
 * the name gives the original back) renames one: a member's, as the settings
 * are. Listings and settings carry `display_name` for a renamed one.
 *
 * `forkrail logs` reads a project's requests and its app's output through
 * `POST projects/<name>/logs/query`: one of the CLI's own queries, by name
 * (`log-queries.ts`). A POST only because its parameters don't fit an address.
 *
 * Answers are JSON. A refusal is `{ error, code? }` with a status that says
 * whose fault: 401 sign in again, 403 your role, 404 no such thing, 409 and 422
 * the thing asked can't be done as things stand.
 *
 * Roles are the dashboard's: a viewer reads, a developer also deploys previews
 * (never production: `roles.ts`), a member anything here.
 */

import { allows, bearer, forgetToken, tooLittle, type Role, type TerminalAccount } from './auth.ts'
import { checkDomainsOp, DOMAIN_LOOKS } from '../lib/domains.ts'
import { DB_LOOKS, type DbOp, checkDbOp } from '../lib/databases.ts'
import { EDGE_CONFIG_LOOKS, type EdgeConfigDetail, type EdgeConfigOp, type EdgeConfigStore, type Items, checkEdgeConfigOp } from '../lib/edge-config.ts'
import { FILES_LOOKS, type FilesOp, checkFilesOp } from '../lib/files.ts'
import { checkDrainsOp, DRAINS_LOOKS } from '../lib/drains.ts'
import { branchProblem, projectNameProblem } from '../lib/git.ts'
import { isPreset, PRESETS } from '../lib/presets.ts'
import { checkSchedulesOp, SCHEDULE_LOOKS } from '../lib/schedules.ts'
import { checkJobsOp, JOBS_LOOKS } from '../lib/jobs.ts'
import { CACHE_LOOKS, KEEP_WARM, checkCacheOp, isKeepWarm } from '../lib/next.ts'
import { checkSkewChange, type SkewChange } from '../lib/skew.ts'
import { awsRegions, functionRegion, FUNCTION_REGIONS } from '../lib/regions.ts'
import { MAX_INFLIGHT } from '../lib/concurrency.ts'
import { buildSettingProblem } from '../lib/build-settings.ts'
import { checkRetentionOp, installWide, looksOnly } from '../lib/retention.ts'
import { SPEND_LOOKS, checkSpendOp } from '../lib/spend.ts'
import { checkDeployHooksOp, deployHookUrl } from '../lib/notify.ts'
import { control, type ControlRequest, type ControlResult, type DeployHookCreated, type DeployHookList, type Renamed } from './control.ts'
import { developerRefusal, FIREWALL_LOOKING_OPS } from './roles.ts'
import * as st from './state.ts'
import * as tokens from './tokens.ts'

class Refusal extends Error {
  status: number
  code?: string
  extra?: Record<string, unknown>
  constructor(status: number, message: string, code?: string, extra?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.code = code
    this.extra = extra
  }
}

const MAX_BODY = 64 * 1024
/** A log query names up to 10,000 request ids. */
const MAX_QUERY_BODY = 1024 * 1024
const PROJECT = /^[a-z0-9-]{1,40}$/
const DEPLOYMENT = /^[0-9a-f]{8}$/
const SHA256 = /^[0-9a-f]{64}$/
/** A source's zip at most (crates/cli/src/remote.rs). */
const MAX_ZIP_BYTES = 2 ** 30

function answer(status: number, body: unknown) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
}

/** Where this dashboard is, as the asker reached it: for the links it hands a terminal. */
function origin(request: Request) {
  const url = new URL(request.url)
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? url.host
  const proto = process.env.AWS_LAMBDA_FUNCTION_NAME ? 'https' : (request.headers.get('x-forwarded-proto') ?? url.protocol.replace(':', ''))
  return `${proto}://${host}`
}

async function body(request: Request, max = MAX_BODY): Promise<Record<string, unknown>> {
  const refuse = () => new Refusal(413, `at most ${max / 1024} KB a request`)
  if (Number(request.headers.get('content-length') ?? 0) > max) throw refuse()
  const text = await request.text()
  if (text.length > max) throw refuse()
  if (!text) return {}
  try {
    const parsed: unknown = JSON.parse(text)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
  } catch {
    /* refused below */
  }
  throw new Refusal(400, 'the body must be a JSON object')
}

/* ── checking what was sent ──────────────────────────────────── */

function matching(value: unknown, pattern: RegExp, what: string): string {
  if (typeof value !== 'string' || !pattern.test(value)) throw new Refusal(400, `not a valid ${what}`)
  return value
}

function flag(value: unknown, what: string): boolean {
  if (value === undefined || value === null) return false
  if (typeof value !== 'boolean') throw new Refusal(400, `${what}: true or false`)
  return value
}

function whole(value: unknown, min: number, max: number, what: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new Refusal(400, `${what}: a whole number from ${min} to ${max}`)
  return value
}

/** A line of text someone's git wrote: one line, cut to `max`. */
function line(value: unknown, max: number): string {
  return typeof value === 'string' ? value.split('\n')[0].replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, max) : ''
}

/** The commit a folder was at, as its CLI read it: shown beside the deployment, trusted for nothing. */
function commit(value: unknown) {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'object') throw new Refusal(400, 'git: an object')
  const g = value as Record<string, unknown>
  const repo = line(g.repo, 200)
  const sha = line(g.sha, 40)
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) || !/^[0-9a-f]{4,40}$/.test(sha)) throw new Refusal(400, 'git: a repository (owner/name) and a commit')
  const full = line(g.full_sha, 64)
  const author = line(g.author, 100)
  return { repo, branch: line(g.branch, 255) || 'HEAD', sha, message: line(g.message, 300), ...(/^[0-9a-f]{40,64}$/.test(full) ? { full_sha: full } : {}), ...(author ? { author } : {}) }
}

/**
 * The id of the project a terminal named: its id, or the name it was renamed
 * to. A name that's neither is passed on as it is, for the request to answer
 * as it does for any project that isn't there (a 404, or a deploy making it).
 */
async function projectId(value: unknown): Promise<string> {
  const name = matching(value, PROJECT, 'project name')
  return (await st.resolveProject(name)) ?? name
}

/** A body's `project`, when it names one, by its id. */
async function withProjectId(b: Record<string, unknown>): Promise<Record<string, unknown>> {
  return typeof b.project === 'string' && PROJECT.test(b.project) ? { ...b, project: await projectId(b.project) } : b
}

/* ── who is asking ───────────────────────────────────────────── */

type Asker = { account: TerminalAccount; token: string }

async function asker(request: Request, min: Role): Promise<Asker> {
  let found
  try {
    found = await bearer(request)
  } catch (e) {
    console.error(`api: tokens: ${(e as Error).message}`)
    throw new Refusal(503, "the dashboard can't reach its database right now; try again in a moment")
  }
  if (!found) throw new Refusal(401, 'not signed in, or this login has ended: run `forkrail login`', 'sign_in')
  if (!allows(found.account.role, min)) throw new Refusal(403, tooLittle(found.account.role, min), 'role')
  return { account: found.account, token: found.token }
}

/**
 * Ask the control function as the person, from their terminal. Its refusals
 * come back as 422s in its own words. A developer's request is first held to
 * what a developer may ask (roles.ts): previews, never production.
 */
async function ask<T>(request: ControlRequest, who: Asker): Promise<T> {
  if (who.account.role === 'developer') {
    const refusal = await developerRefusal(request, async (id) => (await st.freshRecord(id))?.target ?? null)
    if (refusal) throw new Refusal(403, refusal, 'role')
  }
  let result: ControlResult<T>
  try {
    result = await control<T>(request, who.account.login, 'cli', who.account.role)
  } finally {
    st.refresh()
  }
  if (result.ok) return result.result
  if (result.code === 'preview_env_differs') throw new Refusal(409, result.error, result.code, { keys: result.keys ?? [] })
  if (result.code === 'role') throw new Refusal(403, result.error, result.code)
  throw new Refusal(422, result.error, result.code)
}

/* ── signing in ──────────────────────────────────────────────── */

async function beginLogin(request: Request) {
  const b = await body(request)
  const { deviceCode, userCode } = await tokens.startLogin(tokens.cleanName(b.name), request.headers.get('x-real-ip'))
  return answer(200, {
    device_code: deviceCode,
    user_code: userCode,
    verify_url: `${origin(request)}/cli/login?code=${userCode}`,
    interval: 2,
    expires_in: tokens.LOGIN_SECONDS,
  })
}

async function claimLogin(request: Request) {
  const b = await body(request)
  const code = typeof b.device_code === 'string' && /^[\w-]{20,100}$/.test(b.device_code) ? b.device_code : null
  if (!code) throw new Refusal(400, 'device_code: what `login` answered')
  const claim = await tokens.claimLogin(code, request.headers.get('x-real-ip'))
  switch (claim.state) {
    case 'waiting':
      return answer(202, { pending: true })
    case 'denied':
      throw new Refusal(403, 'the login was refused in the dashboard', 'denied')
    case 'expired':
      throw new Refusal(410, 'the login took too long, or was used already: run `forkrail login` again', 'expired')
    case 'approved':
      forgetToken(claim.token)
      return answer(200, { token: claim.token, user: { login: claim.account.login, name: claim.account.name ?? claim.account.login, role: claim.account.role }, team: claim.team })
  }
}

/* ── reading ─────────────────────────────────────────────────── */

/** A host's URL as the CLI prints it: https, except under `.test`, which resolves nowhere and has no certificate. */
const url = (host: string) => `${host === 'test' || host.endsWith('.test') ? 'http' : 'https'}://${host}`

async function listProjects() {
  // In the order S3 lists their files, which is the order `forkrail ls` has always printed.
  const key = (name: string) => Buffer.from(`${name}.json`)
  const projects = (await st.projectListings()).sort((a, b) => Buffer.compare(key(a.name), key(b.name)))
  return answer(200, {
    projects: projects.map((p) => ({ name: p.name, ...(p.title ? { display_name: p.title } : {}), production: p.production, deployments: p.deployments.length, url: p.production ? url(p.host) : null })),
  })
}

async function listDeployments(project: string) {
  const p = (await st.projectListings()).find((x) => x.name === project)
  if (!p) throw new Refusal(404, `no project ${project}`)
  return answer(200, {
    project: p.name,
    production: p.production,
    deployments: p.deployments.map((d) => ({ id: d.id, target: d.target, status: d.status, created: d.created, version: d.version, url: url(d.host), production: p.production === d.id })),
  })
}

async function record(id: string) {
  const r = await st.freshRecord(id)
  if (!r) throw new Refusal(404, `no deployment ${id}`)
  return r
}

async function showDeployment(id: string) {
  const [r, serving] = await Promise.all([record(id), st.servingHosts(id)])
  return answer(200, { record: r, status: st.statusNow(r), serving, urls: (r.hosts ?? []).map(url) })
}

/** A page of a deployment's build log, with how the deployment stands: what a terminal following it needs each time it asks. */
async function buildLog(id: string, request: Request) {
  const after = Number(new URL(request.url).searchParams.get('after') ?? 0)
  if (!Number.isInteger(after) || after < 0) throw new Refusal(400, 'after: a line number')
  const [{ buildLog: page }, r] = await Promise.all([import('./builds.ts'), record(id)])
  const log = await page(id, after)
  return answer(200, {
    ...log,
    deployment: { id: r.id, project: r.project, target: r.target, status: st.statusNow(r), urls: (r.hosts ?? []).map(url), error: r.error ?? null, building_at: r.building_at ?? null, ended_at: r.ended_at ?? null, has_log: !!r.log },
  })
}

/** One of `forkrail logs`' queries, by name (log-queries.ts): the project's requests and its app's output. */
async function logQuery(project: string, request: Request) {
  const b = await body(request, MAX_QUERY_BODY)
  const logs = await import('./log-queries.ts')
  try {
    return answer(200, { rows: await logs.run(project, b.query, b.params) })
  } catch (e) {
    if (e instanceof logs.BadQuery) throw new Refusal(400, e.message)
    console.error(`api: logs for ${project}: ${(e as Error).message}`)
    throw new Refusal(503, 'the log store didn’t answer; try again in a moment')
  }
}

/* ── deploying and changing ──────────────────────────────────── */

async function uploadAddress(request: Request, who: Asker) {
  const b = await body(request)
  const result = await ask<{ exists: boolean; url?: string; headers?: [string, string][] }>(
    { action: 'upload_url', project: await projectId(b.project), sha256: matching(b.sha256, SHA256, 'SHA-256'), bytes: whole(b.bytes, 1, MAX_ZIP_BYTES, 'bytes') },
    who,
  )
  return answer(200, result)
}

type Started = { id: string; project: string; target: string; urls: string[]; building?: boolean }

async function deploy(request: Request, who: Asker) {
  const b = await body(request)
  const project = await projectId(b.project)
  const upload = (b.upload && typeof b.upload === 'object' ? b.upload : {}) as Record<string, unknown>
  const concurrent = concurrentOf(b)
  const started = await ask<Started>(
    {
      action: 'deploy',
      project,
      production: flag(b.production, 'production'),
      upload: { sha256: matching(upload.sha256, SHA256, 'SHA-256'), files: whole(upload.files, 1, 100_000, 'upload.files'), bytes: whole(upload.bytes, 0, MAX_ZIP_BYTES, 'upload.bytes') },
      git: commit(b.git),
      ...(b.memory === undefined || b.memory === null ? {} : { memory: whole(b.memory, 128, 10_240, 'memory') }),
      // Concurrent compute, which control reads as `fluid`.
      ...(concurrent === undefined || concurrent === null ? {} : { fluid: flag(concurrent, 'concurrent') }),
      skip_domain: flag(b.skip_domain, 'skip_domain'),
      same_source: flag(b.same_source, 'same_source'),
      no_cache: flag(b.no_cache, 'no_cache'),
    },
    who,
  )
  return answer(200, { ...started, dashboard: `${origin(request)}/projects/${started.project}/deployments/${started.id}` })
}

async function promote(id: string, request: Request, who: Asker) {
  const b = await body(request)
  const mode = (['refuse', 'keep', 'republish'] as const).find((m) => m === (b.preview_env ?? 'refuse'))
  if (!mode) throw new Refusal(400, 'preview_env: refuse, keep or republish')
  return answer(200, await ask({ action: 'promote', id, preview_env: mode }, who))
}

async function redeploy(id: string, request: Request, who: Asker) {
  const b = await body(request)
  const started = await ask<Started>({ action: 'redeploy', id, production: flag(b.production, 'production'), no_cache: flag(b.no_cache, 'no_cache'), skip_domain: flag(b.skip_domain, 'skip_domain') }, who)
  return answer(200, { ...started, dashboard: `${origin(request)}/projects/${started.project}/deployments/${started.id}` })
}

/** What may be asked of a project's redirects or rules; the control function checks the rest. */
const SET_OPS = {
  redirects: ['list', 'versions', 'add', 'remove', 'import', 'export', 'publish', 'restore', 'discard', 'test'],
  routes: ['list', 'versions', 'add', 'update', 'remove', 'enable', 'move', 'replace', 'publish', 'restore', 'discard', 'test'],
}
/** An import's file at most: what one call to the control function carries. */
const MAX_SET_BODY = 5 * 1024 * 1024

/** `forkrail redirects …` and `forkrail routes …`: one op on a project's own set. */
async function projectSet(project: string, set: 'redirects' | 'routes', request: Request, who: Asker) {
  const b = await body(request, MAX_SET_BODY)
  if (typeof b.op !== 'string' || !SET_OPS[set].includes(b.op)) throw new Refusal(400, `op: one of ${SET_OPS[set].join(', ')}`)
  return answer(200, await ask({ ...b, action: set, project } as ControlRequest, who))
}

/**
 * `forkrail domains …`: one op on the install's custom domains. A viewer looks;
 * a developer may also ask for a domain to be checked again (`ask` holds them
 * to that), and the rest is a member's. The control function checks again.
 */
async function domains(request: Request, who: Asker) {
  let op
  try {
    op = checkDomainsOp(await withProjectId(await body(request)))
  } catch (e) {
    if (e instanceof Refusal) throw e
    throw new Refusal(400, (e as Error).message)
  }
  if (!DOMAIN_LOOKS.includes(op.op) && !allows(who.account.role, 'developer')) throw new Refusal(403, tooLittle(who.account.role, 'developer'), 'role')
  return answer(200, await ask({ ...op, action: 'domains' }, who))
}

/**
 * `forkrail protection …`: one op on a project's deployment protection. Anyone
 * looks; a developer may take a share link back; the rest is a member's
 * (`ask` holds a developer to that, and the control function checks again).
 */
async function protectionOp(request: Request, who: Asker) {
  const b = await withProjectId(await body(request))
  const ops = ['get', 'update', 'bypass_add', 'bypass_remove', 'share_revoke', 'default']
  if (typeof b.op !== 'string' || !ops.includes(b.op)) throw new Refusal(400, `op: one of ${ops.join(', ')}`)
  if (b.op !== 'default') matching(b.project, PROJECT, 'project name')
  if (b.op === 'bypass_add' || b.op === 'bypass_remove') matching(b.hash, SHA256, 'secret hash')
  if (b.op === 'default' && who.account.role !== 'owner') throw new Refusal(403, tooLittle(who.account.role, 'owner'), 'role')
  // The body names the op; the action is always this route's.
  return answer(200, await ask({ ...(b as any), action: 'protection' }, who))
}

/**
 * `forkrail schedules …`: one op on a project's schedules. Anyone looks; running
 * one, turning them on or off and writing them again act on production, so
 * they're a member's (`ask` holds a developer to looking too, and the control
 * function checks again).
 */
async function schedules(request: Request, who: Asker) {
  let op
  try {
    op = checkSchedulesOp(await withProjectId(await body(request)))
  } catch (e) {
    if (e instanceof Refusal) throw e
    throw new Refusal(400, (e as Error).message)
  }
  if (!SCHEDULE_LOOKS.includes(op.op) && !allows(who.account.role, 'member')) throw new Refusal(403, tooLittle(who.account.role, 'member'), 'role')
  return answer(200, await ask({ ...op, action: 'schedules' }, who))
}

/**
 * `forkrail cache …`: one op on a project's response cache (crates/cli/src/purge.rs
 * `CacheOp`). Anyone sees the latest purges; a purge is a member's, as from the
 * dashboard (`cacheOp` in lib/api.ts).
 */
async function cache(request: Request, who: Asker) {
  let op
  try {
    op = checkCacheOp(await withProjectId(await body(request)))
  } catch (e) {
    if (e instanceof Refusal) throw e
    throw new Refusal(400, (e as Error).message)
  }
  if (!CACHE_LOOKS.includes(op.op) && !allows(who.account.role, 'member')) throw new Refusal(403, tooLittle(who.account.role, 'member'), 'role')
  return answer(200, await ask({ ...op, action: 'cache' }, who))
}

/**
 * `forkrail firewall …`: one op on a project's firewall, or the install's
 * without `project`. Anyone looks and tests; changes are a member's (`ask`
 * holds a developer to looking), and the install's an owner's. The control
 * function checks both again.
 */
async function firewallOp(request: Request, who: Asker) {
  const b = await withProjectId(await body(request, MAX_SET_BODY))
  const ops = [
    'get',
    'versions',
    'change',
    'replace',
    'diff',
    'publish',
    'restore',
    'discard',
    'test',
    'mitigations',
    'attack_mode',
    'system_bypass_add',
    'system_bypass_remove',
    'pause',
    'resume',
    'limits',
    'default_rules',
    'default_rule',
  ]
  if (typeof b.op !== 'string' || !ops.includes(b.op)) throw new Refusal(400, `op: one of ${ops.join(', ')}`)
  if (b.project !== undefined && b.project !== null) matching(b.project, PROJECT, 'project name')
  else if (!FIREWALL_LOOKING_OPS.includes(b.op) && who.account.role !== 'owner') throw new Refusal(403, tooLittle(who.account.role, 'owner'), 'role')
  return answer(200, await ask({ ...(b as any), action: 'firewall' }, who))
}

/* ── deploy hooks ────────────────────────────────────────────── */

/** `forkrail deploy-hooks ls`: anyone sees a project's hooks (never their secrets). */
async function deployHooksList(project: string, who: Asker) {
  return answer(200, await ask<DeployHookList>({ action: 'deploy_hooks', op: 'list', project }, who))
}

/**
 * `forkrail deploy-hooks add|rm`: a member's (`ask` holds a developer back, and
 * the control function checks again). A new hook's address is on this dashboard.
 */
async function deployHooksChange(project: string, request: Request, who: Asker) {
  let op
  try {
    op = checkDeployHooksOp({ ...(await body(request)), project })
  } catch (e) {
    if (e instanceof Refusal) throw e
    throw new Refusal(400, (e as Error).message)
  }
  if (op.op === 'list') throw new Refusal(400, 'op: create or remove')
  const result = await ask<DeployHookCreated | Record<string, unknown>>({ ...op, action: 'deploy_hooks' }, who)
  if (op.op === 'create' && 'secret' in result && typeof result.secret === 'string') return answer(200, { ...result, url: deployHookUrl(origin(request), project, result.secret) })
  return answer(200, result)
}

/* ── drains ──────────────────────────────────────────────────── */

/**
 * `forkrail drains …`: one op on a project's drains (crates/cli/src/drains.rs). Anyone looks, the
 * list with each drain's last day of deliveries; the rest is a member's (`ask` holds a developer
 * back, and the control function checks again). A new drain's secret is in the answer, once.
 */
async function drainsChange(project: string, request: Request, who: Asker) {
  let op
  try {
    op = checkDrainsOp({ ...(await body(request, 16 * 1024)), project })
  } catch (e) {
    if (e instanceof Refusal) throw e
    throw new Refusal(400, (e as Error).message)
  }
  if (!DRAINS_LOOKS.includes(op.op) && !allows(who.account.role, 'member')) throw new Refusal(403, tooLittle(who.account.role, 'member'), 'role')
  try {
    if (op.op === 'list') return answer(200, await (await import('./drains.ts')).listDrains(project, who.account.login, 'cli', who.account.role))
    return answer(200, await ask({ ...op, action: 'drains' }, who))
  } catch (e) {
    const message = (e as Error).message
    if (/^there's no project/.test(message)) throw new Refusal(404, message, 'not_found')
    throw e instanceof Refusal ? e : new Refusal(422, message)
  }
}

/* ── env vars and project settings ───────────────────────────── */

const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,255}$/
/** 64 KB of variables, escaped as JSON, with room to spare (the control function counts the bytes). */
const MAX_ENV_BODY = 256 * 1024
const ENV_TARGETS = ['production', 'preview', 'development'] as const
type EnvTarget = (typeof ENV_TARGETS)[number]

function envTargets(value: unknown): EnvTarget[] {
  const list = Array.isArray(value) ? value : []
  const targets = ENV_TARGETS.filter((t) => list.includes(t))
  if (!targets.length || targets.length !== list.length) throw new Refusal(400, `targets: one or more of ${ENV_TARGETS.join(', ')}`)
  return targets
}

/**
 * A request's Git branch, for that branch's previews' own values; undefined
 * without one. A branch's are Preview's alone: `targets` (or `target`) may be
 * left out or name preview only.
 */
function envBranch(b: Record<string, unknown>, field: 'targets' | 'target'): string | undefined {
  if (b.branch === undefined || b.branch === null) return undefined
  if (typeof b.branch !== 'string' || !b.branch || branchProblem(b.branch)) throw new Refusal(400, `branch: ${branchProblem(String(b.branch ?? '')) ?? 'a Git branch'}`)
  const named = b[field]
  const previewOnly = named === undefined || named === 'preview' || (Array.isArray(named) && named.length === 1 && named[0] === 'preview')
  if (!previewOnly) throw new Refusal(400, 'only preview variables can be for a Git branch')
  return b.branch
}

/** `forkrail env ls`: anyone sees the names. */
async function envList(project: string) {
  const env = await st.envNamesOf(project)
  if (!env) throw new Refusal(404, `no project ${project}`)
  return answer(200, { project, env })
}

/**
 * `forkrail env add|rm`: values go to the control function and are never sent
 * back or logged. A developer's stay off production (`ask`, then the control
 * function again).
 */
async function envChange(project: string, request: Request, who: Asker) {
  const b = await body(request, MAX_ENV_BODY)
  const branch = envBranch(b, 'targets')
  // A branch's go with no targets, so that a control function from before branches refuses them.
  const scope = branch ? { branch } : { targets: envTargets(b.targets) }
  if (b.op === 'set') {
    const entries = Object.entries((b.values && typeof b.values === 'object' ? b.values : {}) as Record<string, unknown>)
    if (!entries.length || entries.length > 200) throw new Refusal(400, 'values: between 1 and 200 variables at once')
    for (const [k, v] of entries) {
      matching(k, ENV_KEY, 'variable name')
      if (typeof v !== 'string' || !v || v.length > 65_536) throw new Refusal(400, `${k}: a value of 1 to 65,536 characters`)
    }
    return answer(200, await ask({ action: 'env_set', project, values: Object.fromEntries(entries) as Record<string, string>, ...scope }, who))
  }
  if (b.op === 'remove') return answer(200, await ask({ action: 'env_remove', project, key: matching(b.key, ENV_KEY, 'variable name'), ...scope }, who))
  throw new Refusal(400, 'op: set or remove')
}

/** `forkrail env pull|run`: a developer's or a member's (a viewer sees names only). */
async function envPull(project: string, request: Request, who: Asker) {
  const b = await body(request)
  const branch = envBranch(b, 'target')
  if (branch) return answer(200, await ask({ action: 'env_pull', project, branch }, who))
  const target = b.target
  if (typeof target !== 'string' || !(ENV_TARGETS as readonly string[]).includes(target)) throw new Refusal(400, `target: one of ${ENV_TARGETS.join(', ')}`)
  return answer(200, await ask({ action: 'env_pull', project, target: target as EnvTarget }, who))
}

async function settingsOf(project: string) {
  const settings = await st.projectSettings(project)
  if (!settings) throw new Refusal(404, `no project ${project}`)
  return answer(200, settings)
}

/** Concurrent compute as a request gives it: `concurrent`, or `fluid`, its name before (and what CLIs send). Absent: undefined. */
function concurrentOf(b: Record<string, unknown>) {
  if ('concurrent' in b && 'fluid' in b && b.concurrent !== b.fluid) throw new Refusal(400, 'concurrent and fluid differ: send one')
  return 'concurrent' in b ? b.concurrent : 'fluid' in b ? b.fluid : undefined
}

/** A setting's new value: present as null for the default, absent to leave it. */
function setting(b: Record<string, unknown>, key: string, min: number, max: number) {
  if (!(key in b)) return undefined
  const v = b[key]
  if (v === null) return null
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new Refusal(400, `${key}: from ${min} to ${max}, or null for the default`)
  return v
}

/** `forkrail project NAME --memory …`: a member's; answered with the settings as they are now. */
async function saveSettings(project: string, request: Request, who: Asker) {
  const b = await body(request)
  const concurrent = concurrentOf(b)
  if (concurrent !== undefined && concurrent !== null && typeof concurrent !== 'boolean') throw new Refusal(400, 'concurrent: true, false, or null for the default')
  const framework = 'framework' in b ? b.framework : undefined
  if (framework !== undefined && framework !== null && (typeof framework !== 'string' || !isPreset(framework))) {
    throw new Refusal(400, `framework: one of ${PRESETS.map((p) => p.slug).join(', ')}, or null to find it from the project's files`)
  }
  // Build and Output Settings, by the control function's names: text ("" runs nothing), or null for the framework's own.
  const build: { build_command?: string | null; install_command?: string | null; output_directory?: string | null } = {}
  for (const [name, key] of [['build_command', 'buildCommand'], ['install_command', 'installCommand'], ['output_directory', 'outputDirectory']] as const) {
    if (!(name in b)) continue
    const v = b[name]
    if (v !== null && typeof v !== 'string') throw new Refusal(400, `${name}: text, or null for the framework's own`)
    const problem = buildSettingProblem(key, v)
    if (problem) throw new Refusal(400, `${name}: ${problem.replace(/^[^:]*: /, '')}`)
    build[name] = v === null ? null : v.trim()
  }
  const auto = 'auto_assign_domains' in b ? b.auto_assign_domains : undefined
  if (auto !== undefined && auto !== null && typeof auto !== 'boolean') throw new Refusal(400, 'auto_assign_domains: true, false, or null for the default (true)')
  // Skew protection, as the CLI sends it (crates/cli/src/api.rs `project_settings`).
  let skew: SkewChange
  try {
    skew = checkSkewChange({
      enabled: 'skew_protection' in b ? b.skew_protection : undefined,
      maxAgeS: 'skew_max_age_s' in b ? b.skew_max_age_s : undefined,
      threshold: 'skew_threshold' in b ? b.skew_threshold : undefined,
      allowedDomains: 'skew_allowed_domains' in b ? b.skew_allowed_domains : undefined,
    })
  } catch (e) {
    throw new Refusal(400, (e as Error).message)
  }
  // Keep-warm, as the CLI sends it (crates/cli/src/api.rs): environments per region, 0 for none, "auto", null for the default.
  const keepWarm = 'keep_warm' in b ? b.keep_warm : undefined
  if (keepWarm !== undefined && keepWarm !== null && !isKeepWarm(keepWarm)) {
    throw new Refusal(400, `keep_warm: from 0 to ${KEEP_WARM.MAX}, "auto", or null for the default (${KEEP_WARM.DEFAULT})`)
  }
  // Web Analytics, as the CLI sends it (crates/cli/src/api.rs): on or off.
  const analytics = 'analytics' in b ? b.analytics : undefined
  if (analytics !== undefined && typeof analytics !== 'boolean') throw new Refusal(400, 'analytics: true or false')
  // Function regions, as the CLI sends them: names (AWS's or Vercel's), or null for none (where production runs).
  const regions = 'regions' in b ? b.regions : undefined
  if (regions !== undefined && regions !== null) {
    const names = Array.isArray(regions) && regions.every((r) => typeof r === 'string') ? (regions as string[]) : null
    const unknown = names?.find((r) => !functionRegion(r))
    if (!names || !names.length || unknown !== undefined) {
      throw new Refusal(400, `regions: ${unknown !== undefined ? `${JSON.stringify(unknown)} isn't a region functions can run in; ` : ''}a list of ${FUNCTION_REGIONS.map((r) => `${r.region} (${r.vercel})`).join(', ')}, or null for the default`)
    }
  }
  const change = {
    memory_mb: setting(b, 'memory_mb', 128, 10_240),
    max_duration_s: setting(b, 'max_duration_s', 1, 900),
    // Control reads concurrent compute as `fluid`.
    fluid: concurrent as boolean | null | undefined,
    max_inflight: setting(b, 'max_inflight', MAX_INFLIGHT.MIN, MAX_INFLIGHT.MAX),
    framework: framework as string | null | undefined,
    ...build,
    auto_assign_domains: auto as boolean | null | undefined,
    ...skew,
    ...(keepWarm !== undefined ? { keep_warm: keepWarm } : {}),
    ...(analytics !== undefined ? { analytics } : {}),
    ...(regions !== undefined ? { regions: regions === null ? null : awsRegions(regions as string[]) } : {}),
  }
  const answer = await ask<Record<string, unknown> | null>({ action: 'settings', project, ...change }, who)
  // A control function from before requests per instance ignores them, and answers without them.
  if (change.max_inflight !== undefined && !(answer && typeof answer === 'object' && 'max_inflight' in answer)) {
    throw new Refusal(422, "this install's control function is older than requests per worker, so they didn't change: release forkrail's backend first")
  }
  if (Object.keys(build).length && !(answer && typeof answer === 'object' && 'build_command' in answer)) {
    throw new Refusal(422, "this install's control function is older than build settings, so they didn't change: release forkrail's backend first")
  }
  return settingsOf(project)
}

/**
 * `forkrail retention …` and `forkrail restore ID`: one op. Looking and dry
 * runs are anyone's; changes a member's (`ask` holds a developer to restoring
 * previews), the install's an owner's. The control function checks again.
 */
async function retention(request: Request, who: Asker) {
  let op
  try {
    op = checkRetentionOp(await body(request))
  } catch (e) {
    throw new Refusal(400, (e as Error).message)
  }
  if (!looksOnly(op)) {
    if (installWide(op) && who.account.role !== 'owner') throw new Refusal(403, tooLittle(who.account.role, 'owner'), 'role')
    const least = op.op === 'restore' ? 'developer' : 'member'
    if (!allows(who.account.role, least)) throw new Refusal(403, tooLittle(who.account.role, least), 'role')
  }
  return answer(200, await ask({ ...op, action: 'retention' }, who))
}

/**
 * `forkrail spend …`: one op. Looking is anyone's; every change an owner's (the
 * control function checks again). The routers' own ops (`paused`, `month_end`)
 * never come from a person.
 */
async function spend(request: Request, who: Asker) {
  let op
  try {
    op = checkSpendOp(await body(request))
  } catch (e) {
    throw new Refusal(400, (e as Error).message)
  }
  if (!SPEND_LOOKS.includes(op.op) && who.account.role !== 'owner') throw new Refusal(403, tooLittle(who.account.role, 'owner'), 'role')
  return answer(200, await ask({ ...op, action: 'spend' }, who))
}

/**
 * `forkrail db …`: one op on the databases and linked provider accounts. Looking
 * is anyone's; the rest a member's (the control function checks again). A
 * renamed project may be named either way.
 */
async function databases(request: Request, who: Asker) {
  let op: DbOp
  try {
    op = checkDbOp(await withProjectId(await body(request, 16 * 1024)))
  } catch (e) {
    if (e instanceof Refusal) throw e
    throw new Refusal(400, (e as Error).message)
  }
  if (!DB_LOOKS.includes(op.op) && !allows(who.account.role, 'member')) throw new Refusal(403, tooLittle(who.account.role, 'member'), 'role')
  try {
    return answer(200, await ask({ ...op, action: 'databases' }, who))
  } catch (e) {
    if (e instanceof Refusal && e.status === 422 && /^there's no database/.test(e.message)) throw new Refusal(404, e.message, 'not_found')
    throw e
  }
}

/**
 * `forkrail queues …` and `forkrail workflows …`: one op on a project's queue
 * topics or workflow runs. Anyone looks; the rest reach production's
 * deployments too, so they're a member's (the control function checks again).
 */
async function jobs(request: Request, who: Asker) {
  let op
  try {
    op = checkJobsOp(await withProjectId(await body(request)))
  } catch (e) {
    if (e instanceof Refusal) throw e
    throw new Refusal(400, (e as Error).message)
  }
  if (!JOBS_LOOKS.includes(op.op) && !allows(who.account.role, 'member')) throw new Refusal(403, tooLittle(who.account.role, 'member'), 'role')
  let result
  try {
    result = await (await import('./jobs.ts')).answer(op, who.account.login, who.account.role, 'cli')
  } catch (e) {
    const message = (e as Error).message
    if (message === 'Not found') throw new Refusal(404, `${op.project} has no such ${op.op === 'topic' || op.op === 'topics' || op.op === 'resend' ? 'topic' : 'run'}, or no such project`)
    throw new Refusal(422, message)
  }
  return answer(200, result)
}

/** `forkrail curl`: a team member's token for one host, for an hour (protection.ts). */
async function protectionToken(request: Request, who: Asker) {
  const host = matching((await body(request)).host, /^[A-Za-z0-9.-]{1,253}(:\d+)?$/, 'host')
  const { curlToken } = await import('./protection.ts')
  try {
    return answer(200, { token: await curlToken(host, who.account.login) })
  } catch (e) {
    throw new Refusal(404, (e as Error).message)
  }
}

async function rollback(project: string, request: Request, who: Asker) {
  const b = await body(request)
  const to = b.to === undefined || b.to === null ? undefined : matching(b.to, DEPLOYMENT, 'deployment id')
  return answer(200, await ask({ action: 'rollback', project, to }, who))
}

/** `forkrail rm --project NAME`: the name again in `confirm`, as the dashboard asks for it: its id, or the name it was `given` by. */
async function deleteProject(project: string, request: Request, who: Asker, given = project) {
  const b = await body(request)
  if (b.confirm !== project && b.confirm !== given) throw new Refusal(400, `confirm: ${given}, to delete it`)
  const done = await (await import('./live.ts')).deleteProject(project, who.account.login, who.account.role, 'cli')
  if (!done.ok) throw new Refusal(done.code === 'role' ? 403 : 422, done.error, done.code)
  return answer(200, done.deleted)
}

/**
 * A new name to show the project by: a member's (`ask` holds a developer back,
 * and the control function checks the name and the role again). Its id stays:
 * answered with it, the name shown now and the one before.
 */
async function rename(project: string, request: Request, who: Asker) {
  const b = await body(request)
  const name = typeof b.name === 'string' ? b.name.trim() : ''
  if (!name) throw new Refusal(400, 'name: the name to show the project by, or its id for its original one')
  const problem = name === project ? null : projectNameProblem(name, [])
  if (problem) throw new Refusal(400, `name: ${problem}`)
  return answer(200, await ask<Renamed>({ action: 'project_rename', project, name }, who))
}

/* ── Edge Config, in Vercel's shapes ─────────────────────────── */

/*
 * Vercel's Edge Config REST API (https://vercel.com/docs/edge-config/vercel-api),
 * on this dashboard's /api/v1 with a forkrail token: a script written for
 * api.vercel.com/v1/edge-config works here with the address and the token
 * changed. `slug` is a store's name. Anyone reads; a change, a token or a
 * connection is a member's (the control function checks again). Apps read a
 * store from their functions (EDGE_CONFIG), never through here.
 */

const EC_ID = /^ecfg_[a-z0-9]{1,40}$/
const EC_KEY = /^[A-Za-z0-9_-]{1,256}$/
/** A store's whole set of items, as a PATCH or a create can send them. */
const MAX_EC_BODY = 2 * 1024 * 1024

async function edgeConfigAsk<T>(op: EdgeConfigOp, who: Asker): Promise<T> {
  let checked: EdgeConfigOp
  try {
    checked = checkEdgeConfigOp(await withProjectId(op as unknown as Record<string, unknown>))
  } catch (e) {
    if (e instanceof Refusal) throw e
    throw new Refusal(400, (e as Error).message)
  }
  if (!EDGE_CONFIG_LOOKS.includes(checked.op) && !allows(who.account.role, 'member')) throw new Refusal(403, tooLittle(who.account.role, 'member'), 'role')
  try {
    return await ask<T>({ action: 'edge_config', ...checked }, who)
  } catch (e) {
    // The control function's "no such store" is a 404, as Vercel's.
    if (e instanceof Refusal && e.status === 422 && /^there's no Edge Config/.test(e.message)) throw new Refusal(404, e.message, 'not_found')
    throw e
  }
}

/** `forkrail files …`: one op on the install's Files stores (lib/files.ts), as `edgeConfigAsk`. */
async function filesAsk<T>(op: FilesOp, who: Asker): Promise<T> {
  let checked: FilesOp
  try {
    checked = checkFilesOp(await withProjectId(op as unknown as Record<string, unknown>))
  } catch (e) {
    if (e instanceof Refusal) throw e
    throw new Refusal(400, (e as Error).message)
  }
  if (!FILES_LOOKS.includes(checked.op) && !allows(who.account.role, 'member')) throw new Refusal(403, tooLittle(who.account.role, 'member'), 'role')
  try {
    return await ask<T>({ action: 'files', ...checked }, who)
  } catch (e) {
    if (e instanceof Refusal && e.status === 422 && /^there's no Files store/.test(e.message)) throw new Refusal(404, e.message, 'not_found')
    throw e
  }
}

/** A Files op: at most 1,000 file URLs to delete. */
const MAX_FILES_BODY = 1024 * 1024

/** A store as Vercel's API answers it. */
const ecView = (s: EdgeConfigStore) => ({ id: s.id, slug: s.slug, digest: s.digest, sizeInBytes: s.sizeInBytes, itemCount: s.itemCount, createdAt: Date.parse(s.createdAt), updatedAt: Date.parse(s.updatedAt) })

async function edgeConfigRoute(request: Request, parts: string[]): Promise<Response | null> {
  const method = request.method
  if (parts[0] !== 'edge-config') return null
  // `forkrail edge-config …`: one op, as the control function reads it.
  if (parts[1] === 'op' && parts.length === 2 && method === 'POST') {
    const who = await asker(request, 'viewer')
    return answer(200, await edgeConfigAsk((await body(request, MAX_EC_BODY)) as EdgeConfigOp, who))
  }
  const id = parts[1] === undefined ? undefined : matching(parts[1], EC_ID, 'Edge Config id')
  const rest = parts.slice(2)
  const looks = method === 'GET'
  const who = await asker(request, looks ? 'viewer' : 'member')
  if (id === undefined) {
    if (method === 'GET') return answer(200, (await edgeConfigAsk<{ stores: EdgeConfigStore[] }>({ op: 'list' }, who)).stores.map(ecView))
    if (method === 'POST') {
      const b = await body(request, MAX_EC_BODY)
      const made = await edgeConfigAsk<EdgeConfigStore>({ op: 'create', name: String(b.slug ?? b.name ?? ''), ...(b.items ? { items: b.items as Items } : {}) }, who)
      return answer(201, ecView(made))
    }
  } else if (rest.length === 0) {
    if (method === 'GET') return answer(200, ecView(await edgeConfigAsk<EdgeConfigDetail>({ op: 'get', id }, who)))
    if (method === 'PUT' || method === 'PATCH') {
      const b = await body(request)
      return answer(200, ecView(await edgeConfigAsk<EdgeConfigStore>({ op: 'rename', id, name: String(b.slug ?? b.name ?? '') }, who)))
    }
    if (method === 'DELETE') {
      await edgeConfigAsk({ op: 'delete', id }, who)
      return new Response(null, { status: 204 })
    }
  } else if (rest[0] === 'items' && rest.length === 1) {
    if (method === 'GET') {
      const store = await edgeConfigAsk<EdgeConfigDetail>({ op: 'get', id }, who)
      return answer(200, Object.entries(store.items).map(([key, value]) => ({ key, value, edgeConfigId: id, ...(store.descriptions[key] ? { description: store.descriptions[key] } : {}) })))
    }
    if (method === 'PATCH') {
      const b = await body(request, MAX_EC_BODY)
      return answer(200, await edgeConfigAsk({ op: 'patch', id, items: b.items as never }, who))
    }
    if (method === 'PUT') {
      const b = await body(request, MAX_EC_BODY)
      await edgeConfigAsk({ op: 'replace', id, items: b.items as Items }, who)
      return answer(200, { status: 'ok' })
    }
  } else if (rest[0] === 'item' && rest.length === 2 && method === 'GET') {
    const key = matching(rest[1], EC_KEY, 'key')
    const store = await edgeConfigAsk<EdgeConfigDetail>({ op: 'get', id }, who)
    if (!(key in store.items)) throw new Refusal(404, `${id} has no item ${key}`, 'not_found')
    return answer(200, { key, value: store.items[key], edgeConfigId: id, ...(store.descriptions[key] ? { description: store.descriptions[key] } : {}) })
  } else if (rest[0] === 'tokens' && rest.length === 1) {
    if (method === 'GET') {
      const store = await edgeConfigAsk<EdgeConfigDetail>({ op: 'get', id }, who)
      return answer(200, store.tokens.map((t) => ({ id: t.id, label: t.label, partialToken: `${'*'.repeat(8)}${t.ends}`, edgeConfigId: id, createdAt: Date.parse(t.createdAt) })))
    }
    if (method === 'DELETE') {
      const b = await body(request)
      const ids = Array.isArray(b.tokens) ? b.tokens : []
      if (!ids.length || ids.length > 100) throw new Refusal(400, 'tokens: the ids of the tokens to delete')
      for (const token of ids) await edgeConfigAsk({ op: 'token_delete', id, token: String(token) }, who)
      return new Response(null, { status: 204 })
    }
  } else if (rest[0] === 'token' && rest.length === 1 && method === 'POST') {
    const b = await body(request)
    const made = await edgeConfigAsk<{ id: string; token: string; label: string; connectionString: string }>({ op: 'token_create', id, ...(typeof b.label === 'string' ? { label: b.label } : {}) }, who)
    return answer(201, made)
  } else if (rest[0] === 'backups' && rest.length === 1 && method === 'GET') {
    return answer(200, await edgeConfigAsk({ op: 'versions', id }, who))
  } else if (rest[0] === 'backups' && rest.length === 2) {
    const digest = matching(rest[1], /^[0-9a-f]{1,64}$/, 'version')
    if (method === 'GET') return answer(200, await edgeConfigAsk({ op: 'version', id, digest }, who))
    if (method === 'POST') return answer(200, await edgeConfigAsk({ op: 'restore', id, digest }, who))
  } else if ((rest[0] === 'connect' || rest[0] === 'disconnect') && rest.length === 1 && method === 'POST') {
    const b = await body(request)
    const project = await projectId(b.project)
    const op: EdgeConfigOp = rest[0] === 'connect' ? { op: 'connect', id, project, ...(typeof b.env === 'string' && b.env ? { env: b.env } : {}) } : { op: 'disconnect', id, project }
    return answer(200, await edgeConfigAsk(op, who))
  }
  throw new Refusal(404, `the API has no ${method} /edge-config${id ? `/${id}` : ''}${rest.length ? `/${rest.join('/')}` : ''}`)
}

/* ── the routes ──────────────────────────────────────────────── */

async function route(request: Request, path: string): Promise<Response> {
  const method = request.method
  const parts = path.split('/').filter(Boolean)
  const is = (m: string, ...shape: (string | null)[]) => method === m && parts.length === shape.length && shape.every((s, i) => s === null || s === parts[i])

  if (is('POST', 'login')) return beginLogin(request)
  if (is('POST', 'login', 'token')) return claimLogin(request)

  if (is('GET', 'whoami')) {
    const { account } = await asker(request, 'viewer')
    return answer(200, { login: account.login, name: account.name ?? account.login, role: account.role, team: account.team, machine: account.machine, since: new Date(account.createdAt).toISOString() })
  }
  if (is('POST', 'logout')) {
    const { token } = await asker(request, 'viewer')
    await tokens.endToken(token)
    forgetToken(token)
    return answer(200, { ok: true })
  }

  if (is('GET', 'projects')) return (await asker(request, 'viewer')) && listProjects()
  if (is('GET', 'projects', null, 'deployments')) return (await asker(request, 'viewer')) && listDeployments(await projectId(parts[1]))
  if (is('GET', 'deployments', null)) return (await asker(request, 'viewer')) && showDeployment(matching(parts[1], DEPLOYMENT, 'deployment id'))
  if (is('POST', 'projects', null, 'logs', 'query')) return (await asker(request, 'viewer')) && logQuery(await projectId(parts[1]), request)
  if (is('GET', 'deployments', null, 'log')) return (await asker(request, 'viewer')) && buildLog(matching(parts[1], DEPLOYMENT, 'deployment id'), request)

  // Changes: a developer gets as far as `ask`, which lets through what stays within previews.
  if (is('POST', 'uploads')) return uploadAddress(request, await asker(request, 'developer'))
  if (is('POST', 'deployments')) return deploy(request, await asker(request, 'developer'))
  if (is('POST', 'deployments', null, 'promote')) return promote(matching(parts[1], DEPLOYMENT, 'deployment id'), request, await asker(request, 'developer'))
  if (is('POST', 'deployments', null, 'redeploy')) return redeploy(matching(parts[1], DEPLOYMENT, 'deployment id'), request, await asker(request, 'developer'))
  if (is('POST', 'deployments', null, 'cancel')) {
    const who = await asker(request, 'developer')
    return answer(200, await ask({ action: 'build_cancel', id: matching(parts[1], DEPLOYMENT, 'deployment id') }, who))
  }
  if (is('POST', 'deployments', null, 'remove')) {
    const who = await asker(request, 'developer')
    return answer(200, await ask({ action: 'remove', id: matching(parts[1], DEPLOYMENT, 'deployment id') }, who))
  }
  if (is('GET', 'projects', null, 'env')) return (await asker(request, 'viewer')) && envList(await projectId(parts[1]))
  if (is('POST', 'projects', null, 'env')) {
    const who = await asker(request, 'developer')
    return envChange(await projectId(parts[1]), request, who)
  }
  if (is('POST', 'projects', null, 'env', 'pull')) {
    const who = await asker(request, 'developer')
    return envPull(await projectId(parts[1]), request, who)
  }
  if (is('GET', 'projects', null, 'settings')) return (await asker(request, 'viewer')) && settingsOf(await projectId(parts[1]))
  if (is('POST', 'projects', null, 'settings')) {
    const who = await asker(request, 'developer')
    return saveSettings(await projectId(parts[1]), request, who)
  }
  if (is('GET', 'projects', null, 'deploy-hooks')) {
    const who = await asker(request, 'viewer')
    return deployHooksList(await projectId(parts[1]), who)
  }
  if (is('POST', 'projects', null, 'deploy-hooks')) {
    const who = await asker(request, 'developer')
    return deployHooksChange(await projectId(parts[1]), request, who)
  }
  // Anyone may look; a change is a member's (`drainsChange`), and the control function checks again.
  if (is('POST', 'projects', null, 'drains')) {
    const who = await asker(request, 'viewer')
    return drainsChange(await projectId(parts[1]), request, who)
  }
  if (is('POST', 'projects', null, 'rename')) {
    const who = await asker(request, 'developer')
    return rename(await projectId(parts[1]), request, who)
  }
  if (is('POST', 'projects', null, 'delete')) {
    const who = await asker(request, 'member')
    return deleteProject(await projectId(parts[1]), request, who, parts[1])
  }
  if (is('POST', 'projects', null, 'rollback')) {
    const who = await asker(request, 'developer')
    return rollback(await projectId(parts[1]), request, who)
  }
  // Anyone may look; `ask` holds a developer to looking, and the control function checks again.
  if (is('POST', 'projects', null, 'redirects')) {
    const who = await asker(request, 'viewer')
    return projectSet(await projectId(parts[1]), 'redirects', request, who)
  }
  if (is('POST', 'projects', null, 'routes')) {
    const who = await asker(request, 'viewer')
    return projectSet(await projectId(parts[1]), 'routes', request, who)
  }
  if (is('POST', 'domains')) return domains(request, await asker(request, 'viewer'))
  if (is('POST', 'protection')) return protectionOp(request, await asker(request, 'viewer'))
  if (is('POST', 'schedules')) return schedules(request, await asker(request, 'viewer'))
  if (is('POST', 'firewall')) return firewallOp(request, await asker(request, 'viewer'))
  if (is('POST', 'cache')) return cache(request, await asker(request, 'viewer'))
  if (is('POST', 'retention')) return retention(request, await asker(request, 'viewer'))
  if (is('POST', 'spend')) return spend(request, await asker(request, 'viewer'))
  if (is('POST', 'databases', 'op')) return databases(request, await asker(request, 'viewer'))
  const edgeConfig = await edgeConfigRoute(request, parts)
  if (edgeConfig) return edgeConfig
  if (is('POST', 'files', 'op')) return answer(200, await filesAsk((await body(request, MAX_FILES_BODY)) as FilesOp, await asker(request, 'viewer')))
  if (is('POST', 'jobs')) return jobs(request, await asker(request, 'viewer'))
  if (is('POST', 'protection', 'token')) return protectionToken(request, await asker(request, 'viewer'))

  throw new Refusal(404, `the API has no ${method} /${parts.join('/')}`)
}

/** Answer one request to `/api/v1/<path>`. */
export async function handle(request: Request, path: string): Promise<Response> {
  if (process.env.FORKRAIL_DATA === 'sample') return answer(404, { error: 'sample data has no API' })
  try {
    return await route(request, path)
  } catch (e) {
    if (e instanceof Refusal) return answer(e.status, { error: e.message, ...(e.code ? { code: e.code } : {}), ...e.extra })
    if (e instanceof tokens.TooManyLogins) return answer(429, { error: 'too many logins are under way; finish one, or wait ten minutes', code: 'busy' })
    console.error(`api: ${request.method} /${path}: ${(e as Error).stack ?? (e as Error).message}`)
    return answer(500, { error: 'the dashboard failed to answer; its own log says why' })
  }
}
