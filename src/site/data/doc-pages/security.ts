import type { DocPage } from './types'
import { DEFAULT_RULES } from '../../../lib/default-rules.ts'

const code = (s: string) => '`' + s + '`'

/** The default rules (lib/default-rules.ts, the list the routers run): name, what each blocks, a few paths. */
const defaultRulesTable = (on: boolean) => ({
  type: 'table' as const,
  headers: ['Rule', 'What it blocks', 'For example'],
  rows: DEFAULT_RULES.filter((r) => r.on === on).map((r) => [`**${r.name}**`, r.about, r.examples.slice(0, 3).map(code).join(' ')]),
})

export const SECURITY_PAGES: DocPage[] = [
  {
    slug: 'firewall',
    category: 'Security and team',
    title: 'Firewall',
    seoTitle: 'Firewall: rules, rate limits, attack mode',
    summary:
      'Block, challenge, redirect or rate-limit requests before they reach your app, with custom rules, IP blocks, attack mode and always-on DDoS mitigations. Changes apply in about a second, without a redeploy.',
    description:
      'Configure the forkrail firewall: custom rules, rate limiting, IP blocking, bot challenges, attack mode and DDoS mitigations, with Vercel config import.',
    sections: [
      {
        id: 'overview',
        title: 'How it works',
        blocks: [
          {
            type: 'p',
            text: 'Every project has a firewall in front of all its deployments and domains, and the install has one in front of every project. It runs in the routers before anything else: before deployment protection, redirects, files and functions.',
          },
          {
            type: 'list',
            ordered: true,
            items: [
              '**System mitigations**, always on, refuse floods from a single address.',
              'The **install’s firewall**, which owners manage, runs for every project.',
              '**Attack mode**, when it’s on, challenges every visitor.',
              'The project’s **IP blocks**, then its **custom rules**, in order.',
              'The project’s **default rules**, which refuse the paths bots probe for secrets.',
            ],
          },
          {
            type: 'p',
            text: 'Every change is a draft until you publish it. Publishing reaches every router within about a second, every version is kept, and any version can be made live again. The project’s **Firewall** page has tabs for Overview, Traffic, Blocked, DDoS and Rule Settings.',
          },
        ],
      },
      {
        id: 'custom-rules',
        title: 'Custom rules',
        blocks: [
          {
            type: 'p',
            text: 'A rule matches requests by conditions, then takes an action. From the CLI, a condition is `[not] TYPE[:KEY] OP VALUE`; join them with `--and` (all must match) or `--or` (either group).',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail firewall rule add my-api --name "Block .env probes" --if 'path suf .env' --then deny --for 1h
forkrail firewall rule add my-api --name "Admin from outside the US" \\
  --if 'path pre /admin' --and 'not country eq US' --then deny
forkrail firewall rule add my-api --name "Old page" --if 'path eq /old' --then redirect --location /new --permanent
forkrail firewall rule add my-api --name "Scrapers" --if 'ua sub python-requests' --or 'asn inc 14061,16276' --then log
forkrail firewall rule add my-app --name "Login page" --if 'path eq /login' --then challenge
forkrail firewall diff my-api       # what publishing would change
forkrail firewall publish my-api    # or: discard, versions, rollback VERSION`,
          },
          { type: 'h3', id: 'conditions', text: 'What a rule can match' },
          {
            type: 'table',
            headers: ['Type', 'Matches'],
            rows: [
              ['`path`, `raw_path`, `target_path`', 'The decoded path, the path as sent, or the file a request is served from.'],
              ['`method`, `host`, `protocol`, `scheme`', 'The request line and host.'],
              ['`header:NAME`, `query:NAME`, `cookie:NAME`', 'A header, query parameter or cookie by name.'],
              ['`user_agent` (or `ua`)', 'The client’s user agent.'],
              ['`ip_address` (or `ip`)', 'An address or CIDR range.'],
              ['`geo_country` (`country`), `geo_continent`, `geo_country_region`, `geo_city`', 'Where the client is.'],
              ['`geo_as_number` (`asn`)', 'The client’s network, such as a hosting provider.'],
              ['`ja4_digest` (`ja4`)', 'The TLS client’s JA4 fingerprint: browsers, script libraries and scanners each have their own, whatever user agent they claim.'],
              ['`environment` (`env`)', '`production` or `preview`.'],
              ['`region`', 'The router’s AWS region.'],
            ],
          },
          {
            type: 'p',
            text: 'Operators: `eq`, `neq`, `pre` (starts with), `suf` (ends with), `sub` (contains), `re` (regex), `inc` and `ninc` (is or isn’t one of up to 75 values), `ex` and `nex` (exists or not), `gt`, `gte`, `lt`, `lte`, and `list` (in a named IP list). Every comparison ignores case.',
          },
          { type: 'h3', id: 'actions', text: 'Actions' },
          {
            type: 'table',
            headers: ['Action', 'What the visitor gets'],
            rows: [
              ['`deny`', '403, with `x-forkrail-mitigated: deny`.'],
              ['`challenge`', 'A page that runs a moment of JavaScript, then reloads with a pass good for an hour. For browsers only: API clients and `curl` stay at the page.'],
              ['`redirect`', '307, or 301 with `--permanent`, to `--location`.'],
              ['`rate_limit`', 'See [rate limits](#rate-limits).'],
              ['`bypass`', 'Skips the remaining rules.'],
              ['`log`', 'Nothing: the request is recorded and goes on.'],
            ],
          },
          {
            type: 'p',
            text: 'A deny or challenge can also hold the client’s address for 1 minute to 1 hour (`--for 15m`), so every request it sends gets the same answer until then.',
          },
          { type: 'h3', id: 'rule-groups', text: 'Groups' },
          {
            type: 'p',
            text: 'Put rules that belong together in a group, such as everything for an admin area. A group is a folder in the list: its rules stay together and run in their order. Groups are drafts until you publish, like rules.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail firewall group add my-api "Admin area" --description "Only the office"
forkrail firewall group put my-api RULE_ID GROUP_ID     # --none takes it out
forkrail firewall group ls my-api`,
          },
        ],
      },
      {
        id: 'rate-limits',
        title: 'Rate limits',
        blocks: [
          {
            type: 'p',
            text: 'A rate limit allows a number of requests per window for each client, and answers the rest with 429 (`retry-after` included), 403 or just a log line.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `# 10 login attempts a minute per IP; over that, denied for 15 minutes
forkrail firewall rule add my-api --name "Login" --if 'path eq /api/login' \\
  --then rate_limit --requests 10 --window 60 --over deny --for 15m

# 1,000 requests a minute per API key, with bursts
forkrail firewall rule add my-api --name "API keys" --if 'path pre /api' \\
  --then rate_limit --requests 1000 --window 60 --key header:x-api-key --algo token_bucket`,
          },
          {
            type: 'list',
            items: [
              '`--window`: 10 to 3,600 seconds (default 60). `--requests`: 1 to 10,000,000.',
              '`--key`: what a client is: `ip` (an IPv6 address counts by its /64), `ja4`, `header:NAME`, `user_agent`, `asn`, `cookie:NAME`, `query:NAME`, `path`, `host` or `country`. Several keys count each combination apart.',
              '`--algo`: `fixed_window` (windows start on the clock) or `token_bucket` (bursts up to the limit, then refills).',
              'Counts are each router’s own, as Vercel’s are each region’s.',
            ],
          },
          { type: 'h3', id: 'rate-limit-from-code', text: 'Rate limits from your own code' },
          {
            type: 'p',
            text: 'Your app can ask the firewall about its own keys, such as a user id. `checkRateLimit` from `@vercel/firewall` works unchanged: make a rule with a `rate_limit_api_id` condition, and call it with the request.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail firewall rule add my-api --name "Updates per user" --if 'rate_limit_api_id eq update-object' \\
  --then rate_limit --requests 20 --window 60`,
          },
          {
            type: 'code',
            language: 'ts',
            code: `import { checkRateLimit } from '@vercel/firewall'

export async function POST(request: Request) {
  const { rateLimited } = await checkRateLimit('update-object', { request, rateLimitKey: userId })
  if (rateLimited) return new Response('Too many requests', { status: 429 })
  // ...
}`,
          },
        ],
      },
      {
        id: 'ip-blocks',
        title: 'IP blocks',
        blocks: [
          {
            type: 'p',
            text: 'IP blocks run before the custom rules: an address or range, on one host, every subdomain (`*.example.com`) or every host of the project, with `deny`, `log` or `bypass`.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail firewall ip add my-api 192.0.2.0/24 --host api.example.com --note "abuse report 42"
forkrail firewall show my-api    # rules, IP blocks and their ids`,
          },
        ],
      },
      {
        id: 'default-rules',
        title: 'Default rules',
        blocks: [
          {
            type: 'p',
            text: 'Bots try the same paths on every site, looking for secrets left behind, such as `/.env`, `/.git/config` and `/backup.zip`. A working site never serves these, so the default rules refuse them with a **403** before they reach your app. A new project has them on from its first deployment. A project from before them keeps working as it did until a member turns them on.',
          },
          {
            type: 'list',
            items: [
              'They run after the project’s IP blocks and custom rules, so a rule that redirects or bypasses answers first. A bypass skips them for its own project only.',
              'They look at the path only, decoded and in any case, never at the query or the body.',
              'A refused request doesn’t hold its address: the next one is checked like any other. Its log line names the rule by its id, such as `default_env_files`.',
              'Members and owners turn them on or off, all at once or one by one, under **Firewall → Rule Settings → Default rules**. That applies at once, with no publish.',
            ],
          },
          { type: 'h3', id: 'default-rules-on', text: 'On by default' },
          defaultRulesTable(true),
          { type: 'h3', id: 'default-rules-opt-in', text: 'Off until you turn them on' },
          defaultRulesTable(false),
          {
            type: 'code',
            language: 'bash',
            code: `forkrail firewall defaults ls my-app
forkrail firewall defaults on my-app                # all of them, for a project from before them
forkrail firewall defaults off my-app env_files     # one rule; without one, all of them
forkrail firewall defaults on my-app script_files   # one that's off by default`,
          },
        ],
      },
      {
        id: 'attack-mode',
        title: 'Attack mode',
        blocks: [
          {
            type: 'p',
            text: 'Under attack, turn on attack mode from the Firewall page’s button or the CLI. It challenges every visitor to the project for 1, 6 or 24 hours, and applies at once.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail firewall attack-mode my-app --for 6h    # --off to stop`,
          },
          {
            type: 'p',
            text: 'Cron jobs, verified crawlers (Google, Bing, Apple, DuckDuckGo and OpenAI, checked by their published addresses), Stripe’s and GitHub’s webhooks, and your system bypasses pass without a challenge.',
          },
        ],
      },
      {
        id: 'ddos',
        title: 'DDoS mitigations',
        blocks: [
          {
            type: 'p',
            text: 'Always on, in front of every project, at no cost:',
          },
          {
            type: 'list',
            items: [
              'An address may hold at most 256 connections open.',
              'An address that sends more than 5,000 requests in 10 seconds is blocked for 10 minutes. Its new connections are closed before the TLS handshake.',
            ],
          },
          {
            type: 'p',
            text: 'A **system bypass** leaves an address you trust alone, such as a partner’s servers (up to 100). A busy API can have its own limits, up to 4,096 connections and 200,000 requests in 10 seconds per address: members and owners set them on the project’s **Firewall → DDoS** tab, and a limit left unset stays the install’s. Owners change the install’s limits, or pause the mitigations for 24 hours.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail firewall system-bypass add my-api 203.0.113.0/24 --note "partner's servers"
forkrail firewall limits --project my-api --requests 50000    # this project's own; --reset for the install's
forkrail firewall limits --connections 1024 --requests 20000 --block 5m   # the install's (owners); --reset for the defaults
forkrail firewall mitigations my-api`,
          },
        ],
      },
      {
        id: 'test-and-import',
        title: 'Test, import and limits',
        blocks: [
          {
            type: 'p',
            text: 'Test what the firewall would do with a request before you publish:',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail firewall test my-api https://api.example.com/admin --ip 192.0.2.7 --country DE
forkrail firewall import my-api vercel-firewall.json    # a configuration exported from Vercel`,
          },
          {
            type: 'table',
            headers: ['What', 'forkrail'],
            rows: [
              ['Rules per configuration', '1,000, of which 100 can be rate limits'],
              ['Values in one `inc` condition', '75'],
              ['System bypasses', '100'],
              ['Rule groups', '50 per configuration'],
              ['Time to apply a change', 'About a second, on every router'],
              ['Price', 'Included. Rate limiting, challenges and attack mode cost nothing extra.'],
            ],
          },
          {
            type: 'p',
            text: 'Anyone in the team can look and test. Members and owners change a project’s firewall; owners change the install’s (`--install`). Each request’s log line records what the firewall did and which rule decided.',
          },
        ],
      },
    ],
  },
  {
    slug: 'deployment-protection',
    category: 'Security and team',
    title: 'Deployment protection',
    seoTitle: 'Deployment protection: sign-in, password and IPs',
    summary:
      'Keep previews, or every deployment, private: require a team sign-in, a password or a trusted IP, and let automation in with bypass secrets.',
    description:
      'Protect forkrail deployments with team sign-in, password protection, trusted IPs, share links and bypass secrets for automation, included at no extra cost.',
    sections: [
      {
        id: 'scope',
        title: 'Choose what’s protected',
        blocks: [
          {
            type: 'table',
            headers: ['Scope', 'Protects'],
            rows: [
              ['`standard`', 'Every generated URL: deployment and branch URLs. Production names (your domains and `<project>.<your-domain>`) stay open.'],
              ['`all`', 'Every URL, production included.'],
              ['`off`', 'Nothing.'],
            ],
          },
          {
            type: 'p',
            text: 'Set it under the project’s **Settings → Deployment Protection**, or from the CLI. Owners can set the default for every project that has no setting of its own. A fresh install starts with protection off.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail protection show my-app
forkrail protection set my-app --scope standard --members on
forkrail protection default standard     # owners: every project without its own setting`,
          },
          {
            type: 'p',
            text: 'Visitors without access are sent to sign in, if they’re in a browser; other clients get 401.',
          },
        ],
      },
      {
        id: 'ways-in',
        title: 'Ways in',
        blocks: [
          {
            type: 'table',
            headers: ['Method', 'For', 'Set up'],
            rows: [
              ['Team sign-in', 'Members of your team, signed in with GitHub.', '`--members on`, or **forkrail Authentication** in settings.'],
              ['Password', 'Anyone you give it to, without an account.', '**Password Protection** in settings. Only its hash is kept.'],
              ['Trusted IPs', 'Only these addresses may open it, signed in or not. Anyone else gets 404.', '`--trusted-ips 203.0.113.0/24` and `--trusted-scope standard|all|production`.'],
              ['Share links', 'Anyone holding the link.', '**Share** on a deployment’s page; take links back under **Shareable Links**.'],
              ['Bypass secrets', 'Tests, monitors and scripts.', '`forkrail protection bypass add`.'],
              ['Exceptions', 'Hosts that stay public, such as a branch URL for a client.', '`--exceptions staging.example.com`.'],
              ['OPTIONS allowlist', 'CORS preflights on paths you name.', '`--options-paths /api`.'],
            ],
          },
          {
            type: 'callout',
            tone: 'tip',
            title: 'Sign everyone out',
            body: '`forkrail protection set my-app --sign-out` (or **Sign everyone out** in settings) ends every access given so far: team sign-ins and the password’s and share links’ cookies. Bypass secrets keep working.',
          },
        ],
      },
      {
        id: 'automation',
        title: 'Automation and testing',
        blocks: [
          {
            type: 'p',
            text: 'Make a bypass secret for your end-to-end tests or uptime checks. It’s printed once; only its hash is kept.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail protection bypass add my-app --env
# --env also makes it the project's FORKRAIL_AUTOMATION_BYPASS_SECRET (and VERCEL_AUTOMATION_BYPASS_SECRET)

curl -H "x-forkrail-protection-bypass: $SECRET" https://my-app-git-feature.example.com/
forkrail curl https://my-app-git-feature.example.com/ -- -i   # the CLI adds access for you`,
          },
          {
            type: 'p',
            text: 'The header can also be a query parameter, and `x-vercel-protection-bypass` works too, so Playwright or Cypress setups written for Vercel keep working. Add `x-forkrail-set-bypass-cookie: true` to get a cookie for the rest of a browser session.',
          },
        ],
      },
      {
        id: 'vs-vercel',
        title: 'Differences from Vercel',
        blocks: [
          {
            type: 'list',
            items: [
              'Password protection, trusted IPs and share links are included. On Vercel, password protection and trusted IPs are paid extras.',
              'Team sign-in uses your install’s own GitHub App, so only people in your team can get in.',
              'The scopes match Vercel’s: `standard` is Vercel’s Standard Protection, `all` is All Deployments.',
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'team-and-sign-in',
    category: 'Security and team',
    title: 'Team, roles and sign-in',
    nav: 'Team and sign-in',
    seoTitle: 'Team members, roles and CLI sign-in',
    summary:
      'Add people by GitHub username, give each a role, and let them deploy from their own terminal without AWS credentials.',
    description:
      'Manage your forkrail team: GitHub sign-in, Owner, Member, Developer and Viewer roles, install owners, CLI login without AWS credentials, and tokens for CI.',
    sections: [
      {
        id: 'add-people',
        title: 'Add people',
        blocks: [
          {
            type: 'p',
            text: 'People sign in to the dashboard with GitHub, through a GitHub App that belongs to your install alone. There are no invitations or passwords: an owner adds a GitHub username under team **Settings → Members**, and that person opens the dashboard and chooses **Continue with GitHub**.',
          },
          {
            type: 'list',
            items: [
              'The page shows whose account a username is before you add it.',
              'People are remembered by GitHub’s numeric id, so a renamed account is the same person and a freed username gives nobody access.',
              'A removed member is signed out everywhere within half a minute, terminals included.',
            ],
          },
        ],
      },
      {
        id: 'roles',
        title: 'Roles',
        blocks: [
          {
            type: 'table',
            headers: ['Role', 'Can'],
            rows: [
              ['Owner', 'Everything a member can, plus add or remove members, change roles, rename the team, manage budgets and email, and see Infrastructure.'],
              ['Member', 'Deploy, promote, roll back, redeploy, cancel, change settings and env vars, connect repositories and make projects.'],
              ['Developer', 'Deploy previews (from a terminal or by pushing), redeploy and cancel them, and change previews’ env vars. Nothing that touches production.'],
              ['Viewer', 'See everything (deployments, logs, usage, env var names). Change nothing.'],
            ],
          },
          {
            type: 'p',
            text: 'A developer reaches production one way: a commit merged to the production branch. Who may merge is up to GitHub’s branch protection.',
          },
        ],
      },
      {
        id: 'owners',
        title: 'Install owners',
        blocks: [
          {
            type: 'p',
            text: 'The install’s owners are kept outside the dashboard, and only someone with the AWS account can change them. They’re always owners, whatever the members list says, so this is also the way back in if you lock yourself out.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail owners ls
forkrail owners add ada-lovelace     # can sign in as an owner within a minute
forkrail owners rm ada-lovelace      # the last one can't be removed`,
          },
        ],
      },
      {
        id: 'cli-login',
        title: 'Deploy without AWS credentials',
        blocks: [
          {
            type: 'p',
            text: 'Team members need no AWS account of their own, only the CLI and the dashboard’s address:',
          },
          {
            type: 'steps',
            items: [
              {
                title: 'Sign the terminal in',
                text: 'The CLI prints an address and a short code and opens the browser. Check the code matches and choose **Yes, sign it in**. On a machine without a browser, add `--no-browser` and open the address anywhere.',
                code: 'forkrail login https://dashboard.example.com',
                language: 'bash',
              },
              {
                title: 'Work as yourself',
                text: 'From then on the terminal acts as you, with your role.',
                code: `forkrail deploy
forkrail deploy --prod
forkrail whoami`,
                language: 'bash',
              },
            ],
          },
          {
            type: 'list',
            items: [
              'Your source goes straight to S3, to an address signed for that one upload.',
              'The login lasts 90 days after its last use. **Account** in the dashboard’s user menu lists your terminals and signs any of them out; so does `forkrail logout`.',
              'A browser stays signed in for 30 days after its last use.',
              'Some commands still need the install’s AWS credentials: `stats`, `usage`, `limits`, `env migrate`, and building on your own machine (`--local`, `--prebuilt`).',
            ],
          },
          { type: 'h3', id: 'ci-tokens', text: 'In CI' },
          {
            type: 'p',
            text: 'For a machine nobody sits at, set `FORKRAIL_TOKEN` (the token from a login) and `FORKRAIL_API` (the dashboard’s address) as environment variables instead of signing in. For most projects, [deploying from GitHub](/docs/deploy-from-github) needs no token at all.',
          },
          {
            type: 'code',
            title: '.github/workflows/deploy.yml',
            language: 'text',
            code: `- run: curl -fsSL https://forkrail.com/install | sh
- run: forkrail deploy --prod
  env:
    FORKRAIL_TOKEN: \${{ secrets.FORKRAIL_TOKEN }}
    FORKRAIL_API: https://dashboard.example.com`,
          },
        ],
      },
      {
        id: 'where-its-kept',
        title: 'Where it’s kept',
        blocks: [
          {
            type: 'p',
            text: 'People, members, sessions and terminal logins are in a DynamoDB table in your account that only the dashboard and the administrators you name can read. Sessions and tokens are stored only as hashes, so a copy of the table signs nobody in. Every change to the team is kept in an audit trail, and the table can be restored to any second of the last 35 days.',
          },
        ],
      },
    ],
  },
]
