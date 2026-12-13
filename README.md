# ST-Card-Workbench

Standalone SillyTavern third-party frontend extension for authoring Character Cards, Primary Worldbooks, Card-Scoped Regexes, Card Scripts, and Modern MVU (`MVU_ZOD`) systems.

## Highlights (`v0.5.0`)

- **Thin Lazy-Loaded Shell**: Zero UI framework, store, or CSS loaded at SillyTavern startup (`dist/index.js` launcher shell in `#extensionsMenu` and `#extensions_settings2`); full teardown on close or disable.
- **Isolated Authoring Chat & Seven-Layer Prompt Assembly**: Streams directly via `ChatCompletionService` without RP/World Info side effects, paired with collapsible read-only Preset Lens, 8 built-in Prompt Packs, 6 on-demand `<cw_read>` manuals, reusable Authoring Blueprints, reference document ingestion (`.txt` / `.md` / `.json` / `.docx`), and truncation/continuation recovery.
- **Lossless Card-Scoped Asset IO & Staging Diff**: One-thread-one-card binding with native SillyTavern APIs, full-fidelity locked baseline & rolling snapshots, op-level conflict detection, and safe rollback / Save as Copy.
- **MVU (`MVU_ZOD`) Studio & Sandboxed Widget Preview**: Remote-ESM Zod scaffolding (preserving legacy `D1` cards), arbitrary-depth Zod tree/code dual editing, opening setup overrides, cross-asset path audit, and `<iframe sandbox="allow-scripts">` CSP-isolated status bar / micro-UI preview.
- **Live Audition, Worldbook Topology & Static Card Audit**: Lossless `[Workbench_Test]` side-docked live audition, pure-local World Info dry-run & trigger matrix, live floor MVU variable diff, and Web Worker-isolated static regex/card audit.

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
