import { useEffect, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Check, Circle, Loader2, Minus, X } from 'lucide-react'
import { toast } from 'sonner'

import { Tag } from '#/components/common'
import { SettingCard } from '#/components/settings'
import { SettingsSkeleton } from '#/components/skeletons'
import { ConfirmDialog, failed } from '#/components/staged'
import { Button } from '#/components/ui/button'
import { askUpgrade, q } from '#/lib/api'
import { ago, dateTime } from '#/lib/format'
import { type UpdateRun, type UpdateStep, type UpdatesView, type UpgradeOp, stopped, underWay } from '#/lib/updates'
import { cn } from '#/lib/utils'

export const Route = createFileRoute('/_app/settings/updates')({
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(q.updates())
  },
  pendingComponent: () => <SettingsSkeleton />,
  head: () => ({ meta: [{ title: 'Updates – forkrail' }] }),
  component: UpdatesPage,
})

/** How long a page waits for the upgrader to pick up what it was asked, before saying it didn't. */
const PICKUP_MS = 90_000

type Asked = { op: UpgradeOp['op']; at: number }

function UpdatesPage() {
  const client = useQueryClient()
  const [asked, setAsked] = useState<Asked | null>(null)
  const [loadedAt] = useState(() => Date.now())
  const { data } = useSuspenseQuery({
    ...q.updates(),
    // Every few seconds while something runs or was just asked for; otherwise now and then.
    refetchInterval: (query) => {
      const v = query.state.data as UpdatesView | undefined
      return asked || underWay(v?.run, Date.now()) ? 3_000 : 60_000
    },
  })
  const now = data.now
  const run = data.run
  const going = underWay(run, now)

  // What was asked shows as picked up once a run newer than the asking appears (or a check lands).
  useEffect(() => {
    if (!asked) return
    const picked = asked.op === 'check' ? (data.latest?.checkedAt ?? 0) >= asked.at - 5_000 : !!run && Math.max(run.startedAt, run.beatAt) >= asked.at - 5_000
    const refusedNow = asked.op !== 'check' && (data.refused?.at ?? 0) >= asked.at - 5_000
    if (refusedNow) {
      // Its card says why.
      setAsked(null)
    } else if (picked) {
      setAsked(null)
      if (asked.op === 'check') toast.success(data.newer ? `forkrail ${data.latest?.version} is out` : 'You have the newest release')
    } else if (Date.now() - asked.at > PICKUP_MS) {
      setAsked(null)
      toast.error("The upgrader didn't start", { description: 'Try again in a minute. If it keeps happening, run `forkrail upgrade` in a terminal.', duration: 15_000 })
    }
  }, [asked, data, run])

  const ask = async (op: UpgradeOp) => {
    try {
      await askUpgrade(op)
      setAsked({ op: op.op, at: Date.now() })
      await client.invalidateQueries({ queryKey: ['updates'] })
      return true
    } catch (e) {
      failed(op.op === 'check' ? "Couldn't check for a new release" : op.op === 'back' ? "Couldn't go back" : "Couldn't start the upgrade", e)
      return false
    }
  }

  const waiting = !!asked && asked.op !== 'check'
  const busy = going || waiting
  const finished = run?.state === 'done'
  // A stopped upgrade is tried again or undone (on its card) before anything else.
  const unfinished = stopped(run, now) && run?.op === 'upgrade'
  const runCard = run && <RunCard run={run} now={now} owner={data.owner} loadedAt={loadedAt} onRetry={() => ask({ op: 'continue', run: run.id })} onBack={() => ask({ op: 'back' })} />

  return (
    <div className="flex flex-col gap-6">
      <VersionCard data={data} checking={asked?.op === 'check'} disabled={busy} onCheck={() => void ask({ op: 'check' })} />
      {!data.version ? (
        <FirstUpgradeCard />
      ) : (
        <>
          {waiting && !going && <StartingCard op={asked.op} />}
          {data.refused && !busy && <RefusedCard refused={data.refused} now={now} />}
          {run && !finished && (going || !waiting) && runCard}
          {data.newer && data.latest && <NewReleaseCard data={data} disabled={busy || unfinished} onUpgrade={() => ask({ op: 'start', to: data.latest!.version })} />}
          {/* One that finished is history: below what can be done next. */}
          {run && finished && !waiting && runCard}
          {data.previous && !unfinished && <GoBackCard data={data} disabled={busy} onBack={() => ask({ op: 'back' })} />}
        </>
      )}
    </div>
  )
}

function VersionCard({ data, checking, disabled, onCheck }: { data: UpdatesView; checking: boolean; disabled: boolean; onCheck: () => void }) {
  const checked = data.latest?.checkedAt
  return (
    <SettingCard
      title="Version"
      description={data.version ? 'The release of forkrail this team runs: its router, builds and this dashboard.' : 'This install is from before releases were recorded.'}
      hint={
        data.owner
          ? checked
            ? `Looked for a new release ${ago(checked, data.now)}. It looks once a day and emails the alert address when one is out.`
            : 'It looks for a new release once a day and emails the alert address when one is out.'
          : 'An owner of the team can upgrade.'
      }
      action={
        data.owner && data.version ? (
          <Button size="sm" variant="outline" disabled={disabled || checking} onClick={onCheck}>
            {checking ? (
              <>
                <Loader2 className="animate-spin" /> Checking…
              </>
            ) : (
              'Check now'
            )}
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-mono text-lg font-medium">{data.version ?? '0.1.6 or older'}</span>
        {data.version && !data.newer && data.latest && <Tag tone="success">Up to date</Tag>}
        {data.newer && <Tag tone="signal">{data.latest?.version} is out</Tag>}
      </div>
      {data.installedAt && <p className="mt-1.5 text-sm text-muted-foreground">Since {dateTime(data.installedAt)}</p>}
    </SettingCard>
  )
}

/** An install from before upgrades: its first one is from a terminal, after which they're here. */
function FirstUpgradeCard() {
  return (
    <SettingCard title="Upgrade" description="Upgrade once from a terminal with AWS access to this install. After that, upgrades happen here.">
      <pre className="overflow-x-auto rounded-lg border bg-muted/40 px-3 py-2.5 font-mono text-xs leading-relaxed">
        {'curl -fsSL https://forkrail.com/install | sh\nforkrail upgrade'}
      </pre>
    </SettingCard>
  )
}

function StartingCard({ op }: { op: UpgradeOp['op'] }) {
  return (
    <SettingCard title={op === 'back' ? 'Going back' : 'Upgrading'} description="Starting…">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Waiting for the upgrader to begin.
      </p>
    </SettingCard>
  )
}

function RefusedCard({ refused, now }: { refused: NonNullable<UpdatesView['refused']>; now: number }) {
  const what = refused.op === 'back' ? 'Going back' : refused.op === 'continue' ? 'Trying again' : `Upgrading to ${refused.to}`
  return (
    <SettingCard title={`${what} was refused`} description={`Asked ${ago(refused.at, now)}${refused.by ? `, by ${refused.by}` : ''}. Nothing was changed.`}>
      <div className="max-w-2xl rounded-lg border border-error/25 bg-error-soft px-3.5 py-3 text-sm">
        <p className="font-medium text-error">The upgrader said</p>
        <p className="mt-1.5 break-words">{refused.why}</p>
      </div>
    </SettingCard>
  )
}

function NewReleaseCard({ data, disabled, onUpgrade }: { data: UpdatesView; disabled: boolean; onUpgrade: () => Promise<boolean> }) {
  const [confirming, setConfirming] = useState(false)
  const latest = data.latest!
  return (
    <SettingCard
      title={`forkrail ${latest.version}`}
      description={`A newer release than the ${data.version} this team runs.`}
      hint="Takes about 20 minutes. Your apps keep running while it does, and a step that fails puts back what was there."
      action={
        data.owner ? (
          <Button size="sm" disabled={disabled} onClick={() => setConfirming(true)}>
            Upgrade to {latest.version}
          </Button>
        ) : undefined
      }
    >
      {latest.notes.length > 0 && (
        <ul className="flex max-w-2xl list-disc flex-col gap-1.5 pl-5 text-sm">
          {latest.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {latest.monthlyUsd > 0 && <p className="mt-3 text-sm text-muted-foreground">Running it costs about ${latest.monthlyUsd} a month, plus what your apps use.</p>}
      {confirming && (
        <ConfirmDialog
          title={`Upgrade to ${latest.version}?`}
          description="The router, builds, alerts and this dashboard move to the new release, one at a time. Projects, deployments, domains and settings stay as they are."
          label="Upgrade"
          busy="Starting…"
          onClose={() => setConfirming(false)}
          onConfirm={onUpgrade}
        >
          <p className="text-sm text-muted-foreground">Afterwards you can go back to {data.version} from this page.</p>
        </ConfirmDialog>
      )}
    </SettingCard>
  )
}

function GoBackCard({ data, disabled, onBack }: { data: UpdatesView; disabled: boolean; onBack: () => Promise<boolean> }) {
  const [confirming, setConfirming] = useState(false)
  return (
    <SettingCard
      title={`Go back to ${data.previous}`}
      description={`Runs ${data.previous}'s router, builds and dashboard again. Projects, deployments, domains and settings stay as they are.`}
      hint={data.owner ? 'For when something in the new release doesn’t work for you. You can upgrade again afterwards.' : undefined}
      action={
        data.owner ? (
          <Button size="sm" variant="outline" disabled={disabled} onClick={() => setConfirming(true)}>
            Go back
          </Button>
        ) : undefined
      }
    >
      {confirming && (
        <ConfirmDialog
          title={`Go back to ${data.previous}?`}
          description={`The router, builds, alerts and this dashboard return to ${data.previous}, one at a time. Settings that only ${data.version} has are kept for when you upgrade again.`}
          label={`Go back to ${data.previous}`}
          busy="Starting…"
          onClose={() => setConfirming(false)}
          onConfirm={onBack}
        />
      )}
    </SettingCard>
  )
}

function RunCard({
  run,
  now,
  owner,
  loadedAt,
  onRetry,
  onBack,
}: {
  run: UpdateRun
  now: number
  owner: boolean
  loadedAt: number
  onRetry: () => Promise<boolean>
  onBack: () => Promise<boolean>
}) {
  const going = underWay(run, now)
  const halted = stopped(run, now)
  const [retrying, setRetrying] = useState(false)
  const [backing, setBacking] = useState(false)
  // An upgrade that stopped partway can also be undone: everything it replaced goes back to what ran.
  const undo = halted && owner && run.op === 'upgrade'
  const title = run.state === 'done' ? (run.op === 'back' ? `Last went back to ${run.to}` : `Last upgrade, to ${run.to}`) : run.op === 'back' ? `Going back to ${run.to}` : `Upgrade to ${run.to}`
  const who = run.place === 'terminal' ? `from a terminal (${run.by.replace(/^terminal \((.*)\)$/, '$1')})` : `by ${run.by}`
  const when = run.finishedAt ? `Finished ${ago(run.finishedAt, now)}` : `Started ${ago(run.startedAt, now)}`
  // A dashboard replaced while this page was open: the page itself is from before.
  const replaced = run.state === 'done' && (run.finishedAt ?? 0) > loadedAt && run.steps.some((s) => s.id === 'dashboard' && s.state === 'done')
  return (
    <SettingCard
      title={title}
      description={`${when}, ${who}.`}
      hint={
        replaced
          ? 'This page is from the dashboard before. Reload to see the new one.'
          : halted && owner
            ? run.state === 'failed'
              ? `Fix what it says, then try again: it carries on from the step that stopped. Or go back: everything it replaced returns to ${run.from}.`
              : 'It stopped answering partway. Try again: it carries on from the step it was on.'
            : going
              ? 'You can leave this page: it carries on without it.'
              : undefined
      }
      action={
        replaced ? (
          <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
            Reload
          </Button>
        ) : halted && owner ? (
          <span className="flex items-center gap-2">
            {undo && (
              <Button
                size="sm"
                variant="outline"
                disabled={retrying || backing}
                onClick={async () => {
                  setBacking(true)
                  await onBack()
                  setBacking(false)
                }}
              >
                {backing ? 'Starting…' : `Go back to ${run.from}`}
              </Button>
            )}
            <Button
              size="sm"
              disabled={retrying || backing}
              onClick={async () => {
                setRetrying(true)
                await onRetry()
                setRetrying(false)
              }}
            >
              {retrying ? 'Starting…' : 'Try again'}
            </Button>
          </span>
        ) : undefined
      }
    >
      <div className="flex items-center gap-2">
        {going ? (
          <Tag tone="signal">
            <Loader2 className="animate-spin" /> Running
          </Tag>
        ) : run.state === 'done' ? (
          <Tag tone="success">Done</Tag>
        ) : (
          <Tag tone="error">Stopped</Tag>
        )}
        <span className="font-mono text-xs text-muted-foreground">
          {run.from} → {run.to}
        </span>
      </div>
      <ol className="mt-4 flex max-w-xl flex-col gap-2">
        {run.steps.map((s) => (
          <StepRow key={s.id} step={s} stale={halted && s.state === 'running'} />
        ))}
      </ol>
      {run.problem && (
        <div className="mt-4 max-w-2xl rounded-lg border border-error/25 bg-error-soft px-3.5 py-3 text-sm">
          <p className="font-medium text-error">Stopped while {run.problem.action}</p>
          <p className="mt-1.5">{run.problem.cause}</p>
          <p className="mt-1.5 text-muted-foreground">{run.problem.fix}</p>
          {run.problem.said && <p className="mt-2 font-mono text-xs break-words text-muted-foreground">{run.problem.said}</p>}
        </div>
      )}
      {owner && !!run.lines?.length && (
        <details className="mt-4">
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">What it did</summary>
          <pre className="scroll-thin mt-2 max-h-72 overflow-auto rounded-lg border bg-muted/40 px-3 py-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap">{run.lines.join('\n')}</pre>
        </details>
      )}
    </SettingCard>
  )
}

function StepRow({ step, stale }: { step: UpdateStep; stale: boolean }) {
  const icon =
    step.state === 'done' ? (
      <Check className="size-4 text-success" />
    ) : step.state === 'skipped' ? (
      <Minus className="size-4 text-muted-foreground" />
    ) : step.state === 'failed' || stale ? (
      <X className="size-4 text-error" />
    ) : step.state === 'running' ? (
      <Loader2 className="size-4 animate-spin text-signal-ink" />
    ) : (
      <Circle className="size-3.5 text-muted-foreground/60" />
    )
  return (
    <li className="flex items-center gap-2.5 text-sm">
      <span className="flex size-4 items-center justify-center">{icon}</span>
      <span className={cn(step.state === 'waiting' && 'text-muted-foreground')}>{step.title}</span>
      {step.state === 'skipped' && <span className="text-xs text-muted-foreground">nothing to change</span>}
      {step.secs != null && step.state === 'done' && <span className="text-xs text-muted-foreground tabular-nums">{duration(step.secs)}</span>}
    </li>
  )
}

function duration(secs: number) {
  if (secs < 60) return `${secs}s`
  const m = Math.floor(secs / 60)
  return secs % 60 ? `${m}m ${secs % 60}s` : `${m}m`
}
