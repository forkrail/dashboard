/*
 * One schedule: what it runs and when, its last week in figures and in a chart
 * (drag across it to narrow the runs), and its runs, each a link to its
 * request in the logs. Run now and its switch, as on the list.
 */

import { Suspense, useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { keepPreviousData, useInfiniteQuery, useSuspenseQuery } from '@tanstack/react-query'
import { ArrowLeft, ChevronRight, CircleAlert, Loader2, Logs, Play, X } from 'lucide-react'

import { q, type LogWindow } from '#/lib/api'
import type { ScheduleItem, ScheduleRun } from '#/lib/data/types'
import { ago, clock, dateTime, day, hourMin, ms, num, rate, until, useNow, zoneTime } from '#/lib/format'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'
import { PENDING_POLL_MS, settle, usePending } from '#/lib/schedule-runs'
import { DETAIL_DAYS, runFailed, runSkipped, type RunKind, type RunResult } from '#/lib/schedules'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { Switch } from '#/components/ui/switch'
import { Legend, Timeline, type Series } from './charts'
import { Copyable, Detail, PageHeader, Panel, PanelHeader, Segmented, Stat, Tag } from './common'
import { RunOutcome, RunStrip, ScheduleLabel, ScheduleMark, ScheduleTags, logsOf, useLocalTime, useScheduleActions } from './schedules-view'
import { Bone, ChartSkeleton, PanelSkeleton, StatsSkeleton } from './skeletons'

const DAY = 86_400_000

const RUN_SERIES: Series[] = [
  { key: 'ok', label: 'Succeeded', color: 'var(--series)' },
  { key: 'client', label: '4xx', color: 'var(--warning)' },
  { key: 'server', label: '5xx or no answer', color: 'var(--error)' },
]

export function ScheduleDetail({ project, schedule }: { project: string; schedule: string }) {
  const { data } = useSuspenseQuery(q.schedules(project))
  const list = data.list
  const item = list.schedules.find((s) => s.key === schedule || s.name === schedule)
  const now = useNow(data.now, 5_000)
  const role = useRole()
  const may = changesProjects(role)
  const key = item?.key ?? schedule
  const pending = usePending(project, key)
  const actions = useScheduleActions(project)
  const [sel, setSel] = useState<LogWindow | null>(null)
  const busy = actions.busy === key || actions.busy === '*'
  const switchWhy = !may ? undefined : list.disabled ? 'Every schedule is off: Enable all, on the Schedules page, turns them back on' : item?.active ? 'Turn it off' : 'Turn it on'

  return (
    <>
      <Link to="/projects/$project/schedules" params={{ project }} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" />
        Schedules
      </Link>
      <PageHeader
        title={
          <span className="flex min-w-0 items-center gap-3">
            {item && <ScheduleMark item={item} />}
            <span className="min-w-0 break-all">{item ? <ScheduleLabel item={item} className={cn(item.kind === 'cron' && 'text-2xl')} /> : <span className="font-mono text-2xl">{schedule}</span>}</span>
          </span>
        }
        description={
          item ? (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <span className="font-mono text-xs">
                <span className="font-medium text-foreground">{item.method}</span> {item.path}
              </span>
              <span aria-hidden>·</span>
              <span>{item.description}</span>
              {item.description !== item.expression && <code className="rounded-md bg-muted px-1.5 py-px font-mono text-2xs text-foreground">{item.expression}</code>}
              <ScheduleTags item={item} running={pending.length > 0} disabledAll={list.disabled} />
            </span>
          ) : (
            'Production no longer has this schedule. Its runs from before are below.'
          )
        }
        actions={
          item && (
            <>
              <Button variant="outline" asChild>
                <Link {...logsOf(project, key)}>
                  <Logs />
                  View logs
                </Link>
              </Button>
              {may && (
                <Button variant="outline" disabled={busy || pending.length > 0} onClick={() => actions.run(item)}>
                  {actions.busy === key || pending.length > 0 ? <Loader2 className="animate-spin" /> : <Play />}
                  {pending.length > 0 ? 'Running…' : 'Run now'}
                </Button>
              )}
              <label title={switchWhy} className={cn('inline-flex h-9 items-center gap-2 rounded-full border border-input bg-card px-3 text-sm', (!may || list.disabled) && 'text-muted-foreground')}>
                <Switch checked={item.active} disabled={!may || list.disabled || busy} onCheckedChange={(on) => void actions.turn(item, on)} />
                {item.active ? 'On' : 'Off'}
              </label>
            </>
          )
        }
      />
      {!may && role && item && <p className="-mt-4 mb-6 max-w-2xl text-xs text-muted-foreground">{membersOnly(role, 'running this schedule and turning it on or off')}</p>}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Suspense fallback={<WeekSkeleton />}>
            <Week project={project} schedule={key} sel={sel} onSelect={setSel} fast={pending.length > 0} />
          </Suspense>
          <Runs project={project} schedule={key} sel={sel} onClearSel={() => setSel(null)} fast={pending.length > 0} />
        </div>
        {item && <About item={item} now={now} production={list.production} project={project} />}
      </div>
    </>
  )
}

/* ── the week ────────────────────────────────────────────────── */

function WeekSkeleton() {
  return (
    <Panel>
      <div className="p-5">
        <StatsSkeleton />
      </div>
      <div className="border-t px-5 pt-4 pb-3">
        <ChartSkeleton height={104} bars={28} />
      </div>
    </Panel>
  )
}

function Week({ project, schedule, sel, onSelect, fast }: { project: string; schedule: string; sel: LogWindow | null; onSelect: (w: LogWindow | null) => void; fast: boolean }) {
  const { data } = useSuspenseQuery({ ...q.scheduleDetail(project, schedule), refetchInterval: fast ? PENDING_POLL_MS : 30_000 })
  const s = data.stats
  const errPct = s.runs ? (s.failed / s.runs) * 100 : 0
  return (
    <Panel>
      <div className="grid grid-cols-2 gap-x-6 gap-y-5 p-5 sm:grid-cols-4">
        <Stat label={`Runs, last ${DETAIL_DAYS} days`} value={num(s.runs)} sub={s.manual ? `${num(s.manual)} with Run now` : 'All on schedule'} />
        <Stat label="Error rate" tone={s.failed ? 'error' : undefined} value={rate(errPct)} sub={s.failed ? `${num(s.failed)} failed` : 'None failed'} />
        <Stat label="Average duration" value={s.avgMs != null ? ms(s.avgMs) : '—'} sub={s.p95Ms != null ? `p95 ${ms(s.p95Ms)}` : 'No runs'} />
        <Stat label="Average delay" value={s.avgDelayMs != null ? ms(s.avgDelayMs) : '—'} sub="From its time to its start" />
      </div>
      <div className="border-t px-5 pt-3 pb-2">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{sel ? `${day(sel.from)} ${hourMin(sel.from)} to ${day(sel.to)} ${hourMin(sel.to)} UTC` : 'Drag across the chart to narrow the runs.'}</span>
          <Legend series={RUN_SERIES} />
        </div>
        <Timeline
          buckets={data.buckets}
          bucketMs={data.bucketMs}
          selection={sel}
          onSelect={onSelect}
          series={RUN_SERIES}
          tick={(t) => (t % DAY === 0 ? day(t) : null)}
          tip={(t) => `${day(t)}, ${hourMin(t)} – ${hourMin(t + data.bucketMs)} UTC`}
        />
      </div>
    </Panel>
  )
}

/* ── the runs ────────────────────────────────────────────────── */

const KINDS: { value: RunKind; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'manual', label: 'Run now' },
]
const RESULTS: { value: RunResult; label: string }[] = [
  { value: 'all', label: 'Any result' },
  { value: 'succeeded', label: 'Succeeded' },
  { value: 'failed', label: 'Failed' },
]

function Runs({ project, schedule, sel, onClearSel, fast }: { project: string; schedule: string; sel: LogWindow | null; onClearSel: () => void; fast: boolean }) {
  const [kind, setKind] = useState<RunKind>('all')
  const [result, setResult] = useState<RunResult>('all')
  const runs = useInfiniteQuery({ ...q.scheduleRuns(project, schedule, kind, result, sel), placeholderData: keepPreviousData, refetchInterval: fast ? PENDING_POLL_MS : 30_000, refetchIntervalInBackground: false })
  const rows = runs.data?.pages.flatMap((p) => p.runs) ?? []
  const now = useNow(runs.data?.pages[0]?.now ?? 0, 5_000)
  useEffect(() => {
    if (rows.length) settle(rows.map((r) => r.run))
  }, [rows])
  const filtering = kind !== 'all' || result !== 'all' || !!sel
  return (
    <Panel className="overflow-hidden">
      <PanelHeader
        title="Runs"
        description={sel ? 'In the time chosen on the chart' : `The last ${DETAIL_DAYS} days, newest first. Each opens its request in the logs.`}
        actions={runs.isFetching && runs.data ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : undefined}
      />
      <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3">
        <Segmented label="Which runs" value={kind} onChange={setKind} options={KINDS} />
        <Segmented label="Their result" value={result} onChange={setResult} options={RESULTS} />
        {sel && (
          <button type="button" onClick={onClearSel} className="inline-flex h-9 items-center gap-1 rounded-full border border-signal-line bg-signal-soft pr-1.5 pl-3.5 text-sm text-signal-ink">
            <span className="tnum">
              {day(sel.from)} {hourMin(sel.from)} to {hourMin(sel.to)}
            </span>
            <span className="flex size-6 items-center justify-center rounded-full hover:bg-foreground/10" aria-label="Clear the chosen time">
              <X className="size-3.5" />
            </span>
          </button>
        )}
      </div>
      {runs.isError ? (
        <p className="flex items-center gap-2 px-5 py-8 text-sm text-error">
          <CircleAlert className="size-4" />
          {(runs.error as Error).message}
        </p>
      ) : !runs.data ? (
        <RunsSkeleton />
      ) : rows.length === 0 ? (
        <div className="px-5 py-12 text-center">
          <p className="text-sm font-medium">{filtering ? 'No runs match' : 'No runs in the last week'}</p>
          <p className="mt-1 text-sm text-muted-foreground">{filtering ? 'Choose other runs, or clear the time on the chart.' : 'A run shows here about 20 seconds after it starts.'}</p>
        </div>
      ) : (
        <>
          <div className="hidden grid-cols-[minmax(0,1.3fr)_110px_minmax(0,1fr)_88px_88px_20px] gap-x-4 border-b px-5 py-2 text-xs font-medium text-muted-foreground md:grid">
            <span>Started (UTC)</span>
            <span>Run</span>
            <span>Result</span>
            <span className="text-right">Duration</span>
            <span className="text-right" title="From its time to the router having it">
              Delay
            </span>
            <span />
          </div>
          <ol>
            {rows.map((r) => (
              <RunRow key={r.id} project={project} run={r} now={now} />
            ))}
          </ol>
          {runs.hasNextPage && (
            <div className="flex justify-center border-t p-3">
              <Button size="sm" variant="outline" disabled={runs.isFetchingNextPage} onClick={() => void runs.fetchNextPage()}>
                {runs.isFetchingNextPage ? 'Loading…' : 'Load more'}
              </Button>
            </div>
          )}
        </>
      )}
    </Panel>
  )
}

function RunsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b px-5 py-3.5 last:border-0">
          <Bone className="w-36" />
          <Bone className="hidden w-16 md:block" />
          <Bone className="w-20" />
          <Bone className="ml-auto w-12" />
        </div>
      ))}
    </div>
  )
}

/** One run: when it started, what started it, how it answered, how long it took and how late it was taken. The row opens its request. */
function RunRow({ project, run, now }: { project: string; run: ScheduleRun; now: number }) {
  const started = run.time - run.totalMs
  return (
    <li className="relative grid grid-cols-[minmax(0,1fr)_auto_20px] items-center gap-x-4 gap-y-1 border-b px-5 py-3 text-sm transition-colors last:border-0 hover:bg-muted/50 md:grid-cols-[minmax(0,1.3fr)_110px_minmax(0,1fr)_88px_88px_20px]">
      <span className="min-w-0">
        <Link
          to="/projects/$project/logs"
          params={{ project }}
          search={{ schedule: run.key, request: run.id, at: run.time }}
          className="tnum font-mono text-xs whitespace-nowrap after:absolute after:inset-0"
          title={dateTime(started)}
        >
          {day(started)}, {clock(started)}
        </Link>
        <span className="ml-2 text-xs whitespace-nowrap text-muted-foreground">{ago(started, now)}</span>
        <span className="mt-1 flex items-center gap-2 text-xs md:hidden">
          {run.manual ? <Tag className="h-5 px-1.5 text-2xs">Run now</Tag> : <span className="text-muted-foreground">Scheduled</span>}
          {run.delayMs != null && <span className="tnum text-muted-foreground">taken after {ms(run.delayMs)}</span>}
        </span>
      </span>
      <span className="hidden md:block">{run.manual ? <Tag>Run now</Tag> : <span className="text-xs text-muted-foreground">Scheduled</span>}</span>
      <span className="flex min-w-0 flex-col items-end gap-0.5 text-xs md:items-start">
        <RunOutcome run={run} className="md:[&>span:last-child]:hidden" />
        {runSkipped(run) && <span className="hidden text-subtle md:inline">{run.outcome === 'schedule_expired' ? 'Taken too late' : 'Not in production'}</span>}
      </span>
      <span className="tnum hidden text-right text-xs md:block">{runSkipped(run) ? '—' : ms(run.totalMs)}</span>
      <span className="tnum hidden text-right text-xs text-muted-foreground md:block">{run.delayMs != null ? ms(run.delayMs) : '—'}</span>
      <ChevronRight className={cn('size-4 text-subtle', runFailed(run) && 'text-error/70')} aria-hidden />
    </li>
  )
}

/* ── beside the runs ─────────────────────────────────────────── */

/** What it is in full, and its next runs in the viewer's time and its own. */
function About({ item, now, production, project }: { item: ScheduleItem; now: number; production?: string; project: string }) {
  const local = useLocalTime()
  const next = item.next.map((t) => Date.parse(t)).filter((t) => t > now - 30_000)
  return (
    <div className="flex flex-col gap-4">
      <Panel>
        <PanelHeader title="Next runs" description={item.active ? 'In your time zone' : undefined} />
        <div className="p-5">
          {!item.active ? (
            <p className="text-sm text-muted-foreground">It’s off: it doesn’t run on its own. Run now still runs it.</p>
          ) : next.length === 0 ? (
            <p className="text-sm text-muted-foreground">No run ahead.</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {next.map((t, i) => (
                <li key={t} className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0">
                    <span className={cn('block text-sm', i === 0 && 'font-medium')}>{local(t)}</span>
                    {item.timezone !== 'UTC' && (
                      <span className="block text-xs text-muted-foreground">
                        {zoneTime(t, item.timezone)} {item.timezone}
                      </span>
                    )}
                  </span>
                  <span className="tnum shrink-0 text-xs text-muted-foreground">{until(t, now)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Details" />
        <dl className="grid gap-4 p-5">
          <Detail label="Key">
            <Copyable text={item.key} />
          </Detail>
          <Detail label="From">{item.kind === 'cron' ? 'crons, in your project’s config' : 'schedules, in your project’s config'}</Detail>
          <Detail label="Request">
            <span className="font-mono text-xs">
              {item.method} {item.path}
            </span>
          </Detail>
          <Detail label="Schedule">
            <span className="font-mono text-xs">{item.expression}</span>
            <span className="ml-2 text-xs text-muted-foreground">{item.timezone}</span>
          </Detail>
          {item.jitter ? <Detail label="Jitter">Up to {item.jitter} minute{item.jitter === 1 ? '' : 's'} after its time</Detail> : null}
          {production && (
            <Detail label="Production">
              <Link to="/projects/$project/deployments/$id" params={{ project, id: production }} className="font-mono text-xs hover:underline">
                {production}
              </Link>
            </Detail>
          )}
        </dl>
      </Panel>
      <Suspense fallback={null}>
        <Recent project={project} item={item} />
      </Suspense>
    </div>
  )
}

/** The last runs as the list shows them, for a glance. */
function Recent({ project, item }: { project: string; item: ScheduleItem }) {
  const { data } = useSuspenseQuery(q.scheduleLast(project))
  const runs = data.runs[item.key] ?? []
  if (!runs.length) return null
  return (
    <Panel className="flex items-center justify-between gap-3 px-5 py-3.5">
      <span className="text-xs text-muted-foreground">Last {runs.length} runs</span>
      <RunStrip runs={runs} />
    </Panel>
  )
}

/** While the page's list loads. */
export function ScheduleDetailSkeleton() {
  return (
    <>
      <Bone className="mb-5 h-4 w-24" />
      <div className="mb-7 flex items-center gap-3">
        <Bone className="size-9 rounded-xl" />
        <div className="flex flex-col gap-2">
          <Bone className="h-7 w-52" />
          <Bone className="h-3 w-72 opacity-60" />
        </div>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex flex-col gap-4">
          <WeekSkeleton />
          <PanelSkeleton rows={6} />
        </div>
        <PanelSkeleton rows={3} />
      </div>
    </>
  )
}
