/*
 * A project's bulk redirects: a list of source → destination, up to a million,
 * looked up by exact path before anything else the project does. Added one at
 * a time or imported from a file (CSV, JSON or JSONL); every change is staged
 * until it's published (staged.tsx).
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { keepPreviousData, useInfiniteQuery, useSuspenseQuery } from '@tanstack/react-query'
import { useHydrated } from '@tanstack/react-router'
import { ArrowRight, CornerDownRight, Download, Ellipsis, FileUp, Loader2, Plus, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { askRouting, q } from '#/lib/api'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'
import { type BulkRedirect, type RedirectTest, REDIRECT_STATUSES, STATUS_LABEL, type Staged } from '#/lib/routing'
import { bytes } from '#/lib/format'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '#/components/ui/field'
import { Input } from '#/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupInput } from '#/components/ui/input-group'
import { Label } from '#/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/components/ui/select'
import { Switch } from '#/components/ui/switch'
import { Bone } from './skeletons'
import { LoadMore, Tag } from './common'
import { TabHeader } from './routing-section'
import { ConfirmDialog, HistoryPanel, StagedBar, TestBox, VersionSwitch, type View, counted, failed, useRoutingChange, viewParam } from './staged'

/** What one call carries; a bigger file goes through the CLI. */
const MAX_FILE = 5 * 1024 * 1024

export const REDIRECTS_DESCRIPTION = 'Send old addresses to new ones, up to a million of them, before anything else in the project runs. Changes are staged until you publish them.'

export function RedirectsView({ project }: { project: string }) {
  const { data: versions } = useSuspenseQuery(q.routingVersions(project, 'redirects'))
  const role = useRole()
  const may = changesProjects(role)
  const why = membersOnly(role, 'changing redirects')
  const [view, setView] = useState<View>(null)
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState<'add' | 'import' | null>(null)
  const [exporting, setExporting] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setQuery(text.trim()), 250)
    return () => clearTimeout(t)
  }, [text])

  const list = useInfiniteQuery({ ...q.redirects(project, viewParam(view), query), placeholderData: keepPreviousData })
  // The list streams behind the page, so the browser can have it before it hydrates what the
  // server drew without it: shown from hydration on.
  const hydrated = useHydrated()
  const data = hydrated ? list.data : undefined
  const first = data?.pages[0]
  const rows = useMemo(() => data?.pages.flatMap((p) => p.redirects) ?? [], [data])
  const total = first?.total ?? 0
  // Changes go to the staged version, else the live one: only that one's list offers them.
  const editable = !first || first.version == null || first.version === (first.staging ?? first.live)
  const empty = !versions.live && !versions.staging

  const download = async () => {
    setExporting(true)
    try {
      const r = await askRouting<{ csv?: string }>(project, 'redirects', { op: 'export', version: viewParam(view) })
      const blob = new Blob([r.csv ?? ''], { type: 'text/csv' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'redirects.csv'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) {
      failed("The redirects weren't exported", e)
    } finally {
      setExporting(false)
    }
  }

  return (
    <>
      <TabHeader
        description={REDIRECTS_DESCRIPTION}
        actions={
          <>
            <Button variant="outline" onClick={download} disabled={exporting || (!total && !query)}>
              {exporting ? <Loader2 className="animate-spin" /> : <Download />}
              Export CSV
            </Button>
            {may && (
              <>
                <Button variant="outline" onClick={() => setDialog('import')}>
                  <FileUp />
                  Import
                </Button>
                <Button onClick={() => setDialog('add')}>
                  <Plus />
                  Add redirect
                </Button>
              </>
            )}
          </>
        }
      />

      <StagedBar project={project} set="redirects" versions={versions} may={may} why={why} />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <InputGroup className="min-w-[220px] flex-1">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput value={text} onChange={(e) => setText(e.target.value)} placeholder="Search sources and destinations…" aria-label="Search redirects" />
          {hydrated && list.isFetching && !list.isFetchingNextPage && (
            <InputGroupAddon align="inline-end">
              <Loader2 className="animate-spin" />
            </InputGroupAddon>
          )}
        </InputGroup>
        <VersionSwitch set="redirects" versions={versions} view={view} onView={setView} />
      </div>

      {hydrated && list.isError ? (
        <div className="rounded-2xl border border-dashed border-input px-4 py-10 text-center text-sm text-error">{(list.error as Error).message}</div>
      ) : !data ? (
        <ListSkeleton />
      ) : empty && !rows.length ? (
        <EmptyRedirects may={may} why={why} onAdd={() => setDialog('add')} onImport={() => setDialog('import')} />
      ) : (
        <RedirectTable
          project={project}
          rows={rows}
          total={total}
          query={query}
          may={may && editable}
          readOnlyNote={editable ? null : view === 'live' ? 'Showing what is live. Changes are made to staging.' : 'Showing an older version. Restore it from History to make it live.'}
          onMore={() => list.fetchNextPage()}
          loadingMore={list.isFetchingNextPage}
        />
      )}

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-2">
        <RedirectTester project={project} view={view} />
        <HistoryPanel project={project} set="redirects" versions={versions} may={may} view={view} onView={setView} />
      </div>

      {dialog === 'add' && <RedirectDialog project={project} onClose={() => setDialog(null)} onSaved={() => setView(null)} />}
      {dialog === 'import' && <ImportDialog project={project} hasAny={!empty} onClose={() => setDialog(null)} onSaved={() => setView(null)} />}
    </>
  )
}

function ListSkeleton() {
  return (
    <div className="overflow-hidden rounded-2xl bg-card shadow-card" aria-busy="true" aria-label="Loading">
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b px-5 py-3.5 last:border-0">
          <Bone className={i % 2 ? 'w-1/4' : 'w-1/3'} />
          <Bone className={i % 2 ? 'w-1/3' : 'w-1/4'} />
          <Bone className="ml-auto w-12" />
        </div>
      ))}
    </div>
  )
}

function EmptyRedirects({ may, why, onAdd, onImport }: { may: boolean; why: string; onAdd: () => void; onImport: () => void }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-input px-6 py-12 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-signal-soft text-signal-ink">
        <CornerDownRight className="size-5" />
      </span>
      <p className="mt-4 text-base font-semibold">No redirects yet</p>
      <p className="mt-1.5 max-w-md text-sm text-muted-foreground">
        Moving a site, or retiring old addresses? Add redirects one at a time, or import a CSV, JSON or JSONL file with the columns{' '}
        <span className="font-mono text-xs">source</span>, <span className="font-mono text-xs">destination</span> and <span className="font-mono text-xs">statusCode</span>.
      </p>
      {may ? (
        <div className="mt-5 flex gap-2">
          <Button variant="outline" onClick={onImport}>
            <FileUp />
            Import a file
          </Button>
          <Button variant="outline" onClick={onAdd}>
            <Plus />
            Add redirect
          </Button>
        </div>
      ) : (
        <p className="mt-4 max-w-md text-xs text-muted-foreground">{why}</p>
      )}
    </div>
  )
}

function RedirectTable({
  project,
  rows,
  total,
  query,
  may,
  readOnlyNote,
  onMore,
  loadingMore,
}: {
  project: string
  rows: BulkRedirect[]
  total: number
  query: string
  may: boolean
  readOnlyNote: string | null
  onMore: () => void
  loadingMore: boolean
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [editing, setEditing] = useState<BulkRedirect | null>(null)
  const [removing, setRemoving] = useState<string[] | null>(null)
  const change = useRoutingChange(project, 'redirects')
  const all = rows.length > 0 && rows.every((r) => selected.has(r.source))
  const some = rows.some((r) => selected.has(r.source))
  const toggle = (source: string, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s)
      if (on) next.add(source)
      else next.delete(source)
      return next
    })

  return (
    <>
      {(readOnlyNote || (may && selected.size > 0)) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{readOnlyNote ?? `${selected.size} selected`}</span>
          {may && selected.size > 0 && (
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
                Clear
              </Button>
              <Button variant="outline" size="sm" className="text-error" onClick={() => setRemoving([...selected])}>
                <Trash2 />
                Remove {selected.size}
              </Button>
            </div>
          )}
        </div>
      )}
      <div className="scroll-thin overflow-x-auto rounded-2xl bg-card shadow-card">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              {may && (
                <th className="w-10 py-2.5 pl-5">
                  <Checkbox
                    checked={all ? true : some ? 'indeterminate' : false}
                    onCheckedChange={(on) => setSelected(on ? new Set(rows.map((r) => r.source)) : new Set())}
                    aria-label="Select all shown"
                  />
                </th>
              )}
              <th className={cn('py-2.5 pr-3 font-medium', may ? 'pl-2' : 'pl-5')}>Source</th>
              <th className="px-3 py-2.5 font-medium">Destination</th>
              <th className="px-3 py-2.5 font-medium">Status</th>
              <th className="px-3 py-2.5 font-medium">Matching</th>
              <th className="w-12 px-2 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.source}\u0000${r.caseSensitive ? 1 : 0}`} className={cn('border-b last:border-0 hover:bg-muted/60', selected.has(r.source) && 'bg-signal-soft/50')}>
                {may && (
                  <td className="py-2.5 pl-5">
                    <Checkbox checked={selected.has(r.source)} onCheckedChange={(on) => toggle(r.source, !!on)} aria-label={`Select ${r.source}`} />
                  </td>
                )}
                <td className={cn('max-w-[320px] py-2.5 pr-3', may ? 'pl-2' : 'pl-5')}>
                  <span className="block truncate font-mono text-xs" title={r.source}>
                    {r.source}
                  </span>
                </td>
                <td className="max-w-[360px] px-3 py-2.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <ArrowRight className="size-3.5 shrink-0 text-subtle" />
                    <span className="truncate font-mono text-xs" title={r.destination}>
                      {r.destination}
                    </span>
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <Tag tone={r.statusCode === 301 || r.statusCode === 308 ? 'signal' : 'plain'} title={STATUS_LABEL[r.statusCode]}>
                    <span className="tnum">{r.statusCode}</span>
                    {r.statusCode === 301 || r.statusCode === 308 ? 'Permanent' : 'Temporary'}
                  </Tag>
                </td>
                <td className="px-3 py-2.5 text-xs text-muted-foreground">
                  {[r.caseSensitive ? 'Case sensitive' : null, r.preserveQueryParams ? 'Keeps query' : null].filter(Boolean).join(' · ') || '—'}
                </td>
                <td className="px-2 py-2.5">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Actions for ${r.source}`}>
                        <Ellipsis />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      {may && <DropdownMenuItem onSelect={() => setEditing(r)}>Edit</DropdownMenuItem>}
                      <DropdownMenuItem onSelect={() => navigator.clipboard?.writeText(r.source)}>Copy source</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => navigator.clipboard?.writeText(r.destination)}>Copy destination</DropdownMenuItem>
                      {may && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onSelect={() => setRemoving([r.source])}>
                            Remove
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="px-4 py-12 text-center text-sm text-muted-foreground">{query ? `No redirect matches “${query}”.` : 'This version has no redirects.'}</p>}
      </div>
      {loadingMore ? (
        <div className="mt-4 flex justify-center">
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <LoadMore shown={rows.length} total={total} onMore={onMore} className="mt-4" />
      )}
      {editing && <RedirectDialog project={project} redirect={editing} onClose={() => setEditing(null)} />}
      {removing && (
        <ConfirmDialog
          title={removing.length === 1 ? 'Remove this redirect' : `Remove ${removing.length} redirects`}
          description={
            removing.length === 1 ? (
              <>
                <span className="font-mono text-xs">{removing[0]}</span> stops redirecting once the change is published.
              </>
            ) : (
              'They stop redirecting once the change is published.'
            )
          }
          label="Remove"
          busy="Removing…"
          destructive
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            const r = await change<Staged>({ op: 'remove', sources: removing }, removing.length === 1 ? "The redirect wasn't removed" : "The redirects weren't removed")
            if (!r) return false
            setSelected(new Set())
            toast.success(removing.length === 1 ? 'Redirect removed' : `${removing.length} redirects removed`, { description: 'Staged: publish it to apply.' })
          }}
        />
      )}
    </>
  )
}

function RedirectDialog({ project, redirect, onClose, onSaved }: { project: string; redirect?: BulkRedirect; onClose: () => void; onSaved?: () => void }) {
  const [source, setSource] = useState(redirect?.source ?? '')
  const [destination, setDestination] = useState(redirect?.destination ?? '')
  const [status, setStatus] = useState(String(redirect?.statusCode ?? 307))
  const [caseSensitive, setCaseSensitive] = useState(!!redirect?.caseSensitive)
  const [preserve, setPreserve] = useState(!!redirect?.preserveQueryParams)
  const change = useRoutingChange(project, 'redirects')
  const s = source.trim()
  const d = destination.trim()
  const problem = !s
    ? null
    : !(s.startsWith('/') || /^https?:\/\/[^/]/i.test(s))
      ? 'A source is a path starting with /, or a full URL to match one host.'
      : d && !(d.startsWith('/') || /^https?:\/\//i.test(d))
        ? 'A destination is a path starting with /, or an http(s) URL.'
        : /\s/.test(d)
          ? 'A destination has no spaces.'
          : null
  return (
    <ConfirmDialog
      title={redirect ? 'Edit redirect' : 'Add a redirect'}
      description={redirect ? 'The change is staged with the rest until it’s published.' : 'It’s staged with the rest until it’s published. A redirect with the same source is replaced.'}
      label={redirect ? 'Save' : 'Add redirect'}
      busy="Saving…"
      disabled={!s || !d || !!problem}
      onClose={onClose}
      onConfirm={async () => {
        const r = await change<Staged>(
          { op: 'add', redirects: [{ source: s, destination: d, statusCode: Number(status), caseSensitive, preserveQueryParams: preserve }] },
          "The redirect wasn't saved",
        )
        if (!r) return false
        onSaved?.()
        toast.success(redirect ? 'Redirect saved' : 'Redirect added', { description: 'Staged: publish it to apply.' })
      }}
    >
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="redirect-source">Source</FieldLabel>
          <Input
            id="redirect-source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder="/old-page"
            className="font-mono text-xs md:text-xs"
            readOnly={!!redirect}
            autoFocus={!redirect}
            spellCheck={false}
            aria-invalid={!!problem && !s.startsWith('/')}
          />
          <FieldDescription className="text-xs">
            {redirect ? 'To change the source, add a new redirect and remove this one.' : 'An exact path, or a full URL (https://shop.example.com/sale) to match one of the project’s domains only.'}
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="redirect-destination">Destination</FieldLabel>
          <Input
            id="redirect-destination"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            placeholder="/new-page or https://example.com/new"
            className="font-mono text-xs md:text-xs"
            autoFocus={!!redirect}
            spellCheck={false}
          />
        </Field>
        <Field>
          <FieldLabel>Status code</FieldLabel>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {REDIRECT_STATUSES.map((c) => (
                <SelectItem key={c} value={String(c)}>
                  {STATUS_LABEL[c]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <div className="grid gap-3 rounded-xl border bg-muted/40 p-3">
          <label className="flex items-start justify-between gap-4 text-sm">
            <span>
              <span className="font-medium">Case sensitive</span>
              <span className="block text-xs text-muted-foreground">/About and /about are different sources.</span>
            </span>
            <Switch checked={caseSensitive} onCheckedChange={setCaseSensitive} />
          </label>
          <label className="flex items-start justify-between gap-4 text-sm">
            <span>
              <span className="font-medium">Keep the query</span>
              <span className="block text-xs text-muted-foreground">The request’s ?query goes on to the destination.</span>
            </span>
            <Switch checked={preserve} onCheckedChange={setPreserve} />
          </label>
        </div>
        {problem && <p className="text-xs text-error">{problem}</p>}
      </FieldGroup>
    </ConfirmDialog>
  )
}

function ImportDialog({ project, hasAny, onClose, onSaved }: { project: string; hasAny: boolean; onClose: () => void; onSaved: () => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [replace, setReplace] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const change = useRoutingChange(project, 'redirects')
  const kind = file && /\.(csv|json|jsonl)$/i.test(file.name)
  const tooBig = !!file && file.size > MAX_FILE
  return (
    <ConfirmDialog
      title="Import redirects"
      description="A CSV, JSON or JSONL file. Its redirects are added to the list, replacing any with the same source, and staged until you publish them."
      label="Import"
      busy="Importing…"
      disabled={!file || !kind || tooBig}
      onClose={onClose}
      onConfirm={async () => {
        if (!file) return false
        const r = await change<Staged>({ op: 'import', name: file.name, text: await file.text(), replace }, `${file.name} wasn't imported`)
        if (!r) return false
        onSaved()
        toast.success(`Imported ${file.name}`, { description: `${counted('redirects', r.count ?? 0)} staged: publish them to apply.` })
      }}
    >
      <div className="grid gap-4">
        <button
          type="button"
          onClick={() => picker.current?.click()}
          className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-input bg-muted/40 px-4 py-7 text-center transition-colors hover:bg-muted/70"
        >
          <FileUp className="size-5 text-muted-foreground" />
          {file ? (
            <>
              <span className="font-mono text-xs font-semibold">{file.name}</span>
              <span className="text-xs text-muted-foreground">{bytes(file.size)} · choose another</span>
            </>
          ) : (
            <>
              <span className="text-sm font-medium">Choose a file…</span>
              <span className="text-xs text-muted-foreground">.csv, .json or .jsonl, up to {bytes(MAX_FILE)}</span>
            </>
          )}
        </button>
        <input
          ref={picker}
          type="file"
          accept=".csv,.json,.jsonl,text/csv,application/json"
          className="hidden"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null)
            e.target.value = ''
          }}
        />
        {file && !kind && <p className="text-xs text-error">Redirect files are .csv, .json or .jsonl.</p>}
        {tooBig && (
          <p className="text-xs text-error">
            That’s larger than one import here carries. From a terminal: <span className="font-mono">forkrail redirects import {file?.name}</span>
          </p>
        )}
        <div className="rounded-xl border bg-card p-3 text-xs text-muted-foreground">
          <p className="mb-1.5 font-medium text-foreground">Columns</p>
          <p>
            <span className="font-mono">source</span> and <span className="font-mono">destination</span>, then optionally <span className="font-mono">statusCode</span> (301, 302, 303, 307 or 308; 307 if
            left out), <span className="font-mono">permanent</span> (true for 308), <span className="font-mono">caseSensitive</span> and <span className="font-mono">preserveQueryParams</span>.
          </p>
          <pre className="mt-2 overflow-x-auto rounded-lg bg-muted/60 px-2.5 py-2 font-mono text-2xs leading-relaxed text-foreground">
            {'source,destination,statusCode\n/old-blog/hello,/blog/hello,308\n/sale,https://shop.example.com/,307'}
          </pre>
        </div>
        {hasAny && (
          <div className="flex items-start justify-between gap-4">
            <Label htmlFor="import-replace" className="flex-col items-start gap-0.5">
              <span>Replace every redirect</span>
              <span className="text-xs font-normal text-muted-foreground">The file becomes the whole list; redirects not in it are removed.</span>
            </Label>
            <Switch id="import-replace" checked={replace} onCheckedChange={setReplace} />
          </div>
        )}
      </div>
    </ConfirmDialog>
  )
}

function RedirectTester({ project, view }: { project: string; view: View }) {
  const [url, setUrl] = useState('')
  const [result, setResult] = useState<RedirectTest | null>(null)
  const [working, setWorking] = useState(false)
  const run = async () => {
    setWorking(true)
    try {
      const r = await askRouting<RedirectTest>(project, 'redirects', { op: 'test', url: url.trim(), version: viewParam(view) })
      setResult({ ...r, url: r.url || url.trim(), redirect: r.redirect ?? null })
    } catch (e) {
      failed("The URL wasn't tested", e)
    } finally {
      setWorking(false)
    }
  }
  const which = view === 'live' ? 'live redirects' : view && view !== 'staging' ? 'this version' : 'the list shown'
  return (
    <TestBox
      title="Test a URL"
      description={`What ${which} would answer. A path, or a full URL for redirects that name a host.`}
      result={
        result && (
          <div className="min-w-0 text-sm">
            {result.redirect ? (
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Tag tone="signal">
                  <span className="tnum">{result.redirect.status}</span>
                  Redirect
                </Tag>
                <span className="flex min-w-0 items-center gap-2">
                  <ArrowRight className="size-3.5 shrink-0 text-subtle" />
                  <span className="truncate font-mono text-xs" title={result.redirect.location}>
                    {result.redirect.location}
                  </span>
                </span>
              </div>
            ) : (
              <p className="text-muted-foreground">
                No redirect for <span className="font-mono text-xs text-foreground">{result.url}</span>. It goes on to the project’s routing rules and deployment.
              </p>
            )}
          </div>
        )
      }
    >
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (url.trim()) void run()
        }}
      >
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="/old-page?ref=mail" className="font-mono text-xs md:text-xs" aria-label="URL to test" spellCheck={false} />
        <Button type="submit" variant="outline" disabled={!url.trim() || working}>
          {working ? <Loader2 className="animate-spin" /> : null}
          Test
        </Button>
      </form>
    </TestBox>
  )
}
