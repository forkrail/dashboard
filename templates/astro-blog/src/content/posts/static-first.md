---
title: Static first, server when it earns it
description: Most pages can be built once and served as files. Reach for a server for the parts that actually change.
date: 2026-10-08
tags: [software, web]
---

This blog is a folder of Markdown files. When I publish, every page is turned into plain HTML once,
and that HTML is what you're reading now. Nothing runs when you open it.

## Why that's the default

A file can be copied to a hundred places close to readers. It can't crash, it can't be slow under
load, and it costs almost nothing to keep around.

## When a server earns its place

Some things really are different for every visitor: a search, a cart, a dashboard. Those get a
server function, and only those. The rest of the site stays files.

```js
// The one dynamic part: everything else is built ahead of time.
export async function GET({ url }) {
  const q = url.searchParams.get('q') ?? ''
  return Response.json(await search(q))
}
```

Start static. Add a server when a page asks for one.
