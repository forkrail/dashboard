import { createFileRoute } from '@tanstack/react-router'

/**
 * `curl -fsSL https://forkrail.com/install | sh`: the forkrail CLI's installer, from the newest
 * release on GitHub. A redirect, so the script and its checksums have one home (curl's -L follows
 * it). A site page (server/site.ts): on the dashboard's own address it moves to the site's, and a
 * self-hosted dashboard, which has no site, has none.
 */
export const INSTALL_SCRIPT = 'https://github.com/soorower/forkrail-cli/releases/latest/download/install.sh'

const handle = () => new Response(null, { status: 302, headers: { location: INSTALL_SCRIPT, 'cache-control': 'public, max-age=300' } })

export const Route = createFileRoute('/install')({
  server: { handlers: { GET: handle } },
})
