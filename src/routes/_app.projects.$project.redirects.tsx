import { createFileRoute, redirect } from '@tanstack/react-router'

/** Where bulk redirects were before the Routing section: kept so old links still work. */
export const Route = createFileRoute('/_app/projects/$project/redirects')({
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/projects/$project/routing/redirects', params: { project: params.project }, replace: true })
  },
})
