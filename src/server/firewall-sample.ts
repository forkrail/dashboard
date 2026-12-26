/*
 * The firewall with FORKRAIL_DATA=sample: a configuration per project kept in
 * this server's memory, changed the way the control function changes the real
 * one (crates/cli/src/firewall.rs: every change a staged version, published,
 * discarded or restored), with its main checks, so the editor can be tried
 * end to end; and traffic made up minute by minute from a seed, so the same
 * window always shows the same requests. A restart starts it all again.
 */

import { hash, rng } from '../lib/data/fixtures.ts'
import {
  ACTED,
  type ActionBucket,
  type ActionCounts,
  type Dimension,
  EVENTS_PAGE,
  type FwChange,
  type FwConfig,
  type FwEvent,
  type FwInspect,
  type FwOverview,
  type FwRule,
  type FwShield,
  type FwVersion,
  type IpBlock,
  LIMITS,
  type Mitigations,
  SHIELD_RANGES,
  type ShieldAddress,
  type ShieldLimits,
  type TopList,
  type TopRow,
  type TrafficAction,
  SPARK_POINTS,
  TRAFFIC_ACTIONS,
  noCounts,
} from '../lib/firewall.ts'
import type { FirewallOp } from './control.ts'
import { sampleDefaultRules, setSampleDefaultRule, setSampleDefaultRules } from './default-rules-sample.ts'
import { annotateGroupMoves, applyGroupChange, tidyGroups } from '../lib/rule-groups.ts'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

/* ── the configuration ───────────────────────────────────────── */

type Stored = FwVersion & { config: FwConfig }
type State = { versions: Stored[]; live: string | null; staging: string | null; mitigations: Mitigations }

const states = new Map<string, State>()
const iso = (t: number) => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z')
const randomHex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('')
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T

const cond = (type: string, op: string, value?: string | string[] | number, extra: { key?: string; neg?: boolean } = {}) => ({ type, op, ...extra, ...(value !== undefined ? { value } : {}) })

function seedConfig(project: string): FwConfig {
  return {
    firewallEnabled: true,
    rules: [
      {
        id: 'rule_6b2e01',
        name: 'Block .env and .git probes',
        description: 'Scanners looking for secrets left in the build',
        active: true,
        conditionGroup: [{ conditions: [cond('path', 're', '/\\.(env|git)(/|$)')] }, { conditions: [cond('path', 'suf', '.php')] }],
        action: { mitigate: { action: 'deny', actionDuration: '1h' } },
      },
      {
        id: 'rule_9f03aa',
        name: 'Partner servers',
        active: true,
        conditionGroup: [{ conditions: [cond('header', 'ex', undefined, { key: 'x-partner-key' }), cond('ip_address', 'inc', ['192.0.2.0/24', '198.18.0.0/15'])] }],
        action: { mitigate: { action: 'bypass' } },
      },
      {
        id: 'rule_41c7d2',
        name: 'Login attempts',
        active: true,
        conditionGroup: [{ conditions: [cond('path', 'eq', '/api/login'), cond('method', 'eq', 'POST')] }],
        action: { mitigate: { action: 'rate_limit', actionDuration: '15m', rateLimit: { algo: 'fixed_window', window: 60, limit: 10, keys: ['ip'], action: 'deny' } } },
      },
      {
        id: 'rule_d5a810',
        name: 'API keys',
        description: '1,000 a minute for each key, in bursts',
        active: true,
        conditionGroup: [{ conditions: [cond('path', 'pre', '/api')] }],
        action: { mitigate: { action: 'rate_limit', rateLimit: { algo: 'token_bucket', window: 60, limit: 1000, keys: ['header:x-api-key'] } } },
      },
      {
        id: 'rule_77e4f9',
        name: 'Admin from outside the US',
        active: true,
        conditionGroup: [{ conditions: [cond('path', 'pre', '/admin'), cond('geo_country', 'eq', 'US', { neg: true })] }],
        action: { mitigate: { action: 'challenge', actionDuration: '5m' } },
      },
      {
        id: 'rule_2c90b4',
        name: 'Scrapers',
        active: true,
        conditionGroup: [{ conditions: [cond('user_agent', 'sub', 'python-requests')] }, { conditions: [cond('geo_as_number', 'inc', ['14061', '16276'])] }],
        action: { mitigate: { action: 'log' } },
      },
      {
        id: 'rule_e18c3f',
        name: 'Old docs',
        active: true,
        conditionGroup: [{ conditions: [cond('path', 'eq', '/v1/docs')] }],
        action: { mitigate: { action: 'redirect', redirect: { location: '/docs', permanent: true } } },
      },
    ],
    ips: [
      { id: 'ip_a03f19', hostname: '*', ip: '203.0.113.0/24', notes: 'Abuse report 42', action: 'deny' },
      { id: 'ip_5d71e2', hostname: '*', ip: '185.220.101.47', notes: 'Scanner, from the Blocked list', action: 'deny' },
      { id: 'ip_c8b604', hostname: `${project}.acme.dev`, ip: '198.51.100.23', notes: 'Watching', action: 'log' },
      { id: 'ip_0e4d5b', hostname: '*', ip: '192.0.2.10', notes: 'Office', action: 'bypass' },
    ],
  }
}

function stateOf(project: string): State {
  let s = states.get(project)
  if (s) return s
  const now = Date.now()
  const live = seedConfig(project)
  const v1: FwConfig = { ...clone(live), rules: live.rules.slice(0, 3), ips: live.ips.slice(0, 1) }
  const v2: FwConfig = { ...clone(live), rules: live.rules.slice(0, 5), ips: live.ips.slice(0, 2) }
  const v3: FwConfig = clone(live)
  v3.rules = v3.rules.filter((r) => r.id !== 'rule_e18c3f')
  const draft = clone(live)
  draft.rules.push({
    id: 'rule_3fa6c1',
    name: 'Headless browsers',
    active: true,
    conditionGroup: [{ conditions: [cond('user_agent', 'sub', 'HeadlessChrome')] }],
    action: { mitigate: { action: 'challenge' } },
  })
  draft.rules = draft.rules.map((r) => (r.id === 'rule_e18c3f' ? { ...r, active: false } : r))
  draft.ips = draft.ips.filter((x) => x.id !== 'ip_c8b604')
  const version = (id: string, config: FwConfig, created: number, note: string, published: number | null): Stored => ({
    id,
    count: config.rules.length + config.ips.length,
    created: iso(created),
    created_by: 'maya',
    note,
    published: published ? iso(published) : null,
    live: false,
    staging: false,
    config,
  })
  s = {
    versions: [
      version('v_d41f8a', draft, now - 38 * MIN, 'added rule "Headless browsers"; turned off rule "Old docs"; removed IP block 198.51.100.23', null),
      version('v_8c22e0', live, now - 2 * DAY - 3 * HOUR, 'added rule "Old docs"', now - 2 * DAY - 3 * HOUR),
      version('v_51b9d7', v3, now - 4 * DAY, 'added IP blocks 185.220.101.47, 198.51.100.23 and 192.0.2.10', now - 4 * DAY),
      version('v_2a7c43', v2, now - 6 * DAY, 'added rules "API keys" and "Admin from outside the US"', now - 6 * DAY),
      version('v_0f13b5', v1, now - 9 * DAY, 'set 3 rules and 1 IP block', now - 9 * DAY),
    ],
    live: 'v_8c22e0',
    staging: 'v_d41f8a',
    mitigations: {
      project,
      attack_mode: true,
      attack_mode_until: Math.floor((now + 3 * HOUR + 20 * MIN) / 1000),
      paused: false,
      paused_until: null,
      changed_by: 'maya',
      changed_at: iso(now - 2 * HOUR - 40 * MIN),
      system_bypass: [
        { id: 'sb_1a2b3c', source_ip: '198.51.100.0/24', domain: '*', note: 'Uptime monitor', added_by: 'maya', added_at: iso(now - 5 * DAY) },
        { id: 'sb_4d5e6f', source_ip: '198.51.100.238', domain: `${project}.acme.dev`, note: 'Partner’s nightly batch', added_by: 'maya', added_at: iso(now - 2 * DAY) },
      ],
    },
  }
  states.set(project, s)
  return s
}

const versionOf = (s: State, id: string | null | undefined) => (id ? s.versions.find((v) => v.id === id) : undefined)
const working = (s: State) => versionOf(s, s.staging) ?? versionOf(s, s.live)

function pick(s: State, which?: string) {
  if (!which) return working(s)
  if (which === 'live') return versionOf(s, s.live)
  if (which === 'staging') return versionOf(s, s.staging)
  const v = versionOf(s, which)
  if (!v) throw new Error(`there's no version ${which}`)
  return v
}

function describe(s: State) {
  return {
    live: s.live,
    staging: s.staging,
    versions: s.versions.map(({ config: _c, ...v }) => ({ ...v, live: v.id === s.live, staging: v.id === s.staging })),
  }
}

/** What changes from `a` to `b`, as the control function's `diff` says it. */
function diff(a: FwConfig, b: FwConfig): FwChange[] {
  const out: FwChange[] = []
  if (a.firewallEnabled !== b.firewallEnabled) out.push({ kind: 'firewall', change: b.firewallEnabled ? 'on' : 'off' })
  const entries = <T extends { id: string }>(kind: 'rule' | 'ip' | 'group', xs: T[], ys: T[], label: (x: T) => string) => {
    ys.forEach((y, i) => {
      const j = xs.findIndex((x) => x.id === y.id)
      if (j < 0) out.push({ kind, change: 'added', id: y.id, label: label(y), after: y })
      else if (JSON.stringify(xs[j]) !== JSON.stringify(y)) out.push({ kind, change: 'changed', id: y.id, label: label(y), before: xs[j], after: y })
      else if (i !== j && kind === 'rule') out.push({ kind, change: 'moved', id: y.id, label: label(y), from: j + 1, to: i + 1 })
    })
    for (const x of xs) if (!ys.some((y) => y.id === x.id)) out.push({ kind, change: 'removed', id: x.id, label: label(x), before: x })
  }
  entries('rule', a.rules, b.rules, (r) => r.name)
  entries('ip', a.ips, b.ips, (r) => `${r.ip} on ${r.hostname}`)
  entries('group', a.groups ?? [], b.groups ?? [], (g) => g.name)
  annotateGroupMoves(a, b, out)
  return out
}

/* The main checks the engine makes (crates/common/src/firewall.rs, `Firewall::new`). */

const TYPES = new Set([
  'host', 'path', 'raw_path', 'target_path', 'method', 'user_agent', 'header', 'query', 'cookie', 'ip_address', 'region', 'protocol', 'scheme', 'environment',
  'geo_continent', 'geo_country', 'geo_country_region', 'geo_city', 'geo_as_number', 'rate_limit_api_id', 'ja4_digest',
])
const OPS = new Set(['eq', 'neq', 'inc', 'ninc', 'pre', 'suf', 'sub', 're', 'ex', 'nex', 'gt', 'gte', 'lt', 'lte', 'list'])

function checkCidr(text: string) {
  const m = /^(\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f:]+)(?:\/(\d{1,3}))?$/i.exec(text.trim())
  const v4 = m && m[1].includes('.')
  const max = v4 ? 32 : 128
  if (!m || (v4 && m[1].split('.').some((o) => Number(o) > 255)) || (!v4 && !m[1].includes(':')) || (m[2] !== undefined && Number(m[2]) > max)) {
    throw new Error(`${JSON.stringify(text)} isn't an IP address or CIDR range`)
  }
}

function checkHost(text: string) {
  const t = text.trim().toLowerCase()
  if (t === '*') return
  const name = t.startsWith('*.') ? t.slice(2) : t
  if (!name || !name.split('.').every((l) => /^[a-z0-9-]{1,63}$/.test(l))) throw new Error(`host ${JSON.stringify(text)} isn't a domain name, \`*.\` and one, or \`*\``)
}

function checkDuration(d: string) {
  const m = /^(\d+)([smh])$/.exec(d.trim())
  const s = m ? Number(m[1]) * { s: 1, m: 60, h: 3600 }[m[2] as 's' | 'm' | 'h'] : NaN
  if (!(s >= 60 && s <= 3600)) throw new Error(`duration ${JSON.stringify(d)}: from 1 minute to 1 hour`)
}

function validate(c: FwConfig) {
  const ids = new Set<string>()
  if (c.rules.filter((r) => r.action?.mitigate?.action === 'rate_limit').length > 100) throw new Error('at most 100 rate-limit rules')
  c.rules.forEach((rule, i) => {
    const at = `rule ${i + 1} (${JSON.stringify(rule.name ?? '')})`
    if (ids.has(rule.id)) throw new Error(`${at}: id ${rule.id} is used twice`)
    ids.add(rule.id)
    if (!rule.name?.trim() || rule.name.length > LIMITS.name) throw new Error(`${at}: a name of 1-${LIMITS.name} characters`)
    if ((rule.description ?? '').length > LIMITS.description) throw new Error(`${at}: a description of at most ${LIMITS.description} characters`)
    if (!rule.conditionGroup?.length || rule.conditionGroup.length > LIMITS.groups) throw new Error(`${at}: 1-${LIMITS.groups} condition groups`)
    for (const g of rule.conditionGroup) {
      if (!g.conditions?.length || g.conditions.length > LIMITS.conditions) throw new Error(`${at}: 1-${LIMITS.conditions} conditions in each group`)
      for (const x of g.conditions) {
        if (!TYPES.has(x.type)) throw new Error(`${at}: unknown condition type ${JSON.stringify(x.type)}`)
        if (!OPS.has(x.op)) throw new Error(`${at}: unknown operator ${JSON.stringify(x.op)}`)
        if (['header', 'query', 'cookie'].includes(x.type) && !x.key?.trim()) throw new Error(`${at}: a ${x.type} condition needs a key (its name)`)
        if (x.op === 'list' && x.type !== 'ip_address') throw new Error(`${at}: op list is for ip_address conditions`)
        if (x.op === 'list' && !c.lists?.[String(x.value)]) throw new Error(`${at}: there's no list ${JSON.stringify(x.value)}`)
        if (!['ex', 'nex'].includes(x.op) && (x.value === undefined || x.value === '')) throw new Error(`${at}: ${x.type} ${x.op} needs a value`)
        if (['inc', 'ninc'].includes(x.op) && Array.isArray(x.value) && (x.value.length === 0 || x.value.length > LIMITS.values)) throw new Error(`${at}: ${x.type} ${x.op} takes 1-${LIMITS.values} values`)
        if (['gt', 'gte', 'lt', 'lte'].includes(x.op) && !Number.isFinite(Number(x.value))) throw new Error(`${at}: ${x.type} ${x.op} needs a number, not ${JSON.stringify(x.value)}`)
        if (x.type === 'ip_address' && ['eq', 'neq', 'inc', 'ninc'].includes(x.op)) for (const v of Array.isArray(x.value) ? x.value : [String(x.value)]) checkCidr(v)
        if (x.op === 're') {
          try {
            new RegExp(String(x.value))
          } catch (e) {
            throw new Error(`${at}: pattern ${JSON.stringify(x.value)}: ${(e as Error).message}`)
          }
        }
      }
    }
    const m = rule.action?.mitigate
    if (!m) throw new Error(`${at}: no action`)
    if (m.actionDuration) {
      checkDuration(m.actionDuration)
      if (!['deny', 'challenge', 'rate_limit'].includes(m.action)) throw new Error(`${at}: a persistent action (actionDuration) goes with deny, challenge or rate_limit`)
    }
    if (m.action === 'redirect') {
      const loc = m.redirect?.location?.trim() ?? ''
      if (!loc) throw new Error(`${at}: a redirect needs redirect.location`)
      if (!loc.startsWith('/') && !/^https?:\/\//.test(loc)) throw new Error(`${at}: redirect location ${JSON.stringify(loc)} must be a path (/blocked) or an http(s) URL`)
    }
    if (m.action === 'rate_limit') {
      const rl = m.rateLimit
      if (!rl) throw new Error(`${at}: a rate_limit rule needs rateLimit (algo, window, limit, keys)`)
      if (!(rl.window >= LIMITS.minWindow && rl.window <= LIMITS.maxWindow)) throw new Error(`${at}: a rate-limit window of ${LIMITS.minWindow}-${LIMITS.maxWindow} seconds`)
      if (!(rl.limit >= 1 && rl.limit <= LIMITS.maxLimit)) throw new Error(`${at}: a rate limit of 1-${LIMITS.maxLimit} requests`)
      if (!rl.keys?.length || rl.keys.length > 8) throw new Error(`${at}: 1-8 rate-limit keys (ip counts each address)`)
      for (const k of rl.keys) {
        const named = /^(header|cookie|query):(.*)$/.exec(k)
        if (named ? !named[2].trim() : !['ip', 'ja4', 'user_agent', 'user-agent', 'asn', 'path', 'host', 'country'].includes(k)) {
          throw new Error(`${at}: rate-limit key ${JSON.stringify(k)}: use ip, ja4, header:<name>, user_agent, asn, cookie:<name>, query:<name>, path, host or country`)
        }
      }
      if (rl.action === 'log' && m.actionDuration) throw new Error(`${at}: a rate limit that only logs can't hold a client (actionDuration)`)
    }
  })
  c.ips.forEach((x, i) => {
    const at = `IP block ${i + 1} (${x.ip})`
    if (ids.has(x.id)) throw new Error(`${at}: id ${x.id} is used twice`)
    ids.add(x.id)
    if ((x.notes ?? '').length > LIMITS.notes) throw new Error(`${at}: notes of at most ${LIMITS.notes} characters`)
    checkCidr(x.ip)
    checkHost(x.hostname)
    if (!['deny', 'challenge', 'log', 'bypass'].includes(x.action)) throw new Error(`${at}: unknown action ${JSON.stringify(x.action)}`)
  })
}

function find<T>(list: T[], id: string, key: (x: T) => [string, string], what: string) {
  const at = list.findIndex((x) => key(x)[0] === id)
  const by = at >= 0 ? at : list.findIndex((x) => key(x)[1] === id)
  if (by < 0) throw new Error(`there's no ${what} ${id}`)
  return by
}

/** One change, as the control function applies it; a few words saying what it did. */
function apply(c: FwConfig, change: { action: string; id?: string; value?: unknown }): string {
  const id = () => {
    if (!change.id) throw new Error(`${change.action} needs the id of what it changes`)
    return change.id
  }
  const ruleKey = (r: FwRule): [string, string] => [r.id, r.name]
  const ipKey = (r: IpBlock): [string, string] => [r.id, r.ip]
  const grouped = applyGroupChange(c, change, () => `group_${randomHex(6)}`)
  if (grouped !== undefined) return grouped
  switch (change.action) {
    case 'firewallEnabled':
      if (typeof change.value !== 'boolean') throw new Error('firewallEnabled takes true or false')
      c.firewallEnabled = change.value
      return `custom rules ${change.value ? 'on' : 'off'}`
    case 'rules.insert': {
      const rule = { active: true, ...(change.value as Partial<FwRule>), id: '' } as FwRule
      c.rules.push(rule)
      return `added rule ${JSON.stringify(rule.name)}`
    }
    case 'rules.update': {
      const at = find(c.rules, id(), ruleKey, 'rule')
      const rule = { active: true, ...(change.value as Partial<FwRule>), id: c.rules[at].id } as FwRule
      // Its group changes with rules.group alone.
      if (c.rules[at].group) rule.group = c.rules[at].group
      else delete rule.group
      c.rules[at] = rule
      return `changed rule ${JSON.stringify(rule.name)}`
    }
    case 'rules.remove': {
      const at = find(c.rules, id(), ruleKey, 'rule')
      return `removed rule ${JSON.stringify(c.rules.splice(at, 1)[0].name)}`
    }
    case 'rules.priority': {
      const at = find(c.rules, id(), ruleKey, 'rule')
      if (typeof change.value !== 'number' || change.value < 0) throw new Error("rules.priority takes the rule's new position, from 0")
      const [rule] = c.rules.splice(at, 1)
      const to = Math.min(change.value, c.rules.length)
      c.rules.splice(to, 0, rule)
      return `moved rule ${JSON.stringify(rule.name)} to ${to + 1}`
    }
    case 'rules.active': {
      const at = find(c.rules, id(), ruleKey, 'rule')
      if (typeof change.value !== 'boolean') throw new Error('rules.active takes true or false')
      c.rules[at].active = change.value
      return `${change.value ? 'turned on' : 'turned off'} rule ${JSON.stringify(c.rules[at].name)}`
    }
    case 'ip.insert': {
      const entry = { ...(change.value as IpBlock), id: '' }
      c.ips.push(entry)
      return `${entry.action} ${entry.ip} on ${entry.hostname}`
    }
    case 'ip.update': {
      const at = find(c.ips, id(), ipKey, 'IP block')
      const entry = { ...(change.value as IpBlock), id: c.ips[at].id }
      c.ips[at] = entry
      return `changed IP block ${entry.ip}`
    }
    case 'ip.remove': {
      const at = find(c.ips, id(), ipKey, 'IP block')
      return `removed IP block ${c.ips.splice(at, 1)[0].ip}`
    }
    case 'lists.set':
      c.lists = { ...c.lists, [id()]: change.value as string[] }
      return `list ${id()}: ${(change.value as string[]).length} addresses`
    case 'lists.remove': {
      const name = id()
      if (!c.lists?.[name]) throw new Error(`there's no list ${name}`)
      delete c.lists[name]
      return `removed list ${name}`
    }
    default:
      throw new Error(`unknown change ${JSON.stringify(change.action)}`)
  }
}

function stage(s: State, config: FwConfig, actor: string, note: string) {
  for (const r of config.rules) if (!r.id) r.id = `rule_${randomHex(6)}`
  for (const x of config.ips) if (!x.id) x.id = `ip_${randomHex(6)}`
  tidyGroups(config, () => `group_${randomHex(6)}`)
  validate(config)
  const v: Stored = { id: `v_${randomHex(6)}`, count: config.rules.length + config.ips.length, created: iso(Date.now()), created_by: actor, note, published: null, live: false, staging: false, config }
  s.versions.unshift(v)
  s.staging = v.id
  s.versions = s.versions.filter((x, i) => i < 50 || x.id === s.live || x.id === s.staging)
  return { staging: v.id, config }
}

function publish(s: State, project: string, which?: string) {
  const v = which ? pick(s, which) : versionOf(s, s.staging)
  if (!v) throw new Error(which ? 'no such version' : "there's no draft: nothing to publish")
  s.live = v.id
  if (s.staging === v.id) s.staging = null
  v.published = iso(Date.now())
  return { project, live: v.id, rules: v.config.rules.length, ips: v.config.ips.length, regions: ['us-east-1', 'us-west-1'] }
}

/** What a request would get, judged roughly as the engine does: enough to try the tester. */
function test(config: FwConfig, o: Extract<FirewallOp, { op: 'test' }>) {
  let url: URL
  try {
    url = new URL(o.url, 'https://sample.forkrail.com')
  } catch {
    throw new Error(`${o.url} isn't a URL or a path`)
  }
  const headers = Object.fromEntries(Object.entries(o.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]))
  const ip = o.ip ?? '192.0.2.1'
  const inRange = (cidr: string) => {
    const [base, len] = cidr.split('/')
    if (!len) return base === ip
    const toN = (a: string) => a.split('.').reduce((n, o) => n * 256 + Number(o), 0)
    if (!base.includes('.') || !ip.includes('.')) return false
    const mask = Number(len) === 0 ? 0 : 2 ** 32 - 2 ** (32 - Number(len))
    return (toN(base) & mask) >>> 0 === (toN(ip) & mask) >>> 0
  }
  const field = (x: { type: string; key?: string }): string | undefined => {
    switch (x.type) {
      case 'path':
      case 'raw_path':
      case 'target_path':
        return url.pathname.replace(/\/+$/, '') || '/'
      case 'host':
        return url.hostname
      case 'method':
        return o.method ?? 'GET'
      case 'user_agent':
        return headers['user-agent'] ?? ''
      case 'header':
        return headers[x.key?.toLowerCase() ?? '']
      case 'query':
        return url.searchParams.get(x.key ?? '') ?? undefined
      case 'geo_country':
        return o.country
      case 'geo_as_number':
        return o.asn != null ? String(o.asn) : undefined
      case 'environment':
        return o.environment ?? 'production'
      case 'scheme':
        return 'https'
      case 'protocol':
        return 'HTTP/2.0'
      default:
        return undefined
    }
  }
  const holds = (x: FwRule['conditionGroup'][number]['conditions'][number]) => {
    const vals = (Array.isArray(x.value) ? x.value : [String(x.value ?? '')]).map((v) => v.toLowerCase())
    let r: boolean
    if (x.type === 'ip_address') r = vals.some(inRange)
    else {
      const v = field(x)?.toLowerCase()
      const op = x.op.replace(/^n(eq|inc|ex)$/, '$1')
      if (op === 'ex') r = v !== undefined
      else if (v === undefined) r = false
      else if (op === 'eq' || op === 'inc') r = vals.includes(v)
      else if (op === 'pre') r = v.startsWith(vals[0])
      else if (op === 'suf') r = v.endsWith(vals[0])
      else if (op === 'sub') r = v.includes(vals[0])
      else if (op === 're') r = new RegExp(String(x.value), 'i').test(v)
      else if (op === 'gt') r = Number(v) > Number(x.value)
      else if (op === 'gte') r = Number(v) >= Number(x.value)
      else if (op === 'lt') r = Number(v) < Number(x.value)
      else if (op === 'lte') r = Number(v) <= Number(x.value)
      else r = false
    }
    const negated = /^n(eq|inc|ex)$/.test(x.op) ? !x.neg : !!x.neg
    return negated ? !r : r
  }
  const counted: { rule: string; name: string | null; limit: number; window_s: number }[] = []
  const answer = (action: string, rule: string | null, name: string | null, a: Record<string, unknown>) => ({ action, rule, name, answer: a, counted })
  const holdS = (d?: string) => (d ? Number(d.slice(0, -1)) * { s: 1, m: 60, h: 3600 }[d.slice(-1) as 's' | 'm' | 'h'] : null)
  for (const x of config.ips) {
    if (!inRange(x.ip)) continue
    if (x.action === 'deny') return answer('deny', x.id, `IP block ${x.ip}`, { status: 403, hold_s: null })
    if (x.action === 'challenge') return answer('challenge', x.id, `IP block ${x.ip}`, { status: 403, challenge: true, hold_s: null })
    if (x.action === 'bypass') return answer('bypass', x.id, `IP block ${x.ip}`, { status: null })
    break
  }
  if (!config.firewallEnabled) return answer('allow', null, null, { status: null })
  let logged: FwRule | null = null
  for (const rule of config.rules) {
    if (!rule.active || !rule.conditionGroup.some((g) => g.conditions.every(holds))) continue
    const m = rule.action.mitigate
    switch (m.action) {
      case 'deny':
        return answer('deny', rule.id, rule.name, { status: 403, hold_s: holdS(m.actionDuration) })
      case 'challenge':
        return answer('challenge', rule.id, rule.name, { status: 403, challenge: true, hold_s: holdS(m.actionDuration) })
      case 'redirect':
        return answer('redirect', rule.id, rule.name, { status: m.redirect?.permanent ? 301 : 307, location: m.redirect?.location })
      case 'bypass':
        return answer('bypass', rule.id, rule.name, { status: null })
      case 'rate_limit':
        if (m.rateLimit) counted.push({ rule: rule.id, name: rule.name, limit: m.rateLimit.limit, window_s: m.rateLimit.window })
        break
      case 'log':
        logged = rule
        break
    }
  }
  return logged ? answer('log', logged.id, logged.name, { status: null }) : answer('allow', null, null, { status: null })
}

/** One op, as the control function answers it. */
export async function firewallSample(project: string | null, op: FirewallOp, actor: string): Promise<{ ok: true; result: unknown } | { ok: false; error: string }> {
  try {
    if (!project && op.op === 'limits') return { ok: true, result: { project: null, limits: setLimits(op, actor) } }
    if (!project && op.op === 'mitigations') return { ok: true, result: { project: null, limits: limitsView() } }
    if (!project) throw new Error('name a project')
    return { ok: true, result: run(project, op, actor) }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

function run(project: string, op: FirewallOp, actor: string): unknown {
  const s = stateOf(project)
  const now = Date.now()
  const m = s.mitigations
  if (m.attack_mode_until && m.attack_mode_until * 1000 <= now) Object.assign(m, { attack_mode: false, attack_mode_until: null })
  switch (op.op) {
    case 'get': {
      const v = pick(s, op.version)
      const live = versionOf(s, s.live)?.config ?? { firewallEnabled: true, rules: [], ips: [] }
      const draft = versionOf(s, s.staging)?.config
      return { project, version: v?.id ?? null, live: s.live, staging: s.staging, config: clone(v?.config ?? live), pending: draft ? diff(live, draft) : [] }
    }
    case 'versions':
      return describe(s)
    case 'change': {
      const config = clone(working(s)?.config ?? { firewallEnabled: true, rules: [], ips: [] })
      const notes = op.changes.map((c) => apply(config, c))
      return stage(s, config, actor, notes.join('; '))
    }
    case 'replace': {
      const config = clone(op.config) as FwConfig
      return stage(s, { firewallEnabled: config.firewallEnabled ?? true, rules: config.rules ?? [], ips: config.ips ?? [], lists: config.lists, groups: config.groups }, actor, `set ${config.rules?.length ?? 0} rules and ${config.ips?.length ?? 0} IP blocks`)
    }
    case 'diff': {
      const from = op.from ? pick(s, op.from) : versionOf(s, s.live)
      const to = op.to ? pick(s, op.to) : (versionOf(s, s.staging) ?? from)
      const empty: FwConfig = { firewallEnabled: true, rules: [], ips: [] }
      return { from: from?.id ?? null, to: to?.id ?? null, changes: diff(from?.config ?? empty, to?.config ?? empty) }
    }
    case 'publish':
      return publish(s, project, op.version)
    case 'restore':
      return publish(s, project, op.version)
    case 'discard':
      s.staging = null
      return { project, live: s.live }
    case 'test':
      return test(pick(s, op.version)?.config ?? { firewallEnabled: true, rules: [], ips: [] }, op)
    case 'mitigations':
      return { ...clone(m), limits: projectLimitsView(project), default_rules: sampleDefaultRules(project) }
    case 'default_rules':
      return { ...clone(m), limits: projectLimitsView(project), default_rules: setSampleDefaultRules(project, op.on, actor) }
    case 'default_rule':
      return { ...clone(m), limits: projectLimitsView(project), default_rules: setSampleDefaultRule(project, op.id, op.on, actor) }
    case 'attack_mode':
      if (op.off) Object.assign(m, { attack_mode: false, attack_mode_until: null })
      else {
        const hours = { '1h': 1, '6h': 6, '24h': 24 }[op.duration ?? '1h']
        if (!hours) throw new Error(`attack mode lasts 1h, 6h or 24h, not ${JSON.stringify(op.duration)}`)
        Object.assign(m, { attack_mode: true, attack_mode_until: Math.floor((now + hours * HOUR) / 1000) })
      }
      Object.assign(m, { changed_by: actor, changed_at: iso(now) })
      return clone(m)
    case 'system_bypass_add': {
      checkCidr(op.source_ip)
      const domain = (op.domain ?? '*').trim().toLowerCase() || '*'
      checkHost(domain)
      if (domain !== '*' && !domain.endsWith(`${project}.acme.dev`) && !domain.endsWith(`${project}.forkrail.com`)) throw new Error(`${domain} isn't one of ${project}'s hosts`)
      const source = op.source_ip.trim().replace(/\/(32|128)$/, '')
      if (m.system_bypass.some((b) => b.source_ip === source && b.domain === domain)) throw new Error(`${source} is already left alone on ${domain}`)
      if (m.system_bypass.length >= 100) throw new Error(`project ${project} has 100 system bypasses already: remove one first`)
      m.system_bypass.push({ id: `sb_${randomHex(6)}`, source_ip: source, domain, note: op.note ?? '', added_by: actor, added_at: iso(now) })
      return clone(m)
    }
    case 'system_bypass_remove': {
      const before = m.system_bypass.length
      m.system_bypass = m.system_bypass.filter((b) => b.id !== op.id && b.source_ip !== op.id)
      if (m.system_bypass.length === before) throw new Error(`there's no system bypass ${op.id}`)
      return clone(m)
    }
    case 'pause':
    case 'resume':
      throw new Error('the system mitigations are paused for the whole install: use --install')
    case 'limits':
      return { ...clone(m), limits: setProjectLimits(project, op), default_rules: sampleDefaultRules(project) }
  }
}

/* ── the install's limits, as the control function keeps them ── */

const SHIELD_DEFAULTS = { connections: 256, requests: 5_000, block_s: 600 }
let installLimits: Partial<typeof SHIELD_DEFAULTS> = {}

function limitsView(): ShieldLimits {
  const v = { ...SHIELD_DEFAULTS, ...installLimits }
  return { ...v, window_s: 10, defaults: { ...SHIELD_DEFAULTS }, custom: Object.keys(installLimits).length > 0 }
}

function setLimits(op: Extract<FirewallOp, { op: 'limits' }>, _actor: string): ShieldLimits {
  const next: Partial<typeof SHIELD_DEFAULTS> = op.reset ? {} : { ...installLimits }
  for (const k of ['connections', 'requests', 'block_s'] as const) {
    const v = op[k]
    if (v === undefined) continue
    const [lo, hi] = SHIELD_RANGES[k]
    if (v < lo || v > hi) throw new Error(`${k}: from ${lo} to ${hi}, not ${v}`)
    if (v === SHIELD_DEFAULTS[k]) delete next[k]
    else next[k] = v
  }
  installLimits = next
  return limitsView()
}

/* ── a project's own limits, in place of the install's ───────── */

/** The most a project may set (crates/common/src/routes.rs `PROJECT_SHIELD_MAX`). */
const PROJECT_MAX = { connections: 4_096, requests: 200_000 }
const projectLimits = new Map<string, Partial<typeof SHIELD_DEFAULTS>>()

function projectLimitsView(project: string): ShieldLimits {
  const install = { ...SHIELD_DEFAULTS, ...installLimits }
  const own = projectLimits.get(project) ?? {}
  return { ...install, ...own, window_s: 10, defaults: install, custom: Object.keys(own).length > 0, project, max: { ...PROJECT_MAX } }
}

function setProjectLimits(project: string, op: Extract<FirewallOp, { op: 'limits' }>): ShieldLimits {
  const next: Partial<typeof SHIELD_DEFAULTS> = op.reset ? {} : { ...(projectLimits.get(project) ?? {}) }
  for (const k of ['connections', 'requests', 'block_s'] as const) {
    const v = op[k]
    if (v === undefined) continue
    const [lo, hi] = k === 'block_s' ? SHIELD_RANGES.block_s : [SHIELD_RANGES[k][0], PROJECT_MAX[k]]
    if (v < lo || v > hi) throw new Error(`a project's own limits are at most ${PROJECT_MAX.connections} connections and ${PROJECT_MAX.requests} requests per address in 10 seconds`)
    next[k] = v
  }
  if (Object.keys(next).length) projectLimits.set(project, next)
  else projectLimits.delete(project)
  return projectLimitsView(project)
}

/* ── made-up traffic ─────────────────────────────────────────── */

type Client = { ip: string; country: string; asn: number; asOrg: string; agent: string; ja4: string }
type Row = Client & { id: string; t: number; host: string; method: string; path: string; action: TrafficAction; rule: string; status: number; totalMs: number; w: number }

const JA4 = {
  chrome: 't13d1516h2_8daaf6152771_02713d6af862',
  firefox: 't13d1715h2_5b57614c22b0_3d5424432f57',
  safari: 't13d2014h2_a09f3c656075_14788d8d241b',
  python: 't13d1812h1_85036bcba153_b26ce05bbdd6',
  go: 't13d1011h2_61a7ad8aa9b6_3a8073edd8ef',
  okhttp: 't13d4311h2_2ffd7e6e4a8f_dc5e4f9a2d3b',
  node: 't13d1312h2_c866b44c5a26_e7f3e6bbbcbe',
  zgrab: 't13d301000_1d37bd780c83_d339722ba4af',
  headless: 't13d1516h2_8daaf6152771_b1ff8ab2d16f',
}

const NETWORKS: [string, number, string, number][] = [
  ['US', 14618, 'Amazon.com, Inc.', 30],
  ['US', 7922, 'Comcast Cable Communications', 10],
  ['GB', 2856, 'British Telecommunications PLC', 8],
  ['IN', 55836, 'Reliance Jio Infocomm', 6],
  ['DE', 24940, 'Hetzner Online GmbH', 6],
  ['CA', 812, 'Rogers Communications', 5],
  ['AU', 1221, 'Telstra Limited', 4],
  ['NL', 14061, 'DigitalOcean, LLC', 4],
  ['SG', 15169, 'Google LLC', 3],
  ['FR', 16276, 'OVH SAS', 3],
  ['AE', 5384, 'Emirates Telecommunications', 2],
  ['BR', 28573, 'Claro S.A.', 2],
]

const AGENTS: [string, string][] = [
  ['PostmanRuntime/7.43.0', JA4.node],
  ['python-requests/2.32.3', JA4.python],
  ['axios/1.7.9', JA4.node],
  ['node-fetch/3.3.2', JA4.node],
  ['Go-http-client/2.0', JA4.go],
  ['okhttp/4.12.0', JA4.okhttp],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', JA4.chrome],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0', JA4.firefox],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', JA4.safari],
]

const PATHS = ['/v1/search', '/v1/listings/4821', '/v1/listings/lookup', '/v1/autocomplete', '/v1/agents/1093', '/v1/agents/search', '/docs', '/login']

const populations = new Map<string, Client[]>()

/** Thirty steady clients per project, the same every time. */
function population(project: string): Client[] {
  const kept = populations.get(project)
  if (kept) return kept
  const r = rng(`fw-pop:${project}`)
  const total = NETWORKS.reduce((a, n) => a + n[3], 0)
  const list = Array.from({ length: 30 }, () => {
    let x = r() * total
    const net = NETWORKS.find((n) => (x -= n[3]) <= 0) ?? NETWORKS[0]
    // Scripts that announce themselves are the scrapers' (below), not the steady callers'.
    const callers = AGENTS.filter(([a]) => !a.startsWith('python-requests'))
    const [agent, ja4] = callers[Math.floor(r() * callers.length)]
    return { ip: `${Math.floor(r() * 200) + 20}.${Math.floor(r() * 255)}.${Math.floor(r() * 255)}.${Math.floor(r() * 254) + 1}`, country: net[0], asn: net[1], asOrg: net[2], agent, ja4 }
  })
  populations.set(project, list)
  return list
}

const SCANNER: Client = { ip: '185.220.101.47', country: 'DE', asn: 205100, asOrg: 'F3 Netze e.V.', agent: 'Mozilla/5.0 zgrab/0.x', ja4: JA4.zgrab }
const SCRAPER: Client = { ip: '45.134.26.19', country: 'NL', asn: 49981, asOrg: 'WorldStream B.V.', agent: 'python-requests/2.31.0', ja4: JA4.python }
const CLOUD_BOT: Client = { ip: '164.92.70.11', country: 'DE', asn: 14061, asOrg: 'DigitalOcean, LLC', agent: 'python-requests/2.32.3', ja4: JA4.python }
const BRUTE: Client = { ip: '91.240.118.5', country: 'RU', asn: 49505, asOrg: 'JSC Selectel', agent: 'okhttp/4.9.0', ja4: JA4.okhttp }
const PARTNER: Client = { ip: '192.0.2.44', country: 'US', asn: 64496, asOrg: 'Example Partner Inc.', agent: 'partner-sync/2.1', ja4: JA4.go }
const ABUSE = (r: () => number): Client => ({ ip: `203.0.113.${Math.floor(r() * 254) + 1}`, country: 'US', asn: 64500, asOrg: 'Documentation Networks', agent: 'curl/8.7.1', ja4: JA4.go })

const diurnal = (t: number) => {
  const h = new Date(t).getUTCHours() + new Date(t).getUTCMinutes() / 60
  return 0.6 + 0.4 * Math.sin(((h - 11) / 24) * 2 * Math.PI)
}

const STATUS: Record<TrafficAction, number> = { allowed: 200, log: 200, bypass: 200, redirect: 301, challenge: 403, rate_limit: 429, deny: 403, held: 403 }

const minutes = new Map<string, Row[]>()

/** One minute of a project's public traffic, the same every time it's asked for. */
function minuteRows(project: string, m: number): Row[] {
  const key = `${project}:${m}`
  const kept = minutes.get(key)
  if (kept) return kept
  const r = rng(`fw:${project}:${m}`)
  const pop = population(project)
  const hosts = [`${project}.acme.dev`, `${project}.forkrail.com`]
  const rows: Row[] = []
  const hour = Math.floor(m / HOUR)
  const add = (c: Client, action: TrafficAction, rule: string, path: string, w = 1, method = 'GET') => {
    rows.push({
      ...c,
      id: `${hash(`${key}:${rows.length}`).toString(16).padStart(8, '0')}${Math.floor(r() * 0xffff).toString(16).padStart(4, '0')}`,
      t: m + Math.floor(r() * MIN),
      host: hosts[r() < 0.82 ? 0 : 1],
      method,
      path,
      action,
      rule,
      status: action === 'allowed' && r() < 0.03 ? (r() < 0.8 ? 404 : 500) : action === 'held' && rule === 'rule_41c7d2' ? 429 : STATUS[action],
      totalMs: action === 'allowed' || action === 'log' || action === 'bypass' ? Math.round(120 + r() * 900) : Math.round(r() * 3) + 1,
      w,
    })
  }
  const base = 16 + (hash(project) % 24)
  // Steady clients, a few rows a minute each standing for several requests.
  for (let i = 0; i < 4; i++) {
    const c = pop[Math.floor(r() * pop.length)]
    const path = PATHS[Math.floor(r() * (PATHS.length - 1))]
    const w = Math.max(1, Math.round((base * diurnal(m) * (0.8 + r() * 0.4)) / 4))
    if (c.asn === 14061 || c.asn === 16276 || c.agent.startsWith('python-requests')) add(c, 'log', 'rule_2c90b4', path, w)
    else add(c, 'allowed', '', path, w)
  }
  // A cloud box scraping, logged by "Scrapers".
  if (r() < 0.6) add(CLOUD_BOT, 'log', 'rule_2c90b4', PATHS[Math.floor(r() * 3)], 1 + Math.floor(r() * 3))
  // Partners skip the rules after theirs.
  if (r() < 0.35) add(PARTNER, 'bypass', 'rule_9f03aa', '/api/search', 1 + Math.floor(r() * 2))
  // Old links to the docs.
  if (r() < 0.12) add(pop[Math.floor(r() * pop.length)], 'redirect', 'rule_e18c3f', '/v1/docs')
  // Admin pages from abroad get the challenge.
  if (r() < 0.1) add(pop.find((c) => c.country !== 'US') ?? pop[0], 'challenge', 'rule_77e4f9', '/admin/users')
  // A documentation range, blocked by an IP block.
  if (r() < 0.25) add(ABUSE(r), 'deny', 'ip_a03f19', PATHS[Math.floor(r() * 3)])
  // The scanner: denied by the probe rule in bursts, then held for the hour; blocked by address for the last day.
  const scanning = hash(`scan:${project}:${hour}`) % 7 === 0
  if (m > Date.now() - DAY) {
    if (r() < 0.5) add(SCANNER, 'deny', 'ip_5d71e2', ['/.env', '/.git/config', '/wp-login.php', '/backup.sql'][Math.floor(r() * 4)])
  } else if (scanning) {
    for (let i = 0, n = 2 + Math.floor(r() * 5); i < n; i++) add(SCANNER, i === 0 ? 'deny' : 'held', 'rule_6b2e01', ['/.env', '/.git/config', '/wp-login.php', '/config.php'][Math.floor(r() * 4)])
  }
  // A scraper over its API key's limit, in some hours.
  if (hash(`scrape:${project}:${hour}`) % 5 === 0) {
    for (let i = 0, n = 4 + Math.floor(r() * 10); i < n; i++) add(SCRAPER, 'rate_limit', 'rule_d5a810', '/api/search')
    add(SCRAPER, 'log', 'rule_2c90b4', '/api/search', 3)
  }
  // Someone guessing passwords, once a day for half an hour: limited, then held.
  const day = Math.floor(m / DAY)
  const bruteAt = day * DAY + (hash(`brute:${project}:${day}`) % 23) * HOUR
  if (m >= bruteAt && m < bruteAt + 30 * MIN) {
    const held = m >= bruteAt + 3 * MIN
    for (let i = 0, n = 3 + Math.floor(r() * 6); i < n; i++) add(BRUTE, held ? 'held' : 'rate_limit', 'rule_41c7d2', '/api/login', 1, 'POST')
  }
  // Attack mode: every visitor without a pass gets the challenge.
  const attack = stateOf(project).mitigations
  const since = attack.changed_at ? Date.parse(attack.changed_at) : 0
  if (attack.attack_mode && m >= since && m <= Date.now()) {
    for (let i = 0, n = 3 + Math.floor(r() * 5); i < n; i++) {
      const c = r() < 0.5 ? pop[Math.floor(r() * pop.length)] : { ...pop[Math.floor(r() * pop.length)], ip: `${Math.floor(r() * 200) + 20}.${Math.floor(r() * 255)}.${Math.floor(r() * 255)}.${Math.floor(r() * 254) + 1}`, agent: AGENTS[6][0], ja4: JA4.headless }
      add(c, 'challenge', 'attack_mode', PATHS[Math.floor(r() * PATHS.length)])
    }
  }
  rows.sort((a, b) => a.t - b.t)
  if (minutes.size > 40_000) minutes.clear()
  minutes.set(key, rows)
  return rows
}

function rowsIn(project: string, from: number, to: number): Row[] {
  const end = Math.min(to, Date.now())
  const out: Row[] = []
  for (let m = Math.floor(from / MIN) * MIN; m < end; m += MIN) for (const row of minuteRows(project, m)) if (row.t > from && row.t <= end) out.push(row)
  return out
}

const DIM: Record<Dimension, (r: Row) => string> = {
  ip: (r) => r.ip,
  ja4: (r) => r.ja4,
  asn: (r) => String(r.asn),
  country: (r) => r.country,
  path: (r) => r.path,
  agent: (r) => r.agent,
  host: (r) => r.host,
  rule: (r) => r.rule,
}

function bucketed(rows: Row[], w: { from: number; to: number; bucketMs: number }): ActionBucket[] {
  const out = Array.from({ length: Math.ceil((w.to - w.from) / w.bucketMs) }, (_, i) => ({ t: w.from + i * w.bucketMs, counts: noCounts() }))
  for (const r of rows) {
    const b = out[Math.floor((r.t - w.from) / w.bucketMs)]
    if (b) b.counts[r.action] += r.w
  }
  return out
}

function totalsOf(rows: Row[]) {
  const totals = noCounts()
  const clients = new Set<string>()
  for (const r of rows) {
    totals[r.action] += r.w
    clients.add(r.ip)
  }
  return { totals, clients: clients.size }
}

function topOf(rows: Row[], dim: Dimension, limit: number, w: { from: number; to: number }): TopRow[] {
  const step = Math.max(1, Math.ceil((w.to - w.from) / SPARK_POINTS))
  const by = new Map<string, { requests: number; clients: Set<string>; actions: ActionCounts; label?: string; spark: number[] }>()
  for (const r of rows) {
    const v = DIM[dim](r)
    if (!v || (dim === 'asn' && v === '0')) continue
    const e = by.get(v) ?? { requests: 0, clients: new Set<string>(), actions: noCounts(), label: dim === 'asn' ? r.asOrg : undefined, spark: Array<number>(SPARK_POINTS).fill(0) }
    e.requests += r.w
    e.clients.add(r.ip)
    e.actions[r.action] += r.w
    const i = Math.floor((r.t - w.from) / step)
    if (i >= 0 && i < SPARK_POINTS) e.spark[i] += r.w
    by.set(v, e)
  }
  return [...by.entries()]
    .sort((a, b) => b[1].requests - a[1].requests || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([value, e]) => ({ value, ...(e.label ? { label: e.label } : {}), requests: e.requests, clients: e.clients.size, actions: e.actions, spark: e.spark }))
}

export function sampleOverview(project: string, w: { from: number; to: number; bucketMs: number }): FwOverview {
  const rows = rowsIn(project, w.from, w.to)
  const rules = new Map<string, { rule: string; action: TrafficAction; requests: number; clients: Set<string> }>()
  for (const r of rows) {
    if (!r.rule) continue
    const k = `${r.rule}|${r.action}`
    const e = rules.get(k) ?? { rule: r.rule, action: r.action, requests: 0, clients: new Set<string>() }
    e.requests += r.w
    e.clients.add(r.ip)
    rules.set(k, e)
  }
  return {
    ...w,
    ...totalsOf(rows),
    buckets: bucketed(rows, w),
    rules: [...rules.values()].sort((a, b) => b.requests - a.requests).map((e) => ({ rule: e.rule, action: e.action, requests: e.requests, clients: e.clients.size })),
  }
}

export function sampleTop(project: string, w: { from: number; to: number }, dim: Dimension, actions: TrafficAction[] | undefined, limit: number): TopList {
  const only = actions?.length && actions.length < TRAFFIC_ACTIONS.length ? new Set(actions) : null
  const rows = rowsIn(project, w.from, w.to).filter((r) => !only || only.has(r.action))
  const counted = rows.filter((r) => DIM[dim](r) && !(dim === 'asn' && r.asn === 0))
  return { total: counted.reduce((a, r) => a + r.w, 0), rows: topOf(counted, dim, limit, w) }
}

export function sampleInspect(project: string, w: { from: number; to: number; bucketMs: number }, dim: Dimension, value: string, by: Dimension): FwInspect {
  const rows = rowsIn(project, w.from, w.to).filter((r) => DIM[dim](r) === value)
  return { ...w, ...totalsOf(rows), buckets: bucketed(rows, w), breakdown: topOf(rows, by, 12, w) }
}

export function sampleEvents(o: { project: string; from: number; to: number; actions?: TrafficAction[]; rule?: string; before?: number }): FwEvent[] {
  const chosen = new Set(o.actions?.length ? o.actions.filter((a) => ACTED.includes(a)) : ACTED)
  const out: FwEvent[] = []
  const end = Math.min(o.to, o.before != null ? o.before - 1 : Infinity, Date.now())
  // Newest first, a minute at a time, until the page is full.
  for (let m = Math.floor(end / MIN) * MIN; m >= o.from - MIN && out.length < EVENTS_PAGE; m -= MIN) {
    const rows = minuteRows(o.project, m).filter((r) => r.t > o.from && r.t <= end && chosen.has(r.action) && (!o.rule || r.rule === o.rule))
    for (const r of rows.reverse()) {
      if (out.length >= EVENTS_PAGE) break
      out.push({ id: r.id, time: r.t, client: r.ip, country: r.country, asn: r.asn, asOrg: r.asOrg, method: r.method, host: r.host, path: r.path, action: r.action, rule: r.rule, status: r.status, totalMs: r.totalMs, ja4: r.ja4, agent: r.agent })
    }
  }
  return out
}

/* ── the system mitigations, made up ─────────────────────────── */

type Mitigation = { t: number; kind: 'block' | 'blocked' | 'connections' | 'ended'; ip: string; requests: number; connections: number; blockedS: number; region: string }

/** Two floods (one a few hours ago, one two days back) and a trickle of single addresses in between. */
export function sampleShield(w: { from: number; to: number; bucketMs: number }): FwShield {
  const now = Date.now()
  const lines: Mitigation[] = []
  const episodes: FwShield['episodes'] = []
  const regions = ['us-east-1', 'us-west-1']
  const floods = [
    { at: Math.floor(now / HOUR) * HOUR - 3 * HOUR - 20 * MIN, minutes: 38, addresses: 14, seed: 'a' },
    { at: Math.floor(now / HOUR) * HOUR - 2 * DAY - 5 * HOUR, minutes: 24, addresses: 9, seed: 'b' },
  ]
  for (const f of floods) {
    const r = rng(`flood:${f.seed}`)
    const ips = Array.from({ length: f.addresses }, () => `${[45, 89, 103, 141, 176, 193][Math.floor(r() * 6)]}.${Math.floor(r() * 255)}.${Math.floor(r() * 255)}.${Math.floor(r() * 254) + 1}`)
    for (let i = 0; i < f.minutes; i++) {
      const t = f.at + i * MIN
      for (const [k, ip] of ips.entries()) {
        const region = regions[k % 2]
        if (i === 0) lines.push({ t: t + 4_000, kind: 'block', ip, requests: 5_000 + Math.floor(r() * 2_000), connections: 0, blockedS: 600, region })
        else lines.push({ t, kind: 'blocked', ip, requests: Math.floor(4_000 + r() * 18_000), connections: Math.floor(r() * 300), blockedS: 600, region })
      }
      if (i % 10 === 0) episodes.push({ time: t + 60_000, region: regions[i % 2], router: `i-0${(hash(`${f.seed}${i}`) % 0xfffffff).toString(16)}`, refused: Math.floor(60_000 + r() * 140_000), blocks: i === 0 ? f.addresses : 0, addresses: f.addresses })
    }
    for (const [k, ip] of ips.entries()) lines.push({ t: f.at + f.minutes * MIN + 9 * MIN, kind: 'ended', ip, requests: Math.floor(r() * 400), connections: 0, blockedS: 0, region: regions[k % 2] })
  }
  // An address now and then over 256 open connections.
  for (let s = Math.floor(w.from / (20 * MIN)) * 20 * MIN; s < Math.min(w.to, now); s += 20 * MIN) {
    const r = rng(`trickle:${s}`)
    if (r() < 0.3) lines.push({ t: s + Math.floor(r() * 20 * MIN), kind: 'connections', ip: `${Math.floor(r() * 200) + 20}.${Math.floor(r() * 255)}.${Math.floor(r() * 255)}.${Math.floor(r() * 254) + 1}`, requests: 0, connections: 20 + Math.floor(r() * 400), blockedS: 0, region: regions[Math.floor(r() * 2)] })
  }
  const inside = lines.filter((l) => l.t > w.from && l.t <= Math.min(w.to, now))
  const buckets = Array.from({ length: Math.ceil((w.to - w.from) / w.bucketMs) }, (_, i) => ({ t: w.from + i * w.bucketMs, requests: 0, connections: 0, blocks: 0 }))
  const byIp = new Map<string, ShieldAddress>()
  for (const l of inside) {
    const b = buckets[Math.floor((l.t - w.from) / w.bucketMs)]
    const refused = l.kind === 'block' ? 0 : l.requests
    const conns = l.kind === 'block' ? 0 : l.connections
    if (b) {
      b.requests += refused
      b.connections += conns
      b.blocks += l.kind === 'block' ? 1 : 0
    }
    const a = byIp.get(l.ip) ?? { ip: l.ip, requests: 0, connections: 0, blocks: 0, first: l.t, last: l.t, blockedUntil: null, regions: [] }
    a.requests += refused
    a.connections += conns
    a.blocks += l.kind === 'block' ? 1 : 0
    a.first = Math.min(a.first, l.t)
    a.last = Math.max(a.last, l.t)
    const until = l.t + l.blockedS * 1000
    if (until > now) a.blockedUntil = Math.max(a.blockedUntil ?? 0, until)
    if (!a.regions.includes(l.region)) a.regions.push(l.region)
    byIp.set(l.ip, a)
  }
  const addresses = [...byIp.values()].sort((a, b) => b.requests + b.connections - (a.requests + a.connections) || b.blocks - a.blocks).slice(0, 50)
  return {
    ...w,
    totals: {
      requests: buckets.reduce((s, b) => s + b.requests, 0),
      connections: buckets.reduce((s, b) => s + b.connections, 0),
      blocks: buckets.reduce((s, b) => s + b.blocks, 0),
      addresses: byIp.size,
    },
    buckets,
    addresses,
    episodes: episodes.filter((e) => e.time > w.from && e.time <= Math.min(w.to, now)).sort((a, b) => b.time - a.time),
  }
}
