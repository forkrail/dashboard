// npm test
//
// A project's drains (src/lib/drains.ts): what the page and the API send is checked as the control
// function checks it again (forkrail crates/cli/src/drains.rs), and what comes back never holds a
// secret or a header's value.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const { DELIVERIES_SQL, DRAINS_LOOKS, RESERVED_HEADERS, SOURCES, checkDrainsOp, deliveriesOf, failureWords, headersOf, originOf, stateOf, testWords, urlProblem } = await import('../src/lib/drains.ts')
const { developerRefusal } = await import('../src/server/roles.ts')
const { run } = await import('../src/server/drains-sample.ts')

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

const CREATE = { op: 'create', project: 'shop', name: ' Datadog ', type: 'log', url: 'https://http-intake.logs.datadoghq.com/api/v2/logs', format: 'json', gzip: true, sources: ['static', 'lambda'], environments: ['production'], sample: 100, headers: [{ name: 'DD-API-KEY', value: ' k ' }] }

test('a new drain is checked as control checks it, and sent sorted and trimmed', () => {
  assert.deepEqual(checkDrainsOp(CREATE), { op: 'create', project: 'shop', name: 'Datadog', type: 'log', url: CREATE.url, format: 'json', gzip: true, sources: ['lambda', 'static'], environments: ['production'], sample: 100, headers: [{ name: 'DD-API-KEY', value: 'k' }] })
  const analytics = checkDrainsOp({ ...CREATE, type: 'analytics', sources: ['lambda'] })
  assert.equal(analytics.op === 'create' && analytics.sources.length, 0, 'a Web Analytics drain has no sources')
  for (const [bad, why] of [
    [{ ...CREATE, url: 'http://example.com/x' }, /https/],
    [{ ...CREATE, url: 'https://10.0.0.4/x' }, /private/],
    [{ ...CREATE, url: 'https://169.254.169.254/latest' }, /private/],
    [{ ...CREATE, url: 'https://localhost/x' }, /public/],
    [{ ...CREATE, url: 'https://user:pw@example.com/x' }, /password/],
    [{ ...CREATE, sources: ['cdn'] }, /lambda/],
    [{ ...CREATE, environments: ['staging'] }, /production/],
    [{ ...CREATE, sample: 0 }, /sample/],
    [{ ...CREATE, sample: 101 }, /sample/],
    [{ ...CREATE, name: '' }, /name/],
    [{ ...CREATE, type: 'traces' }, /type/],
    [{ ...CREATE, headers: [{ name: 'Content-Type', value: 'x' }] }, /set by Forkrail/],
    [{ ...CREATE, headers: [{ name: 'X-Bad Name', value: 'x' }] }, /letters/],
    [{ ...CREATE, secret: 'short' }, /16 to 256/],
    [{ ...CREATE, project: '../other' }, /project/],
  ] as const)
    assert.throws(() => checkDrainsOp(bad), why, JSON.stringify(bad))
})

test('a change names its drain, and sends only what changed', () => {
  assert.deepEqual(checkDrainsOp({ op: 'update', project: 'shop', id: 'drn_0123456789abcdef', paused: true }), { op: 'update', project: 'shop', id: 'drn_0123456789abcdef', paused: true })
  assert.deepEqual(checkDrainsOp({ op: 'update', project: 'shop', id: 'drn_0123456789abcdef', sample: 25 }), { op: 'update', project: 'shop', id: 'drn_0123456789abcdef', sample: 25 })
  assert.throws(() => checkDrainsOp({ op: 'update', project: 'shop', id: 'drn_x', paused: true }), /drain id/)
  assert.throws(() => checkDrainsOp({ op: 'tested', project: 'shop', id: 'drn_0123456789abcdef', test: 'nope' }), /test id/)
  assert.throws(() => checkDrainsOp({ op: 'drop_all', project: 'shop' }), /op/)
  assert.deepEqual(DRAINS_LOOKS, ['list', 'tested'], 'everything else is a member’s')
})

test('the URL rules are the routers’: HTTPS to a public name or address', () => {
  assert.equal(urlProblem('https://api.axiom.co/v1/datasets/x/ingest'), null)
  assert.equal(urlProblem('https://8.8.8.8/x'), null)
  assert.equal(urlProblem('https://[2606:4700:4700::1111]/'), null)
  for (const inside of ['198.18.0.1', '192.0.0.8', '[::ffff:169.254.169.254]', '[::ffff:10.0.0.1]', '[64:ff9b::a9fe:a9fe]', '[2002:a9fe:a9fe::1]', '[ff02::1]', '[2001:db8::1]']) {
    assert.ok(urlProblem(`https://${inside}/in`), inside)
  }
  // As control compares hosts before letting a drain's header values go elsewhere.
  assert.equal(originOf('https://Logs.Example.com/in?x=1'), 'logs.example.com:443')
  assert.equal(originOf('https://logs.example.com:443/other'), 'logs.example.com:443')
  assert.equal(originOf('https://logs.example.com:8443'), 'logs.example.com:8443')
  assert.equal(originOf('https://[2606:4700::1]:8443/in'), '[2606:4700::1]:8443')
  assert.equal(urlProblem('https://in.logs.betterstack.com:443/'), null)
  assert.match(urlProblem('https://192.168.1.9/')!, /private/)
  assert.match(urlProblem('https://100.64.0.1/')!, /private/)
  assert.match(urlProblem('https://[::1]/')!, /private/)
  assert.match(urlProblem('https://metadata.internal/')!, /public/)
  assert.match(urlProblem(`https://example.com/${'x'.repeat(2050)}`)!, /long/)
})

test('custom headers are written one a line as Name: Value', () => {
  assert.deepEqual(headersOf('Authorization: Bearer abc:def\n\n X-Team : web '), { headers: [{ name: 'Authorization', value: 'Bearer abc:def' }, { name: 'X-Team', value: 'web' }], problem: null })
  assert.match(headersOf('just a line').problem!, /Name: Value/)
  assert.match(headersOf('A: 1\na: 2').problem!, /once/)
  assert.match(headersOf(Array.from({ length: 11 }, (_, i) => `H${i}: v`).join('\n')).problem!, /At most 10/)
  for (const h of RESERVED_HEADERS) assert.match(headersOf(`${h}: v`).problem!, /set by Forkrail/, h)
})

test('deliveries are read from the one table, narrowed to the project, tests left out', () => {
  assert.deepEqual([...DELIVERIES_SQL.matchAll(/\bforkrail\.(\w+)/g)].map((m) => m[1]), ['drain_deliveries'])
  assert.match(DELIVERIES_SQL, /project = \{project:String\}/)
  assert.match(DELIVERIES_SQL, /drain IN \{drains:Array\(String\)\}/)
  for (const col of ['records', 'bytes', 'delivered', 'failed']) assert.match(DELIVERIES_SQL, new RegExp(`test = 0\\) AS ${col}`), col)
})

test('a drain is failing when its last payload failed, active once one was delivered', () => {
  const row = { drain: 'drn_0123456789abcdef', records: '120', bytes: '4096', delivered: '3', failed: '0', hour_delivered: '3', hour_failed: '0', dropped: '0', last_ms: '1798000000000', last_ok: 1, last_status: 202, last_error: '', delivered_ms: '1798000000000' }
  const ok = deliveriesOf(row)
  assert.deepEqual([ok.records, ok.bytes, ok.lastAt, ok.lastOk, ok.lastDeliveredAt], [120, 4096, 1_798_000_000_000, true, 1_798_000_000_000])
  assert.equal(stateOf({ paused: false }, ok), 'active')
  assert.equal(stateOf({ paused: true }, ok), 'paused')
  assert.equal(stateOf({ paused: false }, null), 'waiting')
  const failing = deliveriesOf({ ...row, failed: '2', last_ok: 0, last_status: 0, last_error: 'timed out after 15 s' })
  assert.equal(stateOf({ paused: false }, failing), 'failing')
  assert.equal(failureWords(failing), 'Timed out after 15 s.')
  assert.equal(failureWords({ lastStatus: 401, lastError: '' }), 'The endpoint answered 401.')
  const never = deliveriesOf({ ...row, delivered: '0', failed: '0', last_ms: '0', delivered_ms: '0' })
  assert.equal(never.lastAt, null)
  assert.equal(stateOf({ paused: false }, never), 'waiting')
  assert.equal(testWords({ pending: false, ok: true, status: 200, ms: 212 }), 'Delivered: the endpoint answered 200 in 212 ms.')
  assert.equal(testWords({ pending: false, ok: false, status: 403 }), 'Not delivered: the endpoint answered 403.')
})

test('the sources offered are those the routers send (forkrail crates/router/src/drains.rs Source)', () => {
  assert.deepEqual(SOURCES.map((s) => s.value).sort(), ['build', 'external', 'firewall', 'lambda', 'redirect', 'static'])
  assert.throws(() => checkDrainsOp({ ...CREATE, sources: ['edge'] }), /lambda/)
})

test('a developer may look at drains, not change them', async () => {
  const none = async () => null
  assert.equal(await developerRefusal({ action: 'drains', op: 'list', project: 'shop' }, none), null)
  assert.equal(await developerRefusal({ action: 'drains', op: 'tested', project: 'shop', id: 'drn_0123456789abcdef', test: '0123456789abcdef' }, none), null)
  for (const op of [checkDrainsOp(CREATE), { op: 'test', project: 'shop', id: 'drn_0123456789abcdef' }, { op: 'delete', project: 'shop', id: 'drn_0123456789abcdef' }, { op: 'update', project: 'shop', id: 'drn_0123456789abcdef', paused: true }])
    assert.match((await developerRefusal({ action: 'drains', ...op } as never, none))!, /member/, op.op)
})

test('Settings lists a project’s drains, and sample data takes every op', async () => {
  const settings = read('src/routes/_app.projects.$project.settings.tsx')
  assert.match(settings, /\{ label: 'Drains', section: 'drains' \}/)
  assert.match(settings, /section === 'drains' && <DrainsCard project=\{project\} \/>/)
  // With sample data, a drain is added, tested, paused and deleted, and its secret is in the answer once.
  const made = (await run(CREATE as never, 'mara')) as { ok: true; result: { drain: { id: string; test: { id: string } | null; headers: string[] }; secret: string } }
  assert.ok(made.ok && made.result.secret.length >= 16)
  assert.deepEqual(made.result.drain.headers, ['DD-API-KEY'], 'only the header’s name comes back')
  assert.equal(JSON.stringify(made.result.drain).includes('"k"'), false)
  const listed = (await run({ op: 'list', project: 'shop' }, 'mara')) as { ok: true; result: { drains: { id: string }[] } }
  assert.ok(listed.result.drains.some((d) => d.id === made.result.drain.id))
  assert.deepEqual(await run({ op: 'tested', project: 'shop', id: made.result.drain.id, test: made.result.drain.test!.id }, 'mara'), { ok: true, result: { pending: true } })
  assert.equal(((await run({ op: 'delete', project: 'shop', id: made.result.drain.id }, 'mara')) as { ok: boolean }).ok, true)
})
