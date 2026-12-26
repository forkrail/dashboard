/**
 * What a failed build's log says it was missing: the names of keys, tokens and
 * addresses its tools asked for and didn't get (a database's deploy key, an
 * API token). Many apps' `build` script deploys something else first (Convex,
 * Prisma migrations, Sanity), which needs such a value; the deployment page
 * then points to Environment Variables, and to the Build Command, which can
 * build the app alone.
 */

/** A variable's name that reads as a key, a token, a secret or an address. */
const SECRET_NAME = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_(?:DEPLOY_KEY|ADMIN_KEY|API_KEY|ACCESS_KEY|AUTH_TOKEN|ACCESS_TOKEN|TOKEN|SECRET|KEY|URL|URI|DSN)\b/g

/** Words a tool says a value is missing with. */
const MISSING = /\b(?:not set|is not defined|isn't set|missing|is required|are required|must be set|set one of|no [\w-]+ (?:deployment|key|token)|not configured|was not provided|environment variable)\b/i

/** How far back from a failure's end the log is read. */
const TAIL = 80

/**
 * The names a failed build's last lines ask for, in the order they're first
 * named (at most `max`), or none when nothing there says a value is missing.
 */
export function missingValues(lines: string[], max = 4): string[] {
  const tail = lines.slice(-TAIL)
  if (!tail.some((l) => MISSING.test(l))) return []
  const found: string[] = []
  for (const line of tail) {
    for (const m of line.matchAll(SECRET_NAME)) {
      // The platform's own variables are never the app's to set.
      if (/^(?:VERCEL|FORKRAIL|AWS|NODE|NPM|CI)_/.test(m[0])) continue
      if (!found.includes(m[0])) found.push(m[0])
    }
  }
  return found.slice(0, max)
}
