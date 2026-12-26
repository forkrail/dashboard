/*
 * The addresses of the dashboard's MCP server for chat apps (server.ts) and of its sign-in's
 * machine side (oauth.ts). Each proves itself with a token, or with a one-time code and its PKCE
 * verifier, or asks for nothing that's anyone's (the metadata, registering an app). None reads the
 * browser's cookies, so the sign-in gate (auth.ts `gate`) lets them through and a page of another
 * site may call them. Where a person is asked about an app, /oauth/authorize and the page it leads
 * to, is behind the sign-in like every page.
 */

export const MCP_OPEN = /^\/(mcp|oauth\/(token|register|revoke)|\.well-known\/(oauth-protected-resource|oauth-authorization-server|openid-configuration)(\/mcp)?)$/

/** Where an app sends its person (routes/oauth.authorize.ts), and the page that then asks them about it (routes/oauth.approve.tsx). */
export const ASKING = ['/oauth/authorize', '/oauth/approve']

/** CORS for the open addresses: any page may call them, never with cookies (bearer tokens only). */
export const OPEN_CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, accept, mcp-protocol-version, mcp-method, mcp-name, mcp-session-id, last-event-id',
  'access-control-expose-headers': 'www-authenticate, mcp-protocol-version, retry-after',
  'access-control-max-age': '86400',
}
