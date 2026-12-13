import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from '#/site/router'
import { AlertTriangle, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, ChevronRight, Info, Lightbulb, Link2, ListFilter } from 'lucide-react'
import { CodeBlock } from '#/site/code-block'
import { Badge } from '#/site/ui/badge'
import { Button } from '#/site/ui/button'
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '#/site/ui/sheet'
import { DOC_CATEGORIES, DOC_PAGES, docHref, getDocPage, type DocBlock, type DocPage } from '#/site/data/docs'
import { cn } from '#/lib/utils'
import { Corner } from '#/site/landing/Frame'

/** A link in the docs' text: the site's own pages change in place, anything else opens in a new tab. */
function TextLink({ href, children }: { href: string; children: ReactNode }) {
  const className = 'font-medium text-signal-ink underline decoration-signal-line underline-offset-[3px] transition-colors hover:decoration-signal-ink'
  if (href.startsWith('#')) {
    return (
      <a href={href} className={className}>
        {children}
      </a>
    )
  }
  if (href.startsWith('/')) {
    return (
      <Link to={href} className={className}>
        {children}
      </Link>
    )
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
      <ArrowUpRight aria-hidden="true" className="ml-0.5 inline size-3 align-[-1px]" />
    </a>
  )
}

/** `code`, **bold** and [text](href), as the docs' data writes them. */
export function renderInline(text: string): ReactNode {
  const parts: ReactNode[] = []
  const regex = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g
  let last = 0
  let match: RegExpExecArray | null
  let key = 0

  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) {
      parts.push(<Fragment key={key++}>{text.slice(last, match.index)}</Fragment>)
    }
    const token = match[0]
    if (token.startsWith('`')) {
      const codeText = token.slice(1, -1)
      parts.push(
        <code
          key={key++}
          className={cn(
            'rounded-md border border-border/75 bg-muted/75 px-1.5 py-0.5 font-mono text-[0.84em] text-foreground',
            !/\s/.test(codeText) && codeText.length < 40 && 'whitespace-nowrap',
            codeText.length >= 40 && 'break-all',
          )}
        >
          {codeText}
        </code>,
      )
    } else if (token.startsWith('**')) {
      parts.push(
        <strong key={key++} className="font-semibold text-foreground">
          {token.slice(2, -2)}
        </strong>,
      )
    } else {
      const close = token.indexOf('](')
      const label = token.slice(1, close)
      const href = token.slice(close + 2, -1)
      parts.push(
        <TextLink key={key++} href={href}>
          {renderInline(label)}
        </TextLink>,
      )
    }
    last = match.index + token.length
  }

  if (last < text.length) {
    parts.push(<Fragment key={key++}>{text.slice(last)}</Fragment>)
  }

  return parts.length ? parts : text
}

/** A heading with a link to itself, shown on hover. */
function Heading({ as: Tag, id, children, className }: { as: 'h2' | 'h3'; id: string; children: ReactNode; className?: string }) {
  return (
    <Tag id={id} className={cn('group relative scroll-mt-24', className)}>
      <a href={`#${id}`} className="outline-none focus-visible:underline">
        {children}
      </a>
      <Link2
        aria-hidden="true"
        className="ml-2 inline size-4 align-middle text-subtle opacity-0 transition-opacity group-hover:opacity-100"
      />
    </Tag>
  )
}

export function DocBlockRenderer({ block }: { block: DocBlock }) {
  if (block.type === 'p') {
    return <p className="max-w-[68ch] text-[15.5px] leading-[1.75] text-muted-foreground">{renderInline(block.text)}</p>
  }

  if (block.type === 'h3') {
    return (
      <Heading as="h3" id={block.id} className="pt-3 font-heading text-[1.2rem] text-foreground">
        {block.text}
      </Heading>
    )
  }

  if (block.type === 'list') {
    const Tag = block.ordered ? 'ol' : 'ul'
    return (
      <Tag className={cn('max-w-[68ch] space-y-2.5 pl-5 text-[15.5px] leading-[1.75] text-muted-foreground', block.ordered ? 'list-decimal' : 'list-disc')}>
        {block.items.map((item, i) => (
          <li key={i} className="pl-1">
            {renderInline(item)}
          </li>
        ))}
      </Tag>
    )
  }

  if (block.type === 'steps') {
    return (
      <ol className="max-w-[72ch] space-y-0">
        {block.items.map((step, i) => (
          <li key={i} className="relative flex gap-4 pb-7 last:pb-0">
            {i < block.items.length - 1 && <span aria-hidden="true" className="absolute top-8 bottom-1 left-[13px] w-px bg-border" />}
            <span className="relative z-10 flex size-7 shrink-0 items-center justify-center rounded-[5px] border border-signal-line bg-signal-soft font-mono text-xs font-semibold text-signal-ink">
              {i + 1}
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="font-medium text-foreground">{renderInline(step.title)}</div>
              {step.text && <p className="mt-1.5 text-[15px] leading-[1.7] text-muted-foreground">{renderInline(step.text)}</p>}
              {step.code && <CodeBlock language={step.language ?? 'bash'} code={step.code} className="mt-3" />}
            </div>
          </li>
        ))}
      </ol>
    )
  }

  if (block.type === 'code') {
    return <CodeBlock title={block.title} language={block.language} code={block.code} tabs={block.tabs} className="my-2" />
  }

  if (block.type === 'callout') {
    const styles = {
      note: { wrap: 'border-signal-line bg-signal-soft/50', icon: Info, iconClass: 'text-signal-ink' },
      tip: { wrap: 'border-success/35 bg-success-soft/70', icon: Lightbulb, iconClass: 'text-success' },
      warning: { wrap: 'border-warning/40 bg-warning-soft/75', icon: AlertTriangle, iconClass: 'text-warning' },
    }[block.tone]
    const Icon = styles.icon
    return (
      <div className={cn('flex max-w-[68ch] gap-3 rounded-md border border-l-2 p-4 text-sm', styles.wrap)}>
        <Icon className={cn('mt-0.5 size-4 shrink-0', styles.iconClass)} />
        <div>
          <div className="font-semibold text-foreground">{block.title}</div>
          <p className="mt-1 leading-relaxed text-muted-foreground">{renderInline(block.body)}</p>
        </div>
      </div>
    )
  }

  if (block.type === 'table') {
    return (
      <div className="overflow-hidden rounded-md border border-border">
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs sm:text-sm" style={{ minWidth: Math.max(560, block.headers.length * 90) }}>
            <thead>
              <tr className="border-b border-border bg-canvas font-mono text-[11.5px] font-medium tracking-[0.04em] text-muted-foreground uppercase">
                {block.headers.map((h) => (
                  <th key={h} scope="col" className="px-4 py-3">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {block.rows.map((row, rIdx) => (
                <tr key={rIdx} className="align-top hover:bg-muted/25">
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className={cn('px-4 py-3 leading-relaxed', cIdx === 0 ? 'font-medium text-foreground' : 'text-muted-foreground')}>
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    )
  }

  if (block.type === 'cards') {
    return (
      <div className="grid grid-cols-1 border-t border-l border-border sm:grid-cols-2">
        {block.items.map((card) => (
          <Link key={card.href} to={card.href} className="group flex flex-col gap-1.5 border-r border-b border-border p-4 transition-colors hover:bg-canvas">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground group-hover:text-signal-ink">
              {card.title}
              <ArrowRight className="size-3.5 opacity-60 transition-transform group-hover:translate-x-0.5" />
            </span>
            <span className="text-[13.5px] leading-relaxed text-muted-foreground">{card.text}</span>
          </Link>
        ))}
      </div>
    )
  }

  return null
}

function SidebarTree({ activeSlug, onNavigate }: { activeSlug: string; onNavigate?: () => void }) {
  return (
    <nav aria-label="Documentation" className="space-y-6">
      {DOC_CATEGORIES.map((category) => {
        const items = DOC_PAGES.filter((p) => p.category === category)
        if (!items.length) return null
        return (
          <div key={category}>
            <div className="mb-2 px-2.5 text-[11px] font-semibold tracking-wider text-subtle uppercase">{category}</div>
            <ul className="space-y-0.5">
              {items.map((item) => {
                const active = item.slug === activeSlug
                return (
                  <li key={item.slug}>
                    <Link
                      to={docHref(item.slug)}
                      onClick={onNavigate}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-[13.5px] transition-colors',
                        active
                          ? 'bg-signal-soft font-medium text-signal-ink'
                          : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                      )}
                    >
                      <span>{item.nav ?? item.title}</span>
                      {item.badge && (
                        <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                          {item.badge}
                        </Badge>
                      )}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </nav>
  )
}

/** The page's headings in order: each section, and the h3s inside it. */
function headingsOf(page: DocPage) {
  return page.sections.flatMap((s) => [
    { id: s.id, title: s.title, depth: 2 as const },
    ...s.blocks.flatMap((b) => (b.type === 'h3' ? [{ id: b.id, title: b.text, depth: 3 as const }] : [])),
  ])
}

export function DocsPage({ slug }: { slug?: string }) {
  const page = getDocPage(slug) ?? DOC_PAGES[0]
  const pageIdx = DOC_PAGES.findIndex((p) => p.slug === page.slug)
  const prevPage = pageIdx > 0 ? DOC_PAGES[pageIdx - 1] : null
  const nextPage = pageIdx < DOC_PAGES.length - 1 ? DOC_PAGES[pageIdx + 1] : null
  const headings = useMemo(() => headingsOf(page), [page])
  const [activeHeading, setActiveHeading] = useState(headings[0]?.id ?? '')

  useEffect(() => {
    setActiveHeading(headings[0]?.id ?? '')
  }, [headings])

  useEffect(() => {
    const ids = headings.map((h) => h.id)
    if (!ids.length) return

    const onScroll = () => {
      let current = ids[0]
      for (const id of ids) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= 140) current = id
      }
      setActiveHeading(current)
    }

    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [headings])

  return (
    <div className="frame relative mx-auto border-t border-border">
      <Corner className="-top-[4px] -left-[4px]" />
      <Corner className="-top-[4px] -right-[4px]" />
      {/* Mobile docs drawer trigger */}
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3 lg:hidden">
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="outline" size="sm">
              <ListFilter className="size-4" />
              Docs menu
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="overflow-y-auto">
            <SheetHeader className="mb-4">
              <SheetTitle className="inline-flex items-center gap-2">
                <BookOpen className="size-4 text-signal-ink" />
                Documentation
              </SheetTitle>
            </SheetHeader>
            <SidebarTree activeSlug={page.slug} />
            <div className="mt-6">
              <SheetClose asChild>
                <Button variant="outline" size="sm" className="w-full">
                  Close
                </Button>
              </SheetClose>
            </div>
          </SheetContent>
        </Sheet>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Left sticky sidebar, ruled off from the article */}
        <aside className="hidden border-r border-border lg:col-span-3 lg:block">
          <div className="sticky top-16 max-h-[calc(100vh-4rem)] overflow-y-auto px-5 py-10 scroll-thin">
            <SidebarTree activeSlug={page.slug} />
          </div>
        </aside>

        {/* Main article */}
        <article className="min-w-0 px-5 py-10 sm:px-10 sm:py-14 lg:col-span-9 xl:col-span-7">
          <nav aria-label="Breadcrumb" className="mb-5">
            <ol className="flex flex-wrap items-center gap-1.5 font-mono text-[11.5px] font-medium tracking-[0.08em] uppercase">
              <li>
                <Link to="/docs" className="text-subtle transition-colors hover:text-foreground">
                  Docs
                </Link>
              </li>
              <li aria-hidden="true">
                <ChevronRight className="size-3 text-subtle" />
              </li>
              <li className="inline-flex items-center gap-2 text-signal-ink">
                <span aria-hidden="true" className="size-2 rounded-[2px] bg-signal-mark" />
                {page.category}
              </li>
              {page.badge && (
                <li>
                  <Badge variant="signal">{page.badge}</Badge>
                </li>
              )}
            </ol>
          </nav>
          <h1 className="font-heading text-3xl text-foreground sm:text-[2.6rem] sm:leading-[1.1]">{page.title}</h1>
          <p className="mt-3 max-w-[64ch] text-base leading-relaxed text-muted-foreground">{renderInline(page.summary)}</p>

          <div className="mt-8 space-y-12 border-t border-border pt-8">
            {page.sections.map((section) => (
              <section key={section.id} aria-labelledby={section.id} className="space-y-4">
                <Heading as="h2" id={section.id} className="font-heading text-2xl text-foreground">
                  {section.title}
                </Heading>
                <div className="space-y-4">
                  {section.blocks.map((block, bIdx) => (
                    <DocBlockRenderer key={bIdx} block={block} />
                  ))}
                </div>
              </section>
            ))}
          </div>

          {page.slug !== 'quickstart' && page.slug !== 'install' && (
            <div className="mt-12 flex flex-wrap items-center justify-between gap-4 rounded-md border border-border bg-canvas px-5 py-4">
              <div className="text-xs text-muted-foreground">New to forkrail? Install it in your AWS account and deploy your first app in about 20 minutes.</div>
              <Button asChild size="sm">
                <Link to="/docs/quickstart">Quickstart</Link>
              </Button>
            </div>
          )}

          {/* Prev / Next Navigation */}
          <nav aria-label="Previous and next page" className="mt-10 grid grid-cols-1 border border-border sm:grid-cols-2">
            {prevPage ? (
              <Link to={docHref(prevPage.slug)} rel="prev" className="group flex flex-col justify-between p-4 transition-colors hover:bg-canvas">
                <span className="inline-flex items-center gap-1 text-xs text-subtle">
                  <ArrowLeft className="size-3.5" />
                  Previous
                </span>
                <span className="mt-1.5 font-medium text-foreground group-hover:text-signal-ink">{prevPage.title}</span>
              </Link>
            ) : (
              <div />
            )}

            {nextPage && (
              <Link
                to={docHref(nextPage.slug)}
                rel="next"
                className="group flex flex-col items-end justify-between border-t border-border p-4 text-right transition-colors hover:bg-canvas sm:border-t-0 sm:border-l"
              >
                <span className="inline-flex items-center gap-1 text-xs text-subtle">
                  Next
                  <ArrowRight className="size-3.5" />
                </span>
                <span className="mt-1.5 font-medium text-foreground group-hover:text-signal-ink">{nextPage.title}</span>
              </Link>
            )}
          </nav>
        </article>

        {/* Right sticky On-this-page TOC */}
        <aside className="hidden border-l border-border xl:col-span-2 xl:block">
          <div className="sticky top-16 max-h-[calc(100vh-4rem)] overflow-y-auto px-5 py-14 scroll-thin">
            <div className="text-[11px] font-semibold tracking-wider text-subtle uppercase">On this page</div>
            <ul className="mt-3 space-y-2 border-l border-border pl-3.5 text-xs">
              {headings.map((h) => {
                const active = activeHeading === h.id
                return (
                  <li key={h.id} className={cn(h.depth === 3 && 'pl-3')}>
                    <a
                      href={`#${h.id}`}
                      className={cn(
                        'block leading-snug transition-colors',
                        active ? 'font-medium text-signal-ink' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {h.title}
                    </a>
                  </li>
                )
              })}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  )
}
