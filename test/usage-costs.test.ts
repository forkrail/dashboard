import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ALLOWANCES, freeAllowances, monthCost, monthTotals } from '../src/lib/allowances.ts'
import type { Usage, UsageItem } from '../src/lib/data/types.ts'
import { ELSEWHERE, LEDGER, LEDGER_FREE, itemOf, ledgerItems } from '../src/lib/ledger.ts'
import { FUNCTION_REGIONS } from '../src/lib/regions.ts'
import { USAGE_GROUPS, USAGE_ITEMS, savedOn } from '../src/lib/usage.ts'
import { holds } from '../src/server/held.ts'
import { diskGbMonth, egressGb, keyVersions, logGb, machineHour, storedGbMonth } from '../src/server/prices.ts'

const DAY = 86_400_000
const from = Date.UTC(2026, 11, 1)

/** Every meter of the routers' ledger, as crates/common/src/prices.rs names them. */
const METERS = [
  'fn_mb_ms',
  'fn_x86_mb_ms',
  'fn_requests',
  'egress_bytes',
  'ingress_bytes',
  'tunnel_bytes',
  'inter_region_bytes',
  'fn_egress_bytes',
  's3_get',
  's3_put',
  'kms_decrypts',
  'edge_requests',
  'edge_bytes',
  'edge_origin_bytes',
  'edge_functions',
  'edge_log_lines',
  'queue_requests',
  'queue_operations',
  'table_writes',
  'table_reads',
  'scheduler_runs',
  'workflow_events',
  'workflow_bytes',
  'workflow_storage_mb_h',
]

test('every cost the routers count is on the usage page, once', () => {
  const items = new Set(USAGE_ITEMS.map((i) => i.key))
  for (const m of METERS) {
    assert.ok(m in LEDGER !== ELSEWHERE.has(m), `${m} is on one item, or read elsewhere`)
    const item = itemOf(m)
    if (item) assert.ok(items.has(item), `${m} is on ${item}`)
  }
  // One that comes later still counts, with the platform's own.
  assert.equal(itemOf('something_new'), 'running')
  const groups = new Set(USAGE_GROUPS.map((g) => g.key))
  for (const i of USAGE_ITEMS) assert.ok(groups.has(i.group), i.key)
})

test('the ledger by item: projects apart, the install shared, nothing lost', () => {
  const rows = [
    { day: 0, project: 'shop', env: 'production' as const, meter: 's3_get', quantity: 1000, usd: 0.4 },
    { day: 1, project: 'shop', env: 'preview' as const, meter: 'kms_decrypts', quantity: 10, usd: 0.1 },
    { day: 1, project: '', env: 'production' as const, meter: 's3_get', quantity: 500, usd: 0.2 },
    { day: 1, project: 'files:abc', env: 'production' as const, meter: 's3_put', quantity: 5, usd: 0.3 },
    { day: 1, project: 'shop', env: 'production' as const, meter: 'something_new', quantity: 7, usd: 0.05 },
    { day: 9, project: 'shop', env: 'production' as const, meter: 's3_get', quantity: 1, usd: 9 },
    { day: 0, project: 'shop', env: 'production' as const, meter: 'fn_mb_ms', quantity: 1, usd: 9 },
  ]
  const items = ledgerItems(rows, 3)
  const storage = items.get('storage-requests')!
  assert.deepEqual(storage.dailyQuantity, [1000, 515, 0])
  assert.ok(Math.abs(storage.daily.reduce((a, b) => a + b, 0) - 1) < 1e-9)
  assert.deepEqual(
    storage.slices.map((s) => [s.project, s.env]),
    [
      ['shop', 'production'],
      ['shop', 'preview'],
    ],
  )
  assert.deepEqual(
    storage.parts.map((p) => p.used),
    ['1,500 reads', '5 writes', '10 times'],
  )
  assert.equal(storage.parts[1].label, 'Files written and listed', "a Files store's requests are named")
  assert.ok(Math.abs(storage.parts.reduce((a, p) => a + p.usd, 0) - 1) < 1e-9, 'the parts add up to the item')
  const running = items.get('running')!
  assert.deepEqual([running.daily, running.slices.length], [[0, 0.05, 0], 0])
  assert.equal(items.size, 2, 'what is read elsewhere is not counted again')
})

test('every region an install or a function runs in has its prices', () => {
  for (const { region, optIn } of FUNCTION_REGIONS) {
    assert.ok(egressGb(region) >= 0.09, region)
    if (optIn) continue
    for (const price of [machineHour('t4g.small', region), diskGbMonth(region), storedGbMonth(region), logGb(region)]) assert.ok(price && price > 0, region)
  }
  assert.equal(egressGb('ap-northeast-2'), 0.126)
  assert.equal(machineHour('t4g.medium', 'eu-north-1'), 0.0344)
})

test('a key costs more once it has been renewed, twice at most', () => {
  const made = Date.UTC(2024, 0, 1)
  assert.deepEqual(
    [100, 366, 731, 3000].map((d) => keyVersions(made, made + d * DAY)),
    [1, 2, 3, 3],
  )
  assert.equal(keyVersions(0, made), 1, 'when it was made is not known')
})

test('a free amount shared by two items comes off both, and only up to its limit', () => {
  const [free] = freeAllowances(
    { 'queue-requests': { mine: [1_500_000, 500_000, 0], costs: { jobs: [0.4, 0.2, 0], running: [0.2, 0, 0] } } },
    null,
    { from, to: from + 2 * DAY, since: from, daysInMonth: 3 },
  )
  assert.equal(free.free, 1_000_000)
  assert.ok(Math.abs(free.byItem.jobs - 0.4 * (2 / 3)) < 1e-9 && Math.abs(free.byItem.running - 0.2 * (2 / 3)) < 1e-9)
  // Every one the ledger draws on is there.
  const known = new Set(ALLOWANCES.map((a) => a.key))
  for (const f of Object.values(LEDGER_FREE)) assert.ok(known.has(f.allowance) && ALLOWANCES.find((a) => a.key === f.allowance)!.items.includes(f.item), f.allowance)
})

const item = (key: string, usd: number, more: Partial<UsageItem> = {}): UsageItem => ({
  key,
  label: key,
  group: 'functions',
  fixed: false,
  unit: 'gb-hours',
  rate: '',
  about: '',
  quantity: usd,
  usd,
  daily: [usd, 0, 0],
  dailyQuantity: [usd, 0, 0],
  projects: [],
  ...more,
})

test('what Concurrent compute saved', () => {
  assert.deepEqual(savedOn(item('duration', 6, { alone: { quantity: 8, usd: 8 } })), { without: 8, usd: 2, share: 0.25, quantity: 8 })
  assert.equal(savedOn(item('duration', 6)), null)
  assert.equal(savedOn(item('duration', 6, { alone: { quantity: 5, usd: 5 } })), null, 'nothing saved is not said to be')
})

test("the projects page's card: usage and fixed costs apart, adding up to the total", () => {
  const u: Usage = {
    from,
    to: from + DAY,
    since: from,
    daysInMonth: 3,
    days: [from, from + DAY, from + 2 * DAY],
    items: [item('duration', 6, { alone: { quantity: 8, usd: 8 } }), item('routing', 2, { fixed: true, group: 'platform', monthly: 6 }), item('logs', 1, { fixed: true, group: 'platform', monthly: 3 })],
  }
  const cost = monthCost(u)
  assert.deepEqual([cost.usage, cost.fixed, cost.fixedMonthly], [6, 3, 9])
  assert.equal(monthTotals(cost).total, 9)
  assert.equal(cost.top[0].alone?.usd, 8, 'the hover has what it needs')
})

test('a store with too many files to list is what the bucket has beyond the rest', () => {
  const listed = { total: 130, filesCut: true, kinds: [{ kind: 'Files your apps store', bytes: 30, files: 20_000 }, { kind: 'Build caches', bytes: 100, files: 4 }] }
  assert.deepEqual(holds(listed, 900), { now: 900, kinds: [{ kind: 'Files your apps store', bytes: 800, files: null }, { kind: 'Build caches', bytes: 100, files: 4 }] })
  // Before the bucket's first daily size, what was listed; and a full listing is as it is.
  assert.equal(holds(listed, 0).now, 130)
  assert.deepEqual(holds({ ...listed, filesCut: false }, 900).now, 130)
})
