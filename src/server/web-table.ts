/*
 * The dashboard's own table, `forkrail-web` (deploy/install/web.yaml): people and their ways of
 * signing in, the team and its members, sessions, terminals' tokens, logins under way and the
 * audit trail. `accounts.ts` and `tokens.ts` say what each item is; this file only reads and
 * writes them.
 *
 * Notifications (`notifications.ts`; the sender function `forkrail-notify` writes some of them):
 * - `user#<uid>` / `notify`: a person's settings: `email`, `email_verified_at`, `email_pending
 *   {email, token_sha256, expires}` and `off {<type>: ['web'|'email']}`, the channels turned off.
 * - `notif#<uid>` / `<ISO time with ms>#<8 hex>`: one notification, written by the sender:
 *   `type, title, body, link?, project?, at`, then `read_at` and `archived_at` set here; `ttl` a year.
 * - `notify` / `email`: how the install sends email (`mode` off, ses or smtp, and its settings);
 *   `smtp_password` is KMS ciphertext under `alias/forkrail-notify`, which only the sender decrypts.
 * - `notify` / `webhook#<id>`: a webhook (`url, events, projects, secret`: ciphertext the same way),
 *   with `last`, its last delivery, written by the sender; at most 20.
 * - `webhook#<id>` / `<ISO time with ms>#<8 hex>`: one try of a delivery, written by the sender, 30 days.
 * - `deployhook-rate#<project>` / `<YYYY-MM-DDTHH>`: a project's deploy hook triggers in that hour.
 * - `verify-rate#<uid>` / `<YYYY-MM-DDTHH>`: verification emails a person asked for in that hour.
 *
 * Usage: `usage` / `account#<YYYY-MM>`: the account's use that month from its bill (`through`,
 * `use {<allowance>: {quantity, cost}}`, `read_at`), for the free allowances; `ttl` two months.
 *
 * Chat apps connected over MCP (`mcp/oauth.ts` says how each is used; a code or token by its hash):
 * `mcpclient#<id>` (an app that registered itself), `mcpcode#…` (a sign-in's one-time code),
 * `mcpgrant#<id>` (an app a person connected), `mcpaccess#…` and `mcprefresh#…` (its tokens), and
 * `mcpclients#<network>` / `<window>`, the registrations from one place, and from anywhere, in ten minutes.
 *
 * Every item has a `pk` and an `sk`. Sessions, tokens and connected apps also carry `uid`, which puts
 * them in the `by-user` index (a person's sessions, terminals and apps). Times are milliseconds; `ttl` is seconds,
 * for DynamoDB to delete an item some time after it ended (reads check `expires` themselves).
 *
 * A change of more than one item is one transaction (`transact`). The SDK sends each with an
 * idempotency token and retries with the same one, so a retry after a lost answer applies nothing
 * twice. When a condition fails, `Cancelled` says which item it was.
 */

import {
  BatchGetItemCommand,
  BatchWriteItemCommand,
  DeleteItemCommand,
  DynamoDBClient,
  GetItemCommand,
  PutItemCommand,
  QueryCommand,
  TransactWriteItemsCommand,
  UpdateItemCommand,
  type AttributeValue,
  type TransactWriteItem,
  type WriteRequest,
} from '@aws-sdk/client-dynamodb'

import { client } from './aws.ts'

/** The install's table, as deploy/install/web.yaml names it. */
export const TABLE_NAME = 'forkrail-web'

const onLambda = !!process.env.AWS_LAMBDA_FUNCTION_NAME

/**
 * The table this server uses: always the install's on forkrail. A laptop can use another one, a
 * table of its own shaped like deploy/install/web.yaml's, with FORKRAIL_WEB_TABLE. A dev server still set up for the
 * Postgres days (FORKRAIL_POSTGRES_SCHEMA, a schema of its own) is refused rather than let it
 * write its stand-in people into the real table.
 */
export function table(): string {
  if (onLambda) return TABLE_NAME
  const named = process.env.FORKRAIL_WEB_TABLE
  if (named) return named
  if (process.env.FORKRAIL_POSTGRES_SCHEMA) {
    throw new Error('FORKRAIL_POSTGRES_SCHEMA asks for test data, but people are kept in DynamoDB now: set FORKRAIL_WEB_TABLE to a table of your own')
  }
  return TABLE_NAME
}

const db = () => client(DynamoDBClient)

/* ── items as plain objects ──────────────────────────────────── */

export type Key = { pk: string; sk: string }
/** An item as stored: strings, numbers, booleans, and maps or lists of them. Missing is undefined. */
export type Item = Record<string, any>

function encode(value: unknown): AttributeValue | undefined {
  if (value === undefined) return undefined
  if (value === null) return { NULL: true }
  if (typeof value === 'string') return { S: value }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`not a number DynamoDB keeps: ${value}`)
    return { N: String(value) }
  }
  if (typeof value === 'boolean') return { BOOL: value }
  if (Array.isArray(value)) return { L: value.map((v) => encode(v) ?? { NULL: true }) }
  if (typeof value === 'object') return { M: encodeItem(value as Record<string, unknown>) }
  throw new Error(`can't store a ${typeof value}`)
}

/** An object as DynamoDB's attribute values; undefined fields are left out. */
export function encodeItem(item: Record<string, unknown>): Record<string, AttributeValue> {
  const out: Record<string, AttributeValue> = {}
  for (const [k, v] of Object.entries(item)) {
    const a = encode(v)
    if (a) out[k] = a
  }
  return out
}

function decode(a: AttributeValue): unknown {
  if (a.S !== undefined) return a.S
  if (a.N !== undefined) return Number(a.N)
  if (a.BOOL !== undefined) return a.BOOL
  if (a.NULL) return null
  if (a.M) return decodeItem(a.M)
  if (a.L) return a.L.map(decode)
  return undefined
}

export function decodeItem(item: Record<string, AttributeValue>): Item {
  const out: Item = {}
  for (const [k, v] of Object.entries(item)) out[k] = decode(v)
  return out
}

/* ── expressions ─────────────────────────────────────────────── */

/**
 * An expression's `#name`s as attribute names (each stands for itself, so reserved words like
 * `name` and `role` need no thought), with `names` for any that stand for something else (a map
 * key), and its `:values` encoded.
 */
function placeholders(expressions: (string | undefined)[], values?: Record<string, unknown>, names?: Record<string, string>) {
  const out: Record<string, string> = {}
  for (const e of expressions) for (const m of (e ?? '').matchAll(/#(\w+)/g)) out[m[0]] = m[1]
  Object.assign(out, names)
  const encoded = values ? encodeItem(values) : {}
  return {
    ExpressionAttributeNames: Object.keys(out).length ? out : undefined,
    ExpressionAttributeValues: Object.keys(encoded).length ? encoded : undefined,
  }
}

export type Write = { condition?: string; values?: Record<string, unknown>; names?: Record<string, string> }

/** A whole item, written over any that's there unless `condition` says otherwise. */
export function put(item: Key & Item, w: Write = {}): TransactWriteItem {
  return { Put: { TableName: table(), Item: encodeItem(item), ConditionExpression: w.condition, ...placeholders([w.condition], w.values, w.names) } }
}

/** Changes to an item (`SET`, `ADD`, `REMOVE`), made if it's missing unless `condition` says otherwise. */
export function update(key: Key, expression: string, w: Write = {}): TransactWriteItem {
  return { Update: { TableName: table(), Key: encodeItem(key), UpdateExpression: expression, ConditionExpression: w.condition, ...placeholders([expression, w.condition], w.values, w.names) } }
}

export function remove(key: Key, w: Write = {}): TransactWriteItem {
  return { Delete: { TableName: table(), Key: encodeItem(key), ConditionExpression: w.condition, ...placeholders([w.condition], w.values, w.names) } }
}

/** A condition on an item the transaction doesn't change. */
export function check(key: Key, condition: string, w: Omit<Write, 'condition'> = {}): TransactWriteItem {
  return { ConditionCheck: { TableName: table(), Key: encodeItem(key), ConditionExpression: condition, ...placeholders([condition], w.values, w.names) } }
}

/* ── reads ───────────────────────────────────────────────────── */

/** One item as last written, or null. */
export async function get(key: Key): Promise<Item | null> {
  const out = await db().send(new GetItemCommand({ TableName: table(), Key: encodeItem(key), ConsistentRead: true }))
  return out.Item ? decodeItem(out.Item) : null
}

/** Items as last written, in the order asked (null where there's none), a hundred to a request. */
export async function getMany(keys: Key[]): Promise<(Item | null)[]> {
  const name = table()
  const found = new Map<string, Item>()
  const id = (k: { pk?: unknown; sk?: unknown }) => `${k.pk}\u0000${k.sk}`
  const unique = [...new Map(keys.map((k) => [id(k), k])).values()]
  for (let i = 0; i < unique.length; i += 100) {
    let ask: Record<string, AttributeValue>[] = unique.slice(i, i + 100).map((k) => encodeItem(k))
    for (let attempt = 0; ask.length && attempt < 6; attempt++) {
      if (attempt) await new Promise((done) => setTimeout(done, 25 * 2 ** attempt))
      const out = await db().send(new BatchGetItemCommand({ RequestItems: { [name]: { Keys: ask, ConsistentRead: true } } }))
      for (const raw of out.Responses?.[name] ?? []) {
        const item = decodeItem(raw)
        found.set(id(item), item)
      }
      ask = out.UnprocessedKeys?.[name]?.Keys ?? []
    }
    if (ask.length) throw new Error(`${name}: ${ask.length} items stayed unread`)
  }
  return keys.map((k) => found.get(id(k)) ?? null)
}

async function queryAll(input: ConstructorParameters<typeof QueryCommand>[0]): Promise<Item[]> {
  const items: Item[] = []
  let start: Record<string, AttributeValue> | undefined
  do {
    const out = await db().send(new QueryCommand({ ...input, ExclusiveStartKey: start }))
    for (const raw of out.Items ?? []) items.push(decodeItem(raw))
    start = out.LastEvaluatedKey
  } while (start)
  return items
}

/** A partition's newest `limit` items (by `sk`, highest first), as last written. */
export async function newest(pk: string, limit: number): Promise<Item[]> {
  const out = await db().send(
    new QueryCommand({ TableName: table(), KeyConditionExpression: '#pk = :pk', ScanIndexForward: false, Limit: limit, ConsistentRead: true, ...placeholders(['#pk'], { ':pk': pk }) }),
  )
  return (out.Items ?? []).map(decodeItem)
}

/** The items of a partition whose `sk` starts with `prefix`, as last written. */
export function partition(pk: string, prefix: string): Promise<Item[]> {
  // DynamoDB refuses an empty string in a key condition: the whole partition is asked for without one.
  if (!prefix) return queryAll({ TableName: table(), KeyConditionExpression: '#pk = :pk', ConsistentRead: true, ...placeholders(['#pk'], { ':pk': pk }) })
  return queryAll({
    TableName: table(),
    KeyConditionExpression: '#pk = :pk AND begins_with(#sk, :prefix)',
    ConsistentRead: true,
    ...placeholders(['#pk #sk'], { ':pk': pk, ':prefix': prefix }),
  })
}

/**
 * A person's items whose `pk` starts with `prefix` (`session#`, `token#`), from the `by-user`
 * index: one that was written in the last second or so may be missing.
 */
export function ofUser(uid: number, prefix: string): Promise<Item[]> {
  return queryAll({
    TableName: table(),
    IndexName: 'by-user',
    KeyConditionExpression: '#uid = :uid AND begins_with(#pk, :prefix)',
    ...placeholders(['#uid #pk'], { ':uid': uid, ':prefix': prefix }),
  })
}

/* ── writes ──────────────────────────────────────────────────── */

/** A transaction its conditions stopped: `reasons[i]` is what happened to its i-th item (`None`, `ConditionalCheckFailed`, `TransactionConflict`, …). */
export class Cancelled extends Error {
  reasons: string[]
  constructor(reasons: string[]) {
    super(`transaction cancelled: ${reasons.join(', ')}`)
    this.reasons = reasons
  }
  /** Whether the i-th item's condition failed. */
  failed(i: number) {
    return this.reasons[i] === 'ConditionalCheckFailed'
  }
}

/** All of `items` or none (at most 100). */
export async function transact(items: TransactWriteItem[]): Promise<void> {
  if (!items.length) return
  try {
    await db().send(new TransactWriteItemsCommand({ TransactItems: items }))
  } catch (e) {
    if ((e as { name?: string }).name === 'TransactionCanceledException') {
      const reasons = ((e as { CancellationReasons?: { Code?: string }[] }).CancellationReasons ?? []).map((r) => r.Code ?? 'None')
      throw new Cancelled(reasons)
    }
    throw e
  }
}

/** One write on its own. False if its condition failed. */
export async function write(item: TransactWriteItem): Promise<boolean> {
  try {
    if (item.Put) await db().send(new PutItemCommand(item.Put))
    else if (item.Update) await db().send(new UpdateItemCommand(item.Update))
    else if (item.Delete) await db().send(new DeleteItemCommand(item.Delete))
    else throw new Error('write: a put, an update or a delete')
    return true
  } catch (e) {
    if ((e as { name?: string }).name === 'ConditionalCheckFailedException') return false
    throw e
  }
}

/** Add `by` to a number on an item and return what it is now; with `expires` (seconds), DynamoDB deletes the item some time after. */
export async function add(key: Key, field: string, by: number, expires?: number): Promise<number> {
  const u = (expires === undefined ? update(key, `ADD #${field} :by`, { values: { ':by': by } }) : update(key, `ADD #${field} :by SET #ttl = :ttl`, { values: { ':by': by, ':ttl': expires } })).Update!
  const out = await db().send(new UpdateItemCommand({ ...u, ReturnValues: 'UPDATED_NEW' }))
  return Number(out.Attributes?.[field]?.N)
}

/** Many puts and deletes, 25 to a request, none conditional (scripts, and cleaning up). */
export async function writeMany(requests: ({ put: Key & Item } | { delete: Key })[]): Promise<void> {
  const name = table()
  for (let i = 0; i < requests.length; i += 25) {
    let batch: WriteRequest[] = requests.slice(i, i + 25).map((r) => ('put' in r ? { PutRequest: { Item: encodeItem(r.put) } } : { DeleteRequest: { Key: encodeItem(r.delete) } }))
    for (let attempt = 0; batch.length && attempt < 6; attempt++) {
      if (attempt) await new Promise((done) => setTimeout(done, 25 * 2 ** attempt))
      const out = await db().send(new BatchWriteItemCommand({ RequestItems: { [name]: batch } }))
      batch = out.UnprocessedItems?.[name] ?? []
    }
    if (batch.length) throw new Error(`${name}: ${batch.length} writes stayed undone`)
  }
}

/* ── the items' keys ─────────────────────────────────────────── */

export const keys = {
  user: (id: number): Key => ({ pk: `user#${id}`, sk: 'user' }),
  /** A GitHub account, pointing at the person it signs in as. Other ways of signing in get their own. */
  github: (githubId: number): Key => ({ pk: `identity#github#${githubId}`, sk: 'identity' }),
  /** The last user id given out. */
  userIds: { pk: 'counter', sk: 'users' } as Key,
  team: { pk: 'team', sk: 'team' } as Key,
  member: (id: number): Key => ({ pk: 'team', sk: `member#${id}` }),
  session: (hash: string): Key => ({ pk: `session#${hash}`, sk: 'session' }),
  token: (hash: string): Key => ({ pk: `token#${hash}`, sk: 'token' }),
  login: (hash: string): Key => ({ pk: `login#${hash}`, sk: 'login' }),
  code: (code: string): Key => ({ pk: `code#${code}`, sk: 'code' }),
  mcpClient: (id: string): Key => ({ pk: `mcpclient#${id}`, sk: 'client' }),
  mcpCode: (hash: string): Key => ({ pk: `mcpcode#${hash}`, sk: 'code' }),
  mcpGrant: (id: string): Key => ({ pk: `mcpgrant#${id}`, sk: 'grant' }),
  mcpAccess: (hash: string): Key => ({ pk: `mcpaccess#${hash}`, sk: 'access' }),
  mcpRefresh: (hash: string): Key => ({ pk: `mcprefresh#${hash}`, sk: 'refresh' }),
  /** The apps that registered themselves in one ten-minute window, from one network or (`all`) from anywhere. */
  mcpClients: (from: string, window: number): Key => ({ pk: `mcpclients#${from}`, sk: String(window) }),
  /** The logins under way from one address (`-` for none known). */
  pending: (ip: string | null): Key => ({ pk: `pending#${ip ?? '-'}`, sk: 'pending' }),
  /** Logins started by anyone in one ten-minute window. */
  pendingAll: (window: number): Key => ({ pk: `pending-all#${window}`, sk: 'pending' }),
  /** A project's deployment protection: its password (`password`), bypass secrets' names (`bypass#<hash>`) and share links (`share#<id>`). */
  protection: (project: string, sk: string): Key => ({ pk: `protection#${project}`, sk }),
  /**
   * Password tries per address and ten minutes (`tries#…`, `tries-all#…`): anyone's to add, so a
   * partition of their own, which the settings page (reading the one above whole) never pages through.
   */
  protectionTries: (project: string, sk: string): Key => ({ pk: `protection-tries#${project}`, sk }),
  /** A person's notification settings. */
  notifyPrefs: (uid: number): Key => ({ pk: `user#${uid}`, sk: 'notify' }),
  /** A person's notifications are one partition, newest last by `sk`. */
  notifications: (uid: number) => `notif#${uid}`,
  notification: (uid: number, sk: string): Key => ({ pk: `notif#${uid}`, sk }),
  /** How the install sends email. */
  emailConfig: { pk: 'notify', sk: 'email' } as Key,
  webhook: (id: string): Key => ({ pk: 'notify', sk: `webhook#${id}` }),
  /** A webhook's deliveries are one partition, newest last by `sk`. */
  webhookDeliveries: (id: string) => `webhook#${id}`,
  /** A project's deploy hook triggers in one clock hour (`2026-11-15T10`). */
  deployHookRate: (project: string, hour: string): Key => ({ pk: `deployhook-rate#${project}`, sk: hour }),
  /** The verification emails a person asked for in one clock hour. */
  verifyRate: (uid: number, hour: string): Key => ({ pk: `verify-rate#${uid}`, sk: hour }),
  /** The account's use this month (`2026-11`) from its bill, for the free allowances (account-use.ts). */
  accountUse: (month: string): Key => ({ pk: 'usage', sk: `account#${month}` }),
  /** How many questions the dashboard asked that bill, by the day it asked (`d26`), in a month (account-use.ts). */
  billQuestions: (month: string): Key => ({ pk: 'usage', sk: `asked#${month}` }),
}

/** Seconds, for `ttl`, from milliseconds. */
export const ttl = (ms: number) => Math.ceil(ms / 1000)
