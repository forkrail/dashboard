/*
 * The Firewall section's DDoS tab: the routers' own limits on each address.
 * A project has the install's (an owner changes those here, or pauses them
 * from the CLI) until a member gives it its own, counted for it alone, for a
 * busy API say. The limits, this project's system bypasses (both apply at
 * once), what the limits refused over the window on every router (an address
 * is counted across all projects), the addresses refused most, and the
 * minutes a router warned of an attack.
 */

import { useState, type ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BellOff, Cable, CircleAlert, Loader2, Plus, ShieldCheck, ShieldOff, Siren, SlidersHorizontal, Timer, Trash2, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'

import { askFirewall, q } from '#/lib/api'
import { type FwRange, type Mitigations, SHIELD_RANGES, type ShieldLimits, type SystemBypass, untilSeconds } from '#/lib/firewall'
import { ago, compact, dateTime, day, hourMin, num, until, useNow } from '#/lib/format'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { Input } from '#/components/ui/input'
import { Legend, StackedColumns } from './charts'
import { Panel, Segmented, Stat, Tag } from './common'
import { InfoTip, RangePicker, Unavailable, useAttackMode } from './firewall-section'
import { Bone, ChartSkeleton, StatsSkeleton } from './skeletons'
import { ConfirmDialog, failed } from './staged'
import { DdosNote } from './firewall-ddos-note'

const SERIES = [
  { key: 'requests', label: 'Requests', color: 'var(--error)' },
  { key: 'connections', label: 'Connections', color: 'var(--tint-rose)' },
]

export function FirewallDdos({ project, range }: { project: string; range: FwRange }) {
  const navigate = useNavigate()
  const shield = useQuery(q.firewallShield(range))
  const d = shield.data
  const now = useNow(d?.now ?? 0, 30_000)
  const setRange = (r: FwRange) => void navigate({ to: '/projects/$project/firewall/ddos', params: { project }, search: { range: r }, replace: true, resetScroll: false })

  return (
    <>
      <DdosNote />

      <Limits project={project} />

      <SystemBypasses project={project} />

      <Panel className="mt-6 overflow-hidden">
        <Heading
          title="Refused"
          tag="All projects"
          tip="The limits count each address across every project on this install, so these figures are the routers’ own, not this project’s alone."
          actions={
            <div className="flex items-center gap-2">
              {shield.isFetching && d && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
              <RangePicker value={range} onChange={setRange} />
            </div>
          }
        />
        {shield.isError ? (
          <Unavailable error={shield.error} />
        ) : !d ? (
          <div className="p-5">
            <StatsSkeleton />
            <ChartSkeleton height={180} className="mt-6" />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-x-6 gap-y-5 p-5 sm:grid-cols-4">
              <Stat label="Requests refused" value={compact(d.totals.requests)} />
              <Stat label="Connections refused" value={compact(d.totals.connections)} />
              <Stat label="Addresses blocked" value={num(d.totals.blocks)} />
              <Stat label="Attack alerts" value={num(d.episodes.length)} tone={d.episodes.length ? 'error' : undefined} />
            </div>
            <div className="border-t px-3 pt-3 pb-2">
              <div className="mb-1 flex justify-end px-2">
                <Legend series={SERIES} />
              </div>
              <StackedColumns points={d.buckets.map((b) => ({ t: b.t, values: [b.requests, b.connections] }))} series={SERIES} bucketMs={d.bucketMs} height={190} unit="refused" />
            </div>
          </>
        )}
      </Panel>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
        <Panel className="flex h-full min-w-0 flex-col overflow-hidden">
          <Heading title="Top refused addresses" tip="An IPv6 address counts by its /64. Hover a row for when it was first and last seen." />
          {shield.isError ? (
            <Unavailable error={shield.error} compact />
          ) : !d ? (
            <div className="divide-y">
              {Array.from({ length: 5 }, (_, i) => (
                <div key={i} className="flex items-center gap-4 px-5 py-3.5">
                  <Bone className="w-32" />
                  <Bone className="ml-auto w-16" />
                </div>
              ))}
            </div>
          ) : d.addresses.length === 0 ? (
            <EmptyState icon={ShieldCheck}>No address went over a limit</EmptyState>
          ) : (
            <>
              <div className="hidden grid-cols-[minmax(0,1fr)_80px_96px_60px_minmax(0,140px)] gap-x-4 border-b px-5 py-2 text-xs font-medium text-muted-foreground sm:grid">
                <span>Address</span>
                <span className="text-right">Requests</span>
                <span className="text-right">Connections</span>
                <span className="text-right">Blocks</span>
                <span>Status</span>
              </div>
              <ol>
                {d.addresses.slice(0, 10).map((a) => (
                  <li
                    key={a.ip}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b px-5 py-2.5 text-sm last:border-0 sm:grid-cols-[minmax(0,1fr)_80px_96px_60px_minmax(0,140px)]"
                    title={`First seen ${dateTime(a.first)}, last ${dateTime(a.last)}${a.regions.length ? `, on ${a.regions.join(' and ')}` : ''}`}
                  >
                    <span className="truncate font-mono text-xs text-foreground">{a.ip}</span>
                    <span className="tnum text-right text-xs sm:text-sm">
                      {compact(a.requests)}
                      <span className="text-subtle sm:hidden"> req, {compact(a.connections)} conn</span>
                    </span>
                    <span className="tnum hidden text-right sm:block">{compact(a.connections)}</span>
                    <span className="tnum hidden text-right sm:block">{a.blocks || '–'}</span>
                    <span className="col-span-2 sm:col-span-1">
                      {a.blockedUntil && a.blockedUntil > now ? (
                        <Tag tone="error" title={`Until ${dateTime(a.blockedUntil)}`}>
                          <Timer />
                          Blocked, {until(a.blockedUntil, now).replace(/^in /, '')} left
                        </Tag>
                      ) : (
                        <span className="text-xs text-muted-foreground">Seen {ago(a.last, now)}</span>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            </>
          )}
        </Panel>
        <Episodes episodes={d?.episodes} error={shield.isError ? shield.error : null} now={now} />
      </div>

    </>
  )
}

/** A panel's title, with a word beside it and the rest behind ⓘ. */
function Heading({ title, tag, tip, actions }: { title: string; tag?: string; tip?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-5 py-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <h2 className="title">{title}</h2>
        {tag && <Tag className="h-5 px-1.5 text-2xs">{tag}</Tag>}
        {tip && <InfoTip>{tip}</InfoTip>}
      </div>
      {actions}
    </div>
  )
}

function EmptyState({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 px-5 py-10 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon className="size-5" />
      </span>
      <p className="text-sm text-muted-foreground">{children}</p>
    </div>
  )
}

/**
 * The routers' limits for this project: whether they're on, the numbers in force, and the way to
 * change them: the project's own for a member, the install's (every project without its own) for
 * an owner. A control function from before projects had their own answers the install's alone.
 */
function Limits({ project }: { project: string }) {
  const { data, now } = useAttackMode(project)
  const role = useRole()
  const [editing, setEditing] = useState<'project' | 'install' | null>(null)
  const pausedUntil = untilSeconds(data?.paused_until)
  const paused = !!data?.paused && (!pausedUntil || pausedUntil > now)
  // A control function from before the limits were editable doesn't say: they're the defaults then.
  const l = data ? (data.limits ?? OLD_DEFAULTS) : undefined
  const editable = !!data?.limits
  const own = !!l?.project
  const changed = (k: 'connections' | 'requests' | 'block_s') => !!l && l[k] !== l.defaults[k]
  // The install's own, which a project's `defaults` are: what an owner changes for every project.
  const install: ShieldLimits | undefined = l && own ? { ...l, ...l.defaults, project: undefined, max: undefined, custom: false } : l
  const tiles: { key: string; icon: LucideIcon; tone?: 'success' | 'warning'; figure: string; label: string; custom?: boolean; tip: string }[] = [
    {
      key: 'state',
      icon: paused ? ShieldOff : ShieldCheck,
      tone: paused ? 'warning' : 'success',
      figure: paused ? 'Paused' : 'Active',
      label: paused && pausedUntil ? `Until ${hourMin(pausedUntil)} UTC` : 'Always on, every project',
      tip: own
        ? 'Every router runs these limits in front of every project. A project with its own counts each address for itself; the others share the install’s.'
        : 'Every router runs these limits in front of every project, counting each address across all of them. Below them, the accelerator brings AWS Shield Standard against network floods.',
    },
    {
      key: 'connections',
      icon: Cable,
      figure: l ? num(l.connections) : '…',
      label: 'open connections per address',
      custom: changed('connections'),
      tip: 'More connections from one address are closed as they arrive, before the TLS handshake.',
    },
    {
      key: 'requests',
      icon: Siren,
      figure: l ? num(l.requests) : '…',
      label: l ? `requests per ${l.window_s} s per address, then blocked ${blockText(l.block_s)}` : 'requests per 10 s per address',
      custom: changed('requests') || changed('block_s'),
      tip: own && l?.custom ? 'Past that, the address is blocked from this project: its requests here get 429. Other projects keep answering it.' : 'Past that, the address is blocked on every project: new connections are closed, and requests on open ones get 429.',
    },
  ]
  return (
    <Panel className="overflow-hidden">
      <div className="grid sm:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.key} className="flex items-center gap-4 border-b px-5 py-4 last:border-0 sm:border-r sm:border-b-0 sm:last:border-r-0">
            <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl', t.tone === 'success' ? 'bg-success-soft text-success' : t.tone === 'warning' ? 'bg-warning-soft text-warning' : 'bg-muted text-muted-foreground')}>
              <t.icon className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2">
                <span className={cn('display text-2xl leading-none', t.tone === 'success' ? 'text-success' : t.tone === 'warning' ? 'text-warning' : 'text-foreground')}>{t.figure}</span>
                {t.custom && <Tag className="h-5 px-1.5 text-2xs">Custom</Tag>}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">{t.label}</p>
            </div>
            <InfoTip>{t.tip}</InfoTip>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t bg-muted/30 px-5 py-2.5">
        <p className="text-xs text-muted-foreground">{limitsWords(l)}</p>
        <div className="flex flex-wrap items-center gap-2">
          {own && role === 'Owner' && (
            <Button size="sm" variant="ghost" onClick={() => setEditing('install')}>
              Install’s limits
            </Button>
          )}
          {own ? (
            changesProjects(role) ? (
              <Button size="sm" variant="outline" onClick={() => setEditing('project')}>
                <SlidersHorizontal />
                Edit limits
              </Button>
            ) : (
              role && <p className="text-xs text-subtle">{membersOnly(role, 'changing these limits')}</p>
            )
          ) : role === 'Owner' ? (
            <Button size="sm" variant="outline" disabled={!editable} title={editable || !data ? undefined : 'Needs the control function’s next release'} onClick={() => setEditing('install')}>
              <SlidersHorizontal />
              Edit limits
            </Button>
          ) : (
            role && <p className="text-xs text-subtle">An owner of the team can change them.</p>
          )}
        </div>
      </div>
      {editing === 'project' && l && <LimitsDialog project={project} limits={l} onClose={() => setEditing(null)} />}
      {editing === 'install' && install && <LimitsDialog project={project} limits={install} install onClose={() => setEditing(null)} />}
    </Panel>
  )
}

const OLD_DEFAULTS: ShieldLimits = { connections: 256, requests: 5_000, window_s: 10, block_s: 600, defaults: { connections: 256, requests: 5_000, block_s: 600 }, custom: false }

/** Under the limits: whose they are. */
function limitsWords(l: ShieldLimits | undefined) {
  if (l?.project) return l.custom ? 'This project’s own, counted for it alone.' : 'The install’s, as every project has until it sets its own.'
  return l?.custom ? 'Set for this install, every project.' : 'The defaults, for every project on this install.'
}

const blockText = (s: number) => (s % 3600 === 0 ? `${s / 3600} h` : s % 60 === 0 ? `${s / 60} min` : `${s} s`)

/**
 * Change a project's own limits (`limits.project`: up to `limits.max`; a reset gives it the
 * install's again), or with `install` the install's, or put them back to the defaults.
 */
function LimitsDialog({ project, limits, install, onClose }: { project: string; limits: ShieldLimits; install?: boolean; onClose: () => void }) {
  const client = useQueryClient()
  const [connections, setConnections] = useState(String(limits.connections))
  const [requests, setRequests] = useState(String(limits.requests))
  const [minutes, setMinutes] = useState(String(limits.block_s / 60))
  const [busy, setBusy] = useState<'save' | 'reset' | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const d = limits.defaults
  const n = (v: string) => (v.trim() === '' ? NaN : Number(v))
  const values = { connections: n(connections), requests: n(requests), block_s: Math.round(n(minutes) * 60) }
  const own = !!limits.project
  // A project's own limits go up to the most a project may set (`limits.max`).
  const ranges = { ...SHIELD_RANGES, ...(limits.max ? { connections: [SHIELD_RANGES.connections[0], limits.max.connections] as const, requests: [SHIELD_RANGES.requests[0], limits.max.requests] as const } : {}) }
  const bad = (Object.keys(values) as (keyof typeof values)[]).find((k) => !Number.isInteger(values[k]) || values[k] < ranges[k][0] || values[k] > ranges[k][1])
  const lowered = values.connections < limits.connections || values.requests < limits.requests

  const save = async (reset: boolean) => {
    setBusy(reset ? 'reset' : 'save')
    setRefusal(null)
    try {
      const r = await askFirewall<{ limits: ShieldLimits }>(project, reset ? { op: 'limits', reset: true } : { op: 'limits', reset: true, ...values }, install)
      // The install's answer is the install's view: the project's is asked again.
      if (!install) client.setQueryData(q.firewallMitigations(project).queryKey, (old: (Mitigations & { now: number }) | undefined) => (old ? { ...old, limits: r.limits } : old))
      void client.invalidateQueries({ queryKey: q.firewallMitigations(project).queryKey })
      toast.success(reset ? (own ? 'This project has the install’s limits again' : 'Limits back to the defaults') : 'Limits saved', { description: 'Every router has them within a second.' })
      onClose()
    } catch (e) {
      setRefusal(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const field = (label: string, value: string, set: (v: string) => void, unit: string, def: string, range: string) => (
    <label className="grid gap-1.5">
      <span className="flex items-baseline justify-between gap-3 text-sm font-medium">
        {label}
        <span className="text-xs font-normal text-subtle">
          {own ? 'Install’s' : 'Default'} {def}
        </span>
      </span>
      <span className="flex items-center gap-2">
        <Input value={value} onChange={(e) => (set(e.target.value), setRefusal(null))} inputMode="numeric" className="tnum w-36" />
        <span className="text-sm text-muted-foreground">{unit}</span>
      </span>
      <span className="text-xs text-subtle">{range}</span>
    </label>
  )

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{own ? 'This project’s DDoS limits' : 'DDoS limits'}</DialogTitle>
          <DialogDescription>{own ? 'Per address, for this project alone. Saved limits apply at once on every router.' : 'Per address, counted over every project on this install. Saved limits apply at once on every router.'}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          {field('Open connections', connections, setConnections, 'per address', num(d.connections), `${num(ranges.connections[0])} to ${num(ranges.connections[1])}`)}
          {field('Requests', requests, setRequests, 'per address in 10 s', num(d.requests), `${num(ranges.requests[0])} to ${num(ranges.requests[1])}`)}
          {field('Then blocked for', minutes, setMinutes, 'minutes', String(d.block_s / 60), '1 to 1,440')}
        </div>
        {lowered && !bad && (
          <p className="flex gap-2 rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-xs">
            <CircleAlert className="mt-px size-3.5 shrink-0 text-warning" />
            Lower limits can block real visitors who share an address, such as an office or a mobile carrier.
          </p>
        )}
        {refusal && <p className="text-xs text-error">{refusal}</p>}
        <DialogFooter className="gap-2">
          {limits.custom && (
            <Button variant="ghost" className="sm:mr-auto" disabled={!!busy} onClick={() => void save(true)}>
              {busy === 'reset' && <Loader2 className="animate-spin" />}
              {own ? 'Use the install’s' : 'Reset to defaults'}
            </Button>
          )}
          <Button variant="outline" onClick={onClose} disabled={!!busy}>
            Cancel
          </Button>
          <Button disabled={!!busy || !!bad} onClick={() => void save(false)}>
            {busy === 'save' && <Loader2 className="animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Episodes({ episodes, error, now }: { episodes?: { time: number; region: string; router: string; refused: number; blocks: number; addresses: number }[]; error: unknown; now: number }) {
  return (
    <Panel className="flex h-full min-w-0 flex-col overflow-hidden">
      <Heading title="Attack alerts" tip="A router’s minute with over 10,000 refused, or an address newly blocked." />
      {error ? (
        <Unavailable error={error} compact />
      ) : !episodes ? (
        <div className="grid gap-3 p-5">
          <Bone className="w-2/3" />
          <Bone className="w-1/2" />
        </div>
      ) : episodes.length === 0 ? (
        <EmptyState icon={BellOff}>No alerts</EmptyState>
      ) : (
        <ol className="divide-y">
          {episodes.slice(0, 8).map((e) => (
            <li key={`${e.time}-${e.router}`} className="flex items-start gap-3 px-5 py-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-error-soft text-error">
                <Siren className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                  <span className="tnum font-medium">
                    {day(e.time)}, {hourMin(e.time)} UTC
                  </span>
                  <span className="text-xs text-subtle">{ago(e.time, now)}</span>
                </p>
                <p className="tnum text-xs text-muted-foreground">
                  {compact(e.refused)} refused, {num(e.addresses)} {e.addresses === 1 ? 'address' : 'addresses'}
                  {e.blocks ? `, ${num(e.blocks)} blocked` : ''} · {e.region}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  )
}

/* ── system bypasses ─────────────────────────────────────────── */

function SystemBypasses({ project }: { project: string }) {
  const { data, isError, error } = useAttackMode(project)
  const summary = useQuery(q.project(project))
  const client = useQueryClient()
  const role = useRole()
  const may = changesProjects(role)
  const now = useNow(data?.now ?? 0, 60_000)
  const [source, setSource] = useState('')
  const [scope, setScope] = useState<'all' | 'one'>('all')
  const [domain, setDomain] = useState('')
  const [note, setNote] = useState('')
  const [adding, setAdding] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [removing, setRemoving] = useState<SystemBypass | null>(null)

  // The project's own hosts, to choose from: its custom domains and its name on the install's domain.
  const hosts = (() => {
    const out = new Set(summary.data?.project.domains ?? [])
    const url = summary.data?.deployments.find((d) => d.current)?.url ?? summary.data?.deployments[0]?.url
    const base = url?.replace(/^https?:\/\//, '').split('/')[0].split('.').slice(1).join('.')
    if (base) out.add(`${project}.${base}`)
    return [...out]
  })()

  const save = (m: Mitigations) => client.setQueryData(q.firewallMitigations(project).queryKey, { ...m, now: Date.now() })
  const add = async () => {
    setAdding(true)
    setRefusal(null)
    try {
      save(await askFirewall<Mitigations>(project, { op: 'system_bypass_add', source_ip: source.trim(), domain: scope === 'all' ? '*' : domain.trim(), note: note.trim() }))
      toast.success(`${source.trim()} is left alone`, { description: 'The routers’ limits skip it from now on. Your rules and IP blocks still apply.' })
      setSource('')
      setDomain('')
      setNote('')
    } catch (e) {
      setRefusal(e instanceof Error ? e.message : String(e))
    } finally {
      setAdding(false)
    }
  }

  const list = data?.system_bypass ?? []
  return (
    <Panel className="mt-6 overflow-hidden">
      <Heading
        title="System bypasses"
        tip="Addresses the limits above never block on this project: a partner’s servers, your own load tests, an uptime monitor. They apply at once. Your own rules and IP blocks still apply to them."
      />
      {isError ? (
        <Unavailable error={error} compact />
      ) : !data ? (
        <div className="grid gap-3 p-5">
          <Bone className="w-1/2" />
          <Bone className="w-1/3" />
        </div>
      ) : list.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">No bypasses yet.</p>
      ) : (
        <>
          <div className="hidden grid-cols-[minmax(0,180px)_minmax(0,200px)_minmax(0,1fr)_auto] gap-x-4 border-b px-5 py-2 text-xs font-medium text-muted-foreground sm:grid">
            <span>Address</span>
            <span>Host</span>
            <span>Note</span>
            <span className="w-8" />
          </div>
          <ul className="divide-y">
            {list.map((b) => (
              <li key={b.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-3 sm:grid-cols-[minmax(0,180px)_minmax(0,200px)_minmax(0,1fr)_auto]">
                <span className="truncate font-mono text-xs font-medium text-foreground">{b.source_ip}</span>
                <span className="order-last col-span-2 truncate text-xs text-muted-foreground sm:order-none sm:col-span-1 sm:text-sm">{b.domain === '*' ? 'Every host' : <span className="font-mono text-xs">{b.domain}</span>}</span>
                <span className="hidden min-w-0 sm:block">
                  <span className="block truncate text-sm">{b.note || <span className="text-subtle">No note</span>}</span>
                  <span className="block truncate text-xs text-subtle">
                    {b.added_by ? `Added by ${b.added_by}` : 'Added'}
                    {b.added_at ? ` ${ago(Date.parse(b.added_at), now)}` : ''}
                  </span>
                </span>
                <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-error" disabled={!may} title={may ? 'Remove' : undefined} aria-label={`Remove the bypass for ${b.source_ip}`} onClick={() => setRemoving(b)}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="border-t bg-muted/40 px-5 py-4">
        {may ? (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              if (source.trim() && (scope === 'all' || domain.trim()) && !adding) void add()
            }}
          >
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">Address or range</span>
                <Input value={source} onChange={(e) => {
                    setSource(e.target.value)
                    setRefusal(null)
                  }} placeholder="203.0.113.0/24" className="w-48 font-mono text-xs md:text-xs" spellCheck={false} title="An IPv4 or IPv6 address, or a CIDR range" />
              </label>
              <div className="grid gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">On</span>
                <Segmented
                  label="Which hosts"
                  value={scope}
                  onChange={(v) => {
                    setScope(v)
                    setRefusal(null)
                  }}
                  options={[
                    { value: 'all', label: 'Every host' },
                    { value: 'one', label: 'One domain' },
                  ]}
                />
              </div>
              {scope === 'one' && (
                <label className="grid gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">Domain</span>
                  <Input value={domain} onChange={(e) => {
                      setDomain(e.target.value)
                      setRefusal(null)
                    }} placeholder={hosts[0] ?? 'api.example.com'} list="fw-bypass-hosts" className="w-56 font-mono text-xs md:text-xs" spellCheck={false} />
                  <datalist id="fw-bypass-hosts">
                    {hosts.map((h) => (
                      <option key={h} value={h} />
                    ))}
                  </datalist>
                </label>
              )}
              <label className="grid min-w-40 flex-1 gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">Note</span>
                <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Partner’s servers" maxLength={200} />
              </label>
              <Button type="submit" variant="outline" disabled={!source.trim() || (scope === 'one' && !domain.trim()) || adding}>
                {adding ? <Loader2 className="animate-spin" /> : <Plus />}
                Add
              </Button>
            </div>
            {refusal && <p className="text-xs text-error">{refusal}</p>}
          </form>
        ) : (
          role && <p className="text-xs text-muted-foreground">{membersOnly(role, 'changing system bypasses')}</p>
        )}
      </div>
      {removing && (
        <ConfirmDialog
          title={`Remove the bypass for ${removing.source_ip}`}
          description="The routers’ limits apply to it again at once."
          label="Remove"
          busy="Removing…"
          destructive
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            try {
              save(await askFirewall<Mitigations>(project, { op: 'system_bypass_remove', id: removing.id }))
              toast.success(`${removing.source_ip} is held to the limits again`)
            } catch (e) {
              failed('The bypass wasn’t removed', e)
              return false
            }
          }}
        />
      )}
    </Panel>
  )
}

