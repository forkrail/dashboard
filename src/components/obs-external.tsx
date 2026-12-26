import { useState } from 'react'
import { keepPreviousData, useQuery, useSuspenseQuery } from '@tanstack/react-query'

import { q } from '#/lib/api'
import type { Range } from '#/lib/data/types'
import { bytes, compact, ms, msFrom0, num, rate } from '#/lib/format'
import { cn } from '#/lib/utils'
import { Legend, Lines, StackedColumns } from './charts'
import { ChartCard, ObsEmpty, ObsSkeleton, StatStrip, TD, TH, TR, TablePanel, shareOf, useFirstRows } from './observability-tabs'

const CALL_SERIES = [
  { key: 'ok', label: 'Answered', color: 'var(--series)' },
  { key: 'failed', label: 'Failed', color: 'var(--error)' },
]

const LATENCY_SERIES = [
  { key: 'p50', label: 'p50', color: 'var(--muted-foreground)', dashed: true },
  { key: 'p95', label: 'p95', color: 'var(--series)' },
]

/**
 * The calls the apps made to other services, as the runtime reported them:
 * how many and how many failed (no answer, or a 4xx or 5xx), how long they
 * took, by host and by path.
 */
export function ExternalTab({ project, range }: { project?: string; range: Range }) {
  // The first window's numbers come with the page (drawn on the server as they hydrate); a later window's load with the last ones shown.
  const [first] = useState(range)
  useSuspenseQuery(q.externalStats(project, first))
  const { data, isFetching } = useQuery({ ...q.externalStats(project, range), placeholderData: keepPreviousData })
  const table = useFirstRows(data?.stats.paths ?? [])
  if (!data) return <ObsSkeleton />
  const x = data.stats
  const t = x.totals
  if (!t.calls) return <ObsEmpty>{project ? 'This project' : 'No project'} made no outgoing call in this window.</ObsEmpty>
  const failPct = shareOf(t.failed, t.calls)
  const slowest = x.hosts.filter((h) => h.calls >= t.calls / 100).sort((a, b) => b.p95Ms - a.p95Ms)[0]
  return (
    <div className={cn('flex flex-col gap-4 transition-opacity', isFetching && 'opacity-80')}>
      <StatStrip
        items={[
          { label: 'Calls', value: compact(t.calls), sub: `to ${num(x.hosts.length)}${x.hosts.length === 25 ? '+' : ''} hosts` },
          { label: 'Failed', value: rate(failPct), sub: `${num(t.failed)} calls`, tone: failPct >= 5 ? 'error' : undefined, title: 'No answer, a 4xx or a 5xx' },
          { label: 'Duration', value: ms(t.p50Ms), sub: `p50 · p95 ${ms(t.p95Ms)}` },
          { label: 'Slowest host', value: <span className="block truncate text-base">{slowest?.host ?? '—'}</span>, sub: slowest ? `p95 ${ms(slowest.p95Ms)}` : undefined, title: 'Of the hosts with at least 1% of the calls' },
          { label: 'Data received', value: bytes(t.bytes), sub: 'answer bodies' },
          { label: 'Busiest host', value: <span className="block truncate text-base">{x.hosts[0]?.host ?? '—'}</span>, sub: x.hosts[0] ? `${compact(x.hosts[0].calls)} calls` : undefined },
        ]}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Calls" description="Answered, and failed" legend={<Legend series={CALL_SERIES} />}>
          <StackedColumns points={x.series.map((p) => ({ t: p.t, values: [p.ok, p.failed] }))} series={CALL_SERIES} bucketMs={x.bucketMs} height={200} />
        </ChartCard>
        <ChartCard title="Duration" description="To the end of the answer" legend={<Legend series={LATENCY_SERIES} />}>
          <Lines points={x.series.map((p) => ({ t: p.t, values: [p.p50, p.p95] }))} series={LATENCY_SERIES} bucketMs={x.bucketMs} format={msFrom0} label="Call duration p50 and p95" height={200} />
        </ChartCard>
      </div>
      <TablePanel
        title="Hosts"
        description="Busiest first"
        head={
          <>
            <th className={TH}>Host</th>
            <th className={TH}>Calls</th>
            <th className={TH}>Failed</th>
            <th className={TH}>p50</th>
            <th className={TH}>p95</th>
            <th className={TH}>Received</th>
          </>
        }
      >
        {x.hosts.map((h) => {
          const f = shareOf(h.failed, h.calls)
          return (
            <tr key={h.host} className={TR}>
              <td className={TD}>
                <span className="font-mono text-xs">{h.host}</span>
              </td>
              <td className={cn(TD, 'font-medium text-foreground')}>{num(h.calls)}</td>
              <td className={cn(TD, f >= 5 && 'font-medium text-error')}>{rate(f)}</td>
              <td className={TD}>{ms(h.p50Ms)}</td>
              <td className={TD}>{ms(h.p95Ms)}</td>
              <td className={TD}>{bytes(h.bytes)}</td>
            </tr>
          )
        })}
      </TablePanel>
      <TablePanel
        title="Busiest paths"
        description="Of every host, without their queries"
        footer={table.footer}
        head={
          <>
            <th className={TH}>Call</th>
            <th className={TH}>Calls</th>
            <th className={TH}>Failed</th>
            <th className={TH}>p50</th>
            <th className={TH}>p95</th>
          </>
        }
      >
        {table.shown.map((p) => {
          const f = shareOf(p.failed, p.calls)
          return (
            <tr key={`${p.host}${p.path}`} className={TR}>
              <td className={cn(TD, 'max-w-[420px] truncate')} title={`${p.host}${p.path}`}>
                <span className="font-mono text-xs">
                  <span className="text-muted-foreground">{p.host}</span>
                  {p.path}
                </span>
              </td>
              <td className={cn(TD, 'font-medium text-foreground')}>{num(p.calls)}</td>
              <td className={cn(TD, f >= 5 && 'font-medium text-error')}>{rate(f)}</td>
              <td className={TD}>{ms(p.p50Ms)}</td>
              <td className={TD}>{ms(p.p95Ms)}</td>
            </tr>
          )
        })}
      </TablePanel>
    </div>
  )
}
