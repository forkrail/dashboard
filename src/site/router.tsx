import type { AnchorHTMLAttributes, ReactNode } from 'react'
import {
  Link as RouterLink,
  Navigate as RouterNavigate,
  useNavigate as useRouterNavigate,
  useParams as useRouterParams,
  useRouterState,
} from '@tanstack/react-router'

/*
 * The public site was written against react-router's small API (Link with a
 * path string, useLocation, useParams, useNavigate). These give it the same
 * shape on the dashboard's TanStack router, so its pages read as they were.
 */

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { to: string; children?: ReactNode; replace?: boolean }

export function Link({ to, replace, ...props }: LinkProps) {
  const [path, hash] = to.split('#')
  // Only the site's own pages change in place. `/` is decided on the server (routes/_app.tsx), and
  // anything else (sign-in) lives at the dashboard's address, so those load afresh.
  const target = path || '/'
  const inPlace = /^\/(docs|compare|frameworks)(\/|$)/.test(target)
  return (
    <RouterLink
      to={target as never}
      hash={hash}
      replace={replace}
      reloadDocument={!inPlace}
      preload={inPlace ? undefined : false}
      {...(props as object)}
    />
  )
}

export function Navigate({ to, replace }: { to: string; replace?: boolean }) {
  return <RouterNavigate to={to as never} replace={replace} />
}

export function useLocation() {
  const location = useRouterState({ select: (s) => s.location })
  return { pathname: location.pathname, hash: location.hash ? `#${location.hash}` : '' }
}

export function useParams(): Record<string, string | undefined> {
  return useRouterParams({ strict: false }) as Record<string, string | undefined>
}

export function useNavigate() {
  const navigate = useRouterNavigate()
  return (to: string) => {
    const [path, hash] = to.split('#')
    void navigate({ to: (path || '/') as never, hash })
  }
}
