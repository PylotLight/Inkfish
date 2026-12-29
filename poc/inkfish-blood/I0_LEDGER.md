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
- Fixture capture scripts (`fixtures/README.md`): synthetic vault + sync protocol
  vectors from the TS oracle — land with I2 (vault) and I4 (sync).
- Full command/IPC/prefs inventory of `src/main` — starts with I1.
- Real-window checks: TCC prompts, status-item/panel levels, hotkey registration
  refusal, dev vs release profiles, Finder launch/quit — I1.
- macOS floor: this machine is 27.3.1; the design floor is 15.4 (compiler floor 15.0)
  — establish the actual minimum on the first I1 build and record it here.
