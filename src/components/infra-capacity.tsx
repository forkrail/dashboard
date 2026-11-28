import { useState, type ComponentType, type ReactNode } from 'react'
import {
  ArrowUpRight,
  Check,
  Cpu,
  Database,
  Gauge,
  HardDrive,
  Inbox,
  Info,
  MapPin,
  MemoryStick,
  Network,
  Plus,
  Server,
  Sparkles,
  Zap,
} from 'lucide-react'

import { Meter, Panel, Soon, Tag } from '#/components/common'
import { IconTile, regionTones } from '#/components/infra-traffic'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { Textarea } from '#/components/ui/textarea'
import { MONTH_HOURS, type Room, machineRole, room, sizeWords } from '#/lib/capacity'
import type { Infrastructure, Machine, MachineSize } from '#/lib/data/types'
import { num, usd } from '#/lib/format'
import { cn } from '#/lib/utils'
import { regionName } from '#/lib/world'

/*
 * The Infrastructure page's Capacity tab: how much room each part has, and
 * the changes that would give it more (a bigger machine, a bigger disk, a
 * higher AWS limit, another region). The figures are the install's own; the
 * changes aren't wired to AWS yet, so each opens a dialog that says what it
 * would do and cost, with its button off.
 */

const GB = 1024 ** 3
const monthly = (hourly: number | null) => (hourly == null ? null : hourly * MONTH_HOURS)
const money = (n: number | null) => (n == null ? 'price not known' : usd(n))

type Change =
  | { kind: 'size'; machine: Machine; to?: string }
  | { kind: 'disk'; machine: Machine }
  | { kind: 'limit'; limit: Limit }
  | { kind: 'region'; region?: string }

export function CapacityTab({ infra }: { infra: Infrastructure }) {
  const [change, setChange] = useState<Change | null>(null)
  const limits = accountLimits(infra)
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start gap-3 rounded-2xl border border-signal-line bg-signal-soft px-4 py-3.5">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-signal-ink" />
        <div className="min-w-0 text-sm">
          <p className="font-medium text-foreground">The figures are live; the changes come later</p>
          <p className="mt-0.5 text-muted-foreground">
            Every button here shows what the change would do, how long it takes and what it costs. forkrail can't make these changes for you yet, so for now the last step stays off.
          </p>
        </div>
      </div>

      <Glance infra={infra} />

      <section>
        <SectionHead icon={Server} tone="var(--series)" title="Machines" about="The routers that take every request, and the analytics box that keeps the logs. Bigger sizes cost more each month; a change restarts the machine." />
        <div className="flex flex-col gap-4">
          {machineOrder(infra).map((m) => (
            <MachineCard key={m.id} m={m} infra={infra} onChange={setChange} />
          ))}
          {!infra.machines?.length && <p className="text-sm text-muted-foreground">The machines couldn't be read.</p>}
        </div>
      </section>

      <section>
        <SectionHead icon={Gauge} tone="var(--warning)" title="AWS limits" about="AWS caps how much one account can use. These are the caps forkrail runs into first. Raising one is free: AWS reviews the request, usually within a day." />
        <LimitsTable limits={limits} onAsk={(limit) => setChange({ kind: 'limit', limit })} />
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section>
          <SectionHead icon={MapPin} tone="var(--tint-teal)" title="Regions" about="A router closer to your visitors answers them sooner. Each region adds a machine of its own." />
          <Regions infra={infra} onAdd={(region) => setChange({ kind: 'region', region })} />
        </section>
        <section>
          <SectionHead icon={Inbox} tone="var(--tint-rose)" title="Requests to AWS" about="What forkrail has asked AWS for, and AWS's answers." />
          <Panel className="flex flex-col items-center justify-center px-6 py-10 text-center">
            <IconTile icon={Inbox} tone="var(--tint-rose)" size="lg" />
            <p className="mt-3 text-sm font-medium text-foreground">No requests yet</p>
            <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">Once forkrail can ask AWS for you, each request shows here with its status: sent, approved or turned down.</p>
          </Panel>
        </section>
      </div>

      <ChangeDialog change={change} infra={infra} onClose={() => setChange(null)} />
    </div>
  )
}

/** Routers first, in the page's region order (home first), then the analytics box and anything else. */
function machineOrder(infra: Infrastructure) {
  const regions = infra.routers.map((r) => r.region as string)
  const rank = (m: Machine) => (machineRole(m.name) === 'Router' ? 0 : machineRole(m.name) === 'Analytics box' ? 1 : 2) * 100 + Math.max(0, regions.indexOf(m.region))
  return [...(infra.machines ?? [])].sort((a, b) => rank(a) - rank(b))
}

function SectionHead({ icon, tone, title, about }: { icon: ComponentType<{ className?: string }>; tone: string; title: string; about: string }) {
  return (
    <div className="mb-3 flex items-start gap-3">
      <IconTile icon={icon} tone={tone} />
      <div className="min-w-0">
        <h2 className="title">{title}</h2>
        <p className="max-w-3xl text-xs leading-relaxed text-muted-foreground">{about}</p>
      </div>
    </div>
  )
}

/* ── at a glance ─────────────────────────────────────────────── */

function Glance({ infra }: { infra: Infrastructure }) {
  const items: { icon: ComponentType<{ className?: string }>; tone: string; title: string; unit: string; used: number; limit: number; detail: string; advice: (r: Room) => string }[] = []
  for (const r of infra.routers) {
    const peak = Math.max(r.cpuPct, ...r.series.map((s) => s.cpu))
    items.push({
      icon: Cpu,
      tone: 'var(--series)',
      title: `${regionName(r.region)} router`,
      unit: peak > r.memPct ? 'processor' : 'memory',
      used: Math.max(peak, r.memPct),
      limit: 100,
      detail: `Busiest hour: processor ${Math.round(peak)}%, memory ${Math.round(r.memPct)}%`,
      advice: (x) => (x.tone === 'success' ? 'No change needed.' : x.tone === 'warning' ? 'Watch it; a size up gives it twice the memory.' : 'Move it a size up.'),
    })
  }
  for (const l of infra.lambda)
    items.push({
      icon: Zap,
      tone: 'var(--warning)',
      title: `Functions, ${regionName(l.region)}`,
      unit: 'used',
      used: l.concurrencyPeak24h,
      limit: l.limit,
      detail: `At most ${num(l.concurrencyPeak24h)} of ${num(l.limit)} at once in the last day`,
      advice: (x) => (x.tone === 'success' ? 'No change needed.' : "Ask AWS to raise the limit before it's reached."),
    })
  if (infra.analytics.ok)
    items.push({
      icon: HardDrive,
      tone: 'var(--success)',
      title: 'Analytics disk',
      unit: 'full',
      used: infra.analytics.diskUsedGb,
      limit: infra.analytics.diskGb,
      detail: `${infra.analytics.diskUsedGb.toFixed(1)} of ${infra.analytics.diskGb.toFixed(0)} GB used`,
      advice: (x) => (x.tone === 'success' ? 'No change needed.' : 'Add disk space; it grows without a restart.'),
    })
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      {items.map((x) => {
        const r = room(x.used, x.limit)
        return (
          <div key={x.title} className="flex flex-col rounded-2xl bg-card p-4 shadow-card">
            <div className="flex items-center gap-2.5">
              <IconTile icon={x.icon} tone={x.tone} size="sm" />
              <span className="min-w-0 text-sm leading-snug font-medium text-foreground">{x.title}</span>
            </div>
            <div className="mt-3 flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
              <span className="display text-2xl leading-none text-foreground">{Math.round((x.used / Math.max(1e-9, x.limit)) * 100)}%</span>
              <span className="text-xs whitespace-nowrap text-muted-foreground">{x.unit}</span>
              <Tag tone={r.tone} className="ml-auto">
                {r.label}
              </Tag>
            </div>
            <Meter value={x.used} max={x.limit} tone={r.tone} className="mt-2.5" />
            <p className="mt-2 text-xs text-muted-foreground">{x.detail}</p>
            <p className="mt-auto pt-2 text-xs text-foreground/80">{x.advice(r)}</p>
          </div>
        )
      })}
    </div>
  )
}

/* ── machines ────────────────────────────────────────────────── */

function MachineCard({ m, infra, onChange }: { m: Machine; infra: Infrastructure; onChange: (c: Change) => void }) {
  const role = machineRole(m.name)
  const router = role === 'Router' ? infra.routers.find((r) => r.instance === m.id) : undefined
  const analytics = role === 'Analytics box'
  const tone = analytics ? 'var(--success)' : (regionTones(infra)[m.region] ?? 'var(--series)')
  const current = m.sizes.find((s) => s.type === m.type)
  const cost = monthly(m.hourly)
  const peak = router ? Math.max(router.cpuPct, ...router.series.map((s) => s.cpu)) : null
  return (
    <Panel className="overflow-hidden">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex flex-col border-b lg:border-r lg:border-b-0" style={{ background: `linear-gradient(135deg, color-mix(in oklch, ${tone} 9%, transparent), transparent 65%)` }}>
          <div className="flex items-start gap-3 px-5 pt-4">
            <IconTile icon={analytics ? Database : Server} tone={tone} size="lg" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-foreground">
                {role} · {regionName(m.region)}
              </p>
              <p className="truncate font-mono text-2xs text-muted-foreground">
                {m.type} · {m.id}
              </p>
            </div>
            <div className="text-right">
              <p className="display text-xl leading-none text-foreground">{cost == null ? '—' : usd(cost)}</p>
              <p className="mt-1 text-2xs text-muted-foreground">a month</p>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3 px-5 py-4">
            <Fact icon={Cpu} label="Processor" value={current ? `${current.vcpu} cores` : m.type} sub={peak != null ? `busiest ${Math.round(peak)}%` : undefined} />
            <Fact icon={MemoryStick} label="Memory" value={current ? `${current.memGb} GB` : '—'} sub={router ? `${Math.round(router.memPct)}% used` : undefined} />
            <Fact
              icon={HardDrive}
              label="Disk"
              value={m.diskGb != null ? `${m.diskGb} GB` : '—'}
              sub={analytics && infra.analytics.ok ? `${Math.round((infra.analytics.diskUsedGb / Math.max(1, infra.analytics.diskGb)) * 100)}% used` : router?.diskPct != null ? `${Math.round(router.diskPct)}% used` : undefined}
            />
          </div>
        </div>
        <div className="flex flex-col px-5 pt-4">
          <p className="mb-2 text-xs font-medium text-muted-foreground">Sizes it could be</p>
          {m.sizes.length ? (
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
              {m.sizes.map((s) => (
                <SizeStep key={s.type} s={s} current={s.type === m.type} tone={tone} onPick={() => onChange({ kind: 'size', machine: m, to: s.type })} />
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Other sizes of {m.type} aren't priced here.</p>
          )}
          <div className="mt-auto flex flex-wrap gap-2 py-3.5">
            <Button variant="outline" size="sm" onClick={() => onChange({ kind: 'size', machine: m })} disabled={!m.sizes.length}>
              Change size
            </Button>
            <Button variant="ghost" size="sm" onClick={() => onChange({ kind: 'disk', machine: m })}>
              <Plus />
              Disk space
            </Button>
          </div>
        </div>
      </div>
    </Panel>
  )
}

function Fact({ icon: Icon, label, value, sub }: { icon: ComponentType<{ className?: string }>; label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 text-2xs text-muted-foreground">
        <Icon className="size-3.5" />
        {label}
      </p>
      <p className="tnum mt-1 truncate text-sm font-semibold text-foreground">{value}</p>
      {sub && <p className="tnum truncate text-2xs text-muted-foreground">{sub}</p>}
    </div>
  )
}

function SizeStep({ s, current, tone, onPick }: { s: MachineSize; current: boolean; tone: string; onPick: () => void }) {
  const cost = monthly(s.hourly)
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={current}
      className={cn(
        'flex min-w-0 flex-col rounded-xl border px-2.5 py-2 text-left transition-colors',
        current ? 'cursor-default' : 'hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
      )}
      style={current ? { borderColor: tone, background: `color-mix(in oklch, ${tone} 10%, transparent)` } : undefined}
    >
      <span className="flex items-center gap-1 text-2xs font-semibold" style={current ? { color: tone } : undefined}>
        {current && <Check className="size-3" />}
        {current ? 'Now' : s.type.split('.')[1]}
      </span>
      <span className="mt-1 text-2xs text-foreground">{s.vcpu} cores</span>
      <span className="text-2xs text-foreground">{s.memGb} GB</span>
      <span className="tnum mt-1 truncate text-2xs text-muted-foreground">{cost == null ? '—' : `${usd(cost)}/mo`}</span>
    </button>
  )
}

/* ── limits ──────────────────────────────────────────────────── */

type Limit = {
  key: string
  name: string
  about: string
  region: string
  used: number
  /** What AWS allows; `known` false when it's AWS's usual figure, not one read from this account. */
  allowed: number | null
  known: boolean
  format: (n: number) => string
  /** Values to ask for. */
  ask: number[]
  /** How asking goes, when it isn't through Service Quotas. */
  steps?: string[]
  /** A limit with no use to measure against it: what it is, in words, instead of a meter. */
  fixed?: { text: string; tag: string; detail: string }
  icon: ComponentType<{ className?: string }>
  tone: string
}

function accountLimits(infra: Infrastructure): Limit[] {
  const out: Limit[] = []
  const gb = (n: number) => `${(n / GB).toFixed(n < 10 * GB ? 1 : 0)} GB`
  for (const l of infra.lambda) {
    out.push({
      key: `concurrency:${l.region}`,
      name: 'Functions running at once',
      about: 'Every app request needs one while it runs. Past the limit, visitors wait or get an error.',
      region: l.region,
      used: l.concurrencyPeak24h,
      allowed: l.limit,
      known: true,
      format: num,
      ask: [1_000, 2_000, 5_000, 10_000].filter((n) => n > l.limit),
      icon: Zap,
      tone: 'var(--warning)',
    })
    if (l.codeLimitBytes)
      out.push({
        key: `code:${l.region}`,
        name: 'Stored function code',
        about: 'Each deployment keeps its code. Old deployments are cleared by retention.',
        region: l.region,
        used: l.codeBytes ?? 0,
        allowed: l.codeLimitBytes,
        known: true,
        format: gb,
        ask: [150, 300, 500, 1_000].map((n) => n * GB).filter((n) => n > l.codeLimitBytes!),
        icon: Database,
        tone: 'var(--tint-blue)',
      })
    if (l.memoryLimitMb)
      out.push({
        key: `memory:${l.region}`,
        name: 'Memory per function',
        about: 'New AWS accounts start low. Each function gets at most this for now, and builds of big apps can run out of it. AWS raises it as the account gets used.',
        region: l.region,
        used: l.memoryLimitMb,
        allowed: l.memoryLimitMb,
        known: true,
        fixed: { text: `${num(l.memoryLimitMb)} MB each`, tag: 'New account', detail: 'Lambda usually allows up to 10,240 MB' },
        format: (n) => `${num(n)} MB`,
        ask: [3_008, 10_240].filter((n) => n > l.memoryLimitMb!),
        steps: ['It goes to AWS as a free support case (Account and billing): this limit isn’t in Service Quotas.', 'AWS usually answers within a day.', 'Once raised, the next deployment of each project gets its full memory.'],
        icon: MemoryStick,
        tone: 'var(--tint-teal)',
      })
  }
  const byRegion = new Map<string, Machine[]>()
  for (const m of infra.machines ?? []) byRegion.set(m.region, [...(byRegion.get(m.region) ?? []), m])
  for (const [region, ms] of byRegion) {
    out.push({
      key: `eip:${region}`,
      name: 'Fixed public addresses',
      about: 'Each machine keeps one so its address never changes. AWS charges for each.',
      region,
      used: ms.length,
      allowed: 5,
      known: false,
      format: num,
      ask: [10, 20],
      icon: Network,
      tone: 'var(--tint-teal)',
    })
    out.push({
      key: `vcpu:${region}`,
      name: 'Machine cores',
      about: 'All the account’s machines in the region together. AWS sets this per account.',
      region,
      used: ms.reduce((a, m) => a + (m.sizes.find((s) => s.type === m.type)?.vcpu ?? 2), 0),
      allowed: null,
      known: false,
      format: num,
      ask: [32, 64, 128],
      icon: Cpu,
      tone: 'var(--series)',
    })
  }
  return out
}

function LimitsTable({ limits, onAsk }: { limits: Limit[]; onAsk: (l: Limit) => void }) {
  // One row a limit, its regions inside it.
  const groups = [...new Set(limits.map((l) => l.name))].map((name) => limits.filter((l) => l.name === name))
  return (
    <Panel className="overflow-hidden">
      <ul className="divide-y divide-border/60">
        {groups.map((g) => {
          const first = g[0]
          return (
            <li key={first.name} className="grid gap-4 px-5 py-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <div className="flex min-w-0 items-start gap-3">
                <IconTile icon={first.icon} tone={first.tone} />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{first.name}</p>
                  <p className="text-xs leading-relaxed text-muted-foreground">{first.about}</p>
                </div>
              </div>
              <div className="flex flex-col gap-3">
                {g.map((l) => {
                  const r = l.allowed != null && !l.fixed ? room(l.used, l.allowed) : null
                  return (
                    <div key={l.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 sm:grid-cols-[8.5rem_minmax(0,1fr)_auto]">
                      <div className="min-w-0">
                        <p className="truncate text-sm text-foreground">{regionName(l.region)}</p>
                        <p className="font-mono text-2xs text-subtle">{l.region}</p>
                      </div>
                      {l.fixed ? (
                        <div className="order-3 col-span-2 min-w-0 sm:order-none sm:col-span-1">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
                            <span className="tnum text-foreground">{l.fixed.text}</span>
                            <Tag tone="warning">{l.fixed.tag}</Tag>
                          </div>
                          <p className="mt-1 text-2xs text-subtle">{l.fixed.detail}</p>
                        </div>
                      ) : (
                      <div className="order-3 col-span-2 min-w-0 sm:order-none sm:col-span-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
                          <span className="tnum text-foreground">
                            {l.format(l.used)}
                            <span className="text-muted-foreground">{l.allowed == null ? ' in use' : ` of ${l.format(l.allowed)}`}</span>
                          </span>
                          {r && <Tag tone={r.tone}>{r.label}</Tag>}
                        </div>
                        {l.allowed != null && <Meter value={l.used} max={l.allowed} tone={r?.tone ?? 'chart'} className="mt-1.5" />}
                        {!l.known && <p className="mt-1 text-2xs text-subtle">{l.allowed == null ? 'AWS sets the limit for each account; not read yet' : 'AWS’s usual limit; not read from this account yet'}</p>}
                      </div>
                      )}
                      <Button variant="outline" size="sm" onClick={() => onAsk(l)}>
                        Ask for more
                      </Button>
                    </div>
                  )
                })}
              </div>
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}

/* ── regions ─────────────────────────────────────────────────── */

function Regions({ infra, onAdd }: { infra: Infrastructure; onAdd: (region?: string) => void }) {
  const tones = regionTones(infra)
  const running = infra.routers.map((r) => r.region as string)
  const options = (infra.regionOptions ?? []).filter((o) => !running.includes(o.region))
  return (
    <Panel>
      <div className="flex flex-wrap gap-2 border-b px-5 py-4">
        {running.map((r) => (
          <span key={r} className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm" style={{ borderColor: `color-mix(in oklch, ${tones[r]} 45%, var(--border))`, background: `color-mix(in oklch, ${tones[r]} 9%, transparent)` }}>
            <span className="dot" style={{ color: tones[r] }} />
            <span className="text-foreground">{regionName(r)}</span>
            <span className="font-mono text-2xs text-muted-foreground">{r}</span>
          </span>
        ))}
      </div>
      <ul className="grid gap-1 p-3 sm:grid-cols-2">
        {options.map((o) => (
          <li key={o.region}>
            <button type="button" onClick={() => onAdd(o.region)} className="group flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-muted/60">
              <span className="flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground transition-colors group-hover:text-foreground">
                <MapPin className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-foreground">{regionName(o.region)}</span>
                <span className="block font-mono text-2xs text-subtle">{o.region}</span>
              </span>
              <span className="tnum text-xs text-muted-foreground">+{money(monthly(o.hourly))}/mo</span>
              <Plus className="size-4 text-subtle group-hover:text-foreground" />
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

/* ── the dialogs ─────────────────────────────────────────────── */

function ChangeDialog({ change, infra, onClose }: { change: Change | null; infra: Infrastructure; onClose: () => void }) {
  return (
    <Dialog open={change != null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {change?.kind === 'size' && <SizeChange key={change.machine.id} m={change.machine} to={change.to} infra={infra} onClose={onClose} />}
        {change?.kind === 'disk' && <DiskChange key={change.machine.id} m={change.machine} onClose={onClose} />}
        {change?.kind === 'limit' && <LimitChange key={change.limit.key} l={change.limit} onClose={onClose} />}
        {change?.kind === 'region' && <RegionChange key={change.region ?? ''} region={change.region} infra={infra} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function Steps({ steps }: { steps: ReactNode[] }) {
  return (
    <ol className="flex flex-col gap-2.5">
      {steps.map((s, i) => (
        <li key={i} className="flex gap-3 text-sm">
          <span className="tnum flex size-6 shrink-0 items-center justify-center rounded-full bg-signal-soft text-2xs font-semibold text-signal-ink">{i + 1}</span>
          <span className="pt-0.5 text-foreground/90">{s}</span>
        </li>
      ))}
    </ol>
  )
}

function CostLine({ from, to }: { from: number | null; to: number | null }) {
  const diff = from != null && to != null ? to - from : null
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/40 px-4 py-3">
      <div>
        <p className="text-2xs text-muted-foreground">A month</p>
        <p className="tnum text-sm text-foreground">
          {money(from)} → <span className="font-semibold">{money(to)}</span>
        </p>
      </div>
      {diff != null && <Tag tone={diff > 0 ? 'warning' : 'success'}>{diff > 0 ? `+${usd(diff)}` : `−${usd(-diff)}`} a month</Tag>}
    </div>
  )
}

function NotYet({ onClose, label }: { onClose: () => void; label: string }) {
  return (
    <DialogFooter className="mt-2">
      <Button type="button" variant="outline" onClick={onClose}>
        Close
      </Button>
      <Button type="button" disabled>
        {label}
        <Soon />
      </Button>
    </DialogFooter>
  )
}

function SizeChange({ m, to, infra, onClose }: { m: Machine; to?: string; infra: Infrastructure; onClose: () => void }) {
  const role = machineRole(m.name)
  const [pick, setPick] = useState(to ?? m.sizes.find((s) => s.type !== m.type && (s.hourly ?? 0) > (m.hourly ?? 0))?.type ?? m.type)
  const target = m.sizes.find((s) => s.type === pick)
  const others = infra.routers.filter((r) => r.instance !== m.id)
  const down = target != null && m.hourly != null && target.hourly != null && target.hourly < m.hourly
  return (
    <>
      <DialogHeader>
        <DialogTitle>Change the {role.toLowerCase()}'s size</DialogTitle>
        <DialogDescription>
          {regionName(m.region)} · now {m.type} ({m.sizes.find((s) => s.type === m.type) ? sizeWords(m.sizes.find((s) => s.type === m.type)!) : m.type})
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {m.sizes.map((s) => (
            <button
              key={s.type}
              type="button"
              onClick={() => setPick(s.type)}
              className={cn('rounded-xl border px-3 py-2 text-left transition-colors hover:bg-muted/60', pick === s.type && 'border-signal bg-signal-soft')}
            >
              <span className="block text-xs font-semibold text-foreground">
                {s.type}
                {s.type === m.type && <span className="ml-1 font-normal text-muted-foreground">(now)</span>}
              </span>
              <span className="block text-2xs text-muted-foreground">{sizeWords(s)}</span>
              <span className="tnum block text-2xs text-muted-foreground">{money(monthly(s.hourly))}/mo</span>
            </button>
          ))}
        </div>
        {target && target.type !== m.type && (
          <>
            <CostLine from={monthly(m.hourly)} to={monthly(target.hourly)} />
            {down && role === 'Router' && (
              <p className="flex gap-2 rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning">
                <Info className="mt-0.5 size-3.5 shrink-0" />A smaller router has less memory for busy moments. Check its busiest hour first.
              </p>
            )}
            <div>
              <p className="mb-2 text-xs font-medium text-muted-foreground">What happens</p>
              <Steps
                steps={
                  role === 'Router'
                    ? [
                        others.length
                          ? `The front door sends this router's visitors to ${others.map((r) => regionName(r.region)).join(' and ')} meanwhile.`
                          : 'This is the only router: sites are unreachable while it restarts.',
                        `AWS stops the machine, makes it a ${target.type} and starts it again: about 2 minutes.`,
                        'It passes its health check and takes its visitors back.',
                      ]
                    : [
                        'The routers keep new logs on their own disks meanwhile.',
                        `AWS stops the machine, makes it a ${target.type} and starts it again: about 2 minutes.`,
                        'The routers send it what they kept. Logs and usage pages catch up.',
                      ]
                }
              />
            </div>
          </>
        )}
      </div>
      <NotYet onClose={onClose} label="Change size" />
    </>
  )
}

function DiskChange({ m, onClose }: { m: Machine; onClose: () => void }) {
  const [add, setAdd] = useState(20)
  const now = m.diskGb ?? 0
  const per = m.diskGbMonth
  return (
    <>
      <DialogHeader>
        <DialogTitle>More disk space</DialogTitle>
        <DialogDescription>
          {machineRole(m.name)} · {regionName(m.region)} · now {m.diskGb != null ? `${m.diskGb} GB` : 'size not read'}
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          {[10, 20, 50, 100].map((n) => (
            <button key={n} type="button" onClick={() => setAdd(n)} className={cn('rounded-full border px-3.5 py-1.5 text-sm transition-colors hover:bg-muted/60', add === n && 'border-signal bg-signal-soft text-foreground')}>
              +{n} GB
            </button>
          ))}
        </div>
        <CostLine from={per != null ? now * per : null} to={per != null ? (now + add) * per : null} />
        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">What happens</p>
          <Steps steps={[`AWS grows the disk to ${now + add} GB while the machine runs. Nothing stops.`, 'forkrail grows the file system into the new space.', 'A disk can grow again after 6 hours, but never shrink.']} />
        </div>
      </div>
      <NotYet onClose={onClose} label="Add space" />
    </>
  )
}

function LimitChange({ l, onClose }: { l: Limit; onClose: () => void }) {
  const [value, setValue] = useState(l.ask[0] ?? 0)
  const [why, setWhy] = useState(`We run websites and APIs for our users in ${l.region} and expect their traffic to grow. We'd like room for busy moments: ${l.name.toLowerCase()} up to the value asked.`)
  return (
    <>
      <DialogHeader>
        <DialogTitle>Ask AWS for more</DialogTitle>
        <DialogDescription>
          {l.name} in {regionName(l.region)}: now {l.allowed == null ? 'set by AWS' : l.format(l.allowed)}
          {l.known ? '' : ' (AWS’s usual)'}
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-4">
        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">New limit</p>
          <div className="flex flex-wrap gap-2">
            {l.ask.map((n) => (
              <button key={n} type="button" onClick={() => setValue(n)} className={cn('tnum rounded-full border px-3.5 py-1.5 text-sm transition-colors hover:bg-muted/60', value === n && 'border-signal bg-signal-soft text-foreground')}>
                {l.format(n)}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">Why (AWS reads this)</p>
          <Textarea value={why} onChange={(e) => setWhy(e.target.value)} rows={3} />
        </div>
        <Steps steps={l.steps ?? ['forkrail sends the request to AWS Service Quotas.', 'AWS reviews it, usually within a day; bigger jumps can take longer or need a reply.', 'Once approved the new limit applies at once. A higher limit costs nothing by itself.']} />
      </div>
      <NotYet onClose={onClose} label="Send request" />
    </>
  )
}

function RegionChange({ region, infra, onClose }: { region?: string; infra: Infrastructure; onClose: () => void }) {
  const option = infra.regionOptions?.find((o) => o.region === region)
  const machine = monthly(option?.hourly ?? null)
  return (
    <>
      <DialogHeader>
        <DialogTitle>Add a router in {region ? regionName(region) : 'another region'}</DialogTitle>
        <DialogDescription>{region ? <span className="font-mono">{region}</span> : 'Pick a region from the list.'}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/40 px-4 py-3">
          <div>
            <p className="text-2xs text-muted-foreground">A month, before traffic</p>
            <p className="tnum text-sm font-semibold text-foreground">about {money(machine != null ? machine + 0.005 * MONTH_HOURS : null)}</p>
          </div>
          <span className="text-right text-2xs text-muted-foreground">
            t4g.small {money(machine)}
            <br />+ its address {usd(0.005 * MONTH_HOURS)}
          </span>
        </div>
        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">What happens</p>
          <Steps
            steps={[
              'forkrail starts a router there and gives it a fixed address.',
              'Every project gets a copy of its functions in the new region, ready for visitors.',
              'The front door adds the router; visitors nearer it are sent there from then on.',
            ]}
          />
        </div>
        <p className="flex gap-2 text-xs text-muted-foreground">
          <ArrowUpRight className="mt-0.5 size-3.5 shrink-0" />
          Functions there have their own limit on how many run at once, shared with the rest of the account.
        </p>
      </div>
      <NotYet onClose={onClose} label="Add region" />
    </>
  )
}
