# Inkfish — Blood-native Mac + Android rebuild

**Decision draft • 30 December 2026 • personal, local-first application**
  
This supersedes the 25 December Blood rewrite design in this file. The older plan is available in Git history. The new goal is a complete Blood-owned rebuild on both macOS and Android, including the sync engine. It is not a requirement to support old binaries indefinitely. Blobfish and Rowfish are paused. This is an implementation map, not a working build; no real vault, device, pairing keys, or release have been changed.

**Combined product direction:** see [Inkfish Live — Notes, Live and Scratch](INKFISH_LIVE_WORKBENCH.md). That companion design extends the native rebuild with a local code/text workbench, embedded terminal, and one shared editor engine. Its mode/storage boundaries, buffer-selection gate (Folio/Lancet/BloodNote) and implementation sequence take precedence for the desktop editor. This document remains the source of truth for the vault, Android and QR sync plan.

## 1. Decision: hybrid source adoption, not an upstream fork as the product

Keep `PylotLight/Inkfish`, its app identity, plain Markdown contract, existing UX and sync tests. Work in a new `native/` workspace alongside the current Electron/Expo app. The clean boundary is important: both platforms compile the same Blood business logic, while each has a small host. Do not rebuild the Electron/React UI in place, and do not merge two full editors.

| Candidate | What it gives us | What makes a full fork expensive |
|---|---|---|
| [Folio v0.14.0](https://github.com/mifwar/folio/tree/09646d327dd5396f6a9ce9c9289d650703430b7e) (MIT) | Working macOS Blood/Metal app shape, arbitrary Obsidian vault, inline Markdown, split views, tabs, links, images, external-file conflict guard | Desktop-only package/ObjC image and updater bridge, hardcoded PARA-style quick/daily folders, remote-image fetching, no peer sync, no Android |
| [BloodNote](https://github.com/metaforismo/bloodnote/tree/c389f5042f9c2cb1e4a4e136c842199ca2d2693a) (MIT) | UTF-8 B-tree rope, delta undo, viewport-only layout, caches, FTS5, crash-safe file operations, extensive property tests | ID-oriented file layout, desktop text measuring and UI assumptions, no Android/sync, older compiler baseline, no packaged release. **Not demonstrably abandoned:** latest inspected commit is 29 Dec 00:46 UTC and reports 250 release tests passing, not independently tested. |
| Rework existing Inkfish | Complete product and wire behavior, Android/desktop fixtures, tested conflict cases | Electron/Expo UI and TS implementation don't transfer directly to Blood |
| Entirely blank | Cleanest architecture | Needlessly rewrites editor layout, Markdown interactions, file conflict handling and many test cases |

**Choose the hybrid:** use Folio as the first runnable desktop/editor *source seed* (copy the smallest functioning path, retaining its MIT notice and upstream commit), strip its updater, branding, folder assumptions and remote resource loading. Replace its chrome with FishKit and its file owner with Inkfish vault service. Start with one document model. Use BloodNote as a targeted donor for rope, incremental layout/search and tested persistence, and Lancet as the general code/file editor candidate. Compare Folio's current buffer, Lancet's piece table and BloodNote's rope against one portable contract harness before selecting a single buffer for both Notes and Live. If adapting Folio to the pinned compiler proves harder than extracting BloodNote's pure editor core, switch the donor before expanding scope. No permanent forks of both, no dual buffers or second database of notes, and no rewriting an already functioning module merely to change its namespace.

Keep original source under a pinned `native/vendor/` or a documented import commit, with license notices and local changes in `native/THIRD_PARTY.md`. Do not add unlicensed media or unrelated upstream features. The planned standalone code editor is superseded by Inkfish Live. Notes and Live share one buffer and Markdown renderer; terminal and LSP are Live-only capabilities, never implicit Notes behavior. See the companion [workbench design](INKFISH_LIVE_WORKBENCH.md).

## 2. Concrete stack

| Layer | Selected foundation |
|---|---|
| Compiler | [Blood v0.0.26](https://github.com/anomalyco/blood/blob/v0.0.26/pkg/README.md), the version in [current Surffish lab.sh](https://github.com/PylotLight/Surffish/blob/c405269921843329ee95f53989719f7542ae4939/poc/fishkit/lab.sh); lock exact release toolchain/packages and test both platforms. Avoid tracking dev; run compiler migrations deliberately. |
| macOS | `ui`, `ui.app`, `ui.desktop`, Metal, `objc`/small native host for menu item, popovers, global shortcut, Keychain, file picker, clipboard, optional STT. Use current [FishKit guide](https://github.com/PylotLight/Surffish/blob/c405269921843329ee95f53989719f7542ae4939/poc/fishkit/FISH_APPS_GUIDE.md) and [UI review gates](https://github.com/PylotLight/Surffish/blob/c405269921843329ee95f53989719f7542ae4939/poc/fishkit/kit/ui/README.md). Fork no browser/WebKit state. Mac target Apple Silicon macOS 26 for initial personal build. |
| Android | Official [ui.android](https://github.com/anomalyco/blood/blob/v0.0.26/pkg/ui/android/README.md) + `ui` Scene, Vulkan 1.1, native font shaping/text input. Use `BloodView` hosted by a small Activity, JNI and C23 host, not Compose/React Native/Expo/WebView. `android-arm64` / `aarch64-unknown-linux-android28`, arm64-v8a, min SDK 28 (confirm user's phone). Android SDK, NDK, JDK, Gradle/apksigner; [target support](https://github.com/anomalyco/blood/blob/v0.0.26/docs/targets.md) describes cross-compile to cdylib, not staticlib. No claim that an Inkfish APK builds yet. |
| Editor | Start Folio editing behavior from pinned source; use shared Blood buffer, selection, revision/undo, Markdown `md`/existing Folio rendering with source spans, `syntax`; `ui.doc` if appropriate for smaller text fields. Compare the Folio editing model with Lancet piece table and BloodNote rope/layout in M0; keep one authoritative portable buffer. | 
| Vault | Shared Blood, UTF-8 Markdown + assets on real filesystem; path/identity/metadata, links and trash, revision-aware autosave, watcher/rescan, `walk`, `watch` where supported. |
| Index | `bsqlite` FTS5 plus `fuzzy`; local rebuildable cache, no database in sync, no shared DB writer. Prefer plain scan fallback if Android FTS build blocks UI. |
| Sync | Blood core + `http`, `std.net`/package socket facilities, `diff` 3-way merge subject to fixture parity, std JSON/Base64, SHA256 via libsodium, `schedule`/tasks with retry and cancellation. LAN HTTP encrypted payload transport from current sync v1; a single shared client/planner/server core compiled on both platforms. |
| Encryption | **libsodium** C ABI on both platforms for XChaCha20-Poly1305-IETF, SHA256, secure RNG and constant-time comparisons. Existing wire format rather than a custom cipher. macOS Keychain and Android Keystore-backed wrapping of symmetric keys. Personal app means simpler release gates, not weaker confidentiality or data loss. Blood explicitly marks its crypto/TLS pre-alpha and unaudited; avoid those for real notes while building the rest natively in Blood. [libsodium API](https://doc.libsodium.org/secret-key_cryptography/aead/chacha20-poly1305/xchacha20-poly1305_construction). |
| Pairing QR | A tiny QR generation adapter (Core Image on Mac; or [ZXing-C++](https://github.com/zxing-cpp/zxing-cpp) encoder on both); Android CameraX/Camera2 host + offline ZXing decoder, with paste-ticket/manual code fallback. QR containing secret stays local, not a web service. |
| Android platform glue | Java/Kotlin only for Activity/lifecycle, native input overlay, SAF picker/stream/permissions (persist grants), camera, sharing, Keystore, OS back/background connectivity. No business logic/merge in Java/Kotlin. Use BloodView's bridge to send typed events; keep camera and storage effects behind narrow interfaces. |
| Optional features | Mac native Swift STT/system capture helpers remain where they are already strong; eventually call from Blood. Rules and AI orchestration in Blood; trusted HTTPS adapter + existing per-host SOCKS5 rules, configurable 1088/other user port, no direct fallback. No mandatory AI account. |

**Why not zero Java?** The official host supports a zero-Java NativeActivity mode for simple applications and a hosted BloodView (Vulkan, native text editor overlay, keyboard, accessibility and lifecycle events). A notes app needs IME composition, system folder/camera pickers and OS back/share. Use the supported BloodView route rather than writing all Android integrations from scratch. The native editor overlay is the fallback for early Android editing; don't promise a portable CoreText compositor. Both frontends use the same state, operation format and revision store but platform-specific font metrics, selection/IME and layouts. The platform text widget applies edits to the authoritative document; test switching without stale save or selection loss.

## 3. Workspace map

Proposed directories (architecture, not claims that modules already exist):

```text
Inkfish/
  src/                       # current Electron source, reference until cutover
  android/                   # current Expo app, reference
  native/
    workspace.blood
    package.lock
    packages/
      document/              # buffer, edits, snapshots, undo, spans, search
      markdown/              # parser/preview/layout abstractions
      vault/                 # note paths, atomic storage, assets, links, trash
      index/                 # disposable FTS and query
      sync/                  # peer identity, protocol, codec, merge, planner, apply
      inkfish_core/          # app state, routing, capture, settings, effects
      fishkit_document/      # only extract shared editor API when second consumer exists
    apps/
      mac/                   # FishKit shell, note workspace, tray and panels
      android/               # Blood responsive scenes, JNI entrypoints
    hosts/
      mac/                   # narrow OS bridges
      android/               # Gradle, Activity, BloodView C23 host, SAF/Keystore/camera
    adapters/
      sodium/                # pinned native library + small Blood FFI
      qr/                    # QR adapter
    fixtures/                # synthetic files, TS snapshots, wire golden vectors
    tests/                   # shared unit/property, simulated peers, fault tests
    vendor/                  # licensed, pinned source donors as necessary
    scripts/                 # bootstrap, dev mac, Android APK, verify, migration
    THIRD_PARTY.md
```

Direction of dependencies: document/markdown/vault/index/sync -> inkfish_core -> each app. Platform I/O is passed in via capabilities/effects; domain modules cannot import native UI, JNI or Apple frameworks. Each process has one vault write coordinator; all tabs, captures, external watch events and sync apply go through it. Publish revisions to screens; no network I/O or full-vault scans in the UI thread. Reuse FishKit tokens, component behavior and accessibility rules; Android uses mobile ergonomics (library/editor navigation, touch targets, insets/back), not squeezed desktop glass.

## 4. Storage and sync

### Keep the existing real file contract

On Mac the user chooses a normal Markdown folder. On Android the first milestone is a dedicated app-owned test vault, then support the existing shared folder using the [Storage Access Framework](https://developer.android.com/guide/topics/providers/document-provider), `ACTION_OPEN_DOCUMENT_TREE`, persisted URI grants, document IDs and `ContentResolver` streams. A SAF URI is not a POSIX path; providers differ, so simulate interrupted writes/rename and journal before replacing. No `MANAGE_EXTERNAL_STORAGE` requirement. Explicit export/backup for app-owned storage before uninstall. Preserve arbitrary folder tree, frontmatter/unknown syntax, assets and width markup, existing note filenames and links; do not automatically rewrite into BloodNote's IDs or Folio's PARA folders. Preserve encoding/line ending where possible; never auto-normalize note contents as a side effect of sync. Dotfiles, app state, index, keys, and temporary/trash/partial files excluded from manifest. `assets/` is included, including linked attachments. Atomic save and crash recovery for local filesystem; provider-specific staged write/backups on SAF.

### Transport decision

Existing user-owned implementation already works. [Sync design](https://github.com/PylotLight/Inkfish/blob/396b5e5bce24fb24b29ad4ee8b5565e53f3f9a8c/docs/sync.md) has historical iroh proposals below its **shipped HTTP v1** section; use the running source as truth, not the abandoned proposal. [Protocol](https://github.com/PylotLight/Inkfish/blob/396b5e5bce24fb24b29ad4ee8b5565e53f3f9a8c/src/shared/sync/protocol.ts), [shared sync implementation](https://github.com/PylotLight/Inkfish/tree/396b5e5bce24fb24b29ad4ee8b5565e53f3f9a8c/src/shared/sync), [Android filesystem](https://github.com/PylotLight/Inkfish/blob/396b5e5bce24fb24b29ad4ee8b5565e53f3f9a8c/android/src/lib/syncfs.ts) are port sources. 
- Former b2ppanda link and `tomharmon/blood-libs` now return GitHub 404; no accessible replacement was verified. Do not depend on it or wait for it.
- [p2panda](https://github.com/p2panda/p2panda)/[iroh](https://github.com/n0-computer/iroh) are interesting optional later transport/replication work, but Rust integration and different replication semantics add work rather than remove it. Also not necessary for two known devices on LAN/VPN, and true arbitrary WAN NAT traversal cannot be promised with no rendezvous or relay.
- Keep direct LAN request/response. Mac listens locally while running; Android initiates, manually to start, then when foreground and Wi-Fi reachable. No hosted backend, account, remote notes storage, public relay, port forwarding or background always-on server. Mac's local listener is still a server in the protocol sense, **not a hosted service**. Existing VPN/overlay IP (e.g. tailnet) can be explicitly supplied later; no automatic external exposure. Discovery: last good address + QR addresses, manual reconnect; optional mDNS after basic reliability. Android local-network/runtime permission and OEM background behavior must be tested; do not rely on background scheduling for correctness.

### One native sync engine (not a TS bridge)

Port the existing v1 state machine and wire behavior into Blood, including phone-owned merge planner and Mac request handlers; both compile from one package. No need to design a new CRDT or introduce a new transport. This choice makes bugs diagnosable against the existing fixtures; supporting the old APK forever is **not** a requirement. Re-pair both new apps manually instead of importing secrets. Use fresh test identities and a different dev port initially. If the eventual protocol needs a breaking change, bump version on both sides with explicit refusal of older peers, not silent incompatibility; do not introduce v2 until the v1 port works.

| Stage | Behavior and gate |
|---|---|
| Pair | User explicitly opens pairing on Mac, creates one-time ticket containing addresses/ID/32-byte secret with five-minute expiry. Android scans/pastes and confirms peer. Fresh crypto randomness, no ticket logging, one-use, rate limited, clear expiry/unpair, store keys in OS secret-backed storage. QR warrants user presence just like existing protocol. |
| Auth/envelope | Match v1 Base64 framing, XChaCha20-Poly1305 24-byte nonces, exact AAD using version/direction/path/peer ID, timestamp/replay handling, protocol/minPeer headers, reject unknown/invalid requests before file I/O. Use real golden vectors from existing implementation; bounded payloads and authenticated routes. Cleartext HTTP only for local direct transport, content authenticated/encrypted. |
| Compare | Per-peer base manifest, hashes, base text, tombstones. Scan actual files with path canonicalization (APFS case/Unicode vs Android), no scanning into symlinks outside scope, avoid repeated full hashing of immutable assets while rehashing Markdown as needed. Keep clocks as hints, content hashes authoritative. |
| Resolve | One-sided edit wins; concurrent edits use tested 3-way merge; overlapping text conflict preserves both edits; binary conflict keeps distinct copy. Rename/move and case/Unicode differences must converge. Preserve 90-day bounded tombstone semantics, edit beats delete, repair never deletes nonduplicates. Confirm large deletions (existing >=10 files AND >=20%); background pauses. First sync is nondestructive import/merge, never wipe an existing vault. |
| Transfer | Compare manifests, pull changed Markdown/assets and push changes with hash/preconditions. Preserve additive `progress`, `summary`, `chunks`, `expect`; v1 max chunk 4 MiB, current large-file transfer uses 2 MiB chunks; bound total size and parallelism, validate final digest and temp file before rename. Retry safely with backoff/jitter, fresh nonce per request, cancellation and partial transfer recovery. |
| Commit | Serialize local edits and apply, enforce source revision/hash before overwrite/delete, trash not hard-delete, atomically persist base only for verified applied result. Interrupted sync resumes, no unsafely advanced base/tombstone. If either device edits mid-run, preserve edit and replan. |
| Status | Sync now, last successful sync, pending/conflict/error, transfer progress, peer/unpair, non-destructive Repair. No note content or key in diagnostics. |

First tests: TS-generated deterministic seal/open JSON vectors, Mac Blood server with old test client and Blood phone client with old TS test server (synthetic only), then two Blood peers with real sockets. It is fine to cut the old adapters after parity, with re-pair; old test fixtures remain. Test replay/tamper/expiry, traversal, 2-way changes, movement, Unicode, 2 phones later, large-delete guard, interrupted chunk and process death, edit during sync, case collision, wrong key, changed network and revoked storage grant. Run old/new planners on the same fixture and compare resulting file trees and conflict outcomes. No real vault until convergence and power-loss/write-error tests pass.

## 5. Implementation sequence (thin vertical slices, not a giant rewrite)

| Milestone | Deliverable and decision gate |
|---|---|
| M0 — two host spikes | On a real Mac, build Folio, Lancet and BloodNote in their pinned environments, then port the smallest working Folio UI and compare buffer candidates on .26; benchmark repeated typing, scroll, large notes and code/log files, CJK/emoji/IME, tabs/undo. Select one buffer before M1. On a real Android arm64 phone compile a minimal BloodView APK with Vulkan, multiline input, touch, keyboard/back, app suspend/resume and local file save. Verify libsodium FFI on both using known-answer vectors and HTTP loopback. If donor .26 migration stalls, extract only pure portable core; Android's native edit overlay is fallback. Record commands, toolchain hashes and measured results, not README performance claims. |
| M1 — shared vault and desktop workspace | Separate `Inkfish Blood Dev` bundle/profile and copied synthetic vault; FishKit sidebar/tree, tabs, editor, preview, atomic saves, external edits, titles/links/assets, simple FTS. No AI/network initially. One authoritative document and vault. Mac file edit→restart→byte-identical note round trip; compare legacy fixture before claiming success. |
| M2 — Android notes | Same document/vault packages in Blood. Library, note edit, capture, search, simple rendered preview, image/share intent and keyboard, private test vault then SAF with persisted grant. Sideload separate dev package/signature; export before replacing old app. On phone test native keyboard selection, composed input, emoji/graphemes, large document scroll, rotation/process death, offline startup, revoked permission. |
| M3 — QR/direct synchronization | Port wire codec, engine, server and client in Blood, fixture/crypto/fault gates above. One Mac and one phone can create/edit/re-pair offline, sync both ways across same Wi-Fi; check conflicting edit and interrupted large attachment. Reuse old APIs only as test reference, not runtime dependency. Do not start with general multi-device mesh. |
| M4 — daily-driver Inkfish | Tray and shortcut capture, inbox and deterministic routing, today/daily, mini-window single document owner, link rename/move, undo/reassign and settings. Phone quick capture/share, sync on foreground or manual, optional VPN address. Keep lean personal app; migrate essential existing settings, not every optional feature before use. |
| M5 — optional enhancements | Mac STT/meeting transcription, AI actions and opt-in providers, proxy and update workflows; richer live preview and Android visuals; later multi-peer or VPN transport. Move reusable editor module to FishKit only with second real consumer. |
| M6 — migration/cutover | Backup both vaults and current app settings/keys; compare legacy files with native copied vault (hashes, links/attachments, path round trip), agree on same canonical chosen folder, disable old writer, import settings without copying raw pairing secrets, re-pair. Keep original signed APK/app or backup and ability to roll back by opening saved vault. Never run two app versions on one writable vault without explicit test. Maintain old bundle IDs/key unless intentional new install; dev builds always separate. Local Mac app and APK build/release initially, no new CI/release until requested. |

Go/no-go for selecting donor: Folio is the UI/Markdown seed; choose its single-buffer/editor model, Lancet's piece table or BloodNote's rope using the general-editor tests in the [Live workbench design](INKFISH_LIVE_WORKBENCH.md). Target p95 key-to-visible change under two refresh intervals on normal notes, no sustained stalls under search or sync, usable 1 MB notes (10 MB stress), zero dropped edits or corruption; independently measure actual hardware. If the initial buffer misses performance or portability, adopt the better performing tested candidate **as the single buffer** while retaining viewport and platform host abstraction. Don't try to glue two editors together. Decide once after M0. An Android device can ship editable plain Markdown and a rendered preview before inline live formatting is ready; never fake edit functionality.

## 6. Legacy parity checklist

The existing app's essential capabilities are quick menu-bar capture, inbox/project filing with raw capture and undo, daily note, Obsidian-compatible file tree (rename/link fixups, images/assets and width hints, trash/restore), searchable notes and tabs, mini-window shared edits, paired Android editing and repair/large-delete safeguards. Preserve these in M1–M4 in the order above. Current AI providers/Apple Intelligence/selection/apply-and-undo, managed model downloads, Parakeet/Core ML and Apple SpeechAnalyzer, system/mic meeting capture, VTT, per-host SOCKS policy and Homebrew/bunx/Android packaging belong to M5/M6, not requirements for M0. [Current product README](https://github.com/PylotLight/Inkfish/blob/396b5e5bce24fb24b29ad4ee8b5565e53f3f9a8c/README.md) is the behavior reference. Where the old document said all stored keys were encrypted, inspect actual code: old desktop fallback can write plaintext and Android app data is not equivalent to Keystore. New native version does not inherit those shortcuts.

### First assignment to an implementation agent

Read this design and existing sync tests, inspect current Folio/BloodNote source, then create `native/` in a fresh implementation branch, not on main. Build M0 only. Pin .26, record donor sources/license and actual source/module map. Get one editable Markdown note with a working native Mac window and a basic BloodView Android app with a shared pure document/file fixture; prove the JNI/libsodium and HTTP loopback spikes. Produce a short test report with actual commands, output, device limitations and chosen donor. Use test-only vaults, no user secrets, no real notes, no release artifacts or unnecessary CI. If M0 passes, proceed by milestone rather than porting all legacy functionality in a single pass.

## References and evidence limitations

- Inkfish baseline `396b5e5bce24fb24b29ad4ee8b5565e53f3f9a8c`; its TS source/tests and Android app are the legacy behavior oracle.
- Folio `09646d327dd5396f6a9ce9c9289d650703430b7e`; BloodNote `c389f5042f9c2cb1e4a4e136c842199ca2d2693a`; both MIT and source availability checked, not built in this review.
- Official [Blood 0.0.26 Android UI README](https://github.com/anomalyco/blood/blob/v0.0.26/pkg/ui/android/README.md), [packages](https://github.com/anomalyco/blood/blob/v0.0.26/pkg/README.md), [SQLite limits](https://github.com/anomalyco/blood/blob/v0.0.26/pkg/bsqlite/README.md), [diff](https://github.com/anomalyco/blood/tree/v0.0.26/pkg/diff).
- [Blood Notes](https://github.com/pmkwilliams/blood-notes) has published native Mac/Android binaries, but Rune rendering and block/SQLite-authoritative centralized sync; useful layout and APK evidence, not a compatible source base.
- Verified source/documentation only. No compiled/installed Inkfish rewrite, native Android device test, performance benchmark, or cross-runtime sync test was conducted for this design. Every gate above is proposed.
