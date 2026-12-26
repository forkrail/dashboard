import { createFileRoute } from '@tanstack/react-router'

/** A chat app trades its one-time code, or its refresh token, for tokens (server/mcp/oauth.ts). */
const routes = () => import('../server/mcp/routes.ts')

export const Route = createFileRoute('/oauth/token')({
  server: {
    handlers: {
      POST: async ({ request }) => (await routes()).tokenRoute(request),
      OPTIONS: async () => (await routes()).preflight(),
    },
  },
})
