import { useEffect, useState, type CSSProperties } from 'react'
import { Outlet, createFileRoute, useRouterState } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getCookie } from '@tanstack/react-start/server'

import { fetchBlurNames, q } from '#/lib/api'
import { SidebarInset, SidebarProvider } from '#/components/ui/sidebar'
import { AppSidebar } from '#/components/app-sidebar'
import { CommandMenu } from '#/components/command-menu'
import { DeploymentActionHost } from '#/components/actions'
import { ScreenshotHost } from '#/components/screenshot'
import { Topbar } from '#/components/topbar'
import { Shortcuts } from '#/components/shortcuts'
import { siteView } from '#/lib/site-view'
import { SiteShell } from '#/site/shell'
import { HomePage } from '#/site/pages/HomePage'
import { siteHead } from '#/site/head'
import { SITE_ORIGIN } from '#/site/links'
import { ViewModeProvider } from '#/components/demo'
import { VIEW_COOKIE, VIEW_OFF, parseView } from '#/lib/view-mode'

/** The sidebar remembers being collapsed in a cookie, so the server renders it that way. */
const sidebarOpen = createServerFn({ method: 'GET' }).handler(async () => getCookie('sidebar_state') !== 'false')

/** Demo values on or off for this browser (lib/view-mode.ts), read from its cookie so the first render already knows. */
const viewMode = createServerFn({ method: 'GET' }).handler(async () => parseView(getCookie(VIEW_COOKIE)))

export const Route = createFileRoute('/_app')({
  loader: async ({ context, location }) => {
    // `/` for a signed-out visitor, with the public site on: the landing page (lib/site-view.ts).
    const landing = location.pathname === '/' ? (await siteView().catch(() => ({ landing: false }))).landing : false
    if (landing) return { open: true, landing, view: VIEW_OFF, blurNames: null }
    // The sidebar fills in its team and projects when they arrive; only the cookie is waited for.
    void context.queryClient.prefetchQuery(q.shell())
    void context.queryClient.prefetchQuery(q.projectNames())
    void context.queryClient.prefetchQuery(q.projectTitles())
    // What's paused, for the banner (components/spend.tsx).
    void context.queryClient.prefetchQuery(q.spend())
    const [open, view] = await Promise.all([sidebarOpen(), viewMode()])
    // With blur on, the names it covers come with the page, so nothing real is drawn before they're known.
    const blurNames = view.blur ? (await fetchBlurNames({ data: { kinds: view.kinds.join('') } }).catch(() => ({ names: [] }))).names : null
    return { open, landing, view, blurNames }
  },
  head: ({ loaderData }) =>
    loaderData?.landing
      ? siteHead(undefined, undefined, {
          path: '/',
          markdownPath: '/index.md',
          jsonLd: [
            {
              '@context': 'https://schema.org',
              '@type': 'WebSite',
              name: 'forkrail',
              url: SITE_ORIGIN,
            },
            {
              '@context': 'https://schema.org',
              '@type': 'SoftwareApplication',
              name: 'forkrail',
              applicationCategory: 'DeveloperApplication',
              operatingSystem: 'AWS',
              license: 'https://www.apache.org/licenses/LICENSE-2.0',
              isAccessibleForFree: true,
              url: SITE_ORIGIN,
              offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
            },
          ],
        })
      : {},
  staleTime: Infinity,
  shouldReload: false,
  component: AppShell,
})

/**
 * The sidebar sits on the canvas; the page is a raised panel beside it that
 * scrolls on its own, so the frame and the top bar stay put. On phones the
 * panel fills the screen and the window scrolls.
 */
function AppShell() {
  const { open, landing, view, blurNames } = Route.useLoaderData()
  // Where the page is, not where it's going: leaving the landing page for /docs or /compare, this
  // still renders until they're ready, and the location already says the new path. Read that, and
  // the dashboard would flash for a moment on the public site and ask for its data, refused there.
  const pathname = useRouterState({ select: (s) => (s.resolvedLocation ?? s.location).pathname })
  if (landing && pathname === '/') {
    return (
      <SiteShell>
        <HomePage />
      </SiteShell>
    )
  }
  return (
    <ViewModeProvider value={view} blurNames={blurNames}>
      <Dashboard open={open} />
    </ViewModeProvider>
  )
}

function Dashboard({ open }: { open: boolean }) {
  const [search, setSearch] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearch((s) => !s)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    // Collapsed, the sidebar is a 72 px rail: 56 for its buttons and the frame's 8 on each side.
    // The page starts right at its edge (the preset adds 8 more there, which left the icons off centre).
    <SidebarProvider defaultOpen={open} style={{ '--sidebar-width-icon': '3.5rem' } as CSSProperties}>
      <AppSidebar variant="inset" onSearch={() => setSearch(true)} />
      <SidebarInset
        id="app-main"
        data-scroll-restoration-id="app-main"
        className="scroll-thin min-w-0 md:h-[calc(100svh-1rem)] md:overflow-y-auto md:peer-data-[variant=inset]:shadow-panel md:peer-data-[collapsible=icon]:ml-0!"
      >
        <Topbar />
        <div className="flex min-w-0 flex-1 flex-col">
          <Outlet />
        </div>
      </SidebarInset>
      <CommandMenu open={search} onOpenChange={setSearch} />
      {/* The dialogs a toast's button opens (a save's "Redeploy production"), whatever page is open. */}
      <DeploymentActionHost />
      <ScreenshotHost />
      <Shortcuts />
    </SidebarProvider>
  )
}
