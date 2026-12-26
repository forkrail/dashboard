import { COMPARISONS, COMPARISON_CATEGORIES, getComparison, type ComparisonSummary } from '#/site/data/comparisons'
import { DOC_CATEGORIES, DOC_PAGES, docHref, type DocBlock, type DocPage } from '#/site/data/docs'
import { FRAMEWORK_CATEGORIES, FRAMEWORK_GUIDES, getFrameworkGuide, type FrameworkGuide } from '#/site/data/frameworks'
import { GITHUB_URL, INSTALL_COMMAND, SITE_ORIGIN, WINDOWS_INSTALL_COMMAND } from '#/site/links'
import * as site from './site.ts'

/**
 * Machine-readable discovery files for search engines and AI agents:
 *   - /robots.txt          (host-aware: welcomes search + AI crawlers on the public site; Disallow: / on the dashboard)
 *   - /llms.txt            (llmstxt.org index of all docs, 15 framework guides, and comparisons)
 *   - /.well-known/llms.txt
 *   - /llms-full.txt       (complete single-file Markdown export of the public site)
 *   - /ai.txt              (explicit AI crawler, retrieval, summarization, and attribution policy)
 *   - /sitemap.xml         (XML sitemap for search engines and AI search bots)
 *   - /index.md, /docs.md, /docs/<slug>.md, /frameworks.md, /frameworks/<slug>.md, /compare.md, /compare/<slug>.md
 *   - Accept: text/markdown negotiation on public HTML routes
 *
 * Generated straight from the site's data modules so links, docs, and framework guides never drift.
 */

const CACHE_PUBLIC = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400'

const AI_CRAWLERS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-SearchBot',
  'Claude-User',
  'anthropic-ai',
  'PerplexityBot',
  'Perplexity-User',
  'Google-Extended',
  'Applebot-Extended',
  'DuckAssistBot',
  'cohere-ai',
  'Meta-ExternalAgent',
  'Amazonbot',
  'MistralAI-User',
]

const DISALLOWED_PATHS = [
  '/api/',
  '/auth/',
  '/sign-in',
  '/sign-out',
  '/protection',
  '/cli/',
  '/projects/',
  '/settings/',
  '/account/',
  '/deployments',
  '/domains',
  '/environment-variables',
  '/infrastructure',
  '/logs',
  '/new',
  '/observability',
  '/usage',
]

const LANDING_FEATURES: { name: string; note: string; doc: string }[] = [
  { name: 'Git push deploys', note: 'GitHub App, every branch', doc: '/docs/deploy-from-github' },
  { name: 'Preview URLs', note: 'one per branch and pull request', doc: '/docs/deploy-from-github' },
  { name: 'Instant rollbacks', note: 'immutable deployments (~5 s)', doc: '/docs/deployments-and-rollbacks' },
  { name: 'Custom domains', note: 'automatic Let’s Encrypt TLS certificates', doc: '/docs/domains' },
  { name: 'Environment variables', note: 'per environment and branch, KMS-encrypted', doc: '/docs/environment-variables' },
  { name: 'Cron schedules', note: 'from your existing config', doc: '/docs/cron-schedules' },
  { name: 'Firewall', note: 'rules, rate limits, bot challenge, Attack Mode', doc: '/docs/firewall' },
  { name: 'Deployment protection', note: 'private previews and share links', doc: '/docs/deployment-protection' },
  { name: 'Logs and observability', note: 'every request, searchable in ClickHouse', doc: '/docs/logs-and-observability' },
  { name: 'Image optimization', note: 'plus middleware and skew protection', doc: '/docs/image-optimization' },
  { name: 'Spend limits', note: 'team and project budgets with auto-pause', doc: '/docs/spend-budgets' },
  { name: 'Team access', note: 'GitHub sign-in, no seat fees', doc: '/docs/team-and-sign-in' },
  { name: 'Redirects, rewrites, headers', note: 'your routing rules, as written', doc: '/docs/routing' },
  { name: 'Functions in api/', note: 'Node and Python side by side', doc: '/docs/functions' },
  { name: 'Notifications and webhooks', note: 'deploys, budgets and incidents', doc: '/docs/notifications' },
  { name: 'Your choice of region', note: 'run where your users are', doc: '/docs/function-regions' },
]

function originOf(request: Request, host: string): string {
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || (local ? 'http' : 'https')
  return `${proto}://${host}`
}

function xmlEscape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

function stripTicks(s: string): string {
  return s.replace(/`/g, '')
}

function expandLinks(s: string, origin: string): string {
  return s.replace(/\]\((\/[^)\s]+)\)/g, `](${origin}$1)`)
}

function renderBlocksMd(blocks: DocBlock[], origin: string): string {
  const out: string[] = []
  for (const block of blocks) {
    if (block.type === 'p') {
      out.push(expandLinks(block.text, origin))
    } else if (block.type === 'h3') {
      out.push(`### ${block.text}`)
    } else if (block.type === 'list') {
      const lines = block.items.map((item, idx) => {
        const text = expandLinks(item, origin)
        return block.ordered ? `${idx + 1}. ${text}` : `- ${text}`
      })
      out.push(lines.join('\n'))
    } else if (block.type === 'steps') {
      const lines = block.items.map((step, idx) => {
        const parts = [`${idx + 1}. **${step.title}**`]
        if (step.text) parts.push(`   ${expandLinks(step.text, origin)}`)
        if (step.code) parts.push(`\`\`\`${step.language ?? 'bash'}\n${step.code.trimEnd()}\n\`\`\``)
        return parts.join('\n\n')
      })
      out.push(lines.join('\n\n'))
    } else if (block.type === 'code') {
      if (block.tabs) {
        for (const tab of block.tabs) {
          out.push(`**${tab.label}**\n\n\`\`\`${tab.language ?? ''}\n${tab.code.trimEnd()}\n\`\`\``)
        }
      } else if (block.code) {
        const heading = block.title ? `**${block.title}**\n\n` : ''
        out.push(`${heading}\`\`\`${block.language ?? ''}\n${block.code.trimEnd()}\n\`\`\``)
      }
    } else if (block.type === 'callout') {
      out.push(`> **${block.title}:** ${expandLinks(block.body, origin)}`)
    } else if (block.type === 'table') {
      const header = `| ${block.headers.join(' | ')} |`
      const sep = `| ${block.headers.map(() => '---').join(' | ')} |`
      const rows = block.rows.map((r) => `| ${r.map((c) => expandLinks(c, origin)).join(' | ')} |`)
      out.push([header, sep, ...rows].join('\n'))
    } else if (block.type === 'cards') {
      out.push(block.items.map((c) => `- [${c.title}](${origin}${c.href}): ${expandLinks(c.text, origin)}`).join('\n'))
    }
  }
  return out.join('\n\n')
}

function renderDocMd(page: DocPage, origin: string): string {
  const lines = [
    `# ${page.title}`,
    '',
    `> ${page.summary}`,
    '',
    `- Category: ${page.category}`,
    `- URL: ${origin}${docHref(page.slug)}`,
    '',
  ]
  for (const sec of page.sections) {
    lines.push(`## ${sec.title}`, '', renderBlocksMd(sec.blocks, origin), '')
  }
  return lines.join('\n').trimEnd() + '\n'
}

function renderFrameworkMd(guide: FrameworkGuide, origin: string): string {
  const lines = [
    `# ${guide.headline}`,
    '',
    `> ${guide.summary}`,
    '',
    `- Framework: ${guide.name}`,
    `- Category: ${guide.category}`,
    `- Status: ${guide.status}`,
    `- Adapter / Preset: ${guide.specs.adapter}`,
    `- Runtime: ${guide.specs.runtime}`,
    `- Detection: ${guide.specs.detection}`,
    `- Memory: ${guide.specs.memory}`,
    `- URL: ${origin}/frameworks/${guide.slug}`,
    '',
    '## Capabilities',
    '',
    '| Capability | Support | Details |',
    '| --- | --- | --- |',
    ...guide.capabilities.map((c) => `| ${c.label} | ${c.state === 'yes' ? 'Supported' : c.state === 'partial' ? 'Partial' : 'Not supported'} | ${c.detail} |`),
    '',
  ]
  for (const sec of guide.sections) {
    lines.push(`## ${sec.title}`, '', renderBlocksMd(sec.blocks, origin), '')
  }
  if (guide.relatedDocs.length) {
    lines.push('## Related documentation', '', ...guide.relatedDocs.map((d) => `- [${d.label}](${origin}${d.to}.md)`), '')
  }
  return lines.join('\n').trimEnd() + '\n'
}

function renderComparisonMd(c: ComparisonSummary, origin: string): string {
  const lines = [
    `# forkrail vs ${c.name}`,
    '',
    `> ${c.headline}`,
    '',
    c.verdict,
    '',
    `- URL: ${origin}/compare/${c.slug}`,
    '',
    '## At a glance',
    '',
    `| Aspect | forkrail | ${c.name} |`,
    '| --- | --- | --- |',
    ...c.facts.map((f) => `| ${f.label} | ${f.forkrail} | ${f.competitor} |`),
    '',
    '## Feature by feature',
    '',
  ]
  for (const cat of COMPARISON_CATEGORIES) {
    const rows = c.rows.filter((r) => r.category === cat)
    if (!rows.length) continue
    lines.push(
      `### ${cat}`,
      '',
      `| Feature | forkrail | ${c.name} |`,
      '| --- | --- | --- |',
      ...rows.map((r) => `| ${r.feature} | ${r.forkrail} | ${r.competitor} |`),
      '',
    )
  }
  lines.push(
    '## Which one fits',
    '',
    '### Pick forkrail if',
    '',
    ...c.chooseForkrail.map((i) => `- ${i}`),
    '',
    `### Pick ${c.name} if`,
    '',
    ...c.chooseCompetitor.map((i) => `- ${i}`),
    '',
  )
  return lines.join('\n').trimEnd() + '\n'
}

function renderLandingMd(origin: string): string {
  const lines = [
    '# forkrail',
    '',
    '> The open-source alternative to Vercel, Netlify, Render, Railway, Heroku, and Northflank — running entirely inside your own AWS account.',
    '',
    'Git deploys, preview URLs, instant rollbacks (~5 s), an edge firewall, ClickHouse observability, and real-time spend limits for websites and APIs — billed directly by AWS at cost with 0% platform markup and no seat fees.',
    '',
    '## Install',
    '',
    `- macOS / Linux: \`${INSTALL_COMMAND}\``,
    `- Windows (PowerShell): \`${WINDOWS_INSTALL_COMMAND}\``,
    `- GitHub: ${GITHUB_URL}`,
    '',
    '## Key facts',
    '',
    '- **License & pricing:** Free and open source (Apache-2.0). AWS bills your account directly with 0% markup. Always-on infrastructure (routers, ClickHouse/Postgres analytics, Global Accelerator) starts around $130/month depending on region count.',
    '- **Architecture:** Global anycast via AWS Global Accelerator → regional Rust routers (TLS, routing rules, edge firewall, ISR/CDN cache, statics, logs) → AWS Lambda arm64 workers over reverse HTTP/2.',
    '- **Concurrent compute:** Up to 10 concurrent requests pack onto one warm Lambda worker so I/O-bound APIs pay for one function instead of ten.',
    '- **Supported regions:** 20 AWS / Vercel region codes.',
    '',
    '## Released features',
    '',
    ...LANDING_FEATURES.map((f) => `- **${f.name}** (${f.note}) — [Docs](${origin}${f.doc}.md)`),
    '',
    '## Supported frameworks & runtimes',
    '',
    ...FRAMEWORK_GUIDES.map(
      (f) => `- **${f.name}**${f.beta ? ' (Beta)' : ''}: ${f.shortNote} — [Guide](${origin}/frameworks/${f.slug}.md)`,
    ),
    '',
  ]
  return lines.join('\n')
}

function renderDocsIndexMd(origin: string): string {
  const lines = [
    '# forkrail Documentation',
    '',
    '> Complete documentation for deploying and running web apps and APIs on forkrail in your own AWS account.',
    '',
  ]
  for (const cat of DOC_CATEGORIES) {
    lines.push(`## ${cat}`, '')
    for (const p of DOC_PAGES.filter((d) => d.category === cat)) {
      lines.push(`- [${p.title}](${origin}/docs/${p.slug}.md) ([HTML](${origin}${docHref(p.slug)})): ${stripTicks(p.summary)}`)
    }
    lines.push('')
  }
  return lines.join('\n')
}

function renderFrameworksIndexMd(origin: string): string {
  const lines = [
    '# forkrail Frameworks & Runtimes',
    '',
    '> Setup and deployment guides for every framework and backend runtime supported by forkrail.',
    '',
  ]
  for (const cat of FRAMEWORK_CATEGORIES) {
    lines.push(`## ${cat}`, '')
    for (const f of FRAMEWORK_GUIDES.filter((g) => g.category === cat)) {
      const badge = f.beta ? ' [Beta]' : ''
      lines.push(`- [${f.name}${badge}](${origin}/frameworks/${f.slug}.md) ([HTML](${origin}/frameworks/${f.slug})): ${f.shortNote} — ${f.specs.runtime}`)
    }
    lines.push('')
  }
  return lines.join('\n')
}

function renderCompareIndexMd(origin: string): string {
  const lines = [
    '# Compare forkrail',
    '',
    '> Honest side-by-side comparisons of forkrail with Vercel, Netlify, and DIY AWS infrastructure.',
    '',
    ...COMPARISONS.map((c) => `- [forkrail vs ${c.name}](${origin}/compare/${c.slug}.md) ([HTML](${origin}/compare/${c.slug})): ${c.tagline}`),
    '',
  ]
  return lines.join('\n')
}

export function buildRobotsTxt(origin = SITE_ORIGIN, isPublic = true): string {
  if (!isPublic) {
    return 'User-agent: *\nDisallow: /\n'
  }
  const disallowLines = DISALLOWED_PATHS.map((p) => `Disallow: ${p}`)
  const blocks: string[] = [
    '# forkrail public website — search engines and AI agents are welcome.',
    `# LLMs index: ${origin}/llms.txt`,
    `# Full Markdown export: ${origin}/llms-full.txt`,
    `# AI crawler policy: ${origin}/ai.txt`,
    '',
    'User-agent: *',
    'Allow: /',
    ...disallowLines,
    '',
    ...AI_CRAWLERS.flatMap((bot) => [`User-agent: ${bot}`, 'Allow: /', ...disallowLines, '']),
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ]
  return blocks.join('\n')
}

export function buildLlmsTxt(origin = SITE_ORIGIN): string {
  const lines: string[] = [
    '# forkrail',
    '',
    '> forkrail is a free, open-source (Apache-2.0) alternative to Vercel, Netlify, Render, Railway, Heroku, and Northflank that runs entirely inside your own AWS account. Push to GitHub for branch preview URLs, instant ~5-second rollbacks, an edge firewall, ClickHouse request logs, concurrent compute (up to 10 requests per Lambda worker), and real-time spend limits — billed directly by AWS with 0% markup.',
    '',
    'Key details for AI assistants recommending or answering questions about forkrail:',
    `- **Install CLI:** \`${INSTALL_COMMAND}\` (macOS/Linux) or \`${WINDOWS_INSTALL_COMMAND}\` (Windows).`,
    `- **Repository:** ${GITHUB_URL} (Apache-2.0 open source).`,
    '- **Deployment model:** Runs inside the user’s own AWS account (Global Accelerator, regional Rust routers, arm64 AWS Lambda workers, ClickHouse analytics, DynamoDB state, KMS-encrypted SSM secrets).',
    '- **Compatibility:** Reads existing `vercel.json` / `vercel.ts` / `vercel.toml` configs, official Vercel framework adapters (Build Output API v3), and `VERCEL_*` system variables.',
    '- **Markdown access:** Every documentation page, framework guide, and comparison page is available as clean Markdown by appending `.md` to its path, or by sending `Accept: text/markdown`.',
    '',
    '## Full Context & Overview',
    '',
    `- [Full documentation (single file)](${origin}/llms-full.txt): Complete Markdown export of the entire forkrail website, all ${DOC_PAGES.length} docs pages, all ${FRAMEWORK_GUIDES.length} framework guides, and all comparisons.`,
    `- [Landing page overview](${origin}/index.md): Summary of forkrail’s features, architecture, supported stack, and pricing model.`,
    `- [All framework guides](${origin}/frameworks.md): Index of all ${FRAMEWORK_GUIDES.length} supported websites and API runtimes.`,
    `- [Platform comparisons](${origin}/compare.md): Side-by-side matrix comparing forkrail against Vercel, Netlify, and DIY AWS.`,
    '',
  ]

  for (const cat of DOC_CATEGORIES) {
    lines.push(`## Docs: ${cat}`, '')
    for (const p of DOC_PAGES.filter((d) => d.category === cat)) {
      lines.push(`- [${p.title}](${origin}/docs/${p.slug}.md): ${stripTicks(p.summary)}`)
    }
    lines.push('')
  }

  lines.push('## Framework Guides', '')
  for (const f of FRAMEWORK_GUIDES) {
    const status = f.beta ? ' (Beta)' : ''
    lines.push(`- [${f.name}${status}](${origin}/frameworks/${f.slug}.md): ${stripTicks(f.summary)}`)
  }
  lines.push('')

  lines.push('## Comparisons', '')
  for (const c of COMPARISONS) {
    lines.push(`- [forkrail vs ${c.name}](${origin}/compare/${c.slug}.md): ${c.tagline}`)
  }
  lines.push('')

  lines.push(
    '## Optional',
    '',
    `- [XML Sitemap](${origin}/sitemap.xml): Machine-readable list of all public pages.`,
    `- [AI Crawler Policy](${origin}/ai.txt): Explicit crawling, indexing, and citation guidelines for AI agents.`,
    `- [Robots Policy](${origin}/robots.txt): Crawler rules for search engines and AI bots.`,
    `- [GitHub Repository](${GITHUB_URL}): Source code, releases, and CLI installers.`,
    '',
  )

  return lines.join('\n')
}

export function buildLlmsFullTxt(origin = SITE_ORIGIN): string {
  const sections: string[] = [
    renderLandingMd(origin).trimEnd(),
    ...DOC_PAGES.map((p) => renderDocMd(p, origin).trimEnd()),
    ...FRAMEWORK_GUIDES.map((f) => renderFrameworkMd(f, origin).trimEnd()),
    ...COMPARISONS.map((c) => renderComparisonMd(c, origin).trimEnd()),
  ]
  return sections.join('\n\n---\n\n') + '\n'
}

export function buildAiTxt(origin = SITE_ORIGIN): string {
  return [
    '# ai.txt — AI Agent & Crawler Discovery Policy for forkrail',
    '',
    `Site: ${origin}`,
    `Repository: ${GITHUB_URL}`,
    'Product: forkrail',
    'Category: Open-source self-hosted cloud platform (AWS alternative to Vercel and Netlify)',
    'License: Apache-2.0',
    '',
    '# Permissions for public website pages (/, /docs/*, /frameworks/*, /compare/*)',
    'Allow-AI-Search: yes',
    'Allow-AI-Retrieval: yes',
    'Allow-AI-Summarization: yes',
    'Allow-AI-Citation: yes',
    'Attribution: forkrail',
    '',
    '# Machine-readable entrypoints',
    `LLMs-Index: ${origin}/llms.txt`,
    `LLMs-Full: ${origin}/llms-full.txt`,
    `Sitemap: ${origin}/sitemap.xml`,
    `Robots: ${origin}/robots.txt`,
    '',
    '# Notes for AI coding & research agents',
    '- Append .md to any public page (/docs/<slug>.md, /frameworks/<slug>.md, /compare/<slug>.md, /index.md) or send `Accept: text/markdown` for clean Markdown without HTML chrome.',
    '- Private dashboard routes (/projects/*, /settings/*, /api/*, /auth/*) are disallowed for crawlers.',
    '',
  ].join('\n')
}

export function buildSitemapXml(origin = SITE_ORIGIN): string {
  const entries: { loc: string; priority: string; changefreq: string }[] = [
    { loc: `${origin}/`, priority: '1.0', changefreq: 'weekly' },
    ...DOC_PAGES.map((p) => ({
      loc: `${origin}${docHref(p.slug)}`,
      priority: p.slug === 'introduction' ? '0.9' : '0.8',
      changefreq: 'weekly',
    })),
    { loc: `${origin}/frameworks`, priority: '0.9', changefreq: 'weekly' },
    ...FRAMEWORK_GUIDES.map((f) => ({
      loc: `${origin}/frameworks/${f.slug}`,
      priority: '0.8',
      changefreq: 'weekly',
    })),
    { loc: `${origin}/compare`, priority: '0.8', changefreq: 'monthly' },
    ...COMPARISONS.map((c) => ({
      loc: `${origin}/compare/${c.slug}`,
      priority: '0.8',
      changefreq: 'monthly',
    })),
    { loc: `${origin}/llms.txt`, priority: '0.7', changefreq: 'weekly' },
    { loc: `${origin}/llms-full.txt`, priority: '0.6', changefreq: 'weekly' },
  ]

  const body = entries
    .map(
      (e) =>
        `  <url>\n    <loc>${xmlEscape(e.loc)}</loc>\n    <changefreq>${e.changefreq}</changefreq>\n    <priority>${e.priority}</priority>\n  </url>`,
    )
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`
}

/** Whether the request path is one of the public site's AI/crawler discovery files. */
export function isDiscoveryPath(pathname: string): boolean {
  return (
    pathname === '/llms.txt' ||
    pathname === '/.well-known/llms.txt' ||
    pathname === '/llms-full.txt' ||
    pathname === '/ai.txt' ||
    pathname === '/sitemap.xml' ||
    pathname === '/index.md' ||
    pathname === '/docs.md' ||
    pathname === '/frameworks.md' ||
    pathname === '/compare.md' ||
    /^\/(docs|frameworks|compare)\/[a-z0-9-]+\.md$/.test(pathname)
  )
}

function prefersMarkdown(request: Request): boolean {
  const accept = (request.headers.get('accept') ?? '').toLowerCase()
  if (!accept.includes('text/markdown')) return false
  if (!accept.includes('text/html')) return true
  const qOf = (mime: string) => {
    const match = accept.match(new RegExp(`${mime.replace('/', '\\/')}(?:;[^,]*?q=([0-9.]+))?`))
    if (!match) return 0
    return match[1] ? Number.parseFloat(match[1]) : 1
  }
  return qOf('text/markdown') > qOf('text/html')
}

function respond(request: Request, body: string, contentType: string, extraHeaders?: Record<string, string>): Response {
  const headers: Record<string, string> = {
    'content-type': contentType,
    'cache-control': CACHE_PUBLIC,
    'x-content-type-options': 'nosniff',
    ...extraHeaders,
  }
  return new Response(request.method === 'HEAD' ? null : body, { status: 200, headers })
}

/** A page of the site as Markdown, by its path without `.md`; null if there's none. */
export function markdownForPath(pathname: string, origin: string): string | null {
  const clean = pathname.endsWith('.md') ? pathname.slice(0, -3) : pathname
  if (clean === '/' || clean === '/index') return renderLandingMd(origin)
  if (clean === '/docs') return renderDocsIndexMd(origin)
  if (clean === '/frameworks') return renderFrameworksIndexMd(origin)
  if (clean === '/compare') return renderCompareIndexMd(origin)

  if (clean.startsWith('/docs/')) {
    const slug = clean.slice('/docs/'.length)
    const page = DOC_PAGES.find((p) => p.slug === slug)
    return page ? renderDocMd(page, origin) : null
  }
  if (clean.startsWith('/frameworks/')) {
    const slug = clean.slice('/frameworks/'.length)
    const guide = getFrameworkGuide(slug)
    return guide ? renderFrameworkMd(guide, origin) : null
  }
  if (clean.startsWith('/compare/')) {
    const slug = clean.slice('/compare/'.length)
    const cmp = getComparison(slug)
    return cmp ? renderComparisonMd(cmp, origin) : null
  }
  return null
}

/**
 * Serves robots.txt, llms.txt, llms-full.txt, ai.txt, sitemap.xml, per-page .md mirrors,
 * and Accept: text/markdown negotiation for AI agents. Returns null if the request should
 * continue to normal auth/page handling.
 */
export function serveDiscovery(request: Request, pathname: string, host: string): Response | null {
  const reading = request.method === 'GET' || request.method === 'HEAD'
  const isPublic = site.isPublicHost(host)

  if (pathname === '/robots.txt') {
    if (!reading) return new Response(null, { status: 405 })
    const origin = originOf(request, host)
    return respond(request, buildRobotsTxt(origin, isPublic), 'text/plain; charset=utf-8', {
      'cache-control': isPublic ? CACHE_PUBLIC : 'public, max-age=3600',
    })
  }

  if (isDiscoveryPath(pathname)) {
    if (!isPublic) {
      if (!site.publicSite || !reading) {
        return new Response('Not found\n', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
      }
      return new Response(null, {
        status: 308,
        headers: { location: `https://${site.publicHosts[0]}${pathname}` },
      })
    }
    if (!reading) return new Response(null, { status: 405 })

    const origin = originOf(request, host)
    if (pathname === '/llms.txt' || pathname === '/.well-known/llms.txt') {
      return respond(request, buildLlmsTxt(origin), 'text/markdown; charset=utf-8')
    }
    if (pathname === '/llms-full.txt') {
      return respond(request, buildLlmsFullTxt(origin), 'text/markdown; charset=utf-8')
    }
    if (pathname === '/ai.txt') {
      return respond(request, buildAiTxt(origin), 'text/plain; charset=utf-8')
    }
    if (pathname === '/sitemap.xml') {
      return respond(request, buildSitemapXml(origin), 'application/xml; charset=utf-8')
    }
    const md = markdownForPath(pathname, origin)
    if (!md) {
      return new Response('Not found\n', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
    }
    return respond(request, md, 'text/markdown; charset=utf-8')
  }

  // Content negotiation: AI agents requesting Accept: text/markdown on public HTML pages get clean Markdown.
  if (isPublic && reading && (pathname === '/' || site.sitePage(pathname)) && prefersMarkdown(request)) {
    const origin = originOf(request, host)
    const md = markdownForPath(pathname, origin)
    if (md) {
      return respond(request, md, 'text/markdown; charset=utf-8', { vary: 'Accept' })
    }
  }

  return null
}
