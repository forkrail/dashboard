import type { ReactNode } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { Activity, Gauge, LayoutGrid } from 'lucide-react'

import { Lines } from '#/components/charts'
import { Meter, Page, PageHeader, Panel, PanelHeader } from '#/components/common'
import { CapacityTab } from '#/components/infra-capacity'
import { TrafficTab } from '#/components/infra-traffic'
import { Dot } from '#/components/status'
import { Badge } from '#/components/ui/badge'
import { q } from '#/lib/api'
import type { Infrastructure, Router } from '#/lib/data/types'
import { day, duration, num, useNow } from '#/lib/format'
import { cn } from '#/lib/utils'
import { ChartPanelSkeleton, PageSkeleton, PanelSkeleton, StatsSkeleton } from '#/components/skeletons'

/** The page's tabs: the parts and their state, requests as they happen, and room to grow. */
const TABS = [
  { value: 'overview', label: 'Overview', icon: LayoutGrid },
  { value: 'traffic', label: 'Live traffic', icon: Activity },
  { value: 'capacity', label: 'Capacity & upgrades', icon: Gauge },
] as const
type Tab = (typeof TABS)[number]['value']
type Search = { tab?: Exclude<Tab, 'overview'> }

const DESCRIPTION = "For whoever runs this forkrail: the routers, accelerator, functions and analytics box behind every project. Users never see this page."

export const Route = createFileRoute('/_app/infrastructure')({
  validateSearch: (search: Record<string, unknown>): Search => (search.tab === 'traffic' || search.tab === 'capacity' ? { tab: search.tab } : {}),
  loaderDeps: ({ search }) => ({ tab: search.tab }),
  loader: ({ context, deps }) => {
    void context.queryClient.prefetchQuery(q.infrastructure())
    if (deps.tab === 'traffic') void context.queryClient.prefetchQuery(q.traffic())
  },
  pendingComponent: InfrastructurePending,
  head: () => ({ meta: [{ title: 'Infrastructure – forkrail' }] }),
  component: InfrastructurePage,
})

function InfrastructurePage() {
  const { data } = useSuspenseQuery(q.infrastructure())
  const search = Route.useSearch()
  const tab: Tab = search.tab ?? 'overview'
  return (
    <Page>
      <PageHeader title="Infrastructure" description={DESCRIPTION} />
      <nav aria-label="Infrastructure" className="scroll-thin -mx-1 mb-6 flex gap-1 overflow-x-auto border-b px-1">
        {TABS.map((t) => (
          <Link
            key={t.value}
            to="/infrastructure"
            search={{ tab: t.value === 'overview' ? undefined : t.value }}
            replace
            className={cn(
              'relative -mb-px inline-flex h-10 shrink-0 items-center gap-2 rounded-t-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground [&_svg]:size-4',
              'after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-signal after:opacity-0 after:transition-opacity',
              tab === t.value && 'text-foreground after:opacity-100',
            )}
          >
            <t.icon />
            {t.label}
            {t.value === 'traffic' && <span className="dot dot-pulse size-1.5 text-success" aria-hidden />}
          </Link>
        ))}
      </nav>
      {tab === 'overview' && <OverviewTab infra={data.infra} serverNow={data.now} />}
      {tab === 'traffic' && <LiveTraffic infra={data.infra} />}
      {tab === 'capacity' && <CapacityTab infra={data.infra} />}
    </Page>
  )
}

function LiveTraffic({ infra }: { infra: Infrastructure }) {
  const { data } = useQuery(q.traffic())
  const now = useNow(data?.now ?? Date.now(), 1_000)
  return <TrafficTab infra={infra} traffic={data?.traffic} now={now} />
}

function OverviewTab({ infra, serverNow }: { infra: Infrastructure; serverNow: number }) {
  const now = useNow(serverNow, 30_000)
  return (
      <div className="flex flex-col gap-6">
      <Panel>
        <PanelHeader title="Front door" description="Global Accelerator sends each client to the nearest healthy router" actions={<Badge variant="secondary" className="bg-success-soft text-success">Deployed</Badge>} />
        <div className="grid gap-5 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <KV k="Anycast IPs" v={infra.accelerator.ips.map((ip) => <span key={ip} className="block font-mono text-sm">{ip}</span>)} />
          <KV k="Listeners" v={infra.accelerator.ports} />
          <KV k="Health check" v={infra.accelerator.healthCheck} />
          <KV
            k="Traffic dials"
            v={infra.routers.map((r) => (
              <span key={r.region} className="flex items-center justify-between gap-3">
                <span className="font-mono text-xs">{r.region}</span>
                <span className="tnum">{r.dial}%</span>
              </span>
            ))}
          />
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        {infra.routers.map((r) => (
          <RouterPlate key={r.region} r={r} />
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel>
          <PanelHeader title="Functions" description="How many can run at the same moment, by region" />
          <div className="flex flex-col divide-y divide-border/60">
            {infra.lambda.map((l) => (
              <div key={l.region} className="flex flex-col gap-3.5 p-5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-mono text-sm text-foreground">{l.region}</span>
                  <span className="text-xs text-muted-foreground">
                    {num(l.functions)} {l.functions === 1 ? 'function' : 'functions'} deployed
                  </span>
                </div>
                <div>
                  <div className="mb-1.5 flex items-baseline justify-between text-sm">
                    <span className="text-muted-foreground">Running now</span>
                    <span className="tnum text-foreground">
                      {num(l.concurrencyNow)} of {num(l.limit)}
                    </span>
                  </div>
                  <Meter value={l.concurrencyNow} max={l.limit} />
                </div>
                <div>
                  <div className="mb-1.5 flex items-baseline justify-between text-sm">
                    <span className="text-muted-foreground">Most at once, last 24 hours</span>
                    <span className="tnum text-foreground">
                      {num(l.concurrencyPeak24h)} of {num(l.limit)}
                    </span>
                  </div>
                  <Meter value={l.concurrencyPeak24h} max={l.limit} tone={l.concurrencyPeak24h > l.limit * 0.7 ? 'warning' : 'chart'} />
                </div>
              </div>
            ))}
            {infra.lambda.length === 0 && <p className="p-5 text-sm text-muted-foreground">The account's function limits couldn't be read.</p>}
            <p className="px-5 py-3.5 text-xs leading-relaxed text-muted-foreground">
              Each region has its own limit on functions running at once. It doesn't limit how many are deployed, and it's shared with anything else the account runs in that region.
            </p>
          </div>
        </Panel>
        <Panel>
          <PanelHeader
            title="Analytics"
            description="Logs and metrics"
            actions={
              !infra.analytics.ok ? (
                <Badge variant="secondary" className="bg-error-soft text-error">No answer</Badge>
              ) : infra.analytics.lagS != null && infra.analytics.lagS > 60 ? (
                <Badge variant="secondary" className="bg-warning-soft text-warning">Behind</Badge>
              ) : (
                <Badge variant="secondary" className="bg-success-soft text-success">Healthy</Badge>
              )
            }
          />
          {infra.analytics.ok ? (
            <div className="flex flex-col gap-4 p-5">
              <div className="grid grid-cols-2 gap-4">
                <KV k="Database" v={infra.analytics.version} />
                <KV k="Total rows" v={num(infra.analytics.totalRows)} />
                <KV k="Behind by" v={infra.analytics.lagS == null ? 'No requests this hour' : `${infra.analytics.lagS.toFixed(1)} s`} />
                <KV k="Stored" v={`${infra.analytics.storedGb.toFixed(2)} GB`} />
              </div>
              <div>
                <div className="mb-1.5 flex items-baseline justify-between text-sm">
                  <span className="text-muted-foreground">Disk</span>
                  <span className="tnum text-foreground">
                    {infra.analytics.diskUsedGb.toFixed(1)} of {infra.analytics.diskGb.toFixed(0)} GB
                  </span>
                </div>
                <Meter value={infra.analytics.diskUsedGb} max={infra.analytics.diskGb} tone={infra.analytics.diskUsedGb > infra.analytics.diskGb * 0.8 ? 'warning' : 'chart'} />
              </div>
            </div>
          ) : (
            <p className="p-5 text-sm leading-relaxed text-muted-foreground">The store didn't answer, so there's nothing to show here. Logs and observability pages will be empty until it does.</p>
          )}
        </Panel>
        <Panel>
          <PanelHeader title="Certificates" description={`${infra.certificates.length} in S3, soonest to expire first; renewed by the us-east-1 router`} />
          <ul className="scroll-thin flex max-h-72 flex-col gap-3 overflow-y-auto p-5">
            {infra.certificates.map((c) => {
              const days = Math.round((c.expiresAt - now) / 86_400_000)
              return (
                <li key={c.name} className="flex items-start gap-3">
                  <Dot className={days < 14 ? 'mt-1.5 text-warning' : 'mt-1.5 text-success'} />
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-sm text-foreground">{c.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {c.issuer}, expires {day(c.expiresAt)} ({days} days)
                    </p>
                  </div>
                </li>
              )
            })}
          </ul>
        </Panel>
      </div>
      </div>
  )
}

function RouterPlate({ r }: { r: Router }) {
  return (
    <Panel>
      <PanelHeader
        title={
          <span className="flex items-center gap-2.5">
            <Dot className={r.healthy ? 'text-success' : 'text-error'} />
            Router <span className="font-mono text-sm">{r.region}</span>
          </span>
        }
        description={[r.instance, r.type, r.ip, r.uptimeS ? `up ${duration(Math.round(r.uptimeS))}` : ''].filter(Boolean).join(', ')}
        actions={<Badge variant="outline" className="font-normal">{r.color === 'blue' ? 'Blue' : 'Green'} live</Badge>}
      />
      <div className="grid grid-cols-2 gap-5 px-5 pt-4 sm:grid-cols-4">
        <KV k="Requests" v={`${r.rps.toFixed(2)}/s`} />
        <KV k="CPU" v={`${r.cpuPct.toFixed(1)}%`} />
        <KV k="Memory" v={`${r.memPct.toFixed(0)}%`} />
        <KV k="Load" v={r.load.map((x) => x.toFixed(2)).join('  ')} />
        <KV k="TCP connections" v={num(r.tunnels)} />
        <KV k="Disk" v={r.diskPct != null ? `${r.diskPct.toFixed(0)}% used` : '—'} />
        <KV k="Network" v={r.netInMbps != null ? `${r.netInMbps.toFixed(2)} in · ${(r.netOutMbps ?? 0).toFixed(2)} out Mbps` : '—'} />
        <KV k="Traffic dial" v={`${r.dial}%`} />
      </div>
      <div className="px-4 pt-4">
        <p className="px-1 pb-1 text-xs text-muted-foreground">CPU, last hour</p>
        <Lines
          points={r.series.map((s) => ({ t: s.t, values: [s.cpu] }))}
          series={[{ key: 'cpu', label: 'CPU', color: 'var(--series)' }]}
          bucketMs={60_000}
          format={(v) => `${Math.round(v)}%`}
          height={150}
          label="Router CPU over the last hour"
        />
      </div>
      <div className="border-t border-border/60 px-5 py-3">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th className="py-1 text-left font-medium">Service</th>
              <th className="py-1 text-right font-medium">CPU</th>
              <th className="py-1 text-right font-medium">Memory</th>
            </tr>
          </thead>
          <tbody>
            {r.services.map((s) => (
              <tr key={s.name}>
                <td className="py-1 font-mono text-xs text-foreground">{s.name}</td>
                <td className="tnum py-1 text-right text-foreground/80">{s.cpuPct.toFixed(1)}%</td>
                <td className="tnum py-1 text-right text-foreground/80">{Math.round(s.memMb)} MB</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

function KV({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-xs text-muted-foreground">{k}</p>
      <div className="text-sm text-foreground">{v}</div>
    </div>
  )
}

function InfrastructurePending() {
  return (
    <PageSkeleton title="Infrastructure" description={DESCRIPTION}>
      <div className="flex flex-col gap-6">
        <div className="rounded-2xl bg-card shadow-card p-5">
          <StatsSkeleton />
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <ChartPanelSkeleton height={160} />
          <ChartPanelSkeleton height={160} />
        </div>
        <PanelSkeleton rows={4} header />
      </div>
    </PageSkeleton>
  )
}
