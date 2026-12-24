/**
 * Gate 11 — Architecture, Dead-Code, Version-Sync & Immutable-Judge Governance Guard
 *
 * Deterministic, zero-network CI gate enforcing four structural invariants:
 *   1. Version Lockstep: src/aurora-engine.js ENGINE_VERSION === sw.js CACHE_NAME suffix
 *      === tests/aurora.test.mjs version assertion.
 *   2. 3-Bucket Export & Dead-Code Audit across src/*.js:
 *      - TRUE_DEAD_CODE    (selfHits <= 1 && !inProdOther && !inTestOrScript) -> HARD FAIL
 *      - UNNECESSARY_EXPORT (selfHits > 1 && !inProdOther && !inTestOrScript) -> INFO ONLY
 *      - TEST_ONLY_EXPORT  (!inProdOther && inTestOrScript)                  -> INFO ONLY
 *   3. Complexity / God-Module LOC Ratchets on src/*.js (prevents silent heuristic bloat).
 *   4. Immutable-Judge PR Guard (--pr-guard): blocks PR edits to frozen benchmark/judge
 *      files unless PR carries explicit label `allow-benchmark-update`.
 *
 * Usage:
 *   node tests/governance-guard.mjs
 *   node tests/governance-guard.mjs --pr-guard
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT, 'src');

export const IMMUTABLE_JUDGES = [
  'tests/anti-overfit-protocol.mjs',
  'tests/copy-contract.mjs',
  'scripts/paper-benchmark.mjs',
  'tests/governance-guard.mjs',
  'tests/fixtures/historical-events.json',
  'tests/fixtures/astronomy-reference.json',
  'tests/fixtures/omni2-historical-storms.json'
];

export const LOC_RATCHETS = {
  'aurora-engine.js': 6750,
  'app.js': 5000,
  __default__: 2000
};

function readAllFiles(dir, extList) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isFile() && extList.some(ext => name.endsWith(ext))) {
      out.push({ name, full, text: fs.readFileSync(full, 'utf8') });
    }
  }
  return out;
}

/**
 * Scan all exported symbols in src/*.js and classify into 3 buckets so CI NEVER false-fails
 * on internal helpers or unit-test-only exports while strictly catching TRUE_DEAD_CODE.
 */
export function scanExportsAndComplexity() {
  const srcFiles = readAllFiles(SRC_DIR, ['.js']);
  const rootFiles = ['index.html', 'sw.js']
    .map(f => path.join(ROOT, f))
    .filter(fs.existsSync)
    .map(full => ({ name: path.basename(full), full, text: fs.readFileSync(full, 'utf8') }));
  const verifHtml = path.join(ROOT, 'verification', 'index.html');
  if (fs.existsSync(verifHtml)) rootFiles.push({ name: 'verification/index.html', full: verifHtml, text: fs.readFileSync(verifHtml, 'utf8') });

  const testFiles = readAllFiles(path.join(ROOT, 'tests'), ['.mjs', '.js']);
  const scriptFiles = readAllFiles(path.join(ROOT, 'scripts'), ['.mjs', '.js']);
  const testOrScriptText = [...testFiles, ...scriptFiles].map(f => f.text).join('\n');

  const trueDead = [];
  const unnecessaryExport = [];
  const testOnlyExport = [];
  const locReport = [];

  for (const f of srcFiles) {
    const lines = f.text.split('\n').length;
    const cap = LOC_RATCHETS[f.name] ?? LOC_RATCHETS.__default__;
    locReport.push({ file: `src/${f.name}`, lines, cap, exceeded: lines > cap });

    const otherProdText = [
      ...srcFiles.filter(o => o.name !== f.name).map(o => o.text),
      ...rootFiles.map(o => o.text)
    ].join('\n');

    const exportRe = /^\s*export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm;
    let m;
    while ((m = exportRe.exec(f.text)) !== null) {
      const sym = m[1];
      const symRe = new RegExp(`\\b${sym}\\b`, 'g');
      const selfHits = (f.text.match(symRe) || []).length;
      const inProdOther = symRe.test(otherProdText);
      symRe.lastIndex = 0;
      const inTestOrScript = symRe.test(testOrScriptText);

      if (!inProdOther && !inTestOrScript) {
        if (selfHits <= 1) trueDead.push({ file: `src/${f.name}`, symbol: sym });
        else unnecessaryExport.push({ file: `src/${f.name}`, symbol: sym, selfHits });
      } else if (!inProdOther && inTestOrScript) {
        testOnlyExport.push({ file: `src/${f.name}`, symbol: sym });
      }
    }
  }

  return { trueDead, unnecessaryExport, testOnlyExport, locReport };
}

function checkVersionSync() {
  const engSrc = fs.readFileSync(path.join(SRC_DIR, 'aurora-engine.js'), 'utf8');
  const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const testSrc = fs.readFileSync(path.join(ROOT, 'tests', 'aurora.test.mjs'), 'utf8');

  const engVer = (engSrc.match(/export\s+const\s+ENGINE_VERSION\s*=\s*'(v\d+)'/) || [])[1] || null;
  const swVer = (swSrc.match(/const\s+CACHE_NAME\s*=\s*'aurora-radar-shell-(v\d+)'/) || [])[1] || null;
  const testVer = (testSrc.match(/assert\.equal\(api\.ENGINE_VERSION,\s*'(v\d+)'\)/) || [])[1] || null;

  const errs = [];
  if (!engVer || !swVer || !testVer) {
    errs.push(`Missing version token(s): engine=${engVer}, sw=${swVer}, test=${testVer}`);
  } else if (engVer !== swVer || engVer !== testVer) {
    errs.push(`Version drift detected: ENGINE_VERSION=${engVer}, sw.js=${swVer}, tests/aurora.test.mjs=${testVer}`);
  }
  return { engVer, swVer, testVer, errs };
}

function checkImmutablePrGuard() {
  const errs = [];
  if (process.env.GITHUB_EVENT_NAME !== 'pull_request') {
    return { checked: false, touched: [], errs };
  }
  const baseRef = process.env.GITHUB_BASE_REF || 'main';
  let changed = [];
  try {
    const raw = execFileSync('git', ['diff', '--name-only', `origin/${baseRef}...HEAD`], { cwd: ROOT, encoding: 'utf8' });
    changed = raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  } catch (e) {
    errs.push(`Unable to compute PR git diff against origin/${baseRef}: ${e.message}`);
    return { checked: true, touched: [], errs };
  }
  const touched = changed.filter(f => IMMUTABLE_JUDGES.includes(f));
  if (!touched.length) return { checked: true, touched: [], errs };

  let labels = [];
  const evPath = process.env.GITHUB_EVENT_PATH;
  if (evPath && fs.existsSync(evPath)) {
    try {
      const ev = JSON.parse(fs.readFileSync(evPath, 'utf8'));
      labels = (ev?.pull_request?.labels || []).map(l => String(l.name || '').toLowerCase());
    } catch {}
  }
  if (!labels.includes('allow-benchmark-update')) {
    errs.push(
      `Immutable benchmark judge(s) modified in PR without label "allow-benchmark-update": ${touched.join(', ')}`
    );
  }
  return { checked: true, touched, errs };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const runPrGuard = process.argv.includes('--pr-guard');
  const ver = checkVersionSync();
  const scan = scanExportsAndComplexity();
  const pr = runPrGuard ? checkImmutablePrGuard() : { checked: false, touched: [], errs: [] };

  const failures = [...ver.errs, ...pr.errs];
  for (const d of scan.trueDead) {
    failures.push(`TRUE_DEAD_CODE: ${d.file} exports unused symbol "${d.symbol}"`);
  }
  for (const r of scan.locReport.filter(x => x.exceeded)) {
    failures.push(`LOC ratchet exceeded: ${r.file} has ${r.lines} lines (cap: ${r.cap})`);
  }

  console.log('====================================================================');
  console.log('  GATE 11 — GOVERNANCE, DEAD-CODE & IMMUTABLE-JUDGE GUARD');
  console.log('====================================================================');
  console.log(`  Version Lockstep      : engine=${ver.engVer} | sw.js=${ver.swVer} | test=${ver.testVer}`);
  console.log(`  3-Bucket Export Audit : TRUE_DEAD_CODE=${scan.trueDead.length} | UNNECESSARY_EXPORT=${scan.unnecessaryExport.length} | TEST_ONLY=${scan.testOnlyExport.length}`);
  const topLoc = [...scan.locReport].sort((a, b) => b.lines - a.lines).slice(0, 4).map(r => `${r.file}:${r.lines}/${r.cap}`).join('  ');
  console.log(`  Complexity Ratchets   : ${topLoc}`);
  if (runPrGuard) {
    console.log(`  Immutable-Judge PR    : ${pr.checked ? (pr.touched.length ? `touched [${pr.touched.join(', ')}]` : 'clean (0 judge edits)') : 'skipped (non-PR event)'}`);
  }
  console.log('====================================================================');

  if (failures.length) {
    console.error('GOVERNANCE GUARD FAILED:');
    for (const f of failures) console.error('  ✗', f);
    process.exit(1);
  }
  console.log('ALL GOVERNANCE & ARCHITECTURE INVARIANTS PASSED (0 VIOLATIONS).');
}
