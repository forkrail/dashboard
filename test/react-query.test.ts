import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

// The library's own hooks may draw data on the page's first render that the server's HTML doesn't have, which React
// reports as a hydration error: src/lib/react-query.ts has the pages' own.
test('pages take useQuery from lib/react-query.ts', () => {
  const src = new URL('../src/', import.meta.url)
  const direct = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f) && f !== 'lib/react-query.ts')
    .filter((f) => /import \{[^}]*\buse(?:Infinite)?Query\b[^}]*\} from '@tanstack\/react-query'/.test(readFileSync(new URL(f, src), 'utf8')))
  assert.deepEqual(direct, [])
})
