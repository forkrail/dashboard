import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'

import { ago, dateTime, ms } from '#/lib/format'
import type { Deployment } from '#/lib/data/types'
import { DeployStatus } from './status'

/*
 * A project's deployments drawn as a railway line. Production runs along the
 * main line; each preview leaves it on a siding. A promoted preview's siding
 * rejoins the main line at the production deployment it became; a failed or
 * canceled one ends at a buffer stop. The blue station is what serves
 * production now.
 */

type Station = {
  d: Deployment
  i: number
  x: number
  y: number
  lane: 0 | 1 | 2
  mergeInto: number | null
}

const MAIN_Y = 124
const LANE_Y = [MAIN_Y, 74, 32] as const
const MIN_STEP = 76

export function TrackMap({ deployments, now, max = 16 }: { deployments: Deployment[]; now: number; max?: number }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [hover, setHover] = useState<Station | null>(null)
  const [animate, setAnimate] = useState(false)
  const navigate = useNavigate()

  useLayoutEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)))
    ro.observe(el)
    setWidth(Math.floor(el.getBoundingClientRect().width))
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    setAnimate(!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  }, [])

  const list = useMemo(() => [...deployments].sort((a, b) => a.createdAt - b.createdAt).slice(-max), [deployments, max])
  const padL = 36
  const padR = 64
  const n = list.length
  const svgW = Math.max(width, padL + padR + n * MIN_STEP)
  const step = n ? (svgW - padL - padR) / n : 0
  const height = 170
  // Wider than its box (many deployments, or a phone): the line opens at its right end, where
  // production is now, and isn't drawn in from the left, which would happen out of sight.
  const overflows = width > 0 && svgW > width
  const reveal = animate && !overflows
  const latest = list[n - 1]?.id
  useLayoutEffect(() => {
    const el = wrap.current
    if (el && overflows) el.scrollLeft = el.scrollWidth
  }, [overflows, latest, svgW])

  const stations = useMemo(() => {
    const out: Station[] = []
    const indexById = new Map(list.map((d, i) => [d.id, i]))
    const laneEnds: [number, number] = [-Infinity, -Infinity]
    list.forEach((d, i) => {
      const x = padL + step * (i + 0.5)
      if (d.target === 'production') {
        out.push({ d, i, x, y: MAIN_Y, lane: 0, mergeInto: null })
        return
      }
      const merger = list.findIndex((p) => p.promotedFrom === d.id)
      const mergeInto = merger >= 0 ? merger : null
      const start = x - step * 0.62
      const end = mergeInto !== null ? padL + step * (mergeInto + 0.5) : x + 18
      const lane: 1 | 2 = laneEnds[0] < start ? 1 : 2
      laneEnds[lane - 1] = end
      out.push({ d, i, x, y: LANE_Y[lane], lane, mergeInto })
    })
    void indexById
    return out
  }, [list, step])

  const firstProd = stations.find((s) => s.lane === 0)
  const mainStart = 8
  const mainEnd = svgW - padR + 34

  const sidingPath = (s: Station) => {
    const d = Math.min(step * 0.42, 34)
    const fx = s.x - step * 0.62
    let p = `M${fx},${MAIN_Y} C${fx + d * 0.55},${MAIN_Y} ${fx + d * 0.45},${s.y} ${fx + d},${s.y}`
    if (s.mergeInto !== null) {
      const mx = padL + step * (s.mergeInto + 0.5)
      const ex = mx - step * 0.5
      p += ` L${ex},${s.y} C${ex + d * 0.55},${s.y} ${ex + d * 0.45},${MAIN_Y} ${ex + d},${MAIN_Y}`
    } else {
      p += ` L${s.x + 18},${s.y}`
    }
    return p
  }

  const ended = (s: Station) => s.mergeInto === null && (s.d.status === 'error' || s.d.status === 'canceled' || s.d.status === 'ready')

  return (
    <div className="relative">
      <div ref={wrap} className="scroll-thin overflow-x-auto overflow-y-hidden">
        {width > 0 && n > 0 && (
          <svg width={svgW} height={height} className="block" role="img" aria-label="Deployments as a railway line: production on the main line, previews on sidings">
            <defs>
              <clipPath id="track-reveal">
                <rect x="0" y="0" height={height} width={reveal ? '0%' : '100%'}>
                  {reveal && <animate attributeName="width" from="0%" to="100%" dur="1.1s" fill="freeze" calcMode="spline" keySplines="0.3 0 0.2 1" keyTimes="0;1" />}
                </rect>
              </clipPath>
            </defs>
            <g clipPath="url(#track-reveal)">
              {/* sleepers under the main line, then the rail */}
              {firstProd && (
                <path d={`M${firstProd.x - step * 0.62},${MAIN_Y}H${mainEnd}`} stroke="var(--border)" strokeWidth={11} strokeDasharray="2 7" fill="none" />
              )}
              <path
                d={`M${mainStart},${MAIN_Y}H${firstProd ? firstProd.x - step * 0.62 : mainEnd}`}
                stroke="var(--subtle)"
                strokeWidth={2}
                strokeDasharray="4 5"
                fill="none"
              />
              {firstProd && <path d={`M${firstProd.x - step * 0.62},${MAIN_Y}H${mainEnd}`} stroke="var(--foreground)" strokeWidth={3} fill="none" strokeLinecap="round" />}

              {/* sidings */}
              {stations
                .filter((s) => s.lane > 0)
                .map((s) => (
                  <g key={`siding-${s.d.id}`}>
                    <path d={sidingPath(s)} stroke={s.d.status === 'error' ? 'var(--error)' : 'var(--muted-foreground)'} strokeOpacity={s.d.status === 'error' ? 0.75 : 1} strokeWidth={2} fill="none" strokeLinecap="round" />
                    {ended(s) && (
                      <g stroke={s.d.status === 'error' ? 'var(--error)' : 'var(--muted-foreground)'} strokeWidth={2.5} strokeLinecap="round">
                        <line x1={s.x + 18} x2={s.x + 18} y1={s.y - 7} y2={s.y + 7} />
                        <line x1={s.x + 22} x2={s.x + 22} y1={s.y - 4} y2={s.y + 4} strokeWidth={1.5} />
                      </g>
                    )}
                  </g>
                ))}

              {/* the end of the line: now */}
              <g>
                <path d={`M${mainEnd - 2},${MAIN_Y - 6}l6,6l-6,6`} stroke="var(--foreground)" strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
                <text x={mainEnd - 6} y={MAIN_Y + 24} textAnchor="end" className="fill-subtle text-2xs">
                  now
                </text>
              </g>

              {/* stations */}
              {stations.map((s) => {
                const { d } = s
                const current = d.current
                const stroke =
                  d.status === 'error' ? 'var(--error)'
                  : d.status === 'building' ? 'var(--warning)'
                  : d.status === 'canceled' ? 'var(--neutral)'
                  : s.lane === 0 ? 'var(--foreground)'
                  : 'var(--muted-foreground)'
                const fill =
                  current ? 'var(--signal-mark)'
                  : d.status === 'error' ? 'var(--error-soft)'
                  : d.status === 'building' ? 'var(--warning-soft)'
                  : 'var(--card)'
                const r = s.lane === 0 ? 7 : 6
                const label = d.id.slice(0, 7)
                return (
                  <g
                    key={d.id}
                    className="cursor-pointer"
                    onMouseEnter={() => setHover(s)}
                    onMouseLeave={() => setHover((h) => (h?.d.id === d.id ? null : h))}
                    onClick={() => navigate({ to: '/projects/$project/deployments/$id', params: { project: d.project, id: d.id } })}
                  >
                    {current && <circle cx={s.x} cy={s.y} r={14} fill="var(--signal-soft)" />}
                    {current && (
                      <g>
                        <rect x={s.x - 25} y={s.y - 40} width={50} height={18} rx={9} fill="var(--primary)" />
                        <text x={s.x} y={s.y - 27.5} textAnchor="middle" className="text-2xs font-bold" fill="var(--primary-foreground)">
                          Live
                        </text>
                      </g>
                    )}
                    <circle
                      cx={s.x}
                      cy={s.y}
                      r={r}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={2.5}
                      className={d.status === 'building' ? 'dot-pulse' : undefined}
                    />
                    <circle cx={s.x} cy={s.y} r={16} fill="transparent" />
                    {s.lane === 0 ? (
                      <>
                        <text x={s.x} y={s.y + 25} textAnchor="middle" className="fill-foreground/80 font-mono text-2xs">
                          {label}
                        </text>
                        <text x={s.x} y={s.y + 39} textAnchor="middle" className="fill-subtle text-2xs">
                          {ago(d.createdAt, now).replace(' ago', '')}
                        </text>
                      </>
                    ) : (
                      <text x={s.x} y={s.y - 13} textAnchor="middle" className="fill-muted-foreground font-mono text-2xs">
                        {label}
                      </text>
                    )}
                  </g>
                )
              })}
            </g>
          </svg>
        )}
      </div>
      {hover && wrap.current && (
        <div
          className="pointer-events-none absolute z-20 w-64 rounded-lg border border-border bg-popover p-3 shadow-[var(--shadow-float)]"
          style={{
            left: Math.max(0, Math.min(width - 256, hover.x - wrap.current.scrollLeft - 128)),
            top: hover.y + 22,
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs text-foreground">{hover.d.id}</span>
            <DeployStatus status={hover.d.status} className="text-xs" />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {hover.d.current ? 'Serving production' : hover.d.target === 'production' ? 'Production, replaced since' : 'Preview'}
            {hover.d.promotedFrom && `, promoted from ${hover.d.promotedFrom.slice(0, 7)}`}
          </p>
          {hover.d.source.command && <p className="mt-2 truncate font-mono text-xs text-foreground/80">{hover.d.source.command}</p>}
          <p className="mt-1 text-xs text-muted-foreground">
            {dateTime(hover.d.createdAt)}
            {hover.d.readyAt && hover.d.status !== 'building' ? `, took ${ms(hover.d.readyAt - hover.d.createdAt)}` : ''}
          </p>
          {hover.d.error && <p className="mt-2 line-clamp-2 text-xs text-error">{hover.d.error}</p>}
        </div>
      )}
      <TrackLegend />
    </div>
  )
}

function TrackLegend() {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-border/60 px-1 pt-3 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-2">
        <svg width="22" height="10" aria-hidden>
          <line x1="0" x2="22" y1="5" y2="5" stroke="var(--foreground)" strokeWidth="3" />
        </svg>
        Production line
      </span>
      <span className="inline-flex items-center gap-2">
        <svg width="22" height="12" aria-hidden>
          <path d="M0,10 C6,10 6,2 12,2 L22,2" stroke="var(--muted-foreground)" strokeWidth="2" fill="none" />
        </svg>
        Preview siding
      </span>
      <span className="inline-flex items-center gap-2">
        <svg width="18" height="14" aria-hidden>
          <line x1="0" x2="10" y1="7" y2="7" stroke="var(--muted-foreground)" strokeWidth="2" />
          <line x1="11" x2="11" y1="1" y2="13" stroke="var(--muted-foreground)" strokeWidth="2.5" />
          <line x1="15" x2="15" y1="4" y2="10" stroke="var(--muted-foreground)" strokeWidth="1.5" />
        </svg>
        Buffer stop: not promoted, failed or canceled
      </span>
      <span className="inline-flex items-center gap-2">
        <span className="dot text-signal-mark" />
        Serving production
      </span>
    </div>
  )
}
