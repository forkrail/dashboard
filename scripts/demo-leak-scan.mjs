#!/usr/bin/env node
/*
 * Checks that demo values (server/demo.ts) leave no real name on any page,
 * or, with SCAN_MODE=blur, that blur (components/blur.tsx) covers every one.
 *
 *   FORKRAIL_DATA=sample npx vite dev --port 3040      (in another terminal)
 *   node scripts/demo-leak-scan.mjs [http://localhost:3040] [max pages]
 *   SCAN_MODE=blur node scripts/demo-leak-scan.mjs     (blur alone: real names on the page, each covered)
 *   SCAN_MODE=both node scripts/demo-leak-scan.mjs     (demo values and blur: no real name anywhere)
 *
 * With demo values off it reads Account → Demo and recording's list of real
 * names; then, with them on, it opens the dashboard's pages (following its own
 * links from the projects page) and looks for any of those names in each page's
 * text, title, address, every attribute (links, pictures, tooltips, inputs),
 * the server functions' answers and localStorage. It exits 1 if it finds one.
 * Needs Playwright with Chromium (`npm i -g playwright`, or one already there).
 */

import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const BASE = (process.argv[2] ?? 'http://localhost:3040').replace(/\/$/, '')
const MAX = Number(process.argv[3] ?? 90)
const MODE = process.env.SCAN_MODE ?? 'demo'
const VIEW = { demo: 'm=demo&c=0&t=1', blur: 'm=off&b=1&s=bar&k=pdugn&c=0&t=1', both: 'm=demo&b=1&s=bar&k=pdugn&c=0&t=1' }[MODE]
if (!VIEW) throw new Error(`SCAN_MODE is demo, blur or both, not ${MODE}`)
const DEMO = encodeURIComponent(VIEW)
// Words that aren't names whatever a sample calls its projects (`search`, `reviews` are also ordinary words).
const ORDINARY = new Set(['search', 'reviews', 'pricing', 'insights', 'bookings', 'rentals', 'ratings', 'catalog', 'quotes', 'inventory', 'weather', 'listings', 'mortgage'])

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

async function realNames(browser) {
  const page = await browser.newPage()
  await page.goto(`${BASE}/account/demo`, { waitUntil: 'networkidle' })
  const more = page.getByRole('button', { name: /^Show all/ })
  if (await more.count()) await more.click()
  const names = await page.$$eval('[data-demo-real]', (cells) => cells.map((c) => c.getAttribute('data-demo-real')))
  await page.close()
  return names.filter((n) => n && n.length >= 4 && !ORDINARY.has(n.toLowerCase()))
}

/** What a page holds that a viewer or a recording could see, by where it was found. */
async function collect(page) {
  return page.evaluate(() => {
    const out = { title: document.title, url: location.href, text: document.body.innerText, attributes: [], storage: '' }
    for (const el of document.querySelectorAll('*')) {
      for (const a of el.attributes) {
        if (a.name === 'class' || a.name === 'style' || a.name === 'd' || a.name.startsWith('data-demo')) continue
        if (a.value && /[a-z]{3}/i.test(a.value)) out.attributes.push(`${el.tagName.toLowerCase()}[${a.name}]=${a.value}`)
      }
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) out.attributes.push(`${el.tagName.toLowerCase()}.value=${el.value}`)
    }
    try {
      out.storage = JSON.stringify({ ...localStorage })
    } catch {}
    return out
  })
}

/** Blur: each real name in the page's text that no highlight covers, the tab title, tooltips and fields that show one. */
async function uncovered(page, source) {
  return page.evaluate((source) => {
    const finder = new RegExp(source, 'gi')
    const out = []
    const ranges = [...(CSS.highlights?.get('forkrail-blur') ?? [])]
    const covered = (m) => ranges.some((r) => r.compareBoundaryPoints(Range.START_TO_START, m) <= 0 && r.compareBoundaryPoints(Range.END_TO_END, m) >= 0)
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      const el = t.parentElement
      if (!el || el.closest('script,style,noscript,[data-blur-ui]') || !el.getClientRects().length) continue
      for (const m of t.data.matchAll(finder)) {
        const r = new Range()
        r.setStart(t, m.index)
        r.setEnd(t, m.index + m[0].length)
        if (!covered(r)) out.push({ where: 'text', name: m[0], near: t.data.slice(Math.max(0, m.index - 60), m.index + m[0].length + 60) })
      }
    }
    for (const m of document.title.matchAll(finder)) out.push({ where: 'title', name: m[0], near: document.title })
    for (const el of document.querySelectorAll('[title]')) for (const m of el.getAttribute('title').matchAll(finder)) out.push({ where: 'tooltip', name: m[0], near: el.getAttribute('title') })
    for (const el of document.querySelectorAll('input, textarea')) {
      if (el.hasAttribute('data-blur-hide') || el.closest('[data-blur-ui]')) continue
      for (const m of el.value.matchAll(finder)) out.push({ where: 'field', name: m[0], near: el.value })
    }
    return out
  }, source)
}

function pattern(path) {
  return path.replace(/[0-9a-f]{8,}/g, ':id').replace(/\?.*$/, '')
}

const browser = await chromium.launch()
const names = await realNames(browser)
if (!names.length) {
  console.error('No real names listed on /account/demo: is the server running, with demo values off by default?')
  process.exit(2)
}
console.log(`${names.length} real names to look for`)
const finder = new RegExp(`(?<![A-Za-z0-9])(${names.sort((a, b) => b.length - a.length).map(escape).join('|')})(?![A-Za-z0-9])`, 'gi')

const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
if (!process.env.SCAN_REAL) await context.addCookies([{ name: 'forkrail-view', value: DEMO, url: BASE }])
const page = await context.newPage()
const answers = []
page.on('response', async (r) => {
  if (!r.url().includes('/_serverFn/')) return
  try {
    answers.push({ url: r.url(), body: await r.text() })
  } catch {}
})

const queue = ['/', '/deployments', '/logs', '/observability', '/domains', '/environment-variables', '/usage', '/settings', '/settings/members', '/settings/git', '/settings/email', '/settings/webhooks', '/account', '/account/demo', '/infrastructure', '/new']
const seen = new Set()
const perPattern = new Map()
const found = []
let visited = 0

while (queue.length && visited < MAX) {
  const path = queue.shift()
  if (seen.has(path)) continue
  seen.add(path)
  const key = pattern(path)
  if ((perPattern.get(key) ?? 0) >= 2) continue
  perPattern.set(key, (perPattern.get(key) ?? 0) + 1)
  answers.length = 0
  try {
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle', timeout: 30_000 })
  } catch {
    await page.waitForTimeout(1500)
  }
  visited++
  if (MODE === 'blur') {
    for (const f of await uncovered(page, finder.source)) found.push({ path, ...f, near: f.near.replace(/\s+/g, ' ') })
  }
  const got = await collect(page)
  const check = (where, text) => {
    if (MODE === 'blur') return
    for (const m of text.matchAll(finder)) {
      const at = m.index ?? 0
      found.push({ path, where, name: m[0], near: text.slice(Math.max(0, at - 60), at + m[0].length + 60).replace(/\s+/g, ' ') })
    }
  }
  check('title', got.title)
  check('address', got.url)
  check('text', got.text)
  for (const a of got.attributes) check('attribute', a)
  check('localStorage', got.storage)
  for (const a of answers) check(`answer ${a.url.split('/_serverFn/')[1]?.slice(0, 12)}`, a.body)
  // Follow the page's own links into the dashboard.
  const links = await page.$$eval('a[href^="/"]', (as) => as.map((a) => a.getAttribute('href')))
  for (const l of links) if (l && !l.startsWith('/api/') && !l.startsWith('/docs') && !l.startsWith('/compare') && !seen.has(l)) queue.push(l)
}

await browser.close()
const unique = new Map()
for (const f of found) {
  const k = `${f.where.split(' ')[0]}|${f.name.toLowerCase()}|${f.near}`
  if (!unique.has(k)) unique.set(k, f)
}
console.log(`${visited} pages opened`)
if (!unique.size) {
  console.log(MODE === 'blur' ? 'Every real name is covered.' : 'No real names found.')
  process.exit(0)
}
console.log(`${unique.size} places still show a real name${MODE === 'blur' ? ', uncovered' : ''}:`)
for (const f of [...unique.values()].slice(0, 200)) console.log(`- ${f.path} · ${f.where} · ${f.name} · …${f.near}…`)
process.exit(1)
