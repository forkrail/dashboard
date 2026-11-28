/*
 * Project files and deployment records in the install's table (deploy/install/state.yaml,
 * crates/cli/src/table.rs), once `state/store.json` says it's the one read. One item per file:
 * `pk` is its key in the bucket without `state/` and `.json`, `doc` its JSON, `v` a number every
 * write adds one to. This server may only read it: the table's own policy refuses it any write.
 *
 * Reads are batched: everyone asking for a record within the same moment shares one request for up
 * to a hundred of them, so a new server's first page reads every record in a few requests.
 */

import { BatchGetItemCommand, DynamoDBClient, GetItemCommand, QueryCommand, type AttributeValue } from '@aws-sdk/client-dynamodb'

import { cached, client, getJson } from './aws.ts'

/** Where project files and deployment records are kept (`forkrail state mode`). */
export type StoreConfig = { mode: 's3' | 'mirror' | 'dynamodb'; table: string; s3_copy: boolean }

const DEFAULT: StoreConfig = { mode: 's3', table: 'forkrail-state', s3_copy: true }

/**
 * `state/store.json`, read again once it's 30 s old (the control function goes by the same): a
 * switch shows here within that. Read when it's missing too: the bucket, as before the table.
 */
export const storeConfig = cached(30_000, async (): Promise<StoreConfig> => ({ ...DEFAULT, ...(override() ?? (await getJson<Partial<StoreConfig>>('state/store.json')) ?? {}) }), 30_000)

/**
 * A laptop's dev server can read another table than the install says, a test one, with
 * FORKRAIL_STORE='{"mode":"dynamodb","table":"forkrail-state-test"}'. Never on Lambda.
 */
function override(): Partial<StoreConfig> | null {
  const text = process.env.AWS_LAMBDA_FUNCTION_NAME ? '' : (process.env.FORKRAIL_STORE ?? '')
  return text ? (JSON.parse(text) as Partial<StoreConfig>) : null
}

/** Whether the table is the one read now. */
export async function inTable(): Promise<string | null> {
  const s = await storeConfig()
  return s.mode === 'dynamodb' ? s.table : null
}

const db = () => client(DynamoDBClient)

/** BatchGetItem takes this many keys at most. */
const BATCH = 100

type Read = { doc: string; v: number }

function read(item: Record<string, AttributeValue> | undefined): Read | null {
  const doc = item?.doc?.S
  const v = Number(item?.v?.N)
  return doc === undefined || !Number.isFinite(v) ? null : { doc, v }
}

/** One item, as last written. */
export async function getItem(table: string, pk: string): Promise<Read | null> {
  const out = await db().send(new GetItemCommand({ TableName: table, Key: { pk: { S: pk } }, ConsistentRead: true, ProjectionExpression: '#doc, #v', ExpressionAttributeNames: { '#doc': 'doc', '#v': 'v' } }))
  return read(out.Item)
}

/** Items by key, as last written, a hundred to a request; what DynamoDB leaves unread is asked for again. Missing ones are left out. */
export async function getItems(table: string, pks: string[]): Promise<Map<string, Read>> {
  const found = new Map<string, Read>()
  const unique = [...new Set(pks)]
  for (let i = 0; i < unique.length; i += BATCH) {
    let keys: Record<string, AttributeValue>[] = unique.slice(i, i + BATCH).map((pk) => ({ pk: { S: pk } }))
    for (let attempt = 0; keys.length && attempt < 5; attempt++) {
      if (attempt) await new Promise((done) => setTimeout(done, 50 * 2 ** attempt))
      const out = await db().send(
        new BatchGetItemCommand({
          RequestItems: { [table]: { Keys: keys, ConsistentRead: true, ProjectionExpression: '#pk, #doc, #v', ExpressionAttributeNames: { '#pk': 'pk', '#doc': 'doc', '#v': 'v' } } },
        }),
      )
      for (const item of out.Responses?.[table] ?? []) {
        const r = read(item)
        if (r && item.pk?.S) found.set(item.pk.S, r)
      }
      keys = out.UnprocessedKeys?.[table]?.Keys ?? []
    }
    if (keys.length) throw new Error(`${table}: ${keys.length} items stayed unread`)
  }
  return found
}

/** Every item of a kind (`project`, `deployment`), by key, with its version: what changed since the last look, for about one read unit. */
export async function itemVersions(table: string, kind: string): Promise<{ pk: string; v: number }[]> {
  const found: { pk: string; v: number }[] = []
  let start: Record<string, AttributeValue> | undefined
  do {
    const out = await db().send(
      new QueryCommand({
        TableName: table,
        IndexName: 'by-kind',
        KeyConditionExpression: '#kind = :kind',
        ExpressionAttributeNames: { '#kind': 'kind' },
        ExpressionAttributeValues: { ':kind': { S: kind } },
        ExclusiveStartKey: start,
      }),
    )
    for (const item of out.Items ?? []) if (item.pk?.S) found.push({ pk: item.pk.S, v: Number(item.v?.N ?? 0) })
    start = out.LastEvaluatedKey
  } while (start)
  return found
}

/**
 * `load` for many keys at once: every key asked for before the next turn of the event loop goes
 * in one call, and each caller gets its own answer (null when there's none).
 */
export function batched<T>(load: (keys: string[]) => Promise<Map<string, T>>) {
  let waiting: { key: string; done: (v: T | null) => void; fail: (e: unknown) => void }[] = []
  const flush = () => {
    const now = waiting
    waiting = []
    load(now.map((w) => w.key)).then(
      (found) => now.forEach((w) => w.done(found.get(w.key) ?? null)),
      (e) => now.forEach((w) => w.fail(e)),
    )
  }
  return (key: string) =>
    new Promise<T | null>((done, fail) => {
      if (!waiting.length) setTimeout(flush, 0)
      waiting.push({ key, done, fail })
    })
}
