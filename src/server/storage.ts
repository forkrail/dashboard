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
import { places } from './fleet.ts'
import { FILES, type Held, holds, kindOf } from './held.ts'
import { storedGbMonth } from './prices.ts'

const DAY = 86_400_000

/** An image's GB in the registry for a month. */
const IMAGE_GB_MONTH = 0.1

/** Pages of the stores' files (a thousand each) listed at most, as the routers count a store's. */
const FILES_PAGES = 20
/** Folders whose next part is a project's name. */
const BY_PROJECT = ['packages/', 'sources/', 'uploads/', 'cache/', 'logs/builds/']
/** What another region's bucket gets from the home region with each deployment (crates/cli/src/regions.rs). */
const COPIED = ['packages/', 'static/']

export type StoredRegion = {
  region: string
  /** Dollars for a GB kept a month. */
  perGb: number
  /** Bytes kept on each day that has a figure, by the day's start. */
  days: Map<number, number>
  /** Bytes there now, when the bucket could be listed. */
  now: number | null
  /** What it's made of now, the biggest first; empty when it couldn't be listed. */
  kinds: Held[]
  /** What a bucket of one kind of thing keeps; the others are listed (`kinds`). */
  only?: string
  projects: Map<string, number>
  /** Deployments' code and files copied here from the home region, by the day's start and project ('' for files, which projects share). */
  copied?: Map<number, Map<string, number>>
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

/**
 * The buckets with one kind of thing in them, named for the account like the
 * main one: only their size is read, since what's in them is said already.
 */
async function ownBuckets(): Promise<{ name: string; region: string; only: string }[]> {
  const account = /-(\d{12})$/.exec(await bucket())?.[1]
  if (!account) return []
  return [
    { name: `forkrail-audit-${account}`, region: HOME_REGION, only: 'The audit trail of changes, kept a year' },
    { name: `forkrail-queue-${account}-${HOME_REGION}`, region: HOME_REGION, only: 'Queue messages too big to send as they are, kept 8 days' },
  ]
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
  const copied = new Map<number, Map<string, number>>()
  let total = 0
  let token: string | undefined
  let after: string | undefined
  let filesPages = 0
  do {
    const page = await client(S3Client, region).send(new ListObjectsV2Command({ Bucket: name, ContinuationToken: token, StartAfter: after }))
    after = undefined
    for (const o of page.Contents ?? []) {
      const key = o.Key ?? ''
      const size = o.Size ?? 0
      const kind = kindOf(key)
      const k = kinds.get(kind) ?? { bytes: 0, files: 0 }
      kinds.set(kind, { bytes: k.bytes + size, files: k.files + 1 })
      const under = BY_PROJECT.find((p) => key.startsWith(p))
      const project = under ? key.slice(under.length).split('/')[0] : ''
      // A folder's own files (a cache is `cache/<project>/…`) belong to the project; anything loose there doesn't.
      const whose = project && key.slice(under!.length).includes('/') ? project : ''
      if (whose) projects.set(whose, (projects.get(whose) ?? 0) + size)
      if (region !== HOME_REGION && o.LastModified && COPIED.some((p) => key.startsWith(p))) {
        const day = Math.floor(o.LastModified.getTime() / DAY) * DAY
        const that = copied.get(day) ?? new Map<string, number>()
        copied.set(day, that.set(whose, (that.get(whose) ?? 0) + size))
      }
      total += size
    }
    token = page.NextContinuationToken
    // Keys come in order: past enough of the stores' files, the listing goes on with what's after them.
    if (token && page.Contents?.at(-1)?.Key?.startsWith(FILES) && ++filesPages === FILES_PAGES) {
      token = undefined
      after = 'files0' // the first key after everything under files/
    }
  } while (token || after)
  return { total, kinds: [...kinds].map(([kind, v]) => ({ kind, ...v })), projects, copied, filesCut: filesPages >= FILES_PAGES }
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
  const [storedRegions, own, imgs] = await Promise.all([
    Promise.all(
      (await places()).map(async (region): Promise<StoredRegion | null> => {
        const name = await bucketOf(region)
        const [days, listed] = await Promise.all([sizes(name, region, from, until).catch(() => null), contentsCached(`${name}|${region}`).catch(() => null)])
        if (!days && !listed) return null
        const last = days?.size ? days.get(Math.max(...days.keys()))! : 0
        const held = listed && holds(listed, last)
        return {
          region,
          perGb: storedGbMonth(region) ?? storedGbMonth(HOME_REGION) ?? 0.023,
          days: days ?? new Map(),
          now: held?.now ?? null,
          kinds: held?.kinds ?? [],
          projects: listed?.projects ?? new Map(),
          copied: listed?.copied,
        }
      }),
    ),
    ownBuckets()
      .then((list) =>
        Promise.all(
          list.map(async ({ name, region, only }): Promise<StoredRegion | null> => {
            const days = await sizes(name, region, from, until).catch(() => null)
            // An install without it, or one that never had anything in it, has no size.
            if (!days?.size) return null
            return { region, perGb: storedGbMonth(region) ?? 0.023, days, now: null, kinds: [], projects: new Map(), only }
          }),
        ),
      )
      .catch(() => []),
    imagesCached().catch(() => []),
  ])
  return { regions: [...storedRegions, ...own].filter((r): r is StoredRegion => !!r), images: imgs, imagePerGb: IMAGE_GB_MONTH }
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
