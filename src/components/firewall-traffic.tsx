/*
 * The Firewall section's Traffic: the window's busiest values of each
 * dimension (addresses, JA4 fingerprints, networks, countries, paths, user
 * agents, hosts, rules), each list its own query so one that can't be read
 * leaves the rest, and each value with what the firewall did with it. A value
 * opens beside the lists: its requests by action over time and its busiest
 * values of another dimension. From an address, Block stages an IP block; from
 * any value, Rate limit… opens a new rule already matching it. Both stage a
 * draft, published from Settings.
 */

import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { Ban, Check, Copy, Ellipsis, Gauge, Loader2, Search } from 'lucide-react'

import { q } from '#/lib/api'
import {
  ACTED,
  ACTION_META,
  DIMENSIONS,
  DIMENSION_KEYS,
  type Dimension,
  type FwConfig,
  type FwRange,
  type FwRule,
  FW_RANGES,
  TRAFFIC_ACTIONS,
  type TopRow,
  type TrafficAction,
  conditionFor,
} from '#/lib/firewall'
import { compact, num } from '#/lib/format'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import { Input } from '#/components/ui/input'
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '#/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '#/components/ui/sheet'
import { StackedColumns } from './charts'
import { Panel } from './common'
import { RuleEditor } from './firewall-rule-editor'
import { TopRows, TopRowsSkeleton, ValueLabel, blockedOf, valueText } from './firewall-rows'
import { FirewallTabHeader, Lamp, RangePicker, Unavailable, stagedToast, useFirewallChange } from './firewall-section'
import { Bone, ChartSkeleton } from './skeletons'
import { ConfirmDialog } from './staged'

/** Which requests the lists count (`acted`: the ones the firewall answered), and the value open beside them. */
export type TrafficSearch = { show?: 'acted' | TrafficAction; dim?: Dimension; value?: string; by?: Dimension }

const SHOW_LABEL = (show: TrafficSearch['show']) => (!show ? 'All requests' : show === 'acted' ? 'Blocked only' : ACTION_META[show].label)

export function FirewallTraffic({ project, search }: { project: string; search: TrafficSearch & { range?: FwRange } }) {
  const range = search.range ?? '24h'
  const navigate = useNavigate()
  const view = useQuery(q.firewall(project))
  const config = view.data?.config
  const role = useRole()
  const may = changesProjects(role)
  const why = membersOnly(role, 'changing the firewall')
  const [limiting, setLimiting] = useState<FwRule | null>(null)
  const [blocking, setBlocking] = useState<string | null>(null)
  const actions = search.show === 'acted' ? ACTED : search.show ? [search.show] : undefined

  const go = (patch: Partial<TrafficSearch & { range: FwRange }>) =>
    void navigate({ to: '/projects/$project/firewall/traffic', params: { project }, search: { range: search.range, show: search.show, dim: search.dim, value: search.value, by: search.by, ...patch }, replace: true, resetScroll: false })
  const open = (dim: Dimension, value: string) => go({ dim, value, by: undefined })
  const shortcuts: Shortcuts = {
    may,
    why,
    block: (ip) => setBlocking(ip),
    limit: (dim, value, label) => {
      const c = conditionFor(dim, value)
      if (!c) return
      setLimiting({
        id: '',
        name: `Rate limit ${label}`.slice(0, 160),
        active: true,
        conditionGroup: [{ conditions: [c] }],
        action: { mitigate: { action: 'rate_limit', rateLimit: { algo: 'fixed_window', window: 60, limit: 100, keys: ['ip'], action: 'rate_limit' } } },
      })
    },
  }

  return (
    <>
      <FirewallTabHeader
        actions={
          <>
            <Select value={search.show ?? 'all'} onValueChange={(v) => go({ show: v === 'all' ? undefined : (v as TrafficSearch['show']) })}>
              <SelectTrigger className="w-48" aria-label="Which requests to count">
                <SelectValue>{SHOW_LABEL(search.show)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All requests</SelectItem>
                <SelectItem value="acted">Blocked only</SelectItem>
                <SelectSeparator />
                {TRAFFIC_ACTIONS.map((a) => (
                  <SelectItem key={a} value={a}>
                    <Lamp action={a} />
                    {ACTION_META[a].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <RangePicker value={range} onChange={(r) => go({ range: r })} />
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-2">
        {DIMENSION_KEYS.map((dim) => (
          <TopPanel key={dim} project={project} range={range} dim={dim} actions={actions} config={config} onOpen={(v) => open(dim, v)} shortcuts={shortcuts} />
        ))}
      </div>

      {/* Out of the way while a shortcut's dialog is open, and back after it. */}
      {search.dim && search.value !== undefined && !limiting && !blocking && (
        <Inspect
          project={project}
          range={range}
          dim={search.dim}
          value={search.value}
          by={search.by ?? (search.dim === 'ip' ? 'path' : 'ip')}
          config={config}
          shortcuts={shortcuts}
          onBy={(by) => go({ by })}
          onOpen={open}
          onClose={() => go({ dim: undefined, value: undefined, by: undefined })}
        />
      )}

      {limiting && <RuleEditor project={project} rule={null} initial={limiting} config={config} onClose={() => setLimiting(null)} />}
      {blocking && <BlockDialog project={project} ip={blocking} onClose={() => setBlocking(null)} />}
    </>
  )
}

type Shortcuts = { may: boolean; why: string; block: (ip: string) => void; limit: (dim: Dimension, value: string, label: string) => void }

function TopPanel({
  project,
  range,
  dim,
  actions,
  config,
  onOpen,
  shortcuts,
}: {
  project: string
  range: FwRange
  dim: Dimension
  actions?: TrafficAction[]
  config?: FwConfig
  onOpen: (value: string) => void
  shortcuts: Shortcuts
}) {
  const top = useQuery(q.firewallTop(project, range, dim, actions))
  const rows = top.data?.rows ?? []
  return (
    <Panel className="flex h-full min-w-0 flex-col overflow-hidden">
      <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b px-5">
        <h2 className="title">{DIMENSIONS[dim].plural}</h2>
        <span className="tnum flex items-center gap-2 text-xs text-muted-foreground">
          {top.isFetching && top.data && <Loader2 className="size-3.5 animate-spin" />}
          {top.data ? `${compact(top.data.total)} requests` : ''}
        </span>
      </div>
      {top.isError ? (
        <Unavailable error={top.error} compact />
      ) : !top.data ? (
        <TopRowsSkeleton />
      ) : rows.length === 0 ? (
        <p className="flex flex-1 items-center justify-center px-5 py-8 text-center text-sm text-muted-foreground">No requests in this window.</p>
      ) : (
        <TopRows dim={dim} rows={rows} config={config} onOpen={onOpen} blocked={!actions} tone={actions ? 'var(--error)' : undefined} menu={(r) => <RowMenu dim={dim} row={r} config={config} shortcuts={shortcuts} onOpen={() => onOpen(r.value)} />} />
      )}
    </Panel>
  )
}

function RowMenu({ dim, row, config, shortcuts, onOpen }: { dim: Dimension; row: TopRow; config?: FwConfig; shortcuts: Shortcuts; onOpen?: () => void }) {
  const label = valueText(dim, row, config)
  const limitable = !!conditionFor(dim, row.value) && !!row.value
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="mr-1 shrink-0 text-muted-foreground opacity-70 group-hover:opacity-100 focus-visible:opacity-100" aria-label={`Actions for ${label}`}>
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {onOpen && (
          <DropdownMenuItem onSelect={onOpen}>
            <Search />
            Look closer
          </DropdownMenuItem>
        )}
        {dim === 'ip' && (
          <DropdownMenuItem disabled={!shortcuts.may} onSelect={() => shortcuts.block(row.value)}>
            <Ban />
            Block this address
          </DropdownMenuItem>
        )}
        {limitable && (
          <DropdownMenuItem disabled={!shortcuts.may} onSelect={() => shortcuts.limit(dim, row.value, label)}>
            <Gauge />
            Rate limit…
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => void navigator.clipboard?.writeText(row.value)}>
          <Copy />
          Copy {dim === 'rule' ? 'id' : 'value'}
        </DropdownMenuItem>
        {!shortcuts.may && (dim === 'ip' || limitable) && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{shortcuts.why}</DropdownMenuLabel>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/* ── one value, looked at closely ────────────────────────────── */

function Inspect({
  project,
  range,
  dim,
  value,
  by,
  config,
  shortcuts,
  onBy,
  onOpen,
  onClose,
}: {
  project: string
  range: FwRange
  dim: Dimension
  value: string
  by: Dimension
  config?: FwConfig
  shortcuts: Shortcuts
  onBy: (by: Dimension) => void
  onOpen: (dim: Dimension, value: string) => void
  onClose: () => void
}) {
  const data = useQuery(q.firewallInspect(project, range, dim, value, by))
  const d = data.data
  // The network's name, which only the lists carry.
  const asList = useQuery({ ...q.firewallTop(project, range, 'asn'), enabled: dim === 'asn' })
  const row = { value, label: dim === 'asn' ? asList.data?.rows.find((r) => r.value === value)?.label : undefined }
  const label = valueText(dim, row, config)
  const total = d ? Object.values(d.totals).reduce((a, n) => a + n, 0) : 0
  const series = TRAFFIC_ACTIONS.map((a) => ({ key: a, label: ACTION_META[a].label, color: ACTION_META[a].color }))
  const others = DIMENSION_KEYS.filter((x) => x !== dim)
  const limitable = !!conditionFor(dim, value) && !!value
  const stopped = d ? blockedOf({ actions: d.totals }) : 0

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full gap-0 data-[side=right]:sm:max-w-xl" onOpenAutoFocus={(e) => e.preventDefault()}>
        <SheetHeader className="gap-2 border-b px-6 py-5 pr-14">
          <SheetDescription className="text-xs">
            {DIMENSIONS[dim].label} · {FW_RANGES[range].label}
          </SheetDescription>
          <SheetTitle className="min-w-0 text-base leading-snug font-semibold">
            <ValueLabel dim={dim} row={row} config={config} wrap />
          </SheetTitle>
          <div className="mt-1 flex flex-wrap gap-2">
            <CopyButton text={value} />
            {dim === 'ip' && (
              <Button size="sm" variant="outline" disabled={!shortcuts.may} title={shortcuts.may ? undefined : shortcuts.why} onClick={() => shortcuts.block(value)}>
                <Ban />
                Block
              </Button>
            )}
            {limitable && (
              <Button size="sm" variant="outline" disabled={!shortcuts.may} title={shortcuts.may ? undefined : shortcuts.why} onClick={() => shortcuts.limit(dim, value, label)}>
                <Gauge />
                Rate limit…
              </Button>
            )}
            {dim === 'rule' && (
              <Button size="sm" variant="outline" asChild>
                <Link to="/projects/$project/firewall/blocked" params={{ project }} search={{ range, rule: value }}>
                  See requests
                </Link>
              </Button>
            )}
          </div>
        </SheetHeader>
        <div className="scroll-thin relative min-h-0 flex-1 overflow-y-auto">
          {data.isError ? (
            <Unavailable error={data.error} />
          ) : !d ? (
            <div className="p-6">
              <Bone className="mb-4 w-1/2" />
              <ChartSkeleton height={160} />
            </div>
          ) : (
            <>
              <section className="border-b px-6 py-4">
                <dl className="grid grid-cols-3 gap-4">
                  <Figure label="Requests" value={num(total)} />
                  <Figure label={d.clients === 1 ? 'Address' : 'Addresses'} value={num(d.clients)} />
                  <Figure label="Blocked" value={num(stopped)} tone={stopped ? 'error' : undefined} />
                </dl>
                <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5">
                  {TRAFFIC_ACTIONS.filter((a) => d.totals[a] > 0).map((a) => (
                    <li key={a} className="flex items-center gap-1.5 text-xs text-muted-foreground" title={ACTION_META[a].about}>
                      <Lamp action={a} />
                      {ACTION_META[a].label}
                      <span className="tnum font-medium text-foreground">{compact(d.totals[a])}</span>
                    </li>
                  ))}
                </ul>
                <div className="-mx-2 mt-3">
                  <StackedColumns points={d.buckets.map((b) => ({ t: b.t, values: series.map((s) => b.counts[s.key as TrafficAction]) }))} series={series} bucketMs={d.bucketMs} height={170} />
                </div>
              </section>
              <section className="py-3">
                <div className="mb-1 flex items-center justify-between gap-3 px-6">
                  <h3 className="text-sm font-semibold">Top {inSentence(DIMENSIONS[by].plural)}</h3>
                  <Select value={by} onValueChange={(v) => onBy(v as Dimension)}>
                    <SelectTrigger size="sm" className="w-44" aria-label="Broken down by">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {others.map((x) => (
                        <SelectItem key={x} value={x}>
                          {DIMENSIONS[x].plural}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {d.breakdown.length === 0 ? (
                  <p className="px-6 py-4 text-sm text-muted-foreground">None.</p>
                ) : (
                  <TopRows dim={by} rows={d.breakdown} config={config} onOpen={(v) => onOpen(by, v)} className="px-4" menu={(r: TopRow) => <RowMenu dim={by} row={r} config={config} shortcuts={shortcuts} />} />
                )}
              </section>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: 'error' }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('tnum mt-0.5 text-lg font-semibold', tone === 'error' ? 'text-error' : 'text-foreground')}>{value}</dd>
    </div>
  )
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={() => {
        void navigator.clipboard?.writeText(text)
        setDone(true)
        setTimeout(() => setDone(false), 1500)
      }}
    >
      {done ? <Check /> : <Copy />}
      {done ? 'Copied' : 'Copy'}
    </Button>
  )
}

/* ── the shortcuts ───────────────────────────────────────────── */

function BlockDialog({ project, ip, onClose }: { project: string; ip: string; onClose: () => void }) {
  const navigate = useNavigate()
  const { stage } = useFirewallChange(project)
  const [notes, setNotes] = useState('Blocked from Traffic')
  return (
    <ConfirmDialog
      title={`Block ${ip}`}
      description={
        <>
          An IP block that denies <span className="font-mono">{ip}</span> on every host of this project, before your rules. It’s staged: nothing changes until you publish it.
        </>
      }
      label="Stage the block"
      busy="Staging…"
      destructive
      onClose={onClose}
      onConfirm={async () => {
        const r = await stage([{ action: 'ip.insert', value: { hostname: '*', ip, action: 'deny', notes: notes.trim() } }], `${ip} wasn’t blocked`)
        if (!r) return false
        stagedToast(`${ip} will be blocked`, project, (o) => void navigate(o))
      }}
    >
      <Field label="Note">
        <Input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder="Why it’s blocked" />
      </Field>
    </ConfirmDialog>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

/** A name lowercased to sit in a sentence, keeping acronyms (IP, JA4) as they are. */
function inSentence(name: string) {
  return /^[A-Z0-9]{2}/.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1)
}
