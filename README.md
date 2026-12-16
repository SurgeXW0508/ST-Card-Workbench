# ST-Card-Workbench

Standalone SillyTavern third-party frontend extension for authoring Character Cards, Standalone & Primary Worldbooks, Card-Scoped Regexes, Card Scripts, Modern MVU (`MVU_ZOD`) systems, and isolated specialized prompt workflows.

## Highlights (`v0.7.0`)

- **Multi-Task Profiles & Strict Context Isolation (`character_card` / `standalone_worldbook` / `unbound`)**: Ships three neutral built-in modes (`角色卡创作`, `独立世界书提炼`, `生图提示词`) plus customizable JSON import/export profiles; non-card modes isolate global card packs, blueprints, scratchpad, and `{{char}}` scope, converge right-pane & Settings sub-tabs dynamically, collapse the right pane for focus in `unbound` tasks, and enforce read-only protection on missing or conflicting profiles.
- **Native Standalone Worldbook & Read-Only Host Excerpts**: Authors standalone SillyTavern worldbooks directly with zero fake character cards or `/api/characters/*` writes, isolated `wb://` snapshots/rollback/backup/migration, zero-LLM structured block-to-proposal conversion & quick-fill (`sticky` / `cooldown` / `delay`), universal worldbook topology/neutral-scan/reorder & static audit tools, and a lazy read-only host asset excerpt picker.
- **Single-Turn Ephemeral Multimodal Vision**: Header-first bounded Canvas image transcoding (pixel-bomb & size guards, PNG metadata stripping), global-cap LRU in-memory `TurnImageCache` (never persisted to disk/backups), strict `turnRootUserMessageId` anchoring across `<cw_read>` hops/regen/continue, single-exit post-hook Fail-Closed hydration across all compatibility tiers, and explicit released-image confirmation gates.
- **Thin Lazy-Loaded Shell & Draggable 6/4 Workspace**: Zero UI framework, store, or CSS loaded at SillyTavern startup (`dist/index.js` launcher shell in `#extensionsMenu` and `#extensions_settings2`); draggable/collapsible 6/4 desktop dual-pane IDE, side-docked live audition, responsive mobile tabbed layout, 3-step onboarding, customizable Quick-Prompt capsules, and full teardown on close or disable.
- **Unified Prompt Pipeline, MVU Studio & Live Audition**: Tiered host compatibility (`isolated` / `standard` / `full`) with ephemeral ST variable/host macro bridges, cached send-copy regexes, opt-in host hooks with sentinel shielding, raw-coordinate response envelope normalization (`<think>` / outer wrappers), proposal-only remote-ESM `MVU_ZOD` scaffolding, CSP-isolated sandbox widget preview, and lossless `[Workbench_Test]` live audition.

## Installation

Install or clone this repository into your SillyTavern third-party extensions directory:

```text
public/scripts/extensions/third-party/ST-Card-Workbench
```

Restart or reload SillyTavern, then open **写卡工作台 (Card Workbench)** from the extensions menu (`#extensionsMenu`) or `#extensions_settings2`.

## Development & Verification

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run check:bundle
npm run check:privacy
```

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Authoritative architecture ledger, implemented baseline, and milestones
- [AGENTS.md](AGENTS.md) — Repository hygiene, host boundaries, and engineering workflow guidelines
