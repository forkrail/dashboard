/*
 * Storage → Edge Config: making a store, and one store's items, the projects
 * that read it, its read tokens and its versions (`lib/edge-config.ts`). The
 * install's stores are listed with its others (storage-view.tsx). Apps read a
 * store with Vercel's own SDKs.
 */

import { useMemo, useState } from 'react'
import { Link, useHydrated, useNavigate } from '@tanstack/react-router'
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { useQuery } from '#/lib/react-query'
import { Plus, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'

import { Copyable, Meter, PageHeader, Panel, PanelHeader, Tag } from '#/components/common'
import { CodeTabs, Detail, Step, StoreIcon, StoreStatus, StoreTabs } from '#/components/storage-ui'
import { ProjectName, useProjectTitles } from '#/components/project-name'
import { ConfirmDialog } from '#/components/staged'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '#/components/ui/field'
import { Input } from '#/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/components/ui/select'
import { Textarea } from '#/components/ui/textarea'
import { askEdgeConfig, q } from '#/lib/api'
import { type EdgeConfigConnected, type EdgeConfigDetail, type EdgeConfigStore, type EdgeConfigTokenMade, type Items, MAX_BYTES, MAX_PER_PROJECT, checkItems, sizeOf } from '#/lib/edge-config'
import { ago, bytes, num, useNow } from '#/lib/format'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'
import { cn } from '#/lib/utils'

/** How an app reads `key`, with Vercel's SDK. */
const snippet = (key: string) => `import { get } from '@vercel/edge-config'

const ${/^[A-Za-z_$][\w$]*$/.test(key) ? key : 'value'} = await get('${key}')`

/** Items typed as JSON: the items, or why they aren't. */
function parse(text: string): { items: Items } | { error: string } {
  if (!text.trim()) return { items: {} }
  let v: unknown
  try {
    v = JSON.parse(text)
  } catch (e) {
    return { error: `Not JSON: ${(e as Error).message}` }
  }
  try {
    return { items: checkItems(v) }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

export function CreateDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('')
  const [text, setText] = useState('{\n  "greeting": "hello"\n}')
  const [busy, setBusy] = useState(false)
  const client = useQueryClient()
  const navigate = useNavigate()
  const parsed = parse(text)
  const nameOk = /^[a-z0-9_-]{1,64}$/.test(name)
  const create = async () => {
    if (!nameOk || 'error' in parsed) return
    setBusy(true)
    try {
      const made = await askEdgeConfig<EdgeConfigStore>({ op: 'create', name, items: parsed.items })
      await client.invalidateQueries({ queryKey: ['edge-config'] })
      toast.success(`${made.name} created`)
      onClose()
      void navigate({ to: '/storage/edge-config/$store', params: { store: made.id } })
    } catch (e) {
      toast.error('Not created', { description: (e as Error).message, duration: 15_000 })
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Create Edge Config store</DialogTitle>
          <DialogDescription>Up to 1 MB of JSON. Connect it to a project to read it there.</DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="ec-name">Name</FieldLabel>
            <Input id="ec-name" value={name} autoFocus placeholder="feature-flags" onChange={(e) => setName(e.target.value.toLowerCase())} />
            <FieldDescription>Lowercase letters, digits, _ and -.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="ec-items">Items</FieldLabel>
            <Textarea id="ec-items" value={text} rows={7} spellCheck={false} className="font-mono text-xs" onChange={(e) => setText(e.target.value)} />
            {'error' in parsed && <FieldDescription className="text-error">{parsed.error}</FieldDescription>}
          </Field>
        </FieldGroup>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || !nameOk || 'error' in parsed} onClick={() => void create()}>
            {busy ? 'Creating…' : 'Create'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/* ── one store ───────────────────────────────────────────────── */

export const EDGE_CONFIG_TABS = ['items', 'quickstart', 'projects', 'tokens', 'backups', 'settings'] as const
export type EdgeConfigTab = (typeof EDGE_CONFIG_TABS)[number]

export function EdgeConfigPage({ id, tab: asked }: { id: string; tab?: EdgeConfigTab }) {
  const { data: store } = useSuspenseQuery(q.edgeConfig(id))
  const now = useNow(store.now, 60_000)
  const role = useRole()
  const may = changesProjects(role)
  const [connecting, setConnecting] = useState(false)
  const navigate = useNavigate()
  // A store nothing reads yet opens on how to use it.
  const tab: EdgeConfigTab = asked ?? (store.projects.length === 0 && store.itemCount === 0 ? 'quickstart' : 'items')
  const go = (t: EdgeConfigTab) => void navigate({ to: '/storage/edge-config/$store', params: { store: id }, search: { tab: t }, replace: true })
  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <StoreIcon kind="edge-config" />
            {store.name}
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-2">
            <span>Edge Config</span>
            <span className="text-subtle">·</span>
            <Copyable text={id} />
          </span>
        }
        actions={
          <>
            <StoreStatus />
            {may && (
              <Button variant="outline" onClick={() => setConnecting(true)}>
                <Plus />
                Connect project
              </Button>
            )}
          </>
        }
      />
      {!may && role && <p className="-mt-4 mb-6 max-w-2xl text-xs text-muted-foreground">{membersOnly(role, 'changing a store')}</p>}
      <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Panel className="px-5 py-4">
          <p className="text-xs font-medium text-muted-foreground">Items</p>
          <p className="tnum mt-1 text-xl font-semibold">{num(store.itemCount)}</p>
        </Panel>
        <Panel className="px-5 py-4">
          <p className="text-xs font-medium text-muted-foreground">Size</p>
          <p className="tnum mt-1 text-xl font-semibold">{bytes(store.sizeInBytes)}</p>
          <Meter className="mt-2" value={store.sizeInBytes} max={MAX_BYTES} tone={store.sizeInBytes > MAX_BYTES * 0.9 ? 'warning' : 'chart'} />
        </Panel>
        <Panel className="px-5 py-4">
          <p className="text-xs font-medium text-muted-foreground">Changes this month</p>
          <p className="tnum mt-1 text-xl font-semibold">{num(store.writesThisMonth)}</p>
        </Panel>
        <Panel className="px-5 py-4">
          <p className="text-xs font-medium text-muted-foreground">Updated</p>
          <p className="mt-1 text-xl font-semibold">{ago(Date.parse(store.updatedAt), now)}</p>
        </Panel>
      </div>
      <StoreTabs
        value={tab}
        onChange={go}
        tabs={[
          { id: 'items', label: 'Items', count: store.itemCount },
          { id: 'quickstart', label: 'Quickstart' },
          { id: 'projects', label: 'Projects', count: store.projects.length },
          { id: 'tokens', label: 'Tokens', count: store.tokens.length },
          { id: 'backups', label: 'Backups' },
          { id: 'settings', label: 'Settings' },
        ]}
      />
      {tab === 'items' && <ItemsEditor store={store} may={may} />}
      {tab === 'quickstart' && <Quickstart store={store} may={may} onConnect={() => setConnecting(true)} />}
      {tab === 'projects' && <Projects store={store} may={may} now={now} onConnect={() => setConnecting(true)} />}
      {tab === 'tokens' && <Tokens store={store} may={may} now={now} />}
      {tab === 'backups' && <Versions store={store} may={may} />}
      {tab === 'settings' && <Settings store={store} may={may} />}
      {connecting && <ConnectDialog store={store} onClose={() => setConnecting(false)} />}
    </>
  )
}

/** How to read the store: connect, install, code. */
function Quickstart({ store, may, onConnect }: { store: EdgeConfigDetail; may: boolean; onConnect: () => void }) {
  const [made, setMade] = useState<EdgeConfigTokenMade | null>(null)
  const [busy, setBusy] = useState(false)
  const client = useQueryClient()
  const connected = store.projects.length > 0
  const key = Object.keys(store.items)[0] ?? 'greeting'
  const create = async () => {
    setBusy(true)
    try {
      setMade(await askEdgeConfig<EdgeConfigTokenMade>({ op: 'token_create', id: store.id, label: 'Local development' }))
      await client.invalidateQueries({ queryKey: ['edge-config'] })
      toast.success('Token created', { description: 'Copy it now: it isn’t shown again.' })
    } catch (e) {
      toast.error('No token made', { description: (e as Error).message, duration: 15_000 })
    } finally {
      setBusy(false)
    }
  }
  const tabs = [
    { id: 'ts', label: 'TypeScript', code: snippet(key) },
    { id: 'env', label: '.env.local', code: `EDGE_CONFIG=${made?.connectionString ?? '<connection string>'}` },
    { id: 'cli', label: 'CLI', code: `forkrail edge-config set ${store.name} ${key} '"hello"'\nforkrail edge-config pull ${store.name}` },
  ]
  const item = made && itemUrl(made.connectionString, key)
  if (item) tabs.push({ id: 'curl', label: 'cURL', code: `curl "${item}"` })
  return (
    <Panel className="px-5 py-6 sm:px-7">
      <ol>
        <Step n={1} title="Connect a project" done={connected}>
          {connected ? (
            <p className="text-sm text-muted-foreground">
              {store.projects.map((c, i) => (
                <span key={c.project}>
                  {i > 0 && ', '}
                  <ProjectName id={c.project} />
                </span>
              ))}{' '}
              {store.projects.length === 1 ? 'reads' : 'read'} it. Redeploy after connecting.
            </p>
          ) : (
            may && (
              <Button size="sm" variant="outline" onClick={onConnect}>
                <Plus />
                Connect project
              </Button>
            )
          )}
        </Step>
        <Step n={2} title="Install the SDK">
          <CodeTabs
            tabs={[
              { id: 'npm', label: 'npm', code: 'npm i @vercel/edge-config' },
              { id: 'pnpm', label: 'pnpm', code: 'pnpm add @vercel/edge-config' },
              { id: 'yarn', label: 'yarn', code: 'yarn add @vercel/edge-config' },
              { id: 'bun', label: 'bun', code: 'bun add @vercel/edge-config' },
            ]}
          />
        </Step>
        <Step n={3} title="Read it">
          <CodeTabs key={made?.id ?? 'none'} secret={made?.token} tabs={tabs} />
          <p className="mt-3 text-xs text-muted-foreground">
            Works with <span className="font-mono">@vercel/edge-config</span> as it is. In your functions a read takes under a millisecond.
            {may && !made && (
              <>
                {' '}
                Running locally?{' '}
                <button type="button" disabled={busy} onClick={() => void create()} className="font-medium text-foreground underline underline-offset-4 disabled:opacity-60">
                  {busy ? 'Creating…' : 'Create a token'}
                </button>
              </>
            )}
          </p>
        </Step>
      </ol>
    </Panel>
  )
}

/** `https://host/<id>/item/<key>?token=…` from a connection string (`https://host/<id>?token=…`). */
function itemUrl(connection: string, key: string): string | null {
  try {
    const url = new URL(connection)
    url.pathname = `${url.pathname.replace(/\/$/, '')}/item/${encodeURIComponent(key)}`
    return url.toString()
  } catch {
    return null
  }
}

/** The store's name and id, and deleting it. */
function Settings({ store, may }: { store: EdgeConfigDetail; may: boolean }) {
  const [renaming, setRenaming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const client = useQueryClient()
  const navigate = useNavigate()
  const remove = async () => {
    try {
      await askEdgeConfig({ op: 'delete', id: store.id })
      await client.invalidateQueries({ queryKey: ['edge-config'] })
      toast.success(`${store.name} deleted`)
      void navigate({ to: '/storage' })
    } catch (e) {
      toast.error('Not deleted', { description: (e as Error).message, duration: 15_000 })
      return false
    }
  }
  return (
    <div className="flex flex-col gap-6">
      <Panel>
        <PanelHeader title="General" />
        <Detail label="Name">
          <span className="flex items-center gap-3">
            <span className="font-medium">{store.name}</span>
            {may && (
              <Button size="sm" variant="ghost" onClick={() => setRenaming(true)}>
                Rename
              </Button>
            )}
          </span>
        </Detail>
        <Detail label="ID">
          <Copyable text={store.id} />
        </Detail>
        <Detail label="Version">
          <Copyable text={store.digest} />
        </Detail>
        <Detail label="Limits">1 MB a store. A project reads up to {MAX_PER_PROJECT} stores.</Detail>
      </Panel>
      {may && (
        <Panel className="border-error/30">
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div>
              <p className="text-sm font-medium">Delete store</p>
              <p className="text-xs text-muted-foreground">Its items, backups and tokens go, and connected projects lose its env var.</p>
            </div>
            <Button variant="destructive" onClick={() => setDeleting(true)}>
              Delete
            </Button>
          </div>
        </Panel>
      )}
      {renaming && <RenameDialog store={store} onClose={() => setRenaming(false)} />}
      {deleting && (
        <ConfirmDialog
          title={`Delete ${store.name}?`}
          description={
            store.projects.length
              ? `Its items, versions and tokens go, and ${store.projects.map((c) => c.project).join(', ')} lose${store.projects.length === 1 ? 's' : ''} its env var.`
              : 'Its items, versions and tokens go. This can’t be undone.'
          }
          label="Delete"
          busy="Deleting…"
          destructive
          onConfirm={remove}
          onClose={() => setDeleting(false)}
        />
      )}
    </div>
  )
}

function ItemsEditor({ store, may }: { store: EdgeConfigDetail; may: boolean }) {
  const saved = useMemo(() => JSON.stringify(store.items, null, 2), [store.items])
  const [text, setText] = useState(saved)
  // The version the text was loaded from, and the text as loaded: a change saved is made on it.
  const [base, setBase] = useState({ digest: store.digest, text: saved })
  const [busy, setBusy] = useState(false)
  const client = useQueryClient()
  // A new version came in (this one saved, or someone else's) while nothing was typed: show it.
  if (base.digest !== store.digest && !busy && text === base.text) {
    setBase({ digest: store.digest, text: saved })
    setText(saved)
  }
  const parsed = parse(text)
  const changed = text !== saved
  const size = 'items' in parsed ? sizeOf(parsed.items) : null
  const save = async () => {
    if (!('items' in parsed)) return
    setBusy(true)
    try {
      await askEdgeConfig({ op: 'replace', id: store.id, items: parsed.items, base: base.digest })
      setBase({ digest: base.digest, text })
      await client.invalidateQueries({ queryKey: ['edge-config'] })
      toast.success('Saved', { description: 'Functions read it within seconds.' })
    } catch (e) {
      toast.error('Not saved', { description: (e as Error).message, duration: 15_000 })
    } finally {
      setBusy(false)
    }
  }
  return (
    <Panel>
      <PanelHeader
        title="Items"
        description={size !== null ? `${bytes(size)} of 1 MB` : undefined}
        actions={
          may && (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={!changed || busy}
                onClick={() => {
                  setBase({ digest: store.digest, text: saved })
                  setText(saved)
                }}
              >
                Reset
              </Button>
              <Button size="sm" disabled={!changed || busy || 'error' in parsed} onClick={() => void save()}>
                {busy ? 'Saving…' : 'Save'}
              </Button>
            </>
          )
        }
      />
      <div className="p-5">
        <Textarea
          aria-label="Items as JSON"
          value={text}
          readOnly={!may}
          spellCheck={false}
          rows={Math.min(24, Math.max(8, text.split('\n').length + 1))}
          className="font-mono text-xs"
          onChange={(e) => setText(e.target.value)}
        />
        {'error' in parsed && <p className="mt-2 text-xs text-error">{parsed.error}</p>}
      </div>
    </Panel>
  )
}

function Projects({ store, may, now, onConnect }: { store: EdgeConfigDetail; may: boolean; now: number; onConnect: () => void }) {
  const [leaving, setLeaving] = useState<string | null>(null)
  const client = useQueryClient()
  const disconnect = async (project: string) => {
    try {
      await askEdgeConfig({ op: 'disconnect', id: store.id, project })
      await client.invalidateQueries({ queryKey: ['edge-config'] })
      toast.success(`${project} disconnected`, { description: 'Redeploy it for its env var to go.' })
    } catch (e) {
      toast.error('Not disconnected', { description: (e as Error).message, duration: 15_000 })
      return false
    }
  }
  return (
    <Panel>
      <PanelHeader
        title="Projects"
        description="Each gets an env var with the connection string. Redeploy after connecting."
        actions={
          may && (
            <Button size="sm" variant="outline" onClick={onConnect}>
              <Plus />
              Connect project
            </Button>
          )
        }
      />
      {store.projects.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted-foreground">No project reads it yet.</p>
      ) : (
        <ul>
          {store.projects.map((c) => (
            <li key={c.project} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-5 py-3 text-sm last:border-0">
              <Link to="/projects/$project" params={{ project: c.project }} className="font-medium underline-offset-4 hover:underline">
                <ProjectName id={c.project} />
              </Link>
              <span className="min-w-0 font-mono text-xs break-all text-muted-foreground">{c.env}</span>
              <span className="ml-auto flex items-center gap-2">
                <span className="text-xs text-subtle">{ago(Date.parse(c.at), now)}</span>
                {may && (
                  <Button size="sm" variant="ghost" onClick={() => setLeaving(c.project)}>
                    Disconnect
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {leaving && (
        <ConfirmDialog
          title={`Disconnect ${leaving}?`}
          description="Its env var and read token go. Its running deployments keep their copy until the next one."
          label="Disconnect"
          busy="Disconnecting…"
          destructive
          onConfirm={() => disconnect(leaving)}
          onClose={() => setLeaving(null)}
        />
      )}
    </Panel>
  )
}

function ConnectDialog({ store, onClose }: { store: EdgeConfigDetail; onClose: () => void }) {
  const { data: projects } = useQuery(q.projectNames())
  const { data: stores } = useQuery(q.edgeConfigs())
  const title = useProjectTitles()
  const [project, setProject] = useState('')
  const [env, setEnv] = useState('EDGE_CONFIG')
  const [busy, setBusy] = useState(false)
  const client = useQueryClient()
  const reads = (p: string) => (stores?.stores ?? []).filter((s) => s.projects.some((c) => c.project === p)).length
  const open = (projects ?? []).filter((p) => !store.projects.some((c) => c.project === p.name))
  const envOk = /^[A-Za-z_][A-Za-z0-9_]{0,255}$/.test(env)
  const connect = async () => {
    setBusy(true)
    try {
      const done = await askEdgeConfig<EdgeConfigConnected>({ op: 'connect', id: store.id, project, env })
      await Promise.all([client.invalidateQueries({ queryKey: ['edge-config'] }), client.invalidateQueries({ queryKey: ['env'] })])
      toast.success(`${title(project)} connected`, { description: `${done.env} is set. Redeploy it to read the store.` })
      onClose()
    } catch (e) {
      toast.error('Not connected', { description: (e as Error).message, duration: 15_000 })
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Connect project</DialogTitle>
          <DialogDescription>Sets an env var for Production, Preview and Development.</DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field>
            <FieldLabel>Project</FieldLabel>
            <Select value={project} onValueChange={setProject}>
              <SelectTrigger>
                <SelectValue placeholder="Choose a project" />
              </SelectTrigger>
              <SelectContent>
                {open.map((p) => (
                  <SelectItem key={p.name} value={p.name} disabled={reads(p.name) >= MAX_PER_PROJECT}>
                    {title(p.name)}
                    {reads(p.name) >= MAX_PER_PROJECT ? ` (reads ${MAX_PER_PROJECT} already)` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="ec-env">Env var</FieldLabel>
            <Input id="ec-env" value={env} className="font-mono" onChange={(e) => setEnv(e.target.value)} />
          </Field>
        </FieldGroup>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || !project || !envOk} onClick={() => void connect()}>
            {busy ? 'Connecting…' : 'Connect'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Tokens({ store, may, now }: { store: EdgeConfigDetail; may: boolean; now: number }) {
  const [label, setLabel] = useState<string | null>(null)
  const [made, setMade] = useState<EdgeConfigTokenMade | null>(null)
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  const client = useQueryClient()
  const own = new Set(store.projects.map((c) => c.project))
  const create = async () => {
    setBusy(true)
    try {
      const t = await askEdgeConfig<EdgeConfigTokenMade>({ op: 'token_create', id: store.id, ...(label?.trim() ? { label: label.trim() } : {}) })
      await client.invalidateQueries({ queryKey: ['edge-config'] })
      setLabel(null)
      setMade(t)
    } catch (e) {
      toast.error('No token made', { description: (e as Error).message, duration: 15_000 })
    } finally {
      setBusy(false)
    }
  }
  const remove = async (token: string) => {
    try {
      await askEdgeConfig({ op: 'token_delete', id: store.id, token })
      await client.invalidateQueries({ queryKey: ['edge-config'] })
      toast.success('Token deleted')
    } catch (e) {
      toast.error('Not deleted', { description: (e as Error).message, duration: 15_000 })
      return false
    }
  }
  return (
    <Panel>
      <PanelHeader
        title="Read tokens"
        description="For reading the store from outside your functions."
        actions={
          may && (
            <Button size="sm" variant="outline" onClick={() => setLabel('')}>
              <Plus />
              Create token
            </Button>
          )
        }
      />
      {store.tokens.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted-foreground">No tokens.</p>
      ) : (
        <ul>
          {store.tokens.map((t) => {
            const project = t.label.startsWith('Project ') && own.has(t.label.slice(8))
            return (
              <li key={t.id} className="flex items-center gap-3 border-b px-5 py-3 text-sm last:border-0">
                <span className="font-medium">{t.label}</span>
                <span className="font-mono text-xs text-muted-foreground">••••{t.ends}</span>
                <span className="ml-auto text-xs text-subtle">{ago(Date.parse(t.createdAt), now)}</span>
                {may && !project && (
                  <Button size="sm" variant="ghost" onClick={() => setRemoving(t.id)}>
                    Delete
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {label !== null && (
        <Dialog open onOpenChange={(o) => !o && !busy && setLabel(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Create read token</DialogTitle>
              <DialogDescription>It reads this store only. You see it once.</DialogDescription>
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor="ec-label">Label</FieldLabel>
              <Input id="ec-label" value={label} autoFocus placeholder="Local development" maxLength={100} onChange={(e) => setLabel(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="outline" disabled={busy} onClick={() => setLabel(null)}>
                Cancel
              </Button>
              <Button disabled={busy} onClick={() => void create()}>
                {busy ? 'Creating…' : 'Create'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {made && (
        <Dialog open onOpenChange={(o) => !o && setMade(null)}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Connection string</DialogTitle>
              <DialogDescription>Copy it now: it isn’t shown again. Set it as EDGE_CONFIG.</DialogDescription>
            </DialogHeader>
            <div className="flex min-w-0 items-start gap-2 rounded-lg bg-muted px-3 py-2">
              <code className="min-w-0 flex-1 font-mono text-xs break-all">{made.connectionString}</code>
              <Copyable text={made.connectionString} display="" />
            </div>
            <DialogFooter>
              <Button onClick={() => setMade(null)}>Done</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {removing && (
        <ConfirmDialog
          title="Delete token?"
          description="Anything reading with it is refused within seconds."
          label="Delete"
          busy="Deleting…"
          destructive
          onConfirm={() => remove(removing)}
          onClose={() => setRemoving(null)}
        />
      )}
    </Panel>
  )
}

function Versions({ store, may }: { store: EdgeConfigDetail; may: boolean }) {
  // The loader's query streams behind the page: shown from hydration on, as the server drew it without.
  const hydrated = useHydrated()
  const loaded = useQuery(q.edgeConfigVersions(store.id)).data
  const data = hydrated ? loaded : undefined
  const versions = data?.versions
  const now = useNow(data?.now ?? 0, 60_000)
  const [restoring, setRestoring] = useState<string | null>(null)
  const client = useQueryClient()
  const restore = async (digest: string) => {
    try {
      await askEdgeConfig({ op: 'restore', id: store.id, digest })
      await client.invalidateQueries({ queryKey: ['edge-config'] })
      toast.success('Restored', { description: 'Functions read it within seconds.' })
    } catch (e) {
      toast.error('Not restored', { description: (e as Error).message, duration: 15_000 })
      return false
    }
  }
  return (
    <Panel>
      <PanelHeader title="Backups" description="Every change is kept: the last 50. Restore any of them." />
      {!versions ? (
        <p className="px-5 py-4 text-sm text-muted-foreground">Loading…</p>
      ) : versions.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted-foreground">No changes yet.</p>
      ) : (
        <ul>
          {versions.map((v) => (
            // A version whose items came back (a restore) has an older one's digest.
            <li key={`${v.at} ${v.digest}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-5 py-3 text-sm last:border-0 sm:flex-nowrap">
              <span className={cn('font-mono text-xs', v.live ? 'text-foreground' : 'text-muted-foreground')}>{v.digest.slice(0, 8)}</span>
              {v.live && <Tag tone="success">Live</Tag>}
              <span className="min-w-0 truncate text-muted-foreground max-sm:order-1 max-sm:w-full">
                {v.note?.replace(/[0-9a-f]{32}/, (digest) => digest.slice(0, 8)) ?? 'changed'}
                {v.by ? ` by ${v.by}` : ''}
              </span>
              <span className="tnum ml-auto text-xs text-subtle">
                {num(v.items)} {v.items === 1 ? 'item' : 'items'} · {bytes(v.bytes)} · {ago(Date.parse(v.at), now)}
              </span>
              {may && !v.live && (
                <Button size="sm" variant="ghost" onClick={() => setRestoring(v.digest)}>
                  <RotateCcw />
                  Restore
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {restoring && (
        <ConfirmDialog
          title="Restore this version?"
          description="Its items become the store’s, as a new change."
          label="Restore"
          busy="Restoring…"
          onConfirm={() => restore(restoring)}
          onClose={() => setRestoring(null)}
        />
      )}
    </Panel>
  )
}

function RenameDialog({ store, onClose }: { store: EdgeConfigDetail; onClose: () => void }) {
  const [name, setName] = useState(store.name)
  const [busy, setBusy] = useState(false)
  const client = useQueryClient()
  const ok = /^[a-z0-9_-]{1,64}$/.test(name) && name !== store.name
  const save = async () => {
    setBusy(true)
    try {
      await askEdgeConfig({ op: 'rename', id: store.id, name })
      await client.invalidateQueries({ queryKey: ['edge-config'] })
      onClose()
    } catch (e) {
      toast.error('Not renamed', { description: (e as Error).message, duration: 15_000 })
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Rename store</DialogTitle>
          <DialogDescription>Its id and connection strings stay.</DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="ec-rename">Name</FieldLabel>
          <Input id="ec-rename" value={name} autoFocus onChange={(e) => setName(e.target.value.toLowerCase())} />
        </Field>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || !ok} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
