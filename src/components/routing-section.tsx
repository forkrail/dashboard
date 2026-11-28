/*
 * A project's Routing section: one entry in the sidebar, with three tabs.
 * Overview shows the order every request goes through (the router's, in
 * crates/router/src/proxy.rs) and what each step answered over the last day;
 * Redirects and Rules are the project's own bulk redirects and routing rules,
 * which change without a redeploy.
 */

import type { ReactNode } from 'react'
import { Link, useHydrated } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Box, CornerDownRight, FileText, Signpost, SquareFunction, TriangleAlert } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import { q } from '#/lib/api'
import type { RoutingVersions } from '#/lib/routing'
import { cn } from '#/lib/utils'
import { Panel, PanelHeader, Tag, runtimeLabel, sectionLink } from './common'
import { routingCount } from './routing-view'

export const ROUTING_SECTION_DESCRIPTION = 'The steps every request goes through, in order. Bulk redirects and routing rules change without a redeploy.'

const TABS = [
  { to: '/projects/$project/routing', label: 'Overview', exact: true },
  { to: '/projects/$project/routing/redirects', label: 'Bulk redirects', exact: false },
  { to: '/projects/$project/routing/rules', label: 'Routing rules', exact: false },
] as const

/** The section's tabs, as links: each tab has its own address. */
export function RoutingTabs({ project }: { project: string }) {
  return (
    <nav aria-label="Routing" className="scroll-thin -mx-1 mb-7 flex gap-1 overflow-x-auto border-b px-1">
      {TABS.map((t) => (
        <Link
          key={t.to}
          to={t.to}
          params={{ project }}
          activeOptions={{ exact: t.exact, includeSearch: false }}
          className={cn(
            'relative -mb-px inline-flex h-10 shrink-0 items-center rounded-t-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
            'after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-signal after:opacity-0 after:transition-opacity',
            'data-[status=active]:text-foreground data-[status=active]:after:opacity-100',
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  )
}

/** A tab's own heading: what it is, and its actions. */
export function TabHeader({ title, description, actions }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        {title && <h2 className="title text-base">{title}</h2>}
        {description && <p className={cn('max-w-xl text-sm text-muted-foreground', title && 'mt-1')}>{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

const number = (n: number) => n.toLocaleString('en-US')
const compactNumber = (n: number) => (n < 10_000 ? number(n) : new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 }).format(n))

/**
 * Where a rule the router logged came from, from its name (crates/common/src/rules): the
 * project's own lists, the deployment's vercel.json, or its framework's routes
 * (`TanStack Start's routes[2]`), so a count is never shown apart from what made it.
 */
export function ruleOrigin(rule: string): { name: string; from: string } {
  if (rule === 'project bulk redirects') return { name: 'Bulk redirects', from: 'Project' }
  const own = /^project rule "(.*)"$/.exec(rule)
  if (own) return { name: own[1], from: 'Routing rules' }
  if (rule === 'bulk redirects') return { name: 'Bulk redirects', from: 'vercel.json' }
  const framework = /^(.+)'s routes\[(\d+)\]$/.exec(rule) ?? /^(.+)'s route$/.exec(rule)
  if (framework) return { name: framework[2] ? `Route ${Number(framework[2]) + 1}` : 'Route', from: framework[1] }
  if (rule === 'domain') return { name: 'Domain redirect', from: 'Domains' }
  return { name: rule, from: 'vercel.json' }
}

/** How many are live, and whether changes wait to be published. */
function liveState(v: RoutingVersions | undefined, unit: [string, string]) {
  if (!v) return { live: null as number | null, staged: false }
  const live = v.versions.find((x) => x.id === v.live)?.count ?? 0
  return { live, staged: !!v.staging, text: live ? `${number(live)} ${live === 1 ? unit[0] : unit[1]} live` : 'None yet' }
}

type Step = {
  key: string
  icon: LucideIcon
  title: string
  description: ReactNode
  tags?: ReactNode
  requests?: number
  link?: ReactNode
  quiet?: boolean
}

export function RoutingOverview({ project }: { project: string }) {
  // The page draws what it has once it's in the browser: the server may render before the data
  // arrives and the browser after, and the two must start out the same.
  const hydrated = useHydrated()
  const traffic = useQuery(q.routingTraffic(project))
  const redirects = useQuery(q.routingVersions(project, 'redirects'))
  const rules = useQuery(q.routingVersions(project, 'routes'))
  const summary = useQuery(q.project(project))
  const production = hydrated ? summary.data?.project.production : undefined
  const deployment = useQuery({ ...q.deployment(project, production ?? ''), enabled: !!production })
  const trafficData = hydrated ? traffic.data : undefined
  const deploymentData = hydrated ? deployment.data : undefined

  const steps = trafficData?.steps ?? {}
  const d = deploymentData?.deployment
  const config = deploymentData?.record?.config as Record<string, unknown> | undefined
  const bulkPath = typeof config?.bulkRedirectsPath === 'string' ? config.bulkRedirectsPath : null
  const ownRules = routingCount(config)
  const top = trafficData?.rules ?? []
  // A framework's routes come with its build, not its vercel.json: named when one of them answered
  // today, or when the deployment has routes and a framework but its vercel.json has none.
  const answeredBy = top.map((t) => ruleOrigin(t.rule).from).find((f) => !['vercel.json', 'Project', 'Routing rules', 'Domains'].includes(f))
  const frameworkRoutes = answeredBy ?? (d?.routing && !ownRules && d.framework ? d.framework : null)
  const hasFunction = !!d && d.runtime !== 'static'
  const r = liveState(hydrated ? redirects.data : undefined, ['redirect', 'redirects'])
  const ru = liveState(hydrated ? rules.data : undefined, ['rule', 'rules'])
  const loading = <span className="text-subtle">…</span>

  const manage = (to: '/projects/$project/routing/redirects' | '/projects/$project/routing/rules', label: string) => (
    <Link to={to} params={{ project }} className={cn(sectionLink, 'inline-flex items-center gap-1')}>
      {label} <ArrowRight className="size-3" />
    </Link>
  )
  const staged = <Tag tone="warning">Unpublished changes</Tag>

  const list: Step[] = [
    {
      key: 'project_bulk',
      icon: CornerDownRight,
      title: 'Bulk redirects',
      description: 'Exact paths and where they go.',
      tags: (
        <>
          <Tag tone={r.live ? 'signal' : 'plain'}>{r.text ?? loading}</Tag>
          {r.staged && staged}
        </>
      ),
      requests: steps.project_bulk ?? 0,
      link: manage('/projects/$project/routing/redirects', r.live ? 'Manage' : 'Add redirects'),
    },
    {
      key: 'project_rules',
      icon: Signpost,
      title: 'Routing rules',
      description: 'Rewrite, redirect, answer with a status or change headers.',
      tags: (
        <>
          <Tag tone={ru.live ? 'signal' : 'plain'}>{ru.text ?? loading}</Tag>
          {ru.staged && staged}
        </>
      ),
      requests: steps.project_rules ?? 0,
      link: manage('/projects/$project/routing/rules', ru.live ? 'Manage' : 'Add rules'),
    },
    {
      key: 'deployment',
      icon: FileText,
      title: 'The deployment’s routes',
      description: production ? 'From its vercel.json and its framework. Each deploy sets them.' : 'No production deployment yet.',
      tags: production && (
        <>
          {!deploymentData ? (
            <Tag>{loading}</Tag>
          ) : (
            <>
              {ownRules > 0 && (
                <Tag>
                  <span className="font-mono">vercel.json</span> · {number(ownRules)} {ownRules === 1 ? 'rule' : 'rules'}
                </Tag>
              )}
              {frameworkRoutes && <Tag>{frameworkRoutes}’s routes</Tag>}
              {bulkPath && (
                <Tag>
                  bulk redirects from <span className="font-mono">{bulkPath}</span>
                </Tag>
              )}
              {!ownRules && !frameworkRoutes && !bulkPath && <Tag>None</Tag>}
            </>
          )}
        </>
      ),
      requests: (steps.bulk ?? 0) + (steps.rules ?? 0) + (steps.external ?? 0),
      link: production && (
        <Link to="/projects/$project/deployments/$id" params={{ project, id: production }} className={cn(sectionLink, 'inline-flex items-center gap-1')}>
          {production} <ArrowRight className="size-3" />
        </Link>
      ),
    },
    {
      key: 'static',
      icon: Box,
      title: 'Static files',
      description: d?.staticFiles ? `${number(d.staticFiles.files)} files.` : 'None in this deployment.',
      requests: steps.static ?? 0,
      quiet: !!d && !d.staticFiles,
    },
    ...(hasFunction || !d
      ? [
          {
            key: 'function',
            icon: SquareFunction,
            title: 'The function',
            description: d ? `${runtimeLabel(d.runtime, d.framework)}${d.framework ? ` · ${d.framework}` : ''}: whatever the steps above didn’t answer.` : 'Whatever the steps above didn’t answer.',
            requests: steps.function ?? 0,
          },
        ]
      : []),
    {
      key: 'router',
      icon: TriangleAlert,
      title: hasFunction ? 'Answered by the router' : 'Not found',
      description: hasFunction ? 'A 404 for a path nothing serves, a refused request, or // sent to /.' : 'Nothing matched (the 404 page), or // sent to /.',
      requests: steps.router ?? 0,
    },
  ]

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Panel>
        <PanelHeader title="Routing order" description="On the right, the requests each step answered in the last 24 hours." />
        <ol className="px-5 py-2">
          {list.map((s, i) => (
            <li key={s.key} className="relative flex gap-4 py-4">
              {i < list.length - 1 && <span aria-hidden className="absolute top-12 bottom-[-0.5rem] left-[15px] w-px bg-border" />}
              <span
                className={cn(
                  'relative z-[1] flex size-8 shrink-0 items-center justify-center rounded-full border bg-card text-muted-foreground',
                  (s.requests ?? 0) > 0 && 'border-signal-line bg-signal-soft text-signal-ink',
                )}
              >
                <s.icon className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <p className={cn('text-sm font-medium', s.quiet ? 'text-muted-foreground' : 'text-foreground')}>
                    <span className="mr-1.5 font-mono text-xs text-subtle">{i + 1}</span>
                    {s.title}
                  </p>
                  {/* Only a step that answered something has a number: a column of zeros says nothing. */}
                  {(s.requests ?? 0) > 0 && (
                    <p className="text-sm tabular-nums text-foreground" title={`${number(s.requests ?? 0)} requests in the last 24 hours`}>
                      {compactNumber(s.requests ?? 0)}
                    </p>
                  )}
                </div>
                <p className="mt-0.5 text-sm text-muted-foreground">{s.description}</p>
                {(s.tags || s.link) && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">{s.tags}</div>
                    {s.link}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
        {traffic.isError && <p className="border-t px-5 py-3 text-xs text-error">The request counts couldn’t be read: {(traffic.error as Error).message}</p>}
      </Panel>

      <div className="grid gap-6">
        <Panel>
          <PanelHeader title="Most used rules" description="Last 24 hours" />
          {top.length === 0 ? (
            <p className="px-5 py-6 text-sm text-muted-foreground">{trafficData ? 'No rule answered a request in the last day.' : '…'}</p>
          ) : (
            <ul className="divide-y">
              {top.map((t) => {
                const o = ruleOrigin(t.rule)
                return (
                  <li key={t.rule} className="flex items-center justify-between gap-3 px-5 py-2.5" title={t.rule}>
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="min-w-0 truncate text-sm text-foreground">{o.name}</span>
                      <Tag className="h-5 shrink-0 px-1.5 text-2xs">{o.from}</Tag>
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground" title={`${number(t.requests)} requests`}>
                      {compactNumber(t.requests)}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
          <div className="border-t px-5 py-3">
            <Link to="/projects/$project/logs" params={{ project }} search={{ view: 'all' }} className={cn(sectionLink, 'inline-flex items-center gap-1')}>
              See them in the logs <ArrowRight className="size-3" />
            </Link>
          </div>
        </Panel>
      </div>
    </div>
  )
}
