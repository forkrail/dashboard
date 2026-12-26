/*
 * AWS clients for the dashboard's server. On Lambda they use the function's
 * role; on a laptop, the `forkrail` profile (an `aws login` session), or
 * whatever FORKRAIL_AWS_PROFILE names. Everything here only reads.
 */

import { S3Client, GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3'
import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm'
import { STSClient, GetCallerIdentityCommand } from '@aws-sdk/client-sts'
import { fromNodeProviderChain } from '@aws-sdk/credential-providers'

/** Where the install keeps its state: every deployment's environment names it; before it did, us-east-1. */
export const HOME_REGION = process.env.FORKRAIL_HOME_REGION ?? 'us-east-1'

const onLambda = !!process.env.AWS_LAMBDA_FUNCTION_NAME
const profile = process.env.FORKRAIL_AWS_PROFILE ?? (onLambda || process.env.AWS_ACCESS_KEY_ID ? undefined : 'forkrail')

export const credentials = fromNodeProviderChain(profile ? { profile } : {})

/**
 * How often a call to the dashboard's tables is tried in all. The SDK's own three run out within
 * half a second, which a short fault of the table's service outlasts (ride-out.ts); five, with
 * its growing waits, take about two seconds at most.
 */
const TABLE_TRIES = 5

const clients = new Map<string, unknown>()
/** One client per service and region, kept for the process's life. */
export function client<T>(Kind: new (cfg: { region: string; credentials: typeof credentials; maxAttempts?: number }) => T, region = HOME_REGION): T {
  const key = `${Kind.name}:${region}`
  let c = clients.get(key) as T | undefined
  if (!c) {
    c = new Kind({ region, credentials, ...(Kind.name === 'DynamoDBClient' ? { maxAttempts: TABLE_TRIES } : {}) })
    clients.set(key, c)
  }
  return c
}

let bucketName: Promise<string> | null = null
/** The state bucket: `forkrail-artifacts-<account>`, as the CLI names it. */
export function bucket(): Promise<string> {
  if (process.env.FORKRAIL_BUCKET) return Promise.resolve(process.env.FORKRAIL_BUCKET)
  // `aws login` and SSO credentials carry the account id, which saves a call to STS.
  bucketName ??= credentials()
    .then(async (c) => (c as { accountId?: string }).accountId ?? (await client(STSClient).send(new GetCallerIdentityCommand({}))).Account)
    .then((account) => `forkrail-artifacts-${account}`)
    .catch((e) => {
      bucketName = null
      throw e
    })
  return bucketName
}

export async function getObject(key: string): Promise<string | null> {
  try {
    const out = await client(S3Client).send(new GetObjectCommand({ Bucket: await bucket(), Key: key }))
    return (await out.Body?.transformToString()) ?? null
  } catch (e) {
    const name = (e as { name?: string }).name
    // Without s3:ListBucket a missing key is a 403, not a 404.
    if (name === 'NoSuchKey' || name === 'AccessDenied') return null
    throw e
  }
}

/** The object's bytes, or null if it isn't there. */
export async function getBytes(key: string): Promise<Buffer | null> {
  try {
    const out = await client(S3Client).send(new GetObjectCommand({ Bucket: await bucket(), Key: key }))
    const bytes = await out.Body?.transformToByteArray()
    return bytes ? Buffer.from(bytes) : null
  } catch (e) {
    const name = (e as { name?: string }).name
    if (name === 'NoSuchKey' || name === 'AccessDenied') return null
    throw e
  }
}

/** Write an object. The dashboard's role may write under `previews/` only (deploy/aws/dashboard.sh). */
export async function putObject(key: string, body: string | Buffer, contentType: string): Promise<void> {
  await client(S3Client).send(new PutObjectCommand({ Bucket: await bucket(), Key: key, Body: body, ContentType: contentType }))
}

export async function getJson<T>(key: string): Promise<T | null> {
  const text = await getObject(key)
  return text === null ? null : (JSON.parse(text) as T)
}

/** The objects under `prefix`, with their ETags, so callers can skip unchanged ones. */
export async function listObjects(prefix: string): Promise<{ key: string; etag: string }[]> {
  const objects: { key: string; etag: string }[] = []
  let token: string | undefined
  do {
    const out = await client(S3Client).send(new ListObjectsV2Command({ Bucket: await bucket(), Prefix: prefix, ContinuationToken: token }))
    for (const o of out.Contents ?? []) if (o.Key) objects.push({ key: o.Key, etag: o.ETag ?? '' })
    token = out.IsTruncated ? out.NextContinuationToken : undefined
  } while (token)
  return objects
}

export async function listKeys(prefix: string): Promise<string[]> {
  return (await listObjects(prefix)).map((o) => o.key)
}

/** A SecureString from SSM. Kept in memory only; never logged. */
export async function secret(name: string): Promise<string> {
  const out = await client(SSMClient).send(new GetParameterCommand({ Name: name, WithDecryption: true }))
  const value = out.Parameter?.Value
  if (!value) throw new Error(`${name} is empty`)
  return value
}

/** A plain parameter from SSM (nothing secret), or null if it isn't there. */
export async function parameter(name: string): Promise<string | null> {
  try {
    const out = await client(SSMClient).send(new GetParameterCommand({ Name: name }))
    return out.Parameter?.Value ?? null
  } catch (e) {
    if ((e as { name?: string }).name === 'ParameterNotFound') return null
    throw e
  }
}

/**
 * Work that goes on after the answer has gone out, such as a stale value's
 * refresh. On forkrail it goes to the runtime's `waitUntil` (crates/runtime/src/shim.mjs),
 * so the invocation stays open and the router keeps the worker until the work
 * settles, the way Vercel keeps a function running for `waitUntil`. Without
 * that, the router retires an idle worker about 15 ms after its last answer.
 * The work's ClickHouse queries were cut off then. Its new connections went out
 * under the retired worker and the router refused them ("unknown worker, bad
 * token, or not allowed": 101 times on Nov 22). The work itself waited, frozen,
 * for the environment's next request. In dev and tests the work just runs. A
 * failure is logged, since nobody waits for the work.
 */
export function behind(work: Promise<unknown>): void {
  const settled = work.then(
    () => {},
    (e: unknown) => console.warn(`background work failed: ${e instanceof Error ? e.message : String(e)}`),
  )
  const waitUntil = (globalThis as Record<symbol, unknown>)[Symbol.for('forkrail.waitUntil')]
  if (typeof waitUntil === 'function') (waitUntil as (p: Promise<unknown>) => void)(settled)
}

/**
 * Memoize an async value, stale-while-revalidate. For `freshMs` it's served as
 * is. After that it's still served at once, while one refresh runs in the
 * background, until it's `staleMs` old; then callers wait for a new one.
 * Concurrent callers share one fetch, and a failed refresh keeps the last value.
 *
 * The background refresh goes to `behind`, so on forkrail the worker is kept
 * until it's done. Each Lambda environment still has a value of its own age,
 * though, and a person's next request may land on another one. What a person
 * is waiting to see change (a deployment's status) must therefore never be
 * served stale: give it `staleMs` equal to `freshMs`, and callers wait for a
 * re-read once it's that old.
 */
export function cached<T>(freshMs: number, load: () => Promise<T>, staleMs = Infinity): (() => Promise<T>) & { clear: () => void } {
  let good: { at: number; value: T } | null = null
  let inflight: Promise<T> | null = null
  let generation = 0
  const refresh = () => {
    const mine = generation
    inflight ??= load()
      .then((value) => {
        // A load that began before `clear` may have read what the change replaced: don't keep it.
        if (mine === generation) good = { at: Date.now(), value }
        return value
      })
      .finally(() => {
        inflight = null
      })
    return inflight
  }
  const get = () => {
    const age = good ? Date.now() - good.at : Infinity
    if (good && age <= freshMs) return Promise.resolve(good.value)
    if (good && age <= staleMs) {
      behind(refresh())
      return Promise.resolve(good.value)
    }
    // Too old to serve: wait for a new one, and only if that fails fall back on the last.
    const last = good
    return refresh().catch((e) => {
      if (last) return last.value
      throw e
    })
  }
  /** Forget the value, after a change this server made: the next call waits for a fresh one. */
  const clear = () => {
    generation += 1
    good = null
    inflight = null
  }
  return Object.assign(get, { clear })
}

/** Keys `cachedBy` keeps at most: some come from requests, so the oldest goes first past this. */
const MAX_CACHED_KEYS = 2_000

/** `cached`, one value per key. */
export function cachedBy<K, T>(freshMs: number, load: (key: K) => Promise<T>, staleMs = Infinity): ((key: K) => Promise<T>) & { clear: () => void } {
  const map = new Map<K, () => Promise<T>>()
  const get = (key: K) => {
    let f = map.get(key)
    if (!f) {
      f = cached(freshMs, () => load(key), staleMs)
      if (map.size >= MAX_CACHED_KEYS) map.delete(map.keys().next().value as K)
      map.set(key, f)
    }
    return f()
  }
  return Object.assign(get, { clear: () => map.clear() })
}
