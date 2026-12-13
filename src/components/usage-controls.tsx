import { useEffect, useMemo, useState } from 'react'
import { Boxes, Calendar, Check, ChevronDown, Layers, Loader2, Search, X } from 'lucide-react'

import type { UsageEnv, UsageQuery } from '#/lib/data/types'
import { usd } from '#/lib/format'
import {
  USAGE_ENVS,
  USAGE_ROLLING,
  billingMonths,
  isoDateOf,
  parseIsoDate,
  resolveUsageWindow,
  type UsageRolling,
} from '#/lib/usage'
import { cn } from '#/lib/utils'
import { Tag } from './common'
import { ProjectLogo } from './project-logo'
import { ProjectName, useProjectTitles } from './project-name'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { InputGroup, InputGroupAddon, InputGroupInput } from './ui/input-group'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'

const money = (v: number) => (v > 0 && v < 0.005 ? '<$0.01' : usd(v))

export type UsageNav = {
  setPeriod: (period: string | undefined, custom?: { from: string; to: string }) => void
  setEnv: (env: UsageEnv) => void
  setProjects: (projects: string[]) => void
}

/**
 * Top-right scope controls for the Usage page: billing period / custom date
 * range, environment (Production / Preview), and single/multi-project picker.
 * Placed above the KPI strip so every control scopes the figures, chart and
 * breakdown below it in a clear top-down hierarchy.
 */
export function UsageControls({
  query,
  now,
  allProjects,
  nav,
  loading = false,
}: {
  query: UsageQuery
  now: number
  allProjects: { project: string; usd: number }[]
  nav: UsageNav
  loading?: boolean
}) {
  return (
    <>
      <PeriodPicker query={query} now={now} onChange={nav.setPeriod} loading={loading} />
      <EnvironmentPicker value={query.env ?? 'all'} onChange={nav.setEnv} />
      <ProjectsPicker allProjects={allProjects} selected={query.projects ?? []} onChange={nav.setProjects} />
    </>
  )
}

/* ── billing period & custom date range ──────────────────────── */

function PeriodPicker({
  query,
  now,
  onChange,
  loading,
}: {
  query: UsageQuery
  now: number
  onChange: (period: string | undefined, custom?: { from: string; to: string }) => void
  loading: boolean
}) {
  const [open, setOpen] = useState(false)
  const w = useMemo(() => resolveUsageWindow(query, now), [query, now])
  const months = useMemo(() => billingMonths(now, 6), [now])
  const todayIso = isoDateOf(now)
  const oldestIso = useMemo(() => {
    const d = new Date(now)
    return isoDateOf(Date.UTC(d.getUTCFullYear() - 1, d.getUTCMonth(), 1))
  }, [now])

  const [draftFrom, setDraftFrom] = useState(w.startDate)
  const [draftTo, setDraftTo] = useState(w.endDate)

  useEffect(() => {
    if (open) {
      setDraftFrom(w.startDate)
      setDraftTo(w.endDate)
    }
  }, [open, w.startDate, w.endDate])

  const parsedFrom = parseIsoDate(draftFrom)
  const parsedTo = parseIsoDate(draftTo)
  const validCustom = parsedFrom != null && parsedTo != null && parsedFrom <= parsedTo && draftTo <= todayIso
  const changedCustom = draftFrom !== w.startDate || draftTo !== w.endDate || w.kind !== 'custom'
  const highlighted = !w.isCurrentMonth

  const pickMonth = (key: string, current: boolean) => {
    onChange(current ? undefined : key)
    setOpen(false)
  }

  const pickRolling = (r: UsageRolling) => {
    onChange(r)
    setOpen(false)
  }

  const applyCustom = () => {
    if (!validCustom) return
    onChange('custom', { from: draftFrom, to: draftTo })
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          aria-label="Billing period or date range"
          className={cn(
            'max-w-64 font-normal',
            highlighted && 'border-signal-line bg-signal-soft text-signal-ink hover:bg-signal-soft aria-expanded:bg-signal-soft',
          )}
        >
          {loading ? (
            <Loader2 className={cn('animate-spin', highlighted ? 'text-signal-ink' : 'text-muted-foreground')} aria-label="Loading period" />
          ) : (
            <Calendar className={cn(!highlighted && 'text-muted-foreground')} />
          )}
          <span className="truncate font-medium">{w.label}</span>
          <ChevronDown className={cn(!highlighted && 'text-muted-foreground')} />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={16} className="w-[332px] gap-0 p-0">
        <div className="p-2">
          <p className="px-2.5 pt-1 pb-1.5 text-2xs font-medium tracking-wide text-subtle uppercase">Billing periods</p>
          <div className="flex flex-col gap-0.5">
            {months.map((m) => {
              const active = w.kind === 'month' && w.periodKey === m.key
              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => pickMonth(m.key, m.current)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-muted',
                    active && 'bg-muted/80 font-medium text-foreground',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span>{m.label}</span>
                    {m.current && (
                      <Tag tone="signal" className="h-[18px] px-1.5 text-2xs">
                        Current
                      </Tag>
                    )}
                  </span>
                  <span className="tnum ml-auto text-xs text-muted-foreground">{m.range}</span>
                  <Check className={cn('size-3.5 shrink-0 text-signal-ink', !active && 'opacity-0')} aria-hidden />
                </button>
              )
            })}
          </div>
        </div>

        <div className="border-t px-3 py-2.5">
          <p className="mb-2 text-2xs font-medium tracking-wide text-subtle uppercase">Rolling window</p>
          <div className="grid grid-cols-3 gap-1.5">
            {USAGE_ROLLING.map((r) => {
              const active = w.kind === 'rolling' && w.periodKey === r.value
              return (
                <button
                  key={r.value}
                  type="button"
                  onClick={() => pickRolling(r.value)}
                  className={cn(
                    'rounded-full border px-2.5 py-1.5 text-center text-xs font-medium transition-colors',
                    active
                      ? 'border-signal-line bg-signal-soft text-signal-ink'
                      : 'border-input bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  {r.label.replace('Last ', '')}
                </button>
              )
            })}
          </div>
        </div>

        <div className="border-t bg-muted/30 p-3">
          <p className="mb-2 text-2xs font-medium tracking-wide text-subtle uppercase">Custom date range (UTC)</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-2xs text-muted-foreground">From</span>
              <input
                type="date"
                value={draftFrom}
                min={oldestIso}
                max={draftTo || todayIso}
                onChange={(e) => setDraftFrom(e.target.value)}
                className="tnum h-8 w-full rounded-xl border border-input bg-card px-2.5 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-2xs text-muted-foreground">To</span>
              <input
                type="date"
                value={draftTo}
                min={draftFrom || oldestIso}
                max={todayIso}
                onChange={(e) => setDraftTo(e.target.value)}
                className="tnum h-8 w-full rounded-xl border border-input bg-card px-2.5 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              />
            </label>
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <span className="text-2xs text-subtle">{validCustom ? 'Up to 93 days, inclusive' : 'Start must be on or before end'}</span>
            <Button size="sm" disabled={!validCustom || !changedCustom} onClick={applyCustom}>
              Apply
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/* ── environment (Production / Preview / All) ────────────────── */

function EnvironmentPicker({ value, onChange }: { value: UsageEnv; onChange: (env: UsageEnv) => void }) {
  const active = value !== 'all'
  return (
    <Select value={value} onValueChange={(v) => onChange(v as UsageEnv)}>
      <SelectTrigger
        aria-label="Environment"
        className={cn(
          'w-[184px] gap-2',
          active && 'border-signal-line bg-signal-soft font-medium text-signal-ink dark:hover:bg-signal-soft',
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Layers className={cn('size-4 shrink-0', active ? 'text-signal-ink' : 'text-muted-foreground')} />
          <SelectValue />
        </span>
      </SelectTrigger>
      <SelectContent position="popper" align="end" sideOffset={4} className="p-1">
        {USAGE_ENVS.map((e) => (
          <SelectItem key={e.value} value={e.value}>
            {e.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/* ── single / multi-project selector ─────────────────────────── */

function ProjectsPicker({
  allProjects,
  selected,
  onChange,
}: {
  allProjects: { project: string; usd: number }[]
  selected: string[]
  onChange: (projects: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const [find, setFind] = useState('')
  const title = useProjectTitles()

  const list = useMemo(() => {
    // Keep any already-selected project visible even if its cost in this slice is $0.
    const seen = new Set(allProjects.map((p) => p.project))
    const merged = [...allProjects, ...selected.filter((s) => !seen.has(s)).map((project) => ({ project, usd: 0 }))]
    const needle = find.trim().toLowerCase()
    if (!needle) return merged
    return merged.filter((p) => p.project.toLowerCase().includes(needle) || title(p.project).toLowerCase().includes(needle))
  }, [allProjects, selected, find, title])

  const selectedSet = useMemo(() => new Set(selected), [selected])
  const selectedUsd = useMemo(() => allProjects.filter((p) => selectedSet.has(p.project)).reduce((a, p) => a + p.usd, 0), [allProjects, selectedSet])
  const active = selected.length > 0

  const toggle = (project: string, checked: boolean) => {
    const next = checked ? [...selected, project] : selected.filter((p) => p !== project)
    onChange(next)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (!o) setFind('')
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          aria-label="Filter by projects"
          title={selected.length > 1 ? selected.map((p) => title(p)).join(', ') : undefined}
          className={cn(
            'max-w-60 font-normal',
            active && 'border-signal-line bg-signal-soft text-signal-ink hover:bg-signal-soft aria-expanded:bg-signal-soft',
          )}
        >
          {selected.length === 1 ? (
            <ProjectLogo name={selected[0]} className="size-4 shrink-0" />
          ) : (
            <Boxes className={cn(!active && 'text-muted-foreground')} />
          )}
          <span className="truncate">
            {selected.length === 0 ? (
              'All projects'
            ) : selected.length === 1 ? (
              <span className="font-medium">
                <ProjectName id={selected[0]} />
              </span>
            ) : (
              <span className="font-medium">Projects</span>
            )}
          </span>
          {selected.length > 1 && (
            <span className="tnum flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-2xs font-semibold text-primary-foreground">
              {selected.length}
            </span>
          )}
          <ChevronDown className={cn(!active && 'text-muted-foreground')} />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={16} className="w-80 gap-0 p-0">
        <div className="border-b p-2">
          <InputGroup>
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput
              value={find}
              onChange={(e) => setFind(e.target.value)}
              placeholder="Find a project…"
              aria-label="Find a project"
            />
            {find && (
              <InputGroupAddon align="inline-end">
                <button type="button" onClick={() => setFind('')} aria-label="Clear search" className="text-muted-foreground hover:text-foreground">
                  <X className="size-3.5" />
                </button>
              </InputGroupAddon>
            )}
          </InputGroup>
        </div>

        <div className="scroll-thin max-h-72 overflow-y-auto p-1.5">
          {list.length === 0 && (
            <p className="px-2.5 py-6 text-center text-xs text-muted-foreground">
              {allProjects.length ? 'No projects match' : 'No project usage in this period'}
            </p>
          )}
          {list.map((p) => {
            const checked = selectedSet.has(p.project)
            return (
              <label key={p.project} className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm hover:bg-muted">
                <Checkbox checked={checked} onCheckedChange={(c) => toggle(p.project, c === true)} />
                <ProjectLogo name={p.project} className="size-5 shrink-0" />
                <span className={cn('min-w-0 flex-1 truncate', checked && 'font-medium')}>
                  <ProjectName id={p.project} />
                </span>
                <span className="tnum shrink-0 text-xs text-muted-foreground">{money(p.usd)}</span>
              </label>
            )
          })}
        </div>

        <div className="flex items-center justify-between gap-2 border-t bg-muted/30 px-3 py-2 text-xs">
          <span className="tnum text-muted-foreground">
            {active ? `${selected.length} selected · ${money(selectedUsd)}` : `${allProjects.length} ${allProjects.length === 1 ? 'project' : 'projects'}`}
          </span>
          {active && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Clear
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
