import { useMemo, useState, type ReactNode } from 'react'
import { keepPreviousData, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Check, Copy, Filter, FilterX, Globe, Maximize2, Monitor, MoreHorizontal, Search, Smartphone, Tablet, X } from 'lucide-react'
import { toast } from 'sonner'

import { q, saveAnalytics } from '#/lib/api'
import type { Framework, ProjectRef } from '#/lib/data/types'
import { compact, countryName, flag, num, pct } from '#/lib/format'
import { changesProjects, useRole } from '#/lib/roles'
import { cn } from '#/lib/utils'
import {
  DIMENSION_WORDS,
  EVENT_CODE,
  GUIDES,
  MANAGERS,
  type Manager,
  SERVER_EVENT_CODE,
  VERCEL_PACKAGE,
  WEB_ENVS,
  WEB_RANGES,
  type WebDimension,
  type WebEnv,
  type WebFilters,
  type WebMetric,
  type WebRange,
  type WebRow,
  type WebStats,
  change,
  flagOf,
  guideFor,
} from '#/lib/web-analytics'
import { Lines } from './charts'
import { Panel, Tag } from './common'
import { ChartSkeleton, PanelSkeleton } from './skeletons'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'

/*
 * The Analytics page (lib/web-analytics.ts): the window, the environment and
 * the rows picked as filters are in the address, so a link shows the same.
 * Every row filters the page by itself, or copies its value.
 */

export type AnalyticsAsk = { project: string; range: WebRange; env: WebEnv; metric: WebMetric; filters: WebFilters }
export type AnalyticsNav = {
  setRange: (r: WebRange) => void
  setEnv: (e: WebEnv) => void
  setMetric: (m: WebMetric) => void
  /** Filter by a row, or with `undefined` stop filtering by its dimension. */
  setFilter: (d: WebDimension, v: string | undefined) => void
  clearFilters: () => void
}

/** Rows a panel shows before "View all". */
const PANEL_ROWS = 8

export function AnalyticsView({ ask, nav }: { ask: AnalyticsAsk; nav: AnalyticsNav }) {
  const { project, range, env, metric, filters } = ask
  // The first ask comes with the page (drawn on the server); later ones load with the last shown.
  const [first] = useState(ask)
  useSuspenseQuery(q.webStats(first.project, first.range, first.env, first.filters))
  const { data, isFetching } = useQuery({ ...q.webStats(project, range, env, filters), placeholderData: keepPreviousData })
  const ref = useSuspenseQuery(q.projectNames()).data.find((p) => p.name === project)
  if (!data) return <AnalyticsSkeleton />
  const s = data.stats
  const on = ref?.analytics ?? false

  return (
    <div className="flex flex-col gap-4">
      <FilterChips ask={ask} nav={nav} />
      {!s.recorded && (
        <Panel className="px-5 py-3.5 text-sm text-muted-foreground">
          This install's analytics box has no <code className="font-mono text-xs text-foreground">web_events</code> table yet: apply forkrail's{' '}
          <code className="font-mono text-xs text-foreground">deploy/aws/clickhouse/schema.sql</code> and Vector's route, then page views are kept.
        </Panel>
      )}
      {data.demo ? (
        <>
          <SetUp framework={ref?.framework} on={on} />
          <Example stats={data.demo} metric={metric} />
        </>
      ) : (
        <div className={cn('flex flex-col gap-4 transition-opacity', isFetching && 'opacity-80')}>
          {!on && <OffNotice />}
          <Dashboard
            stats={s}
            metric={metric}
            filters={filters}
            setMetric={nav.setMetric}
            setFilter={nav.setFilter}
            online={on ? <Online project={project} env={env} /> : undefined}
          />
        </div>
      )}
    </div>
  )
}

/** The figures, the chart and every list. */
function Dashboard({
  stats: s,
  metric,
  filters,
  setMetric,
  setFilter,
  online,
}: {
  stats: WebStats
  metric: WebMetric
  filters: WebFilters
  setMetric: AnalyticsNav['setMetric']
  setFilter: AnalyticsNav['setFilter']
  /** Who's on the site now, in the Visitors figure; left out of the example and while it's off. */
  online?: ReactNode
}) {
  return (
    <>
      <Overview stats={s} metric={metric} setMetric={setMetric} online={online} />
      <div className="grid gap-4 lg:grid-cols-2">
        <ListCard stats={s} metric={metric} filters={filters} setFilter={setFilter} tabs={['path', 'route', 'host']} />
        <ListCard
          stats={s}
          metric={metric}
          filters={filters}
          setFilter={setFilter}
          tabs={['referrer', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']}
        />
        <ListCard stats={s} metric={metric} filters={filters} setFilter={setFilter} tabs={['country']} />
        <ListCard stats={s} metric={metric} filters={filters} setFilter={setFilter} tabs={['device', 'browser']} />
        <ListCard stats={s} metric={metric} filters={filters} setFilter={setFilter} tabs={['os']} />
        <EventsCard stats={s} filters={filters} setFilter={setFilter} />
        {(s.lists.flag.length > 0 || filters.flag) && <ListCard stats={s} metric={metric} filters={filters} setFilter={setFilter} tabs={['flag']} />}
      </div>
    </>
  )
}

/* ── the header's controls, and the filters picked ─────────────── */

/**
 * The page header's, at the top right: the environment, the window, and, as on
 * Vercel, Enable while it's off or a menu with Disable once it's on.
 */
export function AnalyticsControls({ ask, nav }: { ask: AnalyticsAsk; nav: AnalyticsNav }) {
  const on = useQuery(q.projectNames()).data?.find((p) => p.name === ask.project)?.analytics ?? false
  return (
    <>
      <Select value={ask.env} onValueChange={(v) => nav.setEnv(v as WebEnv)}>
        <SelectTrigger className="w-36 sm:w-40" aria-label="Environment">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          {WEB_ENVS.map((e) => (
            <SelectItem key={e.value} value={e.value}>
              {e.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={ask.range} onValueChange={(v) => nav.setRange(v as WebRange)}>
        <SelectTrigger className="w-36 sm:w-40" aria-label="Window">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          {WEB_RANGES.map((r) => (
            <SelectItem key={r.value} value={r.value}>
              {r.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <AnalyticsToggle project={ask.project} on={on} />
    </>
  )
}

/** The rows picked as filters, each with its way out. */
function FilterChips({ ask, nav }: { ask: AnalyticsAsk; nav: AnalyticsNav }) {
  const chips = (Object.entries(ask.filters) as [WebDimension, string][]).filter(([, v]) => v !== undefined)
  if (!chips.length) return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      {chips.map(([d, v]) => (
        <span key={d} className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border border-signal-line bg-signal-soft pr-1 pl-3 text-xs text-signal-ink">
          <span className="shrink-0 font-medium">{DIMENSION_WORDS[d]}</span>
          <span className="min-w-0 truncate text-foreground">{label(d, v, true)}</span>
          <button
            type="button"
            onClick={() => nav.setFilter(d, undefined)}
            aria-label={`Stop filtering by ${DIMENSION_WORDS[d].toLowerCase()}`}
            className="flex size-5 shrink-0 items-center justify-center rounded-full hover:bg-signal-ink/15"
          >
            <X className="size-3.5" />
          </button>
        </span>
      ))}
      {chips.length > 1 && (
        <button type="button" onClick={nav.clearFilters} className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          Clear all
        </button>
      )}
    </div>
  )
}

/** Visitors in the last three minutes, with a lamp while there are any: in the Visitors figure, as on Vercel. */
function Online({ project, env }: { project: string; env: WebEnv }) {
  const { data } = useQuery(q.webOnline(project, env))
  const n = data?.online
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground" title="Visitors in the last 3 minutes">
      <span className="relative flex size-2">
        {!!n && <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />}
        <span className={cn('relative inline-flex size-2 rounded-full', n ? 'bg-success' : 'bg-baseline')} />
      </span>
      <span className="tnum font-medium text-foreground">{n == null ? '–' : num(n)}</span>
      <span className="hidden sm:inline">online</span>
    </span>
  )
}

/* ── the headline figures and the chart ──────────────────────── */

const METRIC_WORDS: Record<WebMetric, { label: string; about: string }> = {
  visitors: { label: 'Visitors', about: 'Different people, counted once a day each: no cookies, the count starts again every UTC day.' },
  views: { label: 'Page views', about: 'Every page a visitor opened, client-side navigations included.' },
  bounce: { label: 'Bounce rate', about: "The share of a day's visitors who saw one page and no other." },
}

function Overview({ stats, metric, setMetric, online }: { stats: WebStats; metric: WebMetric; setMetric: (m: WebMetric) => void; online?: ReactNode }) {
  const values: Record<WebMetric, { value: string; change: number | null }> = {
    visitors: { value: compact(stats.totals.visitors), change: change(stats.totals.visitors, stats.previous.visitors) },
    views: { value: compact(stats.totals.views), change: change(stats.totals.views, stats.previous.views) },
    bounce: { value: stats.totals.bounce == null ? '–' : pct(stats.totals.bounce, 0), change: change(stats.totals.bounce, stats.previous.bounce) },
  }
  const format = metric === 'bounce' ? (v: number) => pct(v, 0) : compact
  return (
    <Panel className="min-w-0 overflow-hidden">
      <div role="tablist" aria-label="Figure" className="grid grid-cols-3 border-b">
        {(Object.keys(METRIC_WORDS) as WebMetric[]).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={m === metric}
            title={METRIC_WORDS[m].about}
            onClick={() => setMetric(m)}
            className={cn(
              'relative min-w-0 border-r px-4 py-4 text-left transition-colors last:border-r-0 hover:bg-muted/50 sm:px-5',
              'after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-signal after:opacity-0 after:transition-opacity',
              m === metric && 'bg-muted/40 after:opacity-100',
            )}
          >
            <div className="flex min-w-0 items-center justify-between gap-2">
              <p className={cn('truncate text-xs font-medium', m === metric ? 'text-foreground' : 'text-muted-foreground')}>{METRIC_WORDS[m].label}</p>
              {m === 'visitors' && online}
            </div>
            <div className="mt-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <span className="display text-2xl leading-none sm:text-3xl">{values[m].value}</span>
              <Change value={values[m].change} lowerIsBetter={m === 'bounce'} />
            </div>
          </button>
        ))}
      </div>
      <div className="px-4 pt-4 pb-3">
        <Lines
          points={stats.series.map((p) => ({ t: p.t, values: [metric === 'bounce' ? (p.bounce ?? 0) : p[metric]] }))}
          series={[{ key: metric, label: METRIC_WORDS[metric].label, color: 'var(--series)' }]}
          bucketMs={stats.bucketMs}
          format={format}
          label={`${METRIC_WORDS[metric].label} over the window`}
          height={240}
          area
        />
      </div>
    </Panel>
  )
}

/** The change from the window before: green when it's better, whichever way that is. */
function Change({ value, lowerIsBetter }: { value: number | null; lowerIsBetter?: boolean }) {
  if (value == null) return <span className="text-xs text-subtle" title="Nothing in the window before to compare with" />
  const up = value > 0
  const good = Math.abs(value) < 0.5 ? null : up !== !!lowerIsBetter
  const Icon = up ? ArrowUp : ArrowDown
  return (
    <span
      className={cn('tnum inline-flex items-center gap-0.5 text-xs font-medium', good === null ? 'text-muted-foreground' : good ? 'text-success' : 'text-error')}
      title="Against the window as long just before"
    >
      {Math.abs(value) >= 0.5 && <Icon className="size-3" />}
      {Math.abs(value) < 0.5 ? '0%' : `${Math.abs(value) >= 100 ? Math.round(Math.abs(value)) : Math.abs(value).toFixed(1)}%`}
    </span>
  )
}

/* ── lists ───────────────────────────────────────────────────── */

const TAB_WORDS: Partial<Record<WebDimension, string>> = {
  path: 'Pages',
  route: 'Routes',
  host: 'Hostnames',
  referrer: 'Referrers',
  utm_source: 'UTM',
  country: 'Countries',
  device: 'Devices',
  browser: 'Browsers',
  os: 'Operating systems',
  flag: 'Flags',
}

const UTM: WebDimension[] = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']

/** What a list says when it's empty, by why it would be. */
const EMPTY: Partial<Record<WebDimension, string>> = {
  route: "No routes: the Next.js component sends each page's route (/blog/[slug]), and so does <Analytics route={…} /> anywhere else.",
  referrer: 'Every visitor came direct, or from this site itself.',
  flag: 'No flags: they come with events whose options name them.',
}

function ListCard({
  stats,
  metric,
  filters,
  setFilter,
  tabs,
}: {
  stats: WebStats
  metric: WebMetric
  filters: WebFilters
  setFilter: AnalyticsNav['setFilter']
  tabs: WebDimension[]
}) {
  // UTM's five are one tab, with a choice of which.
  const top = tabs.filter((d) => !UTM.includes(d) || d === 'utm_source')
  const [tab, setTab] = useState<WebDimension>(tabs[0])
  const [utm, setUtm] = useState<WebDimension>('utm_source')
  const shown = tab === 'utm_source' ? utm : tab
  const rows = stats.lists[shown]
  const by: 'visitors' | 'views' = metric === 'views' ? 'views' : 'visitors'
  return (
    <Panel className="min-w-0">
      <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b px-3 py-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-0.5" role="tablist">
          {top.map((d) => (
            <button
              key={d}
              type="button"
              role="tab"
              aria-selected={tab === d}
              onClick={() => setTab(d)}
              className={cn(
                'h-8 rounded-md px-2.5 text-sm font-medium transition-colors',
                tab === d ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground',
                top.length === 1 && 'pointer-events-none bg-transparent px-2',
              )}
            >
              {TAB_WORDS[d] ?? DIMENSION_WORDS[d]}
            </button>
          ))}
          {tab === 'utm_source' && (
            <Select value={utm} onValueChange={(v) => setUtm(v as WebDimension)}>
              <SelectTrigger size="sm" className="ml-1 h-7 w-32 text-xs" aria-label="UTM parameter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {UTM.map((d) => (
                  <SelectItem key={d} value={d}>
                    {DIMENSION_WORDS[d].replace('UTM ', '')}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        <span className="pr-2 text-xs text-muted-foreground">{by === 'views' ? 'Page views' : 'Visitors'}</span>
      </div>
      <Rows dim={shown} rows={rows.slice(0, PANEL_ROWS)} all={rows} by={by} total={stats.totals[by]} filters={filters} setFilter={setFilter} />
    </Panel>
  )
}

function EventsCard({ stats, filters, setFilter }: { stats: WebStats; filters: WebFilters; setFilter: AnalyticsNav['setFilter'] }) {
  const rows = stats.lists.event
  const [how, setHow] = useState(false)
  return (
    <Panel className="min-w-0">
      <div className="flex min-h-12 items-center justify-between gap-3 border-b px-5 py-1.5">
        <h2 className="text-sm font-medium">Events</h2>
        <span className="flex gap-6 text-xs text-muted-foreground">
          <span className="w-14 text-right">Visitors</span>
          <span className="w-14 text-right">Total</span>
        </span>
      </div>
      {rows.length ? (
        <Rows dim="event" rows={rows.slice(0, PANEL_ROWS)} all={rows} by="visitors" total={stats.totals.visitors} filters={filters} setFilter={setFilter} second />
      ) : (
        <div className="flex flex-col items-start gap-2 px-5 py-6 text-sm text-muted-foreground">
          <p>No custom events in this window.</p>
          <button type="button" className="text-xs font-medium text-foreground underline-offset-4 hover:underline" onClick={() => setHow((v) => !v)}>
            {how ? 'Hide how' : 'How to send one'}
          </button>
          {how && (
            <div className="grid w-full gap-2">
              <CodeBlock code={EVENT_CODE} label="In the browser" />
              <CodeBlock code={SERVER_EVENT_CODE} label="In a function" />
            </div>
          )}
        </div>
      )}
      {filters.event && (
        <div className="border-t">
          <p className="px-5 pt-3 pb-1 text-xs font-medium text-muted-foreground">Properties of {filters.event}</p>
          {stats.properties.length ? (
            <ul className="px-2 pb-2">
              {stats.properties.map((p) => (
                <li key={`${p.key}\u0000${p.value}`} className="flex h-8 items-center gap-3 rounded-lg px-3 text-sm hover:bg-muted/60">
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-mono text-xs text-muted-foreground">{p.key}</span> <span className="text-foreground">{p.value}</span>
                  </span>
                  <span className="tnum w-14 shrink-0 text-right text-muted-foreground">{compact(p.visitors)}</span>
                  <span className="tnum w-14 shrink-0 text-right font-medium">{compact(p.count)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 pb-4 text-sm text-muted-foreground">This event was sent without properties.</p>
          )}
        </div>
      )}
    </Panel>
  )
}

/**
 * A list's rows: each filters the page by itself (or stops, when it's the
 * filter), copies its value from the button that shows on hover, and fills
 * behind with its share of the busiest row.
 */
function Rows({
  dim,
  rows,
  all,
  by,
  total,
  filters,
  setFilter,
  second,
}: {
  dim: WebDimension
  rows: WebRow[]
  all: WebRow[]
  by: 'visitors' | 'views'
  total: number
  filters: WebFilters
  setFilter: AnalyticsNav['setFilter']
  /** Events: visitors, then how many times it was sent. */
  second?: boolean
}) {
  const [open, setOpen] = useState(false)
  if (!rows.length) return <p className="px-5 py-6 text-sm text-muted-foreground">{EMPTY[dim] ?? 'Nothing in this window.'}</p>
  return (
    <>
      <RowList dim={dim} rows={rows} max={Math.max(1, ...all.map((r) => r[by]))} by={by} total={total} filters={filters} setFilter={setFilter} second={second} />
      {all.length > rows.length && (
        <div className="border-t px-3 py-2">
          <Button variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={() => setOpen(true)}>
            <Maximize2 />
            View all {all.length >= 100 ? 'top 100' : all.length}
          </Button>
        </div>
      )}
      <AllRows open={open} onOpenChange={setOpen} dim={dim} rows={all} by={by} total={total} filters={filters} setFilter={setFilter} second={second} />
    </>
  )
}

function RowList({
  dim,
  rows,
  max,
  by,
  total,
  filters,
  setFilter,
  second,
  onPick,
}: {
  dim: WebDimension
  rows: WebRow[]
  max: number
  by: 'visitors' | 'views'
  total: number
  filters: WebFilters
  setFilter: AnalyticsNav['setFilter']
  second?: boolean
  onPick?: () => void
}) {
  return (
    <ul className="flex flex-col gap-0.5 p-2">
      {rows.map((r) => {
        const active = filters[dim] === r.key
        const share = total ? (r[by] / total) * 100 : 0
        const pick = () => {
          setFilter(dim, active ? undefined : r.key)
          onPick?.()
        }
        return (
          <li key={r.key} className="group relative flex h-8 items-center rounded-lg text-sm">
            <span
              aria-hidden
              className={cn(
                'pointer-events-none absolute inset-y-0 left-0 rounded-lg transition-[width] duration-500',
                active ? 'bg-signal-soft ring-1 ring-signal-line' : 'bg-series-soft',
              )}
              style={{ width: `${Math.max(1.5, (r[by] / max) * 100)}%` }}
            />
            <button
              type="button"
              onClick={pick}
              title={
                active
                  ? `Stop filtering by this ${DIMENSION_WORDS[dim].toLowerCase()}`
                  : `Filter by this ${DIMENSION_WORDS[dim].toLowerCase()} (${share < 0.1 ? '<0.1' : share.toFixed(1)}% of ${by === 'views' ? 'page views' : 'visitors'})`
              }
              className="relative flex h-full min-w-0 flex-1 items-center gap-2 rounded-lg px-3 text-left outline-none hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <span className="min-w-0 flex-1 truncate text-foreground">{label(dim, r.key)}</span>
            </button>
            <FilterButton what={DIMENSION_WORDS[dim].toLowerCase()} active={active} onClick={pick} />
            <CopyButton text={r.key} />
            {second && <span className="tnum relative w-14 shrink-0 text-right text-muted-foreground">{compact(r.visitors)}</span>}
            <span className="tnum relative w-16 shrink-0 pr-3 text-right font-medium text-foreground">{compact(second ? r.views : r[by])}</span>
          </li>
        )
      })}
    </ul>
  )
}

/** Every row of a list, in a dialog, with a search. */
function AllRows({
  open,
  onOpenChange,
  dim,
  rows,
  by,
  total,
  filters,
  setFilter,
  second,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  dim: WebDimension
  rows: WebRow[]
  by: 'visitors' | 'views'
  total: number
  filters: WebFilters
  setFilter: AnalyticsNav['setFilter']
  second?: boolean
}) {
  const [find, setFind] = useState('')
  const shown = useMemo(() => {
    const f = find.trim().toLowerCase()
    return f ? rows.filter((r) => r.key.toLowerCase().includes(f) || (dim === 'country' && countryName(r.key).toLowerCase().includes(f))) : rows
  }, [rows, find, dim])
  const title = dim === 'event' ? 'Events' : (TAB_WORDS[dim] ?? DIMENSION_WORDS[dim])
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-3 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {rows.length >= 100 ? 'The top 100' : `All ${rows.length}`}, by {by === 'views' ? 'page views' : 'visitors'}. Pick one to filter the page by it.
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find…" className="pl-9" aria-label="Find a row" />
        </div>
        <div className="scroll-thin -mx-2 min-h-0 flex-1 overflow-y-auto">
          {shown.length ? (
            <RowList
              dim={dim}
              rows={shown}
              max={Math.max(1, ...rows.map((r) => r[by]))}
              by={by}
              total={total}
              filters={filters}
              setFilter={setFilter}
              second={second}
              onPick={() => onOpenChange(false)}
            />
          ) : (
            <p className="px-4 py-6 text-sm text-muted-foreground">Nothing matches.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Filter the page by a row, beside its copy button: the row itself does it too, but nothing showed that. */
function FilterButton({ what, active, onClick }: { what: string; active: boolean; onClick: () => void }) {
  const Icon = active ? FilterX : Filter
  return (
    <button
      type="button"
      aria-label={active ? `Stop filtering by this ${what}` : `Filter by this ${what}`}
      title={active ? 'Stop filtering' : 'Filter'}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'relative flex size-6 shrink-0 items-center justify-center rounded-md transition hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100',
        active ? 'text-signal-ink opacity-100' : 'text-subtle opacity-0',
      )}
    >
      <Icon className="size-3.5" />
    </button>
  )
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      aria-label={`Copy ${text}`}
      title="Copy"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true)
          setTimeout(() => setDone(false), 1200)
        })
      }}
      className={cn(
        'relative mr-1 flex size-6 shrink-0 items-center justify-center rounded-md text-subtle opacity-0 transition hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100',
        done && 'opacity-100',
      )}
    >
      {done ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
    </button>
  )
}

const DEVICE_ICON: Record<string, typeof Monitor> = { Desktop: Monitor, Mobile: Smartphone, Tablet }

/** A row's value as the page shows it: a flag and a name for a country, a path in mono... */
function label(dim: WebDimension, key: string, plain = false): ReactNode {
  switch (dim) {
    case 'country':
      return (
        <span className="inline-flex min-w-0 items-center gap-2">
          <span aria-hidden>{flag(key)}</span>
          <span className="truncate">{countryName(key)}</span>
        </span>
      )
    case 'path':
    case 'route':
    case 'host':
      return <span className="font-mono text-xs">{key}</span>
    case 'referrer':
      return plain ? (
        key
      ) : (
        <span className="inline-flex min-w-0 items-center gap-2">
          <Globe className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{key}</span>
        </span>
      )
    case 'device': {
      const Icon = DEVICE_ICON[key]
      return plain || !Icon ? (
        key
      ) : (
        <span className="inline-flex items-center gap-2">
          <Icon className="size-3.5 shrink-0 text-muted-foreground" />
          {key}
        </span>
      )
    }
    case 'flag': {
      const f = flagOf(key)
      if (!f) return key
      return (
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span className="truncate">{f.name}</span>
          <span className="font-mono text-xs text-muted-foreground">= {f.value}</span>
        </span>
      )
    }
    default:
      return key
  }
}

/* ── off, and how to start ───────────────────────────────────── */

/** Data from before it was switched off: the page shows it, and says nothing new comes in. */
function OffNotice() {
  return (
    <Panel className="px-5 py-3.5 text-sm text-muted-foreground">
      <span className="font-medium text-foreground">Web Analytics is off.</span> What's here came in while it was on. Pages that load the script get an empty one until
      it's enabled again, at the top right.
    </Panel>
  )
}

/** Switch a project's Web Analytics on or off. The routers apply it within seconds: no redeploy, though pages need the script to count. */
function useAnalyticsToggle(project: string) {
  const client = useQueryClient()
  const may = changesProjects(useRole())
  const [busy, setBusy] = useState(false)
  const flip = async (enabled: boolean) => {
    setBusy(true)
    try {
      const r = await saveAnalytics({ data: { project, enabled } })
      if (!r.ok) {
        toast.error(enabled ? "Web Analytics wasn't enabled" : "Web Analytics wasn't disabled", { description: r.error, duration: 15_000 })
        return
      }
      client.setQueryData(q.projectNames().queryKey, (old: ProjectRef[] | undefined) => old?.map((p) => (p.name === project ? { ...p, analytics: enabled } : p)))
      client.setQueryData(q.settings(project).queryKey, (old) => (old ? { ...old, analytics: enabled } : old))
      void client.invalidateQueries({ queryKey: ['web', project] })
      void client.invalidateQueries({ queryKey: ['project-names'] })
      toast.success(enabled ? 'Web Analytics is on' : 'Web Analytics is off', {
        description: enabled
          ? 'The routers count page views within seconds, from pages that load the script.'
          : 'The routers stop counting within seconds. What was counted stays.',
      })
    } catch (e) {
      toast.error("Web Analytics didn't change", { description: (e as Error).message, duration: 15_000 })
    } finally {
      setBusy(false)
    }
  }
  return { may, busy, flip }
}

/** Enable while it's off; once it's on, a menu with Disable. Nothing for those who can't change the project. */
function AnalyticsToggle({ project, on }: { project: string; on: boolean }) {
  const { may, busy, flip } = useAnalyticsToggle(project)
  if (!may) return null
  if (!on) {
    return (
      <Button disabled={busy} onClick={() => flip(true)}>
        {busy ? 'Enabling…' : 'Enable'}
      </Button>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" disabled={busy} aria-label="Web Analytics options">
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem variant="destructive" onSelect={() => void flip(false)}>
          Disable Web Analytics
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/* ── before the first page view: the steps in a row, and the page as it will look ── */

const noop = () => {}

/**
 * What a project with no page views yet needs: install the package, add it for
 * the framework, deploy. One row from a tablet's width, a column on a phone.
 * Enabling it is the header's (AnalyticsControls), as on Vercel.
 */
function SetUp({ framework, on }: { framework?: Framework; on: boolean }) {
  const [key, setKey] = useState(() => guideFor(framework))
  const [manager, setManager] = useState<Manager>('npm')
  const guide = GUIDES.find((g) => g.key === key) ?? GUIDES[GUIDES.length - 1]
  return (
    <Panel className="min-w-0 overflow-hidden border-signal-line">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-signal-line bg-signal-soft px-4 py-3 sm:px-5">
        <h2 className="text-sm font-semibold text-foreground">Set up Web Analytics</h2>
        <p className="text-sm text-muted-foreground">{on ? 'This goes away once the first page view comes in.' : 'No cookies, and nothing goes to anyone else.'}</p>
        {on ? (
          <span className="inline-flex items-center gap-2 text-sm font-medium text-signal-ink sm:ml-auto">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-signal opacity-60" />
              <span className="relative inline-flex size-2 rounded-full bg-signal" />
            </span>
            Waiting for the first page view…
          </span>
        ) : (
          <span className="text-sm font-medium text-signal-ink sm:ml-auto">Off: Enable it at the top right. Counting starts at once.</span>
        )}
      </div>
      {/* The lines between the steps are the gap, on the border colour. In a narrow row the code wraps rather than hides. */}
      <ol className="grid gap-px bg-border md:grid-cols-[minmax(0,1fr)_minmax(0,1.65fr)_minmax(0,0.9fr)]">
        <Step
          n={1}
          title="Install"
          aside={
            guide.package && (
              <Select value={manager} onValueChange={(v) => setManager(v as Manager)}>
                <SelectTrigger size="sm" className="w-[4.75rem] text-xs" aria-label="Package manager">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MANAGERS.map((m) => (
                    <SelectItem key={m.value} value={m.value}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )
          }
        >
          {guide.package ? (
            <>
              <Command code={MANAGERS.find((m) => m.value === manager)!.install} />
              <p className="text-xs text-muted-foreground">
                Already on{' '}
                <code className="font-mono">
                  <Breakable code={VERCEL_PACKAGE} />
                </code>
                ? It works as is.
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing to install: the script tag is enough.</p>
          )}
        </Step>
        <Step
          n={2}
          title="Add it"
          aside={
            <Select value={key} onValueChange={setKey}>
              <SelectTrigger size="sm" className="w-44 text-xs" aria-label="Framework">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                {GUIDES.map((g) => (
                  <SelectItem key={g.key} value={g.key}>
                    {g.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        >
          <Snippet code={guide.code} label={guide.where ? `${guide.file}, ${guide.where}` : guide.file} />
        </Step>
        <Step n={3} title="Deploy">
          <Command code="forkrail deploy --prod" />
          <p className="text-xs text-muted-foreground">Views show here seconds after the first visit.</p>
        </Step>
      </ol>
    </Panel>
  )
}

function Step({ n, title, aside, children }: { n: number; title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <li className="flex min-w-0 flex-col gap-2.5 bg-card px-4 py-4 md:px-3 lg:px-4 min-[1440px]:px-5">
      {/* The picker goes under the title when the column is too narrow for both. */}
      <div className="flex min-h-8 flex-wrap items-center gap-x-2.5 gap-y-2">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-signal text-xs font-semibold text-signal-foreground">{n}</span>
        <h3 className="flex-1 text-sm leading-8 font-semibold whitespace-nowrap">{title}</h3>
        {aside}
      </div>
      {children}
    </li>
  )
}

/** Copy text, with a tick for a moment after. */
function CopyIcon({ text, label: what }: { text: string; label: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      aria-label={`Copy ${what}`}
      title="Copy"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true)
          setTimeout(() => setDone(false), 1200)
        })
      }}
      className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
    >
      {done ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
    </button>
  )
}

/** The setup's code: 13px where the row is wide enough for it whole, smaller in a narrow row, wrapping rather than hiding what doesn't fit. */
const CODE_TEXT = 'scroll-thin overflow-x-auto text-xs whitespace-pre-wrap md:text-[11px] lg:text-xs min-[1440px]:text-[13px]'

/** Code that wraps only at its spaces and after a slash, so `--prod` or a package's name never splits mid-word. */
function Breakable({ code }: { code: string }) {
  return code.split(/( +|\n)/).map((part, i) =>
    !part || part === '\n' || part.trim() === '' ? (
      part
    ) : (
      <span key={i} className="whitespace-nowrap">
        {part.split(/(?<=\/)/).map((piece, j) => (j ? [<wbr key={`b${j}`} />, piece] : piece))}
      </span>
    ),
  )
}

/** A one-line command, copied whole. */
/**
 * A command and its copy button. The code is never narrower than its longest word, so in a tight
 * column the button drops under the code instead of squeezing a word in half.
 */
function Command({ code }: { code: string }) {
  const longest = Math.max(...code.split(/\s+/).flatMap((word) => word.split(/(?<=\/)/).map((piece) => piece.length)))
  return (
    <div className="flex min-h-10 min-w-0 flex-wrap items-center gap-1 rounded-lg border bg-muted/40 py-1 pr-1 pl-3">
      <code className={cn('flex-1 py-1 font-mono text-foreground', CODE_TEXT)} style={{ minWidth: `${longest + 0.5}ch` }}>
        <Breakable code={code} />
      </code>
      <span className="ml-auto">
        <CopyIcon text={code} label={code} />
      </span>
    </div>
  )
}

/** A few lines of code under the file they go in, copied whole from the caption's button. */
function Snippet({ code, label: caption }: { code: string; label: string }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border bg-muted/40">
      <div className="flex h-8 items-center gap-2 border-b pr-1 pl-3">
        <p className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{caption}</p>
        <CopyIcon text={code} label="the code" />
      </div>
      <pre className={cn('px-3 py-2.5 font-mono leading-relaxed text-foreground', CODE_TEXT)}>
        <Breakable code={code} />
      </pre>
    </div>
  )
}

/** The page as it will look, with made-up figures, faded and out of reach until real ones come in. */
function Example({ stats, metric }: { stats: WebStats; metric: WebMetric }) {
  return (
    <section aria-label="Example" className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
        <Tag tone="signal" className="h-6">
          Example
        </Tag>
        <span className="text-muted-foreground">This is the page once page views come in. The figures below are made up.</span>
      </div>
      <div inert aria-hidden className="flex min-w-0 flex-col gap-4 opacity-70 select-none [mask-image:linear-gradient(to_bottom,#000_62%,transparent_98%)]">
        <Dashboard stats={stats} metric={metric} filters={{}} setMetric={noop} setFilter={noop} />
      </div>
    </section>
  )
}

export function CodeBlock({ code, label: caption }: { code: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <div className="group relative min-w-0 overflow-hidden rounded-lg border bg-muted/40">
      {caption && <p className="border-b px-3 py-1.5 font-mono text-2xs text-muted-foreground">{caption}</p>}
      <pre className="scroll-thin overflow-x-auto p-3 pr-11 font-mono text-xs leading-relaxed text-foreground">{code}</pre>
      <button
        type="button"
        aria-label="Copy"
        title="Copy"
        onClick={() => {
          void navigator.clipboard?.writeText(code).then(() => {
            setDone(true)
            setTimeout(() => setDone(false), 1200)
          })
        }}
        className={cn(
          'absolute right-1.5 flex size-7 items-center justify-center rounded-md bg-card/80 text-muted-foreground transition-colors hover:bg-card hover:text-foreground',
          caption ? 'top-9' : 'top-1.5',
        )}
      >
        {done ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
      </button>
    </div>
  )
}

export function AnalyticsSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Panel className="p-5">
        <ChartSkeleton height={300} />
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <PanelSkeleton rows={8} header />
        <PanelSkeleton rows={8} header />
      </div>
    </div>
  )
}
