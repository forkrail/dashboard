import { docHref, type DocPage } from '#/site/data/docs'
import { siteHead } from '#/site/head'
import { SITE_ORIGIN } from '#/site/links'

/**
 * A docs page's head: its own title and description, its canonical address, and structured data
 * (a TechArticle and the breadcrumb Docs › page) so search results can show where it sits.
 */
export function docHead(page: DocPage) {
  const path = docHref(page.slug)
  const url = `${SITE_ORIGIN}${path}`
  const title = `${page.seoTitle ?? page.title} | forkrail docs`
  const crumbs = [
    { '@type': 'ListItem', position: 1, name: 'Docs', item: `${SITE_ORIGIN}/docs` },
    ...(page.slug === 'introduction' ? [] : [{ '@type': 'ListItem', position: 2, name: page.title, item: url }]),
  ]
  return siteHead(title, page.description, {
    path,
    markdownPath: `/docs/${page.slug}.md`,
    type: 'article',
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: page.seoTitle ?? page.title,
        description: page.description,
        url,
        inLanguage: 'en',
        articleSection: page.category,
        isPartOf: { '@type': 'WebSite', name: 'forkrail', url: SITE_ORIGIN },
        publisher: { '@type': 'Organization', name: 'forkrail', url: SITE_ORIGIN, logo: `${SITE_ORIGIN}/favicon.svg` },
      },
      { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs },
    ],
  })
}
