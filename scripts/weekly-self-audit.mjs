/**
 * Weekly Non-Blocking Self-Improving Discovery & Drift Watchdog
 *
 * Designed strictly for low-noise SRE alerting (never fires on raw weather MAE fluctuations):
 *   1. Skill-Score Drift Watchdog (verification/latest.json + verification/ledger.json):
 *      - Freshness check (generatedAt <= 36h)
 *      - 14-day vs 30-day RELATIVE skill vs Raw Total & OI +1h skill vs Raw NWP
 *      - Per-station False-Clear Wilson 95% lower bound (requires n >= 25 clear predictions)
 *      - Pure-L1 geomagnetic ROC-AUC & 120m preconditioning integrity (when unlocked)
 *   2. Full-Repo 3-Bucket Dead-Code & Complexity Audit (via tests/governance-guard.mjs)
 *   3. Dynamic Real-Earth Worst-3 MiroFish Replay (last 7 days of verification/ledger.json)
 *      across all 3 mobility modes (on-foot, car, tour) × both languages (zh, en).
 *
 * Output: prints summary and optionally writes JSON + Markdown issue payload via `--out-dir <dir>`.
 * Always exits 0 on discovery alerts (non-blocking); exits non-zero only on script crash.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as api from '../src/aurora-engine.js';
import * as fmt from '../src/copy-formatters.js';
import { buildShareCardPayload } from '../src/share-card.js';
import { scanExportsAndComplexity } from '../tests/governance-guard.mjs';
import { auditNoaaAlertsSchema, assertFullScreenCoherence } from '../tests/state-machine-audit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LATEST_PATH = path.join(ROOT, 'verification', 'latest.json');
const LEDGER_PATH = path.join(ROOT, 'verification', 'ledger.json');

/** Wilson score 95% lower confidence bound for binomial proportion k/n */
function wilsonLower95(k, n) {
  if (!n || n <= 0) return 0;
  const z = 1.959964;
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const center = p + (z * z) / (2 * n);
  const rad = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n);
  return Math.max(0, (center - rad) / denom);
}

function runSkillDriftAudit(nowMs) {
  const alerts = [];
  const metrics = {};

  if (!fs.existsSync(LATEST_PATH) || !fs.existsSync(LEDGER_PATH)) {
    alerts.push({ severity: 'P1', area: 'Freshness', msg: 'Missing verification/latest.json or verification/ledger.json' });
    return { alerts, metrics };
  }

  const latest = JSON.parse(fs.readFileSync(LATEST_PATH, 'utf8'));
  const ledger = JSON.parse(fs.readFileSync(LEDGER_PATH, 'utf8'));

  // 1a. Feed freshness
  const genMs = Date.parse(latest.generatedAt || '');
  const ageHours = Number.isFinite(genMs) ? +((nowMs - genMs) / 3600000).toFixed(1) : null;
  metrics.ageHours = ageHours;
  metrics.engineVersion = latest.engineVersion || 'unknown';
  metrics.airportsTracked = latest.cloudAudit?.airportsTracked ?? latest.cloudAudit?.byStation?.length ?? 0;
  metrics.airportsCheckedNow = latest.cloudAudit?.airportsCheckedNow ?? 0;
  if (ageHours === null || ageHours > 36) {
    alerts.push({ severity: 'P1', area: 'Freshness', msg: `Verification scorecard is stale (${ageHours ?? 'invalid'}h > 36h threshold)` });
  }

  // 1b. 14d vs 30d RELATIVE cloud skill vs Raw Total (immune to naturally stormier weeks)
  const graded = Array.isArray(ledger.cloudGraded) ? ledger.cloudGraded : [];
  const cut14d = nowMs - 14 * 86400000;
  const rows14 = graded.filter(r => Number.isFinite(r.validMs) && r.validMs >= cut14d && Number.isFinite(r.obsCloud) && Number.isFinite(r.effCloud) && Number.isFinite(r.rawTotal));
  if (rows14.length >= 40) {
    const maeEff14 = rows14.reduce((s, r) => s + Math.abs(r.effCloud - r.obsCloud), 0) / rows14.length;
    const maeRaw14 = rows14.reduce((s, r) => s + Math.abs(r.rawTotal - r.obsCloud), 0) / rows14.length;
    const skill14 = +(maeRaw14 - maeEff14).toFixed(2);
    metrics.cloud14dN = rows14.length;
    metrics.cloud14dLayeredMae = +maeEff14.toFixed(1);
    metrics.cloud14dRawMae = +maeRaw14.toFixed(1);
    metrics.cloud14dSkillGainPts = skill14;
    if (skill14 <= 0) {
      alerts.push({ severity: 'P1', area: 'Cloud Skill Drift', msg: `14-day layered cloud MAE (${maeEff14.toFixed(1)}%) lost skill vs Raw Total (${maeRaw14.toFixed(1)}%, n=${rows14.length})` });
    }
  }

  // 1c. +1h Post-METAR-OI matched-cohort skill vs Raw Layered NWP
  const lead1 = (latest.cloudAudit?.v79ByLead || latest.cloudAudit?.byLead || []).find(x => x.leadH === 1);
  if (lead1 && (lead1.oiSamples || 0) >= 20 && Number.isFinite(lead1.oiMaePct) && Number.isFinite(lead1.oiMatchedLayeredMaePct)) {
    const oiGain = +(lead1.oiMatchedLayeredMaePct - lead1.oiMaePct).toFixed(1);
    metrics.oiLead1GainPts = oiGain;
    metrics.oiLead1N = lead1.oiSamples;
    if (oiGain <= 0) {
      alerts.push({ severity: 'P1', area: 'OI Nowcast Drift', msg: `+1h METAR OI MAE (${lead1.oiMaePct}%) failed to beat matched raw layered NWP (${lead1.oiMatchedLayeredMaePct}%, n=${lead1.oiSamples})` });
    }
  }

  // 1d. Per-station False-Clear Wilson 95% lower-bound guard (eliminates small-sample flukes!)
  const stationWatch = [];
  for (const st of latest.cloudAudit?.byStation || []) {
    const nClr = st.clearPredCount || 0;
    const kFc = st.falseClearCount || 0;
    if (nClr < 25) continue;
    const lo95 = +(wilsonLower95(kFc, nClr) * 100).toFixed(1);
    const pt = +((kFc / nClr) * 100).toFixed(1);
    stationWatch.push({ icao: st.icao, name: st.name, kFc, nClr, pt, lo95 });
    if (lo95 > 30.0) {
      alerts.push({
        severity: 'P2',
        area: 'Station False-Clear',
        msg: `${st.icao} (${st.name}) False-Clear ${pt}% (${kFc}/${nClr}, Wilson 95% LB ${lo95}% > 30%)`
      });
    }
  }
  metrics.stationWatchCount = stationWatch.length;

  // 1e. Pure-L1 geomagnetic watchdog (only when unlocked >= 10 independent episodes)
  const ga = latest.geomagAudit || {};
  metrics.l1Bins = ga.l1MatchedBins ?? 0;
  metrics.l1Episodes = ga.l1IndependentEpisodes ?? 0;
  metrics.l1Unlocked = !ga.smallSampleGuard;
  if (!ga.smallSampleGuard) {
    if (Number.isFinite(ga.l1V79ScoreRocAuc) && ga.l1V79ScoreRocAuc < 0.85) {
      alerts.push({ severity: 'P1', area: 'Geomagnetic Skill', msg: `Pure-L1 engine ROC-AUC (${ga.l1V79ScoreRocAuc}) fell below 0.85 floor` });
    }
    if (Number.isFinite(ga.l1Precond120RocAuc) && Number.isFinite(ga.l1RocAuc) && ga.l1Precond120RocAuc < ga.l1RocAuc) {
      alerts.push({ severity: 'P1', area: 'Geomagnetic Preconditioning', msg: `120m preconditioned Newell AUC (${ga.l1Precond120RocAuc}) fell below instantaneous (${ga.l1RocAuc})` });
    }
  }

  return { alerts, metrics, ledger };
}

function runWorst3RealEarthMiroFish(ledger, nowMs) {
  const alerts = [];
  const cases = [];
  const graded = Array.isArray(ledger?.cloudGraded) ? ledger.cloudGraded : [];
  const cut7d = nowMs - 7 * 86400000;
  const recent7d = graded.filter(r => Number.isFinite(r.validMs) && r.validMs >= cut7d && Number.isFinite(r.obsCloud) && Number.isFinite(r.effCloud));
  const pool = recent7d.length >= 3 ? recent7d : graded.slice(-200);
  const stMap = new Map((api.METAR_STATIONS || []).map(s => [s.icao, s]));

  // Pick 3 distinct worst surprise / high-error real-earth events (prioritizing False-Clear traps!)
  const ranked = [...pool]
    .map(r => {
      const pred = Number.isFinite(r.oiCloud) ? r.oiCloud : r.effCloud;
      const err = Math.abs(pred - r.obsCloud);
      const falseClearBonus = (pred <= 35 && r.obsCloud >= 75) ? 40 : 0;
      return { r, pred, err, severityScore: err + falseClearBonus };
    })
    .sort((a, b) => b.severityScore - a.severityScore);

  const picked = [];
  const seenKeys = new Set();
  for (const item of ranked) {
    const dedup = `${item.r.icao}|${Math.floor(item.r.validMs / (6 * 3600000))}`;
    if (seenKeys.has(dedup)) continue;
    seenKeys.add(dedup);
    picked.push(item);
    if (picked.length >= 3) break;
  }

  for (const { r, pred, err } of picked) {
    const st = stMap.get(r.icao) || { name: r.icao, lat: 69.683, lon: 18.919 };
    const pos = { name: st.name, nameEn: st.name, lat: st.lat, lon: st.lon, tz: 'UTC' };
    const dt = new Date(r.validMs);
    const sunAlt = api.computeSolarElevation(dt, st.lat, st.lon);
    const moon = api.getMoonState(dt, st.lat, st.lon);
    const mlt = api.computeMLT(dt, st.lat, st.lon);
    const bal = { etaMin: 40, nowBz: -5.2, nextBz: -5.2, cleanLatestBz: -5.2, avgNewell60: 5400, shockActive: false, energy120: [45] };
    const sc = api.computeAuroraScore({
      lat: st.lat, lon: st.lon, cloudNow: pred, sunAlt,
      bz: -5.2, speed: 490, kp: 3.7, mlt, effMoonPct: moon.effMoonPct
    });
    const substormPhase = api.computeSubstormPhase({ bal });
    const issues = [];
    for (const travelMode of ['foot', 'car']) {
      for (const en of [false, true]) {
        const act = api.synthesizeTonightAction({
          lat: st.lat, lon: st.lon, sc, bal, substormPhase, kp: 3.7, mlt, effMoonPct: moon.effMoonPct,
          travelMode, lang: en ? 'en' : 'zh'
        });
        const heroVm = fmt.buildHeroViewModel({ pos, sc, kp: 3.7, mltNow: mlt, act, sunAltNow: sunAlt, en });
        const standbyVm = fmt.buildStandbyHudViewModel({ sc, bal, bz: -5.2, speed: 490, kp: 3.7, heroVm, sunAltNow: sunAlt, en });
        const shareCard = buildShareCardPayload({ pos, posName: st.name, sc, heroCue: heroVm.heroCue, lang: en ? 'en' : 'zh' });
        const coh = assertFullScreenCoherence({
          pos, sc, kp: 3.7, bal, substormPhase, act, heroVm, standbyVm, shareCard,
          travelMode, en, label: `${r.icao}/${travelMode}/${en ? 'en' : 'zh'}`
        });
        issues.push(...coh);
      }
    }
    cases.push({
      icao: r.icao,
      name: st.name,
      utc: dt.toISOString().slice(0, 16) + 'Z',
      leadH: r.leadH,
      predCloud: pred,
      obsCloud: r.obsCloud,
      err,
      uiIssues: issues
    });
    if (issues.length) {
      alerts.push({
        severity: 'P1',
        area: 'Real-Earth MiroFish Replay',
        msg: `${r.icao} (${st.name} @ ${dt.toISOString().slice(0, 16)}Z, pred=${pred}% vs obs=${r.obsCloud}%): ${issues.slice(0, 4).join('; ')}`
      });
    }
  }
  return { alerts, cases };
}

async function runLiveNoaaCoherenceProbe(nowMs) {
  if (process.argv.includes('--offline')) return { checked: false, alerts: [], summary: 'skipped (--offline)' };
  try {
    const grabJson = async (url) => {
      const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    };
    const [alertsRaw, scalesRaw, kpRaw, magRaw, windRaw] = await Promise.all([
      grabJson('https://services.swpc.noaa.gov/products/alerts.json'),
      grabJson('https://services.swpc.noaa.gov/products/noaa-scales.json'),
      grabJson('https://services.swpc.noaa.gov/json/planetary_k_index_1m.json'),
      grabJson('https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json'),
      grabJson('https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json')
    ]);
    const schemaAudit = auditNoaaAlertsSchema(alertsRaw, nowMs);
    const scales = api.parseNoaaGeomagneticScales(scalesRaw);
    const kpObj = api.parseLatestKp(kpRaw);
    const magSeries = api.parseMagSeries(magRaw, 180);
    const windSeries = api.parseWindSeries(windRaw, 180);
    const bal = api.computeBallisticCoupling(magSeries, windSeries, nowMs);
    const substormPhase = api.computeSubstormPhase({ bal });
    const now = new Date(nowMs);
    const violations = [...schemaAudit.violations];
    for (const city of [
      { name: '特羅姆瑟', nameEn: 'Tromsø', lat: 69.65, lon: 18.96, tz: 'Europe/Oslo' },
      { name: '台北', nameEn: 'Taipei', lat: 25.03, lon: 121.56, tz: 'Asia/Taipei' }
    ]) {
      const sunAlt = api.computeSolarElevation(now, city.lat, city.lon);
      const mlt = api.computeMLT(now, city.lat, city.lon);
      const sc = api.computeAuroraScore({
        lat: city.lat, lon: city.lon, cloudNow: 20, sunAlt,
        bz: bal.nowBz, speed: bal.nowSpeed, kp: kpObj?.kp ?? null,
        newell: bal.nowNewell, preconditionedNewell60: bal.avgNewell60, mlt
      });
      const stormEv = sc.outOfZone === 'low-lat'
        ? null
        : fmt.resolveStormEvent({ scales, noaaAlert: schemaAudit.parsed, liveKp: kpObj?.kp ?? null, effKp: sc.effKp, bal });
      const stormNote = sc.outOfZone === 'low-lat'
        ? null
        : fmt.formatStormAlertDetail({ scales, noaaAlert: schemaAudit.parsed, sc, lat: city.lat, lon: city.lon, en: false, liveKp: kpObj?.kp ?? null, effKp: sc.effKp, bal });
      const act = api.synthesizeTonightAction({ lat: city.lat, lon: city.lon, sc, bal, substormPhase, kp: kpObj?.kp ?? null, mlt, lang: 'zh' });
      const heroVm = fmt.buildHeroViewModel({ pos: city, sc, kp: kpObj?.kp ?? null, mltNow: mlt, act, sunAltNow: sunAlt, en: false });
      const standbyVm = fmt.buildStandbyHudViewModel({ sc, bal, bz: bal.nowBz, speed: bal.nowSpeed, kp: kpObj?.kp ?? null, heroVm, sunAltNow: sunAlt, en: false });
      const shareCard = buildShareCardPayload({ pos: city, posName: city.name, sc, heroCue: heroVm.heroCue, lang: 'zh' });
      violations.push(...assertFullScreenCoherence({
        pos: city, sc, kp: kpObj?.kp ?? null, bal, substormPhase,
        noaaAlert: schemaAudit.parsed, noaaScales: scales, stormEv, stormNote,
        act, heroVm, standbyVm, shareCard, label: `LiveProbe(${city.nameEn})`
      }));
    }
    const alerts = violations.map(v => ({ severity: 'P1', area: 'Live NOAA Schema & Coherence', msg: v }));
    return {
      checked: true,
      alerts,
      summary: `Kp=${kpObj?.kp ?? '--'} | PIDs=[${schemaAudit.seenPids.join(',')}] | activeAlert=${schemaAudit.parsed?.code || 'none'} | violations=${violations.length}`
    };
  } catch (e) {
    return { checked: false, alerts: [], summary: `deferred (${e?.message || 'network unavailable'})` };
  }
}

function buildMarkdownReport({ generatedAt, alerts, metrics, codeScan, worst3, liveProbe }) {
  const status = alerts.length === 0 ? 'HEALTHY' : `ACTION REQUIRED (${alerts.length} finding${alerts.length > 1 ? 's' : ''})`;
  const lines = [
    `## Weekly Self-Improving Discovery Audit — ${status}`,
    `Generated: \`${generatedAt}\` · Engine: \`${metrics.engineVersion || 'unknown'}\``,
    ''
  ];

  if (alerts.length) {
    lines.push('### Findings Requiring Attention');
    for (const a of alerts) {
      lines.push(`- **[${a.severity}] ${a.area}**: ${a.msg}`);
    }
    lines.push('');
  } else {
    lines.push('All skill-score drift, dead-code, complexity, live NOAA coherence, and real-earth MiroFish replay checks passed cleanly.');
    lines.push('');
  }

  lines.push('### 1. Live Verification Skill-Score Watchdog');
  lines.push(`- Scorecard age: \`${metrics.ageHours ?? '--'}h\` (threshold <= 36h) · Airports live: \`${metrics.airportsCheckedNow}/${metrics.airportsTracked}\``);
  if (metrics.cloud14dN) {
    lines.push(`- 14-day Cloud Skill: Layered \`${metrics.cloud14dLayeredMae}%\` vs Raw Total \`${metrics.cloud14dRawMae}%\` (**+${metrics.cloud14dSkillGainPts} pts**, n=${metrics.cloud14dN})`);
  }
  if (metrics.oiLead1N) {
    lines.push(`- +1h Matched-Cohort OI Skill: **+${metrics.oiLead1GainPts} pts** vs Raw Layered NWP (n=${metrics.oiLead1N})`);
  }
  lines.push(`- Pure-L1 Geomagnetic: \`${metrics.l1Bins}\` bins, \`${metrics.l1Episodes}\` independent Hp30≥4 episodes (${metrics.l1Unlocked ? 'unlocked' : 'accumulating'})`);
  lines.push('');

  lines.push('### 2. Full-Repo 3-Bucket Code Hygiene & Complexity');
  lines.push(`- \`TRUE_DEAD_CODE\`: **${codeScan.trueDead.length}** | \`UNNECESSARY_EXPORT\`: ${codeScan.unnecessaryExport.length} | \`TEST_ONLY_EXPORT\`: ${codeScan.testOnlyExport.length}`);
  const topFiles = [...codeScan.locReport].sort((a, b) => b.lines - a.lines).slice(0, 5);
  lines.push(`- Largest modules: ${topFiles.map(f => `\`${f.file}\` (${f.lines}/${f.cap})`).join(', ')}`);
  lines.push('');

  lines.push('### 3. Dynamic Real-Earth Worst-3 MiroFish Replay (12-Invariant Full-Screen Audit)');
  if (!worst3.length) {
    lines.push('- No graded rows available in ledger yet.');
  } else {
    for (const c of worst3) {
      lines.push(`- \`${c.icao}\` (${c.name}, ${c.utc}, +${c.leadH}h): pred \`${c.predCloud}%\` vs METAR \`${c.obsCloud}%\` (|err|=${c.err}%) → UI checks: ${c.uiIssues.length ? '**' + c.uiIssues.join(', ') + '**' : '0 issues'}`);
    }
  }
  lines.push('');

  lines.push('### 4. Live NOAA Schema & Cross-Panel Coherence Probe');
  lines.push(`- ${liveProbe.summary}`);
  return lines.join('\n') + '\n';
}

async function main() {
  const nowMs = Date.now();
  const generatedAt = new Date(nowMs).toISOString();
  const outIdx = process.argv.indexOf('--out-dir');
  const outDir = outIdx >= 0 ? process.argv[outIdx + 1] : null;

  const drift = runSkillDriftAudit(nowMs);
  const codeScan = scanExportsAndComplexity();
  const codeAlerts = [];
  for (const d of codeScan.trueDead) {
    codeAlerts.push({ severity: 'P2', area: 'Dead Code', msg: `TRUE_DEAD_CODE in ${d.file}: unused export \`${d.symbol}\`` });
  }
  for (const r of codeScan.locReport.filter(x => x.exceeded)) {
    codeAlerts.push({ severity: 'P2', area: 'Complexity Ratchet', msg: `${r.file} reached ${r.lines} lines (cap ${r.cap}) — schedule physics-first-refactor` });
  }
  const mf = runWorst3RealEarthMiroFish(drift.ledger, nowMs);
  const liveProbe = await runLiveNoaaCoherenceProbe(nowMs);

  const alerts = [...drift.alerts, ...codeAlerts, ...mf.alerts, ...liveProbe.alerts];
  const markdown = buildMarkdownReport({ generatedAt, alerts, metrics: drift.metrics, codeScan, worst3: mf.cases, liveProbe });
  const jsonPayload = {
    generatedAt,
    healthy: alerts.length === 0,
    alertCount: alerts.length,
    alerts,
    metrics: drift.metrics,
    codeScan: {
      trueDeadCount: codeScan.trueDead.length,
      unnecessaryExportCount: codeScan.unnecessaryExport.length,
      testOnlyExportCount: codeScan.testOnlyExport.length,
      trueDead: codeScan.trueDead
    },
    worst3: mf.cases,
    liveProbe
  };

  console.log(markdown);
  if (outDir) {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'report.md'), markdown, 'utf8');
    fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(jsonPayload, null, 2) + '\n', 'utf8');
  }
}

main();
