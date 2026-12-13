import { SITE_ORIGIN } from '#/site/links'

const DEFAULT_TITLE = 'forkrail: the open-source alternative to Vercel and Netlify, on your own AWS'
const DEFAULT_DESCRIPTION =
  'Free, open-source hosting for websites and APIs that runs in your own AWS account: git deploys, preview URLs, instant rollbacks, a firewall and spend limits, billed by AWS at cost.'

type HeadOptions = {
  /** The page's path (`/docs/domains`): its canonical address and og:url, on the site's own host. */
  path?: string
  /** Per-page clean Markdown mirror (e.g. `/docs/domains.md`, `/frameworks/fastapi.md`, `/index.md`). */
  markdownPath?: string
  /** og:type: `article` for a docs page, `website` otherwise. */
  type?: 'website' | 'article'
  /** Structured data for search engines (schema.org objects), each its own JSON-LD script. */
  jsonLd?: Record<string, unknown>[]
}

/**
 * A JSON-LD entry for `meta`. The router renders `{ 'script:ld+json': data }` as a
 * `<script type="application/ld+json">`, but react-router's `head` types `meta` as `<meta>` props only.
 */
function ldJson(data: Record<string, unknown>) {
  return { 'script:ld+json': data } as unknown as { name: string; content: string }
}

/**
 * The public pages' head: indexable (the dashboard's root says noindex), with a title and summary,
 * canonical address, link-preview tags, and discovery links to llms.txt, llms-full.txt,
 * per-page Markdown mirrors, and sitemap.xml.
 */
export function siteHead(title = DEFAULT_TITLE, description?: string, options: HeadOptions = {}) {
  const summary = (description ?? DEFAULT_DESCRIPTION).replace(/`/g, '')
  const url = options.path ? `${SITE_ORIGIN}${options.path}` : undefined
  const links: { rel: string; href: string; type?: string; title?: string }[] = [
    ...(url ? [{ rel: 'canonical', href: url }] : []),
    { rel: 'alternate', type: 'text/plain', href: '/llms.txt', title: 'forkrail llms.txt' },
    { rel: 'alternate', type: 'text/markdown', href: '/llms-full.txt', title: 'forkrail full documentation (Markdown)' },
    { rel: 'sitemap', type: 'application/xml', href: '/sitemap.xml' },
    ...(options.markdownPath
      ? [{ rel: 'alternate', type: 'text/markdown', href: options.markdownPath, title: `${title} (Markdown)` }]
      : []),
  ]
  return {
    meta: [
      { title },
      { name: 'robots', content: 'index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1' },
      { name: 'description', content: summary },
      ...(url
        ? [
            { property: 'og:type', content: options.type ?? 'website' },
            { property: 'og:site_name', content: 'forkrail' },
            { property: 'og:title', content: title },
            { property: 'og:description', content: summary },
            { property: 'og:url', content: url },
            { name: 'twitter:card', content: 'summary' },
            { name: 'twitter:title', content: title },
            { name: 'twitter:description', content: summary },
          ]
        : []),
      ...(options.jsonLd ?? []).map(ldJson),
    ],
    links,
  }
}
