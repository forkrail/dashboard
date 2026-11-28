import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

/**
 * Whether `/` shows the public landing page: the request is on the site's own
 * host (server/site.ts). Everywhere else `/` is the dashboard, as before.
 */
export const siteView = createServerFn({ method: 'GET' }).handler(async () => {
  const site = await import('../server/site.ts')
  const request = getRequest()
  const host = (request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? new URL(request.url).host).toLowerCase()
  return { landing: site.isPublicHost(host) }
})
