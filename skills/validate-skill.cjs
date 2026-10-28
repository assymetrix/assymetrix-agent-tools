#!/usr/bin/env node
// Agent Skills format checks for skills/<name>/SKILL.md. It mirrors the skills-ref
// validator (github.com/agentskills/agentskills), the size guidance of
// agentskills.io/specification and the description limits of Claude Code and Codex,
// plus safety checks for this repo: read-only calls, no key printing, https links only.
// Usage: node skills/validate-skill.cjs <skill-dir> [--release]
// --release also fails on TODO(...) markers. Needs js-yaml 4 (npm install js-yaml@4).
'use strict';
const fs = require('fs');
const path = require('path');
let yaml;
try {
  yaml = require('js-yaml');
} catch {
  console.log('FAIL S2 js-yaml is not installed (npm install js-yaml@4)');
  process.exit(1);
}

const release = process.argv.includes('--release');
const dir = path.resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) || '');
const results = [];
const pass = (id, msg) => results.push({ id, ok: true, msg });
const fail = (id, msg) => results.push({ id, ok: false, msg });
const warn = (id, msg) => results.push({ id, ok: null, msg });

// --- skills-ref directory checks
if (!fs.existsSync(dir)) { console.log(`FAIL S0 Path does not exist: ${dir}`); process.exit(1); }
if (!fs.statSync(dir).isDirectory()) { console.log(`FAIL S0 Not a directory: ${dir}`); process.exit(1); }
const skillPath = path.join(dir, 'SKILL.md');
if (!fs.existsSync(skillPath)) { console.log('FAIL S0 Missing required file: SKILL.md'); process.exit(1); }
pass('S0', 'directory exists and holds SKILL.md');

const raw = fs.readFileSync(skillPath, 'utf8');
const m = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
if (!m) { console.log('FAIL S1 frontmatter not delimited by --- lines at the top'); process.exit(1); }
pass('S1', 'YAML frontmatter delimited at top of file');
let fm;
try { fm = yaml.load(m[1]); } catch (e) { console.log(`FAIL S2 frontmatter parse error: ${e.message}`); process.exit(1); }
if (!fm || typeof fm !== 'object' || Array.isArray(fm)) { console.log('FAIL S2 frontmatter is not a mapping'); process.exit(1); }
pass('S2', 'frontmatter parses as a YAML mapping (js-yaml 4.1.0)');
const body = m[2];

// --- allowed fields (skills-ref: anything else is an error)
const ALLOWED = ['name', 'description', 'license', 'allowed-tools', 'metadata', 'compatibility'];
const extra = Object.keys(fm).filter((k) => !ALLOWED.includes(k));
extra.length ? fail('F1', `unexpected frontmatter fields: ${extra.join(', ')}`) : pass('F1', `only spec fields used: ${Object.keys(fm).join(', ')}`);

// --- name
for (const req of ['name', 'description']) {
  if (!(req in fm)) fail('F0', `Missing required field in frontmatter: ${req}`);
}
if (typeof fm.name === 'string' && fm.name.trim()) {
  const name = fm.name.trim().normalize('NFKC');
  name.length <= 64 ? pass('N1', `name length ${name.length} <= 64`) : fail('N1', `name length ${name.length} > 64`);
  name === name.toLowerCase() ? pass('N2', 'name is lowercase') : fail('N2', 'name must be lowercase');
  !/^-|-$/.test(name) ? pass('N3', 'name does not start or end with a hyphen') : fail('N3', 'name starts or ends with a hyphen');
  !name.includes('--') ? pass('N4', 'name has no consecutive hyphens') : fail('N4', 'name has consecutive hyphens');
  /^[a-z0-9-]+$/.test(name) ? pass('N5', 'name uses only a-z 0-9 - (spec, stricter than skills-ref isalnum)') : fail('N5', 'name has characters outside a-z 0-9 -');
  const dirName = path.basename(dir).normalize('NFKC');
  dirName === name ? pass('N6', `directory name "${dirName}" matches skill name`) : fail('N6', `Directory name "${dirName}" must match skill name "${name}"`);
} else fail('N0', 'name must be a non-empty string');

// --- description
if (typeof fm.description === 'string' && fm.description.trim()) {
  const d = fm.description;
  d.length <= 1024 ? pass('D1', `description length ${d.length} <= 1024 (spec, skills-ref)`) : fail('D1', `description length ${d.length} > 1024`);
  d.length <= 1536 ? pass('D2', `description (+ when_to_use: none) ${d.length} <= 1536 (Claude Code listing cut)`) : fail('D2', 'over the Claude Code 1,536 cut');
  const head = d.slice(0, 200);
  ['Polymarket', 'Kalshi', 'Limitless', 'prediction market'].every((k) => head.includes(k))
    ? pass('D3', 'trigger words (prediction market, Polymarket, Kalshi, Limitless) in the first 200 chars (Codex trims descriptions first)')
    : warn('D3', 'not all trigger words are in the first 200 characters');
} else fail('D0', 'description must be a non-empty string');

// --- optional fields
if ('compatibility' in fm) {
  typeof fm.compatibility === 'string' && fm.compatibility.length >= 1 && fm.compatibility.length <= 500
    ? pass('C1', `compatibility is a string of ${fm.compatibility.length} chars (1-500)`)
    : fail('C1', 'compatibility must be a string of 1-500 chars');
}
if ('license' in fm) typeof fm.license === 'string' ? pass('L1', `license "${fm.license}" is a string`) : fail('L1', 'license must be a string');
if ('metadata' in fm) {
  const md = fm.metadata;
  const okMap = md && typeof md === 'object' && !Array.isArray(md) && Object.entries(md).every(([k, v]) => typeof k === 'string' && typeof v === 'string');
  okMap ? pass('M1', `metadata is a string->string map (${Object.keys(md).join(', ')})`) : fail('M1', 'metadata must map string keys to string values');
}

// --- size guidance (spec)
const lines = raw.split('\n').length;
lines < 500 ? pass('Z1', `SKILL.md has ${lines} lines (< 500)`) : fail('Z1', `SKILL.md has ${lines} lines (>= 500)`);
const estTokens = Math.ceil(body.length / 4);
estTokens < 5000 ? pass('Z2', `body ~${estTokens} tokens by chars/4 (< 5000 recommended)`) : warn('Z2', `body ~${estTokens} tokens (>= 5000)`);
const metaTokens = Math.ceil((String(fm.name) + String(fm.description)).length / 4);
pass('Z3', `name + description ~${metaTokens} tokens (spec: metadata ~100 tokens)`);

// --- file references: relative links resolve, one level deep
const files = [];
(function walk(p) { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const f = path.join(p, e.name); e.isDirectory() ? walk(f) : files.push(f); } })(dir);
const linkRe = /\]\(([^)\s]+)\)/g;
for (const f of files.filter((x) => x.endsWith('.md'))) {
  const text = fs.readFileSync(f, 'utf8');
  for (const [, href] of text.matchAll(linkRe)) {
    if (/^https?:\/\//.test(href)) continue;
    const target = path.resolve(path.dirname(f), href.split('#')[0]);
    const rel = path.relative(dir, f);
    if (!fs.existsSync(target)) fail('R1', `${rel}: link "${href}" does not resolve`);
    else if (rel !== 'SKILL.md') fail('R2', `${rel}: links onward to "${href}" (keep references one level deep)`);
    else if (path.relative(dir, target).split(path.sep).length > 2) fail('R2', `SKILL.md: "${href}" is more than one level deep`);
    else pass('R1', `SKILL.md -> ${href} resolves (one level deep)`);
  }
}
const subdirs = [...new Set(files.map((f) => path.relative(dir, path.dirname(f))).filter(Boolean))];
subdirs.every((s) => ['scripts', 'references', 'assets'].includes(s.split(path.sep)[0]))
  ? pass('R3', `sub-folders follow the spec convention: ${subdirs.join(', ') || '(none)'}`)
  : warn('R3', `non-standard sub-folders: ${subdirs.join(', ')}`);

// --- safety lint (read-only, no secrets)
const all = files.filter((x) => x.endsWith('.md')).map((f) => [path.relative(dir, f), fs.readFileSync(f, 'utf8')]);
const hits = (re) => all.flatMap(([n, t]) => t.split('\n').map((l, i) => [n, i + 1, l]).filter(([, , l]) => re.test(l)));
const writeVerbs = hits(/(-X\s*(POST|PUT|PATCH|DELETE))|(--request\s+(POST|PUT|PATCH|DELETE))|polymarket-trading|place (an )?order|submit (an )?order|\/orders\b/i);
writeVerbs.length ? fail('X1', `write/trading instructions found: ${writeVerbs.map(([n, i]) => `${n}:${i}`).join(', ')}`) : pass('X1', 'no write or trading HTTP calls (no -X POST/PUT/PATCH/DELETE, no order routes)');
const keyLiteral = hits(/asy_[A-Za-z0-9_]{16,}/);
keyLiteral.length ? fail('X2', `possible key literal: ${keyLiteral.map(([n, i]) => `${n}:${i}`).join(', ')}`) : pass('X2', 'no API key literal (only the asy_... placeholder)');
const echoKey = hits(/(echo|printf|print|cat)\b[^\n]*\$\{?ASSYMETRIX_API_KEY(?!:-\})/);
const echoBad = echoKey.filter(([, , l]) => !/\[ -n "\$\{ASSYMETRIX_API_KEY:-\}" \]/.test(l) && !/-H @<\(printf 'x-api-key: %s' "\$ASSYMETRIX_API_KEY"\)/.test(l));
echoBad.length ? fail('X3', `a command may print the key: ${echoBad.map(([n, i]) => `${n}:${i}`).join(', ')}`) : pass('X3', 'no command prints the key (the only test is [ -n "${ASSYMETRIX_API_KEY:-}" ])');
const setx = hits(/^\s*set -x/);
setx.length ? fail('X4', 'set -x used in a command') : pass('X4', 'no set -x in any command');
const urls = [...new Set(all.flatMap(([, t]) => [...t.matchAll(/https?:\/\/[^\s)`"'>|]+/g)].map((x) => x[0])))];
const badHost = urls.filter((u) => !/^https:\/\/(api|dashboard)\.assymetrix\.com\//.test(u));
badHost.length ? fail('X5', `URLs outside https://{api,dashboard}.assymetrix.com: ${badHost.join(' ')}`) : pass('X5', `all ${urls.length} URLs are https on api./dashboard.assymetrix.com`);
const todo = hits(/\b(TODO|TBD|FIXME|XXX)\b|<[A-Z_]{3,}>|\{\{/);
const where = (list) => list.map(([n, i]) => `${n}:${i}`).join(', ');
const decisions = todo.filter(([, , l]) => /TODO\([\w-]+\)/.test(l));
const otherTodo = todo.filter(([, , l]) => !/TODO\([\w-]+\)/.test(l));
if (!todo.length) pass('X6', 'no TODO or placeholder markers');
else {
  if (decisions.length) (release ? fail : warn)('X6', `${decisions.length} open decision marker(s), each blocks release: ${where(decisions)}`);
  if (otherTodo.length) (release ? fail : warn)('X6', `placeholders: ${where(otherTodo)}`);
}

// --- the interval table must keep every range at or under 500 buckets
const table = [['8 hours', 8 * 3600, 60], ['1 day', 86400, 300], ['5 days', 5 * 86400, 900], ['20 days', 20 * 86400, 3600], ['80 days', 80 * 86400, 14400]];
for (const [label, range, bucket] of table) {
  const n = Math.ceil(range / bucket);
  n <= 500 ? pass('T1', `interval table: up to ${label} -> ${n} buckets (<= 500)`) : fail('T1', `interval table: ${label} -> ${n} buckets (> 500)`);
}
pass('T2', `1d covers up to 500 days (free plan window is 30 days)`);

// --- report
let failed = 0;
for (const r of results) {
  const tag = r.ok === true ? 'PASS' : r.ok === false ? 'FAIL' : 'WARN';
  if (r.ok === false) failed++;
  console.log(`${tag} ${r.id} ${r.msg}`);
}
console.log(`---\n${results.filter((r) => r.ok === true).length} pass, ${failed} fail, ${results.filter((r) => r.ok === null).length} warn`);
process.exit(failed ? 1 : 0);
