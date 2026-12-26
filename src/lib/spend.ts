/*
 * Spend protection (C15), as the pages and the server read it before anything
 * goes to the control function, which checks it again (crates/cli/src/spend.rs).
 * The routers count every project's spend as it happens and pause a project
 * the moment a budget is reached (crates/router/src/budgets.rs); this is what
 * the team sees and sets. Nothing here reaches AWS: the pages use it too.
 */

/** A pause the routing table records: when, why, and the function's reserved concurrency before it. */
export type SpendPause = { at: string; reason: string; reserved?: number }

/** One project's settings, as the control function's `View` gives them. */
export type SpendProject = {
  project: string
  budget_dollars?: number
  paused?: SpendPause
  exempt?: boolean
  /** What its builds cost this month: in the budgets, not in the ledger's tables. */
  builds_dollars?: number
}

/** The install's budget and every project with settings (crates/cli/src/spend.rs `View`). */
export type SpendView = { install_dollars: number | null; install_auto: boolean; projects: SpendProject[] }

/** What may be asked (crates/cli/src/spend.rs `SpendOp`); `paused` and `month_end` are the routers' only. */
export type SpendOp =
  | { op: 'get' }
  | { op: 'set_install'; dollars: number }
  | { op: 'set_project'; project: string; dollars: number | null }
  | { op: 'exempt'; project: string; exempt: boolean }
  | { op: 'pause'; projects: string[] }
  | { op: 'resume'; projects?: string[]; keep?: string[] }

/** The op that only looks: anyone's. Every other is an owner's (the control function checks too). */
export const SPEND_LOOKS: readonly string[] = ['get']

/** The largest budget the control function takes: past it, it's a typo. */
export const MAX_DOLLARS = 10_000_000
/** A new install's budget while nobody has set one; it grows month by month (`docs/deploying.md`). */
export const DEFAULT_DOLLARS = 20
/** A project spending more than this share of its monthly budget in an hour is said to its owners. */
export const FAST_SHARE = 0.1

const PROJECT = /^[a-z0-9-]{1,40}$/

function dollars(v: unknown, what: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > MAX_DOLLARS) throw new Error(`${what}: from $0 to $${MAX_DOLLARS.toLocaleString('en-US')}`)
  return Math.round(v * 100) / 100
}

function project(v: unknown): string {
  if (typeof v !== 'string' || !PROJECT.test(v)) throw new Error('Not a valid project name')
  return v
}

function projects(v: unknown, what: string, required: boolean): string[] {
  const list = Array.isArray(v) ? [...new Set(v)] : []
  if (required && !list.length) throw new Error(`${what}: at least one project`)
  if (list.length > 500) throw new Error(`${what}: at most 500 projects`)
  return list.map(project).sort()
}

/** One op, checked: refuses anything the control function wouldn't take, and the routers' own ops. */
export function checkSpendOp(d: unknown): SpendOp {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
  switch (o.op) {
    case 'get':
      return { op: 'get' }
    case 'set_install':
      return { op: 'set_install', dollars: dollars(o.dollars, 'The budget') }
    case 'set_project':
      return { op: 'set_project', project: project(o.project), dollars: o.dollars == null ? null : dollars(o.dollars, 'The budget') }
    case 'exempt':
      if (typeof o.exempt !== 'boolean') throw new Error('exempt: true or false')
      return { op: 'exempt', project: project(o.project), exempt: o.exempt }
    case 'pause':
      return { op: 'pause', projects: projects(o.projects, 'Pause', true) }
    case 'resume': {
      const keep = projects(o.keep, 'Keep paused', false)
      if (o.projects != null) return { op: 'resume', projects: projects(o.projects, 'Resume', true) }
      return keep.length ? { op: 'resume', keep } : { op: 'resume' }
    }
    default:
      throw new Error('op: one of get, set_install, set_project, exempt, pause, resume')
  }
}

/** The month's metered spend, in dollars, from the routers' ledger (ClickHouse `usage_1h`). */
export type SpendMonth = {
  /** `2026-11`, UTC. */
  month: string
  /** The month's first instant and its end (ms), for the pace. */
  from: number
  to: number
  /** Every project's month to date; `''` is the install's own (certificates, the routing table). */
  projects: Record<string, number>
  /** The last hour's, by project. */
  hour: Record<string, number>
  /** The install's month by what was used (meter → dollars). */
  meters: Record<string, number>
  /** False when the ledger couldn't be read: the figures are then unknown, not zero. */
  read: boolean
  error?: string
}

/** What Settings → Spend, the banner and Usage show: the settings, the month, and every project. */
export type SpendState = {
  now: number
  view: SpendView
  spent: SpendMonth
  /** Every project of the install, settings or not (sorted). */
  names: string[]
}

export type PauseWhy = 'manual' | 'project_budget' | 'install_budget' | 'guard' | string

/** One project as the routers decide it now: paused (and why, recorded or not), and how near its budgets. */
export type ProjectSpendState = {
  project: string
  spent: number
  hour: number
  budget: number | null
  exempt: boolean
  /** Paused by the table's record, else by a budget the routers see reached; null serving. */
  paused: { why: PauseWhy; at: string | null; recorded: boolean } | null
  /** Over a budget now: a resume alone doesn't hold, the routers pause it again within a second. */
  over: 'project_budget' | 'install_budget' | null
  /** Spending faster than `FAST_SHARE` of its monthly budget an hour. */
  fast: boolean
}

/** The month from the ledger with each project's builds added, as the routers count them toward the budgets. */
export function withBuilds(spent: SpendMonth, view: SpendView): SpendMonth {
  const builds = view.projects.filter((p) => (p.builds_dollars ?? 0) > 0)
  if (!builds.length) return spent
  const projects = { ...spent.projects }
  let total = 0
  for (const p of builds) {
    projects[p.project] = (projects[p.project] ?? 0) + p.builds_dollars!
    total += p.builds_dollars!
  }
  return { ...spent, projects, meters: { ...spent.meters, builds: (spent.meters.builds ?? 0) + total } }
}

/** The install's month to date: every project's and the install's own. */
export const installSpent = (s: SpendMonth) => Object.values(s.projects).reduce((a, b) => a + b, 0)

/** Whether the install's budget is reached (the routers pause every project not exempt). */
export function installOver(s: SpendState) {
  return s.view.install_dollars != null && s.spent.read && installSpent(s.spent) >= s.view.install_dollars
}

/** Each project as the routers decide it (crates/router/src/budgets.rs `decide`): the recorded pause first, then its budget, then the install's. */
export function projectStates(s: SpendState): ProjectSpendState[] {
  const own = new Map(s.view.projects.map((p) => [p.project, p]))
  const all = new Set([...s.names, ...s.view.projects.map((p) => p.project), ...Object.keys(s.spent.projects).filter(Boolean)])
  const over = installOver(s)
  return [...all].sort().map((project) => {
    const p = own.get(project)
    const spent = s.spent.projects[project] ?? 0
    const budget = p?.budget_dollars ?? null
    const exempt = !!p?.exempt
    const ownOver = budget != null && s.spent.read && spent >= budget
    const overWhy = ownOver ? 'project_budget' : over && !exempt ? 'install_budget' : null
    const paused = p?.paused ? { why: p.paused.reason, at: p.paused.at, recorded: true } : overWhy ? { why: overWhy, at: null, recorded: false } : null
    const monthly = budget ?? s.view.install_dollars
    const hour = s.spent.hour[project] ?? 0
    return { project, spent, hour, budget, exempt, paused, over: overWhy, fast: monthly != null && monthly > 0 && hour > monthly * FAST_SHARE }
  })
}

/** Why a project is paused, in words. */
export function pauseWords(why: PauseWhy): string {
  switch (why) {
    case 'manual':
      return 'Paused by hand'
    case 'project_budget':
      return 'Its own budget is reached'
    case 'install_budget':
      return 'The team budget is reached'
    case 'guard':
      return "AWS's own figures reached a budget"
    default:
      return `Paused (${why})`
  }
}

/** What the month's metered spend is made of, in the order Usage lists it. */
export const METER_LABELS: Record<string, string> = {
  fn_mb_ms: 'Function duration',
  builds: 'Builds',
  fn_x86_mb_ms: 'Function duration (x86)',
  fn_requests: 'Function invocations',
  egress_bytes: 'Data transfer out',
  ingress_bytes: 'Data transfer in',
  tunnel_bytes: 'Origin transfer',
  inter_region_bytes: 'Between regions',
  fn_egress_bytes: "Functions' own uploads",
  s3_get: 'Storage reads',
  s3_put: 'Storage writes',
  kms_decrypts: 'Key use',
  // Queues and workflows (crates/common/src/prices.rs). Queue operations and workflow events are counted, at no cost of their own.
  queue_requests: 'Queue messages',
  queue_operations: 'Queue operations',
  table_writes: 'Database writes',
  table_reads: 'Database reads',
  scheduler_runs: 'Messages due later',
  workflow_events: 'Workflow events',
  workflow_bytes: 'Workflow data written',
  workflow_storage_mb_h: 'Workflow data kept',
}
export const meterLabel = (m: string) => METER_LABELS[m] ?? m

/** The month at its pace so far: what it comes to if the rest of it goes as it has. */
export function monthPaceOf(spent: number, s: SpendMonth, now: number) {
  const gone = Math.max(3_600_000, Math.min(now, s.to) - s.from)
  return (spent * (s.to - s.from)) / gone
}

/** A budget's share as a whole percent, at least 1 once anything is spent. */
export function share(spent: number, budget: number | null) {
  if (budget == null) return null
  if (budget <= 0) return spent > 0 ? 100 : 0
  const p = (spent / budget) * 100
  return p > 0 && p < 1 ? 1 : Math.floor(p)
}

/** The default's next step, as the control function takes it at a month's end (`step_up`). */
export function nextStep(dollars: number) {
  return dollars < 100 ? dollars + 10 : Math.ceil(dollars * 1.25)
}
