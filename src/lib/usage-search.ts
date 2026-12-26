import type { UsageEnv, UsagePeriodQuery, UsageQuery } from './data/types.ts'
import { isUsageEnv, normalizeUsagePeriodQuery, normalizeUsageQuery } from './usage.ts'

/*
 * The Usage page's search: what its route checks and loads by (routes/_app.usage.tsx), and what the page
 * (components/usage-page.tsx) reads back. Apart from the page, as a route's search sits in the router's main
 * file, which every page loads.
 */

export type BreakdownView = 'item' | 'project' | 'day'

export type UsageSearch = {
  item?: string
  period?: string
  from?: string
  to?: string
  env?: UsageEnv
  projects?: string
  view?: BreakdownView
}

const isView = (v: unknown): v is BreakdownView => v === 'item' || v === 'project' || v === 'day'

function parseProjectsParam(v: unknown): string[] {
  if (typeof v !== 'string' || !v.trim()) return []
  return [...new Set(v.split(',').map((s) => s.trim()).filter((s) => /^[a-z0-9-]{1,40}$/.test(s)))].sort()
}

export function periodFromSearch(s: UsageSearch): UsagePeriodQuery {
  return normalizeUsagePeriodQuery({ period: s.period, from: s.from, to: s.to })
}

export function queryFromSearch(s: UsageSearch): UsageQuery {
  return normalizeUsageQuery({
    period: s.period,
    from: s.from,
    to: s.to,
    env: s.env,
    projects: parseProjectsParam(s.projects),
  })
}

/** The route's `validateSearch`. */
export function validateUsageSearch(search: Record<string, unknown>): UsageSearch {
  const projects = parseProjectsParam(search.projects)
  const norm = normalizeUsageQuery({
    period: typeof search.period === 'string' ? search.period : undefined,
    from: typeof search.from === 'string' ? search.from : undefined,
    to: typeof search.to === 'string' ? search.to : undefined,
    env: isUsageEnv(search.env) ? search.env : undefined,
    projects,
  })
  return {
    ...(typeof search.item === 'string' && search.item ? { item: search.item } : {}),
    ...(norm.period ? { period: norm.period } : {}),
    ...(norm.from ? { from: norm.from } : {}),
    ...(norm.to ? { to: norm.to } : {}),
    ...(norm.env ? { env: norm.env } : {}),
    ...(norm.projects?.length ? { projects: norm.projects.join(',') } : {}),
    ...(isView(search.view) && search.view !== 'item' ? { view: search.view } : {}),
  }
}
