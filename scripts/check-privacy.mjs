#!/usr/bin/env node
/**
 * Pre-commit / CI Privacy & Secret Hygiene Gate for ST-Card-Workbench (Public Repo).
 * Scans all tracked + staged files (excluding this scanner's pattern definitions) for:
 *  - API tokens, OAuth tokens, cloud service-account fields, and private keys
 *  - Non-public RFC 1918 / RFC 6598 IPv4 literals and host home paths
 *  - SillyTavern runtime configs and embedded PNG character metadata chunks
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, extname, basename } from 'node:path';

const REPO_ROOT = resolve(import.meta.dirname, '..');
const SELF_REL_PATH = 'scripts/check-privacy.mjs';

const FORBIDDEN_EXTENSIONS = new Set(['.jsonl', '.charx', '.pem', '.key', '.p12', '.pfx']);
const FORBIDDEN_BASENAMES = new Set([
    '.env',
    'secrets.json',
    'settings.json',
    'config.yaml',
]);

/** @type {Array<{ name: string, regex: RegExp }>} */
const SECRET_AND_PRIVACY_PATTERNS = [
    { name: 'PEM Private Key', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
    { name: 'Cloud API Key (AIza)', regex: /\bAIza[0-9A-Za-z_-]{35}\b/ },
    { name: 'OAuth Access Token (ya29)', regex: /\bya29\.[0-9A-Za-z_-]{20,}\b/ },
    { name: 'Cloud Service Account Identifier', regex: /\b[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com\b/i },
    { name: 'Service Account Private Key ID', regex: /"private_key_id"\s*:\s*"[0-9a-f]{20,}"/i },
    { name: 'Bearer / API Secret Key (sk- / pst-)', regex: /\b(?:sk-(?:proj-|ant-|or-)?|pst-)[A-Za-z0-9_-]{20,}\b/ },
    { name: 'Git Hosting Token', regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}\b/ },
    {
        name: 'Non-Public IPv4 Literal (RFC 1918 / RFC 6598)',
        regex: /\b(?:192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3})\b/,
    },
    {
        name: 'Host User Directory Path',
        regex: /(?:\/home\/(?!node\/app\b)[A-Za-z0-9._-]+|\/Users\/[A-Za-z0-9._-]+|[A-Za-z]:\\Users\\[A-Za-z0-9._-]+)/,
    },
];

function getCandidateFiles() {
    const tracked = execFileSync('git', ['ls-files'], { cwd: REPO_ROOT, encoding: 'utf8' })
        .split('\n')
        .map(s => s.trim())
        .filter(Boolean);
    const staged = execFileSync('git', ['diff', '--cached', '--name-only'], { cwd: REPO_ROOT, encoding: 'utf8' })
        .split('\n')
        .map(s => s.trim())
        .filter(Boolean);
    return Array.from(new Set([...tracked, ...staged]));
}

const findings = [];
for (const relPath of getCandidateFiles()) {
    const fullPath = resolve(REPO_ROOT, relPath);
    if (!existsSync(fullPath)) continue;

    const ext = extname(relPath).toLowerCase();
    const base = basename(relPath);

    if (
        FORBIDDEN_EXTENSIONS.has(ext) ||
        FORBIDDEN_BASENAMES.has(base) ||
        base.startsWith('.env.') ||
        base.endsWith('.local.json')
    ) {
        findings.push(`${relPath}: forbidden sensitive/local file (${base})`);
        continue;
    }

    if (relPath === SELF_REL_PATH) continue;

    const buf = readFileSync(fullPath);
    if (ext === '.png') {
        const latin1 = buf.toString('latin1');
        if (latin1.includes('tEXtchara') || latin1.includes('iTXtchara') || latin1.includes('zTXtchara')) {
            findings.push(`${relPath}: PNG contains embedded SillyTavern character card metadata (chara chunk)`);
        }
        continue;
    }

    const text = buf.toString('utf8');
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        for (const rule of SECRET_AND_PRIVACY_PATTERNS) {
            if (rule.regex.test(line)) {
                findings.push(`${relPath}:${i + 1}: matched [${rule.name}]`);
            }
        }
    }
}

if (findings.length > 0) {
    console.error('❌ PRIVACY / SECRET CHECK FAILED:');
    for (const item of findings) {
        console.error(`  - ${item}`);
    }
    process.exit(1);
}

console.log('✅ Privacy & secret check passed (0 findings).');
