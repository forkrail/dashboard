/*
 * "Background work" on the usage page: the small use an install makes whether
 * or not anyone visits. Each part is a count CloudWatch keeps for nothing,
 * times its list price:
 *
 *   queues       the functions behind forkrail's own queues asking for work;
 *   logs         what forkrail's own functions write to their logs;
 *   audit trail  one event for each change to the state table;
 *   processors   a machine busier than its size's share, past what it saved up.
 *
 * Projects' own queue messages are in the routers' ledger (lib/ledger.ts), so
 * the queue they share counts here only for the times it was asked and empty.
 * Every part is read on its own: one that can't be read leaves the rest.
 */

import { CloudWatchClient, GetMetricStatisticsCommand, ListMetricsCommand, type Dimension } from '@aws-sdk/client-cloudwatch'

import { HOME_REGION, bucket, cachedBy, client } from './aws.ts'
import { machines } from './fleet.ts'
import { dollars, logGb } from './prices.ts'
import { storeConfig } from './state-table.ts'

const HOUR = 3_600_000
const DAY = 86_400_000
const GB = 1_073_741_824

/** A queue request, an audited event, and a vCPU's minute past a t4g machine's share. */
const QUEUE_REQUEST = 0.4 / 1e6
const AUDIT_EVENT = 0.1 / 100_000
const KEY_REQUEST = 0.03 / 10_000
const CPU_CREDIT = 0.04 / 60

export type BackgroundPart = {
  label: string
  detail: string
  rate: string
  /** What a quantity is. */
  unit: 'requests' | 'gb' | 'events' | 'minutes'
  /** By the day's start. */
  days: Map<number, { quantity: number; usd: number }>
  /** The free allowance it draws on (lib/allowances.ts), in that allowance's unit. */
  free?: 'queue-requests' | 'own-logs' | 'key-requests'
}

type Metric = { region?: string; namespace: string; name: string; dimensions: Dimension[]; statistic?: 'Sum' | 'SampleCount' | 'Average' }

/** A metric's figure for each day of the period, by the day's start. */
async function daily(m: Metric, from: number, end: number): Promise<Map<number, number>> {
  const statistic = m.statistic ?? 'Sum'
  const res = await client(CloudWatchClient, m.region ?? HOME_REGION).send(
    new GetMetricStatisticsCommand({
      Namespace: m.namespace,
      MetricName: m.name,
      Dimensions: m.dimensions,
      StartTime: new Date(from),
      EndTime: new Date(end),
      Period: 86_400,
      Statistics: [statistic],
    }),
  )
  return new Map((res.Datapoints ?? []).map((d) => [Math.floor((d.Timestamp?.getTime() ?? 0) / DAY) * DAY, d[statistic] ?? 0]))
}

/** Several metrics added up, by day; one that can't be read counts as none. */
async function together(metrics: Metric[], from: number, end: number) {
  const out = new Map<number, number>()
  const all = await Promise.all(metrics.map((m) => daily(m, from, end).catch(() => new Map<number, number>())))
  for (const days of all) for (const [day, n] of days) out.set(day, (out.get(day) ?? 0) + n)
  return out
}

const priced = (days: Map<number, number>, price: number, scale = 1) =>
  new Map([...days].filter(([, n]) => n > 0).map(([day, n]) => [day, { quantity: n * scale, usd: n * scale * price }]))

/**
 * forkrail's own queues (deploy/install/control.yaml, notify.yaml,
 * schedules.yaml). A request is a message sent, taken or deleted, or an answer
 * with none.
 */
const OWN_QUEUES = ['forkrail-spend', 'forkrail-spend-dead', 'forkrail-code-cache', 'forkrail-events', 'forkrail-events-dead', 'forkrail-schedules']
const QUEUE_COUNTS = ['NumberOfMessagesSent', 'NumberOfMessagesReceived', 'NumberOfMessagesDeleted', 'NumberOfEmptyReceives']

function queues(from: number, end: number) {
  const of = (queue: string, name: string): Metric => ({ namespace: 'AWS/SQS', name, dimensions: [{ Name: 'QueueName', Value: queue }] })
  return together([...OWN_QUEUES.flatMap((q) => QUEUE_COUNTS.map((n) => of(q, n))), of('forkrail-queue', 'NumberOfEmptyReceives')], from, end)
}

/** The log groups forkrail's own functions write to. Projects' functions send their lines to the routers instead. */
async function logGroups(): Promise<string[]> {
  const groups = new Set<string>()
  let token: string | undefined
  do {
    const page = await client(CloudWatchClient, HOME_REGION).send(new ListMetricsCommand({ Namespace: 'AWS/Logs', MetricName: 'IncomingBytes', NextToken: token }))
    for (const m of page.Metrics ?? []) {
      const name = m.Dimensions?.length === 1 && m.Dimensions[0].Name === 'LogGroupName' ? (m.Dimensions[0].Value ?? '') : ''
      if (name.startsWith('/aws/lambda/forkrail-') && !name.startsWith('/aws/lambda/forkrail-app-')) groups.add(name)
    }
    token = page.NextToken
  } while (token)
  return [...groups]
}

async function logs(from: number, end: number) {
  const names = await logGroups()
  return together(
    names.map((name) => ({ namespace: 'AWS/Logs', name: 'IncomingBytes', dimensions: [{ Name: 'LogGroupName', Value: name }] })),
    from,
    end,
  )
}

/** The state table's changes, where the audit trail that keeps them is there: its bucket then has a size. */
async function audited(from: number, end: number) {
  const account = /-(\d{12})$/.exec(await bucket())?.[1]
  if (!account) return new Map<number, number>()
  const kept = await daily(
    {
      namespace: 'AWS/S3',
      name: 'BucketSizeBytes',
      dimensions: [
        { Name: 'BucketName', Value: `forkrail-audit-${account}` },
        { Name: 'StorageType', Value: 'StandardStorage' },
      ],
      statistic: 'Average',
    },
    // Its size comes a day or two late.
    from - 3 * DAY,
    end,
  )
  if (!kept.size) return new Map<number, number>()
  const { table } = await storeConfig()
  return together(
    ['PutItem', 'UpdateItem', 'DeleteItem', 'BatchWriteItem', 'TransactWriteItems'].map((operation): Metric => ({
      namespace: 'AWS/DynamoDB',
      name: 'SuccessfulRequestLatency',
      dimensions: [
        { Name: 'TableName', Value: table },
        { Name: 'Operation', Value: operation },
      ],
      statistic: 'SampleCount',
    })),
    from,
    end,
  )
}

async function processors(from: number, end: number) {
  const fleet = [...(await machines()).values()].filter((m) => m.type.startsWith('t4g.'))
  return together(
    fleet.map((m) => ({ region: m.region, namespace: 'AWS/EC2', name: 'CPUSurplusCreditsCharged', dimensions: [{ Name: 'InstanceId', Value: m.id }] })),
    from,
    end,
  )
}

/**
 * forkrail's own requests to its encryption keys, which AWS counts nowhere but
 * on the bill: about 15 an hour on an idle install, by its audit log (8 for
 * the state table's key, 7 for the functions' settings). `hours` is how long
 * it was there each day.
 */
export function keyRequests(hours: Map<number, number>): BackgroundPart {
  return {
    label: 'Opening its own settings',
    detail: 'About 15 requests an hour to the encryption keys',
    rate: '$3.00 per million',
    unit: 'requests',
    days: priced(hours, KEY_REQUEST, 15),
    free: 'key-requests',
  }
}

async function load(from: number, until?: number): Promise<BackgroundPart[]> {
  const nowCeil = Math.ceil(Date.now() / HOUR) * HOUR
  const end = until ? Math.min(Math.ceil(until / HOUR) * HOUR, nowCeil) : nowCeil
  const none = () => new Map<number, number>()
  const [queue, log, audit, cpu] = await Promise.all([
    queues(from, end).catch(none),
    logs(from, end).catch(none),
    audited(from, end).catch(none),
    processors(from, end).catch(none),
  ])
  const perGb = logGb(HOME_REGION) ?? 0.9
  const parts: BackgroundPart[] = [
    {
      label: 'Watching the queues',
      detail: "forkrail's own queues being asked for work, day and night",
      rate: '$0.40 per million',
      unit: 'requests',
      days: priced(queue, QUEUE_REQUEST),
      free: 'queue-requests',
    },
    {
      label: "forkrail's own logs",
      detail: "What its own functions write down, not your projects' logs",
      rate: `${dollars(perGb)} per GB`,
      unit: 'gb',
      days: priced(log, perGb, 1 / GB),
      free: 'own-logs',
    },
    { label: 'Audit trail', detail: 'A record of each change to your projects and deployments', rate: '$1.00 per million', unit: 'events', days: priced(audit, AUDIT_EVENT) },
    { label: 'Extra processor time', detail: 'Routers or the log store busier than their size covers', rate: '$0.04 per processor-hour', unit: 'minutes', days: priced(cpu, CPU_CREDIT) },
  ]
  return parts.filter((p) => p.days.size > 0)
}

const loaded = cachedBy(
  30 * 60_000,
  (key: string) => {
    const [from, to] = key.split('|').map(Number)
    return load(from, to || undefined)
  },
  6 * 60 * 60_000,
)

/** What ran in the background over a period, part by part. */
export function background(from: number, to?: number) {
  const endKey = to && to < Date.now() - HOUR ? Math.ceil(to / HOUR) * HOUR : 0
  return loaded(`${from}|${endKey}`)
}
