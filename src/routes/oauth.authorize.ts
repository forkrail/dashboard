import { createFileRoute } from '@tanstack/react-router'

/**
 * Where a chat app (claude.ai, ChatGPT, …) sends its person to connect it (server/mcp/oauth.ts).
 * Behind the sign-in like every page: someone not signed in passes through it first and lands back
 * here. It only leads on to the page that asks them (oauth.approve.tsx), with what the app asked
 * exactly as it wrote it.
 */
export const Route = createFileRoute('/oauth/authorize')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { packAsk } = await import('../server/mcp/oauth.ts')
        const ask = packAsk(new URL(request.url).search)
        if (ask === null) return new Response('That address is too long. Start again from the app.\n', { status: 414, headers: { 'content-type': 'text/plain; charset=utf-8' } })
        return new Response(null, { status: 302, headers: { location: `/oauth/approve?ask=${ask}`, 'cache-control': 'no-store' } })
      },
    },
  },
})
