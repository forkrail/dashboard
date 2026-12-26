/*
 * Deployments' build logs (crates/cli/src/report.rs, track.rs).
 *
 * While a deployment builds, whatever builds it sends its lines here every half
 * second (`POST /api/builds/<id>/log`, routes/api.builds.$id.log.ts), with the
 * key the deployment was recorded with: the record keeps the key's SHA-256, so
 * only that build can write that deployment's log, and only while it runs (and
 * two minutes after, for its last lines). The lines go into ClickHouse as the
 * insert-only `buildlog` user, env var values already hidden by the sender.
 *
 * Pages read a log from ClickHouse while it's being written, and from the copy
 * the build keeps in S3 once it ends, which has every line.
 */

import { createHash, timingSafeEqual } from 'node:crypto'
import { gunzipSync } from 'node:zlib'

import type { BuildLogLine, BuildLogPage } from '../lib/data/types.ts'
import { getBytes } from './aws.ts'
import { insertBuildLines, query } from './clickhouse.ts'
import { type DeploymentRecord, freshRecord, statusNow } from './state.ts'

const ID = /^[0-9a-f]{8}$/
const KEY = /^Bearer ([0-9a-f]{64})$/
const STREAMS = new Set(['forkrail', 'stdout', 'stderr', 'step'])
/** Lines a build may still send after it ends: those it wrote while finishing. */
const GRACE_MS = 2 * 60_000
export const MAX_BODY_BYTES = 1024 * 1024
const MAX_LINES = 5_000
/** The sender cuts lines at 64 KB, plus its note. */
const MAX_TEXT = 64 * 1024 + 64
/** 4 MB of short lines, the most a build log keeps. */
const MAX_SEQ = 1_000_000
const PAGE = 5_000

type Answer = { status: number; message: string }

/** The deployment's record, if `authorization` carries its key and its log is still being written; else why not. */
async function keyed(id: string, authorization: string | null): Promise<{ record: DeploymentRecord } | Answer> {
  if (!ID.test(id)) return { status: 404, message: 'no such deployment' }
  const key = KEY.exec(authorization ?? '')?.[1]
  if (!key) return { status: 401, message: 'a key is needed' }
  const record = await freshRecord(id)
  const wanted = record?.log?.key_sha256
  if (!record || !wanted || !/^[0-9a-f]{64}$/.test(wanted)) return { status: 404, message: 'no such deployment, or it keeps no log' }
  const got = createHash('sha256').update(key).digest()
  if (!timingSafeEqual(got, Buffer.from(wanted, 'hex'))) return { status: 401, message: 'wrong key' }
  if (!writable(record)) return { status: 409, message: 'the deployment has ended' }
  return { record }
}

/**
 * How far a deployment's log has got: its last line's number and its size, as the build's report
 * counts them (crates/cli/src/report.rs). A build sent again on the large builder, after the first
 * ran out of memory (crates/cli/src/remote.rs `again_large`), goes on from there.
 */
export async function logSoFar(id: string, authorization: string | null): Promise<Answer & { seq?: number; bytes?: number }> {
  const checked = await keyed(id, authorization)
  if (!('record' in checked)) return checked
  const rows = await query<{ seq: number; bytes: number }>(
    `SELECT max(l.seq) AS seq, sum(length(l.text)) AS bytes
       FROM (SELECT seq, any(text) AS text FROM build_logs WHERE deployment = {id:String} GROUP BY seq) AS l`,
    { id },
  )
  return { status: 200, message: 'ok', seq: Number(rows[0]?.seq ?? 0), bytes: Number(rows[0]?.bytes ?? 0) }
}

/**
 * A request's body as text, or null once it passes `MAX_BODY_BYTES` (bytes, as
 * they arrive: a missing or false Content-Length doesn't get more read).
 */
export async function bodyUpTo(request: Request): Promise<string | null> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return null
  if (!request.body) return ''
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let n = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    n += value.length
    if (n > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * A batch of lines from a build: its key checked against its record before the
 * body is read (`read`, null when it's too large), then into ClickHouse.
 */
export async function acceptLines(id: string, authorization: string | null, read: () => Promise<string | null>): Promise<Answer> {
  const checked = await keyed(id, authorization)
  if (!('record' in checked)) return checked
  const { record } = checked
  const body = await read()
  if (body === null) return { status: 413, message: 'at most 1 MB a request' }

  let lines: unknown
  try {
    lines = (JSON.parse(body) as { lines?: unknown }).lines
  } catch {
    return { status: 400, message: 'not JSON' }
  }
  if (!Array.isArray(lines) || lines.length > MAX_LINES) return { status: 400, message: `lines: an array of at most ${MAX_LINES}` }
  const rows = []
  for (const l of lines as Record<string, unknown>[]) {
    const { seq, t, stream, text } = l ?? {}
    if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 1 || seq > MAX_SEQ) return { status: 400, message: 'seq: a whole number from 1' }
    if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) return { status: 400, message: 't: Unix milliseconds' }
    if (typeof stream !== 'string' || !STREAMS.has(stream)) return { status: 400, message: 'stream: forkrail, stdout, stderr or step' }
    if (typeof text !== 'string' || text.length > MAX_TEXT) return { status: 400, message: 'text: a string of at most 64 KB' }
    // Its deployment's environment, for drains: a building deployment isn't in the routing table
    // yet. A log server without the column skips it (users.xml's buildlog profile).
    rows.push({ deployment: id, project: record.project, seq, time: new Date(t).toISOString(), stream, text, environment: record.target })
  }
  await insertBuildLines(rows)
  return { status: 200, message: 'ok' }
}

/** Whether the build may still write: while it runs, and shortly after. */
function writable(r: DeploymentRecord) {
  const status = statusNow(r)
  if (status === 'queued' || status === 'building') return true
  const ended = r.ended_at ? Date.parse(r.ended_at) : NaN
  return Number.isFinite(ended) && Date.now() - ended < GRACE_MS
}

/** Logs kept in S3 never change: the last few read are kept here, up to this many lines in all. */
const keptLogs = new Map<string, BuildLogLine[]>()
const KEPT_LINES = 200_000
let keptLines = 0

async function keptLog(key: string): Promise<BuildLogLine[] | null> {
  const hit = keptLogs.get(key)
  if (hit) return hit
  const bytes = await getBytes(key)
  if (!bytes) return null
  const lines = gunzipSync(bytes)
    .toString('utf8')
    .split('\n')
    .filter((l) => l.length > 0)
    .map((l) => JSON.parse(l) as BuildLogLine)
  // A long log is read again each time rather than kept: a few of them would fill the function's memory.
  if (lines.length > KEPT_LINES / 4) return lines
  keptLogs.set(key, lines)
  keptLines += lines.length
  while (keptLogs.size > 20 || keptLines > KEPT_LINES) {
    const oldest = keptLogs.keys().next().value!
    keptLines -= keptLogs.get(oldest)!.length
    keptLogs.delete(oldest)
  }
  return lines
}

/**
 * A deployment's log after line `after`, a page at a time. `complete` once the
 * deployment has ended and every line is here, so the page stops asking.
 */
export async function buildLog(id: string, after: number): Promise<BuildLogPage> {
  const record = await freshRecord(id)
  if (!record?.log) return { lines: [], more: false, complete: true, kept: false, status: record ? statusNow(record) : null }
  const status = statusNow(record)
  const kept = record.log.kept ? await keptLog(record.log.kept).catch(() => null) : null
  if (kept) {
    const rest = kept.filter((l) => l.seq > after)
    return { lines: rest.slice(0, PAGE), more: rest.length > PAGE, complete: rest.length <= PAGE, kept: true, status }
  }
  const lines = await query<BuildLogLine>(
    `SELECT seq, toUnixTimestamp64Milli(time) AS t, stream, text
       FROM build_logs
      WHERE deployment = {id:String} AND seq > {after:UInt32}
      ORDER BY seq
      LIMIT 1 BY seq
      LIMIT ${PAGE + 1}`,
    { id, after },
  )
  const more = lines.length > PAGE
  // Ended, past the time its last lines could come, and no copy in S3: what's here is all there is.
  const over = !(status === 'queued' || status === 'building') && !writable(record)
  return { lines: lines.slice(0, PAGE), more, complete: over && !more, kept: false, status }
}
