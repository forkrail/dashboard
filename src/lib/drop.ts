/*
 * A project dropped on the New project page, made ready to upload in the browser: its folder or
 * zip is read here, never on our servers. What goes is what a `git clone` of it would hold, as the
 * CLI uploads it (crates/cli/src/source.rs `upload_archive`): its `.gitignore` and `.vercelignore`
 * followed; dependencies, version control, build output and caches left out (the build installs
 * dependencies itself, for Linux). Unlike the CLI, no `.env` file goes: people drop their working
 * folder, secrets and all, so its values are offered as env vars instead, which are stored
 * encrypted and never shown again.
 *
 * What's left is zipped again here, file by file: whatever the dropped zip held (links, paths that
 * climb out of the folder, odd names), the upload is plain files at plain paths.
 */

import ignore from 'ignore'
import { Zip, ZipDeflate, ZipPassThrough, unzipSync, type UnzipFileInfo } from 'fflate'

import { reservedEnv } from './env-names.ts'

/** A remote build's source at most, as for the CLI: Vercel Pro's 1 GB, 100,000 files. */
export const MAX_FILES = 100_000
export const MAX_BYTES = 1 << 30

/** Folders and files never sent, wherever they are (the CLI's, and macOS's zip leftovers). */
const DEPENDENCIES = new Set(['node_modules', '.venv', 'venv', '__pycache__', 'bower_components', 'jspm_packages'])
const VERSION_CONTROL = new Set(['.git', '.hg', '.svn'])
const BUILD_OUTPUT = new Set(['.vercel', '.output', '.nitro', '.tanstack', '.next', '.nuxt', '.svelte-kit', '.turbo', '.cache', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.parcel-cache', '.forkrail'])
const JUNK = new Set(['.DS_Store', '__MACOSX', 'Thumbs.db', 'desktop.ini'])

/** Why a file isn't sent, as the page lists them. */
export type Reason = 'dependencies' | 'git' | 'build' | 'ignored' | 'env' | 'junk' | 'unsafe'

export const REASONS: Record<Reason, string> = {
  dependencies: 'Dependencies (node_modules, .venv): the build installs them',
  git: 'Version control (.git)',
  build: 'Build output and caches (.next, .nuxt, .svelte-kit…)',
  ignored: 'Files your .gitignore or .vercelignore leaves out',
  env: '.env files: their values can be env vars instead',
  junk: 'System files (.DS_Store, __MACOSX)',
  unsafe: 'Entries with unsafe paths (outside the folder)',
}

/** A file as it was found: its path in the project, its size, and how to read it. */
export type Listed = { path: string; size: number; read: () => Promise<Uint8Array> }

export type Skipped = { reason: Reason; files: number; bytes: number; folders: string[] }

export type EnvFound = { file: string; values: Record<string, string>; left: string[] }

export type Prepared = {
  /** A project name to suggest: the folder's or the zip's. */
  name: string
  files: Listed[]
  bytes: number
  skipped: Skipped[]
  /** The values of the top folder's `.env`, `.env.production`, `.env.local`, `.env.production.local`, later ones winning. */
  env: { values: Record<string, string>; files: string[]; left: string[] }
  /** What it looks like: Next.js, Vite, a static site… Null when nothing is recognized. */
  kind: string | null
  /** The pages of a static site without an `index.html`, one of which can open at `/` (`withHome`). Empty for anything else. */
  pages: string[]
  /** Why it can't be deployed as it is, if it can't. */
  problem: string | null
}

/** `.env` files: everything named `.env` or `.env.*` but the examples, which hold no secrets. */
export function isEnvFile(name: string): boolean {
  const n = name.toLowerCase()
  return (n === '.env' || n.startsWith('.env.')) && !/\.(example|sample|template|dist|defaults|schema)$/.test(n)
}

/** Read for env vars, in this order (later wins), as Next.js and Vite read them for production. */
const ENV_ORDER = ['.env', '.env.production', '.env.local', '.env.production.local']

const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,255}$/
const MAX_ENV_VALUE = 65_536

/** A `.env` file's values, as dotenv reads them: `KEY=value`, `export KEY=…`, quotes, `#` comments. */
export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  const line = /^[ \t]*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_.-]*)[ \t]*=[ \t]*(?:'([^']*)'|"((?:\\[\s\S]|[^"\\])*)"|`([^`]*)`|([^\r\n]*))/gm
  for (const m of text.replace(/^\uFEFF/, '').matchAll(line)) {
    const [, key, single, double, back, bare] = m
    let value: string
    if (single !== undefined) value = single
    else if (double !== undefined) value = double.replace(/\\(.)/g, (_, c: string) => ({ n: '\n', r: '\r', t: '\t' })[c] ?? c)
    else if (back !== undefined) value = back
    else value = (bare ?? '').replace(/[ \t]+#.*$/, '').trim()
    out[key] = value
  }
  return out
}

/** Which of `values` can be env vars; the rest, by name. */
function settable(values: Record<string, string>): { values: Record<string, string>; left: string[] } {
  const kept: Record<string, string> = {}
  const left: string[] = []
  for (const [k, v] of Object.entries(values)) {
    if (!ENV_KEY.test(k) || reservedEnv(k) || !v || v.length > MAX_ENV_VALUE) left.push(k)
    else kept[k] = v
  }
  return { values: kept, left }
}

/**
 * A path as a project would have it, or null when it isn't safe: forward slashes, no leading
 * `./` or `/`, no `..`, no drive letter, no empty or control-character names.
 */
export function cleanPath(raw: string): string | null {
  const path = raw.replace(/\\/g, '/').replace(/^(\.\/)+/, '')
  if (path.startsWith('/') || /^[A-Za-z]:/.test(path) || /[\u0000-\u001f]/.test(path)) return null
  const parts = path.split('/')
  if (parts.some((p) => p === '..' || p === '.')) return null
  // A trailing slash is a folder's own entry (zips have them); an empty name inside isn't anything.
  const named = parts[parts.length - 1] === '' ? parts.slice(0, -1) : parts
  if (!named.length || named.some((p) => p === '')) return null
  return named.join('/')
}

/** Why a path with these names wouldn't be sent, from its names alone. */
function reasonOf(parts: string[]): Reason | null {
  for (const p of parts) {
    if (DEPENDENCIES.has(p)) return 'dependencies'
    if (VERSION_CONTROL.has(p)) return 'git'
    if (BUILD_OUTPUT.has(p)) return 'build'
    if (JUNK.has(p)) return 'junk'
  }
  return null
}

/** Whether a folder by this name is never read at all (a dropped folder's node_modules isn't walked). */
export function skippedFolder(name: string): Reason | null {
  return reasonOf([name])
}

const IGNORE_FILES = new Set(['.gitignore', '.vercelignore'])

/**
 * What of `listed` goes, as described at the top. `name` is the folder's or zip's own name;
 * `pruned` are folders skipped without being read, by their paths. With `unwrap`, a single folder
 * everything sits in is taken as the project (a zip of a folder, a folder picker's paths).
 */
export async function prepare(name: string, listed: Listed[], pruned: string[] = [], unwrap = false): Promise<Prepared> {
  const skipped = new Map<Reason, Skipped>()
  const skip = (reason: Reason, f?: Listed, folder?: string) => {
    const s = skipped.get(reason) ?? { reason, files: 0, bytes: 0, folders: [] }
    if (f) {
      s.files++
      s.bytes += f.size
    }
    if (folder && s.folders.length < 5 && !s.folders.includes(folder)) s.folders.push(folder)
    skipped.set(reason, s)
  }
  for (const p of pruned) skip(reasonOf(p.split('/')) ?? 'dependencies', undefined, p)

  // Safe paths only; then without the one folder everything sits in (a zip of a folder).
  let files: Listed[] = []
  for (const f of listed) {
    const path = cleanPath(f.path)
    if (path === null) skip('unsafe', f)
    else files.push({ ...f, path })
  }
  const tops = new Set(files.filter((f) => reasonOf([f.path.split('/')[0]]) !== 'junk').map((f) => f.path.split('/')[0]))
  const nested = files.every((f) => f.path.includes('/') || reasonOf([f.path.split('/')[0]]) === 'junk')
  if (unwrap && tops.size === 1 && nested && files.length) {
    const top = [...tops][0]
    name = top
    files = files.filter((f) => f.path.startsWith(`${top}/`)).map((f) => ({ ...f, path: f.path.slice(top.length + 1) }))
  }

  // By their names: dependencies, version control, build output, system files.
  const named: Listed[] = []
  for (const f of files) {
    const parts = f.path.split('/')
    const reason = reasonOf(parts)
    if (reason) skip(reason, f, reason === 'junk' ? undefined : parts.slice(0, parts.findIndex((p) => reasonOf([p])) + 1).join('/'))
    else named.push(f)
  }

  // The ignore files, each for its own folder, as git reads them.
  const rules: { dir: string; ig: ReturnType<typeof ignore> }[] = []
  for (const f of named) {
    const parts = f.path.split('/')
    if (!IGNORE_FILES.has(parts[parts.length - 1]) || f.size > 1 << 20) continue
    const dir = parts.slice(0, -1).join('/')
    const text = new TextDecoder().decode(await f.read())
    const existing = rules.find((r) => r.dir === dir)
    if (existing) existing.ig.add(text)
    else rules.push({ dir, ig: ignore().add(text) })
  }
  const ignored = (path: string) =>
    rules.some(({ dir, ig }) => {
      if (dir && !path.startsWith(`${dir}/`)) return false
      const rel = dir ? path.slice(dir.length + 1) : path
      return rel !== '' && ig.ignores(rel)
    })

  const kept: Listed[] = []
  const envFiles: Listed[] = []
  for (const f of named) {
    const base = f.path.split('/').pop()!
    if (isEnvFile(base)) {
      skip('env', f)
      if (!f.path.includes('/')) envFiles.push(f)
    } else if (ignored(f.path)) skip('ignored', f)
    else kept.push(f)
  }

  // Env vars from the top folder's .env files, in the order frameworks read them.
  const merged: Record<string, string> = {}
  const read: string[] = []
  for (const file of ENV_ORDER) {
    const f = envFiles.find((e) => e.path === file)
    if (!f || f.size > 1 << 20) continue
    Object.assign(merged, parseEnv(new TextDecoder().decode(await f.read())))
    read.push(file)
  }
  const env = { ...settable(merged), files: read }

  kept.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  const bytes = kept.reduce((n, f) => n + f.size, 0)
  const pages = homePages(kept)
  const kind = (await kindOf(kept)) ?? (pages.length ? 'Static site' : null)
  const problem = !kept.length
    ? 'Nothing is left to upload: every file is one the build makes or installs itself.'
    : kept.length > MAX_FILES
      ? `${kept.length.toLocaleString()} files: an upload holds at most ${MAX_FILES.toLocaleString()}. Leave what the build doesn't need out with a .vercelignore.`
      : bytes > MAX_BYTES
        ? `${mb(bytes)}: an upload holds at most 1 GB. Leave what the build doesn't need out with a .vercelignore.`
        : null
  const order: Reason[] = ['dependencies', 'git', 'build', 'ignored', 'env', 'junk', 'unsafe']
  // One page chosen by itself is no folder's name: `game.html` makes `game`.
  if (kept.length === 1 && name === kept[0].path) name = name.replace(PAGE, '')
  return { name, files: kept, bytes, skipped: order.flatMap((r) => (skipped.has(r) ? [skipped.get(r)!] : [])), env, kind, pages, problem }
}

export function mb(bytes: number): string {
  return bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`
}

/** What the project looks like, from the files at its top. */
async function kindOf(files: Listed[]): Promise<string | null> {
  const top = new Map(files.filter((f) => !f.path.includes('/')).map((f) => [f.path, f]))
  const pkg = top.get('package.json')
  if (pkg && pkg.size < 1 << 20) {
    let deps: Record<string, unknown> = {}
    try {
      const json = JSON.parse(new TextDecoder().decode(await pkg.read())) as { dependencies?: Record<string, unknown>; devDependencies?: Record<string, unknown> }
      deps = { ...json.devDependencies, ...json.dependencies }
    } catch {
      return 'Node.js'
    }
    const has = (n: string) => n in deps
    if (has('next')) return 'Next.js'
    if (has('@tanstack/react-start')) return 'TanStack Start'
    if (has('@react-router/dev')) return 'React Router'
    if (has('@remix-run/dev')) return 'Remix'
    if (has('nuxt')) return 'Nuxt'
    if (has('@sveltejs/kit')) return 'SvelteKit'
    if (has('astro')) return 'Astro'
    if (has('gatsby')) return 'Gatsby'
    if (has('vite')) return 'Vite'
    if (has('react-scripts')) return 'Create React App'
    if (has('express')) return 'Express'
    if (has('hono')) return 'Hono'
    if (has('fastify')) return 'Fastify'
    if (has('@nestjs/core')) return 'NestJS'
    return 'Node.js'
  }
  if (top.has('requirements.txt') || top.has('pyproject.toml') || top.has('Pipfile')) return 'Python'
  if (top.has('go.mod')) return 'Go'
  if (top.has('Cargo.toml')) return 'Rust'
  if (top.has('index.html')) return 'Static site'
  return null
}

/* ── a static site's home page ───────────────────────────────── */

const PAGE = /\.html?$/i

/**
 * Files at the top that make it something other than files served as they are: an app of its own
 * (`kindOf`), a site generator's, a server's, or Vercel's config, whose rewrites may answer `/`.
 */
const NOT_PLAIN = /^(package\.json|requirements\.txt|pyproject\.toml|Pipfile|go\.mod|Cargo\.toml|_config\.yml|config\.(toml|ya?ml|json)|server\.[cm]?[jt]s|(app|index|server|main|wsgi|asgi)\.py|vercel\.(json|toml|[cm]?[jt]s))$/

/** The folder a static site without a build is served from: `public/` when it has one (crates/cli/src/framework.rs `PublicOrRoot`). */
function servedFrom(files: Listed[]): string {
  return files.some((f) => f.path.startsWith('public/')) ? 'public/' : ''
}

/**
 * The pages a static site could open at `/` when it has no `index.html` there: those beside where
 * it would be, so their links to other files still work. `Index.html` is one, as addresses mind
 * capitals. Empty when `/` has its page, or when something else may answer it.
 */
export function homePages(files: Listed[]): string[] {
  if (files.some((f) => f.path.startsWith('api/') || NOT_PLAIN.test(f.path))) return []
  const root = servedFrom(files)
  const beside = files.filter((f) => f.path.startsWith(root) && !f.path.slice(root.length).includes('/'))
  if (beside.some((f) => f.path === `${root}index.html`)) return []
  return beside.filter((f) => PAGE.test(f.path) && !/^404\.html?$/i.test(f.path.slice(root.length))).map((f) => f.path)
}

/** A page's address, from its path in the project: a page in `public/` is served without it. */
export function pageAddress(files: Listed[], page: string): string {
  return `/${page.slice(servedFrom(files).length)}`
}

/** The files to upload with `page` opening at `/`: a copy of it as `index.html`, so its own address keeps working. */
export function withHome(files: Listed[], page: string | null): Listed[] {
  const chosen = files.find((f) => f.path === page)
  if (!chosen) return files
  const home = { ...chosen, path: `${servedFrom(files)}index.html` }
  return [...files, home].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/* ── reading what was dropped ────────────────────────────────── */

/** Files chosen with a folder picker (`webkitdirectory`): paths start with the folder's name. */
export function fromFileList(list: ArrayLike<File>): { name: string; listed: Listed[] } {
  const listed: Listed[] = []
  let name = 'my-project'
  for (const file of Array.from(list)) {
    const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
    name = path.split('/')[0] || name
    listed.push({ path, size: file.size, read: async () => new Uint8Array(await file.arrayBuffer()) })
  }
  return { name, listed }
}

/** A zip's files, without inflating any until it's read; a zip that says it holds more than an upload may is refused. */
export async function fromZip(file: File): Promise<{ name: string; listed: Listed[] }> {
  const data = new Uint8Array(await file.arrayBuffer())
  const infos: UnzipFileInfo[] = []
  let declared = 0
  try {
    // A first pass reads only the central directory: every entry is filtered out.
    unzipSync(data, {
      filter: (info) => {
        if (!info.name.endsWith('/')) {
          infos.push({ ...info })
          declared += info.originalSize
        }
        return false
      },
    })
  } catch (e) {
    throw new Error(`${file.name} isn't a zip this page can read (${(e as Error).message}).`)
  }
  const name = file.name.replace(/\.zip$/i, '') || 'my-project'
  // A zip bomb only fills this tab; the upload is checked again against what's kept.
  if (declared > 8 * MAX_BYTES) throw new Error(`${file.name} unpacks to ${mb(declared)}: more than an upload can hold.`)
  // Inflated when read, each entry to at most the size it declares: a few hundred at a time in
  // name order (the order they're zipped again in), never what's skipped by its name.
  infos.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  const at = new Map(infos.map((info, i) => [info.name, i]))
  let batch = new Map<string, Uint8Array>()
  const read = (wanted: string) => async () => {
    let got = batch.get(wanted)
    if (!got) {
      const want = new Set<string>()
      let bytes = 0
      for (let i = at.get(wanted)!; i < infos.length && want.size < 400 && (bytes < 64 << 20 || !want.size); i++) {
        const parts = cleanPath(infos[i].name)?.split('/')
        if (want.size && (!parts || reasonOf(parts))) continue
        want.add(infos[i].name)
        bytes += infos[i].originalSize
      }
      batch = new Map(Object.entries(unzipSync(data, { filter: (info) => want.has(info.name) })))
      got = batch.get(wanted) ?? new Uint8Array()
    }
    batch.delete(wanted)
    return got
  }
  return { name, listed: infos.map((info) => ({ path: info.name, size: info.originalSize, read: read(info.name) })) }
}

type Entry = { isFile: boolean; isDirectory: boolean; name: string; fullPath: string }
type FileEntry = Entry & { file: (ok: (f: File) => void, fail: (e: unknown) => void) => void }
type DirEntry = Entry & { createReader: () => { readEntries: (ok: (e: Entry[]) => void, fail: (e: unknown) => void) => void } }

/**
 * What was dropped on the page: a folder (walked, its node_modules and the like never read), a
 * zip, or loose files. Null when nothing was.
 */
export async function fromDrop(items: DataTransferItemList): Promise<{ name: string; listed: Listed[]; pruned: string[]; zip?: File } | null> {
  const entries: Entry[] = []
  for (const item of Array.from(items)) {
    if (item.kind !== 'file') continue
    const entry = (item.webkitGetAsEntry() as unknown as Entry | null) ?? null
    if (entry) entries.push(entry)
  }
  if (!entries.length) return null
  if (entries.length === 1 && entries[0].isFile && /\.zip$/i.test(entries[0].name)) {
    const file = await new Promise<File>((ok, fail) => (entries[0] as FileEntry).file(ok, fail))
    return { name: '', listed: [], pruned: [], zip: file }
  }
  const listed: Listed[] = []
  const pruned: string[] = []
  const single = entries.length === 1 && entries[0].isDirectory
  const walk = async (entry: Entry, path: string): Promise<void> => {
    if (listed.length > MAX_FILES * 2) throw new Error(`More than ${(MAX_FILES * 2).toLocaleString()} files: is this the right folder?`)
    if (entry.isFile) {
      const file = await new Promise<File>((ok, fail) => (entry as FileEntry).file(ok, fail))
      listed.push({ path, size: file.size, read: async () => new Uint8Array(await file.arrayBuffer()) })
      return
    }
    if (path && skippedFolder(entry.name)) {
      pruned.push(path)
      return
    }
    const reader = (entry as DirEntry).createReader()
    for (;;) {
      const batch = await new Promise<Entry[]>((ok, fail) => reader.readEntries(ok, fail))
      if (!batch.length) break
      for (const child of batch) await walk(child, path ? `${path}/${child.name}` : child.name)
    }
  }
  if (single) await walk(entries[0], '')
  else for (const e of entries) await walk(e, e.name)
  return { name: entries.length === 1 ? entries[0].name : 'my-project', listed, pruned }
}

/* ── the upload ──────────────────────────────────────────────── */

/** Kept as they are rather than compressed again: they're compressed already. */
const STORED = /\.(png|jpe?g|gif|webp|avif|ico|woff2?|mp4|webm|mov|mp3|ogg|zip|gz|br|zst|pdf)$/i

/** The files zipped, `step` told how far along; the zip and its SHA-256, in hex. */
export async function zipFiles(files: Listed[], step: (done: number) => void): Promise<{ blob: Blob; sha256: string }> {
  const chunks: Uint8Array[] = []
  const done = new Promise<Blob>((resolve, reject) => {
    const zip = new Zip((err, chunk, final) => {
      if (err) return reject(err)
      chunks.push(chunk)
      if (final) resolve(new Blob(chunks as BlobPart[], { type: 'application/zip' }))
    })
    void (async () => {
      try {
        let n = 0
        for (const f of files) {
          const entry = STORED.test(f.path) ? new ZipPassThrough(f.path) : new ZipDeflate(f.path, { level: 6 })
          // One time for every file, so the same files make the same zip.
          entry.mtime = new Date('2000-01-01T00:00:00Z')
          zip.add(entry)
          entry.push(await f.read(), true)
          if (++n % 200 === 0) {
            step(n)
            await new Promise((r) => setTimeout(r, 0))
          }
        }
        step(n)
        zip.end()
      } catch (e) {
        reject(e)
      }
    })()
  })
  const blob = await done
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return { blob, sha256: Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('') }
}

/** PUT the zip where the upload address says, `progress` told the share sent (0 to 1). */
export function put(url: string, headers: [string, string][], blob: Blob, progress: (share: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    // The browser sets the length itself, and refuses to be told it.
    for (const [k, v] of headers) if (!/^(content-length|host)$/i.test(k)) xhr.setRequestHeader(k, v)
    xhr.upload.onprogress = (e) => e.lengthComputable && progress(e.loaded / e.total)
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`The upload was refused (${xhr.status}). Try again in a moment.`)))
    xhr.onerror = () => reject(new Error('The upload didn’t get through. Check your connection and try again.'))
    xhr.send(blob)
  })
}
