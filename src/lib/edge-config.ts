/*
 * Edge Config: small stores of JSON the install's functions read in about
 * 0 ms (`crates/cli/src/edge_config.rs`, the routers' and the runtime's
 * copies). Apps read them with Vercel's own `@vercel/edge-config` or
 * `@vercel/global-config`, from the `EDGE_CONFIG` env var a connection sets.
 *
 * The shapes the control function answers, and what a request may ask, checked
 * here before it goes there (which checks again).
 */

/** At most this much JSON in a store, as Vercel allows. */
export const MAX_BYTES = 1024 * 1024
/** Items in a store. */
export const MAX_ITEMS = 10_000
/** Stores one project reads. */
export const MAX_PER_PROJECT = 3

const ID = /^ecfg_[a-z0-9]{1,40}$/
const NAME = /^[a-z0-9_-]{1,64}$/
const KEY = /^[A-Za-z0-9_-]{1,256}$/
const DIGEST = /^[0-9a-f]{1,64}$/
const TOKEN_ID = /^tok_[0-9a-f]{1,32}$/
const PROJECT = /^[a-z0-9-]{1,40}$/
const ENV = /^[A-Za-z_][A-Za-z0-9_]{0,255}$/

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
export type Items = Record<string, Json>

export type ItemChange = { operation: 'create' | 'update' | 'upsert' | 'delete'; key: string; value?: Json; description?: string }

export type EdgeConfigOp =
  | { op: 'list' }
  | { op: 'create'; name: string; items?: Items }
  | { op: 'get'; id: string }
  | { op: 'items'; id: string }
  | { op: 'patch'; id: string; items: ItemChange[] }
  | { op: 'replace'; id: string; items: Items; base?: string }
  | { op: 'rename'; id: string; name: string }
  | { op: 'delete'; id: string }
  | { op: 'token_create'; id: string; label?: string }
  | { op: 'token_delete'; id: string; token: string }
  | { op: 'connect'; id: string; project: string; env?: string }
  | { op: 'disconnect'; id: string; project: string }
  | { op: 'versions'; id: string }
  | { op: 'version'; id: string; digest: string }
  | { op: 'restore'; id: string; digest: string }

/** Ops that only look: anyone's. */
export const EDGE_CONFIG_LOOKS: readonly string[] = ['list', 'get', 'items', 'versions', 'version']
const OPS: readonly EdgeConfigOp['op'][] = ['list', 'create', 'get', 'items', 'patch', 'replace', 'rename', 'delete', 'token_create', 'token_delete', 'connect', 'disconnect', 'versions', 'version', 'restore']

export type EdgeConfigConnection = { project: string; env: string; at: string; by?: string | null }
export type EdgeConfigToken = { id: string; label: string; ends: string; createdAt: string; createdBy?: string | null }

/** A store as lists show it: never its items or its tokens' secrets. `slug` is its name, as Vercel calls it. */
export type EdgeConfigStore = {
  id: string
  slug: string
  name: string
  digest: string
  itemCount: number
  sizeInBytes: number
  createdAt: string
  updatedAt: string
  projects: EdgeConfigConnection[]
  tokens: EdgeConfigToken[]
}

/** A store with its items, as `get` answers. */
export type EdgeConfigDetail = EdgeConfigStore & { items: Items; descriptions: Record<string, string>; writesThisMonth: number }

export type EdgeConfigVersion = { digest: string; bytes: number; items: number; at: string; by?: string | null; note?: string | null; live: boolean }

/** A new read token, shown this once with the connection string that holds it. */
export type EdgeConfigTokenMade = { id: string; token: string; label: string; connectionString: string }

/** What connecting a project answers. */
export type EdgeConfigConnected = { id: string; project: string; env: string; connected: true; redeploy: boolean }

function text(o: Record<string, unknown>, key: string, pattern: RegExp, what: string): string {
  const v = o[key]
  if (typeof v !== 'string' || !pattern.test(v)) throw new Error(`Not a valid ${what}`)
  return v
}

/** Items as JSON: an object of keys to values, within a store's limits. */
export function checkItems(v: unknown): Items {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Items are a JSON object of keys and values')
  const items = v as Items
  const keys = Object.keys(items)
  if (keys.length > MAX_ITEMS) throw new Error(`At most ${MAX_ITEMS.toLocaleString('en-US')} items`)
  const bad = keys.find((k) => !KEY.test(k))
  if (bad !== undefined) throw new Error(`${JSON.stringify(bad.slice(0, 60))}: a key is letters, digits, _ and -`)
  if (sizeOf(items) > MAX_BYTES) throw new Error('A store holds at most 1 MB')
  return items
}

/** How many bytes items take as the store keeps them (compact JSON). */
export function sizeOf(items: Items): number {
  return new TextEncoder().encode(JSON.stringify(items)).length
}

function checkChanges(v: unknown): ItemChange[] {
  if (!Array.isArray(v) || v.length === 0) throw new Error('items: a list of changes')
  if (v.length > MAX_ITEMS) throw new Error(`At most ${MAX_ITEMS.toLocaleString('en-US')} changes at once`)
  return v.map((c) => {
    const o = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>
    const operation = (['create', 'update', 'upsert', 'delete'] as const).find((x) => x === o.operation)
    if (!operation) throw new Error('operation: create, update, upsert or delete')
    const key = text(o, 'key', KEY, 'key')
    const description = typeof o.description === 'string' ? o.description.slice(0, 512) : undefined
    if (operation === 'delete') return { operation, key }
    if (!('value' in o)) throw new Error(`${key}: a value`)
    return { operation, key, value: o.value as Json, ...(description !== undefined ? { description } : {}) }
  })
}

/** A request as the dashboard, the CLI or the API sent it, checked. */
export function checkEdgeConfigOp(d: unknown): EdgeConfigOp {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
  const op = OPS.find((x) => x === o.op)
  if (!op) throw new Error(`op: one of ${OPS.join(', ')}`)
  if (op === 'list') return { op }
  if (op === 'create') {
    const name = text(o, 'name', NAME, 'name: 1 to 64 lowercase letters, digits, _ and -')
    return o.items === undefined || o.items === null ? { op, name } : { op, name, items: checkItems(o.items) }
  }
  const id = text(o, 'id', ID, 'Edge Config id')
  switch (op) {
    case 'get':
    case 'items':
    case 'delete':
    case 'versions':
      return { op, id }
    case 'patch':
      return { op, id, items: checkChanges(o.items) }
    case 'replace': {
      const base = o.base === undefined || o.base === null || o.base === '' ? undefined : text(o, 'base', DIGEST, 'version')
      return { op, id, items: checkItems(o.items), ...(base !== undefined ? { base } : {}) }
    }
    case 'rename':
      return { op, id, name: text(o, 'name', NAME, 'name: 1 to 64 lowercase letters, digits, _ and -') }
    case 'token_create': {
      const label = typeof o.label === 'string' ? o.label.trim().slice(0, 100) : ''
      return label ? { op, id, label } : { op, id }
    }
    case 'token_delete':
      return { op, id, token: text(o, 'token', TOKEN_ID, 'token id') }
    case 'connect': {
      const project = text(o, 'project', PROJECT, 'project name')
      const env = o.env === undefined || o.env === null || o.env === '' ? undefined : text(o, 'env', ENV, 'env var name')
      return env ? { op, id, project, env } : { op, id, project }
    }
    case 'disconnect':
      return { op, id, project: text(o, 'project', PROJECT, 'project name') }
    case 'version':
    case 'restore':
      return { op, id, digest: text(o, 'digest', DIGEST, 'version') }
  }
}
