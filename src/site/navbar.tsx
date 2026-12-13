import { useEffect, useState } from 'react'
import { Link, useLocation } from '#/site/router'
import { ArrowRight, Menu, Search } from 'lucide-react'
import { GithubMark, Wordmark } from '#/site/brand'
import { GITHUB_URL } from '#/site/links'
import { Button } from '#/site/ui/button'
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '#/site/ui/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from '#/site/ui/tooltip'
import { cn } from '#/lib/utils'

const NAV_ITEMS = [
  { label: 'How it works', to: '/#features' },
  { label: 'Frameworks', to: '/frameworks' },
  { label: 'Compare', to: '/compare' },
  { label: 'Docs', to: '/docs' },
]

/**
 * Logo and links on the left; GitHub and Get started on the right.
 * Search shows on docs and framework guides, where it searches both.
 */
export function Navbar({ onOpenSearch }: { onOpenSearch?: () => void }) {
  const { pathname, hash } = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const showSearch = pathname.startsWith('/docs') || pathname.startsWith('/frameworks')

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const isActive = (to: string) => {
    if (to.startsWith('/#')) {
      return pathname === '/' && hash === to.slice(1)
    }
    return pathname === to || pathname.startsWith(`${to}/`)
  }

  return (
    <header
      className={cn(
        'sticky top-0 z-40 h-16 transition-colors duration-200',
        scrolled ? 'border-b border-border bg-background/80 backdrop-blur-md' : 'border-b border-transparent bg-transparent',
      )}
    >
      <div className="frame mx-auto flex h-full items-center justify-between gap-6 px-5 sm:px-10">
        <div className="flex items-center gap-10">
          <Link to="/" className="flex items-center outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Wordmark />
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-7 md:flex">
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  'flex h-6 items-center text-[13.5px] leading-none font-medium transition-colors',
                  isActive(item.to) ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-4">
          {showSearch && onOpenSearch && (
            <button
              type="button"
              onClick={onOpenSearch}
              aria-label="Search docs"
              className="hidden cursor-pointer items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground sm:inline-flex"
            >
              <Search className="size-3.5" />
              <span className="font-mono text-[11px] text-subtle">⌘K</span>
            </button>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noreferrer"
                aria-label="forkrail on GitHub"
                className="hidden items-center text-muted-foreground transition-colors hover:text-foreground sm:inline-flex"
              >
                <GithubMark className="size-[18px]" />
              </a>
            </TooltipTrigger>
            <TooltipContent side="bottom">forkrail on GitHub</TooltipContent>
          </Tooltip>

          <Button asChild size="sm" className="group hidden h-9 px-4 text-[13px] md:inline-flex">
            <Link to="/docs/quickstart">
              Get started
              <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </Button>

          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <button
                type="button"
                className="inline-flex size-8 cursor-pointer items-center justify-center text-foreground md:hidden"
                aria-label="Open menu"
              >
                <Menu className="size-5" />
              </button>
            </SheetTrigger>
            <SheetContent side="right" className="gap-6">
              <SheetHeader>
                <SheetTitle>
                  <Wordmark />
                </SheetTitle>
              </SheetHeader>
              <div className="flex flex-col gap-2 px-4">
                {NAV_ITEMS.map((item) => (
                  <SheetClose asChild key={item.to}>
                    <Link to={item.to} className="py-2 text-base font-medium text-foreground transition-colors hover:text-signal-ink">
                      {item.label}
                    </Link>
                  </SheetClose>
                ))}
                <SheetClose asChild>
                  <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 py-2 text-base font-medium text-foreground">
                    <GithubMark className="size-4" /> GitHub
                  </a>
                </SheetClose>
                <SheetClose asChild>
                  <Link
                    to="/docs/quickstart"
                    className="mt-4 flex h-10 items-center justify-center rounded-md bg-primary text-sm font-medium text-primary-foreground"
                  >
                    Get started
                  </Link>
                </SheetClose>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  )
}
