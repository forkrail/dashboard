/*
 * What forkrail keeps, and what keeping it costs: every region's bucket of
 * deployments' code, sites' files, sources, build caches, archived logs and
 * backups, and the builder's images in the registry.
 *
 * How much there was each day is the buckets' own daily size (CloudWatch,
 * which trails by a day or two); what it's made of now is a listing of the
 * keys, a few requests for a few thousand files. A role that may not list a
 * region's bucket still gets that region's size, just not its contents.
 *
 * Prices are AWS's price list as read in November 2026.
 */

import { CloudWatchClient, GetMetricStatisticsCommand } from '@aws-sdk/client-cloudwatch'
import { DescribeImagesCommand, ECRClient } from '@aws-sdk/client-ecr'
import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3'

import { HOME_REGION, bucket, cached, cachedBy, client } from './aws.ts'
import { regions } from './fleet.ts'

const DAY = 86_400_000

/** A stored GB for a month, by region. */
const STORED_GB_MONTH: Record<string, number> = {
  'us-east-1': 0.023,
  'us-east-2': 0.023,
  'us-west-1': 0.026,
  'us-west-2': 0.023,
  'ca-central-1': 0.025,
  'eu-central-1': 0.0245,
  'eu-west-1': 0.023,
  'eu-west-2': 0.024,
  'ap-south-1': 0.025,
  'ap-southeast-1': 0.025,
  'ap-southeast-2': 0.025,
  'ap-northeast-1': 0.025,
  'sa-east-1': 0.0405,
}
/** An image's GB in the registry for a month. */
const IMAGE_GB_MONTH = 0.1

/** What a key is, in the words of someone who deploys: the folder it's under says. */
const KINDS: [prefix: string, kind: string][] = [
  ['packages/', "Deployments' function code"],
  ['static/', "Sites' static files"],
  ['sources/', "Deployments' source"],
  ['uploads/', "Deployments' source"],
  ['cache/', 'Build caches'],
  ['logs/router/', 'Request log archive'],
  ['logs/builds/', 'Build logs'],
  ['backups/', 'Database backups, kept 30 days'],
  ['state/', 'Projects, deployments and certificates'],
]
const OWN = "forkrail's own files"
/** Folders whose next part is a project's name. */
const BY_PROJECT = ['packages/', 'sources/', 'uploads/', 'cache/', 'logs/builds/']

export type StoredRegion = {
  region: string
  /** Dollars for a GB kept a month. */
  perGb: number
  /** Bytes kept on each day that has a figure, by the day's start. */
  days: Map<number, number>
  /** Bytes there now, when the bucket could be listed. */
  now: number | null
  /** What it's made of now, the biggest first; empty when it couldn't be listed. */
  kinds: { kind: string; bytes: number; files: number }[]
  projects: Map<string, number>
}

export type Stored = {
  regions: StoredRegion[]
  /** The builder's images: each one's size and when it was pushed. */
  images: { bytes: number; since: number }[]
  imagePerGb: number
}

/** The region's bucket, as the CLI names it: the home region's has no suffix. */
async function bucketOf(region: string) {
  const home = await bucket()
  return region === HOME_REGION ? home : `${home}-${region}`
}

async function sizes(name: string, region: string, from: number, until?: number) {
  const end = until ? Math.min(until + DAY, Date.now() + DAY) : Date.now() + DAY
  const res = await client(CloudWatchClient, region).send(
    new GetMetricStatisticsCommand({
      Namespace: 'AWS/S3',
      MetricName: 'BucketSizeBytes',
      Dimensions: [
        { Name: 'BucketName', Value: name },
        { Name: 'StorageType', Value: 'StandardStorage' },
      ],
      // A day earlier than the period, so its first day has a figure to carry on from.
      StartTime: new Date(from - DAY),
      EndTime: new Date(end),
      Period: 86_400,
      Statistics: ['Average'],
    }),
  )
  return new Map((res.Datapoints ?? []).map((d) => [d.Timestamp?.getTime() ?? 0, d.Average ?? 0]))
}

async function contents(name: string, region: string) {
  const kinds = new Map<string, { bytes: number; files: number }>()
  const projects = new Map<string, number>()
  let total = 0
  let token: string | undefined
  do {
    const page = await client(S3Client, region).send(new ListObjectsV2Command({ Bucket: name, ContinuationToken: token }))
    for (const o of page.Contents ?? []) {
      const key = o.Key ?? ''
      const size = o.Size ?? 0
      const kind = KINDS.find(([p]) => key.startsWith(p))?.[1] ?? OWN
      const k = kinds.get(kind) ?? { bytes: 0, files: 0 }
      kinds.set(kind, { bytes: k.bytes + size, files: k.files + 1 })
      const under = BY_PROJECT.find((p) => key.startsWith(p))
      const project = under ? key.slice(under.length).split('/')[0] : ''
      // A folder's own files (a cache is `cache/<project>/…`) belong to the project; anything loose there doesn't.
      if (project && key.slice(under!.length).includes('/')) projects.set(project, (projects.get(project) ?? 0) + size)
      total += size
    }
    token = page.NextContinuationToken
  } while (token)
  return { total, kinds: [...kinds].map(([kind, v]) => ({ kind, ...v })).sort((a, b) => b.bytes - a.bytes), projects }
}

async function images() {
  const ecr = client(ECRClient, HOME_REGION)
  const out: { bytes: number; since: number }[] = []
  let token: string | undefined
  do {
    const page = await ecr.send(new DescribeImagesCommand({ repositoryName: 'forkrail-builder', nextToken: token }))
    for (const i of page.imageDetails ?? []) out.push({ bytes: i.imageSizeInBytes ?? 0, since: i.imagePushedAt?.getTime() ?? 0 })
    token = page.nextToken
  } while (token)
  return out
}

// Bucket listings and ECR images describe what's kept *now* — cache them independently of the period so switching months never re-lists S3.
const contentsCached = cachedBy(
  30 * 60_000,
  (key: string) => {
    const [name, region] = key.split('|')
    return contents(name, region)
  },
  6 * 60 * 60_000,
)
const imagesCached = cached(30 * 60_000, () => images(), 6 * 60 * 60_000)

async function load(from: number, until?: number): Promise<Stored> {
  const [storedRegions, imgs] = await Promise.all([
    Promise.all(
      (await regions()).map(async (region): Promise<StoredRegion | null> => {
        const name = await bucketOf(region)
        const [days, listed] = await Promise.all([sizes(name, region, from, until).catch(() => null), contentsCached(`${name}|${region}`).catch(() => null)])
        if (!days && !listed) return null
        return {
          region,
          perGb: STORED_GB_MONTH[region] ?? STORED_GB_MONTH[HOME_REGION] ?? 0.023,
          days: days ?? new Map(),
          now: listed?.total ?? null,
          kinds: listed?.kinds ?? [],
          projects: listed?.projects ?? new Map(),
        }
      }),
    ),
    imagesCached().catch(() => []),
  ])
  return { regions: storedRegions.filter((r): r is StoredRegion => !!r), images: imgs, imagePerGb: IMAGE_GB_MONTH }
}

// Cache per (from, to) window so switching months never thrashes.
const storedCached = cachedBy(
  30 * 60_000,
  (key: string) => {
    const [from, to] = key.split('|').map(Number)
    return load(from, to || undefined)
  },
  6 * 60 * 60_000,
)
export function stored(from: number, to?: number) {
  const endKey = to && to < Date.now() - DAY ? Math.ceil(to / DAY) * DAY : 0
  return storedCached(`${from}|${endKey}`)
}

/**
 * Bytes a region kept on the day starting at `t`: that day's figure, else the
 * last one before it (the figures trail), and today what the listing found.
 */
export function keptOn(r: StoredRegion, t: number, now: number) {
  if (r.now != null && t <= now && now < t + DAY) return r.now
  let best = -Infinity
  let bytes = 0
  for (const [day, b] of r.days)
    if (day <= t && day > best) {
      best = day
      bytes = b
    }
  return bytes
}
