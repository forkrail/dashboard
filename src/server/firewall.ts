/*
 * What a project's firewall did, from the analytics store: every request is a
 * row of `requests` with `firewall` (what it did: '' when nothing matched,
 * else deny, challenge, rate_limit, redirect, bypass, log or held) and
 * `firewall_rule` (the rule or IP block, by id, or `attack_mode`), and the
 * client's TLS fingerprint in `ja4`. The system mitigations, which are the
 * routers' own and every project's, are `mitigation` lines and `attack
 * detected` warnings in `router_events`.
 *
 * Asked as `reader`, always with the project and a time range, public traffic
 * only (`entry = 'https'`). Nothing a page sends is SQL: a dimension picks an
 * expression from `DIM_SQL`, actions are checked against the known ones, and
 * every value is a typed parameter. The columns are newer than some stores,
 * so each read checks they're there first and says so if they aren't; the
 * pages ask for each list on its own, so one that can't be read (JA4 before
 * its column) leaves the others.
 */

import {
  ACTED,
  type ActionBucket,
  type ActionCounts,
  type Dimension,
  EVENTS_PAGE,
  type FwEvent,
  type FwInspect,
  type FwOverview,
  type FwShield,
  type ShieldBucket,
  SPARK_POINTS,
  type TopList,
  type TopRow,
  type TrafficAction,
  TRAFFIC_ACTIONS,
  actionOf,
  loggedAs,
  noCounts,
} from '../lib/firewall.ts'
import { cached } from './aws.ts'
import { query, type Params } from './clickhouse.ts'

/** Which of the firewall's columns `requests` has (schema of 2026-11-14): the dashboard may be newer than the store. */
export const firewallColumns = cached(60_000, async () => {
  const cols = await query<{ name: string }>(
    `SELECT c.name AS name FROM system.columns AS c
     WHERE c.database = currentDatabase() AND c.table = 'requests' AND c.name IN ('firewall', 'firewall_rule', 'ja4')`,
  )
  const names = new Set(cols.map((c) => c.name))
  return { firewall: names.has('firewall') && names.has('firewall_rule'), ja4: names.has('ja4') }
})

const NOT_RECORDED = 'This install’s analytics store doesn’t record what the firewall does yet: its columns come with the firewall’s release.'
const NO_JA4 = 'This install’s analytics store doesn’t record TLS fingerprints yet.'

async function needColumns(ja4 = false) {
  const has = await firewallColumns()
  if (!has.firewall) throw new Error(NOT_RECORDED)
  if (ja4 && !has.ja4) throw new Error(NO_JA4)
  return has
}

const IN_WINDOW =
  "q.project = {project:String} AND q.time > fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND q.time <= fromUnixTimestamp64Milli({to:Int64}, 'UTC') AND q.entry = 'https'"

/** What each dimension groups by: fixed expressions, never text from a page. */
const DIM_SQL: Record<Dimension, string> = {
  ip: 'q.client',
  ja4: 'q.ja4',
  asn: 'toString(q.asn)',
  country: 'q.country',
  path: 'q.path',
  agent: 'q.agent',
  host: 'q.host',
  rule: 'q.firewall_rule',
}

/** A count per action, as columns: `a_deny`, `a_allowed`… */
const ACTION_COUNTS = TRAFFIC_ACTIONS.map((a) => `countIf(q.firewall = '${loggedAs(a)}') AS a_${a}`).join(', ')

type CountCols = { [K in TrafficAction as `a_${K}`]: number }

function countsOf(row: CountCols): ActionCounts {
  const out = noCounts()
  for (const a of TRAFFIC_ACTIONS) out[a] = Number(row[`a_${a}`] ?? 0)
  return out
}

/** Only these actions, when some are chosen: the logged values, as a typed array. */
function actionFilter(actions: TrafficAction[] | undefined, params: Params) {
  const chosen = (actions ?? []).filter((a) => (TRAFFIC_ACTIONS as readonly string[]).includes(a))
  if (!chosen.length || chosen.length === TRAFFIC_ACTIONS.length) return ''
  params.actions = chosen.map(loggedAs)
  return ' AND q.firewall IN {actions:Array(String)}'
}

/** Requests by action in buckets of `bucketMs`, every bucket, the empty ones too. */
function fillActionBuckets(w: { from: number; to: number; bucketMs: number }, rows: { t: number; action: string; n: number }[]): ActionBucket[] {
  const byT = new Map<number, ActionCounts>()
  for (const r of rows) {
    const c = byT.get(Number(r.t)) ?? noCounts()
    c[actionOf(r.action)] += Number(r.n)
    byT.set(Number(r.t), c)
  }
  return Array.from({ length: Math.ceil((w.to - w.from) / w.bucketMs) }, (_, i) => {
    const t = w.from + i * w.bucketMs
    return { t, counts: byT.get(t) ?? noCounts() }
  })
}

/** Each value's requests over the window in SPARK_POINTS equal parts, for its trend line: needs `from` and `step` among the params. */
const SPARK_SQL = `countResample(0, ${SPARK_POINTS}, 1)(toUInt32(intDiv(toUnixTimestamp64Milli(q.time) - {from:Int64}, {step:Int64}))) AS spark`
const sparkStep = (w: { from: number; to: number }) => Math.max(1, Math.ceil((w.to - w.from) / SPARK_POINTS))

const bucketSql = (bucketMs: number) => `toUnixTimestamp(toStartOfInterval(q.time, INTERVAL ${Math.max(1, Math.round(bucketMs / 1000))} SECOND)) * 1000`

/** The window's requests by action, over time, and the rules that matched most. */
export async function overview(project: string, w: { from: number; to: number; bucketMs: number }): Promise<FwOverview> {
  await needColumns()
  const params: Params = { project, from: w.from, to: w.to }
  const [totals, buckets, rules] = await Promise.all([
    query<CountCols & { clients: number }>(`SELECT ${ACTION_COUNTS}, uniq(q.client) AS clients FROM forkrail.requests AS q WHERE ${IN_WINDOW}`, params),
    query<{ t: number; action: string; n: number }>(
      `SELECT ${bucketSql(w.bucketMs)} AS t, q.firewall AS action, count() AS n FROM forkrail.requests AS q WHERE ${IN_WINDOW} GROUP BY t, action ORDER BY t`,
      params,
    ),
    query<{ fw_rule: string; action: string; requests: number; clients: number }>(
      `SELECT q.firewall_rule AS fw_rule, q.firewall AS action, count() AS requests, uniq(q.client) AS clients
       FROM forkrail.requests AS q WHERE ${IN_WINDOW} AND q.firewall_rule != ''
       GROUP BY fw_rule, action ORDER BY requests DESC LIMIT 40`,
      params,
    ),
  ])
  return {
    ...w,
    totals: totals[0] ? countsOf(totals[0]) : noCounts(),
    clients: Number(totals[0]?.clients ?? 0),
    buckets: fillActionBuckets(w, buckets),
    rules: rules.map((r) => ({ rule: r.fw_rule, action: actionOf(r.action), requests: Number(r.requests), clients: Number(r.clients) })),
  }
}

/** A network's name beside its number. */
const LABEL_SQL: Partial<Record<Dimension, string>> = { asn: 'any(q.as_org)' }

/** The busiest values of one dimension in the window, with what the firewall did with each. */
export async function top(project: string, w: { from: number; to: number }, dim: Dimension, actions: TrafficAction[] | undefined, limit: number): Promise<TopList> {
  await needColumns(dim === 'ja4')
  const params: Params = { project, from: w.from, to: w.to, limit, step: sparkStep(w) }
  const only = actionFilter(actions, params)
  const expr = DIM_SQL[dim]
  // A request without a value (no rule matched, plain HTTP for JA4, no network) isn't one.
  const present = dim === 'asn' ? ' AND q.asn != 0' : dim === 'rule' || dim === 'ja4' ? ` AND ${expr} != ''` : ''
  const label = LABEL_SQL[dim] ? `, ${LABEL_SQL[dim]} AS label` : ''
  // `total` counts every value's requests, not only the ones listed: the window runs before LIMIT.
  const rows = await query<CountCols & { value: string; requests: number; clients: number; label?: string; total: number; spark: (number | string)[] }>(
    `SELECT ${expr} AS value, count() AS requests, uniq(q.client) AS clients, ${ACTION_COUNTS}${label}, ${SPARK_SQL}, sum(count()) OVER () AS total
     FROM forkrail.requests AS q WHERE ${IN_WINDOW}${only}${present}
     GROUP BY value ORDER BY requests DESC, value LIMIT {limit:UInt32}`,
    params,
  )
  return { total: Number(rows[0]?.total ?? 0), rows: rows.map(topRow) }
}

function topRow(r: CountCols & { value: string; requests: number; clients: number; label?: string; spark?: (number | string)[] }): TopRow {
  return { value: String(r.value), ...(r.label ? { label: r.label } : {}), requests: Number(r.requests), clients: Number(r.clients), actions: countsOf(r), ...(r.spark ? { spark: r.spark.map(Number) } : {}) }
}

/** One value of a dimension: its requests by action over time, and the busiest values of another dimension among them. */
export async function inspect(project: string, w: { from: number; to: number; bucketMs: number }, dim: Dimension, value: string, by: Dimension): Promise<FwInspect> {
  await needColumns(dim === 'ja4' || by === 'ja4')
  const params: Params = { project, from: w.from, to: w.to, value, step: sparkStep(w) }
  const where = `${IN_WINDOW} AND ${DIM_SQL[dim]} = {value:String}`
  const byExpr = DIM_SQL[by]
  const present = by === 'asn' ? ' AND q.asn != 0' : by === 'rule' || by === 'ja4' ? ` AND ${byExpr} != ''` : ''
  const label = LABEL_SQL[by] ? `, ${LABEL_SQL[by]} AS label` : ''
  const [totals, buckets, breakdown] = await Promise.all([
    query<CountCols & { clients: number }>(`SELECT ${ACTION_COUNTS}, uniq(q.client) AS clients FROM forkrail.requests AS q WHERE ${where}`, params),
    query<{ t: number; action: string; n: number }>(
      `SELECT ${bucketSql(w.bucketMs)} AS t, q.firewall AS action, count() AS n FROM forkrail.requests AS q WHERE ${where} GROUP BY t, action ORDER BY t`,
      params,
    ),
    query<CountCols & { value: string; requests: number; clients: number; label?: string; spark: (number | string)[] }>(
      `SELECT ${byExpr} AS value, count() AS requests, uniq(q.client) AS clients, ${ACTION_COUNTS}${label}, ${SPARK_SQL}
       FROM forkrail.requests AS q WHERE ${where}${present}
       GROUP BY value ORDER BY requests DESC, value LIMIT 12`,
      params,
    ),
  ])
  return {
    ...w,
    totals: totals[0] ? countsOf(totals[0]) : noCounts(),
    clients: Number(totals[0]?.clients ?? 0),
    buckets: fillActionBuckets(w, buckets),
    breakdown: breakdown.map(topRow),
  }
}

type RawEvent = {
  id: string
  t: number
  client: string
  country: string
  asn: number
  as_org: string
  method: string
  host: string
  path: string
  action: string
  fw_rule: string
  status: number
  total_ms: number
  ja4: string
  agent: string
}

/** A page of the requests the firewall answered, newest first: of `actions` (all it answers by default), by `rule`, before `before`. */
export async function events(o: { project: string; from: number; to: number; actions?: TrafficAction[]; rule?: string; before?: number }): Promise<FwEvent[]> {
  const has = await needColumns()
  const chosen = (o.actions?.length ? o.actions : ACTED).filter((a) => ACTED.includes(a))
  const params: Params = { project: o.project, from: o.from, to: o.to, limit: EVENTS_PAGE, actions: (chosen.length ? chosen : ACTED).map(loggedAs) }
  const where = [IN_WINDOW, 'q.firewall IN {actions:Array(String)}']
  if (o.rule) {
    params.rule = o.rule
    where.push('q.firewall_rule = {rule:String}')
  }
  if (o.before != null) {
    params.before = o.before
    where.push("q.time < fromUnixTimestamp64Milli({before:Int64}, 'UTC')")
  }
  const rows = await query<RawEvent>(
    `SELECT q.request AS id, toUnixTimestamp64Milli(q.time) AS t, q.client AS client, q.country AS country, q.asn AS asn, q.as_org AS as_org,
            q.method AS method, q.host AS host, q.path AS path, q.firewall AS action, q.firewall_rule AS fw_rule, q.status AS status,
            q.total_ms AS total_ms, ${has.ja4 ? 'q.ja4' : "''"} AS ja4, q.agent AS agent
     FROM forkrail.requests AS q WHERE ${where.join(' AND ')}
     ORDER BY q.time DESC LIMIT {limit:UInt32}`,
    params,
  )
  return rows.map((r) => ({
    id: r.id,
    time: Number(r.t),
    client: r.client,
    country: r.country,
    asn: Number(r.asn ?? 0),
    asOrg: r.as_org ?? '',
    method: r.method,
    host: r.host,
    path: r.path,
    action: actionOf(r.action),
    rule: r.fw_rule,
    status: Number(r.status),
    totalMs: Number(r.total_ms),
    ja4: r.ja4 ?? '',
    agent: r.agent ?? '',
  }))
}

/* ── the system mitigations ──────────────────────────────────── */

const SHIELD_WINDOW = "e.time > fromUnixTimestamp64Milli({from:Int64}, 'UTC') AND e.time <= fromUnixTimestamp64Milli({to:Int64}, 'UTC')"
/** A `mitigation` line's numbers. A `block` line counts the requests that started the block; the others what was refused since the last. */
const KIND = "JSONExtractString(e.fields, 'kind')"
const REFUSED_REQUESTS = `if(${KIND} = 'block', 0, JSONExtractUInt(e.fields, 'requests'))`
const REFUSED_CONNECTIONS = `if(${KIND} = 'block', 0, JSONExtractUInt(e.fields, 'connections'))`
/** When the address's block ends, as the line says: a block's length from its start, else what was left of it. */
const BLOCKED_UNTIL = `toUnixTimestamp(e.time) + if(${KIND} = 'block', JSONExtractUInt(e.fields, 'block_s'), JSONExtractUInt(e.fields, 'blocked_s'))`

/**
 * What the system mitigations refused over the window, on every router: the
 * addresses they refused most, refused requests and connections over time, and
 * the minutes a router warned of an attack. They're the routers' own, in front
 * of every project, so this isn't one project's.
 */
export async function shield(w: { from: number; to: number; bucketMs: number }): Promise<FwShield> {
  const params: Params = { from: w.from, to: w.to }
  const sec = Math.max(1, Math.round(w.bucketMs / 1000))
  const where = `${SHIELD_WINDOW} AND e.message = 'mitigation'`
  const [totals, buckets, addresses, episodes] = await Promise.all([
    query<{ requests: number; connections: number; blocks: number; addresses: number }>(
      `SELECT sum(${REFUSED_REQUESTS}) AS requests, sum(${REFUSED_CONNECTIONS}) AS connections, countIf(${KIND} = 'block') AS blocks,
              uniq(JSONExtractString(e.fields, 'ip')) AS addresses
       FROM forkrail.router_events AS e WHERE ${where}`,
      params,
    ),
    query<{ t: number; requests: number; connections: number; blocks: number }>(
      `SELECT toUnixTimestamp(toStartOfInterval(e.time, INTERVAL ${sec} SECOND)) * 1000 AS t, sum(${REFUSED_REQUESTS}) AS requests,
              sum(${REFUSED_CONNECTIONS}) AS connections, countIf(${KIND} = 'block') AS blocks
       FROM forkrail.router_events AS e WHERE ${where} GROUP BY t ORDER BY t`,
      params,
    ),
    query<{ ip: string; requests: number; connections: number; blocks: number; first_ms: number; last_ms: number; blocked_until: number; regions: string[] }>(
      `SELECT JSONExtractString(e.fields, 'ip') AS ip, sum(${REFUSED_REQUESTS}) AS requests, sum(${REFUSED_CONNECTIONS}) AS connections,
              countIf(${KIND} = 'block') AS blocks, toUnixTimestamp64Milli(min(e.time)) AS first_ms, toUnixTimestamp64Milli(max(e.time)) AS last_ms,
              max(${BLOCKED_UNTIL}) AS blocked_until, groupUniqArray(e.router_region) AS regions
       FROM forkrail.router_events AS e WHERE ${where}
       GROUP BY ip ORDER BY requests + connections DESC, blocks DESC LIMIT 50`,
      params,
    ),
    query<{ t: number; region: string; router: string; refused: number; blocks: number; addresses: number }>(
      `SELECT toUnixTimestamp64Milli(e.time) AS t, e.router_region AS region, e.router AS router, JSONExtractUInt(e.fields, 'refused') AS refused,
              JSONExtractUInt(e.fields, 'blocks') AS blocks, JSONExtractUInt(e.fields, 'addresses') AS addresses
       FROM forkrail.router_events AS e WHERE ${SHIELD_WINDOW} AND startsWith(e.message, 'attack detected')
       ORDER BY e.time DESC LIMIT 30`,
      params,
    ),
  ])
  const byT = new Map(buckets.map((b) => [Number(b.t), b]))
  const filled: ShieldBucket[] = Array.from({ length: Math.ceil((w.to - w.from) / w.bucketMs) }, (_, i) => {
    const t = w.from + i * w.bucketMs
    const b = byT.get(t)
    return { t, requests: Number(b?.requests ?? 0), connections: Number(b?.connections ?? 0), blocks: Number(b?.blocks ?? 0) }
  })
  const now = Date.now()
  const t0 = totals[0]
  return {
    ...w,
    totals: { requests: Number(t0?.requests ?? 0), connections: Number(t0?.connections ?? 0), blocks: Number(t0?.blocks ?? 0), addresses: Number(t0?.addresses ?? 0) },
    buckets: filled,
    addresses: addresses.map((a) => {
      const until = Number(a.blocked_until) * 1000
      return {
        ip: a.ip,
        requests: Number(a.requests),
        connections: Number(a.connections),
        blocks: Number(a.blocks),
        first: Number(a.first_ms),
        last: Number(a.last_ms),
        blockedUntil: until > now ? until : null,
        regions: a.regions ?? [],
      }
    }),
    episodes: episodes.map((e) => ({ time: Number(e.t), region: e.region, router: e.router, refused: Number(e.refused), blocks: Number(e.blocks), addresses: Number(e.addresses) })),
  }
}
