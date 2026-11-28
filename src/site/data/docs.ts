import type { InstallKind } from '#/site/platform'

export type DocCategory = 'Get started' | 'Deploy' | 'Run' | 'Team'

export type DocBlock =
  | { type: 'p'; text: string }
  | { type: 'list'; ordered?: boolean; items: string[] }
  | {
      type: 'code'
      title?: string
      language?: 'bash' | 'json' | 'ts' | 'http' | 'text'
      code?: string
      tabs?: { label: string; language: 'bash' | 'json' | 'ts' | 'http' | 'text'; code: string; install?: InstallKind }[]
    }
  | { type: 'callout'; tone: 'note' | 'tip' | 'warning'; title: string; body: string }
  | { type: 'table'; headers: string[]; rows: string[][] }

export type DocSection = {
  id: string
  title: string
  blocks: DocBlock[]
}

export type DocPage = {
  slug: string
  category: DocCategory
  title: string
  summary: string
  badge?: string
  sections: DocSection[]
}

export const DOC_CATEGORIES: DocCategory[] = ['Get started', 'Deploy', 'Run', 'Team']

export const DOC_PAGES: DocPage[] = [
  /* ── Get started (4) ──────────────────────────────────────────── */
  {
    slug: 'introduction',
    category: 'Get started',
    title: 'Introduction',
    summary:
      'forkrail is a hosting platform for web apps and APIs that works the way Vercel works, running inside an AWS account you own.',
    sections: [
      {
        id: 'what-it-is',
        title: 'What forkrail is',
        blocks: [
          {
            type: 'p',
            text: 'Install forkrail once in your own AWS account. From then on, your team gets the workflow developers already expect from Vercel: connect a GitHub repository, push code, get an isolated preview URL for every branch, deploy production from `main`, and roll back any release in about five seconds.',
          },
          {
            type: 'p',
            text: 'AWS bills your organization directly at AWS’s own rates with zero platform markup. Your application code, request logs, encrypted secrets, and customer data never leave your AWS account.',
          },
          {
            type: 'callout',
            tone: 'note',
            title: 'Public beta',
            body: 'forkrail is in public beta. Install it yourself with one command or the Mac app (see the Quickstart); releases are on GitHub at `github.com/soorower/forkrail-cli`. It runs in the AWS regions you choose.',
          },
        ],
      },
      {
        id: 'who-it-fits',
        title: 'Who uses forkrail',
        blocks: [
          {
            type: 'list',
            items: [
              '**Teams that need apps and data in their own AWS account** for compliance, security, data residency, or low-latency access to existing RDS, DynamoDB, SQS, and AI services.',
              '**Teams whose hosting bill has outgrown managed PaaS markups** and want to pay AWS’s raw compute and transfer prices.',
              '**Teams tired of maintaining DIY AWS glue** (Terraform/CDK, CloudFront, API Gateway, GitHub Actions scripts, and CloudWatch log queries).',
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'quickstart',
    category: 'Get started',
    title: 'Quickstart',
    summary: 'Install forkrail, sign in from the CLI, deploy a preview URL, and promote it to production.',
    sections: [
      {
        id: 'install',
        title: 'Install forkrail',
        blocks: [
          {
            type: 'p',
            text: 'You need an AWS account, a domain whose DNS is on Cloudflare (the free plan is enough), and a GitHub account. Install the CLI, then run the installer. It asks for everything first, checks the account before it changes anything, and sets everything up in about 15 minutes.',
          },
          {
            type: 'code',
            title: 'Install the CLI and set forkrail up',
            tabs: [
              {
                label: 'macOS and Linux',
                language: 'bash',
                install: 'unix',
                code: `curl -fsSL https://forkrail.com/install | sh
forkrail install`,
              },
              {
                label: 'Windows (PowerShell)',
                language: 'bash',
                install: 'windows',
                code: `irm https://forkrail.com/install.ps1 | iex
forkrail install`,
              },
            ],
          },
          {
            type: 'p',
            text: 'On a Mac you can use the app instead: download it from `https://forkrail.com/download/mac`, open it, and it walks you through the same steps in a window.',
          },
        ],
      },
      {
        id: 'install-access',
        title: 'CLI sign-in',
        blocks: [
          {
            type: 'p',
            text: 'Once forkrail is installed, its owner can add teammates by their GitHub usernames. Developers do not need AWS IAM keys to deploy. They sign in through the install’s dashboard:',
          },
          {
            type: 'code',
            title: 'Authenticate from your terminal',
            language: 'bash',
            code: `# Sign in through your team's dashboard (opens GitHub sign-in)
forkrail login https://dashboard.acme.dev

# Or link directly as an AWS account administrator
forkrail link --profile acme-aws --region us-east-1`,
          },
        ],
      },
      {
        id: 'first-deploy',
        title: 'Deploy your first project',
        blocks: [
          {
            type: 'p',
            text: 'Run `forkrail deploy` inside any supported frontend or API repository. forkrail detects the framework, builds in an isolated builder inside your account, warms workers in both regions, and prints a live preview URL.',
          },
          {
            type: 'code',
            title: 'Preview, production, and rollback',
            language: 'bash',
            code: `cd ~/code/storefront
forkrail deploy
# → Ready: https://storefront-9f4a2d1c.acme.dev

# Promote or ship straight to production
forkrail deploy --prod
# → Live: https://storefront.acme.dev

# Instant rollback (~5 seconds)
forkrail rollback storefront`,
          },
        ],
      },
    ],
  },
  {
    slug: 'how-forkrail-works',
    category: 'Get started',
    title: 'How forkrail works',
    summary: 'Global anycast routing, regional Rust routers, reverse-HTTP/2 Lambda workers, and automatic multi-region failover.',
    sections: [
      {
        id: 'multi-region-architecture',
        title: 'Inside your AWS account',
        blocks: [
          {
            type: 'p',
            text: 'Every install runs entirely inside your AWS account behind one global anycast address (`AWS Global Accelerator`). Traffic enters the nearest healthy regional router across the AWS regions you enable.',
          },
          {
            type: 'code',
            title: 'Request datapath',
            language: 'text',
            code: `visitor ─▶ global anycast address ─▶ forkrail routers (your active AWS regions)
                                             │
                 ┌───────────────────────────┼───────────────────────────┐
                 ▼                           ▼                           ▼
         Edge Firewall               Statics & ISR Cache         AWS Lambda Workers
         Rules · IP · Attack Mode    S3 + cross-region peer      Up to 10 req / worker`,
          },
          {
            type: 'list',
            items: [
              '**Sub-minute regional failover:** Health checks watch every configured AWS region continuously. Add as many regions as your users need — if one region stops answering, visitors route automatically to the next healthy region in under a minute.',
              '**Workers stay idle at zero cost:** Every deployment publishes an immutable Lambda function version. Idle previews and historical releases cost nothing until requested.',
              '**Reverse HTTP/2 workers:** Rather than spinning a fresh worker per request, running workers dial out to the router and accept up to 10 concurrent streams.',
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'moving-from-vercel',
    category: 'Get started',
    title: 'Moving from Vercel',
    summary: 'What carries over unchanged from Vercel, how to verify a preview side by side, and where services differ.',
    sections: [
      {
        id: 'three-steps',
        title: 'Three-step migration',
        blocks: [
          {
            type: 'list',
            ordered: true,
            items: [
              '**Copy environment variables:** Add variables with `forkrail env add` or paste a `.env` file in the dashboard (leave out `VERCEL_OIDC_TOKEN`, which is a short-lived Vercel token).',
              '**Verify a preview:** Run `forkrail deploy` and check pages, headers (`x-vercel-cache`), streaming responses, image optimization, and APIs against your existing deployment.',
              '**Switch production & DNS:** Run `forkrail deploy --prod`, attach your custom domain, wait for its automatic TLS certificate, and update your CNAME.',
            ],
          },
        ],
      },
      {
        id: 'compatibility-notes',
        title: 'Environment compatibility & OIDC services',
        blocks: [
          {
            type: 'p',
            text: 'forkrail injects `VERCEL=1`, `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, `VERCEL_REGION`, and git metadata variables, alongside `@vercel/functions` (`waitUntil`, `geolocation`, `ipAddress`) and `@vercel/firewall` rate limit checks.',
          },
          {
            type: 'callout',
            tone: 'warning',
            title: 'Services using Vercel OIDC tokens',
            body: 'Libraries relying solely on Vercel OIDC tokens (`@ai-sdk/gateway` without `AI_GATEWAY_API_KEY`, or `@vercel/blob` without `BLOB_READ_WRITE_TOKEN`) flag warnings during build. Supply a standard API token or point storage directly at S3 and Bedrock using a project IAM role.',
          },
        ],
      },
    ],
  },

  /* ── Deploy (6) ───────────────────────────────────────────────── */
  {
    slug: 'deploy-from-github',
    category: 'Deploy',
    title: 'Deploy from GitHub',
    summary: 'Branch preview URLs, live pull request comments, monorepo root directories, and automatic branch cleanup.',
    sections: [
      {
        id: 'git-workflow',
        title: 'Push to preview, merge to ship',
        blocks: [
          {
            type: 'p',
            text: 'Connect a repository once through your install’s own GitHub App under **Settings → Git**. Every push to a feature branch forks off onto its own preview URL (`<project>-git-<branch>.<domain>`) and posts a single live-updated comment on the pull request.',
          },
          {
            type: 'p',
            text: 'Merging into the production branch deploys straight to production. When a branch is deleted after merge, its temporary preview deployments and Lambda versions clean up automatically.',
          },
          {
            type: 'list',
            items: [
              '**Monorepos:** Attach one GitHub repository to multiple projects with distinct root directories (`apps/web`, `services/api`).',
              '**Team-only previews:** Protect every preview behind GitHub team sign-in so only members added by an owner can view staging links.',
              '**Deploy hooks & skip rules:** Respects `git.deploymentEnabled` and `ignoreCommand` from `vercel.json`, plus webhook deploy hooks for CMS triggers.',
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'deployments-and-rollbacks',
    category: 'Deploy',
    title: 'Deployments & rollbacks',
    summary: 'Immutable URLs, staged production promotion, and five-second rollbacks.',
    sections: [
      {
        id: 'immutable-versions',
        title: 'Immutable deployments & instant rollback',
        blocks: [
          {
            type: 'p',
            text: 'Every deployment keeps its own permanent URL (`https://<project>-<id>.<domain>`) and published Lambda function version. Rolling back production switches the router’s live alias back to the earlier version without rebuilding — taking about five seconds.',
          },
          {
            type: 'code',
            title: 'Promote or roll back from the CLI',
            language: 'bash',
            code: `# List deployments for a project
forkrail ls storefront

# Promote a staged deployment to production
forkrail promote dpl_2712430a

# Roll back production immediately
forkrail rollback storefront`,
          },
        ],
      },
      {
        id: 'staged-deployments',
        title: 'Staged production deployments',
        blocks: [
          {
            type: 'p',
            text: 'Toggle **Auto-assign custom domains** off under project settings (or pass `--skip-domain`) to build and verify a production deployment with production environment variables before pointing your custom domain at it.',
          },
        ],
      },
    ],
  },
  {
    slug: 'frameworks',
    category: 'Deploy',
    title: 'Frameworks',
    summary: 'Websites with Vercel adapters, static sites, Python/Node/Go/Rust APIs, and honest status on Next.js.',
    sections: [
      {
        id: 'web-frameworks',
        title: 'Websites & full-stack frameworks',
        blocks: [
          {
            type: 'p',
            text: 'Websites deploy through each framework’s official Vercel adapter without changing your source files or configs. Prerendered ISR pages, routing middleware, image optimization (`/_vercel/image`), and skew protection are handled directly by the router.',
          },
          {
            type: 'table',
            headers: ['Framework', 'Support status', 'Capabilities'],
            rows: [
              ['SvelteKit', 'Production ready', 'SSR, streaming, `config.isr`, images, middleware, skew'],
              ['Astro', 'Production ready', 'SSR, islands, `isr`, `imageService`, `edgeMiddleware`'],
              ['Nuxt & Nitro', 'Production ready', 'Route rules, `isr`/`swr`, Nuxt Image, Nitro v3 cron tasks'],
              ['TanStack Start', 'Production ready', 'SSR, streaming, ISR route rules, skew, Nitro tasks'],
              ['React Router 7 & Remix 2', 'Production ready', 'Vite SSR, streaming, `vercelPreset()`, middleware'],
              ['Vite & Static sites', 'Production ready', 'Zero-Lambda S3 static serving (`cleanUrls`, redirects)'],
              ['Next.js', 'Beta', 'Standalone & direct handlers work with shared cache; not yet recommended for critical production'],
            ],
          },
        ],
      },
      {
        id: 'apis',
        title: 'APIs & zero-config functions',
        blocks: [
          {
            type: 'list',
            items: [
              '**Python:** FastAPI, Django, Flask, or any ASGI/WSGI entrypoint (`requirements.txt`, `pyproject.toml`, `uv.lock`, or `Pipfile.lock`).',
              '**Node.js:** Express, Hono, Fastify, Koa, NestJS, or zero-config `api/` TypeScript/JS files exporting web `fetch` or `(req, res)` handlers.',
              '**Go & Rust:** Go HTTP handlers and Rust `[[bin]]` endpoints compiled for Linux arm64 (`provided.al2023`).',
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'environment-variables',
    category: 'Deploy',
    title: 'Environment variables',
    summary: 'Per-environment and per-branch secrets encrypted under an AWS KMS key in your account.',
    sections: [
      {
        id: 'kms-encryption',
        title: 'Encrypted in your account, never read back',
        blocks: [
          {
            type: 'p',
            text: 'Production and Preview values are stored as KMS-encrypted SSM parameters under a dedicated key in your own AWS account. Once written, values are masked in build logs and can never be read back from the dashboard or CLI.',
          },
          {
            type: 'p',
            text: 'When a project’s environment variables exceed Lambda’s native 4 KB block (up to 64 KB total), forkrail encrypts them into an ephemeral AES-256-GCM layer for that deployment version and immediately deletes the layer resource after publishing.',
          },
          {
            type: 'code',
            title: 'Production, branch overrides, and local development',
            language: 'bash',
            code: `# Write a secret to production via stdin
printf 'live_secret_value' | forkrail env add storefront STRIPE_SECRET --target production

# Override a preview variable for one branch only
forkrail env add storefront API_ORIGIN --git-branch feat/new-checkout

# Pull Development values locally into .env.local
forkrail env pull
forkrail env run -- npm run dev`,
          },
        ],
      },
    ],
  },
  {
    slug: 'domains',
    category: 'Deploy',
    title: 'Domains',
    summary: 'Custom domains, automatic Let’s Encrypt certificates, www redirects, and branch domains.',
    sections: [
      {
        id: 'certificates-and-dns',
        title: 'Custom domains & automatic TLS',
        blocks: [
          {
            type: 'p',
            text: 'Point a CNAME to your project’s domain (or apex A records to your install’s two global addresses). Before asking Let’s Encrypt for a certificate, forkrail checks authoritative nameservers so pending DNS changes never waste ACME rate limits. Certificates auto-renew automatically.',
          },
          {
            type: 'code',
            title: 'Attach domains, redirects, and branch targets',
            language: 'bash',
            code: `forkrail domains add shop.acme.dev storefront
forkrail domains add www.acme.dev storefront --redirect shop.acme.dev --status 308
forkrail domains add staging.acme.dev storefront --branch staging`,
          },
        ],
      },
    ],
  },
  {
    slug: 'cron-schedules',
    category: 'Deploy',
    title: 'Cron schedules',
    summary: 'Standard vercel.json schedules, manual triggers, and framework task integration.',
    sections: [
      {
        id: 'configuring-crons',
        title: 'Defining & managing schedules',
        blocks: [
          {
            type: 'p',
            text: 'Add `crons` in `vercel.json` (or use Nitro v3 `scheduledTasks`). forkrail schedules each job in your AWS account and dispatches an authenticated request to your production deployment (`Authorization: Bearer $CRON_SECRET` when configured).',
          },
          {
            type: 'code',
            title: 'vercel.json & schedule management',
            tabs: [
              {
                label: 'vercel.json',
                language: 'json',
                code: `{
  "crons": [
    { "path": "/api/cron/daily-sync", "schedule": "0 4 * * *" }
  ]
}`,
              },
              {
                label: 'CLI',
                language: 'bash',
                code: `forkrail schedules ls storefront
forkrail schedules run storefront daily-sync
forkrail schedules disable storefront daily-sync`,
              },
            ],
          },
        ],
      },
    ],
  },

  /* ── Run (4) ──────────────────────────────────────────────────── */
  {
    slug: 'concurrent-compute',
    category: 'Run',
    title: 'Concurrent compute',
    summary: 'Pack up to 10 concurrent requests onto one worker so I/O-bound APIs pay once instead of ten times.',
    sections: [
      {
        id: 'packing-requests',
        title: 'One worker, up to ten requests',
        blocks: [
          {
            type: 'p',
            text: 'Standard serverless billing charges for a separate worker per concurrent request — even when nine of those workers sit idle waiting on Postgres queries or third-party API calls. forkrail’s router packs up to **10 concurrent requests** onto a single warm worker over reverse HTTP/2.',
          },
          {
            type: 'p',
            text: 'Admission checks monitor each worker’s learned memory footprint and CPU headroom before routing another stream to it, and cold queues speculatively spawn a second worker after 100 ms.',
          },
          {
            type: 'p',
            text: 'Ten is the default. **Max requests per instance** under Concurrent compute in a project’s settings (or `forkrail project <name> --max-inflight N`) sets it anywhere from 2 to 50 (about one per 50 MB of memory: 15 at 768 MB), and applies within seconds without a redeploy. Fewer keeps less traffic on each worker and its outbound IP.',
          },
        ],
      },
      {
        id: 'opting-out',
        title: 'Dedicated worker per request (`"fluid": false`)',
        blocks: [
          {
            type: 'p',
            text: 'If a specific API needs strict isolation or a separate worker per request, set `"fluid": false` in `vercel.json` (or `forkrail project <name> --concurrent false`) to run one request per worker.',
          },
        ],
      },
    ],
  },
  {
    slug: 'logs-and-observability',
    category: 'Run',
    title: 'Logs & observability',
    summary: 'Every request and app stdout line searchable in ClickHouse, live tailing, p50–p95 latency, and cold starts.',
    sections: [
      {
        id: 'request-logs',
        title: 'Searchable request logs & live tail',
        blocks: [
          {
            type: 'p',
            text: 'Every request, console log line (`stdout`/`stderr`), and outgoing HTTP call from your functions flows through your own ClickHouse analytics node inside your AWS account — avoiding AWS CloudWatch Logs ingestion altogether.',
          },
          {
            type: 'code',
            title: 'Live tail from the CLI',
            language: 'bash',
            code: `# Stream live requests and application console output
forkrail logs storefront --app --follow

# Inspect a single trace by request id
forkrail logs storefront --request req_01J9XK2M8F`,
          },
        ],
      },
      {
        id: 'metrics',
        title: 'Latency, errors & cold starts',
        blocks: [
          {
            type: 'p',
            text: 'The Observability tab surfaces traffic volume, 4xx/5xx error rates, p50 / p75 / p95 duration percentiles, cold-start percentages, external API call latencies, middleware timing, and cache hit ratios across your whole team or a single function.',
          },
        ],
      },
    ],
  },
  {
    slug: 'firewall-and-protection',
    category: 'Run',
    title: 'Firewall & protection',
    summary: 'Per-project custom rules, IP blocks, rate limits, Attack Mode, Vercel firewall import, and team-only previews.',
    sections: [
      {
        id: 'waf-rules',
        title: 'Custom rules, rate limits & Attack Mode',
        blocks: [
          {
            type: 'p',
            text: 'Every project includes an edge firewall enforced directly in the regional Rust routers before functions wake. Create rules by path, header, IP/CIDR, country, ASN, or TLS fingerprint; enable IP blocks; configure fixed-window or token-bucket rate limits; or toggle **Attack Mode** to challenge suspicious browsers.',
          },
          {
            type: 'code',
            title: 'Import Vercel rules verbatim or manage from CLI',
            language: 'bash',
            code: `# Import an existing Vercel firewall configuration export unchanged
forkrail firewall import storefront vercel-firewall.json

# Add a rate limit or toggle Attack Mode
forkrail firewall rule add storefront --name "API rate limit" --if 'path pre /api' --then rate_limit --requests 600 --window 60
forkrail firewall attack-mode storefront --for 6h`,
          },
        ],
      },
      {
        id: 'preview-protection',
        title: 'Team-only previews',
        blocks: [
          {
            type: 'p',
            text: 'Deployment protection restricts preview URLs to teammates signed into your install via GitHub, while keeping optional automation bypass tokens available for E2E checks.',
          },
        ],
      },
    ],
  },
  {
    slug: 'spend-budgets',
    category: 'Run',
    title: 'Spend budgets',
    summary: 'Real-time AWS cost tracking and automatic project pauses the moment a monthly budget is reached.',
    sections: [
      {
        id: 'budget-pauses',
        title: 'Hard protection against runaway loops',
        blocks: [
          {
            type: 'p',
            text: 'Instead of waiting hours for AWS Cost Explorer alerts, forkrail meters compute, egress, and requests continuously in the router as traffic happens. You set a team monthly budget plus optional per-project budgets.',
          },
          {
            type: 'list',
            items: [
              '**Instant router pause:** The moment a project hits 100% of its budget, routers cut traffic immediately and an independent AWS guard sets function concurrency to zero.',
              '**Manual-only resume:** Paused projects stay paused until an owner explicitly clicks **Resume** in Spend Management (or runs `forkrail spend resume`), so a quiet bug never restarts itself.',
              '**Item-by-item Usage:** The Usage view tracks every AWS line item month-to-date — compute, transfer, fixed nodes, free allowances, and projected month-end pace.',
            ],
          },
        ],
      },
    ],
  },

  /* ── Team (2) ─────────────────────────────────────────────────── */
  {
    slug: 'team-and-sign-in',
    category: 'Team',
    title: 'Team & sign-in',
    summary: 'Passwordless GitHub sign-in scoped to your install, plus Owner, Member, Developer, and Viewer roles.',
    sections: [
      {
        id: 'github-sign-in',
        title: 'Continue with GitHub — no AWS IAM needed',
        blocks: [
          {
            type: 'p',
            text: 'Each install creates its own GitHub App stored securely in your AWS account. Owners invite teammates by GitHub username — no passwords or AWS IAM accounts are handed out. Teammates visit `/login` (or your install’s custom dashboard URL) and choose **Continue with GitHub**.',
          },
          {
            type: 'table',
            headers: ['Role', 'Capabilities'],
            rows: [
              ['Owner', 'Everything a Member can do, plus manage members, roles, spend budgets, and install infrastructure'],
              ['Member', 'Deploy to production, promote, roll back, edit production env vars, configure domains and firewall'],
              ['Developer', 'Deploy and redeploy previews, manage preview env vars; production deploys and settings blocked'],
              ['Viewer', 'Read deployments, logs, observability, usage, and env variable names'],
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'cli',
    category: 'Team',
    title: 'CLI reference',
    summary: 'Complete reference for forkrail CLI commands across deploys, rollbacks, logs, domains, env, firewall, and spend.',
    sections: [
      {
        id: 'command-table',
        title: 'Essential commands',
        blocks: [
          {
            type: 'table',
            headers: ['Command', 'Purpose'],
            rows: [
              ['`forkrail login <url>`', 'Sign in through your team dashboard via GitHub (no AWS credentials needed)'],
              ['`forkrail deploy [--prod]`', 'Build, warm workers, and deploy current folder to preview or production'],
              ['`forkrail rollback <project>`', 'Instant rollback (~5 seconds) to the previous production Lambda version'],
              ['`forkrail promote <deployment-id>`', 'Promote a staged or preview deployment to production'],
              ['`forkrail logs <project> [--app] [--follow]`', 'Live tail or query ClickHouse request logs and console output'],
              ['`forkrail domains add|ls|check|rm`', 'Manage custom domains, redirects, branch domains, and TLS checks'],
              ['`forkrail env add|ls|pull|run|rm`', 'Manage encrypted production/preview secrets and local `.env` pulls'],
              ['`forkrail firewall rule|ip|import|attack-mode`', 'Manage custom WAF rules, rate limits, and Vercel firewall imports'],
              ['`forkrail spend show|budget|resume`', 'Inspect real-time monthly AWS spend, configure caps, and resume pauses'],
              ['`forkrail schedules ls|run|enable|disable`', 'Inspect or trigger `vercel.json` cron schedules on demand'],
            ],
          },
        ],
      },
    ],
  },
]

export function getDocPage(slug: string | undefined): DocPage {
  if (!slug) return DOC_PAGES[0]
  return DOC_PAGES.find((p) => p.slug === slug) ?? DOC_PAGES[0]
}
