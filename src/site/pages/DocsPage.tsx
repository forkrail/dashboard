import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { Link } from '#/site/router'
import { AlertTriangle, ArrowLeft, ArrowRight, BookOpen, Info, Lightbulb, ListFilter } from 'lucide-react'
import { CodeBlock } from '#/site/code-block'
import { Badge } from '#/site/ui/badge'
import { Button } from '#/site/ui/button'
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '#/site/ui/sheet'
import { DOC_CATEGORIES, DOC_PAGES, getDocPage, type DocBlock } from '#/site/data/docs'
import { cn } from '#/lib/utils'
import { Corner } from '#/site/landing/Frame'

function renderInline(text: string): ReactNode {
  const parts: ReactNode[] = []
  const regex = /(`[^`]+`|\*\*[^*]+\*\*)/g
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
            !/\s/.test(codeText) && 'whitespace-nowrap',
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
    }
    last = match.index + token.length
  }

  if (last < text.length) {
    parts.push(<Fragment key={key++}>{text.slice(last)}</Fragment>)
  }

  return parts.length ? parts : text
}

function DocBlockRenderer({ block }: { block: DocBlock }) {
  if (block.type === 'p') {
    return <p className="max-w-[68ch] text-[15.5px] leading-[1.75] text-muted-foreground">{renderInline(block.text)}</p>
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
          <table className="w-full min-w-[560px] border-collapse text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-border bg-canvas font-mono text-[11.5px] font-medium tracking-[0.04em] text-muted-foreground uppercase">
                {block.headers.map((h) => (
                  <th key={h} className="px-4 py-3">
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

  return null
}

function SidebarTree({ activeSlug, onNavigate }: { activeSlug: string; onNavigate?: () => void }) {
  return (
    <nav aria-label="Documentation" className="space-y-6">
      {DOC_CATEGORIES.map((category) => {
        const items = DOC_PAGES.filter((p) => p.category === category)
        return (
          <div key={category}>
            <div className="mb-2 px-2.5 text-[11px] font-semibold tracking-wider text-subtle uppercase">{category}</div>
            <ul className="space-y-0.5">
              {items.map((item) => {
                const active = item.slug === activeSlug
                const to = item.slug === 'introduction' ? '/docs' : `/docs/${item.slug}`
                return (
                  <li key={item.slug}>
                    <Link
                      to={to}
                      onClick={onNavigate}
                      className={cn(
                        'flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-[13.5px] transition-colors',
                        active
                          ? 'bg-signal-soft font-medium text-signal-ink'
                          : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                      )}
                    >
                      <span>{item.title}</span>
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

export function DocsPage({ slug }: { slug?: string }) {
  const page = getDocPage(slug)
  const pageIdx = DOC_PAGES.findIndex((p) => p.slug === page.slug)
  const prevPage = pageIdx > 0 ? DOC_PAGES[pageIdx - 1] : null
  const nextPage = pageIdx < DOC_PAGES.length - 1 ? DOC_PAGES[pageIdx + 1] : null
  const [activeHeading, setActiveHeading] = useState(page.sections[0]?.id ?? '')

  useEffect(() => {
    setActiveHeading(page.sections[0]?.id ?? '')
  }, [page.slug, page.sections])

  useEffect(() => {
    const ids = page.sections.map((s) => s.id)
    if (!ids.length) return

    const onScroll = () => {
      let current = ids[0]
      for (const id of ids) {
        const el = document.getElementById(id)
        if (el) {
          const top = el.getBoundingClientRect().top
          if (top <= 140) current = id
        }
      }
      setActiveHeading(current)
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [page.sections])

  const docHref = (s: string) => (s === 'introduction' ? '/docs' : `/docs/${s}`)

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
          <div className="mb-4 flex items-center gap-2.5 font-mono text-[11.5px] font-medium tracking-[0.08em] text-signal-ink uppercase">
            <span aria-hidden="true" className="size-2 rounded-[2px] bg-signal-mark" />
            <span>{page.category}</span>
            {page.badge && <Badge variant="signal">{page.badge}</Badge>}
          </div>
          <h1 className="font-heading text-3xl text-foreground sm:text-[2.6rem] sm:leading-[1.1]">{page.title}</h1>
          <p className="mt-3 max-w-[64ch] text-base leading-relaxed text-muted-foreground">{page.summary}</p>

          <div className="mt-8 space-y-10 border-t border-border pt-8">
            {page.sections.map((section) => (
              <section key={section.id} id={section.id} className="scroll-mt-24 space-y-4">
                <h2 className="font-heading text-2xl text-foreground">{section.title}</h2>
                <div className="space-y-4">
                  {section.blocks.map((block, bIdx) => (
                    <DocBlockRenderer key={bIdx} block={block} />
                  ))}
                </div>
              </section>
            ))}
          </div>

          {/* Quickstart helper prompt */}
          <div className="mt-12 flex flex-wrap items-center justify-between gap-4 rounded-md border border-border bg-canvas px-5 py-4">
            <div className="text-xs text-muted-foreground">
              Ready to install forkrail in your own AWS account? Start with the quickstart guide.
            </div>
            <Button asChild size="sm">
              <Link to="/docs/quickstart">Quickstart</Link>
            </Button>
          </div>

          {/* Prev / Next Navigation */}
          <div className="mt-10 grid grid-cols-1 border border-border sm:grid-cols-2">
            {prevPage ? (
              <Link
                to={docHref(prevPage.slug)}
                className="group flex flex-col justify-between p-4 transition-colors hover:bg-canvas"
              >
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
                className="group flex flex-col items-end justify-between border-t border-border p-4 text-right transition-colors hover:bg-canvas sm:border-t-0 sm:border-l"
              >
                <span className="inline-flex items-center gap-1 text-xs text-subtle">
                  Next
                  <ArrowRight className="size-3.5" />
                </span>
                <span className="mt-1.5 font-medium text-foreground group-hover:text-signal-ink">{nextPage.title}</span>
              </Link>
            )}
          </div>
        </article>

        {/* Right sticky On-this-page TOC */}
        <aside className="hidden border-l border-border xl:col-span-2 xl:block">
          <div className="sticky top-16 px-5 py-14">
            <div className="text-[11px] font-semibold tracking-wider text-subtle uppercase">On this page</div>
            <ul className="mt-3 space-y-2 border-l border-border pl-3.5 text-xs">
              {page.sections.map((sec) => {
                const active = activeHeading === sec.id
                return (
                  <li key={sec.id}>
                    <a
                      href={`#${sec.id}`}
                      className={cn(
                        'block transition-colors',
                        active ? 'font-medium text-signal-ink' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {sec.title}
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
