import type { DeployStatus as Status } from '#/lib/data/types'
import { cn } from '#/lib/utils'

/*
 * One vocabulary for every status in the app: a dot and a word.
 * Green ready, amber building, red error, grey queued or canceled. The dot
 * never carries the meaning alone.
 */

const DEPLOY: Record<Status, { label: string; color: string; pulse?: boolean }> = {
  ready: { label: 'Ready', color: 'text-success' },
  building: { label: 'Building', color: 'text-warning', pulse: true },
  queued: { label: 'Queued', color: 'text-neutral' },
  error: { label: 'Error', color: 'text-error' },
  canceled: { label: 'Canceled', color: 'text-neutral' },
}

export const deployLabel = (s: Status) => DEPLOY[s].label

export function Dot({ className, pulse }: { className?: string; pulse?: boolean }) {
  return <span aria-hidden className={cn('dot', pulse && 'dot-pulse', className)} />
}

export function DeployStatus({ status, className, showLabel = true }: { status: Status; className?: string; showLabel?: boolean }) {
  const s = DEPLOY[status]
  return (
    <span className={cn('inline-flex items-center gap-2 text-sm text-foreground', className)}>
      <Dot className={s.color} pulse={s.pulse} />
      {showLabel ? s.label : <span className="sr-only">{s.label}</span>}
    </span>
  )
}

export function statusTone(code: number) {
  if (code >= 500 || code === 0) return 'text-error'
  if (code >= 400) return 'text-warning'
  return 'text-success'
}

export function HttpStatus({ code, className }: { code: number; className?: string }) {
  return (
    <span className={cn('tnum inline-flex items-center gap-1.5 font-mono text-xs', code >= 400 ? statusTone(code) : 'text-foreground', className)}>
      {code || '—'}
    </span>
  )
}
