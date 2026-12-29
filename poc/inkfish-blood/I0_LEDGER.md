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
