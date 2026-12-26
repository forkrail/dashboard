import { useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { Activity, Camera, ChartNoAxesColumn, Crosshair, Database, Eye, EyeOff, FolderPlus, Globe, Layers, LayoutGrid, Logs, Moon, Settings, Sun, Variable } from 'lucide-react'

import { q } from '#/lib/api'
import { useTheme } from '#/lib/theme'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '#/components/ui/command'
import {  } from './common'
import { ProjectLogo } from './project-logo'
import { toggleBlur, toggleDemo, toggleWatched, useViewMode } from './demo'
import { startPicking } from './blur'
import { takeScreenshot } from './screenshot'
import { watched } from '#/lib/view-mode'
import { useProjectTitles } from './project-name'

const PAGES = [
  { to: '/', label: 'Projects', icon: LayoutGrid },
  { to: '/deployments', label: 'Deployments', icon: Layers },
  { to: '/logs', label: 'Logs', icon: Logs },
  { to: '/observability', label: 'Observability', icon: Activity },
  { to: '/domains', label: 'Domains', icon: Globe },
  { to: '/environment-variables', label: 'Environment variables', icon: Variable },
  { to: '/storage', label: 'Storage', icon: Database },
  { to: '/usage', label: 'Usage', icon: ChartNoAxesColumn },
  { to: '/settings', label: 'Settings', icon: Settings },
] as const

export function CommandMenu({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const navigate = useNavigate()
  const { data: projects = [] } = useQuery(q.projectNames())
  const title = useProjectTitles()
  const { resolved, toggle } = useTheme()
  const view = useViewMode()
  const run = (fn: () => void) => () => {
    onOpenChange(false)
    fn()
  }

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Find" description="Find a project or page" className="sm:max-w-xl">
      <Command filter={(value, search) => (value.toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0)}>
        <CommandInput placeholder="Find a project, page or action…" />
        <CommandList className="max-h-[min(60vh,440px)]">
          <CommandEmpty>Nothing matches.</CommandEmpty>
          <CommandGroup heading="Projects">
            {projects.map((p) => (
              // Found by either name: the one it's shown by, or its id, which its addresses keep.
              <CommandItem key={p.name} value={`project ${title(p.name)} ${p.name} ${p.domain}`} onSelect={run(() => navigate({ to: '/projects/$project', params: { project: p.name } }))}>
                <ProjectLogo name={p.name} className="size-5 text-2xs" />
                <span>{title(p.name)}</span>
                <span className="truncate text-xs text-muted-foreground">{p.domain}</span>
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Pages">
            {PAGES.map((p) => (
              <CommandItem key={p.to} value={`page ${p.label}`} onSelect={run(() => navigate({ to: p.to }))}>
                <p.icon />
                {p.label}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Actions">
            <CommandItem value="action new project create" onSelect={run(() => navigate({ to: '/new' }))}>
              <FolderPlus />
              New project
            </CommandItem>
            <CommandItem value="action theme dark light toggle" onSelect={run(toggle)}>
              {resolved === 'dark' ? <Sun /> : <Moon />}
              Switch to {resolved === 'dark' ? 'light' : 'dark'} theme
              <CommandShortcut>theme</CommandShortcut>
            </CommandItem>
            <CommandItem value="action demo values mode recording hide fake names privacy" onSelect={run(() => toggleDemo(view))}>
              {view.mode === 'demo' ? <Eye /> : <EyeOff />}
              Turn {view.mode === 'demo' ? 'off' : 'on'} demo values
            </CommandItem>
            <CommandItem value="action blur recording hide cover names privacy" onSelect={run(() => toggleBlur(view))}>
              {view.blur ? <Eye /> : <EyeOff />}
              Turn {view.blur ? 'off' : 'on'} blur
            </CommandItem>
            <CommandItem value="action screenshot visible window picture capture image" onSelect={run(() => takeScreenshot('visible'))}>
              <Camera />
              Screenshot of what&apos;s visible
            </CommandItem>
            <CommandItem value="action screenshot full page whole picture capture long image" onSelect={run(() => takeScreenshot('full'))}>
              <Camera />
              Screenshot of the full page
            </CommandItem>
            <CommandItem value="action demo and recording settings account names opacity" onSelect={run(() => navigate({ to: '/account/demo' }))}>
              <Settings />
              Demo and recording settings
            </CommandItem>
            {view.blur && (
              <CommandItem value="action pick what to hide blur recording" onSelect={run(startPicking)}>
                <Crosshair />
                Pick what to hide
              </CommandItem>
            )}
            {watched(view) && (
              <CommandItem value="action show real names demo blur off" onSelect={run(() => toggleWatched(view))}>
                <Eye />
                Show real names
                <CommandShortcut>H</CommandShortcut>
              </CommandItem>
            )}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
