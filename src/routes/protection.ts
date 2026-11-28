import { createFileRoute } from '@tanstack/react-router'

import { GITHUB } from '#/components/logos'

/**
 * Where the routers send a browser that may not open a protected deployment
 * yet: `/protection?host=<host>&path=<path>`. Not behind the sign-in gate. A
 * team member who is signed in goes straight back, with a token the router
 * keeps as a cookie for that host; anyone else gets a page with the ways in
 * the project offers: sign in with GitHub, the password, or neither (ask for a
 * link). A small page of its own, so it works before any script loads.
 */

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function back(location: string) {
  return new Response(null, { status: 303, headers: { location, 'cache-control': 'no-store' } })
}

const GITHUB_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="${GITHUB}"/></svg>`
// forkrail's logo, as in components/common.tsx: its squares only, in the text's colour, beside the name.
const MARK = '<svg class="logo" viewBox="0 0 96.9 96.9" fill="currentColor" aria-hidden="true"><rect x="0" y="0" width="20.76" height="20.76" rx="4.04"/><rect x="25.38" y="0" width="20.76" height="20.76" rx="4.04"/><rect x="50.76" y="0" width="20.76" height="20.76" rx="4.04"/><rect x="76.14" y="0" width="20.76" height="20.76" rx="4.04"/><rect x="0" y="25.38" width="20.76" height="20.76" rx="4.04"/><rect x="25.38" y="25.38" width="20.76" height="20.76" rx="4.04"/><rect x="76.14" y="25.38" width="20.76" height="20.76" rx="4.04"/><rect x="0" y="50.76" width="20.76" height="20.76" rx="4.04"/><rect x="50.76" y="50.76" width="20.76" height="20.76" rx="4.04"/><rect x="0" y="76.14" width="20.76" height="20.76" rx="4.04"/><rect x="76.14" y="76.14" width="20.76" height="20.76" rx="4.04"/></svg>'

/** The host on one line: long ones end in an ellipsis, the whole name on hover. */
const hostChip = (host: string) => `<div class="host" title="${escape(host)}"><span class="dot"></span><span class="name">${escape(host)}</span></div>`

function page(body: string, status = 200) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Protected deployment – Forkrail</title><style>
:root{--bg:#fafafa;--card:#fff;--fg:#17171c;--muted:#62626f;--line:#e4e4ea;--soft:#f1f1f4;--signal:#5b5bd6;--error:#c4314b;--btn:#17171c;--btn-fg:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#0b0b10;--card:#14141b;--fg:#ededf2;--muted:#a3a3b3;--line:#2a2a35;--soft:#1c1c25;--signal:#8b8bf0;--error:#ff6b81;--btn:#ededf2;--btn-fg:#0b0b10}}
*{box-sizing:border-box}html,body{height:100%}
body{margin:0;display:flex;flex-direction:column;background:var(--bg);color:var(--fg);font:15px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
header{display:flex;align-items:center;gap:10px;padding:20px 24px;font-weight:650;letter-spacing:-.01em}
.logo{width:20px;height:20px;flex:none}
main{flex:1;display:flex;align-items:center;justify-content:center;padding:24px 16px 72px}
.box{width:100%;max-width:400px;text-align:center}
.lock{width:44px;height:44px;margin:0 auto 18px;border-radius:12px;display:flex;align-items:center;justify-content:center;background:var(--soft);border:1px solid var(--line);color:var(--muted)}
h1{font-size:28px;line-height:1.2;letter-spacing:-.025em;margin:0 0 10px;font-weight:700}
p{margin:0 0 22px;color:var(--muted)}
.host{display:flex;align-items:center;gap:8px;max-width:100%;margin:0 auto 28px;padding:7px 12px;border:1px solid var(--line);border-radius:999px;background:var(--card);width:fit-content}
.host .dot{flex:none;width:7px;height:7px;border-radius:50%;background:var(--signal)}
.host .name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:13px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace}
a.button,button{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;height:46px;padding:0 16px;border-radius:10px;font:inherit;font-weight:600;text-decoration:none;cursor:pointer;transition:opacity .15s}
a.button:hover,button:hover{opacity:.88}
a.button{background:var(--card);color:var(--fg);border:1px solid var(--line)}
button{background:var(--btn);color:var(--btn-fg);border:0}
input{width:100%;height:46px;padding:0 14px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--fg);font:inherit;margin-bottom:10px;outline:none}
input:focus{border-color:var(--signal);box-shadow:0 0 0 3px color-mix(in srgb,var(--signal) 22%,transparent)}
.or{display:flex;align-items:center;gap:12px;color:var(--muted);font-size:13px;margin:22px 0}.or::before,.or::after{content:"";flex:1;border-top:1px solid var(--line)}
.error{color:var(--error);margin:-2px 0 12px;font-size:14px;text-align:left}
.note{margin:22px 0 0;font-size:13px}
code{font:13px ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--fg);word-break:break-all}
a{color:var(--fg)}
footer{padding:0 24px 22px;text-align:center;font-size:12px;color:var(--muted)}</style></head>
<body><header>${MARK}Forkrail</header><main><div class="box">${body}</div></main><footer>Protected by Forkrail Deployment Protection</footer></body></html>`
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY' } })
}

const LOCK = '<div class="lock"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></div>'

const ERRORS: Record<string, string> = {
  wrong: 'That isn’t the password.',
  tries: 'Too many wrong passwords from here. Try again in ten minutes.',
}

async function answer(request: Request, error?: string): Promise<Response> {
  // Sample data signs nobody in (everyone is a made-up owner): no real deployment's way in from it.
  if (process.env.FORKRAIL_DATA === 'sample') return new Response('Not found\n', { status: 404 })
  const url = new URL(request.url)
  const form = request.method === 'POST' ? await request.formData().catch(() => null) : null
  const field = (name: string) => (form?.get(name) as string | null) ?? url.searchParams.get(name)
  const p = await import('../server/protection.ts')
  const host = (field('host') ?? '').slice(0, 300)
  const path = p.safePath(field('path')?.slice(0, 4000))
  const access = host ? await p.hostAccess(host) : null
  if (!access) return page(`<h1>No such deployment</h1><p><code>${escape(host)}</code> isn’t served here.</p>`, 404)
  const there = `https://${access.host}${path}`
  // Nothing to sign in to here: open, or kept to trusted addresses (which no sign-in changes).
  if (!access.auth) return back(there)
  if (!access.ready) return page('<h1>Protection isn’t set up</h1><p>This install has no signing key yet, so nobody can sign in to its protected deployments. An owner runs <code>forkrail --aws protection setup</code>.</p>', 503)
  // Access works only in the browser that began the sign-in at the deployment: without its nonce's
  // hash (an old link, a bookmark) there's nothing to tie a token to, so it starts over there. A
  // link, not a redirect, so nothing can loop.
  const nh = p.nonceHash(field('nh'))
  if (!nh) return page(`<h1>Open the deployment again</h1><p>This sign-in link has no use on its own. <a href="${escape(there)}">Open <code>${escape(access.host)}</code></a> to sign in.</p>`, 400)

  if (request.method === 'POST') {
    // A form from this page only: a password is never taken from another site's.
    const origin = request.headers.get('origin')
    if (origin && origin !== url.origin && !(request.headers.get('x-forwarded-host') && origin === `https://${request.headers.get('x-forwarded-host')}`)) {
      return page('<h1>Refused</h1><p>That form came from another site.</p>', 403)
    }
    const r = await p.passwordEntry(access, String(form?.get('password') ?? ''), request.headers.get('x-real-ip'), path, nh)
    if (r.ok) return back(r.url)
    error = r.error === 'none' ? undefined : r.error
  } else {
    const viewer = await (await import('../server/auth.ts')).signedIn(request)
    if (viewer) {
      const entry = await p.memberEntry(access, viewer.login, path, nh)
      if (entry) return back(entry)
    }
  }

  const self = `/protection?host=${encodeURIComponent(access.host)}&path=${encodeURIComponent(path)}&nh=${nh}`
  const ways = access.members ? (access.passwordVersion !== null ? 'Sign in with GitHub or enter the password' : 'Sign in with the GitHub account on this team') : 'Enter the password'
  const parts = [`${LOCK}<h1>Sign in to view</h1><p>${access.members || access.passwordVersion !== null ? `${ways} to open this deployment.` : 'This deployment is private.'}</p>${hostChip(access.host)}`]
  // Straight to GitHub: the dashboard's own sign-in page would be one more step saying the same.
  if (access.members) parts.push(`<a class="button" href="/auth/github?next=${encodeURIComponent(self)}">${GITHUB_ICON}Continue with GitHub</a>`)
  if (access.passwordVersion !== null) {
    if (access.members) parts.push('<div class="or">or</div>')
    parts.push(`<form method="post" action="/protection"><input type="hidden" name="host" value="${escape(access.host)}"><input type="hidden" name="path" value="${escape(path)}"><input type="hidden" name="nh" value="${nh}">
<input type="password" name="password" placeholder="Password" autocomplete="current-password" required autofocus>${error ? `<div class="error" role="alert">${escape(ERRORS[error] ?? error)}</div>` : ''}<button type="submit">Continue</button></form>`)
  }
  if (!access.members && access.passwordVersion === null) parts.push('<p class="note">Ask the team for a link to it.</p>')
  return page(parts.join(''), error ? 401 : 200)
}

const handle = async ({ request }: { request: Request }) => {
  try {
    return await answer(request)
  } catch (e) {
    console.error(`protection: ${(e as Error).stack ?? (e as Error).message}`)
    return page('<h1>Something went wrong</h1><p>The dashboard couldn’t check your access just now. Try again in a moment.</p>', 500)
  }
}

export const Route = createFileRoute('/protection')({
  server: { handlers: { GET: handle, POST: handle } },
})
