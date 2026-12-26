/*
 * Files with sample data (FORKRAIL_DATA=sample): two stores, a few folders of
 * files, a connected project. Looking works; changes are refused as every
 * sample change is, but for a new store, which the list then shows until the
 * server restarts (so the page can be seen as a new install would see it). A
 * change is a member's, as on a live install (server/roles.ts).
 */

import type { ControlResult } from './control.ts'
import { FILES_LOOKS, type FilesBlob, type FilesDetail, type FilesOp, type FilesPage, type FilesStore } from '../lib/files.ts'

const HOST = 'storage.example.com'
const SAMPLE = 'This is sample data: changes apply to a live install only.'
const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

const store = (id: string, name: string, access: FilesStore['access'], created: number, projects: FilesStore['projects'], tokens: FilesStore['tokens']): FilesStore => ({
  id,
  name,
  access,
  createdAt: day(created),
  createdBy: 'sam',
  url: `https://${HOST}/${id}`,
  apiUrl: `https://${HOST}/_api`,
  paused: false,
  projects,
  tokens,
})

const stores: FilesStore[] = [
  store('s4f1c0a9e27b3d851', 'shop-uploads', 'public', 42, [{ project: 'shop', env: 'BLOB_READ_WRITE_TOKEN', at: day(41), by: 'sam' }], [
    { id: 'k3x9p2aa', label: 'Project shop', ends: 'a91f', createdAt: day(41), createdBy: 'sam' },
    { id: 'm7d1q8zz', label: 'Local development', ends: '0c2e', createdAt: day(12), createdBy: 'sam' },
  ]),
  store('s9b22e7d0c41f6a03', 'invoices', 'private', 9, [{ project: 'billing-api', env: 'INVOICES_READ_WRITE_TOKEN', at: day(9), by: 'ana' }], [
    { id: 'p2w8e5rr', label: 'Project billing-api', ends: '7b3d', createdAt: day(9), createdBy: 'ana' },
  ]),
]

/** Each store's files: pathname, size, days ago. */
const FILES: Record<string, [string, number, number][]> = {
  s4f1c0a9e27b3d851: [
    ['avatars/ana.png', 48_211, 3],
    ['avatars/sam.png', 51_904, 3],
    ['avatars/jo.webp', 22_870, 1],
    ['products/blue-mug/front.jpg', 412_330, 20],
    ['products/blue-mug/side.jpg', 398_005, 20],
    ['products/linen-tote/front.jpg', 377_412, 18],
    ['products/linen-tote/back.jpg', 366_900, 18],
    ['banners/winter-sale.webp', 186_420, 6],
    ['robots.txt', 64, 40],
    ['catalog.pdf', 2_412_880, 15],
  ],
  s9b22e7d0c41f6a03: [
    ['2026/11/inv-1041.pdf', 88_120, 25],
    ['2026/11/inv-1042.pdf', 91_004, 24],
    ['2026/12/inv-1101.pdf', 87_560, 4],
    ['2026/12/inv-1102.pdf', 90_230, 2],
  ],
}

function blobs(id: string): FilesBlob[] {
  const s = stores.find((x) => x.id === id)!
  return (FILES[id] ?? []).map(([pathname, size, ago]) => {
    const url = `${s.url}/${pathname.split('/').map(encodeURIComponent).join('/')}`
    return { url, downloadUrl: `${url}?download=1`, pathname, size, uploadedAt: day(ago) }
  })
}

function page(id: string, prefix: string): FilesPage {
  const under = blobs(id).filter((b) => b.pathname.startsWith(prefix))
  const folders = new Set<string>()
  const here: FilesBlob[] = []
  for (const b of under) {
    const rest = b.pathname.slice(prefix.length)
    const slash = rest.indexOf('/')
    if (slash >= 0) folders.add(prefix + rest.slice(0, slash + 1))
    else here.push(b)
  }
  return { blobs: here, folders: [...folders].sort(), hasMore: false }
}

export async function run(op: FilesOp, actor: string, role?: string): Promise<ControlResult> {
  if (!FILES_LOOKS.includes(op.op) && role !== 'owner' && role !== 'member') {
    return { ok: false, error: `Your role is ${role ?? 'viewer'}. Files stores are production's too, so they're a member's to change.`, code: 'role' }
  }
  const find = (id: string) => stores.find((s) => s.id === id)
  switch (op.op) {
    case 'list':
      return { ok: true, result: { ready: true, stores } }
    case 'get': {
      const s = find(op.id)
      if (!s) return { ok: false, error: `there's no Files store ${op.id}` }
      const all = blobs(op.id)
      const detail: FilesDetail = { ...s, stats: { bytes: all.reduce((n, b) => n + b.size, 0), files: all.length } }
      return { ok: true, result: detail }
    }
    case 'browse':
      return find(op.id) ? { ok: true, result: page(op.id, op.prefix ?? '') } : { ok: false, error: `there's no Files store ${op.id}` }
    case 'create': {
      if (stores.some((s) => s.name === op.name)) return { ok: false, error: `there's a Files store named ${op.name} already` }
      const made = store(`s${Math.random().toString(16).slice(2, 10)}${Math.random().toString(16).slice(2, 10)}`.slice(0, 17), op.name, op.access, 0, [], [])
      made.createdBy = actor
      stores.push(made)
      return { ok: true, result: made }
    }
    default:
      return { ok: false, error: SAMPLE }
  }
}
