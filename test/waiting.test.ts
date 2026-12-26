import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { AnyRouter } from '@tanstack/react-router'

import { setupWaiting, waitingOf } from '../src/lib/waiting.ts'

type Page = { waiting: ReadableStream<string> }

test('a query drawn again with its data is no longer waiting, whether its note was sent or not', async () => {
  // The server's side: `window` isn't there.
  let end = () => {}
  const server = { options: {} as { dehydrate?: () => Promise<Page> }, serverSsr: { onRenderFinished: (f: () => void) => void (end = f), onCleanup: () => {} } }
  setupWaiting(server as unknown as AnyRouter)
  const notes = waitingOf(server as unknown as AnyRouter)!
  notes.add('_early_')
  notes.add('_kept_')
  notes.drop('_early_')
  const page = await server.options.dehydrate!()
  notes.add('_late_')
  notes.drop('_late_')
  notes.drop('_never_')
  end()

  // The browser's.
  const browser = { options: {} as { hydrate?: (page: Page) => Promise<void> } }
  const g = globalThis as { window?: unknown }
  g.window = {}
  try {
    setupWaiting(browser as unknown as AnyRouter)
  } finally {
    delete g.window
  }
  await browser.options.hydrate!(page)
  await new Promise((r) => setTimeout(r, 10))
  const read = waitingOf(browser as unknown as AnyRouter)!
  assert.deepEqual(['_early_', '_kept_', '_late_', '_never_'].map(read.has), [false, true, false, false])
})
