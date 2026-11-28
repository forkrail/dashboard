/*
 * The dashboard's own database: Postgres on the analytics box, beside
 * ClickHouse (deploy/aws/analytics.sh postgres). It holds people, teams,
 * members and sessions; logs and metrics stay in ClickHouse, and what the
 * routers serve stays in S3.
 *
 * On forkrail the box is reached through the router (egress `postgres`): the
 * runtime gives this app FORKRAIL_EGRESS_POSTGRES=127.0.0.1:<port> and carries
 * each connection to the router, which connects to the box. TLS runs end to end
 * inside that, so the name isn't checked; the box's own certificate is pinned,
 * as for ClickHouse. On a laptop the box is reached at its public address (it
 * admits this machine after `analytics.sh allow-me`).
 *
 * A worker's connections end whenever its router retires it, which is after a
 * few idle milliseconds, so a kept connection is often dead by the next request.
 * `db` therefore tries its work once more on a fresh connection when the first
 * died under it. Everything passed to `db` must be safe to run twice.
 */

import { X509Certificate } from 'node:crypto'

import postgres from 'postgres'

import { getJson, getObject, secret } from './aws.ts'
import { MIGRATIONS } from './migrations.ts'

export type Sql = postgres.Sql
/** A connection or a transaction on one: what a query can be written against. */
export type Query = postgres.Sql | postgres.TransactionSql

type Endpoint = { private_ip?: string; public_ip: string; postgres_port?: number; postgres_database?: string; postgres_user?: string }

const PASSWORD_PARAM = '/forkrail/web/postgres'
const onLambda = !!process.env.AWS_LAMBDA_FUNCTION_NAME
/** For development only: keep the tables in another schema, so tests never touch the real ones. */
const SCHEMA = onLambda ? undefined : process.env.FORKRAIL_POSTGRES_SCHEMA
/** Any number, the same in every dashboard: one server migrates at a time. */
const MIGRATION_LOCK = 7_305_001

/** Whether this server has a way to the database at all. */
export function reachable() {
  return !onLambda || !!process.env.FORKRAIL_EGRESS_POSTGRES
}

async function connect(): Promise<Sql> {
  if (!reachable()) {
    throw new Error("This deployment can't reach Postgres: its project needs the egress target `postgres` (forkrail project <name> --egress analytics,postgres) and its router the target's address.")
  }
  const [endpoint, pem, password] = await Promise.all([getJson<Endpoint>('state/analytics/endpoint.json'), getObject('state/analytics/ca.pem'), secret(PASSWORD_PARAM)])
  if (!endpoint?.postgres_port || !pem) throw new Error('This install has no Postgres yet: deploy/aws/analytics.sh postgres sets it up.')
  if (SCHEMA && !/^[a-z_][a-z0-9_]{0,40}$/.test(SCHEMA)) throw new Error('FORKRAIL_POSTGRES_SCHEMA: lowercase letters, digits and _')
  const pinned = new X509Certificate(pem).fingerprint256
  const egress = process.env.FORKRAIL_EGRESS_POSTGRES?.split(':')
  const host = egress ? egress[0] : process.env.FORKRAIL_CLICKHOUSE_PRIVATE ? (endpoint.private_ip ?? endpoint.public_ip) : endpoint.public_ip
  return postgres({
    host,
    port: egress ? Number(egress[1]) : endpoint.postgres_port,
    database: endpoint.postgres_database ?? 'forkrail',
    username: endpoint.postgres_user ?? 'forkrail_web',
    password,
    ssl: {
      ca: pem,
      checkServerIdentity: (_host: string, cert: { fingerprint256: string }) =>
        cert.fingerprint256 === pinned ? undefined : new Error('The analytics box presented a different certificate'),
    },
    // Few and short-lived: a worker serves a handful of requests at once, and its connections
    // die with it. Postgres allows this user 50 in all.
    max: 3,
    idle_timeout: 20,
    max_lifetime: 10 * 60,
    connect_timeout: 10,
    onnotice: () => {},
    connection: { application_name: 'forkrail-dashboard', ...(SCHEMA ? { search_path: SCHEMA } : {}) },
    // Ids fit a JavaScript number with room to spare (GitHub's are below 2^32).
    types: { bigint: { to: 20, from: [20], parse: (x: string) => Number(x), serialize: (x: number) => String(x) } },
  })
}

/** Bring the tables up to this server's steps. One query when there's nothing to do. */
async function migrate(sql: Sql) {
  let at = 0
  try {
    at = (await sql`SELECT coalesce(max(version), 0) AS at FROM schema_migrations`)[0].at
  } catch (e) {
    // 42P01: no such table yet (a new database). 3F000: nor its schema.
    if (!['42P01', '3F000'].includes((e as { code?: string }).code ?? '')) throw e
  }
  if (at >= MIGRATIONS.length) return
  await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK})`
    if (SCHEMA) await tx.unsafe(`CREATE SCHEMA IF NOT EXISTS ${SCHEMA}`)
    await tx`CREATE TABLE IF NOT EXISTS schema_migrations (version int PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`
    const done: number = (await tx`SELECT coalesce(max(version), 0) AS at FROM schema_migrations`)[0].at
    for (const [i, step] of MIGRATIONS.entries()) {
      if (i + 1 <= done) continue
      await tx.unsafe(step.sql)
      await tx`INSERT INTO schema_migrations (version, name) VALUES (${i + 1}, ${step.name})`
    }
  })
}

let pool: Promise<Sql> | null = null
function ready(): Promise<Sql> {
  pool ??= connect()
    .then(async (sql) => {
      await migrate(sql)
      return sql
    })
    .catch((e) => {
      pool = null
      throw e
    })
  return pool
}

/** Errors that mean the connection died, not that the work was wrong. */
function connectionLost(e: unknown) {
  const code = (e as { code?: string }).code ?? ''
  return ['CONNECTION_CLOSED', 'CONNECTION_ENDED', 'CONNECTION_DESTROYED', 'ECONNRESET', 'EPIPE'].includes(code)
}

/**
 * Run `work` against the database, once more on a new connection if the first
 * died under it. `work` must be safe to run twice: single statements, upserts,
 * or a transaction that changes nothing unless it commits.
 */
export async function db<T>(work: (sql: Sql) => Promise<T>): Promise<T> {
  const sql = await ready()
  try {
    return await work(sql)
  } catch (e) {
    // A changed password: read it again on the next call.
    if ((e as { code?: string }).code === '28P01') pool = null
    if (!connectionLost(e)) throw e
    return work(sql)
  }
}

/** Close the connections (scripts and tests; a server never needs to). */
export async function close() {
  const sql = await pool?.catch(() => null)
  pool = null
  await sql?.end({ timeout: 2 })
}
