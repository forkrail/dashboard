/*
 * A change (anything but GET and HEAD) from a page of another origin is refused, before the gate
 * (src/start.ts). An install's apps are on the dashboard's own site, so the browser's SameSite
 * rule sends the dashboard's cookies along with a form one of them posts here. Start already
 * refuses a server function called from anywhere but the dashboard's own pages; this does the
 * same for the routes (signing out, a protected deployment's password), but for those that prove
 * themselves another way (a build's key, GitHub's signature, a deploy hook's secret, a
 * terminal's token, a chat app's).
 */

import { MCP_OPEN } from './server/mcp/paths.ts'

/** Routes that prove themselves another way than the session cookie, so another site may call them. */
const SELF_PROVING = [/^\/api\/builds\/[0-9a-f]{8}\/log$/, /^\/api\/github\/webhook$/, /^\/api\/deploy-hooks\/[^/]+\/[^/]+$/, /^\/api\/v1\//, MCP_OPEN]

const refused = () =>
  new Response('This change came from another site, so it was refused.\n', { status: 403, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } })

/** The host the request was sent to, as the browser named it. */
function hostOf(request: Request): string {
  return (request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? new URL(request.url).host).toLowerCase()
}

/** A refusal for a change to a route from another site's page, or null. */
export function crossSite(request: Request, pathname: string, handlerType: string): Response | null {
  if (handlerType === 'serverFn') return null
  const method = request.method.toUpperCase()
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null
  if (SELF_PROVING.some((re) => re.test(pathname))) return null
  // A browser says where a request comes from: a page of this origin, or the person typing (`none`).
  const site = request.headers.get('sec-fetch-site')
  if (site !== null && site !== 'same-origin' && site !== 'none') return refused()
  const origin = request.headers.get('origin')
  if (origin !== null) {
    let from = ''
    try {
      from = new URL(origin).host.toLowerCase()
    } catch {}
    if (from !== hostOf(request)) return refused()
  }
  // Neither (a terminal, a script): no browser's cookies come with it unasked.
  return null
}
