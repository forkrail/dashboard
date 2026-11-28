import { useEffect, useState, type ReactNode } from 'react'
import { inject } from '@forkrail/analytics'
import { CommandSearch } from '#/site/command-search'
import { Footer } from '#/site/footer'
import { Navbar } from '#/site/navbar'
import { useTheme } from '#/site/theme'

/**
 * The frame every public page sits in: the site's colours (`.site`, site.css),
 * the two vertical lines drawn once from top to bottom, the nav and the footer.
 * T switches light and dark here, as on the old standalone site; it isn't announced.
 *
 * Web Analytics counts the public pages only, never the dashboard: the script goes on the page
 * here, once (inject() leaves a page that has it alone), and follows the site's own navigations.
 */
export function SiteShell({ children }: { children: ReactNode }) {
  const [searchOpen, setSearchOpen] = useState(false)
  const { toggleTheme } = useTheme()

  useEffect(() => inject(), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 't' && e.key !== 'T') return
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return
      toggleTheme()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggleTheme])

  return (
    <div className="site relative flex min-h-screen flex-col font-sans text-sm antialiased">
      <div
        aria-hidden="true"
        className="frame pointer-events-none absolute inset-y-0 left-1/2 z-50 -translate-x-1/2 border-x border-border"
      />
      <CommandSearch open={searchOpen} onOpenChange={setSearchOpen} />
      <Navbar onOpenSearch={() => setSearchOpen(true)} />
      <main className="flex-1">{children}</main>
      <Footer />
    </div>
  )
}
