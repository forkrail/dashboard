import type { DocPage } from './types'

export const ROUTING_PAGES: DocPage[] = [
  {
    slug: 'routing',
    category: 'Routing and caching',
    title: 'Redirects, rewrites and headers',
    nav: 'Redirects and rewrites',
    seoTitle: 'Redirects, rewrites, headers and routing rules',
    summary:
      'Route requests with `vercel.json` as you would on Vercel, keep up to a million bulk redirects, and change routing rules without a redeploy.',
    description:
      'Redirects, rewrites, headers, cleanUrls and trailingSlash in vercel.json, bulk redirects from CSV, and routing rules that apply without a redeploy.',
    sections: [
      {
        id: 'order',
        title: 'What runs, in order',
        blocks: [
          {
            type: 'p',
            text: 'Every request to a project goes through the same steps. The project’s **Routing** page in the dashboard draws them for your project, with links to each.',
          },
          {
            type: 'list',
            ordered: true,
            items: [
              'The [firewall](/docs/firewall) and [deployment protection](/docs/deployment-protection).',
              '[Bulk redirects](#bulk-redirects): the project’s own, then the deployment’s.',
              '[Routing rules](#routing-rules), the project’s rules that change without a redeploy.',
              'The deployment’s `vercel.json`: `cleanUrls` and `trailingSlash`, then `redirects`, then `headers`.',
              '[Middleware](/docs/middleware), on the paths it matches.',
              'The deployment’s files, then its `rewrites`, then its functions.',
            ],
          },
        ],
      },
      {
        id: 'vercel-json',
        title: 'Routing in vercel.json',
        blocks: [
          {
            type: 'p',
            text: 'Every routing key of `vercel.json` works as it does on Vercel, for APIs, websites and static sites alike: `redirects`, `rewrites`, `headers`, `cleanUrls`, `trailingSlash`, and the older `routes`. A `vercel.toml` or `vercel.ts` works in its place (one of them per project).',
          },
          {
            type: 'code',
            title: 'vercel.json',
            language: 'json',
            code: `{
  "cleanUrls": true,
  "trailingSlash": false,
  "redirects": [
    { "source": "/old-blog/:slug", "destination": "/blog/:slug", "permanent": true }
  ],
  "rewrites": [
    { "source": "/app/:path*", "destination": "/app/index.html" },
    { "source": "/api/:path*", "destination": "https://api.example.com/:path*" }
  ],
  "headers": [
    { "source": "/(.*)", "headers": [{ "key": "X-Frame-Options", "value": "DENY" }] }
  ]
}`,
          },
          { type: 'h3', id: 'patterns', text: 'Patterns and conditions' },
          {
            type: 'p',
            text: 'Patterns are Vercel’s: `/blog/:slug`, `/docs/:path*`, `/(.*)`, inline regexes such as `/:id(\\\\d+)`, and lookaheads such as `/((?!uk/).*)`. A rule can also require (`has`) or exclude (`missing`) a header, cookie, host or query parameter:',
          },
          {
            type: 'code',
            language: 'json',
            code: `{
  "redirects": [
    {
      "source": "/:path((?!beta/).*)",
      "has": [{ "type": "cookie", "key": "beta", "value": "true" }],
      "destination": "/beta/:path",
      "permanent": false
    }
  ]
}`,
          },
          { type: 'h3', id: 'redirects', text: 'Redirects' },
          {
            type: 'list',
            items: [
              'A redirect answers 308 by default. `"permanent": false` makes it 307, and `statusCode` can be 301, 302, 303, 307 or 308.',
              'The visitor’s query string is kept, with the destination’s parameters set over it: `/old?x=1` redirected to `/new?from=old` lands on `/new?x=1&from=old`.',
            ],
          },
          { type: 'h3', id: 'rewrites', text: 'Rewrites' },
          {
            type: 'list',
            items: [
              'A rewrite to one of the deployment’s files serves that file. A single-page app built with Vite needs one: `{ "source": "/(.*)", "destination": "/index.html" }`.',
              'A rewrite to a function (`/api/main.py`) runs it with the path the visitor asked for.',
              'A rewrite to an `https://` URL is proxied. The other site has 120 seconds to start answering, or the visitor gets 504 `ROUTER_EXTERNAL_TARGET_ERROR`.',
            ],
          },
          { type: 'h3', id: 'headers', text: 'Headers' },
          {
            type: 'p',
            text: 'Headers apply to whatever answers: a file, a function, an external site or the 404 page. A header your function sets itself wins over the same header from `vercel.json`.',
          },
          { type: 'h3', id: 'transforms', text: 'Transforms and mitigations' },
          {
            type: 'p',
            text: 'A route in `routes` can change the request and the answer with Vercel’s `transforms` (`request.headers`, `request.query`, `request.path`, `response.headers`, each with `set`, `append` or `delete`), or answer with the firewall’s deny or challenge using `"mitigate": { "action": "deny" }`.',
          },
          {
            type: 'code',
            language: 'json',
            code: `{
  "routes": [{
    "src": "/home",
    "continue": true,
    "transforms": [
      { "type": "request.query", "op": "set", "target": { "key": "theme" }, "args": "dark" },
      { "type": "response.headers", "op": "delete", "target": { "key": "x-powered-by" } }
    ]
  }]
}`,
          },
          {
            type: 'callout',
            tone: 'note',
            title: 'Mistakes are caught before upload',
            body: 'A pattern that doesn’t compile, a destination that uses a parameter its source doesn’t have, or `permanent` together with `statusCode` stops the deploy with a message, before anything is uploaded. The deploy prints how many rules it found, and each request’s log line names the rule that decided it, such as `redirects[3]`.',
          },
        ],
      },
      {
        id: 'bulk-redirects',
        title: 'Bulk redirects',
        blocks: [
          {
            type: 'p',
            text: 'For thousands of plain path-to-URL redirects, such as an old site’s pages, use bulk redirects: up to 1,000,000 a project, looked up in under a microsecond. Each has a `source` (a path, or a full URL to match one host), a `destination`, and optionally `permanent`, `statusCode`, `caseSensitive` and `preserveQueryParams`.',
          },
          { type: 'h3', id: 'bulk-at-deploy', text: 'With the deployment' },
          {
            type: 'p',
            text: 'Name a CSV, JSON or JSONL file (or a folder of up to 100 of them) in `vercel.json`. The file is read after the build and isn’t served.',
          },
          {
            type: 'code',
            tabs: [
              { label: 'vercel.json', language: 'json', code: `{ "bulkRedirectsPath": "redirects.csv" }` },
              {
                label: 'redirects.csv',
                language: 'text',
                code: `source,destination,permanent
/old-page,/new-page,true
https://old.example.com/blog,/blog,true`,
              },
            ],
          },
          { type: 'h3', id: 'bulk-per-project', text: 'Per project, without a redeploy' },
          {
            type: 'p',
            text: 'Keep them on the project instead, under **Routing → Bulk redirects** or with `forkrail redirects`. Changes are staged as a new version and route nothing until you publish; publishing reaches every router within seconds, and older versions can be restored.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail redirects add my-site /old /new --permanent
forkrail redirects import my-site redirects.csv    # adds to the current ones; --replace for all
forkrail redirects test my-site https://my-site.example.com/old
forkrail redirects publish my-site                 # or: discard, versions, restore VERSION, export`,
          },
          {
            type: 'p',
            text: 'An import through the dashboard or a signed-in CLI is at most 5 MB (about 50,000 redirects). With the install’s AWS credentials (`--aws`) it can be any size.',
          },
        ],
      },
      {
        id: 'routing-rules',
        title: 'Routing rules',
        blocks: [
          {
            type: 'p',
            text: 'Routing rules are the project’s own rewrites, redirects and header changes, kept outside any deployment, so they apply to every deployment at once and change without a redeploy. Each matches a path (exactly, by a pattern like `/blog/:slug`, or by a regex), optionally a host, header, cookie or query, and then:',
          },
          {
            type: 'list',
            items: [
              'rewrites to a path or URL, redirects (301, 302, 303, 307 or 308) or answers with a status;',
              'sets, appends or deletes response headers, request headers and query parameters.',
            ],
          },
          {
            type: 'p',
            text: 'The first rule with a rewrite, redirect or status decides; the header changes of every rule that matches apply. Edit them under **Routing → Routing rules**, or:',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail routes add my-site "API proxy" --src '/api/:path*' --src-syntax path-to-regexp \\
  --action rewrite --dest 'https://api.example.com/:path*'
forkrail routes add my-site "Old blog" --src /blog --src-syntax equals \\
  --action redirect --dest /articles --status 301
forkrail routes add my-site "Login" --src '/account/:path*' --src-syntax path-to-regexp \\
  --action redirect --dest /login --missing cookie:session
forkrail routes add my-site "CORS" --src '^/api/.*$' --set-response-header 'access-control-allow-origin=*'
forkrail routes test my-site /account/x -H 'cookie: session=1'
forkrail routes publish my-site`,
          },
          {
            type: 'p',
            text: 'Like bulk redirects, every change is staged until you publish, with history and restore. Anyone in the team can look and test; members and owners can change them.',
          },
        ],
      },
      {
        id: 'limits',
        title: 'Limits',
        blocks: [
          {
            type: 'table',
            headers: ['What', 'Limit'],
            rows: [
              ['Items in each `vercel.json` routing key', '2,048 (Vercel’s)'],
              ['Length of a source or destination', '4,096 characters'],
              ['Conditions in one `has` or `missing`', '16'],
              ['Bulk redirects per project', '1,000,000'],
              ['Bulk redirect import through a sign-in', '5 MB'],
              ['External rewrite starts answering', '120 seconds'],
            ],
          },
          {
            type: 'p',
            text: 'Cost: routing runs in the routers you already pay for. 2,048 rules add about 7 microseconds to a request.',
          },
        ],
      },
    ],
  },
  {
    slug: 'middleware',
    category: 'Routing and caching',
    title: 'Routing Middleware',
    nav: 'Middleware',
    seoTitle: 'Routing Middleware: run code before every request',
    summary:
      'Run a function before routing to answer, rewrite or redirect a request, or change its headers, with the same `middleware.ts` you use on Vercel.',
    description:
      'Use Routing Middleware on forkrail: middleware.ts with config.matcher, next(), rewrite() and geolocation(), timeouts, cost, and what isn’t supported yet.',
    sections: [
      {
        id: 'add',
        title: 'Add middleware',
        blocks: [
          {
            type: 'p',
            text: 'Put a `middleware.ts` or `middleware.js` at the project’s root. Its `config.matcher` says which paths it runs on; without one it runs on every path.',
          },
          {
            type: 'code',
            title: 'middleware.ts',
            language: 'ts',
            code: `import { next, rewrite, geolocation } from '@vercel/functions'

export const config = { matcher: ['/shop/:path*'] }

export default function middleware(request: Request) {
  const { country } = geolocation(request)
  if (country === 'DE') return rewrite(new URL('/de' + new URL(request.url).pathname, request.url))
  return next({ headers: { 'x-from-middleware': '1' } })
}`,
          },
          {
            type: 'p',
            text: 'The middleware can answer the request itself, let it go on (`next()`), rewrite it to another path or URL (`rewrite()`), change its request headers, and add headers and cookies to the answer. `ipAddress()` and `waitUntil()` from `@vercel/functions` work too.',
          },
          {
            type: 'p',
            text: 'Two other ways to add it: `vercel.json`’s `proxy` key (`{ "entrypoint": "proxy.ts", "matcher": ["/api/:path*"] }`), or a framework’s own middleware (Astro’s `edgeMiddleware`, Nitro’s `vercel-edge`, or any Build Output route with `middlewarePath`).',
          },
        ],
      },
      {
        id: 'how-it-runs',
        title: 'How it runs',
        blocks: [
          {
            type: 'list',
            items: [
              'It’s bundled with esbuild, npm packages included, and runs on Node in the deployment’s own Lambda function. Middleware written for the Edge runtime (`config.runtime: "edge"`) runs on Node too, as Vercel now runs middleware by default.',
              'It runs after `vercel.json`’s redirects and headers, and before the files, rewrites and functions.',
              'It must start answering within its own max duration, or 25 seconds, or the request gets 504 `MIDDLEWARE_INVOCATION_TIMEOUT`.',
              'A request body over 4.5 MB on its paths gets 413 `FUNCTION_PAYLOAD_TOO_LARGE`, as on Vercel.',
              'Each call is in the request’s log line: what the middleware did, and how long it took. **Observability → Middleware** charts it.',
            ],
          },
        ],
      },
      {
        id: 'cost',
        title: 'Cost',
        blocks: [
          {
            type: 'p',
            text: 'Each request the matcher lets in is a call on the deployment’s Lambda worker, billed as Lambda time like any function request. Paths outside the matcher don’t run it and cost nothing extra. Keep the matcher narrow so static files skip it.',
          },
        ],
      },
      {
        id: 'not-supported',
        title: 'Not supported yet',
        blocks: [
          {
            type: 'list',
            items: [
              'Middleware beside a Python API or a single Node server (Express, Nitro’s `node-server`): the deploy refuses it for now. It works beside static sites, Node functions in `api/`, and framework builds.',
              'Middleware written in Python, and `vercel.json`’s `skipMiddlewareRequestBody`.',
              'A root `middleware.ts` in a Next.js project: Next.js brings its own, as on Vercel.',
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'caching',
    category: 'Routing and caching',
    title: 'Caching and ISR',
    seoTitle: 'Caching, ISR and purging by cache tag',
    summary:
      'Serve pages and API answers again without running your function: Incremental Static Regeneration, `s-maxage` caching, and purging by tag.',
    description:
      'How forkrail caches responses: ISR pages, CDN caching with s-maxage and CDN-Cache-Control, x-vercel-cache values, purging by cache tag, and what it costs on AWS.',
    sections: [
      {
        id: 'two-caches',
        title: 'What gets cached',
        blocks: [
          {
            type: 'p',
            text: 'The routers keep two kinds of answers and serve them again without running your function, as Vercel does. Every answer says how it was served in its `x-vercel-cache` header.',
          },
          {
            type: 'table',
            headers: ['x-vercel-cache', 'Meaning'],
            rows: [
              ['`HIT`', 'Served from the cache.'],
              ['`STALE`', 'Served from the cache while it’s made again in the background.'],
              ['`MISS`', 'Not in the cache: the function ran.'],
              ['`PRERENDER`', 'The build’s fallback page, until the page is made.'],
              ['`REVALIDATED`', 'Made again on request, then served.'],
              ['`BYPASS`', 'Draft Mode: the function ran and nothing was kept.'],
            ],
          },
        ],
      },
      {
        id: 'isr',
        title: 'Pages (ISR)',
        blocks: [
          {
            type: 'p',
            text: 'Pages your framework marks for Incremental Static Regeneration (SvelteKit’s `config.isr`, Astro’s `isr`, Nitro’s `isr` route rules, Next.js’s `revalidate`) are kept until they expire, then served once more as `STALE` while the function makes them again, one at a time.',
          },
          {
            type: 'code',
            title: 'src/routes/blog/[slug]/+page.server.ts (SvelteKit)',
            language: 'ts',
            code: `export const config = {
  isr: { expiration: 60 }, // seconds
}`,
          },
          {
            type: 'list',
            items: [
              'A regeneration that fails leaves the page as it was, and is tried again after 30 seconds.',
              'Pages are made without the visitor’s cookies and `Authorization`, since they’re kept for everyone. Draft Mode still gets them.',
              'Each router keeps pages on its own disk (up to 2 GB) and the most used in memory. A page unused for 31 days is dropped.',
              'To make a page again now, send a GET with `x-prerender-revalidate: <the prerender’s bypass token>`.',
            ],
          },
        ],
      },
      {
        id: 'cdn',
        title: 'API and function answers',
        blocks: [
          {
            type: 'p',
            text: 'Any function can ask for its answer to be cached with `s-maxage`, as on Vercel’s CDN. The first of `Vercel-CDN-Cache-Control`, `CDN-Cache-Control` and `Cache-Control` that has one is used.',
          },
          {
            type: 'code',
            title: 'api/prices.ts',
            language: 'ts',
            code: `export async function GET() {
  return Response.json(await loadPrices(), {
    headers: { 'Cache-Control': 's-maxage=60, stale-while-revalidate=300' },
  })
}`,
          },
          {
            type: 'p',
            text: 'That answer is kept for 60 seconds in each router’s memory, then served stale for up to 5 more minutes while one request refreshes it. Visitors get it without the `s-maxage` part.',
          },
          {
            type: 'p',
            text: '**What can be cached:** GET and HEAD requests without `Authorization`, with status 200, 301, 302, 307, 308, 404 or 410, up to 10 MB, and without `set-cookie`, `private`, `no-cache`, `no-store` or `Vary: *`/`Vary: Cookie`. The key is the host, deployment, path and query, plus `Accept`, `Accept-Encoding` and any headers `Vary` names. POST answers are never cached.',
          },
          {
            type: 'p',
            text: 'An answer that sets no caching gets `cache-control: public, max-age=0, must-revalidate`, as on Vercel.',
          },
        ],
      },
      {
        id: 'purge',
        title: 'Purge by tag',
        blocks: [
          {
            type: 'p',
            text: 'Tag what’s cached with a `Vercel-Cache-Tag` header (comma-separated; visitors never see it) or `addCacheTag()` from `@vercel/functions`, then purge by tag:',
          },
          {
            type: 'list',
            items: [
              '**Invalidate**: tagged answers are served once more as `STALE` while they’re made again. This is the safe default.',
              '**Delete**: tagged answers are made again while the next visitor waits. Many paths at once can flood your functions, so prefer invalidate.',
              '`*` purges everything the project’s deployments cached.',
            ],
          },
          {
            type: 'code',
            tabs: [
              {
                label: 'From your app',
                language: 'ts',
                code: `import { invalidateByTag, dangerouslyDeleteByTag } from '@vercel/functions'

await invalidateByTag(['products', 'product-123'])
await dangerouslyDeleteByTag(['products'], { revalidationDeadlineSeconds: 3600 })`,
              },
              {
                label: 'From the CLI',
                language: 'bash',
                code: `forkrail cache invalidate -p my-site --tag products,product-123   # --target production|preview
forkrail cache dangerously-delete -p my-site --tag products --revalidation-deadline-seconds 3600
forkrail cache purge -p my-site     # invalidate everything
forkrail cache ls my-site           # the latest purges`,
              },
            ],
          },
          {
            type: 'p',
            text: 'A purge from your app reaches every router in about half a round trip between regions; one from the CLI or dashboard (**Settings → Caches**) within a second. Tags are case-sensitive, up to 256 bytes each and 128 per answer.',
          },
        ],
      },
      {
        id: 'cost',
        title: 'Cost',
        blocks: [
          {
            type: 'p',
            text: 'Caching has no fixed cost and stores nothing in S3: it lives on the routers’ own memory and disks. Every cached answer is a function run you don’t pay for, and a regeneration is one function request. **Observability → Cache** shows your hit rate.',
          },
        ],
      },
    ],
  },
  {
    slug: 'image-optimization',
    category: 'Routing and caching',
    title: 'Image Optimization',
    seoTitle: 'Image Optimization: resize to WebP and AVIF',
    summary:
      'Resize and convert images on request, with the same `images` settings and `/_vercel/image` URLs as Vercel. Next.js’s `<Image>` works as it is.',
    description:
      'Turn on image optimization in forkrail with vercel.json images: sizes, remotePatterns, formats, caching, limits, and about $0.011 per 1,000 WebP resizes on AWS.',
    sections: [
      {
        id: 'turn-on',
        title: 'Turn it on',
        blocks: [
          {
            type: 'p',
            text: 'Add `images` to `vercel.json`, in Vercel’s shape. The deployment then answers `/_vercel/image?url=…&w=…&q=…` (and `/_next/image` for Next.js).',
          },
          {
            type: 'code',
            title: 'vercel.json',
            language: 'json',
            code: `{
  "images": {
    "sizes": [640, 1080, 1920],
    "formats": ["image/avif", "image/webp"],
    "minimumCacheTTL": 60,
    "remotePatterns": [{ "protocol": "https", "hostname": "^images\\\\.example\\\\.com$" }]
  }
}`,
          },
          {
            type: 'p',
            text: 'Frameworks that bring their own settings work the same way: Next.js’s `images` config, SvelteKit’s adapter `images` option, Astro’s `imageService` and Nuxt Image’s Vercel provider. If `vercel.json` has `images` too, the framework’s are used and the build warns.',
          },
        ],
      },
      {
        id: 'how-it-works',
        title: 'How it works',
        blocks: [
          {
            type: 'list',
            items: [
              '`url` is one of the deployment’s own paths, or a URL elsewhere that `domains` or `remotePatterns` allows.',
              'The image is resized to width `w` (never enlarged) and sent in the first of `formats` the browser accepts.',
              'JPEG, PNG, WebP and AVIF are resized. GIF, SVG (with `dangerouslyAllowSVG`), icons and animations are served as they are.',
              'Each resized image is kept once for the whole install, so a resize made through one region is there for every other. The deployment’s own files are kept by content across redeploys; others follow the longer of their `max-age` and `minimumCacheTTL`.',
              'Images from a function get none of the visitor’s headers (cookies, `Authorization`), since the result is kept for everyone. Keep private images at their own URLs.',
            ],
          },
        ],
      },
      {
        id: 'limits-and-cost',
        title: 'Limits and cost',
        blocks: [
          {
            type: 'table',
            headers: ['What', 'Limit'],
            rows: [
              ['Largest source image', '8,192 pixels a side, as on Vercel'],
              ['Image a function answers', 'Read up to 4 MB'],
              ['Image from another site', 'Read up to 50 MB (Vercel reads up to 300 MB), public addresses only, at most 3 redirects'],
              ['Resized images kept', '31 days from when they’re made'],
            ],
          },
          {
            type: 'p',
            text: 'Cost: nothing while unused, then about **$0.011 per 1,000 WebP resizes** (Lambda time and one S3 write), a little more for AVIF, and $0.0004 per 1,000 reads from S3 when a router’s memory doesn’t have the image.',
          },
        ],
      },
    ],
  },
  {
    slug: 'skew-protection',
    category: 'Routing and caching',
    title: 'Skew protection',
    seoTitle: 'Skew protection: keep open tabs working',
    summary:
      'A page loaded before a deploy keeps talking to the deployment that served it, so its scripts, data requests and server actions don’t break.',
    description:
      'Skew protection keeps open browser tabs on the deployment that served them. On by default for new forkrail projects, free, for Next.js, SvelteKit and Nuxt.',
    sections: [
      {
        id: 'what-it-does',
        title: 'What it does',
        blocks: [
          {
            type: 'p',
            text: 'When you deploy while someone has your site open, their page still has the old deployment’s script names and data shapes. With skew protection, every request that names a deployment (`?dpl=<id>`, the `x-deployment-id` header or the `__vdpl` cookie) is served by that deployment while it’s younger than the maximum age (12 hours by default) and still kept.',
          },
          {
            type: 'p',
            text: 'Your framework does the naming. SvelteKit, Nuxt, TanStack Start, Qwik and React Router set the cookie; Next.js 14.1.4 and later and Astro put the id on their requests. Remix does neither, on Vercel either.',
          },
        ],
      },
      {
        id: 'settings',
        title: 'Turn it on or off',
        blocks: [
          {
            type: 'p',
            text: 'It’s on by default for new projects, from their first successful build, and costs nothing. Change it under **Settings → Advanced → Skew Protection**, or:',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail project my-site --skew-protection on        # or off; applies at once
forkrail project my-site --skew-max-age 7d           # 30m, 12h, 7d...; 'default' is 12 hours
forkrail project my-site --skew-threshold a1b2c3d4   # this deployment and older are never pinned again
forkrail project my-site --skew-allowed-domains app.example.com   # other sites whose pages may pin`,
          },
          {
            type: 'p',
            text: 'Use a threshold after a deploy that fixes a security problem: no open page can reach the older deployments again.',
          },
        ],
      },
      {
        id: 'never-pinned',
        title: 'What’s never pinned',
        blocks: [
          {
            type: 'list',
            items: [
              'A page load or refresh: those always get the newest deployment.',
              'A request from another site, unless it’s one of the allowed domains (up to 12).',
              'A deployment older than the maximum age, older than the threshold, deleted, or from another project.',
              'A preview on a production address, so production names never serve preview code.',
            ],
          },
          {
            type: 'p',
            text: 'Search crawlers from Google and Bing (checked by their published addresses) can reach deployments up to 60 days old, so pages they indexed keep loading. The request log’s `skew` field says what happened to each request that named a deployment.',
          },
        ],
      },
    ],
  },
]
