/*
 * A project's root directory, as the import form and a project's settings ask
 * for it: typed, or chosen among the repository's folders, where a folder with
 * an app in it shows what the app is made with (server/live.ts, `gitFolders`).
 */

import { useState } from 'react'
import { useQuery } from '#/lib/react-query'
import { ChevronRight, Folder, FolderOpen } from 'lucide-react'

import { FrameworkMark, GithubMark, hasMark } from '#/components/logos'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '#/components/ui/input-group'
import { RadioGroup, RadioGroupItem } from '#/components/ui/radio-group'
import { Skeleton } from '#/components/ui/skeleton'
import { q } from '#/lib/api'
import type { GitFolders } from '#/lib/data/types'
import { frameworkOf } from '#/lib/frameworks'
import { cleanFolder, folderTree, foldersAbove } from '#/lib/git'
import { cn } from '#/lib/utils'

/** The field: a path to type, and "Browse" for the repository's folders. Without a `repo` it's only the path. */
export function RootDirectoryInput({
  id,
  value,
  onChange,
  repo,
  branch,
  disabled,
  placeholder = 'apps/web',
  className,
}: {
  id?: string
  value: string
  onChange: (folder: string) => void
  repo?: string
  branch: string
  disabled?: boolean
  placeholder?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <InputGroup className={className}>
      <InputGroupAddon>./</InputGroupAddon>
      <InputGroupInput id={id} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} placeholder={placeholder} className="font-mono text-xs" aria-label="Root directory" autoComplete="off" spellCheck={false} />
      {repo && (
        <InputGroupAddon align="inline-end">
          <InputGroupButton onClick={() => setOpen(true)} disabled={disabled}>
            Browse
          </InputGroupButton>
        </InputGroupAddon>
      )}
      {repo && (
        <Dialog open={open} onOpenChange={setOpen}>
          {/* Mounted when opened, so it starts from the folder in the field each time. */}
          <DialogContent className="sm:max-w-lg">
            <Picker
              repo={repo}
              branch={branch}
              value={cleanFolder(value)}
              onCancel={() => setOpen(false)}
              onChoose={(folder) => {
                onChange(folder)
                setOpen(false)
              }}
            />
          </DialogContent>
        </Dialog>
      )}
    </InputGroup>
  )
}

function Picker({ repo, branch, value, onCancel, onChoose }: { repo: string; branch: string; value: string; onCancel: () => void; onChoose: (folder: string) => void }) {
  const { data, isPending, error, refetch, isFetching } = useQuery(q.gitFolders(repo, branch))
  const [picked, setPicked] = useState<string | null>(null)
  // The folder in the field, or the top when there's no such folder.
  const chosen = picked ?? (data?.folders.includes(value) ? value : '')
  return (
    <>
      <DialogHeader>
        <DialogTitle>Root directory</DialogTitle>
        <DialogDescription>Choose the folder with the app to deploy. For a monorepo, make one project for each app.</DialogDescription>
      </DialogHeader>
      <div className="min-w-0">
        <p className="mb-2 flex min-w-0 items-center gap-2 text-sm">
          <GithubMark className="size-4 shrink-0" />
          <span className="truncate font-medium">{repo}</span>
        </p>
        {error ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-error/30 bg-error-soft px-4 py-3 text-sm">
            <p className="min-w-0">The folders couldn't be listed: {(error as Error).message}</p>
            <Button size="sm" variant="outline" onClick={() => void refetch()} disabled={isFetching}>
              Try again
            </Button>
          </div>
        ) : isPending ? (
          <div className="flex flex-col gap-3 rounded-xl border p-4" aria-label="Loading folders">
            {[40, 56, 48, 64].map((width) => (
              <Skeleton key={width} className="h-4" style={{ width: `${width}%` }} />
            ))}
          </div>
        ) : (
          <>
            <FolderTree found={data} repo={repo} chosen={chosen} onChoose={setPicked} />
            {!data.complete && <p className="mt-2 text-xs text-muted-foreground">Some folders aren't listed. Type the path instead if yours is missing.</p>}
          </>
        )}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" onClick={() => onChoose(chosen)} disabled={!data}>
          Continue
        </Button>
      </DialogFooter>
    </>
  )
}

/** So many apps at most are each shown when the picker opens, not only the chosen one. */
const APPS_SHOWN = 10

/** The repository's folders, those with the chosen one and the apps in them opened. Up and down move the choice, right and left open and close it. */
function FolderTree({ found, repo, chosen, onChoose }: { found: GitFolders; repo: string; chosen: string; onChoose: (folder: string) => void }) {
  const [opened, setOpened] = useState(() => new Set(['', ...[chosen, ...(found.apps.length <= APPS_SHOWN ? found.apps.map((a) => a.folder) : [])].flatMap(foldersAbove)]))
  const tree = folderTree(found.folders)
  const apps = new Map(found.apps.map((a) => [a.folder, a]))
  const open = (folder: string, yes: boolean) =>
    setOpened((now) => {
      const next = new Set(now)
      if (yes) next.add(folder)
      else next.delete(folder)
      return next
    })

  const row = (folder: string, depth: number): React.ReactNode => {
    const inside = tree.get(folder) ?? []
    const isOpen = opened.has(folder)
    const app = apps.get(folder)
    const mark = app && frameworkOf(app.name)
    const name = folder.slice(folder.lastIndexOf('/') + 1) || `${repo.split('/')[1]} (top folder)`
    const Icon = isOpen && inside.length ? FolderOpen : Folder
    return (
      <div key={folder}>
        <div className={cn('flex items-center gap-1 rounded-lg pr-3 transition-colors hover:bg-muted/60', chosen === folder && 'bg-muted')} style={{ paddingLeft: 4 + depth * 20 }}>
          {inside.length ? (
            // Not a stop for the keyboard, which opens a folder with the right arrow.
            <button type="button" tabIndex={-1} onClick={() => open(folder, !isOpen)} aria-label={`${isOpen ? 'Close' : 'Open'} ${name}`} className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:text-foreground">
              <ChevronRight className={cn('size-4 transition-transform', isOpen && 'rotate-90')} />
            </button>
          ) : (
            <span aria-hidden className="size-7 shrink-0" />
          )}
          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 py-2 text-sm">
            {/* A click on a folder shows what's in it, too. */}
            <RadioGroupItem value={folder || TOP} onClick={() => open(folder, true)} />
            <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{name}</span>
            {app && (
              <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                {app.name}
                {mark && hasMark(mark) && <FrameworkMark framework={mark} className="size-4" />}
              </span>
            )}
          </label>
        </div>
        {isOpen && inside.map((f) => row(f, depth + 1))}
      </div>
    )
  }

  return (
    <RadioGroup
      value={chosen || TOP}
      onValueChange={(v) => onChoose(v === TOP ? '' : v)}
      orientation="vertical"
      aria-label="Folders"
      className="scroll-thin block max-h-[min(24rem,50vh)] overflow-y-auto rounded-xl border p-1.5"
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') open(chosen, true)
        else if (e.key === 'ArrowLeft') open(chosen, false)
        else return
        e.preventDefault()
      }}
    >
      {row('', 0)}
    </RadioGroup>
  )
}

/** The top folder's value: a radio's can't be empty, and no folder is called this. */
const TOP = './'
