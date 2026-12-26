import { Suspense, useState } from 'react'
import { Link, useHydrated, useNavigate, useParams, useRouterState } from '@tanstack/react-router'
import { useQuery, useSuspenseQuery } from '#/lib/react-query'
import { ChevronRight, FolderPlus, Globe, Plus, Users, Variable } from 'lucide-react'

import { q } from '#/lib/api'
import { Button } from '#/components/ui/button'
import { Skeleton } from '#/components/ui/skeleton'
import { SidebarTrigger } from '#/components/ui/sidebar'
import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { AgentsButton } from './agents-button'
import { AddDomainDialog, CreateTeamDialog } from './dialogs'
import { NotificationBell } from './notifications'
import { DemoTag } from './demo'
import { ProjectName } from './project-name'
import { UpdateButton } from './update-button'

const LABELS: Record<string, string> = {
  '': 'Projects',
  deployments: 'Deployments',
  logs: 'Logs',
  observability: 'Observability',
  domains: 'Domains',
  redirects: 'Redirects',
  routing: 'Routing',
  rules: 'Routing rules',
  cdn: 'CDN',
  caches: 'Cache',
  'routing-order': 'Routing order',
  firewall: 'Firewall',
  cache: 'Cache',
  schedules: 'Schedules',
  workflows: 'Workflows',
  'environment-variables': 'Environment variables',
  usage: 'Usage',
  settings: 'Settings',
  account: 'Account',
  agents: 'Agents & CLI',
  notifications: 'Notifications',
  demo: 'Demo and recording',
  hosting: 'Hosting',
  members: 'Members',
  email: 'Email',
  webhooks: 'Webhooks',
  spend: 'Spend Management',
  updates: 'Updates',
  new: 'New project',
  infrastructure: 'Infrastructure',
  integrations: 'Integrations',
  storage: 'Storage',
}

export function Topbar() {
  const { project, id, schedule, store: storeId, db } = useParams({ strict: false }) as { project?: string; id?: string; schedule?: string; store?: string; db?: string }
  const store = storeId ?? db
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const navigate = useNavigate()
  const [dialog, setDialog] = useState<null | 'team' | 'domain'>(null)

  const parts = pathname.split('/').filter(Boolean)
  const section = project ? parts[2] ?? '' : parts[0] ?? ''
  const sub = !project && (section === 'settings' || section === 'account') && parts[1] ? LABELS[parts[1]] ?? parts[1] : null
  const page = project && section === '' ? 'Overview' : LABELS[section] ?? section

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur-md md:px-5">
      <SidebarTrigger className="-ml-1.5 text-muted-foreground" />
      <span aria-hidden className="mr-1.5 h-4 w-px shrink-0 bg-border" />
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 text-sm">
        <Link to="/" className="hidden truncate text-muted-foreground transition-colors hover:text-foreground sm:inline">
          <Suspense fallback={<Skeleton className="h-3.5 w-28" />}>
            <TeamName />
          </Suspense>
        </Link>
        {project && (
          <>
            <Slash className="hidden sm:block" />
            <Link to="/projects/$project" params={{ project }} className="truncate text-muted-foreground transition-colors hover:text-foreground">
              <ProjectName id={project} />
            </Link>
          </>
        )}
        <Slash className={project ? '' : 'hidden sm:block'} />
        {id ? (
          <>
            <Link to="/projects/$project/deployments" params={{ project: project! }} className="hidden text-muted-foreground hover:text-foreground sm:inline">
              Deployments
            </Link>
            <Slash className="hidden sm:block" />
            <span className="truncate font-mono text-xs text-foreground">{id}</span>
          </>
        ) : schedule ? (
          <>
            <Link to="/projects/$project/schedules" params={{ project: project! }} className="hidden text-muted-foreground hover:text-foreground sm:inline">
              Schedules
            </Link>
            <Slash className="hidden sm:block" />
            <ScheduleCrumb project={project!} schedule={schedule} />
          </>
        ) : store ? (
          <>
            <Link to="/storage" className="hidden text-muted-foreground hover:text-foreground sm:inline">
              Storage
            </Link>
            <Slash className="hidden sm:block" />
            <StoreCrumb id={store} />
          </>
        ) : sub ? (
          <>
            <Link to={section === 'account' ? '/account' : '/settings'} className="hidden text-muted-foreground hover:text-foreground sm:inline">
              {page}
            </Link>
            <Slash className="hidden sm:block" />
            <span className="truncate font-medium text-foreground">{sub}</span>
          </>
        ) : (
          <span className="truncate font-medium text-foreground">{page}</span>
        )}
      </nav>

      <div className="ml-auto flex items-center gap-2">
        <DemoTag />
        <Suspense fallback={null}>
          <SamplePill />
        </Suspense>
        <UpdateButton />
        <AgentsButton />
        <NotificationBell />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" aria-label="New">
              <Plus />
              <span className="hidden sm:inline">New</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem onSelect={() => navigate({ to: '/new' })}>
              <FolderPlus />
              Project
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setDialog('domain')}>
              <Globe />
              Domain
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() =>
                project
                  ? navigate({ to: '/projects/$project/environment-variables', params: { project } })
                  : navigate({ to: '/environment-variables' })
              }
            >
              <Variable />
              Environment variable
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setDialog('team')}>
              <Users />
              Team
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <CreateTeamDialog open={dialog === 'team'} onOpenChange={(v) => setDialog(v ? 'team' : null)} />
      <AddDomainDialog open={dialog === 'domain'} onOpenChange={(v) => setDialog(v ? 'domain' : null)} project={project} />
    </header>
  )
}

/** A schedule by its name (a cron by its path) once the project's schedules are known; by its key before. */
function ScheduleCrumb({ project, schedule }: { project: string; schedule: string }) {
  const hydrated = useHydrated()
  const { data } = useQuery({ ...q.schedules(project), refetchInterval: false, enabled: hydrated })
  const item = hydrated ? data?.list.schedules.find((s) => s.key === schedule) : undefined
  return <span className={`truncate text-foreground ${!item || item.kind === 'cron' ? 'font-mono text-xs' : 'font-medium'}`}>{item?.label ?? schedule}</span>
}

/** A store's or a database's name, once its page has it; its id until then. */
function StoreCrumb({ id }: { id: string }) {
  const hydrated = useHydrated()
  const kind = useRouterState({ select: (s) => s.location.pathname.split('/')[2] })
  const files = useQuery({ ...q.filesStore(id), enabled: hydrated && kind === 'files' }).data?.name
  const edgeConfig = useQuery({ ...q.edgeConfig(id), enabled: hydrated && kind === 'edge-config' }).data?.name
  const database = useQuery({ ...q.database(id), enabled: hydrated && kind === 'databases' }).data?.name
  const name = hydrated ? (kind === 'files' ? files : kind === 'edge-config' ? edgeConfig : database) : undefined
  return <span className={name ? 'truncate font-medium text-foreground' : 'truncate font-mono text-xs text-foreground'}>{name ?? id}</span>
}

/** Between crumbs: a small chevron, one step quieter than the text. */
function Slash({ className }: { className?: string }) {
  return <ChevronRight aria-hidden className={`size-3.5 shrink-0 text-subtle ${className ?? ''}`} />
}

function TeamName() {
  return <>{useSuspenseQuery(q.shell()).data.team.name}</>
}

/** Says so when the pages show seeded sample data, not this forkrail's. */
function SamplePill() {
  if (!useSuspenseQuery(q.shell()).data.sample) return null
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="hidden cursor-default items-center rounded-md border border-dashed px-2 py-0.5 text-xs text-muted-foreground md:inline-flex">
          Sample data
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-64">FORKRAIL_DATA=sample: seeded numbers shaped like forkrail's real tables.</TooltipContent>
    </Tooltip>
  )
}

