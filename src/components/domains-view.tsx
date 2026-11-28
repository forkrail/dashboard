/*
 * Domains: whether each one's live DNS points here (its configuration), its
 * certificate, shown apart and quietly, and the records to set when something
 * is left to do. Changes (add, edit what it does, check again, remove) go
 * through the control function (`domainsOp`); the list is read from S3
 * (`fetchDomains`), asked again every 2.5 s while a domain isn't done and
 * every 30 s after, never in a background tab.
 */

import { useEffect, useState } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { useSuspenseQuery } from '@tanstack/react-query'
import {
  ArrowUpRight,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CornerDownRight,
  Ellipsis,
  GitBranch,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  TriangleAlert,
} from 'lucide-react'
import { toast } from 'sonner'

import { q } from '#/lib/api'
import type { Domain, DomainRecord } from '#/lib/data/types'
import { withChanges } from '#/lib/domain-changes'
import { domainAnchor } from '#/lib/domains'
import { ago, dateTime, day, useNow } from '#/lib/format'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '#/components/ui/collapsible'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import { InputGroup, InputGroupAddon, InputGroupInput } from '#/components/ui/input-group'
import { Copyable, PageHeader, Segmented, Tag } from './common'
import { PersonAvatar, ProjectLogo } from './project-logo'
import { ProjectName, useProjectTitles } from './project-name'
import { AddDomainDialog, EditDomainDialog, useDomainChange } from './dialogs'
import { ConfirmDialog } from './staged'

/* ── how a domain stands ─────────────────────────────────────── */

/** For this long after Check again, the page waits for the router's answer. Before routers report at all, only for the live DNS look. */
const CHECK_WAIT_MS = 2 * 60_000
const LOOK_WAIT_MS = 20_000

/** Whether a check was asked for and the router hasn't answered it yet. */
function checking(d: Domain, now: number) {
  if (d.checkRequestedAt === null) return false
  const since = now - d.checkRequestedAt
  return d.check ? since < CHECK_WAIT_MS && d.check.at < d.checkRequestedAt : since < LOOK_WAIT_MS
}

/** Nothing left to wait for: DNS points here and its certificate is issued (a failed renewal is shown, not waited on). */
const done = (d: Domain) => d.kind === 'forkrail' || (d.config === 'valid' && (d.certificate === 'issued' || d.certificate === 'renewal-failed'))

/** How often to ask again: every 2.5 s while a domain isn't done or a check waits for its answer, every 30 s after. */
function pollEvery(domains: Domain[]) {
  const now = Date.now()
  return domains.some((d) => !done(d) || checking(d, now)) ? 2_500 : 30_000
}

/**
 * Where the domain stands, in one tag: its DNS being looked up, wrong, right
 * with its certificate being generated, or done.
 */
function ConfigTag({ d, short }: { d: Domain; short?: boolean }) {
  if (d.config === 'checking') {
    return (
      <Tag>
        <Loader2 className="animate-spin" />
        {short ? 'Checking' : 'Checking DNS…'}
      </Tag>
    )
  }
  if (d.config === 'invalid') {
    return (
      <Tag tone="error">
        <CircleAlert />
        {short ? 'Invalid' : 'Invalid configuration'}
      </Tag>
    )
  }
  if (d.kind === 'custom' && (d.certificate === 'pending' || d.certificate === 'none')) {
    return (
      <Tag tone="signal">
        <Loader2 className="animate-spin" />
        {short ? 'Certificate…' : 'Getting certificate…'}
      </Tag>
    )
  }
  return (
    <Tag tone="success">
      <CircleCheck />
      {short ? 'Valid' : 'Valid configuration'}
    </Tag>
  )
}

/** The certificate, quietly: a few words beside the domain, its details on hover. */
function CertNote({ d, now }: { d: Domain; now: number }) {
  // The router looks every `every` seconds but rewrites its status only when something changes.
  const looked = d.check
    ? d.check.every
      ? `Checked every ${d.check.every < 60 ? `${d.check.every} s` : `${Math.round(d.check.every / 60)} min`}`
      : `Checked ${ago(d.check.at, now)}${d.check.next && d.check.next > now ? `, next ${dateTime(d.check.next)}` : ''}`
    : undefined
  const about = [d.cert ? `${d.cert.issuer}, until ${dateTime(d.cert.expiresAt)}` : undefined, looked].filter(Boolean).join('. ') || undefined
  switch (d.certificate) {
    case 'issued':
      return (
        <span className="inline-flex items-center gap-1" title={about}>
          <ShieldCheck className="size-3.5" />
          {d.cert ? `Certificate until ${day(d.cert.expiresAt)}` : 'Certificate issued'}
        </span>
      )
    case 'pending':
      return (
        <span className="inline-flex items-center gap-1" title={about}>
          <Loader2 className="size-3.5 animate-spin" />
          Certificate pending
        </span>
      )
    case 'renewal-failed':
      return (
        <span className="inline-flex items-center gap-1 font-medium text-error" title={about}>
          <ShieldAlert className="size-3.5" />
          Renewal failed{d.cert ? `, expires ${day(d.cert.expiresAt)}` : ''}
        </span>
      )
    case 'none':
      return (
        <span className="inline-flex items-center gap-1" title={about}>
          <ShieldOff className="size-3.5" />
          No certificate yet
        </span>
      )
  }
}

/** What a domain does, in a few words. */
function ModeLine({ d }: { d: Domain }) {
  const m = d.mode
  if (m.kind === 'redirect') {
    return (
      <span className="inline-flex min-w-0 items-center gap-1">
        <CornerDownRight className="size-3.5 shrink-0" />
        Redirects to <span className="truncate font-medium text-foreground">{m.to}</span>
        <span className="tnum">({m.status})</span>
      </span>
    )
  }
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      {m.kind === 'branch' ? <GitBranch className="size-3.5 shrink-0" /> : <Globe className="size-3.5 shrink-0" />}
      {m.kind === 'branch' ? (
        <>
          Branch <span className="truncate font-mono text-foreground">{m.branch}</span>
        </>
      ) : d.kind === 'forkrail' ? (
        'Built in'
      ) : (
        'Production'
      )}
      {/* Its project has only previews so far: nothing answers here until one goes to production. */}
      {m.kind === 'production' && !d.serves && <span className="whitespace-nowrap text-subtle">· no production deployment yet</span>}
    </span>
  )
}

/* ── the page ────────────────────────────────────────────────── */

type Actions = {
  may: boolean
  mayCheck: boolean
  /** The domain whose check is being asked for. */
  asking: string | null
  check: (d: Domain) => void
  edit: (d: Domain) => void
  remove: (d: Domain) => void
}

export function DomainsView({ project }: { project?: string }) {
  const { data: answered } = useSuspenseQuery({
    ...q.domains(project),
    refetchInterval: (query) => pollEvery(withChanges(query.state.data?.domains ?? [], project)),
    refetchIntervalInBackground: false,
  })
  // A domain just added or removed here shows as such, whatever server answered last.
  const data = { ...answered, domains: withChanges(answered.domains, project) }
  const now = useNow(data.now, 5_000)
  const role = useRole()
  const may = changesProjects(role)
  const mayCheck = role !== 'Viewer'
  const change = useDomainChange()
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<Domain | null>(null)
  const [removing, setRemoving] = useState<Domain | null>(null)
  const [asking, setAsking] = useState<string | null>(null)

  const check = async (d: Domain) => {
    setAsking(d.name)
    const r = await change({ op: 'check', domain: d.name }, `${d.name} wasn't checked`)
    setAsking(null)
    if (r) toast.success(`Checking ${d.name}`, { description: 'Its DNS and certificate, within seconds.' })
  }
  const actions: Actions = { may, mayCheck, asking, check, edit: setEditing, remove: setRemoving }

  // A link to one domain (from the team's list, or after adding it) opens at its card, lit.
  const lit = useRouterState({ select: (s) => s.location.hash.replace(/^#/, '') })
  const shown = data.domains.some((d) => domainAnchor(d.name) === lit)
  useEffect(() => {
    if (lit && shown) document.getElementById(lit)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [lit, shown])

  return (
    <>
      <PageHeader
        title="Domains"
        description={project ? 'Production, a branch or a redirect, on your own domains.' : 'Every domain across your projects.'}
        actions={
          may && (
            <Button onClick={() => setAdding(true)}>
              <Plus />
              Add domain
            </Button>
          )
        }
      />
      {!may && role && <p className="-mt-4 mb-6 max-w-2xl text-xs text-muted-foreground">{membersOnly(role, 'adding and changing domains')}</p>}
      {project ? (
        <ProjectDomains project={project} domains={data.domains} now={now} actions={actions} lit={lit} onAdd={() => setAdding(true)} />
      ) : (
        <TeamDomains domains={data.domains} now={now} actions={actions} />
      )}
      <AddDomainDialog open={adding} onOpenChange={setAdding} project={project} />
      {editing && <EditDomainDialog d={editing} domains={data.domains} onClose={() => setEditing(null)} />}
      {removing && <RemoveDialog d={removing} domains={data.domains} onClose={() => setRemoving(null)} />}
    </>
  )
}

function ProjectDomains({ project, domains, now, actions, lit, onAdd }: { project: string; domains: Domain[]; now: number; actions: Actions; lit: string; onAdd: () => void }) {
  const custom = domains.filter((d) => d.kind === 'custom')
  return (
    <div className="flex flex-col gap-4">
      {custom.length === 0 && (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-input px-6 py-10 text-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-signal-soft text-signal-ink">
            <Globe className="size-5" />
          </span>
          <p className="mt-4 text-base font-semibold">No custom domains yet</p>
          <p className="mt-1.5 max-w-md text-sm text-muted-foreground">
            Serve <ProjectName id={project} /> on example.com, api.example.com or *.example.com.
          </p>
          {actions.may && (
            <Button className="mt-5" variant="outline" onClick={onAdd}>
              <Plus />
              Add domain
            </Button>
          )}
        </div>
      )}
      {domains.map((d) => (
        <DomainCard key={d.name} d={d} now={now} actions={actions} lit={lit === domainAnchor(d.name)} />
      ))}
    </div>
  )
}

type Filter = 'all' | 'attention'

function TeamDomains({ domains, now, actions }: { domains: Domain[]; now: number; actions: Actions }) {
  const [text, setText] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const attention = domains.filter((d) => !done(d) || d.certificate === 'renewal-failed')
  const needle = text.trim().toLowerCase()
  const title = useProjectTitles()
  // A project is found by either name: the one it's shown by, or its id.
  const rows = (filter === 'attention' ? attention : domains).filter((d) => !needle || d.name.includes(needle) || d.project.includes(needle) || title(d.project).includes(needle))
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <InputGroup className="min-w-56 flex-1">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput value={text} onChange={(e) => setText(e.target.value)} placeholder="Search domains…" aria-label="Search domains" />
        </InputGroup>
        <Segmented
          label="Which domains"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All', count: domains.length },
            { value: 'attention', label: 'Needs a look', count: attention.length },
          ]}
        />
      </div>
      <div className="scroll-thin overflow-x-auto rounded-2xl bg-card shadow-card">
        <table className="w-full min-w-[860px] text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th className="py-2.5 pr-3 pl-5 font-medium">Domain</th>
              <th className="px-3 py-2.5 font-medium">Project</th>
              <th className="px-3 py-2.5 font-medium">Configuration</th>
              <th className="px-3 py-2.5 font-medium">Does</th>
              <th className="px-3 py-2.5 font-medium">Certificate</th>
              <th className="px-3 py-2.5 font-medium">Added</th>
              <th className="w-10 px-2 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.name} className="border-b last:border-0 hover:bg-muted/60">
                <td className="max-w-[300px] py-2.5 pr-3 pl-5">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Link to="/projects/$project/domains" params={{ project: d.project }} hash={domainAnchor(d.name)} className="truncate font-medium underline-offset-4 hover:underline">
                      {d.name}
                    </Link>
                    {!d.wildcard && (
                      <a href={`https://${d.name}`} target="_blank" rel="noreferrer" aria-label={`Visit ${d.name}`} className="shrink-0 text-subtle hover:text-foreground">
                        <ArrowUpRight className="size-3.5" />
                      </a>
                    )}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <Link to="/projects/$project/domains" params={{ project: d.project }} className="flex items-center gap-2 hover:underline">
                    <ProjectLogo name={d.project} className="size-6 text-2xs" />
                    {title(d.project)}
                  </Link>
                </td>
                <td className="px-3 py-2.5">
                  <ConfigTag d={d} short />
                </td>
                <td className="max-w-[220px] px-3 py-2.5 text-xs text-muted-foreground">
                  <ModeLine d={d} />
                </td>
                <td className="px-3 py-2.5 text-xs text-muted-foreground">{d.kind === 'custom' ? <CertNote d={d} now={now} /> : 'Wildcard certificate'}</td>
                <td className="px-3 py-2.5 text-xs text-muted-foreground">{d.addedAt ? ago(d.addedAt, now) : '—'}</td>
                <td className="px-2 py-2.5">
                  <DomainMenu d={d} actions={actions} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <p className="px-4 py-12 text-center text-sm text-muted-foreground">
            {text ? `No domain matches “${text}”.` : filter === 'attention' ? 'Every domain is set up.' : 'No domains yet.'}
          </p>
        )}
      </div>
    </>
  )
}

/* ── one domain ──────────────────────────────────────────────── */

function DomainMenu({ d, actions }: { d: Domain; actions: Actions }) {
  const custom = d.kind === 'custom'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Actions for ${d.name}`}>
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem disabled={d.wildcard} onSelect={() => window.open(`https://${d.name}`, '_blank', 'noopener')}>
          Visit <ArrowUpRight className="ml-auto" />
        </DropdownMenuItem>
        {custom && actions.mayCheck && (
          <DropdownMenuItem disabled={actions.asking === d.name} onSelect={() => actions.check(d)}>
            Check again <RefreshCw className="ml-auto" />
          </DropdownMenuItem>
        )}
        {custom && actions.may && (
          <>
            <DropdownMenuItem onSelect={() => actions.edit(d)}>Edit</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => actions.remove(d)}>
              Remove
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function DomainCard({ d, now, actions, lit }: { d: Domain; now: number; actions: Actions; lit: boolean }) {
  const busy = checking(d, now) || actions.asking === d.name
  const custom = d.kind === 'custom'
  return (
    <section id={domainAnchor(d.name)} className={cn('scroll-mt-20 overflow-hidden rounded-2xl bg-card shadow-card transition-shadow', lit && 'ring-2 ring-signal-line')}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
        <div className="min-w-0">
          {d.wildcard ? (
            <span className="title break-all">{d.name}</span>
          ) : (
            <a href={`https://${d.name}`} target="_blank" rel="noreferrer" className="title inline-flex items-center gap-1.5 break-all underline-offset-4 hover:underline">
              {d.name}
              <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" />
            </a>
          )}
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <ModeLine d={d} />
            {d.mode.kind !== 'redirect' && d.serves && (
              <Link to="/projects/$project/deployments/$id" params={{ project: d.project, id: d.serves }} className="font-mono hover:text-foreground hover:underline" title="The deployment it serves">
                {d.serves}
              </Link>
            )}
            <span aria-hidden>·</span>
            {custom ? <CertNote d={d} now={now} /> : <span>Wildcard certificate</span>}
            {custom && d.addedAt && (
              <span className="inline-flex items-center gap-1.5" title={dateTime(d.addedAt)}>
                <span aria-hidden>·</span>
                {d.addedBy && <PersonAvatar handle={d.addedBy} verb="Added by" className="size-4" />}
                added {ago(d.addedAt, now)}
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ConfigTag d={d} />
          {custom && actions.mayCheck && (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => actions.check(d)}>
              <RefreshCw className={cn(busy && 'animate-spin')} />
              {busy ? 'Checking…' : 'Check again'}
            </Button>
          )}
          <DomainMenu d={d} actions={actions} />
        </div>
      </div>
      {custom && <Fix d={d} />}
    </section>
  )
}

/**
 * What's left to do, right there: the reason in a line, the router's if it
 * gave one, and the records. Once DNS points here the records fold away, and
 * only a certificate on its way or a failed renewal is said.
 */
function Fix({ d }: { d: Domain }) {
  const error = d.check?.error && d.certificate !== 'issued' ? d.check.error : null
  const errorLine = error && (
    <p className="flex items-start gap-2 text-xs text-muted-foreground">
      <TriangleAlert className={cn('mt-0.5 size-3.5 shrink-0', d.certificate === 'pending' ? 'text-warning' : 'text-error')} />
      <span className="min-w-0 break-words">{error}</span>
    </p>
  )
  if (d.config !== 'valid' || d.certificate === 'none') {
    const at = d.dns.host === 'cloudflare' ? 'Cloudflare' : 'your DNS provider'
    const reason =
      d.config === 'checking'
        ? `Looking up its DNS… Meanwhile, the record it needs:`
        : d.config !== 'invalid'
        ? d.wildcard
          ? 'Its certificate needs the _acme-challenge record.'
          : null
        : d.dns.proxied
          ? "Turn off Cloudflare's proxy for this record (DNS only)."
          : d.dns.problem && d.dns.problem !== 'No DNS records yet'
            ? `${d.dns.problem}: change it to this record at ${at}.`
            : `Add this record at ${at}.`
    // The router's reason only when it says more than the live look does (Let's Encrypt's word, a wait).
    const routerSays = d.config === 'invalid' && error && /^(DNS doesn't point here|it's proxied by Cloudflare|its DNS couldn't be read)/.test(error) ? null : errorLine
    return (
      <div className="flex flex-col gap-3 border-t bg-muted/40 px-5 py-4">
        {reason && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-foreground">{reason}</p>
            {d.dns.host === 'cloudflare' && d.dns.zone && <OpenAtCloudflare zone={d.dns.zone} />}
          </div>
        )}
        {routerSays}
        <Records d={d} />
      </div>
    )
  }
  return (
    <>
      {(d.certificate === 'pending' || error) && (
        <div className="flex flex-col gap-2 border-t bg-muted/40 px-5 py-3">
          {d.certificate === 'pending' && <p className="text-sm text-foreground">Getting its certificate…</p>}
          {errorLine}
        </div>
      )}
      <Collapsible className="border-t">
        <CollapsibleTrigger className="group flex w-full items-center gap-1 px-5 py-2.5 text-xs text-muted-foreground hover:text-foreground">
          <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
          DNS records
        </CollapsibleTrigger>
        <CollapsibleContent className="px-5 pb-4">
          <Records d={d} />
        </CollapsibleContent>
      </Collapsible>
    </>
  )
}

/**
 * The zone's DNS records in Cloudflare's dashboard, for whoever is signed in
 * there: Cloudflare fills in the account (asking which, if there are several).
 */
function OpenAtCloudflare({ zone }: { zone: string }) {
  return (
    <Button
      asChild
      variant="outline"
      size="sm"
      className="border-signal-line bg-signal-soft text-signal-ink shadow-[0_0_0_3px_var(--signal-soft),0_0_18px_-4px_var(--signal)] hover:bg-signal-soft hover:text-signal-ink hover:shadow-[0_0_0_3px_var(--signal-line),0_0_22px_-4px_var(--signal)]"
    >
      <a href={`https://dash.cloudflare.com/?to=/:account/${encodeURIComponent(zone)}/dns/records`} target="_blank" rel="noreferrer">
        Open Cloudflare DNS
        <ArrowUpRight />
      </a>
    </Button>
  )
}

/**
 * The records, compact: what points the domain here, then the `_acme-challenge`
 * record behind a disclosure (it gets the certificate before DNS moves). A
 * wildcard can't do without that one: it's in the table, marked required.
 */
function Records({ d }: { d: Domain }) {
  const serve = d.records.filter((r) => r.purpose === 'serve')
  const challenge = d.records.find((r) => r.purpose === 'certificate')
  return (
    <div className="min-w-0">
      <RecordTable rows={d.wildcard && challenge ? [...serve, challenge] : serve} />
      {!d.wildcard && challenge && (
        <Collapsible className="mt-2">
          <CollapsibleTrigger className="group flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
            Get the certificate before moving DNS
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-2">
            <RecordTable rows={[challenge]} />
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  )
}

function RecordTable({ rows }: { rows: DomainRecord[] }) {
  return (
    <div className="scroll-thin overflow-x-auto rounded-xl bg-card shadow-card">
      <table className="w-full min-w-[560px] text-left text-xs">
        <thead>
          <tr className="border-b text-muted-foreground">
            <th className="px-4 py-2 font-medium">Type</th>
            <th className="px-3 py-2 font-medium">Name</th>
            <th className="px-3 py-2 font-medium">Value</th>
            <th className="px-3 py-2 pr-4 font-medium">Proxy</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b last:border-0">
              <td className="px-4 py-2 font-mono">{r.type}</td>
              <td className="px-3 py-2" title={r.fqdn}>
                <span className="inline-flex items-center gap-1.5">
                  <Copyable text={r.name} />
                  {r.purpose === 'certificate' && r.required && (
                    <Tag tone="warning" className="h-5 px-1.5 text-2xs">
                      Required
                    </Tag>
                  )}
                </span>
              </td>
              <td className="px-3 py-2">
                <Copyable text={r.value} />
              </td>
              <td className="px-3 py-2 pr-4 font-mono whitespace-nowrap" title="On Cloudflare the record must be DNS only">
                Off (DNS only)
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Remove a domain, after saying what that does. Refused while others redirect to it. */
function RemoveDialog({ d, domains, onClose }: { d: Domain; domains: Domain[]; onClose: () => void }) {
  const change = useDomainChange()
  const from = domains.filter((x) => x.mode.kind === 'redirect' && x.mode.to === d.name).map((x) => x.name)
  return (
    <ConfirmDialog
      title={`Remove ${d.name}`}
      description="It stops being served within seconds. Point its DNS elsewhere too."
      label="Remove"
      busy="Removing…"
      destructive
      disabled={from.length > 0}
      onClose={onClose}
      onConfirm={async () => {
        const r = await change({ op: 'remove', domain: d.name }, `${d.name} wasn't removed`)
        if (!r) return false
        toast.success(`Removed ${d.name}`)
      }}
    >
      {from.length > 0 && (
        <p className="flex items-start gap-2 rounded-xl border border-error/25 bg-error-soft p-3 text-sm text-foreground">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-error" />
          <span>
            {from.join(', ')} redirect{from.length === 1 ? 's' : ''} to it: change or remove {from.length === 1 ? 'it' : 'them'} first.
          </span>
        </p>
      )}
    </ConfirmDialog>
  )
}
