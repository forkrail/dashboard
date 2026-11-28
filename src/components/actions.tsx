/*
 * Promote, roll back and redeploy, each behind a dialog that says what will
 * happen. They run through forkrail's control function (server/control.ts); on
 * success every query is fetched again, and a new deployment opens.
 */

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'

import { cancelDeployment, fetchRedeploys, promoteDeployment, redeployDeployment, removeDeployment, rollbackProject } from '#/lib/api'
import type { Deployment } from '#/lib/data/types'
import { ago } from '#/lib/format'
import { cantDo, useRole } from '#/lib/roles'
import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { useProjectName } from './project-name'

export type DeploymentAction = 'promote' | 'rollback' | 'redeploy' | 'cancel' | 'delete'

/** A deployment's menus open one of these; render `dialogs` once beside them. */
export function useDeploymentActions() {
  const [open, setOpen] = useState<{ kind: DeploymentAction; d: Deployment } | null>(null)
  const close = () => setOpen(null)
  const role = useRole()
  const refusal = open ? cantDo(role, open.kind, open.d) : null
  const dialogs = !open ? null : refusal ? (
    <RefusedDialog kind={open.kind} why={refusal} onClose={close} />
  ) : open.kind === 'promote' ? (
    <PromoteDialog d={open.d} onClose={close} />
  ) : open.kind === 'rollback' ? (
    <RollbackDialog d={open.d} onClose={close} />
  ) : open.kind === 'cancel' ? (
    <CancelDialog d={open.d} onClose={close} />
  ) : open.kind === 'delete' ? (
    <DeleteDialog d={open.d} onClose={close} />
  ) : (
    <RedeployDialog d={open.d} onClose={close} />
  )
  const openAction = useCallback((kind: DeploymentAction, d: Deployment) => setOpen({ kind, d }), [])
  return { open: openAction, dialogs }
}

/**
 * For a button that outlives what offered it, such as a toast's "Redeploy production": the card
 * that saved may be gone by the time it's clicked (made again after the save, or the page left),
 * and its dialogs with it. This opens the dialog in `DeploymentActionHost`, rendered once in the
 * dashboard's layout, so the button works wherever the toast is.
 */
let openInHost: ((kind: DeploymentAction, d: Deployment) => void) | null = null

export function openDeploymentAction(kind: DeploymentAction, d: Deployment) {
  openInHost?.(kind, d)
}

/** Where `openDeploymentAction` opens its dialogs: once, in the dashboard's layout. */
export function DeploymentActionHost() {
  const { open, dialogs } = useDeploymentActions()
  useEffect(() => {
    openInHost = open
    return () => {
      if (openInHost === open) openInHost = null
    }
  }, [open])
  return dialogs
}

/**
 * What a deployment that isn't production offers: promote for a preview or a
 * production deployment newer than production (published with --skip-domain),
 * rollback for an older one. Null for production itself.
 */
export function productionMove(d: Deployment, current: Deployment | undefined): DeploymentAction | null {
  if (d.current || d.status !== 'ready') return null
  if (d.target === 'preview') return 'promote'
  return current && d.createdAt < current.createdAt ? 'rollback' : 'promote'
}

/**
 * A build published again is answered only once it's published (about 10 seconds), but its new
 * deployment is recorded as building as it starts, with a log its page shows live. While `asked`
 * runs, this looks for that deployment: its id once it's there, or null if `asked` is answered
 * first (or it can't be looked for), and then the answer opens it as before.
 */
function recordedFirst(d: Deployment, asked: Promise<unknown>): Promise<string | null> {
  const clicked = Date.now()
  let answered = false
  const answer = asked.then(
    () => null,
    () => null,
  )
  void answer.then(() => (answered = true))
  const look = async () => {
    while (!answered) {
      await new Promise((r) => setTimeout(r, 750))
      if (answered) break
      const r = await fetchRedeploys({ data: { project: d.project, of: d.id } }).catch(() => null)
      if (!r) return answer
      // The click by the server's clock (which recorded it), at most a round trip early: a
      // redeploy of `d` since then is this one.
      const since = clicked + (r.now - Date.now()) - 2_000
      const made = r.redeploys.find((x) => x.createdAt >= since)
      if (made) return made.id
    }
    return null
  }
  return Promise.race([answer, look()])
}

/** After a change: fetch everything again (in the background), and open the deployment it made, if any. */
function useDone() {
  const client = useQueryClient()
  const navigate = useNavigate()
  return async (project: string, opened?: string) => {
    void client.invalidateQueries()
    if (opened) await navigate({ to: '/projects/$project/deployments/$id', params: { project, id: opened } })
  }
}

function ActionDialog({ title, description, working, onClose, actions }: { title: ReactNode; description: ReactNode; working: boolean; onClose: () => void; actions: ReactNode }) {
  return (
    <Dialog open onOpenChange={(open) => !open && !working && onClose()}>
      <DialogContent className="sm:max-w-lg" showCloseButton={!working}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">{description}</div>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="mt-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={working}>
            Cancel
          </Button>
          {actions}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** A button's label, or a spinner and what's happening while it runs. */
function Busy({ busy, label, children }: { busy: boolean; label: string; children: ReactNode }) {
  return busy ? (
    <>
      <Loader2 className="animate-spin" />
      {label}
    </>
  ) : (
    children
  )
}

const Id = ({ children }: { children: ReactNode }) => <code className="rounded-md bg-muted px-1 py-0.5 font-mono text-xs text-foreground">{children}</code>

function failed(what: string, error: string) {
  toast.error(`${what} failed`, { description: error, duration: 15_000 })
}

const TITLES: Record<DeploymentAction, string> = { promote: 'Promote to production', rollback: 'Instant rollback', redeploy: 'Redeploy', cancel: 'Cancel deployment', delete: 'Delete deployment' }

/** Whether a deployment can be deleted: anything but production, once it isn't building. */
export function deletable(d: Deployment) {
  return !d.current && d.status !== 'building' && d.status !== 'queued'
}

/** In place of an action the asker's role doesn't allow: why, before anything is asked. */
function RefusedDialog({ kind, why, onClose }: { kind: DeploymentAction; why: string; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{TITLES[kind]}</DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>{why}</p>
            </div>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="mt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function PromoteDialog({ d, onClose }: { d: Deployment; onClose: () => void }) {
  const done = useDone()
  const name = useProjectName(d.project)
  const [differs, setDiffers] = useState<string[] | null>(null)
  const [working, setWorking] = useState<'refuse' | 'keep' | 'republish' | null>(null)
  // With production's variables: its source built again in the builder (as a production
  // redeploy), whose page opens at once and shows the build; production switches once it's ready.
  const rebuild = async () => {
    setWorking('republish')
    try {
      const r = await redeployDeployment({ data: { id: d.id, production: true } })
      if (!r.ok) return failed('Promote', r.error)
      toast.success(`${name}: deployment ${r.result.id} is building`, { description: `${d.id}'s source with production's environment variables. It serves production once it's ready.` })
      onClose()
      await done(d.project, r.result.id)
    } catch (e) {
      failed('Promote', (e as Error).message)
    } finally {
      setWorking(null)
    }
  }
  // A build made where it was deployed from has no source here: its build is published again with
  // production's variables. The dialog closes at once, and the new deployment's page opens as soon as
  // it's recorded, while it publishes.
  const republish = () => {
    onClose()
    const id = toast.loading(`${name}: publishing ${d.id} for production…`, { description: "Its build with production's environment variables: about 15 seconds." })
    const asked = promoteDeployment({ data: { id: d.id, previewEnv: 'republish' } })
    let opened = false
    void recordedFirst(d, asked).then((made) => {
      if (made) {
        opened = true
        void done(d.project, made)
      }
    })
    void asked
      .then(async (r) => {
        if (!r.ok) return toast.error('Promote failed', { id, description: r.error, duration: 15_000 })
        const fresh = r.result.kind === 'republished' ? r.result.id : undefined
        toast.success(`${name}: production is ${fresh ?? d.id}`, { id, description: `${d.id}'s build, published with production's environment variables.` })
        await done(d.project, opened ? undefined : fresh)
      })
      .catch((e) => toast.error('Promote failed', { id, description: (e as Error).message, duration: 15_000 }))
  }
  const run = async (previewEnv: 'refuse' | 'keep' | 'republish') => {
    if (previewEnv === 'republish') return d.rebuilds ? rebuild() : republish()
    setWorking(previewEnv)
    try {
      const r = await promoteDeployment({ data: { id: d.id, previewEnv } })
      if (!r.ok) {
        if (r.code === 'preview_env_differs') setDiffers(r.keys ?? [])
        else failed('Promote', r.error)
        return
      }
      const fresh = r.result.kind === 'republished' ? r.result.id : undefined
      toast.success(`${name}: production is ${fresh ?? d.id}`, {
        description: fresh ? `${d.id}'s build, published with production's environment variables.` : 'Its domains serve it within a few seconds.',
      })
      onClose()
      await done(d.project, fresh)
    } catch (e) {
      failed('Promote', (e as Error).message)
    } finally {
      setWorking(null)
    }
  }
  if (differs) {
    return (
      <ActionDialog
        title="Production's variables differ"
        working={!!working}
        onClose={onClose}
        description={
          <>
            <p>
              <Id>{d.id}</Id> was built with the preview's environment variables, which differ from production's in:
            </p>
            <p className="flex flex-wrap gap-1.5">
              {differs.map((k) => (
                <Id key={k}>{k}</Id>
              ))}
            </p>
            {d.rebuilds ? (
              <p>
                Promoting builds its source again as a new production deployment with production's variables. Its page opens while it builds, and production switches
                once it's ready. Or production can run with the preview's variables now.
              </p>
            ) : (
              <p>
                Promoting publishes its build again as a new production deployment with production's variables, in about 15 seconds. Or production can run with the
                preview's variables now.
              </p>
            )}
          </>
        }
        actions={
          <>
            <Button variant="outline" disabled={!!working} onClick={() => run('keep')}>
              <Busy busy={working === 'keep'} label="Promoting…">
                Use the preview's
              </Busy>
            </Button>
            <Button disabled={!!working} onClick={() => run('republish')}>
              <Busy busy={working === 'republish'} label="Starting…">
                {d.rebuilds ? "Rebuild with production's" : "Publish with production's"}
              </Busy>
            </Button>
          </>
        }
      />
    )
  }
  return (
    <ActionDialog
      title="Promote to production"
      working={!!working}
      onClose={onClose}
      description={
        <>
          <p>
            <span className="font-medium text-foreground">{name}</span>'s production domains will serve <Id>{d.id}</Id> within a few seconds.
          </p>
          {d.target === 'preview' && <p>A preview runs with the variables it was built with. If they aren't production's, you'll be asked what to do first.</p>}
          {d.staged && <p>It was published without its domains and has been waiting for this: nothing is built again.</p>}
        </>
      }
      actions={
        <Button disabled={!!working} onClick={() => run('refuse')}>
          <Busy busy={working === 'refuse'} label="Promoting…">
            Promote
          </Busy>
        </Button>
      }
    />
  )
}

export function RollbackDialog({ d, onClose }: { d: Deployment; onClose: () => void }) {
  const done = useDone()
  const name = useProjectName(d.project)
  const [working, setWorking] = useState(false)
  const run = async () => {
    setWorking(true)
    try {
      const r = await rollbackProject({ data: { project: d.project, to: d.id } })
      if (!r.ok) return failed('Rollback', r.error)
      toast.success(`${name}: rolled back to ${d.id}`, { description: 'Its domains serve it within a few seconds.' })
      await done(d.project)
      onClose()
    } catch (e) {
      failed('Rollback', (e as Error).message)
    } finally {
      setWorking(false)
    }
  }
  return (
    <ActionDialog
      title="Instant rollback"
      working={working}
      onClose={onClose}
      description={
        <>
          <p>
            <span className="font-medium text-foreground">{name}</span>'s production domains will serve <Id>{d.id}</Id>, deployed {ago(d.createdAt, Date.now())}, within a few
            seconds.
          </p>
          <p>It runs as it was deployed: its own code, environment variables and settings. Nothing is built or published.</p>
        </>
      }
      actions={
        <Button disabled={working} onClick={run}>
          <Busy busy={working} label="Rolling back…">
            Roll back
          </Busy>
        </Button>
      }
    />
  )
}

export function RedeployDialog({ d, onClose }: { d: Deployment; onClose: () => void }) {
  const done = useDone()
  const name = useProjectName(d.project)
  const [working, setWorking] = useState(false)
  const [useCache, setUseCache] = useState(true)
  const production = d.target === 'production'
  const answered = (r: Awaited<ReturnType<typeof redeployDeployment>>) => {
    if (!r.ok) return failed('Redeploy', r.error)
    if (r.result.building) {
      toast.success(`${name}: deployment ${r.result.id} is building`, {
        description: production ? `${d.id}'s source, built again. It serves production once it's ready.` : `${d.id}'s source, built again as a new ${d.target}.`,
      })
    } else {
      toast.success(`${name}: deployment ${r.result.id} is ready`, {
        description: r.result.live ? 'It serves production now.' : `A new ${d.target} with ${d.id}'s build.`,
      })
    }
    return r.result.id
  }
  const run = async () => {
    setWorking(true)
    try {
      const asked = redeployDeployment({ data: { id: d.id, production, noCache: d.rebuilds && !useCache } })
      // A build published again: the dialog closes onto the new deployment's page as soon as it's
      // recorded, which shows it publishing; its answer comes as a toast.
      const opened = d.rebuilds ? null : await recordedFirst(d, asked)
      if (opened) {
        onClose()
        void asked.then(answered, (e: Error) => failed('Redeploy', e.message)).then(() => done(d.project))
        await done(d.project, opened)
        return
      }
      const id = answered(await asked)
      if (!id) return
      await done(d.project, id)
      onClose()
    } catch (e) {
      failed('Redeploy', (e as Error).message)
    } finally {
      setWorking(false)
    }
  }
  return (
    <ActionDialog
      title="Redeploy"
      working={working}
      onClose={onClose}
      description={
        d.rebuilds ? (
          <>
            <p>
              Builds <Id>{d.id}</Id>'s source again in the builder, as a new {production ? 'production' : 'preview'} deployment with{' '}
              <span className="font-medium text-foreground">{name}</span>'s environment variables and function settings as they are now, not the ones{' '}
              <Id>{d.id}</Id> was made with. It's how a change to them reaches a deployment.
            </p>
            {production && <p>It serves production once it's built and published. The build log shows it as it goes.</p>}
            <p>To put a deployment back exactly as it was, use Instant rollback or Promote instead.</p>
            <label className="flex items-center gap-2 pt-1 text-foreground">
              <Checkbox checked={useCache} onCheckedChange={(c) => setUseCache(c === true)} disabled={working} />
              Use the existing build cache
            </label>
            {!useCache && <p>The dependencies are installed from scratch, and kept as the project's new build cache.</p>}
          </>
        ) : (
          <>
            <p>
              Publishes <Id>{d.id}</Id>'s build again as a new {production ? 'production' : 'preview'} deployment, with{' '}
              <span className="font-medium text-foreground">{name}</span>'s environment variables and function settings as they are now, not the ones{' '}
              <Id>{d.id}</Id> was made with. It's how a change to them reaches a deployment.
            </p>
            <p>Its page opens while it publishes{production ? ", and it serves production as soon as it's published, in about 15 seconds" : ''}.</p>
            <p>
              <Id>{d.id}</Id> was built where it was deployed from, so its source isn't here to build again: anything a framework reads while building keeps its old value. Deploy
              with <code className="font-mono text-xs">forkrail deploy --remote</code> for deployments that redeploy with a new build.
            </p>
            <p>To put a deployment back exactly as it was, use Instant rollback or Promote instead.</p>
          </>
        )
      }
      actions={
        <Button disabled={working} onClick={run}>
          <Busy busy={working} label="Starting…">
            Redeploy
          </Busy>
        </Button>
      }
    />
  )
}

export function CancelDialog({ d, onClose }: { d: Deployment; onClose: () => void }) {
  const done = useDone()
  const name = useProjectName(d.project)
  const [working, setWorking] = useState(false)
  const run = async () => {
    setWorking(true)
    try {
      const r = await cancelDeployment({ data: { id: d.id } })
      if (!r.ok) return failed('Cancel', r.error)
      toast.success(`${name}: deployment ${d.id} is canceled`, { description: 'The builder stops it within a few seconds.' })
      await done(d.project)
      onClose()
    } catch (e) {
      failed('Cancel', (e as Error).message)
    } finally {
      setWorking(false)
    }
  }
  return (
    <ActionDialog
      title="Cancel deployment"
      working={working}
      onClose={onClose}
      description={
        <>
          <p>
            Stops <Id>{d.id}</Id>'s build. Nothing is published, and its log keeps what it printed until then.
          </p>
        </>
      }
      actions={
        <Button variant="destructive" disabled={working} onClick={run}>
          <Busy busy={working} label="Canceling…">
            Cancel deployment
          </Busy>
        </Button>
      }
    />
  )
}

export function DeleteDialog({ d, onClose }: { d: Deployment; onClose: () => void }) {
  const client = useQueryClient()
  const name = useProjectName(d.project)
  const navigate = useNavigate()
  const [working, setWorking] = useState(false)
  const run = async () => {
    setWorking(true)
    try {
      const r = await removeDeployment({ data: { id: d.id } })
      if (!r.ok) return failed('Delete', r.error)
      toast.success(`${name}: deployment ${d.id} is deleted`)
      // Its own page has nothing left to show: back to the list.
      if (window.location.pathname.endsWith(`/deployments/${d.id}`)) await navigate({ to: '/projects/$project/deployments', params: { project: d.project } })
      void client.invalidateQueries()
      onClose()
    } catch (e) {
      failed('Delete', (e as Error).message)
    } finally {
      setWorking(false)
    }
  }
  return (
    <ActionDialog
      title="Delete deployment"
      working={working}
      onClose={onClose}
      description={
        <>
          <p>
            <Id>{d.url}</Id> stops answering at once, and <Id>{d.id}</Id>'s build log and files go with it. This can't be undone.
          </p>
          {d.target === 'production' && <p>It's an earlier production deployment: production can't be rolled back to it afterwards.</p>}
        </>
      }
      actions={
        <Button variant="destructive" disabled={working} onClick={run}>
          <Busy busy={working} label="Deleting…">
            Delete deployment
          </Busy>
        </Button>
      }
    />
  )
}
