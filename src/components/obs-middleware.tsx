import { Info } from 'lucide-react'
import { useState } from 'react'
import { keepPreviousData, useQuery, useSuspenseQuery } from '@tanstack/react-query'

import { q } from '#/lib/api'
import type { Range } from '#/lib/data/types'
import { compact, ms, msFrom0, num, pct, rate } from '#/lib/format'
import { MW_RESULTS, MW_WORDS } from '#/lib/observability'
import { cn } from '#/lib/utils'
import { Legend, Lines, StackedColumns } from './charts'
import { Panel } from './common'
import { ChartCard, ObsEmpty, ObsSkeleton, ProjectCell, StatStrip, TD, TH, TR, TablePanel, shareOf, useFirstRows } from './observability-tabs'

const LATENCY_SERIES = [
  { key: 'p50', label: 'p50', color: 'var(--muted-foreground)', dashed: true },
  { key: 'p95', label: 'p95', color: 'var(--series)' },
]

/**
 * What a Next.js app's middleware did with the requests it matched, as the
 * routers ran it: let through, rewritten, redirected, answered itself or
 * failed, how long it took, and by path.
 */
export function MiddlewareTab({ project, range }: { project?: string; range: Range }) {
  // The first window's numbers come with the page (drawn on the server as they hydrate); a later window's load with the last ones shown.
  const [first] = useState(range)
  useSuspenseQuery(q.middlewareStats(project, first))
  const { data, isFetching } = useQuery({ ...q.middlewareStats(project, range), placeholderData: keepPreviousData })
  const table = useFirstRows(data?.stats.paths ?? [])
  if (!data) return <ObsSkeleton />
  const m = data.stats
  if (!m.recorded) {
    return (
      <Panel className="flex items-start gap-2.5 px-5 py-6 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" />
        This install's request log doesn't record what the middleware did yet. It does once its analytics store is updated.
      </Panel>
    )
  }
  const t = m.totals
  if (!t.requests) return <ObsEmpty>No middleware ran in this window. A Next.js app's middleware shows here once requests match it.</ObsEmpty>
  const shown = MW_RESULTS.filter((k) => t.results[k] > 0)
  const series = shown.map((k) => ({ key: k, label: MW_WORDS[k].label, color: MW_WORDS[k].color }))
  const share = (n: number) => pct(shareOf(n, t.requests), 1)
  return (
    <div className={cn('flex flex-col gap-4 transition-opacity', isFetching && 'opacity-80')}>
      <StatStrip
        items={[
          { label: 'Requests', value: compact(t.requests), sub: 'the middleware ran for' },
          { label: MW_WORDS.next.label, value: share(t.results.next), sub: MW_WORDS.next.about, color: MW_WORDS.next.color },
          { label: 'Rewrites', value: share(t.results.rewrite + t.results.external), sub: `${num(t.results.rewrite + t.results.external)} requests`, color: MW_WORDS.rewrite.color },
          { label: 'Redirects', value: share(t.results.redirect), sub: `${num(t.results.redirect)} requests`, color: MW_WORDS.redirect.color },
          { label: 'Failed', value: rate(shareOf(t.results.failed, t.requests)), sub: `${num(t.results.failed)} requests`, tone: shareOf(t.results.failed, t.requests) >= 1 ? 'error' : undefined },
          { label: 'Time in middleware', value: ms(t.p50Ms), sub: `p50 · p95 ${ms(t.p95Ms)}` },
        ]}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="What the middleware did" legend={<Legend series={series} />}>
          <StackedColumns points={m.series.map((p) => ({ t: p.t, values: shown.map((k) => p.results[k]) }))} series={series} bucketMs={m.bucketMs} height={200} />
        </ChartCard>
        <ChartCard title="Time in middleware" description="Before the page or route ran" legend={<Legend series={LATENCY_SERIES} />}>
          <Lines points={m.series.map((p) => ({ t: p.t, values: [p.p50, p.p95] }))} series={LATENCY_SERIES} bucketMs={m.bucketMs} format={msFrom0} label="Middleware time p50 and p95" height={200} />
        </ChartCard>
      </div>
      <TablePanel
        title={project ? 'Paths' : 'Projects'}
        description={project ? 'Busiest first, with what the middleware did with most of each' : 'Busiest first'}
        head={
          <>
            <th className={TH}>{project ? 'Path' : 'Project'}</th>
            <th className={TH}>Requests</th>
            <th className={TH}>Mostly</th>
            <th className={TH}>Failed</th>
            <th className={TH}>p95</th>
          </>
        }
        minWidth={560}
        footer={table.footer}
      >
        {table.shown.map((p) => (
          <tr key={p.path} className={TR}>
            <td className={cn(TD, 'max-w-[360px] truncate')} title={p.path}>
              {project ? <span className="font-mono text-xs">{p.path}</span> : <ProjectCell name={p.path} tab="middleware" />}
            </td>
            <td className={cn(TD, 'font-medium text-foreground')}>{num(p.requests)}</td>
            <td className={TD}>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-[2px]" style={{ background: MW_WORDS[p.result].color }} />
                {MW_WORDS[p.result].label}
              </span>
            </td>
            <td className={cn(TD, p.failed > 0 && 'font-medium text-error')}>{p.failed ? num(p.failed) : '—'}</td>
            <td className={TD}>{ms(p.p95Ms)}</td>
          </tr>
        ))}
      </TablePanel>
    </div>
  )
}
