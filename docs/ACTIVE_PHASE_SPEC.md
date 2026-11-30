# Active Phase Specification — Phase 1: Foundation, Preset Lens Chat & Prompt Packs

> **Status**: **Implemented & Verified on `feat/phase1-foundation`** (pending user review and merge authorization to `main`; remove or replace this file with the Phase 2 spec upon merge).
>
> **Handover Entry for Coding Sessions**: This specification contains all verified host API contracts, data schemas, build rules, and acceptance criteria required to implement **Phase 1** end-to-end without prior chat context.
>
> **Lifecycle Rule**: When Phase 1 implementation is verified and merged, promote the implemented contracts into `Current Implemented Baseline` inside [docs/ARCHITECTURE.md](ARCHITECTURE.md), mark Phase 1 `Completed`, and remove or replace this file before starting Phase 2 so stale phase plans never conflict with `HEAD`.

---

## 1. Phase 1 Scope & Non-Goals

### In Scope
1. **Project Toolchain & Bundle**:
   - `manifest.json`, `package.json`, `tsconfig.json`, `vite.config.mjs` (Vue 3 + TypeScript + single-file ES output `dist/index.js` & `dist/index.css` + Vitest).
2. **Host Integration & Zero-Footprint Lifecycle**:
   - Launcher item inside SillyTavern's magic-wand menu (`#extensionsMenu`) + enable toggle & open button inside `#extensions_settings2`.
   - Responsive shell supporting **Desktop Dual-Pane IDE (`>= 1024px`)**, **Desktop Side-Docked shell toggle**, and **Mobile/Tablet (`< 1024px`) `100dvh` Single-Column Tabbed layout**.
   - Clean teardown when closed or disabled (zero background timers, zero global `fetch` wrappers, zero persistent stream listeners when idle).
3. **Pluggable Storage (`WorkbenchStorageProvider`)**:
   - `ServerFilesAdapter` (default, using `/api/files/*` with UTF-8 safe base64 encoding and Data-Maid reference protection) + `IndexedDBAdapter` (functional adapter selectable or reserved for standalone sharing) + JSON import/export for Prompt Packs and state backups.
4. **Collapsible Read-Only Preset Lens & Assembled Prompt Preview**:
   - Read-only projection over SillyTavern Chat Completion presets (`'in_use'` or named preset) with per-preset persisted entry selection; collapsed by default in the chat header; includes an expandable preview of the exact assembled `ordered_prompts` array and character/token estimate.
5. **Composable Prompt Packs & Custom Quick-Prompt Capsules**:
   - CRUD manager for Prompt Packs (`before_history` / `after_history` / `post_user` slots), multi-select activation, neutral built-in starter templates, JSON pack import/export, and user-customizable **Quick-Prompt capsules** (`label`, `prompt`, `action: 'fill' | 'send'`) rendered above the chat input bar.
6. **Streaming Authoring Chat & Scratchpad**:
   - Multi-thread authoring sessions with debounced persistence, `TavernHelper.generateRaw` silent streaming, per-request stop (`stopGenerationById`), collapsible reasoning block, message edit/delete/regenerate, code-block copy, and one-click "Pin to Scratchpad".

### Explicit Non-Goals for Phase 1 (Deferred to Phase 2–4)
- Character card / Worldbook / Regex write-back and `propose_*_patch` Tool Calling Diff workflows (Phase 2).
- MVU Zod Schema AST/tree editor and HTML/CSS regex sandbox preview (Phase 3).
- `[Workbench_Test]` real chat binding and `getWorldInfoPrompt` dry-run inspector (Phase 4).

---

## 2. Verified Host Runtime Contracts (Ground-Truth Reference)

Coding sessions MUST follow these verified SillyTavern and `JS-Slash-Runner` (`TavernHelper`) contracts rather than guessing global APIs:

### 2.1 SillyTavern Host Globals & Module Imports
- Access SillyTavern runtime context via `window.SillyTavern.getContext()` (provides `eventSource`, `event_types`, `extensionSettings`, `saveSettingsDebounced`, `getRequestHeaders`).
- If importing SillyTavern frontend modules in Vite, resolve `@sillytavern/*` as external relative paths from `public/scripts/extensions/third-party/ST-Card-Workbench/dist/` back to `../../../../../` (`public/`), and externalize `jquery` (`$`) and `toastr`. Do **not** bundle SillyTavern source files into `dist/`.
- In `manifest.json`:
  ```json
  {
    "display_name": "写卡工作台 (Card Workbench)",
    "loading_order": 100,
    "requires": [],
    "optional": [],
    "js": "dist/index.js",
    "css": "dist/index.css",
    "author": "SurgeXW0508",
    "version": "0.1.0",
    "homePage": "https://github.com/SurgeXW0508/ST-Card-Workbench",
    "auto_update": false
  }
  ```

### 2.2 Magic-Wand Menu (`#extensionsMenu`) & Settings Panel (`#extensions_settings2`)
- Wait for `event_types.APP_READY` (with a bounded fallback check for `#extensionsMenu`).
- Inject a `.extension_container` div containing a `.list-group-item.flex-container.flexGap5` button (`role="button"`, `tabIndex=0`, icon `.fa-solid.fa-compass-drafting.extensionsMenuExtensionButton`, label `写卡工作台`).
- After appending to `#extensionsMenu`, ensure `$('#extensionsMenuButton').css('display', 'flex')` (or `.show()`) if hidden so the magic-wand button is visible even when no other extension added menu items.
- Clicking the item opens the workbench overlay; SillyTavern's native document click handler automatically closes `#extensionsMenu`.
- When the user unchecks "启用写卡工作台" in `#extensions_settings2`, immediately abort any active workbench generation, close/unmount the workbench overlay, and remove the `#extensionsMenu` button.

### 2.3 `window.TavernHelper` Streaming & Event Bus Contract (CRITICAL)
1. **Availability Check**: Always check `typeof window.TavernHelper?.generateRaw === 'function'` when opening the workbench or dispatching a message. Never throw at extension load time if `JS-Slash-Runner` is absent or loads later; render a clear inline notice in the workbench UI instead.
2. **Do NOT call `TavernHelper.eventOn`**: In `JS-Slash-Runner`, `eventOn` is iframe-scoped (`🚫TavernHelper`) and is **not** exported on `window.TavernHelper`.
3. **Exact Main-Window Streaming Listener**:
   `JS-Slash-Runner` emits its generation stream events directly on SillyTavern's `SillyTavern.getContext().eventSource` using these exact event names:
   - `'js_generation_started'` → `(generationId: string) => void`
   - `'js_stream_token_received_fully'` → `(fullText: string, generationId: string) => void`
   - `'js_stream_token_received_incrementally'` → `(deltaText: string, generationId: string) => void`
   - `'js_generation_ended'` → `(finalText: string, generationId: string) => void`
   **Required Pattern**:
   - Generate a unique `generationId = 'cw_' + crypto.randomUUID()`.
   - Register a temporary listener on `eventSource.on('js_stream_token_received_fully', onStream)` that ignores any callback whose second argument `!== generationId`.
   - Invoke:
     ```ts
     const result = await window.TavernHelper.generateRaw({
       generation_id: generationId,
       preset_name: selectedPresetMode === 'in_use' ? 'in_use' : selectedPresetName,
       ordered_prompts: assembledPrompts,
       should_stream: true,
       should_return_reasoning: true,
       should_silence: true,
     });
     ```
   - Normalize return value: `typeof result === 'string' ? { content: result } : { content: result.content ?? '', reasoning: result.reasoning ?? '', reasoningSignature: result.reasoning_signature }`.
   - Always call `eventSource.removeListener('js_stream_token_received_fully', onStream)` in `finally` so zero listeners remain after completion, error, or stop.
   - To cancel an in-flight request: call `window.TavernHelper.stopGenerationById(generationId)`.

### 2.4 Preset Inspection & Read-Only Preset Lens Contract
- Retrieve preset names via `window.TavernHelper.getPresetNames(): string[]`.
- Resolve the real name behind `'in_use'` via `window.TavernHelper.getLoadedPresetName(): string`. **Always key saved Preset Lens selections by this resolved preset name** so switching presets in SillyTavern preserves per-preset filter profiles cleanly.
- Read preset content via `window.TavernHelper.getPreset(target): Preset` (treat the returned object as read-only; **never** call `replacePreset` / `updatePresetWith` / `setPreset`).
- Each `PresetPrompt` in `preset.prompts` has:
  ```ts
  type PresetPrompt = {
    id: string;
    name: string;
    enabled: boolean;
    position?: { type: 'relative' } | { type: 'in_chat'; depth: number; order: number };
    role?: 'system' | 'user' | 'assistant';
    content?: string;
  };
  ```
- **Placeholder IDs**: `'worldInfoBefore' | 'personaDescription' | 'charDescription' | 'charPersonality' | 'scenario' | 'worldInfoAfter' | 'dialogueExamples' | 'chatHistory'`.
  - Use `'chatHistory'`'s index in `preset.prompts` as the **history split anchor**:
    - Prompts selected by the user that appear *before* `'chatHistory'` (with `position.type !== 'in_chat'`) become **Preset Pre-History Prompts**.
    - Prompts selected by the user that appear *after* `'chatHistory'` OR have `position?.type === 'in_chat'` (e.g., `depth === 0` anti-truncation suffixes, sorted by descending `depth` then ascending `order`) become **Preset Post-History / Tail Prompts**.
  - Exclude the other 7 RP character/worldinfo placeholders from the Preset Lens checklist (since Phase 1 authoring chat is independent of active RP character fields).
  - Show all non-placeholder prompts (`main`, `nsfw`, `jailbreak`, `enhanceDefinitions`, and custom prompts) in the Preset Lens checklist with their `name`, `role`, original `enabled` badge, placement tag (`Pre-History` vs `Post-History / In-Chat`), and character count.

### 2.5 Server File Storage (`/api/files/*`) & Data Maid Protection Contract
1. **Filename Constraint**: SillyTavern's `validateAssetFileName` rejects anything outside `^[a-zA-Z0-9_\-.]+$` and rejects leading dots. Use strictly ASCII filenames:
   - `st_cw_config_v1.json` (Prompt Packs, Preset Lens profiles, UI preferences, Scratchpad notes)
   - `st_cw_threads_index_v1.json` (list of thread metadata `{ id, title, updatedAt, messageCount }`)
   - `st_cw_thread_<alphanumeric_id>.json` (messages for a single thread)
2. **UTF-8 Safe Base64 Upload**:
   Never pass raw UTF-8 strings to `btoa()`. Encode with `TextEncoder`:
   ```ts
   function encodeUtf8Base64(jsonText: string): string {
     const bytes = new TextEncoder().encode(jsonText);
     let binary = '';
     const chunkSize = 0x8000;
     for (let i = 0; i < bytes.length; i += chunkSize) {
       binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
     }
     return btoa(binary);
   }
   ```
   Upload via `POST /api/files/upload` with `headers: getRequestHeaders()` and `body: JSON.stringify({ name: fileName, data: encodeUtf8Base64(json) })` (returns `{ path: 'user/files/<fileName>' }`).
3. **Uncached Read & Delete**:
   - Read via `GET /user/files/${fileName}` with `{ cache: 'no-store', headers: getRequestHeaders() }`. Treat `404` as empty/uninitialized state without error toasts.
   - Delete via `POST /api/files/delete` with `headers: getRequestHeaders()` and `body: JSON.stringify({ path: 'user/files/' + fileName })`.
4. **Data Maid Reference Protection (Zero Data-Bank Side Effects)**:
   SillyTavern's Data Maid (`src/endpoints/data-maid.js`) flags files in `user/files/*` as unreferenced orphans unless their `url` (`'user/files/' + fileName`) appears in `extension_settings.character_attachments`. Meanwhile, SillyTavern's Data Bank extension ignores entries without a `.text` property and only renders `character_attachments[activeCharacterAvatar]`.
   - Maintain `extensionSettings.character_attachments['__st_card_workbench__'] = trackedFileNames.map(fn => ({ url: 'user/files/' + fn }))` (no `.text` field!) whenever a workbench file is created or deleted, followed by `saveSettingsDebounced()`.

---

## 3. Core Data Models (`src/types/`)

```ts
export type PromptPlacement = 'before_history' | 'after_history' | 'post_user';

export interface QuickPromptCapsule {
  id: string;
  label: string;
  prompt: string;
  action: 'fill' | 'send';
}

export interface PromptPack {
  id: string;
  name: string;
  category: string;
  description?: string;
  enabled: boolean;
  order: number;
  role: 'system' | 'user' | 'assistant';
  placement: PromptPlacement;
  content: string;
  quickPrompts: QuickPromptCapsule[];
  builtin?: boolean;
  updatedAt: number;
}

export interface PresetLensProfile {
  presetName: string;
  /** Prompt IDs explicitly enabled inside the workbench for this preset */
  selectedPromptIds: string[];
  updatedAt: number;
}

export interface WorkbenchMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  reasoning?: string;
  createdAt: number;
  status?: 'streaming' | 'done' | 'stopped' | 'error';
  errorMessage?: string;
}

export interface ScratchpadItem {
  id: string;
  title: string;
  content: string;
  sourceThreadId?: string;
  updatedAt: number;
}

export interface WorkbenchConfigDocument {
  schemaVersion: 1;
  storageMode: 'server_files' | 'indexeddb';
  presetSourceMode: 'in_use' | 'named';
  selectedNamedPreset: string;
  presetProfiles: Record<string, PresetLensProfile>;
  promptPacks: PromptPack[];
  scratchpad: ScratchpadItem[];
}
```

---

## 4. Deterministic Prompt Assembly Order (`src/domain/promptAssembler.ts`)

Given `(presetSnapshot, lensProfile, activePromptPacks, threadHistory, currentUserInput)`, `assembleOrderedPrompts` MUST be a pure, unit-tested function producing `RolePrompt[]`:

1. **Preset Pre-History Prompts**: Prompts from `presetSnapshot.prompts` whose `id` is in `lensProfile.selectedPromptIds` and that are positioned before `'chatHistory'` (excluding `in_chat` prompts with `depth === 0`), preserving preset order. *(Default initialization when a preset has no saved `lensProfile` yet: select nothing by default or provide one-click "Select Currently Enabled Non-Placeholder Prompts" / "Clear All" buttons in the Preset Lens panel so the user has explicit control).*
2. **`before_history` Prompt Packs**: Enabled packs with `placement === 'before_history'`, sorted by `order` ascending.
3. **Thread History**: Completed messages from `threadHistory` (`role` + `content`, omitting empty/errored placeholders).
4. **`after_history` Prompt Packs**: Enabled packs with `placement === 'after_history'`, sorted by `order` ascending.
5. **Current User Input**: `{ role: 'user', content: currentUserInput }` (when non-empty).
6. **Preset Post-History / Tail Prompts**: Selected preset prompts appearing after `'chatHistory'` or with `position.type === 'in_chat'` (e.g. anti-truncation suffixes), preserving relative order.
7. **`post_user` Prompt Packs**: Enabled packs with `placement === 'post_user'`, sorted by `order` ascending.

*Note*: Pass `ordered_prompts: assembledPrompts` and `max_chat_history: 0` (or omit `'chat_history'` placeholder from `ordered_prompts` and pass `user_input: ''` when the user turn is already included in `ordered_prompts`—verify that `user_input` is not duplicated at the tail! Per `TavernHelper` contract: if `user_input` is omitted/`undefined`, `ordered_prompts` is sent verbatim in exact order without appending an extra empty user message).

---

## 5. UI & Responsive UX Requirements (`src/ui/`)

1. **Scoped Styling**: Prefix all CSS classes with `st-cw-` (and/or Vue `<style scoped>`) with high-contrast dark theme variables so SillyTavern host styles never bleed into workbench controls and workbench styles never affect SillyTavern's chat DOM.
2. **Layout Modes**:
   - **Desktop (`>= 1024px`)**:
     - `full` mode: full-viewport modal overlay (`z-index` above chat, below toastr) with resizable or balanced Left (`ChatPane`) + Right (`PromptPacksPane` | `PresetLensPane` | `ScratchpadPane` tabs).
     - `docked` mode: right-side drawer (`width: min(560px, 48vw)`) leaving SillyTavern's main chat visible on the left.
   - **Mobile / Tablet (`< 1024px`)**:
     - Full-height `100dvh` single-column view with top/bottom touch navigation tabs (`💬 对话`, `🧱 积木`, `🎛️ 预设滤镜`, `📋 草稿`), touch targets `>= 40px`.
3. **Collapsed-by-Default Header Summary**:
   - Top of `ChatPane` displays a compact single-line summary bar showing active preset name, count of retained preset entries, and count of active Prompt Packs.
   - Clicking the summary bar toggles a collapsible drawer containing quick Preset Lens switches and an expandable **Assembled Prompt Preview** (showing exact `role`, source badge `[Preset]` / `[Pack]` / `[History]`, character count, and collapsible content).
4. **Customizable Quick-Prompt Capsules**:
   - Above the chat textarea, render capsules aggregated from all currently enabled Prompt Packs (`pack.quickPrompts`).
   - Clicking a capsule with `action === 'fill'` inserts/appends `capsule.prompt` into the textarea and focuses it; `action === 'send'` immediately dispatches it (disabled while streaming).
   - Inside `PromptPacksPane`, users can freely add, edit, reorder, or delete any number of capsules on any Prompt Pack, edit built-in packs (saving user overrides locally), create new packs, and import/export single packs or full pack libraries as `.json`.

---

## 6. Verification & Closeout Checklist for Coding Session

1. **Branch**: Work on `feat/phase1-foundation` branched from `main`.
2. **Automated Checks** (`npm test` & `npm run build`):
   - `vue-tsc --noEmit` passes with zero errors.
   - `vitest run` covers:
     - `promptAssembler.test.ts` (pre/post `chatHistory` split, `in_chat` tail ordering, `before_history` / `after_history` / `post_user` pack slots, no duplicate user message);
     - `storage.test.ts` (UTF-8 Chinese JSON base64 round-trip, ASCII filename sanitizer/validator, Data Maid `character_attachments['__st_card_workbench__']` pointer sync, `IndexedDB` fallback/adapter parity, JSON pack import/export validation);
     - `tavernHelperBridge.test.ts` (stream listener filtering by `generationId`, cleanup in `finally` on success/error/stop, graceful missing-`TavernHelper` handling).
   - `vite build` produces deterministic `dist/index.js` and `dist/index.css`.
   - `node scripts/check-privacy.mjs` passes with 0 findings (after `dist/` is built and staged).
3. **Documentation Sync**:
   - Update [docs/ARCHITECTURE.md](ARCHITECTURE.md): mark Phase 1 `Completed`, move Phase 1 modules & contracts into `Current Implemented Baseline`, and remove/archive this `ACTIVE_PHASE_SPEC.md` (or mark completed) upon merge authorization.
