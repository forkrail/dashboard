/*
 * A project's deployment settings (Settings → Deployments): "Auto-assign custom
 * domains", how long its deployments are kept, and the deleted ones that can
 * still be restored. And the team's default retention (Team settings →
 * Deployments). Every change goes through the control function
 * (crates/cli/src/retention.rs), which decides again on the project as it is.
 */

import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { ArchiveRestore, ChevronDown, Clock, Loader2, Rocket, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { askRetention, q, saveAutoAssign } from '#/lib/api'
import type { Deployment } from '#/lib/data/types'
import { ago, dateTime, useNow } from '#/lib/format'
import {
  type Decision,
  type InstallRetention,
  type Period,
  type Policy,
  type PolicyChange,
  type ProjectRetention,
  EXCEPTION_WORDS,
  PERIOD_CHOICES,
  RECOVERY_DAYS,
  RETENTION_STATES,
  STATE_LABEL,
  type Trashed,
  inDays,
  periodWords,
} from '#/lib/retention'
import { cantDo, changesProjects, membersOnly, useRole } from '#/lib/roles'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '#/components/ui/collapsible'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/components/ui/select'
import { Switch } from '#/components/ui/switch'
import { useDeploymentActions } from './actions'
import { Tag } from './common'
import { InfoTip } from './firewall-section'
import { SaveButton, SettingCard } from './settings'

const DAY = 86_400_000

/** The three cards of a project's Deployments section. */
export function DeploymentSettingsCards({ project }: { project: string }) {
  return (
    <>
      <AutoAssignCard project={project} />
      <RetentionCard project={project} />
      <DeletedCard project={project} />
    </>
  )
}

function failed(what: string, e: unknown) {
  toast.error(what, { description: e instanceof Error ? e.message : String(e), duration: 15_000 })
}

/* ── auto-assign ─────────────────────────────────────────────── */

function AutoAssignCard({ project }: { project: string }) {
  const role = useRole()
  const allowed = changesProjects(role)
  const client = useQueryClient()
  const { data } = useSuspenseQuery(q.settings(project))
  const saved = data?.project.autoAssignDomains !== false
  const [on, setOn] = useState(saved)
  const [busy, setBusy] = useState(false)
  const { data: list } = useQuery(q.deployments(project))
  const staged = (list?.deployments ?? []).filter((d) => d.staged)
  const actions = useDeploymentActions()
  const now = useNow(data?.now ?? Date.now(), 30_000)

  const save = async () => {
    setBusy(true)
    try {
      const r = await saveAutoAssign({ data: { project, on } })
      if (!r.ok) return failed("Auto-assign wasn't saved", r.error)
      client.setQueryData(q.settings(project).queryKey, (old) => (old ? { ...old, project: { ...old.project, autoAssignDomains: on } } : old))
      void client.invalidateQueries({ queryKey: ['settings', project] })
      void client.invalidateQueries({ queryKey: ['project', project] })
      toast.success(on ? 'Production deployments go live again' : 'Production deployments now wait for Promote', {
        description: on ? 'Each one takes the production domains as soon as it is ready.' : 'Each one is published at its own address, and Promote puts it live in seconds, without a rebuild.',
      })
    } catch (e) {
      failed("Auto-assign wasn't saved", e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingCard
      id="auto-assign"
      title="Auto-assign custom domains"
      description="When a production deployment is ready, the project's production domains move to it at once. Turned off, every production deployment waits at its own address, staged, until it's promoted."
      hint={allowed ? 'Pushes to the production branch, the CLI and Redeploy all follow it.' : membersOnly(role, 'changing it')}
      action={allowed ? <SaveButton dirty={on !== saved} busy={busy} onClick={save} /> : undefined}
    >
      <label className="flex items-center gap-2.5 text-sm font-medium">
        <Switch checked={on} onCheckedChange={setOn} disabled={!allowed || busy} aria-label="Auto-assign custom domains" />
        {on ? 'On: production deployments go live when they are ready' : 'Off: production deployments wait for Promote'}
      </label>
      {staged.length > 0 && (
        <div className="mt-4 overflow-hidden rounded-xl border">
          <p className="border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground">Waiting for Promote</p>
          {staged.slice(0, 5).map((d) => (
            <StagedRow key={d.id} d={d} now={now} onPromote={() => actions.open('promote', d)} />
          ))}
        </div>
      )}
      {actions.dialogs}
    </SettingCard>
  )
}

function StagedRow({ d, now, onPromote }: { d: Deployment; now: number; onPromote: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b px-4 py-2.5 text-sm last:border-b-0">
      <Link to="/projects/$project/deployments/$id" params={{ project: d.project, id: d.id }} className="font-mono text-xs font-medium hover:underline">
        {d.id}
      </Link>
      <Tag tone="warning" className="h-5 px-1.5">
        Staged
      </Tag>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{d.git?.message ?? `${d.creator || 'Deployed'} ${ago(d.createdAt, now)}`}</span>
      <span className="text-xs text-muted-foreground">{ago(d.createdAt, now)}</span>
      <Button size="sm" variant="outline" onClick={onPromote}>
        <Rocket />
        Promote
      </Button>
    </div>
  )
}

/* ── the retention policy ────────────────────────────────────── */

/** What `draft` changes of `own`: a period replaced, or null where it goes back to the default. */
function changeOf(own: Policy, draft: Policy): PolicyChange {
  const change: PolicyChange = {}
  for (const s of RETENTION_STATES) if (draft[s] !== own[s]) change[s] = draft[s] ?? null
  return change
}

const key = (p: Period | undefined) => (p === undefined ? 'default' : String(p))
const fromKey = (k: string): Period | undefined => (k === 'default' ? undefined : k === 'unlimited' ? 'unlimited' : Number(k))

/** The four periods, each a choice of Vercel's durations or what's under it. */
function PeriodSelects({ draft, under, underLabel, disabled, onChange }: { draft: Policy; under: Policy; underLabel: string; disabled: boolean; onChange: (p: Policy) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {RETENTION_STATES.map((s) => {
        const value = draft[s]
        const choices = [...PERIOD_CHOICES, ...(value !== undefined && !PERIOD_CHOICES.includes(value) ? [value] : [])]
        return (
          <label key={s} className="grid gap-1.5 text-sm">
            <span className="font-medium">{STATE_LABEL[s]} deployments</span>
            <Select value={key(value)} onValueChange={(k) => onChange({ ...draft, [s]: fromKey(k) })} disabled={disabled}>
              <SelectTrigger className="w-full" aria-label={`${STATE_LABEL[s]} deployments kept for`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="default">
                  {underLabel} ({periodWords(under[s] ?? 30)})
                </SelectItem>
                {choices.map((p) => (
                  <SelectItem key={String(p)} value={String(p)}>
                    {periodWords(p)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
        )
      })}
    </div>
  )
}

/** Why the rest stay, behind an ⓘ. */
function KeptAnyway() {
  return (
    <InfoTip label="What is kept whatever its age" className="-my-1 inline-flex align-middle">
      <div className="max-w-xs space-y-1 text-left text-xs">
        <p className="font-medium">Kept whatever its age:</p>
        <ul className="list-disc space-y-0.5 pl-4">
          {(['production', 'newest', 'newest_production', 'newest_preview', 'rollback_target', 'branch_domain', 'custom_domain', 'active_branch', 'newest_failed', 'workflow_runs'] as const).map((e) => (
            <li key={e}>{EXCEPTION_WORDS[e]}</li>
          ))}
        </ul>
      </div>
    </InfoTip>
  )
}

function fate(d: Decision, now: number): { text: string; tone: 'plain' | 'warning' | 'error' | 'success' } {
  if (d.delete) return { text: 'Deleted at the next run', tone: 'error' }
  if (d.class === 'building') return { text: 'Building', tone: 'plain' }
  if (d.expired && d.kept_by?.length) return { text: `Kept: ${EXCEPTION_WORDS[d.kept_by[0]].toLowerCase()}`, tone: 'success' }
  if (!d.expires) return { text: 'Kept (unlimited)', tone: 'plain' }
  const soon = Date.parse(d.expires) - now < 7 * DAY
  return { text: `Expires ${inDays(d.expires, now)}${d.kept_by?.length ? ', then kept' : ''}`, tone: soon && !d.kept_by?.length ? 'warning' : 'plain' }
}

/** What a policy does with each deployment, newest first. */
function DecisionsTable({ list, now }: { list: Decision[]; now: number }) {
  return (
    <div className="mt-3 max-h-80 overflow-y-auto rounded-xl border">
      {list.map((d) => {
        const f = fate(d, now)
        return (
          <div key={d.id} className="grid grid-cols-[88px_minmax(0,1fr)_auto] items-center gap-3 border-b px-3 py-2 text-xs last:border-b-0 sm:grid-cols-[88px_96px_88px_minmax(0,1fr)]">
            <span className="font-mono font-medium">{d.id}</span>
            <span className="hidden text-muted-foreground capitalize sm:block">{d.class}</span>
            <span className="text-muted-foreground">{ago(Date.parse(d.created), now)}</span>
            <span className="flex min-w-0 justify-end sm:justify-start" title={d.kept_by?.map((e) => EXCEPTION_WORDS[e]).join('; ')}>
              <Tag tone={f.tone} className="h-5 max-w-full truncate px-1.5">
                <span className="truncate">{f.text}</span>
              </Tag>
            </span>
          </div>
        )
      })}
    </div>
  )
}

function RetentionCard({ project }: { project: string }) {
  const role = useRole()
  const allowed = changesProjects(role)
  const client = useQueryClient()
  const { data: view } = useSuspenseQuery(q.retention(project))
  const [draft, setDraft] = useState<Policy>(view.own)
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const now = useNow(Date.now(), 60_000)
  const change = useMemo(() => changeOf(view.own, draft), [view.own, draft])
  const dirty = Object.keys(change).length > 0
  const plan = useQuery({
    queryKey: ['retention', project, 'plan', change],
    queryFn: () => askRetention<ProjectRetention>({ op: 'plan', project, change }),
    enabled: dirty,
    staleTime: 30_000,
  })
  const shown = dirty ? plan.data : view
  const doomed = shown?.deployments.filter((d) => d.delete) ?? []
  const soon = shown?.deployments.filter((d) => !d.delete && !d.kept_by?.length && d.expires && Date.parse(d.expires) - now < 7 * DAY) ?? []

  const save = async () => {
    setBusy(true)
    try {
      await askRetention<ProjectRetention>({ op: 'set', project, change })
      await client.invalidateQueries({ queryKey: ['retention', project] })
      toast.success('Retention policy saved', { description: doomed.length ? `${doomed.length} deployment${doomed.length === 1 ? '' : 's'} go at its next run, each restorable for up to ${RECOVERY_DAYS} days.` : 'It deletes nothing now.' })
      setConfirm(false)
    } catch (e) {
      failed("The policy wasn't saved", e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingCard
      id="retention"
      title="Deployment retention"
      description={
        <>
          How long deployments are kept, by state. A deployment older than its period is deleted, unless it's one that is kept anyway <KeptAnyway />. Deleted deployments can be restored for
          up to {RECOVERY_DAYS} days.
        </>
      }
      hint={allowed ? 'Checked after every deploy and once a day. "Team default" follows Team settings → Deployments.' : membersOnly(role, 'changing it')}
      action={allowed ? <SaveButton dirty={dirty && !plan.isFetching} busy={busy} onClick={() => (doomed.length ? setConfirm(true) : void save())} /> : undefined}
    >
      <PeriodSelects draft={draft} under={view.install} underLabel="Team default" disabled={!allowed || busy} onChange={setDraft} />

      <div
        className={cn(
          'mt-4 rounded-xl border px-4 py-3 text-sm',
          dirty && doomed.length ? 'border-warning/30 bg-warning-soft' : dirty ? 'border-signal-line bg-signal-soft' : 'bg-muted/30',
        )}
      >
        {dirty && plan.isFetching ? (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Working out what this policy would delete…
          </p>
        ) : dirty && plan.error ? (
          <p className="text-error">{(plan.error as Error).message}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
            <p className="font-medium">
              {dirty ? (doomed.length ? `Saving this deletes ${doomed.length} deployment${doomed.length === 1 ? '' : 's'} at the next run.` : 'Saving this deletes nothing now.') : doomed.length ? `${doomed.length} deployment${doomed.length === 1 ? '' : 's'} go at the next run.` : 'Nothing is due to be deleted.'}
            </p>
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock className="size-3.5" />
              {soon.length} expire within a week
            </span>
            <span className="text-xs text-muted-foreground">{(shown?.deployments.length ?? 0) - doomed.length} kept</span>
          </div>
        )}
        {shown && (
          <Collapsible open={open} onOpenChange={setOpen}>
            <CollapsibleTrigger className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
              <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
              {open ? 'Hide' : 'Show'} each deployment{dirty ? ' under this policy' : ''}
            </CollapsibleTrigger>
            <CollapsibleContent>
              <DecisionsTable list={shown.deployments} now={now} />
            </CollapsibleContent>
          </Collapsible>
        )}
      </div>

      <Dialog open={confirm} onOpenChange={(v) => !v && !busy && setConfirm(false)}>
        <DialogContent className="sm:max-w-lg" showCloseButton={!busy}>
          <DialogHeader>
            <DialogTitle>Save this retention policy?</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  Its next run (the next deploy, or the daily run) deletes {doomed.length} deployment{doomed.length === 1 ? '' : 's'}: {doomed.slice(0, 12).map((d) => d.id).join(', ')}
                  {doomed.length > 12 ? ` and ${doomed.length - 12} more` : ''}.
                </p>
                <p>They stop answering at once and can be restored from Recently deleted for up to {RECOVERY_DAYS} days; after that they're gone for good.</p>
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-2">
            <Button variant="outline" onClick={() => setConfirm(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void save()} disabled={busy}>
              {busy ? (
                <>
                  <Loader2 className="animate-spin" />
                  Saving…
                </>
              ) : (
                'Save policy'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingCard>
  )
}

/* ── recently deleted ────────────────────────────────────────── */

function DeletedCard({ project }: { project: string }) {
  const role = useRole()
  const client = useQueryClient()
  const { data: view } = useSuspenseQuery(q.retention(project))
  const [restoring, setRestoring] = useState<Trashed | null>(null)
  const [busy, setBusy] = useState(false)
  const now = useNow(Date.now(), 60_000)
  const list = view.deleted.filter((t) => Date.parse(t.until) > now)

  const restore = async () => {
    if (!restoring) return
    setBusy(true)
    try {
      const r = await askRetention<{ id: string; hosts: string[] }>({ op: 'restore', id: restoring.id })
      toast.success(`${r.id} is back`, { description: r.hosts.length ? `Answering at ${r.hosts.join(', ')}.` : 'Listed with the deployments again.' })
      setRestoring(null)
      void client.invalidateQueries({ queryKey: ['retention', project] })
      void client.invalidateQueries({ queryKey: ['deployments'] })
    } catch (e) {
      failed("It wasn't restored", e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingCard
      id="deleted"
      title="Recently deleted"
      description={`Deployments deleted by hand, with their branch, or by the retention policy. Each keeps everything it needs until its time is up: ${RECOVERY_DAYS} days, less for one deleted young. Restoring puts it back exactly as it was, at its own address.`}
    >
      {list.length === 0 ? (
        <p className="flex items-center gap-2 rounded-xl border border-dashed px-4 py-6 text-sm text-muted-foreground">
          <Trash2 className="size-4" />
          Nothing deleted lately.
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border">
          {list.map((t) => {
            const refusal = cantDo(role, 'delete', t)
            return (
              <div key={t.id} className="grid gap-x-4 gap-y-1 border-b px-4 py-3 text-sm last:border-b-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-medium">{t.id}</span>
                    <Tag className="h-5 px-1.5">{t.target === 'production' ? 'Production' : 'Preview'}</Tag>
                    <span className="truncate text-xs text-muted-foreground">{t.reason}</span>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground" title={`Restorable until ${dateTime(Date.parse(t.until))}`}>
                    Made {ago(Date.parse(t.created), now)} · deleted {ago(Date.parse(t.deleted_at), now)} · restorable {inDays(t.until, now) === 'tomorrow' ? 'until tomorrow' : `for ${Math.max(1, Math.ceil((Date.parse(t.until) - now) / DAY))} more day${Math.ceil((Date.parse(t.until) - now) / DAY) === 1 ? '' : 's'}`}
                  </p>
                </div>
                <Button size="sm" variant="outline" className="justify-self-start sm:justify-self-end" disabled={!!refusal} title={refusal ?? undefined} onClick={() => setRestoring(t)}>
                  <ArchiveRestore />
                  Restore
                </Button>
              </div>
            )
          })}
        </div>
      )}

      <Dialog open={!!restoring} onOpenChange={(v) => !v && !busy && setRestoring(null)}>
        <DialogContent className="sm:max-w-lg" showCloseButton={!busy}>
          <DialogHeader>
            <DialogTitle>Restore {restoring?.id}?</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>It comes back exactly as it was: the same build, settings and environment variables, at its own address again. Production stays where it is.</p>
                <p>The retention policy then counts its age from today.</p>
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-2">
            <Button variant="outline" onClick={() => setRestoring(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void restore()} disabled={busy}>
              {busy ? (
                <>
                  <Loader2 className="animate-spin" />
                  Restoring…
                </>
              ) : (
                'Restore'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingCard>
  )
}

/* ── the team's default ──────────────────────────────────────── */

/** Team settings → Deployments: the install's default periods, an owner's to change. */
export function InstallRetentionCard() {
  const role = useRole()
  const owner = role === 'Owner'
  const client = useQueryClient()
  const { data: view } = useSuspenseQuery(q.installRetention())
  const [draft, setDraft] = useState<Policy>(view.default)
  const [busy, setBusy] = useState(false)
  const now = useNow(Date.now(), 60_000)
  const change = useMemo(() => changeOf(view.default, draft), [view.default, draft])
  const dirty = Object.keys(change).length > 0
  const plan = useQuery({
    queryKey: ['retention', '*', 'plan', change],
    queryFn: () => askRetention<InstallRetention>({ op: 'plan', change }),
    enabled: dirty,
    staleTime: 30_000,
  })
  const hit = (plan.data?.projects ?? []).filter((p) => p.delete.length)
  const doomed = hit.reduce((n, p) => n + p.delete.length, 0)

  const save = async () => {
    setBusy(true)
    try {
      await askRetention<InstallRetention>({ op: 'set', change })
      await client.invalidateQueries({ queryKey: ['retention'] })
      toast.success('Team retention saved', { description: doomed ? `${doomed} deployment${doomed === 1 ? '' : 's'} go at their projects' next runs.` : 'It deletes nothing now.' })
    } catch (e) {
      failed("The team's retention wasn't saved", e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingCard
      title="Deployment retention"
      description={
        <>
          How long every project keeps its deployments, unless a project sets its own periods. Some deployments are kept whatever their age <KeptAnyway />.
        </>
      }
      hint={
        owner
          ? view.changed_by && view.changed_at
            ? `Changed by ${view.changed_by} ${ago(Date.parse(view.changed_at), now)}.`
            : 'Not set: 30 days for every state.'
          : "An owner of the team changes the team's default."
      }
      action={owner ? <SaveButton dirty={dirty && !plan.isFetching} busy={busy} onClick={() => void save()} /> : undefined}
    >
      <PeriodSelects draft={draft} under={{}} underLabel="Default" disabled={!owner || busy} onChange={setDraft} />
      {dirty && (
        <div className={cn('mt-4 rounded-xl border px-4 py-3 text-sm', doomed ? 'border-warning/30 bg-warning-soft' : 'border-signal-line bg-signal-soft')}>
          {plan.isFetching ? (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Working out what this would delete in every project…
            </p>
          ) : plan.error ? (
            <p className="text-error">{(plan.error as Error).message}</p>
          ) : (
            <>
              <p className="font-medium">{doomed ? `Saving this deletes ${doomed} deployment${doomed === 1 ? '' : 's'} in ${hit.length} project${hit.length === 1 ? '' : 's'} at their next runs.` : 'Saving this deletes nothing now.'}</p>
              {hit.length > 0 && (
                <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                  {hit.slice(0, 8).map((p) => (
                    <li key={p.project}>
                      <Link to="/projects/$project/settings" params={{ project: p.project }} search={{ section: 'deployments' }} className="font-medium text-foreground hover:underline">
                        {p.project}
                      </Link>
                      : {p.delete.length} ({p.delete.slice(0, 4).join(', ')}
                      {p.delete.length > 4 ? '…' : ''}){p.own ? ', with periods of its own' : ''}
                    </li>
                  ))}
                  {hit.length > 8 && <li>and {hit.length - 8} more projects</li>}
                </ul>
              )}
            </>
          )}
        </div>
      )}
    </SettingCard>
  )
}

