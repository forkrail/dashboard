import { Link } from '#/site/router'
import { ArrowRight } from 'lucide-react'
import { SectionIntro } from '#/site/landing/Ambient'
import { FrameSection } from '#/site/landing/Frame'

/** What a team moving from a managed platform keeps. Every item here is released. */
const FEATURES = [
  { name: 'Git push deploys', note: 'GitHub App, every branch' },
  { name: 'Preview URLs', note: 'one per branch and pull request' },
  { name: 'Instant rollbacks', note: 'immutable deployments' },
  { name: 'Custom domains', note: 'automatic TLS certificates' },
  { name: 'Environment variables', note: 'per environment and branch, encrypted' },
  { name: 'Cron schedules', note: 'from your existing config' },
  { name: 'Firewall', note: 'rules, rate limits, bot challenge' },
  { name: 'Deployment protection', note: 'private previews and share links' },
  { name: 'Logs and observability', note: 'every request, searchable' },
  { name: 'Image optimization', note: 'plus middleware and skew protection' },
  { name: 'Spend limits', note: 'team and project budgets' },
  { name: 'Team access', note: 'GitHub sign-in, no seat fees' },
  { name: 'Redirects, rewrites, headers', note: 'your routing rules, as written' },
  { name: 'Functions in api/', note: 'Node and Python side by side' },
  { name: 'Notifications and webhooks', note: 'deploys, budgets and incidents' },
  { name: 'Your choice of region', note: 'run where your users are' },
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
            <li
              key={f.name}
              className="group -mr-px -mb-px flex items-start gap-3.5 border-r border-b border-border px-5 py-6 transition-colors hover:bg-canvas sm:px-7"
            >
              <span className="mt-[7px] size-2 shrink-0 rounded-[2px] bg-signal-mark transition-transform duration-200 group-hover:rotate-45" />
              <div>
                <div className="text-[15px] font-medium text-foreground">{f.name}</div>
                <div className="mt-0.5 text-[13.5px] text-muted-foreground">{f.note}</div>
              </div>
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
