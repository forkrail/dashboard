/*
 * How many wrong codes and tokens one place may try at the open addresses (paths.ts). Guessing one
 * is hopeless (256 random bits); this keeps a stream of guesses from being a database read each.
 * Counted by each running copy of the dashboard on its own, in memory: a count kept in the table
 * would cost more than what it saves. Only wrong ones count, so an app at work never meets it.
 */

import { networkOf } from '../../lib/addresses.ts'

const WINDOW_MS = 60_000
/**
 * Wrong ones from one network in a minute, before the rest of that minute is refused unread. High,
 * because a chat app's people all come from its own few addresses: one of them trying shouldn't stop the rest.
 */
export const WRONG_A_MINUTE = 600
const wrong = new Map<string, { until: number; n: number }>()

/** Seconds until `ip`'s network may try again; 0 when it may now. */
export function waitFor(ip: string | null): number {
  const at = ip ? wrong.get(networkOf(ip)) : undefined
  const now = Date.now()
  return at && at.until > now && at.n >= WRONG_A_MINUTE ? Math.ceil((at.until - now) / 1000) : 0
}

/** One wrong code or token came from `ip`. */
export function wasWrong(ip: string | null) {
  if (!ip) return
  const from = networkOf(ip)
  const now = Date.now()
  const at = wrong.get(from)
  if (at && at.until > now) at.n++
  else {
    if (wrong.size > 10_000) wrong.clear()
    wrong.set(from, { until: now + WINDOW_MS, n: 1 })
  }
}
