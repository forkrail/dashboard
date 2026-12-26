/*
 * A project's drains (Project Settings → Drains), as Vercel's: where the routers send its logs or
 * its Web Analytics events within seconds (forkrail `crates/router/src/drains.rs`), in Vercel's
 * shapes and with its signature, so a receiver made for Vercel's drains works unchanged.
 *
 * The control function keeps them on the project's routing entry, and seals each one's signing
 * secret and headers so that only the routers read them (forkrail `crates/cli/src/drains.rs`,
 * whose rules `crates/common/src/drains.rs` has: the numbers here are its). What each delivery did
 * is in `forkrail.drain_deliveries`.
 *
 * Pure: the page, the server functions and the tests read it.
 */

export const MAX_DRAINS = 5
export const MAX_NAME = 64
export const MAX_URL = 2048
export const MAX_HEADERS = 10
export const MAX_HEADER_NAME = 64
export const MAX_HEADER_VALUE = 1024
export const SECRET_MIN = 16
export const SECRET_MAX = 256
/** Headers a drain may not set: the request's own, and those Forkrail sets. */
export const RESERVED_HEADERS = ['host', 'content-length', 'content-type', 'content-encoding', 'transfer-encoding', 'connection', 'user-agent', 'x-vercel-signature', 'x-forkrail-signature', 'x-forkrail-drain']
/** The docs page: the records' shapes and checking the signature. */
export const DRAINS_DOCS = '/docs/drains'

export type DrainType = 'log' | 'analytics'
export type DrainFormat = 'json' | 'ndjson'
export type Source = 'lambda' | 'static' | 'external' | 'firewall' | 'redirect' | 'build'
export type Environment = 'production' | 'preview'

/** The data a drain may carry: what Forkrail records. One type a drain, as on Vercel. */
export const TYPES: { value: DrainType; label: string; about: string }[] = [
  { value: 'log', label: 'Logs', about: 'Requests, function output and build output.' },
  { value: 'analytics', label: 'Web Analytics', about: 'Page views and custom events.' },
]

/** A log drain's sources, by Vercel's names (the router's `Source`). */
export const SOURCES: { value: Source; label: string; about: string }[] = [
  { value: 'lambda', label: 'Functions', about: 'Requests to functions, and what they print' },
  { value: 'static', label: 'Static', about: 'Files and cached pages' },
  { value: 'external', label: 'Rewrites', about: 'Requests sent on to another site' },
  { value: 'redirect', label: 'Redirects', about: 'Requests a redirect answered' },
  { value: 'firewall', label: 'Firewall', about: 'Requests the firewall stopped' },
  { value: 'build', label: 'Builds', about: 'Build output' },
]
export const ENVIRONMENTS: { value: Environment; label: string }[] = [
  { value: 'production', label: 'Production' },
  { value: 'preview', label: 'Preview' },
]

/** A drain as control shows it (`view`): never its secret, only its headers' names. */
export type Drain = {
  id: string
  name: string
  type: DrainType
  url: string
  format: DrainFormat
  gzip: boolean
  /** None: every source. */
  sources: Source[]
  /** None: both. */
  environments: Environment[]
  /** Percent kept, 1 to 100. */
  sample: number
  headers: string[]
  paused: boolean
  created_at: string
  created_by: string | null
  test: { id: string; at: number } | null
}

/** What a drain delivered over the last day, from `forkrail.drain_deliveries`. */
export type Deliveries = {
  /** Records and bytes (uncompressed, what's billed) delivered. */
  records: number
  bytes: number
  /** Payloads delivered, and given up on after their retries. */
  delivered: number
  failed: number
  /** Of the last hour. */
  hourDelivered: number
  hourFailed: number
  /** Records dropped because the endpoint fell too far behind. */
  dropped: number
  /** The last payload: when, and how it went. */
  lastAt: number | null
  lastOk: boolean
  lastStatus: number
  lastError: string
  /** The last payload delivered. */
  lastDeliveredAt: number | null
}

export type DrainState = 'paused' | 'failing' | 'active' | 'waiting'

export const STATE_WORDS: Record<DrainState, string> = { paused: 'Paused', failing: 'Failing', active: 'Active', waiting: 'No data yet' }

/** A drain's state: paused; failing when its last payload failed; active once one was delivered. */
export function stateOf(d: Pick<Drain, 'paused'>, r: Deliveries | null): DrainState {
  if (d.paused) return 'paused'
  if (r && r.lastAt !== null && !r.lastOk) return 'failing'
  if (r && r.lastDeliveredAt !== null) return 'active'
  return 'waiting'
}

/** What the page lists: the project's drains and what each delivered. */
export type DrainList = { drains: (Drain & { deliveries: Deliveries | null })[]; now: number }

/** How a test went (control's `tested`). */
export type Tested = { pending: true } | { pending: false; ok: boolean; status?: number; error?: string; ms?: number; at?: number }

/* ── what may be asked ───────────────────────────────────────── */

export type Header = { name: string; value: string }

type Settings = { name: string; type: DrainType; url: string; format: DrainFormat; gzip: boolean; sources: Source[]; environments: Environment[]; sample: number; secret?: string; headers: Header[] }

export type DrainsOp =
  | { op: 'list'; project: string }
  | ({ op: 'create'; project: string } & Settings)
  | { op: 'update'; project: string; id: string; name?: string; url?: string; format?: DrainFormat; gzip?: boolean; sources?: Source[]; environments?: Environment[]; sample?: number; paused?: boolean; secret?: string; headers?: Header[] }
  | { op: 'delete'; project: string; id: string }
  | { op: 'test'; project: string; id: string }
  | { op: 'tested'; project: string; id: string; test: string }

/** Ops that only look: anyone in the team's. The rest are a member's. */
export const DRAINS_LOOKS: DrainsOp['op'][] = ['list', 'tested']

const OPS = ['list', 'create', 'update', 'delete', 'test', 'tested'] as const
const PROJECT = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const DRAIN_ID = /^drn_[0-9a-f]{16}$/
const TEST_ID = /^[0-9a-f]{16}$/
const HEADER_NAME = /^[A-Za-z0-9_-]+$/

/** Why `url` can't be a drain's, or null: HTTPS to a public name, as control checks it again. */
/**
 * Where a URL sends to, as host:port (443 when none is given), as control compares them: a drain's
 * header values go only to the host they were added for, so moving it elsewhere asks for them again.
 */
export function originOf(url: string): string {
  const rest = url.trim().replace(/^https:\/\//, '')
  const authority = (rest.split(/[/?#]/)[0] ?? '').toLowerCase()
  const end = authority.lastIndexOf(']')
  const hasPort = end >= 0 ? authority.slice(end).includes(':') : authority.includes(':')
  return hasPort ? authority : `${authority}:443`
}

export function urlProblem(url: string): string | null {
  if (url.length > MAX_URL) return 'The URL is too long.'
  if (!url.startsWith('https://')) return 'The URL must start with https://.'
  if (/[\s\u0000-\u001f\u007f]/.test(url)) return 'Not a URL.'
  let host: string
  try {
    const u = new URL(url)
    if (u.username || u.password) return 'No user or password in the URL.'
    host = u.hostname.toLowerCase()
  } catch {
    return 'Not a URL.'
  }
  // Inside IPv6 too (mapped, NAT64, 6to4), as control and the routers refuse them.
  if (host.startsWith('[')) return /^\[(::|f[cdf]|fe[89ab]|64:ff9b:|2002:|2001:db8:|2001:[01]?[0-9a-f]{0,2}:)/i.test(host) ? 'A private address.' : null
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const [a, b, c] = host.split('.').map(Number) as [number, number, number]
    const priv =
      a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b < 128) || (a === 192 && b === 0 && c === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224
    return priv ? 'A private address.' : null
  }
  if (!host.includes('.') || host === 'localhost' || /\.(internal|local|localhost)$/.test(host)) return 'Not a public name.'
  return null
}

/** Why a header can't be sent, or null. */
export function headerProblem(h: Header): string | null {
  const name = h.name.trim().toLowerCase()
  if (!name || name.length > MAX_HEADER_NAME || !HEADER_NAME.test(name)) return `Header “${h.name.trim()}”: letters, digits, - and _ only.`
  if (RESERVED_HEADERS.includes(name)) return `${name} is set by Forkrail.`
  if (h.value.length > MAX_HEADER_VALUE || /[\u0000-\u0008\u000a-\u001f\u007f]/.test(h.value)) return `${name}: the value is too long or has a line break.`
  return null
}

/** Headers written one a line, `Name: Value`; blank lines skipped. */
export function headersOf(text: string): { headers: Header[]; problem: string | null } {
  const headers: Header[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const at = line.indexOf(':')
    if (at <= 0) return { headers, problem: `“${line.slice(0, 40)}”: write each header as Name: Value.` }
    const h = { name: line.slice(0, at).trim(), value: line.slice(at + 1).trim() }
    const problem = headerProblem(h)
    if (problem) return { headers, problem }
    headers.push(h)
  }
  if (headers.length > MAX_HEADERS) return { headers, problem: `At most ${MAX_HEADERS} headers.` }
  if (new Set(headers.map((h) => h.name.toLowerCase())).size < headers.length) return { headers, problem: 'Each header once.' }
  return { headers, problem: null }
}

/** Why `secret` can't sign a drain's payloads, or null. */
export function secretProblem(secret: string): string | null {
  if (secret.length < SECRET_MIN || secret.length > SECRET_MAX) return `A signing secret is ${SECRET_MIN} to ${SECRET_MAX} characters.`
  if (/[\s\u0000-\u001f\u007f]/.test(secret)) return 'A signing secret has no spaces.'
  return null
}

function text(o: Record<string, unknown>, key: string, re: RegExp, what: string): string {
  const v = o[key]
  if (typeof v !== 'string' || !re.test(v)) throw new Error(`${key}: a ${what}`)
  return v
}

const pick = <T extends string>(v: unknown, from: readonly { value: T }[]): T[] => {
  if (v === undefined) return []
  if (!Array.isArray(v) || v.some((x) => !from.some((f) => f.value === x))) throw new Error(`one of ${from.map((f) => f.value).join(', ')}`)
  return [...new Set(v as T[])].sort()
}

function settingsOf(o: Record<string, unknown>, partial: boolean): Partial<Settings> {
  const out: Partial<Settings> = {}
  const has = (k: string) => o[k] !== undefined
  if (!partial || has('name')) {
    const name = typeof o.name === 'string' ? o.name.trim() : ''
    if (!name || name.length > MAX_NAME) throw new Error(`name: 1 to ${MAX_NAME} characters`)
    out.name = name
  }
  if (!partial || has('url')) {
    const url = typeof o.url === 'string' ? o.url.trim() : ''
    const problem = urlProblem(url)
    if (problem) throw new Error(`url: ${problem}`)
    out.url = url
  }
  if (!partial) {
    if (o.type !== undefined && o.type !== 'log' && o.type !== 'analytics') throw new Error('type: log or analytics')
    out.type = o.type === 'analytics' ? 'analytics' : 'log'
  }
  if (!partial || has('format')) {
    if (o.format !== undefined && o.format !== 'json' && o.format !== 'ndjson') throw new Error('format: json or ndjson')
    out.format = o.format === 'ndjson' ? 'ndjson' : 'json'
  }
  if (!partial || has('gzip')) {
    if (o.gzip !== undefined && typeof o.gzip !== 'boolean') throw new Error('gzip: true or false')
    out.gzip = o.gzip === true
  }
  if (!partial || has('sources')) out.sources = pick(o.sources, SOURCES)
  if (!partial || has('environments')) out.environments = pick(o.environments, ENVIRONMENTS)
  if (!partial || has('sample')) {
    const s = o.sample ?? 100
    if (typeof s !== 'number' || !Number.isInteger(s) || s < 1 || s > 100) throw new Error('sample: 1 to 100 percent')
    out.sample = s
  }
  if (has('secret')) {
    const secret = typeof o.secret === 'string' ? o.secret.trim() : ''
    const problem = secretProblem(secret)
    if (problem) throw new Error(`secret: ${problem}`)
    out.secret = secret
  }
  if (!partial || has('headers')) {
    const list = o.headers ?? []
    if (!Array.isArray(list) || list.length > MAX_HEADERS) throw new Error(`headers: at most ${MAX_HEADERS}`)
    const headers = list.map((h) => {
      const r = (h && typeof h === 'object' ? h : {}) as Record<string, unknown>
      const one = { name: typeof r.name === 'string' ? r.name.trim() : '', value: typeof r.value === 'string' ? r.value.trim() : '' }
      const problem = headerProblem(one)
      if (problem) throw new Error(`headers: ${problem}`)
      return one
    })
    out.headers = headers
  }
  return out
}

/** `d` as an op the server function takes, or an error saying what's wrong. */
export function checkDrainsOp(d: unknown): DrainsOp {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
  const op = OPS.find((x) => x === o.op)
  if (!op) throw new Error(`op: one of ${OPS.join(', ')}`)
  const project = text(o, 'project', PROJECT, 'project name')
  switch (op) {
    case 'list':
      return { op, project }
    case 'create': {
      const s = settingsOf(o, false) as Settings
      if (s.type === 'analytics') s.sources = []
      return { op, project, ...s }
    }
    case 'update': {
      const id = text(o, 'id', DRAIN_ID, 'drain id')
      const s = settingsOf(o, true)
      const out: DrainsOp = { op, project, id, ...s }
      if (o.paused !== undefined) {
        if (typeof o.paused !== 'boolean') throw new Error('paused: true or false')
        out.paused = o.paused
      }
      return out
    }
    case 'delete':
    case 'test':
      return { op, project, id: text(o, 'id', DRAIN_ID, 'drain id') }
    case 'tested':
      return { op, project, id: text(o, 'id', DRAIN_ID, 'drain id'), test: text(o, 'test', TEST_ID, 'test id') }
  }
}

/* ── what each delivered ─────────────────────────────────────── */

/** The last day of a project's drains' deliveries, one row a drain. Narrowed to the project; tests aren't counted. */
export const DELIVERIES_SQL = `SELECT drain,
  sumIf(records, ok = 1 AND test = 0) AS records,
  sumIf(bytes, ok = 1 AND test = 0) AS bytes,
  countIf(ok = 1 AND test = 0) AS delivered,
  countIf(ok = 0 AND test = 0) AS failed,
  countIf(ok = 1 AND test = 0 AND time >= fromUnixTimestamp64Milli({hour:Int64}, 'UTC')) AS hour_delivered,
  countIf(ok = 0 AND test = 0 AND time >= fromUnixTimestamp64Milli({hour:Int64}, 'UTC')) AS hour_failed,
  sumIf(dropped, test = 0) AS dropped,
  toUnixTimestamp64Milli(maxIf(time, test = 0)) AS last_ms,
  argMaxIf(ok, time, test = 0) AS last_ok,
  argMaxIf(status, time, test = 0) AS last_status,
  argMaxIf(error, time, test = 0) AS last_error,
  toUnixTimestamp64Milli(maxIf(time, ok = 1 AND test = 0)) AS delivered_ms
FROM forkrail.drain_deliveries
WHERE project = {project:String} AND drain IN {drains:Array(String)} AND time >= fromUnixTimestamp64Milli({from:Int64}, 'UTC')
GROUP BY drain`

export type DeliveryRow = {
  drain: string
  records: number | string
  bytes: number | string
  delivered: number | string
  failed: number | string
  hour_delivered: number | string
  hour_failed: number | string
  dropped: number | string
  last_ms: number | string
  last_ok: number | string
  last_status: number | string
  last_error: string
  delivered_ms: number | string
}

/** A row as the page reads it; a drain with no payload in the day has none. */
export function deliveriesOf(r: DeliveryRow): Deliveries {
  const n = (v: number | string) => {
    const x = Number(v)
    return Number.isFinite(x) && x > 0 ? x : 0
  }
  const delivered = n(r.delivered)
  const failed = n(r.failed)
  const at = (v: number | string) => (n(v) > 0 ? n(v) : null)
  const lastAt = delivered + failed > 0 ? at(r.last_ms) : null
  return {
    records: n(r.records),
    bytes: n(r.bytes),
    delivered,
    failed,
    hourDelivered: n(r.hour_delivered),
    hourFailed: n(r.hour_failed),
    dropped: n(r.dropped),
    lastAt,
    lastOk: lastAt === null || n(r.last_ok) === 1,
    lastStatus: n(r.last_status),
    lastError: lastAt === null || n(r.last_ok) === 1 ? '' : String(r.last_error ?? '').slice(0, 300),
    lastDeliveredAt: delivered > 0 ? at(r.delivered_ms) : null,
  }
}

/** How a drain's last failure reads: the endpoint's status, or what went wrong on the way. */
export function failureWords(r: Pick<Deliveries, 'lastStatus' | 'lastError'>): string {
  if (r.lastStatus > 0) return `The endpoint answered ${r.lastStatus}.`
  return r.lastError ? `${r.lastError.charAt(0).toUpperCase()}${r.lastError.slice(1)}.`.replace(/\.\.$/, '.') : 'The endpoint didn’t answer.'
}

/** What a test's answer says, in a line. */
export function testWords(t: Tested): string {
  if (t.pending) return 'Sending a test record…'
  if (t.ok) return `Delivered: the endpoint answered ${t.status ?? 200}${t.ms !== undefined ? ` in ${t.ms} ms` : ''}.`
  if (t.status) return `Not delivered: the endpoint answered ${t.status}.`
  return `Not delivered: ${t.error ?? 'the endpoint didn’t answer'}.`
}
