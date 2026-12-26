# Astro blog

A static blog: every page is built once, as plain HTML, and served from the edge.

- Write a post: add a Markdown file to `src/content/posts/`, with a title, a description, a date
  and tags at its top (copy one that's there). It's published at `/posts/<file name>`.
- Change the name and the words around the posts in `src/layouts/Base.astro`, and the colours in
  `src/styles/global.css`.
- The RSS feed is at `/rss.xml`, and each tag has its own page at `/tags/<tag>`.

Run it here with `npm install` and `npm run dev`.
