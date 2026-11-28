import { createContext, useContext, useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Ellipsis, FileUp, GitBranch, Loader2, Lock, Search } from 'lucide-react'
import { toast } from 'sonner'

import { q, removeEnvVar, setEnvVars } from '#/lib/api'
import { useRole } from '#/lib/roles'
import type { Deployment, EnvVar, Environment, SharedEnvVar } from '#/lib/data/types'
import { ago, useNow } from '#/lib/format'
import { branchProblem } from '#/lib/git'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import { InputGroup, InputGroupAddon, InputGroupInput } from '#/components/ui/input-group'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/components/ui/select'
import { Textarea } from '#/components/ui/textarea'
import { openDeploymentAction } from './actions'
import { Copyable, PageHeader, Tag } from './common'
import { useProjectTitles } from './project-name'

type Target = Environment

/**
 * The environments a variable can be set for: production's and previews' are
 * what deployments run with; Development's are for running the app on your
 * machine (`forkrail env pull`), and only they can be read back.
 */
const TARGETS: { value: Target; label: string }[] = [
  { value: 'production', label: 'Production' },
  { value: 'preview', label: 'Preview' },
  { value: 'development', label: 'Development' },
]

function envLabel(targets: Environment[]) {
  if (TARGETS.every((t) => targets.includes(t.value))) return 'All environments'
  if (targets.length === 2 && targets.includes('production') && targets.includes('preview')) return 'Production and Preview'
  return TARGETS.filter((t) => targets.includes(t.value))
    .map((t) => t.label)
    .join(', ')
}

const VALID_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/
/** Names the platform keeps for itself (crates/cli/src/deploy.rs, `RESERVED_ENV` and `RESERVED_ENV_PREFIXES`). */
const RESERVED = new Set(['_HANDLER', '_X_AMZN_TRACE_ID', 'AWS_ACCESS_KEY', 'AWS_SECRET_KEY', 'AWS_EXECUTION_ENV', 'HOME', 'LAMBDA_RUNTIME_DIR', 'LAMBDA_TASK_ROOT', 'NOW_REGION', 'PATH', 'PYTHONPATH', 'TEMP', 'TZ'])
const RESERVED_PREFIX = /^(AWS_LAMBDA_|FORKRAIL_|_X_AMZN_)/

export function keyProblem(key: string) {
  if (!key) return null
  if (!VALID_KEY.test(key)) return 'Letters, digits and underscores, not starting with a digit.'
  if (RESERVED.has(key) || RESERVED_PREFIX.test(key)) return 'Kept for the platform: AWS_LAMBDA_*, FORKRAIL_*, PATH, HOME, TZ and the like.'
  return null
}

export function EnvView({ project }: { project?: string }) {
  const { data } = useSuspenseQuery(q.env(project))
  const now = useNow(data.now, 30_000)
  const [text, setText] = useState('')
  const [env, setEnv] = useState<'all' | Environment>('all')

  const filter = <T extends EnvVar>(rows: T[]) => {
    const needle = text.trim().toLowerCase()
    return rows.filter((v) => (env === 'all' || v.targets.includes(env)) && (!needle || v.key.toLowerCase().includes(needle)))
  }
  const own = filter(data.own)
  const shared = filter(data.shared)

  const body = (
    <>
      {project && <AddVariable project={project} />}

      <div className={cn('mb-3 flex flex-wrap items-center gap-2', project && 'mt-8')}>
        <InputGroup className="min-w-[200px] flex-1">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput value={text} onChange={(e) => setText(e.target.value)} placeholder="Search variables…" aria-label="Search variables" />
        </InputGroup>
        <Select value={env} onValueChange={(v) => setEnv(v as 'all' | Environment)}>
          <SelectTrigger className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All environments</SelectItem>
            {TARGETS.map((e) => (
              <SelectItem key={e.value} value={e.value}>
                {e.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {project && <VarList rows={own} now={now} project={project} empty="This project has no variables yet." />}
      {!project && <VarList rows={shared} now={now} empty="No variables yet." />}
    </>
  )

  return (
    <>
      <PageHeader
        title={project || !data.sample ? 'Environment variables' : 'Shared environment variables'}
        actions={project ? <Copyable text={`forkrail env pull --project ${project}`} className="rounded-xl bg-muted/60 py-1 pr-1 pl-3" /> : undefined}
        description={
          project
            ? "Values are encrypted with your install's own key. Deployments use Production's and Preview's, which nobody can read back; a change applies to the next deployment or redeploy. Development's are for running the app on your machine: forkrail env pull writes them to .env.local."
            : data.sample
              ? 'Set once, linked to many projects. A project can override any of them with its own.'
              : 'Every variable your projects set, and which projects set it. Each project sets its own on its Environment Variables page.'
        }
      />

      {project ? <Changes project={project}>{body}</Changes> : body}
    </>
  )
}

type Changed = (title: string, targets: Target[], branch?: string) => Promise<void>
const ChangedContext = createContext<Changed>(async () => {})

/**
 * After a change: fetch again, and offer the redeploy that applies it to
 * production. The toast's button opens the dialog in the dashboard's layout
 * (`openDeploymentAction`): a form's, or this page's, may be gone by then.
 */
function Changes({ project, children }: { project: string; children: ReactNode }) {
  const client = useQueryClient()
  const { data } = useQuery(q.deployments(project))
  const production = data?.deployments.find((d) => d.current)
  const changed: Changed = async (title, targets, branch) => {
    await client.invalidateQueries({ queryKey: ['env'] })
    await client.invalidateQueries({ queryKey: ['settings', project] })
    const redeploy = production && targets.includes('production') ? { label: 'Redeploy production', onClick: () => openDeploymentAction('redeploy', production as Deployment) } : undefined
    const local = targets.includes('development')
    const description = branch
      ? `The next preview of ${branch} uses it.`
      : targets.every((t) => t === 'development')
        ? 'forkrail env pull brings it to your machine.'
        : `The next deployment or redeploy uses it${local ? '; forkrail env pull brings Development’s to your machine' : ''}.`
    // With a button it stays long enough to be read and clicked.
    toast.success(title, { description, action: redeploy, duration: redeploy ? 12_000 : undefined })
  }
  return (
    <ChangedContext value={changed}>
      {children}
    </ChangedContext>
  )
}

const useChanged = () => useContext(ChangedContext)

function failed(what: string, error: string) {
  toast.error(what, { description: error, duration: 15_000 })
}

function VarList({ rows, now, project, empty }: { rows: (EnvVar | SharedEnvVar)[]; now: number; project?: string; empty: string }) {
  if (!rows.length) return <div className="rounded-2xl border border-dashed border-input px-4 py-10 text-center text-sm text-muted-foreground">{empty}</div>
  return (
    <div className="overflow-hidden rounded-2xl bg-card shadow-card">
      {rows.map((v) => (
        <VarRow key={`${v.key} ${v.branch ?? ''}`} v={v} now={now} project={project} />
      ))}
    </div>
  )
}

function VarRow({ v, now, project }: { v: EnvVar | SharedEnvVar; now: number; project?: string }) {
  const [dialog, setDialog] = useState<'edit' | 'remove' | null>(null)
  const title = useProjectTitles()
  const projects = 'projects' in v ? v.projects.map((p) => title(p)) : null
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b px-5 py-3 transition-colors last:border-0 hover:bg-muted/60 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_170px_auto]">
      <div className="min-w-0">
        <p className="truncate font-mono text-xs font-semibold">{v.key}</p>
        {v.branch ? (
          <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" title={`For ${v.branch}’s previews, over Preview’s own value`}>
            <span className="shrink-0">Preview</span>
            <span className="inline-flex min-w-0 items-center gap-1 rounded-md bg-muted px-1.5 py-px font-mono text-[11px] text-foreground/80">
              <GitBranch className="size-3 shrink-0" />
              <span className="truncate">{v.branch}</span>
            </span>
          </p>
        ) : (
          <p className="mt-0.5 text-xs text-muted-foreground">{envLabel(v.targets)}</p>
        )}
      </div>
      <div
        className="col-span-2 flex min-w-0 items-center gap-1.5 text-muted-foreground md:col-span-1"
        title={
          v.branch
            ? `Encrypted. Previews of ${v.branch} use it over Preview’s own; nobody can read it back here.`
            : v.targets.includes('development')
              ? 'Encrypted. Development’s value comes back with forkrail env pull; the others never do.'
              : 'Encrypted. Deployments use it; nobody can read it back here.'
        }
      >
        <Lock className="size-3.5 shrink-0" />
        <span className="truncate font-mono text-xs">••••••••••••</span>
      </div>
      <div className="hidden text-xs text-muted-foreground md:block">
        {projects ? <Tag title={projects.join(', ')}>{projects.length === 1 ? projects[0] : `${projects.length} projects`}</Tag> : v.updatedAt ? <span>Updated {ago(v.updatedAt, now)}</span> : null}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="row-start-1 text-muted-foreground md:row-start-auto" aria-label={`Actions for ${v.key}`}>
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          {project && <DropdownMenuItem onSelect={() => setDialog('edit')}>Replace value</DropdownMenuItem>}
          <DropdownMenuItem onSelect={() => navigator.clipboard?.writeText(v.key)}>Copy name</DropdownMenuItem>
          {project && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setDialog('remove')}>
                Remove
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {project && dialog === 'edit' && <EditDialog project={project} v={v} onClose={() => setDialog(null)} />}
      {project && dialog === 'remove' && <RemoveDialog project={project} v={v} onClose={() => setDialog(null)} />}
    </div>
  )
}

/**
 * The environments chosen in a form. A developer's are previews only:
 * production's variables are a member's to change, so it's never among them.
 */
function useTargets(initial: Target[]) {
  const previewOnly = useRole() === 'Developer'
  const [chosen, setChosen] = useState<Target[]>(initial)
  return [previewOnly ? chosen.filter((t) => t !== 'production') : chosen, setChosen] as const
}

/**
 * Where a form's value goes, as the control function takes it: the targets,
 * or with a branch, that Git branch's previews alone.
 */
function scopeOf(targets: Target[], branch: Branch) {
  return branch === null ? { targets } : { branch }
}

/** For Preview: every branch (null), or one, by name (empty while it's being typed). */
type Branch = string | null

/** Whether a form can be sent: an environment, or a branch git would allow. */
function scopeReady(targets: Target[], branch: Branch) {
  return branch === null ? targets.length > 0 : !!branch && !branchProblem(branch)
}

/**
 * The environments a form's value is for. With `branch`, Preview's can be for
 * all its branches or one, as a branch's own value over Preview's: then it's
 * Preview's alone.
 */
function TargetChoice({
  targets,
  onChange,
  idPrefix,
  branch,
}: {
  targets: Target[]
  onChange: (t: Target[]) => void
  idPrefix: string
  branch?: { project: string; value: Branch; onChange: (b: Branch) => void }
}) {
  const previewOnly = useRole() === 'Developer'
  const one = branch !== undefined && branch.value !== null
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <span className="text-sm font-medium">Environments</span>
        {TARGETS.map((e) => {
          const locked = previewOnly && e.value === 'production'
          const branchOnly = one && e.value !== 'preview'
          return (
            <label
              key={e.value}
              htmlFor={`${idPrefix}-${e.value}`}
              className={`flex items-center gap-2 text-sm ${locked || branchOnly ? 'text-muted-foreground' : ''}`}
              title={locked ? "Production's variables are a member's to change" : branchOnly ? 'A branch’s value is for its previews only' : undefined}
            >
              <Checkbox
                id={`${idPrefix}-${e.value}`}
                checked={one ? e.value === 'preview' : targets.includes(e.value)}
                disabled={locked || one}
                onCheckedChange={(on) => onChange(on ? [...targets, e.value] : targets.filter((x) => x !== e.value))}
              />
              {e.label}
            </label>
          )
        })}
        {previewOnly && <span className="text-xs text-muted-foreground">Production's are a member's to change.</span>}
      </div>
      {branch && (one || targets.includes('preview')) && <BranchChoice {...branch} idPrefix={idPrefix} onPreviewOnly={() => onChange(['preview'])} />}
    </div>
  )
}

/** Preview's branches: all of them, or one, typed or picked from the branches its previews came from. */
function BranchChoice({ project, value, onChange, idPrefix, onPreviewOnly }: { project: string; value: Branch; onChange: (b: Branch) => void; idPrefix: string; onPreviewOnly: () => void }) {
  const { data } = useQuery(q.deployments(project))
  const seen = [...new Set((data?.deployments ?? []).filter((d) => d.target === 'preview' && d.git?.branch && d.git.branch !== 'HEAD').map((d) => d.git!.branch))].slice(0, 30)
  const problem = value ? branchProblem(value) : null
  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">Preview branches</span>
        <Select
          value={value === null ? 'all' : 'one'}
          onValueChange={(v) => {
            if (v === 'all') return onChange(null)
            onChange('')
            onPreviewOnly()
          }}
        >
          <SelectTrigger className="w-48" aria-label="Preview branches">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All preview branches</SelectItem>
            <SelectItem value="one">One branch</SelectItem>
          </SelectContent>
        </Select>
        {value !== null && (
          <InputGroup className="w-full sm:w-64">
            <InputGroupAddon>
              <GitBranch />
            </InputGroupAddon>
            <InputGroupInput
              value={value}
              onChange={(e) => onChange(e.target.value.trim())}
              placeholder="feature/login"
              list={`${idPrefix}-branches`}
              className="font-mono text-xs md:text-xs"
              aria-label="Branch"
              aria-invalid={!!problem}
              autoComplete="off"
              spellCheck={false}
              autoFocus
            />
          </InputGroup>
        )}
        <datalist id={`${idPrefix}-branches`}>
          {seen.map((b) => (
            <option key={b} value={b} />
          ))}
        </datalist>
      </div>
      {value !== null && (
        <p className={cn('text-xs text-muted-foreground', problem && 'text-error')}>{problem ?? 'Its previews get this value over Preview’s own, and every other Preview value still.'}</p>
      )}
    </div>
  )
}

function AddVariable({ project }: { project: string }) {
  const [key, setKey] = useState('')
  const [value, setValue] = useState('')
  const [targets, setTargets] = useTargets(['production', 'preview'])
  const [branch, setBranch] = useState<Branch>(null)
  const [saving, setSaving] = useState(false)
  const [importing, setImporting] = useState(false)
  const changed = useChanged()
  const problem = keyProblem(key)
  const save = async () => {
    setSaving(true)
    try {
      const r = await setEnvVars({ data: { project, values: { [key]: value }, ...scopeOf(targets, branch) } })
      if (!r.ok) return failed(`${key} wasn't saved`, r.error)
      setKey('')
      setValue('')
      await changed(branch === null ? `${key} saved` : `${key} saved for ${branch}`, branch === null ? targets : ['preview'], branch ?? undefined)
    } catch (e) {
      failed(`${key} wasn't saved`, (e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <form
      className="overflow-hidden rounded-2xl bg-card shadow-card"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div className="grid gap-4 p-5 md:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="env-key">Key</Label>
          <Input
            id="env-key"
            value={key}
            onChange={(e) => setKey(e.target.value.toUpperCase().replace(/\s+/g, '_'))}
            placeholder="CLIENT_KEY"
            className="font-mono text-xs md:text-xs"
            aria-invalid={!!problem}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="env-value">Value</Label>
          <Textarea
            id="env-value"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            rows={1}
            className="min-h-9 rounded-2xl py-2 font-mono text-xs md:text-xs"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <div className="md:col-span-2">
          <TargetChoice targets={targets} onChange={setTargets} idPrefix="env-add" branch={{ project, value: branch, onChange: setBranch }} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/40 px-5 py-3">
        <p className={cn('text-xs text-muted-foreground', problem && 'text-error')}>
          {problem ?? (branch === null && targets.includes('development') ? 'Development’s value can be pulled to your machine; the others are never read back.' : 'Once saved, a value can be replaced or removed, never read back.')}
        </p>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={() => setImporting(true)}>
            <FileUp />
            Import .env
          </Button>
          <Button type="submit" disabled={!key || !!problem || !value || !scopeReady(targets, branch) || saving}>
            {saving ? (
              <>
                <Loader2 className="animate-spin" /> Saving…
              </>
            ) : (
              'Save'
            )}
          </Button>
        </div>
      </div>
      {importing && <ImportDialog project={project} onClose={() => setImporting(false)} />}
    </form>
  )
}

/** A `.env` file's variables: `KEY=value` lines, `export` and quotes allowed, comments skipped. */
export function parseDotenv(text: string): { values: Record<string, string>; skipped: string[] } {
  const values: Record<string, string> = {}
  const skipped: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line)
    if (!m) {
      skipped.push(line.split('=')[0].slice(0, 40))
      continue
    }
    let value = m[2]
    if (value.startsWith('"') && value.lastIndexOf('"') > 0) {
      value = value.slice(1, value.lastIndexOf('"')).replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\')
    } else if (value.startsWith("'") && value.lastIndexOf("'") > 0) {
      value = value.slice(1, value.lastIndexOf("'"))
    } else {
      value = value.replace(/\s+#.*$/, '').trim()
    }
    if (!value || keyProblem(m[1])) skipped.push(m[1])
    else values[m[1]] = value
  }
  return { values, skipped }
}

function FormDialog({
  title,
  description,
  children,
  working,
  onClose,
  submit,
  disabled,
  destructive,
}: {
  title: string
  description: ReactNode
  children?: ReactNode
  working: boolean
  onClose: () => void
  submit: { label: string; busy: string; run: () => void }
  disabled?: boolean
  destructive?: boolean
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && !working && onClose()}>
      <DialogContent className="sm:max-w-lg" showCloseButton={!working}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={working}>
            Cancel
          </Button>
          <Button type="button" variant={destructive ? 'destructive' : 'default'} disabled={disabled || working} onClick={submit.run}>
            {working ? (
              <>
                <Loader2 className="animate-spin" /> {submit.busy}
              </>
            ) : (
              submit.label
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ImportDialog({ project, onClose }: { project: string; onClose: () => void }) {
  const [text, setText] = useState('')
  const [targets, setTargets] = useTargets(['production', 'preview'])
  const [branch, setBranch] = useState<Branch>(null)
  const [working, setWorking] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const changed = useChanged()
  const { values, skipped } = parseDotenv(text)
  const keys = Object.keys(values)
  const run = async () => {
    setWorking(true)
    try {
      const r = await setEnvVars({ data: { project, values, ...scopeOf(targets, branch) } })
      if (!r.ok) return failed("The variables weren't saved", r.error)
      await changed(`${keys.length} variables saved${branch === null ? '' : ` for ${branch}`}`, branch === null ? targets : ['preview'], branch ?? undefined)
      onClose()
    } catch (e) {
      failed("The variables weren't saved", (e as Error).message)
    } finally {
      setWorking(false)
    }
  }
  return (
    <FormDialog
      title="Import a .env file"
      description="Paste its contents or choose the file. It's read here in the browser; only the variables are sent, and nothing is kept but their encrypted values."
      working={working}
      onClose={onClose}
      disabled={!keys.length || !scopeReady(targets, branch)}
      submit={{ label: keys.length ? `Save ${keys.length} variable${keys.length === 1 ? '' : 's'}` : 'Save', busy: 'Saving…', run }}
    >
      <div className="grid gap-3">
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={8}
          placeholder={'API_KEY=…\nDATABASE_URL="postgres://…"'}
          className="rounded-2xl font-mono text-xs md:text-xs"
          autoComplete="off"
          spellCheck={false}
          aria-label=".env contents"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => file.current?.click()}>
            Choose file…
          </Button>
          <input
            ref={file}
            type="file"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (f && f.size < 256 * 1024) setText(await f.text())
              e.target.value = ''
            }}
          />
          <span className="text-xs text-muted-foreground">
            {keys.length ? `${keys.length} found: ${keys.slice(0, 6).join(', ')}${keys.length > 6 ? '…' : ''}` : 'None found yet.'}
            {skipped.length > 0 && ` Skipped ${skipped.length}: ${skipped.slice(0, 4).join(', ')}${skipped.length > 4 ? '…' : ''}.`}
          </span>
        </div>
        <TargetChoice targets={targets} onChange={setTargets} idPrefix="env-import" branch={{ project, value: branch, onChange: setBranch }} />
      </div>
    </FormDialog>
  )
}

const targetsOf = (v: EnvVar) => TARGETS.map((t) => t.value).filter((t) => v.targets.includes(t))

function EditDialog({ project, v, onClose }: { project: string; v: EnvVar; onClose: () => void }) {
  const [value, setValue] = useState('')
  const [targets, setTargets] = useTargets(targetsOf(v))
  const [working, setWorking] = useState(false)
  const changed = useChanged()
  // A branch's own value stays its own.
  const scope = v.branch ? { branch: v.branch } : { targets }
  const run = async () => {
    setWorking(true)
    try {
      const r = await setEnvVars({ data: { project, values: { [v.key]: value }, ...scope } })
      if (!r.ok) return failed(`${v.key} wasn't saved`, r.error)
      await changed(`${v.key} replaced`, v.branch ? ['preview'] : targets, v.branch)
      onClose()
    } catch (e) {
      failed(`${v.key} wasn't saved`, (e as Error).message)
    } finally {
      setWorking(false)
    }
  }
  return (
    <FormDialog
      title={`Replace ${v.key}`}
      description={
        v.branch
          ? `The value it has now isn't shown here. The new one replaces it for previews of ${v.branch}.`
          : "The value it has now isn't shown here. The new one replaces it for the environments chosen."
      }
      working={working}
      onClose={onClose}
      disabled={!value || (!v.branch && !targets.length)}
      submit={{ label: 'Save', busy: 'Saving…', run }}
    >
      <div className="grid gap-3">
        <Textarea value={value} onChange={(e) => setValue(e.target.value)} rows={3} className="rounded-2xl font-mono text-xs md:text-xs" autoComplete="off" spellCheck={false} aria-label="New value" autoFocus />
        {!v.branch && <TargetChoice targets={targets} onChange={setTargets} idPrefix={`env-edit-${v.key}`} />}
      </div>
    </FormDialog>
  )
}

function RemoveDialog({ project, v, onClose }: { project: string; v: EnvVar; onClose: () => void }) {
  const [targets, setTargets] = useTargets(targetsOf(v))
  const [working, setWorking] = useState(false)
  const changed = useChanged()
  const run = async () => {
    setWorking(true)
    try {
      const r = await removeEnvVar({ data: { project, key: v.key, ...(v.branch ? { branch: v.branch } : { targets }) } })
      if (!r.ok) return failed(`${v.key} wasn't removed`, r.error)
      await changed(v.branch ? `${v.key} removed from ${v.branch}` : `${v.key} removed`, v.branch ? ['preview'] : targets, v.branch)
      onClose()
    } catch (e) {
      failed(`${v.key} wasn't removed`, (e as Error).message)
    } finally {
      setWorking(false)
    }
  }
  return (
    <FormDialog
      title={`Remove ${v.key}`}
      description={
        v.branch
          ? `${v.branch}’s own value is deleted: its next preview gets Preview’s value of ${v.key}, if there is one. Deployments made before keep the value they were made with.`
          : "Its value is deleted. Deployments made before keep the value they were made with; the next deployment won't have it. A branch's own value of it stays."
      }
      working={working}
      onClose={onClose}
      disabled={!v.branch && !targets.length}
      destructive
      submit={{ label: 'Remove', busy: 'Removing…', run }}
    >
      {!v.branch && <TargetChoice targets={targets} onChange={setTargets} idPrefix={`env-rm-${v.key}`} />}
    </FormDialog>
  )
}
