import { Outlet, createFileRoute } from '@tanstack/react-router'

import { Page } from '#/components/common'
import { CdnTabs } from '#/components/cdn-section'
import { rangeSearch } from '#/lib/observability'

/** A project's CDN section: Overview, Cache, Redirects and Routing rules (components/cdn-section.tsx). */
export const Route = createFileRoute('/_app/projects/$project/cdn')({
  validateSearch: rangeSearch,
  component: ProjectCdn,
})

/** One step denser than other pages (styles.css `.dense`): a short title, the tabs and the window on one row. */
function ProjectCdn() {
  const { project } = Route.useParams()
  return (
    <Page className="dense md:pt-6">
      <h1 className="display mb-2 text-3xl text-foreground">CDN</h1>
      <CdnTabs project={project} />
      <Outlet />
    </Page>
  )
}
