import { Link, Navigate } from '#/site/router'
import { ArrowRight, Check, Minus, X } from 'lucide-react'
import { Eyebrow, SectionIntro } from '#/site/landing/Ambient'
import { FrameSection } from '#/site/landing/Frame'
import { Button } from '#/site/ui/button'
import { COMPARISON_CATEGORIES, COMPARISONS, getComparison, type SupportState } from '#/site/data/comparisons'
import { cn } from '#/lib/utils'

/** ✓ built in, ◐ partly, ✕ not available: the same three marks everywhere. */
export function Mark({ state }: { state: SupportState }) {
  if (state === 'yes') {
    return (
      <span title="Built in" className="inline-flex size-5 shrink-0 items-center justify-center rounded-[4px] bg-signal-soft text-signal-ink">
        <Check className="size-3.5" />
      </span>
    )
  }
  if (state === 'partial') {
    return (
      <span title="Partly" className="inline-flex size-5 shrink-0 items-center justify-center rounded-[4px] bg-warning-soft text-warning">
        <Minus className="size-3.5" />
      </span>
    )
  }
  return (
    <span title="Not available" className="inline-flex size-5 shrink-0 items-center justify-center rounded-[4px] bg-muted text-subtle">
      <X className="size-3.5" />
    </span>
  )
}

export function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-muted-foreground">
      <span className="inline-flex items-center gap-2">
        <Mark state="yes" /> Built in
      </span>
      <span className="inline-flex items-center gap-2">
        <Mark state="partial" /> Partly, or with extra work
      </span>
      <span className="inline-flex items-center gap-2">
        <Mark state="no" /> Not available
      </span>
    </div>
  )
}

export function CompareDetailPage({ slug }: { slug?: string }) {
  const c = getComparison(slug)
  if (!c) return <Navigate to="/compare" replace />

  return (
    <div>
      {/* Header: what this page compares, in two sentences */}
      <FrameSection topRule={false} inner="px-5 pt-12 pb-14 sm:px-10 sm:pt-16 sm:pb-16">
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <Link to="/compare" className="text-muted-foreground transition-colors hover:text-foreground">
            Compare
          </Link>
          <span className="text-subtle">/</span>
          {COMPARISONS.map((o) => (
            <Link
              key={o.slug}
              to={`/compare/${o.slug}`}
              className={cn(
                'rounded-[4px] px-2 py-0.5 transition-colors',
                o.slug === c.slug ? 'bg-signal-soft font-medium text-signal-ink' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              vs {o.name}
            </Link>
          ))}
        </div>

        <div className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-8">
            <Eyebrow>forkrail vs {c.name}</Eyebrow>
            <h1 className="font-statement mt-4 text-[clamp(2rem,3.8vw,3rem)] leading-[1.1] text-foreground">{c.headline}</h1>
            <p className="mt-5 max-w-[62ch] text-base leading-relaxed text-muted-foreground sm:text-[17px]">{c.verdict}</p>
          </div>
        </div>
      </FrameSection>

      {/* At a glance: four facts side by side */}
      <FrameSection inner="p-0">
        <div className="grid grid-cols-[1fr_1fr] border-b border-border text-[12px] font-medium tracking-[0.06em] uppercase sm:grid-cols-[1.1fr_1fr_1fr]">
          <div className="hidden px-5 py-4 font-mono text-subtle sm:block sm:px-8">At a glance</div>
          <div className="border-r border-border bg-signal-soft px-5 py-4 font-mono text-signal-ink sm:border-x sm:px-8">forkrail</div>
          <div className="px-5 py-4 font-mono text-muted-foreground sm:px-8">{c.name}</div>
        </div>
        {c.facts.map((f, i) => (
          <div
            key={f.label}
            className={cn('grid grid-cols-[1fr_1fr] sm:grid-cols-[1.1fr_1fr_1fr]', i < c.facts.length - 1 && 'border-b border-border')}
          >
            <div className="col-span-2 px-5 pt-4 text-[13px] text-subtle sm:col-span-1 sm:px-8 sm:py-5 sm:text-[14px] sm:text-muted-foreground">
              {f.label}
            </div>
            <div className="border-r border-border bg-signal-soft/40 px-5 py-3 text-[15px] font-medium text-foreground sm:border-x sm:px-8 sm:py-5">
              {f.forkrail}
            </div>
            <div className="px-5 py-3 text-[15px] text-muted-foreground sm:px-8 sm:py-5">{f.competitor}</div>
          </div>
        ))}
      </FrameSection>

      {/* Feature by feature, grouped */}
      <FrameSection>
        <SectionIntro eyebrow="Feature by feature" title={`What you get, next to ${c.name}.`} />
        <div className="mt-8">
          <Legend />
        </div>
      </FrameSection>
      {COMPARISON_CATEGORIES.map((cat) => {
        const rows = c.rows.filter((r) => r.category === cat)
        if (rows.length === 0) return null
        return (
          <FrameSection key={cat} inner="p-0">
            <div className="border-b border-border px-5 py-3 font-mono text-[11.5px] font-medium tracking-[0.08em] text-subtle uppercase sm:px-8">
              {cat}
            </div>
            {rows.map((r, i) => (
              <div
                key={r.feature}
                className={cn(
                  'grid grid-cols-1 transition-colors hover:bg-canvas sm:grid-cols-[1.1fr_1fr_1fr]',
                  i < rows.length - 1 && 'border-b border-border',
                )}
              >
                <div className="px-5 pt-5 text-[15px] font-medium text-foreground sm:px-8 sm:py-5">{r.feature}</div>
                <div className="flex items-start gap-3 px-5 pt-3 sm:border-x sm:border-border sm:px-8 sm:py-5">
                  <Mark state={r.forkrailState} />
                  <span className="text-[14.5px] text-foreground">
                    <span className="mr-1 font-mono text-[11px] text-signal-ink uppercase sm:hidden">forkrail</span>
                    {r.forkrail}
                  </span>
                </div>
                <div className="flex items-start gap-3 px-5 pt-2 pb-5 sm:px-8 sm:py-5">
                  <Mark state={r.competitorState} />
                  <span className="text-[14.5px] text-muted-foreground">
                    <span className="mr-1 font-mono text-[11px] uppercase sm:hidden">{c.name}</span>
                    {r.competitor}
                  </span>
                </div>
              </div>
            ))}
          </FrameSection>
        )
      })}

      {/* Which one fits */}
      <FrameSection>
        <SectionIntro eyebrow="Which one fits" title="An honest recommendation." lead={`Both are good choices. Here is when each one is the better pick.`} />
      </FrameSection>
      <FrameSection inner="p-0">
        <div className="grid grid-cols-1 md:grid-cols-2">
          {[
            { title: 'Pick forkrail if', items: c.chooseForkrail, ours: true },
            { title: `Pick ${c.name} if`, items: c.chooseCompetitor, ours: false },
          ].map((col, i) => (
            <div key={col.title} className={cn('px-5 py-10 sm:px-8 sm:py-12', i === 0 && 'border-b border-border md:border-r md:border-b-0')}>
              <h3 className={cn('font-heading text-xl', col.ours ? 'text-foreground' : 'text-muted-foreground')}>{col.title}</h3>
              <ul className="mt-6 border-t border-border">
                {col.items.map((item) => (
                  <li key={item} className="flex gap-3 border-b border-border py-3.5 text-[15px] leading-relaxed text-foreground">
                    <span className={cn('mt-[9px] size-1.5 shrink-0 rounded-[1.5px]', col.ours ? 'bg-signal-mark' : 'bg-subtle')} />
                    <span className={col.ours ? undefined : 'text-muted-foreground'}>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </FrameSection>

      <FrameSection inner="px-5 py-14 sm:px-10 sm:py-16">
        <div className="flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-heading text-2xl text-foreground">Try it with the repo you already have.</h2>
            <p className="mt-2 text-[15px] text-muted-foreground">Free and open source, in your own AWS account.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button asChild size="lg" className="group h-11 px-5 text-[14px]">
              <Link to="/docs/quickstart">
                Get started
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
            </Button>
            {c.slug === 'vercel' && (
              <Button asChild variant="outline" size="lg" className="h-11 px-5 text-[14px]">
                <Link to="/docs/moving-from-vercel">Moving from Vercel</Link>
              </Button>
            )}
          </div>
        </div>
      </FrameSection>
    </div>
  )
}
