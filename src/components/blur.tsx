import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { useRouterState } from '@tanstack/react-router'
import { Undo2 } from 'lucide-react'

import { fetchBlurNames } from '#/lib/api'
import type { BlurKind, BlurStyle, ViewMode } from '#/lib/view-mode'
import { Button } from './ui/button'

/*
 * Blur (Account → Demo and recording): the page keeps its real values and
 * covers them where they're drawn. Names the install knows, addresses, emails
 * and IPs are found in every piece of text on the page (tooltips, menus and
 * toasts too) and painted over with the CSS Custom Highlight API, so React's
 * DOM is never touched; what was picked on a page is covered the same way, with
 * everything like it. A mutation observer covers new text before it's painted,
 * and the page stays hidden until the first pass is done. The address bar and
 * the link preview in the window's corner still show real addresses: demo
 * values cover those.
 */

export const HIGHLIGHT = 'forkrail-blur'
const PICKS_KEY = 'forkrail-blur-picks'
const PICKS_EVENT = 'forkrail-blur-picks'

/* what was picked, kept in this browser */

/** A pick: everything a selector finds on one kind of page (`route`, or `*` for the sidebar and what floats over pages). */
export type Pick = { route: string; sel: string }
export type Picks = { picks: Pick[]; words: string[] }

const NO_PICKS: Picks = { picks: [], words: [] }
let cached: { raw: string | null; value: Picks } | null = null

export function readPicks(): Picks {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(PICKS_KEY)
  } catch {
    /* storage off: nothing picked */
  }
  if (cached && cached.raw === raw) return cached.value
  let value = NO_PICKS
  try {
    const p = raw ? (JSON.parse(raw) as Partial<Picks>) : null
    if (p) value = { picks: Array.isArray(p.picks) ? p.picks.filter((x) => x && typeof x.sel === 'string' && typeof x.route === 'string') : [], words: Array.isArray(p.words) ? p.words.filter((w) => typeof w === 'string') : [] }
  } catch {
    /* unreadable: nothing picked */
  }
  cached = { raw, value }
  return value
}

export function writePicks(p: Picks) {
  try {
    localStorage.setItem(PICKS_KEY, JSON.stringify(p))
  } catch {
    /* storage off: kept until the page closes */
    cached = { raw: JSON.stringify(p), value: p }
  }
  window.dispatchEvent(new Event(PICKS_EVENT))
}

function subscribe(fn: () => void) {
  const onStorage = (e: StorageEvent) => e.key === PICKS_KEY && fn()
  window.addEventListener(PICKS_EVENT, fn)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(PICKS_EVENT, fn)
    window.removeEventListener('storage', onStorage)
  }
}

export function usePicks(): Picks {
  return useSyncExternalStore(subscribe, readPicks, () => NO_PICKS)
}

/* finding what to cover */

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const TLDS = 'com|net|org|io|dev|app|co|ai|me|so|sh|xyz|info|biz|us|uk|ca|de|fr|nl|eu|in|au|jp|tech|cloud|site|online|store|page|link|gg|tv|fm|ly'
const BY_KIND: Partial<Record<BlurKind, string[]>> = {
  d: [
    String.raw`https?:\/\/[^\s"'<>\`)\]]+`,
    // A host, not one of the sites everyone uses.
    String.raw`(?<![\w.@-])(?!(?:www\.)?(?:github|gitlab|bitbucket|google|npmjs|pypi|python)\.(?:com|org)(?![\w.-]))(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:${TLDS})(?:\.[a-z]{2})?(?![\w.-])`,
  ],
  u: [String.raw`[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}`],
  n: [
    String.raw`(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![\d.])`,
    String.raw`(?<![\w:])(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{1,4}(?![\w:])`,
    String.raw`(?<![\w:])(?:[0-9a-f]{1,4}:)*:(?::?[0-9a-f]{1,4})+(?![\w:])`,
    String.raw`(?<![\dA-Za-z.])\d{12}(?![\dA-Za-z.])`,
  ],
}

/** One pattern for everything blur covers by itself: the install's names, the words picked, and addresses by their shape. */
export function blurPattern(names: string[], words: string[], kinds: BlurKind[]): RegExp | null {
  const literal = [...new Set([...names, ...words].map((s) => s.trim()).filter((s) => s.length >= 2))].sort((a, b) => b.length - a.length).map(escape)
  // Addresses first, so a host that starts with a project's name is covered whole.
  const parts = kinds.flatMap((k) => BY_KIND[k] ?? [])
  if (literal.length) parts.push(String.raw`(?<![A-Za-z0-9])(?:${literal.join('|')})(?![A-Za-z0-9])`)
  return parts.length ? new RegExp(parts.join('|'), 'gi') : null
}

const SKIP = 'script,style,noscript,textarea,[data-blur-ui]'

/** Paints over what blur covers, and keeps doing it as the page changes. */
class Cover {
  private hl: Highlight
  private ranges = new WeakMap<Text, Range[]>()
  private picked: Range[] = []
  private re: RegExp | null = null
  private sels: string[] = []
  private sheet: HTMLStyleElement
  private observer: MutationObserver
  private titleObserver: MutationObserver
  private timer = 0

  constructor() {
    this.hl = new Highlight()
    CSS.highlights.set(HIGHLIGHT, this.hl)
    this.sheet = document.createElement('style')
    this.sheet.dataset.blurUi = ''
    document.head.append(this.sheet)
    this.observer = new MutationObserver((records) => this.changed(records))
    this.titleObserver = new MutationObserver(() => this.title())
  }

  /** Watches the page from now on; what to cover comes with `setPattern` and `setPicks`. */
  start() {
    this.observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title'] })
    this.titleObserver.observe(document.head, { subtree: true, childList: true, characterData: true })
    document.addEventListener('input', this.onInput, true)
    // A field React fills in (no input event) is looked at again here.
    this.timer = window.setInterval(() => this.fields(), 300)
  }

  /** The first pass is done: the page can be seen. */
  reveal() {
    document.documentElement.setAttribute('data-blur-ready', '')
  }

  stop() {
    this.observer.disconnect()
    this.titleObserver.disconnect()
    document.removeEventListener('input', this.onInput, true)
    window.clearInterval(this.timer)
    CSS.highlights.delete(HIGHLIGHT)
    this.sheet.remove()
  }

  /** New names or words: everything again. */
  setPattern(re: RegExp | null) {
    this.re = re
    this.all()
  }

  /** What's picked on this page, as selectors. */
  setPicks(sels: string[]) {
    this.sels = sels.filter((s) => {
      try {
        document.querySelector(s)
        return true
      } catch {
        return false
      }
    })
    // Pictures and fields inside what's picked; text is painted over with the rest.
    this.sheet.textContent = this.sels
      .map((s) => `:is(${s}) :is(img, svg image, canvas, video), :is(${s}):is(img, canvas, video) { filter: blur(8px) !important; }\n:is(${s}) :is(input, textarea), :is(${s}):is(input, textarea) { -webkit-text-security: square; }`)
      .join('\n')
    this.picks()
    this.fields()
  }

  private all() {
    this.hl.clear()
    this.ranges = new WeakMap()
    this.picked = []
    this.tree(document.body)
    this.picks()
    this.title()
    this.fields()
  }

  private changed(records: MutationRecord[]) {
    for (const r of records) {
      if (r.type === 'characterData') this.text(r.target as Text)
      else if (r.type === 'attributes') this.attribute(r.target as Element)
      else {
        for (const n of r.removedNodes) this.untree(n)
        for (const n of r.addedNodes) this.tree(n)
      }
    }
    this.picks()
  }

  private tree(root: Node) {
    if (root.nodeType === Node.TEXT_NODE) return this.text(root as Text)
    if (root.nodeType !== Node.ELEMENT_NODE) return
    const el = root as Element
    if (el.closest(SKIP)) return
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: (n) => (n.nodeType === Node.ELEMENT_NODE && (n as Element).matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    })
    this.attribute(el)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n.nodeType === Node.TEXT_NODE) this.text(n as Text, true)
      else this.attribute(n as Element)
    }
  }

  private untree(root: Node) {
    if (root.nodeType === Node.TEXT_NODE) return this.drop(root as Text)
    if (root.nodeType !== Node.ELEMENT_NODE) return
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) this.drop(n as Text)
  }

  private drop(t: Text) {
    const old = this.ranges.get(t)
    if (!old) return
    for (const r of old) this.hl.delete(r)
    this.ranges.delete(t)
  }

  private text(t: Text, checked = false) {
    this.drop(t)
    const re = this.re
    const s = t.data
    if (!re || s.length < 2 || !t.isConnected) return
    if (!checked && t.parentElement?.closest(SKIP)) return
    re.lastIndex = 0
    let found: Range[] | null = null
    for (let m = re.exec(s); m; m = re.exec(s)) {
      if (!m[0]) {
        re.lastIndex++
        continue
      }
      const r = new Range()
      r.setStart(t, m.index)
      r.setEnd(t, m.index + m[0].length)
      this.hl.add(r)
      ;(found ??= []).push(r)
    }
    if (found) this.ranges.set(t, found)
  }

  /** A tooltip the browser draws from `title` can't be painted over: its names are swapped for dots. */
  private attribute(el: Element) {
    const title = el.getAttribute('title')
    if (!title || !this.re) return
    const masked = title.replace(this.re, '•••')
    if (masked !== title) el.setAttribute('title', masked)
  }

  private picks() {
    for (const r of this.picked) this.hl.delete(r)
    this.picked = []
    for (const s of this.sels) {
      for (const el of document.querySelectorAll(s)) {
        if (el.closest('[data-blur-ui]')) continue
        const r = new Range()
        r.selectNodeContents(el)
        this.hl.add(r)
        this.picked.push(r)
      }
    }
  }

  /** The tab's title, which the browser draws outside the page. */
  private title() {
    if (!this.re) return
    const t = document.title
    const masked = t.replace(this.re, '•••')
    if (masked !== t) document.title = masked
  }

  private onInput = (e: Event) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) this.field(e.target)
  }

  private fields() {
    for (const el of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')) this.field(el)
  }

  /** A field's text isn't in the page's text: one holding a name is covered whole. */
  private field(el: HTMLInputElement | HTMLTextAreaElement) {
    if (el.closest('[data-blur-ui]') || (el instanceof HTMLInputElement && /^(checkbox|radio|range|color|file|hidden|button|submit)$/.test(el.type))) return
    let hide = false
    if (this.re && el.value) {
      this.re.lastIndex = 0
      hide = this.re.test(el.value)
    }
    if (hide !== el.hasAttribute('data-blur-hide')) el.toggleAttribute('data-blur-hide', hide)
  }
}

/** The page's route as picks are kept by (`/_app/projects/$project/logs`). */
function useRoute(): string {
  return useRouterState({ select: (s) => s.matches.at(-1)?.routeId ?? '' })
}

/** The selectors picked for the page that's open, and for every page. */
export function selectorsFor(picks: Pick[], route: string): string[] {
  return picks.filter((p) => p.route === '*' || p.route === route).map((p) => p.sel)
}

/**
 * The styles blur paints with, and what's hidden until its first pass. Rendered
 * by the server ahead of the page, so nothing real is drawn before it.
 */
export function BlurStyles({ view }: { view: ViewMode }) {
  const css = [
    'html:not([data-blur-ready]) body { visibility: hidden; }',
    `:root { --blur-opacity: ${view.opacity}%; --blur-ink: color-mix(in oklch, var(--foreground) var(--blur-opacity), transparent); --blur-mark: color-mix(in oklch, var(--signal) var(--blur-opacity), transparent); }`,
    `::highlight(${HIGHLIGHT}) { ${BLUR_PAINT[view.style]} }`,
    `[data-blur-hide] { ${BLUR_FIELD[view.style]} }`,
    view.kinds.includes('p') && 'img[src*="/api/icon/"] { filter: blur(6px); } img[src*="/api/preview/"] { filter: blur(18px); }',
    view.kinds.includes('u') && '[data-slot="avatar-image"] { filter: blur(5px); }',
  ]
    .filter(Boolean)
    .join('\n')
  return <style data-blur-ui="">{css}</style>
}

/** How each style paints over text, in the colour `--blur-ink` or `--blur-mark` (the opacity chosen). */
export const BLUR_PAINT: Record<BlurStyle, string> = {
  bar: 'color: transparent; background-color: var(--blur-ink);',
  blur: 'color: transparent; text-shadow: 0 0 0.8em var(--blur-ink), 0 0 0.8em var(--blur-ink);',
  marker: 'color: transparent; background-color: var(--blur-mark);',
}

/** And over a field's text, which highlights can't reach. */
const BLUR_FIELD: Record<BlurStyle, string> = {
  bar: '-webkit-text-security: square; color: var(--blur-ink) !important;',
  blur: 'color: transparent !important; text-shadow: 0 0 0.8em var(--blur-ink), 0 0 0.8em var(--blur-ink);',
  marker: '-webkit-text-security: square; color: var(--blur-mark) !important;',
}

/** A new opacity, at once on this page; saved with the rest by the caller. */
export function previewOpacity(o: number) {
  document.documentElement.style.setProperty('--blur-opacity', `${o}%`)
}

/** Blur at work on every page while it's on: what's covered follows the page, the picks and the names. */
export function BlurLayer({ view, names: initial }: { view: ViewMode; names: { v: string; k: string }[] }) {
  const picks = usePicks()
  const route = useRoute()
  const cover = useRef<Cover | null>(null)
  const kinds = view.kinds.join('')
  // New projects and people, once a minute.
  const { data } = useQuery({
    queryKey: ['blur-names', kinds],
    queryFn: () => fetchBlurNames({ data: { kinds } }),
    initialData: { names: initial },
    refetchInterval: 60_000,
    staleTime: 60_000,
  })
  const names = data.names
  const pattern = blurPattern(
    names.map((n) => n.v),
    picks.words,
    view.kinds,
  )
  const key = pattern?.source ?? ''

  // Before the browser paints: the page is hidden until this has run.
  useLayoutEffect(() => {
    if (typeof CSS === 'undefined' || !('highlights' in CSS)) {
      // No highlights in this browser: blur can't cover text, so the page says so instead of showing it.
      document.documentElement.setAttribute('data-blur-ready', '')
      document.body.innerHTML = '<p style="font: 14px system-ui; padding: 24px">Blur needs a browser that can paint over text (Chrome 105+, Safari 17.2+, Firefox 140+). Turn it off from another browser, or clear this site’s cookie.</p>'
      return
    }
    const c = new Cover()
    cover.current = c
    c.start()
    return () => {
      c.stop()
      cover.current = null
      document.documentElement.removeAttribute('data-blur-ready')
    }
  }, [])

  useLayoutEffect(() => {
    cover.current?.setPattern(pattern)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const sels = selectorsFor(picks.picks, route)
  const selsKey = sels.join('\n')
  useLayoutEffect(() => {
    cover.current?.setPicks(sels)
    cover.current?.reveal()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selsKey])

  const [picking, setPicking] = useState(false)
  useEffect(() => {
    const on = () => setPicking(true)
    window.addEventListener(PICK_EVENT, on)
    return () => window.removeEventListener(PICK_EVENT, on)
  }, [])
  const done = useCallback(() => setPicking(false), [])

  return picking ? createPortal(<Picker onDone={done} />, document.body) : null
}

const PICK_EVENT = 'forkrail-blur-pick'

/** Starts pick mode on the page that's open (the tag's button, ⌘K). */
export function startPicking() {
  window.dispatchEvent(new Event(PICK_EVENT))
}

/* picking */

/** Where a pick is anchored: the page, or one of the things over or beside it. */
const ANCHORS: [string, string][] = [
  ['#app-main', '#app-main'],
  ['[data-slot="sidebar"]', '[data-slot="sidebar"]'],
  ['[role="dialog"]', '[role="dialog"]'],
  ['[data-radix-popper-content-wrapper]', '[data-radix-popper-content-wrapper]'],
]

const LIST_ITEM = /^(tr|li)$/i
const quote = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ')}"`

function sameLooking(a: Element, b: Element) {
  return a.tagName === b.tagName && a.getAttribute('data-slot') === b.getAttribute('data-slot') && (a.getAttribute('class') ?? '') === (b.getAttribute('class') ?? '')
}

/** One step of a selector: the tag, its data-slot, and what tells it from its siblings. */
function step(el: Element, general: boolean): string {
  const tag = el.tagName.toLowerCase()
  const slot = el.getAttribute('data-slot')
  let s = CSS.escape(tag) + (slot ? `[data-slot=${quote(slot)}]` : '')
  if (general) return s
  const parent = el.parentElement
  if (!parent) return s
  const same = [...parent.children].filter((c) => c.tagName === el.tagName && c.getAttribute('data-slot') === slot)
  if (same.length < 2) return s
  // By its class when that's its own, which survives a banner appearing above it; else by its place.
  const cls = el.getAttribute('class')
  if (cls && same.filter((c) => c.getAttribute('class') === cls).length === 1) return `${s}[class=${quote(cls)}]`
  s += `:nth-of-type(${[...parent.children].filter((c) => c.tagName === el.tagName).indexOf(el) + 1})`
  return s
}

/**
 * A selector for `el` and, with `similar`, everything like it: the same place
 * in each row of its table, each card of its grid, each item of its list.
 */
export function selectorFor(el: Element, similar: boolean): { sel: string; global: boolean } | null {
  const anchor = ANCHORS.find(([sel]) => el.closest(sel))
  const top = anchor ? el.closest(anchor[0])! : document.body
  if (el === top) return null
  const path: Element[] = []
  for (let n: Element | null = el; n && n !== top; n = n.parentElement) path.push(n)
  let level = -1
  if (similar) {
    // The nearest row or list item; else the nearest of several siblings that look the same.
    level = path.findIndex((n) => LIST_ITEM.test(n.tagName) || /^(row|listitem|option|gridcell)$/.test(n.getAttribute('role') ?? ''))
    if (level < 0) level = path.findIndex((n) => n.parentElement && [...n.parentElement.children].filter((c) => c !== n && sameLooking(c, n)).length >= 2)
  }
  const steps = path.map((n, i) => step(n, i === level)).reverse()
  return { sel: `${anchor ? anchor[1] : 'body'} > ${steps.join(' > ')}`, global: !anchor || anchor[0] !== '#app-main' }
}

type Outline = { x: number; y: number; w: number; h: number }
const box = (el: Element): Outline => {
  const r = el.getBoundingClientRect()
  return { x: r.left, y: r.top, w: r.width, h: r.height }
}

/**
 * Pick mode: hovering outlines what a click would hide, with everything like it;
 * a click hides it, Shift-click hides only that one, a click on something
 * hidden shows it again, and text selected is hidden wherever it appears.
 */
export function Picker({ onDone }: { onDone: () => void }) {
  const route = useRoute()
  const picks = usePicks()
  const [hover, setHover] = useState<{ target: Outline; similar: Outline[]; hidden: boolean; count: number } | null>(null)
  const last = useRef<{ el: Element; shift: boolean } | null>(null)
  const history = useRef<Picks[]>([])

  useEffect(() => {
    const ui = (t: EventTarget | null) => t instanceof Element && !!t.closest('[data-blur-ui]')
    const current = () => selectorsFor(readPicks().picks, route)
    const hiddenBy = (el: Element) => readPicks().picks.find((p) => (p.route === '*' || p.route === route) && safeClosest(el, p.sel))
    const show = (el: Element | null, shift: boolean) => {
      if (!el || ui(el) || el === document.body || el === document.documentElement) return setHover(null)
      last.current = { el, shift }
      const by = hiddenBy(el)
      if (by) {
        const all = [...document.querySelectorAll(by.sel)]
        return setHover({ target: box(el), similar: all.slice(0, 200).map(box), hidden: true, count: all.length })
      }
      const s = selectorFor(el, !shift)
      if (!s) return setHover(null)
      const all = [...document.querySelectorAll(s.sel)]
      setHover({ target: box(el), similar: all.filter((x) => x !== el).slice(0, 200).map(box), hidden: false, count: all.length })
    }
    let selecting = false
    const stop = (e: Event) => {
      if (ui(e.target)) return
      e.stopPropagation()
    }
    const onMove = (e: PointerEvent) => {
      if (ui(e.target)) return setHover(null)
      show(e.target as Element, e.shiftKey)
    }
    const onDown = (e: Event) => {
      if (ui(e.target)) return
      e.stopPropagation()
      selecting = false
    }
    const onUp = (e: MouseEvent) => {
      if (ui(e.target)) return
      e.stopPropagation()
      const text = selectedWords()
      if (text.length >= 2 && text.length <= 200 && !text.includes('\n')) {
        selecting = true
        const p = readPicks()
        if (!p.words.includes(text)) {
          history.current.push(p)
          writePicks({ ...p, words: [...p.words, text] })
        }
        window.getSelection()?.removeAllRanges()
      }
    }
    const onClick = (e: MouseEvent) => {
      if (ui(e.target)) return
      e.preventDefault()
      e.stopPropagation()
      if (selecting) {
        selecting = false
        return
      }
      const el = e.target as Element
      const p = readPicks()
      const by = hiddenBy(el)
      if (by) {
        history.current.push(p)
        writePicks({ ...p, picks: p.picks.filter((x) => x !== by) })
      } else {
        const s = selectorFor(el, !e.shiftKey)
        if (!s || current().includes(s.sel)) return
        history.current.push(p)
        writePicks({ ...p, picks: [...p.picks, { route: s.global ? '*' : route, sel: s.sel }] })
      }
      requestAnimationFrame(() => show(el, e.shiftKey))
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onDone()
      } else if (e.key === 'Shift' && last.current) show(last.current.el, e.type === 'keydown')
    }
    const onScroll = () => last.current && show(last.current.el, last.current.shift)
    const opts = { capture: true }
    window.addEventListener('pointermove', onMove, opts)
    for (const t of ['pointerdown', 'mousedown', 'touchstart']) window.addEventListener(t, onDown, opts)
    window.addEventListener('pointerup', stop, opts)
    window.addEventListener('mouseup', onUp, opts)
    window.addEventListener('click', onClick, opts)
    window.addEventListener('auxclick', onClick, opts)
    window.addEventListener('dblclick', stop, opts)
    window.addEventListener('contextmenu', stop, opts)
    window.addEventListener('keydown', onKey, opts)
    window.addEventListener('keyup', onKey, opts)
    window.addEventListener('scroll', onScroll, opts)
    document.documentElement.style.cursor = 'crosshair'
    return () => {
      window.removeEventListener('pointermove', onMove, opts)
      for (const t of ['pointerdown', 'mousedown', 'touchstart']) window.removeEventListener(t, onDown, opts)
      window.removeEventListener('pointerup', stop, opts)
      window.removeEventListener('mouseup', onUp, opts)
      window.removeEventListener('click', onClick, opts)
      window.removeEventListener('auxclick', onClick, opts)
      window.removeEventListener('dblclick', stop, opts)
      window.removeEventListener('contextmenu', stop, opts)
      window.removeEventListener('keydown', onKey, opts)
      window.removeEventListener('keyup', onKey, opts)
      window.removeEventListener('scroll', onScroll, opts)
      document.documentElement.style.cursor = ''
    }
  }, [route, onDone])

  const undo = () => {
    const prev = history.current.pop()
    if (prev) writePicks(prev)
  }
  const count = picks.picks.length + picks.words.length

  return (
    <div data-blur-ui="" data-capture-ignore="" className="pointer-events-none fixed inset-0 z-[100]">
      {hover && (
        <>
          {hover.similar.map((o, i) => (
            <div key={i} className="absolute border border-dashed border-signal" style={{ left: o.x - 2, top: o.y - 2, width: o.w + 4, height: o.h + 4, borderRadius: 3 }} />
          ))}
          <div className="absolute border-2 border-signal bg-signal-soft" style={{ left: hover.target.x - 2, top: hover.target.y - 2, width: hover.target.w + 4, height: hover.target.h + 4, borderRadius: 3 }} />
          <div
            className="absolute bg-signal px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-signal-foreground"
            style={{ left: Math.max(4, hover.target.x - 2), top: hover.target.y > 28 ? hover.target.y - 24 : hover.target.y + hover.target.h + 4, borderRadius: 3 }}
          >
            {hover.hidden ? (hover.count > 1 ? `Click to show these ${hover.count} again` : 'Click to show it again') : hover.count > 1 ? `Click to hide this and ${hover.count - 1} like it` : 'Click to hide this'}
          </div>
        </>
      )}
      <div className="pointer-events-auto absolute top-3 left-1/2 flex w-[min(640px,calc(100vw-32px))] -translate-x-1/2 items-center gap-3 border bg-popover px-3 py-2 text-popover-foreground shadow-lg" style={{ borderRadius: 4 }}>
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Pick what to hide.</span> A click hides it and everything like it; Shift-click only that one. Click something hidden to show it. Select text to hide it everywhere.
        </p>
        <Button size="sm" variant="ghost" onClick={undo} disabled={!history.current.length} aria-label="Undo">
          <Undo2 />
        </Button>
        <Button size="sm" onClick={onDone}>
          Done{count ? ` · ${count}` : ''}
        </Button>
      </div>
    </div>
  )
}

/** The text selected, widened to whole words: names are found as whole words, so half of one would match nothing. */
function selectedWords(): string {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) return ''
  const r = sel.getRangeAt(0).cloneRange()
  const word = /[A-Za-z0-9_-]/
  if (r.startContainer.nodeType === Node.TEXT_NODE) {
    const t = (r.startContainer as Text).data
    let i = r.startOffset
    while (i > 0 && word.test(t[i - 1])) i--
    r.setStart(r.startContainer, i)
  }
  if (r.endContainer.nodeType === Node.TEXT_NODE) {
    const t = (r.endContainer as Text).data
    let i = r.endOffset
    while (i < t.length && word.test(t[i])) i++
    r.setEnd(r.endContainer, i)
  }
  return r.toString().trim()
}

function safeClosest(el: Element, sel: string): boolean {
  try {
    return !!el.closest(sel)
  } catch {
    return false
  }
}
