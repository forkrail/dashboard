import { createFileRoute } from '@tanstack/react-router'

/** A chat app without a metadata address of its own registers here first (server/mcp/oauth.ts). */
const routes = () => import('../server/mcp/routes.ts')

export const Route = createFileRoute('/oauth/register')({
  server: {
    handlers: {
      POST: async ({ request }) => (await routes()).registerRoute(request),
      OPTIONS: async () => (await routes()).preflight(),
    },
  },
})
