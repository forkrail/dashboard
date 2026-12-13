import { useEffect, useState } from 'react'
import { Link, Navigate } from '#/site/router'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { FrameworkMark } from '#/site/brand'
import { Eyebrow } from '#/site/landing/Ambient'
import { Corner, FrameSection } from '#/site/landing/Frame'
import { Badge } from '#/site/ui/badge'
import { Button } from '#/site/ui/button'
import { FRAMEWORK_GUIDES, getFrameworkGuide } from '#/site/data/frameworks'
import { Mark } from '#/site/pages/CompareDetailPage'
import { DocBlockRenderer, renderInline } from '#/site/pages/DocsPage'
import { cn } from '#/lib/utils'

export function FrameworkGuidePage({ slug }: { slug?: string }) {
  const guide = getFrameworkGuide(slug)
  const [activeHeading, setActiveHeading] = useState(guide?.sections[0]?.id ?? '')

  useEffect(() => {
    setActiveHeading(guide?.sections[0]?.id ?? '')
  }, [guide?.slug, guide?.sections])

  useEffect(() => {
    const ids = guide?.sections.map((s) => s.id) ?? []
    if (!ids.length) return

    const onScroll = () => {
      let current = ids[0]
      for (const id of ids) {
        const el = document.getElementById(id)
        if (el) {
          if (el.getBoundingClientRect().top <= 140) current = id
        }
      }
      setActiveHeading(current)
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [guide?.sections])

  if (!guide) return <Navigate to="/frameworks" replace />

  const idx = FRAMEWORK_GUIDES.findIndex((f) => f.slug === guide.slug)
  const prev = idx > 0 ? FRAMEWORK_GUIDES[idx - 1] : null
  const next = idx < FRAMEWORK_GUIDES.length - 1 ? FRAMEWORK_GUIDES[idx + 1] : null

  const specRows = [
    ['Adapter', guide.specs.adapter],
    ['Runtime', guide.specs.runtime],
    ['Detection', guide.specs.detection],
    ['Memory', guide.specs.memory],
  ]

  return (
    <div>
      {/* Header & quick spec card */}
      <FrameSection topRule={false} inner="px-5 pt-10 pb-14 sm:px-10 sm:pt-14 sm:pb-16">
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <Link
            to="/frameworks"
            className="inline-flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" />
            All frameworks
          </Link>
          <span className="text-subtle">/</span>
          <span className="font-medium text-foreground">{guide.name}</span>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-7">
            <div className="flex items-center gap-3">
              <div className="flex size-11 items-center justify-center rounded-md border border-border bg-card shadow-card">
                <FrameworkMark framework={guide.slug} className="size-6" />
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <Eyebrow>{guide.category}</Eyebrow>
                {guide.beta ? (
                  <Badge variant="outline" className="border-warning/40 bg-warning-soft text-warning">
                    Beta
                  </Badge>
                ) : (
                  <Badge variant="signal">{guide.status}</Badge>
                )}
              </div>
            </div>

            <h1 className="font-statement mt-5 text-[clamp(2rem,3.8vw,3rem)] leading-[1.1] text-foreground">
              {guide.headline}
            </h1>
            <p className="mt-4 max-w-[60ch] text-base leading-relaxed text-muted-foreground sm:text-[17px]">
              {renderInline(guide.summary)}
            </p>
          </div>

          <dl className="border-t border-l border-border lg:col-span-5">
            {specRows.map(([k, v]) => (
              <div
                key={k}
                className="grid grid-cols-[92px_1fr] border-r border-b border-border bg-card/70 px-4 py-3 text-[13px]"
              >
                <dt className="font-mono text-[11.5px] tracking-[0.04em] text-subtle uppercase">{k}</dt>
                <dd className="text-foreground">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </FrameSection>

      {/* Capabilities strip */}
      <FrameSection inner="p-0">
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          {guide.capabilities.map((cap) => (
            <li
              key={cap.label}
              className="-mr-px -mb-px flex items-start gap-3 border-r border-b border-border px-5 py-5 sm:px-6"
            >
              <div className="mt-0.5">
                <Mark state={cap.state} />
              </div>
              <div className="min-w-0">
                <div className="text-[14.5px] font-medium text-foreground">{cap.label}</div>
                <div className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{cap.detail}</div>
              </div>
            </li>
          ))}
        </ul>
      </FrameSection>

      {/* Guide body with left switcher & right TOC */}
      <div className="frame relative mx-auto border-t border-border">
        <Corner className="-top-[4px] -left-[4px]" />
        <Corner className="-top-[4px] -right-[4px]" />

        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Left framework list */}
          <aside className="hidden border-r border-border lg:col-span-3 lg:block">
            <div className="sticky top-16 max-h-[calc(100vh-4rem)] overflow-y-auto px-5 py-10 scroll-thin">
              <div className="mb-3 px-2.5 text-[11px] font-semibold tracking-wider text-subtle uppercase">
                Framework guides
              </div>
              <ul className="space-y-0.5">
                {FRAMEWORK_GUIDES.map((item) => {
                  const active = item.slug === guide.slug
                  return (
                    <li key={item.slug}>
                      <Link
                        to={`/frameworks/${item.slug}`}
                        className={cn(
                          'flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-[13.5px] transition-colors',
                          active
                            ? 'bg-signal-soft font-medium text-signal-ink'
                            : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                        )}
                      >
                        <span className="inline-flex min-w-0 items-center gap-2.5">
                          <FrameworkMark framework={item.slug} className="size-4 shrink-0" />
                          <span className="truncate">{item.name}</span>
                        </span>
                        {item.beta && <span className="font-mono text-[10px] text-warning">beta</span>}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </div>
          </aside>

          {/* Main guide article */}
          <article className="min-w-0 px-5 py-10 sm:px-10 sm:py-14 lg:col-span-9 xl:col-span-7">
            <div className="space-y-11">
              {guide.sections.map((section) => (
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

            {/* Related docs */}
            {guide.relatedDocs.length > 0 && (
              <div className="mt-12 rounded-md border border-border bg-canvas px-5 py-5">
                <div className="font-mono text-[11px] font-medium tracking-[0.08em] text-subtle uppercase">
                  Related documentation
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {guide.relatedDocs.map((doc) => (
                    <Button key={doc.to} asChild variant="outline" size="sm" className="bg-card">
                      <Link to={doc.to}>
                        {doc.label}
                        <ArrowRight className="size-3.5" />
                      </Link>
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {/* Quickstart CTA */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-md border border-border bg-card px-5 py-4">
              <div className="text-xs text-muted-foreground">
                Ready to deploy your {guide.name} project inside your own AWS account?
              </div>
              <Button asChild size="sm">
                <Link to="/docs/quickstart">
                  Quickstart
                  <ArrowRight className="size-3.5" />
                </Link>
              </Button>
            </div>

            {/* Prev / Next framework */}
            <div className="mt-10 grid grid-cols-1 border border-border sm:grid-cols-2">
              {prev ? (
                <Link
                  to={`/frameworks/${prev.slug}`}
                  className="group flex flex-col justify-between p-4 transition-colors hover:bg-canvas"
                >
                  <span className="inline-flex items-center gap-1 text-xs text-subtle">
                    <ArrowLeft className="size-3.5" />
                    Previous framework
                  </span>
                  <span className="mt-1.5 inline-flex items-center gap-2 font-medium text-foreground group-hover:text-signal-ink">
                    <FrameworkMark framework={prev.slug} className="size-4" />
                    {prev.name}
                  </span>
                </Link>
              ) : (
                <div />
              )}

              {next && (
                <Link
                  to={`/frameworks/${next.slug}`}
                  className="group flex flex-col items-end justify-between border-t border-border p-4 text-right transition-colors hover:bg-canvas sm:border-t-0 sm:border-l"
                >
                  <span className="inline-flex items-center gap-1 text-xs text-subtle">
                    Next framework
                    <ArrowRight className="size-3.5" />
                  </span>
                  <span className="mt-1.5 inline-flex items-center gap-2 font-medium text-foreground group-hover:text-signal-ink">
                    <FrameworkMark framework={next.slug} className="size-4" />
                    {next.name}
                  </span>
                </Link>
              )}
            </div>
          </article>

          {/* Right sticky TOC */}
          <aside className="hidden border-l border-border xl:col-span-2 xl:block">
            <div className="sticky top-16 px-5 py-14">
              <div className="text-[11px] font-semibold tracking-wider text-subtle uppercase">On this page</div>
              <ul className="mt-3 space-y-2 border-l border-border pl-3.5 text-xs">
                {guide.sections.map((sec) => {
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
    </div>
  )
}
