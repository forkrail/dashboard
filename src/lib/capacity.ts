/*
 * What the Capacity tab knows about sizes and limits: the machine family the
 * install runs on, how full is too full, and the AWS limits worth watching.
 */

/** Graviton burstable machines, smallest first. Below small a router runs out of memory (2026-11-06). */
export const T4G = [
  { type: 't4g.small', vcpu: 2, memGb: 2 },
  { type: 't4g.medium', vcpu: 2, memGb: 4 },
  { type: 't4g.large', vcpu: 2, memGb: 8 },
  { type: 't4g.xlarge', vcpu: 4, memGb: 16 },
  { type: 't4g.2xlarge', vcpu: 8, memGb: 32 },
] as const

/** Hours in an average month, as AWS bills them. */
export const MONTH_HOURS = 730

export type Room = { tone: 'success' | 'warning' | 'error'; label: string }

/** How much room a use leaves, in plain words: under 60% is plenty, under 85% busy, past that near the limit. */
export function room(used: number, limit: number): Room {
  const share = limit > 0 ? used / limit : 0
  if (share < 0.6) return { tone: 'success', label: 'Plenty of room' }
  if (share < 0.85) return { tone: 'warning', label: 'Getting busy' }
  return { tone: 'error', label: 'Near its limit' }
}

/** The machine's name tag as people would say it. */
export function machineRole(name: string) {
  if (name.includes('router')) return 'Router'
  if (name.includes('analytics')) return 'Analytics box'
  if (name.includes('bench')) return 'Test router'
  return name || 'Machine'
}

/** What a size gives, in words: "2 cores, 4 GB memory". */
export function sizeWords(s: { vcpu: number; memGb: number }) {
  return `${s.vcpu} ${s.vcpu === 1 ? 'core' : 'cores'}, ${s.memGb} GB memory`
}
