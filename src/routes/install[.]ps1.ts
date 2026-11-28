import { createFileRoute } from '@tanstack/react-router'

/**
 * `irm https://forkrail.com/install.ps1 | iex`: the forkrail CLI's installer for Windows, from the
 * newest release on GitHub. A redirect like `/install` (routes/install.ts): PowerShell's
 * Invoke-RestMethod follows it and hands the script to Invoke-Expression as text. A site page
 * (server/site.ts).
 */
export const WINDOWS_INSTALL_SCRIPT = 'https://github.com/soorower/forkrail-cli/releases/latest/download/install.ps1'

const handle = () => new Response(null, { status: 302, headers: { location: WINDOWS_INSTALL_SCRIPT, 'cache-control': 'public, max-age=300' } })

export const Route = createFileRoute('/install.ps1')({
  server: { handlers: { GET: handle } },
})
