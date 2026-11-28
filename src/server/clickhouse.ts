/*
 * ClickHouse on the analytics box, over HTTPS as the read-only `reader`, the
 * way the CLI's `logs`, `stats` and `usage` reach it (crates/cli/src/analytics.rs).
 * The address and the self-signed certificate are in `state/analytics/`; the
 * certificate is pinned by its SHA-256, the password comes from SSM.
 *
 * On forkrail the box admits only the routers, so the connection goes through
 * the router (egress `analytics`): the runtime listens at
 * FORKRAIL_EGRESS_ANALYTICS and the router connects on to the box. TLS and the
 * pinned certificate stay end to end. Those connections close when the router
 * retires the worker, so a kept-alive one may be gone after a pause; a query
 * that fails on one is sent again on a new one.
 */

import https from 'node:https'
import { X509Certificate } from 'node:crypto'
import { gunzipSync } from 'node:zlib'

import { cached, getJson, getObject, secret } from './aws.ts'

type Endpoint = { public_ip: string; private_ip?: string; https_port: number; reader_user?: string; database?: string }

const connection = cached(10 * 60_000, async () => {
  const [endpoint, pem, password] = await Promise.all([
    getJson<Endpoint>('state/analytics/endpoint.json'),
    getObject('state/analytics/ca.pem'),
    secret('/forkrail/clickhouse/reader'),
  ])
  if (!endpoint) throw new Error('No analytics box: state/analytics/endpoint.json is missing')
  if (!pem) throw new Error('No certificate for the analytics box: state/analytics/ca.pem is missing')
  const pinned = new X509Certificate(pem).fingerprint256
  // Through the router on forkrail; inside the VPC the private address; from outside, the public one.
  const egress = process.env.FORKRAIL_EGRESS_ANALYTICS?.split(':')
  const host = egress
    ? egress[0]
    : process.env.FORKRAIL_CLICKHOUSE_PRIVATE
      ? (endpoint.private_ip ?? endpoint.public_ip)
      : endpoint.public_ip
  return {
    host,
    port: egress ? Number(egress[1]) : endpoint.https_port,
    database: endpoint.database ?? 'forkrail',
    authorization: `Basic ${Buffer.from(`${endpoint.reader_user ?? 'reader'}:${password}`).toString('base64')}`,
    agent: new https.Agent({
      keepAlive: true,
      // Pages run their queries side by side; each new socket costs a TLS handshake.
      maxSockets: 24,
      ca: pem,
      // The box is reached by address and its certificate is pinned, so no name is checked.
      checkServerIdentity: (_host, cert) => (cert.fingerprint256 === pinned ? undefined : new Error('The analytics box presented a different certificate')),
    }),
  }
})

export type Params = Record<string, string | number | string[] | number[]>

function encodeParam(v: string | number | string[] | number[]) {
  if (Array.isArray(v)) return `[${v.map((x) => (typeof x === 'number' ? String(x) : `'${x.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`)).join(',')}]`
  return String(v)
}

/** Rows of `sql`, which reads `{name:Type}` placeholders from `params`. */
export async function query<T>(sql: string, params: Params = {}): Promise<T[]> {
  try {
    return await attempt<T>(sql, params)
  } catch (e) {
    // A kept-alive connection closed under it (see above): queries only read, so once more.
    if ((e as { stale?: boolean }).stale) return attempt<T>(sql, params)
    throw e
  }
}

async function attempt<T>(sql: string, params: Params): Promise<T[]> {
  const c = await connection()
  const qs = new URLSearchParams({
    database: c.database,
    default_format: 'JSONEachRow',
    output_format_json_quote_64bit_integers: '0',
    output_format_json_quote_64bit_floats: '0',
    max_execution_time: '20',
    // Results are mostly JSON text: gzip makes them a fraction of the size, which
    // matters most far from us-east-1, where every extra round trip shows.
    enable_http_compression: '1',
  })
  for (const [k, v] of Object.entries(params)) qs.set(`param_${k}`, encodeParam(v))
  const text = await new Promise<string>((resolve, reject) => {
    const req = https.request(
      {
        host: c.host,
        port: c.port,
        path: `/?${qs}`,
        method: 'POST',
        agent: c.agent,
        timeout: 25_000,
        headers: { authorization: c.authorization, 'content-type': 'text/plain; charset=utf-8', 'accept-encoding': 'gzip' },
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (d: Buffer) => chunks.push(d))
        res.on('end', () => {
          let raw = Buffer.concat(chunks)
          if (res.headers['content-encoding'] === 'gzip') raw = gunzipSync(raw)
          const body = raw.toString('utf8')
          if ((res.statusCode ?? 500) >= 300) reject(new Error(`The analytics box answered ${res.statusCode}: ${body.trim().slice(0, 400)}`))
          else resolve(body)
        })
        res.on('error', reject)
      },
    )
    req.on('timeout', () => req.destroy(new Error('The analytics box took too long to answer')))
    req.on('error', (e: NodeJS.ErrnoException) => {
      if (req.reusedSocket && (e.code === 'ECONNRESET' || e.code === 'EPIPE')) return reject(Object.assign(e, { stale: true }))
      if (e.code !== 'ECONNREFUSED' && e.code !== 'ETIMEDOUT') return reject(e)
      const hint = process.env.FORKRAIL_EGRESS_ANALYTICS
        ? 'Does the router have the analytics egress target (FORKRAIL_EGRESS)?'
        : 'Is this machine allowed? deploy/aws/analytics.sh allow-me'
      reject(new Error(`Can't reach the analytics box (${e.code}). ${hint}`))
    })
    req.end(sql)
  })
  return text
    .split('\n')
    .filter((l) => l.length > 0)
    .map((l) => JSON.parse(l) as T)
}


/** The insert-only `buildlog` user's credentials, for builds' log lines (server/builds.ts). */
const buildlogAuth = cached(10 * 60_000, async () => {
  const password = await secret('/forkrail/clickhouse/buildlog')
  return `Basic ${Buffer.from(`buildlog:${password}`).toString('base64')}`
})

/**
 * Insert `rows` into `table` as `buildlog`, the one table that user may write.
 * Not retried: the caller's client sends the batch again, and readers take one
 * row of each (deployment, seq).
 */
export async function insertBuildLines(rows: Record<string, unknown>[]) {
  if (!rows.length) return
  const [c, authorization] = await Promise.all([connection(), buildlogAuth()])
  const qs = new URLSearchParams({ database: c.database, query: 'INSERT INTO build_logs FORMAT JSONEachRow', date_time_input_format: 'best_effort' })
  const body = rows.map((r) => JSON.stringify(r)).join('\n')
  await new Promise<void>((resolve, reject) => {
    const req = https.request(
      {
        host: c.host,
        port: c.port,
        path: `/?${qs}`,
        method: 'POST',
        agent: c.agent,
        timeout: 15_000,
        headers: { authorization, 'content-type': 'application/x-ndjson; charset=utf-8' },
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (d: Buffer) => chunks.push(d))
        res.on('end', () => {
          if ((res.statusCode ?? 500) >= 300) reject(new Error(`The analytics box answered ${res.statusCode}: ${Buffer.concat(chunks).toString('utf8').trim().slice(0, 300)}`))
          else resolve()
        })
        res.on('error', reject)
      },
    )
    req.on('timeout', () => req.destroy(new Error('The analytics box took too long to answer')))
    req.on('error', reject)
    req.end(body)
  })
}

/** Open a few connections ahead of the first page, so its queries don't each wait for a handshake. */
export async function warm(sockets = 6) {
  await Promise.all(Array.from({ length: sockets }, () => query('SELECT 1 AS x')))
}
