import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assertInternalLinks, copyBundle } from './bundle-links'

function scratch(): { dir: string; src: string } {
  const dir = mkdtempSync(join(tmpdir(), 'inkfish-links-'))
  const src = join(dir, 'src')
  mkdirSync(src)
  writeFileSync(join(src, 'lib.0.dylib'), 'x')
  return { dir, src }
}

describe('copyBundle', () => {
  test('keeps a relative symlink relative instead of absolutizing it', () => {
    const { dir, src } = scratch()
    try {
      symlinkSync('lib.0.dylib', join(src, 'lib.dylib'))
      copyBundle(src, join(dir, 'dst'))
      // The bug: cpSync alone makes this /…/src/lib.0.dylib.
      expect(readlinkSync(join(dir, 'dst', 'lib.dylib'))).toBe('lib.0.dylib')
      expect(assertInternalLinks(join(dir, 'dst'))).toEqual([{ path: 'lib.dylib', target: 'lib.0.dylib' }])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('rejects an absolute link', () => {
    const { dir, src } = scratch()
    try {
      symlinkSync('/usr/lib/libSystem.B.dylib', join(src, 'bad.dylib'))
      expect(() => assertInternalLinks(src)).toThrow(/leaves the bundle/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('rejects a relative link that climbs out', () => {
    const { dir, src } = scratch()
    try {
      symlinkSync('../outside.dylib', join(src, 'bad.dylib'))
      expect(() => assertInternalLinks(src)).toThrow(/leaves the bundle/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
