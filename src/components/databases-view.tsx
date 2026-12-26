/*
 * Postgres, Redis and SQLite on the Storage page: making one at a partner, in
 * your own account there, or adding any other by its connection string; one
 * database's page (how to use it, the projects it's connected to, its
 * settings); and Settings → Integrations, the partner accounts linked to make
 * them in. Connect writes the env vars Vercel's integrations write.
 */

import { type ReactNode, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { useQuery } from '#/lib/react-query'
import { ArrowLeft, Check, ChevronRight, Database as DatabaseIcon, ExternalLink, KeyRound, Plus } from 'lucide-react'
import { toast } from 'sonner'

import { Copyable, PageHeader, Panel, PanelHeader, Segmented, Tag } from '#/components/common'
import { ProjectName, useProjectTitles } from '#/components/project-name'
import { SettingCard } from '#/components/settings'
import { CodeTabs, Detail, STORE_KINDS, Step, StoreStatus, StoreTabs } from '#/components/storage-ui'
import { ConfirmDialog } from '#/components/staged'
import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '#/components/ui/field'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/components/ui/select'
import { Switch } from '#/components/ui/switch'
import { askDatabases, q } from '#/lib/api'
import { ago, bytes, num, useNow } from '#/lib/format'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'
import { cn } from '#/lib/utils'

import neonLogo from './databases-logos/neon.svg?raw'
import prismaLogo from './databases-logos/prisma.svg?raw'
import supabaseLogo from './databases-logos/supabase.svg?raw'
import tursoLogo from './databases-logos/turso.svg?raw'
import upstashLogo from './databases-logos/upstash.svg?raw'
import {
  type Database,
  type DatabaseDetail,
  type DbConnected,
  type DbKind,
  type DbLink,
  type DbLinkPartner,
  type DbPartner,
  type DbSetup,
  ENV_TARGETS,
  type EnvTarget,
  PARTNERS,
  PUBLIC_PREFIXES,
  UPSTASH_PLANS,
  UPSTASH_READ_REGIONS,
  envNames,
  partnerPlaces,
  prefixProblem,
  regionCity,
} from '#/lib/databases'

const NAME = /^[a-z0-9_-]{1,64}$/
const failed = (title: string, e: unknown) => toast.error(title, { description: (e as Error).message, duration: 15_000 })

/** Who runs it, in words: "Neon", or "Another provider". */
export const runBy = (db: { partner: DbPartner }) => PARTNERS[db.partner].label

/** Where it is at its provider: "Frankfurt", or null for one added by its connection string. */
const placeOf = (db: { partner: DbPartner; region: string | null; place?: string | null }) => {
  const at = db.place ?? db.region
  return at && db.partner !== 'url' ? regionCity(at) : null
}

const LOGOS: Record<DbLinkPartner, string> = { neon: neonLogo, supabase: supabaseLogo, prisma: prismaLogo, upstash: upstashLogo, turso: tursoLogo }

/** A provider's logo on a plain tile; a database's mark for one added by its connection string. */
export function ProviderLogo({ partner, size = 'md', className }: { partner: DbPartner; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const box = size === 'sm' ? 'size-8 rounded-lg p-[7px]' : size === 'md' ? 'size-9 rounded-xl p-2' : 'size-11 rounded-2xl p-2.5'
  if (partner === 'url') {
    return (
      <span aria-hidden className={cn('flex shrink-0 items-center justify-center border bg-muted text-muted-foreground [&_svg]:size-full', box, className)}>
        <DatabaseIcon />
      </span>
    )
  }
  return <span aria-hidden className={cn('flex shrink-0 items-center justify-center border bg-card [&>svg]:size-full', box, className)} dangerouslySetInnerHTML={{ __html: LOGOS[partner] }} />
}

/** The providers a database can be made at, in the order they're offered. */
export const PROVIDERS: DbPartner[] = ['neon', 'supabase', 'prisma', 'upstash', 'turso', 'url']

const kindsOf = (partner: DbPartner) => (partner === 'url' ? 'Postgres or Redis' : PARTNERS[partner].kinds.map((k) => STORE_KINDS[k].label).join(', '))

/** One row per provider, with its logo, what it makes and whether its account is linked: picking one starts making a database there. */
export function ProviderChoices({ links, onPick }: { links: DbLink[]; onPick: (partner: DbPartner) => void }) {
  return (
    <ul className="flex flex-col gap-2">
      {PROVIDERS.map((p) => {
        const linked = links.find((l) => l.partner === p)
        return (
          <li key={p}>
            <button
              type="button"
              onClick={() => onPick(p)}
              className="group flex w-full items-center gap-3 rounded-xl border bg-card px-3 py-2.5 text-left transition-colors hover:border-foreground/30 hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <ProviderLogo partner={p} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm font-medium">
                  {PARTNERS[p].label}
                  <span className="rounded-md bg-muted px-1.5 py-px text-[11px] font-normal text-muted-foreground">{kindsOf(p)}</span>
                </span>
                <span className="block text-xs text-muted-foreground">{PARTNERS[p].text}</span>
              </span>
              {linked && <span className="hidden shrink-0 text-xs text-muted-foreground sm:block">Linked · {linked.account}</span>}
              <ChevronRight className="size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5" />
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** Where a making is: numbered, the done ones ticked. */
function Steps({ steps, at }: { steps: string[]; at: number }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      {steps.map((s, i) => (
        <li key={s} className={cn('flex items-center gap-1.5', i === at ? 'font-medium text-foreground' : 'text-muted-foreground')}>
          {i > 0 && <span className="mr-0.5 h-px w-4 bg-border" />}
          <span
            className={cn(
              'flex size-5 items-center justify-center rounded-full border text-[11px] tabular-nums',
              i < at && 'border-transparent bg-success/15 text-success',
              i === at && 'border-foreground/50 text-foreground',
            )}
          >
            {i < at ? <Check className="size-3" /> : i + 1}
          </span>
          {s}
        </li>
      ))}
    </ol>
  )
}

/** A choice that's on or off, as a row: what it is, what it does, and its switch. */
function Toggle({ id, label, text, on, onChange }: { id: string; label: string; text: ReactNode; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border px-4 py-3">
      <div>
        <Label htmlFor={id} className="text-sm font-medium">
          {label}
        </Label>
        <p className="mt-0.5 text-xs text-muted-foreground">{text}</p>
      </div>
      <Switch id={id} checked={on} onCheckedChange={onChange} className="mt-0.5" />
    </div>
  )
}

type Made = Database & { warning?: string }

/**
 * Make a database at one provider, each asking what it asks on Vercel: link
 * your account there once, then the provider's own choices (Neon: region and
 * Auth; Supabase: region and the framework whose browser code reads it;
 * Upstash: region, plan, read regions and eviction; another provider: its
 * connection string), then connect a project to it straight away, or later.
 */
export function CreateDatabaseDialog({ partner, onBack, onClose }: { partner: DbPartner; onBack?: () => void; onClose: () => void }) {
  const { data } = useSuspenseQuery(q.databases())
  const p = PARTNERS[partner]
  const link = data.links.find((l) => l.partner === partner)
  const [kind, setKind] = useState<DbKind>(p.kinds[0] ?? 'postgres')
  const [name, setName] = useState('')
  const places = partner === 'url' ? [] : partnerPlaces(data, partner)
  const [region, setRegion] = useState(places[0] ?? data.home ?? 'us-east-1')
  const [url, setUrl] = useState('')
  const [auth, setAuth] = useState(true)
  const [publicPrefix, setPublicPrefix] = useState('NEXT_PUBLIC_')
  const [plan, setPlan] = useState('free')
  const [readRegions, setReadRegions] = useState<string[]>([])
  const [choosingReads, setChoosingReads] = useState(false)
  const [eviction, setEviction] = useState(false)
  const [made, setMade] = useState<Made | null>(null)
  const [busy, setBusy] = useState(false)
  const client = useQueryClient()
  const navigate = useNavigate()
  const keyed = p.how === 'key'
  const steps = keyed ? ['Link account', 'Set up', 'Connect project'] : ['Set up', 'Connect project']
  const step = made ? 'connect' : keyed && !link ? 'link' : 'setup'
  const at = steps.length - (step === 'connect' ? 1 : step === 'setup' ? 2 : 3)
  const urlOk = partner !== 'url' || (kind === 'postgres' ? /^postgres(ql)?:\/\/\S+$/ : /^rediss?:\/\/\S+$/).test(url)
  const open = (id: string) => {
    onClose()
    void navigate({ to: '/storage/databases/$db', params: { db: id } })
  }
  const setup: DbSetup =
    partner === 'neon' ? { auth } : partner === 'supabase' ? { public_prefix: publicPrefix } : partner === 'upstash' ? { plan, eviction, ...(readRegions.length ? { read_regions: readRegions } : {}) } : {}
  const create = async () => {
    setBusy(true)
    try {
      const done = await askDatabases<Made>({ op: 'create', kind, partner, name, ...(partner === 'url' ? { url } : { region, setup }) })
      await client.invalidateQueries({ queryKey: ['databases'] })
      toast.success(`${done.name} created`)
      setMade(done)
    } catch (e) {
      failed('Not created', e)
    } finally {
      setBusy(false)
    }
  }
  const moveRegion = (r: string) => {
    setRegion(r)
    setReadRegions((rs) => rs.filter((x) => x !== r))
  }
  const title = step === 'link' ? `Link your ${p.label} account` : step === 'connect' ? 'Connect a project' : partner === 'url' ? 'Add a database' : `Create ${/^[AEIOU]/.test(p.label) ? 'an' : 'a'} ${p.label} database`
  const description =
    step === 'link'
      ? `Once for this install. Databases are then made in this account, and ${p.label} bills it for what you use.`
      : step === 'connect'
        ? `${made?.name} is ready. Pick a project to get its env vars, or do it later from the database’s page.`
        : partner === 'url'
          ? 'Any Postgres or Redis you already run, such as PlanetScale, Redis Cloud or a server of your own.'
          : `Made in your ${p.label} account ${link?.account ?? ''}, on your plan there.`
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && (made ? open(made.id) : onClose())}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <div className="mb-1 flex items-center gap-3">
            {onBack && step !== 'connect' && (
              <Button size="icon" variant="ghost" className="-ml-2 size-8" aria-label="Back to all stores" onClick={onBack}>
                <ArrowLeft />
              </Button>
            )}
            <ProviderLogo partner={partner} />
            <span className="text-sm font-medium text-muted-foreground">{p.label}</span>
          </div>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Steps steps={steps} at={at} />
        {step === 'link' && <LinkFields partner={partner as DbLinkPartner} bare />}
        {step === 'setup' && (
          <>
            <FieldGroup className="gap-5">
              {partner === 'url' && (
                <Field>
                  <FieldLabel>Type</FieldLabel>
                  <Segmented
                    label="Type"
                    value={kind}
                    onChange={setKind}
                    options={[
                      { value: 'postgres', label: 'Postgres' },
                      { value: 'redis', label: 'Redis' },
                    ]}
                    className="self-start"
                  />
                </Field>
              )}
              <Field>
                <FieldLabel htmlFor="db-name">Name</FieldLabel>
                <Input id="db-name" value={name} autoFocus placeholder={kind === 'postgres' ? 'shop-db' : kind === 'sqlite' ? 'app-db' : 'sessions'} onChange={(e) => setName(e.target.value.toLowerCase())} />
                <FieldDescription>
                  {partner === 'turso' ? 'Lowercase letters, digits and -.' : 'Lowercase letters, digits, _ and -.'}
                  {partner !== 'url' && ` It’s the ${partner === 'upstash' || partner === 'turso' ? 'database' : 'project'}’s name in ${p.label} too.`}
                </FieldDescription>
              </Field>
              {partner === 'url' ? (
                <Field>
                  <FieldLabel htmlFor="db-url">Connection string</FieldLabel>
                  <Input id="db-url" value={url} className="font-mono" placeholder={kind === 'postgres' ? 'postgresql://user:password@host:5432/db' : 'rediss://default:password@host:6379'} onChange={(e) => setUrl(e.target.value.trim())} />
                  <FieldDescription>Kept encrypted. Projects you connect get it as {kind === 'postgres' ? 'DATABASE_URL' : 'REDIS_URL'}.</FieldDescription>
                </Field>
              ) : (
                <Field>
                  <FieldLabel>{partner === 'upstash' ? 'Primary region' : 'Region'}</FieldLabel>
                  <Select value={region} onValueChange={moveRegion}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {places.map((r, i) => (
                        <SelectItem key={r} value={r}>
                          {regionCity(r)} <span className="font-mono text-xs text-muted-foreground">{r}</span>
                          {i === 0 && data.home && <span className="text-xs text-muted-foreground"> · nearest this install</span>}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldDescription>
                    {partner === 'turso'
                      ? 'It goes in your Turso group there, or a new group is made there. Turso’s free plan has one group, so pick the region yours is in.'
                      : 'Pick the one nearest the region your functions run in, so queries are quick. It can’t be changed later.'}
                  </FieldDescription>
                </Field>
              )}
              {partner === 'neon' && (
                <Toggle
                  id="db-auth"
                  label="Neon Auth"
                  on={auth}
                  onChange={setAuth}
                  text={
                    <>
                      Sign-up and sign-in for your app, with its users kept in this database. Adds <span className="font-mono">NEON_AUTH_BASE_URL</span>.
                    </>
                  }
                />
              )}
              {partner === 'supabase' && (
                <Field>
                  <FieldLabel>Framework</FieldLabel>
                  <Select value={publicPrefix} onValueChange={setPublicPrefix}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PUBLIC_PREFIXES.map(([prefix, who]) => (
                        <SelectItem key={prefix} value={prefix}>
                          {who} <span className="font-mono text-xs text-muted-foreground">{prefix}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldDescription>
                    Your browser code reads Supabase’s URL and key as <span className="font-mono">{publicPrefix}SUPABASE_URL</span>.
                  </FieldDescription>
                </Field>
              )}
              {partner === 'upstash' && (
                <>
                  <Field>
                    <FieldLabel>Plan</FieldLabel>
                    <Select value={plan} onValueChange={setPlan}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {UPSTASH_PLANS.map(([id, label, text]) => (
                          <SelectItem key={id} value={id}>
                            {label} <span className="text-xs text-muted-foreground">{text}</span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FieldDescription>Upstash bills your account for it, as its pricing page says.</FieldDescription>
                  </Field>
                  <Field>
                    <div className="flex items-center justify-between gap-3">
                      <FieldLabel>
                        Read regions <span className="font-normal text-muted-foreground">(optional)</span>
                      </FieldLabel>
                      <Button size="sm" variant="ghost" className="-my-1" onClick={() => setChoosingReads((c) => !c)}>
                        {choosingReads ? 'Done' : readRegions.length ? 'Change' : 'Add'}
                      </Button>
                    </div>
                    {choosingReads ? (
                      <div className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border px-4 py-3 sm:grid-cols-3">
                        {Object.entries(UPSTASH_READ_REGIONS)
                          .filter(([r]) => r !== region)
                          .map(([r, place]) => (
                            <label key={r} className="flex items-center gap-2 text-sm">
                              <Checkbox checked={readRegions.includes(r)} onCheckedChange={(c) => setReadRegions((rs) => (c ? [...rs, r] : rs.filter((x) => x !== r)))} />
                              {place}
                            </label>
                          ))}
                      </div>
                    ) : (
                      <FieldDescription>{readRegions.length ? readRegions.map((r) => UPSTASH_READ_REGIONS[r]).join(', ') : 'Copies near users far away, for quicker reads. Each adds to the Upstash bill.'}</FieldDescription>
                    )}
                  </Field>
                  <Toggle id="db-eviction" label="Eviction" on={eviction} onChange={setEviction} text="When it’s full, drop the least-used keys instead of refusing writes. Good for a cache." />
                </>
              )}
            </FieldGroup>
            <DialogFooter>
              <Button variant="outline" disabled={busy} onClick={onBack ?? onClose}>
                {onBack ? 'Back' : 'Cancel'}
              </Button>
              <Button disabled={busy || !NAME.test(name) || (partner === 'turso' && name.includes('_')) || !urlOk} onClick={() => void create()}>
                {busy ? 'Creating…' : partner === 'url' ? 'Add' : 'Create'}
              </Button>
            </DialogFooter>
          </>
        )}
        {step === 'connect' && made && (
          <>
            {made.warning && <p className="rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">{made.warning}</p>}
            <ConnectForm db={made} onDone={() => open(made.id)} cancel="Skip for now" onCancel={() => open(made.id)} />
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

/**
 * Link an account at a partner, with an API key or access token made in its settings:
 * in a box of its own while making a database, or as a dialog's body (`bare`).
 */
function LinkFields({ partner, bare = false, onLinked }: { partner: DbLinkPartner; bare?: boolean; onLinked?: () => void }) {
  const p = PARTNERS[partner]
  const [key, setKey] = useState('')
  const [email, setEmail] = useState('')
  const [org, setOrg] = useState('')
  const [busy, setBusy] = useState(false)
  const client = useQueryClient()
  const link = async () => {
    setBusy(true)
    try {
      await askDatabases<DbLink>({ op: 'link', partner, key, ...(partner === 'upstash' ? { email } : org ? { org } : {}) })
      await client.invalidateQueries({ queryKey: ['databases'] })
      toast.success(`${p.label} linked`)
      onLinked?.()
    } catch (e) {
      failed('Not linked', e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={cn(!bare && 'rounded-xl border bg-muted/30 px-4 py-4')}>
      {!bare && (
        <>
          <p className="text-sm font-medium">Link your {p.label} account</p>
          <p className="mt-1 text-xs text-muted-foreground">Once for this install. {p.label} bills your own account for what you use. You can remove it in Settings → Integrations.</p>
        </>
      )}
      <FieldGroup className={cn('gap-3', !bare && 'mt-3')}>
        {partner === 'upstash' && (
          <Field>
            <FieldLabel htmlFor="db-link-email">Upstash email</FieldLabel>
            <Input id="db-link-email" value={email} placeholder="you@example.com" onChange={(e) => setEmail(e.target.value.trim())} />
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor="db-link-key">{p.keyName}</FieldLabel>
          <Input id="db-link-key" type="password" value={key} autoComplete="off" className="font-mono" onChange={(e) => setKey(e.target.value.trim())} />
          <FieldDescription>
            {p.keyHelp}{' '}
            <a href={p.keyUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-foreground underline underline-offset-4">
              Make one
            </a>
            . Kept encrypted, and never shown again.
          </FieldDescription>
        </Field>
        {p.org && (
          <Field>
            <FieldLabel htmlFor="db-link-org">
              {p.org} <span className="font-normal text-muted-foreground">(optional)</span>
            </FieldLabel>
            <Input id="db-link-org" value={org} autoComplete="off" onChange={(e) => setOrg(e.target.value)} />
            <FieldDescription>Only if the {p.keyName?.toLowerCase()} reaches more than one: its name or ID.</FieldDescription>
          </Field>
        )}
        <div>
          <Button disabled={busy || key.length < 16 || (partner === 'upstash' && !email.includes('@'))} onClick={() => void link()}>
            <KeyRound />
            {busy ? 'Linking…' : `Link ${p.label}`}
          </Button>
        </div>
      </FieldGroup>
    </div>
  )
}

/* ── one database ────────────────────────────────────────────── */

export const DB_TABS = ['quickstart', 'projects', 'settings'] as const
export type DbTab = (typeof DB_TABS)[number]

export function DatabasePage({ id, tab: asked }: { id: string; tab?: DbTab }) {
  const { data: db } = useSuspenseQuery(q.database(id))
  const now = useNow(db.now, 60_000)
  const role = useRole()
  const may = changesProjects(role)
  const [connecting, setConnecting] = useState(false)
  const navigate = useNavigate()
  const tab: DbTab = asked ?? (db.projects.length ? 'projects' : 'quickstart')
  const go = (t: DbTab) => void navigate({ to: '/storage/databases/$db', params: { db: id }, search: { tab: t }, replace: true })
  const kind = STORE_KINDS[db.kind]
  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <ProviderLogo partner={db.partner} />
            {db.name}
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-2">
            <span>
              {kind.label} · {runBy(db)}
            </span>
            <span className="text-subtle">·</span>
            <Copyable text={id} />
          </span>
        }
        actions={
          <>
            {!db.problem && <StoreStatus />}
            {db.openUrl && (
              <Button variant="ghost" asChild>
                <a href={db.openUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink />
                  Open in {PARTNERS[db.partner].label}
                </a>
              </Button>
            )}
            {may && (
              <Button variant="outline" onClick={() => setConnecting(true)}>
                <Plus />
                Connect project
              </Button>
            )}
          </>
        }
      />
      {!may && role && <p className="-mt-4 mb-6 max-w-2xl text-xs text-muted-foreground">{membersOnly(role, 'connecting and changing databases')}</p>}
      {db.problem && (
        <p className="mb-6 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">
          {runBy(db)} couldn’t be reached for it just now: {db.problem}
        </p>
      )}
      <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Size" value={db.stats ? bytes(db.stats.bytes) : '–'} />
        <Stat label="Projects" value={num(db.projects.length)} />
        <Stat label="Region" value={placeOf(db) ?? '–'} />
        <Stat label="Created" value={ago(Date.parse(db.createdAt), now)} />
      </div>
      <StoreTabs
        value={tab}
        onChange={go}
        tabs={[
          { id: 'quickstart', label: 'Quickstart' },
          { id: 'projects', label: 'Projects', count: db.projects.length },
          { id: 'settings', label: 'Settings' },
        ]}
      />
      {tab === 'quickstart' && <Quickstart db={db} may={may} onConnect={() => setConnecting(true)} />}
      {tab === 'projects' && <Projects db={db} may={may} now={now} onConnect={() => setConnecting(true)} />}
      {tab === 'settings' && <Settings db={db} may={may} />}
      {connecting && <ConnectDialog db={db} onClose={() => setConnecting(false)} />}
    </>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Panel className="px-5 py-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="tnum mt-1 truncate text-xl font-semibold">{value}</p>
    </Panel>
  )
}

/** Each partner's env var for functions, which the Postgres clients' code reads, and where migrations go instead. */
const FOR_FUNCTIONS: Partial<Record<DbPartner, string>> = { supabase: 'POSTGRES_URL', prisma: 'DATABASE_URL_POOLED' }
const POOLING: Partial<Record<DbPartner, string>> = {
  neon: 'DATABASE_URL is pooled, for functions; migrations use DATABASE_URL_UNPOOLED.',
  supabase: 'POSTGRES_URL is pooled, for functions; migrations use POSTGRES_URL_NON_POOLING.',
  prisma: 'DATABASE_URL_POOLED is for functions; migrations use DATABASE_URL, the direct one.',
}

/** Each client's install line and first lines of code. */
const CLIENTS: Record<DbKind, { id: string; label: string; pkg: string; code: string; only?: string }[]> = {
  postgres: [
    {
      id: 'pg',
      label: 'node-postgres',
      pkg: 'pg',
      code: `import { Pool } from 'pg'

const pool = new Pool({ connectionString: process.env.DATABASE_URL })
const { rows } = await pool.query('select now()')`,
    },
    {
      id: 'drizzle',
      label: 'Drizzle',
      pkg: 'drizzle-orm pg',
      code: `import { drizzle } from 'drizzle-orm/node-postgres'

const db = drizzle(process.env.DATABASE_URL!)
const result = await db.execute('select now()')`,
    },
    {
      id: 'neon',
      label: 'Neon serverless',
      pkg: '@neondatabase/serverless',
      only: 'neon',
      code: `import { neon } from '@neondatabase/serverless'

const sql = neon(process.env.DATABASE_URL!)
const rows = await sql\`select now()\``,
    },
  ],
  sqlite: [
    {
      id: 'libsql',
      label: '@libsql/client',
      pkg: '@libsql/client',
      code: `import { createClient } from '@libsql/client'

const db = createClient({ url: process.env.TURSO_DATABASE_URL!, authToken: process.env.TURSO_AUTH_TOKEN })
const { rows } = await db.execute('select 1')`,
    },
  ],
  redis: [
    {
      id: 'upstash',
      label: '@upstash/redis',
      pkg: '@upstash/redis',
      only: 'upstash',
      code: `import { Redis } from '@upstash/redis'

const redis = Redis.fromEnv()
await redis.set('greeting', 'hello')
const greeting = await redis.get('greeting')`,
    },
    {
      id: 'ioredis',
      label: 'ioredis',
      pkg: 'ioredis',
      code: `import Redis from 'ioredis'

const redis = new Redis(process.env.REDIS_URL!)
await redis.set('greeting', 'hello')
const greeting = await redis.get('greeting')`,
    },
  ],
}

/** How to use it: connect, install, code. */
function Quickstart({ db, may, onConnect }: { db: DatabaseDetail; may: boolean; onConnect: () => void }) {
  const connected = db.projects.length > 0
  const clients = CLIENTS[db.kind].filter((c) => !c.only || c.only === db.partner)
  const [client, setClient] = useState(clients[0]?.id ?? '')
  const pick = clients.find((c) => c.id === client) ?? clients[0]
  const envs = envNames(db.kind, db.partner, null, db.setup)
  return (
    <Panel className="px-5 py-6 sm:px-7">
      <ol>
        <Step n={1} title="Connect a project" done={connected}>
          {connected ? (
            <p className="text-sm text-muted-foreground">
              {db.projects.map((c, i) => (
                <span key={c.project}>
                  {i > 0 && ', '}
                  <ProjectName id={c.project} />
                </span>
              ))}{' '}
              {db.projects.length === 1 ? 'has' : 'have'} its env vars. Redeploy after connecting.
            </p>
          ) : (
            may && (
              <Button size="sm" variant="outline" onClick={onConnect}>
                <Plus />
                Connect project
              </Button>
            )
          )}
        </Step>
        <Step n={2} title="Install a client">
          <div className="mb-3 flex flex-wrap gap-1.5">
            {clients.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setClient(c.id)}
                className={cn('rounded-md border px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground', c.id === pick?.id && 'border-foreground/40 bg-muted text-foreground')}
              >
                {c.label}
              </button>
            ))}
          </div>
          {pick && (
            <CodeTabs
              tabs={[
                { id: 'npm', label: 'npm', code: `npm i ${pick.pkg}` },
                { id: 'pnpm', label: 'pnpm', code: `pnpm add ${pick.pkg}` },
                { id: 'yarn', label: 'yarn', code: `yarn add ${pick.pkg}` },
                { id: 'bun', label: 'bun', code: `bun add ${pick.pkg}` },
              ]}
            />
          )}
        </Step>
        <Step n={3} title="Use it">
          {pick && (
            <CodeTabs
              tabs={[
                { id: 'ts', label: 'TypeScript', code: FOR_FUNCTIONS[db.partner] ? pick.code.replaceAll('process.env.DATABASE_URL', `process.env.${FOR_FUNCTIONS[db.partner]}`) : pick.code },
                { id: 'env', label: '.env.local', code: envs.slice(0, 6).map((e) => `${e}=…`).join('\n') + (envs.length > 6 ? `\n# and ${envs.length - 6} more` : '') },
                { id: 'cli', label: 'CLI', code: `forkrail env pull ${db.projects[0]?.project ?? '<project>'}` },
              ]}
            />
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            The env vars have their usual names, so code that already reads them works as it is.
            {db.kind === 'postgres' && POOLING[db.partner] && ` ${POOLING[db.partner]}`}
          </p>
        </Step>
      </ol>
    </Panel>
  )
}

/** The projects it's connected to, the env vars each got, and disconnecting one. */
function Projects({ db, may, now, onConnect }: { db: DatabaseDetail; may: boolean; now: number; onConnect: () => void }) {
  const [leaving, setLeaving] = useState<string | null>(null)
  const client = useQueryClient()
  const disconnect = async (project: string) => {
    try {
      await askDatabases({ op: 'disconnect', id: db.id, project })
      await Promise.all([client.invalidateQueries({ queryKey: ['databases'] }), client.invalidateQueries({ queryKey: ['env'] })])
      toast.success(`${project} disconnected`, { description: 'Redeploy it for its env vars to go.' })
    } catch (e) {
      failed('Not disconnected', e)
      return false
    }
  }
  return (
    <Panel>
      <PanelHeader
        title="Projects"
        description="Each gets the connection as env vars, in the environments picked when it was connected. Redeploy after connecting."
        actions={
          may && (
            <Button size="sm" variant="outline" onClick={onConnect}>
              <Plus />
              Connect project
            </Button>
          )
        }
      />
      {db.projects.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted-foreground">No project uses it yet.</p>
      ) : (
        <ul>
          {db.projects.map((c) => (
            <li key={c.project} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-5 py-3 text-sm last:border-0">
              <Link to="/projects/$project" params={{ project: c.project }} className="font-medium underline-offset-4 hover:underline">
                <ProjectName id={c.project} />
              </Link>
              <span className="flex min-w-0 flex-wrap gap-1">
                {c.envs.slice(0, 3).map((e) => (
                  <Tag key={e} className="font-mono">
                    {e}
                  </Tag>
                ))}
                {c.envs.length > 3 && <span className="text-xs text-muted-foreground">and {c.envs.length - 3} more</span>}
              </span>
              <span className="ml-auto text-xs text-muted-foreground">{targetsText(c.targets)}</span>
              <span className="text-xs text-subtle">{ago(Date.parse(c.at), now)}</span>
              {may && (
                <Button size="sm" variant="ghost" onClick={() => setLeaving(c.project)}>
                  Disconnect
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {leaving && (
        <ConfirmDialog
          title={`Disconnect ${leaving}?`}
          description="Its env vars for this database go. The database and its data stay."
          label="Disconnect"
          busy="Disconnecting…"
          destructive
          onConfirm={() => disconnect(leaving)}
          onClose={() => setLeaving(null)}
        />
      )}
    </Panel>
  )
}

const TARGET_LABEL: Record<EnvTarget, string> = { production: 'Production', preview: 'Preview', development: 'Development' }

/** The environments a connection writes to, in words: "Production and Preview". */
const targetsText = (targets: EnvTarget[] | undefined) => {
  const t = (targets ?? ENV_TARGETS).map((x) => TARGET_LABEL[x])
  return t.length === ENV_TARGETS.length ? 'All environments' : t.join(' and ')
}

/**
 * Connect a project: which one, the environments it gets the env vars in (all
 * three to start, as on Vercel), and a prefix for its names if it has more
 * than one database of a kind.
 */
function ConnectForm({ db, onDone, cancel, onCancel }: { db: Pick<Database, 'id' | 'kind' | 'partner' | 'projects' | 'setup'>; onDone: () => void; cancel: string; onCancel: () => void }) {
  const { data: projects } = useQuery(q.projectNames())
  const title = useProjectTitles()
  const [project, setProject] = useState('')
  const [targets, setTargets] = useState<EnvTarget[]>([...ENV_TARGETS])
  const [prefix, setPrefix] = useState('')
  const [busy, setBusy] = useState(false)
  const client = useQueryClient()
  const open = (projects ?? []).filter((p) => !db.projects.some((c) => c.project === p.name))
  const prefixOk = prefix === '' || !prefixProblem(prefix)
  const envs = envNames(db.kind, db.partner, prefixOk ? prefix : '', db.setup)
  const connect = async () => {
    setBusy(true)
    try {
      const done = await askDatabases<DbConnected>({ op: 'connect', id: db.id, project, ...(prefix ? { prefix } : {}), ...(targets.length < ENV_TARGETS.length ? { targets } : {}) })
      await Promise.all([client.invalidateQueries({ queryKey: ['databases'] }), client.invalidateQueries({ queryKey: ['env'] })])
      toast.success(`${title(project)} connected`, { description: `${done.envs.length} env vars set for ${targetsText(done.targets ?? targets).toLowerCase()}. Redeploy it to use the database.` })
      onDone()
    } catch (e) {
      failed('Not connected', e)
      setBusy(false)
    }
  }
  return (
    <>
      <FieldGroup className="gap-5">
        <Field>
          <FieldLabel>Project</FieldLabel>
          <Select value={project} onValueChange={setProject}>
            <SelectTrigger>
              <SelectValue placeholder={open.length ? 'Choose a project' : 'Every project is connected'} />
            </SelectTrigger>
            <SelectContent>
              {open.map((p) => (
                <SelectItem key={p.name} value={p.name}>
                  {title(p.name)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel>Environments</FieldLabel>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {ENV_TARGETS.map((t) => (
              <label key={t} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={targets.includes(t)}
                  onCheckedChange={(c) => setTargets((ts) => (c ? ENV_TARGETS.filter((x) => x === t || ts.includes(x)) : ts.filter((x) => x !== t)))}
                />
                {TARGET_LABEL[t]}
              </label>
            ))}
          </div>
          <FieldDescription>
            Development is what <span className="font-mono">forkrail env pull</span> gets for your own machine. Developers can read Preview and Development values too, so leave those out to keep the connection to members.
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="db-prefix">
            Env var prefix <span className="font-normal text-muted-foreground">(optional)</span>
          </FieldLabel>
          <Input id="db-prefix" value={prefix} placeholder="None" className="font-mono" onChange={(e) => setPrefix(e.target.value.toUpperCase())} />
          <FieldDescription>{prefixOk ? <span className="font-mono break-all">{envs.slice(0, 2).join(', ')}, and {envs.length - 2} more</span> : prefixProblem(prefix)}</FieldDescription>
        </Field>
      </FieldGroup>
      <DialogFooter>
        <Button variant="outline" disabled={busy} onClick={onCancel}>
          {cancel}
        </Button>
        <Button disabled={busy || !project || !prefixOk || !targets.length} onClick={() => void connect()}>
          {busy ? 'Connecting…' : 'Connect'}
        </Button>
      </DialogFooter>
    </>
  )
}

function ConnectDialog({ db, onClose }: { db: DatabaseDetail; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Connect project</DialogTitle>
          <DialogDescription>It gets {db.name} as env vars in the environments you pick.</DialogDescription>
        </DialogHeader>
        <ConnectForm db={db} onDone={onClose} cancel="Cancel" onCancel={onClose} />
      </DialogContent>
    </Dialog>
  )
}

/** What was chosen at the provider when it was made. */
function Chosen({ db }: { db: DatabaseDetail }) {
  const s = db.setup ?? {}
  if (db.partner === 'neon') return <Detail label="Neon Auth">{s.auth ? 'On: NEON_AUTH_BASE_URL is set in connected projects' : 'Off'}</Detail>
  if (db.partner === 'supabase') {
    const prefix = s.publicPrefix ?? 'NEXT_PUBLIC_'
    const who = PUBLIC_PREFIXES.find(([p]) => p === prefix)?.[1]
    return (
      <Detail label="Framework">
        {who ?? 'Other'} <span className="font-mono text-xs text-muted-foreground">{prefix}</span>
      </Detail>
    )
  }
  if (db.partner === 'turso') return <Detail label="Group">{s.group ?? '–'}</Detail>
  if (db.partner === 'upstash') {
    const plan = s.plan ? (UPSTASH_PLANS.find(([p]) => p === s.plan)?.[1] ?? s.plan[0]!.toUpperCase() + s.plan.slice(1)) : null
    return (
      <>
        {plan && <Detail label="Plan">{plan}</Detail>}
        <Detail label="Read regions">{s.readRegions?.length ? s.readRegions.map((r) => UPSTASH_READ_REGIONS[r] ?? r).join(', ') : 'None'}</Detail>
        <Detail label="Eviction">{s.eviction ? 'On' : 'Off'}</Detail>
      </>
    )
  }
  return null
}

/** Its name, who runs it, its connection string, and removing or deleting it. */
function Settings({ db, may }: { db: DatabaseDetail; may: boolean }) {
  const [secret, setSecret] = useState<string | null>(null)
  const [removing, setRemoving] = useState<null | 'here' | 'partner'>(null)
  const [typed, setTyped] = useState('')
  const client = useQueryClient()
  const navigate = useNavigate()
  const partner = PARTNERS[db.partner].label
  const theirs = db.partner !== 'url'
  const reveal = async () => {
    try {
      setSecret((await askDatabases<{ url: string }>({ op: 'secret', id: db.id })).url)
    } catch (e) {
      failed('Not shown', e)
    }
  }
  const remove = async (atPartner: boolean) => {
    try {
      await askDatabases({ op: 'delete', id: db.id, partner: atPartner })
      await Promise.all([client.invalidateQueries({ queryKey: ['databases'] }), client.invalidateQueries({ queryKey: ['env'] })])
      toast.success(atPartner ? `${db.name} deleted` : `${db.name} removed`, { description: atPartner ? undefined : `It’s still in your ${partner} account.` })
      void navigate({ to: '/storage' })
    } catch (e) {
      failed(atPartner ? 'Not deleted' : 'Not removed', e)
      return false
    }
  }
  return (
    <div className="flex flex-col gap-6">
      <Panel>
        <PanelHeader title="General" />
        <Detail label="Name">
          <span className="font-medium">{db.name}</span>
        </Detail>
        <Detail label="ID">
          <Copyable text={db.id} />
        </Detail>
        <Detail label="Provider">{db.partner === 'url' ? 'Another provider, by its connection string' : `${partner}, in your own ${partner} account`}</Detail>
        {db.region && placeOf(db) && (
          <Detail label="Region">
            {placeOf(db)} <span className="font-mono text-xs text-muted-foreground">{db.place ?? db.region}</span>
            {db.place && db.place !== db.region && <span className="text-xs text-muted-foreground"> · nearest {regionCity(db.region)}, which {runBy(db)} isn’t in</span>}
          </Detail>
        )}
        <Chosen db={db} />
        <Detail label="Connection">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs break-all">{secret ?? db.shown}</span>
            {may && !secret && (
              <Button size="sm" variant="ghost" onClick={() => void reveal()}>
                Show
              </Button>
            )}
            {secret && <Copyable text={secret} display="Copy" mono={false} />}
          </span>
        </Detail>
      </Panel>
      {may && (
        <Panel className="border-error/30">
          {theirs && (
            <div className="flex flex-wrap items-center justify-between gap-4 border-b px-5 py-4">
              <div>
                <p className="text-sm font-medium">Remove from Forkrail</p>
                <p className="text-xs text-muted-foreground">Connected projects lose its env vars. The database stays in your {partner} account.</p>
              </div>
              <Button variant="outline" onClick={() => setRemoving('here')}>
                Remove
              </Button>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div>
              <p className="text-sm font-medium">Delete database</p>
              <p className="text-xs text-muted-foreground">{db.partner === 'url' ? 'Forkrail forgets it and connected projects lose its env vars. The database itself isn’t touched.' : `Deleted${theirs ? ` at ${partner} too` : ''}, with all its data.`}</p>
            </div>
            <Button variant="destructive" onClick={() => setRemoving(db.partner === 'url' ? 'here' : 'partner')}>
              Delete
            </Button>
          </div>
        </Panel>
      )}
      {removing === 'here' && (
        <ConfirmDialog
          title={`Remove ${db.name}?`}
          description={db.projects.length ? `${db.projects.map((c) => c.project).join(', ')} lose${db.projects.length === 1 ? 's' : ''} its env vars.` : 'No project uses it.'}
          label="Remove"
          busy="Removing…"
          destructive
          onConfirm={() => remove(false)}
          onClose={() => setRemoving(null)}
        />
      )}
      {removing === 'partner' && (
        <ConfirmDialog
          title={`Delete ${db.name}?`}
          description={`All its data goes${theirs ? `, at ${partner} too` : ''}. This can’t be undone.`}
          label="Delete"
          busy="Deleting…"
          destructive
          disabled={typed !== db.name}
          onConfirm={() => remove(true)}
          onClose={() => {
            setRemoving(null)
            setTyped('')
          }}
        >
          <Field>
            <FieldLabel htmlFor="db-confirm">
              Type <span className="font-mono">{db.name}</span> to delete it
            </FieldLabel>
            <Input id="db-confirm" value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} />
          </Field>
        </ConfirmDialog>
      )}
    </div>
  )
}

/* ── Settings → Integrations ─────────────────────────────────── */

/** The partner accounts linked to make databases in, and removing one. */
export function IntegrationsSettings() {
  const { data } = useSuspenseQuery(q.databases())
  const now = useNow(data.now, 60_000)
  const role = useRole()
  const may = changesProjects(role)
  const [removing, setRemoving] = useState<DbLink | null>(null)
  const [linking, setLinking] = useState<DbLinkPartner | null>(null)
  const client = useQueryClient()
  const partners: DbLinkPartner[] = ['neon', 'supabase', 'prisma', 'upstash', 'turso']
  const unlink = async (link: DbLink) => {
    try {
      await askDatabases({ op: 'unlink', partner: link.partner })
      await client.invalidateQueries({ queryKey: ['databases'] })
      toast.success(`${PARTNERS[link.partner].label} removed`)
    } catch (e) {
      failed('Not removed', e)
      return false
    }
  }
  return (
    <div className="flex flex-col gap-6">
      <SettingCard title="Integrations" description="Your accounts at database providers, which this install makes databases in. Each provider bills its own account. The keys are kept encrypted in your AWS account and never shown again.">
        <ul className="-mx-5 border-t">
          {partners.map((p) => {
            const link = data.links.find((l) => l.partner === p)
            const used = data.databases.filter((d) => d.partner === p).length
            return (
              <li key={p} className="flex flex-wrap items-center gap-3 border-b px-5 py-3 last:border-0">
                <ProviderLogo partner={p} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{PARTNERS[p].label}</span>
                  <span className="block text-xs text-muted-foreground">
                    {link
                      ? `${link.account} · linked ${ago(Date.parse(link.linkedAt), now)}${link.linkedBy ? ` by ${link.linkedBy}` : ''} · ${used} ${used === 1 ? 'database' : 'databases'}`
                      : PARTNERS[p].text}
                  </span>
                </span>
                {may &&
                  (link ? (
                    <Button size="sm" variant="ghost" onClick={() => setRemoving(link)}>
                      Remove
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => setLinking(p)}>
                      Link
                    </Button>
                  ))}
              </li>
            )
          })}
        </ul>
      </SettingCard>
      {!may && role && <p className="text-xs text-muted-foreground">{membersOnly(role, 'linking accounts')}</p>}
      {linking && (
        <Dialog open onOpenChange={(o) => !o && setLinking(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Link {PARTNERS[linking].label}</DialogTitle>
              <DialogDescription>Once for this install: databases are then made in this account, and {PARTNERS[linking].label} bills it for what you use.</DialogDescription>
            </DialogHeader>
            <LinkFields partner={linking} bare onLinked={() => setLinking(null)} />
          </DialogContent>
        </Dialog>
      )}
      {removing && (
        <ConfirmDialog
          title={`Remove ${PARTNERS[removing.partner].label}?`}
          description={`New databases can’t be made there until it’s linked again. Its databases and the env vars already set stay as they are.`}
          label="Remove"
          busy="Removing…"
          destructive
          onConfirm={() => unlink(removing)}
          onClose={() => setRemoving(null)}
        />
      )}
    </div>
  )
}

