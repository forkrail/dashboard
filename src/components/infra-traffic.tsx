import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  BarChart3,
  CornerUpRight,
  FileText,
  Globe2,
  Layers,
  MapPin,
  Server,
  ShieldCheck,
  ShieldX,
  Timer,
  Users,
  Zap,
} from 'lucide-react'

import { Meter, Panel, PanelHeader, Tag } from '#/components/common'
import { ProjectLogo } from '#/components/project-logo'
import type { Infrastructure, Router, Traffic, TrafficAnswers } from '#/lib/data/types'
import { bytes, compact, countryName, duration, flag, ms, num } from '#/lib/format'
import { cn } from '#/lib/utils'
import { MAP, MAP_HEIGHT, REGION_PLACES, landPath, project, regionName } from '#/lib/world'

/*
 * The Infrastructure page's Live traffic tab, for someone who has never seen
 * the system: where visitors are, the front door they come in by, the routers
 * that take them and what answers them, drawn as it happens (the last five
 * minutes, refreshed every five seconds).
 */

/** Each router region's colour, in the order the page lists them (home first). */
const REGION_TONES = ['var(--series)', 'var(--tint-teal)', 'var(--tint-rose)', 'var(--tint-blue)', 'var(--warning)']

/** The colours of each step a request takes. */
const TONE = {
  visitors: 'var(--tint-rose)',
  door: 'var(--tint-blue)',
  routers: 'var(--series)',
  functions: 'var(--warning)',
  files: 'var(--tint-teal)',
  logs: 'var(--success)',
} as const

export function regionTones(infra: Infrastructure, traffic?: Traffic) {
  const regions = [...new Set([...infra.routers.map((r) => r.region as string), ...(traffic?.routers.map((r) => r.region) ?? [])])]
  return Object.fromEntries(regions.map((r, i) => [r, REGION_TONES[i % REGION_TONES.length]])) as Record<string, string>
}

/** A rate per second in words that fit a tile: "3.2", "0.4", "120". */
const perSec = (n: number) => (n === 0 ? '0' : n < 10 ? n.toFixed(1) : num(n))
/** A typical answer time; one served from what the router kept takes under a millisecond. */
const answerMs = (n: number) => (n < 1 ? '<1 ms' : ms(n))
/** Five minutes of requests as a rate a minute. */
const perMin = (n: number, windowS: number) => {
  const v = (n * 60) / windowS
  return v === 0 ? '0' : v < 1 ? '<1' : v < 10 ? v.toFixed(1).replace(/\.0$/, '') : compact(v)
}

export function TrafficTab({ infra, traffic, now }: { infra: Infrastructure; traffic?: Traffic; now: number }) {
  const tones = useMemo(() => regionTones(infra, traffic), [infra, traffic])
  return (
    <div className="flex flex-col gap-6">
      <LiveStrip infra={infra} t={traffic} now={now} />
      <Panel>
        <PanelHeader
          title="Where requests come from"
          description="Every visitor's request, from their country to the router that took it, over the last five minutes"
          actions={<LiveTag t={traffic} now={now} />}
        />
        <div className="grid lg:grid-cols-[minmax(0,1fr)_300px]">
          <TrafficMap infra={infra} t={traffic} tones={tones} />
          <CountryList t={traffic} tones={tones} />
        </div>
      </Panel>
      <RequestPath infra={infra} t={traffic} tones={tones} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel>
          <PanelHeader title="Requests every 10 seconds" description="By the router that took them" />
          <div className="px-5 pt-3 pb-4">
            {traffic ? <TenSeconds t={traffic} tones={tones} /> : <div className="h-[260px] animate-pulse rounded-lg bg-muted/60" />}
          </div>
        </Panel>
        <BusiestApps t={traffic} />
      </div>
    </div>
  )
}

/* ── the live figures ────────────────────────────────────────── */

function LiveStrip({ infra, t, now }: { infra: Infrastructure; t?: Traffic; now: number }) {
  void now
  const running = infra.lambda.reduce((a, l) => a + l.concurrencyNow, 0)
  const limit = infra.lambda.reduce((a, l) => a + l.limit, 0)
  const top = t?.countries.find((c) => c.code)
  const errorRate = t && t.totals.requests ? (t.totals.errors / t.totals.requests) * 100 : 0
  const tiles: { icon: ComponentType<{ className?: string }>; tone: string; label: string; value: ReactNode; sub: ReactNode; pulse?: boolean }[] = [
    {
      icon: Activity,
      tone: 'var(--series)',
      label: 'Requests a second',
      value: t ? perSec(t.totals.perSecond) : '…',
      sub: t ? `${num(t.totals.requests)} in the last 5 minutes` : 'Counting',
      pulse: true,
    },
    {
      icon: Globe2,
      tone: 'var(--tint-teal)',
      label: 'Countries',
      value: t ? num(t.totals.countries) : '…',
      sub: top ? (
        <>
          Most from {flag(top.code)} {countryName(top.code)}
        </>
      ) : (
        'Where visitors are'
      ),
    },
    {
      icon: Timer,
      tone: 'var(--warning)',
      label: 'Typical answer time',
      value: t ? answerMs(t.totals.p50Ms) : '…',
      sub: t ? `1 in 20 take over ${ms(t.totals.p95Ms)}` : 'Half are faster than this',
    },
    {
      icon: t && t.totals.errors > 0 ? AlertTriangle : ShieldCheck,
      tone: t && t.totals.errors > 0 ? 'var(--error)' : 'var(--success)',
      label: 'Server errors',
      value: t ? num(t.totals.errors) : '…',
      sub: !t ? 'Answers that failed' : t.totals.errors ? `${errorRate < 0.01 ? '<0.01' : errorRate.toFixed(2)}% of requests` : 'None in the last 5 minutes',
    },
    {
      icon: Zap,
      tone: 'var(--tint-blue)',
      label: 'Functions running',
      value: num(running),
      sub: `Busiest lately · ${num(limit)} allowed`,
    },
  ]
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
      {tiles.map((x, i) => (
        <div key={x.label} className={cn('relative overflow-hidden rounded-2xl bg-card p-4 shadow-card', i === 0 && 'col-span-2 md:col-span-1')}>
          <div className="pointer-events-none absolute -top-10 -right-10 size-28 rounded-full opacity-[0.08]" style={{ background: x.tone }} />
          <div className="flex items-center gap-2.5">
            <IconTile icon={x.icon} tone={x.tone} size="sm" />
            <span className="text-xs font-medium text-muted-foreground">{x.label}</span>
            {x.pulse && t && <span className="dot dot-pulse ml-auto size-2 text-success" aria-label="Live" />}
          </div>
          <p className="display mt-3 text-3xl leading-none text-foreground">{x.value}</p>
          <p className="mt-1.5 truncate text-xs text-muted-foreground">{x.sub}</p>
        </div>
      ))}
    </div>
  )
}

function LiveTag({ t, now }: { t?: Traffic; now: number }) {
  if (!t) return <Tag>Loading…</Tag>
  const age = Math.max(0, Math.round((now - t.through) / 1000))
  return (
    <Tag tone="success" title={`The window ends ${age} seconds ago: requests reach the logs a few seconds after they're answered.`}>
      <span className="dot dot-pulse size-1.5" />
      Live · {age < 60 ? `${age} s` : duration(age)} behind
    </Tag>
  )
}

export function IconTile({ icon: Icon, tone, size = 'md', className }: { icon: ComponentType<{ className?: string }>; tone: string; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center',
        size === 'sm' ? 'size-7 rounded-lg [&_svg]:size-4' : size === 'md' ? 'size-9 rounded-xl [&_svg]:size-[18px]' : 'size-11 rounded-2xl [&_svg]:size-5',
        className,
      )}
      style={{ background: `color-mix(in oklch, ${tone} 15%, transparent)`, color: tone }}
    >
      <Icon />
    </span>
  )
}

/* ── the map ─────────────────────────────────────────────────── */

type Hover = { kind: 'country'; code: string } | { kind: 'router'; region: string } | null

function useReducedMotion() {
  const [reduced, setReduced] = useState(true)
  useEffect(() => {
    const m = window.matchMedia('(prefers-reduced-motion: reduce)')
    setReduced(m.matches)
    const on = () => setReduced(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return reduced
}

/** A curve from a visitor to a router, bowed away from the equator so the lines don't sit on the land. */
function arc(x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1
  const dy = y2 - y1
  const d = Math.hypot(dx, dy) || 1
  let nx = -dy / d
  let ny = dx / d
  if (ny > 0) {
    nx = -nx
    ny = -ny
  }
  const bend = Math.min(150, d * 0.3)
  return `M${x1.toFixed(1)},${y1.toFixed(1)} Q${((x1 + x2) / 2 + nx * bend).toFixed(1)},${((y1 + y2) / 2 + ny * bend).toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`
}

function TrafficMap({ infra, t, tones }: { infra: Infrastructure; t?: Traffic; tones: Record<string, string> }) {
  const [hover, setHover] = useState<Hover>(null)
  const reduced = useReducedMotion()
  const land = useMemo(() => landPath(), [])
  const routers = Object.keys(tones)
    .map((region) => {
      const place = REGION_PLACES[region]
      if (!place) return null
      const [x, y] = project(place.lat, place.lon)
      return { region, x, y, live: t?.routers.find((r) => r.region === region), host: infra.routers.find((r) => r.region === region) }
    })
    .filter((r) => r != null)
  const at = Object.fromEntries(routers.map((r) => [r.region, r]))
  const placed = (t?.countries ?? [])
    .filter((c) => c.lat != null && c.lon != null)
    .map((c) => {
      const [x, y] = project(c.lat!, c.lon!)
      return { ...c, x, y }
    })
  const most = Math.max(1, ...placed.map((c) => c.requests))
  const lines = placed.flatMap((c) =>
    Object.entries(c.byRouter)
      .filter(([region, n]) => n > 0 && at[region])
      .map(([region, n]) => {
        const r = at[region]
        return { key: `${c.code}>${region}`, code: c.code, region, n, d: arc(c.x, c.y, r.x, r.y), len: Math.hypot(r.x - c.x, r.y - c.y) }
      }),
  )
  const mostLine = Math.max(1, ...lines.map((l) => l.n))
  const focus = (code: string) => hover?.kind === 'country' && hover.code === code
  const dim = hover?.kind === 'country'
  const windowS = t?.windowS ?? 300

  const tip = (() => {
    if (!hover) return null
    if (hover.kind === 'country') {
      const c = placed.find((p) => p.code === hover.code)
      if (!c) return null
      return { x: c.x, y: c.y, body: <CountryTip c={c} windowS={windowS} total={t?.totals.requests ?? 0} tones={tones} /> }
    }
    const r = at[hover.region]
    if (!r) return null
    return { x: r.x, y: r.y, body: <RouterTip region={r.region} host={r.host} live={r.live} tone={tones[r.region]} windowS={windowS} /> }
  })()

  return (
    <div className="min-w-0 border-b lg:border-r lg:border-b-0">
    {/* On a narrow screen the map keeps a readable size and scrolls sideways. */}
    <div className="scroll-thin overflow-x-auto">
    <div className="relative min-w-[640px] lg:min-w-0" onMouseLeave={() => setHover(null)}>
      <div
        className="relative w-full overflow-hidden"
        style={{
          aspectRatio: `${MAP.width} / ${MAP_HEIGHT}`,
          background: 'radial-gradient(120% 90% at 30% 35%, color-mix(in oklch, var(--series) 7%, transparent), transparent 60%), radial-gradient(80% 80% at 85% 70%, color-mix(in oklch, var(--tint-teal) 6%, transparent), transparent 60%)',
        }}
      >
        <svg viewBox={`0 0 ${MAP.width} ${MAP_HEIGHT}`} className="absolute inset-0 size-full" role="img" aria-label="World map: visitors' countries joined to the routers that took their requests">
          <path d={land} stroke="color-mix(in oklch, var(--muted-foreground) 38%, transparent)" strokeWidth={2.5} strokeLinecap="round" fill="none" />

          {/* the lines, then what travels on them */}
          {lines.map((l) => (
            <path
              key={l.key}
              d={l.d}
              fill="none"
              stroke={tones[l.region]}
              strokeWidth={0.8 + 2.4 * Math.sqrt(l.n / mostLine)}
              strokeLinecap="round"
              opacity={dim ? (focus(l.code) ? 0.9 : 0.08) : 0.25 + 0.4 * Math.sqrt(l.n / mostLine)}
              className="transition-opacity duration-200"
            />
          ))}
          {!reduced &&
            lines.map((l) => {
              const rate = (l.n * 60) / windowS
              const count = Math.max(1, Math.min(5, Math.ceil(rate / 15)))
              const dur = 1.3 + l.len / 380
              return Array.from({ length: count }, (_, i) => (
                <circle key={`${l.key}:${i}`} r={2.6} fill={tones[l.region]} opacity={dim && !focus(l.code) ? 0.1 : 1}>
                  <animateMotion dur={`${dur.toFixed(2)}s`} begin={`${((i * dur) / count).toFixed(2)}s`} repeatCount="indefinite" path={l.d} calcMode="spline" keyTimes="0;1" keySplines="0.4 0 0.6 1" />
                </circle>
              ))
            })}

          {/* visitors, biggest first underneath */}
          {[...placed].reverse().map((c, i) => {
            const share = Math.sqrt(c.requests / most)
            const r = 2.8 + 9 * share
            const main = Object.entries(c.byRouter).sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
            const tone = tones[main] ?? 'var(--series)'
            const lit = focus(c.code)
            const top = placed.length - 1 - i < 3
            return (
              <g
                key={c.code}
                className="cursor-pointer"
                onMouseEnter={() => setHover({ kind: 'country', code: c.code })}
                onClick={() => setHover({ kind: 'country', code: c.code })}
                opacity={dim && !lit ? 0.35 : 1}
              >
                {top && !reduced && <circle cx={c.x} cy={c.y} r={r} fill={tone} className="map-ping" />}
                <circle cx={c.x} cy={c.y} r={r + (lit ? 2 : 0)} fill={`color-mix(in oklch, ${tone} 28%, transparent)`} stroke={tone} strokeWidth={1.4} className="transition-[r] duration-200" />
                <circle cx={c.x} cy={c.y} r={1.6} fill={tone} />
                <circle cx={c.x} cy={c.y} r={Math.max(r, 9)} fill="transparent" />
              </g>
            )
          })}

          {/* the routers */}
          {routers.map((r) => (
            <g key={r.region} className="cursor-pointer" onMouseEnter={() => setHover({ kind: 'router', region: r.region })} onClick={() => setHover({ kind: 'router', region: r.region })}>
              {!reduced && <circle cx={r.x} cy={r.y} r={9} fill={tones[r.region]} className="map-ping" />}
              <circle cx={r.x} cy={r.y} r={11} fill="var(--card)" stroke={tones[r.region]} strokeWidth={2.5} />
              <rect x={r.x - 4.5} y={r.y - 5} width={9} height={3.4} rx={1} fill={tones[r.region]} />
              <rect x={r.x - 4.5} y={r.y + 0.6} width={9} height={3.4} rx={1} fill={tones[r.region]} />
              <circle cx={r.x} cy={r.y} r={16} fill="transparent" />
            </g>
          ))}
        </svg>

        {/* routers' names, as text that stays sharp at any size, on the side away from the nearest other router */}
        {routers.map((r) => {
          const near = routers.filter((o) => o !== r).sort((a, b) => Math.hypot(a.x - r.x, a.y - r.y) - Math.hypot(b.x - r.x, b.y - r.y))[0]
          // Two routers close together: the western one's name above its pin, the other's below.
          const above = near != null && Math.hypot(near.x - r.x, near.y - r.y) < 260 && near.x > r.x
          return (
          <div
            key={r.region}
            className={cn(
              'pointer-events-none absolute -translate-x-1/2 rounded-full border bg-card/90 px-2 py-0.5 text-2xs font-medium whitespace-nowrap text-foreground shadow-sm backdrop-blur-sm',
              above ? '-translate-y-[calc(100%+15px)]' : 'translate-y-[15px]',
            )}
            style={{ left: `${(r.x / MAP.width) * 100}%`, top: `${(r.y / MAP_HEIGHT) * 100}%`, borderColor: `color-mix(in oklch, ${tones[r.region]} 45%, transparent)` }}
          >
            {regionName(r.region)}
            {r.live && <span className="tnum ml-1 text-muted-foreground">{perSec(r.live.perSecond)}/s</span>}
          </div>
          )
        })}

        {!t && (
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="rounded-full bg-card px-3 py-1 text-xs text-muted-foreground shadow-card">Reading the last five minutes…</span>
          </div>
        )}
        {t && t.totals.requests === 0 && (
          <div className="absolute inset-x-0 bottom-4 flex justify-center">
            <span className="rounded-full bg-card px-3 py-1 text-xs text-muted-foreground shadow-card">No visitors in the last five minutes</span>
          </div>
        )}

      </div>
      {/* The map's box again, without its clipping, so a card near an edge isn't cut off. */}
      {tip && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20" style={{ aspectRatio: `${MAP.width} / ${MAP_HEIGHT}` }}>
          <div
            className="absolute w-72 rounded-xl border border-border bg-popover p-3 shadow-[var(--shadow-float)]"
            style={{
              left: `clamp(8px, calc(${(tip.x / MAP.width) * 100}% - 144px), calc(100% - 296px))`,
              ...(tip.y / MAP_HEIGHT > 0.55 ? { bottom: `calc(${(1 - tip.y / MAP_HEIGHT) * 100}% + 16px)` } : { top: `calc(${(tip.y / MAP_HEIGHT) * 100}% + 18px)` }),
            }}
          >
            {tip.body}
          </div>
        </div>
      )}
    </div>
    </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-border/60 px-5 py-3 text-xs text-muted-foreground">
        {routers.map((r) => (
          <span key={r.region} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full" style={{ background: tones[r.region] }} />
            Taken by the {regionName(r.region)} router
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <svg width="18" height="12" aria-hidden>
            <circle cx="5" cy="6" r="3" fill="none" stroke="var(--muted-foreground)" />
            <circle cx="13" cy="6" r="5" fill="none" stroke="var(--muted-foreground)" />
          </svg>
          Bigger circle, more requests
        </span>
        <span className="hidden items-center gap-1.5 sm:inline-flex">
          <MapPin className="size-3.5" />
          Hover a circle or a router for details
        </span>
      </div>
    </div>
  )
}

function CountryTip({ c, windowS, total, tones }: { c: Traffic['countries'][number]; windowS: number; total: number; tones: Record<string, string> }) {
  const share = total ? (c.requests / total) * 100 : 0
  return (
    <div>
      <div className="flex items-center gap-2">
        <span className="text-xl leading-none">{flag(c.code)}</span>
        <span className="truncate text-sm font-semibold text-foreground">{countryName(c.code)}</span>
        <span className="tnum ml-auto text-xs text-muted-foreground">{share < 1 ? '<1' : share.toFixed(0)}%</span>
      </div>
      <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2">
        <TipStat label="A minute" value={`${perMin(c.requests, windowS)} requests`} />
        <TipStat label="Typical answer" value={answerMs(c.p50Ms)} />
        <TipStat label="In 5 minutes" value={num(c.requests)} />
        <TipStat label="Server errors" value={<span className={c.errors ? 'text-error' : undefined}>{num(c.errors)}</span>} />
      </dl>
      <div className="mt-2.5 border-t border-border/60 pt-2">
        <p className="mb-1.5 text-2xs text-muted-foreground">Taken by</p>
        {Object.entries(c.byRouter)
          .sort((a, b) => b[1] - a[1])
          .map(([region, n]) => (
            <div key={region} className="flex items-center gap-2 text-xs">
              <span className="size-2 rounded-full" style={{ background: tones[region] }} />
              <span className="text-foreground">{regionName(region)}</span>
              <span className="tnum ml-auto text-muted-foreground">{Math.round((n / Math.max(1, c.requests)) * 100)}%</span>
            </div>
          ))}
      </div>
    </div>
  )
}

/** A router in a few lines: how busy its machine is, and what it took. */
function RouterTip({ region, host, live, tone, windowS }: { region: string; host?: Router; live?: Traffic['routers'][number]; tone: string; windowS: number }) {
  return (
    <div>
      <div className="flex items-center gap-2">
        <IconTile icon={Server} tone={tone} size="sm" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">{regionName(region)} router</p>
          <p className="truncate font-mono text-2xs text-muted-foreground">
            {region}
            {host?.type ? ` · ${host.type}` : ''}
          </p>
        </div>
        {host && (
          <Tag tone={host.healthy ? 'success' : 'error'} className="ml-auto">
            {host.healthy ? 'Healthy' : 'Down'}
          </Tag>
        )}
      </div>
      {host ? (
        <div className="mt-3 flex flex-col gap-2">
          <TipMeter label="Processor" value={host.cpuPct} />
          <TipMeter label="Memory" value={host.memPct} />
          {host.diskPct != null && <TipMeter label="Disk" value={host.diskPct} />}
        </div>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">Its machine's figures aren't in yet.</p>
      )}
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-border/60 pt-2.5">
        <TipStat label="Requests" value={live ? `${perSec(live.perSecond)} a second` : '—'} />
        <TipStat label="Typical answer" value={live ? answerMs(live.p50Ms) : '—'} />
        <TipStat label="Open connections" value={host ? num(host.tunnels) : '—'} />
        <TipStat label="Sent out" value={live ? `${bytes(live.bytesOut)} / ${Math.round(windowS / 60)} min` : '—'} />
        <TipStat label="Up for" value={host?.uptimeS ? duration(Math.round(host.uptimeS)) : '—'} />
        <TipStat label="Load" value={host ? host.load.map((x) => x.toFixed(2)).join(' ') : '—'} />
      </dl>
    </div>
  )
}

function TipStat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-2xs text-muted-foreground">{label}</dt>
      <dd className="tnum truncate text-xs font-medium text-foreground">{value}</dd>
    </div>
  )
}

function TipMeter({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between text-2xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="tnum font-medium text-foreground">{value.toFixed(value < 10 ? 1 : 0)}%</span>
      </div>
      <Meter value={value} max={100} tone={value > 85 ? 'error' : value > 60 ? 'warning' : 'success'} />
    </div>
  )
}

function CountryList({ t, tones }: { t?: Traffic; tones: Record<string, string> }) {
  const [all, setAll] = useState(false)
  if (!t) return <div className="m-5 animate-pulse rounded-xl bg-muted/60" />
  const list = all ? t.countries : t.countries.slice(0, 9)
  const most = Math.max(1, ...t.countries.map((c) => c.requests))
  return (
    <div className="relative min-w-0">
    <div className="scroll-thin flex flex-col lg:absolute lg:inset-0 lg:overflow-y-auto">
      <div className="flex items-baseline justify-between px-5 pt-4 pb-2">
        <p className="text-xs font-medium text-muted-foreground">Countries</p>
        <p className="text-2xs text-subtle">a minute</p>
      </div>
      {t.countries.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-muted-foreground">Nobody yet.</p>
      ) : (
        <ul className="flex flex-col px-3 pb-3">
          {list.map((c) => (
            <li key={c.code || '-'} className="rounded-lg px-2 py-1.5">
              <div className="flex items-center gap-2 text-sm">
                <span className="w-5 text-center leading-none">{flag(c.code)}</span>
                <span className="min-w-0 flex-1 truncate text-foreground">{countryName(c.code)}</span>
                <span className="tnum text-xs font-medium text-foreground">{perMin(c.requests, t.windowS)}</span>
              </div>
              <div className="mt-1 ml-7 flex h-1.5 overflow-hidden rounded-full bg-muted" style={{ width: `calc((100% - 1.75rem) * ${Math.max(0.04, c.requests / most)})` }}>
                {Object.entries(c.byRouter)
                  .sort((a, b) => a[0].localeCompare(b[0]))
                  .map(([region, n]) => (
                    <span key={region} className="h-full" style={{ width: `${(n / Math.max(1, c.requests)) * 100}%`, background: tones[region] }} />
                  ))}
              </div>
            </li>
          ))}
        </ul>
      )}
      {t.countries.length > 9 && (
        <button type="button" onClick={() => setAll((a) => !a)} className="mx-5 mb-4 self-start text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          {all ? 'Fewer' : `All ${t.countries.length} countries`}
        </button>
      )}
    </div>
    </div>
  )
}

/* ── a request's path ────────────────────────────────────────── */

/** Dashes moving along a join between two steps; faster the more goes through it. */
function Flow({ rate, tone }: { rate: number; tone: string }) {
  const moving = rate > 0
  const speed = `${Math.max(0.35, 1.5 - Math.log10(rate + 1) * 0.6).toFixed(2)}s`
  const style = { ['--flow-s' as string]: speed }
  return (
    <div className="flex items-center justify-center py-1 lg:py-0" aria-hidden>
      <svg width="40" height="14" className="hidden lg:block" style={style}>
        <line x1="2" y1="7" x2="31" y2="7" stroke="var(--border)" strokeWidth="3" strokeLinecap="round" />
        <line x1="2" y1="7" x2="31" y2="7" stroke={tone} strokeWidth="3" strokeLinecap="round" className={moving ? 'flow-dash' : undefined} opacity={moving ? 1 : 0.3} />
        <path d="M30 2.5l6 4.5-6 4.5" fill="none" stroke={tone} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <svg width="14" height="30" className="lg:hidden" style={style}>
        <line x1="7" y1="2" x2="7" y2="21" stroke="var(--border)" strokeWidth="3" strokeLinecap="round" />
        <line x1="7" y1="2" x2="7" y2="21" stroke={tone} strokeWidth="3" strokeLinecap="round" className={moving ? 'flow-dash' : undefined} opacity={moving ? 1 : 0.3} />
        <path d="M2.5 20l4.5 6 4.5-6" fill="none" stroke={tone} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  )
}

function Step({ icon, tone, kicker, title, children, className }: { icon: ComponentType<{ className?: string }>; tone: string; kicker: string; title: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('relative flex min-w-0 flex-col rounded-2xl border bg-card p-4', className)} style={{ borderColor: `color-mix(in oklch, ${tone} 30%, var(--border))` }}>
      <div className="flex items-center gap-3">
        <IconTile icon={icon} tone={tone} />
        <div className="min-w-0">
          <p className="text-2xs font-semibold tracking-wide uppercase" style={{ color: tone }}>
            {kicker}
          </p>
          <p className="text-sm leading-snug font-semibold text-foreground">{title}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-1 flex-col">{children}</div>
    </div>
  )
}

const ANSWERS: { key: keyof TrafficAnswers; label: string; about: string; icon: ComponentType<{ className?: string }>; tone: string }[] = [
  { key: 'functions', label: 'Your apps', about: 'Code run in a function', icon: Zap, tone: TONE.functions },
  { key: 'files', label: 'Files', about: 'Pages, scripts and images, straight from storage', icon: FileText, tone: TONE.files },
  { key: 'cache', label: 'Saved copies', about: 'Pages kept from an earlier answer', icon: Layers, tone: 'var(--tint-blue)' },
  { key: 'redirects', label: 'Redirects', about: 'Sent on to another address', icon: CornerUpRight, tone: 'var(--muted-foreground)' },
  { key: 'blocked', label: 'Stopped', about: 'By the firewall or a password', icon: ShieldX, tone: 'var(--tint-rose)' },
]

function RequestPath({ infra, t, tones }: { infra: Infrastructure; t?: Traffic; tones: Record<string, string> }) {
  const rate = t?.totals.perSecond ?? 0
  const answered = ANSWERS.map((a) => ({ ...a, n: t?.routers.reduce((s, r) => s + r.answered[a.key], 0) ?? 0 }))
  const total = Math.max(1, answered.reduce((a, x) => a + x.n, 0))
  const windowS = t?.windowS ?? 300
  const healthy = infra.routers.length > 0 && infra.routers.every((r) => r.healthy)
  return (
    <Panel>
      <PanelHeader title="How a request travels" description="The same steps for every visitor, in order. Hover or tap a router for its machine." />
      <div className="grid items-stretch gap-0 p-5 lg:grid-cols-[minmax(0,0.85fr)_40px_minmax(0,1fr)_40px_minmax(0,1.25fr)_40px_minmax(0,1.45fr)]">
        <Step icon={Users} tone={TONE.visitors} kicker="1 · Visitors" title="People and programs">
          <p className="display text-3xl leading-none text-foreground">
            {t ? perSec(rate) : '…'}
            <span className="ml-1 font-sans text-sm font-normal text-muted-foreground">a second</span>
          </p>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            From {t ? num(t.totals.countries) : '…'} {t?.totals.countries === 1 ? 'country' : 'countries'}, sending {t ? bytes(t.totals.bytesOut) : '…'} back in 5 minutes.
          </p>
          <div className="mt-auto flex -space-x-1 pt-3 text-lg">
            {(t?.countries ?? []).filter((c) => c.code).slice(0, 7).map((c) => (
              <span key={c.code} title={countryName(c.code)} className="flex size-7 items-center justify-center rounded-full border-2 border-card bg-muted text-sm">
                {flag(c.code)}
              </span>
            ))}
          </div>
        </Step>
        <Flow rate={rate} tone={TONE.visitors} />
        <Step icon={Globe2} tone={TONE.door} kicker="2 · Front door" title="Global Accelerator">
          <p className="text-xs leading-relaxed text-muted-foreground">Two fixed addresses that work everywhere. Each visitor comes in at AWS's nearest door and rides AWS's own network to the closest healthy router.</p>
          <div className="mt-3 flex flex-col gap-1">
            {infra.accelerator.ips.map((ip) => (
              <span key={ip} className="flex items-center gap-2 font-mono text-xs text-foreground">
                <span className="size-1.5 rounded-full" style={{ background: TONE.door }} />
                {ip}
              </span>
            ))}
          </div>
          <div className="mt-auto pt-3">
            <Tag tone={healthy ? 'success' : 'warning'}>{healthy ? 'Every router healthy' : 'A router is down'}</Tag>
          </div>
        </Step>
        <Flow rate={rate} tone={TONE.door} />
        <Step icon={Server} tone={TONE.routers} kicker="3 · Routers" title="forkrail's own machines">
          <p className="mb-2.5 text-xs leading-relaxed text-muted-foreground">Check the address, apply the firewall, then pick what answers.</p>
          <div className="flex flex-col gap-2">
            {infra.routers.map((r) => (
              <RouterChip key={r.region} host={r} live={t?.routers.find((x) => x.region === r.region)} tone={tones[r.region]} windowS={windowS} />
            ))}
          </div>
        </Step>
        <Flow rate={rate} tone={TONE.routers} />
        <Step icon={ArrowRight} tone={TONE.functions} kicker="4 · Answered by" title="What sent the answer back">
          <ul className="flex flex-col gap-2.5">
            {answered.map((a) => (
              <li key={a.key} title={a.about}>
                <div className="flex items-center gap-2.5">
                  <IconTile icon={a.icon} tone={a.tone} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-sm text-foreground">{a.label}</span>
                      <span className="tnum shrink-0 text-xs text-muted-foreground">
                        {perMin(a.n, windowS)}
                        <span className="text-subtle">/min</span>
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${(a.n / total) * 100}%`, background: a.tone }} />
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-col gap-1 border-t border-border/60 pt-2.5">
            {infra.lambda.map((l) => {
              const f = t?.functions.find((x) => x.region === l.region)
              return (
                <p key={l.region} className="flex items-center gap-1.5 text-2xs text-muted-foreground">
                  <span className="size-1.5 rounded-full" style={{ background: tones[l.region] }} />
                  <span>
                    <span className="text-foreground">{regionName(l.region)}</span>
                    {`: ${num(l.concurrencyNow)} running of ${num(l.limit)}${f ? `, ${num(f.coldStarts)} fresh ${f.coldStarts === 1 ? 'start' : 'starts'}` : ''}`}
                  </span>
                </p>
              )
            })}
          </div>
        </Step>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/60 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <ArrowDown className="size-4 text-subtle lg:hidden" />
          <IconTile icon={BarChart3} tone={TONE.logs} size="sm" />
          <span className="text-sm text-foreground">Every request is written down</span>
        </div>
        <span className="text-xs text-muted-foreground">
          {infra.analytics.ok
            ? `The analytics box keeps ${compact(infra.analytics.totalRows)} rows${infra.analytics.lagS != null ? `, ${infra.analytics.lagS.toFixed(1)} s behind` : ''}. Logs, usage and these pages read from it.`
            : "The analytics box isn't answering: these figures may be missing."}
        </span>
      </div>
    </Panel>
  )
}

/** A router in the path: its name, its rate, how busy its machine is; hover or tap for the rest. */
function RouterChip({ host, live, tone, windowS }: { host: Router; live?: Traffic['routers'][number]; tone: string; windowS: number }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const off = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', off)
    return () => document.removeEventListener('pointerdown', off)
  }, [open])
  return (
    <div ref={ref} className="relative" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full rounded-xl border bg-background/60 px-3 py-2.5 text-left transition-colors hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
        style={{ borderColor: `color-mix(in oklch, ${tone} 35%, var(--border))` }}
      >
        <div className="flex items-center gap-2">
          <span className={cn('dot', host.healthy && 'dot-pulse')} style={{ color: host.healthy ? tone : 'var(--error)' }} />
          <span className="truncate text-sm font-medium text-foreground">{regionName(host.region)}</span>
          <span className="tnum ml-auto text-sm font-semibold text-foreground">
            {live ? perSec(live.perSecond) : '…'}
            <span className="ml-0.5 text-2xs font-normal text-muted-foreground">/s</span>
          </span>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <MiniMeter label="CPU" value={host.cpuPct} tone={tone} />
          <MiniMeter label="Memory" value={host.memPct} tone={tone} />
        </div>
      </button>
      {open && (
        <div className="absolute top-full left-0 z-30 mt-2 w-72 max-w-[calc(100vw-3rem)] rounded-xl border border-border bg-popover p-3 shadow-[var(--shadow-float)]">
          <RouterTip region={host.region} host={host} live={live} tone={tone} windowS={windowS} />
        </div>
      )}
    </div>
  )
}

function MiniMeter({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between text-2xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="tnum text-foreground">{Math.round(value)}%</span>
      </div>
      <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.min(100, value)}%`, background: value > 85 ? 'var(--error)' : value > 60 ? 'var(--warning)' : tone }} />
      </div>
    </div>
  )
}

/* ── the last five minutes, ten seconds a column ────────────── */

function TenSeconds({ t, tones }: { t: Traffic; tones: Record<string, string> }) {
  const [hover, setHover] = useState<number | null>(null)
  const regions = Object.keys(tones)
  const totals = t.series.map((s) => regions.reduce((a, r) => a + (s.byRouter[r] ?? 0), 0))
  const top = Math.max(1, ...totals)
  const h = hover == null ? null : t.series[hover]
  return (
    <div className="relative" onMouseLeave={() => setHover(null)}>
      <div className="flex h-[230px] items-end gap-[3px] border-b border-border pt-2">
        {t.series.map((s, i) => (
          <div key={s.t} className="flex h-full min-w-0 flex-1 cursor-default flex-col justify-end" onMouseEnter={() => setHover(i)}>
            <div className={cn('flex flex-col-reverse overflow-hidden rounded-t-[4px] transition-opacity', hover != null && hover !== i && 'opacity-50')} style={{ height: `${(totals[i] / top) * 100}%` }}>
              {regions.map((r) => (
                <span key={r} style={{ height: `${((s.byRouter[r] ?? 0) / Math.max(1, totals[i])) * 100}%`, background: tones[r] }} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-2xs text-subtle">
        <span>5 min ago</span>
        <span>4</span>
        <span>3</span>
        <span>2</span>
        <span>1</span>
        <span>now</span>
      </div>
      {h && hover != null && (
        <div
          className="pointer-events-none absolute top-0 z-10 w-44 rounded-lg border border-border bg-popover p-2.5 shadow-[var(--shadow-float)]"
          style={{ left: `clamp(0px, calc(${((hover + 0.5) / t.series.length) * 100}% - 88px), calc(100% - 176px))` }}
        >
          <p className="mb-1 text-2xs text-muted-foreground">{Math.round((t.through - h.t) / 1000)} s ago, over 10 s</p>
          {regions.map((r) => (
            <p key={r} className="flex items-center gap-2 text-xs">
              <span className="size-2 rounded-full" style={{ background: tones[r] }} />
              <span className="text-foreground">{regionName(r)}</span>
              <span className="tnum ml-auto text-foreground">{num(h.byRouter[r] ?? 0)}</span>
            </p>
          ))}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {regions.map((r) => (
          <span key={r} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: tones[r] }} />
            {regionName(r)}
          </span>
        ))}
        <span className="ml-auto tnum">Most in 10 s: {num(top)}</span>
      </div>
    </div>
  )
}

/* ── busiest apps ────────────────────────────────────────────── */

function BusiestApps({ t }: { t?: Traffic }) {
  const most = Math.max(1, ...(t?.projects.map((p) => p.requests) ?? []))
  return (
    <Panel>
      <PanelHeader title="Busiest apps right now" description="Projects with the most visitors in the last five minutes" />
      {!t ? (
        <div className="m-5 h-40 animate-pulse rounded-xl bg-muted/60" />
      ) : t.projects.length === 0 ? (
        <p className="p-5 text-sm text-muted-foreground">No requests in the last five minutes.</p>
      ) : (
        <ul className="flex flex-col gap-0.5 p-3">
          {t.projects.map((p, i) => (
            <li key={p.name}>
              <a href={`/projects/${encodeURIComponent(p.name)}`} className="flex items-center gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-muted/60">
                <span className="tnum w-4 text-right text-2xs text-subtle">{i + 1}</span>
                <ProjectLogo name={p.name} className="size-6" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-sm text-foreground">{p.name}</span>
                    <span className="tnum shrink-0 text-xs text-muted-foreground">
                      {perMin(p.requests, t.windowS)}/min · {answerMs(p.p50Ms)}
                      {p.errors > 0 && <span className="text-error"> · {num(p.errors)} errors</span>}
                    </span>
                  </div>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-series transition-[width] duration-500" style={{ width: `${(p.requests / most) * 100}%` }} />
                  </div>
                </div>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
