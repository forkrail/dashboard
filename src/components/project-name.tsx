import { useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useHydrated } from '@tanstack/react-router'

import { q } from '#/lib/api'

/*
 * A renamed project is shown by its display name; any other by its id. The id
 * stays in every address, key, filter and request: only what a person reads
 * changes, so these are for text and nothing else.
 */

/**
 * The name to show for each project. `known` is the display name a page
 * already has from its own data (a project's `title`), which the server drew
 * with: until the page has hydrated it's used alone, since the names are
 * prefetched without waiting and the server's HTML and the browser's first
 * render must agree. Without it a renamed project shows its id until then.
 */
export function useProjectTitles(): (id: string, known?: string) => string {
  const hydrated = useHydrated()
  const { data } = useQuery(q.projectTitles())
  // The same function until the names change, so the lists sorted by it aren't sorted again each render.
  return useCallback((id: string, known?: string) => (hydrated && data ? (data[id] ?? id) : (known ?? id)), [hydrated, data])
}

/** The name to show for one project. */
export function useProjectName(id: string, known?: string): string {
  return useProjectTitles()(id, known)
}

/** A project's name, as it's shown. */
export function ProjectName({ id, known }: { id: string; known?: string }) {
  return <>{useProjectName(id, known)}</>
}

/** The id of the project renamed to `name`, or null if none was. */
export function idOfTitle(titles: Record<string, string> | undefined, name: string): string | null {
  return Object.entries(titles ?? {}).find(([, title]) => title === name)?.[0] ?? null
}

/**
 * The name a project's pages put in their titles, for a route's `head` from
 * the matches it's given: the display name the project's layout read (in the
 * browser; `routes/_app.projects.$project.tsx`), its id before that.
 */
export function projectTitle(matches: { routeId: string; loaderData?: unknown }[], id: string): string {
  const layout = matches.find((m) => m.routeId === '/_app/projects/$project')?.loaderData as { title?: string } | undefined
  return layout?.title ?? id
}
