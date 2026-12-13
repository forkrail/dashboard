import { createFileRoute } from '@tanstack/react-router'
import { siteHead } from '#/site/head'
import { SITE_ORIGIN } from '#/site/links'
import { FrameworksHubPage } from '#/site/pages/FrameworksHubPage'
import { SiteShell } from '#/site/shell'

export const Route = createFileRoute('/frameworks/')({
  head: () =>
    siteHead(
      'Frameworks – forkrail',
      'Deploy SvelteKit, Astro, Nuxt, TanStack Start, React Router, Remix, Vite, Next.js, FastAPI, Django, Flask, Express, Hono, Go, and Rust on your own AWS account.',
      {
        path: '/frameworks',
        markdownPath: '/frameworks.md',
        jsonLd: [
          {
            '@context': 'https://schema.org',
            '@type': 'CollectionPage',
            name: 'forkrail Frameworks & Runtimes',
            url: `${SITE_ORIGIN}/frameworks`,
            isPartOf: { '@type': 'WebSite', name: 'forkrail', url: SITE_ORIGIN },
          },
        ],
      },
    ),
  component: () => (
    <SiteShell>
      <FrameworksHubPage />
    </SiteShell>
  ),
})
