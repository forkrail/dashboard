import { createFileRoute } from '@tanstack/react-router'

/**
 * The install's API, for the forkrail CLI of someone signed in with `forkrail
 * login` (server/api-v1.ts). Not behind the dashboard's sign-in: each request
 * proves itself with its terminal's token, and the server checks the person's
 * role for what's asked.
 */
const handle = async ({ request, params }: { request: Request; params: { _splat?: string } }) => (await import('../server/api-v1.ts')).handle(request, params._splat ?? '')

export const Route = createFileRoute('/api/v1/$')({
  server: { handlers: { GET: handle, POST: handle } },
})
