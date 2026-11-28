/*
 * A project's own bulk redirects and routing rules, as the pages see them: the
 * shapes the control function answers (crates/cli/src/project_routing.rs), and
 * a routing rule turned into the editor's form and back. Every change is
 * staged: a new version that serves nothing until it's published.
 */

import type { BulkRedirect } from '../server/control'

export type { BulkRedirect }
export type RoutingSet = 'redirects' | 'routes'

/** One version of a set, newest first in `RoutingVersions`. `created` and `published` are RFC 3339. */
export type RoutingVersion = {
  id: string
  count: number
  created: string
  created_by?: string | null
  note?: string | null
  published?: string | null
  live: boolean
  staging: boolean
}

export type RoutingVersions = { now: number; live: string | null; staging: string | null; versions: RoutingVersion[] }

export type RedirectsPage = { version?: string | null; total: number; offset: number; redirects: BulkRedirect[]; live: string | null; staging: string | null }

export type RedirectTest = { version?: string | null; url: string; redirect: { status: number; location: string } | null }

export type ConditionField = 'header' | 'cookie' | 'host' | 'query'
export type Condition = { type: ConditionField; key?: string; value?: unknown }
export type TransformType = 'request.headers' | 'request.query' | 'response.headers'
export type TransformOp = 'set' | 'append' | 'delete'
export type Transform = { type: TransformType; op: TransformOp; target?: { key: unknown }; args?: string | string[] }
export type SrcSyntax = 'equals' | 'path-to-regexp' | 'regex'
export type RuleType = 'redirect' | 'rewrite' | 'set_status' | 'transform'

export type RuleRoute = {
  src: string
  dest?: string
  status?: number
  headers?: Record<string, string>
  caseSensitive?: boolean
  has?: Condition[]
  missing?: Condition[]
  transforms?: Transform[]
}

export type RoutingRule = { id: string; name: string; description?: string; enabled: boolean; srcSyntax: SrcSyntax; type: RuleType; route: RuleRoute }

export type RulesList = { version?: string | null; live: string | null; staging: string | null; rules: RoutingRule[] }

export type RouteTest = {
  url: string
  rule: string | null
  action: 'redirect' | 'rewrite' | 'status' | 'continue'
  to: string | null
  status: number | null
  headers: { key: string; value: string }[]
  transforms: Transform[]
}

/** What a change answers. */
export type Staged = { project: string; staging: string; count?: number; rules?: RoutingRule[] }
export type Published = { project: string; live: string; count: number; regions?: unknown }

export const REDIRECT_STATUSES = [301, 302, 303, 307, 308] as const
export const STATUS_LABEL: Record<number, string> = {
  301: '301 Moved permanently',
  302: '302 Found',
  303: '303 See other',
  307: '307 Temporary',
  308: '308 Permanent',
}

/** A version's id as lists show it. */
export const shortId = (id: string) => id.slice(0, 8)

/** `project rule "Name"`, as the tester names the rule that decided, to its name. */
export function ruleName(rule: string | null) {
  if (!rule) return null
  const m = /^project rule "(.*)"$/.exec(rule)
  return m ? m[1].replace(/\\"/g, '"') : rule
}

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/* ── the rule editor's form ─────────────────────────────────── */

export type ConditionOp = 'equals' | 'contains' | 'starts' | 'ends' | 'regex' | 'exists' | 'custom'
export type ConditionRow = { uid: string; field: ConditionField; key: string; op: ConditionOp; value: string; negate: boolean; raw?: unknown }
export type ModifierRow = { uid: string; type: TransformType; op: TransformOp; key: string; value: string; raw?: Transform }
export type PrimaryAction = 'none' | 'rewrite' | 'redirect' | 'status'

export type RuleForm = {
  name: string
  description: string
  enabled: boolean
  syntax: SrcSyntax
  src: string
  caseSensitive: boolean
  conditions: ConditionRow[]
  action: PrimaryAction
  dest: string
  redirectStatus: number
  status: string
  /** A rewrite's own status, kept as it was saved (the editor doesn't set one). */
  rewriteStatus?: number
  modifiers: ModifierRow[]
  /** Response headers the rule set in `route.headers`, kept as they were. */
  headers: Record<string, string>
}

let counter = 0
export const uid = () => `r${++counter}`

export function emptyForm(): RuleForm {
  return {
    name: '',
    description: '',
    enabled: true,
    syntax: 'path-to-regexp',
    src: '',
    caseSensitive: false,
    conditions: [],
    action: 'rewrite',
    dest: '',
    redirectStatus: 307,
    status: '404',
    modifiers: [],
    headers: {},
  }
}

const onlyKey = (o: Record<string, unknown>, k: string) => Object.keys(o).length === 1 && k in o

function conditionRow(c: Condition, negate: boolean): ConditionRow {
  const base = { uid: uid(), field: c.type, key: c.key ?? '', negate }
  const v = c.value
  if (v === undefined || v === null) return { ...base, op: 'exists', value: '' }
  if (typeof v === 'string') return { ...base, op: 'regex', value: v }
  if (typeof v === 'object' && !Array.isArray(v)) {
    const o = v as Record<string, unknown>
    if (onlyKey(o, 'eq') && (typeof o.eq === 'string' || typeof o.eq === 'number')) return { ...base, op: 'equals', value: String(o.eq) }
    if (onlyKey(o, 'pre') && typeof o.pre === 'string') return { ...base, op: 'starts', value: o.pre }
    if (onlyKey(o, 'suf') && typeof o.suf === 'string') return { ...base, op: 'ends', value: o.suf }
    if (onlyKey(o, 're') && typeof o.re === 'string') {
      const m = /^\.\*(.*)\.\*$/.exec(o.re)
      if (m) {
        const plain = m[1].replace(/\\([.*+?^${}()|[\]\\])/g, '$1')
        if (escapeRegex(plain) === m[1]) return { ...base, op: 'contains', value: plain }
      }
      return { ...base, op: 'regex', value: o.re }
    }
  }
  return { ...base, op: 'custom', value: JSON.stringify(v), raw: v }
}

function conditionOf(row: ConditionRow): Condition {
  const c: Condition = { type: row.field }
  if (row.field !== 'host') c.key = row.key.trim()
  switch (row.op) {
    case 'equals':
      c.value = { eq: row.value }
      break
    case 'contains':
      c.value = { re: `.*${escapeRegex(row.value)}.*` }
      break
    case 'starts':
      c.value = { pre: row.value }
      break
    case 'ends':
      c.value = { suf: row.value }
      break
    case 'regex':
      c.value = { re: row.value }
      break
    case 'custom':
      c.value = row.raw
      break
    case 'exists':
      break
  }
  return c
}

function modifierRow(t: Transform): ModifierRow {
  const key = t.target?.key
  const args = Array.isArray(t.args) ? t.args : t.args === undefined ? [] : [t.args]
  // A target that matches many names, or more than one value, is kept whole: the form edits one name and one value.
  if (typeof key !== 'string' || args.length > 1) return { uid: uid(), type: t.type, op: t.op, key: typeof key === 'string' ? key : JSON.stringify(key ?? ''), value: args.join(', '), raw: t }
  return { uid: uid(), type: t.type, op: t.op, key, value: args[0] ?? '' }
}

function transformOf(row: ModifierRow): Transform {
  if (row.raw) return row.raw
  const t: Transform = { type: row.type, op: row.op, target: { key: row.key.trim() } }
  if (row.op !== 'delete') t.args = row.value
  return t
}

export function formOf(rule: RoutingRule): RuleForm {
  const r = rule.route
  const status = r.status
  const action: PrimaryAction = rule.type === 'redirect' ? 'redirect' : rule.type === 'rewrite' ? 'rewrite' : rule.type === 'set_status' ? 'status' : 'none'
  return {
    name: rule.name,
    description: rule.description ?? '',
    enabled: rule.enabled,
    syntax: rule.srcSyntax,
    src: r.src,
    caseSensitive: !!r.caseSensitive,
    conditions: [...(r.has ?? []).map((c) => conditionRow(c, false)), ...(r.missing ?? []).map((c) => conditionRow(c, true))],
    action,
    dest: r.dest ?? '',
    redirectStatus: action === 'redirect' && status ? status : 307,
    status: action === 'status' && status ? String(status) : '404',
    rewriteStatus: action === 'rewrite' ? status : undefined,
    modifiers: (r.transforms ?? []).map(modifierRow),
    headers: r.headers ?? {},
  }
}

/** The rule the control function takes, without an id or a type (both are its to set). */
export function ruleOf(f: RuleForm) {
  const route: RuleRoute = { src: f.src.trim() }
  if (f.action === 'rewrite' || f.action === 'redirect') route.dest = f.dest.trim()
  if (f.action === 'redirect') route.status = f.redirectStatus
  if (f.action === 'rewrite' && f.rewriteStatus) route.status = f.rewriteStatus
  if (f.action === 'status') route.status = Number(f.status)
  if (Object.keys(f.headers).length) route.headers = f.headers
  if (f.caseSensitive) route.caseSensitive = true
  const has = f.conditions.filter((c) => !c.negate).map(conditionOf)
  const missing = f.conditions.filter((c) => c.negate).map(conditionOf)
  if (has.length) route.has = has
  if (missing.length) route.missing = missing
  const transforms = f.modifiers.map(transformOf)
  if (transforms.length) route.transforms = transforms
  return { name: f.name.trim(), ...(f.description.trim() ? { description: f.description.trim() } : {}), enabled: f.enabled, srcSyntax: f.syntax, route }
}

/** What's wrong with a form, before it's sent; the control function checks it again. */
export function formProblem(f: RuleForm): string | null {
  if (!f.name.trim()) return 'Give the rule a name.'
  if (!f.src.trim()) return 'Say which paths it matches.'
  if (f.syntax !== 'regex' && !f.src.trim().startsWith('/')) return 'A path starts with /.'
  if (f.syntax === 'regex') {
    try {
      new RegExp(f.src)
    } catch {
      return "The path's regular expression doesn't parse."
    }
  }
  if ((f.action === 'rewrite' || f.action === 'redirect') && !f.dest.trim()) return f.action === 'rewrite' ? 'Say where it rewrites to.' : 'Say where it redirects to.'
  if (f.action === 'status' && !/^[1-5]\d\d$/.test(f.status)) return 'A status code is from 100 to 599.'
  for (const c of f.conditions) {
    if (c.field !== 'host' && !c.key.trim()) return `A ${c.field} condition needs a name.`
    if (c.op !== 'exists' && c.op !== 'custom' && !c.value) return 'A condition needs a value, or “exists”.'
  }
  for (const m of f.modifiers) {
    if (!m.raw && !m.key.trim()) return 'A header or parameter to change needs a name.'
  }
  if (f.action === 'none' && !f.modifiers.length && !Object.keys(f.headers).length) return 'Choose what the rule does: an action, or a header or parameter to change.'
  return null
}

/** A transform in a few words, for lists and the tester. */
export function describeTransform(t: Transform) {
  const where = t.type === 'response.headers' ? 'response header' : t.type === 'request.headers' ? 'request header' : 'query parameter'
  const key = typeof t.target?.key === 'string' ? t.target.key : JSON.stringify(t.target?.key ?? '')
  const args = Array.isArray(t.args) ? t.args.join(', ') : (t.args ?? '')
  return t.op === 'delete' ? `Delete ${where} ${key}` : `${t.op === 'set' ? 'Set' : 'Append to'} ${where} ${key}${args ? ` = ${args}` : ''}`
}
