/*
 * Spend protection's figures for the pages (C15): the settings from the
 * routing table, as the routers read them, and the month's metered spend from
 * the routers' ledger in ClickHouse (`usage_1h`, written as it's spent:
 * crates/router/src/spend.rs). A change goes through the control function
 * (crates/cli/src/spend.rs), never straight to the table.
 *
 * The ledger is at list price, every cost the install's usage makes as it
 * happens (no free allowances), which is what the budgets are checked against.
 * What runs for the team without passing a router (storage, the tables,
 * control and forkrail's other functions) the guard counts from AWS's numbers
 * into `state/spend/own.json` (crates/guard/src/own.rs); the routers add it to
 * the month, and so does this.
 * The routers see their own last seconds sooner than this does: a page is at
 * most about ten seconds behind them.
 */

import { cached, getJson } from './aws.ts'
import { query } from './clickhouse.ts'
import type { Routes } from './state.ts'
import type { SpendMonth, SpendView } from '../lib/spend.ts'

const NANO = 1e9

/** `202611` for a time (UTC), as the table's months are. */
const yyyymm = (now: number) => {
  const d = new Date(now)
  return d.getUTCFullYear() * 100 + d.getUTCMonth() + 1
}

/** The settings as the control function's `get` gives them (crates/cli/src/spend.rs `view`). */
export function spendView(routes: Routes): SpendView {
  return {
    install_dollars: routes.spend ? routes.spend.budget_n / NANO : null,
    install_auto: !!routes.spend?.auto,
    projects: Object.entries(routes.projects ?? {})
      .filter(([, p]) => p.spend)
      .map(([project, p]) => {
        const s = p.spend!
        return {
          project,
          ...(s.budget_n != null ? { budget_dollars: s.budget_n / NANO } : {}),
          ...(s.paused ? { paused: s.paused } : {}),
          ...(s.exempt ? { exempt: true } : {}),
          ...(s.builds && s.builds.month === yyyymm(Date.now()) && s.builds.cost_n > 0 ? { builds_dollars: s.builds.cost_n / NANO } : {}),
        }
      })
      .sort((a, b) => a.project.localeCompare(b.project)),
  }
}

/** The calendar month (UTC) `now` is in: its name and bounds. */
export function monthAround(now: number) {
  const d = new Date(now)
  const from = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)
  const to = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
  return { month: new Date(from).toISOString().slice(0, 7), from, to }
}

type Row = { project: string; meter: string; n: number }

/** `state/spend/own.json` as the guard writes it (crates/guard/src/own.rs `Own`): nano-dollars. */
type Own = { at: number; month: number; parts: Record<string, number>; projects: Record<string, number> }

/** forkrail's own costs this month, as the guard counted them; null if there are none to add. */
async function own(now: number): Promise<Own | null> {
  const d = new Date(now)
  const got = await getJson<Own>('state/spend/own.json').catch(() => null)
  return got && got.month === d.getUTCFullYear() * 100 + d.getUTCMonth() + 1 ? got : null
}

async function read(now: number): Promise<SpendMonth> {
  const span = monthAround(now)
  const empty: SpendMonth = { ...span, projects: {}, hour: {}, meters: {}, read: false }
  try {
    const [month, hour, mine] = await Promise.all([
      query<Row>(
        `SELECT project, meter, toInt64(sum(cost_n)) AS n
         FROM usage_1h
         WHERE hour >= toStartOfMonth(now('UTC'))
         GROUP BY project, meter`,
      ),
      query<{ project: string; n: number }>(
        `SELECT project, toInt64(sum(cost_n)) AS n
         FROM usage
         WHERE time > now('UTC') - 3600
         GROUP BY project`,
      ),
      own(now),
    ])
    const projects: Record<string, number> = {}
    const meters: Record<string, number> = {}
    for (const r of month) {
      const usd = Number(r.n) / NANO
      projects[r.project] = (projects[r.project] ?? 0) + usd
      meters[r.meter] = (meters[r.meter] ?? 0) + usd
    }
    for (const [project, n] of Object.entries(mine?.projects ?? {})) projects[project] = (projects[project] ?? 0) + n / NANO
    for (const [part, n] of Object.entries(mine?.parts ?? {})) meters[part] = (meters[part] ?? 0) + n / NANO
    return { ...span, projects, meters, hour: Object.fromEntries(hour.map((r) => [r.project, Number(r.n) / NANO])), read: true }
  } catch (e) {
    const message = (e as Error).message
    // A database from before spend protection: its tables come with the schema (deploy/aws/analytics.sh schema).
    const missing = /UNKNOWN_TABLE|doesn't exist|Unknown table/i.test(message)
    return { ...empty, error: missing ? "The ledger's tables aren't in the database yet: apply the schema (deploy/aws/analytics.sh schema)." : message }
  }
}

/** Kept 5 s: the banner on every page and Settings → Spend share one read. */
export const spendMonth = cached(5_000, () => read(Date.now()), 5_000)
