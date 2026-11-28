/**
 * Domains just added or removed from this page, shown as such at once and for
 * a little while after: the server that answers the next look may still have
 * the routing table from before the change (Lambda runs several), and a domain
 * shouldn't vanish and come back meanwhile.
 */
import type { DomainView } from '../server/control'
import type { Domain, DomainRecord } from './data/types'

/** How long a change outweighs what a look answers. */
const HOLD_MS = 15_000

const added = new Map<string, { domain: Domain; until: number }>()
const removed = new Map<string, number>()

/** A domain as the page shows it before its first look: what it does and the records it needs; its DNS still to be looked up. */
export function placeholder(view: DomainView): Domain {
  return {
    name: view.name,
    project: view.project,
    kind: 'custom',
    mode: view.redirect
      ? { kind: 'redirect', to: view.redirect.to, status: view.redirect.status ?? 308 }
      : view.branch
        ? { kind: 'branch', branch: view.branch }
        : { kind: 'production' },
    wildcard: view.name.startsWith('*.'),
    config: 'checking',
    certificate: view.has_certificate ? 'issued' : 'none',
    serves: view.serves ?? null,
    records: view.records as DomainRecord[],
    dns: { pointsHere: false, cname: null, addresses: [], delegated: false, cloudflare: false, proxied: false, problem: null, zone: null, host: null },
    cert: null,
    check: null,
    checkRequestedAt: null,
    addedAt: Date.now(),
    addedBy: view.added_by ?? null,
  }
}

export function noteAdded(domain: Domain) {
  removed.delete(domain.name)
  added.set(domain.name, { domain, until: Date.now() + HOLD_MS })
}

export function noteRemoved(name: string) {
  added.delete(name)
  removed.set(name, Date.now() + HOLD_MS)
}

/** `domains` as a look answered them, with this page's recent changes on top: `project` narrows them to one project's. */
export function withChanges(domains: Domain[], project?: string): Domain[] {
  const now = Date.now()
  for (const [name, entry] of added) if (entry.until < now) added.delete(name)
  for (const [name, until] of removed) if (until < now) removed.delete(name)
  if (!added.size && !removed.size) return domains
  let out = removed.size ? domains.filter((d) => !removed.has(d.name)) : domains
  for (const { domain } of added.values()) {
    if (project && domain.project !== project) continue
    if (out.some((d) => d.name === domain.name)) continue
    // First among its project's domains, as a new one is looked for.
    const at = out.findIndex((d) => d.project === domain.project)
    out = at < 0 ? [domain, ...out] : [...out.slice(0, at), domain, ...out.slice(at)]
  }
  return out
}
