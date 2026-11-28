import { useMemo, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { ChevronDown, Ellipsis, Loader2, Plus, Search, Send, Webhook as WebhookIcon } from 'lucide-react'
import { toast } from 'sonner'

import { Tag } from '#/components/common'
import { useProjectTitles } from '#/components/project-name'
import { CopyLink } from '#/components/protection'
import { SettingCard } from '#/components/settings'
import { SettingsSkeleton } from '#/components/skeletons'
import { ConfirmDialog } from '#/components/staged'
import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '#/components/ui/collapsible'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '#/components/ui/field'
import { Input } from '#/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupInput } from '#/components/ui/input-group'
import { RadioGroup, RadioGroupItem } from '#/components/ui/radio-group'
import { Skeleton } from '#/components/ui/skeleton'
import { createWebhook, deleteWebhook, q, testWebhook, updateWebhook } from '#/lib/api'
import { ago, dateTime, ms, useNow } from '#/lib/format'
import { MAX_WEBHOOKS, VERIFY_SNIPPET, WEBHOOK_EVENTS, WEBHOOK_GROUPS, type Webhook, type WebhookDelivery, eventLabel, webhookUrlProblem } from '#/lib/notify'
import { cn } from '#/lib/utils'

/** Team Settings → Webhooks: signed POSTs to the team's own endpoints when things happen. An owner's. */
export const Route = createFileRoute('/_app/settings/webhooks')({
  pendingComponent: () => <SettingsSkeleton />,
  head: () => ({ meta: [{ title: 'Webhooks – forkrail' }] }),
  component: WebhooksPage,
})

const DESCRIPTION = 'A signed HTTP POST to your own endpoint when a deployment is made, succeeds, fails or moves, when the routers detect an attack, or when a certificate can’t be renewed.'

function WebhooksPage() {
  const role = useSuspenseQuery(q.shell()).data.user.role
  if (role !== 'Owner') return <SettingCard title="Webhooks" description={DESCRIPTION} hint="Only an owner of the team sees and changes them." />
  return <Webhooks />
}

function Webhooks() {
  const { data } = useSuspenseQuery(q.webhooks())
  const now = useNow(data.now, 60_000)
  const [editing, setEditing] = useState<Webhook | 'new' | null>(null)
  // Kept after the dialog closes, so it doesn't empty while it fades out.
  const [made, setMade] = useState<{ url: string; secret: string } | null>(null)
  const [showMade, setShowMade] = useState(false)
  const [deleting, setDeleting] = useState<Webhook | null>(null)
  const client = useQueryClient()
  const full = data.webhooks.length >= MAX_WEBHOOKS

  const remove = async (w: Webhook) => {
    try {
      await deleteWebhook({ data: { id: w.id } })
      await client.invalidateQueries({ queryKey: ['webhooks'] })
      toast.success('Webhook deleted', { description: `${new URL(w.url).host} gets nothing more.` })
    } catch (e) {
      toast.error('Not deleted', { description: (e as Error).message, duration: 15_000 })
      return false
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <SettingCard
        title="Webhooks"
        description={DESCRIPTION}
        hint={full ? `A team has ${MAX_WEBHOOKS} webhooks at most: delete one to add another.` : `${data.webhooks.length} of ${MAX_WEBHOOKS}. Each delivery carries an x-forkrail-signature header to check.`}
        action={
          <Button size="sm" disabled={full} onClick={() => setEditing('new')}>
            <Plus />
            Add webhook
          </Button>
        }
      />

      {data.webhooks.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed px-6 py-12 text-center">
          <WebhookIcon className="size-5 text-subtle" />
          <p className="text-sm text-muted-foreground">No webhooks yet.</p>
        </div>
      ) : (
        data.webhooks.map((w) => <WebhookCard key={w.id} w={w} now={now} onEdit={() => setEditing(w)} onDelete={() => setDeleting(w)} />)
      )}

      {editing && (
        <WebhookDialog
          webhook={editing === 'new' ? null : editing}
          projects={data.projects}
          onClose={() => setEditing(null)}
          onMade={(url, secret) => {
            setEditing(null)
            setMade({ url, secret })
            setShowMade(true)
          }}
        />
      )}

      <Dialog open={showMade} onOpenChange={setShowMade}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Your webhook's signing secret</DialogTitle>
            <DialogDescription>
              Copy it now: it isn't shown again. Your endpoint checks each delivery's <code className="font-mono text-xs whitespace-nowrap text-foreground">x-forkrail-signature</code> header with it.
            </DialogDescription>
          </DialogHeader>
          <code className="block rounded-lg border bg-muted/40 px-3 py-2.5 font-mono text-xs break-all">{made?.secret}</code>
          <p className="truncate text-xs text-muted-foreground">For {made?.url}</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowMade(false)}>
              Done
            </Button>
            <CopyLink load={async () => made?.secret ?? ''} label="Copy secret" />
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {deleting && (
        <ConfirmDialog
          title="Delete this webhook?"
          description={`${deleting.url} gets no more deliveries, and its delivery history goes with it.`}
          label="Delete"
          busy="Deleting…"
          destructive
          onConfirm={() => remove(deleting)}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  )
}

/* ── one webhook ─────────────────────────────────────────────── */

function WebhookCard({ w, now, onEdit, onDelete }: { w: Webhook; now: number; onEdit: () => void; onDelete: () => void }) {
  const client = useQueryClient()
  const title = useProjectTitles()
  const [testing, setTesting] = useState(false)
  const [open, setOpen] = useState(false)

  const test = async () => {
    setTesting(true)
    try {
      const r = await testWebhook({ data: { id: w.id } })
      const answer = r.status === null ? 'no answer' : `${r.status}`
      if (r.ok) toast.success(`Answered ${answer} in ${ms(r.ms)}`, { description: new URL(w.url).host })
      else toast.error(`The test event wasn't taken: ${answer}${r.ms ? ` after ${ms(r.ms)}` : ''}`, { description: r.error ?? 'Only a 2xx answer counts as delivered.', duration: 15_000 })
      void client.invalidateQueries({ queryKey: ['webhooks'] })
    } catch (e) {
      toast.error('No test event sent', { description: (e as Error).message, duration: 15_000 })
    } finally {
      setTesting(false)
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl bg-card shadow-card">
      <div className="flex items-start gap-3 px-5 py-4">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
          <WebhookIcon className="size-4 text-muted-foreground" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-sm" title={w.url}>
            {w.url}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {w.projects === 'all' ? 'All projects' : w.projects.length === 1 ? title(w.projects[0]) : `${w.projects.length} projects: ${w.projects.map((p) => title(p)).join(', ')}`}
            {w.createdAt ? ` · added ${ago(w.createdAt, now)}` : ''}
            {w.createdBy ? ` by ${w.createdBy}` : ''}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {w.events.map((e) => (
              <Tag key={e} title={e}>
                {eventLabel(e)}
              </Tag>
            ))}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button size="sm" variant="outline" className="hidden sm:inline-flex" disabled={testing} onClick={() => void test()}>
            {testing ? <Loader2 className="animate-spin" /> : <Send />}
            Send test event
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Actions for ${w.url}`}>
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onSelect={onEdit}>Edit</DropdownMenuItem>
              <DropdownMenuItem className="sm:hidden" disabled={testing} onSelect={() => void test()}>
                Send test event
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => navigator.clipboard?.writeText(w.url)}>Copy URL</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="flex w-full items-center gap-2 border-t bg-muted/40 px-5 py-2.5 text-left text-xs text-muted-foreground transition-colors hover:text-foreground">
          <span className="min-w-0 flex-1">
            <LastDelivery last={w.last} now={now} />
          </span>
          <span className="flex shrink-0 items-center gap-1 font-medium">
            <span className="hidden sm:inline">Recent deliveries</span>
            <span className="sm:hidden">Deliveries</span>
            <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent>{open && <Deliveries id={w.id} now={now} />}</CollapsibleContent>
      </Collapsible>
    </section>
  )
}

function LastDelivery({ last, now }: { last: Webhook['last']; now: number }) {
  if (!last) return <span className="block truncate">No deliveries yet</span>
  return (
    <span className="flex min-w-0 items-center gap-2" title={dateTime(last.at)}>
      <Tag tone={last.ok ? 'success' : 'error'}>{last.status ?? 'No answer'}</Tag>
      <span className="min-w-0 truncate">
        {last.type === 'test' ? 'Test event' : eventLabel(last.type)}, {ago(last.at, now)}
        {last.error ? `: ${last.error}` : ''}
      </span>
    </span>
  )
}

function Deliveries({ id, now }: { id: string; now: number }) {
  const { data, error, isPending } = useQuery(q.webhookDeliveries(id))
  if (error) return <p className="border-t px-5 py-4 text-sm text-error">The deliveries couldn't be read: {(error as Error).message}</p>
  if (isPending || !data) {
    return (
      <div className="flex flex-col gap-2 border-t px-5 py-4">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5 opacity-60" />
      </div>
    )
  }
  if (!data.deliveries.length) return <p className="border-t px-5 py-4 text-sm text-muted-foreground">Nothing delivered in the last 30 days.</p>
  return (
    <div className="overflow-x-auto border-t">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="py-2.5 pr-3 pl-5 font-medium">When</th>
            <th className="px-3 py-2.5 font-medium">Event</th>
            <th className="px-3 py-2.5 font-medium">Answer</th>
            <th className="px-3 py-2.5 text-right font-medium">Took</th>
            <th className="py-2.5 pr-5 pl-3 text-right font-medium">Try</th>
          </tr>
        </thead>
        <tbody>
          {data.deliveries.map((d: WebhookDelivery) => (
            <tr key={d.id} className="border-b align-top last:border-0">
              <td className="py-2.5 pr-3 pl-5 text-xs whitespace-nowrap text-muted-foreground" title={dateTime(d.at)}>
                {ago(d.at, now)}
              </td>
              <td className="px-3 py-2.5">
                <span className="whitespace-nowrap">{d.type === 'test' ? 'Test event' : eventLabel(d.type)}</span>
                {d.error && <span className="mt-0.5 block text-xs text-error">{d.error}</span>}
              </td>
              <td className="px-3 py-2.5">
                <Tag tone={d.ok ? 'success' : 'error'}>{d.status ?? 'No answer'}</Tag>
              </td>
              <td className="tnum px-3 py-2.5 text-right text-xs whitespace-nowrap text-muted-foreground">{ms(d.ms)}</td>
              <td className="tnum py-2.5 pr-5 pl-3 text-right text-xs text-muted-foreground">{d.attempt}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/* ── add or edit ─────────────────────────────────────────────── */

function WebhookDialog({ webhook, projects, onClose, onMade }: { webhook: Webhook | null; projects: string[]; onClose: () => void; onMade: (url: string, secret: string) => void }) {
  const client = useQueryClient()
  const [url, setUrl] = useState(webhook?.url ?? '')
  const [events, setEvents] = useState<string[]>(webhook?.events ?? ['deployment.succeeded', 'deployment.error'])
  const [scope, setScope] = useState<'all' | 'some'>(webhook && webhook.projects !== 'all' ? 'some' : 'all')
  const [chosen, setChosen] = useState<string[]>(webhook && webhook.projects !== 'all' ? webhook.projects : [])
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const [touched, setTouched] = useState(false)
  const title = useProjectTitles()

  const typed = url.trim()
  const problem = typed ? webhookUrlProblem(typed) : 'The endpoint’s address'
  const ready = !problem && events.length > 0 && (scope === 'all' || chosen.length > 0)
  // A project is found by either name: the one it's shown by, or its id, which the webhook keeps.
  const shown = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    return projects.filter((p) => p.includes(needle) || title(p).includes(needle))
  }, [projects, filter, title])
  const toggle = (list: string[], value: string, on: boolean) => (on ? [...new Set([...list, value])] : list.filter((v) => v !== value))

  const submit = async () => {
    if (!ready) return
    setBusy(true)
    const input = { url: typed, events, projects: scope === 'all' ? ('all' as const) : chosen }
    try {
      if (webhook) {
        await updateWebhook({ data: { id: webhook.id, ...input } })
        toast.success('Webhook saved', { description: 'Its secret stays the same.' })
        onClose()
      } else {
        const r = await createWebhook({ data: input })
        onMade(r.webhook.url, r.secret)
      }
      await client.invalidateQueries({ queryKey: ['webhooks'] })
    } catch (e) {
      toast.error(webhook ? 'Not saved' : 'No webhook added', { description: (e as Error).message, duration: 15_000 })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-xl" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{webhook ? 'Edit webhook' : 'Add a webhook'}</DialogTitle>
          <DialogDescription>{webhook ? 'Change where it goes and what it gets. Its signing secret stays the same.' : 'Each delivery is a POST, signed with a secret you get once this is added.'}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            setTouched(true)
            void submit()
          }}
        >
          <FieldGroup className="scroll-thin -mx-6 max-h-[calc(100dvh-15rem)] gap-5 overflow-y-auto px-6 py-1">
            <Field>
              <FieldLabel htmlFor="webhook-url">Endpoint URL</FieldLabel>
              <Input
                id="webhook-url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onBlur={() => setTouched(true)}
                placeholder="https://example.com/api/forkrail"
                className="font-mono text-xs"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={touched && !!problem}
                autoFocus={!webhook}
              />
              {touched && problem && <FieldDescription className="text-xs text-error">{problem}</FieldDescription>}
            </Field>

            <Field>
              <FieldLabel>Events</FieldLabel>
              {WEBHOOK_GROUPS.map(({ group, label }) => (
                <div key={group}>
                  <p className="mb-1.5 text-xs text-muted-foreground">{label}</p>
                  <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
                    {WEBHOOK_EVENTS.filter((e) => e.group === group).map((e) => (
                      <label key={e.value} className="flex min-w-0 items-start gap-2.5 text-sm">
                        <Checkbox className="mt-0.5" checked={events.includes(e.value)} onCheckedChange={(on) => setEvents((list) => toggle(list, e.value, on === true))} />
                        <span className="min-w-0">
                          <span className="block">{e.label}</span>
                          <span className="block font-mono text-xs break-all text-subtle">{e.value}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
              {touched && !events.length && <FieldDescription className="text-xs text-error">Choose at least one event.</FieldDescription>}
            </Field>

            <Field>
              <FieldLabel>Projects</FieldLabel>
              <RadioGroup value={scope} onValueChange={(v) => setScope(v as 'all' | 'some')} className="gap-2">
                <label className="flex items-center gap-2.5 text-sm">
                  <RadioGroupItem value="all" />
                  All projects, those made later too
                </label>
                <label className="flex items-center gap-2.5 text-sm">
                  <RadioGroupItem value="some" />
                  Only the projects chosen
                </label>
              </RadioGroup>
              {scope === 'some' && (
                <div className="mt-1 rounded-xl border">
                  <InputGroup className="rounded-b-none border-0 border-b">
                    <InputGroupAddon>
                      <Search />
                    </InputGroupAddon>
                    <InputGroupInput value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find a project" aria-label="Find a project" autoComplete="off" />
                  </InputGroup>
                  <div className="scroll-thin grid max-h-44 gap-x-4 gap-y-2 overflow-y-auto p-3 sm:grid-cols-2">
                    {shown.map((p) => (
                      <label key={p} className="flex min-w-0 items-center gap-2.5 text-sm">
                        <Checkbox checked={chosen.includes(p)} onCheckedChange={(on) => setChosen((list) => toggle(list, p, on === true))} />
                        <span className="truncate">{title(p)}</span>
                      </label>
                    ))}
                    {!shown.length && <p className="text-sm text-muted-foreground">No project matches.</p>}
                  </div>
                </div>
              )}
              {scope === 'some' && <FieldDescription className="text-xs">{chosen.length ? `${chosen.length} chosen.` : 'Choose at least one.'}</FieldDescription>}
            </Field>

            {!webhook && <Verification />}
          </FieldGroup>
          <DialogFooter className="mt-5">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || (touched && !ready)}>
              {busy && <Loader2 className="animate-spin" />}
              {webhook ? 'Save' : 'Add webhook'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** How an endpoint checks that a delivery is the install's. */
function Verification() {
  const [open, setOpen] = useState(false)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rounded-xl border">
      <CollapsibleTrigger className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-medium">
        How to check a delivery
        <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex flex-col gap-3 border-t px-4 py-3 text-sm text-muted-foreground">
          <ul className="flex list-disc flex-col gap-1.5 pl-4">
            <li>
              Each POST carries <code className="font-mono text-xs text-foreground">x-forkrail-signature</code>: the HMAC-SHA1 of the raw body with your secret, in hex. Compare it in constant time before you trust the body.
            </li>
            <li>
              The body is JSON: <code className="font-mono text-xs text-foreground">{'{"id", "type", "createdAt", "payload", "region"}'}</code>.
            </li>
            <li>Answer with any 2xx within 30 seconds. Anything else is tried again, with growing waits, for 24 hours.</li>
          </ul>
          <pre className="scroll-thin overflow-x-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed text-foreground">{VERIFY_SNIPPET}</pre>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
