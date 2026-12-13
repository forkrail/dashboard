import { createFileRoute } from '@tanstack/react-router'

/**
 * A deployment's kept screenshot (server/page-preview.ts). A deployment never
 * changes, so neither does its picture: the browser keeps it for good. Only
 * for those signed in, like every page of the dashboard.
 */
export const Route = createFileRoute('/api/preview/$project/$id')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        // The sign-in gate stands in front already; a role is still needed.
        const allowed = await (await import('../server/auth.ts')).need('viewer').then(() => true, () => false)
        if (!allowed) return new Response(null, { status: 403 })
        // With demo values on, the page itself would show the real site: a plain drawing of a page stands in.
        if ((await import('../server/demo.ts')).demoOn()) {
          return new Response((await import('../server/demo-page.ts')).DEMO_PAGE_SVG, {
            headers: { 'content-type': 'image/svg+xml', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" },
          })
        }
        const src = process.env.FORKRAIL_DATA === 'sample' ? await import('../server/sample.ts') : await import('../server/live.ts')
        const ok = /^[a-z0-9-]{1,40}$/.test(params.project) && /^[a-z0-9-]{1,64}$/.test(params.id)
        const found = ok ? await src.previewImage(params.project, params.id).catch(() => null) : null
        if (!found) return new Response(null, { status: 404, headers: { 'cache-control': 'private, no-store' } })
        return new Response(typeof found.body === 'string' ? found.body : new Uint8Array(found.body), {
          headers: {
            'content-type': found.type,
            'cache-control': 'private, max-age=31536000, immutable',
            'x-content-type-options': 'nosniff',
            'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
          },
        })
      },
    },
  },
})
