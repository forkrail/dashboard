/*
 * Deploying from the New project page without Git or a terminal: a folder or zip the browser has
 * made ready (drop.ts), or one of the dashboard's own templates (server/templates.ts). Both go the way a
 * terminal's deploy goes (api-v1.ts): an upload address made for the zip's exact size and SHA-256,
 * then a deploy of what's there, built in the builder like any other. The browser's zip goes
 * straight to storage; a template's is made and sent here.
 *
 * The control function checks the asker's role again (a new project and a production deploy are a
 * member's), and signs an upload address for one project's zip of one exact size and SHA-256.
 */

import { createServerFn } from '@tanstack/react-start'

import type { ControlRequest, ControlResult } from '../server/control.ts'
import type { Role } from '../server/accounts.ts'
import { buildSettingProblem, buildSettingsRequest, hasBuildSettings, type BuildSettings } from './build-settings.ts'

const SAMPLE = process.env.FORKRAIL_DATA === 'sample'
const SAMPLE_MESSAGE = 'This is sample data: changes apply to a live install only.'
const SHA256 = /^[0-9a-f]{64}$/
const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,255}$/
/** What an upload may be at most, as for the CLI (crates/cli/src/remote.rs `MAX_UPLOAD_ZIP_BYTES`). */
const MAX_ZIP_BYTES = 1 << 30

type Place = { exists: boolean; url?: string; headers?: [string, string][] }
type Started = { id: string; project: string; target: string; urls: string[] }

async function asker(min: Role) {
  const auth = await import('../server/auth.ts')
  return auth.need(min)
}

async function ask<T>(request: ControlRequest, who: { login: string; role: Role }): Promise<ControlResult<T>> {
  const { control } = await import('../server/control.ts')
  return control<T>(request, who.login, 'dashboard', who.role)
}

/**
 * The project's id: the one by that name (or the name it was renamed to), else a new one made with
 * it. Env vars need the project to exist before the build. `isNew` refuses one that exists: a new
 * project's first deployment goes to production, so a page that didn't know of the project mustn't
 * deploy over it.
 */
async function ensureProject(project: string, isNew: boolean, who: { login: string; role: Role }): Promise<{ id: string; made: boolean } | { error: string }> {
  const st = await import('../server/state.ts')
  const found = await st.resolveProjectNow(project)
  if (found && isNew) return { error: `A project named ${project} exists already. Choose another name, or deploy again to deploy to it.` }
  if (found) return { id: found, made: false }
  const made = await ask<{ project?: string }>({ action: 'project_new', project }, who)
  st.refresh()
  return made.ok ? { id: made.result?.project ?? project, made: true } : { error: made.error }
}

/** A project's id from its name or title, as the API does (api-v1.ts `projectId`). */
async function projectId(project: string): Promise<string> {
  const st = await import('../server/state.ts')
  return (await st.resolveProjectNow(project)) ?? project
}

function projectName(value: unknown): string {
  const project = typeof value === 'string' ? value : ''
  if (!/^[a-z0-9-]{1,40}$/.test(project) || project.startsWith('-') || project.endsWith('-')) throw new Error('Not a valid project name')
  return project
}

function count(value: unknown, min: number, max: number, what: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new Error(`Not a valid ${what}`)
  return value
}

/** Build and Output Settings for a new project, each a string or null (the framework's own), by the control function's rules. */
function buildSettings(value: unknown): BuildSettings | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'object') throw new Error('Not valid build settings')
  const o = value as Record<string, unknown>
  const one = (key: keyof BuildSettings): string | null => {
    const v = o[key]
    if (v === undefined || v === null) return null
    if (typeof v !== 'string') throw new Error(`${key}: a string or null`)
    const problem = buildSettingProblem(key, v)
    if (problem) throw new Error(problem)
    return v
  }
  const s = { buildCommand: one('buildCommand'), outputDirectory: one('outputDirectory'), installCommand: one('installCommand') }
  return hasBuildSettings(s) ? s : undefined
}

function envValues(value: unknown): Record<string, string> {
  if (value === undefined || value === null) return {}
  if (typeof value !== 'object') throw new Error('Not valid env vars')
  const entries = Object.entries(value as Record<string, unknown>)
  if (entries.length > 200) throw new Error('At most 200 env vars at once')
  for (const [k, v] of entries) {
    if (!ENV_KEY.test(k)) throw new Error(`${k}: not an env var name`)
    if (typeof v !== 'string' || !v || v.length > 65_536) throw new Error(`${k}: a value of 1 to 65,536 characters`)
  }
  return Object.fromEntries(entries) as Record<string, string>
}

/**
 * Where the browser puts a zip of `bytes` with this SHA-256, for `project`: made first if the team
 * has none by that name, with `env` set for production and previews (a developer's for previews alone) and `build` (its Build and
 * Output Settings) saved before its first build. `made` says a project was made, also when a later
 * step failed: trying again is still its first deployment. The place `exists` when an identical upload is there already.
 */
export const startUpload = createServerFn({ method: 'POST' })
  .validator((d: { project: string; sha256: string; bytes: number; env?: Record<string, string>; build?: BuildSettings; isNew?: boolean }) => ({
    project: projectName(d?.project),
    isNew: d?.isNew === true,
    sha256: typeof d?.sha256 === 'string' && SHA256.test(d.sha256) ? d.sha256 : (() => { throw new Error('Not a SHA-256') })(),
    bytes: count(d?.bytes, 1, MAX_ZIP_BYTES, 'size: an upload is at most 1 GB'),
    env: envValues(d?.env),
    build: buildSettings(d?.build),
  }))
  .handler(async ({ data }): Promise<{ ok: true; place: Place; made: boolean } | { ok: false; error: string; made?: boolean }> => {
    const who = await asker('developer')
    if (SAMPLE) return { ok: false, error: SAMPLE_MESSAGE }
    const project = await ensureProject(data.project, data.isNew, who)
    if ('error' in project) return { ok: false, error: project.error }
    const made = project.made
    if (data.build) {
      // A project's settings are a member's to change, as on its Settings page.
      if (who.role === 'developer') return { ok: false, made, error: 'Build settings are for members: ask a member of the team, or deploy without them.' }
      const set = await ask({ action: 'settings', project: project.id, ...buildSettingsRequest(data.build) }, who)
      if (!set.ok) return { ok: false, made, error: `The build settings weren't saved: ${set.error}` }
    }
    if (Object.keys(data.env).length) {
      const set = await ask({ action: 'env_set', project: project.id, values: data.env, targets: who.role === 'developer' ? ['preview'] : ['production', 'preview'] }, who)
      if (!set.ok) return { ok: false, made, error: `The env vars weren't set: ${set.error}` }
    }
    const place = await ask<Place>({ action: 'upload_url', project: project.id, sha256: data.sha256, bytes: data.bytes }, who)
    return place.ok ? { ok: true, made, place: place.result } : { ok: false, made, error: place.error }
  })

/** Build what was uploaded: production for a new project, else a preview unless `production`. */
export const deployUpload = createServerFn({ method: 'POST' })
  .validator((d: { project: string; sha256: string; bytes: number; files: number; production: boolean }) => ({
    project: projectName(d?.project),
    sha256: typeof d?.sha256 === 'string' && SHA256.test(d.sha256) ? d.sha256 : (() => { throw new Error('Not a SHA-256') })(),
    bytes: count(d?.bytes, 1, MAX_ZIP_BYTES, 'size'),
    files: count(d?.files, 1, 100_000, 'file count'),
    production: d?.production === true,
  }))
  .handler(async ({ data }): Promise<{ ok: true; id: string; project: string } | { ok: false; error: string }> => {
    const who = await asker(data.production ? 'member' : 'developer')
    if (SAMPLE) return { ok: false, error: SAMPLE_MESSAGE }
    const started = await ask<Started>(
      { action: 'deploy', project: await projectId(data.project), production: data.production, upload: { sha256: data.sha256, files: data.files, bytes: data.bytes } },
      who,
    )
    ;(await import('../server/state.ts')).refresh()
    return started.ok ? { ok: true, id: started.result.id, project: started.result.project } : { ok: false, error: started.error }
  })

/**
 * A new project from one of the dashboard's templates (templates.ts): made, its files zipped and
 * uploaded here, and its production deployment started.
 */
export const deployTemplate = createServerFn({ method: 'POST' })
  .validator((d: { project: string; template: string }) => ({
    project: projectName(d?.project),
    template: typeof d?.template === 'string' && /^[a-z0-9-]{1,40}$/.test(d.template) ? d.template : (() => { throw new Error('Not a template') })(),
  }))
  .handler(async ({ data }): Promise<{ ok: true; project: string; deployment: string } | { ok: false; error: string }> => {
    const who = await asker('member')
    if (SAMPLE) return { ok: false, error: SAMPLE_MESSAGE }
    const { templateZip } = await import('../server/templates.ts')
    const zip = await templateZip(data.template)
    if (!zip) return { ok: false, error: `No template ${data.template}` }
    const made = await ask<{ project?: string }>({ action: 'project_new', project: data.project }, who)
    ;(await import('../server/state.ts')).refresh()
    if (!made.ok) return { ok: false, error: made.error }
    const project = made.result?.project ?? data.project
    const place = await ask<Place>({ action: 'upload_url', project, sha256: zip.sha256, bytes: zip.bytes.length }, who)
    if (!place.ok) return { ok: false, error: place.error }
    if (!place.result.exists) {
      const headers = (place.result.headers ?? []).filter(([k]) => !/^(content-length|host)$/i.test(k))
      const put = await fetch(place.result.url!, { method: 'PUT', headers, body: new Blob([zip.bytes as Uint8Array<ArrayBuffer>]) })
      if (!put.ok) return { ok: false, error: `The template's files weren't stored (${put.status}); try again in a moment.` }
    }
    const started = await ask<Started>(
      { action: 'deploy', project, production: true, upload: { sha256: zip.sha256, files: zip.files, bytes: zip.bytes.length } },
      who,
    )
    return started.ok ? { ok: true, project: started.result.project, deployment: started.result.id } : { ok: false, error: started.error }
  })
