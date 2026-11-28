/*
 * The Firewall section's Overview, to be read at a glance. First the path
 * every request takes, left to right: DDoS protection, attack mode, IP
 * blocks, custom rules, then the deployment, each with its state and what it
 * stopped over the window. Then the window's requests by outcome (each
 * outcome's total above the chart, clicked to hide or show it), what needs
 * attention, the rules that matched most, the addresses blocked most, and the
 * latest requests blocked. Counts come from the access log
 * (server/firewall.ts), names from the configuration.
 */

import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { ArrowRight, Ban, BellOff, ChevronDown, ChevronRight, CircleDot, ListChecks, Radar, ShieldAlert, ShieldCheck, ShieldOff, Siren, SquareFunction, Zap, type LucideIcon } from 'lucide-react'

import { q } from '#/lib/api'
import { ACTION_META, type FwOverview, type FwRange, FW_RANGES, STOPPED, TRAFFIC_ACTIONS, type TrafficAction, noCounts, ruleLabel, untilSeconds } from '#/lib/firewall'
import { ago, clock, compact, dateTime, day, hourMin, num, until } from '#/lib/format'
import { cn } from '#/lib/utils'
import { StackedColumns } from './charts'
import { Panel, sectionLink } from './common'
import { TopRows, TopRowsSkeleton } from './firewall-rows'
import { AttackModeDialog, Lamp, RangePicker, Unavailable, changeText, pendingText, useAttackMode } from './firewall-section'
import { Bone, ChartSkeleton } from './skeletons'

export function FirewallOverview({ project, range }: { project: string; range: FwRange }) {
  const navigate = useNavigate()
  const overview = useQuery(q.firewallOverview(project, range))
  const setRange = (r: FwRange) => void navigate({ to: '/projects/$project/firewall', params: { project }, search: { range: r } })
  const [attackDialog, setAttackDialog] = useState(false)
  const openAttackMode = () => setAttackDialog(true)

  return (
    <>
      <RequestPath project={project} range={range} data={overview.data} picker={<RangePicker value={range} onChange={setRange} />} onAttackMode={openAttackMode} />

      <OutcomeChart data={overview.data} error={overview.isError ? overview.error : null} className="mt-6" />

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Alerts project={project} range={range} onAttackMode={openAttackMode} />
        <TopRules project={project} range={range} />
        <BlockedAddresses project={project} range={range} />
      </div>

      <LatestBlocked project={project} range={range} className="mt-6" />

      {attackDialog && <AttackModeDialog project={project} onClose={() => setAttackDialog(false)} />}
    </>
  )
}

/* ── the path a request takes ────────────────────────────────── */

const TONE = {
  success: { soft: 'bg-success-soft text-success', text: 'text-success' },
  warning: { soft: 'bg-warning-soft text-warning', text: 'text-warning' },
  plain: { soft: 'bg-muted text-muted-foreground', text: 'text-muted-foreground' },
} as const

type Stage = { key: string; icon: LucideIcon; name: string; state: string; tone: keyof typeof TONE; figure: number | null; did: string; lamp: TrafficAction | null; to?: 'ddos' | 'settings'; onClick?: () => void; title?: string }

/** A share as a percentage, never rounded up to 100 or down to 0. */
function share(n: number, total: number) {
  const p = (n / total) * 100
  if (n === total) return '100%'
  if (n === 0) return '0%'
  return p >= 99 ? `${Math.min(99.9, Math.floor(p * 10) / 10)}%` : p < 1 ? `${Math.max(0.1, Math.round(p * 10) / 10)}%` : `${Math.round(p)}%`
}

const sumOf = (c: Record<TrafficAction, number>) => Object.values(c).reduce((a, n) => a + n, 0)

/** Whether the firewall is working, in a line, and every check a request passes, each with what it stopped. */
function RequestPath({ project, range, data, picker, onAttackMode }: { project: string; range: FwRange; data?: FwOverview; picker: ReactNode; onAttackMode: () => void }) {
  const view = useQuery(q.firewall(project))
  const attack = useAttackMode(project)
  const shield = useQuery(q.firewallShield(range))
  const config = view.data?.config
  const pending = view.data?.pending ?? []
  const pausedUntil = untilSeconds(attack.data?.paused_until)
  const paused = !!attack.data?.paused && (!pausedUntil || pausedUntil > attack.now)
  const left = attack.end ? until(attack.end, attack.now).replace(/^in /, '') : ''

  // What each check did, from the rules that matched: attack mode, an IP block, or a rule.
  const ipIds = new Set(config?.ips.map((x) => x.id))
  const by = { attack: noCounts(), ip: noCounts(), rules: noCounts() }
  for (const r of data?.rules ?? []) {
    const slot = r.rule === 'attack_mode' ? by.attack : ipIds.has(r.rule) ? by.ip : by.rules
    slot[r.action] += r.requests
  }
  const total = data ? sumOf(data.totals) : 0
  const stopped = data ? STOPPED.reduce((a, x) => a + data.totals[x], 0) : 0
  const reached = data ? data.totals.allowed + data.totals.log + data.totals.bypass : null
  const loudest = (c: Record<TrafficAction, number>): TrafficAction | null => {
    const [a, n] = (Object.entries(c) as [TrafficAction, number][]).sort((x, y) => y[1] - x[1])[0]
    return n > 0 ? a : null
  }
  const active = config?.rules.filter((r) => r.active).length ?? 0

  const head: { icon: LucideIcon; tone: keyof typeof TONE; title: string } = attack.on
    ? { icon: ShieldAlert, tone: 'warning', title: `Attack mode, ${left} left` }
    : paused
      ? { icon: ShieldOff, tone: 'warning', title: 'DDoS protection paused' }
      : config && !config.firewallEnabled
        ? { icon: ShieldOff, tone: 'warning', title: 'Custom rules are off' }
        : { icon: ShieldCheck, tone: 'success', title: 'Protected' }

  const stages: Stage[] = [
    {
      key: 'ddos',
      icon: Radar,
      name: 'DDoS protection',
      state: paused ? 'Paused' : 'Active, all projects',
      tone: paused ? 'warning' : 'success',
      figure: shield.data ? shield.data.totals.requests + shield.data.totals.connections : null,
      did: 'refused',
      lamp: shield.data && shield.data.totals.requests + shield.data.totals.connections > 0 ? 'deny' : null,
      to: 'ddos',
      title: 'The routers’ limits on each address, in front of every project',
    },
    { key: 'attack', icon: Zap, name: 'Attack mode', state: attack.on ? `On, ${left} left` : 'Off', tone: attack.on ? 'warning' : 'plain', figure: data ? sumOf(by.attack) : null, did: 'challenged', lamp: loudest(by.attack), onClick: onAttackMode },
    { key: 'ip', icon: Ban, name: 'IP blocks', state: config ? (config.ips.length ? `${num(config.ips.length)} set` : 'None') : '', tone: 'plain', figure: data ? sumOf(by.ip) : null, did: 'matched', lamp: loudest(by.ip), to: 'settings' },
    {
      key: 'rules',
      icon: ListChecks,
      name: 'Custom rules',
      state: config ? (!config.firewallEnabled ? 'Off' : active ? `${num(active)} active` : 'None') : '',
      tone: config && !config.firewallEnabled ? 'warning' : 'plain',
      figure: data ? sumOf(by.rules) : null,
      did: 'matched',
      lamp: loudest(by.rules),
      to: 'settings',
    },
    {
      key: 'app',
      icon: SquareFunction,
      name: 'Your deployment',
      state: data && total ? `${share(reached ?? 0, total)} of requests` : '',
      tone: 'plain',
      figure: reached,
      did: 'reached it',
      lamp: reached ? 'allowed' : null,
    },
  ]

  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b px-5 py-4">
        <div className="flex min-w-0 items-center gap-3.5">
          <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-xl', TONE[head.tone].soft)}>
            <head.icon className="size-6" />
          </span>
          <div className="min-w-0">
            <p className="title text-base">{view.data && attack.data ? head.title : <Bone className="h-5 w-32" />}</p>
            <p className="tnum text-sm text-muted-foreground">
              {data ? (
                <>
                  <span className="font-medium text-foreground">{compact(stopped)}</span> of {compact(total)} requests stopped, {FW_RANGES[range].label.toLowerCase()}
                </>
              ) : (
                <Bone className="mt-1 w-56" />
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {pending.length > 0 && (
            <Link to="/projects/$project/firewall/settings" params={{ project }} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-warning/30 bg-warning-soft px-3.5 text-sm font-medium text-warning transition-opacity hover:opacity-85">
              <CircleDot className="size-4" />
              {pendingText(pending.length)}
            </Link>
          )}
          {picker}
        </div>
      </div>
      <ol className="flex flex-col gap-1 p-3 md:flex-row md:items-stretch md:gap-0" aria-label="The checks every request passes, in order">
        {stages.map((s, i) => (
          <li key={s.key} className="flex flex-col items-stretch md:min-w-0 md:flex-1 md:flex-row md:items-center">
            <StageTile project={project} range={range} stage={s} last={i === stages.length - 1} />
            {i < stages.length - 1 && (
              <span aria-hidden className="flex h-3 shrink-0 items-center justify-center text-subtle md:h-auto md:w-5">
                <ChevronDown className="size-3.5 md:hidden" />
                <ChevronRight className="hidden size-4 md:block" />
              </span>
            )}
          </li>
        ))}
      </ol>
    </Panel>
  )
}

function StageTile({ project, range, stage: s, last }: { project: string; range: FwRange; stage: Stage; last: boolean }) {
  const lit = s.lamp && s.lamp !== 'allowed'
  const body = (
    <>
      <span className="flex items-center gap-2.5">
        <span
          className={cn('relative flex size-8 shrink-0 items-center justify-center rounded-lg', last ? 'bg-series-soft text-series' : 'bg-muted text-muted-foreground', lit && 'text-foreground')}
          style={lit ? { background: `color-mix(in oklch, ${ACTION_META[s.lamp!].color} 16%, transparent)`, color: ACTION_META[s.lamp!].color } : undefined}
        >
          <s.icon className="size-4" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-foreground">{s.name}</span>
          {s.state && <span className={cn('block truncate text-xs', s.tone === 'plain' ? 'text-muted-foreground' : TONE[s.tone].text)}>{s.state}</span>}
        </span>
      </span>
      <span className="flex shrink-0 items-baseline gap-1.5 md:mt-3">
        {s.figure === null ? <Bone className="h-6 w-14" /> : <span className={cn('display text-2xl leading-none', s.figure ? 'text-foreground' : 'text-subtle')}>{compact(s.figure)}</span>}
        <span className="truncate text-xs text-muted-foreground">{s.did}</span>
      </span>
    </>
  )
  const cls = cn(
    'flex min-w-0 flex-1 items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors md:flex-col md:items-stretch md:justify-start md:gap-0 md:py-3',
    last ? 'bg-series-soft/60' : 'hover:bg-muted/60',
  )
  if (s.to)
    return (
      <Link to={s.to === 'ddos' ? '/projects/$project/firewall/ddos' : '/projects/$project/firewall/settings'} params={{ project }} search={s.to === 'ddos' ? { range } : {}} className={cls} title={s.title}>
        {body}
      </Link>
    )
  if (s.onClick)
    return (
      <button type="button" onClick={s.onClick} className={cls} title="Turn attack mode on or off">
        {body}
      </button>
    )
  return <div className={cls}>{body}</div>
}

/* ── requests by outcome ─────────────────────────────────────── */

/** Listed even at zero, as the chart's legend: the rest only when they happened. */
const ALWAYS: TrafficAction[] = ['allowed', 'deny', 'challenge', 'rate_limit', 'log']

function OutcomeChart({ data, error, className }: { data?: FwOverview; error: unknown; className?: string }) {
  const [hidden, setHidden] = useState<Set<TrafficAction>>(new Set())
  const listed = TRAFFIC_ACTIONS.filter((a) => ALWAYS.includes(a) || (data?.totals[a] ?? 0) > 0)
  const series = listed.filter((a) => !hidden.has(a)).map((a) => ({ key: a, label: ACTION_META[a].label, color: ACTION_META[a].color }))
  const points = data?.buckets.map((b) => ({ t: b.t, values: series.map((s) => b.counts[s.key]) })) ?? []
  const toggle = (a: TrafficAction) =>
    setHidden((h) => {
      const next = new Set(h)
      if (next.has(a)) next.delete(a)
      else next.add(a)
      return next
    })

  return (
    <Panel className={cn('min-w-0 overflow-hidden', className)}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b px-5 py-3.5">
        <h2 className="title">Requests</h2>
        <div className="flex flex-wrap items-center gap-1.5">
          {listed.map((a) => {
            const off = hidden.has(a)
            const n = data?.totals[a] ?? 0
            return (
              <button
                key={a}
                type="button"
                aria-pressed={!off}
                onClick={() => toggle(a)}
                title={`${ACTION_META[a].about} Click to ${off ? 'show' : 'hide'} it.`}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-all outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  off ? 'border-dashed border-input text-subtle' : 'border-input bg-card text-muted-foreground hover:text-foreground',
                )}
              >
                <Lamp action={a} className={off ? 'opacity-40' : undefined} />
                {ACTION_META[a].label}
                {data ? <span className={cn('tnum font-semibold', off ? 'text-subtle' : 'text-foreground')}>{n ? compact(n) : '0'}</span> : <Bone className="w-6" />}
              </button>
            )
          })}
        </div>
      </div>
      {error ? (
        <Unavailable error={error} />
      ) : !data ? (
        <div className="p-5">
          <ChartSkeleton height={220} />
        </div>
      ) : series.length === 0 ? (
        <p className="px-5 py-16 text-center text-sm text-muted-foreground">Choose an outcome above to chart it.</p>
      ) : (
        <div className="px-3 pt-4 pb-2">
          <StackedColumns points={points} series={series} bucketMs={data.bucketMs} height={220} />
        </div>
      )}
    </Panel>
  )
}

/* ── panels of a row, one height ─────────────────────────────── */

function ListPanel({ title, count, footer, children, className }: { title: string; count?: ReactNode; footer?: ReactNode; children: ReactNode; className?: string }) {
  return (
    // A row's grid gives its panels one height; on its own a panel is as tall as what it holds.
    <Panel className={cn('flex min-w-0 flex-col overflow-hidden', className)}>
      <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b px-5">
        <h2 className="title">{title}</h2>
        {count != null && <span className="tnum text-xs text-muted-foreground">{count}</span>}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      {footer && <div className="flex h-11 shrink-0 items-center justify-end border-t px-5">{footer}</div>}
    </Panel>
  )
}

function Empty({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 px-5 py-8 text-center">
      <span className="flex size-9 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon className="size-4" />
      </span>
      <p className="text-sm text-muted-foreground">{children}</p>
    </div>
  )
}

const ROWS = 5

/* ── what needs attention ────────────────────────────────────── */

type Alert = { key: string; icon: LucideIcon; tone: 'warning' | 'error'; title: string; meta: ReactNode; to?: 'ddos' | 'settings'; onClick?: () => void }

function Alerts({ project, range, onAttackMode }: { project: string; range: FwRange; onAttackMode: () => void }) {
  const view = useQuery(q.firewall(project))
  const attack = useAttackMode(project)
  const shield = useQuery(q.firewallShield(range))
  const pending = view.data?.pending ?? []
  const pausedUntil = untilSeconds(attack.data?.paused_until)
  const alerts: Alert[] = []
  if (attack.on && attack.end)
    alerts.push({ key: 'attack', icon: ShieldAlert, tone: 'warning', title: 'Attack mode is on', meta: `Until ${hourMin(attack.end)} UTC, ${until(attack.end, attack.now).replace(/^in /, '')} left`, onClick: onAttackMode })
  if (attack.data?.paused && (!pausedUntil || pausedUntil > attack.now))
    alerts.push({ key: 'paused', icon: ShieldOff, tone: 'warning', title: 'DDoS protection is paused', meta: pausedUntil ? `Until ${dateTime(pausedUntil)}` : 'For every project', to: 'ddos' })
  if (view.data && !view.data.config.firewallEnabled) alerts.push({ key: 'off', icon: ShieldOff, tone: 'warning', title: 'Custom rules are off', meta: 'Only IP blocks and DDoS protection apply', to: 'settings' })
  if (pending.length)
    alerts.push({ key: 'pending', icon: CircleDot, tone: 'warning', title: pendingText(pending.length), meta: pending.slice(0, 2).map(changeText).join(', ') + (pending.length > 2 ? ', …' : ''), to: 'settings' })
  const episodes = shield.data?.episodes ?? []
  if (episodes.length) {
    const e = episodes[0]
    alerts.push({
      key: 'episodes',
      icon: Siren,
      tone: 'error',
      title: episodes.length === 1 ? 'Attack on the routers' : `${num(episodes.length)} attacks on the routers`,
      meta: `Latest ${ago(e.time, shield.data!.now)}: ${compact(e.refused)} refused`,
      to: 'ddos',
    })
  }
  const loading = !view.data || !attack.data || (!shield.data && !shield.isError)

  return (
    <ListPanel title="Alerts" count={alerts.length || undefined}>
      {loading ? (
        <TopRowsSkeleton rows={3} />
      ) : alerts.length === 0 ? (
        <Empty icon={BellOff}>No alerts</Empty>
      ) : (
        <ul className="px-2 py-1.5">
          {alerts.slice(0, ROWS).map((a) => {
            const inner = (
              <>
                <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-full', a.tone === 'error' ? 'bg-error-soft text-error' : 'bg-warning-soft text-warning')}>
                  <a.icon className="size-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">{a.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{a.meta}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-subtle" aria-hidden />
              </>
            )
            const cls = 'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-muted/60'
            return (
              <li key={a.key}>
                {a.to ? (
                  <Link to={a.to === 'ddos' ? '/projects/$project/firewall/ddos' : '/projects/$project/firewall/settings'} params={{ project }} search={a.to === 'ddos' ? { range } : {}} className={cls}>
                    {inner}
                  </Link>
                ) : (
                  <button type="button" onClick={a.onClick} className={cls}>
                    {inner}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </ListPanel>
  )
}

/* ── lists ───────────────────────────────────────────────────── */

/** The rules and IP blocks that matched most, each with what it does. */
function TopRules({ project, range }: { project: string; range: FwRange }) {
  const navigate = useNavigate()
  const top = useQuery(q.firewallTop(project, range, 'rule'))
  const view = useQuery(q.firewall(project))
  const rows = (top.data?.rows ?? []).slice(0, ROWS)
  return (
    <ListPanel
      title="Top rules"
      count={top.data ? `${compact(top.data.total)} matched` : undefined}
      footer={
        <Link to="/projects/$project/firewall/settings" params={{ project }} className={cn(sectionLink, 'inline-flex items-center gap-1')}>
          Rule Settings <ArrowRight className="size-3" />
        </Link>
      }
    >
      {top.isError ? (
        <Unavailable error={top.error} compact />
      ) : !top.data ? (
        <TopRowsSkeleton rows={3} />
      ) : rows.length === 0 ? (
        <Empty icon={ListChecks}>No rule matched</Empty>
      ) : (
        <TopRows dim="rule" rows={rows} config={view.data?.config} spark={false} onOpen={(v) => void navigate({ to: '/projects/$project/firewall/traffic', params: { project }, search: { range, dim: 'rule', value: v } })} />
      )}
    </ListPanel>
  )
}

/** The addresses with the most requests blocked. */
function BlockedAddresses({ project, range }: { project: string; range: FwRange }) {
  const navigate = useNavigate()
  const top = useQuery(q.firewallTop(project, range, 'ip', STOPPED))
  const rows = (top.data?.rows ?? []).slice(0, ROWS)
  return (
    <ListPanel
      title="Blocked addresses"
      count={top.data ? `${compact(top.data.total)} blocked` : undefined}
      footer={
        <Link to="/projects/$project/firewall/traffic" params={{ project }} search={{ range, show: 'acted' }} className={cn(sectionLink, 'inline-flex items-center gap-1')}>
          Blocked traffic <ArrowRight className="size-3" />
        </Link>
      }
    >
      {top.isError ? (
        <Unavailable error={top.error} compact />
      ) : !top.data ? (
        <TopRowsSkeleton rows={3} />
      ) : rows.length === 0 ? (
        <Empty icon={ShieldCheck}>Nothing blocked</Empty>
      ) : (
        <TopRows
          dim="ip"
          rows={rows}
          blocked={false}
          tone="var(--error)"
          onOpen={(v) => void navigate({ to: '/projects/$project/firewall/traffic', params: { project }, search: { range, show: 'acted', dim: 'ip', value: v } })}
        />
      )}
    </ListPanel>
  )
}

/** The newest requests the firewall answered, each opening in the logs. */
function LatestBlocked({ project, range, className }: { project: string; range: FwRange; className?: string }) {
  const list = useInfiniteQuery({ ...q.firewallEvents(project, range), refetchInterval: 30_000, refetchIntervalInBackground: false })
  const view = useQuery(q.firewall(project))
  const first = list.data?.pages[0]
  const rows = first?.events.slice(0, 6) ?? []
  const grid = 'lg:grid-cols-[110px_minmax(0,1fr)_minmax(0,170px)_minmax(0,200px)_130px_16px]'
  return (
    <ListPanel
      title="Latest blocked"
      className={className}
      footer={
        <Link to="/projects/$project/firewall/blocked" params={{ project }} search={{ range }} className={cn(sectionLink, 'inline-flex items-center gap-1')}>
          Every blocked request <ArrowRight className="size-3" />
        </Link>
      }
    >
      {list.isError ? (
        <Unavailable error={list.error} compact />
      ) : !first ? (
        <TopRowsSkeleton rows={3} />
      ) : rows.length === 0 ? (
        <Empty icon={ShieldCheck}>Nothing blocked in this window</Empty>
      ) : (
        <>
          <div className={cn('hidden gap-x-4 border-b px-5 py-2 text-xs font-medium text-muted-foreground lg:grid', grid)}>
            <span>Time (UTC)</span>
            <span>Request</span>
            <span>Client</span>
            <span>Rule</span>
            <span>Outcome</span>
            <span />
          </div>
          <ol>
            {rows.map((e) => {
              const rule = ruleLabel(view.data?.config, e.rule)
              return (
                <li key={e.id} className="border-b last:border-0">
                  <Link
                    to="/projects/$project/logs"
                    params={{ project }}
                    search={{ request: e.id, at: e.time }}
                    className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm transition-colors hover:bg-muted/50', grid)}
                    title={`${e.method} ${e.host}${e.path}${e.agent ? `\n${e.agent}` : ''}`}
                  >
                    <span className="tnum font-mono text-xs whitespace-nowrap text-muted-foreground">
                      <span className="lg:hidden">{ago(e.time, first.now)}</span>
                      <span className="hidden lg:inline" title={`${day(e.time)}, ${clock(e.time)}`}>
                        {clock(e.time)}
                      </span>
                    </span>
                    <span className="justify-self-end lg:hidden">
                      <Outcome action={e.action} />
                    </span>
                    <span className="col-span-2 flex min-w-0 items-baseline gap-1.5 font-mono text-xs lg:col-span-1">
                      <span className="shrink-0 text-muted-foreground">{e.method}</span>
                      <span className="truncate text-foreground">{e.path}</span>
                    </span>
                    <span className="col-span-2 truncate font-mono text-xs text-muted-foreground lg:col-span-1">{e.client}</span>
                    <span className="hidden truncate text-xs text-foreground lg:block">{rule.ip ? `IP block ${rule.ip.ip}` : rule.name}</span>
                    <span className="hidden lg:block">
                      <Outcome action={e.action} />
                    </span>
                    <ChevronRight className="hidden size-4 text-subtle lg:block" aria-hidden />
                  </Link>
                </li>
              )
            })}
          </ol>
        </>
      )}
    </ListPanel>
  )
}

function Outcome({ action }: { action: TrafficAction }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <Lamp action={action} />
      {ACTION_META[action].label}
    </span>
  )
}
