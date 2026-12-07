# Inkfish sync — Mac ↔ Android, peer-to-peer, no server

Status: **v1 implemented** (LAN only), 2026-10-08.

## What shipped in v1 (read this first)

v1 uses a **sealed HTTP transport on the LAN** instead of iroh, so Android
needs no Rust/native networking module and the whole protocol is shared,
tested TypeScript (`src/shared/sync/`):

- **Mac** (`src/main/sync.ts`) listens on port 47821 (0.0.0.0). It only
  serves files and applies changes; it never initiates.
- **Phone** (`android/src/lib/syncing.tsx`) drives every session: launch,
  foreground, ~4 s after local edits, going to background, and _Sync now_.
- **Pairing**: Mac › Settings › Sync › _Show pairing code_ → QR
  `inkfish://pair?d=…` with Mac id, name, LAN IPs, port, a fresh 32-byte
  key and a 5-minute expiry. The phone scans (`expo-camera`), proves the key
  on `/v1/pair`, and that key becomes the phone's sync key. One code, one
  phone. Mac stores keys via `safeStorage` (Keychain).
- **Security**: every request/response body is XChaCha20-Poly1305 sealed
  (`@noble/ciphers`) with that key, AAD binds direction + endpoint + phone id,
  timestamps ±5 min plus a nonce cache stop replays. Unknown phones get only
  `/v1/hello` (id + name). Android allows cleartext HTTP for this
  (`expo-build-properties`), the content is still encrypted.
- **Discovery**: last good IP → QR IPs → sweep of those /24s for the Mac's
  id on `/v1/hello`. No mDNS needed.
- **Endpoints**: `GET /v1/hello`, `POST /v1/pair | manifest | get | apply | done`.
- **Handshake** (`src/shared/sync/compat.ts`): `/v1/hello` carries `protocol` + `minPeer`;
  the phone sends `x-inkfish-protocol` / `x-inkfish-min-peer` on every POST. Missing = protocol 1.
  If one side is too old the Mac answers `426 incompatible:<mac|phone>:…` and the badges say
  "update phone" / "update Mac" (the phone also checks the hello before syncing).
- **State**: the phone keeps the per-Mac base manifest, base note texts and deletion
  tombstones in `inkfish/.sync/<macId>/`; the Mac is stateless apart from paired keys.
  Deletes go to trash on both sides (Mac app trash, phone `inkfish/trash/`), kept 7 days.
  Restore from Settings › Trash on either device; the restored file syncs back to the other
  (a restore gets a fresh mtime, so it reads as a deliberate new version, not a stale copy).
- **Deletion memory (tombstones)**: once a delete has synced, the base entry is gone. The phone
  remembers what it deleted (content hash + the Mac's mtime) for 90 days, so an unchanged copy
  coming back from the Mac is deleted again instead of pulled in. A copy with different content
  or mtime is an edit or an explicit restore and wins (edits beat deletes); re-creating the note
  on the phone also clears the memory. Bounded (oldest dropped past 10k entries); Repair ignores it.
  Big-deletion guard: if a run would delete ≥10 files and ≥20% of what's synced on one side,
  the phone asks first — Keep them (copied back from the side that has them), Delete everywhere,
  or Not now (nothing changes; sync pauses and asks again). In the background it always pauses.
- **Path spelling** (`src/shared/sync/paths.ts`): the Mac vault is usually on APFS (case-insensitive,
  case-preserving), Android is case-sensitive. A path that differs only by case / Unicode form is the
  same file; the phone renames its copy to the Mac's spelling (never the other way) before planning and
  again after pushing. Without this a phone `work/` vs Mac `Work/` looped forever (fixed after v0.2.13).
- **Legacy duplicate copies**: copies left by older sync versions are cleaned up only when they are
  byte-identical to the original or another older copy. New Markdown conflicts stay in the original
  note; binary conflicts may still need a separate copy because arbitrary bytes cannot hold markers.
- **Repair** (phone Settings › Sync › Repair sync): rehash everything, copy whatever either side is
  missing, never delete (except identical duplicate copies, to trash).
- **History**: back-to-back rows from the same phone (applies, identical errors, no-op syncs) collapse
  into one row with a ×N count. Android Settings › Sync details shows the latest attempt's time in
  discovery, comparison, download, apply and upload stages when those stages ran.
- **Speed**: one concurrent stat walk on the phone with a size+mtime hash cache, no second walk
  per run, notes transferred first, 3 `get` batches in flight, written as they land. Bench:
  `bun scripts/bench-sync.ts` (`--legacy` for the old walk); budget test in `perf.test.ts`.
- **Progress**: the engine emits throttled progress (≤4/s); the phone shows it (header %, drawer
  bar, Settings › Sync details) and posts it to the Mac (`/v1/progress`, ≤1/s) when the Mac's hello
  lists the `progress` feature; `/v1/done` carries a run summary. Mac popover + tray show it.
- **Resilience** (all additive — `hello.features`; the protocol number is part of the AAD so it
  only changes when the wire breaks):
  - every request retries with exponential backoff + jitter on network errors / 5xx / damaged
    replies; never on 401 / 426 / 400. Replays are safe (fresh seal each attempt, idempotent ops)
  - files ≥6 MB move in 2 MB chunks (`/v1/chunk`, `/v1/put`, feature `chunks`), kept in a partial
    store (phone `.sync/partial/`, Mac app data `sync-partials/`) so a killed app / dropped Wi-Fi /
    sleeping Mac resumes from the last chunk; verified by sha256 before anything touches the vault
  - pulls are hash-checked before they're written; the Mac verifies each write's hash; writes and
    deletes carry `expect` (what the Mac had when the phone planned) — a file edited on the Mac
    mid-sync is left for the next run's merge, never clobbered or deleted
  - the phone re-checks size/mtime before overwriting / deleting / moving a local file, so an edit
    made while a sync runs is never overwritten
  - checkpoint after downloads (base saved), so an interrupted run doesn't redo them
  - Mac applies / puts are serialized (two phones, or a retry racing its original, never interleave)
  - Mac writes are temp + fsync + rename; phone writes temp + move
  - a lost connection mid-run shows "offline" (not an error); unpair cancels a running sync
  - fault-injection tests: `src/shared/sync/resilience.test.ts`
- Tests: `src/shared/sync/e2e.test.ts` runs pairing + multi-round sync over
  the real handler with two in-memory vaults.

iroh (below) stays the plan for away-from-home sync; the engine, merge rules
and files don't change, only the transport under `Remote`.

**Decision (2026-10-08): v1 is LAN only.** No relays of any kind — iroh runs with
relays disabled and local discovery (mDNS) only, so the phone syncs when it's
on the same network as the Mac. External access (custom relay, tunnel such as
Tailscale / Cloudflare Tunnel, or n0 public relays) is a later phase.

## Goals

- Mac and phone sync **directly**. No Inkfish server, no account, no cloud copy.
- Works on the same Wi-Fi **and** away from home (phone on 5G, Mac at home).
- Files stay the source of truth: the `.md` + `assets/` tree on each device is
  what syncs. No database is ever authoritative.
- End-to-end encrypted, paired devices only.
- Never lose a word: concurrent edits merge, and when they can't, both copies survive.

## The honest constraint

Two devices behind home/mobile NAT can't find each other with literally zero
third parties. Something has to broker the first packet. The options are:

| Option                                                        | Who runs it | What it sees                       | Works away from home                                                    |
| ------------------------------------------------------------- | ----------- | ---------------------------------- | ----------------------------------------------------------------------- |
| LAN only (mDNS)                                               | nobody      | nothing                            | no                                                                      |
| Public relay (n0's free iroh relays)                          | number0     | encrypted QUIC only, never content | yes                                                                     |
| Your own relay (`iroh-relay` on a VPS / home box / Tailscale) | you         | encrypted QUIC only                | yes                                                                     |
| Relay **inside the Mac app**                                  | you         | nothing new                        | only if the Mac is publicly reachable (port-forward / Tailscale Funnel) |

The relay is only used to hole-punch and as a fallback pipe. iroh upgrades to a
direct UDP path whenever the network allows (most home routers do), so in
practice the relay carries little or nothing.

**Decision:** v1 ships **LAN only** — iroh endpoint with an empty RelayMap and
mDNS local discovery; the pairing ticket carries only LAN addresses. Nothing
leaves the network.

**Later — external / tunnel support** (Settings › Sync › Away from home):

- _Tunnel_: Mac reachable through Tailscale (tailnet IP / MagicDNS) or a
  Cloudflare/ngrok-style tunnel; phone dials the Mac's tunnel address directly.
  Simplest for a personal setup, no relay needed.
- _Custom relay_: user's own `iroh-relay` (VPS/home server) added to the RelayMap.
- _Public relay_: n0 preset, opt-in only.
  An "inbuilt relay" on the Mac only helps when the Mac is publicly reachable,
  which the tunnel option already covers.

## Transport: iroh 1.0

iroh (n0.computer) shipped 1.0 in June 2026 with official bindings that cover
both our runtimes:

- **Mac (Electron main):** `@number0/iroh` — napi-rs, prebuilt `darwin-arm64`
  binary, Node ≥ 20.3. napi is ABI-stable, so no electron-rebuild per Electron bump.
- **Android:** `computer.iroh:iroh` on Maven Central (uniffi Kotlin). Wrapped in
  a small **Expo Module** (Kotlin) that exposes `bind / connect(ticket) /
accept / openBi / read / write / close` to JS. Needs the dev-client/APK build
  we already have (not Expo Go).

Why iroh: dial by public key (not IP), QUIC + TLS 1.3 to that key, hole punching,
local discovery, relay fallback, multipath when Wi-Fi ↔ 5G changes mid-sync.

Rejected: libp2p (heavy, RN support poor), WebRTC (needs a signalling server
anyway), raw WebSocket on LAN (no away-from-home story), SpacetimeDB/
CouchDB-style replicas (server-shaped).

## Pairing

1. Mac › Settings › Sync › **Pair a phone** shows a QR: iroh ticket (EndpointId +
   relay URL + direct addrs) + a one-time 128-bit pairing code, valid 5 min.
2. Phone scans, connects on ALPN `inkfish/pair/1`, proves the code.
3. Both store the other's EndpointId (ed25519 public key) + a device name in
   `.inkfish/sync/peers.json`. From then on, ALPN `inkfish/sync/1` accepts
   only known peers; unknown keys are dropped before any data is read.
4. Unpair = delete the key on either side.

Each device's iroh secret key lives in the OS keystore (macOS Keychain via
`safeStorage`, Android Keystore via `expo-secure-store`).

## Sync model: files + three-way merge

Each device keeps a small state file per peer:
`.inkfish/sync/state-<peer>.json` → `{ path: { hash, size, mtime, baseHash } }`,
where `baseHash` is the content both sides agreed on at the last sync. Base
contents for `.md` files are cached in `.inkfish/sync/base/<hash>` (text only,
tiny) so merges are possible.

A sync session:

1. **Manifest exchange** — each side sends `path → hash` for vault + staging
   (`inbox/`, `daily/`); the phone also checks its deletion memory (tombstones).
2. **Classify** each path against `baseHash`:
   - unchanged → skip
   - changed on one side → copy that version over
   - deleted on one side, untouched on the other → delete
   - changed on both → **merge** (below)
   - deleted on one, edited on the other → keep the edit (edits beat deletes)
3. **Transfer** — content-addressed by hash, so a renamed/moved file or an
   asset already present is never re-sent. Large assets stream in chunks with
   resume.
4. **Commit** — write files atomically (temp + rename), update state + base
   cache, then the Mac re-indexes changed paths (FTS) as it does for edits today.

### Merge rules

| File                  | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Notes `.md`           | Frontmatter merges per key (`tags` = union). The body uses a shared three-way merge: independent line edits merge, with a bounded whitespace-token retry for independent word edits on the same line. Truly overlapping hunks are preserved in the original note as deterministic Git-style `<<<<<<<` / `=======` / `>>>>>>>` blocks; clean changes outside the hunk are still combined. If the cached common base is missing, both whole-file versions are marked inline rather than guessing. Android and desktop receive the same byte-for-byte result, regardless of sync direction or mtime. |
| `daily/YYYY-MM-DD.md` | Append-only log: union of `## HH:MM` sections, dedupe identical, sort by time. Never conflicts.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `inbox/<id>.md`       | Ids are unique per capture; status changes are frontmatter-only → per-key merge.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `assets/**`           | Immutable, unique names → never conflict.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Folders               | Implicit from paths; a rename is delete + add of the same hash, detected and applied as a move.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Renamed notes         | A rename that also changed the note (Mac title → filename, edit + sidebar rename) is "X gone, Y new" with different hashes. The phone pairs those by text (same front matter `id`, else the same body with the title line ignored; ties stay unpaired) and applies a move plus a pull/push — or, when the other side edited X meanwhile, a move plus a three-way merge at Y, with inline markers for overlaps. Planner-side only (`renames.ts`): the Mac just sees normal `moves` + `writes`, so any Mac build works.                                                                             |

Why not a CRDT (Loro/Automerge) now: they need native or WASM bindings in
Hermes, and they want to own the document — a second source of truth next to
the `.md`. For one person on two devices, diff3 plus inline conflict markers
keeps one editable source file and is enough. A CRDT stays the upgrade path if
we ever want live co-editing.

## When sync runs

- **Mac:** listens whenever the app is running (it's already a menu-bar app).
  Watches the vault (chokidar) and pushes to connected peers after a 2 s quiet period.
- **Android:** when on Wi-Fi with a paired Mac found via mDNS: on app open, after each capture/save, pull-to-refresh, and a
  WorkManager periodic job (Android minimum 15 min; best-effort). No permanent
  background socket — battery first.
- Both: a **Sync now** button and a status line ("Synced 2 min ago" /
  "Mac not on this network").

## Android vault location (worth deciding now)

Today the Android vault is app-private (`/data/user/0/…/files/inkfish/vault`).
Letting the user pick a shared folder via the Storage Access Framework would
let Obsidian Android, file managers and backups see the same notes. Costs: SAF
I/O is slower and URI-based. Suggest: keep private by default, add "Store vault
in a folder you choose" later.

## Plan

1. **sync-core (TS, shared, no I/O):** manifest diff, classify, diff3 merge,
   daily union, frontmatter merge. Unit tests with fixture vaults. Used by
   both Mac and Android.
2. **Mac transport:** `@number0/iroh` endpoint in main, pairing QR, Settings › Sync.
3. **Android transport:** Expo Module over `computer.iroh:iroh`, QR scan
   (`expo-camera`), Settings › Sync, sync on open/capture.
4. **Hardening:** resume, big assets, WorkManager (only when on Wi-Fi), conflict UI in Inbox.
5. **Away from home:** tunnel address / custom relay / opt-in n0 relay.
6. **Later:** optional encrypted backup to the user's own storage (S3/iCloud
   Drive) as a third "peer", CRDT for live co-edit, SAF vault folder.

## Open questions

- Should the phone be able to sync with _several_ Macs (work + home)? The
  design supports N peers; UI would list them.
- Transcription: Android voice memos still transcribe on Mac after sync — Mac
  could write the transcript back into the inbox item so the phone sees it.
