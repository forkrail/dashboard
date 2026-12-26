// npm test
//
// The dashboard's MCP server for chat apps and its OAuth sign-in (src/server/mcp/): where an app may
// be sent back to, which addresses an app's details may be read from, the one-time code bound to its
// PKCE verifier and this address, refresh tokens replaced on each use, a copied code or token ending
// the connection, a person who left the team losing the app at once, how much a stranger may ask, and
// the MCP endpoint's answers in both eras of the protocol. The table is one in memory.

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { beforeEach, test } from 'node:test'

import { next, row, rows, seed, under } from './memory-table.ts'

const oauth = await import('../src/server/mcp/oauth.ts')
const server = await import('../src/server/mcp/server.ts')
const tools = await import('../src/server/mcp/tools.ts')
const { api, bearerFor, callApi } = await import('../src/server/mcp/internal.ts')
const { MCP_OPEN } = await import('../src/server/mcp/paths.ts')
const { revokeRoute, registerRoute, tokenRoute, wellKnown } = await import('../src/server/mcp/routes.ts')
const { WRONG_A_MINUTE } = await import('../src/server/mcp/limits.ts')
const { removeMember } = await import('../src/server/accounts.ts')

/* ── an app and a team ───────────────────────────────────────── */

const ISSUER = 'https://dashboard.example.com'
const PREVIEW = 'https://forkrail-web-0a1b2c3d.example.com'
const CLAUDE = { id: 'https://claude.ai/oauth/mcp-oauth-client-metadata', name: 'Claude', redirects: ['https://claude.ai/api/mcp/auth_callback'], by: 'document' as const }
const realClient = oauth.lookups.client
oauth.lookups.client = async (id: string) => (id === CLAUDE.id ? CLAUDE : realClient(id))

type Role = 'owner' | 'member' | 'developer' | 'viewer'
/** Someone in the team since `created`. */
function join(uid: number, role: Role = 'member', created = 1) {
  seed({ pk: `user#${uid}`, sk: 'user', id: uid, github_id: uid * 10, login: `person${uid}` })
  seed({ pk: 'team', sk: `member#${uid}`, role, created })
}
beforeEach(() => {
  rows.clear()
  next.transaction = next.fail = null
  seed({ pk: 'team', sk: 'team', name: 'Acme', owners: 1 })
})

const verifier = 'v'.repeat(20) + Math.random().toString(36).slice(2).padEnd(30, 'x')
const challenge = createHash('sha256').update(verifier).digest('base64url')
const hash = (secret: string) => createHash('sha256').update(secret).digest('hex')
const ask = (extra: Partial<Record<string, string>> = {}) => ({
  response_type: 'code',
  client_id: CLAUDE.id,
  redirect_uri: CLAUDE.redirects[0],
  code_challenge: challenge,
  code_challenge_method: 'S256',
  state: 'st8',
  resource: `${ISSUER}/mcp`,
  ...extra,
})
const by = (uid: number) => ({ userId: uid, login: `person${uid}`, ip: '203.0.113.9' })
type Tokens = { access_token: string; refresh_token: string }

/** A person says yes: the code the app gets. */
const codeFor = async (uid: number, issuer = ISSUER) => new URL(await oauth.approve(ask({ resource: `${issuer}/mcp` }), issuer, by(uid))).searchParams.get('code')!
const swap = (code: string, extra: Record<string, string> = {}, issuer = ISSUER) =>
  oauth.token(new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: CLAUDE.id, redirect_uri: CLAUDE.redirects[0], ...extra }), issuer, null)
const refresh = (refresh_token: string, extra: Record<string, string> = {}, issuer = ISSUER) =>
  oauth.token(new URLSearchParams({ grant_type: 'refresh_token', refresh_token, client_id: CLAUDE.id, ...extra }), issuer, null)
const who = (t: Tokens, issuer = ISSUER) => oauth.accessAccount(t.access_token, issuer)

async function signIn(uid: number): Promise<Tokens> {
  const answer = await swap(await codeFor(uid), { resource: `${ISSUER}/mcp` })
  assert.equal(answer.status, 200, JSON.stringify(answer.json))
  return answer.json as Tokens
}

/* ── what it says of itself ──────────────────────────────────── */

test('the metadata names this dashboard as the server and its /mcp as the resource', () => {
  const r = oauth.resourceMetadata(ISSUER)
  assert.equal(r.resource, `${ISSUER}/mcp`)
  assert.deepEqual(r.authorization_servers, [ISSUER])
  const s = oauth.serverMetadata(ISSUER)
  assert.equal(s.issuer, ISSUER)
  assert.deepEqual(s.code_challenge_methods_supported, ['S256'])
  assert.deepEqual(s.token_endpoint_auth_methods_supported, ['none'])
  assert.equal(s.client_id_metadata_document_supported, true)
  assert.equal(s.authorization_response_iss_parameter_supported, true)
  const at = (path: string) => wellKnown(new Request(`${ISSUER}/.well-known/${path}`), path)
  for (const p of ['oauth-protected-resource', 'oauth-protected-resource/mcp', 'oauth-authorization-server']) assert.equal(at(p).status, 200, p)
  assert.equal(at('openid-configuration').status, 404)
  assert.equal(at('oauth-protected-resource').headers.get('access-control-allow-origin'), '*')
  assert.match(at('oauth-protected-resource').headers.get('cache-control')!, /^private/)
})

test('the issuer is the host the request came to, and only a host', () => {
  const at = (host: string) => oauth.issuerOf(new Request('https://abc.lambda-url.us-east-1.on.aws/mcp', { headers: { 'x-forwarded-host': host, 'x-forwarded-proto': 'https' } }))
  assert.equal(at('Dashboard.example.com'), 'https://dashboard.example.com')
  for (const junk of ['evil.example/x', 'a b', '"><script>', 'evil.example, dashboard.example.com', 'u@evil.example']) assert.equal(at(junk), 'https://abc.lambda-url.us-east-1.on.aws', junk)
})

/* ── which apps, and where they're sent back to ──────────────── */

test('an app is sent back only to HTTPS, a loopback address, or its own scheme', () => {
  for (const ok of ['https://claude.ai/api/mcp/auth_callback', 'http://localhost:3334/callback', 'http://127.0.0.1/cb', 'http://[::1]:9/cb', 'cursor://anysphere.cursor-mcp/oauth/callback', 'com.example.app:/oauth']) assert.ok(oauth.redirectAllowed(ok), ok)
  for (const bad of [
    ...['http://evil.example/cb', 'http://localhost.evil.example/cb', 'https://claude.ai/cb#frag', 'https://claude.ai/cb#', 'https://u:p@claude.ai/cb', 'http://localhost@evil.example/', 'not a url', '//evil.example', ''],
    ...['javascript:alert(1)', 'JavaScript:alert(1)', ' javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', 'vbscript:x', 'blob:https://x/1', 'file:///etc/passwd', 'filesystem:https://x/', 'view-source:https://x/', 'intent://x', 'ms-msdt:/id', 'search-ms:query=x', 'about:blank'],
    // Schemes a browser opens as a website, which the page couldn't name.
    ...['microsoft-edge:https://evil.example/cb', 'googlechromes://evil.example/cb', 'webcal://evil.example/cb', 'web+x:evil', 'steam://openurl/https://evil.example', 'myapp://cb', 'http.:x', '.com:x'],
  ])
    assert.ok(!oauth.redirectAllowed(bad), bad)
  for (const bad of [null, 5, {}, ['https://claude.ai/'], `https://claude.ai/${'x'.repeat(2000)}`]) assert.ok(!oauth.redirectAllowed(bad))
})

test('the address asked for is one the app registered, letter for letter; a loopback one may change its port', () => {
  assert.ok(oauth.redirectMatches(['http://localhost/callback'], 'http://localhost:51234/callback'))
  assert.ok(!oauth.redirectMatches(['http://localhost/callback'], 'http://localhost:51234/other'))
  assert.ok(!oauth.redirectMatches(['http://localhost/callback'], 'http://127.0.0.1:51234/callback'))
  assert.ok(!oauth.redirectMatches(['http://localhost/callback'], 'http://localhost:51234/callback?next=https://evil.example'))
  const claude = CLAUDE.redirects
  for (const no of ['/x', '?x=1', '/../other', '%2f']) assert.ok(!oauth.redirectMatches(claude, claude[0] + no), no)
  assert.ok(!oauth.redirectMatches(claude, 'https://claude.ai:444/api/mcp/auth_callback'))
  assert.ok(!oauth.redirectMatches(['javascript:alert(1)'], 'javascript:alert(1)'), 'one stored before a rule changed')
})

test('an app’s details are read only at a plain HTTPS address with a name', () => {
  for (const yes of [CLAUDE.id, 'https://chatgpt.com/oauth/client.json', 'https://app.example.com/.well-known/client']) assert.ok(oauth.documentAddress(yes), yes)
  for (const no of [
    ...['http://claude.ai/x', 'https://claude.ai/', 'https://claude.ai', 'https://127.0.0.1/x', 'https://2130706433/x', 'https://0x7f.1/x', 'https://[::1]/x', 'https://localhost/x', 'https://intranet/x', 'https://claude.ai./x'],
    ...['https://claude.ai:8443/x', 'https://u@claude.ai/x', 'https://claude.ai/a/../x', 'https://claude.ai/x#y', 'https://CLAUDE.ai/x', 'ftp://claude.ai/x', 'nope'],
  ])
    assert.equal(oauth.documentAddress(no), null, no)
})

test('an app’s details count only if they name their own address', () => {
  const url = 'https://app.example.com/client.json'
  const doc = (o: object) => oauth.documentClient(url, JSON.stringify({ client_id: url, client_name: 'App', redirect_uris: ['https://app.example.com/cb'], ...o }))
  assert.deepEqual(doc({}), { id: url, name: 'App', redirects: ['https://app.example.com/cb'], by: 'document' })
  assert.equal(doc({ client_id: CLAUDE.id }), null)
  assert.equal(doc({ redirect_uris: ['http://evil.example/'] }), null)
  assert.equal(doc({ redirect_uris: undefined }), null)
  assert.equal(doc({ client_name: undefined })?.name, 'app.example.com')
  assert.equal(doc({ client_name: 'Cl\u202eaude\u200b <b>\n x' })?.name, 'Claude b x', 'no marks that hide or turn text around')
  assert.equal(oauth.documentClient(url, 'null'), null)
})

test('an app’s details are never asked for at an address that isn’t public', async () => {
  const [warn, resolve] = [console.warn, oauth.lookups.resolve]
  const said: string[] = []
  console.warn = (text: string) => void said.push(text)
  try {
    const answers = [['127.0.0.1'], ['169.254.169.254'], ['::ffff:a00:1'], ['93.184.215.14', '10.0.0.1'], []]
    for (const [i, addresses] of answers.entries()) {
      oauth.lookups.resolve = (async () => addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))) as unknown as typeof resolve
      assert.equal(await realClient(`https://app${i}.example.com/client.json`), null)
      assert.match(said.at(-1)!, /not a public address/, addresses.join())
    }
  } finally {
    console.warn = warn
    oauth.lookups.resolve = resolve
  }
})

test('an app without an address of its own registers, and only good addresses are kept', async () => {
  const register = (body: Record<string, unknown>) => oauth.register(body, '203.0.113.9')
  for (const redirect_uris of [['http://evil.example/cb'], [], undefined, 'https://a.example/', ['https://a.example/', 'javascript:alert(1)'], Array(11).fill('https://a.example/')]) assert.equal((await register({ redirect_uris })).status, 400)
  assert.equal(rows.size, 1, 'nothing kept')
  const made = await register({ client_name: 'Cursor<script>', redirect_uris: ['cursor://anysphere.cursor-mcp/oauth/callback'], client_secret: 'x' })
  assert.equal(made.status, 201)
  const id = String(made.json.client_id)
  assert.match(id, /^frc_/)
  assert.equal(made.json.token_endpoint_auth_method, 'none')
  assert.equal(made.json.client_secret, undefined)
  const found = await oauth.lookups.client(id)
  assert.equal(found?.name, 'Cursorscript')
  const checked = await oauth.checkAsk(ask({ client_id: id, redirect_uri: 'cursor://anysphere.cursor-mcp/oauth/callback' }), ISSUER)
  assert.ok(checked.ok)
  assert.deepEqual(checked.app, { name: 'Cursorscript', back: 'cursor://anysphere.cursor-mcp/oauth/callback', kind: 'scheme', known: false }, 'the whole address, for the page to show')
})

test('a stranger can’t fill the table with apps', async () => {
  const from = (ip: string) => registerRoute(new Request(`${ISSUER}/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': ip }, body: JSON.stringify({ redirect_uris: ['https://a.example/cb'] }) }))
  for (let i = 0; i < oauth.REGISTER_FROM_ONE; i++) assert.equal((await from('203.0.113.9')).status, 201)
  const more = await from('203.0.113.9')
  assert.equal(more.status, 429)
  assert.ok(Number(more.headers.get('retry-after')) > 0)
  assert.equal(under('mcpclient#').length, oauth.REGISTER_FROM_ONE)
  assert.equal((await from('203.0.113.10')).status, 201, 'someone else still can')
  // From everywhere together there's a most, too.
  for (const r of under('mcpclients#all')) seed({ ...r, pk: r.pk, sk: r.sk, n: oauth.REGISTER_IN_ALL })
  assert.equal((await from('203.0.113.11')).status, 429)
  // An unused one is gone in a day.
  for (const c of under('mcpclient#')) assert.ok(c.ttl * 1000 < Date.now() + 2 * 86_400_000)
})

test('a registered app someone uses is kept as long as its connection', async () => {
  join(1)
  const id = String((await oauth.register({ client_name: 'Tool', redirect_uris: ['https://a.example/cb'] }, null)).json.client_id)
  await oauth.approve(ask({ client_id: id, redirect_uri: 'https://a.example/cb' }), ISSUER, by(1))
  assert.ok(row(`mcpclient#${id}`, 'client')!.ttl * 1000 > Date.now() + oauth.GRANT_DAYS * 86_400_000)
})

/* ── asking a person ─────────────────────────────────────────── */

test('what an app asks arrives at the page as the app wrote it', () => {
  const query = `?response_type=code&state=1e3&client_id=${encodeURIComponent(CLAUDE.id)}&extra=1`
  assert.deepEqual(oauth.askOf(oauth.packAsk(query)), { response_type: 'code', state: '1e3', client_id: CLAUDE.id })
  assert.equal(oauth.askOf(oauth.packAsk('?state={"a":1}&state=2')), null, 'said twice')
  assert.equal(oauth.packAsk(`?state=${'x'.repeat(4000)}`), null)
  for (const no of [undefined, '', 5, '<script>', 'x'.repeat(7000)]) assert.equal(oauth.askOf(no), null)
})

test('a bad ask is shown on the page until the app and its address are known, then sent back', async () => {
  const nobody = await oauth.checkAsk(ask({ client_id: 'frc_nobodynobodynobodynobody' }), ISSUER)
  assert.ok(!nobody.ok && !nobody.back)
  const elsewhere = await oauth.checkAsk(ask({ redirect_uri: 'https://evil.example/cb' }), ISSUER)
  assert.ok(!elsewhere.ok && !elsewhere.back)
  // One left out isn't filled in: the app's details could change between the page and the yes.
  const unsaid = await oauth.checkAsk({ ...ask(), redirect_uri: undefined }, ISSUER)
  assert.ok(!unsaid.ok && !unsaid.back)
  await assert.rejects(oauth.approve({ ...ask(), redirect_uri: undefined }, ISSUER, by(1)))
  const errorOf = async (extra: Record<string, string | undefined>) => {
    const c = await oauth.checkAsk(ask(extra as Record<string, string>), ISSUER)
    assert.ok(!c.ok && c.back, JSON.stringify(extra))
    const u = new URL(c.back)
    assert.equal(u.origin + u.pathname, CLAUDE.redirects[0])
    assert.equal(u.searchParams.get('state'), 'st8')
    assert.equal(u.searchParams.get('iss'), ISSUER)
    await assert.rejects(oauth.approve(ask(extra as Record<string, string>), ISSUER, by(1)))
    return u.searchParams.get('error')
  }
  assert.equal(await errorOf({ code_challenge_method: 'plain' }), 'invalid_request')
  assert.equal(await errorOf({ code_challenge_method: undefined }), 'invalid_request')
  assert.equal(await errorOf({ code_challenge: undefined }), 'invalid_request')
  assert.equal(await errorOf({ code_challenge: 'short' }), 'invalid_request')
  assert.equal(await errorOf({ response_type: 'token' }), 'unsupported_response_type')
  assert.equal(await errorOf({ resource: 'https://other.example/mcp' }), 'invalid_target')
  assert.equal(await errorOf({ resource: `${ISSUER}/mcp?x=1` }), 'invalid_target')
  assert.equal(under('mcpcode#').length, 0)
  for (const resource of [`${ISSUER}/mcp`, `${ISSUER}/mcp/`, ISSUER, 'https://DASHBOARD.example.com/mcp']) assert.ok((await oauth.checkAsk(ask({ resource }), ISSUER)).ok, resource)
})

test('only a few known sites are asked about without a warning', async () => {
  const good = await oauth.checkAsk(ask(), ISSUER)
  assert.ok(good.ok)
  assert.deepEqual(good.app, { name: 'Claude', back: 'claude.ai', kind: 'site', known: true })
  // Anyone may register under any name: the page goes by where it leads.
  const copy = String((await oauth.register({ client_name: 'Claude', redirect_uris: ['https://evil.example/cb', 'http://localhost/cb'] }, null)).json.client_id)
  const site = await oauth.checkAsk(ask({ client_id: copy, redirect_uri: 'https://evil.example/cb' }), ISSUER)
  assert.ok(site.ok)
  assert.deepEqual(site.app, { name: 'Claude', back: 'evil.example', kind: 'site', known: false })
  const local = await oauth.checkAsk(ask({ client_id: copy, redirect_uri: 'http://localhost:4000/cb' }), ISSUER)
  assert.ok(local.ok)
  assert.deepEqual(local.app, { name: 'Claude', back: 'localhost:4000', kind: 'local', known: false })
  // Nor does publishing the details make a name true: a deployed app of this install could.
  const own = { id: 'https://claude.example.com/client.json', name: 'Claude', redirects: ['https://claude.example.com/cb'], by: 'document' as const }
  const known = oauth.lookups.client
  oauth.lookups.client = async (id: string) => (id === own.id ? own : known(id))
  try {
    const theirs = await oauth.checkAsk(ask({ client_id: own.id, redirect_uri: own.redirects[0] }), ISSUER)
    assert.ok(theirs.ok)
    assert.equal(theirs.app.known, false)
  } finally {
    oauth.lookups.client = known
  }
})

test('no takes the browser back without a code', async () => {
  const u = new URL(await oauth.refuse(ask(), ISSUER))
  assert.equal(u.searchParams.get('error'), 'access_denied')
  assert.equal(u.searchParams.get('code'), null)
  assert.equal(u.searchParams.get('iss'), ISSUER)
  assert.equal(under('mcp').length, 0)
})

/* ── codes and tokens ────────────────────────────────────────── */

test('a code works with its verifier, for its app, at its address', async () => {
  join(1)
  const back = new URL(await oauth.approve(ask(), ISSUER, by(1)))
  assert.equal(back.searchParams.get('state'), 'st8')
  assert.equal(back.searchParams.get('iss'), ISSUER)
  const code = back.searchParams.get('code')!
  assert.equal((await swap(code, { code_verifier: 'w'.repeat(50) })).json.error, 'invalid_grant')
  assert.equal((await swap(code, { code_verifier: '' })).json.error, 'invalid_request')
  assert.equal((await swap(code, { client_id: 'https://chatgpt.com/oauth/client.json' })).json.error, 'invalid_grant')
  assert.equal((await swap(code, { redirect_uri: 'https://claude.ai/other' })).json.error, 'invalid_grant')
  assert.equal((await swap(code, { redirect_uri: '' })).json.error, 'invalid_grant')
  assert.equal((await swap(code, { resource: 'https://other.example/mcp' })).json.error, 'invalid_target')
  assert.equal((await swap(code, {}, PREVIEW)).json.error, 'invalid_grant', 'asked for at another address')
  const first = await swap(code)
  assert.equal(first.status, 200)
  assert.match(String(first.json.access_token), /^frm_/)
  assert.match(String(first.json.refresh_token), /^frr_/)
  assert.equal(first.json.token_type, 'Bearer')
  assert.equal(first.json.expires_in, 3600)
  // Only hashes are kept.
  const stored = JSON.stringify([...rows])
  for (const secret of [code, String(first.json.access_token), String(first.json.refresh_token)]) assert.ok(!stored.includes(secret))
})

test('a code used twice ends what it gave', async () => {
  join(1)
  const code = await codeFor(1)
  const first = (await swap(code)).json as Tokens
  assert.ok(await who(first))
  // Someone with the code alone, without the verifier, can't end it.
  assert.equal((await swap(code, { code_verifier: 'w'.repeat(50) })).json.error, 'invalid_grant')
  assert.ok(await who(first))
  assert.equal((await swap(code)).json.error, 'invalid_grant')
  assert.equal(await who(first), null)
  assert.equal((await refresh(first.refresh_token)).json.error, 'invalid_grant')
  assert.ok(under('audit#').some((a) => a.action === 'mcp_ended'))
})

test('two uses of a code at once give one connection', async () => {
  join(1)
  const code = await codeFor(1)
  next.transaction = () => seed({ ...row(`mcpcode#${hash(code)}`, 'code')!, pk: `mcpcode#${hash(code)}`, sk: 'code', grant: 'theothergrant' })
  assert.equal((await swap(code)).json.error, 'invalid_grant')
  assert.equal(under('mcpgrant#').length, 0)
  assert.equal(under('mcpaccess#').length, 0)
})

test('a code that ended is worth nothing', async () => {
  join(1)
  const code = await codeFor(1)
  const key = { pk: `mcpcode#${hash(code)}`, sk: 'code' }
  const item = row(key.pk, key.sk)!
  assert.ok(item.expires - Date.now() <= 5 * 60_000)
  seed({ ...item, ...key, expires: Date.now() - 1 })
  assert.equal((await swap(code)).json.error, 'invalid_grant')
})

test('a token acts as its person, with the role they have now, until they leave the team', async () => {
  join(2, 'developer')
  const t = await signIn(2)
  const acts = await who(t)
  assert.equal(acts?.userId, 2)
  assert.equal(acts?.role, 'developer')
  assert.equal(acts?.machine, 'Claude')
  assert.equal(acts?.team, 'Acme')
  join(2, 'viewer')
  assert.equal((await who(t))?.role, 'viewer', 'a changed role at once')
  await removeMember(2, by(1))
  assert.equal(await who(t), null)
  assert.equal(under('mcpgrant#').length, 0, 'nothing left behind')
  assert.equal((await refresh(t.refresh_token)).json.error, 'invalid_grant')
})

test('an owner’s app works as a member', async () => {
  join(1, 'owner')
  const acts = await who(await signIn(1))
  assert.equal(acts?.role, 'member')
  assert.equal(acts?.owners, true)
  assert.deepEqual((['owner', 'member', 'developer', 'viewer'] as const).map(oauth.appRole), ['member', 'member', 'developer', 'viewer'])
})

test('someone removed and added again starts without their old apps', async () => {
  join(2, 'member', 1)
  const t = await signIn(2)
  const code = await codeFor(2)
  const later = Date.now() + 1000
  rows.delete('team|member#2')
  join(2, 'viewer', later)
  assert.equal(await who(t), null)
  assert.equal((await refresh(t.refresh_token)).json.error, 'invalid_grant')
  assert.equal((await swap(code)).json.error, 'invalid_grant', 'a code approved before')
})

test('someone removed the moment a token is made gets none', async () => {
  join(2)
  const code = await codeFor(2)
  next.transaction = () => void rows.delete('team|member#2')
  assert.equal((await swap(code)).json.error, 'invalid_grant')
  assert.equal(under('mcpgrant#').length + under('mcpaccess#').length, 0)
  join(2)
  const t = await signIn(2)
  next.transaction = () => void rows.delete('team|member#2')
  assert.equal((await refresh(t.refresh_token)).json.error, 'invalid_grant')
  assert.equal(under('mcpaccess#').length, 1)
})

test('a token is for the address it was asked for', async () => {
  join(3)
  const t = await signIn(3)
  assert.ok(await who(t))
  assert.equal(await who(t, PREVIEW), null)
  assert.equal((await refresh(t.refresh_token, {}, PREVIEW)).json.error, 'invalid_grant')
  assert.equal((await refresh(t.refresh_token, { resource: `${PREVIEW}/mcp` })).json.error, 'invalid_target')
  assert.equal((await refresh(t.refresh_token)).status, 200, 'and still works there')
})

test('an access token lasts an hour, and only an access token is one', async () => {
  join(3)
  const t = await signIn(3)
  for (const no of ['', 'frm_', 'frk_' + 'x'.repeat(43), t.refresh_token, `${t.access_token}x`, 'frm_' + 'x'.repeat(43)]) assert.equal(await oauth.accessAccount(no, ISSUER), null)
  const key = { pk: `mcpaccess#${hash(t.access_token)}`, sk: 'access' }
  assert.ok(row(key.pk, key.sk)!.expires - Date.now() <= 3_600_000)
  seed({ ...row(key.pk, key.sk)!, ...key, expires: Date.now() - 1 })
  assert.equal(await who(t), null)
  assert.equal((await refresh(t.access_token)).json.error, 'invalid_grant')
})

test('a refresh token is replaced on each use; a replaced one used again ends the connection', async () => {
  join(3, 'owner')
  const t = await signIn(3)
  assert.equal((await refresh(t.refresh_token, { client_id: 'https://chatgpt.com/oauth/client.json' })).json.error, 'invalid_grant')
  const again = await refresh(t.refresh_token)
  assert.equal(again.status, 200)
  const newer = again.json as Tokens
  assert.notEqual(newer.refresh_token, t.refresh_token)
  assert.ok(await who(newer))
  assert.equal((await refresh(t.refresh_token)).json.error, 'invalid_grant')
  assert.equal(await who(newer), null)
  assert.equal((await refresh(newer.refresh_token)).json.error, 'invalid_grant')
})

test('a parameter sent twice is refused', async () => {
  join(1)
  const code = await codeFor(1)
  const form = new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: CLAUDE.id, redirect_uri: CLAUDE.redirects[0] })
  form.append('client_id', 'https://chatgpt.com/oauth/client.json')
  assert.equal((await oauth.token(form, ISSUER, null)).json.error, 'invalid_request')
  assert.equal((await oauth.token(new URLSearchParams({ grant_type: 'password' }), ISSUER, null)).json.error, 'unsupported_grant_type')
})

test('one person’s apps stop at a number: the one used longest ago goes', async () => {
  join(4)
  for (let i = 0; i < oauth.GRANTS_PER_PERSON; i++) seed({ pk: `mcpgrant#old${i}-----`, sk: 'grant', uid: 4, name: `App ${i}`, created: 1000 + i, used: 1000 + i, expires: Date.now() + 1e9, resource: `${ISSUER}/mcp` })
  await signIn(4)
  assert.equal(under('mcpgrant#').length, oauth.GRANTS_PER_PERSON)
  assert.equal(row('mcpgrant#old0-----', 'grant'), undefined)
  assert.ok(row('mcpgrant#old1-----', 'grant'))
})

test('a person sees their own apps and ends one; an app can sign itself out', async () => {
  join(5)
  join(6, 'owner')
  const a = await signIn(5)
  const b = await signIn(5)
  const listed = await oauth.grantsOf(5)
  assert.equal(listed.length, 2)
  assert.equal(listed[0].name, 'Claude')
  assert.equal(listed[0].from, 'claude.ai')
  assert.equal((await oauth.grantsOf(6)).length, 0)
  const grant = (await who(a))!.grant
  assert.equal(await oauth.endGrant(6, grant, by(6)), false, 'someone else’s, whatever their role')
  assert.equal(await oauth.endGrant(5, '../../x', by(5)), false)
  assert.equal(await oauth.endGrant(5, grant, by(5)), true)
  assert.equal(await oauth.endGrant(5, grant, by(5)), false)
  assert.equal(await who(a), null)
  assert.equal((await refresh(a.refresh_token)).json.error, 'invalid_grant')
  assert.equal(await oauth.revoke(new URLSearchParams({ token: b.refresh_token })), true)
  assert.equal(await who(b), null)
  assert.equal(await oauth.revoke(new URLSearchParams({ token: 'frr_' + 'x'.repeat(43) })), false)
  assert.equal((await oauth.grantsOf(5)).length, 0)
  assert.ok(under('audit#').every((x) => x.actor === 'person5'), 'never the app’s own name as who did it')
  assert.deepEqual(under('audit#').map((x) => x.action).sort(), ['mcp_connected', 'mcp_connected', 'mcp_disconnected', 'mcp_disconnected'])
})

/* ── the open addresses ──────────────────────────────────────── */

const post = (path: string, body: string, ip = '198.51.100.7', type = 'application/x-www-form-urlencoded') =>
  new Request(`${ISSUER}${path}`, { method: 'POST', headers: { 'content-type': type, 'x-real-ip': ip }, body })

test('the token endpoint keeps nothing on the way, and says nothing of what broke', async () => {
  join(1)
  const body = new URLSearchParams({ grant_type: 'authorization_code', code: await codeFor(1), code_verifier: verifier, client_id: CLAUDE.id, redirect_uri: CLAUDE.redirects[0] }).toString()
  const ok = await tokenRoute(post('/oauth/token', body))
  assert.equal(ok.status, 200)
  assert.equal(ok.headers.get('cache-control'), 'no-store')
  assert.equal((await tokenRoute(post('/oauth/token', 'x'.repeat(9000)))).status, 400)
  assert.equal((await tokenRoute(post('/oauth/token', '[1]', undefined, 'application/json'))).status, 400)
  const error = console.error
  console.error = () => {}
  try {
    next.fail = 'arn:aws:dynamodb:us-east-1:123456789012:table/forkrail-web is not there'
    for (const [route, path, sent] of [
      [tokenRoute, '/oauth/token', `grant_type=refresh_token&refresh_token=frr_${'x'.repeat(43)}`],
      [revokeRoute, '/oauth/revoke', `token=frr_${'x'.repeat(43)}`],
      [registerRoute, '/oauth/register', '{"redirect_uris":["https://a.example/"]}'],
    ] as const) {
      const broken = await route(post(path, sent))
      assert.equal(broken.status, 503, path)
      assert.ok(!(await broken.text()).includes('arn:'), path)
    }
  } finally {
    console.error = error
    next.fail = null
  }
})

test('guesses from one network are refused unread after a while; others and good tokens go on', async () => {
  join(1)
  const guess = (ip: string) => tokenRoute(post('/oauth/token', `grant_type=refresh_token&refresh_token=frr_${'x'.repeat(43)}`, ip))
  const t = await signIn(1)
  for (let i = 0; i < WRONG_A_MINUTE; i++) assert.equal((await guess('192.0.2.50')).status, 400)
  const more = await guess('192.0.2.50')
  assert.equal(more.status, 429)
  assert.ok(Number(more.headers.get('retry-after')) > 0)
  const listed = (ip: string) => server.post(new Request(`${ISSUER}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${t.access_token}`, 'x-real-ip': ip }, body: '{"jsonrpc":"2.0","id":1,"method":"ping"}' }))
  assert.equal((await listed('192.0.2.50')).status, 429)
  assert.equal((await listed('192.0.2.51')).status, 200)
  for (let i = 0; i < WRONG_A_MINUTE + 5; i++) assert.equal((await listed('192.0.2.51')).status, 200, 'work isn’t counted')
})

test('the chat app’s token is nobody’s at /api/v1: only the MCP server’s own calls carry it', () => {
  const outside = (value: string) => bearerFor(new Request(`${ISSUER}/api/v1/projects`, { headers: { authorization: value } }))
  assert.equal(outside(`Bearer frm_${'x'.repeat(43)}`), null)
  assert.equal(outside(`bearer   frm_${'x'.repeat(43)}`), null)
  assert.equal(outside(`Bearer frk_${'x'.repeat(43)}`), undefined, 'a terminal’s')
  assert.equal(bearerFor(new Request(`${ISSUER}/api/v1/projects`)), undefined)
})

test('the sign-in’s machine addresses are open; the page a person approves on is not', () => {
  for (const p of ['/mcp', '/oauth/token', '/oauth/register', '/oauth/revoke', '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-authorization-server']) assert.ok(MCP_OPEN.test(p), p)
  for (const p of ['/oauth/authorize', '/oauth/approve', '/mcp/', '/mcp/x', '/mcpx', '/api/mcp', '/oauth/token/x', '/oauth/tokens', '/.well-known/other', '/x/mcp', '/mcp\n']) assert.ok(!MCP_OPEN.test(p), p)
})

/* ── the MCP endpoint ────────────────────────────────────────── */

const call = (body: unknown, headers: Record<string, string> = {}) =>
  server.post(new Request(`${ISSUER}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify(body) }))

test('without a token the endpoint answers 401 with where to sign in', async () => {
  const none = await call({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
  assert.equal(none.status, 401)
  assert.equal(none.headers.get('www-authenticate'), `Bearer resource_metadata="${ISSUER}/.well-known/oauth-protected-resource/mcp", scope="forkrail"`)
  for (const wrong of ['frm_nope', `frk_${'x'.repeat(43)}`]) {
    const junk = await call({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }, { authorization: `Bearer ${wrong}` })
    assert.equal(junk.status, 401)
    assert.match(junk.headers.get('www-authenticate')!, /error="invalid_token"/)
  }
  assert.equal((await call({}, { cookie: 'forkrail_session=x' })).status, 401, 'a browser’s cookies count for nothing')
  assert.equal((await call({}, { origin: 'null', authorization: 'Bearer frm_nope' })).status, 403)
  assert.equal(server.notAllowed().status, 405)
})

test('a handshake client is served by the revision it asks for, and lists the tools', async () => {
  join(8)
  const auth = { authorization: `Bearer ${(await signIn(8)).access_token}` }
  const init = await (await call({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }, auth)).json()
  assert.equal(init.result.protocolVersion, '2025-06-18')
  assert.ok(init.result.capabilities.tools)
  const newer = await (await call({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2099-01-01' } }, auth)).json()
  assert.equal(newer.result.protocolVersion, '2025-11-25')
  assert.equal((await call({ jsonrpc: '2.0', method: 'notifications/initialized' }, auth)).status, 202)
  assert.equal((await call([{ jsonrpc: '2.0', id: 1, method: 'ping' }], auth)).status, 400)
  const listed = await (await call({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, { ...auth, 'mcp-protocol-version': '2025-06-18' })).json()
  const names = listed.result.tools.map((t: { name: string }) => t.name)
  for (const n of ['whoami', 'list_projects', 'deploy_files', 'deploy_template', 'get_deployment', 'get_build_logs', 'get_runtime_logs', 'set_env', 'promote', 'rollback', 'read_docs']) assert.ok(names.includes(n), n)
  for (const t of listed.result.tools) {
    assert.equal(t.inputSchema.type, 'object')
    for (const r of t.inputSchema.required) assert.ok(t.inputSchema.properties[r], `${t.name} requires ${r}`)
  }
  const bad = await (await call({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'get_deployment', arguments: { id: 'nope' } } }, auth)).json()
  assert.equal(bad.result.structuredContent.reason, 'invalid_arguments')
  const missing = await (await call({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'drop_tables' } }, auth)).json()
  assert.equal(missing.error.code, -32602)
})

test('an app can look at what guards an install, never change it', () => {
  const names = new Map(tools.TOOLS.map((t) => [t.name, t.annotations as { readOnlyHint?: boolean }]))
  for (const n of ['get_firewall', 'list_drains', 'get_spend']) assert.equal(names.get(n)?.readOnlyHint, true, n)
  const guards = /firewall|rule|drain|member|role|protection|token|spend|budget|webhook|delete|remove_project|remove_domain|settings|upgrade/
  for (const [n, a] of names) if (guards.test(n)) assert.equal(a.readOnlyHint, true, n)
})

test('what replaces the live site says so, and each change is in the audit trail with its app', async () => {
  const hint = (n: string) => (tools.TOOLS.find((t) => t.name === n)!.annotations as { destructiveHint?: boolean }).destructiveHint
  for (const n of ['deploy_files', 'redeploy', 'promote', 'rollback', 'set_env']) assert.equal(hint(n), true, n)
  join(1)
  const t = await signIn(1)
  const account = (await who(t))!
  const caller = { account, token: t.access_token, issuer: ISSUER, readAt: Date.now() }
  const error = console.error
  console.error = () => {}
  try {
    await tools.callTool(caller, 'rollback', { project: 'shop' }) // (the API isn't here: the try is what's noted)
    await tools.callTool(caller, 'list_projects', {})
    await tools.callTool(caller, 'rollback', { project: '../x' })
  } finally {
    console.error = error
  }
  const noted = under('audit#').filter((a) => a.action === 'mcp_change')
  assert.equal(noted.length, 1)
  assert.equal(noted[0].actor, 'person1')
  assert.equal(noted[0].subject, 'shop')
  assert.deepEqual(noted[0].detail, { tool: 'rollback', app: 'Claude', grant: account.grant, refused: 'error' })
})

test('the templates an app may start from are the dashboard’s own', () => {
  assert.deepEqual([...tools.TEMPLATE_IDS].sort(), readdirSync('templates').sort())
})

/** Tools called by person 1, with `answer` in the API's place; what was asked of it comes back too. */
async function withApi(answer: (path: string, body: Record<string, unknown>) => unknown, run: (call: (name: string, args?: Record<string, unknown>) => ReturnType<typeof tools.callTool>, asked: Record<string, unknown>[]) => Promise<void>) {
  join(1)
  const t = await signIn(1)
  const caller = { account: (await who(t))!, token: t.access_token, issuer: ISSUER, readAt: Date.now() }
  const asked: Record<string, unknown>[] = []
  const real = api.handle
  api.handle = async (request, path) => {
    const body = await request.json()
    asked.push({ path, ...body })
    const value = answer(path, body)
    return value instanceof Response ? value : Response.json(value)
  }
  try {
    await run((name, args = {}) => tools.callTool(caller, name, args), asked)
  } finally {
    api.handle = real
  }
}

/** Everything the control function may say of a database or a store, and what it never should: all marked. */
const MARK = 'dont-tell'
const DB = { id: 'd0123456789abcde', name: 'shop-db', kind: 'postgres', partner: 'neon', region: 'us-east-1', place: 'us-east-1', openUrl: 'https://console.neon.tech/app/projects/x', createdBy: MARK, url: MARK, shown: MARK, secret: MARK, projects: [{ project: 'shop', envs: ['DATABASE_URL'], targets: ['production'], by: MARK, values: MARK }] }
const FILES = { id: 's0123456789abcdef', name: 'avatars', access: 'private', url: 'https://storage.example.com/s0123456789abcdef', tokens: [{ id: 'ab12cd34', ends: MARK, token: MARK }], token: MARK, projects: [{ project: 'shop', env: 'BLOB_READ_WRITE_TOKEN', by: MARK, token: MARK }] }
const EDGE = { id: 'ecfg_a1', name: 'flags', slug: 'flags', itemCount: 2, items: { key: MARK }, tokens: [{ id: 'tok_1', ends: MARK }], connectionString: MARK, projects: [{ project: 'shop', env: 'EDGE_CONFIG', by: MARK }] }
const storage = (path: string, body: Record<string, unknown>) => {
  const [kind, one] = path === 'databases/op' ? ['databases', DB] : path === 'files/op' ? ['stores', FILES] : ['stores', EDGE]
  if (body.op === 'list') return { [kind]: [one], links: [{ partner: 'neon', account: MARK, linkedBy: MARK }] }
  if (body.op === 'create') return { ...one, name: body.name, warning: MARK }
  return { id: one.id, envs: ['DATABASE_URL'], env: 'THE_ENV', token: MARK, connectionString: MARK, url: MARK, items: MARK }
}

test('no tool for databases, Files or Edge Config answers a secret, a token or a stored value', async () => {
  await withApi(storage, async (call, asked) => {
    const calls: [string, Record<string, unknown>][] = [
      ['list_databases', {}],
      ['create_database', { kind: 'postgres', provider: 'neon', name: 'new-db' }],
      ['connect_database', { database: 'shop-db', project: 'web', prefix: 'MAIN' }],
      ['list_storage', {}],
      ['create_files_store', { name: 'photos' }],
      ['connect_files_store', { store: 'avatars', project: 'web' }],
      ['create_edge_config', { name: 'more', items: { beta: true } }],
      ['set_edge_config_items', { store: 'flags', items: { beta: false }, remove: ['old'] }],
      ['connect_edge_config', { store: 'ecfg_a1', project: 'web', env: 'EDGE_CONFIG_2' }],
    ]
    // (Every tool of theirs is here: a new one has to be added to this test.)
    assert.deepEqual(calls.map(([n]) => n).sort(), tools.TOOLS.map((t) => t.name).filter((n) => /database|storage|files_store|edge_config/.test(n)).sort())
    for (const [name, args] of calls) {
      const out = await call(name, args)
      assert.equal(out.isError, false, `${name}: ${out.content[0].text}`)
      assert.ok(!JSON.stringify(out).includes(MARK), `${name}: ${out.content[0].text}`)
    }
    // What answers a secret, reads what's stored, disconnects or deletes is never asked for.
    assert.deepEqual([...new Set(asked.map((a) => a.op))].sort(), ['connect', 'create', 'list', 'patch'])
    const sent = asked.filter((a) => a.op !== 'list')
    assert.deepEqual(sent, [
      { path: 'databases/op', op: 'create', kind: 'postgres', partner: 'neon', name: 'new-db' },
      { path: 'databases/op', op: 'connect', id: DB.id, project: 'web', prefix: 'MAIN' },
      { path: 'files/op', op: 'create', name: 'photos', access: 'public' },
      { path: 'files/op', op: 'connect', id: FILES.id, project: 'web' },
      { path: 'edge-config/op', op: 'create', name: 'more', items: { beta: true } },
      { path: 'edge-config/op', op: 'patch', id: EDGE.id, items: [{ operation: 'upsert', key: 'beta', value: false }, { operation: 'delete', key: 'old' }] },
      { path: 'edge-config/op', op: 'connect', id: EDGE.id, project: 'web', env: 'EDGE_CONFIG_2' },
    ])
  })
  const noted = under('audit#').filter((a) => a.action === 'mcp_change')
  assert.deepEqual(noted.map((a) => `${a.subject} ${(a.detail as { on: string }).on}`).sort(), ['more more', 'new-db new-db', 'flags flags', 'photos photos', 'web avatars', 'web ecfg_a1', 'web shop-db'].sort())
  assert.ok(!JSON.stringify(noted).includes('beta'), 'an item is not in the trail')
})

test('a database’s connection string can’t come through a chat, and wrong arguments ask the API nothing', async () => {
  await withApi(storage, async (call, asked) => {
    const wrong: [string, Record<string, unknown>][] = [
      ['create_database', { kind: 'postgres', provider: 'url', name: 'x', url: 'postgres://a:b@c/d' }],
      ['create_database', { kind: 'redis', provider: 'neon', name: 'x' }],
      ['create_database', { kind: 'constructor', provider: 'neon', name: 'x' }],
      ['create_files_store', { name: 'x', private: 'yes' }],
      ['create_edge_config', { name: 'x', items: ['a'] }],
      ['set_edge_config_items', { store: 'flags' }],
      ['set_edge_config_items', { store: 'flags', items: { a: 1 }, remove: ['a'] }],
      ['connect_database', { database: 'shop-db', project: '../x' }],
    ]
    for (const [name, args] of wrong) assert.equal((await call(name, args)).structuredContent?.reason, 'invalid_arguments', name)
    assert.deepEqual(asked, [])
    const none = await call('connect_files_store', { store: 'nope', project: 'web' })
    assert.match(String(none.structuredContent?.message), /none is named nope; list_storage lists them/)
  })
})

test('a refusal’s words go to the app with what looks like a secret hidden', async () => {
  const said = `Neon said: can't use postgres://app:${'hunter22'}@db.example.com/app`
  await withApi(() => Response.json({ error: said }, { status: 422 }), async (call) => {
    const out = await call('create_database', { kind: 'postgres', provider: 'neon', name: 'x' })
    assert.equal(out.isError, true)
    assert.equal(out.structuredContent?.message, "Neon said: can't use postgres://app:[hidden]@db.example.com/app")
  })
})

test('a tool’s failure says nothing of the dashboard’s insides', () => {
  const error = console.error
  console.error = () => {}
  try {
    const v = tools.errorValue(new Error('connect ECONNREFUSED 10.0.3.7:8123 arn:aws:lambda:us-east-1:123456789012:function:x'))
    assert.ok(!/10\.0|arn:/.test(JSON.stringify(v)))
  } finally {
    console.error = error
  }
})

test('a call that goes on for minutes stops once its app is disconnected', async () => {
  join(9)
  const t = await signIn(9)
  const account = (await who(t))!
  await oauth.endGrant(9, account.grant, by(9))
  const caller = { account, token: t.access_token, issuer: ISSUER, readAt: Date.now() - 31_000 }
  await assert.rejects(callApi(caller, 'GET', 'whoami'), (e: { status?: number; code?: string }) => e.status === 401 && e.code === 'sign_in')
})

test('a stateless (2026-07-28) client is served by its own rules', async () => {
  join(10, 'viewer')
  const { access_token } = await signIn(10)
  const meta = (v = '2026-07-28') => ({ 'io.modelcontextprotocol/protocolVersion': v, 'io.modelcontextprotocol/clientInfo': { name: 't', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} })
  const headers = (method: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${access_token}`, 'mcp-protocol-version': '2026-07-28', 'mcp-method': method, ...extra })
  const found = await call({ jsonrpc: '2.0', id: 'd', method: 'server/discover', params: { _meta: meta() } }, headers('server/discover'))
  assert.equal(found.status, 200)
  const d = await found.json()
  assert.equal(d.result.resultType, 'complete')
  assert.ok(d.result.supportedVersions.includes('2026-07-28') && d.result.supportedVersions.includes('2025-11-25'))
  const old = await call({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: meta('1900-01-01') } }, headers('tools/list', { 'mcp-protocol-version': '1900-01-01' }))
  assert.equal(old.status, 400)
  assert.equal((await old.json()).error.code, -32022)
  const wrongHeader = await call({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: meta() } }, headers('tools/call'))
  assert.equal(wrongHeader.status, 400)
  assert.equal((await wrongHeader.json()).error.code, -32020)
  const bad = { name: 'get_deployment', arguments: { id: 'nope' }, _meta: meta() }
  const wrongName = await call({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: bad }, headers('tools/call', { 'mcp-name': 'list_projects' }))
  assert.equal((await wrongName.json()).error.code, -32020)
  const encoded = await call({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: bad }, headers('tools/call', { 'mcp-name': `=?base64?${Buffer.from('get_deployment').toString('base64')}?=` }))
  assert.equal((await encoded.json()).result.resultType, 'complete')
  const listed = await (await call({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: meta() } }, headers('tools/list'))).json()
  assert.equal(listed.result.resultType, 'complete')
  assert.ok(listed.result.ttlMs > 0)
  const unknown = await call({ jsonrpc: '2.0', id: 1, method: 'resources/subscribe', params: { _meta: meta() } }, headers('resources/subscribe'))
  assert.equal(unknown.status, 404)
  assert.equal((await unknown.json()).error.code, -32601)
})

test('runtime log filters read as the CLI reads them', () => {
  const now = Date.UTC(2026, 11, 13, 12) * 1000
  assert.equal(tools.parseTime('30m', now), now - 30 * 60 * 1_000_000)
  assert.equal(tools.parseTime('2026-12-13 10:00', now), Date.UTC(2026, 11, 13, 10) * 1000)
  assert.equal(tools.parseTime('2026-12-13T10:00:30Z', now), Date.UTC(2026, 11, 13, 10, 0, 30) * 1000)
  assert.throws(() => tools.parseTime('yesterday', now))
  assert.deepEqual(tools.statusRange('5xx'), [500, 599])
  assert.deepEqual(tools.statusRange('404'), [404, 404])
  assert.deepEqual(tools.statusRange(undefined), [0, 999])
  assert.throws(() => tools.statusRange('9xx'))
})
