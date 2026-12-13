import { useEffect } from 'react'
import { useNavigate, useParams, useRouter } from '@tanstack/react-router'

import { useSidebar } from '#/components/ui/sidebar'
import { useTheme } from '#/lib/theme'
import { readView } from '#/lib/view-mode'
import { toggleWatched } from './demo'

/**
 * Single-key shortcuts: M folds the sidebar, T flips light/dark, B goes back,
 * H turns demo values and blur off (or back on), P opens all projects. Inside a project the page keys open that project's
 * page; elsewhere the team's. Usage has no project page, so U is always the team's.
 */
export const SHORTCUTS = {
  '/': 'P',
  '/deployments': 'D',
  '/logs': 'L',
  '/observability': 'O',
  '/usage': 'U',
  '/settings': 'S',
} as const

/** The key for a sidebar link (`/projects/$project/logs` → L), if it has one. */
export function shortcutFor(to: string): string | undefined {
  const page = to.replace(/^\/projects\/\$project/, '')
  return SHORTCUTS[page as keyof typeof SHORTCUTS]
}

const PROJECT_PAGES = new Set(['/deployments', '/logs', '/observability', '/settings'])

/** Keys aimed at a field, a menu or a dialog belong to it, not to the page. */
function ignored(e: KeyboardEvent) {
  if (e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return true
  const el = e.target instanceof HTMLElement ? e.target : null
  if (el && (/INPUT|TEXTAREA|SELECT/.test(el.tagName) || el.isContentEditable || el.closest('[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"]'))) return true
  return !!document.querySelector('[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"],[role="menu"][data-state="open"]')
}

export function Shortcuts() {
  const { toggleSidebar } = useSidebar()
  const { toggle: toggleTheme } = useTheme()
  const navigate = useNavigate()
  const router = useRouter()
  const { project } = useParams({ strict: false }) as { project?: string }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (ignored(e)) return
      const key = e.key.toUpperCase()
      if (key === 'M') {
        e.preventDefault()
        toggleSidebar()
        return
      }
      if (key === 'T') {
        e.preventDefault()
        toggleTheme()
        return
      }
      if (key === 'H') {
        // Demo values and blur off, or what was on back on (components/demo.tsx): the page loads again.
        e.preventDefault()
        void toggleWatched(readView())
        return
      }
      if (key === 'B') {
        e.preventDefault()
        if (router.history.canGoBack()) router.history.back()
        else if (project) void navigate({ to: '/' })
        return
      }
      const page = Object.entries(SHORTCUTS).find(([, k]) => k === key)?.[0]
      if (!page) return
      e.preventDefault()
      if (project && PROJECT_PAGES.has(page)) void navigate({ to: `/projects/$project${page}` as never, params: { project } as never })
      else void navigate({ to: page as never })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggleSidebar, toggleTheme, navigate, router, project])

  return null
}
