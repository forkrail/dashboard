/*
 * A project's background work: one sidebar entry, Workflows, beside Schedules,
 * with two tabs. Workflows lists the runs of the last 30 days, each with a strip of
 * its steps, and a run's page tells its story top to bottom: what it was given,
 * each step, sleep and hook with its tries, and how it ended. Queues lists the
 * topics the project's deployments send to, and a topic's page shows its
 * consumers and the messages that gave up, which can be sent again.
 */

import { Suspense, useState, type ReactNode } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { ArrowLeft, Ban, ChevronRight, CircleAlert, Hourglass, Loader2, Logs, Play, RotateCcw, Send, Webhook } from 'lucide-react'
import { toast } from 'sonner'

import { ago, bytes, compact, dateTime, ms, num, until, useNow } from '#/lib/format'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/components/ui/select'
import { Sparkline } from '#/components/charts'
import { Copyable, Detail, PageHeader, Panel, PanelHeader, Stat, Tag } from '#/components/common'
import { Dot } from '#/components/status'
import { ConfirmDialog, failed } from '#/components/staged'
import { useLocalTime } from '#/components/schedules-view'
import { askJobs, jobsQ } from '#/lib/jobs-api'
import {
  type Consumer,
  type Deploy,
  type GaveUp,
  type RunDetail,
  type RunStatus,
  type RunSummary,
  type Step,
  type StepMark,
  type Tone,
  type Topic,
  ASKS,
  QUEUE_EXAMPLE,
  RUN_STATUSES,
  RUN_TONE,
  RUN_WORDS,
  STEP_TONE,
  STEP_WORDS,
  WORKFLOW_EXAMPLE,
  retryWords,
  workflowOf,
} from '#/lib/jobs'

export const WORKFLOWS_DESCRIPTION = 'Your app’s workflow runs, step by step, and the queues it sends to.'

const TABS = [
  { to: '/projects/$project/workflows', label: 'Workflows', exact: true },
  { to: '/projects/$project/workflows/queues', label: 'Queues', exact: false },
] as const

const TAB = cn(
  'relative -mb-px inline-flex h-10 shrink-0 items-center rounded-t-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
  'after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-signal after:opacity-0 after:transition-opacity',
  'data-[status=active]:text-foreground data-[status=active]:after:opacity-100',
)

/** The section's title and its two tabs, the same on both lists. */
function SectionHeader({ project }: { project: string }) {
  return (
    <>
      <PageHeader title="Workflows" description={WORKFLOWS_DESCRIPTION} />
      <nav aria-label="Workflows" className="scroll-thin -mx-1 mb-5 flex gap-1 overflow-x-auto border-b px-1">
        {TABS.map((t) => (
          <Link key={t.to} to={t.to} params={{ project }} activeOptions={{ exact: t.exact, includeSearch: false }} className={TAB}>
            {t.label}
          </Link>
        ))}
      </nav>
    </>
  )
}

const TEXT: Record<Tone, string> = { signal: 'text-signal-ink', success: 'text-success', warning: 'text-warning', error: 'text-error', plain: 'text-subtle' }
const BG: Record<Tone, string> = { signal: 'bg-signal', success: 'bg-success', warning: 'bg-warning', error: 'bg-error', plain: 'bg-subtle/45' }

/** A run's state: its lamp and its word. */
export function RunState({ status, className }: { status: RunStatus; className?: string }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm', className)}>
      <Dot className={TEXT[RUN_TONE[status]]} pulse={status === 'running'} />
      <span className={cn('font-medium', status === 'failed' && 'text-error')}>{RUN_WORDS[status]}</span>
    </span>
  )
}

/**
 * A run's steps side by side, in order: a bar for a step, a ring for a sleep
 * or a hook, in the colour of how it went. Steps it hasn't reached are faint.
 */
export function StepStrip({ marks, className }: { marks: StepMark[]; className?: string }) {
  return (
    <span className={cn('inline-flex h-3 items-center gap-[3px]', className)} role="img" aria-label={`${marks.length} steps`}>
      {marks.map((m, i) => {
        const tone = STEP_TONE[m.status]
        const faint = m.status === 'cancelled' || (m.status === 'waiting' && m.kind === 'step')
        return m.kind === 'step' ? (
          <span key={i} className={cn('h-1.5 w-4 rounded-full', faint ? 'bg-subtle/25' : BG[tone])} />
        ) : (
          <span key={i} className={cn('size-2.5 rounded-full border-[1.5px]', faint ? 'border-subtle/40' : m.status === 'waiting' ? 'border-signal' : tone === 'success' ? 'border-success' : 'border-subtle')} />
        )
      })}
    </span>
  )
}

function DeployRef({ d }: { d: Deploy }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span className="font-mono text-xs text-foreground">{d.id}</span>
      {d.target === 'preview' && <Tag title={d.branch ? `Branch ${d.branch}` : undefined}>Preview</Tag>}
    </span>
  )
}

function Empty({ icon, title, children, code }: { icon: ReactNode; title: string; children: ReactNode; code?: string }) {
  return (
    <div className="grid gap-6 rounded-2xl border border-dashed border-input p-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:items-center">
      <div>
        <span className="flex size-10 items-center justify-center rounded-full bg-signal-soft text-signal-ink">{icon}</span>
        <p className="mt-4 text-base font-semibold">{title}</p>
        <p className="mt-1.5 max-w-md text-sm text-muted-foreground">{children}</p>
      </div>
      {code && (
        <div className="overflow-hidden rounded-xl bg-console shadow-card">
          <div className="flex items-center justify-between border-b border-console-line bg-console-bar py-1 pr-1 pl-3.5">
            <span className="text-xs text-muted-foreground">Example</span>
            <Copyable text={code} display={<span className="sr-only">Copy</span>} />
          </div>
          <pre className="scroll-thin overflow-x-auto px-3.5 py-3 font-mono text-xs leading-relaxed text-foreground">{code}</pre>
        </div>
      )}
    </div>
  )
}

/* ── Workflows ───────────────────────────────────────────────── */

type Filter = 'all' | RunStatus

export function WorkflowsPage({ project }: { project: string }) {
  const { data } = useSuspenseQuery(jobsQ.runs(project))
  const now = useNow(data.now, 5_000)
  const [filter, setFilter] = useState<Filter>('all')
  const [workflow, setWorkflow] = useState('all')
  const total = RUN_STATUSES.reduce((n, s) => n + data.counts[s], 0)

  const header = <SectionHeader project={project} />
  if (!total && !data.runs.length) {
    return (
      <>
        {header}
        <Empty icon={<Play className="size-5" />} title="No workflow runs yet" code={WORKFLOW_EXAMPLE}>
          Runs of functions marked <code className="font-mono text-xs text-foreground">'use workflow'</code> show here, each step with its tries. Start one with{' '}
          <code className="font-mono text-xs text-foreground">start()</code> from the <code className="font-mono text-xs text-foreground">workflow</code> package.
        </Empty>
      </>
    )
  }

  const shown = data.runs.filter((r) => (filter === 'all' || r.status === filter) && (workflow === 'all' || r.workflow === workflow))
  return (
    <>
      {header}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Status" className="flex flex-wrap items-center gap-1.5">
          {(['all', ...RUN_STATUSES] as Filter[]).map((s) => {
            const on = filter === s
            const count = s === 'all' ? total : data.counts[s]
            return (
              <button
                key={s}
                role="radio"
                aria-checked={on}
                onClick={() => setFilter(s)}
                className={cn(
                  'inline-flex h-8 items-center gap-2 rounded-full border px-3 text-sm transition-colors',
                  on ? 'border-foreground/25 bg-foreground/6 text-foreground' : 'border-input bg-card text-muted-foreground hover:text-foreground',
                )}
              >
                {s !== 'all' && <Dot className={TEXT[RUN_TONE[s]]} />}
                <span className="font-medium">{s === 'all' ? 'All' : RUN_WORDS[s]}</span>
                <span className={cn('tnum text-xs', s === 'failed' && count ? 'text-error' : 'text-subtle')}>{compact(count)}</span>
              </button>
            )
          })}
        </div>
        <Select value={workflow} onValueChange={setWorkflow}>
          <SelectTrigger className="h-8 w-48" aria-label="Workflow">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All workflows</SelectItem>
            {data.workflows.map((w) => (
              <SelectItem key={w} value={w}>
                <span className="font-mono text-xs">{w}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground">Last 30 days</span>
      </div>

      <ol className="overflow-hidden rounded-2xl bg-card shadow-card">
        {shown.map((r) => (
          <RunRow key={r.id} project={project} run={r} now={now} />
        ))}
        {!shown.length && <li className="px-5 py-8 text-sm text-muted-foreground">No runs like that in the last 30 days.</li>}
      </ol>
    </>
  )
}

function RunRow({ project, run, now }: { project: string; run: RunSummary; now: number }) {
  const took = (run.endedAt ?? now) - run.startedAt
  return (
    <li className="border-b last:border-b-0">
      <Link
        to="/projects/$project/workflows/$run"
        params={{ project, run: run.id }}
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1.5 px-5 py-3.5 transition-colors hover:bg-muted/40 md:grid-cols-[minmax(180px,1.1fr)_minmax(200px,1.6fr)_110px_120px_16px]"
      >
        <span className="min-w-0">
          <span className="flex items-center gap-2">
            <Dot className={TEXT[RUN_TONE[run.status]]} pulse={run.status === 'running'} />
            <span className="truncate font-mono text-sm font-medium text-foreground">{run.workflow}</span>
          </span>
          <span className="mt-0.5 block truncate pl-4 font-mono text-2xs text-subtle">{run.id}</span>
        </span>
        <span className="col-span-2 flex min-w-0 items-center gap-3 md:col-span-1">
          <StepStrip marks={run.marks} />
          <span className={cn('min-w-0 truncate text-sm', run.status === 'failed' ? 'text-error' : 'text-muted-foreground')}>{where(run, now)}</span>
        </span>
        <span className="hidden md:block">
          <DeployRef d={run.deployment} />
        </span>
        <span className="hidden text-right text-sm md:block">
          <span className="tnum block text-foreground">{ago(run.startedAt, now)}</span>
          <span className="tnum block text-xs text-muted-foreground">{run.endedAt ? `took ${long(took)}` : `for ${long(took)}`}</span>
        </span>
        <ChevronRight className="hidden size-4 text-subtle md:block" />
      </Link>
    </li>
  )
}

/** Where a run is, in a few words. */
function where(run: Pick<RunSummary, 'status' | 'at' | 'wakeAt'>, now: number) {
  switch (run.status) {
    case 'running':
      return run.at ? `On ${run.at}` : 'Starting'
    case 'waiting':
      return run.at?.startsWith('hook ') ? `Waiting for hook ${run.at.slice(5)}` : run.wakeAt ? `Asleep, wakes ${until(run.wakeAt, now)}` : 'Waiting'
    case 'failed':
      return run.at ? `Failed at ${run.at}` : 'Failed'
    case 'cancelled':
      return 'Cancelled'
    case 'completed':
      return 'Completed'
  }
}

/** A span that may be days: "1.24 s", "3m 10s", "2d 3h". */
function long(n: number) {
  if (n < 60 * 60_000) return ms(n)
  const h = Math.floor(n / 3_600_000)
  if (h < 48) return `${h}h ${Math.floor((n % 3_600_000) / 60_000)}m`
  return `${Math.floor(h / 24)}d ${h % 24}h`
}

/* ── a run ───────────────────────────────────────────────────── */

export function RunPage({ project, run }: { project: string; run: string }) {
  const { data } = useSuspenseQuery(jobsQ.run(project, run))
  const now = useNow(data.now, 1_000)
  const role = useRole()
  const may = changesProjects(role)
  const client = useQueryClient()
  const navigate = useNavigate()
  const [ask, setAsk] = useState<'cancel' | 'rerun' | null>(null)
  const live = data.status === 'running' || data.status === 'waiting'
  const local = useLocalTime()

  const act = async (op: 'cancel' | 'rerun') => {
    try {
      if (op === 'cancel') {
        await askJobs({ op, project, id: data.id })
        toast.success('Cancelling the run', { description: 'A step already running finishes; nothing new starts.' })
        void client.invalidateQueries({ queryKey: ['jobs', project] })
      } else {
        const started = await askJobs<{ id: string }>({ op, project, id: data.id })
        toast.success(`Starting ${data.workflow} again`, { description: 'Same input, on the deployment it ran on.' })
        void client.invalidateQueries({ queryKey: ['jobs', project] })
        void started
        void navigate({ to: '/projects/$project/workflows', params: { project } })
      }
      return true
    } catch (e) {
      failed(op === 'cancel' ? 'The run wasn’t cancelled' : 'The run didn’t start again', e)
      return false
    }
  }

  return (
    <>
      <Link to="/projects/$project/workflows" params={{ project }} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" />
        Workflows
      </Link>
      <PageHeader
        title={
          <span className="flex min-w-0 flex-wrap items-center gap-3">
            <span className="font-mono text-2xl">{data.workflow}</span>
            <Tag tone={RUN_TONE[data.status] === 'plain' ? 'plain' : RUN_TONE[data.status]}>
              {data.status === 'running' && <Loader2 className="animate-spin" />}
              {RUN_WORDS[data.status]}
            </Tag>
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Copyable text={data.id} className="text-xs" />
            <span aria-hidden>·</span>
            <span className="font-mono text-xs">{data.file}</span>
          </span>
        }
        actions={
          <>
            <Button variant="outline" asChild>
              <Link to="/projects/$project/logs" params={{ project }} search={{ q: data.id, range: '24h' }}>
                <Logs />
                View logs
              </Link>
            </Button>
            {may &&
              (live ? (
                <Button variant="outline" onClick={() => setAsk('cancel')}>
                  <Ban />
                  Cancel run
                </Button>
              ) : (
                <Button variant="outline" onClick={() => setAsk('rerun')}>
                  <RotateCcw />
                  Run again
                </Button>
              ))}
          </>
        }
      />
      {!may && role && <p className="-mt-4 mb-6 max-w-2xl text-xs text-muted-foreground">{membersOnly(role, 'cancelling runs and running them again')}</p>}

      {data.error && (
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-error/25 bg-error-soft px-4 py-3">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-error" />
          <p className="min-w-0 text-sm">
            <span className="font-medium text-foreground">
              {data.error.step ? (
                <>
                  Failed at <span className="font-mono">{data.error.step}</span>.
                </>
              ) : (
                'The run failed.'
              )}
            </span>{' '}
            <span className="text-muted-foreground">{data.error.message ? `${data.error.name}: ${data.error.message}` : 'Its logs say why.'}</span>
          </p>
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Story run={data} now={now} />
        <Panel className="p-5">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 lg:grid-cols-1">
            <Detail label="Status">
              <RunState status={data.status} />
            </Detail>
            <Detail label="Started">
              <span title={dateTime(data.startedAt)}>{local(data.startedAt)}</span>
            </Detail>
            <Detail label={data.endedAt ? 'Took' : 'Running for'}>
              <span className="tnum">{long((data.endedAt ?? now) - data.startedAt)}</span>
            </Detail>
            {data.startedBy && (
              <Detail label="Started by">
                <span className="font-mono text-xs">{data.startedBy}</span>
              </Detail>
            )}
            <Detail label="Deployment">
              <DeployRef d={data.deployment} />
            </Detail>
            <Detail label="Events">
              <span className="tnum">{num(data.events)}</span> <span className="text-xs text-muted-foreground">of 25,000 a run</span>
            </Detail>
            <Detail label="Data written">
              <span className="tnum">{bytes(data.bytes)}</span>
            </Detail>
            <Detail label="Data kept">
              {data.keptUntil ? <span title={dateTime(data.keptUntil)}>Until {local(data.keptUntil)}</span> : <span className="text-muted-foreground">While it runs, then {(data.keepDays ?? 7) === 1 ? '1 day' : `${data.keepDays ?? 7} days`}</span>}
            </Detail>
          </dl>
        </Panel>
      </div>

      {ask && (
        <ConfirmDialog
          title={ask === 'cancel' ? 'Cancel this run' : 'Run it again'}
          description={
            ask === 'cancel'
              ? `${data.workflow} stops here: a step already running finishes, nothing after it starts, and its sleeps and hooks end.`
              : `A new run of ${data.workflow} starts with the same input, on the deployment it ran on.`
          }
          label={ask === 'cancel' ? 'Cancel run' : 'Run again'}
          busy={ask === 'cancel' ? 'Cancelling…' : 'Starting…'}
          destructive={ask === 'cancel'}
          onClose={() => setAsk(null)}
          onConfirm={() => act(ask)}
        />
      )}
    </>
  )
}

/**
 * The run top to bottom: what it was given, each step, sleep and hook in the
 * order it reached them, and how it ended. The step it stopped at or is on
 * opens on its own; any other opens on a click.
 */
function Story({ run, now }: { run: RunDetail; now: number }) {
  const focus = run.steps.find((s) => s.status !== 'done')?.id ?? null
  const [open, setOpen] = useState<string | null>(focus)
  const over = run.endedAt != null
  const local = useLocalTime()
  return (
    <Panel>
      <PanelHeader title="Steps" description={reached(run)} />
      <ol className="px-5 py-4">
        <Beat icon={<span className="size-2 rounded-full bg-foreground/60" />} title="Started" meta={<span className="tnum" title={dateTime(run.startedAt)}>{local(run.startedAt)}</span>} line>
          {run.input && <Code label="Input" text={run.input} />}
        </Beat>
        {run.steps.map((s) => (
          <StepBeat key={s.id} step={s} start={run.startedAt} now={now} open={open === s.id} onToggle={() => setOpen(open === s.id ? null : s.id)} />
        ))}
        {over ? (
          <Beat
            icon={<span className={cn('size-2 rounded-full', BG[RUN_TONE[run.status]])} />}
            title={RUN_WORDS[run.status]}
            meta={<span className="tnum">after {long(run.endedAt! - run.startedAt)}</span>}
            line={false}
          >
            {run.output && <Code label="Returned" text={run.output} />}
          </Beat>
        ) : (
          <Beat icon={<span className="size-2 rounded-full border border-dashed border-subtle" />} title={<span className="text-muted-foreground">Not finished</span>} line={false} />
        )}
      </ol>
    </Panel>
  )
}

/** How far the run got: "3 of 5 steps, 1 sleep". */
function reached(run: RunDetail) {
  const steps = run.steps.filter((s) => s.kind === 'step').length
  const planned = run.marks.filter((m) => m.kind === 'step').length
  const waits = run.steps.length - steps
  const head = steps === planned ? `${steps} step${steps === 1 ? '' : 's'}` : `${steps} of ${planned} steps`
  return waits ? `${head}, ${waits} wait${waits === 1 ? '' : 's'}` : head
}

/** One point on the run's line: a mark on the rail, a title and its time, what it holds. */
function Beat({ icon, title, meta, line, children, onClick, open }: { icon: ReactNode; title: ReactNode; meta?: ReactNode; line?: boolean; children?: ReactNode; onClick?: () => void; open?: boolean }) {
  const Head = onClick ? 'button' : 'div'
  return (
    <li className="relative grid grid-cols-[20px_minmax(0,1fr)] gap-x-3">
      <span className="relative flex justify-center">
        <span className="z-10 mt-[7px] flex size-4 items-center justify-center rounded-full bg-card">{icon}</span>
        {line !== false && <span aria-hidden className="absolute top-6 bottom-0 left-1/2 w-px -translate-x-1/2 bg-border" />}
      </span>
      <div className="min-w-0 pb-4">
        <Head
          {...(onClick ? { type: 'button' as const, onClick, 'aria-expanded': open } : {})}
          className={cn('flex w-full min-w-0 items-center gap-3 rounded-lg py-1 text-left', onClick && '-mx-2 px-2 transition-colors hover:bg-muted/50')}
        >
          <span className="min-w-0 flex-1 truncate text-sm">{title}</span>
          {meta && <span className="shrink-0 text-xs text-muted-foreground">{meta}</span>}
          {onClick && <ChevronRight className={cn('size-4 shrink-0 text-subtle transition-transform', open && 'rotate-90')} />}
        </Head>
        {children && <div className="mt-2 flex flex-col gap-2">{children}</div>}
      </div>
    </li>
  )
}

function StepBeat({ step, start, now, open, onToggle }: { step: Step; start: number; now: number; open: boolean; onToggle: () => void }) {
  const tone = STEP_TONE[step.status]
  const tries = step.attempts.length
  const local = useLocalTime()
  const icon =
    step.kind === 'sleep' ? (
      <Hourglass className={cn('size-3.5', step.status === 'waiting' ? 'text-signal-ink' : 'text-muted-foreground')} />
    ) : step.kind === 'hook' ? (
      <Webhook className={cn('size-3.5', step.status === 'waiting' ? 'text-signal-ink' : 'text-muted-foreground')} />
    ) : step.status === 'running' || step.status === 'retrying' ? (
      <Loader2 className={cn('size-3.5 animate-spin', TEXT[tone])} />
    ) : (
      <span className={cn('size-2.5 rounded-full', BG[tone])} />
    )
  const took = (step.endedAt ?? now) - step.startedAt
  const title =
    step.kind === 'sleep' ? (
      <span>
        Sleep <span className="text-muted-foreground">{step.status === 'waiting' ? `wakes ${until(step.until!, now)}` : `${long(took)}`}</span>
      </span>
    ) : step.kind === 'hook' ? (
      <span>
        Hook {step.name && <span className="font-mono">{step.name} </span>}
        <span className="text-muted-foreground">{step.status === 'waiting' ? 'waiting to be called' : `called after ${long(took)}`}</span>
      </span>
    ) : (
      <span className="inline-flex min-w-0 items-center gap-2">
        <span className="truncate font-mono font-medium">{step.name}</span>
        {step.status !== 'done' && <Tag tone={tone === 'plain' ? 'plain' : tone}>{STEP_WORDS[step.status]}</Tag>}
        {tries > 1 && (
          <span className="text-xs text-muted-foreground">
            {step.maxAttempts > 0 ? `${tries} of ${step.maxAttempts} tries` : `${tries} tries`}
          </span>
        )}
      </span>
    )
  const meta = (
    <span className="tnum">
      <span title="When it started, from the start of the run">+{long(step.startedAt - start)}</span>
      {step.kind === 'step' && (
        <span title="How long it took, its tries together" className="ml-3 inline-block w-14 text-right text-foreground">
          {step.endedAt ? long(took) : '…'}
        </span>
      )}
    </span>
  )
  const body =
    step.kind === 'step' ? (
      <>
        {step.input && <Code label="Input" text={step.input} />}
        {step.output && <Code label="Returned" text={step.output} />}
        {step.error && <Code label="Error" text={step.error.stack ?? `${step.error.name}: ${step.error.message}`} tone="error" />}
        {step.attempts.length > 0 && <Tries step={step} />}
      </>
    ) : step.kind === 'hook' ? (
      <p className="text-xs text-muted-foreground">
        {step.token ? (
          <>
            Token <span className="font-mono text-foreground">{step.token}</span>. The run goes on when <span className="font-mono">resumeHook()</span> is called with it.
          </>
        ) : (
          <>
            The run goes on when <span className="font-mono">resumeHook()</span> is called with its token.
          </>
        )}
      </p>
    ) : (
      <p className="text-xs text-muted-foreground">
        {step.status === 'done' ? 'Slept until' : step.status === 'cancelled' ? 'Was to sleep until' : 'Until'} <span title={dateTime(step.until!)}>{local(step.until!)}</span>. A sleep costs nothing while it waits.
      </p>
    )
  return (
    <Beat icon={icon} title={title} meta={meta} onClick={onToggle} open={open}>
      {open ? body : null}
    </Beat>
  )
}

function Tries({ step }: { step: Step }) {
  const local = useLocalTime()
  return (
    <div className="rounded-xl border">
      {step.attempts.map((a, i) => (
        <div key={i} className="flex items-center gap-3 border-b px-3 py-2 text-xs last:border-b-0">
          <span className="w-12 shrink-0 text-muted-foreground">Try {i + 1}</span>
          <span className="tnum w-44 shrink-0 text-muted-foreground" title={dateTime(a.at)}>{local(a.at)}</span>
          <span className="tnum w-16 shrink-0 text-foreground">{ms(a.ms)}</span>
          <span className={cn('min-w-0 truncate', a.error ? 'text-error' : 'text-success')}>{a.error ?? 'Done'}</span>
        </div>
      ))}
    </div>
  )
}

function Code({ label, text, tone }: { label: string; text: string; tone?: 'error' }) {
  return (
    <div className="overflow-hidden rounded-xl bg-console">
      <div className="flex items-center justify-between gap-3 border-b border-console-line bg-console-bar py-1 pr-1 pl-3">
        <span className={cn('truncate text-xs', tone === 'error' ? 'text-error' : 'text-muted-foreground')}>{label}</span>
        {text && <Copyable text={text} display={<span className="sr-only">Copy</span>} />}
      </div>
      {text && <pre className="scroll-thin max-h-64 overflow-auto px-3 py-2.5 font-mono text-xs leading-relaxed text-foreground">{text}</pre>}
    </div>
  )
}

/* ── Queues ──────────────────────────────────────────────────── */

export function QueuesPage({ project }: { project: string }) {
  const { data } = useSuspenseQuery(jobsQ.topics(project))
  const header = <SectionHeader project={project} />
  if (!data.topics.length) {
    return (
      <>
        {header}
        <Empty icon={<Send className="size-5" />} title="No queues yet" code={QUEUE_EXAMPLE}>
          Topics your app sends to with <code className="font-mono text-xs text-foreground">@vercel/queue</code> show here, with the routes that take their messages. Set those routes in{' '}
          <code className="font-mono text-xs text-foreground">vercel.json</code>.
        </Empty>
      </>
    )
  }
  return (
    <>
      {header}
      <p className="mb-3 text-xs text-muted-foreground">Last 24 hours</p>
      <div className="overflow-hidden rounded-2xl bg-card shadow-card">
        <div className="hidden grid-cols-[minmax(220px,1fr)_190px_100px_110px_90px_90px_16px] gap-x-6 border-b px-5 py-2.5 text-xs font-medium text-muted-foreground md:grid">
          <span>Topic</span>
          <span>Sent</span>
          <span className="text-right">Delivered</span>
          <span className="text-right">Waiting</span>
          <span className="text-right">Retries</span>
          <span className="text-right">Gave up</span>
          <span />
        </div>
        <ol>
          {data.topics.map((t) => (
            <TopicRow key={t.name} project={project} topic={t} />
          ))}
        </ol>
      </div>
    </>
  )
}

function TopicRow({ project, topic }: { project: string; topic: Topic }) {
  const flow = workflowOf(topic.name)
  return (
    <li className="border-b last:border-b-0">
      <Link
        to="/projects/$project/workflows/queues/$topic"
        params={{ project, topic: topic.name }}
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 px-5 py-3.5 transition-colors hover:bg-muted/40 md:grid-cols-[minmax(220px,1fr)_190px_100px_110px_90px_90px_16px]"
      >
        <span className="min-w-0">
          <span className="flex items-center gap-2">
            <span className="truncate font-mono text-sm font-medium text-foreground" title={topic.name}>
              {flow === ASKS ? 'Cancel run, Run again' : (flow ?? topic.name)}
            </span>
            {flow && <Tag>Workflow</Tag>}
          </span>
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">{topic.consumers.map((c) => c.route).join(', ')}</span>
        </span>
        <span className="flex items-center gap-3">
          <Sparkline values={topic.hourly} className="h-6 w-24" label={`${topic.name}: messages an hour`} />
          <span className="tnum text-sm text-foreground">{compact(topic.sent)}</span>
        </span>
        <span className="tnum hidden text-right text-sm md:block">{compact(topic.delivered)}</span>
        <span className="hidden text-right text-sm md:block">
          <span className={cn('tnum block', topic.waiting > 100 ? 'text-warning' : 'text-foreground')}>{compact(topic.waiting)}</span>
        </span>
        <span className="tnum hidden text-right text-sm text-foreground md:block">{compact(topic.retried)}</span>
        <span className={cn('tnum hidden text-right text-sm md:block', topic.gaveUp ? 'font-medium text-error' : 'text-muted-foreground')}>{compact(topic.gaveUp)}</span>
        <ChevronRight className="hidden size-4 text-subtle md:block" />
      </Link>
    </li>
  )
}

/* ── a topic ─────────────────────────────────────────────────── */

export function TopicPage({ project, topic }: { project: string; topic: string }) {
  const { data } = useSuspenseQuery(jobsQ.topic(project, topic))
  const now = useNow(data.now, 5_000)
  const role = useRole()
  const may = changesProjects(role)
  return (
    <>
      <Link to="/projects/$project/workflows/queues" params={{ project }} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" />
        Queues
      </Link>
      <PageHeader
        title={<span className="font-mono text-2xl">{data.name}</span>}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              {data.consumers.length} consumer{data.consumers.length === 1 ? '' : 's'}
            </span>
            <span aria-hidden>·</span>
            <span>Messages kept up to 7 days</span>
          </span>
        }
        actions={
          <Button variant="outline" asChild>
            <Link to="/projects/$project/logs" params={{ project }} search={{ q: data.name, range: '24h' }}>
              <Logs />
              View logs
            </Link>
          </Button>
        }
      />

      <div className="flex flex-col gap-4">
        <Panel>
          <div className="grid grid-cols-2 gap-x-6 gap-y-5 p-5 sm:grid-cols-5">
            <Stat label="Sent, 24 hours" value={compact(data.sent)} sub={`${compact(Math.max(...data.hourly))} in the busiest hour`} />
            <Stat label="Delivered" value={compact(data.delivered)} sub={data.consumers.length > 1 ? `To ${data.consumers.length} consumers` : 'To its consumer'} />
            <Stat label="Waiting now" value={compact(data.waiting)} sub={data.waiting ? 'On the queue, or due later' : 'None waiting'} />
            <Stat label="Retries" value={compact(data.retried)} sub="Tries after a failure" />
            <Stat label="Gave up, 7 days" value={compact(data.gaveUp)} tone={data.gaveUp ? 'error' : undefined} sub={data.gaveUpList.length ? 'Below, to send again' : data.gaveUp ? 'Sent again, not delivered yet' : 'None'} />
          </div>
          <div className="border-t px-5 pt-3 pb-4">
            <Hours values={data.hourly} now={now} />
          </div>
        </Panel>

        <Panel>
          <PanelHeader title="Consumers" description="Routes that take this topic’s messages, from vercel.json. Each gets its own copy." />
          <ul>
            {data.consumers.map((c) => (
              <ConsumerRow key={c.group} c={c} now={now} />
            ))}
          </ul>
        </Panel>

        <GaveUpPanel project={project} topic={data.name} list={data.gaveUpList} now={now} may={may} />
      </div>
    </>
  )
}

/** Messages an hour across the day, oldest on the left. */
function Hours({ values, now }: { values: number[]; now: number }) {
  const max = Math.max(1, ...values)
  const hour = 3_600_000
  const first = Math.floor(now / hour) * hour - 23 * hour
  return (
    <div>
      <div className="flex h-20 items-end gap-[3px]" role="img" aria-label="Messages sent an hour, last 24 hours">
        {values.map((v, i) => (
          <span key={i} title={`${dateTime(first + i * hour)}: ${num(v)} sent`} className="flex-1 rounded-t-[3px] bg-series/70 hover:bg-series" style={{ height: `${Math.max(3, (v / max) * 100)}%` }} />
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-2xs text-subtle">
        <span>24 hours ago</span>
        <span>Now</span>
      </div>
    </div>
  )
}

function ConsumerRow({ c, now }: { c: Consumer; now: number }) {
  return (
    <li className="grid gap-x-6 gap-y-2 border-b px-5 py-4 last:border-b-0 md:grid-cols-[minmax(0,1.4fr)_repeat(3,90px)]">
      <div className="min-w-0">
        <p className="truncate font-mono text-sm font-medium text-foreground">{c.route}</p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">{retryWords(c)}</p>
        {c.lastError && (
          <p className="mt-1.5 truncate text-xs text-error" title={c.lastError.message}>
            {ago(c.lastError.at, now)}: {c.lastError.message}
          </p>
        )}
      </div>
      <Figure label="Waiting" value={compact(c.waiting)} warn={c.waiting > 100} />
      <Figure label="Running" value={c.maxConcurrency ? `${c.inFlight} of ${c.maxConcurrency}` : compact(c.inFlight)} />
      <Figure label="Average" value={c.avgMs != null ? ms(c.avgMs) : '—'} />
    </li>
  )
}

function Figure({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="md:text-right">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn('tnum mt-0.5 text-sm', warn ? 'text-warning' : 'text-foreground')}>{value}</p>
    </div>
  )
}

function GaveUpPanel({ project, topic, list, now, may }: { project: string; topic: string; list: GaveUp[]; now: number; may: boolean }) {
  const client = useQueryClient()
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)

  const resend = async (refs: string[]) => {
    setBusy(refs.length === 1 ? refs[0]! : '*')
    try {
      const r = await askJobs<{ sent: number; gone: string[] }>({ op: 'resend', project, topic, refs })
      if (r.gone?.length) toast.warning(r.sent ? `${r.sent} sent again, ${r.gone.length} no longer kept` : 'No longer kept', { description: 'A message is kept 7 days after it was given up on.' })
      else toast.success(refs.length === 1 ? 'Sent again' : `${refs.length} messages sent again`, { description: 'Each goes back to the consumer that gave up on it, with its tries reset.' })
      void client.invalidateQueries({ queryKey: ['jobs', project] })
      return true
    } catch (e) {
      failed('Not sent again', e)
      return false
    } finally {
      setBusy(null)
    }
  }

  return (
    <Panel>
      <PanelHeader
        title="Gave up"
        description="Messages whose last try failed, kept 7 days. Send one again once the problem is fixed."
        actions={
          may &&
          list.length > 1 && (
            <Button variant="outline" size="sm" disabled={busy != null} onClick={() => setConfirm(true)}>
              {busy === '*' ? <Loader2 className="animate-spin" /> : <Send />}
              Send all again
            </Button>
          )
        }
      />
      {!list.length ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">None in the last 7 days.</p>
      ) : (
        <ul>
          {list.map((m) => (
            <li key={m.ref} className="border-b last:border-b-0">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 px-5 py-3 md:grid-cols-[minmax(0,1fr)_110px_120px_auto]">
                <button type="button" onClick={() => setOpen(open === m.ref ? null : m.ref)} aria-expanded={open === m.ref} className="flex min-w-0 items-start gap-2 text-left">
                  <ChevronRight className={cn('mt-0.5 size-4 shrink-0 text-subtle transition-transform', open === m.ref && 'rotate-90')} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-error" title={m.error}>
                      {m.error}
                    </span>
                    <span className="mt-0.5 block truncate font-mono text-2xs text-subtle">
                      {m.id} · {bytes(m.bytes)}
                    </span>
                  </span>
                </button>
                <span className="hidden text-sm text-muted-foreground md:block">{m.attempts} tries</span>
                <span className="hidden text-sm md:block">
                  <span className="tnum block text-foreground">{ago(m.at, now)}</span>
                  <span className="tnum block text-xs text-muted-foreground">goes {until(m.expiresAt, now)}</span>
                </span>
                {may ? (
                  <Button variant="ghost" size="sm" disabled={busy != null} onClick={() => void resend([m.ref])}>
                    {busy === m.ref ? <Loader2 className="animate-spin" /> : <Send />}
                    Send again
                  </Button>
                ) : (
                  <span />
                )}
              </div>
              {open === m.ref && (
                <div className="px-5 pb-4 pl-11">
                  <Code label="Message" text={m.preview} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {confirm && (
        <ConfirmDialog
          title="Send all again"
          description={`${list.length} messages go back on ${topic}, each to the consumer that gave up on it, with its tries reset.`}
          label="Send all again"
          busy="Sending…"
          onClose={() => setConfirm(false)}
          onConfirm={() => resend(list.map((m) => m.ref))}
        />
      )}
    </Panel>
  )
}

/* ── loading ─────────────────────────────────────────────────── */

export function JobsSuspense({ children }: { children: ReactNode }) {
  return <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-muted/40" />}>{children}</Suspense>
}
