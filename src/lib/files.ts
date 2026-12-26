/*
 * Files: the install's stores for its apps' files, which apps use with
 * `@vercel/blob` unchanged (`crates/cli/src/files.rs`; the routers serve them,
 * `crates/router/src/files*.rs`). What the dashboard, the API and the sample
 * agree on: the ops the control function takes, checked here before they go.
 */

export type FilesAccess = 'public' | 'private'

export type FilesConnection = { project: string; env: string; at: string; by?: string | null }
export type FilesToken = { id: string; label: string; ends: string; createdAt: string; createdBy?: string | null }

export type FilesStore = {
  id: string
  name: string
  access: FilesAccess
  createdAt: string
  createdBy?: string | null
  /** `https://storage.<domain>/<id>`; null until the install has a storage address. */
  url: string | null
  apiUrl: string | null
  paused: boolean
  projects: FilesConnection[]
  tokens: FilesToken[]
}

export type FilesDetail = FilesStore & {
  /** What it holds now; null when the service didn't answer. */
  stats: { bytes: number; files: number } | null
}

export type FilesBlob = { url: string; downloadUrl: string; pathname: string; size: number; uploadedAt: string; etag?: string }

/** One folder's files and folders, as the Blob API lists them (`mode: folded`). */
export type FilesPage = { blobs: FilesBlob[]; folders?: string[]; cursor?: string; hasMore: boolean }

export type FilesTokenMade = { id: string; token: string; label: string; apiUrl: string }
export type FilesUploadGrant = { token: string; apiUrl: string; pathname: string; access: FilesAccess }
export type FilesConnected = { id: string; project: string; env: string; apiUrlSet: boolean }

export type FilesOp =
  | { op: 'list' }
  | { op: 'create'; name: string; access: FilesAccess }
  | { op: 'get'; id: string }
  | { op: 'rename'; id: string; name: string }
  | { op: 'delete'; id: string }
  | { op: 'token_create'; id: string; label?: string }
  | { op: 'token_delete'; id: string; token: string }
  | { op: 'connect'; id: string; project: string; prefix?: string }
  | { op: 'disconnect'; id: string; project: string }
  | { op: 'browse'; id: string; prefix?: string; cursor?: string; limit?: number; flat?: boolean }
  | { op: 'delete_files'; id: string; urls: string[] }
  | { op: 'upload_token'; id: string; pathname: string; content_type?: string; overwrite?: boolean }

/** Ops that only look: anyone's. The rest are a member's. */
export const FILES_LOOKS: readonly string[] = ['list', 'get', 'browse']

const OPS = ['list', 'create', 'get', 'rename', 'delete', 'token_create', 'token_delete', 'connect', 'disconnect', 'browse', 'delete_files', 'upload_token'] as const
const ID = /^[a-z][a-z0-9]{3,39}$/
const NAME = /^[a-z0-9_-]{1,64}$/
const TOKEN_ID = /^[a-z0-9]{8}$/
const PROJECT = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const PREFIX = /^[A-Z][A-Z0-9_]{0,63}$/
/** Files deleted at once, as the Blob API takes them. */
export const MAX_DELETE = 1000
/** The default env var prefix: the token is `BLOB_READ_WRITE_TOKEN`, as on Vercel. */
export const DEFAULT_PREFIX = 'BLOB'

function text(o: Record<string, unknown>, key: string, re: RegExp, what: string): string {
  const v = o[key]
  if (typeof v !== 'string' || !re.test(v)) throw new Error(`Not a ${what}`)
  return v
}

/** A pathname a file may have: what the routers take (`crates/router/src/files.rs` check_pathname). */
export function pathnameProblem(p: string): string | null {
  const s = p.replace(/^\/+/, '')
  if (!s) return 'Give it a name.'
  if (s.length > 950) return 'At most 950 characters.'
  if (/[\u0000-\u001f\u007f-\u009f\\]/.test(s)) return 'No control characters or backslashes.'
  if (s.split('/').some((x) => x === '' || x === '.' || x === '..')) return 'No empty, . or .. folders.'
  return null
}

export function checkFilesOp(d: unknown): FilesOp {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
  const op = OPS.find((x) => x === o.op)
  if (!op) throw new Error(`op: one of ${OPS.join(', ')}`)
  if (op === 'list') return { op }
  if (op === 'create') {
    const access = o.access === 'private' ? 'private' : o.access === undefined || o.access === 'public' ? 'public' : null
    if (!access) throw new Error('access: public or private')
    return { op, name: text(o, 'name', NAME, 'name: 1 to 64 lowercase letters, digits, _ and -'), access }
  }
  const id = text(o, 'id', ID, 'Files store id')
  switch (op) {
    case 'get':
    case 'delete':
      return { op, id }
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
      const prefix = o.prefix === undefined || o.prefix === null || o.prefix === '' ? undefined : text(o, 'prefix', PREFIX, 'prefix: uppercase letters, digits and _')
      return prefix ? { op, id, project, prefix } : { op, id, project }
    }
    case 'disconnect':
      return { op, id, project: text(o, 'project', PROJECT, 'project name') }
    case 'browse': {
      const out: FilesOp = { op, id }
      if (typeof o.prefix === 'string' && o.prefix) {
        if (o.prefix.length > 950) throw new Error('Not a folder')
        out.prefix = o.prefix
      }
      if (typeof o.cursor === 'string' && o.cursor) out.cursor = o.cursor.slice(0, 2048)
      if (typeof o.limit === 'number' && Number.isInteger(o.limit)) out.limit = Math.min(1000, Math.max(1, o.limit))
      if (o.flat === true) out.flat = true
      return out
    }
    case 'delete_files': {
      const urls = Array.isArray(o.urls) ? o.urls.filter((u): u is string => typeof u === 'string' && u.startsWith('https://') && u.length <= 4096) : []
      if (!urls.length || urls.length > MAX_DELETE || urls.length !== (o.urls as unknown[]).length) throw new Error(`urls: 1 to ${MAX_DELETE} file URLs`)
      return { op, id, urls }
    }
    case 'upload_token': {
      const pathname = typeof o.pathname === 'string' ? o.pathname.replace(/^\/+/, '') : ''
      const problem = pathnameProblem(pathname)
      if (problem) throw new Error(`pathname: ${problem}`)
      const out: FilesOp = { op, id, pathname, overwrite: o.overwrite === true }
      if (typeof o.content_type === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(o.content_type)) out.content_type = o.content_type
      return out
    }
  }
}

/** How an app uses a store, with Vercel's SDK. */
export function snippet(access: FilesAccess): string {
  return `import { put } from '@vercel/blob'

const blob = await put('avatars/user.png', file, { access: '${access}' })
// blob.url: https://…/avatars/user.png`
}

/** A file's name in its folder. */
export const baseName = (pathname: string) => pathname.replace(/\/$/, '').split('/').pop() ?? pathname
