/*
 * The dashboard's own templates, from templates/<id>/ (built into the server's bundle as
 * text): zipped here the same way every time, so a second project from the same template finds its
 * files already stored (the upload address answers `exists`). The New project page lists them
 * (lib/template-list.ts), and an agent may deploy one
 * over MCP (mcp/tools.ts). Server-only.
 */

import { createHash } from 'node:crypto'
import { strToU8, zipSync, type Zippable } from 'fflate'

const FILES = import.meta.glob('/templates/**/*', { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>

/** The same date on every file, so the same template makes the same zip. */
const MTIME = new Date('2000-01-01T00:00:00Z')

export type TemplateZip = { bytes: Uint8Array; sha256: string; files: number }

const made = new Map<string, TemplateZip>()

export async function templateZip(id: string): Promise<TemplateZip | null> {
  if (!/^[a-z0-9-]{1,40}$/.test(id)) return null
  const cached = made.get(id)
  if (cached) return cached
  const prefix = `/templates/${id}/`
  const paths = Object.keys(FILES)
    .filter((p) => p.startsWith(prefix))
    .sort()
  if (!paths.length) return null
  const tree: Zippable = {}
  for (const path of paths) tree[path.slice(prefix.length)] = [strToU8(await FILES[path]()), { mtime: MTIME, level: 6 }]
  const bytes = zipSync(tree)
  const zip = { bytes, sha256: createHash('sha256').update(bytes).digest('hex'), files: paths.length }
  made.set(id, zip)
  return zip
}
