/*
 * Databases: Postgres, Redis and SQLite on the Storage page. Each is made at a
 * partner (Neon, Supabase, Prisma Postgres, Upstash, Turso) in your own account
 * there, which the partner bills, or is any other database added by its
 * connection string.
 * Apps use them with the env vars Vercel's integrations write, so code moved
 * from Vercel runs unchanged. What the dashboard, the API and the sample agree
 * on: the partners, their places, the env var names, and the ops, checked here
 * before they go. The control function (`databases.rs`) checks them again.
 */

import { functionRegion } from './regions.ts'

export type DbKind = 'postgres' | 'redis' | 'sqlite'
/** Who runs it: a partner, in your own account there; `url` for any other provider, by its connection string. */
export type DbPartner = 'neon' | 'supabase' | 'prisma' | 'upstash' | 'turso' | 'url'
/** A partner whose account is linked, to make databases in. */
export type DbLinkPartner = Exclude<DbPartner, 'url'>

export type EnvTarget = 'production' | 'preview' | 'development'
export const ENV_TARGETS: readonly EnvTarget[] = ['production', 'preview', 'development']

export type DbConnection = { project: string; prefix: string | null; envs: string[]; targets?: EnvTarget[]; at: string; by?: string | null }

/**
 * What a partner lets a person choose as a database is made, as Vercel's integrations ask it:
 * Neon's Auth; Supabase's prefix for the variables a browser reads; Upstash's read regions, plan
 * and eviction. Each partner takes only its own (the control function checks too).
 */
export type DbSetup = { auth?: boolean; public_prefix?: string; read_regions?: string[]; plan?: string; eviction?: boolean }

/** What was chosen, as a database's page shows it. */
export type DbChosen = { auth?: boolean; publicPrefix?: string; plan?: string | null; readRegions?: string[]; eviction?: boolean; group?: string | null }

export type Database = {
  id: string
  name: string
  kind: DbKind
  /** Who runs it, in your own account there. */
  partner: DbPartner
  /** The function region it was made for (`us-east-1`); null for a URL's. */
  region: string | null
  /** Where it is at its provider: that region, or the provider's nearest it (AWS's name); null for a URL's. */
  place?: string | null
  createdAt: string
  createdBy?: string | null
  projects: DbConnection[]
  /** Where it is in the partner's own dashboard; null for a URL's. */
  openUrl: string | null
  /** What was chosen when it was made. */
  setup?: DbChosen
}

export type DatabaseDetail = Database & {
  /** What it holds now; null when the partner didn't answer. */
  stats: { bytes: number } | null
  /** The connection string with its password hidden: `postgresql://shop_owner:••••@host/shop`. */
  shown: string
  /** Why it couldn't be reached at its partner just now (the key was removed, the database deleted there). */
  problem?: string
}

/** An account at a partner, linked with an API key or access token made there. */
export type DbLink = { partner: DbLinkPartner; account: string; how: 'key'; linkedAt: string; linkedBy?: string | null }

export type DbList = {
  databases: Database[]
  links: DbLink[]
  /** The install's own region: where a database is made when none is asked for. */
  home?: string
  /** Each partner's place nearest each function region, by AWS's names (crates/cli/src/databases.rs `places`). */
  places?: Partial<Record<DbLinkPartner, Record<string, string>>>
}

export type DbConnected = { id: string; project: string; envs: string[]; targets?: EnvTarget[] }

export type DbOp =
  | { op: 'list' }
  | { op: 'get'; id: string }
  /** `region`: a function region; the install's own when left out. */
  | { op: 'create'; kind: DbKind; partner: DbPartner; name: string; region?: string; url?: string; setup?: DbSetup }
  | { op: 'rename'; id: string; name: string }
  /** `partner`: delete it at the partner too, not only here. */
  | { op: 'delete'; id: string; partner: boolean }
  /** `targets`: the environments it's written to; all three when left out. */
  | { op: 'connect'; id: string; project: string; prefix?: string; targets?: EnvTarget[] }
  | { op: 'disconnect'; id: string; project: string }
  /** The connection string itself, for a member to copy. */
  | { op: 'secret'; id: string }
  /**
   * Link an account by an API key or access token made there. Upstash's key goes with
   * the account's email; `org` picks the Neon or Supabase organization when the key
   * reaches more than one.
   */
  | { op: 'link'; partner: DbLinkPartner; key: string; email?: string; org?: string }
  | { op: 'unlink'; partner: DbLinkPartner }

/** Ops that only look: anyone's. The rest are a member's. */
export const DB_LOOKS: readonly string[] = ['list', 'get']

/** Each partner's name, what it's for, and where the key that links an account is made. */
export const PARTNERS: Record<DbPartner, { label: string; kinds: DbKind[]; text: string; how: 'key' | 'url'; keyName?: string; keyUrl?: string; keyHelp?: string; org?: string }> = {
  neon: {
    label: 'Neon',
    kinds: ['postgres'],
    text: 'Serverless Postgres that sleeps when idle.',
    how: 'key',
    keyName: 'API key',
    keyUrl: 'https://console.neon.tech/app/settings/api-keys',
    keyHelp: 'An API key from your Neon account or organization settings.',
    org: 'Organization',
  },
  supabase: {
    label: 'Supabase',
    kinds: ['postgres'],
    text: 'Postgres with auth, storage and realtime.',
    how: 'key',
    keyName: 'Access token',
    keyUrl: 'https://supabase.com/dashboard/account/tokens',
    keyHelp: 'A personal access token from your Supabase account.',
    org: 'Organization',
  },
  upstash: {
    label: 'Upstash',
    kinds: ['redis'],
    text: 'Serverless Redis, billed per request.',
    how: 'key',
    keyName: 'API key',
    keyUrl: 'https://console.upstash.com/account/api',
    keyHelp: 'A Developer API key and your Upstash email.',
  },
  prisma: {
    label: 'Prisma Postgres',
    kinds: ['postgres'],
    text: 'Postgres by the makers of Prisma ORM, with pooling built in.',
    how: 'key',
    keyName: 'Service token',
    keyUrl: 'https://console.prisma.io',
    keyHelp: 'A service token from your Prisma workspace: Settings, Service tokens.',
    org: 'Workspace',
  },
  turso: {
    label: 'Turso',
    kinds: ['sqlite'],
    text: 'SQLite for the edge, one database per app or per user.',
    how: 'key',
    keyName: 'API token',
    keyUrl: 'https://app.turso.tech',
    keyHelp: 'A Platform API token from Turso: Settings, API tokens.',
    org: 'Organization',
  },
  url: { label: 'Another provider', kinds: ['postgres', 'redis'], text: 'Any database you have: paste its connection string.', how: 'url' },
}

/** A region's city: `Frankfurt`, or the name itself for one forkrail doesn't list. */
export const regionCity = (region: string) => functionRegion(region)?.city ?? region

/**
 * The places a partner makes databases in, each once, as the list answers them
 * (each is itself a region functions run in), with the one nearest `home` first.
 */
export function partnerPlaces(list: Pick<DbList, 'home' | 'places'>, partner: DbLinkPartner): string[] {
  const by = list.places?.[partner] ?? {}
  const nearest = list.home ? by[list.home] : undefined
  const all = [...new Set(Object.values(by))]
  return nearest ? [nearest, ...all.filter((p) => p !== nearest)] : all
}

/** A framework's prefix for the variables its browser code may read, and who uses it. */
export const PUBLIC_PREFIXES: readonly (readonly [string, string])[] = [
  ['NEXT_PUBLIC_', 'Next.js'],
  ['VITE_', 'Vite: React, Vue, Solid'],
  ['PUBLIC_', 'Astro, SvelteKit'],
  ['NUXT_PUBLIC_', 'Nuxt'],
  ['EXPO_PUBLIC_', 'Expo'],
  ['REACT_APP_', 'Create React App'],
]

/** Upstash's regions a database may also be read from, by where they are. */
export const UPSTASH_READ_REGIONS: Record<string, string> = {
  'us-east-1': 'N. Virginia',
  'us-east-2': 'Ohio',
  'us-west-1': 'N. California',
  'us-west-2': 'Oregon',
  'ca-central-1': 'Canada',
  'eu-central-1': 'Frankfurt',
  'eu-west-1': 'Ireland',
  'eu-west-2': 'London',
  'sa-east-1': 'São Paulo',
  'ap-south-1': 'Mumbai',
  'ap-northeast-1': 'Tokyo',
  'ap-southeast-1': 'Singapore',
  'ap-southeast-2': 'Sydney',
  'af-south-1': 'Cape Town',
}

/** Upstash's plans, as its console names them. */
export const UPSTASH_PLANS: readonly (readonly [string, string, string])[] = [
  ['free', 'Free', '256 MB, 500K commands a month'],
  ['payg', 'Pay as you go', 'Billed per 100K commands, with a budget'],
  ['fixed_250mb', 'Fixed 250 MB', 'A set price a month'],
  ['fixed_1gb', 'Fixed 1 GB', 'A set price a month'],
  ['fixed_5gb', 'Fixed 5 GB', 'A set price a month'],
  ['fixed_10gb', 'Fixed 10 GB', 'A set price a month'],
]

/** The env vars a connection writes, before any prefix: the names Vercel's integrations write. */
const ENVS: Record<DbKind, Record<DbPartner, string[]>> = {
  postgres: {
    neon: [
      'DATABASE_URL',
      'DATABASE_URL_UNPOOLED',
      'PGHOST',
      'PGHOST_UNPOOLED',
      'PGUSER',
      'PGDATABASE',
      'PGPASSWORD',
      'POSTGRES_URL',
      'POSTGRES_URL_NON_POOLING',
      'POSTGRES_URL_NO_SSL',
      'POSTGRES_PRISMA_URL',
      'POSTGRES_USER',
      'POSTGRES_HOST',
      'POSTGRES_PASSWORD',
      'POSTGRES_DATABASE',
      'NEON_PROJECT_ID',
    ],
    // As Vercel's Supabase integration writes them, less the JWT secret, plus the older
    // anon and service role keys when the project still has them.
    supabase: [
      'POSTGRES_URL',
      'POSTGRES_PRISMA_URL',
      'POSTGRES_URL_NON_POOLING',
      'POSTGRES_USER',
      'POSTGRES_HOST',
      'POSTGRES_POOLER_HOST',
      'POSTGRES_PASSWORD',
      'POSTGRES_DATABASE',
      'SUPABASE_URL',
      'NEXT_PUBLIC_SUPABASE_URL',
      'SUPABASE_PROJECT_REF',
      'SUPABASE_PUBLISHABLE_KEY',
      'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
      'SUPABASE_SECRET_KEY',
      'SUPABASE_ANON_KEY',
      'NEXT_PUBLIC_SUPABASE_ANON_KEY',
      'SUPABASE_SERVICE_ROLE_KEY',
    ],
    upstash: [],
    // As Vercel's Prisma integration writes them: the direct string three times, and the pooled one for functions.
    prisma: ['DATABASE_URL', 'POSTGRES_URL', 'PRISMA_DATABASE_URL', 'DATABASE_URL_POOLED'],
    turso: [],
    url: ['DATABASE_URL'],
  },
  redis: {
    neon: [],
    supabase: [],
    upstash: ['KV_REST_API_URL', 'KV_REST_API_TOKEN', 'KV_REST_API_READ_ONLY_TOKEN', 'KV_URL', 'REDIS_URL', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'],
    prisma: [],
    turso: [],
    url: ['REDIS_URL'],
  },
  sqlite: {
    neon: [],
    supabase: [],
    upstash: [],
    prisma: [],
    turso: ['TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN'],
    url: [],
  },
}

/** A prefix goes after a framework's public prefix, so the browser still gets the variable: `NEXT_PUBLIC_DB1_SUPABASE_URL`. */
const PUBLIC_FIRST = ['NEXT_PUBLIC_', 'NUXT_PUBLIC_', 'EXPO_PUBLIC_', 'REACT_APP_', 'VITE_', 'PUBLIC_']
/** Every prefix a framework puts in the browser's code: a connection's prefix starts with none (as databases.rs `BROWSER_PREFIXES`). */
const BROWSER_PREFIXES = [...PUBLIC_FIRST, 'VUE_APP_', 'GATSBY_', 'REDWOOD_ENV_', 'STORYBOOK_', 'SANITY_STUDIO_']
const prefixed = (name: string, prefix: string | null | undefined) => {
  if (!prefix) return name
  const pub = PUBLIC_FIRST.find((p) => name.startsWith(p))
  return pub ? `${pub}${prefix}_${name.slice(pub.length)}` : `${prefix}_${name}`
}

/** The env vars connecting a database with `prefix` writes, as what was chosen when it was made changes them. */
export const envNames = (kind: DbKind, partner: DbPartner, prefix?: string | null, chosen?: DbChosen) => {
  let names = ENVS[kind][partner]
  if (partner === 'neon' && chosen?.auth) names = [...names, 'NEON_AUTH_BASE_URL', 'VITE_NEON_AUTH_URL']
  const pub = chosen?.publicPrefix
  if (partner === 'supabase' && pub && pub !== 'NEXT_PUBLIC_') names = names.map((n) => (n.startsWith('NEXT_PUBLIC_') ? pub + n.slice('NEXT_PUBLIC_'.length) : n))
  return names.map((n) => prefixed(n, prefix))
}

const ID = /^d[a-z0-9]{15}$/
const NAME = /^[a-z0-9_-]{1,64}$/
const PROJECT = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const PREFIX = /^[A-Z][A-Z0-9_]{0,31}$/

/**
 * Whether `prefix` may go before a connection's names: uppercase letters, digits and _, and
 * never a framework's public prefix, which would put the password in the browser's code
 * (NEXT_PUBLIC_DATABASE_URL). The names a browser should read get it already.
 */
export const prefixProblem = (prefix: string): string | null =>
  !PREFIX.test(prefix) ? 'Uppercase letters, digits and _' : BROWSER_PREFIXES.some((p) => `${prefix}_`.startsWith(p)) ? `Not one browsers get (${BROWSER_PREFIXES.find((p) => `${prefix}_`.startsWith(p))})` : null
const URL_OF: Record<DbKind, RegExp> = { postgres: /^postgres(ql)?:\/\/\S{3,2000}$/, redis: /^rediss?:\/\/\S{3,2000}$/, sqlite: /^libsql:\/\/\S{3,2000}$/ }
const OPS = ['list', 'get', 'create', 'rename', 'delete', 'connect', 'disconnect', 'secret', 'link', 'unlink'] as const
const LINKED = ['neon', 'supabase', 'prisma', 'upstash', 'turso'] as const

function text(o: Record<string, unknown>, key: string, re: RegExp, what: string): string {
  const v = o[key]
  if (typeof v !== 'string' || !re.test(v)) throw new Error(`Not a ${what}`)
  return v
}

/** A partner's own choices, and only those: none of another's. */
function checkSetup(partner: DbLinkPartner, region: string | undefined, v: unknown): DbSetup | undefined {
  if (v === undefined || v === null) return undefined
  if (typeof v !== 'object' || Array.isArray(v)) throw new Error('setup: an object')
  const o = v as Record<string, unknown>
  const out: DbSetup = {}
  if (partner === 'neon' && typeof o.auth === 'boolean') out.auth = o.auth
  if (partner === 'supabase' && o.public_prefix !== undefined) {
    if (!PUBLIC_PREFIXES.some(([p]) => p === o.public_prefix)) throw new Error(`public_prefix: one of ${PUBLIC_PREFIXES.map(([p]) => p).join(', ')}`)
    out.public_prefix = o.public_prefix as string
  }
  if (partner === 'upstash') {
    if (o.read_regions !== undefined) {
      const r = o.read_regions
      if (!Array.isArray(r) || r.some((x) => typeof x !== 'string' || !(x in UPSTASH_READ_REGIONS) || x === region) || new Set(r).size !== r.length) throw new Error('read_regions: other Upstash regions than the one it’s made in')
      if (r.length) out.read_regions = r as string[]
    }
    if (o.plan !== undefined) {
      if (!UPSTASH_PLANS.some(([p]) => p === o.plan) && !['fixed_50gb', 'fixed_100gb', 'fixed_500gb'].includes(o.plan as string)) throw new Error('plan: one of Upstash’s plans')
      out.plan = o.plan as string
    }
    if (typeof o.eviction === 'boolean') out.eviction = o.eviction
  }
  return Object.keys(out).length ? out : undefined
}

export function checkDbOp(d: unknown): DbOp {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
  const op = OPS.find((x) => x === o.op)
  if (!op) throw new Error(`op: one of ${OPS.join(', ')}`)
  if (op === 'list') return { op }
  if (op === 'create') {
    const kind = o.kind === 'postgres' || o.kind === 'redis' || o.kind === 'sqlite' ? o.kind : null
    if (!kind) throw new Error('kind: postgres, redis or sqlite')
    const partner = (Object.keys(PARTNERS) as DbPartner[]).find((m) => m === o.partner)
    if (!partner || !PARTNERS[partner].kinds.includes(kind)) throw new Error(`partner: who runs a ${kind} database`)
    const name = text(o, 'name', NAME, 'name: 1 to 64 lowercase letters, digits, _ and -')
    if (partner === 'turso' && name.includes('_')) throw new Error('name: Turso’s take lowercase letters, digits and -, not _')
    if (partner === 'url') return { op, kind, partner, name, url: text(o, 'url', URL_OF[kind], `${kind} connection string`) }
    // Any region functions run in, by AWS's name or Vercel's; the install's own when left out.
    let region: string | undefined
    if (o.region !== undefined && o.region !== null && o.region !== '') {
      const r = typeof o.region === 'string' ? functionRegion(o.region) : undefined
      if (!r) throw new Error('region: one that functions run in, such as us-east-1')
      region = r.region
    }
    const setup = checkSetup(partner, region, o.setup)
    return { op, kind, partner, name, ...(region ? { region } : {}), ...(setup ? { setup } : {}) }
  }
  if (op === 'link' || op === 'unlink') {
    const partner = LINKED.find((p) => p === o.partner)
    if (!partner) throw new Error(`partner: one of ${LINKED.join(', ')}`)
    if (op === 'unlink') return { op, partner }
    const key = text(o, 'key', /^[\w.:+/=-]{16,4096}$/, `${PARTNERS[partner].keyName ?? 'API key'}`)
    if (partner === 'upstash') return { op, partner, key, email: text(o, 'email', /^[^\s@]{1,64}@[^\s@]{1,255}$/, 'email') }
    const org = o.org === undefined || o.org === null || o.org === '' ? undefined : text(o, 'org', /^[^\x00-\x1f]{1,128}$/, 'organization')
    return org ? { op, partner, key, org: org.trim() } : { op, partner, key }
  }
  const id = text(o, 'id', ID, 'database id')
  switch (op) {
    case 'get':
    case 'secret':
      return { op, id }
    case 'delete':
      return { op, id, partner: o.partner === true }
    case 'rename':
      return { op, id, name: text(o, 'name', NAME, 'name: 1 to 64 lowercase letters, digits, _ and -') }
    case 'connect': {
      const project = text(o, 'project', PROJECT, 'project name')
      const prefix = o.prefix === undefined || o.prefix === null || o.prefix === '' ? undefined : text(o, 'prefix', PREFIX, 'prefix: uppercase letters, digits and _')
      if (prefix && prefixProblem(prefix)) throw new Error(`prefix: ${prefixProblem(prefix)}`)
      let targets: EnvTarget[] | undefined
      if (o.targets !== undefined && o.targets !== null) {
        if (!Array.isArray(o.targets) || !o.targets.length || o.targets.some((t) => !ENV_TARGETS.includes(t as EnvTarget))) throw new Error('targets: production, preview and development, at least one')
        targets = ENV_TARGETS.filter((t) => (o.targets as unknown[]).includes(t))
      }
      return { op, id, project, ...(prefix ? { prefix } : {}), ...(targets && targets.length < ENV_TARGETS.length ? { targets } : {}) }
    }
    case 'disconnect':
      return { op, id, project: text(o, 'project', PROJECT, 'project name') }
  }
}
