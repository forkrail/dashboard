import { useEffect } from 'react'
import { Outlet, createFileRoute, redirect, useHydrated, useNavigate, useRouter } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import { NotFoundPage } from '#/components/common'
import { idOfTitle } from '#/components/project-name'
import { ProjectPausedNotice } from '#/components/spend'
import { fetchDemoAddress, q } from '#/lib/api'
import { readView } from '#/lib/view-mode'
import { rememberProject } from '#/lib/recent'

/** The same page of project `id`: the address with its project's part swapped, search and hash kept. */
function underId(location: { pathname: string; searchStr: string; hash: string }, id: string) {
  const path = location.pathname.replace(/^\/projects\/[^/]+/, `/projects/${id}`)
  return `${path}${location.searchStr}${location.hash ? `#${location.hash}` : ''}`
}

/** The renamed projects as the browser has them; none if they can't be read (a name in the address then shows its 404). */
const titlesOf = (load: Promise<Record<string, string>>) => load.catch(() => ({}) as Record<string, string>)

export const Route = createFileRoute('/_app/projects/$project')({
  // Start loading the project, but draw its pages at once: each shows its own
  // placeholder. Whether it exists comes from the project list, which the
  // browser already has after the first page.
  loader: async ({ context, params, location }): Promise<{ missing: boolean; title?: string }> => {
    void context.queryClient.prefetchQuery(q.project(params.project))
    // The server doesn't hold the first byte for this: if the project turns
    // out not to exist, the layout shows the 404 once the page hydrates, and a
    // display name in the address moves to the id then (see ProjectLayout).
    if (typeof document === 'undefined') return { missing: false }
    const known = (names: { name: string }[]) => names.some((p) => p.name === params.project)
    const titles = titlesOf(context.queryClient.ensureQueryData(q.projectTitles()))
    if (known(await context.queryClient.ensureQueryData(q.projectNames()))) return { missing: false, title: (await titles)[params.project] }
    // A project's display name typed in the address: the same page under its id,
    // which every link, key and request goes by.
    const renamed = idOfTitle(await titles, params.project)
    if (renamed) throw redirect({ href: underId(location, renamed), replace: true })
    // Maybe it was created or renamed since the lists were loaded.
    const [names, fresh] = await Promise.all([
      context.queryClient.fetchQuery({ ...q.projectNames(), staleTime: 0 }),
      titlesOf(context.queryClient.fetchQuery({ ...q.projectTitles(), staleTime: 0 })),
    ])
    const now = idOfTitle(fresh, params.project)
    if (!known(names) && now) throw redirect({ href: underId(location, now), replace: true })
    // A demo name in the address after demo values were turned off (Back, a link copied during a
    // demo): the same page under the real name (server/demo.ts).
    if (!known(names) && readView().mode !== 'demo') {
      const real = await fetchDemoAddress({ data: { path: location.href, to: 'real' } }).then((r) => r.path, () => null)
      if (real && real !== location.href) throw redirect({ href: real, replace: true })
    }
    return { missing: !known(names), title: fresh[params.project] }
  },
  head: ({ params, loaderData }) => ({ meta: [{ title: `${loaderData?.title ?? params.project} – forkrail` }] }),
  component: ProjectLayout,
})

function ProjectLayout() {
  const { project } = Route.useParams()
  const { missing, title } = Route.useLoaderData()
  const { data } = useQuery(q.project(project))
  const titlesQuery = useQuery(q.projectTitles())
  const titles = titlesQuery.data
  const hydrated = useHydrated()
  const router = useRouter()
  const navigate = useNavigate()
  const exists = !missing && data !== null
  // A display name in the address of a page the server drew: the loader only
  // looks in the browser, so the same page under the id is opened from here.
  // The address is read when it's opened, not watched: it changes as the
  // navigation starts, before this page's params do, and would open it again.
  const renamed = hydrated && data === null ? idOfTitle(titles, project) : null
  useEffect(() => {
    if (renamed) void navigate({ href: underId(router.state.location, renamed), replace: true })
  }, [renamed, navigate, router])
  // A page the server drew under a demo name, with demo values off: the same page under the real one.
  useEffect(() => {
    if (!hydrated || data !== null || renamed || readView().mode === 'demo') return
    const href = router.state.location.href
    let live = true
    fetchDemoAddress({ data: { path: href, to: 'real' } }).then(
      ({ path }) => {
        if (live && path !== href) void navigate({ href: path, replace: true })
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [hydrated, data, renamed, navigate, router])
  useEffect(() => {
    if (exists && data) rememberProject(project)
  }, [project, exists, data])
  // The tab's title follows the name it's shown by: after a rename, and after
  // a page the server drew (which titled it by its id) has hydrated.
  useEffect(() => {
    if (hydrated && titles && titles[project] !== title) void router.invalidate({ filter: (m) => m.routeId === Route.id })
  }, [hydrated, titles, project, title, router])
  // Nothing while the names that could find it are still on their way, rather than a 404 that then goes.
  if (renamed || (hydrated && data === null && titlesQuery.isPending)) return null
  // The 404 stays inside the app, with the sidebar.
  if (missing || (hydrated && data === null)) return <NotFoundPage />
  return (
    <>
      <ProjectPausedNotice project={project} />
      <Outlet />
    </>
  )
}
