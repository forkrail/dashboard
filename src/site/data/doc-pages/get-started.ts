import type { DocPage } from './types'

export const GET_STARTED_PAGES: DocPage[] = [
  {
    slug: 'introduction',
    category: 'Get started',
    title: 'Introduction',
    seoTitle: 'Self-hosted Vercel alternative on your AWS',
    summary:
      'forkrail is a free, open-source hosting platform for websites and APIs. You install it in your own AWS account, and it works the way Vercel works: push code, get a preview URL, ship to production, roll back in seconds.',
    description:
      'Learn how forkrail deploys websites and APIs into your own AWS account with git previews, instant rollbacks, custom domains, logs, a firewall and spend limits.',
    sections: [
      {
        id: 'what-it-is',
        title: 'What forkrail is',
        blocks: [
          {
            type: 'p',
            text: 'forkrail is a complete hosting platform that runs inside an AWS account you own. One command sets it up. After that your team gets the workflow it already knows from Vercel: connect a GitHub repository, push a branch to get a preview URL, merge to deploy production, and roll back any release instantly.',
          },
          {
            type: 'p',
            text: 'It reads the configuration you already have. `vercel.json` (redirects, rewrites, headers, crons, functions, images) works as it is, and frameworks build through their own Vercel adapters, so most projects move without a code change.',
          },
          {
            type: 'list',
            items: [
              '**Open source and free.** forkrail is Apache-2.0 licensed. There is no forkrail bill, no seat price and no usage tier. The source is on [GitHub](https://github.com/forkrail/forkrail).',
              '**Your account, your bill.** Functions, files, logs and secrets stay in your AWS account. AWS bills you directly at its own prices, and your AWS credits and discounts apply. See [Pricing and costs](/docs/pricing).',
              '**Production-ready building blocks.** Requests go through forkrail’s own router, functions run on AWS Lambda, static files are served from S3, and logs land in ClickHouse, all in your account.',
            ],
          },
          {
            type: 'callout',
            tone: 'note',
            title: 'Public beta',
            body: 'forkrail is in public beta. Install it with one command or the Mac app (see the [Quickstart](/docs/quickstart)). Releases are published on GitHub at `github.com/forkrail/forkrail`.',
          },
        ],
      },
      {
        id: 'features',
        title: 'What you get',
        blocks: [
          {
            type: 'table',
            headers: ['Feature', 'What it does'],
            rows: [
              ['[Git deploys](/docs/deploy-from-github)', 'Every push builds. Branches get preview URLs, the production branch goes live, pull requests get a status comment.'],
              ['[CLI deploys](/docs/deploy)', '`forkrail deploy` uploads a folder and builds it in your account. `--prod` ships it.'],
              ['[Coding agents](/docs/agents)', 'Claude Code, Codex and Cursor deploy, read logs and roll back through `forkrail mcp`, as you and within your budget.'],
              ['[Instant rollback](/docs/deployments-and-rollbacks)', 'Every deployment keeps its own URL and Lambda version. Rolling back moves production in about five seconds, with no rebuild.'],
              ['[Frameworks](/docs/frameworks)', 'SvelteKit, Astro, Nuxt, TanStack Start, React Router, Remix, static sites, and Next.js.'],
              ['[APIs](/docs/languages)', 'Python (FastAPI, Flask, Django), Node.js (Express, Hono, Fastify, NestJS), Go and Rust.'],
              ['[Concurrent compute](/docs/concurrent-compute)', 'Many requests share one warm worker, so I/O-bound APIs pay for one environment instead of ten.'],
              ['[Domains](/docs/domains)', 'Custom domains, apex and wildcard domains, automatic Let’s Encrypt certificates, redirects and branch domains.'],
              ['[Firewall](/docs/firewall)', 'Custom rules, IP blocks, rate limits, bot challenges and Attack Mode, in front of every deployment.'],
              ['[Logs](/docs/logs-and-observability)', 'Every request and every line your app prints, searchable, with latency, cold starts and outgoing calls.'],
              ['[Spend limits](/docs/spend-budgets)', 'Monthly budgets that pause a project within about a second of being reached.'],
            ],
          },
        ],
      },
      {
        id: 'how-it-fits',
        title: 'How the pieces fit',
        blocks: [
          {
            type: 'p',
            text: 'A visitor’s request reaches a forkrail **router**, a small EC2 server in your account. The router checks the firewall, serves static files and cached pages itself, and sends everything else to your app’s **function** on AWS Lambda. Builds run in a **builder** function in the same account. The **dashboard** is itself a forkrail project, served at `dashboard.<your domain>`. [How forkrail works](/docs/how-forkrail-works) walks through each part.',
          },
        ],
      },
      {
        id: 'next-steps',
        title: 'Where to go next',
        blocks: [
          {
            type: 'cards',
            items: [
              { title: 'Quickstart', text: 'Install forkrail and deploy your first app.', href: '/docs/quickstart' },
              { title: 'Moving from Vercel', text: 'Move a project, check a preview side by side, switch DNS.', href: '/docs/moving-from-vercel' },
              { title: 'Pricing and costs', text: 'What the install costs a day, and what traffic costs on AWS.', href: '/docs/pricing' },
              { title: 'Differences from Vercel', text: 'What works the same, what works differently, and what is not built yet.', href: '/docs/vercel-differences' },
              { title: 'CLI reference', text: 'Every `forkrail` command and its options.', href: '/docs/cli' },
              { title: 'Limits', text: 'Sizes, timeouts and counts, side by side with Vercel’s.', href: '/docs/limits' },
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
    seoTitle: 'Quickstart: install and deploy your first app',
    summary: 'Install the CLI, set forkrail up in your AWS account, and deploy a preview and then production. It takes about 20 minutes, most of it waiting.',
    description:
      'Install the forkrail CLI, set forkrail up in your AWS account with one command, sign in with GitHub, and deploy your first preview and production URL.',
    sections: [
      {
        id: 'before-you-start',
        title: 'Before you start',
        blocks: [
          {
            type: 'list',
            items: [
              '**An AWS account** where you can sign in as an administrator or the root user (the root user needs MFA turned on).',
              '**A domain whose DNS is on Cloudflare.** The free plan is enough. Your apps get names under it, like `my-app.example.com`.',
              '**A GitHub account.** You and your team sign in to the dashboard with it.',
            ],
          },
          {
            type: 'p',
            text: 'You don’t need Docker, Rust or the AWS CLI. [Install forkrail](/docs/install) covers every requirement and option in detail.',
          },
        ],
      },
      {
        id: 'install',
        title: 'Install and set up',
        blocks: [
          {
            type: 'steps',
            items: [
              {
                title: 'Install the CLI',
                text: 'On macOS or Linux, run the install script. On Windows, use PowerShell: `irm https://forkrail.com/install.ps1 | iex`. On a Mac you can also download the app from `forkrail.com/download/mac`, which runs the same installer in a window.',
                code: 'curl -fsSL https://forkrail.com/install | sh',
              },
              {
                title: 'Run the installer',
                text: 'A page opens in your browser. Sign in to AWS, answer a few questions (domain, region, alert email, Cloudflare token) and click once on GitHub to create your install’s GitHub App. The installer checks the account before it changes anything, then sets everything up on its own in about 15 minutes.',
                code: 'forkrail install',
              },
              {
                title: 'Open the dashboard',
                text: 'When it finishes, open `https://dashboard.<your domain>` and choose **Continue with GitHub**. Whoever created the GitHub App is the install’s first owner.',
              },
              {
                title: 'Sign in the CLI',
                text: 'This links your terminal to the install. A page opens where you approve it with your GitHub sign-in. No AWS keys are needed for day-to-day work.',
                code: 'forkrail login https://dashboard.example.com',
              },
            ],
          },
        ],
      },
      {
        id: 'first-deploy',
        title: 'Deploy your first app',
        blocks: [
          {
            type: 'steps',
            items: [
              {
                title: 'Deploy a preview',
                text: 'Run `forkrail` in your project’s folder (it’s short for `forkrail deploy`). forkrail finds the framework, uploads the source, builds it in your account and prints a preview URL. The project is named after the folder unless you pass `--project`.',
                code: 'cd ~/code/my-app\nforkrail\n# Preview: https://my-app-9f4a2d1c.example.com',
              },
              {
                title: 'Ship it to production',
                text: 'Add `--prod`. The production URL is `https://<project>.<your domain>`, and you can add your own domain to it later.',
                code: 'forkrail --prod\n# Production: https://my-app.example.com',
              },
              {
                title: 'Roll back if you need to',
                text: 'Production moves back to the previous production deployment in about five seconds, without a rebuild.',
                code: 'forkrail rollback my-app',
              },
            ],
          },
          {
            type: 'callout',
            tone: 'tip',
            title: 'Prefer deploying from GitHub?',
            body: 'In the dashboard choose **New project**, **Import** a repository, and click **Deploy**. From then on every push deploys: branches to previews and the production branch to production. See [Deploy from GitHub](/docs/deploy-from-github).',
          },
        ],
      },
      {
        id: 'next',
        title: 'Next steps',
        blocks: [
          {
            type: 'cards',
            items: [
              { title: 'Add a custom domain', text: 'Serve production on your own domain with an automatic certificate.', href: '/docs/domains' },
              { title: 'Set environment variables', text: 'Encrypted secrets for production, previews and local development.', href: '/docs/environment-variables' },
              { title: 'Invite your team', text: 'Add teammates by GitHub username and pick their roles.', href: '/docs/team-and-sign-in' },
              { title: 'Set a spend limit', text: 'Pick a monthly budget so a runaway loop can’t run up a bill.', href: '/docs/spend-budgets' },
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'install',
    category: 'Get started',
    title: 'Install forkrail',
    seoTitle: 'Install forkrail in your AWS account',
    summary:
      'One command, `forkrail install`, sets forkrail up in an AWS account. It checks the account first, changes nothing until the checks pass, and picks up where it stopped if you run it again.',
    description:
      'Install forkrail in your own AWS account with one command: requirements, setup steps, what gets created, the daily AWS cost, and how to uninstall.',
    sections: [
      {
        id: 'get-the-cli',
        title: 'Get the CLI',
        blocks: [
          {
            type: 'code',
            title: 'Install the forkrail CLI',
            tabs: [
              { label: 'macOS and Linux', language: 'bash', install: 'unix', code: 'curl -fsSL https://forkrail.com/install | sh' },
              { label: 'Windows (PowerShell)', language: 'bash', install: 'windows', code: 'irm https://forkrail.com/install.ps1 | iex' },
            ],
          },
          {
            type: 'p',
            text: 'The script downloads the newest release from GitHub, checks it against its SHA-256, and puts `forkrail` in `~/.local/bin` (set `FORKRAIL_BIN` to choose another folder). It runs on macOS (Apple silicon and Intel), Linux (x86_64 and arm64) and Windows (x64 and Arm64). The macOS builds are signed and notarized by Apple.',
          },
          {
            type: 'p',
            text: '**On a Mac without Terminal:** download Forkrail.dmg from `forkrail.com/download/mac`, drag Forkrail to Applications and open it. The app is the same installer with its page in a window of its own. AWS and GitHub sign-in still open in your browser, where passkeys work.',
          },
        ],
      },
      {
        id: 'requirements',
        title: 'What you need',
        blocks: [
          {
            type: 'table',
            headers: ['Requirement', 'Details'],
            rows: [
              [
                'An AWS account',
                'Sign in as an administrator or the root user: the install creates roles, keys and servers. The root user needs an MFA device first (IAM → Security credentials → Assign MFA device; a passkey takes a minute). The installer signs you in itself, so the AWS CLI isn’t needed. A computer already signed in (`aws login`, `aws sso login`, an access key, CloudShell) is used as it is.',
              ],
              [
                'A domain on Cloudflare DNS',
                'The free plan is enough. Apps get `<project>.<domain>` and the dashboard `dashboard.<domain>`. The installer adds one record, `*.<domain>`, and never touches records it didn’t make.',
              ],
              [
                'A Cloudflare API token',
                'With DNS edit and zone read on that domain. The setup page has a button that opens Cloudflare with the token filled in: click **Continue to summary**, then **Create Token**, and paste it.',
              ],
              ['A GitHub account', 'The installer creates a GitHub App for your install. Your team signs in to the dashboard with it, and it reads repositories you choose to deploy.'],
              ['An email address (optional)', 'For alerts: the monthly budget and certificate problems.'],
            ],
          },
          {
            type: 'h3',
            id: 'dns-elsewhere',
            text: 'If your domain’s DNS is somewhere else',
          },
          {
            type: 'p',
            text: 'The installer asks where your DNS is first. If it’s at GoDaddy, Namecheap, Route 53 or anywhere else, it shows how to move it and stops before changing anything. The domain stays registered where it is; only its DNS moves.',
          },
          {
            type: 'steps',
            items: [
              { title: 'Add the domain to Cloudflare', text: 'Use the free plan.' },
              { title: 'Change the nameservers', text: 'Where you bought the domain, replace its nameservers with the two Cloudflare shows.' },
              { title: 'Run the installer again', text: 'When Cloudflare says the domain is active (usually within an hour), run `forkrail install` again.' },
            ],
          },
        ],
      },
      {
        id: 'run-it',
        title: 'Run the installer',
        blocks: [
          {
            type: 'code',
            language: 'bash',
            code: 'forkrail install',
          },
          {
            type: 'p',
            text: 'Everything you do happens in the first few minutes:',
          },
          {
            type: 'steps',
            items: [
              { title: 'Sign in to AWS', text: 'Click **Sign in to AWS** on the page. AWS’s sign-in page opens in your browser. Sign in to the account forkrail goes in.' },
              {
                title: 'Answer the questions',
                text: 'Where your DNS is, the domain, the AWS region (US East, N. Virginia unless you pick another), an alert email and the Cloudflare token.',
              },
              { title: 'Wait for the checks', text: 'The installer checks the account’s limits and the token. Nothing is created until they pass.' },
              {
                title: 'Create the GitHub App',
                text: 'Click **Create the GitHub App**. GitHub opens with the app filled in: click **Create GitHub App**. If GitHub asks you to confirm your password or passkey and then shows an empty form, click the page’s button again.',
              },
            ],
          },
          {
            type: 'p',
            text: 'Then it sets everything up on its own and shows each step as it runs. The release (about 1 GB: the router, the functions, the builder image and the dashboard) is copied from GitHub straight into your account by a short-lived function there, so nothing that size goes through your connection.',
          },
          {
            type: 'p',
            text: 'When it finishes, open `https://dashboard.<your domain>` and sign in with GitHub.',
          },
          {
            type: 'h3',
            id: 'servers-and-scripts',
            text: 'On a server, or from a script',
          },
          {
            type: 'p',
            text: 'Over SSH the same questions come in the terminal, and AWS sign-in prints an address to open on your phone or laptop. `--terminal` keeps everything in the terminal anywhere. For a run with no one to answer:',
          },
          {
            type: 'code',
            language: 'bash',
            code: 'FORKRAIL_CLOUDFLARE_TOKEN=... forkrail install --yes \\\n  --domain example.com --region us-east-1 --email you@example.com\n\n# Only run the checks, change nothing\nforkrail install --check',
          },
        ],
      },
      {
        id: 'what-it-creates',
        title: 'What it creates',
        blocks: [
          {
            type: 'p',
            text: 'Everything is made with CloudFormation stacks named `forkrail-*` and tagged `project=forkrail`. Steps that don’t depend on each other run side by side.',
          },
          {
            type: 'table',
            headers: ['Part', 'What it is'],
            rows: [
              ['Bucket', '`forkrail-artifacts-<account>`: packages, static files, build logs and state.'],
              ['Encryption keys', 'AWS KMS keys for environment variables and the install’s own secrets.'],
              ['Roles', 'IAM roles for the router, the log server, the dashboard and your apps, each allowed only what it needs.'],
              ['Router', 'A t4g.small EC2 server with a fixed address. It takes every request, gets certificates from Let’s Encrypt, and runs apps on Lambda.'],
              ['Log server', 'ClickHouse on a t4g.medium with a 50 GB disk, for request logs, app output and Web Analytics.'],
              ['Services', 'Lambda functions for builds, deploys, notifications, image optimization and page screenshots, plus DynamoDB tables, queues and schedules.'],
              ['DNS record', '`*.<domain>`, pointed at the router.'],
              ['Dashboard', 'Deployed as a forkrail project at `dashboard.<domain>`.'],
              ['Spend protection', 'An AWS Budget on everything forkrail runs (see below).'],
              ['GitHub App', 'Your install’s own app, with its keys stored encrypted in your account.'],
            ],
          },
        ],
      },
      {
        id: 'cost',
        title: 'What it costs',
        blocks: [
          {
            type: 'p',
            text: 'forkrail itself is free. The servers it runs on are billed by AWS. A fresh install in one region costs about **$1.80 a day** before any traffic (us-east-1 prices):',
          },
          {
            type: 'table',
            headers: ['Item', 'About'],
            rows: [
              ['Router (t4g.small with a fixed address)', '$0.45 a day'],
              ['Log server (t4g.medium, 50 GB disk)', '$0.90 a day'],
              ['Public addresses, disks, keys, the audit trail', '$0.45 a day'],
              ['Your apps: Lambda, S3, data transfer', 'What they use. Idle apps cost nothing.'],
            ],
          },
          {
            type: 'p',
            text: 'The install also creates an AWS Budget of $150 a month on everything it runs (`FORKRAIL_INSTALL_BUDGET=300` changes it). At 100% it stops forkrail’s functions, so a runaway bill can’t happen, and AWS emails you at 80% and 100%. Inside forkrail, the team’s [spend limit](/docs/spend-budgets) starts at $20 a month. [Pricing and costs](/docs/pricing) has the full breakdown.',
          },
        ],
      },
      {
        id: 'troubleshooting',
        title: 'If something fails',
        blocks: [
          {
            type: 'p',
            text: 'Each AWS call is tried twice. If it still fails, the installer stops and prints what it was doing, what went wrong in plain words, how to fix it, and AWS’s own message. Run `forkrail install` again to continue from that step; the steps before it are kept.',
          },
          {
            type: 'table',
            headers: ['Message', 'What to do'],
            rows: [
              ['“You must have a multi-factor authentication (MFA) device configured”', 'You signed in as the root user without MFA. Add an MFA device, sign out of the AWS console, and run the installer again.'],
              ['“AWS is still verifying this new account”', 'New accounts can’t start servers for a while. Wait for AWS’s email, then run it again.'],
              ['Function memory limited to 512 MB', 'Some new accounts start with a lower Lambda memory limit. Nothing stops: every function is sized to fit and the dashboard shows the limit under Infrastructure. A free support case asking for 10,240 MB raises it sooner.'],
              ['vCPU limit', 'The two servers need 4 vCPUs. The check links to Service Quotas to ask for 8.'],
              ['Cloudflare token', 'The token can’t edit the zone, or the zone isn’t active yet. The check says which.'],
            ],
          },
          {
            type: 'p',
            text: 'The installer never asks AWS for more Lambda concurrency. A new account’s starting limit is enough to begin with, and AWS raises it as the account is used.',
          },
        ],
      },
      {
        id: 'changing-answers',
        title: 'Change your answers',
        blocks: [
          {
            type: 'p',
            text: 'Run the installer again. The page shows your previous answers and you can change any of them. A new email or Cloudflare token is used from then on. A finished install keeps its domain and region.',
          },
        ],
      },
      {
        id: 'upgrade',
        title: 'Upgrade',
        blocks: [
          {
            type: 'p',
            text: 'An install moves to a newer release in about 20 minutes while its apps keep serving. In the dashboard, **Settings → Updates** shows the release you run and the newest one out. It looks once a day; when there’s a new one it emails the alert address, and owners see an **Update** button in the top bar. An owner presses **Upgrade**, and **Go back** returns to the release before.',
          },
          {
            type: 'p',
            text: 'From a terminal, with the newest CLI:',
          },
          {
            type: 'code',
            language: 'bash',
            code: 'curl -fsSL https://forkrail.com/install | sh   # the newest CLI\nforkrail upgrade --check   # what would change, and what it costs a month\nforkrail upgrade           # upgrade to this CLI’s release\nforkrail upgrade --back    # go back to the release before',
          },
          {
            type: 'p',
            text: 'An install from 0.1.6 or before upgrades from a terminal the first time; that upgrade adds the upgrader the dashboard’s button uses. The router is swapped behind a health check and the dashboard goes last, so a step that fails leaves the release before serving, and running the upgrade again carries on where it stopped. The dashboard only takes releases signed with forkrail’s release key.',
          },
          {
            type: 'p',
            text: 'After an upgrade, update the CLI on every computer that deploys with AWS credentials: a CLI that’s too old for the install says so and stops. Then deploy each production app once more. A deployment keeps the runtime it was made with, so an older one doesn’t get what the release added to it.',
          },
        ],
      },
      {
        id: 'uninstall',
        title: 'Uninstall',
        blocks: [
          {
            type: 'code',
            language: 'bash',
            code: 'forkrail uninstall',
          },
          {
            type: 'p',
            text: 'It asks you to type the domain, then deletes everything the installer made: servers, disks, addresses, apps and their data, the dashboard, buckets, tables, secrets, logs, the budget and the DNS records, in every region it used. AWS deletes the encryption keys 7 days later. The GitHub App stays on GitHub, where only you can delete it; the command prints its page.',
          },
        ],
      },
    ],
  },
  {
    slug: 'how-forkrail-works',
    category: 'Get started',
    title: 'How forkrail works',
    seoTitle: 'How it works: routers, Lambda and regions',
    summary:
      'A router in your AWS account takes every request, answers what it can by itself, and runs your code on AWS Lambda workers that keep a connection open to it.',
    description:
      'The architecture behind forkrail: routers on EC2, Lambda workers over HTTP/2 tunnels, static files in S3, a shared response cache and ClickHouse logs.',
    sections: [
      {
        id: 'request-path',
        title: 'The path of a request',
        blocks: [
          {
            type: 'code',
            title: 'A request, from visitor to function',
            language: 'text',
            code: `visitor ──▶ *.example.com (DNS) ──▶ forkrail router (EC2, your account)
                                          │
        ┌──────────────┬──────────────────┼──────────────────┬───────────────┐
        ▼              ▼                  ▼                  ▼               ▼
    firewall      redirects and      static files      cached pages     your function
    and rules     routing rules      (S3, memory)      (ISR, s-maxage)  (AWS Lambda)`,
          },
          {
            type: 'steps',
            items: [
              { title: 'DNS sends the visitor to the router', text: '`*.<your domain>` points at the router’s fixed address. Custom domains point there too, with a CNAME or A record.' },
              { title: 'The router decides', text: 'It terminates TLS, finds the deployment by hostname, runs the firewall and deployment protection, then the project’s redirects and routing rules.' },
              { title: 'It answers what it can', text: 'Static files come from S3 (the busiest from memory) and cached pages from its own cache. Neither wakes a function.' },
              { title: 'Everything else runs your code', text: 'The request goes to a worker of the deployment’s Lambda function. The response streams back through the router to the visitor.' },
            ],
          },
        ],
      },
      {
        id: 'workers',
        title: 'Workers that dial back',
        blocks: [
          {
            type: 'p',
            text: 'A Lambda worker opens a connection back to the router when it starts and keeps it open while it runs. With [concurrent compute](/docs/concurrent-compute) on (the default), the router sends one worker up to 10 requests at once over that connection, so an API that spends most of its time waiting on a database pays for one environment instead of ten.',
          },
          {
            type: 'list',
            items: [
              '**Idle costs nothing.** Every deployment is a published Lambda version. Previews and old releases cost nothing until someone opens them.',
              '**Warm before it’s live.** Before production moves to a new deployment, forkrail starts a few of its environments so the first visitors don’t wait for a cold start.',
              '**Keep warm, if you want it.** A project can ask the routers to keep environments ready around the clock. See [Function settings](/docs/functions#keep-warm).',
            ],
          },
        ],
      },
      {
        id: 'parts',
        title: 'The parts in your account',
        blocks: [
          {
            type: 'table',
            headers: ['Part', 'Runs on', 'What it does'],
            rows: [
              ['Router', 'EC2 (Graviton)', 'TLS, routing, firewall, static files, response cache, rate limits, metering for spend limits.'],
              ['Workers', 'AWS Lambda (arm64)', 'Your functions. One Lambda function per project, one version per deployment.'],
              ['Builder', 'AWS Lambda (container image)', 'Builds every deploy from source, on the same Linux your functions run on.'],
              ['Control', 'AWS Lambda', 'Publishes deployments, promotes, rolls back, and holds the rights to decrypt env vars.'],
              ['Storage', 'S3 and DynamoDB', 'Packages, static files, the routing table, project settings and deployment records.'],
              ['Logs', 'ClickHouse on EC2', 'Every request, app log line, outgoing call and Web Analytics event.'],
              ['Dashboard', 'A forkrail project', 'The web app your team signs in to, deployed like any other project.'],
            ],
          },
        ],
      },
      {
        id: 'regions',
        title: 'Regions and failover',
        blocks: [
          {
            type: 'p',
            text: 'An install has one router, in the region you pick when you install. Each project then picks the regions its functions run in, from 20 AWS regions, with no router needed there: the router invokes the function in that region, so a function can sit next to its database wherever that is. See [Function regions](/docs/function-regions).',
          },
          {
            type: 'p',
            text: 'The router can also run in several regions at once, behind two anycast addresses (AWS Global Accelerator) that send each visitor to the nearest healthy router and move them to another region in under a minute if one stops answering. Setting up a second router region is a manual step today; the installer sets up one. Router updates start the new router beside the old one, so restarts have no gap.',
          },
        ],
      },
      {
        id: 'security-model',
        title: 'Who can read what',
        blocks: [
          {
            type: 'list',
            items: [
              'Environment variable values are encrypted with a KMS key that only the control function and your administrators can use. The routers, the dashboard and your apps can’t read other projects’ values.',
              'The builder can’t reach the install’s state, secrets or other projects. It reads its source and writes its output through URLs signed for that one build.',
              'Project settings and team data live in DynamoDB tables whose resource policies refuse everyone but the services that need them, with point-in-time recovery for 35 days.',
              'Every change is recorded with who made it.',
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'pricing',
    category: 'Get started',
    title: 'Pricing and costs',
    seoTitle: 'Pricing: free software, AWS at cost',
    summary:
      'forkrail is free and open source. You pay AWS for the servers and the traffic, at AWS’s own prices, on your own AWS bill.',
    description:
      'What forkrail costs: free open-source software, about $1.80 a day for the install on AWS, plus Lambda, transfer and storage at AWS prices, with examples.',
    sections: [
      {
        id: 'free',
        title: 'forkrail is free',
        blocks: [
          {
            type: 'p',
            text: 'There is no forkrail plan, seat price, bandwidth tier or invoice. forkrail is Apache-2.0 software you install in your own AWS account. AWS bills you for what runs there, and AWS credits, Savings Plans and private pricing apply as they do for anything else in the account.',
          },
        ],
      },
      {
        id: 'fixed',
        title: 'Fixed costs',
        blocks: [
          {
            type: 'p',
            text: 'These run whether or not anyone visits your apps. A fresh install in one region costs about **$1.80 a day, around $55 a month** (us-east-1 prices):',
          },
          {
            type: 'table',
            headers: ['Item', 'Per day', 'Per month'],
            rows: [
              ['Router: t4g.small with a fixed address', '~$0.45', '~$14'],
              ['Log server: t4g.medium, 50 GB disk', '~$0.90', '~$27'],
              ['Addresses, disks, KMS keys, audit trail', '~$0.45', '~$14'],
            ],
          },
          {
            type: 'list',
            items: [
              '**A second router region** (a manual setup today) adds a router like the first, and AWS Global Accelerator to put both behind one anycast address ($0.025 an hour, about $18 a month, plus a per-GB premium).',
              '**A function region without a router** adds only an encryption key there, about $1 a month.',
            ],
          },
        ],
      },
      {
        id: 'usage',
        title: 'Usage costs',
        blocks: [
          {
            type: 'p',
            text: 'Everything else is billed by use at AWS list prices. These are the rates forkrail’s own meters use for [spend limits](/docs/spend-budgets):',
          },
          {
            type: 'table',
            headers: ['What', 'AWS price', 'Notes'],
            rows: [
              ['Function time (Lambda, arm64)', '$0.0000133334 per GB-second', 'Billed for the memory you set, from start to finish of each invocation. With concurrent compute, requests that overlap share one invocation.'],
              ['Function invocations', '$0.20 per million', 'One per worker start, not per request, when requests share a worker.'],
              ['Data to visitors', '$0.09 per GB', 'EC2 data transfer out, first 10 TB a month. Global Accelerator adds $0.015/GB in North America and Europe when you run more than one router region.'],
              ['Router to workers', '$0.01 per GB each way', 'From $0.02 per GB between regions.'],
              ['Static files', 'S3 storage and requests', 'About $0.023 per GB-month, $0.0004 per 1,000 reads. Files in a router’s memory cost nothing to serve.'],
              ['Builds', 'Lambda time', 'The builder’s memory (4 GB, or 8 GB for large builds) for as long as each build runs.'],
              ['Image Optimization', 'Lambda time and S3', 'About $0.011 per 1,000 WebP resizes. Each image is resized once and kept.'],
            ],
          },
          {
            type: 'callout',
            tone: 'note',
            title: 'Free tiers',
            body: 'AWS’s free allowances (for example a million Lambda requests and 100 GB of data transfer out a month) come off your bill as usual. forkrail’s spend meters leave them out on purpose, so a budget errs high, never low.',
          },
        ],
      },
      {
        id: 'examples',
        title: 'Worked examples',
        blocks: [
          {
            type: 'p',
            text: 'Rough monthly AWS costs on top of the install’s fixed cost, at list prices with no free tier:',
          },
          {
            type: 'table',
            headers: ['App', 'Traffic', 'About'],
            rows: [
              ['Static site', '500,000 page views, 40 GB out', '~$3.60 to $4.60: transfer $3.60, plus S3 reads for files not already in the router’s memory. No function runs.'],
              ['JSON API at 640 MB', '5 million requests at 150 ms, 10 GB out', 'Up to ~$8.40: Lambda time $6.25, invocations $1.00, transfer ~$1.10. Less when requests overlap on one worker.'],
              ['SSR site at 1,024 MB', '2 million renders at 80 ms, 60 GB out', 'Up to ~$8.50: Lambda time $2.13, invocations $0.40, transfer ~$6.00.'],
            ],
          },
          {
            type: 'p',
            text: 'Lambda time is memory × duration: 5 million requests × 0.15 s × 0.625 GB = 468,750 GB-seconds, about $6.25, plus $1 for invocations if every request had its own. Run `forkrail usage` to see what each project actually used and cost, next to an estimate of the same traffic on Vercel.',
          },
        ],
      },
      {
        id: 'keeping-costs-down',
        title: 'Keeping costs down',
        blocks: [
          {
            type: 'list',
            items: [
              '**Right-size memory.** An API that mostly waits on other servers runs as fast at 256 MB as at 640 MB. Memory buys CPU (a full core at 1,769 MB), so CPU-heavy work like SSR benefits from more. See [Function settings](/docs/functions).',
              '**Leave concurrent compute on** for I/O-bound APIs, so overlapping requests share one worker.',
              '**Cache.** Pages and API responses with `s-maxage` are served by the router without running your function. See [Caching and ISR](/docs/caching).',
              '**Let the router compress.** It sends pages, JSON and other text in Brotli or gzip to clients that ask, so large answers shrink to about a tenth. Leave out compression middleware unless you need it; a route that sets `content-encoding: identity` turns it off.',
              '**Set a spend limit.** A budget pauses a project within about a second of being reached. See [Spend limits](/docs/spend-budgets).',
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
    seoTitle: 'Migrate from Vercel to your own AWS account',
    summary: 'Most projects move without a code change. Copy the environment variables, compare a preview side by side, then switch the domain with no downtime.',
    description:
      'Move a project from Vercel to forkrail step by step: env vars, side-by-side preview checks, a zero-downtime domain move, and fixes for Vercel-only services.',
    sections: [
      {
        id: 'what-carries-over',
        title: 'What carries over unchanged',
        blocks: [
          {
            type: 'list',
            items: [
              '`vercel.json`, `vercel.toml` or `vercel.ts`: redirects, rewrites, headers, `cleanUrls`, `trailingSlash`, `crons`, `functions`, `images`, `regions`, `fluid`, `git.deploymentEnabled` and `ignoreCommand`. See the [vercel.json reference](/docs/vercel-json).',
              'Framework adapters: `@sveltejs/adapter-vercel`, `@astrojs/vercel`, Nitro’s `vercel` preset, `@vercel/react-router` and `@vercel/remix`.',
              'System variables your code reads: `VERCEL=1`, `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, `VERCEL_REGION`, `VERCEL_DEPLOYMENT_ID` and the `VERCEL_GIT_*` variables.',
              'Request headers: `x-vercel-forwarded-for`, `x-vercel-id` and the `x-vercel-ip-*` location headers.',
              'Packages: `@vercel/functions` (`waitUntil`, `geolocation`, `ipAddress`), `@vercel/analytics` (reports to forkrail’s [Web Analytics](/docs/web-analytics)), `@vercel/firewall` rate limit checks, `@vercel/og`, `@vercel/otel`, `@vercel/blob` and `@vercel/edge-config` (see [Storage](/docs/storage)), and services you reach with your own key (Neon, Upstash).',
            ],
          },
        ],
      },
      {
        id: 'steps',
        title: 'Move a project',
        blocks: [
          {
            type: 'steps',
            items: [
              {
                title: 'Create the project',
                text: 'Import the repository in the dashboard (**New project → Import**) or deploy it once from your terminal. Use the same root directory as on Vercel for a monorepo.',
                code: 'cd ~/code/storefront\nforkrail',
              },
              {
                title: 'Copy the environment variables',
                text: 'Paste your `.env` into the dashboard’s Environment variables page, or add them with `forkrail env add`. Leave out `VERCEL_OIDC_TOKEN`: it’s a 12-hour Vercel token.',
                code: "printf '%s' \"$DATABASE_URL\" | forkrail env add storefront DATABASE_URL --target production",
              },
              {
                title: 'Check a preview side by side',
                text: 'Deploy a preview and request the same pages on both: status codes, headers (`x-vercel-cache`), streamed pages, images, forms, and an API call or two. The build log warns about any Vercel-only service your code uses (below).',
              },
              {
                title: 'Deploy production',
                text: 'Production is live at `https://<project>.<your domain>` while Vercel keeps serving your real domain.',
                code: 'forkrail --prod',
              },
              {
                title: 'Move the domain without a gap',
                text: 'Add the domain in forkrail and let it get a certificate before DNS moves (the `_acme-challenge` record, or automatically on Cloudflare). Lower the record’s TTL, then point it at forkrail. Keep the Vercel deployment until traffic has moved. See [Domains](/docs/domains#move-without-downtime).',
                code: 'forkrail domains add shop.example.com storefront\nforkrail domains ls storefront   # wait for "issued"',
              },
            ],
          },
        ],
      },
      {
        id: 'vercel-only-services',
        title: 'Services that need a key of their own',
        blocks: [
          {
            type: 'p',
            text: 'Some Vercel services sign in with an OIDC token that only Vercel can issue to its own functions. On forkrail they build and deploy, then fail at their first call. The build looks for them and prints a warning with the fix:',
          },
          {
            type: 'table',
            headers: ['Package', 'Fix'],
            rows: [
              ['`ai` 5+ / `@ai-sdk/gateway` (AI Gateway)', 'Set `AI_GATEWAY_API_KEY`, or call a provider directly, such as `@ai-sdk/amazon-bedrock` with a project IAM role.'],
              ['`@vercel/flags-core`, `@flags-sdk/vercel`', 'Set the `FLAGS` SDK key.'],
              ['`@vercel/sandbox`', 'Pass a `VERCEL_TOKEN`, team id and project id to `Sandbox.create`.'],
              ['`@vercel/kms`, `@vercel/oidc-aws-credentials-provider`', 'Give the project an IAM role: `forkrail project NAME --role ROLE`. The AWS SDK picks it up with no keys.'],
              ['`@vercel/passport`', 'Sign-in in the app, or [deployment protection](/docs/deployment-protection) for a team-only site.'],
              ['`upgradeWebSocket()`', 'Nothing to do: it works as it is. See [WebSockets](/docs/websockets).'],
            ],
          },
          {
            type: 'p',
            text: 'Vercel Queues (`@vercel/queue`) and the Workflow SDK (`workflow`) need nothing: they run as they are. See [Queues and workflows](/docs/queues).',
          },
        ],
      },
      {
        id: 'checklist',
        title: 'Also worth checking',
        blocks: [
          {
            type: 'list',
            items: [
              '`*.vercel.app` URLs in code or settings: OAuth redirect URIs, CORS lists, `NEXTAUTH_URL`.',
              'Integration variables Vercel added for you (`KV_REST_API_*`, `POSTGRES_URL*`, `EDGE_CONFIG`, `UPSTASH_*`, `DATABASE_URL`): bring them along.',
              'Compression works as on Vercel: the router compresses text answers (Brotli or gzip) for clients that ask, and leaves alone any your app already compressed or marked `content-encoding: identity`.',
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'vercel-differences',
    category: 'Get started',
    title: 'Differences from Vercel',
    seoTitle: 'forkrail vs Vercel: what differs',
    summary: 'forkrail follows Vercel’s behavior wherever it can, down to headers and error codes. This page lists where it differs on purpose, and what isn’t built yet.',
    description:
      'How forkrail differs from Vercel: where it runs, billing, functions, builds, caching and regions, and the features that aren’t built yet, such as edge regions.',
    sections: [
      {
        id: 'same',
        title: 'What works the same',
        blocks: [
          {
            type: 'list',
            items: [
              'Git previews, branch URLs, production branch deploys, pull request comments, deploy hooks, `ignoreCommand` and `git.deploymentEnabled`.',
              'Promote, Instant Rollback, Redeploy, staged production deployments and deployment retention.',
              '`vercel.json` routing (redirects, rewrites, headers, `cleanUrls`, `trailingSlash`, `routes`), bulk redirects, project routing rules, crons, Image Optimization, ISR, skew protection and Routing Middleware.',
              'Environment variables per environment and per branch, with Vercel’s system variable names and the 64 KB limit.',
              'The firewall: custom rules, IP blocks, rate limits, Attack Mode, and a Vercel firewall export imports as it is.',
              'Response headers (`x-vercel-cache`, `x-vercel-id`), error codes (`FUNCTION_INVOCATION_TIMEOUT`, `FUNCTION_PAYLOAD_TOO_LARGE`) and request limits.',
            ],
          },
        ],
      },
      {
        id: 'different',
        title: 'What works differently',
        blocks: [
          {
            type: 'table',
            headers: ['Area', 'Vercel', 'forkrail'],
            rows: [
              ['Where it runs', 'Vercel’s cloud', 'Your AWS account'],
              ['Billing', 'Vercel plans, seats and usage', 'Free software; AWS bills you at its prices'],
              ['Team sign-in', 'Vercel accounts, SSO on Enterprise', 'GitHub, through your install’s own GitHub App; unlimited members'],
              ['Concurrency', 'Fluid compute', '[Concurrent compute](/docs/concurrent-compute): up to 10 requests share one worker by default (2 to 50, set per project). More workers start as traffic grows, with no cap of forkrail’s own.'],
              ['A deployment’s functions', 'Each function runs on its own', 'All of a deployment’s functions share one Lambda function at the largest memory any of them asks for'],
              ['Edge functions and middleware', 'Edge runtime', 'Run on Node.js in the deployment’s own function (Vercel now recommends Node for both)'],
              ['Build time limit', '45 minutes', '15 minutes in the builder (Lambda’s limit); longer builds can run on your machine with `--local`'],
              ['Compression', 'The CDN compresses text', 'The router compresses text (Brotli, else gzip); answers your app compressed go as they are'],
              ['POST caching', 'Some POST answers can be cached', 'POST responses are never cached'],
              ['Function regions', '`regions` in vercel.json', 'The same setting, plus routers you can add in any AWS region'],
              ['Edge network', 'Points of presence worldwide', 'A router in your install’s region; functions in any of 20 AWS regions'],
              ['Spend control', 'Spend Management', '[Spend limits](/docs/spend-budgets) that pause a project within about a second, plus an AWS Budget backstop'],
              ['Logs', 'Kept per plan', 'Kept in your own ClickHouse for as long as you keep them'],
            ],
          },
        ],
      },
      {
        id: 'not-yet',
        title: 'Not built yet',
        blocks: [
          {
            type: 'list',
            items: [
              '**Edge regions.** The router runs in your install’s region, not at points of presence around the world. More router regions are coming to the installer.',
              '**Sign-in other than GitHub** for the dashboard.',
              '**Cache tag invalidation** of optimized images by source image.',
              '**Functions over 250 MB** unzipped (Lambda’s limit; container images aren’t supported yet).',
              '**Vercel services that use OIDC** (AI Gateway without a key, Sandbox without a token). See [Moving from Vercel](/docs/moving-from-vercel#vercel-only-services).',
            ],
          },
          {
            type: 'p',
            text: 'For the full picture of features and plans, see [forkrail vs Vercel](/compare/vercel). For hard numbers, see [Limits](/docs/limits).',
          },
        ],
      },
    ],
  },
]
