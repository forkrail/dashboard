import { useQuery } from '#/lib/react-query'
import { useHydrated } from '@tanstack/react-router'

import { q } from '#/lib/api'
import { cn, hashString } from '#/lib/utils'
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar'
import { Logo } from './common'
import { FrameworkMark, frameworkLabel } from './logos'

/** Never red or amber (error, building), nor near the signal colour (live). */
const TINTS = ['var(--tint-teal)', 'var(--tint-blue)', 'var(--tint-rose)', 'var(--muted-foreground)']

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((done, fail) => {
    const reader = new FileReader()
    reader.onload = () => done(String(reader.result))
    reader.onerror = () => fail(reader.error)
    reader.readAsDataURL(blob)
  })
}

/**
 * A project's tile. A website shows its own favicon, kept per production
 * deployment and asked for again after the next one; an API shows the mark of
 * what it's built with. Square with soft corners (people are round, projects
 * are tiles); the radius and the mark scale with the size.
 */
export function ProjectLogo({ name, className }: { name: string; className?: string }) {
  // The project list is prefetched without waiting, so the server may draw before it arrives and
  // the browser hydrate after: until hydrated, both draw the empty tile.
  const hydrated = useHydrated()
  const { data } = useQuery(q.projectNames())
  const ref = data?.find((p) => p.name === name)
  // The favicon is read with fetch and shown from memory: the browser keeps the answer for as
  // long as the deployment's id is in the address, and in development Vite passes a fetch on
  // to the app where it would answer an <img>'s request itself. Null: the site has none.
  const icon = useQuery({
    queryKey: ['project-icon', name, ref?.production],
    enabled: !!ref?.site && !ref.own && typeof window !== 'undefined',
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    queryFn: async () => {
      const res = await fetch(`/api/icon/${encodeURIComponent(name)}?v=${encodeURIComponent(ref!.production)}`)
      if (!res.ok) return null
      const blob = await res.blob()
      // An SVG is the site's own and could carry script. A blob: address would be this origin's if
      // someone opened the image in a tab; a data: address belongs to no origin, and browsers won't open one there.
      return blob.type === 'image/svg+xml' ? dataUrl(blob) : URL.createObjectURL(blob)
    },
  })
  const tile = cn('flex size-8 shrink-0 items-center justify-center overflow-hidden', className)

  // Before the list arrives: an empty tile, so nothing flashes and is replaced.
  if (!data || !hydrated) return <span aria-hidden className={cn(tile, 'bg-muted')} style={{ borderRadius: '28%' }} />

  // A name that is no project (a deleted one in an old row), or a project with nothing in production
  // yet, so what it's built with isn't known: its initial on a tint.
  if (!ref?.production) {
    const tint = TINTS[hashString(name) % TINTS.length]
    return (
      <span
        aria-hidden
        className={cn(tile, 'display text-sm uppercase')}
        style={{ borderRadius: '28%', background: `color-mix(in srgb, ${tint} 16%, var(--card))`, color: tint, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${tint} 30%, transparent)` }}
      >
        {name.replace(/[^a-z0-9]/gi, '')[0] ?? '?'}
      </span>
    )
  }

  // This dashboard itself: forkrail's logo, white squares on black as on its favicon, in both themes.
  if (ref.own) {
    return (
      <span aria-hidden className={cn(tile, 'bg-black text-white')} style={{ borderRadius: '28%' }}>
        <Logo className="size-[60%]" />
      </span>
    )
  }

  if (ref.site && (icon.isPending || icon.data)) {
    return (
      // Favicons are drawn for a light tab bar, so the tile stays light in both themes.
      <span className={cn(tile, 'bg-white dark:bg-neutral-200')} style={{ borderRadius: '28%', boxShadow: 'inset 0 0 0 1px var(--border)' }}>
        {icon.data && <img src={icon.data} alt="" decoding="async" className="size-full object-contain" style={{ padding: '14%' }} />}
      </span>
    )
  }

  return (
    <span className={cn(tile, 'bg-muted')} style={{ borderRadius: '28%', boxShadow: 'inset 0 0 0 1px var(--border)' }} title={frameworkLabel(ref.framework)}>
      <FrameworkMark framework={ref.framework} className="size-[58%]" />
    </span>
  )
}

/**
 * Someone's face: their GitHub picture, or their initial until it loads and
 * when they have none.
 */
export function Face({ name, src, className }: { name: string; src?: string | null; className?: string }) {
  return (
    <Avatar className={className}>
      {src && <AvatarImage src={src} alt="" referrerPolicy="no-referrer" />}
      <AvatarFallback className="text-xs font-semibold text-foreground uppercase">{name.trim()[0] ?? '?'}</AvatarFallback>
    </Avatar>
  )
}

/**
 * A person, round, beside what they did ("deployed 3d ago"). `handle` is what
 * a deployment recorded: a member's GitHub username (from the dashboard) or
 * the name git had (from the CLI). A member is shown by name with their
 * picture; anyone else as their initial on a tint from the first word,
 * lowercased, so "maya" and "Maya Chen" are one colour.
 */
export function PersonAvatar({ handle, className, verb = 'Deployed by' }: { handle: string; className?: string; verb?: string }) {
  const { data } = useQuery(q.shell())
  const wanted = handle.trim().toLowerCase()
  const person = data?.people.find((p) => p.handle.toLowerCase() === wanted || p.name.toLowerCase() === wanted)
  const name = person?.name ?? handle
  const tint = TINTS[hashString(handle.trim().split(/\s+/)[0].toLowerCase()) % TINTS.length]
  return (
    <span
      role="img"
      aria-label={`${verb} ${name}`}
      title={`${verb} ${name}`}
      className={cn('flex size-5 shrink-0 items-center justify-center overflow-hidden rounded-full text-2xs leading-none font-semibold uppercase', className)}
      style={{ background: `color-mix(in srgb, ${tint} 22%, var(--card))`, color: tint, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${tint} 35%, transparent)` }}
    >
      {person?.avatar ? <img src={person.avatar} alt="" decoding="async" referrerPolicy="no-referrer" className="size-full object-cover" /> : name[0]}
    </span>
  )
}
