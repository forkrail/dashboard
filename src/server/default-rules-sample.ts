/*
 * The default firewall rules in the sample data (server/firewall-sample.ts),
 * kept in memory per project, as the control function shows and changes them
 * (crates/cli/src/firewall_defaults.rs): on for the sample's projects, as for
 * a project made after them.
 */

import { DEFAULT_RULES, type DefaultRulesView } from '../lib/default-rules.ts'

type Choices = { disabled: boolean; off: Set<string>; on: Set<string>; changed_by: string | null; changed_at: string | null }

const choices = new Map<string, Choices>()

function of(project: string): Choices {
  let c = choices.get(project)
  if (!c) {
    c = { disabled: false, off: new Set(), on: new Set(), changed_by: null, changed_at: null }
    choices.set(project, c)
  }
  return c
}

export function sampleDefaultRules(project: string): DefaultRulesView {
  const c = of(project)
  return {
    on: !c.disabled,
    rules: DEFAULT_RULES.map(({ on: dflt, ...r }) => ({ ...r, default: dflt, on: !c.disabled && (dflt ? !c.off.has(r.id) : c.on.has(r.id)) })),
    changed_by: c.changed_by,
    changed_at: c.changed_at,
  }
}

/** Turn them on or off as a whole: the project's choices are kept for when they're on again. */
export function setSampleDefaultRules(project: string, on: boolean, actor: string): DefaultRulesView {
  const c = of(project)
  c.disabled = !on
  c.changed_by = actor
  c.changed_at = new Date().toISOString()
  return sampleDefaultRules(project)
}

export function setSampleDefaultRule(project: string, id: string, on: boolean, actor: string): DefaultRulesView {
  const rule = DEFAULT_RULES.find((r) => r.id === id)
  if (!rule) throw new Error(`there's no default rule ${JSON.stringify(id)}`)
  const c = of(project)
  if (c.disabled) throw new Error(`${project}'s default rules are off: turn them on first`)
  c.off.delete(id)
  c.on.delete(id)
  if (rule.on && !on) c.off.add(id)
  if (!rule.on && on) c.on.add(id)
  c.changed_by = actor
  c.changed_at = new Date().toISOString()
  return sampleDefaultRules(project)
}
