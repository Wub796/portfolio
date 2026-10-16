#!/usr/bin/env node
/* Automated quality gate for Ponytail × pstack × Thermo-Nuclear Code Quality Review.
   Runs on every file edit, commit, and push to main. Stdlib only. */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2] || 'check';

function run(cmd, args) {
  return execFileSync(cmd, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function runQualityGate({ fast = false } = {}) {
  const problems = [];
  const metrics = { filesChecked: 0, netLines: 0 };

  // 1. JS syntax validation across js/
  for (const f of readdirSync(resolve(root, 'js')).filter((n) => n.endsWith('.js'))) {
    metrics.filesChecked++;
    try {
      run(process.execPath, ['--check', resolve(root, 'js', f)]);
    } catch (e) {
      problems.push(`Syntax error in js/${f}: ${(e.stderr || e.message).trim()}`);
    }
  }
  if (fast) return { ok: problems.length === 0, problems, metrics };

  // 2. Static HTML/CSS/asset audit
  try {
    run(process.execPath, [resolve(root, 'tests/audit-static.mjs')]);
  } catch (e) {
    problems.push(`Static audit failed: ${(e.stdout || e.stderr || e.message).trim()}`);
  }

  // 3. Thermo-Nuclear & Ponytail diff inspection
  try {
    const numstat = run('git', ['diff', '--numstat', 'HEAD', '--', 'js', 'css']).trim();
    for (const line of numstat.split('\n').filter(Boolean)) {
      const [addStr, delStr, file] = line.split('\t');
      const added = Number(addStr) || 0;
      const deleted = Number(delStr) || 0;
      metrics.netLines += added - deleted;
      const curLines = readFileSync(resolve(root, file), 'utf8').split('\n').length;
      let headLines = 0;
      try {
        headLines = run('git', ['show', `HEAD:${file}`]).split('\n').length;
      } catch (_) { /* new file */ }
      if (headLines > 0 && headLines <= 1000 && curLines > 1000) {
        problems.push(`[Thermo-Nuclear #1] ${file} crossed the 1,000-line ceiling (${headLines} -> ${curLines} lines). Decompose first.`);
      }
    }

    const diff = run('git', ['diff', '-U0', 'HEAD', '--', 'js/*.js']);
    for (const line of diff.split('\n')) {
      if (!line.startsWith('+') || line.startsWith('+++')) continue;
      if (/\bdebugger\b/.test(line)) {
        problems.push(`[Ponytail/pstack] Stray debugger statement in added line: ${line.slice(1).trim()}`);
      }
      if (/\/\/\s*(Phase|Step)\s+\d+\s*:/i.test(line)) {
        problems.push(`[pstack no-comments] Phase-narrating comment in added line: ${line.slice(1).trim()}`);
      }
    }
  } catch (_) { /* git diff optional if no HEAD */ }

  return { ok: problems.length === 0, problems, metrics };
}

if (mode === '--hook-pre-tool') {
  let raw = '';
  try { raw = readFileSync(0, 'utf8'); } catch (_) {}
  let payload = {};
  try { payload = JSON.parse(raw || '{}'); } catch (_) {}
  const cmd = payload?.toolCall?.args?.CommandLine || '';
  const isCommitOrPush = /\bgit\s+(commit|push)\b/.test(cmd);
  if (!isCommitOrPush) {
    process.stdout.write(JSON.stringify({ decision: 'allow' }));
    process.exit(0);
  }
  const res = runQualityGate({ fast: false });
  if (!res.ok) {
    process.stdout.write(JSON.stringify({
      decision: 'deny',
      reason: `Ponytail × pstack × Thermo-Nuclear gate blocked git operation:\n- ${res.problems.join('\n- ')}`
    }));
    process.exit(0);
  }
  process.stdout.write(JSON.stringify({ decision: 'allow' }));
  process.exit(0);
}

if (mode === '--hook-post-edit') {
  runQualityGate({ fast: true });
  process.stdout.write('{}');
  process.exit(0);
}

const result = runQualityGate({ fast: false });
if (!result.ok) {
  console.error('FAIL: Ponytail × pstack × Thermo-Nuclear quality gate failed:');
  for (const p of result.problems) console.error('  -', p);
  process.exit(1);
}
console.log(`OK: Ponytail × pstack × Thermo-Nuclear quality gate passed (${result.metrics.filesChecked} JS files checked, net diff ${result.metrics.netLines >= 0 ? '+' : ''}${result.metrics.netLines} lines)`);
