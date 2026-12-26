/*
 * The templates the New project page offers, sites first. `from` says where the files are:
 * `dashboard` ones are in templates/<id>/ here, zipped by server/templates.ts and deployed as an
 * upload; `cli` ones are the CLI's (crates/cli/src/templates.rs), made by control's project_new
 * with a template.
 */

import nextSite from '../components/template-previews/next-site.webp'
import nextStore from '../components/template-previews/next-store.webp'
import astroBlog from '../components/template-previews/astro-blog.webp'

export type Template = {
  id: string
  from: 'dashboard' | 'cli'
  title: string
  body: string
  stack: string
  name: string
  /** A picture of the site; an API's card shows `code` instead. */
  preview?: string
  code?: string
}

export const TEMPLATES: Template[] = [
  {
    id: 'next-site',
    from: 'dashboard',
    title: 'Next.js landing page',
    body: 'A product site with features, pricing and an FAQ, light and dark, and a live API route.',
    stack: 'Next.js 16 · React 19',
    name: 'my-site',
    preview: nextSite,
  },
  {
    id: 'next-store',
    from: 'dashboard',
    title: 'Next.js store with SQLite',
    body: 'A shop that searches, filters and sorts its products with SQL on every request.',
    stack: 'Next.js 16 · SQLite',
    name: 'my-store',
    preview: nextStore,
  },
  {
    id: 'astro-blog',
    from: 'dashboard',
    title: 'Astro blog',
    body: 'A fast static blog written in Markdown, with tags, an RSS feed and a reading time on each post.',
    stack: 'Astro 7 · static',
    name: 'my-blog',
    preview: astroBlog,
  },
  {
    id: 'fastapi',
    from: 'cli',
    title: 'FastAPI',
    body: 'A Python API with an ASGI app in api/main.py, live in about a minute.',
    stack: 'Python 3.13',
    name: 'my-fastapi',
    code: 'from fastapi import FastAPI\n\napp = FastAPI(title="My API")\n\n@app.get("/")\ndef home():\n    return {"message": "Hello"}',
  },
  {
    id: 'node',
    from: 'cli',
    title: 'Node.js HTTP server',
    body: 'A plain node:http server in server.mjs. Express, Hono and Fastify work the same way.',
    stack: 'Node.js 24',
    name: 'my-node-api',
    code: "import http from 'node:http'\n\nhttp.createServer((req, res) => {\n  res.end('Hello from Node.js')\n}).listen(process.env.PORT)",
  },
]
