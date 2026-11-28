/*
 * A deployment's Resources tab: what it contains, each kind in a section of
 * its own. Its functions (one row per path that runs server code), its static
 * files (by type), its prerendered pages, Routing Middleware, cron jobs, image
 * sizes, routing rules and the config it was deployed with. All of a
 * deployment's functions run in its one function, at the most memory any asks
 * for; each keeps its own time limit.
 */

import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, Cloud, ExternalLink, Loader2 } from 'lucide-react'

import { q } from '#/lib/api'
import type { Deployment, DeploymentOutline, DeploymentSchedule } from '#/lib/data/types'
import { bytes } from '#/lib/format'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '#/components/ui/collapsible'
import { Button } from '#/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '#/components/ui/popover'
import { RoutingView, hasRouting, routingCount } from './routing-view'
import { Copyable, Segmented, Tag, runtimeLabel } from './common'
import { NextImagesView, NextMiddleware, NextOverview, NextRoutes, middlewareName, nextContents } from './next-build-view'
import { PanelSkeleton } from './skeletons'
import type { NextBuild } from '#/lib/next'

/** What the deployment's record adds that the Resources tab shows. */
export type ResourcesRecord = { config: unknown; schedules?: DeploymentSchedule[] } | null

/** A card that opens and closes, with what it holds in a word or two on the right. */
export function Section({
  title,
  right,
  aside,
  defaultOpen,
  open,
  onOpenChange,
  id,
  children,
}: {
  title: string
  right?: ReactNode
  /** Beside the header, outside its toggle: a button of its own. */
  aside?: ReactNode
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  id?: string
  children: ReactNode
}) {
  return (
    <Collapsible id={id} defaultOpen={defaultOpen} open={open} onOpenChange={onOpenChange} className="scroll-mt-20 overflow-hidden rounded-2xl bg-card shadow-card">
      <div className="flex items-center">
        <CollapsibleTrigger className="group flex min-w-0 flex-1 items-center gap-3 px-5 py-3.5 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60">
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=closed]:-rotate-90" />
          <span className="title">{title}</span>
          <span className="ml-auto min-w-0 truncate text-right">{right}</span>
        </CollapsibleTrigger>
        {aside && <div className="shrink-0 pr-3">{aside}</div>}
      </div>
      <CollapsibleContent className="border-t">{children}</CollapsibleContent>
    </Collapsible>
  )
}

/** Whether the tab would have anything to show. */
export function hasResources(d: Deployment, record: ResourcesRecord) {
  return !!d.outline || !!d.functions?.length || !!d.staticFiles || !!record?.schedules?.length || hasRouting(record?.config, d.framework) || record?.config != null
}

/** A Next.js deployment's build, from its manifest: null for any other, or while it can't be read (the outline stands in). */
export function useNextBuild(d: Deployment) {
  const next = d.framework === 'Next.js' && d.status === 'ready'
  const build = useQuery({ ...q.nextBuild(d.project, d.id), enabled: next })
  return { next, build: next ? (build.data ?? null) : null, pending: next && build.isPending }
}

/** What the deployment holds, in a few words each: the Overview's summary links each to its section here. */
export function contents(d: Deployment, record: ResourcesRecord, next?: NextBuild | null): { id: string; text: string }[] {
  if (next) {
    const out = nextContents(next)
    if (d.staticFiles) out.push({ id: 'static', text: `${plural(d.staticFiles.files, 'static file')} · ${bytes(d.staticFiles.bytes)}` })
    if (record?.schedules?.length) out.push({ id: 'crons', text: plural(record.schedules.length, 'cron job') })
    return out
  }
  const o = d.outline
  const out: { id: string; text: string }[] = []
  const fns = functionRows(d).filter((r) => r.kind !== 'internal').length
  if (fns) out.push({ id: 'functions', text: plural(fns, 'function') })
  if (d.staticFiles) out.push({ id: 'static', text: `${plural(d.staticFiles.files, 'static file')} · ${bytes(d.staticFiles.bytes)}` })
  if (o?.prerenders.length) out.push({ id: 'prerendered', text: plural(o.prerenders.length, 'prerendered page') })
  if (o?.middleware.length) out.push({ id: 'middleware', text: 'Middleware' })
  if (record?.schedules?.length) out.push({ id: 'crons', text: plural(record.schedules.length, 'cron job') })
  if (o?.images) out.push({ id: 'images', text: 'Image optimization' })
  if (hasRouting(record?.config, d.framework)) out.push({ id: 'routing', text: routingCount(record?.config) ? plural(routingCount(record?.config), 'routing rule') : 'Routing' })
  return out
}

export function ResourcesTab({ d, record, focus }: { d: Deployment; record: ResourcesRecord; focus?: string }) {
  const { build, pending } = useNextBuild(d)
  if (pending) return <PanelSkeleton rows={6} header />
  if (build) return <NextResources d={d} b={build} record={record} focus={focus} />
  return <OutlineResources d={d} record={record} focus={focus} />
}

/**
 * A Next.js deployment's Resources, from its manifest: the build, its routes,
 * the middleware or proxy, images, then what every deployment has (static
 * files, cron jobs, routing, its config).
 */
function NextResources({ d, b, record, focus }: { d: Deployment; b: NextBuild; record: ResourcesRecord; focus?: string }) {
  const schedules = record?.schedules ?? []
  const present = ['routes', 'next', !!b.middleware && 'middleware', !!b.images && 'images', !!d.staticFiles && 'static', schedules.length > 0 && 'crons', record?.config != null && 'config'].filter(
    (x): x is string => !!x,
  )
  const opens = (id: string) => (focus && present.includes(focus) ? focus : 'routes') === id
  return (
    <div className="flex flex-col gap-4">
      <NextOverview d={d} b={b} section={(p) => <Section {...p} defaultOpen={opens(p.id)} />} />
      <Section
        id="routes"
        title="Routes"
        defaultOpen={opens('routes')}
        aside={<WhereItRuns d={d} />}
        right={
          <span className="text-xs text-muted-foreground">
            {plural(b.routes.length, 'route')} · {d.memoryMb.toLocaleString('en-US')} MB{d.packageBytes ? ` · ${bytes(d.packageBytes)} package` : ''}
          </span>
        }
      >
        <NextRoutes d={d} b={b} />
      </Section>
      {b.middleware && (
        <Section id="middleware" title={middlewareName(b)} defaultOpen={opens('middleware')} right={<span className="text-xs text-muted-foreground">Runs before the routes</span>}>
          <NextMiddleware b={b} />
        </Section>
      )}
      {b.images && (
        <Section id="images" title="Image optimization" defaultOpen={opens('images')} right={<span className="text-xs text-muted-foreground">{b.images.unoptimized ? 'Off' : plural(b.images.deviceSizes.length + b.images.imageSizes.length, 'width')}</span>}>
          <NextImagesView b={b} />
        </Section>
      )}
      {d.staticFiles && (
        <Section id="static" title="Static assets" defaultOpen={opens('static')} right={<span className="tnum text-xs text-muted-foreground">{`${plural(d.staticFiles.files, 'file')} · ${bytes(d.staticFiles.bytes)}`}</span>}>
          <StaticAssetsList d={d} />
        </Section>
      )}
      {schedules.length > 0 && (
        <Section id="crons" title="Cron jobs" defaultOpen={opens('crons')} right={<span className="text-xs text-muted-foreground">{d.current ? 'Running: this is production' : 'Run while it is production'}</span>}>
          <Crons list={schedules} />
        </Section>
      )}
      {record?.config != null && (
        <Section id="config" title="vercel.json" defaultOpen={opens('config')} right={<span className="text-xs text-muted-foreground">as deployed</span>}>
          <pre className="scroll-thin max-h-80 overflow-auto bg-code px-5 py-4 font-mono text-xs leading-relaxed">{JSON.stringify(record.config, null, 2)}</pre>
        </Section>
      )}
    </div>
  )
}

/** Any other deployment's Resources, from its record's outline (and a Next.js one whose manifest can't be read). */
function OutlineResources({ d, record, focus }: { d: Deployment; record: ResourcesRecord; focus?: string }) {
  const o = d.outline
  const rows = functionRows(d)
  const schedules = record?.schedules ?? []
  // The section a link from the Overview asked for opens; with none, the first one does.
  const present = [
    rows.length > 0 && 'functions',
    !!d.staticFiles && 'static',
    !!o?.prerenders.length && 'prerendered',
    !!o?.middleware.length && 'middleware',
    schedules.length > 0 && 'crons',
    !!o?.images && 'images',
    hasRouting(record?.config, d.framework) && 'routing',
    record?.config != null && 'config',
  ].filter((x): x is string => !!x)
  const opens = (id: string) => (focus && present.includes(focus) ? focus : present[0]) === id
  return (
    <div className="flex flex-col gap-4">
      {rows.length > 0 && (
        <Section
          id="functions"
          title="Functions"
          defaultOpen={opens('functions')}
          aside={d.runtime === 'static' ? undefined : <WhereItRuns d={d} />}
          right={
            <span className="text-xs text-muted-foreground">
              {d.runtime === 'static' ? '' : `All in one function · ${d.memoryMb.toLocaleString('en-US')} MB${d.packageBytes ? ` · ${bytes(d.packageBytes)} package` : ''}`}
            </span>
          }
        >
          <FunctionsList d={d} rows={rows} />
        </Section>
      )}

      {d.staticFiles && (
        <Section id="static" title="Static assets" defaultOpen={opens('static')} right={<span className="tnum text-xs text-muted-foreground">{`${plural(d.staticFiles.files, 'file')} · ${bytes(d.staticFiles.bytes)}`}</span>}>
          <StaticAssetsList d={d} />
        </Section>
      )}

      {o && o.prerenders.length > 0 && (
        <Section id="prerendered" title="Prerendered pages" defaultOpen={opens('prerendered')} right={<span className="text-xs text-muted-foreground">{plural(o.prerenders.length, 'page')}</span>}>
          <Prerendered list={o.prerenders} />
        </Section>
      )}

      {o && o.middleware.length > 0 && (
        <Section id="middleware" title="Middleware" defaultOpen={opens('middleware')} right={<span className="text-xs text-muted-foreground">Runs before the routes</span>}>
          <Middleware list={o.middleware} />
        </Section>
      )}

      {schedules.length > 0 && (
        <Section id="crons" title="Cron jobs" defaultOpen={opens('crons')} right={<span className="text-xs text-muted-foreground">{d.current ? 'Running: this is production' : 'Run while it is production'}</span>}>
          <Crons list={schedules} />
        </Section>
      )}

      {o?.images && (
        <Section id="images" title="Image optimization" defaultOpen={opens('images')} right={<span className="text-xs text-muted-foreground">{plural(o.images.sizes.length, 'width')}</span>}>
          <div className="flex flex-col gap-3 px-5 py-4 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap gap-1.5">
              {o.images.sizes.map((w) => (
                <Chip key={w}>{w}w</Chip>
              ))}
            </div>
            <span className="text-xs text-muted-foreground">{o.images.formats.map(format).join(', ')}, whichever the browser takes. Each width is made once, then kept.</span>
          </div>
        </Section>
      )}

      {hasRouting(record?.config, d.framework) && (
        <Section
          id="routing"
          title="Routing"
          defaultOpen={opens('routing')}
          right={<span className="text-xs text-muted-foreground">{routingCount(record?.config) ? plural(routingCount(record?.config), 'rule') : "The framework's routes"}</span>}
        >
          <RoutingView config={record?.config} framework={d.framework} />
        </Section>
      )}

      {record?.config != null && (
        <Section id="config" title="vercel.json" defaultOpen={opens('config')} right={<span className="text-xs text-muted-foreground">as deployed</span>}>
          <pre className="scroll-thin max-h-80 overflow-auto bg-code px-5 py-4 font-mono text-xs leading-relaxed">{JSON.stringify(record.config, null, 2)}</pre>
        </Section>
      )}
    </div>
  )
}

/* ── functions ───────────────────────────────────────────────── */

type Kind = 'page' | 'api' | 'data' | 'internal'
type FnRow = { path: string; kind: Kind; runtime: string; maxDurationS: number; note?: string }

/**
 * A framework's own names for its functions (SvelteKit's `/![-]/0`, Astro's
 * `/_render`, Nitro's `/__server`): no visitor asks for them; the routes send
 * requests there. Listed last.
 */
const internal = (path: string) => !isData(path) && (path.startsWith('/![-]') || /^\/_{1,2}[a-z][^/]*$/i.test(path))

/** A page's data, which the page's own script asks for when a visitor moves to it. */
const isData = (path: string) => path.endsWith('__data.json') || path.endsWith('.data')

function kindOf(path: string): Kind {
  if (isData(path)) return 'data'
  if (path === '/api' || path.startsWith('/api/')) return 'api'
  return 'page'
}

/** One row per name that runs server code (a function's own and the paths linked to it), sorted, a framework's own names last. */
function functionRows(d: Deployment): FnRow[] {
  const o = d.outline
  if (o) {
    const rows: FnRow[] = []
    for (const f of o.functions) {
      const at = { runtime: f.runtime, maxDurationS: f.maxDurationS ?? d.maxDurationS }
      for (const path of [f.path, ...f.routes]) rows.push({ path, kind: internal(path) ? 'internal' : kindOf(path), ...at })
    }
    return rows.sort((a, b) => Number(a.kind === 'internal') - Number(b.kind === 'internal') || byPath(a, b))
  }
  // Recorded before forkrail kept each function's settings: their paths, or the files in api/.
  return (d.functions ?? [])
    .map((file) => {
      const path = file.startsWith('/') ? file : functionPath(file)
      return { path, kind: internal(path) ? ('internal' as const) : kindOf(path), runtime: d.runtime, maxDurationS: d.maxDurationS, ...(file.startsWith('/') ? {} : { note: file }) }
    })
    .sort(byPath)
}

/** By the page each path is for, a page's data right under the page: `/cart`, then `/cart/__data.json`. */
function byPath(a: { path: string }, b: { path: string }) {
  const [pa, pb] = [pageOf(a.path), pageOf(b.path)]
  if (pa !== pb) return pa < pb ? -1 : 1
  return Number(isData(a.path)) - Number(isData(b.path))
}

/** The page a data path belongs to (`/cart/__data.json` → `/cart`). */
const pageOf = (path: string) => (path.endsWith('__data.json') ? path.slice(0, -'__data.json'.length).replace(/(.)\/$/, '$1') : path.endsWith('.data') ? path.slice(0, -'.data'.length) : path)

const KIND_LABEL: Record<Exclude<Kind, 'internal'>, string> = { page: 'Pages', api: 'API', data: 'Data' }
const SHOWN = 40

/**
 * Where the deployment runs in the install's AWS account, for looking into a problem there: its
 * Lambda function and this deployment's version in each region. Kept behind an icon: the pages
 * otherwise speak of functions, not of AWS.
 */
function WhereItRuns({ d }: { d: Deployment }) {
  const name = `forkrail-app-${d.project}`
  const versions = Object.entries(d.versions)
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="text-subtle hover:text-foreground" aria-label="Where it runs in AWS" title="Where it runs in AWS">
          <Cloud />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0 text-sm">
        <div className="border-b px-4 py-3">
          <p className="text-xs text-muted-foreground">Lambda function in your AWS account</p>
          <Copyable text={name} className="mt-1 max-w-full text-foreground" />
        </div>
        {versions.length ? (
          <ul className="divide-y">
            {versions.map(([region, v]) => (
              <li key={region} className="flex items-center gap-3 px-4 py-2">
                <span className="font-mono text-xs">{region}</span>
                <span className="tnum text-xs text-muted-foreground">version {v}</span>
                <a
                  href={`https://${region}.console.aws.amazon.com/lambda/home?region=${region}#/functions/${name}/versions/${v}?tab=monitoring`}
                  target="_blank"
                  rel="noreferrer"
                  className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  Console
                  <ExternalLink className="size-3" />
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-3 text-xs text-muted-foreground">No version published.</p>
        )}
      </PopoverContent>
    </Popover>
  )
}

function FunctionsList({ d, rows }: { d: Deployment; rows: FnRow[] }) {
  const [kind, setKind] = useState<'all' | Exclude<Kind, 'internal'>>('all')
  const [all, setAll] = useState(false)
  const counts = { page: 0, api: 0, data: 0 }
  for (const r of rows) if (r.kind !== 'internal') counts[r.kind]++
  const kinds = (Object.keys(KIND_LABEL) as Exclude<Kind, 'internal'>[]).filter((k) => counts[k] > 0)
  const chosen = kind === 'all' ? rows : rows.filter((r) => r.kind === kind)
  const shown = all ? chosen : chosen.slice(0, SHOWN)
  const regions = Object.keys(d.versions)
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3">
        {kinds.length > 1 ? (
          <Segmented
            label="Which functions"
            value={kind}
            onChange={setKind}
            options={[{ value: 'all' as const, label: 'All', count: rows.length }, ...kinds.map((k) => ({ value: k, label: KIND_LABEL[k], count: counts[k] }))]}
          />
        ) : (
          <span className="text-sm text-muted-foreground">{plural(rows.length, 'path')}</span>
        )}
        {rows.length > 1 && <span className="text-xs text-muted-foreground">Each keeps its own time limit</span>}
      </div>
      <ul className="border-t">
        {shown.map((r) => (
          <li key={r.path} className="flex items-center gap-3 border-b px-5 py-2 last:border-b-0 hover:bg-muted/40">
            <span className="flex min-w-0 flex-1 items-center gap-2">
              <span className="truncate font-mono text-[13px] text-foreground" title={r.path}>
                {r.path}
              </span>
              {r.kind === 'data' && <Tag className="h-5 px-1.5 text-2xs" title="The page's data, asked for when a visitor moves to the page">data</Tag>}
              {r.kind === 'internal' &&
                (rows.length === 1 ? (
                  <Tag className="h-5 px-1.5 text-2xs" title="The app's one server: every request its files don't answer">every path</Tag>
                ) : (
                  <Tag className="h-5 px-1.5 text-2xs" title="No path of its own: the deployment's routes send requests to it">shared</Tag>
                ))}
              {r.note && <span className="hidden truncate font-mono text-xs text-subtle sm:inline">{r.note}</span>}
            </span>
            <span className="hidden w-24 shrink-0 text-right text-xs text-muted-foreground sm:block">{runtimeWords(r.runtime)}</span>
            <span className="tnum w-14 shrink-0 text-right text-xs text-muted-foreground" title={`Stopped after ${r.maxDurationS} s`}>
              ≤{r.maxDurationS}s
            </span>
            {regions.length > 0 && (
              <span className="hidden shrink-0 gap-1 md:flex">
                {regions.map((x) => (
                  <Chip key={x}>{x}</Chip>
                ))}
              </span>
            )}
          </li>
        ))}
      </ul>
      {chosen.length > SHOWN && (
        <div className="border-t px-5 py-2.5">
          <Button variant="ghost" size="sm" onClick={() => setAll((x) => !x)}>
            {all ? 'Show fewer' : `Show all ${chosen.length.toLocaleString('en-US')}`}
          </Button>
        </div>
      )}
    </div>
  )
}

/** The path a function file in api/ answers at: its name without the extension, an index file its folder. */
function functionPath(file: string) {
  const stem = file.replace(/\.[^/.]+$/, '')
  return '/' + (stem.endsWith('/index') ? stem.slice(0, -'/index'.length) : stem)
}

/** `nodejs24.x` as Node.js 24; Edge functions run on Node.js too. */
function runtimeWords(runtime: string) {
  if (runtime === 'edge') return 'Edge (Node.js)'
  return runtime.startsWith('nodejs') || runtime.startsWith('python') || runtime.startsWith('provided') ? runtimeLabel(runtime) : runtime
}

/* ── static files ────────────────────────────────────────────── */

type FileKind = 'html' | 'js' | 'css' | 'image' | 'font' | 'other'
const FILE_KINDS: { value: FileKind; label: string }[] = [
  { value: 'html', label: 'HTML' },
  { value: 'js', label: 'JS' },
  { value: 'css', label: 'CSS' },
  { value: 'image', label: 'Images' },
  { value: 'font', label: 'Fonts' },
  { value: 'other', label: 'Other' },
]

function fileKind(type: string, path: string): FileKind {
  const t = type.toLowerCase()
  if (t.startsWith('text/html')) return 'html'
  if (t.includes('javascript') || /\.m?js$/.test(path)) return 'js'
  if (t.startsWith('text/css')) return 'css'
  if (t.startsWith('image/')) return 'image'
  if (t.startsWith('font/') || /\.(woff2?|ttf|otf)$/.test(path)) return 'font'
  return 'other'
}

function StaticAssetsList({ d }: { d: Deployment }) {
  const list = useQuery(q.staticAssets(d.project, d.id))
  const [kind, setKind] = useState<'all' | FileKind>('all')
  const [all, setAll] = useState(false)
  if (list.isPending) {
    return (
      <p className="flex items-center gap-2 px-5 py-6 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Reading the deployment's files…
      </p>
    )
  }
  if (list.isError) return <p className="px-5 py-6 text-sm text-error">{list.error.message}</p>
  if (!list.data) return <p className="px-5 py-6 text-sm text-muted-foreground">The list of files isn't kept for this deployment.</p>
  const files = list.data.list.map((f) => ({ ...f, kind: fileKind(f.type, f.path) }))
  const counts = new Map<FileKind, number>()
  for (const f of files) counts.set(f.kind, (counts.get(f.kind) ?? 0) + 1)
  const chosen = kind === 'all' ? files : files.filter((f) => f.kind === kind)
  const shown = all ? chosen : chosen.slice(0, SHOWN)
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3">
        <Segmented
          label="Which files"
          value={kind}
          onChange={setKind}
          className="max-w-full overflow-x-auto"
          options={[{ value: 'all' as const, label: 'All', count: list.data.files }, ...FILE_KINDS.filter((k) => counts.get(k.value)).map((k) => ({ ...k, count: counts.get(k.value) }))]}
        />
        <span className="text-xs text-muted-foreground">Served by the routers, never by the function</span>
      </div>
      <ul className="border-t">
        {shown.map((f) => (
          <li key={f.path} className="flex items-center gap-3 border-b px-5 py-2 last:border-b-0 hover:bg-muted/40">
            <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-foreground" title={f.path}>
              {f.path}
            </span>
            <span className="tnum shrink-0 text-xs text-muted-foreground">{bytes(f.size)}</span>
          </li>
        ))}
      </ul>
      {(chosen.length > SHOWN || list.data.files > files.length) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-2.5">
          {chosen.length > SHOWN ? (
            <Button variant="ghost" size="sm" onClick={() => setAll((x) => !x)}>
              {all ? 'Show fewer' : `Show all ${chosen.length.toLocaleString('en-US')}`}
            </Button>
          ) : (
            <span />
          )}
          {list.data.files > files.length && <span className="text-xs text-muted-foreground">The first {files.length.toLocaleString('en-US')} by path</span>}
        </div>
      )}
    </div>
  )
}

/* ── prerendered pages, middleware, cron jobs ────────────────── */

function Prerendered({ list }: { list: DeploymentOutline['prerenders'] }) {
  return (
    <div>
      <p className="px-5 pt-3 pb-2 text-xs text-muted-foreground">Kept by the routers and served at once; made again in the background once stale.</p>
      <ul className="border-t">
        {list.map((p) => (
          <li key={p.path} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-5 py-2 last:border-b-0">
            <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-foreground" title={p.path}>
              {p.path}
            </span>
            <span className="text-xs text-muted-foreground">{queryWords(p.allowQuery)}</span>
            <span className="w-36 shrink-0 text-right text-xs text-foreground">{p.expirationS != null ? `Fresh for ${freshFor(p.expirationS)}` : 'Until revalidated'}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Middleware({ list }: { list: DeploymentOutline['middleware'] }) {
  return (
    <ul>
      {list.map((m) => (
        <li key={m.function} className="flex flex-col gap-2 border-b px-5 py-3 last:border-b-0 md:flex-row md:items-start md:justify-between md:gap-6">
          <div className="min-w-0">
            <p className="font-mono text-[13px] text-foreground">{m.entry ?? m.function}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {m.entry ? "The project's own" : "The framework's"} · {m.edge ? 'written for Edge, run on Node.js' : 'Node.js'}
            </p>
          </div>
          <div className="flex min-w-0 flex-wrap gap-1.5 md:max-w-[55%] md:justify-end">{m.matcher ? m.matcher.map((x) => <Chip key={x}>{x}</Chip>) : <Tag>Every path</Tag>}</div>
        </li>
      ))}
    </ul>
  )
}

function Crons({ list }: { list: DeploymentSchedule[] }) {
  return (
    <ul>
      {list.map((s) => (
        <li key={s.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-5 py-2.5 last:border-b-0">
          <span className="flex min-w-0 flex-1 items-center gap-2">
            {s.method !== 'GET' && <Tag className="h-5 px-1.5 text-2xs">{s.method}</Tag>}
            <span className="truncate font-mono text-[13px] text-foreground">{s.path}</span>
            {s.name && <span className="truncate text-xs text-muted-foreground">{s.name}</span>}
          </span>
          <span className="text-xs text-foreground">
            {cronWords(s.expression)}
            {/* A time of day is in the schedule's zone; an interval is the same in any. */}
            {/ at |^\d/.test(cronWords(s.expression)) ? (s.timezone && s.timezone !== 'UTC' ? ` (${s.timezone})` : ' UTC') : ''}
          </span>
          <code className="w-28 shrink-0 text-right font-mono text-xs text-muted-foreground">{s.expression}</code>
        </li>
      ))}
    </ul>
  )
}

/** The common shapes of a cron expression in words; anything else as written. */
export function cronWords(expression: string) {
  const f = expression.trim().split(/\s+/)
  if (f.length !== 5) return expression
  const [min, hour, dom, mon, dow] = f
  const num = (x: string) => /^\d+$/.test(x)
  const at = () => `${hour.padStart(2, '0')}:${min.padStart(2, '0')}`
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  if (dom !== '*' || mon !== '*') return expression
  if (min === '*' && hour === '*' && dow === '*') return 'Every minute'
  const every = /^\*\/(\d+)$/.exec(min)
  if (every && hour === '*' && dow === '*') return `Every ${every[1]} minutes`
  if (num(min) && hour === '*' && dow === '*') return min === '0' ? 'Every hour' : `Every hour at minute ${min}`
  if (num(min) && num(hour)) {
    if (dow === '*') return `Every day at ${at()}`
    if (dow === '1-5') return `Weekdays at ${at()}`
    if (num(dow) && +dow <= 7) return `${DAYS[+dow % 7]}s at ${at()}`
  }
  return expression
}

/* ── small parts ─────────────────────────────────────────────── */

function Chip({ children }: { children: ReactNode }) {
  return <span className="inline-flex h-6 items-center rounded-md bg-muted px-2 font-mono text-2xs text-foreground">{children}</span>
}

const plural = (n: number, one: string) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`

const format = (mime: string) => ({ 'image/avif': 'AVIF', 'image/webp': 'WebP', 'image/png': 'PNG', 'image/jpeg': 'JPEG' })[mime] ?? mime

/** 60 → "60 s", 3600 → "1 hour", 86400 → "1 day". */
function freshFor(s: number) {
  const unit = (n: number, u: string) => `${n} ${u}${n === 1 ? '' : 's'}`
  if (s >= 86_400 && s % 86_400 === 0) return unit(s / 86_400, 'day')
  if (s >= 3_600 && s % 3_600 === 0) return unit(s / 3_600, 'hour')
  if (s >= 60 && s % 60 === 0) return unit(s / 60, 'minute')
  return `${s} s`
}

/** Which query parameters make pages apart. */
function queryWords(allow: string[] | null) {
  if (allow === null) return 'A page for every query'
  const own = allow.filter((k) => !k.startsWith('__') && !k.startsWith('x_'))
  if (!own.length) return 'One page whatever the query'
  return `A page per ${own.map((k) => `?${k}`).join(', ')}`
}
