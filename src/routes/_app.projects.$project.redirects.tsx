import { createFileRoute, redirect } from '@tanstack/react-router'

/** Where bulk redirects were before they joined CDN: kept so old links still work. */
export const Route = createFileRoute('/_app/projects/$project/redirects')({
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/projects/$project/cdn/redirects', params: { project: params.project }, replace: true })
  },
})
