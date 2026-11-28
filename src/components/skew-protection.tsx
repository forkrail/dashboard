import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { toast } from 'sonner'

import { SaveButton, SettingCard } from '#/components/settings'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/components/ui/select'
import { Switch } from '#/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '#/components/ui/toggle-group'
import { q, saveSkewProtection } from '#/lib/api'
import type { SkewSettings } from '#/lib/data/types'
import { ago } from '#/lib/format'
import { changesProjects, membersOnly, useRole } from '#/lib/roles'
import { SKEW_DEFAULT_MAX_AGE_S, SKEW_MAX_ALLOWED_DOMAINS, ageWords, normalizeSkewDomain, validSkewDomain } from '#/lib/skew'

/** The maximum ages offered; a project's own other value is offered too. */
const AGES = [3_600, 6 * 3_600, 86_400, 7 * 86_400, 30 * 86_400]
const DEFAULT = 'default'
const NONE = 'none'

/**
 * Skew protection: a page loaded before a deployment keeps asking the
 * deployment it came from for its scripts and data, so a new deployment never
 * breaks it halfway. The routers pin a request that names one of the
 * project's deployments to it, while it's younger than the maximum age. One
 * Save sends what changed through the control function, as the CLI's
 * `forkrail project NAME --skew-protection …` does; it applies at once.
 */
export function SkewProtectionCard({ project, s }: { project: string; s: SkewSettings }) {
  const client = useQueryClient()
  const role = useRole()
  const can = changesProjects(role)
  const { data: list } = useQuery(q.deployments(project))
  // A project that never set it shows what its first deployment will make of it.
  const shownOn = s.set ? s.enabled : s.onForNew
  const savedAge = s.maxAgeDefault ? DEFAULT : String(s.maxAgeS)
  const savedThreshold = s.threshold?.deployment ?? NONE
  const [on, setOn] = useState(shownOn)
  const [age, setAge] = useState(savedAge)
  const [threshold, setThreshold] = useState(savedThreshold)
  const [domains, setDomains] = useState(s.allowedDomains)
  const [typed, setTyped] = useState('')
  const [saving, setSaving] = useState(false)

  const sameDomains = domains.length === s.allowedDomains.length && domains.every((d, i) => d === s.allowedDomains[i])
  const dirty = on !== shownOn || age !== savedAge || threshold !== savedThreshold || !sameDomains
  const candidate = normalizeSkewDomain(typed)
  const typedProblem = typed.trim() && !validSkewDomain(candidate) ? 'A domain name (app.example.com), *.example.com, or * for every site' : null
  const ages = [...new Set([...AGES, ...(s.maxAgeDefault ? [] : [s.maxAgeS])])].filter((a) => a !== SKEW_DEFAULT_MAX_AGE_S).sort((a, b) => a - b)
  // A threshold is one of the project's deployments; it's only a choice among the ready ones.
  const deployments = (list?.deployments ?? []).filter((d) => d.status === 'ready').slice(0, 25)

  const add = () => {
    if (!candidate || typedProblem || domains.includes(candidate) || domains.length >= SKEW_MAX_ALLOWED_DOMAINS) return
    setDomains([...domains, candidate])
    setTyped('')
  }

  const save = async () => {
    setSaving(true)
    // Only what changed; a new project's first save says on or off too, so it stays as shown.
    const change = {
      ...(on !== s.enabled || !s.set ? { enabled: on } : {}),
      ...(age !== savedAge ? { maxAgeS: age === DEFAULT ? null : Number(age) } : {}),
      ...(threshold !== savedThreshold ? { threshold: threshold === NONE ? null : threshold } : {}),
      ...(!sameDomains ? { allowedDomains: domains } : {}),
    }
    try {
      const r = await saveSkewProtection({ data: { project, ...change } })
      if (!r.ok) {
        toast.error("Skew protection wasn't saved", { description: r.error, duration: 15_000 })
        return
      }
      void client.invalidateQueries({ queryKey: ['settings', project] })
      toast.success(on ? 'Skew protection saved' : 'Skew protection is off', {
        description: on ? 'The routers pin requests at once; apps are told it’s on from the next deployment.' : 'Requests go to the current deployment from now on.',
      })
    } catch (e) {
      toast.error("Skew protection wasn't saved", { description: (e as Error).message, duration: 15_000 })
    } finally {
      setSaving(false)
    }
  }

  const hint = !can
    ? membersOnly(role, 'changing skew protection')
    : !s.set
      ? s.onForNew
        ? 'On for a new project: its first deployment turns it on and keeps it. No cost: the routers do the pinning.'
        : 'Never set, so off. No cost: the routers do the pinning.'
      : on
        ? `Requests may reach a deployment up to ${ageWords(Number(age === DEFAULT ? SKEW_DEFAULT_MAX_AGE_S : age))} old. No cost: the routers do the pinning.`
        : 'Off: every request goes to the current deployment.'

  return (
    <SettingCard
      title="Skew Protection"
      description="A page loaded before a new deployment keeps fetching from the deployment it came from, so a deploy never breaks it halfway. SvelteKit, Astro, Nuxt and React Router name their deployment in every request; the routers send such a request to it while it's younger than the maximum age."
      hint={hint}
      action={can ? <SaveButton busy={saving} dirty={dirty && !typedProblem} onClick={() => void save()} /> : undefined}
    >
      <label className="flex items-center gap-2.5 text-sm font-medium">
        <Switch checked={on} onCheckedChange={setOn} disabled={!can} aria-label="Skew protection" />
        {on ? 'On' : 'Off'}
        {!s.set && s.onForNew && <span className="text-xs font-normal text-muted-foreground">by default, for a new project</span>}
      </label>

      <div className={on ? 'mt-5 grid gap-5' : 'mt-5 grid gap-5 opacity-60'} aria-disabled={!on}>
        <div>
          <p className="text-sm font-medium">Maximum age</p>
          <p className="mt-0.5 text-xs text-muted-foreground">How old a deployment may be, from when it was made, and still be pinned to. Search engines' crawlers get 60 days.</p>
          <ToggleGroup type="single" variant="outline" value={age} onValueChange={(v) => v && setAge(v)} disabled={!can || !on} className="mt-2.5 flex-wrap" spacing={1}>
            <ToggleGroupItem value={DEFAULT} className="h-8 px-2.5 text-xs data-[state=on]:bg-foreground data-[state=on]:text-background">
              Default ({ageWords(SKEW_DEFAULT_MAX_AGE_S)})
            </ToggleGroupItem>
            {ages.map((a) => (
              <ToggleGroupItem key={a} value={String(a)} className="h-8 px-2.5 text-xs data-[state=on]:bg-foreground data-[state=on]:text-background">
                {ageWords(a)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        <div>
          <p className="text-sm font-medium">Deployment threshold</p>
          <p className="mt-0.5 text-xs text-muted-foreground">No request is pinned to this deployment or any made before it: for when one of them was broken and its pages should move on.</p>
          <Select value={threshold} onValueChange={setThreshold} disabled={!can || !on}>
            <SelectTrigger className="mt-2.5 w-full sm:w-96" aria-label="Deployment threshold">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>None</SelectItem>
              {/* A threshold set to a deployment no longer listed stays a choice. */}
              {s.threshold && !deployments.some((d) => d.id === s.threshold?.deployment) && (
                <SelectItem value={s.threshold.deployment}>
                  <span className="font-mono text-xs">{s.threshold.deployment}</span>
                </SelectItem>
              )}
              {deployments.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  <span className="font-mono text-xs">{d.id}</span>
                  <span className="text-muted-foreground">
                    {d.target === 'production' ? 'Production' : 'Preview'}, {ago(d.createdAt, Date.now())}
                    {d.current ? ', current' : ''}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <p className="text-sm font-medium">Allowed domains</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Other sites whose pages may send pinned requests here, such as a checkout on its own domain. Up to {SKEW_MAX_ALLOWED_DOMAINS}; other sites' requests go to the current deployment.
          </p>
          {domains.length > 0 && (
            <ul className="mt-2.5 flex flex-wrap gap-1.5">
              {domains.map((d) => (
                <li key={d} className="inline-flex h-7 items-center gap-1 rounded-full border border-input bg-card pr-1 pl-2.5 font-mono text-xs">
                  {d}
                  {can && on && (
                    <button type="button" onClick={() => setDomains(domains.filter((x) => x !== d))} aria-label={`Remove ${d}`} className="flex size-5 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground">
                      <X className="size-3" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {can && (
            <form
              className="mt-2.5 flex max-w-md items-start gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                add()
              }}
            >
              <div className="min-w-0 flex-1">
                <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="app.example.com" aria-label="Allowed domain" aria-invalid={!!typedProblem} disabled={!on || domains.length >= SKEW_MAX_ALLOWED_DOMAINS} spellCheck={false} autoComplete="off" />
                {typedProblem && <p className="mt-1 text-xs text-error">{typedProblem}</p>}
              </div>
              <Button type="submit" variant="outline" disabled={!on || !candidate || !!typedProblem || domains.includes(candidate) || domains.length >= SKEW_MAX_ALLOWED_DOMAINS}>
                <Plus />
                Add
              </Button>
            </form>
          )}
        </div>
      </div>
    </SettingCard>
  )
}
