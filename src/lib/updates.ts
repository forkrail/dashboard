/*
 * Updates (Settings > Updates): which release of forkrail the install runs,
 * the newest one published, and an upgrade or a going back as it goes. The
 * upgrader in the install's own account does the work
 * (crates/cli/src/install/upgrade.rs, `in_account`), started by the control
 * function at an owner's asking; `forkrail upgrade` in a terminal does the same
 * and shows here too. Nothing here reaches AWS: the pages use it too.
 */

/** A step of a run, as the upgrader writes it. */
export type UpdateStep = { id: string; title: string; state: 'waiting' | 'running' | 'done' | 'skipped' | 'failed'; secs?: number }

/** What stopped a run, in the upgrader's words. */
export type UpdateProblem = { step: string; action: string; cause: string; fix: string; said: string }

/** An upgrade or a going back, latest first: what the page shows of state/upgrade.json. */
export type UpdateRun = {
  id: string
  op: 'upgrade' | 'back'
  from: string
  to: string
  state: 'running' | 'done' | 'failed'
  by: string
  /** In a terminal, or in the install's account (the dashboard's button). */
  place: 'terminal' | 'account'
  startedAt: number
  /** The upgrader's last sign of life; a running one quiet for minutes has stopped. */
  beatAt: number
  finishedAt?: number
  steps: UpdateStep[]
  /** What it said as it went: an owner's to read. */
  lines?: string[]
  problem?: UpdateProblem
}

/** The page: what runs, what's out, what's under way, and what this person may do. */
export type UpdatesView = {
  now: number
  /** The release the install runs; null for an install from before releases were recorded. */
  version: string | null
  installedAt?: number
  /** The release it ran before the last upgrade, while it can go back to it. */
  previous?: string
  /** The newest release published, as the install last looked (daily, or Check now). */
  latest?: { version: string; notes: string[]; monthlyUsd: number; checkedAt: number }
  /** Whether `latest` is newer than what runs. */
  newer: boolean
  run?: UpdateRun
  /** What the upgrader last refused before changing anything (not signed, not newer, one running),
   * when it's newer than the run: an owner's to read. */
  refused?: { op: 'start' | 'back' | 'continue'; to: string; by: string; at: number; why: string }
  /** Whether the install has an upgrader: one from before upgrades needs `forkrail upgrade` once. */
  upgrader: boolean
  /** Upgrading, going back and checking are an owner's. */
  owner: boolean
}

/** What may be asked of the upgrader through the control function; every op an owner's. */
export type UpgradeOp = { op: 'start'; to: string } | { op: 'back' } | { op: 'continue'; run: string } | { op: 'check' }

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}(-[0-9A-Za-z.-]{1,32})?$/
const RUN = /^[0-9A-Za-z]{1,32}$/

export function isVersion(v: unknown): v is string {
  return typeof v === 'string' && VERSION.test(v)
}

/** Check an op from a page before it goes anywhere; the control function and the upgrader check again. */
export function checkUpgradeOp(d: unknown): UpgradeOp {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
  switch (o.op) {
    case 'start':
      if (!isVersion(o.to)) throw new Error('to: the version to upgrade to')
      return { op: 'start', to: o.to }
    case 'back':
      return { op: 'back' }
    case 'continue':
      if (typeof o.run !== 'string' || !RUN.test(o.run)) throw new Error("run: the upgrade's id")
      return { op: 'continue', run: o.run }
    case 'check':
      return { op: 'check' }
    default:
      throw new Error('op: one of start, back, continue, check')
  }
}

function parts(v: string): [number, number, number, string | null] {
  const [core, pre] = v.split(/-(.*)/s)
  const [a, b, c] = core.split('.').map(Number)
  return [a, b, c, pre ?? null]
}

/** Whether `a` is a later release than `b`, as the upgrader orders them: a pre-release before its release. */
export function newerThan(a: string, b: string): boolean {
  if (!isVersion(a) || !isVersion(b)) return false
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] as number) > (y[i] as number)
  if (x[3] === y[3]) return false
  if (x[3] === null) return true
  if (y[3] === null) return false
  return preOrder(x[3], y[3]) > 0
}

/** Two pre-releases' order, as semver (and the upgrader) has it: numbers as numbers, before words. */
function preOrder(a: string, b: string): number {
  const [x, y] = [a.split('.'), b.split('.')]
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] === undefined) return -1
    if (y[i] === undefined) return 1
    const [m, n] = [/^\d+$/.test(x[i]) ? Number(x[i]) : null, /^\d+$/.test(y[i]) ? Number(y[i]) : null]
    if (m !== null && n !== null) {
      if (m !== n) return m < n ? -1 : 1
    } else if (m !== null) return -1
    else if (n !== null) return 1
    else if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1
  }
  return 0
}

/** A run quiet this long has stopped (the upgrader's STALE_MS): another may take it over. */
export const STALE_MS = 3 * 60_000

/** Whether a run is going now: running, and heard from lately. */
export function underWay(run: UpdateRun | undefined, now: number): boolean {
  return !!run && run.state === 'running' && now - run.beatAt <= STALE_MS
}

/** Whether a run stopped before its end: failed, or quiet too long. Try again takes it from there. */
export function stopped(run: UpdateRun | undefined, now: number): boolean {
  return !!run && (run.state === 'failed' || (run.state === 'running' && now - run.beatAt > STALE_MS))
}

/**
 * What the top bar says of updates (components/update-button.tsx): a newer
 * release to move to, one being moved to now, or nothing. Only to an owner,
 * who can act on it. A release the install went back from isn't offered
 * again there: its owner left it on purpose, and Settings > Updates still has it.
 */
export function topbarUpdate(v: UpdatesView | undefined): { kind: 'out'; version: string } | { kind: 'going'; op: UpdateRun['op']; to: string } | null {
  if (!v?.owner) return null
  if (v.run && underWay(v.run, v.now)) return { kind: 'going', op: v.run.op, to: v.run.to }
  if (!v.newer || !v.latest) return null
  if (v.run?.op === 'back' && v.run.state === 'done' && v.run.from === v.latest.version) return null
  return { kind: 'out', version: v.latest.version }
}
