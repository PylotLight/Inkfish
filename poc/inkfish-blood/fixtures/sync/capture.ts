/**
 * Sync codec golden vectors — captured from the TypeScript oracle
 * (src/shared/sync/{protocol,bytes,hash}.ts + @noble/ciphers), the same
 * sources the Mac/TS app syncs with today. Run from the repo root:
 *
 *   bun poc/inkfish-blood/fixtures/sync/capture.ts
 *
 * Writes fixtures/sync/vectors.json (checked in) and prints the Blood vector
 * block pasted into core/sync_codec_tests.blood. Deterministic: fixed keys,
 * nonces and timestamps, no wall clock.
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { PROTOCOL, aad, seal, open, sealJson, openJson, encodePairUri, decodePairUri, safeRel } from '../../../../src/shared/sync/protocol.ts'
import { sha256 } from '../../../../src/shared/sync/hash.ts'
import { toBase64, utf8Encode } from '../../../../src/shared/sync/bytes.ts'

const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
const bytes = (h: string): Uint8Array => Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)))

// --- sha256 (hash.ts) ------------------------------------------------------
const sha = ['', 'abc', 'inkfish sync — Melbourne'].map((s) => ({ data: s, hex: sha256(s) }))

// --- xchacha20poly1305 raw vectors (noble, the probe that pinned the Blood
// --- composition: HChaCha words 0..3+12..15, nonce12 = 0000‖n[16..24],
// --- poly key block 0, data blocks from counter 1) ---------------------------
const xch = [
  { key: hex(new Uint8Array(32).fill(0xab)), nonce: hex(new Uint8Array(24).fill(0x11)), aad: '', pt: '' },
  { key: hex(new Uint8Array(32).fill(0xab)), nonce: hex(new Uint8Array(24).fill(0x11)), aad: 'inkfish/1 req /v1/hello mac-1', pt: 'hello' },
  { key: hex(new Uint8Array(32).fill(0x01)), nonce: hex(new Uint8Array(24).fill(0x02)), aad: 'aad-data', pt: 'The quick brown fox jumps over the lazy dog 0123456789 abcdefghij' },
  { key: hex(new Uint8Array(32).fill(0xff)), nonce: hex(new Uint8Array(24).fill(0x7f)), aad: '', pt: 'x'.repeat(1000) },
].map((c) => ({
  ...c,
  ct: hex(xchacha20poly1305(bytes(c.key), bytes(c.nonce), utf8Encode(c.aad)).encrypt(utf8Encode(c.pt))),
}))

// --- base64 (bytes.ts toBase64) ----------------------------------------------
const b64src = [new Uint8Array(0), bytes('00112233445566778899aabbccdd'), bytes('ff'), bytes('00ff'), bytes('48656c6c6f20776f726c6421')]
const b64 = b64src.map((b) => ({ bytes: hex(b), standard: toBase64(b), url: toBase64(b, true) }))

// --- AAD strings (protocol.ts aad) --------------------------------------------
const aads = [
  { kind: 'req', path: '/v1/hello', peer: 'mac-1' },
  { kind: 'res', path: '/v1/apply', peer: 'phone-9' },
].map((c) => ({ ...c, text: new TextDecoder().decode(aad(c.kind as 'req' | 'res', c.path, c.peer)) }))

// --- sealed bodies (protocol.ts seal/open, fixed nonce) ------------------------
const KEY = hex(new Uint8Array(32).fill(0x2a))
const KEY2 = hex(new Uint8Array(32).fill(0x5c))
const fixedRandom = (_n: number) => new Uint8Array(24).fill(0x7f) // deterministic 24-byte nonce
const sealCases = [
  { key: KEY, nonce: '7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f', ad: aad('req', '/v1/hello', 'mac-1'), pt: 'hello' },
  { key: KEY2, nonce: '7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f', ad: aad('res', '/v1/manifest', 'phone-9'), pt: '{"manifest":{}}' },
  { key: KEY, nonce: '7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f', ad: aad('req', '/v1/get', 'mac-1'), pt: '' },
].map((c) => {
  const sealed = seal(bytes(c.key), utf8Encode(c.pt), c.ad, fixedRandom)
  const opened = open(bytes(c.key), sealed, c.ad)
  return { key: c.key, nonce: c.nonce, ad: new TextDecoder().decode(c.ad), pt: c.pt, sealed, plain: new TextDecoder().decode(opened.plain), nonceB64: opened.nonce }
})
// tamper: flip one bit in the last sealed byte → open must throw (checked in
// the Blood tests; the vectors pin the untampered form).
void sealCases

// --- JSON envelope (protocol.ts sealJson/openJson) ------------------------------
const ENV_AAD = aad('req', '/v1/pair', 'phone-9')
const envBody = { name: 'pixel-9' }
const envTs = 1735000000000
const envSealed = sealJson(bytes(KEY), envBody, ENV_AAD, fixedRandom, envTs)
const envOpened = openJson<{ name: string }>(bytes(KEY), envSealed, ENV_AAD)

// --- pair ticket + QR URI (protocol.ts encodePairUri/decodePairUri) -------------
const pair = {
  v: 1 as const,
  id: 'mac-018f',
  name: 'Lochy’s Mac',
  key: toBase64(bytes('2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b'), true),
  hosts: ['192.168.1.20', 'fd00::20'],
  port: 47822,
  exp: 1735000300000,
}
const pairUri = encodePairUri(pair)
const pairRound = decodePairUri(pairUri)

// --- safeRel (protocol.ts safeRel) ------------------------------------------------
const rels = ['notes/a.md', 'daily/2026-12-30.md', 'a', 'x'.repeat(1024), 'a/b/../c', '/lead.md', 'back\\slash.md', '', 'a//b', './x', 'trail/', 'a/.', 'a/..', 'x'.repeat(1025), 'ünïcøde/日.md'].map((p) => ({ p, ok: safeRel(p) }))

const vectors = {
  sha,
  xch,
  b64,
  aads,
  seals: sealCases,
  envelope: { key: KEY, ad: new TextDecoder().decode(ENV_AAD), ts: envTs, body: envBody, sealed: envSealed, openedBody: envOpened.body, openedNonce: envOpened.nonce },
  pair: { payload: pair, uri: pairUri, roundTrips: pairRound !== null },
  rels,
}

const out = JSON.stringify(vectors, null, 2) + '\n'
await Bun.write(new URL('./vectors.json', import.meta.url), out)
console.log(out.length + ' bytes → fixtures/sync/vectors.json')

// --- Blood vector block (pasted into core/sync_codec_tests.blood) ---------------
const q = (s: string): string => JSON.stringify(s)
let b = ''
b += '// Golden vectors — generated by fixtures/sync/capture.ts from the TS oracle;\n'
b += '// values live in fixtures/sync/vectors.json. Do not hand-edit the literals.\n\n'
b += 'struct VecSha { pub data: str, pub hex: str }\n'
b += 'struct VecX { pub key: str, pub nonce: str, pub aad: str, pub pt: str, pub ct: str }\n'
b += 'struct VecB64 { pub bytes: str, pub standard: str, pub url: str }\n'
b += 'struct VecSeal { pub key: str, pub nonce: str, pub ad: str, pub pt: str, pub sealed: str, pub plain: str, pub nonce_b64: str }\n'
b += 'struct VecRel { pub p: str, pub ok: bool }\n\n'
b += 'pub fn vector_sha() -> Vec<VecSha> {\n    let v = Vec.new<VecSha>()\n'
for (const s of sha) b += `    v.push(VecSha { data: ${q(s.data)}, hex: ${q(s.hex)} })\n`
b += '    return v\n}\n\n'
b += 'pub fn vector_xchacha() -> Vec<VecX> {\n    let v = Vec.new<VecX>()\n'
for (const s of xch) b += `    v.push(VecX { key: ${q(s.key)}, nonce: ${q(s.nonce)}, aad: ${q(s.aad)}, pt: ${q(s.pt)}, ct: ${q(s.ct)} })\n`
b += '    return v\n}\n\n'
b += 'pub fn vector_b64() -> Vec<VecB64> {\n    let v = Vec.new<VecB64>()\n'
for (const s of b64) b += `    v.push(VecB64 { bytes: ${q(s.bytes)}, standard: ${q(s.standard)}, url: ${q(s.url)} })\n`
b += '    return v\n}\n\n'
b += 'pub fn vector_aad() -> Vec<VecSeal> {\n    let v = Vec.new<VecSeal>()\n'
for (const s of aads) b += `    v.push(VecSeal { key: "", nonce: "", ad: ${q(s.text)}, pt: "", sealed: "", plain: "", nonce_b64: "" })\n`
b += '    return v\n}\n\n'
b += 'pub fn vector_seals() -> Vec<VecSeal> {\n    let v = Vec.new<VecSeal>()\n'
for (const s of sealCases) b += `    v.push(VecSeal { key: ${q(s.key)}, nonce: ${q(s.nonce)}, ad: ${q(s.ad)}, pt: ${q(s.pt)}, sealed: ${q(s.sealed)}, plain: ${q(s.plain)}, nonce_b64: ${q(s.nonceB64)} })\n`
b += '    return v\n}\n\n'
b += 'pub fn vector_rels() -> Vec<VecRel> {\n    let v = Vec.new<VecRel>()\n'
for (const s of rels) b += `    v.push(VecRel { p: ${q(s.p)}, ok: ${s.ok} })\n`
b += '    return v\n}\n\n'
b += `/// Envelope vector (sealJson/openJson): key ${q(KEY)}, nonce ${q('7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f')}, ts ${envTs}.\n`
b += `pub const VECTOR_ENV_KEY: str = ${q(KEY)}\n`
b += `pub const VECTOR_ENV_NONCE: str = ${q('7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f')}\n`
b += `pub const VECTOR_ENV_AAD: str = ${q(new TextDecoder().decode(ENV_AAD))}\n`
b += `pub const VECTOR_ENV_TS: u64 = ${envTs}u64\n`
b += `pub const VECTOR_ENV_BODY: str = ${q(JSON.stringify(envBody))}\n`
b += `pub const VECTOR_ENV_SEALED: str = ${q(envSealed)}\n\n`
b += `/// Pair vector (encodePairUri/decodePairUri).\n`
b += `pub const VECTOR_PAIR_URI: str = ${q(pairUri)}\n`
b += `pub const VECTOR_PAIR_ID: str = ${q(pair.id)}\n`
b += `pub const VECTOR_PAIR_NAME: str = ${q(pair.name)}\n`
b += `pub const VECTOR_PAIR_KEY: str = ${q(pair.key)}\n`
b += `pub const VECTOR_PAIR_PORT: u64 = ${pair.port}u64\n`
b += `pub const VECTOR_PAIR_EXP: u64 = ${pair.exp}u64\n`
await Bun.write(new URL('./vectors.blood.txt', import.meta.url), b)
console.log('Blood block → fixtures/sync/vectors.blood.txt (' + b.length + ' bytes)')
