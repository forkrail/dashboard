// node --experimental-strip-types --no-warnings --test test/fix-prompt.test.ts
//
// "Fix with AI" (src/lib/fix-prompt.ts): the prompt a failed deployment hands an AI agent carries
// the error and the log's last lines, never a secret the log still holds, and fits the links it
// is opened with.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { OPEN_IN, fixPrompt, hiddenLines, hideSecrets, openLink, type OpenIn } from '../src/lib/fix-prompt.ts'

test('secrets by their shape are hidden', () => {
  const secrets = [
    // Made up, every one, and each split in two: a sample written whole looks like a leaked key to
    // GitHub's secret scanning, and to the scan before the source is published.
    'AKIA' + 'IOSFODNN7EXAMPLE',
    'ghp_' + '0123456789abcdefghijABCDEFGHIJ012345',
    'ghs_' + '0123456789abcdefghijABCDEFGHIJ012345',
    'github_pat_' + '11ABCDEFG0123456789_abcdefghijklmnop',
    'glpat-' + 'abcdefghij0123456789',
    'xoxb-' + '1234567890-abcdefghij',
    'sk-ant-' + 'api03-abcdefghijklmnopqrstuvwxyz012345',
    'sk-proj-' + 'abcdefghijklmnopqrstuvwxyz012345',
    'sk_live_' + '51Habcdefghij0123456789',
    'rk_test_' + '51Habcdefghij0123456789',
    'whsec_' + 'abcdefghijklmnop0123456789',
    'AIza' + 'SyA-abcdefghijklmnopqrstuvwxyz01234',
    'npm_' + 'abcdefghijklmnopqrstuvwxyz0123456789',
    'SG.' + 'abcdefghijklmnop0123.abcdefghijklmnopqrstuvwxyz0123456789',
    'frk_' + 'abcdefghijklmnop0123456789',
    'frm_' + 'abcdefghijklmnop0123456789',
    'vercel_blob_rw_' + 's0123456789abcdef_ab12cd34' + '0123456789abcdef0123456789abcdef',
    'vercel_blob_client_' + 's0123456789abcdef_' + 'MDEyMzQ1Njc4OWFiY2RlZg==',
    'napi_' + 'abcdefghij0123456789abcdefghij',
    'npg_' + 'aB3dE5fG7hJ9',
    'sbp_' + '0123456789abcdef0123456789abcdef01234567',
    'sb_secret_' + 'abcdefghij0123456789_AbCdEf',
    'eyJhbGciOiJIUzI1NiJ9.' + 'eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
  ]
  for (const s of secrets) {
    const out = hideSecrets(`  got ${s} here`)
    assert.ok(!out.includes(s), s)
    assert.equal(out, '  got [hidden] here', s)
  }
})

test('secrets by where they sit are hidden, with what names them kept', () => {
  assert.equal(hideSecrets('connecting to postgres://app:s3cr3t-pass@db.example.com:5432/app'), 'connecting to postgres://app:[hidden]@db.example.com:5432/app')
  assert.equal(hideSecrets('mongodb+srv://' + 'me:p%40ss@cluster0.mongodb.net'), 'mongodb+srv://' + 'me:[hidden]@cluster0.mongodb.net')
  assert.equal(hideSecrets(`git clone https://x-access-token:${'ghs_' + '0123456789abcdefghijABCDEFGHIJ012345'}@github.com/a/b`), 'git clone https://x-access-token:[hidden]@github.com/a/b')
  assert.equal(hideSecrets('Authorization: Bearer abc123def456ghi789'), 'Authorization: Bearer [hidden]')
  assert.equal(hideSecrets('DB_PASSWORD=hunter22 NODE_ENV=production'), 'DB_PASSWORD=[hidden] NODE_ENV=production')
  assert.equal(hideSecrets('export STRIPE_SECRET="abcd1234"'), 'export STRIPE_SECRET="[hidden]"')
  assert.equal(hideSecrets('GET /cb?token=abcdef123456&page=2'), 'GET /cb?token=[hidden]&page=2')
  assert.equal(hideSecrets('X-Amz-Signature=0123456789abcdef'), 'X-Amz-Signature=[hidden]')
  assert.equal(hideSecrets('CONVEX_DEPLOY_KEY=prod:happy-otter-123|abc'), 'CONVEX_DEPLOY_KEY=[hidden]')
  assert.equal(hideSecrets('{"apiKey": "abcd-1234", "region": "us-east-1"}'), '{"apiKey": "[hidden]", "region": "us-east-1"}')
  assert.equal(hideSecrets("client_secret: 'zzzz9999'"), "client_secret: 'zzzz9999'") // an unquoted name reads like prose: kept
  assert.equal(hideSecrets("{'client_secret': 'zzzz9999'}"), "{'client_secret': '[hidden]'}")
})

test('the other ways a log writes a secret beside its name', () => {
  assert.equal(hideSecrets('cache at redis://:hunter2pass@cache.example.com:6379'), 'cache at redis://:[hidden]@cache.example.com:6379')
  assert.equal(hideSecrets("DB_PASSWORD='hunter22'"), "DB_PASSWORD='[hidden]'")
  assert.equal(hideSecrets('DB_PASSWORD="correct horse battery" NEXT=1'), 'DB_PASSWORD="[hidden]" NEXT=1')
  assert.equal(hideSecrets("SESSION_KEY='a b c d'"), "SESSION_KEY='[hidden]'")
  assert.equal(hideSecrets('API_TOKEN: abcd1234efgh'), 'API_TOKEN: [hidden]')
  assert.equal(hideSecrets('aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'), 'aws_secret_access_key = [hidden]')
  assert.equal(hideSecrets('mysql --password hunter22 -h db'), 'mysql --password [hidden] -h db')
  assert.equal(hideSecrets("curl --api-key 'abcd1234'"), "curl --api-key '[hidden]'")
})

test("ordinary build output isn't touched", () => {
  const plain = [
    "SyntaxError: Unexpected token: 'export'",
    'Error: CONVEX_DEPLOY_KEY is not set',
    'Bearer authentication failed',
    'npm ERR! code ERESOLVE',
    'vite v7.2.2 building for production...',
    'PWD=/vercel/path0',
    'Error: [vite]: Rollup failed to resolve import "$lib/server/stripe" from "src/routes/cart/+page.server.ts"',
    'API_KEY=[API_KEY hidden] DATABASE_URL=[DATABASE_URL hidden]',
    'integrity sha512-abc commit 8f4ac3e https://github.com/acme/app',
    'const token = await getToken2(session)',
    'const secret = process.env.SECRET_2',
    'Error: API_TOKEN: is not set',
    'listening on http://localhost:3000/@app/x and http://10.0.0.1:8080',
  ]
  for (const line of plain) assert.equal(hideSecrets(line), line)
})

test('a private key over several lines is hidden from its first line to its last', () => {
  const lines = ['reading key.pem', 'oops: -----BEGIN RSA PRIVATE KEY-----', 'MIIEowIBAAKCAQEA', 'abcdEFGH', '-----END RSA PRIVATE KEY----- done', 'next line']
  assert.deepEqual(hiddenLines(lines), ['reading key.pem', 'oops: [private key hidden]', null, null, ' done', 'next line'])
  const prompt = fixPrompt({ ...failed, lines: lines.map((text) => ({ text, level: 'info' as const })) })
  assert.match(prompt, /\[private key hidden\]\n done\nnext line\n/)
  assert.ok(!prompt.includes('abcdEFGH'))
  assert.deepEqual(hiddenLines(['k: -----BEGIN PRIVATE KEY-----abc-----END PRIVATE KEY----- ok']), ['k: [private key hidden] ok'])
})

const failed = {
  project: 'listings',
  id: 'a1b2c3d4',
  target: 'preview' as const,
  framework: 'TanStack Start',
  git: { repo: 'acme/listings', branch: 'main', sha: '8f4ac3e' },
  failedStep: 'Building',
  error: 'build: `npm run build` exited with 1',
  envKeys: ['VITE_CONVEX_URL'],
  lines: [
    { text: 'Building', level: 'step' as const },
    { text: '$ npm run build', level: 'muted' as const },
    { text: 'using CONVEX_DEPLOY_KEY=prod:happy-otter-123|eyJ2MiI6ImFiY2RlZmdoaWprbG1ub3AifQ', level: 'info' as const },
    { text: 'Error: no CONVEX_DEPLOY_KEY set', level: 'error' as const },
  ],
}

test('the prompt carries the error, the failing lines and where the app came from', () => {
  const p = fixPrompt(failed)
  assert.match(p, /^My deployment on Forkrail failed\. Find the cause and fix it\./)
  assert.match(p, /Project: listings \(TanStack Start\)/)
  assert.match(p, /Repository: acme\/listings, branch main, commit 8f4ac3e/)
  assert.match(p, /Deployment: a1b2c3d4 \(preview\)/)
  assert.match(p, /Failed at: Building/)
  assert.match(p, /Error: build: `npm run build` exited with 1/)
  assert.match(p, /Build log, last 4 lines \(secrets hidden\):\n```text\n== Building\n\$ npm run build\n/)
  assert.match(p, /Error: no CONVEX_DEPLOY_KEY set\n```/)
  assert.match(p, /names only\): VITE_CONVEX_URL/)
  assert.match(p, /forkrail inspect a1b2c3d4 --logs/)
  assert.ok(!p.includes('happy-otter'), p)
})

test('a long log is cut from the top to fit, keeping the lines nearest the error', () => {
  const lines: { text: string; level: 'info' | 'error' }[] = Array.from({ length: 500 }, (_, i) => ({ text: `line ${i} ${'x'.repeat(60)}`, level: 'info' }))
  lines.push({ text: 'Error: the real cause', level: 'error' as const })
  const p = fixPrompt({ ...failed, lines })
  assert.ok(p.length <= 12_000)
  assert.match(p, /last 120 lines/)
  assert.ok(p.includes('Error: the real cause'))
  assert.ok(!p.includes('line 0 '))
  for (const where of Object.keys(OPEN_IN) as OpenIn[]) {
    const url = openLink(where, { ...failed, lines })
    assert.ok(url.length <= OPEN_IN[where].urlMax, `${where}: ${url.length}`)
    const prompt = decodeURIComponent(url.slice(url.indexOf(where === 'cursor' ? 'text=' : 'q=')).replace(/^\w+=/, ''))
    assert.ok(prompt.length <= OPEN_IN[where].promptMax, `${where}: ${prompt.length}`)
    assert.ok(prompt.includes('Error: the real cause'), where)
    assert.ok(prompt.includes('forkrail inspect a1b2c3d4 --logs'), where)
  }
  // One enormous line (a minified bundle) is clipped, not dropped with everything after it.
  const huge = fixPrompt({ ...failed, lines: [{ text: 'y'.repeat(50_000), level: 'info' }, { text: 'Error: after it', level: 'error' }] })
  assert.ok(huge.includes('Error: after it'))
  assert.ok(huge.length < 2_000)
})

test('a deployment with no log or repository still gets a prompt', () => {
  const p = fixPrompt({ project: 'api', id: 'zz99', target: 'production', error: 'app did not listen within 9 s', lines: [] })
  assert.ok(!p.includes('Repository:'))
  assert.ok(!p.includes('```'))
  assert.match(p, /Error: app did not listen within 9 s/)
  assert.ok(!p.includes('nvironment variables it was built with'))
  assert.ok(!p.includes('no environment variables'), 'unknown is not none')
  assert.match(fixPrompt({ project: 'api', id: 'zz99', target: 'production', error: null, lines: [], envKeys: [] }), /It was built with no environment variables\./)
})

test('links carry the prompt, and the repository for Claude Code', () => {
  assert.equal(OPEN_IN.claudeCode.url('fix it', 'acme/app'), 'claude-cli://open?repo=acme/app&q=fix%20it')
  assert.equal(OPEN_IN.claudeCode.url('fix it', 'not a repo&x=1'), 'claude-cli://open?q=fix%20it')
  assert.equal(OPEN_IN.claude.url('a b\nc'), 'https://claude.ai/new?q=a%20b%0Ac')
  assert.equal(OPEN_IN.chatgpt.url('x&y'), 'https://chatgpt.com/?q=x%26y')
  assert.equal(OPEN_IN.cursor.url('a b'), 'cursor://anysphere.cursor-deeplink/prompt?text=a%20b')
  assert.match(openLink('claudeCode', failed), /^claude-cli:\/\/open\?repo=acme\/listings&q=My%20deployment/)
})
