import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import { q } from '#/lib/api'
import type { Range } from '#/lib/data/types'
import { OBS_RANGES, OBS_TABS, type ObsTab, isRange } from '#/lib/observability'
import { cn } from '#/lib/utils'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/components/ui/select'
import { LoadMore, Panel, PanelHeader } from './common'
import { ChartSkeleton } from './skeletons'
import { ProjectLogo } from './project-logo'
import { ProjectName } from './project-name'

/*
 * The Observability section's frame: its tabs (a bar under the title, as the
 * Firewall's), the window every tab shows (kept in the address, so a link
 * keeps it), and the pieces the tabs share.
 */

const TEAM_TO = {
  overview: '/observability',
  functions: '/observability/functions',
  requests: '/observability/requests',
  'external-apis': '/observability/external-apis',
  middleware: '/observability/middleware',
  cache: '/observability/cache',
} as const satisfies Record<ObsTab, string>

const PROJECT_TO = {
  overview: '/projects/$project/observability',
  functions: '/projects/$project/observability/functions',
  requests: '/projects/$project/observability/requests',
  'external-apis': '/projects/$project/observability/external-apis',
  middleware: '/projects/$project/observability/middleware',
  cache: '/projects/$project/observability/cache',
} as const satisfies Record<ObsTab, string>

const TAB = cn(
  'relative -mb-px inline-flex h-10 shrink-0 items-center gap-1.5 rounded-t-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
  'after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-signal after:opacity-0 after:transition-opacity',
  'data-[status=active]:text-foreground data-[status=active]:after:opacity-100',
)

/** The window in the address: `?range=1h|7d`, the last 24 hours without one. */
export function useObsRange(): Range {
  const search = useSearch({ strict: false }) as { range?: unknown }
  return isRange(search.range) ? search.range : '24h'
}

/** The routes read it in their search, which sits in the router's main file: so it's in lib/observability.ts. */
export { rangeSearch } from '#/lib/observability'

/** A project's Middleware tab is for Next.js, whose middleware the routers run; every project's tabs show all. */
export function ObsTabs({ project }: { project?: string }) {
  const range = useObsRange()
  const search = range === '24h' ? {} : { range }
  const { data: proj } = useQuery({ ...q.project(project ?? ''), enabled: !!project })
  const next = !project || proj?.deployments.find((d) => d.current)?.framework === 'Next.js'
  const tabs = OBS_TABS.filter((t) => t.key !== 'middleware' || next)
  return (
    <nav aria-label="Observability" className="scroll-thin -mx-1 mb-5 flex gap-1 overflow-x-auto border-b px-1">
      {tabs.map((t) =>
        project ? (
          <Link key={t.key} to={PROJECT_TO[t.key]} params={{ project }} search={search} activeOptions={{ exact: t.key === 'overview', includeSearch: false }} className={TAB}>
            {t.label}
          </Link>
        ) : (
          <Link key={t.key} to={TEAM_TO[t.key]} search={search} activeOptions={{ exact: t.key === 'overview', includeSearch: false }} className={TAB}>
            {t.label}
          </Link>
        ),
      )}
    </nav>
  )
}

/** The window, for every tab. */
export function ObsToolbar() {
  const range = useObsRange()
  const navigate = useNavigate()
  const choose = (v: string) => {
    if (!isRange(v)) return
    void navigate({ to: '.', search: ((s: Record<string, unknown>) => ({ ...s, range: v === '24h' ? undefined : v })) as never, replace: true })
  }
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <Select value={range} onValueChange={choose}>
        <SelectTrigger className="w-44" aria-label="Window">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {OBS_RANGES.map((r) => (
            <SelectItem key={r.value} value={r.value}>
              {r.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">From the router's access log, a few seconds behind.</p>
    </div>
  )
}

/* ── pieces the tabs share ───────────────────────────────────── */

/** A row of headline figures over the window. */
export function StatStrip({ items }: { items: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: 'error'; color?: string; title?: string }[] }) {
  return (
    <Panel className="grid grid-cols-2 gap-x-6 gap-y-4 px-5 py-4 sm:grid-cols-3 xl:grid-cols-6">
      {items.map((it, i) => (
        <div key={i} className="min-w-0" title={it.title}>
          <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            {it.color && <span className="size-2 shrink-0 rounded-[2px]" style={{ background: it.color }} />}
            {it.label}
          </p>
          <p className={cn('display mt-1.5 text-2xl leading-none', it.tone === 'error' && 'text-error')}>{it.value}</p>
          {it.sub && <p className="mt-1 text-xs text-muted-foreground">{it.sub}</p>}
        </div>
      ))}
    </Panel>
  )
}

/** A chart under its title, with its legend on the right. */
export function ChartCard({ title, description, legend, children, className }: { title: ReactNode; description?: ReactNode; legend?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Panel className={cn('min-w-0', className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-4">
        <div className="min-w-0">
          <h2 className="title">{title}</h2>
          {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
        </div>
        {legend}
      </div>
      <div className="px-4 pt-4 pb-3">{children}</div>
    </Panel>
  )
}

/** A table in a panel, scrolling sideways on a phone. */
export function TablePanel({ title, description, actions, head, children, footer, minWidth = 640 }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; head: ReactNode; children: ReactNode; footer?: ReactNode; minWidth?: number }) {
  return (
    <Panel className="overflow-hidden">
      <PanelHeader title={title} description={description} actions={actions} />
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full text-left text-sm" style={{ minWidth }}>
          <thead>
            <tr className="border-b text-xs text-muted-foreground">{head}</tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
      {footer}
    </Panel>
  )
}

export const TH = 'whitespace-nowrap px-3 py-2 text-right font-medium first:py-2.5 first:pr-3 first:pl-5 first:text-left last:pr-5'
export const TD = 'tnum whitespace-nowrap px-3 py-2 text-right text-muted-foreground first:py-2 first:pr-3 first:pl-5 first:text-left first:text-foreground last:pr-5'
export const TR = 'border-b last:border-b-0 hover:bg-muted/60'

/** A project's name in a table of every project, linking to its own tab. */
export function ProjectCell({ name, tab }: { name: string; tab: ObsTab }) {
  return (
    <Link to={PROJECT_TO[tab]} params={{ project: name }} className="flex w-fit items-center gap-2.5 font-medium hover:underline">
      <ProjectLogo name={name} className="size-6" />
      <ProjectName id={name} />
    </Link>
  )
}

/** Rows shown before "Load more", so the panels under a table stay in reach. */
export const FIRST_ROWS = 10

/** A long table's first rows, and its "Load more" for the rest. */
export function useFirstRows<T>(rows: T[]) {
  const [all, setAll] = useState(false)
  const shown = all ? rows : rows.slice(0, FIRST_ROWS)
  const footer = !all && rows.length > FIRST_ROWS ? <LoadMore className="border-t py-3" shown={FIRST_ROWS} total={rows.length} onMore={() => setAll(true)} /> : undefined
  return { shown, footer }
}

/** While a tab's first numbers load. */
export function ObsSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading">
      <Panel className="h-[92px]" />
      <div className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 2 }, (_, i) => (
          <Panel key={i} className="p-5">
            <ChartSkeleton height={200} />
          </Panel>
        ))}
      </div>
    </div>
  )
}

/** Nothing to show for the window. */
export function ObsEmpty({ children }: { children: ReactNode }) {
  return <Panel className="px-5 py-10 text-center text-sm text-muted-foreground">{children}</Panel>
}

/** `n` of `of` as a share, with two decimals under 0.1%. */
export function shareOf(n: number, of: number) {
  if (!of) return 0
  return (n / of) * 100
}
