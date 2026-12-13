import { Link } from '#/site/router'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { FrameworkMark, type FrameworkSlug } from '#/site/brand'
import { SectionIntro } from '#/site/landing/Ambient'
import { FrameSection } from '#/site/landing/Frame'

const STACK: { slug: FrameworkSlug; name: string; note: string; beta?: boolean }[] = [
  { slug: 'sveltekit', name: 'SvelteKit', note: '@sveltejs/adapter-vercel · ssr + isr + images' },
  { slug: 'astro', name: 'Astro', note: '@astrojs/vercel · islands + edge middleware' },
  { slug: 'nuxt', name: 'Nuxt', note: 'nitro vercel preset · routeRules + crons' },
  { slug: 'tanstack-start', name: 'TanStack Start', note: 'streaming ssr · powers forkrail’s own dashboard' },
  { slug: 'react-router', name: 'React Router', note: 'react router 7 · vercelPreset() verbatim' },
  { slug: 'remix', name: 'Remix', note: 'remix 2 · streaming loaders & actions' },
  { slug: 'vite', name: 'Vite', note: 'zero-lambda content-hashed s3 delivery' },
  { slug: 'fastapi', name: 'FastAPI', note: 'python 3.13 arm64 · 10× concurrent asgi' },
  { slug: 'django', name: 'Django', note: 'python 3.13 · same-vpc rds + kms secrets' },
  { slug: 'flask', name: 'Flask', note: 'python 3.13 wsgi · zero wrapper needed' },
  { slug: 'express', name: 'Express', note: 'node 24 arm64 · loopback http/1.1' },
  { slug: 'hono', name: 'Hono', note: 'web fetch standard · native typescript' },
  { slug: 'go', name: 'Go', note: 'compiled arm64 binary · low-memory cold starts' },
  { slug: 'rust', name: 'Rust', note: 'cargo [[bin]] · native aarch64 release' },
  { slug: 'nextjs', name: 'Next.js', note: 'beta · shared router cache & tag revalidation', beta: true },
]

export function FrameworksSection() {
  return (
    <>
      <FrameSection id="stack">
        <SectionIntro
          eyebrow="Zero rewrites"
          title="Your Vercel project already works here."
          lead={
            <>
              forkrail reads <code className="font-mono text-[0.92em] text-foreground">vercel.json</code> and builds each
              framework with the adapters you already use, so moving is a deploy, not a migration.
            </>
          }
        />
      </FrameSection>
      <FrameSection inner="p-0">
        <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
          {STACK.map((item) => (
            <li key={item.slug} className="-mr-px -mb-px border-r border-b border-border">
              <Link
                to={`/frameworks/${item.slug}`}
                className="group relative flex h-full min-h-[132px] flex-col justify-between px-5 py-5 transition-colors hover:bg-canvas focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
              >
                <div className="flex items-center justify-between gap-2">
                  <FrameworkMark framework={item.slug} className="size-6 transition-transform duration-200 group-hover:-translate-y-0.5" />
                  <div className="flex items-center gap-1.5">
                    {item.beta && <span className="font-mono text-[10.5px] text-warning">beta</span>}
                    <ArrowUpRight className="size-3.5 text-subtle opacity-45 transition-all duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-signal-ink group-hover:opacity-100" />
                  </div>
                </div>
                <div>
                  <div className="text-[14.5px] font-medium text-foreground transition-colors group-hover:text-signal-ink">
                    {item.name}
                  </div>
                  <div className="mt-1 line-clamp-2 font-mono text-[11px] leading-snug text-subtle transition-colors group-hover:text-muted-foreground">
                    {item.note}
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
        <div className="px-5 py-5 sm:px-10">
          <Link
            to="/frameworks"
            className="group inline-flex items-center gap-1.5 text-sm font-medium text-signal-ink transition-opacity hover:opacity-80"
          >
            All frameworks and guides
            <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
      </FrameSection>
    </>
  )
}
