/*
 * The dashboard's data shapes. They follow what forkrail already records:
 * `state/routes.json` (deployments, hosts, domains) and the ClickHouse tables
 * (requests, invocations, app_logs, outgoing, host_metrics). When the website
 * gets its own database, projects, deployments and domains move there; the
 * request-level shapes keep coming from ClickHouse.
 */

export type Region = 'us-east-1' | 'us-west-1'
/** `static`: a website with no function, its files served by the routers. */
/** The Lambda runtime a deployment runs on (`provided.al2023`: a Go or Rust program), or `static` for a site with no function. */
export type Runtime = 'python3.12' | 'python3.13' | 'python3.14' | 'nodejs22.x' | 'nodejs24.x' | 'provided.al2023' | 'static'
export type Target = 'production' | 'preview'
/** Where an environment variable applies. */
export type Environment = Target | 'development'
export type DeployStatus = 'queued' | 'building' | 'ready' | 'error' | 'canceled'
export type StartType = 'warm' | 'thaw' | 'cold'

export type Project = {
  /** Its id: its addresses, its pages' addresses and everything stored of it keep this. */
  name: string
  /** The name it's shown by since it was renamed; absent, it's shown by its id. */
  title?: string
  kind: 'api' | 'test'
  runtime: Runtime
  entry: string
  /** Custom domains that serve production (not redirects, branches' or wildcards), the registered domain first; every project also answers on `host`. */
  domains: string[]
  /** The address it always answers on: `<name>.<the install's domain>`. */
  host: string
  memoryMb: number
  maxDurationS: number
  concurrent: boolean
  /** Where production's functions run (AWS's names), its own region first: any region functions may run in (lib/regions.ts), not only the routers'. */
  regions: string[]
  /** The deployment serving production now. */
  production: string
  createdAt: number
  /** Where the code was copied from, for the overview. */
  origin: string
  /** The GitHub repository its pushes deploy from, once one is connected. */
  git?: GitLink
  /** "Auto-assign custom domains": off, production deployments wait for Promote. On unless set. */
  autoAssignDomains?: boolean
}

/** A project's connected GitHub repository: pushes to `branch` go to production, other branches to previews. */
export type GitLink = {
  /** `owner/name`. */
  repo: string
  repoId: number
  /** The production branch. */
  branch: string
  /** The project's folder in the repository, when that isn't its top. */
  root: string | null
  /** Builds of `root` get the rest of the repository too: a monorepo's lockfile and shared packages. */
  workspace: boolean
  private: boolean
  connectedAt: number
  /** Who connected it: their GitHub username. */
  connectedBy: string | null
}

/**
 * A deploy hook: a secret address that builds `branch`'s newest commit of the
 * project's repository when it's called. The secret is shown once, when it's
 * made, and kept nowhere (its hash stays on the server).
 */
export type DeployHook = { id: string; name: string; branch: string; createdAt: number; createdBy: string }

/** A project's deploy hooks, and whether it can have any: only once a repository is connected. */
export type DeployHooks = { connected: boolean; productionBranch: string | null; hooks: DeployHook[] }

/** A repository forkrail's GitHub App reaches. */
export type GitRepo = { id: number; fullName: string; private: boolean; defaultBranch: string; pushedAt: number | null; url: string }

/** A GitHub account the app is installed on. */
export type GitAccount = {
  login: string
  avatar: string | null
  organization: boolean
  /** It reaches every repository of the account; else the ones chosen on GitHub. */
  all: boolean
  /** Where on GitHub the account changes what the app reaches. */
  manageUrl: string
  suspended: boolean
}

/**
 * What a project can be connected to: the repositories the install's GitHub App
 * reaches, the most recently pushed first (`total` match the search; `repos`
 * are the first of them). `app` is null before `forkrail git setup`.
 */
export type GitRepos = {
  app: { name: string; url: string; installUrl: string } | null
  accounts: GitAccount[]
  repos: GitRepo[]
  total: number
}

/** A repository's folders at a branch's newest commit, and the apps in them (crates/cli/src/connect/folders.rs). */
export type GitFolders = {
  branch: string
  /** The folder with the app to deploy; empty for the repository's top. */
  root: string
  /** The folders with an app in them, each with its preset's slug and name. `folder` is empty for the top. */
  apps: { folder: string; framework: string; name: string }[]
  /** Every folder by its path, but hidden ones and installed dependencies. */
  folders: string[]
  /** Whether that's all of them: a huge repository's are cut. */
  complete: boolean
}

/**
 * What a project is built with. A website's is recorded when it deploys; an
 * API's is read from what it answers (FastAPI serves `/openapi.json`), or else
 * it's the runtime.
 */
export type Framework =
  | 'fastapi'
  | 'django'
  | 'flask'
  | 'express'
  | 'hono'
  | 'fastify'
  | 'koa'
  | 'nestjs'
  | 'nuxt'
  | 'solid-start'
  | 'tanstack-start'
  | 'nitro'
  | 'nextjs'
  | 'sveltekit'
  | 'astro'
  | 'react-router'
  | 'remix'
  | 'vite'
  | 'gatsby'
  | 'angular'
  | 'vue'
  | 'docusaurus'
  | 'eleventy'
  | 'hugo'
  | 'create-react-app'
  | 'vitepress'
  | 'hexo'
  | 'preact'
  | 'ember'
  | 'ionic'
  | 'stencil'
  | 'storybook'
  | 'sanity'
  | 'gridsome'
  | 'jekyll'
  | 'zola'
  | 'go'
  | 'rust'
  | 'python'
  | 'node'
  | 'static'

/** What lists, logos and menus need of every project, loaded once for the shell. */
export type ProjectRef = {
  name: string
  kind: Project['kind']
  domain: string
  /** The deployment serving production: a project's logo is kept per deployment. */
  production: string
  runtime: Runtime
  memoryMb: number
  maxDurationS: number
  /** It serves a website (it has static files), so its logo is its favicon; an API's is its framework's mark. */
  site: boolean
  framework: Framework
  /** This dashboard's own project: its tile is forkrail's logo, white on black, not its favicon read back. */
  own: boolean
  /** Web Analytics is switched on (lib/web-analytics.ts). */
  analytics: boolean
}

export type DeploySource = {
  kind: 'cli' | 'same-source'
  /** The command as typed, e.g. `forkrail deploy --prod`. */
  command: string
  /** First 12 hex of the package's sha256. */
  packageSha: string
  machine: string
}

export type Deployment = {
  id: string
  project: string
  target: Target
  status: DeployStatus
  /** Serving the project's production domains right now. */
  current: boolean
  createdAt: number
  readyAt: number | null
  /** Who deployed it: the name the deployment recorded, or a member's handle. */
  creator: string
  /** The commit it was built from, once the project's Git repository is connected. */
  git?: { repo: string; branch: string; sha: string; message: string }
  source: DeploySource
  runtime: Runtime
  entry: string
  memoryMb: number
  maxDurationS: number
  concurrent: boolean
  /** Lambda version per region. */
  versions: Partial<Record<Region, string>>
  packageBytes: number
  /** The preview this was promoted from, if any. */
  promotedFrom: string | null
  /** Deployed as a preview, then promoted: it has served production. */
  promoted?: boolean
  /** A production deployment that hasn't gone live: published without its domains, waiting for Promote. */
  staged?: boolean
  /**
   * The deployment this one redeploys: built again from its kept source in the
   * builder (`remote`), or, for one with no source kept, its build published again.
   */
  redeployOf?: string
  /** What built it (`Vite`, `TanStack Start`) or what the API is written with (`FastAPI`). */
  framework?: string
  /** Its static files, when it serves any. */
  staticFiles?: { files: number; bytes: number }
  /** Its vercel.json (or its framework preset) has routing rules. */
  routing?: boolean
  /** Asked for in a terminal, from the dashboard, by a push to the project's repository, or by one of its deploy hooks. */
  via?: 'cli' | 'dashboard' | 'git' | 'hook'
  /** The deploy hook that asked for it (`via: 'hook'`). */
  deployHook?: { id: string; name: string }
  /** It has a build log (deployments made since forkrail kept them). */
  hasBuildLog?: boolean
  /** Built in the install's builder, not where it was deployed from: it can be canceled while it builds. */
  remote?: boolean
  /** Its source is kept, so a redeploy builds it again instead of publishing its build again. */
  rebuilds?: boolean
  /**
   * Its functions: files in `api/` (`api/hello.py`), when every file there is a function of its own;
   * or a framework's, by path (`/![-]/catchall`), on records from before `outline`. They share its one function.
   */
  functions?: string[]
  /** What it runs, as its build found it: a framework's functions, prerendered pages, middleware and image sizes. */
  outline?: DeploymentOutline
  /** It has Image Optimization (`images` in its settings or its framework's). */
  images?: boolean
  /**
   * A Next.js deployment: the Next that built it, and which server answers its
   * requests (lib/next.ts `NextServer`); `server` is absent on a record that
   * doesn't say.
   */
  next?: { version: string; server?: 'standalone' | 'handlers' }
  /** Built with skew protection on: its app was told to name its deployment in requests. */
  skewProtection?: boolean
  error: string | null
  url: string
}

/**
 * What a deployment runs, as its build found it (the record's `outline`,
 * crates/cli/src/state.rs). Each of a framework's functions with the paths
 * linked to it; all of them run in the deployment's one function.
 */
export type DeploymentOutline = {
  functions: {
    path: string
    /** Other names linked to it (a route's own), sorted. */
    routes: string[]
    /** As its `.vc-config.json` says: `nodejs24.x`, `edge` (run on Node). */
    runtime: string
    /** What it asks for; null takes the deployment's. */
    memoryMb: number | null
    maxDurationS: number | null
    streams: boolean
  }[]
  /** Prerendered pages (ISR), by their function's path. */
  prerenders: {
    path: string
    /** Seconds a page stays fresh; null until it's revalidated on demand. */
    expirationS: number | null
    group: number | null
    /** A page from the build is served until one is made. */
    fallback: boolean
    /** The query parameters that make pages apart: null all, empty none. */
    allowQuery: string[] | null
  }[]
  middleware: {
    /** As the router names it: `/_middleware`, `/middleware`. */
    function: string
    /** The project's file it was built from; null for a framework's. */
    entry: string | null
    /** The paths it runs on, as written; null every path. */
    matcher: string[] | null
    edge: boolean
  }[]
  images: { sizes: number[]; formats: string[] } | null
}

/**
 * A project's function settings for its next deployments: null is forkrail's default (640 MB, 300 s, concurrent compute). A deployment's
 * vercel.json wins over them.
 */
export type FunctionSettings = {
  memoryMb: number | null
  maxDurationS: number | null
  concurrent: boolean | null
  /**
   * With concurrent compute on, the most requests one running function takes at once (2-50);
   * null for the router's default (10). Unlike the others it applies within seconds, to every
   * deployment running concurrent compute, without a redeploy. Absent from a server older than it.
   */
  maxInflight?: number | null
  /** Its framework preset (a slug, lib/presets.ts); null finds it from the project's files. vercel.json's `framework` wins over it. */
  framework: string | null
  /** Its Build and Output Settings (lib/build-settings.ts): each null for the framework's own. Absent from a server older than them. */
  build?: import('../build-settings').BuildSettings
  /** What production runs now, and the framework it was built with. */
  production: { id: string; memoryMb: number; maxDurationS: number; concurrent: boolean; framework?: string } | null
  /** What production's vercel.json sets, which a redeploy of it keeps whatever the project says. */
  pinned: {
    memoryMb: number | null
    maxDurationS: number | null
    concurrent: boolean | null
    /** The most any one of its functions asks for in vercel.json, when some ask and others don't: the deployment gets at least this. */
    floor?: { memoryMb: number | null; maxDurationS: number | null } | null
  }
  /** Skew protection, as the routers apply it. */
  skew: SkewSettings
  /** Environments the routers keep ready for production (lib/next.ts `KeepWarm`). */
  keepWarm: import('../next').KeepWarm
  /** Where its functions run. Absent from a server older than function regions. */
  regions?: RegionSettings
  /**
   * The most memory the AWS account lets a function have where this project runs, when that's
   * less than forkrail asks for (a new account starts at 512 MB): deployments get at most this
   * until AWS raises it. Null or absent when there's no such limit.
   */
  memoryLimitMb?: number | null
}

/**
 * Where a project's functions run (crates/cli/src/regions.rs): its setting,
 * else where production runs now, else (a new project) the home region alone,
 * as Vercel's default is iad1; production's vercel.json `regions` wins over
 * the setting. Regions are AWS's names.
 */
export type RegionSettings = {
  /** The project's own choice; empty is the default. */
  chosen: string[]
  /** What production's vercel.json sets, which wins over `chosen`. */
  pinned: string[] | null
  /** Where production runs now (its own region first). */
  production: string[] | null
  /** The install's home region: the default. */
  home: string
  /** The regions with a router. */
  routers: string[]
}

/** A region functions may run in, as the control function sees it: whether functions can run there yet. */
export type RegionStatus = {
  region: string
  router: boolean
  home: boolean
  /** What functions there need first (its code bucket, the env var key); empty when ready. */
  missing: string[]
  /** Whether saving a region that isn't ready sets it up (a control function from 0.1.1 on); an older one refuses it. */
  setsUp: boolean
}

/**
 * A project's skew protection (crates/cli/src/skew.rs `View`, from the routing
 * table): requests that name a deployment of the project (`?dpl=`,
 * `x-deployment-id`, the `__vdpl` cookie) are served by it while it's younger
 * than the maximum age, so a page loaded before a deployment keeps working.
 */
export type SkewSettings = {
  enabled: boolean
  /** The project has a setting of its own. */
  set: boolean
  /** In force, in seconds, and whether that's the default (12 hours). */
  maxAgeS: number
  maxAgeDefault: boolean
  /** No deployment created at or before this one is pinned to. */
  threshold: { deployment: string; created: number } | null
  /** Sites allowed to send skew-protected requests from elsewhere. */
  allowedDomains: string[]
  /**
   * A project without a setting that hasn't had a deployment yet: its first
   * deployment of a framework that supports it turns it on
   * (crates/cli/src/skew.rs `ON_FOR_NEW_PROJECTS`).
   */
  onForNew: boolean
}

/**
 * A deployment's source: the project's own files, as its folder had them.
 * `kept` when the deploy kept them; `package` for an older API, whose package
 * holds its files as they are; `none` for an older framework build.
 */
export type SourceListing = {
  id: string
  project: string
  origin: 'kept' | 'package' | 'none'
  files: { path: string; size: number }[]
  git: { repo: string; branch: string; sha: string; message: string; full_sha?: string } | null
}

/**
 * A deployment's static files, from its manifest (`static/manifests/<id>.json`):
 * each URL path with its size and type. The first 2,000 by path are listed;
 * `files` and `bytes` count them all.
 */
export type StaticAssets = {
  files: number
  bytes: number
  list: { path: string; size: number; type: string }[]
}

/** One of a deployment's schedules, as its record keeps it (crates/common/src/schedules.rs `Schedule`). */
export type DeploymentSchedule = {
  key: string
  name?: string
  path: string
  method: string
  expression: string
  timezone?: string
}

export type SourceFile = {
  path: string
  size: number
  /** The text, up to 1 MB; null when binary or withheld. */
  text: string | null
  truncated: boolean
  binary: boolean
  /** Not shown: the name says it may hold secrets. */
  withheld: boolean
}

export type BuildStep = {
  name: string
  status: 'done' | 'running' | 'waiting' | 'failed' | 'skipped'
  ms: number | null
}

export type BuildLine = { t: number; text: string; level: 'info' | 'warn' | 'error' | 'muted' | 'step' }

/** One line of a deployment's build log as it's kept (crates/cli/src/report.rs): `t` in Unix ms. */
export type BuildLogLine = { seq: number; t: number; stream: 'forkrail' | 'stdout' | 'stderr' | 'step'; text: string }

/** A page of a build log: the lines after the ones asked from, and whether that's all there will be. */
export type BuildLogPage = { lines: BuildLogLine[]; more: boolean; complete: boolean; kept: boolean; status: DeployStatus | null }

export type ProjectSummary = {
  project: Project
  /** What serves production, else its newest deployment; null for a project nothing was deployed to yet. */
  deployment: Deployment | null
  requests24h: number
  errors24h: number
  p95Ms: number
  /** Requests per hour, oldest first, 24 points. */
  spark: number[]
  /** Something is building for this project right now. */
  building: Deployment | null
}

export type OutgoingCall = {
  /** ms after the request started */
  at: number
  method: string
  host: string
  path: string
  status: number
  ms: number
  bytes: number
}

export type AppLine = { at: number; stream: 'stdout' | 'stderr'; line: string }

export type LogRow = {
  id: string
  time: number
  project: string
  deployment: string
  environment: Target
  method: string
  host: string
  path: string
  query: string
  route: string
  status: number
  outcome: string
  /** The routing rule that decided it (`redirects[3]`), when one did. */
  rule?: string
  totalMs: number
  workerMs: number
  queueMs: number
  ttfbMs: number
  bytesOut: number
  region: Region
  routerRegion: Region
  start: StartType
  attempts: number
  /** Measured only when the request had its worker to itself. */
  cpuMs: number | null
  memMb: number | null
  /** False for rows from before the router recorded how the worker started. */
  startKnown?: boolean
  /** https, or tester (port 8080 on a router). */
  entry?: string
  country: string
  city: string
  asOrg: string
  agent: string
  /** A request's first 256 lines (long ones cut short) and calls; its panel loads the rest (`RequestLog`). */
  appLines: AppLine[]
  outgoing: OutgoingCall[]
  /** Lines and calls the router didn't keep: the deployment was over its log limit. */
  linesDropped?: number
  callsDropped?: number
  /** A schedule's run (`entry` is `schedule`): its key, the run's id (`manual-…` for Run now), and how late the router had it. */
  schedule?: string
  scheduleRun?: string
  scheduleDelayMs?: number | null
  /**
   * What the response cache did: HIT, STALE, MISS, PRERENDER, REVALIDATED,
   * BYPASS, or `background` for a page the router made again itself. Absent
   * where the cache had no say, and on a store without the column.
   */
  cache?: string
  /** What the deployment's Routing Middleware said (next, rewrite, redirect, answer, failed, timeout…), and how long it took. */
  middleware?: string
  middlewareMs?: number | null
  /** What skew protection made of a request that named a deployment: pinned, current, document, expired… */
  skew?: string
}

/** Lines or calls of a request the live tail already shows, now that more of them have arrived. */
export type LogUpdate = { id: string; appLines?: AppLine[]; outgoing?: OutgoingCall[] }

/** One request's whole log, for its panel, and what was dropped after its own log line was written. */
export type RequestLog = { id: string; appLines: AppLine[]; outgoing: OutgoingCall[]; lateLinesDropped: number; lateCallsDropped: number }

export type SeriesPoint = { t: number; ok: number; client: number; server: number; p50: number; p75: number; p95: number; cold: number; cpuMs: number; memMb: number }

export type RouteStat = { route: string; requests: number; errors: number; p95Ms: number; cpuMs: number; bytesOut: number }
export type Share = { key: string; label: string; value: number }

export type Observability = {
  range: Range
  bucketMs: number
  series: SeriesPoint[]
  routes: RouteStat[]
  countries: Share[]
  starts: Share[]
  outgoing: (Share & { p95Ms: number; errors: number })[]
  regions: Share[]
  /** `coldPct`: of the requests a function answered, those that waited for a new environment (as `StartStats` counts them). */
  totals: { requests: number; errors: number; p50Ms: number; p75Ms: number; p95Ms: number; coldPct: number; cpuMs: number; bytesOut: number }
}

export type Range = '1h' | '24h' | '7d'

/** What a usage item is measured in. Fixed items are measured in days; a `mixed` one adds up different things, so only its cost says anything. */
export type UsageUnit = 'gb-hours' | 'invocations' | 'gb' | 'days' | 'requests' | 'images' | 'operations' | 'mixed'

/** One project's part of a usage item, month to date. */
export type ProjectUsage = { project: string; quantity: number; usd: number }

/**
 * What an item is made of, when it's opened: a fixed item's machines, disks
 * and addresses; a transfer item's destinations. The parts add up to the item.
 */
export type UsagePart = {
  label: string
  detail?: string
  /** The price in words: "$0.005 an hour". */
  rate?: string
  /** How much was used, in the item's unit; a fixed part has none. */
  quantity?: number
  /** How much was used in the part's own words, where its unit isn't the item's: "12,300 requests". */
  used?: string
  /** A fixed part's cost for the whole month. */
  monthly?: number
  /** Month to date. */
  usd: number
}

/**
 * One line of the bill, named for what it does, not for what runs it: function
 * duration, data transfer, request routing. Usage items grow with traffic and
 * split by project; fixed items cost the same every day and are shared.
 */
export type UsageItem = {
  key: string
  label: string
  group: 'functions' | 'transfer' | 'content' | 'storage' | 'database' | 'platform'
  fixed: boolean
  unit: UsageUnit
  /** The price in words: "$0.048 per GB-hour". */
  rate: string
  /** One plain line on what it is. */
  about: string
  /** Month to date. */
  quantity: number
  usd: number
  /** Per day of `Usage.days`; zero for days that haven't come. */
  daily: number[]
  dailyQuantity: number[]
  /** Biggest first; empty for fixed items. */
  projects: ProjectUsage[]
  /**
   * What the item would have come to with concurrent compute off, a worker for every
   * request, the way functions are usually billed. Only function duration and
   * invocations have it, and only when there is something to compare.
   */
  alone?: { quantity: number; usd: number }
  parts?: UsagePart[]
  /** A fixed item's price for the whole month, when what's running is known. */
  monthly?: number
}

/** Environment scope for usage filtering. */
export type UsageEnv = 'all' | 'production' | 'preview'

/** Query parameters for fetching a billing period / date range from the server. */
export type UsagePeriodQuery = {
  /** Calendar month (`YYYY-MM`), rolling window (`7d`, `14d`, `30d`), or `custom` with `from`/`to`. Omitted = current billing month. */
  period?: string
  /** Custom range start (`YYYY-MM-DD`, UTC, inclusive). */
  from?: string
  /** Custom range end (`YYYY-MM-DD`, UTC, inclusive). */
  to?: string
}

/** Query parameters for filtering the Usage page. */
export type UsageQuery = UsagePeriodQuery & {
  /** Environment filter (`all` when omitted). */
  env?: UsageEnv
  /** Selected project ids (empty/omitted = all projects). */
  projects?: string[]
}

/**
 * Compact per-(project, env, item) daily metered usage carried on a period's
 * `Usage` response so selecting projects or Production/Preview filters
 * instantaneously on the client with zero extra server or ClickHouse calls.
 * `env: 'all'` marks items split by project but not environment (e.g. live S3 storage).
 */
export type UsageSlice = {
  project: string
  env: 'production' | 'preview' | 'all'
  item: string
  dailyQuantity: number[]
  daily: number[]
}

/** Per-(project, env) "without concurrent compute" totals for savings tooltips when filtered. */
export type UsageAloneSlice = {
  project: string
  env: 'production' | 'preview'
  durationGbHours: number
  invocations: number
}

/** One project's metered usage across all items in the selected period and environment. */
export type UsageProjectBreakdown = {
  project: string
  usd: number
  functionsUsd: number
  transferUsd: number
  otherUsd: number
  productionUsd: number
  previewUsd: number
  /** Daily metered cost aligned to `Usage.days`. */
  daily: number[]
  /** Non-zero items for this project, costliest first. */
  items: { key: string; label: string; group: UsageItem['group']; unit: UsageUnit; quantity: number; usd: number }[]
}

export type Usage = {
  /** The period start and end (ms, UTC). */
  from: number
  to: number
  daysInMonth: number
  /** When costs start counting: the period's start, or the first day with traffic in the first month. */
  since: number
  /** The start of every day of the period (UTC); for the current month, days to come are included. */
  days: number[]
  /** At list price: the free allowances are taken off apart (`free`). */
  items: UsageItem[]
  /** The free allowances these projects got this month, each taken off the items it covers. */
  free?: FreeAllowance[]
  /** Whether the rest of the account's use could be read: when it couldn't, it's taken as none. */
  freeKnown?: boolean
  /** The tax the account's bill adds, as a share of what it charges (0.149), when it could be read. */
  taxRate?: number
  /** What the account's own bill has for the month so far, before tax: everything in the account, not only forkrail. */
  accountUsd?: number
  /** Whether the selected period is the current billing month (shows pace & team budget). */
  isCurrentMonth?: boolean
  /** Whether the selected period has already ended (no partial "today" bar). */
  complete?: boolean
  /** Active environment filter. */
  env?: UsageEnv
  /** Active project filter (empty when all projects are included). */
  selectedProjects?: string[]
  /** Every project with metered cost in this period & environment (before project filtering), for the project picker. */
  allProjects?: { project: string; usd: number }[]
  /** Metered usage total across all projects & environments in this period, for share context when scoped. */
  allUsageUsd?: number
  /** The fixed cost and the platform's own use, shared by every project: excluded when scoped to specific projects or an environment. */
  sharedFixedUsd?: number
  /** Per-project metered breakdown for the selected scope, costliest first. */
  projects?: UsageProjectBreakdown[]
  /** Compact per-(project, env, item) daily slices for instant client-side filtering. */
  slices?: UsageSlice[]
  /** Per-(project, env) "without concurrent compute" totals for instant client-side savings calculation. */
  aloneSlices?: UsageAloneSlice[]
}

/** What a free allowance is counted in. */
export type AllowanceUnit = 'gb-hours' | 'invocations' | 'requests' | 'gb' | 'hours' | 'alarms' | 'metrics' | 'checks' | 'gb-months'

/**
 * Some use is free every month. It's the account's: the bill takes it off the
 * month's first use, whoever's it is, so these projects get their share of
 * each day's use until it runs out, and whatever else runs in the account
 * gets the rest.
 */
export type FreeAllowance = {
  key: string
  label: string
  /** How much is free, in words: "400,000 GB-seconds a month". */
  about: string
  unit: AllowanceUnit
  /** Free a month, in `unit`. */
  limit: number
  /** These projects' use so far, free or not. */
  used: number
  /** How much of that was free. */
  free: number
  /** What the rest of the account had of it so far; null when that couldn't be read. */
  others: number | null
  /** What's still unused this month. */
  left: number
  /** Taken off so far, in dollars, and by day of `Usage.days`. */
  usd: number
  daily: number[]
  /** What it takes off the bill's items so far, by their key. */
  byItem: Record<string, number>
  /** What it should take off this month at the pace so far. */
  monthUsd: number
}

export type HostSeries = { t: number; cpu: number; mem: number; rps: number; netMbps: number }

export type Router = {
  region: Region
  instance: string
  type: string
  ip: string
  color: 'blue' | 'green'
  version: string
  uptimeS: number
  cpuPct: number
  memPct: number
  load: [number, number, number]
  rps: number
  tunnels: number
  workers: number
  certs: number
  dial: number
  healthy: boolean
  diskPct?: number
  netInMbps?: number
  netOutMbps?: number
  series: HostSeries[]
  services: { name: string; cpuPct: number; memMb: number }[]
}

export type Infrastructure = {
  routers: Router[]
  accelerator: { name: string; ips: string[]; ports: string; healthCheck: string; status: 'deployed' | 'in-progress' }
  /** `ok` is false when the store didn't answer: the figures are then empty, not zero. */
  analytics: { ok: boolean; version: string; diskUsedGb: number; diskGb: number; storedGb: number; totalRows: number; lagS: number | null }
  /**
   * One entry per region: the limit on functions running at once is a region's, and so is the count deployed.
   * `codeBytes` is the account's function code stored there and `codeLimitBytes` what it may store (absent when not read).
   * `memoryLimitMb` is the most memory one function may have there, when the account allows less than forkrail asks for (a new account).
   */
  lambda: { region: Region; concurrencyNow: number; concurrencyPeak24h: number; limit: number; functions: number; codeBytes?: number; codeLimitBytes?: number; memoryLimitMb?: number }[]
  certificates: { name: string; domains: number; expiresAt: number; issuer: string }[]
  /** The install's machines (routers, the analytics box), with the sizes each could move to and their price. */
  machines?: Machine[]
  /** Regions a router could be added in, with a router machine's (t4g.small) hour there; null where it isn't priced. */
  regionOptions?: { region: string; hourly: number | null }[]
}

/** A machine the install runs, as the Capacity tab shows it. `hourly` is null where the price table has no figure. */
export type Machine = {
  id: string
  region: string
  /** Its `Name` tag: forkrail-router, forkrail-analytics. */
  name: string
  type: string
  diskGb: number | null
  hourly: number | null
  /** A gp3 disk's GB for a month in its region. */
  diskGbMonth: number | null
  /** The sizes of its family it could be, smallest first, its own among them. */
  sizes: MachineSize[]
}

export type MachineSize = { type: string; vcpu: number; memGb: number; hourly: number | null }

/**
 * The Infrastructure page's Live traffic tab: public requests over the last
 * `windowS` seconds to `through`: where they came from, which router took
 * them and what answered them.
 */
export type Traffic = {
  windowS: number
  through: number
  totals: { requests: number; perSecond: number; countries: number; p50Ms: number; p95Ms: number; errors: number; bytesOut: number }
  /** By the visitor's country (`''` when not known), at the average place its visitors were. */
  countries: { code: string; lat: number | null; lon: number | null; requests: number; p50Ms: number; errors: number; byRouter: Record<string, number> }[]
  /** By the router's region. `perSecond` is over the last minute, the rest over the window. */
  routers: { region: string; requests: number; perSecond: number; p50Ms: number; errors: number; bytesOut: number; answered: TrafficAnswers }[]
  /** Functions by the region they ran in: requests they answered, invocations (workers) that ended, how many of those were new environments. */
  functions: { region: string; requests: number; invocations: number; coldStarts: number; projects: number }[]
  /** The busiest projects in the window. */
  projects: { name: string; requests: number; p50Ms: number; errors: number }[]
  /** Requests every 10 seconds by router region, oldest first, the last whole one last. */
  series: { t: number; byRouter: Record<string, number> }[]
}

/** What answered a router's requests. */
export type TrafficAnswers = { functions: number; files: number; cache: number; redirects: number; blocked: number; other: number }

export type Activity = {
  id: string
  time: number
  project: string
  kind: 'deploy' | 'promote' | 'error' | 'domain' | 'env'
  text: string
  deployment?: string
  status?: DeployStatus
}

/** A variable: for its targets, or with `branch`, for that Git branch's previews only, over Preview's own value of the same name. */
export type EnvVar = { key: string; targets: Environment[]; branch?: string; updatedAt: number; secret: boolean; preview: string }
export type SharedEnvVar = EnvVar & { projects: string[] }

export type Team = {
  slug: string
  name: string
  /** Where the team's apps run: the team's own AWS account, or forkrail's (later). */
  hosting: { kind: 'own-aws' | 'forkrail-cloud'; profile: string; regions: Region[] }
  createdAt: number
}

export type Member = {
  /** Their GitHub username, which is also what's recorded when they do something. */
  handle: string
  name: string
  role: 'Owner' | 'Member' | 'Developer' | 'Viewer'
  joinedAt: number
  github: string
  /** Their row's id; absent for an owner of the install who hasn't signed in yet. */
  id?: number
  avatar?: string | null
  lastSeenAt?: number | null
  /** Added, and hasn't signed in yet. */
  pending?: boolean
  /** One of the install's owners (`forkrail owners`): always an owner, changed only from the CLI. */
  install?: boolean
}

/**
 * A DNS record a domain needs at its provider. `name` is relative to the
 * registered domain (`@` for itself), as most providers ask for it. `serve`
 * points the domain here; `certificate` lets its certificate be issued before
 * that (optional), or at all for a wildcard (required).
 */
export type DomainRecord = { type: 'A' | 'CNAME'; fqdn: string; name: string; value: string; purpose: 'serve' | 'certificate'; required: boolean }

/** What a domain does: serve production, follow a git branch's newest ready preview, or redirect to another of the project's domains. */
export type DomainMode = { kind: 'production' } | { kind: 'branch'; branch: string } | { kind: 'redirect'; to: string; status: number }

/** Valid configuration: the domain's live DNS points here. Anything else is invalid, a certificate or not. `checking`: its DNS hasn't been looked up yet (just added). */
export type DomainConfig = 'valid' | 'invalid' | 'checking'

/**
 * Its certificate, shown apart from the configuration: `issued` (in use),
 * `pending` (on its way), `renewal-failed` (the one in use serves until it
 * expires), `none` (no way to get one as DNS stands).
 */
export type DomainCertificate = 'issued' | 'pending' | 'renewal-failed' | 'none'

export type Domain = {
  name: string
  project: string
  /** `forkrail`: the built-in `<project>.<base>`, under the install's wildcard certificate. */
  kind: 'custom' | 'forkrail'
  mode: DomainMode
  /** `*.example.com`: covers one label below it. */
  wildcard: boolean
  config: DomainConfig
  certificate: DomainCertificate
  /** The deployment it serves now: none for a redirect, a branch with no ready preview, or a project with no production. */
  serves: string | null
  records: DomainRecord[]
  /**
   * Where its DNS points, asked of its own nameservers every few seconds while
   * it isn't set up (the issuing router's last look when they don't answer).
   * `delegated`: the `_acme-challenge` record is in place; `cloudflare`: a
   * Cloudflare zone the install edits holds it; `proxied`: it answers from
   * Cloudflare's proxy. `problem`: what to fix, in a few words. `zone`: the DNS
   * zone holding it, and `host` who serves that zone, when the pages can link
   * straight to its records there.
   */
  dns: { pointsHere: boolean; cname: string | null; addresses: string[]; delegated: boolean; cloudflare: boolean; proxied: boolean; problem: string | null; zone: string | null; host: 'cloudflare' | null }
  /** The certificate in use. */
  cert: { issuer: string; expiresAt: number; issuedAt: number | null } | null
  /**
   * The issuing router's last look at it: how it proves the domain (`http`,
   * `delegated`, `cloudflare`; null while no way works), when it looked and
   * looks next, and why the last try failed. Null before a router that writes
   * it has looked.
   */
  /** The router's last word: `every` (seconds) is how often it looks; the file is rewritten only on a change, a check someone asked for, or every 10 minutes. */
  check: { method: 'cloudflare' | 'delegated' | 'http' | null; at: number; next: number | null; every: number | null; error: string | null } | null
  /** When someone last asked for it to be looked at again (Check again). */
  checkRequestedAt: number | null
  /** When it was added and by whom; null for domains added before that was recorded. */
  addedAt: number | null
  addedBy: string | null
}

/** What adding a domain to a project would take, before it's added. */
export type DomainPlan = {
  /** The name as it would be added: lowercase, without a port or the final dot. */
  domain: string
  /** Why it can't be added; null if it can. */
  problem: string | null
  wildcard: boolean
  /** The registered domain holding it (`example.co.uk`), by the public suffix list. */
  registered: string
  /** The name usually added beside it (`www.example.com` for `example.com`, and back), and whether it's a domain already. */
  pair: { name: string; exists: boolean } | null
  records: DomainRecord[]
  /** The project it belongs to already, if any. */
  taken: string | null
  /** The project's repository: its domains may follow a branch. */
  git: { repo: string; branch: string } | null
  /** Where the project's domains may redirect: its own that serve (not wildcards), and `<project>.<base>`. */
  targets: string[]
  base: string
}

/**
 * What a deployment shows at its address, looked at once and kept
 * (server/page-preview.ts): a screenshot for a page, the answer for anything else.
 */
export type PagePreview = {
  deployment: string
  /** What was opened: production at the project's own address, others at their own host. */
  url: string
  /** Where it ended after redirects. */
  finalUrl: string
  status: number
  ms: number
  bytes: number
  contentType: string
  /** When it was looked at. */
  at: number
  /** The answer, for one that isn't a page (pretty-printed JSON, or as it came), at most 64 KB. */
  body: string | null
  truncated?: boolean
  /** A screenshot is kept: /api/preview/<project>/<deployment>. */
  image: boolean
  title?: string
  note?: string
  /** The router answered instead of the deployment (its sign-in, firewall, a limit): the code it gave. Looked at again ten minutes on. */
  gate?: string
  /** Why there's no screenshot or answer; looked at again ten minutes on. */
  error?: string
}

/**
 * `type`: what kind of request it was (`RequestType`); `method`, `host` (its domain) and `deploy`
 * (the deployment that answered) as recorded.
 */
export type LogFacet =
  | 'status' | 'environment' | 'start' | 'project' | 'route' | 'type' | 'method' | 'host' | 'deploy' | 'region' | 'country' | 'served' | 'output' | 'schedule' | 'cache' | 'middleware' | 'skew'
/**
 * `deployment`: one deployment's requests only (its Logs tab). `view`:
 * `requests` keeps only those that ran the app's code (`RAN_CODE`), less its pages'
 * server function calls (`SERVER_FN_PREFIX`); absent, every request the routers answered.
 */
export type LogFilters = Partial<Record<LogFacet, string[]>> & { q?: string; deployment?: string; view?: 'requests' }

/**
 * The Logs page's views: the requests that ran the app's code (its function, its
 * Routing Middleware, or a page the response cache kept from it), every request
 * the routers answered, and every line the app printed.
 */
export type LogView = 'requests' | 'all' | 'runtime'

/** What answered a request (the `served` facet) when it counts as the app's own: shown under Requests. */
export const RAN_CODE = ['function', 'middleware', 'cache'] as const

/**
 * Where a TanStack Start page calls its own server functions (`/_serverFn/<id>`). They run
 * the app's code but are the page's plumbing, so, as on Vercel, they're under All traffic only.
 */
export const SERVER_FN_PREFIX = '/_serverFn/'

/**
 * What kind of request ran the app's code (the logs' `type` facet), worked out from what the router
 * records: a schedule's run; a page's server function (`/_serverFn/`, or a form or server action
 * posted to a page); a Next.js Server Components fetch (`?_rsc=`); an API call (under `/api`, or any
 * route of a project whose framework draws no pages); else a page. '' for what didn't run code.
 */
export type RequestType = 'page' | 'api' | 'server_fn' | 'rsc' | 'cron'

/** A printed line's level, from its words (`app_logs.level`: error, exception, traceback… or warn). */
export type LineLevel = 'info' | 'warning' | 'error'

/** One line an app printed, for the Runtime logs view, with the request it was printed for where known. */
export type LogLine = {
  /** Its time in microseconds and a hash of its worker and words: unique, and the same on every read. */
  id: string
  /** Milliseconds. */
  time: number
  /** Microseconds, for paging: lines a millisecond apart keep their order. */
  us: number
  project: string
  deployment: string
  level: LineLevel
  stream: 'stdout' | 'stderr'
  line: string
  /** The request it was printed for; empty for what no request owns (startup, background work). */
  request: string
  /** That request, where the store has it in the window. */
  source?: { method: string; path: string; status: number; time: number; totalMs: number }
}

export type LineFacet = 'level' | 'project'
export type LineFilters = Partial<Record<LineFacet, string[]>> & { q?: string; deployment?: string }

export type LineStats = {
  buckets: { t: number; info: number; warning: number; error: number }[]
  total: number
  errors: number
  /** Per facet, counts under every other filter. */
  facets: Record<LineFacet, { value: string; count: number }[]>
}

/**
 * One of the production deployment's schedules, from `crons` (no name: its
 * path is its label) or `schedules` (named) in the project's config, as the
 * control function lists it (crates/cli/src/schedules.rs, `Item`).
 */
export type ScheduleItem = {
  /** What logs and changes name it by: the name, or `c-<16 hex>` for a cron. */
  key: string
  kind: 'cron' | 'schedule'
  label: string
  name?: string
  path: string
  method: 'GET' | 'POST'
  /** Five fields: minute, hour, day of month, month, day of week. */
  expression: string
  /** The expression in words ("Every day at 05:00"), or the expression itself. */
  description: string
  /** IANA; `UTC` unless the entry names one. */
  timezone: string
  /** Minutes it may start late on purpose (named schedules only). */
  jitter?: number
  /** It runs on its own: neither it nor the project is turned off. */
  active: boolean
  /** Its own switch, whatever "Disable all" says: off when it was turned off by itself. */
  on: boolean
  /** Its next runs, up to three (RFC 3339, UTC); none when it isn't active. */
  next: string[]
}

/** A project's schedules: its production deployment's, and whether they're all turned off ("Disable all"). */
export type ScheduleList = { project: string; production?: string; disabled: boolean; schedules: ScheduleItem[] }

/** One run of a schedule: the request it made, or the line of one that didn't start (status 0). */
export type ScheduleRun = {
  /** The request's id, to open it in the logs. */
  id: string
  key: string
  /** The run's id; `manual-…` for Run now. */
  run: string
  manual: boolean
  /** When its request finished (the logs' time), and how long it took. */
  time: number
  totalMs: number
  status: number
  /** `schedule_expired` (too late to start) and `schedule_gone` (production no longer has it) didn't start. */
  outcome: string
  /** From its scheduled time to the router having it; null for Run now. */
  delayMs: number | null
  method: string
  path: string
  deployment: string
}

/** A schedule's runs over a window: how many, how many failed (no answer, or 400 and up), how long they took. */
export type ScheduleStats = { runs: number; failed: number; manual: number; avgMs: number | null; p95Ms: number | null; avgDelayMs: number | null }

/** What a deployment's record adds beyond the list: none of it is secret. */
export type DeploymentExtras = {
  sourceSha: string
  /** A runtime-only redeploy: the same files as this earlier deployment. */
  sameSourceAs: string | null
  envKeys: string[]
  hosts: string[]
  /** The vercel.json it was built from. */
  config: unknown
}
