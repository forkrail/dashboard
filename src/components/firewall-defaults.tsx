/*
 * The Firewall's Rule Settings: the project's default rules
 * (lib/default-rules.ts), which the routers run after its own IP blocks and
 * custom rules. Rule Settings shows them as one row, like a group of rules
 * ({@link DefaultRulesFolder}), that opens their page ({@link DefaultRulesPage},
 * through components/firewall-groups.tsx): a switch for them all, and each rule
 * with its own. A change applies at once on every router, with no draft to
 * publish, as attack mode and the DDoS limits do.
 *
 * A new project has them on from its first deployment. A project from before
 * them has them off until a member turns them on, so an upgrade never blocks
 * a path that answered the day before. Shown wherever the control function
 * answers with `default_rules`.
 */

import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronRight, ExternalLink, Loader2, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'

import { askFirewall, q } from '#/lib/api'
import { DEFAULT_RULES_PATH, type DefaultRulesView } from '#/lib/default-rules'
import type { Mitigations } from '#/lib/firewall'
import { ago, dateTime } from '#/lib/format'
import { cn } from '#/lib/utils'
import { Switch } from '#/components/ui/switch'
import { Tag } from '#/components/common'
import { InfoTip, useAttackMode } from '#/components/firewall-section'
import { ConfirmDialog, failed } from '#/components/staged'
import { SITE_ORIGIN } from '#/site/links'

type Row = DefaultRulesView['rules'][number]

export const DEFAULT_RULES_URL = `${SITE_ORIGIN}${DEFAULT_RULES_PATH}`

/** The default rules as one row of Rule Settings' list, like a group, opening their page. */
export function DefaultRulesFolder({ project }: { project: string }) {
  const { data } = useAttackMode(project)
  const view = data?.default_rules
  if (!view) return null
  const on = view.rules.filter((r) => r.on).length
  const changed = view.on ? view.rules.filter((r) => r.on !== r.default).length : 0
  return (
    <Link
      to="/projects/$project/firewall/settings"
      params={{ project }}
      search={(s: Record<string, unknown>) => ({ ...s, group: 'default' })}
      className="mt-3 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 rounded-2xl bg-card px-4 py-3.5 shadow-card transition-colors hover:bg-muted/50 md:px-5"
      aria-label="Open the default rules"
    >
      <span className="flex w-6 justify-center text-muted-foreground">
        <ShieldCheck className="size-4" />
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-foreground">Default rules</span>
          {view.on ? (
            <>
              <Tag tone="success" className="tnum">
                {on} on
              </Tag>
              {view.rules.length - on > 0 && <Tag className="tnum">{view.rules.length - on} off</Tag>}
              {changed > 0 && <Tag tone="warning">{changed} changed</Tag>}
            </>
          ) : (
            <Tag tone="warning">Off</Tag>
          )}
        </div>
        <p className="mt-1 truncate text-xs text-muted-foreground">
          {view.on ? 'Paths that bots probe for secrets, such as .env and .git. Checked after your rules; changes apply at once.' : 'Paths that bots probe for secrets, such as .env and .git. Off for this project: open to turn them on.'}
        </p>
      </div>
      <ChevronRight className="size-4 text-subtle" />
    </Link>
  )
}

/** The default rules' own page: a switch for them all, and one for each. */
export function DefaultRulesPage({ project, may }: { project: string; may: boolean }) {
  const { data, now } = useAttackMode(project)
  const client = useQueryClient()
  const [busy, setBusy] = useState<string | null>(null)
  const [turningOff, setTurningOff] = useState<Row | 'all' | null>(null)
  const view = data?.default_rules
  if (!data || !view) return null

  const save = (m: Mitigations) => client.setQueryData(q.firewallMitigations(project).queryKey, { ...m, now: Date.now() })

  const turn = async (rule: Row, on: boolean) => {
    setBusy(rule.id)
    try {
      save(await askFirewall<Mitigations>(project, { op: 'default_rule', id: rule.id, on }))
      toast.success(`${rule.name} is ${on ? 'on' : 'off'} for this project`, { description: 'Applies on every router within a second.' })
      return true
    } catch (e) {
      failed(`${rule.name} wasn’t turned ${on ? 'on' : 'off'}`, e)
      return false
    } finally {
      setBusy(null)
    }
  }

  const turnAll = async (on: boolean) => {
    setBusy('all')
    try {
      save(await askFirewall<Mitigations>(project, { op: 'default_rules', on }))
      toast.success(`Default rules are ${on ? 'on' : 'off'} for this project`, { description: 'Applies on every router within a second.' })
      return true
    } catch (e) {
      failed(`The default rules weren’t turned ${on ? 'on' : 'off'}`, e)
      return false
    } finally {
      setBusy(null)
    }
  }

  const changed = view.on ? view.rules.filter((r) => r.on !== r.default).length : 0

  return (
    <section aria-labelledby="fw-defaults" className="mb-8">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 id="fw-defaults" className="title flex items-center gap-1.5 text-base">
            <ShieldCheck className="size-4 text-muted-foreground" />
            Default rules
            <InfoTip>
              The routers block these paths for the project. They’re checked after your IP blocks and custom rules, so a bypass rule of yours skips them. A blocked request gets a 403; the address itself isn’t blocked.
            </InfoTip>
          </h2>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">Paths that bots probe for secrets. Checked after your rules. Changes apply at once, with nothing to publish.</p>
        </div>
        <a href={DEFAULT_RULES_URL} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-input bg-card px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
          The full list
          <ExternalLink className="size-3.5" />
        </a>
      </div>
      <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 rounded-2xl bg-card px-4 py-3.5 shadow-card md:px-5">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{view.on ? 'On for this project' : 'Off for this project'}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {view.on ? 'Turning them off lets requests for these paths reach your deployments.' : 'Projects made before default rules keep them off until you turn them on. Check first that your app serves none of these paths.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {busy === 'all' && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
          <Switch checked={view.on} disabled={!may || !!busy} aria-label={view.on ? 'Turn the default rules off' : 'Turn the default rules on'} onCheckedChange={(v) => (v ? void turnAll(true) : setTurningOff('all'))} />
        </div>
      </div>
      <ul className="overflow-hidden rounded-2xl bg-card shadow-card">
        {view.rules.map((rule) => (
          <li key={rule.id} className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-b px-4 py-3.5 last:border-0 md:px-5', !rule.on && 'text-muted-foreground')}>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn('text-sm font-semibold', rule.on ? 'text-foreground' : 'text-muted-foreground')}>{rule.name}</span>
                {!rule.default && <Tag>Off by default</Tag>}
                {view.on && rule.on !== rule.default && <Tag tone={rule.on ? 'success' : 'warning'}>{rule.on ? 'Turned on' : 'Turned off'}</Tag>}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{rule.about}</p>
              <p className="mt-1 truncate font-mono text-xs text-subtle" title={rule.examples.join('  ')}>
                {rule.examples.slice(0, 4).join('  ')}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {busy === rule.id && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
              <Switch
                checked={rule.on}
                disabled={!may || !view.on || !!busy}
                aria-label={rule.on ? `Turn ${rule.name} off` : `Turn ${rule.name} on`}
                onCheckedChange={(v) => (v ? void turn(rule, true) : setTurningOff(rule))}
              />
            </div>
          </li>
        ))}
      </ul>
      {(changed > 0 || view.changed_by) && (
        <p className="mt-2 text-xs text-subtle">
          {changed > 0 ? `${changed} changed from the defaults. ` : view.on ? 'As they come. ' : ''}
          {view.changed_by && view.changed_at && (
            <span title={dateTime(Date.parse(view.changed_at))}>
              Last changed by {view.changed_by}, {ago(Date.parse(view.changed_at), now)}.
            </span>
          )}
        </p>
      )}
      {turningOff === 'all' && (
        <ConfirmDialog
          title="Turn off the default rules?"
          description={
            <>
              Requests for every path on this list will reach this project’s deployments again, such as <span className="font-mono">/.env</span> and <span className="font-mono">/.git/config</span>. Your choices for each rule are kept.
            </>
          }
          label="Turn off"
          busy="Turning off…"
          destructive
          onConfirm={() => turnAll(false)}
          onClose={() => setTurningOff(null)}
        />
      )}
      {turningOff && turningOff !== 'all' && (
        <ConfirmDialog
          title={`Turn off ${turningOff.name}?`}
          description={
            <>
              Requests for these paths will reach this project’s deployments again, such as <span className="font-mono">{turningOff.examples[0]}</span>. Other projects keep the rule.
            </>
          }
          label="Turn off"
          busy="Turning off…"
          destructive
          onConfirm={() => turn(turningOff, false)}
          onClose={() => setTurningOff(null)}
        />
      )}
    </section>
  )
}
