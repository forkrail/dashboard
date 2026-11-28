/*
 * Settings → Functions → Function regions: where a project's functions run (crates/cli/src/regions.rs).
 * A new project starts in the install's home region (us-east-1, as Vercel's default is iad1); a
 * project with no setting stays where production runs; or any of the regions Vercel runs
 * functions in. A region needs no router: the router nearest the visitor invokes the function in
 * the nearest region the project picked. Production's vercel.json `regions` wins. A region
 * functions haven't run in yet is set up as the setting is saved (its code bucket and env var key);
 * an older control function refused it, and this says how to set it up by hand there.
 */

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Info, Loader2, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'

import { openDeploymentAction, useDeploymentActions } from '#/components/actions'
import { Copyable, Tag } from '#/components/common'
import { SaveButton, SettingCard } from '#/components/settings'
import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '#/components/ui/collapsible'
import { fetchRegionStatus, q, saveFunctionRegions } from '#/lib/api'
import type { RegionSettings } from '#/lib/data/types'
import { FUNCTION_REGIONS, REGION_AREAS, functionRegion, regionLabel, sameRegions, type RegionArea } from '#/lib/regions'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'
import { cn } from '#/lib/utils'

/** `Washington, D.C. (iad1) and Frankfurt (fra1)`. */
function labels(regions: readonly string[]): string {
  const all = regions.map(regionLabel)
  return all.length < 2 ? (all[0] ?? '') : `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`
}

/** Under Settings → Functions; a static site has no Functions section. */
export function FunctionRegionsCard({ project, r }: { project: string; r: RegionSettings }) {
  return <RegionPicker key={r.chosen.join(',')} project={project} r={r} />
}

/** Areas open at first: North America, where the default and the routers are. */
const OPEN_AT_FIRST: RegionArea[] = ['North America']

function RegionPicker({ project, r }: { project: string; r: RegionSettings }) {
  const client = useQueryClient()
  const role = useRole()
  const may = changesProjects(role)
  const actions = useDeploymentActions()
  const { data: list } = useQuery(q.deployments(project))
  const production = list?.deployments.find((d) => d.current)
  const { data: status } = useQuery(q.regionStatus())
  const [checking, setChecking] = useState(false)

  // With no setting of its own a project stays where production runs (the home region for a new
  // one), so production's regions show as picked and saving them again changes nothing.
  const saved = r.chosen.length ? r.chosen : r.production?.length ? r.production : [r.home]
  const [picked, setPicked] = useState<string[]>(saved)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<RegionArea[]>(OPEN_AT_FIRST)
  const ready = (region: string) => !status?.find((s) => s.region === region)?.missing.length
  const unready = picked.filter((x) => !ready(x))
  // Every row says the same: whether this install's control function sets a region up on save.
  const setsUp = !!status?.[0]?.setsUp
  const blocked = unready.length > 0 && !setsUp
  const dirty = picked.length > 0 && !sameRegions(picked, saved)
  // What the next deployment gets: production's vercel.json, else this setting.
  const next = r.pinned ?? saved
  const differs = r.production && !sameRegions(r.production, next)

  const toggle = (region: string, on: boolean) => setPicked((p) => (on ? [...p.filter((x) => x !== region), region] : p.filter((x) => x !== region)))

  const checkAgain = async () => {
    setChecking(true)
    try {
      client.setQueryData(q.regionStatus().queryKey, await fetchRegionStatus({ data: { fresh: true } }))
    } catch (e) {
      toast.error("Couldn't check the regions", { description: (e as Error).message })
    } finally {
      setChecking(false)
    }
  }

  const save = async () => {
    setBusy(true)
    // Always the regions picked: with no setting, a project follows production, not the default.
    const regions = picked
    const settingUp = [...unready]
    try {
      const res = await saveFunctionRegions({ data: { project, regions } })
      if (!res.ok) {
        toast.error("Function regions weren't saved", { description: res.error, duration: 15_000 })
        return
      }
      if (settingUp.length) {
        // They're set up now: the tags and the note go.
        fetchRegionStatus({ data: { fresh: true } })
          .then((fresh) => client.setQueryData(q.regionStatus().queryKey, fresh))
          .catch(() => void client.invalidateQueries({ queryKey: q.regionStatus().queryKey }))
      }
      client.setQueryData(q.settings(project).queryKey, (old) =>
        old?.functions?.regions ? { ...old, functions: { ...old.functions, regions: { ...old.functions.regions, chosen: regions } } } : old,
      )
      void client.invalidateQueries({ queryKey: ['settings', project] })
      toast.success(settingUp.length ? `Function regions saved, and ${labels(settingUp)} set up` : 'Function regions saved', {
        description: r.pinned ? "Production's vercel.json sets its own regions, which win over this." : 'The next deployment or redeploy runs there.',
        action: production ? { label: 'Redeploy production', onClick: () => openDeploymentAction('redeploy', production) } : undefined,
        // With a button it stays long enough to be read and clicked.
        duration: production ? 12_000 : undefined,
      })
    } catch (e) {
      toast.error("Function regions weren't saved", { description: (e as Error).message, duration: 15_000 })
    } finally {
      setBusy(false)
    }
  }

  const hint = !may
    ? membersOnly(role, 'changing function regions')
    : !picked.length
      ? 'Pick at least one region.'
      : blocked
        ? `Set ${labels(unready)} up first, as below.`
        : r.pinned
          ? `Production's vercel.json sets regions ${labels(r.pinned)}, which win over this.`
          : 'Applies from the next deployment or redeploy. Each region gets its own copy of every deployment, and keep warm keeps environments in each.'

  return (
    <>
      <SettingCard
        title="Function regions"
        description={`Where the project's functions run. A new project starts in ${regionLabel(r.home)}, as on Vercel, and stays where it runs until you pick here. Pick a region near your database or your visitors, or several to run in each.`}
        hint={hint}
        action={may ? <SaveButton busy={busy} dirty={dirty && !blocked} onClick={save} /> : undefined}
      >
        <div className="flex flex-col gap-4">
          {differs && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-signal-line bg-signal-soft px-4 py-3 text-sm">
              <p className="min-w-0 flex-1 basis-64">
                Production runs in {labels(r.production!)}. The next deployment runs in {labels(next)}
                {next.length === 1 ? ' alone' : ''}.
              </p>
              {production && (
                <Button size="sm" variant="outline" onClick={() => actions.open('redeploy', production)}>
                  <RotateCcw />
                  Redeploy production
                </Button>
              )}
            </div>
          )}
          <div className="flex flex-col divide-y rounded-xl border">
            {REGION_AREAS.map((area) => {
              const inArea = FUNCTION_REGIONS.filter((x) => x.area === area)
              const here = inArea.filter((x) => picked.includes(x.region))
              return (
                <Collapsible key={area} open={open.includes(area)} onOpenChange={(o) => setOpen((a) => (o ? [...a, area] : a.filter((x) => x !== area)))}>
                  <CollapsibleTrigger className="group flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-sm font-medium hover:bg-muted/50">
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
                    <span className="flex-1">{area}</span>
                    <span className="min-w-0 truncate text-xs font-normal text-muted-foreground">
                      {here.length ? here.map((x) => `${x.city} (${x.vercel})`).join(', ') : `${inArea.length} ${inArea.length === 1 ? 'region' : 'regions'}`}
                    </span>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="grid gap-1.5 px-2 pb-2 sm:grid-cols-2 sm:px-3.5 sm:pb-3.5">
                      {inArea.map((x) => {
                        const on = picked.includes(x.region)
                        return (
                          <label
                            key={x.region}
                            className={cn(
                              'flex min-w-0 items-center gap-3 rounded-lg border px-3 py-2 transition-colors',
                              may ? 'cursor-pointer hover:border-foreground/30' : 'opacity-80',
                              on && 'border-foreground/30 bg-muted/60',
                            )}
                          >
                            <Checkbox checked={on} onCheckedChange={(v) => toggle(x.region, v === true)} disabled={!may} aria-label={`${x.city} (${x.vercel})`} />
                            <span className="flex min-w-0 flex-1 flex-col">
                              <span className="truncate text-sm">
                                {x.city} <span className="text-xs text-muted-foreground">{x.country}</span>
                              </span>
                              <span className="truncate font-mono text-2xs text-muted-foreground">
                                {x.vercel} · {x.region}
                              </span>
                            </span>
                            <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:flex-wrap sm:justify-end">
                              {x.region === r.home && (
                                <Tag className="h-5 px-1.5 text-2xs" title="Where a new project starts">
                                  Default
                                </Tag>
                              )}
                              {r.routers.includes(x.region) && (
                                <Tag className="h-5 px-1.5 text-2xs" title="A router runs here: visitors nearby reach it first">
                                  Router
                                </Tag>
                              )}
                              {/* Where saving sets a region up, only a picked one says so. */}
                              {!ready(x.region) && (on || !setsUp) && (
                                <Tag
                                  tone={on && !setsUp ? 'warning' : 'plain'}
                                  className="h-5 px-1.5 text-2xs"
                                  title={setsUp ? 'Functions run here once saving sets it up' : "Functions can't run here until it's set up once"}
                                >
                                  {setsUp ? 'Set up on save' : 'Not set up'}
                                </Tag>
                              )}
                            </span>
                          </label>
                        )
                      })}
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              )
            })}
          </div>

          {unready.length > 0 && setsUp && (
            <div className="flex flex-col gap-1.5 rounded-xl border bg-muted/40 px-4 py-3 text-sm">
              <p>
                Saving sets up {labels(unready)} for functions, which takes a few seconds: a code bucket and an encryption key for env vars there. Each region's key costs about $1 a month.
              </p>
              {unready.some((x) => functionRegion(x)?.optIn) && (
                <p className="text-xs text-muted-foreground">Hong Kong, Cape Town and Dubai are opt-in regions: turn them on for the AWS account first, under Account → AWS Regions.</p>
              )}
            </div>
          )}

          {blocked && (
            <div className="flex flex-col gap-2.5 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm">
              <p>
                Functions can't run in {labels(unready)} yet: {unready.length === 1 ? 'it needs' : 'each needs'} a code bucket and the env var key there. Set {unready.length === 1 ? 'it' : 'each'} up
                once, from a terminal with the install's AWS credentials:
              </p>
              {unready.map((region) => (
                <div key={region} className="flex min-w-0 flex-col gap-1 rounded-lg border bg-card px-3 py-2">
                  <Copyable text={`AWS_REGION=${region} deploy/aws/stack.sh apply secrets`} />
                  <Copyable text={`forkrail regions setup ${region}`} />
                </div>
              ))}
              {unready.some((x) => functionRegion(x)?.optIn) && (
                <p className="text-xs text-muted-foreground">Hong Kong, Cape Town and Dubai are opt-in regions: turn them on for the AWS account first, under Account → AWS Regions.</p>
              )}
              <div>
                <Button size="sm" variant="outline" onClick={checkAgain} disabled={checking}>
                  {checking && <Loader2 className="animate-spin" />}
                  Check again
                </Button>
              </div>
            </div>
          )}

          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <Info className="mt-px size-3.5 shrink-0" />
            <span>
              Visitors reach the nearest router ({labels(r.routers)}), which runs the function in the nearest region picked here. A region needs no router of its own; a router there later makes it
              faster still for visitors nearby.
            </span>
          </p>
        </div>
      </SettingCard>
      {actions.dialogs}
    </>
  )
}
