# ST-Card-Workbench Architecture & Milestone Ledger

> **Living Document Rule**: This file is the single authoritative architecture and milestone status ledger for `ST-Card-Workbench`. Upon completing any phase or architectural change, update both **Milestone Status** and **Current Implemented Baseline** in the same commit series so documentation never drifts from `HEAD`.

---

## 1. Milestone Status

| Phase | Scope Summary | Status | Notes |
| --- | --- | --- | --- |
| **Phase 0** | Repository bootstrap, hygiene check script, and master architecture anchors | **Completed** | `AGENTS.md`, `.gitignore`, `scripts/check-privacy.mjs`, and this ledger established |
| **Phase 1** | Extension shell (`#extensionsMenu`), thin lazy-load launcher, responsive container, storage abstraction, isolated `ChatCompletionService` streaming chat, Preset Lens, Prompt Packs, and v2 pre-merge hardening | **Completed** | Implemented & hardened on `feat/phase1-foundation` (`vue-tsc`, Vitest, deterministic split `dist/`, bundle gate, privacy check passing) |
| **Phase 2** | Card/Worldbook/Regex asset IO, read-only card scripts, `<cw_read>`/`<cw_patch>` Staging Diff, optimistic sync guard, and snapshot rollback | **Ready for Coding** | Spec locked in [ACTIVE_PHASE_SPEC.md](ACTIVE_PHASE_SPEC.md) |
| **Phase 3** | Modern MVU (Zod Schema) single-source generation and live sandbox preview for status bars & micro-UI widgets | **Planned** | — |
| **Phase 4** | Side-docked `[Workbench_Test]` live chat audition, World Info dry-run inspection, and one-click error feedback | **Planned** | — |

---

## 2. Current Implemented Baseline

- **Repository Hygiene & Performance Budget Gates**:
  - [AGENTS.md](../AGENTS.md) defines repository hygiene, host boundaries, living-ledger maintenance, pragmatic personal-tool engineering, and lazy-activation performance budgets.
  - [scripts/check-privacy.mjs](../scripts/check-privacy.mjs) enforces pre-commit checks against credentials, non-public IPv4 literals, local user paths, runtime config files, and PNG images containing embedded `chara` metadata chunks.
  - [scripts/check-bundle.mjs](../scripts/check-bundle.mjs) enforces the thin-shell entry size budget (`<= 15 KB` raw for `dist/index.js`), blocks static imports of body/Vue chunks and preload helpers in the entry, verifies hashless deterministic `dist/` artifacts with zero standalone `.css`, and asserts `manifest.json` omits `css`.
- **Extension Manifest & Split Build Toolchain**:
  - [manifest.json](../manifest.json) declares only `"js": "dist/index.js"` (no eager `"css"` entry).
  - [package.json](../package.json), [tsconfig.json](../tsconfig.json), and [vite.config.mjs](../vite.config.mjs) compile Vue 3 + TypeScript into a two-layer deterministic ES bundle without content hashes or modulepreload helpers:
    1. **Thin Launcher Shell (`dist/index.js`)**: host launcher, enable/open settings controls, and open/close orchestrator only (~9.65 KB minified / ~2.92 KB gzip).
    2. **On-Demand Workbench Body (`dist/workbenchMount.chunk.js`)**: Vue 3 runtime, UI components, Store, services, and inlined workbench CSS text (`?inline`), loaded via a single relative dynamic `import('./workbenchMount.chunk.js')`.
- **Host Integration & Zero-Footprint Lifecycle**:
  - [src/index.ts](../src/index.ts), [src/services/hostContext.ts](../src/services/hostContext.ts), [src/services/hostLauncher.ts](../src/services/hostLauncher.ts), and [src/services/workbenchShellController.ts](../src/services/workbenchShellController.ts) wait for `APP_READY` (with bounded fallback cleanup), inject the magic-wand menu item inside `#extensionsMenu` (ensuring `#extensionsMenuButton` visibility), and render enable/open controls inside `#extensions_settings2` with zero Vue, Store, or CSS loading at startup.
  - On first open, `WorkbenchShellController` dynamically imports [src/workbenchMount.ts](../src/workbenchMount.ts) (single in-flight load, retryable failure without caching errors, cancel-safe close/disable mid-load, zero import if disabled before ever opened). `mountWorkbench` injects a single `<style id="st_cw_styles">` node on mount and returns a narrow `{ dispose() }` handle.
  - Closing or unchecking "启用写卡工作台" executes a closed-loop teardown sequence: mark disposed → wait for in-flight init exit → remove host event listeners → abort active generation and wait for settlement → flush persistence queue (surfacing visible errors if flush fails) → dispose storage → unmount Vue app & remove `<style id="st_cw_styles">` → remove `#st_cw_root`. Zero Vue instances, DOM/style nodes, background timers, `fetch` wrappers, or lingering listeners remain when idle.
- **Modular Service Decomposition & Lifecycle Invariants**:
  - **View Store (Composition Root)** — [src/state/workbenchStore.ts](../src/state/workbenchStore.ts): Owns reactive UI state, init/dispose race guards, core read-only error protection vs single-thread read error isolation, and coordinates specialized services without building raw HTTP payloads or writing storage files directly.
  - **Single-Flight Persistence Queue** — [src/services/storage/persistenceQueue.ts](../src/services/storage/persistenceQueue.ts): Per-document-key single-flight coalesced async write queue (`st_cw_config_v1.json`, `st_cw_threads_index_v1.json`, `st_cw_thread_<id>.json`). Deep-clones snapshots on enqueue so older writes never overwrite newer snapshots; retains dirty flag and failed snapshot on error for retry on subsequent writes or close flush.
  - **Unified Thread Repository** — [src/services/storage/threadRepository.ts](../src/services/storage/threadRepository.ts): Single loading path for config, threads index, and threads distinguishing `404` (missing) from read/parse errors (throw), and normalizing residual `'streaming'` message status to `'stopped'`.
  - **Isolated Host Generation Channel** — [src/services/chatCompletionChannel.ts](../src/services/chatCompletionChannel.ts): Uses exclusively `SillyTavern.getContext().ChatCompletionService` (`presetToGeneratePayload({}, {}, { model, messages })` + `{ stream: hostStream, include_reasoning: true }` → `sendRequest(payload, true, signal)`). Zero World Info scans, zero RP events, zero `TavernHelper.generateRaw` fallback; normalizes streaming and non-streaming responses; supports synchronous `AbortSignal` cancellation before the first `await`; closes stream iterators in `finally`; treats non-aborted empty content + empty reasoning as an explicit error. *(Accepted trade-offs: empty preset override disables logit bias; requests still hit `/api/backends/chat-completions/generate`, compatible with BaiBai Tools' default-off retry policy.)*
  - **Single-Active-Generation Runner** — [src/services/generationRunner.ts](../src/services/generationRunner.ts): Enforces at most one in-flight generation per workbench instance. Locks `{ thread, storage, persistenceQueue, AbortController }` synchronously at start; persists user message + assistant placeholder immediately on send; streams updates in memory only and settles strictly back to the bound thread and bound storage's index; implements **lossless regenerate** (caches previous content & reasoning and restores them with a status notice on `stopped`, `error`, or empty output, replacing only on non-empty `done`). Switching threads, switching storage, deleting the active thread, restoring backups, or closing implicitly stops and awaits settlement first.
  - **Pluggable Storage & Local Mode Preference** — [src/services/storage/](../src/services/storage/index.ts):
    - [storagePreference.ts](../src/services/storage/storagePreference.ts): Stores `storageMode` (`server_files` \| `indexeddb`) strictly in browser `localStorage` (`st_cw_storage_mode_v1`) with read-only fallback to legacy `extensionSettings.st_card_workbench.storageMode` and default `'server_files'`.
    - [serverFilesAdapter.ts](../src/services/storage/serverFilesAdapter.ts): Uses `/api/files/upload`, uncached `/user/files/*` (`cache: 'no-store'`), and `/api/files/delete` with UTF-8 safe Base64 and strict ASCII filenames. Updates Data Maid reference pointers (`extensionSettings.character_attachments['__st_card_workbench__']`, URL-only with no `.text`) **only when the tracked file set changes** to avoid `settings.json` write amplification.
    - [indexedDbAdapter.ts](../src/services/storage/indexedDbAdapter.ts): Full browser-local `IndexedDB` parity with clean connection disposal.
  - **Unified Non-Destructive Asset Transfer (Backup / Merge-Restore / Migrate)** — [src/domain/assetMerge.ts](../src/domain/assetMerge.ts), [src/domain/packTransfer.ts](../src/domain/packTransfer.ts), and [src/services/assetTransferService.ts](../src/services/assetTransferService.ts):
    - Single verified pipeline shared by export, merge-restore, and storage migration.
    - **Merge-Restore Semantics**: Non-destructive union by ID/key across threads, Prompt Packs, Scratchpad items, and Preset Lens profiles (`updatedAt` newer wins; ties favor incoming; deletions never propagate; backup `storageMode` never overrides target mode).
    - **Strict Safety Guards**: Zero-silent-drop export (flushes queue first; aborts naming specific thread on any missing/unreadable indexed thread); full pre-write validation before any write; idempotent write order (`threads` → `index` → `config`); verify-and-write before switching storage pointer (migration checkbox defaults unchecked).
  - **Read-Only Host Preset Sync & Deterministic Prompt Assembly** — [src/services/hostPresetSync.ts](../src/services/hostPresetSync.ts), [src/domain/presetLens.ts](../src/domain/presetLens.ts), [src/domain/promptAssembler.ts](../src/domain/promptAssembler.ts), and [src/domain/builtinPacks.ts](../src/domain/builtinPacks.ts):
    - `TavernHelper` is used strictly as a read-only preset prompt projection (`getPresetNames`, `getLoadedPresetName`, `getPreset`); its absence never blocks Chat Completion generation.
    - Refreshes preset snapshots fresh before every prompt assembly; clears stale snapshots and reports explicit errors if a selected named preset is missing.
    - Subscribes to a single host event (`oai_preset_changed_after`) registered/removed with Store lifecycle.
    - Excludes SillyTavern's 8 RP/history placeholders, splits non-placeholder prompts around `chatHistory` (`in_chat` sorted by `depth` desc then `order` asc), and deterministically assembles the 7 ordered slots (`preset_pre` → `before_history` packs → completed history → `after_history` packs → current user turn → `preset_post` / `in_chat` → `post_user` packs).
- **Responsive Scoped UI (`st-cw-*`)**:
  - [WorkbenchApp.vue](../src/ui/WorkbenchApp.vue) and [workbench.css](../src/ui/styles/workbench.css): Desktop full dual-pane IDE (`>= 1024px`), desktop side-docked drawer (`width: min(560px, 48vw)`), mobile/tablet (`< 1024px`) `100dvh` single-column tabbed layout (`>= 40px` touch targets), plus core read-only error screen and save-failure retry controls.
  - [ChatPane.vue](../src/ui/components/ChatPane.vue), [PromptPreviewDrawer.vue](../src/ui/components/PromptPreviewDrawer.vue) (collapsed by default), [MessageItem.vue](../src/ui/components/MessageItem.vue) (collapsible reasoning, safe fenced code-block copy, edit/delete/lossless regenerate, Pin to Scratchpad), [PromptPacksPane.vue](../src/ui/components/PromptPacksPane.vue), [PresetLensPane.vue](../src/ui/components/PresetLensPane.vue), and [ScratchpadPane.vue](../src/ui/components/ScratchpadPane.vue).
- **Automated Verification Suite**:
  - [tests/workbenchShell.test.ts](../tests/workbenchShell.test.ts), [tests/chatCompletionChannel.test.ts](../tests/chatCompletionChannel.test.ts), [tests/hostPresetSync.test.ts](../tests/hostPresetSync.test.ts), [tests/promptAssembler.test.ts](../tests/promptAssembler.test.ts), [tests/persistenceQueue.test.ts](../tests/persistenceQueue.test.ts), [tests/storage.test.ts](../tests/storage.test.ts), [tests/assetTransfer.test.ts](../tests/assetTransfer.test.ts), [tests/hostLauncher.test.ts](../tests/hostLauncher.test.ts), and [tests/workbenchStore.test.ts](../tests/workbenchStore.test.ts).

---

## 3. Locked Project Architecture Anchors

### Anchor 1 — Host Form, Entry Point & Zero-Intrusion Boundary
- Implemented as a standalone SillyTavern third-party frontend extension (`public/scripts/extensions/third-party/ST-Card-Workbench`) built with Vue 3, TypeScript, and Vite (`dist/index.js` thin launcher shell + on-demand `dist/workbenchMount.chunk.js` with mount-scoped style injection).
- **Launcher Entry**: Injects a clean launcher item inside SillyTavern's magic-wand extensions menu (`#extensionsMenu`) plus a standard enable/open control in `#extensions_settings2`, avoiding top-navbar clutter on both desktop and mobile.
- **Host Capability Separation**: Dispatches isolated authoring LLM requests exclusively through SillyTavern's public `getContext().ChatCompletionService` (zero World Info scan, zero RP lifecycle events); performs card, worldbook, and card-scoped regex IO through SillyTavern's native context functions and `/api/characters/*` / `/api/worldinfo/*` endpoints with lossless field-level merges (fresh server reads, `merge-attributes`, raw worldbook structures); uses `window.TavernHelper` only for read-only preset prompt projection and, from Phase 3, script/variable runtime integration—never as a lossy card or worldbook write path.
- **Idle Zero-Footprint & Zero Startup Body Load**: At SillyTavern startup, only the thin launcher shell executes—zero UI framework, workbench body, stores, or styles are downloaded or parsed until the user clicks open. When closed or disabled, zero Vue instances, DOM/style nodes, background timers, `fetch` wrappers, global `MutationObserver`s, or global tool registrations remain active.

### Anchor 2 — Pluggable Storage Provider (`WorkbenchStorageProvider`)
- Abstracts persistence behind a minimal async document interface (`loadJson`, `saveJson`, `deleteFile`, `listTrackedFiles`) backed by per-document-key single-flight `PersistenceQueue`, unified `ThreadRepository`, and non-destructive merge-restore/migration `AssetTransferService`:
  1. **Default Adapter (`ServerFilesAdapter`)**: Stores workbench Prompt Packs, authoring threads, and undo snapshots as standalone JSON files via SillyTavern's `/api/files/*` user storage API—avoiding `settings.json` bloat and syncing Data Maid pointers only on file-set changes.
  2. **Local Sharing Adapter (`IndexedDBAdapter`)**: Functional browser-local `IndexedDB` persistence adapter selectable via browser-scoped `localStorage` preference (`st_cw_storage_mode_v1`) for deployments without server file writes.

### Anchor 3 — Card-Scoped Self-Contained Assets & Snapshot Safety
- Defaults all authored artifacts to **single-card scope**:
  - Automatically creates/binds a dedicated primary worldbook per card (while allowing manual switching or attaching existing worldbooks when needed);
  - Writes regexes (`extensions.regex_scripts`) and TavernHelper scripts (`character` script tree) strictly to the target character card rather than global scopes, ensuring exported PNG/JSON cards are self-contained and never pollute other characters.
- Captures an automatic baseline snapshot whenever an existing card is opened in the workbench, supporting both in-place updates and "Save as New Card Copy".

### Anchor 4 — Token-Efficient Context & Dual-Mode Authoring Flow
- **Compact Resident Context + On-Demand Read Tools**:
  - Keeps only lightweight metadata in resident context (character core summary, worldbook table of contents with UID/comment/strategy/keys/token estimate, active MVU Zod Schema source of truth, and script/regex manifest).
  - Full entry contents or script bodies are fetched on demand via structured `<cw_read>` blocks parsed from the assistant's final content over the existing streaming channel (bounded auto-continuation; no native `tools` SSE state machine).
- **Dual Interaction Modes**:
  - **Brainstorm / Discussion Mode**: Exposes `<cw_read>` only; supports freeform worldbuilding, character design, and external prompt drafting without unsolicited card patches.
  - **Collaborative Patch Mode / One-Click Organize**: Additionally enables `<cw_patch>` blocks that write structured change proposals into a **Staging Diff** queue. Disk writes occur only after explicit user review/selection, creating a reversible snapshot on each apply.

### Anchor 5 — Isolated Generation Channel, Collapsible Preset Lens & Modular Prompt Packs
- **Isolated Active Backend Reuse**: Dispatches silent authoring requests through SillyTavern's public `ChatCompletionService` (`presetToGeneratePayload` + `sendRequest`, honoring host `stream_openai` and `include_reasoning: true`) with zero RP/World Info side effects, single-active-generation runner binding, synchronous `AbortController` stop, and lossless regeneration.
- **Collapsible Read-Only Preset Lens**: Uses `window.TavernHelper` strictly as a read-only in-memory prompt projection layer (preset selection controls only reused prompt entries; model, connection, and sampling parameters always follow SillyTavern's active Chat Completion connection). Remembers per-preset entry selections without mutating preset files on disk, refreshes before every send, listens only to `oai_preset_changed_after`, and keeps both the checklist and **Assembled Prompt Preview** **collapsed by default**.
- **Composable Prompt Packs & Custom Quick-Prompt Chips**: Ships only generic specification packs in the repository. User-authored Prompt Packs live in host user storage, support multi-select stacking + JSON import/export, and allow defining **customizable Quick-Prompt capsules** (`label`, `prompt`, send-or-fill behavior) that appear above the input bar when the pack is active.

### Anchor 6 — Modern MVU (Zod Schema) Single Source of Truth & Live Widget Preview
- **MVU Scaffolding & Schema-Driven Sync**: One-click injection of modern MVU boilerplate (loader + Zod Schema script, prompt-only `<UpdateVariable>` strip regex, and display placeholder regex). Treats the Zod Schema as the single source of truth across script validation, worldbook update instructions, optional EJS (`ST-Prompt-Template`) conditional entries, and status bar variable paths, presented via a **Variable Tree + Code Editor** dual view.
- **Paired Micro-UI & Status Bar Sandbox Preview**: Supports paired "compact worldbook tag + display regex" widgets (such as `<forum>` boards, chat popups, and status bars) with an isolated preview sandbox driven by sample text and auto-generated Mock variable sliders/controls.

### Anchor 7 — Responsive Layout: Desktop Dual-Pane IDE + Mobile/Tablet Quick-Edit + Side-Dock Audition
- **Desktop Wide Viewport (`>= 1024px`)**:
  - **Full-Screen Dual-Pane IDE**: Left pane for collapsible Preset Lens/Prompt Packs and streaming agent chat; right pane for asset editors, Staging Diff review, and live sandbox preview.
  - **Side-Docked Live Audition**: Binds/switches to a dedicated `[Workbench_Test]` SillyTavern chat while docking the workbench to the side—exposing real SillyTavern message rendering, TavernHelper sandboxes, and MVU execution alongside `getWorldInfoPrompt` (`isDryRun=true`) activation inspection and one-click error-to-chat feedback.
- **Mobile & Tablet Viewport (`< 1024px`) — On-the-Go Quick Patching**:
  - Automatically adapts to a **single-column full-height (`100dvh`) tabbed layout** (`Chat` / `Assets` / `Diff Badge` / `Preview`) with touch-sized controls (`>= 40px`) and virtual-keyboard-safe scrolling for quick in-play fixes.

---

## 4. Planned Roadmap Summary

1. **Phase 2 — Asset IO, Read Tools, Staging Diff & Snapshot Rollback**:
   - New-card wizard & existing-card loader with baseline snapshots and "Save as Copy".
   - Visual editors for character fields, greetings, worldbook entries, and card-scoped regexes.
   - Resident index builder, bounded `<cw_read>` / `<cw_patch>` protocol loop, Staging Diff reviewer with op-level conflict checks, and bounded undo snapshots.
2. **Phase 3 — Modern MVU (Zod) Sync & Live Widget/Status Preview**:
   - One-click MVU base injector, `propose_mvu_patch`, Zod variable-path tree inspector + code editor, and cross-artifact path consistency checks.
   - Isolated HTML/CSS/regex sandbox preview with sample inputs and schema-driven mock variable controls; optional EJS dynamic entry helper.
3. **Phase 4 — Side-Docked `[Workbench_Test]` Audition & Diagnostics**:
   - Automated `[Workbench_Test]` chat lifecycle (create/enter/reset) paired with side-docked UI mode.
   - `getWorldInfoPrompt` dry-run activation inspector, live floor MVU variable diff/error reader, and one-click diagnostic forwarding back to the authoring chat.
