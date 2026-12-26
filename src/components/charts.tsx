import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

import { compact, day, hourMin } from '#/lib/format'
import { cn } from '#/lib/utils'

/*
 * Hand-drawn SVG charts. Marks are thin, data-ends are rounded and anchored
 * to the baseline, gridlines are hairlines, and every mark answers a hover.
 * Single-series charts use series-1; status splits use the signal lamps; a
 * comparison against another price draws that price as the grey baseline.
 */

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)))
    ro.observe(el)
    setWidth(Math.floor(el.getBoundingClientRect().width))
    return () => ro.disconnect()
  }, [])
  return [ref, width] as const
}

/** `whole`: counts, so no step under one (a handful reads 0, 1, 2 on the axis, not 0, 0, 1, 1, 1). */
function niceScale(max: number, whole = false) {
  if (max <= 0) return whole ? { top: 1, step: 1 } : { top: 1, step: 0.25 }
  const raw = max / 4
  const pow = 10 ** Math.floor(Math.log10(raw))
  const nice = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw
  const step = whole ? Math.max(1, nice) : nice
  return { top: Math.ceil(max / step) * step, step }
}

/**
 * Every how many points a time label fits under a plot `plotW` wide: no more than six, and none
 * closer than its own width (a 6-hour bucket's "Nov 11 18:00" needs more room than "18:00").
 */
function labelEvery(points: { t: number }[], bucketMs: number, plotW: number) {
  if (!points.length) return 1
  const labelW = timeLabel(points[0].t, bucketMs).length * 6 + 18
  const fit = Math.max(1, Math.floor(plotW / labelW))
  return Math.max(1, Math.ceil(points.length / Math.min(6, fit)))
}

/** Room left of a plot for its axis labels: the longest one's, at the axis font. */
const axisWidth = (labels: string[], min: number) => Math.max(min, Math.max(0, ...labels.map((l) => l.length)) * 6.2 + 14)

function columnPath(x: number, y: number, w: number, h: number, r = 3) {
  const rr = Math.min(r, w / 2, h)
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`
}

export function timeLabel(t: number, bucketMs: number) {
  if (bucketMs >= 24 * 3_600_000) return day(t)
  if (bucketMs >= 6 * 3_600_000) return `${day(t)} ${hourMin(t)}`
  return hourMin(t)
}

export type Series = { key: string; label: string; color: string; dashed?: boolean }

export function Legend({ series, className }: { series: Series[]; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground', className)}>
      {series.map((s) => (
        <span key={s.key} className="inline-flex items-center gap-1.5">
          {s.dashed ? (
            <svg width="14" height="4" aria-hidden>
              <line x1="0" x2="14" y1="2" y2="2" stroke={s.color} strokeWidth="2" strokeDasharray="3 2" />
            </svg>
          ) : (
            <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} />
          )}
          {s.label}
        </span>
      ))}
    </div>
  )
}

function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const w = 196
  const left = Math.max(0, Math.min(width - w, x - w / 2))
  return (
    <div
      className="pointer-events-none absolute z-20 rounded-xl bg-popover px-3 py-2.5 shadow-float"
      style={{ left, top: Math.max(0, y - 12), width: w, transform: 'translateY(-100%)' }}
    >
      {children}
    </div>
  )
}

function TipRow({ color, label, value, dashed }: { color?: string; label: string; value: string; dashed?: boolean }) {
  return (
    <p className="flex items-center gap-2 text-xs">
      {color && (dashed ? <span className="h-0.5 w-2.5 border-t-2 border-dashed" style={{ borderColor: color }} /> : <span className="size-2 rounded-[2px]" style={{ background: color }} />)}
      <span className="text-muted-foreground">{label}</span>
      <span className="tnum ml-auto font-semibold text-foreground">{value}</span>
    </p>
  )
}

/* ── sparkline ───────────────────────────────────────────────── */

export function Sparkline({ values, className, label, color = 'var(--series)' }: { values: number[]; className?: string; label?: string; color?: string }) {
  const id = useId()
  const max = Math.max(1, ...values)
  const n = values.length
  const pts = values.map((v, i) => [(i / Math.max(1, n - 1)) * 100, 100 - (v / max) * 88 - 4] as const)
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`).join('')
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className={cn('h-8 w-full overflow-visible', className)} role="img" aria-label={label ?? 'Trend'}>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.22" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line}L100,100L0,100Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  )
}

/* ── stacked columns ─────────────────────────────────────────── */

export function StackedColumns({
  points,
  series,
  bucketMs,
  height = 220,
  format = compact,
  unit = 'requests',
}: {
  points: { t: number; values: number[] }[]
  series: Series[]
  bucketMs: number
  height?: number
  format?: (v: number) => string
  unit?: string
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const pad = { top: 10, right: 2, bottom: 26, left: 40 }
  const plotW = Math.max(0, width - pad.left - pad.right)
  const plotH = height - pad.top - pad.bottom
  const totals = points.map((p) => p.values.reduce((a, b) => a + b, 0))
  const { top, step } = niceScale(Math.max(0, ...totals), true)
  const band = points.length ? plotW / points.length : 0
  const barW = Math.max(1, Math.min(22, band * 0.72))
  const y = (v: number) => pad.top + plotH - (v / top) * plotH
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step)
  const every = labelEvery(points, bucketMs, plotW)
  const h = hover === null ? null : points[hover]

  return (
    <div ref={ref} className="relative w-full select-none" style={{ height }} onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={height} className="block" role="img" aria-label={`${unit} over time`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke="var(--grid)" />
              <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="tnum fill-subtle text-2xs">
                {format(t)}
              </text>
            </g>
          ))}
          {hover !== null && <rect x={pad.left + hover * band} y={pad.top} width={band} height={plotH} fill="var(--muted)" rx={3} />}
          {points.map((p, i) => {
            const x = pad.left + i * band + (band - barW) / 2
            let acc = 0
            const lastNonZero = p.values.reduce((last, v, k) => (v > 0 ? k : last), -1)
            return (
              <g key={p.t} opacity={hover === null || hover === i ? 1 : 0.5} className="transition-opacity duration-150">
                {p.values.map((v, k) => {
                  if (v <= 0) return null
                  const y0 = y(acc)
                  acc += v
                  const y1 = y(acc)
                  const hh = Math.max(1, y0 - y1 - (k > 0 ? 1 : 0))
                  return k === lastNonZero ? (
                    <path key={k} d={columnPath(x, y1, barW, hh)} fill={series[k].color} />
                  ) : (
                    <rect key={k} x={x} y={y1 + (k === lastNonZero ? 0 : 1)} width={barW} height={Math.max(0.5, hh - 1)} fill={series[k].color} />
                  )
                })}
                <rect x={pad.left + i * band} y={pad.top} width={band} height={plotH + pad.bottom} fill="transparent" onMouseEnter={() => setHover(i)} />
                {i % every === 0 && (
                  <text x={pad.left + i * band + band / 2} y={height - 7} textAnchor="middle" className="fill-subtle text-2xs">
                    {timeLabel(p.t, bucketMs)}
                  </text>
                )}
              </g>
            )
          })}
          <line x1={pad.left} x2={width - pad.right} y1={y(0)} y2={y(0)} stroke="var(--border)" />
        </svg>
      )}
      {h && hover !== null && (
        <Tooltip x={pad.left + hover * band + band / 2} y={y(totals[hover])} width={width}>
          <p className="mb-1.5 text-xs font-medium text-foreground">{timeLabel(h.t, Math.min(bucketMs, 6 * 3_600_000))}</p>
          {series.map((s, k) => (
            <TipRow key={s.key} color={s.color} label={s.label} value={format(h.values[k])} />
          ))}
          {series.length > 1 && (
            <div className="mt-1.5 border-t border-border/60 pt-1.5">
              <TipRow label="Total" value={format(totals[hover])} />
            </div>
          )}
        </Tooltip>
      )}
      <table className="sr-only">
        <tbody>
          {points.map((p) => (
            <tr key={p.t}>
              <th>{timeLabel(p.t, bucketMs)}</th>
              {p.values.map((v, k) => (
                <td key={k}>
                  {series[k].label}: {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/* ── lines ───────────────────────────────────────────────────── */

export function Lines({
  points,
  series,
  bucketMs,
  height = 220,
  format,
  label,
  area = false,
}: {
  points: { t: number; values: number[] }[]
  series: Series[]
  bucketMs: number
  height?: number
  format: (v: number) => string
  label: string
  /** Fill under the first series, fading to the baseline. */
  area?: boolean
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const fill = useId()
  const { top, step } = niceScale(Math.max(0, ...points.flatMap((p) => p.values)))
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step)
  const pad = { top: 12, right: 6, bottom: 26, left: axisWidth(ticks.map(format), 52) }
  const plotW = Math.max(0, width - pad.left - pad.right)
  const plotH = height - pad.top - pad.bottom
  const x = (i: number) => pad.left + (points.length <= 1 ? plotW / 2 : (i / (points.length - 1)) * plotW)
  const y = (v: number) => pad.top + plotH - (v / top) * plotH
  const every = labelEvery(points, bucketMs, plotW)
  const h = hover === null ? null : points[hover]

  return (
    <div
      ref={ref}
      className="relative w-full select-none"
      style={{ height }}
      onMouseLeave={() => setHover(null)}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect()
        const px = e.clientX - rect.left - pad.left
        const i = Math.round((px / Math.max(1, plotW)) * (points.length - 1))
        setHover(i >= 0 && i < points.length ? i : null)
      }}
    >
      {width > 0 && (
        <svg width={width} height={height} className="block" role="img" aria-label={label}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke="var(--grid)" />
              <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="tnum fill-subtle text-2xs">
                {format(t)}
              </text>
            </g>
          ))}
          {points.map((p, i) =>
            i % every === 0 ? (
              // The last point's label ends at the plot's edge, not past it.
              <text key={p.t} x={x(i)} y={height - 7} textAnchor={i === points.length - 1 && points.length > 1 ? 'end' : 'middle'} className="fill-subtle text-2xs">
                {timeLabel(p.t, bucketMs)}
              </text>
            ) : null,
          )}
          {area && series[0] && points.length > 1 && (
            <>
              <defs>
                <linearGradient id={fill} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" stopColor={series[0].color} stopOpacity="0.2" />
                  <stop offset="1" stopColor={series[0].color} stopOpacity="0" />
                </linearGradient>
              </defs>
              <path
                d={`${points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.values[0]).toFixed(1)}`).join('')}L${x(points.length - 1).toFixed(1)},${y(0).toFixed(1)}L${x(0).toFixed(1)},${y(0).toFixed(1)}Z`}
                fill={`url(#${fill})`}
              />
            </>
          )}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + plotH} stroke="var(--border)" />}
          {series.map((s, k) => (
            <path
              key={s.key}
              d={points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.values[k]).toFixed(1)}`).join('')}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
              strokeDasharray={s.dashed ? '5 4' : undefined}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          {hover !== null &&
            series.map((s, k) => (
              <circle key={s.key} cx={x(hover)} cy={y(points[hover].values[k])} r={4.5} fill={s.color} stroke="var(--card)" strokeWidth={2} />
            ))}
          <line x1={pad.left} x2={width - pad.right} y1={y(0)} y2={y(0)} stroke="var(--border)" />
        </svg>
      )}
      {h && hover !== null && (
        <Tooltip x={x(hover)} y={y(Math.max(...h.values))} width={width}>
          <p className="mb-1.5 text-xs font-medium text-foreground">{timeLabel(h.t, Math.min(bucketMs, 6 * 3_600_000))}</p>
          {series.map((s, k) => (
            <TipRow key={s.key} color={s.color} dashed={s.dashed} label={s.label} value={format(h.values[k])} />
          ))}
        </Tooltip>
      )}
    </div>
  )
}

/* ── paired columns: forkrail against a comparison ─────────── */

export function PairColumns({
  points,
  series,
  height = 220,
  format,
  bucketMs,
}: {
  points: { t: number; a: number; b: number }[]
  series: [Series, Series]
  height?: number
  format: (v: number) => string
  bucketMs: number
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const pad = { top: 10, right: 2, bottom: 26, left: 48 }
  const plotW = Math.max(0, width - pad.left - pad.right)
  const plotH = height - pad.top - pad.bottom
  const { top, step } = niceScale(Math.max(0, ...points.flatMap((p) => [p.a, p.b])))
  const band = points.length ? plotW / points.length : 0
  const barW = Math.max(2, Math.min(16, (band - 8) / 2))
  const y = (v: number) => pad.top + plotH - (v / top) * plotH
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step)
  const h = hover === null ? null : points[hover]
  return (
    <div ref={ref} className="relative w-full select-none" style={{ height }} onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={height} className="block" role="img" aria-label="Cost per day">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke="var(--grid)" />
              <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="tnum fill-subtle text-2xs">
                {format(t)}
              </text>
            </g>
          ))}
          {hover !== null && <rect x={pad.left + hover * band} y={pad.top} width={band} height={plotH} fill="var(--muted)" rx={3} />}
          {points.map((p, i) => {
            const cx = pad.left + i * band + band / 2
            return (
              <g key={p.t} opacity={hover === null || hover === i ? 1 : 0.5}>
                {p.a > 0 && <path d={columnPath(cx - barW - 1, y(p.a), barW, y(0) - y(p.a))} fill={series[0].color} />}
                {p.b > 0 && <path d={columnPath(cx + 1, y(p.b), barW, y(0) - y(p.b))} fill={series[1].color} />}
                <rect x={pad.left + i * band} y={pad.top} width={band} height={plotH + pad.bottom} fill="transparent" onMouseEnter={() => setHover(i)} />
                {(i % Math.max(1, Math.ceil(points.length / 7)) === 0 || i === points.length - 1) && (
                  <text x={cx} y={height - 7} textAnchor="middle" className="fill-subtle text-2xs">
                    {timeLabel(p.t, bucketMs)}
                  </text>
                )}
              </g>
            )
          })}
          <line x1={pad.left} x2={width - pad.right} y1={y(0)} y2={y(0)} stroke="var(--border)" />
        </svg>
      )}
      {h && hover !== null && (
        <Tooltip x={pad.left + hover * band + band / 2} y={y(Math.max(h.a, h.b))} width={width}>
          <p className="mb-1.5 text-xs font-medium text-foreground">{timeLabel(h.t, bucketMs)}</p>
          <TipRow color={series[0].color} label={series[0].label} value={format(h.a)} />
          <TipRow color={series[1].color} label={series[1].label} value={format(h.b)} />
          {h.b > 0 && (
            <div className="mt-1.5 border-t border-border/60 pt-1.5">
              <TipRow label="Saved" value={`${Math.round((1 - h.a / h.b) * 100)}%`} />
            </div>
          )}
        </Tooltip>
      )}
    </div>
  )
}

/* ── a month of stacked columns ──────────────────────────────── */

/**
 * A column for every day of the month, stacked by series, bottom first. The
 * days to come stay empty, so the month's shape and how far in we are both
 * show. `cumulative` runs each series' total up to each day instead.
 */
export function MonthColumns({
  days,
  series,
  values,
  upto,
  cumulative = false,
  cumulativeLabel = 'month to date',
  format,
  tip = format,
  height = 240,
  label,
  covered,
}: {
  days: number[]
  series: Series[]
  /** A row per series, a value per day. */
  values: number[][]
  /** The last day with anything to show: today. */
  upto: number
  cumulative?: boolean
  /** Suffix shown beside the hovered date when cumulative is on. */
  cumulativeLabel?: string
  /** The axis' short form. */
  format: (v: number) => string
  /** The tooltip's exact form; the axis' if not given. */
  tip?: (v: number) => string
  height?: number
  label: string
  /**
   * A part of each day's column that's taken off again (free allowances): it's
   * hatched from the column's foot, and the tooltip's total leaves it out.
   */
  covered?: { label: string; values: number[] }
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const hatch = useId()
  const cumulate = (row: number[]) => {
    let acc = 0
    return row.map((v, i) => (i <= upto ? (acc += v) : 0))
  }
  const shown = cumulative ? values.map(cumulate) : values
  const totals = days.map((_, i) => shown.reduce((a, row) => a + (row[i] ?? 0), 0))
  const off = covered ? (cumulative ? cumulate(covered.values) : covered.values).map((v, i) => Math.max(0, Math.min(v ?? 0, totals[i]))) : null
  const pad = { top: 10, right: 2, bottom: 26, left: 48 }
  const plotW = Math.max(0, width - pad.left - pad.right)
  const plotH = height - pad.top - pad.bottom
  const { top, step } = niceScale(Math.max(0, ...totals))
  const band = days.length ? plotW / days.length : 0
  const barW = Math.max(1, Math.min(26, band * 0.68))
  const y = (v: number) => pad.top + plotH - (v / top) * plotH
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step)
  // About one label per 76px, counted back from today so today is always named.
  const every = Math.max(1, Math.ceil(days.length / Math.max(2, Math.floor(plotW / 76))))
  const tipW = 236
  const h = hover !== null && hover <= upto ? hover : null
  // The tooltip lists every series, so it's tall: it stands beside its column, inside the plot, not above it.
  const tipLeft = (i: number) => {
    const right = pad.left + (i + 1) * band + 8
    const left = pad.left + i * band - 8 - tipW
    return right + tipW <= width ? right : left >= 0 ? left : Math.max(0, width - tipW)
  }

  return (
    <div ref={ref} className="relative w-full select-none" style={{ height }} onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={height} className="block" role="img" aria-label={label}>
          {off && (
            <defs>
              <pattern id={hatch} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="5" height="5" fill="var(--card)" opacity="0.35" />
                <line x1="0" y1="0" x2="0" y2="5" stroke="var(--card)" strokeWidth="2.2" opacity="0.85" />
              </pattern>
            </defs>
          )}
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke="var(--grid)" />
              <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="tnum fill-subtle text-2xs">
                {format(t)}
              </text>
            </g>
          ))}
          {h !== null && <rect x={pad.left + h * band} y={pad.top} width={band} height={plotH} fill="var(--muted)" rx={3} />}
          {days.map((t, i) => {
            const x = pad.left + i * band + (band - barW) / 2
            let acc = 0
            const last = shown.reduce((l, row, k) => ((row[i] ?? 0) > 0 ? k : l), -1)
            return (
              <g key={t} opacity={h === null || h === i ? 1 : 0.5} className="transition-opacity duration-150">
                {i <= upto &&
                  shown.map((row, k) => {
                    const v = row[i] ?? 0
                    if (v <= 0) return null
                    const y0 = y(acc)
                    acc += v
                    const y1 = y(acc)
                    // A hairline of the surface between segments, so neighbours of a like colour stay apart.
                    const hh = Math.max(1, y0 - y1 - (k === last ? 0 : 1))
                    return k === last ? (
                      <path key={k} d={columnPath(x, y1, barW, Math.max(1, y0 - y1))} fill={series[k].color} />
                    ) : (
                      <rect key={k} x={x} y={y1 + 1} width={barW} height={hh} fill={series[k].color} />
                    )
                  })}
                {i <= upto && off && off[i] > 0 && <rect x={x} y={y(off[i])} width={barW} height={Math.max(1, y(0) - y(off[i]))} fill={`url(#${hatch})`} />}
                <rect x={pad.left + i * band} y={pad.top} width={band} height={plotH + pad.bottom} fill="transparent" onMouseEnter={() => setHover(i)} />
                {(upto - i) % every === 0 && (
                  // Kept inside the plot: the month's last days would otherwise run off its edge.
                  <text
                    x={Math.max(pad.left + 20, Math.min(width - pad.right - 20, pad.left + i * band + band / 2))}
                    y={height - 7}
                    textAnchor="middle"
                    className={cn('text-2xs', i === upto ? 'fill-muted-foreground font-medium' : 'fill-subtle')}
                  >
                    {day(t)}
                  </text>
                )}
              </g>
            )
          })}
          <line x1={pad.left} x2={width - pad.right} y1={y(0)} y2={y(0)} stroke="var(--border)" />
        </svg>
      )}
      {h !== null && (
        <div
          className="pointer-events-none absolute z-20 rounded-xl bg-popover px-3 py-2.5 shadow-float"
          style={{ left: tipLeft(h), top: pad.top, width: tipW }}
        >
          <p className="mb-1.5 text-xs font-medium text-foreground">
            {day(days[h])}
            {cumulative && <span className="font-normal text-muted-foreground">, {cumulativeLabel}</span>}
          </p>
          <div className="flex flex-col gap-0.5">
            {/* Top of the stack first, as the eye meets the column. */}
            {series
              .map((s, k) => ({ s, v: shown[k][h] ?? 0 }))
              .filter((r) => r.v > 0)
              .reverse()
              .map(({ s, v }) => (
                <TipRow key={s.key} color={s.color} label={s.label} value={tip(v)} />
              ))}
          </div>
          {off && off[h] > 0 && (
            <div className="mt-1.5 border-t border-border/60 pt-1.5">
              <TipRow label={covered!.label} value={`−${tip(off[h])}`} />
            </div>
          )}
          {(series.length > 1 || (off && off[h] > 0)) && (
            <div className="mt-1.5 border-t border-border/60 pt-1.5">
              <TipRow label="Total" value={tip(totals[h] - (off?.[h] ?? 0))} />
            </div>
          )}
        </div>
      )}
      {/* In a clipped box: a table lays out at its content's width whatever its own says, and would widen the panel. */}
      <div className="sr-only">
        <table>
          <tbody>
            {days.slice(0, upto + 1).map((t, i) => (
              <tr key={t}>
                <th>{day(t)}</th>
                {series.map((s, k) => (
                  <td key={s.key}>
                    {s.label}: {tip(shown[k][i] ?? 0)}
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

/**
 * A bare trend line in its series' colour, for a table row. Drawn between its
 * own lowest and highest day, so the shape shows; a steady series draws level.
 */
export function TrendLine({ values, color, className, label }: { values: number[]; color: string; className?: string; label?: string }) {
  const max = Math.max(...values, 0)
  const min = Math.min(...values, max)
  const level = max - min <= max * 1e-6
  const n = values.length
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${((i / Math.max(1, n - 1)) * 100).toFixed(2)},${(level ? 50 : 88 - ((v - min) / (max - min)) * 76).toFixed(2)}`).join('')
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className={cn('h-5 w-20 overflow-visible', className)} role="img" aria-label={label ?? 'Trend'}>
      <path d={n > 1 ? line : 'M0,50L100,50'} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

/* ── bar list ────────────────────────────────────────────────── */

/** `dense`: shorter rows, for a page of many panels. */
export function BarList({
  items,
  format = compact,
  empty = 'Nothing yet',
  dense,
}: {
  items: { key: string; label: ReactNode; value: number; extra?: ReactNode; title?: string }[]
  format?: (v: number) => string
  empty?: string
  dense?: boolean
}) {
  const max = Math.max(1, ...items.map((i) => i.value))
  if (!items.length) return <p className="px-4 py-6 text-sm text-muted-foreground">{empty}</p>
  return (
    <ul className={cn('flex flex-col', dense ? 'gap-0.5' : 'gap-1')}>
      {items.map((it) => (
        <li key={it.key} className={cn('group relative flex items-center gap-3 rounded-lg px-3 text-sm', dense ? 'h-7' : 'h-8')} title={it.title}>
          <span
            aria-hidden
            className="absolute inset-y-0 left-0 rounded-lg bg-series-soft transition-[width] duration-500"
            style={{ width: `${Math.max(1.5, (it.value / max) * 100)}%` }}
          />
          <span className="relative min-w-0 flex-1 truncate text-foreground">{it.label}</span>
          {it.extra && <span className="relative shrink-0 text-xs text-muted-foreground">{it.extra}</span>}
          <span className="tnum relative w-16 shrink-0 text-right font-medium text-foreground">{format(it.value)}</span>
        </li>
      ))}
    </ul>
  )
}

/* ── timeline: requests over time, drag to select ────────────── */

export type TimelineBucket = { t: number; ok: number; client: number; server: number }

const TIMELINE_SERIES: Series[] = [
  { key: 'ok', label: '2xx and 3xx', color: 'var(--series)' },
  { key: 'client', label: '4xx', color: 'var(--warning)' },
  { key: 'server', label: '5xx', color: 'var(--error)' },
]

/**
 * The logs page's chart. Drag across it to choose a time range; click a bar
 * for that bar alone. The chosen range stays lit, the rest dims. `tick` names
 * the bars that get a label (by default about seven, evenly), `tip` heads a
 * bar's tooltip, and `series` names its three parts there.
 */
export function Timeline({
  buckets,
  bucketMs,
  selection,
  onSelect,
  height = 104,
  tick,
  tip,
  series = TIMELINE_SERIES,
}: {
  buckets: TimelineBucket[]
  bucketMs: number
  selection: { from: number; to: number } | null
  onSelect: (sel: { from: number; to: number } | null) => void
  height?: number
  tick?: (t: number) => string | null
  tip?: (t: number) => string
  series?: Series[]
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const [drag, setDrag] = useState<[number, number] | null>(null)
  const pad = { top: 6, bottom: 20 }
  const plotH = height - pad.top - pad.bottom
  const n = buckets.length
  const band = n ? width / n : 0
  const barW = Math.max(1, band - Math.min(3, band * 0.25))
  const totals = buckets.map((b) => b.ok + b.client + b.server)
  const max = Math.max(1, ...totals)
  const y = (v: number) => pad.top + plotH - (v / max) * plotH
  const indexAt = (clientX: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect()
    return Math.max(0, Math.min(n - 1, Math.floor(((clientX - rect.left) / Math.max(1, rect.width)) * n)))
  }
  const lit = (i: number) => {
    if (drag) return i >= Math.min(...drag) && i <= Math.max(...drag)
    if (selection) return buckets[i].t + bucketMs > selection.from && buckets[i].t < selection.to
    return true
  }
  const every = Math.max(1, Math.ceil(n / 7))
  const h = hover !== null && !drag ? buckets[hover] : null

  return (
    <div
      ref={ref}
      className="relative w-full cursor-crosshair touch-none select-none"
      style={{ height }}
      onPointerDown={(e) => {
        const i = indexAt(e.clientX, e.currentTarget)
        e.currentTarget.setPointerCapture(e.pointerId)
        setDrag([i, i])
      }}
      onPointerMove={(e) => {
        const i = indexAt(e.clientX, e.currentTarget)
        setHover(i)
        if (drag) setDrag([drag[0], i])
      }}
      onPointerUp={() => {
        if (!drag) return
        const [a, b] = [Math.min(...drag), Math.max(...drag)]
        setDrag(null)
        const sel = { from: buckets[a].t, to: buckets[b].t + bucketMs }
        if (a === b && selection && selection.from === sel.from && selection.to === sel.to) onSelect(null)
        else onSelect(sel)
      }}
      onPointerLeave={() => setHover(null)}
      role="img"
      aria-label="Requests over time, by status. Drag to choose a time range."
    >
      {width > 0 && (
        <svg width={width} height={height} className="block">
          <line x1={0} x2={width} y1={y(max)} y2={y(max)} stroke="var(--grid)" strokeDasharray="2 3" />
          <line x1={0} x2={width} y1={y(max / 2)} y2={y(max / 2)} stroke="var(--grid)" strokeDasharray="2 3" />
          {buckets.map((b, i) => {
            const x = i * band + (band - barW) / 2
            const parts: [number, string][] = [
              [b.ok, 'var(--series)'],
              [b.client, 'var(--warning)'],
              [b.server, 'var(--error)'],
            ]
            let acc = 0
            const label = tick ? tick(b.t) : i % every === 0 ? timeLabel(b.t, bucketMs) : null
            return (
              <g key={b.t} opacity={lit(i) ? (hover === i && !drag ? 1 : 0.9) : 0.25}>
                {parts.map(([v, color], k) => {
                  if (v <= 0) return null
                  const y0 = y(acc)
                  acc += v
                  const y1 = y(acc)
                  return <rect key={k} x={x} y={y1} width={barW} height={Math.max(1, y0 - y1 - (k > 0 ? 0.5 : 0))} fill={color} rx={barW > 4 ? 1.5 : 0} />
                })}
                {label && (
                  <text x={i * band + band / 2} y={height - 5} textAnchor="middle" className="fill-subtle text-2xs">
                    {label}
                  </text>
                )}
              </g>
            )
          })}
          <line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke="var(--border)" />
        </svg>
      )}
      {h && hover !== null && (
        <Tooltip x={hover * band + band / 2} y={y(totals[hover])} width={width}>
          <p className="mb-1.5 text-xs font-medium text-foreground">
            {tip ? tip(h.t) : `${timeLabel(h.t, Math.min(bucketMs, 60_000))} – ${timeLabel(h.t + bucketMs, Math.min(bucketMs, 60_000))}`}
          </p>
          {series.map((s) => (
            <TipRow key={s.key} color={s.color} label={s.label} value={compact(h[s.key as 'ok' | 'client' | 'server'])} />
          ))}
        </Tooltip>
      )}
    </div>
  )
}

export const TIMELINE_LEGEND = TIMELINE_SERIES
