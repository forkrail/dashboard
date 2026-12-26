/*
 * Updates, as the install's upgrader leaves them in its bucket
 * (crates/cli/src/install/upgrade.rs): state/release.json (what runs, and what
 * ran before), state/upgrade.json (the latest upgrade or going back, as it
 * goes), state/upgrade-refused.json (the last request it refused before
 * changing anything) and state/latest.json (the newest release published, as
 * the install last looked). Read only here; every change goes through the control function.
 */

import type { UpdateRun, UpdatesView } from '../lib/updates.ts'
import { newerThan } from '../lib/updates.ts'
import { cached, getJson } from './aws.ts'

type Installed = { version?: string; at_ms?: number; previous?: { version?: string } | null }
type StoredRun = {
  id?: string
  op?: string
  from?: string
  to?: string
  state?: string
  by?: string
  place?: string
  started_ms?: number
  beat_ms?: number
  finished_ms?: number
  steps?: { id?: string; title?: string; state?: string; secs?: number }[]
  lines?: string[]
  problem?: { step?: string; action?: string; cause?: string; fix?: string; said?: string }
}
type Refused = { op?: string; to?: string; by?: string; at_ms?: number; why?: string }
type Latest = { version?: string; notes?: string[]; monthly_usd?: number; checked_ms?: number }

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

/**
 * The four objects, read together; a second of polling pages share one read. Never an older one:
 * the first visit after a quiet hour would show the release from before an upgrade.
 */
const stored = cached(1_500, async () => {
  const [installed, run, refused, latest] = await Promise.all([
    getJson<Installed>('state/release.json'),
    getJson<StoredRun>('state/upgrade.json'),
    getJson<Refused>('state/upgrade-refused.json'),
    getJson<Latest>('state/latest.json'),
  ])
  return { installed, run, refused, latest }
}, 1_500)

/** A refusal shows until a run starts after it. */
function refusedOf(r: Refused | null, run: StoredRun | null): UpdatesView['refused'] {
  const at = num(r?.at_ms)
  if (!r || !at || at <= num(run?.started_ms)) return undefined
  const op = r.op === 'back' || r.op === 'continue' ? r.op : 'start'
  return { op, to: str(r.to), by: str(r.by), at, why: str(r.why).slice(0, 600) }
}

/** Only what the page shows: a run also holds where its release came from and each step's outputs, none of it the page's. */
function runOf(r: StoredRun | null, owner: boolean): UpdateRun | undefined {
  if (!r?.id) return undefined
  const state = r.state === 'done' || r.state === 'failed' ? r.state : 'running'
  return {
    id: str(r.id),
    op: r.op === 'back' ? 'back' : 'upgrade',
    from: str(r.from),
    to: str(r.to),
    state,
    by: str(r.by),
    place: r.place === 'account' ? 'account' : 'terminal',
    startedAt: num(r.started_ms),
    beatAt: num(r.beat_ms),
    ...(r.finished_ms ? { finishedAt: num(r.finished_ms) } : {}),
    steps: (r.steps ?? []).map((s) => ({
      id: str(s.id),
      title: str(s.title),
      state: s.state === 'running' || s.state === 'done' || s.state === 'skipped' || s.state === 'failed' ? s.state : 'waiting',
      ...(typeof s.secs === 'number' ? { secs: s.secs } : {}),
    })),
    // What it said, and why it stopped, are for those who can act on them.
    ...(owner ? { lines: (r.lines ?? []).filter((l) => typeof l === 'string').slice(-60) } : {}),
    ...(owner && r.problem ? { problem: { step: str(r.problem.step), action: str(r.problem.action), cause: str(r.problem.cause), fix: str(r.problem.fix), said: str(r.problem.said) } } : {}),
  }
}

export async function updates(now: number, owner: boolean, fresh = false): Promise<UpdatesView> {
  if (fresh) stored.clear()
  const { installed, run, refused, latest } = await stored()
  const refusal = owner ? refusedOf(refused, run) : undefined
  const version = installed?.version || null
  const newest = latest?.version
    ? { version: latest.version, notes: (latest.notes ?? []).filter((n) => typeof n === 'string'), monthlyUsd: num(latest.monthly_usd), checkedAt: num(latest.checked_ms) }
    : undefined
  return {
    now,
    version,
    ...(installed?.at_ms ? { installedAt: installed.at_ms } : {}),
    ...(installed?.previous?.version ? { previous: installed.previous.version } : {}),
    ...(newest ? { latest: newest } : {}),
    newer: !!(newest && version && newerThan(newest.version, version)),
    ...(run?.id ? { run: runOf(run, owner) } : {}),
    ...(refusal ? { refused: refusal } : {}),
    upgrader: !!installed,
    owner,
  }
}

/** After an op, the next read goes to S3. */
export function forget() {
  stored.clear()
}
