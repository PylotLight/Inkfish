/**
 * External documents: markdown files opened from the OS (file association, CLI,
 * Open…) that live outside the vault. They share the note editor, but nothing in
 * the vault index (sidebar, search, title sync) applies to them.
 *
 * Ids are `ext:<absolute path>` so every existing id-keyed map (tabs, drafts,
 * docs cache) works unchanged, and the main process can route reads/writes to
 * the real file.
 */
export const EXTERNAL_ID_PREFIX = 'ext:'

export function isExternalId(id: string | null | undefined): id is string {
  return !!id && id.startsWith(EXTERNAL_ID_PREFIX)
}

export function externalIdForPath(absPath: string): string {
  return EXTERNAL_ID_PREFIX + absPath
}

/** Absolute path behind an external id (the id itself is not validated here). */
export function externalPathFromId(id: string): string | null {
  return isExternalId(id) ? id.slice(EXTERNAL_ID_PREFIX.length) : null
}

/** Extensions Inkfish opens as external documents (file association + Open…). */
export function isExternalDocPath(p: string): boolean {
  return /\.(md|markdown|mdx|txt)$/i.test(p)
}
