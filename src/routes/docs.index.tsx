import { createFileRoute } from '@tanstack/react-router'
import { getDocPage } from '#/site/data/docs'
import { siteHead } from '#/site/head'
import { DocsPage } from '#/site/pages/DocsPage'
import { SiteShell } from '#/site/shell'

export const Route = createFileRoute('/docs/')({
  head: () => {
    const page = getDocPage(undefined)
    return siteHead(`${page.title} – forkrail docs`, page.summary)
  },
  component: () => (
    <SiteShell>
      <DocsPage />
    </SiteShell>
  ),
})
