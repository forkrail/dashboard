import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useRouterState } from '@tanstack/react-router'
import { AppWindow, Camera, Copy, Download, GalleryVertical, Pipette, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'

import { readView, type BlurStyle } from '#/lib/view-mode'
import { cn } from '#/lib/utils'
import { BLUR_PAINT, HIGHLIGHT } from './blur'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from './ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'

/*
 * Screenshots (the camera in the demo tag, or ⌘K): the page is drawn again
 * from its DOM at two or three times its size, either what's in the window or
 * the whole page, and opens in a small editor that frames it (background,
 * padding, corners, border, shadow, a window bar) before it's copied or saved.
 * What blur covers is painted with highlights the copy can't carry, so each
 * covered piece of text is wrapped in a span painted the same way in the copy;
 * the page itself is never changed. The demo tag, toasts, tooltips and menus
 * are left out.
 */

export type ShotKind = 'visible' | 'full'

const EVENT = 'forkrail-screenshot'

/** Takes a screenshot of the page that's open and opens the editor with it. */
export function takeScreenshot(kind: ShotKind) {
  window.dispatchEvent(new CustomEvent<ShotKind>(EVENT, { detail: kind }))
}

/* taking it */

type Shot = {
  canvas: HTMLCanvasElement
  kind: ShotKind
  /** In CSS pixels; the canvas is `scale` times that. */
  width: number
  height: number
  scale: number
  /** The page's own background, under the picture's rounded corners. */
  bg: string
  title: string
  name: string
}

const LEAVE_OUT = [
  '[data-capture-ignore]',
  '[data-sonner-toaster]',
  '[data-radix-popper-content-wrapper]',
  'iframe',
  '[role="dialog"][data-state="closed"]',
  '[data-slot$="overlay"][data-state="closed"]',
].join(', ')

/** About 9000 × 9000: past that the picture is taken at a smaller scale. */
const MAX_PIXELS = 80_000_000

/** Every piece of text blur covers on the page, with where in it. */
function coveredText(): Map<Text, [number, number][]> {
  const out = new Map<Text, [number, number][]>()
  const hl = typeof CSS !== 'undefined' && 'highlights' in CSS ? CSS.highlights.get(HIGHLIGHT) : undefined
  if (!hl) return out
  const add = (t: Text, a: number, b: number) => {
    if (b <= a) return
    const l = out.get(t)
    if (l) l.push([a, b])
    else out.set(t, [[a, b]])
  }
  hl.forEach((r) => {
    if (!(r instanceof Range) || r.collapsed) return
    const { startContainer: sc, endContainer: ec } = r
    if (sc === ec && sc.nodeType === Node.TEXT_NODE) return add(sc as Text, r.startOffset, r.endOffset)
    // Something picked: every piece of text in it.
    const walk = document.createTreeWalker(r.commonAncestorContainer, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!r.intersectsNode(n)) continue
      const t = n as Text
      add(t, t === sc ? r.startOffset : 0, t === ec ? r.endOffset : t.length)
    }
  })
  for (const [t, l] of out) {
    l.sort((a, b) => a[0] - b[0])
    const merged: [number, number][] = []
    for (const [a, b] of l) {
      const last = merged.at(-1)
      if (last && a <= last[1]) last[1] = Math.max(last[1], b)
      else merged.push([a, b])
    }
    out.set(t, merged)
  }
  return out
}

/** Blur's paint as an inline style, its colour worked out (the copy has none of the page's variables). */
function coverPaint(style: BlurStyle): string {
  const probe = document.createElement('i')
  probe.style.color = style === 'marker' ? 'var(--blur-mark)' : 'var(--blur-ink)'
  document.documentElement.append(probe)
  const colour = getComputedStyle(probe).color
  probe.remove()
  // The copy sets a text fill colour on every element, which would paint the letters over `color: transparent`.
  return `${BLUR_PAINT[style].replace(/var\(--blur-(?:ink|mark)\)/g, colour)} -webkit-text-fill-color: transparent; -webkit-box-decoration-break: clone; box-decoration-break: clone;`
}

/** A copied piece of text, with what's covered in it wrapped and painted. */
function split(t: Text, covered: [number, number][], paint: string): DocumentFragment {
  const doc = t.ownerDocument
  const out = doc.createDocumentFragment()
  const s = t.data
  let at = 0
  for (const [a, b] of covered) {
    if (a > at) out.append(s.slice(at, a))
    const span = doc.createElement('span')
    span.setAttribute('style', paint)
    span.textContent = s.slice(a, b)
    out.append(span)
    at = b
  }
  if (at < s.length) out.append(s.slice(at))
  return out
}

/** Moves a copied element by (x, y), on top of any transform it has. */
function shift(el: HTMLElement | SVGElement, x: number, y: number) {
  if (!x && !y) return
  const own = new DOMMatrix(el.style.transform && el.style.transform !== 'none' ? el.style.transform : undefined)
  el.style.setProperty('transform', new DOMMatrix().translateSelf(x, y).multiplySelf(own).toString(), 'important')
}

const SEE_THROUGH = /^transparent$|^rgba\(0, 0, 0, 0\)$|\/\s*0?\.\d+\s*\)$|,\s*0?\.\d+\)$/

/** The first background behind an element that can't be seen through. */
function solidBehind(el: Element | null): string {
  for (let e = el; e; e = e.parentElement) {
    const c = getComputedStyle(e).backgroundColor
    if (c && !SEE_THROUGH.test(c)) return c
  }
  return 'white'
}

/** How far `position: sticky` has moved an element from where it sits in the page. */
function stuckBy(el: HTMLElement): [number, number] {
  const now = el.getBoundingClientRect()
  const inline = el.style.position
  el.style.position = 'static'
  const flat = el.getBoundingClientRect()
  el.style.position = inline
  return [now.left - flat.left, now.top - flat.top]
}

async function capture(kind: ShotKind, route: string): Promise<Shot> {
  const body = document.body
  const html = document.documentElement
  const full = kind === 'full'
  const width = html.clientWidth
  const vh = window.innerHeight
  // The dashboard scrolls inside its panel (#app-main); on a phone the page itself scrolls.
  const main = document.getElementById('app-main')
  const extra = full && main && /auto|scroll/.test(getComputedStyle(main).overflowY) ? Math.max(0, main.scrollHeight - main.clientHeight) : 0
  const height = full ? Math.max(vh + extra, html.scrollHeight) : vh
  const scale = Math.max(1, Math.min(3, Math.max(2, window.devicePixelRatio || 1), Math.sqrt(MAX_PIXELS / (width * height))))

  // For the full page the panel, what holds it and the sidebar grow by what was scrolled out of sight.
  const grow = new Set<Element>()
  if (extra && main) {
    for (let el: Element | null = main; el && el !== body; el = el.parentElement) grow.add(el)
    for (const el of document.querySelectorAll('[data-slot="sidebar-container"], [data-slot="sidebar-inner"], [data-slot="sidebar-content"]')) grow.add(el)
  }
  const scrolled = (el: Element): [number, number] => {
    if (el === body) return full ? [0, 0] : [window.scrollX, window.scrollY]
    if (grow.has(el)) return [0, 0]
    return [el.scrollLeft, el.scrollTop]
  }

  const covered = coveredText()
  const paint = covered.size ? coverPaint(readView().style) : ''

  // The library copies the page one node at a time, asking `filter` first and calling
  // `onCloneEachNode` once a node's children are copied; that pairs each copy with its original.
  const open: Element[] = []
  const children = new Map<Node, Node[]>()

  const fix = (orig: Element, copy: HTMLElement) => {
    const from = children.get(orig) ?? []
    children.delete(orig)
    const to = Array.from(copy.childNodes)
    if (to.length === from.length) {
      const [sx, sy] = scrolled(orig)
      from.forEach((o, i) => {
        const c = to[i]
        if (o.nodeType === Node.TEXT_NODE) {
          const where = covered.get(o as Text)
          if (where && c.nodeType === Node.TEXT_NODE) copy.replaceChild(split(c as Text, where, paint), c)
        } else if ((sx || sy) && o instanceof Element && (c instanceof HTMLElement || c instanceof SVGElement) && getComputedStyle(o).position !== 'fixed') {
          // What's scrolled is drawn where it is now.
          shift(c, -sx, -sy)
        }
      })
    }
    const style = getComputedStyle(orig)
    if (grow.has(orig)) {
      copy.style.setProperty('height', `${orig.getBoundingClientRect().height + extra}px`, 'important')
      copy.style.setProperty('min-height', '0', 'important')
      copy.style.setProperty('max-height', 'none', 'important')
    }
    if (orig === main) copy.style.setProperty('overflow', full ? 'visible' : 'hidden', 'important')
    if (!full && style.position === 'sticky' && orig instanceof HTMLElement) {
      const [x, y] = stuckBy(orig)
      shift(copy, x, y)
    }
    // A frosted bar (the top bar) is drawn solid: the copy can't blur what's behind it.
    if (style.backdropFilter && style.backdropFilter !== 'none' && SEE_THROUGH.test(style.backgroundColor)) {
      copy.style.setProperty('background-color', solidBehind(orig.parentElement), 'important')
    }
  }

  // Loaded on the first screenshot, not with every page.
  const { domToCanvas } = await import('modern-screenshot')
  const canvas = await domToCanvas(body, {
    width,
    height,
    scale,
    backgroundColor: solidBehind(body),
    filter: (n) => {
      if (n instanceof Element && n.matches(LEAVE_OUT)) return false
      const parent = open.at(-1) ?? body
      const list = children.get(parent)
      if (list) list.push(n)
      else children.set(parent, [n])
      if (n.nodeType === Node.ELEMENT_NODE) open.push(n as Element)
      return true
    },
    onCloneEachNode: (copy) => {
      if (copy.nodeType !== Node.ELEMENT_NODE) return
      fix(open.pop() ?? body, copy as HTMLElement)
    },
  })
  return { canvas, kind, width, height, scale: canvas.width / width, bg: solidBehind(main ?? body), title: document.title, name: fileName(route) }
}

/** `forkrail-logs-2026-11-29-1215.png`: the kind of page, never a name from it. */
function fileName(route: string): string {
  const parts = route.split('/').filter((p) => p && p !== '_app')
  const last = parts.at(-1)
  const page = !last ? 'projects' : last.startsWith('$') ? last.slice(1) : last
  const d = new Date()
  const two = (n: number) => String(n).padStart(2, '0')
  return `forkrail-${page.replace(/[^a-z0-9-]/gi, '') || 'page'}-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}.png`
}

/** Lets a menu or dialog that's closing finish first. */
async function settle() {
  const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)))
  await frame()
  await frame()
  const until = performance.now() + 600
  while (document.querySelector('[role="dialog"][data-state="closed"], [role="menu"][data-state="closed"]') && performance.now() < until) await frame()
}

/* framing it */

type Frame = {
  /** A backdrop's key, or `color` (one colour), `blend` (two colours), `shade` (shades of one colour) or `none`. */
  bg: string
  color: string
  color2: string
  shade: string
  /** Which way straight gradients run, in degrees as in CSS (90 runs left to right). */
  angle: number
  pad: number
  radius: number
  border: 'none' | 'light' | 'dark' | 'color'
  borderColor: string
  borderWidth: number
  shadow: 'none' | 'soft' | 'strong'
  window: 'none' | 'light' | 'dark'
  ratio: 'auto' | '16:9' | '4:3' | '1:1'
  size: 'hi' | 'lo'
}

const FRAME_KEY = 'forkrail-shot-frame'
const FRAME: Frame = {
  bg: 'terrain',
  color: '#1f5a3f',
  color2: '#c6f24e',
  shade: '#1d5a3e',
  angle: 135,
  pad: 64,
  radius: 10,
  border: 'light',
  borderColor: '#c6f24e',
  borderWidth: 1,
  shadow: 'soft',
  window: 'none',
  ratio: 'auto',
  size: 'hi',
}

/** A straight gradient, with lines drawn over it or not. */
type Gradient = { key: string; label: string; stops: string[]; lines?: 'contours' | 'grid'; ink?: string }
/** Soft blobs of colour on a base: x and y from 0 to 1. */
type Mesh = { key: string; label: string; base: string; blobs: [number, number, string][] }

const GRADIENTS: Gradient[] = [
  { key: 'terrain', label: 'Terrain', stops: ['#0b281e', '#123b2c', '#1d5a3e'], lines: 'contours', ink: 'rgba(198, 242, 78, 0.16)' },
  { key: 'forest', label: 'Forest', stops: ['#c6f24e', '#2f8f5b', '#0b281e'] },
  { key: 'lime', label: 'Lime', stops: ['#eaf99c', '#bde55a', '#82c23c'] },
  { key: 'lagoon', label: 'Lagoon', stops: ['#e3fc9a', '#56d6a6', '#0f8c7e'] },
  { key: 'ocean', label: 'Ocean', stops: ['#0d2a38', '#0f5d77', '#38a3b6'] },
  { key: 'dusk', label: 'Dusk', stops: ['#2a1c38', '#7a2e52', '#f08a4b'] },
  { key: 'sunset', label: 'Sunset', stops: ['#ffd27a', '#ff8a5b', '#e8466b'] },
  { key: 'ember', label: 'Ember', stops: ['#ffb36b', '#f2683c', '#c3341e'] },
  { key: 'citrus', label: 'Citrus', stops: ['#fff6b7', '#f6d365', '#fda085'] },
  { key: 'peach', label: 'Peach', stops: ['#ffeedd', '#ffc3a0', '#ff9a8b'] },
  { key: 'clay', label: 'Clay', stops: ['#f8dccd', '#e8a68d', '#c4705a'] },
  { key: 'sand', label: 'Sand', stops: ['#f7f0e2', '#e9d9b9', '#d2b789'] },
  { key: 'paper', label: 'Paper', stops: ['#fbfbf8', '#efefe9'], lines: 'grid', ink: 'rgba(0, 0, 0, 0.06)' },
  { key: 'steel', label: 'Steel', stops: ['#eef0f2', '#aab3bc', '#5d6873'] },
  { key: 'graphite', label: 'Graphite', stops: ['#3c3f43', '#1e2023', '#121315'], lines: 'grid', ink: 'rgba(255, 255, 255, 0.05)' },
  { key: 'night', label: 'Night', stops: ['#0c0d0e', '#0c0d0e'] },
]

const MESHES: Mesh[] = [
  { key: 'mesh-pine', label: 'Pine', base: '#0e3326', blobs: [[0.08, 0.1, '#c6f24e'], [0.92, 0.18, '#2fb38a'], [0.2, 0.95, '#145c43'], [0.88, 0.9, '#7fd36b']] },
  { key: 'mesh-aurora', label: 'Aurora', base: '#08161b', blobs: [[0.1, 0.2, '#3ee6a8'], [0.62, 0.04, '#4fa8ff'], [0.96, 0.62, '#c77dff'], [0.3, 0.98, '#1d6a4a']] },
  { key: 'mesh-sea', label: 'Sea', base: '#cdeff0', blobs: [[0.1, 0.1, '#8be0d2'], [0.9, 0.12, '#a8c8ff'], [0.12, 0.9, '#d9f99d'], [0.9, 0.9, '#5fc3e4']] },
  { key: 'mesh-candy', label: 'Candy', base: '#ffd1e8', blobs: [[0.1, 0.15, '#ff9ecb'], [0.9, 0.1, '#ffd86b'], [0.15, 0.9, '#ff8f6b'], [0.85, 0.85, '#b7f3a8']] },
  { key: 'mesh-peach', label: 'Peach', base: '#ffd9c2', blobs: [[0.05, 0.1, '#ffb199'], [0.95, 0.05, '#ffe29f'], [0.1, 0.95, '#ff8fa3'], [0.9, 0.9, '#ffc78f']] },
  { key: 'mesh-ember', label: 'Ember', base: '#2a0f0a', blobs: [[0.15, 0.1, '#ff7a3d'], [0.9, 0.2, '#c3341e'], [0.1, 0.9, '#ffb36b'], [0.85, 0.92, '#7a1d12']] },
  { key: 'mesh-dune', label: 'Dune', base: '#f3e6cf', blobs: [[0.1, 0.1, '#fff4dc'], [0.9, 0.1, '#e9c79b'], [0.1, 0.9, '#d8b27e'], [0.9, 0.9, '#f6dcb5']] },
  { key: 'mesh-night', label: 'Night', base: '#0b0c0e', blobs: [[0.1, 0.1, '#23343b'], [0.9, 0.2, '#33243b'], [0.2, 0.9, '#163325'], [0.9, 0.9, '#3a2f1d']] },
]

/** The colours offered for shades; any other comes from the picker. */
const SHADE_BASES = [
  ['#1d5a3e', 'Pine'],
  ['#5b8f1f', 'Moss'],
  ['#0f6e7a', 'Teal'],
  ['#2f5f9a', 'Blue'],
  ['#6d4a9c', 'Violet'],
  ['#b8436d', 'Rose'],
  ['#c3341e', 'Red'],
  ['#d08a1e', 'Amber'],
  ['#8a6a4a', 'Earth'],
  ['#4b5563', 'Slate'],
] as const

const HEX = /^#[0-9a-f]{6}$/i

/** Light to dark shades of one colour. */
function shadesOf(hex: string): string[] {
  const n = parseInt(hex.slice(1), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  let h = 0
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  const hue = Math.round(h * 60 + 360) % 360
  const sat = Math.round(s * 100)
  const at = (light: number) => `hsl(${hue}, ${sat}%, ${Math.round(Math.min(96, Math.max(4, light)))}%)`
  const L = l * 100
  return [at(L + 32), at(L + 12), at(L), at(L - 16)]
}

/** The stops of a straight-gradient background, or null for a mesh, one colour or none. */
function gradientOf(f: Frame): Gradient | null {
  if (f.bg === 'blend') return { key: 'blend', label: 'Two colours', stops: [f.color, f.color2] }
  if (f.bg === 'shade') return { key: 'shade', label: 'Shades', stops: shadesOf(f.shade) }
  return GRADIENTS.find((x) => x.key === f.bg) ?? null
}

/** The same background in CSS, for the swatches. */
function cssLinear(stops: string[], angle: number) {
  return `linear-gradient(${angle}deg, ${stops.join(', ')})`
}
function cssMesh(m: Mesh) {
  return [...m.blobs.map(([x, y, c]) => `radial-gradient(circle at ${x * 100}% ${y * 100}%, ${c} 0, ${c}00 72%)`), m.base].join(', ')
}

const RATIOS: Record<Frame['ratio'], number> = { auto: 0, '16:9': 16 / 9, '4:3': 4 / 3, '1:1': 1 }
const SHADOWS: Record<Frame['shadow'], { color: string; blur: number; y: number } | null> = {
  none: null,
  soft: { color: 'rgba(0, 0, 0, 0.28)', blur: 48, y: 18 },
  strong: { color: 'rgba(0, 0, 0, 0.5)', blur: 90, y: 32 },
}
const BORDERS = { light: 'rgba(255, 255, 255, 0.24)', dark: 'rgba(0, 0, 0, 0.24)' }
const BAR = 34

function readFrame(): Frame {
  try {
    const raw = localStorage.getItem(FRAME_KEY)
    const saved = raw ? (JSON.parse(raw) as Partial<Frame>) : {}
    const f = { ...FRAME, ...saved }
    const known = f.bg === 'none' || f.bg === 'color' || f.bg === 'blend' || f.bg === 'shade' || GRADIENTS.some((g) => g.key === f.bg) || MESHES.some((m) => m.key === f.bg)
    return {
      ...f,
      bg: known ? f.bg : FRAME.bg,
      angle: clamp(Number(f.angle), 0, 360, FRAME.angle),
      pad: clamp(Number(f.pad), 0, 160, FRAME.pad),
      radius: clamp(Number(f.radius), 0, 40, FRAME.radius),
      borderWidth: clamp(Number(f.borderWidth), 1, 12, FRAME.borderWidth),
      color: HEX.test(f.color) ? f.color : FRAME.color,
      color2: HEX.test(f.color2) ? f.color2 : FRAME.color2,
      shade: HEX.test(f.shade) ? f.shade : FRAME.shade,
      borderColor: HEX.test(f.borderColor) ? f.borderColor : FRAME.borderColor,
    }
  } catch {
    return FRAME
  }
}

const clamp = (n: number, lo: number, hi: number, fallback: number) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback)

function useFrame(): [Frame, (f: Frame) => void] {
  const [f, setF] = useState(readFrame)
  const set = (next: Frame) => {
    setF(next)
    try {
      localStorage.setItem(FRAME_KEY, JSON.stringify(next))
    } catch {
      /* storage off: kept until the editor closes */
    }
  }
  return [f, set]
}

/** The framed picture's size in CSS pixels, and where the screenshot sits in it. */
function layout(shot: Shot, f: Frame) {
  const bw = f.border === 'none' ? 0 : f.borderWidth
  const boxW = shot.width + bw * 2
  const boxH = shot.height + (f.window === 'none' ? 0 : BAR) + bw * 2
  let W = boxW + f.pad * 2
  let H = boxH + f.pad * 2
  const r = RATIOS[f.ratio]
  if (r) {
    if (W / H < r) W = H * r
    else H = W / r
  }
  return { W: Math.round(W), H: Math.round(H), boxW, boxH, bw }
}

/** A gradient that runs at `angle` degrees across the whole W × H, the way CSS draws one. */
function linear(ctx: CanvasRenderingContext2D, W: number, H: number, angle: number, stops: string[]) {
  const a = (angle * Math.PI) / 180
  const dx = Math.sin(a)
  const dy = -Math.cos(a)
  const half = Math.abs((W / 2) * dx) + Math.abs((H / 2) * dy)
  const g = ctx.createLinearGradient(W / 2 - dx * half, H / 2 - dy * half, W / 2 + dx * half, H / 2 + dy * half)
  stops.forEach((c, i) => g.addColorStop(i / Math.max(1, stops.length - 1), c))
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
}

function mesh(ctx: CanvasRenderingContext2D, W: number, H: number, m: Mesh) {
  ctx.fillStyle = m.base
  ctx.fillRect(0, 0, W, H)
  const r = Math.hypot(W, H) * 0.62
  for (const [x, y, c] of m.blobs) {
    // Faded to the same colour at no opacity, so the edge doesn't turn grey.
    const g = ctx.createRadialGradient(x * W, y * H, 0, x * W, y * H, r)
    g.addColorStop(0, c)
    g.addColorStop(0.45, `${c}99`)
    g.addColorStop(1, `${c}00`)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
  }
}

function paintBackground(ctx: CanvasRenderingContext2D, W: number, H: number, f: Frame) {
  if (f.bg === 'none') return
  if (f.bg === 'color') {
    ctx.fillStyle = f.color
    ctx.fillRect(0, 0, W, H)
    return
  }
  const m = MESHES.find((x) => x.key === f.bg)
  if (m) return mesh(ctx, W, H, m)
  const b = gradientOf(f) ?? GRADIENTS[0]
  linear(ctx, W, H, f.angle, b.stops)
  if (b.lines === 'contours') contours(ctx, W, H, b.ink ?? 'rgba(255, 255, 255, 0.1)')
  if (b.lines === 'grid') grid(ctx, W, H, b.ink ?? 'rgba(255, 255, 255, 0.05)')
}

/** Contour lines around two hills, like the landing page's. */
function contours(ctx: CanvasRenderingContext2D, W: number, H: number, ink: string) {
  ctx.save()
  ctx.strokeStyle = ink
  ctx.lineWidth = 1
  const hills: [number, number, number][] = [
    [W * 0.12, H * 0.92, 0],
    [W * 0.9, H * 0.08, 2.1],
  ]
  const step = Math.max(18, Math.min(W, H) / 16)
  for (const [cx, cy, phase] of hills) {
    const end = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) * 0.75
    for (let r = step; r < end; r += step) {
      ctx.beginPath()
      for (let i = 0; i <= 160; i++) {
        const a = (i / 160) * Math.PI * 2
        const wobble = 1 + 0.07 * Math.sin(3 * a + phase + r / 90) + 0.035 * Math.sin(7 * a + phase * 2 + r / 37)
        const x = cx + r * wobble * Math.cos(a)
        const y = cy + r * wobble * 0.8 * Math.sin(a)
        if (i) ctx.lineTo(x, y)
        else ctx.moveTo(x, y)
      }
      ctx.closePath()
      ctx.stroke()
    }
  }
  ctx.restore()
}

function grid(ctx: CanvasRenderingContext2D, W: number, H: number, ink: string) {
  ctx.save()
  ctx.fillStyle = ink
  const step = 28
  for (let x = step; x < W; x += step) ctx.fillRect(x, 0, 1, H)
  for (let y = step; y < H; y += step) ctx.fillRect(0, y, W, 1)
  ctx.restore()
}

/** A title cut to fit, with an ellipsis. */
function fit(ctx: CanvasRenderingContext2D, s: string, max: number): string {
  if (max <= 0) return ''
  if (ctx.measureText(s).width <= max) return s
  let lo = 0
  let hi = s.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (ctx.measureText(`${s.slice(0, mid)}…`).width <= max) lo = mid
    else hi = mid - 1
  }
  return lo ? `${s.slice(0, lo)}…` : ''
}

function windowBar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, dark: boolean, title: string) {
  ctx.fillStyle = dark ? '#1b1c1f' : '#f1f1ef'
  ctx.fillRect(x, y, w, BAR)
  ctx.fillStyle = dark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.08)'
  ctx.fillRect(x, y + BAR - 1, w, 1)
  ;['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => {
    ctx.beginPath()
    ctx.arc(x + 18 + i * 20, y + BAR / 2, 6, 0, Math.PI * 2)
    ctx.fillStyle = c
    ctx.fill()
  })
  if (!title) return
  ctx.font = '500 12.5px "Figtree Variable", system-ui, sans-serif'
  ctx.fillStyle = dark ? '#a3a3a8' : '#5f5f66'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(fit(ctx, title, w - 180), x + w / 2, y + BAR / 2 + 0.5)
}

/** Draws the framed screenshot into `canvas`, `k` device pixels to each CSS pixel. */
function render(canvas: HTMLCanvasElement, shot: Shot, f: Frame, title: string, k: number) {
  const { W, H, boxW, boxH, bw } = layout(shot, f)
  canvas.width = Math.max(1, Math.round(W * k))
  canvas.height = Math.max(1, Math.round(H * k))
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(k, 0, 0, k, 0, 0)
  ctx.clearRect(0, 0, W, H)
  paintBackground(ctx, W, H, f)
  const x = (W - boxW) / 2
  const y = (H - boxH) / 2
  const R = Math.min(f.radius, boxW / 2, boxH / 2)
  const box = () => {
    ctx.beginPath()
    ctx.roundRect(x, y, boxW, boxH, R)
  }
  const sh = SHADOWS[f.shadow]
  if (sh && f.pad > 0) {
    // Only the shadow: the shape that casts it is drawn off to the side, and what's
    // under the picture is background again (a see-through border shows it).
    const off = W + 1000
    ctx.save()
    ctx.shadowColor = sh.color
    ctx.shadowBlur = sh.blur * k
    ctx.shadowOffsetX = off * k
    ctx.shadowOffsetY = sh.y * k
    ctx.fillStyle = '#000'
    ctx.beginPath()
    ctx.roundRect(x - off, y, boxW, boxH, R)
    ctx.fill()
    ctx.restore()
    ctx.save()
    box()
    ctx.clip()
    ctx.clearRect(0, 0, W, H)
    paintBackground(ctx, W, H, f)
    ctx.restore()
  }
  if (bw) {
    ctx.save()
    box()
    ctx.fillStyle = f.border === 'color' ? f.borderColor : BORDERS[f.border as 'light' | 'dark']
    ctx.fill()
    ctx.restore()
  }
  const ix = x + bw
  const iy = y + bw
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(ix, iy, boxW - bw * 2, boxH - bw * 2, Math.max(0, R - bw))
  ctx.clip()
  ctx.fillStyle = shot.bg
  ctx.fillRect(ix, iy, boxW - bw * 2, boxH - bw * 2)
  let top = iy
  if (f.window !== 'none') {
    windowBar(ctx, ix, iy, boxW - bw * 2, f.window === 'dark', title)
    top += BAR
  }
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(halved(shot.canvas, shot.width * k), ix, top, shot.width, shot.height)
  ctx.restore()
}

const halves = new WeakMap<HTMLCanvasElement, HTMLCanvasElement[]>()

/**
 * The screenshot made smaller in halves until it's within twice `width`: one big
 * step down blurs fine text, halving keeps it sharp. Each half is kept for the next draw.
 */
function halved(src: HTMLCanvasElement, width: number): HTMLCanvasElement {
  let list = halves.get(src)
  if (!list) halves.set(src, (list = []))
  let cur = src
  for (let i = 0; cur.width >= width * 2 && cur.width > 1; i++) {
    let next = list[i]
    if (!next) {
      next = document.createElement('canvas')
      next.width = Math.max(1, Math.round(cur.width / 2))
      next.height = Math.max(1, Math.round(cur.height / 2))
      const c = next.getContext('2d')
      if (!c) break
      c.imageSmoothingEnabled = true
      c.imageSmoothingQuality = 'high'
      c.drawImage(cur, 0, 0, next.width, next.height)
      list[i] = next
    }
    cur = next
  }
  return cur
}

/* the editor */

function Section({ title, value, children }: { title: string; value?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-muted-foreground">{title}</p>
        {value !== undefined && <span className="font-mono text-xs tabular-nums">{value}</span>}
      </div>
      {children}
    </div>
  )
}

function Choice<T extends string>({ value, options, onChange }: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map(([key, label]) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          aria-pressed={value === key}
          className={cn('flex items-center gap-1.5 border px-2.5 py-1 text-xs transition-colors', value === key ? 'border-signal bg-signal-soft text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}
          style={{ borderRadius: 4 }}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

function Slider({ label, value, min, max, step = 1, onChange }: { label: string; value: number; min: number; max: number; step?: number; onChange: (n: number) => void }) {
  return <input aria-label={label} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-1.5 w-full cursor-pointer accent-[var(--signal)]" />
}

const CHECKER = 'repeating-conic-gradient(var(--muted) 0 25%, transparent 0 50%) 0 0 / 14px 14px'

function Swatch({ active, label, style, onClick, children }: { active: boolean; label: string; style?: CSSProperties; onClick?: () => void; children?: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn('relative size-8 shrink-0 border transition-shadow', active ? 'ring-2 ring-signal ring-offset-2 ring-offset-popover' : 'hover:ring-1 hover:ring-border hover:ring-offset-1 hover:ring-offset-popover')}
      style={{ borderRadius: 4, ...style }}
    >
      {children}
    </button>
  )
}

type BgTab = 'gradients' | 'mesh' | 'shades' | 'own'

function tabOf(bg: string): BgTab {
  if (MESHES.some((m) => m.key === bg)) return 'mesh'
  if (bg === 'shade') return 'shades'
  if (bg === 'color' || bg === 'blend' || bg === 'none') return 'own'
  return 'gradients'
}

/** A colour swatch that opens the browser's colour picker. */
function ColourSwatch({ label, value, active, onChange, style }: { label: string; value: string; active: boolean; onChange: (hex: string) => void; style?: CSSProperties }) {
  return (
    <Swatch label={label} active={active} style={{ background: value, ...style }}>
      <Pipette className="absolute inset-0 m-auto size-3.5 text-white mix-blend-difference" aria-hidden />
      <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} onClick={(e) => onChange((e.target as HTMLInputElement).value)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
    </Swatch>
  )
}

function Backgrounds({ f, set, tab, setTab }: { f: Frame; set: (p: Partial<Frame>) => void; tab: BgTab; setTab: (t: BgTab) => void }) {
  const straight = !!gradientOf(f)
  return (
    <div className="flex flex-col gap-3">
      <Choice
        value={tab}
        onChange={setTab}
        options={[
          ['gradients', 'Gradients'],
          ['mesh', 'Mesh'],
          ['shades', 'Shades'],
          ['own', 'Custom'],
        ]}
      />
      {tab === 'gradients' && (
        <div className="flex flex-wrap gap-2">
          {GRADIENTS.map((b) => (
            <Swatch key={b.key} label={b.label} active={f.bg === b.key} onClick={() => set({ bg: b.key })} style={{ background: cssLinear(b.stops, 135) }} />
          ))}
        </div>
      )}
      {tab === 'mesh' && (
        <div className="flex flex-wrap gap-2">
          {MESHES.map((m) => (
            <Swatch key={m.key} label={`${m.label} mesh`} active={f.bg === m.key} onClick={() => set({ bg: m.key })} style={{ background: cssMesh(m) }} />
          ))}
        </div>
      )}
      {tab === 'shades' && (
        <div className="flex flex-wrap gap-2">
          {SHADE_BASES.map(([hex, label]) => (
            <Swatch key={hex} label={`${label} shades`} active={f.bg === 'shade' && f.shade.toLowerCase() === hex} onClick={() => set({ bg: 'shade', shade: hex })} style={{ background: cssLinear(shadesOf(hex), 135) }} />
          ))}
          <ColourSwatch
            label="Shades of any colour"
            value={f.shade}
            active={f.bg === 'shade' && !SHADE_BASES.some(([hex]) => hex === f.shade.toLowerCase())}
            onChange={(shade) => set({ bg: 'shade', shade })}
            style={{ background: cssLinear(shadesOf(f.shade), 135) }}
          />
        </div>
      )}
      {tab === 'own' && (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center gap-2">
            <span className="w-24 text-xs text-muted-foreground">One colour</span>
            <ColourSwatch label="One colour" value={f.color} active={f.bg === 'color'} onChange={(color) => set({ bg: 'color', color })} />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-24 text-xs text-muted-foreground">Two colours</span>
            <ColourSwatch label="First colour" value={f.color} active={f.bg === 'blend'} onChange={(color) => set({ bg: 'blend', color })} />
            <ColourSwatch label="Second colour" value={f.color2} active={f.bg === 'blend'} onChange={(color2) => set({ bg: 'blend', color2 })} />
            <Swatch label="Two colours" active={f.bg === 'blend'} onClick={() => set({ bg: 'blend' })} style={{ background: cssLinear([f.color, f.color2], f.angle), width: 56 }} />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-24 text-xs text-muted-foreground">None</span>
            <Swatch label="None" active={f.bg === 'none'} onClick={() => set({ bg: 'none' })} style={{ background: CHECKER }} />
          </div>
        </div>
      )}
      {straight && (
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs text-muted-foreground">Angle</span>
            <span className="font-mono text-xs tabular-nums">{f.angle}°</span>
          </div>
          <Slider label="Gradient angle" value={f.angle} min={0} max={360} step={15} onChange={(angle) => set({ angle })} />
        </div>
      )}
    </div>
  )
}

function Editor({ shot, onClose, onRetake }: { shot: Shot; onClose: () => void; onRetake: (kind: ShotKind) => void }) {
  const [f, setF] = useFrame()
  const [title, setTitle] = useState(shot.title)
  const [working, setWorking] = useState<'copy' | 'save' | null>(null)
  // A state, not a ref: the dialog puts the canvas in the page after its first render.
  const [preview, setPreview] = useState<HTMLCanvasElement | null>(null)
  const [pane, setPane] = useState<HTMLDivElement | null>(null)
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null)
  const [actual, setActual] = useState(false)
  const [tab, setTab] = useState<BgTab>(() => tabOf(f.bg))
  const set = (p: Partial<Frame>) => setF({ ...f, ...p })
  const { W, H } = layout(shot, f)
  const outK = f.size === 'hi' ? shot.scale : 1

  // The room the preview has, as the window and the dialog change size.
  useEffect(() => {
    if (!pane) return
    const measure = () => {
      const cs = getComputedStyle(pane)
      setRoom({ w: pane.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), h: pane.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(pane)
    return () => ro.disconnect()
  }, [pane])

  useLayoutEffect(() => {
    const c = preview
    if (!c || !room) return
    const dpr = window.devicePixelRatio || 1
    if (actual) {
      // Every pixel of what's saved, one to one with the screen's.
      render(c, shot, f, title, outK)
      c.style.width = `${c.width / dpr}px`
      c.style.height = `${c.height / dpr}px`
      return
    }
    // Drawn at exactly the screen pixels it fills, so the browser never stretches it again.
    const s = Math.max(0.02, Math.min(room.w / W, room.h / H, outK / dpr))
    const w = Math.max(1, Math.floor(W * s))
    const h = Math.max(1, Math.floor(H * s))
    render(c, shot, f, title, (w * dpr) / W)
    c.style.width = `${w}px`
    c.style.height = `${h}px`
  }, [preview, room, actual, shot, f, title, W, H, outK])

  const picture = () =>
    new Promise<Blob>((resolve, reject) => {
      const c = document.createElement('canvas')
      render(c, shot, f, title, outK)
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture is too big for this browser. Try 1× or the visible area.'))), 'image/png')
    })

  const save = async () => {
    setWorking('save')
    try {
      const url = URL.createObjectURL(await picture())
      const a = document.createElement('a')
      a.href = url
      a.download = shot.name
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (e) {
      toast.error('Couldn’t save the screenshot', { description: e instanceof Error ? e.message : undefined })
    } finally {
      setWorking(null)
    }
  }

  const copy = async () => {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      toast.error('This browser can’t copy pictures', { description: 'Download it instead.' })
      return
    }
    setWorking('copy')
    try {
      // The picture is handed over as a promise, so Safari keeps the click as the reason.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture() })])
      toast.success('Screenshot copied')
    } catch (e) {
      toast.error('Couldn’t copy the screenshot', { description: e instanceof Error ? e.message : undefined })
    } finally {
      setWorking(null)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-capture-ignore="" className="flex h-[calc(100svh-2rem)] max-h-[1100px] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(1760px,calc(100%-2rem))]" style={{ borderRadius: 8 }}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-5 py-3 pr-14">
          <DialogTitle className="text-base">Screenshot</DialogTitle>
          <DialogDescription className="sr-only">Frame the screenshot, then copy or download it.</DialogDescription>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {Math.round(W * outK)} × {Math.round(H * outK)} px
          </span>
          <div className="ml-auto">
            <Choice
              value={actual ? 'actual' : 'fit'}
              onChange={(z) => setActual(z === 'actual')}
              options={[
                ['fit', 'Fit'],
                ['actual', '100%'],
              ]}
            />
          </div>
        </div>
        <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_320px] md:grid-rows-1">
          <div ref={setPane} className="flex min-h-0 overflow-auto bg-muted/40 p-4 md:p-8">
            <canvas ref={setPreview} className="m-auto block shrink-0" style={{ background: f.bg === 'none' ? CHECKER : undefined }} />
          </div>
          <div className="flex min-h-0 flex-col gap-5 overflow-y-auto border-t p-5 md:border-t-0 md:border-l">
            <Section title="Capture">
              <Choice
                value={shot.kind}
                onChange={(k) => k !== shot.kind && onRetake(k)}
                options={[
                  ['visible', <><AppWindow className="size-3.5" /> What&apos;s visible</>],
                  ['full', <><GalleryVertical className="size-3.5" /> Full page</>],
                ]}
              />
            </Section>
            <Section title="Background">
              <Backgrounds f={f} set={set} tab={tab} setTab={setTab} />
            </Section>
            <Section title="Padding" value={`${f.pad}px`}>
              <Slider label="Padding" value={f.pad} min={0} max={160} step={4} onChange={(pad) => set({ pad })} />
            </Section>
            <Section title="Corners" value={`${f.radius}px`}>
              <Slider label="Corners" value={f.radius} min={0} max={40} onChange={(radius) => set({ radius })} />
            </Section>
            <Section title="Border" value={f.border === 'none' ? undefined : `${f.borderWidth}px`}>
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center gap-2">
                  <Choice
                    value={f.border}
                    onChange={(border) => set({ border })}
                    options={[
                      ['none', 'None'],
                      ['light', 'Light'],
                      ['dark', 'Dark'],
                      ['color', 'Colour'],
                    ]}
                  />
                  {f.border === 'color' && (
                    <span className="relative size-6 shrink-0 border" style={{ borderRadius: 4, background: f.borderColor }}>
                      <input type="color" aria-label="Border colour" value={f.borderColor} onChange={(e) => set({ borderColor: e.target.value })} className="absolute inset-0 size-full cursor-pointer opacity-0" />
                    </span>
                  )}
                </div>
                {f.border !== 'none' && <Slider label="Border width" value={f.borderWidth} min={1} max={12} onChange={(borderWidth) => set({ borderWidth })} />}
              </div>
            </Section>
            <Section title="Shadow">
              <Choice
                value={f.shadow}
                onChange={(shadow) => set({ shadow })}
                options={[
                  ['none', 'None'],
                  ['soft', 'Soft'],
                  ['strong', 'Strong'],
                ]}
              />
            </Section>
            <Section title="Window bar">
              <div className="flex flex-col gap-2.5">
                <Choice
                  value={f.window}
                  onChange={(window) => set({ window })}
                  options={[
                    ['none', 'None'],
                    ['light', 'Light'],
                    ['dark', 'Dark'],
                  ]}
                />
                {f.window !== 'none' && (
                  <input
                    aria-label="Window title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Title"
                    className="h-8 w-full border bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring"
                    style={{ borderRadius: 4 }}
                  />
                )}
              </div>
            </Section>
            <Section title="Shape">
              <Choice
                value={f.ratio}
                onChange={(ratio) => set({ ratio })}
                options={[
                  ['auto', 'Fit'],
                  ['16:9', '16:9'],
                  ['4:3', '4:3'],
                  ['1:1', '1:1'],
                ]}
              />
            </Section>
            {shot.scale > 1 && (
              <Section title="Size">
                <Choice
                  value={f.size}
                  onChange={(size) => set({ size })}
                  options={[
                    ['hi', `${Math.round(shot.scale * 10) / 10}× (sharpest)`],
                    ['lo', '1×'],
                  ]}
                />
              </Section>
            )}
            <button type="button" onClick={() => setF({ ...FRAME, size: f.size })} className="self-start text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              Back to the default frame
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t px-5 py-3">
          <Button variant="ghost" size="sm" onClick={() => onRetake(shot.kind)} className="mr-auto">
            <RotateCcw data-icon="inline-start" />
            Take again
          </Button>
          <Button variant="outline" size="sm" onClick={copy} disabled={!!working}>
            <Copy data-icon="inline-start" />
            {working === 'copy' ? 'Copying…' : 'Copy'}
          </Button>
          <Button size="sm" onClick={save} disabled={!!working}>
            <Download data-icon="inline-start" />
            {working === 'save' ? 'Saving…' : 'Download PNG'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Takes the screenshots asked for (camera, ⌘K) and holds the editor. Mounted once, in the dashboard. */
export function ScreenshotHost() {
  const route = useRouterState({ select: (s) => s.matches.at(-1)?.routeId ?? '' })
  const routeRef = useRef(route)
  routeRef.current = route
  const [shot, setShot] = useState<Shot | null>(null)

  useEffect(() => {
    let running = false
    const run = async (kind: ShotKind) => {
      if (running) return
      running = true
      setShot(null)
      const id = toast.loading(kind === 'full' ? 'Taking a screenshot of the full page…' : 'Taking a screenshot…')
      try {
        await settle()
        const s = await capture(kind, routeRef.current)
        toast.dismiss(id)
        setShot(s)
      } catch (e) {
        toast.error('Couldn’t take the screenshot', { id, description: e instanceof Error ? e.message : undefined })
      } finally {
        running = false
      }
    }
    const on = (e: Event) => void run((e as CustomEvent<ShotKind>).detail === 'full' ? 'full' : 'visible')
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [])

  return shot ? <Editor shot={shot} onClose={() => setShot(null)} onRetake={takeScreenshot} /> : null
}

/** The camera in the demo tag: what's visible, or the full page. */
export function ScreenshotButton({ className }: { className?: string }) {
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label="Take a screenshot" className={cn('flex h-full items-center px-1.5 text-muted-foreground transition-colors hover:text-foreground data-[state=open]:text-foreground', className)}>
              <Camera className="size-3.5" />
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Screenshot</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel>Screenshot</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => takeScreenshot('visible')}>
          <AppWindow />
          What&apos;s visible
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => takeScreenshot('full')}>
          <GalleryVertical />
          Full page
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
