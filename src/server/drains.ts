/*
 * A project's drains as the Drains page and `forkrail drains ls` read them: the list from the
 * control function (crates/cli/src/drains.rs, never a secret or a header's value), each with what
 * it delivered over the last day from `forkrail.drain_deliveries`, which the routers write
 * (crates/router/src/drains.rs).
 */

import { control } from './control.ts'
import { DELIVERIES_SQL, type DeliveryRow, type Drain, type DrainList, deliveriesOf } from '../lib/drains.ts'

const DAY = 24 * 60 * 60_000

/** Whether the routers record deliveries here yet: the table and its columns (an older log server has none). */
async function recorded(): Promise<boolean> {
  const { query } = await import('./clickhouse.ts')
  const rows = await query<{ n: number }>(
    `SELECT count() AS n FROM system.columns AS c WHERE c.database = currentDatabase() AND c.table = 'drain_deliveries' AND c.name IN ('drain', 'ok', 'test', 'dropped')`,
  )
  return Number(rows[0]?.n) === 4
}

/** The project's drains from the control function, each with its last day of deliveries. */
export async function listDrains(project: string, actor: string, via: 'dashboard' | 'cli', role?: string): Promise<DrainList> {
  const r = await control<{ drains: Drain[] }>({ action: 'drains', op: 'list', project }, actor, via, role)
  if (!r.ok) throw new Error(r.error)
  const now = Date.now()
  const drains = r.result.drains
  const by = new Map<string, DeliveryRow>()
  if (drains.length) {
    try {
      if (await recorded()) {
        const { query } = await import('./clickhouse.ts')
        const rows = await query<DeliveryRow>(DELIVERIES_SQL, { project, drains: drains.map((d) => d.id), from: now - DAY, hour: now - DAY / 24 })
        for (const row of rows) by.set(row.drain, row)
      }
    } catch {
      // Unread: the list stands, each drain's state unknown.
    }
  }
  return { drains: drains.map((d) => ({ ...d, deliveries: by.has(d.id) ? deliveriesOf(by.get(d.id)!) : null })), now }
}
