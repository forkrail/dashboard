/*
 * The seeded sample data (`lib/data/fixtures.ts`) behind the same functions as
 * `live.ts`. Used when FORKRAIL_DATA=sample: offline, or to show the dashboard
 * without an AWS account.
 */

import * as fx from '../lib/data/fixtures.ts'
import { monthCost } from '../lib/allowances.ts'
import type { BuildLogLine, BuildLogPage, Domain, DomainPlan, FunctionSettings, GitFolders, GitRepos, LineFilters, LogFilters, LogUpdate, ProjectRef, Range, RegionSettings, RegionStatus, RequestLog, ScheduleList, ScheduleRun, ScheduleStats, SourceFile, SourceListing, UsageQuery } from '../lib/data/types.ts'
import { awsRegions, FUNCTION_REGIONS } from '../lib/regions.ts'
import { OWN_PROJECT } from './own.ts'
import { LAST_RUNS, LAST_RUNS_DAYS, RUNS_PAGE, type RunsQuery, detailWindow, fillBuckets, runFailed, runSkipped } from '../lib/schedules.ts'
import { type Dimension, type FwEvent, type FwInspect, type FwOverview, type FwRange, type FwShield, type TopList, type TrafficAction, fwWindow } from '../lib/firewall.ts'
import type { ControlResult, DeployHooksOp, FirewallOp } from './control.ts'
import type { Decision, Exception, InstallRetention, Period, Periods, Policy, PolicyChange, ProjectRetention, RetentionOp, RetentionState, Trashed } from '../lib/retention.ts'
import { RETENTION_STATES } from '../lib/retention.ts'
import { domainRecords, planOf } from './domain-records.ts'
import { frameworkOf } from '../lib/frameworks.ts'
import * as fws from './firewall-sample.ts'
import { traffic as sampleTraffic } from './traffic-sample.ts'
import type { Icon } from './icon.ts'
import type { RoutingTraffic } from './metrics.ts'
import type { CacheOp, KeepWarmSetting } from '../lib/next.ts'
import type { SpendOp, SpendState, SpendView } from '../lib/spend.ts'
import type { UpdatesView, UpgradeOp } from '../lib/updates.ts'
import type { EdgeConfigOp } from '../lib/edge-config.ts'
import type { FilesOp } from '../lib/files.ts'
import { monthAround } from './spend.ts'
import * as nx from './next-sample.ts'
import * as cdn from './cdn-sample.ts'
import * as os from './observability-sample.ts'
import * as was from './web-analytics-sample.ts'
import type { WebEnv, WebFilters, WebRange } from '../lib/web-analytics.ts'

export const sample = true

/** The sample's domains with the records each needs, which the fixtures leave out (they need the public suffix list). */
function domainsOf(project: string | undefined, now: number): Domain[] {
  const list = project ? fx.domainsOf(project, now) : fx.allDomains(now)
  return list.map((d) => (d.kind === 'custom' ? { ...d, records: domainRecords(d.name, d.project, 'forkrail.com', fx.SAMPLE_ADDRESSES) } : d))
}

export async function overview(now: number) {
  const u = fx.usage(now)
  return {
    summaries: fx.summaries(now),
    cost: monthCost(u),
    previews: fx
      .listProjects(now)
      .flatMap((p) => fx.deploymentsOf(p.name, now))
      .filter((d) => d.target === 'preview')
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 4),
  }
}

export async function project(name: string, now: number) {
  const project = fx.getProject(name, now)
  if (!project) return null
  return {
    project,
    deployments: fx.deploymentsOf(project.name, now),
    // What production answers on, as live.ts lists it: no redirects, branches' or wildcards.
    domains: fx
      .domainsOf(project.name, now)
      .filter((d) => d.mode.kind === 'production' && !d.wildcard)
      .map((d) => d.name),
  }
}

export async function preview(name: string, id?: string) {
  return fx.pagePreview(name, id, Date.now())
}

/** A sample site's screenshot: a drawing of a page. */
export async function previewImage(name: string, _id: string): Promise<{ body: string; type: string } | null> {
  return { type: 'image/svg+xml', body: fx.sampleShot(name) }
}

/** What decided a sample project's requests over the last day: its share by step, made up. */
export async function routingTraffic(project: string): Promise<RoutingTraffic> {
  const now = Date.now()
  const site = fx.STATIC_SAMPLES.has(project)
  // A framework's site answers through its framework's routes, which come with its build.
  const framework = !site ? fx.SITES[project]?.framework : undefined
  const steps = site
    ? { firewall: 212, rules: 2_140, static: 15_872, router: 391 }
    : framework
      ? { firewall: 96, rules: 1_619, static: 2_311, cache: 1_286, function: 2_834, router: 37 }
      : { firewall: 1_310, rules: 0, function: 51_204, router: 166 }
  const rules = site
    ? [
        { rule: 'redirects[0]', requests: 1_408 },
        { rule: 'cleanUrls', requests: 512 },
        { rule: 'rewrites[1]', requests: 220 },
      ]
    : framework
      ? [
          { rule: `${framework}'s routes[2]`, requests: 1_486 },
          { rule: `${framework}'s routes[0]`, requests: 133 },
        ]
      : []
  return { from: now - 86_400_000, to: now, steps, rules }
}

/** Nothing to warm: the fixtures are in memory. */
export function warm() {}

export async function deployments(project: string | undefined, now: number) {
  const names = project ? [project] : fx.listProjects(now).map((p) => p.name)
  return names.flatMap((p) => fx.deploymentsOf(p, now)).sort((a, b) => b.createdAt - a.createdAt)
}

export async function deployment(project: string, id: string, now: number) {
  const deployment = fx.getDeployment(project, id, now)
  if (!deployment) return null
  const p = fx.getProject(project, now)!
  const config = fx.SAMPLE_CONFIG[project]
  const env = fx.siteEnv(project)
  const schedules = fx.deploymentSchedules(project)
  const record =
    config || env.length || schedules.length ? { sourceSha: deployment.source.packageSha, sameSourceAs: null, envKeys: env, hosts: [deployment.url], config: config ?? null, schedules } : null
  return { deployment, project: p, domains: domainsOf(p.name, now), record }
}

/** The sample build as a kept log: a step line where each step starts, then its lines. */
export async function buildLog(id: string, after: number): Promise<BuildLogPage> {
  const now = Date.now()
  const d = fx
    .listProjects(now)
    .flatMap((p) => fx.deploymentsOf(p.name, now))
    .find((x) => x.id === id)
  if (!d) return { lines: [], more: false, complete: true, kept: false, status: null }
  const build = fx.buildOf(d, now)
  const raw: Omit<BuildLogLine, 'seq'>[] = []
  let at = 0
  let next = 0
  for (const s of build.steps) {
    if (s.status === 'skipped' || s.status === 'waiting') continue
    raw.push({ t: d.createdAt + at, stream: 'step', text: s.name })
    const end = at + (s.ms ?? 0)
    for (; next < build.lines.length && (build.lines[next].t < end || s.status === 'running' || s.status === 'failed'); next++) {
      const l = build.lines[next]
      raw.push({ t: d.createdAt + l.t, stream: l.level === 'error' ? 'stderr' : l.level === 'muted' || l.text.startsWith('warning: ') ? 'forkrail' : 'stdout', text: l.text })
    }
    at = end
  }
  const lines = raw.map((l, i) => ({ ...l, seq: i + 1 })).filter((l) => l.seq > after)
  return { lines, more: false, complete: d.status !== 'building', kept: d.status !== 'building', status: d.status }
}

export async function logs(o: { project?: string; from: number; to: number; limit: number; filters: LogFilters; now: number }) {
  return fx.logSearch(o)
}

/** The sample rows come whole, so the tail only has new ones to add. */
export async function logTail(o: { project?: string; from: number; to: number; filters: LogFilters; known: { id: string }[]; discover: boolean; now: number }) {
  const have = new Set(o.known.map((k) => k.id))
  const rows = o.discover ? fx.logSearch({ ...o, limit: 200 }).filter((r) => !have.has(r.id)) : []
  return { rows, updates: [] as LogUpdate[] }
}

export async function requestLog(_o: { project: string; id: string; time: number; totalMs: number }): Promise<RequestLog | null> {
  return null
}

export async function logStats(o: { project?: string; from: number; to: number; bucketMs: number; filters: LogFilters; now: number; sel?: { from: number; to: number } }) {
  return fx.logStats(o)
}

export async function lines(o: { project?: string; from: number; to: number; limit: number; filters: LineFilters; beforeUs?: number; now: number }) {
  return fx.lineSearch(o)
}

export async function lineStats(o: { project?: string; from: number; to: number; bucketMs: number; filters: LineFilters; now: number; sel?: { from: number; to: number } }) {
  return fx.lineStats(o)
}

export async function observability(project: string | undefined, range: Range, now: number) {
  // Cold starts as the observability page's card counts them (`starts`), as live data has it.
  const obs = fx.observability(project, range, now)
  const s = nx.starts(project, range, now)
  const ran = s.totals.warm + s.totals.thaw + s.totals.cold
  return { ...obs, totals: { ...obs.totals, coldPct: ran ? (s.totals.cold / ran) * 100 : 0 } }
}

export async function starts(project: string | undefined, range: Range, now: number) {
  return nx.starts(project, range, now)
}

/* ── Next.js: what a build made, what's kept, keep-warm (next-sample.ts) ── */

export async function nextBuild(project: string, id: string) {
  return nx.nextBuild(project, id)
}

export async function cacheSplit(project: string | undefined, range: Range, now: number) {
  return os.cacheSplit(project, range, now)
}

/** A project's CDN section: where requests were answered, what the caches did (cdn-sample.ts). */
export async function cdnOverview(project: string, range: Range, now: number) {
  return cdn.cdnOverview(project, range, now)
}

/* ── the Observability tabs (server/observability-sample.ts) ──── */

export async function functionStats(project: string | undefined, range: Range, now: number) {
  return os.functionStats(project, range, now)
}

export async function requestStats(project: string | undefined, range: Range, now: number) {
  return os.requestStats(project, range, now)
}

export async function externalStats(project: string | undefined, range: Range, now: number) {
  return os.externalStats(project, range, now)
}

export async function middlewareStats(project: string | undefined, range: Range, now: number) {
  return os.middlewareStats(project, range, now)
}

export async function cachePaths(project: string | undefined, range: Range, now: number) {
  return os.cachePaths(project, range, now)
}

export async function cacheStore(project: string, deployment: string, environment: 'production' | 'preview', now: number) {
  return nx.cacheStore(project, deployment, environment, now)
}

/** Purges are kept in this server's memory, so the page can be tried; a developer's is refused as on a live install. */
export async function cacheOp(op: CacheOp, actor: string, role?: string): Promise<ControlResult> {
  if (op.op !== 'list' && role !== 'owner' && role !== 'member') return { ok: false, error: "Purging the cache is a member's.", code: 'role' }
  return nx.cacheOp(op, actor)
}

export async function keepWarmState(project: string, now: number) {
  return nx.keepWarmState(project, now)
}

/* ── Web Analytics (server/web-analytics-sample.ts) ───────────── */

export async function webStats(project: string, range: WebRange, env: WebEnv, filters: WebFilters, now: number) {
  return was.webStats(project, range, env, filters, now)
}

export async function webOnline(project: string, env: WebEnv, now: number) {
  return { online: was.webOnline(project, env, now), at: now }
}

export async function usage(now: number, query?: UsageQuery) {
  return fx.usage(now, query)
}

export async function infrastructure(now: number) {
  return fx.infrastructure(now)
}

export async function traffic(now: number) {
  return sampleTraffic(now)
}

export async function settings(name: string, now: number) {
  const project = fx.getProject(name, now)
  if (!project) return null
  const functions: FunctionSettings = {
    memoryMb: project.memoryMb,
    maxDurationS: project.maxDurationS,
    concurrent: project.concurrent,
    maxInflight: sampleInflight.get(name) ?? null,
    framework: null,
    build: { buildCommand: null, outputDirectory: null, installCommand: null },
    production: { id: project.production, memoryMb: project.memoryMb, maxDurationS: project.maxDurationS, concurrent: project.concurrent, framework: fx.getDeployment(name, project.production, now)?.framework },
    pinned: { memoryMb: null, maxDurationS: null, concurrent: null },
    skew: fx.skewOf(name),
    keepWarm: nx.keepWarmOf(name),
    regions: sampleRegions(name, project.regions),
  }
  return { project, env: fx.envOf(project.name, now), domains: domainsOf(project.name, now), functions, analytics: was.analyticsOn(project.name) }
}

/** Sample requests per instance, kept in this server's memory so the Concurrent compute card can be tried. */
const sampleInflight = new Map<string, number>()

/** Sample function regions, kept in this server's memory so the Regions card can be tried. */
const chosenRegions = new Map<string, string[]>()
const SAMPLE_ROUTERS = ['us-east-1', 'us-west-1']
/** Regions set up for functions in the sample install; the others show what they'd need. */
const SAMPLE_READY = ['us-east-1', 'us-west-1', 'eu-central-1', 'ap-south-1', 'ap-southeast-1', 'ap-southeast-2']
/** Regions a project picked here, which a live install sets up as it saves them. */
const sampleSetUp = new Set<string>()

function sampleRegions(name: string, production: string[]): RegionSettings {
  return { chosen: chosenRegions.get(name) ?? [], pinned: null, production, home: 'us-east-1', routers: SAMPLE_ROUTERS }
}

export async function regionStatus(_fresh = false): Promise<RegionStatus[] | null> {
  return FUNCTION_REGIONS.map((r) => ({
    region: r.region,
    router: SAMPLE_ROUTERS.includes(r.region),
    home: r.region === 'us-east-1',
    missing: SAMPLE_READY.includes(r.region) || sampleSetUp.has(r.region) ? [] : [`its code bucket s3://forkrail-artifacts-123456789012-${r.region}`, 'the env var key there (alias/forkrail-env)'],
    setsUp: true,
  }))
}

const SAMPLE = 'This is sample data: changes apply to a live install only.'

export async function act(request: unknown, _actor: string, role?: string): Promise<{ ok: false; error: string; code?: string; keys?: string[] } | { ok: true; result: unknown }> {
  // Keep-warm, Web Analytics and function regions are kept in this server's memory (next-sample.ts, web-analytics-sample.ts), so their cards can be tried.
  const r = request as { action?: string; project?: string; keep_warm?: KeepWarmSetting | null; analytics?: boolean; regions?: string[] | null; max_inflight?: number | null }
  if (r.action === 'settings' && typeof r.project === 'string' && r.keep_warm !== undefined && Object.keys(r).length === 3) {
    if (role !== 'owner' && role !== 'member') return { ok: false, error: "Keep-warm is a member's to change.", code: 'role' }
    return nx.setKeepWarm(r.project, r.keep_warm)
  }
  if (r.action === 'settings' && typeof r.project === 'string' && typeof r.analytics === 'boolean' && Object.keys(r).length === 3) {
    if (role !== 'owner' && role !== 'member') return { ok: false, error: "Web Analytics is a member's to switch.", code: 'role' }
    return was.setAnalytics(r.project, r.analytics)
  }
  // Requests per instance, which a live install applies within seconds (the dashboard sends the other function settings undefined).
  if (r.action === 'settings' && typeof r.project === 'string' && r.max_inflight !== undefined && Object.entries(r).every(([k, v]) => ['action', 'project', 'max_inflight'].includes(k) || v === undefined)) {
    if (role !== 'owner' && role !== 'member') return { ok: false, error: "Requests per instance are a member's to change.", code: 'role' }
    if (r.max_inflight === null) sampleInflight.delete(r.project)
    else sampleInflight.set(r.project, r.max_inflight)
    return { ok: true, result: { project: r.project, max_inflight: r.max_inflight } }
  }
  // Function regions too, setting up the regions that weren't, as a live install does.
  if (r.action === 'settings' && typeof r.project === 'string' && r.regions !== undefined && Object.keys(r).length === 3) {
    if (role !== 'owner' && role !== 'member') return { ok: false, error: "Function regions are a member's to change.", code: 'role' }
    const regions = r.regions === null ? [] : awsRegions(r.regions)
    for (const region of regions) sampleSetUp.add(region)
    if (regions.length) chosenRegions.set(r.project, regions)
    else chosenRegions.delete(r.project)
    return { ok: true, result: { project: r.project, regions, home_region: 'us-east-1' } }
  }
  return { ok: false, error: SAMPLE }
}

export async function createProject(
  _request: unknown,
  _actor: string,
  _role?: string,
): Promise<{ ok: false; error: string } | { ok: true; project: string; repo: string; branch: string; deployment: string | null; deployError: string | null; envError: string | null }> {
  return { ok: false, error: SAMPLE }
}

export async function deleteProject(_project: string, _actor: string, _role?: string): Promise<{ ok: false; error: string } | { ok: true; deleted: import('./control.ts').DeletedProject }> {
  return { ok: false, error: SAMPLE }
}

export async function newProject(
  _request: unknown,
  _actor: string,
  _role?: string,
): Promise<{ ok: false; error: string } | { ok: true; project: string; deployment: string | null; deployError: string | null }> {
  return { ok: false, error: SAMPLE }
}

/** Sample repositories, so the card that connects one can be seen; connecting one is refused like every change. */
export async function gitRepos(query: string, _fresh: boolean, _actor: string): Promise<GitRepos> {
  const now = Date.now()
  const all = ['listings-api', 'search-api', 'dashboard', 'docs', 'reviews-api'].map((name, i) => ({
    id: 9000 + i,
    fullName: `maya/${name}`,
    private: i % 2 === 0,
    defaultBranch: 'main',
    pushedAt: now - (i + 1) * 5 * 3_600_000,
    url: `https://github.com/maya/${name}`,
  }))
  const repos = all.filter((r) => r.fullName.includes(query.trim().toLowerCase()))
  return {
    app: { name: 'forkrail (sample)', url: 'https://github.com/apps/forkrail', installUrl: 'https://github.com/apps/forkrail/installations/new' },
    accounts: [{ login: 'maya', avatar: null, organization: false, all: false, manageUrl: 'https://github.com/settings/installations', suspended: false }],
    repos,
    total: repos.length,
  }
}

/** `maya/dashboard` is a monorepo of several apps; the others are one app each. */
export async function gitFolders(repo: string, branch: string | undefined, _actor: string): Promise<GitFolders> {
  const at = { branch: branch ?? 'main', complete: true }
  if (repo === 'maya/dashboard') {
    return {
      ...at,
      root: 'apps/web',
      apps: [
        { folder: 'apps/admin', framework: 'vite', name: 'Vite' },
        { folder: 'apps/docs', framework: 'astro', name: 'Astro' },
        { folder: 'apps/web', framework: 'nextjs', name: 'Next.js' },
        { folder: 'services/api', framework: 'fastapi', name: 'FastAPI' },
      ],
      folders: [
        ...['apps', 'apps/admin', 'apps/admin/src', 'apps/docs', 'apps/docs/src', 'apps/docs/src/content', 'apps/web', 'apps/web/app', 'apps/web/components', 'apps/web/public'],
        ...['packages', 'packages/config', 'packages/ui', 'packages/ui/src', 'scripts', 'services', 'services/api', 'services/api/app', 'services/api/tests'],
      ],
    }
  }
  if (repo === 'maya/docs') return { ...at, root: '', apps: [{ folder: '', framework: 'astro', name: 'Astro' }], folders: ['public', 'src', 'src/content', 'src/pages'] }
  return { ...at, root: '', apps: [{ folder: '', framework: 'fastapi', name: 'FastAPI' }], folders: ['app', 'app/routers', 'tests'] }
}

/** A sample deployment's static files, made up from its summary. */
export async function staticAssets(id: string, project: string) {
  const d = fx.getDeployment(project, id, Date.now())
  return d ? fx.staticAssetsOf(d) : null
}

export async function sourceList(_id: string): Promise<SourceListing> {
  throw new Error(SAMPLE)
}

export async function sourceFile(_id: string, _path: string, _actor: string): Promise<SourceFile> {
  throw new Error(SAMPLE)
}

export async function projectNames(now: number): Promise<ProjectRef[]> {
  return fx.listProjects(now).map((p) => ({
    name: p.name,
    kind: p.kind,
    domain: p.domains[0] ?? `${p.name}.forkrail.com`,
    production: p.production,
    runtime: p.runtime,
    memoryMb: p.memoryMb,
    maxDurationS: p.maxDurationS,
    site: false,
    // The framework its production deployment recorded, as on a live install; the APIs' from their runtime.
    framework: frameworkOf(fx.getDeployment(p.name, p.production, now)?.framework) ?? (p.runtime === 'static' ? 'static' : p.runtime.startsWith('python') ? 'fastapi' : 'node'),
    own: p.name === OWN_PROJECT,
    analytics: was.analyticsOn(p.name),
  }))
}

/** The renamed sample projects: id → the name they're shown by. */
export async function projectTitles(): Promise<Record<string, string>> {
  return { ...fx.SAMPLE_TITLES }
}

/** The sample projects are all APIs: none has a favicon. */
export async function icon(_name: string): Promise<{ icon: Icon; production: string } | null> {
  return null
}

export async function team() {
  return { team: fx.team(), members: fx.members(), stored: false }
}

export async function domains(project: string | undefined, now: number) {
  return domainsOf(project, now)
}

export async function domainPlan(domain: string, project: string): Promise<DomainPlan> {
  const now = Date.now()
  const all = fx.allDomains(now).filter((d) => d.kind === 'custom')
  const entries = Object.fromEntries(all.map((d) => [d.name, { project: d.project, redirect: d.mode.kind === 'redirect' ? d.mode : undefined }]))
  const git = fx.getProject(project, now)?.git
  return planOf(domain, project, 'forkrail.com', fx.SAMPLE_ADDRESSES, entries, git ? { repo: git.repo, production_branch: git.branch } : null)
}

export async function env(project: string | undefined, now: number) {
  const shared = fx.sharedEnv(now)
  if (!project) return { own: [], shared }
  return { own: fx.envOf(project, now), shared: shared.filter((v) => v.projects.includes(project)) }
}

/* ── deploy hooks ────────────────────────────────────────────── */

/** Kept in this server's memory (notify-sample.ts), so the card can be tried. */
export async function deployHooks(project: string) {
  return (await import('./notify-sample.ts')).deployHooks(project)
}

export async function deployHookChange(op: DeployHooksOp, actor: string, _role?: string): Promise<ControlResult> {
  return (await import('./notify-sample.ts')).deployHookChange(op, actor)
}

/* ── schedules ───────────────────────────────────────────────── */

export async function schedules(project: string, _actor: string, _role?: string): Promise<ScheduleList> {
  return fx.scheduleList(project, Date.now())
}

/** Each sample schedule's last runs, oldest first. */
export async function scheduleLast(project: string, now: number): Promise<Record<string, ScheduleRun[]>> {
  const out: Record<string, ScheduleRun[]> = {}
  for (const row of fx.scheduleRows(project, now - LAST_RUNS_DAYS * 86_400_000, now, now)) {
    const list = (out[row.schedule ?? ''] ??= [])
    if (list.length < LAST_RUNS) list.push(fx.runOf(row))
  }
  for (const list of Object.values(out)) list.reverse()
  return out
}

export async function scheduleDetail(project: string, key: string, now: number) {
  const w = detailWindow(now)
  const runs = fx.scheduleRows(project, w.from, w.to, now).filter((r) => r.schedule === key)
  const started = runs.filter((r) => !runSkipped(r)).map((r) => r.totalMs).sort((a, b) => a - b)
  const delays = runs.flatMap((r) => (r.scheduleDelayMs != null ? [r.scheduleDelayMs] : []))
  const stats: ScheduleStats = {
    runs: runs.length,
    failed: runs.filter(runFailed).length,
    manual: runs.filter((r) => r.scheduleRun?.startsWith('manual-')).length,
    avgMs: started.length ? started.reduce((a, b) => a + b, 0) / started.length : null,
    p95Ms: started.length ? started[Math.min(started.length - 1, Math.floor(started.length * 0.95))] : null,
    avgDelayMs: delays.length ? delays.reduce((a, b) => a + b, 0) / delays.length : null,
  }
  const counts = new Map<number, { t: number; ok: number; client: number; server: number }>()
  for (const r of runs) {
    const t = w.from + Math.floor((r.time - w.from) / w.bucketMs) * w.bucketMs
    const b = counts.get(t) ?? { t, ok: 0, client: 0, server: 0 }
    if (r.status === 0 || r.status >= 500) b.server++
    else if (r.status >= 400) b.client++
    else b.ok++
    counts.set(t, b)
  }
  return { ...w, stats, buckets: fillBuckets(w, [...counts.values()]) }
}

export async function scheduleRuns(o: RunsQuery, now: number): Promise<ScheduleRun[]> {
  return fx
    .scheduleRows(o.project, o.from, Math.min(o.to, o.before ?? Infinity) - (o.before != null ? 1 : 0), now)
    .filter((r) => r.schedule === o.key)
    .map(fx.runOf)
    .filter((r) => (o.kind === 'all' || r.manual === (o.kind === 'manual')) && (o.result === 'all' || runFailed(r) === (o.result === 'failed')))
    .slice(0, RUNS_PAGE)
}

export async function projectCount(now: number) {
  return fx.listProjects(now).length
}

/* ── the firewall ────────────────────────────────────────────── */

/*
 * Made up in firewall-sample.ts: a configuration per project held in this
 * server's memory, with a draft waiting, attack mode on and two system
 * bypasses; changes apply to it as the control function would apply them, so
 * the editor can be tried. Its traffic is seeded, minute by minute.
 */

export async function firewall(project: string | null, op: FirewallOp, actor: string, role?: string) {
  if (op.op === 'limits' && role !== 'owner') return { ok: false as const, error: "the install's firewall is an owner's to change" }
  return fws.firewallSample(project, op, actor)
}

export async function firewallOverview(project: string, range: FwRange): Promise<FwOverview> {
  return fws.sampleOverview(project, fwWindow(range, Date.now()))
}

export async function firewallTop(project: string, range: FwRange, dim: Dimension, actions: TrafficAction[] | undefined, limit: number): Promise<TopList> {
  return fws.sampleTop(project, fwWindow(range, Date.now()), dim, actions, limit)
}

export async function firewallInspect(project: string, range: FwRange, dim: Dimension, value: string, by: Dimension): Promise<FwInspect> {
  return fws.sampleInspect(project, fwWindow(range, Date.now()), dim, value, by)
}

export async function firewallEvents(o: { project: string; range: FwRange; actions?: TrafficAction[]; rule?: string; before?: number }): Promise<FwEvent[]> {
  return fws.sampleEvents({ ...o, ...fwWindow(o.range, Date.now()) })
}

export async function firewallShield(range: FwRange): Promise<FwShield> {
  return fws.sampleShield(fwWindow(range, Date.now()))
}

/* ── retention ───────────────────────────────────────────────── */

/** Sample projects that set periods of their own, over the install's 30 days. */
const SAMPLE_OWN: Record<string, Policy> = { listings: { production: 90 }, pyapp: { preview: 7 } }

function changed(p: Policy, change: PolicyChange | undefined, reset?: boolean): Policy {
  const out: Policy = reset ? {} : { ...p }
  for (const s of RETENTION_STATES) {
    if (!change || !(s in change)) continue
    const v = change[s]
    if (v === null || v === undefined) delete out[s]
    else out[s] = v
  }
  return out
}

function periodsOf(own: Policy, install: Policy): Periods {
  const at = (s: RetentionState): Period => own[s] ?? install[s] ?? 30
  return { canceled: at('canceled'), errored: at('errored'), preview: at('preview'), production: at('production') }
}

/**
 * The sample deployments, and an older history behind them (the sample's own
 * list covers this month only), so the page shows deployments that expire and
 * go. The same each time for a project.
 */
function retentionHistory(project: string, now: number) {
  const list = fx.deploymentsOf(project, now).map((d) => ({ id: d.id, target: d.target, status: d.status, created: d.createdAt, current: d.current }))
  let seed = [...project].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
  const next = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32
  for (let i = 0; i < 44; i++) {
    const roll = next()
    const status = roll < 0.12 ? 'error' : roll < 0.18 ? 'canceled' : 'ready'
    list.push({ id: Math.floor(next() * 2 ** 32).toString(16).padStart(8, '0'), target: next() < 0.4 ? 'production' : 'preview', status, created: now - (24 + i * 3 + Math.floor(next() * 3)) * 86_400_000, current: false })
  }
  return list.sort((a, b) => b.created - a.created)
}

/** Vercel's rules as crates/cli/src/retention.rs has them, on the sample's list (no routing table here). */
function samplePlan(project: string, periods: Periods, now: number): Decision[] {
  const list = retentionHistory(project, now)
  const keep = new Map<string, Set<Exception>>()
  const add = (id: string, e: Exception) => keep.set(id, (keep.get(id) ?? new Set()).add(e))
  list.slice(0, 10).forEach((d) => add(d.id, 'newest'))
  list.filter((d) => d.status === 'ready' && d.target === 'production').slice(0, 20).forEach((d) => add(d.id, 'newest_production'))
  list.filter((d) => d.status === 'ready' && d.target === 'preview').slice(0, 20).forEach((d) => add(d.id, 'newest_preview'))
  list.filter((d) => d.status === 'error' || d.status === 'canceled').slice(0, 10).forEach((d) => add(d.id, 'newest_failed'))
  list.filter((d) => d.status === 'building' || d.status === 'queued').forEach((d) => add(d.id, 'building'))
  list.filter((d) => d.current).forEach((d) => add(d.id, 'production'))
  list.filter((d) => d.target === 'production' && d.status === 'ready' && !d.current).slice(0, 5).forEach((d) => add(d.id, 'rollback_target'))
  return list.map((d) => {
    const cls = d.status === 'building' || d.status === 'queued' ? 'building' : d.status === 'error' ? 'errored' : d.status === 'canceled' ? 'canceled' : d.target
    const period = cls === 'building' ? null : periods[cls]
    const ends = period === null || period === 'unlimited' ? null : d.created + period * 86_400_000
    const expired = ends !== null && ends <= now
    const kept_by = [...(keep.get(d.id) ?? [])]
    return {
      id: d.id,
      target: d.target,
      class: cls,
      status: d.status,
      created: new Date(d.created).toISOString(),
      ...(ends !== null ? { expires: new Date(ends).toISOString() } : {}),
      expired,
      kept_by,
      delete: expired && kept_by.length === 0 && cls !== 'building',
    }
  })
}

function sampleDeleted(project: string, now: number): Trashed[] {
  const day = 86_400_000
  const ids = ['3f9a61c2', '8b07d4e1', 'c41e9a07'].map((x, i) => [...project].reduce((h, c) => (h * 33 + c.charCodeAt(0)) >>> 0, i + 1).toString(16).padStart(8, x).slice(0, 8))
  return [
    { id: ids[0], target: 'preview', created: new Date(now - 41 * day).toISOString(), deleted_at: new Date(now - 2 * day).toISOString(), until: new Date(now + 28 * day).toISOString(), by: 'retention', reason: 'older than the policy keeps (preview 30 days)' },
    { id: ids[1], target: 'preview', created: new Date(now - 4 * day).toISOString(), deleted_at: new Date(now - day).toISOString(), until: new Date(now + 3 * day).toISOString(), by: 'ada', reason: 'deleted by ada' },
    { id: ids[2], target: 'production', created: new Date(now - 62 * day).toISOString(), deleted_at: new Date(now - 9 * day).toISOString(), until: new Date(now + 21 * day).toISOString(), by: 'retention', reason: 'older than the policy keeps (production 30 days)' },
  ]
}

/** Sample answers: the policy and its dry runs from the sample deployments. Changes are refused, as every change here is. */
export async function retention(op: RetentionOp, _actor: string, _role?: string): Promise<ControlResult> {
  const now = Date.now()
  const install: Policy = {}
  if ((op.op === 'get' || op.op === 'plan') && op.project) {
    const own = op.op === 'plan' ? changed(SAMPLE_OWN[op.project] ?? {}, op.change, op.reset) : (SAMPLE_OWN[op.project] ?? {})
    const periods = periodsOf(own, install)
    const view: ProjectRetention = { project: op.project, own, install, periods, deployments: samplePlan(op.project, periods, now), deleted: sampleDeleted(op.project, now), proposed: op.op === 'plan' }
    return { ok: true, result: view }
  }
  if (op.op === 'get' || op.op === 'plan') {
    const def = op.op === 'plan' ? changed(install, op.change, op.reset) : install
    const view: InstallRetention = { default: def, periods: periodsOf(def, {}), proposed: op.op === 'plan' }
    if (op.op === 'plan') {
      view.projects = fx.listProjects(now).map(({ name }) => {
        const plan = samplePlan(name, periodsOf(SAMPLE_OWN[name] ?? {}, def), now)
        return { project: name, own: !!SAMPLE_OWN[name], delete: plan.filter((d) => d.delete).map((d) => d.id), kept: plan.filter((d) => !d.delete).length }
      })
    }
    return { ok: true, result: view }
  }
  return { ok: false, error: SAMPLE }
}

/* ── spend ───────────────────────────────────────────────────── */

/** The sample's settings: a budget someone set, a project with its own that it reached, one paused by hand, the console kept running. */
const SAMPLE_SPEND: SpendView = {
  install_dollars: 150,
  install_auto: false,
  projects: [
    { project: 'bookings', budget_dollars: 5, paused: { at: '', reason: 'project_budget' } },
    { project: 'console', exempt: true },
    { project: 'nodeapp', paused: { at: '', reason: 'manual' } },
    { project: 'storefront', budget_dollars: 20 },
  ],
}

/** The month so far, shared out by each project's traffic and memory, with a few set to show each state. */
export async function spend(now: number): Promise<SpendState> {
  const span = monthAround(now)
  const days = Math.max(1, (now - span.from) / 86_400_000)
  const list = fx.listProjects(now)
  const weight = (name: string) => {
    const p = list.find((x) => x.name === name)
    return p?.kind === 'test' ? 0.4 : (p?.memoryMb ?? 768) / 256 + (name.length % 5)
  }
  const total = 5.4 * days
  const sumW = list.reduce((a, p) => a + weight(p.name), 0)
  const projects: Record<string, number> = { '': 0.04 * days }
  for (const p of list) projects[p.name] = (weight(p.name) / sumW) * total
  projects.bookings = 5.04
  projects.storefront = 15.31
  projects.journal = 4.12 + 16.2
  const hour: Record<string, number> = Object.fromEntries(Object.entries(projects).map(([k, v]) => [k, v / (days * 24)]))
  hour.journal = 16.2
  const install = Object.values(projects).reduce((a, b) => a + b, 0)
  const split: [string, number][] = [
    ['fn_mb_ms', 0.47],
    ['egress_bytes', 0.3],
    ['tunnel_bytes', 0.07],
    ['fn_egress_bytes', 0.05],
    ['fn_requests', 0.04],
    ['ingress_bytes', 0.03],
    ['inter_region_bytes', 0.02],
    ['s3_get', 0.012],
    ['kms_decrypts', 0.008],
  ]
  const at = new Date(now - 3 * 3_600_000).toISOString()
  const view: SpendView = { ...SAMPLE_SPEND, projects: SAMPLE_SPEND.projects.map((p) => (p.paused ? { ...p, paused: { ...p.paused, at: p.project === 'nodeapp' ? new Date(now - 26 * 3_600_000).toISOString() : at } } : p)) }
  return {
    now,
    view,
    spent: { ...span, projects, hour, meters: Object.fromEntries(split.map(([m, f]) => [m, install * f])), read: true },
    names: list.map((p) => p.name).sort(),
  }
}

/** Sample updates: a newer release out, none under way. */
export async function updates(now: number, owner: boolean): Promise<UpdatesView> {
  return {
    now,
    version: '0.2.0',
    installedAt: now - 9 * 86_400_000,
    previous: '0.1.6',
    latest: { version: '0.2.1', notes: ['Faster cold starts for Node functions.', 'Fixes for preview deployments of monorepos.'], monthlyUsd: 55, checkedAt: now - 3 * 3_600_000 },
    newer: true,
    run: {
      id: 'sample1',
      op: 'upgrade',
      from: '0.1.6',
      to: '0.2.0',
      state: 'done',
      by: 'octocat',
      place: 'account',
      startedAt: now - 9 * 86_400_000 - 21 * 60_000,
      beatAt: now - 9 * 86_400_000,
      finishedAt: now - 9 * 86_400_000,
      steps: [
        { id: 'release', title: 'Copy the new version into your account', state: 'done', secs: 74 },
        { id: 'access', title: 'Access rules, keys and tables', state: 'done', secs: 212 },
        { id: 'analytics', title: 'The log server', state: 'skipped' },
        { id: 'router', title: 'The router', state: 'done', secs: 95 },
        { id: 'services', title: 'Builds, deploys and alerts', state: 'done', secs: 188 },
        { id: 'dashboard', title: 'Your dashboard', state: 'done', secs: 402 },
      ],
      ...(owner ? { lines: [] } : {}),
    },
    upgrader: true,
    owner,
  }
}

/** Sample answers: nothing to upgrade here. */
export async function upgradeOp(_op: UpgradeOp, _actor: string, _role?: string): Promise<ControlResult> {
  return { ok: false, error: SAMPLE }
}

/** Sample answers: the settings; a change is refused, as every change here is. */
export async function spendOp(op: SpendOp, _actor: string, _role?: string): Promise<ControlResult> {
  if (op.op === 'get') return { ok: true, result: (await spend(Date.now())).view }
  return { ok: false, error: SAMPLE }
}

/* ── Edge Config and Files ───────────────────────────────────── */

/** Sample stores kept in this server's memory (edge-config-sample.ts), so the pages can be tried; a change, as a live one, is a member's. */
export async function edgeConfig(op: EdgeConfigOp, actor: string, role?: string): Promise<ControlResult> {
  return (await import('./edge-config-sample.ts')).run(op, actor, role)
}

/** Sample stores kept in this server's memory (files-sample.ts); a change, as a live one, is a member's. */
export async function files(op: FilesOp, actor: string, role?: string): Promise<ControlResult> {
  return (await import('./files-sample.ts')).run(op, actor, role)
}
