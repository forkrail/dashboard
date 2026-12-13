import { Link } from '#/site/router'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { SectionIntro } from '#/site/landing/Ambient'
import { FrameSection } from '#/site/landing/Frame'

/** What a team moving from a managed platform keeps. Every item here is released. */
const FEATURES = [
  { name: 'Git push deploys', note: 'GitHub App, every branch', to: '/docs/deploy-from-github' },
  { name: 'Preview URLs', note: 'one per branch and pull request', to: '/docs/deploy-from-github#branch-urls' },
  { name: 'Instant rollbacks', note: 'immutable deployments', to: '/docs/deployments-and-rollbacks' },
  { name: 'Custom domains', note: 'automatic TLS certificates', to: '/docs/domains' },
  { name: 'Environment variables', note: 'per environment and branch, encrypted', to: '/docs/environment-variables' },
  { name: 'Cron schedules', note: 'from your existing config', to: '/docs/cron-schedules' },
  { name: 'Firewall', note: 'rules, rate limits, bot challenge', to: '/docs/firewall' },
  { name: 'Deployment protection', note: 'private previews and share links', to: '/docs/deployment-protection' },
  { name: 'Logs and observability', note: 'every request, searchable', to: '/docs/logs-and-observability' },
  { name: 'Image optimization', note: 'plus middleware and skew protection', to: '/docs/image-optimization' },
  { name: 'Spend limits', note: 'team and project budgets', to: '/docs/spend-budgets' },
  { name: 'Team access', note: 'GitHub sign-in, no seat fees', to: '/docs/team-and-sign-in' },
  { name: 'Redirects, rewrites, headers', note: 'your routing rules, as written', to: '/docs/routing' },
  { name: 'Functions in api/', note: 'Node and Python side by side', to: '/docs/functions' },
  { name: 'Notifications and webhooks', note: 'deploys, budgets and incidents', to: '/docs/notifications' },
  { name: 'Your choice of region', note: 'run where your users are', to: '/docs/function-regions' },
]

export function ParitySection() {
  return (
    <>
      <FrameSection>
        <SectionIntro
          eyebrow="A true alternative"
          title="Everything you ship with today. Already built."
          lead="Not a roadmap. These are released and work the way your team already expects."
        />
      </FrameSection>
      <FrameSection inner="p-0">
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <li key={f.name} className="-mr-px -mb-px border-r border-b border-border">
              <Link
                to={f.to}
                className="group flex h-full items-start gap-3.5 px-5 py-6 transition-colors hover:bg-canvas focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:px-7"
              >
                <span className="mt-[7px] size-2 shrink-0 rounded-[2px] bg-signal-mark transition-transform duration-200 group-hover:rotate-45" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[15px] font-medium text-foreground transition-colors group-hover:text-signal-ink">
                      {f.name}
                    </span>
                    <ArrowUpRight className="mt-0.5 size-3.5 shrink-0 text-subtle opacity-50 transition-all duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-signal-ink group-hover:opacity-100" />
                  </div>
                  <div className="mt-0.5 text-[13.5px] text-muted-foreground">{f.note}</div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
        <div className="px-5 py-5 sm:px-10">
          <Link
            to="/compare/vercel"
            className="group inline-flex items-center gap-1.5 text-sm font-medium text-signal-ink transition-opacity hover:opacity-80"
          >
            See the full comparison
            <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
      </FrameSection>
    </>
  )
}
