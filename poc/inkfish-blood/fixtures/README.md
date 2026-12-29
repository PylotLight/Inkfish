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
- `editor/` — Markdown documents for the I0/I1 editor spike: IME/marked
  text, bidirectional text, 1k+ line notes, task boxes, fenced code.
- `autosave/` — 400 ms debounce, flush-on-quit, conflict/diff3 cases.
  Oracle: the `src/shared/autosave.ts` contract and quit/autosave tests.

Status: placeholder. I0 records the oracle inventory in `I0_LEDGER.md`;
capture scripts arrive with I2 (vault) and I4 (sync vectors).
