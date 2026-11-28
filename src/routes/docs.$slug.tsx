import { createFileRoute } from '@tanstack/react-router'
import { getDocPage } from '#/site/data/docs'
import { siteHead } from '#/site/head'
import { DocsPage } from '#/site/pages/DocsPage'
import { SiteShell } from '#/site/shell'

export const Route = createFileRoute('/docs/$slug')({
  head: ({ params }) => {
    const page = getDocPage(params.slug)
    return siteHead(`${page.title} – forkrail docs`, page.summary)
  },
  component: DocsRoute,
})

function DocsRoute() {
  const { slug } = Route.useParams()
  return (
    <SiteShell>
      <DocsPage slug={slug} />
    </SiteShell>
  )
}
