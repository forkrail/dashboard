/*
 * Groups of a project's custom firewall rules, like folders: Firewall → Rule
 * Settings lists a group as one row, and its rules on a page of their own
 * (components/firewall-groups.tsx). A group is a name in the configuration's
 * `groups`; a rule names its group in `group` (forkrail's
 * crates/common/src/rule_groups.rs). The routers ignore both: rules run
 * in the list's order, and a group's rules always sit side by side in it, where
 * its first rule is, so the order a team reads is the order that runs.
 *
 * The changes are the control function's (crates/cli/src/rule_groups.rs),
 * staged and published like any other: `groups.insert`, `groups.update`,
 * `groups.remove` (its rules stay, in no group) and `rules.group`. Moving a
 * group is moving its rules: one `rules.priority` each ({@link moveChanges}).
 * The sample data applies them here too ({@link applyGroupChange}).
 */

import type { FwChange, FwConfig, FwRule } from './firewall.ts'

export type FwRuleGroup = { id: string; name: string; description?: string }

/** The changes to groups that `change` takes, as the control function names them. */
export const GROUP_CHANGES = ['groups.insert', 'groups.update', 'groups.remove', 'rules.group'] as const
export const MAX_GROUPS = 50
export const MAX_GROUP_NAME = 64
export const MAX_GROUP_ABOUT = 256

/** The search parameter of Rule Settings that opens a group, and the default rules' "group". */
export const DEFAULT_GROUP = 'default'

type Change = { action: string; id?: string; value?: unknown }

/** One row of Rule Settings' list: a rule in no group, or a group and its rules; `at` is where its first rule is. */
export type RuleItem = { kind: 'rule'; rules: [FwRule]; at: number } | { kind: 'group'; group: FwRuleGroup; rules: FwRule[]; at: number }

/** The list as Rule Settings shows it: rules in no group, and each group where its first rule is; groups with no rules last. */
export function ruleItems(config: Pick<FwConfig, 'rules' | 'groups'>): RuleItem[] {
  const groups = new Map((config.groups ?? []).map((g) => [g.id, g]))
  const items: RuleItem[] = []
  const seen = new Set<string>()
  config.rules.forEach((rule, at) => {
    const g = rule.group ? groups.get(rule.group) : undefined
    if (!g) items.push({ kind: 'rule', rules: [rule], at })
    else if (!seen.has(g.id)) {
      seen.add(g.id)
      items.push({ kind: 'group', group: g, rules: config.rules.filter((r) => r.group === g.id), at })
    }
  })
  for (const g of config.groups ?? []) if (!seen.has(g.id)) items.push({ kind: 'group', group: g, rules: [], at: config.rules.length })
  return items
}

/** A group's rules, in order. */
export const groupRules = (config: Pick<FwConfig, 'rules'>, group: string) => config.rules.filter((r) => r.group === group)

/** The changes that move item `k` past its neighbour (-1 up, 1 down): one `rules.priority` per rule, so a group moves whole; null where it can't. */
export function moveChanges(items: RuleItem[], k: number, dir: -1 | 1): Change[] | null {
  const item = items[k]
  const other = items[k + dir]
  if (!item?.rules.length || !other?.rules.length) return null
  // Up: this item's rules where the one above starts. Down: the one below's rules where this one starts.
  const [moving, to] = dir < 0 ? [item, other.at] : [other, item.at]
  return moving.rules.map((r, j) => ({ action: 'rules.priority', id: r.id, value: to + j }))
}

/** Where a rule in no group goes to move past its neighbouring row (-1 up, 1 down), a whole group if it's one; null where it can't. */
export function moveTarget(items: RuleItem[], at: number, dir: -1 | 1): number | null {
  const k = items.findIndex((x) => x.kind === 'rule' && x.at === at)
  const other = items[k + dir]
  if (k < 0 || !other?.rules.length) return null
  return dir < 0 ? other.at : other.at + other.rules.length - 1
}

/** A group's name, checked as the control function checks it. */
export function groupNameProblem(name: string, others: FwRuleGroup[], self?: string): string | null {
  const n = name.trim()
  if (!n) return 'Give it a name.'
  if (n.length > MAX_GROUP_NAME) return `At most ${MAX_GROUP_NAME} characters.`
  if (others.some((g) => g.id !== self && g.name.trim().toLowerCase() === n.toLowerCase())) return 'Another group has that name.'
  return null
}

/** A rule's move between groups in a draft's list, in words: "Put in Bots", "Taken out of Bots". */
export function groupMoveText(g: NonNullable<FwChange['group']>) {
  if (g.from && g.to) return `Moved from ${g.from} to ${g.to}`
  return g.to ? `Put in ${g.to}` : `Taken out of ${g.from}`
}

/* ── the sample data's control function (src/server/firewall-sample.ts) ── */

/** To each rule the draft moves between groups, the groups it leaves and joins, as the control function's `diff` names them. */
export function annotateGroupMoves(a: FwConfig, b: FwConfig, changes: FwChange[]) {
  const name = (c: FwConfig, id?: string) => (id ? (c.groups?.find((g) => g.id === id)?.name ?? id) : null)
  for (const ch of changes) {
    if (ch.kind !== 'rule' || ch.change !== 'changed') continue
    const before = a.rules.find((r) => r.id === ch.id)
    const after = b.rules.find((r) => r.id === ch.id)
    if (before && after && before.group !== after.group) ch.group = { from: name(a, before.group), to: name(b, after.group) }
  }
}

const groupAt = (c: FwConfig, id: string) => {
  const gs = c.groups ?? []
  const at = gs.findIndex((g) => g.id === id) >= 0 ? gs.findIndex((g) => g.id === id) : gs.findIndex((g) => g.name === id)
  if (at < 0) throw new Error(`there's no group ${id}`)
  return at
}

/** A change to groups, as the control function applies it; undefined for any other change. */
export function applyGroupChange(c: FwConfig, change: Change, newId: () => string): string | undefined {
  if (!(GROUP_CHANGES as readonly string[]).includes(change.action)) return undefined
  const id = () => {
    if (!change.id) throw new Error(`${change.action} needs the id of what it changes`)
    return change.id
  }
  const fields = () => {
    const v = (change.value ?? {}) as { name?: unknown; description?: unknown }
    if (typeof v.name !== 'string') throw new Error(`${change.action} takes a name and a description`)
    return { name: v.name.trim(), description: typeof v.description === 'string' ? v.description.trim() : '' }
  }
  c.groups ??= []
  switch (change.action) {
    case 'groups.insert': {
      const f = fields()
      c.groups.push({ id: newId(), name: f.name, ...(f.description ? { description: f.description } : {}) })
      return `added group ${JSON.stringify(f.name)}`
    }
    case 'groups.update': {
      const g = c.groups[groupAt(c, id())]
      const f = fields()
      const note = g.name === f.name ? `changed group ${JSON.stringify(f.name)}` : `renamed group ${JSON.stringify(g.name)} to ${JSON.stringify(f.name)}`
      g.name = f.name
      if (f.description) g.description = f.description
      else delete g.description
      return note
    }
    case 'groups.remove': {
      const [gone] = c.groups.splice(groupAt(c, id()), 1)
      let kept = 0
      for (const r of c.rules)
        if (r.group === gone.id) {
          delete r.group
          kept++
        }
      return `removed group ${JSON.stringify(gone.name)}${kept ? `, its ${kept} rules kept` : ''}`
    }
    default: {
      const rid = id()
      let at = c.rules.findIndex((r) => r.id === rid)
      if (at < 0) at = c.rules.findIndex((r) => r.name === rid)
      if (at < 0) throw new Error(`there's no rule ${rid}`)
      if (change.value !== null && change.value !== '' && typeof change.value !== 'string') throw new Error("rules.group takes a group's id, or null for none")
      const to = typeof change.value === 'string' && change.value ? c.groups[groupAt(c, change.value)].id : undefined
      const from = c.rules[at].group
      if (from === to) return `rule ${JSON.stringify(c.rules[at].name)} stays`
      const [rule] = c.rules.splice(at, 1)
      const g = to ?? from
      let near = -1
      c.rules.forEach((r, i) => {
        if (r.group === g) near = i
      })
      if (to) rule.group = to
      else delete rule.group
      c.rules.splice(near >= 0 ? near + 1 : Math.min(at, c.rules.length), 0, rule)
      const name = c.groups.find((x) => x.id === g)?.name ?? g
      return to ? `put rule ${JSON.stringify(rule.name)} in group ${JSON.stringify(name)}` : `took rule ${JSON.stringify(rule.name)} out of group ${JSON.stringify(name)}`
    }
  }
}

/** Each group's rules side by side where its first rule is, and no rule in a group that isn't there; ids given. */
export function tidyGroups(c: FwConfig, newId: () => string) {
  for (const g of c.groups ?? []) if (!g.id) g.id = newId()
  const known = new Set((c.groups ?? []).map((g) => g.id))
  for (const r of c.rules) if (r.group && !known.has(r.group)) delete r.group
  c.rules = ruleItems(c).flatMap((x) => x.rules)
  if (c.groups && !c.groups.length) delete c.groups
  if ((c.groups?.length ?? 0) > MAX_GROUPS) throw new Error(`at most ${MAX_GROUPS} groups of rules`)
  for (const g of c.groups ?? []) {
    if (!g.name.trim()) throw new Error('a group of rules needs a name')
    if (g.name.trim().length > MAX_GROUP_NAME) throw new Error(`a group's name is at most ${MAX_GROUP_NAME} characters`)
  }
}
