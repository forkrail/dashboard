import { createFileRoute } from '@tanstack/react-router'

/**
 * Where a build sends its log lines as it runs (crates/cli/src/report.rs). Not
 * behind the sign-in: the build proves itself with its deployment's key
 * (server/builds.ts), and that key writes that deployment's log and nothing else.
 */
export const Route = createFileRoute('/api/builds/$id/log')({
  server: {
    handlers: {
      // How far the log has got, for a build that goes on from another's (server/builds.ts `logSoFar`).
      GET: async ({ params, request }) => {
        if (process.env.FORKRAIL_DATA === 'sample') return Response.json({ message: 'sample data keeps no build logs' }, { status: 404 })
        const builds = await import('../server/builds.ts')
        try {
          const a = await builds.logSoFar(params.id, request.headers.get('authorization'))
          const body = a.status === 200 ? { seq: a.seq, bytes: a.bytes } : { message: a.message }
          return Response.json(body, { status: a.status, headers: { 'cache-control': 'no-store' } })
        } catch (e) {
          console.error(`build log ${params.id}: ${(e as Error).message}`)
          return Response.json({ message: 'the log store is unavailable; ask again' }, { status: 503, headers: { 'cache-control': 'no-store' } })
        }
      },
      POST: async ({ params, request }) => {
        const answer = (status: number, message: string) => Response.json({ message }, { status, headers: { 'cache-control': 'no-store' } })
        if (process.env.FORKRAIL_DATA === 'sample') return answer(404, 'sample data keeps no build logs')
        const builds = await import('../server/builds.ts')
        if (Number(request.headers.get('content-length') ?? 0) > builds.MAX_BODY_BYTES) return answer(413, 'at most 1 MB a request')
        try {
          const a = await builds.acceptLines(params.id, request.headers.get('authorization'), () => builds.bodyUpTo(request))
          return answer(a.status, a.message)
        } catch (e) {
          console.error(`build log ${params.id}: ${(e as Error).message}`)
          return answer(503, 'the log store is unavailable; send again')
        }
      },
    },
  },
})
