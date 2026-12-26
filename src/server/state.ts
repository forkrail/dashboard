/*
 * The CLI's state in S3 (crates/cli/src/state.rs, crates/common/src/routes.rs),
 * read into the dashboard's shapes:
 * - `state/routes.json`: every deployment the routers can run, hosts, custom domains
 * - `state/projects/<name>.json`: production, its history, the kept deployments, env vars
 * - `state/deployments/<id>.json`: one deployment's full record, final once it has ended
 *   (these two move to the install's table once `state/store.json` says so: state-table.ts)
 * - `state/certs/<domain>/cert.pem`: the certificates the router serves, and
 *   `status.json` beside a custom domain's: how the issuing router last found it
 * Env var values are read here but never leave this module: pages get names.
 */

import { X509Certificate } from 'node:crypto'
import { promises as dns } from 'node:dns'

import type { DeployHooks, DeployStatus, Deployment, DeploymentOutline, DeploymentSchedule, Domain, DomainPlan, EnvVar, FunctionSettings, Project, RegionSettings, SkewSettings, StaticAssets } from '../lib/data/types.ts'
import { awsRegions } from '../lib/regions.ts'
import { HOME_REGION, cached, cachedBy, getJson, getObject, listKeys, listObjects } from './aws.ts'
import { type CertStatus, controlLater } from './control.ts'
import { batched, getItems, inTable, itemVersions } from './state-table.ts'
import type { ProtectionScope, ProtectionSettings } from './protection.ts'
import { acmeDelegation, domainOrder, domainRecords, planOf, registeredDomain } from './domain-records.ts'
import { SKEW_DEFAULT_MAX_AGE_S, SKEW_ON_FOR_NEW_PROJECTS } from '../lib/skew.ts'
import { keepWarmView, type CacheStore, type KeepWarm, type KeepWarmSetting, type KeepWarmState, type NextBuild } from '../lib/next.ts'
import { buildOf, readManifest } from './next-manifest.ts'

/* ── raw shapes, as the CLI writes them ──────────────────────── */

type RouteDeployment = {
  project: string
  /** Empty or missing for a website with no function. */
  function?: string
  qualifier?: string
  region?: string
  replicas?: Record<string, string>
  max_inflight?: number
  max_duration_s: number
  memory_mb: number
  target?: string
  runtime?: string
  entry?: string
  /** Its static files' manifest: the deployment is a website. */
  static?: string
  /** Its routing program (`static/rules/<sha>.json`). */
  rules?: string
  /** Its queue consumers, from `vercel.json` and the build. */
  queues?: RouteConsumer[]
}

/** A queue consumer as the routing table has it (crates/common/src/queue.rs `Consumer`). */
export type RouteConsumer = {
  path: string
  group: string
  /** A topic, or a prefix ending in `*`. */
  topic: string
  file?: string
  retry_after_s?: number
  initial_delay_s?: number
  max_deliveries?: number
  max_concurrency?: number
}

/** A custom domain's entry (crates/common/src/routes.rs, `CustomDomain`). Entries from before C2 have only `project`. */
type RouteDomain = {
  project: string
  added_at?: string
  added_by?: string
  redirect?: { to: string; status?: number }
  branch?: string
  /** When someone last asked for it to be looked at again. */
  checked_at?: string
}

export type Routes = {
  deployments: Record<string, RouteDeployment>
  hosts: Record<string, string>
  domains?: Record<string, RouteDomain>
  /** Each project's own settings: here, its deployment protection (protection.ts), skew protection and spend (spend.ts). */
  projects?: Record<string, { protection?: ProtectionSettings; skew?: RouteSkew; keep_warm?: KeepWarmSetting; spend?: RouteProjectSpend; analytics?: { enabled: boolean } }>
  /** The install's protection keys, the address browsers go to, and the default scope. */
  protection?: { keys?: string[]; login?: string; default?: ProtectionScope }
  /** The install's monthly budget, in nano-dollars (crates/common/src/routes.rs `InstallSpend`): `auto` while it's the default that grows. */
  spend?: { budget_n: number; auto?: boolean; stepped?: number }
}

/** A project's budget and pause as the routing table keeps them (crates/common/src/routes.rs `ProjectSpend`). */
type RouteProjectSpend = {
  budget_n?: number
  paused?: { at: string; reason: string; reserved?: number }
  exempt?: boolean
  /** The month's builds, which control counts (the routers' ledger doesn't see them): `month` is YYYYMM. */
  builds?: { month: number; cost_n: number; counted?: string[] }
}

/** A project's skew protection as the routing table keeps it (crates/common/src/routes.rs `SkewProtection`). */
type RouteSkew = { enabled: boolean; max_age_s?: number; threshold?: { deployment: string; created: number }; allowed_domains?: string[] }

/**
 * A project's skew protection as the CLI's `skew::view` says it, plus whether
 * a project that never set it gets it on with its first deployment that
 * succeeds (`ON_FOR_NEW_PROJECTS`, for a project that has never had one ready).
 */
export function skewOf(r: Routes, f: { name: string; deployments?: Summary[] }): SkewSettings {
  const own = r.projects?.[f.name]?.skew
  const fresh = !(f.deployments ?? []).some((d) => (d.status ?? 'ready') === 'ready')
  return {
    enabled: !!own?.enabled,
    set: !!own,
    maxAgeS: own?.max_age_s ?? SKEW_DEFAULT_MAX_AGE_S,
    maxAgeDefault: own?.max_age_s == null,
    threshold: own?.threshold ?? null,
    allowedDomains: own?.allowed_domains ?? [],
    onForNew: !own && SKEW_ON_FOR_NEW_PROJECTS && fresh,
  }
}

/** The same, as the CLI reads it from `GET /api/v1/projects/<name>/settings` (crates/cli/src/skew.rs `View`). */
export const skewView = (s: SkewSettings) => ({
  enabled: s.enabled,
  set: s.set,
  max_age_s: s.maxAgeS,
  max_age_default: s.maxAgeDefault,
  ...(s.threshold ? { threshold: s.threshold } : {}),
  allowed_domains: s.allowedDomains,
})

/**
 * A project's keep-warm setting (crates/cli/src/warm.rs `KeepView`, the shape
 * the CLI reads from `GET /api/v1/projects/<name>/settings`): its own number
 * of environments per region, or `'auto'`, from the routing table
 * (`projects.<name>.keep_warm`), else the routers' default.
 */
export function keepWarmOf(r: Routes, project: string): KeepWarm {
  const own = r.projects?.[project]?.keep_warm
  return keepWarmView(own === 'auto' || typeof own === 'number' ? own : null)
}

/** Whether a project has Web Analytics on (crates/common/src/routes.rs `WebAnalytics`): off until someone switches it on. */
export const analyticsOf = (r: Routes, project: string) => r.projects?.[project]?.analytics?.enabled === true

/** The same, read from the routing table. */
export async function analyticsOn(project: string) {
  return analyticsOf(await routes(), project)
}

/** `status` is missing from summaries written before statuses: those were all published. */
type Summary = { id: string; target: 'production' | 'preview'; created: string; version: string; status?: DeployStatus }

type ProjectFile = {
  /** Its id: every address, key and AWS resource of it keeps this, whatever it's called. */
  name: string
  /**
   * What it's called since it was renamed (the control function's
   * `project_rename`): shown wherever the pages name it. Absent, the id is its name.
   */
  display_name?: string
  function: string
  created: string
  production?: string | null
  production_history?: string[]
  deployments?: Summary[]
  /** Env var names per target, and per Git branch its previews' own; the values are in SSM, out of the dashboard's reach. */
  env_names?: { production?: string[]; preview?: string[]; development?: string[]; branches?: Record<string, string[]> }
  /** Before the values moved: a map of them (only its keys are read). After: a notice string. */
  env?: { production?: Record<string, string>; preview?: Record<string, string> } | string
  /** Function settings for the next deployments; a deployment's vercel.json wins over them. */
  memory_mb?: number
  max_duration_s?: number
  /** Concurrent compute, kept under vercel.json's key for it. */
  fluid?: boolean
  /** With concurrent compute on, requests per worker (crates/cli/src/project.rs `MAX_INFLIGHT`); unset, the router's default. Written to its deployments' routing entries too. */
  max_inflight?: number
  /** The IAM role its functions run as (a name or an ARN; the shared one when unset), and the private targets it reaches. */
  role?: string | null
  egress?: string[]
  /** Its framework preset, a slug (lib/presets.ts); unset, it's found from its files. */
  framework?: string | null
  /** Its Build and Output Settings (crates/cli/src/build_settings.rs); unset, the framework's own. */
  build_command?: string | null
  output_directory?: string | null
  install_command?: string | null
  /** The GitHub repository its pushes deploy from (crates/cli/src/connect.rs). */
  git?: { repo_id: number; repo: string; installation_id: number; production_branch: string; root?: string; workspace?: boolean; private?: boolean; connected_at: string; connected_by?: string }
  /** Its deploy hooks (crates/cli/src/deploy_hooks.rs): `secret_sha256` never leaves this server. */
  deploy_hooks?: DeployHookEntry[]
  /** "Auto-assign custom domains": false makes production deployments wait for Promote. */
  auto_assign_domains?: boolean
  /** The regions its functions run in, by AWS's names (crates/cli/src/regions.rs); unset, the home region alone. */
  regions?: string[]
  /** Retention (crates/cli/src/retention.rs): its own periods, deleted deployments still restorable, and those restored. */
  retention?: Record<string, number | 'unlimited'>
  deleted?: { id: string; target: 'production' | 'preview'; created: string; deleted_at: string; until: string; by?: string; reason: string }[]
  restored?: Record<string, string>
}

/** A deploy hook as the project file keeps it. */
export type DeployHookEntry = { id: string; name: string; branch: string; secret_sha256: string; created: string; created_by?: string }

export type DeploymentRecord = {
  id: string
  project: string
  target: 'production' | 'preview'
  created: string
  /** Missing from records written before statuses (all published). Not yet published, the fields below it are empty. */
  status?: DeployStatus
  error?: { step?: string; message: string }
  via?: 'cli' | 'dashboard' | 'git' | 'hook'
  /** The deploy hook that asked for it (`via: 'hook'`). */
  deploy_hook?: { id: string; name: string }
  /** When its build started and ended, to the millisecond. */
  building_at?: string
  ended_at?: string
  /** Its build log: the key's hash (for the builds endpoint), and once it ends, the copy in S3. */
  log?: { key_sha256: string; lines?: number; bytes?: number; cut?: boolean; kept?: string }
  function: string
  version: string
  runtime: string
  entry: string
  memory_mb: number
  max_duration_s: number
  /** Concurrent compute, kept under vercel.json's key for it. */
  fluid?: boolean
  source_sha256: string
  package_sha256: string
  package_bytes: number
  env_keys: string[]
  hosts: string[]
  config?: unknown
  region?: string
  replicas?: Record<string, string>
  /** The framework that built it (`TanStack Start`), or that the API is written with (`FastAPI`). */
  framework?: string
  /** Its functions in `api/`, by file, when that's what it runs. */
  functions?: string[]
  /** Who deployed it: their git `user.name`, else the OS user's name. */
  deployer?: string
  /** The commit the project folder was at, when it's a checkout of a GitHub repository. */
  git?: { repo: string; branch: string; sha: string; message: string; full_sha?: string }
  /** The deployment whose build this one published again (a redeploy). */
  redeploy_of?: string
  /** The function a remote build ran in (`forkrail-builder`). */
  builder?: string
  /** A remote build's source, which a redeploy builds again. */
  upload?: { sha256: string; files: number; bytes: number }
  /** Its static files' manifest, how many files and their size. */
  static?: string
  static_count?: number
  static_bytes?: number
  /** Its routing program, when its vercel.json or framework has rules. */
  rules?: string
  /** What its own files fixed for its function, recorded when it was built. Older records lack it: their `config` is read instead. */
  pinned?: { memory_mb?: number; max_duration_s?: number; fluid?: boolean; floor?: { memory_mb?: number; max_duration_s?: number } }
  /** The importer that read the project (`vercel`); older records lack it. */
  importer?: string
  /** Its Image Optimization settings' id (`static/images/<id>.json`), when it has `images`. */
  images?: string
  /** Built with skew protection on. */
  skew_protection?: boolean
  /** A Next.js build: the Next that built it, and which server runs it (`standalone`, `handlers`). */
  next?: { version?: string; server?: string }
  /** What it runs (crates/cli/src/state.rs `Outline`); older records lack it. */
  outline?: RecordOutline
  /** Its schedules (`crons` and `schedules`), run while it's production. */
  schedules?: DeploymentSchedule[]
}

/** A record's `outline`, as the CLI writes it: absent fields are its defaults. */
type RecordOutline = {
  functions?: { path: string; routes?: string[]; runtime: string; memory_mb?: number; max_duration_s?: number; streams?: boolean }[]
  prerenders?: { path: string; expiration_s?: number; group?: number; fallback?: boolean; allow_query?: string[] }[]
  middleware?: { function: string; entry?: string; matcher?: string[]; edge?: boolean }[]
  images?: { sizes: number[]; formats: string[] }
}

/** A record's outline as the pages read it. */
function outlineOf(o: RecordOutline): DeploymentOutline {
  return {
    functions: (o.functions ?? []).map((f) => ({ path: f.path, routes: f.routes ?? [], runtime: f.runtime, memoryMb: f.memory_mb ?? null, maxDurationS: f.max_duration_s ?? null, streams: !!f.streams })),
    prerenders: (o.prerenders ?? []).map((p) => ({ path: p.path, expirationS: p.expiration_s ?? null, group: p.group ?? null, fallback: !!p.fallback, allowQuery: p.allow_query ?? null })),
    middleware: (o.middleware ?? []).map((m) => ({ function: m.function, entry: m.entry ?? null, matcher: m.matcher ?? null, edge: !!m.edge })),
    images: o.images ?? null,
  }
}

/** A deployment's runtime: a website with no function is `static`; older entries name none (Python). */
function runtimeOf(d?: { function?: string; runtime?: string; static?: string }): Project['runtime'] {
  if (d && !d.function && d.static) return 'static'
  return (d?.runtime || 'python3.13') as Project['runtime']
}

/** `addresses`: the install's public IPv4 addresses (its accelerator's), which a registered domain's A records name. */
/**
 * The install's settings (crates/cli/src/state.rs). `memory_limits`: regions where the AWS account
 * lets a function have less memory than forkrail asked for, with that limit in MB (new accounts
 * start at 512); taken off once AWS allows more.
 */
type Settings = { base_domain: string; regions?: string[]; addresses?: string[]; memory_limits?: Record<string, number> }

/** Deployments recorded before regions were take the install's home region, as its routers do. */
const HOME = HOME_REGION

/* ── loaders, cached ─────────────────────────────────────────── */

/** Development only, never read on Lambda: a routing table from a file (a local router's), for trying pages against it. */
const ROUTES_FILE = process.env.AWS_LAMBDA_FUNCTION_NAME ? undefined : process.env.FORKRAIL_ROUTES_FILE
const loadRoutes = async (): Promise<Routes> => {
  if (ROUTES_FILE) return JSON.parse(await (await import('node:fs/promises')).readFile(ROUTES_FILE, 'utf8')) as Routes
  return (await getJson<Routes>('state/routes.json')) ?? { deployments: {}, hosts: {} }
}
// Which deployment is production: read again once it's 5 s old, never served older (see `cached`).
export const routes = cached(5_000, loadRoutes, 5_000)
/**
 * The same, at most a second old, for the domain pages: right after a change
 * made through another server (Lambda runs several, each with its own copy),
 * the next look already has it. One small read a second at most.
 */
export const routesNow = cached(1_000, loadRoutes, 1_000)
export const settings = cached(5 * 60_000, async () => (await getJson<Settings>('state/settings.json')) ?? { base_domain: 'forkrail.com' })

/** Project files by key, with the ETag they were read at: a refresh re-reads only what changed. */
const fileCache = new Map<string, { etag: string; file: ProjectFile | null }>()

/** The project files in the bucket: one listing, then only the files whose ETag changed. */
async function bucketProjectFiles() {
  const objects = (await listObjects('state/projects/')).filter((o) => o.key.endsWith('.json'))
  return Promise.all(
    objects.map(async (o) => {
      const hit = fileCache.get(o.key)
      if (hit && hit.etag === o.etag) return hit.file
      const file = await getJson<ProjectFile>(o.key)
      fileCache.set(o.key, { etag: o.etag, file })
      return file
    }),
  )
}

/** The project files in the table: every one's version (one query), then the changed ones in one batch. */
async function tableProjectFiles(table: string) {
  const versions = await itemVersions(table, 'project')
  const changed = versions.filter(({ pk, v }) => fileCache.get(`${table}|${pk}`)?.etag !== String(v)).map(({ pk }) => pk)
  const read = changed.length ? await getItems(table, changed) : new Map()
  for (const pk of changed) {
    const item = read.get(pk)
    // Gone since the query: it's left out, and looked for again next time.
    if (item) fileCache.set(`${table}|${pk}`, { etag: String(item.v), file: JSON.parse(item.doc) as ProjectFile })
  }
  return versions.map(({ pk }) => fileCache.get(`${table}|${pk}`)?.file ?? null)
}

// A deployment's status shows here, and someone who just pushed is watching for it: read again once
// it's 2 s old, and never served older (see `cached`). A re-read reads only the files that changed.
const projectFiles = cached(2_000, async () => {
  const table = await inTable()
  const files = table ? await tableProjectFiles(table) : await bucketProjectFiles()
  return files.filter((f): f is ProjectFile => !!f).sort((a, b) => a.name.localeCompare(b.name))
}, 2_000)

/** Builds stop after 45 minutes; one still `building` 50 minutes on stopped reporting (crates/cli/src/state.rs). */
const STALE_MS = 50 * 60_000
const inProgress = (s: DeployStatus) => s === 'queued' || s === 'building'

/** A status as it reads now: one left in progress past any build's time has failed. */
function statusAt(status: DeployStatus | undefined, since: string | undefined): DeployStatus {
  const s = status ?? 'ready'
  return inProgress(s) && since && Date.now() - ms(since) > STALE_MS ? 'error' : s
}

export function statusNow(r: DeploymentRecord): DeployStatus {
  return statusAt(r.status, r.building_at ?? r.created)
}

/** What a stale record failed with. */
const STOPPED = 'The build stopped reporting before it finished (was the deploy interrupted?)'

/** Records read from the table, a hundred to a request, by table. */
const tableRecords = new Map<string, (id: string) => Promise<DeploymentRecord | null>>()

function tableRecord(table: string, id: string) {
  let load = tableRecords.get(table)
  if (!load) {
    load = batched(async (ids: string[]) => {
      const found = await getItems(table, ids.map((i) => `deployments/${i}`))
      return new Map([...found].map(([pk, item]) => [pk.slice('deployments/'.length), JSON.parse(item.doc) as DeploymentRecord]))
    })
    tableRecords.set(table, load)
  }
  return load(id)
}

/** The record as it is now, from wherever the install keeps it. */
export async function freshRecord(id: string) {
  const table = await inTable()
  return table ? tableRecord(table, id) : getJson<DeploymentRecord>(`state/deployments/${id}.json`)
}

/** Records of deployments that have ended never change again, so those are kept for the process's life. */
const finalRecords = new Map<string, DeploymentRecord>()
/**
 * Reads under way, by id: everyone asking for a record meanwhile shares one. A
 * new server's first pages ask for every record from several places at once,
 * and without this each asked S3 on its own (1,595 reads for 301 records).
 */
const reading = new Map<string, Promise<DeploymentRecord | null>>()

/** A build copies its log to S3 as it ends: one that ended this long ago without a copy never gets one. */
const LOG_COPY_MS = 10 * 60_000

/** Nothing about the record changes from here: it ended, and its log's copy is in S3 (or it keeps none, or never will). */
function final(r: DeploymentRecord) {
  if (inProgress(statusNow(r))) return false
  return !r.log || !!r.log.kept || Date.now() - ms(r.ended_at ?? r.building_at ?? r.created) > LOG_COPY_MS
}

export function deploymentRecord(id: string): Promise<DeploymentRecord | null> {
  const hit = finalRecords.get(id)
  if (hit) return Promise.resolve(hit)
  let read = reading.get(id)
  if (!read) {
    read = freshRecord(id)
      .then((r) => {
        if (r && final(r)) finalRecords.set(id, r)
        return r
      })
      .finally(() => reading.delete(id))
    reading.set(id, read)
  }
  return read
}

/**
 * Each project as `forkrail ls` lists it: what's production, and its
 * deployments, newest first, each with its status as it reads now and the host
 * it answers on (one made before the base domain changed keeps its old host).
 */
export async function projectListings() {
  const [files, r, s] = await Promise.all([projectFiles(), routes(), settings()])
  const hosts = Object.entries(r.hosts)
  return files.map((f) => ({
    name: f.name,
    title: titleOf(f) ?? null,
    production: f.production ?? null,
    host: `${f.name}.${s.base_domain}`,
    deployments: (f.deployments ?? []).map((d) => {
      const own = `${f.name}-${d.id}.`
      return { id: d.id, target: d.target, created: d.created, version: d.version, status: statusAt(d.status, d.created), host: hosts.find(([h, id]) => id === d.id && h.startsWith(own))?.[0] ?? `${own}${s.base_domain}` }
    }),
  }))
}

/** The hosts the routers serve a deployment on right now. */
export async function servingHosts(id: string): Promise<string[]> {
  return Object.entries((await routes()).hosts).filter(([, d]) => d === id).map(([h]) => h).sort()
}

/**
 * The hosts a deployment's page lists: the ones the routers serve it on now, its
 * own first. Its record says what it was given when it was published, and a
 * branch's host or production's name moves on to a newer deployment after that.
 * One the routers don't serve (still building, failed) shows what its record says.
 */
async function servedOn(id: string, recorded: string[] = []): Promise<string[]> {
  const now = await servingHosts(id)
  if (!now.length) return recorded
  return [...now.filter((h) => h === recorded[0]), ...now.filter((h) => h !== recorded[0])]
}

/** After a change through the control function: read the state again on the next request. */
export function refresh() {
  routes.clear()
  routesNow.clear()
  projectFiles.clear()
}

/* ── projects and deployments ────────────────────────────────── */

const ms = (iso: string) => Date.parse(iso)

/** A project's custom domains that serve production: what its pages link to, the first one its address. */
function customDomains(r: Routes, project: string) {
  return Object.entries(r.domains ?? {})
    .filter(([name, d]) => d.project === project && !d.redirect && !d.branch && !name.startsWith('*.'))
    .map(([name]) => name)
    .sort(domainOrder)
}

function toProject(f: ProjectFile, r: Routes, base: string): Project {
  const prod = f.production ? r.deployments[f.production] : undefined
  const regions = prod ? [prod.region ?? HOME, ...Object.keys(prod.replicas ?? {})] : [HOME]
  return {
    name: f.name,
    ...(titleOf(f) ? { title: titleOf(f) } : {}),
    kind: 'api',
    runtime: runtimeOf(prod),
    entry: prod?.entry ?? '',
    domains: customDomains(r, f.name),
    memoryMb: prod?.memory_mb ?? 0,
    maxDurationS: prod?.max_duration_s ?? 0,
    concurrent: prod ? prod.max_inflight !== 1 : true,
    regions,
    production: f.production ?? '',
    createdAt: ms(f.created),
    origin: `${f.name}.${base}`,
    host: `${f.name}.${base}`,
    autoAssignDomains: f.auto_assign_domains !== false,
    ...(f.git
      ? { git: { repo: f.git.repo, repoId: f.git.repo_id, branch: f.git.production_branch, root: f.git.root ?? null, workspace: !!f.git.workspace, private: !!f.git.private, connectedAt: ms(f.git.connected_at), connectedBy: f.git.connected_by ?? null } }
      : {}),
  }
}

/** A project's display name, when it has one other than its id. */
function titleOf(f: ProjectFile): string | undefined {
  return f.display_name && f.display_name !== f.name ? f.display_name : undefined
}

/** The renamed projects: id → the name they're shown by. A project not in it is shown by its id. */
export async function projectTitles(): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const f of await projectFiles()) {
    const title = titleOf(f)
    if (title) out[f.name] = title
  }
  return out
}

/**
 * The id of the project `name` names: its id, or the name it was renamed to.
 * Null when it's neither. An id wins: no display name may equal another
 * project's id, so the two never disagree unless the state was written by hand.
 */
export async function resolveProject(name: string): Promise<string | null> {
  const files = await projectFiles()
  return (files.find((f) => f.name === name) ?? files.find((f) => titleOf(f) === name))?.name ?? null
}

/** `resolveProject` as the state is now: for what mustn't take a project just made, or renamed, for a new one. */
export async function resolveProjectNow(name: string): Promise<string | null> {
  projectFiles.clear()
  return resolveProject(name)
}

/** The projects connected to a GitHub repository, by GitHub's id for it, as the state is now. */
export async function connectedTo(repoId: number): Promise<string[]> {
  projectFiles.clear()
  return (await projectFiles()).filter((f) => f.git?.repo_id === repoId).map((f) => f.name)
}

export async function listProjects(): Promise<Project[]> {
  const [files, r, s] = await Promise.all([projectFiles(), routes(), settings()])
  return files.map((f) => toProject(f, r, s.base_domain))
}

/** A deployment's queue consumers. */
export async function consumersOf(deployment: string): Promise<RouteConsumer[]> {
  return (await routes()).deployments[deployment]?.queues ?? []
}

export async function getProject(name: string): Promise<Project | null> {
  return (await listProjects()).find((p) => p.name === name) ?? null
}

/** A project's deploy hooks as the pages show them (no secret's hash), and whether it can have any; null if there's no such project. */
export async function deployHooksOf(name: string): Promise<DeployHooks | null> {
  const f = (await projectFiles()).find((x) => x.name === name)
  if (!f) return null
  return {
    connected: !!f.git,
    productionBranch: f.git?.production_branch ?? null,
    hooks: (f.deploy_hooks ?? []).map((h) => ({ id: h.id, name: h.name, branch: h.branch, createdAt: ms(h.created), createdBy: h.created_by ?? '' })),
  }
}

/** A project's deploy hooks with their secrets' hashes, for the endpoint that checks a call (deploy-hooks.ts); null if there's no such project. */
export async function deployHookEntries(name: string): Promise<DeployHookEntry[] | null> {
  const f = (await projectFiles()).find((x) => x.name === name)
  return f ? (f.deploy_hooks ?? []) : null
}

/** Whether a project's production deployment is a website: it has static files. */
export async function isSite(p: Project) {
  return !!(await routes()).deployments[p.production]?.static
}

/** The production URL a project answers on: its first custom domain, or `<name>.<base>`. */
export async function primaryDomain(p: Project) {
  return p.domains[0] ?? `${p.name}.${(await settings()).base_domain}`
}

function toDeployment(s: Summary, f: ProjectFile, r: Routes, base: string): Deployment {
  const rd = r.deployments[s.id]
  const history = f.production_history ?? []
  const promoted = s.target === 'preview' && history.includes(s.id)
  // A production deployment published without its domains (--skip-domain, or "Auto-assign custom
  // domains" off) that hasn't served production: it waits for Promote. Its record says for sure.
  const staged = s.target === 'production' && f.production !== s.id && !history.includes(s.id) && statusAt(s.status, s.created) === 'ready'
  return {
    id: s.id,
    project: f.name,
    target: promoted ? 'production' : s.target,
    status: statusAt(s.status, s.created),
    current: f.production === s.id,
    createdAt: ms(s.created),
    readyAt: null,
    // Who deployed, where the record says (`deployer`); older records don't.
    creator: '',
    source: { kind: 'cli', command: '', packageSha: '', machine: '' },
    runtime: runtimeOf(rd),
    entry: rd?.entry ?? '',
    memoryMb: rd?.memory_mb ?? 0,
    maxDurationS: rd?.max_duration_s ?? 0,
    concurrent: rd ? rd.max_inflight !== 1 : true,
    versions: rd ? { [rd.region ?? HOME]: rd.qualifier, ...(rd.replicas ?? {}) } : s.version ? { [HOME]: s.version } : {},
    packageBytes: 0,
    promotedFrom: promoted ? s.id : null,
    error: null,
    url: `${f.name}-${s.id}.${base}`,
    // Recorded as a preview, then promoted: the routers serve it as production.
    ...(promoted ? { promoted: true } : {}),
    ...(staged ? { staged: true } : {}),
  } as Deployment
}

/**
 * Who deployed and from which commit, from each deployment's record. Records
 * never change and are kept once read, so only a server's first list reads
 * them; ones written before the CLI recorded these say neither.
 */
async function attribute(list: Deployment[]) {
  await Promise.all(
    list.map(async (d) => {
      const rec = await deploymentRecord(d.id).catch(() => null)
      if (rec) withRecord(d, rec)
    }),
  )
  return list
}

/** What a deployment's record adds to its summary: who, from which commit, its status and times. */
function withRecord(d: Deployment, rec: DeploymentRecord) {
  if (rec.deployer) d.creator = rec.deployer
  if (rec.git) d.git = rec.git
  if (rec.redeploy_of) d.redeployOf = rec.redeploy_of
  if (rec.runtime || rec.static) d.runtime = runtimeOf(rec)
  if (rec.framework) d.framework = rec.framework
  if (rec.functions?.length) d.functions = rec.functions
  if (rec.outline) d.outline = outlineOf(rec.outline)
  if (rec.images) d.images = true
  if (rec.skew_protection) d.skewProtection = true
  if (rec.next?.version) d.next = { version: rec.next.version, ...(rec.next.server === 'standalone' || rec.next.server === 'handlers' ? { server: rec.next.server } : {}) }
  if (rec.static) d.staticFiles = { files: rec.static_count ?? 0, bytes: rec.static_bytes ?? 0 }
  d.routing = !!rec.rules
  d.via = rec.via ?? 'cli'
  if (rec.deploy_hook) d.deployHook = { id: rec.deploy_hook.id, name: rec.deploy_hook.name }
  // The record is newer than the project's list, which may lag it by a few seconds.
  d.status = statusNow(rec)
  if (rec.building_at) d.createdAt = ms(rec.building_at)
  if (rec.ended_at && !inProgress(d.status)) d.readyAt = ms(rec.ended_at)
  if (d.status === 'error') {
    const e = rec.error ?? (inProgress(rec.status ?? 'ready') ? { message: STOPPED } : null)
    d.error = e ? (e.step ? `${e.step}: ${e.message}` : e.message) : 'The build failed'
  }
  // Published with its production domains once: it has served production, so it isn't waiting.
  if (d.staged && rec.hosts?.includes(d.url.replace(`-${d.id}.`, '.'))) d.staged = false
  d.hasBuildLog = !!rec.log
  d.remote = !!rec.builder
  d.rebuilds = !!rec.upload
}

export async function deploymentsOf(project?: string): Promise<Deployment[]> {
  const [files, r, s] = await Promise.all([projectFiles(), routes(), settings()])
  return attribute(
    files
      .filter((f) => !project || f.name === project)
      .flatMap((f) => (f.deployments ?? []).map((d) => toDeployment(d, f, r, s.base_domain)))
      .sort((a, b) => b.createdAt - a.createdAt),
  )
}

/** One deployment with what its record adds: package, source hash, env names, vercel.json. */
export async function getDeployment(project: string, id: string) {
  let list = await deploymentsOf(project)
  // One that just started (a link from the CLI, a redeploy) may be newer than the cached list.
  if (!list.some((x) => x.id === id) && (await freshRecord(id))?.project === project) {
    refresh()
    list = await deploymentsOf(project)
  }
  const d = list.find((x) => x.id === id)
  if (!d) return null
  const rec = await deploymentRecord(id)
  if (rec) {
    withRecord(d, rec)
    d.packageBytes = rec.package_bytes ?? 0
    d.source = { kind: 'cli', command: '', packageSha: (rec.package_sha256 ?? '').slice(0, 12), machine: '' }
    d.concurrent = rec.fluid ?? true
    if (rec.entry) d.entry = rec.entry
    if (rec.memory_mb) d.memoryMb = rec.memory_mb
    if (rec.max_duration_s) d.maxDurationS = rec.max_duration_s
  }
  // Same files as the deployment before it: a runtime-only redeploy (`--same-source`).
  const older = list.filter((x) => x.createdAt < d.createdAt).slice(0, 1)
  const prev = older[0] ? await deploymentRecord(older[0].id) : null
  return {
    deployment: d,
    record: rec
      ? {
          sourceSha: (rec.source_sha256 ?? '').slice(0, 12),
          sameSourceAs: prev && rec.source_sha256 && prev.source_sha256 === rec.source_sha256 ? prev.id : null,
          envKeys: rec.env_keys,
          hosts: await servedOn(id, rec.hosts),
          config: rec.config ?? null,
          schedules: rec.schedules ?? [],
        }
      : null,
  }
}

/** How many of a deployment's static files its Resources tab lists, by path. */
const STATIC_ASSETS_SHOWN = 2_000

/**
 * A deployment's static files, from the manifest the routers serve them by
 * (`static/manifests/<id>.json` in the home bucket): each path with its size
 * and type. Manifests never change, so each is read once.
 */
export const staticAssets = cachedBy(60 * 60_000, async (id: string): Promise<StaticAssets | null> => {
  const rec = await deploymentRecord(id)
  if (!rec?.static) return null
  const manifest = await getJson<{ files: Record<string, { size: number; content_type: string }> }>(`static/manifests/${rec.static}.json`)
  if (!manifest) return null
  const all = Object.entries(manifest.files)
  return {
    files: all.length,
    bytes: all.reduce((n, [, f]) => n + f.size, 0),
    list: all.slice(0, STATIC_ASSETS_SHOWN).map(([path, f]) => ({ path, size: f.size, type: f.content_type })),
  }
})

/** What the deployment's own files fixed, which wins over the project's settings: recorded at build time, or read from the `vercel.json` an older record keeps. */
function pinnedBy(rec: DeploymentRecord | null): FunctionSettings['pinned'] {
  if (rec?.pinned) {
    const p = rec.pinned
    const floor = p.floor ? { memoryMb: p.floor.memory_mb ?? null, maxDurationS: p.floor.max_duration_s ?? null } : null
    return { memoryMb: p.memory_mb ?? null, maxDurationS: p.max_duration_s ?? null, concurrent: p.fluid ?? null, floor }
  }
  const config = rec?.config
  const top = config && typeof config === 'object' ? (config as Record<string, unknown>) : {}
  const functions = top.functions && typeof top.functions === 'object' ? Object.values(top.functions as Record<string, unknown>) : []
  const fn = functions.length === 1 && functions[0] && typeof functions[0] === 'object' ? (functions[0] as Record<string, unknown>) : {}
  const num = (v: unknown) => (typeof v === 'number' ? v : null)
  return { memoryMb: num(fn.memory), maxDurationS: num(fn.maxDuration), concurrent: typeof top.fluid === 'boolean' ? top.fluid : null }
}

/**
 * Where a project's functions run: its setting, production's vercel.json
 * `regions` (recorded at build time, or read from an older record's
 * `vercel.json`), and where production runs now.
 */
function regionSettings(f: ProjectFile, rec: DeploymentRecord | null, s: Settings): RegionSettings {
  const recorded = (rec?.pinned as { regions?: string[] } | undefined)?.regions
  const config = rec?.config && typeof rec.config === 'object' ? (rec.config as Record<string, unknown>).regions : undefined
  const fromConfig = Array.isArray(config) ? awsRegions(config.filter((v): v is string => typeof v === 'string')) : []
  const pinned = recorded ?? (rec?.pinned ? null : fromConfig.length ? fromConfig : null)
  const production = rec?.function ? [rec.region ?? HOME, ...Object.keys(rec.replicas ?? {})] : null
  return { chosen: f.regions ?? [], pinned, production, home: HOME, routers: [...new Set([HOME, ...(s.regions ?? [])])] }
}

/** A project's function settings, what production runs, and what production's vercel.json fixes. */
export async function functionSettings(project: string): Promise<FunctionSettings | null> {
  const [files, r, s] = await Promise.all([projectFiles(), routes(), settings()])
  const f = files.find((x) => x.name === project)
  if (!f) return null
  const rec = f.production ? await deploymentRecord(f.production).catch(() => null) : null
  return {
    memoryMb: f.memory_mb ?? null,
    maxDurationS: f.max_duration_s ?? null,
    concurrent: f.fluid ?? null,
    maxInflight: f.max_inflight ?? null,
    framework: f.framework ?? null,
    build: { buildCommand: f.build_command ?? null, outputDirectory: f.output_directory ?? null, installCommand: f.install_command ?? null },
    production: rec ? { id: rec.id, memoryMb: rec.memory_mb, maxDurationS: rec.max_duration_s, concurrent: rec.fluid ?? true, framework: rec.framework } : null,
    pinned: pinnedBy(rec),
    skew: skewOf(r, f),
    keepWarm: keepWarmOf(r, f.name),
    regions: regionSettings(f, rec, s),
    memoryLimitMb: memoryLimit(s, f, rec),
  }
}

/** The account's memory limit where the project's functions run (the lowest, if several), or null when there's none. */
function memoryLimit(s: Settings, f: ProjectFile, rec: DeploymentRecord | null): number | null {
  const limits = s.memory_limits ?? {}
  const where = f.regions?.length ? f.regions : rec?.function ? [rec.region ?? HOME, ...Object.keys(rec.replicas ?? {})] : [HOME]
  const found = where.map((r) => limits[r]).filter((n): n is number => typeof n === 'number')
  return found.length ? Math.min(...found) : null
}

/* ── domains and certificates ────────────────────────────────── */

/** DNS lookups give up after a few seconds: a page shouldn't wait on someone's broken nameservers. */
const resolver = new dns.Resolver({ timeout: 2_500, tries: 2 })

/**
 * The install's public addresses, which a registered domain's A records name:
 * the settings' (the accelerator's), else what the base domain's wildcard
 * resolves to (crates/cli/src/domains.rs, `addresses`). Not kept while none
 * are found, so the next ask looks again.
 */
const addresses = cached(10 * 60_000, async () => {
  const s = await settings()
  if (s.addresses?.length) return s.addresses
  const found = await resolver.resolve4(`forkrail-addresses.${s.base_domain}`).catch(() => [] as string[])
  if (!found.length) throw new Error(`forkrail-addresses.${s.base_domain} resolves to nothing`)
  return [...new Set(found)].sort()
})

/**
 * `load` once per key, shared by everyone asking meanwhile, then kept for as
 * long as `ttl` says its answer may be: a domain someone is setting up is
 * looked at again every few seconds, one that's done now and then. A new `tag`
 * (a check asked for) loads it again. A failed load isn't kept.
 */
function kept<T>(load: (key: string) => Promise<T>, ttl: (value: T) => number) {
  const map = new Map<string, { tag: string; until: number; value: Promise<T> }>()
  return (key: string, tag = '') => {
    const hit = map.get(key)
    if (hit && hit.tag === tag && Date.now() < hit.until) return hit.value
    const entry = { tag, until: Infinity, value: load(key) }
    map.set(key, entry)
    entry.value.then(
      (v) => void (entry.until = Date.now() + ttl(v)),
      () => void (map.get(key) === entry && map.delete(key)),
    )
    return entry.value
  }
}

/**
 * A certificate in S3: who issued it, and when it was issued and expires. The
 * key is `<domain>|<tag>`, and a new tag (a new certificate in the router's
 * status, a check asked for) reads it again; otherwise it's kept an hour.
 */
const certificate = cachedBy(60 * 60_000, async (key: string) => {
  const domain = key.split('|')[0]
  const pem = await getObject(`state/certs/${domain}/cert.pem`)
  if (!pem) return null
  try {
    const c = new X509Certificate(pem)
    const issuer = /O=([^\n]+)/.exec(c.issuer)?.[1] ?? 'Unknown issuer'
    const cn = /CN=([^\n]+)/.exec(c.issuer)?.[1]
    return { issuer: cn ? `${issuer} ${cn}` : issuer, expiresAt: Date.parse(c.validTo), issuedAt: Date.parse(c.validFrom) }
  } catch {
    return null
  }
})

/** How the issuing router last found a custom domain (`status.json`); null before a router that writes it has looked, or if it can't be read. */
async function readStatus(domain: string): Promise<CertStatus | null> {
  try {
    const status = await getJson<CertStatus>(`state/certs/${domain}/status.json`)
    return status && typeof status.state === 'string' && typeof status.checked_at === 'string' ? status : null
  } catch {
    return null
  }
}

/** Someone may be waiting on it: read again after 2 s until its certificate is issued, then after 30 s. */
const certStatus = kept(readStatus, (s) => (s?.state === 'issued' ? 30_000 : 2_000))

/** For this long after a check is asked for, every read looks at the router's status afresh: the page polls for its answer. */
const RECHECK_MS = 2 * 60_000

/** Cloudflare's IPv4 ranges: a domain answering from them is behind its proxy, which hides where it really points. */
const CLOUDFLARE = [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
].map((cidr) => {
  const [ip, bits] = cidr.split('/')
  return { net: ipv4(ip), mask: Number(bits) === 0 ? 0 : (~0 << (32 - Number(bits))) >>> 0 }
})

function ipv4(ip: string) {
  return ip.split('.').reduce((n, part) => ((n << 8) | Number(part)) >>> 0, 0)
}

const cloudflare = (ip: string) => CLOUDFLARE.some((r) => ((ipv4(ip) & r.mask) >>> 0) === r.net)

/** The DNS zone holding a name: its name, who hosts it (when it's someone the pages can link to), and its nameservers' addresses. */
type Zone = { zone: string; host: 'cloudflare' | null; servers: string[] }

/**
 * The zone holding `name`, found by walking up from it to its registered
 * domain: a positive answer, so the usual resolver may well have it. A name
 * that's a CNAME is no zone (asked for its NS, a resolver answers its
 * target's). Kept ten minutes; null when none is found.
 */
const zoneOf = cachedBy(10 * 60_000, async (name: string): Promise<Zone | null> => {
  const labels = name.split('.')
  const top = labels.length - registeredDomain(name).split('.').length
  for (let i = 0; i <= top; i++) {
    const zone = labels.slice(i).join('.')
    if (i < top && (await resolver.resolveCname(zone).then((l) => l.length > 0, () => false))) continue
    const ns = await resolver.resolveNs(zone).catch(() => [] as string[])
    if (!ns.length) continue
    const ips = (await Promise.all(ns.slice(0, 4).map((host) => resolver.resolve4(host).catch(() => [] as string[])))).flat()
    const host = ns.every((n) => /\.ns\.cloudflare\.com\.?$/i.test(n)) ? 'cloudflare' : null
    return { zone, host, servers: [...new Set(ips)].sort() }
  }
  return null
})

/** The addresses of the nameservers of the zone holding `name`; empty when none are found. */
const zoneServers = async (name: string) => (await zoneOf(name))?.servers ?? []

/** Nameservers that didn't answer, by their addresses, and until when they aren't asked: the usual resolver answers meanwhile. */
const silent = new Map<string, number>()

/** What a lookup answers "no such record" with: an answer, not a failure. */
const NOTHING = new Set(['ENODATA', 'ENOTFOUND'])

type Kind = 'CNAME' | 'A' | 'AAAA'

/**
 * One lookup at the domain's own nameservers, so what was just changed shows at
 * once: a caching resolver would hold the old answer for its TTL. If they can't
 * be found or won't answer, the usual resolver answers instead.
 */
async function ask(name: string, kind: Kind): Promise<string[]> {
  const one = (r: dns.Resolver) => (kind === 'CNAME' ? r.resolveCname(name) : kind === 'A' ? r.resolve4(name) : r.resolve6(name))
  const tidy = (list: string[]) => list.map((n) => n.replace(/\.$/, '').toLowerCase())
  // Two of them at most, so one that doesn't answer costs three seconds, once.
  const servers = (await zoneServers(name).catch(() => [] as string[])).slice(0, 2)
  const key = servers.join(',')
  if (servers.length && (silent.get(key) ?? 0) < Date.now()) {
    const own = new dns.Resolver({ timeout: 1_500, tries: 1 })
    own.setServers(servers)
    try {
      return tidy(await one(own))
    } catch (e) {
      const code = (e as { code?: string }).code ?? ''
      if (NOTHING.has(code)) return []
      if (code === 'ETIMEOUT' || code === 'ECONNREFUSED') silent.set(key, Date.now() + 10 * 60_000)
    }
  }
  return one(resolver).then(tidy, () => [])
}

/** `settled`: it points here and, a wildcard, has its challenge delegated: nothing left to change. */
type DnsSeen = { pointsHere: boolean; cname: string | null; addresses: string[]; delegated: boolean; proxied: boolean; problem: string | null; settled: boolean; zone: string | null; host: 'cloudflare' | null }

/**
 * Where a domain points now, asked of its own nameservers: here if a CNAME on
 * the way names the base domain or a name under it (followed eight deep at
 * most), or its A records are all the install's and it has no AAAA records;
 * and whether its `_acme-challenge` is delegated to the install. A wildcard is
 * looked up through a name it covers. `problem` is what to fix, in a few words.
 */
async function look(domain: string): Promise<DnsSeen> {
  const [s, ours] = await Promise.all([settings(), addresses().catch(() => [] as string[])])
  const base = s.base_domain
  const under = (n: string) => n === base || n.endsWith(`.${base}`)
  const bare = domain.replace(/^\*\./, '')
  let name = domain.startsWith('*.') ? `forkrail-check.${bare}` : domain
  const chain: string[] = []
  let a: string[] = []
  let aaaa: string[] = []
  const challenge = ask(`_acme-challenge.${bare}`, 'CNAME')
  for (let hop = 0; hop <= 8; hop++) {
    const cname = hop < 8 ? await ask(name, 'CNAME') : []
    if (cname.length) {
      name = cname[0]
      chain.push(name)
      if (under(name)) break
      continue
    }
    const answers = await Promise.all([ask(name, 'A'), ask(name, 'AAAA')])
    a = answers[0]
    aaaa = answers[1]
    break
  }
  const here = chain.some(under)
  const foreign = a.filter((ip) => !ours.includes(ip))
  const pointsHere = here || (a.length > 0 && !foreign.length && !aaaa.length)
  const proxied = !pointsHere && a.some(cloudflare)
  const problem = pointsHere
    ? null
    : proxied
      ? "Turn off Cloudflare's proxy for this record (DNS only)"
      : !chain.length && !a.length && !aaaa.length
        ? 'No DNS records yet'
        : chain.length && !a.length
          ? `It's a CNAME to ${chain[chain.length - 1]}`
          : foreign.length
            ? `It points to ${foreign.join(', ')}`
            : 'Remove its AAAA (IPv6) records'
  const delegated = (await challenge).includes(acmeDelegation(domain, base))
  const zone = await zoneOf(bare).catch(() => null)
  return {
    zone: zone?.zone ?? null,
    host: zone?.host ?? null,
    pointsHere,
    cname: chain[0] ?? null,
    addresses: a,
    delegated,
    proxied,
    problem,
    settled: pointsHere && (delegated || !domain.startsWith('*.')),
  }
}

/** Looked at again after 2 s while a domain isn't set up yet, after 30 s once it is. */
const dnsCheck = kept(look, (seen) => (seen.settled ? 30_000 : 2_000))

/**
 * How long a list waits for a domain's live DNS look before answering without
 * it: a domain just added, or slow nameservers, never hold up the page. The
 * look goes on, and the next poll has it.
 */
const DNS_WAIT_MS = 1_200

/** Each domain's latest finished DNS look: what a list shows while a newer one is still on its way. */
const lastSeen = new Map<string, DnsSeen>()

/** When this server last asked the router to look at a domain again, by name. */
const kicked = new Map<string, number>()
const KICK_MS = 30_000

/**
 * DNS is right now, and the router's last look said it wasn't: have it look
 * again at once (the control function's `check`, as the dashboard), so the
 * certificate is issued within seconds instead of at its next try. Each ask
 * writes `state/routes.json`: at most once every 30 s a domain, counting a
 * check anyone asked for.
 */
async function kick(domain: string, requested: number | null) {
  // A laptop's dev server reading the live state asks nothing of the install's own function by itself.
  if (!process.env.AWS_LAMBDA_FUNCTION_NAME && !process.env.FORKRAIL_CONTROL_CMD) return
  const now = Date.now()
  if ((kicked.get(domain) ?? 0) > now - KICK_MS || (requested ?? 0) > now - KICK_MS) return
  kicked.set(domain, now)
  try {
    await controlLater({ action: 'domains', op: 'check', domain }, 'dashboard')
  } catch (e) {
    console.error(`domains: asking the router to look at ${domain} again: ${(e as Error).message}`)
  }
}

const PRODUCTION = { kind: 'production' } as const

/** One custom domain as the pages show it: what it does, whether its DNS points here, its certificate, and the records it needs. */
async function customDomain(name: string, entry: RouteDomain, r: Routes, base: string, ips: string[]): Promise<Domain> {
  const requested = entry.checked_at ? ms(entry.checked_at) : null
  const recent = requested !== null && Date.now() - requested < RECHECK_MS
  const wildcard = name.startsWith('*.')
  const looking = dnsCheck(name, entry.checked_at ?? entry.added_at ?? '').then(
    (seen) => {
      lastSeen.set(name, seen)
      return seen
    },
    () => null,
  )
  // A name one label under the install's base (`dashboard.forkrail.com`) is served with the base's
  // wildcard certificate: the router gets it no certificate of its own and writes no status for it.
  const underBase = !wildcard && name.endsWith(`.${base}`) && !name.slice(0, -base.length - 1).includes('.')
  const [status, answered] = await Promise.all([
    underBase ? null : recent ? readStatus(name) : certStatus(name),
    Promise.race([looking, new Promise<undefined>((done) => setTimeout(done, DNS_WAIT_MS))]),
  ])
  // undefined: never looked up yet here.
  const seen = answered === undefined ? lastSeen.get(name) : answered
  const pem = await certificate(underBase ? `${base}|wildcard` : `${name}|${status?.not_before ?? ''}|${entry.checked_at ?? ''}`).catch(() => null)
  const found = status?.dns
  // The live look decides; the router's last one only when that failed.
  const pointsHere = seen ? seen.pointsHere : !!found?.points_here
  const delegated = seen ? seen.delegated : !!found?.delegated
  if (status && (status.state === 'invalid' || status.state === 'pending') && (pointsHere || delegated)) await kick(name, requested)
  // The certificate: the router's word on it when there is one, the file in S3 before that.
  let cert: Domain['cert'] = null
  let certificateState: Domain['certificate']
  if (status) {
    if ((status.state === 'issued' || status.state === 'renewal_failed') && status.not_after) {
      cert = { issuer: pem?.issuer ?? "Let's Encrypt", expiresAt: ms(status.not_after), issuedAt: status.not_before ? ms(status.not_before) : (pem?.issuedAt ?? null) }
    }
    certificateState = status.state === 'issued' ? 'issued' : status.state === 'renewal_failed' ? 'renewal-failed' : status.state === 'pending' ? 'pending' : 'none'
  } else {
    cert = pem
    certificateState = pem ? 'issued' : pointsHere || (wildcard && delegated) ? 'pending' : 'none'
  }
  return {
    name,
    project: entry.project,
    kind: 'custom',
    mode: entry.redirect ? { kind: 'redirect', to: entry.redirect.to, status: entry.redirect.status ?? 308 } : entry.branch ? { kind: 'branch', branch: entry.branch } : PRODUCTION,
    wildcard,
    // Not looked up yet, and the router hasn't either: say so rather than guess.
    config: seen === undefined && !found ? 'checking' : pointsHere ? 'valid' : 'invalid',
    certificate: certificateState,
    serves: r.hosts[name] ?? null,
    records: domainRecords(name, entry.project, base, ips),
    dns: {
      pointsHere,
      cname: (seen ? seen.cname : found?.cname) ?? null,
      addresses: (seen ? seen.addresses : found?.addresses) ?? [],
      delegated,
      cloudflare: !!found?.cloudflare,
      proxied: !!seen?.proxied,
      problem: seen?.problem ?? null,
      zone: seen?.zone ?? null,
      host: seen?.host ?? null,
    },
    cert,
    check: status
      ? { method: status.method ?? null, at: ms(status.checked_at), next: status.next_check_at ? ms(status.next_check_at) : null, every: status.every_s ?? null, error: status.error ?? null }
      : null,
    checkRequestedAt: requested,
    addedAt: entry.added_at ? ms(entry.added_at) : null,
    addedBy: entry.added_by ?? null,
  }
}

/** Every custom domain, or a project's, then each project's built-in `<project>.<base>`. */
export async function domainsOf(project?: string): Promise<Domain[]> {
  const [r, s, files, ips] = await Promise.all([routesNow(), settings(), projectFiles(), addresses().catch(() => [] as string[])])
  const base = s.base_domain
  const byName = new Map(files.map((f) => [f.name, f]))
  const entries = Object.entries(r.domains ?? {})
  // A domain whose project has no file any more still shows, so it can be removed.
  const names = project ? [project] : [...new Set([...files.map((f) => f.name), ...entries.map(([, d]) => d.project)])]
  const lists = await Promise.all(
    names.map(async (p) => {
      const own = entries.filter(([, d]) => d.project === p).sort(([a], [b]) => domainOrder(a, b))
      const custom = await Promise.all(own.map(([name, entry]) => customDomain(name, entry, r, base, ips)))
      const f = byName.get(p)
      if (!f) return custom
      const builtIn: Domain = {
        name: `${p}.${base}`,
        project: p,
        kind: 'forkrail',
        mode: PRODUCTION,
        wildcard: false,
        config: 'valid',
        certificate: 'issued',
        serves: f.production ?? null,
        records: ips.map((ip) => ({ type: 'A', fqdn: `*.${base}`, name: '*', value: ip, purpose: 'serve', required: true })),
        dns: { pointsHere: true, cname: null, addresses: ips, delegated: false, cloudflare: false, proxied: false, problem: null, zone: null, host: null },
        // The wildcard certificate for every built-in domain lives under the base domain.
        cert: await certificate(`${base}|`).catch(() => null),
        check: null,
        checkRequestedAt: null,
        addedAt: ms(f.created),
        addedBy: null,
      }
      return [...custom, builtIn]
    }),
  )
  return lists.flat()
}

/**
 * What adding `input` to `project` would take: the name as it would be added,
 * why it can't be (the CLI checks the same), the records it needs, the name
 * usually added beside it, and what the project's domains may do (follow a
 * branch, redirect to one of its own).
 */
export async function domainPlan(input: string, project: string): Promise<DomainPlan> {
  const [r, s, files, ips] = await Promise.all([routesNow(), settings(), projectFiles(), addresses().catch(() => [] as string[])])
  const file = files.find((f) => f.name === project)
  return planOf(input, project, s.base_domain, ips, r.domains ?? {}, file?.git, file ? titleOf(file) : null)
}

/** The certificates' files: the infrastructure page asks every 15 s, and a new certificate may wait a minute to show. */
const certKeys = cached(60_000, () => listKeys('state/certs/'))

export async function certificates() {
  const base = (await settings()).base_domain
  const keys = await certKeys()
  const domains = [...new Set(keys.filter((k) => k.endsWith('/cert.pem')).map((k) => k.split('/')[2]))]
  const certs = await Promise.all(domains.map(async (d) => ({ name: d, cert: await certificate(`${d}|`).catch(() => null) })))
  return certs
    .filter((c): c is { name: string; cert: { issuer: string; expiresAt: number; issuedAt: number } } => !!c.cert)
    .map((c) => ({ name: c.name === base ? `*.${base}` : c.name, domains: 1, issuer: c.cert.issuer, expiresAt: c.cert.expiresAt }))
    .sort((a, b) => a.expiresAt - b.expiresAt)
}

/* ── env: names only ─────────────────────────────────────────── */

const ENV_TARGETS = ['production', 'preview', 'development'] as const

/** The names a project file lists for `target`: `env_names`, else the keys of an old `env` (which had no Development). */
function envNames(f: ProjectFile, target: (typeof ENV_TARGETS)[number]): string[] {
  if (f.env_names) return f.env_names[target] ?? []
  return typeof f.env === 'object' && target !== 'development' ? Object.keys(f.env?.[target] ?? {}) : []
}

/** Each Git branch's own preview names, by branch. */
function branchNames(f: ProjectFile): [string, string[]][] {
  return Object.entries(f.env_names?.branches ?? {}).filter(([, names]) => Array.isArray(names) && names.length > 0)
}

/** A project's names per environment, and per branch its previews' own, for `forkrail env ls`; null without such a project. */
export async function envNamesOf(project: string) {
  const f = (await projectFiles()).find((x) => x.name === project)
  return f ? { ...Object.fromEntries(ENV_TARGETS.map((t) => [t, envNames(f, t)])), branches: Object.fromEntries(branchNames(f)) } : null
}

/** A project's settings, for `forkrail project NAME`; null without such a project. */
export async function projectSettings(project: string) {
  const [files, r] = await Promise.all([projectFiles(), routes()])
  const f = files.find((x) => x.name === project)
  if (!f) return null
  return {
    display_name: titleOf(f) ?? null,
    memory_mb: f.memory_mb ?? null,
    max_duration_s: f.max_duration_s ?? null,
    concurrent: f.fluid ?? null,
    // The same, under the name CLIs from before concurrent compute read.
    fluid: f.fluid ?? null,
    max_inflight: f.max_inflight ?? null,
    role: f.role ?? null,
    egress: f.egress ?? [],
    framework: f.framework ?? null,
    // Build and Output Settings: null is the framework's own.
    build: { build_command: f.build_command ?? null, install_command: f.install_command ?? null, output_directory: f.output_directory ?? null },
    auto_assign_domains: f.auto_assign_domains !== false,
    skew: skewView(skewOf(r, f)),
    keep_warm: keepWarmOf(r, f.name),
    analytics: analyticsOf(r, f.name),
    // Function regions: empty for the default, the home region alone.
    regions: f.regions ?? [],
    home_region: HOME,
  }
}

/** A project's variables, by name: the dashboard never has their values. */
export async function envOf(project: string): Promise<EnvVar[]> {
  const f = (await projectFiles()).find((x) => x.name === project)
  if (!f) return []
  const keys = new Map<string, EnvVar['targets']>()
  for (const t of ENV_TARGETS) {
    for (const k of envNames(f, t)) keys.set(k, [...(keys.get(k) ?? []), t])
  }
  const general: EnvVar[] = [...keys.entries()].map(([key, targets]) => ({ key, targets, updatedAt: 0, secret: true, preview: '' }))
  // A branch's own are rows of their own, after the general one of the same name.
  const branches: EnvVar[] = branchNames(f).flatMap(([branch, names]) => names.map((key) => ({ key, targets: ['preview'] as EnvVar['targets'], branch, updatedAt: 0, secret: true, preview: '' })))
  return [...general, ...branches].sort((a, b) => a.key.localeCompare(b.key) || (a.branch ?? '').localeCompare(b.branch ?? ''))
}

/** Every variable name in use, with the projects that set it. */
export async function envAcross() {
  const files = await projectFiles()
  const by = new Map<string, { targets: Set<string>; projects: string[] }>()
  for (const f of files) {
    const named: [string, string][] = [...ENV_TARGETS.flatMap((t) => envNames(f, t).map((k) => [k, t] as [string, string])), ...branchNames(f).flatMap(([, names]) => names.map((k) => [k, 'preview'] as [string, string]))]
    for (const [k, t] of named) {
      const e = by.get(k) ?? { targets: new Set(), projects: [] }
      e.targets.add(t)
      if (!e.projects.includes(f.name)) e.projects.push(f.name)
      by.set(k, e)
    }
  }
  return [...by.entries()]
    .sort((a, b) => b[1].projects.length - a[1].projects.length || a[0].localeCompare(b[0]))
    .map(([key, e]) => ({ key, targets: [...e.targets] as EnvVar['targets'], projects: e.projects.sort(), updatedAt: 0, secret: true, preview: '' }))
}

/** deployment id → production or preview, for log rows from before the router tagged them. */
export async function deploymentTargets(): Promise<Map<string, string>> {
  const r = await routes()
  return new Map(Object.entries(r.deployments).map(([id, d]) => [id, d.target ?? 'production']))
}

/* ── Next.js ─────────────────────────────────────────────────── */

/**
 * A Next deployment's manifest (`next.json`, crates/cli/src/next.rs), as JSON.
 * `forkrail build` leaves it in the build folder and publishing doesn't yet
 * put it anywhere this server's role reads, so there is none to return: the
 * deployment's page then shows what its record's `outline` lists. When it's
 * published, this is the one place that reads it.
 */
async function nextManifest(_id: string): Promise<unknown> {
  return null
}

/** What a Next deployment's build made; null for another framework's, or while its manifest can't be read. */
export async function nextBuild(id: string): Promise<NextBuild | null> {
  const rec = await deploymentRecord(id).catch(() => null)
  if (!rec || rec.framework !== 'Next.js') return null
  const manifest = readManifest(await nextManifest(id))
  if (!manifest) return null
  const server = rec.next?.server
  return buildOf(manifest, server === 'standalone' || server === 'handlers' ? server : null)
}

/**
 * What the routers keep for a Next deployment. They hold it on their own
 * disks and nothing lists it for this server yet: null, and the cache page
 * shows what the request log says and the purges instead.
 */
export async function nextCacheStore(_project: string, _deployment: string, _environment: 'production' | 'preview'): Promise<CacheStore | null> {
  return null
}

/**
 * What the routers' keeper is doing for a project's production deployment.
 * It's in each router's memory and nothing reports it yet: null, and the
 * settings page shows the setting without its state.
 */
export async function keepWarmState(_project: string): Promise<KeepWarmState | null> {
  return null
}
