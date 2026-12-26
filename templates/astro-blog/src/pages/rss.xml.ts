import rss from '@astrojs/rss'
import type { APIContext } from 'astro'
import { published } from '../posts'

export async function GET(context: APIContext) {
  const posts = await published()
  return rss({
    title: 'Field Notes',
    description: 'Notes on making small, durable things: software, tools and habits.',
    site: context.site!,
    items: posts.map((post) => ({
      title: post.data.title,
      description: post.data.description,
      pubDate: post.data.date,
      link: `/posts/${post.id}/`,
      categories: post.data.tags,
    })),
  })
}
