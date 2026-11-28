/*
 * A deployment's routing rules, as its vercel.json wrote them: the redirects,
 * rewrites and headers the router applies before anything reaches the
 * function (crates/common/src/rules). Read from the deployment's record, which
 * keeps the vercel.json it was built with; a framework preset's own routes
 * (an Angular site's fallback to index.html) are named, not listed.
 */

import type { ReactNode } from 'react'

type Obj = Record<string, unknown>
type Condition = { type?: string; key?: string; value?: unknown }

const KEYS = ['redirects', 'rewrites', 'headers', 'routes', 'cleanUrls', 'trailingSlash'] as const

/** Framework presets that add routes of their own, and what they do (crates/cli/src/framework.rs). */
const PRESETS: Record<string, string> = {
  Angular: 'any path its files don’t have answers with index.html',
  'Vue CLI': 'any path its files don’t have answers with index.html; hashed files are cached for good',
  'Create React App': 'any path its files don’t have answers with index.html; /static/ is cached for good',
  Docusaurus: 'hashed files are cached for good; a path it doesn’t have gets 404.html',
  Gatsby: 'hashed files are cached for good; a path it doesn’t have gets 404.html',
  Astro: '/assets/ and /_astro/ are cached for good',
}

const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null)
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj).filter((x): x is Obj => !!x) : [])
const text = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v))

/** How many rules a vercel.json has, and whether it sets cleanUrls or trailingSlash. */
export function routingCount(config: unknown) {
  const c = obj(config)
  if (!c) return 0
  return list(c.redirects).length + list(c.rewrites).length + list(c.headers).length + list(c.routes).filter((r) => !('handle' in r)).length
}

export function hasRouting(config: unknown, framework?: string) {
  const c = obj(config)
  return (!!c && KEYS.some((k) => k in c)) || (!!framework && framework in PRESETS)
}

/** One condition, in words: `header x-test matches yes|no`, `no cookie session`. */
function condition(c: Condition, missing: boolean) {
  const what = c.type === 'host' ? 'host' : `${c.type ?? '?'} ${c.key ?? ''}`.trim()
  if (missing) return c.value == null ? `no ${what}` : `${what} isn’t ${text(c.value)}`
  if (c.value == null) return `has ${what}`
  if (typeof c.value === 'string') return `${what} matches ${c.value}`
  const ops = obj(c.value) ?? {}
  const words: Record<string, string> = { eq: '=', neq: '≠', inc: 'is one of', ninc: 'is none of', pre: 'starts with', suf: 'ends with', re: 'matches', gt: '>', gte: '≥', lt: '<', lte: '≤' }
  return Object.entries(ops)
    .map(([op, v]) => `${what} ${words[op] ?? op} ${Array.isArray(v) ? v.join(', ') : text(v)}`)
    .join(' and ')
}

function when(r: Obj): string {
  const parts = [...list(r.has).map((c) => condition(c as Condition, false)), ...list(r.missing).map((c) => condition(c as Condition, true))]
  if (Array.isArray(r.methods)) parts.unshift((r.methods as string[]).join(', '))
  return parts.join('; ')
}

function redirectStatus(r: Obj) {
  if (typeof r.statusCode === 'number') return String(r.statusCode)
  return r.permanent === false ? '307' : '308'
}

const Mono = ({ children, muted }: { children: ReactNode; muted?: boolean }) => <span className={muted ? 'font-mono text-xs break-all text-muted-foreground' : 'font-mono text-xs break-all'}>{children}</span>

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead>
          <tr className="border-b text-xs text-muted-foreground">
            {head.map((h, i) => (
              <th key={h} className={i === 0 ? 'py-2 pr-3 pl-5 font-medium' : 'px-3 py-2 font-medium'}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, i) => (
            <tr key={i} className="border-b align-top last:border-0">
              {cells.map((c, j) => (
                <td key={j} className={j === 0 ? 'py-2 pr-3 pl-5' : 'px-3 py-2'}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Group({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <div className="border-t first:border-t-0">
      <p className="px-5 pt-3.5 pb-1 text-xs font-medium text-muted-foreground">
        {title} <span className="tnum">· {count}</span>
      </p>
      {children}
    </div>
  )
}

export function RoutingView({ config, framework }: { config: unknown; framework?: string }) {
  const c = obj(config) ?? {}
  const redirects = list(c.redirects)
  const rewrites = list(c.rewrites)
  const headers = list(c.headers)
  const routes = list(c.routes)
  const flags: string[] = []
  if (c.cleanUrls === true) flags.push('cleanUrls: /about serves about.html, and /about.html redirects to /about')
  if (c.trailingSlash === true) flags.push('trailingSlash: /about redirects to /about/')
  if (c.trailingSlash === false) flags.push('trailingSlash: /about/ redirects to /about')
  const preset = framework ? PRESETS[framework] : undefined
  return (
    <div>
      {(flags.length > 0 || preset) && (
        <ul className="flex flex-col gap-1.5 px-5 py-3.5 text-sm">
          {flags.map((f) => (
            <li key={f}>
              <Mono>{f.split(':')[0]}</Mono>
              <span className="text-muted-foreground">:{f.slice(f.indexOf(':') + 1)}</span>
            </li>
          ))}
          {preset && (
            <li>
              <span className="font-medium">{framework}’s own routes</span>
              <span className="text-muted-foreground">: {preset}</span>
            </li>
          )}
        </ul>
      )}
      {redirects.length > 0 && (
        <Group title="Redirects" count={redirects.length}>
          <Table
            head={['Source', 'Destination', 'Status', 'When']}
            rows={redirects.map((r) => [<Mono>{text(r.source)}</Mono>, <Mono>{text(r.destination)}</Mono>, <span className="tnum">{redirectStatus(r)}</span>, <span className="text-xs text-muted-foreground">{when(r) || 'always'}</span>])}
          />
        </Group>
      )}
      {rewrites.length > 0 && (
        <Group title="Rewrites" count={rewrites.length}>
          <Table
            head={['Source', 'Destination', 'When']}
            rows={rewrites.map((r) => [
              <Mono>{text(r.source)}</Mono>,
              <span>
                <Mono>{text(r.destination)}</Mono>
                {typeof r.statusCode === 'number' && <span className="ml-2 text-xs text-muted-foreground">with {r.statusCode}</span>}
              </span>,
              <span className="text-xs text-muted-foreground">{when(r) || 'when no file matches'}</span>,
            ])}
          />
        </Group>
      )}
      {headers.length > 0 && (
        <Group title="Headers" count={headers.length}>
          <Table
            head={['Source', 'Sets', 'When']}
            rows={headers.map((r) => [
              <Mono>{text(r.source)}</Mono>,
              <span className="flex flex-col gap-0.5">
                {list(r.headers).map((h, i) => (
                  <Mono key={i}>
                    {text(h.key)}: <span className="text-muted-foreground">{text(h.value)}</span>
                  </Mono>
                ))}
              </span>,
              <span className="text-xs text-muted-foreground">{when(r) || 'always'}</span>,
            ])}
          />
        </Group>
      )}
      {routes.length > 0 && (
        <Group title="Routes" count={routes.filter((r) => !('handle' in r)).length}>
          <Table
            head={['Match', 'Does', 'When']}
            rows={routes.map((r) =>
              'handle' in r
                ? [<span className="text-xs font-medium text-muted-foreground">then: {text(r.handle)}</span>, '', '']
                : [
                    <Mono>{text(r.src ?? r.source)}</Mono>,
                    <span className="flex flex-col gap-0.5">
                      {(r.dest ?? r.destination) != null && <Mono>→ {text(r.dest ?? r.destination)}</Mono>}
                      {(r.status ?? r.statusCode) != null && <span className="text-xs">status {text(r.status ?? r.statusCode)}</span>}
                      {Object.entries(obj(r.headers) ?? {}).map(([k, v]) => (
                        <Mono key={k}>
                          {k}: <span className="text-muted-foreground">{text(v)}</span>
                        </Mono>
                      ))}
                      {r.continue === true && <span className="text-xs text-muted-foreground">and goes on</span>}
                      {r.check === true && <span className="text-xs text-muted-foreground">if that exists</span>}
                    </span>,
                    <span className="text-xs text-muted-foreground">{when(r)}</span>,
                  ],
            )}
          />
        </Group>
      )}
    </div>
  )
}
