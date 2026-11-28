/*
 * What keep-warm costs, and how its setting is said.
 *
 * A keep-alive wakes an environment that is already up: it's billed as one
 * invocation and a few milliseconds of function time, and no request reaches
 * the app. About every two hours an environment is replaced whatever is done,
 * and the keep-alive that finds it gone pays for the new one's start. The
 * figures are measured (2026-11-17, forkrail's docs/data/n4): 3 to 5 ms a
 * keep-alive, one replacement in 2.4 hours, a start of about 1.3 s for a
 * framework's server.
 */

import { KEEP_WARM, type KeepWarmSetting } from './next'
import { USAGE_ITEMS } from './usage'

const price = (key: string) => USAGE_ITEMS.find((i) => i.key === key)?.price ?? 0
/** A GB of function memory for a second, and one invocation, at the usage page's prices. */
const GB_SECOND = price('duration') / 3600
const INVOCATION = price('invocations')

const MONTH_S = 30 * 86_400
/** Billed time of one keep-alive, and of the start a replaced environment needs, in seconds. */
const KEEP_ALIVE_S = 0.005
const START_S = 1.3
const REPLACED_EVERY_S = 2.4 * 3600

/** A month of one environment kept ready in one region, at `memoryMb`. */
export function keepWarmMonthly(memoryMb: number, everyS: number = KEEP_WARM.EVERY_S) {
  const gb = memoryMb / 1024
  const rounds = MONTH_S / everyS
  return rounds * INVOCATION + rounds * KEEP_ALIVE_S * gb * GB_SECOND + (MONTH_S / REPLACED_EVERY_S) * START_S * gb * GB_SECOND
}

/** A small sum in dollars: cents below a dollar keep the digit that says something. */
export function smallUsd(n: number) {
  if (n === 0) return '$0'
  if (n < 0.01) return 'under $0.01'
  return n < 1 ? `$${n.toFixed(2)}` : `$${n.toFixed(n < 10 ? 2 : 0)}`
}

/** "every 2 minutes", "every 90 seconds". */
export function everyWords(s: number) {
  if (s % 60 === 0) return s === 60 ? 'every minute' : `every ${s / 60} minutes`
  return `every ${s} seconds`
}

/** What a setting keeps, in a few words: the CLI's own (crates/cli/src/warm.rs `keep_words`). */
export function keepWords(environments: KeepWarmSetting | null, fallback: number = KEEP_WARM.DEFAULT) {
  const n = environments ?? fallback
  if (n === 'auto') return "Automatic: per region, as many as production's busiest moment of the last day, at least 1"
  if (n === 0) return 'Off: production starts cold after a few idle minutes'
  return `${n} ${n === 1 ? 'environment' : 'environments'} per region kept ready for production`
}

/** A long stretch of time in rough words: "40 minutes", "3 hours", "9 days". */
export function roughly(ms: number) {
  const unit = (n: number, u: string) => `${n} ${u}${n === 1 ? '' : 's'}`
  const m = Math.round(ms / 60_000)
  if (m < 60) return unit(Math.max(1, m), 'minute')
  const h = Math.round(m / 60)
  return h < 48 ? unit(h, 'hour') : unit(Math.round(h / 24), 'day')
}
