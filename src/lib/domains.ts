/*
 * Custom domains as the pages and the server check them before anything goes
 * to the control function, which checks them all again (crates/cli/src/domains.rs,
 * crates/common/src/routes.rs). Nothing here reaches AWS: the pages use it too.
 */

import type { DomainRedirect, DomainsOp } from '../server/control'

export const DOMAIN_OPS = ['list', 'inspect', 'add', 'remove', 'update', 'check'] as const
/** The ops that only look: anyone's (server/roles.ts, `DOMAIN_LOOKING_OPS`). */
export const DOMAIN_LOOKS: readonly string[] = ['list', 'inspect']

/** The statuses a domain redirects with (308 is the default), and a word or two for each. */
export const DOMAIN_REDIRECT_STATUSES = [301, 302, 307, 308] as const
export const DOMAIN_STATUS_HINT: Record<number, string> = {
  301: 'Moved permanently',
  302: 'Found',
  307: 'Temporary',
  308: 'Permanent',
}

const PROJECT = /^[a-z0-9-]{1,40}$/
const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/

/** A host as the routers compare it: trimmed, lowercase, without a port or the final dot (routes.rs, `normalize_host`). */
export function normalizeDomain(text: string): string {
  let host = text.trim()
  const port = /:(\d+)$/.exec(host)
  if (port && !host.startsWith('[')) host = host.slice(0, -port[0].length)
  return host.replace(/\.+$/, '').toLowerCase()
}

/** A domain's card on its project's Domains page, as a link's hash: `domain-www-example-com`, `domain-wildcard-example-com`. */
export function domainAnchor(name: string) {
  return `domain-${name.replace(/^\*\./, 'wildcard.').replaceAll('.', '-')}`
}

/** What someone typed or pasted (`https://Example.com/path`), as a domain name. */
export function domainFromInput(text: string): string {
  const host = text.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/?#]/)[0]
  return normalizeDomain(host)
}

/** A domain name: two labels or more of a-z, 0-9 and -, the last not all digits (routes.rs, `valid_domain`). */
export function validDomain(name: string) {
  const labels = name.split('.')
  return name.length <= 253 && labels.length >= 2 && labels.every((l) => LABEL.test(l)) && !/^\d+$/.test(labels[labels.length - 1])
}

/** A custom domain's entry: a domain name, or a wildcard one label above one (`*.example.com`, not `*.com`). */
export function validDomainEntry(name: string) {
  return name.startsWith('*.') ? validDomain(name.slice(2)) : validDomain(name)
}

/** A git branch's name, as the control function takes it (crates/cli/src/connect.rs, `check_branch`). */
export function validBranch(branch: string) {
  return (
    branch.length > 0 &&
    branch.length <= 255 &&
    !branch.startsWith('/') &&
    !branch.endsWith('/') &&
    !branch.includes('..') &&
    !branch.includes('//') &&
    !/[\x00-\x20\x7f~^:?*[\\]/.test(branch)
  )
}

function redirectOf(value: unknown): DomainRedirect {
  const r = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const to = typeof r.to === 'string' ? normalizeDomain(r.to) : ''
  if (!validDomain(to)) throw new Error('A redirect goes to a domain name, like example.com')
  const status = r.status === undefined || r.status === null ? 308 : r.status
  if (typeof status !== 'number' || !(DOMAIN_REDIRECT_STATUSES as readonly number[]).includes(status)) throw new Error('A domain redirects with 301, 302, 307 or 308')
  return { to, status }
}

function branchOf(value: unknown): string {
  const branch = typeof value === 'string' ? value.trim() : ''
  if (!validBranch(branch)) throw new Error(`${JSON.stringify(branch)} isn't a branch name`)
  return branch
}

/**
 * An op on the custom domains, checked and with only the fields it takes. In
 * `update`, a field that's absent stays absent and null stays null: the
 * control function reads them differently.
 */
export function checkDomainsOp(value: unknown): DomainsOp {
  const d = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const domain = () => {
    const name = typeof d.domain === 'string' ? normalizeDomain(d.domain) : ''
    if (!validDomainEntry(name)) throw new Error('Not a domain name like api.example.com or *.example.com')
    return name
  }
  const project = () => {
    if (typeof d.project !== 'string' || !PROJECT.test(d.project)) throw new Error('Not a valid project')
    return d.project
  }
  const given = (v: unknown) => v !== undefined
  switch (d.op) {
    case 'list':
      return given(d.project) && d.project !== null ? { op: 'list', project: project() } : { op: 'list' }
    case 'inspect':
    case 'remove':
    case 'check':
      return { op: d.op, domain: domain() }
    case 'add': {
      const redirect = given(d.redirect) && d.redirect !== null ? redirectOf(d.redirect) : undefined
      const branch = typeof d.branch === 'string' && d.branch.trim() ? branchOf(d.branch) : undefined
      if (redirect && branch) throw new Error('A domain either redirects or follows a branch, not both')
      return { op: 'add', domain: domain(), project: project(), ...(redirect ? { redirect } : {}), ...(branch ? { branch } : {}) }
    }
    case 'update': {
      const out: Extract<DomainsOp, { op: 'update' }> = { op: 'update', domain: domain() }
      if (given(d.redirect)) out.redirect = d.redirect === null ? null : redirectOf(d.redirect)
      if (given(d.branch)) out.branch = d.branch === null ? null : branchOf(d.branch)
      if (out.redirect && out.branch) throw new Error('A domain either redirects or follows a branch, not both')
      if (out.redirect === undefined && out.branch === undefined) throw new Error('Say what changes: a redirect, a branch, or neither to serve production')
      return out
    }
    default:
      throw new Error(`op: one of ${DOMAIN_OPS.join(', ')}`)
  }
}
