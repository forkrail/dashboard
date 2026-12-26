import { createFileRoute } from '@tanstack/react-router'

/**
 * The MCP server chat apps (claude.ai, ChatGPT, …) reach with an access token from their person's
 * sign-in (server/mcp/server.ts, server/mcp/oauth.ts).
 */
const server = () => import('../server/mcp/server.ts')

export const Route = createFileRoute('/mcp')({
  server: {
    handlers: {
      POST: async ({ request }) => (await server()).post(request),
      GET: async () => (await server()).notAllowed(),
      DELETE: async () => (await server()).notAllowed(),
      OPTIONS: async () => (await import('../server/mcp/routes.ts')).preflight(),
    },
  },
})
