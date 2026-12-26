import assert from 'node:assert/strict'
import { test } from 'node:test'

import { monthCost, monthTotals } from '../src/lib/allowances.ts'
import type { Usage, UsageItem } from '../src/lib/data/types.ts'
import { freeName } from '../src/lib/git.ts'
import { filterUsage, usageByProject } from '../src/lib/usage.ts'
import { validateUsageSearch } from '../src/lib/usage-search.ts'

const DAY = 86_400_000
const from = Date.UTC(2026, 10, 1)
const item = (key: string, usd: number, quantity: number, more: Partial<UsageItem> = {}): UsageItem => ({
  key,
  label: key,
  group: 'functions',
  fixed: false,
  unit: 'gb-hours',
  rate: '',
  about: '',
  quantity,
  usd,
  daily: [usd / 2, usd / 2, 0],
  dailyQuantity: [quantity / 2, quantity / 2, 0],
  projects: [],
  ...more,
})
const slice = (project: string, env: 'production' | 'preview', key: string, q: number, usd: number) => ({ project, env, item: key, dailyQuantity: [q, q, 0], daily: [usd, usd, 0] })
const usage = (): Usage => ({
  from,
  to: from + 2 * DAY,
  since: from,
  daysInMonth: 3,
  days: [from, from + DAY, from + 2 * DAY],
  items: [item('duration', 12, 24), item('transfer', 4, 8, { group: 'transfer', unit: 'gb' }), item('routing', 2, 2, { fixed: true, group: 'platform', unit: 'days', monthly: 3 })],
  slices: [slice('shop', 'production', 'duration', 8, 4), slice('shop', 'preview', 'duration', 1, 0.5), slice('api', 'production', 'duration', 3, 1.5), slice('api', 'production', 'transfer', 4, 2)],
  allProjects: [
    { project: 'shop', usd: 9 },
    { project: 'api', usd: 7 },
  ],
})

test("an item's use by project, the most first, in the page's scope", () => {
  const u = usage()
  assert.deepEqual(
    usageByProject(u, 'duration').map((p) => [p.project, p.quantity, p.usd, p.dailyQuantity]),
    [
      ['shop', 18, 9, [9, 9, 0]],
      ['api', 6, 3, [3, 3, 0]],
    ],
  )
  assert.deepEqual(
    usageByProject(filterUsage(u, 'preview', []), 'duration').map((p) => [p.project, p.quantity]),
    [['shop', 2]],
  )
  assert.deepEqual(
    usageByProject(filterUsage(u, 'all', ['api']), 'duration').map((p) => p.project),
    ['api'],
  )
  assert.deepEqual(usageByProject(u, 'routing'), [], 'what is fixed belongs to no project')
})

test('by project adds up to the item, and a selection leaves the shared part out', () => {
  const u = usage()
  const sum = (key: string) => usageByProject(u, key).reduce((a, p) => a + p.usd, 0)
  assert.equal(sum('duration'), 12)
  assert.equal(sum('transfer'), 4)
  const one = filterUsage(u, 'all', ['shop'])
  assert.equal(one.items.filter((i) => !i.fixed).reduce((a, i) => a + i.usd, 0), 9)
})

test("the projects page's figure: after what's free, with tax, and its biggest items", () => {
  const cost = monthCost({ ...usage(), taxRate: 0.1 })
  assert.deepEqual(
    cost.top.map((i) => i.key),
    ['duration', 'transfer'],
  )
  const { total, pace } = monthTotals(cost)
  assert.ok(Math.abs(total - 18 * 1.1) < 1e-9, String(total))
  // Use runs on for the third day at its rate, what's fixed at its monthly price.
  assert.ok(Math.abs(pace - (24 + 3) * 1.1) < 1e-9, String(pace))
})

test("the page's address keeps only what it knows", () => {
  assert.deepEqual(validateUsageSearch({ view: 'day', env: 'preview', projects: 'b,a,b,<x>', item: 'duration', extra: 1 }), { item: 'duration', env: 'preview', projects: 'a,b', view: 'day' })
  assert.deepEqual(validateUsageSearch({ view: 'item', env: 'nope', projects: 7 }), {})
})

test('a free name for a new project', () => {
  assert.equal(freeName('shop', []), 'shop')
  assert.equal(freeName('shop', ['shop', 'shop-2']), 'shop-3')
  assert.equal(freeName('dashboard', []), 'dashboard-app', "one kept for the install's own addresses is never filled in")
  assert.equal(freeName('dashboard', ['dashboard-app']), 'dashboard-app-2')
})
