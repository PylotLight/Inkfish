/**
 * External (non-vault) markdown documents: read/write in place, but only for
 * paths the user actually chose (OS open, CLI argument, Open… dialog). The
 * allowlist keeps the renderer's `ext:` ids from reaching arbitrary files.
 */
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, resolve, sep } from 'node:path'
import { planEditorSave } from '../shared/autosave'
import { externalPathFromId, isExternalDocPath } from '../shared/external'
import type { NoteDoc } from '../shared/types'

const allowed = new Set<string>()

/** Register a user-chosen path; returns its absolute form (null = unsupported/missing). */
export function allowExternalFile(raw: string): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const abs = resolve(raw)
  if (!isExternalDocPath(abs) || !existsSync(abs)) return null
  try {
    if (!statSync(abs).isFile()) return null
  } catch {
    return null
  }
  allowed.add(abs)
  return abs
}

export function isAllowedExternalPath(abs: string): boolean {
  return allowed.has(resolve(abs))
}

// Files the OS handed us that the renderer hasn't opened yet. Delivery is
// pull-based: the window may not exist (a menu-bar app can run with it
// closed) or may still be loading, so the renderer takes the queue when it is
// ready and a nudge only tells it to look. Nothing is lost either way.
const pending: string[] = []

/** Allow a user-chosen file and queue it for the renderer. Returns its absolute path. */
export function queueExternalFile(raw: string): string | null {
  const abs = allowExternalFile(raw)
  if (!abs) return null
  if (!pending.includes(abs)) pending.push(abs)
  return abs
}

/** Everything queued so far, cleared (the renderer is opening them). */
export function takePendingExternal(): string[] {
  return pending.splice(0)
}

/** True for a file the user opened, or one next to it (images referenced by it). */
export function isAllowedExternalAsset(abs: string): boolean {
  const p = resolve(abs)
  for (const doc of allowed) {
    if (p === doc) return true
    const dir = dirname(doc)
    if (p.startsWith(dir + sep)) return true
  }
  return false
}

function stem(abs: string): string {
  return basename(abs).replace(/\.[^.]+$/, '')
}

/** The `NoteDoc` shape the editor expects for an external file. */
export function readExternalNote(id: string): NoteDoc | null {
  const abs = externalPathFromId(id)
  if (!abs || !isAllowedExternalPath(abs)) return null
  try {
    const st = statSync(abs)
    const markdown = readFileSync(abs, 'utf8')
    return {
      id,
      path: id,
      title: stem(abs),
      kind: 'text',
      status: 'ready',
      projectId: null,
      inboxId: null,
      tags: [],
      snippet: markdown.replace(/\s+/g, ' ').trim().slice(0, 220),
      createdAt: st.birthtimeMs || st.ctimeMs,
      updatedAt: st.mtimeMs,
      size: st.size,
      markdown
    }
  } catch {
    return null
  }
}

/**
 * Save an external note. The editor merges against the version it opened
 * (planEditorSave), so another editor changing the file meanwhile is not
 * silently clobbered.
 */
export function saveExternalNote(id: string, markdown: string, base?: string): NoteDoc | null {
  const abs = externalPathFromId(id)
  if (!abs || !isAllowedExternalPath(abs)) return null
  try {
    let existing = ''
    try {
      existing = readFileSync(abs, 'utf8')
    } catch {
      // unreadable → write the editor text as-is
    }
    const next = existing === markdown ? existing : planEditorSave(existing, base, markdown).file
    if (next !== existing) writeFileSync(abs, next, 'utf8')
  } catch {
    return null
  }
  return readExternalNote(id)
}
