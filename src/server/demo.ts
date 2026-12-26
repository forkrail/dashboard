/*
 * Demo values (lib/view-mode.ts): while a browser has them on, every value that
 * names something real is swapped for a made-up one on its way out of the
 * server, and swapped back on its way in. `start.ts` runs `around` over every
 * server function, the calls made while a page renders on the server included,
 * so the browser never holds a real name: the address bar, links, the tab's
 * title, toasts and what copy buttons copy all show the demo ones with no page
 * knowing about it. Numbers, times, statuses and regions stay real.
 *
 * What's swapped: the install's projects (ids and display names), its team,
 * domains, people, repositories, branches, machines and creators, which come
 * from the data itself (`build`), and, wherever they turn up, URLs, host names
 * apps call, email addresses, IP addresses and 12-digit account ids. Each real
 * value always gets the same demo value (a keyed hash of it picks from word
 * lists), so a recording made today names things as one made next week.
 */

import { createHash, createHmac } from 'node:crypto'
import { getCookie, getRequest } from '@tanstack/react-start/server'
import { getDomain } from 'tldts'

import { NAMES_COOKIE, VIEW_COOKIE, VIEW_OFF, VIEW_ONLY_MESSAGE, parseView, watched, type BlurKind, type ViewMode } from '../lib/view-mode.ts'

const SAMPLE = process.env.FORKRAIL_DATA === 'sample'

/* ── the browser's mode ──────────────────────────────────────── */

/** The asking browser's mode; off outside a request. */
export function currentView(): ViewMode {
  try {
    return parseView(getCookie(VIEW_COOKIE))
  } catch {
    return VIEW_OFF
  }
}

/** A real name's id, as the browser keeps its own demo names by: never the name itself. */
export function nameId(real: string): string {
  return createHash('sha256').update(`forkrail-demo-name\0${real}`).digest('hex').slice(0, 16)
}

/** The demo names this browser chose itself (Account → Demo and recording), by real name's id. */
type Chosen = { key: string; byId: Map<string, string> }
const NONE_CHOSEN: Chosen = { key: '', byId: new Map() }

function chosenNames(): Chosen {
  let raw: string | undefined
  try {
    raw = getCookie(NAMES_COOKIE)
  } catch {
    return NONE_CHOSEN
  }
  if (!raw) return NONE_CHOSEN
  let parsed: unknown
  try {
    parsed = JSON.parse(decodeURIComponent(raw))
  } catch {
    return NONE_CHOSEN
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return NONE_CHOSEN
  const byId = new Map<string, string>()
  for (const [id, v] of Object.entries(parsed as Record<string, unknown>).slice(0, 100)) {
    if (!/^[0-9a-f]{16}$/.test(id) || typeof v !== 'string') continue
    const name = v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60)
    if (name) byId.set(id, name)
  }
  if (!byId.size) return NONE_CHOSEN
  return { key: [...byId].sort().map(([id, v]) => `${id}=${v}`).join('\n'), byId }
}

export function demoOn(): boolean {
  return currentView().mode === 'demo'
}

/**
 * Demo values or blur are on without changes allowed, and this is a change: a server
 * function sent as a POST that needs more than a viewer (auth.ts `need`).
 * Reading needs no more than a viewer, so looking stays open, the reads that
 * are POSTs too (the live log tail, a routing table's look).
 */
export function refusesChange(): boolean {
  try {
    const v = currentView()
    return watched(v) && !v.changes && getRequest().method === 'POST'
  } catch {
    return false
  }
}

export { VIEW_ONLY_MESSAGE }

/* ── word lists ──────────────────────────────────────────────── */

const FIRST = ['harbor', 'maple', 'cedar', 'aspen', 'birch', 'cobalt', 'delta', 'ember', 'falcon', 'garnet', 'hazel', 'indigo', 'juniper', 'kestrel', 'lumen', 'meadow', 'nimbus', 'orchid', 'pine', 'quartz', 'raven', 'sable', 'tundra', 'willow', 'zephyr', 'atlas', 'beacon', 'comet', 'drift', 'echo', 'fjord', 'glacier', 'harvest', 'iris', 'jade', 'lark', 'marble', 'north', 'opal', 'prairie', 'river', 'summit', 'timber', 'valley', 'wren', 'coral', 'dune', 'flint', 'grove', 'heron']
const SECOND = ['search', 'store', 'hub', 'works', 'labs', 'desk', 'pay', 'mail', 'maps', 'cloud', 'notes', 'books', 'feed', 'board', 'track', 'sync', 'flow', 'kit', 'link', 'stack', 'forms', 'chat', 'metrics', 'pages', 'shop', 'media', 'jobs', 'rates', 'quotes', 'listings', 'events', 'studio', 'portal', 'engine', 'data', 'gateway', 'reports', 'radar', 'ledger', 'atlas']
const TLDS = ['dev', 'io', 'app', 'co']
const TEAMS = ['Northwind Labs', 'Bluefin Studio', 'Lantern Works', 'Cobalt Systems', 'Meridian Apps', 'Harbor Digital', 'Pinecrest Software', 'Juniper Collective', 'Saltmarsh Labs', 'Ridgeline Apps']
const GIVEN = ['Alex', 'Sam', 'Jordan', 'Taylor', 'Morgan', 'Riley', 'Casey', 'Jamie', 'Avery', 'Quinn', 'Rowan', 'Skyler', 'Devon', 'Harper', 'Emerson', 'Reese', 'Parker', 'Hayden', 'Logan', 'Sage']
const FAMILY = ['Moreno', 'Chen', 'Patel', 'Okafor', 'Larsen', 'Nakamura', 'Silva', 'Novak', 'Haddad', 'Kowalski', 'Reyes', 'Fischer', 'Ito', 'Mensah', 'Duarte', 'Lindqvist', 'Rahman', 'Costa', 'Byrne', 'Varga']
const MACHINES = ['dev-laptop', 'studio-mac', 'build-box', 'workstation', 'home-desktop', 'travel-laptop', 'office-mac', 'ci-runner']
const ORG_ENDS = ['labs', 'studio', 'works', 'apps', 'hq']

/** Branches every repository has: kept. */
const KEEP_BRANCHES = new Set(['main', 'master', 'develop', 'development', 'dev', 'staging', 'stage', 'preview', 'production', 'prod', 'release', 'trunk', 'head', 'gh-pages'])

/** Sites that say nothing about whose dashboard this is: their names are kept. */
const KEEP_SITES = new Set(['github.com', 'githubusercontent.com', 'githubassets.com', 'gmail.com', 'googlemail.com', 'google.com', 'googleapis.com', 'gstatic.com', 'amazonaws.com', 'npmjs.org', 'npmjs.com', 'pypi.org', 'example.com', 'example.org', 'example.net', 'forkrail.com', 'vercel.com', 'cloudflare.com'])

/**
 * Words too common to swap wherever they appear: a project called `api` or
 * `web` stays `api` or `web`, which says nothing, rather than every `api` in
 * every path and every `kind: 'api'` becoming something else. The data's own
 * fixed values (statuses, kinds, frameworks, sources) are here for that reason.
 */
const COMMON = new Set(
  (
    'api app apps web www site sites main test tests demo docs doc blog home admin shop store search data mail auth cloud server servers worker workers cron ' +
    'dev prod staging preview production development default master develop next node python static assets public images image status health login ' +
    'user users team teams project projects deploy deploys build builds index page pages root proxy cache edge function functions router routes route logs ' +
    'log metrics hello world backend frontend service services dashboard forkrail custom queued building ready error canceled warm thaw cold cli git hook ' +
    'none true false null undefined owner member viewer developer production preview request requests redirect redirects rewrite rewrites schedule schedules ' +
    'website websites example sample local localhost internal external legacy beta alpha stable latest release version console'
  ).split(' '),
)

/* ── names ───────────────────────────────────────────────────── */

type Kind = 'project' | 'team' | 'person' | 'org' | 'repo' | 'branch' | 'machine' | 'domain' | 'email' | 'ip4' | 'ip6'

/**
 * Every swap made so far, both ways, for one seed. It outlives the word lists
 * a minute's `Lens` builds, so a name met once (a host a log line called, an
 * IP) keeps its demo value and can be swapped back when a filter sends it.
 */
class Book {
  readonly fwd = new Map<string, string>()
  readonly back = new Map<string, string>()
  /** Lowercased demo values, so two real values never share one. */
  readonly taken = new Set<string>()
  /** Grows with every new name; the swap-back pattern is made again when it has. */
  version = 0
  constructor(readonly seed: string) {}

  hash(kind: string, value: string): number {
    return createHmac('sha256', this.seed).update(`${kind}\0${value}`).digest().readUInt32BE(0)
  }

  hex(kind: string, value: string, length: number): string {
    let out = ''
    for (let i = 0; out.length < length; i++) out += createHmac('sha256', this.seed).update(`${kind}\0${i}\0${value}`).digest('hex')
    return out.slice(0, length)
  }

  get(kind: Kind, real: string): string | undefined {
    return this.fwd.get(`${kind}\0${real}`)
  }

  /** `real`'s demo value of this kind: the first free one of `candidates`, which runs from the hash's pick. */
  name(kind: Kind, real: string, candidate: (n: number) => string, space: number, avoid?: (s: string) => boolean): string {
    const key = `${kind}\0${real}`
    const known = this.fwd.get(key)
    if (known !== undefined) return known
    const start = this.hash(kind, real)
    let fake = ''
    for (let i = 0; i < space + 1000; i++) {
      const c = i < space ? candidate((start + i) % space) : `${candidate(start % space)}-${i - space + 2}`
      if (!this.taken.has(c.toLowerCase()) && !avoid?.(c)) {
        fake = c
        break
      }
    }
    this.set(kind, real, fake)
    return fake
  }

  set(kind: Kind, real: string, fake: string) {
    this.fwd.set(`${kind}\0${real}`, fake)
    this.taken.add(fake.toLowerCase())
    if (!this.back.has(fake)) this.back.set(fake, real)
    this.version++
    // A dashboard that runs for weeks meets new hosts and IPs all the time; start over well before that costs much.
    if (this.fwd.size > 200_000) books.delete(this.seed)
  }
}

const books = new Map<string, Book>()
/** One book for each set of chosen names: a name chosen in one browser isn't another's. The seed picks the rest, the same for all. */
function bookFor(seed: string, chosen = ''): Book {
  const key = `${seed}\0${chosen}`
  let b = books.get(key)
  if (!b) {
    if (books.size > 50) books.delete(books.keys().next().value!)
    books.set(key, (b = new Book(seed)))
  }
  return b
}

const pair = (n: number) => [FIRST[Math.floor(n / SECOND.length) % FIRST.length], SECOND[n % SECOND.length]] as const
const title = (s: string) => s.replace(/(^|[\s-])([a-z])/g, (_, a: string, b: string) => (a === '-' ? ' ' : a) + b.toUpperCase())
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A value worth finding inside other text: long enough, and not a common word. */
function distinctive(s: string): boolean {
  return s.length >= 4 && !COMMON.has(s.toLowerCase()) && /[a-z]/i.test(s)
}

/* ── the lens ────────────────────────────────────────────────── */

/** Keys whose values are the data's fixed words: never swapped. */
const FIXED_KEYS = new Set(['kind', 'status', 'target', 'type', 'mode', 'runtime', 'framework', 'region', 'regions', 'routerRegion', 'method', 'outcome', 'start', 'via', 'environment', 'level', 'stream', 'role', 'action', 'op', 'state', 'cache', 'middleware', 'skew', 'contentType', 'tint', 'unit', 'tone', 'severity', 'country', 'city', 'tz', 'timezone', 'expression'])
/** Search keys of the dashboard's own addresses that hold a choice (a tab, a range), never a name. */
const FIXED_QUERY = new Set(['range', 'tab', 'show', 'state', 'section', 'view', 'action', 'env', 'dim', 'by', 'metric', 'code', 'error', 'at', 'sort', 'order', 'mode', 'kind', 'type', 'status', 'page', 'set'])
const HOST_KEYS = new Set(['host', 'hosts', 'domain', 'domains', 'hostname', 'origin', 'referrer', 'referer', 'zone', 'apex'])
const SHA_KEYS = new Set(['sha', 'full_sha', 'fullSha', 'packageSha', 'commit'])
const AVATAR_KEYS = new Set(['avatar', 'avatarUrl', 'avatar_url', 'picture'])

const HOSTNAME = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}\.?$/i
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/
const IPV6 = /^[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}$/i
const URL_PARTS = /^(https?:\/\/)(?:([^@/?#]*)@)?(\[[^\]]+\]|[^/?#:]+)(:\d+)?([\s\S]*)$/i

/** Private, loopback and unspecified addresses say nothing about anyone: kept. */
function plainIp(ip: string) {
  return /^(10\.|127\.|0\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip) || ip === '255.255.255.255'
}

export class Lens {
  /** Each real name's kind, for blur. */
  kindOf = new Map<string, BlurKind>()
  /** The team's own names and the asker's, so the Account list can put them first. */
  roles = new Map<string, 'team' | 'you'>()
  private words = new Map<string, string>()
  private pattern: RegExp
  private backPattern: RegExp | null = null
  private backVersion = -1
  private memo = new Map<string, string>()

  constructor(
    readonly book: Book,
    /** The install's own domain, which every project answers under: kept, since the address bar shows it anyway. */
    readonly base: string,
    /** Real project ids, longest first. */
    readonly projects: string[],
    /** Exact swaps: a whole value that is one of these becomes its demo value. */
    readonly exact: Map<string, string>,
    /** The real registrable domains the install serves. */
    readonly domains: Set<string>,
  ) {
    for (const [real, fake] of exact) if (distinctive(real)) this.words.set(real.toLowerCase(), fake)
    const alternatives = [...this.words.keys()].sort((a, b) => b.length - a.length).map(escape)
    this.pattern = new RegExp(
      [
        String.raw`(https?:\/\/[^\s"'<>\`)\]]+)`,
        String.raw`([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})`,
        String.raw`(?<![\d.])((?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d))(?![\d.])`,
        alternatives.length ? String.raw`(?<![A-Za-z0-9])(${alternatives.join('|')})(?![A-Za-z0-9])` : '(?!)',
        String.raw`(?<![\dA-Za-z.])(\d{12})(?![\dA-Za-z.])`,
      ].join('|'),
      'gi',
    )
  }

  /* names met in passing */

  domain(registrable: string): string {
    return this.book.name('domain', registrable, (n) => `${pair(n).join('')}.${TLDS[n % TLDS.length]}`, FIRST.length * SECOND.length, (c) => this.domains.has(c))
  }

  ip(ip: string): string {
    if (IPV4.test(ip)) {
      if (plainIp(ip)) return ip
      return this.book.name('ip4', ip, (n) => `${['192.0.2', '198.51.100', '203.0.113'][Math.floor(n / 254) % 3]}.${(n % 254) + 1}`, 762)
    }
    const lower = ip.toLowerCase()
    if (lower === '::1' || lower === '::' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return ip
    return this.book.name('ip6', lower, (n) => `2001:db8::${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`, 2 ** 31)
  }

  email(address: string): string {
    const at = address.lastIndexOf('@')
    const local = address.slice(0, at)
    const host = this.host(address.slice(at + 1))
    const person = this.exact.get(local) ?? this.book.name('email', local.toLowerCase(), (n) => GIVEN[n % GIVEN.length].toLowerCase(), GIVEN.length)
    return `${person.toLowerCase().replace(/[^a-z0-9.]+/g, '.')}@${host}`
  }

  account(digits: string): string {
    return `1${this.book.hex('account', digits, 16).replace(/[a-f]/g, (c) => String(c.charCodeAt(0) % 10)).slice(0, 11)}`
  }

  /** A host's demo name: the install's own labels swapped, another site's registrable domain swapped, kept sites kept. */
  host(raw: string): string {
    const h = raw.toLowerCase().replace(/\.$/, '')
    const known = this.exact.get(h)
    if (known) return known
    if (IPV4.test(h) || (h.includes(':') && IPV6.test(h))) return this.ip(h)
    if (h === this.base) return h
    if (h.endsWith(`.${this.base}`)) return `${this.label(h.slice(0, -this.base.length - 1))}.${this.base}`
    const registrable = getDomain(h, { allowPrivateDomains: false })
    if (!registrable || !HOSTNAME.test(h)) return this.words.size ? this.text(h, false) : h
    const sub = h.slice(0, h.length - registrable.length)
    const below = sub ? sub.split('.').map((l) => (l ? this.label(l) : l)).join('.') : ''
    if (KEEP_SITES.has(registrable)) return below.replace(/\d{12}/g, (d) => this.account(d)) + registrable
    return below + this.domain(registrable)
  }

  /** One label of a host: a project's id at its start (`shop`, `shop-1a2b3c4d`, `shop-git-main`) swapped, known words in the rest. */
  private label(l: string): string {
    for (const p of this.projects) {
      if (l === p || l.startsWith(`${p}-`)) {
        const fake = this.exact.get(p)
        if (fake) return fake + this.text(l.slice(p.length), false)
      }
    }
    return this.text(l, false)
  }

  url(raw: string): string {
    const m = URL_PARTS.exec(raw)
    if (!m) return this.text(raw, false)
    const [, scheme, userinfo, host, port = '', rest] = m
    return `${scheme}${userinfo ? '•••@' : ''}${this.host(host.replace(/^\[|\]$/g, ''))}${port}${this.text(rest, false)}`
  }

  /** Every name in a piece of text: URLs, emails, IP addresses, account ids, and the install's own names. */
  text(s: string, urls = true): string {
    if (s.length < 4) return s
    return s.replace(this.pattern, (all, url?: string, email?: string, ip?: string, word?: string, digits?: string) => {
      if (url) {
        if (!urls) return this.text(url.replace(/^https?:\/\//i, ''), false).replace(/^/, url.match(/^https?:\/\//i)![0])
        // Trailing punctuation belongs to the sentence, not the address.
        const tail = /[.,;:!?]+$/.exec(url)?.[0] ?? ''
        return this.url(url.slice(0, url.length - tail.length)) + tail
      }
      if (email) return this.email(email)
      if (ip) return this.ip(ip)
      if (word) return this.words.get(word.toLowerCase()) ?? word
      if (digits) return this.account(digits)
      return all
    })
  }

  /** Query string values: hidden, the names kept (`?addr=•••&page=•••`). */
  query(q: string): string {
    if (!q) return q
    return q.replace(/=([^&]*)/g, (_, v: string) => (v ? '=•••' : '='))
  }

  /** One string the server is about to send, by the key it's under. */
  string(s: string, key?: string): unknown {
    if (key && AVATAR_KEYS.has(key)) return null
    if (!s) return s
    if (key && SHA_KEYS.has(key) && /^[0-9a-f]{6,64}$/i.test(s)) return this.book.hex('sha', s, s.length)
    if (key === 'machine') return this.book.name('machine', s, (n) => MACHINES[n % MACHINES.length], MACHINES.length)
    if (key === 'query') return this.query(s)
    // A fixed word (a status, a kind, a framework) stays, even when a project shares its name.
    if (key && FIXED_KEYS.has(key)) return s
    const exact = this.exact.get(s)
    if (exact !== undefined) return exact
    const memoKey = `${key && HOST_KEYS.has(key) ? 'h' : 't'}\0${s}`
    const seen = this.memo.get(memoKey)
    if (seen !== undefined) return seen
    let out: string
    if (/^https?:\/\//i.test(s)) out = this.url(s)
    else if (IPV4.test(s) || (s.includes(':') && IPV6.test(s) && /[0-9a-f]{1,4}:[0-9a-f]{0,4}:/i.test(s))) out = this.ip(s)
    else if (HOSTNAME.test(s) && ((key && HOST_KEYS.has(key)) || s.toLowerCase().endsWith(`.${this.base}`) || this.domains.has(getDomain(s) ?? ''))) out = this.host(s)
    else out = this.text(s)
    if (this.memo.size < 50_000) this.memo.set(memoKey, out)
    return out
  }

  /** Everything a server function sends: strings swapped by their keys, object keys that are names swapped too. */
  out(v: unknown, key?: string): unknown {
    if (typeof v === 'string') return this.string(v, key)
    if (Array.isArray(v)) return v.map((x) => this.out(x, key))
    if (v && typeof v === 'object' && isPlain(v)) {
      const o: Record<string, unknown> = {}
      for (const [k, x] of Object.entries(v)) o[this.exact.get(k) ?? (k.endsWith(`.${this.base}`) ? this.host(k) : k)] = this.out(x, k)
      return o
    }
    return v
  }

  /* the way back */

  private backRe(): RegExp | null {
    if (this.backVersion !== this.book.version) {
      const fakes = [...this.book.back.keys()].filter((f) => f.length >= 4).sort((a, b) => b.length - a.length).map(escape)
      this.backPattern = fakes.length ? new RegExp(String.raw`(?<![A-Za-z0-9])(${fakes.join('|')})(?![A-Za-z0-9])`, 'g') : null
      this.backVersion = this.book.version
    }
    return this.backPattern
  }

  /** A string the browser sent: a demo value back to the real one, demo names inside text too. */
  unstring(s: string): string {
    const whole = this.book.back.get(s)
    if (whole !== undefined) return whole
    if (s.length < 4) return s
    const re = this.backRe()
    return re ? s.replace(re, (f) => this.book.back.get(f) ?? f) : s
  }

  /** Everything a server function was sent. */
  in(v: unknown): unknown {
    if (typeof v === 'string') return this.unstring(v)
    if (Array.isArray(v)) return v.map((x) => this.in(x))
    if (v && typeof v === 'object' && isPlain(v)) {
      const o: Record<string, unknown> = {}
      for (const [k, x] of Object.entries(v)) o[this.book.back.get(k) ?? k] = this.in(x)
      return o
    }
    return v
  }

  /** A dashboard address (`/projects/shop/deployments?q=x`) as demo values show it, or back. */
  address(path: string, to: 'demo' | 'real'): string {
    const one = (raw: string) => {
      let v: string
      try {
        v = decodeURIComponent(raw)
      } catch {
        return raw
      }
      const swapped = to === 'real' ? this.unstring(v) : String(this.exact.get(v) ?? this.text(v, false))
      return swapped === v ? raw : encodeURIComponent(swapped)
    }
    const hash = path.indexOf('#')
    const [rest, fragment] = hash < 0 ? [path, ''] : [path.slice(0, hash), path.slice(hash)]
    const mark = rest.indexOf('?')
    const [pathname, search] = mark < 0 ? [rest, ''] : [rest.slice(0, mark), rest.slice(mark + 1)]
    // Only the parts that name something: a page's own name (`routing`, `logs`) stays, even when a
    // project, branch or person is called that too, or the swap would open a page that doesn't exist.
    const parts = pathname.split('/')
    if (parts[1] === 'projects' && parts[2]) {
      parts[2] = one(parts[2])
      if (parts[3] === 'schedules' && parts[4]) parts[4] = one(parts[4])
    }
    const q =
      search &&
      search
        .split('&')
        .map((kv) => {
          const eq = kv.indexOf('=')
          if (eq < 0 || FIXED_QUERY.has(kv.slice(0, eq))) return kv
          return `${kv.slice(0, eq)}=${one(kv.slice(eq + 1).replace(/\+/g, ' '))}`
        })
        .join('&')
    return parts.join('/') + (q ? `?${q}` : '') + fragment
  }

  /** An error's message, as a toast or an error page shows it. */
  error(e: unknown): unknown {
    if (e instanceof Error) {
      try {
        e.message = this.text(e.message)
      } catch {
        /* a frozen error: left */
      }
    }
    return e
  }
}

function isPlain(v: object) {
  const proto = Object.getPrototypeOf(v)
  return proto === Object.prototype || proto === null
}

/* ── building it from the install's data ─────────────────────── */

type Named = { name?: string; handle?: string; login?: string; github?: string }

/**
 * The words for this install: its projects, domains, team, people,
 * repositories, branches, machines and creators, read from the same data
 * the pages show. Made again every minute, so a new project is covered within
 * one; a failed read leaves its part out rather than the whole.
 */
async function build(chosen: Chosen): Promise<Lens> {
  const src = SAMPLE ? await import('./sample.ts') : await import('./live.ts')
  const now = Date.now()
  const [overview, refs, deployments, domains, team, viewer] = await Promise.allSettled([
    src.overview(now),
    src.projectNames(now),
    src.deployments(undefined, now),
    src.domains(undefined, now),
    src.team(),
    import('./auth.ts').then((a) => a.current()),
  ])
  const ok = <T,>(r: PromiseSettledResult<T>): T | undefined => (r.status === 'fulfilled' ? r.value : undefined)
  const projects = ok(overview)?.summaries.map((s) => s.project) ?? []
  const projectRefs = ok(refs) ?? []
  const deps = ok(deployments) ?? []
  const doms = ok(domains) ?? []
  const t = ok(team)
  const me = ok(viewer)

  // The install's domain: what every project answers under (`<id>.<domain>`).
  let base = ''
  for (const p of projects) if (p.host.startsWith(`${p.name}.`)) base = p.host.slice(p.name.length + 1)
  if (!base) for (const r of projectRefs) if (r.domain.startsWith(`${r.name}.`)) base = r.domain.slice(r.name.length + 1)
  if (!base) {
    try {
      base = getDomain(new URL(getRequest().url).hostname) ?? ''
    } catch {
      /* outside a request */
    }
  }
  base = base.toLowerCase()

  const seed = createHash('sha256').update(`forkrail-demo\0${base}`).digest('hex')
  const book = bookFor(seed, chosen.key)
  const exact = new Map<string, string>()
  // What kind of name each is, for blur (lib/view-mode.ts BLUR_KINDS).
  const kindOf = new Map<string, BlurKind>()
  // A demo name this browser chose for a real one, if any.
  const own = (real: string) => (chosen.byId.size ? chosen.byId.get(nameId(real)) : undefined)
  const BOOK_KIND: Record<BlurKind, Kind> = { p: 'project', d: 'domain', u: 'person', g: 'repo', n: 'ip4' }
  const put = (real: string | null | undefined, made: string, kind: BlurKind) => {
    if (!real || COMMON.has(real.toLowerCase())) return
    const mine = own(real)
    const fake = mine ?? made
    if (mine) book.set(BOOK_KIND[kind], real, mine)
    if (real === fake) return
    if (!exact.has(real)) exact.set(real, fake)
    if (!kindOf.has(real)) kindOf.set(real, kind)
  }

  // Projects first: they're what people look at most, and they get first pick of the names.
  const ids = [...new Set([...projects.map((p) => p.name), ...projectRefs.map((r) => r.name), ...deps.map((d) => d.project), ...doms.map((d) => d.project)])].filter((id) => id && !COMMON.has(id.toLowerCase()))
  ids.sort((a, b) => book.hash('order', a) - book.hash('order', b))
  const realWords = new Set(ids.flatMap((id) => id.toLowerCase().split(/[^a-z0-9]+/)).filter((w) => w.length >= 3))
  const clean = (c: string) => c.toLowerCase().split(/[^a-z0-9]+/).some((w) => realWords.has(w))
  for (const id of ids) put(id, book.name('project', id, (n) => pair(n).join('-'), FIRST.length * SECOND.length, clean), 'p')
  for (const p of projects) if (p.title) put(p.title, title(exact.get(p.name) ?? book.name('project', p.name, (n) => pair(n).join('-'), FIRST.length * SECOND.length, clean)), 'p')

  const lens = new Lens(book, base, ids.slice().sort((a, b) => b.length - a.length), exact, new Set())

  // Domains: each registrable domain the install serves, and the hosts under it.
  const hosts = new Set<string>()
  for (const p of projects) for (const d of p.domains) hosts.add(d.toLowerCase())
  for (const d of doms) hosts.add(d.name.toLowerCase().replace(/^\*\./, ''))
  for (const r of projectRefs) hosts.add(r.domain.toLowerCase())
  for (const h of hosts) {
    const reg = getDomain(h, { allowPrivateDomains: false })
    if (reg && reg !== base && !KEEP_SITES.has(reg)) lens.domains.add(reg)
  }
  for (const reg of lens.domains) {
    // A chosen domain, before the hosts under it are made from it.
    const mine = own(reg)
    if (mine) book.set('domain', reg, mine.toLowerCase())
    put(reg, lens.domain(reg), 'd')
  }
  for (const h of hosts) if (h !== base) put(h, lens.host(h), 'd')

  // The team, its people and whoever is asking.
  if (t?.team.name && t.team.name !== 'Your team') put(t.team.name, book.name('team', t.team.name, (n) => TEAMS[n % TEAMS.length], TEAMS.length), 'u')
  if (t?.team.slug && t.team.slug !== 'team') put(t.team.slug, (exact.get(t.team.name) ?? 'demo-team').toLowerCase().replace(/[^a-z0-9]+/g, '-'), 'u')
  const person = (p: Named) => {
    const display = p.name?.trim() || p.handle || p.login || ''
    if (!display) return
    // A name chosen for this person carries to their login and first name too.
    const mine = own(p.name?.trim() || display)
    if (mine) book.set('person', display.toLowerCase(), mine)
    const fake = mine ?? book.name('person', display.toLowerCase(), (n) => `${GIVEN[n % GIVEN.length]} ${FAMILY[Math.floor(n / GIVEN.length) % FAMILY.length]}`, GIVEN.length * FAMILY.length)
    if (p.name?.trim()) put(p.name.trim(), fake, 'u')
    const handle = fake.toLowerCase().replace(/[^a-z0-9]+/g, '')
    for (const login of [p.handle, p.login, p.github]) if (login) put(login, handle, 'u')
    // A first name alone, as some commits and deployments record it.
    const first = p.name?.trim().split(/\s+/)[0]
    if (first && first !== p.name?.trim() && distinctive(first)) put(first, fake.split(' ')[0], 'u')
  }
  for (const m of t?.members ?? []) person(m)
  if (me) person(me)
  const roles = new Map<string, 'team' | 'you'>()
  for (const n of [t?.team.name, t?.team.slug]) if (n && exact.has(n)) roles.set(n, 'team')
  for (const n of [me?.name?.trim(), (me as Named | undefined)?.handle, me?.login, (me as Named | undefined)?.github]) if (n && exact.has(n)) roles.set(n, 'you')

  // Repositories, their owners and branches, and what recorded each deployment.
  const repos = new Set<string>()
  const branches = new Set<string>()
  for (const p of projects) if (p.git) {
    repos.add(p.git.repo)
    branches.add(p.git.branch)
    if (p.git.connectedBy) person({ login: p.git.connectedBy })
  }
  for (const d of deps) {
    if (d.git) {
      repos.add(d.git.repo)
      branches.add(d.git.branch)
    }
    if (d.creator && !exact.has(d.creator)) person({ name: d.creator.includes(' ') ? d.creator : undefined, login: d.creator.includes(' ') ? undefined : d.creator })
  }
  for (const repo of repos) {
    const [owner, name] = repo.split('/')
    if (!owner || !name) continue
    const fakeOwner = exact.get(owner) ?? book.name('org', owner.toLowerCase(), (n) => `${FIRST[n % FIRST.length]}-${ORG_ENDS[Math.floor(n / FIRST.length) % ORG_ENDS.length]}`, FIRST.length * ORG_ENDS.length)
    put(owner, fakeOwner, 'g')
    const fakeName = exact.get(name) ?? book.name('repo', name.toLowerCase(), (n) => pair(n).join('-'), FIRST.length * SECOND.length, clean)
    put(name, fakeName, 'g')
    // As shown, with a name this browser chose for the owner or the repository.
    put(repo, `${exact.get(owner) ?? fakeOwner}/${exact.get(name) ?? fakeName}`, 'g')
  }
  for (const b of branches) {
    if (!b || KEEP_BRANCHES.has(b.toLowerCase())) continue
    const slash = b.lastIndexOf('/')
    const fake = (slash >= 0 ? b.slice(0, slash + 1) : '') + book.name('branch', b, (n) => pair(n).join('-'), FIRST.length * SECOND.length, clean)
    put(b, fake, 'g')
    // As preview addresses spell it: `<project>-git-<branch>`.
    put(b.toLowerCase().replace(/[^a-z0-9]+/g, '-'), fake.toLowerCase().replace(/[^a-z0-9]+/g, '-'), 'g')
  }

  // The machines deployments were made from, which blur covers as people's.
  for (const d of deps) {
    const machine = (d as { source?: { machine?: string } }).source?.machine
    if (machine && !kindOf.has(machine)) kindOf.set(machine, 'u')
  }

  const out = new Lens(book, base, lens.projects, exact, lens.domains)
  out.kindOf = kindOf
  out.roles = roles
  return out
}

const lenses = new Map<string, { at: number; lens: Promise<Lens> }>()
const FRESH_MS = 60_000

/** This install's lens, made at most once a minute. */
export function lens(): Promise<Lens> {
  const chosen = chosenNames()
  const current = lenses.get(chosen.key)
  if (current && Date.now() - current.at < FRESH_MS) return current.lens
  const made = build(chosen)
  if (lenses.size > 50) lenses.delete(lenses.keys().next().value!)
  lenses.set(chosen.key, { at: Date.now(), lens: made })
  made.catch(() => {
    if (lenses.get(chosen.key)?.lens === made) lenses.delete(chosen.key)
  })
  return made
}

/* ── around every server function ────────────────────────────── */

/**
 * The few functions that would show a secret once (a deploy hook's address, a
 * webhook's signing secret, a bypass secret, a share link): refused while demo
 * values are on, even with changes allowed, since a recording keeps it.
 */
/** Server functions that swap names themselves, in either direction; and an app's sign-in, whose addresses go back to it as it sent them. */
const OWN_SWAP = new Set(['fetchDemoAddress', 'fetchMcpAsk', 'decideMcpAsk'])

const SHOWS_A_SECRET = new Set(['deployHooksOp', 'createWebhook', 'addBypassSecret', 'createShareLink'])

/** After the swap, what some answers lose: what a deployment answered and its page's title, a source file's text. */
const AFTER: Record<string, (r: any) => any> = {
  fetchPreview: (r) =>
    r?.preview
      ? { ...r, preview: { ...r.preview, title: undefined, body: null, truncated: false, error: r.preview.image ? r.preview.error : 'What it answered is hidden in demo mode.' } }
      : r,
  fetchSourceFile: (r) => (r && typeof r === 'object' && 'text' in r ? { ...r, text: null, truncated: false, demoHidden: true } : r),
}

type Next = (ctx?: { data?: unknown }) => Promise<{ result?: unknown } & Record<string, unknown>>

export async function around(name: string | undefined, data: unknown, next: Next) {
  const v = currentView()
  if (name && SHOWS_A_SECRET.has(name) && watched(v)) throw new Error('Not while demo values or blur are on: it would show a secret. Turn them off in Account first.')
  if (v.mode !== 'demo' || (name && OWN_SWAP.has(name))) return next()
  const l = await lens()
  let r: Awaited<ReturnType<Next>>
  try {
    r = await next({ data: l.in(data) })
  } catch (e) {
    throw l.error(e)
  }
  if (r.result instanceof Response) return r
  let result = l.out(r.result)
  if (name && AFTER[name]) result = AFTER[name](result)
  return { ...r, result }
}

/** Where the page that's open goes when demo values turn on (`demo`) or off (`real`): the same page, its names swapped. */
export async function address(path: string, to: 'demo' | 'real'): Promise<string> {
  if (!path.startsWith('/') || path.startsWith('//')) return '/'
  return (await lens()).address(path, to)
}

/**
 * What blur covers by itself: each name the install knows, with its kind. Sent
 * with blur on only, to a page that holds the same names already; with demo
 * values on too, the answer is swapped like any other, so it's the demo names.
 */
export async function blurNames(kinds: BlurKind[]): Promise<{ v: string; k: BlurKind }[]> {
  const l = await lens()
  const out: { v: string; k: BlurKind }[] = []
  const demo = demoOn()
  for (const [v, k] of l.kindOf) {
    // Found inside any text, so short and common ones (`fix`, `docs`) would cover ordinary words.
    if (!kinds.includes(k) || !distinctive(v)) continue
    // A machine isn't one of the exact swaps: with demo values on, its demo name, so the real one isn't sent.
    out.push({ v: demo && !l.exact.has(v) ? String(l.string(v, 'machine')) : v, k })
  }
  return out
}

/** Every real value this install's demo mode swaps, with its demo value, for the Account page (shown with the mode off). */
/** Each real name with what it's shown as and its kind: people first (the owner among them), then projects, domains, repositories. */
export async function names(): Promise<{ id: string; real: string; demo: string; kind: BlurKind | 'you' | 'team'; chosen: boolean }[]> {
  const l = await lens()
  const chosen = chosenNames()
  const order = ['you', 'team', 'u', 'p', 'd', 'g', 'n']
  return [...l.exact]
    .map(([real, demo]) => {
      const id = nameId(real)
      return { id, real, demo, kind: l.roles.get(real) ?? l.kindOf.get(real) ?? 'p', chosen: chosen.byId.has(id) }
    })
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
}
