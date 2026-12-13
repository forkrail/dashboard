import { Fragment, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, ChevronRight, CirclePause, Filter, Gauge, Zap } from 'lucide-react'

import { q } from '#/lib/api'
import { freeTotals, taxPercent, taxTotals } from '#/lib/allowances'
import type { Usage, UsageProjectBreakdown } from '#/lib/data/types'
import { usd, usdShort } from '#/lib/format'
import { FAST_SHARE, pauseWords, projectStates, share as budgetShare } from '#/lib/spend'
import { monthPace, usageQuantity } from '#/lib/usage'
import { cn } from '#/lib/utils'
import { TrendLine } from './charts'
import { Tag } from './common'
import { ProjectLogo } from './project-logo'
import { ProjectName } from './project-name'
import { Button } from './ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'

const FIRST_PROJECTS = 10

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const money = (v: number) => (v > 0 && v < 0.005 ? '<$0.01' : usd(v))
const minus = (v: number) => `−${money(v)}`
const percent = (part: number, whole: number) => {
  const p = whole > 0 ? (part / whole) * 100 : 0
  return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`
}

const COLS =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-5 sm:grid-cols-[minmax(0,1fr)_5rem_7rem] lg:grid-cols-[minmax(0,1fr)_5rem_13.5rem_7rem]'

/**
 * Per-project cost breakdown inside Usage's Breakdown panel — modeled on
 * Spend Management's Projects card, enriched with daily sparklines, category
 * cost mix, Production vs Preview split, and inline itemized drill-down.
 */
export function ByProject({
  u,
  first,
  today,
  colorOf,
  scoped,
  onIsolate,
  itemSearch,
}: {
  u: Usage
  first: number
  today: number
  colorOf: (key: string) => string
  scoped: boolean
  onIsolate: (project: string) => void
  itemSearch: (itemKey: string, overrideProjects?: string[]) => Record<string, string | undefined>
}) {
  const [expanded, setExpanded] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const { data: spendData } = useQuery(q.spend())

  const spendByProject = useMemo(() => {
    if (!spendData) return new Map<string, ReturnType<typeof projectStates>[number]>()
    return new Map(projectStates(spendData).map((s) => [s.project, s]))
  }, [spendData])

  const projects = u.projects ?? []
  const projectsTotal = sum(projects.map((p) => p.usd))
  const visible = showAll ? projects : projects.slice(0, FIRST_PROJECTS)
  const isCurrent = u.isCurrentMonth ?? true
  const complete = u.complete ?? false
  // For an in-progress period, leave today out of the sparkline once whole days exist so it doesn't artificially dip.
  const trendUpto = complete ? today + 1 : today > first ? today : today + 1

  const sharedFixed = sum(u.items.filter((i) => i.fixed || i.group === 'database').map((i) => i.usd))
  const unattributedMetered = scoped ? 0 : Math.max(0, sum(u.items.filter((i) => !i.fixed && i.group !== 'database').map((i) => i.usd)) - projectsTotal)
  const sharedTotal = sharedFixed + unattributedMetered
  const listTotal = projectsTotal + sharedTotal
  const free = freeTotals(u).usd
  const tax = taxTotals(u, 0)
  const grandTotal = Math.max(0, listTotal - free) + tax.usd
  const isolatedOne = (u.selectedProjects?.length ?? 0) === 1

  if (!projects.length) {
    return <p className="px-5 py-12 text-center text-sm text-muted-foreground">No project usage recorded in this period.</p>
  }

  return (
    <div>
      <div className={cn(COLS, 'border-b py-2.5 text-xs font-medium text-muted-foreground')}>
        <span>Project</span>
        <span className="hidden sm:block" />
        <span className="hidden items-center gap-2 whitespace-nowrap lg:flex">
          <span>Share</span>
          <span className="ml-auto inline-flex items-center gap-2 text-2xs font-normal text-subtle">
            <span className="inline-flex items-center gap-1">
              <span className="size-1.5 rounded-full bg-series" />
              Fn
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-1.5 rounded-full bg-tint-teal" />
              Transfer
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-1.5 rounded-full bg-tint-blue" />
              Other
            </span>
          </span>
        </span>
        <span className="text-right">Cost</span>
      </div>

      {visible.map((p) => {
        const isOpen = expanded === p.project
        const spend = isCurrent ? spendByProject.get(p.project) : undefined
        const pctBudget = spend ? budgetShare(p.usd, spend.budget) : null
        const pace = isCurrent ? monthPace(p.usd, u) : null
        const sharePct = projectsTotal > 0 ? (p.usd / projectsTotal) * 100 : 0
        const fnShare = p.usd > 0 ? (p.functionsUsd / p.usd) * sharePct : 0
        const txShare = p.usd > 0 ? (p.transferUsd / p.usd) * sharePct : 0
        const otherShare = Math.max(0, sharePct - fnShare - txShare)
        const showEnvSplit = (u.env ?? 'all') === 'all' && p.previewUsd >= 0.005

        return (
          <Fragment key={p.project}>
            <div
              role="button"
              tabIndex={0}
              aria-expanded={isOpen}
              onClick={() => setExpanded((cur) => (cur === p.project ? null : p.project))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setExpanded((cur) => (cur === p.project ? null : p.project))
                }
              }}
              className={cn(
                COLS,
                'group cursor-pointer border-b py-3 outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60',
                isOpen && 'bg-muted/45 hover:bg-muted/60',
              )}
            >
              <div className="flex min-w-0 items-center gap-3">
                <ChevronRight
                  className={cn('size-3.5 shrink-0 text-subtle transition-transform', isOpen && 'rotate-90 text-foreground')}
                  aria-hidden
                />
                <ProjectLogo name={p.project} className="size-8 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-medium text-foreground">
                      <ProjectName id={p.project} />
                    </span>
                    {spend?.paused && (
                      <Tag tone="error" className="h-5 px-1.5 text-2xs">
                        <CirclePause />
                        Paused
                      </Tag>
                    )}
                    {spend?.fast && !spend.paused && (
                      <Tag tone="warning" className="h-5 px-1.5 text-2xs" title={`More than ${FAST_SHARE * 100}% of its monthly budget in the last hour`}>
                        <Zap />
                        Fast
                      </Tag>
                    )}
                    {spend?.exempt && (
                      <Tag tone="signal" className="h-5 px-1.5 text-2xs">
                        Kept running
                      </Tag>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {spend?.paused ? (
                      pauseWords(spend.paused.why)
                    ) : spend?.budget != null ? (
                      <>
                        Own budget {money(spend.budget)}
                        {pctBudget != null ? ` · ${pctBudget}% spent` : ''}
                      </>
                    ) : showEnvSplit ? (
                      <>
                        Prod {money(p.productionUsd)} · Preview {money(p.previewUsd)}
                      </>
                    ) : (
                      topDrivers(p)
                    )}
                  </p>
                </div>
              </div>

              <TrendLine
                values={p.daily.slice(first, trendUpto)}
                color="var(--series)"
                className="hidden sm:block"
                label={`${p.project}, cost per day`}
              />

              <Tooltip delayDuration={150}>
                <TooltipTrigger asChild>
                  <div className="hidden items-center gap-2.5 lg:flex">
                    <span className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                      {fnShare > 0 && <span className="block h-full bg-series" style={{ width: `${fnShare}%` }} />}
                      {txShare > 0 && <span className="block h-full bg-tint-teal" style={{ width: `${txShare}%` }} />}
                      {otherShare > 0 && <span className="block h-full bg-tint-blue" style={{ width: `${otherShare}%` }} />}
                    </span>
                    <span className="tnum w-9 text-right text-xs text-muted-foreground">{percent(p.usd, projectsTotal)}</span>
                  </div>
                </TooltipTrigger>
                <TooltipContent side="top" className="block px-3 py-2 text-xs leading-relaxed">
                  <span className="block font-semibold">
                    <ProjectName id={p.project} /> · {percent(p.usd, projectsTotal)} of usage
                  </span>
                  <span className="block opacity-85">
                    Functions {money(p.functionsUsd)} · Transfer {money(p.transferUsd)}
                    {p.otherUsd >= 0.005 ? ` · Other ${money(p.otherUsd)}` : ''}
                  </span>
                </TooltipContent>
              </Tooltip>

              <div className="text-right">
                <p className="display text-base leading-none tabular-nums text-foreground">{money(p.usd)}</p>
                <p className="tnum mt-1 text-xs text-subtle">
                  {pace != null ? `~${usdShort(pace)}/mo` : `${percent(p.usd, projectsTotal)} of usage`}
                </p>
              </div>
            </div>

            {isOpen && (
              <ProjectDetail
                p={p}
                env={u.env ?? 'all'}
                colorOf={colorOf}
                isolated={isolatedOne && u.selectedProjects?.[0] === p.project}
                onIsolate={() => onIsolate(p.project)}
                itemSearch={(key) => itemSearch(key, [p.project])}
              />
            )}
          </Fragment>
        )
      })}

      {projects.length > FIRST_PROJECTS && (
        <div className="flex justify-center border-b px-5 py-3">
          <Button variant="outline" size="sm" onClick={() => setShowAll((v) => !v)}>
            {showAll ? `Show the first ${FIRST_PROJECTS}` : `Show all ${projects.length} projects`}
          </Button>
        </div>
      )}

      {/* Reconciliation footer: always shows selected projects subtotal alongside fixed platform, allowances and tax so it reconciles with the headline total. */}
      <div className="divide-y bg-muted/20">
        <div className="flex items-baseline justify-between gap-4 px-5 py-2.5 text-sm">
          <span className="text-muted-foreground">
            {scoped ? 'Selected projects' : 'Projects subtotal'}{' '}
            <span className="text-xs text-subtle">({projects.length} {projects.length === 1 ? 'project' : 'projects'})</span>
          </span>
          <span className="tnum font-medium text-foreground">{money(projectsTotal)}</span>
        </div>
        {sharedTotal > 0 && (
          <div className="flex items-baseline justify-between gap-4 px-5 py-2.5 text-sm">
            <span className="min-w-0 text-muted-foreground">
              {scoped ? 'Fixed platform' : 'Shared platform & database'}{' '}
              <span className="hidden text-xs text-subtle sm:inline">
                — {scoped ? 'routers, global network, logs (unchanged by filters)' : 'routers, global network, logs, database'}
              </span>
            </span>
            <span className="tnum shrink-0 font-medium text-foreground">{money(sharedTotal)}</span>
          </div>
        )}
        {free > 0 && (
          <div className="flex items-baseline justify-between gap-4 px-5 py-2.5 text-sm">
            <span className="text-muted-foreground">Free allowances</span>
            <span className="tnum font-medium text-success">{minus(free)}</span>
          </div>
        )}
        {tax.usd > 0 && (
          <div className="flex items-baseline justify-between gap-4 px-5 py-2.5 text-sm">
            <span className="text-muted-foreground">Tax ({taxPercent(tax.rate)})</span>
            <span className="tnum font-medium text-foreground">{money(tax.usd)}</span>
          </div>
        )}
        <div className="flex items-baseline justify-between gap-4 bg-card px-5 py-4">
          <span className="text-sm font-semibold text-foreground">{complete ? 'Total for period' : 'Total so far'}</span>
          <span className="tnum text-base font-semibold text-foreground">{money(grandTotal)}</span>
        </div>
      </div>
    </div>
  )
}

function topDrivers(p: UsageProjectBreakdown) {
  const paid = p.items.filter((i) => i.usd >= 0.005).slice(0, 2)
  if (!paid.length) return 'No billable usage'
  return paid.map((i) => `${i.label} ${percent(i.usd, p.usd)}`).join(' · ')
}

/** Inline expanded drawer for one project: Production/Preview split, quick actions, and itemized costs. */
function ProjectDetail({
  p,
  env,
  colorOf,
  isolated,
  onIsolate,
  itemSearch,
}: {
  p: UsageProjectBreakdown
  env: 'all' | 'production' | 'preview'
  colorOf: (key: string) => string
  isolated: boolean
  onIsolate: () => void
  itemSearch: (key: string) => Record<string, string | undefined>
}) {
  const bothEnvs = p.productionUsd + p.previewUsd
  const prodPct = bothEnvs > 0 ? (p.productionUsd / bothEnvs) * 100 : 100

  return (
    <div className="border-b bg-muted/30 px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {env === 'all' && bothEnvs > 0 ? (
          <div className="flex min-w-56 flex-col gap-1.5">
            <div className="flex items-center gap-3 text-xs">
              <span className="inline-flex items-center gap-1.5 text-foreground">
                <span className="size-2 rounded-full bg-series" />
                Production <span className="tnum font-medium">{money(p.productionUsd)}</span>
                <span className="tnum text-muted-foreground">({percent(p.productionUsd, bothEnvs)})</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-foreground">
                <span className="size-2 rounded-full bg-tint-teal" />
                Preview <span className="tnum font-medium">{money(p.previewUsd)}</span>
                <span className="tnum text-muted-foreground">({percent(p.previewUsd, bothEnvs)})</span>
              </span>
            </div>
            <div className="flex h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-muted">
              <span className="block h-full bg-series" style={{ width: `${prodPct}%` }} />
              <span className="block h-full flex-1 bg-tint-teal" />
            </div>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {env === 'production' ? 'Production deployments only' : env === 'preview' ? 'Preview deployments only' : 'Itemized breakdown'}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          {!isolated && (
            <Button variant="outline" size="sm" onClick={onIsolate}>
              <Filter className="size-3.5" />
              Filter to project
            </Button>
          )}
          <Button variant="ghost" size="sm" asChild>
            <Link to="/settings/spend">
              <Gauge className="size-3.5 text-muted-foreground" />
              Budget
            </Link>
          </Button>
          <Button variant="ghost" size="sm" asChild>
            <Link to="/projects/$project" params={{ project: p.project }}>
              Open project
              <ArrowUpRight className="size-3.5 text-muted-foreground" />
            </Link>
          </Button>
        </div>
      </div>

      {p.items.length > 0 && (
        <div className="mt-3.5 overflow-hidden rounded-xl border bg-card">
          {p.items.map((it) => (
            <Link
              key={it.key}
              to="/usage"
              search={itemSearch(it.key)}
              className="group flex items-center gap-3 border-b px-3.5 py-2 text-xs transition-colors last:border-b-0 hover:bg-muted/50"
            >
              <span className="size-2 shrink-0 rounded-full" style={{ background: colorOf(it.key) }} />
              <span className="min-w-0 flex-1 truncate font-medium text-foreground">{it.label}</span>
              <span className="tnum hidden text-muted-foreground sm:inline">{usageQuantity(it.unit, it.quantity)}</span>
              <span className="tnum w-16 text-right font-medium text-foreground">{it.usd > 0 ? money(it.usd) : 'No charge'}</span>
              <ChevronRight className="size-3.5 shrink-0 text-subtle opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
