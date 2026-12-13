import { createFileRoute } from '@tanstack/react-router'
import { buildRobotsTxt } from '#/server/site-discovery'
import { SITE_ORIGIN } from '#/site/links'

/**
 * `/robots.txt`: welcomes search engines and AI agents on the public site, lists the sitemap and
 * llms.txt, and disallows private dashboard paths. On the dashboard's own address, `server/auth.ts`
 * answers `Disallow: /` directly.
 */
const ROBOTS = buildRobotsTxt(SITE_ORIGIN, true)

const handle = () =>
  new Response(ROBOTS, {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' },
  })

export const Route = createFileRoute('/robots.txt')({
  server: { handlers: { GET: handle } },
})
