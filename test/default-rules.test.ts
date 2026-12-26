// npm test
//
// The default firewall rules (src/lib/default-rules.ts): the list is the routers' (default-rules.json,
// a copy of forkrail's crates/common/src/default-rules.json), every example is blocked by its own rule
// and no real visitor's path by a rule on by default (the routers' own tests check the same in Rust),
// the dashboard sends only a known rule to the control function, the sample data turns them on and
// off as the control function does, and the docs list them all.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const { DEFAULT_RULES, DEFAULT_RULES_PATH, asFwRule, defaultRuleByLogId } = await import('../src/lib/default-rules.ts')
const { checkFirewallOp, ruleLabel } = await import('../src/lib/firewall.ts')
const { sampleDefaultRules, setSampleDefaultRule, setSampleDefaultRules } = await import('../src/server/default-rules-sample.ts')
const { SECURITY_PAGES } = await import('../src/site/data/doc-pages/security.ts')

/** The path as the routers match it: percent-decoded, empty segments dropped (forkrail-common `firewall::normalize_path`). */
function normalize(raw: string): string {
  let decoded = raw
  try {
    decoded = decodeURIComponent(raw)
  } catch {}
  const parts = decoded.split('/').filter(Boolean)
  return parts.length ? `/${parts.join('/')}` : '/'
}

const matches = (pattern: string, path: string) => new RegExp(pattern, 'i').test(normalize(path))

test('the list is the routers’, to the letter', () => {
  const json = JSON.parse(readFileSync(new URL('../src/lib/default-rules.json', import.meta.url), 'utf8'))
  assert.deepEqual(DEFAULT_RULES, json)
  assert.equal(new Set(DEFAULT_RULES.map((r) => r.id)).size, DEFAULT_RULES.length)
  for (const r of DEFAULT_RULES) assert.equal(r.log_id, `default_${r.id}`)
})

test('every example is blocked by its own rule', () => {
  for (const r of DEFAULT_RULES) {
    for (const path of r.examples) assert.ok(matches(r.pattern, path), `${path} by ${r.id}`)
  }
})

test('no rule on by default blocks a real visitor’s path', () => {
  const good = [
    '/', '/about', '/blog/.net-tips', '/blog/see-you~', '/.well-known/acme-challenge/x', '/.well-known/security.txt', '/_next/static/chunks/a.js',
    '/assets/index.js.map', '/env.js', '/config.json', '/llms.txt', '/AGENTS.md', '/docker-compose.yml', '/id_rsa.pub', '/cert.pem', '/slides/talk.key',
    '/data/database.zip', '/data/world.sql', '/server-status', '/actuator/health', '/old/about.php', '/wp-content/uploads/2019/01/a.jpg',
    '/owner/repo/blob/main/.github/workflows/ci.yml', '/owner/repo/blob/main/.gitignore', '/latest/news', '/files/my..notes.txt', '/...',
  ]
  for (const path of good) {
    const by = DEFAULT_RULES.filter((r) => r.on && matches(r.pattern, path)).map((r) => r.id)
    assert.deepEqual(by, [], `${path} must pass`)
  }
})

test('the dashboard sends a known rule, or all of them, on or off, and names a default rule in the traffic', () => {
  assert.deepEqual(checkFirewallOp({ project: 'shop', request: { op: 'default_rule', id: 'env_files', on: false } }).request, { op: 'default_rule', id: 'env_files', on: false })
  assert.deepEqual(checkFirewallOp({ project: 'shop', request: { op: 'default_rules', on: true } }).request, { op: 'default_rules', on: true })
  assert.throws(() => checkFirewallOp({ project: 'shop', request: { op: 'default_rule', id: 'nope', on: false } }), /default rules/)
  assert.throws(() => checkFirewallOp({ project: 'shop', request: { op: 'default_rule', id: 'env_files', on: 'yes' } }), /true or false/)
  assert.throws(() => checkFirewallOp({ project: 'shop', request: { op: 'default_rules', on: 1 } }), /true or false/)
  const l = ruleLabel(undefined, 'default_env_files')
  assert.equal(l.name, 'Environment files (default rule)')
  assert.equal(l.rule?.action.mitigate.action, 'deny')
  assert.equal(defaultRuleByLogId('rule_abc'), undefined)
  assert.equal(asFwRule(DEFAULT_RULES[0]).conditionGroup[0].conditions[0].op, 're')
})

test('the sample data turns them off and on as the control function does, keeping each rule’s choice', () => {
  assert.ok(sampleDefaultRules('t').on)
  assert.ok(sampleDefaultRules('t').rules.every((r) => r.on === r.default))
  const off = setSampleDefaultRule('t', 'env_files', false, 'alice')
  assert.equal(off.rules.find((r) => r.id === 'env_files')?.on, false)
  assert.equal(off.changed_by, 'alice')
  const on = setSampleDefaultRule('t', 'script_files', true, 'alice')
  assert.equal(on.rules.find((r) => r.id === 'script_files')?.on, true)
  assert.throws(() => setSampleDefaultRule('t', 'nope', true, 'alice'))
  // All of them off: none runs, and one can't be changed until they're on again.
  const none = setSampleDefaultRules('t', false, 'bob')
  assert.equal(none.on, false)
  assert.ok(none.rules.every((r) => !r.on))
  assert.throws(() => setSampleDefaultRule('t', 'env_files', true, 'bob'), /turn them on first/)
  // On again: each rule as it was left.
  const back = setSampleDefaultRules('t', true, 'bob')
  assert.equal(back.rules.find((r) => r.id === 'env_files')?.on, false)
  assert.equal(back.rules.find((r) => r.id === 'script_files')?.on, true)
})

test('the docs list every rule, where the dashboard links, and name no infrastructure', () => {
  const page = SECURITY_PAGES.find((p) => p.slug === 'firewall')
  assert.ok(page)
  const [path, anchor] = DEFAULT_RULES_PATH.split('#')
  assert.equal(path, `/docs/${page.slug}`)
  const section = page.sections.find((s) => s.id === anchor)
  assert.ok(section, `#${anchor}`)
  const rows = section.blocks.flatMap((b) => (b.type === 'table' ? b.rows : []))
  assert.deepEqual(rows.map((r) => r[0]), [...DEFAULT_RULES.filter((r) => r.on), ...DEFAULT_RULES.filter((r) => !r.on)].map((r) => `**${r.name}**`), 'every rule, on ones first')
  const words = JSON.stringify(section) + readFileSync(new URL('../src/components/firewall-defaults.tsx', import.meta.url), 'utf8')
  for (const banned of [/\bAWS\b/, /Amazon/i, /admin\.forkrail/i, /admin view/i, /Lambda/, /EC2/]) assert.doesNotMatch(words, banned)
})
