/** Where the site sends people to get forkrail: one place, so the landing, navbar and footer agree. */

/** The CLI's installer for macOS and Linux (routes/install.ts redirects to the newest release's install.sh). */
export const INSTALL_COMMAND = 'curl -fsSL https://forkrail.com/install | sh'

/** The CLI's installer for Windows, in PowerShell (routes/install[.]ps1.ts redirects to the newest release's install.ps1). */
export const WINDOWS_INSTALL_COMMAND = 'irm https://forkrail.com/install.ps1 | iex'

/** Forkrail.app for macOS (routes/download.mac.ts redirects to the newest release's Forkrail.dmg). */
export const MAC_DOWNLOAD = '/download/mac'

/** The public repository: releases, the installer and the Mac app. */
export const GITHUB_URL = 'https://github.com/forkrail/forkrail'

/** The public site's address: canonical links, the sitemap and structured data name pages under it. */
export const SITE_ORIGIN = 'https://www.forkrail.com'
