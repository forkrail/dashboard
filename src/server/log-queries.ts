/*
 * `forkrail logs` for someone signed in without AWS credentials
 * (crates/cli/src/observe.rs, `Source::Api`). The CLI reads the analytics
 * store with nine queries; with a login it can't reach the store, so it names
 * the query and sends its parameters, and this server runs it as `reader`.
 *
 * The SQL here is the CLI's own, word for word, so both paths print the same
 * thing: a query changed there must change here. Nothing the terminal sends is
 * SQL. It picks one of these by name, the project comes from the address it
 * asked (never from its parameters), and every other parameter is checked
 * against the type its query declares before ClickHouse binds it as a typed
 * value.
 */

import { type Params, query } from './clickhouse.ts'

/** A parameter's kind: what the terminal may send for it. */
type Kind = 'time' | 'status' | 'limit' | 'text' | 'ids'

const LIST = `SELECT toUnixTimestamp64Micro(time) AS us, request, status, method, path, query, host,
            total_ms, queue_ms, attempts, outcome, router_region, region, worker
        FROM forkrail.requests
        WHERE project = {project:String}
          AND time > fromUnixTimestamp64Micro({since:Int64}, 'UTC') AND time < fromUnixTimestamp64Micro({until:Int64}, 'UTC')
          AND status BETWEEN {lo:UInt16} AND {hi:UInt16}
          AND startsWith(path, {path:String})
          AND ({host:String} = '' OR host = {host:String})`
const LIST_PARAMS = { since: 'time', until: 'time', lo: 'status', hi: 'status', path: 'text', host: 'text', limit: 'limit' } as const

const LINES = `SELECT toUnixTimestamp64Micro(time) AS us, stream, level, request, worker, line
        FROM forkrail.app_logs
        WHERE project = {project:String}
          AND time > fromUnixTimestamp64Micro({since:Int64}, 'UTC') AND time < fromUnixTimestamp64Micro({until:Int64}, 'UTC')
          AND ({search:String} = '' OR positionCaseInsensitive(line, {search:String}) > 0)
          AND ({level:String} = '' OR level = {level:String})`
const LINES_PARAMS = { since: 'time', until: 'time', search: 'text', level: 'text', limit: 'limit' } as const

const QUERIES: Record<string, { sql: string; params: Record<string, Kind> }> = {
  /** Requests, the newest `limit`. */
  requests: { sql: `${LIST} ORDER BY time DESC LIMIT {limit:UInt32}`, params: LIST_PARAMS },
  /** `--follow`: what came since. */
  requests_after: { sql: `${LIST} ORDER BY time ASC LIMIT 2000`, params: LIST_PARAMS },
  /** How many lines each of some requests wrote, and how many look like errors. */
  line_counts: {
    sql: `SELECT request, count() AS lines, countIf(level = 'error') AS errors FROM forkrail.app_logs
             WHERE project = {project:String}
               AND time >= fromUnixTimestamp64Micro({lo:Int64}, 'UTC') AND time <= fromUnixTimestamp64Micro({hi:Int64}, 'UTC')
               AND request IN {ids:Array(String)}
             GROUP BY request`,
    params: { lo: 'time', hi: 'time', ids: 'ids' },
  },
  /** `--app`: the app's output, the newest `limit` lines. */
  lines: { sql: `${LINES} ORDER BY time DESC LIMIT {limit:UInt32}`, params: LINES_PARAMS },
  lines_after: { sql: `${LINES} ORDER BY time ASC LIMIT 5000`, params: LINES_PARAMS },
  /** `--request ID`: the request, its invocation, its outgoing calls and its lines. */
  request: {
    sql: `SELECT toUnixTimestamp64Micro(time) AS us, * EXCEPT (time) FROM forkrail.requests
             WHERE project = {project:String} AND time > fromUnixTimestamp64Micro({since:Int64}, 'UTC') AND request = {id:String}
             LIMIT 1`,
    params: { since: 'time', id: 'text' },
  },
  invocation: {
    sql: `SELECT toUnixTimestamp64Micro(time) AS us, memory_mb, duration_ms, result, hedge, connect_ms, env,
                    env_invocations, requests, app_start_ms, rss_peak_kb, retired
             FROM forkrail.invocations
             WHERE project = {project:String} AND time >= fromUnixTimestamp64Micro({at:Int64}, 'UTC')
               AND time < fromUnixTimestamp64Micro({until:Int64}, 'UTC') AND worker = {worker:String}
             LIMIT 1`,
    params: { at: 'time', until: 'time', worker: 'text' },
  },
  outgoing: {
    sql: `SELECT toUnixTimestamp64Micro(time) AS us, method, host, path, query, status, duration_ms, bytes, error
             FROM forkrail.outgoing
             WHERE project = {project:String}
               AND time >= fromUnixTimestamp64Micro({lo:Int64}, 'UTC') AND time <= fromUnixTimestamp64Micro({hi:Int64}, 'UTC')
               AND request = {id:String}
             ORDER BY time LIMIT 200`,
    params: { lo: 'time', hi: 'time', id: 'text' },
  },
  request_lines: {
    sql: `SELECT toUnixTimestamp64Micro(time) AS us, stream, level, request, worker, line FROM forkrail.app_logs
             WHERE project = {project:String}
               AND time >= fromUnixTimestamp64Micro({lo:Int64}, 'UTC') AND time <= fromUnixTimestamp64Micro({hi:Int64}, 'UTC')
               AND (request = {id:String}
                    OR (request = '' AND worker = {worker:String}
                        AND time BETWEEN fromUnixTimestamp64Micro({start:Int64}, 'UTC') AND fromUnixTimestamp64Micro({end:Int64}, 'UTC')))
             ORDER BY time LIMIT 500`,
    params: { lo: 'time', hi: 'time', start: 'time', end: 'time', id: 'text', worker: 'text' },
  },
}

/** The most rows one answer carries: `forkrail logs -n`. */
export const MAX_LIMIT = 10_000
const MAX_IDS = MAX_LIMIT
const MAX_TEXT = 2_000

export class BadQuery extends Error {}

/** A number sent as the CLI sends them: digits, as text (or a number). */
function whole(value: unknown, what: string, min: number, max: number): number {
  const text = typeof value === 'number' ? String(value) : value
  if (typeof text !== 'string' || !/^-?\d{1,16}$/.test(text)) throw new BadQuery(`${what}: a whole number`)
  const n = Number(text)
  if (n < min || n > max) throw new BadQuery(`${what}: from ${min} to ${max}`)
  return n
}

function checked(kind: Kind, value: unknown, name: string): string | number | string[] {
  switch (kind) {
    case 'time':
      // Microseconds since 1970, which a JavaScript number holds exactly until the year 2255.
      return whole(value, name, 0, Number.MAX_SAFE_INTEGER)
    case 'status':
      return whole(value, name, 0, 999)
    case 'limit':
      return whole(value, name, 1, MAX_LIMIT)
    case 'text':
      if (typeof value !== 'string' || value.length > MAX_TEXT) throw new BadQuery(`${name}: text of at most ${MAX_TEXT} characters`)
      return value
    case 'ids':
      if (!Array.isArray(value) || value.length > MAX_IDS || !value.every((v) => typeof v === 'string' && v.length <= 100)) throw new BadQuery(`${name}: at most ${MAX_IDS} request ids`)
      return value as string[]
  }
}

/** The rows of the query `name` for `project`, with the parameters the terminal sent, each checked. */
export async function run(project: string, name: unknown, sent: unknown): Promise<unknown[]> {
  const q = typeof name === 'string' && Object.hasOwn(QUERIES, name) ? QUERIES[name] : null
  if (!q) throw new BadQuery(`no such query: one of ${Object.keys(QUERIES).join(', ')}`)
  const given = sent && typeof sent === 'object' && !Array.isArray(sent) ? (sent as Record<string, unknown>) : {}
  const params: Params = { project }
  for (const [key, kind] of Object.entries(q.params)) {
    // `limit` is only bound by the queries that have it; the others ignore what the CLI sends.
    if (kind === 'limit' && !q.sql.includes('{limit:UInt32}')) continue
    params[key] = checked(kind, given[key], key)
  }
  // An empty list would be `IN []`, which ClickHouse reads as no type at all.
  if (Array.isArray(params.ids) && params.ids.length === 0) return []
  return query<unknown>(q.sql, params)
}
