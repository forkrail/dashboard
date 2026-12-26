import type { DocPage } from './types'

export const MONITOR_PAGES: DocPage[] = [
  {
    slug: 'logs-and-observability',
    category: 'Monitor',
    title: 'Logs and observability',
    nav: 'Logs and observability',
    seoTitle: 'Request logs, app output and observability',
    summary:
      'Every request, its function run, your app’s output and its outgoing calls, kept in your own account and searchable from the dashboard or the CLI.',
    description:
      'Search forkrail request logs and app output, follow them live, trace one request, and chart traffic, latency, cold starts, cache hits and external APIs.',
    sections: [
      {
        id: 'whats-kept',
        title: 'What’s kept',
        blocks: [
          {
            type: 'p',
            text: 'The routers log every request and send it to the analytics store, a ClickHouse server in your own AWS account. Nothing goes to a third party.',
          },
          {
            type: 'table',
            headers: ['What', 'Details'],
            rows: [
              ['Requests', 'Host, deployment, method, path, query, status, timings (queued, first byte, total), bytes, client IP, user agent, location, and the rule that routed it. Query parameters named like `key`, `token` or `secret` are masked.'],
              ['Function runs', 'Environment, runtime, memory used against the memory size, duration against max duration, the route template (`/items/{item_id}`), and how it started: `warm`, `thaw` or `cold`.'],
              ['Your app’s output', 'stdout and stderr, tagged with the request they belong to.'],
              ['Outgoing requests', 'Each HTTP call your app makes while serving a request: host, path, status, duration and size. Timed for Python (requests, httpx, aiohttp, urllib, curl_cffi) and Node (fetch, `node:http`) without changing your code.'],
              ['Problems', 'Retries, crashes, timeouts, cut-off responses and upstream failures.'],
              ['A copy in S3', 'Every 10 minutes, as JSON lines, in the install’s artifacts bucket under `logs/router/`.'],
            ],
          },
          {
            type: 'p',
            text: 'Every response has an `x-forkrail-request-id` header. Ask a user for it and you can find their exact request.',
          },
          { type: 'h3', id: 'output-limits', text: 'App output limits' },
          {
            type: 'p',
            text: 'Each request keeps up to 256 lines and 1 MB of output, and a line can be 256 KB, as on Vercel. There’s no limit per second, so a busy deployment keeps every request’s output. Output past a request’s limits, and lines printed outside any request (start-up, background threads), share 128 KB a second per deployment. What isn’t kept is counted, and the request panel says how much is missing.',
          },
        ],
      },
      {
        id: 'dashboard',
        title: 'In the dashboard',
        blocks: [
          {
            type: 'list',
            items: [
              '**Logs** (team or project): requests by default; switch to **All traffic** to include server functions and app output. Filter by status, type, method, domain, deployment, path or text, and open a request to see its timeline, function run, outgoing calls and output.',
              '**Observability**: charts for requests, functions (duration, memory, cold starts), middleware, cache hits and external APIs, over any time range.',
              '**Usage**: everything the install costs you, by item, project and day. What’s fixed is apart from what grows with use, and function duration and invocations show what Concurrent compute saved.',
            ],
          },
        ],
      },
      {
        id: 'cli',
        title: 'From the CLI',
        blocks: [
          {
            type: 'code',
            language: 'bash',
            code: `forkrail logs my-api                              # the last hour's requests, newest last
forkrail logs my-api --status 5xx --since 1d
forkrail logs my-api --path /search -f            # follow: new requests every 2 seconds
forkrail logs my-api --request 1f3a9c0d2e4b5a6c   # one request in full, with its output
forkrail logs my-api --app --level error --since 6h   # your app's output; --search TEXT
forkrail stats my-api --since 7d                  # status, latency, cold starts, busiest paths
forkrail usage --since 30d                        # requests, GB-seconds, transfer and cost per project
forkrail usage my-api --daily`,
          },
          {
            type: 'table',
            headers: ['Option', 'Does', 'Default'],
            rows: [
              ['`--since`, `--until`', 'Time range: `30s`, `15m`, `2h`, `7d` or a UTC time', 'Last hour (`stats`: 24 hours, `usage`: 30 days)'],
              ['`--status`', 'A class (`5xx`) or a code (`404`)', 'All'],
              ['`--path`, `--host`', 'Paths starting with, or one hostname', 'All'],
              ['`-n`, `--limit`', 'The newest N rows', '100'],
              ['`-f`, `--follow`', 'Keep printing new rows', 'Off'],
              ['`--app`, `--level`, `--search`', 'Your app’s output, by level or text', 'Requests'],
            ],
          },
        ],
      },
      {
        id: 'location-headers',
        title: 'Location headers your app gets',
        blocks: [
          {
            type: 'p',
            text: 'The router looks up each visitor’s location and passes it on as Vercel does: `x-vercel-ip-country`, `x-vercel-ip-continent`, `x-vercel-ip-city`, `x-vercel-ip-latitude` and `x-vercel-ip-longitude`, plus `x-real-ip` and `x-forwarded-for`. Any the client sent are removed first.',
          },
          {
            type: 'p',
            text: 'Locations come from DB-IP’s free databases (CC BY 4.0), refreshed monthly. They have no region codes, time zones or postal codes, so `x-vercel-ip-country-region`, `-timezone` and `-postal-code` aren’t sent.',
          },
        ],
      },
      {
        id: 'cost',
        title: 'Cost',
        blocks: [
          {
            type: 'p',
            text: 'Logs are part of the install’s fixed cost: the analytics server (about $0.90 a day with its 50 GB disk) and the S3 copy. Request logs, function runs and app output have no expiry set, and the S3 copy is kept too. There’s no per-GB log charge and no log drain to pay for.',
          },
        ],
      },
    ],
  },
  {
    slug: 'web-analytics',
    category: 'Monitor',
    title: 'Web Analytics',
    seoTitle: 'Web Analytics: cookieless visitors and page views',
    summary:
      'Visitors, page views, bounce rate, pages, referrers, countries, devices and custom events per project, without cookies, kept in your own account. Apps using `@vercel/analytics` need no change.',
    description:
      'Turn on forkrail Web Analytics: cookieless visitors, page views, bounce rate and custom events, compatible with @vercel/analytics, kept in your AWS account.',
    sections: [
      {
        id: 'turn-on',
        title: 'Turn it on',
        blocks: [
          {
            type: 'steps',
            items: [
              {
                title: 'Switch it on for the project',
                text: 'Open the project’s **Analytics** page and choose **Enable**, or use the CLI. It applies within seconds, with no redeploy.',
                code: 'forkrail project my-site --analytics on      # off stops collecting; what was kept stays',
                language: 'bash',
              },
              {
                title: 'Add the script to your pages',
                text: 'Add the script tag to your HTML, or keep `@vercel/analytics` if your app already uses it. Then deploy.',
                code: '<script defer src="/_forkrail/insights/script.js"></script>',
                language: 'text',
              },
              {
                title: 'Open a page',
                text: 'Visit your site. The Analytics page shows the view within a few seconds, and who’s online now (visitors in the last 3 minutes).',
              },
            ],
          },
          { type: 'h3', id: 'vercel-analytics', text: 'Apps that use @vercel/analytics' },
          {
            type: 'p',
            text: 'An app that already has `<Analytics />` from `@vercel/analytics` works as it is: the routers answer its script and beacons themselves, and nothing is sent to Vercel. Custom events with `track()` work too, in the browser and on the server.',
          },
          {
            type: 'code',
            language: 'ts',
            code: `import { track } from '@vercel/analytics'

track('signup', { plan: 'pro' })`,
          },
          {
            type: 'p',
            text: 'While analytics is off, the script is an empty one, so you can ship the tag before you turn it on. forkrail’s own package, `@forkrail/analytics`, is in the forkrail source (`packages/analytics`) and isn’t on npm yet; until it is, use the script tag or `@vercel/analytics`.',
          },
        ],
      },
      {
        id: 'privacy',
        title: 'Privacy',
        blocks: [
          {
            type: 'list',
            items: [
              '**No cookies.** A visitor is a hash of their address, browser and the project under a random salt that changes every UTC day. The same person counts as a new visitor the next day, and neither the address nor the browser string is kept.',
              'Bots, headless browsers and scripts aren’t counted, nor are beacons from another project’s pages.',
              'Everything is kept on the analytics server in your AWS account for 13 months.',
            ],
          },
          {
            type: 'p',
            text: 'Because no cookie or personal data is stored on the visitor’s device, many sites can run it without a consent banner. Check what your own rules require.',
          },
        ],
      },
      {
        id: 'cost',
        title: 'Cost and differences from Vercel',
        blocks: [
          {
            type: 'p',
            text: 'Analytics adds no AWS resources: page views go through the routers and into the analytics server you already run. Each beacon counts as a request in the project’s usage, a few hundred bytes of transfer.',
          },
          {
            type: 'table',
            headers: ['', 'forkrail', 'Vercel'],
            rows: [
              ['Price', 'No charge beyond the beacons’ transfer', 'Per event, by plan'],
              ['Where data lives', 'Your AWS account', 'Vercel'],
              ['Kept', '13 months', 'By plan'],
              ['Speed Insights', 'Not collected: its script loads and does nothing', 'Collected'],
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'spend-budgets',
    category: 'Monitor',
    title: 'Spend limits and budgets',
    nav: 'Spend limits',
    seoTitle: 'Spend limits: pause a project at its budget',
    summary:
      'forkrail counts what each project costs as it’s spent and pauses a project the moment it reaches its budget, so a bug, a loop or a flood can’t run up your AWS bill.',
    description:
      'Set monthly spend budgets in forkrail: what is counted, how projects pause within a second at 503 DEPLOYMENT_PAUSED, alerts at 50, 75 and 100%, and how to resume.',
    sections: [
      {
        id: 'set-a-budget',
        title: 'Set a budget',
        blocks: [
          {
            type: 'p',
            text: 'Budgets are monthly, in dollars, for the calendar month in UTC. Every install has a team budget, which starts at **$20**; a project can also have its own, which counts toward both. Set them under team **Settings → Spend Management**, or:',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail spend show                          # the budgets, and what's paused
forkrail spend budget 200                    # the team budget: $200 a month
forkrail spend budget 50 --project my-api    # my-api's own budget
forkrail spend no-budget my-api              # only the team budget applies to it again
forkrail spend exempt my-dashboard           # keeps running when the team budget is reached`,
          },
          {
            type: 'p',
            text: 'While nobody has set the team budget, a month that ends at 90% or more of it raises the next month’s a step, so a growing site isn’t paused by the starting value.',
          },
        ],
      },
      {
        id: 'whats-counted',
        title: 'What’s counted',
        blocks: [
          {
            type: 'p',
            text: 'Spend is counted at AWS’s list price, in the units AWS bills, every few seconds. Free tier allowances aren’t taken off, since they belong to the whole account, so the figure errs high.',
          },
          {
            type: 'list',
            items: [
              'Function time at the function’s memory, start-up included, and each invocation.',
              'Bytes to and from visitors, as the router counted them on the wire.',
              'Bytes between the routers and your functions, and between regions.',
              'What your functions send to the internet themselves.',
              'Builds, image resizes, warm-ups and S3 requests.',
            ],
          },
          {
            type: 'p',
            text: 'Fixed costs (the router, the analytics server, keys) aren’t in a budget: they’re known in advance and the same every month. Services your app calls with its own IAM role (a database, queues) aren’t seen either; the Usage page shows them from AWS’s bill.',
          },
        ],
      },
      {
        id: 'at-a-budget',
        title: 'What happens at a budget',
        blocks: [
          {
            type: 'p',
            text: 'Within about a second of reaching a budget (ten for spend in another region):',
          },
          {
            type: 'list',
            items: [
              'Every host of the project answers `503 DEPLOYMENT_PAUSED`: no function runs and no file is served. At the team budget, that’s every project except those kept running with `spend exempt`.',
              'Work in flight is stopped, and Lambda is told to refuse the project’s function (its reserved concurrency is set to 0).',
              'No build of it starts.',
            ],
          },
          {
            type: 'p',
            text: 'Owners hear at 50%, 75% and 100% of each budget, then at each further 100%, and when a project spends more than 10% of its monthly budget in an hour. Each alert names what spent most: the kind of cost, the path and the client’s network. Alerts go to the dashboard’s bell, email if set up, and [webhooks](/docs/notifications).',
          },
          {
            type: 'callout',
            tone: 'note',
            title: 'A second line of defence',
            body: 'A separate guard reads AWS’s own numbers every 5 minutes and pauses a project if the routers somehow didn’t. The installer also creates an AWS Budget of $150 a month that emails you, as a backstop for anything outside forkrail.',
          },
        ],
      },
      {
        id: 'resume',
        title: 'Resume a project',
        blocks: [
          {
            type: 'p',
            text: 'A paused project stays paused until someone resumes it, even when a new month starts. Raise the budget first: a project still at or over its budget is paused again within a second.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail spend resume                  # every paused project
forkrail spend resume my-api           # just my-api
forkrail spend resume --keep shop      # all but shop (say, the one under attack)
forkrail spend pause my-api            # pause by hand`,
          },
          {
            type: 'p',
            text: 'Owners change budgets and pause or resume; everyone in the team can see them.',
          },
        ],
      },
      {
        id: 'vs-vercel',
        title: 'Differences from Vercel',
        blocks: [
          {
            type: 'p',
            text: 'On Vercel, Spend Management is a Pro plan setting that can pause production deployments when you reach an amount. On forkrail every install has a budget from the start, counted every few seconds; it pauses previews and production alike and stops work already in flight. It covers what your AWS resources cost, since there is no plan and no included usage.',
          },
        ],
      },
    ],
  },
  {
    slug: 'notifications',
    category: 'Monitor',
    title: 'Webhooks, email and notifications',
    nav: 'Notifications and webhooks',
    seoTitle: 'Deployment webhooks, email and notifications',
    summary:
      'Get told when a deployment fails, a budget is reached or an attack starts: in the dashboard’s bell, by email through your own provider, or as signed webhooks.',
    description:
      'Set up forkrail webhooks for deployment, budget and attack events, with HMAC signatures and retries, plus email through Amazon SES or SMTP.',
    sections: [
      {
        id: 'events',
        title: 'Events',
        blocks: [
          {
            type: 'table',
            headers: ['Event', 'When'],
            rows: [
              ['`deployment.created`', 'A deployment starts.'],
              ['`deployment.succeeded`', 'A deployment is ready.'],
              ['`deployment.error`', 'A deployment failed.'],
              ['`deployment.canceled`', 'A deployment was canceled.'],
              ['`deployment.promoted`', 'Production moved to a deployment.'],
              ['`deployment.rollback`', 'Production rolled back to a deployment.'],
              ['`budget.reached`', 'Spend reached 50, 75 or 100% of a budget.'],
              ['`budget.raised`', 'The default team budget grew for next month.'],
              ['`spend.paused`', 'A project was paused at its budget.'],
              ['`spend.fast`', 'A project spent over 10% of its monthly budget in an hour.'],
              ['`attack.detected`', 'The system mitigations are refusing an attack.'],
              ['`domain.certificate.renew.failed`', 'A custom domain’s certificate failed to renew.'],
            ],
          },
        ],
      },
      {
        id: 'webhooks',
        title: 'Webhooks',
        blocks: [
          {
            type: 'steps',
            items: [
              { title: 'Add a webhook', text: 'Team **Settings → Webhooks** (owners): an HTTPS URL, the events it wants, and all projects or chosen ones. Up to 20 per install.' },
              { title: 'Keep the secret', text: 'It’s shown once, when the webhook is made. Use it to check signatures.' },
              { title: 'Send a test', text: '**Send test event** posts a `webhook.test` so you can check your endpoint.' },
            ],
          },
          {
            type: 'p',
            text: 'Each event is one POST with Vercel’s body shape: `{ "id", "type", "createdAt", "payload", "region" }`, where `payload` has the deployment, its links, its target and the project. Check the `x-forkrail-signature` header, the hex HMAC-SHA1 of the raw body with your secret:',
          },
          {
            type: 'code',
            title: 'api/forkrail-webhook.ts',
            language: 'ts',
            code: `import crypto from 'node:crypto'

export async function POST(request: Request) {
  const body = await request.text()
  const expected = crypto.createHmac('sha1', process.env.WEBHOOK_SECRET!).update(body).digest('hex')
  const given = request.headers.get('x-forkrail-signature') ?? ''
  if (given.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
    return new Response('bad signature', { status: 401 })
  }
  const event = JSON.parse(body)
  console.log(event.type, event.payload.deployment?.url)
  return new Response('ok')
}`,
          },
          {
            type: 'list',
            items: [
              'An answer other than 2xx within 30 seconds is retried after 1, 5 and 15 minutes, then 1, 2, 4, 8 and 12 hours, for up to a day. Each try is listed with the webhook for 30 days.',
              '`x-forkrail-event` names the event and `x-forkrail-delivery` the try.',
              'Webhooks reach public addresses only, and redirects aren’t followed.',
            ],
          },
        ],
      },
      {
        id: 'email',
        title: 'Email',
        blocks: [
          {
            type: 'p',
            text: 'Email is off until an owner sets it up under team **Settings → Email**. It goes through your own provider; forkrail sends nothing itself.',
          },
          {
            type: 'table',
            headers: ['Provider', 'Setup'],
            rows: [
              ['Amazon SES', 'In your install’s account. The dashboard can add the From domain and lists its three DKIM records for your DNS. A new AWS account starts in SES’s sandbox (mail reaches only verified addresses) until you request production access in the SES console.'],
              ['SMTP', 'Any other provider (Resend, Postmark, SendGrid, Mailgun, Google Workspace, your own server): host, port 587 (STARTTLS) or 465 (TLS), user name and password. Port 25 is blocked by Lambda.'],
            ],
          },
          {
            type: 'p',
            text: '**Send test email** shows what the provider answered. SES costs $0.10 per 1,000 emails.',
          },
        ],
      },
      {
        id: 'bell',
        title: 'The bell, and who hears what',
        blocks: [
          {
            type: 'list',
            items: [
              'A **failed deployment** goes to whoever made it, if they’re a member (the GitHub user who pushed or who pressed the button), else to the owners.',
              'A **certificate renewal failure**, an **attack** and **budget alerts** go to the owners.',
              'Each person chooses, under **My notifications**, which kinds reach their bell and their email, and confirms their email address there.',
              'Notifications are kept for a year.',
            ],
          },
        ],
      },
    ],
  },
]
