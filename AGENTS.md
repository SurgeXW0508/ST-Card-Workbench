# ST-Card-Workbench — Development Guidelines

> **Session Onboarding**: Always read this file and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) first. When an active phase specification exists at [docs/ACTIVE_PHASE_SPEC.md](docs/ACTIVE_PHASE_SPEC.md), treat it as the authoritative implementation contract for the current phase.

---

## 1. Repository Hygiene & Data Safety

This is a public repository. Keep all committed code, tests, fixtures, bundles (`dist/`), and commit messages clean of secrets and personal runtime data:

1. **No Secrets or Local Endpoints**: Never commit API keys, OAuth/Bearer tokens, service-account JSONs, private keys, non-public IP literals, custom domains, or local user paths.
2. **No Personal Runtime Assets**: Never commit real character cards (including PNGs with `chara` metadata chunks, `.charx`, or private `.json` cards), lorebooks, presets, Prompt Packs, or `.jsonl` chat logs.
3. **Synthetic Test Fixtures Only**: Use synthetic placeholder data (`example.invalid`, `mock-model`, `"Alice"`) for unit tests and local debugging. Keep scratch files inside gitignored `.local-debug/` or system temp directories.
4. **Host-Managed Runtime & Storage**: Delegate all LLM requests to SillyTavern's active backend or `window.TavernHelper` without storing or logging raw credentials. Persist user-created Prompt Packs, preset filter selections, drafts, and snapshots only in SillyTavern user storage (`/api/files/*`, `IndexedDB`, or `extension_settings`), never inside the extension directory.
5. **Pre-Commit Check**: Run `node scripts/check-privacy.mjs` and inspect `git diff --cached` before every commit and push. If sensitive content enters an unpushed local commit, rewrite/drop the local commit rather than appending a deletion commit.

---

## 2. Ecosystem Boundaries & Living Documentation

1. **Compatibility Reference**: Consult [MAINTENANCE_COMPATIBILITY.md](https://github.com/SurgeXW0508/SillyTavern/blob/release/docs/personal-fork/MAINTENANCE_COMPATIBILITY.md) before introducing host lifecycle assumptions. Do not duplicate compatibility matrices here.
2. **Standalone Extension & Idle Zero-Footprint**:
   - Mounts at `public/scripts/extensions/third-party/ST-Card-Workbench` with zero modifications to `SillyTavern` Core or companion extensions/plugins.
   - Do not hijack normal chat generation lifecycles, do not re-enable `Save Generate`, and never mutate preset files on disk when applying workbench preset filters (read-only in-memory projection only).
   - When closed or disabled, leave zero background polling, global `fetch` wrappers, document-wide `MutationObserver`s, or stray global tool registrations.
3. **Living Architecture Ledger (`docs/ARCHITECTURE.md`)**:
   - [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) is the single authoritative architecture and milestone ledger.
   - At the completion of every phase or architectural change, update [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) in the same milestone: move delivered modules from `Planned Roadmap` into `Current Implemented Baseline` and remove outdated assumptions so documentation never conflicts with `HEAD`.
4. **Branching, Auto-Push & Release Discipline**: Develop and verify on feature/stage branches with reproducible `dist/` builds and passing checks (`vue-tsc`, tests, and `node scripts/check-privacy.mjs` with 0 findings). Once local code changes on the working branch are complete and all checks pass, automatically commit and push the working branch to `origin` (`git push -u origin <branch>`) without waiting for a separate push confirmation. Still require explicit user authorization before merging into `main`, publishing releases, or altering deployment branches.

---

## 3. Engineering Pragmatism & Plan-Before-Code Workflow

1. **Personal-Tool Scope & Core Asset Red Line**:
   - Target personal authoring needs rather than consumer multi-tenant requirements. Skip complex state machines, cross-device/multi-tab conflict locks, or heavy defensive scaffolding when an edge case can be resolved via refresh, retry, or a button click—**provided failures never silently lose, truncate, or overwrite core user data assets** (cards, worldbooks, Prompt Packs, Preset Lens profiles, Scratchpad notes, and threads).
2. **Architectural Health & Closed-Loop Lifecycles**:
   - Pragmatic scope never lowers architectural standards. Keep modules decoupled, maintainable, and extensible, with clear single-owner data flow and closed-loop lifecycles (clean setup/teardown, bounded listeners/timers, predictable performance, and async requests/saves bound to their originating target).
3. **Assess-and-Plan Gate**:
   - Unless the user explicitly asks to modify code directly, always assess the problem first and produce a **medium-granularity Markdown plan** for approval before changing runtime code.
4. **Plan Granularity Standard**:
   - **Not Too Coarse (Converged Direction)**: Never leave an open-ended list of options (`A–G`) for ad-hoc selection during coding. Lock onto the **single best direction** when one is clearly optimal; only when 2 directions have genuine implementation trade-offs, narrow to those top candidates with clear decision criteria and bounded room to choose.
   - **Not Too Fine (Macro Contracts, Not Line-Level Edits)**: Define subsystem responsibilities, invariants, and macro workflows (e.g., how prompts assemble, how asset/storage lifecycles settle) without prescribing exact file names, function signatures, or step-by-step line edits—giving the coding model room to fit the actual codebase cleanly within firm boundaries.
5. **Performance Budget & Lazy Activation**:
   - **Thin Host-Load Path**: The entry module SillyTavern loads at startup contains only the launcher (menu/settings controls). It must not statically import the UI framework, workbench body, stores, or feature dependencies, and performs no data reads, requests, or listeners before the user opens the workbench. The body loads via on-demand dynamic import, and an entry-size guard in `verify` blocks silent growth.
   - **Pay at the Point of Use**: Heavy feature modules (editors, diff, schema, sandbox) load at the boundary where they are first needed, not eagerly with the body. Keep hot paths (streaming chunks, keystrokes, saves) bounded: no per-event full re-serialization, whole-settings writes, or unthrottled heavy re-render.
   - **Proportionate, Not Extreme**: Necessary costs are acceptable. Optimize obvious or measured costs only, and never trade code clarity, correctness, or data safety for micro-gains.
