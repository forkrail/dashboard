import { createFileRoute } from '@tanstack/react-router'

/**
 * A website project's own favicon, for its logo. The address carries the
 * production deployment's id (`?v=`), so a browser keeps the image for as long
 * as that deployment serves and asks again after the next one. The page reads
 * it with fetch (`ProjectLogo`), not an <img>.
 */
export const Route = createFileRoute('/api/icon/$project')({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        // With demo values on, a site's own favicon would name it: the tile shows its framework's mark instead.
        if ((await import('../server/demo.ts')).demoOn()) return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } })
        const src = process.env.FORKRAIL_DATA === 'sample' ? await import('../server/sample.ts') : await import('../server/live.ts')
        const found = /^[a-z0-9][a-z0-9_-]{0,62}$/i.test(params.project) ? await src.icon(params.project).catch(() => null) : null
        if (!found) return new Response(null, { status: 404, headers: { 'cache-control': 'private, max-age=300' } })
        const current = new URL(request.url).searchParams.get('v') === found.production
        return new Response(found.icon.body, {
          headers: {
            'content-type': found.icon.type,
            'cache-control': current ? 'private, max-age=31536000, immutable' : 'private, max-age=300',
            'x-content-type-options': 'nosniff',
            // An SVG opened on its own runs nothing and loads nothing.
            'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
          },
        })
      },
    },
  },
})
