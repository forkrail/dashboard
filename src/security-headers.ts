/*
 * The headers every page of the dashboard carries on top of the framing ones (src/start.ts). It
 * answers on https alone (the router sends plain http on to https), and HSTS keeps a browser from
 * trying http on a later visit; it names no subdomains: the install's apps sit beside it under the
 * same domain, and each answers for itself. The referrer rule is what browsers do anyway, said out
 * loud; nosniff keeps a page from being read as anything but what its type says.
 */

export const SECURITY_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ['strict-transport-security', 'max-age=63072000'],
  ['x-content-type-options', 'nosniff'],
  ['referrer-policy', 'strict-origin-when-cross-origin'],
]

/** Sets each header the answer doesn't already carry: a route that chose its own keeps it. */
export function withSecurityHeaders(headers: Headers): void {
  for (const [name, value] of SECURITY_HEADERS) if (!headers.has(name)) headers.set(name, value)
}
