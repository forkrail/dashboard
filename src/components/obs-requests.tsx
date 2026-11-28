import { useState } from 'react'
import { keepPreviousData, useQuery, useSuspenseQuery } from '@tanstack/react-query'

import { q } from '#/lib/api'
import type { Range } from '#/lib/data/types'
import { bytes, compact, num, pct, rate } from '#/lib/format'
import { SERVED, SERVED_WORDS } from '#/lib/observability'
import { cn } from '#/lib/utils'
import { BarList, Legend, Lines, StackedColumns } from './charts'
import { Panel, PanelHeader } from './common'
import { ChartCard, ObsEmpty, ObsSkeleton, StatStrip, TD, TH, TR, TablePanel, shareOf, useFirstRows } from './observability-tabs'

const TRANSFER = [
  { key: 'out', label: 'Sent', color: 'var(--series)' },
  { key: 'in', label: 'Received', color: 'var(--tint-teal)' },
]

/**
 * Every public request: what answered it (a function, the cache, the
 * deployment's files, a redirect, the firewall...), the data each way, the
 * busiest paths (a project's) and the hosts they came to.
 */
export function RequestsTab({ project, range }: { project?: string; range: Range }) {
  // The first window's numbers come with the page (drawn on the server as they hydrate); a later window's load with the last ones shown.
  const [first] = useState(range)
  useSuspenseQuery(q.requestStats(project, first))
  const { data, isFetching } = useQuery({ ...q.requestStats(project, range), placeholderData: keepPreviousData })
  const table = useFirstRows(data?.stats.paths ?? [])
  if (!data) return <ObsSkeleton />
  const r = data.stats
  const t = r.totals
  if (!t.requests) return <ObsEmpty>No request reached {project ? 'this project' : 'any project'} in this window.</ObsEmpty>
  const shown = SERVED.filter((k) => t.served[k] > 0)
  const series = shown.map((k) => ({ key: k, label: SERVED_WORDS[k].label, color: SERVED_WORDS[k].color }))
  const perSecond = t.requests / ((r.series.length * r.bucketMs) / 1000)
  const without = t.requests - t.served.function
  return (
    <div className={cn('flex flex-col gap-4 transition-opacity', isFetching && 'opacity-80')}>
      <StatStrip
        items={[
          { label: 'Requests', value: compact(t.requests), sub: `${perSecond.toFixed(2)} per second` },
          { label: 'No function run', value: pct(shareOf(without, t.requests), 1), sub: 'files, cache, redirects and the rest', title: 'Answered by the routers themselves' },
          { label: 'Data sent', value: bytes(t.bytesOut), sub: 'response bodies' },
          { label: 'Data received', value: bytes(t.bytesIn), sub: 'request bodies' },
          { label: 'Not found', value: rate(shareOf(t.served.not_found, t.requests)), sub: `${num(t.served.not_found)} requests`, color: SERVED_WORDS.not_found.color },
          { label: 'Firewall', value: num(t.served.firewall), sub: 'denied, challenged or limited', color: SERVED_WORDS.firewall.color },
        ]}
      />
      <ChartCard title="What answered" description="Each request, by what answered it" legend={<Legend series={series} />}>
        <StackedColumns points={r.series.map((p) => ({ t: p.t, values: shown.map((k) => p.served[k]) }))} series={series} bucketMs={r.bucketMs} height={220} />
      </ChartCard>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Data transfer" description="Bodies the routers sent and received" legend={<Legend series={TRANSFER} />}>
          <Lines points={r.series.map((p) => ({ t: p.t, values: [p.bytesOut, p.bytesIn] }))} series={TRANSFER} format={bytes} bucketMs={r.bucketMs} label="Data sent and received" height={330} />
        </ChartCard>
        <Panel>
          <PanelHeader title="By what answered" description="Over the window" />
          <div className="p-2">
            <BarList
              items={shown
                .map((k) => ({ key: k, label: SERVED_WORDS[k].label, value: t.served[k], extra: pct(shareOf(t.served[k], t.requests), 1), title: SERVED_WORDS[k].about }))
                .sort((a, b) => b.value - a.value)}
            />
          </div>
        </Panel>
      </div>
      <div className={cn('grid items-start gap-4', project && 'xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]')}>
        {project && (
          <TablePanel
            title="Busiest paths"
            description="With what answered most of each"
            head={
              <>
                <th className={TH}>Path</th>
                <th className={TH}>Requests</th>
                <th className={TH}>Answered by</th>
                <th className={TH}>5xx</th>
                <th className={TH}>Sent</th>
              </>
            }
            minWidth={600}
            footer={table.footer}
          >
            {table.shown.map((p) => (
              <tr key={p.path} className={TR}>
                <td className={cn(TD, 'max-w-[320px] truncate')} title={p.path}>
                  <span className="font-mono text-xs">{p.path}</span>
                </td>
                <td className={cn(TD, 'font-medium text-foreground')}>{num(p.requests)}</td>
                <td className={TD}>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-[2px]" style={{ background: SERVED_WORDS[p.served].color }} />
                    {SERVED_WORDS[p.served].label}
                  </span>
                </td>
                <td className={cn(TD, shareOf(p.errors, p.requests) >= 1 && 'font-medium text-error')}>{rate(shareOf(p.errors, p.requests))}</td>
                <td className={TD}>{bytes(p.bytesOut)}</td>
              </tr>
            ))}
          </TablePanel>
        )}
        <Panel>
          <PanelHeader title="Domains" description="The hosts requests came to" />
          <div className="p-2">
            <BarList items={r.hosts.map((h) => ({ key: h.host, label: <span className="font-mono text-xs">{h.host}</span>, value: h.requests, extra: bytes(h.bytesOut) }))} />
          </div>
        </Panel>
      </div>
    </div>
  )
}
