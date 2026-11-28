/*
 * What a project or deployment is built with, by the name the CLI records
 * (`framework` in a deployment's record: crates/cli/src/framework.rs's and
 * backends.rs's names), as one of the marks in components/logos.tsx.
 */

import type { Framework } from './data/types'

/**
 * The mark for a framework as a deployment records it (the CLI's names:
 * `SvelteKit`, `TanStack Start`, `Ionic React`, `FastAPI`), or as a preset
 * names it (lib/presets.ts uses the same names). Several share one mark.
 */
const BY_NAME: Record<string, Framework> = {
  'TanStack Start': 'tanstack-start',
  Nuxt: 'nuxt',
  SolidStart: 'solid-start',
  Nitro: 'nitro',
  'Next.js': 'nextjs',
  SvelteKit: 'sveltekit',
  Astro: 'astro',
  'React Router': 'react-router',
  Remix: 'remix',
  Vite: 'vite',
  Gatsby: 'gatsby',
  Angular: 'angular',
  Scully: 'angular',
  'Vue CLI': 'vue',
  VuePress: 'vue',
  Docusaurus: 'docusaurus',
  'Docusaurus (v1)': 'docusaurus',
  Eleventy: 'eleventy',
  Hugo: 'hugo',
  'Create React App': 'create-react-app',
  VitePress: 'vitepress',
  Hexo: 'hexo',
  Preact: 'preact',
  'Ember.js': 'ember',
  'Ionic Angular': 'ionic',
  'Ionic React': 'ionic',
  Stencil: 'stencil',
  Storybook: 'storybook',
  Sanity: 'sanity',
  'Sanity (v2)': 'sanity',
  Gridsome: 'gridsome',
  Jekyll: 'jekyll',
  Zola: 'zola',
  FastAPI: 'fastapi',
  Django: 'django',
  Flask: 'flask',
  Express: 'express',
  Hono: 'hono',
  Fastify: 'fastify',
  Koa: 'koa',
  NestJS: 'nestjs',
  Python: 'python',
  'Node.js': 'node',
  Go: 'go',
  Rust: 'rust',
}

/**
 * The frameworks whose functions draw pages (server-side rendering): in their projects a request
 * outside `/api` is a page. Elsewhere (FastAPI, Express, Go…) every route is an API's.
 */
export const PAGE_FRAMEWORKS: ReadonlySet<Framework> = new Set<Framework>(['nextjs', 'tanstack-start', 'nuxt', 'solid-start', 'nitro', 'sveltekit', 'astro', 'react-router', 'remix', 'django'])

/** The mark of a framework by the name a deployment recorded; none for `Other` or a name without one. */
export const frameworkOf = (name: string | null | undefined): Framework | undefined => (name ? BY_NAME[name] : undefined)
