// npm test
//
// A read of the dashboard's table that fails for a moment: what it gave last stands in for a few
// minutes (src/server/ride-out.ts), for who is signed in.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const { STALE_MS, orLast } = await import('../src/server/ride-out.ts')

const fail = async (): Promise<string> => {
  throw new Error('Internal server error')
}

test('a read that works is what it gives, whatever was read last', async () => {
  assert.equal(await orLast(async () => 'new', { at: 0, value: 'old' }, 'x'), 'new')
  assert.equal(await orLast(async () => null, { at: 0, value: 'old' }, 'x'), null, 'signed out is an answer, not a failure')
})

test('a read that fails gives what it gave last, while that is young, and says so', async () => {
  const said: string[] = []
  const error = console.error
  console.error = (...a: unknown[]) => void said.push(a.join(' '))
  try {
    assert.equal(await orLast(fail, { at: 1_000, value: 'old' }, 'sessions', () => 1_000 + 90_000), 'old')
  } finally {
    console.error = error
  }
  assert.deepEqual(said, ['sessions: Internal server error: kept what was read 90 s ago'])
})

test('a read that fails with nothing read before, or only long ago, fails', async () => {
  await assert.rejects(orLast(fail, undefined, 'sessions'), /Internal server error/)
  await assert.rejects(orLast(fail, { at: 0, value: 'old' }, 'sessions', () => STALE_MS), /Internal server error/)
})

test('a change to who may do what never takes the last answer', () => {
  const auth = readFileSync('src/server/auth.ts', 'utf8')
  const needNow = auth.slice(auth.indexOf('export async function needNow'), auth.indexOf('/** The asker as the audit table records them'))
  assert.match(needNow, /await accounts\.sessionAccount\(found\.token\)/)
  assert.doesNotMatch(needNow, /orLast/)
})
