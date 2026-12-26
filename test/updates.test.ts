// npm test
//
// What the top bar says of updates: only to an owner, and only when there's something to do.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { UpdateRun, UpdatesView } from '../src/lib/updates.ts'

const { STALE_MS, topbarUpdate } = await import('../src/lib/updates.ts')

const now = 1_800_000_000_000
const latest = { version: '0.3.0', notes: [], monthlyUsd: 55, checkedAt: now - 3_600_000 }
const view = (over: Partial<UpdatesView> = {}): UpdatesView => ({ now, version: '0.2.0', latest, newer: true, upgrader: true, owner: true, ...over })
const run = (over: Partial<UpdateRun> = {}): UpdateRun => ({ id: 'r1', op: 'upgrade', from: '0.2.0', to: '0.3.0', state: 'running', by: 'octocat', place: 'account', startedAt: now - 60_000, beatAt: now - 5_000, steps: [], ...over })

test('a newer release shows to an owner, and to nobody else', () => {
  assert.deepEqual(topbarUpdate(view()), { kind: 'out', version: '0.3.0' })
  assert.equal(topbarUpdate(view({ owner: false })), null)
  assert.equal(topbarUpdate(view({ owner: false, run: run() })), null)
  assert.equal(topbarUpdate(undefined), null)
})

test('nothing when the newest release runs, or none was looked for yet', () => {
  assert.equal(topbarUpdate(view({ version: '0.3.0', newer: false })), null)
  assert.equal(topbarUpdate(view({ latest: undefined, newer: false })), null)
})

test('while a run goes it says so, and offers the release again once it stopped', () => {
  assert.deepEqual(topbarUpdate(view({ run: run() })), { kind: 'going', op: 'upgrade', to: '0.3.0' })
  assert.deepEqual(topbarUpdate(view({ run: run({ beatAt: now - STALE_MS - 1 }) })), { kind: 'out', version: '0.3.0' })
  assert.deepEqual(topbarUpdate(view({ run: run({ state: 'failed' }) })), { kind: 'out', version: '0.3.0' })
  assert.deepEqual(topbarUpdate(view({ version: '0.3.0', newer: false, run: run({ op: 'back', from: '0.3.0', to: '0.2.0' }) })), { kind: 'going', op: 'back', to: '0.2.0' })
})

test("a release the install went back from isn't offered again, the next one is", () => {
  const back = run({ op: 'back', from: '0.3.0', to: '0.2.0', state: 'done', finishedAt: now })
  assert.equal(topbarUpdate(view({ run: back })), null)
  assert.deepEqual(topbarUpdate(view({ run: back, latest: { ...latest, version: '0.3.1' } })), { kind: 'out', version: '0.3.1' })
})
