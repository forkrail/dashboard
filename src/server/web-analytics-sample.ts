/*
 * Made-up Web Analytics for FORKRAIL_DATA=sample: the same shapes as
 * web-analytics.ts, for the sample websites that have it on. Numbers are
 * seeded by project and time, so a page reloads to the same figures, and a
 * filter scales them by its share of the visitors, as if every dimension
 * were independent of the others.
 */

import * as fx from '../lib/data/fixtures.ts'
import {
  LIST_ROWS,
  WEB_DIMENSIONS,
  type WebDimension,
  type WebEnv,
  type WebFilters,
  type WebRange,
  type WebRow,
  type WebStats,
  flagOf,
  noLists,
  webWindow,
} from '../lib/web-analytics.ts'

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** A number from 0 to 1, the same for the same text. */
const unit = (s: string) => fx.hash(s) / 0xffffffff

type Weighted = [key: string, weight: number][]

type SiteAnalytics = {
  /** Visitors on an ordinary weekday, in production. */
  daily: number
  pages: Weighted
  routes: Weighted
  events: [name: string, share: number, perVisitor: number, properties: Record<string, Weighted>][]
  flags: Record<string, Weighted>
}

const SHOP_EVENTS: SiteAnalytics['events'] = [
  [
    'Add to cart',
    0.14,
    1.7,
    {
      product: [
        ['linen-shirt', 5],
        ['canvas-tote', 4],
        ['wool-beanie', 3],
        ['field-jacket', 2],
      ],
      variant: [
        ['M', 5],
        ['L', 4],
        ['S', 3],
      ],
    },
  ],
  [
    'Checkout',
    0.045,
    1.05,
    {
      method: [
        ['card', 7],
        ['paypal', 2],
        ['apple-pay', 3],
      ],
      items: [
        ['1', 6],
        ['2', 3],
        ['3', 1],
      ],
    },
  ],
  [
    'Signup',
    0.03,
    1,
    {
      plan: [
        ['free', 8],
        ['member', 2],
      ],
    },
  ],
]

const SITES: Record<string, SiteAnalytics> = {
  storefront: {
    daily: 2_150,
    pages: [
      ['/', 30],
      ['/products', 16],
      ['/products/linen-shirt', 9],
      ['/products/canvas-tote', 7],
      ['/products/wool-beanie', 5],
      ['/cart', 8],
      ['/blog', 4],
      ['/blog/how-we-dye', 3],
      ['/search', 6],
    ],
    routes: [
      ['/', 30],
      ['/products', 16],
      ['/products/[slug]', 21],
      ['/cart', 8],
      ['/blog', 4],
      ['/blog/[slug]', 3],
      ['/search', 6],
    ],
    events: SHOP_EVENTS,
    flags: {
      'new-checkout': [
        ['true', 1],
        ['false', 1],
      ],
      'hero-copy': [
        ['a', 3],
        ['b', 2],
      ],
    },
  },
  journal: {
    daily: 1_240,
    pages: [
      ['/', 26],
      ['/posts/building-a-cabin', 18],
      ['/posts/winter-garden', 11],
      ['/posts/sourdough-notes', 9],
      ['/tags/garden', 5],
      ['/about', 4],
      ['/posts/a-year-offline', 7],
    ],
    routes: [],
    events: [
      [
        'Newsletter signup',
        0.04,
        1,
        {
          position: [
            ['footer', 5],
            ['inline', 3],
            ['popup', 1],
          ],
        },
      ],
      [
        'Share',
        0.025,
        1.2,
        {
          network: [
            ['copy-link', 5],
            ['x', 2],
            ['mastodon', 2],
            ['email', 1],
          ],
        },
      ],
    ],
    flags: {},
  },
  marketplace: {
    daily: 3_400,
    pages: [
      ['/', 28],
      ['/collections/new', 10],
      ['/collections/sale', 9],
      ['/products/walnut-desk', 7],
      ['/products/oak-shelf', 6],
      ['/search', 8],
      ['/cart', 7],
      ['/checkout', 3],
      ['/blog/small-spaces', 3],
      ['/account/orders', 2],
    ],
    routes: [
      ['/', 28],
      ['/collections/[handle]', 19],
      ['/products/[slug]', 13],
      ['/search', 8],
      ['/cart', 7],
      ['/checkout', 3],
      ['/blog/[slug]', 3],
      ['/account/orders', 2],
    ],
    events: SHOP_EVENTS,
    flags: {
      'new-checkout': [
        ['true', 3],
        ['false', 1],
      ],
      'free-shipping-banner': [
        ['on', 1],
        ['off', 1],
      ],
    },
  },
  handbook: {
    daily: 610,
    pages: [
      ['/', 14],
      ['/docs/getting-started', 22],
      ['/docs/deploying', 13],
      ['/docs/configuration', 10],
      ['/docs/cli', 8],
      ['/changelog', 6],
      ['/pricing', 5],
    ],
    routes: [
      ['/', 14],
      ['/docs/[topic]', 53],
      ['/changelog', 6],
      ['/pricing', 5],
    ],
    events: [
      [
        'Search',
        0.18,
        2.4,
        {
          query: [
            ['deploy', 5],
            ['env', 4],
            ['domains', 3],
            ['cli login', 2],
            ['rollback', 2],
          ],
        },
      ],
      [
        'Copy code',
        0.22,
        3.1,
        {
          language: [
            ['bash', 6],
            ['ts', 3],
            ['json', 2],
          ],
        },
      ],
      [
        'Feedback',
        0.012,
        1,
        {
          helpful: [
            ['yes', 4],
            ['no', 1],
          ],
        },
      ],
    ],
    flags: {
      'docs-search-v2': [
        ['true', 1],
        ['false', 3],
      ],
    },
  },
}

const REFERRERS: Weighted = [
  ['google.com', 40],
  ['news.ycombinator.com', 9],
  ['x.com', 7],
  ['github.com', 6],
  ['duckduckgo.com', 5],
  ['bing.com', 4],
  ['reddit.com', 4],
  ['linkedin.com', 2],
  ['producthunt.com', 2],
]
/** Visitors who came from another site: the rest came direct. */
const REFERRED = 0.58
const UTM: Record<'utm_source' | 'utm_medium' | 'utm_campaign' | 'utm_term' | 'utm_content', { share: number; keys: Weighted }> = {
  utm_source: {
    share: 0.12,
    keys: [
      ['newsletter', 6],
      ['x', 3],
      ['producthunt', 2],
      ['partner-blog', 1],
    ],
  },
  utm_medium: {
    share: 0.12,
    keys: [
      ['email', 6],
      ['social', 4],
      ['referral', 2],
    ],
  },
  utm_campaign: {
    share: 0.1,
    keys: [
      ['winter-launch', 5],
      ['black-friday', 4],
      ['weekly-digest', 3],
    ],
  },
  utm_term: {
    share: 0.02,
    keys: [
      ['linen', 2],
      ['desk', 1],
    ],
  },
  utm_content: {
    share: 0.03,
    keys: [
      ['hero-link', 3],
      ['footer-link', 1],
    ],
  },
}
const COUNTRIES: Weighted = [
  ['US', 34],
  ['DE', 11],
  ['GB', 9],
  ['IN', 7],
  ['CA', 5],
  ['FR', 5],
  ['NL', 4],
  ['BR', 3],
  ['JP', 3],
  ['AU', 3],
  ['ES', 2],
  ['SE', 2],
  ['PL', 2],
  ['BD', 1],
]
const DEVICES: Weighted = [
  ['Desktop', 57],
  ['Mobile', 39],
  ['Tablet', 4],
]
const BROWSERS: Weighted = [
  ['Chrome', 52],
  ['Safari', 27],
  ['Firefox', 7],
  ['Edge', 6],
  ['Samsung Internet', 3],
  ['Opera', 2],
  ['DuckDuckGo', 1],
]
const OSES: Weighted = [
  ['Windows', 31],
  ['iOS', 24],
  ['Mac', 19],
  ['Android', 18],
  ['GNU/Linux', 5],
  ['Chrome OS', 1],
]

/** Projects that have it on in this server's memory, starting with the sample's own choice. */
const switchedOn = new Set(['storefront', 'journal', 'marketplace', 'handbook'])

export const analyticsOn = (project: string) => switchedOn.has(project)

export function setAnalytics(project: string, enabled: boolean) {
  if (enabled) switchedOn.add(project)
  else switchedOn.delete(project)
  return { ok: true as const, result: { project, analytics: enabled } }
}

/** Visitors' share of the day each UTC hour: most in Europe's afternoon and America's day. */
const HOURLY = [0.6, 0.5, 0.42, 0.38, 0.36, 0.4, 0.5, 0.68, 0.86, 0.98, 1.05, 1.1, 1.16, 1.24, 1.36, 1.46, 1.5, 1.48, 1.42, 1.34, 1.2, 1.04, 0.86, 0.72]
const hourShare = (t: number) => HOURLY[new Date(t).getUTCHours()] / HOURLY.reduce((a, b) => a + b, 0)

/** When the sample's data starts: the day it was switched on, six weeks back. */
const firstOf = (now: number) => Math.floor(now / DAY) * DAY - 44 * DAY + 9 * HOUR

const ENV_SHARE: Record<WebEnv, number> = { production: 1, preview: 0.035, all: 1.035 }

/** Visitors and views of one bucket, before filters. */
function bucketAt(site: SiteAnalytics, project: string, t: number, bucketMs: number, now: number) {
  const first = firstOf(now)
  let visitors = 0
  let views = 0
  // A bucket of days adds up its days; an hour is its share of the day.
  const days = bucketMs >= DAY ? bucketMs / DAY : 1
  for (let i = 0; i < days; i++) {
    const day = bucketMs >= DAY ? t + i * DAY : Math.floor(t / DAY) * DAY
    if (day + DAY <= first || day > now) continue
    const weekday = new Date(day).getUTCDay()
    const growth = 1 + ((day - first) / DAY) * 0.006
    const noise = 0.86 + unit(`${project}:${day}`) * 0.28
    let v = site.daily * (weekday === 0 || weekday === 6 ? 0.78 : 1) * growth * noise
    if (bucketMs < DAY) v *= hourShare(t) * (0.8 + unit(`${project}:${t}`) * 0.4)
    if (bucketMs < DAY && (t < first || t > now)) v = 0
    visitors += v
    views += v * (2.1 + unit(`${project}:ppv:${t + i}`) * 0.7)
  }
  return { visitors, views, bounce: 38 + unit(`${project}:bounce:${t}`) * 14 }
}

const sum = (w: Weighted) => w.reduce((a, [, n]) => a + n, 0)
const shareIn = (w: Weighted, key: string) => (w.find(([k]) => k === key)?.[1] ?? 0) / Math.max(1, sum(w))

/** Each dimension's keys and the share of the visitors each has (they needn't add up to 1). */
function weights(site: SiteAnalytics, project: string, demo = false): Record<Exclude<WebDimension, 'event' | 'flag'>, { key: string; share: number }[]> {
  const norm = (w: Weighted, of = 1) => w.map(([key, n]) => ({ key, share: (n / sum(w)) * of }))
  const host = demo ? 'example.com' : (fx.getProject(project, Date.now())?.domains[0] ?? `${project}.example.com`)
  return {
    path: norm(site.pages, 1.35),
    route: norm(site.routes, 1.35),
    host: norm([
      [host, 92],
      [demo ? 'example.forkrail.com' : `${project}.forkrail.com`, 7],
      [`www.${host}`, 1],
    ]),
    referrer: norm(REFERRERS, REFERRED),
    utm_source: norm(UTM.utm_source.keys, UTM.utm_source.share),
    utm_medium: norm(UTM.utm_medium.keys, UTM.utm_medium.share),
    utm_campaign: norm(UTM.utm_campaign.keys, UTM.utm_campaign.share),
    utm_term: norm(UTM.utm_term.keys, UTM.utm_term.share),
    utm_content: norm(UTM.utm_content.keys, UTM.utm_content.share),
    country: norm(COUNTRIES),
    device: norm(DEVICES),
    browser: norm(BROWSERS),
    os: norm(OSES),
  }
}

/** The share of visitors the filters keep. */
function kept(site: SiteAnalytics, project: string, filters: WebFilters, demo = false) {
  const w = weights(site, project, demo)
  let share = 1
  for (const d of WEB_DIMENSIONS) {
    const v = filters[d]
    if (v === undefined) continue
    if (d === 'event') share *= site.events.find(([name]) => name === v)?.[1] ?? 0
    else if (d === 'flag') {
      const f = flagOf(v)
      share *= f && site.flags[f.name] ? shareIn(site.flags[f.name], f.value) * 0.6 : 0
    } else share *= Math.min(1, w[d].find((r) => r.key === v)?.share ?? 0)
  }
  return share
}

export function webStats(project: string, range: WebRange, env: WebEnv, filters: WebFilters, now: number, demo = false): WebStats {
  const { bucketMs, count, from, previousFrom } = webWindow(range, now)
  const site = SITES[project]
  const blank: WebStats = {
    range,
    env,
    bucketMs,
    recorded: true,
    first: null,
    at: now,
    totals: { visitors: 0, views: 0, bounce: null },
    previous: { visitors: 0, views: 0, bounce: null },
    series: Array.from({ length: count }, (_, i) => ({ t: from + i * bucketMs, visitors: 0, views: 0, bounce: null })),
    lists: noLists(),
    properties: [],
  }
  // Only the sample's own analytics sites have data, kept when they're switched off: the rest show how to start.
  if (!site) return blank
  const scale = ENV_SHARE[env] * kept(site, project, filters, demo)
  // Hours count a visitor in each hour they came; the day, once.
  const once = bucketMs < DAY ? 0.84 : 1
  const series = blank.series.map((p) => {
    const b = bucketAt(site, project, p.t, bucketMs, now)
    const visitors = Math.round(b.visitors * scale)
    return { t: p.t, visitors, views: Math.round(b.views * scale), bounce: visitors ? b.bounce : null }
  })
  const totalsOf = (points: { visitors: number; views: number; bounce: number | null }[]) => {
    const visitors = Math.round(points.reduce((a, p) => a + p.visitors, 0) * once)
    const views = points.reduce((a, p) => a + p.views, 0)
    const counted = points.filter((p) => p.bounce != null)
    const bounce = counted.length
      ? counted.reduce((a, p) => a + p.bounce! * p.visitors, 0) /
        Math.max(
          1,
          counted.reduce((a, p) => a + p.visitors, 0),
        )
      : null
    return { visitors, views, bounce }
  }
  // The window before: its buckets, up to as far into the last one as this window is into its own.
  const previousPoints = Array.from({ length: Math.ceil((from - previousFrom) / bucketMs) }, (_, i) => {
    const b = bucketAt(site, project, previousFrom + i * bucketMs, bucketMs, now)
    const visitors = Math.round(b.visitors * scale)
    return { visitors, views: Math.round(b.views * scale), bounce: visitors ? b.bounce : null }
  })
  const totals = totalsOf(series)

  const rows = (list: { key: string; share: number }[], d: string): WebRow[] =>
    list
      .map(({ key, share }) => {
        const visitors = Math.round(totals.visitors * Math.min(1, share) * (0.92 + unit(`${project}:${d}:${key}`) * 0.16))
        return { key, visitors, views: Math.round(visitors * (totals.views / Math.max(1, totals.visitors)) * (0.8 + unit(`${project}:${d}:v:${key}`) * 0.4)) }
      })
      .filter((r) => r.visitors > 0)
      .sort((a, b) => b.visitors - a.visitors || b.views - a.views)
      .slice(0, LIST_ROWS)

  const lists = noLists()
  const w = weights(site, project, demo)
  for (const [d, list] of Object.entries(w) as [Exclude<WebDimension, 'event' | 'flag'>, { key: string; share: number }[]][]) {
    // A filtered dimension has the one row, all of the visitors.
    const v = filters[d]
    lists[d] = v !== undefined ? [{ key: v, visitors: totals.visitors, views: totals.views }] : rows(list, d)
  }
  // An event filter keeps the visitors who sent it: they're all in its row.
  const base = filters.event !== undefined ? 1 / Math.max(1e-9, site.events.find(([n]) => n === filters.event)?.[1] ?? 1) : 1
  lists.event = site.events
    .filter(([name]) => filters.event === undefined || name === filters.event)
    .map(([name, share, per]) => {
      const visitors = Math.round(totals.visitors * Math.min(1, share * base) * (0.9 + unit(`${project}:ev:${name}`) * 0.2))
      return { key: name, visitors, views: Math.round(visitors * per) }
    })
    .filter((r) => r.visitors > 0)
    .sort((a, b) => b.visitors - a.visitors)
  lists.flag = Object.entries(site.flags)
    .flatMap(([name, values]) => values.map(([value]) => ({ key: `${name}=${value}`, share: shareIn(values, value) * 0.6 })))
    .filter((f) => filters.flag === undefined || f.key === filters.flag)
    .map((f) => {
      const visitors = Math.round(totals.visitors * (filters.flag !== undefined ? 1 : f.share))
      return { key: f.key, visitors, views: Math.round(visitors * 2.6) }
    })
    .filter((r) => r.visitors > 0)
    .sort((a, b) => b.visitors - a.visitors)

  const event = filters.event !== undefined ? site.events.find(([n]) => n === filters.event) : undefined
  const properties = event
    ? Object.entries(event[3])
        .flatMap(([key, values]) =>
          values.map(([value]) => {
            const row = lists.event[0]
            const share = shareIn(values, value)
            return { key, value, visitors: Math.round((row?.visitors ?? 0) * share), count: Math.round((row?.views ?? 0) * share) }
          }),
        )
        .filter((p) => p.count > 0)
        .sort((a, b) => a.key.localeCompare(b.key) || b.count - a.count)
    : []

  return {
    ...blank,
    first: firstOf(now),
    totals,
    previous: totalsOf(previousPoints),
    series,
    lists,
    properties,
  }
}

/**
 * What the page shows a project with no page views yet, under its setup guide:
 * the sample shop's figures on example.com, the same on every install and for
 * every project, so it reads as an example and never as anyone's own.
 */
export function demoStats(range: WebRange, env: WebEnv, now: number): WebStats {
  return webStats('storefront', range, env, {}, now, true)
}

/** Visitors in the last three minutes: a share of the hour's, changing every half minute. */
export function webOnline(project: string, env: WebEnv, now: number): number {
  const site = SITES[project]
  if (!site || !switchedOn.has(project)) return 0
  const tick = Math.floor(now / 30_000)
  return Math.round(site.daily * hourShare(now) * (3 / 60) * ENV_SHARE[env] * (0.6 + unit(`${project}:online:${tick}`) * 0.8))
}
