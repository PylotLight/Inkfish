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

## L3 — Live basic daily driver (`inkfish_core` + `apps/mac`) — 30 December 2026

Branch `feat/blood-live-workbench`. The L3 row of `docs/INKFISH_LIVE_WORKBENCH.md`
§5: **folder/standalone file explorer, recent local roots, basic
syntax/highlight, search, tabs/split, markdown rendering, local terminal —
root trust and explicit PTY launch**. Toolchain unchanged: Blood 0.0.26
(#26b18274, release `5e39bf1d`), arm64 macOS 27.3.1, CLT SDK 27.3, clang 21.0.0.
New package deps: `ui.terminal` (caps Clock/Fs/Net/Process/Random/Scheduler +
ffi), `syntax` (pure), `pty` (direct — its allow_ffi lives on the Dep edge; the
`via: ["ui.terminal","pty"]` grant is removed as excess), `vt` transitively;
`pkg lock` 20 verified dependencies.

### The four exit gates — how each passes

1. **Open arbitrary .md/.blood/.env/text file without a project picker.**
   `open_path` reads + registers + activates directly (no panel); the Live rail
   adds the workspace tree (⌘⇧K opens a folder, palette too). Test: all four
   kinds open standalone (no workspace set) — `.env`, `app.blood`,
   `readme.txt`, `notes.md`.
2. **No changes on open.** Every open above asserts `!is_dirty` — the record
   opens clean at the file's revision (autosave/external-guard only engage
   after a real edit).
3. **`.env` doesn't sync/index.** The vault side is unchanged policy:
   `vault_shown` skips hidden entries and the manifest allowlists Markdown only
   (test: `/v/.env` is neither tree-shown nor manifested — 1 entry). The
   workspace side shows and searches it (`.env` in `ws_nodes`, corpus hit for
   "SECRET") — a read model rebuilt on open/refresh, never a persistent cache.
4. **CLI session survives view/mode switch and terminal hide.** One test drives
   the whole arc with a REAL PTY (`/bin/sh -c "echo hello; sleep 30"`):
   spawn → pump → the rendered pane contains "hello" → mode switch to Notes →
   still there → hide (`panel_open = false`) → gone from the draw → re-show →
   the same scrollback → explicit close kills the PTY and drops the pane.

### The highlighting decision (L3, revisits the L0 verdict)

The 0.0.26 editor field takes ONE `StyleId` (`editor_in_styled`) — there is no
per-range decoration in `ui.doc` at this version. So the `syntax` package's
line lexer (13 languages, incremental `Lexer` across lines) powers a
**highlighted CODE projection in the Live preview split**, mirroring the
Markdown projection over `md_render`, and the editor field itself gets
per-language mono styling (`draw_editor` → `editor_in_styled` with FACE_MONO
for any non-plain language; Markdown/text keep the body font). Inline editor
highlighting waits for engine range styles (L5+). The Live split now: `.md` →
Markdown projection, code → syntax projection; Scratch keeps the second
`editor_in` split (one buffer, two selection/scroll projections).

### What ships

| File | Role |
| ---- | ---- |
| `core/explorer.blood` | `workspace_scan` (BFS; dot-DIRs skipped, dot-FILES like `.env` shown; dirs-first ci sort; 1000-node cap), `workspace_corpus` (400 files / 256 KB caps), `push_recent` (newest-first, ci dedup, cap 8), `recents_path` (`INKFISH_RECENTS` → `$HOME/.config/inkfish-dev/recents.txt`) / `recents_load` / `recents_save` |
| `core/codeview.blood` | `code_lang_for` (suffix → `syntax` language name; `.env`/toml/yaml → config), `code_split_lines`, `code_render` — ONE incremental lexer across all lines, gaps → `.Plain`, adjacent same-tone segments merged; the byte invariant (every source byte in exactly one segment) is tested |
| `core/term.blood` | `shell_program` (`$SHELL` → `/bin/zsh` fallback), `term_launch_allowed` (cwd under an explicitly trusted root; standalone files never launch) |
| `core/session.blood` | `SessionState.recent_roots` (loaded at start, saved on every folder open) |
| `core/commands.blood` | `terminal.kill`, `terminal.toggle`, `workspace.refresh` registered (L1's `terminal.new` finally wired) |
| `apps/mac/main.blood` | The Live rail (`draw_workspace_rail`: tree + search box/hits over the workspace corpus + Recent roots), the terminal bottom panel (`draw_terminal_panel`: header with Close/Hide + `ui.terminal.view_pane` over the published snapshot), the terminal plumbing (`term_spawn`/`term_new_cmd`/`term_pump`/`term_route`/`term_kill`/`term_store`/`term_drain`), the code preview (`draw_code_preview` + `code_seg_style` tone→palette mapping), mono editor styling, ⌘⇧K Open Folder + ⌃\` New Terminal chords, `INKFISH_WORKSPACE` env parity, recents load/save, EV_RESIZE window-size tracking, `term_pump` per loop iteration, terminal close on quit |
| `apps/mac/{package.blood}`, `workspace.blood`, `package.lock` | `ui.terminal` + `syntax` + `pty` deps; ui.terminal's transitive grants (http/schedule/tls/tls.io); lock re-resolved (20 deps) |
| `core/{explorer,codeview,term}_tests.blood`, `apps/mac/app_tests.blood` | 16 new headless tests: scan/corpus/recents (+round-trip, +Env.Fixed path), token tones/byte-invariant/merging/edges (+throughput), shell lookup/trust gate, and the four app gates above |

### Modules reused vs written

- **Reused — Blood `ui.terminal` 0.0.26:** `PaneState` (new/feed/tick/
  handle_input/flush_snapshot/resize inputs), `LocalSession` (spawn/
  poll_read/send/resize/kill_and_close), `translate_host_event` +
  `InputTracker`/`ClickTracker`/`InputContext`/`CellMetrics`/`HostPlatform`,
  `view_pane` (the rendered pane), `PaneAction`/`PollRead`/`ThemeKind`.
- **Reused — Blood `syntax` 0.0.26:** `start(lang)`, `lex_line` (incremental,
  one lexer across lines), `Span`/`Tone` (16 tones), `lang_from_name`'s
  vocabulary. Pure — zero allocation beyond the caller's Vec.
- **Reused — Blood `pty` 0.0.26:** `PtySys` (forkpty + resize + signal),
  `LocalSession`'s transport (O_NONBLOCK master, TERM/COLORTERM overlay).
- **Reused — vendored `fishkit_ui`:** `list_row`, `symbol_button`,
  `section_label`, `body_label`, `text_input`, `truncate_label`, `palette`.
- **Written this slice:** the three new core modules + tests, the app's L3
  wiring (rail, panel, pump/route, code preview), the L3 commands.

### Measurements (this machine, not donor numbers)

| Check | Result |
| ----- | ------ |
| `bash build.sh build` / `audit` | **ok** — binary rebuilt; audit ok (lock origin, vendored digests) |
| `bash build.sh test` | **92/92 passed** (16 new: 5 explorer + 5 codeview + 2 term + 4 app) |
| Code projection cost | **58 534-byte synthetic blood file → 1 920 rendered lines in 6 ms** (measured in-test; the L2 md_render comparison: 47 518 B → 1 956 lines in 3 ms — the lexer is heavier, same order) |
| Terminal time-to-first-output | **0 ms / 658 non-blocking pumps** after spawn (real PTY child `/bin/sh -c "echo hello; sleep 30"`; the pump is a spin, not a sleep) |
| Terminal survival | mode switch + hide + re-show all driven headlessly with the real PTY; close reaps the child (`kill_and_close`) |
| Live window | PID 29251 with `INKFISH_VAULT=out/test-vault` + `INKFISH_WORKSPACE=out/test-work`: healthy, empty stderr, **~78–88 MB RSS** over 30 s, window w1858 registered (bounds 0×0 under the screen lock, as in L1/L2) |

### Design notes worth keeping

- **The linear PTY lives outside `AppState`.** `Pty.guard` is linear, and
  `Scene.step_with` requires `Discard` on the app type — so `TermHost` (pane +
  tracker + focus + eof) stays in `AppState` while the `LocalSession` is
  threaded as a `pty_slot` parameter through every terminal function, taken out
  with `std.mem.replace` and put back through `term_store` — which match-
  consumes the slot's old value, because the linear contract wants every value
  consumed exactly once (spiked: plain assignment and bare `let _ = replace`
  are both refused; take-out + match-consume passes).
- **The panel is a projection of session state, mode-independent.** Drawing
  depends on `term.is_some() && live.panel_open` — a mode switch or a hide
  never touches the PTY or the scrollback; only the explicit Close kills.
  (The acceptance matrix's "long running shell survives mode switch,
  hide/show" is that test.)
- **Focus lives on the panel rect.** The engine exposes no node-rect query at
  0.0.26, so the click-focus zone is derived from the tracked window size
  (EV_RESIZE) + the PANEL/STATUS constants. A click inside focuses the pane
  (events then go `translate_host_event` → `handle_input` → actions → PTY,
  bypassing `route_event`); a click outside defocuses AND routes, so rail/tree
  clicks keep working while the pane owns the keyboard. Consequence, recorded:
  **mode-switch chords need a click first** while the terminal is focused.
- **The code projection has the same one-frame lag as the Markdown one** — it
  renders `s.active_text` (the Decl read path, refreshed every tick), never the
  editor's in-flight state. One revision, two projections, as in L2.
- **IM into the pane is wired but undriven** — `Window.ime_preedit` feeds
  `translate_host_event` on EV_PREEDIT/EV_COMMIT; the headless tests don't
  exercise it.

### Not verified (carried forward)

- **No pixel capture** (L1/L2 carry) — screen locked, window on another Space;
  the live terminal is likewise not clicked: spawn/pump/render/survival are
  verified headlessly with a real PTY, not by a live ⌃\` keypress.
- **Live chord cases** (L1/L2 carry) — ⌘⇧K / ⌃\` bindings assume the reported
  char case tracks modifiers; not observed end-to-end live.
- **Terminal clipboard/bell surfaces** — `PaneAction.CopyText`/`Bell` are
  recorded by the pane but have no app surface yet (no clipboard wiring at
  L3); search-in-pane (`set_find_query`) is available but not driven.
- **Workspace watching** — the tree/corpus are read models rebuilt on open /
  refresh / file open; no FS watcher (L4 territory, with sync).
- **Caret / selection paint, click-to-position, Up/Down nav** (L1/L2 carry) —
  still open in the editor field.
- **Image assets** (L2 carry) — unchanged.

## L4a — Sync codec: wire primitives from the TS oracle (`inkfish_core`) — 30 December 2026

First slice of **L4 / base M2–M3 (Android & sync)**: `src/shared/sync/protocol.ts`
(+ `bytes.ts`, `hash.ts`) ported to Blood as `core/sync_codec.blood` and pinned
by golden vectors captured from the oracle itself. No app wiring yet — this is
the codec L4b–L4f (planner, engine, wire, Mac/Android hosts) build on.

### The exit gates — how each passes

- **Vector parity, not donor benchmarks.** `fixtures/sync/capture.ts` (bun, run
  from the repo root) drives the real oracle (protocol.ts
  seal/open/sealJson/openJson/encodePairUri/decodePairUri/safeRel + hash.ts +
  @noble/ciphers) and writes `fixtures/sync/vectors.json` +
  `vectors.blood.txt`; the block is pasted into `core/sync_codec_tests.blood`.
  Coverage: 3 sha256 cases (incl. "abc" → ba7816bf…), 4 XChaCha vectors
  (empty, 5 B, 55 B, 1000 B multi-block), 5 base64 cases, 2 AAD strings,
  3 sealed bodies, 1 JSON envelope, 1 pair URI, 15 safe_rel cases.
- **The cipher composition was proven before productionising it.** HChaCha20
  extracts result words x0..x3, x12..x15; inner nonce = `0000 ‖ n[16..24]`;
  poly1305 key = chacha block 0; data blocks start at counter 1. A scratch
  probe brute-forced extraction × nonce map × counter starts against noble —
  all 4 vectors matched one composition (pick=0, 0/0/1) — and the codec
  re-verifies via the vectors on every run.
- **Behaviour vectors cannot pin** is hand-tested: tamper (one-bit flip →
  None), wrong key → None, random-nonce seal/open round-trips (fresh nonce,
  24-byte nonce returned for the replay check), lenient base64 (whitespace,
  both alphabets, impossible remainder → None), pair-URI guards (scheme,
  alphabet, empty payload, v≠1, missing key, trim), byte-exact re-encode of a
  decoded pair URI, and the constant pins (PROTOCOL/MIN_PEER/47821/47822/
  TTL=SKEW=300 000 ms/MAX_CHUNK 4 MiB/x-inkfish-peer).
- **Gates:** `bash build.sh test` **103/103** (92 before), `check` ok,
  `audit` ok, `build` ok (the app is unchanged — the codec is not wired in).

### What ships

- `core/sync_codec.blood` — constants, hex + sha256_hex, base64
  (standard/url/lenient-decode), XChaCha20-Poly1305-IETF seal/open, sync_aad,
  sealed bodies (fixed + random nonce), JSON envelope `{"ts":N,"body":…}`
  with the typed-decode path, `@derive(std.Json)` SyncPair + pair-URI
  encode/decode, safe_rel.
- `fixtures/sync/` — capture.ts, vectors.json, vectors.blood.txt (the
  fixtures README promised the sync set with I4; it lands here).

### Measurements (this machine, not donor numbers)

- Seal of a 1 MiB note body: **33 ms**; open: **32 ms**; sha256 of 1 MiB:
  **<1 ms** (std native). Sealed length for 1 MiB = 1 398 156 b64 chars =
  ceil((1 048 576+24+16)/3)·4 — exactly the oracle's framing.
- Suite: 103/103 (executed 65, cached 38); audit ok; app build ok.
- **Android toolchain unblocked**: brew openjdk 27.0.1 + cmdline-tools, then
  sdkmanager `platforms;android-28` + `ndk;27.0.12077973`;
  `blood build --target aarch64-unknown-linux-android28 --emit cdylib` now
  produces an ELF aarch64 shared object from a probe package with an
  `@export`. No device yet (adb empty) — "actual Mac/Android" sync waits on
  hardware or an emulator at L4f.

### Design notes worth keeping

- **The tag covers the ciphertext.** The first open re-sealed the received
  body and compared tags — it passed the empty-plaintext case and failed
  everywhere else, because mac(body) ≠ mac(ct). Fixed by splitting
  keystream/polytag: open verifies first, then decrypts.
- **Blood gotchas settled here:** `[u8; N]` has no `.view_of()` (it coerces
  at call sites); `std.text.byte`'s index is u64 while `push_scalar` wants
  u32; the Char constructor is `std.text.Char(u32)` (no `from_u8`);
  `std.buf` has new/reserve but no with_capacity; a `test` takes no `needs`
  — wrap the body in `provide { std.sys.Random.Live }` / `Clock.Live`;
  inside tests a bare `?` propagates `fails` to a test failure.
- **The envelope body stays a `std.json.Value`** — the engine types it with
  `std.json.decode<T>(Value.encode(body))`; the test pins that round-trip
  byte-exact against the oracle's compact JSON (key order included).
- **Recorded gaps:** safe_rel's 1024 cap counts bytes (TS counts UTF-16
  units — observable only past ~341 CJK chars); base64 decode rejects a
  length%4==1 remainder instead of truncating; NFC normalization still absent
  from std (foldPath gap lands with L4b).

### Not verified (carried forward)

- All L1–L3 carries (no pixel capture, live chord cases, caret/selection,
  clipboard/bell surfaces, image placeholders, workspace watching).
- The codec has not run on a phone: vectors prove parity on macOS/arm64
  native and the NDK probe proves the Android target compiles, but the
  device/emulator run is L4f.

## L4b — Planner port: plan/diff3/note/paths/renames (`inkfish_core`) — 30 December 2026

Second L4 slice: the phone-owned planning half of the v1 protocol —
`src/shared/sync/{plan,diff3,note,paths,renames}.ts` (+ the
splitEntries/joinEntries half of `src/shared/daily.ts`) — ported to five Blood
modules and pinned by a second oracle capture. Still no engine (runSync), no
wire, no app UI: those are L4c/L4d/L4e.

### What ships

- `core/sync_diff3.blood` — LCS with prefix/suffix trim + flattened DP, edit
  hunks, merge3 with overlap-cluster growth, conflict markers
  (`<<<<<<< Inkfish alternative A/B`, variants ordered by text comparison),
  mergeText with the ≤2048-token / ≤1 000 000-cell substitution-only retry at
  whitespace-token granularity.
- `core/sync_note.blood` — frontmatter split/join (raw lines kept), per-key
  three-way merge with list three-way (base items survive only if BOTH sides
  kept them; additions union sorted), mergeNote/mergeNoBase, daily
  splitEntries/joinEntries + mergeDaily (union, dedup by collapsed-whitespace
  key, timed entries time-sorted, base prevents resurrection), conflictPath
  with the local-clock stamp and device sanitising.
- `core/sync_plan.blood` — SyncEntry/SyncTombstone (@derive Json), SyncOp,
  ignored/mergeKind, plan() with the tombstone re-delete/re-push rules and
  detectMoves (delete+exact-add → move), neededFromRemote, resolveMerge
  (text/daily/binary), and the canonical op/write SHOWS the parity vectors
  compare against.
- `core/sync_paths.blood` — fold (lowercase-only; NFC gap recorded),
  caseAdoptions, renameEntries, rebaseCase, conflictOriginal (greedy-stem
  backtracking parse), bumpOriginal, redundantCopies, copyExists.
- `core/sync_renames.blood` — isNote, renameCandidates, front-id/title/
  content-line extraction, fold-words, namedAfterTitle, renameScore (id
  decides; else dice × 0.95 with the title-rename thresholds), matchRenames
  (score desc, same-dir desc, equal matches stay unpaired), applyRenames
  (move first, then pull/push/merge).
- `fixtures/sync/capture_planner.ts` + `planner_vectors.json` +
  `planner.blood.txt` — the second oracle capture; `core/sync_l4b_tests.blood`
  embeds the generated block (15 new tests).

### The exit gates — how each passes

- **Old/new planner parity on the same fixtures**: every vector is captured
  from the TS oracle and asserted through the canonical shows. Coverage:
  10 mergeText (incl. marker symmetry under side reversal + the token retry),
  4 mergeNote (frontmatter per key, list union, scalar conflict symmetry),
  2 mergeDaily (time-sorted union; base anti-resurrection), 6 resolveMerge
  (note/daily/binary × base present/missing), 6 plan (push/pull/both deletes/
  edit-beats-delete/merge/move + 4 tombstone rules) + neededFromRemote,
  4 conflictOriginal + 5 bumpOriginal + 2 caseAdoptions + 2 redundantCopies +
  2 rebaseCase + 2 renameEntries + 3 copyExists, 9 renameScore, and the two
  closure-driven checks vectors cannot carry: the equal-match tie and the
  pure #72 pipeline (plan → renameCandidates → matchRenames → applyRenames →
  `mvLocal|…;pull|…`).
- **Gates:** `bash build.sh test` **118/118** (103 before), `check` ok,
  `audit` ok, `build` ok.

### Measurements (this machine, not donor numbers)

- mergeText on a 1000-line note with two independent single-line edits:
  **<1 ms**, clean (no markers) — the hunk reconciler keeps adjacent edits
  independent exactly like the oracle.
- sync_plan on 1000-path manifests (500 local edits, 300 remote edits, 50
  remote additions, mixed deletions): **4 ms**, 700 ops.
- Suite: 118/118 (executed 76, cached 42); audit ok; app build ok.

### Design notes worth keeping

- **The Â· bug — one root cause, three faces.** `push_char(Char(byte))`
  re-encodes every byte ≥ 0x80 as its own codepoint, so the byte-at-a-time
  `sync_substr` doubled UTF-8 (`·` → `Â·`). Fixed to a byte range slice
  (`s[a..b].clone()`, the markdown.blood pattern); esc/tokens/paths all
  inherit the fix. Rule recorded: never rebuild a str byte-wise through
  push_char.
- **" · " is 4 bytes** (space C2 B7 space): the first conflict-tail scanner
  advanced 3 and missed every stamp by one byte.
- **Frontmatter joins globally**: `keys.flatMap(raw).join('\n')` — the newline
  goes between ALL lines, not per key (the first port joined within keys).
- **Blood ownership conventions settled here:** `mut p: T` params hand over
  (call site writes `mut`), plain params are views the caller keeps; a view
  returned/escaped traps (view_escapes) — thread ownership through RETURNS
  instead of in-place mutation when a value must escape; index reads of a
  Vec/Map that feed an owned result need `.clone()` (moved_read_param /
  view_escapes).
- **detectMoves without element identity**: TS splices by reference; the port
  finds elements by (op-kind, path) and re-finds after each splice, which
  reproduces `indexOf` semantics exactly.
- **Gaps recorded**: path sort order is UTF-8 byte order (TS sorts UTF-16
  code units — identical for the vault's ASCII/BMP paths); foldPath is
  lowercase-only (no NFC in std); rename fold treats non-ASCII \p{N} as
  separators; safe_rel's 1024 cap counts bytes (L4a).

### Not verified (carried forward)

- All L1–L4a carries. Plus: the planner has not met the engine yet —
  runSync's batching/guards/checkpoints (L4c), the wire (L4d) and the Mac
  sync panel (L4e) still need to consume these ops on both platforms.

## L4c — Engine port: runSync + the four capabilities (`inkfish_core`) — 30 December 2026

Third L4 slice: `src/shared/sync/engine.ts` (999 lines) ported to Blood — the
session that decides and applies everything — over four capability services,
with the testkit doubles (MemFs+heal, CiFs, MemState, memPartials, a wired
remote with fault injection) as service layers. 36 new tests; 154/154.

### What ships

- `core/sync_engine.blood` —
  - **Services**: `SyncFs` (list/read/write/remove/move/stat),
    `SyncPartial` (chunk resume store), `SyncRemote` (manifest/get/apply/
    chunk/put), `SyncState` (base/tombstones/cached texts). `remove`/`move`
    return `bool` (false = the oracle's silent no-op); the oracle's optional
    methods become `SyncRunOpts` flags (`fs_stat`, `fs_partial`,
    `remote_chunks` — the latter is the peer's `chunks` feature).
  - **Constants** (ns clock): CHUNK_MIN/SIZE 6/2 MiB, BATCH_BYTES 4 MiB,
    BATCH_FILES 200, GUARD_MIN 10 (+ the 20% share as `n*5 >= total`),
    TOMBSTONE_TTL 90 d, MAX_TOMBSTONES 10 000, PROGRESS_THROTTLE 250 ms,
    RENAME_TEXT_MAX 1 MiB.
  - **`sync_run`**: the full session — case adoption, rebase, repair filter,
    tombstone expiry, redundant-copy trash, plan, pairRenames, the deletion
    guard (hold/keep/apply), batched hash-checked pulls (notes first,
    smallest-first), resumable chunked downloads through `SyncPartial`, the
    checkpoint, the ops loop (pull/push/delete/move/merge with the numbered
    conflict-copy minting), push reads, size-bounded upload batches (moves
    ride the first, deletes the last), chunked resumable uploads, expect
    deferrals, tombstone remember/prune, base commit + text cache +
    keepBase restoration, post-apply case adoption.
  - Pure helpers: `sync_is_text`, `sync_transfer_order`,
    `sync_batch_path_starts`/`sync_batch_write_starts` (split points),
    `sync_big_deletion`.
- `core/sync_engine_tests.blood` — the testkit as **service layers over
  `Shared<Mutex<Store>>` state**: `SyncFs.Mem` (+ the Android `heal` port),
  `SyncFs.Ci` (APFS case-folding), `SyncState.Mem`, `SyncPartial.Mem`,
  `SyncRemote.Direct` (with the oracle's fault injections: failing chunk/put
  calls, a phone edit racing a get, Mac writes racing an apply, a stale
  manifest). 36 tests porting converge/resilience/renames/e2e cases.

### The exit gates — how each passes

- **Engine parity with the oracle's test suites**: converge (case-adoption
  regression with heal, lowercase-Mac/Title-case phone, edits keep flowing
  after adoption, adjacent-line merges, base-text cache rebuild, stuck-loop
  recovery, byte-exact assets, 300-note one-run pull), conflict copies
  (redundant trash, overlapping inline edits), repair (wrong-base pull,
  bump trash), tombstones (re-delete/changed-wins/restore/clear/TTL-expiry/
  repair-ignore), the guard (held with the 15-file payload, keep copies
  back, small deletes through, apply), chunked download resume (3 chunks
  kept, 4 more calls, `resumed=1`), chunked upload resume (probe + remaining
  chunks across the "restart"), older-Mac no-chunks, both race tests
  (`deferred=1`/`deferred=2` with the expect check), six rename-pipeline
  tests (title rename → move+pull, phone rename → one move+write apply log,
  deferred delete keeps the ancestor, unrelated delete+add, exact rename,
  no-cached-base pairing), progress stages ending Done, and two phones
  converging against one Mac.
- **Gates:** `bash build.sh test` **154/154** (118 before), `check` ok,
  `audit` ok, `build` ok.

### Measurements (this machine, in-memory doubles, `Clock.Live`)

- 300-note vault from scratch: **6 µs** per file-batch run (pulled=300);
  idle convergence run: **1 µs** (work=0, ten-run average).
- 12 MiB asset over 192 chunked 64 KiB pieces: **206 ms** (~1.1 ms/chunk —
  the copies and the final hash dominate; small files are map operations).
- 5-line note three-way merge through a full sync: **119 µs** (clean).

### Design notes worth keeping

- **Sequential port of the async engine**: `mapLimit`/`Promise.all` become
  loops. The `SyncReport` (counts + paths) is order-independent, so parity
  holds; only wall time differs. The progress trailing timer is dropped (a
  throttled step is lost instead of re-emitted — recorded gap; stage/total/
  finish always emit).
- **Layer state via `Shared<Mutex<Store>>`**: Blood layers take `view`
  constructor params; view fields are read-only, so each store is a
  `Shared<Mutex<…>>` handle the layer mutates with `with_mutex` — and the
  test keeps its own handle to inspect/mutate between runs. A store holding
  `Shared` handles inside is itself linear: `release_mutex` needs `Discard`,
  so the handles ride as *layer constructor params* (`SyncRemote.Direct(
  remote, mac, phone)`) instead, keeping every store discardable.
- **Linear handles + `?`**: a priv fn with `?` exits early on failure, so
  every linear local needs an `errdefer` release (or a return on the success
  path) — "consume on every exit path" is checked per path.
- **The prefetched-union filter bug**: the oracle filters the whole
  pull ∪ merge set against `prefetched` before fetching; the port filtered
  only the merge side, so a rename-paired pull was fetched *and* written by
  the download phase, then overwritten by the move that followed — caught by
  the title-rename test, fixed by filtering the pull side too.
- **`fs.stat` semantics matter for renames**: the oracle's testkit `MemFs`
  has no `stat` (editedSince always false) while `Phone` does; the port
  exposes it as `SyncRunOpts.fs_stat`, and the rename tests run with it off
  exactly like the oracle's doubles.
- **Blood syntax settled here**: `@derive(std.Copy, std.Eq)` on unit enums
  (enum fields MOVE out of structs otherwise — `mut_place_empty`);
  `try { expr? } catch { E => default }` is the universal catch (a catch
  default must match the expression's type); `fail E.Variant(x)` throws;
  `r#move` for keyword-named service ops; closures passed inline may capture
  and mutate outer lets; `let _ = v.field` consumes fields but not a
  `Shared` payload (those need `release`); multi-arg closures are
  `|a: T, b: U| -> R`.

### Not verified (carried forward)

- All L1–L4b carries. Plus: the engine has met no wire yet (L4d: the HTTP
  server/client + log persistence + two-peers-real-sockets), no Mac sync
  panel (L4e) and no Android host (L4f) — "actual Mac/Android encrypted LAN
  sync" still awaits the device or an emulator.

## L4d — Wire port: protocol v1 over HTTP, handler + client + engine-over-wire (`inkfish_core`) — 30 December 2026

L4c gave the engine nothing but in-memory doubles to talk to. L4d is the
wire: the Mac-side handler (`sync_wire_handle`, the transport-agnostic port
of `server.ts`'s `createHandler`), the phone-side client (`client.ts`:
sealed calls with a replay guard, jittered retries, discovery, pairing, the
progress poster, mark-done), and `SyncRemote.Http` — the L4c engine's
`SyncRemote` trait implemented over the wire, so the engine runs against a
real Mac handler unchanged. Capstone: two Blood peers converging over real
sockets (server thread + `http.serve_on` + `Client.Reactor`).

### What ships

- `core/sync_wire.blood` (2 493 lines) — compat (peer versions from loose
  headers, the compat matrix, 426 bodies), progress (stages, percent/eta/
  mb/secs/lines, `clean_run`/`clean_progress`, runs cap), log (entries,
  cap-100, same-kind collapse, summarize, short errors), every wire
  message (`@derive(std.Json)` with per-field renames/`omit_empty`),
  `SyncWireState` + the handler (hello/pair/manifest/get/chunk/put/apply/
  progress/done, nonce replay guard, 5-minute skew, changed/notes/
  progress/finished drain sinks), `SyncWireApp` (the `http.App` layer for
  `serve_on`), the `SyncWireFetch` service + its `.Http` layer over
  `http.Call`, the `SyncRemote.Http` layer (4 attempts, 300 ms base, 4 s
  cap, full jitter), pair/discovery/mark-done, the throttled progress
  poster, and JSON-file log persistence.
- `fixtures/sync/capture_wire.ts` → `wire_vectors.json` + `wire.blood.txt`:
  23 wire samples through the real `createHandler` (fixed key, counting
  nonces, fixed clock) — every endpoint's request + response JSON, plus the
  compat/progress/log vectors rendered with the same canonical shows the
  Blood tests mirror.
- `core/sync_wire_tests.blood` (1 913 lines, 18 tests) — the pasted vector
  block, the byte-exact wire-sample replay, the handshake/discovery/pair
  suites (compat.test.ts + e2e.test.ts), the engine over the wire via
  `SyncWireFetch.Direct` (e2e: pair/sync/merge/strangers + big-deletion
  hold/keep/apply), poster + mark-done over the wire, the log-persistence
  round-trip, and the two-peers-real-sockets capstone.
- Package wiring: the `http` Dep (caps Clock/Fs/Net/Process/Random/
  Scheduler) on `inkfish_core` + `apps/mac`; `package.lock` refreshed.
- `core/sync_engine_tests.blood`: the Mem/Ci store layers `shift_remove` —
  `std.Map.remove` moves the last entry into the hole while the oracle's
  JS Map removes in place, and the sealed manifest bytes pin iteration
  order.

### The exit gates — how each passes

- **Existing test vectors + parity**: 172/172 (154 at L4c + 18). All 23
  wire samples are byte-exact: status, sealed body (nonce‖ct‖tag) and
  unsealed JSON equal the oracle's `createHandler` output. The nonce
  schedule is pinned too — 34 counting draws in the capture's call order,
  including the pair sample's record re-seal.
- **Actual encrypted LAN sync**: the socket capstone pairs via QR over
  loopback HTTP (sealed envelopes, XChaCha20-Poly1305, AAD-bound) and
  converges a 3-file vault (2 pulls + 1 daily merge), then idles. Real
  Mac/Android hardware still waits on L4f (the Android toolchain is proven
  since L4a).
- **Conflict/no-loss repair over the wire**: concurrent different-line
  edits merge on the cached base; same-line edits inline both alternatives
  (no conflict copies); renames + a remote deletion propagate; a stranger
  (wrong key) gets nothing and an unknown device is told "no longer
  paired".
- **Synthetic edits/secret/scratch not in the manifest**: the handler
  filters with `safe_rel` + `sync_ignored` exactly like the oracle (same
  pins as L4a/L4c).
- **External provider failure safe**: transient statuses (≥500/408/429/422)
  plus transport/decoding failures retry 4× with full jitter; auth/
  handshake/bad-request failures don't; a Mac without `/v1/progress` (404)
  makes the poster go quiet for the session, and flush always lands the
  newest value.
- **Unpair**: app-level (peer-record removal) — L4e.

### Measurements (this machine, in-process, `Clock.Live`)

- Sealed manifest round-trip (client seal + handler open/list/seal + client
  open): **122 µs** in process (`SyncWireFetch.Direct`), **304 µs** over a
  loopback socket (`SyncWireFetch.Http` + `serve_on`) — the HTTP framing +
  thread hop cost ~180 µs per call here.
- QR pairing over the socket: **<1 ms** (one discovery probe + the pair
  call).
- Fresh-phone convergence run over the socket (2 pulls + 1 merge, then the
  idle plan): **~1 ms**.
- Suite: **172/172** (158 executed + 14 cached); `check` ok; `audit` ok;
  app `build` ok (the wire is not wired into the app yet — L4e).

### Design notes worth keeping

- **`http.App` is not Shareable** — it cannot be captured by a
  `Thread.spawn` closure. The server thread's entry fn takes only `Shared`
  handles as its argument and builds the `SyncWireApp` + `SyncFs.Ci`
  layers *inside* the thread; the entry's `needs` (Net/Poll/Clock/Random)
  resolve against the test's provide at the closure's definition site.
- **`Shared.share()` yields the second handle** — one per thread (main
  writes the stop flag, the server's tick reads it). Every `Shared` is
  released exactly once, and `defer`/`errdefer` cover every exit path: the
  linear check is per-path, so a `fail`/`?` early exit leaks nothing.
- **`?` unwraps the `fails` row only** — a `Result`-returning fn's
  `Result` survives `?`; the pair tests match `Result.Ok/Err` explicitly.
- **The nonce schedule is a vector**: `Random.Fixed` (one nonce forever)
  trips the replay guard on the second sealed call, so the wire tests use
  a counting-nonce layer (0x7f-filled, last byte counts up) mirroring the
  capture's `fixedRandom` — and the pair sample's record re-seal is
  consumed as one more draw.
- **Map order is wire order**: sealed manifest bytes pin `std.Map`
  iteration (insertion order, but `remove` moves the last entry into the
  hole) — hence `shift_remove` in the store layers.
- **Two port bugs the vectors caught**: `lanSubnetPrefix` must return
  THREE octets (`192.168.1`, the port returned two) and require exactly
  four 1–3-digit octets ≤ 255; and `findMacHello` must only accept a probe
  whose id matches — another device's hello is an outcome, not an answer.
- **Recorded gaps vs the oracle** (module docstring): discovery probes
  sequentially (results and probe outcomes match; wall time and in-flight
  cancellation don't); the poster's background timer becomes a throttle
  check on post (flush covers the last one); the server's promise lock is
  implicit (one reactor turn per request); `SyncRemote.Http` errors fold
  into `std.sys.IoError` (the HTTP status rides `path`); caps count bytes
  (UTF-16 units in TS); `readRange` falls back to read+slice.

### Not verified (carried forward)

- All L1–L4c carries. Plus: no device yet (adb empty) — "actual
  Mac/Android" sync waits on hardware or an emulator at L4f; the wire is
  not yet in the Mac app (pair QR panel, sync panel, listener on dev port
  47822, manifest exclusion gates, unpair) — L4e.
