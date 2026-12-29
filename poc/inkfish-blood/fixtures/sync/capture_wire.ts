/**
 * Wire parity vectors — captured from the TypeScript oracle
 * (src/shared/sync/{compat,progress,log,server,client}.ts + testkit), the same
 * sources the Mac/TS app runs today. Run from the repo root:
 *
 *   bun poc/inkfish-blood/fixtures/sync/capture_wire.ts
 *
 * Writes fixtures/sync/wire_vectors.json (checked in) and wire.blood.txt (the
 * generated block pasted into core/sync_wire_tests.blood). Deterministic:
 * fixed keys, nonces and timestamps, no wall clock.
 *
 * Sections:
 * - compat:  peerVersion / compat / outdatedApp / updateLabel /
 *            incompatibleBody / parseIncompatible / versionHeaders.
 * - progress: percent / etaMs / mb / secs / progressLine / progressShort /
 *            runLine / pushRun / cleanRun / cleanProgress (results rendered
 *            with the SAME canonical shows the Blood side uses).
 * - log:     summarize / appendCapped / appendCollapsed / shortError.
 * - wire:    every endpoint's request + response JSON through the real
 *            createHandler (fixed key/nonce/clock), plus the non-200 status
 *            paths. `sealed` pins the whole wire bytes (nonce‖ct‖tag base64).
 */
import {
  compat,
  outdatedApp,
  updateLabel,
  incompatibleBody,
  parseIncompatible,
  peerVersion,
  versionHeaders,
  INCOMPATIBLE_STATUS,
  MIN_PEER_HEADER,
  PROTOCOL_HEADER,
  SELF_VERSION,
  type PeerVersion,
} from '../../../../src/shared/sync/compat.ts'
import { PROTOCOL, MIN_PEER } from '../../../../src/shared/sync/protocol.ts'
import {
  cleanProgress,
  cleanRun,
  etaMs,
  percent,
  progressLine,
  progressShort,
  pushRun,
  runFromReport,
  runLine,
  RUNS_CAP,
  type SyncProgress,
} from '../../../../src/shared/sync/progress.ts'
import {
  appendCapped,
  appendCollapsed,
  shortError,
  summarize,
  SYNC_LOG_CAP,
  type SyncLogEntry,
} from '../../../../src/shared/sync/log.ts'
import { createHandler, type PeerRecord } from '../../../../src/shared/sync/server.ts'
import { MemFs } from '../../../../src/shared/sync/testkit.ts'
import { aad, sealJson, openJson } from '../../../../src/shared/sync/protocol.ts'
import { sha256 } from '../../../../src/shared/sync/hash.ts'
import { toBase64, utf8Encode } from '../../../../src/shared/sync/bytes.ts'

const q = (s: string): string => JSON.stringify(s)
const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
const bytes = (h: string): Uint8Array => Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)))

// ===========================================================================
// compat
// ===========================================================================

type X = { protocol?: unknown; minPeer?: unknown; v?: unknown } | null | undefined
const pvCases: { x: X; xShow: string; want: PeerVersion }[] = [
  { x: undefined, xShow: 'undefined', want: peerVersion(undefined) },
  { x: null, xShow: 'null', want: peerVersion(null) },
  { x: {}, xShow: '{}', want: peerVersion({}) },
  { x: { v: 1 }, xShow: '{v:1}', want: peerVersion({ v: 1 }) },
  { x: { v: 3 }, xShow: '{v:3}', want: peerVersion({ v: 3 }) },
  { x: { protocol: '2', minPeer: '1' }, xShow: '{protocol:"2",minPeer:"1"}', want: peerVersion({ protocol: '2', minPeer: '1' }) },
  { x: { protocol: 'banana', minPeer: -4 }, xShow: '{protocol:"banana",minPeer:-4}', want: peerVersion({ protocol: 'banana', minPeer: -4 }) },
  { x: { protocol: 2.5 }, xShow: '{protocol:2.5}', want: peerVersion({ protocol: 2.5 }) },
  { x: { v: 1, protocol: 2 }, xShow: '{v:1,protocol:2}', want: peerVersion({ v: 1, protocol: 2 }) },
]

const v = (protocol: number, minPeer: number): PeerVersion => ({ protocol, minPeer })
const compatCases = [
  { self: SELF_VERSION, peer: v(1, 1), want: compat(SELF_VERSION, v(1, 1)) },
  { self: SELF_VERSION, peer: peerVersion(undefined), want: compat(SELF_VERSION, peerVersion(undefined)) },
  { self: v(3, 2), peer: v(2, 1), want: compat(v(3, 2), v(2, 1)) },
  { self: v(2, 2), peer: v(1, 1), want: compat(v(2, 2), v(1, 1)) },
  { self: v(1, 1), peer: v(2, 2), want: compat(v(1, 1), v(2, 2)) },
  { self: v(1, 3), peer: v(3, 1), want: compat(v(1, 3), v(3, 1)) },
]
const outdatedCases = [
  { side: 'mac', c: 'peer-outdated', want: outdatedApp('mac', 'peer-outdated') },
  { side: 'phone', c: 'peer-outdated', want: outdatedApp('phone', 'peer-outdated') },
  { side: 'mac', c: 'self-outdated', want: outdatedApp('mac', 'self-outdated') },
  { side: 'phone', c: 'self-outdated', want: outdatedApp('phone', 'self-outdated') },
  { side: 'mac', c: 'ok', want: outdatedApp('mac', 'ok') },
]
const labelCases = [
  { side: 'phone', want: updateLabel('phone') },
  { side: 'mac', want: updateLabel('mac') },
]
const incompatBodyCases = [
  { app: 'phone', mac: v(2, 2), phone: v(1, 1), body: incompatibleBody('phone', v(2, 2), v(1, 1)) },
  { app: 'mac', mac: v(1, 1), phone: v(2, 2), body: incompatibleBody('mac', v(1, 1), v(2, 2)) },
].map((c) => ({ ...c, parsed: parseIncompatible(c.body) }))
const parseIncompatCases = [
  { body: 'bad seal', want: parseIncompatible('bad seal') },
  { body: 'incompatible:phone:mac v2 (needs phone ≥v2), phone v1 (needs mac ≥v1)', want: parseIncompatible('incompatible:phone:mac v2 (needs phone ≥v2), phone v1 (needs mac ≥v1)') },
  { body: 'incompatible:mac:whatever', want: parseIncompatible('incompatible:mac:whatever') },
]
const versionHeadersCase = {
  protocol: String(PROTOCOL),
  minPeer: String(MIN_PEER),
  protocolHeader: PROTOCOL_HEADER,
  minPeerHeader: MIN_PEER_HEADER,
  headers: versionHeaders(),
  incompatibleStatus: INCOMPATIBLE_STATUS,
}

// ===========================================================================
// progress
// ===========================================================================

const P = (x: Partial<SyncProgress>): SyncProgress => ({
  stage: 'downloading',
  done: 0,
  total: 0,
  bytesDone: 0,
  bytesTotal: 0,
  startedAt: 0,
  stageAt: 0,
  ...x,
})
// Canonical show of a SyncProgress — mirrored by the Blood side.
const pShow = (p: SyncProgress): string =>
  `${p.stage}|${p.done}|${p.total}|${p.bytesDone}|${p.bytesTotal}|${p.startedAt}|${p.stageAt}`

const percentCases = [
  { p: P({ done: 1, total: 4 }), want: percent(P({ done: 1, total: 4 })) },
  { p: P({ done: 1, total: 4, bytesDone: 50, bytesTotal: 100 }), want: percent(P({ done: 1, total: 4, bytesDone: 50, bytesTotal: 100 })) },
  { p: P({}), want: percent(P({})) },
  { p: P({ done: 1, total: 3 }), want: percent(P({ done: 1, total: 3 })) },
  { p: P({ bytesDone: 150, bytesTotal: 100 }), want: percent(P({ bytesDone: 150, bytesTotal: 100 })) },
]
const etaCases = [
  { p: P({ bytesDone: 25, bytesTotal: 100, stageAt: 0 }), now: 4000, want: etaMs(P({ bytesDone: 25, bytesTotal: 100, stageAt: 0 }), 4000) },
  { p: P({ bytesDone: 25, bytesTotal: 100, stageAt: 0 }), now: 1000, want: etaMs(P({ bytesDone: 25, bytesTotal: 100, stageAt: 0 }), 1000) },
  { p: P({ done: 2, total: 2 }), now: 10_000, want: etaMs(P({ done: 2, total: 2 }), 10_000) },
  { p: P({ bytesDone: 50, bytesTotal: 100, startedAt: 1000, stageAt: 0 }), now: 100_000, want: etaMs(P({ bytesDone: 50, bytesTotal: 100, startedAt: 1000, stageAt: 0 }), 100_000) },
]
import { mb as mbFn, secs as secsFn } from '../../../../src/shared/sync/progress.ts'
const mbCases = [0, 1023, 1024, 1536, 1024 * 1024, 5_500_000, 10 * 1024 * 1024, 15 * 1024 * 1024].map((b) => ({
  bytes: b,
  want: mbFn(b),
}))
const secsCases = [0, 999, 1000, 4200, 59_999, 60_000, 90_000, 3_661_000].map((ms) => ({ ms, want: secsFn(ms) }))
const lineCases = [
  { p: P({ done: 30, total: 120, bytesDone: 3 << 20, bytesTotal: 12 << 20 }), now: 4000, want: progressLine(P({ done: 30, total: 120, bytesDone: 3 << 20, bytesTotal: 12 << 20 }), 4000) },
  { p: P({ stage: 'comparing' }), now: 4000, want: progressLine(P({ stage: 'comparing' }), 4000) },
  { p: P({ stage: 'uploading', done: 1, total: 2, bytesDone: 1024, bytesTotal: 2048 }), now: 4000, want: progressLine(P({ stage: 'uploading', done: 1, total: 2, bytesDone: 1024, bytesTotal: 2048 }), 4000) },
  { p: P({ stage: 'done' }), now: 4000, want: progressLine(P({ stage: 'done' }), 4000) },
]
const shortCases = [
  { p: P({ stage: 'comparing' }), want: progressShort(P({ stage: 'comparing' })) },
  { p: P({ done: 9, total: 10 }), want: progressShort(P({ done: 9, total: 10 })) },
  { p: P({ stage: 'applying' }), want: progressShort(P({ stage: 'applying' })) },
]
const runCases = [
  { r: { at: 1, ms: 4200, pulled: 12, pushed: 3, merged: 0, moved: 2, deleted: 0, conflicts: 1 }, want: runLine({ at: 1, ms: 4200, pulled: 12, pushed: 3, merged: 0, moved: 2, deleted: 0, conflicts: 1 }) },
  { r: { at: 1, ms: 300, pulled: 0, pushed: 0, merged: 0, moved: 0, deleted: 0, conflicts: 0 }, want: runLine({ at: 1, ms: 300, pulled: 0, pushed: 0, merged: 0, moved: 0, deleted: 0, conflicts: 0 }) },
  { r: { at: 1, ms: 4200, pulled: 12, pushed: 3, merged: 0, moved: 2, deleted: 0, conflicts: 1, error: 'offline' }, want: runLine({ at: 1, ms: 4200, pulled: 12, pushed: 3, merged: 0, moved: 2, deleted: 0, conflicts: 1, error: 'offline' }) },
  { r: { at: 1, ms: 4200, pulled: 0, pushed: 0, merged: 1, moved: 0, deleted: 2, conflicts: 3 }, want: runLine({ at: 1, ms: 4200, pulled: 0, pushed: 0, merged: 1, moved: 0, deleted: 2, conflicts: 3 }) },
]
let pushRuns: { at: number; ms: number; pulled: number; pushed: number; merged: number; moved: number; deleted: number; conflicts: number }[] = []
const baseRun = { at: 1, ms: 4200, pulled: 12, pushed: 3, merged: 0, moved: 2, deleted: 0, conflicts: 1 }
for (let i = 0; i < RUNS_CAP + 3; i++) pushRuns = pushRun(pushRuns, { ...baseRun, at: i })
const pushRunCase = { cap: RUNS_CAP, want: pushRuns }
const runFromReportCase = (() => {
  const r = { pulled: 12, pushed: 3, merged: 1, moved: 2, deleted: 0, conflicts: ['a.md', 'b.md'], changed_local: [], moved_local: [], adopted: 0, trashed: 0, deferred: 0, resumed: 0 } as never
  return { at: 1000, ms: 1234, want: runFromReport(r, 1000, 1234) }
})()
const cleanProgressCases = [
  { x: { stage: 'nope' }, now: 1, want: cleanProgress({ stage: 'nope' }, 1) },
  { x: null, now: 1, want: cleanProgress(null, 1) },
  {
    x: {
      stage: 'uploading',
      done: 2,
      total: 4,
      bytesDone: -5,
      startedAt: 3_600_000 + 1000,
      stageAt: 3_600_000 + 3000,
      sentAt: 3_600_000 + 5000,
      current: 'x'.repeat(999),
    },
    now: 10_000,
    want: cleanProgress(
      {
        stage: 'uploading',
        done: 2,
        total: 4,
        bytesDone: -5,
        startedAt: 3_600_000 + 1000,
        stageAt: 3_600_000 + 3000,
        sentAt: 3_600_000 + 5000,
        current: 'x'.repeat(999),
      },
      10_000
    ),
  },
  { x: { stage: 'finding', done: 0, total: 0, sentAt: 50 }, now: 100, want: cleanProgress({ stage: 'finding', done: 0, total: 0, sentAt: 50 }, 100) },
]
// Canonical show of a LiveProgress — mirrored by the Blood side.
const lpShow = (p: { stage: string; done: number; total: number; bytesDone: number; bytesTotal: number; current?: string; startedAt: number; stageAt: number; at: number }): string =>
  `${p.stage}|${p.done}|${p.total}|${p.bytesDone}|${p.bytesTotal}|${p.current ?? '-'}|${p.startedAt}|${p.stageAt}|${p.at}`
const cleanRunCases = [
  { x: { pulled: 3, ms: 'x', error: 'e'.repeat(500) }, now: 5, want: cleanRun({ pulled: 3, ms: 'x', error: 'e'.repeat(500) }, 5) },
  { x: null, now: 5, want: cleanRun(null, 5) },
  { x: 'text', now: 5, want: cleanRun('text', 5) },
  { x: { at: 4, ms: 9 }, now: 5, want: cleanRun({ at: 4, ms: 9 }, 5) },
  { x: { at: 99_999_999 }, now: 5, want: cleanRun({ at: 99_999_999 }, 5) },
]
const runShow = (r: { at: number; ms: number; pulled: number; pushed: number; merged: number; moved: number; deleted: number; conflicts: number; error?: string }): string =>
  `${r.at}|${r.ms}|${r.pulled}|${r.pushed}|${r.merged}|${r.moved}|${r.deleted}|${r.conflicts}|${r.error ?? '-'}`

// ===========================================================================
// log
// ===========================================================================

const baseEntry: SyncLogEntry = { at: 1, peer: 'Mac', kind: 'sync' }
const summarizeCases = [
  { e: baseEntry, want: summarize(baseEntry) },
  { e: { ...baseEntry, pulled: 12, pushed: 3 }, want: summarize({ ...baseEntry, pulled: 12, pushed: 3 }) },
  { e: { ...baseEntry, pulled: 1, conflicts: ['a.md', 'b.md'] }, want: summarize({ ...baseEntry, pulled: 1, conflicts: ['a.md', 'b.md'] }) },
  { e: { ...baseEntry, kind: 'error', message: 'boom' }, want: summarize({ ...baseEntry, kind: 'error', message: 'boom' }) },
  { e: { ...baseEntry, kind: 'heal', message: 'merged 1 folder(s)' }, want: summarize({ ...baseEntry, kind: 'heal', message: 'merged 1 folder(s)' }) },
  { e: { at: 1, peer: 'Pixel', kind: 'apply', files: 3, message: '3 file change(s) from Pixel' }, want: summarize({ at: 1, peer: 'Pixel', kind: 'apply', files: 3, message: '3 file change(s) from Pixel' }) },
  { e: { at: 1, peer: 'Pixel', kind: 'apply', files: 1, message: '1 file change(s) from Pixel' }, want: summarize({ at: 1, peer: 'Pixel', kind: 'apply', files: 1, message: '1 file change(s) from Pixel' }) },
  { e: { ...baseEntry, kind: 'apply', files: 2, peer: '', message: 'm' }, want: summarize({ ...baseEntry, kind: 'apply', files: 2, peer: '', message: 'm' }) },
  { e: { ...baseEntry, merged: 2, moved: 1, deleted: 3 }, want: summarize({ ...baseEntry, merged: 2, moved: 1, deleted: 3 }) },
  { e: { ...baseEntry, kind: 'hold', message: '15 files' }, want: summarize({ ...baseEntry, kind: 'hold', message: '15 files' }) },
  { e: { ...baseEntry, kind: 'sync', pulled: 0, message: 'slow network' }, want: summarize({ ...baseEntry, kind: 'sync', pulled: 0, message: 'slow network' }) },
]
// Canonical show of a SyncLogEntry — mirrored by the Blood side.
const entryShow = (e: SyncLogEntry): string =>
  `${e.at}|${e.peer}|${e.kind}|${e.pulled ?? '-'}|${e.pushed ?? '-'}|${e.merged ?? '-'}|${(e.conflicts ?? []).join(',')}|${e.deleted ?? '-'}|${e.moved ?? '-'}|${e.ms ?? '-'}|${e.stageMs ? Object.entries(e.stageMs).map(([k, x]) => `${k}:${x}`).join(',') : '-'}|${e.message ?? '-'}|${e.files ?? '-'}|${e.repeat ?? '-'}`

let cappedLog: SyncLogEntry[] = []
for (let i = 0; i < SYNC_LOG_CAP + 10; i++) cappedLog = appendCapped(cappedLog, { ...baseEntry, at: i })
const appendCappedCase = { cap: SYNC_LOG_CAP, want: cappedLog }

const applyEntry = (at: number, files: number, peer = 'Pixel'): SyncLogEntry => ({
  at,
  peer,
  kind: 'apply',
  files,
  message: `${files} file change(s) from ${peer}`,
})
let collapsed1: SyncLogEntry[] = []
collapsed1 = appendCollapsed(collapsed1, applyEntry(1000, 10))
collapsed1 = appendCollapsed(collapsed1, applyEntry(2000, 11))
collapsed1 = appendCollapsed(collapsed1, applyEntry(3000, 23))
collapsed1 = appendCollapsed(collapsed1, applyEntry(4000, 1, 'Other'))
collapsed1 = appendCollapsed(collapsed1, applyEntry(4000 + 10 * 60_000, 2, 'Other'))
const collapsed1Case = collapsed1

let collapsed2: SyncLogEntry[] = []
collapsed2 = appendCollapsed(collapsed2, { ...baseEntry, at: 1, kind: 'error', message: 'offline' })
collapsed2 = appendCollapsed(collapsed2, { ...baseEntry, at: 2, kind: 'error', message: 'offline' })
collapsed2 = appendCollapsed(collapsed2, { ...baseEntry, at: 3 })
collapsed2 = appendCollapsed(collapsed2, { ...baseEntry, at: 4 })
collapsed2 = appendCollapsed(collapsed2, { ...baseEntry, at: 5, pulled: 2 })
collapsed2 = appendCollapsed(collapsed2, { ...baseEntry, at: 6, pulled: 2 })
const collapsed2Case = collapsed2

let collapsed3: SyncLogEntry[] = []
collapsed3 = appendCollapsed(collapsed3, { ...baseEntry, at: 1, stageMs: { finding: 80, comparing: 150 } })
collapsed3 = appendCollapsed(collapsed3, { ...baseEntry, at: 2, stageMs: { finding: 120, downloading: 300 } })
collapsed3 = appendCollapsed(collapsed3, { ...baseEntry, at: 3 })
const collapsed3Case = collapsed3

const shortErrorCases = [
  { err: 'a\nb', want: shortError(new Error('a\nb')) },
  { err: 'x'.repeat(500), want: shortError('x'.repeat(500)) },
  { err: 'multi\nline\ncap', want: shortError('multi\nline\ncap') },
]

// ===========================================================================
// wire: every endpoint through the real createHandler (fixed everything)
// ===========================================================================

const KEY = hex(new Uint8Array(32).fill(0x2a))
// Deterministic BUT distinct per call: one fixed nonce would trip the replay
// guard (seen nonces), so the last byte counts up. Call order is fixed.
let nonce_seq = 0
const fixedRandom = (n: number): Uint8Array => {
  const out = new Uint8Array(n).fill(0x7f)
  if (n > 0) {
    out[n - 1] = nonce_seq % 251
    nonce_seq += 1
  }
  return out
}
const NOW = 1000
const PEER = 'phone-abcdef12'

const macFs = new MemFs({
  'work/a.md': '# A\n\none\n',
  'assets/x.bin': 'BIN',
  'daily/2026-10-08.md': '# d\n\n## 09:00\n\nmac\n',
  '工作/笔记.md': 'héllo 🐙\n',
})
const peers = new Map<string, PeerRecord>()
peers.set(PEER, { id: PEER, name: 'Pixel', key: toBase64(bytes(KEY)), pairedAt: 0 })
let pendingKey: Uint8Array | null = null
let pendingExp = 0
const changed: string[] = []
const handle = createHandler({
  device: { id: 'mac-1234567890', name: 'Mac' },
  fs: macFs,
  random: fixedRandom,
  getPeer: async (id) => peers.get(id) ?? null,
  pending: () => (pendingKey ? { key: pendingKey, exp: pendingExp } : null),
  addPeer: async (p) => {
    peers.set(p.id, p)
    pendingKey = null
  },
  touchPeer: (id) => {
    const p = peers.get(id)
    if (p) p.lastSync = NOW
  },
  changed: (ps) => changed.push(...ps),
  now: () => NOW,
})

const reqSeal = (body: unknown, path: string, peer = PEER): string =>
  sealJson(keyBytes(), body, aad('req', path, peer), fixedRandom, NOW)
function keyBytes(): Uint8Array {
  return bytes(KEY)
}

interface WireSample {
  name: string
  method: string
  path: string
  peer: string | null
  req: string // the request body the client sends (sealed)
  reqPlain: string // its unsealed JSON (what the Blood side must encode)
  status: number
  sealed: string // the response bytes (nonce‖ct‖tag base64)
  plain: string // its unsealed JSON ('' for non-sealed replies)
}

const samples: WireSample[] = []
const addSample = async (
  name: string,
  method: string,
  path: string,
  peer: string | null,
  reqBody: unknown,
  sealReq: boolean
): Promise<void> => {
  const reqPlain = sealReq ? JSON.stringify(reqBody) : ''
  const req = sealReq ? reqSeal(reqBody, path, peer ?? PEER) : ''
  const r = await handle(method, path, peer, req)
  let plain = r.body
  if (r.status === 200 && r.type === 'text/plain' && req) {
    try {
      plain = JSON.stringify(openJson(bytes(KEY), r.body, aad('res', path, peer ?? PEER)).body)
    } catch {
      plain = r.body
    }
  }
  if (method === 'GET' && path === '/v1/hello') plain = r.body
  samples.push({ name, method, path, peer, req, reqPlain, status: r.status, sealed: r.body, plain })
}

// hello (plain JSON, no seal)
{
  const r = await handle('GET', '/v1/hello', null, '')
  samples.push({ name: 'hello', method: 'GET', path: '/v1/hello', peer: null, req: '', reqPlain: '', status: r.status, sealed: r.body, plain: r.body })
}
// pair: pending key on screen, phone proves it
{
  const pairKey = bytes(hex(new Uint8Array(32).fill(0x5c)))
  pendingKey = pairKey
  pendingExp = NOW + 60_000
  const r = await handle('POST', '/v1/pair', 'phone-newpeer', sealJson(pairKey, { name: 'Pixel 9' }, aad('req', '/v1/pair', 'phone-newpeer'), fixedRandom, NOW))
  const plain = JSON.stringify(openJson(pairKey, r.body, aad('res', '/v1/pair', 'phone-newpeer')).body)
  samples.push({
    name: 'pair',
    method: 'POST',
    path: '/v1/pair',
    peer: 'phone-newpeer',
    req: sealJson(pairKey, { name: 'Pixel 9' }, aad('req', '/v1/pair', 'phone-newpeer'), fixedRandom, NOW),
    reqPlain: JSON.stringify({ name: 'Pixel 9' }),
    status: r.status,
    sealed: r.body,
    plain,
  })
  // reused code → pending gone → 403
  const r2 = await handle('POST', '/v1/pair', 'phone-newpeer2', sealJson(pairKey, { name: 'B' }, aad('req', '/v1/pair', 'phone-newpeer2'), fixedRandom, NOW))
  samples.push({ name: 'pair-reused', method: 'POST', path: '/v1/pair', peer: 'phone-newpeer2', req: '', reqPlain: '', status: r2.status, sealed: r2.body, plain: r2.body })
  pendingKey = null
}
await addSample('manifest', 'POST', '/v1/manifest', PEER, {}, true)
await addSample('get', 'POST', '/v1/get', PEER, { paths: ['work/a.md', 'assets/x.bin', '工作/笔记.md', 'gone.md'] }, true)
{
  const aHash = sha256(utf8Encode('# A\n\none\n'))
  const dHash = sha256(utf8Encode('# d\n\n## 09:00\n\nmac\n'))
  const wBytes = utf8Encode('# P\n')
  await addSample(
    'apply',
    'POST',
    '/v1/apply',
    PEER,
    {
      moves: [{ from: 'work/a.md', to: 'work/A.md' }],
      writes: [
        { path: 'inbox/p.md', data: toBase64(wBytes), hash: sha256(wBytes), expect: aHash },
        { path: 'inbox/q.md', data: toBase64(utf8Encode('Q\n')), hash: sha256(utf8Encode('Q\n')), expect: 'deadbeef' },
      ],
      deletes: ['daily/2026-10-08.md', 'assets/x.bin'],
      deleteExpect: { 'daily/2026-10-08.md': dHash, 'assets/x.bin': 'cafe' },
    },
    true
  )
}
await addSample('chunk', 'POST', '/v1/chunk', PEER, { path: 'assets/x.bin', offset: 1, length: 2 }, true)
await addSample('chunk-gone', 'POST', '/v1/chunk', PEER, { path: 'gone.md', offset: 0, length: 4 }, true)
await addSample('chunk-bad', 'POST', '/v1/chunk', PEER, { path: '../escape.md', offset: 0, length: 4 }, true)
{
  // put: probe, then a complete upload, then an expect-deferred upload
  const big = utf8Encode('HELLO WORLD')
  const bigHash = sha256(big)
  await addSample('put-probe', 'POST', '/v1/put', PEER, { path: 'assets/big.txt', hash: bigHash, size: big.length, offset: -1 }, true)
  await addSample('put-part', 'POST', '/v1/put', PEER, { path: 'assets/big.txt', hash: bigHash, size: big.length, offset: 0, data: toBase64(big.subarray(0, 5)) }, true)
  await addSample('put-rest', 'POST', '/v1/put', PEER, { path: 'assets/big.txt', hash: bigHash, size: big.length, offset: 5, data: toBase64(big.subarray(5)) }, true)
  await addSample('put-damaged', 'POST', '/v1/put', PEER, { path: 'assets/dmg.txt', hash: sha256(utf8Encode('ZZZ')), size: 3, offset: 0, data: toBase64(utf8Encode('QQQ')) }, true)
  await addSample(
    'put-expect',
    'POST',
    '/v1/put',
    PEER,
    { path: 'work/a.md', hash: sha256(utf8Encode('moved\n')), size: 6, offset: 0, data: toBase64(utf8Encode('moved\n')), expect: 'cafe' },
    true
  )
}
await addSample(
  'progress',
  'POST',
  '/v1/progress',
  PEER,
  { progress: { stage: 'downloading', done: 1, total: 2, bytesDone: 0, bytesTotal: 0, current: 'work/a.md', startedAt: 0, stageAt: 0, sentAt: NOW } },
  true
)
await addSample(
  'done',
  'POST',
  '/v1/done',
  PEER,
  { summary: { at: NOW - 1, ms: 1234, pulled: 2, pushed: 1, merged: 0, moved: 0, deleted: 0, conflicts: 0 } },
  true
)
await addSample('done-bare', 'POST', '/v1/done', PEER, {}, true)
// status paths
{
  const r = await handle('DELETE', '/v1/manifest', PEER, '')
  samples.push({ name: 'method-405', method: 'DELETE', path: '/v1/manifest', peer: PEER, req: '', reqPlain: '', status: r.status, sealed: r.body, plain: r.body })
  const r2 = await handle('POST', '/v1/manifest', 'short', '')
  samples.push({ name: 'peer-400', method: 'POST', path: '/v1/manifest', peer: 'short', req: '', reqPlain: '', status: r2.status, sealed: r2.body, plain: r2.body })
  const r3 = await handle('POST', '/v1/manifest', 'other-phone-123', reqSeal({}, '/v1/manifest'))
  samples.push({ name: 'unknown-peer-401', method: 'POST', path: '/v1/manifest', peer: 'other-phone-123', req: reqSeal({}, '/v1/manifest'), reqPlain: '{}', status: r3.status, sealed: r3.body, plain: r3.body })
  const r4 = await handle('POST', '/v1/nope', PEER, reqSeal({}, '/v1/nope'))
  samples.push({ name: 'not-found-404', method: 'POST', path: '/v1/nope', peer: PEER, req: reqSeal({}, '/v1/nope'), reqPlain: '{}', status: r4.status, sealed: r4.body, plain: r4.body })
  // stale ts: sealed with ts outside the skew window
  const stale = sealJson(bytes(KEY), {}, aad('req', '/v1/manifest', PEER), fixedRandom, NOW - 10 * 60_000)
  const r5 = await handle('POST', '/v1/manifest', PEER, stale)
  samples.push({ name: 'stale-401', method: 'POST', path: '/v1/manifest', peer: PEER, req: stale, reqPlain: '{}', status: r5.status, sealed: r5.body, plain: r5.body })
  // bad seal: encrypted under another key
  const bad = sealJson(bytes(hex(new Uint8Array(32).fill(0x5c))), {}, aad('req', '/v1/manifest', PEER), fixedRandom, NOW)
  const r6 = await handle('POST', '/v1/manifest', PEER, bad)
  samples.push({ name: 'bad-seal-401', method: 'POST', path: '/v1/manifest', peer: PEER, req: bad, reqPlain: '{}', status: r6.status, sealed: r6.body, plain: r6.body })
}

// ===========================================================================
// output
// ===========================================================================

const out = {
  compat: { pvCases, compatCases, outdatedCases, labelCases, incompatBodyCases, parseIncompatCases, versionHeadersCase },
  progress: { percentCases, etaCases, mbCases, secsCases, lineCases, shortCases, runCases, pushRunCase, runFromReportCase, cleanProgressCases, cleanRunCases },
  log: { summarizeCases, appendCappedCase, collapsed1Case, collapsed2Case, collapsed3Case, shortErrorCases },
  wire: { samples, changed },
}
await Bun.write(new URL('./wire_vectors.json', import.meta.url), JSON.stringify(out, null, 1) + '\n')
console.log('wire_vectors.json written (' + samples.length + ' wire samples)')

// --- wire.blood.txt ---------------------------------------------------------
let b = ''
b += `// Wire parity vectors — GENERATED by fixtures/sync/capture_wire.ts from the\n`
b += `// TypeScript oracle. Do not edit by hand.\n\n`

b += `pub struct VecPeerVersionCase {\n    pub x: Option<str>,\n    pub x_min: Option<str>,\n    pub x_v: Option<str>,\n    pub want_protocol: u64,\n    pub want_min_peer: u64,\n}\n\n`
b += `pub fn vector_peer_version() -> Vec<VecPeerVersionCase> {\n    let v = Vec.new<VecPeerVersionCase>()\n`
for (const c of pvCases) {
  const prot = 'protocol' in (c.x ?? {}) ? (c.x as X).protocol : undefined
  const minp = 'minPeer' in (c.x ?? {}) ? (c.x as X).minPeer : undefined
  const vv = 'v' in (c.x ?? {}) ? (c.x as X).v : undefined
  // Raw header text: the Blood side parses with its own int-header rules.
  const lit = (u: unknown): string => (u === undefined ? 'Option.None' : `Option.Some(${q(String(u))})`)
  b += `    v.push(VecPeerVersionCase { x: ${lit(prot)}, x_min: ${lit(minp)}, x_v: ${lit(vv)}, want_protocol: ${c.want.protocol}, want_min_peer: ${c.want.minPeer} })\n`
}
b += '    return v\n}\n\n'

b += `@derive(std.Eq)\npub struct VecCompatCase {\n    pub sp: u64,\n    pub sm: u64,\n    pub pp: u64,\n    pub pm: u64,\n    pub want: str,\n}\n\n`
b += `pub fn vector_compat() -> Vec<VecCompatCase> {\n    let v = Vec.new<VecCompatCase>()\n`
for (const c of compatCases)
  b += `    v.push(VecCompatCase { sp: ${c.self.protocol}, sm: ${c.self.minPeer}, pp: ${c.peer.protocol}, pm: ${c.peer.minPeer}, want: ${q(c.want)} })\n`
b += '    return v\n}\n\n'

b += `@derive(std.Eq)\npub struct VecOutdatedCase {\n    pub side: str,\n    pub c: str,\n    pub want: Option<str>,\n}\n\n`
b += `pub fn vector_outdated() -> Vec<VecOutdatedCase> {\n    let v = Vec.new<VecOutdatedCase>()\n`
for (const c of outdatedCases)
  b += `    v.push(VecOutdatedCase { side: ${q(c.side)}, c: ${q(c.c)}, want: ${c.want === null ? 'Option.None' : `Option.Some(${q(c.want)})`} })\n`
b += '    return v\n}\n\n'

b += `pub struct VecParseIncompatCase {\n    pub body: str,\n    pub want: Option<str>,\n}\n\n`
b += `pub fn vector_parse_incompatible() -> Vec<VecParseIncompatCase> {\n    let v = Vec.new<VecParseIncompatCase>()\n`
for (const c of parseIncompatCases)
  b += `    v.push(VecParseIncompatCase { body: ${q(c.body)}, want: ${c.want === null ? 'Option.None' : `Option.Some(${q(c.want)})`} })\n`
b += '    return v\n}\n\n'

// progress
b += `pub struct VecPercentCase {\n    pub p: str,\n    pub want: Option<u64>,\n}\n\n`
b += `pub fn vector_percent() -> Vec<VecPercentCase> {\n    let v = Vec.new<VecPercentCase>()\n`
for (const c of percentCases)
  b += `    v.push(VecPercentCase { p: ${q(pShow(c.p))}, want: ${c.want === null ? 'Option.None' : `Option.Some(${c.want})`} })\n`
b += '    return v\n}\n\n'

b += `pub struct VecEtaCase {\n    pub p: str,\n    pub now: u64,\n    pub want: Option<u64>,\n}\n\n`
b += `pub fn vector_eta() -> Vec<VecEtaCase> {\n    let v = Vec.new<VecEtaCase>()\n`
for (const c of etaCases)
  b += `    v.push(VecEtaCase { p: ${q(pShow(c.p))}, now: ${c.now}, want: ${c.want === null ? 'Option.None' : `Option.Some(${c.want})`} })\n`
b += '    return v\n}\n\n'

b += `pub struct VecMbCase {\n    pub bytes: u64,\n    pub want: str,\n}\n\n`
b += `pub fn vector_mb() -> Vec<VecMbCase> {\n    let v = Vec.new<VecMbCase>()\n`
for (const c of mbCases) b += `    v.push(VecMbCase { bytes: ${c.bytes}, want: ${q(c.want)} })\n`
b += '    return v\n}\n\n'

b += `pub struct VecSecsCase {\n    pub ms: u64,\n    pub want: str,\n}\n\n`
b += `pub fn vector_secs() -> Vec<VecSecsCase> {\n    let v = Vec.new<VecSecsCase>()\n`
for (const c of secsCases) b += `    v.push(VecSecsCase { ms: ${c.ms}, want: ${q(c.want)} })\n`
b += '    return v\n}\n\n'

b += `pub struct VecLineCase {\n    pub p: str,\n    pub now: u64,\n    pub want: str,\n}\n\n`
b += `pub fn vector_progress_lines() -> Vec<VecLineCase> {\n    let v = Vec.new<VecLineCase>()\n`
for (const c of lineCases) b += `    v.push(VecLineCase { p: ${q(pShow(c.p))}, now: ${c.now}, want: ${q(c.want)} })\n`
b += '    return v\n}\n\n'

b += `pub struct VecRunLineCase {\n    pub r: str,\n    pub want: str,\n}\n\n`
b += `pub fn vector_run_lines() -> Vec<VecRunLineCase> {\n    let v = Vec.new<VecRunLineCase>()\n`
for (const c of runCases) b += `    v.push(VecRunLineCase { r: ${q(runShow(c.r))}, want: ${q(c.want)} })\n`
b += '    return v\n}\n\n'

b += `pub const VECTOR_PUSH_RUN_WANT: str = ${q(pushRuns.map(runShow).join(';'))}\n`
b += `pub const VECTOR_RUNS_CAP: u64 = ${RUNS_CAP}u64\n\n`

b += `pub struct VecCleanRunCase {\n    pub x: str,\n    pub now: u64,\n    pub want: Option<str>,\n}\n\n`
b += `pub fn vector_clean_run() -> Vec<VecCleanRunCase> {\n    let v = Vec.new<VecCleanRunCase>()\n`
for (const c of cleanRunCases) {
  const xJson = c.x === null ? 'null' : JSON.stringify(c.x)
  const want = c.want === null ? 'Option.None' : `Option.Some(${q(runShow(c.want))})`
  b += `    v.push(VecCleanRunCase { x: ${q(xJson)}, now: ${c.now}, want: ${want} })\n`
}
b += '    return v\n}\n\n'

b += `pub struct VecCleanProgressCase {\n    pub x: str,\n    pub now: u64,\n    pub want: Option<str>,\n}\n\n`
b += `pub fn vector_clean_progress() -> Vec<VecCleanProgressCase> {\n    let v = Vec.new<VecCleanProgressCase>()\n`
for (const c of cleanProgressCases) {
  const xJson = c.x === null ? 'null' : JSON.stringify(c.x)
  const want = c.want === null ? 'Option.None' : `Option.Some(${q(lpShow(c.want))})`
  b += `    v.push(VecCleanProgressCase { x: ${q(xJson)}, now: ${c.now}, want: ${want} })\n`
}
b += '    return v\n}\n\n'

// log
b += `pub struct VecSummarizeCase {\n    pub e: str,\n    pub want: str,\n}\n\n`
b += `pub fn vector_summarize() -> Vec<VecSummarizeCase> {\n    let v = Vec.new<VecSummarizeCase>()\n`
for (const c of summarizeCases) b += `    v.push(VecSummarizeCase { e: ${q(entryShow(c.e))}, want: ${q(c.want)} })\n`
b += '    return v\n}\n\n'

const logSeqs = [
  { name: 'CAPPED', entries: cappedLog, want: cappedLog },
  { name: 'COLLAPSE_APPLIES', entries: collapsed1, want: collapsed1 },
  { name: 'COLLAPSE_ERRORS', entries: collapsed2, want: collapsed2 },
  { name: 'COLLAPSE_STAGES', entries: collapsed3, want: collapsed3 },
]
for (const c of logSeqs) {
  b += `pub const VECTOR_LOG_${c.name}_ENTRIES: str = ${q(c.entries.map(entryShow).join(';'))}\n`
  b += `pub const VECTOR_LOG_${c.name}_WANT: str = ${q(c.want.map(entryShow).join(';'))}\n\n`
}

b += `pub const VECTOR_LOG_CAP: u64 = ${SYNC_LOG_CAP}u64\n\n`

b += `pub struct VecShortErrorCase {\n    pub err: str,\n    pub want: str,\n}\n\n`
b += `pub fn vector_short_error() -> Vec<VecShortErrorCase> {\n    let v = Vec.new<VecShortErrorCase>()\n`
for (const c of shortErrorCases) b += `    v.push(VecShortErrorCase { err: ${q(c.err)}, want: ${q(c.want)} })\n`
b += '    return v\n}\n\n'

// wire samples
b += `pub struct VecWireSample {\n    pub name: str,\n    pub method: str,\n    pub path: str,\n    pub peer: Option<str>,\n    pub req: str,\n    pub req_plain: str,\n    pub want_status: u16,\n    pub want_sealed: str,\n    pub want_plain: str,\n}\n\n`
b += `pub fn vector_wire_samples() -> Vec<VecWireSample> {\n    let v = Vec.new<VecWireSample>()\n`
for (const c of samples) {
  const peer = c.peer === null ? 'Option.None' : `Option.Some(${q(c.peer)})`
  b += `    v.push(VecWireSample { name: ${q(c.name)}, method: ${q(c.method)}, path: ${q(c.path)}, peer: ${peer}, req: ${q(c.req)}, req_plain: ${q(c.reqPlain)}, want_status: ${c.status}u16, want_sealed: ${q(c.sealed)}, want_plain: ${q(c.plain)} })\n`
}
b += '    return v\n}\n\n'
b += `pub const VECTOR_WIRE_CHANGED: str = ${q(changed.join(';'))}\n`

await Bun.write(new URL('./wire.blood.txt', import.meta.url), b)
console.log('wire.blood.txt written (' + b.length + ' bytes)')