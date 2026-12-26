/*
 * A project's CDN section: one entry in the sidebar, four tabs. Overview
 * follows the window's requests to where each ended (a copy at the edge, the
 * firewall, a rule, a file, the server's cache or the app), says why the rest
 * weren't answered from a copy and what that costs in time, and where the
 * visitors and the functions were. On an install without CloudFront (the
 * default) there's no edge: the routers' own cache takes its place, from the
 * routers' log alone (`CdnOverview.edge`). Cache purges and shows each cache layer.
 * Redirects and Routing rules are the project's own lists
 * (redirects-view.tsx, routing-rules-view.tsx); every step in order is the
 * routing order (routing-section.tsx), linked from Overview.
 */

import { useMemo, useState, type ReactNode } from 'react'
import { Link, useHydrated, useLocation, useNavigate } from '@tanstack/react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowRight, ArrowUpRight, Info } from 'lucide-react'

import { q } from '#/lib/api'
import { type CdnOverview, type CdnTotals, type NotCached, type PathStep, EDGE_PLACES, change, edgeName, placeName, share } from '#/lib/cdn'
import type { Range } from '#/lib/data/types'
import { compact, bytes, ms, num } from '#/lib/format'
import type { CacheStore } from '#/lib/next'
import { OBS_RANGES, isRange } from '#/lib/observability'
import { functionRegion } from '#/lib/regions'
import { MAP, MAP_HEIGHT, REGION_PLACES, landPath, project as toMap } from '#/lib/world'
import { cn } from '#/lib/utils'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/components/ui/select'
import { BarList, Legend, Sparkline, StackedColumns } from './charts'
import { Meter, Panel, PanelHeader, Segmented, sectionLink } from './common'
import { PurgeCard, Purges } from './cache-view'
import { useObsRange } from './observability-tabs'
import { ChartSkeleton, PanelSkeleton } from './skeletons'

const TABS = [
  { to: '/projects/$project/cdn', label: 'Overview', exact: true },
  { to: '/projects/$project/cdn/caches', label: 'Cache', exact: false },
  { to: '/projects/$project/cdn/redirects', label: 'Redirects', exact: false },
  { to: '/projects/$project/cdn/rules', label: 'Routing rules', exact: false },
] as const

const TAB = cn(
  'relative inline-flex h-9 shrink-0 items-center rounded-t-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
  'after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-signal after:opacity-0 after:transition-opacity',
  'data-[status=active]:text-foreground data-[status=active]:after:opacity-100',
)

/** The section's tabs, as links that keep the window, and on Overview and Cache the window at the row's end. */
export function CdnTabs({ project }: { project: string }) {
  const range = useObsRange()
  const search = range === '24h' ? {} : { range }
  const ranged = useLocation({ select: (l) => /\/cdn(\/caches)?\/?$/.test(l.pathname) })
  return (
    <div className="mb-4 flex items-center gap-3 border-b">
      <nav aria-label="CDN" className="scroll-thin -ml-1 flex min-w-0 flex-1 gap-0.5 overflow-x-auto pl-1">
        {TABS.map((t) => (
          <Link key={t.to} to={t.to} params={{ project }} search={search} activeOptions={{ exact: t.exact, includeSearch: false }} className={TAB}>
            {t.label}
          </Link>
        ))}
      </nav>
      {ranged && <Window />}
    </div>
  )
}

/** The window the numbers cover. */
function Window() {
  const range = useObsRange()
  const navigate = useNavigate()
  const choose = (v: string) => {
    if (!isRange(v)) return
    void navigate({ to: '.', search: ((s: Record<string, unknown>) => ({ ...s, range: v === '24h' ? undefined : v })) as never, replace: true })
  }
  return (
    <div className="shrink-0 pb-1">
      <Select value={range} onValueChange={choose}>
        <SelectTrigger size="sm" className="w-36" aria-label="Window">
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
    </div>
  )
}

/* ── numbers and their change ────────────────────────────────── */

const pct1 = (n: number) => `${n.toFixed(1)}%`

/**
 * How a number moved since the window before, green when it moved the right
 * way. `points`: a rate's change in points, not in percent of itself.
 */
function Change({ now, before, good, points }: { now: number; before: number | null | undefined; good: 'up' | 'down'; points?: boolean }) {
  const d = points ? (before == null ? null : now - before) : change(now, before)
  if (d == null || !Number.isFinite(d)) return null
  const flat = Math.abs(d) < 0.05
  const better = flat ? null : (d > 0) === (good === 'up')
  return (
    <span
      className={cn(
        'tnum inline-flex h-5 items-center rounded-md px-1.5 text-2xs font-medium',
        better === null ? 'bg-muted text-muted-foreground' : better ? 'bg-success-soft text-success' : 'bg-error-soft text-error',
      )}
      title="Against the window before"
    >
      {flat ? '0%' : `${d > 0 ? '+' : ''}${Math.abs(d) >= 100 ? Math.round(d) : d.toFixed(1)}%`}
    </span>
  )
}

const errRate = (t: CdnTotals) => share(t.errors, t.requests)
const hitRate = (t: CdnTotals) => share(t.hits, t.hits + t.misses + t.bypasses)

/* ── Overview ────────────────────────────────────────────────── */

type CdnLink = '/projects/$project/cdn/caches' | '/projects/$project/cdn/redirects' | '/projects/$project/firewall' | '/projects/$project/observability'

/** Each place a request can end, in the order a request meets them. */
const STEPS: Record<PathStep, { label: string; color: string; to?: CdnLink }> = {
  edge: { label: 'Edge cache', color: 'var(--series)', to: '/projects/$project/cdn/caches' },
  firewall: { label: 'Firewall', color: 'var(--tint-rose)', to: '/projects/$project/firewall' },
  rules: { label: 'Redirects and rules', color: 'var(--chart-3)', to: '/projects/$project/cdn/redirects' },
  files: { label: 'Files', color: 'var(--tint-blue)' },
  server: { label: 'Server cache', color: 'var(--tint-teal)', to: '/projects/$project/cdn/caches' },
  app: { label: 'Your app', color: 'var(--warning)', to: '/projects/$project/observability' },
  other: { label: 'Other', color: 'var(--baseline)' },
}

const REASONS: Record<NotCached, string> = {
  miss: 'First request or expired',
  no_header: 'No cache header',
  private: 'Private or no-store',
  cookie: 'Sets a cookie',
  visitor: 'Depends on the visitor',
  method: 'Not GET or HEAD',
  error: 'Error answer',
  page: 'Page the server cache keeps',
  tags: 'Has cache tags',
  off: 'Edge cache off',
  gone: 'Visitor left first',
  unrecorded: 'Before recording began',
}

/**
 * The CDN's figures, from hydration on. The loader's query streams behind the page, so the browser
 * can have them before it hydrates what the server drew without them.
 */
function useCdn(project: string, range: Range) {
  const hydrated = useHydrated()
  const { data, isFetching } = useQuery({ ...q.cdnOverview(project, range), placeholderData: keepPreviousData })
  return { data: hydrated ? data : undefined, isFetching: hydrated && isFetching, hydrated }
}

export function CdnOverviewView({ project, range }: { project: string; range: Range }) {
  const { data, isFetching } = useCdn(project, range)
  if (!data) return <OverviewSkeleton />
  const c = data.cdn
  if (!c) return <NotRecorded />
  const t = c.totals
  const b = c.before
  // Without an edge, the cache's card only where something could have been kept: a site of
  // files alone has nothing for it.
  const cached = c.edge || c.series.some((p) => p.hits + p.misses + p.bypasses > 0)
  const corner = (to: '/projects/$project/observability' | '/projects/$project/cdn/caches' | '/projects/$project/firewall') => (
    <Link to={to} params={{ project }} search={to === '/projects/$project/firewall' ? {} : range === '24h' ? {} : { range }} className="text-muted-foreground hover:text-foreground" aria-label="See more">
      <ArrowUpRight className="size-4" />
    </Link>
  )
  return (
    <div className={cn('flex flex-col gap-3 transition-opacity', isFetching && 'opacity-80')}>
      <RequestPath cdn={c} project={project} range={range} />
      <Regions cdn={c} project={project} />
      <div className={cn('grid gap-3', cached ? 'lg:grid-cols-3' : 'lg:grid-cols-2')}>
        <FigureCard title="Requests" to={corner('/projects/$project/observability')}>
          <Figure label="Requests" value={compact(t.requests)} change={<Change now={t.requests} before={b?.requests} good="up" />} trend={c.series.map((p) => p.requests)} />
          <Figure
            label="Errors (5xx)"
            value={pct1(errRate(t))}
            change={<Change now={errRate(t)} before={b ? errRate(b) : null} good="down" points />}
            trend={c.series.map((p) => share(p.errors, p.requests))}
            color="var(--error)"
          />
          <Figure label="Firewall" value={compact(t.blocked)} change={<Change now={t.blocked} before={b?.blocked} good="down" />} trend={c.series.map((p) => p.blocked)} color="var(--tint-rose)" />
        </FigureCard>
        {cached && (
          <FigureCard title={c.edge ? 'Edge cache' : 'Server cache'} to={corner('/projects/$project/cdn/caches')}>
            <Figure label="Hit rate" value={pct1(hitRate(t))} change={<Change now={hitRate(t)} before={b ? hitRate(b) : null} good="up" points />} trend={c.series.map((p) => share(p.hits, p.hits + p.misses + p.bypasses))} />
            {c.split ? (
              <>
                <Figure label="Misses" value={compact(t.misses)} change={<Change now={t.misses} before={c.beforeSplit ? b?.misses : null} good="down" />} trend={c.series.map((p) => p.misses)} color="var(--warning)" />
                <Figure label="Bypasses" value={compact(t.bypasses)} change={<Change now={t.bypasses} before={c.beforeSplit ? b?.bypasses : null} good="down" />} trend={c.series.map((p) => p.bypasses)} color="var(--baseline)" />
              </>
            ) : (
              // Where misses and bypasses aren't told apart, the hits and the rest.
              <>
                <Figure label="Hits" value={compact(t.hits)} change={<Change now={t.hits} before={b?.hits} good="up" />} trend={c.series.map((p) => p.hits)} />
                <Figure
                  label="Not cached"
                  value={compact(t.misses + t.bypasses)}
                  change={<Change now={t.misses + t.bypasses} before={b ? b.misses + b.bypasses : null} good="down" />}
                  trend={c.series.map((p) => p.misses + p.bypasses)}
                  color="var(--warning)"
                />
              </>
            )}
          </FigureCard>
        )}
        <FigureCard title="Time to first byte (p90)">
          <Figure label="All" value={t.ttfbP90 == null ? '—' : ms(t.ttfbP90)} change={t.ttfbP90 != null && <Change now={t.ttfbP90} before={b?.ttfbP90} good="down" />} trend={c.series.map((p) => p.ttfbP90 ?? 0)} />
          <Figure label="Cached" value={t.ttfbCachedP90 == null ? '—' : ms(t.ttfbCachedP90)} change={t.ttfbCachedP90 != null && <Change now={t.ttfbCachedP90} before={b?.ttfbCachedP90} good="down" />} trend={c.series.map((p) => p.ttfbCachedP90 ?? 0)} color="var(--tint-teal)" />
          <Figure label="Not cached" value={t.ttfbFreshP90 == null ? '—' : ms(t.ttfbFreshP90)} change={t.ttfbFreshP90 != null && <Change now={t.ttfbFreshP90} before={b?.ttfbFreshP90} good="down" />} trend={c.series.map((p) => p.ttfbFreshP90 ?? 0)} color="var(--warning)" />
        </FigureCard>
      </div>
      <NotCachedPanel cdn={c} />
    </div>
  )
}

/** One figure of a card: its name, value and change on the left, its trend on the right. */
function Figure({ label, value, change: moved, trend, color }: { label: string; value: ReactNode; change?: ReactNode; trend?: number[]; color?: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,7rem)_1fr] items-center gap-3 px-4 py-2">
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-1.5">
          <span className="tnum text-base leading-none font-medium text-foreground">{value}</span>
          {moved}
        </p>
      </div>
      {trend ? <Sparkline values={trend} color={color} className="h-7" label={`${label} over the window`} /> : <span />}
    </div>
  )
}

/** A card of figures, its title linking to where they're shown in full. */
function FigureCard({ title, to, children }: { title: string; to?: ReactNode; children: ReactNode }) {
  return (
    <Panel className="min-w-0">
      <div className="flex items-center justify-between border-b px-4 py-2">
        <h2 className="title">{title}</h2>
        {to}
      </div>
      <div className="divide-y">{children}</div>
    </Panel>
  )
}

/** The window's requests by where each ended, and the share that never needed the app. */
function RequestPath({ cdn, project, range }: { cdn: CdnOverview; project: string; range: Range }) {
  const t = cdn.totals
  const b = cdn.before
  const all = cdn.path.reduce((a, p) => a + p.requests, 0)
  const app = cdn.path.find((p) => p.step === 'app')
  const allBefore = cdn.path.reduce((a, p) => a + (p.before ?? 0), 0)
  const without = share(all - (app?.requests ?? 0), all)
  const withoutBefore = allBefore ? share(allBefore - (app?.before ?? 0), allBefore) : null
  const search = range === '24h' ? {} : { range }
  return (
    <Panel className="min-w-0">
      <div className="flex flex-col gap-2.5 px-4 py-3">
        {/* The title, the figure the panel exists for, and the way to every step, on one line. */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2 className="title mr-2">Where requests ended</h2>
          {/* A static site answered at the edge says so; without an edge, what never needed an app. */}
          {app || !cdn.edge ? (
            <>
              <span className="display tnum text-xl leading-none">{pct1(without)}</span>
              <span className="text-sm text-muted-foreground">served without your app</span>
              <Change now={without} before={withoutBefore} good="up" points />
            </>
          ) : (
            <>
              <span className="display tnum text-xl leading-none">{pct1(hitRate(t))}</span>
              <span className="text-sm text-muted-foreground">answered at the edge</span>
              <Change now={hitRate(t)} before={b ? hitRate(b) : null} good="up" points />
            </>
          )}
          <Link to="/projects/$project/cdn/routing-order" params={{ project }} className={cn(sectionLink, 'ml-auto inline-flex items-center gap-1')}>
            Routing order <ArrowRight className="size-3" />
          </Link>
        </div>
        <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full" role="img" aria-label="Requests by where they ended">
          {cdn.path.map((p) => (
            <span key={p.step} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${share(p.requests, all)}%`, minWidth: 3, background: STEPS[p.step].color }} title={`${STEPS[p.step].label}: ${pct1(share(p.requests, all))}`} />
          ))}
        </div>
        <ul className="flex flex-wrap gap-x-5 gap-y-1.5">
          {cdn.path.map((p) => {
            const s = STEPS[p.step]
            const body = (
              <>
                <span className="size-2 shrink-0 rounded-[2px]" style={{ background: s.color }} />
                <span className="text-foreground">{s.label}</span>
                <span className="tnum font-medium text-foreground">{pct1(share(p.requests, all))}</span>
                <span className="tnum text-muted-foreground">{compact(p.requests)}</span>
              </>
            )
            return (
              <li key={p.step}>
                {s.to ? (
                  <Link to={s.to} params={{ project }} search={s.to.startsWith('/projects/$project/cdn') ? search : {}} className="inline-flex items-center gap-1.5 text-sm underline-offset-4 hover:underline">
                    {body}
                  </Link>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-sm">{body}</span>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </Panel>
  )
}

/** What the edge didn't answer from a copy: why, and the paths it happened to most. */
function NotCachedPanel({ cdn }: { cdn: CdnOverview }) {
  const reasons = cdn.notCached
  const paths = cdn.notCachedPaths ?? []
  const all = (reasons ?? []).reduce((a, r) => a + r.requests, 0)
  // Not recorded on this install yet: nothing to show.
  if (!reasons) return null
  return (
    <Panel className="min-w-0">
      <PanelHeader title="Not cached at the edge" className="px-4 py-2" />
      {!reasons.length ? (
        <p className="px-4 py-4 text-sm text-muted-foreground">Everything was cached.</p>
      ) : (
        <div className="grid gap-x-6 gap-y-3 px-1 py-2 lg:grid-cols-2">
          <div className="min-w-0">
            <p className="mb-1.5 px-3 text-xs text-muted-foreground">Why</p>
            <BarList dense items={reasons.map((r) => ({ key: r.reason, label: REASONS[r.reason], value: r.requests, extra: pct1(share(r.requests, all)) }))} />
          </div>
          {paths.length > 0 && (
            <div className="min-w-0">
              <p className="mb-1.5 px-3 text-xs text-muted-foreground">Paths</p>
              <BarList dense items={paths.map((p) => ({ key: p.path, label: <span className="font-mono text-xs">{p.path}</span>, value: p.requests, extra: REASONS[p.reason], title: p.path }))} />
            </div>
          )}
        </div>
      )}
    </Panel>
  )
}

function NotRecorded() {
  return (
    <Panel>
      <p className="flex items-start gap-2.5 px-4 py-4 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" />
        This install doesn’t record CDN numbers yet.
      </p>
    </Panel>
  )
}

function OverviewSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <PanelSkeleton rows={2} />
      <PanelSkeleton rows={7} />
      <div className="grid gap-3 lg:grid-cols-3">
        <PanelSkeleton rows={3} />
        <PanelSkeleton rows={3} />
        <PanelSkeleton rows={3} />
      </div>
    </div>
  )
}

/* ── regions and the map ─────────────────────────────────────── */

const SHOWN = 8

/** Where a function region is on the map: its data centres, else the airport of its city. */
function regionPlace(region: string) {
  const p = REGION_PLACES[region]
  if (p) return { lat: p.lat, lon: p.lon }
  const code = functionRegion(region)?.vercel.slice(0, 3).toUpperCase()
  const e = code ? EDGE_PLACES[code] : undefined
  return e ? { lat: e.lat, lon: e.lon } : null
}

function Regions({ cdn, project }: { cdn: CdnOverview; project: string }) {
  // Where the edge locations aren't recorded, the map shows the app's regions alone, and nothing without functions.
  const visitors = cdn.edges !== null
  const [chosen, setView] = useState<'edges' | 'functions'>('edges')
  const view = visitors ? chosen : 'functions'
  const [all, setAll] = useState(false)
  const edges = cdn.edges ?? []
  const edgeTotal = edges.reduce((a, e) => a + e.requests, 0)
  // Every region the functions are set to run in, busiest first, with the ones that ran nothing after.
  const fnTotal = cdn.functions.reduce((a, f) => a + f.requests, 0)
  const fns = [...cdn.functions, ...cdn.functionRegions.filter((r) => !cdn.functions.some((f) => f.region === r)).map((region) => ({ region, requests: 0 }))]
  const rows =
    view === 'edges'
      ? edges.map((e) => ({ key: e.code, name: edgeName(e.code), code: null as string | null, share: share(e.requests, edgeTotal), cached: share(e.hits, e.requests) as number | null, place: EDGE_PLACES[e.code] ?? null }))
      : fns.map((f) => {
          const r = functionRegion(f.region)
          return { key: f.region, name: r ? placeName(r.city, r.country) : f.region, code: r?.vercel ?? null, share: share(f.requests, fnTotal), cached: null, place: regionPlace(f.region) }
        })
  const shown = all ? rows : rows.slice(0, SHOWN)
  if (!visitors && !cdn.functions.length) return null
  const points = rows.filter((r) => r.place && r.share > 0).map((r) => ({ key: r.key, name: r.name, share: r.share, ...r.place! }))
  const changeRegions = (
    <Link to="/projects/$project/settings" params={{ project }} search={{ section: 'functions' }} className={cn(sectionLink, 'inline-flex items-center gap-1 text-xs')}>
      Change regions <ArrowRight className="size-3" />
    </Link>
  )
  // The app's regions alone are a few at most: on one line above a map as wide as the panel.
  if (!visitors)
    return (
      <Panel className="min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b px-4 py-2">
          <h2 className="title">Where your app ran</h2>
          {rows.map((r) => (
            <span key={r.key} className="inline-flex items-center gap-1.5 text-sm">
              <span className="size-1.5 shrink-0 rounded-full" style={{ background: 'var(--series)' }} />
              <span className="text-foreground">{r.name}</span>
              {r.code && <span className="font-mono text-2xs text-subtle">{r.code}</span>}
              <span className="tnum text-muted-foreground">{pct1(r.share)}</span>
            </span>
          ))}
          {changeRegions}
        </div>
        <RegionMap points={points} kind="functions" wide />
      </Panel>
    )
  return (
    <Panel className="min-w-0 overflow-hidden">
      <div className="grid lg:grid-cols-[minmax(0,320px)_1fr]">
        <div className="min-w-0 border-b p-3 lg:border-r lg:border-b-0">
          {visitors ? (
            <Segmented
              className="h-8"
              label="Which regions"
              value={view}
              onChange={(v) => {
                setView(v)
                setAll(false)
              }}
              options={[
                { value: 'edges', label: 'Visitors' },
                { value: 'functions', label: 'Your app' },
              ]}
            />
          ) : (
            <h2 className="title flex h-8 items-center">Where your app ran</h2>
          )}
          {rows.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">{view === 'edges' ? 'No requests in this window.' : 'This project has no functions.'}</p>
          ) : (
            <ul className="mt-2 flex flex-col">
              <li className="flex h-5 items-center gap-2.5 text-xs text-muted-foreground">
                <span className="min-w-0 flex-1 pl-4">{view === 'edges' ? 'Location' : 'Region'}</span>
                <span className="w-12 shrink-0 text-right">{view === 'edges' ? 'Share' : 'Runs'}</span>
                {view === 'edges' && <span className="w-14 shrink-0 text-right">Cached</span>}
              </li>
              {shown.map((r) => (
                <li key={r.key} className="flex h-6 items-center gap-2.5 text-sm">
                  <span className="size-1.5 shrink-0 rounded-full" style={{ background: 'var(--series)', opacity: 0.35 + 0.65 * Math.min(1, r.share / 25) }} />
                  <span className="min-w-0 flex-1 truncate text-foreground">{r.name}</span>
                  {r.code && <span className="shrink-0 font-mono text-2xs text-subtle">{r.code}</span>}
                  <span className="tnum w-12 shrink-0 text-right text-foreground">{pct1(r.share)}</span>
                  {r.cached != null && <span className="tnum w-14 shrink-0 text-right text-muted-foreground">{pct1(r.cached)}</span>}
                </li>
              ))}
            </ul>
          )}
          {rows.length > SHOWN && (
            <button type="button" onClick={() => setAll((a) => !a)} className="mt-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
              {all ? 'Show fewer' : `Show all ${rows.length}`}
            </button>
          )}
          {view === 'functions' && <p className="mt-2 text-muted-foreground">{changeRegions}</p>}
        </div>
        <RegionMap points={points} kind={view} />
      </div>
    </Panel>
  )
}

function RegionMap({ points, kind, wide }: { points: { key: string; name: string; share: number; lat: number; lon: number }[]; kind: 'edges' | 'functions'; wide?: boolean }) {
  const land = useMemo(() => landPath(), [])
  const most = Math.max(1, ...points.map((p) => p.share))
  const placed = points.map((p) => {
    const [x, y] = toMap(p.lat, p.lon)
    return { ...p, x, y, r: (kind === 'functions' ? 8 : 3.5) + 13 * Math.sqrt(p.share / most) }
  })
  return (
    <div className={cn('flex min-w-0 items-center', wide ? 'px-4 py-1' : 'p-3')}>
      {/* As wide as the panel, the far north and south (past every region, above Stockholm and below Melbourne) are cut so it isn't taller than it needs. */}
      <svg viewBox={`0 0 ${MAP.width} ${MAP_HEIGHT}`} preserveAspectRatio={wide ? 'xMidYMid slice' : undefined} className={cn('w-full', wide && 'aspect-[7/2]')} role="img" aria-label={kind === 'edges' ? 'Where requests were answered' : 'Where the functions ran'}>
        <path d={land} stroke="color-mix(in oklch, var(--muted-foreground) 30%, transparent)" strokeWidth={2.5} strokeLinecap="round" fill="none" />
        {[...placed].sort((a, b) => b.r - a.r).map((p) => (
          <g key={p.key}>
            <title>{`${p.name}: ${pct1(p.share)}`}</title>
            <circle cx={p.x} cy={p.y} r={p.r} fill="color-mix(in oklch, var(--series) 26%, transparent)" stroke="var(--series)" strokeWidth={1.4} />
            <circle cx={p.x} cy={p.y} r={kind === 'functions' ? 2.6 : 1.6} fill="var(--series)" />
          </g>
        ))}
      </svg>
    </div>
  )
}

/* ── Cache ───────────────────────────────────────────────────── */

const EDGE_SERIES = [
  { key: 'hits', label: 'Hit', color: 'var(--series)' },
  { key: 'misses', label: 'Miss', color: 'var(--warning)' },
  { key: 'bypasses', label: 'Bypass', color: 'var(--baseline)' },
]
/** Where misses and bypasses aren't told apart. */
const EDGE_TWO = [
  { key: 'hits', label: 'Hit', color: 'var(--series)' },
  { key: 'rest', label: 'Not cached', color: 'var(--warning)' },
]
const SERVER_SERIES = [
  { key: 'hits', label: 'Served', color: 'var(--tint-teal)' },
  { key: 'revalidations', label: 'Revalidated', color: 'var(--series)' },
  { key: 'misses', label: 'Miss', color: 'var(--warning)' },
]

function ChartTile({ title, figure, sub, children, legend, className }: { title: string; figure?: ReactNode; sub?: ReactNode; children: ReactNode; legend?: ReactNode; className?: string }) {
  return (
    <Panel className={cn('min-w-0', className)}>
      <PanelHeader title={title} className="px-4 py-2" />
      <div className="px-4 pt-3">
        {figure && <div className="flex flex-wrap items-center gap-1.5">{figure}</div>}
        {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
      </div>
      <div className="px-2 pt-2 pb-2">{children}</div>
      {legend && <div className="px-4 pb-3">{legend}</div>}
    </Panel>
  )
}

export function CdnCachesView({ project, range }: { project: string; range: Range }) {
  const { data, isFetching, hydrated } = useCdn(project, range)
  const { data: proj } = useQuery(q.project(project))
  // From hydration on, like the figures (`useCdn`).
  const production = hydrated ? proj?.deployments.find((d) => d.current) : undefined
  const next = production?.framework === 'Next.js'
  const dataCache = useQuery({ ...q.cacheStore(project, production?.id ?? '', 'production'), enabled: next }).data?.store
  const c = data?.cdn
  const isr = c?.isr && c.isr.totals.hits + c.isr.totals.misses > 0 ? c.isr : null
  // Without an edge, a Next.js project's server cache is the pages one (ISR) beside its data cache;
  // another project's is the answers the routers kept.
  const edgeTile = !!c && (c.edge || !next)
  // A Next.js project's tiles share the row: the edge, the server cache, and the data cache where it's listed.
  const tiles = !c || !next ? 3 : 1 + (edgeTile ? 1 : 0) + (dataCache ? 1 : 0)
  // The latest purges sit beside the form once there are any; until then the form is alone.
  const purges = useQuery(q.cachePurges(project))
  const history = !hydrated || purges.isPending || (purges.data?.purges.length ?? 0) > 0
  return (
    <div className={cn('flex flex-col gap-3 transition-opacity', isFetching && 'opacity-80')}>
      <div className={cn('grid gap-3', tiles === 3 && 'lg:grid-cols-3', tiles === 2 && 'lg:grid-cols-2')}>
        {!data ? (
          <>
            <ChartSkeleton height={200} />
            <ChartSkeleton height={200} />
            <ChartSkeleton height={200} />
          </>
        ) : !c ? (
          <div className="lg:col-span-3">
            <NotRecorded />
          </div>
        ) : (
          <>
            {edgeTile && !c.edge && !c.series.some((p) => p.hits + p.bypasses > 0) ? (
              <div className="lg:col-span-3">
                <EmptyTile title="Server cache" text="Nothing reached the cache or your app in this window." />
              </div>
            ) : edgeTile && (
              <ChartTile
                className={next ? undefined : 'lg:col-span-3'}
                title={c.edge ? 'Edge cache' : 'Server cache'}
                figure={
                  <>
                    <span className="display text-xl leading-none">{pct1(hitRate(c.totals))}</span>
                    <Change now={hitRate(c.totals)} before={c.before ? hitRate(c.before) : null} good="up" points />
                  </>
                }
                sub={c.edge ? 'Hit rate near each visitor' : 'Answers the routers kept'}
                legend={<Legend series={c.split ? EDGE_SERIES : EDGE_TWO} />}
              >
                <StackedColumns
                  points={c.series.map((p) => ({ t: p.t, values: c.split ? [p.hits, p.misses, p.bypasses] : [p.hits, p.misses + p.bypasses] }))}
                  series={c.split ? EDGE_SERIES : EDGE_TWO}
                  bucketMs={c.bucketMs}
                  height={next ? 130 : 150}
                />
              </ChartTile>
            )}
            {/* The server cache and the data cache are Next.js's: another project shows the edge alone. */}
            {!next ? null : isr ? (
              <ChartTile
                title="Server cache"
                figure={
                  <>
                    <span className="display text-xl leading-none">{pct1(share(isr.totals.hits, isr.totals.hits + isr.totals.misses))}</span>
                    <Change now={share(isr.totals.hits, isr.totals.hits + isr.totals.misses)} before={isr.before ? share(isr.before.hits, isr.before.hits + isr.before.misses) : null} good="up" points />
                  </>
                }
                sub="Pages served from cache (ISR)"
                legend={<Legend series={SERVER_SERIES} />}
              >
                <StackedColumns points={isr.series.map((p) => ({ t: p.t, values: [p.hits, p.revalidations, p.misses] }))} series={SERVER_SERIES} bucketMs={isr.series.length > 1 ? isr.series[1].t - isr.series[0].t : c.bucketMs} height={130} />
              </ChartTile>
            ) : (
              <EmptyTile title="Server cache" text="No pages served from cache in this window." />
            )}
            {next && dataCache && <DataCache store={dataCache} />}
          </>
        )}
      </div>
      <div className={cn('grid items-start gap-3', history && 'lg:grid-cols-2')}>
        <PurgeCard project={project} pick={null} next={next} brief />
        {history && (hydrated ? <Purges project={project} brief /> : <ChartSkeleton height={120} />)}
      </div>
    </div>
  )
}

function EmptyTile({ title, text }: { title: string; text: string }) {
  return (
    <Panel className="min-w-0">
      <PanelHeader title={title} className="px-4 py-2" />
      <p className="px-4 py-4 text-sm text-muted-foreground">{text}</p>
    </Panel>
  )
}

/** Next.js's data cache for production: how full it is, and how many entries the servers keep. */
function DataCache({ store: s }: { store: CacheStore }) {
  return (
    <Panel className="flex min-w-0 flex-col">
      <PanelHeader title="Data cache" className="px-4 py-2" />
      <div className="flex flex-1 flex-col divide-y">
        <div className="flex flex-1 flex-col justify-center px-4 py-3">
          <p className="display text-xl leading-none">{bytes(s.totals.data.bytes)}</p>
          <p className="mt-1 text-xs text-muted-foreground">of {bytes(s.dataLimitBytes)} kept for fetch</p>
          <Meter value={s.totals.data.bytes} max={s.dataLimitBytes} className="mt-2" />
        </div>
        <div className="flex flex-1 flex-col justify-center px-4 py-3">
          <p className="text-xs text-muted-foreground">Data entries</p>
          <p className="display tnum mt-1 text-xl leading-none">{num(s.totals.data.entries)}</p>
        </div>
        <div className="flex flex-1 flex-col justify-center px-4 py-3">
          <p className="text-xs text-muted-foreground">'use cache' entries</p>
          <p className="display tnum mt-1 text-xl leading-none">{num(s.totals['use-cache'].entries)}</p>
        </div>
      </div>
    </Panel>
  )
}

