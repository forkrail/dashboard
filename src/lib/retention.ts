/*
 * How long deployments are kept, as the pages and the server read it before
 * anything goes to the control function, which checks it again
 * (crates/cli/src/retention.rs). Nothing here reaches AWS: the pages use it too.
 */

/** A period: days, or kept whatever their age. */
export type Period = number | 'unlimited'
export type RetentionState = 'canceled' | 'errored' | 'preview' | 'production'
export const RETENTION_STATES: readonly RetentionState[] = ['canceled', 'errored', 'preview', 'production']

/** Periods by state, unset where they follow what's under them (the install's default, then 30 days). */
export type Policy = Partial<Record<RetentionState, Period>>
/** A change: a period replaces, null goes back to what's under it, absent stays. */
export type PolicyChange = Partial<Record<RetentionState, Period | null>>
export type Periods = Record<RetentionState, Period>

export type RetentionClass = 'production' | 'preview' | 'errored' | 'canceled' | 'building'
export type Exception =
  | 'production'
  | 'building'
  | 'newest'
  | 'newest_production'
  | 'newest_preview'
  | 'rollback_target'
  | 'branch_domain'
  | 'custom_domain'
  | 'active_branch'
  | 'newest_failed'
  | 'workflow_runs'

/** What the policy does with one deployment. */
export type Decision = {
  id: string
  target: 'production' | 'preview'
  class: RetentionClass
  status: string
  created: string
  /** When its period ends; none when unlimited or building. */
  expires?: string
  expired: boolean
  kept_by?: Exception[]
  /** Deleted by the next run: past its period, and nothing keeps it. */
  delete: boolean
}

/** A deleted deployment, restorable until `until`. */
export type Trashed = {
  id: string
  target: 'production' | 'preview'
  created: string
  status?: string
  version?: string
  deleted_at: string
  until: string
  by?: string
  reason: string
  hosts?: string[]
}

export type ProjectRetention = {
  project: string
  own: Policy
  install: Policy
  periods: Periods
  deployments: Decision[]
  deleted: Trashed[]
  proposed: boolean
}

export type InstallRetention = {
  default: Policy
  periods: Periods
  changed_by?: string
  changed_at?: string
  /** With a plan: per project, what the change would delete. */
  projects?: { project: string; own: boolean; delete: string[]; kept: number }[]
  proposed: boolean
}

export type Swept = { project: string; deleted: string[]; purged: string[]; dry_run: boolean; error?: string }
export type Restored = { id: string; project: string; hosts: string[] }

/** What may be asked (crates/cli/src/retention.rs, `RetentionOp`). */
export type RetentionOp =
  | { op: 'get'; project?: string }
  | { op: 'plan'; project?: string; change: PolicyChange; reset?: boolean }
  | { op: 'set'; project?: string; change: PolicyChange; reset?: boolean }
  | { op: 'sweep'; project?: string; dry_run?: boolean }
  | { op: 'restore'; id: string }

/** Ops that only look: anyone's. A dry run of a sweep too. */
export const RETENTION_LOOKS: readonly string[] = ['get', 'plan']
export const looksOnly = (op: RetentionOp) => RETENTION_LOOKS.includes(op.op) || (op.op === 'sweep' && !!op.dry_run)
/** Ops on the whole install: an owner's. */
export const installWide = (op: RetentionOp) => (op.op === 'set' || op.op === 'sweep') && !op.project

/** Vercel's default for every state. */
export const DEFAULT_DAYS = 30
export const MAX_DAYS = 3_650
/** The longest a deleted deployment stays restorable. */
export const RECOVERY_DAYS = 30

/** The choices the pages offer, as Vercel's dropdowns do. */
export const PERIOD_CHOICES: readonly Period[] = [1, 7, 30, 60, 90, 180, 365, 730, 1095, 'unlimited']

/** "30 days", "1 year", "Unlimited". */
export function periodWords(p: Period): string {
  if (p === 'unlimited') return 'Unlimited'
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
  if (p % 365 === 0) return plural(p / 365, 'year')
  if (p % 30 === 0 && p >= 60) return plural(p / 30, 'month')
  if (p % 7 === 0 && p < 30) return plural(p / 7, 'week')
  return plural(p, 'day')
}

export const STATE_LABEL: Record<RetentionState, string> = { canceled: 'Canceled', errored: 'Errored', preview: 'Preview', production: 'Production' }

export const EXCEPTION_WORDS: Record<Exception, string> = {
  production: 'Production now',
  building: 'Still building',
  newest: 'Among the 10 newest',
  newest_production: 'Among the 20 newest ready production deployments',
  newest_preview: 'Among the 20 newest ready previews',
  rollback_target: 'One of the last 5 production deployments (a rollback target)',
  branch_domain: "A branch's domain points at it",
  custom_domain: 'A preview with a custom domain',
  active_branch: 'The latest preview of a branch that still exists',
  newest_failed: 'Among the 10 newest that failed or were canceled',
  workflow_runs: 'Workflow runs are waiting on it',
}

const PROJECT = /^[a-z0-9-]{1,40}$/
const DEPLOYMENT = /^[0-9a-f]{8}$/
const OPS = ['get', 'plan', 'set', 'sweep', 'restore'] as const

function period(v: unknown, what: string): Period | null {
  if (v === null) return null
  if (v === 'unlimited') return v
  if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_DAYS) return v
  throw new Error(`${what}: from 1 to ${MAX_DAYS} days, unlimited, or null for the default`)
}

function changeOf(v: unknown): PolicyChange {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const change: PolicyChange = {}
  for (const s of RETENTION_STATES) if (s in o) change[s] = period(o[s], s)
  return change
}

/** One op, checked: refuses anything the control function wouldn't take. */
export function checkRetentionOp(d: unknown): RetentionOp {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
  const op = OPS.find((x) => x === o.op)
  if (!op) throw new Error(`op: one of ${OPS.join(', ')}`)
  if (op === 'restore') {
    if (typeof o.id !== 'string' || !DEPLOYMENT.test(o.id)) throw new Error('Not a valid deployment id')
    return { op, id: o.id }
  }
  const project = o.project === undefined || o.project === null ? undefined : typeof o.project === 'string' && PROJECT.test(o.project) ? o.project : null
  if (project === null) throw new Error('Not a valid project name')
  const scope = project ? { project } : {}
  switch (op) {
    case 'get':
      return { op, ...scope }
    case 'sweep':
      return { op, ...scope, dry_run: o.dry_run === true }
    default:
      return { op, ...scope, change: changeOf(o.change), reset: o.reset === true }
  }
}

/** When a date passes, as "in 3 days" or "today". */
export function inDays(iso: string | undefined, now: number): string {
  if (!iso) return ''
  const days = Math.ceil((Date.parse(iso) - now) / 86_400_000)
  if (days <= 0) return 'now'
  if (days === 1) return 'tomorrow'
  if (days < 60) return `in ${days} days`
  if (days < 730) return `in ${Math.round(days / 30)} months`
  return `in ${Math.round(days / 365)} years`
}
