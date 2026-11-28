/*
 * Deploy hooks, the public half: `GET` or `POST /api/deploy-hooks/<project>/<secret>`
 * builds the newest commit of the hook's branch, for a CMS that publishes, a
 * cron service or a script. Not behind the sign-in: the secret in the address
 * is the proof, so anyone holding the address can deploy.
 *
 * The secret is kept nowhere: the project file has its SHA-256
 * (`deploy_hooks[].secret_sha256`, crates/cli/src/deploy_hooks.rs), compared
 * here in constant time, and the control function checks it once more before
 * it starts anything. Calls with a right secret are counted per project and
 * clock hour, across its hooks (60, as the platform this copies allows), in the
 * dashboard's table; wrong ones count for nothing and all get the same 404.
 */

import { createHash, timingSafeEqual } from 'node:crypto'

import { getRequest } from '@tanstack/react-start/server'

import { DEPLOY_HOOK_HOURLY } from '../lib/notify.ts'
import { audited } from './accounts.ts'
import { control, type ControlResult, type DeployHookStarted } from './control.ts'
import { deployHookEntries, refresh } from './state.ts'
import { keys, ttl, update, write } from './web-table.ts'

const PROJECT = /^[a-z0-9-]{1,40}$/
/** The control function makes 40 characters; anything far from that isn't one. */
const SECRET = /^[A-Za-z0-9_-]{16,128}$/
const HOUR = 3_600_000

/** Where this dashboard is, as the asker reached it: for the addresses it hands out. */
export function requestOrigin(request: Request) {
  const url = new URL(request.url)
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? url.host
  const proto = process.env.AWS_LAMBDA_FUNCTION_NAME ? 'https' : (request.headers.get('x-forwarded-proto') ?? url.protocol.replace(':', ''))
  return `${proto}://${host}`
}

/** The same, inside a server function: for a new hook's address and a verification link. */
export const currentOrigin = () => requestOrigin(getRequest())

function answer(status: number, body: unknown, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } })
}

const notFound = () => answer(404, { error: { code: 'not_found', message: 'No deploy hook at this address' } })
const failed = (message: string) => answer(500, { error: { code: 'failed', message } })

/** The hook whose secret this is, compared in constant time; null for none. */
function matching<T extends { secret_sha256: string }>(hooks: T[], secret: string): T | null {
  const hash = createHash('sha256').update(secret).digest()
  let found: T | null = null
  for (const h of hooks) {
    if (!/^[0-9a-f]{64}$/.test(h.secret_sha256)) continue
    if (timingSafeEqual(Buffer.from(h.secret_sha256, 'hex'), hash)) found = h
  }
  return found
}

/** One more trigger for `project` this hour, or false when it has had its 60. */
async function counted(project: string, now: number): Promise<boolean> {
  const hour = new Date(now).toISOString().slice(0, 13)
  return write(
    update(keys.deployHookRate(project, hour), 'ADD #n :one SET #ttl = :ttl', {
      condition: 'attribute_not_exists(#n) OR #n < :limit',
      values: { ':one': 1, ':limit': DEPLOY_HOOK_HOURLY, ':ttl': ttl(now + 2 * HOUR) },
    }),
  )
}

/** Answer a call to a deploy hook's address. `?buildCache=false` builds without the project's build cache. */
export async function trigger(request: Request, project: string, secret: string): Promise<Response> {
  if (!PROJECT.test(project) || !SECRET.test(secret)) return notFound()
  const hook = matching((await deployHookEntries(project)) ?? [], secret)
  if (!hook) return notFound()

  const now = Date.now()
  try {
    if (!(await counted(project, now))) {
      const wait = Math.ceil(((Math.floor(now / HOUR) + 1) * HOUR - now) / 1000)
      return answer(
        429,
        { error: { code: 'rate_limited', message: `${project}'s deploy hooks have started ${DEPLOY_HOOK_HOURLY} deployments this hour, the most an hour allows. Try again in ${Math.ceil(wait / 60)} min.` } },
        { 'retry-after': String(wait) },
      )
    }
  } catch (e) {
    console.error(`deploy hook ${project}/${hook.id}: counting: ${(e as Error).message}`)
    return failed("The dashboard can't reach its database right now; try again in a moment.")
  }

  const noCache = new URL(request.url).searchParams.get('buildCache') === 'false'
  const actor = `deploy hook ${hook.name}`
  let result: ControlResult<DeployHookStarted>
  try {
    result = await control<DeployHookStarted>({ action: 'deploy_hook', project, id: hook.id, secret, no_cache: noCache }, actor, null)
  } catch (e) {
    console.error(`deploy hook ${project}/${hook.id}: ${(e as Error).message}`)
    result = { ok: false, error: 'The control function could not be reached.' }
  } finally {
    refresh()
  }

  const detail = result.ok ? ('skipped' in result.result ? { hook: hook.id, skipped: result.result.skipped } : { hook: hook.id, deployment: result.result.id, no_cache: noCache }) : { hook: hook.id, error: result.error.slice(0, 300) }
  await write(audited({ userId: null, login: actor, ip: request.headers.get('x-real-ip') }, 'deploy_hook', project, detail)).catch((e) => console.error(`deploy hook ${project}/${hook.id}: audit: ${(e as Error).message}`))

  if (!result.ok) return failed(result.error)
  if ('skipped' in result.result) return answer(200, { job: null, skipped: result.result.skipped })
  return answer(200, { job: { id: result.result.id, state: 'PENDING', createdAt: now } })
}
