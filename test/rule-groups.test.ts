// npm test
//
// Groups of custom rules (src/lib/rule-groups.ts): the list's rows, moves that keep a group whole,
// and the sample data's changes, which follow the control function's (forkrail's crates/cli/src/rule_groups.rs).
import { test } from 'node:test'
import assert from 'node:assert/strict'

import type { FwConfig, FwRule } from '../src/lib/firewall.ts'
import { checkFirewallOp } from '../src/lib/firewall.ts'
import { applyGroupChange, groupNameProblem, moveChanges, moveTarget, ruleItems, tidyGroups } from '../src/lib/rule-groups.ts'

const rule = (id: string, group?: string): FwRule => ({ id, name: id, active: true, conditionGroup: [{ conditions: [{ type: 'path', op: 'eq', value: `/${id}` }] }], action: { mitigate: { action: 'deny' } }, ...(group ? { group } : {}) })
const config = (rules: FwRule[], groups: string[]): FwConfig => ({ firewallEnabled: true, rules, ips: [], groups: groups.map((id) => ({ id, name: id.toUpperCase() })) })
const names = (c: FwConfig) => c.rules.map((r) => `${r.id}${r.group ? `:${r.group}` : ''}`)
let n = 0
const newId = () => `group_${++n}`

/** Apply changes as the control function does, then tidy as staging does. */
function run(c: FwConfig, changes: { action: string; id?: string; value?: unknown }[]) {
  const out = structuredClone(c)
  for (const ch of changes) {
    if (applyGroupChange(out, ch, newId) !== undefined) continue
    assert.equal(ch.action, 'rules.priority')
    const at = out.rules.findIndex((r) => r.id === ch.id)
    const [r] = out.rules.splice(at, 1)
    out.rules.splice(Math.min(ch.value as number, out.rules.length), 0, r)
  }
  tidyGroups(out, newId)
  return out
}

test('the list shows a group where its first rule is, and empty groups last', () => {
  const c = config([rule('a'), rule('b', 'g'), rule('c', 'g'), rule('d')], ['g', 'empty'])
  const items = ruleItems(c)
  assert.deepEqual(
    items.map((x) => (x.kind === 'rule' ? x.rules[0].id : `[${x.group.id}:${x.rules.map((r) => r.id).join(',')}]@${x.at}`)),
    ['a', '[g:b,c]@1', 'd', '[empty:]@4'],
  )
})

test('a rule moves past a whole group, and a group moves whole', () => {
  const c = config([rule('a'), rule('b', 'g'), rule('c', 'g'), rule('d')], ['g'])
  const items = ruleItems(c)
  // "d" up: above the group; "a" down: below it.
  assert.equal(moveTarget(items, 3, -1), 1)
  assert.equal(moveTarget(items, 0, 1), 2)
  assert.equal(moveTarget(items, 0, -1), null)
  assert.deepEqual(names(run(c, [{ action: 'rules.priority', id: 'd', value: 1 }])), ['a', 'd', 'b:g', 'c:g'])
  assert.deepEqual(names(run(c, [{ action: 'rules.priority', id: 'a', value: 2 }])), ['b:g', 'c:g', 'a', 'd'])
  // The group up past "a", and down past "d".
  assert.deepEqual(names(run(c, moveChanges(items, 1, -1)!)), ['b:g', 'c:g', 'a', 'd'])
  assert.deepEqual(names(run(c, moveChanges(items, 1, 1)!)), ['a', 'd', 'b:g', 'c:g'])
  assert.equal(moveChanges(items, 0, -1), null)
  // Past another group.
  const two = config([rule('a', 'g'), rule('b', 'h'), rule('c', 'h')], ['g', 'h'])
  assert.deepEqual(names(run(two, moveChanges(ruleItems(two), 0, 1)!)), ['b:h', 'c:h', 'a:g'])
})

test('groups are made, renamed and deleted, and rules move in and out, as the control function does it', () => {
  let c = config([rule('a'), rule('b'), rule('c')], [])
  c = run(c, [{ action: 'groups.insert', value: { name: ' Bots ', description: '' } }, { action: 'rules.group', id: 'c', value: 'Bots' }])
  const g = c.groups![0]
  assert.equal(g.name, 'Bots')
  assert.deepEqual(names(c), ['a', 'b', `c:${g.id}`])
  // A rule joins after the group's last rule, and leaves after it.
  c = run(c, [{ action: 'rules.group', id: 'a', value: g.id }])
  assert.deepEqual(names(c), ['b', `c:${g.id}`, `a:${g.id}`])
  c = run(c, [{ action: 'rules.group', id: 'c', value: null }])
  assert.deepEqual(names(c), ['b', `a:${g.id}`, 'c'])
  c = run(c, [{ action: 'groups.update', id: g.id, value: { name: 'Scrapers', description: 'Them' } }])
  assert.deepEqual(c.groups, [{ id: g.id, name: 'Scrapers', description: 'Them' }])
  // Deleted: its rules stay, in no group.
  c = run(c, [{ action: 'groups.remove', id: g.id }])
  assert.equal(c.groups, undefined)
  assert.deepEqual(names(c), ['b', 'a', 'c'])
  assert.throws(() => run(c, [{ action: 'rules.group', id: 'a', value: 'nope' }]), /no group/)
  assert.throws(() => run(c, [{ action: 'groups.insert', value: { name: '  ' } }]), /needs a name/)
})

test('a name is checked before it is sent, and the ops pass the check', () => {
  const groups = [{ id: 'g1', name: 'Bots' }]
  assert.match(groupNameProblem('', groups) ?? '', /name/)
  assert.match(groupNameProblem('bots', groups) ?? '', /Another group/)
  assert.equal(groupNameProblem('bots', groups, 'g1'), null)
  assert.match(groupNameProblem('x'.repeat(65), groups) ?? '', /64/)
  for (const action of ['groups.insert', 'groups.update', 'groups.remove', 'rules.group']) {
    const { request } = checkFirewallOp({ project: 'app', request: { op: 'change', changes: [{ action, id: 'x', value: null }] } })
    assert.equal((request as { changes: { action: string }[] }).changes[0].action, action)
  }
})

test('the draft names the groups a rule moves between', async () => {
  const { annotateGroupMoves, groupMoveText } = await import('../src/lib/rule-groups.ts')
  const a = config([rule('a'), rule('b', 'g')], ['g', 'h'])
  const b = config([rule('a', 'g'), rule('b', 'h')], ['g', 'h'])
  const changes: import('../src/lib/firewall.ts').FwChange[] = [
    { kind: 'rule', change: 'changed', id: 'a', label: 'a' },
    { kind: 'rule', change: 'changed', id: 'b', label: 'b' },
  ]
  annotateGroupMoves(a, b, changes)
  assert.deepEqual(changes.map((c) => c.group && groupMoveText(c.group)), ['Put in G', 'Moved from G to H'])
  assert.equal(groupMoveText({ from: 'G', to: null }), 'Taken out of G')
})
