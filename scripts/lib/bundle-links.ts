import { cpSync, readdirSync, readlinkSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

/**
 * Copy a runtime bundle, keeping its symlinks exactly as they are.
 *
 * `cpSync` by default rewrites a relative link into an absolute one pointing
 * into the source tree. That survives until the app is packaged: Homebrew's
 * sandboxed unzip then refuses to create links that point outside the archive
 * ("symlink error: Permission denied"), and on the user's machine the link
 * dangles anyway because the build path is gone. Bundled libraries (llama.cpp's
 * versioned dylibs, Electron frameworks) are supposed to be linked relatively
 * inside the bundle.
 */
export function copyBundle(source: string, dest: string): void {
  cpSync(source, dest, { recursive: true, verbatimSymlinks: true })
  assertInternalLinks(dest)
}

/**
 * Every symlink under `dir` must be relative and resolve inside `dir`.
 * Returns them (relative path → target) for logging or further checks.
 */
export function assertInternalLinks(dir: string): Array<{ path: string; target: string }> {
  const root = resolve(dir)
  const links: Array<{ path: string; target: string }> = []
  const walk = (d: string): void => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, entry.name)
      if (entry.isSymbolicLink()) {
        const target = readlinkSync(p)
        const resolved = resolve(d, target)
        if (isAbsolute(target) || (resolved !== root && !resolved.startsWith(root + sep)))
          throw new Error(`symlink leaves the bundle: ${relative(root, p)} -> ${target}`)
        links.push({ path: relative(root, p), target })
      } else if (entry.isDirectory()) walk(p)
    }
  }
  walk(root)
  return links
}
