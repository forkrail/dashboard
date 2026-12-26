import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cleanFolder, folderMissing, folderTree, foldersAbove } from '../src/lib/git.ts'

test('a root directory, however it is typed', () => {
  for (const typed of ['apps/web', './apps/web/', '/apps/web', ' apps/web// ']) assert.equal(cleanFolder(typed), 'apps/web', typed)
  for (const typed of ['', './', '/', ' ']) assert.equal(cleanFolder(typed), '', typed)
})

test("the folders in each folder, and the ones it's in", () => {
  const tree = folderTree(['apps', 'apps/web', 'apps/web/src', 'apps/admin', 'Zoo', 'packages'])
  assert.deepEqual(tree.get(''), ['apps', 'packages', 'Zoo'])
  assert.deepEqual(tree.get('apps'), ['apps/admin', 'apps/web'])
  assert.equal(tree.get('apps/admin'), undefined)
  assert.deepEqual(foldersAbove('apps/web/src'), ['apps', 'apps/web'])
  assert.deepEqual(foldersAbove('apps'), [])
  assert.deepEqual(foldersAbove(''), [])
})

test('a folder is only said to be missing when all of them are listed', () => {
  const folders = ['apps', 'apps/web']
  assert.equal(folderMissing('apps/wbe', { folders, complete: true }), true)
  assert.equal(folderMissing('apps/wbe', { folders, complete: false }), false)
  assert.equal(folderMissing('apps/web', { folders, complete: true }), false)
  assert.equal(folderMissing('', { folders, complete: true }), false)
  assert.equal(folderMissing('.site', { folders, complete: true }), false, 'hidden folders are never listed')
})
