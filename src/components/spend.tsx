/*
 * Spend protection (C15): Team settings → Spend, the banner every page shows
 * while something is paused, a paused project's own notice, and the budget
 * line under Usage's figure. The routers count every cost as it's spent and pause a
 * project the moment a budget is reached (crates/router/src/budgets.rs); a
 * pause is only ever undone here, by hand, or with `forkrail spend resume`.
 * Every change goes through the control function (crates/cli/src/spend.rs).
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useHydrated } from '@tanstack/react-router'
import { useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { CirclePause, Ellipsis, Gauge, Loader2, Play, TriangleAlert, X, Zap } from 'lucide-react'
import { toast } from 'sonner'

import { askSpend, q } from '#/lib/api'
import { ago, dateTime, usd, usdShort, useNow } from '#/lib/format'
import { useRole } from '#/lib/roles'
import {
  DEFAULT_DOLLARS,
  FAST_SHARE,
  MAX_DOLLARS,
  type ProjectSpendState,
  type SpendOp,
  type SpendState,
  installOver,
  installSpent,
  monthPaceOf,
  nextStep,
  pauseWords,
  projectStates,
  share,
} from '#/lib/spend'
import { cn } from '#/lib/utils'
import { Panel, PanelHeader, Tag } from './common'
import { InfoTip } from './firewall-section'
import { ProjectName } from './project-name'
import { SaveButton, SettingCard } from './settings'
import { ConfirmDialog } from './staged'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown-menu'
import { InputGroup, InputGroupAddon, InputGroupInput } from './ui/input-group'
import { Skeleton } from './ui/skeleton'
import { Switch } from './ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'

/** Dollars to the cent; a cost too small for one still shows as something. */
const money = (v: number) => (v > 0 && v < 0.005 ? '<$0.01' : usd(v))

const OWNERS = "An owner of the team sets the budgets and pauses or resumes projects."

function failed(what: string, e: unknown) {
  toast.error(what, { description: e instanceof Error ? e.message : String(e), duration: 15_000 })
}

/** Ask the control function, then read the settings and the month again. Resolves false if it was refused. */
function useSpendOp() {
  const client = useQueryClient()
  return async (op: SpendOp, done: string, description?: string, what = 'Nothing changed') => {
    try {
      await askSpend(op)
      await client.invalidateQueries({ queryKey: ['spend'] })
      toast.success(done, description ? { description } : undefined)
      return true
    } catch (e) {
      failed(what, e)
      return false
    }
  }
}

/** A dollar amount typed in a field: a number from 0 up, or null while it isn't one. */
function parseDollars(text: string): number | null {
  const t = text.replace(/[$,\s]/g, '')
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null
  const v = Number(t)
  return v <= MAX_DOLLARS ? v : null
}

function DollarInput({ value, onChange, disabled, label, className }: { value: string; onChange: (v: string) => void; disabled?: boolean; label: string; className?: string }) {
  return (
    <InputGroup className={cn('w-40', className)}>
      <InputGroupAddon>$</InputGroupAddon>
      <InputGroupInput
        value={value}
        onChange={(e) => onChange(e.target.value)}
        inputMode="decimal"
        aria-label={label}
        aria-invalid={value !== '' && parseDollars(value) == null}
        disabled={disabled}
        className="display text-base tabular-nums"
        autoComplete="off"
      />
    </InputGroup>
  )
}

/**
 * How far a month's spend is through a budget: the bar fills with it, marks at
 * 50 and 75% (the team hears at each) and the end, and a lighter part runs on
 * to where the month comes at its pace.
 */
function BudgetBar({ spent, budget, pace, className }: { spent: number; budget: number; pace?: number; className?: string }) {
  const of = (v: number) => (budget > 0 ? Math.min(100, (v / budget) * 100) : v > 0 ? 100 : 0)
  const filled = of(spent)
  const ahead = pace != null ? Math.max(filled, of(pace)) : filled
  const tone = filled >= 100 ? 'bg-error' : filled >= 75 ? 'bg-warning' : 'bg-series'
  return (
    <div className={cn('relative h-2.5 overflow-hidden rounded-full bg-muted', className)} role="img" aria-label={`${Math.round(filled)}% of the budget spent`}>
      {ahead > filled && <span className={cn('absolute inset-y-0 left-0 opacity-25', tone)} style={{ width: `${ahead}%` }} />}
      <span className={cn('absolute inset-y-0 left-0 rounded-full', tone)} style={{ width: `${Math.max(filled, spent > 0 ? 1 : 0)}%` }} />
      {[50, 75].map((m) => (
        <span key={m} className="absolute inset-y-0 w-px bg-card/80" style={{ left: `${m}%` }} />
      ))}
    </div>
  )
}

/* ── the banner ──────────────────────────────────────────────── */

/** On a paused project's own pages, and nowhere else: why, the way back, and an ✕ that hides it
 * for this pause (a new pause shows it again). */
export function ProjectPausedNotice({ project }: { project: string }) {
  // The browser can have the spend before the server drew this without it: only drawn once hydrated.
  const hydrated = useHydrated()
  const { data } = useQuery(q.spend())
  const state = data ? projectStates(data).find((s) => s.project === project) : undefined
  const p = state?.paused
  const key = `forkrail.spend.notice.${project}`
  const which = p ? `${p.why}|${p.at ?? ''}` : ''
  // Read after mounting: the server has no storage, and a private window may refuse it.
  const [hidden, setHidden] = useState<string | null>(null)
  useEffect(() => {
    try {
      setHidden(localStorage.getItem(key))
    } catch {
      setHidden(null)
    }
  }, [key])
  if (!hydrated || !state || !p || hidden === which) return null
  const hide = () => {
    setHidden(which)
    try {
      localStorage.setItem(key, which)
    } catch {
      // Hidden until the page is left, then.
    }
  }
  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 pt-4 md:px-8 md:pt-6">
      <div className="flex items-center gap-3 rounded-xl border border-error/40 bg-muted/40 px-4 py-2.5 text-sm" role="status">
        <CirclePause className="size-4 shrink-0 text-error" />
        <p className="min-w-0 flex-1">
          <span className="font-medium">{pausedLine(p)}.</span>
          <span className="text-muted-foreground">
            {' '}
            Nothing of it is served until it's resumed.{state.over ? ' It is over its budget: raise the budget first.' : ''}
          </span>
        </p>
        <Link to="/settings/spend" className="shrink-0 text-sm font-medium text-foreground underline-offset-4 hover:underline">
          {state.over ? 'Raise and resume' : 'Resume'}
        </Link>
        <Button variant="ghost" size="icon-sm" aria-label="Hide this notice" onClick={hide}>
          <X />
        </Button>
      </div>
    </div>
  )
}

/** "Paused by hand since Nov 19, 19:07 UTC", or "Paused since …: the team budget is reached". */
function pausedLine(p: { why: string; at: string | null }) {
  const since = p.at ? ` since ${dateTime(Date.parse(p.at))}` : ''
  return p.why === 'manual' ? `Paused by hand${since}` : `Paused${since}: ${pauseWords(p.why).toLowerCase()}`
}

/** Beside a paused project's name in lists: an icon alone, its words on hover. */
export function PausedMark({ project, className }: { project: string; className?: string }) {
  const { data } = useQuery(q.spend())
  const p = data ? projectStates(data).find((s) => s.project === project)?.paused : undefined
  if (!p) return null
  const words = pausedLine(p)
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span role="img" aria-label={words} tabIndex={0} className={cn('relative z-10 inline-flex size-5 shrink-0 items-center justify-center rounded-full text-error outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', className)}>
          <CirclePause className="size-4" />
        </span>
      </TooltipTrigger>
      <TooltipContent>{words}</TooltipContent>
    </Tooltip>
  )
}

/* ── Usage's budget line ─────────────────────────────────────── */

/**
 * Under Usage's figure: how much of the team budget the month has used, by the
 * routers' own count (what pauses), and the way to the setting. Nothing while
 * the month can't be read.
 */
export function UsageBudget() {
  const { data } = useQuery(q.spend())
  if (!data) return <Skeleton className="mt-2.5 h-4 w-44" />
  if (!data.spent.read) return null
  const budget = data.view.install_dollars
  const link = 'font-medium text-foreground underline-offset-4 hover:underline'
  if (budget == null)
    return (
      <p className="mt-2 text-xs text-muted-foreground">
        No team budget.{' '}
        <Link to="/settings/spend" className={link}>
          Set one
        </Link>
      </p>
    )
  const spent = installSpent(data.spent)
  return (
    <div className="mt-2.5 max-w-56">
      <p className="text-xs whitespace-nowrap text-muted-foreground">
        {share(spent, budget)}% of the{' '}
        <Link to="/settings/spend" className={link}>
          {usdShort(budget)} team budget
        </Link>
      </p>
      <BudgetBar spent={spent} budget={budget} className="mt-1.5 h-1" />
    </div>
  )
}

/* ── Team settings → Spend ───────────────────────────────────── */

export function SpendSettings() {
  const { data } = useSuspenseQuery(q.spend())
  return (
    <div className="flex flex-col gap-6">
      {!data.spent.read && (
        <p className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            <span className="font-medium">This month's spend can't be read here</span>
            <span className="text-muted-foreground">{data.spent.error ? `: ${data.spent.error}` : '.'} The routers keep counting and pausing on their own.</span>
          </span>
        </p>
      )}
      <InstallBudgetCard data={data} />
      <ProjectsSpendCard data={data} />
    </div>
  )
}

function InstallBudgetCard({ data }: { data: SpendState }) {
  const role = useRole()
  const owner = role === 'Owner'
  const send = useSpendOp()
  const now = useNow(data.now, 60_000)
  const budget = data.view.install_dollars
  const [draft, setDraft] = useState(budget != null ? String(budget) : '')
  const [busy, setBusy] = useState(false)
  const typed = parseDollars(draft)
  const dirty = typed != null && typed !== budget
  const spent = installSpent(data.spent)
  const pace = monthPaceOf(spent, data.spent, now)
  const pct = share(spent, budget)
  const over = installOver(data)
  const exempt = data.view.projects.filter((p) => p.exempt).map((p) => p.project)

  const save = async () => {
    if (typed == null) return
    setBusy(true)
    const below = typed <= spent
    await send(
      { op: 'set_install', dollars: typed },
      `Monthly budget set to ${money(typed)}`,
      below ? "That's no more than this month has spent: every project not kept running pauses within a second." : 'From now on it stays as you set it.',
      "The budget wasn't saved",
    )
    setBusy(false)
  }

  return (
    <SettingCard
      title="Team budget"
      description={
        <span className="inline-flex items-center gap-1.5">
          What all your projects may spend in a month.
          <InfoTip label="About the team budget">
            Everything Usage counts as usage, for the calendar month in UTC: functions, data transfer and builds as they're spent, and storage, the database and the dashboard's actions from
            AWS's own figures every hour. When it's reached, every project not kept running is paused at once: no function runs and no file is served, so nothing more is spent. Fixed costs (the
            routers, the accelerator and the analytics box) aren't in it: they're the same every month.
          </InfoTip>
        </span>
      }
      hint={
        owner ? (
          data.view.install_auto ? (
            <>
              It's the default while nobody sets one: a month that ends at 90% or more raises the next month's to {money(nextStep(budget ?? DEFAULT_DOLLARS))}. Saving your own stops that.
            </>
          ) : (
            'Owners get a notification and an email at 50%, 75% and 100%.'
          )
        ) : (
          OWNERS
        )
      }
      action={owner ? <SaveButton dirty={dirty} busy={busy} onClick={() => void save()} /> : undefined}
    >
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div>
          <p className="text-xs font-medium text-muted-foreground">Spent this month</p>
          <p className={cn('display mt-1.5 text-3xl leading-none', over && 'text-error')}>
            {data.spent.read ? money(spent) : '–'}
            {budget != null && <span className="text-base text-muted-foreground"> of {money(budget)}</span>}
          </p>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {data.spent.read ? (
              <>
                {pct != null ? `${pct}% · ` : ''}on pace for {money(pace)} by {dateTime(data.spent.to - 1).split(',')[0]}
              </>
            ) : (
              'unknown for now'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.view.install_auto && <Tag tone="signal">The default, grows by itself</Tag>}
          {budget == null && <Tag tone="warning">No team budget: nothing pauses for the team's spend</Tag>}
          {over && <Tag tone="error">Reached: projects paused</Tag>}
          {owner && <DollarInput value={draft} onChange={setDraft} disabled={busy} label="Monthly budget in dollars" />}
        </div>
      </div>
      {budget != null && data.spent.read && <BudgetBar spent={spent} budget={budget} pace={pace} className="mt-4" />}
      {budget != null && typed != null && dirty && typed <= spent && (
        <p className="mt-3 rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-xs">That's no more than this month has spent: saving it pauses every project not kept running within a second.</p>
      )}
      {exempt.length > 0 && (
        <p className="mt-4 text-xs text-muted-foreground">
          Kept running when it's reached: {exempt.join(', ')}. Their own spend still counts toward it.
        </p>
      )}
    </SettingCard>
  )
}

/** Projects shown at first, and added by each Load more. */
const PAGE = 10

type Dialogs =
  | { kind: 'budget'; state: ProjectSpendState }
  | { kind: 'pause'; state: ProjectSpendState }
  | { kind: 'resume'; state: ProjectSpendState }
  | { kind: 'resume-all' }
  | null

function ProjectsSpendCard({ data }: { data: SpendState }) {
  const role = useRole()
  const owner = role === 'Owner'
  const send = useSpendOp()
  const now = useNow(data.now, 60_000)
  const [open, setOpen] = useState<Dialogs>(null)
  const [limit, setLimit] = useState(PAGE)
  const states = useMemo(() => projectStates(data), [data])
  const paused = states.filter((s) => s.paused)
  // Paused first, then those with a budget of their own, then the most spent; ten at a time.
  const order = [...states].sort(
    (a, b) => Number(!!b.paused) - Number(!!a.paused) || Number(b.budget != null) - Number(a.budget != null) || b.spent - a.spent || a.project.localeCompare(b.project),
  )
  const shown = order.slice(0, limit)
  const hidden = order.length - shown.length
  const installBudget = data.view.install_dollars

  return (
    <Panel className="overflow-hidden">
      <PanelHeader
        title="Projects"
        description="Each project's spend this month and its own budget, if it has one. Its spend counts toward the team budget too."
        actions={
          owner && paused.length > 0 ? (
            <Button size="sm" onClick={() => setOpen({ kind: 'resume-all' })}>
              <Play />
              Resume all…
            </Button>
          ) : undefined
        }
      />
      <div className="divide-y">
        {shown.map((s) => (
          <ProjectRow key={s.project} s={s} owner={owner} now={now} installBudget={installBudget} onOpen={setOpen} send={send} />
        ))}
        {shown.length === 0 && <p className="px-5 py-6 text-sm text-muted-foreground">Nothing has spent anything yet this month.</p>}
      </div>
      {hidden > 0 && (
        <div className="border-t px-5 py-3">
          <Button variant="ghost" size="sm" onClick={() => setLimit((n) => n + PAGE)}>
            Load more
            <span className="text-muted-foreground">{hidden} left</span>
          </Button>
        </div>
      )}
      {!owner && <p className="border-t bg-muted/40 px-5 py-3 text-xs text-muted-foreground">{OWNERS}</p>}
      {open?.kind === 'budget' && <BudgetDialog state={open.state} onClose={() => setOpen(null)} send={send} />}
      {open?.kind === 'pause' && (
        <ConfirmDialog
          title={`Pause ${open.state.project}?`}
          description="Every deployment of it, previews too, answers 503 DEPLOYMENT_PAUSED at once: no function runs and no file is served, so it spends nothing more. It stays paused until someone resumes it."
          label="Pause"
          busy="Pausing…"
          destructive
          onConfirm={() => send({ op: 'pause', projects: [open.state.project] }, `${open.state.project} is paused`, 'Its hosts answer 503 within a second.', "It wasn't paused")}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === 'resume' && (
        <ConfirmDialog
          title={`Resume ${open.state.project}?`}
          description={<ResumeWords states={[open.state]} />}
          label="Resume"
          busy="Resuming…"
          onConfirm={() => send({ op: 'resume', projects: [open.state.project] }, `${open.state.project} is resumed`, open.state.over ? 'It is still over a budget, so the routers pause it again.' : 'It serves again within a second.', "It wasn't resumed")}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === 'resume-all' && <ResumeAllDialog paused={paused} onClose={() => setOpen(null)} send={send} />}
    </Panel>
  )
}

function ProjectRow({
  s,
  owner,
  now,
  installBudget,
  onOpen,
  send,
}: {
  s: ProjectSpendState
  owner: boolean
  now: number
  installBudget: number | null
  onOpen: (d: Dialogs) => void
  send: ReturnType<typeof useSpendOp>
}) {
  const [exempting, setExempting] = useState(false)
  const pct = share(s.spent, s.budget)
  return (
    <div
      className={cn(
        'grid items-center gap-x-4 px-5 py-3 lg:gap-x-5',
        // The same columns on every row, so the figures line up.
        owner ? 'grid-cols-[minmax(0,1fr)_6rem_2rem] sm:grid-cols-[minmax(0,1fr)_6rem_7.5rem] lg:grid-cols-[minmax(0,1fr)_9rem_6rem_7.5rem]' : 'grid-cols-[minmax(0,1fr)_6rem] lg:grid-cols-[minmax(0,1fr)_9rem_6rem]',
      )}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/projects/$project" params={{ project: s.project }} className="truncate font-medium hover:underline">
            <ProjectName id={s.project} />
          </Link>
          {s.paused && (
            <Tag tone="error">
              <CirclePause />
              Paused
            </Tag>
          )}
          {s.fast && !s.paused && (
            <Tag tone="warning" title={`More than ${FAST_SHARE * 100}% of its monthly budget in the last hour`}>
              <Zap />
              Spending fast
            </Tag>
          )}
          {s.exempt && <Tag tone="signal">Kept running</Tag>}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {s.paused ? (
            <>
              {pauseWords(s.paused.why)}
              {s.paused.at ? `, ${ago(Date.parse(s.paused.at), now)}` : ''}
              {!s.paused.recorded ? ' (being recorded)' : ''}
              {s.paused.recorded && s.over ? '; still over a budget' : ''}
            </>
          ) : s.budget != null ? (
            `Own budget ${money(s.budget)}${pct != null ? `, ${pct}% spent` : ''}`
          ) : installBudget != null ? (
            'Team budget'
          ) : (
            'No budget'
          )}
        </p>
      </div>
      <div className="hidden lg:block">{s.budget != null && <BudgetBar spent={s.spent} budget={s.budget} />}</div>
      <div className="text-right">
        <p className="display text-base leading-none tabular-nums">{money(s.spent)}</p>
        <p className="mt-1 text-xs text-subtle">{s.hour > 0 ? `${money(s.hour)} last hour` : 'this month'}</p>
      </div>
      {owner && (
      <div className="flex justify-end gap-1">
        {s.paused?.recorded && (
          <Button size="sm" variant="outline" className="hidden sm:inline-flex" onClick={() => onOpen({ kind: 'resume', state: s })}>
            Resume
          </Button>
        )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Spend settings of ${s.project}`} disabled={exempting}>
                {exempting ? <Loader2 className="animate-spin" /> : <Ellipsis />}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuItem onSelect={() => onOpen({ kind: 'budget', state: s })}>
                <Gauge />
                {s.budget != null ? 'Change its budget…' : 'Give it a budget…'}
              </DropdownMenuItem>
              {s.budget != null && (
                <DropdownMenuItem onSelect={() => void send({ op: 'set_project', project: s.project, dollars: null }, `${s.project} has no budget of its own`, "The team budget still applies.", "The budget wasn't removed")}>
                  Remove its budget
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onSelect={(e) => {
                  e.preventDefault()
                  setExempting(true)
                  void send(
                    { op: 'exempt', project: s.project, exempt: !s.exempt },
                    s.exempt ? `${s.project} pauses with the team budget again` : `${s.project} keeps running when the team budget is reached`,
                    s.exempt ? undefined : 'Its own budget, if it has one, still pauses it.',
                  ).finally(() => setExempting(false))
                }}
                className="items-start"
              >
                <Switch checked={s.exempt} className="pointer-events-none mt-0.5" tabIndex={-1} aria-hidden />
                <span className="text-sm leading-snug">Keep running when the team budget is reached</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {s.paused?.recorded ? (
                <DropdownMenuItem onSelect={() => onOpen({ kind: 'resume', state: s })}>
                  <Play />
                  Resume…
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem variant="destructive" onSelect={() => onOpen({ kind: 'pause', state: s })}>
                  <CirclePause />
                  Pause now…
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
      </div>
      )}
    </div>
  )
}

/** What resuming does, and a warning for any that are still over a budget. */
function ResumeWords({ states }: { states: ProjectSpendState[] }) {
  const over = states.filter((s) => s.over)
  return (
    <>
      Its deployments serve again within a second.
      {over.length > 0 && (
        <span className="mt-3 flex items-start gap-2 rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-xs text-foreground">
          <TriangleAlert className="mt-px size-4 shrink-0 text-warning" />
          <span>
            {over.map((s) => s.project).join(', ')} {over.length === 1 ? 'is' : 'are'} still at or over {over.some((s) => s.over === 'install_budget') ? "the team budget" : 'its own budget'}: the routers pause{' '}
            {over.length === 1 ? 'it' : 'them'} again within a second. Raise the budget first.
          </span>
        </span>
      )}
    </>
  )
}

function ResumeAllDialog({ paused, onClose, send }: { paused: ProjectSpendState[]; onClose: () => void; send: ReturnType<typeof useSpendOp> }) {
  const recorded = paused.filter((s) => s.paused?.recorded)
  const [keep, setKeep] = useState<string[]>([])
  const going = recorded.filter((s) => !keep.includes(s.project))
  return (
    <ConfirmDialog
      title="Resume paused projects"
      description="Every paused project serves again within a second, but those you keep paused (a project someone is targeting, say)."
      label={keep.length ? `Resume ${going.length}` : 'Resume all'}
      busy="Resuming…"
      disabled={!going.length}
      wide
      onConfirm={() =>
        send(
          keep.length ? { op: 'resume', keep } : { op: 'resume' },
          `${going.length} project${going.length === 1 ? '' : 's'} resumed`,
          keep.length ? `${keep.length} kept paused.` : undefined,
          'Nothing was resumed',
        )
      }
      onClose={onClose}
    >
      <ul className="max-h-72 divide-y overflow-y-auto rounded-xl border">
        {recorded.map((s) => {
          const kept = keep.includes(s.project)
          return (
            <li key={s.project}>
              <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  <span className={cn('font-medium', kept && 'text-muted-foreground')}>{s.project}</span>
                  <span className="block text-xs text-muted-foreground">{pauseWords(s.paused!.why)}</span>
                </span>
                {s.over && !kept && <Tag tone="warning">Still over a budget</Tag>}
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Checkbox checked={kept} onCheckedChange={(v) => setKeep((k) => (v ? [...k, s.project] : k.filter((x) => x !== s.project)))} />
                  Keep paused
                </span>
              </label>
            </li>
          )
        })}
      </ul>
      {paused.length > recorded.length && (
        <p className="text-xs text-muted-foreground">
          {paused.length - recorded.length} more {paused.length - recorded.length === 1 ? 'is' : 'are'} paused by a budget reached a moment ago and not recorded yet: raise the budget to let them serve.
        </p>
      )}
      <ResumeWordsOnly states={going} />
    </ConfirmDialog>
  )
}

function ResumeWordsOnly({ states }: { states: ProjectSpendState[] }) {
  const over = states.filter((s) => s.over)
  if (!over.length) return null
  return (
    <p className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-xs">
      <TriangleAlert className="mt-px size-4 shrink-0 text-warning" />
      {over.length} of them {over.length === 1 ? 'is' : 'are'} still at or over a budget: the routers pause {over.length === 1 ? 'it' : 'them'} again within a second. Raise the budget first.
    </p>
  )
}

function BudgetDialog({ state, onClose, send }: { state: ProjectSpendState; onClose: () => void; send: ReturnType<typeof useSpendOp> }) {
  const [draft, setDraft] = useState(state.budget != null ? String(state.budget) : '')
  const typed = parseDollars(draft)
  const below = typed != null && typed <= state.spent
  return (
    <ConfirmDialog
      title={`${state.project}'s monthly budget`}
      description={
        <>
          It pauses {state.project} alone when reached; its spend still counts toward the team budget too. {state.project} has spent {money(state.spent)} this month.
        </>
      }
      label="Save"
      busy="Saving…"
      disabled={typed == null}
      onConfirm={() =>
        send(
          { op: 'set_project', project: state.project, dollars: typed! },
          `${state.project}'s budget is ${money(typed!)}`,
          below ? 'That is no more than it has spent: it pauses within a second.' : state.paused?.recorded ? 'It stays paused until it is resumed.' : undefined,
          "The budget wasn't saved",
        )
      }
      onClose={onClose}
    >
      <div className="flex items-center gap-3">
        <DollarInput value={draft} onChange={setDraft} label={`${state.project}'s monthly budget in dollars`} />
        <span className="text-sm text-muted-foreground">a month</span>
        <InfoTip>A budget in dollars of the project's usage in a calendar month (UTC), at list price, as it's counted for the team budget.</InfoTip>
      </div>
      {below && <p className="rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-xs">That's no more than it has spent this month: saving it pauses {state.project} within a second.</p>}
    </ConfirmDialog>
  )
}

export function SpendSettingsPending(): ReactNode {
  return (
    <div className="flex flex-col gap-6">
      <Skeleton className="h-72 rounded-2xl" />
      <Skeleton className="h-96 rounded-2xl" />
    </div>
  )
}
