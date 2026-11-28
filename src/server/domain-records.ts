/*
 * What a custom domain needs at its DNS provider, worked out as the CLI does
 * (crates/cli/src/domains.rs, `records` and `check_domain`;
 * crates/common/src/routes.rs, `acme_delegation`): the registered domain by
 * the public suffix list, A records at the install's addresses for a
 * registered domain itself, a CNAME to `<project>.<base>` for a name under one,
 * and the `_acme-challenge` CNAME into the install's own zone, optional except
 * for a wildcard. No AWS here: the sample data uses it too.
 */

import { createHash } from 'node:crypto'
import { getDomain, getPublicSuffix } from 'tldts'

import type { DomainPlan, DomainRecord } from '../lib/data/types.ts'
import { domainFromInput, validDomainEntry } from '../lib/domains.ts'

/** The list's private section too (github.io, …), as the CLI's `psl` reads it. */
const PSL = { allowPrivateDomains: true }

/** The names kept for forkrail's own site (crates/cli/src/deploy.rs, `RESERVED_NAMES`): no project has them, so they may be domains. */
const RESERVED_NAMES = ['www', 'api', 'app', 'docs', 'dashboard', 'admin', 'status', 'mail']

const bareOf = (domain: string) => (domain.startsWith('*.') ? domain.slice(2) : domain)

/** The registered domain holding `name` (`example.co.uk` for `www.example.co.uk`); `name` itself when the list doesn't know its suffix. */
export function registeredDomain(name: string): string {
  return getDomain(name, PSL) ?? name
}

/**
 * Where `_acme-challenge.<domain>` is delegated, in the install's own zone:
 * the same for `example.com` and `*.example.com`. For `example.com` under
 * `forkrail.com` it's `c7b767492adfc8be._acme.forkrail.com`.
 */
export function acmeDelegation(domain: string, base: string): string {
  const digest = createHash('sha256').update(`forkrail-acme:${bareOf(domain)}`).digest('hex')
  return `${digest.slice(0, 16)}._acme.${base}`
}

/** The records `domain` of `project` needs, in the order the CLI prints them. */
export function domainRecords(domain: string, project: string, base: string, addresses: string[]): DomainRecord[] {
  const wildcard = domain.startsWith('*.')
  const bare = bareOf(domain)
  const registered = registeredDomain(bare)
  const relative = (fqdn: string) => {
    if (!fqdn.endsWith(registered)) return fqdn
    const rest = fqdn.slice(0, -registered.length).replace(/\.+$/, '')
    return rest || '@'
  }
  const out: DomainRecord[] = []
  if (!wildcard && bare === registered) {
    for (const address of addresses) out.push({ type: 'A', fqdn: domain, name: '@', value: address, purpose: 'serve', required: true })
  } else {
    out.push({ type: 'CNAME', fqdn: domain, name: relative(domain), value: `${project}.${base}`, purpose: 'serve', required: true })
  }
  const challenge = `_acme-challenge.${bare}`
  out.push({ type: 'CNAME', fqdn: challenge, name: relative(challenge), value: acmeDelegation(domain, base), purpose: 'certificate', required: wildcard })
  return out
}

/**
 * Why `domain` (normalised) can't be a custom domain, in the CLI's words; null if it can. A
 * renamed project may take `<its name>.<base>` (`renamedTo`): no other project can be called that.
 */
export function domainProblem(domain: string, base: string, renamedTo?: string | null): string | null {
  const bare = bareOf(domain)
  if (getPublicSuffix(bare, PSL) === bare) return `${bare} is a public suffix (like co.uk), not a domain anyone registers`
  const label = domain.endsWith(`.${base}`) ? domain.slice(0, -base.length - 1) : null
  const reserved = label !== null && (RESERVED_NAMES.includes(label) || label === renamedTo)
  if ((bare === base || bare.endsWith(`.${base}`)) && !reserved) return `${domain} is under ${base}, where projects get their hosts already`
  return null
}

/** The name usually added beside it: `www.<it>` for a registered domain, the registered domain for `www.<it>`; null for anything else. */
export function pairOf(domain: string): string | null {
  if (domain.startsWith('*.')) return null
  const registered = registeredDomain(domain)
  if (domain === registered) return `www.${domain}`
  if (domain === `www.${registered}`) return registered
  return null
}

/** Domains in the order they're listed: by registered domain, itself first, then the names under it, wildcards last. */
export function domainOrder(a: string, b: string) {
  const key = (name: string) => {
    const registered = registeredDomain(bareOf(name))
    return [registered, name === registered ? 0 : name.startsWith('*.') ? 2 : 1] as const
  }
  const [ra, ka] = key(a)
  const [rb, kb] = key(b)
  return ra.localeCompare(rb) || ka - kb || a.localeCompare(b)
}

/**
 * What adding `input` to `project` would take, from the install's custom
 * domains (`domains`) and the project's repository link (`git`): the name as
 * it would be added, why it can't be, the records it needs, the name usually
 * added beside it, and what the project's domains may do.
 */
export function planOf(
  input: string,
  project: string,
  base: string,
  addresses: string[],
  domains: Record<string, { project: string; redirect?: unknown }>,
  git?: { repo: string; production_branch: string } | null,
  renamedTo?: string | null,
): DomainPlan {
  const domain = domainFromInput(input)
  const valid = validDomainEntry(domain)
  const pair = valid ? pairOf(domain) : null
  return {
    domain,
    problem: !domain ? null : valid ? domainProblem(domain, base, renamedTo) : `${domain} isn't a domain name like api.example.com or *.example.com`,
    wildcard: domain.startsWith('*.'),
    registered: valid ? registeredDomain(bareOf(domain)) : bareOf(domain),
    pair: pair ? { name: pair, exists: pair in domains } : null,
    records: valid ? domainRecords(domain, project, base, addresses) : [],
    taken: domains[domain]?.project ?? null,
    git: git ? { repo: git.repo, branch: git.production_branch } : null,
    targets: [
      ...Object.entries(domains)
        .filter(([name, d]) => d.project === project && !d.redirect && !name.startsWith('*.'))
        .map(([name]) => name)
        .sort(domainOrder),
      `${project}.${base}`,
    ],
    base,
  }
}
