import type { ReactNode } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'

import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { Card } from '#/components/ui/card'

/** A settings block: a title, a control, and a footer with a hint and Save. */
export function SettingCard({
  id,
  title,
  description,
  children,
  hint,
  action,
  danger,
}: {
  id?: string
  title: string
  description?: ReactNode
  children?: ReactNode
  hint?: ReactNode
  action?: ReactNode
  danger?: boolean
}) {
  return (
    <Card id={id} className={cn('scroll-mt-20 gap-0 py-0', danger && 'ring-error/35')}>
      <div className="p-5">
        <h2 className="title">{title}</h2>
        {description && <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>}
        {children && <div className="mt-4">{children}</div>}
      </div>
      {(hint || action) && (
        <div className={cn('flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3', danger ? 'border-error/25 bg-error-soft' : 'bg-muted/40')}>
          <p className="min-w-0 flex-1 basis-64 text-xs text-muted-foreground">{hint}</p>
          {action}
        </div>
      )}
    </Card>
  )
}

export function SaveButton({ dirty, onClick, busy }: { dirty: boolean; onClick: () => void; busy?: boolean }) {
  return (
    <Button size="sm" disabled={!dirty || busy} onClick={onClick}>
      {busy ? 'Saving…' : 'Save'}
    </Button>
  )
}

const NAV_ITEM = cn(
  'relative shrink-0 rounded-full border px-3.5 py-1.5 text-sm text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground',
  'md:rounded-lg md:border-transparent md:px-3 md:hover:border-transparent md:hover:bg-muted',
  'before:absolute before:top-1/2 before:left-0 before:hidden before:h-4 before:w-[3px] before:-translate-y-1/2 before:rounded-r-full before:bg-signal-mark',
)
/** The chosen item: filled on a phone, where the items wrap as buttons; marked in the signal colour beside the page. */
const NAV_ACTIVE = cn(
  'border-foreground bg-foreground font-medium text-background hover:border-foreground hover:text-background',
  'md:border-transparent md:bg-muted md:text-signal-ink md:hover:bg-muted md:hover:text-signal-ink md:before:block',
)

/**
 * The left column of a settings page (wrapped buttons above it on a phone).
 * Items are routes, active when the address is theirs, or carry their own
 * `active` (sections of one page, chosen by search).
 */
export function SettingsNav({
  items,
}: {
  items: { label: string; to: string; params?: Record<string, string>; search?: Record<string, string | undefined>; active?: boolean }[]
}) {
  const pathname = useRouterState({ select: (r) => r.location.pathname.replace(/\/$/, '') || '/' })
  return (
    <nav aria-label="Settings" className="flex flex-wrap gap-2 md:sticky md:top-20 md:flex-col md:gap-1 md:self-start">
      {items.map((it) => {
        // A route item without params is active on its own path; sections say so themselves.
        const active = it.active ?? pathname === it.to
        return (
          <Link key={it.label} to={it.to} params={it.params} search={it.search} activeOptions={{ exact: true }} className={cn(NAV_ITEM, active && NAV_ACTIVE)} aria-current={active ? 'page' : undefined}>
            {it.label}
          </Link>
        )
      })}
    </nav>
  )
}
