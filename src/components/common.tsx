import { useState, type ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'
import { ToggleGroup as ToggleGroupPrimitive } from 'radix-ui'

import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { Card } from '#/components/ui/card'

/* ── brand ───────────────────────────────────────────────────── */

/** The logo's squares on its 4 × 4 grid: [column, row]. */
const LOGO_CELLS = [
  [0, 0], [1, 0], [2, 0], [3, 0],
  [0, 1], [1, 1], [3, 1],
  [0, 2], [2, 2],
  [0, 3], [3, 3],
] as const

/**
 * forkrail's logo: eleven rounded squares on a 4 × 4 grid, and nothing else
 * (no tile, no border). They take the text's colour, so they're dark on a
 * light page and light on a dark one. The box is the grid itself, without the
 * artwork's margin (`brand/`), so a size is the logo's size. Each place picks
 * its own: 44 px on the sign-in page, 22 in the sidebar, 14 on a log's route.
 */
export function Logo({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 96.9 96.9" fill="currentColor" className={cn('size-6 shrink-0', className)} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      {LOGO_CELLS.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x * 25.38} y={y * 25.38} width={20.76} height={20.76} rx={4.04} />
      ))}
    </svg>
  )
}

/* ── page furniture ──────────────────────────────────────────── */

export function PageHeader({
  title,
  description,
  actions,
  className,
  actionsClassName,
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  className?: string
  actionsClassName?: string
}) {
  return (
    <div className={cn('mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-4', className)}>
      <div className="min-w-0">
        <h1 className="display text-3xl leading-9 text-foreground">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className={cn('flex flex-wrap items-center gap-2', actionsClassName)}>{actions}</div>}
    </div>
  )
}

export function SectionTitle({ children, action, className, id }: { children: ReactNode; action?: ReactNode; className?: string; id?: string }) {
  return (
    <div className={cn('mb-3 flex items-baseline justify-between gap-3', className)}>
      <h2 id={id} className="title flex min-w-0 items-baseline gap-2">
        {children}
      </h2>
      {action}
    </div>
  )
}

/** The quiet link at the right of a section title: "Details", "All deployments". */
export const sectionLink = 'shrink-0 text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline'

/** A surface: shadcn's Card without its padding, so each panel sets its own and follows the style. */
export function Panel({ className, children, ...props }: React.ComponentProps<'div'>) {
  return (
    <Card className={cn('gap-0 py-0', className)} {...props}>
      {children}
    </Card>
  )
}

export function PanelHeader({ title, description, actions, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5', className)}>
      <div className="min-w-0">
        <h2 className="title">{title}</h2>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Stat({ label, value, sub, className, tone }: { label: ReactNode; value: ReactNode; sub?: ReactNode; className?: string; tone?: 'error' }) {
  return (
    <div className={cn('min-w-0', className)}>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className={cn('display mt-1.5 text-3xl leading-none text-foreground', tone === 'error' && 'text-error')}>{value}</p>
      {sub && <div className="mt-1.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  )
}

/** A label above a value, for detail grids. */
export function Detail({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 min-w-0 text-sm text-foreground">{children}</dd>
    </div>
  )
}

export function Meter({ value, max, className, tone = 'chart' }: { value: number; max: number; className?: string; tone?: 'chart' | 'baseline' | 'success' | 'warning' | 'error' }) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1e-9, max)) * 100))
  const bg = { chart: 'bg-series', baseline: 'bg-baseline', success: 'bg-success', warning: 'bg-warning', error: 'bg-error' }[tone]
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-muted', className)} role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}>
      <div className={cn('h-full rounded-full transition-[width] duration-500', bg)} style={{ width: `${pct}%` }} />
    </div>
  )
}

/**
 * A small label, always a pill. `signal` is what's live (the current
 * deployment); the rest follow the status colours. `plain` is an outline, for
 * facts that aren't states ("Preview", "Owner", "Python").
 */
const TAG = {
  plain: 'border-input bg-card text-muted-foreground',
  signal: 'border-signal-line bg-signal-soft text-signal-ink',
  success: 'border-success/25 bg-success-soft text-success',
  warning: 'border-warning/30 bg-warning-soft text-warning',
  error: 'border-error/25 bg-error-soft text-error',
} as const

export function Tag({ tone = 'plain', className, children, ...props }: { tone?: keyof typeof TAG } & React.ComponentProps<'span'>) {
  return (
    <span className={cn('inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-medium whitespace-nowrap [&>svg]:size-3.5', TAG[tone], className)} {...props}>
      {children}
    </span>
  )
}

/**
 * A few choices side by side, one of them on: filters ("All, APIs, Test") and
 * view switches. The same height and edge as an input, so it sits in a toolbar.
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  className,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: ReactNode; count?: number; title?: string }[]
  label: string
  className?: string
}) {
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      value={value}
      onValueChange={(v) => v && onChange(v as T)}
      aria-label={label}
      className={cn('inline-flex h-9 shrink-0 items-center gap-0.5 rounded-full border border-input bg-card p-[3px]', className)}
    >
      {options.map((o) => (
        <ToggleGroupPrimitive.Item
          key={o.value}
          value={o.value}
          aria-label={o.title}
          title={o.title}
          className="inline-flex h-full min-w-8 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=on]:bg-foreground/8 data-[state=on]:text-foreground dark:data-[state=on]:bg-foreground/12 [&_svg]:size-4"
        >
          {o.label}
          {o.count != null && <span className="tnum text-xs font-normal text-subtle">{o.count}</span>}
        </ToggleGroupPrimitive.Item>
      ))}
    </ToggleGroupPrimitive.Root>
  )
}

/**
 * The rest of a long list, a page at a time: a first screen that fits, and one
 * button for more, with how far through the list it is.
 */
export function LoadMore({ shown, total, onMore, className }: { shown: number; total: number; onMore: () => void; className?: string }) {
  if (shown >= total) return null
  return (
    <div className={cn('flex items-center justify-center gap-3', className)}>
      <Button variant="outline" size="sm" onClick={onMore}>
        Load more
      </Button>
      <span className="tnum text-xs text-muted-foreground">
        {shown} of {total}
      </span>
    </div>
  )
}

/* ── projects ────────────────────────────────────────────────── */

/** `Python 3.12`, `Node.js 22`; a program on Amazon Linux is Go's or Rust's, which its framework says. */
export function runtimeLabel(runtime: string, framework?: string | null) {
  if (runtime === 'static') return 'Static'
  if (runtime.startsWith('provided')) return framework === 'Rust' ? 'Rust' : framework === 'Go' ? 'Go' : 'Go or Rust'
  return runtime.startsWith('python') ? `Python ${runtime.replace('python', '')}` : `Node.js ${runtime.replace('nodejs', '').replace('.x', '')}`
}

/* ── small tools ─────────────────────────────────────────────── */

export function Copyable({ text, display, className, mono = true }: { text: string; display?: ReactNode; className?: string; mono?: boolean }) {
  const [done, setDone] = useState(false)
  return (
    <span className={cn('group inline-flex min-w-0 items-center gap-1.5', className)}>
      <span className={cn('truncate', mono && 'font-mono text-xs')}>{display ?? text}</span>
      <button
        type="button"
        aria-label={`Copy ${text}`}
        onClick={() => {
          navigator.clipboard?.writeText(text).then(() => {
            setDone(true)
            setTimeout(() => setDone(false), 1200)
          })
        }}
        className="flex size-6 shrink-0 items-center justify-center rounded-md text-subtle transition-colors hover:bg-muted hover:text-foreground group-hover:text-muted-foreground"
      >
        {done ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
      </button>
    </span>
  )
}

/** Beside a control that doesn't work yet, which is disabled: it comes in a later release. */
export function Soon({ className }: { className?: string }) {
  return (
    <Tag className={cn('h-5 px-1.5 text-2xs', className)} title="Not available yet">
      Soon
    </Tag>
  )
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd className={cn('inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-input bg-muted px-1 font-sans text-2xs font-medium text-muted-foreground', className)}>
      {children}
    </kbd>
  )
}

/** A page's content column. `wide` pages (logs) use the whole width. */
export function Page({ children, className, wide }: { children: ReactNode; className?: string; wide?: boolean }) {
  return <div className={cn('mx-auto w-full px-4 py-6 md:px-8 md:py-8', wide ? 'max-w-none' : 'max-w-[1200px]', className)}>{children}</div>
}

/** A 404 inside the app: for an address, a project or a deployment that isn't there. */
export function NotFoundPage() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-6 py-28 text-center">
      <p className="display text-5xl text-subtle">404</p>
      <h1 className="mt-3 text-xl font-semibold">This page doesn't exist</h1>
      <p className="mt-2 text-sm text-muted-foreground">Check the address, or find the project with ⌘K.</p>
      <a href="/" className="mt-6 inline-flex h-9 items-center rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/88">
        Back to projects
      </a>
    </div>
  )
}
