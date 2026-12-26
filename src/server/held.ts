/*
 * What a bucket's files are, by the folder they're under, and how much there is
 * when there are too many to list (storage.ts). On its own, for its test.
 */

/** What a key is, in the words of someone who deploys: the folder it's under says. */
const KINDS: [prefix: string, kind: string][] = [
  ['packages/', "Deployments' function code"],
  ['static/edge-config/', 'Edge Config versions'],
  ['static/', "Sites' static files"],
  ['files/', 'Files your apps store'],
  ['images/', 'Optimized images, kept a month'],
  ['sources/', "Deployments' source"],
  ['uploads/', "Deployments' source"],
  ['cache/', 'Build caches'],
  ['logs/router/', 'Request log archive'],
  ['logs/builds/', 'Build logs'],
  ['backups/', 'Database backups, kept 30 days'],
  ['state/', 'Projects, deployments and certificates'],
]
const OWN = "forkrail's own files"
/** The Files stores' folder: as many files as the apps make, so only its first pages are listed (storage.ts). */
export const FILES = 'files/'

export const kindOf = (key: string) => KINDS.find(([p]) => key.startsWith(p))?.[1] ?? OWN

/** One kind of thing in a bucket. A kind too long to list has no count of files. */
export type Held = { kind: string; bytes: number; files: number | null }

/**
 * What a bucket holds now. When its stores' files were too many to list, they
 * are what the bucket's own last daily size has beyond everything else in it.
 */
export function holds(listed: { total: number; kinds: Held[]; filesCut: boolean }, lastSize: number) {
  let { total } = listed
  let kinds = listed.kinds
  if (listed.filesCut) {
    total = Math.max(total, lastSize)
    const files = kindOf(FILES)
    kinds = kinds.map((k) => (k.kind === files ? { kind: files, bytes: k.bytes + total - listed.total, files: null } : k))
  }
  return { now: total, kinds: [...kinds].sort((a, b) => b.bytes - a.bytes) }
}
