// npm test
//
// Files and Edge Config: what a request may ask (src/lib/files.ts, src/lib/edge-config.ts), who may
// change a store (server/roles.ts and the samples, as crates/control `allowed`), and the names a
// store takes from the install's own addresses.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MAX_BYTES, checkEdgeConfigOp, checkItems } from '../src/lib/edge-config.ts'
import { checkFilesOp, pathnameProblem } from '../src/lib/files.ts'
import { RESERVED_PROJECT_NAMES, projectNameProblem } from '../src/lib/git.ts'
import { developerRefusal } from '../src/server/roles.ts'
import { run as filesSample } from '../src/server/files-sample.ts'

const FILES_ID = 's4f1c0a9e27b3d851'
const EC_ID = 'ecfg_k3n9w2q8v5x1m7r4t6y0p2s8d1'

test('Files requests are checked before they go to the control function', () => {
  assert.deepEqual(checkFilesOp({ op: 'list', extra: 1 }), { op: 'list' })
  assert.deepEqual(checkFilesOp({ op: 'create', name: 'uploads' }), { op: 'create', name: 'uploads', access: 'public' })
  assert.deepEqual(checkFilesOp({ op: 'create', name: 'invoices', access: 'private' }), { op: 'create', name: 'invoices', access: 'private' })
  assert.throws(() => checkFilesOp({ op: 'create', name: 'x', access: 'secret' }), /access/)
  assert.throws(() => checkFilesOp({ op: 'create', name: 'Up loads' }), /name/)
  assert.throws(() => checkFilesOp({ op: 'get', id: '../x' }), /Files store id/)
  assert.throws(() => checkFilesOp({ op: 'purge', id: FILES_ID }), /op: one of/)
  assert.deepEqual(checkFilesOp({ op: 'connect', id: FILES_ID, project: 'shop' }), { op: 'connect', id: FILES_ID, project: 'shop' })
  assert.deepEqual(checkFilesOp({ op: 'connect', id: FILES_ID, project: 'shop', prefix: 'AVATARS' }), { op: 'connect', id: FILES_ID, project: 'shop', prefix: 'AVATARS' })
  assert.throws(() => checkFilesOp({ op: 'connect', id: FILES_ID, project: 'shop', prefix: 'lower' }), /prefix/)
  // The CLI's `ls -r` lists every file; a page asks at most 1,000.
  assert.deepEqual(checkFilesOp({ op: 'browse', id: FILES_ID, prefix: 'a/', limit: 5000, flat: true }), { op: 'browse', id: FILES_ID, prefix: 'a/', limit: 1000, flat: true })
  assert.throws(() => checkFilesOp({ op: 'delete_files', id: FILES_ID, urls: [] }), /urls/)
  assert.throws(() => checkFilesOp({ op: 'delete_files', id: FILES_ID, urls: ['http://x/a', 'https://x/b'] }), /urls/, 'every one a file URL, or none go')
  assert.throws(() => checkFilesOp({ op: 'delete_files', id: FILES_ID, urls: Array.from({ length: 1001 }, (_, i) => `https://x/${i}`) }), /urls/)
  assert.deepEqual(checkFilesOp({ op: 'upload_token', id: FILES_ID, pathname: '/a/b.png', content_type: 'image/png' }), { op: 'upload_token', id: FILES_ID, pathname: 'a/b.png', overwrite: false, content_type: 'image/png' })
  // What the routers refuse is refused here first.
  for (const bad of ['', 'a//b', 'a/../b', './a', 'a\u0000b', 'a\\b', 'x'.repeat(951)]) assert.ok(pathnameProblem(bad), JSON.stringify(bad.slice(0, 20)))
  assert.equal(pathnameProblem('_api/notes.txt'), null, 'a store’s files are under its id: _api is a name like any other')
  assert.throws(() => checkFilesOp({ op: 'upload_token', id: FILES_ID, pathname: 'a/../b' }), /pathname/)
})

test('Edge Config requests are checked before they go to the control function', () => {
  assert.deepEqual(checkEdgeConfigOp({ op: 'list', extra: 1 }), { op: 'list' })
  assert.deepEqual(checkEdgeConfigOp({ op: 'create', name: 'flags', items: { a: true } }), { op: 'create', name: 'flags', items: { a: true } })
  assert.throws(() => checkEdgeConfigOp({ op: 'create', name: 'Flags!' }), /name/)
  assert.throws(() => checkEdgeConfigOp({ op: 'get', id: 'ecfg_../../x' }), /Edge Config id/)
  assert.throws(() => checkEdgeConfigOp({ op: 'purge', id: EC_ID }), /op: one of/)
  // Vercel's PATCH: a value for all but a delete, keys as Vercel allows them.
  const patch = checkEdgeConfigOp({ op: 'patch', id: EC_ID, items: [{ operation: 'upsert', key: 'greeting', value: 'hi' }, { operation: 'delete', key: 'old', value: 1 }] })
  assert.deepEqual(patch, { op: 'patch', id: EC_ID, items: [{ operation: 'upsert', key: 'greeting', value: 'hi' }, { operation: 'delete', key: 'old' }] })
  assert.throws(() => checkEdgeConfigOp({ op: 'patch', id: EC_ID, items: [{ operation: 'create', key: 'a.b', value: 1 }] }), /key/)
  assert.throws(() => checkEdgeConfigOp({ op: 'patch', id: EC_ID, items: [{ operation: 'update', key: 'a' }] }), /a value/)
  assert.throws(() => checkEdgeConfigOp({ op: 'connect', id: EC_ID, project: 'shop', env: '1BAD' }), /env var/)
  assert.deepEqual(checkEdgeConfigOp({ op: 'connect', id: EC_ID, project: 'shop' }), { op: 'connect', id: EC_ID, project: 'shop' })
  // At most 1 MB, as Vercel.
  assert.throws(() => checkItems({ big: 'x'.repeat(MAX_BYTES) }), /1 MB/)
  assert.throws(() => checkItems([1, 2]), /JSON object/)
})

test('a developer looks, a member changes: a store serves production too', async () => {
  const target = async () => null
  for (const op of ['list', 'get', 'browse'] as const) assert.equal(await developerRefusal({ action: 'files', op, id: FILES_ID } as never, target), null, op)
  for (const op of ['create', 'rename', 'delete', 'token_create', 'token_delete', 'connect', 'disconnect', 'delete_files', 'upload_token'] as const) {
    assert.match((await developerRefusal({ action: 'files', op, id: FILES_ID } as never, target)) ?? '', /member's to change/, op)
  }
  for (const op of ['list', 'get', 'items', 'versions', 'version'] as const) {
    assert.equal(await developerRefusal({ action: 'edge_config', op, id: EC_ID, digest: 'ab' } as never, target), null, op)
  }
  for (const op of ['create', 'patch', 'replace', 'rename', 'delete', 'token_create', 'token_delete', 'connect', 'disconnect', 'restore'] as const) {
    assert.match((await developerRefusal({ action: 'edge_config', op, id: EC_ID } as never, target)) ?? '', /member's to change/, op)
  }
})

test('the sample keeps changes to members, as a live install does', async () => {
  const made = await filesSample({ op: 'create', name: 'by-a-dev', access: 'public' }, 'dev', 'developer')
  assert.equal(made.ok, false)
  assert.equal((made as { code?: string }).code, 'role')
  assert.equal((await filesSample({ op: 'list' }, 'dev', 'viewer')).ok, true)
  const list = (await filesSample({ op: 'list' }, 'dev', 'viewer')) as { ok: true; result: { stores: { url: string; apiUrl: string }[] } }
  // One storage address: each store's files under its id, one API for all.
  assert.match(list.result.stores[0].url, /^https:\/\/storage\.[^/]+\/s[0-9a-f]{16}$/)
  assert.match(list.result.stores[0].apiUrl, /^https:\/\/storage\.[^/]+\/_api$/)
})

test("no project takes the storage address's name", () => {
  assert.ok(RESERVED_PROJECT_NAMES.includes('storage'))
  assert.match(projectNameProblem('storage', []) ?? '', /kept for the install/)
})
