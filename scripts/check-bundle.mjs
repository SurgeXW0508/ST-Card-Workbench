#!/usr/bin/env node
/**
 * Anti-Bloat & Lazy-Loading Build Gate for ST-Card-Workbench.
 * Uses Node built-ins only. Enforces ACTIVE_PHASE_SPEC §2.5 & AGENTS.md §3.5:
 *  1. `manifest.json` declares `js: "dist/index.js"` and does NOT declare `css`.
 *  2. Entry bundle `dist/index.js` stays within the thin-shell size budget.
 *  3. `dist/index.js` contains no static imports of the workbench body chunk,
 *     no Vue runtime code, and no Vite modulepreload helpers, and loads the body
 *     via a relative dynamic import.
 *  4. `dist/` contains no standalone `.css` files and uses deterministic hashless filenames.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const REPO_ROOT = resolve(import.meta.dirname, '..');
const MANIFEST_PATH = resolve(REPO_ROOT, 'manifest.json');
const DIST_DIR = resolve(REPO_ROOT, 'dist');
const ENTRY_REL = 'dist/index.js';
const ENTRY_PATH = resolve(REPO_ROOT, ENTRY_REL);

// Measured thin-shell size: ~9.65 KB minified (~2.92 KB gzip).
// Budget leaves modest headroom (~55%) while staying well under 15 KB and blocking
// any accidental static import of Vue, Store, CSS, or feature bundles.
const ENTRY_MAX_BYTES = 15 * 1024;

const failures = [];

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(2)} KB (${bytes} B)`;
}

// 1. Check manifest.json contract
if (!existsSync(MANIFEST_PATH)) {
  failures.push('manifest.json is missing');
} else {
  try {
    const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
    if (manifest.js !== ENTRY_REL) {
      failures.push(`manifest.json "js" must be "${ENTRY_REL}", found ${JSON.stringify(manifest.js)}`);
    }
    if ('css' in manifest && manifest.css !== undefined && manifest.css !== null && manifest.css !== '') {
      failures.push(`manifest.json must NOT declare "css" (found ${JSON.stringify(manifest.css)}); styles must inject on mount`);
    }
  } catch (err) {
    failures.push(`Failed to parse manifest.json: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// 2. Check dist/ files, hashless naming, and absence of standalone CSS
if (!existsSync(DIST_DIR)) {
  failures.push('dist/ directory does not exist (run `npm run build` first)');
} else {
  const distFiles = readdirSync(DIST_DIR).sort();
  const cssFiles = distFiles.filter((f) => f.endsWith('.css'));
  if (cssFiles.length > 0) {
    failures.push(`dist/ must not emit standalone CSS files (found: ${cssFiles.join(', ')})`);
  }

  const hashedFiles = distFiles.filter((f) => /-[A-Za-z0-9_-]{8,}\.js$/.test(f));
  if (hashedFiles.length > 0) {
    failures.push(`dist/ chunk filenames must be deterministic without content hashes (found: ${hashedFiles.join(', ')})`);
  }

  const asyncChunks = distFiles.filter((f) => f.endsWith('.chunk.js'));
  if (asyncChunks.length === 0) {
    failures.push('dist/ contains no async workbench body chunk (*.chunk.js); check code splitting config');
  }
}

// 3. Check entry bundle size & static/dynamic import invariants
let entryBytes = 0;
let entryGzipBytes = 0;

if (!existsSync(ENTRY_PATH)) {
  failures.push(`${ENTRY_REL} does not exist`);
} else {
  const buf = readFileSync(ENTRY_PATH);
  entryBytes = buf.length;
  entryGzipBytes = gzipSync(buf).length;
  const code = buf.toString('utf8');

  if (entryBytes > ENTRY_MAX_BYTES) {
    failures.push(
      `${ENTRY_REL} exceeds size budget: actual ${formatKb(entryBytes)} > budget ${formatKb(ENTRY_MAX_BYTES)}`,
    );
  }

  // Detect any static ES import statements in entry
  const staticImports = [
    ...(code.match(/\bimport\s+[^(\n;]+?from\s*["'][^"']+["']/g) ?? []),
    ...(code.match(/\bimport\s*["'][^"']+["']/g) ?? []),
  ];
  for (const stmt of staticImports) {
    if (/workbenchMount|vue|chunk\.js/i.test(stmt)) {
      failures.push(`${ENTRY_REL} statically imports body/framework chunk: ${stmt}`);
    }
  }

  // Verify relative dynamic import exists
  const dynamicImports = code.match(/\bimport\s*\(\s*["']\.\/[^"']+\.chunk\.js["']\s*\)/g) ?? [];
  if (dynamicImports.length === 0) {
    failures.push(`${ENTRY_REL} must dynamically import the workbench body via a relative "./*.chunk.js" path`);
  }

  // Verify no Vite modulepreload / preload helpers injected
  for (const forbidden of ['__vitePreload', 'modulepreload', 'vite:preloadError']) {
    if (code.includes(forbidden)) {
      failures.push(`${ENTRY_REL} must not contain preload helper/polyfill token "${forbidden}"`);
    }
  }

  // Defense-in-depth: ensure Vue runtime was not accidentally pulled into entry
  for (const vueToken of ['@vue/shared', 'createElementBlock', 'createVNode']) {
    if (code.includes(vueToken)) {
      failures.push(`${ENTRY_REL} appears to contain Vue runtime code ("${vueToken}")`);
    }
  }
}

if (failures.length > 0) {
  console.error('❌ BUNDLE GATE FAILED:');
  for (const item of failures) {
    console.error(`  - ${item}`);
  }
  process.exit(1);
}

console.log(
  `✅ Bundle gate passed: ${ENTRY_REL} = ${formatKb(entryBytes)} (gzip ${formatKb(entryGzipBytes)}) <= budget ${formatKb(ENTRY_MAX_BYTES)}.`,
);
