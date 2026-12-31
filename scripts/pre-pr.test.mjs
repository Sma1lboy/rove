import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  aiAttribution,
  bunSupportsParallel,
  missingChangeset,
  packageTestCommand,
  packagesToTest,
  sdkNeedsBuild,
  stripSdkBuildPrefix,
  touchedAreas,
  untaggedChangesets,
} from './pre-pr.mjs'
import { ALWAYS, badBranchName, badCommitSubjects, jobsFor, prBodyWords, unjustifiedBumps } from './pre-pr-checks.mjs'
import { deadRefs, hobbles } from './agent-text-gate.mjs'
import { addWebWalks, createPool } from './pre-pr-suites.mjs'
import { pickDistro, toWslPath, wslScript } from './pre-pr-wsl.mjs'

const manifests = {
  rove: { name: '@sma1lboy/rove', scripts: { test: 'vitest' } },
  'rove-harness': { name: 'rove-harness', scripts: { test: 'vitest run' } },
  'rove-web': { name: 'rove-web', scripts: { test: 'bun test test' } },
  'rove-landing': { name: '@sma1lboy/rove-landing', scripts: { test: 'node --test' } },
  'rove-daemon': { name: '@sma1lboy/rove-daemon', scripts: {} },
}

const always = ['@sma1lboy/rove-client', 'rove-bridge', 'rove-harness', 'rove-lark', 'rove-web', 'rove-weixin']

test('touched packages with a test script join the always-run ones; dedicated suites are not doubled', () => {
  const files = ['packages/rove-landing/src/app.ts', 'packages/rove/src/x.ts', 'packages/rove-harness/src/y.ts', 'packages/rove-daemon/src/z.ts', 'docs/README.md']
  assert.deepEqual(packagesToTest(files, manifests), ['@sma1lboy/rove-landing', ...always].sort())
})

test('a docs-only diff runs only the always-run package tests, rove-web and rove-harness included', () => {
  assert.deepEqual(packagesToTest(['docs/agents/dev-loop.md'], manifests), always)
})

test('a diff touching only a file a package reads from outside its directory runs that package', () => {
  assert.deepEqual(packagesToTest(['docs/examples/themes/a.json'], manifests), ['@sma1lboy/rove-landing', ...always].sort())
})

test('test:packages names every workspace with tests except rove and rove-desktop (needs node:sqlite, not in CI\'s Bun), and ALWAYS is a subset', () => {
  const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'))
  const withTests = readdirSync(new URL('../packages', import.meta.url))
    .filter((dir) => existsSync(new URL(`../packages/${dir}/package.json`, import.meta.url)))
    .map((dir) => read(`packages/${dir}/package.json`))
    .filter((pkg) => pkg.scripts?.test && !['@sma1lboy/rove', '@sma1lboy/rove-desktop'].includes(pkg.name))
    .map((pkg) => pkg.name)
  const listed = [...read('package.json').scripts['test:packages'].matchAll(/--filter (\S+)/g)].map((m) => m[1])
  assert.deepEqual(listed.sort(), withTests.sort())
  assert.deepEqual(ALWAYS.filter((name) => !listed.includes(name)), [])
})

test('path-filtered suites follow their workflow paths', () => {
  assert.equal(touchedAreas(['packages/rove-ui/registry.json']).uiDocs, true)
  assert.deepEqual(touchedAreas(['docs/HARNESS.md']), { docs: true, uiDocs: false, ios: false, modWindows: false })
  assert.deepEqual(touchedAreas(['packages/rove-ios/App.swift', 'packages/rove-daemon/src/mods/mod-host.ts']), { docs: false, uiDocs: false, ios: true, modWindows: true })
  assert.deepEqual(touchedAreas(['packages/rove-daemon/src/client/other.ts']), { docs: false, uiDocs: false, ios: false, modWindows: false })
})

test('published-package source needs an added changeset', () => {
  assert.equal(missingChangeset(['packages/rove-daemon/src/a.ts'], []), true)
  assert.equal(missingChangeset(['packages/rove/src/a.ts'], ['.changeset/README.md']), true)
  assert.equal(missingChangeset(['vendor/opentui'], []), true)
  assert.equal(missingChangeset(['vendor/relay-kit'], []), true)
  assert.equal(missingChangeset(['vendor/opentui', '.changeset/x.md'], ['.changeset/x.md']), false)
  assert.equal(missingChangeset(['packages/rove/src/a.ts', '.changeset/x.md'], ['.changeset/x.md']), false)
  assert.equal(missingChangeset(['packages/rove/test/a.test.ts', 'packages/rove-web/src/a.ts'], []), false)
})

test('Windows hands the POSIX suites to a real WSL distro, never Docker Desktop', () => {
  const list = Buffer.from('docker-desktop\r\nUbuntu-24.04\r\n', 'utf16le').toString('utf16le')
  assert.equal(pickDistro(list), 'Ubuntu-24.04')
  assert.equal(pickDistro('docker-desktop\r\n'), null)
  assert.equal(pickDistro(list, 'Debian'), 'Debian')
  assert.equal(toWslPath('C:\\Users\\me\\rove\\.git'), '/mnt/c/Users/me/rove/.git')
  assert.equal(toWslPath('D:/work/'), '/mnt/d/work')
})

test('the WSL script survives wsl.exe argv re-quoting', () => {
  const script = wslScript({ name: 'wt', gitDir: 'C:/r/.git', ref: 'refs/pre-pr/wt', touchedFile: 'C:\\T\\touched.txt', jobs: 4 })
  assert.ok(!script.includes('"') && !script.includes('\n'))
  assert.match(script, /--touched-file \/mnt\/c\/T\/touched\.txt --jobs 4$/)
  assert.match(wslScript({ name: 'wt', gitDir: 'C:/r/.git', ref: 'r', touchedFile: 'C:/t', jobs: 2, full: true }), /--jobs 2 --full$/)
})

test('AI attribution lines are caught; prose that names the tools is not', () => {
  const tool = 'Cl' + 'aude'
  const msg = `fix: x\n\nbody about ${tool} Code sessions\n\nCo-Authored-By: ${tool} Opus 5.5 <noreply@anthropic.com>\n🤖 Generated with [${tool} Code](https://claude.com)`
  assert.equal(aiAttribution(msg).length, 2)
  assert.deepEqual(aiAttribution('Co-authored-by: Jane <jane@example.com>\nengine adapter for codex'), [])
})

test('an added changeset needs leading client tags; empty ones and pending ones on main are not checked', () => {
  const files = {
    '.changeset/tagged.md': '---\n"@sma1lboy/rove": patch\n---\n\n[web][ios] On a phone, glass.\n',
    '.changeset/untagged.md': '---\n"@sma1lboy/rove": patch\n---\n\nOn a phone, glass.\n',
    '.changeset/unknown.md': '---\n"@sma1lboy/rove": patch\n---\n\n[mac] A Mac app.\n',
    '.changeset/empty.md': '---\n---\n',
  }
  const read = (f) => files[f]
  assert.deepEqual(untaggedChangesets(Object.keys(files), read), ['.changeset/untagged.md', '.changeset/unknown.md'])
  assert.deepEqual(untaggedChangesets(['.changeset/README.md', 'packages/rove/src/a.ts'], read), [])
})

test('sdkNeedsBuild skips rebuild only when every src .ts has fresher .js and .d.ts in dist', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rove-sdk-fresh-'))
  try {
    const sdk = join(dir, 'packages', 'rove-mod-sdk')
    mkdirSync(join(sdk, 'src'), { recursive: true })
    writeFileSync(join(sdk, 'src', 'index.ts'), 'export const a = 1\n')
    assert.equal(sdkNeedsBuild(dir), true)

    mkdirSync(join(sdk, 'dist'), { recursive: true })
    writeFileSync(join(sdk, 'dist', 'index.js'), 'export const a = 1\n')
    assert.equal(sdkNeedsBuild(dir), true)

    writeFileSync(join(sdk, 'dist', 'index.d.ts'), 'export declare const a: 1\n')
    const past = new Date(Date.now() - 10_000)
    const now = new Date()
    utimesSync(join(sdk, 'src', 'index.ts'), past, past)
    utimesSync(join(sdk, 'dist', 'index.js'), now, now)
    utimesSync(join(sdk, 'dist', 'index.d.ts'), now, now)
    assert.equal(sdkNeedsBuild(dir), false)

    const future = new Date(Date.now() + 10_000)
    utimesSync(join(sdk, 'src', 'index.ts'), future, future)
    assert.equal(sdkNeedsBuild(dir), true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('stripSdkBuildPrefix removes the leading sdk build so pre-pr runs it once without racing', () => {
  assert.deepEqual(
    stripSdkBuildPrefix('bun --filter @sma1lboy/rove-mod-sdk build && bun --filter @sma1lboy/rove build'),
    ['--filter', '@sma1lboy/rove', 'build'],
  )
  assert.deepEqual(
    stripSdkBuildPrefix('node scripts/ensure-sdk.mjs && bun --filter @sma1lboy/rove typecheck'),
    ['--filter', '@sma1lboy/rove', 'typecheck'],
  )
  assert.equal(stripSdkBuildPrefix('bun --filter @sma1lboy/rove build'), null)
})

test('bunSupportsParallel enables --parallel only on Bun 1.4+', () => {
  assert.equal(bunSupportsParallel('1.3.14\n'), false)
  assert.equal(bunSupportsParallel('1.4.0'), true)
  assert.equal(bunSupportsParallel('1.4.2\n'), true)
  assert.equal(bunSupportsParallel('2.0.0'), true)
  assert.equal(bunSupportsParallel(''), false)
})

test('packageTestCommand caps bun test and vitest at the given workers', () => {
  assert.deepEqual(
    packageTestCommand('/repo/packages/rove-bridge', { name: 'rove-bridge', scripts: { test: 'bun test test' } }, true, 3),
    { args: ['test', '--parallel=3', 'test'], cwd: '/repo/packages/rove-bridge' },
  )
  assert.deepEqual(
    packageTestCommand('/repo/packages/rove-bridge', { name: 'rove-bridge', scripts: { test: 'bun test test' } }, false),
    { args: ['--filter', 'rove-bridge', 'test'], cwd: null },
  )
  assert.deepEqual(
    packageTestCommand('/repo/packages/rove-web', { name: 'rove-web', scripts: { test: 'bun test --parallel=4 test' } }, true, 2),
    { args: ['test', '--parallel=2', 'test'], cwd: '/repo/packages/rove-web' },
  )
  assert.deepEqual(
    packageTestCommand('/repo/packages/rove-harness', { name: 'rove-harness', scripts: { test: 'vitest run' } }, true, 3),
    { args: ['x', 'vitest', 'run', '--maxWorkers=3'], cwd: '/repo/packages/rove-harness' },
  )
  assert.deepEqual(
    packageTestCommand('/repo/packages/rove-landing', { name: '@sma1lboy/rove-landing', scripts: { test: 'node --test' } }, true),
    { args: ['--filter', '@sma1lboy/rove-landing', 'test'], cwd: null },
  )
})

test('a commit subject is <type>: <summary>; wip and bare sentences are refused', () => {
  const ok = ['feat(web): add x (#1)', 'fix: y', '[routine] parity-ios: z', 'chore: release — 0.9.1']
  assert.deepEqual(badCommitSubjects([...ok, 'wip: park this', 'Update files', 'fix:no space']), ['wip: park this', 'Update files', 'fix:no space'])
})

test('a branch is <area>/<slug> without an agent prefix', () => {
  assert.equal(badBranchName('web/usage-footer'), false)
  assert.equal(badBranchName('claude/usage-footer'), true)
  assert.equal(badBranchName('usage-footer'), true)
})

test('PR body words leave out code blocks, screenshots, comments and link targets', () => {
  const body = 'Two words\n<!-- hidden words here -->\n```sh\nbun run pre-pr\n```\n![Before](https://x/y.png) [link](https://a/b)\n| --- | --- |'
  assert.equal(prBodyWords(body), 3)
})

test('an agent doc may only name repo paths that exist', () => {
  const md = 'See [dev loop](./agents/dev-loop.md), `scripts/pre-pr.mjs`, `scripts/gone.mjs:12`, `packages/<name>/src`, `bun run lint`.'
  const exists = (p) => p === 'docs/agents/dev-loop.md' || p === 'scripts/pre-pr.mjs'
  assert.deepEqual(deadRefs('docs/X.md', md, exists), ['/scripts/gone.mjs'])
})

test('agent instructions carry no shouted emphasis or scripted process', () => {
  assert.deepEqual(hobbles('Never force-push main.\nGive the goal.'), [])
  assert.equal(hobbles('IMPORTANT: check twice.\nFollow these steps:').length, 2)
})

test('an added minor or major changeset needs a bump line in the PR body', () => {
  const read = () => '---\n"@sma1lboy/rove": minor\n---\n\n[tui] x\n'
  assert.equal(unjustifiedBumps(['.changeset/a.md'], read, 'What changed').length, 1)
  assert.deepEqual(unjustifiedBumps(['.changeset/a.md'], read, 'x\nbump: minor — owner asked for a feature release'), [])
  assert.deepEqual(unjustifiedBumps(['.changeset/a.md'], () => '---\n"@sma1lboy/rove": patch\n---\n', null), [])
})

test('a busy computer gets fewer jobs, never none', () => {
  assert.deepEqual([0, 7, 14, 90].map((load) => jobsFor(14, load)), [7, 4, 1, 1])
  assert.equal(jobsFor(4, 0), 4)
})

test('the browser walks wait for one web build and all open that one; a failed build runs none of them', async () => {
  for (const buildOk of [true, false]) {
    const ran = []
    const pool = createPool(4)
    const job = (name, commands) => async () => {
      ran.push(...commands.map(({ args, env }) => [args[0], env?.ROVE_WEB_SITE_DIR ?? args[1]]))
      return buildOk
    }
    const bun = (args, cwd, env) => ({ args, cwd, env })
    const touched = ['packages/rove-web/src/shell/workspace-view.tsx']
    addWebWalks({ touched, job, bun, harness: '/h', site: '/run/site', add: pool.add })
    await pool.drain()
    const walks = ['e2e/web-align.ts', 'e2e/web-bot-return.ts', 'e2e/web-phone-tabs.ts']
    assert.deepEqual(ran, ['e2e/web-site.ts', ...(buildOk ? walks : [])].map((file) => [file, '/run/site']))
  }
})
