import { createFileRoute } from '@tanstack/react-router'

/**
 * `https://forkrail.com/download/mac`: Forkrail.app, the installer in a window of its own, as the
 * newest release's Forkrail.dmg on GitHub. A redirect like `/install` (routes/install.ts), and a
 * site page as it is (server/site.ts).
 */
export const MAC_APP = 'https://github.com/soorower/forkrail-cli/releases/latest/download/Forkrail.dmg'

const handle = () => new Response(null, { status: 302, headers: { location: MAC_APP, 'cache-control': 'public, max-age=300' } })

export const Route = createFileRoute('/download/mac')({
  server: { handlers: { GET: handle } },
})
