import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { externalIdForPath, isExternalId, externalPathFromId, isExternalDocPath } from '../shared/external'
import {
  allowExternalFile,
  isAllowedExternalPath,
  queueExternalFile,
  readExternalNote,
  saveExternalNote,
  takePendingExternal
} from './external'

const dir = mkdtempSync(join(tmpdir(), 'inkfish-ext-'))

afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('external documents', () => {
  test('ids round-trip and recognise the prefix', () => {
    const id = externalIdForPath('/tmp/a.md')
    expect(isExternalId(id)).toBe(true)
    expect(externalPathFromId(id)).toBe('/tmp/a.md')
    expect(isExternalId('normal.md')).toBe(false)
    expect(isExternalDocPath('a.MD')).toBe(true)
    expect(isExternalDocPath('a.png')).toBe(false)
  })

  test('only allowlisted, existing markdown files are readable', () => {
    const md = join(dir, 'note.md')
    writeFileSync(md, '# Hi\n\nbody\n')
    const id = externalIdForPath(md)
    // Not opened by the user yet.
    expect(readExternalNote(id)).toBeNull()
    expect(allowExternalFile(md)).toBe(md)
    expect(isAllowedExternalPath(md)).toBe(true)
    const doc = readExternalNote(id)
    expect(doc?.markdown).toBe('# Hi\n\nbody\n')
    expect(doc?.title).toBe('note')
    expect(doc?.path).toBe(id)
    expect(readExternalNote(externalIdForPath(join(dir, 'other.md')))).toBeNull()
  })

  test('saves in place and merges against the version the editor opened', () => {
    const md = join(dir, 'save.md')
    writeFileSync(md, 'one\ntwo\nthree\n')
    allowExternalFile(md)
    const id = externalIdForPath(md)
    const base = readExternalNote(id)!.markdown
    // Another app edits a different line meanwhile.
    writeFileSync(md, 'one\ntwo\nthree\nfour\n')
    const saved = saveExternalNote(id, 'ONE\ntwo\nthree\n', base)
    expect(saved).not.toBeNull()
    expect(readFileSync(md, 'utf8')).toBe('ONE\ntwo\nthree\nfour\n')
  })

  test('opened files wait in a queue until the renderer takes them', () => {
    const md = join(dir, 'queued.md')
    writeFileSync(md, '# Q\n')
    expect(takePendingExternal()).toEqual([])
    expect(queueExternalFile(md)).toBe(md)
    expect(queueExternalFile(md)).toBe(md) // one entry, not one per open
    expect(queueExternalFile(join(dir, 'missing.md'))).toBeNull()
    expect(takePendingExternal()).toEqual([md])
    expect(takePendingExternal()).toEqual([])
  })

  test('non-markdown or missing paths are refused', () => {
    const png = join(dir, 'a.png')
    writeFileSync(png, 'x')
    expect(allowExternalFile(png)).toBeNull()
    expect(allowExternalFile(join(dir, 'missing.md'))).toBeNull()
  })
})
