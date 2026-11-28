/*
 * Web Analytics from ClickHouse's `web_events` (deploy/aws/clickhouse/schema.sql),
 * which the routers write for projects that have it on (crates/router/src/insights.rs).
 * Every query names the project and a time range, the table's sorting key, as
 * the logs page does with `requests`. The shapes are lib/web-analytics.ts's.
 *
 * Visitors are counted with `uniq`, exact up to tens of thousands a row. A
 * visitor's number changes every UTC day, so a window of days counts the
 * same person once a day, as Vercel's does.
 */

import { cached } from './aws.ts'
import { query, type Params } from './clickhouse.ts'
import {
  LIST_ROWS,
  WEB_DIMENSIONS,
  type WebDimension,
  type WebEnv,
  type WebFilters,
  type WebRange,
  type WebStats,
  flagOf,
  noLists,
  webWindow,
} from '../lib/web-analytics.ts'

/** The dimensions that are a column of their own; `event` and `flag` pick visitors instead. */
type Column = Exclude<WebDimension, 'event' | 'flag'>
const COLUMNS = WEB_DIMENSIONS.filter((d): d is Column => d !== 'event' && d !== 'flag')

/** Whether the table is there: the dashboard may be newer than the box's schema. */
const hasTable = cached(60_000, async () => {
  const rows = await query<{ n: number }>(`SELECT count() AS n FROM system.tables AS t WHERE t.database = currentDatabase() AND t.name = 'web_events'`)
  return (rows[0]?.n ?? 0) > 0
})

const ms = (param: string) => `fromUnixTimestamp64Milli({${param}:Int64}, 'UTC')`

/**
 * The conditions for a project, an environment and the filters, over rows from
 * `since` (a param's name). `event` and `flag` keep the visitors who sent that
 * event, or whose events carried that flag, in the same window.
 */
function conditions(filters: WebFilters, p: Params, since: string, skip: WebDimension[] = []) {
  const scope = (a: string) => `${a}.project = {project:String} AND ({env:String} = 'all' OR ${a}.environment = {env:String}) AND ${a}.time >= ${ms(since)}`
  const out = [scope('w')]
  for (const d of COLUMNS) {
    const v = filters[d]
    if (v === undefined || skip.includes(d)) continue
    p[`f_${d}`] = v
    out.push(`w.${d} = {f_${d}:String}`)
  }
  if (filters.event !== undefined && !skip.includes('event')) {
    p.f_event = filters.event
    out.push(`w.visitor IN (SELECT e.visitor FROM forkrail.web_events AS e WHERE ${scope('e')} AND e.kind = 'event' AND e.event = {f_event:String})`)
  }
  const flag = filters.flag !== undefined && !skip.includes('flag') ? flagOf(filters.flag) : null
  if (flag) {
    p.f_flag_name = flag.name
    p.f_flag_value = flag.value
    out.push(
      `w.visitor IN (SELECT e.visitor FROM forkrail.web_events AS e WHERE ${scope('e')} AND mapContains(e.flags, {f_flag_name:String}) AND e.flags[{f_flag_name:String}] = {f_flag_value:String})`,
    )
  }
  return out.join(' AND ')
}

/** Like the conditions, but only the filters on a view's own columns, to pick which of a session's views match. */
function viewMatches(filters: WebFilters, p: Params) {
  const own = COLUMNS.filter((d) => filters[d] !== undefined).map((d) => {
    p[`f_${d}`] = filters[d]!
    return `w.${d} = {f_${d}:String}`
  })
  return own.length ? own.join(' AND ') : '1'
}

const TOP_LIST = "SETTINGS max_rows_to_group_by = 200000, group_by_overflow_mode = 'any'"

export async function webStats(project: string, range: WebRange, env: WebEnv, filters: WebFilters, now: number): Promise<WebStats> {
  const { bucketMs, count, from, previousFrom } = webWindow(range, now)
  const series: WebStats['series'] = Array.from({ length: count }, (_, i) => ({ t: from + i * bucketMs, visitors: 0, views: 0, bounce: null }))
  const empty: WebStats = {
    range,
    env,
    bucketMs,
    recorded: false,
    first: null,
    at: now,
    totals: { visitors: 0, views: 0, bounce: null },
    previous: { visitors: 0, views: 0, bounce: null },
    series,
    lists: noLists(),
    properties: [],
  }
  if (!(await hasTable())) return empty

  const base: Params = { project, env, from, since: previousFrom, bucket_s: bucketMs / 1000 }
  const views = { ...base }
  const viewWhere = `${conditions(filters, views, 'since')} AND w.kind = 'view'`
  const current = `w.time >= ${ms('from')}`
  const bucket = (col: string) => `intDiv(toUnixTimestamp(toDateTime(${col})), {bucket_s:UInt32}) * {bucket_s:UInt32} * 1000`

  const listParams = { ...base }
  const listWhere = `${conditions(filters, listParams, 'from')} AND w.kind = 'view'`
  // Events: an event filter shows that event itself, not every event of the visitors who sent it.
  const eventParams = { ...base }
  const eventWhere = `${conditions(filters, eventParams, 'from', ['event'])} AND w.kind = 'event'${filters.event !== undefined ? ' AND w.event = {f_event:String}' : ''}`
  if (filters.event !== undefined) eventParams.f_event = filters.event
  const flagParams = { ...base }
  const flagWhere = conditions(filters, flagParams, 'from', ['flag'])
  const bounceParams = { ...base }
  const bounceScope = `${conditions({ event: filters.event, flag: filters.flag }, bounceParams, 'since')} AND w.kind = 'view'`
  const bounceHit = viewMatches(filters, bounceParams)

  const pairs = COLUMNS.map((d) => `('${d}', CAST(w.${d}, 'String'))`).join(', ')

  const [first, totals, points, sessions, lists, events, flags, properties] = await Promise.all([
    query<{ t: number }>(`SELECT toUnixTimestamp64Milli(w.time) AS t FROM forkrail.web_events AS w WHERE w.project = {project:String} ORDER BY w.time LIMIT 1`, {
      project,
    }),
    query<{ visitors: number; views: number; prev_visitors: number; prev_views: number }>(
      `SELECT uniqIf(w.visitor, ${current}) AS visitors, countIf(${current}) AS views,
              uniqIf(w.visitor, NOT (${current})) AS prev_visitors, countIf(NOT (${current})) AS prev_views
       FROM forkrail.web_events AS w WHERE ${viewWhere}`,
      views,
    ),
    query<{ t: number; visitors: number; views: number }>(
      `SELECT ${bucket('w.time')} AS t, uniq(w.visitor) AS visitors, count() AS views
       FROM forkrail.web_events AS w WHERE ${viewWhere} AND ${current} GROUP BY t`,
      views,
    ),
    // A session is a visitor's views on one UTC day, counted in the bucket of its first; it bounced with one view.
    // With filters, the sessions with a view that matches them, all of whose views count.
    query<{ t: number; sessions: number; bounced: number }>(
      `SELECT ${bucket('s.started')} AS t, count() AS sessions, countIf(s.n = 1) AS bounced
       FROM (
         SELECT w.visitor AS v, toDate(w.time) AS d, min(w.time) AS started, count() AS n, countIf(${bounceHit}) AS hit
         FROM forkrail.web_events AS w WHERE ${bounceScope}
         GROUP BY v, d HAVING hit > 0
       ) AS s
       GROUP BY t ${TOP_LIST}`,
      bounceParams,
    ),
    query<{ dim: string; key: string; visitors: number; views: number }>(
      `SELECT pair.1 AS dim, pair.2 AS key, uniq(w.visitor) AS visitors, count() AS views
       FROM forkrail.web_events AS w ARRAY JOIN [${pairs}] AS pair
       WHERE ${listWhere} AND pair.2 != ''
       GROUP BY dim, key ORDER BY dim, visitors DESC, views DESC, key LIMIT ${LIST_ROWS} BY dim ${TOP_LIST}`,
      listParams,
    ),
    query<{ key: string; visitors: number; views: number }>(
      `SELECT CAST(w.event, 'String') AS key, uniq(w.visitor) AS visitors, count() AS views
       FROM forkrail.web_events AS w WHERE ${eventWhere} AND w.event != ''
       GROUP BY key ORDER BY visitors DESC, views DESC, key LIMIT ${LIST_ROWS} ${TOP_LIST}`,
      eventParams,
    ),
    query<{ key: string; visitors: number; views: number }>(
      `SELECT concat(CAST(fk, 'String'), '=', fv) AS key, uniq(w.visitor) AS visitors, count() AS views
       FROM forkrail.web_events AS w ARRAY JOIN mapKeys(w.flags) AS fk, mapValues(w.flags) AS fv
       WHERE ${flagWhere}
       GROUP BY key ORDER BY visitors DESC, views DESC, key LIMIT ${LIST_ROWS} ${TOP_LIST}`,
      flagParams,
    ),
    filters.event !== undefined
      ? query<{ key: string; value: string; visitors: number; count: number }>(
          `SELECT CAST(pk, 'String') AS key, pv AS value, uniq(w.visitor) AS visitors, count() AS count
           FROM forkrail.web_events AS w ARRAY JOIN mapKeys(w.properties) AS pk, mapValues(w.properties) AS pv
           WHERE ${eventWhere}
           GROUP BY key, value ORDER BY count DESC, key, value LIMIT ${LIST_ROWS} ${TOP_LIST}`,
          eventParams,
        )
      : Promise.resolve([]),
  ])

  for (const r of points) {
    const point = series[Math.round((r.t - from) / bucketMs)]
    if (!point) continue
    point.visitors = r.visitors
    point.views = r.views
  }
  const share = (bounced: number, of: number) => (of ? (bounced / of) * 100 : null)
  const inWindow = { sessions: 0, bounced: 0 }
  const before = { sessions: 0, bounced: 0 }
  for (const r of sessions) {
    const into = r.t < from ? before : inWindow
    into.sessions += r.sessions
    into.bounced += r.bounced
    const point = r.t >= from ? series[Math.round((r.t - from) / bucketMs)] : undefined
    if (point) point.bounce = share(r.bounced, r.sessions)
  }

  const out = noLists()
  for (const r of lists) {
    const d = r.dim as WebDimension
    if (out[d]) out[d].push({ key: r.key, visitors: r.visitors, views: r.views })
  }
  out.event = events
  out.flag = flags
  const t = totals[0] ?? { visitors: 0, views: 0, prev_visitors: 0, prev_views: 0 }
  return {
    ...empty,
    recorded: true,
    first: first[0]?.t ?? null,
    at: now,
    totals: { visitors: t.visitors, views: t.views, bounce: share(inWindow.bounced, inWindow.sessions) },
    previous: { visitors: t.prev_visitors, views: t.prev_views, bounce: share(before.bounced, before.sessions) },
    series,
    lists: out,
    properties,
  }
}

/** Visitors in the last three minutes, of any page or event: the page's "online" figure. */
export async function webOnline(project: string, env: WebEnv, now: number): Promise<number> {
  if (!(await hasTable())) return 0
  const rows = await query<{ n: number }>(
    `SELECT uniq(w.visitor) AS n FROM forkrail.web_events AS w
     WHERE w.project = {project:String} AND ({env:String} = 'all' OR w.environment = {env:String}) AND w.time >= ${ms('from')}`,
    { project, env, from: now - 3 * 60_000 },
  )
  return rows[0]?.n ?? 0
}
