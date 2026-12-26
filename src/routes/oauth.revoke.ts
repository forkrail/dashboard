import { createFileRoute } from '@tanstack/react-router'

/** A chat app signs itself out (RFC 7009; server/mcp/oauth.ts). */
const routes = () => import('../server/mcp/routes.ts')

export const Route = createFileRoute('/oauth/revoke')({
  server: {
    handlers: {
      POST: async ({ request }) => (await routes()).revokeRoute(request),
      OPTIONS: async () => (await routes()).preflight(),
    },
  },
})
