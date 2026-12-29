/**
 * Planner parity vectors — captured from the TypeScript oracle
 * (src/shared/sync/{plan,note,diff3,paths,renames}.ts), the same sources the
 * Mac/TS app runs today. Run from the repo root:
 *
 *   bun poc/inkfish-blood/fixtures/sync/capture_planner.ts
 *
 * Writes fixtures/sync/planner_vectors.json (checked in) and
 * planner.blood.txt (the generated block pasted into core/sync_l4b_tests.blood).
 * Deterministic: fixed texts, fixed dates, no wall clock.
 *
 * Rendering parity: ops/writes are rendered with the SAME canonical shows the
 * Blood side uses (sync_op_show / sync_write_show in core/sync_plan.blood).
 */
import {
  plan,
  mergeText,
  mergeNote,
  mergeDaily,
  resolveMerge,
  conflictPath,
  neededFromRemote,
  renameScore,
  renameCandidates,
  matchRenames,
  applyRenames,
} from '../../../../src/shared/sync/index.ts'
import { caseAdoptions, renameEntries, rebaseCase, conflictOriginal, bumpOriginal, redundantCopies, copyExists } from '../../../../src/shared/sync/paths.ts'

const esc = (s: string): string => s.replace(/\n/g, '\\n').replace(/\|/g, '\\p')
const opShow = (o: Record<string, unknown>): string => {
  switch (o.op) {
    case 'pull': return `pull|${esc(o.path as string)}|${esc(o.hash as string)}`
    case 'push': return `push|${esc(o.path as string)}|${esc(o.hash as string)}`
    case 'deleteLocal': return `delLocal|${esc(o.path as string)}`
    case 'deleteRemote': return `delRemote|${esc(o.path as string)}`
    case 'moveLocal': return `mvLocal|${esc(o.from as string)}|${esc(o.to as string)}`
    case 'moveRemote': return `mvRemote|${esc(o.from as string)}|${esc(o.to as string)}`
    default: {
      const m = o as { path: string; kind: string; local: string; remote: string; base?: string; localFrom?: string; remoteFrom?: string }
      return `merge|${esc(m.path)}|${m.kind}|${esc(m.local)}|${esc(m.remote)}|${m.base !== undefined ? esc(m.base) : '-'}|${m.localFrom !== undefined ? esc(m.localFrom) : '-'}|${m.remoteFrom !== undefined ? esc(m.remoteFrom) : '-'}`
    }
  }
}
const opsShow = (ops: Record<string, unknown>[]): string => ops.map(opShow).join(';')
const writeShow = (w: Record<string, unknown>): string =>
  `W|${esc(w.path as string)}|${w.text !== undefined ? esc(w.text as string) : '-'}|${(w.from as string) ?? '-'}|${w.conflict ? '1' : '0'}`
const writesShow = (ws: Record<string, unknown>[]): string => ws.map(writeShow).join(';')

const e = (hash: string, mtime = 0): { hash: string; size: number; mtime: number } => ({ hash, size: 1, mtime })
type Manifest = Record<string, { hash: string; size: number; mtime: number }>
const q = (s: string): string => JSON.stringify(s)

// --- mergeText (sync.test.ts diff3) -------------------------------------------
const MT_BASE = 'a\nb\nc\nd\ne'
const mergeTextCases = [
  { base: MT_BASE, ours: 'A\nb\nc\nd\ne', theirs: 'a\nb\nc\nd\nE' },
  { base: 'x\ny\n', ours: 'X\ny\n', theirs: 'x\nY\n' },
  { base: 'Send it to Alice before Friday.\n', ours: 'Send it to Alex before Friday.\n', theirs: 'Send it to Alice before Monday.\n' },
  { base: MT_BASE, ours: 'a\nB\nc\nd\ne', theirs: 'a\nB\nc\nd\ne' },
  { base: MT_BASE, ours: 'a\nX\nc\nd\ne', theirs: 'a\nY\nc\nd\ne' },
  { base: 'x\ny\nz\n', ours: 'x\ny\nz\nq\n', theirs: 'x\ny\nz\nr\n' }, // both append at end (no trailing-newline variant)
  { base: `${MT_BASE}\nours`, ours: `${MT_BASE}\nours\nours2`, theirs: `${MT_BASE}\nours` },
  { base: 'a\nb', ours: 'a\nours\nb', theirs: 'a\nours\nb' },
  { base: MT_BASE, ours: 'a\nc\nd\ne', theirs: 'a\nb\nc\nd\nE' },
].map((c) => {
  const r = mergeText(c.base, c.ours, c.theirs)
  return { ...c, clean: r.clean, text: r.text, conflicts: r.conflicts }
})
// The symmetry case (byte-identical markers when the sides are reversed).
const SYM_B = 'prefix\nctx1\nbase\nctx2\nend\nctx3\n'
const SYM_LOCAL = 'PREFIX\nctx1\nz local\nctx2\nend\nctx3\n'
const SYM_REMOTE = 'prefix\nctx1\na remote\nctx2\nEND\nctx3\n'
const symL = mergeText(SYM_B, SYM_LOCAL, SYM_REMOTE)
const symR = mergeText(SYM_B, SYM_REMOTE, SYM_LOCAL)
if (symL.clean !== false || symL.text !== symR.text) throw new Error('symmetry regression')
mergeTextCases.push({ base: SYM_B, ours: SYM_LOCAL, theirs: SYM_REMOTE, clean: symL.clean, text: symL.text, conflicts: symL.conflicts })

// --- mergeNote (sync.test.ts notes) ---------------------------------------------
const fm = (tags: string[], status = 'ready'): string =>
  `---\nid: n1\nstatus: ${status}\ntags:\n${tags.map((t) => `  - ${t}`).join('\n')}\n---\n`
const noteCases = [
  {
    base: `${fm(['a'])}# T\n\none\nmid\ntwo\n`,
    ours: `${fm(['a', 'b'])}# T\n\nONE\nmid\ntwo\n`,
    theirs: `${fm(['a', 'c'], 'archived')}# T\n\none\nmid\nTWO\n`,
    exact: true,
  },
  {
    // conflicting scalars: not an exact text, but symmetric + marker content
    base: '---\nid: n1\nstatus: ready\n---\nbody\n',
    ours: '---\nid: n1\nstatus: open\n---\nbody\n',
    theirs: '---\nid: n1\nstatus: archived\n---\nbody\n',
    exact: false,
    contains: ['<<<<<<< Inkfish alternative A\nstatus: archived\n=======\nstatus: open\n'],
  },
  { base: 'x\ny\n', ours: 'X\ny\n', theirs: 'x\nY\n', exact: true },
  { base: `${fm(['a', 'b'])}body\n`, ours: `${fm(['a', 'b'])}body\n`, theirs: `${fm(['a'])}body\n`, exact: true },
].map((c) => {
  const r = mergeNote(c.base, c.ours, c.theirs)
  const rev = mergeNote(c.base, c.theirs, c.ours)
  return {
    base: c.base, ours: c.ours, theirs: c.theirs,
    clean: r.clean, text: r.text, sym: rev.text === r.text,
    contains: 'contains' in c ? (c.contains as string[]) : [],
    not_contains: [] as string[],
    exact: c.exact,
  }
})

// --- mergeDaily (sync.test.ts notes) ---------------------------------------------
const dailyHead = '---\nkind: daily\n---\n# 2026-10-08\n\n'
const daily1 = mergeDaily(
  `${dailyHead}## 09:10\n\ncoffee\n\n## 13:00\n\nlunch\n`,
  `${dailyHead}## 09:10\n\ncoffee\n\n## 11:30\n\nstandup\n`,
)
const dailyBaseHead = '# 2026-10-08\n\n'
const daily2 = mergeDaily(`${dailyBaseHead}- oat milk\n- eggs\n`, `${dailyBaseHead}- milk\n- eggs\n`, `${dailyBaseHead}- milk\n- eggs\n`)
const dailyCases = [
  { ours: `${dailyHead}## 09:10\n\ncoffee\n\n## 13:00\n\nlunch\n`, theirs: `${dailyHead}## 09:10\n\ncoffee\n\n## 11:30\n\nstandup\n`, hasBase: false, base: '', text: daily1, contains: [] as string[], not_contains: [] as string[] },
  { ours: `${dailyBaseHead}- oat milk\n- eggs\n`, theirs: `${dailyBaseHead}- milk\n- eggs\n`, hasBase: true, base: `${dailyBaseHead}- milk\n- eggs\n`, text: daily2, contains: ['- oat milk', '- eggs'], not_contains: ['- milk\n'] },
]

// --- resolveMerge (sync.test.ts plan) --------------------------------------------
const AT1 = new Date(2026, 9, 8, 1, 2).getTime()
const AT_CONFLICT = new Date(2026, 9, 8, 9, 4).getTime()
const resolveCases = [
  {
    path: 'a.md', kind: 'note' as const, hasBase: false, baseText: '',
    local: '# Groceries\n\n- milk\n- eggs\n', remote: '# Untitled\n\n- milk\n- eggs\n',
    device: 'Mac', atMs: AT1, preferred: 'local' as const,
  },
  {
    path: 'a.md', kind: 'note' as const, hasBase: false, baseText: '',
    local: 'a\nb\n', remote: 'a\nb\nc\n', device: 'Mac', atMs: AT1, preferred: 'local' as const,
  },
  {
    path: 'assets/x.png', kind: 'binary' as const, hasBase: false, baseText: '',
    local: '', remote: '', device: 'Mac', atMs: AT1, preferred: 'local' as const,
  },
  {
    path: 'a.md', kind: 'note' as const, hasBase: true, baseText: '# T\n\nbefore\n',
    local: '# T\n\nphone edit\n', remote: '# T\n\nMac edit\n', device: 'Mac', atMs: AT1, preferred: 'remote' as const,
  },
  {
    path: 'a.md', kind: 'note' as const, hasBase: false, baseText: '',
    local: 'Call Alice on Tuesday.\n', remote: 'Email Alice on Tuesday.\n', device: 'Mac', atMs: AT1, preferred: 'local' as const,
  },
].map((c) => {
  const text = c.hasBase ? { base: c.baseText, local: c.local, remote: c.remote } : { local: c.local, remote: c.remote }
  const op = { op: 'merge', path: c.path, kind: c.kind, local: 'phone', remote: 'mac', ...(c.hasBase ? { base: 'base' } : { base: undefined }) } as Record<string, unknown>
  const w = resolveMerge(op as never, text as never, c.device, new Date(c.atMs), c.preferred)
  return { ...c, want: writesShow(w as Record<string, unknown>[]) }
})
// The daily resolve path (merge op kind daily → mergeDaily text, no conflict).
const dailyResolve = resolveMerge(
  { op: 'merge', path: 'daily/2026-10-08.md', kind: 'daily', local: 'l', remote: 'r' } as never,
  { local: `${dailyHead}- a\n`, remote: `${dailyHead}- b\n` } as never,
  'Mac', new Date(AT1), 'local',
)
resolveCases.push({
  path: 'daily/2026-10-08.md', kind: 'daily', hasBase: false, baseText: '',
  local: `${dailyHead}- a\n`, remote: `${dailyHead}- b\n`, device: 'Mac', atMs: AT1, preferred: 'local',
  want: writesShow(dailyResolve as Record<string, unknown>[]),
})

// --- plan + neededFromRemote (sync.test.ts plan) -----------------------------------
const planCases = [
  {
    name: 'pull push deletes edit-beats-delete merge move',
    base: { 'a.md': 'A', 'b.md': 'B', 'c.md': 'C', 'd.md': 'D', 'e.md': 'E', 'f.md': 'F', 'old.md': 'M' },
    local: { 'a.md': e('A2'), 'b.md': e('B'), 'd.md': e('D'), 'e.md': e('E3'), 'f.md': e('F4'), 'old.md': e('M') },
    remote: { 'a.md': e('A'), 'b.md': e('B2'), 'c.md': e('C'), 'e.md': e('E2'), 'f.md': e('F5'), 'new/old.md': e('M'), '.inkfish/x': e('Z') },
    tombstones: {},
  },
  { name: 'edit wins over delete', base: { 'x.md': 'X' }, local: {}, remote: { 'x.md': e('X2') }, tombstones: {} },
  {
    name: 'tombstone: unchanged copy deleted again',
    base: {}, local: {}, remote: { 'x.md': e('X') },
    tombstones: { 'x.md': { hash: 'X', mtime: 0, at: 1 } },
  },
  {
    name: 'tombstone: edited copy is real work',
    base: {}, local: {}, remote: { 'x.md': e('X2') },
    tombstones: { 'x.md': { hash: 'X', mtime: 0, at: 1 } },
  },
  {
    name: 'tombstone: re-created locally pushes',
    base: {}, local: { 'x.md': e('Y') }, remote: { 'x.md': e('X') },
    tombstones: { 'x.md': { hash: 'X', mtime: 0, at: 1 } },
  },
  {
    name: 'tombstone: same bytes with a new mtime is a restore',
    base: {}, local: {}, remote: { 'x.md': e('X', 5) },
    tombstones: { 'x.md': { hash: 'X', mtime: 0, at: 1 } },
  },
].map((c) => {
  const ops = plan(c.local as Manifest, c.remote as Manifest, c.base as Record<string, string>, c.tombstones as Record<string, { hash: string; mtime: number; at: number }>)
  return { ...c, want: opsShow(ops as Record<string, unknown>[]) }
})
// neededFromRemote: skip content already held locally.
const needOps = plan({ 'a.png': e('H') }, { 'a.png': e('H'), 'copy.png': e('H'), 'n.md': e('N') }, {})
const needLocal = { 'a.png': e('H') }
const need = neededFromRemote(needOps as Record<string, unknown>[], needLocal as Manifest)

// --- conflictPath + paths helpers (converge.test.ts) --------------------------------
const cp = conflictPath('work/Idea.md', 'Pixel 8', new Date(AT_CONFLICT))
const conflictCases = [
  { input: 'Work/a (conflict · Mac · 2026-10-19 1801).md', want: 'Work/a.md', none: false },
  { input: 'Work/a (conflict · Mac · 2026-10-19 1801 #2).md', want: 'Work/a.md', none: false },
  { input: 'Work/a.md', want: '', none: true },
  { input: 'Work/a (conflict · Pixel 8/Pro · 2026-10-19 1801).md', want: '', none: true }, // device has a '/' → not a copy
].map((c) => ({ ...c, got: conflictOriginal(c.input) }))
const bumpCases = [
  { input: 'Work/a 2.md', want: 'Work/a.md', none: false },
  { input: 'Work/2026 10.md', want: 'Work/2026.md', none: false },
  { input: 'Work/a 12.md', want: 'Work/a.md', none: false },
  { input: 'Work/a.md', want: '', none: true },
  { input: 'Work/a 0.md', want: '', none: true }, // [2-9] excludes 0
].map((c) => ({ ...c, got: bumpOriginal(c.input) }))
const adoptCases = [
  { local: { 'work/x.md': e('1') }, remote: { 'Work/x.md': e('1') } },
  { local: { 'work/x.png': e('1'), 'WORK/x.png': e('2') }, remote: { 'Work/x.png': e('1') } },
].map((c) => ({
  ...c,
  want: caseAdoptions(c.local as Manifest, c.remote as Manifest).map((m) => `mv|${m.from}|${m.to}`).join(';'),
}))
const RED_C1 = 'Work/a (conflict · Mac · 2026-10-19 1801).md'
const RED_C2 = 'Work/a (conflict · Mac · 2026-10-19 1802).md'
const RED_C3 = 'Work/a (conflict · Mac · 2026-10-19 1803).md'
const redM: Manifest = { 'Work/a.md': e('A'), [RED_C1]: e('A'), [RED_C2]: e('B'), [RED_C3]: e('B'), 'Work/b 2.md': e('X'), 'Work/b.md': e('X') }
const redCases = [
  { m: redM, bumps: false, want: redundantCopies(redM).sort().join(';') },
  { m: redM, bumps: true, want: redundantCopies(redM, { bumps: true }).sort().join(';') },
]
const rebaseCases = [
  { base: { 'Work/x.md': 'H' }, remote: { 'work/x.md': e('1') } },
  { base: { 'work/x.md': 'H' }, remote: { 'work/x.md': e('1') } }, // exact spelling: untouched
].map((c) => {
  const out = rebaseCase(c.base as Record<string, string>, c.remote as Manifest)
  return { ...c, want: Object.keys(out).sort().map((k) => `${k}=${out[k]}`).join(';') }
})
const renameCases = [
  { m: { 'a.md': e('A') }, moves: [{ from: 'a.md', to: 'b.md' }], want: '' },
  { m: { 'a.md': e('A'), 'b.md': e('B') }, moves: [{ from: 'a.md', to: 'c.md' }], want: '' },
].map((c) => {
  const out = renameEntries(c.m as Manifest, c.moves)
  return { ...c, want: Object.keys(out).sort().map((k) => `${k}=${out[k].hash}`).join(';') }
})
const copyExistsCases = [
  { path: 'Work/a.md', hash: 'A', m: redM, want: true },
  { path: 'Work/a.md', hash: 'Z', m: redM, want: false },
  { path: 'Work/other.md', hash: 'A', m: redM, want: false },
]

// --- renameScore (renames.test.ts) ---------------------------------------------------
const BODY = '# Untitled\n\n- milk\n- eggs\n- bread\n- coffee\n'
const TITLED = '# Groceries\n\n- milk\n- eggs\n- bread\n- coffee\n'
const scoreCases = [
  { from: 'a.md', before: '---\nid: n-1\n---\nx\n', to: 'b.md', after: '---\nid: n-1\n---\ntotally different\n' },
  { from: 'a.md', before: '---\nid: n-1\n---\nsame\nsame2\nsame3\n', to: 'b.md', after: '---\nid: n-2\n---\nsame\nsame2\nsame3\n' },
  { from: 'work/Untitled.md', before: BODY, to: 'work/Groceries.md', after: TITLED },
  { from: 'work/Untitled.md', before: BODY, to: 'work/Other.md', after: '# Other\n\nnothing alike\nhere at all\nreally\n' },
  { from: 'work/Untitled 2.md', before: '', to: 'work/Groceries.md', after: '# Groceries\n' },
  { from: 'work/Notes.md', before: '', to: 'work/Groceries.md', after: '# Groceries\n' },
  { from: 'work/Untitled.md', before: '', to: 'other/Groceries.md', after: '# Groceries\n' },
  { from: 'a.md', before: 'one\n', to: 'b.md', after: 'two\n' },
  { from: 'a.md', before: 'one\n', to: 'b.md', after: 'one\n' },
].map((c) => ({ ...c, want: renameScore(c.from, c.before, c.to, c.after) }))

// --- the pure #72 pipeline (renames.test.ts) ------------------------------------------
const pipeline = (() => {
  const base: Record<string, string> = { 'work/Untitled.md': 'h1' }
  const local: Manifest = { 'work/Untitled.md': { hash: 'h1', size: 1, mtime: 1 } }
  const remote: Manifest = { 'work/Groceries.md': { hash: 'h2', size: 1, mtime: 1 } }
  const ops = plan(local, remote, base)
  const { gone, added } = renameCandidates(ops, local, remote, base)
  const pairs = matchRenames(gone, added, (p) => (p === 'work/Untitled.md' ? BODY : TITLED))
  const out = applyRenames(ops, pairs, local, remote, base)
  return {
    planWant: opsShow(ops as Record<string, unknown>[]),
    pairGone: pairs.map((p) => p.gone.path).join(';'),
    pairAdded: pairs.map((p) => p.added.path).join(';'),
    pairScore: pairs.length === 1 ? pairs[0].score : 0,
    opsWant: opsShow(out as Record<string, unknown>[]),
  }
})()

const vectors = {
  mergeText: mergeTextCases,
  mergeNote: noteCases,
  mergeDaily: dailyCases,
  resolve: resolveCases,
  plan: planCases.map((c) => ({ name: c.name, base: c.base, local: c.local, remote: c.remote, tombstones: c.tombstones, want: c.want })),
  need: { opsLocal: { 'a.png': e('H') }, opsRemote: { 'a.png': e('H'), 'copy.png': e('H'), 'n.md': e('N') }, opsBase: {}, want: need },
  conflictPath: { path: 'work/Idea.md', device: 'Pixel 8', atMs: AT_CONFLICT, want: cp },
  conflictOriginal: conflictCases,
  bumpOriginal: bumpCases,
  caseAdoptions: adoptCases,
  redundantCopies: redCases,
  rebaseCase: rebaseCases,
  renameEntries: renameCases,
  copyExists: copyExistsCases,
  renameScore: scoreCases,
  pipeline,
}

await Bun.write(new URL('./planner_vectors.json', import.meta.url), JSON.stringify(vectors, null, 2) + '\n')
console.log('planner_vectors.json written')

// --- Blood block ---------------------------------------------------------------------
const f64lit = (x: number): string => (Number.isInteger(x) ? `${x}.0` : String(x))
let b = ''
b += '// Planner parity vectors — generated by fixtures/sync/capture_planner.ts from\n'
b += '// the TS oracle; values live in fixtures/sync/planner_vectors.json. Do not\n'
b += '// hand-edit the literals. Ops/writes render with the same canonical shows as\n'
b += '// sync_op_show / sync_write_show (core/sync_plan.blood).\n\n'
b += 'struct VecMT { pub base: str, pub ours: str, pub theirs: str, pub clean: bool, pub text: str, pub conflicts: u64 }\n'
b += 'struct VecNote { pub base: str, pub ours: str, pub theirs: str, pub clean: bool, pub text: str, pub sym: bool, pub contains: Vec<str>, pub exact: bool }\n'
b += 'struct VecDaily { pub ours: str, pub theirs: str, pub has_base: bool, pub base: str, pub text: str, pub contains: Vec<str>, pub not_contains: Vec<str> }\n'
b += 'struct VecResolve { pub path: str, pub kind: u64, pub has_base: bool, pub base_text: str, pub local: str, pub remote: str, pub device: str, pub at_ms: u64, pub preferred: u64, pub want: str }\n'
b += 'struct VecPlan { pub name: str, pub base: Vec<(str, str)>, pub local: Vec<(str, str, u64)>, pub remote: Vec<(str, str, u64)>, pub tomb: Vec<(str, str, u64, u64)>, pub want: str }\n'
b += 'struct VecStr { pub input: str, pub want: str, pub none: bool }\n'
b += 'struct VecAdopt { pub local: Vec<(str, str, u64)>, pub remote: Vec<(str, str, u64)>, pub want: str }\n'
b += 'struct VecRedundant { pub m: Vec<(str, str, u64)>, pub bumps: bool, pub want: str }\n'
b += 'struct VecRebase { pub base: Vec<(str, str)>, pub remote: Vec<(str, str, u64)>, pub want: str }\n'
b += 'struct VecRenameE { pub m: Vec<(str, str, u64)>, pub moves: Vec<(str, str)>, pub want: str }\n'
b += 'struct VecCopyE { pub path: str, pub hash: str, pub m: Vec<(str, str, u64)>, pub want: bool }\n'
b += 'struct VecScore { pub from: str, pub before: str, pub to: str, pub after: str, pub want: f64 }\n\n'

/** Emit `let NAME = Vec.new<T>()` + pushes + a closing line. */
const emitVec = (name: string, ty: string, items: string[], indent = '        '): string => {
    let out = `${indent}let ${name} = Vec.new<${ty}>()\n`
    for (const it of items) out += `${indent}${name}.push(${it})\n`
    return out
}
const tuple2 = (pairs: [string, string][]): string[] => pairs.map(([a, c]) => `(${q(a)}, ${q(c)})`)
const tuple3 = (m: Manifest): string[] => Object.keys(m).map((k) => `(${q(k)}, ${q(m[k].hash)}, ${m[k].mtime}u64)`)
const tuples3 = (m: Record<string, string>): string[] => Object.keys(m).map((k) => `(${q(k)}, ${q(m[k])})`)
const tuple4 = (m: Record<string, { hash: string; mtime: number; at: number }>): string[] =>
  Object.keys(m).map((k) => `(${q(k)}, ${q(m[k].hash)}, ${m[k].mtime}u64, ${m[k].at}u64)`)
const strVec = (xs: string[]): string[] => xs.map((x) => q(x))

b += `pub fn vector_merge_text() -> Vec<VecMT> {\n    let v = Vec.new<VecMT>()\n`
for (const c of mergeTextCases) {
  b += `    v.push(VecMT { base: ${q(c.base)}, ours: ${q(c.ours)}, theirs: ${q(c.theirs)}, clean: ${c.clean}, text: ${q(c.text)}, conflicts: ${c.conflicts}u64 })\n`
}
b += '    return v\n}\n\n'

b += `pub fn vector_merge_note() -> Vec<VecNote> {\n    let v = Vec.new<VecNote>()\n`
for (const c of noteCases) {
  b += `    {\n`
  b += emitVec('contains', 'str', strVec(c.contains))
  b += `        v.push(VecNote { base: ${q(c.base)}, ours: ${q(c.ours)}, theirs: ${q(c.theirs)}, clean: ${c.clean}, text: ${q(c.text)}, sym: ${c.sym}, contains: contains, exact: ${c.exact} })\n`
  b += `    }\n`
}
b += '    return v\n}\n\n'

b += `pub fn vector_merge_daily() -> Vec<VecDaily> {\n    let v = Vec.new<VecDaily>()\n`
for (const c of dailyCases) {
  b += `    {\n`
  b += emitVec('contains', 'str', strVec(c.contains))
  b += emitVec('not_contains', 'str', strVec(c.not_contains))
  b += `        v.push(VecDaily { ours: ${q(c.ours)}, theirs: ${q(c.theirs)}, has_base: ${c.hasBase}, base: ${q(c.base)}, text: ${q(c.text)}, contains: contains, not_contains: not_contains })\n`
  b += `    }\n`
}
b += '    return v\n}\n\n'

const kindNum = (k: string): number => (k === 'note' ? 0 : k === 'daily' ? 1 : 2)
b += `pub fn vector_resolve() -> Vec<VecResolve> {\n    let v = Vec.new<VecResolve>()\n`
for (const c of resolveCases) {
  const pref = c.preferred === 'local' ? 0 : 1
  b += `    v.push(VecResolve { path: ${q(c.path)}, kind: ${kindNum(c.kind)}u64, has_base: ${c.hasBase}, base_text: ${q(c.baseText)}, local: ${q(c.local)}, remote: ${q(c.remote)}, device: ${q(c.device)}, at_ms: ${c.atMs}u64, preferred: ${pref}u64, want: ${q(c.want)} })\n`
}
b += '    return v\n}\n\n'

b += `pub fn vector_plan() -> Vec<VecPlan> {\n    let v = Vec.new<VecPlan>()\n`
for (const c of planCases) {
  b += `    {\n`
  b += emitVec('base', '(str, str)', tuples3(c.base))
  b += emitVec('local', '(str, str, u64)', tuple3(c.local))
  b += emitVec('remote', '(str, str, u64)', tuple3(c.remote))
  b += emitVec('tomb', '(str, str, u64, u64)', tuple4(c.tombstones))
  b += `        v.push(VecPlan { name: ${q(c.name)}, base: base, local: local, remote: remote, tomb: tomb, want: ${q(c.want)} })\n`
  b += `    }\n`
}
b += '    return v\n}\n\n'

for (const [fname, ty, cases, fields] of [
  ['vector_conflict_original', 'VecStr', conflictCases, (c: { input: string; got: string | null }) => `VecStr { input: ${q(c.input)}, want: ${q(c.got ?? '')}, none: ${c.got === null} }`],
  ['vector_bump_original', 'VecStr', bumpCases, (c: { input: string; got: string | null }) => `VecStr { input: ${q(c.input)}, want: ${q(c.got ?? '')}, none: ${c.got === null} }`],
] as [string, string, { input: string; got: string | null }[], (c: { input: string; got: string | null }) => string][]) {
  b += `pub fn ${fname}() -> Vec<${ty}> {\n    let v = Vec.new<${ty}>()\n`
  for (const c of cases) b += `    v.push(${fields(c)})\n`
  b += '    return v\n}\n\n'
}

b += `pub fn vector_case_adoptions() -> Vec<VecAdopt> {\n    let v = Vec.new<VecAdopt>()\n`
for (const c of adoptCases) {
  b += `    {\n`
  b += emitVec('local', '(str, str, u64)', tuple3(c.local))
  b += emitVec('remote', '(str, str, u64)', tuple3(c.remote))
  b += `        v.push(VecAdopt { local: local, remote: remote, want: ${q(c.want)} })\n`
  b += `    }\n`
}
b += '    return v\n}\n\n'

b += `pub fn vector_redundant() -> Vec<VecRedundant> {\n    let v = Vec.new<VecRedundant>()\n`
for (const c of redCases) {
  b += `    {\n`
  b += emitVec('m', '(str, str, u64)', tuple3(c.m))
  b += `        v.push(VecRedundant { m: m, bumps: ${c.bumps}, want: ${q(c.want)} })\n`
  b += `    }\n`
}
b += '    return v\n}\n\n'

b += `pub fn vector_rebase() -> Vec<VecRebase> {\n    let v = Vec.new<VecRebase>()\n`
for (const c of rebaseCases) {
  b += `    {\n`
  b += emitVec('base', '(str, str)', tuples3(c.base))
  b += emitVec('remote', '(str, str, u64)', tuple3(c.remote))
  b += `        v.push(VecRebase { base: base, remote: remote, want: ${q(c.want)} })\n`
  b += `    }\n`
}
b += '    return v\n}\n\n'

b += `pub fn vector_rename_entries() -> Vec<VecRenameE> {\n    let v = Vec.new<VecRenameE>()\n`
for (const c of renameCases) {
  b += `    {\n`
  b += emitVec('m', '(str, str, u64)', tuple3(c.m))
  b += emitVec('moves', '(str, str)', c.moves.map((m) => `(${q(m.from)}, ${q(m.to)})`))
  b += `        v.push(VecRenameE { m: m, moves: moves, want: ${q(c.want)} })\n`
  b += `    }\n`
}
b += '    return v\n}\n\n'

b += `pub fn vector_copy_exists() -> Vec<VecCopyE> {\n    let v = Vec.new<VecCopyE>()\n`
for (const c of copyExistsCases) {
  b += `    {\n`
  b += emitVec('m', '(str, str, u64)', tuple3(c.m))
  b += `        v.push(VecCopyE { path: ${q(c.path)}, hash: ${q(c.hash)}, m: m, want: ${c.want} })\n`
  b += `    }\n`
}
b += '    return v\n}\n\n'

b += `pub fn vector_scores() -> Vec<VecScore> {\n    let v = Vec.new<VecScore>()\n`
for (const c of scoreCases) b += `    v.push(VecScore { from: ${q(c.from)}, before: ${q(c.before)}, to: ${q(c.to)}, after: ${q(c.after)}, want: ${f64lit(c.want)} })\n`
b += '    return v\n}\n\n'

b += `/// The #72 pipeline: plan → renameCandidates → matchRenames → applyRenames.\n`
b += `pub const PIPELINE_PLAN_WANT: str = ${q(pipeline.planWant)}\n`
b += `pub const PIPELINE_PAIR_GONE: str = ${q(pipeline.pairGone)}\n`
b += `pub const PIPELINE_PAIR_ADDED: str = ${q(pipeline.pairAdded)}\n`
b += `pub const PIPELINE_PAIR_SCORE: f64 = ${f64lit(pipeline.pairScore)}\n`
b += `pub const PIPELINE_OPS_WANT: str = ${q(pipeline.opsWant)}\n`
b += `pub const CONFLICT_PATH_WANT: str = ${q(cp)}\n`
b += `pub const CONFLICT_PATH_AT_MS: u64 = ${AT_CONFLICT}u64\n`
b += `pub const NEEDED_WANT: str = ${q(need.join(';'))}\n`
await Bun.write(new URL('./planner.blood.txt', import.meta.url), b)
console.log('planner.blood.txt written (' + b.length + ' bytes)')
