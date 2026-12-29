# I0 ledger — baseline and dependency freeze

Branch `feat/blood-i0-scaffold` (from main `396b5e5`, v0.3.4) · 25 December 2026 ·
Design: `docs/blood-rewrite-design` @ `2bdf105` (re-pinned to Blood v0.0.23).

## Machine and toolchain

| Item           | Value                                                                                                                                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Hardware / OS  | arm64, macOS 27.3.1 (26C91)                                                                                                                                                                                                    |
| SDK / compiler | Command Line Tools SDK 27.3, Apple clang 21.0.0 (clang-2100.5.3.3)                                                                                                                                                             |
| Runtime        | bun 1.5.0                                                                                                                                                                                                                      |
| Blood          | 0.0.23 (#d1b78d0b, store vintage #ce5d0f30) — release commit `f3fc22cb0beab5bef698feaf274a7d472deb61af`                                                                                                                        |
| Tarball        | `blood-0.0.23-macos-arm64.tar.gz`, SHA-256 `f211878a859e2c230a952092a10b07979783afc18d68ab321f4ea927c3e34355` — verified OK during `build.sh bootstrap`                                                                        |
| Lock           | `package.lock`: 7 `LockedDep`s (abi, ui, ui.authority, ui.doc, ui.handoff, ui.render_plan, ui.tokens), all at `f3fc22c`, blake3 hashes **identical to Surffish main's lock** (which additionally carries a test-only `verify`) |

## Workspace

- Members: `core` (`inkfish_core` placeholder + smoke test) and `vendor/fishkit-ui` (`fishkit_ui` 0.1.0 vendored verbatim from Surffish `b1ec7ef` — provenance and per-file SHA-256 in `vendor/fishkit-ui/VENDOR.md`, machine-checked by `tools/vendor-digests.txt`).
- `toolchain: "0.0.23"` pinned in `workspace.blood` (satisfies the 0.0.23 `OLDEST_CHECKOUT_PIN`).
- Runner: `build.sh {bootstrap|doctor|check|test|audit|build|perf|dist}`, adapted from Surffish `poc/fishkit/lab.sh` (checksum-pinned download with 5 retries, `pkg lock` on first run, `pkg fetch` with retries); `tools/compiler.sh` adapted from Surffish's (`INKFISH_UI_PKG` include injection, `INKFISH_LINK_MAP`, `INKFISH_CC_LOG`).
- 0.0.23 breaking-change absorption: workspace/lock cache — default user cache in use (`BLOOD_DB` escape hatch documented in the design doc freeze notes); git-dep receipt domains + one-time `blood pkg fetch` — done during bootstrap; scoped dot-calls (siblings must be listed in `deps`/`test_deps`) and explicit external `namespace` — apply when I1 adds the `app` member; relative-rpath refusal — apply to the I1 native `macos` Link section (`@loader_path`/`@executable_path`/`@rpath`).

## Verdicts

| Check                                                 | Result                                                                                                                           |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `bash build.sh bootstrap`                             | **OK** — tarball digest verified, toolchain provisioned, 7 locked dependencies fetched                                           |
| `bash build.sh check`                                 | **ok** — vendored `fishkit_ui` typechecks against the 0.0.23 split `ui` package; ownership check passes                          |
| `bash build.sh test`                                  | **14/14 passed** — 13 `fishkit_ui` headless/FakeShell tests + 1 `inkfish_core` smoke test                                        |
| `bash build.sh audit`                                 | **ok** — toolchain version, lock origin (`f3fc22c`) and 8 vendored digests verified                                              |
| Old-app baseline `bun test` (main sources, 127 files) | **1294 pass / 1 fail** — see below                                                                                               |
| Old-app baseline `bun run typecheck`                  | **✓ no type errors in 316 files**                                                                                                |
| Old-app baseline `bun run format:check`               | **✓** — after `bun fmt` on the two scaffold Markdown files (this branch)                                                         |
| Old-app baseline build (`bun run build`)              | **✓** — `build-stt` Swift helper, `fetch-llama` and electron-vite bundle all succeeded; `out/` produced (renderer entry 1.74 MB) |

### Pre-existing baseline failure (macOS-only)

`src/shared/sync/resilience.test.ts:140` — "fault injection > app killed mid-transfer
(no retries): next run converges, nothing lost or duplicated" expects the first batch
to land and checkpoint before the injected kill; `phone.files.size` is 1, not > 1.
Deterministic locally (3/3 fails on this machine, bun 1.5.0), while the same sources
were green on Linux CI (bare `bun test` on `ubuntu-latest`, last runs 10–12 Dec, after
the newest sync change `3c722aa`). Platform- or bun-version-dependent. **Open item:**
reproduce and resolve before I4 so the TypeScript oracle is green on both platforms
before its vectors are ported.

**Resolved 30 December 2026** (see below): reproduced as bun-version-dependent —
same machine, bun 1.4.4 (repo-pinned via `.bun-version`, first on `PATH`) passes,
bun 1.5.0 (Homebrew) fails 3/3. Root cause and fix in the re-pin section.

## Isolation (preview contract)

The preview ships its own bundle ID and profile and never adopts live data:
dedicated Application Support directory, the existing `INKFISH_VAULT` / `INKFISH_DATA` /
`INKFISH_PROFILE` / `INKFISH_SHORTCUTS=off` env contract, dev port 47822 (production
47821), isolated lock/port, new-or-disabled hotkeys by default. Concrete preview
bundle ID and profile names are chosen at I1.

## Open manual checks / next steps

- **Editor spike (parallel with I0/I1, per design doc §9 MVP):** `SharedDocument` +
  `View.editor_in` go/no-go — IME/marked text (UTF-16 ranges), VoiceOver, 1k+ line
  documents, two projections with a save in flight, detach/attach, large-doc edit
  cost. Record the verdict (Blood editor vs TextKit 2 sibling vs temporary
  WKWebView+CodeMirror) before I3 commits to a route.
  **DONE 30 December 2026** — see [EDITOR_SPIKE.md](EDITOR_SPIKE.md): **adopt the
  Blood editor**; measured on this machine (10 MB edit pair p50 0.44 ms; 2 004-line
  key-to-visible p95 1.61 ms; two-projection remap, save-ticket survival, detach,
  IME preedit cancel, TextField a11y node all pass; 6 spike tests, workspace 20/20).
  One gate for L1: `SharedDocument` has no public text/rev accessor at 0.0.26 —
  land an upstream accessor or use the a11y value pool as the interim read path.
- Fixture capture scripts (`fixtures/README.md`): synthetic vault + sync protocol
  vectors from the TS oracle — land with I2 (vault) and I4 (sync).
- Full command/IPC/prefs inventory of `src/main` — starts with I1.
- Real-window checks: TCC prompts, status-item/panel levels, hotkey registration
  refusal, dev vs release profiles, Finder launch/quit — I1.
- macOS floor: this machine is 27.3.1; the design floor is 15.4 (compiler floor 15.0)
  — establish the actual minimum on the first I1 build and record it here.

## Re-pin to Blood 0.0.26 — 30 December 2026

The current design docs (`docs/BLOOD_REWRITE_DESIGN.md` §2, `docs/INKFISH_LIVE_WORKBENCH.md`
§3/§5) pin **Blood v0.0.26** ("the version in current Surffish `lab.sh`"), superseding
the I0 pin of 0.0.23. Re-pinned on `feat/blood-live-workbench` after merging the I0
scaffold in; the 0.0.23 records above are kept as history.

| Item           | Value                                                                                                                                                    |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Blood          | 0.0.26 (#26b18274, store vintage #33f2e756) — release commit `5e39bf1df33b6f948a10ad29dc8060682bf0233d`                                                     |
| Tarball        | `blood-0.0.26-macos-arm64.tar.gz`, SHA-256 `d057a989731a975d68da322a5cee546b72dff5a0553ae9a7df0bf3cdbe2bf028` — verified OK during `build.sh bootstrap`     |
| Lock           | `package.lock` re-resolved: 10 `LockedDep`s (abi, color, gpu, motion, ui, ui.authority, ui.doc, ui.handoff, ui.render_plan, ui.tokens), all at `5e39bf1`    |
| Workspace pin  | `toolchain: "0.0.26"` in `workspace.blood`; `build.sh` version/digest and audit lock-origin updated accordingly                                              |

### Verdicts at 0.0.26 (this worktree, 30 December 2026)

| Check                                | Result                                                                                                                              |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `bash build.sh bootstrap`            | **OK** — 0.0.26 tarball digest verified, toolchain provisioned, 10 locked dependencies fetched and verified                          |
| `bash build.sh check`                | **ok** — after declaring `ui.tokens` in the vendored kit (see delta below); 0.0.26 refuses undeclared direct package deps             |
| `bash build.sh test`                 | **14/14 passed** — 13 `fishkit_ui` headless/FakeShell tests + 1 `inkfish_core` smoke test                                             |
| `bash build.sh audit`                | **ok** — toolchain 0.0.26, lock origin `5e39bf1`, 8 vendored digests verified                                                          |
| Old-app `bun test` (128 files)       | **1296 pass / 0 fail** on bun 1.4.4 **and** bun 1.5.0 — the resilience open item is resolved (below)                                  |
| Old-app `bun run typecheck`          | **✓ no type errors in 316 files**                                                                                                     |
| Old-app `bun run format:check`       | **✓** — after `bun fmt` on the two design docs (pre-existing drift from the docs commits)                                              |

### Vendored kit delta (0.0.23 → 0.0.26)

`vendor/fishkit-ui/package.blood` gains `Dep { name: "ui.tokens", source: .Blood }` —
the same one-line absorption upstream made in Surffish `daaf58f4` ("upgrade Blood
toolchain to 0.0.26"), because 0.0.26 refuses undeclared direct deps. All other kit
files stay verbatim from the `b1ec7ef` snapshot; upstream's later kit/ui feature work
(debounced hover, split/reader view) is deliberately **not** pulled in (design doc §3:
"avoid pulling in future breaking upstream changes automatically"). Digests and
`VENDOR.md` updated; `build.sh audit` machine-checks the new digest.

### Resilience open item — resolved

Reproduced: **bun-version-dependent, not platform-dependent.** Same machine and
sources — bun 1.4.4 (`.bun-version` pin, first on `PATH`) passes; bun 1.5.0
(Homebrew) fails `resilience.test.ts:140` deterministically.

Root cause: the engine pulls 400 notes as 2 × 200-file batches through
`mapLimit(…, GET_CONCURRENCY=3, …)`, which is `Promise.all` over workers. When the
injected kill rejects one batch, `Promise.all` rejects immediately while the
sibling batch's 200 local writes are still queued as microtasks — whether they
land before the test's assertion is pure scheduler ordering, which differs between
bun 1.4.4 and 1.5.0. The engine's own contract ("whatever landed stays landed;
the next run picks up from there", `runSync` signal doc) was not actually
guaranteed: a rejecting run could return while its writes were still in flight.

Fix (`src/shared/sync/engine.ts`): a failing `get` batch now captures its error
instead of rejecting early — in-flight batches finish landing, unstarted batches
are skipped, the checkpoint (`state.saveBase`) runs for whatever landed (an
interrupted run is exactly the case the checkpoint exists for), and the first
error is rethrown afterwards. `runSync` now settles with no engine I/O in flight.
Full suite: **1296/1296 on both bun 1.4.4 and 1.5.0** (was 1294/1295 + 1 fail).

## L1 — Mac workbench (`apps/mac`) — 30 December 2026

Branch `feat/blood-live-workbench`. The L1 slice of `docs/INKFISH_LIVE_WORKBENCH.md`
§5: one native macOS window combining **Notes / Live / Scratch** over the shared
document registry, with per-mode tab groups, a command palette, real Open / Save /
Save As, and a mode switch that preserves every layout. Built on the L1 core
(`inkfish_core` registry / storage / session / commands, commit `84b062a`) and the
L0 editor verdict ([EDITOR_SPIKE.md](EDITOR_SPIKE.md): **adopt the Blood editor**).
Toolchain unchanged from the re-pin above: **Blood 0.0.26** (#26b18274, release
`5e39bf1d`), arm64 macOS 27.3.1, CLT SDK 27.3, clang 21.0.0; bun 1.4.4 (pinned) /
1.5.0 for the TS oracle.

### The editor commit path — resolved

The spike and the 0.0.26 sources settle how a `View.editor_in` MultiLine field
commits: the engine routes **no** text into it. `begin_edit_field` rejects
`.MultiLine`; `field_commit` / `field_preedit` / `place_field_focus` / `own_edit`
are all gated on `focused_single_field` (SingleLine only); and `SharedDocument`
exposes no public text/rev accessor. So **the app is the sole writer**: keystrokes
are translated into addressed `ui.doc.Edit`s and committed through
`Scene.edit_document` (the sole writer of the text + undo stack, remapping every
pane), with `Scene.mark_document` / `reconcile_document` reserved for IME. The
rendered field text is read back out of the scene's committed `Decl`
(`ui.engine.field_text_span` + `decl.bytes`) for save — the Decl/a11y read path the
spike flagged as the interim accessor. Pinned by
`core/typecommit_tests.blood` (*"editor_in does not auto-commit; the app commits
via edit_document"*).

### What ships

| File | Role |
| ---- | ---- |
| `apps/mac/package.blood` | `inkfish_mac` entry; deps `ui` / `ui.tokens` / `ui.doc` / `ui.authority` + `inkfish_core` and vendored `fishkit_ui` by path; `ffi` links `panel.m` (AppKit) |
| `apps/mac/panel.m` | NSOpenPanel / NSSavePanel bridges (`inkfish_open_file` / `inkfish_save_file` / `inkfish_open_folder`), UTF-8-in / `[u8]`-out per Surffish `PageHost.m`'s `fishCopyUTF8` convention |
| `apps/mac/main.blood` | `AppState` (registry + session + command registry + doc→pane caches for the editor and the preview), `Msg`, `impl ui.App<Msg>` (pure `on` queues; `drain_route_msgs` applies effects and then `invalidate`s the scene so state-only changes redraw), `workbench_draw` (mode rail via `fishkit_ui.segment_text_tab`, per-mode tab strip, the shared-document editor, an optional preview split — a second `editor_in` over the SAME book through its own pane — a status line, and a `ui.kit.dialog` palette), the editor edit helpers, the file actions, and the hand-rolled window loop (`poll_window` → `route_event` → `drain_route_msgs` → `step_host_with` → `present`) |
| `apps/mac/app_tests.blood` | 3 headless tests: render, mode-switch preservation, keystroke capture → commit |
| `workspace.blood` / `build.sh` | `apps/mac` added to the members; `build` implemented (`blood check` + `blood build --release` over the member package, then a minimal `.app` Info.plist) |

### Modules reused vs written

- **Reused — Blood `ui` 0.0.26:** `Scene` / `Window` / `View` (col·row·stack·scroll·
  `editor_in`·button·`on_click`·`on_key`·`on_input_masked`·spacer), `SharedDocument` +
  `ui.doc` (Document·Edit·EditDelta·Selection·HistoryLimit), `ui.authority` (Owner·
  ControlRegistry), `ui.tokens.Theme`, `ui.kit.dialog`, `ui.engine` (`field_text_span`,
  Decl, HostEvent, InputMask, InputKind, KeyIn, Mods, FrameKind), `std.sys.Fs`,
  `std.path`, `std.text`, `std.bytes`.
- **Reused — vendored `fishkit_ui`:** `segment_text_tab`, `list_row`, `symbol_button`,
  `section_label`, `body_label` (the workbench chrome; the rest of the kit stays unused).
- **Reused — `inkfish_core` (L1 core):** `DocumentRegistry` / `DocumentRecord`,
  `FileIdentity` / `DocumentKind` / `classify`, `Mode` / `ModeLayout` / `SessionState`,
  `CommandRegistry` + the L1 `cmd_*` set, `save_target` / `plan_save` / `fingerprint` /
  `write_file_atomic`.
- **Written this slice:** `apps/mac/{package.blood,panel.m,main.blood,app_tests.blood}`
  and the repurposed `core/typecommit_tests.blood`. No new engine, storage or policy
  code — the app is glue over the core and `ui`.

### Measurements (this machine, not donor numbers)

| Check | Result |
| ----- | ------ |
| `bash build.sh build` | **ok** — `inkfish_mac.main` → `out/Inkfish.app/Contents/MacOS/Inkfish` |
| `bash build.sh test` | **39/39 passed** (16 executed fresh, 23 cached) — adds 3 `inkfish_mac` tests |
| Workbench render (headless) | editor field declares at the computed key path `root/body/editor_slot/doc` and renders the seeded scratch (**308 bytes**); the mode tab, commands button and rail row are controls; the a11y tree is non-empty; with the preview split on, a SECOND `editor_in` (`root/body/editor_slot/preview`) over the same book renders too |
| Keystroke capture | `.Commit` / `.Backspace` / `.Left` on the focused editor become `EditorText` / `EditorBackspace` / `EditorMoveLeft`, queue through `on`, and commit (the doc goes dirty) |
| Mode-switch preservation | edit a Notes doc → dirty; switch to Live (empty layout) and back → the tab and its dirty text survive (each mode's layout + the registry's book persist) |
| Live window | runs 5+ min at **~41 MB RSS**, empty stderr; the window is 1180×760 (CGWindowList) |
| Editor cost | unchanged from the spike: 10 MB edit pair p50 0.44 ms, 2 004-line key-to-visible p95 1.61 ms (EDITOR_SPIKE.md) |

### Not verified (carried forward)

- **No pixel capture** — the dev Mac's screen is locked and the window opened on
  another Space, so `look`/`view` could not screenshot it; the render is verified
  headlessly (the 3 `inkfish_mac` tests) and the live window only by process health
  + CGWindowList. Re-shoot on unlock.
- **Cmd-shortcut key cases** — the `v.key(Char { ch }, mods, …)` bindings assume the
  reported char case tracks Shift; the capture test drives `.Commit`/`.Key` directly,
  so a live ⌘S / ⌘⇧S keypress has not been observed end-to-end.
- **Caret / selection rendering, click-to-position** — the editor commits text and
  moves the caret programmatically; click-to-set-caret and selection-highlight paint
  are L2 (editor spec §205), and Up/Down line navigation is not wired.
- **File panels + a real round-trip in the live app** — the panels compile/link but
  a modal NSOpenPanel is not driven under the screen lock; the open→read→edit→save
  policy is covered by the core's MemFs tests, not by a live picker interaction.

## L2 — Notes desktop (`inkfish_core` + `apps/mac`) — 30 December 2026

Branch `feat/blood-live-workbench`. The L2 row of `docs/INKFISH_LIVE_WORKBENCH.md`
§5: **Folio-derived raw/preview then live inline Markdown, vault tree, links,
tags, search and safe autosave; daily/inbox capture after basic editor parity**
(L1 shipped the parity). Toolchain unchanged: Blood 0.0.26 (#26b18274, release
`5e39bf1d`), arm64 macOS 27.3.1, CLT SDK 27.3, clang 21.0.0.

### The four exit gates — how each passes

1. **Copied vault byte/hash round-trip.** `vault_copy_in` reads the source,
   writes a uniquely-named note (`vault_unique_rel`: `note.md` → `note 2.md` on
   collision), then verifies the copy reads back byte-identical. Hash: the stat
   `fingerprint` mixes inode/mtime, so two copies of identical bytes differ there
   by design — the round-trip hash is `content_hash` (SipHash via `str.hash()`);
   the original is untouched (test asserts all three).
2. **Rename/link tests.** `vault_rename` (atomic move, parent dirs created) +
   `links_rewrite_vault` rewrites every reference across the vault
   (`[[b]]`, `[[b|alias]]`, `[x](b.md)`; remote links never touched) and
   `DocumentRegistry.rename_path` repoints the record so dedup/saves stay
   truthful. Link resolution is Obsidian's order: exact rel → extension-less
   wikilinks gaining `.md`/`.markdown` → case-insensitive → basename → stem.
3. **Same buffer reused in code editor and Markdown source/preview.** One
   `SharedDocument` book per file: the Notes source editor renders it, the
   preview renders `md_render(s.active_text)` over the same committed bytes
   (headless test: source text == preview input; switching the doc to Live and
   reading the code editor returns the identical text at the identical rev).
4. **External edit accepted safely.** `external_decision`: unchanged fingerprint
   = no-op; clean buffer = reload via `Edit.Replace` (caret 0, `mark_saved`);
   dirty buffer = conflict — the user's text is kept and the status reports it,
   never clobbered (test drives both).

### What ships

| File | Role |
| ---- | ---- |
| `core/markdown.blood` | Block parser (`md_blocks`: frontmatter, headings, hr, quotes, fences, lists, tasks, tables, paragraphs — unrecognised lines fall through to Paragraph, **nothing stripped**), inline spans (`md_spans`: code/bold/italic/strike/links/wikilinks/Obsidian+markdown images/tags, source spans kept), frontmatter (`fm_parse`/`fm_list`/`fm_stringify`, ported from `src/main/vault/frontmatter.ts`), and the preview render model (`md_render` → styled `MdSeg` lines with per-line click targets) |
| `core/vault.blood` | Vault tree (`vault_scan`: BFS, hidden skipped, Markdown allowlist, dirs-first ci-sorted), the v1 `vault_manifest` (allowed files + fingerprint + size only), `vault_copy_in`/`vault_unique_rel`/`vault_rename`, `content_hash`, and the external-edit policy (`external_decision`) |
| `core/links.blood` | `links_in` (wikilinks + relative/remote links), `link_resolve`, `links_rewrite`/`links_rewrite_vault` (the rename gate), `backlinks_in`, `tags_in` (frontmatter + inline, fences excluded), `tag_index` |
| `core/search.blood` | `search_docs` (ci line scan, capped, snippets), `vault_corpus` — the FTS stand-in until sync (L4) |
| `core/autosave.blood` | Synchronous port of the `src/shared/autosave.ts` contract: 400 ms debounce, newest-text-only, on-disk skip (no churn), failed writes stay pending, `note_saved` drops pending only when it is the text that landed (the dirty race), `rename` carries pending + baseline, `flush_all` for quit |
| `core/capture.blood` | `capture_paths`/`day_name`/`hhmm` (wall clock, not UTC — the Melbourne lesson), `ensure_daily` (frontmatter-only empty page), `append_daily_entry` (`- HH:MM text` bullets), `new_inbox_note` (slug-stamped staging note), `slugify` |
| `core/registry.blood` | `DocumentRegistry.rename_path` (the rename transaction; buffer untouched) |
| `core/commands.blood` | `vault.open`, `file.rename`, `notes.capture_inbox` registered |
| `apps/mac/main.blood` | Notes rail = vault tree + search box/hits (`draw_vault_rail`); Notes preview = rendered Markdown (`draw_markdown_preview`: per-segment styles via `View.style`, link rows `on_click` → `OpenLink` resolve/open, remote links reported not fetched); `tick_l2` per loop iteration (active-text refresh from the Decl, autosave schedule/due/write, throttled external guard); `flush_autosave_quit` before `sh.close`; quick capture (⌘⇧Space daily, palette inbox); rename (⌘ palette); `INKFISH_VAULT` env parity; ⌘⇧O Open Vault, ⌘⇧F search |
| `core/{markdown,vault,autosave}_tests.blood`, `apps/mac/app_tests.blood` | 37 new headless tests (MemFs/Clock.Test): the four gates + parser/spans/render/frontmatter, tree/manifest/copy/rename/links/tags/search, the full autosave contract, capture, and the app-level same-buffer/external/autosave/vault-rail tests |
| `fixtures/vault/` | The planned fixture set (README status updated): frontmatter, wikilinks + backlinks, relative links, tasks, quotes, fence, table, Obsidian + markdown images, hidden dir, non-Markdown file |

### Modules reused vs written

- **Reused — Blood std:** `std.sys.Fs` (`list`/`rename`/`exists`/`read_text`/
  `write_atomic`/`make_dir_all`/`stat`), `std.sys.MemFs` + `std.sys.Clock.Test`
  (tests), `std.time` (`local`/`format_date`/`format_rfc3339`/`Timer`/`wall_ns`),
  `std.text` (find/trim/concat/interpolation), `std.Vec.sort_by`, `str.hash()`.
- **Reused — Blood `ui` 0.0.26:** `View.style`/`Font.sized`/`FACE_MONO` (the
  preview's typography), `View.text`/`row`/`scroll`/`on_click`, `ui.doc.Edit`,
  `Scene.edit_document`, `TextField`/`FieldChange` (the search box).
- **Reused — vendored `fishkit_ui`:** `text_input`, `list_row`, `symbol_button`,
  `section_label`, `body_label`, `truncate_label`, `palette`.
- **Reused — `inkfish_core` L1:** registry/storage/session/commands unchanged
  except `rename_path` + three commands.
- **Ported from the TS oracle (shapes, not code):** `autosave.ts` (contract),
  `vault/{frontmatter,paths,daily,inbox}.ts` (frontmatter, staging rels,
  wall-clock day notes, slugified inbox names), `livePreview.ts` (block/inline
  recognition order). Folio itself is not vendored — the workbench shape came
  from the spec + the oracle, per the L1 decision.
- **Written this slice:** the six new core modules + their tests, the app's L2
  wiring, `fixtures/vault/`.

### Measurements (this machine, not donor numbers)

| Check | Result |
| ----- | ------ |
| `bash build.sh build` / `audit` | **ok** — binary + audit unchanged (lock origin, vendored digests) |
| `bash build.sh test` | **76/76 passed** (37 new: 22 core L2 + 3 app L2 + 2 measured) |
| Preview projection cost | **47 518-byte synthetic note → 1 956 rendered lines in 3 ms** (full `md_render`, measured in-test; a typical 2 KB note is a fraction of that) |
| Search cost | **100-doc corpus in < 1 ms** (measured in-test) |
| Autosave | 400 ms debounce by contract; the tick reschedules only on text change, so an idle dirty buffer lands exactly one debounce after the last keystroke (test forces the clock) |
| External guard | 500 ms throttle; clean reload + dirty conflict both driven headlessly |
| Live window | PID 12517 with `INKFISH_VAULT=out/test-vault`: healthy, empty stderr, **~87 MB RSS**, 1180×760 (CGWindowList w1855) |

### Design notes worth keeping

- **The preview is a projection, never a writer.** `md_render` runs over the
  editor's committed bytes (`s.active_text`, refreshed from the scene's `Decl`
  every tick — the only text read path at 0.0.26). Consequence, measured not
  hidden: the preview lags the editor by **one frame** while typing.
- **Autosave covers the active doc.** Non-active dirty docs' text is not
  readable (no public book accessor at 0.0.26), so only the active doc is
  scheduled; the rest stay dirty-visible until opened. Flush-on-quit writes the
  active doc's pending text before `sh.close()`.
- **`Scene.control` finds interactive nodes only** — plain layout cols are not
  controls; the tests therefore assert the *link rows* (which carry `on_click`)
  and the vault file rows, not the containers.
- **Quick capture is a placeholder bullet** (`- HH:MM capture` appended to
  today's note, which then opens) — the oracle's capture popover with an input
  field is deferred; the daily/inbox plumbing it needs is in place.

### Not verified (carried forward)

- **No pixel capture** — screen still locked, window on another Space (same as
  L1); the render is verified headlessly and the live window by process health +
  CGWindowList. Re-shoot on unlock.
- **Live panel interactions** — Open Vault / Rename / the search box are
  panel/field driven; under the lock they are exercised headlessly (MemFs), not
  by a modal NSOpenPanel click-through.
- **Cmd-shortcut key cases** (carried from L1) — ⌘⇧O / ⌘⇧F / ⌘⇧Space bindings
  assume the reported char case tracks Shift; not observed end-to-end live.
- **Caret / selection paint, click-to-position, Up/Down nav** (carried from L1)
  — still open; the preview's click-to-open links are wired but not driven live.
- **Image assets** — `![..](..)` / `![[..]]` parse and render as labelled
  placeholders; actual image loading/resizing (the oracle's `ImageWidget`) waits
  for the asset pipeline.
