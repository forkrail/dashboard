import { memo, useMemo, type ReactNode } from 'react'

import { cn } from '#/lib/utils'

/*
 * What an app printed, painted. Apps print JSON, Python's dict reprs, Node's
 * object dumps and key=value pairs alike, so this reads tokens instead of
 * parsing: quoted strings, numbers and times, true/false/null (and Python's),
 * keys, brackets, a leading log level and URLs each get a colour, and a long
 * object or list is laid out one entry a line. A line that is none of those
 * comes out as it went in.
 */

type Kind = 'key' | 'str' | 'num' | 'atom' | 'open' | 'close' | 'comma' | 'colon' | 'url' | 'level' | 'text' | 'space'
type Tok = { k: Kind; s: string }
type Group = { raw: Tok[]; open: Tok; close?: Tok; entries: Node[][]; len: number }
type Node = Tok | Group
type Line = { indent: number; toks: Tok[] }

/** Longer than this, a line is shown as it is: painting it would cost more than it tells. */
const MAX_PAINTED = 20_000
/** An object or list longer than this gets a line per entry. */
const WRAP_AT = 72

const LEVEL = /^(\s*\[?)(TRACE|DEBUG|INFO|NOTICE|WARN(?:ING)?|ERROR|CRITICAL|FATAL)(?=[\]:\s]|$)/
const SCAN = new RegExp(
  [
    /(https?:\/\/[^\s'"<>)\]}]+)/, // 1 url
    /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')/, // 2 string
    /(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?|\d{1,2}:\d{2}:\d{2}(?:[.,]\d+)?|\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?)/, // 3 date, time, address
    /(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?%?)/, // 4 number
    /\b(true|false|null|undefined|NaN|None|True|False)\b/, // 5 atom
    /([{[])/, // 6 open
    /([}\]])/, // 7 close
    /(,)/, // 8
    /(:)/, // 9
    /(\s+)/, // 10
  ]
    .map((r) => r.source)
    .join('|'),
  'g',
)
const WORD = /[A-Za-z0-9_]/
const BARE_KEY = /^[A-Za-z_$][\w$.-]*$/
const PAIR_KEY = /^([A-Za-z_][\w.-]*)=(?!=)(.*)$/s

function tokenize(line: string): Tok[] {
  const out: Tok[] = []
  let depth = 0
  let last = 0
  const text = (to: number) => {
    if (to > last) out.push({ k: 'text', s: line.slice(last, to) })
  }
  const level = LEVEL.exec(line)
  if (level) {
    if (level[1]) out.push({ k: 'text', s: level[1] })
    out.push({ k: 'level', s: level[2] })
    last = level[0].length
  }
  SCAN.lastIndex = last
  let m: RegExpExecArray | null
  while ((m = SCAN.exec(line))) {
    const before = m.index > 0 ? line[m.index - 1] : ''
    const after = line[m.index + m[0].length] ?? ''
    // The value of the nearest thing before: a number or a word after "=" or ":" is a value anywhere.
    const assigned = before === '=' || /[:=]\s*$/.test(line.slice(Math.max(0, m.index - 3), m.index))
    let k: Kind | null = null
    if (m[1]) k = 'url'
    // An apostrophe inside a word (don't, user's) opens nothing.
    else if (m[2]) k = WORD.test(before) || WORD.test(after) ? null : 'str'
    else if (m[3] || m[4]) k = WORD.test(before) || before === '.' || WORD.test(after) ? null : 'num'
    else if (m[5]) k = depth > 0 || assigned ? 'atom' : null
    else if (m[6]) k = 'open'
    else if (m[7]) k = depth > 0 ? 'close' : null
    else if (m[8]) k = depth > 0 ? 'comma' : null
    else if (m[9]) k = depth > 0 ? 'colon' : null
    else if (m[10]) k = 'space'
    if (!k) {
      // Not what it looked like: leave its first character as text and look again from the next.
      SCAN.lastIndex = m.index + 1
      continue
    }
    text(m.index)
    out.push({ k, s: m[0] })
    last = m.index + m[0].length
    if (k === 'open') depth++
    else if (k === 'close') depth--
  }
  text(line.length)
  return keys(out)
}

/** Marks what names a value: a string or a bare word before a colon inside brackets, and the word of `word=value`. */
function keys(toks: Tok[]): Tok[] {
  const out: Tok[] = []
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]
    const next = toks[i + 1]?.k === 'space' ? toks[i + 2] : toks[i + 1]
    if (next?.k === 'colon' && (t.k === 'str' || (t.k === 'text' && BARE_KEY.test(t.s)))) out.push({ k: 'key', s: t.s })
    else if (t.k === 'text' && PAIR_KEY.test(t.s)) {
      const [, name, rest] = PAIR_KEY.exec(t.s)!
      out.push({ k: 'key', s: name }, { k: 'colon', s: '=' })
      if (rest) out.push({ k: 'text', s: rest })
    } else out.push(t)
  }
  return out
}

const isGroup = (n: Node): n is Group => 'entries' in n

/** Brackets become groups of entries, so a long one can be laid out a line per entry. One cut short still reads. */
function nest(toks: Tok[]): Node[] {
  let i = 0
  const group = (open: Tok): Group => {
    const start = i - 1
    const g: Group = { raw: [], open, entries: [[]], len: open.s.length }
    while (i < toks.length) {
      const t = toks[i++]
      if (t.k === 'open') {
        const inner = group(t)
        g.entries[g.entries.length - 1].push(inner)
        g.len += inner.len
      } else if (t.k === 'close') {
        g.close = t
        g.len += t.s.length
        break
      } else if (t.k === 'comma') {
        g.entries.push([])
        g.len += 1
      } else {
        g.entries[g.entries.length - 1].push(t)
        g.len += t.s.length
      }
    }
    g.raw = toks.slice(start, i)
    return g
  }
  const out: Node[] = []
  while (i < toks.length) {
    const t = toks[i++]
    out.push(t.k === 'open' ? group(t) : t)
  }
  return out
}

function trim(entry: Node[]) {
  let a = 0
  let b = entry.length
  while (a < b && !isGroup(entry[a]) && (entry[a] as Tok).k === 'space') a++
  while (b > a && !isGroup(entry[b - 1]) && (entry[b - 1] as Tok).k === 'space') b--
  return entry.slice(a, b)
}

function lay(nodes: Node[]): Line[] {
  const lines: Line[] = [{ indent: 0, toks: [] }]
  const put = (t: Tok) => lines[lines.length - 1].toks.push(t)
  const emit = (g: Group, indent: number) => {
    const entries = g.entries.map(trim).filter((e) => e.length)
    if (g.len <= WRAP_AT || entries.length === 0) return g.raw.forEach(put)
    put(g.open)
    entries.forEach((entry, n) => {
      lines.push({ indent: indent + 1, toks: [] })
      for (const x of entry) isGroup(x) ? emit(x, indent + 1) : put(x)
      if (n < entries.length - 1) put({ k: 'comma', s: ',' })
    })
    if (g.close) {
      lines.push({ indent, toks: [] })
      put(g.close)
    }
  }
  for (const n of nodes) isGroup(n) ? emit(n, 0) : put(n)
  return lines
}

const LEVEL_CLASS: Record<string, string> = {
  TRACE: 'text-subtle',
  DEBUG: 'text-subtle',
  INFO: 'text-signal-ink',
  NOTICE: 'text-signal-ink',
  WARN: 'font-medium text-warning',
  WARNING: 'font-medium text-warning',
  ERROR: 'font-medium text-error',
  CRITICAL: 'font-medium text-error',
  FATAL: 'font-medium text-error',
}

const CLASS: Partial<Record<Kind, string>> = {
  key: 'text-syn-key',
  str: 'text-syn-string',
  num: 'text-syn-number',
  atom: 'text-syn-atom',
  open: 'text-syn-punct',
  close: 'text-syn-punct',
  comma: 'text-syn-punct',
  colon: 'text-syn-punct',
  url: 'text-syn-key underline decoration-syn-punct/60 underline-offset-2',
}

/** A run of tokens as spans; neighbours of one colour, and plain text, are joined. */
function spans(toks: Tok[], plain: boolean): ReactNode[] {
  const out: ReactNode[] = []
  let cls: string | undefined
  let run = ''
  const flush = () => {
    if (!run) return
    out.push(
      cls ? (
        <span key={out.length} className={cls}>
          {run}
        </span>
      ) : (
        run
      ),
    )
    run = ''
  }
  for (const t of toks) {
    const c = plain ? undefined : t.k === 'level' ? LEVEL_CLASS[t.s] : CLASS[t.k]
    if (c !== cls) {
      flush()
      cls = c
    }
    run += t.s
  }
  flush()
  return out
}

/**
 * One printed line. `format` lays long objects out a line per entry; without
 * it the line keeps its own shape and only takes the colours. `plain` keeps
 * the surrounding colour (a line from stderr stays the colour of an error).
 */
export const LogText = memo(function LogText({ text, format = true, plain = false, className }: { text: string; format?: boolean; plain?: boolean; className?: string }) {
  const body = useMemo(() => {
    if (text.length > MAX_PAINTED) return text
    const toks = tokenize(text)
    if (!format) return spans(toks, plain)
    const lines = lay(nest(toks))
    if (lines.length === 1) return spans(lines[0].toks, plain)
    return lines.map((l, i) => {
      // Real spaces, so a selection copies with its indent; the padding keeps a wrapped entry under itself.
      const pad = `${l.indent * 2}ch`
      return (
        <span key={i} className="block" style={l.indent ? { paddingLeft: pad, textIndent: `-${pad}` } : undefined}>
          {'  '.repeat(l.indent)}
          {spans(l.toks, plain)}
        </span>
      )
    })
  }, [text, format, plain])
  return <span className={cn('break-words whitespace-pre-wrap', className)}>{body}</span>
})
