import { useEffect, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronDown, FileCode2, Globe, Loader2, Rocket, Server, Terminal } from 'lucide-react'
import { toast } from 'sonner'

import { Copyable, Page, Soon } from '#/components/common'
import { HostingChoice, slugify } from '#/components/dialogs'
import { ImportRepository } from '#/components/import-repository'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { newProject } from '#/lib/api'
import { cn } from '#/lib/utils'

export const Route = createFileRoute('/_app/new')({
  head: () => ({ meta: [{ title: 'New project – forkrail' }] }),
  component: NewProject,
})

type Template = { id: string; icon: typeof Server; title: string; body: string; runtime: string; name: string; soon?: boolean }

/** Their files are in forkrail/forkrail's templates/ folder (crates/cli/src/templates.rs). */
const TEMPLATES: Template[] = [
  { id: 'fastapi', icon: Server, title: 'FastAPI', body: 'A Python API with an ASGI app in api/main.py.', runtime: 'Python 3.13', name: 'my-fastapi' },
  { id: 'node', icon: FileCode2, title: 'Node.js HTTP server', body: 'A plain node:http server in server.mjs. Express, Hono and Fastify work the same way.', runtime: 'Node.js 24', name: 'my-node-api' },
  { id: 'tanstack-start', icon: Globe, title: 'TanStack Start', body: 'A React site with server functions, server-rendered on Lambda, static files from S3.', runtime: 'Node.js 24', name: 'my-site', soon: true },
]

const VALID = /^[a-z0-9-]{1,40}$/

function NewProject() {
  const [name, setName] = useState('')
  const [hosting, setHosting] = useState<'own-aws' | 'forkrail-cloud'>('own-aws')
  const slug = slugify(name)
  // Once a repository is chosen its form has the page: the CLI's card folds to its heading, and opens again if asked.
  const [importing, setImporting] = useState(false)
  const [cliOpen, setCliOpen] = useState(false)
  const folded = importing && !cliOpen
  const [creating, setCreating] = useState(false)
  const [template, setTemplate] = useState<Template | null>(null)
  const navigate = useNavigate()
  const client = useQueryClient()
  const flag = slug && slug !== 'my-api' ? ` --project ${slug}` : ''

  const create = async () => {
    setCreating(true)
    try {
      const r = await newProject({ data: { project: slug } })
      if (!r.ok) {
        toast.error(`${slug} wasn't created`, { description: r.error, duration: 15_000 })
        return
      }
      void client.invalidateQueries()
      toast.success(`${r.project} is created`, { description: `Deploy it with forkrail deploy --project ${r.project}.` })
      await navigate({ to: '/projects/$project', params: { project: r.project } })
    } catch (e) {
      toast.error(`${slug} wasn't created`, { description: (e as Error).message, duration: 15_000 })
    } finally {
      setCreating(false)
    }
  }

  return (
    <Page className="max-w-[1080px]">
      <div className="mb-8">
        <h1 className="display text-3xl">New project</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">Deploy an API or a site from your terminal, or import a Git repository. Your vercel.json works as it is.</p>
      </div>

      <div className={cn('grid gap-4', folded ? 'lg:grid-cols-[minmax(0,1fr)_18rem]' : 'lg:grid-cols-2')}>
        <section className="overflow-hidden rounded-2xl bg-card shadow-card lg:self-start">
          <div className="border-b px-5 py-4">
            <h2 className="title">Import a Git repository</h2>
            <p className="mt-1 text-sm text-muted-foreground">Every push deploys: the production branch to production, other branches to previews.</p>
          </div>
          <div className="p-5">
            <ImportRepository
              onChosen={(chosen) => {
                setImporting(chosen)
                setCliOpen(false)
              }}
            />
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl bg-card shadow-card lg:self-start">
          {importing ? (
            <button
              type="button"
              onClick={() => setCliOpen((open) => !open)}
              aria-expanded={cliOpen}
              aria-controls="deploy-from-cli"
              className={cn('flex w-full items-start justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-muted/40', cliOpen && 'border-b')}
            >
              <span>
                <span className="title block">Deploy from the CLI</span>
                <span className="mt-1 block text-sm text-muted-foreground">{cliOpen ? 'Your vercel.json is read as it is: nothing to change.' : 'Or deploy from your terminal instead.'}</span>
              </span>
              <ChevronDown className={cn('mt-1 size-4 shrink-0 text-muted-foreground transition-transform', cliOpen && 'rotate-180')} />
            </button>
          ) : (
            <div className="border-b px-5 py-4">
              <h2 className="title">Deploy from the CLI</h2>
              <p className="mt-1 text-sm text-muted-foreground">Your vercel.json is read as it is: nothing to change.</p>
            </div>
          )}
          <form
            id="deploy-from-cli"
            hidden={folded}
            className={cn('flex-col gap-5 p-5', folded ? 'hidden' : 'flex')}
            onSubmit={(e) => {
              e.preventDefault()
              if (VALID.test(slug) && !creating) void create()
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="project-name">Project name</Label>
              <Input id="project-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="my-api" />
              <p className="text-xs text-muted-foreground">{slug ? `${slug}.forkrail.com` : 'Becomes <name>.forkrail.com'}</p>
            </div>
            <div className="grid gap-2">
              <Label>Where it runs</Label>
              <HostingChoice value={hosting} onChange={setHosting} />
            </div>
            <div className="grid gap-2">
              <Label>Then, in the project's folder</Label>
              <div className="rounded-xl border bg-code px-3 py-2.5 font-mono text-xs leading-relaxed">
                <p className="flex items-center justify-between gap-2">
                  <span>
                    <span className="text-subtle select-none">$ </span>forkrail deploy{flag}
                  </span>
                  <Copyable text={`forkrail deploy${flag}`} display={<span className="text-xs text-muted-foreground">a preview</span>} mono={false} />
                </p>
                <p className="flex items-center justify-between gap-2">
                  <span>
                    <span className="text-subtle select-none">$ </span>forkrail deploy{flag} --prod
                  </span>
                  <Copyable text={`forkrail deploy${flag} --prod`} display={<span className="text-xs text-muted-foreground">production</span>} mono={false} />
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Button type="submit" disabled={!VALID.test(slug) || creating}>
                {creating ? <Loader2 className="animate-spin" /> : <Terminal />}
                Create project
              </Button>
              <span className="text-xs text-muted-foreground">Or skip this: the first forkrail deploy creates it.</span>
            </div>
          </form>
        </section>
      </div>

      <h2 className="mt-10 mb-3 title">Start from a template</h2>
      <div className="grid gap-4 md:grid-cols-3">
        {TEMPLATES.map((t) => (
          <button
            key={t.id}
            type="button"
            disabled={t.soon}
            onClick={() => setTemplate(t)}
            className="group flex flex-col items-start gap-3 rounded-2xl bg-card p-4 text-left shadow-card outline-none transition-shadow hover:ring-1 hover:ring-foreground/20 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:ring-0"
          >
            <span className="flex size-9 items-center justify-center rounded-lg border bg-muted">
              <t.icon className="size-4" />
            </span>
            <span>
              <span className="flex items-center gap-2 text-sm font-medium">
                {t.title}
                {t.soon && <Soon />}
              </span>
              <span className="mt-1 block text-sm text-muted-foreground">{t.body}</span>
            </span>
            <span className="mt-auto text-xs text-subtle">{t.runtime}</span>
          </button>
        ))}
      </div>
      <TemplateDialog template={template} onClose={() => setTemplate(null)} />
    </Page>
  )
}

/** Name a project started from a template; its production deployment builds at once. */
function TemplateDialog({ template, onClose }: { template: Template | null; onClose: () => void }) {
  const [name, setName] = useState('')
  const [working, setWorking] = useState(false)
  const navigate = useNavigate()
  const client = useQueryClient()
  const slug = slugify(name)
  useEffect(() => {
    if (template) setName(template.name)
  }, [template])

  const deploy = async (t: Template) => {
    setWorking(true)
    try {
      const r = await newProject({ data: { project: slug, template: t.id } })
      if (!r.ok) {
        toast.error(`${slug} wasn't created`, { description: r.error, duration: 15_000 })
        return
      }
      void client.invalidateQueries()
      onClose()
      if (r.deployment) {
        toast.success(`${r.project} is created`, { description: `The ${t.title} template is building for production.` })
        await navigate({ to: '/projects/$project/deployments/$id', params: { project: r.project, id: r.deployment } })
      } else {
        toast.warning(`${r.project} is created, but the template's deployment didn't start`, { description: r.deployError ?? undefined, duration: 20_000 })
        await navigate({ to: '/projects/$project', params: { project: r.project } })
      }
    } catch (e) {
      toast.error(`${slug} wasn't created`, { description: (e as Error).message, duration: 15_000 })
    } finally {
      setWorking(false)
    }
  }

  return (
    <Dialog
      open={!!template}
      onOpenChange={(open) => {
        if (!open && !working) onClose()
      }}
    >
      {template && (
        <DialogContent className="sm:max-w-md">
          <form
            className="flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault()
              if (VALID.test(slug) && !working) void deploy(template)
            }}
          >
            <DialogHeader>
              <DialogTitle>New project from {template.title}</DialogTitle>
              <DialogDescription>Its files are built and deployed to production now. The deployment's Source shows them.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <Label htmlFor="template-name">Project name</Label>
              <Input id="template-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
              <p className="text-xs text-muted-foreground">{slug ? `${slug}.forkrail.com` : 'Becomes <name>.forkrail.com'}</p>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose} disabled={working}>
                Cancel
              </Button>
              <Button type="submit" disabled={!VALID.test(slug) || working}>
                {working ? <Loader2 className="animate-spin" /> : <Rocket />}
                Deploy
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      )}
    </Dialog>
  )
}
