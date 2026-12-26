/*
 * Project Settings → Drains: where the routers send this project's logs or Web Analytics events
 * (`lib/drains.ts`). A list of the project's drains with what each delivered in the last day, and
 * a side panel in three steps to add or edit one, as Vercel's: the data, what of it, and where.
 * A new drain's signing secret is shown once. Looking is anyone's; changing is a member's.
 */

import { useEffect, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Activity, BarChart3, Ellipsis, Loader2, Plus } from 'lucide-react'
import { toast } from 'sonner'

import { Tag } from '#/components/common'
import { CopyLink } from '#/components/protection'
import { SettingCard } from '#/components/settings'
import { ConfirmDialog } from '#/components/staged'
import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import { Input } from '#/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '#/components/ui/input-group'
import { Label } from '#/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '#/components/ui/sheet'
import { Skeleton } from '#/components/ui/skeleton'
import { Switch } from '#/components/ui/switch'
import { Textarea } from '#/components/ui/textarea'
import { ago, bytes, compact, dateTime, useNow } from '#/lib/format'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'
import { cn } from '#/lib/utils'
import { askDrains, q } from '#/lib/api'
import {
  DRAINS_DOCS,
  ENVIRONMENTS,
  MAX_DRAINS,
  MAX_NAME,
  SOURCES,
  STATE_WORDS,
  TYPES,
  type Drain,
  type DrainFormat,
  type DrainList,
  type DrainState,
  type DrainType,
  type Environment,
  type Source,
  type Tested,
  failureWords,
  headersOf,
  originOf,
  stateOf,
  testWords,
  urlProblem,
} from '#/lib/drains'

type Listed = DrainList['drains'][number]

const STATE_TONE: Record<DrainState, 'success' | 'error' | 'plain'> = { active: 'success', failing: 'error', paused: 'plain', waiting: 'plain' }
const TYPE_ICON: Record<DrainType, typeof Activity> = { log: Activity, analytics: BarChart3 }
const typeLabel = (t: DrainType) => TYPES.find((x) => x.value === t)!.label

/** The URL as a row shows it: no query string, which often holds a key. */
function shortUrl(url: string) {
  try {
    const u = new URL(url)
    return `${u.host}${u.pathname === '/' ? '' : u.pathname}`
  } catch {
    return url
  }
}

/** Ask for a test and follow it until a router has sent it (a few seconds), up to half a minute. */
function useTests(project: string) {
  const [tests, setTests] = useState<Record<string, Tested>>({})
  const run = async (drain: string, given?: string) => {
    setTests((t) => ({ ...t, [drain]: { pending: true } }))
    try {
      const test = given ?? (await askDrains<{ test: string }>({ op: 'test', project, id: drain })).test
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 1_500))
        const r = await askDrains<Tested>({ op: 'tested', project, id: drain, test })
        if (!r.pending) return setTests((t) => ({ ...t, [drain]: r }))
      }
      setTests((t) => ({ ...t, [drain]: { pending: false, ok: false, error: 'no answer yet. Try again in a minute' } }))
    } catch (e) {
      setTests((t) => ({ ...t, [drain]: { pending: false, ok: false, error: (e as Error).message } }))
    }
  }
  return { tests, run }
}

export function DrainsCard({ project }: { project: string }) {
  const client = useQueryClient()
  const role = useRole()
  const may = changesProjects(role)
  const { data, isPending, error } = useQuery(q.drains(project))
  const now = useNow(data?.now ?? Date.now(), 30_000)
  const { tests, run } = useTests(project)
  const [editing, setEditing] = useState<Listed | 'new' | null>(null)
  const [made, setMade] = useState<{ name: string; secret: string } | null>(null)
  const [showMade, setShowMade] = useState(false)
  const [deleting, setDeleting] = useState<Listed | null>(null)
  const drains = data?.drains ?? []
  const full = drains.length >= MAX_DRAINS
  const refresh = () => client.invalidateQueries({ queryKey: ['drains', project] })

  const pause = async (d: Listed, paused: boolean) => {
    try {
      await askDrains({ op: 'update', project, id: d.id, paused })
      await refresh()
      toast.success(paused ? `${d.name} is paused` : `${d.name} is sending again`)
    } catch (e) {
      toast.error(paused ? `${d.name} wasn't paused` : `${d.name} wasn't started again`, { description: (e as Error).message, duration: 15_000 })
    }
  }
  const remove = async (d: Listed) => {
    try {
      await askDrains({ op: 'delete', project, id: d.id })
      await refresh()
      toast.success(`${d.name} is deleted`)
    } catch (e) {
      toast.error(`${d.name} wasn't deleted`, { description: (e as Error).message, duration: 15_000 })
      return false
    }
  }

  return (
    <SettingCard
      title="Drains"
      description="Send this project's logs or Web Analytics events to your own HTTPS endpoint as they happen."
      hint={
        !may ? (
          membersOnly(role, 'adding or changing a drain')
        ) : (
          <>
            Up to {MAX_DRAINS} a project. What they send counts toward spend as outgoing data.{' '}
            <a href={DRAINS_DOCS} target="_blank" rel="noreferrer" className="font-medium text-foreground underline-offset-4 hover:underline">
              Docs
            </a>
          </>
        )
      }
      action={
        may && (
          <Button size="sm" onClick={() => setEditing('new')} disabled={full || isPending}>
            <Plus />
            Add drain
          </Button>
        )
      }
    >
      {error ? (
        <p className="text-sm text-error">The drains couldn't be read: {(error as Error).message}</p>
      ) : isPending ? (
        <div className="divide-y rounded-xl border">
          {['w-32', 'w-24'].map((w) => (
            <div key={w} className="flex items-center gap-3 px-4 py-3.5">
              <Skeleton className="size-4 rounded-full" />
              <Skeleton className={`h-4 ${w}`} />
              <Skeleton className="ml-auto h-5 w-16 rounded-full" />
            </div>
          ))}
        </div>
      ) : drains.length > 0 ? (
        <ul className="divide-y rounded-xl border">
          {drains.map((d) => (
            <DrainRow
              key={d.id}
              d={d}
              now={now}
              test={tests[d.id]}
              actions={
                may && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Actions for ${d.name}`}>
                        <Ellipsis />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      <DropdownMenuItem disabled={d.paused || tests[d.id]?.pending} onSelect={() => void run(d.id)}>
                        Send test
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setEditing(d)}>Edit</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void pause(d, !d.paused)}>
                        {d.paused ? 'Resume' : 'Pause'}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(d)}>
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )
              }
            />
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">No drains yet.</p>
      )}
      {may && full && <p className="mt-2 text-xs text-muted-foreground">This project has {MAX_DRAINS} drains, the most it can have.</p>}

      {editing && (
        <DrainEditor
          project={project}
          drain={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (r) => {
            setEditing(null)
            await refresh()
            if (r.secret) {
              setMade({ name: r.drain.name, secret: r.secret })
              setShowMade(true)
              if (r.drain.test) void run(r.drain.id, r.drain.test.id)
            } else toast.success(`${r.drain.name} is saved`)
          }}
        />
      )}

      <Dialog open={showMade} onOpenChange={setShowMade}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{made?.name} is added</DialogTitle>
            <DialogDescription>Copy its signing secret now: it isn't shown again. Each payload is signed with it in the x-vercel-signature header.</DialogDescription>
          </DialogHeader>
          <code className="block rounded-lg border bg-muted/40 px-3 py-2.5 font-mono text-xs break-all">{made?.secret}</code>
          <p className="text-xs text-muted-foreground">A test record is on its way. Its result shows in the list.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowMade(false)}>
              Done
            </Button>
            <CopyLink load={async () => made?.secret ?? ''} label="Copy secret" />
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {deleting && (
        <ConfirmDialog
          title={`Delete ${deleting.name}?`}
          description="It stops sending at once. Its endpoint gets nothing more from this project."
          label="Delete"
          busy="Deleting…"
          destructive
          onConfirm={() => remove(deleting)}
          onClose={() => setDeleting(null)}
        />
      )}
    </SettingCard>
  )
}

function DrainRow({ d, now, test, actions }: { d: Listed; now: number; test?: Tested; actions: ReactNode }) {
  const state = stateOf(d, d.deliveries)
  const r = d.deliveries
  const Icon = TYPE_ICON[d.type]
  const what = [
    typeLabel(d.type),
    d.type === 'log' && d.sources.length > 0 ? d.sources.map((s) => SOURCES.find((x) => x.value === s)!.label).join(', ') : null,
    d.environments.length === 1 ? ENVIRONMENTS.find((e) => e.value === d.environments[0])!.label : null,
    d.sample < 100 ? `${d.sample}% sampled` : null,
  ].filter(Boolean)
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <p className="truncate text-sm font-medium">{d.name}</p>
          <Tag tone={STATE_TONE[state]}>{STATE_WORDS[state]}</Tag>
        </div>
        <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground" title={shortUrl(d.url)}>
          {shortUrl(d.url)}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">{what.join(' · ')}</p>
        {r && (
          <p className="mt-1 text-xs text-muted-foreground">
            {state === 'failing' ? (
              <span className="text-error" title={r.lastAt ? dateTime(r.lastAt) : undefined}>
                {failureWords(r)} {r.lastAt ? ago(r.lastAt, now) : ''}
              </span>
            ) : r.lastDeliveredAt ? (
              <span title={dateTime(r.lastDeliveredAt)}>Last delivered {ago(r.lastDeliveredAt, now)}</span>
            ) : null}
            {r.records > 0 && (
              <span>
                {' '}
                · {compact(r.records)} records, {bytes(r.bytes)} in the last day
              </span>
            )}
            {r.dropped > 0 && <span className="text-warning"> · {compact(r.dropped)} dropped while the endpoint was behind</span>}
          </p>
        )}
        {test && (
          <p className={cn('mt-1 flex items-center gap-1.5 text-xs', test.pending ? 'text-muted-foreground' : test.ok ? 'text-success' : 'text-error')}>
            {test.pending && <Loader2 className="size-3 animate-spin" />}
            {testWords(test)}
          </p>
        )}
      </div>
      {actions}
    </li>
  )
}

/* ── adding and editing ──────────────────────────────────────── */

type Form = {
  type: DrainType
  name: string
  sources: Source[]
  environments: Environment[]
  sample: string
  url: string
  format: DrainFormat
  gzip: boolean
  headers: string
  /** Editing: the headers are replaced only when this is on. */
  replaceHeaders: boolean
  newSecret: boolean
}

const ALL_SOURCES = SOURCES.map((s) => s.value)
const ALL_ENVIRONMENTS = ENVIRONMENTS.map((e) => e.value)

function formOf(d: Drain | null): Form {
  return {
    type: d?.type ?? 'log',
    name: d?.name ?? '',
    sources: d ? (d.sources.length ? d.sources : ALL_SOURCES) : ALL_SOURCES,
    environments: d ? (d.environments.length ? d.environments : ALL_ENVIRONMENTS) : ALL_ENVIRONMENTS,
    sample: String(d?.sample ?? 100),
    url: d?.url ?? '',
    format: d?.format ?? 'json',
    gzip: d?.gzip ?? true,
    headers: '',
    replaceHeaders: !d,
    newSecret: false,
  }
}

/** All picked is none sent: every one, new sources included. */
const pickedOf = <T extends string>(picked: T[], all: T[]): T[] => (picked.length === all.length ? [] : [...picked].sort())

function problemOf(f: Form, replaceHeaders: boolean): string | null {
  if (!f.name.trim()) return 'Give it a name.'
  if (f.type === 'log' && f.sources.length === 0) return 'Pick at least one source.'
  if (f.environments.length === 0) return 'Pick at least one environment.'
  const sample = Number(f.sample)
  if (!Number.isInteger(sample) || sample < 1 || sample > 100) return 'Sampling is 1 to 100 percent.'
  if (!f.url.trim()) return 'Add the endpoint’s URL.'
  const url = urlProblem(f.url.trim())
  if (url) return url
  if (replaceHeaders) return headersOf(f.headers).problem
  return null
}

function Step({ n, title, description, children }: { n: number; title: string; description?: string; children: ReactNode }) {
  return (
    <section className="grid gap-4 border-b px-6 py-5 last:border-0">
      <div className="flex items-start gap-3">
        <span className="tnum flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium text-muted-foreground">{n}</span>
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
      </div>
      <div className="grid gap-4 sm:pl-9">{children}</div>
    </section>
  )
}

function Checks<T extends string>({ items, picked, onChange, label }: { items: { value: T; label: string; about?: string }[]; picked: T[]; onChange: (v: T[]) => void; label: string }) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-sm font-medium">{label}</legend>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {items.map((i) => (
          <label key={i.value} className="flex items-start gap-2.5 rounded-lg border px-3 py-2 text-sm has-[[data-state=checked]]:border-foreground/30">
            <Checkbox className="mt-0.5" checked={picked.includes(i.value)} onCheckedChange={(on) => onChange(on ? [...picked, i.value] : picked.filter((x) => x !== i.value))} />
            <span className="min-w-0">
              <span className="block">{i.label}</span>
              {i.about && <span className="block text-xs text-muted-foreground">{i.about}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

type Saved = { drain: Drain; secret?: string }

function DrainEditor({ project, drain, onClose, onSaved }: { project: string; drain: Drain | null; onClose: () => void; onSaved: (r: Saved) => void }) {
  const [f, setF] = useState<Form>(() => formOf(drain))
  const [working, setWorking] = useState(false)
  const [tried, setTried] = useState(false)
  const set = (patch: Partial<Form>) => setF((x) => ({ ...x, ...patch }))
  // Header values go only to the host they were added for: another host needs them again.
  const moved = !!drain?.headers.length && !!f.url.trim() && originOf(f.url) !== originOf(drain.url)
  const replaceHeaders = f.replaceHeaders || moved
  const problem = problemOf(f, replaceHeaders)
  useEffect(() => setTried(false), [f.type])

  const save = async () => {
    setTried(true)
    if (problem) return
    setWorking(true)
    const settings = {
      name: f.name.trim(),
      url: f.url.trim(),
      format: f.format,
      gzip: f.gzip,
      sources: f.type === 'log' ? pickedOf(f.sources, ALL_SOURCES) : [],
      environments: pickedOf(f.environments, ALL_ENVIRONMENTS),
      sample: Number(f.sample),
      ...(replaceHeaders ? { headers: headersOf(f.headers).headers } : {}),
    }
    try {
      if (!drain) {
        const r = await askDrains<Saved>({ op: 'create', project, type: f.type, headers: [], ...settings })
        onSaved(r)
      } else {
        const secret = f.newSecret ? randomSecret() : undefined
        const r = await askDrains<{ drain: Drain }>({ op: 'update', project, id: drain.id, ...settings, ...(secret ? { secret } : {}) })
        onSaved({ drain: r.drain, secret })
      }
    } catch (e) {
      toast.error(drain ? `${drain.name} wasn't saved` : 'No drain added', { description: (e as Error).message, duration: 15_000 })
    } finally {
      setWorking(false)
    }
  }

  return (
    <Sheet open onOpenChange={(open) => !open && !working && onClose()}>
      <SheetContent className="w-full gap-0 data-[side=right]:sm:max-w-2xl" showCloseButton={!working}>
        <SheetHeader className="border-b px-6 py-5">
          <SheetTitle className="title">{drain ? `Edit ${drain.name}` : 'Add drain'}</SheetTitle>
          <SheetDescription>Records are sent within seconds, in batches of up to 1 MB.</SheetDescription>
        </SheetHeader>
        <form
          id="drain-form"
          className="scroll-thin min-h-0 flex-1 overflow-y-auto"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <Step n={1} title="Choose data to drain" description={drain ? 'A drain keeps its data type.' : 'One type a drain.'}>
            <div role="radiogroup" aria-label="Data" className="grid gap-2 sm:grid-cols-2">
              {TYPES.map((t) => {
                const Icon = TYPE_ICON[t.value]
                const on = f.type === t.value
                return (
                  <button
                    key={t.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={!!drain && !on}
                    onClick={() => set({ type: t.value })}
                    className={cn(
                      'flex items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                      on ? 'border-foreground/40 bg-muted/50' : 'hover:bg-muted/40',
                      !!drain && !on && 'opacity-50',
                    )}
                  >
                    <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{t.label}</span>
                      <span className="block text-xs text-muted-foreground">{t.about}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </Step>

          <Step n={2} title="Configure the drain">
            <div className="grid gap-2">
              <Label htmlFor="drain-name">Name</Label>
              <Input id="drain-name" value={f.name} onChange={(e) => set({ name: e.target.value.slice(0, MAX_NAME) })} placeholder="Datadog" autoComplete="off" autoFocus={!drain} />
            </div>
            {f.type === 'log' && <Checks label="Sources" items={SOURCES} picked={f.sources} onChange={(sources) => set({ sources })} />}
            <Checks label="Environments" items={ENVIRONMENTS} picked={f.environments} onChange={(environments) => set({ environments })} />
            <div className="grid gap-2">
              <Label htmlFor="drain-sample">Sampling</Label>
              <InputGroup className="w-36">
                <InputGroupInput id="drain-sample" inputMode="numeric" value={f.sample} onChange={(e) => set({ sample: e.target.value.replace(/[^0-9]/g, '').slice(0, 3) })} />
                <InputGroupAddon align="inline-end">
                  <InputGroupText>%</InputGroupText>
                </InputGroupAddon>
              </InputGroup>
              <p className="text-xs text-muted-foreground">{f.type === 'log' ? 'Of requests. A request’s function output goes with it.' : 'Of visitors. A visitor’s events go together.'}</p>
            </div>
          </Step>

          <Step n={3} title="Configure the destination">
            <div className="grid gap-2">
              <Label htmlFor="drain-url">Endpoint URL</Label>
              <Input id="drain-url" value={f.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://example.com/drain" className="font-mono text-xs md:text-xs" spellCheck={false} autoComplete="off" />
            </div>
            <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
              <div className="grid gap-2">
                <Label>Format</Label>
                <Select value={f.format} onValueChange={(v) => set({ format: v as DrainFormat })}>
                  <SelectTrigger className="w-44" aria-label="Format">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="json">JSON array</SelectItem>
                    <SelectItem value="ndjson">NDJSON</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <label className="flex h-9 items-center gap-2.5 text-sm">
                <Switch checked={f.gzip} onCheckedChange={(gzip) => set({ gzip })} size="sm" />
                Gzip payloads
              </label>
            </div>
            <div className="grid gap-2">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="drain-headers">Custom headers</Label>
                {drain && !replaceHeaders && (
                  <Button type="button" variant="outline" size="xs" onClick={() => set({ replaceHeaders: true })}>
                    Replace
                  </Button>
                )}
              </div>
              {moved && !f.replaceHeaders && <p className="text-xs text-muted-foreground">Header values are sent only to the host they were added for. Enter them again for the new one, or leave this empty to send none.</p>}
              {replaceHeaders ? (
                <Textarea
                  id="drain-headers"
                  value={f.headers}
                  onChange={(e) => set({ headers: e.target.value })}
                  rows={3}
                  className="min-h-9 rounded-2xl py-2 font-mono text-xs md:text-xs"
                  placeholder={'Authorization: Bearer …'}
                  spellCheck={false}
                />
              ) : (
                <p className="text-xs text-muted-foreground">{drain?.headers.length ? `Kept and hidden: ${drain.headers.join(', ')}.` : 'None.'}</p>
              )}
              <p className="text-xs text-muted-foreground">One a line, as Name: Value. Values are kept encrypted and never shown again.</p>
            </div>
            {drain && (
              <label className="flex items-start gap-2.5 text-sm">
                <Checkbox className="mt-0.5" checked={f.newSecret} onCheckedChange={(on) => set({ newSecret: on === true })} />
                <span>
                  New signing secret
                  <span className="block text-xs text-muted-foreground">Shown once after saving. The old one stops signing at once.</span>
                </span>
              </label>
            )}
          </Step>
        </form>
        <SheetFooter className="flex-row items-center justify-between gap-3 border-t bg-muted/40 px-6 py-4">
          <p className={cn('min-w-0 text-xs text-muted-foreground', tried && problem && 'text-error')}>{tried && problem ? problem : drain ? 'Changes reach the routers within seconds.' : 'A test record is sent once it’s added.'}</p>
          <div className="flex shrink-0 gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={working}>
              Cancel
            </Button>
            <Button type="submit" form="drain-form" disabled={working}>
              {working ? (
                <>
                  <Loader2 className="animate-spin" /> Saving…
                </>
              ) : drain ? (
                'Save'
              ) : (
                'Add drain'
              )}
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

/** A new signing secret, made in the browser and sent once: 24 random bytes as hex. */
function randomSecret() {
  const b = crypto.getRandomValues(new Uint8Array(24))
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}
