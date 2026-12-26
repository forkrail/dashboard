/*
 * The Firewall section's Settings: the editor. Custom rules in order (moved,
 * turned on and off, added and changed in a dialog, removed), the switch for
 * all of them, IP blocks, a request to try against them, and every version.
 * Each change stages a new version, shown here with what it changes against
 * what's live; Publish makes it live on every router within about a second,
 * Discard drops it, and an older version can be made live again. All through
 * the control function's `firewall` action (crates/cli/src/firewall.rs).
 */

import { useState, type ReactNode } from 'react'
import { useHydrated, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { CircleAlert, CircleDot, Ellipsis, GitCommitVertical, Loader2, Plus, ShieldBan, Upload } from 'lucide-react'

import { askFirewall, q } from '#/lib/api'
import {
  type FwChange,
  type FwDiff,
  type FwPublished,
  type FwRule,
  type FwTest,
  type FwVersion,
  type FwVersions,
  IP_ACTIONS,
  type IpAction,
  type IpBlock,
  RULE_ACTIONS,
  describeAction,
  describeCondition,
  ruleBody,
} from '#/lib/firewall'
import { ago, dateTime, useNow } from '#/lib/format'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import { Input } from '#/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/components/ui/select'
import { Switch } from '#/components/ui/switch'
import { Textarea } from '#/components/ui/textarea'
import { Panel, PanelHeader, Segmented, Tag } from './common'
import { RuleEditor } from './firewall-rule-editor'
import { ActionTag, DoesTag, InfoTip, Unavailable, changeText, pendingText, useFirewallChange } from './firewall-section'
import { Bone } from './skeletons'
import { ConfirmDialog, TestBox, failed } from './staged'
import { DefaultRulesFolder } from './firewall-defaults'
import { NewGroupButton, RuleGroupPage, type RuleListHooks, useRuleGroupRows } from './firewall-groups'
import { groupMoveText } from '#/lib/rule-groups'

const shortId = (id: string) => id.replace(/^v_/, '')
const capital = (s: string) => (s ? `${s[0].toUpperCase()}${s.slice(1)}` : s)

export function FirewallSettings({ project, group }: { project: string; group?: string /* a group of rules open */ }) {
  // The browser can have the rules before it hydrates what the server drew without them.
  const hydrated = useHydrated()
  const view = useQuery(q.firewall(project))
  const answer = hydrated ? view.data : undefined
  const versions = useQuery(q.firewallVersions(project))
  const role = useRole()
  const may = changesProjects(role)
  const why = membersOnly(role, 'changing the firewall')
  const [editing, setEditing] = useState<FwRule | 'new' | null>(null)
  const [ipEditing, setIpEditing] = useState<IpBlock | 'new' | null>(null)
  const config = answer?.config
  const pending = answer?.pending ?? []
  // What the draft changes, by id, to mark those rows.
  const marks = new Map(pending.filter((c) => c.id).map((c) => [c.id!, c.change]))
  const groupRows = useRuleGroupRows({ project, config, may, marks }) // groups of rules, like folders

  if (view.isError) {
    return (
      <Panel>
        <Unavailable error={view.error} />
      </Panel>
    )
  }

  // A group of rules, or the default rules, on a page of their own (components/firewall-groups.tsx).
  if (group) {
    return (
      <>
        {answer?.staging && <DraftBar project={project} changes={pending} versions={versions.data} may={may} why={why} />}
        {!may && role && <p className="mb-5 max-w-2xl text-xs text-muted-foreground">{why}</p>}
        <RuleGroupPage
          project={project}
          group={group}
          config={config}
          may={may}
          onAdd={() => setEditing('new')}
          list={(rules, hooks) => <RuleList project={project} rules={rules} may={may} marks={marks} dim={!config?.firewallEnabled} onEdit={setEditing} groups={hooks} />}
        />
        {editing && <RuleEditor project={project} rule={editing === 'new' ? null : editing} config={config} group={group} onClose={() => setEditing(null)} />}
      </>
    )
  }

  return (
    <>
      {answer?.staging && <DraftBar project={project} changes={pending} versions={versions.data} may={may} why={why} />}
      {!may && role && <p className="mb-5 max-w-2xl text-xs text-muted-foreground">{why}</p>}

      <section aria-labelledby="fw-rules" className="mb-8">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h2 id="fw-rules" className="title flex items-center gap-1.5 text-base">
              Custom rules
              <InfoTip>A deny, a challenge, a rate limit once it’s over its limit, or a redirect answers the request and stops the check. A bypass skips the rules below it. A log rule notes the request and goes on.</InfoTip>
            </h2>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">Checked top to bottom, after IP blocks.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {config && <EnabledSwitch project={project} on={config.firewallEnabled} may={may} />}
            <NewGroupButton project={project} config={config} may={may} />
            {may && (
              <Button onClick={() => setEditing('new')} disabled={!config}>
                <Plus />
                Add rule
              </Button>
            )}
          </div>
        </div>
        {config && !config.firewallEnabled && (
          <p className="mb-3 flex items-center gap-2 rounded-xl border border-warning/30 bg-warning-soft px-4 py-2.5 text-sm">
            <CircleAlert className="size-4 shrink-0 text-warning" />
            Custom rules are off{answer?.staging ? ' in the draft' : ''}: only the IP blocks apply.
          </p>
        )}
        {!config ? <ListSkeleton /> : config.rules.length === 0 && !config.groups?.length ? <EmptyRules may={may} onAdd={() => setEditing('new')} /> : <RuleList project={project} rules={config.rules} may={may} marks={marks} dim={!config.firewallEnabled} onEdit={setEditing} groups={groupRows} />}
        <DefaultRulesFolder project={project} />
      </section>

      <section aria-labelledby="fw-ips" className="mb-8">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h2 id="fw-ips" className="title flex items-center gap-1.5 text-base">
              IP blocks
              <InfoTip>Checked whether custom rules are on or not. The first entry that matches decides. A denied address is refused on port 80 too.</InfoTip>
            </h2>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">Checked before your rules.</p>
          </div>
          {may && (
            <Button variant="outline" onClick={() => setIpEditing('new')} disabled={!config}>
              <Plus />
              Add IP block
            </Button>
          )}
        </div>
        {!config ? <ListSkeleton rows={2} /> : <IpList project={project} ips={config.ips} may={may} marks={marks} onEdit={setIpEditing} />}
      </section>


      <div className="grid gap-6 lg:grid-cols-2">
        <Tester project={project} hasDraft={!!answer?.staging} />
        <History project={project} versions={versions.data} error={versions.isError ? versions.error : null} may={may} />
      </div>

      {editing && <RuleEditor project={project} rule={editing === 'new' ? null : editing} config={config} onClose={() => setEditing(null)} />}
      {ipEditing && <IpEditor project={project} entry={ipEditing === 'new' ? null : ipEditing} onClose={() => setIpEditing(null)} />}
    </>
  )
}

function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-2xl bg-card shadow-card" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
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

/* ── the draft ───────────────────────────────────────────────── */

const CHANGE_TONE: Record<FwChange['change'], 'success' | 'warning' | 'error' | 'plain'> = { added: 'success', changed: 'warning', moved: 'plain', removed: 'error', on: 'success', off: 'error' }

/** The draft: what it changes, and Review, Discard and Publish. */
function DraftBar({ project, changes, versions, may, why }: { project: string; changes: FwChange[]; versions?: FwVersions & { now: number }; may: boolean; why: string }) {
  const now = useNow(versions?.now ?? 0, 30_000)
  const { ask } = useFirewallChange(project)
  const [dialog, setDialog] = useState<'review' | 'publish' | 'discard' | null>(null)
  const staged = versions?.versions.find((v) => v.staging)
  const list = (
    <ul className="scroll-thin grid max-h-[50vh] gap-1.5 overflow-y-auto">
      {changes.map((c, i) => (
        <ChangeRow key={`${c.kind}-${c.id ?? i}-${c.change}`} c={c} />
      ))}
    </ul>
  )
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-2xl border border-warning/30 bg-warning-soft px-5 py-3.5">
      <div className="flex min-w-0 items-start gap-3">
        <CircleDot className="mt-0.5 size-4 shrink-0 text-warning" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{changes.length ? pendingText(changes.length) : 'A draft that changes nothing'}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {staged?.created_by ? `Last change by ${staged.created_by}` : 'Staged'}
            {staged?.created ? ` ${ago(Date.parse(staged.created), now)}` : ''}. Visitors see no change until you publish.
          </p>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => setDialog('review')}>
          Review
        </Button>
        {may && (
          <>
            <Button variant="outline" size="sm" onClick={() => setDialog('discard')}>
              Discard
            </Button>
            <Button size="sm" onClick={() => setDialog('publish')}>
              <Upload />
              Publish
            </Button>
          </>
        )}
      </div>
      {!may && <p className="w-full text-xs text-muted-foreground">{why}</p>}
      {dialog === 'review' && (
        <Dialog open onOpenChange={(o) => !o && setDialog(null)}>
          {/* Publish opens its own dialog: focus mustn't go back to the page, which would close it. */}
          <DialogContent className="sm:max-w-2xl" onCloseAutoFocus={(e) => e.preventDefault()}>
            <DialogHeader>
              <DialogTitle>What publishing changes</DialogTitle>
              <DialogDescription>The draft against what’s live now.</DialogDescription>
            </DialogHeader>
            {changes.length ? list : <p className="text-sm text-muted-foreground">Nothing: the draft is the same as what’s live.</p>}
            <DialogFooter>
              <Button variant="outline" onClick={() => setDialog(null)}>
                Close
              </Button>
              {may && (
                <Button onClick={() => setDialog('publish')}>
                  <Upload />
                  Publish
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {dialog === 'publish' && (
        <ConfirmDialog
          title="Publish the firewall"
          description="Every router has it in force within about a second, on every domain and deployment of this project. What’s live now stays in History, to restore."
          label="Publish"
          busy="Publishing…"
          wide
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            const r = await ask<FwPublished>({ op: 'publish' }, 'The firewall wasn’t published')
            if (!r) return false
            toast.success('Published', { description: `${r.rules} rules and ${r.ips} IP blocks, in force in ${r.regions?.length ? r.regions.join(' and ') : 'every region'}.` })
          }}
        >
          {changes.length > 0 && list}
        </ConfirmDialog>
      )}
      {dialog === 'discard' && (
        <ConfirmDialog
          title="Discard the draft"
          description="The rules and IP blocks go back to what’s live. The draft stays in History."
          label="Discard"
          busy="Discarding…"
          destructive
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            const r = await ask({ op: 'discard' }, 'The draft wasn’t discarded')
            if (r === null) return false
            toast.success('Draft discarded')
          }}
        />
      )}
    </div>
  )
}

/** One change of a diff: what, and for a changed rule, what it did before and does now. */
function ChangeRow({ c }: { c: FwChange }) {
  const before = c.before as FwRule | IpBlock | undefined
  const after = c.after as FwRule | IpBlock | undefined
  const describe = (x: FwRule | IpBlock | undefined) => {
    if (!x) return null
    if (c.kind === 'group') return (x as { description?: string }).description || null
    if ('conditionGroup' in x) return `${x.active ? '' : 'Off. '}${describeAction(x.action.mitigate)} if ${x.conditionGroup.map((g) => g.conditions.map(describeCondition).join(' and ')).join(', or ')}`
    return `${IP_ACTIONS[x.action]} ${x.ip} on ${x.hostname === '*' ? 'every host' : x.hostname}${x.notes ? ` (${x.notes})` : ''}`
  }
  const b = describe(before)
  const a = describe(after)
  return (
    <li className="rounded-xl border bg-card px-3.5 py-2.5">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Tag tone={CHANGE_TONE[c.change]} className="h-5 px-1.5 text-2xs">
          {capital(c.change)}
        </Tag>
        <span className="font-medium">{c.kind === 'firewall' ? changeText(c) : c.label}</span>
        <span className="text-xs text-subtle">{c.kind === 'ip' ? 'IP block' : c.kind === 'rule' ? 'Rule' : c.kind === 'list' ? 'List' : c.kind === 'group' ? 'Group' : ''}</span>
        {c.change === 'moved' && <span className="text-xs text-muted-foreground">from {c.from} to {c.to}</span>}
        {c.group && <span className="text-xs text-muted-foreground">{groupMoveText(c.group)}</span>}
      </p>
      {c.change === 'changed' && b && a && b !== a ? (
        <div className="mt-1.5 grid gap-0.5 font-mono text-xs">
          <p className="break-words text-error/90 line-through decoration-error/40">{b}</p>
          <p className="break-words text-foreground">{a}</p>
        </div>
      ) : (a ?? b) && c.change !== 'moved' ? (
        <p className="mt-1 font-mono text-xs break-words text-muted-foreground">{a ?? b}</p>
      ) : null}
    </li>
  )
}

/* ── the custom rules ────────────────────────────────────────── */

function EnabledSwitch({ project, on, may }: { project: string; on: boolean; may: boolean }) {
  const { stage } = useFirewallChange(project)
  const [busy, setBusy] = useState(false)
  return (
    <label className={cn('inline-flex h-9 items-center gap-2 rounded-full border border-input bg-card px-3 text-sm', !may && 'text-muted-foreground')} title={may ? 'Turn every custom rule on or off; IP blocks stay on' : undefined}>
      {busy ? <Loader2 className="size-4 animate-spin" /> : null}
      <Switch
        checked={on}
        disabled={!may || busy}
        onCheckedChange={async (v) => {
          setBusy(true)
          const r = await stage([{ action: 'firewallEnabled', value: v }], `Custom rules weren’t turned ${v ? 'on' : 'off'}`)
          setBusy(false)
          if (r) toast.success(`Custom rules ${v ? 'on' : 'off'} in the draft`, { description: 'Staged: publish it to apply.' })
        }}
        aria-label="Custom rules on"
      />
      Custom rules {on ? 'on' : 'off'}
    </label>
  )
}

function EmptyRules({ may, onAdd }: { may: boolean; onAdd: () => void }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-input px-6 py-12 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <ShieldBan className="size-5" />
      </span>
      <p className="mt-4 text-base font-semibold">No custom rules yet</p>
      <p className="mt-1.5 max-w-md text-sm text-muted-foreground">Block, challenge, rate limit or log requests by path, address, country, user agent and more.</p>
      {may && (
        <Button className="mt-5" variant="outline" onClick={onAdd}>
          <Plus />
          Add rule
        </Button>
      )}
    </div>
  )
}

/** A rule's conditions in words: groups joined by "or", conditions by "and". */
function conditionsText(r: FwRule) {
  return r.conditionGroup.map((g) => g.conditions.map(describeCondition).join(' and ')).join('  or  ')
}

const MARK: Record<string, { label: string; tone: 'success' | 'warning' | 'plain' }> = { added: { label: 'New', tone: 'success' }, changed: { label: 'Changed', tone: 'warning' }, moved: { label: 'Moved', tone: 'plain' } }

function RuleList({ project, rules, may, marks, dim, onEdit, groups }: { project: string; rules: FwRule[]; may: boolean; marks: Map<string, string>; dim: boolean; onEdit: (r: FwRule) => void; groups?: RuleListHooks }) {
  const navigate = useNavigate()
  const { stage } = useFirewallChange(project)
  const [busy, setBusy] = useState<string | null>(null)
  const [removing, setRemoving] = useState<FwRule | null>(null)
  const act = async (id: string, changes: { action: string; id?: string; value?: unknown }[], failure: string, done?: string) => {
    setBusy(id)
    const r = await stage(changes, failure)
    setBusy(null)
    if (r && done) toast.success(done, { description: 'Staged: publish it to apply.' })
  }
  return (
    <>
      <ol className={cn('overflow-hidden rounded-2xl bg-card shadow-card', dim && 'opacity-70')}>
        {rules.map((rule, i) => {
          const own = groups?.row?.(rule, i) // a group's row in place of its rules
          if (own !== undefined) return own
          const at = groups?.at?.(i) ?? i // where it is in the whole list
          const up = groups?.to ? groups.to(i, -1) : i > 0 ? i - 1 : null // past a whole group
          const down = groups?.to ? groups.to(i, 1) : i < rules.length - 1 ? i + 1 : null
          const m = rule.action.mitigate
          const mark = MARK[marks.get(rule.id) ?? '']
          return (
            <li
              key={rule.id}
              className={cn(
                'relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 border-b px-4 py-3.5 transition-colors last:border-0 hover:bg-muted/50 md:px-5',
                !rule.active && 'text-muted-foreground',
              )}
            >
              {/* No coloured side line and no up/down arrows: the number starts the row, the New/Changed/Moved tag says what's unpublished, and moving is in the menu. */}
              <span className="tnum w-6 text-center text-xs font-medium text-subtle">{at + 1}</span>
              <button type="button" className="min-w-0 text-left" onClick={() => may && onEdit(rule)} disabled={!may} title={may ? 'Edit' : undefined}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cn('truncate text-sm font-semibold', rule.active ? 'text-foreground' : 'text-muted-foreground')}>{rule.name}</span>
                  <DoesTag
                    action={RULE_ACTIONS[m.action]?.traffic ?? 'log'}
                    label={RULE_ACTIONS[m.action]?.label ?? m.action}
                    suffix={(m.action === 'deny' || m.action === 'challenge') && m.actionDuration ? <span className="text-subtle">for {m.actionDuration}</span> : null}
                  />
                  {m.action === 'rate_limit' && <Tag className="tnum">{describeAction(m)}</Tag>}
                  {m.action === 'rate_limit' && m.actionDuration && <Tag className="tnum">holds {m.actionDuration}</Tag>}
                  {m.action === 'redirect' && m.redirect && (
                    <Tag className="max-w-56">
                      <span className="tnum">{m.redirect.permanent ? 301 : 307}</span>
                      <span className="truncate font-mono">{m.redirect.location}</span>
                    </Tag>
                  )}
                  {!rule.active && <Tag>Off</Tag>}
                  {mark && <Tag tone={mark.tone}>{mark.label}</Tag>}
                </div>
                <p className="mt-1 truncate font-mono text-xs text-muted-foreground" title={conditionsText(rule)}>
                  {conditionsText(rule)}
                </p>
                {rule.description && <p className="mt-0.5 truncate text-xs text-subtle">{rule.description}</p>}
              </button>
              <div className="flex items-center gap-2">
                {busy === rule.id && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
                <Switch
                  checked={rule.active}
                  disabled={!may || !!busy}
                  aria-label={rule.active ? `Turn ${rule.name} off` : `Turn ${rule.name} on`}
                  onCheckedChange={(on) => act(rule.id, [{ action: 'rules.active', id: rule.id, value: on }], `${rule.name} wasn’t turned ${on ? 'on' : 'off'}`, `${rule.name} turned ${on ? 'on' : 'off'}`)}
                />
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Actions for ${rule.name}`}>
                      <Ellipsis />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    {may && <DropdownMenuItem onSelect={() => onEdit(rule)}>Edit</DropdownMenuItem>}
                    {may && (
                      <DropdownMenuItem
                        onSelect={() => {
                          const copy = { ...ruleBody(rule), ...(rule.group ? { group: rule.group } : {}) /* in its group */, name: `${rule.name} copy`.slice(0, 160) }
                          void act(rule.id, [{ action: 'rules.insert', value: copy }, { action: 'rules.priority', id: copy.name, value: at + 1 }], `${rule.name} wasn’t copied`, `${rule.name} copied`)
                        }}
                      >
                        Duplicate
                      </DropdownMenuItem>
                    )}
                    {may && up !== null && (
                      <DropdownMenuItem disabled={!!busy} onSelect={() => void act(rule.id, [{ action: 'rules.priority', id: rule.id, value: up }], `${rule.name} wasn’t moved`, `${rule.name} moved up`)}>
                        Move up
                      </DropdownMenuItem>
                    )}
                    {may && down !== null && (
                      <DropdownMenuItem disabled={!!busy} onSelect={() => void act(rule.id, [{ action: 'rules.priority', id: rule.id, value: down }], `${rule.name} wasn’t moved`, `${rule.name} moved down`)}>
                        Move down
                      </DropdownMenuItem>
                    )}
                    {groups?.menu?.(rule) /* Move to group */}
                    <DropdownMenuItem onSelect={() => void navigate({ to: '/projects/$project/firewall/traffic', params: { project }, search: { dim: 'rule', value: rule.id } })}>Its traffic</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void navigator.clipboard?.writeText(JSON.stringify(rule, null, 2))}>Copy as JSON</DropdownMenuItem>
                    {may && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(rule)}>
                          Remove
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </li>
          )
        })}
        {groups?.after /* empty groups, and the dialogs */}
      </ol>
      {removing && (
        <ConfirmDialog
          title={`Remove ${removing.name}`}
          description="It stops applying once the change is published."
          label="Remove"
          busy="Removing…"
          destructive
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            const r = await stage([{ action: 'rules.remove', id: removing.id }], `${removing.name} wasn’t removed`)
            if (!r) return false
            toast.success(`${removing.name} removed`, { description: 'Staged: publish it to apply.' })
          }}
        />
      )}
    </>
  )
}

/* ── IP blocks ───────────────────────────────────────────────── */

const IP_TRAFFIC: Record<IpAction, 'deny' | 'challenge' | 'log' | 'bypass'> = { deny: 'deny', challenge: 'challenge', log: 'log', bypass: 'bypass' }

function IpList({ project, ips, may, marks, onEdit }: { project: string; ips: IpBlock[]; may: boolean; marks: Map<string, string>; onEdit: (x: IpBlock) => void }) {
  const { stage } = useFirewallChange(project)
  const [removing, setRemoving] = useState<IpBlock | null>(null)
  if (!ips.length) {
    return <p className="rounded-2xl border border-dashed border-input px-6 py-8 text-center text-sm text-muted-foreground">No IP blocks. Block an address from Traffic, or add one here.</p>
  }
  return (
    <>
      <div className="overflow-hidden rounded-2xl bg-card shadow-card">
        <div className="hidden grid-cols-[minmax(0,180px)_minmax(0,200px)_130px_minmax(0,1fr)_32px] gap-x-4 border-b px-5 py-2 text-xs font-medium text-muted-foreground md:grid">
          <span>Address</span>
          <span>On</span>
          <span>Action</span>
          <span>Notes</span>
          <span />
        </div>
        <ul>
          {ips.map((x) => {
            const mark = MARK[marks.get(x.id) ?? '']
            return (
              <li key={x.id} className="relative grid grid-cols-[minmax(0,1fr)_auto_32px] items-center gap-x-4 gap-y-1 border-b px-5 py-3 last:border-0 hover:bg-muted/50 md:grid-cols-[minmax(0,180px)_minmax(0,200px)_130px_minmax(0,1fr)_32px]">
                {mark && <span aria-hidden className={cn('absolute inset-y-2 left-0 w-[3px] rounded-r-full', mark.tone === 'success' ? 'bg-success' : 'bg-warning')} />}
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-mono text-xs font-medium">{x.ip}</span>
                  {mark && <Tag tone={mark.tone} className="h-5 px-1.5 text-2xs">{mark.label}</Tag>}
                </span>
                <span className="order-last col-span-3 truncate text-xs text-muted-foreground md:order-none md:col-span-1 md:text-sm">
                  {x.hostname === '*' ? 'Every host' : <span className="font-mono text-xs">{x.hostname}</span>}
                  {x.notes && <span className="md:hidden"> · {x.notes}</span>}
                </span>
                <span>
                  <DoesTag action={IP_TRAFFIC[x.action]} label={IP_ACTIONS[x.action]} />
                </span>
                <span className="hidden truncate text-sm text-muted-foreground md:block">{x.notes || <span className="text-subtle">—</span>}</span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Actions for ${x.ip}`} disabled={!may}>
                      <Ellipsis />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-40">
                    <DropdownMenuItem onSelect={() => onEdit(x)}>Edit</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(x)}>
                      Remove
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            )
          })}
        </ul>
      </div>
      {removing && (
        <ConfirmDialog
          title={`Remove the block on ${removing.ip}`}
          description="It stops applying once the change is published."
          label="Remove"
          busy="Removing…"
          destructive
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            const r = await stage([{ action: 'ip.remove', id: removing.id }], `The block on ${removing.ip} wasn’t removed`)
            if (!r) return false
            toast.success(`The block on ${removing.ip} is removed`, { description: 'Staged: publish it to apply.' })
          }}
        />
      )}
    </>
  )
}

type HostScope = 'all' | 'under' | 'one'
const scopeOf = (h: string): HostScope => (h === '*' ? 'all' : h.startsWith('*.') ? 'under' : 'one')

function IpEditor({ project, entry, onClose }: { project: string; entry: IpBlock | null; onClose: () => void }) {
  const { stage } = useFirewallChange(project)
  const [ip, setIp] = useState(entry?.ip ?? '')
  const [scope, setScope] = useState<HostScope>(scopeOf(entry?.hostname ?? '*'))
  const [host, setHost] = useState(entry && entry.hostname !== '*' ? entry.hostname.replace(/^\*\./, '') : '')
  const [action, setAction] = useState<IpAction>(entry?.action ?? 'deny')
  const [notes, setNotes] = useState(entry?.notes ?? '')
  const [working, setWorking] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const hostname = scope === 'all' ? '*' : scope === 'under' ? `*.${host.trim().replace(/^\*\./, '')}` : host.trim()
  const ready = ip.trim() && (scope === 'all' || host.trim())

  const save = async () => {
    setWorking(true)
    setRefusal(null)
    const value = { hostname, ip: ip.trim(), action, ...(notes.trim() ? { notes: notes.trim() } : {}) }
    try {
      await stage([entry ? { action: 'ip.update', id: entry.id, value } : { action: 'ip.insert', value }], '', { quiet: true })
      toast.success(entry ? `The block on ${value.ip} is changed` : `${value.ip} added`, { description: 'Staged: publish it to apply.' })
      onClose()
    } catch (e) {
      setRefusal(e instanceof Error ? e.message : String(e))
    } finally {
      setWorking(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !working && onClose()}>
      <DialogContent className="sm:max-w-lg" showCloseButton={!working}>
        <DialogHeader>
          <DialogTitle>{entry ? `Edit the block on ${entry.ip}` : 'Add an IP block'}</DialogTitle>
          <DialogDescription>Checked before your rules. Saving stages it; nothing changes until you publish.</DialogDescription>
        </DialogHeader>
        <form
          id="fw-ip-form"
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (ready && !working) void save()
          }}
        >
          <Field label="Address or range">
            <Input value={ip} onChange={(e) => {
                setRefusal(null)
                setIp(e.target.value)
              }} placeholder="203.0.113.0/24 or 2001:db8::/48" className="font-mono text-xs md:text-xs" autoFocus spellCheck={false} />
          </Field>
          <Field label="On">
            <Segmented
              label="Which hosts"
              value={scope}
              onChange={(v) => {
                setRefusal(null)
                setScope(v)
              }}
              className="w-fit"
              options={[
                { value: 'all', label: 'Every host' },
                { value: 'under', label: 'Subdomains of' },
                { value: 'one', label: 'One host' },
              ]}
            />
            {scope !== 'all' && (
              <div className="flex items-center gap-1.5">
                {scope === 'under' && <span className="font-mono text-xs text-muted-foreground">*.</span>}
                <Input value={host} onChange={(e) => {
                    setRefusal(null)
                    setHost(e.target.value)
                  }} placeholder={scope === 'under' ? 'example.com' : 'api.example.com'} className="font-mono text-xs md:text-xs" spellCheck={false} />
              </div>
            )}
          </Field>
          <Field label="Then">
            <Select value={action} onValueChange={(v) => setAction(v as IpAction)}>
              <SelectTrigger className="w-60" aria-label="What it does">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(IP_ACTIONS) as IpAction[]).map((a) => (
                  <SelectItem key={a} value={a}>
                    {IP_ACTIONS[a]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-xs text-subtle">
              {action === 'deny'
                ? 'Refused with 403, on HTTPS and on port 80.'
                : action === 'challenge'
                  ? 'The challenge page, until a browser solves it.'
                  : action === 'log'
                    ? 'Noted in the logs; the rules still run.'
                    : 'Your custom rules are skipped for it. The install’s own still apply.'}
            </span>
          </Field>
          <Field label="Notes">
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Abuse report 42" maxLength={500} />
          </Field>
        </form>
        {refusal && (
          <p className="flex items-start gap-2 rounded-xl border border-error/25 bg-error-soft px-3.5 py-2.5 text-sm text-error" role="alert">
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 break-words">
              <span className="font-semibold">Not saved. </span>
              {refusal}
            </span>
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={working}>
            Cancel
          </Button>
          <Button type="submit" form="fw-ip-form" disabled={!ready || working}>
            {working ? <Loader2 className="animate-spin" /> : null}
            {entry ? 'Save' : 'Add'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </div>
  )
}

/* ── trying a request ────────────────────────────────────────── */

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']

function parseHeaders(text: string) {
  const out: Record<string, string> = {}
  for (const line of text.split(/\r?\n/)) {
    const at = line.indexOf(':')
    if (at > 0) out[line.slice(0, at).trim()] = line.slice(at + 1).trim()
  }
  return out
}

function Tester({ project, hasDraft }: { project: string; hasDraft: boolean }) {
  const [url, setUrl] = useState('')
  const [method, setMethod] = useState('GET')
  const [ip, setIp] = useState('')
  const [country, setCountry] = useState('')
  const [headers, setHeaders] = useState('')
  const [more, setMore] = useState(false)
  const [version, setVersion] = useState<'draft' | 'live'>('draft')
  const [result, setResult] = useState<FwTest | null>(null)
  const [working, setWorking] = useState(false)
  const run = async () => {
    setWorking(true)
    try {
      const h = parseHeaders(headers)
      setResult(
        await askFirewall<FwTest>(project, {
          op: 'test',
          url: url.trim(),
          method,
          headers: Object.keys(h).length ? h : undefined,
          ip: ip.trim() || undefined,
          country: country.trim() || undefined,
          version: hasDraft && version === 'live' ? 'live' : undefined,
        }),
      )
    } catch (e) {
      failed('The request wasn’t tried', e)
    } finally {
      setWorking(false)
    }
  }
  const status = result?.answer.status
  return (
    <TestBox
      className="h-full"
      title="Try a request"
      description={`See which rule would answer a request${hasDraft ? ', in the draft or what’s live' : ''}.`}
      result={
        result && (
          <div className="grid gap-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              {result.action === 'allow' ? <Tag>Nothing matched</Tag> : <ActionTag action={RULE_ACTIONS[result.action]?.traffic ?? 'log'} />}
              {result.name && <span className="font-medium">{result.name}</span>}
              {status ? <span className="tnum font-mono text-xs text-muted-foreground">answers {status}</span> : null}
              {result.answer.location && <span className="truncate font-mono text-xs">→ {result.answer.location}</span>}
            </div>
            <p className="text-xs text-muted-foreground">
              {result.action === 'allow' || result.action === 'log' || result.action === 'bypass'
                ? 'It goes on to the deployment.'
                : result.answer.hold_s
                  ? `And its address gets the same answer for ${Math.round(result.answer.hold_s / 60)} min.`
                  : 'The firewall answers it.'}
            </p>
            {result.counted.length > 0 && (
              <ul className="grid gap-1 text-xs text-muted-foreground">
                {result.counted.map((c) => (
                  <li key={c.rule}>
                    Counts toward <span className="font-medium text-foreground">{c.name ?? c.rule}</span>: {c.limit.toLocaleString('en-US')} per {c.window_s} s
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
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://api.example.com/admin" className="font-mono text-xs md:text-xs" aria-label="URL or path" spellCheck={false} />
          <Button type="submit" variant="outline" disabled={!url.trim() || working}>
            {working ? <Loader2 className="animate-spin" /> : null}
            Try
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input value={ip} onChange={(e) => setIp(e.target.value)} placeholder="From 192.0.2.1" className="h-8 w-40 font-mono text-xs md:text-xs" aria-label="Client address" spellCheck={false} />
          <Input value={country} onChange={(e) => setCountry(e.target.value.toUpperCase().slice(0, 2))} placeholder="Country" className="h-8 w-24 font-mono text-xs md:text-xs" aria-label="Client country, two letters" />
          {hasDraft && <Segmented label="Which version" value={version} onChange={setVersion} options={[{ value: 'draft', label: 'Draft' }, { value: 'live', label: 'Live' }]} className="h-8" />}
        </div>
        {more ? (
          <Textarea value={headers} onChange={(e) => setHeaders(e.target.value)} rows={3} placeholder={'user-agent: python-requests/2.32\nx-api-key: abc'} className="rounded-2xl font-mono text-xs md:text-xs" aria-label="Request headers, one a line" spellCheck={false} />
        ) : (
          <button type="button" className="w-fit text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => setMore(true)}>
            Add request headers
          </button>
        )}
      </form>
    </TestBox>
  )
}

/* ── every version ───────────────────────────────────────────── */

function History({ project, versions, error, may }: { project: string; versions?: FwVersions & { now: number }; error: unknown; may: boolean }) {
  const now = useNow(versions?.now ?? 0, 30_000)
  const [restoring, setRestoring] = useState<FwVersion | null>(null)
  const [all, setAll] = useState(false)
  const list = versions ? (all ? versions.versions : versions.versions.slice(0, 8)) : []
  return (
    <Panel className="h-full overflow-hidden">
      <PanelHeader title="History" description="Each change is a version. Restoring one publishes it again." />
      {error ? (
        <Unavailable error={error} compact />
      ) : !versions ? (
        <div className="grid gap-3 p-5">
          <Bone className="w-2/3" />
          <Bone className="w-1/2" />
          <Bone className="w-3/5" />
        </div>
      ) : versions.versions.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-muted-foreground">No versions yet. The first change makes one.</p>
      ) : (
        <ol>
          {list.map((v) => (
            <li key={v.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 border-b px-5 py-3 last:border-0">
              <GitCommitVertical className={cn('size-4', v.live ? 'text-signal-ink' : 'text-subtle')} />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-mono text-xs font-semibold">{shortId(v.id)}</span>
                  {v.live && <Tag tone="signal">Live</Tag>}
                  {v.staging && <Tag tone="warning">Draft</Tag>}
                  <span className="tnum text-xs text-muted-foreground">
                    {v.count} {v.count === 1 ? 'entry' : 'entries'}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs text-muted-foreground" title={`${v.note ?? ''}${v.created ? `\n${dateTime(Date.parse(v.created))}` : ''}`}>
                  {v.note ? capital(v.note) : 'Changed'}
                  {v.created_by ? ` by ${v.created_by}` : ''}
                  {v.created ? ` · ${ago(Date.parse(v.created), now)}` : ''}
                  {v.published && !v.live ? ` · was live from ${ago(Date.parse(v.published), now)}` : ''}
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
          ))}
        </ol>
      )}
      {versions && versions.versions.length > 8 && (
        <div className="border-t px-5 py-2.5 text-center">
          <Button variant="ghost" size="sm" onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${versions.versions.length}`}
          </Button>
        </div>
      )}
      {restoring && <RestoreDialog project={project} version={restoring} hasDraft={!!versions?.staging} onClose={() => setRestoring(null)} />}
    </Panel>
  )
}

function RestoreDialog({ project, version, hasDraft, onClose }: { project: string; version: FwVersion; hasDraft: boolean; onClose: () => void }) {
  const { ask } = useFirewallChange(project)
  const diff = useQuery({ queryKey: ['firewall', project, 'diff', 'live', version.id], queryFn: () => askFirewall<FwDiff>(project, { op: 'diff', from: 'live', to: version.id }), retry: 1 })
  return (
    <ConfirmDialog
      title={version.staging ? 'Publish the draft' : `Restore version ${shortId(version.id)}`}
      description={`It becomes live on every router within about a second.${hasDraft && !version.staging ? ' The draft is left as it is.' : ''}`}
      label={version.staging ? 'Publish' : 'Restore'}
      busy={version.staging ? 'Publishing…' : 'Restoring…'}
      wide
      onClose={onClose}
      onConfirm={async () => {
        const r = await ask<FwPublished>({ op: 'restore', version: version.id }, `Version ${shortId(version.id)} wasn’t ${version.staging ? 'published' : 'restored'}`)
        if (!r) return false
        toast.success(version.staging ? 'Published' : `Version ${shortId(version.id)} is live`, { description: `${r.rules} rules and ${r.ips} IP blocks.` })
      }}
    >
      <div>
        <p className="mb-2 text-xs font-medium text-muted-foreground">What it changes from what’s live</p>
        {diff.isError ? (
          <p className="text-xs text-error">{(diff.error as Error).message}</p>
        ) : !diff.data ? (
          <Bone className="w-1/2" />
        ) : diff.data.changes.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing: it’s the same as what’s live.</p>
        ) : (
          <ul className="scroll-thin grid max-h-[45vh] gap-1.5 overflow-y-auto">
            {diff.data.changes.map((c, i) => (
              <ChangeRow key={`${c.kind}-${c.id ?? i}-${c.change}`} c={c} />
            ))}
          </ul>
        )}
      </div>
    </ConfirmDialog>
  )
}

