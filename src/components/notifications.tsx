/*
 * The bell in the top bar: the signed-in person's newest notifications, with
 * how many they haven't read. Opening it marks the ones it shows read (they
 * keep their mark until it closes); each can be archived, and archived ones
 * have their own tab. Asked again every minute while the page is visible.
 * What reaches the bell at all is chosen in Account → Notifications.
 */

import { useState } from 'react'
import { Link, useRouter } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, ArchiveRestore, Bell, CirclePause, CircleX, EyeOff, Gauge, LockKeyholeOpen, Settings, ShieldAlert, TrendingUp, Zap } from 'lucide-react'
import { toast } from 'sonner'

import { Segmented } from '#/components/common'
import { Button } from '#/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '#/components/ui/popover'
import { archiveNotification, type fetchNotifications, markNotificationsRead, q } from '#/lib/api'
import { ago, dateTime } from '#/lib/format'
import type { Notification } from '#/lib/notify'
import { cn } from '#/lib/utils'

type Feed = Awaited<ReturnType<typeof fetchNotifications>>

const KIND: Record<string, { icon: typeof Bell; tone: string }> = {
  deployment_failed: { icon: CircleX, tone: 'text-error' },
  certificate_failed: { icon: LockKeyholeOpen, tone: 'text-warning' },
  attack_detected: { icon: ShieldAlert, tone: 'text-warning' },
  budget_reached: { icon: Gauge, tone: 'text-warning' },
  project_paused: { icon: CirclePause, tone: 'text-error' },
  spend_fast: { icon: Zap, tone: 'text-warning' },
  spend_blind: { icon: EyeOff, tone: 'text-warning' },
  budget_raised: { icon: TrendingUp, tone: 'text-signal-ink' },
}

export function NotificationBell() {
  const client = useQueryClient()
  const router = useRouter()
  const { data, error } = useQuery(q.notifications())
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'inbox' | 'archived'>('inbox')
  // The ones that were unread when the bell opened: they keep their mark while it's open.
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const key = q.notifications().queryKey
  const unread = data?.unread ?? 0

  const change = (edit: (f: Feed) => Feed) => client.setQueryData(key, (old) => (old ? edit(old as Feed) : old))

  const onOpen = (next: boolean) => {
    setOpen(next)
    if (!next) {
      setFresh(new Set())
      return
    }
    setTab('inbox')
    const ids = (data?.inbox ?? []).filter((n) => n.readAt === null).map((n) => n.id)
    setFresh(new Set(ids))
    if (!ids.length) return
    const now = Date.now()
    change((f) => ({ ...f, unread: Math.max(0, f.unread - ids.length), inbox: f.inbox.map((n) => (ids.includes(n.id) ? { ...n, readAt: now } : n)) }))
    markNotificationsRead({ data: { ids } }).catch(() => void client.invalidateQueries({ queryKey: key }))
  }

  const archive = async (n: Notification, archived: boolean) => {
    const now = Date.now()
    change((f) =>
      archived
        ? { ...f, unread: n.readAt === null ? Math.max(0, f.unread - 1) : f.unread, inbox: f.inbox.filter((x) => x.id !== n.id), archived: [{ ...n, archivedAt: now, readAt: n.readAt ?? now }, ...f.archived] }
        : { ...f, archived: f.archived.filter((x) => x.id !== n.id), inbox: [...f.inbox, { ...n, archivedAt: null }].sort((a, b) => b.at - a.at) },
    )
    try {
      await archiveNotification({ data: { id: n.id, archived } })
    } catch (e) {
      toast.error(archived ? 'Not archived' : 'Not moved back', { description: (e as Error).message })
      void client.invalidateQueries({ queryKey: key })
    }
  }

  const go = (link: string) => {
    setOpen(false)
    setFresh(new Set())
    if (link.startsWith('/')) router.history.push(link)
    else window.open(link, '_blank', 'noopener,noreferrer')
  }

  const list = tab === 'inbox' ? (data?.inbox ?? []) : (data?.archived ?? [])
  const now = data?.now ? Math.max(data.now, Date.now()) : Date.now()

  return (
    <Popover open={open} onOpenChange={onOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="relative text-muted-foreground" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
          <Bell />
          {unread > 0 && (
            <span className="tnum absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-2xs leading-none font-semibold text-primary-foreground ring-2 ring-background">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-[380px] max-w-[calc(100vw-1rem)] gap-0 overflow-hidden p-0">
        <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
          <h2 className="title">Notifications</h2>
          {data?.account !== false && (
            <Segmented
              value={tab}
              onChange={setTab}
              label="Which notifications"
              className="h-8"
              options={[
                { value: 'inbox', label: 'Inbox' },
                { value: 'archived', label: 'Archived', count: data?.archived.length || undefined },
              ]}
            />
          )}
        </div>
        <div className="scroll-thin max-h-[min(440px,60svh)] overflow-y-auto">
          {error ? (
            <p className="px-4 py-8 text-center text-sm text-error">The notifications couldn't be read: {(error as Error).message}</p>
          ) : !data ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">Loading…</p>
          ) : !data.account ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">Notifications are kept for each account, and this dashboard runs without sign-in.</p>
          ) : list.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
              <Bell className="size-5 text-subtle" />
              <p className="text-sm text-muted-foreground">{tab === 'inbox' ? 'Nothing new. Failures and attacks show up here.' : 'Nothing archived.'}</p>
            </div>
          ) : (
            <ul className="divide-y">
              {list.map((n) => (
                <Item key={n.id} n={n} now={now} lit={fresh.has(n.id) || n.readAt === null} archived={tab === 'archived'} onGo={go} onArchive={() => void archive(n, tab === 'inbox')} />
              ))}
            </ul>
          )}
        </div>
        <div className="flex items-center justify-between gap-3 border-t bg-muted/40 px-4 py-2.5">
          <span className="text-xs text-muted-foreground">{data?.account ? `${unread} unread` : ''}</span>
          <Link to="/account/notifications" onClick={() => setOpen(false)} className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
            <Settings className="size-3.5" />
            Notification settings
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function Item({ n, now, lit, archived, onGo, onArchive }: { n: Notification; now: number; lit: boolean; archived: boolean; onGo: (link: string) => void; onArchive: () => void }) {
  const kind = KIND[n.type] ?? { icon: Bell, tone: 'text-muted-foreground' }
  const Icon = kind.icon
  const body = (
    <>
      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-muted">
        <Icon className={cn('size-4', kind.tone)} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          {lit && <span className="size-2 shrink-0 rounded-full bg-signal-mark" aria-label="Unread" />}
          <span className={cn('truncate text-sm', lit ? 'font-semibold' : 'font-medium')}>{n.title}</span>
        </span>
        {n.body && <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{n.body}</span>}
        <span className="mt-1 block text-xs text-subtle" title={dateTime(n.at)}>
          {ago(n.at, now)}
        </span>
      </span>
    </>
  )
  return (
    <li className="group relative flex items-start gap-1 pr-2 transition-colors hover:bg-muted/60">
      {n.link ? (
        <button type="button" onClick={() => onGo(n.link!)} className="flex min-w-0 flex-1 items-start gap-3 py-3 pl-4 text-left outline-none focus-visible:bg-muted">
          {body}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-start gap-3 py-3 pl-4">{body}</div>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        className="mt-2 shrink-0 text-subtle opacity-100 hover:text-foreground md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100"
        aria-label={archived ? 'Move back to the inbox' : 'Archive'}
        title={archived ? 'Move back to the inbox' : 'Archive'}
        onClick={onArchive}
      >
        {archived ? <ArchiveRestore /> : <Archive />}
      </Button>
    </li>
  )
}
