/*
 * The Live traffic tab with FORKRAIL_DATA=sample: five minutes of requests
 * made up ten seconds at a time from a seed, so a reload shows the same
 * window and each refresh moves it on, as the live one does.
 */

import { hash, rng } from '../lib/data/fixtures.ts'
import type { Traffic, TrafficAnswers } from '../lib/data/types.ts'

const WINDOW_S = 300
const BUCKET = 10_000

/** Countries with where their visitors mostly are and a share of the requests; `west` of them go to us-west-1. */
const PLACES: { code: string; lat: number; lon: number; share: number; west: number; ms: number }[] = [
  { code: 'US', lat: 38.6, lon: -92.4, share: 0.46, west: 0.3, ms: 190 },
  { code: 'GB', lat: 52.1, lon: -1.2, share: 0.07, west: 0, ms: 260 },
  { code: 'DE', lat: 50.4, lon: 9.8, share: 0.06, west: 0, ms: 280 },
  { code: 'IN', lat: 20.6, lon: 77.9, share: 0.06, west: 0.1, ms: 420 },
  { code: 'CA', lat: 46.8, lon: -80.4, share: 0.05, west: 0.2, ms: 210 },
  { code: 'BR', lat: -21.2, lon: -46.3, share: 0.04, west: 0, ms: 330 },
  { code: 'KE', lat: -1.3, lon: 36.8, share: 0.04, west: 0, ms: 360 },
  { code: 'JP', lat: 35.6, lon: 139.4, share: 0.03, west: 0.85, ms: 300 },
  { code: 'AU', lat: -32.4, lon: 147.1, share: 0.03, west: 0.9, ms: 340 },
  { code: 'FR', lat: 47.1, lon: 2.4, share: 0.03, west: 0, ms: 270 },
  { code: 'NL', lat: 52.2, lon: 5, share: 0.025, west: 0, ms: 265 },
  { code: 'SG', lat: 1.35, lon: 103.8, share: 0.02, west: 0.6, ms: 380 },
  { code: 'BD', lat: 23.8, lon: 90.4, share: 0.02, west: 0, ms: 410 },
  { code: 'MX', lat: 20.1, lon: -100.5, share: 0.02, west: 0.55, ms: 230 },
  { code: 'ZA', lat: -28.5, lon: 26.3, share: 0.012, west: 0, ms: 390 },
  { code: 'AE', lat: 24.6, lon: 54.9, share: 0.01, west: 0, ms: 370 },
  { code: 'KR', lat: 37.2, lon: 127.3, share: 0.008, west: 0.8, ms: 320 },
]

const PROJECTS = [
  { name: 'listings', share: 0.31, ms: 280 },
  { name: 'search', share: 0.22, ms: 640 },
  { name: 'search-mirror', share: 0.13, ms: 410 },
  { name: 'bookings', share: 0.1, ms: 590 },
  { name: 'docs-site', share: 0.09, ms: 24 },
  { name: 'rentals', share: 0.07, ms: 520 },
  { name: 'forkrail-web', share: 0.05, ms: 60 },
  { name: 'reviews', share: 0.03, ms: 470 },
]

export function traffic(now: number): Traffic {
  const through = Math.floor(now / BUCKET) * BUCKET - BUCKET
  const from = through - WINDOW_S * 1000
  const series: Traffic['series'] = []
  const byCountry = new Map<string, { requests: number; byRouter: Record<string, number> }>()
  for (let t = from; t < through; t += BUCKET) {
    const r = rng(`traffic:${t}`)
    // About 5 a second, rising and falling over the minutes, now and then a burst.
    const base = 50 * (1 + 0.25 * Math.sin(t / 90_000) + (r() < 0.08 ? 0.9 * r() : 0)) * (0.85 + r() * 0.3)
    const step: Record<string, number> = {}
    for (const p of PLACES) {
      const n = Math.round(base * p.share * (0.6 + r() * 0.8))
      if (!n) continue
      const west = Math.round(n * p.west * (0.8 + r() * 0.4))
      const c = byCountry.get(p.code) ?? { requests: 0, byRouter: {} }
      c.requests += n
      c.byRouter['us-east-1'] = (c.byRouter['us-east-1'] ?? 0) + n - Math.min(n, west)
      if (west) c.byRouter['us-west-1'] = (c.byRouter['us-west-1'] ?? 0) + Math.min(n, west)
      byCountry.set(p.code, c)
      step['us-east-1'] = (step['us-east-1'] ?? 0) + n - Math.min(n, west)
      if (west) step['us-west-1'] = (step['us-west-1'] ?? 0) + Math.min(n, west)
    }
    series.push({ t, byRouter: step })
  }
  const total = (region: string, last = series) => last.reduce((a, s) => a + (s.byRouter[region] ?? 0), 0)
  const all = total('us-east-1') + total('us-west-1')
  const r = rng(`traffic-shape:${Math.floor(through / 60_000)}`)
  const countries: Traffic['countries'] = PLACES.filter((p) => byCountry.has(p.code)).map((p) => {
    const c = byCountry.get(p.code)!
    const jitter = rng(hash(p.code))
    return {
      code: p.code,
      lat: p.lat + (jitter() - 0.5),
      lon: p.lon + (jitter() - 0.5),
      requests: c.requests,
      p50Ms: p.ms * (0.9 + r() * 0.2),
      errors: r() < 0.15 ? 1 : 0,
      byRouter: c.byRouter,
    }
  })
  countries.sort((a, b) => b.requests - a.requests)
  const answers = (n: number): TrafficAnswers => {
    const files = Math.round(n * 0.12)
    const cache = Math.round(n * 0.05)
    const redirects = Math.round(n * 0.02)
    const blocked = Math.round(n * 0.01)
    return { functions: n - files - cache - redirects - blocked, files, cache, redirects, blocked, other: 0 }
  }
  const lastMinute = series.slice(-6)
  const errors = countries.reduce((a, c) => a + c.errors, 0)
  const routers: Traffic['routers'] = ['us-east-1', 'us-west-1'].map((region) => {
    const n = total(region)
    return {
      region,
      requests: n,
      perSecond: total(region, lastMinute) / 60,
      p50Ms: region === 'us-east-1' ? 240 : 310,
      errors: region === 'us-east-1' ? errors : 0,
      bytesOut: n * 23_000,
      answered: answers(n),
    }
  })
  return {
    windowS: WINDOW_S,
    through,
    totals: {
      requests: all,
      perSecond: routers.reduce((a, x) => a + x.perSecond, 0),
      countries: countries.length,
      p50Ms: 252,
      p95Ms: 1_180,
      errors,
      bytesOut: all * 23_000,
    },
    countries,
    routers,
    functions: routers.map((x) => ({
      region: x.region,
      requests: x.answered.functions,
      invocations: Math.round(x.answered.functions * 0.42),
      coldStarts: Math.round(x.answered.functions * 0.004) + (x.region === 'us-west-1' ? 2 : 1),
      projects: x.region === 'us-east-1' ? 14 : 9,
    })),
    projects: PROJECTS.map((p) => ({ name: p.name, requests: Math.round(all * p.share * (0.85 + r() * 0.3)), p50Ms: p.ms, errors: p.name === 'search' ? errors : 0 })).sort((a, b) => b.requests - a.requests),
    series,
  }
}
