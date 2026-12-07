import { conflictPath, mergeDaily, mergeNoBase, mergeNote } from './note'

/**
 * Sync planning: compare the local and remote manifests against the last
 * agreed state (`base`) and decide what happens to every path. Pure — the
 * platform layer (Electron fs / expo-file-system) does the I/O.
 */

export interface Entry {
  hash: string
  size: number
  mtime: number
}
/** Vault-relative path (`work/x.md`, `assets/2026/10/a.m4a`, `inbox/<id>.md`, `daily/2026-10-08.md`). */
export type Manifest = Record<string, Entry>
/** path → hash both sides agreed on at the last successful sync with this peer. */
export type Base = Record<string, string>

/**
 * A deletion this device made, remembered after the base entry is gone: the
 * content that was deleted and when. Without it, a stale copy left on the
 * other side (trash restore, an editor re-saving, a device that was offline)
 * looks like a brand-new file on the next run and is pulled back.
 */
export interface Tombstone {
  /** sha256 of the deleted content. */
  hash: string
  /**
   * mtime of the deleted copy on the other side (its clock). A copy that comes
   * back with the same bytes *and* mtime is the stale one; a new mtime means
   * something deliberately restored or touched it.
   */
  mtime: number
  /** When it was deleted (epoch ms), for pruning. */
  at: number
}
export type Tombstones = Record<string, Tombstone>

export type MergeKind = 'note' | 'daily' | 'binary'

export type Op =
  | { op: 'pull'; path: string; hash: string }
  | { op: 'push'; path: string; hash: string }
  | { op: 'deleteLocal'; path: string }
  | { op: 'deleteRemote'; path: string }
  | { op: 'moveLocal'; from: string; to: string }
  | { op: 'moveRemote'; from: string; to: string }
  | {
      op: 'merge'
      path: string
      kind: MergeKind
      local: string
      remote: string
      base?: string
      /** Read the local side from this path (a rename this same run moves to `path` locally). */
      localFrom?: string
      /** Read the remote side from this path (a rename this same run moves to `path` on the remote). */
      remoteFrom?: string
    }

const IGNORE = [/^\.inkfish\//, /(^|\/)\.DS_Store$/, /(^|\/)\.trash\//, /(^|\/)\.obsidian\//, /~$/, /\.tmp$/]

export function ignored(path: string): boolean {
  return IGNORE.some((r) => r.test(path))
}

export function mergeKind(path: string): MergeKind {
  if (/^daily\/\d{4}-\d{2}-\d{2}\.md$/.test(path)) return 'daily'
  if (/\.(md|markdown|txt)$/i.test(path)) return 'note'
  return 'binary'
}

export function plan(local: Manifest, remote: Manifest, base: Base, tombstones: Tombstones = {}): Op[] {
  const paths = new Set([
    ...Object.keys(local),
    ...Object.keys(remote),
    ...Object.keys(base),
    ...Object.keys(tombstones)
  ])
  const ops: Op[] = []
  for (const path of [...paths].sort()) {
    if (ignored(path)) continue
    const l = local[path]?.hash,
      r = remote[path]?.hash,
      b = base[path],
      t = tombstones[path]
    if (l === r) continue // in sync (or gone on both)
    // A copy of what this device deleted comes back unchanged: delete it again
    // instead of pulling it in. Different content is a real edit (or a note
    // re-created here) and goes through the normal rules below.
    if (t && l === undefined && r === t.hash && (remote[path]?.mtime ?? 0) === t.mtime) {
      ops.push({ op: 'deleteRemote', path })
      continue
    }
    if (t && l !== undefined && r === t.hash) {
      ops.push({ op: 'push', path, hash: l })
      continue
    }
    if (l === b) ops.push(r === undefined ? { op: 'deleteLocal', path } : { op: 'pull', path, hash: r })
    else if (r === b) ops.push(l === undefined ? { op: 'deleteRemote', path } : { op: 'push', path, hash: l! })
    // Changed on both sides from here.
    else if (l === undefined)
      ops.push({ op: 'pull', path, hash: r! }) // deleted here, edited there: edit wins
    else if (r === undefined)
      ops.push({ op: 'push', path, hash: l }) // edited here, deleted there: edit wins
    else ops.push({ op: 'merge', path, kind: mergeKind(path), local: l, remote: r, base: b })
  }
  return detectMoves(ops, base, tombstones)
}

/** delete X + add Y of X's exact content on the same side → a move (no transfer). */
function detectMoves(ops: Op[], base: Base, tombstones: Tombstones): Op[] {
  const out = [...ops]
  const pair = (del: 'deleteLocal' | 'deleteRemote', add: 'pull' | 'push', move: 'moveLocal' | 'moveRemote'): void => {
    for (const d of out.filter((o): o is Extract<Op, { op: typeof del }> => o.op === del)) {
      // Never turn a remembered deletion back into a move to the same content.
      if (tombstones[d.path]) continue
      const h = base[d.path]
      if (!h) continue
      const a = out.find((o): o is Extract<Op, { op: typeof add }> => o.op === add && o.hash === h && !(o.path in base))
      if (!a) continue
      out.splice(out.indexOf(d), 1)
      out.splice(out.indexOf(a), 1, { op: move, from: d.path, to: a.path })
    }
  }
  pair('deleteLocal', 'pull', 'moveLocal')
  pair('deleteRemote', 'push', 'moveRemote')
  return out
}

/** Hashes the local side must fetch (pulls/merges whose content it doesn't already hold anywhere). */
export function neededFromRemote(ops: Op[], local: Manifest): string[] {
  const have = new Set(Object.values(local).map((e) => e.hash))
  const need = new Set<string>()
  for (const o of ops) {
    if (o.op === 'pull' && !have.has(o.hash)) need.add(o.hash)
    if (o.op === 'merge' && !have.has(o.remote)) need.add(o.remote)
  }
  return [...need]
}

export interface Write {
  path: string
  /** Text to write on BOTH sides. */
  text?: string
  /** Or: copy this side's content to the conflict path on both sides. */
  from?: 'local' | 'remote'
  /** The text at `path` contains unresolved inline merge markers. */
  conflict?: boolean
}

/**
 * Resolve one `merge` op. Text merges write one common text to the original
 * path, using inline markers for irreconcilable hunks. Binary conflicts keep
 * both files because arbitrary bytes cannot carry a readable diff.
 */
export function resolveMerge(
  op: Extract<Op, { op: 'merge' }>,
  text: { base?: string; local: string; remote: string },
  remoteDevice: string,
  at: Date = new Date(),
  preferred: 'local' | 'remote' = 'local'
): Write[] {
  if (op.kind === 'daily') return [{ path: op.path, text: mergeDaily(text.local, text.remote, text.base) }]
  if (op.kind === 'note') {
    // With a base, clean hunks merge and overlapping hunks become markers. If
    // the cached base is missing, merge against the line LCS instead of embedding
    // both whole files (which repeated merges would nest and grow).
    const r =
      text.base === undefined ? mergeNoBase(text.local, text.remote) : mergeNote(text.base, text.local, text.remote)
    return [{ path: op.path, text: r.text, ...(r.clean ? {} : { conflict: true }) }]
  }
  const loser = preferred === 'local' ? 'remote' : 'local'
  return [
    { path: op.path, from: preferred },
    { path: conflictPath(op.path, remoteDevice, at), from: loser }
  ]
}
