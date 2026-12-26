/*
 * A firewall rule, added or changed in a dialog: its conditions (groups of
 * conditions, a group matching when all of its conditions do, the rule when
 * any group does), what it does, and for how long it holds a client. Saving
 * stages the change (the control function checks it as the routers will run
 * it); its refusal shows here, in the dialog. Opened from the rules list, and
 * from Traffic's "Rate limit…" with a condition already in place.
 */

import { Fragment, useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { CircleAlert, Loader2, Plus, X } from 'lucide-react'

import {
  CONDITION_TYPES,
  type FwAction,
  type FwConfig,
  type FwRule,
  HOLDS,
  MAX_RATE_KEYS,
  NAMED_KEYS,
  OPERATORS,
  OVER_ACTIONS,
  type OverAction,
  RATE_KEYS,
  RULE_ACTIONS,
  RULE_ACTION_ORDER,
  type RateAlgo,
  WINDOW_PRESETS,
  conditionType,
  operatorsFor,
  ruleBody,
  ruleProblem,
  valueText,
  windowText,
} from '#/lib/firewall'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '#/components/ui/select'
import { Switch } from '#/components/ui/switch'
import { Segmented } from './common'
import { Lamp, stagedToast, useFirewallChange } from './firewall-section'

type CondRow = { uid: string; type: string; op: string; neg: boolean; key: string; value: string }
type GroupRow = { uid: string; conditions: CondRow[] }
type Form = {
  name: string
  description: string
  active: boolean
  groups: GroupRow[]
  action: FwAction
  location: string
  permanent: boolean
  hold: string
  limit: string
  window: string
  algo: RateAlgo
  keys: string[]
  over: OverAction
  bypassSystem?: boolean
}

let counter = 0
const uid = () => `c${++counter}`

const blankCondition = (): CondRow => ({ uid: uid(), type: 'path', op: 'pre', neg: false, key: '', value: '' })

function formOf(r: FwRule): Form {
  const m = r.action.mitigate
  return {
    name: r.name,
    description: r.description ?? '',
    active: r.active,
    groups: r.conditionGroup.map((g) => ({
      uid: uid(),
      conditions: g.conditions.map((c) => ({ uid: uid(), type: c.type, op: c.op, neg: !!c.neg, key: c.key ?? '', value: valueText(c.value) })),
    })),
    action: m.action,
    location: m.redirect?.location ?? '',
    permanent: !!m.redirect?.permanent,
    hold: m.actionDuration ?? '',
    limit: String(m.rateLimit?.limit ?? 100),
    window: String(m.rateLimit?.window ?? 60),
    algo: m.rateLimit?.algo ?? 'fixed_window',
    keys: m.rateLimit?.keys ?? ['ip'],
    over: m.rateLimit?.action ?? 'rate_limit',
    bypassSystem: m.bypassSystem,
  }
}

function ruleOf(f: Form, id = ''): FwRule {
  return {
    id,
    name: f.name,
    description: f.description,
    active: f.active,
    conditionGroup: f.groups.map((g) => ({
      conditions: g.conditions.map((c) => ({ type: c.type, op: c.op, neg: c.neg, ...(c.key ? { key: c.key } : {}), value: c.value })),
    })),
    action: {
      mitigate: {
        action: f.action,
        ...(f.bypassSystem !== undefined ? { bypassSystem: f.bypassSystem } : {}),
        ...(f.action === 'redirect' ? { redirect: { location: f.location, permanent: f.permanent } } : {}),
        ...(f.action === 'rate_limit' ? { rateLimit: { algo: f.algo, window: Number(f.window), limit: Number(f.limit), keys: f.keys, action: f.over } } : {}),
        ...(f.hold ? { actionDuration: f.hold } : {}),
      },
    },
  }
}

/** Whether an action may hold the client's address afterwards. */
const holds = (f: Pick<Form, 'action' | 'over'>) => f.action === 'deny' || f.action === 'challenge' || (f.action === 'rate_limit' && f.over !== 'log')

const GROUPS = ['Request', 'Client', 'Where it runs', 'Your app'] as const

export function RuleEditor({
  project,
  rule,
  initial,
  config,
  onClose,
  group,
}: {
  project: string
  /** The rule to change; null adds one. */
  rule: FwRule | null
  /** What a new rule starts as. */
  initial?: FwRule
  config?: FwConfig
  onClose: () => void
  /** The group a new rule starts in (lib/rule-groups.ts). */
  group?: string
}) {
  const navigate = useNavigate()
  const [form, setForm] = useState<Form>(() => formOf(rule ?? initial ?? { id: '', name: '', active: true, conditionGroup: [{ conditions: [{ type: 'path', op: 'pre', value: '' }] }], action: { mitigate: { action: 'deny' } } }))
  const [working, setWorking] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [named, setNamed] = useState<{ kind: (typeof NAMED_KEYS)[number]; name: string }>({ kind: 'header', name: '' })
  const { stage } = useFirewallChange(project)
  const lists = Object.keys(config?.lists ?? {})
  const set = (patch: Partial<Form>) => {
    setRefusal(null)
    setForm((f) => ({ ...f, ...patch }))
  }
  const setGroups = (groups: GroupRow[]) => set({ groups })
  const setCondition = (g: string, c: string, patch: Partial<CondRow>) =>
    setGroups(form.groups.map((x) => (x.uid !== g ? x : { ...x, conditions: x.conditions.map((y) => (y.uid !== c ? y : { ...y, ...patch })) })))
  const built = useMemo(() => ruleOf(form, rule?.id), [form, rule])
  const problem = ruleProblem(built)

  const save = async () => {
    setWorking(true)
    setRefusal(null)
    const body = ruleBody(built)
    try {
      await stage([rule ? { action: 'rules.update', id: rule.id, value: body } : { action: 'rules.insert', value: group ? { ...body, group } : body }], '', { quiet: true })
      stagedToast(rule ? `${body.name} saved` : `${body.name} added`, project, (o) => void navigate(o))
      onClose()
    } catch (e) {
      setRefusal(e instanceof Error ? e.message : String(e))
    } finally {
      setWorking(false)
    }
  }

  const windowS = Number(form.window)
  return (
    <Dialog open onOpenChange={(open) => !open && !working && onClose()}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl" showCloseButton={!working}>
        <DialogHeader className="border-b px-6 pt-6 pb-4">
          <DialogTitle className="title text-lg">{rule ? `Edit ${rule.name}` : 'New rule'}</DialogTitle>
          <DialogDescription>Rules run in order, after your IP blocks. Saving stages the rule; nothing changes for visitors until you publish.</DialogDescription>
        </DialogHeader>
        <form
          id="fw-rule-form"
          // Relative: what's absolutely placed inside (a select's hidden input) scrolls with the form, not the dialog.
          className="scroll-thin relative min-h-0 flex-1 overflow-y-auto"
          onSubmit={(e) => {
            e.preventDefault()
            if (!problem && !working) void save()
          }}
        >
          <section className="grid gap-3 border-b px-6 py-5 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="fw-rule-name">Name</Label>
              <Input id="fw-rule-name" value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="Block .env probes" autoFocus={!initial} maxLength={160} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="fw-rule-description">Description</Label>
              <Input id="fw-rule-description" value={form.description} onChange={(e) => set({ description: e.target.value })} placeholder="Optional" maxLength={256} />
            </div>
          </section>

          <section className="grid gap-3 border-b px-6 py-5">
            <div>
              <h3 className="text-sm font-semibold">If a request matches</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">Every condition in a group must hold; any one group is enough. Comparisons ignore case.</p>
            </div>
            {form.groups.map((g, gi) => (
              <Fragment key={g.uid}>
                {gi > 0 && (
                  <div className="flex items-center gap-3" aria-hidden>
                    <span className="h-px flex-1 bg-border" />
                    <span className="rounded-full border bg-card px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">or</span>
                    <span className="h-px flex-1 bg-border" />
                  </div>
                )}
                <div className="grid gap-2 rounded-2xl border bg-muted/30 p-3">
                  {g.conditions.map((c, ci) => {
                    const t = conditionType(c.type)
                    const ops = operatorsFor(t.kind, c.op, lists.length > 0)
                    const o = OPERATORS[c.op]
                    return (
                      <Fragment key={c.uid}>
                        {ci > 0 && <span className="pl-1 text-xs font-medium text-subtle">and</span>}
                        <div className="flex flex-wrap items-center gap-2">
                          <label className={cn('flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs', c.neg ? 'border-warning/40 bg-warning-soft font-semibold text-warning' : 'border-input bg-card text-muted-foreground')} title="Turn the condition around">
                            <Switch size="sm" checked={c.neg} onCheckedChange={(on) => setCondition(g.uid, c.uid, { neg: on })} aria-label="Not" />
                            Not
                          </label>
                          <Select
                            value={c.type}
                            onValueChange={(v) => {
                              const kind = conditionType(v).kind
                              const next = operatorsFor(kind)
                              setCondition(g.uid, c.uid, { type: v, op: next.includes(c.op) ? c.op : next[0], key: kind === 'keyed' ? c.key : '' })
                            }}
                          >
                            <SelectTrigger size="sm" className="w-40" aria-label="What to look at">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {GROUPS.map((group) => (
                                <SelectGroup key={group}>
                                  <SelectLabel>{group}</SelectLabel>
                                  {CONDITION_TYPES.filter((x) => x.group === group).map((x) => (
                                    <SelectItem key={x.value} value={x.value}>
                                      {x.label}
                                    </SelectItem>
                                  ))}
                                </SelectGroup>
                              ))}
                              {!CONDITION_TYPES.some((x) => x.value === c.type) && <SelectItem value={c.type}>{c.type}</SelectItem>}
                            </SelectContent>
                          </Select>
                          {t.kind === 'keyed' && (
                            <Input
                              value={c.key}
                              onChange={(e) => setCondition(g.uid, c.uid, { key: e.target.value })}
                              placeholder={c.type === 'header' ? 'x-api-key' : c.type === 'cookie' ? 'session' : 'ref'}
                              className="h-8 w-32 font-mono text-xs md:text-xs"
                              aria-label="Its name"
                              spellCheck={false}
                            />
                          )}
                          <Select value={c.op} onValueChange={(v) => setCondition(g.uid, c.uid, { op: v })}>
                            <SelectTrigger size="sm" className="w-36" aria-label="How it's compared">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {ops.map((op) => (
                                <SelectItem key={op} value={op}>
                                  {OPERATORS[op].label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {o?.values === 'none' ? (
                            <span className="flex h-8 min-w-32 flex-1 items-center px-1 text-xs text-subtle">any value</span>
                          ) : o?.values === 'list' ? (
                            <Select value={c.value} onValueChange={(v) => setCondition(g.uid, c.uid, { value: v })}>
                              <SelectTrigger size="sm" className="min-w-40 flex-1" aria-label="Which list">
                                <SelectValue placeholder="Choose a list" />
                              </SelectTrigger>
                              <SelectContent>
                                {lists.map((l) => (
                                  <SelectItem key={l} value={l}>
                                    {l} ({config?.lists?.[l].length ?? 0})
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            <>
                              <Input
                                value={c.value}
                                onChange={(e) => setCondition(g.uid, c.uid, { value: e.target.value })}
                                placeholder={o?.values === 'many' ? `${t.placeholder}, …` : c.op === 're' ? '^/(wp|admin)' : t.placeholder}
                                className="h-8 min-w-40 flex-1 font-mono text-xs md:text-xs"
                                aria-label={o?.values === 'many' ? 'Values, separated by commas' : 'Value'}
                                inputMode={t.kind === 'number' ? 'numeric' : undefined}
                                list={t.choices ? `fw-choices-${c.type}` : undefined}
                                spellCheck={false}
                              />
                              {t.choices && (
                                <datalist id={`fw-choices-${c.type}`}>
                                  {t.choices.map((x) => (
                                    <option key={x} value={x} />
                                  ))}
                                </datalist>
                              )}
                            </>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="text-muted-foreground"
                            aria-label="Remove condition"
                            disabled={form.groups.length === 1 && g.conditions.length === 1}
                            onClick={() => {
                              const left = g.conditions.filter((x) => x.uid !== c.uid)
                              setGroups(left.length ? form.groups.map((x) => (x.uid === g.uid ? { ...x, conditions: left } : x)) : form.groups.filter((x) => x.uid !== g.uid))
                            }}
                          >
                            <X />
                          </Button>
                        </div>
                        {t.hint && ci === g.conditions.length - 1 && c.type !== 'path' ? <p className="pl-1 text-xs text-subtle">{t.hint}</p> : null}
                      </Fragment>
                    )
                  })}
                  <div>
                    <Button type="button" variant="ghost" size="xs" className="text-muted-foreground" onClick={() => setGroups(form.groups.map((x) => (x.uid === g.uid ? { ...x, conditions: [...x.conditions, blankCondition()] } : x)))}>
                      <Plus />
                      And
                    </Button>
                  </div>
                </div>
              </Fragment>
            ))}
            <div>
              <Button type="button" variant="outline" size="xs" onClick={() => setGroups([...form.groups, { uid: uid(), conditions: [blankCondition()] }])}>
                <Plus />
                Or another group
              </Button>
            </div>
          </section>

          <section className="grid gap-3 border-b px-6 py-5">
            <h3 className="text-sm font-semibold">Then</h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="What the rule does">
              {RULE_ACTION_ORDER.map((a) => {
                const on = form.action === a
                return (
                  <button
                    key={a}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => set({ action: a, hold: holds({ action: a, over: form.over }) ? form.hold : '' })}
                    className={cn(
                      'flex flex-col items-start gap-1 rounded-2xl border bg-card px-3.5 py-2.5 text-left transition-colors outline-none hover:border-foreground/25 focus-visible:ring-[3px] focus-visible:ring-ring/50',
                      on && 'border-signal-line bg-signal-soft hover:border-signal-line',
                    )}
                  >
                    <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <Lamp action={RULE_ACTIONS[a].traffic} />
                      {RULE_ACTIONS[a].label}
                    </span>
                    <span className="text-xs leading-snug text-muted-foreground">{RULE_ACTIONS[a].about}</span>
                  </button>
                )
              })}
            </div>

            {form.action === 'redirect' && (
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <Input value={form.location} onChange={(e) => set({ location: e.target.value })} placeholder="/blocked or https://example.com/moved" className="font-mono text-xs md:text-xs" aria-label="Where to" spellCheck={false} />
                <label className="flex items-center gap-2 text-sm">
                  <Switch checked={form.permanent} onCheckedChange={(on) => set({ permanent: on })} />
                  Permanent ({form.permanent ? '301' : '307'})
                </label>
              </div>
            )}

            {form.action === 'rate_limit' && (
              <div className="grid gap-4 rounded-2xl border bg-muted/30 p-4">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="grid gap-1.5">
                    <Label htmlFor="fw-rl-limit" className="text-xs">Requests</Label>
                    <Input id="fw-rl-limit" value={form.limit} onChange={(e) => set({ limit: e.target.value.replace(/\D/g, '').slice(0, 8) })} inputMode="numeric" className="tnum w-28" />
                  </div>
                  <span className="pb-2 text-sm text-muted-foreground">per</span>
                  <div className="grid gap-1.5">
                    <Label htmlFor="fw-rl-window" className="text-xs">Window, seconds (10 to 3,600)</Label>
                    <div className="flex items-center gap-2">
                      <Input id="fw-rl-window" value={form.window} onChange={(e) => set({ window: e.target.value.replace(/\D/g, '').slice(0, 4) })} inputMode="numeric" className="tnum w-24" />
                      <div className="flex flex-wrap gap-1">
                        {WINDOW_PRESETS.map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => set({ window: String(s) })}
                            className={cn('h-7 rounded-full border px-2.5 text-xs transition-colors', windowS === s ? 'border-foreground/40 bg-foreground/8 font-medium text-foreground' : 'border-input bg-card text-muted-foreground hover:text-foreground')}
                          >
                            {windowText(s)}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="grid gap-1.5">
                  <span className="text-xs font-medium">Counting</span>
                  <Segmented
                    label="How requests are counted"
                    value={form.algo}
                    onChange={(v) => set({ algo: v })}
                    className="w-fit"
                    options={[
                      { value: 'fixed_window', label: 'Fixed window', title: 'Windows start on the clock; the count starts again in each' },
                      { value: 'token_bucket', label: 'Token bucket', title: 'Up to the limit at once, then the limit per window as they come back' },
                    ]}
                  />
                  <p className="text-xs text-subtle">
                    {form.algo === 'fixed_window' ? 'Windows start on the clock, every window; the count starts again in each.' : 'The limit at once, then the limit per window as it refills: smooths bursts.'}
                  </p>
                </div>
                <div className="grid gap-1.5">
                  <span className="text-xs font-medium">Count each</span>
                  <div className="flex flex-wrap gap-1.5">
                    {RATE_KEYS.map((k) => {
                      const on = form.keys.includes(k.value)
                      return (
                        <button
                          key={k.value}
                          type="button"
                          aria-pressed={on}
                          onClick={() => set({ keys: on ? form.keys.filter((x) => x !== k.value) : [...form.keys, k.value] })}
                          className={cn('h-7 rounded-full border px-3 text-xs transition-colors', on ? 'border-signal-line bg-signal-soft font-medium text-signal-ink' : 'border-input bg-card text-muted-foreground hover:text-foreground')}
                        >
                          {k.label}
                        </button>
                      )
                    })}
                    {form.keys
                      .filter((k) => !RATE_KEYS.some((x) => x.value === k))
                      .map((k) => (
                        <span key={k} className="inline-flex h-7 items-center gap-1 rounded-full border border-signal-line bg-signal-soft pr-1 pl-3 font-mono text-xs text-signal-ink">
                          {k}
                          <button type="button" className="flex size-5 items-center justify-center rounded-full hover:bg-foreground/10" aria-label={`Stop counting by ${k}`} onClick={() => set({ keys: form.keys.filter((x) => x !== k) })}>
                            <X className="size-3" />
                          </button>
                        </span>
                      ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Select value={named.kind} onValueChange={(v) => setNamed({ ...named, kind: v as (typeof NAMED_KEYS)[number] })}>
                      <SelectTrigger size="sm" className="w-28" aria-label="Kind of key">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="header">Header</SelectItem>
                        <SelectItem value="cookie">Cookie</SelectItem>
                        <SelectItem value="query">Query</SelectItem>
                      </SelectContent>
                    </Select>
                    <Input
                      value={named.name}
                      onChange={(e) => setNamed({ ...named, name: e.target.value })}
                      placeholder={named.kind === 'header' ? 'x-api-key' : named.kind === 'cookie' ? 'session' : 'user'}
                      className="h-8 w-40 font-mono text-xs md:text-xs"
                      aria-label="Its name"
                      spellCheck={false}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.preventDefault()
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!named.name.trim() || form.keys.length >= MAX_RATE_KEYS}
                      onClick={() => {
                        const key = `${named.kind}:${named.name.trim().toLowerCase()}`
                        if (!form.keys.includes(key)) set({ keys: [...form.keys, key] })
                        setNamed({ ...named, name: '' })
                      }}
                    >
                      <Plus />
                      Key
                    </Button>
                  </div>
                  <p className="text-xs text-subtle">Several keys count each combination apart. An IPv6 address counts by its /64. Requests without a key’s value share one count.</p>
                </div>
                <div className="grid gap-1.5">
                  <span className="text-xs font-medium">Over the limit</span>
                  <Select value={form.over} onValueChange={(v) => set({ over: v as OverAction, hold: v === 'log' ? '' : form.hold })}>
                    <SelectTrigger className="w-60" aria-label="What a request over the limit gets">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(OVER_ACTIONS) as OverAction[]).map((a) => (
                        <SelectItem key={a} value={a}>
                          {OVER_ACTIONS[a]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-subtle">Under the limit, the request goes on to the next rule.</p>
                </div>
              </div>
            )}

            {holds(form) && (
              <div className="grid gap-1.5">
                <span className="text-xs font-medium">{form.action === 'rate_limit' ? 'Then hold a client that goes over' : 'Then hold the address'}</span>
                <Segmented
                  label="How long to hold the address"
                  value={form.hold || 'none'}
                  onChange={(v) => set({ hold: v === 'none' ? '' : v })}
                  className="w-fit max-w-full overflow-x-auto"
                  options={[{ value: 'none', label: 'Don’t' }, ...(HOLDS.includes(form.hold as (typeof HOLDS)[number]) || !form.hold ? [] : [{ value: form.hold, label: form.hold }]), ...HOLDS.map((h) => ({ value: h, label: h }))]}
                />
                <p className="text-xs text-subtle">
                  {form.hold
                    ? `Every request from that address to this project gets the same answer for ${form.hold}, on each router.`
                    : 'Only the requests that match are answered.'}
                </p>
              </div>
            )}
          </section>

          <section className="flex items-center justify-between gap-4 px-6 py-4">
            <div>
              <h3 className="text-sm font-semibold">On</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">A rule that’s off stays in the list and does nothing.</p>
            </div>
            <Switch checked={form.active} onCheckedChange={(on) => set({ active: on })} aria-label="Rule on" />
          </section>
        </form>
        {refusal && (
          <div className="flex items-start gap-2.5 border-t border-error/25 bg-error-soft px-6 py-3 text-sm text-error" role="alert">
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            <p className="min-w-0 break-words">
              <span className="font-semibold">Not saved. </span>
              {refusal}
            </p>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/40 px-6 py-4">
          <p className={cn('min-w-0 text-xs text-muted-foreground', problem && form.name && 'text-warning')}>{problem && form.name ? problem : 'Checked as the routers will run it before it’s staged.'}</p>
          <div className="ml-auto flex shrink-0 gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={working}>
              Cancel
            </Button>
            <Button type="submit" form="fw-rule-form" disabled={!!problem || working}>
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
        </div>
      </DialogContent>
    </Dialog>
  )
}
