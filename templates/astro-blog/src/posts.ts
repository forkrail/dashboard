import { getCollection, type CollectionEntry } from 'astro:content'

export type Post = CollectionEntry<'posts'>

/** Every post that isn't a draft, newest first. */
export async function published(): Promise<Post[]> {
  const posts = await getCollection('posts', (p) => !p.data.draft)
  return posts.sort((a, b) => b.data.date.getTime() - a.data.date.getTime())
}

/** Minutes to read, at 220 words a minute. */
export function minutes(post: Post): number {
  const words = (post.body ?? '').split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.round(words / 220))
}

export function day(date: Date): string {
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

/** Every tag, with how many posts carry it, most used first. */
export function tagsOf(posts: Post[]): [string, number][] {
  const counts = new Map<string, number>()
  for (const p of posts) for (const t of p.data.tags) counts.set(t, (counts.get(t) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}
