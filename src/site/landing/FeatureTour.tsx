import { Link } from '#/site/router'
import { Activity, ArrowRight, CheckCircle2, Gauge, PauseCircle, Radio, RotateCcw, ShieldCheck, TrendingUp, Wallet } from 'lucide-react'
import { SectionIntro } from '#/site/landing/Ambient'
import { FrameSection } from '#/site/landing/Frame'
import { ShotStage, type CalloutData } from '#/site/landing/Screenshot'
import { cn } from '#/lib/utils'

type Feature = {
  key: string
  label: string
  title: string
  body: string
  points: string[]
  shot: { src: string; url: string; alt: string }
  callouts: [CalloutData, CalloutData?]
  link: { to: string; label: string }
}

const MAIN: Feature[] = [
  {
    key: 'deployments',
    label: 'Deployments',
    title: 'Every push becomes a live preview.',
    body: 'Connect a GitHub repository and every branch gets its own URL, with a comment on the pull request. Every deployment is kept, so production can move back to any of them in about five seconds.',
    points: ['A preview URL for every branch', 'The link posted on each pull request', 'Roll back with one click, no rebuild'],
    shot: {
      src: '/screens/deployments.webp',
      url: 'dashboard.acme.dev/storefront/deployments',
      alt: 'Deployments of the storefront project: production and preview deployments with commit messages, build times and status',
    },
    callouts: [
      { icon: <CheckCircle2 className="text-success" />, title: 'Preview ready', sub: 'storefront-git-fix-cache.acme.dev' },
      { icon: <RotateCcw className="text-signal-ink" />, title: 'Rolled back', sub: 'to 2712430a in 4.8 s' },
    ],
    link: { to: '/docs/deployments-and-rollbacks', label: 'Deployments and rollbacks' },
  },
  {
    key: 'logs',
    label: 'Logs',
    title: 'Every request, searchable as it happens.',
    body: 'Each request with everything your app printed for it. Filter by status, project, path, region or cache result, drag across the chart to zoom in, or follow it live.',
    points: ['Filters for status, path, region and more', 'Your app’s output next to each request', 'Live tail when something is on fire'],
    shot: {
      src: '/screens/logs.webp',
      url: 'dashboard.acme.dev/logs',
      alt: 'The logs page: a chart of requests over the last hour, filters, and a table of requests with status, project, path and duration',
    },
    callouts: [
      { icon: <Activity className="text-signal-ink" />, title: '5,847 requests', sub: 'last hour · 0.12% errors' },
      { icon: <Radio className="text-success" />, title: 'Live', sub: 'new requests as they arrive' },
    ],
    link: { to: '/docs/logs-and-observability', label: 'Logs and observability' },
  },
  {
    key: 'firewall',
    label: 'Firewall',
    title: 'A firewall in front of every project.',
    body: 'Write rules, rate-limit an endpoint, challenge bots and block addresses. When an attack starts, switch on attack mode and watch what gets stopped before it reaches your code.',
    points: ['Custom rules and rate limits', 'Bot challenge and attack mode', 'DDoS protection on every project'],
    shot: {
      src: '/screens/firewall.webp',
      url: 'dashboard.acme.dev/listings/firewall',
      alt: 'The firewall overview of the listings project in attack mode: requests refused, challenged, matched and allowed over 24 hours',
    },
    callouts: [
      { icon: <ShieldCheck className="text-warning" />, title: 'Attack mode on', sub: '5,441 requests stopped' },
      { icon: <Gauge className="text-signal-ink" />, title: 'Rate limited', sub: '3,177 requests, last 24 h' },
    ],
    link: { to: '/docs/firewall-and-protection', label: 'Firewall and protection' },
  },
  {
    key: 'spend',
    label: 'Spend limits',
    title: 'Spending stops at your limit.',
    body: 'Set one monthly budget for the team and, if you like, one for each project. Owners hear about it at 50%, 75% and 100%, and a project that reaches its limit pauses until you resume it.',
    points: ['A team budget and project budgets', 'Emails at 50%, 75% and 100%', 'Resume a paused project in one click'],
    shot: {
      src: '/screens/spend.webp',
      url: 'dashboard.acme.dev/settings/spend',
      alt: 'Spend management: the team budget at 93% and projects with their own spend, two of them paused',
    },
    callouts: [
      { icon: <Wallet className="text-signal-ink" />, title: 'Team budget', sub: '$140.57 of $150 this month' },
      { icon: <PauseCircle className="text-error" />, title: 'rentals paused', sub: 'its own budget was reached' },
    ],
    link: { to: '/docs/spend-budgets', label: 'Spend budgets' },
  },
]

const MORE: Feature[] = [
  {
    key: 'observability',
    label: 'Observability',
    title: 'See what is slow before your users do.',
    body: 'Requests, errors, durations and cold starts across every project, plus the outside APIs your apps call and how the cache is doing.',
    points: [],
    shot: {
      src: '/screens/observability.webp',
      url: 'dashboard.acme.dev/observability',
      alt: 'Observability: charts of requests, server errors, duration percentiles and cold starts over the last 24 hours',
    },
    callouts: [{ icon: <Activity className="text-signal-ink" />, title: '151.6K requests', sub: 'last 24 h · 0.13% errors' }],
    link: { to: '/docs/logs-and-observability', label: 'Observability' },
  },
  {
    key: 'usage',
    label: 'Usage',
    title: 'Your AWS bill, explained.',
    body: 'What every project cost this month, item by item and day by day, with the free allowances taken off. AWS prices, nothing added.',
    points: [],
    shot: {
      src: '/screens/usage.webp',
      url: 'dashboard.acme.dev/usage',
      alt: 'Usage: this month’s cost so far, the cost per day by item, and the breakdown',
    },
    callouts: [{ icon: <TrendingUp className="text-signal-ink" />, title: '$281.33 so far', sub: 'on pace for $451 this month' }],
    link: { to: '/compare', label: 'Compare the costs' },
  },
]

function MoreLink({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} className="group inline-flex items-center gap-1.5 text-sm font-medium text-signal-ink transition-opacity hover:opacity-80">
      {label}
      <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
    </Link>
  )
}

export function FeatureTour() {
  return (
    <>
      <FrameSection id="features">
        <SectionIntro
          eyebrow="The dashboard"
          title="Everything you ship, in one dashboard."
          lead="Screenshots of the real forkrail dashboard, filled with a made-up team’s data. This is what your team signs in to."
        />
      </FrameSection>

      {MAIN.map((f, idx) => {
        const flip = idx % 2 === 1
        return (
          <FrameSection key={f.key} inner="px-5 py-14 sm:px-10 sm:py-20">
            <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-14">
              <div className={cn('lg:col-span-4', flip && 'lg:order-2 lg:col-start-9')}>
                <div className="font-mono text-[11.5px] font-medium tracking-[0.08em] text-signal-ink uppercase">
                  {String(idx + 1).padStart(2, '0')} · {f.label}
                </div>
                <h3 className="font-heading mt-3 text-[clamp(1.6rem,2.5vw,2.1rem)] leading-[1.15] text-foreground">{f.title}</h3>
                <p className="mt-4 text-[15.5px] leading-relaxed text-muted-foreground">{f.body}</p>
                <ul className="mt-6 border-t border-border">
                  {f.points.map((p) => (
                    <li key={p} className="flex items-center gap-3 border-b border-border py-2.5 text-[14.5px] text-foreground">
                      <span className="size-1.5 shrink-0 rounded-[1.5px] bg-signal-mark" />
                      {p}
                    </li>
                  ))}
                </ul>
                <div className="mt-6">
                  <MoreLink {...f.link} />
                </div>
              </div>

              <div className={cn('lg:col-span-8', flip && 'lg:order-1 lg:col-start-1')}>
                <ShotStage shot={f.shot} callouts={f.callouts} flip={flip} />
              </div>
            </div>
          </FrameSection>
        )
      })}

      <FrameSection inner="p-0">
        <div className="grid grid-cols-1 md:grid-cols-2">
          {MORE.map((f, i) => (
            <div key={f.key} className={cn('px-5 py-12 sm:px-10 sm:py-14', i === 0 && 'border-b border-border md:border-r md:border-b-0')}>
              <div className="font-mono text-[11.5px] font-medium tracking-[0.08em] text-signal-ink uppercase">
                {String(i + 5).padStart(2, '0')} · {f.label}
              </div>
              <h3 className="font-heading mt-3 text-[1.5rem] leading-[1.2] text-foreground">{f.title}</h3>
              <p className="mt-3 max-w-[46ch] text-[15px] leading-relaxed text-muted-foreground">{f.body}</p>
              <div className="mt-5">
                <MoreLink {...f.link} />
              </div>
              <ShotStage shot={f.shot} callouts={f.callouts} className="mt-8" />
            </div>
          ))}
        </div>
      </FrameSection>
    </>
  )
}
