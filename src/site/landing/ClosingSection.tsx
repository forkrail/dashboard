import { Link } from '#/site/router'
import type { CSSProperties } from 'react'
import { ArrowRight } from 'lucide-react'
import { BrandBackdrop } from '#/site/landing/Backdrop'
import { FrameSection } from '#/site/landing/Frame'
import { InstallActions } from '#/site/landing/InstallActions'

// Exact 4x4 grid coordinates echoing the official 11-block ForkrailLogo
const ACTIVE_CELLS = new Set([
  '0,0',
  '1,0',
  '2,0',
  '3,0',
  '0,1',
  '1,1',
  '3,1',
  '0,2',
  '2,2',
  '0,3',
  '3,3',
])

/** The logo in the text colour. On hover its cells spread apart a little and settle back. */
function LogoMark() {
  return (
    <svg viewBox="-4 -4 120 120" className="group/logo size-40 overflow-visible text-foreground" aria-hidden="true">
      {[0, 1, 2, 3].map((row) =>
        [0, 1, 2, 3].map((col) => {
          if (!ACTIVE_CELLS.has(`${col},${row}`)) return null
          const dx = (col - 1.5) * 3
          const dy = (row - 1.5) * 3
          return (
            <rect
              key={`${col},${row}`}
              x={col * 30}
              y={row * 30}
              width="22"
              height="22"
              rx="5"
              fill="currentColor"
              className="transition-transform duration-300 ease-out group-hover/logo:[transform:translate(var(--dx),var(--dy))]"
              style={{ '--dx': `${dx}px`, '--dy': `${dy}px` } as CSSProperties}
            />
          )
        }),
      )}
    </svg>
  )
}

export function ClosingSection() {
  return (
    <FrameSection className="overflow-hidden" inner="px-5 py-20 sm:px-10 sm:py-28" backdrop={<BrandBackdrop />}>
      <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <h2 className="font-statement text-[clamp(2.1rem,4.4vw,3.4rem)] leading-[1.06] text-foreground">
            Stop renting your platform.
          </h2>
          <p className="mt-5 max-w-[50ch] text-base leading-relaxed text-muted-foreground sm:text-[17px]">
            Keep the workflow your team already knows and run it on AWS infrastructure you own. Free and open source.
          </p>
          <InstallActions
            className="mt-8"
            more={
              <Link to="/compare/vercel" className="group inline-flex items-center gap-1.5 transition-colors hover:text-foreground">
                Compare with Vercel
                <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5" />
              </Link>
            }
          />
        </div>
        <div className="hidden justify-end lg:col-span-4 lg:flex">
          <LogoMark />
        </div>
      </div>
    </FrameSection>
  )
}
