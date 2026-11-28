/*
 * A Next.js deployment's Resources, from its build's manifest (lib/next.ts
 * `NextBuild`): what Next built and how it runs here, its routes grouped the
 * way `next build` prints them, the middleware or proxy and the paths it runs
 * on, and the image settings. A deployment whose manifest can't be read shows
 * its record's outline instead (deployment-resources.tsx).
 */

import { useMemo, useState, type ReactNode } from 'react'
import { AlertTriangle, Search } from 'lucide-react'

import type { Deployment } from '#/lib/data/types'
import { ROUTE_KINDS, SERVER_WORDS, spanWords, type NextBuild, type NextRoute, type NextRouteKind } from '#/lib/next'
import { buildWarnings, useBuildLog } from '#/lib/build'
import { bytes } from '#/lib/format'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '#/components/ui/input-group'
import { Detail, Segmented, Tag } from './common'
import { FrameworkName } from './logos'

/** Routes a group shows before "Show more", and how many more each press adds. */
const GROUP_ROWS = 12
const MORE_ROWS = 50

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/** What the middleware is called: Next 16's Node.js one is a proxy (`proxy.ts`). */
export const middlewareName = (b: NextBuild) => (b.middleware?.runtime === 'nodejs' ? 'Proxy' : 'Middleware')

/** What a Next build holds, in a few words each: the Overview's summary links each to its section of Resources. */
export function nextContents(b: NextBuild): { id: string; text: string }[] {
  const out = [{ id: 'routes', text: plural(b.routes.length, 'route') }]
  if (b.prerenderedPaths) out.push({ id: 'routes', text: `${plural(b.prerenderedPaths, 'path')} made at build` })
  if (b.middleware) out.push({ id: 'middleware', text: middlewareName(b) })
  if (b.images && !b.images.unoptimized) out.push({ id: 'images', text: 'Image optimization' })
  return out
}

/** The Next.js build's facts, under its framework's name on the Overview. */
export function NextBuildLine({ b }: { b: NextBuild }) {
  return (
    <>
      <FrameworkName name={`Next.js ${b.version}`} markClassName="size-4" />
      <span className="block text-xs text-muted-foreground">{b.server ? SERVER_WORDS[b.server].label : 'Next.js'}</span>
    </>
  )
}

/** The section about the build itself: which Next, which server, what's on, and what the build warned of. */
export function NextOverview({ d, b, section }: { d: Deployment; b: NextBuild; section: (props: { id: string; title: string; right?: ReactNode; children: ReactNode }) => ReactNode }) {
  const log = useBuildLog(d.id, d.hasBuildLog !== false)
  const warnings = log.data ? buildWarnings(log.data.lines) : []
  const server = b.server ? SERVER_WORDS[b.server] : null
  return section({
    id: 'next',
    title: 'Next.js',
    right: <span className="text-xs text-muted-foreground">{warnings.length ? <span className="text-warning">{plural(warnings.length, 'build warning')}</span> : `Build ${b.buildId.slice(0, 10)}`}</span>,
    children: (
      <>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-5 p-5 md:grid-cols-4">
          <Detail label="Version">
            <FrameworkName name={`Next.js ${b.version}`} markClassName="size-4" />
            <span className="block font-mono text-xs text-muted-foreground">build {b.buildId}</span>
          </Detail>
          <Detail label="Runs on" className="col-span-2 md:col-span-1">
            {server ? server.label : <span className="text-muted-foreground">Not recorded</span>}
            <span className="block text-xs text-muted-foreground">{server ? server.about : 'Deployments from before forkrail recorded which server runs them.'}</span>
          </Detail>
          <Detail label="Rendering">
            {b.cacheComponents ? 'Cache Components' : 'Per route'}
            <span className="block text-xs text-muted-foreground">
              {b.cacheComponents ? 'Partial prerendering: a static shell, the rest per request' : 'Static, prerendered or dynamic, route by route'}
            </span>
          </Detail>
          <Detail label="Cache">
            {b.ownCacheHandler ? 'The project’s own handler' : 'Shared by every worker'}
            <span className="block text-xs text-muted-foreground">
              {b.ownCacheHandler ? 'Its cacheHandler keeps pages, so forkrail’s cache holds none of them' : 'Held by the routers, one copy in every region'}
            </span>
          </Detail>
          <Detail label="Static files">
            <span className="tnum">
              {b.staticFiles.files.toLocaleString('en-US')} · {bytes(b.staticFiles.bytes)}
            </span>
            <span className="block text-xs text-muted-foreground">
              {b.staticFiles.throughFunction ? `${plural(b.staticFiles.throughFunction, 'file')} through the function: the ${middlewareName(b).toLowerCase()} may run first` : 'Served by the routers, never by the function'}
            </span>
          </Detail>
          <Detail label="next.config">
            <span className="tnum">
              {plural(b.redirects, 'redirect')} · {plural(b.rewrites, 'rewrite')} · {b.headers} headers
            </span>
            <span className="block text-xs text-muted-foreground">Next applies them, as under next start</span>
          </Detail>
          {b.basePath && (
            <Detail label="Base path">
              <span className="font-mono text-xs">{b.basePath}</span>
            </Detail>
          )}
          {b.locales.length > 0 && <Detail label="Locales">{b.locales.join(', ')}</Detail>}
        </dl>
        {warnings.length > 0 && (
          <div className="border-t px-5 py-4">
            <p className="text-xs font-medium text-muted-foreground">What the build warned of</p>
            <ul className="mt-2 flex flex-col gap-2">
              {warnings.map((w) => (
                <li key={w} className="flex items-start gap-2.5 rounded-xl bg-warning-soft px-3.5 py-2.5 text-sm">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                  <span className="min-w-0 break-words">{w}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </>
    ),
  })
}

/* ── routes ──────────────────────────────────────────────────── */

/** When a route's pages are made again, in words. */
function freshWords(r: NextRoute) {
  if (r.kind === 'dynamic') return 'Each request'
  if (r.kind === 'static' || r.revalidateS === undefined) return r.kind === 'handler' ? 'Each request' : 'Never'
  if (r.revalidateS === null) return 'On demand'
  return `Every ${spanWords(r.revalidateS)}`
}

function matches(r: NextRoute, text: string) {
  return r.path.toLowerCase().includes(text) || r.examples.some((e) => e.toLowerCase().includes(text)) || r.tags.some((t) => t.toLowerCase().includes(text))
}

/**
 * The routes, grouped by how each is served (`next build`'s ○ ● ◐ ƒ λ), a
 * group's first dozen and more on asking. A search looks in the routes, the
 * paths made of them and their tags; a kind narrows the list to one group.
 */
export function NextRoutes({ d, b }: { d: Deployment; b: NextBuild }) {
  const [text, setText] = useState('')
  const [kind, setKind] = useState<'all' | NextRouteKind>('all')
  const [shown, setShown] = useState<Partial<Record<NextRouteKind, number>>>({})
  const wanted = text.trim().toLowerCase()
  const found = useMemo(() => (wanted ? b.routes.filter((r) => matches(r, wanted)) : b.routes), [b.routes, wanted])
  const counts = new Map<NextRouteKind, number>()
  for (const r of found) counts.set(r.kind, (counts.get(r.kind) ?? 0) + 1)
  const groups = ROUTE_KINDS.filter((k) => (kind === 'all' || k.value === kind) && counts.get(k.value))
  return (
    <div>
      <div className="flex flex-col gap-3 px-5 pt-4 pb-3 lg:flex-row lg:items-center lg:justify-between">
        <InputGroup className="lg:max-w-72">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput value={text} onChange={(e) => setText(e.target.value)} placeholder="Find a route, path or tag" aria-label="Find a route" />
        </InputGroup>
        <div className="scroll-thin -mx-1 max-w-full overflow-x-auto px-1">
          <Segmented
            label="Which routes"
            value={kind}
            onChange={setKind}
            className="w-max"
            options={[
              { value: 'all' as const, label: 'All', count: found.length },
              ...ROUTE_KINDS.filter((k) => b.routes.some((r) => r.kind === k.value)).map((k) => ({ value: k.value, label: <span title={k.about}>{k.label}</span>, count: counts.get(k.value) ?? 0 })),
            ]}
          />
        </div>
      </div>
      {groups.length === 0 ? (
        <p className="border-t px-5 py-8 text-center text-sm text-muted-foreground">No route matches “{text.trim()}”.</p>
      ) : (
        groups.map((k) => {
          const list = found.filter((r) => r.kind === k.value)
          const limit = kind === 'all' ? (shown[k.value] ?? GROUP_ROWS) : (shown[k.value] ?? MORE_ROWS)
          return (
            <section key={k.value} aria-label={k.label} className="border-t">
              <header className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 bg-muted/40 px-5 py-2">
                <span aria-hidden className="w-4 text-center font-mono text-sm text-signal-ink">
                  {k.mark}
                </span>
                <h3 className="text-sm font-medium">{k.label}</h3>
                <span className="tnum text-xs text-subtle">{list.length.toLocaleString('en-US')}</span>
                <span className="text-xs text-muted-foreground sm:ml-auto">{k.about}</span>
              </header>
              <ul>
                {list.slice(0, limit).map((r) => (
                  <RouteRow key={r.path} r={r} d={d} />
                ))}
              </ul>
              {list.length > limit && (
                <div className="flex items-center gap-3 border-t px-5 py-2">
                  <Button variant="ghost" size="sm" onClick={() => setShown((s) => ({ ...s, [k.value]: limit + MORE_ROWS }))}>
                    Show {Math.min(MORE_ROWS, list.length - limit)} more
                  </Button>
                  <span className="tnum text-xs text-muted-foreground">
                    {limit} of {list.length.toLocaleString('en-US')}
                  </span>
                </div>
              )}
            </section>
          )
        })
      )}
    </div>
  )
}

function RouteRow({ r, d }: { r: NextRoute; d: Deployment }) {
  const ownLimit = r.maxDurationS !== null
  const runs = r.kind !== 'static'
  return (
    <li className="flex flex-col gap-1 border-t px-5 py-2 first:border-t-0 hover:bg-muted/40 md:flex-row md:items-center md:gap-3">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-mono text-[13px] text-foreground" title={r.path}>
            {r.path}
          </span>
          {r.router === 'pages' && <Tag className="h-5 px-1.5 text-2xs" title="Pages Router">pages</Tag>}
          {r.runtime === 'edge' && <Tag className="h-5 px-1.5 text-2xs" title="Written for the Edge runtime; runs on Node.js here">edge</Tag>}
          {r.fallback && <Tag className="h-5 px-1.5 text-2xs" title="A page from the build is served for paths not made yet, while they're made">fallback</Tag>}
        </span>
        {(r.paths > 1 || r.examples.length > 0 || r.tags.length > 0) && (
          <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            {r.paths > 1 && <span className="tnum">{plural(r.paths, 'path')} made at build</span>}
            {r.examples.length > 0 && (
              <span className="min-w-0 truncate font-mono text-subtle" title={r.examples.join('\n')}>
                {r.examples.slice(0, 3).join('  ')}
                {r.paths > 3 ? '  …' : ''}
              </span>
            )}
            {r.tags.map((t) => (
              <span key={t} className="inline-flex h-5 items-center rounded-md bg-muted px-1.5 font-mono text-2xs text-foreground" title="Cache tag">
                {t}
              </span>
            ))}
          </span>
        )}
      </div>
      <span className="flex shrink-0 items-center gap-3 text-xs md:justify-end">
        <span className="w-28 text-muted-foreground md:text-right">{freshWords(r)}</span>
        <span
          className={cn('tnum w-16 md:text-right', ownLimit ? 'font-medium text-foreground' : 'text-subtle')}
          title={!runs ? 'Served as built: no code runs for it' : ownLimit ? `Its own maxDuration: stopped after ${r.maxDurationS} s` : `The deployment's: stopped after ${d.maxDurationS} s`}
        >
          {runs ? `≤${r.maxDurationS ?? d.maxDurationS}s` : '—'}
        </span>
        {r.memoryMb !== null && <span className="tnum text-muted-foreground" title="Its own memory, from vercel.json">{r.memoryMb} MB</span>}
      </span>
    </li>
  )
}

/* ── middleware or proxy, images ─────────────────────────────── */

export function NextMiddleware({ b }: { b: NextBuild }) {
  const m = b.middleware
  if (!m) return null
  const everything = m.matchers.length === 0 || m.matchers.some((x) => x.source === null && /^\^?\/\.\*\$?$/.test(x.regexp))
  return (
    <div>
      <div className="flex flex-col gap-1 px-5 py-4 md:flex-row md:items-baseline md:justify-between md:gap-6">
        <p className="text-sm">
          <span className="font-mono text-[13px]">{m.runtime === 'nodejs' ? 'proxy.ts' : 'middleware.ts'}</span>
          <span className="text-muted-foreground"> · {m.runtime === 'nodejs' ? 'Node.js' : 'written for Edge, run on Node.js'} · runs in the function, before the route</span>
        </p>
        <span className="text-xs text-muted-foreground">{everything ? 'Every path' : plural(m.matchers.length, 'matcher')}</span>
      </div>
      {everything && (
        <p className="mx-5 mb-4 flex items-start gap-2.5 rounded-xl bg-warning-soft px-3.5 py-2.5 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            With no matcher it runs for every path, static files included, so {plural(b.staticFiles.throughFunction, 'static file')} {b.staticFiles.throughFunction === 1 ? 'goes' : 'go'} through the function instead of
            the routers. A matcher that leaves out <code className="font-mono text-xs">_next/static</code> lets the routers answer them.
          </span>
        </p>
      )}
      {!everything && (
        <ul className="border-t">
          {m.matchers.map((x, i) => (
            <li key={i} className="flex flex-col gap-0.5 border-t px-5 py-2 first:border-t-0 md:flex-row md:items-center md:gap-3">
              <span className="min-w-0 flex-1 truncate font-mono text-[13px]" title={x.regexp}>
                {x.source ?? x.regexp}
              </span>
              {x.conditions > 0 && <span className="text-xs text-muted-foreground">{plural(x.conditions, 'condition')} on headers, cookies or the query</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const FORMAT = (mime: string) => ({ 'image/avif': 'AVIF', 'image/webp': 'WebP' })[mime] ?? mime

export function NextImagesView({ b }: { b: NextBuild }) {
  const i = b.images
  if (!i) return null
  if (i.unoptimized) return <p className="px-5 py-4 text-sm text-muted-foreground">Off: images are served as they are (unoptimized in next.config).</p>
  const chip = (x: ReactNode, key: string | number) => (
    <span key={key} className="inline-flex h-6 items-center rounded-md bg-muted px-2 font-mono text-2xs text-foreground">
      {x}
    </span>
  )
  return (
    <dl className="grid gap-x-6 gap-y-5 p-5 md:grid-cols-2">
      <Detail label="Optimizer">
        {i.loader === 'default' ? 'Next’s own, at /_next/image' : `The project’s loader (${i.loader})`}
        <span className="block text-xs text-muted-foreground">{i.loader === 'default' ? 'Runs in the deployment’s function' : 'Images are made wherever the loader sends them'}</span>
      </Detail>
      <Detail label="Formats">
        {i.formats.length ? i.formats.map(FORMAT).join(', ') : 'The original’s'}
        <span className="block text-xs text-muted-foreground">
          {i.minimumCacheTtlS !== null ? `Kept at least ${spanWords(i.minimumCacheTtlS)}` : ''}
          {i.qualities ? `${i.minimumCacheTtlS !== null ? ' · ' : ''}quality ${i.qualities.join(', ')}` : ''}
        </span>
      </Detail>
      <Detail label="Widths for screens" className="md:col-span-2">
        <span className="flex flex-wrap gap-1.5">{i.deviceSizes.map((w) => chip(`${w}w`, w))}</span>
      </Detail>
      {i.imageSizes.length > 0 && (
        <Detail label="Widths for smaller images" className="md:col-span-2">
          <span className="flex flex-wrap gap-1.5">{i.imageSizes.map((w) => chip(`${w}w`, w))}</span>
        </Detail>
      )}
      <Detail label="From elsewhere" className="md:col-span-2">
        {i.remote.length ? <span className="flex flex-wrap gap-1.5">{i.remote.map((r) => chip(r, r))}</span> : <span className="text-muted-foreground">Only the site’s own images</span>}
        {i.allowSvg && <span className="mt-1 block text-xs text-warning">SVGs are allowed (dangerouslyAllowSVG)</span>}
      </Detail>
    </dl>
  )
}
