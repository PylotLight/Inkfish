# Vendored — fishkit_ui 0.1.0

Verbatim snapshot of Surffish's `poc/fishkit/kit/ui`, taken as Inkfish's
second-consumer proof for the FishKit reuse plan (design doc section 3:
"import via pinned source and package path … record MIT license and source
digest").

- **Source:** <https://github.com/PylotLight/Surffish> @ `b1ec7ef653db67af1244eac765661829bcea5031` (v0.3.0-beta.6), path `poc/fishkit/kit/ui`
- **License:** MIT — Surffish root `LICENSE`, copied here verbatim.
- **Toolchain:** Blood 0.0.26 (workspace `toolchain` pin). `ui` resolves to the v0.0.26 release commit `5e39bf1df33b6f948a10ad29dc8060682bf0233d` through `package.lock`.
- **Local delta vs the b1ec7ef snapshot:** `package.blood` declares `Dep { name: "ui.tokens", source: .Blood }` — the same one-line absorption upstream made in Surffish `daaf58f4` ("upgrade Blood toolchain to 0.0.26"), because 0.0.26 refuses undeclared direct package deps. All other files remain verbatim b1ec7ef; upstream's later kit/ui feature work (debounced hover, split/reader view) is deliberately not pulled in.
- **Extraction plan:** promote to a standalone versioned FishKit package once both consumers compile and test at the same pin (design doc section 3; Surffish portfolio doc section 6). Record upstream deltas when re-syncing; do not fork permanent copies.
- **Snapshot digests (SHA-256, taken 25 December 2026; also `tools/vendor-digests.txt` for `build.sh audit`):**

| File             | SHA-256                                                            |
| ---------------- | ------------------------------------------------------------------ |
| chrome.blood     | `435ae6138f062ec66779d396dc361596854a14eefb3318d8118d338c67adb340` |
| components.blood | `db124e0cf1eea89f94cf4de3681aad814dd9430977425f03bb1f9f8436ea5aca` |
| package.blood    | `00b5010c7ea7443e09ac0e372dddf911e3d3158c5f0f97049c86ad8d973106bf` |
| README.md        | `c534f5f309187c3b208796a75f8b1bee30b270e5d121431d4b870ebc772093a6` |
| shell.blood      | `01115c2c1a823f9a7662e887f2685131553a56732fe4c08e44d9b91b6bd2b134` |
| tokens.blood     | `f793dbaf24527ceb333a1befbd430a7efdfc1dcf409e40a9d3beb158fd17ffe7` |
| ui_tests.blood   | `0db6533d970d43acd186ddb0679e63477e730a966c87f39d44c1e95e2ffabd9d` |
| LICENSE          | `0f2ac613459f2717f266ee53b5216664218667868fd33495d288dc796514b6b8` |
