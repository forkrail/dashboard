/*
 * The dashboard's table (src/server/web-table.ts) in memory, for tests: importing this puts it in
 * place of DynamoDB. It reads the expressions the dashboard writes (AND, OR, parentheses, =, <, >,
 * <=, attribute_exists and attribute_not_exists; SET and ADD) and throws at any other, so a test
 * never passes on one it didn't understand.
 */

import { DynamoDBClient, type AttributeValue } from '@aws-sdk/client-dynamodb'

process.env.AWS_REGION ??= 'us-east-1'
const { decodeItem, encodeItem } = await import('../src/server/web-table.ts')

type Raw = Record<string, AttributeValue>
type Exprs = { ExpressionAttributeNames?: Record<string, string>; ExpressionAttributeValues?: Raw }
type Op = Partial<Record<'Put' | 'Update' | 'Delete' | 'ConditionCheck', Exprs & { Key: Raw; Item: Raw; UpdateExpression: string; ConditionExpression?: string }>>

/** Every item, by `pk|sk`. */
export const rows = new Map<string, Raw>()
/** What a test wants to happen just before the next transaction is applied: a change it races with. */
export const next: { transaction: (() => void) | null; fail: string | null } = { transaction: null, fail: null }

const keyOf = (k: Raw) => `${k.pk.S}|${k.sk.S}`
/** An item as an object, or undefined. */
export const row = (pk: string, sk: string) => (rows.has(`${pk}|${sk}`) ? decodeItem(rows.get(`${pk}|${sk}`)!) : undefined)
/** Put an item in, over any that's there. */
export const seed = (item: Record<string, unknown> & { pk: string; sk: string }) => void rows.set(`${item.pk}|${item.sk}`, encodeItem(item))
/** The items whose `pk` starts with `prefix`. */
export const under = (prefix: string) => [...rows.values()].map(decodeItem).filter((r) => String(r.pk).startsWith(prefix))

function holds(condition: string | undefined, raw: Raw | undefined, e: Exprs): boolean {
  if (!condition) return true
  const item = raw ? decodeItem(raw) : {}
  const values = e.ExpressionAttributeValues ? decodeItem(e.ExpressionAttributeValues) : {}
  const field = (name: string) => item[e.ExpressionAttributeNames![name]]
  const tokens = condition.match(/attribute_not_exists\(#\w+\)|attribute_exists\(#\w+\)|#\w+ (?:=|<=|<|>) :\w+|AND|OR|\(|\)|\S+/g)!
  let at = 0
  const one = (): boolean => {
    const t = tokens[at++]
    if (t === '(') {
      const inside = either()
      if (tokens[at++] !== ')') throw new Error(`the test table can't read ${condition}`)
      return inside
    }
    let m = /^attribute_(not_)?exists\((#\w+)\)$/.exec(t)
    if (m) return (field(m[2]) === undefined) === !!m[1]
    m = /^(#\w+) (=|<=|<|>) (:\w+)$/.exec(t)
    if (!m || !(m[3] in values)) throw new Error(`the test table can't read ${t} in ${condition}`)
    const [a, b] = [field(m[1]), values[m[3]]]
    if (m[2] === '=') return a === b
    if (typeof a !== typeof b) return false
    return m[2] === '<' ? a < b : m[2] === '<=' ? a <= b : a > b
  }
  const both = (): boolean => {
    let v = one()
    while (tokens[at] === 'AND') (at++, (v = one() && v))
    return v
  }
  const either = (): boolean => {
    let v = both()
    while (tokens[at] === 'OR') (at++, (v = both() || v))
    return v
  }
  const v = either()
  if (at !== tokens.length) throw new Error(`the test table can't read ${condition}`)
  return v
}

function updated(raw: Raw | undefined, key: Raw, expression: string, e: Exprs): Raw {
  const item = decodeItem(raw ?? key)
  const values = e.ExpressionAttributeValues ? decodeItem(e.ExpressionAttributeValues) : {}
  for (const clause of expression.split(/ (?=SET |ADD )/)) {
    const [, kind, rest] = /^(SET|ADD) (.*)$/.exec(clause.trim()) ?? []
    if (!kind) throw new Error(`the test table can't do ${expression}`)
    for (const part of rest.split(',')) {
      const m = (kind === 'SET' ? /^(#\w+) = (:\w+)$/ : /^(#\w+) (:\w+)$/).exec(part.trim())
      if (!m || !(m[2] in values)) throw new Error(`the test table can't do ${part} in ${expression}`)
      const name = e.ExpressionAttributeNames![m[1]]
      item[name] = kind === 'SET' ? values[m[2]] : (item[name] ?? 0) + values[m[2]]
    }
  }
  return encodeItem(item)
}

function plan(op: Op): { ok: boolean; apply: () => void } {
  const [[kind, w]] = Object.entries(op) as [string, NonNullable<Op['Put']>][]
  const k = keyOf(kind === 'Put' ? w.Item : w.Key)
  const ok = holds(w.ConditionExpression, rows.get(k), w)
  if (kind === 'Put') return { ok, apply: () => void rows.set(k, w.Item) }
  if (kind === 'Update') return { ok, apply: () => void rows.set(k, updated(rows.get(k), w.Key, w.UpdateExpression, w)) }
  if (kind === 'Delete') return { ok, apply: () => void rows.delete(k) }
  return { ok, apply: () => {} }
}

const failed = (name: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(name), { name, ...extra })

DynamoDBClient.prototype.send = async function (command: { constructor: { name: string }; input: any }) {
  const input = command.input
  if (next.fail) throw new Error(next.fail)
  switch (command.constructor.name) {
    case 'GetItemCommand':
      return { Item: rows.get(keyOf(input.Key)) }
    case 'BatchGetItemCommand': {
      const [name, ask] = Object.entries(input.RequestItems as Record<string, { Keys: Raw[] }>)[0]
      return { Responses: { [name]: ask.Keys.map((k) => rows.get(keyOf(k))).filter(Boolean) } }
    }
    case 'BatchWriteItemCommand': {
      for (const r of Object.values(input.RequestItems as Record<string, { PutRequest?: { Item: Raw }; DeleteRequest?: { Key: Raw } }[]>)[0]) {
        if (r.PutRequest) rows.set(keyOf(r.PutRequest.Item), r.PutRequest.Item)
        else rows.delete(keyOf(r.DeleteRequest!.Key))
      }
      return {}
    }
    case 'PutItemCommand':
    case 'UpdateItemCommand':
    case 'DeleteItemCommand': {
      const p = plan({ [command.constructor.name.replace('ItemCommand', '')]: input } as Op)
      if (!p.ok) throw failed('ConditionalCheckFailedException')
      p.apply()
      return {}
    }
    case 'TransactWriteItemsCommand': {
      const race = next.transaction
      next.transaction = null
      race?.()
      const items = input.TransactItems as Op[]
      const names = items.map((i) => keyOf(Object.values(i)[0].Item ?? Object.values(i)[0].Key))
      if (new Set(names).size !== names.length) throw failed('ValidationException: one item twice in a transaction')
      const plans = items.map(plan)
      if (plans.some((p) => !p.ok)) throw failed('TransactionCanceledException', { CancellationReasons: plans.map((p) => ({ Code: p.ok ? 'None' : 'ConditionalCheckFailed' })) })
      for (const p of plans) p.apply()
      return {}
    }
    case 'QueryCommand': {
      if (input.IndexName !== 'by-user') throw new Error('the test table answers only a person’s items')
      const v = decodeItem(input.ExpressionAttributeValues)
      return { Items: [...rows.values()].filter((r) => r.uid?.N === String(v[':uid']) && r.pk.S!.startsWith(v[':prefix'])) }
    }
    default:
      throw new Error(`the test table can't do ${command.constructor.name}`)
  }
} as never
