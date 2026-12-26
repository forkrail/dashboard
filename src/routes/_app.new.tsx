import { createFileRoute } from '@tanstack/react-router'

import { Page } from '#/components/common'
import { NewProjectWays, Templates } from '#/components/new-project'

export const Route = createFileRoute('/_app/new')({
  // `template` opens that template's dialog, `open` that way in (git, terminal): from the Projects page with none yet.
  validateSearch: (search: Record<string, unknown>): { template?: string; open?: 'git' | 'terminal' } => ({
    ...(typeof search.template === 'string' ? { template: search.template } : {}),
    ...(search.open === 'git' || search.open === 'terminal' ? { open: search.open } : {}),
  }),
  head: () => ({ meta: [{ title: 'New project – forkrail' }] }),
  component: NewProject,
})

function NewProject() {
  const { template, open } = Route.useSearch()
  return (
    <Page className="max-w-[1080px]">
      <div className="mb-8">
        <h1 className="display text-3xl">New project</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">Import a Git repository, deploy from your terminal, or upload a folder. Your vercel.json works as it is.</p>
      </div>
      <NewProjectWays start={open} />
      <Templates named={template} />
    </Page>
  )
}
