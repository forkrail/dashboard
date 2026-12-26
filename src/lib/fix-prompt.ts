/**
 * "Fix with AI" on a failed deployment: a prompt that hands an AI agent (Claude Code, Codex, Cursor,
 * a chat) what it needs to fix the build: the error, the build log's last lines and where the app
 * came from, with anything that looks like a secret taken out first.
 *
 * The builder already hides the project's own environment variable values in the log
 * (`[NAME hidden]`, crates/cli/src/buildlog.rs `Mask`). A log can still hold secrets that aren't
 * among them (a token a tool printed, a password in a database address, a key in a config file
 * it echoed), and this text leaves the dashboard for someone else's service, so known secret
 * shapes are hidden again here. Logs a chat app reads over MCP (server/mcp/tools.ts) go through it too.
 */

import type { BuildLine } from './data/types'

const HIDDEN = '[hidden]'

/** Words in a name that say its value is a secret. */
const SECRET_WORD = '(?:secret|token|passw(?:or)?d|api[_-]?key|apikey|access[_-]?key|private[_-]?key|auth[_-]?key|credentials?|signature|dsn|conn(?:ection)?[_-]?string)'

/** Secrets by their shape, each replaced whole. */
const SHAPES: RegExp[] = [
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, // AWS access key id
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, // GitHub
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bglpat-[A-Za-z0-9_-]{20,}\b/g, // GitLab
  /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/g, // Slack
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}\b/g, // Anthropic, OpenAI
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}\b/g, // Stripe secret and restricted keys
  /\bwhsec_[A-Za-z0-9+/=]{16,}\b/g, // webhook signing secrets
  /\bAIza[0-9A-Za-z_-]{35}\b/g, // Google API key
  /\bnpm_[A-Za-z0-9]{36}\b/g,
  /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g, // SendGrid
  /\bfr[kmrc]_[A-Za-z0-9_-]{16,}\b/g, // forkrail's own tokens
  /\bvercel_blob_(?:rw|client)_[A-Za-z0-9_+/=-]{8,}/g, // a Files store's tokens
  /\b(?:napi|npg)_[A-Za-z0-9]{10,}\b/g, // Neon API keys and database passwords
  /\b(?:sbp|sb_secret)_[A-Za-z0-9_-]{16,}\b/g, // Supabase
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, // JWT
]

/** Not a value the builder, or a rule above, hid already: `[NAME hidden]`, `[hidden]`. */
const NOT_YET = '(?!\\[(?:[A-Za-z0-9_]+ )?hidden\\])'

/** Secrets by where they sit, with what's kept around them. */
const PLACES: [RegExp, string][] = [
  // A password in an address: postgres://user:pass@host, redis://:pass@host, https://x-access-token:ghs_…@github.com
  [/\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@]*:)[^\s/@]+@/gi, `$1${HIDDEN}@`],
  // An Authorization header's credentials (with a digit in them, so "Bearer authentication failed" stays).
  [/\b(Bearer|Basic)\s+(?=[A-Za-z0-9._~+/=-]*[0-9])[A-Za-z0-9._~+/=-]{8,}/g, `$1 ${HIDDEN}`],
  // NAME="value", all of it to the closing quote: DB_PASSWORD="a b c", SESSION_KEY='…'
  [new RegExp(`\\b((?:[A-Za-z_][\\w.-]*)?${SECRET_WORD}[\\w.-]*=)(["'])${NOT_YET}[^"'\\n]{4,}\\2`, 'gi'), `$1$2${HIDDEN}$2`],
  [new RegExp(`\\b([A-Z][A-Z0-9_]*_KEY=)(["'])${NOT_YET}[^"'\\n]{4,}\\2`, 'g'), `$1$2${HIDDEN}$2`],
  // NAME=value in a shell, an env file or an address's query: DB_PASSWORD=…, ?token=…, X-Amz-Signature=…
  [new RegExp(`\\b((?:[A-Za-z_][\\w.-]*)?${SECRET_WORD}[\\w.-]*=)(["']?)${NOT_YET}[^\\s"'&]{4,}`, 'gi'), `$1$2${HIDDEN}`],
  // An env-style NAME_KEY=value (CONVEX_DEPLOY_KEY, SESSION_KEY): in capitals, a key is a variable's, not prose.
  [new RegExp(`\\b([A-Z][A-Z0-9_]*_KEY=)(["']?)${NOT_YET}[^\\s"'&]{4,}`, 'g'), `$1$2${HIDDEN}`],
  // name = value and NAME: value (an ini file, YAML), when the value looks like a secret: long, with a digit, and no code.
  [new RegExp(`\\b((?:[A-Za-z_][\\w.-]*)?${SECRET_WORD}[\\w-]*\\s*[=:]\\s+)(?=[^\\s]*\\d)[\\w+/=~-]{8,}(?![\\w.(])`, 'gi'), `$1${HIDDEN}`],
  // --password value on a command line.
  [new RegExp(`(\\s--?[\\w-]*${SECRET_WORD}\\s+)(["']?)(?!-)${NOT_YET}[^\\s"']{4,}`, 'gi'), `$1$2${HIDDEN}`],
  // "name": "value" in JSON, YAML or code, the name quoted (an unquoted one is often prose: "Unexpected token: 'export'").
  [new RegExp(`(["'])([\\w.-]*${SECRET_WORD}[\\w.-]*)\\1(\\s*:\\s*)(["'])(?!\\[[A-Za-z0-9_]+ hidden\\])[^"'\\s]{4,}\\4`, 'gi'), `$1$2$1$3$4${HIDDEN}$4`],
]

const KEY_BEGIN = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/
const KEY_END = /-----END [A-Z0-9 ]*PRIVATE KEY-----/

/** One line with every secret shape and place in it hidden. */
export function hideSecrets(line: string): string {
  let out = line
  for (const shape of SHAPES) out = out.replace(shape, HIDDEN)
  for (const [place, keep] of PLACES) out = out.replace(place, keep)
  return out
}

/** Lines with their secrets hidden, each at its place; null for one inside a private key printed over several. */
export function hiddenLines(lines: string[]): (string | null)[] {
  let inKey = false
  return lines.map((line) => {
    if (inKey) {
      const ends = KEY_END.exec(line)
      if (!ends) return null
      inKey = false
      return hideSecrets(line.slice(ends.index + ends[0].length))
    }
    const begin = line.search(KEY_BEGIN)
    if (begin < 0) return hideSecrets(line)
    const ends = KEY_END.exec(line.slice(begin))
    inKey = !ends
    return `${hideSecrets(line.slice(0, begin))}[private key hidden]${ends ? hideSecrets(line.slice(begin + ends.index + ends[0].length)) : ''}`
  })
}

/** What the prompt is made from: the failed deployment as the page has it. */
export type FixInput = {
  project: string
  id: string
  target: 'production' | 'preview'
  framework?: string
  git?: { repo: string; branch: string; sha: string }
  /** The step it failed at, from the log (Building, Installing dependencies, Publishing…). */
  failedStep?: string
  error: string | null
  lines: Pick<BuildLine, 'text' | 'level'>[]
  /** The names of the environment variables it was built with (never their values). */
  envKeys?: string[]
}

/** Longest a log line is kept: a minified bundle can print one of thousands of characters. */
const LINE_MAX = 400
/** Most of the log's last lines the prompt carries. */
const LINES_MAX = 120

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s)

/**
 * The prompt, at most `max` characters: the log's last lines are dropped from the top until it
 * fits, so a short one (for a link) still has the error and the lines nearest it.
 */
export function fixPrompt(input: FixInput, max = 12_000): string {
  const where = [
    `Project: ${input.project}${input.framework && input.framework !== 'Other' ? ` (${input.framework})` : ''}`,
    input.git ? `Repository: ${input.git.repo}, branch ${input.git.branch}, commit ${input.git.sha}` : null,
    `Deployment: ${input.id} (${input.target})`,
    input.failedStep ? `Failed at: ${input.failedStep}` : null,
    input.error ? `Error: ${clip(hiddenLines([input.error.replace(/\s+/g, ' ')])[0]!, 1_000)}` : null,
  ].filter(Boolean)
  const head = ['My deployment on Forkrail failed. Find the cause and fix it.', '', ...where].join('\n')

  // Said only when the page knows them: an older deployment's record may not.
  const envs = !input.envKeys ? [] : input.envKeys.length ? [`Environment variables it was built with (names only): ${input.envKeys.join(', ')}`, ''] : ['It was built with no environment variables.', '']
  const tail = [
    ...envs,
    'Forkrail builds apps the way Vercel does: it runs the install and build commands and reads vercel.json. Fix the code or config in this repository. If the fix needs a change in the Forkrail dashboard (an environment variable, the build command, the root directory), tell me exactly what to set.',
    `Full build log: \`forkrail inspect ${input.id} --logs\`. Forkrail docs: https://www.forkrail.com/llms.txt`,
  ].join('\n')

  // The log's lines, newest last: a step as a heading, the rest as they were printed, secrets hidden.
  const text = hiddenLines(input.lines.map((l) => l.text))
  const log = input.lines
    .flatMap((l, i) => {
      const shown = text[i]
      return shown === null ? [] : [l.level === 'step' ? `== ${shown}` : clip(shown.trimEnd(), LINE_MAX)]
    })
    .slice(-LINES_MAX)

  const build = (lines: string[]) =>
    lines.length ? [head, '', `Build log, last ${lines.length} ${lines.length === 1 ? 'line' : 'lines'} (secrets hidden):`, '```text', ...lines, '```', '', tail].join('\n') : [head, '', tail].join('\n')

  // Drop the oldest lines until it fits; the error and the lines nearest it stay.
  let from = 0
  let size = build(log).length
  while (size > max && from < log.length) {
    size -= log[from].length + 1
    from++
  }
  const out = build(log.slice(from))
  return out.length > max ? clip(out, max) : out
}

/** Where a prompt can be opened: each one's link, and the longest prompt or link it takes. */
export const OPEN_IN = {
  // A new terminal with Claude Code in the repository's clone, the prompt filled in and not sent; `q` takes 5,000 characters (code.claude.com/docs/en/deep-links).
  claudeCode: { name: 'Claude Code', app: true, promptMax: 4_800, urlMax: Infinity, url: (prompt: string, repo?: string) => `claude-cli://open?${repo && /^[\w.-]+\/[\w.-]+$/.test(repo) ? `repo=${repo}&` : ''}q=${encodeURIComponent(prompt)}` },
  // Cursor's agent with the prompt filled in, not sent; the link takes 10,000 characters (cursor.com/docs/reference/deeplinks).
  cursor: { name: 'Cursor', app: true, promptMax: 12_000, urlMax: 10_000, url: (prompt: string) => `cursor://anysphere.cursor-deeplink/prompt?text=${encodeURIComponent(prompt)}` },
  claude: { name: 'Claude', app: false, promptMax: 12_000, urlMax: 12_000, url: (prompt: string) => `https://claude.ai/new?q=${encodeURIComponent(prompt)}` },
  chatgpt: { name: 'ChatGPT', app: false, promptMax: 12_000, urlMax: 12_000, url: (prompt: string) => `https://chatgpt.com/?q=${encodeURIComponent(prompt)}` },
} as const

export type OpenIn = keyof typeof OPEN_IN

/** The link that opens the prompt in `where`, the prompt cut until the link fits. */
export function openLink(where: OpenIn, input: FixInput): string {
  const o = OPEN_IN[where]
  let max: number = o.promptMax
  for (;;) {
    const url = o.url(fixPrompt(input, max), input.git?.repo)
    if (url.length <= o.urlMax || max <= 500) return url
    max = Math.floor(max * 0.85)
  }
}
