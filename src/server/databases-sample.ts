/*
 * Databases with sample data (FORKRAIL_DATA=sample): a Neon Postgres, an
 * Upstash Redis and one by URL, with Neon and Upstash linked and Supabase not,
 * so every step of making one can be seen. Changes apply until the server
 * restarts. A change, a link or a connection string is a member's, as on a
 * live install.
 */

import type { ControlResult } from './control.ts'
import { type Database, type DatabaseDetail, type DbChosen, type DbLink, type DbLinkPartner, type DbOp, DB_LOOKS, ENV_TARGETS, PARTNERS, envNames } from '../lib/databases.ts'

/**
 * Each partner's places, as crates/cli/src/databases.rs lists them. A live
 * install answers which is nearest each function region; here each place
 * answers for itself, which is all the pages need.
 */
const PLACES: Record<DbLinkPartner, string[]> = {
  neon: ['us-east-1', 'us-east-2', 'us-west-2', 'eu-central-1', 'eu-west-2', 'ap-southeast-1', 'ap-southeast-2', 'sa-east-1'],
  supabase: ['us-east-1', 'us-east-2', 'us-west-1', 'us-west-2', 'ca-central-1', 'eu-west-1', 'eu-west-2', 'eu-west-3', 'eu-central-1', 'eu-north-1', 'ap-south-1', 'ap-southeast-1', 'ap-southeast-2', 'ap-northeast-1', 'ap-northeast-2', 'sa-east-1'],
  upstash: ['us-east-1', 'us-east-2', 'us-west-1', 'us-west-2', 'ca-central-1', 'eu-central-1', 'eu-west-1', 'eu-west-2', 'sa-east-1', 'ap-south-1', 'ap-northeast-1', 'ap-southeast-1', 'ap-southeast-2', 'af-south-1'],
  prisma: ['us-east-1', 'us-west-1', 'eu-west-3', 'eu-central-1', 'ap-northeast-1', 'ap-southeast-1'],
  turso: ['us-east-1', 'us-east-2', 'us-west-2', 'eu-west-1', 'ap-south-1', 'ap-northeast-1'],
}
const places = Object.fromEntries(Object.entries(PLACES).map(([p, at]) => [p, Object.fromEntries(at.map((r) => [r, r]))]))

const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

const databases: Database[] = [
  {
    id: 'd7k2m9q4w1x8c3v5',
    name: 'listings-db',
    kind: 'postgres',
    partner: 'neon',
    region: 'us-east-1',
    place: 'us-east-1',
    createdAt: day(34),
    createdBy: 'sam',
    projects: [
      { project: 'listings', prefix: null, envs: envNames('postgres', 'neon', null, { auth: true }), targets: [...ENV_TARGETS], at: day(34), by: 'sam' },
      { project: 'search', prefix: null, envs: envNames('postgres', 'neon', null, { auth: true }), targets: ['production', 'preview'], at: day(12), by: 'ana' },
    ],
    openUrl: 'https://console.neon.tech/app/projects',
    setup: { auth: true },
  },
  {
    id: 'd3h8r2t6y9u1i4o7',
    name: 'sessions',
    kind: 'redis',
    partner: 'upstash',
    region: 'us-east-1',
    place: 'us-east-1',
    createdAt: day(21),
    createdBy: 'ana',
    projects: [{ project: 'bookings', prefix: null, envs: envNames('redis', 'upstash'), targets: [...ENV_TARGETS], at: day(21), by: 'ana' }],
    openUrl: 'https://console.upstash.com/redis',
    setup: { plan: 'payg', readRegions: ['eu-central-1'], eviction: true },
  },
  {
    id: 'd9p1a5s2d8f4g6h3',
    name: 'legacy-crm',
    kind: 'postgres',
    partner: 'url',
    region: null,
    place: null,
    createdAt: day(60),
    createdBy: 'sam',
    projects: [{ project: 'leads', prefix: null, envs: envNames('postgres', 'url'), targets: [...ENV_TARGETS], at: day(60), by: 'sam' }],
    openUrl: null,
    setup: {},
  },
]

const links: DbLink[] = [
  { partner: 'neon', account: 'Acme', how: 'key', linkedAt: day(34), linkedBy: 'sam' },
  { partner: 'upstash', account: 'ops@acme.dev', how: 'key', linkedAt: day(21), linkedBy: 'ana' },
]

const SIZES: Record<string, number> = { 'd7k2m9q4w1x8c3v5': 191_234_048, d3h8r2t6y9u1i4o7: 4_404_019, d9p1a5s2d8f4g6h3: 0 }

const shown = (db: Database) =>
  db.kind === 'redis'
    ? `rediss://default:••••@${db.name}-31337.upstash.io:6379`
    : db.kind === 'sqlite'
      ? `libsql://${db.name}-acme.aws-us-east-1.turso.io?authToken=••••`
      : db.partner === 'prisma'
        ? 'postgres://9f3c21:••••@pooled.db.prisma.io:5432/postgres?sslmode=require'
        : db.partner === 'url'
      ? 'postgresql://crm:••••@db.crm.acme.dev:5432/crm'
      : db.partner === 'supabase'
        ? `postgresql://postgres.${db.id.slice(1, 9)}:••••@pooler.supabase.com:6543/postgres`
        : `postgresql://${db.name.replace(/-/g, '_')}_owner:••••@ep-quiet-snow-a5k2-pooler.neon.tech/${db.name.replace(/-db$/, '')}?sslmode=require`

const newId = () => `d${Array.from({ length: 15 }, () => '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 36)]).join('')}`

export async function run(op: DbOp, actor: string, role?: string): Promise<ControlResult> {
  if (!DB_LOOKS.includes(op.op) && role !== 'owner' && role !== 'member') {
    return { ok: false, error: `Your role is ${role ?? 'viewer'}. Databases are production's too, so they're a member's to change.`, code: 'role' }
  }
  const find = (id: string) => databases.find((d) => d.id === id)
  const missing = (id: string): ControlResult => ({ ok: false, error: `there's no database ${id}` })
  switch (op.op) {
    case 'list':
      return { ok: true, result: { databases, links, home: 'us-east-1', places } }
    case 'get': {
      const db = find(op.id)
      if (!db) return missing(op.id)
      const detail: DatabaseDetail = { ...db, stats: db.partner === 'url' ? null : { bytes: SIZES[db.id] ?? 8_192 }, shown: shown(db) }
      return { ok: true, result: detail }
    }
    case 'secret': {
      const db = find(op.id)
      return db ? { ok: true, result: { id: db.id, url: shown(db).replace('••••', 'npg_sample0nly') } } : missing(op.id)
    }
    case 'create': {
      if (databases.some((d) => d.name === op.name)) return { ok: false, error: `there's a database named ${op.name} already` }
      const partner = op.partner
      if (partner !== 'url' && !links.some((l) => l.partner === partner)) {
        return { ok: false, error: `link a ${PARTNERS[partner].label} account first: Settings → Integrations` }
      }
      const s = op.setup ?? {}
      const setup: DbChosen =
        partner === 'neon'
          ? { auth: s.auth ?? true }
          : partner === 'supabase'
            ? { publicPrefix: s.public_prefix ?? 'NEXT_PUBLIC_' }
            : partner === 'upstash'
              ? { plan: s.plan ?? 'free', readRegions: s.read_regions ?? [], eviction: s.eviction ?? false }
              : partner === 'turso'
                ? { group: 'default' }
                : {}
      const made: Database = {
        id: newId(),
        name: op.name,
        kind: op.kind,
        partner,
        region: partner === 'url' ? null : (op.region ?? 'us-east-1'),
        place: partner === 'url' ? null : (op.region ?? 'us-east-1'),
        createdAt: new Date().toISOString(),
        createdBy: actor,
        projects: [],
        openUrl: {
          url: null,
          neon: 'https://console.neon.tech/app/projects',
          supabase: 'https://supabase.com/dashboard/projects',
          prisma: 'https://console.prisma.io',
          upstash: 'https://console.upstash.com/redis',
          turso: `https://app.turso.tech/acme/databases/${op.name}`,
        }[partner],
        setup,
      }
      databases.unshift(made)
      return { ok: true, result: made }
    }
    case 'rename': {
      const db = find(op.id)
      if (!db) return missing(op.id)
      db.name = op.name
      return { ok: true, result: db }
    }
    case 'delete': {
      const at = databases.findIndex((d) => d.id === op.id)
      if (at < 0) return missing(op.id)
      databases.splice(at, 1)
      return { ok: true, result: { id: op.id, deleted: true } }
    }
    case 'connect': {
      const db = find(op.id)
      if (!db) return missing(op.id)
      if (db.projects.some((c) => c.project === op.project)) return { ok: false, error: `${op.project} is connected already` }
      const envs = envNames(db.kind, db.partner, op.prefix, db.setup)
      const targets = op.targets ?? [...ENV_TARGETS]
      db.projects.push({ project: op.project, prefix: op.prefix ?? null, envs, targets, at: new Date().toISOString(), by: actor })
      return { ok: true, result: { id: db.id, project: op.project, envs, targets } }
    }
    case 'disconnect': {
      const db = find(op.id)
      if (!db) return missing(op.id)
      db.projects = db.projects.filter((c) => c.project !== op.project)
      return { ok: true, result: { id: db.id, project: op.project, connected: false } }
    }
    case 'link': {
      const account = op.partner === 'upstash' ? (op.email ?? 'upstash') : (op.org ?? 'Acme')
      const at = links.findIndex((l) => l.partner === op.partner)
      const link: DbLink = { partner: op.partner, account, how: 'key', linkedAt: new Date().toISOString(), linkedBy: actor }
      if (at >= 0) links[at] = link
      else links.push(link)
      return { ok: true, result: link }
    }
    case 'unlink': {
      const at = links.findIndex((l) => l.partner === op.partner)
      if (at >= 0) links.splice(at, 1)
      return { ok: true, result: { partner: op.partner, linked: false } }
    }
  }
}
