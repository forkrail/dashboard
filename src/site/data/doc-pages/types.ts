import type { InstallKind } from '#/site/platform'

/**
 * The docs' building blocks. Text in `p`, list items, table cells, callout bodies and step bodies
 * takes a little inline markup: `code`, **bold**, and [links](/docs/domains) (a docs path, a
 * `#section` on the same page, or an https:// URL).
 */

export type DocCategory = 'Get started' | 'Deploy' | 'Functions' | 'Routing and caching' | 'Monitor' | 'Security and team' | 'Reference'

export const DOC_CATEGORIES: DocCategory[] = ['Get started', 'Deploy', 'Functions', 'Routing and caching', 'Monitor', 'Security and team', 'Reference']

export type CodeLanguage = 'bash' | 'json' | 'ts' | 'http' | 'text' | 'python' | 'go' | 'rust' | 'toml'

export type DocBlock =
  | { type: 'p'; text: string }
  /** A heading inside a section; listed under it in "On this page". */
  | { type: 'h3'; id: string; text: string }
  | { type: 'list'; ordered?: boolean; items: string[] }
  /** Numbered steps to follow in order, each with a title, some text and an optional command. */
  | { type: 'steps'; items: { title: string; text?: string; code?: string; language?: CodeLanguage }[] }
  | {
      type: 'code'
      title?: string
      language?: CodeLanguage
      code?: string
      tabs?: { label: string; language: CodeLanguage; code: string; install?: InstallKind }[]
    }
  | { type: 'callout'; tone: 'note' | 'tip' | 'warning'; title: string; body: string }
  | { type: 'table'; headers: string[]; rows: string[][] }
  /** Links to other pages, as a grid of cards. */
  | { type: 'cards'; items: { title: string; text: string; href: string }[] }

export type DocSection = {
  id: string
  title: string
  blocks: DocBlock[]
}

export type DocPage = {
  slug: string
  category: DocCategory
  /** The page's heading. */
  title: string
  /** Its name in the sidebar, when shorter than the title. */
  nav?: string
  /** The browser tab and search result title, when it should say more than the heading (under ~60 characters with " | forkrail docs"). */
  seoTitle?: string
  /** The lead under the heading. */
  summary: string
  /** The search result snippet: about 120 to 160 characters. */
  description: string
  badge?: string
  sections: DocSection[]
}
