/*
 * A website's favicon, found the way a browser finds it: the page's
 * `<link rel="icon">`, else `/favicon.ico`. Asked only of the project's own
 * host over HTTPS, redirects followed only while they stay on it, and nothing
 * larger than an icon is read.
 */

export type Icon = { type: string; body: Uint8Array<ArrayBuffer> }

const MAX_BYTES = 256 * 1024
/** As much of the home page as is read for its `<link>`s. */
const MAX_HTML = 200_000
const IMAGE = /^image\/(svg\+xml|png|x-icon|vnd\.microsoft\.icon|jpeg|webp|gif)\s*(;|$)/i
/** The page's icons tried, at most (then `/favicon.ico`). */
const MAX_LINKED = 4
/** The whole lookup's time, every fetch and redirect in it together. */
const LOOKUP_MS = 10_000

async function get(from: URL, host: string, accept: string, deadline: AbortSignal): Promise<{ res: Response; url: URL } | null> {
  let url = from
  for (let hop = 0; hop < 4; hop++) {
    if (url.protocol !== 'https:' || url.hostname !== host) return null
    const signal = AbortSignal.any([deadline, AbortSignal.timeout(6_000)])
    const res = await fetch(url, { headers: { 'user-agent': 'forkrail-dashboard', accept, 'accept-encoding': 'identity' }, redirect: 'manual', signal })
    const to = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
    if (!to) return { res, url }
    await res.body?.cancel().catch(() => {})
    url = new URL(to, url)
  }
  return null
}

/**
 * The body, or null once it passes `cap` bytes. Counted as it arrives (and after
 * fetch has undone any compression), so a small answer can't unpack into a large one.
 */
async function capped(res: Response, cap: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!res.body) return new Uint8Array(0)
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let n = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    n += value.length
    if (n > cap) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  const out = new Uint8Array(n)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

/** The first `cap` bytes of a page, as text. */
async function head(res: Response, cap: number): Promise<string> {
  if (!res.body) return ''
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let n = 0
  while (n < cap) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    n += value.length
  }
  await reader.cancel().catch(() => {})
  return Buffer.concat(chunks).subarray(0, cap).toString('utf8')
}

/** What the bytes are, when the server didn't say: ICO, PNG or SVG. */
function sniff(b: Uint8Array) {
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return 'image/x-icon'
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  if (/^\s*<(\?xml|svg)\b/i.test(new TextDecoder().decode(b.subarray(0, 200)))) return 'image/svg+xml'
  return null
}

/** The icons a page names, a plain `icon` before an `apple-touch-icon`. */
function linked(html: string) {
  const found: { href: string; apple: boolean }[] = []
  for (const tag of html.match(/<link\b[^<>]{0,4096}>/gi) ?? []) {
    const rel = /\brel\s*=\s*["']?([^"'>]+)/i.exec(tag)?.[1].toLowerCase().trim() ?? ''
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]
    if (!href || href.startsWith('data:') || !/(^|\s)(icon|apple-touch-icon)(\s|$)/.test(rel)) continue
    found.push({ href, apple: rel.includes('apple') })
  }
  const hrefs = found.sort((a, b) => Number(a.apple) - Number(b.apple)).map((f) => f.href)
  return [...new Set(hrefs)].slice(0, MAX_LINKED)
}

export async function favicon(host: string): Promise<Icon | null> {
  const base = new URL(`https://${host}/`)
  const deadline = AbortSignal.timeout(LOOKUP_MS)
  const page = await get(base, host, 'text/html', deadline).catch(() => null)
  const html = page?.res.ok && (page.res.headers.get('content-type') ?? '').includes('html') ? await head(page.res, MAX_HTML) : ''
  if (page && !html) await page.res.body?.cancel().catch(() => {})
  for (const href of new Set([...linked(html), '/favicon.ico'])) {
    if (deadline.aborted) break
    try {
      const got = await get(new URL(href, page?.url ?? base), host, 'image/*', deadline)
      if (!got) continue
      if (!got.res.ok || Number(got.res.headers.get('content-length') ?? 0) > MAX_BYTES) {
        await got.res.body?.cancel().catch(() => {})
        continue
      }
      const body = await capped(got.res, MAX_BYTES)
      if (!body?.length) continue
      const said = got.res.headers.get('content-type') ?? ''
      const type = IMAGE.test(said) ? said.split(';')[0].trim().toLowerCase() : sniff(body)
      if (type) return { type, body }
    } catch {
      /* this one didn't answer: try the next */
    }
  }
  return null
}
