# Fixtures (I0 placeholder)

Synthetic inputs the Blood workspace replays against the TypeScript oracle
(design doc sections 2, 5 and 6). Never the real vault, keys or user data;
capture scripts and sets land with each gate.

Planned sets:

- `vault/` — synthetic Markdown vault: frontmatter variants, wikilinks and
  backlinks, relative links/attachments, daily/journal names, Unicode and
  case-colliding paths, assets. Oracle: `src/main/fixtures/`,
  `src/main/vault/*.test.ts`, `src/shared/*.test.ts`.
- `sync/` — protocol v1 golden vectors: envelope bytes (base64 of
  24-byte nonce || XChaCha20-Poly1305 ciphertext+tag), AAD strings, headers,
  pair QR payloads, tamper/replay/truncation cases. Oracle:
  `src/shared/sync/{e2e,resilience,converge}.test.ts` and
  `android/test/sync-compat.test.ts`.
  **Landed at L4a**: `capture.ts` (bun, repo root) writes `vectors.json` +
  `vectors.blood.txt`; the codec tests embed the generated block.
  **L4b adds** `capture_planner.ts` → `planner_vectors.json` +
  `planner.blood.txt` (plan/diff3/note/paths/renames parity).
  **L4c needs no capture**: the engine's parity cases are hand-ported from
  the TS test suites (converge/resilience/renames/e2e) into
  `core/sync_engine_tests.blood`.
  **L4d adds** `capture_wire.ts` → `wire_vectors.json` + `wire.blood.txt`
  (23 wire samples through the real `createHandler` — fixed key, counting
  nonces, fixed clock — plus compat/progress/log parity vectors); the
  generated block is pasted into `core/sync_wire_tests.blood`.
- `editor/` — Markdown documents for the I0/I1 editor spike: IME/marked
  text, bidirectional text, 1k+ line notes, task boxes, fenced code.
- `autosave/` — 400 ms debounce, flush-on-quit, conflict/diff3 cases.
  Oracle: the `src/shared/autosave.ts` contract and quit/autosave tests.

Status: `vault/` landed with the L2 gate (synthetic Markdown vault: frontmatter,
wikilinks + backlinks, relative links, tasks, quotes, a fenced block, tables,
Obsidian + markdown images, hidden `.obsidian/` and a non-Markdown file the
tree/manifest must exclude — the same shape `core/vault_tests.blood` seeds in
MemFs). `editor/` and `autosave/` remain placeholders; their capture scripts
arrive with I4.
