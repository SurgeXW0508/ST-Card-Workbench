# ST-Card-Workbench

Standalone SillyTavern third-party frontend extension for authoring Character Cards, Primary Worldbooks, Card-Scoped Regexes, Card Scripts, and Modern MVU (`MVU_ZOD`) systems.

## Highlights (`v0.6.0`)

- **Thin Lazy-Loaded Shell & Draggable 6/4 Workspace**: Zero UI framework, store, or CSS loaded at SillyTavern startup (`dist/index.js` launcher shell in `#extensionsMenu` and `#extensions_settings2`); draggable/collapsible 6/4 desktop dual-pane IDE, side-docked live audition, responsive mobile tabbed layout, 3-step onboarding, and full teardown on close or disable.
- **Unified Prompt Pipeline & Tiered Host Compatibility (`isolated` / `standard` / `full`)**: Streams directly via `ChatCompletionService` across a unified prompt pipeline with ephemeral ST variable/host macro bridges, cached send-copy host regexes, default stop-string stripping, pre-send context overflow interception, opt-in `full` compatibility host hooks (`PROMPT_READY` / `SETTINGS_READY` with sentinel shielding & hook diffs), grouped tristate Preset Lens, 8 built-in Prompt Packs, 6 on-demand `<cw_read>` manuals, reusable Authoring Blueprints, and `.txt` / `.md` / `.json` / `.docx` reference ingestion.
- **Lossless Card-Scoped Asset IO & Proposal-First Staging Diff**: One-thread-one-card binding with native SillyTavern APIs, split asset editors, locked baseline & rolling snapshots, two-step confirmations on destructive actions, op-level conflict detection, and safe rollback / Save as Copy.
- **MVU (`MVU_ZOD`) Studio & Sandboxed Widget Preview**: Proposal-only remote-ESM Zod scaffolding (preserving legacy `D1` cards), arbitrary-depth Zod tree/code dual editing, opening setup overrides, unified card & cross-asset path inspection, and `<iframe sandbox="allow-scripts">` CSP-isolated status bar / micro-UI preview.
- **Live Audition, Worldbook Topology & In-Place Tuning**: Lossless `[Workbench_Test]` side-docked live audition, pure-local World Info dry-run & trigger matrix with in-place worldbook entry editing & re-run, live floor MVU variable diff, and Web Worker-isolated static regex/card audit.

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
