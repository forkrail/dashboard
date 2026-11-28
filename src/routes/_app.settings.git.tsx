import { createFileRoute, redirect } from '@tanstack/react-router'

import { NEW_PROJECT } from '#/lib/git'

/**
 * Where GitHub sends someone back after they install forkrail's app on an
 * account, or change which repositories it reaches (the app's setup URL,
 * crates/cli/src/github.rs). Where they came from rides along as `state`: a
 * project's name, and they land back on its Git settings, where the
 * repositories are now listed; or `NEW_PROJECT`, for the New project page.
 */
export const Route = createFileRoute('/_app/settings/git')({
  validateSearch: (search: Record<string, unknown>) => ({ state: typeof search.state === 'string' ? search.state : undefined }),
  beforeLoad: ({ search }) => {
    if (search.state === NEW_PROJECT) throw redirect({ to: '/new' })
    if (search.state && /^[a-z0-9-]{1,40}$/.test(search.state)) throw redirect({ to: '/projects/$project/settings', params: { project: search.state }, hash: 'git' })
    throw redirect({ to: '/' })
  },
})
