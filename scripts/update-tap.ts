#!/usr/bin/env bun
/**
 * Point the shared Homebrew tap (PylotLight/homebrew-tap, tapped as
 * `pylotlight/tap`) at a freshly published release zip: render
 * Casks/inkfish.rb from this repo's template, commit it there as
 * `inkfish X.Y.Z`, and push. Mirrors NoitaForge's tools/update_tap.sh.
 *
 *   bun scripts/update-tap.ts --version X.Y.Z --sha256-arm64 HEX
 *       [--tap-dir DIR] [--remote URL] [--dry-run]
 *
 * The release workflow passes HOMEBREW_TAP_TOKEN (a repo secret scoped to
 * the tap repo). Without a token or --tap-dir it prints what it would do
 * and changes nothing, so local release runs stay usable. --tap-dir uses
 * an existing checkout (pushing to its own origin) and --remote overrides
 * the clone URL (used by tests against a local bare repo). Git goes
 * through INKFISH_GH_PROXY when set.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderCask } from './render-cask.ts'

export const TAP_REPO = 'PylotLight/homebrew-tap'

export function tapRemoteUrl(token: string): string {
  return `https://x-access-token:${token}@github.com/${TAP_REPO}.git`
}

export function tapCommitMessage(version: string): string {
  return `inkfish ${version}`
}

const proxy = process.env.INKFISH_GH_PROXY?.trim()
const viaProxy = (args: string[]): string[] =>
  proxy ? ['-c', `http.https://github.com/.proxy=${proxy}`, ...args] : args

function git(args: string[], cwd?: string): string {
  const result = spawnSync('git', viaProxy(args), {
    cwd,
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'inherit']
  })
  if (result.status !== 0) throw new Error(`git ${args[0]} exited ${result.status ?? result.signal}`)
  return (result.stdout ?? '').trim()
}

function fail(message: string): never {
  console.error(`[update-tap] error: ${message}`)
  process.exit(1)
}

if (import.meta.main) {
  const argValue = (flag: string): string | undefined => {
    const index = process.argv.indexOf(flag)
    return index < 0 ? undefined : process.argv[index + 1]
  }
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log(
      'Usage: bun scripts/update-tap.ts --version X.Y.Z --sha256-arm64 HEX [--tap-dir DIR] [--remote URL] [--dry-run]'
    )
    process.exit(0)
  }

  const version = argValue('--version') ?? ''
  const shaArm64 = argValue('--sha256-arm64') ?? ''
  let cask: string
  try {
    cask = renderCask(version, shaArm64)
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
  }
  if (process.argv.includes('--dry-run')) {
    console.log(`[update-tap] dry run: would set cask inkfish ${version} sha256 ${shaArm64} in ${TAP_REPO}`)
    process.exit(0)
  }

  const tapDirArg = argValue('--tap-dir')
  const remoteArg = argValue('--remote')
  const token = process.env.HOMEBREW_TAP_TOKEN?.trim() || undefined
  if (!tapDirArg && !remoteArg && !token) {
    console.log(
      `[update-tap] HOMEBREW_TAP_TOKEN unset: would set cask inkfish ${version} sha256 ${shaArm64} in ${TAP_REPO}; tap untouched`
    )
    process.exit(0)
  }

  let workDir: string | undefined
  try {
    let tapDir = tapDirArg
    if (!tapDir) {
      workDir = mkdtempSync(join(tmpdir(), 'inkfish-update-tap-'))
      tapDir = join(workDir, 'tap')
      git(['clone', '-q', '--depth', '1', remoteArg ?? tapRemoteUrl(token!), tapDir])
    } else if (!existsSync(join(tapDir, '.git'))) {
      fail(`--tap-dir ${tapDir} is not a git checkout`)
    }
    mkdirSync(join(tapDir, 'Casks'), { recursive: true })
    writeFileSync(join(tapDir, 'Casks', 'inkfish.rb'), cask, 'utf8')
    git(['add', 'Casks/inkfish.rb'], tapDir)
    const pending = git(['status', '--porcelain', '--', 'Casks/inkfish.rb'], tapDir)
    if (!pending) {
      console.log(`[update-tap] tap already at inkfish ${version}`)
    } else {
      git(
        [
          '-c',
          'user.name=inkfish-release',
          '-c',
          'user.email=release@users.noreply.github.com',
          'commit',
          '-q',
          '-m',
          tapCommitMessage(version)
        ],
        tapDir
      )
      git(['push', '-q', 'origin', 'HEAD:refs/heads/main'], tapDir)
      console.log(`[update-tap] tap updated: inkfish ${version} (${shaArm64})`)
    }
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
  } finally {
    if (workDir) rmSync(workDir, { recursive: true, force: true })
  }
}
