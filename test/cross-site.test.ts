// npm test
//
// A change to one of the dashboard's routes from another site's page is refused (src/cross-site.ts).

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const { crossSite } = await import('../src/cross-site.ts')

const HOST = 'dashboard.example.com'
const post = (path: string, headers: Record<string, string>) => new Request(`https://${HOST}${path}`, { method: 'POST', headers: { host: HOST, ...headers } })
/** A page of an app of the install: the same site, another origin. */
const app = { origin: 'https://shop.example.com', 'sec-fetch-site': 'same-site' }

test("a form on another site's page changes nothing here", () => {
  for (const path of ['/sign-out', '/protection']) assert.equal(crossSite(post(path, app), path, 'router')?.status, 403, path)
  assert.equal(crossSite(post('/sign-out', { origin: 'https://evil.example' }), '/sign-out', 'router')?.status, 403, 'an older browser: Origin alone')
  assert.equal(crossSite(post('/sign-out', { origin: 'null' }), '/sign-out', 'router')?.status, 403)
  assert.equal(crossSite(post('/sign-out', { 'sec-fetch-site': 'cross-site' }), '/sign-out', 'router')?.status, 403)
})

test("the dashboard's own pages, terminals and reads go on", () => {
  assert.equal(crossSite(post('/sign-out', { origin: `https://${HOST}`, 'sec-fetch-site': 'same-origin' }), '/sign-out', 'router'), null)
  assert.equal(crossSite(post('/sign-out', { origin: `https://${HOST}`, 'x-forwarded-host': HOST, host: 'abc.lambda-url.on.aws' }), '/sign-out', 'router'), null, 'behind the router')
  assert.equal(crossSite(post('/sign-out', {}), '/sign-out', 'router'), null, 'no browser')
  assert.equal(crossSite(new Request(`https://${HOST}/sign-in`, { headers: app }), '/sign-in', 'router'), null, 'a read')
})

test('what proves itself another way than the session is let through', () => {
  for (const path of ['/api/builds/0a1b2c3d/log', '/api/github/webhook', '/api/deploy-hooks/shop/abc123', '/api/v1/deploy', '/mcp', '/oauth/token', '/oauth/register', '/oauth/revoke']) assert.equal(crossSite(post(path, app), path, 'router'), null, path)
  assert.equal(crossSite(post('/api/builds/0a1b2c3d/log/more', app), '/api/builds/0a1b2c3d/log/more', 'router')?.status, 403)
})

test('the page that asks about a chat app takes a yes from the dashboard alone', () => {
  for (const path of ['/oauth/authorize', '/oauth/approve']) assert.equal(crossSite(post(path, app), path, 'router')?.status, 403, path)
})

test('it runs before the gate, so a refused sign-out signs nobody out', () => {
  assert.match(readFileSync('src/start.ts', 'utf8'), /requestMiddleware: \[unframed, csrf, ownPages, gate\]/)
})
