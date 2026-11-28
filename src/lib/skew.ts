/*
 * Skew protection's limits and checks, as forkrail's own (crates/cli/src/skew.rs
 * and crates/common/src/routes.rs): change one, change both. The control
 * function checks everything again.
 */

import { validDomainEntry } from './domains'

/** Twelve hours, from a deployment's creation. */
export const SKEW_DEFAULT_MAX_AGE_S = 12 * 3_600
/** A minute, up to the longest a retention policy keeps a deployment (ten years). */
export const SKEW_MAX_AGE_RANGE = [60, 3_650 * 86_400] as const
/** Sites allowed to send skew-protected requests from elsewhere. */
export const SKEW_MAX_ALLOWED_DOMAINS = 12
/**
 * A new project's first deployment that succeeds turns it on, whatever its
 * framework (the author's decision, 2026-11-16; crates/cli/src/skew.rs
 * `ON_FOR_NEW_PROJECTS`).
 */
export const SKEW_ON_FOR_NEW_PROJECTS = true
/** The frameworks whose pages name their deployment in requests by themselves, by the name a deployment records. */
export const SKEW_FRAMEWORKS = ['Next.js', 'SvelteKit', 'Qwik', 'Astro', 'Nuxt', 'React Router'] as const

/** `https://App.Example.com:8443/x` as `app.example.com`; `*.Example.com` as `*.example.com`. */
export function normalizeSkewDomain(text: string) {
  const t = text.trim()
  const rest = t.includes('://') ? t.slice(t.indexOf('://') + 3) : t
  const authority = rest.split(/[/?#]/)[0] ?? ''
  const host = (h: string) => h.replace(/:\d+$/, '').replace(/\.$/, '').toLowerCase()
  if (authority === '*') return '*'
  return authority.startsWith('*.') ? `*.${host(authority.slice(2))}` : host(authority)
}

/** `*`, `localhost`, a domain name, or one wildcard label deep. */
export const validSkewDomain = (d: string) => d === '*' || d === 'localhost' || validDomainEntry(d)

/** Seconds in words: "12 hours", "7 days", "90 minutes". */
export function ageWords(s: number) {
  const plural = (n: number, unit: string) => `${n.toLocaleString('en-US')} ${unit}${n === 1 ? '' : 's'}`
  if (s % 86_400 === 0) return plural(s / 86_400, 'day')
  if (s % 3_600 === 0) return plural(s / 3_600, 'hour')
  if (s % 60 === 0) return plural(s / 60, 'minute')
  return plural(s, 'second')
}

/** A change to skew protection as control's `settings` takes it; absent leaves a setting, null puts it back. */
export type SkewChange = { skew_protection?: boolean; skew_max_age_s?: number | null; skew_threshold?: string | null; skew_allowed_domains?: string[] }

const DEPLOYMENT_ID = /^[0-9a-f]{8}$/

/**
 * A skew protection change, checked as the CLI checks one (`skew::Change::check`),
 * its domains normalised; throws what's wrong. The control function checks again.
 */
export function checkSkewChange(c: { enabled?: unknown; maxAgeS?: unknown; threshold?: unknown; allowedDomains?: unknown }): SkewChange {
  const out: SkewChange = {}
  if (c.enabled !== undefined) {
    if (typeof c.enabled !== 'boolean') throw new Error('skew protection: on (true) or off (false)')
    out.skew_protection = c.enabled
  }
  if (c.maxAgeS !== undefined) {
    const [lo, hi] = SKEW_MAX_AGE_RANGE
    if (c.maxAgeS !== null && (typeof c.maxAgeS !== 'number' || !Number.isInteger(c.maxAgeS) || c.maxAgeS < lo || c.maxAgeS > hi)) {
      throw new Error(`skew protection's maximum age: from 1 minute to ${hi / 86_400} days`)
    }
    out.skew_max_age_s = c.maxAgeS as number | null
  }
  if (c.threshold !== undefined) {
    if (c.threshold !== null && (typeof c.threshold !== 'string' || !DEPLOYMENT_ID.test(c.threshold))) throw new Error(`${JSON.stringify(c.threshold)} isn't a deployment id`)
    out.skew_threshold = c.threshold as string | null
  }
  if (c.allowedDomains !== undefined) {
    if (!Array.isArray(c.allowedDomains) || !c.allowedDomains.every((d) => typeof d === 'string')) throw new Error('allowed domains: a list of domain names')
    // Refused before any work: a list this long can't come down to the most there may be.
    if (c.allowedDomains.length > 4 * SKEW_MAX_ALLOWED_DOMAINS) throw new Error(`at most ${SKEW_MAX_ALLOWED_DOMAINS} allowed domains for cross-site requests, not ${c.allowedDomains.length}`)
    const list: string[] = []
    for (const d of (c.allowedDomains as string[]).map(normalizeSkewDomain).filter(Boolean)) {
      if (!validSkewDomain(d)) throw new Error(`allowed domain ${JSON.stringify(d)}: a domain name (app.example.com), a wildcard one label deep (*.example.com), or * for every site`)
      if (!list.includes(d)) list.push(d)
    }
    if (list.length > SKEW_MAX_ALLOWED_DOMAINS) throw new Error(`at most ${SKEW_MAX_ALLOWED_DOMAINS} allowed domains for cross-site requests, not ${list.length}`)
    out.skew_allowed_domains = list
  }
  return out
}
