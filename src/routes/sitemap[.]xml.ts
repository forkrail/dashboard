import { createFileRoute } from '@tanstack/react-router'
import { buildSitemapXml } from '#/server/site-discovery'
import { SITE_ORIGIN } from '#/site/links'

/**
 * `/sitemap.xml`: every public page of the site (landing, docs, frameworks, comparisons, and
 * llms.txt exports) for search engines and AI crawlers.
 */
export function sitemap(): string {
  return buildSitemapXml(SITE_ORIGIN)
}

const handle = () =>
  new Response(sitemap(), {
    headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' },
  })

export const Route = createFileRoute('/sitemap.xml')({
  server: { handlers: { GET: handle } },
})
