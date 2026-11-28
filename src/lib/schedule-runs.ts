/**
 * Runs asked for from these pages (Run now) whose request hasn't reached the
 * logs yet: a run's line lands there 10 to 20 s after it starts. Meanwhile the
 * pages say it's running and ask for the runs every few seconds, until it's
 * there or a while has passed.
 */
import { useSyncExternalStore } from 'react'

export type PendingRun = { project: string; key: string; run: string; at: number }

/** How long a run is waited for: past this, its row stops saying it's running (it may still land). */
export const PENDING_MS = 90_000
/** How often the pages ask while a run is on its way. */
export const PENDING_POLL_MS = 3_000

let pending: PendingRun[] = []
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function notePending(run: PendingRun) {
  pending = [...pending.filter((p) => p.run !== run.run), run]
  emit()
}

/** The runs the logs have now: no longer waited for. */
export function settle(runs: Iterable<string>) {
  const seen = new Set(runs)
  const left = pending.filter((p) => !seen.has(p.run) && Date.now() - p.at < PENDING_MS)
  if (left.length === pending.length) return
  pending = left
  emit()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

const none: PendingRun[] = []

/** The runs of `project` still on their way (of one schedule, with `key`). Expired ones drop out when the page next draws. */
export function usePending(project: string, key?: string): PendingRun[] {
  const all = useSyncExternalStore(subscribe, () => pending, () => none)
  return all.filter((p) => p.project === project && (key === undefined || p.key === key) && Date.now() - p.at < PENDING_MS)
}
