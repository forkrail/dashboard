import { QueryClient } from '@tanstack/react-query'
import { createRouter as createTanStackRouter } from '@tanstack/react-router'
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query'

import { LoadError } from './components/load-error'
import { DefaultPending } from './components/skeletons'
import { setupWaiting } from './lib/waiting'
import { routeTree } from './routeTree.gen'

export function getRouter() {
  const queryClient = new QueryClient({
    // Pages keep what they loaded for half an hour, so going back to one shows
    // it at once while it refreshes.
    defaultOptions: { queries: { staleTime: 15_000, gcTime: 30 * 60_000, refetchOnWindowFocus: true, retry: 1 } },
  })

  const router = createTanStackRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // The page scrolls inside the shell's panel on wide screens, not the window.
    scrollToTopSelectors: ['#app-main'],
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
    defaultErrorComponent: LoadError,
    // Loaders only start fetching; pages draw at once and show this (or their
    // own placeholder) where data is still on its way.
    defaultPendingComponent: DefaultPending,
  })

  setupRouterSsrQueryIntegration({ router, queryClient })
  // After it: what the server drew without data goes with each page, so the browser's first render matches.
  setupWaiting(router)

  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
