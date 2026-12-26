/*
 * The routers' response cache, in two places. Observability → Cache shows what
 * it did with requests over time (the request log's `cache` column) and, for a
 * Next.js project, what the routers keep for a deployment: its pages, route
 * handlers' answers, data cache and `'use cache'` entries, each with its tags,
 * age and next revalidation. The project's Settings → Caches purges by tag, by
 * path or everything (the control function's `cache` action, as `forkrail
 * cache` does) and lists the latest purges.
 *
 * Anyone looks; purging is a member's (server/roles.ts), as the CLI's is.
 */

import { useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { keepPreviousData } from '@tanstack/react-query'
import { Eraser, Info, Loader2, Search } from 'lucide-react'
import { toast } from 'sonner'

import { askCache, q } from '#/lib/api'
import type { Deployment, Range } from '#/lib/data/types'
import {
  CACHE_KINDS,
  CACHE_RESULTS,
  CACHE_RESULT_WORDS,
  MAX_DEADLINE_S,
  MAX_PURGE_TAGS,
  type CacheEntry,
  type CacheKind,
  type CachePurge,
  pathProblem,
  pathTag,
  servedShare,
  spanWords,
  tagProblem,
  tagWords,
} from '#/lib/next'
import { ago, bytes, compact, dateTime, pct, until, useNow } from '#/lib/format'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { Input } from '#/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupInput } from '#/components/ui/input-group'
import { Label } from '#/components/ui/label'
import { Legend, StackedColumns } from './charts'
import { LoadMore, Meter, Panel, PanelHeader, Segmented, Tag } from './common'
import { SettingCard } from './settings'
import { ChartSkeleton, PanelSkeleton } from './skeletons'

const SERIES = CACHE_RESULTS.map((k) => ({ key: k, label: CACHE_RESULT_WORDS[k].label, color: CACHE_RESULT_WORDS[k].color }))

/** A tag or a path to purge, picked from what's kept (Observability → Cache) and carried in Settings → Caches' address. */
export type PurgePick = { mode: 'tag' | 'path'; value: string }

/** Settings → Caches: the purge form and the latest purges. `next`: production is a Next.js deployment. */
export function CacheSettings({ project, pick, next }: { project: string; pick: PurgePick | null; next: boolean }) {
  return (
    <>
      <PurgeCard project={project} pick={pick} next={next} />
      <Purges project={project} />
    </>
  )
}

/* ── what the cache did ──────────────────────────────────────── */

/** What the cache did over Observability's window, for a project or (without one) every project. */
export function CacheResults({ project, range }: { project?: string; range: Range }) {
  const { data, isFetching } = useQuery({ ...q.cacheSplit(project, range), placeholderData: keepPreviousData })
  const split = data?.split
  const share = split ? servedShare(split.totals) : null
  const all = split ? CACHE_RESULTS.reduce((n, k) => n + split.totals[k], 0) : 0
  return (
    <Panel className={cn('min-w-0 transition-opacity', isFetching && 'opacity-80')}>
      <PanelHeader
        title="What the cache did"
        description="Requests the cache had a say in, from the request log. Static files and redirects aren't counted."
      />
      {!split ? (
        <div className="p-5">
          <ChartSkeleton height={200} />
        </div>
      ) : !split.recorded ? (
        <p className="flex items-start gap-2.5 px-5 py-6 text-sm text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" />
          This install's request log doesn't record what the cache did yet. It does once its analytics store is updated.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-x-6 gap-y-4 px-5 pt-4 sm:grid-cols-3 lg:grid-cols-6">
            <div className="col-span-2 sm:col-span-1 lg:col-span-2">
              <p className="text-xs font-medium text-muted-foreground">Served from the cache</p>
              <p className="display mt-1.5 text-3xl leading-none">{share === null ? '—' : pct(share, 1)}</p>
              <p className="mt-1.5 text-xs text-muted-foreground">of {compact(all)} requests, no function run</p>
            </div>
            {(['HIT', 'STALE', 'REVALIDATED', 'MISS'] as const).map((k) => (
              <div key={k} className="min-w-0" title={CACHE_RESULT_WORDS[k].about}>
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <span className="size-2 rounded-[2px]" style={{ background: CACHE_RESULT_WORDS[k].color }} />
                  {CACHE_RESULT_WORDS[k].label}
                </p>
                <p className="tnum mt-1.5 text-xl leading-none font-medium">{compact(split.totals[k])}</p>
              </div>
            ))}
          </div>
          <div className="px-4 pt-4 pb-3">
            <StackedColumns points={split.series.map((s) => ({ t: s.t, values: CACHE_RESULTS.map((k) => s[k]) }))} series={SERIES} bucketMs={split.bucketMs} height={200} />
            <Legend series={SERIES} className="mt-3 px-1" />
          </div>
        </>
      )}
    </Panel>
  )
}

/* ── purging ─────────────────────────────────────────────────── */

type What = 'tag' | 'path' | 'everything'
type How = 'invalidate' | 'delete'
type Env = 'both' | 'production' | 'preview'

const split = (text: string) => [...new Set(text.split(/[,\n]/).map((t) => t.trim()).filter(Boolean))]

/** `brief`: in CDN → Caches, under its own Purge cache tab, with the shortest words. */
export function PurgeCard({ project, pick, next, brief }: { project: string; pick: PurgePick | null; next: boolean; brief?: boolean }) {
  const client = useQueryClient()
  const role = useRole()
  const may = changesProjects(role)
  // A tag or path picked from what's kept starts the form.
  const [what, setWhat] = useState<What>(pick?.mode ?? 'tag')
  const [how, setHow] = useState<How>('invalidate')
  const [env, setEnv] = useState<Env>('both')
  const [text, setText] = useState(pick?.value ?? '')
  const [deadline, setDeadline] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)

  const items = what === 'everything' ? [] : split(text)
  const problems = items.map((i) => (what === 'path' ? pathProblem(i) : tagProblem(i))).filter((p): p is string => !!p)
  const tags = what === 'path' ? items.map(pathTag) : items
  const deadlineS = deadline === '' ? null : Number(deadline)
  const deadlineOk = deadlineS === null || (Number.isInteger(deadlineS) && deadlineS >= 1 && deadlineS <= MAX_DEADLINE_S)
  const ready = may && deadlineOk && (what === 'everything' || (items.length > 0 && items.length <= MAX_PURGE_TAGS && problems.length === 0))
  const target = env === 'both' ? undefined : env
  const where = env === 'both' ? 'production and previews' : env === 'production' ? 'production' : 'previews'
  const named = what === 'everything' ? 'everything kept' : what === 'path' ? `${items.length === 1 ? 'path' : 'paths'} ${items.join(', ')}` : `${items.length === 1 ? 'tag' : 'tags'} ${items.join(', ')}`
  const summary =
    how === 'invalidate' || what === 'everything'
      ? `What was kept with ${named} for ${where} is served once more while it's made again in the background.`
      : `What was kept with ${named} for ${where} is made again while the next visitor waits${deadlineS ? `, after being served stale for ${spanWords(deadlineS)}` : ''}.`

  const run = async () => {
    setBusy(true)
    try {
      const r =
        what === 'everything'
          ? await askCache({ op: 'purge', project, target })
          : await askCache(how === 'invalidate' ? { op: 'invalidate', project, tags, target } : { op: 'delete', project, tags, target, ...(deadlineS ? { deadline_s: deadlineS } : {}) })
      client.setQueryData(q.cachePurges(project).queryKey, { ...r, now: Date.now() })
      void client.invalidateQueries({ queryKey: ['cache', project, 'store'] })
      toast.success(what === 'everything' ? 'Everything is invalidated' : how === 'invalidate' ? 'Invalidated' : 'Deleted', { description: 'Every router has it within a second.' })
      setConfirm(false)
      setText('')
    } catch (e) {
      toast.error('Nothing was purged', { description: (e as Error).message, duration: 15_000 })
    } finally {
      setBusy(false)
    }
  }

  const label = what === 'everything' ? 'Purge everything' : how === 'invalidate' ? 'Invalidate' : 'Delete'
  return (
    <SettingCard
      title="Purge cache"
      description={
        brief
          ? next
            ? 'By your tags (revalidateTag), by path (revalidatePath), or everything.'
            : 'By tag, by path, or everything.'
          : next
          ? "What the routers keep and serve again without running a function: pages, cached answers and Next.js's data cache. Purge it by your tags (revalidateTag's), by path (revalidatePath's), or everything."
          : 'What the routers keep and serve again without running a function. Purge it by the tags answers were kept with, by path, or everything.'
      }
      hint={may ? (ready ? summary : brief ? 'Applies everywhere within a few seconds.' : 'Every router applies a purge within a second.') : membersOnly(role, 'purging the cache')}
      action={
        <Button size="sm" variant={how === 'delete' && what !== 'everything' ? 'destructive' : 'default'} disabled={!ready} onClick={() => setConfirm(true)}>
          <Eraser />
          {label}
        </Button>
      }
    >
      <div className={cn('flex max-w-2xl flex-col', brief ? 'gap-3' : 'gap-4')}>
        <div className="flex flex-wrap gap-2">
          <Segmented className={brief ? 'h-8' : undefined} label="What to purge" value={what} onChange={setWhat} options={[{ value: 'tag', label: 'By tag' }, { value: 'path', label: 'By path' }, { value: 'everything', label: 'Everything' }]} />
          <Segmented className={brief ? 'h-8' : undefined} label="Which environment" value={env} onChange={setEnv} options={[{ value: 'both', label: 'Both' }, { value: 'production', label: 'Production' }, { value: 'preview', label: 'Preview' }]} />
        </div>
        {what !== 'everything' && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="purge-items">{what === 'tag' ? 'Tags' : 'Paths'}</Label>
            <Input
              id="purge-items"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={what === 'tag' ? 'products, product-123' : '/blog/hello, /collections/autumn'}
              spellCheck={false}
              autoComplete="off"
              className={cn('font-mono text-sm', brief && 'h-8')}
              aria-invalid={problems.length > 0 || items.length > MAX_PURGE_TAGS}
            />
            <p className={cn('text-xs', problems.length || items.length > MAX_PURGE_TAGS ? 'text-error' : 'text-muted-foreground')}>
              {problems[0] ??
                (items.length > MAX_PURGE_TAGS
                  ? `At most ${MAX_PURGE_TAGS} at once`
                  : what === 'tag'
                    ? 'Comma-separated, as the app tagged them. Case counts.'
                    : 'A page and everything made for it: its RSC payload and its data. Comma-separated.')}
            </p>
          </div>
        )}
        {what !== 'everything' && (
          <div className="flex flex-col gap-2">
            <Segmented
              label="How"
              value={how}
              onChange={setHow}
              className={cn('self-start', brief && 'h-8')}
              options={[
                { value: 'invalidate', label: 'Invalidate' },
                { value: 'delete', label: 'Delete' },
              ]}
            />
            <p className="text-xs text-muted-foreground">
              {how === 'invalidate' ? 'Served once more while it’s made again: no visitor waits. The usual choice.' : 'Made again while the visitor waits. Many paths at once can crowd the functions.'}
            </p>
            {how === 'delete' && (
              <div className="flex flex-wrap items-center gap-2">
                <Label htmlFor="purge-deadline" className="text-xs font-normal text-muted-foreground">
                  Serve stale first for
                </Label>
                <InputGroup className="w-40">
                  <InputGroupInput id="purge-deadline" inputMode="numeric" value={deadline} onChange={(e) => setDeadline(e.target.value.replace(/\D/g, '').slice(0, 8))} placeholder="0" aria-invalid={!deadlineOk} />
                  <InputGroupAddon align="inline-end">seconds</InputGroupAddon>
                </InputGroup>
              </div>
            )}
          </div>
        )}
      </div>
      <Dialog open={confirm} onOpenChange={(o) => !busy && setConfirm(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{what === 'everything' ? 'Purge everything?' : how === 'invalidate' ? 'Invalidate?' : 'Delete?'}</DialogTitle>
            <DialogDescription>{summary}</DialogDescription>
          </DialogHeader>
          {what !== 'everything' && (
            <div className="flex flex-wrap gap-1.5">
              {items.map((i) => (
                <span key={i} className="inline-flex h-6 items-center rounded-md bg-muted px-2 font-mono text-xs">
                  {i}
                </span>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant={how === 'delete' && what !== 'everything' ? 'destructive' : 'default'} onClick={run} disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              {label}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingCard>
  )
}

/** A purge in words, as `forkrail cache ls` says it. */
function purgeWords(p: CachePurge) {
  const all = p.tags.includes('*')
  if (all) return p.op === 'delete' ? 'Deleted everything' : 'Invalidated everything'
  const paths = p.tags.every((t) => t.startsWith('_N_T_'))
  return `${p.op === 'delete' ? 'Deleted' : 'Invalidated'} ${paths ? (p.tags.length === 1 ? 'path' : 'paths') : p.src_images ? 'source image' : p.tags.length === 1 ? 'tag' : 'tags'}`
}

export function Purges({ project, brief }: { project: string; brief?: boolean }) {
  const { data, isPending, isError, error } = useQuery(q.cachePurges(project))
  const now = useNow(data?.now ?? Date.now(), 30_000)
  const [all, setAll] = useState(false)
  const list = [...(data?.purges ?? [])].reverse()
  const shown = all ? list : list.slice(0, 6)
  return (
    <SettingCard title="Latest purges" description={brief ? 'From the app, the CLI and this page. The latest 50.' : 'Purges from the app (revalidateTag, invalidateByTag), the CLI and this page. The routing table keeps the latest 50.'}>
      {isPending ? (
        <PanelSkeleton rows={4} className="max-w-2xl shadow-none ring-1 ring-border" />
      ) : isError ? (
        <p className="text-sm text-error">{(error as Error).message}</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">None yet.</p>
      ) : (
        <div className="max-w-2xl overflow-hidden rounded-xl border">
          <ul className="divide-y">
            {shown.map((p) => (
              <li key={`${p.at_ms}:${p.tags.join(',')}`} className="flex flex-col gap-1 px-4 py-2.5">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <span className={cn('font-medium', p.op === 'delete' && 'text-warning')}>{purgeWords(p)}</span>
                  {!p.tags.includes('*') &&
                    p.tags.map((t) => (
                      <span key={t} className="inline-flex h-5 items-center rounded-md bg-muted px-1.5 font-mono text-2xs">
                        {tagWords(t)}
                      </span>
                    ))}
                </span>
                <span className="text-xs text-muted-foreground" title={dateTime(p.at_ms)}>
                  {ago(p.at_ms, now)} · {p.target ? (p.target === 'production' ? 'Production' : 'Preview') : 'Both environments'}
                  {p.deadline_s ? ` · stale for ${spanWords(p.deadline_s)} first` : ''}
                  {p.by ? ` · ${p.by}` : ''}
                </span>
              </li>
            ))}
          </ul>
          {!all && <LoadMore className="border-t py-3" shown={shown.length} total={list.length} onMore={() => setAll(true)} />}
        </div>
      )}
    </SettingCard>
  )
}

/* ── what's kept (Next.js) ───────────────────────────────────── */

const PAGE = 50

const KIND_TAG: Record<CacheKind, string> = { page: 'page', route: 'route handler', data: 'data', 'use-cache': "'use cache'", image: 'image' }

/** When an entry is made again, in words. */
function nextWords(e: CacheEntry, now: number): { text: string; tone?: 'warning' } {
  if (e.invalidated) return { text: 'Invalidated: made again on its next request', tone: 'warning' }
  if (e.staleAt === null) return { text: 'When revalidated' }
  if (e.staleAt <= now) return { text: 'Stale: made again on its next request', tone: 'warning' }
  return { text: `Stale ${until(e.staleAt, now)}` }
}

/** What the routers keep for a Next.js project's production or newest preview (Observability → Cache); a tag or path opens Settings → Caches to purge it. */
export function CacheStore({ project }: { project: string }) {
  const { data: proj } = useQuery(q.project(project))
  const production = proj?.deployments.find((d) => d.current)
  const preview = proj?.deployments.find((d) => d.target === 'preview' && d.status === 'ready')
  if (production?.framework !== 'Next.js') return null
  return <Store project={project} production={production} preview={preview} />
}

function Store({ project, production, preview }: { project: string; production?: Deployment; preview?: Deployment }) {
  const navigate = useNavigate()
  const onPick = (mode: 'tag' | 'path', value: string) =>
    void navigate({ to: '/projects/$project/settings', params: { project }, search: { section: 'caches', [mode]: value } })
  const [env, setEnv] = useState<'production' | 'preview'>('production')
  const deployment = env === 'production' ? production : preview
  const { data, isPending, isError, error } = useQuery({ ...q.cacheStore(project, deployment?.id ?? '-', env), enabled: !!deployment })
  const now = useNow(data?.now ?? Date.now(), 15_000)
  const [kind, setKind] = useState<'all' | CacheKind>('all')
  const [text, setText] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const store = data?.store
  const wanted = text.trim().toLowerCase()
  const entries = useMemo(
    () => (store?.entries ?? []).filter((e) => (kind === 'all' || e.kind === kind) && (!wanted || e.key.toLowerCase().includes(wanted) || e.tags.some((t) => t.toLowerCase().includes(wanted)))),
    [store, kind, wanted],
  )
  const total = store ? CACHE_KINDS.reduce((n, k) => n + store.totals[k.value].entries, 0) : 0
  const size = store ? CACHE_KINDS.reduce((n, k) => n + store.totals[k.value].bytes, 0) : 0

  return (
    <Panel className="min-w-0">
      <PanelHeader
        title="What's kept"
        description={deployment ? <>For {env === 'production' ? 'production' : 'the newest preview'}, <span className="font-mono">{deployment.id}</span>, and its environment's data cache</> : 'No ready deployment'}
        actions={<Segmented label="Which deployment" value={env} onChange={(v) => { setEnv(v); setLimit(PAGE) }} options={[{ value: 'production', label: 'Production' }, { value: 'preview', label: 'Preview', ...(preview ? {} : { title: 'No ready preview' }) }]} />}
      />
      {!deployment ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">{env === 'preview' ? 'No preview is ready.' : 'Nothing serves production yet.'}</p>
      ) : isPending ? (
        <PanelSkeleton rows={6} className="shadow-none" />
      ) : isError ? (
        <p className="px-5 py-6 text-sm text-error">{(error as Error).message}</p>
      ) : !store ? (
        <p className="flex items-start gap-2.5 px-5 py-6 text-sm text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" />
          The routers keep this deployment's pages on their own disks; this install doesn't list them here yet. Purging works all the same.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-x-6 gap-y-4 border-b px-5 py-4 md:grid-cols-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Entries</p>
              <p className="display mt-1.5 text-2xl leading-none">{compact(total)}</p>
              <p className="mt-1 text-xs text-muted-foreground">{bytes(size)} in all</p>
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Pages and answers</p>
              <p className="tnum mt-1.5 text-xl leading-none font-medium">{compact(store.totals.page.entries + store.totals.route.entries)}</p>
              <p className="mt-1 text-xs text-muted-foreground">this deployment's own</p>
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">'use cache'</p>
              <p className="tnum mt-1.5 text-xl leading-none font-medium">{compact(store.totals['use-cache'].entries)}</p>
              <p className="mt-1 text-xs text-muted-foreground">this deployment's own</p>
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">Data cache</p>
              <p className="tnum mt-1.5 text-xl leading-none font-medium">{bytes(store.totals.data.bytes)}</p>
              <Meter value={store.totals.data.bytes} max={store.dataLimitBytes} className="mt-2" />
              <p className="mt-1 text-xs text-muted-foreground">of {bytes(store.dataLimitBytes)}, kept across deployments</p>
            </div>
          </div>
          <div className="flex flex-col gap-3 px-5 pt-4 pb-3 lg:flex-row lg:items-center lg:justify-between">
            <InputGroup className="lg:max-w-72">
              <InputGroupAddon>
                <Search />
              </InputGroupAddon>
              <InputGroupInput value={text} onChange={(e) => { setText(e.target.value); setLimit(PAGE) }} placeholder="Find a path, key or tag" aria-label="Find an entry" />
            </InputGroup>
            <div className="scroll-thin -mx-1 max-w-full overflow-x-auto px-1">
              <Segmented
                label="Which entries"
                value={kind}
                onChange={(v) => { setKind(v); setLimit(PAGE) }}
                className="w-max"
                options={[{ value: 'all' as const, label: 'All', count: total }, ...CACHE_KINDS.filter((k) => store.totals[k.value].entries).map((k) => ({ value: k.value, label: k.label, count: store.totals[k.value].entries }))]}
              />
            </div>
          </div>
          {entries.length === 0 ? (
            <p className="border-t px-5 py-8 text-center text-sm text-muted-foreground">Nothing kept matches.</p>
          ) : (
            <ul className="border-t">
              {entries.slice(0, limit).map((e) => {
                const w = nextWords(e, now)
                return (
                  <li key={e.id} className="flex flex-col gap-1.5 border-b px-5 py-2.5 last:border-b-0 hover:bg-muted/40 md:flex-row md:items-center md:gap-4">
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-mono text-[13px]" title={e.key}>
                          {e.key}
                        </span>
                        <Tag className="h-5 px-1.5 text-2xs">{KIND_TAG[e.kind]}</Tag>
                        {e.fromBuild && <Tag className="h-5 px-1.5 text-2xs" title="Made at build, not made again since">build</Tag>}
                      </span>
                      {(e.tags.length > 0 || e.path) && (
                        <span className="flex flex-wrap items-center gap-1.5">
                          {e.path && (
                            <button type="button" onClick={() => onPick('path', e.path!)} className="inline-flex h-5 items-center rounded-md border border-dashed px-1.5 text-2xs text-muted-foreground hover:border-foreground/30 hover:text-foreground" title="Purge this path (Settings → Caches)">
                              purge path
                            </button>
                          )}
                          {e.tags.map((t) => (
                            <button key={t} type="button" onClick={() => onPick('tag', t)} className="inline-flex h-5 items-center rounded-md bg-muted px-1.5 font-mono text-2xs text-foreground hover:bg-signal-soft hover:text-signal-ink" title={`Purge tag ${t} (Settings → Caches)`}>
                              {t}
                            </button>
                          ))}
                        </span>
                      )}
                    </div>
                    <span className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-0.5 text-xs md:justify-end">
                      <span className="text-muted-foreground" title={dateTime(e.storedAt)}>
                        Made {ago(e.storedAt, now)}
                      </span>
                      <span className={cn('md:w-56 md:text-right', w.tone === 'warning' ? 'text-warning' : 'text-foreground')}>{w.text}</span>
                      <span className="tnum text-muted-foreground md:w-16 md:text-right">{bytes(e.bytes)}</span>
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
          <LoadMore className="border-t py-3" shown={Math.min(limit, entries.length)} total={entries.length} onMore={() => setLimit((l) => l + PAGE)} />
          {total > store.entries.length && <p className="border-t px-5 py-2.5 text-xs text-muted-foreground">The first {store.entries.length.toLocaleString('en-US')} of {total.toLocaleString('en-US')} by key; the counts above are of all of them.</p>}
        </>
      )}
    </Panel>
  )
}
