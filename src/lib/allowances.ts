/*
 * The free allowances, shared by the live data (server/metrics.ts), the sample
 * data and the usage page.
 *
 * Every account gets some use free each month: function time and invocations,
 * data sent out, the CDN's requests and data, queue messages, a few alarms and
 * the metrics they watch, health checks, database storage and, while the offer
 * lasts, hours of the routers' machine size. They're the account's, not the install's: the bill takes each off the
 * month's first use, whoever's it is. So day by day, until it runs out, these
 * projects get their share of the day's use, and whatever else runs in the
 * account gets the rest.
 *
 * The rest of the account's use comes from its bill (server/account-use.ts):
 * each whole day's use of the kind, less what forkrail measured of its own that
 * day. Anything forkrail doesn't measure (a load test's function time, say)
 * counts with the rest: it took its part of the allowance all the same. The
 * days the bill doesn't have yet, and the rest of the month, run on at the
 * pace so far.
 */

import type { AllowanceUnit, FreeAllowance, Usage } from './data/types'
import { billPace, fixedMonthly } from './usage.ts'

export type AllowanceSpec = {
  key: string
  label: string
  /** The bill's items it comes off, by key. */
  items: string[]
  unit: AllowanceUnit
  /** Free a month, in `unit`. */
  limit: number
  /** One `unit` at list price: from it and the account's bill, whether the account gets the allowance at all. */
  price: number
  /** An offer that ends: counted only while the account's bill shows it. */
  offer?: boolean
  /** Used at a steady rate (machines, alarms, what's stored), not with traffic. */
  steady?: boolean
  about: string
}

export const ALLOWANCES: AllowanceSpec[] = [
  { key: 'function-time', label: 'Function time', items: ['duration', 'builds'], unit: 'gb-hours', limit: 400_000 / 3600, price: 0.0000133334 * 3600, about: '400,000 GB-seconds a month' },
  { key: 'invocations', label: 'Function invocations', items: ['invocations'], unit: 'invocations', limit: 1_000_000, price: 0.2 / 1e6, about: '1 million a month' },
  { key: 'transfer', label: 'Data transfer', items: ['transfer'], unit: 'gb', limit: 100, price: 0.09, about: '100 GB sent out a month' },
  {
    key: 'machines',
    label: 'Router machines',
    items: ['routing', 'other'],
    unit: 'hours',
    limit: 750,
    price: 0.0168,
    offer: true,
    steady: true,
    about: "750 hours a month of the routers' machine size, while the offer lasts",
  },
  { key: 'alarms', label: 'Alarms', items: ['upkeep'], unit: 'alarms', limit: 10, price: 0.1, steady: true, about: '10 alarms a month' },
  { key: 'metrics', label: 'Metrics the alarms watch', items: ['upkeep'], unit: 'metrics', limit: 10, price: 0.3, steady: true, about: '10 metrics a month' },
  { key: 'health-checks', label: 'Health checks', items: ['upkeep'], unit: 'checks', limit: 50, price: 0.5, steady: true, about: '50 health checks a month, without their extras' },
  { key: 'cdn-transfer', label: 'CDN transfer', items: ['cdn-transfer'], unit: 'gb', limit: 1024, price: 0.085, about: '1 TB sent out by the CDN a month' },
  { key: 'cdn-requests', label: 'CDN requests', items: ['cdn-requests'], unit: 'requests', limit: 10_000_000, price: 1 / 1e6, about: '10 million a month' },
  { key: 'cdn-functions', label: 'Routing at the edge', items: ['cdn-requests'], unit: 'requests', limit: 2_000_000, price: 0.1 / 1e6, about: '2 million runs a month' },
  { key: 'queue-requests', label: 'Queue messages', items: ['jobs', 'running'], unit: 'requests', limit: 1_000_000, price: 0.4 / 1e6, about: '1 million requests a month' },
  { key: 'schedules', label: 'Messages due later', items: ['jobs'], unit: 'requests', limit: 14_000_000, price: 1 / 1e6, about: '14 million a month' },
  { key: 'key-requests', label: 'Key requests', items: ['storage-requests', 'running'], unit: 'requests', limit: 20_000, price: 3 / 1e6, about: '20,000 a month' },
  { key: 'own-logs', label: "forkrail's own logs", items: ['running'], unit: 'gb', limit: 5, price: 0.5, about: '5 GB a month' },
  { key: 'database-storage', label: 'Database storage', items: ['database-storage'], unit: 'gb-months', limit: 25, price: 0.25, steady: true, about: '25 GB a month of records, without backups' },
]

/** What the whole account used each whole day of each allowance's kind, and what it was charged for it. */
export type AccountUse = {
  /** The end of the days the bill has: from the month's start up to here. */
  through: number
  /** By day (its start), then allowance key, in the allowance's unit. A kind with no use that day isn't listed. */
  days: { day: number; use: Record<string, { quantity: number; cost: number }> }[]
  /** What the whole account was charged for use over those days, and the tax on it (absent when not read). */
  tax?: { usage: number; tax: number }
}

/**
 * These projects' use of one allowance's kind, by day of the month: how much,
 * in its unit, and what that cost at list price, item by item.
 */
export type Meter = { mine: number[]; costs: Record<string, number[]> }

const DAY = 86_400_000
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

/**
 * Each allowance these projects got this month, from their use (`meters`, by
 * allowance key) and the account's (`account`; null when its bill couldn't be
 * read: the rest of the account is then taken to use none, and an offer that
 * ends isn't counted, since nothing says it's still on).
 */
export function freeAllowances(meters: Record<string, Meter>, account: AccountUse | null, m: { from: number; to: number; since: number; daysInMonth: number }): FreeAllowance[] {
  const today = Math.max(0, Math.min(m.daysInMonth - 1, Math.floor((m.to - m.from) / DAY)))
  // How far into the month, and what's left of it, counted as the bill's own pace is (lib/usage.ts monthPace).
  const elapsed = Math.max(0.05, (m.to - m.since) / DAY)
  const left = Math.max(0, (m.from + m.daysInMonth * DAY - m.to) / DAY)
  const todayDone = Math.max(0, Math.min(1, (m.to - (m.from + today * DAY)) / DAY))
  // The whole days the bill has, by day of the month.
  const known = account ? Math.max(0, Math.min(today, Math.round((account.through - m.from) / DAY))) : 0
  const billDay = new Map((account?.days ?? []).map((d) => [Math.round((d.day - m.from) / DAY), d.use]))
  const out: FreeAllowance[] = []
  for (const spec of ALLOWANCES) {
    const meter = meters[spec.key]
    if (!meter) continue
    const mine = meter.mine.map((q, d) => (d <= today ? Math.max(0, q) : 0))
    const used = sum(mine)
    if (used <= 0) continue
    const seen = Array.from({ length: known }, (_, d) => billDay.get(d)?.[spec.key] ?? { quantity: 0, cost: 0 })
    const [quantity, charged] = [sum(seen.map((s) => s.quantity)), sum(seen.map((s) => s.cost))]
    // Whether the account gets it at all: what its bill left uncharged. Prices vary a little by
    // region and kind, so half of what it should have left is taken as yes.
    if (quantity > 0) {
      if (quantity - charged / spec.price < 0.5 * Math.min(spec.limit, quantity)) continue
    } else if (spec.offer) continue
    // The rest of the account, each whole day the bill has; after that at its pace over those days.
    const othersOn = seen.map((s, d) => Math.max(0, s.quantity - mine[d]))
    const othersRate = known > 0 ? sum(othersOn) / known : 0
    const others = (d: number) => (d < known ? othersOn[d] : d < today ? othersRate : othersRate * todayDone)

    // Day by day, the day's use takes what's left of the allowance, shared by whose use it was.
    let remaining = spec.limit
    let [theirs, free] = [0, 0]
    const daily = mine.map(() => 0)
    const byItem: Record<string, number> = {}
    for (let d = 0; d <= today; d++) {
      const [q, o] = [mine[d], others(d)]
      if (q + o <= 0 || remaining <= 0) continue
      const taken = Math.min(remaining, q + o)
      remaining -= taken
      theirs += (taken * o) / (q + o)
      const f = (taken * q) / (q + o)
      free += f
      if (q <= 0) continue
      for (const [item, costs] of Object.entries(meter.costs)) {
        const off = (costs[d] ?? 0) * (f / q)
        daily[d] += off
        byItem[item] = (byItem[item] ?? 0) + off
      }
    }
    const usd = sum(daily)
    const perUnit = sum(Object.values(meter.costs).map((c) => sum(c.slice(0, today + 1)))) / used
    // The rest of the month at the pace so far (steady use at its latest whole day's rate), shared the same way.
    const rate = spec.steady && today > 0 ? mine[today - 1] : used / elapsed
    const [restMine, restOthers] = [rate * left, othersRate * left]
    const restFree = restMine + restOthers > 0 ? (Math.min(remaining, restMine + restOthers) * restMine) / (restMine + restOthers) : 0
    out.push({
      key: spec.key,
      label: spec.label,
      about: spec.about,
      unit: spec.unit,
      limit: spec.limit,
      used,
      free,
      others: account ? theirs : null,
      left: remaining,
      usd,
      daily,
      byItem,
      monthUsd: usd + restFree * perUnit,
    })
  }
  return out
}

/** All the allowances took off so far, the whole month at the pace so far, and by day. */
export function freeTotals(u: { free?: FreeAllowance[]; days: number[] }) {
  const list = u.free ?? []
  return {
    usd: sum(list.map((f) => f.usd)),
    month: sum(list.map((f) => f.monthUsd)),
    daily: u.days.map((_, d) => sum(list.map((f) => f.daily[d] ?? 0))),
  }
}

/**
 * The tax: the account's own rate (`Usage.taxRate`) on what's left after the
 * free allowances, so far and by day, and for the month at the pace so far
 * (`listMonth`, the items' month at list price). Nothing when the rate isn't known.
 */
export function taxTotals(u: { taxRate?: number; free?: FreeAllowance[]; days: number[]; items: { daily: number[] }[] }, listMonth: number) {
  const rate = u.taxRate ?? 0
  const free = freeTotals(u)
  const daily = u.days.map((_, d) => rate * Math.max(0, sum(u.items.map((i) => i.daily[d] ?? 0)) - (free.daily[d] ?? 0)))
  return { rate, usd: sum(daily), daily, month: rate * Math.max(0, listMonth - free.month) }
}

/** How many items the projects page's usage card names. */
const TOP = 4

/**
 * The month so far in a few figures, for the projects page: what traffic cost
 * and what's fixed (at list price), what the free allowances took off and what
 * tax adds, so far and for the month at this pace, and the items that cost the most.
 */
export function monthCost(u: Usage) {
  const sumOf = (fixed: boolean) => u.items.filter((i) => i.fixed === fixed).reduce((a, i) => a + i.usd, 0)
  const [usage, fixed, monthly] = [sumOf(false), sumOf(true), fixedMonthly(u)]
  const free = freeTotals(u)
  const tax = taxTotals(u, billPace(usage, fixed, monthly, u))
  const top = u.items
    .filter((i) => !i.fixed && i.usd > 0)
    .sort((a, b) => b.usd - a.usd)
    .slice(0, TOP)
    .map(({ key, label, unit, quantity, usd, alone }) => ({ key, label, unit, quantity, usd, alone }))
  return { top, usage, fixed, fixedMonthly: monthly, free: free.usd, freeMonth: free.month, tax: tax.usd, taxMonth: tax.month, taxRate: tax.rate, from: u.from, to: u.to, since: u.since, daysInMonth: u.daysInMonth }
}

/** The month's bill so far, and what it comes to at this pace: after what's free, with tax. */
export function monthTotals(c: Omit<ReturnType<typeof monthCost>, 'top'>) {
  return {
    total: Math.max(0, c.usage + c.fixed - c.free) + c.tax,
    pace: Math.max(0, billPace(c.usage, c.fixed, c.fixedMonthly, c) - c.freeMonth) + c.taxMonth,
  }
}

/** A tax rate in words: "14.9%". */
export const taxPercent = (rate: number) => `${Number((rate * 100).toFixed(1))}%`

/** What an allowance took off one item so far. */
export function freeOn(u: { free?: FreeAllowance[] }, item: string) {
  return sum((u.free ?? []).map((f) => f.byItem[item] ?? 0))
}

const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const short = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 })

/** Enough digits to tell small amounts apart, no more. */
function digits(q: number) {
  if (q === 0) return '0'
  if (q >= 100) return whole.format(q)
  if (q >= 10) return q.toFixed(1)
  return q.toFixed(2)
}

/** An allowance's quantity in its unit: "111 GB-hours", "1M", "100 GB", "750 hours". */
export function allowanceQuantity(unit: AllowanceUnit, q: number) {
  switch (unit) {
    case 'gb-hours':
      return `${digits(q)} GB-hours`
    case 'invocations':
    case 'requests':
      return q < 10_000 ? whole.format(q) : short.format(q)
    case 'gb':
      return `${digits(q)} GB`
    case 'hours':
      return `${whole.format(q)} hours`
    case 'alarms':
      return `${digits(q)} alarms`
    case 'metrics':
      return `${digits(q)} metrics`
    case 'checks':
      return `${digits(q)} checks`
    case 'gb-months':
      return q > 0 && q < 0.1 ? `${digits(q * 1024)} MB` : `${digits(q)} GB`
  }
}
