import { useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Loader2, Mail, MailCheck } from 'lucide-react'
import { toast } from 'sonner'

import { Tag } from '#/components/common'
import { SettingCard } from '#/components/settings'
import { SettingsSkeleton } from '#/components/skeletons'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Switch } from '#/components/ui/switch'
import { q, sendVerifyEmail, setNotifyChannel } from '#/lib/api'
import { ago, dateTime, useNow } from '#/lib/format'
import { type Channel, type NotifyPrefs, type NotifyType, NOTIFY_KINDS, channelOn, cleanEmail } from '#/lib/notify'
import { cn } from '#/lib/utils'

/** Which notifications reach you, in the bell and by email, and the address they go to. */
export const Route = createFileRoute('/_app/account/notifications/')({
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(q.notifyPrefs())
  },
  head: () => ({ meta: [{ title: 'Notifications – forkrail' }] }),
  pendingComponent: () => <SettingsSkeleton />,
  component: NotificationSettings,
})

type Prefs = NotifyPrefs & { now: number }

function NotificationSettings() {
  const { data } = useSuspenseQuery(q.notifyPrefs())
  if (!data.account) {
    return (
      <SettingCard
        title="Notifications"
        description="Notifications are kept for each person, and this dashboard is running on your own machine without sign-in, so there's nobody to send them to."
        hint="Sign in with GitHub on the install's dashboard to choose yours."
      />
    )
  }
  return (
    <div className="flex flex-col gap-6">
      <KindsCard prefs={data} />
      <AddressCard key={`${data.email}:${data.pending?.email ?? ''}`} prefs={data} />
    </div>
  )
}

/** The kinds × Web / Email switches. Each change is saved at once. */
function KindsCard({ prefs }: { prefs: Prefs }) {
  const client = useQueryClient()
  const [busy, setBusy] = useState<string | null>(null)
  const kinds = NOTIFY_KINDS.filter((k) => prefs.owner || !k.owners)

  const flip = async (type: NotifyType, channel: Channel, on: boolean) => {
    setBusy(`${type}:${channel}`)
    const key = q.notifyPrefs().queryKey
    const was = client.getQueryData(key)
    client.setQueryData(key, (old) => {
      if (!old) return old
      const list = new Set(old.off[type] ?? [])
      if (on) list.delete(channel)
      else list.add(channel)
      return { ...old, off: { ...old.off, [type]: [...list] } }
    })
    try {
      const saved = await setNotifyChannel({ data: { type, channel, on } })
      client.setQueryData(key, (old) => (old ? { ...old, ...saved } : old))
    } catch (e) {
      client.setQueryData(key, was)
      toast.error('Not saved', { description: (e as Error).message, duration: 15_000 })
    } finally {
      setBusy(null)
    }
  }

  return (
    <SettingCard
      title="Notifications"
      description="Where each kind reaches you: the bell at the top of every page, and email. Changes are saved as you make them."
      hint={
        !prefs.teamEmail ? (
          <EmailOff owner={prefs.owner} />
        ) : prefs.email ? (
          <>Email goes to {prefs.email}.</>
        ) : (
          'Email needs a verified address: add yours below.'
        )
      }
    >
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
              <th className="px-4 py-2.5 font-medium">Notification</th>
              <th className="w-14 px-1 py-2.5 text-center font-medium sm:w-20 sm:px-3">Web</th>
              <th className={cn('w-14 px-1 py-2.5 text-center font-medium sm:w-20 sm:px-3', !prefs.teamEmail && 'opacity-50')}>Email</th>
            </tr>
          </thead>
          <tbody>
            {kinds.map((k) => (
              <tr key={k.type} className="border-b last:border-0">
                <td className="py-3 pr-2 pl-4 sm:pr-4">
                  <p className="font-medium">{k.label}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{k.what}</p>
                </td>
                {(['web', 'email'] as const).map((channel) => {
                  const greyed = channel === 'email' && !prefs.teamEmail
                  return (
                    <td key={channel} className={cn('px-1 py-3 text-center sm:px-3', greyed && 'opacity-50')}>
                      <Switch
                        checked={channelOn(prefs, k.type, channel)}
                        disabled={greyed || busy === `${k.type}:${channel}`}
                        onCheckedChange={(on) => void flip(k.type, channel, on)}
                        aria-label={`${k.label} by ${channel === 'web' ? 'the bell' : 'email'}`}
                      />
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!prefs.owner && <p className="mt-3 text-xs text-muted-foreground">Owners also get certificate renewal failures and attack alerts.</p>}
    </SettingCard>
  )
}

function EmailOff({ owner }: { owner: boolean }) {
  return owner ? (
    <>
      This install sends no email yet: set it up in{' '}
      <Link to="/settings/email" className="font-medium text-foreground underline-offset-4 hover:underline">
        Settings → Email
      </Link>
      .
    </>
  ) : (
    'An owner sets up email in Settings → Email.'
  )
}

/** Your verified address, and changing it: a link goes to the new one, which counts once you open it signed in. */
function AddressCard({ prefs }: { prefs: Prefs }) {
  const client = useQueryClient()
  const now = useNow(prefs.now, 60_000)
  const [editing, setEditing] = useState(!prefs.email && !prefs.pending)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const email = cleanEmail(typed)
  const off = !prefs.teamEmail

  const send = async (to: string) => {
    setBusy(true)
    try {
      const r = await sendVerifyEmail({ data: { email: to } })
      toast.success(`A link went to ${r.email}`, { description: 'Open it while signed in here, within 24 hours.' })
      setTyped('')
      setEditing(false)
      await client.invalidateQueries({ queryKey: ['notify-prefs'] })
    } catch (e) {
      toast.error('No email sent', { description: (e as Error).message, duration: 15_000 })
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingCard
      title="Email address"
      description="Where your email notifications go. A new address counts once you open the link sent to it."
      hint={off ? <EmailOff owner={prefs.owner} /> : undefined}
    >
      <div className={cn('flex max-w-2xl flex-col gap-3', off && 'opacity-60')}>
        {prefs.email && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3">
            <MailCheck className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
                <span className="truncate">{prefs.email}</span>
                <Tag tone="success">Verified</Tag>
              </p>
              {prefs.emailVerifiedAt && (
                <p className="mt-0.5 text-xs text-muted-foreground" title={dateTime(prefs.emailVerifiedAt)}>
                  Verified {ago(prefs.emailVerifiedAt, now)}
                </p>
              )}
            </div>
            {!editing && (
              <Button size="sm" variant="outline" disabled={off} onClick={() => setEditing(true)}>
                Change
              </Button>
            )}
          </div>
        )}

        {prefs.pending && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-signal-line bg-signal-soft px-4 py-3">
            <Mail className="size-4 shrink-0 text-signal-ink" />
            <p className="min-w-0 flex-1 text-sm">
              A link went to <span className="font-medium">{prefs.pending.email}</span>. Open it while signed in here, before {dateTime(prefs.pending.expires)}.
            </p>
            <Button size="sm" variant="outline" disabled={off || busy} onClick={() => void send(prefs.pending!.email)}>
              {busy && <Loader2 className="animate-spin" />}
              Send again
            </Button>
          </div>
        )}

        {editing ? (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (email && !busy && !off) void send(email)
            }}
          >
            <Input
              type="email"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="you@example.com"
              className="min-w-0 flex-1 basis-56"
              aria-label="Email address"
              aria-invalid={!!typed.trim() && !email}
              disabled={off || busy}
              autoComplete="email"
            />
            <Button type="submit" size="sm" disabled={!email || busy || off}>
              {busy && <Loader2 className="animate-spin" />}
              Send verification email
            </Button>
            {(prefs.email || prefs.pending) && (
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(false)}>
                Cancel
              </Button>
            )}
          </form>
        ) : (
          !prefs.email &&
          prefs.pending && (
            <Button size="sm" variant="ghost" className="self-start" disabled={off} onClick={() => setEditing(true)}>
              Use another address
            </Button>
          )
        )}
      </div>
    </SettingCard>
  )
}
