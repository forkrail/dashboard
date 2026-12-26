/*
 * Every request the server answers passes through here: no framing by other
 * sites, CSRF checks for server functions (what Start does by default when this
 * file doesn't exist) and for the routes (`cross-site.ts`), then the sign-in gate
 * (`server/auth.ts`). Static files are
 * served before this, by the router from S3 or by Nitro, and need no session.
 * Every server function then runs inside demo values (`server/demo.ts`), which
 * do nothing unless the asking browser has them on.
 */

import { createCsrfMiddleware, createMiddleware, createStart } from '@tanstack/react-start'
import { crossSite } from './cross-site.ts'
import { withSecurityHeaders } from './security-headers.ts'
import { ASKING } from './server/mcp/paths.ts'

const csrf = createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === 'serverFn' })

const ownPages = createMiddleware().server(async ({ request, pathname, next, handlerType }) => crossSite(request, pathname, handlerType) ?? next())

const gate = createMiddleware().server(async ({ request, pathname, next, handlerType }) => {
  const auth = await import('./server/auth.ts')
  return (await auth.gate(request, pathname, handlerType)) ?? next()
})

// No page here is another site's to frame. Every deployed app shares the dashboard's site, so a
// frame on one could slip a one-click approval (a terminal sign-in, a deploy) under a signed-in
// person's pointer. A response whose headers are fixed (a fetched one) is left as it is.
const unframed = createMiddleware().server(async ({ pathname, next }) => {
  const result = await next()
  try {
    result.response?.headers.set('x-frame-options', 'DENY')
    result.response?.headers.append('content-security-policy', "frame-ancestors 'none'")
    // A tab the dashboard opens (an app, a deployment) can't reach back into it through `window.opener`.
    // The page that asks about a chat app is the one others open: an app may wait for the answer in the window
    // it opened it from, which the rule would cut off. That window can't read the page.
    if (!ASKING.includes(pathname)) result.response?.headers.set('cross-origin-opener-policy', 'same-origin')
    // HTTPS only, nosniff and the referrer rule (`security-headers.ts`).
    if (result.response) withSecurityHeaders(result.response.headers)
  } catch {}
  return result
})

// With demo values on (lib/view-mode.ts), what's sent in is swapped back to the real names and what
// comes out is swapped to demo ones: the calls made while a page renders on the server, too.
const demoValues = createMiddleware({ type: 'function' }).server(async (ctx) => {
  const { around } = await import('./server/demo.ts')
  const name = (ctx as { serverFnMeta?: { name?: string } }).serverFnMeta?.name
  return (await around(name, ctx.data, ctx.next as never)) as never
})

export const startInstance = createStart(() => ({ requestMiddleware: [unframed, csrf, ownPages, gate], functionMiddleware: [demoValues] }))
