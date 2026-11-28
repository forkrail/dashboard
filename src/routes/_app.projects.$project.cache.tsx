import { createFileRoute, redirect } from '@tanstack/react-router'

/** The project's Cache page was split up: purging is in Settings → Caches, what the cache did and what's kept in Observability → Cache. Older links land on the purging. */
export const Route = createFileRoute('/_app/projects/$project/cache')({
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/projects/$project/settings', params, search: { section: 'caches' }, replace: true })
  },
})
