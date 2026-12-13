import { createFileRoute, notFound } from '@tanstack/react-router'
import { getFrameworkGuide } from '#/site/data/frameworks'
import { siteHead } from '#/site/head'
import { SITE_ORIGIN } from '#/site/links'
import { FrameworkGuidePage } from '#/site/pages/FrameworkGuidePage'
import { SiteShell } from '#/site/shell'

export const Route = createFileRoute('/frameworks/$slug')({
  loader: ({ params }) => {
    if (!getFrameworkGuide(params.slug)) throw notFound()
  },
  head: ({ params }) => {
    const f = getFrameworkGuide(params.slug)
    if (!f) return {}
    const path = `/frameworks/${f.slug}`
    const url = `${SITE_ORIGIN}${path}`
    const desc = f.summary.replace(/`/g, '')
    return siteHead(`${f.headline} | forkrail`, desc, {
      path,
      type: 'article',
      markdownPath: `${path}.md`,
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'TechArticle',
          headline: f.headline,
          description: desc,
          url,
          inLanguage: 'en',
          articleSection: f.category,
          isPartOf: { '@type': 'WebSite', name: 'forkrail', url: SITE_ORIGIN },
          publisher: { '@type': 'Organization', name: 'forkrail', url: SITE_ORIGIN, logo: `${SITE_ORIGIN}/favicon.svg` },
        },
        {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Frameworks', item: `${SITE_ORIGIN}/frameworks` },
            { '@type': 'ListItem', position: 2, name: f.name, item: url },
          ],
        },
      ],
    })
  },
  component: FrameworkRoute,
})

function FrameworkRoute() {
  const { slug } = Route.useParams()
  return (
    <SiteShell>
      <FrameworkGuidePage slug={slug} />
    </SiteShell>
  )
}
