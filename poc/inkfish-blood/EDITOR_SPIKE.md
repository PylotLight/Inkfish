# Editor spike verdict — Blood 0.0.26 `SharedDocument` + `View.editor_in`

**Go/no-go evidence • 30 December 2026 • `poc/inkfish-blood/spike/`**
Design: [INKFISH_LIVE_WORKBENCH.md](../../../docs/INKFISH_LIVE_WORKBENCH.md) §3/§5 (L0),
[BLOOD_REWRITE_DESIGN.md](../../../docs/BLOOD_REWRITE_DESIGN.md) §5 (M0), §6 handoff step 1.

## Verdict

**Adopt the Blood editor** (`ui.SharedDocument` + `View.editor_in` over `ui.doc`) as the
single editing engine for Notes, Live and Scratch — on Mac now, on Android through the
same package later. TextKit 2 sibling and WKWebView+CodeMirror are **not** needed for
the MVP route; both stay documented fallbacks (below) rather than build decisions.

One API gap must close before L1's storage router commits (§ "The one gap").

## Machine and toolchain

| Item           | Value                                                                        |
| -------------- | ---------------------------------------------------------------------------- |
| Hardware / OS  | arm64, macOS 27.3.1 (26C91)                                                   |
| SDK / compiler | Command Line Tools SDK 27.3, Apple clang 21.0.0 (clang-2100.5.3.3)            |
| Blood          | 0.0.26 (#26b18274, store vintage #33f2e756), release commit `5e39bf1d`        |
| Harness        | `blood test --engine native`, headless `Scene`/`Window.headless`/`FakeShell`  |

All numbers below are **measured on this machine** by `spike/editor_spike_tests.blood`
(6 tests, all passing; `bash build.sh test` → 20/20 workspace-wide). Not donor benchmarks.

## What was measured

### 1. Large-doc edit cost (`ui.doc` committed splice)

One mid-document 1-byte replace **plus its undo**, p50/p95 over 41 rounds, heap
allocations per pair:

| Document | p50 pair   | p95 pair   | allocs/pair |
| -------- | ---------- | ---------- | ----------- |
| 109 KB   | 12.7 µs    | 51.5 µs    | 2           |
| 1.09 MB  | 110.7 µs   | 142.4 µs   | 2           |
| 10.9 MB  | 440.3 µs   | 661.4 µs   | 2           |

`splice_in_place` rebuilds the whole string per edit → cost is **linear in size**
(~22 ns/KB per edit). At 10 MB a keystroke pair is p50 0.44 ms — far under one 60 Hz
frame. Extrapolating: ~4.4 ms at 100 MB (still usable), gigabytes would need the
design's read-only/streamed view. Two allocations per pair regardless of size.

### 2. Two projections + save in flight

`SharedDocument` with two mounted panes, independent selections/scroll:

- One write from pane B returns the exact `EditDelta { at: 6, deleted: 4, inserted: 1, rev: 1 }`;
  pane A's carets (before the splice) are untouched **with direction preserved**, its
  scroll survives; pane B's straddling selection remaps to `{7, 9}`; both panes reach rev 1.
- A save lifetime ticket started on the document owner **survives the edit** and is
  consumable exactly once afterwards — "closing a pane cannot destroy a pending save"
  holds at the document layer.
- Undo restores the exact seam (`{ at: 6, deleted: 1, inserted: 4, rev: 2 }`); pane A's
  view state is untouched across it.

### 3. Detach/attach

`Scene.detach_editor` moves a pane between two scenes/windows: the source window stops
declaring the field, the destination renders it, the moved pane keeps editing (exact
deltas at rev 1 → rev 2) and its scroll offset (8.0 pt) survives the move.

### 4. IME / marked text

`Scene.mark_document` with a 仮 preedit over a selection: the range expands to grapheme
cluster edges (`{1, 15}` on "Aé👩‍💻Z"), and a conflicting edit from the other pane
starting inside the 11-byte ZWJ emoji expands to one cluster, commits, and **cancels
the preedit** (`eph.preedit is .None && eph.cancel_ime`). Native side carries
`ui_ime.h` (RFC-3629 UTF-8 validation/clamping, commit queue) and upstream has macOS
NSTextInputClient roundtrip tests. UTF-16 for hosts: `edit_utf16` verified — 8 code
units for "a👩‍💻仮b", 4 through the ZWJ prefix, 1 for CJK.

### 5. 1k+ line documents (2 004 lines, 36.4 KB)

Headless `Scene` (420×720 pt), editor inside a scroll, `.Hug` content:

| Metric                          | p50     | p95     |
| ------------------------------- | ------- | ------- |
| Full rebuild (layout + encode)  | 1.84 ms | 2.30 ms |
| **Key-to-visible** (edit + rebuild) | 1.47 ms | 1.61 ms |

Both far under two refresh intervals (33 ms). Accessibility: the frame emits **3
semantic nodes**; the editor field carries `Role.TextField` with a label and the
**full document text as its value** (36 406 bytes = exactly the doc), which maps to
`NSAccessibilityTextFieldRole` on macOS (`mac/a11y_mac.m`). Real-VoiceOver speech on a
live window is a manual L1 check, not verified here.

## The one gap: no public text/rev accessor

`SharedDocument` at 0.0.26 exposes `owner`, `lifetimes`, `new/mount/session/position`,
`View.editor*` and `Scene.{mark,edit,reconcile,detach}_document` — but `doc` and
`panes` are sealed, and **there is no public way to read the document text or
revision from outside the `ui` package**. The spike verified committed state through
returned `EditDelta`s and `session().rev`, and read the text through the accessibility
value pool (`Access.node` → `SemTree.name_bytes`), which works but is indirect for a
save path.

L1's storage router needs the text to write. Resolution options, in order:

1. **Upstream 2-line accessor** (`SharedDocument.text(s) -> view str`,
   `.rev(s) -> u64`) — Inkfish is the natural second consumer to drive it (Surffish
   does not consume `SharedDocument` yet; the kit here is vendored, not live).
2. Interim: read through the a11y value pool after a step (proven in the spike).
3. Last resort: app-side text mirroring via deltas — rejected, it recreates the
   "second document model" the design forbids.

**Gate:** land (1) or agree (2) before the storage router commits in L1.

## Why not the alternatives

- **TextKit 2 sibling** — an ObjC host widget plus a bridge would re-implement what
  Blood already ships (pane sessions, revision-addressed edits, remap, bounded undo,
  IME queue, a11y tree), and it is Apple-only: Android would need a second editor,
  breaking "one editing engine". Keep as fallback only if the Blood editor fails a
  later gate (it did not).
- **WKWebView + CodeMirror** — a second browser engine (a stated non-goal), JS↔Blood
  bridging for every edit/selection/undo, WebKit-owned a11y instead of the native
  AccessKit tree, and bundle/startup cost. Wins only if Blood's editor had failed the
  spike. The Markdown **preview** projection can still be native (design §4) without
  importing a webview for editing.

## Buffer comparison (Folio / Lancet piece table / BloodNote rope) — status

The §3 buffer selection compared candidate *buffers*; `ui.doc`'s committed-splice
string **is** Blood's buffer, and this spike measured it end-to-end (linear splice,
2 allocs/pair, undo/redo, grapheme snapping, ZWJ/CRLF seam fidelity — upstream's
1 107-line `doc_tests.blood` covers the edge cases). The Lancet piece table and
BloodNote rope are therefore **de-prioritized**: they only become necessary if a
working set beyond ~100 MB per document appears, at which point the design's
read-only/streamed view or a rope swap is the move. The handoff's three-way verdict
(Blood editor vs TextKit 2 vs CodeMirror) is answered above; the buffer question is
subsumed by the measurement unless large-file work proves otherwise.

## Not verified here

- A real (non-headless) Mac window with live IME, VoiceOver speech, and Metal paint —
  L1's first real-window run.
- Android BloodView editing (L0's phone half / L4) — needs SDK/NDK/Gradle toolchain.
- Very large files (>10 MB) edit cost and viewport-culled layout — L3+ concern.
- Syntax highlighting, Markdown source maps, find/replace — L2/L3 editor features
  layered on this engine, not spike scope.
