<p align="center">
  <a href="https://forkrail.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="brand/forkrail-logo-white.svg">
      <img src="brand/forkrail-logo-black.svg" alt="forkrail" width="72" height="72">
    </picture>
  </a>
</p>

<h1 align="center">forkrail dashboard</h1>

<p align="center">
  The dashboard for <a href="https://github.com/forkrail/forkrail">forkrail</a>, the open-source Vercel and Netlify alternative that runs in your own AWS account.<br>
  Projects, deployments, logs, observability, firewall, usage and spend limits, in one place.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-18181b?style=flat-square" alt="Apache 2.0 licence"></a>
  <img src="https://img.shields.io/badge/TanStack%20Start-18181b?style=flat-square" alt="TanStack Start">
  <img src="https://img.shields.io/badge/React%2019-18181b?style=flat-square&logo=react" alt="React 19">
  <img src="https://img.shields.io/badge/TypeScript-18181b?style=flat-square&logo=typescript" alt="TypeScript">
  <img src="https://img.shields.io/badge/Tailwind%204-18181b?style=flat-square&logo=tailwindcss" alt="Tailwind CSS 4">
</p>

<p align="center">
  <a href="https://forkrail.com"><b>Website</b></a>
  &nbsp;·&nbsp;
  <a href="https://forkrail.com/docs"><b>Docs</b></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/forkrail/forkrail#quickstart"><b>Install forkrail</b></a>
  &nbsp;·&nbsp;
  <a href="docs/design.md"><b>How it's built</b></a>
</p>

<br>

<p align="center">
  <img src="public/screens/projects.webp" alt="The forkrail dashboard: a team's projects with their latest deployments, traffic and this month's usage" width="100%">
</p>

## What's in it

Everything you'd look for on a hosting platform, where you'd expect to find it:

- **Projects and deployments.** Every project with its latest deployment and traffic. Each deployment with its build log, its source files and its own URL. Promote, redeploy or roll back from any of them.
- **Logs.** Every request with what the app printed for it, filtered by status, path, region, cache result and more, or followed live.
- **Observability.** Requests, errors, durations and cold starts per route, the outside APIs your apps call, middleware and the cache.
- **Web Analytics.** Visitors, pages, referrers and custom events, without cookies.
- **Firewall.** Custom rules, rate limits, IP blocks, bot challenges and attack mode, with the traffic each one stopped.
- **Domains, environment variables, cron jobs, queues, workflows and Git.** Everything a project needs to go live, including deploy hooks and per-branch domains.
- **Usage and spend.** What each project cost this month, item by item and day by day, and the budgets that pause a project when it's reached.
- **Team.** GitHub sign-in, owners and members, notifications, email and webhooks.

It also serves [forkrail.com](https://forkrail.com)'s landing page and docs (`src/site/`). They're off unless you turn them on, so your own dashboard never shows them.

<table>
  <tr>
    <td width="50%"><img src="public/screens/deployments.webp" alt="A project's deployments"></td>
    <td width="50%"><img src="public/screens/logs.webp" alt="Request logs"></td>
  </tr>
  <tr>
    <td width="50%"><img src="public/screens/firewall.webp" alt="Firewall"></td>
    <td width="50%"><img src="public/screens/usage.webp" alt="Usage"></td>
  </tr>
</table>

## Using it

You don't need to build or host this repository yourself. `forkrail install` deploys the dashboard into your AWS account along with the rest of forkrail, at `https://dashboard.<your-domain>`, and every forkrail release includes it already built. Start with the [quickstart](https://github.com/forkrail/forkrail#quickstart).

## Develop

You need Node.js 22 or newer.

```bash
npm install
FORKRAIL_DATA=sample npm run dev    # http://localhost:3040, on sample data
npm run typecheck
```

`FORKRAIL_DATA=sample` runs every page on seeded sample data (the Acme team), so you need no AWS account to work on the interface. Without it, the dashboard reads a real forkrail install: it needs AWS credentials for the install's account (an `aws login` session, or `FORKRAIL_AWS_PROFILE`), and your address allowed on the install's analytics box. [docs/design.md](docs/design.md) explains where each page's data comes from.

To see the public site locally as well:

```bash
FORKRAIL_DATA=sample DASHBOARD_PUBLIC_SITE=127.0.0.1:3040 npm run dev
```

The site is then on `http://127.0.0.1:3040` and the dashboard on `http://localhost:3040`.

To try your changes on a real install, deploy this folder as a forkrail project the way any site is deployed: `forkrail deploy` builds it with Nitro and runs it on forkrail's Node runtime. `deploy/aws/dashboard.sh` in the [forkrail repository](https://github.com/forkrail/forkrail) does it with the role and settings the dashboard needs.

## How it's built

TanStack Start (React 19, Vite, Nitro), Tailwind CSS 4 and shadcn/ui, with fonts self-hosted from Fontsource. The charts are hand-drawn SVG, with no chart library.

| Path | What it is |
|---|---|
| `src/routes/` | File routes. `_app.*` are team pages, `_app.projects.$project.*` a project's, `_app.settings.*` the team settings. |
| `src/components/` | The pages' parts. `ui/` holds the shadcn/ui components. |
| `src/lib/api.ts` | The server functions every page reads and every change goes through, with their input checks. |
| `src/server/` | Server-only code: forkrail's state in S3, ClickHouse queries, sign-in, the control function, GitHub webhooks. |
| `src/lib/data/fixtures.ts`, `src/server/*sample*.ts` | The sample data. |
| `src/site/` | forkrail.com's landing page and docs. |
| `docs/design.md` | How the dashboard looks and works underneath, page by page. |

The dashboard never changes anything in AWS itself. Reads go straight to AWS with a read-only role. Changes (promote, roll back, settings, env vars) go to forkrail's control function, which checks who asked and does the work.

## Contributing

Issues and pull requests are welcome. For anything bigger than a fix, please open an issue first so we can agree on the approach before you write the code. Run `npm run typecheck` before you send a pull request, and include a screenshot when the change is visible.

## Security

Please report security problems privately, not in a public issue: use this repository's **Security** tab, then **Report a vulnerability**.

## Licence

Open source under the [Apache License 2.0](LICENSE). The forkrail name and logo aren't covered by the licence.
