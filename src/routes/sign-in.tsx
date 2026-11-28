import type { ReactNode } from 'react'
import { createFileRoute } from '@tanstack/react-router'

import { Logo } from '#/components/common'
import { GithubMark } from '#/components/logos'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'

const ERRORS = ['not-member', 'denied', 'expired', 'github', 'database'] as const
type SignInError = (typeof ERRORS)[number]
type Search = { next?: string; error?: SignInError; login?: string }

/*
 * The way in: GitHub, through the install's own GitHub App. The server's gate
 * (`src/server/auth.ts`) does the work; this page is a link to `/auth/github`
 * and what went wrong last time. A plain link, so it works before the page's
 * script loads.
 */
export const Route = createFileRoute('/sign-in')({
  head: () => ({ meta: [{ title: 'Sign in – forkrail' }] }),
  validateSearch: (search: Record<string, unknown>): Search => ({
    next: typeof search.next === 'string' ? search.next : undefined,
    error: ERRORS.find((e) => e === search.error),
    login: typeof search.login === 'string' && /^[A-Za-z0-9-]{1,39}$/.test(search.login) ? search.login : undefined,
  }),
  component: SignIn,
})

function message(error: SignInError, login?: string): ReactNode {
  switch (error) {
    case 'not-member':
      return (
        <>
          {login ? <b className="font-semibold">@{login}</b> : 'That GitHub account'} isn’t a member of this team. Ask one of its owners to add {login ? 'it' : 'your account'} under Settings → Members, then sign in again. If
          you meant another account, switch on github.com first.
        </>
      )
    case 'denied':
      return 'The sign-in was cancelled on GitHub.'
    case 'expired':
      return 'That sign-in took too long, or began in another browser. Try again.'
    case 'github':
      return 'GitHub didn’t complete the sign-in. Try again in a moment.'
    case 'database':
      return 'The dashboard can’t reach its database right now, so nobody can sign in. The apps it hosts aren’t affected.'
  }
}

function SignIn() {
  const { next, error, login } = Route.useSearch()
  return (
    <main className="flex min-h-svh items-center justify-center bg-canvas px-4 py-12">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <Logo className="mb-4 size-11" />
          <CardTitle className="display text-2xl">Sign in to forkrail</CardTitle>
          <CardDescription>Use the GitHub account an owner added to this team.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {error && (
            <p id="sign-in-error" role="alert" className="rounded-lg bg-error-soft px-3 py-2.5 text-sm text-foreground ring-1 ring-error/25">
              {message(error, login)}
            </p>
          )}
          <Button asChild className="w-full">
            <a href={`/auth/github?next=${encodeURIComponent(next ?? '/')}`}>
              <GithubMark className="size-4" />
              Continue with GitHub
            </a>
          </Button>
        </CardContent>
      </Card>
    </main>
  )
}
