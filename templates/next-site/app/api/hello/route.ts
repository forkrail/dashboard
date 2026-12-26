// A server function: it runs on each request, so it can read a database, call an API with a
// secret from your env vars, or do anything a browser shouldn't.
export const dynamic = 'force-dynamic'

export function GET(request: Request) {
  const started = performance.now()
  const city = request.headers.get('x-vercel-ip-city') ?? request.headers.get('x-forwarded-for')?.split(',')[0] ?? null
  return Response.json({
    message: 'Hello from a server function',
    time: new Date().toISOString(),
    region: process.env.AWS_REGION ?? process.env.VERCEL_REGION ?? 'local',
    node: process.version,
    from: city,
    took_ms: Math.round((performance.now() - started) * 100) / 100,
  })
}
