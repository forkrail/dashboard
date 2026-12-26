/*
 * The operator's Infrastructure page: each router's host metrics (as
 * `forkrail routers` reads them), the accelerator, each region's functions and
 * their limit, the analytics box and certificates. Read-only calls only, and
 * only to forkrail's own resources (fleet.ts).
 */

import { LambdaClient, GetAccountSettingsCommand } from '@aws-sdk/client-lambda'
import { CloudWatchClient, GetMetricStatisticsCommand } from '@aws-sdk/client-cloudwatch'

import type { HostSeries, Infrastructure, Machine, Region, Router } from '../lib/data/types.ts'
import { T4G } from '../lib/capacity.ts'
import { REGION_PLACES } from '../lib/world.ts'
import { HOME_REGION, cached, client } from './aws.ts'
import { query } from './clickhouse.ts'
import { diskGbMonth, machineHour } from './prices.ts'
import { accelerator, machines, regions } from './fleet.ts'
import { certificates, routesNow, settings } from './state.ts'

type Host = {
  router_region: string
  router: string
  seconds: number
  cpu_busy: number
  load1: number
  load5: number
  load15: number
  mem_total: number
  mem_available: number
  disk_used: number
  disk_total: number
  rx: number
  tx: number
  tcp_established: number
  uptime: number
  latest: number
}

async function hosts(): Promise<Host[]> {
  // Counters are cumulative: a window's use is its last sample less its first.
  return query<Host>(
    `SELECT c.router_region AS router_region, c.router AS router, max(c.seconds) AS seconds,
            1 - sumIf(c.used, c.name = 'cpu_seconds_total' AND c.mode IN ('idle', 'iowait'))
                / greatest(sumIf(c.used, c.name = 'cpu_seconds_total'), 1e-9) AS cpu_busy,
            maxIf(c.last, c.name = 'load1') AS load1, maxIf(c.last, c.name = 'load5') AS load5, maxIf(c.last, c.name = 'load15') AS load15,
            maxIf(c.last, c.name = 'memory_total_bytes') AS mem_total, maxIf(c.last, c.name = 'memory_available_bytes') AS mem_available,
            maxIf(c.last, c.name = 'filesystem_used_bytes') AS disk_used, maxIf(c.last, c.name = 'filesystem_total_bytes') AS disk_total,
            sumIf(c.used, c.name = 'network_receive_bytes_total') / greatest(max(c.seconds), 1) AS rx,
            sumIf(c.used, c.name = 'network_transmit_bytes_total') / greatest(max(c.seconds), 1) AS tx,
            maxIf(c.last, c.name = 'tcp_connections_total' AND c.state = 'established') AS tcp_established,
            maxIf(c.last, c.name = 'uptime') AS uptime,
            max(c.latest) AS latest
     FROM (
       SELECT h.router_region AS router_region, h.router AS router, h.name AS name,
              h.tags['cpu'] AS core, h.tags['mode'] AS mode, h.tags['state'] AS state, h.tags['device'] AS device,
              greatest(argMax(h.value, h.time) - argMin(h.value, h.time), 0) AS used,
              argMax(h.value, h.time) AS last,
              dateDiff('millisecond', min(h.time), max(h.time)) / 1000 AS seconds,
              toUnixTimestamp64Milli(max(h.time)) AS latest
       FROM forkrail.host_metrics AS h
       WHERE h.time >= now() - INTERVAL 15 MINUTE AND (h.tags['mountpoint'] = '/' OR h.name NOT LIKE 'filesystem%')
         AND h.name NOT LIKE 'cgroup%'
       GROUP BY router_region, router, name, core, mode, state, device
     ) AS c
     GROUP BY router_region, router ORDER BY router_region`,
  )
}

async function cpuSeries(): Promise<{ router: string; t: number; cpu: number }[]> {
  return query(
    `SELECT m.router AS router, m.t AS t, 1 - sumIf(m.used, m.mode IN ('idle', 'iowait')) / greatest(sum(m.used), 1e-9) AS cpu
     FROM (
       SELECT h.router AS router, toUnixTimestamp(toStartOfMinute(h.time)) * 1000 AS t, h.tags['cpu'] AS core, h.tags['mode'] AS mode,
              greatest(argMax(h.value, h.time) - argMin(h.value, h.time), 0) AS used
       FROM forkrail.host_metrics AS h
       WHERE h.name = 'cpu_seconds_total' AND h.time >= now() - INTERVAL 61 MINUTE
       GROUP BY router, t, core, mode
     ) AS m
     GROUP BY router, t HAVING sum(m.used) > 0 ORDER BY t`,
  )
}

/**
 * CPU and memory of each forkrail service by cgroup, and which router colour is
 * live. `samples` is how many readings the window has of it: a job a timer
 * starts for a few seconds (the log export) exists only while it runs, so it
 * turns up in a reading or two on one router and none on another.
 */
async function services(): Promise<{ router: string; cgroup: string; cpu: number; mem: number; samples: number }[]> {
  return query(
    `SELECT s.router AS router, s.cgroup AS cgroup,
            sumIf(s.used, s.name = 'cgroup_cpu_usage_seconds_total') / greatest(max(s.seconds), 1) AS cpu,
            sumIf(s.last, s.name = 'cgroup_memory_current_bytes') AS mem,
            max(s.n) AS samples
     FROM (
       SELECT h.router AS router, h.tags['cgroup'] AS cgroup, h.name AS name,
              greatest(argMax(h.value, h.time) - argMin(h.value, h.time), 0) AS used, argMax(h.value, h.time) AS last,
              dateDiff('millisecond', min(h.time), max(h.time)) / 1000 AS seconds, count() AS n
       FROM forkrail.host_metrics AS h
       WHERE h.time >= now() - INTERVAL 15 MINUTE AND h.name LIKE 'cgroup%'
         AND h.tags['cgroup'] LIKE '%.service'
         AND (h.tags['cgroup'] LIKE '%forkrail%' OR h.tags['cgroup'] LIKE '%amazon-ssm-agent%' OR h.tags['cgroup'] LIKE '%systemd-journald%')
       GROUP BY router, cgroup, name
     ) AS s
     GROUP BY router, cgroup HAVING cpu > 0 OR mem > 0`,
  )
}

async function traffic(): Promise<{ router_region: string; rps: number }[]> {
  return query(
    `SELECT r.router_region AS router_region, sum(r.requests) / 900 AS rps
     FROM forkrail.requests_1m AS r WHERE r.minute >= now() - INTERVAL 15 MINUTE GROUP BY router_region`,
  )
}

/**
 * Each region's functions: how many of its apps' are deployed there, how many
 * of the account's are running at once, and the most that may. That limit is a
 * region's own, and it's shared with whatever else the account runs there.
 */
const lambda = cached(60_000, async () =>
  Promise.all(
    (await regions()).map(async (region) => {
      const lc = client(LambdaClient, region)
      const [account, functions, now10, peak, s] = await Promise.all([
        lc.send(new GetAccountSettingsCommand({})),
        // The apps' functions there, from the routing table. Not ListFunctions: it answers every
        // function of the account with its environment variables, and this role has no business
        // reading other workloads' secrets.
        routesNow().then((routes) => {
          const names = new Set<string>()
          for (const d of Object.values(routes.deployments)) {
            if (d.function && ((d.region ?? HOME_REGION) === region || (d.replicas && region in d.replicas))) names.add(d.function)
          }
          return names.size
        }),
        concurrency(region, 10 * 60_000, 60),
        concurrency(region, 24 * 60 * 60_000, 3600),
        settings().catch(() => null),
      ])
      return {
        region: region as Region,
        concurrencyNow: now10,
        concurrencyPeak24h: peak,
        limit: account.AccountLimit?.ConcurrentExecutions ?? 0,
        functions,
        codeBytes: account.AccountUsage?.TotalCodeSize,
        codeLimitBytes: account.AccountLimit?.TotalCodeSize,
        // Lambda has no API for it: what deploys were last refused, kept in the settings.
        memoryLimitMb: s?.memory_limits?.[region],
      }
    }),
  ),
)

/** The most of the account's functions running at once in the region over the window. */
async function concurrency(region: string, windowMs: number, period: number) {
  const end = new Date()
  const res = await client(CloudWatchClient, region).send(
    new GetMetricStatisticsCommand({
      Namespace: 'AWS/Lambda',
      MetricName: 'ConcurrentExecutions',
      StartTime: new Date(end.getTime() - windowMs),
      EndTime: end,
      Period: period,
      Statistics: ['Maximum'],
    }),
  )
  return Math.max(0, ...(res.Datapoints ?? []).map((d) => d.Maximum ?? 0))
}

/**
 * The store's own state. `reader` may read forkrail's tables and little of
 * `system` (not `disks` or `parts`), so the disk comes from the functions that
 * report on the data path and the stored size and rows from `system.tables`.
 */
const analytics = cached(60_000, async () => {
  const [info] = await query<{ version: string; disk_free: number; disk_total: number; stored: number; total_rows: number; lag_s: number | null }>(
    `SELECT version() AS version,
            filesystemAvailable() AS disk_free,
            filesystemCapacity() AS disk_total,
            (SELECT sum(t.total_bytes) FROM system.tables AS t WHERE t.database = currentDatabase()) AS stored,
            (SELECT sum(t.total_rows) FROM system.tables AS t WHERE t.database = currentDatabase()) AS total_rows,
            (SELECT if(count() = 0, NULL, dateDiff('millisecond', max(q.time), now64(6)) / 1000) FROM forkrail.requests AS q WHERE q.time >= now() - INTERVAL 1 HOUR) AS lag_s`,
  )
  return info
})

export async function infrastructure(): Promise<Infrastructure> {
  const [hs, series, svc, tr, inst, acc, lam, an, certs] = await Promise.all([
    hosts(),
    cpuSeries(),
    services(),
    traffic(),
    machines().catch(() => new Map()),
    accelerator().catch(() => null),
    lambda().catch(() => []),
    analytics().catch(() => null),
    certificates().catch(() => []),
  ])
  const routers: Router[] = hs.map((h) => {
    const i = inst.get(h.router)
    const all = svc.filter((s) => s.router === h.router)
    // Only what runs all the time: a service is in every reading, a timer's job in one or two.
    const most = Math.max(0, ...all.map((s) => s.samples))
    const mine = all.filter((s) => s.samples >= most / 2)
    const blue = mine.filter((s) => s.cgroup.includes('forkrail-router@blue')).reduce((a, s) => a + s.cpu, 0)
    const green = mine.filter((s) => s.cgroup.includes('forkrail-router@green')).reduce((a, s) => a + s.cpu, 0)
    const pts: HostSeries[] = series.filter((s) => s.router === h.router).map((s) => ({ t: s.t, cpu: s.cpu * 100, mem: 0, rps: 0, netMbps: 0 }))
    const name = (c: string) => c.replace(/^.*\//, '').replace(/\.service$/, '').replace(/\\x40/g, '@')
    return {
      region: h.router_region as Region,
      instance: h.router,
      type: i?.type ?? '',
      ip: i?.ip ?? '',
      color: green > blue ? 'green' : 'blue',
      version: '',
      uptimeS: h.uptime,
      cpuPct: h.cpu_busy * 100,
      memPct: (1 - h.mem_available / Math.max(1, h.mem_total)) * 100,
      load: [h.load1, h.load5, h.load15],
      rps: tr.find((t) => t.router_region === h.router_region)?.rps ?? 0,
      tunnels: h.tcp_established,
      workers: 0,
      certs: certs.length,
      dial: acc?.dials.get(h.router_region)?.dial ?? 100,
      healthy: Date.now() - h.latest < 2 * 60_000 && (acc?.dials.get(h.router_region)?.healthy ?? true),
      series: pts,
      services: mine
        .map((s) => ({ name: name(s.cgroup), cpuPct: s.cpu * 100, memMb: s.mem / 1048576 }))
        .sort((a, b) => b.memMb - a.memMb),
      diskPct: (h.disk_used / Math.max(1, h.disk_total)) * 100,
      netInMbps: (h.rx * 8) / 1e6,
      netOutMbps: (h.tx * 8) / 1e6,
    } as Router
  })
  return {
    routers,
    accelerator: acc
      ? { name: acc.name, ips: acc.ips, ports: acc.ports, healthCheck: acc.healthCheck, status: acc.status }
      : { name: 'forkrail', ips: [], ports: '', healthCheck: '', status: 'in-progress' },
    analytics: {
      ok: !!an,
      version: an ? `ClickHouse ${an.version}` : 'ClickHouse',
      diskUsedGb: an ? (an.disk_total - an.disk_free) / 1073741824 : 0,
      diskGb: an ? an.disk_total / 1073741824 : 0,
      storedGb: an ? (an.stored ?? 0) / 1073741824 : 0,
      totalRows: an?.total_rows ?? 0,
      lagS: an?.lag_s ?? null,
    },
    lambda: lam,
    certificates: certs,
    machines: [...inst.values()].filter((m) => m.state === 'running').map(machineView),
    regionOptions: Object.keys(REGION_PLACES).map((region) => ({ region, hourly: machineHour('t4g.small', region) })),
  }
}

/** A machine with the sizes of its family it could move to (t4g, the one priced here), smallest first. */
function machineView(m: { id: string; region: string; name: string; type: string; diskGb: number | null }): Machine {
  const [family] = m.type.split('.')
  return {
    id: m.id,
    region: m.region,
    name: m.name,
    type: m.type,
    diskGb: m.diskGb,
    hourly: machineHour(m.type, m.region),
    diskGbMonth: diskGbMonth(m.region),
    sizes: family === 't4g' ? T4G.map((t) => ({ ...t, hourly: machineHour(t.type, m.region) })) : [],
  }
}
