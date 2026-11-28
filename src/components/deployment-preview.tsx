import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, ImageOff } from 'lucide-react'

import type { PagePreview } from '#/lib/data/types'
import { ago, bytes, ms } from '#/lib/format'
import { Button } from '#/components/ui/button'
import { Copyable } from './common'
import { Bone } from './skeletons'
import { Dot, statusTone } from './status'

/**
 * The box a preview sits in, beside a deployment's details (below them on a phone): one fixed
 * height whether it's loading or shown, so the page doesn't move when the picture arrives.
 */
export const PREVIEW_FRAME = 'h-[320px] border-t sm:h-[400px] lg:h-[420px] lg:border-t-0 lg:border-l'

/** A preview on its way: its address and answer lines, then the picture's place. */
export function PreviewSkeleton() {
  return (
    <div className="flex h-full min-h-0 flex-col" aria-busy="true" aria-label="Loading the preview">
      <div className="flex h-[53px] shrink-0 items-center gap-2 border-b px-4">
        <Bone className="h-5 w-10" />
        <Bone className="w-2/3" />
      </div>
      <div className="flex h-[33px] shrink-0 items-center gap-4 border-b px-4">
        <Bone className="h-3 w-10" />
        <Bone className="h-3 w-12 opacity-60" />
        <Bone className="h-3 w-12 opacity-60" />
      </div>
      <div className="min-h-0 flex-1 animate-pulse bg-muted" />
    </div>
  )
}

/**
 * What a deployment shows at its address, looked at once when its page was
 * first opened and kept (server/page-preview.ts): a picture of a page, the
 * answer of an API. Production's is opened at the project's own address.
 */
export function DeploymentPreview({ project, preview, now }: { project: string; preview: PagePreview; now: number }) {
  const u = new URL(preview.url)
  const shown = `${u.host}${u.pathname === '/' ? '' : u.pathname}`
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-[53px] shrink-0 items-center gap-2 border-b px-4">
        <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-2xs font-medium">GET</span>
        <Copyable text={preview.url} display={shown} className="min-w-0 flex-1 text-foreground" />
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground" asChild>
          <a href={preview.url} target="_blank" rel="noreferrer" aria-label="Open in a new tab">
            <ArrowUpRight />
          </a>
        </Button>
      </div>
      <div className="tnum flex min-h-[33px] shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b px-4 py-1.5 text-xs text-muted-foreground">
        {preview.status ? (
          <span className="flex items-center gap-1.5 font-medium text-foreground">
            <Dot className={statusTone(preview.status)} />
            {preview.status}
          </span>
        ) : (
          <span className="flex items-center gap-1.5 font-medium text-error">
            <Dot className="text-error" />
            No answer
          </span>
        )}
        <span>{ms(preview.ms)}</span>
        {preview.bytes > 0 && <span>{bytes(preview.bytes)}</span>}
        {preview.contentType && <span className="hidden truncate sm:inline">{preview.contentType}</span>}
        <span className="ml-auto" title="Looked at once, the first time this deployment's page was opened">
          {ago(preview.at, now)}
        </span>
      </div>
      <div className="scroll-thin relative min-h-0 flex-1 overflow-auto bg-code">
        {preview.image ? (
          <a href={preview.url} target="_blank" rel="noreferrer" className="block" aria-label={`Open ${shown}`}>
            <Shot project={project} id={preview.deployment} alt={preview.title ? `${preview.title}, as it opens` : `${shown}, as it opens`} />
          </a>
        ) : preview.body ? (
          <pre className="px-4 py-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all">
            {preview.contentType.includes('json') ? <Json text={preview.body} /> : <code>{preview.body}</code>}
            {preview.truncated && <span className="block pt-2 text-subtle">Cut at 64 KB.</span>}
          </pre>
        ) : (
          <div className="flex h-full min-h-[200px] flex-col items-center justify-center gap-2 px-6 py-8 text-center">
            <ImageOff className="size-5 text-subtle" />
            <p className="max-w-sm text-sm text-muted-foreground">{preview.error ?? 'It answered with nothing to show.'}</p>
          </div>
        )}
      </div>
      {preview.note && <p className="border-t px-4 py-2 text-xs text-muted-foreground">{preview.note}</p>}
    </div>
  )
}

/**
 * The kept screenshot. Read with fetch and shown from memory, as project logos
 * are: in development Vite answers an <img>'s own request itself. A deployment's
 * picture never changes, so it's kept for the page's life.
 */
function Shot({ project, id, alt }: { project: string; id: string; alt: string }) {
  const { data, isError } = useQuery({
    queryKey: ['preview-image', project, id],
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
    queryFn: async () => {
      const res = await fetch(`/api/preview/${encodeURIComponent(project)}/${encodeURIComponent(id)}`)
      if (!res.ok) throw new Error(`${res.status}`)
      return URL.createObjectURL(await res.blob())
    },
  })
  const frame = 'block aspect-[16/10] w-full bg-white'
  if (isError) return <div className={`${frame} flex items-center justify-center bg-code text-sm text-muted-foreground`}>The screenshot couldn't be read.</div>
  if (!data) return <div className={`${frame} animate-pulse bg-muted`} />
  return <img src={data} alt={alt} width={1280} height={800} decoding="async" className={`${frame} object-cover object-top`} />
}

/** A small JSON highlighter: keys, strings, numbers, and true/false/null. */
function Json({ text }: { text: string }) {
  const out: ReactNode[] = []
  const re = /("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g
  let last = 0
  let m: RegExpExecArray | null
  let i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    if (m[1] && m[2]) {
      out.push(
        <span key={i++} className="text-syn-key">
          {m[1]}
        </span>,
        m[2],
      )
    } else if (m[1]) {
      out.push(
        <span key={i++} className="text-syn-string">
          {m[1]}
        </span>,
      )
    } else {
      out.push(
        <span key={i++} className="text-syn-number">
          {m[3] ?? m[4]}
        </span>,
      )
    }
    last = re.lastIndex
  }
  out.push(text.slice(last))
  return <code>{out}</code>
}
