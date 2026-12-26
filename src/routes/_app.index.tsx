import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Activity, ArrowDownUp, ArrowUpRight, Ellipsis, GitCommitHorizontal, LayoutGrid, List, Plus, Search, X } from 'lucide-react'

import { Sparkline } from '#/components/charts'
import { useDeploymentActions } from '#/components/actions'
import { Kbd, LoadMore, Page, PageHeader, SectionTitle, Segmented, Tag, sectionLink } from '#/components/common'
import { GithubMark } from '#/components/logos'
import { PersonAvatar, ProjectLogo } from '#/components/project-logo'
import { ProjectName, useProjectName, useProjectTitles } from '#/components/project-name'
import { HOVER_MARK, SavedTip } from '#/components/saved-tip'
import { PausedMark } from '#/components/spend'
import { DeployStatus, Dot } from '#/components/status'
import { Bone, ProjectCardsSkeleton } from '#/components/skeletons'
import { Skeleton } from '#/components/ui/skeleton'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { InputGroup, InputGroupAddon, InputGroupInput } from '#/components/ui/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '#/components/ui/popover'
import { monthTotals, type monthCost } from '#/lib/allowances'
import { q } from '#/lib/api'
import { siteView } from '#/lib/site-view'
import type { Deployment, ProjectSummary } from '#/lib/data/types'
import { ago, compact, dateTime, money, ms, num, rate, usdShort, useNow } from '#/lib/format'
import { savedOn, usageQuantity } from '#/lib/usage'
import { cn } from '#/lib/utils'

/** The first project's ways in: its own download, as most teams have projects. */
const NoProjects = lazy(() => import('#/components/new-project').then((m) => ({ default: m.NoProjects })))

export const Route = createFileRoute('/_app/')({
  loader: async ({ context }) => {
    // On the public site's host `/` is the landing page (routes/_app.tsx): nothing of the dashboard's to
    // load, and a visitor's request for it would only fail. Decided on the server, where `/` is rendered.
    if (typeof window === 'undefined' && (await siteView().catch(() => ({ landing: false }))).landing) return
    void context.queryClient.prefetchQuery(q.overview())
  },
  component: Projects,
})

type Kind = 'all' | 'api' | 'test'
type Sort = 'activity' | 'traffic' | 'name'
type View = 'grid' | 'list'

const SORTS: Record<Sort, string> = { activity: 'Latest activity', traffic: 'Most requests', name: 'Name' }

/** The view someone chose stays chosen, per browser. */
const VIEW_KEY = 'forkrail-projects-view'
/** Projects on the first screen, and in each "Load more": five rows of two. */
const PAGE_SIZE = 10

function Projects() {
  const [text, setText] = useState('')
  const [kind, setKind] = useState<Kind>('all')
  const [sort, setSort] = useState<Sort>('activity')
  const [view, setViewState] = useState<View>('grid')
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    try {
      if (localStorage.getItem(VIEW_KEY) === 'list') setViewState('list')
    } catch {
      /* storage blocked: the grid */
    }
  }, [])
  const setView = (v: View) => {
    setViewState(v)
    try {
      localStorage.setItem(VIEW_KEY, v)
    } catch {
      /* the choice just won't outlive the tab */
    }
  }

  // "/" jumps to the search box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !/INPUT|TEXTAREA|SELECT/.test(el.tagName) && !el.isContentEditable) {
        e.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <Page className="max-w-[1280px]">
      <PageHeader
        title="Projects"
        actions={
          <Button asChild>
            <Link to="/new">
              <Plus />
              New project
            </Link>
          </Button>
        }
      />
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <InputGroup className="min-w-[220px] flex-1">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput ref={searchRef} value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by name or domain" aria-label="Search projects" />
          <InputGroupAddon align="inline-end">
            {text ? (
              <button type="button" onClick={() => setText('')} aria-label="Clear search" className="text-muted-foreground hover:text-foreground">
                <X className="size-4" />
              </button>
            ) : (
              <Kbd className="hidden sm:inline-flex">/</Kbd>
            )}
          </InputGroupAddon>
        </InputGroup>
        <Suspense fallback={<Skeleton className="h-9 w-56 rounded-full" />}>
          <KindFilter kind={kind} onChange={setKind} />
        </Suspense>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="font-normal" aria-label={`Sort: ${SORTS[sort]}`}>
              <ArrowDownUp className="text-muted-foreground" />
              <span className="hidden md:inline">{SORTS[sort]}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Sort by</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={sort} onValueChange={(v) => setSort(v as Sort)}>
              {(Object.keys(SORTS) as Sort[]).map((k) => (
                <DropdownMenuRadioItem key={k} value={k}>
                  {SORTS[k]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <Segmented
          label="View"
          value={view}
          onChange={setView}
          className="hidden sm:inline-flex"
          options={[
            { value: 'grid', label: <LayoutGrid />, title: 'Cards' },
            { value: 'list', label: <List />, title: 'Table' },
          ]}
        />
      </div>

      <Suspense fallback={<HomeSkeleton />}>
        <ProjectsBody text={text} kind={kind} sort={sort} view={view} onClear={() => (setText(''), setKind('all'))} />
      </Suspense>
    </Page>
  )
}

/** APIs or test projects, with how many of each. Hidden when every project is one kind. */
function KindFilter({ kind, onChange }: { kind: Kind; onChange: (k: Kind) => void }) {
  const { data } = useSuspenseQuery(q.overview())
  const apis = data.summaries.filter((s) => s.project.kind === 'api').length
  const tests = data.summaries.length - apis
  if (!apis || !tests) return null
  return (
    <Segmented
      label="Show"
      value={kind}
      onChange={onChange}
      options={[
        { value: 'all', label: 'All', count: data.summaries.length },
        { value: 'api', label: 'APIs', count: apis },
        { value: 'test', label: 'Test', count: tests },
      ]}
    />
  )
}

function ProjectsBody({ text, kind, sort, view, onClear }: { text: string; kind: Kind; sort: Sort; view: View; onClear: () => void }) {
  const { data } = useSuspenseQuery(q.overview())
  const now = useNow(data.now, 15_000)
  const title = useProjectTitles()
  const rows = useMemo(() => {
    const needle = text.trim().toLowerCase()
    const last = (s: ProjectSummary) => Math.max(s.deployment?.createdAt ?? s.project.createdAt, s.building?.createdAt ?? 0)
    const shown = (s: ProjectSummary) => title(s.project.name, s.project.title)
    // Found by either name: the one it's shown by, or its id, which its addresses keep.
    return data.summaries
      .filter((s) => kind === 'all' || s.project.kind === kind)
      .filter((s) => !needle || shown(s).includes(needle) || s.project.name.includes(needle) || s.project.domains.some((d) => d.includes(needle)))
      .sort((a, b) => (sort === 'name' ? shown(a).localeCompare(shown(b)) : sort === 'traffic' ? b.requests24h - a.requests24h : last(b) - last(a)))
  }, [data.summaries, text, kind, sort, title])
  const filtered = !!text.trim() || kind !== 'all'
  // A first screen of projects, then more on request; a new search starts over.
  const [limit, setLimit] = useState(PAGE_SIZE)
  useEffect(() => setLimit(PAGE_SIZE), [text, kind, sort])
  const page = rows.slice(0, limit)

  return (
    <div className="grid gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,1fr)_300px]">
      <section className="@container min-w-0" aria-label="Projects">
        <SectionTitle>
          {filtered ? 'Matching projects' : 'All projects'}
          <span className="tnum font-sans text-xs font-normal text-muted-foreground">{rows.length}</span>
        </SectionTitle>
        {data.summaries.length === 0 ? (
          <Suspense fallback={<ProjectCardsSkeleton />}>
            <NoProjects />
          </Suspense>
        ) : rows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-input px-6 py-16 text-center">
            <p className="text-sm font-medium">{text.trim() ? `No project matches “${text.trim()}”` : 'No projects of this kind'}</p>
            <p className="mt-1 text-sm text-muted-foreground">Search by part of a name or a domain.</p>
            <Button variant="outline" size="sm" className="mt-4" onClick={onClear}>
              Show all projects
            </Button>
          </div>
        ) : view === 'grid' ? (
          <div className="grid gap-3 @2xl:grid-cols-2">
            {page.map((s) => (
              <ProjectCard key={s.project.name} s={s} now={now} />
            ))}
          </div>
        ) : (
          <ProjectList rows={page} now={now} />
        )}
        <LoadMore className="mt-5" shown={page.length} total={rows.length} onMore={() => setLimit((n) => n + PAGE_SIZE)} />
      </section>

      <aside className="flex min-w-0 flex-col gap-8">
        <UsageBox cost={data.cost} now={now} />
        <RecentPreviews previews={data.previews} now={now} />
      </aside>
    </div>
  )
}

/** The projects page before its data: cards, usage and previews, as shapes. */
function HomeSkeleton() {
  return (
    <div className="grid gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,1fr)_300px]" aria-busy="true" aria-label="Loading projects">
      <section className="@container min-w-0">
        <SectionTitle>All projects</SectionTitle>
        <ProjectCardsSkeleton />
      </section>
      <aside className="flex min-w-0 flex-col gap-8">
        <section>
          <SectionTitle>Usage this month</SectionTitle>
          <div className="flex flex-col gap-3 rounded-2xl bg-card p-5 shadow-card">
            <Bone className="h-3 w-36 opacity-60" />
            <Skeleton className="h-8 w-28" />
            <Bone className="h-3 w-40 opacity-60" />
            <Skeleton className="mt-1 h-2 w-full rounded-full" />
            <div className="flex justify-between">
              <Bone className="h-3 w-20" />
              <Bone className="h-3 w-20" />
            </div>
          </div>
        </section>
        <section>
          <SectionTitle>Recent previews</SectionTitle>
          <div className="overflow-hidden rounded-2xl bg-card shadow-card">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3 border-b px-4 py-3 last:border-0">
                <Skeleton className="size-6 shrink-0 rounded-md" />
                <Bone className={['w-24', 'w-16', 'w-20', 'w-28'][i]} />
                <Bone className="ml-auto h-3 w-12 opacity-60" />
              </div>
            ))}
          </div>
        </section>
      </aside>
    </div>
  )
}

/* ── projects ────────────────────────────────────────────────── */

const errorRate = (s: ProjectSummary) => (s.requests24h ? (s.errors24h / s.requests24h) * 100 : 0)

/** The deployment a project's row speaks for: what's building, else what serves. */
const lastActivity = (s: ProjectSummary): Deployment | null => s.building ?? s.deployment

/**
 * What needs a look, if anything. A healthy project shows nothing, so the few
 * that do stand out in a long list.
 */
function Attention({ s }: { s: ProjectSummary }) {
  const rate24 = errorRate(s)
  if (s.building)
    return (
      <Tag tone="warning">
        <Dot className="size-1.5" pulse />
        Building
      </Tag>
    )
  if (!s.deployment) return <Tag>Not deployed</Tag>
  if (s.deployment.status === 'error') return <Tag tone="error">Deploy failed</Tag>
  if (rate24 >= 1) return <Tag tone="error">{rate(rate24)} errors</Tag>
  return null
}

/** A commit message for a card: its first line, cut short with an ellipsis (the whole one is on hover). */
const MESSAGE_CHARS = 44
function shortMessage(message: string) {
  const line = message.split('\n')[0].trim()
  return line.length > MESSAGE_CHARS ? `${line.slice(0, MESSAGE_CHARS - 1).trimEnd()}…` : line
}

/**
 * A project: what it is and where it answers, then its last
 * deployment (what changed, who deployed it, when). Its traffic is one
 * click away, behind the pulse button, with the ways into the project.
 */
function ProjectCard({ s, now }: { s: ProjectSummary; now: number }) {
  const { project } = s
  const d = lastActivity(s)
  const domain = project.domains[0] ?? project.host
  const shown = useProjectName(project.name, project.title)
  return (
    <article className="group relative flex flex-col gap-4 rounded-2xl bg-card p-4 shadow-card transition-shadow has-[h3_a:focus-visible]:ring-[3px] has-[h3_a:focus-visible]:ring-ring/50 hover:ring-1 hover:ring-foreground/20">
      <div className="flex items-center gap-3">
        <ProjectLogo name={project.name} className="size-10" />
        <div className="min-w-0 flex-1">
          <h3 className="flex min-w-0 items-center gap-2 text-sm leading-5 font-semibold">
            <Link to="/projects/$project" params={{ project: project.name }} className="truncate outline-none after:absolute after:inset-0 after:rounded-2xl">
              {shown}
            </Link>
            <PausedMark project={project.name} />
            <Attention s={s} />
          </h3>
          {project.production ? (
            <a
              href={`https://${domain}`}
              target="_blank"
              rel="noreferrer"
              title={`Open ${domain}`}
              className="relative z-10 mt-0.5 block w-fit max-w-full truncate text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              {domain}
            </a>
          ) : (
            // Only previews so far: the domain answers nothing until a deployment goes to production.
            <p className="mt-0.5 truncate text-sm text-subtle" title={`${domain} answers once a deployment goes to production`}>
              No production deployment
            </p>
          )}
        </div>
        <ActivityButton s={s} />
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        {d?.git ? (
          <p className="flex min-w-0 items-center gap-2 text-sm">
            <GitCommitHorizontal className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate" title={d.git.message}>
              {shortMessage(d.git.message)}
            </span>
          </p>
        ) : project.git ? (
          <p className="flex min-w-0 items-center gap-2 text-sm" title={`Pushes to ${project.git.branch} deploy to production`}>
            <GithubMark className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{project.git.repo}</span>
          </p>
        ) : (
          <Link
            to="/projects/$project/settings"
            params={{ project: project.name }}
            search={{ section: 'git' }}
            className="relative z-10 flex w-fit items-center gap-2 text-sm font-medium text-signal-ink underline-offset-4 hover:underline"
          >
            <GithubMark className="size-4 text-muted-foreground" />
            Connect Git repository
          </Link>
        )}
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          {d?.creator && <PersonAvatar handle={d.creator} />}
          <span className="shrink-0" title={dateTime(d?.createdAt ?? project.createdAt)}>
            {d ? ago(d.createdAt, now) : `Created ${ago(project.createdAt, now)}`}
          </span>
          {d?.git && (
            <span className="flex min-w-0 items-center gap-1.5">
              <GithubMark className="size-3.5 shrink-0" />
              <span className="truncate">{d.git.repo}</span>
            </span>
          )}
          <span className="ml-auto flex shrink-0 items-center gap-2" title="Requests in the last 24 hours">
            <Sparkline values={s.spark} className="h-4 w-16" label={`${shown}: ${compact(s.requests24h)} requests in the last 24 hours, by hour`} />
            <span className={cn('tnum min-w-9 text-right text-xs font-medium text-foreground', s.requests24h === 0 && 'font-normal text-subtle')}>{compact(s.requests24h)}</span>
          </span>
        </div>
      </div>
    </article>
  )
}

/** The last day's traffic for one project, and the ways into it. */
function ActivityButton({ s }: { s: ProjectSummary }) {
  const name = s.project.name
  const shown = useProjectName(name, s.project.title)
  const rate24 = errorRate(s)
  const bad = rate24 >= 1
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${shown}: traffic and shortcuts`}
          title="Traffic and shortcuts"
          className={cn(
            'relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border border-input bg-card text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-expanded:bg-muted aria-expanded:text-foreground',
            bad && 'border-error/40 text-error hover:text-error aria-expanded:text-error',
          )}
        >
          <Activity className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-0">
        <p className="px-4 pt-3.5 pb-1 text-xs font-medium text-muted-foreground">Last 24 hours</p>
        <dl className="flex flex-col px-4 pb-2.5 text-sm">
          <div className="flex items-center justify-between gap-3 py-1.5">
            <dt>Requests</dt>
            <dd className="flex items-center gap-2.5">
              <Sparkline values={s.spark} className="h-4 w-14" />
              <span className="tnum font-medium">{compact(s.requests24h)}</span>
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-1.5">
            <dt>Server errors</dt>
            <dd className={cn('tnum font-medium', bad && 'text-error')}>
              {rate(rate24)}
              {s.errors24h > 0 && <span className="ml-1.5 font-normal text-muted-foreground">{num(s.errors24h)}</span>}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-1.5">
            <dt>
              Duration <span className="text-muted-foreground">p95</span>
            </dt>
            <dd className="tnum font-medium">{s.requests24h ? ms(s.p95Ms) : '—'}</dd>
          </div>
        </dl>
        <nav aria-label={`${shown} pages`} className="grid grid-cols-2 gap-0.5 border-t p-1.5">
          {(
            [
              ['Observability', '/projects/$project/observability'],
              ['Logs', '/projects/$project/logs'],
              ['Deployments', '/projects/$project/deployments'],
              ['Settings', '/projects/$project/settings'],
            ] as const
          ).map(([label, to]) => (
            <Link key={to} to={to} params={{ project: name }} className="rounded-lg px-2.5 py-1.5 text-sm text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:bg-muted focus-visible:text-foreground">
              {label}
            </Link>
          ))}
        </nav>
      </PopoverContent>
    </Popover>
  )
}

function ProjectMenu({ name, title, domain, production }: { name: string; title?: string; domain: string; production: Deployment | null }) {
  const navigate = useNavigate()
  const shown = useProjectName(name, title)
  const actions = useDeploymentActions()
  return (
    <>
      {actions.dialogs}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="relative z-10 text-muted-foreground" aria-label={`${shown} actions`}>
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem disabled={!production?.current} onSelect={() => window.open(`https://${domain}`, '_blank', 'noopener,noreferrer')}>
            Visit <ArrowUpRight className="ml-auto" />
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => navigate({ to: '/projects/$project/deployments', params: { project: name } })}>Deployments</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => navigate({ to: '/projects/$project/logs', params: { project: name } })}>Logs</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => navigate({ to: '/projects/$project/settings', params: { project: name } })}>Settings</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={!production?.current} onSelect={() => production && actions.open('redeploy', production)}>
            Redeploy production
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

/** The same projects as a table, for comparing them: errors, latency, who deployed last and when. */
function ProjectList({ rows, now }: { rows: ProjectSummary[]; now: number }) {
  const cols = 'md:grid-cols-[minmax(0,1fr)_150px_76px_76px_112px_32px]'
  return (
    <div className="overflow-hidden rounded-2xl bg-card shadow-card">
      <div className={cn('hidden items-center gap-4 border-b px-4 py-2.5 text-xs font-medium text-muted-foreground md:grid', cols)}>
        <span>Project</span>
        <span>Requests</span>
        <span className="text-right">Errors</span>
        <span className="text-right">p95</span>
        <span>Deployed</span>
        <span />
      </div>
      {rows.map((s) => {
        const d = lastActivity(s)
        const rate24 = errorRate(s)
        const domain = s.project.domains[0] ?? s.project.host
        return (
          <div key={s.project.name} className={cn('relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-b px-4 py-2.5 transition-colors last:border-0 hover:bg-muted/60', cols)}>
            <div className="flex min-w-0 items-center gap-3">
              <ProjectLogo name={s.project.name} className="size-8" />
              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-1.5">
                  <Link to="/projects/$project" params={{ project: s.project.name }} className="block truncate text-sm font-semibold after:absolute after:inset-0">
                    <ProjectName id={s.project.name} known={s.project.title} />
                  </Link>
                  <PausedMark project={s.project.name} />
                </div>
                {s.project.production ? (
                  <p className="truncate text-xs text-muted-foreground">{domain}</p>
                ) : (
                  <p className="truncate text-xs text-subtle" title={`${domain} answers once a deployment goes to production`}>
                    No production deployment
                  </p>
                )}
              </div>
            </div>
            <div className="hidden items-center gap-3 md:flex">
              <Sparkline values={s.spark} className="h-5 w-20 shrink-0" />
              <span className={cn('tnum text-sm font-medium', s.requests24h === 0 && 'font-normal text-subtle')}>{compact(s.requests24h)}</span>
            </div>
            <span className={cn('tnum hidden text-right text-sm md:block', rate24 >= 1 ? 'font-medium text-error' : 'text-muted-foreground')}>{rate(rate24)}</span>
            <span className="tnum hidden text-right text-sm text-muted-foreground md:block">{s.requests24h ? ms(s.p95Ms) : '—'}</span>
            {d ? (
              <span className="flex items-center justify-end gap-2 text-xs text-muted-foreground md:justify-start" title={dateTime(d.createdAt)}>
                {d.status === 'ready' ? d.creator && <PersonAvatar handle={d.creator} /> : <DeployStatus status={d.status} showLabel={false} />}
                {ago(d.createdAt, now)}
              </span>
            ) : (
              <span className="text-xs text-subtle">Not deployed</span>
            )}
            <span className="hidden md:block">
              <ProjectMenu name={s.project.name} title={s.project.title} domain={domain} production={s.deployment} />
            </span>
          </div>
        )
      })}
    </div>
  )
}

/* ── side column ─────────────────────────────────────────────── */

/**
 * The month's bill so far: one figure, where it's heading, and what costs the
 * most. All of it, day by day and by project, is on the usage page.
 */
/** One line of the month's card: a part of the bill with its dot, or an item under it. The rest of the props are a tooltip's. */
function CostRow({ label, note, usd, dot, tone, strong, marked, ...tip }: { label: string; note?: string; usd: string; dot?: string; tone?: string; strong?: boolean; marked?: boolean } & ComponentProps<'div'>) {
  return (
    <div {...tip} className="flex items-baseline justify-between gap-3">
      <dt className={cn('relative min-w-0 pl-4', !strong && 'text-muted-foreground')}>
        {dot && <span className={cn('absolute top-1.5 left-0 size-2 rounded-full', dot)} />}
        <span className="block truncate">{label}</span>
        {note && <span className="tnum block text-xs text-muted-foreground">{note}</span>}
      </dt>
      <dd className={cn('tnum shrink-0', strong ? 'font-medium' : 'text-muted-foreground', marked && HOVER_MARK, tone)}>{usd}</dd>
    </div>
  )
}

function UsageBox({ cost, now }: { cost: ReturnType<typeof monthCost>; now: number }) {
  const { total, pace } = monthTotals(cost)
  const elapsed = Math.max(0.5, (now - cost.from) / 86_400_000)
  const left = Math.max(0, Math.ceil(cost.daysInMonth - elapsed))
  const month = new Date(cost.from).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })
  const rest = cost.usage - cost.top.reduce((a, i) => a + i.usd, 0)
  const usagePct = cost.usage + cost.fixed > 0 ? (cost.usage / (cost.usage + cost.fixed)) * 100 : 0
  return (
    <section aria-labelledby="usage-title">
      <SectionTitle
        id="usage-title"
        action={
          <Link to="/usage" className={sectionLink}>
            Details
          </Link>
        }
      >
        Usage this month
      </SectionTitle>
      <Link to="/usage" className="block rounded-2xl bg-card p-5 shadow-card outline-none transition-shadow hover:ring-1 hover:ring-foreground/20 focus-visible:ring-[3px] focus-visible:ring-ring/50">
        <p className="text-xs text-muted-foreground">
          {month}, {left} {left === 1 ? 'day' : 'days'} left
        </p>
        <p className="display mt-2 text-3xl leading-none">{money(total)}</p>
        <p className="tnum mt-2 text-xs text-muted-foreground">on pace for {usdShort(pace)}</p>
        <div className="mt-4 flex h-2 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`${money(cost.usage)} from usage, ${money(cost.fixed)} fixed`}>
          <span className="rounded-full bg-series" style={{ width: `${usagePct}%` }} />
          <span className="flex-1 rounded-full bg-neutral" />
        </div>
        <dl className="mt-4 flex flex-col gap-2 text-sm">
          <CostRow label="Usage" dot="bg-series" usd={money(cost.usage)} strong />
          {cost.top.map((i) => (
            <SavedTip key={i.key} item={i}>
              <CostRow label={i.label} note={usageQuantity(i.unit, i.quantity)} usd={money(i.usd)} marked={!!savedOn(i)} />
            </SavedTip>
          ))}
          {rest >= 0.005 && <CostRow label="Everything else" usd={money(rest)} />}
          {cost.fixed > 0 && (
            <CostRow label="Fixed costs" dot="bg-neutral" note={cost.fixedMonthly == null ? 'Whatever the traffic' : `${money(cost.fixedMonthly)} a month`} usd={money(cost.fixed)} strong />
          )}
          {cost.free >= 0.005 && <CostRow label="Free every month" dot="bg-success" usd={`−${money(cost.free)}`} tone="text-success" strong />}
          {cost.tax >= 0.005 && <CostRow label="Tax" dot="bg-warning" usd={money(cost.tax)} strong />}
        </dl>
      </Link>
    </section>
  )
}

function RecentPreviews({ previews, now }: { previews: Deployment[]; now: number }) {
  if (!previews.length) return null
  return (
    <section aria-labelledby="previews-title">
      <SectionTitle
        id="previews-title"
        action={
          <Link to="/deployments" className={sectionLink}>
            All deployments
          </Link>
        }
      >
        Recent previews
      </SectionTitle>
      <ol className="overflow-hidden rounded-2xl bg-card shadow-card">
        {previews.slice(0, 5).map((d) => (
          <li key={d.id} className="relative flex items-center gap-3 border-b px-4 py-2.5 transition-colors last:border-0 hover:bg-muted/60">
            <ProjectLogo name={d.project} className="size-6" />
            <div className="min-w-0 flex-1">
              <Link to="/projects/$project/deployments/$id" params={{ project: d.project, id: d.id }} className="block truncate text-sm font-medium after:absolute after:inset-0">
                <ProjectName id={d.project} />
              </Link>
              <p className="truncate font-mono text-xs text-muted-foreground">{d.id}</p>
            </div>
            {d.status === 'building' ? (
              <Tag tone="warning">
                <Dot className="size-1.5" pulse />
                Building
              </Tag>
            ) : d.status === 'error' ? (
              <Tag tone="error">Failed</Tag>
            ) : (
              <span className="shrink-0 text-xs text-muted-foreground">{ago(d.createdAt, now)}</span>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
