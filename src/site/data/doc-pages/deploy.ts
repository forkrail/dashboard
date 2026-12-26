import type { DocPage } from './types'

export const DEPLOY_PAGES: DocPage[] = [
  {
    slug: 'deploy',
    category: 'Deploy',
    title: 'Deploy with the CLI',
    nav: 'Deploy with the CLI',
    seoTitle: 'Deploy with the forkrail CLI',
    summary:
      '`forkrail` uploads a folder, builds it in your own AWS account, and prints a URL. Add `--prod` to ship it to production.',
    description:
      'How forkrail deploy works: previews and production, where builds run, build limits, the build cache, build logs, local and prebuilt builds, and project names.',
    sections: [
      {
        id: 'deploy-a-folder',
        title: 'Deploy a folder',
        blocks: [
          {
            type: 'code',
            title: 'Preview, production, and options',
            language: 'bash',
            code: `# A preview of the current folder
forkrail

# Production
forkrail --prod

# Another folder, under a name you choose
forkrail ~/code/my-api --project my-api

# This deployment only: 1,024 MB of memory
forkrail --memory 1024`,
          },
          {
            type: 'p',
            text: 'As with `vercel`, no command means deploy: `forkrail` is short for `forkrail deploy`, and both take the same options. A command’s name is the command, so a folder named like one is written as a path: `forkrail ./build`. Your home folder and the disk’s root are refused, since every file in them would be uploaded.',
          },
          {
            type: 'p',
            text: 'The first deploy of a name creates the project. Each deploy prints the deployment’s own URL, `https://<project>-<id>.<your domain>`, and a production deploy also moves `https://<project>.<your domain>` and the project’s custom domains to it.',
          },
          {
            type: 'p',
            text: 'The deployment shows up in the dashboard as soon as the deploy starts, with its build log live. It ends **Ready**, **Error** (with the step that failed and why) or **Canceled**.',
          },
        ],
      },
      {
        id: 'where-builds-run',
        title: 'Where builds run',
        blocks: [
          {
            type: 'p',
            text: 'Every deploy builds in your install’s **builder**, a Lambda function in your AWS account, the way Vercel builds on its machines rather than yours. The terminal uploads the source and shows the log as it’s written. Closing the terminal doesn’t stop the build.',
          },
          {
            type: 'list',
            items: [
              '**The build runs where the app runs:** Amazon Linux 2023 on arm64, with the Python and Node versions your project asks for, plus Go and Rust. Native packages install for the right platform.',
              '**What’s uploaded** is what a git checkout would have: files your `.gitignore` and `.vercelignore` leave out stay behind, and so do dependencies, build output, caches and `.env.local` files. The upload is encrypted under your install’s key. At most 100,000 files and 1 GB.',
              '**Memory:** builds get 4,096 MB. A build that runs out of memory is retried once on a larger builder with 8,192 MB, and the project’s later builds start there.',
              '**Time:** a build has 15 minutes, Lambda’s limit. Longer builds can run on your own machine with `--local`.',
              '**Nothing else is reachable:** the builder reads its source and writes its output through URLs signed for that one build, so your build scripts can’t reach the install’s state, secrets or other projects.',
            ],
          },
          {
            type: 'h3',
            id: 'build-cache',
            text: 'The build cache',
          },
          {
            type: 'p',
            text: 'After a successful build, the builder keeps the project’s dependencies (`node_modules`, installed Python requirements, Go and Cargo caches, and Next.js’s `.next/cache`) and restores them on the next build. The install command still runs every time, as on Vercel, and has little left to do. Production builds use production’s cache; previews use the previews’ (or production’s until there is one). A cache is rebuilt from scratch after 30 days.',
          },
          {
            type: 'code',
            language: 'bash',
            code: '# Build without the cache (a new one is written), like vercel --force\nforkrail deploy --no-cache',
          },
        ],
      },
      {
        id: 'build-logs',
        title: 'Build logs and canceling',
        blocks: [
          {
            type: 'list',
            items: [
              'The log shows each step: preparing, installing dependencies, building, packaging and publishing, with every line your build prints.',
              'Any environment variable value of 8 characters or more is replaced by `[NAME hidden]` in the dashboard’s copy of the log.',
              'Logs are kept up to 4 MB each, for as long as the deployment is kept.',
              'Cancel a build from the deployment’s page or with `forkrail cancel <id>`. It stops within a few seconds and nothing is published. Ctrl-C in the terminal only stops showing the log.',
            ],
          },
          {
            type: 'code',
            language: 'bash',
            code: 'forkrail inspect <id> --logs   # print a finished build’s log\nforkrail cancel <id>           # stop a build',
          },
        ],
      },
      {
        id: 'local-and-prebuilt',
        title: 'Local, prebuilt and split builds',
        blocks: [
          {
            type: 'table',
            headers: ['Command', 'What it does'],
            rows: [
              ['`forkrail deploy --local`', 'Builds on your machine instead of the builder. Needs the install’s AWS credentials.'],
              ['`forkrail deploy --prebuilt`', 'Deploys a `.vercel/output` (or Nitro `.output`, or Next.js standalone) you already built, as it is.'],
              ['`forkrail build DIR --out OUT`', 'Builds only, into a folder, like `vercel build`. With `--request FILE` it needs no AWS access at all.'],
              ['`forkrail publish OUT`', 'Publishes a folder `forkrail build` made, like `vercel deploy --prebuilt`.'],
            ],
          },
        ],
      },
      {
        id: 'what-is-packaged',
        title: 'What goes into a deployment',
        blocks: [
          {
            type: 'p',
            text: 'The package is your project folder minus `.git`, `.vercel`, `node_modules`, virtual environments, `__pycache__`, `.DS_Store`, every `.env*` file and whatever `.vercelignore` lists (gitignore syntax, the same file Vercel reads). Use `.vercelignore` to keep test scripts and fixtures out:',
          },
          {
            type: 'code',
            language: 'bash',
            code: "printf 'test.py\\nfixtures/\\n' >> .vercelignore",
          },
          {
            type: 'p',
            text: 'Each deploy also keeps a copy of the project’s own source for the dashboard’s **Source** view (without dependencies, build output or files whose names suggest secrets, such as `*.pem` and `.npmrc`).',
          },
        ],
      },
      {
        id: 'project-names',
        title: 'Project names',
        blocks: [
          {
            type: 'list',
            items: [
              'Lowercase letters, digits and dashes. The name becomes the production host: `<project>.<your domain>`.',
              '`www`, `api`, `app`, `docs`, `dashboard`, `admin`, `status` and `mail` are reserved.',
              'Names ending in a dash and 8 hex digits, or containing `-git-`, are refused, because they would look like another project’s deployment or branch URL.',
              'Rename a project with `forkrail project <name> --rename <new>` or under Settings → General. Its URLs, functions and logs keep the first name.',
            ],
          },
        ],
      },
      {
        id: 'new-project-dashboard',
        title: 'New projects from the dashboard',
        blocks: [
          {
            type: 'p',
            text: '**New project** in the dashboard makes a project three ways: import a GitHub repository (see [Deploy from GitHub](/docs/deploy-from-github)), give it a name only and deploy it from a terminal, or start from a template (FastAPI or a plain Node.js server) that builds and deploys to production at once.',
          },
        ],
      },
    ],
  },
  {
    slug: 'deploy-from-github',
    category: 'Deploy',
    title: 'Deploy from GitHub',
    seoTitle: 'Deploy from GitHub: preview URLs for every branch',
    summary:
      'Connect a project to a GitHub repository and every push deploys: the production branch to production, every other branch to a preview with its own URL and a pull request comment.',
    description:
      'Connect forkrail to GitHub: a preview for every branch, branch URLs, pull request comments, monorepos, skipping builds with ignoreCommand, and deploy hooks.',
    sections: [
      {
        id: 'connect',
        title: 'Connect a repository',
        blocks: [
          {
            type: 'steps',
            items: [
              {
                title: 'Give your install’s GitHub App access',
                text: 'Open the project’s **Settings → Git**. The first time, **Install on GitHub** takes you to GitHub, where you pick the account and either all repositories or only the ones you choose.',
              },
              {
                title: 'Connect the repository',
                text: 'Back on Settings → Git, the repositories the app can read are listed, most recently pushed first. Click **Connect**.',
              },
              {
                title: 'Check the production branch and root directory',
                text: 'The production branch is the repository’s default branch unless you change it. Set the root directory if the project lives in a subfolder of a monorepo.',
              },
            ],
          },
          {
            type: 'p',
            text: 'Or start from the repository: **New project → Import**, name the project, pick the branch and root directory, paste any environment variables, and click **Deploy**. The production branch builds at once and you land on its build log.',
          },
          {
            type: 'code',
            title: 'The same from a terminal (with the install’s AWS credentials)',
            language: 'bash',
            code: `forkrail git repos                                # what the app can read
forkrail git connect shop acme/shop               # pushes to the default branch go to production
forkrail git connect shop acme/mono --branch release --root apps/shop
forkrail git connect shop acme/shop --create      # make the project from the repo and deploy it
forkrail git deploy shop                          # deploy the production branch's newest commit now
forkrail git disconnect shop`,
          },
        ],
      },
      {
        id: 'what-a-push-does',
        title: 'What a push does',
        blocks: [
          {
            type: 'list',
            items: [
              'GitHub sends a signed webhook to your dashboard. forkrail fetches that commit’s files and builds them in your builder exactly like `forkrail deploy`, with the project’s environment variables and build cache.',
              'The commit gets a status, `forkrail/<project>`: pending while it builds, then a link to the deployment or to the failed build’s log.',
              'GitHub is told about the deployment itself, which puts **View deployment** on the pull request.',
              'Two pushes to the production branch close together both build. If the older one finishes last, production stays on the newer one.',
              'Pushes from forks aren’t built.',
            ],
          },
        ],
      },
      {
        id: 'branch-urls',
        title: 'Branch URLs and pull request comments',
        blocks: [
          {
            type: 'p',
            text: 'Besides each deployment’s own URL, every branch gets an address that follows its newest ready preview: `<project>-git-<branch>.<your domain>`, with the branch lowercased and anything but letters and digits turned into dashes. `feature/Logs` becomes `shop-git-feature-logs.example.com`. A failed, canceled or skipped build leaves it where it was.',
          },
          {
            type: 'p',
            text: 'Every open pull request gets one comment per connected project, updated as the build goes: building, ready with the branch URL, failed with the step and a link to the log, canceled or skipped.',
          },
          {
            type: 'p',
            text: 'When a branch is deleted, usually after a merge, its previews are removed with their Lambda versions and its branch URL stops answering. Anything that has been production is kept as a rollback target.',
          },
        ],
      },
      {
        id: 'monorepos',
        title: 'Monorepos',
        blocks: [
          {
            type: 'p',
            text: 'Connect one repository to several projects, each with its own root directory (`apps/web`, `services/api`). A push builds all of them.',
          },
          {
            type: 'p',
            text: 'The import form finds your app and fills in its folder and framework. To deploy another one, click **Browse** and choose its folder.',
          },
          {
            type: 'p',
            text: '**Include files outside the root directory in the build** (under the root directory, on the import form and in **Settings → General**) sends the whole repository to the build, so the app can use the workspace’s lockfile and shared packages. It’s on for new projects with a root directory.',
          },
          {
            type: 'list',
            items: [
              'Commands, `vercel.json` and the output directory are still the root directory’s, and only it is published. Its install finds the nearest lockfile, from the root directory up to the repository’s top.',
              'Every `.gitignore` and `.vercelignore` in the repository applies, and dependencies, caches and `.env.local` files stay out. Anything else in the repository, like a committed `.env` or `.npmrc`, can be read by the build.',
              'The build cache keeps the whole workspace’s `node_modules`.',
              'Off, only the root directory is sent.',
            ],
          },
        ],
      },
      {
        id: 'skipping-builds',
        title: 'Pushes that don’t deploy',
        blocks: [
          {
            type: 'p',
            text: 'Two `vercel.json` keys, read from the pushed commit, work as on Vercel:',
          },
          {
            type: 'code',
            title: 'Turn off deploys for some branches',
            language: 'json',
            code: `{
  "git": {
    "deploymentEnabled": { "dependabot/**": false, "wip-*": false }
  }
}`,
          },
          {
            type: 'code',
            title: 'Skip a build when a command exits 0',
            language: 'json',
            code: `{
  "ignoreCommand": "[ \\"$VERCEL_GIT_COMMIT_REF\\" = docs ]"
}`,
          },
          {
            type: 'list',
            items: [
              '`git.deploymentEnabled: false` turns pushes off entirely; an object turns them off per branch pattern (`*` within a path segment, `**` across segments).',
              '`ignoreCommand` runs at the start of a push’s build. Exit 0 skips the build: it’s listed as canceled with the command’s output, and the commit status is a success so required checks don’t block a merge. A build has the commit’s files but not the git history, so `git diff HEAD^ HEAD` can’t be used yet.',
              '`github.autoJobCancelation` (on by default) cancels a branch’s older builds when a newer push arrives. `github.autoAlias: false` builds production deployments without putting them live.',
            ],
          },
        ],
      },
      {
        id: 'deploy-hooks',
        title: 'Deploy hooks',
        blocks: [
          {
            type: 'p',
            text: 'A deploy hook is a secret URL that builds a branch’s newest commit when called, for a CMS that publishes or a scheduled job. Create one under **Settings → Git → Deploy Hooks** or from the CLI. The URL is shown once.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail deploy-hooks create shop "Sanity publish" --branch main   # prints the URL once
forkrail deploy-hooks ls shop
forkrail deploy-hooks rm shop 3f9a0c1b2d4e

curl -X POST "https://dashboard.example.com/api/deploy-hooks/shop/<secret>"
curl -X POST "https://dashboard.example.com/api/deploy-hooks/shop/<secret>?buildCache=false"`,
          },
          {
            type: 'list',
            items: [
              'A project can have 5 hooks, called 60 times an hour in all; beyond that the answer is `429` with `retry-after`.',
              'Calling a hook again for the same commit cancels the build it started before.',
              'Only the secret’s SHA-256 is stored. Anyone with the URL can deploy the branch, so treat it like a password.',
            ],
          },
        ],
      },
      {
        id: 'limits',
        title: 'Limits',
        blocks: [
          {
            type: 'list',
            items: [
              'A commit’s files may be up to 256 MB zipped.',
              'Git submodules and Git LFS files aren’t fetched.',
              'Builds get the commit’s files, never a GitHub token. The app’s private key is readable only by the control function and your AWS administrators.',
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'agents',
    category: 'Deploy',
    title: 'Deploy from coding agents',
    nav: 'Coding agents',
    seoTitle: 'Deploy from Claude Code, Codex and Cursor with MCP',
    summary:
      'Let Claude Code, Codex, Cursor or any agent that speaks MCP deploy the app it works on, read build and runtime logs, set env vars and roll back. It acts as you, with your role and your team’s spend budget.',
    description:
      'Connect coding agents and chat apps to forkrail: the forkrail MCP server, the Claude Code and Codex plugin, Claude and ChatGPT connectors, AGENTS.md, and --json for scripts.',
    sections: [
      {
        id: 'set-up',
        title: 'Set it up',
        blocks: [
          {
            type: 'steps',
            items: [
              {
                title: 'Install the CLI',
                text: 'The agent runs `forkrail mcp`, a server inside the CLI, so the CLI has to be on the machine the agent runs on.',
                code: 'curl -fsSL https://forkrail.com/install | sh',
                language: 'bash',
              },
              {
                title: 'Sign in',
                text: 'Approve the terminal in your browser. You can skip this: the agent’s `login` tool gives you the same link, once you tell it your dashboard’s address.',
                code: 'forkrail login https://dashboard.example.com',
                language: 'bash',
              },
              {
                title: 'Add forkrail to your agent',
                text: 'The plugin adds the MCP server, skills that teach the agent how forkrail deploys, and (in Claude Code) the `/forkrail:deploy`, `/forkrail:status`, `/forkrail:logs` and `/forkrail:rollback` commands.',
              },
            ],
          },
          {
            type: 'code',
            tabs: [
              { label: 'Claude Code', language: 'bash', code: '/plugin marketplace add forkrail/forkrail\n/plugin install forkrail@forkrail' },
              { label: 'Codex', language: 'bash', code: 'codex plugin marketplace add forkrail/forkrail\n# then install "forkrail" from /plugins' },
              { label: 'MCP only', language: 'bash', code: 'claude mcp add forkrail -- forkrail mcp\ncodex mcp add forkrail -- forkrail mcp' },
              { label: 'JSON config', language: 'json', code: '{\n  "mcpServers": {\n    "forkrail": { "command": "forkrail", "args": ["mcp"] }\n  }\n}' },
            ],
          },
          {
            type: 'p',
            text: 'The JSON config works in Cursor, Windsurf, VS Code and other MCP clients. Then ask the agent to deploy: “deploy this as a preview” is enough.',
          },
        ],
      },
      {
        id: 'chat-apps',
        title: 'Chat apps: Claude and ChatGPT',
        blocks: [
          {
            type: 'p',
            text: 'Chat apps have no terminal to run the CLI in. They connect to your dashboard’s own MCP server instead, and you approve them in your browser like a terminal.',
          },
          {
            type: 'steps',
            items: [
              {
                title: 'Add the connector',
                text: 'In Claude (claude.ai or the desktop app) or ChatGPT, add a custom connector with your dashboard’s address and `/mcp`. **Settings → Agents & CLI** has it ready to copy.',
                code: 'https://dashboard.example.com/mcp',
                language: 'text',
              },
              {
                title: 'Approve it',
                text: 'The app opens your dashboard, which shows who is asking and where the answer goes. Approve only what you started yourself. The app then acts as you, with your role; for an owner, with a member’s.',
              },
              {
                title: 'Ask it to deploy',
                text: 'A chat has no folder, so it sends the files with `deploy_files` (at most 3 MB in all) or starts from a template with `deploy_template`: a preview unless you ask for production. For a bigger project, deploy from your terminal.',
              },
            ],
          },
          {
            type: 'code',
            tabs: [
              { label: 'Claude Code', language: 'bash', code: 'claude mcp add --transport http forkrail https://dashboard.example.com/mcp' },
              { label: 'JSON config', language: 'json', code: '{\n  "mcpServers": {\n    "forkrail": { "url": "https://dashboard.example.com/mcp" }\n  }\n}' },
            ],
          },
          {
            type: 'p',
            text: 'Coding agents can use it too, without the CLI. They deploy files they send, not a folder, so `forkrail mcp` stays the better fit on your own machine.',
          },
          {
            type: 'list',
            items: [
              '**Disconnect an app** under **Account** or **Settings → Agents & CLI**. It stops working at once. An app unused for 90 days is disconnected by itself.',
              '**A role change counts right away.** Someone removed from the team loses their connected apps too.',
              '**Every change an app makes** is kept in the audit trail, with the app’s name.',
            ],
          },
        ],
      },
      {
        id: 'what-it-can-do',
        title: 'What an agent can do',
        blocks: [
          {
            type: 'table',
            headers: ['Tool', 'Does'],
            rows: [
              ['`deploy`', 'Upload a folder and build it: a preview, or production with `production: true`. Waits about 50 seconds, then answers how the build stands.'],
              ['`get_deployment`', 'A deployment’s status and URLs. `wait_seconds` waits for a build to end; a failed one comes with its last log lines.'],
              ['`get_build_logs`', 'A deployment’s build log, the last lines or all of it.'],
              ['`get_runtime_logs`', 'Requests and what the app printed: by time, status, path, text or request ID.'],
              ['`list_projects`, `list_deployments`', 'The team’s projects, and a project’s deployments.'],
              ['`promote`, `rollback`, `redeploy`, `cancel_deployment`', 'Make a deployment production, put the previous production back, build one again, or stop a build. Redeploying production needs `production: true`.'],
              ['`list_env`, `set_env`, `remove_env`', 'Env vars per environment. Values are never read back.'],
              ['`list_domains`, `get_domain`, `add_domain`', 'Domains and the DNS records they need.'],
              ['`list_databases`, `create_database`, `connect_database`', 'Databases at the providers you linked under **Settings → Integrations**. Connecting one writes its env vars into the project; the agent never sees them.'],
              ['`list_storage`, `create_files_store`, `connect_files_store`', 'Files stores, for `@vercel/blob`.'],
              ['`create_edge_config`, `set_edge_config_items`, `connect_edge_config`', 'Edge Configs, for `@vercel/edge-config`. A changed item is live within seconds.'],
              ['`get_spend`', 'The team’s spend budget and paused projects.'],
              ['`get_firewall`, `list_drains`', 'A project’s [firewall](/docs/firewall) and [log drains](/docs/drains). The CLI’s server can also set the default rules and change drains.'],
              ['`list_queue_topics`, `get_queue_topic`, `resend_queue_messages`', 'A project’s [queues](/docs/queues), and the messages given up on.'],
              ['`list_workflow_runs`, `get_workflow_run`, `cancel_workflow_run`, `rerun_workflow_run`', '[Workflow](/docs/queues#workflows) runs, step by step.'],
              ['`whoami`, `login`', 'Who the agent acts as; sign in with a link you open.'],
              ['`deploy_files`, `deploy_template`', 'For chat apps (above): deploy files the app sends, or start from a template.'],
              ['`read_docs`', 'These docs as Markdown, so the agent can check a setting before it guesses.'],
            ],
          },
          {
            type: 'p',
            text: 'A deploy uploads what a `git clone` of the folder would hold: files your `.gitignore` and `.vercelignore` leave out stay home, and so do `node_modules`, `.git`, build output and `.env.local`. The build installs dependencies itself.',
          },
        ],
      },
      {
        id: 'limits',
        title: 'What an agent can’t do',
        blocks: [
          {
            type: 'list',
            items: [
              '**More than you.** It signs in as you and has your [role](/docs/team-and-sign-in#roles): with the Developer role it can deploy previews but nothing that touches production; with Viewer it can only look.',
              '**Raise a budget.** It can read the team’s [spend budget](/docs/spend-budgets) with `get_spend`, but not change it. A project paused by the budget stays paused until an owner acts.',
              '**See your token.** The login lives in the CLI’s own file, never in the conversation. Sign a terminal out under **Account** in the dashboard, or with `forkrail logout`. A chat app gets a token of its own, which works only on `/mcp` and ends when you disconnect it.',
            ],
          },
          {
            type: 'callout',
            tone: 'tip',
            title: 'Previews first',
            body: 'The plugin’s skills tell agents to deploy a preview unless you ask for production, and to give you its URL. Production is one `promote` away once you’ve looked at it.',
          },
        ],
      },
      {
        id: 'agents-md',
        title: 'Tell the project’s agents how it deploys',
        blocks: [
          {
            type: 'p',
            text: 'Run this in the project’s folder. It writes a short section into `AGENTS.md` (read by Codex, Cursor, Copilot and others) with the project’s name, previews first, the tools and the commands, and makes `CLAUDE.md` import it for Claude Code. Every agent session then deploys to the same project.',
          },
          { type: 'code', language: 'bash', code: 'forkrail agent init --project my-shop' },
          {
            type: 'p',
            text: 'The section sits between a `forkrail:start` and a `forkrail:end` comment. Running it again replaces only that part; the rest of the file stays as you wrote it.',
          },
        ],
      },
      {
        id: 'json',
        title: 'Scripts: --json',
        blocks: [
          {
            type: 'p',
            text: 'Without MCP, the CLI answers in JSON: one document on stdout, progress on stderr. A failure is `{"status": "error", "reason", "message", "user_action_required"}` with exit code 1; when `user_action_required` is true, a person has to do something (sign in, say).',
          },
          {
            type: 'code',
            language: 'bash',
            code: 'forkrail --json deploy . --no-wait     # answers the id\nforkrail --json inspect ID --wait 300  # waits for the build\nforkrail --json inspect ID --logs      # the build log\nforkrail --json logs my-shop           # requests, app output\nforkrail --json rollback my-shop',
          },
          {
            type: 'p',
            text: '`--json` works for `whoami`, `ls`, `inspect`, `deploy`, `redeploy`, `promote`, `rollback`, `cancel`, `env ls`, `logs` and `agent init`, through a login. In CI, set `FORKRAIL_TOKEN` and `FORKRAIL_API` instead of signing in.',
          },
        ],
      },
      {
        id: 'docs-for-agents',
        title: 'Docs for agents',
        blocks: [
          {
            type: 'p',
            text: 'Every docs page is Markdown at its address plus `.md` (this one is [/docs/agents.md](https://forkrail.com/docs/agents.md)). [/llms.txt](https://forkrail.com/llms.txt) lists them all and [/llms-full.txt](https://forkrail.com/llms-full.txt) is the whole site in one file. The `read_docs` tool reads the same pages.',
          },
        ],
      },
    ],
  },
  {
    slug: 'deployments-and-rollbacks',
    category: 'Deploy',
    title: 'Deployments, promote and rollback',
    nav: 'Deployments and rollbacks',
    seoTitle: 'Deployments, promote and instant rollback',
    summary:
      'Every deployment is immutable and keeps its own URL. Production can move to any of them in seconds: forward with Promote, back with Instant Rollback.',
    description:
      'How forkrail deployments work: immutable URLs, promote, redeploy and instant rollback, warm-up before going live, staged releases, retention and restores.',
    sections: [
      {
        id: 'urls',
        title: 'Deployment URLs',
        blocks: [
          {
            type: 'table',
            headers: ['URL', 'What it serves'],
            rows: [
              ['`<project>-<id>.<domain>`', 'One deployment, forever (while it’s kept).'],
              ['`<project>-git-<branch>.<domain>`', 'The newest ready preview of a branch.'],
              ['`<project>.<domain>` and custom domains', 'Production.'],
            ],
          },
          {
            type: 'p',
            text: 'Each deployment is a published Lambda function version with its own files and routing rules, so it costs nothing while nobody opens it, and moving production between deployments never needs a rebuild.',
          },
        ],
      },
      {
        id: 'promote-rollback-redeploy',
        title: 'Promote, rollback or redeploy',
        blocks: [
          {
            type: 'table',
            headers: ['Action', 'Use it to', 'What happens'],
            rows: [
              ['**Instant rollback**', 'Undo a bad release', 'Production moves back to an earlier production deployment exactly as it was: code, environment variables and settings. Live in about five seconds.'],
              ['**Promote**', 'Put a deployment live', 'A production deployment goes live instantly. A preview whose environment variables differ from production’s is published again with production’s first.'],
              ['**Redeploy**', 'Pick up changed env vars or settings', 'A new deployment with the project’s current environment variables and settings, rebuilt from its source.'],
            ],
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail ls my-app                      # deployments, newest first
forkrail rollback my-app                # back to the previous production deployment
forkrail rollback my-app --to <id>      # back to a given one
forkrail promote <id>                   # make a deployment production
forkrail redeploy <id>                  # rebuild with today's env vars and settings
forkrail redeploy <id> --prod           # ...as a production deployment`,
          },
          {
            type: 'callout',
            tone: 'note',
            title: 'Promoting a preview',
            body: 'A deployment keeps the environment variables it was built with. `forkrail promote` refuses a preview whose preview variables differ from production’s and names the variables (never their values). Use `forkrail redeploy <id> --prod`, which is what the dashboard’s Promote does in that case, or pass `--allow-preview-env` if you mean it. Next.js deployments are always rebuilt, since Next bakes variables into its build.',
          },
        ],
      },
      {
        id: 'warm-up',
        title: 'Warm before it goes live',
        blocks: [
          {
            type: 'p',
            text: 'A new deployment has no running environments yet. Before production moves to it (a production deploy, a promote or a rollback), forkrail starts three environments in every region it runs in and lets your app start in each, without sending it a request (five with concurrent compute off). The first visitors then wait milliseconds instead of a cold start:',
          },
          {
            type: 'code',
            language: 'text',
            code: '==> warm-up in us-east-1: 3 of 3 environments ready in 1.6 s (3 new, the app started in 739 ms)',
          },
          {
            type: 'p',
            text: 'A warm-up never holds production back: if the app doesn’t start, the log warns and production moves anyway. A rollback moves production at once and warms meanwhile. To keep environments ready around the clock, see [keep warm](/docs/functions#keep-warm).',
          },
        ],
      },
      {
        id: 'staged',
        title: 'Staged production deployments',
        blocks: [
          {
            type: 'p',
            text: 'Normally a production deployment goes live as soon as it’s ready. Turn off **Auto-assign custom domains** (Settings → Deployments) and every production deployment waits instead: it’s built with production’s variables, answers on its own URL for you to check, and goes live when you promote it.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail project my-app --auto-assign-domains false   # true or default turns it back on
forkrail deploy --prod                                # staged: production is unchanged
forkrail promote <id>                                 # live in seconds, no rebuild

# Stage one deployment, whatever the setting
forkrail deploy --prod --skip-domain`,
          },
          {
            type: 'p',
            text: 'Staged deployments are marked **Staged** in the deployments list, with a Promote button. Pushes to the production branch, redeploys and deploy hooks follow the setting too.',
          },
        ],
      },
      {
        id: 'retention',
        title: 'How long deployments are kept',
        blocks: [
          {
            type: 'p',
            text: 'Like Vercel’s Deployment Retention, each kind of deployment has a period: **canceled**, **errored**, **preview** and **production**, 30 days each unless you change it (from `1d` up to ten years, or `unlimited`). Set the install’s default under Team Settings → Deployments, and a project’s own under its Settings → Deployments.',
          },
          {
            type: 'p',
            text: 'Some deployments are kept whatever their age: production, the project’s 10 newest, its 20 newest ready production deployments and 20 newest ready previews, the last 5 that served production (rollback targets), anything still building, the newest preview of every branch that still exists, and anything a domain points at.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail retention --project my-app              # what the policy does with each deployment, and why
forkrail retention set --project my-app --preview 7d --production 1y --dry-run
forkrail retention set --production 1y            # the install's default
forkrail retention sweep --project my-app         # list what a run would delete; --yes to run it`,
          },
          {
            type: 'h3',
            id: 'delete-and-restore',
            text: 'Delete and restore',
          },
          {
            type: 'p',
            text: 'Deleting is in two steps, as on Vercel. A deleted deployment stops answering at once and moves to the project’s **Recently deleted** list with everything still stored. Restore it within 30 days and it comes back exactly as it was, at its own URL. After that it’s deleted for good.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail rm <id>                      # delete a deployment that isn't production
forkrail restore <id>                 # bring it back
forkrail rm --project my-app          # delete a whole project (asks for the name)`,
          },
          {
            type: 'p',
            text: 'Deleting a project removes everything of it: its deployments, functions in every region, files, schedules, environment variables and domains. Request logs already written are kept.',
          },
        ],
      },
    ],
  },
  {
    slug: 'frameworks',
    category: 'Deploy',
    title: 'Frameworks',
    seoTitle: 'Frameworks: SvelteKit, Astro, Nuxt, Next.js',
    summary:
      'Websites build through each framework’s own Vercel adapter, with no change to your code or config. Static sites need no server at all.',
    description:
      'Deploy SvelteKit, Astro, Nuxt, TanStack Start, React Router, Remix, Next.js, Vite and static sites on forkrail: what each needs and which features work.',
    sections: [
      {
        id: 'support',
        title: 'Supported frameworks',
        blocks: [
          {
            type: 'p',
            text: 'Run `forkrail deploy` in the project. forkrail finds the framework in `package.json` (or `vercel.json`’s `framework`, or the project’s setting), installs dependencies with your lockfile’s package manager, and runs the build with Vercel’s build variables. A framework with a server writes Vercel’s Build Output (`.vercel/output`) through its own adapter, and forkrail deploys that.',
          },
          {
            type: 'table',
            headers: ['Framework', 'Status', 'What the project needs'],
            rows: [
              ['SvelteKit', 'Production ready', '`@sveltejs/adapter-vercel` or `adapter-auto`. With `adapter-static` it’s a static site.'],
              ['Astro', 'Production ready', '`@astrojs/vercel` for a server; nothing for a static site.'],
              ['Nuxt, Nitro, Vite + Nitro', 'Production ready', 'Nothing: Nitro picks its `vercel` preset.'],
              ['TanStack Start', 'Production ready', 'Nitro’s Vite plugin (`nitro()` in `vite.config`).'],
              ['React Router 7+', 'Production ready', 'Vite; `vercelPreset()` from `@vercel/react-router` for a function per route config.'],
              ['Remix 2', 'Production ready', 'Vite; `vercelPreset()` from `@vercel/remix`.'],
              ['Vite, CRA, Vue CLI, Angular, Docusaurus, VitePress, Eleventy, Gatsby, Hugo', 'Production ready', 'Nothing: deployed as a static site.'],
              ['Next.js 13.5 to 16', 'Production ready', 'Nothing: no adapter, no change to `next.config`.'],
            ],
          },
        ],
      },
      {
        id: 'features',
        title: 'What works with each',
        blocks: [
          {
            type: 'table',
            headers: ['Framework', 'SSR', 'Streaming', 'ISR', 'Images', 'Middleware', 'Skew protection', 'Crons'],
            rows: [
              ['SvelteKit', 'Yes', 'Yes', '`config.isr`', 'Adapter `images`', 'Yes', 'Yes', '`vercel.json`'],
              ['Astro', 'Yes', 'Yes', 'Adapter `isr`', '`imageService`', 'Yes', 'Yes', '`vercel.json`'],
              ['Nuxt', 'Yes', 'Whole pages, as on Vercel', '`isr` route rules', 'Nuxt Image', 'Yes', 'Yes', '`vercel.json`'],
              ['TanStack Start, Nitro', 'Yes', 'Yes', '`isr` route rules', '`vercel.json`', 'Yes', 'Yes', '`scheduledTasks`, `vercel.json`'],
              ['React Router', 'Yes', 'Yes', 'No, as on Vercel', '`vercel.json`', 'Yes', 'Yes', '`vercel.json`'],
              ['Remix 2', 'Yes', 'Yes', 'No, as on Vercel', '`vercel.json`', 'Yes', 'No, as on Vercel', '`vercel.json`'],
              ['Static sites', 'n/a', 'n/a', 'n/a', '`vercel.json`', 'Yes', 'n/a', 'n/a'],
              ['Next.js', 'Yes', 'Yes', 'Its own, shared cache', 'Its own optimizer', 'Yes', 'Yes', '`vercel.json`'],
            ],
          },
          {
            type: 'list',
            items: [
              '**Images** is Image Optimization (`/_vercel/image`). See [Image Optimization](/docs/image-optimization).',
              '**Middleware** is the project’s `middleware.ts` or `vercel.json` `proxy`. See [Routing Middleware](/docs/middleware).',
              '**ISR** pages are kept by the router and shared by every worker. See [Caching and ISR](/docs/caching).',
              'A deployment’s functions all run in **one Lambda function** at the largest memory any of them asks for, where Vercel runs each on its own. One route asking for 1,024 MB makes every route 1,024 MB.',
            ],
          },
        ],
      },
      {
        id: 'svelte-astro',
        title: 'SvelteKit and Astro',
        blocks: [
          {
            type: 'p',
            text: 'Form actions, hooks, `$env`, Astro actions, server islands and redirects work as on Vercel. `getClientAddress()` and `Astro.clientAddress` return the visitor’s real address. Astro’s sessions need a driver you name, on Vercel too. Astro’s `edgeMiddleware` runs on Node, as every Edge function does here.',
          },
        ],
      },
      {
        id: 'nitro',
        title: 'Nuxt, Nitro and TanStack Start',
        blocks: [
          {
            type: 'list',
            items: [
              'Route rules are answered by the router before the function wakes: `redirect`, `headers`, `proxy`, `isr` and Nuxt’s `swr`.',
              'Static files are served before the function with Nitro’s cache headers (a year, `immutable`, for hashed assets).',
              'Nitro 3’s `scheduledTasks` become cron jobs, as on Vercel. Nitro 2’s (Nuxt 4) don’t; use `crons` in `vercel.json`.',
              'A project that pins the `node-server` preset runs as one server, and the build warns that route rules and ISR then run inside it. Remove the pin to get Vercel’s behavior.',
            ],
          },
        ],
      },
      {
        id: 'react-router-remix',
        title: 'React Router and Remix',
        blocks: [
          {
            type: 'p',
            text: 'With `vercelPreset()`, routes whose `config` (`memory`, `maxDuration`) differ get their own function bundle; without it one function serves every route. SPA mode (`ssr: false`) is a static site. pnpm and Yarn projects install into a flat `node_modules`. Routes on the Edge runtime are refused: remove `runtime: "edge"` to run them on Node.',
          },
        ],
      },
      {
        id: 'nextjs',
        title: 'Next.js',
        blocks: [
          {
            type: 'p',
            text: 'Next.js 13.5 to 16 (App Router and Pages Router) builds and deploys with nothing added to your project. forkrail is tested with Next.js’s own deployment test suite, the one Next.js runs against Vercel.',
          },
          {
            type: 'list',
            items: [
              'On Next.js 16.4 and 16.5 forkrail calls the build’s route handlers directly, as Vercel does: a smaller package and a faster start. Other versions run Next’s own standalone server. Your `package.json` and `next.config` aren’t changed.',
              'Next’s caches (pages, route handlers, `fetch`, `unstable_cache`, `\'use cache\'`) live in the router, so a page regenerated by one worker is served by all, and `revalidatePath` / `revalidateTag` reach every worker.',
              'Prerendered pages are served by the router from its cache (`x-vercel-cache: HIT`), static files from `/_next/static/` with a one-year immutable cache, and `/_next/image` by the install’s image function.',
              'Partial prerendering (Cache Components): the page’s static shell goes out first and the rest streams in. On 16.4 and 16.5 the router sends the shells the build made at once, before the function starts.',
              'Middleware runs first: requests your middleware may match always go to Next.',
              '`output: \'export\'` deploys as a static site with no function.',
              'Refused: Next before 13.5, Yarn Plug’n’Play, and servers over 250 MB unzipped.',
            ],
          },
        ],
      },
      {
        id: 'static-sites',
        title: 'Static sites',
        blocks: [
          {
            type: 'p',
            text: 'A site with no server deploys as files alone: no function, nothing to start, nothing billed but storage and transfer. The router serves every file from S3 in its own region and keeps the busiest in memory.',
          },
          {
            type: 'list',
            items: [
              'A framework’s build output is found automatically: `dist`, `build`, `_site`, `public`, `docs/.vitepress/dist` or Angular’s `dist/<project>/browser`. `outputDirectory` names another.',
              'Without a framework, `public/` is served if there is one, else the folder itself (without hidden files, `node_modules`, `README.md`, `package.json` and lockfiles).',
              '`/docs` and `/docs/` both serve `docs/index.html`. A missing path gets your `404.html` with status 404.',
              'Files are revalidated on every visit (`max-age=0` and a 304) unless your `headers` say otherwise; hashed assets of known frameworks are cached for a year.',
              'A single-page app built with Vite needs a rewrite to `index.html`, as on Vercel: `{ "source": "/(.*)", "destination": "/index.html" }`.',
            ],
          },
        ],
      },
      {
        id: 'static-from-ci',
        title: 'A static site built in CI',
        blocks: [
          {
            type: 'p',
            text: 'If your CI job already built the site into `dist/`, deploy only the finished files: copy them into a new folder as `public/`, next to a `vercel.json` with `"framework": null`. With no install or build command, the files are served as they are.',
          },
          {
            type: 'code',
            title: '.github/workflows/deploy.yml',
            language: 'text',
            code: `- run: curl -fsSL https://forkrail.com/install | sh
- run: |
    set -eu
    stage=$(mktemp -d)
    mkdir "$stage/public"
    cp -R dist/. "$stage/public/"
    printf '%s\\n' '{"framework":null}' > "$stage/vercel.json"
    forkrail deploy "$stage" --project example-site
  env:
    FORKRAIL_TOKEN: \${{ secrets.FORKRAIL_TOKEN }}
    FORKRAIL_API: https://dashboard.example.com`,
          },
          {
            type: 'list',
            items: [
              '**The token:** run `forkrail login` once on your own machine and pick the team. Save the `token` from `~/.config/forkrail/auth.json` as the `FORKRAIL_TOKEN` secret. [In CI](/docs/team-and-sign-in#ci-tokens) has more.',
              'This makes a preview. Add `--prod` to deploy to production.',
              'Everything in `dist/` becomes public: check it holds nothing else.',
              'Headers, redirects and `cleanUrls` go in the same `vercel.json`.',
              'Your checkout’s `.gitignore` and `.vercelignore` stay behind, so a rule that ignores `dist/` can’t drop the site from the upload.',
              'Then open the URL it prints and check `/`, a stylesheet, a nested page (`public/docs/index.html` answers `/docs` and `/docs/`) and a missing path, which answers 404 with your `404.html`.',
            ],
          },
        ],
      },
      {
        id: 'not-supported',
        title: 'Not supported yet',
        blocks: [
          {
            type: 'p',
            text: 'These are refused by name, so a build stops rather than deploy something that behaves differently:',
          },
          {
            type: 'list',
            items: [
              'Astro with a non-Vercel adapter, SvelteKit without Vercel’s or the static adapter, TanStack Start without Nitro, other Nitro presets.',
              'Remix’s classic compiler (without Vite), React Router without a `vite.config`.',
              'Jekyll and Middleman (the builder has no Ruby) and Zola (no arm64 build for the builder’s Linux).',
              'In a Build Output: `services`, Python functions, more than 250 MB of functions, and routes with `locale`.',
            ],
          },
          {
            type: 'p',
            text: 'Not yet compared with Vercel, so not claimed: SolidStart, Analog, Qwik City, Gatsby SSR/DSG pages, Mastra and RedwoodJS.',
          },
        ],
      },
    ],
  },
  {
    slug: 'languages',
    category: 'Deploy',
    title: 'Python, Node.js, Go and Rust',
    nav: 'APIs and languages',
    seoTitle: 'Deploy Python, Node.js, Go and Rust APIs',
    summary:
      'APIs deploy with no configuration, the way Vercel finds them: forkrail detects the framework, the entry file and the language version from your project.',
    description:
      'Deploy FastAPI, Flask, Django, Express, Hono, Fastify, NestJS, Go and Rust APIs on forkrail: entry files, language versions, api/ functions and handler shapes.',
    sections: [
      {
        id: 'python',
        title: 'Python',
        blocks: [
          {
            type: 'p',
            text: 'FastAPI, Flask, Django, FastHTML, or any ASGI or WSGI app.',
          },
          {
            type: 'list',
            items: [
              '**Entry:** the first of `app.py`, `index.py`, `server.py`, `main.py`, `wsgi.py`, `asgi.py` (at the top, then in `src/`, `app/` and `api/`) that defines `app`, `application` or `handler`. Or set `[tool.vercel] entrypoint = "module:app"` in `pyproject.toml`. Django’s comes from `manage.py`.',
              '**Dependencies:** `pyproject.toml` (pinned by `uv.lock`), `Pipfile.lock`, `Pipfile` or `requirements.txt`.',
              '**Version:** `.python-version`, else `requires-python`, else `Pipfile.lock`. Lambda runs 3.12, 3.13 and 3.14; a project that names none runs 3.13.',
              'WSGI apps (Flask, Django) run in 10 threads; ASGI apps run `async` routes on their event loop.',
              'Django: `collectstatic` runs at build time when `STATIC_ROOT` is set, and the router serves the files. Add your hosts to `ALLOWED_HOSTS`.',
            ],
          },
          {
            type: 'code',
            title: 'api/main.py',
            language: 'ts',
            code: `from fastapi import FastAPI

app = FastAPI()

@app.get("/api/hello")
def hello():
    return {"hello": "world"}`,
          },
        ],
      },
      {
        id: 'node',
        title: 'Node.js',
        blocks: [
          {
            type: 'p',
            text: 'Express, Hono, Fastify, Koa, NestJS, Elysia, H3, or any `server.*` file.',
          },
          {
            type: 'list',
            items: [
              '**Entry:** the first of `app`, `index`, `server`, `src/app`, `src/index`, `src/server` (NestJS: `src/main`) with a `.js`, `.mjs`, `.cjs`, `.ts`, `.mts` or `.cts` extension that imports the framework, else `package.json`’s `main`.',
              'The app may listen on `PORT` or export itself (`export default app`); both work, as on Vercel.',
              '**Version:** `engines.node`. Lambda runs Node 24 (the default) and 22.',
              'Dependencies install with the project’s package manager, and its `vercel-build` or `build` script runs. TypeScript is bundled with esbuild.',
            ],
          },
          {
            type: 'code',
            title: 'server.ts',
            language: 'ts',
            code: `import { Hono } from 'hono'

const app = new Hono()
app.get('/', (c) => c.json({ ok: true }))

export default app`,
          },
        ],
      },
      {
        id: 'api-folder',
        title: 'Functions in api/',
        blocks: [
          {
            type: 'p',
            text: 'Vercel’s zero-config functions work the same way: every file in `api/` is a function, served at its path without the extension.',
          },
          {
            type: 'list',
            items: [
              '`api/hello.ts` answers `/api/hello`; `api/index.ts` answers `/api`; `api/users/[id].ts` answers `/api/users/<id>` with `id` in the query.',
              'Node handlers take both of Vercel’s shapes: `export default function handler(req, res)` with `req.query`, `req.body`, `res.json()` and friends, or Web handlers like `export function GET(request)` returning a `Response`.',
              'Python files that define `app` (ASGI or WSGI) or a `handler` class are functions; other `.py` files are modules.',
              'Files and folders starting with `_` or `.` aren’t functions.',
              'Every function in a project runs on one language’s runtime. Node and Python functions in the same project, or functions beside a server, are refused for now.',
            ],
          },
          {
            type: 'code',
            title: 'api/hello.ts',
            language: 'ts',
            code: `export function GET(request: Request) {
  return Response.json({ hello: new URL(request.url).searchParams.get('name') ?? 'world' })
}`,
          },
        ],
      },
      {
        id: 'go-rust',
        title: 'Go and Rust',
        blocks: [
          {
            type: 'list',
            items: [
              '**Vercel’s layout:** each file in `api/` is a function. Go files export one `func(http.ResponseWriter, *http.Request)`. Rust files are `[[bin]]` targets written with the `vercel_runtime` crate, unchanged.',
              '**A web server:** a Go `main` package (`main.go`, `cmd/api/main.go`, `cmd/server/main.go`) or a Rust binary (axum, actix) that listens on `PORT`.',
              'Go builds with `CGO_ENABLED=0`; the `go` line of `go.mod` picks the toolchain. Rust builds with `cargo zigbuild --release` for Amazon Linux 2023.',
              'Both run on Lambda’s `provided.al2023` runtime on arm64, and their module and target caches are kept between builds.',
            ],
          },
        ],
      },
      {
        id: 'framework-preset',
        title: 'Choosing the preset yourself',
        blocks: [
          {
            type: 'p',
            text: 'Detection is automatic. To override it, set the preset under Settings → Build, with `forkrail project NAME --framework SLUG` (Vercel’s names: `flask`, `django`, `express`, `hono`, `go`, `rust`, `vite` and so on), or with `framework` in `vercel.json`, which wins.',
          },
        ],
      },
    ],
  },
  {
    slug: 'environment-variables',
    category: 'Deploy',
    title: 'Environment variables',
    seoTitle: 'Environment variables and secrets',
    summary:
      'Variables per environment and per branch, encrypted with a KMS key in your own AWS account. Production and preview values are never shown again once saved.',
    description:
      'Manage forkrail environment variables: production, preview and development values, branch overrides, env pull to .env.local, system variables and encryption.',
    sections: [
      {
        id: 'environments',
        title: 'Three environments',
        blocks: [
          {
            type: 'table',
            headers: ['Environment', 'Used by', 'Values readable?'],
            rows: [
              ['Production', 'Production deployments', 'No: write-only, never shown or printed again'],
              ['Preview', 'Every other deployment (with optional per-branch values)', 'No: write-only'],
              ['Development', 'Your own machine, through `forkrail env pull` or `env run`', 'Yes, for developers and above'],
            ],
          },
          {
            type: 'p',
            text: 'Changes apply to the next deploy or redeploy, never to deployments that already exist. That’s what [Redeploy](/docs/deployments-and-rollbacks#promote-rollback-redeploy) is for.',
          },
        ],
      },
      {
        id: 'add',
        title: 'Add and remove variables',
        blocks: [
          {
            type: 'p',
            text: 'In the dashboard, open the project’s **Environment variables** page. You can paste a whole `.env` file into the key field to fill in many at once. From the CLI, values come from stdin or a prompt and are never printed:',
          },
          {
            type: 'code',
            language: 'bash',
            code: `# Production and previews (the default without --target)
forkrail env add my-app DATABASE_URL

# One environment, from stdin
printf '%s' "$STRIPE_KEY" | forkrail env add my-app STRIPE_SECRET_KEY --target production

# Several at once
forkrail env add my-app API_URL --target preview,development

forkrail env ls my-app                  # names only
forkrail env rm my-app API_URL --target preview`,
          },
          {
            type: 'p',
            text: '`--target` (also `-e` or `--environment`) takes `production`, `preview`, `development`, or several comma-separated.',
          },
        ],
      },
      {
        id: 'branches',
        title: 'Values for one branch',
        blocks: [
          {
            type: 'p',
            text: 'A preview variable can be set for one Git branch, as on Vercel. That branch’s previews get its value instead of the preview value of the same name, and every other preview variable as usual.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail env add my-app API_URL --git-branch feature/checkout
forkrail env rm my-app API_URL --git-branch feature/checkout`,
          },
          {
            type: 'p',
            text: 'The branch is the one a deployment was made from: a push’s branch, or the branch checked out when you ran `forkrail deploy`. Production deployments never get branch values.',
          },
        ],
      },
      {
        id: 'local',
        title: 'Local development',
        blocks: [
          {
            type: 'code',
            language: 'bash',
            code: `forkrail env pull                               # Development values into .env.local
forkrail env pull .env --environment preview    # another file and environment
forkrail env run -- npm run dev                 # run a command with the values, no file written`,
          },
          {
            type: 'p',
            text: 'An existing file is merged after you confirm (`--yes` in scripts). A new file is readable only by you, and the CLI warns when git doesn’t ignore it. Production and preview values can’t be read back, so they’re written empty for you to fill in.',
          },
        ],
      },
      {
        id: 'system-variables',
        title: 'System variables',
        blocks: [
          {
            type: 'p',
            text: 'Every deployment is told about itself, under Vercel’s names, so code moved from Vercel finds what it expects:',
          },
          {
            type: 'table',
            headers: ['Variable', 'Value'],
            rows: [
              ['`VERCEL`', '`1`'],
              ['`VERCEL_ENV`, `VERCEL_TARGET_ENV`', '`production` or `preview`'],
              ['`VERCEL_URL`', 'The deployment’s own host'],
              ['`VERCEL_BRANCH_URL`', 'The branch URL of a branch preview'],
              ['`VERCEL_PROJECT_PRODUCTION_URL`', 'The production host'],
              ['`VERCEL_REGION`', 'Where it runs, as Vercel names it (`iad1`, `fra1`…)'],
              ['`VERCEL_DEPLOYMENT_ID`, `VERCEL_PROJECT_ID`, `VERCEL_PROJECT_NAME`', 'The deployment’s id and the project’s name'],
              ['`VERCEL_GIT_COMMIT_SHA`, `_REF`, `_MESSAGE`, `_AUTHOR_NAME`, `_REPO_OWNER`, `_REPO_SLUG`, `_PULL_REQUEST_ID`', 'The commit, for deployments made from Git'],
              ['`FORKRAIL_ENV`, `FORKRAIL_URL`, `FORKRAIL_REGION` (AWS name), `FORKRAIL_DEPLOYMENT_ID`, `FORKRAIL_PROJECT_NAME`', 'forkrail’s own names for the main ones'],
            ],
          },
          {
            type: 'p',
            text: 'Builds get the same, plus `CI=1` and `VERCEL_GIT_PREVIOUS_SHA`. Node apps run with `NODE_ENV=production`, previews too, as on Vercel. A variable you set yourself wins over a system variable of the same name. `VERCEL_OIDC_TOKEN` isn’t set; give the project an [IAM role](/docs/functions#iam-role) instead.',
          },
        ],
      },
      {
        id: 'rules',
        title: 'Names and limits',
        blocks: [
          {
            type: 'list',
            items: [
              'Names are letters, digits and `_`, not starting with a digit.',
              'Reserved: `AWS_LAMBDA_*`, `FORKRAIL_*`, `PATH`, `HOME`, `TEMP`, `TZ`, `PYTHONPATH` and a few of Lambda’s own. You may set the AWS SDK’s `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN` and `AWS_REGION`, as Vercel allows.',
              'Six `FORKRAIL_*` names are switches you can set, and they apply from the next deployment. To turn a faster start off: `FORKRAIL_CODE_CACHE=0`, `FORKRAIL_MODULE_PACK=0`, `FORKRAIL_PRIME=0`. To keep files we leave out of a package because apps rarely read them: `FORKRAIL_NEXT_IMAGE_LIBRARY=1` (Next.js: the `sharp` image library and copies of your images) and `FORKRAIL_WHOLE_PACKAGES=1` (Node APIs: type files, source maps and readmes of npm packages). `FORKRAIL_PRIME_PATHS=/,/pricing` renders those Next.js pages while an instance starts.',
              'Up to **64 KB per environment**, names and values together, as on Vercel. One value can take all of it.',
            ],
          },
          {
            type: 'p',
            text: 'Lambda’s own environment holds only 4 KB. When a deployment’s variables don’t fit, forkrail seals them in an encrypted (AES-256-GCM) file with a key made for that deployment, and your app reads them as usual. Nothing changes for your code.',
          },
        ],
      },
      {
        id: 'security',
        title: 'Where values are kept',
        blocks: [
          {
            type: 'p',
            text: 'Each value is an AWS SSM SecureString parameter, encrypted with forkrail’s own KMS key in your account. Only identities you allow to decrypt with that key can read a value: the control function and your administrators. The routers, the dashboard and your apps can’t. Values are masked in build logs. The key costs $1 a month; the parameters are free.',
          },
          {
            type: 'p',
            text: 'Who can change what: developers change preview and development variables; members and owners change production’s too; viewers see names only. See [Team and roles](/docs/team-and-sign-in).',
          },
        ],
      },
    ],
  },
  {
    slug: 'domains',
    category: 'Deploy',
    title: 'Domains',
    seoTitle: 'Custom domains and automatic HTTPS',
    summary:
      'Serve production on your own domain, apex or wildcard, with a Let’s Encrypt certificate the router gets and renews by itself. Domains can also follow a branch or redirect.',
    description:
      'Add custom domains to forkrail: DNS for subdomains and apex domains, automatic Let’s Encrypt HTTPS, wildcards, www redirects and moving without downtime.',
    sections: [
      {
        id: 'add',
        title: 'Add a domain',
        blocks: [
          {
            type: 'p',
            text: 'Open the project’s **Domains** page, or use the CLI. `add` prints the DNS records the domain needs.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail domains add shop.example.com storefront                 # a subdomain
forkrail domains add example.com storefront                      # the apex
forkrail domains add '*.example.com' storefront                  # a wildcard
forkrail domains add www.example.com storefront --redirect example.com --status 308
forkrail domains add staging.example.com storefront --branch staging

forkrail domains ls storefront          # each domain and its certificate
forkrail domains inspect shop.example.com
forkrail domains check shop.example.com # look at DNS again now
forkrail domains update www.example.com --production
forkrail domains rm shop.example.com`,
          },
        ],
      },
      {
        id: 'dns',
        title: 'DNS records',
        blocks: [
          {
            type: 'table',
            headers: ['Record', 'For'],
            rows: [
              ['`shop.example.com CNAME storefront.<your forkrail domain>`', 'A subdomain'],
              ['`example.com A <the install’s address>`', 'The apex (`@`), which can’t be a CNAME'],
              ['`_acme-challenge.shop.example.com CNAME <hash>._acme.<your forkrail domain>`', 'Optional: the certificate before DNS moves. Required for a wildcard.'],
            ],
          },
          {
            type: 'callout',
            tone: 'warning',
            title: 'On Cloudflare, turn the proxy off',
            body: 'The record must be **DNS only** (grey cloud). A proxied record shows `invalid (proxied)`, because the router needs to see the visitor and answer the certificate challenge itself.',
          },
        ],
      },
      {
        id: 'certificates',
        title: 'Certificates',
        blocks: [
          {
            type: 'p',
            text: 'The router gets each domain a Let’s Encrypt certificate, proving the domain is yours the first way that works:',
          },
          {
            type: 'list',
            ordered: true,
            items: [
              '**Cloudflare:** the domain is in a Cloudflare zone your install’s token can edit. The certificate arrives within a minute.',
              '**Delegated challenge:** `_acme-challenge.<domain>` is a CNAME to the address `add` printed. This works before the domain points at forkrail, and it’s the only way a wildcard gets a certificate.',
              '**HTTP:** the domain already points at forkrail.',
            ],
          },
          {
            type: 'p',
            text: 'Before asking Let’s Encrypt, the router checks the domain’s own nameservers, so a domain whose DNS isn’t ready yet never wastes a validation attempt. It looks again every 30 seconds (every 5 minutes after a day); with the Domains page open it checks every few seconds. Certificates renew with a third of their 90 days left, and you’re emailed if one has under 14 days left.',
          },
        ],
      },
      {
        id: 'redirects-and-branches',
        title: 'Redirect domains and branch domains',
        blocks: [
          {
            type: 'list',
            items: [
              '**Redirects:** a domain can redirect (301, 302, 307 or 308) to another of the project’s domains, keeping the path and query. The dashboard offers the `www` pair whenever you add an apex domain.',
              '**Branches:** a domain with `--branch staging` serves the newest ready preview of that branch, like its branch URL, and moves with each push. It answers 404 until the branch has a ready preview.',
              '**Wildcards:** `*.example.com` covers one label below the domain.',
            ],
          },
        ],
      },
      {
        id: 'move-without-downtime',
        title: 'Move a domain without downtime',
        blocks: [
          {
            type: 'steps',
            items: [
              { title: 'Add the domain', text: 'On a Cloudflare zone your token edits, the certificate comes within a minute. Elsewhere, add the `_acme-challenge` CNAME it printed first.', code: 'forkrail domains add api.example.com my-api' },
              { title: 'Wait for the certificate', text: 'Until `domains ls` shows `issued`.', code: 'forkrail domains ls my-api' },
              {
                title: 'Test it before DNS moves',
                text: 'Send a request straight to the router while DNS still points at the old host.',
                code: 'curl --resolve api.example.com:443:<router address> https://api.example.com/health',
              },
              { title: 'Lower the TTL', text: 'Set the record’s TTL to 60 seconds, keeping its target, and wait out the old TTL.' },
              { title: 'Point the record at forkrail', text: 'Change the CNAME to `<project>.<your forkrail domain>`. To go back, point it at the old host again.' },
            ],
          },
          {
            type: 'p',
            text: '`forkrail domains rm` stops serving a domain within seconds, so move its DNS away first. Owners and members change domains; developers can ask for a check.',
          },
        ],
      },
    ],
  },
  {
    slug: 'cron-schedules',
    category: 'Deploy',
    title: 'Cron jobs and schedules',
    nav: 'Cron jobs',
    seoTitle: 'Cron jobs and schedules with vercel.json',
    summary:
      'Call your production deployment on a schedule with `crons` in `vercel.json`, or with named schedules that have their own time zone, method and jitter.',
    description:
      'Run cron jobs on forkrail with vercel.json crons and schedules: syntax, time zones, CRON_SECRET authentication, running a job now, and pausing schedules.',
    sections: [
      {
        id: 'define',
        title: 'Define a schedule',
        blocks: [
          {
            type: 'code',
            title: 'vercel.json',
            language: 'json',
            code: `{
  "crons": [
    { "path": "/api/cron/sync", "schedule": "0 5 * * *" }
  ],
  "schedules": {
    "daily-report": {
      "schedule": "0 9 * * 1-5",
      "path": "/api/report",
      "requestMethod": "GET",
      "timezone": "America/New_York",
      "jitter": 5
    }
  }
}`,
          },
          {
            type: 'list',
            items: [
              '`crons`: a GET to `path`, in UTC, within the minute.',
              '`schedules`: a named schedule with its own IANA `timezone` (UTC by default), `requestMethod` (`GET` or `POST`, POST by default) and `jitter` (1 to 15 minutes; the run starts somewhere in that window).',
              'Expressions have five fields (minute, hour, day of month, month, day of week with Sunday = 0) using digits, `*`, `,`, `-` and `/`. Names like `MON` aren’t accepted.',
              'Up to 100 a project, both keys together. Frameworks that define crons (Nitro 3’s `scheduledTasks`) are merged in.',
            ],
          },
        ],
      },
      {
        id: 'secure',
        title: 'Secure the endpoint',
        blocks: [
          {
            type: 'p',
            text: 'The path is public, so check who’s calling. Set a `CRON_SECRET` environment variable and every run sends `Authorization: Bearer <CRON_SECRET>`:',
          },
          {
            type: 'code',
            title: 'api/cron/sync.ts',
            language: 'ts',
            code: `export function GET(request: Request) {
  if (request.headers.get('authorization') !== \`Bearer \${process.env.CRON_SECRET}\`) {
    return new Response('Unauthorized', { status: 401 })
  }
  // ...do the work
  return Response.json({ ok: true })
}`,
          },
        ],
      },
      {
        id: 'how-runs-work',
        title: 'How runs work',
        blocks: [
          {
            type: 'list',
            items: [
              'Only production runs schedules. A deploy, promote or rollback brings the schedules of whichever deployment is production now.',
              'Each run is a request to production, logged like any other, with no retries. Redirects aren’t followed and the deployment’s `maxDuration` applies.',
              'Runs that overlap aren’t stopped. A run can (rarely) arrive twice or be skipped, so make the handler safe to run twice.',
              'A run that can’t start on time starts late, up to its jitter plus the time between runs; later than that it’s skipped and logged. Monthly and yearly crons never expire.',
              'Schedules run on AWS EventBridge Scheduler in your account. Each run costs what a request to your function costs.',
            ],
          },
        ],
      },
      {
        id: 'manage',
        title: 'Run, pause and resume',
        blocks: [
          {
            type: 'code',
            language: 'bash',
            code: `forkrail schedules ls my-app                  # state and next runs (alias: forkrail crons)
forkrail schedules run my-app daily-report    # run now, whatever its state
forkrail schedules disable my-app --all       # stays off across deploys and rollbacks
forkrail schedules enable my-app daily-report`,
          },
          {
            type: 'p',
            text: 'The dashboard’s **Schedules** page does the same and lists each schedule’s runs; the Logs page filters by schedule. Everyone on the team can see schedules; members and owners run and change them.',
          },
        ],
      },
    ],
  },
]
