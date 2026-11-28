/*
 * A project's deploy hooks, in Settings → Git: secret addresses that build a
 * branch's newest commit when they're called. Made and removed through the
 * control function (`deployHooksOp`); the list is read from the project's
 * file, so it draws without it. A new hook's address is shown once.
 */

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ellipsis, GitBranch, Loader2, Webhook } from 'lucide-react'
import { toast } from 'sonner'

import { CopyLink } from '#/components/protection'
import { SettingCard } from '#/components/settings'
import { ConfirmDialog } from '#/components/staged'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import { Input } from '#/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupInput } from '#/components/ui/input-group'
import { Skeleton } from '#/components/ui/skeleton'
import { deployHooksOp, q } from '#/lib/api'
import type { DeployHook } from '#/lib/data/types'
import { validBranch } from '#/lib/domains'
import { ago, dateTime, useNow } from '#/lib/format'
import { DEPLOY_HOOK_HOURLY, MAX_DEPLOY_HOOKS } from '#/lib/notify'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'

const Code = ({ children }: { children: string }) => <code className="rounded-md bg-muted px-1 py-0.5 font-mono text-xs text-foreground">{children}</code>

export function DeployHooksCard({ project, productionBranch }: { project: string; productionBranch: string | null }) {
  const client = useQueryClient()
  const role = useRole()
  const may = changesProjects(role)
  const { data, isPending, error } = useQuery(q.deployHooks(project))
  const now = useNow(data?.now ?? Date.now(), 60_000)
  const hooks = data?.hooks
  const connected = hooks?.connected ?? !!productionBranch
  const [name, setName] = useState('')
  const [branch, setBranch] = useState(productionBranch ?? '')
  const [creating, setCreating] = useState(false)
  // Kept after the dialog closes, so it doesn't empty while it fades out.
  const [made, setMade] = useState<{ name: string; branch: string; url: string } | null>(null)
  const [showMade, setShowMade] = useState(false)
  const [removing, setRemoving] = useState<DeployHook | null>(null)

  const full = (hooks?.hooks.length ?? 0) >= MAX_DEPLOY_HOOKS
  const cleanName = name.trim()
  const cleanBranch = branch.trim()
  const ready = connected && !full && !!cleanName && cleanName.length <= 100 && validBranch(cleanBranch)

  const create = async () => {
    if (!ready) return
    setCreating(true)
    try {
      const r = await deployHooksOp({ data: { op: 'create', project, name: cleanName, branch: cleanBranch } })
      if (!r.ok) {
        toast.error('No deploy hook made', { description: r.error, duration: 15_000 })
        return
      }
      const result = r.result as { url: string }
      setMade({ name: cleanName, branch: cleanBranch, url: result.url })
      setShowMade(true)
      setName('')
      await client.invalidateQueries({ queryKey: ['deploy-hooks', project] })
    } catch (e) {
      toast.error('No deploy hook made', { description: (e as Error).message, duration: 15_000 })
    } finally {
      setCreating(false)
    }
  }

  const remove = async (hook: DeployHook) => {
    try {
      const r = await deployHooksOp({ data: { op: 'remove', project, id: hook.id } })
      if (!r.ok) {
        toast.error(`${hook.name} wasn't removed`, { description: r.error, duration: 15_000 })
        return false
      }
      await client.invalidateQueries({ queryKey: ['deploy-hooks', project] })
      toast.success(`${hook.name} is removed`, { description: 'Its URL deploys nothing from now on.' })
    } catch (e) {
      toast.error(`${hook.name} wasn't removed`, { description: (e as Error).message, duration: 15_000 })
      return false
    }
  }

  return (
    <SettingCard
      title="Deploy Hooks"
      description={
        <>
          A deploy hook is a secret URL that builds the newest commit of a branch when it's called with GET or POST: for a CMS that publishes, a cron service or a script. Anyone holding the URL can
          deploy, so keep it like a password. It's shown once, when it's made.
        </>
      }
      hint={
        !may ? (
          membersOnly(role, 'making or removing a deploy hook')
        ) : (
          <>
            Add <Code>?buildCache=false</Code> to build without the build cache. A project's hooks start {DEPLOY_HOOK_HOURLY} deployments an hour at most; up to {MAX_DEPLOY_HOOKS} hooks.
          </>
        )
      }
    >
      {!connected && !isPending && <p className="mb-4 max-w-2xl text-sm text-muted-foreground">Connect a Git repository above first: a hook builds a branch of it.</p>}
      {may && (
        <form
          className="flex max-w-2xl flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void create()
          }}
        >
          <Input
            value={name}
            onChange={(e) => setName(e.target.value.slice(0, 100))}
            placeholder="Name, e.g. Sanity"
            className="min-w-0 flex-1 basis-40"
            aria-label="Hook name"
            disabled={!connected || creating}
            autoComplete="off"
          />
          <InputGroup className="min-w-0 flex-1 basis-40">
            <InputGroupAddon>
              <GitBranch />
            </InputGroupAddon>
            <InputGroupInput
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder={productionBranch ?? 'main'}
              className="font-mono text-xs"
              aria-label="Branch"
              aria-invalid={!!cleanBranch && !validBranch(cleanBranch)}
              disabled={!connected || creating}
              autoComplete="off"
              spellCheck={false}
            />
          </InputGroup>
          <Button type="submit" size="sm" disabled={!ready || creating}>
            {creating && <Loader2 className="animate-spin" />}
            Create hook
          </Button>
        </form>
      )}
      {may && connected && full && <p className="mt-2 text-xs text-muted-foreground">This project has {MAX_DEPLOY_HOOKS} hooks, the most it can have: remove one to make another.</p>}

      <div className={may ? 'mt-4' : undefined}>
        {error ? (
          <p className="text-sm text-error">The hooks couldn't be read: {(error as Error).message}</p>
        ) : isPending ? (
          <div className="max-w-2xl divide-y rounded-xl border">
            {['w-32', 'w-24'].map((w) => (
              <div key={w} className="flex items-center gap-3 px-4 py-3">
                <Skeleton className="size-4 rounded-full" />
                <Skeleton className={`h-4 ${w}`} />
                <Skeleton className="ml-auto h-3 w-20" />
              </div>
            ))}
          </div>
        ) : hooks && hooks.hooks.length > 0 ? (
          <ul className="max-w-2xl divide-y rounded-xl border">
            {hooks.hooks.map((h) => (
              <li key={h.id} className="flex items-center gap-3 px-4 py-2.5">
                <Webhook className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{h.name}</p>
                  <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                    <span className="flex min-w-0 items-center gap-1">
                      <GitBranch className="size-3 shrink-0" />
                      <span className="truncate font-mono">{h.branch}</span>
                    </span>
                    <span title={h.createdAt ? dateTime(h.createdAt) : undefined}>
                      · made {h.createdAt ? ago(h.createdAt, now) : ''}
                      {h.createdBy ? ` by ${h.createdBy}` : ''}
                    </span>
                  </p>
                </div>
                {may && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Actions for ${h.name}`}>
                        <Ellipsis />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-40">
                      <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(h)}>
                        Remove
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </li>
            ))}
          </ul>
        ) : (
          connected && <p className="max-w-2xl rounded-xl border border-dashed px-4 py-5 text-center text-sm text-muted-foreground">No deploy hooks yet.</p>
        )}
      </div>

      <Dialog open={showMade} onOpenChange={setShowMade}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{made?.name}: your deploy hook</DialogTitle>
            <DialogDescription>Copy it now: it isn't shown again. Calling it with GET or POST builds the newest commit of {made?.branch}.</DialogDescription>
          </DialogHeader>
          <code className="block rounded-lg border bg-muted/40 px-3 py-2.5 font-mono text-xs break-all">{made?.url}</code>
          <p className="text-xs text-muted-foreground">
            <Code>curl -X POST "&lt;URL&gt;"</Code> answers with the new deployment's id. Add <Code>?buildCache=false</Code> to build without the cache.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowMade(false)}>
              Done
            </Button>
            <CopyLink load={async () => made?.url ?? ''} label="Copy URL" />
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {removing && (
        <ConfirmDialog
          title={`Remove ${removing.name}?`}
          description={`Its URL stops deploying at once. Anything that calls it (a CMS, a cron job) gets 404 from now on.`}
          label="Remove"
          busy="Removing…"
          destructive
          onConfirm={() => remove(removing)}
          onClose={() => setRemoving(null)}
        />
      )}
    </SettingCard>
  )
}
