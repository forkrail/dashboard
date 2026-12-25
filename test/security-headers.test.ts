// npm test
//
// The dashboard's headers on top of the framing ones: HSTS for the name asked (no subdomains), nosniff, the referrer rule.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const { withSecurityHeaders } = await import('../src/security-headers.ts')

test('a page gets HSTS for its own name, nosniff and the referrer rule', () => {
  const headers = new Headers({ 'content-type': 'text/html; charset=utf-8' })
  withSecurityHeaders(headers)
  assert.equal(headers.get('strict-transport-security'), 'max-age=63072000')
  assert.doesNotMatch(headers.get('strict-transport-security') ?? '', /includeSubDomains|preload/i, 'the apps beside it answer for themselves')
  assert.equal(headers.get('x-content-type-options'), 'nosniff')
  assert.equal(headers.get('referrer-policy'), 'strict-origin-when-cross-origin')
})

test('a route that set its own keeps it', () => {
  const headers = new Headers({ 'referrer-policy': 'no-referrer' })
  withSecurityHeaders(headers)
  assert.equal(headers.get('referrer-policy'), 'no-referrer')
  assert.equal(headers.get('x-content-type-options'), 'nosniff')
})

test('the dashboard adds them where it adds the framing headers', () => {
  const start = readFileSync('src/start.ts', 'utf8')
  const unframed = start.slice(start.indexOf('const unframed'), start.indexOf('return result', start.indexOf('const unframed')))
  assert.match(unframed, /x-frame-options/)
  assert.match(unframed, /withSecurityHeaders\(result\.response\.headers\)/)
})
