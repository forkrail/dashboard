import { useEffect, useState } from 'react'
import { Link } from '#/site/router'
import { ArrowRight } from 'lucide-react'
import { BrandBackdrop } from '#/site/landing/Backdrop'
import { FrameSection } from '#/site/landing/Frame'
import { InstallActions } from '#/site/landing/InstallActions'
import { Screenshot } from '#/site/landing/Screenshot'

/* ── The platform name in the headline changes every few seconds (the one thing that moves by itself) ── */

const WORDS = ['Vercel.', 'Netlify.', 'Render.', 'Railway.', 'Heroku.', 'Northflank.']
/** What screen readers hear in place of the moving word. */
const SPOKEN = 'Vercel, Netlify, Render, Railway, Heroku and Northflank.'
const WORD_MS = 2800

function RotatingWord() {
  const [index, setIndex] = useState(0)

  useEffect(() => {
    const id = window.setInterval(() => setIndex((i) => (i + 1) % WORDS.length), WORD_MS)
    return () => window.clearInterval(id)
  }, [])

  return (
    <span className="relative inline-grid align-bottom">
      {WORDS.map((w) => (
        <span key={w} aria-hidden="true" className="invisible [grid-area:1/1]">
          {w}
        </span>
      ))}
      <span className="sr-only">{SPOKEN}</span>
      <span aria-hidden="true" className="relative overflow-hidden pb-[0.08em] [grid-area:1/1]">
        {/* a new key remounts the word, which slides up into place (site.css) */}
        <span key={WORDS[index]} className="site-word block text-left text-signal-ink">
          {WORDS[index]}
        </span>
      </span>
    </span>
  )
}

/** The short facts beside the headline. */
const SPEC = [
  ['Price', 'Free and open source'],
  ['Runs in', 'Your own AWS account'],
  ['Billing', 'From AWS, at cost'],
  ['Deploys', 'git push, previews, rollbacks'],
]

export function HeroSection() {
  return (
    <FrameSection
      topRule={false}
      className="-mt-16 overflow-hidden"
      inner="px-5 pt-28 pb-0 sm:px-10 sm:pt-32"
      backdrop={<BrandBackdrop />}
    >
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-end">
        <div className="lg:col-span-8">
          <Link
            to="/docs/quickstart"
            className="group inline-flex items-center gap-2.5 font-mono text-[11.5px] font-medium tracking-[0.08em] text-muted-foreground uppercase transition-colors hover:text-foreground"
          >
            <span className="size-2 rounded-[2px] bg-signal-mark" />
            Public beta
            <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5" />
          </Link>

          {/* lg:-mr-10 lets the headline use the empty gutter beside it, so "to Northflank." still fits on the first line */}
          <h1 className="font-statement mt-5 text-[clamp(2rem,3.9vw,3.1rem)] leading-[1.1] text-foreground lg:-mr-10">
            The true alternative to <RotatingWord />
            <br />
            <span className="text-muted-foreground">Open source, on your own AWS.</span>
          </h1>

          <p className="mt-5 max-w-[54ch] text-base leading-relaxed text-muted-foreground sm:text-[17px]">
            Git deploys, preview URLs, instant rollbacks, a firewall and spend limits for your websites and APIs,
            running in your AWS account. AWS bills you directly, with nothing added.
          </p>

          <InstallActions
            className="mt-8"
            more={
              <Link to="/docs/quickstart" className="group inline-flex items-center gap-1.5 transition-colors hover:text-foreground">
                Quickstart
                <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5" />
              </Link>
            }
          />
        </div>

        <dl className="hidden border-t border-l border-border lg:col-span-4 lg:block">
          {SPEC.map(([k, v]) => (
            <div key={k} className="grid grid-cols-[88px_1fr] border-r border-b border-border bg-background/40 px-4 py-3 text-[13px] backdrop-blur-sm">
              <dt className="font-mono text-[11.5px] tracking-[0.04em] text-subtle uppercase">{k}</dt>
              <dd className="text-foreground">{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      {/* The product, right under the headline, cut off by the next section's rule */}
      <div className="group/hero relative mt-12 max-h-[300px] overflow-hidden sm:mt-14 sm:max-h-[560px]">
        <Screenshot
          src="/screens/projects.webp"
          alt="The forkrail dashboard: projects for the Acme team with their domains, latest commits, traffic and this month's usage"
          url="dashboard.acme.dev/projects"
          priority
          className="rounded-b-none border-b-0 transition-transform duration-500 ease-out group-hover/hero:-translate-y-1.5"
        />
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-background" />
      </div>
    </FrameSection>
  )
}
