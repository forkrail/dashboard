/*
 * What a project's Firewall section shares across its tabs: the tabs
 * themselves (the window chosen on one carries to the others), the window
 * picker, each action's lamp, attack mode's button and dialog, the ⓘ that
 * holds an explanation, and the hook every change goes through. The section's
 * pages are firewall-overview.tsx, -traffic.tsx, -blocked.tsx, -ddos.tsx and
 * -settings.tsx; what they read is lib/firewall.ts.
 */

import { useState, type ReactNode } from 'react'
import { Link, useHydrated } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, Info, Loader2, ShieldAlert, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'

import { askFirewall, q } from '#/lib/api'
import { ACTION_META, FW_RANGES, type FwChange, type FwRange, type FwStaged, type Mitigations, type TrafficAction, untilSeconds } from '#/lib/firewall'
import { dateTime, until, useNow } from '#/lib/format'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip'
import type { FirewallOp } from '#/server/control'
import { Segmented, Tag } from './common'
import { failed } from './staged'

export const FIREWALL_DESCRIPTION = 'Every request is checked here before it reaches your deployment.'

const TABS = [
  { to: '/projects/$project/firewall', label: 'Overview', exact: true },
  { to: '/projects/$project/firewall/traffic', label: 'Traffic', exact: false },
  { to: '/projects/$project/firewall/blocked', label: 'Blocked', exact: false },
  { to: '/projects/$project/firewall/ddos', label: 'DDoS', exact: false },
  { to: '/projects/$project/firewall/settings', label: 'Rule Settings', exact: false },
] as const

/** The section's tabs, as links that keep the chosen window. */
export function FirewallTabs({ project, range, pending }: { project: string; range?: FwRange; pending?: number }) {
  const hydrated = useHydrated()
  return (
    <nav aria-label="Firewall" className="scroll-thin -mx-1 mb-7 flex gap-1 overflow-x-auto border-b px-1">
      {TABS.map((t) => (
        <Link
          key={t.to}
          to={t.to}
          params={{ project }}
          search={range ? { range } : {}}
          activeOptions={{ exact: t.exact, includeSearch: false }}
          className={cn(
            'relative -mb-px inline-flex h-10 shrink-0 items-center gap-1.5 rounded-t-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
            'after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-signal after:opacity-0 after:transition-opacity',
            'data-[status=active]:text-foreground data-[status=active]:after:opacity-100',
          )}
        >
          {t.label}
          {t.to === '/projects/$project/firewall/settings' && hydrated && pending ? (
            <span className="tnum inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-warning-soft px-1 text-2xs font-semibold text-warning" title={`${pending} unpublished`}>
              {pending}
            </span>
          ) : null}
        </Link>
      ))}
    </nav>
  )
}

/** A tab's own heading: what it shows, and its controls. */
export function FirewallTabHeader({ title, description, actions }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        {title && <h2 className="title text-base">{title}</h2>}
        {description && <p className={cn('max-w-xl text-sm text-muted-foreground', title && 'mt-1')}>{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function RangePicker({ value, onChange }: { value: FwRange; onChange: (r: FwRange) => void }) {
  return (
    <Segmented
      label="Time window"
      value={value}
      onChange={onChange}
      options={(Object.keys(FW_RANGES) as FwRange[]).map((r) => ({ value: r, label: FW_RANGES[r].short, title: FW_RANGES[r].label }))}
    />
  )
}

/** An action's lamp: a dot in its colour. */
export function Lamp({ action, className }: { action: TrafficAction; className?: string }) {
  return <span aria-hidden className={cn('inline-block size-2 shrink-0 rounded-full', className)} style={{ background: ACTION_META[action].color }} />
}

/** An action as a small label, its lamp first. */
export function ActionTag({ action, suffix, className }: { action: TrafficAction; suffix?: ReactNode; className?: string }) {
  return (
    <Tag className={cn('gap-1.5', className)} title={ACTION_META[action].about}>
      <Lamp action={action} />
      {ACTION_META[action].label}
      {suffix}
    </Tag>
  )
}

/** What a rule or IP block does, as a label: its lamp, then the verb ("Deny", "Rate limit"). */
export function DoesTag({ action, label, suffix, className }: { action: TrafficAction; label: string; suffix?: ReactNode; className?: string }) {
  return (
    <Tag className={cn('gap-1.5', className)}>
      <Lamp action={action} />
      {label}
      {suffix}
    </Tag>
  )
}

/** A panel's message when its data can't be read: what's wrong, said once. */
export function Unavailable({ error, className, compact }: { error: unknown; className?: string; compact?: boolean }) {
  return (
    <p className={cn('flex items-start gap-2 text-sm text-muted-foreground', compact ? 'px-4 py-5' : 'px-5 py-8', className)}>
      <CircleAlert className="mt-0.5 size-4 shrink-0 text-subtle" />
      <span>
        <span className="font-medium text-foreground">Unavailable. </span>
        {error instanceof Error ? error.message : String(error)}
      </span>
    </p>
  )
}

/**
 * Stage changes to the firewall, then read it again. Resolves to the staged
 * version, or to null after toasting why it was refused (unless `quiet`,
 * when the caller shows the refusal itself and gets it as an error).
 */
export function useFirewallChange(project: string) {
  const client = useQueryClient()
  async function ask<T>(request: FirewallOp, failure: string, opts: { quiet?: boolean } = {}): Promise<T | null> {
    try {
      const result = await askFirewall<T>(project, request)
      await client.invalidateQueries({ queryKey: ['firewall', project] })
      return result
    } catch (e) {
      if (opts.quiet) throw e
      failed(failure, e)
      return null
    }
  }
  return {
    ask,
    /** One or more changes, staged as one version. */
    stage: (changes: { action: string; id?: string; value?: unknown }[], failure: string, opts?: { quiet?: boolean }) => ask<FwStaged>({ op: 'change', changes }, failure, opts),
  }
}

/** Toast that a change is staged, with the way to publish it. */
export function stagedToast(title: string, project: string, navigate: (o: { to: '/projects/$project/firewall/settings'; params: { project: string } }) => void) {
  toast.success(title, {
    description: 'Staged: nothing changes for visitors until it’s published.',
    action: { label: 'Review', onClick: () => navigate({ to: '/projects/$project/firewall/settings', params: { project } }) },
  })
}

/** "3 unpublished changes". */
export const pendingText = (n: number) => `${n} unpublished change${n === 1 ? '' : 's'}`

/** A change in a few words: "Added rule Login attempts". */
export function changeText(c: FwChange) {
  const what = c.kind === 'rule' ? 'rule' : c.kind === 'ip' ? 'IP block' : c.kind === 'list' ? 'list' : c.kind === 'group' ? 'group' : 'custom rules'
  switch (c.change) {
    case 'on':
      return 'Turned custom rules on'
    case 'off':
      return 'Turned custom rules off'
    case 'moved':
      return `Moved rule ${c.label} from ${c.from} to ${c.to}`
    default:
      return `${c.change[0].toUpperCase()}${c.change.slice(1)} ${what} ${(c.label ?? c.id ?? '').replace(/ on \*$/, ' on every host')}`.trim()
  }
}

/* ── attack mode ─────────────────────────────────────────────── */

const LENGTHS = [
  { value: '1h', label: '1 hour' },
  { value: '6h', label: '6 hours' },
  { value: '24h', label: '24 hours' },
] as const
type Length = (typeof LENGTHS)[number]['value']

/** Attack mode's state: on, and until when. */
export function useAttackMode(project: string) {
  // The loader's query streams behind the page: the browser can have it before it hydrates what
  // the server drew without it.
  const hydrated = useHydrated()
  const query = useQuery(q.firewallMitigations(project))
  const now = useNow(query.data?.now ?? 0, 30_000)
  const end = untilSeconds(query.data?.attack_mode_until)
  const on = !!query.data?.attack_mode && !!end && end > now
  return { ...query, data: hydrated ? query.data : undefined, now, end: hydrated && on ? end : null, on: hydrated && on }
}

/** On the page header: attack mode's state, and the way to turn it on or off. */
export function AttackModeButton({ project }: { project: string }) {
  const { data, on, end, now } = useAttackMode(project)
  const [open, setOpen] = useState(false)
  if (!data) return null
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className={cn(on && 'border-warning/40 bg-warning-soft text-warning hover:bg-warning-soft hover:text-warning')}
        onClick={() => setOpen(true)}
        title={on && end ? `On until ${dateTime(end)}` : 'Challenge every visitor while you’re under attack'}
      >
        {on ? <ShieldAlert /> : <ShieldCheck />}
        Attack mode
        <span className={cn('font-normal', on ? 'text-warning' : 'text-muted-foreground')}>{on && end ? until(end, now).replace(/^in /, '') + ' left' : 'Off'}</span>
      </Button>
      {open && <AttackModeDialog project={project} onClose={() => setOpen(false)} />}
    </>
  )
}

/** Turn attack mode on for a while, or off. */
export function AttackModeDialog({ project, onClose }: { project: string; onClose: () => void }) {
  const { data, on, end, now } = useAttackMode(project)
  const role = useRole()
  const may = changesProjects(role)
  const client = useQueryClient()
  const [length, setLength] = useState<Length>('1h')
  const [busy, setBusy] = useState<'on' | 'off' | null>(null)

  const turn = async (request: FirewallOp, which: 'on' | 'off') => {
    setBusy(which)
    try {
      const m = await askFirewall<Mitigations>(project, request)
      client.setQueryData(q.firewallMitigations(project).queryKey, { ...m, now: Date.now() })
      void client.invalidateQueries({ queryKey: ['firewall-traffic', project] })
      toast.success(m.attack_mode ? 'Attack mode is on' : 'Attack mode is off', {
        description: m.attack_mode ? `Until ${dateTime((m.attack_mode_until ?? 0) * 1000)}.` : undefined,
      })
      onClose()
    } catch (e) {
      failed(which === 'off' ? 'Attack mode wasn’t turned off' : 'Attack mode wasn’t turned on', e)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {on ? <ShieldAlert className="size-5 text-warning" /> : <ShieldCheck className="size-5 text-muted-foreground" />}
            Attack mode
            <Tag tone={on ? 'warning' : 'plain'} className="ml-1">
              {on ? 'On' : 'Off'}
            </Tag>
          </DialogTitle>
          <DialogDescription>Every visitor solves a browser challenge before reaching this project.</DialogDescription>
        </DialogHeader>

        {on && end && (
          <p className="rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-sm">
            On until <span className="font-medium">{dateTime(end)}</span> <span className="text-muted-foreground">({until(end, now).replace(/^in /, '')} left{data?.changed_by ? `, by ${data.changed_by}` : ''})</span>
          </p>
        )}

        {may ? (
          <div className="grid gap-2">
            <p className="text-xs font-medium text-muted-foreground">{on ? 'Keep it on, from now, for' : 'Turn on for'}</p>
            <Segmented label="How long" value={length} onChange={setLength} options={LENGTHS.map((l) => ({ value: l.value, label: l.label }))} className="w-full [&>*]:flex-1" />
          </div>
        ) : (
          role && <p className="text-sm text-muted-foreground">{membersOnly(role, 'turning attack mode on or off')}</p>
        )}

        <ul className="grid gap-1.5 text-xs text-muted-foreground">
          <li className="flex gap-2">
            <CircleAlert className="mt-px size-3.5 shrink-0 text-warning" />
            API clients and scripts can’t solve it: they get the challenge page instead of an answer.
          </li>
          <li className="flex gap-2">
            <ShieldCheck className="mt-px size-3.5 shrink-0 text-success" />
            Crons, verified search crawlers, Stripe and GitHub webhooks and system bypasses still get through.
          </li>
        </ul>

        <DialogFooter className="gap-2">
          {on && may && (
            <Button variant="ghost" className="text-error hover:text-error sm:mr-auto" disabled={!!busy} onClick={() => void turn({ op: 'attack_mode', off: true }, 'off')}>
              {busy === 'off' && <Loader2 className="animate-spin" />}
              Turn off
            </Button>
          )}
          <Button variant="outline" onClick={onClose} disabled={!!busy}>
            {may ? 'Cancel' : 'Close'}
          </Button>
          {may && (
            <Button disabled={!!busy || !data} onClick={() => void turn({ op: 'attack_mode', duration: length }, 'on')}>
              {busy === 'on' && <Loader2 className="animate-spin" />}
              {on ? `Keep on for ${LENGTHS.find((l) => l.value === length)!.label}` : `Turn on for ${LENGTHS.find((l) => l.value === length)!.label}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** A small ⓘ that says more on hover: the explanation a heading would otherwise carry. */
export function InfoTip({ children, className, label = 'More about this' }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label} className={cn('inline-flex size-5 shrink-0 items-center justify-center rounded-full text-subtle transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', className)}>
          <Info className="size-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent className="block max-w-72 text-left leading-relaxed">{children}</TooltipContent>
    </Tooltip>
  )
}
