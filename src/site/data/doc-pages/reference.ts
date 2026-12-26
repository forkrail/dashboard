import type { DocPage } from './types'

export const REFERENCE_PAGES: DocPage[] = [
  {
    slug: 'cli',
    category: 'Reference',
    title: 'CLI reference',
    seoTitle: 'forkrail CLI reference: every command',
    summary:
      'Every `forkrail` command, grouped by what it’s for. Run `forkrail help COMMAND` for a command’s full options.',
    description:
      'Reference for every forkrail CLI command: deploy, promote, rollback, env, domains, logs, firewall, protection, spend, cache and install, with their flags.',
    sections: [
      {
        id: 'install-the-cli',
        title: 'Install the CLI',
        blocks: [
          {
            type: 'code',
            tabs: [
              { label: 'macOS and Linux', language: 'bash', code: 'curl -fsSL https://forkrail.com/install | sh', install: 'unix' },
              { label: 'Windows', language: 'bash', code: 'irm https://forkrail.com/install.ps1 | iex', install: 'windows' },
            ],
          },
          {
            type: 'p',
            text: 'Check it with `forkrail --version`. The CLI is one file with no dependencies, for macOS, Linux and Windows on x64 and Arm.',
          },
        ],
      },
      {
        id: 'global-options',
        title: 'Options every command takes',
        blocks: [
          {
            type: 'table',
            headers: ['Option', 'Does'],
            rows: [
              ['`--profile NAME`', 'The AWS profile to use. Defaults to `AWS_PROFILE`, then the one `forkrail link` saved, then the AWS SDK’s default.'],
              ['`--region REGION`', 'The install’s home region. Defaults to `FORKRAIL_HOME_REGION`, then the saved one, then `us-east-1`.'],
              ['`--aws`', 'Use this machine’s AWS credentials even though the terminal is signed in. `FORKRAIL_AWS=1` does the same.'],
              ['`--json`', 'Answer in JSON on stdout, for scripts and [coding agents](/docs/agents#json). Errors too, with exit code 1.'],
              ['`-h`, `--help`', 'Show a command’s options.'],
              ['`-V`, `--version`', 'Show the CLI’s version.'],
            ],
          },
          {
            type: 'p',
            text: 'A terminal works in one of two ways: **signed in** (`forkrail login`), acting as a team member with their role, or with the install’s **AWS credentials**, as its administrator. Signed-in commands go through the dashboard and need no AWS access.',
          },
        ],
      },
      {
        id: 'deploy',
        title: 'Deploy and manage deployments',
        blocks: [
          {
            type: 'table',
            headers: ['Command', 'Does'],
            rows: [
              ['`forkrail [DIR]`, `forkrail deploy [DIR]`', 'Deploy a preview of the folder (the current one by default). `--prod` for production. With no command, forkrail deploys, as `vercel` does.'],
              ['`forkrail ls [PROJECT]`', 'List projects, or a project’s deployments.'],
              ['`forkrail inspect ID`', 'Show a deployment’s record. `--logs` for its build log; with `--json`, `--wait SECONDS` waits for its build to end.'],
              ['`forkrail promote ID`', 'Make a deployment production. `--allow-preview-env` promotes a preview whose env vars differ from production’s.'],
              ['`forkrail rollback [PROJECT]`', 'Point production back at the previous production deployment, or `--to ID`.'],
              ['`forkrail redeploy ID`', 'Make a deployment again with today’s env vars and settings. `--prod`, `--skip-domain`, `--no-cache`.'],
              ['`forkrail cancel ID`', 'Stop a build.'],
              ['`forkrail rm ID`', 'Remove a deployment that isn’t production. `rm --project NAME` deletes a whole project.'],
              ['`forkrail retention`', 'How long deployments are kept: `show`, `set`, `sweep`.'],
              ['`forkrail restore ID`', 'Bring a deleted deployment back, within 30 days.'],
              ['`forkrail build DIR --out OUT`, `forkrail publish OUT`', 'Build without publishing, then publish that build.'],
              ['`forkrail curl URL -- ARGS`', 'curl a protected deployment as a team member.'],
            ],
          },
          { type: 'h3', id: 'deploy-options', text: 'deploy options' },
          {
            type: 'table',
            headers: ['Option', 'Does'],
            rows: [
              ['`--prod`', 'Deploy to production.'],
              ['`--project NAME`', 'The project. Defaults to the folder’s name.'],
              ['`--memory MB`', 'Memory for this deployment only (128 to 10,240).'],
              ['`--concurrent true|false`', 'Concurrent compute for this deployment only.'],
              ['`--skip-domain`', 'With `--prod`: build production but leave your domains on the current deployment (a staged release).'],
              ['`--no-cache`', 'Build without the build cache.'],
              ['`--no-wait`', 'Answer once the build has started, with the deployment’s ID, instead of following it.'],
              ['`--local`', 'Build on this machine instead of the install’s builder (needs AWS credentials).'],
              ['`--prebuilt`', 'Deploy a framework’s existing build output.'],
            ],
          },
        ],
      },
      {
        id: 'projects',
        title: 'Projects and functions',
        blocks: [
          {
            type: 'table',
            headers: ['Command', 'Does'],
            rows: [
              ['`forkrail project NAME`', 'Show a project’s settings, or change them with the options below.'],
              ['`forkrail limits NAME`', 'Show or set `--max-workers N` (1 to 1,000, or `default`). Applies within seconds.'],
              ['`forkrail regions`', 'Router regions and where functions run: `ls`, `add`, `rm`, `setup`, `copy`.'],
              ['`forkrail link`', 'Check the account has an install, and save the profile and region for later commands.'],
            ],
          },
          { type: 'h3', id: 'project-options', text: 'project options' },
          {
            type: 'table',
            headers: ['Option', 'Does'],
            rows: [
              ['`--memory MB`, `--max-duration S`', 'Function memory and timeout. `default` clears one.'],
              ['`--concurrent true|false`', 'Concurrent compute (alias `--fluid`).'],
              ['`--max-inflight N`', 'Max requests per instance: how many requests share one worker, 2 to 50. Not a limit on the project: workers still scale out.'],
              ['`--keep-warm N|auto`', 'Environments kept warm per region (0 to 20).'],
              ['`--regions LIST`', 'Function regions, comma-separated.'],
              ['`--role ROLE`', 'The IAM role functions run as, by name or ARN; `default` for the shared one.'],
              ['`--framework NAME`', 'The framework preset.'],
              ['`--build-command`, `--install-command`, `--output-directory`', 'How it’s built and which folder is served, in place of the preset’s own. `default` clears one; an empty command runs nothing.'],
              ['`--auto-assign-domains on|off`', 'Whether production deploys move your domains (off for staged releases).'],
              ['`--skew-protection on|off`', 'Skew protection, with `--skew-max-age`, `--skew-threshold`, `--skew-allowed-domains`.'],
              ['`--analytics on|off`', 'Web Analytics.'],
              ['`--rename NEW`', 'Rename the project.'],
            ],
          },
        ],
      },
      {
        id: 'config',
        title: 'Env vars, domains, storage, schedules and hooks',
        blocks: [
          {
            type: 'table',
            headers: ['Command', 'Does'],
            rows: [
              ['`forkrail env ls PROJECT`, `env add|rm PROJECT KEY`', 'List, add or remove env vars. `-e production|preview|development`, `--git-branch BRANCH`. Values come from stdin or a prompt, never the command line.'],
              ['`forkrail env pull [FILE]`', 'Write Development’s variables to `.env.local` (or FILE).'],
              ['`forkrail env run -- CMD`', 'Run a command with Development’s variables, writing no file: `forkrail env run -- next dev`.'],
              ['`forkrail domains add DOMAIN PROJECT`', 'Add a custom domain. `--redirect OTHER --status 308`, or `--branch BRANCH` to follow a branch.'],
              ['`forkrail domains ls|inspect|check|update|rm`', 'List, inspect, check DNS, change or remove domains.'],
              ['`forkrail schedules ls|run|enable|disable|sync`', 'A project’s cron schedules (alias `crons`).'],
              ['`forkrail deploy-hooks ls|create|rm`', 'Secret URLs that build a branch. `create --branch BRANCH`.'],
              ['`forkrail git setup|status|repos|connect|disconnect|deploy`', 'The install’s GitHub App, and connecting a project to a repository.'],
              ['`forkrail db link neon|supabase|prisma|upstash|turso`', 'Link your own account at a database provider, with a key made there (read from stdin). `unlink` forgets it.'],
              ['`forkrail db create postgres|redis|sqlite NAME --partner P`', 'Make a database in that account, nearest `--near REGION` (the install’s region by default). `--url` adds one you run elsewhere.'],
              ['`forkrail db ls|show|url|connect|disconnect|rename|rm`', 'Databases, and their env vars on a project: `connect DB PROJECT`, with the names Vercel’s integrations write.'],
              ['`forkrail files create NAME [--private]`', 'Make a Files store, for `@vercel/blob` as it is. `connect STORE PROJECT` sets `BLOB_READ_WRITE_TOKEN` there.'],
              ['`forkrail files stores|ls|put|rm|token|rename|delete`', 'Stores, and their files: `ls STORE [PREFIX] -r`, `put STORE FILE --pathname P`, `rm STORE PATHNAME…`.'],
              ['`forkrail edge-config create NAME [--file F]`', 'Make an Edge Config store, for `@vercel/edge-config` as it is. `connect STORE PROJECT` sets `EDGE_CONFIG` there.'],
              ['`forkrail edge-config ls|pull|push|set|unset|token|versions|restore|delete`', 'Stores and their items: `set STORE KEY VALUE` changes one with no redeploy.'],
            ],
          },
        ],
      },
      {
        id: 'routing-and-cache',
        title: 'Routing and cache',
        blocks: [
          {
            type: 'table',
            headers: ['Command', 'Does'],
            rows: [
              ['`forkrail redirects ls|add|rm|import|export|test`', 'Bulk redirects. `add SRC DEST --permanent`, `import FILE --replace`.'],
              ['`forkrail redirects publish|discard|versions|restore`', 'Publish staged redirects, or go back to a version.'],
              ['`forkrail routes ls|add|update|rm|move|enable|disable|test`', 'Routing rules. `add NAME --src --src-syntax --action --dest --status --has --missing`.'],
              ['`forkrail routes publish|discard|versions|restore|import|export`', 'Publish staged rules, or go back to a version.'],
              ['`forkrail cache invalidate|dangerously-delete -p PROJECT --tag TAGS`', 'Purge by tag. `--target production|preview`, `--revalidation-deadline-seconds`.'],
              ['`forkrail cache purge -p PROJECT`', 'Invalidate everything the project cached.'],
              ['`forkrail cache ls PROJECT`', 'The latest purges.'],
            ],
          },
        ],
      },
      {
        id: 'security',
        title: 'Security, team and spend',
        blocks: [
          {
            type: 'table',
            headers: ['Command', 'Does'],
            rows: [
              ['`forkrail firewall show|test|diff|publish|discard|versions|rollback PROJECT`', 'Look at, test and publish a project’s firewall. `--install` for the install’s own.'],
              ['`forkrail firewall rule add|rm|on|off|move`', 'Custom rules: `--if`, `--and`, `--or`, `--then`, `--for`, rate limit options.'],
              ['`forkrail firewall ip add|rm`', 'IP blocks.'],
              ['`forkrail firewall attack-mode PROJECT --for 1h|6h|24h`', 'Challenge every visitor. `--off` to stop.'],
              ['`forkrail firewall group ls|add|rename|rm|put`', 'Groups of custom rules.'],
              ['`forkrail firewall defaults ls|on|off PROJECT [RULE]`', 'The [default rules](/docs/firewall#default-rules): all of them, or one.'],
              ['`forkrail firewall system-bypass add|rm`, `mitigations`, `limits`, `pause`, `resume`', 'DDoS mitigations and their exceptions. `limits --project` for one project’s own.'],
              ['`forkrail firewall enable|disable`, `import FILE`', 'Turn custom rules on or off, or import a Vercel firewall configuration.'],
              ['`forkrail protection show|set PROJECT`', 'Deployment protection: `--scope`, `--members`, `--trusted-ips`, `--exceptions`, `--options-paths`, `--sign-out`.'],
              ['`forkrail protection bypass add|rm PROJECT`', 'Bypass secrets for automation. `--env` also sets `FORKRAIL_AUTOMATION_BYPASS_SECRET`.'],
              ['`forkrail protection default SCOPE`', 'The default scope for every project (owners).'],
              ['`forkrail spend show|budget|no-budget|exempt|pause|resume`', 'Budgets and paused projects.'],
              ['`forkrail owners ls|add|rm`', 'The install’s owners (needs AWS credentials).'],
              ['`forkrail login [URL]`, `logout`, `whoami`', 'Sign a terminal in or out, and see who it is. The URL is your install’s dashboard, or `cloud` for Forkrail Cloud. Without one, login goes to the dashboard last signed in to, or asks.'],
            ],
          },
        ],
      },
      {
        id: 'monitor',
        title: 'Monitor',
        blocks: [
          {
            type: 'table',
            headers: ['Command', 'Does'],
            rows: [
              ['`forkrail logs PROJECT`', 'Requests, newest last. `--since`, `--status`, `--path`, `--host`, `-f`, `--request ID`, `--app`.'],
              ['`forkrail stats PROJECT`', 'Status, latency, workers, cold starts and busiest paths. `--since 24h` by default.'],
              ['`forkrail usage [PROJECT]`', 'Requests, function time, transfer and cost on AWS. `--since 30d`, `--daily`.'],
              ['`forkrail routers`', 'Each router’s CPU, memory, disk, network and requests.'],
              ['`forkrail drains ls|add|test|pause|resume|rm PROJECT`', '[Drains](/docs/drains): send logs or Web Analytics events to your own endpoint. `add` takes `--type logs|analytics`, `--source`, `--env`, `--sample`, `--header` or `--headers-stdin`, and prints the signing secret once.'],
            ],
          },
        ],
      },
      {
        id: 'agents',
        title: 'Coding agents',
        blocks: [
          {
            type: 'table',
            headers: ['Command', 'Does'],
            rows: [
              ['`forkrail mcp`', 'Serve [coding agents](/docs/agents) over MCP on stdin and stdout, as whoever is signed in. Agents start it: `claude mcp add forkrail -- forkrail mcp`.'],
              ['`forkrail agent init [DIR]`', 'Write the project’s name and how it deploys into `AGENTS.md`, and make `CLAUDE.md` import it. `--project NAME`.'],
            ],
          },
        ],
      },
      {
        id: 'install',
        title: 'Install and administer',
        blocks: [
          {
            type: 'table',
            headers: ['Command', 'Does'],
            rows: [
              ['`forkrail install`', 'Install forkrail in an AWS account. `--domain`, `--email`, `--check` (checks only), `--yes`, `--terminal`. Run it again to continue where it stopped.'],
              ['`forkrail upgrade`', 'Upgrade the install to this CLI’s release while apps keep serving. `--check` (says what would change), `--back` (the release before), `--yes`.'],
              ['`forkrail uninstall`', 'Delete everything `install` made. Asks you to type the domain unless `--yes`.'],
              ['`forkrail dashboard [URL]`', 'Show or set the dashboard’s address.'],
              ['`forkrail sweep`', 'List stored files no deployment uses; `--yes` deletes them.'],
              ['`forkrail state status|mode|migrate|check`', 'Where project records are kept.'],
            ],
          },
        ],
      },
      {
        id: 'environment',
        title: 'Environment variables the CLI reads',
        blocks: [
          {
            type: 'table',
            headers: ['Variable', 'Does'],
            rows: [
              ['`FORKRAIL_TOKEN`, `FORKRAIL_API`', 'Sign in without a login file, for CI: the token and the dashboard’s address.'],
              ['`FORKRAIL_AWS=1`', 'Use AWS credentials even when signed in.'],
              ['`FORKRAIL_HOME_REGION`', 'The install’s home region.'],
              ['`AWS_PROFILE`', 'The AWS profile, as in the AWS CLI.'],
              ['`FORKRAIL_DASHBOARD_URL`', 'The dashboard’s address, for one command.'],
              ['`FORKRAIL_CLOUDFLARE_TOKEN`', 'For `install --yes`: the Cloudflare API token for your domain’s DNS.'],
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'vercel-json',
    category: 'Reference',
    title: 'vercel.json reference',
    nav: 'vercel.json',
    seoTitle: 'vercel.json on forkrail: supported keys',
    summary:
      'forkrail reads the same `vercel.json` as Vercel. Here’s every key: what works, what’s ignored, and what stops a deploy so nothing behaves differently by surprise.',
    description:
      'Which vercel.json keys forkrail supports: functions, crons, redirects, rewrites, headers, images, git and build settings, plus the keys it ignores or refuses.',
    sections: [
      {
        id: 'files',
        title: 'Config files',
        blocks: [
          {
            type: 'p',
            text: 'Any one of `vercel.json`, `vercel.toml`, `vercel.ts`, `vercel.mts`, `vercel.js`, `vercel.mjs` or `vercel.cjs` works; two in one project stops the deploy, as on Vercel. A `vercel.ts` runs with Node when the project is read, and its `config` export (or default export) is used.',
          },
          {
            type: 'code',
            title: 'vercel.ts',
            language: 'ts',
            code: `import type { VercelConfig } from '@vercel/config/v1'

export const config: VercelConfig = {
  cleanUrls: true,
  crons: [{ path: '/api/cron/sync', schedule: '0 5 * * *' }],
}`,
          },
        ],
      },
      {
        id: 'supported',
        title: 'Supported keys',
        blocks: [
          {
            type: 'table',
            headers: ['Key', 'Notes', 'Docs'],
            rows: [
              ['`buildCommand`, `installCommand`, `outputDirectory`, `framework`', 'As on Vercel.', '[Deploy](/docs/deploy)'],
              ['`functions`', '`memory`, `maxDuration`, `includeFiles`, `excludeFiles`, `architecture: "arm64"`, and a `runtime` naming the language’s own.', '[Function settings](/docs/functions)'],
              ['`fluid`', 'Concurrent compute on or off.', '[Concurrent compute](/docs/concurrent-compute)'],
              ['`crons`, `schedules`', 'Up to 100 a project; `schedules` targets a `path`.', '[Cron jobs](/docs/cron-schedules)'],
              ['`redirects`, `rewrites`, `headers`, `cleanUrls`, `trailingSlash`, `routes`', 'Vercel’s patterns, order and limits.', '[Redirects and rewrites](/docs/routing)'],
              ['`bulkRedirectsPath`', 'CSV, JSON or JSONL, up to 1,000,000.', '[Bulk redirects](/docs/routing#bulk-redirects)'],
              ['`images`', 'Vercel’s shape.', '[Image Optimization](/docs/image-optimization)'],
              ['`proxy`', 'Routing Middleware’s entry point and matcher.', '[Middleware](/docs/middleware)'],
              ['`git.deploymentEnabled`, `ignoreCommand`', 'Which pushes deploy.', '[Deploy from GitHub](/docs/deploy-from-github)'],
              ['`github.autoJobCancelation`', 'A newer push cancels older builds still running (default true).', '[Deploy from GitHub](/docs/deploy-from-github)'],
              ['`github.autoAlias`', '`false`: production branch pushes build production deployments without moving production.', '[Deployments](/docs/deployments-and-rollbacks)'],
            ],
          },
        ],
      },
      {
        id: 'ignored',
        title: 'Ignored keys',
        blocks: [
          {
            type: 'p',
            text: 'These are accepted and have no effect, with a warning where it matters: `version`, `regions` (use [function regions](/docs/function-regions)), `name`, the other `github` keys, `devCommand`, and `builds[].config.maxLambdaSize`.',
          },
        ],
      },
      {
        id: 'refused',
        title: 'Refused keys',
        blocks: [
          {
            type: 'p',
            text: 'The deploy stops and names the key, rather than deploy something that behaves differently from Vercel:',
          },
          {
            type: 'list',
            items: [
              '`builds` with more than one entry, or functions in `api/` in more than one language.',
              '`skipMiddlewareRequestBody`, `functionFailoverRegions`, `bunVersion`, and `public` (which Vercel dropped too).',
              '`schedules` that target anything but a `path`.',
              'In `routes`: `env` (in a route or a transform), `locale`, `middlewarePath`, and `handle: rewrite` or `resource`.',
              'Function settings other than the ones listed above.',
              'Keys that don’t fit the project: `fluid` on a static site, `outputDirectory` on an API.',
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'limits',
    category: 'Reference',
    title: 'Limits',
    seoTitle: 'forkrail limits: functions, builds, requests',
    summary:
      'Every limit in one place, next to Vercel’s where they differ. Most come from AWS Lambda, which runs your functions.',
    description:
      'forkrail limits next to Vercel’s: function memory up to 10 GB, 900 s max duration, 4.5 MB request bodies, build time, env vars, redirects and firewall rules.',
    sections: [
      {
        id: 'functions',
        title: 'Functions and requests',
        blocks: [
          {
            type: 'table',
            headers: ['Limit', 'forkrail', 'Vercel Pro'],
            rows: [
              ['Function memory', '128 to 10,240 MB (default 640 MB)', 'Up to 4 GB'],
              ['Max duration', '1 to 900 seconds (default 300)', 'Up to 800 seconds'],
              ['Request body', '4.5 MB', '4.5 MB'],
              ['Function size, unzipped', '250 MB', '250 MB'],
              ['Env vars per environment', '64 KB', '64 KB'],
              ['Header field', '32 KB (494 above)', '32 KB'],
              ['Request headers in all', 'About 127.5 KB or 500 fields (431 above)', 'Similar'],
              ['Middleware start', 'Its max duration, or 25 seconds', '25 seconds'],
              ['Requests sharing one worker (concurrent compute)', '2 to 50 per worker (default 10), set per project; more workers start as needed', 'Set by Vercel'],
              ['Workers per deployment', 'No cap by default (optional cap of 1 to 1,000); your account’s Lambda quota applies', 'Set by plan'],
            ],
          },
          {
            type: 'callout',
            tone: 'note',
            title: 'Your AWS account’s own limits',
            body: 'Lambda limits apply per account and region: concurrency (1,000 by default) caps workers across all projects, and new accounts can start lower, including less memory per function. The installer adapts to what your account allows, and the dashboard’s function settings show the cap. Raise them in the AWS console under **Service Quotas → AWS Lambda**.',
          },
        ],
      },
      {
        id: 'builds',
        title: 'Builds and deployments',
        blocks: [
          {
            type: 'table',
            headers: ['Limit', 'forkrail', 'Vercel Pro'],
            rows: [
              ['Build time', '15 minutes', '45 minutes'],
              ['Build memory', '4 GB, then 8 GB for large builds', '8 GB'],
              ['Upload', '100,000 files, 1 GB', 'By plan'],
              ['Build cache kept', '30 days', 'By plan'],
              ['Deployments kept', '30 days by default for each kind, configurable; production and recent ones always', 'By plan'],
              ['Restore a deleted deployment', 'Within 30 days', 'Within 30 days'],
              ['Deploy hooks', '5 a project, 60 calls an hour', 'By plan'],
            ],
          },
        ],
      },
      {
        id: 'routing',
        title: 'Routing, caching and images',
        blocks: [
          {
            type: 'table',
            headers: ['Limit', 'forkrail'],
            rows: [
              ['Items in each `vercel.json` routing key', '2,048, as on Vercel'],
              ['Bulk redirects', '1,000,000 a project, as on Vercel'],
              ['Cron schedules', '100 a project'],
              ['Cached function answer', '10 MB'],
              ['ISR page', '20 MB'],
              ['Router disk cache', '2 GB per router'],
              ['Source image', '8,192 pixels a side; 4 MB from a function, 50 MB from another site'],
              ['Skew protection allowed domains', '12'],
            ],
          },
        ],
      },
      {
        id: 'security',
        title: 'Firewall and protection',
        blocks: [
          {
            type: 'table',
            headers: ['Limit', 'forkrail'],
            rows: [
              ['Firewall rules', '1,000, of which 100 rate limits'],
              ['Rate limit window', '10 to 3,600 seconds'],
              ['Attack mode', '1, 6 or 24 hours'],
              ['Connections per address', '256 (owners can change it)'],
              ['Requests per address', '5,000 in 10 seconds, then blocked 10 minutes (owners can change it)'],
              ['System bypasses', '100'],
              ['Webhooks', '20 per install'],
            ],
          },
          {
            type: 'p',
            text: 'There’s no limit on projects, team members, domains, bandwidth or requests: you pay AWS for what you use, and [spend limits](/docs/spend-budgets) keep that in check.',
          },
        ],
      },
    ],
  },
  {
    slug: 'errors',
    category: 'Reference',
    title: 'Error codes',
    seoTitle: 'forkrail error codes and what they mean',
    summary:
      'What each error forkrail answers with means, and how to fix it. Error responses carry the code in the `x-forkrail-error` header.',
    description:
      'forkrail error codes explained: DEPLOYMENT_NOT_FOUND, FUNCTION_INVOCATION_TIMEOUT, FUNCTION_PAYLOAD_TOO_LARGE, DEPLOYMENT_PAUSED, INFINITE_LOOP_DETECTED and more.',
    sections: [
      {
        id: 'codes',
        title: 'Codes',
        blocks: [
          {
            type: 'p',
            text: 'The names match Vercel’s where Vercel has the same error, so existing monitoring keeps working. Each error page also shows the request id, which you can look up with `forkrail logs PROJECT --request ID`.',
          },
          {
            type: 'table',
            headers: ['Status', 'Code', 'What happened, and what to do'],
            rows: [
              ['404', '`DEPLOYMENT_NOT_FOUND`', 'No deployment answers on this host. Check the domain is added to a project and its DNS points at your install.'],
              ['404', '`NOT_FOUND`', 'The deployment has nothing at this path. Add the file or route, or a `404.html`.'],
              ['401', '`DEPLOYMENT_PROTECTED`', 'Deployment protection is on and the client has no access. Sign in, or send a [bypass secret](/docs/deployment-protection#automation).'],
              ['403', '`FORBIDDEN`', 'A firewall rule denied the request (`x-forkrail-mitigated: deny`). Check the Firewall page’s Blocked tab.'],
              ['403', '`CHALLENGE_FAILED`', 'The firewall’s challenge wasn’t passed. Use a browser, or exempt the client with a bypass rule.'],
              ['429', '`RATE_LIMITED`', 'A firewall rate limit was reached. Wait for `retry-after`, or raise the limit.'],
              ['429', '`TOO_MANY_REQUESTS`', 'One address sent more than the system mitigations allow. Add a [system bypass](/docs/firewall#ddos) for trusted traffic.'],
              ['413', '`FUNCTION_PAYLOAD_TOO_LARGE`', 'The request body is over 4.5 MB. Upload large files straight to S3 with a signed URL.'],
              ['494', '`REQUEST_HEADER_TOO_LARGE`', 'One header field is over 32 KB. Send less in cookies or headers.'],
              ['431', '', 'Over 500 header fields, or about 127.5 KB of headers in all. Send fewer or smaller headers.'],
              ['500', '`FUNCTION_INVOCATION_FAILED`', 'Your function threw or crashed. Look at the request’s app output in Logs.'],
              ['504', '`FUNCTION_INVOCATION_TIMEOUT`', 'The function ran past its max duration. Raise [max duration](/docs/functions#max-duration), or move long work to a background job.'],
              ['500', '`MIDDLEWARE_INVOCATION_FAILED`', 'Middleware threw. Look at the request’s output in Logs.'],
              ['504', '`MIDDLEWARE_INVOCATION_TIMEOUT`', 'Middleware didn’t start answering within its time (25 seconds by default). Do less in middleware, or set its max duration.'],
              ['508', '`INFINITE_LOOP_DETECTED`', 'A request called the same project more than 5 levels deep, or over 1,000 times. Check rewrites and fetches that call your own site.'],
              ['503', '`DEPLOYMENT_PAUSED`', 'The project reached its [spend limit](/docs/spend-budgets). Raise the budget, then `forkrail spend resume`.'],
              ['504', '`ROUTER_EXTERNAL_TARGET_ERROR`', 'An external rewrite didn’t answer within 120 seconds. Check the other site.'],
              ['400', '`INVALID_IMAGE_OPTIMIZE_REQUEST`', 'An image request’s `url`, `w` or `q` isn’t allowed by `images`. Add the width to `sizes`, or the host to `remotePatterns`.'],
              ['416', '`RANGE_NOT_SATISFIABLE`', 'A `Range` lies outside the file. Request a range within the file.'],
              ['421', '`MISDIRECTED_REQUEST`', 'The request names two different hosts, or a port the router doesn’t answer on. Check the client’s URL and `Host` header.'],
              ['502', '`ROUTER_STATIC_UNAVAILABLE`', 'A static file couldn’t be read from S3. Retry; if it persists, check the install’s bucket in AWS.'],
            ],
          },
        ],
      },
    ],
  },
]
