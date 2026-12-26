/*
 * A project's firewall as the pages see it: the configuration's shape
 * (crates/common/src/firewall.rs in forkrail/forkrail), what the control
 * function answers (crates/cli/src/firewall.rs), what the access log says the
 * firewall did with each request, and the ops checked before anything goes
 * to the control function, which checks them again. Nothing here reaches AWS:
 * the pages use it too.
 */

import type { FirewallOp } from '../server/control'
import { DEFAULT_RULES, type DefaultRulesView, asFwRule, defaultRuleByLogId } from './default-rules.ts'
import { GROUP_CHANGES, type FwRuleGroup } from './rule-groups.ts'

/* ── the configuration ───────────────────────────────────────── */

export type ConditionValue = string | string[] | number
export type FwCondition = { type: string; op: string; neg?: boolean; key?: string; value?: ConditionValue }
export type FwGroup = { conditions: FwCondition[] }
export type FwAction = 'log' | 'deny' | 'challenge' | 'bypass' | 'rate_limit' | 'redirect'
export type OverAction = 'rate_limit' | 'deny' | 'challenge' | 'log'
export type RateAlgo = 'fixed_window' | 'token_bucket'
export type FwRateLimit = { algo: RateAlgo; window: number; limit: number; keys: string[]; action?: OverAction }
export type FwMitigate = { action: FwAction; redirect?: { location: string; permanent?: boolean }; actionDuration?: string; bypassSystem?: boolean; rateLimit?: FwRateLimit }
export type FwRule = { id: string; name: string; description?: string; active: boolean; conditionGroup: FwGroup[]; action: { mitigate: FwMitigate }; group?: string /* its group's id */ }
export type IpAction = 'deny' | 'challenge' | 'log' | 'bypass'
export type IpBlock = { id: string; hostname: string; ip: string; notes?: string; action: IpAction }
export type FwConfig = { firewallEnabled: boolean; rules: FwRule[]; ips: IpBlock[]; lists?: Record<string, string[]>; managedRules?: Record<string, unknown>; groups?: FwRuleGroup[] /* lib/rule-groups.ts */ }

/** One thing publishing would change, as `get`'s `pending` and `diff` list them. */
export type FwChange = {
  kind: 'firewall' | 'rule' | 'ip' | 'list' | 'group'
  change: 'on' | 'off' | 'added' | 'changed' | 'removed' | 'moved'
  id?: string
  label?: string
  before?: unknown
  after?: unknown
  from?: number
  to?: number
  /** The groups a rule moves between, by name; null for none (lib/rule-groups.ts). */
  group?: { from: string | null; to: string | null }
}

/** `get`: a version's configuration (the draft, else what's live), and what the draft changes. */
export type FwView = { project: string; version: string | null; live: string | null; staging: string | null; config: FwConfig; pending: FwChange[] }
export type FwVersion = { id: string; count: number; created: string; created_by?: string | null; note?: string | null; published?: string | null; live: boolean; staging: boolean }
export type FwVersions = { live: string | null; staging: string | null; versions: FwVersion[] }
export type FwDiff = { from: string | null; to: string | null; changes: FwChange[] }
export type FwStaged = { staging: string; config: FwConfig }
export type FwPublished = { project: string; live: string; rules: number; ips: number; regions?: string[] }
export type FwTest = {
  action: 'allow' | FwAction
  rule: string | null
  name: string | null
  answer: { status: number | null; location?: string; challenge?: boolean; hold_s?: number | null }
  counted: { rule: string; name: string | null; limit: number; window_s: number }[]
}

/** An address or range the system mitigations leave alone, on one domain or every host (`*`). */
export type SystemBypass = { id: string; source_ip: string; domain: string; note: string; added_by?: string | null; added_at?: string | null }

/** What applies at once: attack mode (until, in Unix seconds) and the system bypasses. */
export type Mitigations = {
  project: string | null
  attack_mode: boolean
  attack_mode_until: number | null
  paused: boolean
  paused_until: number | null
  changed_by?: string | null
  changed_at?: string | null
  system_bypass: SystemBypass[]
  /** The limits on each address in force on every router: the install's, or with a project its own (`project` set). */
  limits?: ShieldLimits
  /** A project's default rules (lib/default-rules.ts). */
  default_rules?: DefaultRulesView | null
}

/** The system mitigations' limits: what's in force, and the routers' own. */
export type ShieldLimits = {
  connections: number
  requests: number
  window_s: number
  block_s: number
  defaults: { connections: number; requests: number; block_s: number }
  custom: boolean
  /** A project's own: whose they are (`defaults` are then the install's), and the most it may set (crates/common/src/routes.rs `PROJECT_SHIELD_MAX`). */
  project?: string
  max?: { connections: number; requests: number }
}
/** What each limit may be set to (crates/common/src/routes.rs). */
export const SHIELD_RANGES = { connections: [16, 65_536], requests: [100, 1_000_000], block_s: [60, 86_400] } as const

export const emptyConfig = (): FwConfig => ({ firewallEnabled: true, rules: [], ips: [] })

/* ── ops ─────────────────────────────────────────────────────── */

/** A project's firewall ops; the install's are its owners', from the CLI. */
export const FIREWALL_OPS = ['get', 'versions', 'change', 'replace', 'diff', 'publish', 'restore', 'discard', 'test', 'mitigations', 'attack_mode', 'system_bypass_add', 'system_bypass_remove', 'limits', 'default_rules', 'default_rule'] as const
/** The ops that only look: anyone's. The rest are a member's (server/roles.ts). */
export const FIREWALL_LOOKS: readonly string[] = ['get', 'versions', 'diff', 'test', 'mitigations']
/** The changes `change` takes, as the control function names them. */
export const CHANGE_ACTIONS = ['rules.insert', 'rules.update', 'rules.remove', 'rules.priority', 'rules.active', 'ip.insert', 'ip.update', 'ip.remove', 'firewallEnabled', 'lists.set', 'lists.remove', ...GROUP_CHANGES] as const

const PROJECT = /^[a-z0-9-]{1,40}$/
const VERSION = /^(live|staging|[\w-]{1,64})$/
/** One call's changes at most: what one call to the control function carries. */
const MAX_OP_BYTES = 2 * 1024 * 1024

/** One op on a project's firewall, checked: refuses anything the control function wouldn't take. */
export function checkFirewallOp(d: unknown): { project: string; request: FirewallOp } {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
  const r = (o.request && typeof o.request === 'object' ? o.request : {}) as Record<string, unknown>
  if (typeof o.project !== 'string' || !PROJECT.test(o.project)) throw new Error('Not a valid project name')
  const op = FIREWALL_OPS.find((x) => x === r.op)
  if (!op) throw new Error(`op: one of ${FIREWALL_OPS.join(', ')}`)
  if (JSON.stringify(r).length > MAX_OP_BYTES) throw new Error('That change is too large to send at once: use `forkrail firewall`')
  const version = (v: unknown) => {
    if (v === undefined || v === null || v === '') return undefined
    if (typeof v !== 'string' || !VERSION.test(v)) throw new Error('Not a valid version')
    return v
  }
  const text = (v: unknown, max: number, what: string) => {
    if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Error(`${what}: up to ${max} characters`)
    return v.trim()
  }
  let request: FirewallOp
  switch (op) {
    case 'get':
      request = { op, version: version(r.version) }
      break
    case 'versions':
    case 'mitigations':
    case 'discard':
      request = { op }
      break
    case 'change': {
      const changes = Array.isArray(r.changes) ? r.changes : []
      if (!changes.length || changes.length > 100) throw new Error('changes: 1 to 100 of them')
      request = {
        op,
        changes: changes.map((c) => {
          const x = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>
          if (!CHANGE_ACTIONS.includes(x.action as (typeof CHANGE_ACTIONS)[number])) throw new Error(`Not a change the firewall takes: ${String(x.action)}`)
          if (x.id !== undefined && (typeof x.id !== 'string' || x.id.length > 200)) throw new Error('Not a valid id')
          return { action: x.action as string, ...(x.id !== undefined ? { id: x.id as string } : {}), ...(x.value !== undefined ? { value: x.value } : {}) }
        }),
      }
      break
    }
    case 'replace':
      if (!r.config || typeof r.config !== 'object') throw new Error('config: a firewall configuration')
      request = { op, config: r.config }
      break
    case 'diff':
      request = { op, from: version(r.from), to: version(r.to) }
      break
    case 'publish':
      request = { op, version: version(r.version) }
      break
    case 'restore': {
      const v = version(r.version)
      if (!v) throw new Error('Restore needs a version')
      request = { op, version: v }
      break
    }
    case 'test': {
      const headers: Record<string, string> = {}
      if (r.headers && typeof r.headers === 'object') {
        for (const [k, v] of Object.entries(r.headers as Record<string, unknown>).slice(0, 50)) if (typeof v === 'string') headers[k] = v
      }
      request = {
        op,
        url: text(r.url, 4096, 'url'),
        method: typeof r.method === 'string' ? r.method.slice(0, 16) : undefined,
        headers: Object.keys(headers).length ? headers : undefined,
        ip: typeof r.ip === 'string' && r.ip.trim() ? r.ip.trim().slice(0, 64) : undefined,
        country: typeof r.country === 'string' && /^[A-Za-z]{2}$/.test(r.country) ? r.country.toUpperCase() : undefined,
        asn: typeof r.asn === 'number' && Number.isInteger(r.asn) && r.asn > 0 ? r.asn : undefined,
        environment: r.environment === 'preview' ? 'preview' : r.environment === 'production' ? 'production' : undefined,
        version: version(r.version),
      }
      break
    }
    case 'attack_mode':
      if (r.off === true) request = { op, off: true }
      else if (r.duration === '1h' || r.duration === '6h' || r.duration === '24h') request = { op, duration: r.duration }
      else throw new Error('Attack mode lasts 1h, 6h or 24h')
      break
    case 'system_bypass_add':
      request = {
        op,
        source_ip: text(r.source_ip, 64, 'Address'),
        domain: typeof r.domain === 'string' && r.domain.trim() ? r.domain.trim().slice(0, 253) : '*',
        note: typeof r.note === 'string' ? r.note.slice(0, 200) : '',
      }
      break
    case 'system_bypass_remove':
      request = { op, id: text(r.id, 64, 'Bypass') }
      break
    // A project's default rules as a whole, or one of them, on or off (lib/default-rules.ts).
    case 'default_rules':
      if (typeof r.on !== 'boolean') throw new Error('on: true or false')
      request = { op, on: r.on }
      break
    case 'default_rule':
      if (typeof r.id !== 'string' || !DEFAULT_RULES.some((d) => d.id === r.id)) throw new Error('Not one of the default rules')
      if (typeof r.on !== 'boolean') throw new Error('on: true or false')
      request = { op, id: r.id, on: r.on }
      break
    case 'limits': {
      const limit = (k: keyof typeof SHIELD_RANGES, what: string) => {
        const v = r[k]
        if (v === undefined || v === null) return undefined
        const [lo, hi] = SHIELD_RANGES[k]
        if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) throw new Error(`${what}: from ${lo.toLocaleString('en-US')} to ${hi.toLocaleString('en-US')}`)
        return v
      }
      request = {
        op,
        connections: limit('connections', 'Connections per address'),
        requests: limit('requests', 'Requests per address in 10 seconds'),
        block_s: limit('block_s', 'Block length in seconds'),
        reset: r.reset === true,
      }
      break
    }
  }
  return { project: o.project, request }
}

/* ── what the firewall did, as the access log says ───────────── */

/** A request's firewall action in the logs (`''` is none: allowed), in the order the pages list them. */
export const TRAFFIC_ACTIONS = ['allowed', 'log', 'bypass', 'redirect', 'challenge', 'rate_limit', 'deny', 'held'] as const
export type TrafficAction = (typeof TRAFFIC_ACTIONS)[number]

/** The actions that answered a request instead of the deployment: the Blocked list. */
export const ACTED: TrafficAction[] = ['deny', 'challenge', 'rate_limit', 'held', 'redirect']
/** The actions that kept a request from the deployment: what a row's "blocked" counts. */
export const STOPPED: TrafficAction[] = ['deny', 'challenge', 'rate_limit', 'held']

/** Each action's name and lamp. Allowed is the charts' own colour; none uses the signal colour, which means live. */
export const ACTION_META: Record<TrafficAction, { label: string; short: string; color: string; about: string }> = {
  allowed: { label: 'Allowed', short: 'Allowed', color: 'var(--series)', about: 'Nothing matched: the request went on to the deployment.' },
  log: { label: 'Logged', short: 'Log', color: 'var(--tint-blue)', about: 'A log rule matched; the request went on.' },
  bypass: { label: 'Bypassed', short: 'Bypass', color: 'var(--success)', about: 'A bypass matched: the rules after it were skipped.' },
  redirect: { label: 'Redirected', short: 'Redirect', color: 'var(--tint-teal)', about: 'A rule sent the visitor elsewhere.' },
  challenge: { label: 'Challenged', short: 'Challenge', color: 'var(--warning)', about: 'The challenge page answered: a browser solves it, a script stays there.' },
  rate_limit: { label: 'Rate limited', short: 'Rate limit', color: 'var(--tint-rose)', about: 'Over a rate limit: answered 429.' },
  deny: { label: 'Denied', short: 'Deny', color: 'var(--error)', about: 'Refused with 403.' },
  held: { label: 'Held', short: 'Held', color: 'color-mix(in oklch, var(--error) 50%, var(--muted-foreground))', about: 'The address was held after an earlier match, and got the same answer again.' },
}

export const actionOf = (logged: string): TrafficAction => (logged === '' ? 'allowed' : (TRAFFIC_ACTIONS as readonly string[]).includes(logged) ? (logged as TrafficAction) : 'log')
/** The value the access log has for an action. */
export const loggedAs = (a: TrafficAction) => (a === 'allowed' ? '' : a)

export type ActionCounts = Record<TrafficAction, number>
export const noCounts = (): ActionCounts => ({ allowed: 0, log: 0, bypass: 0, redirect: 0, challenge: 0, rate_limit: 0, deny: 0, held: 0 })

/* ── windows and dimensions ──────────────────────────────────── */

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

export const FW_RANGES = {
  '1h': { ms: HOUR, bucketMs: 2 * MIN, label: 'Last hour', short: '1h' },
  '24h': { ms: DAY, bucketMs: 30 * MIN, label: 'Last 24 hours', short: '24h' },
  '7d': { ms: 7 * DAY, bucketMs: 4 * HOUR, label: 'Last 7 days', short: '7d' },
} as const
export type FwRange = keyof typeof FW_RANGES
export const isFwRange = (v: unknown): v is FwRange => typeof v === 'string' && Object.hasOwn(FW_RANGES, v)

/** A window of whole buckets, the last one still filling. */
export function fwWindow(range: FwRange, now: number) {
  const { ms, bucketMs } = FW_RANGES[range]
  const to = Math.ceil(now / bucketMs) * bucketMs
  return { from: to - ms, to, bucketMs }
}

/** What traffic can be listed by, busiest first. */
export const DIMENSIONS = {
  ip: { label: 'IP address', plural: 'IP addresses' },
  ja4: { label: 'JA4 fingerprint', plural: 'JA4 fingerprints' },
  asn: { label: 'Network', plural: 'Networks' },
  country: { label: 'Country', plural: 'Countries' },
  path: { label: 'Path', plural: 'Paths' },
  agent: { label: 'User agent', plural: 'User agents' },
  host: { label: 'Host', plural: 'Hosts' },
  rule: { label: 'Rule', plural: 'Rules' },
} as const
export type Dimension = keyof typeof DIMENSIONS
export const DIMENSION_KEYS = Object.keys(DIMENSIONS) as Dimension[]
export const isDimension = (v: unknown): v is Dimension => typeof v === 'string' && Object.hasOwn(DIMENSIONS, v)

/** One value of a dimension: how many requests, and what the firewall did with them. */
export type TopRow = { value: string; label?: string; requests: number; clients: number; actions: ActionCounts; spark?: number[] }
/** How many points a row's trend line has: the window in equal parts. */
export const SPARK_POINTS = 24
export type TopList = { total: number; rows: TopRow[] }

/** Requests by action, bucket by bucket. */
export type ActionBucket = { t: number; counts: ActionCounts }

export type FwOverview = {
  from: number
  to: number
  bucketMs: number
  totals: ActionCounts
  clients: number
  buckets: ActionBucket[]
  /** The rules and IP blocks that matched most, by id (`attack_mode` for attack mode). */
  rules: { rule: string; action: TrafficAction; requests: number; clients: number }[]
}

export type FwInspect = { from: number; to: number; bucketMs: number; totals: ActionCounts; clients: number; buckets: ActionBucket[]; breakdown: TopRow[] }

/** A request the firewall answered. */
export type FwEvent = {
  id: string
  time: number
  client: string
  country: string
  asn: number
  asOrg: string
  method: string
  host: string
  path: string
  action: TrafficAction
  rule: string
  status: number
  totalMs: number
  ja4: string
  agent: string
}
export const EVENTS_PAGE = 50

/** The system mitigations, router-wide, over a window. */
export type ShieldAddress = { ip: string; requests: number; connections: number; blocks: number; first: number; last: number; blockedUntil: number | null; regions: string[] }
export type ShieldEpisode = { time: number; region: string; router: string; refused: number; blocks: number; addresses: number }
export type ShieldBucket = { t: number; requests: number; connections: number; blocks: number }
export type FwShield = {
  from: number
  to: number
  bucketMs: number
  totals: { requests: number; connections: number; blocks: number; addresses: number }
  buckets: ShieldBucket[]
  addresses: ShieldAddress[]
  episodes: ShieldEpisode[]
}

/** A condition that matches one value of a dimension, for "Rate limit…" (none for a rule). */
export function conditionFor(dim: Dimension, value: string): FwCondition | null {
  switch (dim) {
    case 'ip':
      return { type: 'ip_address', op: 'eq', value }
    case 'ja4':
      return { type: 'ja4_digest', op: 'eq', value }
    case 'asn':
      return { type: 'geo_as_number', op: 'eq', value }
    case 'country':
      return { type: 'geo_country', op: 'eq', value }
    case 'path':
      return { type: 'path', op: 'eq', value }
    case 'agent':
      return { type: 'user_agent', op: 'eq', value }
    case 'host':
      return { type: 'host', op: 'eq', value }
    default:
      return null
  }
}

/* ── the rule editor's vocabulary ────────────────────────────── */

export type ConditionKind = 'text' | 'keyed' | 'choice' | 'ip' | 'number'

export type ConditionType = { value: string; label: string; group: 'Request' | 'Client' | 'Where it runs' | 'Your app'; kind: ConditionKind; placeholder: string; hint?: string; choices?: string[] }

export const CONDITION_TYPES: ConditionType[] = [
  { value: 'path', label: 'Path', group: 'Request', kind: 'text', placeholder: '/api/login', hint: 'Decoded, without a trailing slash.' },
  { value: 'raw_path', label: 'Raw path', group: 'Request', kind: 'text', placeholder: '/api/%2e%2e/', hint: 'As the client sent it, still encoded.' },
  { value: 'target_path', label: 'Target path', group: 'Request', kind: 'text', placeholder: '/index.html', hint: 'The static file a request is served from; the path for a function.' },
  { value: 'method', label: 'Method', group: 'Request', kind: 'choice', placeholder: 'POST', choices: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] },
  { value: 'host', label: 'Host', group: 'Request', kind: 'text', placeholder: 'api.example.com' },
  { value: 'user_agent', label: 'User agent', group: 'Request', kind: 'text', placeholder: 'python-requests' },
  { value: 'header', label: 'Header', group: 'Request', kind: 'keyed', placeholder: 'value' },
  { value: 'query', label: 'Query parameter', group: 'Request', kind: 'keyed', placeholder: 'value' },
  { value: 'cookie', label: 'Cookie', group: 'Request', kind: 'keyed', placeholder: 'value' },
  { value: 'protocol', label: 'Protocol', group: 'Request', kind: 'choice', placeholder: 'HTTP/2.0', choices: ['HTTP/1.1', 'HTTP/2.0'] },
  { value: 'scheme', label: 'Scheme', group: 'Request', kind: 'choice', placeholder: 'https', choices: ['https', 'http'] },
  { value: 'ip_address', label: 'IP address', group: 'Client', kind: 'ip', placeholder: '203.0.113.0/24', hint: 'An address or a CIDR range.' },
  { value: 'ja4_digest', label: 'JA4 fingerprint', group: 'Client', kind: 'text', placeholder: 't13d1516h2_8daaf6152771_e5627efa2ab1', hint: 'The TLS client: a browser, a script library and a scanner each have their own, whatever user agent they send.' },
  { value: 'geo_country', label: 'Country', group: 'Client', kind: 'text', placeholder: 'US', hint: 'Two-letter codes.' },
  { value: 'geo_continent', label: 'Continent', group: 'Client', kind: 'choice', placeholder: 'EU', choices: ['AF', 'AN', 'AS', 'EU', 'NA', 'OC', 'SA'] },
  { value: 'geo_country_region', label: 'Region', group: 'Client', kind: 'text', placeholder: 'California', hint: 'The region’s name.' },
  { value: 'geo_city', label: 'City', group: 'Client', kind: 'text', placeholder: 'Frankfurt am Main' },
  { value: 'geo_as_number', label: 'AS number', group: 'Client', kind: 'number', placeholder: '14061', hint: 'The client’s network, by its number.' },
  { value: 'environment', label: 'Environment', group: 'Where it runs', kind: 'choice', placeholder: 'production', choices: ['production', 'preview'] },
  { value: 'region', label: 'Router region', group: 'Where it runs', kind: 'text', placeholder: 'us-east-1' },
  { value: 'rate_limit_api_id', label: 'Rate limit API id', group: 'Your app', kind: 'text', placeholder: 'update-object', hint: 'Answers what your app asks at /.well-known/forkrail/rate-limit-api/<id>.' },
]

export const conditionType = (type: string): ConditionType => CONDITION_TYPES.find((t) => t.value === type) ?? { value: type, label: type, group: 'Request', kind: 'text', placeholder: 'value' }

/** Operators, with words that read after the parameter. `neg` turns any of them around. */
export const OPERATORS: Record<string, { label: string; values: 'one' | 'many' | 'none' | 'number' | 'list' }> = {
  eq: { label: 'equals', values: 'one' },
  inc: { label: 'is any of', values: 'many' },
  pre: { label: 'starts with', values: 'one' },
  suf: { label: 'ends with', values: 'one' },
  sub: { label: 'contains', values: 'one' },
  re: { label: 'matches regex', values: 'one' },
  ex: { label: 'is present', values: 'none' },
  nex: { label: 'is missing', values: 'none' },
  gt: { label: 'is more than', values: 'number' },
  gte: { label: 'is at least', values: 'number' },
  lt: { label: 'is less than', values: 'number' },
  lte: { label: 'is at most', values: 'number' },
  list: { label: 'is in list', values: 'list' },
  neq: { label: 'doesn’t equal', values: 'one' },
  ninc: { label: 'is none of', values: 'many' },
}

/** The operators offered for a kind of parameter; one a saved rule already uses is kept too. */
export function operatorsFor(kind: ConditionKind, current?: string, hasLists = false): string[] {
  const base: Record<ConditionKind, string[]> = {
    text: ['eq', 'inc', 'pre', 'suf', 'sub', 're'],
    keyed: ['ex', 'nex', 'eq', 'inc', 'pre', 'suf', 'sub', 're'],
    choice: ['eq', 'inc', 're'],
    ip: ['eq', 'inc', ...(hasLists ? ['list'] : [])],
    number: ['eq', 'inc', 'gt', 'gte', 'lt', 'lte'],
  }
  const list = base[kind]
  return current && !list.includes(current) && OPERATORS[current] ? [...list, current] : list
}

/** The parameters with words of their own in a summary. */
const PARAM_WORDS: Record<string, string> = { ip_address: 'IP', geo_country: 'country', geo_as_number: 'AS', ja4_digest: 'JA4', user_agent: 'user agent', geo_continent: 'continent', geo_city: 'city', geo_country_region: 'region' }

export function valueText(v: ConditionValue | undefined) {
  if (v === undefined) return ''
  return Array.isArray(v) ? v.join(', ') : String(v)
}

/** A condition in a few words: `path starts with /admin`, `not country equals US`, `header x-api-key is present`. */
export function describeCondition(c: FwCondition) {
  const t = conditionType(c.type)
  const what = c.key ? `${PARAM_WORDS[c.type] ?? t.label.toLowerCase()} ${c.key}` : (PARAM_WORDS[c.type] ?? t.label.toLowerCase())
  const op = OPERATORS[c.op]?.label ?? c.op
  const values = OPERATORS[c.op]?.values === 'none' ? '' : ` ${valueText(c.value)}`
  return `${c.neg ? 'not ' : ''}${what} ${op}${values}`
}

/** What a rule does, in a word or two: `Deny for 1h`, `Rate limit 100 / 60s`. */
export function describeAction(m: FwMitigate) {
  const hold = m.actionDuration ? ` for ${m.actionDuration}` : ''
  switch (m.action) {
    case 'rate_limit': {
      const rl = m.rateLimit
      return rl ? `${num(rl.limit)} per ${windowText(rl.window)}` : 'Rate limit'
    }
    case 'redirect':
      return m.redirect ? `${m.redirect.permanent ? '301' : '307'} to ${m.redirect.location}` : 'Redirect'
    default:
      return `${RULE_ACTIONS[m.action]?.label ?? m.action}${hold}`
  }
}

const num = (n: number) => n.toLocaleString('en-US')

export function windowText(s: number) {
  if (s % 3600 === 0) return s === 3600 ? 'hour' : `${s / 3600} h`
  if (s % 60 === 0) return s === 60 ? 'minute' : `${s / 60} min`
  return `${s} s`
}

/** What a rule may do, as the editor offers it. */
export const RULE_ACTIONS: Record<FwAction, { label: string; about: string; traffic: TrafficAction }> = {
  deny: { label: 'Deny', about: 'Refuse with 403.', traffic: 'deny' },
  challenge: { label: 'Challenge', about: 'A browser solves a moment’s work and goes on; scripts and API clients stay at the page.', traffic: 'challenge' },
  rate_limit: { label: 'Rate limit', about: 'Count each client’s requests; over the limit, answer 429.', traffic: 'rate_limit' },
  redirect: { label: 'Redirect', about: 'Send the visitor to a path or another site.', traffic: 'redirect' },
  log: { label: 'Log', about: 'Record it and go on: see what a rule would catch before it acts.', traffic: 'log' },
  bypass: { label: 'Bypass', about: 'Skip the rules after this one.', traffic: 'bypass' },
}
export const RULE_ACTION_ORDER: FwAction[] = ['deny', 'challenge', 'rate_limit', 'redirect', 'log', 'bypass']

export const IP_ACTIONS: Record<IpAction, string> = { deny: 'Deny', challenge: 'Challenge', log: 'Log', bypass: 'Bypass the rules' }

/** How long a deny or challenge holds the client's address. */
export const HOLDS = ['1m', '5m', '15m', '30m', '1h'] as const

export const OVER_ACTIONS: Record<OverAction, string> = { rate_limit: '429 Too many requests', deny: '403 Deny', challenge: 'Challenge', log: 'Log only' }

/** What makes requests one client's for a rate limit. `header:`, `cookie:` and `query:` take a name. */
export const RATE_KEYS: { value: string; label: string }[] = [
  { value: 'ip', label: 'IP address' },
  { value: 'ja4', label: 'JA4' },
  { value: 'user_agent', label: 'User agent' },
  { value: 'asn', label: 'Network (AS)' },
  { value: 'country', label: 'Country' },
  { value: 'path', label: 'Path' },
  { value: 'host', label: 'Host' },
]
export const NAMED_KEYS = ['header', 'cookie', 'query'] as const
export const MAX_RATE_KEYS = 8
export const WINDOW_PRESETS = [10, 60, 300, 600, 3600]

/** The limits the engine checks, so the editor can say so before the server does. */
export const LIMITS = { name: 160, description: 256, groups: 25, conditions: 65, values: 75, minWindow: 10, maxWindow: 3600, maxLimit: 10_000_000, notes: 500 }

/** Why a condition can't be saved, or null. */
export function conditionProblem(c: FwCondition): string | null {
  const t = conditionType(c.type)
  const o = OPERATORS[c.op]
  if (!o) return `Choose how ${t.label.toLowerCase()} is compared`
  if (t.kind === 'keyed' && !c.key?.trim()) return `Name the ${t.label.toLowerCase()}`
  if (o.values === 'none') return null
  const v = c.value
  if (o.values === 'many') {
    const list = Array.isArray(v) ? v : typeof v === 'string' ? splitValues(v) : []
    if (!list.length) return `Give ${t.label.toLowerCase()} at least one value`
    if (list.length > LIMITS.values) return `At most ${LIMITS.values} values`
    return null
  }
  if (v === undefined || String(v).trim() === '') return `Give ${t.label.toLowerCase()} a value`
  if (o.values === 'number' && !Number.isFinite(Number(v))) return `${t.label} ${o.label} a number`
  if (c.op === 're') {
    try {
      new RegExp(String(v))
    } catch {
      return `${String(v)} isn’t a regex`
    }
  }
  return null
}

/** Several values typed in one box: by commas or lines. */
export function splitValues(text: string) {
  return text
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean)
}

/** Why a rule can't be saved, or null. The control function checks everything again. */
export function ruleProblem(r: FwRule): string | null {
  if (!r.name.trim()) return 'Give the rule a name'
  if (r.name.length > LIMITS.name) return `A name of at most ${LIMITS.name} characters`
  if (!r.conditionGroup.length) return 'Add a condition'
  if (r.conditionGroup.length > LIMITS.groups) return `At most ${LIMITS.groups} groups`
  for (const g of r.conditionGroup) {
    if (!g.conditions.length) return 'Each group needs a condition'
    if (g.conditions.length > LIMITS.conditions) return `At most ${LIMITS.conditions} conditions in a group`
    for (const c of g.conditions) {
      const p = conditionProblem(c)
      if (p) return p
    }
  }
  const m = r.action.mitigate
  if (m.action === 'redirect') {
    const loc = m.redirect?.location.trim() ?? ''
    if (!loc) return 'Where does the redirect go?'
    if (!loc.startsWith('/') && !/^https?:\/\//.test(loc)) return 'Redirect to a path (/blocked) or an http(s) URL'
  }
  if (m.action === 'rate_limit') {
    const rl = m.rateLimit
    if (!rl) return 'Set the rate limit'
    if (!Number.isInteger(rl.window) || rl.window < LIMITS.minWindow || rl.window > LIMITS.maxWindow) return `A window of ${LIMITS.minWindow} to ${num(LIMITS.maxWindow)} seconds`
    if (!Number.isInteger(rl.limit) || rl.limit < 1 || rl.limit > LIMITS.maxLimit) return `A limit of 1 to ${num(LIMITS.maxLimit)} requests`
    if (!rl.keys.length) return 'Choose what makes a client'
    if (rl.keys.length > MAX_RATE_KEYS) return `At most ${MAX_RATE_KEYS} keys`
    if (rl.keys.some((k) => /:$/.test(k))) return 'Name the header, cookie or query parameter a key counts by'
    if (rl.action === 'log' && m.actionDuration) return 'A rate limit that only logs can’t hold a client'
  }
  return null
}

/** A new rule's starting point. */
export function blankRule(): FwRule {
  return { id: '', name: '', active: true, conditionGroup: [{ conditions: [{ type: 'path', op: 'pre', value: '' }] }], action: { mitigate: { action: 'deny' } } }
}

/** The rule as the control function takes it: ids and empty fields left out. */
export function ruleBody(r: FwRule): Omit<FwRule, 'id'> {
  const m = r.action.mitigate
  const mitigate: FwMitigate = { action: m.action }
  if (m.bypassSystem !== undefined) mitigate.bypassSystem = m.bypassSystem
  if (m.action === 'redirect' && m.redirect) mitigate.redirect = { location: m.redirect.location.trim(), permanent: !!m.redirect.permanent }
  if (m.action === 'rate_limit' && m.rateLimit) {
    // 429 is what a rate limit answers when it names nothing else.
    const { action, ...rest } = m.rateLimit
    mitigate.rateLimit = action && action !== 'rate_limit' ? { ...rest, action } : rest
  }
  if (m.actionDuration && (m.action === 'deny' || m.action === 'challenge' || (m.action === 'rate_limit' && m.rateLimit?.action !== 'log'))) mitigate.actionDuration = m.actionDuration
  return {
    name: r.name.trim(),
    ...(r.description?.trim() ? { description: r.description.trim() } : {}),
    active: r.active,
    conditionGroup: r.conditionGroup.map((g) => ({
      conditions: g.conditions.map((c) => {
        const o = OPERATORS[c.op]
        const out: FwCondition = { type: c.type, op: c.op }
        if (c.neg) out.neg = true
        if (conditionType(c.type).kind === 'keyed' && c.key) out.key = c.key.trim()
        if (o?.values === 'many') out.value = Array.isArray(c.value) ? c.value : splitValues(String(c.value ?? ''))
        else if (o?.values === 'number') out.value = Number(c.value)
        else if (o?.values !== 'none' && c.value !== undefined) out.value = typeof c.value === 'string' ? c.value.trim() : c.value
        return out
      }),
    })),
    action: { mitigate },
  }
}

/** A rule's or IP block's name for an id the logs carry. */
export function ruleLabel(config: FwConfig | undefined, id: string): { name: string; kind: 'rule' | 'ip' | 'attack' | 'unknown'; rule?: FwRule; ip?: IpBlock } {
  if (id === 'attack_mode') return { name: 'Attack mode', kind: 'attack' }
  const builtIn = defaultRuleByLogId(id)
  if (builtIn) return { name: `${builtIn.name} (default rule)`, kind: 'rule', rule: asFwRule(builtIn) }
  const rule = config?.rules.find((r) => r.id === id)
  if (rule) return { name: rule.name, kind: 'rule', rule }
  const ip = config?.ips.find((x) => x.id === id)
  if (ip) return { name: `IP block ${ip.ip}`, kind: 'ip', ip }
  return { name: id, kind: 'unknown' }
}

/** How long until a time in Unix seconds, for attack mode. */
export const untilSeconds = (s: number | null | undefined) => (s ? s * 1000 : null)
