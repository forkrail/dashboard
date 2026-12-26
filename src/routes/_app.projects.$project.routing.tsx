import { createFileRoute, redirect } from '@tanstack/react-router'

/** Where the Routing section was before it joined CDN: its addresses still open the same pages. */
export const Route = createFileRoute('/_app/projects/$project/routing')({
  beforeLoad: ({ params, location }) => {
    const rest = location.pathname.replace(/^\/projects\/[^/]+\/routing/, '')
    const to = rest.startsWith('/redirects') ? '/projects/$project/cdn/redirects' : rest.startsWith('/rules') ? '/projects/$project/cdn/rules' : '/projects/$project/cdn/routing-order'
    throw redirect({ to, params: { project: params.project }, replace: true })
  },
})
