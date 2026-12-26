/**
 * A project's Build and Output Settings, as Vercel's project settings hold
 * them: the command that builds it, the folder the build leaves the site in,
 * and the command that installs its dependencies. Each stands in for
 * vercel.json's key of that name (`buildCommand`, `outputDirectory`,
 * `installCommand`) where the file has none, so the file wins, as on Vercel.
 * Null is the framework's own. The control function keeps and checks them
 * (crates/cli/src/build_settings.rs); this is the dashboard's copy of its rules.
 */

export type BuildSettings = {
  buildCommand: string | null
  outputDirectory: string | null
  installCommand: string | null
}

export type BuildKey = keyof BuildSettings

export const NO_BUILD_SETTINGS: BuildSettings = { buildCommand: null, outputDirectory: null, installCommand: null }

/** The longest a command or a folder may be, as Vercel's vercel.json schema says. */
export const MAX_BUILD_SETTING = 256

/** The fields in the order Vercel shows them, each with its vercel.json key. */
export const BUILD_FIELDS: { key: BuildKey; label: string; file: string; about: string }[] = [
  { key: 'buildCommand', label: 'Build Command', file: 'buildCommand', about: 'What builds the project. Empty runs no build.' },
  { key: 'outputDirectory', label: 'Output Directory', file: 'outputDirectory', about: 'The folder the build leaves the site in, inside the project. Empty serves the project folder itself.' },
  { key: 'installCommand', label: 'Install Command', file: 'installCommand', about: 'What installs the dependencies. Empty installs nothing.' },
]

/** Whether any setting is changed from the framework's own. */
export function hasBuildSettings(s: BuildSettings): boolean {
  return s.buildCommand !== null || s.outputDirectory !== null || s.installCommand !== null
}

/** Why a value can't be kept, or null: the control function's rules (build_settings.rs `clean`). */
export function buildSettingProblem(key: BuildKey, value: string | null): string | null {
  if (value === null) return null
  const label = BUILD_FIELDS.find((f) => f.key === key)!.label
  const v = value.trim()
  if ([...v].length > MAX_BUILD_SETTING) return `${label}: at most ${MAX_BUILD_SETTING} characters.`
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f]/.test(v)) return `${label}: one line.`
  if (key === 'outputDirectory') {
    const dir = v.replace(/^(\.\/)+/, '').replace(/\/+$/, '')
    if (dir.startsWith('/') || dir.split('/').includes('..')) return `${label}: a folder inside the project, such as dist.`
  }
  return null
}

/** The values as they're sent: trimmed; null stays the framework's own. */
export function cleanBuildSettings(s: BuildSettings): BuildSettings {
  const t = (v: string | null) => (v === null ? null : v.trim())
  return { buildCommand: t(s.buildCommand), outputDirectory: t(s.outputDirectory), installCommand: t(s.installCommand) }
}

/** The settings as the control function names them. */
export function buildSettingsRequest(s: BuildSettings): { build_command: string | null; output_directory: string | null; install_command: string | null } {
  const c = cleanBuildSettings(s)
  return { build_command: c.buildCommand, output_directory: c.outputDirectory, install_command: c.installCommand }
}

/**
 * What each field does when it isn't overridden, for the framework preset
 * chosen (a slug, lib/presets.ts; `auto` when it's found at build): shown as
 * the field's placeholder. `own` is what an override starts from. A copy of the
 * CLI's presets (framework.rs, next.rs, react_router.rs): keep them in step.
 */
export type BuildDefaults = { build: string; output: string; install: string; own: { build: string; output: string } }

const INSTALL = 'npm, pnpm, yarn or bun install, by the lockfile'
const PYTHON_INSTALL = 'From requirements.txt, pyproject.toml or Pipfile'
const BY_FRAMEWORK = 'Written by the framework itself'

/** A static site preset's own build and folder (framework.rs `PRESETS`). */
const STATIC: Record<string, [build: string, output: string]> = {
  gatsby: ['gatsby build', 'public'],
  hexo: ['hexo generate', 'public'],
  eleventy: ['npx @11ty/eleventy', '_site'],
  'docusaurus-2': ['docusaurus build', 'build'],
  docusaurus: ['docusaurus-build', 'build'],
  preact: ['preact build', 'build'],
  dojo: ['dojo build', 'output/dist'],
  ember: ['ember build', 'dist'],
  vue: ['vue-cli-service build', 'dist'],
  scully: ['ng build && scully', 'dist/static'],
  'ionic-angular': ['ng build', 'www'],
  angular: ['ng build', 'dist'],
  polymer: ['polymer build', 'build'],
  'ionic-react': ['react-scripts build', 'build'],
  'create-react-app': ['react-scripts build', 'build'],
  gridsome: ['gridsome build', 'dist'],
  umijs: ['umi build', 'dist'],
  saber: ['saber build', 'public'],
  stencil: ['stencil build', 'www'],
  hugo: ['hugo --gc', 'public'],
  brunch: ['brunch build --production', 'public'],
  vite: ['vite build', 'dist'],
  vitepress: ['vitepress build docs', 'docs/.vitepress/dist'],
  vuepress: ['vuepress build src', 'src/.vuepress/dist'],
  parcel: ['parcel build', 'dist'],
  sanity: ['sanity build', 'dist'],
  'sanity-v2': ['sanity build', 'dist'],
  storybook: ['storybook build', 'storybook-static'],
  astro: ['astro build', 'dist'],
}

/** The full-stack presets' own build, whose server or Build Output the framework writes. */
const SERVERS: Record<string, string> = {
  'tanstack-start': 'vite build',
  nuxtjs: 'nuxt build',
  'solidstart-1': 'vinxi build',
  nitro: 'nitro build',
  'react-router': 'react-router build',
  remix: 'remix vite:build',
  sveltekit: 'vite build',
}

const PYTHON = new Set(['fastapi', 'flask', 'django', 'fasthtml', 'python'])
const NODE_SERVERS = new Set(['express', 'hono', 'fastify', 'koa', 'nestjs', 'elysia', 'h3', 'node'])
const NATIVE = new Set(['go', 'rust'])

export function buildDefaults(preset: string): BuildDefaults {
  const or = (own: string) => `npm run build or ${own}`
  if (preset === 'nextjs') return { build: or('next build'), output: 'Next.js default (.next)', install: INSTALL, own: { build: 'next build', output: '.next' } }
  if (SERVERS[preset]) return { build: or(SERVERS[preset]), output: BY_FRAMEWORK, install: INSTALL, own: { build: SERVERS[preset], output: '' } }
  if (STATIC[preset]) {
    const [build, output] = STATIC[preset]
    // Hugo has no package.json to run a script from.
    return { build: preset === 'hugo' ? build : or(build), output, install: preset === 'hugo' ? 'None' : INSTALL, own: { build, output } }
  }
  if (PYTHON.has(preset)) return { build: 'None', output: 'N/A: the app serves its own files', install: PYTHON_INSTALL, own: { build: '', output: '' } }
  if (NODE_SERVERS.has(preset)) return { build: 'npm run build, if the package has one', output: 'N/A: the server serves its own files', install: INSTALL, own: { build: 'npm run build', output: '' } }
  if (NATIVE.has(preset)) return { build: 'Compiled by forkrail', output: 'N/A', install: 'None', own: { build: '', output: '' } }
  // Found at build: whatever the framework does.
  return { build: "npm run build, or the framework's own", output: "The framework's own (dist, build, public…)", install: INSTALL, own: { build: 'npm run build', output: 'dist' } }
}
