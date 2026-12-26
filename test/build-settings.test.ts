// node --experimental-strip-types --no-warnings --test test/*.test.ts
//
// Build and Output Settings (src/lib/build-settings.ts): the dashboard holds them to the control
// function's rules (crates/cli/src/build_settings.rs `clean`), sends them under its names, and
// shows each framework's own as the placeholder, as Vercel's import does.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { NO_BUILD_SETTINGS, buildDefaults, buildSettingProblem, buildSettingsRequest, cleanBuildSettings, hasBuildSettings } from '../src/lib/build-settings.ts'

test("a value is refused where the control function would refuse it", () => {
  assert.equal(buildSettingProblem('buildCommand', null), null)
  assert.equal(buildSettingProblem('buildCommand', ''), null)
  assert.equal(buildSettingProblem('buildCommand', 'vite build'), null)
  assert.equal(buildSettingProblem('buildCommand', 'x'.repeat(256)), null)
  assert.match(buildSettingProblem('buildCommand', 'x'.repeat(257))!, /at most 256/)
  assert.match(buildSettingProblem('installCommand', 'npm ci\nrm -rf /')!, /one line/)
  assert.equal(buildSettingProblem('outputDirectory', './dist/'), null)
  assert.equal(buildSettingProblem('outputDirectory', ''), null)
  assert.match(buildSettingProblem('outputDirectory', '../site')!, /inside the project/)
  assert.match(buildSettingProblem('outputDirectory', '/etc')!, /inside the project/)
})

test('settings go to the control function under its names, null for the framework’s own', () => {
  assert.equal(hasBuildSettings(NO_BUILD_SETTINGS), false)
  const s = { buildCommand: '  vite build ', outputDirectory: null, installCommand: '' }
  assert.equal(hasBuildSettings(s), true)
  assert.deepEqual(cleanBuildSettings(s), { buildCommand: 'vite build', outputDirectory: null, installCommand: '' })
  assert.deepEqual(buildSettingsRequest(s), { build_command: 'vite build', output_directory: null, install_command: '' })
})

test('each preset shows its own build as Vercel does', () => {
  // TanStack Start: `npm run build` or `vite build`, and an override starts from `vite build`.
  const start = buildDefaults('tanstack-start')
  assert.equal(start.build, 'npm run build or vite build')
  assert.equal(start.own.build, 'vite build')
  assert.equal(buildDefaults('vite').output, 'dist')
  assert.equal(buildDefaults('create-react-app').output, 'build')
  assert.equal(buildDefaults('nextjs').own.output, '.next')
  assert.equal(buildDefaults('hugo').build, 'hugo --gc')
  assert.equal(buildDefaults('fastapi').build, 'None')
  // Found at build: the general words.
  assert.match(buildDefaults('auto').build, /npm run build/)
  assert.match(buildDefaults('auto').install, /by the lockfile/)
})

test("a failed build's missing deploy key is named, and nothing else is", async () => {
  const { missingValues } = await import('../src/lib/build-hints.ts')
  // TanStack Start + Convex: the `build` script deploys Convex first.
  const convex = [
    'Running "npm run build"',
    '> node scripts/convex-deploy.mjs && node scripts/generate-sitemap.mjs && vite build',
    '✖ Vercel build environment detected but no Convex deployment configuration found.',
    'Set one of:',
    '  • CONVEX_DEPLOY_KEY for Convex Cloud deployments',
    '  • CONVEX_SELF_HOSTED_URL and CONVEX_SELF_HOSTED_ADMIN_KEY for self-hosted Convex deployments',
    'Error: Command "npm run build" exited with 1',
  ]
  assert.deepEqual(missingValues(convex), ['CONVEX_DEPLOY_KEY', 'CONVEX_SELF_HOSTED_URL', 'CONVEX_SELF_HOSTED_ADMIN_KEY'])
  assert.deepEqual(missingValues(['Error: DATABASE_URL environment variable is not set']), ['DATABASE_URL'])
  // A failure that names a key without saying it's missing, or names only the platform's own, says nothing.
  assert.deepEqual(missingValues(['TypeError: x is not a function', 'reading NEXT_PUBLIC_API_URL']), [])
  assert.deepEqual(missingValues(['VERCEL_URL is missing']), [])
})
