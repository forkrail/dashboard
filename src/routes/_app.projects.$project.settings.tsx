import { Suspense, useEffect, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery, useQueryClient, useSuspenseQuery } from '#/lib/react-query'
import { Info, Loader2, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'

import { openDeploymentAction, useDeploymentActions } from '#/components/actions'
import { CacheSettings } from '#/components/cache-view'
import { DeployHooksCard } from '#/components/deploy-hooks'
import { DrainsCard } from '#/components/drains-view'
import { useDomainChange } from '#/components/dialogs'
import { useProjectName } from '#/components/project-name'
import { GitRepositoryCard, RootDirectoryCard } from '#/components/git-repository'
import { FrameworkSelect } from '#/components/framework-select'
import { BuildSettingsFields, buildSettingsReady } from '#/components/build-settings'
import { BuiltWith } from '#/components/logos'
import { ProtectionCards } from '#/components/protection'
import { DeploymentSettingsCards } from '#/components/retention'
import { Page, PageHeader, runtimeLabel } from '#/components/common'
import { SaveButton, SettingCard, SettingsNav } from '#/components/settings'
import { SkewProtectionCard } from '#/components/skew-protection'
import { KeepWarmCard } from '#/components/keep-warm-card'
import { DEFAULT_MEMORY_MB, FunctionMemoryCard } from '#/components/function-memory'
import { FunctionRegionsCard } from '#/components/function-regions'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import { Input } from '#/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '#/components/ui/input-group'
import { Switch } from '#/components/ui/switch'
import { deleteProject, q, renameProject, saveFunctionSettings } from '#/lib/api'
import { projectNameProblem } from '#/lib/git'
import { AUTO, PRESETS, presetName } from '#/lib/presets'
import { NO_BUILD_SETTINGS, cleanBuildSettings, type BuildSettings } from '#/lib/build-settings'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import type { FunctionSettings } from '#/lib/data/types'
import { MAX_INFLIGHT, inflightLimit } from '#/lib/concurrency'
import { cn } from '#/lib/utils'
import { Bone, PageSkeleton, SettingsSkeleton } from '#/components/skeletons'

/** The page shows one section at a time, named in the address (`?section=git`). */
const SECTIONS = ['general', 'build', 'functions', 'git', 'deployments', 'protection', 'caches', 'drains', 'advanced'] as const
type Section = (typeof SECTIONS)[number]
const isSection = (v: unknown): v is Section => typeof v === 'string' && (SECTIONS as readonly string[]).includes(v)

export const Route = createFileRoute('/_app/projects/$project/settings')({
  // Caches can start its purge form with a tag or path picked from what's kept (Observability → Cache).
  validateSearch: (search: Record<string, unknown>): { section?: Section; tag?: string; path?: string } => {
    // Function regions were a section of their own: they're under Functions now.
    if (search.section === 'regions') return { section: 'functions' }
    if (!isSection(search.section) || search.section === 'general') return {}
    if (search.section !== 'caches') return { section: search.section }
    const picked = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 1024 ? v : undefined)
    return { section: 'caches', tag: picked(search.tag), path: picked(search.path) }
  },
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(q.settings(params.project))
    void context.queryClient.prefetchQuery(q.protection(params.project))
    void context.queryClient.prefetchQuery(q.deployHooks(params.project))
    void context.queryClient.prefetchQuery(q.retention(params.project))
  },
  pendingComponent: SettingsPending,
  component: SettingsPage,
})

/** forkrail's defaults, for a project that sets nothing. */
const DEFAULTS = { memoryMb: DEFAULT_MEMORY_MB, maxDurationS: 300, concurrent: true }

function SettingsPage() {
  const { project } = Route.useParams()
  const { section: chosen, tag, path } = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const { data } = useSuspenseQuery(q.settings(project))
  // Older links name a section by hash (`settings#git`): move it into the address the page reads.
  useEffect(() => {
    const hash = window.location.hash.slice(1)
    if (!chosen && isSection(hash)) void navigate({ search: hash === 'general' ? {} : { section: hash }, hash: '', replace: true })
  }, [chosen, navigate])
  if (!data) return null
  const p = data.project
  // A website with no function has no function settings.
  const site = p.runtime === 'static'
  const nav: { label: string; section: Section }[] = [
    { label: 'General', section: 'general' },
    { label: 'Build', section: 'build' },
    ...(site ? [] : [{ label: 'Functions', section: 'functions' as const }]),
    { label: 'Git', section: 'git' },
    { label: 'Deployments', section: 'deployments' },
    { label: 'Deployment Protection', section: 'protection' },
    { label: 'Caches', section: 'caches' },
    { label: 'Drains', section: 'drains' },
    { label: 'Advanced', section: 'advanced' },
  ]
  const section = nav.some((n) => n.section === chosen) ? chosen! : 'general'

  return (
    <Page>
      <PageHeader title="Project settings" />
      <div className="grid gap-6 md:grid-cols-[200px_minmax(0,1fr)] md:gap-10">
        <SettingsNav
          items={nav.map((n) => ({
            label: n.label,
            to: '/projects/$project/settings',
            params: { project },
            search: n.section === 'general' ? {} : { section: n.section },
            active: n.section === section,
          }))}
        />
        <div className="flex min-w-0 flex-col gap-6">
          {section === 'general' && (
            <>
              <ProjectNameCard
                key={`name:${p.title ?? ''}`}
                project={p.name}
                title={p.title}
                base={data.domains.find((d) => d.kind === 'forkrail' && d.name.startsWith(`${p.name}.`))?.name.slice(p.name.length + 1) ?? null}
              />

              <SettingCard
                title="Runtime"
                description="Detected from the project's files on each deployment."
                hint={
                  site
                    ? 'A static site: its files are served by the routers, with no function.'
                    : "The language's version comes from the project: .python-version or requires-python, engines.node, go.mod. Build sets its framework preset."
                }
              >
                <div className="flex flex-wrap items-center gap-3">
                  <Badge variant="outline" className="h-7 px-2.5 text-sm font-normal">
                    {site && !data.functions?.production?.framework ? 'Static site' : <BuiltWith runtime={p.runtime} framework={data.functions?.production?.framework} />}
                  </Badge>
                  <span className="font-mono text-xs text-muted-foreground">{p.entry}</span>
                </div>
              </SettingCard>

              <RootDirectoryCard key={`root:${p.git?.repo ?? ''}:${p.git?.root ?? ''}`} project={project} git={p.git ?? null} />
            </>
          )}

          {section === 'build' && data.functions && (
            <>
              <BuildCards key={`build:${data.functions.framework ?? ''}`} project={project} f={data.functions} />
              <BuildOutputCard key={`output:${JSON.stringify(data.functions.build ?? null)}`} project={project} f={data.functions} />
            </>
          )}

          {section === 'functions' && data.functions && !site && <FunctionCards project={project} f={data.functions} regions={data.project.regions} />}

          {section === 'git' && (
            <>
              <GitRepositoryCard key={`git:${p.git?.repo ?? ''}:${p.git?.branch ?? ''}`} project={project} git={p.git ?? null} now={data.now} />
              <DeployHooksCard key={`hooks:${p.git?.branch ?? ''}`} project={project} productionBranch={p.git?.branch ?? null} />
            </>
          )}

          {section === 'deployments' && (
            <Suspense fallback={<SettingsSkeleton cards={3} />}>
              <DeploymentSettingsCards project={project} />
            </Suspense>
          )}

          {section === 'protection' && (
            <Suspense fallback={<SettingsSkeleton cards={2} />}>
              <ProtectionCards project={project} />
            </Suspense>
          )}

          {section === 'caches' && <CacheSettings key={`${tag ?? ''}:${path ?? ''}`} project={project} next={data.functions?.production?.framework === 'Next.js'} pick={tag ? { mode: 'tag', value: tag } : path ? { mode: 'path', value: path } : null} />}

          {section === 'drains' && <DrainsCard project={project} />}

          {section === 'advanced' && (
            <>
              {data.functions && <SkewProtectionCard key={`skew:${JSON.stringify(data.functions.skew)}`} project={project} s={data.functions.skew} />}
              <DeleteProjectCard project={p.name} />
            </>
          )}
        </div>
      </div>
    </Page>
  )
}

/**
 * The name the project is shown by. Only that changes: its id stays in its
 * addresses (`<id>.<base>`, its deployments' and its branches'), in the
 * dashboard's own addresses and in everything stored of it. `base`: the
 * install's domain, from the project's built-in one, for offering
 * `<name>.<base>` as a domain too. Members' and owners'.
 */
function ProjectNameCard({ project, title, base }: { project: string; title?: string; base: string | null }) {
  const role = useRole()
  const client = useQueryClient()
  const navigate = useNavigate()
  const addDomain = useDomainChange()
  const allowed = changesProjects(role)
  // The titles' answer once it's in, which a rename sets at once; the settings' own until then.
  const current = useProjectName(project, title)
  const [name, setName] = useState(current)
  const [alsoDomain, setAlsoDomain] = useState(false)
  const [saving, setSaving] = useState(false)
  const ids = (useQuery(q.projectNames()).data ?? []).map((x) => x.name)
  const titles = useQuery(q.projectTitles()).data ?? {}
  const typed = name.trim()
  // Every other project's id and display name; its own id is how its original name is given back.
  const taken = [...ids.filter((id) => id !== project), ...Object.entries(titles).flatMap(([id, t]) => (id === project ? [] : [t]))]
  const problem = typed === project ? null : typed ? projectNameProblem(typed, taken) : 'A name, please.'
  const dirty = typed !== current
  // `<name>.<base>` is offered with a new name only, and not for the id, whose address it is already.
  const host = base && dirty && typed !== project && !problem ? `${typed}.${base}` : null

  const save = async (to: string, withDomain: boolean) => {
    setSaving(true)
    try {
      const r = await renameProject({ data: { project, name: to } })
      if (!r.ok) {
        toast.error("The name wasn't saved", { description: r.error, duration: 15_000 })
        return
      }
      const shown = r.result.name
      // Shown at once wherever the project is named. What the pages read again comes a moment
      // later: another server may hold the project's file from before the change for 2 seconds.
      client.setQueryData(q.projectTitles().queryKey, (old) => {
        const next = { ...(old ?? {}) }
        if (shown === project) delete next[project]
        else next[project] = shown
        return next
      })
      setTimeout(() => {
        for (const key of ['project-titles', 'project', 'settings', 'overview']) void client.invalidateQueries({ queryKey: [key] })
      }, 2_500)
      setName(shown)
      setAlsoDomain(false)
      toast.success(shown === project ? `${r.result.previous} has its original name again` : `${r.result.previous} is now ${shown}`, {
        description: `Its addresses stay ${base ? `${project}.${base}` : project}.`,
      })
      // The rename stands whatever happens here; a refused domain is toasted on its own.
      if (withDomain && shown !== project && base) {
        const added = await addDomain({ op: 'add', domain: `${shown}.${base}`, project }, `${shown}.${base} wasn't added`)
        if (added) {
          toast.success(`${added.name} is added`, {
            description: 'It serves production, as the project’s other domains do.',
            action: { label: 'Domains', onClick: () => void navigate({ to: '/projects/$project/domains', params: { project } }) },
          })
        }
      }
    } catch (e) {
      toast.error("The name wasn't saved", { description: (e as Error).message, duration: 15_000 })
    } finally {
      setSaving(false)
    }
  }

  const ready = allowed && dirty && !problem && !saving
  return (
    <SettingCard
      title="Project Name"
      description="The name you see in the dashboard and the terminal."
      hint={
        allowed ? (
          <>
            Its addresses and its id stay <span className="font-mono text-foreground">{project}</span>.
            {title && (
              <>
                {' '}
                <button type="button" className="font-medium text-foreground underline-offset-4 hover:underline disabled:opacity-50" disabled={saving} onClick={() => void save(project, false)}>
                  Reset to the original name
                </button>
              </>
            )}
          </>
        ) : (
          membersOnly(role, 'renaming a project')
        )
      }
      action={allowed ? <SaveButton busy={saving} dirty={dirty && !problem} onClick={() => void save(typed, alsoDomain)} /> : undefined}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) void save(typed, alsoDomain)
        }}
      >
        <Input
          value={name}
          onChange={(e) => setName(e.target.value.toLowerCase())}
          disabled={!allowed || saving}
          className="max-w-sm"
          aria-label="Project name"
          aria-invalid={dirty && !!problem}
          aria-describedby="project-name-problem"
          autoComplete="off"
          spellCheck={false}
          maxLength={40}
        />
        {dirty && problem && (
          <p id="project-name-problem" className="mt-2 text-xs text-error">
            {problem}
          </p>
        )}
        {allowed && host && (
          <label className="mt-3 flex w-fit items-center gap-2 text-xs text-muted-foreground">
            <Checkbox checked={alsoDomain} onCheckedChange={(v) => setAlsoDomain(v === true)} disabled={saving} />
            <span>
              Also add <span className="font-mono text-foreground">{host}</span> as a domain
            </span>
          </label>
        )}
      </form>
    </SettingCard>
  )
}

/** The dashboard's own project (deploy/aws/dashboard.sh): the control function refuses to delete it. */
const DASHBOARD_PROJECT = 'forkrail-web'

/** Delete the project: its name typed again, then everything of it goes. Members' and owners'. */
function DeleteProjectCard({ project }: { project: string }) {
  const role = useRole()
  const client = useQueryClient()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [working, setWorking] = useState(false)
  const dashboard = project === DASHBOARD_PROJECT
  const allowed = changesProjects(role)
  const shown = useProjectName(project)
  const close = () => {
    if (working) return
    setOpen(false)
    setTyped('')
  }
  const run = async () => {
    setWorking(true)
    try {
      const r = await deleteProject({ data: { project, confirm: typed } })
      if (!r.ok) {
        toast.error('Delete failed', { description: r.error, duration: 15_000 })
        return
      }
      const d = r.deleted
      toast.success(`${shown} is deleted`, {
        description: `${d.deployments} deployment${d.deployments === 1 ? '' : 's'}, ${d.domains.length} domain${d.domains.length === 1 ? '' : 's'} and ${d.env_vars} env var value${d.env_vars === 1 ? '' : 's'} went with it.`,
      })
      await navigate({ to: '/' })
      client.removeQueries({ predicate: (query) => JSON.stringify(query.queryKey).includes(`"${project}"`) })
      void client.invalidateQueries()
    } catch (e) {
      toast.error('Delete failed', { description: (e as Error).message, duration: 15_000 })
    } finally {
      setWorking(false)
    }
  }
  return (
    <>
      <SettingCard
        danger
        title="Delete project"
        description={`Deletes ${shown} and everything of it: its deployments, custom domains, schedules, env vars, functions in every region and stored files. Its addresses stop answering at once.`}
        hint={dashboard ? "This is the dashboard itself: it can't delete itself." : !allowed ? membersOnly(role, 'deleting a project') : "This can't be undone."}
        action={
          <Button variant="destructive" size="sm" disabled={dashboard || !allowed} onClick={() => setOpen(true)}>
            Delete project
          </Button>
        }
      />
      <Dialog open={open} onOpenChange={(v) => !v && close()}>
        <DialogContent className="sm:max-w-lg" showCloseButton={!working}>
          <DialogHeader>
            <DialogTitle>Delete {shown}</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>Every deployment, custom domain, schedule, env var and function of {shown} is deleted, and its addresses stop answering at once. Request logs already written are kept. This can't be undone.</p>
              </div>
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (typed === project && !working) void run()
            }}
          >
            <label className="text-sm" htmlFor="delete-confirm">
              Type <span className="font-mono font-medium text-foreground">{project}</span> to confirm
            </label>
            <Input id="delete-confirm" autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} disabled={working} autoFocus />
            <DialogFooter className="mt-4">
              <Button type="button" variant="outline" onClick={close} disabled={working}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={typed !== project || working}>
                {working ? (
                  <>
                    <Loader2 className="animate-spin" />
                    Deleting…
                  </>
                ) : (
                  'Delete project'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** The framework preset: found from the project's files, or chosen; vercel.json's `framework` wins. */
function BuildCards({ project, f }: { project: string; f: FunctionSettings }) {
  const client = useQueryClient()
  const role = useRole()
  const { data: list } = useQuery(q.deployments(project))
  const production = list?.deployments.find((d) => d.current)
  const saved = f.framework ?? AUTO
  // What production's build found, as a preset: shown in place of "detect automatically".
  const found = f.production?.framework && f.production.framework !== 'Other' ? f.production.framework : null
  const detected = found ? (PRESETS.find((p) => p.name === found)?.slug ?? null) : null
  const initial = saved === AUTO ? (detected ?? AUTO) : saved
  const [framework, setFramework] = useState(initial)
  const [saving, setSaving] = useState(false)

  const save = async (to: string = framework) => {
    setSaving(true)
    // The preset found stays found (null), so a change in the project's files is followed.
    const change = { framework: to === AUTO || (saved === AUTO && to === detected) ? null : to }
    try {
      const r = await saveFunctionSettings({ data: { project, ...change } })
      if (!r.ok) {
        toast.error("The framework preset wasn't saved", { description: r.error, duration: 15_000 })
        return
      }
      client.setQueryData(q.settings(project).queryKey, (old) => (old ? { ...old, functions: old.functions && { ...old.functions, ...change } } : old))
      void client.invalidateQueries({ queryKey: ['settings', project] })
      if (change.framework === null) setFramework(detected ?? AUTO)
      toast.success('Framework preset saved', {
        description: 'The next deployment builds with it.',
        action: production ? { label: 'Redeploy production', onClick: () => openDeploymentAction('redeploy', production) } : undefined,
        // With a button it stays long enough to be read and clicked.
        duration: production ? 12_000 : undefined,
      })
    } catch (e) {
      toast.error("The framework preset wasn't saved", { description: (e as Error).message, duration: 15_000 })
    } finally {
      setSaving(false)
    }
  }

  const builtWith = found ? `${found}, ` : ''
  const built = production ? `Production was built as ${production.runtime === 'static' ? `a static site${builtWith ? ` (${found})` : ''}` : `${builtWith}${runtimeLabel(production.runtime, f.production?.framework)}`}.` : 'No production deployment yet.'
  const hint =
    saved === AUTO ? (
      <span className="inline-flex items-start gap-1.5">
        <Info className="mt-px size-3.5 shrink-0" aria-hidden />
        <span>
          {detected ? `Detected from production's files (${f.production?.id}). ` : `${built} `}
          Each deployment detects it again unless you choose one.
        </span>
      </span>
    ) : (
      <>
        Set to {presetName(saved)}. {built}{' '}
        {changesProjects(role) && (
          <button type="button" className="font-medium text-foreground underline-offset-4 hover:underline disabled:opacity-50" disabled={saving} onClick={() => void save(AUTO)}>
            Detect it from the files again
          </button>
        )}
      </>
    )
  return (
    <SettingCard
      title="Framework Preset"
      description={
        <>
          How the project is built and where its server starts. Detected from its files unless you choose one; a vercel.json <code className="font-mono text-[0.92em]">framework</code> wins over this.
        </>
      }
      hint={hint}
      action={changesProjects(role) ? <SaveButton busy={saving} dirty={framework !== initial} onClick={() => void save()} /> : undefined}
    >
      <FrameworkSelect value={framework} onChange={setFramework} auto={detected ? null : production ? 'Detected at each deployment' : 'Detected at the first deployment'} />
    </SettingCard>
  )
}

/**
 * Build and Output Settings: the build command, output folder and install command,
 * each the framework preset's own until overridden, as Vercel's. A vercel.json
 * key of the same name wins over each.
 */
function BuildOutputCard({ project, f }: { project: string; f: FunctionSettings }) {
  const client = useQueryClient()
  const role = useRole()
  const { data: list } = useQuery(q.deployments(project))
  const production = list?.deployments.find((d) => d.current)
  const saved = f.build ?? NO_BUILD_SETTINGS
  const [build, setBuild] = useState<BuildSettings>(saved)
  const [saving, setSaving] = useState(false)
  // The placeholders follow the preset chosen, else the one production was built with.
  const found = f.production?.framework && f.production.framework !== 'Other' ? (PRESETS.find((p) => p.name === f.production?.framework)?.slug ?? null) : null
  const preset = f.framework ?? found ?? AUTO
  const dirty = JSON.stringify(cleanBuildSettings(build)) !== JSON.stringify(saved)
  const allowed = changesProjects(role)

  const save = async () => {
    setSaving(true)
    const next = cleanBuildSettings(build)
    try {
      const r = await saveFunctionSettings({ data: { project, build: next } })
      if (!r.ok) {
        toast.error("The build settings weren't saved", { description: r.error, duration: 15_000 })
        return
      }
      client.setQueryData(q.settings(project).queryKey, (old) => (old ? { ...old, functions: old.functions && { ...old.functions, build: next } } : old))
      void client.invalidateQueries({ queryKey: ['settings', project] })
      toast.success('Build settings saved', {
        description: 'The next deployment builds with them.',
        action: production ? { label: 'Redeploy production', onClick: () => openDeploymentAction('redeploy', production) } : undefined,
        duration: production ? 12_000 : undefined,
      })
    } catch (e) {
      toast.error("The build settings weren't saved", { description: (e as Error).message, duration: 15_000 })
    } finally {
      setSaving(false)
    }
  }

  return (
    <SettingCard
      id="build-output"
      title="Build and Output Settings"
      description={
        <>
          How the project is built and which folder is served. Each is the framework preset&rsquo;s own unless you override it; a vercel.json <code className="font-mono text-[0.92em]">buildCommand</code>, <code className="font-mono text-[0.92em]">outputDirectory</code> or{' '}
          <code className="font-mono text-[0.92em]">installCommand</code> wins over this.
        </>
      }
      hint={allowed ? 'Applies from the next deployment or redeploy.' : membersOnly(role, 'changing build settings')}
      action={allowed ? <SaveButton busy={saving} dirty={dirty && buildSettingsReady(build)} onClick={() => void save()} /> : undefined}
    >
      <BuildSettingsFields value={build} onChange={setBuild} preset={preset} disabled={!allowed || saving} idPrefix="settings-build" />
    </SettingCard>
  )
}

/** Memory, maxDuration and concurrent compute: the project's own, saved through the control function. */
function FunctionCards({ project, f, regions }: { project: string; f: FunctionSettings; regions: string[] }) {
  const client = useQueryClient()
  const { data: list } = useQuery(q.deployments(project))
  const production = list?.deployments.find((d) => d.current)
  const actions = useDeploymentActions()
  const [maxDuration, setMaxDuration] = useState(f.maxDurationS === null ? '' : String(f.maxDurationS))
  // On is the default: a project that turns it back on follows the default again (null).
  const [concurrent, setConcurrent] = useState(f.concurrent ?? DEFAULTS.concurrent)
  // Requests per instance with it on: empty is the routers' default.
  const [maxInflight, setMaxInflight] = useState(f.maxInflight == null ? '' : String(f.maxInflight))
  const [saving, setSaving] = useState<string | null>(null)

  const save = async (what: string, change: { memoryMb?: number | null; maxDurationS?: number | null; concurrent?: boolean | null; maxInflight?: number | null }) => {
    setSaving(what)
    try {
      const r = await saveFunctionSettings({ data: { project, ...change } })
      if (!r.ok) {
        toast.error(`${what} wasn't saved`, { description: r.error, duration: 15_000 })
        return
      }
      // Show what was saved at once; the page's other data reloads behind it.
      client.setQueryData(q.settings(project).queryKey, (old) => (old ? { ...old, functions: old.functions && { ...old.functions, ...change } } : old))
      void client.invalidateQueries({ queryKey: ['settings', project] })
      // Requests per instance alone needs no redeploy: the routers take it within seconds.
      const atOnce = Object.keys(change).every((k) => k === 'maxInflight')
      const redeploy = production && !atOnce
      toast.success(`${what} saved`, {
        description: atOnce ? 'Deployments running concurrent compute take it within seconds. No redeploy needed.' : 'The next deployment or redeploy uses it.',
        action: redeploy ? { label: 'Redeploy production', onClick: () => openDeploymentAction('redeploy', production) } : undefined,
        // With a button it stays long enough to be read and clicked.
        duration: redeploy ? 12_000 : undefined,
      })
    } catch (e) {
      toast.error(`${what} wasn't saved`, { description: (e as Error).message, duration: 15_000 })
    } finally {
      setSaving(null)
    }
  }

  // What the next deployment gets: production's vercel.json, else the project's setting, else the default;
  // at least what a function in its vercel.json asks for.
  const floor = f.pinned.floor
  const next = {
    memoryMb: Math.max(f.pinned.memoryMb ?? f.memoryMb ?? DEFAULTS.memoryMb, floor?.memoryMb ?? 0),
    maxDurationS: Math.max(f.pinned.maxDurationS ?? f.maxDurationS ?? DEFAULTS.maxDurationS, floor?.maxDurationS ?? 0),
    concurrent: f.pinned.concurrent ?? f.concurrent ?? DEFAULTS.concurrent,
  }
  const prod = f.production
  const differs = prod && (prod.memoryMb !== next.memoryMb || prod.maxDurationS !== next.maxDurationS || prod.concurrent !== next.concurrent)
  const duration = maxDuration === '' ? null : Number(maxDuration)
  const durationValid = duration === null || (Number.isInteger(duration) && duration >= 1 && duration <= 900)
  // Requests per instance: shown only once concurrent compute is saved as on (and the switch still is), by a server that knows it.
  const savedConcurrent = f.concurrent ?? DEFAULTS.concurrent
  const showInflight = f.maxInflight !== undefined && savedConcurrent && concurrent
  // Offered by memory, about one request per 50 MB: what runs now (production), else what the next deployment gets.
  const inflightMemoryMb = prod?.memoryMb ?? next.memoryMb
  const inflightMax = inflightLimit(inflightMemoryMb)
  const inflight = maxInflight === '' ? null : Number(maxInflight)
  const inflightValid = inflight === null || (Number.isInteger(inflight) && inflight >= MAX_INFLIGHT.MIN && inflight <= inflightMax)
  const concurrentDirty = concurrent !== savedConcurrent
  const inflightDirty = showInflight && inflight !== (f.maxInflight ?? null)
  const concurrentChange = {
    ...(concurrentDirty ? { concurrent: concurrent ? null : false } : {}),
    ...(inflightDirty && inflightValid ? { maxInflight: inflight } : {}),
  }
  const runs = (what: string, value: string) => (prod ? `Production runs ${value}.` : `No production deployment yet.`) + (what ? ` ${what}` : '')
  const pinnedNote = (value: number | boolean | null, shown: string) => (value === null ? '' : `Production's vercel.json sets ${shown}, which wins over this.`)

  return (
    <>
      <p className="text-sm text-muted-foreground">Function settings apply to the next deployment or redeploy. A deployment's vercel.json wins over them.</p>
      {differs && production && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-signal-line bg-signal-soft px-5 py-3.5 text-sm">
          <p className="min-w-0">
            Production runs {prod.memoryMb} MB, {prod.maxDurationS} s, {prod.concurrent ? 'concurrent compute' : 'one request per function'}. The next deployment gets {next.memoryMb} MB, {next.maxDurationS} s,{' '}
            {next.concurrent ? 'concurrent compute' : 'one request per function'}.
          </p>
          <Button size="sm" variant="outline" onClick={() => actions.open('redeploy', production)}>
            <RotateCcw />
            Redeploy production
          </Button>
        </div>
      )}

      <FunctionMemoryCard f={f} production={prod} busy={saving === 'Memory'} onSave={(memoryMb) => void save('Memory', { memoryMb })} />

      <SettingCard
        title="Max duration"
        description="How long a request may run. Counted from when the router has it, queueing included."
        hint={durationValid ? pinnedNote(f.pinned.maxDurationS, `${f.pinned.maxDurationS} s`) || runs('Up to 900 seconds.', `${prod?.maxDurationS} s`) : 'From 1 to 900 seconds.'}
        action={
          <SaveButton
            busy={saving === 'Max duration'}
            dirty={durationValid && duration !== f.maxDurationS}
            onClick={() => save('Max duration', { maxDurationS: duration })}
          />
        }
      >
        <InputGroup className="max-w-56">
          <InputGroupInput
            value={maxDuration}
            onChange={(e) => setMaxDuration(e.target.value.replace(/\D/g, '').slice(0, 3))}
            inputMode="numeric"
            placeholder={`Default (${DEFAULTS.maxDurationS})`}
            aria-label="Max duration in seconds"
            aria-invalid={!durationValid}
          />
          <InputGroupAddon align="inline-end">
            <InputGroupText>seconds</InputGroupText>
          </InputGroupAddon>
        </InputGroup>
      </SettingCard>

      <SettingCard
        title="Concurrent compute"
        description="Packs several requests into one running function, so idle waiting is shared and fewer requests hit a cold start."
        hint={pinnedNote(f.pinned.concurrent, `"fluid": ${f.pinned.concurrent}`) || 'Saves up to 50% over classic functions.'}
        action={
          <SaveButton
            busy={saving === 'Concurrent compute'}
            dirty={(concurrentDirty || inflightDirty) && (!inflightDirty || inflightValid)}
            onClick={() => save('Concurrent compute', concurrentChange)}
          />
        }
      >
        <div className="flex flex-col gap-4">
          <label className="flex items-center gap-2.5 text-sm font-medium">
            <Switch checked={concurrent} onCheckedChange={setConcurrent} aria-label="Concurrent compute" />
            {concurrent ? 'On' : 'Off: one request per function'}
          </label>
          {!concurrent && <p className="-mt-2 text-xs text-muted-foreground">For APIs that need each request on its own environment and outbound IP.</p>}
          {showInflight && (
            <div className="flex flex-col gap-2">
              <label htmlFor="max-inflight" className="text-xs font-medium text-muted-foreground">
                Max requests per instance
              </label>
              <InputGroup className="max-w-56">
                <InputGroupInput
                  id="max-inflight"
                  value={maxInflight}
                  onChange={(e) => setMaxInflight(e.target.value.replace(/\D/g, '').slice(0, 2))}
                  inputMode="numeric"
                  placeholder={`Default (${MAX_INFLIGHT.DEFAULT})`}
                  aria-invalid={!inflightValid}
                  aria-describedby="max-inflight-hint"
                />
                <InputGroupAddon align="inline-end">
                  <InputGroupText>at once</InputGroupText>
                </InputGroupAddon>
              </InputGroup>
              <p id="max-inflight-hint" className={cn('text-xs', inflightValid ? 'text-muted-foreground' : 'text-destructive')}>
                {inflightValid ? (
                  <>
                    Recommended at {inflightMemoryMb.toLocaleString('en-US')} MB: up to {inflightMax}
                    {inflightMax < MAX_INFLIGHT.MAX ? `. More memory allows more, up to ${MAX_INFLIGHT.MAX}.` : '.'}
                  </>
                ) : (
                  `From ${MAX_INFLIGHT.MIN} to ${inflightMax} at ${inflightMemoryMb.toLocaleString('en-US')} MB${inflightMax < MAX_INFLIGHT.MAX ? `; more memory allows up to ${MAX_INFLIGHT.MAX}` : ''}. For one request per instance, turn concurrent compute off.`
                )}
              </p>
              <p className="text-xs text-muted-foreground">
                How many requests one running instance takes at once. When every instance is full, another starts. A lower number keeps less traffic on each instance and its outbound IP. Applies within seconds, no redeploy.
              </p>
            </div>
          )}
        </div>
      </SettingCard>

      {f.regions && <FunctionRegionsCard project={project} r={f.regions} />}
      <KeepWarmCard project={project} f={f} regions={regions} memoryMb={prod?.memoryMb ?? next.memoryMb} />
      {actions.dialogs}
    </>
  )
}

function SettingsPending() {
  return (
    <PageSkeleton title="Project settings">
      <div className="grid gap-6 md:grid-cols-[200px_minmax(0,1fr)] md:gap-10">
        <div className="hidden flex-col gap-3 pt-2 md:flex">
          {['w-20', 'w-24', 'w-16', 'w-28'].map((w) => (
            <Bone key={w} className={w} />
          ))}
        </div>
        <SettingsSkeleton cards={3} />
      </div>
    </PageSkeleton>
  )
}
