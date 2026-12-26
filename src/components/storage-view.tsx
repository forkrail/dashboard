/*
 * Storage: the install's stores, in one list, as Vercel's Storage page has
 * them: its own Files (files-view.tsx) and Edge Config (edge-config-view.tsx)
 * stores, and databases made at providers in your own accounts there
 * (databases-view.tsx). One Create dialog makes any of them.
 */

import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'

import { PageHeader, Panel, Tag } from '#/components/common'
import { CreateDatabaseDialog, ProviderChoices, ProviderLogo, runBy } from '#/components/databases-view'
import { CreateDialog as CreateEdgeConfigDialog } from '#/components/edge-config-view'
import { CreateFilesDialog } from '#/components/files-view'
import { ProjectName } from '#/components/project-name'
import { STORE_KINDS, type StoreKind, StoreIcon, StoreStatus } from '#/components/storage-ui'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { Button } from '#/components/ui/button'
import { q } from '#/lib/api'
import type { DbLink, DbPartner } from '#/lib/databases'
import type { FilesAccess } from '#/lib/files'
import { ago, useNow } from '#/lib/format'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'

type Row = { kind: StoreKind; id: string; name: string; projects: string[]; at: string; paused?: boolean; access?: FilesAccess; by?: string; partner?: DbPartner }

/** What's being made: the chooser, one of the install's own stores, or a database at a provider (`back` to the chooser). */
type Making = null | 'choose' | 'files' | 'edge-config' | { partner: DbPartner; back: boolean }

export function StorageList() {
  const { data: ec } = useSuspenseQuery(q.edgeConfigs())
  const { data: files } = useSuspenseQuery(q.filesStores())
  const { data: dbs } = useSuspenseQuery(q.databases())
  const now = useNow(Math.min(ec.now, files.now, dbs.now), 60_000)
  const role = useRole()
  const may = changesProjects(role)
  const [creating, setCreating] = useState<Making>(null)
  const rows: Row[] = [
    ...files.stores.map((s): Row => ({ kind: 'files', id: s.id, name: s.name, projects: s.projects.map((c) => c.project), at: s.createdAt, paused: s.paused, access: s.access })),
    ...ec.stores.map((s): Row => ({ kind: 'edge-config', id: s.id, name: s.name, projects: s.projects.map((c) => c.project), at: s.updatedAt })),
    ...dbs.databases.map((d): Row => ({ kind: d.kind, id: d.id, name: d.name, projects: d.projects.map((c) => c.project), at: d.createdAt, by: runBy(d), partner: d.partner })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  return (
    <>
      <PageHeader
        title="Storage"
        description="Files for uploads and assets, Edge Config for settings, and Postgres, Redis and SQLite databases for your apps’ data."
        actions={
          may && (
            <Button onClick={() => setCreating('choose')}>
              <Plus />
              Create
            </Button>
          )
        }
      />
      {!may && role && <p className="-mt-4 mb-6 max-w-2xl text-xs text-muted-foreground">{membersOnly(role, 'making and changing stores')}</p>}
      {rows.length === 0 ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {(['files', 'edge-config'] as const).map((kind) => (
            <Kind key={kind} kind={kind} onCreate={may ? () => setCreating(kind) : undefined} />
          ))}
          <Panel className="px-5 py-5 sm:col-span-2">
            <p className="text-base font-semibold">Databases</p>
            <p className="mt-1 mb-4 max-w-2xl text-sm text-muted-foreground">
              Postgres, Redis and SQLite, made in your own account at a provider, who bills it. Connect a project and its env vars are set, with the usual names, such as DATABASE_URL.
            </p>
            {may ? <ProviderChoices links={dbs.links} onPick={(partner) => setCreating({ partner, back: false })} /> : <p className="text-sm text-muted-foreground">No databases yet.</p>}
          </Panel>
        </div>
      ) : (
        <div className="scroll-thin overflow-x-auto rounded-2xl bg-card shadow-card">
          <table className="w-full text-left text-sm sm:min-w-[640px]">
            <thead>
              <tr className="border-b text-xs text-muted-foreground">
                <th className="py-2.5 pr-3 pl-5 font-medium">Name</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 font-medium max-sm:hidden">Projects</th>
                <th className="py-2.5 pr-5 pl-3 font-medium max-sm:hidden">Updated</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b last:border-0 hover:bg-muted/60">
                  <td className="py-3 pr-3 pl-5">
                    <span className="flex items-center gap-3">
                      {r.partner ? <ProviderLogo partner={r.partner} size="sm" /> : <StoreIcon kind={r.kind} size="sm" />}
                      <span className="min-w-0">
                        {r.partner ? (
                          <Link to="/storage/databases/$db" params={{ db: r.id }} className="font-medium underline-offset-4 hover:underline">
                            {r.name}
                          </Link>
                        ) : r.kind === 'files' ? (
                          <Link to="/storage/files/$store" params={{ store: r.id }} className="font-medium underline-offset-4 hover:underline">
                            {r.name}
                          </Link>
                        ) : (
                          <Link to="/storage/edge-config/$store" params={{ store: r.id }} className="font-medium underline-offset-4 hover:underline">
                            {r.name}
                          </Link>
                        )}
                        <span className="block text-xs text-muted-foreground">
                          {STORE_KINDS[r.kind].label}
                          {r.access === 'private' && ' · Private'}
                          {r.by && ` · ${r.by}`}
                        </span>
                      </span>
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <StoreStatus paused={r.paused} />
                  </td>
                  <td className="px-3 py-3 max-sm:hidden">
                    {r.projects.length === 0 ? (
                      <span className="text-subtle">–</span>
                    ) : (
                      <span className="flex flex-wrap gap-1">
                        {r.projects.map((p) => (
                          <Tag key={p}>
                            <ProjectName id={p} />
                          </Tag>
                        ))}
                      </span>
                    )}
                  </td>
                  <td className="py-3 pr-5 pl-3 text-muted-foreground max-sm:hidden">{ago(Date.parse(r.at), now)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating === 'choose' && <CreateStoreDialog links={dbs.links} onChoose={setCreating} onClose={() => setCreating(null)} />}
      {creating === 'files' && <CreateFilesDialog onClose={() => setCreating(null)} />}
      {creating === 'edge-config' && <CreateEdgeConfigDialog onClose={() => setCreating(null)} />}
      {typeof creating === 'object' && creating && (
        <CreateDatabaseDialog partner={creating.partner} onBack={creating.back ? () => setCreating('choose') : undefined} onClose={() => setCreating(null)} />
      )}
    </>
  )
}

function Kind({ kind, onCreate }: { kind: StoreKind; onCreate?: () => void }) {
  const k = STORE_KINDS[kind]
  return (
    <Panel className="flex flex-col items-start px-5 py-5">
      <StoreIcon kind={kind} size="lg" />
      <p className="mt-4 text-base font-semibold">{k.label}</p>
      <p className="mt-1 text-sm text-muted-foreground">{k.text}</p>
      {onCreate && (
        <Button className="mt-4" variant="outline" size="sm" onClick={onCreate}>
          <Plus />
          Create store
        </Button>
      )}
    </Panel>
  )
}

/**
 * What to make, as Vercel's Storage asks it: the install's own stores first,
 * then databases by provider, each with its logo, going on to that provider's
 * own setup.
 */
function CreateStoreDialog({ links, onChoose, onClose }: { links: DbLink[]; onChoose: (m: Making) => void; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Create</DialogTitle>
          <DialogDescription>Store files and settings on this install, or make a database at a provider.</DialogDescription>
        </DialogHeader>
        <section>
          <h3 className="mb-2 text-xs font-medium text-muted-foreground">Storage</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {(['files', 'edge-config'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => onChoose(kind)}
                className="group flex items-start gap-3 rounded-xl border bg-card px-3 py-3 text-left transition-colors hover:border-foreground/30 hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <StoreIcon kind={kind} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{STORE_KINDS[kind].label}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{STORE_KINDS[kind].text}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
        <section>
          <h3 className="mb-2 text-xs font-medium text-muted-foreground">Databases</h3>
          <ProviderChoices links={links} onPick={(partner) => onChoose({ partner, back: true })} />
          <p className="mt-3 text-xs text-muted-foreground">Made in your own account at the provider, who bills it.</p>
        </section>
      </DialogContent>
    </Dialog>
  )
}
