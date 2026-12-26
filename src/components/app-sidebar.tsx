import { Suspense, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useRouterState } from '@tanstack/react-router'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import {
  Activity,
  ArrowLeft,
  Bell,
  BookOpen,
  CalendarClock,
  ChartNoAxesColumn,
  ChartSpline,
  Check,
  ChevronsUpDown,
  CircleUser,
  Database,
  Globe,
  House,
  Layers,
  LayoutGrid,
  LogOut,
  Logs,
  Monitor,
  Moon,
  Plus,
  Search,
  Server,
  Settings,
  Shield,
  Network,
  Sun,
  Variable,
  Workflow,
  type LucideIcon,
} from 'lucide-react'

import { q } from '#/lib/api'
import { showsAnalytics } from '#/lib/web-analytics'
import { Skeleton } from '#/components/ui/skeleton'
import { useRecentProjects } from '#/lib/recent'
import { useTheme, type Theme } from '#/lib/theme'
import { cn } from '#/lib/utils'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarSeparator,
  useSidebar,
} from '#/components/ui/sidebar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { Kbd, Logo } from './common'
import { Face, ProjectLogo } from './project-logo'
import { useProjectTitles } from './project-name'
import { CreateTeamDialog } from './dialogs'
import { shortcutFor } from './shortcuts'

/** `web`: a website's page (Analytics), shown for a project that serves pages or has it on. */
type Item = { to: string; label: string; icon: LucideIcon; exact?: boolean; web?: boolean }

const TEAM: Item[] = [
  { to: '/', label: 'Projects', icon: LayoutGrid, exact: true },
  { to: '/deployments', label: 'Deployments', icon: Layers },
  { to: '/logs', label: 'Logs', icon: Logs },
  { to: '/observability', label: 'Observability', icon: Activity },
  { to: '/domains', label: 'Domains', icon: Globe },
  { to: '/environment-variables', label: 'Environment variables', icon: Variable },
  { to: '/storage', label: 'Storage', icon: Database },
]

const TEAM_MORE: Item[] = [
  { to: '/usage', label: 'Usage', icon: ChartNoAxesColumn },
  { to: '/settings', label: 'Settings', icon: Settings },
]

const PROJECT: Item[] = [
  { to: '/projects/$project', label: 'Overview', icon: House, exact: true },
  { to: '/projects/$project/deployments', label: 'Deployments', icon: Layers },
  { to: '/projects/$project/logs', label: 'Logs', icon: Logs },
  { to: '/projects/$project/analytics', label: 'Analytics', icon: ChartSpline, web: true },
  { to: '/projects/$project/observability', label: 'Observability', icon: Activity },
  { to: '/projects/$project/domains', label: 'Domains', icon: Globe },
  { to: '/projects/$project/cdn', label: 'CDN', icon: Network },
  { to: '/projects/$project/firewall', label: 'Firewall', icon: Shield },
  { to: '/projects/$project/workflows', label: 'Workflows', icon: Workflow },
  { to: '/projects/$project/schedules', label: 'Schedules', icon: CalendarClock },
  { to: '/projects/$project/environment-variables', label: 'Environment variables', icon: Variable },
  { to: '/projects/$project/settings', label: 'Settings', icon: Settings },
]

export function AppSidebar({ onSearch, variant }: { onSearch: () => void; variant?: 'sidebar' | 'inset' }) {
  const { project } = useParams({ strict: false }) as { project?: string }
  const [teamDialog, setTeamDialog] = useState(false)

  return (
    <Sidebar collapsible="icon" variant={variant}>
      <SidebarHeader className="gap-3 pt-2">
        <TeamSwitcher onCreateTeam={() => setTeamDialog(true)} />
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={onSearch}
              tooltip="Find (⌘K)"
              className="h-9 bg-background text-muted-foreground shadow-panel hover:bg-background hover:text-foreground"
            >
              <Search />
              <span>Find…</span>
              <Kbd className="ml-auto group-data-[collapsible=icon]:hidden">⌘K</Kbd>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        {project ? (
          <>
            <SidebarGroup className="pb-0">
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton asChild tooltip="All projects" className="text-muted-foreground">
                    <Link to="/">
                      <ArrowLeft />
                      <span>All projects</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <ProjectSwitcher project={project} />
              </SidebarMenu>
            </SidebarGroup>
            <NavGroup items={PROJECT} project={project} />
          </>
        ) : (
          <>
            <NavGroup items={TEAM} />
            <SidebarSeparator className="mx-3" />
            <NavGroup items={TEAM_MORE} />
            <RecentProjects />
          </>
        )}
      </SidebarContent>

      <SidebarFooter className="pb-3">
        <UserMenu />
      </SidebarFooter>
      <SidebarRail />
      <CreateTeamDialog open={teamDialog} onOpenChange={setTeamDialog} />
    </Sidebar>
  )
}

function NavGroup({ items, project }: { items: Item[]; project?: string }) {
  return (
    <SidebarGroup>
      <SidebarGroupContent>
        <SidebarMenu className="gap-0.5">
          {items.map((it) =>
            it.web && project ? (
              <Suspense key={it.to} fallback={null}>
                <WebsitesOnly project={project} to={it.to}>
                  <NavItem it={it} project={project} />
                </WebsitesOnly>
              </Suspense>
            ) : (
              <NavItem key={it.to} it={it} project={project} />
            ),
          )}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

/**
 * Analytics is for websites: an API's (FastAPI, Express...) has no pages to
 * count, so it shows only once someone switches it on, or while it's the page
 * open. It waits for the projects on its own, as the rest of the sidebar does.
 */
function WebsitesOnly({ project, to, children }: { project: string; to: string; children: ReactNode }) {
  const ref = useSuspenseQuery(q.projectNames()).data.find((p) => p.name === project)
  const here = useRouterState({ select: (r) => r.location.pathname.endsWith(to.replace('/projects/$project', '')) })
  return here || (ref && showsAnalytics(ref)) ? children : null
}

function NavItem({ it, project }: { it: Item; project?: string }) {
  const { isMobile, setOpenMobile } = useSidebar()
  const key = shortcutFor(it.to)
  return (
    <SidebarMenuItem
      key={it.to}
      className="before:absolute before:top-1/2 before:-left-2 before:h-4 before:w-[3px] before:-translate-y-1/2 before:rounded-r-full before:bg-signal-mark before:opacity-0 before:transition-opacity has-data-[status=active]:before:opacity-100"
    >
      <SidebarMenuButton
        asChild
        tooltip={key ? `${it.label} (${key})` : it.label}
        className="h-8 text-muted-foreground hover:text-foreground data-[status=active]:bg-sidebar-accent data-[status=active]:font-medium data-[status=active]:text-foreground data-[status=active]:[&>svg]:text-signal-mark"
      >
        <Link
          to={it.to}
          params={project ? { project } : undefined}
          activeOptions={{ exact: it.exact ?? false, includeSearch: false }}
          onClick={() => isMobile && setOpenMobile(false)}
        >
          <it.icon />
          <span>{it.label}</span>
          {key && <Kbd className="ml-auto opacity-0 transition-opacity group-hover/menu-item:opacity-100 group-data-[collapsible=icon]:hidden">{key}</Kbd>}
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/** The projects this browser opened last, one click away. Hidden when collapsed. */
function RecentProjects() {
  const recent = useRecentProjects()
  const { data: projects } = useQuery(q.projectNames())
  const title = useProjectTitles()
  const { isMobile, setOpenMobile } = useSidebar()
  const known = projects ? recent.filter((n) => projects.some((p) => p.name === n)) : []
  if (!known.length) return null
  return (
    <SidebarGroup className="mt-2 group-data-[collapsible=icon]:hidden">
      <SidebarGroupLabel className="text-subtle">Recent</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu className="gap-0.5">
          {known.map((name) => (
            <SidebarMenuItem key={name}>
              <SidebarMenuButton asChild className="h-8 text-muted-foreground hover:text-foreground">
                <Link to="/projects/$project" params={{ project: name }} onClick={() => isMobile && setOpenMobile(false)}>
                  <ProjectLogo name={name} className="size-5 text-xs" />
                  <span>{title(name)}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

/*
 * The sidebar draws before its data. Each piece that needs some suspends on its
 * own, so the server's HTML and the browser's first render always agree.
 */
function TeamName() {
  const { team } = useSuspenseQuery(q.shell()).data
  return (
    <>
      <span className="truncate font-medium text-foreground">{team.name}</span>
      <span className="truncate text-xs text-muted-foreground">{team.hosting.kind === 'forkrail-cloud' ? 'forkrail Cloud' : 'Your AWS account'}</span>
    </>
  )
}

function TeamSwitcher({ onCreateTeam }: { onCreateTeam: () => void }) {
  const { data } = useQuery(q.shell())
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" className="h-12 data-[state=open]:bg-sidebar-accent">
              {/* In the project logo's 28 px slot, so the names line up; the button sizes every svg in it, hence the `!`. */}
              <span className="flex size-7 shrink-0 items-center justify-center">
                <Logo className="size-5.5!" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <Suspense
                  fallback={
                    <>
                      <Skeleton className="my-0.5 h-3.5 w-28" />
                      <Skeleton className="my-0.5 h-3 w-20 opacity-60" />
                    </>
                  }
                >
                  <TeamName />
                </Suspense>
              </span>
              <ChevronsUpDown className="ml-auto text-muted-foreground" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-64" align="start" side="bottom" sideOffset={6}>
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Teams</DropdownMenuLabel>
            <DropdownMenuGroup>
              {(data?.teams ?? []).map((t) => (
                <DropdownMenuItem key={t.slug} className="gap-2">
                  <span className="flex size-6 shrink-0 items-center justify-center">
                    <Logo className="size-4" />
                  </span>
                  <span className="truncate">{t.name}</span>
                  <Check className="ml-auto size-4" />
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="gap-2" onSelect={onCreateTeam}>
              <span className="flex size-6 items-center justify-center rounded-md border border-dashed">
                <Plus className="size-3.5" />
              </span>
              Create team
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

function ProjectDomain({ project }: { project: string }) {
  const current = useSuspenseQuery(q.projectNames()).data.find((p) => p.name === project)
  // Only previews so far: its domain answers nothing yet, so it isn't named as where it lives.
  if (current && !current.production) return <span className="truncate text-xs text-subtle">No production yet</span>
  return <span className="truncate text-xs text-muted-foreground">{current?.domain ?? project}</span>
}

function ProjectSwitcher({ project }: { project: string }) {
  const { data: projects = [] } = useQuery(q.projectNames())
  const navigate = useNavigate()
  const title = useProjectTitles()
  return (
    <SidebarMenuItem>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SidebarMenuButton size="lg" className="h-12 data-[state=open]:bg-sidebar-accent" tooltip={title(project)}>
            <ProjectLogo name={project} className="size-7 text-xs" />
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="truncate font-medium text-foreground">{title(project)}</span>
              <Suspense fallback={<Skeleton className="my-0.5 h-3 w-32 opacity-60" />}>
                <ProjectDomain project={project} />
              </Suspense>
            </span>
            <ChevronsUpDown className="ml-auto text-muted-foreground" />
          </SidebarMenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="max-h-80 w-64 overflow-y-auto" align="start">
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Projects</DropdownMenuLabel>
          {projects.map((p) => (
            <DropdownMenuItem key={p.name} className="gap-2" onSelect={() => navigate({ to: '/projects/$project', params: { project: p.name } })}>
              <ProjectLogo name={p.name} className="size-5 text-2xs" />
              <span className="truncate">{title(p.name)}</span>
              {p.name === project && <Check className="ml-auto size-4" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  )
}

const THEMES: { value: Theme; label: string; icon: LucideIcon }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
]

function UserName() {
  const { user } = useSuspenseQuery(q.shell()).data
  return (
    <>
      <Face name={user.name} src={user.avatar} className="size-7 shadow-panel" />
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate font-medium text-foreground">{user.name}</span>
        <span className="truncate text-xs text-muted-foreground">{user.role}</span>
      </span>
    </>
  )
}

function UserMenu() {
  const { data } = useQuery(q.shell())
  const { theme, setTheme } = useTheme()
  const user = data?.user
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" className="h-11 data-[state=open]:bg-sidebar-accent">
              <Suspense
                fallback={
                  <>
                    <Skeleton className="size-7 shrink-0 rounded-full" />
                    <span className="flex min-w-0 flex-col gap-1">
                      <Skeleton className="h-3.5 w-20" />
                      <Skeleton className="h-3 w-12 opacity-60" />
                    </span>
                  </>
                }
              >
                <UserName />
              </Suspense>
              <ChevronsUpDown className="ml-auto text-muted-foreground" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-60" side="top" align="start" sideOffset={6}>
            <DropdownMenuLabel className="flex flex-col">
              <span className="text-sm font-medium">{user?.name}</span>
              <span className="text-xs font-normal text-muted-foreground">github.com/{user?.github}</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link to="/account">
                <CircleUser />
                Account
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link to="/account/notifications">
                <Bell />
                Notifications
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link to="/settings">
                <Settings />
                Team settings
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href="https://github.com/forkrail/forkrail/blob/main/docs/deploying.md" target="_blank" rel="noreferrer">
                <BookOpen />
                Docs
              </a>
            </DropdownMenuItem>
            {user?.role === 'Owner' && (
              <DropdownMenuItem asChild>
                <Link to="/infrastructure">
                  <Server />
                  Infrastructure
                </Link>
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            {/* One row: three icons to pick from, the menu staying open. */}
            <div className="flex items-center gap-2 px-2 py-1.5 text-sm">
              <span className="text-muted-foreground">Theme</span>
              <Kbd className="text-2xs">T</Kbd>
              <div role="radiogroup" aria-label="Theme" className="ml-auto flex items-center gap-0.5 rounded-full border p-0.5">
                {THEMES.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    role="radio"
                    aria-checked={theme === t.value}
                    aria-label={t.label}
                    title={t.label}
                    onClick={() => setTheme(t.value)}
                    className={cn(
                      'flex size-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                      theme === t.value && 'bg-foreground/12 text-foreground shadow-xs',
                    )}
                  >
                    <t.icon className="size-3.5" />
                  </button>
                ))}
              </div>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={signOut}>
              <LogOut />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

/** A plain form post to the server's gate, which clears the session and goes to the sign-in page. */
function signOut() {
  const form = document.createElement('form')
  form.method = 'post'
  form.action = '/sign-out'
  document.body.append(form)
  form.submit()
}
