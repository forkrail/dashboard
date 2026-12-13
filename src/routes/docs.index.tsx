import { createFileRoute } from '@tanstack/react-router'
import { DOC_PAGES } from '#/site/data/docs'
import { docHead } from '#/site/doc-head'
import { DocsPage } from '#/site/pages/DocsPage'
import { SiteShell } from '#/site/shell'

export const Route = createFileRoute('/docs/')({
  head: () => docHead(DOC_PAGES[0]),
  component: () => (
    <SiteShell>
      <DocsPage />
    </SiteShell>
  ),
})
