/*
 * Groups of custom rules on Firewall → Rule Settings, like folders
 * (lib/rule-groups.ts): the list shows a group as one row that opens a page
 * with its rules, and the default rules as one more row
 * (components/firewall-defaults.tsx). A member makes, renames and deletes
 * groups and moves rules in and out from a rule's menu. Every change here is
 * staged like any other change to the custom rules, and published with them.
 *
 * components/firewall-settings.tsx's rule list takes the hooks
 * ({@link RuleListHooks}) that put a group's row in place of its rules, move a
 * rule past a whole group, and add "Move to group" to a rule's menu.
 */

import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import { ChevronRight, Ellipsis, Folder, FolderOpen, FolderPlus, Loader2, Plus } from 'lucide-react'

import type { FwConfig, FwRule } from '#/lib/firewall'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import { Input } from '#/components/ui/input'
import { Tag } from '#/components/common'
import { useFirewallChange } from '#/components/firewall-section'
import { ConfirmDialog } from '#/components/staged'
import { cn } from '#/lib/utils'
import { DEFAULT_GROUP, type FwRuleGroup, MAX_GROUP_ABOUT, MAX_GROUPS, type RuleItem, groupNameProblem, groupRules, moveTarget, ruleItems } from '#/lib/rule-groups'
import { DefaultRulesPage } from './firewall-defaults'

/** What the custom rules' list (components/firewall-settings.tsx) takes from here. */
export type RuleListHooks = {
  /** A row in place of the rule's own: a group's, or null for a rule shown in its group's row. */
  row?: (rule: FwRule, i: number) => ReactNode | undefined
  /** Where the i-th rule shown is in the whole list. */
  at?: (i: number) => number
  /** Where the i-th rule shown goes to move up (-1) or down (1); null where it can't. */
  to?: (i: number, dir: -1 | 1) => number | null
  /** More of a rule's menu. */
  menu?: (rule: FwRule) => ReactNode
  /** Rows after the rules, and the dialogs. */
  after?: ReactNode
}

type Change = { action: string; id?: string; value?: unknown }

const staged = { description: 'Staged: publish it to apply.' }
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** Settings' search with the group open, or none. */
const openGroup = (group: string | undefined) => (s: Record<string, unknown>) => ({ ...s, group })

/* ── the list ───────────────────────────────────────────────── */

/** The hooks for Rule Settings' list: each group as one row, empty ones last. */
export function useRuleGroupRows({ project, config, may, marks }: { project: string; config?: FwConfig; may: boolean; marks: Map<string, string> }): RuleListHooks | undefined {
  const moves = useMoveToGroup(project, config, may)
  if (!config) return undefined
  const items = ruleItems(config)
  const known = new Set((config.groups ?? []).map((g) => g.id))
  const groupRow = (k: number) => {
    const item = items[k] as Extract<RuleItem, { kind: 'group' }>
    return <GroupRow key={`group-${item.group.id}`} project={project} item={item} groups={config.groups ?? []} may={may} marks={marks} />
  }
  return {
    row: (rule, i) => {
      if (!rule.group || !known.has(rule.group)) return undefined
      const k = items.findIndex((x) => x.kind === 'group' && x.at === i)
      return k < 0 ? null : groupRow(k)
    },
    to: (i, dir) => moveTarget(items, i, dir),
    menu: moves.menu,
    after: (
      <>
        {items.map((x, k) => (x.kind === 'group' && !x.rules.length ? groupRow(k) : null))}
        {moves.dialogs}
      </>
    ),
  }
}

/** A group as one row, laid out like the Default rules row: no side mark and no up/down arrows; the tag says what's unpublished. */
function GroupRow({ project, item, groups, may, marks }: { project: string; item: Extract<RuleItem, { kind: 'group' }>; groups: FwRuleGroup[]; may: boolean; marks: Map<string, string> }) {
  const { group, rules } = item
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null)
  const off = rules.filter((r) => !r.active).length
  const mark = marks.get(group.id) === 'added' ? 'New' : marks.has(group.id) || rules.some((r) => marks.has(r.id)) ? 'Changed' : null
  return (
    <li className="relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 border-b px-4 py-3.5 transition-colors last:border-0 hover:bg-muted/50 md:px-5">
      <span className="flex w-6 justify-center text-muted-foreground" /* placed like the Default rules row's icon */>
        <Folder className="size-4" />
      </span>
      <Link to="/projects/$project/firewall/settings" params={{ project }} search={openGroup(group.id)} className="min-w-0 text-left" aria-label={`Open ${group.name}`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-sm font-semibold text-foreground">{group.name}</span>
          <Tag className="tnum">{plural(rules.length, 'rule')}</Tag>
          {off > 0 && <Tag className="tnum">{off} off</Tag>}
          {mark && <Tag tone={mark === 'New' ? 'success' : 'warning'}>{mark}</Tag>}
        </div>
        <p className="mt-1 truncate text-xs text-muted-foreground">
          {rules.length ? (
            <>
              <span className="tnum text-subtle">{rules.length === 1 ? `Rule ${item.at + 1}` : `Rules ${item.at + 1}–${item.at + rules.length}`}: </span>
              {rules.map((r) => r.name).join(' · ')}
            </>
          ) : (
            'No rules yet. Add one here, or move one in from its menu.'
          )}
        </p>
        {group.description && <p className="mt-0.5 truncate text-xs text-subtle">{group.description}</p>}
      </Link>
      <div className="flex items-center gap-1">
        {may && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Actions for ${group.name}`}>
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem asChild>
                <Link to="/projects/$project/firewall/settings" params={{ project }} search={openGroup(group.id)}>
                  Open
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDialog('edit')}>Rename</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setDialog('delete')}>
                Delete group
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Link to="/projects/$project/firewall/settings" params={{ project }} search={openGroup(group.id)} className="flex size-8 items-center justify-end rounded-full text-subtle hover:text-foreground" tabIndex={-1} aria-hidden>
          <ChevronRight className="size-4" />
        </Link>
      </div>
      {dialog === 'edit' && <GroupDialog project={project} groups={groups} group={group} onClose={() => setDialog(null)} />}
      {dialog === 'delete' && <DeleteGroup project={project} group={group} rules={rules.length} onClose={() => setDialog(null)} />}
    </li>
  )
}

/** "New group" beside "Add rule". */
export function NewGroupButton({ project, config, may }: { project: string; config?: FwConfig; may: boolean }) {
  const [open, setOpen] = useState(false)
  if (!may) return null
  const full = (config?.groups?.length ?? 0) >= MAX_GROUPS
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} disabled={!config || full} title={full ? `At most ${MAX_GROUPS} groups` : 'Group rules, like folders'}>
        <FolderPlus />
        New group
      </Button>
      {open && config && <GroupDialog project={project} groups={config.groups ?? []} onClose={() => setOpen(false)} />}
    </>
  )
}

/** A rule's "Move to group" and "Take out of group", and the dialog for a new group to move it to. */
function useMoveToGroup(project: string, config: FwConfig | undefined, may: boolean) {
  const { stage } = useFirewallChange(project)
  const [making, setMaking] = useState<FwRule | null>(null)
  const groups = config?.groups ?? []
  const move = async (rule: FwRule, to: FwRuleGroup | null) => {
    const from = groups.find((g) => g.id === rule.group)
    const r = await stage([{ action: 'rules.group', id: rule.id, value: to?.id ?? null }], `${rule.name} wasn’t moved`)
    if (r) toast.success(to ? `${rule.name} moved to ${to.name}` : `${rule.name} taken out of ${from?.name ?? 'its group'}`, staged)
  }
  const menu = (rule: FwRule) => {
    if (!may) return null
    const others = groups.filter((g) => g.id !== rule.group)
    return (
      <>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Move to group</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-72 w-52 overflow-y-auto">
            {others.map((g) => (
              <DropdownMenuItem key={g.id} onSelect={() => void move(rule, g)}>
                <Folder />
                <span className="truncate">{g.name}</span>
              </DropdownMenuItem>
            ))}
            {others.length > 0 && <DropdownMenuSeparator />}
            <DropdownMenuItem disabled={groups.length >= MAX_GROUPS} onSelect={() => setMaking(rule)}>
              <FolderPlus />
              New group…
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {rule.group && <DropdownMenuItem onSelect={() => void move(rule, null)}>Take out of group</DropdownMenuItem>}
      </>
    )
  }
  const dialogs = making && <GroupDialog project={project} groups={groups} moving={making} onClose={() => setMaking(null)} />
  return { menu, dialogs }
}

/** A new group (and a rule to move to it), or a group's name and description. */
function GroupDialog({ project, groups, group, moving, onClose }: { project: string; groups: FwRuleGroup[]; group?: FwRuleGroup; moving?: FwRule; onClose: () => void }) {
  const { stage } = useFirewallChange(project)
  const [name, setName] = useState(group?.name ?? '')
  const [about, setAbout] = useState(group?.description ?? '')
  const [working, setWorking] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const problem = groupNameProblem(name, groups, group?.id) ?? (about.trim().length > MAX_GROUP_ABOUT ? `A description of at most ${MAX_GROUP_ABOUT} characters.` : null)
  const save = async () => {
    setWorking(true)
    setRefusal(null)
    const fields = { name: name.trim(), description: about.trim() }
    const changes: Change[] = group ? [{ action: 'groups.update', id: group.id, value: fields }] : [{ action: 'groups.insert', value: fields }]
    // A new group is found by its name until it's staged and has an id.
    if (moving) changes.push({ action: 'rules.group', id: moving.id, value: fields.name })
    try {
      await stage(changes, '', { quiet: true })
      toast.success(group ? `${fields.name} saved` : moving ? `${moving.name} moved to ${fields.name}` : `${fields.name} added`, staged)
      onClose()
    } catch (e) {
      setRefusal(e instanceof Error ? e.message : String(e))
    } finally {
      setWorking(false)
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !working && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{group ? `Rename ${group.name}` : 'New group'}</DialogTitle>
          <DialogDescription>{moving ? `${moving.name} moves into it. ` : ''}A group keeps related rules together, like a folder. Its rules run in the list’s order, as before.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!problem && !working) void save()
          }}
        >
          <label className="grid gap-1.5 text-sm font-medium">
            Name
            <Input autoFocus value={name} maxLength={80} placeholder="Bots and scrapers" onChange={(e) => (setRefusal(null), setName(e.target.value))} />
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            <span>
              Description <span className="font-normal text-subtle">(optional)</span>
            </span>
            <Input value={about} maxLength={300} placeholder="What these rules are for" onChange={(e) => (setRefusal(null), setAbout(e.target.value))} />
          </label>
          {(refusal || (name.trim() && problem)) && <p className="text-sm text-error">{refusal ?? problem}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={working}>
              Cancel
            </Button>
            <Button type="submit" disabled={!!problem || working}>
              {working && <Loader2 className="animate-spin" />}
              {group ? 'Save' : moving ? 'Create and move' : 'Create group'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function DeleteGroup({ project, group, rules, onClose, onDone }: { project: string; group: FwRuleGroup; rules: number; onClose: () => void; onDone?: () => void }) {
  const { stage } = useFirewallChange(project)
  return (
    <ConfirmDialog
      title={`Delete ${group.name}?`}
      description={rules ? `Its ${plural(rules, 'rule')} stay where they are in the list, in no group, and keep running.` : 'It has no rules.'}
      label="Delete group"
      busy="Deleting…"
      destructive
      onClose={onClose}
      onConfirm={async () => {
        const r = await stage([{ action: 'groups.remove', id: group.id }], `${group.name} wasn’t deleted`)
        if (!r) return false
        toast.success(`${group.name} deleted`, staged)
        onDone?.()
      }}
    />
  )
}

/* ── a group's page ──────────────────────────────────────────── */

/** Rule Settings with a group open: its rules, or the default rules. */
export function RuleGroupPage({
  project,
  group,
  config,
  may,
  list,
  onAdd,
}: {
  project: string
  group: string
  config?: FwConfig
  may: boolean
  /** The custom rules' list, as Rule Settings shows it, with these hooks. */
  list: (rules: FwRule[], hooks: RuleListHooks) => ReactNode
  onAdd: () => void
}) {
  const navigate = useNavigate()
  const moves = useMoveToGroup(project, config, may)
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null)
  const back = () => void navigate({ to: '/projects/$project/firewall/settings', params: { project }, search: openGroup(undefined) })
  const g = config?.groups?.find((x) => x.id === group)

  if (group === DEFAULT_GROUP) {
    return (
      <>
        <Crumbs project={project} name="Default rules" />
        <DefaultRulesPage project={project} may={may} />
      </>
    )
  }
  if (!config) return <Crumbs project={project} name="…" />
  if (!g) {
    return (
      <>
        <Crumbs project={project} name="Not found" />
        <div className="rounded-2xl border border-dashed border-input px-6 py-12 text-center">
          <p className="text-base font-semibold">This group isn’t there</p>
          <p className="mt-1.5 text-sm text-muted-foreground">It may have been deleted, or the change that made it discarded.</p>
          <Button className="mt-5" variant="outline" onClick={back}>
            Back to Rule Settings
          </Button>
        </div>
      </>
    )
  }

  const rules = groupRules(config, g.id)
  const start = config.rules.findIndex((r) => r.group === g.id)
  const hooks: RuleListHooks = {
    at: (i) => start + i,
    to: (i, dir) => (i + dir >= 0 && i + dir < rules.length ? start + i + dir : null),
    menu: moves.menu,
    after: moves.dialogs,
  }
  return (
    <>
      <Crumbs project={project} name={g.name} />
      <section aria-labelledby="fw-group" className="mb-8">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h2 id="fw-group" className="title flex items-center gap-2 text-base">
              <FolderOpen className="size-4 text-muted-foreground" />
              <span className="truncate">{g.name}</span>
            </h2>
            {g.description && <p className="mt-1 max-w-xl text-sm text-muted-foreground">{g.description}</p>}
            <p className={cn('max-w-xl text-muted-foreground', g.description ? 'mt-0.5 text-xs' : 'mt-1 text-sm')}>
              {rules.length ? `${rules.length === 1 ? `Rule ${start + 1}` : `Rules ${start + 1} to ${start + rules.length}`} of your custom rules, checked top to bottom.` : 'No rules yet.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {may && (
              <>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="icon" aria-label={`Actions for ${g.name}`}>
                      <Ellipsis />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem onSelect={() => setDialog('edit')}>Rename</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => setDialog('delete')}>
                      Delete group
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button onClick={onAdd}>
                  <Plus />
                  Add rule
                </Button>
              </>
            )}
          </div>
        </div>
        {rules.length ? (
          list(rules, hooks)
        ) : (
          <div className="flex flex-col items-center rounded-2xl border border-dashed border-input px-6 py-12 text-center">
            <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Folder className="size-5" />
            </span>
            <p className="mt-4 text-base font-semibold">No rules in {g.name} yet</p>
            <p className="mt-1.5 max-w-md text-sm text-muted-foreground">Add a rule here, or move one in with Move to group in its menu on Rule Settings.</p>
            {may && (
              <Button className="mt-5" variant="outline" onClick={onAdd}>
                <Plus />
                Add rule
              </Button>
            )}
          </div>
        )}
      </section>
      {!rules.length && moves.dialogs}
      {dialog === 'edit' && <GroupDialog project={project} groups={config.groups ?? []} group={g} onClose={() => setDialog(null)} />}
      {dialog === 'delete' && <DeleteGroup project={project} group={g} rules={rules.length} onClose={() => setDialog(null)} onDone={back} />}
    </>
  )
}

function Crumbs({ project, name }: { project: string; name: string }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-4 flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
      <Link to="/projects/$project/firewall/settings" params={{ project }} search={openGroup(undefined)} className="font-medium hover:text-foreground">
        Rule Settings
      </Link>
      <ChevronRight className="size-3.5 shrink-0 text-subtle" />
      <span className="truncate font-medium text-foreground">{name}</span>
    </nav>
  )
}
