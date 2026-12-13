import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, Info } from 'lucide-react'
import { Fragment, useMemo, useState, type ReactNode } from 'react'

import { Legend, MonthColumns, TrendLine, type Series } from '#/components/charts'
import { Page, PageHeader, Panel, PanelHeader, Segmented, Stat, Tag } from '#/components/common'
import { ProjectLogo } from '#/components/project-logo'
import { ProjectName, useProjectTitles } from '#/components/project-name'
import { UsageBudget } from '#/components/spend'
import { Bone, ChartSkeleton, PageSkeleton } from '#/components/skeletons'
import { UsageControls, type UsageNav } from '#/components/usage-controls'
import { ByProject } from '#/components/usage-projects'
import { Button } from '#/components/ui/button'
import { Skeleton } from '#/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip'
import { q } from '#/lib/api'
import { allowanceQuantity, freeOn, freeTotals, taxPercent, taxTotals } from '#/lib/allowances'
import type { FreeAllowance, Usage, UsageEnv, UsageItem, UsagePart, UsagePeriodQuery, UsageQuery } from '#/lib/data/types'
import { day, usd, usdShort } from '#/lib/format'
import { projectStates, share as budgetShare } from '#/lib/spend'
import {
  USAGE_GROUPS,
  billPace,
  filterUsage,
  fixedMonthly,
  isUsageEnv,
  monthPace,
  normalizeUsagePeriodQuery,
  normalizeUsageQuery,
  resolveUsageWindow,
  usageQuantity,
  usageUnitName,
} from '#/lib/usage'
import { cn } from '#/lib/utils'

type BreakdownView = 'item' | 'project' | 'day'

type Search = {
  item?: string
  period?: string
  from?: string
  to?: string
  env?: UsageEnv
  projects?: string
  view?: BreakdownView
}

const isView = (v: unknown): v is BreakdownView => v === 'item' || v === 'project' || v === 'day'

function parseProjectsParam(v: unknown): string[] {
  if (typeof v !== 'string' || !v.trim()) return []
  return [...new Set(v.split(',').map((s) => s.trim()).filter((s) => /^[a-z0-9-]{1,40}$/.test(s)))].sort()
}

function periodFromSearch(s: Search): UsagePeriodQuery {
  return normalizeUsagePeriodQuery({ period: s.period, from: s.from, to: s.to })
}

function queryFromSearch(s: Search): UsageQuery {
  return normalizeUsageQuery({
    period: s.period,
    from: s.from,
    to: s.to,
    env: s.env,
    projects: parseProjectsParam(s.projects),
  })
}

/*
 * What the period has cost, by what was used and by project. Scope controls
 * (billing period or custom date range, environment, single/multi-project) sit
 * at the top right so they visibly govern the summary figures, chart and
 * breakdown below. Only period changes fetch from the server; environment and
 * project filters run instantaneously on the client against the period's slices.
 */
export const Route = createFileRoute('/_app/usage')({
  validateSearch: (search: Record<string, unknown>): Search => {
    const projects = parseProjectsParam(search.projects)
    const norm = normalizeUsageQuery({
      period: typeof search.period === 'string' ? search.period : undefined,
      from: typeof search.from === 'string' ? search.from : undefined,
      to: typeof search.to === 'string' ? search.to : undefined,
      env: isUsageEnv(search.env) ? search.env : undefined,
      projects,
    })
    return {
      ...(typeof search.item === 'string' && search.item ? { item: search.item } : {}),
      ...(norm.period ? { period: norm.period } : {}),
      ...(norm.from ? { from: norm.from } : {}),
      ...(norm.to ? { to: norm.to } : {}),
      ...(norm.env ? { env: norm.env } : {}),
      ...(norm.projects?.length ? { projects: norm.projects.join(',') } : {}),
      ...(isView(search.view) && search.view !== 'item' ? { view: search.view } : {}),
    }
  },
  loaderDeps: ({ search }) => periodFromSearch(search),
  loader: ({ context, deps }) => {
    void context.queryClient.prefetchQuery(q.usage(deps))
    void context.queryClient.prefetchQuery(q.spend())
    void context.queryClient.prefetchQuery(q.projectNames())
  },
  pendingComponent: UsagePending,
  head: () => ({ meta: [{ title: 'Usage – forkrail' }] }),
  component: UsagePage,
})

const DAY = 86_400_000

/**
 * Functions are the signal's iris, data transfer the tints, and the fixed platform
 * costs greys: the eye splits the stack into what moves and what doesn't
 * before it reads a label.
 */
const COLOR: Record<string, string> = {
  duration: 'var(--series)',
  invocations: 'color-mix(in oklch, var(--series) 55%, var(--card))',
  images: 'color-mix(in oklch, var(--series) 70%, var(--tint-teal))',
  'cache-reads': 'color-mix(in oklch, var(--tint-teal) 70%, var(--series))',
  'cache-writes': 'color-mix(in oklch, var(--tint-teal) 40%, var(--card))',
  'image-cache-reads': 'color-mix(in oklch, var(--series) 35%, var(--tint-teal))',
  builds: 'color-mix(in oklch, var(--series) 30%, var(--card))',
  storage: 'var(--tint-blue)',
  upkeep: 'color-mix(in oklch, var(--neutral) 25%, var(--baseline))',
  transfer: 'var(--tint-teal)',
  'network-transfer': 'var(--tint-rose)',
  'origin-transfer': 'color-mix(in oklch, var(--tint-teal) 50%, var(--card))',
  routing: 'var(--neutral)',
  network: 'color-mix(in oklch, var(--neutral) 70%, var(--baseline))',
  logs: 'color-mix(in oklch, var(--neutral) 40%, var(--baseline))',
  other: 'var(--warning)',
  tax: 'color-mix(in oklch, var(--warning) 55%, var(--card))',
}
const colorOf = (key: string) => COLOR[key] ?? 'var(--neutral)'

const PROJECT_PALETTE = [
  'var(--series)',
  'var(--tint-teal)',
  'var(--tint-blue)',
  'var(--tint-rose)',
  'color-mix(in oklch, var(--series) 48%, var(--card))',
  'color-mix(in oklch, var(--tint-teal) 42%, var(--card))',
]

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
/** Dollars, exact: a cost too small for a cent still shows as something. */
const money = (v: number) => (v > 0 && v < 0.005 ? '<$0.01' : usd(v))
const percent = (part: number, whole: number) => {
  const p = whole > 0 ? (part / whole) * 100 : 0
  return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`
}

/** An axis' dollars: as many decimals as its steps need, the same on every tick. */
function axisMoney(max: number) {
  const digits = max >= 20 ? 0 : max >= 0.04 ? 2 : max >= 0.004 ? 3 : 4
  return (v: number) => (v === 0 ? '$0' : `$${v.toFixed(digits)}`)
}
function axisNumber(max: number) {
  const short = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
  const digits = max >= 20 ? 0 : max >= 2 ? 1 : max >= 0.04 ? 2 : 3
  return (v: number) => (v === 0 ? '0' : max >= 10_000 ? short.format(v) : v.toFixed(digits))
}

const weekdayFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' })

/** Where the period stands: last active day, first active day, pace (for current month), free allowances and tax. */
function periodOf(u: Usage) {
  const today = u.complete ? Math.max(0, u.days.length - 1) : Math.min(u.days.length - 1, Math.max(0, Math.floor((u.to - u.from) / DAY)))
  const first = Math.min(today, Math.max(0, Math.floor((u.since - u.from) / DAY)))
  const pace = (i: UsageItem) => (i.fixed ? billPace(0, i.usd, i.monthly, u) : monthPace(i.usd, u))
  const of = (fixed: boolean) => sum(u.items.filter((i) => i.fixed === fixed).map((i) => i.usd))
  const free = freeTotals(u)
  const listPace = billPace(of(false), of(true), fixedMonthly(u), u)
  const tax = taxTotals(u, listPace)
  const paceAll = Math.max(0, listPace - free.month) + tax.month
  return { today, first, pace, paceAll, free, tax }
}

/** Dollars taken off: "−$4.59". */
const minus = (v: number) => `−${money(v)}`

function UsagePage() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const periodQuery = useMemo(() => periodFromSearch(search), [search.period, search.from, search.to])
  const query = useMemo(() => queryFromSearch(search), [search.period, search.from, search.to, search.env, search.projects])

  // Initial period suspends for SSR hydration; subsequent period switches show skeleton loading while fetching
  // (never showing stale numbers from another month). Project & environment changes filter instantaneously client-side.
  const [firstPeriod] = useState(periodQuery)
  const { data: initial } = useSuspenseQuery({
    ...q.usage(firstPeriod),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const { data, isFetching, isError, error, refetch } = useQuery(q.usage(periodQuery))

  const setSearch = (patch: Partial<Search>, replace = true) =>
    void navigate({
      search: (prev) => ({ ...prev, ...patch }),
      replace,
      resetScroll: false,
    })

  const nav: UsageNav = {
    setPeriod: (period, custom) =>
      setSearch({
        period,
        from: period === 'custom' ? custom?.from : undefined,
        to: period === 'custom' ? custom?.to : undefined,
      }),
    setEnv: (env) => setSearch({ env: env === 'all' ? undefined : env }),
    setProjects: (projects) => setSearch({ projects: projects.length ? [...new Set(projects)].sort().join(',') : undefined }),
  }

  const setView = (view: BreakdownView) => setSearch({ view: view === 'item' ? undefined : view })
  const baseSearch: Omit<Search, 'item'> = {
    period: search.period,
    from: search.from,
    to: search.to,
    env: search.env,
    projects: search.projects,
    view: search.view,
  }

  const u = useMemo(
    () => (data ? filterUsage(data.usage, query.env ?? 'all', query.projects ?? []) : null),
    [data, query.env, query.projects],
  )

  if (!data || !u) {
    const now = initial.now
    const w = resolveUsageWindow(query, now)
    return (
      <Page>
        <PageHeader
          title="Usage"
          description={isError ? `Couldn't load usage for ${w.label}.` : `Loading usage for ${w.label} (${w.shortRange})…`}
          actions={<UsageControls query={query} now={now} allProjects={initial.usage.allProjects ?? []} nav={nav} loading={!isError} />}
          className="lg:flex-nowrap lg:items-start"
          actionsClassName="sm:ml-auto lg:shrink-0"
        />
        {isError ? (
          <Panel className="px-5 py-10 text-center">
            <p className="text-sm font-medium text-foreground">Couldn&apos;t load {w.label}</p>
            <p className="mt-1 text-xs text-muted-foreground">{error instanceof Error ? error.message : 'Something went wrong.'}</p>
            <Button variant="outline" size="sm" className="mt-4" onClick={() => void refetch()}>
              Try again
            </Button>
          </Panel>
        ) : (
          <UsageBodySkeleton />
        )}
      </Page>
    )
  }

  const picked = search.item ? u.items.find((i) => i.key === search.item) : undefined

  return picked ? (
    <ItemView u={u} now={data.now} item={picked} query={query} nav={nav} backSearch={baseSearch} fetching={isFetching} />
  ) : (
    <Overview
      u={u}
      now={data.now}
      query={query}
      nav={nav}
      view={search.view ?? 'item'}
      setView={setView}
      baseSearch={baseSearch}
      fetching={isFetching}
    />
  )
}

/* ── the period overview ─────────────────────────────────────── */

function Overview({
  u,
  now,
  query,
  nav,
  view,
  setView,
  baseSearch,
  fetching,
}: {
  u: Usage
  now: number
  query: UsageQuery
  nav: UsageNav
  view: BreakdownView
  setView: (v: BreakdownView) => void
  baseSearch: Omit<Search, 'item'>
  fetching: boolean
}) {
  const [mode, setMode] = useState<'daily' | 'cumulative'>('daily')
  const [stackBy, setStackBy] = useState<'item' | 'project'>('item')
  const title = useProjectTitles()
  const w = useMemo(() => resolveUsageWindow(query, now), [query, now])

  const env = u.env ?? 'all'
  const selectedProjects = u.selectedProjects ?? []
  const scoped = env !== 'all' || selectedProjects.length > 0
  const isCurrent = u.isCurrentMonth ?? true
  const complete = u.complete ?? false

  const m = periodOf(u)
  const metered = u.items.filter((i) => !i.fixed)
  const fixedItems = u.items.filter((i) => i.fixed)
  const usage = sum(metered.map((i) => i.usd))
  const fixed = sum(fixedItems.map((i) => i.usd))
  const list = usage + fixed
  const free = m.free.usd
  const tax = m.tax.usd
  const total = Math.max(0, list - free) + tax

  // Project stacking is meaningful whenever >1 project is in the current scope.
  const canStackByProject = (u.projects?.length ?? 0) > 1
  const effectiveStack = stackBy === 'project' && canStackByProject ? 'project' : 'item'

  // Build chart series & daily values. When scoped by projects or environment, draw only the selected metered usage so fixed grey bars don't dwarf small selections.
  const { series, values, legendSeries, chartHasData, chartPeak } = useMemo(() => {
    if (effectiveStack === 'project') {
      const projs = (u.projects ?? []).filter((p) => p.usd > 0)
      const top = projs.slice(0, 5)
      const rest = projs.slice(5)
      const s: Series[] = []
      const v: number[][] = []
      if (!scoped && fixed > 0) {
        const sharedDaily = u.days.map((_, d) => sum(u.items.filter((i) => i.fixed || i.group === 'database').map((i) => i.daily[d] ?? 0)))
        s.push({ key: '__shared', label: 'Shared platform', color: 'var(--neutral)' })
        v.push(sharedDaily)
      }
      if (rest.length) {
        const restDaily = u.days.map((_, d) => sum(rest.map((p) => p.daily[d] ?? 0)))
        s.push({ key: '__other_projects', label: `Other (${rest.length})`, color: PROJECT_PALETTE[5] })
        v.push(restDaily)
      }
      const topReversed = [...top].reverse()
      topReversed.forEach((p, idx) => {
        const colorIdx = top.length - 1 - idx
        s.push({ key: p.project, label: title(p.project), color: PROJECT_PALETTE[colorIdx % PROJECT_PALETTE.length] })
        v.push(p.daily)
      })
      if (!scoped && tax > 0) {
        s.push({ key: 'tax', label: 'Tax', color: colorOf('tax') })
        v.push(m.tax.daily)
      }
      const leg: Series[] = [
        ...top.map((p, idx) => ({ key: p.project, label: title(p.project), color: PROJECT_PALETTE[idx % PROJECT_PALETTE.length] })),
        ...(rest.length ? [{ key: '__other_projects', label: `Other (${rest.length})`, color: PROJECT_PALETTE[5] }] : []),
        ...(!scoped && fixed > 0 ? [{ key: '__shared', label: 'Shared platform', color: 'var(--neutral)' }] : []),
        ...(!scoped && tax > 0 ? [{ key: 'tax', label: 'Tax', color: colorOf('tax') }] : []),
      ]
      const peakVal = mode === 'daily' ? Math.max(0, ...u.days.map((_, d) => sum(v.map((row) => row[d] ?? 0)))) : scoped ? usage : list + tax
      return { series: s, values: v, legendSeries: leg, chartHasData: scoped ? usage > 0 : list > 0, chartPeak: peakVal }
    }

    const stack = scoped ? metered.filter((i) => i.usd > 0) : [...[...fixedItems].reverse(), ...metered.filter((i) => i.usd > 0)]
    const s: Series[] = stack.map((i) => ({ key: i.key, label: i.label, color: colorOf(i.key) }))
    const v = stack.map((i) => i.daily)
    if (!scoped && tax > 0) {
      s.push({ key: 'tax', label: 'Tax', color: colorOf('tax') })
      v.push(m.tax.daily)
    }
    const leg: Series[] = [
      ...(scoped ? metered.filter((i) => i.usd > 0) : u.items.filter((i) => i.fixed || i.usd > 0)).map((i) => ({ key: i.key, label: i.label, color: colorOf(i.key) })),
      ...(!scoped && tax > 0 ? [{ key: 'tax', label: 'Tax', color: colorOf('tax') }] : []),
    ]
    const peakVal = mode === 'daily' ? Math.max(0, ...u.days.map((_, d) => sum(v.map((row) => row[d] ?? 0)))) : scoped ? usage : list + tax
    return { series: s, values: v, legendSeries: leg, chartHasData: scoped ? usage > 0 : list > 0, chartPeak: peakVal }
  }, [effectiveStack, u, fixed, fixedItems, metered, scoped, tax, m.tax.daily, title, mode, usage, list])

  const description = useMemo(() => {
    const scopeName =
      selectedProjects.length === 1
        ? title(selectedProjects[0])
        : selectedProjects.length === 2
          ? `${title(selectedProjects[0])} and ${title(selectedProjects[1])}`
          : selectedProjects.length > 2
            ? `${selectedProjects.length} selected projects`
            : 'your projects'
    const envWord = env === 'production' ? 'Production usage' : env === 'preview' ? 'Preview usage' : scoped ? 'Metered usage' : null
    if (envWord) {
      return isCurrent ? `${envWord} for ${scopeName}, from ${day(u.since)} to today.` : `${envWord} for ${scopeName}, ${w.kind === 'custom' ? w.label : w.shortRange}.`
    }
    if (isCurrent) return `What your projects have cost this month, from ${day(u.since)} to today.`
    if (w.kind === 'month') return `What your projects cost in ${w.label}, ${w.shortRange}.`
    return `What your projects cost over ${w.label.toLowerCase()} (${w.shortRange}).`
  }, [selectedProjects, env, scoped, isCurrent, u.since, w, title])

  const itemSearch = (itemKey: string, overrideProjects?: string[]): Search => ({
    ...baseSearch,
    item: itemKey,
    ...(overrideProjects ? { projects: overrideProjects.join(',') } : {}),
  })

  return (
    <Page>
      <PageHeader
        title="Usage"
        description={description}
        actions={<UsageControls query={query} now={now} allProjects={u.allProjects ?? []} nav={nav} loading={fetching} />}
        className="lg:flex-nowrap lg:items-start"
        actionsClassName="sm:ml-auto lg:shrink-0"
      />

      <div className={cn('transition-opacity', fetching && 'opacity-75')}>
        {/* Summary strip: Fixed and Free allowances depend only on the time range; Usage reflects the selected projects and environment. */}
        <Panel className="mb-4 overflow-hidden">
          <dl
            className={cn(
              'grid',
              free > 0
                ? 'grid-cols-1 divide-y sm:grid-cols-2 sm:divide-y-0 xl:grid-cols-4 [&>div]:sm:border-b [&>div]:sm:odd:border-r [&>div:nth-last-child(-n+2)]:sm:border-b-0 [&>div]:xl:border-b-0 [&>div]:xl:border-r [&>div:last-child]:xl:border-r-0'
                : 'grid-cols-1 divide-y sm:grid-cols-3 sm:divide-x sm:divide-y-0',
            )}
          >
            <Figure
              label={isCurrent ? 'So far this month' : w.kind === 'month' ? `Total for ${w.label}` : w.label}
              value={usd(total)}
              note={
                isCurrent
                  ? `on pace for ${usdShort(m.paceAll)}${tax > 0 ? ', tax included' : ''}`
                  : `${w.shortRange}${tax > 0 ? ', tax included' : ''}`
              }
              lead
            />
            <Figure
              swatch="bg-series"
              label={
                scoped && selectedProjects.length === 1 ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span>Usage</span>
                    <span className="text-subtle">·</span>
                    <span className="truncate text-foreground">
                      <ProjectName id={selectedProjects[0]} />
                    </span>
                  </span>
                ) : (
                  'Usage'
                )
              }
              value={money(usage)}
              note={
                scoped
                  ? `${percent(usage, u.allUsageUsd ?? usage)} of all usage${isCurrent ? ` · ~${usdShort(monthPace(usage, u))}/mo` : ''}`
                  : `${percent(usage, list)}, grows with traffic`
              }
            >
              {isCurrent && !scoped && <UsageBudget />}
              {isCurrent && selectedProjects.length === 1 && <SingleProjectBudget project={selectedProjects[0]} spent={usage} />}
            </Figure>
            <Figure
              swatch="bg-neutral"
              label="Fixed"
              value={money(fixed)}
              note={scoped ? 'same every day, shared' : `${percent(fixed, list)}, the same every day`}
            />
            {free > 0 && (
              <Figure
                swatch="bg-success"
                label="Free allowances"
                value={minus(free)}
                note={scoped ? 'account-wide' : `${percent(free, list)} taken off`}
              />
            )}
          </dl>
          <div className="flex h-1 gap-px" role="img" aria-label={`Usage ${money(usage)}, fixed ${money(fixed)}`}>
            {usage > 0 && <span className="bg-series" style={{ flexGrow: usage }} />}
            {fixed > 0 && <span className="bg-neutral" style={{ flexGrow: fixed }} />}
            {list === 0 && <span className="flex-1 bg-muted" />}
          </div>
        </Panel>

        <Panel className="mb-4">
          <PanelHeader
            title={mode === 'daily' ? 'Cost per day' : 'Running total'}
            description={
              scoped
                ? `Days are UTC.${complete ? '' : ' Today is still filling.'} Metered usage for this selection; fixed costs (${money(fixed)}) apply to all projects.`
                : complete
                  ? free > 0
                    ? 'Days are UTC. The hatched part is free.'
                    : 'Days are UTC.'
                  : free > 0
                    ? 'Days are UTC. Today is still filling. The hatched part is free.'
                    : 'Days are UTC. Today is still filling.'
            }
            actions={
              <>
                {canStackByProject && (
                  <Segmented
                    label="Stack by"
                    value={effectiveStack}
                    onChange={setStackBy}
                    options={[
                      { value: 'item', label: 'By item' },
                      { value: 'project', label: 'By project' },
                    ]}
                  />
                )}
                <Segmented
                  label="Chart"
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: 'daily', label: 'Daily' },
                    { value: 'cumulative', label: 'Cumulative' },
                  ]}
                />
              </>
            }
          />
          <div className="p-5">
            {chartHasData ? (
              <>
                <MonthColumns
                  days={u.days}
                  series={series}
                  values={values}
                  upto={m.today}
                  cumulative={mode === 'cumulative'}
                  cumulativeLabel={isCurrent ? 'month to date' : 'running total'}
                  format={axisMoney(chartPeak)}
                  tip={money}
                  label={effectiveStack === 'project' ? 'Cost per day, by project' : 'Cost per day, by item'}
                  covered={!scoped && free > 0 ? { label: 'Free allowances', values: m.free.daily } : undefined}
                />
                <Legend series={legendSeries} className="mt-4" />
              </>
            ) : (
              <Empty>
                {scoped ? 'Nothing matches this selection in the chosen period.' : 'Nothing has been used in this period.'}
              </Empty>
            )}
          </div>
        </Panel>

        <Panel className="overflow-hidden">
          <PanelHeader
            title="Breakdown"
            description={
              view === 'item'
                ? 'Open an item for its days and the projects behind it.'
                : view === 'project'
                  ? 'Each project’s metered cost, costliest first. Click a row to inspect or filter to it.'
                  : complete
                    ? 'Each day in the period, oldest first.'
                    : 'Each day so far, oldest first.'
            }
            actions={
              <Segmented
                label="Break down"
                value={view}
                onChange={setView}
                options={[
                  { value: 'item', label: 'By item' },
                  { value: 'project', label: 'By project' },
                  { value: 'day', label: 'By day' },
                ]}
              />
            }
          />
          {view === 'item' ? (
            <ByItem u={u} total={list} first={m.first} today={m.today} complete={complete} itemSearch={itemSearch} />
          ) : view === 'project' ? (
            <ByProject
              u={u}
              first={m.first}
              today={m.today}
              colorOf={colorOf}
              scoped={scoped}
              onIsolate={(project) => nav.setProjects([project])}
              itemSearch={itemSearch}
            />
          ) : (
            <ByDay u={u} first={m.first} today={m.today} complete={complete} />
          )}
        </Panel>

        <p className="mt-4 text-2xs text-subtle">
          An estimate from what forkrail measured, at list prices checked in November 2026. Fixed costs count a day at a time from when each part started and depend only on the selected period. Free allowances are taken off as the bill takes them, the month&apos;s first use first, shared with whatever else runs in the account
          {u.freeKnown === false ? ", whose use couldn't be read and is taken as none" : ''}.{' '}
          {tax > 0 ? `Tax is the account's own rate on its bill, ${taxPercent(m.tax.rate)}, on what's left after them. Credits aren't counted.` : "Taxes and credits aren't counted."}
        </p>
      </div>
    </Page>
  )
}

/** Shows a project's own Spend Management budget right under its Usage figure when a single project is isolated in the current month. */
function SingleProjectBudget({ project, spent }: { project: string; spent: number }) {
  const { data } = useQuery(q.spend())
  if (!data?.spent.read) return null
  const state = projectStates(data).find((s) => s.project === project)
  if (!state || state.budget == null) return null
  const pct = budgetShare(spent, state.budget) ?? 0
  const filled = Math.min(100, (spent / Math.max(0.01, state.budget)) * 100)
  const tone = filled >= 100 ? 'bg-error' : filled >= 75 ? 'bg-warning' : 'bg-series'
  return (
    <div className="mt-2.5 max-w-56">
      <p className="text-xs whitespace-nowrap text-muted-foreground">
        {pct}% of its{' '}
        <Link to="/settings/spend" className="font-medium text-foreground underline-offset-4 hover:underline">
          {usdShort(state.budget)} budget
        </Link>
      </p>
      <div className="relative mt-1.5 h-1 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${pct}% of project budget spent`}>
        <span className={cn('absolute inset-y-0 left-0 rounded-full', tone)} style={{ width: `${Math.max(filled, spent > 0 ? 1 : 0)}%` }} />
      </div>
    </div>
  )
}

/** One figure of the period in the strip at the top: its name, the amount, and a few words beside it. */
function Figure({ swatch, label, value, note, lead, children }: { swatch?: string; label: ReactNode; value: string; note: string; lead?: boolean; children?: ReactNode }) {
  return (
    <div className="min-w-0 px-5 py-3.5">
      <dt className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        {swatch && <span className={cn('size-2 shrink-0 rounded-[3px]', swatch)} />}
        <span className="min-w-0 truncate">{label}</span>
      </dt>
      <dd className="mt-0.5 flex flex-wrap items-baseline gap-x-2.5">
        <span className={cn('display leading-9 whitespace-nowrap text-foreground', lead ? 'text-3xl' : 'text-2xl')}>{value}</span>
        <span className="text-xs text-muted-foreground">{note}</span>
      </dd>
      {children}
    </div>
  )
}

/**
 * What a function item would have come to with concurrent compute off, in words. Null when
 * there's nothing to compare, or sharing workers saved nothing.
 */
function withoutConcurrency(i: UsageItem) {
  if (!i.alone || i.alone.usd <= i.usd) return null
  const saved = i.alone.usd - i.usd
  return {
    usd: i.alone.usd,
    saved,
    lead: `With concurrent compute off: about ${money(i.alone.usd)}`,
    rest:
      i.key === 'invocations'
        ? `Each of ${usageQuantity('invocations', i.alone.quantity)} requests would start a worker of its own. Sharing workers saved ${money(saved)}.`
        : `A worker for every request, billed for each one's whole time. Sharing workers saved ${money(saved)} (${percent(saved, i.alone.usd)}).`,
  }
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-5 py-12 text-center text-sm text-muted-foreground">{children}</p>
}

/** Name, trend, usage, share, cost: the last two columns are the ones that stay on a phone. */
const COLS =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 px-5 sm:grid-cols-[minmax(0,1fr)_5rem_8.5rem_5.5rem] lg:grid-cols-[minmax(0,1fr)_5rem_9rem_10rem_5.5rem]'

function ByItem({
  u,
  total,
  first,
  today,
  complete,
  itemSearch,
}: {
  u: Usage
  total: number
  first: number
  today: number
  complete: boolean
  itemSearch: (key: string) => Search
}) {
  // For an in-progress period, leave today out while there are whole days to draw: a day half over always dips.
  const upto = complete ? today + 1 : today > first ? today : today + 1
  // Groups rarely looked at (the database, the platform's fixed costs) start folded; their sum still shows.
  const [open, setOpen] = useState<Record<string, boolean>>(() => Object.fromEntries(USAGE_GROUPS.map((g) => [g.key, !g.closed])))
  return (
    <div>
      <div className={cn(COLS, 'border-b py-2.5 text-xs font-medium text-muted-foreground')}>
        <span>Item</span>
        <span className="hidden sm:block" />
        <span className="hidden sm:block">Usage</span>
        <span className="hidden lg:block">Share of the total</span>
        <span className="text-right">Cost</span>
      </div>
      {USAGE_GROUPS.map((g) => {
        const items = u.items.filter((i) => i.group === g.key)
        if (!items.length) return null
        const shown = open[g.key] ?? true
        return (
          <section key={g.key} aria-label={g.label}>
            <h3>
              <button
                type="button"
                aria-expanded={shown}
                onClick={() => setOpen((o) => ({ ...o, [g.key]: !shown }))}
                className="group flex w-full min-w-0 items-center gap-2 border-b bg-muted/50 px-5 py-2.5 text-left text-sm font-semibold text-foreground outline-none transition-colors hover:bg-muted/80 focus-visible:bg-muted/80"
              >
                <ChevronDown className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', !shown && '-rotate-90')} aria-hidden />
                <span className="shrink-0">{g.label}</span>
                <span className="truncate text-xs font-normal text-muted-foreground">{shown ? g.note : `${items.length} ${items.length === 1 ? 'item' : 'items'}`}</span>
                <span
                  className="tnum ml-auto shrink-0 translate-y-1.5 pl-4 text-sm font-semibold text-foreground opacity-0 transition duration-200 ease-out group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100 [@media(hover:none)]:translate-y-0 [@media(hover:none)]:opacity-100"
                  aria-label={`${g.label} in all: ${money(sum(items.map((i) => i.usd)))}`}
                >
                  {money(sum(items.map((i) => i.usd)))}
                </span>
              </button>
            </h3>
            {shown &&
              items.map((i) => {
                const off = withoutConcurrency(i)
                const row = (
                  <Link
                    to="/usage"
                    search={itemSearch(i.key)}
                    className={cn(COLS, 'group relative border-b py-3 outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60')}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="size-2 shrink-0 rounded-full" style={{ background: colorOf(i.key) }} />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                          <span className="truncate">{i.label}</span>
                          {withoutConcurrency(i) && <Info className="size-3.5 shrink-0 text-subtle" aria-hidden />}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          <span className="sm:hidden">{quantityOf(i, u)}</span>
                          <span className="hidden sm:inline">{i.rate}</span>
                        </span>
                      </span>
                    </span>
                    <TrendLine
                      values={(i.usd > 0 ? i.daily : i.dailyQuantity).slice(first, upto)}
                      color={colorOf(i.key)}
                      className="hidden sm:block"
                      label={i.usd > 0 ? `${i.label}, cost per day` : `${i.label} per day`}
                    />
                    <span className="tnum hidden text-sm text-muted-foreground sm:block">{quantityOf(i, u)}</span>
                    {/* An item without a price has no share of the bill to show. */}
                    <span className={cn('hidden items-center gap-2.5 lg:flex', i.usd === 0 && !i.fixed && 'invisible')}>
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                        <span className="block h-full rounded-full" style={{ width: `${total > 0 ? (i.usd / total) * 100 : 0}%`, background: colorOf(i.key) }} />
                      </span>
                      <span className="tnum w-9 text-right text-xs text-muted-foreground">{percent(i.usd, total)}</span>
                    </span>
                    <span className="tnum text-right text-sm text-foreground">{money(i.usd)}</span>
                    <ChevronRight className="absolute top-1/2 right-1 size-3.5 -translate-y-1/2 text-subtle opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden />
                  </Link>
                )
                if (!off) return <Fragment key={i.key}>{row}</Fragment>
                return (
                  <Tooltip key={i.key} delayDuration={150}>
                    <TooltipTrigger asChild>{row}</TooltipTrigger>
                    <TooltipContent side="top" align="start" className="block max-w-72 px-3.5 py-2.5 leading-relaxed">
                      <span className="block text-sm font-semibold">{off.lead}</span>
                      <span className="block opacity-80">{off.rest}</span>
                    </TooltipContent>
                  </Tooltip>
                )
              })}
          </section>
        )
      })}
      <FreeSection u={u} />
      <TaxRow u={u} />
      <div className="flex items-baseline justify-between gap-4 px-5 py-4">
        <span className="text-sm font-semibold text-foreground">{complete ? 'Total for period' : 'Total so far'}</span>
        <span className="tnum text-base font-semibold text-foreground">{money(Math.max(0, total - freeTotals(u).usd) + taxTotals(u, 0).usd)}</span>
      </div>
    </div>
  )
}

/**
 * The free allowances, as the breakdown's last group: what each took off, and
 * how much of it these projects had beside the rest of the account.
 */
function FreeSection({ u }: { u: Usage }) {
  const [shown, setShown] = useState(true)
  const list = (u.free ?? []).filter((f) => f.usd >= 0.005)
  if (!list.length) return null
  const off = sum((u.free ?? []).map((f) => f.usd))
  return (
    <section aria-label="Free allowances">
      <h3>
        <button
          type="button"
          aria-expanded={shown}
          onClick={() => setShown((v) => !v)}
          className="group flex w-full min-w-0 items-center gap-2 border-b bg-muted/50 px-5 py-2.5 text-left text-sm font-semibold text-foreground outline-none transition-colors hover:bg-muted/80 focus-visible:bg-muted/80"
        >
          <ChevronDown className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', !shown && '-rotate-90')} aria-hidden />
          <span className="shrink-0">Free allowances</span>
          <span className="truncate text-xs font-normal text-muted-foreground">{shown ? "Free every month, taken off the month's first use" : `${list.length} ${list.length === 1 ? 'allowance' : 'allowances'}`}</span>
          <span className="tnum ml-auto shrink-0 pl-4 text-sm font-semibold text-success" aria-label={`Free allowances in all: ${minus(off)}`}>
            {minus(off)}
          </span>
        </button>
      </h3>
      {shown && list.map((f) => <FreeRow key={f.key} f={f} />)}
    </section>
  )
}

/** Tax, one line: the account's own rate on what's left after the free allowances. */
function TaxRow({ u }: { u: Usage }) {
  const tax = taxTotals(u, 0)
  if (tax.usd <= 0) return null
  return (
    <section aria-label="Tax" className="flex min-w-0 items-center gap-2 border-b bg-muted/50 px-5 py-2.5 text-sm">
      <span className="size-3.5 shrink-0" aria-hidden />
      <span className="shrink-0 font-semibold text-foreground">Tax</span>
      <span className="truncate text-xs text-muted-foreground">{taxPercent(tax.rate)}, the account&apos;s rate on its bill, on what&apos;s left after the free allowances</span>
      <span className="tnum ml-auto shrink-0 pl-4 font-semibold text-foreground">{money(tax.usd)}</span>
    </section>
  )
}

/** One allowance: how much of it was these projects', and what it took off. The bar is the allowance: theirs, then the rest of the account's. */
function FreeRow({ f }: { f: FreeAllowance }) {
  const q = (v: number) => allowanceQuantity(f.unit, v)
  const width = (v: number) => `${f.limit > 0 ? Math.min(100, (v / f.limit) * 100) : 0}%`
  const others =
    f.others == null ? "The rest of the account's use couldn't be read, so it's taken as none." : f.others > 0.005 * f.limit ? `The rest of the account had ${q(f.others)}.` : 'Nothing else in the account had any.'
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>
        <div tabIndex={0} className={cn(COLS, 'border-b py-3 outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60')}>
          <span className="flex min-w-0 items-center gap-3">
            <span className="size-2 shrink-0 rounded-full bg-success" />
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                <span className="truncate">{f.label}</span>
                <Info className="size-3.5 shrink-0 text-subtle" aria-hidden />
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                <span className="sm:hidden">{q(f.free)} free</span>
                <span className="hidden sm:inline">{f.about}</span>
              </span>
            </span>
          </span>
          <span className="hidden sm:block" />
          <span className="tnum hidden text-sm text-muted-foreground sm:block">{q(f.free)} free</span>
          <span className="hidden items-center gap-2.5 lg:flex">
            <span className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
              <span className="block h-full bg-success" style={{ width: width(f.free) }} />
              {!!f.others && <span className="block h-full bg-neutral/60" style={{ width: width(f.others) }} />}
            </span>
            <span className="tnum w-9 text-right text-xs text-muted-foreground">{percent(f.free, f.limit)}</span>
          </span>
          <span className="tnum text-right text-sm text-success">{minus(f.usd)}</span>
        </div>
      </TooltipTrigger>
      <TooltipContent side="top" align="start" className="block max-w-80 px-3.5 py-2.5 leading-relaxed">
        <span className="block text-sm font-semibold">
          {q(f.free)} of {q(f.limit)} free
        </span>
        <span className="block opacity-80">
          Your projects used {q(f.used)} so far{f.free < f.used * 0.999 ? `, ${q(f.free)} of it free` : ', all of it free'}. {others} {f.left > 0.005 * f.limit ? `${q(f.left)} is still unused this month.` : 'None is left this month.'}
        </span>
      </TooltipContent>
    </Tooltip>
  )
}

/** An item's quantity in its unit; a fixed item's as the days counted of the period's. */
function quantityOf(i: UsageItem, u: Usage) {
  return i.fixed ? `${i.quantity.toFixed(1)} of ${u.daysInMonth} days` : usageQuantity(i.unit, i.quantity)
}

function ByDay({ u, first, today, complete }: { u: Usage; first: number; today: number; complete: boolean }) {
  const activeGroups = USAGE_GROUPS.filter((g) => u.items.some((i) => i.group === g.key))
  const of = (group: UsageItem['group'], d: number) => sum(u.items.filter((i) => i.group === group).map((i) => i.daily[d] ?? 0))
  const rows = Array.from({ length: today - first + 1 }, (_, k) => first + k)
  const totals = activeGroups.map((g) => sum(rows.map((d) => of(g.key, d))))
  const free = freeTotals(u).daily
  const anyFree = rows.some((d) => (free[d] ?? 0) > 0)
  const freeTotal = sum(rows.map((d) => free[d] ?? 0))
  const tax = taxTotals(u, 0).daily
  const anyTax = rows.some((d) => (tax[d] ?? 0) > 0)
  const taxTotal = sum(rows.map((d) => tax[d] ?? 0))
  const th = 'hidden px-3 py-2.5 text-right font-medium sm:table-cell'
  const td = 'tnum hidden px-3 py-2.5 text-right text-muted-foreground sm:table-cell'
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b text-xs text-muted-foreground">
            <th className="py-2.5 pr-3 pl-5 font-medium">Day</th>
            {activeGroups.map((g) => (
              <th key={g.key} className={th}>
                {g.short ?? g.label}
              </th>
            ))}
            {anyFree && <th className={th}>Free</th>}
            {anyTax && <th className={th}>Tax</th>}
            <th className="px-3 py-2.5 pr-5 text-right font-medium">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d} className="border-b hover:bg-muted/60">
              <td className="py-2.5 pr-3 pl-5 whitespace-nowrap">
                <span className="font-medium text-foreground">{day(u.days[d])}</span>
                <span className="ml-2 hidden text-xs text-subtle sm:inline">{weekdayFmt.format(u.days[d])}</span>
                {!complete && d === today && <Tag className="ml-2 h-5 px-1.5">So far</Tag>}
              </td>
              {activeGroups.map((g) => (
                <td key={g.key} className={td}>
                  {money(of(g.key, d))}
                </td>
              ))}
              {anyFree && <td className={cn(td, 'text-success')}>{(free[d] ?? 0) > 0 ? minus(free[d]) : '–'}</td>}
              {anyTax && <td className={td}>{money(tax[d] ?? 0)}</td>}
              <td className="tnum px-3 py-2.5 pr-5 text-right text-foreground">{money(Math.max(0, sum(activeGroups.map((g) => of(g.key, d))) - (free[d] ?? 0)) + (tax[d] ?? 0))}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold text-foreground">
            <td className="py-3.5 pr-3 pl-5">{complete ? 'Total for period' : 'Total so far'}</td>
            {totals.map((t, k) => (
              <td key={activeGroups[k].key} className="tnum hidden px-3 py-3.5 text-right sm:table-cell">
                {money(t)}
              </td>
            ))}
            {anyFree && <td className="tnum hidden px-3 py-3.5 text-right text-success sm:table-cell">{minus(freeTotal)}</td>}
            {anyTax && <td className="tnum hidden px-3 py-3.5 text-right sm:table-cell">{money(taxTotal)}</td>}
            <td className="tnum px-3 py-3.5 pr-5 text-right">{money(Math.max(0, sum(totals) - freeTotal) + taxTotal)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

/* ── one item ────────────────────────────────────────────────── */

const FIRST_PROJECTS = 10

function ItemView({
  u,
  now,
  item,
  query,
  nav,
  backSearch,
  fetching,
}: {
  u: Usage
  now: number
  item: UsageItem
  query: UsageQuery
  nav: UsageNav
  backSearch: Omit<Search, 'item'>
  fetching: boolean
}) {
  const free = !item.fixed && item.usd === 0 && item.quantity > 0
  const [measure, setMeasure] = useState<'cost' | 'quantity'>(free ? 'quantity' : 'cost')
  const [all, setAll] = useState(false)
  const isCurrent = u.isCurrentMonth ?? true
  const complete = u.complete ?? false
  const m = periodOf(u)
  const total = sum(u.items.map((i) => i.usd))
  const color = colorOf(item.key)
  const byQuantity = measure === 'quantity' && !item.fixed
  const values = byQuantity ? item.dailyQuantity : item.daily
  const peak = Math.max(0, ...values)
  const unit = usageUnitName(item.unit)
  const projects = all ? item.projects : item.projects.slice(0, FIRST_PROJECTS)
  const off = withoutConcurrency(item)
  const freeOff = freeOn(u, item.key)
  const stats = 3 + (off ? 1 : 0) + (freeOff > 0 ? 1 : 0)

  return (
    <Page>
      <PageHeader
        title={
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-baseline gap-x-2.5">
            <Link to="/usage" search={backSearch} className="text-muted-foreground transition-colors hover:text-foreground">
              Usage
            </Link>
            <span className="text-subtle" aria-hidden>
              /
            </span>
            <span aria-current="page">{item.label}</span>
          </nav>
        }
        description={item.about}
        actions={<UsageControls query={query} now={now} allProjects={u.allProjects ?? []} nav={nav} loading={fetching} />}
        className="lg:flex-nowrap lg:items-start"
        actionsClassName="sm:ml-auto lg:shrink-0"
      />

      <div className={cn('transition-opacity', fetching && 'opacity-75')}>
        <Panel className="mb-4 overflow-hidden">
          <div className={cn('grid gap-x-6 gap-y-5 border-b p-6', stats === 3 ? 'sm:grid-cols-3' : stats === 4 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3 lg:grid-cols-5')}>
            <Stat
              label={complete ? 'Cost for period' : 'Cost so far'}
              value={money(item.usd)}
              sub={isCurrent ? `On pace for ${usdShort(m.pace(item))} this month` : `${u.days.length} ${u.days.length === 1 ? 'day' : 'days'}`}
            />
            <Stat label={item.fixed ? 'Days counted' : complete ? 'Used' : 'Used so far'} value={item.fixed ? item.quantity.toFixed(1) : usageQuantity(item.unit, item.quantity)} sub={item.rate} />
            {free ? (
              <Stat label="Projects" value={String(item.projects.length)} sub="with any in this period" />
            ) : (
              <Stat label="Share of the total" value={percent(item.usd, total)} sub={`of ${money(total)}${complete ? '' : ' so far'}`} />
            )}
            {off && <Stat label="With concurrent compute off" value={money(off.usd)} sub={`A worker for every request. Sharing saved ${money(off.saved)}.`} />}
            {freeOff > 0 && <Stat label="Free allowance" value={minus(freeOff)} sub={`So you pay ${money(Math.max(0, item.usd - freeOff))}${complete ? '' : ' so far'}`} />}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
            <h2 className="title">{byQuantity ? `${unit} per day` : 'Cost per day'}</h2>
            {!item.fixed && !free && (
              <Segmented
                label="Measure"
                value={measure}
                onChange={setMeasure}
                options={[
                  { value: 'cost', label: 'Cost' },
                  { value: 'quantity', label: unit },
                ]}
              />
            )}
          </div>
          <div className="p-5">
            {peak > 0 ? (
              <MonthColumns
                days={u.days}
                series={[{ key: item.key, label: item.label, color }]}
                values={[values]}
                upto={m.today}
                format={byQuantity ? axisNumber(peak) : axisMoney(peak)}
                tip={byQuantity ? (v) => usageQuantity(item.unit, v) : money}
                label={`${item.label} per day`}
              />
            ) : (
              <Empty>Nothing in this period.</Empty>
            )}
          </div>
        </Panel>

        {item.parts?.length ? <Parts item={item} /> : null}

        {item.fixed ? (
          <Panel className="p-6">
            <h2 className="title">Shared by every project</h2>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              {item.label} costs {item.rate} whatever the traffic, so it isn&apos;t split between projects. It&apos;s counted a day at a time{item.parts?.length ? ', each part from the day it started' : ''}:{' '}
              {item.quantity.toFixed(1)} of this period&apos;s {u.daysInMonth} days.
            </p>
          </Panel>
        ) : !item.projects.length && item.parts?.length ? null : (
          <Panel className="overflow-hidden">
            <PanelHeader
              title="By project"
              description={item.projects.length ? `${item.projects.length} ${item.projects.length === 1 ? 'project' : 'projects'} in this period, ${free ? 'the most first' : 'the costliest first'}` : undefined}
            />
            {item.projects.length ? (
              <>
                <div className="scroll-thin overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b text-xs text-muted-foreground">
                        <th className="py-2.5 pr-3 pl-5 font-medium">Project</th>
                        <th className="px-3 py-2.5 text-right font-medium">Used</th>
                        <th className="hidden w-2/5 px-3 py-2.5 font-medium sm:table-cell">Share</th>
                        <th className="px-3 py-2.5 pr-5 text-right font-medium">Cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {projects.map((p) => (
                        <tr key={p.project} className="border-b last:border-b-0 hover:bg-muted/60">
                          <td className="py-2.5 pr-3 pl-5">
                            <Link to="/projects/$project" params={{ project: p.project }} className="inline-flex items-center gap-2.5 font-medium text-foreground underline-offset-4 hover:underline">
                              <ProjectLogo name={p.project} className="size-6" />
                              <ProjectName id={p.project} />
                            </Link>
                          </td>
                          <td className="tnum px-3 py-2.5 text-right whitespace-nowrap text-muted-foreground">{usageQuantity(item.unit, p.quantity)}</td>
                          <td className="hidden px-3 py-2.5 sm:table-cell">
                            <span className="flex items-center gap-2.5">
                              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                                <span className="block h-full rounded-full" style={{ width: `${free ? (p.quantity / item.quantity) * 100 : item.usd > 0 ? (p.usd / item.usd) * 100 : 0}%`, background: color }} />
                              </span>
                              <span className="tnum w-9 text-right text-xs text-muted-foreground">{free ? percent(p.quantity, item.quantity) : percent(p.usd, item.usd)}</span>
                            </span>
                          </td>
                          <td className="tnum px-3 py-2.5 pr-5 text-right text-foreground">{money(p.usd)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {item.projects.length > FIRST_PROJECTS && (
                  <div className="flex justify-center border-t px-5 py-3">
                    <Button variant="outline" size="sm" onClick={() => setAll((v) => !v)}>
                      {all ? `Show the first ${FIRST_PROJECTS}` : `Show all ${item.projects.length} projects`}
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <Empty>No project has used any in this period.</Empty>
            )}
          </Panel>
        )}
      </div>
    </Page>
  )
}

/**
 * What the item is made of. A fixed item lists what's running behind it, a
 * machine with its disk and address together; a transfer item, what was
 * counted and where it went. The rows add up to the item.
 */
function Parts({ item }: { item: UsageItem }) {
  const parts = item.parts ?? []
  const grouped = parts.some((p, k) => k > 0 && p.label === parts[k - 1].label)
  const groups: { label: string; rows: UsagePart[] }[] = []
  for (const p of parts) {
    const last = groups[groups.length - 1]
    if (grouped && last?.label === p.label) last.rows.push(p)
    else groups.push({ label: p.label, rows: [p] })
  }
  const [title, description] = item.fixed
    ? [`What's in the ${item.rate}`, 'Everything running behind this item, each at its own price']
    : item.key === 'network-transfer'
      ? ['By where the caller is', 'The price depends on where each caller came in']
      : item.key === 'storage'
        ? ["What's kept, and where", "What's there now, and what keeping it has cost"]
        : item.key === 'database-storage'
          ? ["What's kept", 'Its size now, and what keeping it and its backups has cost']
          : [item.key === 'builds' ? 'What ran' : 'What was counted', undefined]
  return (
    <Panel className="mb-4 overflow-hidden">
      <PanelHeader title={title} description={description} />
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th className="py-2.5 pr-3 pl-5 font-medium">Part</th>
              <th className="hidden px-3 py-2.5 font-medium sm:table-cell">Price</th>
              <th className="px-3 py-2.5 text-right font-medium">{item.fixed ? 'A month' : 'Used'}</th>
              <th className="px-3 py-2.5 pr-5 text-right font-medium">Cost</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g, k) => (
              <Fragment key={k}>
                {grouped && (
                  <tr className="border-b bg-muted/50">
                    <th scope="rowgroup" className="py-2 pr-3 pl-5 text-xs font-medium text-foreground">
                      {g.label}
                    </th>
                    <td className="hidden sm:table-cell" />
                    <td className="tnum px-3 py-2 text-right text-xs font-medium whitespace-nowrap text-foreground">
                      {item.fixed ? money(sum(g.rows.map((r) => r.monthly ?? 0))) : usageQuantity(item.unit, sum(g.rows.map((r) => r.quantity ?? 0)))}
                    </td>
                    <td className="tnum px-3 py-2 pr-5 text-right text-xs font-medium text-foreground">{money(sum(g.rows.map((r) => r.usd)))}</td>
                  </tr>
                )}
                {g.rows.map((r, n) => (
                  <tr key={n} className="border-b last:border-b-0">
                    <td className="py-2.5 pr-3 pl-5">
                      <span className="block text-foreground">{grouped ? (r.detail ?? r.label) : r.label}</span>
                      {!grouped && r.detail && <span className="block text-xs text-muted-foreground">{r.detail}</span>}
                      {r.rate && <span className="block text-xs text-muted-foreground sm:hidden">{r.rate}</span>}
                    </td>
                    <td className="hidden px-3 py-2.5 whitespace-nowrap text-muted-foreground sm:table-cell">{r.rate}</td>
                    <td className="tnum px-3 py-2.5 text-right whitespace-nowrap text-muted-foreground">
                      {item.fixed ? money(r.monthly ?? 0) : usageQuantity(item.unit, r.quantity ?? 0)}
                    </td>
                    <td className="tnum px-3 py-2.5 pr-5 text-right text-foreground">{money(r.usd)}</td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t font-semibold text-foreground">
              <td className="py-3 pr-3 pl-5">Total</td>
              <td className="hidden sm:table-cell" />
              <td className="tnum px-3 py-3 text-right">{item.fixed ? money(sum(parts.map((r) => r.monthly ?? 0))) : usageQuantity(item.unit, sum(parts.map((r) => r.quantity ?? 0)))}</td>
              <td className="tnum px-3 py-3 pr-5 text-right">{money(sum(parts.map((r) => r.usd)))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </Panel>
  )
}

/* ── while it loads ──────────────────────────────────────────── */

function UsageBodySkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading usage">
      <Panel className="mb-4 overflow-hidden">
        <div className="grid grid-cols-1 divide-y sm:grid-cols-2 sm:divide-y-0 xl:grid-cols-4 [&>div]:sm:border-b [&>div]:sm:odd:border-r [&>div:nth-last-child(-n+2)]:sm:border-b-0 [&>div]:xl:border-b-0 [&>div]:xl:border-r [&>div:last-child]:xl:border-r-0">
          {[0, 1, 2, 3].map((k) => (
            <div key={k} className="flex flex-col gap-2.5 px-5 py-4">
              <Bone className="h-3 w-28 opacity-60" />
              <Skeleton className="h-7 w-32" />
            </div>
          ))}
        </div>
        <Skeleton className="h-1 w-full rounded-none" />
      </Panel>
      <Panel className="mb-4">
        <div className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
          <Bone className="h-4 w-28" />
          <Skeleton className="h-9 w-44 rounded-full" />
        </div>
        <div className="p-5">
          <ChartSkeleton height={240} bars={30} />
        </div>
      </Panel>
      <Panel className="overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
          <Bone className="h-4 w-24" />
          <Skeleton className="h-9 w-56 rounded-full" />
        </div>
        {[0, 1, 2, 3, 4].map((k) => (
          <div key={k} className="flex items-center gap-4 border-b px-5 py-3.5 last:border-0">
            <Skeleton className="size-2 rounded-full" />
            <Bone className="w-40" />
            <Bone className="ml-auto w-16" />
          </div>
        ))}
      </Panel>
    </div>
  )
}

function UsagePending() {
  return (
    <PageSkeleton title="Usage" description="What your projects have cost this month.">
      <UsageBodySkeleton />
    </PageSkeleton>
  )
}
