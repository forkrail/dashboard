/*
 * A build log as the deployment page shows it: the steps with their times, and
 * the lines with their times from the start, coloured by what they say. The
 * steps are the ones forkrail writes (crates/cli/src/buildlog.rs). A redeploy
 * that publishes the earlier build again (one with no kept source, built where
 * it was deployed from) has only Publishing; one that builds again from its
 * kept source, in the builder, has them all.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query'

import { fetchBuildLog } from './api'
import type { BuildLine, BuildLogLine, BuildLogPage, BuildStep, DeployStatus } from './data/types'

const STEPS = ['Preparing', 'Installing dependencies', 'Building', 'Packaging', 'Publishing']
const REDEPLOY_STEPS = ['Publishing']

export type BuildLogData = BuildLogPage

/**
 * A deployment's whole log, kept up to date while it's being written: each
 * poll asks only for the lines after the last one here.
 */
export function useBuildLog(id: string, enabled: boolean) {
  const client = useQueryClient()
  const key = ['build-log', id]
  return useQuery({
    queryKey: key,
    enabled,
    queryFn: async (): Promise<BuildLogData> => {
      const prev = client.getQueryData<BuildLogData>(key)
      let lines = prev?.lines ?? []
      for (;;) {
        const after = lines.at(-1)?.seq ?? 0
        const page = await fetchBuildLog({ data: { id, after } })
        // Lines arrive in order; a gap means some came late, so read it all again.
        if (after > 0 && page.lines.length && page.lines[0].seq !== after + 1) {
          lines = []
          continue
        }
        lines = lines.concat(page.lines)
        if (!page.more) return { ...page, lines }
      }
    },
    refetchInterval: (q) => (q.state.data?.complete ? false : 1_000),
    staleTime: (q) => (q.state.data?.complete ? Infinity : 0),
  })
}

/** Terminal colour and cursor codes (Vite colours its output): kept in the log, not shown. */
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g

/** What a line says it is. */
function levelOf(l: BuildLogLine): BuildLine['level'] {
  if (l.stream === 'step') return 'step'
  if (l.stream === 'forkrail') {
    if (l.text.startsWith('Error: ')) return 'error'
    if (l.text.startsWith('warning: ') || l.text === 'Canceled') return 'warn'
    return 'muted'
  }
  if (/\b(error|failed)\b|ERR!|Traceback \(most recent call last\)/i.test(l.text) && !/\b0 errors?\b/i.test(l.text)) return 'error'
  if (/\bwarn(ing)?\b/i.test(l.text)) return 'warn'
  return 'info'
}

/** What forkrail's own build steps warned of (its lines that start `warning: `), each once, without the word. */
export function buildWarnings(lines: BuildLogLine[]): string[] {
  const out = lines.filter((l) => l.stream === 'forkrail' && l.text.startsWith('warning: ')).map((l) => l.text.slice('warning: '.length).replace(ANSI, ''))
  return [...new Set(out)]
}

/**
 * The steps and lines of a log, for a deployment in `status`; `now` for one
 * still running. `publishesOnly`: a redeploy that publishes the earlier build
 * again, whose only step is Publishing.
 */
export function buildView(lines: BuildLogLine[], status: DeployStatus, publishesOnly: boolean, now: number): { steps: BuildStep[]; lines: BuildLine[]; elapsedMs: number } {
  const start = lines[0]?.t ?? now
  const running = status === 'building' || status === 'queued'
  const end = running ? Math.max(now, lines.at(-1)?.t ?? now) : (lines.at(-1)?.t ?? start)
  const seen = lines.filter((l) => l.stream === 'step')
  const plan = stepOrder(
    seen.map((s) => s.text),
    publishesOnly ? REDEPLOY_STEPS : STEPS,
  )
  const lastSeen = seen.at(-1)?.text
  const lastIndex = lastSeen ? plan.indexOf(lastSeen) : -1

  const steps: BuildStep[] = plan.map((name, i) => {
    const at = seen.findIndex((s) => s.text === name)
    if (at < 0) return { name, status: running && i > lastIndex ? 'waiting' : 'skipped', ms: null }
    const from = seen[at].t
    const to = seen[at + 1]?.t ?? end
    const last = at === seen.length - 1
    const state: BuildStep['status'] = !last ? 'done' : running ? 'running' : status === 'ready' ? 'done' : 'failed'
    return { name, status: state, ms: Math.max(0, to - from) }
  })
  return {
    steps,
    lines: lines.map((l) => {
      const text = l.text.replace(ANSI, '')
      return { t: l.t - start, text, level: levelOf({ ...l, text }) }
    }),
    elapsedMs: Math.max(0, end - start),
  }
}

/**
 * The steps to show: the ones the log has shown, in its order, and the planned
 * ones it hasn't, each just before the first shown step that comes after it in
 * the plan (a skipped step keeps its place), or at the end (still to come). A
 * step the plan didn't expect can't land out of order.
 */
export function stepOrder(shown: string[], planned: readonly string[]): string[] {
  const out = [...new Set(shown)]
  for (const [i, name] of planned.entries()) {
    if (out.includes(name)) continue
    const before = planned.slice(i + 1).find((later) => out.includes(later))
    if (before) out.splice(out.indexOf(before), 0, name)
    else out.push(name)
  }
  return out
}
