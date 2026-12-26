/*
 * The real thing: S3 state for projects, deployments, domains and env names
 * (state.ts), ClickHouse for traffic, logs and cost (metrics.ts), and the AWS
 * APIs for the operator's infrastructure page (infra.ts).
 */

import { roster } from './people.ts'
import type { Deployment, Framework, GitFolders, GitRepos, LineFilters, LogFilters, ProjectRef, ProjectSummary, Range, RegionStatus, RequestLog, ScheduleList, ScheduleRun, SourceFile, SourceListing, Usage, UsageQuery } from '../lib/data/types.ts'
import { OWN_PROJECT } from './own.ts'
import type { RunsQuery } from '../lib/schedules.ts'
import { monthCost } from '../lib/allowances.ts'
import { filterUsage } from '../lib/usage.ts'
import { frameworkOf } from '../lib/frameworks.ts'
import { favicon } from './icon.ts'
import { HOME_REGION, behind, cached, cachedBy } from './aws.ts'
import type { Role } from './accounts.ts'
import { type ActRequest, type AskedVia, type ControlResult, type DeletedProject, type DeployHooksOp, type FirewallOp, control } from './control.ts'
import { partition, writeMany } from './web-table.ts'
import { type Dimension, type FwEvent, type FwInspect, type FwOverview, type FwRange, type FwShield, type TopList, type TrafficAction, fwWindow } from '../lib/firewall.ts'
import * as fw from './firewall.ts'
import { type RetentionOp, looksOnly } from '../lib/retention.ts'
import type { CacheOp } from '../lib/next.ts'
import { type SpendOp, type SpendState, withBuilds } from '../lib/spend.ts'
import { spendMonth, spendView } from './spend.ts'
import * as up from './updates.ts'
import type { UpgradeOp } from '../lib/updates.ts'
import { EDGE_CONFIG_LOOKS, type EdgeConfigOp } from '../lib/edge-config.ts'
import { FILES_LOOKS, type FilesOp } from '../lib/files.ts'
import { FIREWALL_LOOKING_OPS, developerRefusal } from './roles.ts'
import * as m from './metrics.ts'
import type { CdnOverview } from '../lib/cdn.ts'
import * as wa from './web-analytics.ts'
import type { WebEnv, WebFilters, WebRange } from '../lib/web-analytics.ts'
import * as sch from './schedules.ts'
import * as st from './state.ts'
import { infrastructure as infra } from './infra.ts'
import { traffic as liveTraffic } from './traffic.ts'
import { warm as warmClickHouse } from './clickhouse.ts'

export const sample = false

/*
 * Everything is cached stale-while-revalidate (aws.ts): a page gets the last
 * answer at once while a fresh one loads in the background, so only the very
 * first visit waits for S3 or ClickHouse. Past the last number, callers wait.
 */
const summaries = cached(10_000, () => m.summaries24h(Date.now()), 5 * 60_000)
const usageCached = cached(60_000, () => m.usage(Date.now()), 10 * 60_000)
/** Past months and custom/rolling windows cached per period so switching months or filtering projects never re-queries ClickHouse or AWS. */
const usagePeriodCached = cachedBy(
  10 * 60_000,
  (key: string) => {
    const [period, from, to] = key.split('|')
    return m.usage(Date.now(), { period: period || undefined, from: from || undefined, to: to || undefined })
  },
  60 * 60_000,
)
const obsCached = cachedBy(
  15_000,
  (key: string) => {
    const [project, range] = key.split('|')
    return m.observability(project || undefined, range as Range, Date.now())
  },
  5 * 60_000,
)
const startsCached = cachedBy(
  15_000,
  (key: string) => {
    const [project, range] = key.split('|')
    return m.starts(project || undefined, range as Range, Date.now())
  },
  5 * 60_000,
)
/** An Observability tab's numbers for a project (or every project, '') and a window, kept 15 s as the others are. */
const byWindow = <T,>(read: (project: string | undefined, range: Range, now: number) => Promise<T>) =>
  cachedBy(
    15_000,
    (key: string) => {
      const [project, range] = key.split('|')
      return read(project || undefined, range as Range, Date.now())
    },
    5 * 60_000,
  )
const functionsCached = byWindow(m.functionStats)
const requestsCached = byWindow(m.requestStats)
const externalCached = byWindow(m.externalStats)
const middlewareCached = byWindow(m.middlewareStats)
const cachePathsCached = byWindow(m.cachePaths)
const cacheSplitCached = cachedBy(
  15_000,
  (key: string) => {
    const [project, range] = key.split('|')
    return m.cacheSplit(project || undefined, range as Range, Date.now())
  },
  5 * 60_000,
)
/**
 * A project's Web Analytics without filters, kept 10 s; a filtered page asks ClickHouse each time.
 * Never served stale: each Lambda environment keeps its own copy, so a stale one would be minutes
 * old on one and fresh on the next, and the page's figures would jump back and forth (aws.ts `cached`).
 */
const webCached = cachedBy(
  10_000,
  (key: string) => {
    const [project, range, env] = key.split('|')
    return wa.webStats(project, range as WebRange, env as WebEnv, {}, Date.now())
  },
  10_000,
)
/** Who's online, kept 5 s and never served older, for the same reason. */
const onlineCached = cachedBy(
  5_000,
  async (key: string) => {
    const [project, env] = key.split('|')
    const at = Date.now()
    return { online: await wa.webOnline(project, env as WebEnv, at), at }
  },
  5_000,
)
const infraCached = cached(10_000, () => infra(), 2 * 60_000)
// The Live traffic tab asks every 5 s; one load serves every owner looking at it.
const trafficCached = cached(4_000, () => liveTraffic(), 60_000)

let warmed = false
/** How long after the first request the heavier warming starts. */
const WARM_LATER_MS = 2_500
/**
 * Start the slow first loads on the server's first request, so the pages after
 * it find them ready: the projects (credentials, the state, small) at once, the
 * rest (every deployment's record, DNS checks, ClickHouse's connections and
 * busiest queries) a moment later. All at once, they took the CPU the first
 * request was waiting on: a fresh environment's first answer took 3-5 s, 1.6-2.6 s
 * of it CPU at 640 MB (Nov 13-14), whatever page it was. Both go to `behind`,
 * so the worker is kept until they're done.
 */
export function warm() {
  if (warmed) return
  warmed = true
  behind(st.listProjects())
  setTimeout(() => {
    behind(Promise.allSettled([st.deploymentsOf(), st.domainsOf(), warmClickHouse().then(() => Promise.allSettled([summaries(), usageCached(), obsCached('|24h')]))]))
  }, WARM_LATER_MS)
}

async function summariesFor(): Promise<ProjectSummary[]> {
  const [projects, all, s24] = await Promise.all([st.listProjects(), st.deploymentsOf(), summaries()])
  return projects.map((project) => {
    const mine = all.filter((d) => d.project === project.name)
    const s = s24.get(project.name)
    return {
      project,
      deployment: mine.find((d) => d.current) ?? mine.find((d) => d.status === 'ready') ?? mine[0] ?? null,
      requests24h: s?.requests24h ?? 0,
      errors24h: s?.errors24h ?? 0,
      p95Ms: s?.p95Ms ?? 0,
      spark: s?.spark ?? Array(24).fill(0),
      building: mine.find((d) => d.status === 'building' || d.status === 'queued') ?? null,
    }
  })
}

/** The month so far for the projects page (lib/allowances.ts monthCost). */
function costOf(u: Usage) {
  return monthCost(u)
}

export async function overview(_now: number) {
  const [list, u, all] = await Promise.all([summariesFor(), usageCached(), st.deploymentsOf()])
  return {
    summaries: list,
    cost: costOf(u),
    previews: all.filter((d) => d.target === 'preview' && !d.current).slice(0, 4),
  }
}

/** What a deployment shows at its address (production's, without an id), looked at once and kept (page-preview.ts). */
export async function preview(name: string, id?: string) {
  return (await import('./page-preview.ts')).pagePreview(name, id)
}

/** A kept screenshot of a deployment's page. */
export async function previewImage(name: string, id: string): Promise<{ body: Buffer; type: string } | null> {
  const body = await (await import('./page-preview.ts')).previewImage(name, id)
  return body ? { body, type: 'image/jpeg' } : null
}

/** A project from the S3 state alone, so its page can draw before any traffic numbers load. */
export async function project(name: string, _now: number) {
  const [p, deployments, s] = await Promise.all([st.getProject(name), st.deploymentsOf(name), st.settings()])
  if (!p) return null
  return { project: p, deployments, domains: [...p.domains, `${p.name}.${s.base_domain}`] }
}

export async function deployments(project: string | undefined, _now: number): Promise<Deployment[]> {
  return st.deploymentsOf(project)
}

export async function deployment(project: string, id: string, _now: number) {
  const [d, p, domains] = await Promise.all([st.getDeployment(project, id), st.getProject(project), st.domainsOf(project)])
  if (!d || !p) return null
  return { deployment: d.deployment, project: p, domains, record: d.record }
}

/** What decided the project's requests over the last day (metrics.ts). */
export const routingTraffic = cachedBy(30_000, (project: string) => m.routingTraffic(project, Date.now()))

/** A deployment's build log after line `after` (server/builds.ts). */
export async function buildLog(id: string, after: number) {
  return (await import('./builds.ts')).buildLog(id, after)
}

export async function logs(o: { project?: string; from: number; to: number; limit: number; filters: LogFilters; now: number }) {
  return m.logSearch(o)
}

/**
 * One poll of the live tail: requests in the window that the page doesn't have
 * yet (`discover`), and new lines and calls of those it has (`known`).
 */
export async function logTail(o: { project?: string; from: number; to: number; filters: LogFilters; known: m.KnownRow[]; discover: boolean; now: number }) {
  const [rows, updates] = await Promise.all([
    o.discover ? m.logSearch({ project: o.project, from: o.from, to: o.to, limit: 200, filters: o.filters, known: o.known.map((k) => k.id) }) : [],
    m.logUpdates({ project: o.project, known: o.known, now: o.now }),
  ])
  return { rows, updates }
}

export async function requestLog(o: { project: string; id: string; time: number; totalMs: number }): Promise<RequestLog | null> {
  return m.requestLog(o)
}

export async function logStats(o: { project?: string; from: number; to: number; bucketMs: number; filters: LogFilters; now: number; sel?: { from: number; to: number } }) {
  return m.logStats(o)
}

/** Printed lines, newest first, for the Runtime logs view. */
export async function lines(o: { project?: string; from: number; to: number; limit: number; filters: LineFilters; beforeUs?: number; now: number }) {
  return m.lineSearch(o)
}

export async function lineStats(o: { project?: string; from: number; to: number; bucketMs: number; filters: LineFilters; now: number; sel?: { from: number; to: number } }) {
  return m.lineStats(o)
}

export async function observability(project: string | undefined, range: Range, _now: number) {
  return obsCached(`${project ?? ''}|${range}`)
}

/** How requests got their worker, and how long the cold ones waited (server/metrics.ts). */
export async function starts(project: string | undefined, range: Range, _now: number) {
  return startsCached(`${project ?? ''}|${range}`)
}

/* ── Next.js: what a build made, what's kept, keep-warm ──────── */

/** What a Next deployment's build made; null while its manifest isn't published where this server reads (server/state.ts). */
export async function nextBuild(_project: string, id: string) {
  return st.nextBuild(id)
}

/** What the cache did with a project's requests over a window, from the request log. */
export async function cacheSplit(project: string | undefined, range: Range, _now: number) {
  return cacheSplitCached(`${project ?? ''}|${range}`)
}

/** A project's CDN section (lib/cdn.ts, metrics.ts `cdnOverview`), kept 15 s. */
const cdnCached = cachedBy(
  15_000,
  (key: string) => {
    const [project, range] = key.split('|')
    return m.cdnOverview(project, range as Range, Date.now())
  },
  5 * 60_000,
)

export async function cdnOverview(project: string, range: Range, _now: number): Promise<CdnOverview | null> {
  return cdnCached(`${project}|${range}`)
}

/* ── the Observability tabs (server/metrics.ts) ──────────────── */

export async function functionStats(project: string | undefined, range: Range, _now: number) {
  return functionsCached(`${project ?? ''}|${range}`)
}

export async function requestStats(project: string | undefined, range: Range, _now: number) {
  return requestsCached(`${project ?? ''}|${range}`)
}

export async function externalStats(project: string | undefined, range: Range, _now: number) {
  return externalCached(`${project ?? ''}|${range}`)
}

export async function middlewareStats(project: string | undefined, range: Range, _now: number) {
  return middlewareCached(`${project ?? ''}|${range}`)
}

export async function cachePaths(project: string | undefined, range: Range, _now: number) {
  return cachePathsCached(`${project ?? ''}|${range}`)
}

/* ── Web Analytics (server/web-analytics.ts) ─────────────────── */

export async function webStats(project: string, range: WebRange, env: WebEnv, filters: WebFilters, now: number) {
  return Object.keys(filters).length ? wa.webStats(project, range, env, filters, now) : webCached(`${project}|${range}|${env}`)
}

export async function webOnline(project: string, env: WebEnv, _now: number) {
  return onlineCached(`${project}|${env}`)
}

/** What the routers keep for a deployment; null while nothing lists it for this server (server/state.ts). */
export async function cacheStore(project: string, deployment: string, environment: 'production' | 'preview', _now: number) {
  return st.nextCacheStore(project, deployment, environment)
}

/** One op on a project's cache, through the control function (crates/cli/src/purge.rs); a developer's purge is refused in `act`. */
export async function cacheOp(op: CacheOp, actor: string, role?: Role): Promise<ControlResult> {
  return act({ action: 'cache', ...op }, actor, role)
}

/** What the keeper is doing for a project's production now; null while no router reports it (server/state.ts). */
export async function keepWarmState(project: string, _now: number) {
  return st.keepWarmState(project)
}

export async function usage(_now: number, query?: UsageQuery) {
  const base = !query?.period ? await usageCached() : await usagePeriodCached(`${query.period}|${query.from ?? ''}|${query.to ?? ''}`)
  return query?.env || query?.projects?.length ? filterUsage(base, query.env, query.projects) : base
}

export async function infrastructure(_now: number) {
  return infraCached()
}

export async function traffic(_now: number) {
  return trafficCached()
}

export async function settings(name: string, _now: number) {
  const project = await st.getProject(name)
  if (!project) return null
  const [env, domains, functions, analytics] = await Promise.all([st.envOf(name), st.domainsOf(name), st.functionSettings(name), st.analyticsOn(name)])
  return { project, env, domains, functions, analytics }
}

/* ── changes, through the control function ───────────────────── */

/**
 * Do something through forkrail's control function, then read the state again.
 * `actor` is who's signed in (their GitHub username): the function logs it, and
 * a redeploy records it as the deployer.
 */
export async function act(request: ActRequest, actor: string, role?: Role): Promise<ControlResult> {
  if (role === 'developer') {
    const refusal = await developerRefusal(request, deploymentTarget)
    if (refusal) return { ok: false, error: refusal, code: 'role' }
  }
  const result = await control(request, actor, 'dashboard', role)
  st.refresh()
  if (request.action === 'schedules') scheduleLists.delete(request.project)
  return result
}

/**
 * Every region functions may run in, and what each still needs before they can
 * (the control function looks: its code bucket, the env var key there). Kept a
 * minute; null from a control function older than function regions.
 */
const regionStatuses = cached(60_000, async (): Promise<RegionStatus[] | null> => {
  const r = await control<{ regions?: RegionStatus[]; sets_up?: boolean }>({ action: 'regions' }, 'dashboard', null)
  const setsUp = r.ok && r.result.sets_up === true
  return r.ok && Array.isArray(r.result.regions) ? r.result.regions.map((x) => ({ region: x.region, router: !!x.router, home: !!x.home, missing: x.missing ?? [], setsUp })) : null
})

/** `fresh` looks again now, as after setting a region up. */
export async function regionStatus(fresh = false): Promise<RegionStatus[] | null> {
  if (fresh) regionStatuses.clear()
  return regionStatuses()
}

/** Whether a deployment is production's or a preview, as its record says now; null if there's none. */
async function deploymentTarget(id: string) {
  return (await st.freshRecord(id))?.target ?? null
}

/* ── deploy hooks ────────────────────────────────────────────── */

/** A project's deploy hooks, from its file (state.ts), so the card draws without the control function. */
export async function deployHooks(project: string) {
  return st.deployHooksOf(project)
}

/** Make or remove a deploy hook through the control function (crates/cli/src/deploy_hooks.rs); a developer is refused in `act`. */
export async function deployHookChange(op: DeployHooksOp, actor: string, role?: Role): Promise<ControlResult> {
  return act({ action: 'deploy_hooks', ...op }, actor, role)
}

/* ── schedules ───────────────────────────────────────────────── */

/**
 * Each project's last ask of its schedules, which the control function reads
 * from its production deployment: kept 5 s, so the pages polling them share
 * one; a change through `act` forgets them. Anyone may look, and the list is
 * the same whoever asks.
 */
const scheduleLists = new Map<string, { at: number; list: Promise<ScheduleList> }>()

export async function schedules(project: string, actor: string, role?: Role): Promise<ScheduleList> {
  const held = scheduleLists.get(project)
  if (held && Date.now() - held.at < 5_000) return held.list
  const list = control<ScheduleList>({ action: 'schedules', op: 'list', project }, actor, 'dashboard', role).then((r) => {
    if (!r.ok) throw new Error(r.error)
    return r.result
  })
  scheduleLists.set(project, { at: Date.now(), list })
  list.catch(() => scheduleLists.delete(project))
  return list
}

/** Each schedule's last runs, oldest first, by key (schedules.ts). */
export const scheduleLast = (project: string, now: number): Promise<Record<string, ScheduleRun[]>> => sch.lastRuns(project, now)

export const scheduleDetail = (project: string, key: string, now: number) => sch.scheduleDetail(project, key, now)

export const scheduleRuns = (o: RunsQuery, _now: number): Promise<ScheduleRun[]> => sch.runsPage(o)

/** What the control function answers for `project_create` (crates/cli/src/connect.rs). */
type CreatedProject = { project: string; git: { repo: string; production_branch: string }; deployment?: { id: string }; deploy_error?: string; env_error?: string }

/**
 * Make a project from a repository the install's GitHub App reaches: connected
 * from the start, with `env` for production and previews, and its production
 * branch building at once. The values go to the control function and are never
 * sent back.
 */
export async function createProject(
  request: { project: string; repo: string; branch?: string; root?: string; workspace?: boolean; env: Record<string, string>; framework?: string; build_command?: string | null; output_directory?: string | null; install_command?: string | null },
  actor: string,
  role?: Role,
) {
  const result = await control<CreatedProject>({ action: 'project_create', ...request }, actor, 'dashboard', role)
  st.refresh()
  if (!result.ok) return { ok: false as const, error: result.error }
  const made = result.result
  return { ok: true as const, project: made.project, repo: made.git.repo, branch: made.git.production_branch, deployment: made.deployment?.id ?? null, deployError: made.deploy_error ?? null, envError: made.env_error ?? null }
}

/** What the control function answers for `project_new` (crates/cli/src/templates.rs). */
type MadeProject = { project: string; deployment?: { id: string }; deploy_error?: string }

export async function newProject(request: { project: string; template?: string }, actor: string, role?: Role) {
  const result = await control<MadeProject>({ action: 'project_new', ...request }, actor, 'dashboard', role)
  st.refresh()
  if (!result.ok) return { ok: false as const, error: result.error }
  const made = result.result
  return { ok: true as const, project: made.project, deployment: made.deployment?.id ?? null, deployError: made.deploy_error ?? null }
}

/**
 * Delete a project through the control function, then what only the dashboard
 * keeps of it: its protection password, bypass names and share links.
 */
export async function deleteProject(project: string, actor: string, role?: Role, via: AskedVia = 'dashboard'): Promise<{ ok: true; deleted: DeletedProject } | { ok: false; error: string; code?: string }> {
  const result = await control<DeletedProject>({ action: 'project_delete', project }, actor, via, role)
  st.refresh()
  if (!result.ok) return { ok: false, error: result.error, code: result.code }
  try {
    const kept = await partition(`protection#${project}`, '')
    if (kept.length) await writeMany(kept.map((i) => ({ delete: { pk: i.pk, sk: i.sk } })))
  } catch (e) {
    console.warn(`deleting ${project}'s protection items: ${(e as Error).message}`)
  }
  return { ok: true, deleted: result.result }
}

/** What the control function answers for `git_repos` (crates/cli/src/connect.rs). */
type RepoListing = {
  app: { name: string; url: string; install_url: string }
  accounts: { installation_id: number; login: string; avatar: string | null; organization: boolean; all: boolean; manage_url: string; suspended: boolean }[]
  repos: { id: number; full_name: string; private: boolean; default_branch: string; pushed_at: string | null; html_url: string }[]
  total: number
}

/**
 * The repositories a project can be connected to: what the install's GitHub App
 * was given on GitHub, asked through the control function, which holds the
 * app's key. `fresh` asks GitHub again now (someone just changed what it reaches).
 */
export async function gitRepos(query: string, fresh: boolean, actor: string): Promise<GitRepos> {
  if (!(await (await import('./github.ts')).app())) return { app: null, accounts: [], repos: [], total: 0 }
  const r = await control<RepoListing>({ action: 'git_repos', query, fresh }, actor)
  if (!r.ok) throw new Error(r.error)
  const l = r.result
  return {
    app: { name: l.app.name, url: l.app.url, installUrl: l.app.install_url },
    accounts: l.accounts.map((a) => ({ login: a.login, avatar: a.avatar, organization: a.organization, all: a.all, manageUrl: a.manage_url, suspended: a.suspended })),
    repos: l.repos.map((x) => ({ id: x.id, fullName: x.full_name, private: x.private, defaultBranch: x.default_branch, pushedAt: x.pushed_at ? Date.parse(x.pushed_at) : null, url: x.html_url })),
    total: l.total,
  }
}

/** A repository's folders and the apps in them; the control function keeps a commit's a while. */
export async function gitFolders(repo: string, branch: string | undefined, actor: string): Promise<GitFolders> {
  const r = await control<GitFolders>({ action: 'git_folders', repo, branch }, actor)
  if (!r.ok) throw new Error(r.error)
  return r.result
}

/** A deployment's files; they never change, so each listing is kept a while (for whoever asks next, too). */
const listings = cachedBy(10 * 60_000, async (id: string) => {
  const r = await control<SourceListing>({ action: 'source_list', id }, 'dashboard')
  if (!r.ok) throw new Error(r.error)
  return r.result
})

export async function sourceList(id: string): Promise<SourceListing> {
  return listings(id)
}

/** A deployment's static files, from its manifest (state.ts). */
export async function staticAssets(id: string, _project: string) {
  return st.staticAssets(id)
}

export async function sourceFile(id: string, path: string, actor: string): Promise<SourceFile> {
  const r = await control<SourceFile>({ action: 'source_file', id, path }, actor)
  if (!r.ok) throw new Error(r.error)
  return r.result
}

/* ── what each project is built with, and its logo ───────────── */

let fastapi = new Set<string>()
let fastapiAsked = 0
/**
 * The projects known to be FastAPI from their traffic, for deployments whose
 * record names no framework. Asked every six hours and never waited on for
 * long: until it answers, such an API shows its runtime.
 */
async function fastapiSet() {
  if (Date.now() - fastapiAsked > 6 * 60 * 60_000) {
    const first = fastapiAsked === 0
    fastapiAsked = Date.now()
    const load = m.fastapiProjects().then(
      (set) => void (fastapi = set),
      () => void (fastapiAsked = 0),
    )
    if (first) await Promise.race([load, new Promise((done) => setTimeout(done, 1_500))])
  }
  return fastapi
}

export async function projectNames(_now: number): Promise<ProjectRef[]> {
  const [projects, s, r, fast] = await Promise.all([st.listProjects(), st.settings(), st.routes(), fastapiSet()])
  return Promise.all(
    projects.map(async (p) => {
      const site = !!r.deployments[p.production]?.static
      // What the deployment's record names, if the CLI that made it recorded one. Before that
      // it named only websites' frameworks, so an older API's is read from its traffic.
      const recorded = p.production ? (await st.deploymentRecord(p.production).catch(() => null))?.framework : undefined
      const python = p.runtime.startsWith('python')
      const own: Framework = p.runtime === 'static' ? 'static' : python ? (!recorded && fast.has(p.name) ? 'fastapi' : 'python') : p.runtime.startsWith('provided') ? 'go' : 'node'
      // The frameworks the CLI records that have a mark here; any other shows its runtime's.
      const framework: Framework = frameworkOf(recorded) || own
      return {
        name: p.name,
        kind: p.kind,
        domain: p.domains[0] ?? `${p.name}.${s.base_domain}`,
        production: p.production,
        runtime: p.runtime,
        memoryMb: p.memoryMb,
        maxDurationS: p.maxDurationS,
        site,
        framework,
        own: p.name === OWN_PROJECT,
        analytics: st.analyticsOf(r, p.name),
      }
    }),
  )
}

/** The renamed projects: id → the name they're shown by (state.ts). */
export async function projectTitles(): Promise<Record<string, string>> {
  return st.projectTitles()
}

/** A favicon is kept for as long as its deployment serves production: the key holds its id. */
const iconOf = cachedBy(24 * 60 * 60_000, (key: string) => favicon(key.split('|')[0]))

/** A website project's favicon and the deployment it was read from; null for an API, or a site without one. */
export async function icon(name: string) {
  const p = await st.getProject(name)
  if (!p || !p.production || !(await st.isSite(p))) return null
  const found = await iconOf(`${await st.primaryDomain(p)}|${p.production}`)
  return found ? { icon: found, production: p.production } : null
}

/** The install's team and its members (`people.ts`). Before the first owner signs in it has no name of its own. */
export async function team() {
  const [s, r] = await Promise.all([st.settings(), roster()])
  return {
    team: { slug: r.team?.slug ?? 'team', name: r.team?.name ?? 'Your team', hosting: { kind: 'own-aws' as const, profile: 'forkrail', regions: [HOME_REGION, ...(s.regions ?? [])] as ('us-east-1' | 'us-west-1')[] }, createdAt: r.team?.createdAt ?? 0 },
    members: r.members,
    stored: r.stored,
  }
}

export async function domains(project: string | undefined, _now: number) {
  return st.domainsOf(project)
}

/** What adding a domain to a project would take, before it's added (state.ts). */
export async function domainPlan(domain: string, project: string) {
  return st.domainPlan(domain, project)
}

export async function env(project: string | undefined, _now: number) {
  if (!project) return { own: [], shared: await st.envAcross() }
  return { own: await st.envOf(project), shared: [] }
}

export async function projectCount(_now: number) {
  return (await st.listProjects()).length
}

/* ── retention ───────────────────────────────────────────────── */

/**
 * One op on how long deployments are kept, through the control function
 * (crates/cli/src/retention.rs). Looking and dry runs go straight there; a
 * change goes through `act`, which holds a developer to restoring previews and
 * reads the state again after.
 */
export async function retention(op: RetentionOp, actor: string, role?: Role): Promise<ControlResult> {
  if (looksOnly(op)) return control({ action: 'retention', ...op }, actor, 'dashboard', role)
  return act({ action: 'retention', ...op }, actor, role)
}

/* ── spend ───────────────────────────────────────────────────── */

/**
 * Spend protection as the routers apply it: the settings from the routing
 * table (read each second, as the routers read it) and the month's metered
 * spend from their ledger.
 */
export async function spend(now: number): Promise<SpendState> {
  const [routes, projects, spent] = await Promise.all([st.routesNow(), st.listProjects(), spendMonth()])
  const view = spendView(routes)
  return { now, view, spent: withBuilds(spent, view), names: projects.map((p) => p.name).sort() }
}

/**
 * One op through the control function (crates/cli/src/spend.rs): it changes
 * the routing table, and sets or clears the functions' reserved concurrency
 * for a pause or a resume. Its answer is the settings after it.
 */
export async function spendOp(op: SpendOp, actor: string, role?: Role): Promise<ControlResult> {
  if (op.op === 'get') return control({ action: 'spend', ...op }, actor, 'dashboard', role)
  return act({ action: 'spend', ...op }, actor, role)
}

/* ── updates ─────────────────────────────────────────────────── */

/** Which release runs, the newest out, and an upgrade as it goes (server/updates.ts). */
export function updates(now: number, owner: boolean) {
  return up.updates(now, owner)
}

/**
 * Hand an upgrade, a going back, a try again or a check to the install's
 * upgrader, through the control function (an owner's; it checks again). It
 * answers at once: the run shows in the next read of the page.
 */
export async function upgradeOp(op: UpgradeOp, actor: string, role?: Role): Promise<ControlResult> {
  const result = await control({ action: 'upgrade', ...op }, actor, 'dashboard', role)
  up.forget()
  return result
}

/* ── Edge Config and Files ───────────────────────────────────── */

/**
 * One op on the install's Edge Config stores, through the control function
 * (crates/cli/src/edge_config.rs). Looking is anyone's and changes no state
 * the pages cache; a developer is refused a change in `act`, and the control
 * function checks again.
 */
export async function edgeConfig(op: EdgeConfigOp, actor: string, role?: Role): Promise<ControlResult> {
  if (EDGE_CONFIG_LOOKS.includes(op.op)) return control({ action: 'edge_config', ...op }, actor, 'dashboard', role)
  return act({ action: 'edge_config', ...op }, actor, role)
}

/** One op on the install's Files stores (crates/cli/src/files.rs), as `edgeConfig`: a folder is looked into often. */
export async function files(op: FilesOp, actor: string, role?: Role): Promise<ControlResult> {
  if (FILES_LOOKS.includes(op.op)) return control({ action: 'files', ...op }, actor, 'dashboard', role)
  return act({ action: 'files', ...op }, actor, role)
}

/* ── the firewall ────────────────────────────────────────────── */

/**
 * One op on a project's firewall, through the control function
 * (crates/cli/src/firewall.rs): a developer is refused a change there and in
 * `act`. What it did shows in the next read; the traffic below is the logs'.
 */
export async function firewall(project: string | null, op: FirewallOp, actor: string, role?: Role): Promise<ControlResult> {
  // Without a project, the install's (the limits).
  const scope = project ? { project } : {}
  // Looking changes nothing, so the state caches `act` clears are kept: the pages ask every minute.
  if (FIREWALL_LOOKING_OPS.includes(op.op)) return control({ action: 'firewall', ...scope, ...op }, actor, 'dashboard', role)
  return act({ action: 'firewall', ...scope, ...op }, actor, role)
}

/*
 * The firewall's traffic, kept 15 s and served up to a minute old while a
 * fresh one loads: the pages poll every 30 s, and a week of a busy project's
 * requests is a few seconds of ClickHouse's time. Keyed by what was asked;
 * the window is worked out when it's read.
 */
const fwOverview = cachedBy(15_000, (key: string) => {
  const [project, range] = JSON.parse(key) as [string, FwRange]
  return fw.overview(project, fwWindow(range, Date.now()))
}, 60_000)
const fwTop = cachedBy(15_000, (key: string) => {
  const [project, range, dim, actions, limit] = JSON.parse(key) as [string, FwRange, Dimension, TrafficAction[] | undefined, number]
  return fw.top(project, fwWindow(range, Date.now()), dim, actions, limit)
}, 60_000)
const fwShield = cachedBy(15_000, (range: FwRange) => fw.shield(fwWindow(range, Date.now())), 60_000)

export const firewallOverview = (project: string, range: FwRange): Promise<FwOverview> => fwOverview(JSON.stringify([project, range]))
export const firewallTop = (project: string, range: FwRange, dim: Dimension, actions: TrafficAction[] | undefined, limit: number): Promise<TopList> =>
  fwTop(JSON.stringify([project, range, dim, actions ?? null, limit]))
export const firewallInspect = (project: string, range: FwRange, dim: Dimension, value: string, by: Dimension): Promise<FwInspect> => fw.inspect(project, fwWindow(range, Date.now()), dim, value, by)
export const firewallEvents = (o: { project: string; range: FwRange; actions?: TrafficAction[]; rule?: string; before?: number }): Promise<FwEvent[]> =>
  fw.events({ ...o, ...fwWindow(o.range, Date.now()) })
export const firewallShield = (range: FwRange): Promise<FwShield> => fwShield(range)
