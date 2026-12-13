import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { DOC_REDIRECTS, getDocPage } from '#/site/data/docs'
import { docHead } from '#/site/doc-head'
import { DocsPage } from '#/site/pages/DocsPage'
import { SiteShell } from '#/site/shell'

export const Route = createFileRoute('/docs/$slug')({
  loader: ({ params }) => {
    // The introduction is /docs itself, and a page that moved keeps its old address as a redirect.
    if (params.slug === 'introduction') throw redirect({ to: '/docs', statusCode: 301 })
    const moved = DOC_REDIRECTS[params.slug]
    if (moved) throw redirect({ to: '/docs/$slug', params: { slug: moved }, statusCode: 301 })
    if (!getDocPage(params.slug)) throw notFound()
  },
  head: ({ params }) => {
    const page = getDocPage(params.slug)
    return page ? docHead(page) : {}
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
