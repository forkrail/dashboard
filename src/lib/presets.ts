/**
 * Framework presets a project may choose, by their slug (the names a
 * vercel.json's `framework` takes). A copy of crates/cli/src/backends.rs
 * (`all`) and framework.rs (`slugs`): keep them in step. The names are the
 * ones a deployment records (lib/frameworks.ts gives each its mark). The groups
 * are the dashboard's: SvelteKit and Astro build a server or a static site,
 * whichever their adapter makes, so they're with the full-stack frameworks.
 */

export type Preset = { slug: string; name: string; group: PresetGroup }
export type PresetGroup = 'Python' | 'Node.js' | 'Go' | 'Rust' | 'Full-stack' | 'Static site'

export const PRESETS: Preset[] = [
  { slug: 'fastapi', name: 'FastAPI', group: 'Python' },
  { slug: 'flask', name: 'Flask', group: 'Python' },
  { slug: 'django', name: 'Django', group: 'Python' },
  { slug: 'fasthtml', name: 'FastHTML', group: 'Python' },
  { slug: 'python', name: 'Python', group: 'Python' },
  { slug: 'express', name: 'Express', group: 'Node.js' },
  { slug: 'hono', name: 'Hono', group: 'Node.js' },
  { slug: 'fastify', name: 'Fastify', group: 'Node.js' },
  { slug: 'koa', name: 'Koa', group: 'Node.js' },
  { slug: 'nestjs', name: 'NestJS', group: 'Node.js' },
  { slug: 'elysia', name: 'Elysia', group: 'Node.js' },
  { slug: 'h3', name: 'H3', group: 'Node.js' },
  { slug: 'node', name: 'Node.js', group: 'Node.js' },
  { slug: 'go', name: 'Go', group: 'Go' },
  { slug: 'rust', name: 'Rust', group: 'Rust' },
  // Next.js first, as detection tries it first: a Next app that also lists Vite is a Next app. Then Nitro's servers and React Router's, then the two that build either.
  { slug: 'nextjs', name: 'Next.js', group: 'Full-stack' },
  { slug: 'tanstack-start', name: 'TanStack Start', group: 'Full-stack' },
  { slug: 'nuxtjs', name: 'Nuxt', group: 'Full-stack' },
  { slug: 'solidstart-1', name: 'SolidStart', group: 'Full-stack' },
  { slug: 'nitro', name: 'Nitro', group: 'Full-stack' },
  { slug: 'react-router', name: 'React Router', group: 'Full-stack' },
  { slug: 'remix', name: 'Remix', group: 'Full-stack' },
  { slug: 'sveltekit', name: 'SvelteKit', group: 'Full-stack' },
  { slug: 'astro', name: 'Astro', group: 'Full-stack' },
  // The static presets in the order detection tries them (Jekyll, Middleman and Zola are refused, so not listed).
  { slug: 'gatsby', name: 'Gatsby', group: 'Static site' },
  { slug: 'hexo', name: 'Hexo', group: 'Static site' },
  { slug: 'eleventy', name: 'Eleventy', group: 'Static site' },
  { slug: 'docusaurus-2', name: 'Docusaurus', group: 'Static site' },
  { slug: 'docusaurus', name: 'Docusaurus (v1)', group: 'Static site' },
  { slug: 'preact', name: 'Preact', group: 'Static site' },
  { slug: 'dojo', name: 'Dojo', group: 'Static site' },
  { slug: 'ember', name: 'Ember.js', group: 'Static site' },
  { slug: 'vue', name: 'Vue CLI', group: 'Static site' },
  { slug: 'scully', name: 'Scully', group: 'Static site' },
  { slug: 'ionic-angular', name: 'Ionic Angular', group: 'Static site' },
  { slug: 'angular', name: 'Angular', group: 'Static site' },
  { slug: 'polymer', name: 'Polymer', group: 'Static site' },
  { slug: 'ionic-react', name: 'Ionic React', group: 'Static site' },
  { slug: 'create-react-app', name: 'Create React App', group: 'Static site' },
  { slug: 'gridsome', name: 'Gridsome', group: 'Static site' },
  { slug: 'umijs', name: 'UmiJS', group: 'Static site' },
  { slug: 'saber', name: 'Saber', group: 'Static site' },
  { slug: 'stencil', name: 'Stencil', group: 'Static site' },
  { slug: 'hugo', name: 'Hugo', group: 'Static site' },
  { slug: 'brunch', name: 'Brunch', group: 'Static site' },
  { slug: 'vite', name: 'Vite', group: 'Static site' },
  { slug: 'vitepress', name: 'VitePress', group: 'Static site' },
  { slug: 'vuepress', name: 'VuePress', group: 'Static site' },
  { slug: 'parcel', name: 'Parcel', group: 'Static site' },
  { slug: 'sanity', name: 'Sanity', group: 'Static site' },
  { slug: 'sanity-v2', name: 'Sanity (v2)', group: 'Static site' },
  { slug: 'storybook', name: 'Storybook', group: 'Static site' },
]

export const PRESET_GROUPS: PresetGroup[] = ['Full-stack', 'Static site', 'Python', 'Node.js', 'Go', 'Rust']

/** The value the selects use for "find it from the project's files". */
export const AUTO = 'auto'

const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/

/** Whether a project's settings may choose `slug`. */
export function isPreset(slug: string): boolean {
  return SLUG.test(slug) && PRESETS.some((p) => p.slug === slug)
}

export function presetName(slug: string | null | undefined): string {
  if (!slug) return 'Detected automatically'
  return PRESETS.find((p) => p.slug === slug)?.name ?? slug
}
