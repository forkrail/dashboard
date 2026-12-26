// node --experimental-strip-types --no-warnings --test test/drop.test.ts
//
// A folder or zip dropped on the New project page (src/lib/drop.ts): what goes is what a git
// clone would hold, without dependencies, build output or .env files, whose values become env
// vars; unsafe paths never go; the zip made again holds exactly the files kept.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { strToU8, unzipSync, zipSync } from 'fflate'

import { type Listed, cleanPath, fromFileList, fromZip, isEnvFile, pageAddress, parseEnv, prepare, withHome, zipFiles } from '../src/lib/drop.ts'

const files = (tree: Record<string, string>): Listed[] =>
  Object.entries(tree).map(([path, text]) => ({ path, size: text.length, read: async () => strToU8(text) }))

test('the upload leaves out what the build makes or installs, and follows .gitignore', async () => {
  const p = await prepare(
    'shop',
    files({
      'package.json': '{"dependencies":{"next":"16.5.1"}}',
      'app/page.tsx': 'export default 1',
      'node_modules/next/index.js': 'x'.repeat(100),
      'node_modules/.bin/next': 'x',
      '.git/HEAD': 'ref',
      '.next/cache/a': 'c',
      '.gitignore': 'coverage/\n*.log\n!keep.log\n',
      'coverage/lcov.info': 'l',
      'debug.log': 'd',
      'keep.log': 'k',
      'packages/ui/.gitignore': 'dist\n',
      'packages/ui/dist/out.js': 'o',
      'packages/ui/src/a.ts': 'a',
      '.DS_Store': 'junk',
    }),
  )
  assert.equal(p.name, 'shop')
  assert.equal(p.kind, 'Next.js')
  assert.equal(p.problem, null)
  assert.deepEqual(
    p.files.map((f) => f.path),
    ['.gitignore', 'app/page.tsx', 'keep.log', 'package.json', 'packages/ui/.gitignore', 'packages/ui/src/a.ts'],
  )
  const by = Object.fromEntries(p.skipped.map((s) => [s.reason, s]))
  assert.equal(by.dependencies.files, 2)
  assert.deepEqual(by.dependencies.folders, ['node_modules'])
  assert.equal(by.git.files, 1)
  assert.equal(by.build.files, 1)
  assert.equal(by.ignored.files, 3)
  assert.equal(by.junk.files, 1)
})

test('.env files never go; their values are offered as env vars, later files winning', async () => {
  const p = await prepare(
    'api',
    files({
      'server.mjs': 'x',
      '.env': 'A=1\nB="two words"\n# comment\nexport C=3 # inline\nPATH=/bin\nFORKRAIL_X=1\nFORKRAIL_CODE_CACHE=0\nEMPTY=\n',
      '.env.local': "B='local'\nD=\"line\\nbreak\"\n",
      '.env.development': 'A=dev',
      '.env.example': 'A=',
      'web/.env': 'NESTED=1',
    }),
  )
  assert.deepEqual(p.files.map((f) => f.path).sort(), ['.env.example', 'server.mjs'])
  assert.deepEqual(p.env.files, ['.env', '.env.local'])
  assert.deepEqual(p.env.values, { A: '1', B: 'local', C: '3', D: 'line\nbreak', FORKRAIL_CODE_CACHE: '0' })
  assert.deepEqual(p.env.left.sort(), ['EMPTY', 'FORKRAIL_X', 'PATH'])
  assert.equal(p.skipped.find((s) => s.reason === 'env')!.files, 4)
})

test('a zip of a folder is unwrapped, and unsafe paths are dropped', async () => {
  const p = await prepare(
    'download',
    files({ 'site-main/index.html': '<h1>', 'site-main/css/a.css': 'a', '__MACOSX/site-main/._index.html': 'x', '../evil.sh': 'rm', '/etc/passwd': 'x', 'C:/x': 'x' }),
    [],
    true,
  )
  assert.equal(p.name, 'site-main')
  assert.equal(p.kind, 'Static site')
  assert.deepEqual(p.files.map((f) => f.path), ['css/a.css', 'index.html'])
  assert.equal(p.skipped.find((s) => s.reason === 'unsafe')!.files, 3)
})

test('a dropped folder is not unwrapped, so a project with only src/ keeps its paths', async () => {
  const p = await prepare('app', files({ 'src/index.html': 'x' }), ['node_modules'])
  assert.deepEqual(p.files.map((f) => f.path), ['src/index.html'])
  assert.deepEqual(p.skipped.find((s) => s.reason === 'dependencies')!.folders, ['node_modules'])
})

test('a static site without an index.html offers its pages for /, and the one chosen is copied there', async () => {
  const paths = (list: Listed[]) => list.map((f) => f.path)
  // One page by itself, as a phone's picker gives it: named after the page, without its ending.
  const alone = fromFileList([new File(['<h1>play'], 'GEMINI_mmv2.html')])
  const game = await prepare(alone.name, alone.listed, [], true)
  assert.equal(game.name, 'GEMINI_mmv2')
  assert.equal(game.kind, 'Static site')
  assert.deepEqual(game.pages, ['GEMINI_mmv2.html'])
  const { blob } = await zipFiles(withHome(game.files, 'GEMINI_mmv2.html'), () => {})
  const back = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  assert.deepEqual(Object.keys(back).sort(), ['GEMINI_mmv2.html', 'index.html'])
  assert.deepEqual(back['index.html'], back['GEMINI_mmv2.html'])

  // Several: only those at the top, where their links still work from /, and never the 404 page.
  const site = await prepare('site', files({ 'Index.html': 'i', 'about.htm': 'a', '404.html': 'n', 'blog/post.html': 'p', 'style.css': 's' }))
  assert.deepEqual(site.pages, ['Index.html', 'about.htm'])
  assert.deepEqual(paths(withHome(site.files, 'about.htm')), ['404.html', 'Index.html', 'about.htm', 'blog/post.html', 'index.html', 'style.css'])
  assert.deepEqual(paths(withHome(site.files, ' none')), paths(site.files))

  // A public/ folder is what's served.
  const pub = await prepare('pub', files({ 'notes.html': 'n', 'public/home.html': 'h', 'public/a.css': 'a' }))
  assert.deepEqual(pub.pages, ['public/home.html'])
  assert.equal(pageAddress(pub.files, 'public/home.html'), '/home.html')
  assert.ok(paths(withHome(pub.files, 'public/home.html')).includes('public/index.html'))
})

test('no home page is asked for when / has one, or when something else may answer it', async () => {
  const pages = async (tree: Record<string, string>) => (await prepare('x', files(tree))).pages
  assert.deepEqual(await pages({ 'index.html': 'i', 'about.html': 'a' }), [])
  assert.deepEqual(await pages({ 'docs/about.html': 'a' }), [])
  for (const other of ['package.json', 'requirements.txt', 'main.py', 'server.mjs', '_config.yml', 'config.toml', 'vercel.json', 'api/hello.js']) {
    assert.deepEqual(await pages({ 'about.html': 'a', [other]: '{}' }), [], other)
  }
  // A page's own scripts and settings don't stop it.
  assert.deepEqual(await pages({ 'about.html': 'a', 'main.js': 'm', 'netlify.toml': '' }), ['about.html'])
})

test('nothing left, or too much, is said so', async () => {
  assert.match((await prepare('x', files({ 'node_modules/a.js': 'a' }))).problem!, /Nothing is left/)
  const big: Listed[] = [{ path: 'video.bin', size: 2 * 2 ** 30, read: async () => new Uint8Array() }]
  assert.match((await prepare('x', big)).problem!, /at most 1 GB/)
})

test('paths and names', () => {
  assert.equal(cleanPath('./a\\b.txt'), 'a/b.txt')
  assert.equal(cleanPath('dir/'), 'dir')
  assert.equal(cleanPath('a/../b'), null)
  assert.equal(cleanPath('a//b'), null)
  assert.equal(cleanPath('\u0001x'), null)
  assert.ok(isEnvFile('.env') && isEnvFile('.env.production.local') && isEnvFile('.ENV.local'))
  assert.ok(!isEnvFile('.env.example') && !isEnvFile('.envrc') && !isEnvFile('env.ts'))
  assert.deepEqual(parseEnv('\uFEFFX = spaced \r\nY=a=b\n'), { X: 'spaced', Y: 'a=b' })
})

test('a zip is read without inflating what is skipped, and zipped again with exactly the files kept', async () => {
  const source = zipSync({
    'app/package.json': strToU8('{"dependencies":{"vite":"7"}}'),
    'app/index.html': strToU8('<div id=app>'),
    'app/node_modules/vite/big.js': strToU8('v'.repeat(10_000)),
    'app/.env': strToU8('KEY=secret'),
    'app/logo.png': new Uint8Array([137, 80, 78, 71]),
  })
  const file = new File([source], 'app.zip')
  const { name, listed } = await fromZip(file)
  assert.equal(name, 'app')
  const p = await prepare(name, listed, [], true)
  assert.equal(p.kind, 'Vite')
  assert.deepEqual(p.env.values, { KEY: 'secret' })
  const steps: number[] = []
  const { blob, sha256 } = await zipFiles(p.files, (n) => steps.push(n))
  assert.match(sha256, /^[0-9a-f]{64}$/)
  const back = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  assert.deepEqual(Object.keys(back).sort(), ['index.html', 'logo.png', 'package.json'])
  assert.deepEqual([...back['logo.png']], [137, 80, 78, 71])
  assert.equal(steps.at(-1), 3)
  // The same files make the same zip.
  assert.equal((await zipFiles(p.files, () => {})).sha256, sha256)
})

test('a file that is not a zip is refused plainly', async () => {
  await assert.rejects(fromZip(new File([strToU8('not a zip')], 'x.zip')), /isn't a zip/)
})
