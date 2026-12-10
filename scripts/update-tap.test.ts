import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { TAP_REPO, tapCommitMessage, tapRemoteUrl } from './update-tap.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const script = join(root, 'scripts', 'update-tap.ts')
const shaArm64 = 'b'.repeat(64)

function run(args: string[], env: NodeJS.ProcessEnv = process.env) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    encoding: 'utf8',
    env
  })
}

function git(args: string[], cwd: string) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}

test('tap remote and commit message point at the shared tap repo', () => {
  assert.equal(TAP_REPO, 'PylotLight/homebrew-tap')
  assert.equal(tapRemoteUrl('TOKEN'), 'https://x-access-token:TOKEN@github.com/PylotLight/homebrew-tap.git')
  assert.equal(tapCommitMessage('0.2.0'), 'inkfish 0.2.0')
})

test('without a token it reports the would-be update and changes nothing', () => {
  const env = { ...process.env }
  delete env.HOMEBREW_TAP_TOKEN
  const result = run(['--version', '0.2.0', '--sha256-arm64', shaArm64], env)
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /HOMEBREW_TAP_TOKEN unset: would set cask inkfish 0\.2\.0/)
})

test('pushes the rendered cask to a tap remote, once per version', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'inkfish-update-tap-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const bare = join(directory, 'tap.git')
  const seed = join(directory, 'seed')
  git(['init', '-q', '--bare', '-b', 'main', bare], directory)
  git(['init', '-q', '-b', 'main', seed], directory)
  git(['config', 'user.name', 'Tap Test'], seed)
  git(['config', 'user.email', 'tap@test.invalid'], seed)
  writeFileSync(join(seed, 'README.md'), '# tap\n')
  git(['add', 'README.md'], seed)
  git(['commit', '-q', '-m', 'seed'], seed)
  git(['remote', 'add', 'origin', bare], seed)
  git(['push', '-q', 'origin', 'main'], seed)

  const update = (version: string) => run(['--remote', bare, '--version', version, '--sha256-arm64', shaArm64])
  const caskInBare = () => git(['--git-dir', bare, 'show', 'main:Casks/inkfish.rb'], directory)
  const commitCount = () => Number(git(['--git-dir', bare, 'rev-list', '--count', 'main'], directory))

  const first = update('0.2.0')
  assert.equal(first.status, 0, first.stderr)
  assert.match(first.stdout, /tap updated: inkfish 0\.2\.0/)
  assert.equal(existsSync(join(seed, 'Casks', 'inkfish.rb')), false)
  const cask = caskInBare()
  assert.match(cask, /version "0\.2\.0"/)
  assert.match(cask, new RegExp(`sha256 "${shaArm64}"`))
  assert.equal(cask.includes('{{'), false)
  const afterFirst = commitCount()

  const again = update('0.2.0')
  assert.equal(again.status, 0, again.stderr)
  assert.match(again.stdout, /already at inkfish 0\.2\.0/)
  assert.equal(commitCount(), afterFirst)

  const next = update('0.2.1')
  assert.equal(next.status, 0, next.stderr)
  assert.equal(commitCount(), afterFirst + 1)
  assert.match(caskInBare(), /version "0\.2\.1"/)
  assert.match(git(['--git-dir', bare, 'log', '-1', '--format=%s'], directory), /^inkfish 0\.2\.1$/)
  assert.equal(
    readFileSync(join(seed, 'README.md'), 'utf8'),
    '# tap\n',
    'the seed checkout is untouched; only the bare remote moved'
  )
})
