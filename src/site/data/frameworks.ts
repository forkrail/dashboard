import type { FrameworkSlug } from '#/site/brand'
import type { SupportState } from '#/site/data/comparisons'
import type { DocSection } from '#/site/data/docs'

export type FrameworkCategory = 'Websites & full-stack' | 'APIs & backends'

export type FrameworkCapability = {
  label: string
  state: SupportState
  detail: string
}

export type FrameworkGuide = {
  slug: FrameworkSlug
  name: string
  category: FrameworkCategory
  shortNote: string
  headline: string
  summary: string
  status: 'Production ready' | 'Beta'
  beta?: boolean
  specs: {
    adapter: string
    runtime: string
    detection: string
    memory: string
  }
  capabilities: FrameworkCapability[]
  sections: DocSection[]
  relatedDocs: { label: string; to: string }[]
}

export const FRAMEWORK_CATEGORIES: FrameworkCategory[] = ['Websites & full-stack', 'APIs & backends']

export const FRAMEWORK_GUIDES: FrameworkGuide[] = [
  /* ── Websites & full-stack ───────────────────────────────────── */
  {
    slug: 'sveltekit',
    name: 'SvelteKit',
    category: 'Websites & full-stack',
    shortNote: '@sveltejs/adapter-vercel · ssr + isr + images',
    headline: 'Deploy SvelteKit on forkrail',
    summary:
      'Keep `@sveltejs/adapter-vercel` or `adapter-auto` unchanged. forkrail imports the Build Output directly for SSR, streaming, ISR, image optimization, and skew protection inside your AWS account.',
    status: 'Production ready',
    specs: {
      adapter: '@sveltejs/adapter-vercel or adapter-auto',
      runtime: 'Node.js 24 (arm64) or Static S3',
      detection: 'package.json (@sveltejs/kit)',
      memory: '1,024 MB recommended for SSR',
    },
    capabilities: [
      { label: 'SSR & streaming', state: 'yes', detail: 'Full streaming SSR, form actions, hooks, and $env' },
      { label: 'ISR caching', state: 'yes', detail: 'Per-route config.isr cached in the regional router' },
      { label: 'Image optimization', state: 'yes', detail: 'Adapter images config served via /_vercel/image' },
      { label: 'Skew protection', state: 'yes', detail: 'Enabled by default; pins open tabs to their deployment' },
    ],
    sections: [
      {
        id: 'setup',
        title: '1. Configure your SvelteKit adapter',
        blocks: [
          {
            type: 'p',
            text: 'If your project already uses `@sveltejs/adapter-vercel` or `@sveltejs/adapter-auto`, nothing needs to change — forkrail sets `VERCEL=1` during builds so `adapter-auto` automatically selects Vercel’s adapter. Projects using `@sveltejs/adapter-static` deploy as zero-Lambda static sites served straight from S3.',
          },
          {
            type: 'code',
            title: 'svelte.config.js',
            language: 'ts',
            code: `import adapter from '@sveltejs/adapter-vercel'
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte'

export default {
  preprocess: vitePreprocess(),
  kit: {
    adapter: adapter({
      images: {
        sizes: [640, 1080, 1920],
        formats: ['image/avif', 'image/webp'],
      },
    }),
  },
}`,
          },
        ],
      },
      {
        id: 'deploy',
        title: '2. Deploy preview & production',
        blocks: [
          {
            type: 'p',
            text: 'Deploy from your terminal or connect the repository in **Settings → Git** for automatic branch previews. Because SSR is CPU-bound, 1,024 MB gives noticeably faster renders than the 640 MB default.',
          },
          {
            type: 'code',
            title: 'Deploy SvelteKit with the CLI',
            language: 'bash',
            code: `# Set recommended memory once for the project
forkrail project my-svelte-app --memory 1024

# Deploy a preview URL
forkrail deploy

# Ship to production
forkrail deploy --prod`,
          },
        ],
      },
      {
        id: 'isr-and-routing',
        title: '3. ISR, split routes & client IP',
        blocks: [
          {
            type: 'p',
            text: 'Per-route `export const config` works as written for ISR (`expiration`, `bypassToken`, `allowQuery`), `memory`, and `maxDuration`. `event.getClientAddress()` always returns the visitor’s real IP (forkrail strips spoofed `x-forwarded-for` headers at the router).',
          },
          {
            type: 'code',
            title: 'src/routes/blog/[slug]/+page.server.ts',
            language: 'ts',
            code: `export const config = {
  isr: {
    expiration: 60,
  },
}

export async function load({ params }) {
  return { slug: params.slug, renderedAt: new Date().toISOString() }
}`,
          },
          {
            type: 'callout',
            tone: 'note',
            title: 'Shared function memory for split routes',
            body: 'With `split: true`, forkrail packs all route functions into one shared Lambda function sized to the largest `memory` requested while enforcing each route’s own `maxDuration` at the router. Files read with SvelteKit’s `read()` are bundled automatically.',
          },
        ],
      },
      {
        id: 'env-and-aws',
        title: '4. Environment variables & AWS access',
        blocks: [
          {
            type: 'p',
            text: 'Add runtime secrets (`$env/dynamic/private`) and build-time variables (`$env/static/public`) through **Settings → Environment Variables** or `forkrail env add`. To reach S3, DynamoDB, or Bedrock without static IAM keys, attach an IAM role to the project (`forkrail project my-svelte-app --role my-app-role`).',
          },
        ],
      },
    ],
    relatedDocs: [
      { label: 'Image optimization', to: '/docs/image-optimization' },
      { label: 'Redirects, rewrites & headers', to: '/docs/routing' },
      { label: 'Environment variables', to: '/docs/environment-variables' },
    ],
  },

  {
    slug: 'astro',
    name: 'Astro',
    category: 'Websites & full-stack',
    shortNote: '@astrojs/vercel · islands + edge middleware',
    headline: 'Deploy Astro on forkrail',
    summary:
      'Deploy static Astro sites to S3 with zero Lambda cost, or add `@astrojs/vercel` for SSR, server islands, ISR caching, image optimization, and middleware.',
    status: 'Production ready',
    specs: {
      adapter: '@astrojs/vercel (or none for static)',
      runtime: 'Node.js 24 (arm64) or Static S3',
      detection: 'package.json (astro)',
      memory: '1,024 MB for SSR · None for static',
    },
    capabilities: [
      { label: 'Static & hybrid SSR', state: 'yes', detail: 'Static pages from S3, on-demand routes & server islands on Lambda' },
      { label: 'ISR caching', state: 'yes', detail: 'adapter({ isr: true }) cached in the regional router' },
      { label: 'Image service', state: 'yes', detail: 'imageService: true routes through /_vercel/image' },
      { label: 'Edge middleware', state: 'yes', detail: 'edgeMiddleware & root middleware.ts run on Node workers' },
    ],
    sections: [
      {
        id: 'setup',
        title: '1. Configure Astro (static or SSR)',
        blocks: [
          {
            type: 'p',
            text: 'For a purely static Astro site (`output: \'static\'` with no server routes), no adapter is required — forkrail builds `dist/` and serves `/assets/` and `/_astro/` with immutable cache headers straight from S3. For SSR, Server Islands, or Actions, install `@astrojs/vercel`:',
          },
          {
            type: 'code',
            title: 'astro.config.mjs',
            tabs: [
              {
                label: 'astro.config.mjs',
                language: 'ts',
                code: `import { defineConfig } from 'astro/config'
import vercel from '@astrojs/vercel'

export default defineConfig({
  output: 'server',
  adapter: vercel({
    isr: true,
    imageService: true,
  }),
})`,
              },
              {
                label: 'Install adapter',
                language: 'bash',
                code: `npx astro add vercel`,
              },
            ],
          },
        ],
      },
      {
        id: 'deploy',
        title: '2. Deploy to forkrail',
        blocks: [
          {
            type: 'code',
            title: 'Deploy preview and production',
            language: 'bash',
            code: `# Preview deployment
forkrail deploy --memory 1024

# Production deployment
forkrail deploy --memory 1024 --prod`,
          },
        ],
      },
      {
        id: 'features',
        title: '3. Server Islands, Actions & middleware',
        blocks: [
          {
            type: 'list',
            items: [
              '**Server Islands & Actions:** Work out of the box on Node 24 arm64 with streaming responses and `Astro.clientAddress` populated from the router’s verified visitor IP.',
              '**ISR & Cache-Control:** Pages marked with `isr` cache at the regional router and share across regions over the router peer link. On-demand invalidation via `@vercel/functions` `invalidateByTag` works automatically.',
              '**`edgeMiddleware`:** Runs on Node inside your deployment’s Lambda workers while preserving the visitor’s original IP, geolocation headers, and firewall context.',
              '**Sessions:** Configure a session storage driver (such as DynamoDB, Redis, or ElastiCache inside your AWS account), just as on Vercel.',
            ],
          },
          {
            type: 'callout',
            tone: 'warning',
            title: 'Use @astrojs/vercel rather than @astrojs/node',
            body: 'forkrail imports Vercel’s Build Output API (`.vercel/output/`). Projects configured with `@astrojs/node`, Netlify, or Cloudflare adapters are refused at build time so nothing silently deploys with broken routing.',
          },
        ],
      },
    ],
    relatedDocs: [
      { label: 'Image optimization', to: '/docs/image-optimization' },
      { label: 'Redirects, rewrites & headers', to: '/docs/routing' },
      { label: 'Cron schedules', to: '/docs/cron-schedules' },
    ],
  },

  {
    slug: 'nuxt',
    name: 'Nuxt',
    category: 'Websites & full-stack',
    shortNote: 'nitro vercel preset · routeRules + crons',
    headline: 'Deploy Nuxt on forkrail',
    summary:
      'Zero adapter setup: Nitro detects `VERCEL=1` at build time and emits its native Vercel preset, powering SSR, `routeRules` ISR/SWR, Nuxt Image, and static `/_nuxt/` delivery.',
    status: 'Production ready',
    specs: {
      adapter: 'Nitro built-in vercel preset (automatic)',
      runtime: 'Node.js 24 (arm64)',
      detection: 'package.json (nuxt)',
      memory: '1,024 MB recommended for SSR',
    },
    capabilities: [
      { label: 'SSR & Nitro routes', state: 'yes', detail: 'Zero-config Nitro vercel preset with routeRules' },
      { label: 'ISR & SWR caching', state: 'yes', detail: 'routeRules isr / swr cached directly by the router' },
      { label: 'Nuxt Image', state: 'yes', detail: 'Automatic /_vercel/image optimization' },
      { label: 'Skew protection', state: 'yes', detail: 'Supported via Nitro vercel preset cookie' },
    ],
    sections: [
      {
        id: 'setup',
        title: '1. Configure routeRules & Nuxt Image',
        blocks: [
          {
            type: 'p',
            text: 'Nuxt needs no extra adapter package on forkrail. During the build, forkrail exports `VERCEL=1`, which tells Nitro to emit `.vercel/output/` automatically. Your `routeRules` (`isr`, `swr`, `redirect`, `headers`, `proxy`) execute at the regional router before Lambda wakes.',
          },
          {
            type: 'code',
            title: 'nuxt.config.ts',
            language: 'ts',
            code: `export default defineNuxtConfig({
  modules: ['@nuxt/image'],
  routeRules: {
    '/': { prerender: true },
    '/blog/**': { isr: 300 },
    '/products/**': { swr: 60 },
    '/old-docs/**': { redirect: '/docs' },
  },
})`,
          },
          {
            type: 'callout',
            tone: 'tip',
            title: 'Do not pin NITRO_PRESET=node-server',
            body: 'Leave `nitro.preset` and `NITRO_PRESET` unset so Nitro selects its `vercel` preset. If a project explicitly pins `node-server`, forkrail runs `.output/server/index.mjs` as a single server, but router-level `isr`, `routeRules`, and `/_vercel/image` will not run at the router.',
          },
        ],
      },
      {
        id: 'deploy',
        title: '2. Deploy & set runtime secrets',
        blocks: [
          {
            type: 'p',
            text: 'Nuxt runtime config values (`NUXT_*` and `NUXT_PUBLIC_*`) are read from your project’s KMS-encrypted environment variables.',
          },
          {
            type: 'code',
            title: 'Add secrets and deploy',
            language: 'bash',
            code: `printf 'postgres://...' | forkrail env add my-nuxt-app NUXT_DATABASE_URL --target production
forkrail project my-nuxt-app --memory 1024
forkrail deploy --prod`,
          },
        ],
      },
      {
        id: 'crons-and-functions',
        title: '3. Crons & function rules',
        blocks: [
          {
            type: 'p',
            text: 'Split heavy API endpoints with `nitro.vercel.functionRules` to grant them a longer `maxDuration`. For scheduled jobs in Nuxt (Nitro 2), define `crons` in `vercel.json` pointing to a server route in `server/api/cron/` and check `Authorization: Bearer $CRON_SECRET`.',
          },
        ],
      },
    ],
    relatedDocs: [
      { label: 'Cron schedules', to: '/docs/cron-schedules' },
      { label: 'Image optimization', to: '/docs/image-optimization' },
      { label: 'Environment variables', to: '/docs/environment-variables' },
    ],
  },

  {
    slug: 'tanstack-start',
    name: 'TanStack Start',
    category: 'Websites & full-stack',
    shortNote: 'streaming ssr · powers forkrail’s own dashboard',
    headline: 'Deploy TanStack Start on forkrail',
    summary:
      'First-class streaming SSR, Nitro v3 `scheduledTasks` crons, ISR route rules, and skew protection — forkrail’s own dashboard and website run on TanStack Start on forkrail.',
    status: 'Production ready',
    specs: {
      adapter: 'nitro() Vite plugin (Nitro v3 vercel preset)',
      runtime: 'Node.js 24 (arm64) Web Fetch',
      detection: 'package.json (@tanstack/react-start)',
      memory: '1,024 MB recommended for SSR',
    },
    capabilities: [
      { label: 'Streaming SSR', state: 'yes', detail: 'Web Fetch handler with streaming HTML and server functions' },
      { label: 'ISR & route rules', state: 'yes', detail: 'Nitro routeRules cached by the regional router' },
      { label: 'Scheduled tasks', state: 'yes', detail: 'Nitro v3 scheduledTasks automatically register as crons' },
      { label: 'Skew protection', state: 'yes', detail: 'Enabled by default; keeps open sessions on matching assets' },
    ],
    sections: [
      {
        id: 'setup',
        title: '1. Add Nitro to vite.config.ts',
        blocks: [
          {
            type: 'p',
            text: 'Include the `nitro()` plugin from `nitro/vite` alongside `tanstackStart()`. When forkrail builds your project with `VERCEL=1`, Nitro v3 outputs a Web `fetch` Build Output with immutable Vite asset caching and `context.waitUntil` support.',
          },
          {
            type: 'code',
            title: 'vite.config.ts',
            language: 'ts',
            code: `import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'

export default defineConfig({
  plugins: [
    nitro(),
    tanstackStart(),
    viteReact(),
  ],
})`,
          },
        ],
      },
      {
        id: 'deploy',
        title: '2. Deploy preview & production',
        blocks: [
          {
            type: 'code',
            title: 'Deploy TanStack Start',
            language: 'bash',
            code: `forkrail project my-start-app --memory 1024
forkrail deploy
forkrail deploy --prod`,
          },
          {
            type: 'p',
            text: 'If your server functions talk to AWS services (DynamoDB, S3, KMS, RDS) inside the same AWS account, assign a project IAM role with `forkrail project my-start-app --role my-app-role` instead of storing long-lived AWS keys in env vars.',
          },
        ],
      },
      {
        id: 'tasks-and-cache',
        title: '3. Nitro scheduled tasks & prebuilt deploys',
        blocks: [
          {
            type: 'list',
            items: [
              '**Cron tasks:** Nitro v3 `scheduledTasks` automatically translate into forkrail schedules calling `/_vercel/cron` (authenticated with `CRON_SECRET` when configured), alongside any `crons` in `vercel.json`.',
              '**Prebuilt deploys:** Already ran `npm run build` in CI? Ship `.vercel/output/` directly with `forkrail deploy --prebuilt`.',
              '**Concurrent compute:** Up to 10 simultaneous SSR and server-function requests share one warm Lambda worker over reverse HTTP/2.',
            ],
          },
        ],
      },
    ],
    relatedDocs: [
      { label: 'Concurrent compute', to: '/docs/concurrent-compute' },
      { label: 'Cron schedules', to: '/docs/cron-schedules' },
      { label: 'Function regions', to: '/docs/function-regions' },
    ],
  },

  {
    slug: 'react-router',
    name: 'React Router',
    category: 'Websites & full-stack',
    shortNote: 'react router 7 · vercelPreset() verbatim',
    headline: 'Deploy React Router 7 on forkrail',
    summary:
      'Deploy React Router 7 Vite apps with SSR, streaming loaders and actions, SPA mode, and `@vercel/react-router` `vercelPreset()` per-route configuration unchanged.',
    status: 'Production ready',
    specs: {
      adapter: 'Built-in Vite SSR builder + optional vercelPreset()',
      runtime: 'Node.js 24 (arm64) or Static S3 (ssr: false)',
      detection: 'package.json (@react-router/dev)',
      memory: '1,024 MB recommended for SSR',
    },
    capabilities: [
      { label: 'SSR & streaming', state: 'yes', detail: 'Vite SSR with streaming loaders, actions, and prerendered routes' },
      { label: 'SPA mode', state: 'yes', detail: 'ssr: false deploys automatically as a zero-Lambda static site' },
      { label: 'Per-route config', state: 'yes', detail: 'vercelPreset() supports per-route memory and maxDuration' },
      { label: 'Skew & middleware', state: 'yes', detail: 'Skew protection and root middleware.ts supported' },
    ],
    sections: [
      {
        id: 'setup',
        title: '1. Configure React Router 7',
        blocks: [
          {
            type: 'p',
            text: 'Any React Router 7 Vite project builds and deploys automatically. To use per-route `config` (`memory`, `maxDuration`) or match an existing Vercel setup verbatim, keep `vercelPreset()` in `react-router.config.ts`:',
          },
          {
            type: 'code',
            title: 'react-router.config.ts',
            language: 'ts',
            code: `import type { Config } from '@react-router/dev/config'
import { vercelPreset } from '@vercel/react-router/vite'

export default {
  ssr: true,
  presets: [vercelPreset()],
} satisfies Config`,
          },
          {
            type: 'p',
            text: 'If `ssr: false` is set, forkrail detects SPA mode and deploys the built client bundle as a zero-Lambda static site served directly from S3.',
          },
        ],
      },
      {
        id: 'deploy',
        title: '2. Deploy & configure caching',
        blocks: [
          {
            type: 'code',
            title: 'Deploy React Router 7',
            language: 'bash',
            code: `forkrail project my-rr-app --memory 1024
forkrail deploy --prod`,
          },
          {
            type: 'p',
            text: 'To cache loader responses at the regional router, return `Cache-Control: public, s-maxage=60, stale-while-revalidate=300` (or `CDN-Cache-Control`) from your route `headers` export.',
          },
          {
            type: 'callout',
            tone: 'note',
            title: 'Node runtime only (no Edge routes)',
            body: 'Routes declaring `export const config = { runtime: \'edge\' }` are refused at build time — remove the `runtime` field to run them on Node 24 arm64. pnpm and Yarn workspaces are installed flat (`node-modules`) so server imports resolve reliably.',
          },
        ],
      },
    ],
    relatedDocs: [
      { label: 'Image optimization', to: '/docs/image-optimization' },
      { label: 'Redirects, rewrites & headers', to: '/docs/routing' },
      { label: 'Deploy from GitHub', to: '/docs/deploy-from-github' },
    ],
  },

  {
    slug: 'remix',
    name: 'Remix',
    category: 'Websites & full-stack',
    shortNote: 'remix 2 · streaming loaders & actions',
    headline: 'Deploy Remix 2 on forkrail',
    summary:
      'Deploy Remix 2 Vite projects with streaming loaders and actions, `vercelPreset()` route bundles, `vercel.json` routing, and CDN response caching in your AWS account.',
    status: 'Production ready',
    specs: {
      adapter: 'Vite plugin + optional vercelPreset() from @vercel/remix',
      runtime: 'Node.js 24 (arm64)',
      detection: 'package.json (@remix-run/dev)',
      memory: '1,024 MB recommended for SSR',
    },
    capabilities: [
      { label: 'Streaming SSR', state: 'yes', detail: 'Full Remix 2 Vite loaders, actions, and deferred streams' },
      { label: 'CDN caching', state: 'yes', detail: 'Route headers with s-maxage / CDN-Cache-Control cached at router' },
      { label: 'Routing middleware', state: 'yes', detail: 'Root middleware.ts and vercel.json redirects/rewrites' },
      { label: 'Classic compiler', state: 'no', detail: 'Requires Remix Vite plugin (classic remix.config.js not supported)' },
    ],
    sections: [
      {
        id: 'setup',
        title: '1. Remix Vite configuration',
        blocks: [
          {
            type: 'p',
            text: 'forkrail packages Remix 2 Vite builds directly without modifying your app code. Add `vercelPreset()` from `@vercel/remix` if you split routes by `maxDuration` or `memory`:',
          },
          {
            type: 'code',
            title: 'vite.config.ts',
            language: 'ts',
            code: `import { vitePlugin as remix } from '@remix-run/dev'
import { vercelPreset } from '@vercel/remix/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    remix({
      presets: [vercelPreset()],
    }),
  ],
})`,
          },
        ],
      },
      {
        id: 'deploy',
        title: '2. Deploy to preview or production',
        blocks: [
          {
            type: 'code',
            title: 'Deploy with forkrail CLI',
            language: 'bash',
            code: `forkrail project my-remix-app --memory 1024
forkrail deploy
forkrail deploy --prod`,
          },
          {
            type: 'callout',
            tone: 'warning',
            title: 'Vite required & Node runtime',
            body: 'Classic Remix projects using `remix.config.js` without Vite, and routes specifying `runtime: \'edge\'`, are refused at build time. Migrate to the Remix Vite plugin and run routes on Node 24.',
          },
        ],
      },
    ],
    relatedDocs: [
      { label: 'Deployments & rollbacks', to: '/docs/deployments-and-rollbacks' },
      { label: 'Redirects, rewrites & headers', to: '/docs/routing' },
      { label: 'Environment variables', to: '/docs/environment-variables' },
    ],
  },

  {
    slug: 'vite',
    name: 'Vite',
    category: 'Websites & full-stack',
    shortNote: 'zero-lambda content-hashed s3 delivery',
    headline: 'Deploy Vite & static SPAs on forkrail',
    summary:
      'Zero Lambda functions, zero cold starts. forkrail builds `dist/`, stores assets by content hash in S3 across your active regions, and serves them directly from the regional Rust routers.',
    status: 'Production ready',
    specs: {
      adapter: 'None (auto-detects dist/)',
      runtime: 'Static S3 (no Lambda · optional api/ functions)',
      detection: 'package.json (vite)',
      memory: 'None (static delivery only)',
    },
    capabilities: [
      { label: 'Zero-Lambda serving', state: 'yes', detail: 'Served from router memory cache and regional S3 buckets' },
      { label: 'SPA fallback rewrites', state: 'yes', detail: 'Standard vercel.json catch-all rewrite to /index.html' },
      { label: 'Functions in api/', state: 'yes', detail: 'Add Node, Python, Go, or Rust endpoints beside your SPA' },
      { label: 'Routing middleware', state: 'yes', detail: 'Optional root middleware.ts for auth, geo, or A/B routing' },
    ],
    sections: [
      {
        id: 'spa-routing',
        title: '1. Configure SPA routing (optional)',
        blocks: [
          {
            type: 'p',
            text: 'forkrail runs your `build` script and deploys `dist/` automatically (or any custom `outputDirectory` in `vercel.json`). For client-side routed single-page apps (React, Vue, Solid, Preact), add a catch-all rewrite to `/index.html`, just like on Vercel:',
          },
          {
            type: 'code',
            title: 'vercel.json',
            language: 'json',
            code: `{
  "rewrites": [
    { "source": "/(.*)", "destination": "/index.html" }
  ],
  "headers": [
    {
      "source": "/assets/(.*)",
      "headers": [
        { "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }
      ]
    }
  ]
}`,
          },
        ],
      },
      {
        id: 'deploy',
        title: '2. Deploy & set VITE_* build variables',
        blocks: [
          {
            type: 'p',
            text: 'Any environment variable added to the project is available during `vite build` (so `import.meta.env.VITE_*` embeds cleanly per environment — Preview vs Production).',
          },
          {
            type: 'code',
            title: 'Set build env vars and deploy',
            language: 'bash',
            code: `printf 'https://api.acme.dev' | forkrail env add web-spa VITE_API_URL --target production
forkrail deploy --prod`,
          },
        ],
      },
      {
        id: 'api-beside-spa',
        title: '3. Add backend endpoints in api/',
        blocks: [
          {
            type: 'p',
            text: 'Need a few backend endpoints without standing up a separate service? Drop files in `api/` (for example `api/contact.ts` or `api/checkout.ts`) and forkrail serves `/api/*` alongside your Vite static files. See [Functions in api/](/docs/functions).',
          },
        ],
      },
    ],
    relatedDocs: [
      { label: 'Redirects, rewrites & headers', to: '/docs/routing' },
      { label: 'Functions in api/', to: '/docs/functions' },
      { label: 'Custom domains', to: '/docs/domains' },
    ],
  },

  {
    slug: 'nextjs',
    name: 'Next.js',
    category: 'Websites & full-stack',
    shortNote: 'beta · shared router cache & tag revalidation',
    headline: 'Deploy Next.js on forkrail',
    summary:
      'Next.js 13.5 through 16 (App Router and Pages Router) builds without changing `next.config`, sharing one router-backed cache for ISR, RSC, and `revalidateTag`, plus router-served `/_next/image`.',
    status: 'Beta',
    beta: true,
    specs: {
      adapter: 'Automatic standalone + forkrail adapter (Next 15.5+)',
      runtime: 'Node.js 24 or 22 (arm64) · Static S3 for output: export',
      detection: 'package.json (next)',
      memory: '1,024–2,048 MB recommended',
    },
    capabilities: [
      { label: 'App & Pages Router', state: 'yes', detail: 'Next.js 13.5–16 SSR, streaming, Server Actions, Draft Mode' },
      { label: 'Shared router cache', state: 'yes', detail: 'ISR, fetch/use cache, revalidatePath & revalidateTag across workers' },
      { label: 'Image optimization', state: 'yes', detail: '/_next/image handled by router with next.config image settings' },
      { label: 'Beta status', state: 'partial', detail: 'Works for previews & testing; 250 MB unzipped Lambda package limit' },
    ],
    sections: [
      {
        id: 'beta-status',
        title: 'Honest beta status',
        blocks: [
          {
            type: 'callout',
            tone: 'warning',
            title: 'Private beta for Next.js',
            body: 'Next.js 13.5–16 builds, runs, shares a router-backed cache across workers, and persists `.next/cache` between builds. Conformance testing against Next.js’s upstream suite and container-image packaging for >250 MB apps are still underway — test thoroughly on preview URLs before moving critical production apps.',
          },
        ],
      },
      {
        id: 'zero-config-build',
        title: '1. Zero changes to next.config',
        blocks: [
          {
            type: 'p',
            text: 'You do not need to edit `next.config` or add custom cache handlers. During the build, forkrail enables standalone output automatically (via `NEXT_ADAPTER_PATH` on Next 15.5+ or `NEXT_PRIVATE_STANDALONE=1`), seeds prerendered pages and RSC payloads directly into the router’s shared cache, and preserves `.next/cache` (including Turbopack/webpack caches and Server Actions encryption keys) for fast rebuilds.',
          },
          {
            type: 'p',
            text: 'If your config sets `output: \'export\'`, forkrail leaves it alone and deploys the exported `out/` directory as a zero-Lambda static site while honoring `redirects()`, `rewrites()`, `headers()`, and `basePath`.',
          },
        ],
      },
      {
        id: 'deploy',
        title: '2. Deploy a Next.js preview',
        blocks: [
          {
            type: 'code',
            title: 'Deploy and verify your Next.js app',
            language: 'bash',
            code: `# Allocate generous memory for fast Next.js cold starts and SSR
forkrail project my-next-app --memory 1536

# Deploy a preview URL and test side by side
forkrail deploy

# Check logs and cache hits (x-vercel-cache: HIT / STALE / MISS)
forkrail logs my-next-app --app --follow`,
          },
        ],
      },
      {
        id: 'limits-and-tips',
        title: '3. Current limits & tips',
        blocks: [
          {
            type: 'list',
            items: [
              '**Supported versions:** Next.js 13.5 and later on Node 22 or 24 (set via `engines.node`). Next before 13.5 and Yarn Plug’n’Play (`nodeLinker: pnp`) are refused.',
              '**Package size limit:** Standalone output must stay under AWS Lambda’s 250 MB unzipped limit (the build log breaks down `node_modules` and largest files if exceeded).',
              '**Middleware matchers:** Exclude `_next/static` and static image paths from your `middleware.ts` matcher so the router serves static files and cached pages without waking Node.',
              '**Skew protection:** Works automatically on Next 14.1.4+ (and 13.5–14.1.3 with `experimental.useDeploymentId`).',
            ],
          },
        ],
      },
    ],
    relatedDocs: [
      { label: 'Moving from Vercel', to: '/docs/moving-from-vercel' },
      { label: 'Image optimization', to: '/docs/image-optimization' },
      { label: 'Logs & observability', to: '/docs/logs-and-observability' },
    ],
  },

  /* ── APIs & backends ─────────────────────────────────────────── */
  {
    slug: 'fastapi',
    name: 'FastAPI',
    category: 'APIs & backends',
    shortNote: 'python 3.13 arm64 · 10× concurrent asgi',
    headline: 'Deploy FastAPI on forkrail',
    summary:
      'Run ASGI FastAPI services on Python 3.12–3.14 arm64 with up to 10 concurrent requests per warm worker, zero Lambda adapter wrappers, and automatic dependency caching.',
    status: 'Production ready',
    specs: {
      adapter: 'None (native ASGI via uvicorn)',
      runtime: 'Python 3.13 arm64 (also 3.12 & 3.14)',
      detection: 'app.py / main.py / api/main.py or pyproject.toml',
      memory: '640 MB default (adjustable per project)',
    },
    capabilities: [
      { label: '10× concurrent ASGI', state: 'yes', detail: 'Up to 10 concurrent requests share one warm uvicorn worker' },
      { label: 'Dependency formats', state: 'yes', detail: 'pyproject.toml + uv.lock, Pipfile.lock, or requirements.txt' },
      { label: 'Zero wrapper code', state: 'yes', detail: 'No Mangum or AWS Lambda handler boilerplate needed' },
      { label: 'Streaming & SSE', state: 'yes', detail: 'StreamingResponse and Server-Sent Events stream end to end' },
    ],
    sections: [
      {
        id: 'setup',
        title: '1. Project layout & entrypoint',
        blocks: [
          {
            type: 'p',
            text: 'forkrail automatically locates `app` in `app.py`, `index.py`, `server.py`, `main.py`, or `asgi.py` at the project root or under `src/`, `app/`, or `api/` — or specify an explicit module in `pyproject.toml`:',
          },
          {
            type: 'code',
            title: 'FastAPI app and pyproject.toml',
            tabs: [
              {
                label: 'api/main.py',
                language: 'python',
                code: `from fastapi import FastAPI
from fastapi.middleware.gzip import GZipMiddleware

app = FastAPI()
app.add_middleware(GZipMiddleware, minimum_size=1000)

@app.get('/health')
async def health():
    return {'status': 'ok'}`,
              },
              {
                label: 'pyproject.toml',
                language: 'toml',
                code: `[project]
name = "billing-api"
requires-python = ">=3.13"
dependencies = [
  "fastapi>=0.115",
  "httpx>=0.28",
]

[tool.vercel]
entrypoint = "api.main:app"`,
              },
            ],
          },
          {
            type: 'p',
            text: 'Pin your Python version in `.python-version` or `requires-python` (`3.12`, `3.13`, or `3.14`; defaults to `3.13`). Dependencies install for Linux arm64 manylinux wheels inside the builder and cache between deploys.',
          },
        ],
      },
      {
        id: 'deploy',
        title: '2. Deploy & tail logs',
        blocks: [
          {
            type: 'code',
            title: 'Deploy FastAPI and inspect live traffic',
            language: 'bash',
            code: `# Deploy a preview
forkrail deploy

# Ship to production
forkrail deploy --prod

# Stream requests, Python print/logging output, and outgoing HTTP calls
forkrail logs billing-api --app --follow`,
          },
        ],
      },
      {
        id: 'concurrency-and-aws',
        title: '3. Concurrent compute & AWS connectivity',
        blocks: [
          {
            type: 'list',
            items: [
              '**Async I/O shines:** Because uvicorn serves up to 10 concurrent streams per Lambda worker, FastAPI endpoints waiting on Postgres, Redis, or external APIs pay for one warm worker instead of ten.',
              '**Need strict isolation?** Set `"fluid": false` in `vercel.json` (or `forkrail project billing-api --concurrent false`) for one request per worker.',
              '**Keep startup fast:** Run slow warm-up work in FastAPI lifespan background tasks rather than blocking import time.',
              '**Private AWS services:** Assign an IAM role (`--role`) for boto3 without keys, or expose internal RDS/Postgres targets via `--egress`.',
            ],
          },
        ],
      },
    ],
    relatedDocs: [
      { label: 'Concurrent compute', to: '/docs/concurrent-compute' },
      { label: 'Logs & observability', to: '/docs/logs-and-observability' },
      { label: 'Environment variables', to: '/docs/environment-variables' },
    ],
  },

  {
    slug: 'django',
    name: 'Django',
    category: 'APIs & backends',
    shortNote: 'python 3.13 · same-vpc rds + kms secrets',
    headline: 'Deploy Django on forkrail',
    summary:
      'Automatic `ASGI_APPLICATION` / `WSGI_APPLICATION` detection from `manage.py`, build-time `collectstatic` served by the router, KMS secrets, and same-account RDS access.',
    status: 'Production ready',
    specs: {
      adapter: 'None (auto-reads manage.py settings module)',
      runtime: 'Python 3.13 arm64 (ASGI or 10-thread WSGI)',
      detection: 'manage.py + Django dependency',
      memory: '640–1,024 MB',
    },
    capabilities: [
      { label: 'ASGI & WSGI', state: 'yes', detail: 'Native ASGI, or WSGI via a2wsgi (10 threads per worker)' },
      { label: 'collectstatic', state: 'yes', detail: 'Runs at build when STATIC_ROOT is set; router serves STATIC_URL' },
      { label: 'KMS secrets', state: 'yes', detail: 'SECRET_KEY and DATABASE_URL encrypted under your AWS KMS key' },
      { label: 'Cron management', state: 'yes', detail: 'Trigger maintenance endpoints from vercel.json schedules' },
    ],
    sections: [
      {
        id: 'setup',
        title: '1. Prepare Django settings',
        blocks: [
          {
            type: 'p',
            text: 'forkrail inspects `manage.py` to find your settings module and boots `ASGI_APPLICATION` (or falls back to `WSGI_APPLICATION` running 10 concurrent threads under `a2wsgi`). Make sure `ALLOWED_HOSTS` allows your `.forkrail.com` preview hostnames and custom domains:',
          },
          {
            type: 'code',
            title: 'config/settings.py',
            language: 'python',
            code: `import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
SECRET_KEY = os.environ['DJANGO_SECRET_KEY']
DEBUG = False

ALLOWED_HOSTS = [
    '.forkrail.com',
    'app.acme.dev',
]

STATIC_URL = '/static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'`,
          },
          {
            type: 'p',
            text: 'Whenever `STATIC_ROOT` is configured, forkrail runs `collectstatic` during the build and uploads the static files to S3 so the regional router serves `STATIC_URL` without invoking Python (including `staticfiles.json` for manifest storage).',
          },
        ],
      },
      {
        id: 'deploy',
        title: '2. Store secrets & deploy',
        blocks: [
          {
            type: 'code',
            title: 'Add Django environment variables and deploy',
            language: 'bash',
            code: `printf 'django-insecure-replace-me' | forkrail env add portal DJANGO_SECRET_KEY --target production
printf 'postgres://user:pass@db.internal:5432/portal' | forkrail env add portal DATABASE_URL --target production

forkrail deploy --prod`,
          },
          {
            type: 'callout',
            tone: 'tip',
            title: 'Co-locate with your RDS database',
            body: 'Set `"regions": ["iad1"]` (or whichever AWS region holds your RDS instance) in `vercel.json` so database queries stay inside one region with millisecond latency.',
          },
        ],
      },
    ],
    relatedDocs: [
      { label: 'Function regions', to: '/docs/function-regions' },
      { label: 'Environment variables', to: '/docs/environment-variables' },
      { label: 'Custom domains', to: '/docs/domains' },
    ],
  },

  {
    slug: 'flask',
    name: 'Flask',
    category: 'APIs & backends',
    shortNote: 'python 3.13 wsgi · zero wrapper needed',
    headline: 'Deploy Flask on forkrail',
    summary:
      'Drop in any Flask WSGI app — no Lambda adapters or custom handlers required. forkrail serves up to 10 concurrent requests per worker via `a2wsgi` and serves `public/` statics from S3.',
    status: 'Production ready',
    specs: {
      adapter: 'None (built-in a2wsgi + uvicorn shim)',
      runtime: 'Python 3.13 arm64 (also 3.12 & 3.14)',
      detection: 'app.py / index.py / api/index.py defining app',
      memory: '640 MB default',
    },
    capabilities: [
      { label: 'Zero-wrapper WSGI', state: 'yes', detail: 'Exports standard Flask `app` directly with no Mangum/Zappa' },
      { label: '10× concurrent threads', state: 'yes', detail: 'WSGI runs in 10 threads per warm worker via a2wsgi' },
      { label: 'Static files', state: 'yes', detail: 'Files in public/ served directly by the router from S3' },
      { label: 'Vercel compatibility', state: 'yes', detail: 'Reads vercel.json routes, crons, and requirements.txt' },
    ],
    sections: [
      {
        id: 'setup',
        title: '1. Entrypoint & dependencies',
        blocks: [
          {
            type: 'p',
            text: 'Define a top-level `app = Flask(__name__)` in `app.py`, `index.py`, `server.py`, `main.py`, or `wsgi.py` (at the root or in `src/`, `app/`, `api/`), and list dependencies in `requirements.txt`, `pyproject.toml`, or `Pipfile.lock`:',
          },
          {
            type: 'code',
            title: 'app.py & requirements.txt',
            tabs: [
              {
                label: 'app.py',
                language: 'python',
                code: `from flask import Flask, jsonify

app = Flask(__name__)

@app.get('/api/status')
def status():
    return jsonify(ok=True, framework='flask')`,
              },
              {
                label: 'requirements.txt',
                language: 'text',
                code: `flask==3.1.0
requests==2.32.3`,
              },
            ],
          },
        ],
      },
      {
        id: 'deploy',
        title: '2. Deploy to forkrail',
        blocks: [
          {
            type: 'code',
            title: 'Deploy Flask preview and production',
            language: 'bash',
            code: `forkrail deploy
forkrail deploy --prod`,
          },
          {
            type: 'p',
            text: 'Every HTTP request, `print()` or `app.logger` line, and outgoing `requests` / `httpx` / `urllib` call appears in ClickHouse logs under the request’s trace ID.',
          },
        ],
      },
    ],
    relatedDocs: [
      { label: 'Logs & observability', to: '/docs/logs-and-observability' },
      { label: 'Firewall', to: '/docs/firewall' },
      { label: 'Spend budgets', to: '/docs/spend-budgets' },
    ],
  },

  {
    slug: 'express',
    name: 'Express',
    category: 'APIs & backends',
    shortNote: 'node 24 arm64 · loopback http/1.1',
    headline: 'Deploy Express on forkrail',
    summary:
      'Run existing Express apps on Node 24 arm64 with zero code changes — both `export default app` and `app.listen(process.env.PORT)` work, with TypeScript bundled automatically.',
    status: 'Production ready',
    specs: {
      adapter: 'None (automatic Express launcher or PORT listener)',
      runtime: 'Node.js 24 or 22 (arm64)',
      detection: 'app / index / server (.ts|.js|.mjs) or package.json main',
      memory: '640 MB default',
    },
    capabilities: [
      { label: 'Export or listen()', state: 'yes', detail: 'Accepts export default app or app.listen(process.env.PORT)' },
      { label: 'TypeScript ready', state: 'yes', detail: 'Bundled automatically with esbuild (respects type: module)' },
      { label: '10× concurrency', state: 'yes', detail: 'One warm Express process handles up to 10 concurrent requests' },
      { label: 'Public static files', state: 'yes', detail: 'Files in public/ served by the router before Express wakes' },
    ],
    sections: [
      {
        id: 'setup',
        title: '1. Write or bring your Express app',
        blocks: [
          {
            type: 'p',
            text: 'forkrail detects Express from `package.json` and locates `app`, `index`, or `server` (at the root or in `src/`, in `.ts`, `.js`, `.mjs`, `.cjs`, `.mts`, `.cts`). Export the app directly or bind `process.env.PORT` — both styles work identically:',
          },
          {
            type: 'code',
            title: 'src/index.ts',
            language: 'ts',
            code: `import express from 'express'

const app = express()
app.use(express.json())

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, runtime: process.version })
})

export default app`,
          },
          {
            type: 'p',
            text: 'Need Node 22 instead of the Node 24 default? Set `"engines": { "node": "22.x" }` in `package.json`. `NODE_ENV=production` is automatically set for both previews and production so Express hides stack traces on error responses.',
          },
        ],
      },
      {
        id: 'deploy',
        title: '2. Deploy & configure limits',
        blocks: [
          {
            type: 'code',
            title: 'Deploy Express and configure memory or timeouts',
            language: 'bash',
            code: `forkrail deploy
forkrail deploy --prod

# Adjust memory or maxDuration for future deployments
forkrail project orders-api --memory 1024 --max-duration 60`,
          },
        ],
      },
    ],
    relatedDocs: [
      { label: 'Concurrent compute', to: '/docs/concurrent-compute' },
      { label: 'Logs & observability', to: '/docs/logs-and-observability' },
      { label: 'Firewall', to: '/docs/firewall' },
    ],
  },

  {
    slug: 'hono',
    name: 'Hono',
    category: 'APIs & backends',
    shortNote: 'web fetch standard · native typescript',
    headline: 'Deploy Hono on forkrail',
    summary:
      'Export your Hono app directly with native TypeScript bundling, Web Fetch streaming, and up to 10 concurrent requests per warm Node 24 arm64 worker.',
    status: 'Production ready',
    specs: {
      adapter: 'None (native Web Fetch export default app)',
      runtime: 'Node.js 24 or 22 (arm64)',
      detection: 'src/index.ts, app.ts, index.ts, server.ts',
      memory: '640 MB default',
    },
    capabilities: [
      { label: 'Web Fetch standard', state: 'yes', detail: 'Zero adapter needed — just export default app' },
      { label: 'Native TypeScript', state: 'yes', detail: 'Compiled with esbuild during deploy' },
      { label: 'Streaming responses', state: 'yes', detail: 'stream(), streamText(), and streamSSE() stream directly' },
      { label: '10× concurrency', state: 'yes', detail: 'Shared warm workers keep tail latency and AWS cost low' },
    ],
    sections: [
      {
        id: 'setup',
        title: '1. Export your Hono instance',
        blocks: [
          {
            type: 'p',
            text: 'forkrail detects Hono from `package.json` and runs any exported `{ fetch }` object through Web `Request` and `Response` automatically — no `@hono/node-server` wrapper required.',
          },
          {
            type: 'code',
            title: 'src/index.ts',
            language: 'ts',
            code: `import { Hono } from 'hono'

const app = new Hono()

app.get('/', (c) => c.json({ service: 'edge-api', status: 'ok' }))

app.get('/items/:id', (c) => {
  const id = c.req.param('id')
  return c.json({ id, country: c.req.header('x-vercel-ip-country') ?? 'unknown' })
})

export default app`,
          },
        ],
      },
      {
        id: 'deploy',
        title: '2. Deploy to forkrail',
        blocks: [
          {
            type: 'code',
            title: 'Deploy Hono',
            language: 'bash',
            code: `forkrail deploy
forkrail deploy --prod`,
          },
          {
            type: 'p',
            text: 'Prefer one file per endpoint instead of a single Hono router? Drop Web Fetch handlers directly inside `api/` — see [Functions in api/](/docs/functions).',
          },
        ],
      },
    ],
    relatedDocs: [
      { label: 'Functions in api/', to: '/docs/functions' },
      { label: 'Concurrent compute', to: '/docs/concurrent-compute' },
      { label: 'Function regions', to: '/docs/function-regions' },
    ],
  },

  {
    slug: 'go',
    name: 'Go',
    category: 'APIs & backends',
    shortNote: 'compiled arm64 binary · low-memory cold starts',
    headline: 'Deploy Go on forkrail',
    summary:
      'Compile Go services and Vercel-style `api/*.go` handlers into static Linux arm64 binaries on Lambda `provided.al2023` with cached modules and tiny cold starts.',
    status: 'Production ready',
    specs: {
      adapter: 'None (compiled static aarch64 binary)',
      runtime: 'AWS Lambda provided.al2023 (arm64)',
      detection: 'go.mod + main.go / cmd/api/main.go or api/*.go',
      memory: '256–640 MB (low footprint)',
    },
    capabilities: [
      { label: 'Web server & api/', state: 'yes', detail: 'Supports main.go listening on PORT or Vercel api/*.go handlers' },
      { label: 'Static arm64 build', state: 'yes', detail: 'Built with CGO_ENABLED=0 -ldflags="-s -w" and cached modules' },
      { label: 'Go toolchain detection', state: 'yes', detail: 'Respects go / toolchain directive in go.mod and vendor/' },
      { label: '10× concurrent HTTP', state: 'yes', detail: 'Goroutines serve up to 10 concurrent streams per worker' },
    ],
    sections: [
      {
        id: 'setup',
        title: '1. Choose a Go server or api/ handlers',
        blocks: [
          {
            type: 'p',
            text: 'forkrail supports both standard Go HTTP servers (at `main.go`, `cmd/api/main.go`, or `cmd/server/main.go`) and Vercel’s per-file `api/*.go` layout (where each file exports one `func(http.ResponseWriter, *http.Request)`):',
          },
          {
            type: 'code',
            title: 'Go server vs Vercel api/ handler',
            tabs: [
              {
                label: 'main.go (server)',
                language: 'go',
                code: `package main

import (
	"fmt"
	"net/http"
	"os"
)

func main() {
	http.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("content-type", "application/json")
		fmt.Fprint(w, \`{"ok":true}\`)
	})

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	http.ListenAndServe(":"+port, nil)
}`,
              },
              {
                label: 'api/hello.go',
                language: 'go',
                code: `package handler

import (
	"fmt"
	"net/http"
)

func Handler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("content-type", "application/json")
	fmt.Fprint(w, \`{"message":"hello from go"}\`)
}`,
              },
            ],
          },
        ],
      },
      {
        id: 'deploy',
        title: '2. Build flags & deploy',
        blocks: [
          {
            type: 'p',
            text: 'The builder compiles with `CGO_ENABLED=0` and `-ldflags="-s -w"` (customize with `GO_BUILD_FLAGS`), uses `-mod=vendor` when a `vendor/` directory exists, and caches Go modules across deployments.',
          },
          {
            type: 'code',
            title: 'Deploy Go service',
            language: 'bash',
            code: `forkrail deploy
forkrail deploy --prod`,
          },
          {
            type: 'callout',
            tone: 'note',
            title: 'Logging note for compiled binaries',
            body: 'Go binaries run without a language runtime shim: `stdout`/`stderr` lines attach to the active request when one request is in flight, while outgoing HTTP calls are not automatically intercepted.',
          },
        ],
      },
    ],
    relatedDocs: [
      { label: 'Functions in api/', to: '/docs/functions' },
      { label: 'Concurrent compute', to: '/docs/concurrent-compute' },
      { label: 'Function regions', to: '/docs/function-regions' },
    ],
  },

  {
    slug: 'rust',
    name: 'Rust',
    category: 'APIs & backends',
    shortNote: 'cargo [[bin]] · native aarch64 release',
    headline: 'Deploy Rust on forkrail',
    summary:
      'Cross-compile Axum, Actix-web, or Vercel `vercel_runtime` `[[bin]]` targets to native Linux arm64 with `cargo zigbuild --release`, cached Cargo registries, and sub-50 ms cold starts.',
    status: 'Production ready',
    specs: {
      adapter: 'None (Axum/Actix on PORT, or vercel_runtime [[bin]])',
      runtime: 'AWS Lambda provided.al2023 (aarch64 glibc 2.34)',
      detection: 'Cargo.toml ([[bin]] or server crate)',
      memory: '256–640 MB',
    },
    capabilities: [
      { label: 'Axum / Actix / Tokio', state: 'yes', detail: 'Any Rust HTTP server listening on process PORT' },
      { label: 'Vercel api/ binaries', state: 'yes', detail: 'Cargo [[bin]] endpoints with vercel_runtime unchanged' },
      { label: 'Cached cargo builds', state: 'yes', detail: 'Cargo registry and target/ persisted across deployments' },
      { label: 'Native arm64 speed', state: 'yes', detail: 'Compiled with cargo zigbuild --release for Amazon Linux 2023' },
    ],
    sections: [
      {
        id: 'setup',
        title: '1. Web server or vercel_runtime [[bin]]',
        blocks: [
          {
            type: 'p',
            text: 'Deploy a standard Rust HTTP server (such as Axum or Actix-web) listening on `PORT`, or keep Vercel’s `api/*.rs` `[[bin]]` layout using the `vercel_runtime` crate (forkrail passes `VERCEL_DEV_PORT` automatically):',
          },
          {
            type: 'code',
            title: 'Rust server (Axum) or Cargo.toml [[bin]]',
            tabs: [
              {
                label: 'src/main.rs (Axum)',
                language: 'rust',
                code: `use axum::{routing::get, Json, Router};
use serde_json::json;

#[tokio::main]
async fn main() {
    let app = Router::new()
        .route("/health", get(|| async { Json(json!({ "ok": true })) }));

    let port = std::env::var("PORT").unwrap_or_else(|_| "8080".into());
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}")).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}`,
              },
              {
                label: 'Cargo.toml (api/ bins)',
                language: 'toml',
                code: `[package]
name = "rust-api"
version = "0.1.0"
edition = "2024"

[[bin]]
name = "hello"
path = "api/hello.rs"

[dependencies]
vercel_runtime = "1"
tokio = { version = "1", features = ["macros", "rt-multi-thread"] }`,
              },
            ],
          },
        ],
      },
      {
        id: 'deploy',
        title: '2. Deploy & cache builds',
        blocks: [
          {
            type: 'p',
            text: 'forkrail compiles releases with `cargo zigbuild --release` targeting Amazon Linux 2023’s glibc 2.34 (`aarch64-unknown-linux-gnu.2.34`) and caches both the Cargo registry and `target/` directory so incremental deploys stay fast.',
          },
          {
            type: 'code',
            title: 'Deploy Rust service',
            language: 'bash',
            code: `forkrail deploy
forkrail deploy --prod`,
          },
        ],
      },
    ],
    relatedDocs: [
      { label: 'Functions in api/', to: '/docs/functions' },
      { label: 'Concurrent compute', to: '/docs/concurrent-compute' },
      { label: 'Spend budgets', to: '/docs/spend-budgets' },
    ],
  },
]

export function getFrameworkGuide(slug: string | undefined): FrameworkGuide | undefined {
  if (!slug) return undefined
  return FRAMEWORK_GUIDES.find((f) => f.slug === slug)
}
