import { createFileRoute } from '@tanstack/react-router'

/**
 * A project's deploy hook: a call builds the newest commit of the hook's branch
 * (server/deploy-hooks.ts). Not behind the sign-in: the secret in the address
 * is the proof, as GitHub's signature is for its webhook.
 */
const handle = async ({ request, params }: { request: Request; params: { project: string; secret: string } }) => {
  if (process.env.FORKRAIL_DATA === 'sample') return Response.json({ error: { code: 'not_found', message: 'Sample data has no deploy hooks' } }, { status: 404, headers: { 'cache-control': 'no-store' } })
  try {
    return await (await import('../server/deploy-hooks.ts')).trigger(request, params.project, params.secret)
  } catch (e) {
    console.error(`deploy hook ${params.project}: ${(e as Error).stack ?? (e as Error).message}`)
    return Response.json({ error: { code: 'failed', message: 'The dashboard failed to answer; its own log says why.' } }, { status: 500, headers: { 'cache-control': 'no-store' } })
  }
}

export const Route = createFileRoute('/api/deploy-hooks/$project/$secret')({
  server: { handlers: { GET: handle, POST: handle } },
})
