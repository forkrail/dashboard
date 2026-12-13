/*
 * How this browser shows the dashboard while someone is watching (Account →
 * Demo and recording). `demo`: every real name, domain, address and person is
 * swapped for a consistent made-up one on the server (server/demo.ts), and the
 * numbers stay real. Kept in a cookie, not localStorage, so the server knows it
 * on the first request of every page load and never sends a real value first.
 * It stays on through reloads, new tabs and signing in again, until it's
 * turned off here. `blur`: the page keeps its values and covers names, and
 * whatever was picked, where they're drawn (components/blur.tsx). Both can be on.
 */

export const VIEW_COOKIE = 'forkrail-view'
/** Demo names this browser chose itself, by an id of the real name (server/demo.ts `nameId`), never the name. */
export const NAMES_COOKIE = 'forkrail-demo-names'

/** What blur hides by itself, without picking: each kind of name the install knows. */
export const BLUR_KINDS = [
  { key: 'p', label: 'Projects', hint: 'Names, titles, icons and screenshots' },
  { key: 'd', label: 'Domains and addresses', hint: 'Domains, hosts and links' },
  { key: 'u', label: 'People', hint: 'Team, names, logins, emails, pictures, machines' },
  { key: 'g', label: 'Repositories and branches', hint: 'Owners, repositories, branch names' },
  { key: 'n', label: 'IP addresses and account ids', hint: 'IPv4, IPv6, 12-digit account ids' },
] as const
export type BlurKind = (typeof BLUR_KINDS)[number]['key']

export const BLUR_STYLES = [
  { key: 'bar', label: 'Bar' },
  { key: 'blur', label: 'Blur' },
  { key: 'marker', label: 'Marker' },
] as const
export type BlurStyle = (typeof BLUR_STYLES)[number]['key']

export type ViewMode = {
  mode: 'off' | 'demo'
  /** Blur: names and whatever was picked are covered on the page, in `style`. */
  blur: boolean
  style: BlurStyle
  /** How strong blur's colour is, 20 to 100 (%): what's under it stays hidden either way. */
  opacity: number
  /** The kinds of name blur covers by itself. */
  kinds: BlurKind[]
  /** Changes are allowed while demo values or blur are on; off, anything that changes something is refused. */
  changes: boolean
  /** The tag in the top bar, which turns both off in one click. */
  tag: boolean
  /** What H turns on again: demo values (`d`), blur (`b`) or both (`db`). */
  last: string
}

const ALL_KINDS = BLUR_KINDS.map((k) => k.key) as BlurKind[]

export const VIEW_OFF: ViewMode = { mode: 'off', blur: false, style: 'bar', opacity: 100, kinds: ALL_KINDS, changes: false, tag: true, last: 'd' }

/** Blur's opacity, kept to 20–100 in steps of 5. */
export function blurOpacity(n: unknown): number {
  const v = Math.round(Number(n) / 5) * 5
  return Number.isFinite(v) ? Math.min(100, Math.max(20, v)) : 100
}

/** Demo values or blur: someone may be watching. */
export function watched(v: ViewMode): boolean {
  return v.mode === 'demo' || v.blur
}

/** What the cookie holds, as a query string: `m=demo&b=1&s=bar&o=100&k=pdugn&c=0&t=1&l=d`. Anything unreadable is off. */
export function parseView(raw: string | null | undefined): ViewMode {
  if (!raw) return VIEW_OFF
  let p: URLSearchParams
  try {
    p = new URLSearchParams(raw.includes('%') ? decodeURIComponent(raw) : raw)
  } catch {
    return VIEW_OFF
  }
  const mode = p.get('m') === 'demo' ? 'demo' : 'off'
  const style = BLUR_STYLES.find((s) => s.key === p.get('s'))?.key ?? 'bar'
  const k = p.get('k')
  const kinds = k === null ? ALL_KINDS : ALL_KINDS.filter((x) => k.includes(x))
  const last = p.get('l')
  return { mode, blur: p.get('b') === '1', style, opacity: p.has('o') ? blurOpacity(p.get('o')) : 100, kinds, changes: p.get('c') === '1', tag: p.get('t') !== '0', last: last === 'b' || last === 'db' ? last : 'd' }
}

export function encodeView(v: ViewMode): string {
  return encodeURIComponent(`m=${v.mode}&b=${v.blur ? 1 : 0}&s=${v.style}&o=${v.opacity}&k=${v.kinds.join('')}&c=${v.changes ? 1 : 0}&t=${v.tag ? 1 : 0}&l=${v.last}`)
}

/** This browser's mode, read from its cookie (in the browser only). */
export function readView(): ViewMode {
  if (typeof document === 'undefined') return VIEW_OFF
  const found = document.cookie.split('; ').find((c) => c.startsWith(`${VIEW_COOKIE}=`))
  return parseView(found?.slice(VIEW_COOKIE.length + 1))
}

/**
 * Saves the mode for this browser and loads the page again: every answer the
 * page holds was made for the old mode, so none of it is kept.
 */
export function saveView(v: ViewMode, reload = true) {
  const secure = location.protocol === 'https:' ? '; secure' : ''
  document.cookie = `${VIEW_COOKIE}=${encodeView(v)}; path=/; max-age=${400 * 24 * 60 * 60}; samesite=lax${secure}`
  if (reload) location.reload()
}

/** The message a change gets while demo values or blur are on and changes aren't allowed. */
export const VIEW_ONLY_MESSAGE = 'Demo and recording are view-only. Allow changes in Account → Demo and recording.'
