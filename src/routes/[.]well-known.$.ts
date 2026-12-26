import { createFileRoute } from '@tanstack/react-router'

/**
 * Where a chat app learns how to sign in to the dashboard's MCP server (server/mcp/oauth.ts): the
 * protected resource's metadata (RFC 9728) and the authorization server's (RFC 8414). Anything
 * else under /.well-known isn't here.
 */
const routes = () => import('../server/mcp/routes.ts')

export const Route = createFileRoute('/.well-known/$')({
  server: {
    handlers: {
      GET: async ({ request, params }) => (await routes()).wellKnown(request, params._splat ?? ''),
      OPTIONS: async () => (await routes()).preflight(),
    },
  },
})
