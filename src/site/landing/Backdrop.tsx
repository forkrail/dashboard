import { cn } from '#/lib/utils'

/*
 * The background behind the hero, the screenshot stages and the closing section.
 * Only these lines move by themselves, slowly; content moves on hover only.
 */

/** Terrain: contour lines, like a map of the ground, turning very slowly. */
function Contours() {
  const ring = (cx: number, cy: number, r: number, i: number) => {
    const pts = Array.from({ length: 73 }, (_, k) => {
      const t = (k / 72) * Math.PI * 2
      const rr = r * (1 + 0.09 * Math.sin(3 * t + i * 0.45) + 0.05 * Math.sin(5 * t - i * 0.3) + 0.03 * Math.sin(7 * t + i))
      return `${(cx + Math.cos(t) * rr).toFixed(1)},${(cy + Math.sin(t) * rr * 0.8).toFixed(1)}`
    })
    return `M ${pts.join(' L ')} Z`
  }

  return (
    <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMin slice">
      <g className="bd-drift">
        {Array.from({ length: 13 }, (_, i) => (
          <path key={`a${i}`} d={ring(1250, 140, 40 + i * 42, i)} fill="none" className="bd-stroke" strokeWidth="1.1" />
        ))}
      </g>
      <g className="bd-drift" style={{ animationDirection: 'reverse', animationDuration: '120s' }}>
        {Array.from({ length: 11 }, (_, i) => (
          <path key={`b${i}`} d={ring(140, 560, 36 + i * 40, i + 3)} fill="none" className="bd-stroke" strokeWidth="1.1" />
        ))}
      </g>
      <path d={ring(1250, 140, 40 + 4 * 42, 4)} fill="none" stroke="var(--signal-mark)" strokeOpacity="0.35" strokeWidth="1.4" className="bd-breathe" />
    </svg>
  )
}

const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.9 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")"

export function BrandBackdrop({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}>
      <Contours />
      <div className="grain" style={{ backgroundImage: GRAIN }} />
    </div>
  )
}
