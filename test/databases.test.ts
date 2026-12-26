// npm test
//
// Databases: what a request may ask (src/lib/databases.ts), who may change one or read its
// connection string (server/roles.ts and the sample, as crates/control `allowed`), where one is
// made, and the env var names a connection writes.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DB_LOOKS, PARTNERS, PUBLIC_PREFIXES, checkDbOp, envNames, partnerPlaces } from '../src/lib/databases.ts'
import { developerRefusal } from '../src/server/roles.ts'
import { run as sample } from '../src/server/databases-sample.ts'

const ID = 'd7k2m9q4w1x8c3v5'
const KEY = 'napi_0123456789abcdefghij'

test('requests are checked before they go to the control function', () => {
  assert.deepEqual(checkDbOp({ op: 'list', extra: 1 }), { op: 'list' })
  assert.deepEqual(checkDbOp({ op: 'create', kind: 'postgres', partner: 'neon', name: 'shop-db', region: 'us-east-1' }), { op: 'create', kind: 'postgres', partner: 'neon', name: 'shop-db', region: 'us-east-1' })
  assert.deepEqual(checkDbOp({ op: 'create', kind: 'redis', partner: 'url', name: 'cache', url: 'rediss://default:pw@host:6379', region: 'us-east-1' }), { op: 'create', kind: 'redis', partner: 'url', name: 'cache', url: 'rediss://default:pw@host:6379' })
  assert.throws(() => checkDbOp({ op: 'create', kind: 'redis', partner: 'neon', name: 'x', region: 'us-east-1' }), /partner/, 'Neon runs no Redis')
  assert.throws(() => checkDbOp({ op: 'create', kind: 'postgres', partner: 'forkrail', name: 'x', region: 'us-east-1' }), /partner/, 'Forkrail makes none itself')
  assert.throws(() => checkDbOp({ op: 'create', kind: 'mysql', partner: 'url', name: 'x' }), /kind/)
  assert.throws(() => checkDbOp({ op: 'create', kind: 'postgres', partner: 'neon', name: 'x', region: 'eu-west-9' }), /region/)
  assert.throws(() => checkDbOp({ op: 'create', kind: 'postgres', partner: 'neon', name: 'x', region: 7 }), /region/)
  assert.throws(() => checkDbOp({ op: 'create', kind: 'postgres', partner: 'url', name: 'x', url: 'mysql://a@b/c' }), /connection string/)
  assert.throws(() => checkDbOp({ op: 'get', id: '../x' }), /database id/)
  assert.deepEqual(checkDbOp({ op: 'delete', id: ID }), { op: 'delete', id: ID, partner: false })
  assert.deepEqual(checkDbOp({ op: 'delete', id: ID, partner: true }), { op: 'delete', id: ID, partner: true })
  assert.deepEqual(checkDbOp({ op: 'connect', id: ID, project: 'shop', prefix: '' }), { op: 'connect', id: ID, project: 'shop' })
  assert.throws(() => checkDbOp({ op: 'connect', id: ID, project: 'shop', prefix: 'lower' }), /prefix/)
  // Never a prefix that would put the password in the browser's code.
  for (const prefix of ['NEXT_PUBLIC', 'VITE', 'VITE_DB', 'PUBLIC', 'REACT_APP_X', 'VUE_APP', 'GATSBY', 'SANITY_STUDIO']) assert.throws(() => checkDbOp({ op: 'connect', id: ID, project: 'shop', prefix }), /prefix/, prefix)
  assert.deepEqual(checkDbOp({ op: 'connect', id: ID, project: 'shop', prefix: 'VITEDB' }), { op: 'connect', id: ID, project: 'shop', prefix: 'VITEDB' })
  // Linking: a key always; Upstash's with its email; an organization only when asked.
  assert.deepEqual(checkDbOp({ op: 'link', partner: 'neon', key: KEY }), { op: 'link', partner: 'neon', key: KEY })
  assert.deepEqual(checkDbOp({ op: 'link', partner: 'supabase', key: 'sbp_0123456789abcdef0123', org: ' acme ' }), { op: 'link', partner: 'supabase', key: 'sbp_0123456789abcdef0123', org: 'acme' })
  assert.throws(() => checkDbOp({ op: 'link', partner: 'upstash', key: KEY }), /email/)
  assert.deepEqual(checkDbOp({ op: 'link', partner: 'upstash', key: KEY, email: 'ops@acme.dev', org: 'x' }), { op: 'link', partner: 'upstash', key: KEY, email: 'ops@acme.dev' })
  assert.throws(() => checkDbOp({ op: 'link', partner: 'url', key: KEY }), /partner/)
  assert.throws(() => checkDbOp({ op: 'link', partner: 'neon', key: 'short' }), /API key/)
  assert.throws(() => checkDbOp({ op: 'link', partner: 'neon', key: 'has a space in it, so no' }), /API key/)
})

test('Prisma Postgres makes Postgres, Turso makes SQLite, and Turso names have no _', () => {
  const make = (o: Record<string, unknown>) => checkDbOp({ op: 'create', name: 'app-db', region: 'us-west-1', ...o })
  assert.deepEqual(make({ kind: 'postgres', partner: 'prisma' }), { op: 'create', kind: 'postgres', partner: 'prisma', name: 'app-db', region: 'us-west-1' })
  assert.deepEqual(make({ kind: 'sqlite', partner: 'turso' }), { op: 'create', kind: 'sqlite', partner: 'turso', name: 'app-db', region: 'us-west-1' })
  assert.throws(() => make({ kind: 'postgres', partner: 'turso' }), /partner/)
  assert.throws(() => make({ kind: 'sqlite', partner: 'url', url: 'libsql://x.turso.io' }), /partner/, 'another provider adds Postgres or Redis only')
  assert.throws(() => make({ kind: 'sqlite', partner: 'turso', name: 'app_db' }), /Turso/)
  assert.equal((make({ kind: 'postgres', partner: 'prisma', setup: { auth: true } }) as { setup?: unknown }).setup, undefined, 'Neon’s Auth is dropped for Prisma')
  // A Turso token is a long JWT; a Prisma service token too.
  const jwt = `eyJhbGciOiJFZERTQSJ9.${'a'.repeat(900)}.sig_-`
  assert.deepEqual(checkDbOp({ op: 'link', partner: 'turso', key: jwt, org: 'acme' }), { op: 'link', partner: 'turso', key: jwt, org: 'acme' })
  assert.deepEqual(checkDbOp({ op: 'link', partner: 'prisma', key: jwt }), { op: 'link', partner: 'prisma', key: jwt })
  assert.deepEqual(envNames('postgres', 'prisma'), ['DATABASE_URL', 'POSTGRES_URL', 'PRISMA_DATABASE_URL', 'DATABASE_URL_POOLED'])
  assert.deepEqual(envNames('sqlite', 'turso', 'LOGS'), ['LOGS_TURSO_DATABASE_URL', 'LOGS_TURSO_AUTH_TOKEN'])
})

test("each provider takes its own setup choices, and none of another's", () => {
  const make = (partner: string, setup: unknown, kind = partner === 'upstash' ? 'redis' : 'postgres') => checkDbOp({ op: 'create', kind, partner, name: 'x', region: 'us-east-1', setup })
  assert.deepEqual((make('neon', { auth: false }) as { setup?: unknown }).setup, { auth: false })
  assert.deepEqual((make('supabase', { public_prefix: 'VITE_' }) as { setup?: unknown }).setup, { public_prefix: 'VITE_' })
  assert.deepEqual((make('upstash', { plan: 'payg', read_regions: ['eu-central-1', 'ap-northeast-1'], eviction: true }) as { setup?: unknown }).setup, {
    plan: 'payg',
    read_regions: ['eu-central-1', 'ap-northeast-1'],
    eviction: true,
  })
  // Another provider's choice is dropped, not sent: Neon's Auth means nothing to Upstash.
  assert.equal((make('upstash', { auth: true }) as { setup?: unknown }).setup, undefined)
  assert.equal((make('neon', { plan: 'payg', public_prefix: 'VITE_' }) as { setup?: unknown }).setup, undefined)
  assert.throws(() => make('supabase', { public_prefix: 'SECRET_' }), /public_prefix/)
  assert.throws(() => make('upstash', { plan: 'gold' }), /plan/)
  assert.throws(() => make('upstash', { read_regions: ['us-east-1'] }), /read_regions/, 'the region it is made in is no read region')
  assert.throws(() => make('upstash', { read_regions: ['eu-west-1', 'eu-west-1'] }), /read_regions/)
  assert.throws(() => make('upstash', { read_regions: ['mars-1'] }), /read_regions/)
  assert.ok(PUBLIC_PREFIXES.some(([p]) => p === 'NEXT_PUBLIC_'))
})

test('a database is made in any region functions run in, by either name, or the install\'s own', () => {
  const make = (region?: unknown) => checkDbOp({ op: 'create', kind: 'postgres', partner: 'neon', name: 'x', ...(region === undefined ? {} : { region }) })
  assert.deepEqual(make(), { op: 'create', kind: 'postgres', partner: 'neon', name: 'x' }, 'none: the control function makes it nearest the install')
  assert.deepEqual(make(''), { op: 'create', kind: 'postgres', partner: 'neon', name: 'x' })
  assert.equal((make('eu-central-1') as { region?: string }).region, 'eu-central-1')
  assert.equal((make('FRA1') as { region?: string }).region, 'eu-central-1', "Vercel's names too")
  assert.equal((make('af-south-1') as { region?: string }).region, 'af-south-1')
  // Upstash's read regions are checked against the region asked, when one is.
  assert.throws(() => checkDbOp({ op: 'create', kind: 'redis', partner: 'upstash', name: 'x', region: 'eu-west-1', setup: { read_regions: ['eu-west-1'] } }), /read_regions/)
  assert.deepEqual((checkDbOp({ op: 'create', kind: 'redis', partner: 'upstash', name: 'x', setup: { read_regions: ['af-south-1'] } }) as { setup?: unknown }).setup, { read_regions: ['af-south-1'] })
  // The places offered: the provider's, each once, the one nearest the install first.
  const list = { home: 'eu-west-3', places: { neon: { 'eu-west-3': 'eu-west-2', 'eu-west-2': 'eu-west-2', 'us-east-1': 'us-east-1', 'us-east-2': 'us-east-2' } } }
  assert.deepEqual(partnerPlaces(list, 'neon'), ['eu-west-2', 'us-east-1', 'us-east-2'])
  assert.deepEqual(partnerPlaces({}, 'neon'), [], 'an older control function: none known')
})

test('a project connects in the environments picked: all three when none are named', () => {
  assert.deepEqual(checkDbOp({ op: 'connect', id: ID, project: 'shop', targets: ['preview', 'production', 'preview'] }), { op: 'connect', id: ID, project: 'shop', targets: ['production', 'preview'] })
  assert.deepEqual(checkDbOp({ op: 'connect', id: ID, project: 'shop', targets: ['development', 'preview', 'production'] }), { op: 'connect', id: ID, project: 'shop' })
  assert.throws(() => checkDbOp({ op: 'connect', id: ID, project: 'shop', targets: [] }), /targets/)
  assert.throws(() => checkDbOp({ op: 'connect', id: ID, project: 'shop', targets: ['staging'] }), /targets/)
})

test('every partner links by a key made in its own settings: none signs in, none is Forkrail', () => {
  assert.deepEqual(Object.keys(PARTNERS).sort(), ['neon', 'prisma', 'supabase', 'turso', 'upstash', 'url'])
  for (const p of ['neon', 'supabase', 'prisma', 'upstash', 'turso'] as const) {
    assert.equal(PARTNERS[p].how, 'key', p)
    assert.match(PARTNERS[p].keyUrl ?? '', /^https:\/\//, p)
  }
})

test('a developer looks, a member changes, links and reads a connection string', async () => {
  const target = async () => null
  for (const op of DB_LOOKS) assert.equal(await developerRefusal({ action: 'databases', op, id: ID } as never, target), null, op)
  for (const op of ['create', 'rename', 'delete', 'connect', 'disconnect', 'secret', 'link', 'unlink'] as const) {
    assert.match((await developerRefusal({ action: 'databases', op, id: ID } as never, target)) ?? '', /member's to change/, op)
  }
})

test('with sample data too, a change, a link or a connection string is a member\'s', async () => {
  for (const role of ['viewer', 'developer', undefined]) {
    for (const op of [{ op: 'secret', id: ID }, { op: 'link', partner: 'neon', key: KEY }, { op: 'delete', id: ID, partner: true }] as const) {
      const r = await sample(op, 'dee', role)
      assert.equal(r.ok, false, `${role} ${op.op}`)
    }
    assert.equal((await sample({ op: 'list' }, 'dee', role)).ok, true)
  }
  const listed = await sample({ op: 'list' }, 'dee', 'member')
  assert.ok(listed.ok && (listed.result as { home?: string }).home, 'the list says where the install is')
  assert.ok(listed.ok && !JSON.stringify(listed.result).includes('npg_sample0nly'), 'a list never carries a connection string')
  const secret = await sample({ op: 'secret', id: ID }, 'dee', 'member')
  assert.ok(secret.ok)
})

test("a connection writes the names Vercel's integrations write, a prefix after NEXT_PUBLIC_", () => {
  assert.deepEqual(envNames('postgres', 'url'), ['DATABASE_URL'])
  assert.deepEqual(envNames('redis', 'url', 'CACHE'), ['CACHE_REDIS_URL'])
  assert.ok(envNames('postgres', 'neon').includes('DATABASE_URL_UNPOOLED'))
  assert.ok(envNames('redis', 'upstash').includes('KV_REST_API_TOKEN'))
  const supabase = envNames('postgres', 'supabase', 'MAIN')
  assert.ok(supabase.includes('NEXT_PUBLIC_MAIN_SUPABASE_URL'))
  assert.ok(supabase.includes('MAIN_POSTGRES_URL'))
  assert.ok(!supabase.some((n) => n.includes('JWT')), 'the JWT secret is never written')
  // What was chosen when it was made: Neon's Auth adds its URL; Supabase's framework changes the browser's names.
  assert.ok(envNames('postgres', 'neon', null, { auth: true }).includes('NEON_AUTH_BASE_URL'))
  assert.ok(!envNames('postgres', 'neon', null, { auth: false }).includes('NEON_AUTH_BASE_URL'))
  const vite = envNames('postgres', 'supabase', 'MAIN', { publicPrefix: 'VITE_' })
  assert.ok(vite.includes('VITE_MAIN_SUPABASE_URL'))
  assert.ok(!vite.some((n) => n.startsWith('NEXT_PUBLIC_')))
  assert.ok(envNames('postgres', 'supabase', 'MAIN', { publicPrefix: 'PUBLIC_' }).includes('PUBLIC_MAIN_SUPABASE_URL'))
})
