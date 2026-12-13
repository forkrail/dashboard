/*
 * The public site: the landing page, docs and comparisons (src/site). It has a
 * host of its own, separate from the dashboard's: DASHBOARD_PUBLIC_SITE on the
 * dashboard's project names it (forkrail.com uses `www.forkrail.com`; several,
 * comma-separated). Unset, there is no site: a self-hosted dashboard stays
 * private and never shows forkrail's own pages.
 *
 * On the site's host `/` is the landing page and the site's pages are anyone's;
 * everything else there moves to the dashboard's own address (the GitHub App's
 * callback host), where signing in happens as before. On the dashboard's address
 * the site's pages move to the site's host.
 */

export const publicHosts = (process.env.DASHBOARD_PUBLIC_SITE ?? '')
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter((h) => h && h !== '1' && h !== 'true' && h !== 'on')

export const publicSite = publicHosts.length > 0

export function isPublicHost(host: string): boolean {
  return publicHosts.includes(host.toLowerCase())
}

/** The site's own pages; `/` is the landing page on the site's host only (routes/_app.tsx). `/install` and `/install.ps1` are the CLI's installers (routes/install.ts, routes/install[.]ps1.ts), `/download/mac` the Mac app (routes/download.mac.ts), `/sitemap.xml`, `/robots.txt`, `/llms.txt`, `/llms-full.txt`, and `/ai.txt` for search engines and AI agents. */
export function sitePage(pathname: string): boolean {
  return (
    pathname === '/sitemap.xml' ||
    pathname === '/robots.txt' ||
    pathname === '/llms.txt' ||
    pathname === '/.well-known/llms.txt' ||
    pathname === '/llms-full.txt' ||
    pathname === '/ai.txt' ||
    pathname === '/install' ||
    pathname === '/install.ps1' ||
    pathname === '/download/mac' ||
    pathname === '/docs' ||
    pathname.startsWith('/docs/') ||
    pathname === '/frameworks' ||
    pathname.startsWith('/frameworks/') ||
    pathname === '/compare' ||
    pathname.startsWith('/compare/')
  )
}
