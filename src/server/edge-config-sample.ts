/*
 * Edge Config with sample data (FORKRAIL_DATA=sample): two stores kept in
 * memory, changed as the control function would change them
 * (`crates/cli/src/edge_config.rs`), so the pages can be tried
 * without an install. A change is a member's, as on a live install
 * (server/roles.ts).
 */

import { createHash, randomUUID } from 'node:crypto'

import type { ControlResult } from './control.ts'
import type { EdgeConfigConnection, EdgeConfigOp, EdgeConfigStore, EdgeConfigToken, EdgeConfigVersion, Items, Json } from '../lib/edge-config.ts'
import { EDGE_CONFIG_LOOKS, MAX_BYTES, MAX_PER_PROJECT } from '../lib/edge-config.ts'
import { listProjects } from '../lib/data/fixtures.ts'

const HOST = 'storage.example.com'
const KEEP = 50

type Version = { digest: string; bytes: number; items: number; at: string; by: string | null; note: string | null; data: Items }
type Store = { id: string; name: string; created: string; versions: Version[]; tokens: EdgeConfigToken[]; projects: (EdgeConfigConnection & { token: string })[]; descriptions: Record<string, string>; writes: number }

const sorted = (items: Items): Items => Object.fromEntries(Object.keys(items).sort().map((k) => [k, items[k]]))
const encode = (items: Items) => JSON.stringify(sorted(items))
const digestOf = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 32)
const iso = (ms: number) => new Date(ms).toISOString()
const hex = (n: number) => randomUUID().replace(/-/g, '').slice(0, n)

function version(items: Items, at: number, by: string, note: string): Version {
  const text = encode(items)
  return { digest: digestOf(text), bytes: new TextEncoder().encode(text).length, items: Object.keys(items).length, at: iso(at), by, note, data: sorted(items) }
}

let stores: Store[] | null = null

function seeded(): Store[] {
  if (stores) return stores
  const now = Date.now()
  const day = 86_400_000
  const flagsV1: Items = { newCheckout: false, maintenance: false, banner: null }
  const flagsV2: Items = { newCheckout: { enabled: true, percent: 10 }, maintenance: false, banner: 'Free shipping this week', betaTesters: ['ada@example.com', 'lin@example.com'] }
  const pricing: Items = { tiers: { basic: 0, plus: 20 }, currencies: ['USD', 'EUR', 'GBP'], trialDays: 14 }
  stores = [
    {
      id: 'ecfg_k3n9w2q8v5x1m7r4t6y0p2s8d1',
      name: 'feature-flags',
      created: iso(now - 20 * day),
      versions: [version(flagsV2, now - 2 * 3_600_000, 'maya', '2 changed, 1 added'), version(flagsV1, now - 20 * day, 'maya', '3 items')],
      tokens: [{ id: 'tok_8f2a91c0d4e3', label: 'Project storefront', ends: '4f1c', createdAt: iso(now - 19 * day), createdBy: 'maya' }],
      projects: [{ project: 'storefront', env: 'EDGE_CONFIG', at: iso(now - 19 * day), by: 'maya', token: 'tok_8f2a91c0d4e3' }],
      descriptions: { newCheckout: 'The new checkout, for a share of visitors', banner: 'Shown on every page; null hides it' },
      writes: 6,
    },
    {
      id: 'ecfg_p8c2v6n1b4m9x3z7q5w0e2r8t4',
      name: 'pricing',
      created: iso(now - 6 * day),
      versions: [version(pricing, now - 6 * day, 'lin', '3 items')],
      tokens: [],
      projects: [],
      descriptions: {},
      writes: 1,
    },
  ]
  return stores
}

function summary(s: Store): EdgeConfigStore {
  const v = s.versions[0]
  return {
    id: s.id,
    slug: s.name,
    name: s.name,
    digest: v?.digest ?? '',
    itemCount: v?.items ?? 0,
    sizeInBytes: v?.bytes ?? 0,
    createdAt: s.created,
    updatedAt: v?.at ?? s.created,
    projects: s.projects.map(({ project, env, at, by }) => ({ project, env, at, by })),
    tokens: s.tokens,
  }
}

const ok = <T>(result: T): ControlResult => ({ ok: true, result })
const no = (error: string): ControlResult => ({ ok: false, error })

function change(s: Store, items: Items, actor: string, note: string, descriptions = s.descriptions) {
  const text = encode(items)
  if (new TextEncoder().encode(text).length > MAX_BYTES) throw new Error('A store holds at most 1 MB')
  const v = version(items, Date.now(), actor, note)
  if (v.digest !== s.versions[0]?.digest) s.versions = [v, ...s.versions].slice(0, KEEP + 1)
  s.descriptions = descriptions
  s.writes++
}

export async function run(op: EdgeConfigOp, actor: string, role?: string): Promise<ControlResult> {
  if (!EDGE_CONFIG_LOOKS.includes(op.op) && role !== 'owner' && role !== 'member') {
    return { ok: false, error: `Your role is ${role ?? 'viewer'}. Edge Config is read by production too, so it's a member's to change.`, code: 'role' }
  }
  const all = seeded()
  if (op.op === 'list') return ok({ stores: all.map(summary).sort((a, b) => a.name.localeCompare(b.name)) })
  if (op.op === 'create') {
    if (all.some((s) => s.name === op.name)) return no(`there's an Edge Config named ${op.name} already`)
    const s: Store = { id: `ecfg_${hex(26)}`, name: op.name, created: iso(Date.now()), versions: [], tokens: [], projects: [], descriptions: {}, writes: 0 }
    if (op.items && Object.keys(op.items).length) change(s, op.items, actor, `${Object.keys(op.items).length} items`)
    all.push(s)
    return ok(summary(s))
  }
  const s = all.find((x) => x.id === op.id)
  if (!s) return no(`there's no Edge Config ${op.id}`)
  const items = (): Items => ({ ...(s.versions[0]?.data ?? {}) })
  try {
    switch (op.op) {
      case 'get':
        return ok({ ...summary(s), items: items(), descriptions: s.descriptions, writesThisMonth: s.writes })
      case 'items':
        return ok(items())
      case 'patch': {
        const next = items()
        const descriptions = { ...s.descriptions }
        for (const c of op.items) {
          const has = c.key in next
          if (c.operation === 'create' && has) throw new Error(`${c.key} is there already`)
          if (c.operation === 'update' && !has) throw new Error(`there's no ${c.key} to update`)
          if (c.operation === 'delete') {
            delete next[c.key]
            delete descriptions[c.key]
          } else {
            next[c.key] = c.value as Json
            if (c.description !== undefined) descriptions[c.key] = c.description
          }
        }
        change(s, next, actor, `${op.items.length} changed`, descriptions)
        return ok({ status: 'ok' })
      }
      case 'replace': {
        if (op.base !== undefined && op.base !== (s.versions[0]?.digest ?? '')) throw new Error(`${s.name} changed while this change was made: try again`)
        const descriptions = Object.fromEntries(Object.entries(s.descriptions).filter(([k]) => k in op.items))
        change(s, op.items, actor, 'edited', descriptions)
        return ok({ ...summary(s), items: items(), descriptions: s.descriptions, writesThisMonth: s.writes })
      }
      case 'rename':
        if (all.some((x) => x.name === op.name && x.id !== s.id)) throw new Error(`there's an Edge Config named ${op.name} already`)
        s.name = op.name
        return ok(summary(s))
      case 'delete':
        stores = all.filter((x) => x.id !== s.id)
        return ok({ id: s.id, deleted: true, disconnected: s.projects.map((c) => c.project) })
      case 'token_create': {
        const token = randomUUID()
        const made: EdgeConfigToken = { id: `tok_${hex(12)}`, label: op.label ?? 'Read token', ends: token.slice(-4), createdAt: iso(Date.now()), createdBy: actor }
        s.tokens.push(made)
        return ok({ id: made.id, token, label: made.label, connectionString: `https://${HOST}/${s.id}?token=${token}` })
      }
      case 'token_delete': {
        const c = s.projects.find((x) => x.token === op.token)
        if (c) throw new Error(`${c.project} reads ${s.id} with this token: disconnect it instead`)
        s.tokens = s.tokens.filter((t) => t.id !== op.token)
        return ok({ id: s.id, deleted: op.token })
      }
      case 'connect': {
        if (!listProjects(Date.now()).some((p) => p.name === op.project)) throw new Error(`no project ${op.project}`)
        if (s.projects.some((c) => c.project === op.project)) throw new Error(`${op.project} is connected to ${s.id} already`)
        const reads = all.filter((x) => x.projects.some((c) => c.project === op.project)).length
        if (reads >= MAX_PER_PROJECT) throw new Error(`${op.project} reads ${reads} Edge Configs, the most a project may: disconnect one first`)
        const env = op.env ?? 'EDGE_CONFIG'
        const token = randomUUID()
        const made: EdgeConfigToken = { id: `tok_${hex(12)}`, label: `Project ${op.project}`, ends: token.slice(-4), createdAt: iso(Date.now()), createdBy: actor }
        s.tokens.push(made)
        s.projects.push({ project: op.project, env, at: made.createdAt, by: actor, token: made.id })
        return ok({ id: s.id, project: op.project, env, connected: true, redeploy: true })
      }
      case 'disconnect': {
        const c = s.projects.find((x) => x.project === op.project)
        if (!c) throw new Error(`${op.project} isn't connected to ${s.id}`)
        s.projects = s.projects.filter((x) => x !== c)
        s.tokens = s.tokens.filter((t) => t.id !== c.token)
        return ok({ id: s.id, project: op.project, env: c.env, connected: false })
      }
      case 'versions':
        return ok({ id: s.id, versions: s.versions.map(({ data: _, ...v }, i): EdgeConfigVersion => ({ ...v, live: i === 0 })) })
      case 'version': {
        const v = s.versions.find((x) => x.digest === op.digest)
        if (!v) throw new Error(`${s.id} has no version ${op.digest}`)
        return ok({ ...v.data })
      }
      case 'restore': {
        const v = s.versions.find((x) => x.digest === op.digest)
        if (!v) throw new Error(`${s.id} has no version ${op.digest}`)
        change(s, { ...v.data }, actor, `restored ${op.digest}`, Object.fromEntries(Object.entries(s.descriptions).filter(([k]) => k in v.data)))
        return ok({ status: 'ok', digest: s.versions[0].digest, itemCount: v.items })
      }
    }
  } catch (e) {
    return no((e as Error).message)
  }
}
