# How the dashboard is built

Notes for people working on the dashboard: how it looks and why, where each page's data comes from, and how its features work underneath. The [README](../README.md) has the quick start.

TanStack Start (React 19, Vite 8, Tailwind 4, Nitro 3). The map is the one developers already know from
hosting platforms, so people moving over find everything where they expect it:
the usual sidebar sections, names and flows.
The look is a shadcn/ui preset, so it stays consistent and can be swapped
whole:

- **Preset `b5pYdi1Eau`** (`npx shadcn preset decode b5pYdi1Eau`): style
  maia (soft corners, pill controls), base colour mist, theme and charts cyan,
  Figtree for text and Oxanium for headings. Oxanium also sets the figures a
  page exists to show (`.display`), so they read like an instrument panel.
  JetBrains Mono for ids, paths and logs. All fonts are self-hosted from Fontsource.
- **The logo** is eleven rounded squares on a 4 × 4 grid, and only them: no
  tile and no border. They take the colour of the text, so they're dark on a
  light page and light on a dark one (`Logo` in `common.tsx`, whose box is the
  grid without the artwork's margin). Each place has its own size: 44 px on the
  sign-in page, 36 on a terminal's sign-in, 22 in the sidebar beside the team,
  20 on the protected-deployment page, 16 in the team menu, 14 for the router
  on a log's route. Where the logo stands for the app as a tile, it's white on
  black in both themes: the favicon (the squares 60% of the tile) and this
  dashboard's own project in the projects list (`own` in `ProjectRef`, not its
  favicon read back, which would sit on the light tile other sites' favicons
  get). The artwork as drawn, with its margin, is in `brand/`, black and white.
- **Shell:** the sidebar sits on the canvas, and the page is a raised panel
  beside it that scrolls on its own. In dark mode the sidebar and cards sit a
  step deeper than the preset's ash (our `.dark` block overrides them).
- **Colour:** one signal colour means live: what serves production, the
  primary action, where you are, focus. It's iris, a blue-violet
  (`--primary` in our blocks of `styles.css`), chosen on 2026-11-10 over the
  preset's cyan, which sat too close to the teal of the FastAPI marks on every
  page. forkrail's own chart series is iris too. Status keeps the usual
  vocabulary: green ready, amber building, red error, grey queued.
- **Surfaces** are shadcn's `Card` (`Panel` and `SettingCard` wrap it), so
  they follow the style. Back to front: canvas (the sidebar's colour), the
  page, then cards (`shadow-card`: a hairline edge, and in the light a faint
  drop). Menus and dialogs float (`shadow-float`).
- **Ink** has three steps, each checked against the card it sits on (WCAG):
  `foreground`, `muted-foreground` for labels and meta (8.1:1 light, 10.3:1
  dark), `subtle` for timestamps, placeholders and axis ticks (4.9:1 and
  6.0:1). The preset's own greys were 4.6:1 and 7.6:1, too faint at 13 px.
  Status colours are read as words too, so they hold 4.5:1 in the light.
- **Type:** page titles 30 px and section or panel titles 17 px in Oxanium
  (`.display`, `.title`), text 15 px and meta 13 px in Figtree. `text-2xs`
  (12 px) is only for axis ticks, key caps and letters in small tiles.
- **Controls** are pills on the card colour with a border a step firmer than a
  divider's (`--input`). One lit (primary) action per page; the top bar's New
  is an outline. Small labels are one shape, `Tag` in `common.tsx` (plain,
  signal, success, warning, error), and choices side by side are `Segmented`.
- **The projects page**: two cards to a row, each with the
  project's logo, name and domain, then its last deployment (the commit, or
  "Connect Git repository"; who deployed and when) and the last day's requests.
  The pulse button opens errors, p95 and the ways into the project. A tag
  shows only when something needs a look (building, a failed deployment, 1%
  or more server errors). Ten projects show, then `LoadMore`.
- **Logos** (`project-logo.tsx`): a website shows its own favicon, an API the
  mark of its framework (`logos.tsx`, Simple Icons' paths). The favicon comes
  from `/api/icon/<project>?v=<production id>` (`server/icon.ts`): read from
  the site's own page, kept in the server's memory and the browser's cache per
  production deployment, so the next deployment is looked at again. It moves to
  the database when there is one. An API's framework is the one its deployment
  recorded (`framework` in the record, written by the CLI since it detects
  FastAPI, Django, Flask, Express, Hono and others); a deployment from before
  that is FastAPI when the project has answered `/openapi.json` (the hourly
  rollup), and otherwise shows its runtime.
- **Times** are "3d ago" for a week, then the date (`ago` in `format.ts`). No
  "deployed to production" phrases: a deployment has a status, a deployer and
  a time.
- **Logs** have no page title: search, range, Live and Refresh share one row
  (the refresh icon turns on every read, the tail's polls included), the chart
  is under it, and each filter is its own button under the chart. The list
  shows paths without their query. An open request has two parts:
  - **Its output**, docked under the list, is a console on its own surface
    (`--console`, a tinted ink, so it never reads as more rows of the list).
    `log-text.tsx` paints each line by reading tokens, not parsing: strings,
    numbers and times, true/false/null and Python's, keys, a leading log
    level, URLs. With Format on (remembered per browser), an object or list
    over 72 characters is laid out an entry a line; JSON, Python dict reprs
    and Node's object dumps all work. A line from stderr stays red.
  - **Its details**, on the right, are stops strung on one line in the order
    things happened: request started, where it was received (a small route:
    caller, router, function), the function, and how the response finished,
    lit in the colour of its status. Search params, timing and external APIs
    are folded shut. Every fact row copies its value with a click and says so
    in place (`useCopy`); a click that ends a text selection copies nothing.
- **Usage** is forkrail's cost alone, in forkrail's words (`lib/usage.ts`):
  function duration and invocations, data transfer, storage, and the fixed
  costs. Whoever runs the install pays for all of it, so nothing it costs may be
  missing: a new kind of cost gets an item, or a part of one. No AWS or other
  platforms' names on it. The page
  (`components/usage-page.tsx`, its search in `lib/usage-search.ts`) is one
  figure, under it how it splits (usage, fixed costs with their price a month,
  what was free, tax) and the usage budget, one chart (the cost, or an item's
  use; by item or by project; a day at a time or adding up) and one breakdown
  (by item, project or day). A row is one line, and nothing is explained that the
  row itself says. The whole install's figure is everything at list price, less
  what's free every month, plus tax; a selection's (some projects, or one
  environment) is what those used at list price, since the rest is shared.
  `/usage?item=<key>` opens one item: its days, the projects behind it and what
  it's made of. Function duration and invocations carry what they would have
  cost with concurrent compute off, a worker for every request
  (`UsageItem.alone`, only the requests a function answered): hovering their
  rows shows what it saved (`components/saved-tip.tsx`, the dotted line under a
  cost says there's something), and so do their pages. The projects page's card
  has the same figure, a bar of usage and fixed costs, the items that cost the
  most (`monthCost`) and the same hover.
  `billPace` is the one "on pace for" figure, here and on the projects page:
  what grows with traffic runs on at its rate so far, what's fixed at its
  monthly price. The fixed items are added up from what is running
  (`server/fleet.ts`, priced in `server/costs.ts`): each machine, its disk and
  its public address, and the accelerator with its two addresses, each counted
  from the day it started; an item's page lists them (`UsageItem.parts`).
  Anything else tagged for forkrail and left running shows as "Other machines".
  Data transfer and global network transfer use the accelerator's own byte
  counts (bodies plus headers, encryption and handshakes), shared out to
  projects by requests; without them they fall back to the bodies in the
  request logs. Origin transfer is what the routers counted on each worker's
  connection (`tunnel_bytes_in` and `tunnel_bytes_out` in `invocations_1h`,
  read from the kernel when a worker ends: bodies, headers, encryption, and
  the functions' log lines and call reports), from the first hour that has a
  count; hours before it, and a database without the columns
  (`hasTunnelColumns`), use the request and response bodies. Its page lists
  each direction. Disk sizes need `ec2:DescribeVolumes` on the role.
  What the routers count as it's spent and nothing else sees is read from their
  ledger (`usage_1h`, `lib/ledger.ts` says which meter is on which item): what
  functions send out themselves, traffic between regions, the CDN, queues and
  workflows, storage and key requests, and data transfer from the ledger's first
  hour, at each region's price. A meter `lib/ledger.ts` doesn't know still
  counts, under "Background work", so a new one is never left out.
  More items are read from the account, each left out when the role can't read
  it. "Stored files" (`server/storage.ts`) is each region's bucket
  at its daily size, with what it's made of now from a listing of the keys (by
  kind of file, and by project where the folder names one), plus the builder's
  images. "Builds and actions" is the run time of forkrail's own functions.
  "Background work" (`server/background.ts`) is what an install uses whether or
  not anyone visits: its queues being watched, its own logs, the audit trail,
  extra processor time, and reading the bill. "Keys and monitoring" is the fixed
  small change: encryption keys, the health check, alarms and the metrics they
  watch. Parts that share a name are shown under it (`Parts` in the usage page),
  before the item's projects. What Files stores cost (kept, sent, read and
  written) are parts of the same items, shared by the projects; a store with too
  many files to list is sized from the bucket's own daily figure
  (`server/held.ts`). Prices that differ by region
  are in `server/prices.ts`, for every region the installer offers. A line under
  the breakdown has the account's own bill so far, to hold the page against.
- **Spend** (Team settings → Spend, `components/spend.tsx`) is spend
  protection's: the routers count every cost as it's spent, at list price,
  and pause a project the moment a budget is reached. The page reads the
  settings from the routing table and the month from the routers' ledger
  (`usage_1h`, `server/spend.ts`), and changes go through the control
  function's `spend` action (owners only). A project is shown paused when the
  table records it, or when its own budget or the install's is reached and the
  routers have paused it but control hasn't recorded it yet. Every page has a
  banner while anything is paused, a paused project's pages say why, and Usage
  has the metered month against the budget under its figure (it differs from the
  bill: no fixed cost, no free allowances, no tax). The notifier's spend notices are
  owners' (`lib/notify.ts`).
- **The sidebar, collapsed,** is a 72 px rail: 40 px buttons with the mark
  alone in the middle (18 px), set in `styles.css` since the preset sizes them
  with important utilities. `_app.tsx` sets the rail's width and drops the
  preset's extra margin beside it, which left the marks off centre.
- **Tints** (`--tint-teal`, `--tint-blue`, `--tint-rose`) colour people's
  initials and a chart's other layers. None is violet, which would read as the
  signal, nor green, amber or red, which are statuses.

### Changing the preset

Pick one on [ui.shadcn.com/create](https://ui.shadcn.com/create), then
`npx shadcn@4.23.0 apply <code> --yes`. It rewrites the theme tokens at the
top of `src/styles.css`, the fonts and every `src/components/ui/` file. Then
repair what it gets wrong for this project:

- point the components back at `#/lib/utils`: it writes `import { cn } from "cn"`;
- restore `src/lib/utils.ts`, which it overwrites (it holds `hashString`);
- in `ui/sonner.tsx`, use `useTheme` from `#/lib/theme`, not `next-themes`;
- in `ui/button.tsx`, give the default variant
  `hover:bg-primary/88 disabled:bg-muted disabled:text-subtle disabled:opacity-100`,
  the outline variant `border-input bg-card text-foreground hover:bg-muted`,
  and the default and `sm` sizes `px-3.5` and `px-3` with `gap-1.5`;
- in `ui/input.tsx`, `input-group.tsx`, `select.tsx` and `textarea.tsx`, swap
  `bg-input/30` for `bg-card` and the placeholder's `text-muted-foreground`
  for `text-subtle`; in `ui/badge.tsx` the outline variant is
  `border-input bg-card text-foreground`;
- in `ui/card.tsx` swap `ring-1 ring-foreground/10` for `shadow-card`, and in
  `ui/dropdown-menu.tsx`, `select.tsx`, `popover.tsx` and `dialog.tsx` swap
  `ring-1 ring-foreground/5` (with its `shadow-2xl`) for `shadow-float`;
- uninstall the `cn` and `next-themes` packages it adds, and pin versions
  exactly (`shadcn` 4.23.0 and the new font packages).

Tried on this dashboard (2026-11-10) and not taken: lyra with IBM Plex Sans
and JetBrains Mono headings, square and technical (`b3J8nVNhRo`); maia with
JetBrains Mono headings (`b3FhadGtQe`); maia all in Figtree (`b1smHpxyK`);
mira with Manrope, compact (`b1tMcUgE4`); rhea with DM Sans (`b5ea6Aw08`);
vega with Public Sans on taupe (`b2BpzvfWq`).

## Develop

```sh
npm install
npm run dev        # http://localhost:3040
npm run typecheck
```

The forkrail platform (router, runtime, CLI, the AWS scripts) is a separate
repo, [forkrail/forkrail](https://github.com/forkrail/forkrail). This one is
usually checked out inside it as `web/`, which that repo ignores; it reads the
same S3 state and ClickHouse tables the CLI does, and needs nothing else from it.

## Where the data comes from

Every page reads the server functions in `src/lib/api.ts`, which answer from
forkrail itself (`src/server/live.ts`). Reads go straight to AWS; changes go
through forkrail's control function (below):

| Page | Source |
|---|---|
| Projects, deployments, domains, env names | The CLI's state in S3: `state/routes.json`, `state/projects/*.json`, `state/deployments/*.json`, `state/certs/*/cert.pem` and `status.json` (`server/state.ts`), and DNS lookups for custom domains |
| Logs, observability, usage, response preview | ClickHouse on the analytics box as `reader`, the CLI's queries and prices (`server/metrics.ts`) |
| Infrastructure (operator only, from the user menu) | ClickHouse `host_metrics`, plus EC2, Global Accelerator, Lambda and CloudWatch, read-only (`server/infra.ts`) |
| A deployment's Source | The project's own files the deploy kept (or an older API's, from its package), read one file at a time by the control function (`server/control.ts`) |

It needs what the CLI needs: an `aws login --profile forkrail` session (or
`FORKRAIL_AWS_PROFILE`), and this machine's address allowed on the analytics
box (`deploy/aws/analytics.sh allow-me` in forkrail/forkrail). If either is missing the page says
so. `FORKRAIL_DATA=sample npm run dev` runs on seeded sample data
instead (`server/sample.ts`, `lib/data/fixtures.ts`), with a "Sample data" badge.

What isn't recorded anywhere yet: build logs (the CLI prints them in the
terminal) and response bodies. Who deployed and from which commit are in each
deployment's record (`deployer`, `git`) when the CLI that made it wrote them;
older deployments name nobody and have no commit, so their cards offer to
connect Git. A name that is a member's (their GitHub username, or the name git
had) is shown with their picture.
Env var values never leave the server: pages get names and environments.

"Send request" on a project's overview GETs that project's latest successful
URL from the server, and only hosts that project answers on.

Live views poll: logs every 2 s (Vector ships to ClickHouse every 2 s, so
push would be no fresher). The logs page's chart, filter counts and search run
in ClickHouse. Users never see forkrail's own machinery (routers, accelerator,
CPU): that lives on `/infrastructure`, linked only from the user menu.

## Loading

Pages never wait for data before they draw. A route's loader only starts its
queries (`prefetchQuery`, not awaited), so a click shows the new page at once,
with placeholders shaped like its content (`components/skeletons.tsx`) where
data is still on its way, and a thin bar under the top bar. Sections that load
separately fill in separately: a project's overview draws from S3 first, then
its response preview and traffic numbers from ClickHouse. On a full page load
the server streams the same placeholders first and the data after them
(curl gets the whole page at once: TanStack treats it as a bot). Hovering a
link starts its queries, so a page is often ready by the time it's clicked.
Pages take `useQuery` from `lib/react-query.ts`, not from the library: data that
arrives before React has taken the page over would otherwise draw something else
than the server's HTML, which React reports as an error and draws again.

The server caches everything stale-while-revalidate (`cached()` in
`server/aws.ts`): after the first load a page gets the last answer at once
while a fresh one loads behind it. Its first request warms the slow parts
(credentials, S3 state, DNS checks, ClickHouse connections, the busiest
queries). ClickHouse answers are gzipped, project files are re-read only when
their ETag changes, and the log filter counts are one query. From far away
(about 300 ms to us-east-1), a cold start takes a few seconds and a warm page
tens of milliseconds; the log search, which isn't cached, about a second.

## Changes

Promote, instant rollback, redeploy, a project's function settings (memory,
max duration, concurrent compute) and its env vars (add, replace, remove, import a `.env`)
go through forkrail's control function, `forkrail-control` (`crates/control`
and `deploy/install/control.yaml` in forkrail/forkrail), with
`server/control.ts`. The dashboard's role (`forkrail-dashboard`) can only read
and invoke that function; the function holds the rights to publish and to
decrypt env values, runs the CLI's own code, never returns a value, and logs
each call with who asked. Every input is checked in `lib/api.ts` before it's
sent, and again by the function. A change clears the server's state caches
(`refresh()` in `server/state.ts`), and the page fetches everything again.

Promoting a preview whose preview env vars differ from production's asks
first: publish its build again with production's variables (the default), or
run production with the preview's. Redeploy publishes the deployment's build
again with today's env vars and settings; it doesn't build again.

Controls that don't work yet (a second team, renaming or deleting a project,
regions per project, new projects, forkrail Cloud) are disabled and marked
Soon. With `FORKRAIL_DATA=sample`, changes are refused.

## Domains

A project's custom domains (`components/domains-view.tsx`, the dialogs in
`components/dialogs.tsx`) are entries in `state/routes.json`'s `domains`: each
serves production, follows a git branch's newest ready preview, or redirects
to another of the project's domains, and `*.example.com` covers one label
below it. Adding, removing, changing what one does and Check again go through
the control function's `domains` action (`domainsOp` in `lib/api.ts`,
`crates/cli/src/domains.rs` in forkrail/forkrail); the CLI signed in sends the
same ops to `POST /api/v1/domains`. A viewer looks, a developer may also ask
for a check, and the rest is a member's (`server/roles.ts`).

The list is read from S3 so it draws without the control function. For each
domain, `server/state.ts` works out two things, shown apart:

- its configuration: valid when its live DNS points here (a CNAME to the base
  domain or a name under it, or A records all among the install's addresses,
  `addresses` in `state/settings.json` or else what `forkrail-addresses.<base>`
  resolves to, and no AAAA records), invalid otherwise, a certificate or not.
  It asks the domain's own nameservers (found by walking up to its zone),
  following CNAMEs, so a change shows at once; nameservers that don't answer
  are left to the usual resolver for ten minutes. An answer from Cloudflare's
  ranges means its proxy is on, and the page says to turn it off. Kept 2 s
  until a domain points here, 30 s after;
- its certificate, from what the issuing router last found,
  `state/certs/<domain>/status.json`: issued, pending, none, renewal failed,
  with how it proves the domain and its last error. Before routers write it,
  the stored `cert.pem` stands in.

When DNS has become right and the router's last look said invalid or pending,
the server asks the control function for a `check` itself (as `dashboard`, at
most every 30 s a domain, and only on Lambda or with `FORKRAIL_CONTROL_CMD`),
so the certificate follows within seconds. Check again asks the same.

The records (`server/domain-records.ts`, as the CLI computes them): the
registered domain by the public suffix list (`tldts`), A records for a
registered domain itself or a CNAME to `<project>.<base>` for a name under
one, all DNS only (no proxy), and `_acme-challenge` CNAME `<hash>._acme.<base>`,
which gets the certificate before DNS moves: behind a disclosure, except for a
wildcard, which needs it. The page asks again every 2.5 s while a domain isn't
done, every 30 s after, never in a background tab. Adding `example.com` offers
`www.example.com` redirecting to it (and back), as two calls.

## Schedules

A project's Schedules tab (`components/schedules-view.tsx`, one schedule's
page in `components/schedule-detail.tsx`) lists the requests its production
deployment gets on a schedule: `crons` and `schedules` in the project's
config, read by the control function's `schedules` action (`list`), with each
one's state and next runs. Run now, turning one on or off, and Disable all /
Enable all are its other ops (`schedulesOp` in `lib/api.ts`,
`crates/cli/src/schedules.rs` in forkrail/forkrail); the CLI signed in sends
the same ops to `POST /api/v1/schedules`. Anyone looks; the rest is a
member's, since schedules run on production (`server/roles.ts`).

Runs are rows of the logs (`entry` `schedule`, with `schedule`,
`schedule_run` and `schedule_delay_ms`), read in `server/schedules.ts`: each
schedule's last twelve runs for the list, and a week's figures, chart and
runs for its page. A run counts as failed with no answer (status 0: it
didn't start, `schedule_expired` or `schedule_gone`) or a status of 400 and
up. A run asked for here is waited for every 3 s until its line arrives
(`lib/schedule-runs.ts`). The logs page has a Schedule filter on a project's
logs once its range has runs, and takes `?schedule=`, `?request=&at=` (opens
that request), `?q=` and `?range=` from links.

## Workflows and queues

A project's Workflows item (`components/workflows-view.tsx`) has two tabs.
Workflows lists the runs of the last 30 days of functions marked
`'use workflow'` (the `workflow` package), each with a strip of its steps,
and a run's page tells it step by step, with Cancel run and Run again.
Queues lists the topics its deployments send to with `@vercel/queue` (the
consumers production's `vercel.json` sets, and any topic with messages in the
last 7 days), and a topic's page shows its consumers and the messages given up
on, which Send again puts back on the line.

Everything is read from what the routers record: `forkrail.workflow_events`,
`forkrail.queue_events` and the deliveries in `forkrail.requests` (entry
`queue`), in `server/workflow-read.ts` and `server/queue-read.ts`, which do
no I/O so the tests run them. `server/jobs.ts` reads, and asks the control
function for what changes: `queues` (`gave_up`, `resend`) and `workflows`
(`cancel`, `rerun`, on the deployment the run ran on). One op type for all of
it (`lib/jobs.ts` `JobsOp`, `jobsOp` in `lib/jobs-api.ts`); the CLI signed in
sends the same ops to `POST /api/v1/jobs`, and `forkrail --aws queues …`
makes the same reads itself (`crates/cli/src/jobs.rs`). Anyone looks;
sending again, cancelling and running again are a member's
(`server/roles.ts`). A run's data is kept until 7 days after it ends.

## Firewall

A project's Firewall tab has five pages (`components/firewall-*.tsx`, the
shapes and words in `lib/firewall.ts`). The window chosen on one (1 hour, 24
hours, 7 days) carries to the others (`?range=`).

- **Overview**: the checks a request passes in order (the routers' limits,
  attack mode, IP blocks, custom rules, the deployment), each lit by what it
  did; requests by action as totals and over time; the rules that matched
  most, by name; attack mode's card; and what's configured.
- **Traffic**: the busiest addresses, JA4 fingerprints, networks, countries,
  paths, user agents, hosts and rules, each list its own query, so one that
  can't be read says so alone. A value opens beside them (`?dim=&value=&by=`):
  its requests by action over time and its busiest values of another kind.
  Block (an address) and Rate limit… (a new rule matching the value) stage a
  draft.
- **Blocked**: the requests the firewall answered (denied, challenged, rate
  limited, held, redirected), newest first, by action and rule; each opens in
  the logs.
- **DDoS**: the routers' own limits, which stand in front of every project, so
  what they refused is counted across all of them (`mitigation` and `attack
  detected` lines in `router_events`); attack mode; and the project's system
  bypasses.
- **Settings**: the editor. Custom rules in order (moved, turned on and off,
  added and changed in a dialog that shows the control function's refusal),
  the switch for all of them, IP blocks, a request to try, and every version.

Every change goes through the control function's `firewall` action
(`firewallOp` in `lib/api.ts`, `crates/cli/src/firewall.rs` in the forkrail
repo): rules and IP blocks are staged as a draft until Publish; attack mode and
system bypasses apply at once. Anyone looks and tries a request; the rest is a
member's (`server/roles.ts`). What the firewall did is read from `requests`'
`firewall`, `firewall_rule` and `ja4` columns (`server/firewall.ts`), which
each read checks are there first. With `FORKRAIL_DATA=sample` the firewall is
kept in the server's memory (`server/firewall-sample.ts`) and changes apply to
it, so the editor can be tried; its traffic is made up from a seed.

## Frameworks, the response cache and images

Sites built with a framework (Next.js, SvelteKit, Astro, Nuxt, TanStack Start,
React Router, Remix and the static presets) show it wherever a project or deployment
says what it's built with: its mark and name (`BuiltWith`, `FrameworkName` in
`components/logos.tsx`, by the name a deployment records: `lib/frameworks.ts`).
The preset list (`lib/presets.ts`) is the CLI's, slug for slug.

- **A deployment's Functions** (`components/functions-view.tsx`) come from its
  record's `outline` (crates/cli/src/state.rs `Outline`, written at build):
  each of a framework's functions with the paths linked to it, its runtime,
  memory, maxDuration and whether it streams; its prerendered pages and how
  long each stays fresh; its Routing Middleware; its image widths. All of them
  run in the deployment's one function. A record from before `outline` lists
  only its functions' paths.
- **Logs** have Cache, Middleware and Skew protection filters, a Cache column,
  and image requests as lines of their own (the picture and the width, and
  "resized" when the optimizer made it). They read `requests`' `cache`,
  `middleware`, `middleware_ms` and `skew` columns, checked first
  (`c16Columns` in `server/metrics.ts`): a store without them shows none of it
  and the rest as before. "Served by" knows the cache, images and middleware
  from the outcome alone.
- **Usage** has Image optimization ($0.011 per 1,000 resizes: an image the
  optimizer made, `image_miss` or `image_stale`) and the Response cache panel:
  what the routers served from what they kept, less what they made again, as
  the function runs it saved. Both are read from the month's request log, image
  and cache rows only (`imagesAndCache`).
- **Settings → Advanced → Skew Protection** (`components/skew-protection.tsx`)
  reads `projects.<name>.skew` from `state/routes.json` and saves through the
  control function's `settings` (`skew_protection`, `skew_max_age_s`,
  `skew_threshold`, `skew_allowed_domains`), as `forkrail project NAME
  --skew-protection …` does through `POST /api/v1/projects/<name>/settings`,
  which answers with `skew`. A new project that never set it shows on: its
  first deployment turns it on (`lib/skew.ts`, `SKEW_ON_FOR_NEW_PROJECTS`).

The sample data has five such sites (storefront, journal, outfitters, console,
atlas: `SITES` in `lib/data/fixtures.ts`) with their outlines, cache, middleware
and skew log lines, and image resizes.

## Next.js

A Next.js deployment (`framework` "Next.js" in its record) shows what its build
made, from the build's manifest (`next.json`, crates/cli/src/next.rs
`Manifest`, read in `server/next-manifest.ts`; shapes in `lib/next.ts`):

- **Resources** (`components/next-build-view.tsx`): the Next version and which
  server runs it (Next's own, or direct handlers: the record's `next.server`),
  Cache Components, the cache, static files, next.config's rules, and the
  build's warnings (its log's `warning:` lines); its routes grouped as `next
  build` prints them (static, prerendered with their revalidate time, partial
  prerender, dynamic, route handlers), each with its own maxDuration and
  memory, its tags and the paths made of it, with search, a filter by kind and
  a dozen a group before more; the middleware or proxy and what it matches; the
  image settings. The Overview's summary names the version and the server. A
  deployment whose manifest can't be read shows its record's outline, as
  before. The manifest isn't published where this server reads yet
  (`nextManifest` in `server/state.ts`).
- **Cache** (a project's sidebar, `components/cache-view.tsx`): what the cache
  did with requests over time (`requests.cache`: hit, stale, from the build,
  revalidated, miss, bypass), purging by tag, by path (the tag Next gives a
  path) or everything, with invalidate or delete, through the control
  function's `cache` action as `forkrail cache` (anyone looks, a member
  purges), the latest purges, and for a Next project what the routers keep for
  production or the newest preview (pages, route handlers' answers, data
  cache, `'use cache'`), each with its tags (a click fills the purge), age and
  next revalidation. Nothing lists the routers' store for this server yet
  (`nextCacheStore`), so live installs show the rest.
- **Keep warm** (Settings → Functions, `components/keep-warm-card.tsx`):
  environments kept ready per region for production (`projects.<name>.keep_warm`
  in the routing table, 0 to 20 or `"auto"` for as many as production's busiest
  moment of the last day, none the routers' default of 1), saved through
  the control function's `settings` (`keep_warm`), as `forkrail project NAME
  --keep-warm` does through `POST /api/v1/projects/<name>/settings`, whose GET
  answers `keep_warm`. Its monthly cost at production's memory
  (`lib/keep-warm.ts`), and what the keeper is doing now once routers report
  it (`keepWarmState`).
- **Observability → Worker starts**: requests a function answered by how they
  got their worker (`requests.start`), how long the cold ones waited
  (`queue_ms`), and the environments started (`invocations`). These queries
  are the dashboard's own (`starts`, `cacheSplit` in `server/metrics.ts`);
  `forkrail logs` has none like them.

The sample data has two Next sites (`lib/data/next-sites.ts`): `marketplace`
(16.4, App Router, Cache Components, a proxy, 231 routes, direct handlers) and
`handbook` (14.2, Pages Router, a middleware with no matcher, Next's own
server). Purges and keep-warm are kept in the sample server's memory
(`server/next-sample.ts`), so they can be tried.

## Web Analytics

A project's Analytics page (`lib/web-analytics.ts`) shows its visitors, page
views and bounce rate over a window, against the window as long before, with
lists of pages, routes, hostnames, referrers, UTM parameters, countries,
devices, browsers, operating systems, custom events (with their properties)
and flags. Every row filters the page by itself (kept in the address, so a
link shows the same) or copies its value; "online" is the visitors of the last
three minutes. The numbers are read from ClickHouse's `web_events`
(`server/web-analytics.ts`), which forkrail's routers write for projects that
have it on (crates/router/src/insights.rs). It's off until someone switches it
on, on the page or in Settings → General. Until a page view comes in, the page
shows the steps in one row (switch it on, add `@forkrail/analytics`, load it
for the project's framework, deploy) over the page as it will look, with
made-up figures (`demoStats` in `server/web-analytics-sample.ts`); an app that
already uses `@vercel/analytics` needs no change. The sidebar shows Analytics for websites, and for an API only once
it's on.

The sample data has it on for `storefront`, `journal`, `marketplace` and
`handbook` (`server/web-analytics-sample.ts`); switching it on or off is kept in
the sample server's memory, so the guide can be tried on the other sites.

## Notifications, email and webhooks

The sender function, `forkrail-notify` (`deploy/notify` in forkrail/forkrail),
does every sending: notifications, verification links, webhook deliveries. It
writes what the pages read into the dashboard's table (`server/web-table.ts`
lists the items), and the dashboard asks it for tests and what SES says
(`server/notifier.ts`, a synchronous invoke). Without it the pages say it
isn't installed yet.

- **The bell** (`components/notifications.tsx`): the person's newest 50
  notifications, read every minute while the page is visible; it shows the
  newest 30 not archived, opening it marks them read, and each can be
  archived. Three kinds: failed deployments (to whoever made it), failed
  certificate renewals and detected attacks (owners).
- **Account → Notifications**: each kind's Web and Email switches, and the
  person's address, which counts once they open the link sent to it, signed
  in, within 24 hours (only its token's SHA-256 is kept). The link's page asks
  for the check itself, so a mail scanner fetching it changes nothing.
- **Settings → Email** (owners): off, Amazon SES in the install's own account
  (with its identity, DKIM records and sandbox, and a button that sets the
  domain up), or any SMTP server. **Settings → Webhooks** (owners, 20 at most):
  signed POSTs for deployments, attacks and certificates, each with its recent
  deliveries and a test. The SMTP password and each webhook's secret are
  encrypted here with KMS (`alias/forkrail-notify`, which this server's role
  may encrypt with and never decrypt) and come back to no page; a webhook's
  secret is shown once.

With `FORKRAIL_DATA=sample` all of this (and the deploy hooks) is kept in the
server's memory (`server/notify-sample.ts`), so the pages can be tried; a
restart starts over, and nothing is sent.

## Accounts

People sign in with GitHub, through the install's own GitHub App (`forkrail git
setup` in forkrail/forkrail makes it; `docs/deploying.md` there has the user's
side). The pieces:

- `server/auth.ts`: the gate every request passes (`src/start.ts`), the
  sign-in flow (`/auth/github`, `/auth/github/callback`, `/sign-out`), and
  `need(role)`, which every server function goes through (`source()` in
  `lib/api.ts`): reading needs a viewer, a change a member, the team and
  Infrastructure an owner.
- `server/roles.ts`: the fourth role, developer, between viewer and member. A
  developer may ask for what stays within previews (deploy, redeploy and cancel
  a preview, previews' env vars); `developerRefusal` says why not for the rest.
  `act` in `lib/api.ts` and `ask` in `server/api-v1.ts` both go through it, and
  the control function checks the role it's sent once more (`allowed` in
  `crates/control/src/main.rs`): change one, change both. A push is never
  checked against a role: who may merge is GitHub's to say. `lib/roles.ts` is
  the pages' side (`useRole`, what to explain in place of a refused action).
- `server/github.ts`: the app's record and the install's owners (plain SSM
  parameters), its client and webhook secrets (SecureStrings under
  `/forkrail/web/`, which the dashboard's role may decrypt and nothing else of
  the key), GitHub's web flow with PKCE, and username look-ups.
- `server/web-table.ts`: the dashboard's own DynamoDB table, `forkrail-web`
  (`deploy/install/web.yaml` in forkrail/forkrail: on demand, its own key,
  35 days of point-in-time recovery, deletion protection, and a resource
  policy that admits only the dashboard's role and the install's
  administrators). Every item has a `pk` and an `sk`; sessions and tokens also
  carry `uid`, which puts them in the `by-user` index. A change of more than
  one item is one `TransactWriteItems`, whose conditions come from what was
  just read; the SDK retries it with the same idempotency token, so nothing
  applies twice.
- `server/accounts.ts`: users, their identities, the team, members, sessions
  and the audit trail. A person's id is forkrail's own (a counter, `counter`
  `users`), and they sign in through an identity that points at it: their
  GitHub account (`identity#github#<id>`), for now; another way of signing in
  would add its own kind. The team item counts its owners, so the last one
  can't be demoted or removed, even by two owners demoting each other at once.
  A membership has a start: a session or token older than it counts for
  nothing, so someone removed and added again gets no old session back.
  `server/people.ts`: the same as the pages use it, with the role checks.
- `server/db.ts` and `server/migrations.ts`: Postgres on the analytics box,
  where people were kept before the table. Older deployments (a rollback)
  still use it, so its tables stay as they are.
- `routes/api.github.webhook.ts`: GitHub's deliveries, checked against the
  webhook secret. A push starts deployments (Git repositories, below); any
  other event is acknowledged.

A session is a random token in an HttpOnly cookie (`forkrail_sid`); the table
keeps its SHA-256. Each worker remembers a session for 30 seconds. GitHub sends
people back only to addresses the app lists, so a preview deployment puts its
own host in `state`, and production's callback passes GitHub's answer on to it.

On a laptop there's no gate (you are the install's first owner, or
`FORKRAIL_DEV_LOGIN`) unless `FORKRAIL_AUTH=github` asks for one. To try the
whole flow, point `FORKRAIL_GITHUB_URL` and `FORKRAIL_GITHUB_API_URL` at a
stand-in for GitHub and `FORKRAIL_WEB_TABLE` at a table of your own (shaped like
`deploy/install/web.yaml`'s), so the install's table is never touched. A dev
server that still sets `FORKRAIL_POSTGRES_SCHEMA` without `FORKRAIL_WEB_TABLE`
is refused, so it can't write its stand-in people into the real table.

## New project

`/new` (`components/new-project.tsx`) has three ways in, and a projects page
with no projects shows the same three with the templates.

- **Git**: the last few repositories and their search; choosing one opens the
  import form (below).
- **The terminal**: the CLI's install line and the two commands after it, and
  the coding agents, each copying its own setup (`lib/agents.ts`). "Create it
  empty" makes a project with nothing deployed.
- **Upload**: a folder or a zip, read in the browser (`lib/drop.ts`):
  `node_modules`, `.git`, build output and `.env` files are left out, ignore
  files are followed, and a `.env`'s values are offered as env vars. A site with
  no `index.html` asks which page opens at its address. The browser asks for an
  address for one zip of one exact size and SHA-256 (`lib/uploads-api.ts`) and
  puts it straight into storage; the bucket takes that from the dashboard's own
  address alone (its CORS rule `dashboard-uploads`, set by install and upgrade).
  A new project's name must be free: the server refuses one that exists, whatever
  the page knew.
- **Templates** (`templates/`, `server/templates.ts`) are zipped by the server
  and deployed the same way.

"Build and Output Settings" (`components/build-settings.tsx`) are the build
command, install command and output directory, here and in Settings → Build. Off
means the framework preset's own; `vercel.json` wins over all of them.

## Git repositories

A project deploys from a GitHub repository once one is connected in its
settings (`components/git-repository.tsx`). The dashboard never talks to GitHub
about repositories itself: the app's private key is out of its reach, and the
control function (`crates/control`, `crates/cli/src/connect.rs` in the forkrail
repo) does the asking.

- `fetchGitRepos` (`lib/api.ts`, `gitRepos` in `server/live.ts`): the
  repositories the app was given on GitHub, through the control function's
  `git_repos`. With nothing typed it asks GitHub afresh; a search is answered
  from the list the function keeps for a minute.
- `fetchGitFolders` (`gitFolders`): one repository's folders on a branch, those
  with an app in them by framework, and the one to fill in as the root
  directory, through `git_folders`. The import form fills in the folder and
  its framework until the person chooses; "Browse" there and in Settings
  (`components/folder-picker.tsx`) lists every folder. When they can't be
  read the path is typed, as before.
- `connectGitRepo` and `disconnectGitRepo`: `git_connect` and `git_disconnect`.
  The link is kept on the project's file in S3 (`git`), read in
  `server/state.ts`. Connecting again with another branch or root changes those.
- "Install on GitHub" goes to the app's installation page with the project as
  `state`; GitHub returns to `/settings/git` (`routes/_app.settings.git.tsx`),
  which sends the person back to that project's Git settings (or to New
  project, for the state `_new`).
- `createProjectFromRepo` (`components/import-repository.tsx`, on the New
  project page): the control function's `project_create` makes the project
  with its repository connected and its env vars set, and starts its production
  branch's first deployment; the page opens that build.
- `server/pushes.ts`: a signed `push` delivery names a repository, a branch and
  a commit. Every project connected to that repository gets a `git_push`, sent
  without waiting for it (`controlLater`), so GitHub has its answer at once. The
  control function checks the connection itself and fetches the commit from
  GitHub, so nothing here decides what is built.

- **Deploy hooks** (`components/deploy-hooks.tsx`, in Settings → Git): a
  secret address, `/api/deploy-hooks/<project>/<secret>`, that builds the
  newest commit of a branch when anything calls it (GET or POST;
  `?buildCache=false` skips the build cache). The control function's
  `deploy_hooks` makes and removes them (a member's) and keeps only each
  secret's SHA-256 in the project's file; the secret is shown once.
  `server/deploy-hooks.ts` answers a call outside the sign-in gate: it finds
  the hook by comparing hashes in constant time, counts the project's calls in
  the dashboard's table (60 a clock hour, wrong secrets not counted), and asks
  the control function's `deploy_hook` with no role, as a push. The
  deployment records `via: 'hook'` and the hook's name. The CLI signed in uses
  `GET` and `POST /api/v1/projects/<project>/deploy-hooks`.

To try it without GitHub,
`FORKRAIL_CONTROL_CMD=../target/debug/forkrail-control` (never read on Lambda)
runs the control function from a forkrail checkout in place of the one on AWS,
given `FORKRAIL_GITHUB_API_URL`, `FORKRAIL_GITHUB_APP` and
`FORKRAIL_GITHUB_PRIVATE_KEY_FILE` for a stand-in GitHub.

## Layout

- `src/routes/`: file routes. `_app.tsx` is the sidebar shell; `_app.*` are team pages, `_app.projects.$project.*` a project's, `_app.settings.*` the team settings.
- `src/components/ui/`: shadcn/ui components, added with `npx shadcn@4.23.0 add <name>`. The CLI writes `import { cn } from "cn"`; change it to `#/lib/utils`.
- `src/components/app-sidebar.tsx`, `topbar.tsx`, `command-menu.tsx`: the shell, breadcrumb and ⌘K.
- `src/components/track-map.tsx`: a project's deployments drawn as a railway line.
- `src/components/charts.tsx`: hand-drawn SVG charts (no chart library).
- `src/components/status.tsx`: the status dot and word, used for every status.
- `src/components/response-preview.tsx`: one request and its answer, where a site would show a screenshot.
- `src/styles.css`: the preset's tokens, then ours derived from them (surfaces, ink, canvas, signal, series, tints, status), light and dark, the type scale (12 / 13 / 15 px; no arbitrary sizes), `.display` and `.title`. Ours come after the preset's blocks, so `shadcn apply` leaves them alone.
- `src/lib/recent.ts`: the sidebar's Recent list, the projects this browser opened last.

## Public site

forkrail.com's landing page, docs and comparisons live in this app too (`src/site/`, routes `docs.*`, `compare.*`, and `/` on the site's host), on a host of their own. They are **off by default**: a self-hosted dashboard stays private and never shows forkrail's own pages (they answer 404). `DASHBOARD_PUBLIC_SITE=<host>` on the dashboard's project turns them on for that host (forkrail.com uses `www.forkrail.com`; several, comma-separated). On that host `/` is the landing page and the site's pages are anyone's; anything else there (sign-in, the dashboard) moves to the dashboard's own address, the GitHub App's callback host, where everything works as before. On the dashboard's address the site's pages move to the site's host (`server/site.ts`, the gate in `server/auth.ts`, `lib/site-view.ts`).

The site keeps its own colours (Terrain: deep pine and lime, pale sage in light) scoped to `.site` in `src/site/site.css`, with the dashboard's token names, so the dashboard's own look is untouched. T switches light and dark on its pages. Its screenshots of the dashboard are `public/screens/*.webp` (sample data). Locally: `FORKRAIL_DATA=sample DASHBOARD_PUBLIC_SITE=127.0.0.1:3040 npm run dev` shows the site on 127.0.0.1 and the dashboard on localhost.

## Hosting

The dashboard is a forkrail project (`forkrail-web`), deployed the way any
user's TanStack Start site is: `forkrail deploy` builds it with Nitro's
node-server preset, runs `.output/server/index.mjs` on forkrail's Node runtime
on Lambda, and uploads `.output/public/` to S3, where the routers serve it
before the function. `deploy/aws/dashboard.sh` in forkrail/forkrail does it:

```sh
deploy/aws/dashboard.sh setup          # once: its IAM role and egress
deploy/aws/dashboard.sh deploy         # a preview
deploy/aws/dashboard.sh deploy --prod  # production
```

What it needs beyond any site:

- **A role.** The server reads S3 state, SSM and the infrastructure APIs, so
  the project runs as `forkrail-dashboard` (read-only) instead of the shared
  worker role (`forkrail project forkrail-web --role forkrail-dashboard`).
- **A way to ClickHouse.** The analytics box admits only the routers, so the
  connection goes through the worker's router: egress `analytics`. The runtime
  gives the server `FORKRAIL_EGRESS_ANALYTICS=127.0.0.1:<port>`, and
  `server/clickhouse.ts` connects there, with the same pinned certificate.
- **Its own table.** `deploy/aws/stack.sh apply web` makes `forkrail-web`,
  and the role may read and write it (nothing else may). Older deployments
  kept people in Postgres, through egress `postgres`
  (`FORKRAIL_EGRESS_POSTGRES`), which stays until they're gone.
- **A GitHub App**, for signing in (Accounts, above). Without one the
  deployment serves nothing: `forkrail git setup` makes it.
