import { useEffect } from 'react'
import { Link, createFileRoute, useHydrated } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleCheck, CircleX, Loader2 } from 'lucide-react'

import { SettingCard } from '#/components/settings'
import { Button } from '#/components/ui/button'
import { verifyNotifyEmail } from '#/lib/api'

/**
 * Where a verification email's link lands. The address becomes the signed-in
 * person's once the page has opened in their browser: the check is a request
 * the page makes, so a mail scanner fetching the link changes nothing.
 */
export const Route = createFileRoute('/_app/account/notifications/verify')({
  validateSearch: (search: Record<string, unknown>): { token?: string } => (typeof search.token === 'string' ? { token: search.token.slice(0, 200) } : {}),
  head: () => ({ meta: [{ title: 'Verify your email – forkrail' }] }),
  component: VerifyEmail,
})

const WHY = {
  none: "No address is waiting to be verified for this account. If you asked for it signed in as someone else, sign in as them and open the link again.",
  expired: 'This link is more than 24 hours old. Send a new one from your notification settings.',
  wrong: "This isn't the newest link sent to you: open the latest email, or send a new one.",
}

function VerifyEmail() {
  const { token } = Route.useSearch()
  const hydrated = useHydrated()
  const client = useQueryClient()
  // Asked once, from the browser; a query so a second render doesn't ask again.
  const result = useQuery({
    queryKey: ['verify-email', token ?? ''],
    queryFn: () => verifyNotifyEmail({ data: { token: token ?? '' } }),
    enabled: hydrated && !!token,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  })
  useEffect(() => {
    if (result.data?.ok) void client.invalidateQueries({ queryKey: ['notify-prefs'] })
  }, [result.data, client])

  const back = (
    <Button asChild size="sm" variant="outline">
      <Link to="/account/notifications">Notification settings</Link>
    </Button>
  )

  if (!token) return <SettingCard title="Verify your email" description="This link has no token: open the one in the email exactly as it came." action={back} />
  if (result.error) return <SettingCard title="Verify your email" description={`It couldn't be checked: ${(result.error as Error).message}`} action={back} />
  if (!result.data) {
    return (
      <SettingCard title="Verify your email">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Checking the link…
        </p>
      </SettingCard>
    )
  }
  const r = result.data
  return (
    <SettingCard title={r.ok ? 'Email verified' : 'This link didn’t verify anything'} action={back}>
      <p className="flex items-start gap-2.5 text-sm">
        {r.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" /> : <CircleX className="mt-0.5 size-4 shrink-0 text-error" />}
        <span>{r.ok ? <>Your email notifications go to <span className="font-medium">{r.email}</span> from now on.</> : WHY[r.reason]}</span>
      </p>
    </SettingCard>
  )
}
