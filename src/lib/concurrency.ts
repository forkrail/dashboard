/**
 * Concurrent compute's cap on requests per instance: how many requests one
 * running function (a worker, crates/router/src/pool.rs) takes at once. The
 * range is control's (crates/cli/src/project.rs `MAX_INFLIGHT`): 1 is
 * concurrent compute off, its own setting. The default is the routers'
 * (`FORKRAIL_MAX_INFLIGHT`).
 */
export const MAX_INFLIGHT = { MIN: 2, MAX: 50, DEFAULT: 10 } as const

/** Memory per request the dashboard allows for: about one request per 50 MB (15 at 768 MB). */
const MB_PER_REQUEST = 50

/**
 * The most requests per instance offered for a function of `memoryMb`: about
 * one per 50 MB, never under the routers' default (which every function runs
 * now) nor over `MAX_INFLIGHT.MAX` (from 2,560 MB).
 */
export function inflightLimit(memoryMb: number): number {
  return Math.min(MAX_INFLIGHT.MAX, Math.max(MAX_INFLIGHT.DEFAULT, Math.floor(memoryMb / MB_PER_REQUEST)))
}
