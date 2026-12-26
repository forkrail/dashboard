/*
 * Drains with sample data (`FORKRAIL_DATA=sample`): two made-up drains a project, one delivering
 * and one failing, kept in memory while the server runs, so the page can be looked at and tried.
 * Nothing is sent anywhere. A project called `weather` has none.
 */

import type { ControlResult } from './control.ts'
import type { Deliveries, Drain, DrainList, DrainsOp, Tested } from '../lib/drains.ts'

const HOUR = 60 * 60_000

type Kept = Drain & { deliveries: Deliveries | null }

const kept = new Map<string, Kept[]>()

const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('')

function seed(project: string, now: number): Kept[] {
  if (project === 'weather') return []
  return [
    {
      id: 'drn_5f1c0a9e2b7d4c13',
      name: 'Datadog',
      type: 'log',
      url: 'https://http-intake.logs.datadoghq.com/api/v2/logs?ddsource=forkrail',
      format: 'json',
      gzip: true,
      sources: [],
      environments: ['production'],
      sample: 100,
      headers: ['DD-API-KEY'],
      paused: false,
      created_at: new Date(now - 12 * 24 * HOUR).toISOString(),
      created_by: 'mara',
      test: null,
      deliveries: { records: 1_284_310, bytes: 1_942_000_000, delivered: 86_190, failed: 0, hourDelivered: 3_598, hourFailed: 0, dropped: 0, lastAt: now - 1_400, lastOk: true, lastStatus: 202, lastError: '', lastDeliveredAt: now - 1_400 },
    },
    {
      id: 'drn_a83e6d10c4f29b57',
      name: 'Axiom analytics',
      type: 'analytics',
      url: 'https://api.axiom.co/v1/datasets/web-events/ingest',
      format: 'ndjson',
      gzip: false,
      sources: [],
      environments: [],
      sample: 50,
      headers: ['Authorization'],
      paused: false,
      created_at: new Date(now - 3 * 24 * HOUR).toISOString(),
      created_by: 'jon',
      test: null,
      deliveries: { records: 41_920, bytes: 38_700_000, delivered: 2_870, failed: 14, hourDelivered: 0, hourFailed: 14, dropped: 0, lastAt: now - 52_000, lastOk: false, lastStatus: 401, lastError: '', lastDeliveredAt: now - 2 * HOUR },
    },
  ]
}

function of(project: string, now: number): Kept[] {
  if (!kept.has(project)) kept.set(project, seed(project, now))
  return kept.get(project)!
}

const ok = <T>(result: T): ControlResult<T> => ({ ok: true, result }) as ControlResult<T>
const no = (error: string) => ({ ok: false, error }) as ControlResult<never>
const view = ({ deliveries: _d, ...d }: Kept): Drain => d

/** Tests asked for: the first answer is pending, then delivered (or the drain's own failure). */
const tests = new Map<string, { at: number; drain: string; project: string }>()

export async function run(data: DrainsOp, login: string): Promise<ControlResult<unknown>> {
  const now = Date.now()
  const list = of(data.project, now)
  const find = (id: string) => list.find((d) => d.id === id)
  switch (data.op) {
    case 'list': {
      const answer: DrainList = { drains: list.map((d) => ({ ...d })), now }
      return ok(answer)
    }
    case 'create': {
      if (list.length >= 5) return no('A project has at most 5 drains.')
      const { op: _op, project: _p, secret, headers, ...settings } = data
      const test = { id: hex(16), at: now }
      const d: Kept = { id: `drn_${hex(16)}`, ...settings, headers: headers.map((h) => h.name), paused: false, created_at: new Date(now).toISOString(), created_by: login, test, deliveries: null }
      list.push(d)
      tests.set(test.id, { at: now, drain: d.id, project: data.project })
      return ok({ drain: view(d), secret: secret ?? hex(48) })
    }
    case 'update': {
      const d = find(data.id)
      if (!d) return no('No such drain in this project.')
      const { op: _op, project: _p, id: _id, secret: _s, headers, ...changes } = data
      Object.assign(d, changes, headers ? { headers: headers.map((h) => h.name) } : {})
      return ok({ drain: view(d) })
    }
    case 'delete': {
      const at = list.findIndex((d) => d.id === data.id)
      if (at < 0) return no('No such drain in this project.')
      list.splice(at, 1)
      return ok({ deleted: data.id })
    }
    case 'test': {
      const d = find(data.id)
      if (!d) return no('No such drain in this project.')
      const id = hex(16)
      d.test = { id, at: now }
      tests.set(id, { at: now, drain: d.id, project: data.project })
      return ok({ test: id })
    }
    case 'tested': {
      const t = tests.get(data.test)
      if (!t || t.drain !== data.id) return ok({ pending: false, ok: false, error: 'this test was replaced by a newer one' } satisfies Tested)
      if (now - t.at < 1_500) return ok({ pending: true } satisfies Tested)
      const failing = find(data.id)?.deliveries?.lastOk === false
      return ok((failing ? { pending: false, ok: false, status: 401, ms: 184, at: t.at + 900 } : { pending: false, ok: true, status: 200, ms: 212, at: t.at + 900 }) satisfies Tested)
    }
  }
}
