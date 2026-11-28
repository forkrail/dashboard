/*
 * Settings → Functions → Keep warm: how many environments the routers keep
 * ready per region for the project's production deployment
 * (`projects.<name>.keep_warm` in the routing table, crates/router/src/keepwarm.rs),
 * what that costs a month, and what the keeper is doing now. It applies within
 * seconds, without a redeploy.
 */

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Info } from 'lucide-react'
import { toast } from 'sonner'

import { q, saveKeepWarm } from '#/lib/api'
import type { FunctionSettings } from '#/lib/data/types'
import { KEEP_WARM, keepWarmView, spanWords, type KeepWarmRegion, type KeepWarmSetting } from '#/lib/next'
import { everyWords, keepWarmMonthly, keepWords, roughly, smallUsd } from '#/lib/keep-warm'
import { ago, dateTime, useNow } from '#/lib/format'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'
import { Switch } from '#/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '#/components/ui/toggle-group'
import { SaveButton, SettingCard } from './settings'
import { Dot } from './status'

const COUNTS = [1, 2, 3, 5, 10]

export function KeepWarmCard({ project, f, regions, memoryMb }: { project: string; f: FunctionSettings; regions: string[]; memoryMb: number }) {
  const client = useQueryClient()
  const role = useRole()
  const may = changesProjects(role)
  const saved = f.keepWarm
  const savedChoice = saved.environments ?? saved.default
  const [on, setOn] = useState(saved.on)
  // How many while on, or automatic; turning it off keeps the choice for turning it on again.
  const [choice, setChoice] = useState<KeepWarmSetting>(savedChoice === 'auto' ? 'auto' : Math.max(1, savedChoice))
  const [busy, setBusy] = useState(false)
  // Off is 0. Compared as values, so a project that follows the default (null) and the same
  // value chosen again aren't a change; saving the default's value goes back to following it.
  const value: KeepWarmSetting = !on ? 0 : choice
  const wanted: KeepWarmSetting | null = value === saved.default ? null : value
  const dirty = value !== savedChoice
  const auto = on && choice === 'auto'
  // Automatic keeps at least one per region: its cost starts at one's, and rises with the busiest moment.
  const n = !on ? 0 : choice === 'auto' ? 1 : choice
  const monthly = n * regions.length * keepWarmMonthly(memoryMb)
  const spread = `${n} × ${regions.length} ${regions.length === 1 ? 'region' : 'regions'} at ${memoryMb.toLocaleString('en-US')} MB, a keep-alive ${everyWords(KEEP_WARM.EVERY_S)}`

  const save = async () => {
    setBusy(true)
    try {
      const r = await saveKeepWarm({ data: { project, environments: wanted } })
      if (!r.ok) {
        toast.error("Keep warm wasn't saved", { description: r.error, duration: 15_000 })
        return
      }
      client.setQueryData(q.settings(project).queryKey, (old) =>
        old?.functions ? { ...old, functions: { ...old.functions, keepWarm: keepWarmView(wanted, saved.default) } } : old,
      )
      void client.invalidateQueries({ queryKey: ['settings', project] })
      void client.invalidateQueries({ queryKey: ['keep-warm', project] })
      toast.success('Keep warm saved', { description: 'The routers apply it within seconds. No redeploy needed.' })
    } catch (e) {
      toast.error("Keep warm wasn't saved", { description: (e as Error).message, duration: 15_000 })
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingCard
      title="Keep warm"
      description="Keeps environments ready for production, so a request after a quiet spell doesn't wait for a cold start. The keep-alives never reach your app and aren't in its logs."
      hint={
        may
          ? auto
            ? `Follows production's busiest moment of the last day, at least one per region. At one, about ${smallUsd(monthly)} a month (${spread}), rising with the busiest moment.`
            : on
              ? `About ${smallUsd(monthly)} a month: ${spread}.`
              : 'Off costs nothing; production starts cold after a few idle minutes.'
          : membersOnly(role, 'changing keep warm')
      }
      action={may ? <SaveButton busy={busy} dirty={dirty} onClick={save} /> : undefined}
    >
      <div className="flex flex-col gap-4">
        <label className="flex items-center gap-2.5 text-sm font-medium">
          <Switch checked={on} onCheckedChange={setOn} disabled={!may} aria-label="Keep warm" />
          {on ? 'On' : 'Off'}
        </label>
        {on && (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-muted-foreground">Environments kept ready in each region</p>
            <ToggleGroup type="single" variant="outline" value={String(choice)} onValueChange={(v) => v && setChoice(v === 'auto' ? 'auto' : Number(v))} className="flex-wrap" spacing={1} disabled={!may}>
              {[...new Set([...COUNTS, ...(choice === 'auto' ? [] : [choice])])]
                .sort((a, b) => a - b)
                .map((c) => (
                  <ToggleGroupItem key={c} value={String(c)} className="tnum h-8 px-2.5 text-xs data-[state=on]:bg-foreground data-[state=on]:text-background">
                    {c}
                    {c === saved.default ? ' (default)' : ''}
                  </ToggleGroupItem>
                ))}
              <ToggleGroupItem value="auto" className="h-8 px-2.5 text-xs data-[state=on]:bg-foreground data-[state=on]:text-background" title="As many as production's busiest moment of the last day">
                Automatic
              </ToggleGroupItem>
            </ToggleGroup>
            <p className="text-xs text-muted-foreground">
              {auto
                ? `Automatic keeps as many in each region as production had in use at once at its busiest moment of the last day, at least one and at most ${KEEP_WARM.MAX}, so a burst that comes back finds them ready.`
                : 'One is enough unless a quiet spell ends in a burst.'}{' '}
              Traffic that keeps more busy counts, so a busy deployment gets no keep-alives. Paused after {spanWords(KEEP_WARM.UNUSED_AFTER_S)} without a request, and back with the next one.
            </p>
          </div>
        )}
        <KeepWarmNow project={project} setting={saved.environments === null ? `Default: ${keepWords(null, saved.default).toLowerCase()}` : keepWords(saved.environments)} />
      </div>
    </SettingCard>
  )
}

const STATE: Record<KeepWarmRegion['state'], { label: string; tone: string }> = {
  kept: { label: 'Kept ready', tone: 'text-success' },
  busy: { label: 'Kept by traffic', tone: 'text-success' },
  paused: { label: 'Paused', tone: 'text-neutral' },
}

/** What the routers' keeper is doing for production now, region by region. */
function KeepWarmNow({ project, setting }: { project: string; setting: string }) {
  const { data } = useQuery(q.keepWarmState(project))
  const now = useNow(data?.now ?? Date.now(), 5_000)
  const state = data?.state
  return (
    <div className="rounded-xl border">
      <p className="flex flex-col gap-0.5 border-b px-3.5 py-2 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <span className="font-medium">Now</span>
        <span className="sm:text-right">{setting}</span>
      </p>
      {!data ? (
        <p className="px-3.5 py-3 text-xs text-muted-foreground">Asking the routers…</p>
      ) : !state ? (
        <p className="flex items-start gap-2 px-3.5 py-3 text-xs text-muted-foreground">
          <Info className="mt-px size-3.5 shrink-0" />
          {setting.startsWith('Off') ? 'Nothing is kept: production starts cold after a few idle minutes.' : 'What the routers are doing for production shows here once they report it.'}
        </p>
      ) : (
        <ul>
          {state.regions.map((r) => (
            <li key={r.region} className="flex flex-col gap-0.5 border-b px-3.5 py-2.5 last:border-b-0 sm:flex-row sm:items-center sm:gap-4">
              <span className="flex shrink-0 items-center gap-2 text-sm whitespace-nowrap sm:w-56">
                <Dot className={STATE[r.state].tone} />
                <span className="font-medium">{STATE[r.state].label}</span>
                <span className="font-mono text-xs text-muted-foreground">{r.region}</span>
              </span>
              <span className="min-w-0 text-xs text-muted-foreground">
                {r.state === 'paused' ? (
                  <>
                    No request through this region’s router for {r.lastRequest ? roughly(now - r.lastRequest) : 'a long time'}: no keep-alives until the next one.
                  </>
                ) : r.state === 'busy' ? (
                  <>
                    Requests keep {r.environments === 1 ? 'it' : 'them'} warm, so none is sent · last request {r.lastRequest ? ago(r.lastRequest, now) : '—'}
                  </>
                ) : (
                  <>
                    {r.environments} ready since <span title={r.since ? dateTime(r.since) : undefined}>{r.since ? ago(r.since, now) : '—'}</span> · last keep-alive{' '}
                    <span title={r.lastKeepAlive ? dateTime(r.lastKeepAlive) : undefined}>{r.lastKeepAlive ? ago(r.lastKeepAlive, now) : '—'}</span>
                    {r.restarted > 0 ? ` · ${r.restarted} replaced and started again` : ''}
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
