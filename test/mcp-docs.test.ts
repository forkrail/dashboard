/** The remote MCP server's `read_docs`: a file of its own, since it needs the site's data as the build reads it. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import './as-built.ts'
import './memory-table.ts'

const tools = await import('../src/server/mcp/tools.ts')

test('read_docs answers from the dashboard’s own docs, asking nobody', async () => {
  const fetching = globalThis.fetch
  globalThis.fetch = (() => assert.fail('read_docs asked another server')) as typeof fetch
  try {
    const who = {} as Parameters<typeof tools.callTool>[0]
    const call = (page?: string) => tools.callTool(who, 'read_docs', page === undefined ? {} : { page })
    const read = async (page?: string) => (await call(page)).structuredContent as { url: string; markdown: string }
    const index = await read()
    assert.match(index.markdown, /\/docs\/deploy/)
    for (const page of ['deploy', 'docs/deploy', '/docs/deploy.md']) assert.equal((await read(page)).url, 'https://www.forkrail.com/docs/deploy')
    assert.match((await read('frameworks/nextjs')).markdown, /Next\.js/)
    for (const page of ['no-such-page', '../secrets']) assert.equal((await call(page)).isError, true, page)
  } finally {
    globalThis.fetch = fetching
  }
})
