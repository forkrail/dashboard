/*
 * A project's own routing rules: redirects, rewrites, status codes and header
 * or query changes, matched in order on the path and on conditions about the
 * request, before the deployment's own vercel.json. Changed here without a
 * deployment; every change is staged until it's published (staged.tsx). The
 * editor's form and the rule it makes are in lib/routing.ts.
 */

import { useState, type ReactNode } from 'react'
import { keepPreviousData, useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { useHydrated } from '@tanstack/react-router'
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CircleSlash,
  CornerUpRight,
  Ellipsis,
  Hash,
  Loader2,
  Plus,
  Route as RouteIcon,
  Shuffle,
  SlidersHorizontal,
  X,
  type LucideIcon,
} from 'lucide-react'
import { toast } from 'sonner'

import { askRouting, q } from '#/lib/api'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'
import {
  type ConditionField,
  type ConditionOp,
  type ConditionRow,
  type ModifierRow,
  type PrimaryAction,
  REDIRECT_STATUSES,
  type RouteTest,
  type RoutingRule,
  type RuleForm,
  type RuleType,
  STATUS_LABEL,
  type SrcSyntax,
  type Staged,
  type TransformOp,
  type TransformType,
  describeTransform,
  emptyForm,
  formOf,
  formProblem,
  ruleName,
  ruleOf,
  uid,
} from '#/lib/routing'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '#/components/ui/sheet'
import { Switch } from '#/components/ui/switch'
import { Textarea } from '#/components/ui/textarea'
import { Bone } from './skeletons'
import { Tag } from './common'
import { TabHeader } from './routing-section'
import { ConfirmDialog, HistoryPanel, StagedBar, TestBox, VersionSwitch, type View, failed, useRoutingChange, viewParam } from './staged'

export const ROUTING_DESCRIPTION = 'Redirect, rewrite, answer with a status or change headers, by path and by what the request carries. Rules run in order, before each deployment’s own; changes are staged until you publish them.'

const TYPES: Record<RuleType, { label: string; icon: LucideIcon }> = {
  redirect: { label: 'Redirect', icon: CornerUpRight },
  rewrite: { label: 'Rewrite', icon: Shuffle },
  set_status: { label: 'Status', icon: Hash },
  transform: { label: 'Modify', icon: SlidersHorizontal },
}

const SYNTAXES: { value: SrcSyntax; label: string; placeholder: string; hint: string }[] = [
  { value: 'equals', label: 'Exact', placeholder: '/about', hint: 'The path exactly as written.' },
  { value: 'path-to-regexp', label: 'Path pattern', placeholder: '/blog/:slug', hint: ':name matches a segment, :name* the rest of the path; use them in the destination as :name.' },
  { value: 'regex', label: 'Regex', placeholder: '^/blog/(.*)$', hint: 'A regular expression on the path; its groups are $1, $2… in the destination.' },
]

const FIELDS: { value: ConditionField; label: string }[] = [
  { value: 'header', label: 'Header' },
  { value: 'cookie', label: 'Cookie' },
  { value: 'query', label: 'Query' },
  { value: 'host', label: 'Host' },
]

const OPS: { value: ConditionOp; label: string }[] = [
  { value: 'equals', label: 'equals' },
  { value: 'contains', label: 'contains' },
  { value: 'starts', label: 'starts with' },
  { value: 'ends', label: 'ends with' },
  { value: 'regex', label: 'matches regex' },
  { value: 'exists', label: 'exists' },
]

const MODIFY_TYPES: { value: TransformType; label: string }[] = [
  { value: 'response.headers', label: 'Response header' },
  { value: 'request.headers', label: 'Request header' },
  { value: 'request.query', label: 'Query parameter' },
]

const MODIFY_OPS: { value: TransformOp; label: string }[] = [
  { value: 'set', label: 'Set' },
  { value: 'append', label: 'Append' },
  { value: 'delete', label: 'Delete' },
]

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']

export function RoutingRulesView({ project }: { project: string }) {
  const { data: versions } = useSuspenseQuery(q.routingVersions(project, 'routes'))
  const role = useRole()
  const may = changesProjects(role)
  const why = membersOnly(role, 'changing routing rules')
  const [view, setView] = useState<View>(null)
  const [editing, setEditing] = useState<RoutingRule | 'new' | null>(null)
  const list = useQuery({ ...q.routingRules(project, viewParam(view)), placeholderData: keepPreviousData })
  // The list streams behind the page, so the browser can have it before it hydrates what the
  // server drew without it: shown from hydration on.
  const hydrated = useHydrated()
  const data = hydrated ? list.data : undefined
  const editable = !data || data.version == null || data.version === (data.staging ?? data.live)
  const rules = data?.rules ?? []

  return (
    <>
      <TabHeader
        description={ROUTING_DESCRIPTION}
        actions={
          may && (
            <Button onClick={() => setEditing('new')}>
              <Plus />
              Add rule
            </Button>
          )
        }
      />

      <StagedBar project={project} set="routes" versions={versions} may={may} why={why} />

      {(versions.staging || (view && view !== 'live')) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <VersionSwitch set="routes" versions={versions} view={view} onView={setView} />
          {!editable && <span className="text-xs text-muted-foreground">{view === 'live' ? 'Showing what is live. Changes are made to staging.' : 'Showing an older version. Restore it from History to make it live.'}</span>}
        </div>
      )}

      {hydrated && list.isError ? (
        <div className="rounded-2xl border border-dashed border-input px-4 py-10 text-center text-sm text-error">{(list.error as Error).message}</div>
      ) : !data ? (
        <RulesSkeleton />
      ) : rules.length === 0 ? (
        <EmptyRules may={may && editable} why={why} onAdd={() => setEditing('new')} />
      ) : (
        <RuleList project={project} rules={rules} may={may && editable} onEdit={setEditing} />
      )}

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-2">
        <RuleTester project={project} view={view} />
        <HistoryPanel project={project} set="routes" versions={versions} may={may} view={view} onView={setView} />
      </div>

      {editing && <RuleEditor project={project} rule={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => setView(null)} />}
    </>
  )
}

function RulesSkeleton() {
  return (
    <div className="overflow-hidden rounded-2xl bg-card shadow-card" aria-busy="true" aria-label="Loading">
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b px-5 py-4 last:border-0">
          <Bone className="w-6" />
          <div className="flex flex-1 flex-col gap-2">
            <Bone className={i % 2 ? 'w-1/4' : 'w-1/3'} />
            <Bone className="h-3 w-1/2 opacity-60" />
          </div>
          <Bone className="w-16" />
        </div>
      ))}
    </div>
  )
}

function EmptyRules({ may, why, onAdd }: { may: boolean; why: string; onAdd: () => void }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-input px-6 py-12 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-signal-soft text-signal-ink">
        <RouteIcon className="size-5" />
      </span>
      <p className="mt-4 text-base font-semibold">No routing rules yet</p>
      <p className="mt-1.5 max-w-md text-sm text-muted-foreground">
        Send /docs to another site, answer 410 for a retired path, add a header to every response, or rewrite by country or cookie, without deploying again.
      </p>
      <p className="mt-1.5 max-w-md text-xs text-muted-foreground">The routes a deployment brings (its vercel.json, its framework’s) aren’t listed here: each deploy sets them.</p>
      {may ? (
        <Button className="mt-5" variant="outline" onClick={onAdd}>
          <Plus />
          Add rule
        </Button>
      ) : (
        <p className="mt-4 max-w-md text-xs text-muted-foreground">{why}</p>
      )}
    </div>
  )
}

/** A rule's conditions and changes in a few words. */
function ruleSummary(rule: RoutingRule) {
  const r = rule.route
  const parts: string[] = []
  const conditions = (r.has?.length ?? 0) + (r.missing?.length ?? 0)
  if (conditions) parts.push(`${conditions} condition${conditions === 1 ? '' : 's'}`)
  const changes = (r.transforms?.length ?? 0) + Object.keys(r.headers ?? {}).length
  if (changes) parts.push(`${changes} change${changes === 1 ? '' : 's'}`)
  if (r.caseSensitive) parts.push('case sensitive')
  return parts
}

function RuleList({ project, rules, may, onEdit }: { project: string; rules: RoutingRule[]; may: boolean; onEdit: (r: RoutingRule) => void }) {
  const change = useRoutingChange(project, 'routes')
  const [busy, setBusy] = useState<string | null>(null)
  const [removing, setRemoving] = useState<RoutingRule | null>(null)
  const act = async (id: string, request: Parameters<typeof change>[0], failure: string, done?: string) => {
    setBusy(id)
    const r = await change<Staged>(request, failure)
    setBusy(null)
    if (r && done) toast.success(done, { description: 'Staged: publish it to apply.' })
  }
  return (
    <>
      <ol className="overflow-hidden rounded-2xl bg-card shadow-card">
        {rules.map((rule, i) => {
          const type = TYPES[rule.type] ?? TYPES.transform
          const summary = ruleSummary(rule)
          return (
            <li
              key={rule.id}
              className={cn(
                'grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-b px-4 py-3.5 transition-colors last:border-0 hover:bg-muted/50 md:px-5',
                !rule.enabled && 'opacity-60',
              )}
            >
              <div className="flex items-center gap-1">
                {may && (
                  <div className="flex flex-col">
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="text-muted-foreground"
                      disabled={i === 0 || !!busy}
                      aria-label={`Move ${rule.name} up`}
                      onClick={() => act(rule.id, { op: 'move', id: rule.id, position: { placement: 'at', index: i } }, `${rule.name} wasn't moved`)}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="text-muted-foreground"
                      disabled={i === rules.length - 1 || !!busy}
                      aria-label={`Move ${rule.name} down`}
                      onClick={() => act(rule.id, { op: 'move', id: rule.id, position: { placement: 'at', index: i + 2 } }, `${rule.name} wasn't moved`)}
                    >
                      <ArrowDown />
                    </Button>
                  </div>
                )}
                <span className="tnum w-6 text-center text-xs font-medium text-subtle">{i + 1}</span>
              </div>
              <button type="button" className="min-w-0 text-left" onClick={() => onEdit(rule)} disabled={!may} title={may ? 'Edit' : undefined}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-semibold">{rule.name}</span>
                  <Tag tone={rule.type === 'redirect' ? 'signal' : 'plain'}>
                    <type.icon />
                    {type.label}
                    {rule.route.status ? <span className="tnum">{rule.route.status}</span> : null}
                  </Tag>
                  {!rule.enabled && (
                    <Tag>
                      <CircleSlash />
                      Off
                    </Tag>
                  )}
                </div>
                <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs text-muted-foreground">
                  <span className="truncate text-foreground" title={rule.route.src}>
                    {rule.route.src}
                  </span>
                  {rule.route.dest && (
                    <>
                      <ArrowRight className="size-3.5 shrink-0 text-subtle" />
                      <span className="truncate" title={rule.route.dest}>
                        {rule.route.dest}
                      </span>
                    </>
                  )}
                </div>
                {(rule.description || summary.length > 0) && (
                  <p className="mt-1 truncate text-xs text-muted-foreground">{[rule.description, summary.join(' · ')].filter(Boolean).join(' — ')}</p>
                )}
              </button>
              <div className="flex items-center gap-2">
                {busy === rule.id && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
                <Switch
                  checked={rule.enabled}
                  disabled={!may || !!busy}
                  aria-label={rule.enabled ? `Turn ${rule.name} off` : `Turn ${rule.name} on`}
                  onCheckedChange={(on) => act(rule.id, { op: 'enable', id: rule.id, enabled: on }, `${rule.name} wasn't ${on ? 'turned on' : 'turned off'}`, `${rule.name} turned ${on ? 'on' : 'off'}`)}
                />
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Actions for ${rule.name}`}>
                      <Ellipsis />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    {may && <DropdownMenuItem onSelect={() => onEdit(rule)}>Edit</DropdownMenuItem>}
                    {may && (
                      <DropdownMenuItem
                        onSelect={() => {
                          const copy = ruleOf({ ...formOf(rule), name: `${rule.name} copy` })
                          void act(rule.id, { op: 'add', rule: copy, position: { placement: 'after', id: rule.id } }, `${rule.name} wasn't copied`, `${rule.name} copied`)
                        }}
                      >
                        Duplicate
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onSelect={() => navigator.clipboard?.writeText(JSON.stringify(ruleOf(formOf(rule)), null, 2))}>Copy as JSON</DropdownMenuItem>
                    {may && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(rule)}>
                          Delete
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </li>
          )
        })}
      </ol>
      {removing && (
        <ConfirmDialog
          title={`Delete ${removing.name}`}
          description="The rule stops applying once the change is published."
          label="Delete"
          busy="Deleting…"
          destructive
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            const r = await change<Staged>({ op: 'remove', ids: [removing.id] }, `${removing.name} wasn't deleted`)
            if (!r) return false
            toast.success(`${removing.name} deleted`, { description: 'Staged: publish it to apply.' })
          }}
        />
      )}
    </>
  )
}

/* ── the editor ─────────────────────────────────────────────── */

function Section({ title, description, children, action }: { title: string; description?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="grid gap-3 border-b px-6 py-5 last:border-0">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

const mono = 'font-mono text-xs md:text-xs'

function RuleEditor({ project, rule, onClose, onSaved }: { project: string; rule: RoutingRule | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<RuleForm>(() => (rule ? formOf(rule) : emptyForm()))
  const [working, setWorking] = useState(false)
  const change = useRoutingChange(project, 'routes')
  const set = (patch: Partial<RuleForm>) => setForm((f) => ({ ...f, ...patch }))
  const setCondition = (id: string, patch: Partial<ConditionRow>) => set({ conditions: form.conditions.map((c) => (c.uid === id ? { ...c, ...patch, raw: patch.op && patch.op !== 'custom' ? undefined : c.raw } : c)) })
  const setModifier = (id: string, patch: Partial<ModifierRow>) => set({ modifiers: form.modifiers.map((m) => (m.uid === id ? { ...m, ...patch, raw: undefined } : m)) })
  const problem = formProblem(form)
  const syntax = SYNTAXES.find((s) => s.value === form.syntax) ?? SYNTAXES[1]

  const save = async () => {
    setWorking(true)
    const body = ruleOf(form)
    const r = await change<Staged>(rule ? { op: 'update', id: rule.id, rule: body } : { op: 'add', rule: body }, `${body.name} wasn't saved`)
    setWorking(false)
    if (!r) return
    onSaved()
    toast.success(rule ? `${body.name} saved` : `${body.name} added`, { description: 'Staged: publish it to apply.' })
    onClose()
  }

  return (
    <Sheet open onOpenChange={(open) => !open && !working && onClose()}>
      <SheetContent className="w-full gap-0 data-[side=right]:sm:max-w-2xl" showCloseButton={!working}>
        <SheetHeader className="border-b px-6 py-5">
          <SheetTitle className="title">{rule ? `Edit ${rule.name}` : 'New routing rule'}</SheetTitle>
          <SheetDescription>When a request matches the path and every condition, the rule acts. Saving stages it; nothing changes until you publish.</SheetDescription>
        </SheetHeader>
        <form
          id="rule-form"
          className="scroll-thin min-h-0 flex-1 overflow-y-auto"
          onSubmit={(e) => {
            e.preventDefault()
            if (!problem) void save()
          }}
        >
          <Section title="Rule">
            <div className="grid gap-2">
              <Label htmlFor="rule-name">Name</Label>
              <Input id="rule-name" value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="Old docs to the new site" autoFocus maxLength={256} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="rule-description">Description</Label>
              <Textarea id="rule-description" value={form.description} onChange={(e) => set({ description: e.target.value })} rows={2} className="min-h-9 rounded-2xl py-2" placeholder="Optional" maxLength={1024} />
            </div>
          </Section>

          <Section title="If the path matches" description={syntax.hint}>
            <div className="flex gap-2">
              <Select value={form.syntax} onValueChange={(v) => set({ syntax: v as SrcSyntax })}>
                <SelectTrigger className="w-40 shrink-0" aria-label="How the path is matched">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SYNTAXES.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input value={form.src} onChange={(e) => set({ src: e.target.value })} placeholder={syntax.placeholder} className={mono} aria-label="Path" spellCheck={false} />
            </div>
            <label className="flex items-center gap-2.5 text-sm">
              <Switch checked={form.caseSensitive} onCheckedChange={(on) => set({ caseSensitive: on })} size="sm" />
              Case sensitive
            </label>
          </Section>

          <Section
            title="And every condition holds"
            description="On a header, cookie, query parameter or the host. “Not” turns a condition around."
            action={
              <Button type="button" variant="outline" size="xs" onClick={() => set({ conditions: [...form.conditions, { uid: uid(), field: 'header', key: '', op: 'equals', value: '', negate: false }] })}>
                <Plus />
                Condition
              </Button>
            }
          >
            {form.conditions.length === 0 ? (
              <p className="text-xs text-subtle">None: the path is enough.</p>
            ) : (
              <div className="grid gap-2">
                {form.conditions.map((c) => (
                  <div key={c.uid} className="grid grid-cols-[7rem_minmax(0,1fr)_auto] gap-2 rounded-xl border bg-muted/30 p-2 sm:grid-cols-[6.5rem_minmax(0,1fr)_8.5rem_minmax(0,1fr)_auto_auto]">
                    <Select value={c.field} onValueChange={(v) => setCondition(c.uid, { field: v as ConditionField })}>
                      <SelectTrigger size="sm" className="w-full" aria-label="Field">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {FIELDS.map((f) => (
                          <SelectItem key={f.value} value={f.value}>
                            {f.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {c.field === 'host' ? (
                      <span className="flex h-8 items-center px-1 text-xs text-subtle">the request’s host</span>
                    ) : (
                      <Input value={c.key} onChange={(e) => setCondition(c.uid, { key: e.target.value })} placeholder={c.field === 'header' ? 'x-country' : c.field === 'cookie' ? 'session' : 'ref'} className={cn('h-8', mono)} aria-label="Name" spellCheck={false} />
                    )}
                    <Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground sm:order-last" aria-label="Remove condition" onClick={() => set({ conditions: form.conditions.filter((x) => x.uid !== c.uid) })}>
                      <X />
                    </Button>
                    <Select value={c.op} onValueChange={(v) => setCondition(c.uid, { op: v as ConditionOp })}>
                      <SelectTrigger size="sm" className="w-full" aria-label="Operator">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {OPS.map((o) => (
                          <SelectItem key={o.value} value={o.value}>
                            {o.label}
                          </SelectItem>
                        ))}
                        {c.op === 'custom' && <SelectItem value="custom">as saved</SelectItem>}
                      </SelectContent>
                    </Select>
                    {c.op === 'exists' ? (
                      <span className="flex h-8 items-center px-1 text-xs text-subtle">any value</span>
                    ) : (
                      <Input
                        value={c.value}
                        onChange={(e) => setCondition(c.uid, { value: e.target.value })}
                        readOnly={c.op === 'custom'}
                        placeholder={c.op === 'regex' ? '^(US|CA)$' : 'value'}
                        className={cn('h-8', mono)}
                        aria-label="Value"
                        spellCheck={false}
                        title={c.op === 'custom' ? 'Kept as it was saved; choose an operator to change it' : undefined}
                      />
                    )}
                    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Switch size="sm" checked={c.negate} onCheckedChange={(on) => setCondition(c.uid, { negate: on })} />
                      Not
                    </label>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title="Then">
            <div className="flex flex-wrap gap-2">
              <Select value={form.action} onValueChange={(v) => set({ action: v as PrimaryAction })}>
                <SelectTrigger className="w-44" aria-label="Action">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="rewrite">Rewrite</SelectItem>
                  <SelectItem value="redirect">Redirect</SelectItem>
                  <SelectItem value="status">Answer with a status</SelectItem>
                  <SelectItem value="none">Only modify</SelectItem>
                </SelectContent>
              </Select>
              {form.action === 'redirect' && (
                <Select value={String(form.redirectStatus)} onValueChange={(v) => set({ redirectStatus: Number(v) })}>
                  <SelectTrigger className="w-52" aria-label="Redirect status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {REDIRECT_STATUSES.map((s) => (
                      <SelectItem key={s} value={String(s)}>
                        {STATUS_LABEL[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {form.action === 'status' && (
                <Input value={form.status} onChange={(e) => set({ status: e.target.value.replace(/\D/g, '').slice(0, 3) })} className="tnum w-24" aria-label="Status code" inputMode="numeric" />
              )}
            </div>
            {(form.action === 'rewrite' || form.action === 'redirect') && (
              <Input
                value={form.dest}
                onChange={(e) => set({ dest: e.target.value })}
                placeholder={form.action === 'rewrite' ? '/api/:path* or https://docs.example.com/$1' : 'https://example.com/new'}
                className={mono}
                aria-label="Destination"
                spellCheck={false}
              />
            )}
            <p className="text-xs text-muted-foreground">
              {form.action === 'rewrite'
                ? 'Serves the destination at the same address: a path of this project, or another site, which the router fetches.'
                : form.action === 'redirect'
                  ? 'Sends the visitor to the destination.'
                  : form.action === 'status'
                    ? 'Answers with this status and nothing else, before the deployment.'
                    : 'Only the changes below apply, and the request goes on to the next rule.'}
            </p>
          </Section>

          <Section
            title="Also modify"
            description="Headers of the request or the response, and the request’s query. Values may use what the path captured."
            action={
              <Button type="button" variant="outline" size="xs" onClick={() => set({ modifiers: [...form.modifiers, { uid: uid(), type: 'response.headers', op: 'set', key: '', value: '' }] })}>
                <Plus />
                Change
              </Button>
            }
          >
            {form.modifiers.length === 0 && Object.keys(form.headers).length === 0 ? (
              <p className="text-xs text-subtle">Nothing.</p>
            ) : (
              <div className="grid gap-2">
                {Object.entries(form.headers).map(([k, v]) => (
                  <div key={`h-${k}`} className="flex items-center gap-2 rounded-xl border bg-muted/30 px-3 py-2 text-xs">
                    <span className="text-muted-foreground">Response header</span>
                    <span className="truncate font-mono">
                      {k}: {v}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="ml-auto text-muted-foreground"
                      aria-label={`Remove ${k}`}
                      onClick={() => set({ headers: Object.fromEntries(Object.entries(form.headers).filter(([x]) => x !== k)) })}
                    >
                      <X />
                    </Button>
                  </div>
                ))}
                {form.modifiers.map((m) => (
                  <div key={m.uid} className="grid grid-cols-[minmax(0,1fr)_6rem_auto] gap-2 rounded-xl border bg-muted/30 p-2 sm:grid-cols-[10.5rem_5.5rem_minmax(0,1fr)_minmax(0,1fr)_auto]">
                    <Select value={m.type} onValueChange={(v) => setModifier(m.uid, { type: v as TransformType })}>
                      <SelectTrigger size="sm" className="w-full" aria-label="What to change">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MODIFY_TYPES.map((t) => (
                          <SelectItem key={t.value} value={t.value}>
                            {t.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={m.op} onValueChange={(v) => setModifier(m.uid, { op: v as TransformOp })}>
                      <SelectTrigger size="sm" className="w-full" aria-label="How">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MODIFY_OPS.map((o) => (
                          <SelectItem key={o.value} value={o.value}>
                            {o.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground sm:order-last" aria-label="Remove change" onClick={() => set({ modifiers: form.modifiers.filter((x) => x.uid !== m.uid) })}>
                      <X />
                    </Button>
                    <Input value={m.key} onChange={(e) => setModifier(m.uid, { key: e.target.value })} placeholder={m.type === 'request.query' ? 'utm_source' : 'x-frame-options'} className={cn('h-8', mono)} aria-label="Name" spellCheck={false} />
                    {m.op === 'delete' ? (
                      <span className="flex h-8 items-center px-1 text-xs text-subtle">removed</span>
                    ) : (
                      <Input value={m.value} onChange={(e) => setModifier(m.uid, { value: e.target.value })} placeholder="value" className={cn('h-8', mono)} aria-label="Value" spellCheck={false} />
                    )}
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title="Enabled" description="A rule that's off stays in the list and does nothing.">
            <label className="flex items-center gap-2.5 text-sm">
              <Switch checked={form.enabled} onCheckedChange={(on) => set({ enabled: on })} />
              {form.enabled ? 'On' : 'Off'}
            </label>
          </Section>
        </form>
        <SheetFooter className="flex-row items-center justify-between gap-3 border-t bg-muted/40 px-6 py-4">
          <p className={cn('min-w-0 text-xs text-muted-foreground', problem && form.name && 'text-error')}>{problem ?? 'Saved rules are checked before they are staged.'}</p>
          <div className="flex shrink-0 gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={working}>
              Cancel
            </Button>
            <Button type="submit" form="rule-form" disabled={!!problem || working}>
              {working ? (
                <>
                  <Loader2 className="animate-spin" /> Saving…
                </>
              ) : rule ? (
                'Save'
              ) : (
                'Add rule'
              )}
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

/* ── the tester ─────────────────────────────────────────────── */

const ACTIONS: Record<RouteTest['action'], string> = { redirect: 'Redirect', rewrite: 'Rewrite', status: 'Status', continue: 'No rule decides' }

function parseHeaders(text: string) {
  const out: Record<string, string> = {}
  for (const line of text.split(/\r?\n/)) {
    const at = line.indexOf(':')
    if (at > 0) out[line.slice(0, at).trim()] = line.slice(at + 1).trim()
  }
  return out
}

function RuleTester({ project, view }: { project: string; view: View }) {
  const [url, setUrl] = useState('')
  const [method, setMethod] = useState('GET')
  const [headers, setHeaders] = useState('')
  const [showHeaders, setShowHeaders] = useState(false)
  const [result, setResult] = useState<RouteTest | null>(null)
  const [working, setWorking] = useState(false)
  const run = async () => {
    setWorking(true)
    try {
      const h = parseHeaders(headers)
      const r = await askRouting<Partial<RouteTest>>(project, 'routes', { op: 'test', url: url.trim(), method, headers: Object.keys(h).length ? h : undefined, version: viewParam(view) })
      setResult({ url: r.url || url.trim(), rule: r.rule ?? null, action: r.action ?? 'continue', to: r.to ?? null, status: r.status ?? null, headers: r.headers ?? [], transforms: r.transforms ?? [] })
    } catch (e) {
      failed("The URL wasn't tested", e)
    } finally {
      setWorking(false)
    }
  }
  const name = result ? ruleName(result.rule) : null
  return (
    <TestBox
      title="Test a URL"
      description="Which rule decides a request, and what it changes. A path, or a full URL to test a host."
      result={
        result && (
          <div className="grid min-w-0 gap-3 text-sm">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Tag tone={result.action === 'continue' ? 'plain' : 'signal'}>
                {result.status && result.action !== 'continue' ? <span className="tnum">{result.status}</span> : null}
                {ACTIONS[result.action] ?? result.action}
              </Tag>
              {name && <span className="font-medium">{name}</span>}
              {result.to && (
                <span className="flex min-w-0 items-center gap-2">
                  <ArrowRight className="size-3.5 shrink-0 text-subtle" />
                  <span className="truncate font-mono text-xs" title={result.to}>
                    {result.to}
                  </span>
                </span>
              )}
            </div>
            {result.action === 'continue' && <p className="text-xs text-muted-foreground">The request goes on to the deployment{result.headers.length || result.transforms.length ? ', with the changes below' : ''}.</p>}
            {(result.headers.length > 0 || result.transforms.length > 0) && (
              <ul className="grid gap-1 font-mono text-xs">
                {result.headers.map((h, i) => (
                  <li key={`h${i}`} className="truncate">
                    <span className="text-muted-foreground">response header </span>
                    {h.key}: {h.value}
                  </li>
                ))}
                {result.transforms.map((t, i) => (
                  <li key={`t${i}`} className="truncate">
                    {describeTransform(t)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      }
    >
      <form
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (url.trim()) void run()
        }}
      >
        <div className="flex gap-2">
          <Select value={method} onValueChange={setMethod}>
            <SelectTrigger className="w-24 shrink-0" aria-label="Method">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {METHODS.map((m) => (
                <SelectItem key={m} value={m}>
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="/blog/hello?ref=mail" className={mono} aria-label="URL to test" spellCheck={false} />
          <Button type="submit" variant="outline" disabled={!url.trim() || working}>
            {working ? <Loader2 className="animate-spin" /> : null}
            Test
          </Button>
        </div>
        {showHeaders ? (
          <Textarea value={headers} onChange={(e) => setHeaders(e.target.value)} rows={3} placeholder={'cookie: session=1\nx-country: US'} className={cn('rounded-2xl', mono)} aria-label="Request headers, one a line" spellCheck={false} />
        ) : (
          <button type="button" className="w-fit text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => setShowHeaders(true)}>
            Add request headers
          </button>
        )}
      </form>
    </TestBox>
  )
}
