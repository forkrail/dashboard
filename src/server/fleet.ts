/*
 * What this install is running, read from the account: every machine tagged
 * project=forkrail with its disks and public address, and the accelerator
 * named `forkrail` (never another accelerator in the account). The infrastructure page shows them and
 * the usage page prices them, so both read the same facts. Read-only calls.
 */

import { EC2Client, DescribeInstancesCommand, DescribeVolumesCommand } from '@aws-sdk/client-ec2'
import {
  GlobalAcceleratorClient,
  ListAcceleratorsCommand,
  ListEndpointGroupsCommand,
  ListListenersCommand,
} from '@aws-sdk/client-global-accelerator'

import { KMSClient, ListAliasesCommand } from '@aws-sdk/client-kms'

import { FUNCTION_REGIONS } from '../lib/regions.ts'
import { HOME_REGION, cached, client } from './aws.ts'
import { settings } from './state.ts'

export type Machine = {
  id: string
  region: string
  /** The `Name` tag: `forkrail-router`, `forkrail-analytics`, or something else that was left running. */
  name: string
  type: string
  state: string
  ip: string
  launchedAt: number
  /** Its disks together, or null when the role may not read volumes. */
  diskGb: number | null
}

/** The regions with routers: home first. */
export async function regions(): Promise<string[]> {
  return [...new Set([HOME_REGION, ...((await settings()).regions ?? [])])]
}

/** One of forkrail's encryption keys. */
export type OwnKey = { region: string; alias: string; since: number }

/**
 * forkrail's keys, in every region it may be in. A region set up for functions
 * alone has no router, and is in no list: its own key for env var values says
 * it's there (crates/cli/src/regions.rs `prepare`). A region that doesn't
 * answer, such as one the account hasn't turned on, has none.
 */
export const ownKeys = cached(
  60 * 60_000,
  async (): Promise<OwnKey[]> => {
    const all = new Set([...(await regions()), ...FUNCTION_REGIONS.map((r) => r.region)])
    const found = await Promise.all(
      [...all].map(async (region) => {
        const mine: OwnKey[] = []
        let marker: string | undefined
        do {
          const page = await client(KMSClient, region).send(new ListAliasesCommand({ Marker: marker, Limit: 100 }))
          for (const a of page.Aliases ?? []) if (a.AliasName?.startsWith('alias/forkrail')) mine.push({ region, alias: a.AliasName, since: a.CreationDate?.getTime() ?? 0 })
          marker = page.Truncated ? page.NextMarker : undefined
        } while (marker)
        return mine
      }).map((r) => r.catch(() => [])),
    )
    return found.flat()
  },
  6 * 60 * 60_000,
)

/** Every region forkrail keeps something in: those with routers, and those set up for functions alone. */
export async function places(): Promise<string[]> {
  return [...new Set([...(await regions()), ...(await ownKeys().catch(() => [])).map((k) => k.region)])]
}

/** forkrail's machines by instance id. Terminated ones are left out. */
export const machines = cached(5 * 60_000, async () => {
  const out = new Map<string, Machine>()
  await Promise.all(
    (await regions()).map(async (region) => {
      const ec2 = client(EC2Client, region)
      const res = await ec2.send(new DescribeInstancesCommand({ Filters: [{ Name: 'tag:project', Values: ['forkrail'] }] }))
      const found = (res.Reservations ?? []).flatMap((r) => r.Instances ?? []).filter((i) => i.InstanceId && !['terminated', 'shutting-down'].includes(i.State?.Name ?? ''))
      // Sizes are on the volumes, not the instances. An older role can't read them: the disks are then left unpriced.
      const ids = found.map((i) => i.InstanceId as string)
      const disks = new Map<string, number>()
      let readable = true
      if (ids.length)
        try {
          const vols = await ec2.send(new DescribeVolumesCommand({ Filters: [{ Name: 'attachment.instance-id', Values: ids }] }))
          for (const v of vols.Volumes ?? [])
            for (const a of v.Attachments ?? []) if (a.InstanceId) disks.set(a.InstanceId, (disks.get(a.InstanceId) ?? 0) + (v.Size ?? 0))
        } catch {
          readable = false
        }
      for (const i of found)
        out.set(i.InstanceId as string, {
          id: i.InstanceId as string,
          region,
          name: i.Tags?.find((t) => t.Key === 'Name')?.Value ?? '',
          type: i.InstanceType ?? '',
          state: i.State?.Name ?? '',
          ip: i.PublicIpAddress ?? '',
          launchedAt: i.LaunchTime?.getTime() ?? 0,
          diskGb: readable ? (disks.get(i.InstanceId as string) ?? 0) : null,
        })
    }),
  )
  return out
})

export const accelerator = cached(5 * 60_000, async () => {
  // Global Accelerator's API lives in us-west-2.
  const ga = client(GlobalAcceleratorClient, 'us-west-2')
  const list = await ga.send(new ListAcceleratorsCommand({}))
  const acc = list.Accelerators?.find((a) => a.Name === 'forkrail')
  if (!acc?.AcceleratorArn) return null
  const listeners = await ga.send(new ListListenersCommand({ AcceleratorArn: acc.AcceleratorArn }))
  const ports = (listeners.Listeners ?? []).flatMap((l) => (l.PortRanges ?? []).map((p) => `${l.Protocol} ${p.FromPort === p.ToPort ? p.FromPort : `${p.FromPort}-${p.ToPort}`}`))
  const groups = (await Promise.all((listeners.Listeners ?? []).map((l) => ga.send(new ListEndpointGroupsCommand({ ListenerArn: l.ListenerArn }))))).flatMap((g) => g.EndpointGroups ?? [])
  const dials = new Map<string, { dial: number; healthy: boolean }>()
  for (const g of groups) {
    const region = g.EndpointGroupRegion ?? ''
    const healthy = (g.EndpointDescriptions ?? []).every((e) => e.HealthState === 'HEALTHY')
    const prev = dials.get(region)
    dials.set(region, { dial: g.TrafficDialPercentage ?? 100, healthy: (prev?.healthy ?? true) && healthy })
  }
  const g0 = groups[0]
  return {
    /** The last part of its ARN, which is how CloudWatch names it. */
    id: acc.AcceleratorArn.split('/').pop() ?? '',
    name: acc.Name ?? 'forkrail',
    ips: (acc.IpSets ?? []).flatMap((s) => s.IpAddresses ?? []),
    createdAt: acc.CreatedTime?.getTime() ?? 0,
    ports: [...new Set(ports)].join(', '),
    healthCheck: g0 ? `${g0.HealthCheckProtocol} :${g0.HealthCheckPort} ${g0.HealthCheckPath ?? ''} every ${g0.HealthCheckIntervalSeconds} s` : '',
    status: (acc.Status === 'DEPLOYED' ? 'deployed' : 'in-progress') as 'deployed' | 'in-progress',
    dials,
  }
})
