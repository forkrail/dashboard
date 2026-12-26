/*
 * Everything the pages read, as server functions. By default they answer from
 * forkrail itself: the CLI's state in S3, ClickHouse on the analytics box, and
 * the AWS APIs (`server/live.ts`). With FORKRAIL_DATA=sample they answer from
 * seeded sample data instead (`server/sample.ts`). Pages only see these shapes.
 */

import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query'
import { createServerFn } from '@tanstack/react-start'

import type { Role } from '../server/auth'
import type { ActRequest, ActResult, ControlResult, DeployHookCreated, DeployHooksOp, DomainView, DomainsOp, FirewallOp, RedirectsOp, Renamed, RoutesOp, SchedulesOp } from '../server/control'
import type { LineFilters, LogFilters, Member, Range, UsagePeriodQuery, UsageQuery } from './data/types'
import { normalizeUsagePeriodQuery, normalizeUsageQuery } from './usage'
import { DOMAIN_LOOKS, checkDomainsOp, validDomain } from './domains'
import { DB_LOOKS, type DatabaseDetail, type DbList, type DbOp, checkDbOp } from './databases'
import { EDGE_CONFIG_LOOKS, type EdgeConfigDetail, type EdgeConfigOp, type EdgeConfigStore, type EdgeConfigVersion, checkEdgeConfigOp } from './edge-config'
import { FILES_LOOKS, type FilesDetail, type FilesOp, type FilesStore, checkFilesOp } from './files'
import { DRAINS_LOOKS, type DrainList, type DrainsOp, checkDrainsOp } from './drains'
import { branchProblem, projectNameProblem } from './git'
import {
  CHANNELS,
  type Channel,
  DEPLOY_HOOK_LOOKS,
  NOTIFICATION_ID,
  WEBHOOK_ID,
  checkDeployHooksOp,
  checkEmailInput,
  checkWebhookInput,
  cleanEmail,
  deployHookUrl,
  isNotifyType,
} from './notify'
import { MAX_INFLIGHT } from './concurrency'
import { isPreset } from './presets'
import { buildSettingProblem, buildSettingsRequest, type BuildSettings } from './build-settings'
import { awsRegions, functionRegion } from './regions'
import { checkSkewChange } from './skew'
import {
  type Dimension,
  EVENTS_PAGE,
  FIREWALL_LOOKS,
  type FwRange,
  type FwVersions,
  type FwView,
  type Mitigations,
  TRAFFIC_ACTIONS,
  type TrafficAction,
  checkFirewallOp,
  isDimension,
  isFwRange,
} from './firewall'
import { RUNS_PAGE, SCHEDULE_KEY, SCHEDULE_LOOKS, checkSchedulesOp, detailWindow, type RunKind, type RunResult } from './schedules'
import type { RedirectsPage, RoutingSet, RoutingVersions, RulesList } from './routing'
import { type InstallRetention, type ProjectRetention, type RetentionOp, checkRetentionOp, installWide, looksOnly } from './retention'
import { CACHE_LOOKS, KEEP_WARM, type CacheOp, type CachePurge, type KeepWarmSetting, checkCacheOp } from './next'
import { SPEND_LOOKS, type SpendOp, type SpendView, checkSpendOp } from './spend'
import { type UpgradeOp, checkUpgradeOp } from './updates'
import { WEB_RANGE_DEFAULT, type WebEnv, type WebFilters, type WebRange, isWebEnv, isWebRange, webFilters } from './web-analytics'

const SAMPLE = process.env.FORKRAIL_DATA === 'sample'

/**
 * The data behind every function, loaded on the server only, once the asker's
 * role allows it: anyone signed in may read (a viewer), changes need a member,
 * and a few things an owner. The first call starts warming the data's caches.
 */
async function source(min: Role = 'viewer') {
  await (await import('../server/auth.ts')).need(min)
  const src = SAMPLE ? await import('../server/sample.ts') : await import('../server/live.ts')
  src.warm()
  return src
}

/** Who is asking (server/auth.ts). */
async function asker() {
  return (await import('../server/auth.ts')).current()
}

/** The team's changes (server/people.ts); sample data has no team to change. */
async function people() {
  if (SAMPLE) throw new Error('This is sample data: changes apply to a live install only.')
  return import('../server/people.ts')
}

export const fetchOverview = createServerFn({ method: 'GET' }).handler(async () => {
  const now = Date.now()
  return { now, ...(await (await source()).overview(now)) }
})

export const fetchProject = createServerFn({ method: 'GET' })
  .validator((d: { project: string }) => d)
  .handler(async ({ data }) => {
    const now = Date.now()
    const p = await (await source()).project(data.project, now)
    return p ? { now, ...p } : null
  })

/**
 * What a deployment shows at its address (production's without an id): a
 * screenshot of a page, the answer of anything else. Looked at the first time
 * it's asked for, then kept.
 */
export const fetchPreview = createServerFn({ method: 'GET' })
  .validator((d: { project: string; id?: string }) => ({
    project: checked(d.project, PROJECT, 'project name'),
    id: d.id === undefined ? undefined : checked(d.id, DEPLOYMENT_ID, 'deployment id'),
  }))
  .handler(async ({ data }) => {
    const answer = await (await source()).preview(data.project, data.id)
    // 'soon': the deployment has just ended, and the routers may not serve it yet.
    return { now: Date.now(), preview: answer === 'soon' ? null : answer, soon: answer === 'soon' }
  })

export const fetchDeployments = createServerFn({ method: 'GET' })
  .validator((d: { project?: string }) => d)
  .handler(async ({ data }) => {
    const now = Date.now()
    return { now, deployments: await (await source()).deployments(data.project, now) }
  })

export const fetchDeployment = createServerFn({ method: 'GET' })
  .validator((d: { project: string; id: string }) => d)
  .handler(async ({ data }) => {
    const now = Date.now()
    const d = await (await source()).deployment(data.project, data.id, now)
    return d ? { now, ...d } : null
  })

/**
 * Deployment `of`'s redeploys, newest first. One that publishes a build again is
 * answered only once it's published, but it's recorded as building, with a live
 * log, as it starts: the dialog that asked for it opens its page meanwhile
 * (components/actions.tsx).
 */
export const fetchRedeploys = createServerFn({ method: 'GET' })
  .validator((d: { project: string; of: string }) => ({ project: checked(d.project, PROJECT, 'project'), of: checked(d.of, DEPLOYMENT_ID, 'deployment id') }))
  .handler(async ({ data }) => {
    const now = Date.now()
    const all = await (await source()).deployments(data.project, now)
    return { now, redeploys: all.filter((x) => x.redeployOf === data.of).map((x) => ({ id: x.id, createdAt: x.createdAt })) }
  })

/** What decided a project's requests over the last day, step by step (server/metrics.ts). */
export const fetchRoutingTraffic = createServerFn({ method: 'GET' })
  .validator((d: { project: string }) => d)
  .handler(async ({ data }) => (await source()).routingTraffic(data.project))

/** The time ranges the logs page offers, with the chart's bucket for each. */
export const LOG_RANGES = {
  '30m': { ms: 30 * 60_000, bucketMs: 30_000, label: 'Last 30 minutes' },
  '1h': { ms: 60 * 60_000, bucketMs: 60_000, label: 'Last hour' },
  '6h': { ms: 6 * 60 * 60_000, bucketMs: 5 * 60_000, label: 'Last 6 hours' },
  '24h': { ms: 24 * 60 * 60_000, bucketMs: 20 * 60_000, label: 'Last 24 hours' },
} as const
export type LogRange = keyof typeof LOG_RANGES
export type LogWindow = { from: number; to: number }

/**
 * What a logs query may ask, whoever sends it: a range the page offers, a
 * selection no wider than the longest of them (never the whole of the raw
 * tables), a project's name, and a page of at most 500 rows.
 */
function logAsk<T extends { project?: string; range?: unknown; sel?: unknown; limit?: unknown }>(d: T): T & { range: LogRange; sel: LogWindow | null } {
  const range = typeof d.range === 'string' && Object.hasOwn(LOG_RANGES, d.range) ? (d.range as LogRange) : '1h'
  if (d.project !== undefined) checked(d.project, PROJECT, 'project')
  let sel: LogWindow | null = null
  if (d.sel && typeof d.sel === 'object') {
    const now = Date.now()
    const longest = LOG_RANGES['24h']
    const to = Math.min(Number((d.sel as LogWindow).to), now + longest.bucketMs)
    // Anywhere in what's kept (a link opens an older request), but no wider than the longest range.
    const from = Math.max(Number((d.sel as LogWindow).from), to - longest.ms - longest.bucketMs)
    if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) throw new Error('Not a valid selection')
    sel = { from, to }
  }
  const limit = d.limit === undefined ? undefined : Math.max(1, Math.min(500, Number(d.limit) || 100))
  return { ...d, range, sel, ...(limit === undefined ? {} : { limit }) }
}

/** The chart's window: whole buckets, the last one still filling. */
function rangeWindow(range: LogRange, now: number): LogWindow & { bucketMs: number } {
  const { ms, bucketMs } = LOG_RANGES[range]
  const to = Math.ceil(now / bucketMs) * bucketMs
  return { from: to - ms, to, bucketMs }
}

/** Requests, newest first: the newest `limit` in the selection, or in the range, before `before`. */
export const fetchLogs = createServerFn({ method: 'GET' })
  .validator((d: { project?: string; range?: LogRange; sel?: LogWindow | null; before?: number; limit?: number; filters?: LogFilters }) => logAsk(d))
  .handler(async ({ data }) => {
    const now = Date.now()
    const src = await source()
    const filters = data.filters ?? {}
    const w = data.sel ?? rangeWindow(data.range ?? '1h', now)
    const to = Math.min(data.before ?? w.to, w.to, now)
    return { now, rows: await src.logs({ project: data.project, from: w.from, to, limit: data.limit ?? 100, filters, now }) }
  })

/**
 * The requests a page already shows, for `tailLogs`: each one's id, when it
 * started (ms after `from`) and how many lines and calls the page has of it, as
 * `id.started.lines.calls` in base 36, joined by commas. A few hundred of them go
 * up every two seconds, so they're packed: as objects they'd be four times the size.
 */
export function packKnown(rows: { id: string; time: number; totalMs: number; appLines: unknown[]; outgoing: unknown[] }[], from: number) {
  return rows.map((r) => [r.id, Math.round(r.time - r.totalMs - from).toString(36), r.appLines.length.toString(36), r.outgoing.length.toString(36)].join('.')).join(',')
}

function unpackKnown(known: string, from: number) {
  return known
    .split(',', 1000)
    .map((k) => k.split('.'))
    .filter((k) => k.length === 4 && /^[\w-]{1,64}$/.test(k[0]))
    .map(([id, started, lines, calls]) => ({ id, started: from + (parseInt(started, 36) || 0), lines: parseInt(lines, 36) || 0, calls: parseInt(calls, 36) || 0 }))
}

/**
 * One poll of the live tail. Requests reach the store out of order (each router
 * sends its own batches) and ahead of their lines and calls (each kind is sent
 * apart), so a poll doesn't ask "what's newer than the newest I have". It names
 * the requests it has since `from`, a window that reaches back past the last
 * poll, and gets the ones in the window it lacks (`rows`, when `discover`) and
 * the lines and calls of those that now have more (`updates`). A POST: the list
 * is too long for a URL.
 */
export const tailLogs = createServerFn({ method: 'POST' })
  .validator((d: { project?: string; from: number; known: string; discover: boolean; filters?: LogFilters }) => logAsk(d))
  .handler(async ({ data }) => {
    const now = Date.now()
    // The tail reaches back minutes, never past what the page shows.
    const from = Math.max(Number(data.from) || now, now - LOG_RANGES['24h'].ms)
    const known = unpackKnown(String(data.known), from)
    const tail = await (await source()).logTail({ project: data.project, from, to: now, filters: data.filters ?? {}, known, discover: !!data.discover, now })
    return { now, ...tail }
  })

/** One request's whole log as it is now, for its panel; null where the data has no more than the row. */
export const fetchRequestLog = createServerFn({ method: 'GET' })
  .validator((d: { project: string; id: string; time: number; totalMs: number }) => d)
  .handler(async ({ data }) => (await source()).requestLog(data))

export const fetchLogStats = createServerFn({ method: 'GET' })
  .validator((d: { project?: string; range: LogRange; sel?: LogWindow | null; filters?: LogFilters }) => logAsk(d))
  .handler(async ({ data }) => {
    const now = Date.now()
    const w = rangeWindow(data.range, now)
    const stats = await (await source()).logStats({ project: data.project, ...w, filters: data.filters ?? {}, now, sel: data.sel ?? undefined })
    return { now, ...w, ...stats }
  })

/** Printed lines, newest first (the Runtime logs view): the newest `limit` in the selection or the range, before `beforeUs`; or, for the live tail, those since `since`. */
export const fetchLines = createServerFn({ method: 'GET' })
  .validator((d: { project?: string; range?: LogRange; sel?: LogWindow | null; beforeUs?: number; since?: number; limit?: number; filters?: LineFilters }) => logAsk(d))
  .handler(async ({ data }) => {
    const now = Date.now()
    const w = data.sel ?? rangeWindow(data.range ?? '1h', now)
    const from = data.since ? Math.max(w.from, Number(data.since) || w.from) : w.from
    const limit = Math.max(1, Math.min(500, Number(data.limit) || 200))
    const beforeUs = data.beforeUs ? Number(data.beforeUs) || undefined : undefined
    return { now, lines: await (await source()).lines({ project: data.project, from, to: Math.min(w.to, now), limit, filters: data.filters ?? {}, beforeUs, now }) }
  })

export const fetchLineStats = createServerFn({ method: 'GET' })
  .validator((d: { project?: string; range: LogRange; sel?: LogWindow | null; filters?: LineFilters }) => logAsk(d))
  .handler(async ({ data }) => {
    const now = Date.now()
    const w = rangeWindow(data.range, now)
    const stats = await (await source()).lineStats({ project: data.project, ...w, filters: data.filters ?? {}, now, sel: data.sel ?? undefined })
    return { now, ...w, ...stats }
  })

export const fetchObservability = createServerFn({ method: 'GET' })
  .validator((d: { project?: string; range: Range }) => ({ project: d.project === undefined ? undefined : checked(d.project, PROJECT, 'project'), range: rangeOf(d.range) }))
  .handler(async ({ data }) => {
    const now = Date.now()
    return { now, obs: await (await source()).observability(data.project, data.range, now) }
  })

const RANGE_VALUES: Range[] = ['1h', '24h', '7d']
const rangeOf = (v: unknown): Range => RANGE_VALUES.find((r) => r === v) ?? '24h'

/** How requests got their worker over a window, and how long the cold ones waited (lib/next.ts `StartStats`). */
export const fetchStarts = createServerFn({ method: 'GET' })
  .validator((d: { project?: string; range: Range }) => ({ project: d.project === undefined ? undefined : checked(d.project, PROJECT, 'project'), range: rangeOf(d.range) }))
  .handler(async ({ data }) => {
    const now = Date.now()
    return { now, starts: await (await source()).starts(data.project, data.range, now) }
  })

/* ── the Observability tabs (lib/observability.ts) ───────────── */

/** A project (or every project, without one) and a window: what each tab asks for. */
const windowAsked = (d: { project?: string; range: Range }) => ({ project: d.project === undefined ? undefined : checked(d.project, PROJECT, 'project'), range: rangeOf(d.range) })

export const fetchFunctionStats = createServerFn({ method: 'GET' })
  .validator(windowAsked)
  .handler(async ({ data }) => ({ now: Date.now(), stats: await (await source()).functionStats(data.project, data.range, Date.now()) }))

export const fetchRequestStats = createServerFn({ method: 'GET' })
  .validator(windowAsked)
  .handler(async ({ data }) => ({ now: Date.now(), stats: await (await source()).requestStats(data.project, data.range, Date.now()) }))

export const fetchExternalStats = createServerFn({ method: 'GET' })
  .validator(windowAsked)
  .handler(async ({ data }) => ({ now: Date.now(), stats: await (await source()).externalStats(data.project, data.range, Date.now()) }))

export const fetchMiddlewareStats = createServerFn({ method: 'GET' })
  .validator(windowAsked)
  .handler(async ({ data }) => ({ now: Date.now(), stats: await (await source()).middlewareStats(data.project, data.range, Date.now()) }))

export const fetchCachePaths = createServerFn({ method: 'GET' })
  .validator(windowAsked)
  .handler(async ({ data }) => ({ now: Date.now(), stats: await (await source()).cachePaths(data.project, data.range, Date.now()) }))

/* ── Next.js ─────────────────────────────────────────────────── */

/** What a Next.js deployment's build made, from its manifest; null for anything else, or where the manifest can't be read. */
export const fetchNextBuild = createServerFn({ method: 'GET' })
  .validator((d: { project: string; id: string }) => ({ project: checked(d.project, PROJECT, 'project'), id: checked(d.id, DEPLOYMENT_ID, 'deployment id') }))
  .handler(async ({ data }) => (await source()).nextBuild(data.project, data.id))

/** What the response cache did with a project's requests (or every project's) over a window, from the request log. */
export const fetchCacheSplit = createServerFn({ method: 'GET' })
  .validator((d: { project?: string; range: Range }) => ({ project: d.project === undefined ? undefined : checked(d.project, PROJECT, 'project'), range: rangeOf(d.range) }))
  .handler(async ({ data }) => {
    const now = Date.now()
    return { now, split: await (await source()).cacheSplit(data.project, data.range, now) }
  })

/** A project's CDN section over a window (lib/cdn.ts): null where this install doesn't record it yet. */
export const fetchCdnOverview = createServerFn({ method: 'GET' })
  .validator((d: { project: string; range: Range }) => ({ project: checked(d.project, PROJECT, 'project'), range: rangeOf(d.range) }))
  .handler(async ({ data }) => {
    const now = Date.now()
    return { now, cdn: await (await source()).cdnOverview(data.project, data.range, now) }
  })

/** What the routers keep for one deployment of a project: its pages, and its environment's data cache. Null where it can't be listed. */
export const fetchCacheStore = createServerFn({ method: 'GET' })
  .validator((d: { project: string; deployment: string; environment?: string }) => ({
    project: checked(d.project, PROJECT, 'project'),
    deployment: checked(d.deployment, DEPLOYMENT_ID, 'deployment id'),
    environment: d.environment === 'preview' ? ('preview' as const) : ('production' as const),
  }))
  .handler(async ({ data }) => {
    const now = Date.now()
    return { now, store: await (await source()).cacheStore(data.project, data.deployment, data.environment, now) }
  })

/**
 * One op on a project's response cache, through the control function
 * (crates/cli/src/purge.rs): its latest purges, or a purge by tag, by path
 * (the tag Next gives a path) or of everything. Looking is anyone's; a purge
 * reaches production's pages, so it's a member's (server/roles.ts). The
 * function checks the tags and the role again.
 */
export const cacheOp = createServerFn({ method: 'POST' })
  .validator((d: CacheOp) => checkCacheOp(d))
  .handler(async ({ data }) => {
    const src = await source(CACHE_LOOKS.includes(data.op) ? 'viewer' : 'member')
    const viewer = await asker()
    return (await src.cacheOp(data, viewer.login, viewer.role)) as ControlResult<Json>
  })

/** Ask `cacheOp` and have its answer (`{ project, purges }`, and the `purge` just made), or its refusal as an error. */
export async function askCache(request: CacheOp): Promise<{ project: string; purges: CachePurge[]; purge?: CachePurge }> {
  const r = await cacheOp({ data: request })
  if (!r.ok) throw new Error(r.error)
  return r.result as unknown as { project: string; purges: CachePurge[]; purge?: CachePurge }
}

/** What the routers' keeper is doing for a project's production now; null where no router reports it. */
export const fetchKeepWarmState = createServerFn({ method: 'GET' })
  .validator((d: { project: string }) => ({ project: checked(d.project, PROJECT, 'project') }))
  .handler(async ({ data }) => {
    const now = Date.now()
    return { now, state: await (await source()).keepWarmState(data.project, now) }
  })

/**
 * How many environments the routers keep ready per region for a project's
 * production deployment: 0 for none, `'auto'` for as many as its busiest
 * moment of the last day, null for the default. A member's; the routers apply
 * it within seconds, without a redeploy. An install whose control function is
 * older than keep-warm answers without it, and nothing changed: said, not
 * passed off as saved.
 */
export const saveKeepWarm = createServerFn({ method: 'POST' })
  .validator((d: { project: string; environments: KeepWarmSetting | null }) => ({
    project: checked(d.project, PROJECT, 'project'),
    environments: d.environments === 'auto' ? ('auto' as const) : (setting(d.environments, 0, KEEP_WARM.MAX, 'Environments kept ready') ?? null),
  }))
  .handler(async ({ data }) => {
    const r = await act({ action: 'settings', project: data.project, keep_warm: data.environments })
    if (r.ok && !(r.result && typeof r.result === 'object' && 'keep_warm' in r.result)) {
      return { ok: false as const, error: "This install's control function is older than keep-warm, so nothing changed: release forkrail's backend, then save again." }
    }
    return r
  })

/* ── Web Analytics (lib/web-analytics.ts) ────────────────────── */

/** What `fetchWebStats` and `fetchWebOnline` ask for: a project, a window, an environment and the rows filtered by. */
const webAsked = (d: { project: string; range?: WebRange; env?: WebEnv; filters?: WebFilters }) => ({
  project: checked(d.project, PROJECT, 'project'),
  range: isWebRange(d.range) ? d.range : WEB_RANGE_DEFAULT,
  env: isWebEnv(d.env) ? d.env : ('production' as const),
  filters: webFilters(d.filters),
})

/**
 * A project's visitors, page views, bounce rate and lists over a window. One
 * that has had no page view yet also gets `demo`, made-up figures the page
 * shows under its setup guide (server/web-analytics-sample.ts `demoStats`).
 */
export const fetchWebStats = createServerFn({ method: 'GET' })
  .validator(webAsked)
  .handler(async ({ data }) => {
    const now = Date.now()
    const stats = await (await source()).webStats(data.project, data.range, data.env, data.filters, now)
    const bare = stats.first == null && Object.keys(data.filters).length === 0
    const demo = bare ? (await import('../server/web-analytics-sample.ts')).demoStats(data.range, data.env, now) : null
    return { now, stats, demo }
  })

/** Visitors in the last three minutes. */
export const fetchWebOnline = createServerFn({ method: 'GET' })
  .validator(webAsked)
  .handler(async ({ data }) => {
    const now = Date.now()
    const { online, at } = await (await source()).webOnline(data.project, data.env, now)
    return { now, online, at }
  })

/**
 * Switch a project's Web Analytics on or off: a member's, applied by the
 * routers within seconds, without a redeploy. An install whose control
 * function is older than Web Analytics answers without it, and nothing
 * changed: said, not passed off as saved.
 */
export const saveAnalytics = createServerFn({ method: 'POST' })
  .validator((d: { project: string; enabled: boolean }) => ({ project: checked(d.project, PROJECT, 'project'), enabled: d.enabled === true }))
  .handler(async ({ data }) => {
    const r = await act({ action: 'settings', project: data.project, analytics: data.enabled })
    if (r.ok && !(r.result && typeof r.result === 'object' && 'analytics' in r.result)) {
      return { ok: false as const, error: "This install's control function is older than Web Analytics, so nothing changed: release forkrail's backend, then try again." }
    }
    return r
  })

export const fetchUsage = createServerFn({ method: 'GET' })
  .validator((d?: UsageQuery) => normalizeUsageQuery(d))
  .handler(async ({ data }) => {
    const now = Date.now()
    return { now, usage: await (await source()).usage(now, data) }
  })

/** The install's own machines: for its owners. */
export const fetchInfrastructure = createServerFn({ method: 'GET' }).handler(async () => {
  const now = Date.now()
  return { now, infra: await (await source('owner')).infrastructure(now) }
})

/** The last five minutes of public requests across the install: for its owners. */
export const fetchTraffic = createServerFn({ method: 'GET' }).handler(async () => {
  const now = Date.now()
  return { now, traffic: await (await source('owner')).traffic(now) }
})

export const fetchSettings = createServerFn({ method: 'GET' })
  .validator((d: { project: string }) => d)
  .handler(async ({ data }) => {
    const now = Date.now()
    const s = await (await source()).settings(data.project, now)
    return s ? { now, ...s } : null
  })

export const fetchProjectNames = createServerFn({ method: 'GET' }).handler(async () => (await source()).projectNames(Date.now()))

/**
 * The renamed projects, id → the name they're shown by: the projects' files
 * alone, so every page can name its projects without waiting on anything else.
 */
export const fetchProjectTitles = createServerFn({ method: 'GET' }).handler(async () => (await source()).projectTitles())

/**
 * What every page's sidebar needs: the team, who is signed in, the team's people
 * (so a name beside a deployment can show its face), and whether this is sample data.
 */
export const fetchShell = createServerFn({ method: 'GET' }).handler(async () => {
  const src = await source()
  const [t, viewer] = await Promise.all([src.team(), asker()])
  const role = ({ owner: 'Owner', member: 'Member', developer: 'Developer', viewer: 'Viewer' } as const)[viewer.role]
  const me = t.members.find((m) => m.handle.toLowerCase() === viewer.login.toLowerCase())
  const user: Member = src.sample ? t.members[0] : { ...me, handle: viewer.login, name: viewer.name, github: viewer.login, role, joinedAt: me?.joinedAt ?? 0, avatar: viewer.avatar ?? me?.avatar ?? null }
  const people = t.members.map((m) => ({ handle: m.handle, name: m.name, avatar: m.avatar ?? null }))
  // Where this dashboard is, for the commands and addresses its pages show (`forkrail login …`, the MCP server's).
  const [{ getRequest }, { originOf }] = await Promise.all([import('@tanstack/react-start/server'), import('../server/auth.ts')])
  return { now: Date.now(), team: t.team, teams: [t.team], user, people, sample: src.sample, dashboard: originOf(getRequest()) }
})

export const fetchDomains = createServerFn({ method: 'GET' })
  .validator((d: { project?: string }) => d)
  .handler(async ({ data }) => {
    const now = Date.now()
    return { now, domains: await (await source()).domains(data.project, now) }
  })

export const fetchEnv = createServerFn({ method: 'GET' })
  .validator((d: { project?: string }) => d)
  .handler(async ({ data }) => {
    const now = Date.now()
    const src = await source()
    return { now, sample: src.sample, ...(await src.env(data.project, now)) }
  })

export const fetchTeamSettings = createServerFn({ method: 'GET' }).handler(async () => {
  const now = Date.now()
  const src = await source()
  const [t, viewer] = await Promise.all([src.team(), asker()])
  // Owners change the team, once it has somewhere to be kept (the dashboard's table; never with sample data).
  return { now, team: t.team, members: t.members, projects: await src.projectCount(now), manage: viewer.role === 'owner' && t.stored, stored: t.stored, me: viewer.userId }
})

/* ── the team and its people ─────────────────────────────────── */

const GITHUB_LOGIN = /^[A-Za-z0-9-]{1,39}$/

function login(value: unknown): string {
  const name = typeof value === 'string' ? value.trim().replace(/^@/, '') : ''
  if (!GITHUB_LOGIN.test(name)) throw new Error('A GitHub username: letters, digits and dashes')
  return name
}

function id(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw new Error('Not a member')
  return value
}

/** The GitHub account behind a username, to show before adding it; null if there's none. */
export const findGithubUser = createServerFn({ method: 'GET' })
  .validator((d: { login: string }) => ({ login: login(d.login) }))
  .handler(async ({ data }) => (await people()).find(data.login))

/** Add a GitHub account to the team. They can sign in from then on. */
export const addMember = createServerFn({ method: 'POST' })
  .validator((d: { login: string; role: string }) => ({ login: login(d.login), role: String(d.role) }))
  .handler(async ({ data }) => (await people()).add(data.login, data.role))

export const setMemberRole = createServerFn({ method: 'POST' })
  .validator((d: { id: number; role: string }) => ({ id: id(d.id), role: String(d.role) }))
  .handler(async ({ data }) => (await people()).changeRole(data.id, data.role))

/** Remove a member (owners), or leave (yourself). Their sessions end. */
export const removeMember = createServerFn({ method: 'POST' })
  .validator((d: { id: number }) => ({ id: id(d.id) }))
  .handler(async ({ data }) => (await people()).remove(data.id))

export const renameTeam = createServerFn({ method: 'POST' })
  .validator((d: { name: string }) => ({ name: String(d.name ?? '') }))
  .handler(async ({ data }) => (await people()).rename(data.name))

/** Your own account: who you are here, and where you're signed in. */
export const fetchAccount = createServerFn({ method: 'GET' }).handler(async () => {
  const now = Date.now()
  if (SAMPLE) return { now, viewer: await asker(), sessions: [], terminals: [] }
  return { now, ...(await (await people()).mine()) }
})

/** End one of your sessions, or all but this one. */
export const endSessions = createServerFn({ method: 'POST' })
  .validator((d: { id?: string; others?: boolean }) => (d.others ? ('others' as const) : { id: String(d.id ?? '') }))
  .handler(async ({ data }) => (await people()).endSessions(data))

/** A `forkrail login` waiting for an answer, by the code its terminal shows; null if there's none (any more). */
export const fetchCliLogin = createServerFn({ method: 'GET' })
  .validator((d: { code: string }) => ({ code: String(d.code ?? '').slice(0, 40) }))
  .handler(async ({ data }) => ({ now: Date.now(), login: await (await people()).cliLogin(data.code) }))

/** Say yes or no to a terminal's login. Yes signs that terminal in as you. */
export const decideCliLogin = createServerFn({ method: 'POST' })
  .validator((d: { code: string; approve: boolean }) => ({ code: String(d.code ?? '').slice(0, 40), approve: d.approve === true }))
  .handler(async ({ data }) => (await people()).decideCliLogin(data.code, data.approve))

/** Sign one of your terminals out (`forkrail logout` does the same from the terminal). */
export const revokeTerminal = createServerFn({ method: 'POST' })
  .validator((d: { id: string }) => ({ id: String(d.id ?? '') }))
  .handler(async ({ data }) => (await people()).revokeTerminal(data.id))

/* ── changes, through forkrail's control function ─────────────── */

const DEPLOYMENT_ID = /^[a-z0-9-]{1,64}$/
const PROJECT = /^[a-z0-9-]{1,40}$/
const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,255}$/

function checked(value: unknown, pattern: RegExp, what: string): string {
  if (typeof value !== 'string' || !pattern.test(value)) throw new Error(`Not a valid ${what}`)
  return value
}

type EnvTarget = 'production' | 'preview' | 'development'
/** A project's variables may take 64 KB in all, names and values (crates/common/src/envfile.rs); one value as much. */
const MAX_ENV_VALUE = 65_536

function targetsOf(value: unknown): EnvTarget[] {
  const list = Array.isArray(value) ? value : []
  const targets = (['production', 'preview', 'development'] as const).filter((t) => list.includes(t))
  if (!targets.length || targets.length !== list.length) throw new Error('Choose one or more of Production, Preview and Development')
  return targets
}

/** A setting's new value: a whole number in range, null for the default, or undefined to leave it. */
function setting(value: unknown, min: number, max: number, what: string): number | null | undefined {
  if (value === undefined || value === null) return value
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new Error(`${what}: from ${min} to ${max}`)
  return value
}

/** A framework preset's slug, null to find it from the project's files, or undefined to leave it. */
function preset(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return value
  if (typeof value !== 'string' || !isPreset(value)) throw new Error('Framework preset: one of the presets listed')
  return value
}

/**
 * A change to a deployment or a project, recorded under who asked. For members;
 * a developer may ask for what stays within previews (server/roles.ts), and is
 * told why for the rest.
 */
async function act(request: ActRequest): Promise<ActResult> {
  const src = await source('developer')
  const viewer = await asker()
  return (await src.act(request, viewer.login, viewer.role)) as ActResult
}

/** Plain JSON, what the control function answers. */
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json }

const REDIRECTS_OPS = ['list', 'versions', 'add', 'remove', 'import', 'export', 'publish', 'restore', 'discard', 'test']
const ROUTES_OPS = ['list', 'versions', 'add', 'update', 'remove', 'enable', 'move', 'replace', 'publish', 'restore', 'discard', 'test']
const LOOKING = ['list', 'versions', 'export', 'test']
/** An import's text at most: what one call to the control function carries. */
const MAX_IMPORT = 5 * 1024 * 1024

/**
 * A project's own bulk redirects or routing rules (`set`): look, test, change
 * (staged), publish, restore. Looking is anyone's; changes are a member's. The
 * control function checks every op's fields (crates/cli/src/project_routing.rs).
 */
export const projectRouting = createServerFn({ method: 'POST' })
  .validator((d: { project: string; set: 'redirects' | 'routes'; request: RedirectsOp | RoutesOp }) => {
    const set = d.set === 'routes' ? 'routes' : 'redirects'
    const op = d.request?.op
    if (typeof op !== 'string' || !(set === 'routes' ? ROUTES_OPS : REDIRECTS_OPS).includes(op)) throw new Error('Not something that can be asked')
    if (op === 'import' && JSON.stringify(d.request).length > MAX_IMPORT) throw new Error('That file is too large to import here: use `forkrail redirects import`')
    // The action and the project are this function's to say, never the op's.
    if ('action' in d.request || 'project' in d.request) throw new Error('Not something that can be asked')
    return { project: checked(d.project, PROJECT, 'project'), set, request: d.request } as { project: string; set: 'redirects' | 'routes'; request: RedirectsOp | RoutesOp }
  })
  .handler(async ({ data }) => {
    const looking = LOOKING.includes(data.request.op)
    if (SAMPLE && looking) {
      const empty = data.set === 'routes' ? { rules: [], live: null, staging: null } : { redirects: [], total: 0, offset: 0, live: null, staging: null }
      return { ok: true, result: data.request.op === 'versions' ? { live: null, staging: null, versions: [] } : empty } as ControlResult<Json>
    }
    const src = await source(looking ? 'viewer' : 'developer')
    const viewer = await asker()
    const request = { ...data.request, action: data.set, project: data.project } as ActRequest
    return (await src.act(request, viewer.login, viewer.role)) as ControlResult<Json>
  })

/** Ask `projectRouting` and have its answer, or its refusal as an error (for queries, and changes that toast it). */
export async function askRouting<T>(project: string, set: RoutingSet, request: RedirectsOp | RoutesOp): Promise<T> {
  const r = await projectRouting({ data: { project, set, request } })
  if (!r.ok) throw new Error(r.error)
  return r.result as T
}

/** A page of redirects is this many. */
export const REDIRECTS_PAGE = 100

/* ── custom domains ──────────────────────────────────────────── */

/**
 * One op on the install's custom domains, through the control function
 * (crates/cli/src/domains.rs): add one, remove one, change what one does, or
 * have the issuing router look at one again (`check`). Looking is anyone's, a
 * check a developer's too, the rest a member's (server/roles.ts); the function
 * checks the fields and the role again. The pages list domains from S3
 * (`fetchDomains`), so they draw without it.
 */
export const domainsOp = createServerFn({ method: 'POST' })
  .validator((d: DomainsOp) => checkDomainsOp(d))
  .handler(async ({ data }) => {
    const src = await source(DOMAIN_LOOKS.includes(data.op) ? 'viewer' : 'developer')
    const viewer = await asker()
    return (await src.act({ action: 'domains', ...data } as ActRequest, viewer.login, viewer.role)) as ControlResult<Json>
  })

/** Ask `domainsOp` and have its answer (how the domain stands; `list` answers `{ domains }`), or its refusal as an error. */
export async function askDomains<T = DomainView>(request: DomainsOp): Promise<T> {
  const r = await domainsOp({ data: request })
  if (!r.ok) throw new Error(r.error)
  return r.result as T
}

/* ── databases ───────────────────────────────────────────────── */

/**
 * One op on the install's databases and the provider accounts linked to make
 * them in (crates/cli/src/databases.rs), through the control function. Looking
 * is anyone's; a change, a link, a connection or a connection string is a
 * member's (server/roles.ts), and the function checks again. With sample data,
 * server/databases-sample.ts answers.
 */
export const databasesOp = createServerFn({ method: 'POST' })
  .validator((d: DbOp) => checkDbOp(d))
  .handler(async ({ data }): Promise<ControlResult<Json>> => {
    const src = await source(DB_LOOKS.includes(data.op) ? 'viewer' : 'developer')
    const viewer = await asker()
    if (SAMPLE) return (await (await import('../server/databases-sample.ts')).run(data, viewer.login, viewer.role)) as ControlResult<Json>
    return (await src.act({ action: 'databases', ...data } as ActRequest, viewer.login, viewer.role)) as ControlResult<Json>
  })

/** Ask `databasesOp` and have its answer, or its refusal as an error. */
export async function askDatabases<T>(request: DbOp): Promise<T> {
  const r = await databasesOp({ data: request })
  if (!r.ok) throw new Error(r.error)
  return r.result as unknown as T
}

/* ── Edge Config and Files ───────────────────────────────────── */

/**
 * One op on the install's Edge Config stores, through the control function
 * (crates/cli/src/edge_config.rs). Looking is anyone's; a change, a read
 * token or a connection a member's (server/roles.ts); the function checks again.
 */
export const edgeConfigOp = createServerFn({ method: 'POST' })
  .validator((d: EdgeConfigOp) => checkEdgeConfigOp(d))
  .handler(async ({ data }) => {
    const src = await source(EDGE_CONFIG_LOOKS.includes(data.op) ? 'viewer' : 'developer')
    const viewer = await asker()
    return (await src.edgeConfig(data, viewer.login, viewer.role)) as ControlResult<Json>
  })

/** Ask `edgeConfigOp` and have its answer, or its refusal as an error. */
export async function askEdgeConfig<T>(request: EdgeConfigOp): Promise<T> {
  const r = await edgeConfigOp({ data: request })
  if (!r.ok) throw new Error(r.error)
  return r.result as unknown as T
}

/**
 * One op on the install's Files stores, through the control function
 * (crates/cli/src/files.rs), which reaches their files through the routers.
 * Looking is anyone's; a change, a token, a connection, an upload or a delete
 * is a member's (server/roles.ts), and the function checks again.
 */
export const filesOp = createServerFn({ method: 'POST' })
  .validator((d: FilesOp) => checkFilesOp(d))
  .handler(async ({ data }) => {
    const src = await source(FILES_LOOKS.includes(data.op) ? 'viewer' : 'developer')
    const viewer = await asker()
    return (await src.files(data, viewer.login, viewer.role)) as ControlResult<Json>
  })

/** Ask `filesOp` and have its answer, or its refusal as an error. */
export async function askFiles<T>(request: FilesOp): Promise<T> {
  const r = await filesOp({ data: request })
  if (!r.ok) throw new Error(r.error)
  return r.result as unknown as T
}

/* ── schedules ───────────────────────────────────────────────── */

/**
 * A project's schedules: its production deployment's `crons` and `schedules`,
 * with their states and next runs, read through the control function. Anyone
 * may look.
 */
export const fetchSchedules = createServerFn({ method: 'GET' })
  .validator((d: { project: string }) => ({ project: checked(d.project, PROJECT, 'project') }))
  .handler(async ({ data }) => {
    const src = await source()
    const viewer = await asker()
    return { now: Date.now(), list: await src.schedules(data.project, viewer.login, viewer.role) }
  })

/** Each schedule's last runs (oldest first), by key, from the logs. */
export const fetchScheduleLast = createServerFn({ method: 'GET' })
  .validator((d: { project: string }) => ({ project: checked(d.project, PROJECT, 'project') }))
  .handler(async ({ data }) => {
    const now = Date.now()
    return { now, runs: await (await source()).scheduleLast(data.project, now) }
  })

/** One schedule over the last week: how many runs, how many failed, how long they took, by bucket. */
export const fetchScheduleDetail = createServerFn({ method: 'GET' })
  .validator((d: { project: string; key: string }) => ({ project: checked(d.project, PROJECT, 'project'), key: checked(d.key, SCHEDULE_KEY, 'schedule') }))
  .handler(async ({ data }) => {
    const now = Date.now()
    return { now, ...(await (await source()).scheduleDetail(data.project, data.key, now)) }
  })

const RUN_KINDS: RunKind[] = ['all', 'scheduled', 'manual']
const RUN_RESULTS: RunResult[] = ['all', 'succeeded', 'failed']

/** A page of one schedule's runs, newest first: in the week (or `sel`), older than `before`. */
export const fetchScheduleRuns = createServerFn({ method: 'GET' })
  .validator((d: { project: string; key: string; kind?: RunKind; result?: RunResult; sel?: LogWindow | null; before?: number }) => ({
    project: checked(d.project, PROJECT, 'project'),
    key: checked(d.key, SCHEDULE_KEY, 'schedule'),
    kind: RUN_KINDS.find((k) => k === d.kind) ?? 'all',
    result: RUN_RESULTS.find((r) => r === d.result) ?? 'all',
    sel: d.sel && Number.isFinite(d.sel.from) && Number.isFinite(d.sel.to) ? { from: Number(d.sel.from), to: Number(d.sel.to) } : null,
    before: typeof d.before === 'number' && Number.isFinite(d.before) ? d.before : undefined,
  }))
  .handler(async ({ data }) => {
    const now = Date.now()
    const w = data.sel ?? detailWindow(now)
    const runs = await (await source()).scheduleRuns({ project: data.project, key: data.key, kind: data.kind, result: data.result, from: w.from, to: w.to, before: data.before }, now)
    return { now, runs }
  })

/**
 * One op on a project's schedules, through the control function
 * (crates/cli/src/schedules.rs): run one now, turn one or all on or off, or
 * write them again. Looking is anyone's; the rest act on production, so
 * they're a member's (server/roles.ts). The function checks both again.
 */
export const schedulesOp = createServerFn({ method: 'POST' })
  .validator((d: SchedulesOp) => checkSchedulesOp(d))
  .handler(async ({ data }) => {
    const src = await source(SCHEDULE_LOOKS.includes(data.op) ? 'viewer' : 'member')
    const viewer = await asker()
    return (await src.act({ action: 'schedules', ...data } as ActRequest, viewer.login, viewer.role)) as ControlResult<Json>
  })

/** Ask `schedulesOp` and have its answer, or its refusal as an error. */
export async function askSchedules<T>(request: SchedulesOp): Promise<T> {
  const r = await schedulesOp({ data: request })
  if (!r.ok) throw new Error(r.error)
  return r.result as T
}

/* ── retention ───────────────────────────────────────────────── */

/**
 * One op on how long deployments are kept (crates/cli/src/retention.rs): the
 * policy and its dry runs are anyone's; a project's policy a member's, the
 * install's default and a sweep of every project an owner's; a deleted preview
 * back a developer's too (server/roles.ts). The function checks them again.
 */
export const retentionOp = createServerFn({ method: 'POST' })
  .validator((d: RetentionOp) => checkRetentionOp(d))
  .handler(async ({ data }) => {
    const min: Role = looksOnly(data) ? 'viewer' : installWide(data) ? 'owner' : data.op === 'restore' ? 'developer' : 'member'
    const src = await source(min)
    const viewer = await asker()
    return (await src.retention(data, viewer.login, viewer.role)) as ControlResult<Json>
  })

/** Ask `retentionOp` and have its answer, or its refusal as an error. */
export async function askRetention<T>(request: RetentionOp): Promise<T> {
  const r = await retentionOp({ data: request })
  if (!r.ok) throw new Error(r.error)
  return r.result as T
}

/* ── spend ───────────────────────────────────────────────────── */

/**
 * Spend protection as the routers apply it: the install's budget and every
 * project's, what's paused, and the month's metered spend (server/spend.ts).
 * Anyone signed in may look, as Usage is anyone's.
 */
export const fetchSpend = createServerFn({ method: 'GET' }).handler(async () => (await source()).spend(Date.now()))

/**
 * One op through the control function (crates/cli/src/spend.rs): a budget set
 * or removed, a project kept running when the install's budget is reached,
 * projects paused or resumed. Looking is anyone's, every change an owner's;
 * the function checks again.
 */
export const spendOp = createServerFn({ method: 'POST' })
  .validator((d: SpendOp) => checkSpendOp(d))
  .handler(async ({ data }) => {
    const src = await source(SPEND_LOOKS.includes(data.op) ? 'viewer' : 'owner')
    const viewer = await asker()
    return (await src.spendOp(data, viewer.login, viewer.role)) as ControlResult<Json>
  })

/* ── updates ─────────────────────────────────────────────────── */

/**
 * Which release of forkrail the install runs, the newest one out, and an
 * upgrade or a going back as it goes (server/updates.ts). Anyone signed in may
 * look; what the upgrader said, and why it stopped, are only an owner's.
 */
export const fetchUpdates = createServerFn({ method: 'GET' }).handler(async () => {
  const src = await source()
  const viewer = await asker()
  return src.updates(Date.now(), viewer.role === 'owner')
})

/**
 * Upgrade, go back, try a stopped upgrade again, or look for a newer release:
 * an owner's, checked against the team as it is now, and again by the control
 * function. It answers once the upgrader has it; the run shows in `fetchUpdates`.
 */
export const upgradeOp = createServerFn({ method: 'POST' })
  .validator((d: UpgradeOp) => checkUpgradeOp(d))
  .handler(async ({ data }) => {
    await (await import('../server/auth.ts')).needNow('owner')
    const src = await source('owner')
    const viewer = await asker()
    return (await src.upgradeOp(data, viewer.login, viewer.role)) as ControlResult<Json>
  })

/** Ask `upgradeOp`, or have its refusal as an error. */
export async function askUpgrade(request: UpgradeOp): Promise<void> {
  const r = await upgradeOp({ data: request })
  if (!r.ok) throw new Error(r.error)
}

/** Ask `spendOp` and have the settings after it, or its refusal as an error. */
export async function askSpend(request: SpendOp): Promise<SpendView> {
  const r = await spendOp({ data: request })
  if (!r.ok) throw new Error(r.error)
  return r.result as unknown as SpendView
}

/**
 * Change a project's skew protection: on or off, the maximum age (null: the
 * default, 12 hours), a threshold deployment (null: none), the sites allowed
 * to send skew-protected requests from elsewhere. A member's; it applies at
 * once, and builds are told from the next deployment.
 */
export const saveSkewProtection = createServerFn({ method: 'POST' })
  .validator((d: { project: string; enabled?: boolean; maxAgeS?: number | null; threshold?: string | null; allowedDomains?: string[] }) => ({
    project: checked(d.project, PROJECT, 'project'),
    change: checkSkewChange(d),
  }))
  .handler(({ data }) => act({ ...data.change, action: 'settings', project: data.project }))

/** "Auto-assign custom domains": off, production deployments wait for Promote. A member's. */
export const saveAutoAssign = createServerFn({ method: 'POST' })
  .validator((d: { project: string; on: boolean }) => ({ project: checked(d.project, PROJECT, 'project'), on: d.on === true }))
  .handler(({ data }) => act({ action: 'settings', project: data.project, auto_assign_domains: data.on ? null : false }))

/* ── the firewall ────────────────────────────────────────────── */

/**
 * One op on a project's firewall, through the control function
 * (crates/cli/src/firewall.rs): look at it, stage changes, publish, discard or
 * restore a version, test a request, and attack mode and system bypasses,
 * which apply at once. Looking is anyone's; the rest is a member's, since the
 * firewall stands in front of production too (server/roles.ts). The function
 * checks the fields and the role again.
 */
export const firewallOp = createServerFn({ method: 'POST' })
  .validator((d: { project: string; request: FirewallOp; install?: boolean }) => ({ ...checkFirewallOp(d), install: d.install === true && (d.request?.op === 'limits' || d.request?.op === 'mitigations') }))
  .handler(async ({ data }) => {
    // The install's limits stand in front of every project without its own: an owner's. A
    // project's own are a member's, as its other firewall settings (the control function checks again).
    const installs = data.install
    const src = await source(FIREWALL_LOOKS.includes(data.request.op) ? 'viewer' : installs ? 'owner' : 'member')
    const viewer = await asker()
    const project = installs ? null : data.project
    return (await src.firewall(project, data.request, viewer.login, viewer.role)) as ControlResult<Json>
  })

/** Ask `firewallOp` and have its answer, or its refusal as an error; `install` for the install's limits instead of the project's. */
export async function askFirewall<T>(project: string, request: FirewallOp, install?: boolean): Promise<T> {
  const r = await firewallOp({ data: { project, request, ...(install ? { install } : {}) } })
  if (!r.ok) throw new Error(r.error)
  return r.result as T
}

const fwProject = (d: { project?: unknown }) => checked(d.project, PROJECT, 'project')
const fwRange = (v: unknown): FwRange => (isFwRange(v) ? v : '24h')
const fwActions = (v: unknown): TrafficAction[] | undefined => {
  const list = Array.isArray(v) ? v.filter((a): a is TrafficAction => (TRAFFIC_ACTIONS as readonly string[]).includes(a)) : []
  return list.length ? [...new Set(list)] : undefined
}

/** What the firewall did with a project's requests over a window: by action, over time, and by rule. */
export const fetchFirewallOverview = createServerFn({ method: 'GET' })
  .validator((d: { project: string; range?: FwRange }) => ({ project: fwProject(d), range: fwRange(d.range) }))
  .handler(async ({ data }) => ({ now: Date.now(), ...(await (await source()).firewallOverview(data.project, data.range)) }))

/** The busiest values of one dimension (addresses, networks, paths…), with what the firewall did with each. */
export const fetchFirewallTop = createServerFn({ method: 'GET' })
  .validator((d: { project: string; range?: FwRange; dim: Dimension; actions?: TrafficAction[] }) => {
    if (!isDimension(d.dim)) throw new Error('Not something traffic is listed by')
    return { project: fwProject(d), range: fwRange(d.range), dim: d.dim, actions: fwActions(d.actions) }
  })
  .handler(async ({ data }) => ({ now: Date.now(), ...(await (await source()).firewallTop(data.project, data.range, data.dim, data.actions, 10)) }))

/** One value of a dimension: its requests by action over time, and its busiest values of another. */
export const fetchFirewallInspect = createServerFn({ method: 'GET' })
  .validator((d: { project: string; range?: FwRange; dim: Dimension; value: string; by: Dimension }) => {
    if (!isDimension(d.dim) || !isDimension(d.by)) throw new Error('Not something traffic is listed by')
    if (typeof d.value !== 'string' || d.value.length > 2000) throw new Error('Not a value to look at')
    return { project: fwProject(d), range: fwRange(d.range), dim: d.dim, value: d.value, by: d.by }
  })
  .handler(async ({ data }) => ({ now: Date.now(), ...(await (await source()).firewallInspect(data.project, data.range, data.dim, data.value, data.by)) }))

/** A page of the requests the firewall answered, newest first. */
export const fetchFirewallEvents = createServerFn({ method: 'GET' })
  .validator((d: { project: string; range?: FwRange; actions?: TrafficAction[]; rule?: string; before?: number }) => ({
    project: fwProject(d),
    range: fwRange(d.range),
    actions: fwActions(d.actions),
    rule: typeof d.rule === 'string' && d.rule && d.rule.length <= 200 ? d.rule : undefined,
    before: typeof d.before === 'number' && Number.isFinite(d.before) ? d.before : undefined,
  }))
  .handler(async ({ data }) => ({ now: Date.now(), events: await (await source()).firewallEvents(data) }))

/** What the system mitigations refused, on every router: they stand in front of every project. */
export const fetchFirewallShield = createServerFn({ method: 'GET' })
  .validator((d: { range?: FwRange }) => ({ range: fwRange(d.range) }))
  .handler(async ({ data }) => ({ now: Date.now(), ...(await (await source()).firewallShield(data.range)) }))

/** What adding a domain to a project would take, before it's added: the records it needs, its pair, what's in the way. */
export const fetchDomainPlan = createServerFn({ method: 'GET' })
  .validator((d: { domain: string; project: string }) => ({ domain: typeof d.domain === 'string' ? d.domain.slice(0, 300) : '', project: checked(d.project, PROJECT, 'project') }))
  .handler(async ({ data }) => (await source()).domainPlan(data.domain, data.project))

/** Make a deployment production. A preview whose env vars differ from production's is refused unless `previewEnv` says what to do. */
export const promoteDeployment = createServerFn({ method: 'POST' })
  .validator((d: { id: string; previewEnv?: 'refuse' | 'keep' | 'republish' }) => ({
    id: checked(d.id, DEPLOYMENT_ID, 'deployment id'),
    previewEnv: (['refuse', 'keep', 'republish'] as const).find((v) => v === (d.previewEnv ?? 'refuse')) ?? 'refuse',
  }))
  .handler(({ data }) => act({ action: 'promote', id: data.id, preview_env: data.previewEnv }))

/** Point production back at `to`, a deployment that has been production, or at the one before. */
export const rollbackProject = createServerFn({ method: 'POST' })
  .validator((d: { project: string; to?: string }) => ({
    project: checked(d.project, PROJECT, 'project'),
    to: d.to === undefined ? undefined : checked(d.to, DEPLOYMENT_ID, 'deployment id'),
  }))
  .handler(({ data }) => act({ action: 'rollback', project: data.project, to: data.to }))

/**
 * Make a deployment again with the project's env vars and settings as they are
 * now: built again from its source if it was built in the builder (without the
 * project's build cache if `noCache`), else its build published again.
 */
export const redeployDeployment = createServerFn({ method: 'POST' })
  .validator((d: { id: string; production?: boolean; noCache?: boolean }) => ({
    id: checked(d.id, DEPLOYMENT_ID, 'deployment id'),
    production: d.production === true,
    noCache: d.noCache === true,
  }))
  .handler(({ data }) => act({ action: 'redeploy', id: data.id, production: data.production, no_cache: data.noCache }))

/** Stop a deployment building in the builder. */
export const cancelDeployment = createServerFn({ method: 'POST' })
  .validator((d: { id: string }) => ({ id: checked(d.id, DEPLOYMENT_ID, 'deployment id') }))
  .handler(({ data }) => act({ action: 'build_cancel', id: data.id }))

/**
 * Where a project's functions run from its next deployment: regions by AWS's
 * names, or null for the default (the home region alone). The control function
 * refuses a region functions can't run in yet.
 */
export const saveFunctionRegions = createServerFn({ method: 'POST' })
  .validator((d: { project: string; regions: string[] | null }) => {
    if (d.regions !== null && (!Array.isArray(d.regions) || !d.regions.length || d.regions.some((r) => typeof r !== 'string' || !functionRegion(r)))) {
      throw new Error('Pick at least one region functions can run in')
    }
    return { project: checked(d.project, PROJECT, 'project'), regions: d.regions === null ? null : awsRegions(d.regions) }
  })
  .handler(async ({ data }) => {
    const r = await act({ action: 'settings', project: data.project, regions: data.regions })
    if (r.ok && !(r.result && typeof r.result === 'object' && 'regions' in r.result)) {
      return { ok: false as const, error: "This install's control function is older than function regions, so nothing changed: release forkrail's backend, then save again." }
    }
    return r
  })

/** Every region functions may run in, whether it has a router, and what functions there still need; null from an older control function. */
export const fetchRegionStatus = createServerFn({ method: 'GET' })
  .validator((d: { fresh?: boolean } | undefined) => ({ fresh: d?.fresh === true }))
  .handler(async ({ data }) => (await source()).regionStatus(data.fresh))

/**
 * A project's function settings for its next deployments; null goes back to
 * the default. Requests per instance (`maxInflight`) applies at once instead.
 */
export const saveFunctionSettings = createServerFn({ method: 'POST' })
  .validator((d: { project: string; memoryMb?: number | null; maxDurationS?: number | null; concurrent?: boolean | null; maxInflight?: number | null; framework?: string | null; build?: BuildSettings }) => ({
    project: checked(d.project, PROJECT, 'project'),
    memoryMb: setting(d.memoryMb, 128, 10_240, 'Memory'),
    maxDurationS: setting(d.maxDurationS, 1, 900, 'Max duration'),
    concurrent: d.concurrent === undefined || d.concurrent === null || typeof d.concurrent === 'boolean' ? d.concurrent : undefined,
    maxInflight: setting(d.maxInflight, MAX_INFLIGHT.MIN, MAX_INFLIGHT.MAX, 'Requests per instance'),
    framework: preset(d.framework),
    // All three together, each a value or null for the framework's own.
    build: d.build === undefined ? undefined : buildSettingsRequest(buildSettingsOf(d.build)),
  }))
  // Concurrent compute goes as `fluid`, the key control and the project's file keep it under.
  .handler(async ({ data }) => {
    const r = await act({ action: 'settings', project: data.project, memory_mb: data.memoryMb, max_duration_s: data.maxDurationS, fluid: data.concurrent, max_inflight: data.maxInflight, framework: data.framework, ...data.build })
    // A control function from before the setting ignores it, and answers without it.
    if (r.ok && data.maxInflight !== undefined && !(r.result && typeof r.result === 'object' && 'max_inflight' in r.result)) {
      return { ok: false as const, error: "This install's control function is older than requests per instance, so that didn't change: release forkrail's backend, then save again." }
    }
    if (r.ok && data.build !== undefined && !(r.result && typeof r.result === 'object' && 'build_command' in r.result)) {
      return { ok: false as const, error: "This install's control function is older than Build and Output Settings, so they didn't change: release forkrail's backend, then save again." }
    }
    return r
  })

/** Build and Output Settings as sent: each a string or null (the framework's own), checked by the control function's rules. */
function buildSettingsOf(d: unknown): BuildSettings {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
  const one = (key: keyof BuildSettings): string | null => {
    const v = o[key]
    if (v === undefined || v === null) return null
    if (typeof v !== 'string') throw new Error(`${key}: a string or null`)
    const problem = buildSettingProblem(key, v)
    if (problem) throw new Error(problem)
    return v
  }
  return { buildCommand: one('buildCommand'), outputDirectory: one('outputDirectory'), installCommand: one('installCommand') }
}

/**
 * Where a change goes: its targets, or with `branch`, that Git branch's
 * previews (Preview alone), sent with no targets so that a control function
 * from before branches refuses it rather than change Preview's own.
 */
function envScope(d: { targets?: EnvTarget[]; branch?: string }): { targets: EnvTarget[] } | { branch: string } {
  if (d.branch === undefined || d.branch === '') return { targets: targetsOf(d.targets) }
  const problem = typeof d.branch === 'string' ? branchProblem(d.branch) : 'Not a branch name'
  if (problem) throw new Error(problem)
  if (d.targets && (d.targets.length !== 1 || d.targets[0] !== 'preview')) throw new Error('A branch’s value is for its previews only')
  return { branch: d.branch }
}

/** Set env vars for a project, or for one branch's previews. The values go to the control function and are never sent back. */
export const setEnvVars = createServerFn({ method: 'POST' })
  .validator((d: { project: string; values: Record<string, string>; targets?: EnvTarget[]; branch?: string }) => {
    const entries = Object.entries(d.values ?? {})
    if (!entries.length || entries.length > 200) throw new Error('Between 1 and 200 variables at once')
    for (const [k, v] of entries) {
      checked(k, ENV_KEY, 'variable name')
      if (typeof v !== 'string' || !v || v.length > MAX_ENV_VALUE) throw new Error(`${k}: a value of 1 to 65,536 characters`)
    }
    return { project: checked(d.project, PROJECT, 'project'), values: Object.fromEntries(entries), scope: envScope(d) }
  })
  .handler(({ data }) => act({ action: 'env_set', project: data.project, values: data.values, ...data.scope }))

export const removeEnvVar = createServerFn({ method: 'POST' })
  .validator((d: { project: string; key: string; targets?: EnvTarget[]; branch?: string }) => ({
    project: checked(d.project, PROJECT, 'project'),
    key: checked(d.key, ENV_KEY, 'variable name'),
    scope: envScope(d),
  }))
  .handler(({ data }) => act({ action: 'env_remove', project: data.project, key: data.key, ...data.scope }))

/* ── a project's Git repository ──────────────────────────────── */

const REPO = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/

/** An optional line of text: trimmed, undefined when empty. */
function optional(value: unknown, max: number, what: string): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string' || value.length > max) throw new Error(`Not a valid ${what}`)
  return value.trim() || undefined
}

/**
 * The repositories a project can be connected to: the ones the install's GitHub
 * App was given, the most recently pushed first, narrowed by `query`. For
 * members: it names the account's private repositories.
 */
export const fetchGitRepos = createServerFn({ method: 'GET' })
  .validator((d: { query?: string; fresh?: boolean }) => ({ query: optional(d.query, 200, 'search') ?? '', fresh: d.fresh === true }))
  .handler(async ({ data }) => (await source('member')).gitRepos(data.query, data.fresh, (await asker()).login))

/**
 * A repository's folders on `branch` (its default if not given), with the apps
 * in them and the one to fill in as the root directory. For members, and only
 * the repositories `fetchGitRepos` lists.
 */
export const fetchGitFolders = createServerFn({ method: 'GET' })
  .validator((d: { repo: string; branch?: string }) => ({ repo: checked(d.repo, REPO, 'repository'), branch: optional(d.branch, 255, 'branch') }))
  .handler(async ({ data }) => (await source('member')).gitFolders(data.repo, data.branch, (await asker()).login))

/**
 * Connect a project to a repository: every push deploys from then on, `branch`
 * (the repository's default if not given) to production and any other branch to
 * a preview. Asked again for a connected project, it changes the branch, the
 * root directory or `workspace`, which is off unless sent: say it again with any
 * change, or it goes.
 */
export const connectGitRepo = createServerFn({ method: 'POST' })
  .validator((d: { project: string; repo: string; branch?: string; root?: string; workspace?: boolean }) => {
    const root = optional(d.root, 200, 'root directory')
    return {
      project: checked(d.project, PROJECT, 'project'),
      repo: checked(d.repo, REPO, 'repository'),
      branch: optional(d.branch, 255, 'branch'),
      root,
      // The rest of the repository with the root directory's builds: only with one.
      workspace: d.workspace === true && !!root,
    }
  })
  .handler(({ data }) => act({ action: 'git_connect', project: data.project, repo: data.repo, branch: data.branch, root: data.root, workspace: data.workspace }))

/** Stop deploying a project from its repository. Its deployments stay. */
export const disconnectGitRepo = createServerFn({ method: 'POST' })
  .validator((d: { project: string }) => ({ project: checked(d.project, PROJECT, 'project') }))
  .handler(({ data }) => act({ action: 'git_disconnect', project: data.project }))

/**
 * Make a project from a repository: connected from the start, with `env` for
 * production and previews alike, and its production branch (`branch`, or the
 * repository's default) building at once. For members. Answers the first
 * deployment's id, or why there's none: its build couldn't be started, or its
 * variables couldn't be saved (the project is there all the same).
 */
/** A new project's name, by the rules the control function holds it to too (crates/cli deploy.rs `check_project`). */
function newName(name: unknown): string {
  const project = checked(name, PROJECT, 'project name')
  const problem = projectNameProblem(project, [])
  if (problem) throw new Error(problem)
  return project
}

export const createProjectFromRepo = createServerFn({ method: 'POST' })
  .validator((d: { project: string; repo: string; branch?: string; root?: string; workspace?: boolean; env?: Record<string, string>; framework?: string } & Partial<BuildSettings>) => {
    const entries = Object.entries(d.env ?? {})
    if (entries.length > 200) throw new Error('At most 200 variables at once')
    for (const [k, v] of entries) {
      checked(k, ENV_KEY, 'variable name')
      if (typeof v !== 'string' || !v || v.length > MAX_ENV_VALUE) throw new Error(`${k}: a value of 1 to 65,536 characters`)
    }
    const root = optional(d.root, 200, 'root directory')
    return {
      project: newName(d.project),
      repo: checked(d.repo, REPO, 'repository'),
      branch: optional(d.branch, 255, 'branch'),
      root,
      workspace: d.workspace === true && !!root,
      env: Object.fromEntries(entries),
      framework: preset(d.framework) ?? undefined,
      // Each the framework's own unless set (lib/build-settings.ts); the control function checks them again.
      ...buildSettingsRequest(buildSettingsOf(d)),
    }
  })
  .handler(async ({ data }) => {
    const src = await source('member')
    const viewer = await asker()
    return src.createProject(data, viewer.login, viewer.role)
  })

/**
 * Make a project without a repository: empty (deployed later from a terminal),
 * or from one of the templates, whose production deployment starts building at
 * once. For members. Answers that deployment's id, or why there's none.
 */
export const newProject = createServerFn({ method: 'POST' })
  .validator((d: { project: string; template?: string }) => ({
    project: newName(d.project),
    template: d.template === undefined ? undefined : checked(d.template, /^[a-z0-9-]{1,40}$/, 'template'),
  }))
  .handler(async ({ data }) => {
    const src = await source('member')
    const viewer = await asker()
    return src.newProject(data, viewer.login, viewer.role)
  })

/**
 * Delete a project and everything of it. A member's; the name is typed again
 * (`confirm`), so a stale page can't delete another.
 */
export const deleteProject = createServerFn({ method: 'POST' })
  .validator((d: { project: string; confirm: string }) => {
    const project = checked(d.project, PROJECT, 'project name')
    if (d.confirm !== project) throw new Error(`type ${project} to delete it`)
    return { project }
  })
  .handler(async ({ data }) => {
    const src = await source('member')
    const viewer = await asker()
    return src.deleteProject(data.project, viewer.login, viewer.role)
  })

/**
 * Show a project by another name. Only the name it's shown by changes: its id
 * stays in its addresses, its pages' addresses and everything stored of it.
 * Its id as `name` goes back to it. A member's; the control function checks the
 * name against the other projects' ids and names, which only it sees whole.
 */
export const renameProject = createServerFn({ method: 'POST' })
  .validator((d: { project: string; name: string }) => {
    const project = checked(d.project, PROJECT, 'project')
    const name = typeof d.name === 'string' ? d.name.trim() : ''
    // The id itself needs no checking: it's how the name is given back.
    const problem = name === project ? null : name ? projectNameProblem(name, []) : 'A name, please'
    if (problem) throw new Error(problem)
    return { project, name }
  })
  .handler(async ({ data }) => {
    const src = await source('member')
    const viewer = await asker()
    return (await src.act({ action: 'project_rename', project: data.project, name: data.name }, viewer.login, viewer.role)) as ControlResult<Renamed>
  })

/** Remove a deployment that isn't production. A developer may remove a preview. */
export const removeDeployment = createServerFn({ method: 'POST' })
  .validator((d: { id: string }) => ({ id: checked(d.id, DEPLOYMENT_ID, 'deployment id') }))
  .handler(({ data }) => act({ action: 'remove', id: data.id }))

/** A deployment's source: the project's own files, by name; each file's text is fetched when it's opened. */
export const fetchSourceList = createServerFn({ method: 'GET' })
  .validator((d: { id: string }) => ({ id: checked(d.id, DEPLOYMENT_ID, 'deployment id') }))
  .handler(async ({ data }) => (await source()).sourceList(data.id))

/** A deployment's static files, from its manifest: each path with its size and type. */
export const fetchStaticAssets = createServerFn({ method: 'GET' })
  .validator((d: { project: string; id: string }) => ({ project: checked(d.project, PROJECT, 'project'), id: checked(d.id, DEPLOYMENT_ID, 'deployment id') }))
  .handler(async ({ data }) => (await source()).staticAssets(data.id, data.project))

export const fetchSourceFile = createServerFn({ method: 'GET' })
  .validator((d: { id: string; path: string }) => {
    if (typeof d.path !== 'string' || !d.path || d.path.length > 1024) throw new Error('Not a valid path')
    return { id: checked(d.id, DEPLOYMENT_ID, 'deployment id'), path: d.path }
  })
  .handler(async ({ data }) => (await source()).sourceFile(data.id, data.path, (await asker()).login))

/** A deployment's build log after line `after`, a page at a time (server/builds.ts). */
export const fetchBuildLog = createServerFn({ method: 'GET' })
  .validator((d: { id: string; after: number }) => {
    if (!Number.isInteger(d.after) || d.after < 0) throw new Error('after: a line number')
    return { id: checked(d.id, DEPLOYMENT_ID, 'deployment id'), after: d.after }
  })
  .handler(async ({ data }) => (await source()).buildLog(data.id, data.after))

/* ── deploy hooks ────────────────────────────────────────────── */

/** A project's deploy hooks (never their secrets), and whether it can have any. Anyone may look. */
export const fetchDeployHooks = createServerFn({ method: 'GET' })
  .validator((d: { project: string }) => ({ project: checked(d.project, PROJECT, 'project') }))
  .handler(async ({ data }) => ({ now: Date.now(), hooks: await (await source()).deployHooks(data.project) }))

/**
 * Make or remove a project's deploy hook, through the control function
 * (crates/cli/src/deploy_hooks.rs). A member's (server/roles.ts); a new
 * hook's secret comes back this once, in its address on this dashboard.
 */
export const deployHooksOp = createServerFn({ method: 'POST' })
  .validator((d: DeployHooksOp) => checkDeployHooksOp(d))
  .handler(async ({ data }) => {
    const src = await source(DEPLOY_HOOK_LOOKS.includes(data.op) ? 'viewer' : 'developer')
    const viewer = await asker()
    const r = await src.deployHookChange(data, viewer.login, viewer.role)
    if (!r.ok || data.op !== 'create') return r as ControlResult<Json>
    const made = r.result as DeployHookCreated
    const origin = (await import('../server/deploy-hooks.ts')).currentOrigin()
    return { ok: true, result: { ...made, url: deployHookUrl(origin, data.project, made.secret) } } as ControlResult<Json>
  })

/* ── drains ──────────────────────────────────────────────────── */

/**
 * One op on a project's drains (crates/cli/src/drains.rs), through the control function: the list
 * comes with what each delivered in the last day (server/drains.ts). Looking is anyone's; the rest
 * is a member's (server/roles.ts), and the function checks again. With sample data,
 * server/drains-sample.ts answers and nothing is sent.
 */
export const drainsOp = createServerFn({ method: 'POST' })
  .validator((d: DrainsOp) => checkDrainsOp(d))
  .handler(async ({ data }): Promise<ControlResult<Json>> => {
    const src = await source(DRAINS_LOOKS.includes(data.op) ? 'viewer' : 'developer')
    const viewer = await asker()
    if (SAMPLE) return (await (await import('../server/drains-sample.ts')).run(data, viewer.login)) as ControlResult<Json>
    if (data.op === 'list') {
      try {
        const list = await (await import('../server/drains.ts')).listDrains(data.project, viewer.login, 'dashboard', viewer.role)
        return { ok: true, result: list as unknown as Json }
      } catch (e) {
        return { ok: false, error: (e as Error).message }
      }
    }
    return (await src.act({ action: 'drains', ...data } as ActRequest, viewer.login, viewer.role)) as ControlResult<Json>
  })

/** Ask `drainsOp` and have its answer, or its refusal as an error. */
export async function askDrains<T>(request: DrainsOp): Promise<T> {
  const r = await drainsOp({ data: request })
  if (!r.ok) throw new Error(r.error)
  return r.result as unknown as T
}

/* ── notifications, the team's email, webhooks ──────────────── */

/**
 * The notifications module once the asker's role allows `min`: kept in the
 * dashboard's table (server/notifications.ts), or in memory with sample data.
 */
async function notify(min: Role = 'viewer'): Promise<typeof import('../server/notifications.ts')> {
  await (await import('../server/auth.ts')).need(min)
  return SAMPLE ? import('../server/notify-sample.ts') : import('../server/notifications.ts')
}

const strings = (v: unknown, max: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, max) : [])

/** The bell: the asker's newest notifications. */
export const fetchNotifications = createServerFn({ method: 'GET' }).handler(async () => ({ now: Date.now(), ...(await (await notify()).feed()) }))

/** Mark notifications the bell showed as read. */
export const markNotificationsRead = createServerFn({ method: 'POST' })
  .validator((d: { ids: string[] }) => ({ ids: strings(d.ids, 50).filter((id) => NOTIFICATION_ID.test(id)) }))
  .handler(async ({ data }) => {
    await (await notify()).markRead(data.ids)
    return { ok: true }
  })

/** Archive a notification, or put it back. */
export const archiveNotification = createServerFn({ method: 'POST' })
  .validator((d: { id: string; archived: boolean }) => ({ id: checked(d.id, NOTIFICATION_ID, 'notification'), archived: d.archived !== false }))
  .handler(async ({ data }) => {
    await (await notify()).archive(data.id, data.archived)
    return { ok: true }
  })

/** The asker's notification settings: which kinds reach them where, and their verified address. */
export const fetchNotifyPrefs = createServerFn({ method: 'GET' }).handler(async () => ({ now: Date.now(), ...(await (await notify()).prefs()) }))

export const setNotifyChannel = createServerFn({ method: 'POST' })
  .validator((d: { type: string; channel: string; on: boolean }) => {
    if (!isNotifyType(d.type)) throw new Error('Not a kind of notification')
    const channel = CHANNELS.find((c) => c === d.channel)
    if (!channel) throw new Error('Web or email')
    return { type: d.type, channel: channel as Channel, on: d.on === true }
  })
  .handler(async ({ data }) => (await notify()).setChannel(data.type, data.channel, data.on))

/** Send a link that makes `email` the asker's address, once they open it signed in. */
export const sendVerifyEmail = createServerFn({ method: 'POST' })
  .validator((d: { email: string }) => {
    const email = cleanEmail(d.email)
    if (!email) throw new Error('Not an email address')
    return { email }
  })
  .handler(async ({ data }) => {
    const n = await notify()
    return n.sendVerification(data.email, (await import('../server/deploy-hooks.ts')).currentOrigin())
  })

export const verifyNotifyEmail = createServerFn({ method: 'POST' })
  .validator((d: { token: string }) => ({ token: typeof d.token === 'string' ? d.token.slice(0, 200) : '' }))
  .handler(async ({ data }) => (await notify()).verify(data.token))

/** How the install sends email: an owner's to see and change. The SMTP password never comes back. */
export const fetchEmailConfig = createServerFn({ method: 'GET' }).handler(async () => ({ now: Date.now(), config: await (await notify('owner')).emailConfig() }))

export const saveEmailConfig = createServerFn({ method: 'POST' })
  .validator((d: unknown) => checkEmailInput(d))
  .handler(async ({ data }) => (await notify('owner')).saveEmail(data))

function domainOf(d: { domain: string }) {
  const domain = typeof d.domain === 'string' ? d.domain.trim().toLowerCase() : ''
  if (!validDomain(domain)) throw new Error('Not a domain')
  return { domain }
}

/** What SES says of the From address's domain (through the sender function). */
export const fetchSesStatus = createServerFn({ method: 'GET' })
  .validator(domainOf)
  .handler(async ({ data }) => (await notify('owner')).sesStatus(data.domain))

export const setupSes = createServerFn({ method: 'POST' })
  .validator(domainOf)
  .handler(async ({ data }) => ({ tokens: await (await notify('owner')).sesSetup(data.domain) }))

/** A test email to `to`, or the owner's own verified address. */
export const sendTestEmail = createServerFn({ method: 'POST' })
  .validator((d: { to?: string }) => {
    if (d.to === undefined || d.to === '') return { to: null }
    const to = cleanEmail(d.to)
    if (!to) throw new Error('Not an email address')
    return { to }
  })
  .handler(async ({ data }) => (await notify('owner')).testEmail(data.to))

/** The team's webhooks (an owner's), and the projects one can be limited to. */
export const fetchWebhooks = createServerFn({ method: 'GET' }).handler(async () => {
  const n = await notify('owner')
  const [webhooks, names] = await Promise.all([n.webhooks(), (await source()).projectNames(Date.now())])
  return { now: Date.now(), webhooks, projects: names.map((p) => p.name).sort() }
})

/** A new webhook: its signing secret comes back this once. */
export const createWebhook = createServerFn({ method: 'POST' })
  .validator((d: unknown) => checkWebhookInput(d))
  .handler(async ({ data }) => (await notify('owner')).createWebhook(data))

export const updateWebhook = createServerFn({ method: 'POST' })
  .validator((d: { id: string; url: string; events: string[]; projects: 'all' | string[] }) => ({ id: checked(d.id, WEBHOOK_ID, 'webhook'), input: checkWebhookInput(d) }))
  .handler(async ({ data }) => (await notify('owner')).updateWebhook(data.id, data.input))

export const deleteWebhook = createServerFn({ method: 'POST' })
  .validator((d: { id: string }) => ({ id: checked(d.id, WEBHOOK_ID, 'webhook') }))
  .handler(async ({ data }) => {
    await (await notify('owner')).deleteWebhook(data.id)
    return { ok: true }
  })

export const fetchWebhookDeliveries = createServerFn({ method: 'GET' })
  .validator((d: { id: string }) => ({ id: checked(d.id, WEBHOOK_ID, 'webhook') }))
  .handler(async ({ data }) => ({ now: Date.now(), deliveries: await (await notify('owner')).deliveries(data.id) }))

/** Send a webhook a test event now: how it answered. */
export const testWebhook = createServerFn({ method: 'POST' })
  .validator((d: { id: string }) => ({ id: checked(d.id, WEBHOOK_ID, 'webhook') }))
  .handler(async ({ data }) => (await notify('owner')).testWebhook(data.id))

/* ── query options ───────────────────────────────────────────── */

/**
 * For `structuralSharing`: keep what's shown when a refetch answers with something read earlier.
 * Each server keeps its own copy for a few seconds, so the next answer can come from one that read
 * before the last; figures that went up would come back down for a moment.
 */
function newer<T>(at: (d: T) => number) {
  return (old: unknown, next: unknown) => (old !== undefined && at(old as T) > at(next as T) ? old : next)
}

/**
 * What demo values call each real name (Account → Demo and recording), shown
 * only while they're off: with them on, the answer itself would be swapped.
 */
export const fetchDemoNames = createServerFn({ method: 'GET' }).handler(async () => {
  await source()
  const demo = await import('../server/demo.ts')
  // With blur on too: the list is for choosing names, with nobody watching.
  const v = demo.currentView()
  if (v.mode === 'demo' || v.blur) return { on: true, names: [] as Awaited<ReturnType<typeof demo.names>> }
  return { on: false, names: await demo.names() }
})

/**
 * The page that's open, as it reads once demo values turn on (`demo`) or off
 * (`real`), so switching keeps it: `/projects/<real>` becomes `/projects/<demo>`.
 * It swaps on its own (server/demo.ts), past the swap every other function gets.
 */
export const fetchDemoAddress = createServerFn({ method: 'GET' })
  .validator((d: { path: string; to: 'demo' | 'real' }) => ({ path: String(d.path).slice(0, 2000), to: d.to === 'real' ? ('real' as const) : ('demo' as const) }))
  .handler(async ({ data }) => {
    await source()
    return { path: await (await import('../server/demo.ts')).address(data.path, data.to) }
  })

/** The names blur covers by itself, of the kinds chosen (components/blur.tsx); none with blur off. */
export const fetchBlurNames = createServerFn({ method: 'GET' })
  .validator((d: { kinds: string }) => ({ kinds: String(d.kinds).slice(0, 10) }))
  .handler(async ({ data }) => {
    await source()
    const demo = await import('../server/demo.ts')
    if (!demo.currentView().blur) return { names: [] as { v: string; k: string }[] }
    return { names: await demo.blurNames(data.kinds.split('') as never) }
  })

export const q = {
  overview: () => queryOptions({ queryKey: ['overview'], queryFn: () => fetchOverview(), refetchInterval: 10_000 }),
  project: (project: string) =>
    queryOptions({ queryKey: ['project', project], queryFn: () => fetchProject({ data: { project } }), refetchInterval: 10_000 }),
  preview: (project: string, id?: string) =>
    queryOptions({
      queryKey: ['preview', project, id ?? 'production'],
      queryFn: () => fetchPreview({ data: { project, id } }),
      staleTime: 5 * 60_000,
      retry: false,
      // Nothing yet (still building): asked again until there is; just ended, again in a moment.
      refetchInterval: (query) => (query.state.data?.soon ? 2_000 : query.state.data && !query.state.data.preview ? 10_000 : false),
    }),
  deployments: (project?: string) =>
    queryOptions({ queryKey: ['deployments', project ?? '*'], queryFn: () => fetchDeployments({ data: { project } }), refetchInterval: 2_000 }),
  deployment: (project: string, id: string) =>
    queryOptions({ queryKey: ['deployment', project, id], queryFn: () => fetchDeployment({ data: { project, id } }) }),
  logs: (project?: string, range: LogRange = '1h', filters: LogFilters = {}, sel: LogWindow | null = null) =>
    queryOptions({
      queryKey: ['logs', project ?? '*', range, filters, sel],
      queryFn: () => fetchLogs({ data: { project, range, filters, sel } }),
      staleTime: Infinity,
    }),
  requestLog: (r: { project: string; id: string; time: number; totalMs: number }) =>
    queryOptions({
      queryKey: ['request-log', r.project, r.id],
      queryFn: () => fetchRequestLog({ data: { project: r.project, id: r.id, time: r.time, totalMs: r.totalMs } }),
      staleTime: 5_000,
    }),
  logStats: (project?: string, range: LogRange = '1h', filters: LogFilters = {}, sel: LogWindow | null = null) =>
    queryOptions({
      queryKey: ['log-stats', project ?? '*', range, filters, sel],
      queryFn: () => fetchLogStats({ data: { project, range, filters, sel } }),
      staleTime: 5_000,
    }),
  lines: (project?: string, range: LogRange = '1h', filters: LineFilters = {}, sel: LogWindow | null = null) =>
    queryOptions({
      queryKey: ['lines', project ?? '*', range, filters, sel],
      queryFn: () => fetchLines({ data: { project, range, filters, sel } }),
      staleTime: Infinity,
    }),
  lineStats: (project?: string, range: LogRange = '1h', filters: LineFilters = {}, sel: LogWindow | null = null) =>
    queryOptions({
      queryKey: ['line-stats', project ?? '*', range, filters, sel],
      queryFn: () => fetchLineStats({ data: { project, range, filters, sel } }),
      staleTime: 5_000,
    }),
  observability: (project: string | undefined, range: Range) =>
    queryOptions({ queryKey: ['obs', project ?? '*', range], queryFn: () => fetchObservability({ data: { project, range } }), refetchInterval: 30_000 }),
  starts: (project: string | undefined, range: Range) =>
    queryOptions({ queryKey: ['starts', project ?? '*', range], queryFn: () => fetchStarts({ data: { project, range } }), refetchInterval: 30_000, refetchIntervalInBackground: false }),
  /** A deployment's build never changes. */
  nextBuild: (project: string, id: string) =>
    queryOptions({ queryKey: ['next-build', project, id], queryFn: () => fetchNextBuild({ data: { project, id } }), staleTime: Infinity, retry: 1 }),
  cacheSplit: (project: string | undefined, range: Range) =>
    queryOptions({ queryKey: ['cache', project ?? '*', 'split', range], queryFn: () => fetchCacheSplit({ data: { project, range } }), refetchInterval: 30_000, refetchIntervalInBackground: false }),
  cdnOverview: (project: string, range: Range) =>
    queryOptions({ queryKey: ['cdn', project, range], queryFn: () => fetchCdnOverview({ data: { project, range } }), refetchInterval: 30_000, refetchIntervalInBackground: false }),
  /** The Observability tabs: refreshed as the Overview is. */
  functionStats: (project: string | undefined, range: Range) =>
    queryOptions({ queryKey: ['obs-functions', project ?? '*', range], queryFn: () => fetchFunctionStats({ data: { project, range } }), refetchInterval: 30_000, refetchIntervalInBackground: false }),
  requestStats: (project: string | undefined, range: Range) =>
    queryOptions({ queryKey: ['obs-requests', project ?? '*', range], queryFn: () => fetchRequestStats({ data: { project, range } }), refetchInterval: 30_000, refetchIntervalInBackground: false }),
  externalStats: (project: string | undefined, range: Range) =>
    queryOptions({ queryKey: ['obs-external', project ?? '*', range], queryFn: () => fetchExternalStats({ data: { project, range } }), refetchInterval: 30_000, refetchIntervalInBackground: false }),
  middlewareStats: (project: string | undefined, range: Range) =>
    queryOptions({ queryKey: ['obs-middleware', project ?? '*', range], queryFn: () => fetchMiddlewareStats({ data: { project, range } }), refetchInterval: 30_000, refetchIntervalInBackground: false }),
  cachePaths: (project: string | undefined, range: Range) =>
    queryOptions({ queryKey: ['cache', project ?? '*', 'paths', range], queryFn: () => fetchCachePaths({ data: { project, range } }), refetchInterval: 30_000, refetchIntervalInBackground: false }),
  /** A purge through `cacheOp` answers the purges, which replace ['cache', project, 'purges'], and invalidates the store's. */
  cacheStore: (project: string, deployment: string, environment: 'production' | 'preview') =>
    queryOptions({
      queryKey: ['cache', project, 'store', deployment, environment],
      queryFn: () => fetchCacheStore({ data: { project, deployment, environment } }),
      refetchInterval: 30_000,
      refetchIntervalInBackground: false,
      retry: 1,
    }),
  cachePurges: (project: string) => queryOptions({ queryKey: ['cache', project, 'purges'], queryFn: async () => ({ ...(await askCache({ op: 'list', project })), now: Date.now() }), retry: 1 }),
  keepWarmState: (project: string) =>
    queryOptions({ queryKey: ['keep-warm', project], queryFn: () => fetchKeepWarmState({ data: { project } }), refetchInterval: 30_000, refetchIntervalInBackground: false }),
  /** Web Analytics: refreshed every minute; the online figure every 30 s. Switching it on or off invalidates ['web'] and the project names. */
  webStats: (project: string, range: WebRange, env: WebEnv, filters: WebFilters) =>
    queryOptions({
      queryKey: ['web', project, range, env, filters],
      queryFn: () => fetchWebStats({ data: { project, range, env, filters } }),
      refetchInterval: 30_000,
      refetchIntervalInBackground: false,
      structuralSharing: newer((d: Awaited<ReturnType<typeof fetchWebStats>>) => d.stats.at),
    }),
  webOnline: (project: string, env: WebEnv) =>
    queryOptions({
      queryKey: ['web', project, 'online', env],
      queryFn: () => fetchWebOnline({ data: { project, env } }),
      refetchInterval: 15_000,
      refetchIntervalInBackground: false,
      structuralSharing: newer((d: Awaited<ReturnType<typeof fetchWebOnline>>) => d.at),
    }),
  /**
   * Keyed only by period (`period`, `from`, `to`): environment and project filters run
   * instantaneously on the client against the period's slices, with zero server round-trips.
   */
  usage: (query?: UsagePeriodQuery) => {
    const norm = normalizeUsagePeriodQuery(query)
    return queryOptions({
      queryKey: ['usage', norm.period ?? '', norm.from ?? '', norm.to ?? ''],
      queryFn: () => fetchUsage({ data: norm }),
      staleTime: norm.period && norm.period !== '7d' && norm.period !== '14d' && norm.period !== '30d' && norm.period !== 'custom' ? 30 * 60_000 : 60_000,
    })
  },
  /** Every 15 s, as the routers' ledger fills: the banner on every page, Settings → Spend and Usage share it. A change through `spendOp` invalidates ['spend']. */
  spend: () => queryOptions({ queryKey: ['spend'], queryFn: () => fetchSpend(), refetchInterval: 15_000, refetchIntervalInBackground: false, staleTime: 10_000 }),
  infrastructure: () => queryOptions({ queryKey: ['infra'], queryFn: () => fetchInfrastructure(), refetchInterval: 15_000 }),
  traffic: () => queryOptions({ queryKey: ['traffic'], queryFn: () => fetchTraffic(), refetchInterval: 5_000 }),
  settings: (project: string) => queryOptions({ queryKey: ['settings', project], queryFn: () => fetchSettings({ data: { project } }) }),
  /** Which regions functions can run in yet: the control function looks, so it's kept a minute. */
  regionStatus: () => queryOptions({ queryKey: ['region-status'], queryFn: () => fetchRegionStatus({ data: {} }), staleTime: 60_000 }),
  /** A change through `retentionOp` invalidates ['retention']. */
  retention: (project: string) => queryOptions({ queryKey: ['retention', project], queryFn: () => askRetention<ProjectRetention>({ op: 'get', project }) }),
  installRetention: () => queryOptions({ queryKey: ['retention', '*'], queryFn: () => askRetention<InstallRetention>({ op: 'get' }) }),
  protection: (project: string) => queryOptions({ queryKey: ['protection', project], queryFn: () => fetchProtection({ data: { project } }) }),
  projectNames: () => queryOptions({ queryKey: ['project-names'], queryFn: () => fetchProjectNames(), staleTime: 60_000 }),
  /** id → display name for the renamed projects (components/project-name.tsx). A rename sets it at once. */
  projectTitles: () => queryOptions({ queryKey: ['project-titles'], queryFn: () => fetchProjectTitles(), staleTime: 60_000 }),
  shell: () => queryOptions({ queryKey: ['shell'], queryFn: () => fetchShell(), staleTime: 5 * 60_000 }),
  /** A change through `domainsOp` invalidates ['domains'] and ['domain-plan']. */
  domains: (project?: string) => queryOptions({ queryKey: ['domains', project ?? '*'], queryFn: () => fetchDomains({ data: { project } }) }),
  /** The databases and linked provider accounts, and one database's page. A change invalidates ['databases']. */
  databases: () => queryOptions({ queryKey: ['databases'], queryFn: () => askDatabases<DbList>({ op: 'list' }).then((r) => ({ now: Date.now(), ...r })) }),
  database: (id: string) => queryOptions({ queryKey: ['databases', id], queryFn: () => askDatabases<DatabaseDetail>({ op: 'get', id }).then((r) => ({ ...r, now: Date.now() })) }),
  /** The install's Edge Config stores. A change through `edgeConfigOp` invalidates ['edge-config']. */
  edgeConfigs: () => queryOptions({ queryKey: ['edge-config'], queryFn: () => askEdgeConfig<{ stores: EdgeConfigStore[] }>({ op: 'list' }).then((r) => ({ now: Date.now(), stores: r.stores })) }),
  edgeConfig: (id: string) => queryOptions({ queryKey: ['edge-config', id], queryFn: () => askEdgeConfig<EdgeConfigDetail>({ op: 'get', id }).then((r) => ({ ...r, now: Date.now() })) }),
  edgeConfigVersions: (id: string) =>
    queryOptions({ queryKey: ['edge-config', id, 'versions'], queryFn: () => askEdgeConfig<{ versions: EdgeConfigVersion[] }>({ op: 'versions', id }).then((r) => ({ now: Date.now(), versions: r.versions })) }),
  /** The install's Files stores and one store's page. A change through `filesOp` invalidates ['files']. */
  filesStores: () => queryOptions({ queryKey: ['files'], queryFn: () => askFiles<{ ready: boolean; stores: FilesStore[] }>({ op: 'list' }).then((r) => ({ now: Date.now(), ...r })) }),
  filesStore: (id: string) => queryOptions({ queryKey: ['files', id], queryFn: () => askFiles<FilesDetail>({ op: 'get', id }).then((r) => ({ ...r, now: Date.now() })) }),
  domainPlan: (domain: string, project: string) =>
    queryOptions({ queryKey: ['domain-plan', project, domain], queryFn: () => fetchDomainPlan({ data: { domain, project } }), staleTime: 30_000 }),
  env: (project?: string) => queryOptions({ queryKey: ['env', project ?? '*'], queryFn: () => fetchEnv({ data: { project } }) }),
  teamSettings: () => queryOptions({ queryKey: ['team-settings'], queryFn: () => fetchTeamSettings() }),
  updates: () => queryOptions({ queryKey: ['updates'], queryFn: () => fetchUpdates() }),
  account: () => queryOptions({ queryKey: ['account'], queryFn: () => fetchAccount() }),
  demoNames: () => queryOptions({ queryKey: ['demo-names'], queryFn: () => fetchDemoNames() }),
  cliLogin: (code: string) => queryOptions({ queryKey: ['cli-login', code], queryFn: () => fetchCliLogin({ data: { code } }), staleTime: 0, retry: false }),
  /** Kept a minute, as the control function keeps GitHub's answer; `fresh` asks GitHub again. */
  gitRepos: (query: string, fresh = false) =>
    queryOptions({ queryKey: ['git-repos', query], queryFn: () => fetchGitRepos({ data: { query, fresh } }), staleTime: 60_000, retry: false }),
  gitFolders: (repo: string, branch: string) =>
    queryOptions({ queryKey: ['git-folders', repo, branch], queryFn: () => fetchGitFolders({ data: { repo, branch } }), staleTime: 60_000, retry: false }),
  /** A deployment's files never change. */
  sourceList: (id: string) => queryOptions({ queryKey: ['source', id], queryFn: () => fetchSourceList({ data: { id } }), staleTime: Infinity, retry: false }),
  /** A deployment's static files never change. */
  staticAssets: (project: string, id: string) =>
    queryOptions({ queryKey: ['static-assets', id], queryFn: () => fetchStaticAssets({ data: { project, id } }), staleTime: Infinity, retry: false }),
  sourceFile: (id: string, path: string) =>
    queryOptions({ queryKey: ['source-file', id, path], queryFn: () => fetchSourceFile({ data: { id, path } }), staleTime: Infinity, retry: false }),
  /** A project's own redirects or routing rules (lib/routing.ts). A change invalidates ['routing', project, set]. */
  routingTraffic: (project: string) =>
    queryOptions({ queryKey: ['routing-traffic', project], queryFn: () => fetchRoutingTraffic({ data: { project } }), refetchInterval: 60_000 }),
  routingVersions: (project: string, set: RoutingSet) =>
    queryOptions({
      queryKey: ['routing', project, set, 'versions'],
      queryFn: async () => ({ ...(await askRouting<Omit<RoutingVersions, 'now'>>(project, set, { op: 'versions' })), now: Date.now() }) as RoutingVersions,
    }),
  /** `version`: 'live', 'staging', an id, or none for the one changes start from (staging, else live). */
  redirects: (project: string, version?: string, query = '') =>
    infiniteQueryOptions({
      queryKey: ['routing', project, 'redirects', 'list', version ?? '', query],
      queryFn: ({ pageParam }) => askRouting<RedirectsPage>(project, 'redirects', { op: 'list', version, query: query || undefined, offset: pageParam, limit: REDIRECTS_PAGE }),
      initialPageParam: 0,
      getNextPageParam: (last) => {
        const next = (last.offset ?? 0) + last.redirects.length
        return next < last.total && last.redirects.length ? next : undefined
      },
    }),
  routingRules: (project: string, version?: string) =>
    queryOptions({ queryKey: ['routing', project, 'routes', 'list', version ?? ''], queryFn: () => askRouting<RulesList>(project, 'routes', { op: 'list', version }) }),
  /** A change through `schedulesOp` answers the list, which replaces ['schedules', project]. */
  schedules: (project: string) =>
    queryOptions({ queryKey: ['schedules', project], queryFn: () => fetchSchedules({ data: { project } }), refetchInterval: 30_000, refetchIntervalInBackground: false, retry: 1 }),
  scheduleLast: (project: string) =>
    queryOptions({ queryKey: ['schedule-runs', project, 'last'], queryFn: () => fetchScheduleLast({ data: { project } }), refetchInterval: 30_000, refetchIntervalInBackground: false }),
  scheduleDetail: (project: string, key: string) =>
    queryOptions({ queryKey: ['schedule-runs', project, 'detail', key], queryFn: () => fetchScheduleDetail({ data: { project, key } }), refetchInterval: 30_000, refetchIntervalInBackground: false }),
  scheduleRuns: (project: string, key: string, kind: RunKind = 'all', result: RunResult = 'all', sel: LogWindow | null = null) =>
    infiniteQueryOptions({
      queryKey: ['schedule-runs', project, 'list', key, kind, result, sel],
      queryFn: ({ pageParam }) => fetchScheduleRuns({ data: { project, key, kind, result, sel, before: pageParam } }),
      initialPageParam: undefined as number | undefined,
      getNextPageParam: (last) => (last.runs.length >= RUNS_PAGE ? last.runs[last.runs.length - 1].time : undefined),
    }),
  /** A project's firewall, through the control function. A change invalidates ['firewall', project]. */
  firewall: (project: string) =>
    queryOptions({ queryKey: ['firewall', project, 'config'], queryFn: async () => ({ ...(await askFirewall<FwView>(project, { op: 'get' })), now: Date.now() }), staleTime: 10_000, retry: 1 }),
  firewallLive: (project: string) =>
    queryOptions({ queryKey: ['firewall', project, 'config', 'live'], queryFn: () => askFirewall<FwView>(project, { op: 'get', version: 'live' }), staleTime: 10_000, retry: 1 }),
  firewallVersions: (project: string) =>
    queryOptions({ queryKey: ['firewall', project, 'versions'], queryFn: async () => ({ ...(await askFirewall<FwVersions>(project, { op: 'versions' })), now: Date.now() }), staleTime: 10_000, retry: 1 }),
  /** Attack mode and the system bypasses: they apply at once, so they're asked for again every minute. */
  firewallMitigations: (project: string) =>
    queryOptions({
      queryKey: ['firewall', project, 'mitigations'],
      queryFn: async () => ({ ...(await askFirewall<Mitigations>(project, { op: 'mitigations' })), now: Date.now() }),
      refetchInterval: 60_000,
      refetchIntervalInBackground: false,
      retry: 1,
    }),
  firewallOverview: (project: string, range: FwRange) =>
    queryOptions({
      queryKey: ['firewall-traffic', project, 'overview', range],
      queryFn: () => fetchFirewallOverview({ data: { project, range } }),
      refetchInterval: 30_000,
      refetchIntervalInBackground: false,
      retry: 1,
    }),
  firewallTop: (project: string, range: FwRange, dim: Dimension, actions?: TrafficAction[]) =>
    queryOptions({
      queryKey: ['firewall-traffic', project, 'top', range, dim, actions ?? []],
      queryFn: () => fetchFirewallTop({ data: { project, range, dim, actions } }),
      refetchInterval: 30_000,
      refetchIntervalInBackground: false,
      retry: 1,
    }),
  firewallInspect: (project: string, range: FwRange, dim: Dimension, value: string, by: Dimension) =>
    queryOptions({ queryKey: ['firewall-traffic', project, 'inspect', range, dim, value, by], queryFn: () => fetchFirewallInspect({ data: { project, range, dim, value, by } }), retry: 1 }),
  firewallEvents: (project: string, range: FwRange, actions?: TrafficAction[], rule?: string) =>
    infiniteQueryOptions({
      queryKey: ['firewall-traffic', project, 'events', range, actions ?? [], rule ?? ''],
      queryFn: ({ pageParam }) => fetchFirewallEvents({ data: { project, range, actions, rule, before: pageParam } }),
      initialPageParam: undefined as number | undefined,
      getNextPageParam: (last) => (last.events.length >= EVENTS_PAGE ? last.events[last.events.length - 1].time : undefined),
      retry: 1,
    }),
  /** A project's drains, each with its last day of deliveries. A change invalidates ['drains', project]. */
  drains: (project: string) => queryOptions({ queryKey: ['drains', project], queryFn: () => askDrains<DrainList>({ op: 'list', project }), refetchInterval: 15_000 }),
  /** A change through `deployHooksOp` invalidates ['deploy-hooks', project]. */
  deployHooks: (project: string) => queryOptions({ queryKey: ['deploy-hooks', project], queryFn: () => fetchDeployHooks({ data: { project } }) }),
  /** The bell's: asked again every minute while the page is visible. */
  notifications: () => queryOptions({ queryKey: ['notifications'], queryFn: () => fetchNotifications(), refetchInterval: 60_000, refetchIntervalInBackground: false, staleTime: 30_000 }),
  notifyPrefs: () => queryOptions({ queryKey: ['notify-prefs'], queryFn: () => fetchNotifyPrefs() }),
  emailConfig: () => queryOptions({ queryKey: ['email-config'], queryFn: () => fetchEmailConfig() }),
  sesStatus: (domain: string) => queryOptions({ queryKey: ['ses-status', domain], queryFn: () => fetchSesStatus({ data: { domain } }), staleTime: 30_000, retry: false }),
  webhooks: () => queryOptions({ queryKey: ['webhooks'], queryFn: () => fetchWebhooks() }),
  webhookDeliveries: (id: string) =>
    queryOptions({ queryKey: ['webhooks', id, 'deliveries'], queryFn: () => fetchWebhookDeliveries({ data: { id } }), refetchInterval: 30_000, refetchIntervalInBackground: false }),
  firewallShield: (range: FwRange) =>
    queryOptions({ queryKey: ['firewall-shield', range], queryFn: () => fetchFirewallShield({ data: { range } }), refetchInterval: 30_000, refetchIntervalInBackground: false, retry: 1 }),
}

/* ── deployment protection ───────────────────────────────────── */

type ProtectionPatch = import('../server/protection').Patch

/** The protection module, once the asker's role allows `min`, and who they are. */
async function protection(min: Role) {
  await source(min)
  if (SAMPLE) throw new Error('This is sample data: changes apply to a live install only.')
  return { p: await import('../server/protection.ts'), viewer: await asker() }
}

const HOST = /^[a-z0-9*][a-z0-9.-]{0,252}$/
const SCOPES = ['standard', 'all', 'off'] as const
const TRUSTED_SCOPES = ['standard', 'all', 'production'] as const

function list(value: unknown, max: number, what: string, each: (v: string) => boolean): string[] {
  if (!Array.isArray(value) || value.length > max) throw new Error(`${what}: at most ${max}`)
  const out = value.map((v) => (typeof v === 'string' ? v.trim() : '')).filter(Boolean)
  const bad = out.find((v) => !each(v))
  if (bad !== undefined) throw new Error(`${what}: ${bad} isn't one`)
  return out
}

function checkPatch(d: Record<string, unknown>): ProtectionPatch {
  const patch: ProtectionPatch = {}
  if (d.scope !== undefined) patch.scope = SCOPES.find((s) => s === d.scope) ?? (() => { throw new Error('scope: standard, all or off') })()
  if (d.members !== undefined) patch.members = d.members === true
  if (d.trusted_ips === null) patch.trusted_ips = null
  else if (d.trusted_ips !== undefined) {
    const t = d.trusted_ips as Record<string, unknown>
    const scope = TRUSTED_SCOPES.find((s) => s === t?.scope)
    if (!scope) throw new Error('trusted IPs: a scope of standard, all or production')
    const addresses = list(t.addresses, 50, 'Trusted IPs', (a) => /^[0-9a-fA-F:.]+(\/\d{1,3})?$/.test(a))
    if (!addresses.length) throw new Error('Trusted IPs: at least one address')
    patch.trusted_ips = { scope, addresses }
  }
  if (d.options_paths !== undefined) patch.options_paths = list(d.options_paths, 20, 'OPTIONS paths', (p) => p.startsWith('/') && p.length <= 1024)
  if (d.exceptions !== undefined) patch.exceptions = list(d.exceptions, 50, 'Exceptions', (h) => HOST.test(h.toLowerCase())).map((h) => h.toLowerCase())
  if (d.sign_out !== undefined) patch.sign_out = d.sign_out === true
  return patch
}

/** A project's deployment protection, with the password, secrets and share links this server keeps. */
export const fetchProtection = createServerFn({ method: 'GET' })
  .validator((d: { project: string }) => ({ project: checked(d.project, PROJECT, 'project') }))
  .handler(async ({ data }) => {
    if (SAMPLE) {
      await source('viewer')
      return { project: data.project, protection: { scope: 'standard' as const }, own: false, default: 'standard' as const, login: 'https://dash.example.com', ready: true, password: false, bypassRows: [], shares: [] }
    }
    const { p, viewer } = await protection('viewer')
    return p.page(data.project, viewer.login, viewer.role)
  })

/** Change some of a project's protection settings (a member's). */
export const changeProtection = createServerFn({ method: 'POST' })
  .validator((d: { project: string; patch: Record<string, unknown> }) => ({ project: checked(d.project, PROJECT, 'project'), patch: checkPatch(d.patch ?? {}) }))
  .handler(async ({ data }) => {
    const { p, viewer } = await protection('member')
    return p.update(data.project, data.patch, viewer.login, viewer.role)
  })

/** Set the project's password, or remove it (null): access by an earlier one ends. */
export const setProtectionPassword = createServerFn({ method: 'POST' })
  .validator((d: { project: string; password: string | null }) => ({
    project: checked(d.project, PROJECT, 'project'),
    password: d.password === null ? null : typeof d.password === 'string' ? d.password : '',
  }))
  .handler(async ({ data }) => {
    const { p, viewer } = await protection('member')
    await p.setPassword(data.project, data.password, viewer.login, viewer.role)
    return { ok: true }
  })

/** A new bypass secret for automation, shown this once. */
export const addBypassSecret = createServerFn({ method: 'POST' })
  .validator((d: { project: string; name: string; env: boolean }) => ({ project: checked(d.project, PROJECT, 'project'), name: String(d.name ?? '').slice(0, 100), env: d.env === true }))
  .handler(async ({ data }) => {
    const { p, viewer } = await protection('member')
    return { secret: (await p.addBypass(data.project, data.name, data.env, viewer.login, viewer.role)).secret }
  })

export const removeBypassSecret = createServerFn({ method: 'POST' })
  .validator((d: { project: string; hash: string }) => ({ project: checked(d.project, PROJECT, 'project'), hash: checked(d.hash, /^[0-9a-f]{64}$/, 'secret') }))
  .handler(async ({ data }) => {
    const { p, viewer } = await protection('member')
    await p.removeBypass(data.project, data.hash, viewer.login, viewer.role)
    return { ok: true }
  })

/** A link that opens one deployment's host for anyone holding it (a developer's too). */
export const createShareLink = createServerFn({ method: 'POST' })
  .validator((d: { host: string; deployment?: string }) => ({
    host: checked(String(d.host ?? '').toLowerCase(), HOST, 'host'),
    deployment: d.deployment === undefined ? undefined : checked(d.deployment, DEPLOYMENT_ID, 'deployment id'),
  }))
  .handler(async ({ data }) => {
    const { p, viewer } = await protection('developer')
    return p.share(data.host, data.deployment, viewer.login, viewer.role)
  })

export const fetchShareLink = createServerFn({ method: 'GET' })
  .validator((d: { project: string; id: string }) => ({ project: checked(d.project, PROJECT, 'project'), id: checked(d.id, /^[\w-]{6,64}$/, 'link') }))
  .handler(async ({ data }) => {
    const { p } = await protection('developer')
    return { url: await p.shareLink(data.project, data.id) }
  })

export const revokeShareLink = createServerFn({ method: 'POST' })
  .validator((d: { project: string; id: string }) => ({ project: checked(d.project, PROJECT, 'project'), id: checked(d.id, /^[\w-]{6,64}$/, 'link') }))
  .handler(async ({ data }) => {
    const { p, viewer } = await protection('developer')
    await p.revokeShare(data.project, data.id, viewer.login, viewer.role)
    return { ok: true }
  })
