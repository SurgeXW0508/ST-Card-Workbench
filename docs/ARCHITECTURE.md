# ST-Card-Workbench Architecture & Milestone Ledger

> **Living Document Rule**: This file is the single authoritative architecture and milestone status ledger for `ST-Card-Workbench`. Upon completing any phase or architectural change, update both **Milestone Status** and **Current Implemented Baseline** in the same commit series so documentation never drifts from `HEAD`.

---

## 1. Milestone Status

| Phase | Scope Summary | Status | Notes |
| --- | --- | --- | --- |
| **Phase 0** | Repository bootstrap, hygiene check script, and master architecture anchors | **Completed** | `AGENTS.md`, `.gitignore`, `scripts/check-privacy.mjs`, and this ledger established |
| **Phase 1** | Extension shell (`#extensionsMenu`), responsive container, storage abstraction, Preset Lens streaming chat, and Prompt Packs | **Completed** | Implemented & verified on `feat/phase1-foundation` (`vue-tsc`, Vitest, deterministic `dist/`, privacy check passing) |
| **Phase 2** | Card/Worldbook/Regex asset IO, on-demand read tools, Staging Diff approval, and snapshot rollback | **Planned** | — |
| **Phase 3** | Modern MVU (Zod Schema) single-source generation and live sandbox preview for status bars & micro-UI widgets | **Planned** | — |
| **Phase 4** | Side-docked `[Workbench_Test]` live chat audition, World Info dry-run inspection, and one-click error feedback | **Planned** | — |

---

## 2. Current Implemented Baseline

- **Repository Hygiene Gate**:
  - [AGENTS.md](../AGENTS.md) defines standard repository hygiene, host boundaries, and living-ledger maintenance rules.
  - [scripts/check-privacy.mjs](../scripts/check-privacy.mjs) enforces pre-commit checks against credentials, non-public IPv4 literals, local user paths, runtime config files, and PNG images containing embedded `chara` metadata chunks.
- **Extension Manifest & Build Toolchain**:
  - [manifest.json](../manifest.json), [package.json](../package.json), [tsconfig.json](../tsconfig.json), and [vite.config.mjs](../vite.config.mjs) compile Vue 3 + TypeScript into deterministic single-file bundles (`dist/index.js` and `dist/index.css`), externalizing `@sillytavern/*` (`../../../../../`), `jquery`, and `toastr`.
- **Host Integration & Zero-Footprint Lifecycle**:
  - [src/index.ts](../src/index.ts), [src/services/hostContext.ts](../src/services/hostContext.ts), and [src/services/hostLauncher.ts](../src/services/hostLauncher.ts) wait for `APP_READY` (with bounded fallback cleanup), inject the magic-wand menu item inside `#extensionsMenu` (ensuring `#extensionsMenuButton` visibility), and render enable/open controls inside `#extensions_settings2`.
  - Mounts the Vue app strictly on demand when opened; closing or unchecking "启用写卡工作台" aborts active generation, flushes pending saves, unmounts the UI root, removes `#extensionsMenu` controls (on disable), and leaves zero background timers, `fetch` wrappers, or lingering event listeners.
- **Pluggable Storage & Backup (`WorkbenchStorageProvider`)**:
  - [src/services/storage/types.ts](../src/services/storage/types.ts) enforces SillyTavern-compatible ASCII filenames (`st_cw_config_v1.json`, `st_cw_threads_index_v1.json`, `st_cw_thread_<id>.json`) and UTF-8 safe Base64 encoding/decoding.
  - [src/services/storage/serverFilesAdapter.ts](../src/services/storage/serverFilesAdapter.ts) persists documents via `/api/files/upload`, uncached `/user/files/*` (`cache: 'no-store'`), and `/api/files/delete`, maintaining Data Maid reference pointers under `extensionSettings.character_attachments['__st_card_workbench__']` (URL-only entries with no `.text` field).
  - [src/services/storage/indexedDbAdapter.ts](../src/services/storage/indexedDbAdapter.ts) provides full browser-local `IndexedDB` parity and runtime switching.
  - [src/domain/packTransfer.ts](../src/domain/packTransfer.ts) implements schema-validated JSON import/export for single Prompt Packs, Prompt Pack libraries, and full workbench backups.
- **Read-Only Preset Lens, Deterministic Prompt Assembler & Prompt Packs**:
  - [src/domain/presetLens.ts](../src/domain/presetLens.ts) excludes SillyTavern's 8 RP/history placeholders, splits non-placeholder prompts around `chatHistory`, and orders `in_chat` tail prompts by descending `depth` then ascending `order`.
  - [src/domain/promptAssembler.ts](../src/domain/promptAssembler.ts) deterministically assembles the 7 ordered slots (`preset_pre` → `before_history` packs → completed history → `after_history` packs → current user turn → `preset_post` / `in_chat` → `post_user` packs) with character/token estimation and preview metadata.
  - [src/domain/builtinPacks.ts](../src/domain/builtinPacks.ts) provides neutral built-in starter Prompt Packs and Quick-Prompt capsules (supporting user overrides and one-click default reset).
- **`TavernHelper` Streaming Bridge & Reactive Store**:
  - [src/services/tavernHelperBridge.ts](../src/services/tavernHelperBridge.ts) reads frozen read-only preset snapshots keyed by `getLoadedPresetName()`, dispatches silent streaming via `TavernHelper.generateRaw` (omitting `user_input` to prevent tail duplication), listens strictly on `SillyTavern.getContext().eventSource` (`js_stream_token_received_fully` filtered by `generationId`) with guaranteed `finally` cleanup, supports `stopGenerationById`, and degrades gracefully when `TavernHelper` is absent.
  - [src/state/workbenchStore.ts](../src/state/workbenchStore.ts) coordinates multi-thread authoring sessions with debounced saves, Preset Lens profiles, Prompt Packs & Quick-Prompt capsules, Scratchpad items, and storage migration/backup.
- **Responsive Scoped UI (`st-cw-*`)**:
  - [src/ui/WorkbenchApp.vue](../src/ui/WorkbenchApp.vue) and [src/ui/styles/workbench.css](../src/ui/styles/workbench.css) provide desktop full dual-pane IDE (`>= 1024px`), desktop side-docked drawer (`width: min(560px, 48vw)`), and mobile/tablet (`< 1024px`) `100dvh` single-column tabbed layout (`>= 40px` touch targets).
  - [ChatPane.vue](../src/ui/components/ChatPane.vue), [PromptPreviewDrawer.vue](../src/ui/components/PromptPreviewDrawer.vue) (collapsed by default), [MessageItem.vue](../src/ui/components/MessageItem.vue) (collapsible reasoning, safe fenced code-block copy, edit/delete/regenerate, Pin to Scratchpad), [PromptPacksPane.vue](../src/ui/components/PromptPacksPane.vue), [PresetLensPane.vue](../src/ui/components/PresetLensPane.vue), and [ScratchpadPane.vue](../src/ui/components/ScratchpadPane.vue).
- **Automated Verification Suite**:
  - [tests/promptAssembler.test.ts](../tests/promptAssembler.test.ts), [tests/storage.test.ts](../tests/storage.test.ts), [tests/tavernHelperBridge.test.ts](../tests/tavernHelperBridge.test.ts), [tests/hostLauncher.test.ts](../tests/hostLauncher.test.ts), and [tests/workbenchStore.test.ts](../tests/workbenchStore.test.ts).

---

## 3. Locked Project Architecture Anchors

### Anchor 1 — Host Form, Entry Point & Zero-Intrusion Boundary
- Implemented as a standalone SillyTavern third-party frontend extension (`public/scripts/extensions/third-party/ST-Card-Workbench`) built with Vue 3, TypeScript, and Vite (`dist/index.js` + `dist/index.css`).
- **Launcher Entry**: Injects a clean launcher item inside SillyTavern's magic-wand extensions menu (`#extensionsMenu`) plus a standard enable/open control in `#extensions_settings2`, avoiding top-navbar clutter on both desktop and mobile.
- Delegates LLM streaming, script trees, regex management, and variable access to `window.TavernHelper` alongside SillyTavern's native `/api/characters/*` and `/api/worldinfo/*` endpoints.
- **Idle Zero-Footprint**: When closed or disabled, zero background timers, `fetch` wrappers, global `MutationObserver`s, or global tool registrations remain active.

### Anchor 2 — Pluggable Storage Provider (`WorkbenchStorageProvider`)
- Abstracts persistence behind a minimal async document interface (`loadJson`, `saveJson`, `deleteFile`, `listTrackedFiles`, plus JSON bundle import/export):
  1. **Default Adapter (`ServerFilesAdapter`)**: Stores workbench Prompt Packs, per-card authoring threads, and undo snapshots as standalone JSON files via SillyTavern's `/api/files/*` user storage API—avoiding `settings.json` bloat while supporting cross-device access on the same SillyTavern server.
  2. **Local Sharing Adapter (`IndexedDBAdapter`)**: Functional browser-local `IndexedDB` persistence adapter selectable for external/shared deployments without server file writes.

### Anchor 3 — Card-Scoped Self-Contained Assets & Snapshot Safety
- Defaults all authored artifacts to **single-card scope**:
  - Automatically creates/binds a dedicated primary worldbook per card (while allowing manual switching or attaching existing worldbooks when needed);
  - Writes regexes (`extensions.regex_scripts`) and TavernHelper scripts (`character` script tree) strictly to the target character card rather than global scopes, ensuring exported PNG/JSON cards are self-contained and never pollute other characters.
- Captures an automatic baseline snapshot whenever an existing card is opened in the workbench, supporting both in-place updates and "Save as New Card Copy".

### Anchor 4 — Token-Efficient Context & Dual-Mode Authoring Flow
- **Compact Resident Context + On-Demand Read Tools**:
  - Keeps only lightweight metadata in resident context (character core summary, worldbook table of contents with UID/comment/strategy/keys/token estimate, active MVU Zod Schema source of truth, and script/regex manifest).
  - Full entry contents or script bodies are fetched on demand via read-only tools (`read_worldbook_entries`, `read_card_fields`, `read_regex_scripts`).
- **Dual Interaction Modes**:
  - **Brainstorm / Discussion Mode**: Exposes read-only tools only; supports freeform worldbuilding, character design, and external prompt drafting without unsolicited card patches.
  - **Collaborative Patch Mode / One-Click Organize**: Enables `propose_*_patch` tools that write structured change proposals into a **Staging Diff** queue. Disk writes occur only after explicit user review/selection, creating a reversible snapshot on each apply.

### Anchor 5 — Collapsible Preset Lens, Assembled Prompt Inspector & Modular Prompt Packs
- **Active Backend Reuse**: Dispatches requests through SillyTavern's currently configured Chat Completion provider via `TavernHelper.generateRaw` (`should_stream`, `should_return_reasoning`, `should_silence`).
- **Collapsible Read-Only Preset Lens**: Reads an in-memory snapshot of the selected SillyTavern preset, remembering per-preset entry selections without mutating preset files on disk. Both the Preset Lens checklist and the **Assembled Prompt Preview** stay **collapsed by default** so they consume zero chat workspace unless expanded on demand.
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
   - Resident index builder, `read_*` / `propose_*_patch` tool loop, Staging Diff reviewer, and multi-step undo snapshots.
2. **Phase 3 — Modern MVU (Zod) Sync & Live Widget/Status Preview**:
   - One-click MVU base injector, `propose_mvu_patch`, Zod variable-path tree inspector + code editor, and cross-artifact path consistency checks.
   - Isolated HTML/CSS/regex sandbox preview with sample inputs and schema-driven mock variable controls; optional EJS dynamic entry helper.
3. **Phase 4 — Side-Docked `[Workbench_Test]` Audition & Diagnostics**:
   - Automated `[Workbench_Test]` chat lifecycle (create/enter/reset) paired with side-docked UI mode.
   - `getWorldInfoPrompt` dry-run activation inspector, live floor MVU variable diff/error reader, and one-click diagnostic forwarding back to the authoring chat.
