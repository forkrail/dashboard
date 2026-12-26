/*
 * A read of the dashboard's table can fail for a minute or two while nothing is wrong with the
 * dashboard: the table's service answers "Internal server error", and the SDK's own tries run
 * out. Who is signed in is read on every request, so one such minute used to put the "can't
 * reach its database" page in front of everyone.
 *
 * `orLast` keeps what such a read gave last, for `STALE_MS`: a person this server saw signed in
 * a few minutes ago stays signed in through the fault, as who they were. It never answers for a
 * read asked to be fresh (a change to who may do what reads again and fails if it can't), and a
 * person nothing is remembered of still gets the error, which is true for them.
 */

/** How long what a read gave last stands in for a read that fails. */
export const STALE_MS = 5 * 60_000

/** What `read` gives; if it fails, what it gave last (`last`), while that is younger than `STALE_MS`. */
export async function orLast<T>(read: () => Promise<T>, last: { at: number; value: T } | undefined, what: string, now: () => number = Date.now): Promise<T> {
  try {
    return await read()
  } catch (e) {
    const age = last ? now() - last.at : Infinity
    if (!last || age >= STALE_MS) throw e
    console.error(`${what}: ${(e as Error).message}: kept what was read ${Math.round(age / 1000)} s ago`)
    return last.value
  }
}
