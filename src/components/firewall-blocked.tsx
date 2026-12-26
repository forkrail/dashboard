/*
 * The Firewall section's Blocked list: the requests the firewall answered
 * instead of the deployment (denied, challenged, rate limited, held, or
 * redirected), newest first, a page at a time, with the rule or IP block that
 * did it by name. Each row opens its request in the logs.
 */

import { Link, useNavigate } from '@tanstack/react-router'
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { ChevronRight, Loader2, X } from 'lucide-react'

import { q } from '#/lib/api'
import { ACTED, ACTION_META, type FwEvent, type FwRange, FW_RANGES, type TrafficAction, ruleLabel } from '#/lib/firewall'
import { ago, clock, dateTime, day, flag, useNow } from '#/lib/format'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '#/components/ui/select'
import { Panel, Segmented, Tag } from './common'
import { ActionTag, FirewallTabHeader, RangePicker, Unavailable } from './firewall-section'
import { Bone } from './skeletons'
import { DEFAULT_RULES } from '#/lib/default-rules'

/** One action, one rule or IP block by id. */
export type BlockedSearch = { action?: TrafficAction; rule?: string }

const ACTION_OPTIONS: { value: 'all' | TrafficAction; label: string }[] = [{ value: 'all', label: 'All' }, ...ACTED.map((a) => ({ value: a, label: ACTION_META[a].label }))]

export function FirewallBlocked({ project, search }: { project: string; search: BlockedSearch & { range?: FwRange } }) {
  const range = search.range ?? '24h'
  const navigate = useNavigate()
  const view = useQuery(q.firewall(project))
  const config = view.data?.config
  // The default rules, where they're on for this project (lib/default-rules.ts).
  const defaults = !!useQuery(q.firewallMitigations(project)).data?.default_rules?.on
  const list = useInfiniteQuery({ ...q.firewallEvents(project, range, search.action ? [search.action] : undefined, search.rule), placeholderData: keepPreviousData, refetchInterval: 30_000, refetchIntervalInBackground: false })
  const rows = list.data?.pages.flatMap((p) => p.events) ?? []
  const now = useNow(list.data?.pages[0]?.now ?? 0, 30_000)
  const go = (patch: Partial<BlockedSearch & { range: FwRange }>) =>
    void navigate({ to: '/projects/$project/firewall/blocked', params: { project }, search: { range: search.range, action: search.action, rule: search.rule, ...patch }, replace: true, resetScroll: false })
  const chosen = search.rule ? ruleLabel(config, search.rule) : null

  return (
    <>
      <FirewallTabHeader
        actions={
          <>
            <Select value={search.rule ?? 'all'} onValueChange={(v) => go({ rule: v === 'all' ? undefined : v })}>
              <SelectTrigger className="w-56" aria-label="Which rule">
                <SelectValue>{chosen ? chosen.name : 'Every rule'}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Every rule</SelectItem>
                <SelectItem value="attack_mode">Attack mode</SelectItem>
                {config && config.rules.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>Rules</SelectLabel>
                    {config.rules.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
                {defaults && (
                  <SelectGroup>
                    <SelectLabel>Default rules</SelectLabel>
                    {DEFAULT_RULES.map((r) => (
                      <SelectItem key={r.log_id} value={r.log_id}>
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
                {config && config.ips.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>IP blocks</SelectLabel>
                    {config.ips.map((x) => (
                      <SelectItem key={x.id} value={x.id}>
                        {x.ip}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
                {search.rule && chosen?.kind === 'unknown' && <SelectItem value={search.rule}>{search.rule}</SelectItem>}
              </SelectContent>
            </Select>
            <RangePicker value={range} onChange={(r) => go({ range: r })} />
          </>
        }
      />

      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3">
          <Segmented label="Which answers" value={search.action ?? 'all'} onChange={(v) => go({ action: v === 'all' ? undefined : v })} options={ACTION_OPTIONS} className="max-w-full overflow-x-auto" />
          {search.rule && (
            <button type="button" onClick={() => go({ rule: undefined })} className="inline-flex h-9 items-center gap-1 rounded-full border border-signal-line bg-signal-soft pr-1.5 pl-3.5 text-sm text-signal-ink">
              <span className="max-w-48 truncate">{chosen?.name ?? search.rule}</span>
              <span className="flex size-6 items-center justify-center rounded-full hover:bg-foreground/10" aria-label="Every rule">
                <X className="size-3.5" />
              </span>
            </button>
          )}
          {list.isFetching && list.data && <Loader2 className="ml-auto size-4 animate-spin text-muted-foreground" />}
        </div>
        {list.isError ? (
          <Unavailable error={list.error} />
        ) : !list.data ? (
          <div aria-busy="true" aria-label="Loading">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="flex items-center gap-4 border-b px-5 py-3.5 last:border-0">
                <Bone className="w-28" />
                <Bone className="w-24" />
                <Bone className={i % 2 ? 'w-1/4' : 'w-1/3'} />
                <Bone className="ml-auto w-16" />
              </div>
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <p className="text-sm font-medium">Nothing {search.action ? ACTION_META[search.action].label.toLowerCase() : 'answered by the firewall'} in the {FW_RANGES[range].label.toLowerCase()}</p>
            <p className="mt-1 text-sm text-muted-foreground">{search.action || search.rule ? 'Choose another action or rule, or a longer window.' : 'Every request went on to your deployment.'}</p>
          </div>
        ) : (
          <>
            <div className="hidden grid-cols-[150px_minmax(0,150px)_minmax(0,1fr)_120px_minmax(0,170px)_44px_16px] gap-x-4 border-b px-5 py-2 text-xs font-medium text-muted-foreground lg:grid">
              <span>Time (UTC)</span>
              <span>Client</span>
              <span>Request</span>
              <span>Action</span>
              <span>Rule</span>
              <span className="text-right">Status</span>
              <span />
            </div>
            <ol>
              {rows.map((e) => (
                <EventRow key={e.id} project={project} e={e} now={now} rule={ruleLabel(config, e.rule)} />
              ))}
            </ol>
            {list.hasNextPage && (
              <div className="flex justify-center border-t p-3">
                <Button size="sm" variant="outline" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                  {list.isFetchingNextPage ? 'Loading…' : 'Load more'}
                </Button>
              </div>
            )}
          </>
        )}
      </Panel>
    </>
  )
}

function EventRow({ project, e, now, rule }: { project: string; e: FwEvent; now: number; rule: ReturnType<typeof ruleLabel> }) {
  return (
    <li className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 border-b px-5 py-3 text-sm transition-colors last:border-0 hover:bg-muted/50 lg:grid-cols-[150px_minmax(0,150px)_minmax(0,1fr)_120px_minmax(0,170px)_44px_16px]">
      <span className="min-w-0">
        <Link
          to="/projects/$project/logs"
          params={{ project }}
          search={{ request: e.id, at: e.time }}
          className="tnum font-mono text-xs whitespace-nowrap after:absolute after:inset-0"
          title={`${dateTime(e.time)}. Open in the logs`}
        >
          {day(e.time)}, {clock(e.time)}
        </Link>
        <span className="ml-2 text-xs whitespace-nowrap text-subtle lg:hidden">{ago(e.time, now)}</span>
      </span>
      <span className="justify-self-end lg:hidden">
        <ActionTag action={e.action} />
      </span>
      <span className="flex min-w-0 items-center gap-1.5" title={[e.client, e.asn ? `AS${e.asn} ${e.asOrg}` : '', e.agent].filter(Boolean).join('\n')}>
        <span aria-hidden className="text-xs">
          {flag(e.country)}
        </span>
        <span className="truncate font-mono text-xs text-foreground">{e.client}</span>
        <span className="shrink-0 font-mono text-2xs text-subtle">{e.country}</span>
      </span>
      <span className="col-span-2 min-w-0 lg:col-span-1" title={`${e.method} ${e.host}${e.path}`}>
        <span className="flex min-w-0 items-baseline gap-1.5 font-mono text-xs">
          <span className="shrink-0 font-medium text-muted-foreground">{e.method}</span>
          <span className="truncate text-foreground">{e.path}</span>
        </span>
        <span className="mt-0.5 flex min-w-0 items-center gap-2 text-xs text-subtle">
          <span className="max-w-[45%] shrink-0 truncate">{e.host}</span>
          {e.ja4 && (
            <span className="min-w-0 truncate font-mono" title={`The client's TLS fingerprint (JA4): ${e.ja4}`}>
              JA4 {e.ja4}
            </span>
          )}
        </span>
      </span>
      <span className="hidden lg:block">
        <ActionTag action={e.action} />
      </span>
      <span className="col-span-2 flex min-w-0 items-center gap-1.5 text-xs lg:col-span-1">
        <span className={cn('truncate text-foreground', rule.kind === 'unknown' && 'font-mono')} title={e.rule}>
          {rule.ip ? rule.ip.ip : rule.name}
        </span>
        {rule.kind === 'ip' && <Tag className="h-5 shrink-0 px-1.5 text-2xs">IP block</Tag>}
        <span className="tnum ml-auto font-mono text-muted-foreground lg:hidden">{e.status}</span>
      </span>
      <span className={cn('tnum hidden text-right font-mono text-xs lg:block', e.status >= 400 ? 'text-warning' : 'text-foreground')}>{e.status || '—'}</span>
      <ChevronRight className="hidden size-4 text-subtle lg:block" aria-hidden />
    </li>
  )
}
