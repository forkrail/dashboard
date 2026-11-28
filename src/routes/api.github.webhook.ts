import { createFileRoute } from '@tanstack/react-router'

/**
 * Where GitHub tells the install's app what happened in its repositories
 * (pushes, pull requests, deleted branches). Not behind the sign-in: GitHub
 * proves itself by signing each delivery with the app's webhook secret
 * (server/github.ts), and anything unsigned is refused.
 *
 * A push starts a deployment of the pushed commit for every project connected
 * to that repository (server/pushes.ts): the answer goes back at once, and the
 * build is started behind it. A deleted branch takes its previews with it, and
 * an opened pull request gets each project's comment, the same way. Every
 * other event is acknowledged, no more.
 */
export const Route = createFileRoute('/api/github/webhook')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const answer = (status: number, message: string) => Response.json({ message }, { status, headers: { 'cache-control': 'no-store' } })
        if (process.env.FORKRAIL_DATA === 'sample') return answer(404, 'sample data has no GitHub App')
        if (Number(request.headers.get('content-length') ?? 0) > 26_000_000) return answer(413, "larger than GitHub's largest delivery")
        const body = await request.text()
        const github = await import('../server/github.ts')
        try {
          if (!(await github.signedByGithub(body, request.headers.get('x-hub-signature-256')))) return answer(401, 'not signed by this install’s GitHub App')
        } catch (e) {
          console.error(`webhook: ${(e as Error).message}`)
          return answer(503, 'the webhook secret is unavailable; GitHub will deliver again')
        }
        const event = request.headers.get('x-github-event') ?? 'event'
        if (event !== 'push' && event !== 'delete' && event !== 'pull_request') return answer(202, `${event} received`)
        try {
          const pushes = await import('../server/pushes.ts')
          const payload = JSON.parse(body)
          const done = event === 'push' ? pushes.pushed(payload) : event === 'delete' ? pushes.deleted(payload) : pushes.pullRequest(payload)
          return answer(202, await done)
        } catch (e) {
          console.error(`webhook: ${event}: ${(e as Error).message}`)
          return answer(500, `the ${event.replace('_', ' ')} could not be handed on; redeliver it from the app’s Advanced settings on GitHub`)
        }
      },
    },
  },
})
