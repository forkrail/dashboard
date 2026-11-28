/**
 * What a deployment shows at its address, for its project's overview and its
 * own page: a picture of the page for HTML (headless Chromium in the
 * `forkrail-screenshot` function, deploy/screenshot), the answer itself for
 * anything else (an API's JSON). Production is opened at the project's own
 * address, `<project>.<base>/`; any other deployment at its own host.
 *
 * Each deployment is looked at once, the first time its page is opened, and
 * kept in S3 under `previews/<project>/<id>` (the JSON, and the JPEG beside
 * it): a deployment never changes, so it's never asked again. A look that
 * failed (no answer, no screenshot function yet) is tried again after
 * RETRY_MS. A protected host is opened with a five-minute token of the
 * dashboard's own; one that only trusted addresses may open answers 404.
 *
 * A deployment that has just ended isn't served yet everywhere: the routers
 * load the new routing table within a second or two. It's looked at only
 * SETTLE_MS after its end ('soon' until then: the pane keeps its skeleton and
 * asks again), and a "no such deployment" from the router in its first
 * minutes is the routers catching up: looked at again after SOON_MS, never
 * kept.
 */
import { spawn } from 'node:child_process'
import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda'

import type { PagePreview } from '../lib/data/types.ts'
import { client, getBytes, getJson, putObject } from './aws.ts'
import { hostAccess, previewToken } from './protection.ts'
import * as st from './state.ts'

const FUNCTION = 'forkrail-screenshot'
/**
 * Development only: deploy/screenshot/index.mjs, run with Node and this Mac's
 * Chrome (FORKRAIL_SCREENSHOT_CHROME) in place of the function.
 */
const LOCAL_CMD = process.env.FORKRAIL_SCREENSHOT_CMD
/** A look that failed is tried again after this long. */
const RETRY_MS = 10 * 60_000
/** A deployment is looked at this long after it ended, once the routers have its routing table. */
const SETTLE_MS = 3_000
/** Within this of a deployment's end, the router's DEPLOYMENT_NOT_FOUND means it hasn't loaded the table yet. */
const NEW_MS = 2 * 60_000
/** How soon such a look is taken again. */
const SOON_MS = 5_000
/** A production deployment that ended this recently: who is production is read from the routing table as it is now. */
const JUST_LIVE_MS = 60_000
/** Kept of an answer that isn't a page. */
const BODY_CAP = 64_000
const FETCH_TIMEOUT_MS = 15_000
/** Redirects followed on the deployment's own host. */
const MAX_REDIRECTS = 5
const TOKEN_COOKIE = '_forkrail_jwt'

const keyOf = (project: string, id: string) => `previews/${project}/${id}`

/** Looks under way, by deployment: the overview and the deployment page often ask at once. */
const looking = new Map<string, Promise<PagePreview | 'soon'>>()
/**
 * Looks this server made, by deployment, until they're due again: when S3
 * can't keep one, it isn't taken again at every visit. `soon`: the routers
 * didn't serve the new deployment yet, and the pane is told to wait.
 */
const recent = new Map<string, { preview: PagePreview; until: number; soon: boolean }>()

/**
 * A look worth taking again later rather than keeping: no answer, no
 * screenshot, a server error (a cold start's 502/504), or the router's gate
 * (sign-in, the firewall, a limit) instead of the deployment. An app's own
 * 401 (an API asking for its key) is its answer, and kept.
 */
function again(p: PagePreview) {
  if (p.error || p.gate || p.status === 0 || p.status >= 500) return true
  try {
    return new URL(p.finalUrl).hostname !== new URL(p.url).hostname
  } catch {
    return true
  }
}
const fresh = (p: PagePreview) => !again(p) || Date.now() - p.at < RETRY_MS

/**
 * The deployment's preview: kept, or taken now. Null for a deployment that
 * isn't the project's or isn't ready; 'soon' for one the routers may not serve
 * yet (it has just ended), to be asked for again in a few seconds.
 */
export async function pagePreview(project: string, id?: string): Promise<PagePreview | 'soon' | null> {
  const [deployments, s] = await Promise.all([st.deploymentsOf(project), st.settings()])
  const d = id ? deployments.find((x) => x.id === id) : (deployments.find((x) => x.current) ?? null)
  if (!d || d.status !== 'ready') return null
  const key = keyOf(project, d.id)
  const mine = recent.get(key)
  if (mine && Date.now() < mine.until) return mine.soon ? 'soon' : mine.preview
  // When it ended: its record has it (a final record is read once per process).
  const rec = await st.deploymentRecord(d.id).catch(() => null)
  const ended = rec?.ended_at ? Date.parse(rec.ended_at) : NaN
  const since = Date.now() - ended
  if (since < SETTLE_MS) return 'soon'
  const projectHost = `${project}.${s.base_domain}`
  // Production right after it went live: the cached list can be seconds behind the routing table.
  const isProduction = async (fresh: boolean) => (fresh ? (await st.routesNow()).hosts[projectHost] === d.id : d.current)
  const justLive = d.target === 'production' && since < JUST_LIVE_MS
  const live = d.current || (justLive && (await isProduction(true)))
  const url = live ? `https://${projectHost}/` : `https://${d.url}/`
  let look = looking.get(key)
  if (!look) {
    look = (async (): Promise<PagePreview | 'soon'> => {
      const kept = await getJson<PagePreview>(`${key}.json`).catch(() => null)
      if (kept && fresh(kept)) return kept
      const taken = await take(project, d.id, url).catch((e): PagePreview => ({ deployment: d.id, url, finalUrl: url, status: 0, ms: 0, bytes: 0, contentType: '', at: Date.now(), body: null, image: false, error: (e as Error).message }))
      // The routers hadn't loaded the new routing table: neither kept nor shown, and looked at again soon.
      if (taken.gate === 'DEPLOYMENT_NOT_FOUND' && since < NEW_MS) {
        recent.set(key, { preview: taken, until: Date.now() + SOON_MS, soon: true })
        return 'soon'
      }
      recent.set(key, { preview: taken, until: again(taken) ? taken.at + RETRY_MS : Infinity, soon: false })
      // Production's address moved to another deployment while it was looked at: not this one's.
      if (live && !(await isProduction(justLive))) return taken
      await putObject(`${key}.json`, JSON.stringify(taken), 'application/json').catch((e) => console.warn(`keeping ${key}.json: ${(e as Error).message}`))
      return taken
    })().finally(() => looking.delete(key))
    looking.set(key, look)
  }
  return look
}

/** A kept screenshot's JPEG, or null. */
export async function previewImage(project: string, id: string): Promise<Buffer | null> {
  return getBytes(`${keyOf(project, id)}.jpg`)
}

async function take(project: string, id: string, url: string): Promise<PagePreview> {
  const host = new URL(url).hostname
  const access = await hostAccess(host).catch(() => null)
  const token = access?.auth && access.ready ? await previewToken(access).catch(() => null) : null
  const base: PagePreview = { deployment: id, url, finalUrl: url, status: 0, ms: 0, bytes: 0, contentType: '', at: Date.now(), body: null, image: false }
  const t0 = performance.now()
  let res: Response
  let buf: Buffer
  let finalUrl: string
  let elsewhere: boolean
  try {
    const headers = { 'user-agent': 'forkrail-preview', accept: 'text/html, application/json;q=0.9, */*;q=0.8', ...(token ? { cookie: `${TOKEN_COOKIE}=${token}` } : {}) }
    ;({ res, finalUrl, elsewhere } = await fetchOwn(url, headers, AbortSignal.timeout(FETCH_TIMEOUT_MS)))
    buf = await readCapped(res, BODY_CAP)
  } catch (e) {
    return { ...base, ms: Math.round(performance.now() - t0), error: `No answer: ${(e as Error).message}` }
  }
  const type = res.headers.get('content-type') ?? ''
  const length = Number(res.headers.get('content-length'))
  const out: PagePreview = { ...base, finalUrl, status: res.status, ms: Math.round(performance.now() - t0), bytes: Number.isSafeInteger(length) && length > buf.length ? length : buf.length, contentType: type.split(';')[0].trim() }
  // The router's own refusals name themselves; an app's answers don't.
  const gate = res.headers.get('x-forkrail-mitigated') ?? (res.status < 500 ? res.headers.get('x-forkrail-error') : null)
  if (gate) out.gate = gate
  if (access?.ip) out.note = 'Only trusted addresses may open this deployment, so what it answers others is shown.'
  // A redirect elsewhere is the screenshot function's to follow: it checks every address it opens.
  if (!elsewhere && !/text\/html|application\/xhtml/.test(type)) {
    let whole = buf.toString('utf8')
    if (type.includes('json')) {
      try {
        whole = JSON.stringify(JSON.parse(whole), null, 2)
      } catch {
        /* not JSON after all: as it came */
      }
    }
    return { ...out, body: whole.slice(0, BODY_CAP), truncated: whole.length > BODY_CAP }
  }
  const shot = await screenshot(url, token).catch((e) => ({ ok: false as const, error: (e as Error).message }))
  if (!shot.ok) return { ...out, error: shot.error }
  try {
    await putObject(`${keyOf(project, id)}.jpg`, Buffer.from(shot.image, 'base64'), 'image/jpeg')
  } catch (e) {
    return { ...out, error: `The screenshot couldn't be kept: ${(e as Error).message}` }
  }
  return { ...out, image: true, title: shot.title || undefined, finalUrl: shot.finalUrl || out.finalUrl }
}

/**
 * GET `url`, following its redirects by hand while they stay on its host over https: the answer
 * is the deployment's own. A redirect anywhere else (another site, or an address inside the
 * network the dashboard runs in: loopback, link-local, the VPC) is never fetched from here, so a
 * deployment can't have the dashboard read one for it; `elsewhere` says it was one.
 */
async function fetchOwn(url: string, headers: Record<string, string>, signal: AbortSignal): Promise<{ res: Response; finalUrl: string; elsewhere: boolean }> {
  let at = new URL(url)
  for (let hop = 0; ; hop++) {
    const res = await fetch(at, { headers, redirect: 'manual', signal })
    const location = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
    if (!location) return { res, finalUrl: at.href, elsewhere: false }
    let next: URL | null = null
    try {
      next = new URL(location, at)
    } catch {
      /* not an address: the redirect is the answer */
    }
    if (!next || next.protocol !== 'https:' || next.host !== at.host || hop >= MAX_REDIRECTS) {
      return { res, finalUrl: next?.href ?? at.href, elsewhere: !!next && next.host !== at.host }
    }
    await res.body?.cancel().catch(() => {})
    at = next
  }
}

/** The answer's body, read no further than `cap` bytes past which nothing is kept anyway. */
async function readCapped(res: Response, cap: number): Promise<Buffer> {
  if (!res.body) return Buffer.alloc(0)
  const reader = res.body.getReader()
  const chunks: Buffer[] = []
  let n = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(Buffer.from(value))
    n += value.length
    if (n > cap) {
      await reader.cancel().catch(() => {})
      break
    }
  }
  return Buffer.concat(chunks)
}

type Shot = { ok: true; image: string; title?: string; finalUrl?: string } | { ok: false; error: string }

/** The screenshot function's answer for `url`. */
async function screenshot(url: string, token: string | null): Promise<Shot> {
  const event = { url, ...(token ? { cookie: { name: TOKEN_COOKIE, value: token } } : {}) }
  if (LOCAL_CMD) return local(event)
  const lambda = client(LambdaClient)
  try {
    const out = await lambda.send(new InvokeCommand({ FunctionName: FUNCTION, Payload: Buffer.from(JSON.stringify(event)) }))
    const text = Buffer.from(out.Payload ?? []).toString('utf8')
    if (out.FunctionError) return { ok: false, error: `The screenshot function failed: ${text.slice(0, 300)}` }
    return JSON.parse(text) as Shot
  } catch (e) {
    const name = (e as { name?: string }).name
    if (name === 'ResourceNotFoundException' || name === 'AccessDeniedException') return { ok: false, error: `Page previews need the ${FUNCTION} function: deploy/aws/screenshot.sh release` }
    throw e
  }
}

function local(event: object): Promise<Shot> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [LOCAL_CMD!, JSON.stringify(event)], { stdio: ['ignore', 'pipe', 'inherit'] })
    let text = ''
    child.stdout.on('data', (b) => (text += b))
    child.on('close', () => {
      try {
        resolve(JSON.parse(text) as Shot)
      } catch {
        resolve({ ok: false, error: `${LOCAL_CMD} gave no answer` })
      }
    })
  })
}
