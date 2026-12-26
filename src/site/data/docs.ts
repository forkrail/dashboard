/**
 * The docs at forkrail.com/docs: every page, in the order the sidebar and Previous/Next follow.
 * Each page's text lives in `doc-pages/<category>.ts`; the shapes are in `doc-pages/types.ts`.
 */
import { DEPLOY_PAGES } from './doc-pages/deploy'
import { DRAINS_PAGE } from './doc-pages/drains'
import { FUNCTION_PAGES } from './doc-pages/functions'
import { GET_STARTED_PAGES } from './doc-pages/get-started'
import { MONITOR_PAGES } from './doc-pages/monitor'
import { QUEUES_PAGE } from './doc-pages/queues'
import { REFERENCE_PAGES } from './doc-pages/reference'
import { ROUTING_PAGES } from './doc-pages/routing'
import { SECURITY_PAGES } from './doc-pages/security'
import { STORAGE_PAGE } from './doc-pages/storage'
import type { DocPage } from './doc-pages/types'

export { DOC_CATEGORIES } from './doc-pages/types'
export type { DocBlock, DocCategory, DocPage, DocSection } from './doc-pages/types'

export const DOC_PAGES: DocPage[] = [
  ...GET_STARTED_PAGES,
  ...DEPLOY_PAGES,
  ...FUNCTION_PAGES,
  QUEUES_PAGE,
  STORAGE_PAGE,
  ...ROUTING_PAGES,
  ...MONITOR_PAGES,
  DRAINS_PAGE,
  ...SECURITY_PAGES,
  ...REFERENCE_PAGES,
]

/** Pages that moved: their old address answers with a permanent redirect to the new one. */
export const DOC_REDIRECTS: Record<string, string> = {
  'firewall-and-protection': 'firewall',
}

/** The address of a page: the introduction is /docs itself. */
export function docHref(slug: string): string {
  return slug === 'introduction' ? '/docs' : `/docs/${slug}`
}

/** A page by its slug; the introduction without one. Undefined for a slug that isn't a page. */
export function getDocPage(slug: string | undefined): DocPage | undefined {
  if (!slug) return DOC_PAGES[0]
  return DOC_PAGES.find((p) => p.slug === slug)
}
