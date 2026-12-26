/*
 * The Usage page: what the period cost, one figure, then its days, then the breakdown by item, by
 * project or by day; an item's own page has its days, the projects behind it and what it's made
 * of. The period, environment and projects controls at the top right scope all of it. Only a
 * change of period asks the server; the environment and projects are filtered here, from the
 * period's slices (lib/usage.ts `filterUsage`). Kept short: a row is one line, and nothing is
 * explained that the row itself says.
 *
 * The whole install's figure is every item at list price, less what's free every month, plus tax,
 * and under it how it splits: what grew with use, and what's fixed whatever the traffic. A selection's (some projects, or one environment) is what those projects used, at list price: the
 * platform's fixed cost, the free use and the tax are shared, so they stay out of it.
 */

import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { ArrowLeft, ChevronDown, ChevronRight, CirclePause, Filter, Info, Zap } from 'lucide-react'
import { Fragment, useMemo, useState, type ReactNode } from 'react'

import { MonthColumns, TrendLine, type Series } from '#/components/charts'
import { Meter, Page, PageHeader, Panel, PanelHeader, Segmented, Tag } from '#/components/common'
import { ProjectLogo } from '#/components/project-logo'
import { useProjectTitles } from '#/components/project-name'
import { HOVER_MARK, SavedTip } from '#/components/saved-tip'
import { Bone, ChartSkeleton, PageSkeleton } from '#/components/skeletons'
import { Button } from '#/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/components/ui/select'
import { Skeleton } from '#/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip'
import { UsageControls, type UsageNav } from '#/components/usage-controls'
import { allowanceQuantity, freeOn, freeTotals, taxPercent, taxTotals } from '#/lib/allowances'
import { q } from '#/lib/api'
import type { FreeAllowance, Usage, UsageItem, UsagePart } from '#/lib/data/types'
import { day, money, usdShort } from '#/lib/format'
import { useQuery, useSuspenseQuery } from '#/lib/react-query'
import { FAST_SHARE, installSpent, pauseWords, projectStates, share } from '#/lib/spend'
import { USAGE_GROUPS, billPace, filterUsage, fixedMonthly, monthPace, resolveUsageWindow, savedOn, usageByProject, usageQuantity, usageUnitName } from '#/lib/usage'
import { periodFromSearch, queryFromSearch, type BreakdownView, type UsageSearch } from '#/lib/usage-search'
import { cn } from '#/lib/utils'

const DAY = 86_400_000

/**
 * Functions are the signal's iris, data transfer the tints, and the fixed platform
 * costs greys: the eye splits the stack into what moves and what doesn't
 * before it reads a label.
 */
const COLOR: Record<string, string> = {
  duration: 'var(--series)',
  invocations: 'color-mix(in oklab, var(--series) 55%, var(--card))',
  images: 'color-mix(in oklab, var(--series) 70%, var(--tint-teal))',
  'cache-reads': 'color-mix(in oklab, var(--tint-teal) 70%, var(--series))',
  'cache-writes': 'color-mix(in oklab, var(--tint-teal) 40%, var(--card))',
  'image-cache-reads': 'color-mix(in oklab, var(--series) 35%, var(--tint-teal))',
  builds: 'color-mix(in oklab, var(--series) 30%, var(--card))',
  jobs: 'color-mix(in oklab, var(--series) 75%, var(--tint-rose))',
  'function-transfer': 'color-mix(in oklab, var(--tint-teal) 75%, var(--tint-blue))',
  'region-transfer': 'color-mix(in oklab, var(--tint-rose) 50%, var(--card))',
  'cdn-requests': 'color-mix(in oklab, var(--tint-blue) 55%, var(--tint-teal))',
  'cdn-transfer': 'color-mix(in oklab, var(--tint-blue) 70%, var(--series))',
  'storage-requests': 'color-mix(in oklab, var(--tint-blue) 50%, var(--card))',
  storage: 'var(--tint-blue)',
  'database-requests': 'color-mix(in oklab, var(--tint-blue) 45%, var(--tint-rose))',
  'database-storage': 'color-mix(in oklab, var(--tint-blue) 30%, var(--tint-rose))',
  running: 'color-mix(in oklab, var(--tint-rose) 65%, var(--series))',
  upkeep: 'color-mix(in oklab, var(--neutral) 25%, var(--baseline))',
  transfer: 'var(--tint-teal)',
  'network-transfer': 'var(--tint-rose)',
  'origin-transfer': 'color-mix(in oklab, var(--tint-teal) 50%, var(--card))',
  routing: 'var(--neutral)',
  network: 'color-mix(in oklab, var(--neutral) 70%, var(--baseline))',
  logs: 'color-mix(in oklab, var(--neutral) 40%, var(--baseline))',
  other: 'var(--warning)',
  tax: 'color-mix(in oklab, var(--warning) 55%, var(--card))',
}
const colorOf = (key: string) => COLOR[key] ?? 'var(--neutral)'

export const USAGE_PROJECT_PALETTE = [
  'var(--series)',
  'var(--tint-teal)',
  'var(--tint-blue)',
  'var(--tint-rose)',
  'color-mix(in oklab, var(--series) 48%, var(--card))',
  'color-mix(in oklab, var(--tint-teal) 42%, var(--card))',
]

const projectColor = (i: number) => USAGE_PROJECT_PALETTE[i % USAGE_PROJECT_PALETTE.length]
/** How many items or projects the chart names; the rest are one series. */
const NAMED = 5

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
/** Rows of days added up, day by day. */
const sumDays = (rows: number[][], n: number) => Array.from({ length: n }, (_, d) => sum(rows.map((r) => r[d] ?? 0)))
/** Dollars taken off: "−$4.59". */
const minus = (v: number) => `−${money(v)}`
/** Whether anything was used, or it's there whatever was used. */
const inUse = (i: UsageItem) => i.fixed || i.quantity > 0 || i.usd > 0

/** What the chart shows: the cost, or an item's use. */
type Shown = 'cost' | (string & {})

/** What an axis' numbers are in: data in MB or KB when GB would read 0.0. */
function scaleOf(item: UsageItem | undefined, max: number): { scale: number; unit: string } {
  if (!item) return { scale: 1, unit: '' }
  if (item.unit === 'gb') return max >= 0.1 ? { scale: 1, unit: 'GB' } : max * 1024 >= 0.1 ? { scale: 1024, unit: 'MB' } : { scale: 1024 * 1024, unit: 'KB' }
  return { scale: 1, unit: item.unit === 'gb-hours' ? usageUnitName(item.unit) : '' }
}

/** An axis' numbers: as many decimals as its steps need, the same on every tick. */
function axisOf(item: UsageItem | undefined, max: number): (v: number) => string {
  const { scale } = scaleOf(item, max)
  const m = max * scale
  if (!item) {
    const digits = m >= 20 ? 0 : m >= 0.04 ? 2 : m >= 0.004 ? 3 : 4
    return (v) => (v === 0 ? '$0' : `$${v.toFixed(digits)}`)
  }
  const short = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
  const digits = m >= 20 ? 0 : m >= 2 ? 1 : m >= 0.04 ? 2 : 3
  return (v) => (v === 0 ? '0' : m >= 10_000 ? short.format(v * scale) : (v * scale).toFixed(digits))
}

/** The period in figures: its days so far, and what it comes to. */
function periodOf(u: Usage) {
  const today = u.complete ? Math.max(0, u.days.length - 1) : Math.min(u.days.length - 1, Math.max(0, Math.floor((u.to - u.from) / DAY)))
  const first = Math.min(today, Math.max(0, Math.floor((u.since - u.from) / DAY)))
  const scoped = (u.env ?? 'all') !== 'all' || !!u.selectedProjects?.length
  const of = (fixed: boolean) => sum(u.items.filter((i) => i.fixed === fixed).map((i) => i.usd))
  const n = u.days.length
  const usage = of(false)
  if (scoped) {
    const none = Array<number>(n).fill(0)
    return { today, first, scoped, items: u.items.filter((i) => !i.fixed && inUse(i)), usage, fixed: 0, monthly: undefined, total: usage, pace: monthPace(usage, u), free: { usd: 0, daily: none }, tax: { usd: 0, rate: 0, daily: none } }
  }
  const free = freeTotals(u)
  const [fixed, monthly] = [of(true), fixedMonthly(u)]
  const listPace = billPace(usage, fixed, monthly, u)
  const tax = taxTotals(u, listPace)
  return {
    today,
    first,
    scoped,
    items: u.items.filter(inUse),
    usage,
    fixed,
    /** What's fixed, for a whole month; not known when the account couldn't be read. */
    monthly,
    total: Math.max(0, usage + fixed - free.usd) + tax.usd,
    pace: Math.max(0, listPace - free.month) + tax.month,
    free,
    tax,
  }
}
type Period = ReturnType<typeof periodOf>

/* ── the page ────────────────────────────────────────────────── */

export function UsageRoutePage() {
  const search = useSearch({ strict: false }) as UsageSearch
  // Without `from` or `to`, a change of search stays on this page.
  const navigate = useNavigate() as unknown as (o: { search: (prev: UsageSearch) => UsageSearch; replace?: boolean; resetScroll?: boolean }) => Promise<void>
  const periodQuery = useMemo(() => periodFromSearch(search), [search.period, search.from, search.to])
  const query = useMemo(() => queryFromSearch(search), [search.period, search.from, search.to, search.env, search.projects])

  // The first period is in the server's HTML. Another one shows its skeleton while it loads, never the last one's numbers.
  const [firstPeriod] = useState(periodQuery)
  const { data: initial } = useSuspenseQuery({ ...q.usage(firstPeriod), refetchOnWindowFocus: false, refetchOnReconnect: false })
  const { data, isFetching, isError, error, refetch } = useQuery(q.usage(periodQuery))

  const setSearch = (patch: Partial<UsageSearch>) => void navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true, resetScroll: false })
  const nav: UsageNav = {
    setPeriod: (period, custom) => setSearch({ period, from: period === 'custom' ? custom?.from : undefined, to: period === 'custom' ? custom?.to : undefined }),
    setEnv: (env) => setSearch({ env: env === 'all' ? undefined : env }),
    setProjects: (projects) => setSearch({ projects: projects.length ? [...new Set(projects)].sort().join(',') : undefined }),
  }
  const u = useMemo(() => (data ? filterUsage(data.usage, query.env ?? 'all', query.projects ?? []) : null), [data, query.env, query.projects])

  if (!data || !u) {
    const w = resolveUsageWindow(query, initial.now)
    return (
      <Page>
        <Header title="Usage" controls={<UsageControls query={query} now={initial.now} allProjects={initial.usage.allProjects ?? []} nav={nav} loading={!isError} />} />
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

  const back: UsageSearch = { ...search, item: undefined }
  const picked = search.item ? u.items.find((i) => i.key === search.item) : undefined
  const controls = <UsageControls query={query} now={data.now} allProjects={u.allProjects ?? []} nav={nav} loading={isFetching} />
  return picked ? (
    <ItemPage key={picked.key} u={u} item={picked} controls={controls} back={back} fetching={isFetching} />
  ) : (
    <Overview
      u={u}
      period={resolveUsageWindow(query, data.now).label}
      controls={controls}
      view={search.view ?? 'item'}
      setView={(view) => setSearch({ view: view === 'item' ? undefined : view })}
      search={back}
      onIsolate={(project) => nav.setProjects([project])}
      fetching={isFetching}
    />
  )
}

function Header({ title, description, controls }: { title: ReactNode; description?: ReactNode; controls: ReactNode }) {
  return <PageHeader title={title} description={description} actions={controls} className="lg:flex-nowrap lg:items-start" actionsClassName="sm:ml-auto lg:shrink-0" />
}

/* ── the period ──────────────────────────────────────────────── */

function Overview({
  u,
  period,
  controls,
  view,
  setView,
  search,
  onIsolate,
  fetching,
}: {
  u: Usage
  period: string
  controls: ReactNode
  view: BreakdownView
  setView: (v: BreakdownView) => void
  search: UsageSearch
  onIsolate: (project: string) => void
  fetching: boolean
}) {
  const m = useMemo(() => periodOf(u), [u])
  const [shown, setShown] = useState<Shown>('cost')
  return (
    <Page>
      <Header title="Usage" controls={controls} />
      <div className={cn('flex flex-col gap-4 transition-opacity', fetching && 'opacity-75')}>
        <Total u={u} m={m} period={period} />
        <Daily u={u} m={m} shown={shown} setShown={setShown} />
        <Panel className="overflow-hidden">
          <PanelHeader
            title="Breakdown"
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
            <ByItem u={u} m={m} itemSearch={(key) => ({ ...search, item: key })} />
          ) : view === 'project' ? (
            <ByProject u={u} m={m} onIsolate={onIsolate} />
          ) : (
            <ByDay u={u} m={m} />
          )}
        </Panel>
        <p className="text-xs text-subtle">
          Estimated at list prices, in UTC days.
          {m.scoped ? ' Without fixed costs, shared use, free use and tax.' : u.freeKnown === false ? " The rest of the account's use couldn't be read, so less may be free." : ''}
          {!m.scoped && !!u.accountUsd && ` The account's own bill has ${money(u.accountUsd)} before tax, a day or so behind, with anything else you run in it.`}
        </p>
      </div>
    </Page>
  )
}

/** The period's cost, one figure, and this month how much of the budget that is. */
function Total({ u, m, period }: { u: Usage; m: Period; period: string }) {
  const current = u.isCurrentMonth ?? true
  const project = u.selectedProjects?.length === 1 && (u.env ?? 'all') === 'all' ? u.selectedProjects[0] : undefined
  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-5 py-4">
        <p className="w-full text-xs font-medium text-muted-foreground">{current ? 'So far this month' : period}</p>
        <p className="display text-3xl leading-none text-foreground">{money(m.total)}</p>
        {current && m.pace > m.total + 0.005 && <p className="tnum text-xs text-muted-foreground">on pace for {usdShort(m.pace)}</p>}
      </div>
      {!m.scoped && m.fixed > 0 && <Split m={m} />}
      {current && (!m.scoped || project) && <Budget project={project} />}
    </Panel>
  )
}

/** What the figure is made of: what grew with use, what's fixed, what was free and the tax. */
function Split({ m }: { m: Period }) {
  const all = m.usage + m.fixed
  const parts: { label: string; value: string; note?: string; color?: string; tone?: string }[] = [
    { label: 'Usage', value: money(m.usage), note: 'Grows with use', color: 'var(--series)' },
    { label: 'Fixed costs', value: money(m.fixed), note: m.monthly == null ? 'Whatever the traffic' : `${money(m.monthly)} a month`, color: 'var(--neutral)' },
    ...(m.free.usd >= 0.005 ? [{ label: 'Free every month', value: minus(m.free.usd), tone: 'text-success' }] : []),
    ...(m.tax.usd >= 0.005 ? [{ label: 'Tax', value: money(m.tax.usd), note: taxPercent(m.tax.rate) }] : []),
  ]
  return (
    <div className="border-t px-5 pt-3.5 pb-4">
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`${money(m.usage)} from usage, ${money(m.fixed)} fixed`}>
        <span className="rounded-full bg-series" style={{ width: `${(m.usage / all) * 100}%` }} />
        <span className="flex-1 rounded-full bg-neutral" />
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-4">
        {parts.map((p) => (
          <div key={p.label}>
            <dt className="flex items-center gap-2 text-xs text-muted-foreground">
              {p.color && <span className="size-2 shrink-0 rounded-full" style={{ background: p.color }} />}
              {p.label}
            </dt>
            <dd className={cn('tnum mt-0.5 text-sm font-semibold', p.tone ?? 'text-foreground')}>{p.value}</dd>
            {p.note && <dd className="tnum text-xs text-muted-foreground">{p.note}</dd>}
          </div>
        ))}
      </dl>
    </div>
  )
}

/** How much of the team's monthly budget is spent, or of the one project's own. */
function Budget({ project }: { project?: string }) {
  const { data } = useQuery(q.spend())
  if (!data?.spent.read) return null
  const state = project ? projectStates(data).find((s) => s.project === project) : null
  const budget = project ? (state?.budget ?? null) : data.view.install_dollars
  if (budget == null)
    return project ? null : (
      <p className="border-t px-5 py-2.5 text-xs text-muted-foreground">
        No usage budget.{' '}
        <Link to="/settings/spend" className="font-medium text-foreground underline-offset-4 hover:underline">
          Set one
        </Link>
      </p>
    )
  const spent = project ? (state?.spent ?? 0) : installSpent(data.spent)
  const p = share(spent, budget) ?? 0
  return (
    <div className="border-t px-5 pt-2.5 pb-3">
      <p className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
        <Link to="/settings/spend" className="font-medium text-foreground underline-offset-4 hover:underline">
          {project ? 'Project usage budget' : 'Team usage budget'}
        </Link>
        <span className="tnum">
          <span className={cn(p >= 100 ? 'text-error' : 'text-foreground')}>{money(spent)}</span> / {usdShort(budget)}
        </span>
      </p>
      <Meter className="mt-2 h-1" value={Math.min(spent, budget)} max={budget} tone={p >= 100 ? 'error' : p >= 75 ? 'warning' : 'chart'} />
    </div>
  )
}

/* ── the chart ───────────────────────────────────────────────── */

type Row = Series & { total: number; daily: number[] }

/** The first few of `rows` by name, the rest as one. */
function named(rows: Row[], n: number): Row[] {
  const rest = rows.slice(NAMED)
  return [
    ...rows.slice(0, NAMED),
    ...(rest.length ? [{ key: '__other', label: `${rest.length} more`, color: USAGE_PROJECT_PALETTE[5], total: sum(rest.map((r) => r.total)), daily: sumDays(rest.map((r) => r.daily), n) }] : []),
  ]
}

function Daily({ u, m, shown, setShown }: { u: Usage; m: Period; shown: Shown; setShown: (s: Shown) => void }) {
  const title = useProjectTitles()
  const [mode, setMode] = useState<'daily' | 'cumulative'>('daily')
  const [split, setSplit] = useState<'item' | 'project' | 'total' | null>(null)
  const n = u.days.length
  const choices = m.items.filter((i) => !i.fixed && i.quantity > 0)
  const item = shown === 'cost' ? undefined : choices.find((i) => i.key === shown)
  const projects = useMemo<Row[]>(() => {
    const rows = item
      ? usageByProject(u, item.key).map((p) => ({ project: p.project, total: p.quantity, daily: p.dailyQuantity }))
      : (u.projects ?? []).filter((p) => p.usd > 0).map((p) => ({ project: p.project, total: p.usd, daily: p.daily }))
    return rows.map((p, i) => ({ key: p.project, label: title(p.project), color: projectColor(i), total: p.total, daily: p.daily }))
  }, [u, item, title])
  const canSplit = projects.length > 1
  // An item's days by project unless asked; the cost by item.
  const by = item ? (canSplit && split !== 'total' ? 'project' : 'total') : canSplit && split === 'project' ? 'project' : 'item'

  const rows = useMemo<Row[]>(() => {
    if (item) return by === 'project' ? named(projects, n) : [{ key: item.key, label: item.label, color: colorOf(item.key), total: item.quantity, daily: item.dailyQuantity }]
    const costly = m.items.filter((i) => !i.fixed && i.usd > 0).sort((a, b) => b.usd - a.usd)
    const metered: Row[] = by === 'project' ? projects : costly.map((i) => ({ key: i.key, label: i.label, color: colorOf(i.key), total: i.usd, daily: i.daily }))
    const fixed = sumDays(m.items.filter((i) => i.fixed).map((i) => i.daily), n)
    // By project, there's also the use that's no project's own.
    const used = by === 'project' ? sumDays(m.items.filter((i) => !i.fixed).map((i) => i.daily), n) : []
    const shared = used.map((v, d) => Math.max(0, v - sum(projects.map((p) => p.daily[d] ?? 0))))
    return [
      ...named(metered, n),
      ...(sum(shared) > 0.005 ? [{ key: '__shared', label: 'Shared use', color: 'color-mix(in oklab, var(--neutral) 45%, var(--card))', total: sum(shared), daily: shared }] : []),
      ...(sum(fixed) > 0.005 ? [{ key: '__fixed', label: 'Fixed costs', color: 'var(--neutral)', total: sum(fixed), daily: fixed }] : []),
      ...(m.tax.usd > 0 ? [{ key: 'tax', label: 'Tax', color: colorOf('tax'), total: m.tax.usd, daily: m.tax.daily }] : []),
    ]
  }, [item, by, projects, m, n])
  // The stack from its foot up: what's fixed, then the biggest, so what changes from day to day is on top; tax last.
  const foot = ['__fixed', '__shared']
  const stack = [...foot.flatMap((k) => rows.filter((r) => r.key === k)), ...rows.filter((r) => !foot.includes(r.key))]
  const peak = mode === 'daily' ? Math.max(0, ...u.days.map((_, d) => sum(rows.map((r) => r.daily[d] ?? 0)))) : sum(rows.map((r) => r.total))
  const tip = item ? (v: number) => usageQuantity(item.unit, v) : money
  const unit = scaleOf(item, peak).unit
  return (
    <Panel>
      <PanelHeader
        title={
          <span className="flex items-center gap-1">
            <Select value={item ? item.key : 'cost'} onValueChange={setShown}>
              <SelectTrigger size="sm" className="-ml-2.5 h-8 w-auto gap-1.5 border-0 px-2.5 text-sm font-semibold shadow-none hover:bg-muted/60" aria-label="What the chart shows">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cost">Cost</SelectItem>
                {choices.map((i) => (
                  <SelectItem key={i.key} value={i.key}>
                    {i.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {unit && <span className="text-xs font-normal text-muted-foreground">{unit}</span>}
          </span>
        }
        actions={
          <>
            {canSplit && (
              <Segmented
                label="Split"
                value={by}
                onChange={setSplit}
                options={[item ? { value: 'total', label: 'Total' } : { value: 'item', label: 'By item' }, { value: 'project', label: 'By project' }]}
              />
            )}
            <ChartMode mode={mode} setMode={setMode} />
          </>
        }
      />
      <div className="px-5 pt-4 pb-4">
        {peak > 0 ? (
          <>
            <MonthColumns
              days={u.days}
              series={stack}
              values={stack.map((r) => r.daily)}
              upto={m.today}
              cumulative={mode === 'cumulative'}
              cumulativeLabel={(u.isCurrentMonth ?? true) ? 'month to date' : 'running total'}
              format={axisOf(item, peak)}
              tip={tip}
              height={220}
              label={`${item?.label ?? 'Cost'} per day`}
              covered={!item && m.free.usd > 0 ? { label: 'Free every month', values: m.free.daily } : undefined}
            />
            <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
              {rows.map((r) => (
                <li key={r.key} className="flex min-w-0 items-center gap-1.5">
                  <span className="size-2 shrink-0 rounded-full" style={{ background: r.color }} />
                  <span className="max-w-48 truncate text-muted-foreground">{r.label}</span>
                  <span className="tnum font-medium text-foreground">{tip(r.total)}</span>
                </li>
              ))}
              {!item && m.free.usd >= 0.005 && (
                <li className="flex min-w-0 items-center gap-1.5">
                  <span className="size-2 shrink-0 rounded-[2px] border border-neutral" style={{ background: 'repeating-linear-gradient(45deg, var(--neutral) 0 1px, transparent 1px 3px)' }} />
                  <span className="text-muted-foreground">Free every month</span>
                  <span className="tnum font-medium text-foreground">{minus(m.free.usd)}</span>
                </li>
              )}
            </ul>
          </>
        ) : (
          <Empty>Nothing used in this period.</Empty>
        )}
      </div>
    </Panel>
  )
}

function ChartMode({ mode, setMode }: { mode: 'daily' | 'cumulative'; setMode: (m: 'daily' | 'cumulative') => void }) {
  return (
    <Segmented
      label="Chart"
      value={mode}
      onChange={setMode}
      options={[
        { value: 'daily', label: 'Daily' },
        { value: 'cumulative', label: 'Cumulative' },
      ]}
    />
  )
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="px-5 py-12 text-center text-sm text-muted-foreground">{children}</p>
}

/* ── the breakdowns ──────────────────────────────────────────── */

/** Name, trend, amount and cost: the cost is what stays on a phone. */
const ROW = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 px-5 sm:grid-cols-[minmax(0,1fr)_6rem_10rem_6rem]'

function ByItem({ u, m, itemSearch }: { u: Usage; m: Period; itemSearch: (key: string) => UsageSearch }) {
  // Today leaves the trends while there are whole days to draw: a day half over always dips.
  const upto = u.complete || m.today === m.first ? m.today + 1 : m.today
  if (!m.items.length) return <Empty>Nothing used in this period.</Empty>
  return (
    <div>
      <div className={cn(ROW, 'border-b py-2 text-xs font-medium text-muted-foreground')}>
        <span>Item</span>
        <span className="hidden sm:block" />
        <span className="hidden text-right sm:block">Used</span>
        <span className="text-right">Cost</span>
      </div>
      {USAGE_GROUPS.map((g) => {
        const mine = m.items.filter((i) => i.group === g.key)
        if (!mine.length) return null
        return (
          <section key={g.key} aria-label={g.label}>
            {g.key === 'platform' ? (
              <h3 className={cn(ROW, 'border-b bg-muted/40 py-1.5 text-xs font-medium text-foreground')}>
                <span>{g.label}</span>
                <span className="hidden sm:block" />
                <span className="tnum hidden text-right sm:block">{m.monthly != null && `${money(m.monthly)} a month`}</span>
                <span className="tnum text-right">{money(m.fixed)}</span>
              </h3>
            ) : (
              <h3 className="border-b bg-muted/40 px-5 py-1.5 text-xs font-medium text-muted-foreground">{g.label}</h3>
            )}
            {mine.map((i) => (
              <SavedTip key={i.key} item={i}>
                <Link
                  to="/usage"
                  search={itemSearch(i.key)}
                  className={cn(ROW, 'group relative border-b py-2 outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60')}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: colorOf(i.key) }} />
                    <span className="truncate text-sm text-foreground">{i.label}</span>
                  </span>
                  <span className="hidden sm:block">
                    {!i.fixed && <TrendLine values={(i.unit === 'mixed' ? i.daily : i.dailyQuantity).slice(m.first, upto)} color={colorOf(i.key)} label={`${i.label} per day`} />}
                  </span>
                  <span className="tnum hidden text-right text-sm text-muted-foreground sm:block">{i.fixed ? i.rate : usageQuantity(i.unit, i.quantity)}</span>
                  <span className={cn('tnum text-right text-sm text-foreground', savedOn(i) && HOVER_MARK)}>{money(i.usd)}</span>
                  <ChevronRight
                    className="absolute top-1/2 right-1 size-3.5 -translate-y-1/2 text-subtle opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                    aria-hidden
                  />
                </Link>
              </SavedTip>
            ))}
          </section>
        )
      })}
      <FreeRows u={u} m={m} />
      {m.tax.usd > 0 && (
        <div className={cn(ROW, 'border-b py-2 text-sm')}>
          <span className="text-foreground">Tax</span>
          <span className="hidden sm:block" />
          <span className="tnum hidden text-right text-muted-foreground sm:block">{taxPercent(m.tax.rate)}</span>
          <span className="tnum text-right text-foreground">{money(m.tax.usd)}</span>
        </div>
      )}
      <div className={cn(ROW, 'py-2.5 text-sm font-semibold')}>
        <span>Total</span>
        <span className="hidden sm:block" />
        <span className="hidden sm:block" />
        <span className="tnum text-right">{money(m.total)}</span>
      </div>
    </div>
  )
}

/** What's free every month, one row that opens on each part of it. */
function FreeRows({ u, m }: { u: Usage; m: Period }) {
  const [open, setOpen] = useState(false)
  const list = m.scoped ? [] : (u.free ?? []).filter((f) => f.usd >= 0.005)
  if (!list.length) return null
  return (
    <section aria-label="Free every month">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(ROW, 'w-full border-b py-2 text-left text-sm outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60')}
      >
        <span className="flex items-center gap-1.5 text-foreground">
          Free every month
          <ChevronDown className={cn('size-3.5 text-subtle transition-transform', open && 'rotate-180')} aria-hidden />
        </span>
        <span className="hidden sm:block" />
        <span className="hidden sm:block" />
        <span className="tnum text-right text-success">{minus(m.free.usd)}</span>
      </button>
      {open &&
        list.map((f) => (
          <div key={f.key} className={cn(ROW, 'border-b bg-muted/30 py-2 text-sm')} title={freeWords(f)}>
            <span className="truncate text-muted-foreground">{f.label}</span>
            <Meter className="hidden h-1 sm:block" value={f.limit - f.left} max={f.limit} tone="success" />
            <span className="tnum hidden text-right text-muted-foreground sm:block">
              {allowanceQuantity(f.unit, f.free)} / {allowanceQuantity(f.unit, f.limit)}
            </span>
            <span className="tnum text-right text-success">{minus(f.usd)}</span>
          </div>
        ))}
    </section>
  )
}

/** Where one free amount went, for whoever asks: these projects, the rest of the account, what's left. */
function freeWords(f: FreeAllowance) {
  const amount = (v: number) => allowanceQuantity(f.unit, v)
  const others = f.others == null || f.others <= 0.005 * f.limit ? '' : ` The rest of the account had ${amount(f.others)}.`
  return `${f.about}. Your projects used ${amount(f.used)}, ${f.free < f.used * 0.999 ? `${amount(f.free)} of it free` : 'all of it free'}.${others} ${f.left > 0.005 * f.limit ? `${amount(f.left)} left.` : 'None left.'}`
}

/** The amounts the By project and By day tables count, beside the cost: the busiest items, always in this order. */
const COLUMNS = ['duration', 'transfer', 'invocations', 'builds', 'network-transfer', 'images', 'cache-reads', 'origin-transfer']
function columnsOf(items: UsageItem[]): UsageItem[] {
  return COLUMNS.map((k) => items.find((i) => i.key === k && i.quantity > 0))
    .filter((i): i is UsageItem => !!i)
    .slice(0, 4)
}

function TableHead({ name, cols, fixed }: { name: string; cols: UsageItem[]; fixed?: boolean }) {
  return (
    <thead>
      <tr className="border-b text-xs text-muted-foreground">
        <th className="px-5 py-2 text-left font-medium">{name}</th>
        {cols.map((i) => (
          <th key={i.key} className="hidden px-3 py-2 text-right font-medium sm:table-cell">
            {i.label}
          </th>
        ))}
        {fixed && <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Fixed</th>}
        <th className="px-5 py-2 text-right font-medium">Cost</th>
      </tr>
    </thead>
  )
}

function ByProject({ u, m, onIsolate }: { u: Usage; m: Period; onIsolate: (project: string) => void }) {
  const title = useProjectTitles()
  const { data: spend } = useQuery(q.spend())
  const current = u.isCurrentMonth ?? true
  const states = useMemo(() => new Map(spend && current ? projectStates(spend).map((s) => [s.project, s]) : []), [spend, current])
  const cols = columnsOf(m.items)
  const rows = u.projects ?? []
  if (!rows.length) return <Empty>No project used anything in this period.</Empty>
  const shared = Math.max(0, m.usage - sum(rows.map((r) => r.usd)))
  const only = u.selectedProjects?.length === 1
  const extra = (label: string, value: string, tone = 'text-foreground') => (
    <tr>
      <td className="px-5 py-2 text-muted-foreground">{label}</td>
      {cols.map((i) => (
        <td key={i.key} className="hidden sm:table-cell" />
      ))}
      <td className={cn('tnum px-5 py-2 text-right', tone)}>{value}</td>
    </tr>
  )
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full text-sm">
        <TableHead name="Project" cols={cols} />
        <tbody className="divide-y divide-border/60">
          {rows.map((r) => {
            const state = states.get(r.project)
            const used = new Map(r.items.map((i) => [i.key, i.quantity]))
            return (
              <tr key={r.project} className={cn('group transition-colors', !only && 'cursor-pointer hover:bg-muted/60')} onClick={only ? undefined : () => onIsolate(r.project)}>
                <td className="px-5 py-2">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <ProjectLogo name={r.project} className="size-5 shrink-0" />
                    {only ? (
                      <span className="truncate text-foreground">{title(r.project)}</span>
                    ) : (
                      <button type="button" className="truncate text-left text-foreground underline-offset-4 outline-none focus-visible:underline" title="Show only this project">
                        {title(r.project)}
                      </button>
                    )}
                    {state?.paused ? (
                      <Tag tone="error" className="h-5 px-1.5 text-2xs" title={pauseWords(state.paused.why)}>
                        <CirclePause />
                        Paused
                      </Tag>
                    ) : state?.fast ? (
                      <Tag tone="warning" className="h-5 px-1.5 text-2xs" title={`More than ${FAST_SHARE * 100}% of its monthly budget in the last hour`}>
                        <Zap />
                        Fast
                      </Tag>
                    ) : null}
                    {!only && <Filter className="size-3 shrink-0 text-subtle opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />}
                  </span>
                </td>
                {cols.map((i) => (
                  <td key={i.key} className="tnum hidden px-3 py-2 text-right text-foreground/85 sm:table-cell">
                    {used.get(i.key) ? usageQuantity(i.unit, used.get(i.key)!) : '–'}
                  </td>
                ))}
                <td className="tnum px-5 py-2 text-right text-foreground">{money(r.usd)}</td>
              </tr>
            )
          })}
          {!m.scoped && shared >= 0.005 && extra('Shared use', money(shared))}
          {m.fixed > 0 && extra(m.monthly == null ? 'Fixed costs' : `Fixed costs, ${money(m.monthly)} a month`, money(m.fixed))}
          {!m.scoped && m.free.usd >= 0.005 && extra('Free every month', minus(m.free.usd), 'text-success')}
          {m.tax.usd > 0 && extra('Tax', money(m.tax.usd))}
        </tbody>
        <TotalRow cols={cols} total={m.total} />
      </table>
    </div>
  )
}

function TotalRow({ cols, fixed, total }: { cols: UsageItem[]; fixed?: number; total: number }) {
  return (
    <tfoot>
      <tr className="border-t font-semibold text-foreground">
        <td className="px-5 py-2.5">Total</td>
        {cols.map((i) => (
          <td key={i.key} className="tnum hidden px-3 py-2.5 text-right sm:table-cell">
            {usageQuantity(i.unit, i.quantity)}
          </td>
        ))}
        {fixed != null && <td className="tnum hidden px-3 py-2.5 text-right sm:table-cell">{money(fixed)}</td>}
        <td className="tnum px-5 py-2.5 text-right">{money(total)}</td>
      </tr>
    </tfoot>
  )
}

function ByDay({ u, m }: { u: Usage; m: Period }) {
  const cols = columnsOf(m.items)
  const fixed = sumDays(m.items.filter((i) => i.fixed).map((i) => i.daily), u.days.length)
  const cost = (d: number) => Math.max(0, sum(m.items.map((i) => i.daily[d] ?? 0)) - (m.free.daily[d] ?? 0)) + (m.tax.daily[d] ?? 0)
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full text-sm">
        <TableHead name="Day" cols={cols} fixed={m.fixed > 0} />
        <tbody className="divide-y divide-border/60">
          {u.days.slice(m.first, m.today + 1).map((at, k) => {
            const d = m.first + k
            return (
              <tr key={at}>
                <td className="px-5 py-2 whitespace-nowrap text-foreground">
                  {day(at)}
                  {!u.complete && d === m.today && <span className="ml-2 text-xs text-muted-foreground">so far</span>}
                </td>
                {cols.map((i) => (
                  <td key={i.key} className="tnum hidden px-3 py-2 text-right text-foreground/85 sm:table-cell">
                    {usageQuantity(i.unit, i.dailyQuantity[d] ?? 0)}
                  </td>
                ))}
                {m.fixed > 0 && <td className="tnum hidden px-3 py-2 text-right text-foreground/85 sm:table-cell">{money(fixed[d] ?? 0)}</td>}
                <td className="tnum px-5 py-2 text-right text-foreground">{money(cost(d))}</td>
              </tr>
            )
          })}
        </tbody>
        <TotalRow cols={cols} fixed={m.fixed > 0 ? m.fixed : undefined} total={m.total} />
      </table>
    </div>
  )
}

/* ── one item ────────────────────────────────────────────────── */

function ItemPage({ u, item, controls, back, fetching }: { u: Usage; item: UsageItem; controls: ReactNode; back: UsageSearch; fetching: boolean }) {
  const title = useProjectTitles()
  const m = useMemo(() => periodOf(u), [u])
  const priced = item.fixed || item.usd > 0
  // What's fixed, and what adds up different things, has only a cost to show.
  const costOnly = item.fixed || item.unit === 'mixed'
  const [measure, setMeasure] = useState<'cost' | 'quantity'>(costOnly ? 'cost' : 'quantity')
  const [mode, setMode] = useState<'daily' | 'cumulative'>('daily')
  const cost = measure === 'cost' && priced
  const n = u.days.length
  const projects = useMemo(() => usageByProject(u, item.key), [u, item])
  const rows = useMemo<Row[]>(() => {
    const own: Row[] = projects.map((p, i) => ({ key: p.project, label: title(p.project), color: projectColor(i), total: cost ? p.usd : p.quantity, daily: cost ? p.daily : p.dailyQuantity }))
    const daily = cost ? item.daily : item.dailyQuantity
    // What no project's own use accounts for: all of a fixed item, some of a shared one.
    const rest = daily.map((v, d) => Math.max(0, v - sum(own.map((r) => r.daily[d] ?? 0))))
    const total = cost ? item.usd : item.quantity
    return [...named(own, n), ...(sum(rest) > 0.001 * total ? [{ key: '__rest', label: own.length ? 'Shared' : item.label, color: own.length ? 'var(--neutral)' : colorOf(item.key), total: sum(rest), daily: rest }] : [])]
  }, [projects, item, cost, title, n])
  const peak = mode === 'daily' ? Math.max(0, ...u.days.map((_, d) => sum(rows.map((r) => r.daily[d] ?? 0)))) : sum(rows.map((r) => r.total))
  const of = cost ? undefined : item
  // The list's last row, as the chart's: what no project used by itself (the files apps store, requests for no project).
  const shared = { usd: item.usd - sum(projects.map((p) => p.usd)), quantity: Math.max(0, item.quantity - sum(projects.map((p) => p.quantity))) }
  const free = m.scoped ? 0 : freeOn(u, item.key)
  const saved = savedOn(item)
  const notes = [
    free >= 0.005 && `${money(free)} of it is free this month.`,
    saved && `Concurrent compute saved ${money(saved.usd)} (${Math.round(saved.share * 100)}%): a worker for every request would be ${usageQuantity(item.unit, saved.quantity)}, ${money(saved.without)}.`,
  ].filter(Boolean)
  return (
    <Page>
      <Link to="/usage" search={back} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
        <ArrowLeft className="size-3.5" aria-hidden /> Usage
      </Link>
      <Header
        title={
          <span className="inline-flex items-center gap-2">
            {item.label}
            <Tooltip delayDuration={150}>
              <TooltipTrigger className="rounded-full text-subtle outline-none hover:text-foreground focus-visible:text-foreground" aria-label={`About ${item.label}`}>
                <Info className="size-4" />
              </TooltipTrigger>
              <TooltipContent side="bottom" align="start" className="block max-w-80 px-3.5 py-2.5 leading-relaxed">
                {item.about}
              </TooltipContent>
            </Tooltip>
          </span>
        }
        description={[item.fixed ? null : usageQuantity(item.unit, item.quantity), money(item.usd), item.rate].filter(Boolean).join(' · ')}
        controls={controls}
      />
      <div className={cn('flex flex-col gap-4 transition-opacity', fetching && 'opacity-75')}>
        <Panel>
          <PanelHeader
            title={
              <>
                Per day
                {scaleOf(of, peak).unit && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{scaleOf(of, peak).unit}</span>}
              </>
            }
            actions={
              <>
                {!costOnly && priced && (
                  <Segmented
                    label="Measure"
                    value={measure}
                    onChange={setMeasure}
                    options={[
                      { value: 'quantity', label: 'Used' },
                      { value: 'cost', label: 'Cost' },
                    ]}
                  />
                )}
                <ChartMode mode={mode} setMode={setMode} />
              </>
            }
          />
          <div className="px-5 py-4">
            {peak > 0 ? (
              <MonthColumns
                days={u.days}
                series={rows}
                values={rows.map((r) => r.daily)}
                upto={m.today}
                cumulative={mode === 'cumulative'}
                cumulativeLabel={(u.isCurrentMonth ?? true) ? 'month to date' : 'running total'}
                format={axisOf(of, peak)}
                tip={of ? (v) => usageQuantity(item.unit, v) : money}
                height={220}
                label={`${item.label} per day`}
              />
            ) : (
              <Empty>Nothing used in this period.</Empty>
            )}
            {notes.length > 0 && <p className="tnum mt-3 text-xs text-muted-foreground">{notes.join(' ')}</p>}
          </div>
        </Panel>
        {item.parts?.length ? <Parts item={item} /> : null}
        {projects.length > 0 && (
          <Panel className="overflow-hidden">
            <PanelHeader title="By project" />
            <ul>
              {projects.map((p, i) => (
                <li key={p.project} className="grid grid-cols-[minmax(0,1fr)_auto_4.5rem] items-center gap-x-5 border-b px-5 py-2.5 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_10rem_7rem_6rem]">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: i < NAMED ? projectColor(i) : USAGE_PROJECT_PALETTE[5] }} />
                    <Link to="/projects/$project" params={{ project: p.project }} className="truncate text-sm text-foreground underline-offset-4 hover:underline">
                      {title(p.project)}
                    </Link>
                  </span>
                  <Meter className="hidden h-1 sm:block" value={p.quantity} max={item.quantity} />
                  <span className="tnum text-right text-sm text-muted-foreground">{usageQuantity(item.unit, p.quantity)}</span>
                  <span className="tnum text-right text-sm text-foreground">{money(p.usd)}</span>
                </li>
              ))}
              {shared.usd >= 0.005 && (
                <li className="grid grid-cols-[minmax(0,1fr)_auto_4.5rem] items-center gap-x-5 px-5 py-2.5 sm:grid-cols-[minmax(0,1fr)_10rem_7rem_6rem]">
                  <span className="flex items-center gap-2.5 text-sm text-foreground">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: 'var(--neutral)' }} />
                    Shared
                  </span>
                  <Meter className="hidden h-1 sm:block" value={shared.quantity} max={item.quantity} />
                  <span className="tnum text-right text-sm text-muted-foreground">{usageQuantity(item.unit, shared.quantity)}</span>
                  <span className="tnum text-right text-sm text-foreground">{money(shared.usd)}</span>
                </li>
              )}
            </ul>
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
  const title = item.fixed
    ? `What's in the ${item.rate}`
    : item.key === 'network-transfer'
      ? 'By where the caller is'
      : item.key === 'storage' || item.key === 'database-storage'
        ? "What's kept now"
        : item.key === 'builds'
          ? 'What ran'
          : 'What was counted'
  return (
    <Panel className="overflow-hidden">
      <PanelHeader title={title} />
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
                      {item.fixed ? money(r.monthly ?? 0) : (r.used ?? usageQuantity(item.unit, r.quantity ?? 0))}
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

export function UsageBodySkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading usage" className="flex flex-col gap-4">
      <Panel className="flex flex-col gap-2.5 px-5 py-4">
        <Bone className="h-3 w-28 opacity-60" />
        <Skeleton className="h-7 w-32" />
      </Panel>
      <Panel>
        <div className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
          <Bone className="h-4 w-28" />
          <Skeleton className="h-9 w-44 rounded-full" />
        </div>
        <div className="p-5">
          <ChartSkeleton height={220} bars={30} />
        </div>
      </Panel>
      <Panel className="overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
          <Bone className="h-4 w-24" />
          <Skeleton className="h-9 w-56 rounded-full" />
        </div>
        {[0, 1, 2, 3, 4].map((k) => (
          <div key={k} className="flex items-center gap-4 border-b px-5 py-2.5 last:border-0">
            <Skeleton className="size-2 rounded-full" />
            <Bone className="w-40" />
            <Bone className="ml-auto w-16" />
          </div>
        ))}
      </Panel>
    </div>
  )
}

export function UsagePending() {
  return (
    <PageSkeleton title="Usage">
      <UsageBodySkeleton />
    </PageSkeleton>
  )
}
