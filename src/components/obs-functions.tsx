import { useState } from 'react'
import { keepPreviousData, useQuery, useSuspenseQuery } from '@tanstack/react-query'

import { q } from '#/lib/api'
import type { Range } from '#/lib/data/types'
import type { StartStats } from '#/lib/next'
import { compact, ms, msFrom0, num, pct, rate } from '#/lib/format'
import { cn } from '#/lib/utils'
import { Legend, Lines, StackedColumns } from './charts'
import { Panel, PanelHeader } from './common'
import { ChartSkeleton } from './skeletons'
import { ChartCard, ObsEmpty, ObsSkeleton, ProjectCell, StatStrip, TD, TH, TR, TablePanel, shareOf, useFirstRows } from './observability-tabs'

const STATUS_SERIES = [
  { key: 'ok', label: '2xx and 3xx', color: 'var(--series)' },
  { key: 'client', label: '4xx', color: 'var(--warning)' },
  { key: 'server', label: '5xx', color: 'var(--error)' },
]

const LATENCY_SERIES = [
  { key: 'p50', label: 'p50', color: 'var(--muted-foreground)', dashed: true },
  { key: 'p75', label: 'p75', color: 'var(--tint-teal)' },
  { key: 'p95', label: 'p95', color: 'var(--series)' },
]

const START_SERIES = [
  { key: 'warm', label: 'Warm', color: 'var(--baseline)' },
  { key: 'thaw', label: 'Quick start', color: 'var(--tint-teal)' },
  { key: 'cold', label: 'Cold start', color: 'var(--series)' },
]

const COLD_SERIES = [
  { key: 'p50', label: 'p50', color: 'var(--muted-foreground)', dashed: true },
  { key: 'p95', label: 'p95', color: 'var(--series)' },
]

/** Percent with two decimals when it is under 0.1 but not none. */
const small = (v: number) => pct(v, v && v < 0.1 ? 2 : 1)

/**
 * The requests a function answered: how many and how they ended, how long
 * they took, what they used, how they got their worker, and by route (a
 * project's) or by project.
 */
export function FunctionsTab({ project, range }: { project?: string; range: Range }) {
  // The first window's numbers come with the page (drawn on the server as they hydrate); a later window's load with the last ones shown.
  const [first] = useState(range)
  useSuspenseQuery(q.functionStats(project, first))
  useSuspenseQuery(q.starts(project, first))
  const { data, isFetching } = useQuery({ ...q.functionStats(project, range), placeholderData: keepPreviousData })
  const starts = useQuery({ ...q.starts(project, range), placeholderData: keepPreviousData })
  const table = useFirstRows(data?.stats.routes ?? [])
  if (!data) return <ObsSkeleton />
  const f = data.stats
  const t = f.totals
  const s = starts.data?.starts
  const ran = s ? s.totals.warm + s.totals.thaw + s.totals.cold : 0
  const errPct = shareOf(t.errors, t.requests)
  if (!t.requests) return <ObsEmpty>No function answered a request in this window.</ObsEmpty>
  return (
    <div className={cn('flex flex-col gap-4 transition-opacity', isFetching && 'opacity-80')}>
      <StatStrip
        items={[
          { label: 'Function requests', value: compact(t.requests), sub: `${rate(errPct)} answered 5xx`, tone: errPct >= 1 ? 'error' : undefined },
          { label: 'Duration, p75', value: ms(t.p75Ms), sub: `p95 ${ms(t.p95Ms)} · p50 ${ms(t.p50Ms)}` },
          { label: 'Time to first byte', value: t.ttfbP75Ms != null ? ms(t.ttfbP75Ms) : '—', sub: 'p75' },
          { label: 'CPU', value: t.cpuP75Ms != null ? `${t.cpuP75Ms} ms` : '—', sub: 'p75 a request', title: 'Measured on requests that had their worker to themselves' },
          { label: 'Memory', value: t.memoryMb != null ? `${num(t.memoryMb)} MB` : '—', sub: t.configuredMb ? `of ${num(t.configuredMb)} MB, on average` : 'on average, as each answered' },
          { label: 'Cold starts', value: s ? (ran ? small(shareOf(s.totals.cold, ran)) : '—') : '…', sub: s ? `${num(s.totals.cold)} requests` : ' ' },
        ]}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Function requests" description="By how they were answered" legend={<Legend series={STATUS_SERIES} />}>
          <StackedColumns points={f.series.map((p) => ({ t: p.t, values: [p.ok, p.client, p.server] }))} series={STATUS_SERIES} bucketMs={f.bucketMs} height={200} />
        </ChartCard>
        <ChartCard title="Duration" description="Router to response, function requests only" legend={<Legend series={LATENCY_SERIES} />}>
          <Lines points={f.series.map((p) => ({ t: p.t, values: [p.p50, p.p75, p.p95] }))} series={LATENCY_SERIES} bucketMs={f.bucketMs} format={msFrom0} label="Function duration p50, p75 and p95" height={200} />
        </ChartCard>
      </div>
      <WorkerStarts s={s} />
      <TablePanel
        title={project ? 'Routes' : 'Projects'}
        description={project ? "By the app's route template, busiest first" : 'Busiest first'}
        head={
          <>
            <th className={TH}>{project ? 'Route' : 'Project'}</th>
            <th className={TH}>Requests</th>
            <th className={TH}>5xx</th>
            <th className={TH}>p75</th>
            <th className={TH}>CPU p75</th>
            <th className={TH}>Memory</th>
            <th className={TH}>Cold starts</th>
          </>
        }
        minWidth={720}
        footer={table.footer}
      >
        {table.shown.map((r) => {
          const e = shareOf(r.errors, r.requests)
          return (
            <tr key={r.key} className={TR}>
              <td className={TD}>{project ? <span className="font-mono text-xs">{r.key}</span> : <ProjectCell name={r.key} tab="functions" />}</td>
              <td className={cn(TD, 'font-medium text-foreground')}>{num(r.requests)}</td>
              <td className={cn(TD, e >= 1 && 'font-medium text-error')}>{rate(e)}</td>
              <td className={TD}>{ms(r.p75Ms)}</td>
              <td className={TD}>{r.cpuP75Ms != null ? `${r.cpuP75Ms} ms` : '—'}</td>
              <td className={TD}>{r.memoryMb != null ? `${num(r.memoryMb)} MB` : '—'}</td>
              <td className={TD}>{r.cold ? num(r.cold) : '—'}</td>
            </tr>
          )
        })}
      </TablePanel>
    </div>
  )
}

/**
 * How the requests a function answered got their worker (`requests.start`):
 * one already running (warm), a ready environment woken for it (a quick
 * start), or a new environment started while it waited (a cold start), with
 * how long the cold ones waited, and the environments started in the window.
 */
function WorkerStarts({ s }: { s: StartStats | undefined }) {
  if (!s) {
    return (
      <Panel className="p-5">
        <ChartSkeleton height={180} />
      </Panel>
    )
  }
  const all = s.totals.warm + s.totals.thaw + s.totals.cold
  const share = (n: number) => (all ? small(shareOf(n, all)) : '—')
  const cold = s.series.some((p) => p.cold > 0)
  const env = s.environments
  return (
    <Panel className="min-w-0 overflow-hidden">
      <PanelHeader
        title="How requests got their worker"
        description="Warm: a worker already running took it. Quick start: a ready environment was woken for it, in about 20 ms. Cold start: a new environment was started while it waited."
      />
      <div className="grid grid-cols-2 gap-x-6 gap-y-4 border-b px-5 py-4 sm:grid-cols-3 md:grid-cols-5">
        <Tile label="Warm" value={share(s.totals.warm)} sub={`${compact(s.totals.warm)} requests`} color="var(--baseline)" />
        <Tile label="Quick start" value={share(s.totals.thaw)} sub={`${compact(s.totals.thaw)} requests`} color="var(--tint-teal)" />
        <Tile label="Cold start" value={share(s.totals.cold)} sub={`${compact(s.totals.cold)} requests`} color="var(--series)" />
        <Tile label="Cold start wait" value={s.totals.cold ? ms(s.totals.coldP50Ms) : '—'} sub={s.totals.cold ? `p50 · p95 ${ms(s.totals.coldP95Ms)}` : 'None in this window'} />
        <Tile
          label="New environments"
          value={env ? compact(env.started) : '—'}
          sub={env ? (env.started ? `ready in ${ms(env.readyP50Ms)}, the app's own start ${ms(env.appStartMs)}` : 'None started') : 'Not read'}
          title="Environments started in the window. Some start before any request waits for them (the warm-up before a deployment goes live, a worker replaced after 13 minutes), so there can be more than cold starts, and a request that came while one was starting waited only for the rest of it."
        />
      </div>
      <div className="grid lg:grid-cols-2">
        <div className="min-w-0 px-4 pt-4 pb-3 lg:border-r">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="text-xs font-medium text-muted-foreground">Requests by how they got their worker</p>
            <Legend series={START_SERIES} />
          </div>
          <StackedColumns points={s.series.map((p) => ({ t: p.t, values: [p.warm, p.thaw, p.cold] }))} series={START_SERIES} bucketMs={s.bucketMs} height={180} />
        </div>
        <div className="min-w-0 border-t px-4 pt-4 pb-3 lg:border-t-0">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="text-xs font-medium text-muted-foreground">How long a cold start waited</p>
            <Legend series={COLD_SERIES} />
          </div>
          {cold ? (
            <Lines points={s.series.map((p) => ({ t: p.t, values: [p.coldP50Ms, p.coldP95Ms] }))} series={COLD_SERIES} bucketMs={s.bucketMs} format={msFrom0} label="Cold start wait p50 and p95" height={180} />
          ) : (
            <p className="flex h-[180px] items-center justify-center text-sm text-muted-foreground">No cold start in this window</p>
          )}
        </div>
      </div>
    </Panel>
  )
}

function Tile({ label, value, sub, color, title }: { label: string; value: string; sub: string; color?: string; title?: string }) {
  return (
    <div className="min-w-0" title={title}>
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {color && <span className="size-2 rounded-[2px]" style={{ background: color }} />}
        {label}
      </p>
      <p className="display mt-1.5 text-2xl leading-none">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{sub}</p>
    </div>
  )
}
