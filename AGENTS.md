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
