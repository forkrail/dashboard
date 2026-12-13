/*
 * A deployment's source, as its Source tab shows it: the project's own
 * folders and files, as they were on the machine that deployed it, never its
 * dependencies or build output. The tree comes first, by name only; a file's
 * text is fetched when it's opened. The control function reads them from the
 * copy the deploy kept (or, for an API deployed before that, from its package).
 * Files whose names say they hold secrets are never kept or shown.
 */

import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, ExternalLink, File, Folder, FolderOpen, Loader2 } from 'lucide-react'

import { q } from '#/lib/api'
import type { SourceListing } from '#/lib/data/types'
import { bytes } from '#/lib/format'
import { cn } from '#/lib/utils'

type Node = { name: string; path: string; size: number; files: number; children: Map<string, Node> | null }

function folder(name: string, path: string): Node {
  return { name, path, size: 0, files: 0, children: new Map() }
}

/** The files as a tree of folders. */
function build(listing: SourceListing): Node {
  const root = folder('', '')
  for (const f of listing.files) {
    const parts = f.path.split('/')
    let at = root
    at.files += 1
    for (const [i, part] of parts.entries()) {
      let next = at.children!.get(part)
      if (!next) {
        const path = parts.slice(0, i + 1).join('/')
        next = i === parts.length - 1 ? { name: part, path, size: 0, files: 0, children: null } : folder(part, path)
        at.children!.set(part, next)
      }
      next.size += f.size
      next.files += 1
      at = next
    }
  }
  return root
}

/** Folders first, then files, each by name, as a file manager lists them. */
function sorted(node: Node) {
  return [...node.children!.values()].sort((a, b) => Number(!a.children) - Number(!b.children) || a.name.localeCompare(b.name))
}

export function SourceView({ id, entry, git }: { id: string; entry: string; git?: { repo: string; sha: string; full_sha?: string } }) {
  const listing = useQuery(q.sourceList(id))
  const tree = useMemo(() => (listing.data ? build(listing.data) : null), [listing.data])
  const [chosen, setChosen] = useState<string | null>(null)
  // The file the runtime starts, until another is chosen: an API's entry is one of its own files.
  const shown = chosen ?? (listing.data?.files.some((f) => f.path === entry) ? entry : null)

  if (listing.isPending) {
    return (
      <p className="flex items-center gap-2 px-5 py-6 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Reading the deployment's source…
      </p>
    )
  }
  if (listing.isError || !tree) {
    return <p className="px-5 py-6 text-sm text-error">{listing.error?.message ?? "The deployment's source can't be read."}</p>
  }
  const commit = git ? `https://github.com/${git.repo}/tree/${git.full_sha ?? git.sha}` : null
  const commitLink = commit && (
    <a href={commit} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-medium hover:text-foreground hover:underline">
      Commit {git!.sha} on GitHub <ExternalLink className="size-3.5" />
    </a>
  )
  if (listing.data.origin === 'none') {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-6 text-sm text-muted-foreground">
        <p>This deployment was built before forkrail kept source code, and its package holds only the framework's build. Deployments from now on keep it.</p>
        {commitLink}
      </div>
    )
  }
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-2.5 text-xs text-muted-foreground">
        <span>
          {listing.data.files.length.toLocaleString()} files from the project's folder
          {listing.data.origin === 'package' && ', read from its package (deployed before forkrail kept source)'}
        </span>
        {commitLink}
      </div>
      <div className="grid lg:grid-cols-[minmax(220px,300px)_minmax(0,1fr)]">
        <div className="scroll-thin max-h-[600px] overflow-auto border-b py-2 lg:border-r lg:border-b-0" role="tree" aria-label="Files">
          {sorted(tree).map((n) => (
            <TreeNode key={n.name} node={n} depth={0} shown={shown} onPick={setChosen} />
          ))}
        </div>
        <div className="min-w-0">{shown ? <FileView id={id} path={shown} /> : <p className="px-5 py-6 text-sm text-muted-foreground">Choose a file.</p>}</div>
      </div>
    </div>
  )
}

function TreeNode({ node, depth, shown, onPick }: { node: Node; depth: number; shown: string | null; onPick: (path: string) => void }) {
  // Folders start closed, except the ones holding the file shown.
  const [open, setOpen] = useState(() => !!shown && shown.startsWith(`${node.path}/`))
  const pad = { paddingLeft: `${12 + depth * 14}px` }
  if (!node.children) {
    const active = shown === node.path
    return (
      <button
        type="button"
        role="treeitem"
        aria-selected={active}
        onClick={() => onPick(node.path)}
        style={pad}
        className={cn('flex w-full items-center gap-1.5 py-1 pr-3 text-left font-mono text-xs hover:bg-muted/60', active ? 'bg-muted text-foreground' : 'text-muted-foreground')}
      >
        <File className="size-3.5 shrink-0 text-subtle" />
        <span className="truncate">{node.name}</span>
      </button>
    )
  }
  return (
    <div role="group">
      <button
        type="button"
        role="treeitem"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={pad}
        className="flex w-full items-center gap-1.5 py-1 pr-3 text-left font-mono text-xs text-foreground hover:bg-muted/60"
      >
        <ChevronRight className={cn('size-3.5 shrink-0 text-subtle transition-transform', open && 'rotate-90')} />
        {open ? <FolderOpen className="size-3.5 shrink-0 text-subtle" /> : <Folder className="size-3.5 shrink-0 text-subtle" />}
        <span className="truncate">{node.name}</span>
        {!open && <span className="ml-auto shrink-0 font-sans text-2xs text-subtle">{node.files.toLocaleString()}</span>}
      </button>
      {open && sorted(node).map((n) => <TreeNode key={n.name} node={n} depth={depth + 1} shown={shown} onPick={onPick} />)}
    </div>
  )
}

/** One file, fetched when it's opened and kept: a deployment's files never change. */
function FileView({ id, path }: { id: string; path: string }) {
  const file = useQuery(q.sourceFile(id, path))
  const lines = useMemo(() => file.data?.text?.split('\n') ?? [], [file.data?.text])
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-3 border-b px-5 py-2.5">
        <span className="truncate font-mono text-xs">{path}</span>
        {file.data && <span className="tnum shrink-0 text-xs text-muted-foreground">{bytes(file.data.size)}</span>}
      </div>
      {file.isPending ? (
        <p className="flex items-center gap-2 px-5 py-6 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Opening…
        </p>
      ) : file.isError ? (
        <p className="px-5 py-6 text-sm text-error">{file.error.message}</p>
      ) : 'demoHidden' in file.data ? (
        // server/demo.ts: a file's text could name anything, so demo values leave it out.
        <p className="px-5 py-6 text-sm text-muted-foreground">Not shown in demo mode.</p>
      ) : file.data.withheld ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">Not shown: its name says it may hold secrets (keys, certificates, credentials).</p>
      ) : file.data.binary || file.data.text === null ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">A binary file, {bytes(file.data.size)}.</p>
      ) : (
        <>
          <div className="scroll-thin max-h-[560px] overflow-auto bg-code py-3 font-mono text-xs leading-[1.7]">
            <table className="border-collapse">
              <tbody>
                {lines.map((l, i) => (
                  <tr key={i} className="align-top">
                    <td className="tnum w-12 pr-4 pl-4 text-right text-subtle select-none">{i + 1}</td>
                    <td className="pr-6 whitespace-pre">{l || ' '}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {file.data.truncated && <p className="border-t px-5 py-2 text-xs text-muted-foreground">The first 1 MB of {bytes(file.data.size)}.</p>}
        </>
      )}
    </div>
  )
}
