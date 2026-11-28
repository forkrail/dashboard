/*
 * Schedules: the requests a project's production deployment gets on a
 * schedule, from `crons` and `schedules` in its config. The list comes from
 * the control function (`fetchSchedules`), each one's last runs from the logs
 * (`fetchScheduleLast`). Run now, turning one or all on and off go through
 * the control function (`schedulesOp`); a run asked for here is waited for,
 * a few seconds at a time, until its request reaches the logs.
 */

import { Suspense, useEffect, useState, type ReactNode } from 'react'
import { Link, useHydrated, useNavigate } from '@tanstack/react-router'
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { ArrowUpRight, CalendarClock, CirclePause, Ellipsis, Globe, KeyRound, Loader2, Logs, Pause, Play, Shuffle, Timer } from 'lucide-react'
import { toast } from 'sonner'

import { askSchedules, q } from '#/lib/api'
import type { ScheduleItem, ScheduleList, ScheduleRun } from '#/lib/data/types'
import { ago, dateTime, localTime, ms, until, useNow, zoneTime } from '#/lib/format'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'
import { PENDING_POLL_MS, notePending, settle, usePending } from '#/lib/schedule-runs'
import { CRONS_EXAMPLE, runFailed, runResult, runSkipped, runTone } from '#/lib/schedules'
import type { ScheduleStarted } from '#/server/control'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import { Switch } from '#/components/ui/switch'
import { Copyable, PageHeader, Panel, Stat, Tag } from './common'
import { Dot } from './status'
import { Bone, StatsSkeleton } from './skeletons'
import { ConfirmDialog, failed } from './staged'

export const SCHEDULES_DESCRIPTION = "Requests your production deployment gets on a schedule, from crons and schedules in your project's config. Each run is logged."

/* ── shared with a schedule's own page ───────────────────────── */

const TONE_BG = { success: 'bg-success', warning: 'bg-warning', error: 'bg-error' } as const
const TONE_TEXT = { success: 'text-success', warning: 'text-warning', error: 'text-error' } as const

/** A schedule's mark: a calendar for a named one, a timer for a cron; lit while it runs on its own. */
export function ScheduleMark({ item, className }: { item: Pick<ScheduleItem, 'kind' | 'active'>; className?: string }) {
  const Icon = item.kind === 'cron' ? Timer : CalendarClock
  return (
    <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl', item.active ? 'bg-signal-soft text-signal-ink' : 'bg-muted text-muted-foreground', className)}>
      <Icon className="size-[18px]" />
    </span>
  )
}

/** The schedule's name as its config has it: a cron's path in mono. */
export function ScheduleLabel({ item, className }: { item: Pick<ScheduleItem, 'kind' | 'label'>; className?: string }) {
  return <span className={cn(item.kind === 'cron' && 'font-mono', className)}>{item.label}</span>
}

/** What the schedule is beyond its name: its time zone, its jitter, whether it's off. */
export function ScheduleTags({ item, running, disabledAll }: { item: ScheduleItem; running?: boolean; disabledAll?: boolean }) {
  return (
    <>
      {running && (
        <Tag tone="signal">
          <Loader2 className="animate-spin" />
          Running…
        </Tag>
      )}
      {!item.active && (
        <Tag title={disabledAll ? 'Every schedule of this project is off' : 'Turned off on its own'}>
          <CirclePause />
          Off
        </Tag>
      )}
      {item.timezone !== 'UTC' && (
        <Tag title="Its times are this zone's">
          <Globe />
          {item.timezone}
        </Tag>
      )}
      {item.jitter ? (
        <Tag title={`Each run starts at a random moment up to ${item.jitter} minute${item.jitter === 1 ? '' : 's'} after its time, to spread the load`}>
          <Shuffle />
          Up to {item.jitter} min late
        </Tag>
      ) : null}
    </>
  )
}

/** A time in the viewer's own zone once the page is in their browser (the server's zone isn't theirs); UTC before that. */
export function useLocalTime() {
  const hydrated = useHydrated()
  return (t: number) => (hydrated ? localTime(t) : dateTime(t))
}

/** When it runs next: how long from now, and the time itself on hover, in the viewer's zone and the schedule's. */
export function NextRun({ item, now, className }: { item: ScheduleItem; now: number; className?: string }) {
  const local = useLocalTime()
  const next = item.next.map((t) => Date.parse(t)).find((t) => t > now - 30_000)
  if (!item.active) return <span className={cn('text-muted-foreground', className)}>Doesn’t run on its own</span>
  if (!next) return <span className={cn('text-muted-foreground', className)}>No run ahead</span>
  return (
    <span className={cn('inline-flex items-center gap-1.5', className)} title={`${local(next)}${item.timezone !== 'UTC' ? ` (${zoneTime(next, item.timezone)} ${item.timezone})` : ''}`}>
      <span className="text-muted-foreground">Next</span>
      <span className="tnum font-medium text-foreground">{until(next, now)}</span>
    </span>
  )
}

/**
 * A schedule's last runs side by side, oldest first: each a bar in the colour
 * of its answer, as tall as it took next to the others. Run now's are fainter.
 */
export function RunStrip({ runs, className }: { runs: ScheduleRun[]; className?: string }) {
  if (!runs.length) return null
  const longest = Math.max(1, ...runs.map((r) => r.totalMs))
  return (
    <span className={cn('inline-flex h-4 items-end gap-[3px]', className)} role="img" aria-label={`Last ${runs.length} runs: ${runs.filter(runFailed).length} failed`}>
      {runs.map((r) => (
        <span
          key={r.id}
          title={`${dateTime(r.time)}: ${runResult(r)}${runSkipped(r) ? '' : `, ${ms(r.totalMs)}`}${r.manual ? ' (Run now)' : ''}`}
          className={cn('w-1.5 rounded-full', TONE_BG[runTone(r)], r.manual && 'opacity-55')}
          style={{ height: `${runSkipped(r) ? 25 : 35 + (r.totalMs / longest) * 65}%` }}
        />
      ))}
    </span>
  )
}

/** One run's answer in a few characters: its lamp, its status, and (unless `short`) how long it took. */
export function RunOutcome({ run, short, className }: { run: ScheduleRun; short?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap', className)}>
      <Dot className={TONE_TEXT[runTone(run)]} />
      <span className={cn('tnum font-medium', runFailed(run) && TONE_TEXT[runTone(run)])}>{runResult(run)}</span>
      {!short && !runSkipped(run) && <span className="tnum text-muted-foreground">{ms(run.totalMs)}</span>}
    </span>
  )
}

/**
 * Run now and turning schedules on and off, as the pages ask for them. A
 * change answers the list, which replaces the page's at once; a run is noted
 * as on its way until the logs have it.
 */
export function useScheduleActions(project: string) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const [busy, setBusy] = useState<string | null>(null)

  const run = async (item: ScheduleItem) => {
    setBusy(item.key)
    try {
      const started = await askSchedules<ScheduleStarted>({ op: 'run', project, key: item.key })
      notePending({ project, key: started.key, run: started.run, at: Date.now() })
      void client.invalidateQueries({ queryKey: ['schedule-runs', project] })
      toast.success(`Running ${item.label}`, {
        description: 'Its request shows in the logs within about 20 seconds.',
        action: {
          label: 'View logs',
          onClick: () => void navigate({ to: '/projects/$project/logs', params: { project }, search: { schedule: started.key, q: started.run, range: '30m' } }),
        },
      })
    } catch (e) {
      failed(`${item.label} didn’t run`, e)
    } finally {
      setBusy(null)
    }
  }

  /** Turn one on or off, or with no item all of them ("Enable all" also turns each one back on). */
  const turn = async (item: ScheduleItem | null, on: boolean) => {
    setBusy(item?.key ?? '*')
    try {
      const list = await askSchedules<ScheduleList>(item ? { op: on ? 'enable' : 'disable', project, key: item.key } : { op: on ? 'enable' : 'disable', project })
      client.setQueryData(q.schedules(project).queryKey, { now: Date.now(), list })
      const what = item ? item.label : 'All schedules'
      toast.success(`${what} ${item ? 'is' : 'are'} ${on ? 'on' : 'off'}`, {
        description: on ? (item ? 'It runs on its schedule from now on.' : 'Each runs on its schedule from now on.') : 'Off through deploys and rollbacks until turned on again. Run now still works.',
      })
      return true
    } catch (e) {
      failed(item ? `${item.label} wasn’t turned ${on ? 'on' : 'off'}` : `Schedules weren’t turned ${on ? 'on' : 'off'}`, e)
      return false
    } finally {
      setBusy(null)
    }
  }

  return { busy, run, turn }
}

/** Where a schedule's runs are in the logs. */
export function logsOf(project: string, key: string) {
  return { to: '/projects/$project/logs' as const, params: { project }, search: { schedule: key, range: '24h' as const } }
}

/** Settle the runs asked for here once the logs have them. */
function useSettle(runs: Record<string, ScheduleRun[]>) {
  useEffect(() => {
    settle(Object.values(runs).flatMap((list) => list.map((r) => r.run)))
  }, [runs])
}

/* ── the page ────────────────────────────────────────────────── */

export function SchedulesView({ project }: { project: string }) {
  const { data } = useSuspenseQuery(q.schedules(project))
  const list = data.list
  const now = useNow(data.now, 5_000)
  const role = useRole()
  const may = changesProjects(role)
  const pending = usePending(project)
  const actions = useScheduleActions(project)
  const [confirm, setConfirm] = useState<'enable' | 'disable' | null>(null)
  const has = list.schedules.length > 0
  const offOne = list.schedules.filter((s) => !s.active).length

  return (
    <>
      <PageHeader
        title="Schedules"
        description={
          <>
            Requests your production deployment gets on a schedule, from <code className="font-mono text-xs text-foreground">crons</code> and{' '}
            <code className="font-mono text-xs text-foreground">schedules</code> in your project’s config. Each run is logged.
          </>
        }
        actions={
          may &&
          has &&
          (list.disabled ? (
            <Button disabled={actions.busy === '*'} onClick={() => setConfirm('enable')}>
              {actions.busy === '*' ? <Loader2 className="animate-spin" /> : <Play />}
              Enable all
            </Button>
          ) : (
            <Button variant="outline" disabled={actions.busy === '*'} onClick={() => setConfirm('disable')}>
              {actions.busy === '*' ? <Loader2 className="animate-spin" /> : <Pause />}
              Disable all
            </Button>
          ))
        }
      />
      {!may && role && has && <p className="-mt-4 mb-6 max-w-2xl text-xs text-muted-foreground">{membersOnly(role, 'running schedules and turning them on or off')}</p>}

      {list.disabled && (
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-warning/30 bg-warning-soft px-4 py-3">
          <CirclePause className="mt-0.5 size-4 shrink-0 text-warning" />
          <p className="text-sm text-foreground">
            <span className="font-medium">All schedules are off.</span> <span className="text-muted-foreground">None runs on its own, through deploys and rollbacks, until they’re enabled again. Run now still works.</span>
          </p>
        </div>
      )}

      {!list.production ? (
        <Empty icon={<CalendarClock className="size-5" />} title="No production deployment yet">
          Schedules run on production. Once a deployment with <code className="font-mono text-xs text-foreground">crons</code> or{' '}
          <code className="font-mono text-xs text-foreground">schedules</code> in its config is production, they start.
        </Empty>
      ) : !has ? (
        <NoSchedules project={project} production={list.production} />
      ) : (
        <>
          <Suspense fallback={<SummarySkeleton />}>
            <Summary project={project} list={list} now={now} fast={pending.length > 0} />
          </Suspense>
          <ol className="overflow-hidden rounded-2xl bg-card shadow-card">
            {list.schedules.map((item) => (
              <ScheduleRow
                key={item.key}
                project={project}
                item={item}
                now={now}
                may={may}
                disabledAll={list.disabled}
                running={pending.some((p) => p.key === item.key)}
                fast={pending.length > 0}
                actions={actions}
              />
            ))}
          </ol>
          <Suspense fallback={null}>
            <SecretNote project={project} />
          </Suspense>
        </>
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm === 'enable' ? 'Enable all schedules' : 'Disable all schedules'}
          description={
            confirm === 'enable'
              ? `Every schedule of ${project} runs on its own again${offOne && !list.disabled ? ', the ones turned off one by one too' : ''}.`
              : `None of ${project}’s schedules runs on its own until they’re enabled again, through deploys and rollbacks. Run now still works.`
          }
          label={confirm === 'enable' ? 'Enable all' : 'Disable all'}
          busy={confirm === 'enable' ? 'Enabling…' : 'Disabling…'}
          destructive={confirm === 'disable'}
          onClose={() => setConfirm(null)}
          onConfirm={() => actions.turn(null, confirm === 'enable')}
        />
      )}
    </>
  )
}

function Empty({ icon, title, children, footer }: { icon: ReactNode; title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-input px-6 py-10 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-signal-soft text-signal-ink">{icon}</span>
      <p className="mt-4 text-base font-semibold">{title}</p>
      <p className="mt-1.5 max-w-md text-sm text-muted-foreground">{children}</p>
      {footer}
    </div>
  )
}

/** Production has none: what to add, and how a route can tell a run from a visitor. */
function NoSchedules({ project, production }: { project: string; production: string }) {
  return (
    <Empty
      icon={<CalendarClock className="size-5" />}
      title="No schedules in production"
      footer={
        <div className="mt-6 w-full max-w-md text-left">
          <div className="relative overflow-hidden rounded-xl bg-console shadow-card">
            <div className="flex items-center justify-between border-b border-console-line bg-console-bar py-1 pr-1 pl-3.5">
              <span className="text-xs text-muted-foreground">Your project’s config</span>
              <Copyable text={CRONS_EXAMPLE} display={<span className="sr-only">Copy</span>} />
            </div>
            <pre className="scroll-thin overflow-x-auto px-3.5 py-3 font-mono text-xs leading-relaxed text-foreground">{CRONS_EXAMPLE}</pre>
          </div>
          <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
            <KeyRound className="mt-0.5 size-3.5 shrink-0" />
            <span>
              With <code className="font-mono text-foreground">CRON_SECRET</code> set, each run sends <code className="font-mono text-foreground">Authorization: Bearer &lt;CRON_SECRET&gt;</code>, so your route can turn
              others away.{' '}
              <Link to="/projects/$project/environment-variables" params={{ project }} className="font-medium text-foreground underline-offset-4 hover:underline">
                Environment variables
              </Link>
            </span>
          </p>
        </div>
      }
    >
      Production (<Link to="/projects/$project/deployments/$id" params={{ project, id: production }} className="font-mono text-xs text-foreground hover:underline">{production}</Link>) has none. Add{' '}
      <code className="font-mono text-xs text-foreground">crons</code> to your project’s config and deploy it to production: each path gets a request on its schedule.
    </Empty>
  )
}

/** Whether runs carry the project's secret: `CRON_SECRET` among production's env vars. */
function SecretNote({ project }: { project: string }) {
  const { data } = useSuspenseQuery(q.env(project))
  const set = data.own.some((v) => v.key === 'CRON_SECRET' && v.targets.includes('production'))
  return (
    <p className="mt-4 flex items-start gap-2 px-1 text-xs text-muted-foreground">
      <KeyRound className={cn('mt-0.5 size-3.5 shrink-0', set && 'text-success')} />
      {set ? (
        <span>
          <code className="font-mono text-foreground">CRON_SECRET</code> is set for production: each run sends <code className="font-mono text-foreground">Authorization: Bearer &lt;CRON_SECRET&gt;</code>, so your routes
          can turn others away.
        </span>
      ) : (
        <span>
          Set <code className="font-mono text-foreground">CRON_SECRET</code> for production and each run sends <code className="font-mono text-foreground">Authorization: Bearer &lt;CRON_SECRET&gt;</code>, so your routes
          can tell runs from visitors.{' '}
          <Link to="/projects/$project/environment-variables" params={{ project }} className="font-medium text-foreground underline-offset-4 hover:underline">
            Environment variables
          </Link>
        </span>
      )}
    </p>
  )
}

/* ── the figures above the list ──────────────────────────────── */

function SummarySkeleton() {
  return (
    <Panel className="mb-4 p-5">
      <StatsSkeleton />
    </Panel>
  )
}

function Summary({ project, list, now, fast }: { project: string; list: ScheduleList; now: number; fast: boolean }) {
  const { data } = useSuspenseQuery({ ...q.scheduleLast(project), refetchInterval: fast ? PENDING_POLL_MS : 30_000 })
  useSettle(data.runs)
  const local = useLocalTime()
  const on = list.schedules.filter((s) => s.active).length
  const next = list.schedules
    .flatMap((s) => s.next.map((t) => ({ s, t: Date.parse(t) })))
    .filter((x) => x.t > now - 30_000)
    .sort((a, b) => a.t - b.t)[0]
  // The runs of production's schedules, newest first.
  const keys = new Set(list.schedules.map((s) => s.key))
  const runs = Object.entries(data.runs)
    .filter(([k]) => keys.has(k))
    .flatMap(([, r]) => r)
    .sort((a, b) => b.time - a.time)
  const last = runs[0]
  const lastOf = last && list.schedules.find((s) => s.key === last.key)
  const failedRecent = runs.filter(runFailed).length
  return (
    <Panel className="mb-4 grid grid-cols-2 gap-x-6 gap-y-5 p-5 sm:grid-cols-4">
      <Stat label="Schedules" value={list.schedules.length} sub={list.disabled ? 'All off' : `${on} on${on < list.schedules.length ? `, ${list.schedules.length - on} off` : ''}`} />
      <Stat
        label="Next run"
        value={<span title={next ? local(next.t) : undefined}>{next ? until(next.t, now).replace(/^in /, '') : '—'}</span>}
        sub={next ? <ScheduleLabel item={next.s} className="block truncate" /> : 'None runs on its own'}
      />
      <Stat
        label="Last run"
        value={<span title={last ? dateTime(last.time) : undefined}>{last ? ago(last.time, now).replace(/ ago$/, '') : '—'}</span>}
        sub={
          last ? (
            <span className="flex min-w-0 items-center gap-2">
              <RunOutcome run={last} short />
              {lastOf && <ScheduleLabel item={lastOf} className="min-w-0 truncate" />}
            </span>
          ) : (
            'No runs yet'
          )
        }
      />
      <Stat
        label="Recent failures"
        tone={failedRecent ? 'error' : undefined}
        value={failedRecent}
        sub={runs.length ? `In the last ${runs.length} runs below` : 'No runs yet'}
      />
    </Panel>
  )
}

/* ── one schedule ────────────────────────────────────────────── */

type Actions = ReturnType<typeof useScheduleActions>

function ScheduleRow({
  project,
  item,
  now,
  may,
  disabledAll,
  running,
  fast,
  actions,
}: {
  project: string
  item: ScheduleItem
  now: number
  may: boolean
  disabledAll: boolean
  running: boolean
  fast: boolean
  actions: Actions
}) {
  const busy = actions.busy === item.key || actions.busy === '*'
  const switchWhy = !may ? undefined : disabledAll ? 'Every schedule is off: Enable all turns them back on' : item.on ? `Turn ${item.label} off` : `Turn ${item.label} on`
  return (
    <li className={cn('relative grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 border-b px-4 py-4 transition-colors last:border-0 hover:bg-muted/50 md:grid-cols-[auto_minmax(0,1fr)_auto] md:px-5')}>
      <ScheduleMark item={item} className="mt-0.5" />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/projects/$project/schedules/$schedule"
            params={{ project, schedule: item.key }}
            className={cn('min-w-0 truncate text-sm font-semibold underline-offset-4 after:absolute after:inset-0 hover:underline', !item.active && 'text-muted-foreground')}
          >
            <ScheduleLabel item={item} />
          </Link>
          <ScheduleTags item={item} running={running} disabledAll={disabledAll} />
        </div>
        <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span className="min-w-0 truncate font-mono">
            <span className="font-medium text-foreground">{item.method}</span>
            {item.kind === 'schedule' && ` ${item.path}`}
          </span>
          <span aria-hidden>·</span>
          <span>{item.description}</span>
          {item.description !== item.expression && <code className="rounded-md bg-muted px-1.5 py-px font-mono text-2xs text-foreground">{item.expression}</code>}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
          <NextRun item={item} now={now} />
          <Suspense fallback={<Bone className="h-3 w-44" />}>
            <LastRun project={project} item={item} now={now} fast={fast} />
          </Suspense>
          <Link {...logsOf(project, item.key)} className="relative z-10 inline-flex items-center gap-1 font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            <Logs className="size-3.5" />
            View logs
          </Link>
        </div>
      </div>
      <div className="relative z-10 col-span-2 flex items-center justify-end gap-2 md:col-span-1 md:self-center">
        {may && (
          <Button variant="outline" size="sm" disabled={busy || running} onClick={() => actions.run(item)}>
            {actions.busy === item.key ? <Loader2 className="animate-spin" /> : <Play />}
            Run now
          </Button>
        )}
        <span title={switchWhy} className="inline-flex">
          <Switch checked={item.on} disabled={!may || disabledAll || busy} aria-label={switchWhy ?? (item.on ? 'On' : 'Off')} onCheckedChange={(on) => void actions.turn(item, on)} />
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Actions for ${item.label}`}>
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem asChild>
              <Link to="/projects/$project/schedules/$schedule" params={{ project, schedule: item.key }}>
                Runs and details
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link {...logsOf(project, item.key)}>
                View logs <ArrowUpRight className="ml-auto" />
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigator.clipboard?.writeText(item.key)}>Copy key</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigator.clipboard?.writeText(item.path)}>Copy path</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  )
}

function LastRun({ project, item, now, fast }: { project: string; item: ScheduleItem; now: number; fast: boolean }) {
  const { data } = useSuspenseQuery({ ...q.scheduleLast(project), refetchInterval: fast ? PENDING_POLL_MS : 30_000 })
  const runs = data.runs[item.key] ?? []
  const last = runs[runs.length - 1]
  if (!last) return <span className="text-muted-foreground">No runs yet</span>
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
      <span className="inline-flex items-center gap-1.5">
        <span className="text-muted-foreground">Last</span>
        <RunOutcome run={last} />
        <span className="text-muted-foreground" title={dateTime(last.time)}>
          {ago(last.time, now)}
        </span>
        {last.manual && <Tag className="h-5 px-1.5 text-2xs">Run now</Tag>}
      </span>
      <RunStrip runs={runs} />
    </span>
  )
}
