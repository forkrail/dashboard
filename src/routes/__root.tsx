import { HeadContent, Scripts, createRootRouteWithContext, useMatches } from '@tanstack/react-router'
import type { QueryClient } from '@tanstack/react-query'

import { ThemeProvider, getThemeInitScript } from '#/lib/theme'
import { platformInitScript } from '#/site/platform'
import { NotFoundPage } from '#/components/common'
import { Toaster } from '#/components/ui/sonner'
import { TooltipProvider } from '#/components/ui/tooltip'

import appCss from '../styles.css?url'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'forkrail' },
      { name: 'robots', content: 'noindex, nofollow' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      // The logo's white squares on a black tile. `v` changes with it: browsers keep a favicon for long.
      { rel: 'icon', href: '/favicon.svg?v=3', type: 'image/svg+xml' },
    ],
  }),
  shellComponent: RootDocument,
  notFoundComponent: NotFoundPage,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  const isSite = useMatches().some(
    (m) =>
      m.routeId.startsWith('/docs') ||
      m.routeId.startsWith('/compare') ||
      m.routeId.startsWith('/frameworks') ||
      (m.routeId === '/_app' && Boolean((m.loaderData as { landing?: boolean } | undefined)?.landing)),
  )
  const scope = isSite ? 'site' : 'dashboard'
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: getThemeInitScript(scope) }} />
        <script dangerouslySetInnerHTML={{ __html: platformInitScript }} />
      </head>
      <body>
        <ThemeProvider scope={scope}>
          <TooltipProvider delayDuration={200}>
            {children}
            <Toaster position="bottom-right" />
          </TooltipProvider>
        </ThemeProvider>
        <Scripts />
      </body>
    </html>
  )
}
