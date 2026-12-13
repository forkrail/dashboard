import { Link } from '#/site/router'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { FrameworkMark } from '#/site/brand'
import { Eyebrow, SectionIntro } from '#/site/landing/Ambient'
import { FrameSection } from '#/site/landing/Frame'
import { Button } from '#/site/ui/button'
import { FRAMEWORK_CATEGORIES, FRAMEWORK_GUIDES } from '#/site/data/frameworks'

export function FrameworksHubPage() {
  return (
    <div>
      <FrameSection topRule={false} inner="px-5 pt-12 pb-14 sm:px-10 sm:pt-16 sm:pb-16">
        <Eyebrow>Frameworks & runtimes</Eyebrow>
        <h1 className="font-statement mt-4 max-w-3xl text-[clamp(2rem,3.8vw,3rem)] leading-[1.1] text-foreground">
          Bring the framework you already ship with.
        </h1>
        <p className="mt-5 max-w-[62ch] text-base leading-relaxed text-muted-foreground sm:text-[17px]">
          forkrail reads <code className="font-mono text-[0.92em] text-foreground">vercel.json</code> and builds each
          framework with the adapters and runtimes you already use. Pick a framework below for its setup and deployment
          guide.
        </p>
      </FrameSection>

      {FRAMEWORK_CATEGORIES.map((category) => {
        const items = FRAMEWORK_GUIDES.filter((f) => f.category === category)
        return (
          <div key={category}>
            <FrameSection inner="px-5 py-10 sm:px-10 sm:py-12">
              <SectionIntro
                eyebrow={category}
                title={category === 'Websites & full-stack' ? 'Websites & full-stack frameworks.' : 'APIs & backend runtimes.'}
                lead={
                  category === 'Websites & full-stack'
                    ? 'SSR, streaming, ISR caching, image optimization, routing middleware, and static delivery in your AWS account.'
                    : 'Python, Node.js, Go, and Rust APIs running on arm64 Lambda workers with up to 10 concurrent requests per worker.'
                }
              />
            </FrameSection>
            <FrameSection inner="p-0">
              <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
                {items.map((item) => (
                  <li key={item.slug} className="-mr-px -mb-px border-r border-b border-border">
                    <Link
                      to={`/frameworks/${item.slug}`}
                      className="group flex h-full min-h-[164px] flex-col justify-between px-5 py-6 transition-colors hover:bg-canvas focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:px-6"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <FrameworkMark
                          framework={item.slug}
                          className="size-6 transition-transform duration-200 group-hover:-translate-y-0.5"
                        />
                        <div className="flex items-center gap-2">
                          {item.beta && (
                            <span className="rounded-[4px] border border-warning/40 bg-warning-soft px-1.5 py-0.5 font-mono text-[10px] font-medium text-warning">
                              beta
                            </span>
                          )}
                          <ArrowUpRight className="size-3.5 text-subtle opacity-50 transition-all duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-signal-ink group-hover:opacity-100" />
                        </div>
                      </div>

                      <div className="mt-5">
                        <div className="text-[15.5px] font-medium text-foreground transition-colors group-hover:text-signal-ink">
                          {item.name}
                        </div>
                        <div className="mt-1 font-mono text-[11.5px] leading-snug text-subtle transition-colors group-hover:text-muted-foreground">
                          {item.shortNote}
                        </div>
                        <div className="mt-3 text-[12.5px] text-muted-foreground">{item.specs.runtime}</div>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </FrameSection>
          </div>
        )
      })}

      <FrameSection inner="px-5 py-14 sm:px-10 sm:py-16">
        <div className="flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-heading text-2xl text-foreground">Using a static site or custom api/ functions?</h2>
            <p className="mt-2 max-w-[58ch] text-[15px] text-muted-foreground">
              Any static generator (Hugo, Eleventy, VitePress, Docusaurus, Angular, Vue) and zero-config{' '}
              <code className="font-mono text-[0.92em] text-foreground">api/</code> endpoints work out of the box too.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button asChild size="lg" className="group h-11 px-5 text-[14px]">
              <Link to="/docs/frameworks">
                Read frameworks reference
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="h-11 px-5 text-[14px]">
              <Link to="/docs/functions">Functions in api/</Link>
            </Button>
          </div>
        </div>
      </FrameSection>
    </div>
  )
}
