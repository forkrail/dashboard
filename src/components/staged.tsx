/*
 * What a project's bulk redirects and routing rules share: every change makes
 * a staged version that serves nothing until it's published. The bar that says
 * so (Publish, Discard), the switch between staging and live, the history of
 * versions (Restore), and the confirmation each of those asks for.
 */

import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CircleDot, GitCommitVertical, History, Loader2, Upload } from 'lucide-react'
import { toast } from 'sonner'

import { askRouting } from '#/lib/api'
import type { RedirectsOp, RoutesOp } from '#/server/control'
import { type Published, type RoutingSet, type RoutingVersion, type RoutingVersions, shortId } from '#/lib/routing'
import { ago, dateTime, useNow } from '#/lib/format'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { PanelHeader, Panel, Segmented, Tag } from './common'

export function failed(what: string, error: unknown) {
  toast.error(what, { description: error instanceof Error ? error.message : String(error), duration: 15_000 })
}

/** One thing in a set's count: "1 redirect", "3 rules". */
export function counted(set: RoutingSet, n: number) {
  const word = set === 'redirects' ? 'redirect' : 'rule'
  return `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`
}

/**
 * Ask for a change, then fetch the set again. Resolves to the answer, or
 * null after toasting why it was refused.
 */
export function useRoutingChange(project: string, set: RoutingSet) {
  const client = useQueryClient()
  return async function change<T>(request: RedirectsOp | RoutesOp, failure: string): Promise<T | null> {
    try {
      const result = await askRouting<T>(project, set, request)
      await client.invalidateQueries({ queryKey: ['routing', project, set] })
      return result
    } catch (e) {
      failed(failure, e)
      return null
    }
  }
}

function regionsText(regions: unknown) {
  if (Array.isArray(regions) && regions.length) return `Serving in ${regions.join(', ')}.`
  if (typeof regions === 'number' && regions > 0) return `Serving in ${regions} region${regions === 1 ? '' : 's'}.`
  return 'Serving now.'
}

/** A yes-or-no before something that changes what's served. */
export function ConfirmDialog({
  title,
  description,
  children,
  label,
  busy,
  destructive,
  disabled,
  onConfirm,
  onClose,
  wide,
}: {
  title: string
  description: ReactNode
  children?: ReactNode
  label: string
  busy: string
  destructive?: boolean
  disabled?: boolean
  onConfirm: () => Promise<boolean | void>
  onClose: () => void
  wide?: boolean
}) {
  const [working, setWorking] = useState(false)
  return (
    <Dialog open onOpenChange={(open) => !open && !working && onClose()}>
      <DialogContent className={wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'} showCloseButton={!working}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={working}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={destructive ? 'destructive' : 'default'}
            disabled={disabled || working}
            onClick={async () => {
              setWorking(true)
              try {
                if ((await onConfirm()) !== false) onClose()
              } finally {
                setWorking(false)
              }
            }}
          >
            {working ? (
              <>
                <Loader2 className="animate-spin" /> {busy}
              </>
            ) : (
              label
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Above the list while a staged version waits: what it is, and Publish or Discard. */
export function StagedBar({ project, set, versions, may, why }: { project: string; set: RoutingSet; versions: RoutingVersions; may: boolean; why: string }) {
  const now = useNow(versions.now, 30_000)
  const change = useRoutingChange(project, set)
  const [dialog, setDialog] = useState<'publish' | 'discard' | null>(null)
  const staged = versions.versions.find((v) => v.id === versions.staging)
  const live = versions.versions.find((v) => v.id === versions.live)
  if (!versions.staging) return null
  const counts = (
    <span className="tnum">
      {live ? counted(set, live.count) : 'nothing'} live → {staged ? counted(set, staged.count) : 'staged'}
    </span>
  )
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-2xl border border-signal-line bg-signal-soft px-5 py-3.5">
      <div className="flex min-w-0 items-start gap-3">
        <CircleDot className="mt-0.5 size-4 shrink-0 text-signal-ink" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">Unpublished changes</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {staged?.note ? `${staged.note[0].toUpperCase()}${staged.note.slice(1)}` : 'Staged'}
            {staged?.created_by ? ` by ${staged.created_by}` : ''}
            {staged?.created ? `, ${ago(Date.parse(staged.created), now)}` : ''}. {counts}. Nothing changes for visitors until it's published.
          </p>
        </div>
      </div>
      {may ? (
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" size="sm" onClick={() => setDialog('discard')}>
            Discard
          </Button>
          <Button size="sm" onClick={() => setDialog('publish')}>
            <Upload />
            Publish
          </Button>
        </div>
      ) : (
        <p className="max-w-sm text-xs text-muted-foreground">{why}</p>
      )}
      {dialog === 'publish' && (
        <ConfirmDialog
          title="Publish these changes"
          description={
            <>
              Version <span className="font-mono">{shortId(versions.staging)}</span> replaces what's live in every region: {counts}. The live version stays in History, to restore.
            </>
          }
          label="Publish"
          busy="Publishing…"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            const r = await change<Published>({ op: 'publish' }, "The changes weren't published")
            if (!r) return false
            toast.success(`Published ${counted(set, r.count)}`, { description: regionsText(r.regions) })
          }}
        />
      )}
      {dialog === 'discard' && (
        <ConfirmDialog
          title="Discard these changes"
          description="The staged version is dropped and the list goes back to what's live. It stays in History."
          label="Discard"
          busy="Discarding…"
          destructive
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            const r = await change({ op: 'discard' }, "The changes weren't discarded")
            if (!r) return false
            toast.success('Changes discarded')
          }}
        />
      )}
    </div>
  )
}

/** Which version the list shows: `null` is the one changes are made to (staging, else live). */
export type View = null | 'staging' | 'live' | string

export function viewParam(view: View) {
  return view ?? undefined
}

/** Staging or Live, once there's a staged version; an older one when History opened it. */
export function VersionSwitch({ set, versions, view, onView }: { set: RoutingSet; versions: RoutingVersions; view: View; onView: (v: View) => void }) {
  const count = (id: string | null) => versions.versions.find((v) => v.id === id)?.count
  if (view && view !== 'staging' && view !== 'live') {
    return (
      <div className="flex items-center gap-2">
        <Tag>
          <History />
          Version <span className="font-mono">{shortId(view)}</span>
        </Tag>
        <Button variant="ghost" size="sm" onClick={() => onView(null)}>
          Back to current
        </Button>
      </div>
    )
  }
  if (!versions.staging) return null
  const on = view === 'live' ? 'live' : 'staging'
  return (
    <Segmented
      label={`Which ${set === 'redirects' ? 'redirects' : 'rules'} to show`}
      value={on}
      onChange={(v) => onView(v === 'staging' ? null : v)}
      options={[
        { value: 'staging', label: 'Staging', count: count(versions.staging) },
        { value: 'live', label: 'Live', count: count(versions.live) ?? 0 },
      ]}
    />
  )
}

/** Every version, newest first: view one, or restore it (publish it again). */
export function HistoryPanel({
  project,
  set,
  versions,
  may,
  view,
  onView,
}: {
  project: string
  set: RoutingSet
  versions: RoutingVersions
  may: boolean
  view: View
  onView: (v: View) => void
}) {
  const now = useNow(versions.now, 30_000)
  const change = useRoutingChange(project, set)
  const [restoring, setRestoring] = useState<RoutingVersion | null>(null)
  const [all, setAll] = useState(false)
  const list = all ? versions.versions : versions.versions.slice(0, 8)
  return (
    <Panel className="overflow-hidden">
      <PanelHeader title="History" description="Each change is a version. Restoring one publishes it again." />
      {versions.versions.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-muted-foreground">No versions yet. The first change makes one.</p>
      ) : (
        <ol>
          {list.map((v) => {
            const shown = view === v.id || (view === 'live' && v.live) || ((view === null || view === 'staging') && (versions.staging ? v.staging : v.live))
            return (
              <li key={v.id} className={cn('grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 border-b px-5 py-3 last:border-0', shown && 'bg-muted/50')}>
                <GitCommitVertical className={cn('size-4', v.live ? 'text-signal-ink' : 'text-subtle')} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <button type="button" onClick={() => onView(v.live ? 'live' : v.staging ? null : v.id)} className="font-mono text-xs font-semibold underline-offset-4 hover:underline" title="Show this version">
                      {shortId(v.id)}
                    </button>
                    {v.live && <Tag tone="signal">Live</Tag>}
                    {v.staging && <Tag tone="warning">Staging</Tag>}
                    <span className="tnum text-xs text-muted-foreground">{counted(set, v.count)}</span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground" title={v.created ? dateTime(Date.parse(v.created)) : undefined}>
                    {v.note ? `${v.note[0].toUpperCase()}${v.note.slice(1)}` : 'Changed'}
                    {v.created_by ? ` by ${v.created_by}` : ''}
                    {v.created ? ` · ${ago(Date.parse(v.created), now)}` : ''}
                    {v.published && !v.live ? ` · published ${ago(Date.parse(v.published), now)}` : ''}
                  </p>
                </div>
                {may && !v.live ? (
                  <Button variant="outline" size="xs" onClick={() => setRestoring(v)}>
                    {v.staging ? 'Publish' : 'Restore'}
                  </Button>
                ) : (
                  <span />
                )}
              </li>
            )
          })}
        </ol>
      )}
      {versions.versions.length > 8 && (
        <div className="border-t px-5 py-2.5 text-center">
          <Button variant="ghost" size="sm" onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${versions.versions.length}`}
          </Button>
        </div>
      )}
      {restoring && (
        <ConfirmDialog
          title={restoring.staging ? 'Publish these changes' : `Restore version ${shortId(restoring.id)}`}
          description={
            restoring.staging
              ? `The staged version replaces what's live in every region: ${counted(set, restoring.count)}.`
              : `It becomes live in every region again: ${counted(set, restoring.count)}.${versions.staging ? ' The staged changes are left as they are.' : ''}`
          }
          label={restoring.staging ? 'Publish' : 'Restore'}
          busy={restoring.staging ? 'Publishing…' : 'Restoring…'}
          onClose={() => setRestoring(null)}
          onConfirm={async () => {
            const r = await change<Published>({ op: 'restore', version: restoring.id }, `Version ${shortId(restoring.id)} wasn't ${restoring.staging ? 'published' : 'restored'}`)
            if (!r) return false
            toast.success(`${restoring.staging ? 'Published' : 'Restored'} ${counted(set, r.count)}`, { description: regionsText(r.regions) })
          }}
        />
      )}
    </Panel>
  )
}

/** The box a URL is tested in, its answer under it. */
export function TestBox({ title, description, children, result, className }: { title: string; description: string; children: ReactNode; result?: ReactNode; className?: string }) {
  return (
    <Panel className={cn('overflow-hidden', className)}>
      <PanelHeader title={title} description={description} />
      <div className="px-5 py-4">{children}</div>
      {result && <div className="border-t bg-muted/40 px-5 py-4">{result}</div>}
    </Panel>
  )
}
