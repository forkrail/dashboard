/*
 * Jobs from the dashboard: one op on a project's workflow runs and queue
 * topics. Looking is anyone's in the team; cancelling, running again and
 * sending again act on production's deployments too, so they're a member's
 * (`server/roles.ts`; the control function checks again). With sample data,
 * `server/jobs-sample.ts` answers. Otherwise `server/jobs.ts` reads what the
 * routers recorded, and asks control for what changes.
 */

import { createServerFn } from '@tanstack/react-start'
import { queryOptions } from '@tanstack/react-query'

import type { ControlResult } from '../server/control.ts'
import { JOBS_LOOKS, type JobsOp, type RunDetail, type RunList, type Topic, type TopicDetail, checkJobsOp } from './jobs.ts'

const SAMPLE = process.env.FORKRAIL_DATA === 'sample'

type Json = string | number | boolean | null | Json[] | { [k: string]: Json }

export const jobsOp = createServerFn({ method: 'POST' })
  .validator((d: JobsOp) => checkJobsOp(d))
  .handler(async ({ data }): Promise<ControlResult<Json>> => {
    const auth = await import('../server/auth.ts')
    await auth.need(JOBS_LOOKS.includes(data.op) ? 'viewer' : 'member')
    const viewer = await auth.current()
    if (SAMPLE) return (await import('../server/jobs-sample.ts')).run(data, viewer.login) as Promise<ControlResult<Json>>
    try {
      return { ok: true, result: (await (await import('../server/jobs.ts')).answer(data, viewer.login, viewer.role)) as Json }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  })

/** Ask `jobsOp` and have its answer, or its refusal as an error. */
export async function askJobs<T>(request: JobsOp): Promise<T> {
  const r = await jobsOp({ data: request })
  if (!r.ok) throw new Error(r.error)
  return r.result as unknown as T
}

/** A project's runs and topics. A change invalidates ['jobs', project]. */
export const jobsQ = {
  runs: (project: string) =>
    queryOptions({ queryKey: ['jobs', project, 'runs'], queryFn: () => askJobs<RunList>({ op: 'runs', project }).then((r) => ({ now: Date.now(), ...r })), refetchInterval: 10_000 }),
  run: (project: string, id: string) =>
    queryOptions({ queryKey: ['jobs', project, 'run', id], queryFn: () => askJobs<RunDetail>({ op: 'run', project, id }).then((r) => ({ now: Date.now(), ...r })), refetchInterval: 5_000 }),
  topics: (project: string) =>
    queryOptions({ queryKey: ['jobs', project, 'topics'], queryFn: () => askJobs<{ topics: Topic[] }>({ op: 'topics', project }).then((r) => ({ now: Date.now(), ...r })), refetchInterval: 10_000 }),
  topic: (project: string, topic: string) =>
    queryOptions({ queryKey: ['jobs', project, 'topic', topic], queryFn: () => askJobs<TopicDetail>({ op: 'topic', project, topic }).then((r) => ({ now: Date.now(), ...r })), refetchInterval: 10_000 }),
}
