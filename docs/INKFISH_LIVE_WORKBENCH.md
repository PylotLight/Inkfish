# Inkfish Live — one native text workbench

**Design proposal • 30 December 2026 • follow-up to [Blood-native rebuild](BLOOD_REWRITE_DESIGN.md).**

**Decision:** consolidate the planned text/code editor into Inkfish. Ship a single macOS app with three explicit contexts (Notes, Live, Scratch). Keep the Android companion focused on synced notes. Keep Dropfish as a separate, resident Quake terminal, with common terminal technology and a deliberate handoff. This is an implementation guide, not a claim that the native build exists.

![Inkfish Notes, Live and Scratch concept](inkfish-live-concept.svg)

_Illustrative layout, not a running application screenshot. All labels and content are synthetic; Notes and Live show two states of the same workbench, not two apps._

## 1. Product pitch and jobs to be done

An Obsidian-like notes app, a lean native text editor (with enough of VS Code for daily work), and temporary text editing in one familiar window. A Markdown note and an ordinary README should be edited with the same buffer, formatted by the same renderer and use the same selection, search and undo machinery. A full terminal is available inside a project without making terminal utilities the focus of the app.

| Context      | Notes                                                        | Live                                                                                           | Scratch                                                                  |
| ------------ | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Start        | Last note or Today; global quick capture                     | Last Live session or empty editor; no forced folder picker                                     | Immediately Untitled, no path                                            |
| Files        | Chosen persistent vault; folders, notes, assets              | Any file or explicitly opened directory, not necessarily a repo                                | Unsaved buffer, optional local recoverable draft only by explicit choice |
| Left rail    | Today, inbox, library, tree, tags, backlinks/search          | File tree, search, changes; collapse when no folder                                            | Optional recent scratch list; normally collapsed                         |
| Editor       | Markdown live edit, raw source, preview, split               | Raw/code by default, Markdown preview/live edit, read-only large/binary preview as appropriate | Plain text by default; optional syntax/Markdown/JSON                     |
| Bottom panel | Closed; status and sync, no automatic tool execution         | Collapsible terminal, problems, output                                                         | Closed; terminal only after explicitly opening a trusted Live workspace  |
| Persistence  | Atomic autosave, sync policy, backed-up Markdown/attachments | Explicit save by default; opt-in per-workspace autosave; local files stay local                | Explicit Save As / Move to vault / Discard; no implicit note creation    |
| Search scope | Vault only, disposable FTS5 index                            | Current explicitly opened roots/files, respects ignore rules                                   | Current buffer and local open tabs                                       |
| Android      | Full shared Notes document/vault/sync workflow               | Not required for initial APK                                                                   | Quick note capture, not arbitrary desktop project sync                   |

Mode switch is **navigation and policy context**, not a second editor implementation. A global mode switch (suggest Cmd+1/2/3 only if unclaimed; otherwise configurable) preserves tabs, split layout, selected tree item and scroll/selection for each mode. On new install with no vault, still offer a blank editor. Last session restore is explicit and configurable; deleted paths show a clear file-missing state rather than forced project selection.

The conceptual layout uses a common native titlebar, traffic lights, minimal mode switch, command palette, collapsible left rail, tab strip, editor area and status line. Live can split two source views, or source/editable Markdown and rendered Markdown. Notes can split two notes or raw and preview views. Each group has its own tabs; document ownership is process-wide. A global capture hotkey opens a tiny Notes panel irrespective of the active mode. Its Save action writes only to the configured vault/inbox; if missing, choose a location instead of redirecting silently.

### Non-goals

No Electron/Monaco/VS Code extension runtime, no second browser engine, no hosted sync service, no full IDE/debugger/build system, no automatic remote development agent, no terminal emulator rewrite, no phone sync of arbitrary projects, no mandatory project or AI account. Language support is via external language servers installed by the user and a plaintext/syntax fallback for everything else; do not claim universal LSP parity. Do not create a new product or repo. Continue shipping existing Inkfish while the parallel native build matures.

## 2. Architecture and data boundaries

The diagram separates presentation modes, shared editing, storage policies, platform effects and network/terminal ownership. Dashed relationships are future integration, not dependencies required for initial shipment.

```mermaid
flowchart TB
    subgraph Mac["Inkfish.app — one native macOS process"]
       Shell["FishKit workbench<br/>mode switch · windows · palette · tabs · splits"]
       N["Notes mode<br/>vault tree · capture · backlinks"]
       W["Live mode<br/>file tree · Git · LSP · terminal"]
       S["Scratch mode<br/>Untitled · preview · Save As"]
       C["Document registry<br/>one owner per open file · revisions"]
       E["Shared document core<br/>buffer · edit transactions · undo · ranges"]
       R["Shared editor renderer<br/>viewport · selection · IME · syntax · Markdown source maps"]
       P["Storage policy router<br/>identity + context + explicit transfer"]
       NV["Vault service<br/>Markdown + assets · atomic saves · FTS"]
       WV["Workspace file service<br/>local filesystem · save/conflict · ignore rules"]
       SV["Scratch service<br/>memory / explicit local draft"]
       T["Terminal session manager<br/>ui.terminal + vt + pty"]
       G["Workspace services<br/>LSP stdio · local search · system git"]
       Y["Shared Blood sync engine<br/>QR pairing · v1 codec · merge · transfer"]
       Shell --> N & W & S
       N & W & S --> C
       C --> E
       E --> R
       C --> P
       P -->|Vault policy only| NV
       P -->|Ordinary file| WV
       P -->|No path| SV
       N --> NV
       W --> WV & T & G
       NV <--> Y
       G -->|versioned edits| C
    end
    subgraph Android["Inkfish Android — BloodView + tiny OS host"]
       AN["Notes + capture<br/>native input / Markdown preview"]
       AE["Same compiled<br/>document + vault + sync packages"]
       AV["Phone vault<br/>app-owned or SAF tree"]
       AN --> AE --> AV
    end
    subgraph External["Other local processes"]
       D["Dropfish.app<br/>global Quake window · own PTYs"]
       LS["Installed language servers<br/>approved workspace scope"]
       SH["Shells / CLI tools<br/>login env, selected cwd"]
    end
    Y <-->|"paired LAN / explicit VPN · encrypted content"| AE
    G <-->|"JSON-RPC stdio"| LS
    T <-->|"PTY I/O"| SH
    W -.->|"Open directory in Dropfish (later)"| D
    classDef sync fill:#24463b,stroke:#70d2a1,color:#f5fcf8
    classDef local fill:#303848,stroke:#94a8c7,color:#fff
    classDef core fill:#472b3a,stroke:#db7395,color:#fff
    class NV,Y,AN,AE,AV sync
    class WV,SV,T,G,D,LS,SH local
    class C,E,R,P core
```

**One authoritative document:** no editor-specific persistence or independent Markdown buffer. Notes live preview and source view share the same edits, revision and undo stack. Rendered Markdown is derived from a tagged revision, never the source of truth. The UI's view state can differ per tab/group/window. Each edit goes through one owner, and storage decisions never depend on the mode switch alone.

### Context and storage identity

Use explicit tagged data in the registry and effects. These are contracts to implement, not invented available Blood APIs:

- **DocumentId** opaque process-local ID. **FileIdentity** canonical path plus validated file identity, case/Unicode-aware according to volume, and context policy (Android URI + provider document ID rather than a POSIX path). Deduplicate aliases for the same underlying file including across tabs/windows; retain the original display path. Hard-link/symlink ambiguity detected and handled explicitly. Canonicalize and validate at every storage boundary; no symlink escape from a vault.
- **DocumentKind:** VaultFile(vault ID + relative path), WorkspaceFile(canonical local path + workspace ID or standalone), Scratch(scratch ID). Classification occurs once on open, or a deliberate reclassification transaction. If Live opens a file _already inside the actual active vault_, it is a vault-managed file (warn and open with Vault policy or require a separate copy outside); never create a second local writer that bypasses sync. Opening a workspace root which contains the vault does not recursively import it; exclude vault-managed files from workspace index/search by default and surface contained vault paths explicitly. A vault must not accidentally point to the home directory or a project root; setup validates scope and warns about secrets / nested repos.
- **DocumentState:** buffer, revision number, last saved revision and disk fingerprint, dirty status, encoding/line ending, edit history, optional read-only reason. A renderer sees immutable snapshots or revision-bound views. No direct filesystem writes from editor widgets, language servers or Markdown renderer.
- **ViewState:** cursor/selection(s), scroll anchor, fold regions, preferred wrap/font, preview/source mode, selected tab group. Same document can appear in multiple views without duplicating content.
- **SessionState:** active mode, per-mode layouts and open paths, trusted roots, settings. Save layouts and paths separately from file contents; never persist secret buffer text or terminal transcript on default settings. Scratch recovery opt-in is local-only and conspicuously labelled; offer explicit save/discard confirmation for dirty untitled buffers when quitting. Non-secret workspace recovery may eventually be opt-in in private application support; don't persist sensitive drafts by default.
- **EditTransaction:** text spans + replacement bytes + origin + base revision, applied atomically; coordinates map cleanly among byte offsets, grapheme boundaries and UTF-16 positions. One revision increment per transaction; undo reverts entire multi-file/refactor operation where feasible and records separate file operations safely. No lossy conversion of encodings or newline style.
- **SaveRequest:** document ID, expected revision, expected disk fingerprint, storage policy. A filesystem service writes via atomic temp/rename where supported, validates preconditions and reports success/failure; UI never clears dirty if newer revision exists. External modification triggers reload if clean or compare/merge/copy if dirty (never clobber). Binary and unsupported encodings open read-only or ask explicitly, not force decode/rewrite.

```mermaid
stateDiagram-v2
    [*] --> Untitled: new scratch
    [*] --> VaultFile: open known vault item
    [*] --> WorkspaceFile: open local file
    Untitled --> WorkspaceFile: Save As outside vault
    Untitled --> VaultFile: explicit Move to vault
    WorkspaceFile --> VaultFile: explicit copy to vault + open new copy
    VaultFile --> WorkspaceFile: explicit copy/export outside vault
    WorkspaceFile --> WorkspaceFile: edit or mode switch
    VaultFile --> VaultFile: edit or mode switch
    Untitled --> Untitled: type / preview / switch mode
    VaultFile --> [*]: close view after save or discard decision
    WorkspaceFile --> [*]: close view after save or discard decision
    Untitled --> [*]: discard after confirmation
    note right of WorkspaceFile
      The original is not deleted by copy.
      No automatic upload, sync or indexing into Notes.
    end note
```

### Save vs sync: make the privilege boundary real

```mermaid
sequenceDiagram
    actor U as User
    participant V as View (any mode)
    participant D as Shared document owner
    participant P as Storage policy router
    participant F as File service
    participant Q as Paired sync engine
    U->>V: Edit
    V->>D: Apply edit at current revision
    D-->>V: New revision / dirty
    V->>D: Save (Vault autosave or explicit Live Save)
    D->>P: Save request with identity, revision & fingerprint
    P->>F: Validate path, check disk state, write atomically
    alt external edit or failure
      F-->>D: Conflict (do not replace)
      D-->>V: Preserve draft; offer compare / retry / Save As
    else verified save
      F-->>D: Saved revision, new fingerprint
      D-->>V: Clean only if same revision
      opt document is an allowed VaultFile
        P->>Q: Vault changed (manifest of allowlisted notes/assets)
        Q->>Q: Pair / compare / merge / verify
      end
    end
```

The sync service receives a **vault capability** with a validated allowlist of Markdown and attachments, never a general document registry, open buffer, workspace metadata, code search index, terminal or arbitrary file reader. Exclude secrets, app caches, scratch, hidden files (including .git, .env and .ssh), project roots, temp/partial files, trash, symlinks escaping the vault. Existing Markdown and permitted attachments continue to sync. Links to local projects are references only; phone can show a missing/local link, not receive contents. Introducing a local document to the vault requires a deliberate copy (destination review and collision-safe create). Move-to-vault for scratch explicitly creates a note and then changes ownership; there is no source disk file to delete.

Requests for `.env`, keys, certificates or similarly sensitive files: syntax coloring offline, no external LSP/AI/remote fetch by default, no autosaved recovery text, no full-text cache or sync; disable Live workspace content indexing for known secret patterns. User can search a specific open file explicitly in memory. Do not auto-execute .env, workspace settings, git hooks, code or shell snippets because a file was opened. Make "Local only" vs "Vault sync" status clear, not decorative. P2P design from the base doc applies unchanged: same wire behavior with libsodium, OS-protected keys, QR confirmation, conflict/large-delete guards; no new network dependency for code editing. Native apps start with isolated dev profiles and synthetic data.

## 3. Which projects to use, and what to actually port

| Source (pinned donor)                                                                                                                                                                                                                                                                                                       | Use directly or adapt                                                                                                                                                                                                                                                                                                                                                       | Avoid                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Folio](https://github.com/mifwar/folio/tree/09646d327dd5396f6a9ce9c9289d650703430b7e), MIT                                                                                                                                                                                                                                 | Desktop note workbench shape, Markdown inline edit and source/preview, links, tab/split interactions, user-owned arbitrary folders; seed the first Mac UI                                                                                                                                                                                                                   | Its branding/updater, PARA assumptions, remote image downloads, duplicate file state                                                                                                                                                       |
| [Lancet](https://github.com/blazee5/lancet/tree/8e480899703d4b453c32fc31183c6049c0a95875), MIT, .23                                                                                                                                                                                                                         | [text.blood](https://github.com/blazee5/lancet/blob/8e480899703d4b453c32fc31183c6049c0a95875/text.blood) piece-table and range/index API; `doc.blood`, `io.blood`, `view.blood`; [lsp.blood](https://github.com/blazee5/lancet/blob/8e480899703d4b453c32fc31183c6049c0a95875/lsp.blood) and server lifecycle; `term.blood`, `shell.blood`, Git and file navigation patterns | Whole second editor app, unconditional project trust, remote commands, claiming its reported benchmarks apply to Inkfish                                                                                                                   |
| [BloodNote](https://github.com/metaforismo/bloodnote/tree/c389f5042f9c2cb1e4a4e136c842199ca2d2693a), MIT                                                                                                                                                                                                                    | Rope candidate, UTF-8/property tests, viewport line-height cache/overscan, incremental search and FTS, crash-safe save tests                                                                                                                                                                                                                                                | Fixed ID-layout storage; second document model; Mac-only glyph code directly on Android                                                                                                                                                    |
| [FishKit](https://github.com/PylotLight/Surffish/tree/c405269921843329ee95f53989719f7542ae4939/poc/fishkit/kit/ui)                                                                                                                                                                                                          | Native chrome, tokens, component review gates; layout/palette patterns                                                                                                                                                                                                                                                                                                      | Browser/WebKit navigation/runtime                                                                                                                                                                                                          |
| Official Blood 0.0.26 [ui.terminal](https://github.com/anomalyco/blood/blob/v0.0.26/pkg/ui/terminal/README.md), [vt](https://github.com/anomalyco/blood/tree/v0.0.26/pkg/vt), [pty](https://github.com/anomalyco/blood/blob/v0.0.26/pkg/pty/README.md), [bterm](https://github.com/anomalyco/blood/tree/v0.0.26/apps/bterm) | Embeddable terminal parser, pane, I/O, resize, selection/scrollback/theme, terminal host patterns                                                                                                                                                                                                                                                                           | Reimplement xterm/VT or copy the whole Dropfish quick-window lifecycle                                                                                                                                                                     |
| [Dropfish](https://github.com/PylotLight/Dropfish/tree/9a02ea0883d06449b7dcf28896e191786261672f)                                                                                                                                                                                                                            | Existing separate Quake terminal UX; configuration defaults, shell profile and tested interaction patterns                                                                                                                                                                                                                                                                  | Importing its executable or changing its global shortcut; its current package pins [blood-ui v0.0.25-dropfish.2](https://github.com/PylotLight/blood-ui/tree/v0.0.25-dropfish.2), not .26. Do not mix these UI/native ABIs in one process. |

**Editor decision:** this combined product needs a proper general-purpose text buffer, not a note-only block editor. Build the M0 Folio desktop shell and Android BloodView spikes as planned, then compare Folio's existing editing model, Lancet's piece table and BloodNote's rope against one small, shared contract harness. I favor the Lancet piece table as the first _general editor_ candidate because it deliberately handles ordinary files, large logs and undo while Folio supplies the note/Markdown UX. A BloodNote rope is an equally reasonable choice if it offers a cleaner portable fit or better mutation complexity. Choose one after M0 (keep Folio's model if it actually passes the same tests without major rework). Port just that buffer, adaptation layer and its tests; discard provisional model before M1 so no two live edit engines. Markdown renderer consumes buffer ranges and source maps. Notes formatting does not imply a different document representation.

M0 compare actual builds pinned to .26 (original toolchain only to establish donor baselines). Harness: 50 KB Markdown, 1 MB Unicode note, 10 MB multiline log, 100 MB read-only/edit stress as feasible; cold/warm open, viewport scroll, random edit/undo, p95 key-to-visible, memory, IME and byte-exact save, mobile keyboard and grapheme boundaries. Record commands and observed results. Large files can switch to read-only/streamed views initially; do not flatten gigabytes just to highlight or build LSP. Keep MIT notices and imported commit IDs in the native workspace; avoid pulling in future breaking upstream changes automatically.

## 4. Native workspace and module map

Extend the existing `native/` layout from the Blood rebuild. These are target module names, not fabricated implementation files.

```text
native/
  packages/
    document/        # selected buffer, edit transactions, shared undo & text ranges
    markdown/        # parser, preview projection, source spans, links/images policy
    editor/          # viewport/layout adapter, selection, IME, syntax, find, panes
    registry/        # document identity and ownership, snapshots/revisions, save intents
    storage/         # mode policy, common filesystem abstraction and conflict/recovery
    vault/           # Markdown/attachments, capture, links, trash, autosave
    index/           # notes FTS cache, independent Live search results
    sync/            # existing v1 QR pairing/merge/transfer, vault-only capability
    workspace/       # roots, tree, standalone docs, search, trust/session config
    language/        # LSP framing, server discovery, requests/diagnostics by document
    git/             # safe local status/diff/read; system git writes from user commands
    terminal/        # adapter to official ui.terminal / vt / pty, session ownership
    inkfish_core/    # mode routing, command registry, state + typed effects
  apps/mac/          # FishKit titlebar/mode rail, view host, Windows/panels
  apps/android/      # Notes subset, core document/vault/sync; no LSP/PTY packages
  hosts/             # Mac OS / Android JNI platform services
  tests/fixtures/    # donor buffer tests, synthetic workspaces/vaults, old v1 vectors
  vendor/            # pinned, licensed source imports
```

Keep core packages platform independent. Avoid unnecessary separate packages up front if one application module is sufficient; these are architectural boundaries. Begin in a single workspace and extract shared FishKit document/terminal packages only when there is a real second consuming app and compatibility can be verified. The command palette is a registry of typed action IDs and capability requirements, not a shell interpreter. Mode routing changes available actions: Notes quick capture/search/sync; Live open root/find/terminal/language/Git; Scratch clear/export/move. Global Open File chooses ownership according to real path. Use reducers and event queues, with I/O, watcher, Git, LSP and PTY effects on workers, not UI thread. Debounce expensive search/preview, cancel obsolete tasks by revision/selection; ignore stale responses. Avoid fully rerendering desktop or mobile during terminal output and Markdown scrolling.

### Editor and Markdown detail

- Editor always supports empty buffer, file load/save/save as, moving between pane groups, undo/redo, find, line numbers optional, wrap, zoom,font, keyboard and pointer selection. Start with UTF-8 + BOM / LF / CRLF fidelity. Detect binary; safe read-only preview. Add UTF-16 and other encodings only with explicit round-trip tests. Preserve unknown Markdown syntax, frontmatter, code fences and relative links. Don't execute Markdown HTML/scripts or auto-fetch remote images. Preview can be plain rendered/read-only first; live inline formatting is acquired by viewport transform and source spans, not a second HTML-editor model.
- On Mac use Blood native text input selection/IME and rendering, test Apple accessibility, mixed graphemes and programmatic edits. Android official BloodView native text overlay may initially edit plain source and show rendered preview on toggle. Android data/core remains shared; defer complex desktop coding UX/terminal. Ensure editor maps UTF-8 bytes to grapheme positions, UTF-16 for platform/LSP; asynchronous style and diagnostics tied to document revision.
- Live file explorer opens individual files without adding to a vault or demanding a directory; use a chosen root for tree/search/trust if user chooses one. Restore standalone tabs without a root; rooted workspace can have additional roots in a later milestone. File operations (rename/delete/move) are scoped, show collision/errors and use trash where applicable. Live rename does not auto-rewrite notes links. Vault rename uses its note link service.

### Terminal and Dropfish: consolidate technology, not processes

- Embed **official** `ui.terminal` in a resizable bottom panel, start PTY only when user chooses New Terminal inside explicitly trusted workspace. Root or active-file directory chosen visibly; ordinary user's login shell (fish/zsh), correct env/PATH, standard SSH config, no automatic script or command. Use existing `pty` lifecycle, `vt` parser and snapshots. Colors/font/themes may share tokens with Dropfish but no private transcript exchange. Include terminal tabs, status, search/safe paste, keyboard routing, resize and quit confirmation. Test vim, tmux, fzf, long output, ctrl-c, fish/zsh, Codex/other CLI agents. Terminal control sequences must never trigger unsolicited app commands, clipboard writes or file/network disclosure.
- Mode switch/panel hide leaves live PTY process and scrollback intact; terminal session owned by Live workspace, not by currently focused editor. Switching documents cannot change the shell cwd silently; new sessions use active workspace default. Closing panel hides it; closing a terminal session explicitly terminates its own process/job with confirmation; closing workspace with active jobs allows cancel or keep workspace open. Quit confirms running jobs, releases owned handles. Restart may reopen empty shell at previous cwd, **not** resume OS process or token/transcript. Do not persist shell transcript or clipboard by default.
- Dropfish remains an independent `LSUIElement` Quick Terminal for instant global hotkey across apps/Spaces. Do not register a competing global quake hotkey in Inkfish (global capture retains its own configured shortcut). Target shared core only via compatible package versions: Dropfish currently pins Blood .25 fork with patched UI; Inkfish uses .26 until proper cross-port/testing. Do not silently switch Dropfish's runtime; if later extracting common terminal helpers, pin version and test both independently.
- Future optional command “Open directory in Dropfish”: inspect supported public command/URL/IPC before implementation. If not supported, feature-gated proposal to launch a new Dropfish session at explicit directory; use a narrowly scoped, local typed directory handoff, no arbitrary embedded command line shell injection, no transcribed output or keystrokes. Validate path (and don't auto-send secrets). Until that interface exists, simply use Dropfish's global shortcut as today. Session transfer, shared daemon and agent-facing terminal transcripts are deliberately out of scope. This is reuse, not one process attempting to own every terminal.

### Language tooling / local code workbench

- Launch no language server on opening arbitrary file. Explicitly trust a folder (remember decision locally), then start installed server after open of supported language. Discover executable/configured argv with system PATH and root scope. No automatic server install or shell-eval of .vscode config. Keep process scope and environment narrow; unknown folders read/write/plain highlight only. No external servers/AI for .env or secrets. Trust isn't a security sandbox; external language server code can run with user's permissions.
- Port Lancet's JSON-RPC stdio framing and lifecycle to shared document snapshots: initialize/initialized, didOpen/didChange/didClose, negotiated UTF-8/UTF-16 ranges and version/generation, diagnostics, hover/definitions and completion; later formatting/refactor with preview of proposed file edits and explicit apply confined to approved roots. Handle EOF/oversize/timeout/cancellation, server crash with retry action and no blocked UI. No arbitrary execution of server command requests or writes to external paths outside root; user approves expansion. Stale positions/diagnostic revisions discarded. `blood lsp`, installed clangd, gopls and rust-analyzer first; extend from Lancet mappings for Swift, TS/JS, Python, Lua etc only as tested. Blood's own LSP feature support varies; show capability rather than fake affordances.
- Git: begin read-only `git status --porcelain`/diff with argv not shell, no new credential store. Use system git for explicit stage/unstage/commit, user controls push and destructive actions separately; no auto push, reset, forced checkout, hooks/tools on mere open. Read .gitignore for file tree/search; cap output and handle hidden files. External Git changes trigger normal file conflict guard. No build-system/debugger plugins at MVP.
- CLI integration: let user's existing terminal agents work from chosen cwd. No required first-party AI; later optional capture AI as existing Inkfish feature, not implicit transmission of code/notes. Local status/error panels don't log document bodies, auth values or shell secrets.

## 5. Implementation order and validation

This extends, not replaces, the Mac/Android/QR design. The priorities can run on local dev hardware; no new GitHub Actions until explicitly requested. Each slice should be a real runnable vertical feature with measured acceptance; do not ship inactive fake buttons.

| Slice                                   | What to implement                                                                                                                                                                                                                                                                                         | Exit gate                                                                                                                                                                                                                   |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L0 / base M0: select engine + hosts     | Compile pinned Folio and Lancet + BloodNote candidate against .26; reproduce original known behavior with original version as needed. Compare shared buffer tests. Build one Mac window with native text editing and one Android BloodView/IME app. Native sync crypto/HTTP spike remains in base design. | One **selected buffer** with portable range/undo/save tests, pinned toolchain, real Mac and phone runs; measured tradeoff. No unverified "looks fast".                                                                      |
| L1 / base M1: single app shell/registry | Notes / Live / Scratch mode switch, tab groups, command palette, standalone Open File, empty editor, Save As, shared document registry and per-view state; no forced folder picker. Storage policies / mode classification in tests first.                                                                | Two views edit same content with one undo; mode switch keeps tabs, dirty text, focus and geometry. Clean file reload and dirty file conflict guard; explicit copy/new file only. Neither Scratch nor Live leaks into vault. |
| L2 / base M1: Notes desktop             | Folio-derived raw/preview then live inline Markdown, vault tree, links, tags, search and safe autosave, captured images. Add daily/inbox capture after basic editor parity.                                                                                                                               | Copied vault byte/hash round-trip, rename/link tests, same buffer reused in code editor and Markdown source/preview; external edit accepted safely.                                                                         |
| L3: Live basic daily driver             | Folder/standalone file explorer, recent local roots, basic syntax/highlight, search, tabs/split, markdown rendering, local terminal. Root trust and explicit PTY launch.                                                                                                                                  | Open arbitrary .md/.blood/.env/text file without project picker; no changes on open; .env doesn't sync/index; CLI session survives view/mode switch and terminal hide.                                                      |
| L4 / base M2–M3: Android & sync         | Shared Notes editor/vault with Android host, app-private fixture then SAF; v1 protocol port and paired QR workflow. No Live project or terminal features on phone.                                                                                                                                        | Existing test vectors + actual Mac/Android encrypted LAN sync, conflict/no-loss repair; synthetic project edits/secret/scratch not visible in manifest. Unpair works; external provider failure safe.                       |
| L5: coding enhancements                 | LSP diagnostics/completion/navigation/hover/format; read-only Git status/diff, then staged write actions, search and multi-cursor refinements.                                                                                                                                                            | Verified Blood + one independent server on trusted workspace. UTF-16 ranges, stale requests, shutdown/crash/timeout, cross-file edits preview. Explicit terminal/Git operations only, no background arbitrary code.         |
| L6 / base M4+: integrate and polish     | Quick capture / daily / mini-windows, workbench theme/settings, macOS and Android release paths, optional Dropfish directory handoff, optional AI/STT/meeting features, migrated vault copies reviewed.                                                                                                   | Native daily-driver tests on personal fixtures; no unsafe migration of real notes, separate dev bundle, export/rollback, preserve Dropfish behavior.                                                                        |

L2, L3 and L4 can interleave once the common foundation works; **do not postpone phone sync until a complete IDE exists**. The first useful combined Mac build is L3. Android and sync remain essential in L4, while LSP/Git polish can follow.

### Acceptance matrix (minimum before daily use)

| Area                 | Tests                                                                                                                                                                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open context         | Blank Live/Scratch start; single file no directory; folder optional; recent workspace restores layout; Notes quick capture independent of visible mode; drag file into Live explicitly; no mandatory picker.                                                                                            |
| Scope                | Synthetic vault and external repo with .env/SSH-like files; assert v1 manifest contains only allowed vault files; no Live search cache in vault; path alias into vault routed as Notes; nested vault excluded from Live search. A deliberate copy into vault creates a new note and original untouched. |
| Document correctness | Multibyte, CJK composition, emoji, undo/redo, split views, rename, external edit, dirty save races, crash/temp recovery, line ending/encoding fidelity, read-only unsupported/binary, concurrent sync apply.                                                                                            |
| Markdown             | Raw/live/preview switched with matching revision; table/list/link/code fence/Obsidian images, relative URLs and wikilinks. No unknown Markdown stripped; no automatic remote requests.                                                                                                                  |
| Terminal             | Echo, resize once per settled pane change, search/clipboard selection, keyboard shortcuts not eaten by editor when terminal focused, Ctrl-C, long running shell survives mode switch, hide/show; app quit with job explicit; no cross-app process kill.                                                 |
| Language tooling     | Untrusted no launch, missing server clear status, installed server works within chosen root, process exits cleanly, UTF-8/UTF-16 ranges, stale diagnostics rejected, format/rename edits preview, outside scope refused.                                                                                |
| Performance          | Normal notes/typical code file p95 key-to-visible <=2 refresh intervals target on user Mac; long file scroll doesn't block UI; search/index/PTY work cancellable; idle/hide no constant redraw; actual measurements reported, don't cite donor benchmarks as ours.                                      |
| Native polish        | FishKit review gates; text focus and keyboard traversal, accessible labels, actual disabled/error states, light/dark/Reduce Transparency, stage/restore layout, visible sync/local policy.                                                                                                              |
| Release              | Existing app untouched until acceptance. Original vault backups, new isolated dev profiles, re-pair, deliberate migration, no parallel writable legacy/new processes, no automatic CI/tag/release.                                                                                                      |

## 6. First actionable agent handoff

1. Read this document and [the base rebuild](BLOOD_REWRITE_DESIGN.md) plus existing repo tests. Work in a new implementation branch; use local test-only vault/root; pin .26.
2. Import Folio's minimal Mac workbench seed and choose one general text buffer using L0 evidence, with license notices. Prove native Android multiline editor through the official BloodView path; no production migration.
3. Implement L1 with **three real modes, a shared registry and storage policy** before polishing. Build and run the actual Mac window; demonstrate switching Notes/Live/Scratch without losing content. Include real open/save/preview and an explicit local-vault transfer test. No dummy UI, no unwanted file/network I/O.
4. Add the embedded `ui.terminal` after baseline file editing, test with a real shell; don't depend on Dropfish executable or mix package ABIs. Then build the proper Android QR sync and working Notes path.
5. Report source modules reused vs written, commands and toolchain revision, screenshots, tests and anything not verified. Commit only work actually completed. Do not run CI or publish as part of a source review.

The desired end state is **one Inkfish.app, one Android companion, and one separate Dropfish.app**. One editing engine, shared workbench components, a single local-first sync contract. A lean alternative to operating separate notes, text editor and coding products.

## Source and scope verification

The linked donor repositories, pinned Dropfish package manifest, and Blood 0.0.26 terminal/PTY docs were inspected. Dropfish's .25 fork is not a validated dependency of .26. The code/editor examples are source references to inspect and adapt, not promises of drop-in APIs. This design, architecture diagrams and UI concept do not establish a compiled Inkfish binary, measured speed, native Android test, secure protocol port or running terminal. Those are acceptance gates for implementation.
