/**
 * Gate 14 — Continuous Real-Human & Official Optical Camera Ground-Truth KPI Gate
 *
 * Evaluates the live production engine (`src/aurora-engine.js`) deterministically on
 * 1,506 verbatim stratified real-world optical observations (zero synthetic mocks):
 *   1. NASA/NSF Aurorasaurus Human Sightings (2014–2025, n=806: NH + SH, YES vs clear-sky NO)
 *   2. NASA THEMIS All-Sky Imagers (2025 Full Season, UIowa Wu et al. 2026 CNN, n=700 across 10 NA sites)
 *
 * Enforces non-regression KPI floors on EVERY push and PR:
 *   - Real-Human Full-Telemetry & Pure-L1 Blind ROC-AUC + gain over Raw Kp-only
 *   - Both Northern & Southern Hemisphere positive optical skill
 *   - Monotonic Low -> Prime real-human sighting rate & Prime clear-sky specificity
 *   - NASA AACGM geomagnetic latitude accuracy & overhead viewing geometry accuracy
 *   - 2025 NASA THEMIS All-Sky Camera Pure-L1 ROC-AUC, gain over Raw Kp, & monotonic Low -> Prime detection
 *
 * Run: node tests/optical-ground-truth.test.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import * as api from '../src/aurora-engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_PATH = path.join(__dirname, 'fixtures', 'optical-ground-truth-stratified.json');

function rocAuc(pairs) {
  const pos = pairs.filter(p => p.y === 1).length;
  const neg = pairs.filter(p => p.y === 0).length;
  if (!pos || !neg) return null;
  const sorted = [...pairs].sort((a, b) => a.s - b.s);
  let rs = 0;
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j < sorted.length && sorted[j].s === sorted[i].s) j++;
    const ar = (i + j + 1) / 2;
    for (let k = i; k < j; k++) if (sorted[k].y === 1) rs += ar;
    i = j;
  }
  return (rs - (pos * (pos + 1)) / 2) / (pos * neg);
}

function evalRecord(r, cloudNow) {
  const dt = new Date(r.t);
  const sunAlt = api.computeSolarElevation(dt, r.la, r.lo);
  const moon = api.getMoonState(dt, r.la, r.lo);
  const mlt = api.computeMLT(dt, r.la, r.lo);
  const common = {
    lat: r.la, lon: r.lo, cloudNow, sunAlt, effMoonPct: moon.effMoonPct, mlt,
    bz: r.bz, speed: r.v, pdyn: r.p,
    newell: r.nw, preconditionedNewell60: r.p6, preconditionedNewell360: r.p36, preconditionedNewell720: r.p72
  };
  const scFull = api.computeAuroraScore({ ...common, kp: r.kp, dst: r.d });
  const scL1 = api.computeAuroraScore({ ...common, kp: 0, dst: null, estDstStar: r.ed });
  return { scFull, scL1, mlt };
}

const t0 = Date.now();
const fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'));
assert.ok(Array.isArray(fixture.aurorasaurus) && fixture.aurorasaurus.length >= 750, 'Stratified Aurorasaurus fixture missing');
assert.ok(Array.isArray(fixture.themis2025) && fixture.themis2025.length >= 650, 'Stratified THEMIS 2025 fixture missing');

// ---- 1. Real-Human Eyes (NASA/NSF Aurorasaurus 2014–2025, NH + SH) ----
const aurRes = [];
const mlatErrs = [];
let overHit = 0, overTot = 0;

for (const r of fixture.aurorasaurus) {
  const { scFull, scL1, mlt } = evalRecord(r, 10);
  const ourMlat = Math.abs(api.computeGeomagneticLat(r.la, r.lo));
  if (Number.isFinite(r.nm)) mlatErrs.push(Math.abs(ourMlat - r.nm));
  if (r.y === 1 && r.h === 'O') {
    const geom = api.computeViewingGeometry({ lat: r.la, lon: r.lo, kp: Math.max(r.kp, scFull.effKp ?? 0), mlt });
    overTot++;
    if (geom.mode === 'overhead' || geom.mode === 'overhead-eq') overHit++;
  }
  aurRes.push({ y: r.y, hemi: r.la >= 0 ? 'NH' : 'SH', kp: r.kp, sFull: scFull.total, sL1: scL1.total });
}

const aurAucFull = rocAuc(aurRes.map(x => ({ s: x.sFull, y: x.y })));
const aurAucL1 = rocAuc(aurRes.map(x => ({ s: x.sL1, y: x.y })));
const aurAucKp = rocAuc(aurRes.map(x => ({ s: x.kp, y: x.y })));
const aurNhAuc = rocAuc(aurRes.filter(x => x.hemi === 'NH').map(x => ({ s: x.sFull, y: x.y })));
const aurShAuc = rocAuc(aurRes.filter(x => x.hemi === 'SH').map(x => ({ s: x.sFull, y: x.y })));
const aurLow = aurRes.filter(x => x.sFull < 18);
const aurPrime = aurRes.filter(x => x.sFull >= 65);
const aurLowRate = aurLow.filter(x => x.y === 1).length / Math.max(1, aurLow.length);
const aurPrimeRate = aurPrime.filter(x => x.y === 1).length / Math.max(1, aurPrime.length);
const aurClearNo = aurRes.filter(x => x.y === 0);
const aurPrimeSpec = aurClearNo.filter(x => x.sFull < 65).length / Math.max(1, aurClearNo.length);
const mlatMae = mlatErrs.reduce((a, b) => a + b, 0) / Math.max(1, mlatErrs.length);
const overHitRate = overHit / Math.max(1, overTot);

// ---- 2. Official Scientific All-Sky Cameras (2025 NASA THEMIS ASI, UIowa Wu et al. 2026 CNN) ----
const thRes = fixture.themis2025.map(r => {
  const { scFull, scL1 } = evalRecord(r, 5);
  return { site: r.s, y: r.y, kp: r.kp, sFull: scFull.total, sL1: scL1.total };
});
const thAucFull = rocAuc(thRes.map(x => ({ s: x.sFull, y: x.y })));
const thAucL1 = rocAuc(thRes.map(x => ({ s: x.sL1, y: x.y })));
const thAucKp = rocAuc(thRes.map(x => ({ s: x.kp, y: x.y })));
const thLow = thRes.filter(x => x.sFull < 18);
const thPrime = thRes.filter(x => x.sFull >= 65);
const thLowRate = thLow.filter(x => x.y === 1).length / Math.max(1, thLow.length);
const thPrimeRate = thPrime.filter(x => x.y === 1).length / Math.max(1, thPrime.length);

// ---- KPI Floors (Strict Non-Regression Guardrails) ----
assert.ok(aurAucFull >= 0.78, `Real-Human Full ROC-AUC regressed: ${aurAucFull.toFixed(4)} < 0.78`);
assert.ok(aurAucL1 >= 0.75, `Real-Human Pure-L1 ROC-AUC regressed: ${aurAucL1.toFixed(4)} < 0.75`);
assert.ok(aurAucFull - aurAucKp >= 0.08, `Real-Human gain over raw Kp shrank: +${(aurAucFull - aurAucKp).toFixed(4)} < +0.08`);
assert.ok(aurAucL1 - aurAucKp >= 0.05, `Real-Human Pure-L1 must beat raw Kp by >=+0.05: +${(aurAucL1 - aurAucKp).toFixed(4)}`);
assert.ok(aurNhAuc >= 0.78 && aurShAuc >= 0.72, `Hemisphere optical parity regressed: NH=${aurNhAuc.toFixed(4)}, SH=${aurShAuc.toFixed(4)}`);
assert.ok(aurPrimeRate >= 0.90 && aurPrimeRate > aurLowRate + 0.45, `Real-Human tier monotonicity regressed: Low=${(aurLowRate * 100).toFixed(1)}% -> Prime=${(aurPrimeRate * 100).toFixed(1)}%`);
assert.ok(aurPrimeSpec >= 0.88, `Real-Human clear-sky specificity at Prime regressed: ${(aurPrimeSpec * 100).toFixed(1)}% < 88%`);
assert.ok(mlatMae <= 0.45, `Geomagnetic latitude MAE vs NASA AACGM regressed: ${mlatMae.toFixed(3)}° > 0.45°`);
assert.ok(overHitRate >= 0.80, `Overhead viewing geometry hit rate regressed: ${(overHitRate * 100).toFixed(1)}% < 80%`);

assert.ok(thAucL1 >= 0.72, `THEMIS 2025 Camera Pure-L1 ROC-AUC regressed: ${thAucL1.toFixed(4)} < 0.72`);
assert.ok(thAucFull >= 0.69, `THEMIS 2025 Camera Full ROC-AUC regressed: ${thAucFull.toFixed(4)} < 0.69`);
assert.ok(thAucL1 - thAucKp >= 0.08, `THEMIS 2025 Pure-L1 gain over raw Kp shrank: +${(thAucL1 - thAucKp).toFixed(4)} < +0.08`);
assert.ok(thPrimeRate >= 0.75 && thPrimeRate > thLowRate + 0.40, `THEMIS 2025 camera tier monotonicity regressed: Low=${(thLowRate * 100).toFixed(1)}% -> Prime=${(thPrimeRate * 100).toFixed(1)}%`);

console.log('====================================================================');
console.log(`  GATE 14 — REAL-HUMAN & OPTICAL CAMERA GROUND-TRUTH KPIs (${Date.now() - t0}ms)`);
console.log('====================================================================');
console.log(`  [1] NASA Aurorasaurus Real Humans (2014–2025, n=${aurRes.length}: NH+SH, YES vs clear NO)`);
console.log(`      ROC-AUC  : Full=${aurAucFull.toFixed(4)} | Pure-L1=${aurAucL1.toFixed(4)} | Raw Kp=${aurAucKp.toFixed(4)} (Δ=+${(aurAucFull - aurAucKp).toFixed(4)})`);
console.log(`      Hemis    : NH=${aurNhAuc.toFixed(4)} | SH=${aurShAuc.toFixed(4)} | AACGM MAE=${mlatMae.toFixed(2)}° | Overhead Hit=${(overHitRate * 100).toFixed(1)}%`);
console.log(`      Tiers    : Low(<18)=${(aurLowRate * 100).toFixed(1)}% -> Prime(>=65)=${(aurPrimeRate * 100).toFixed(1)}% | Prime Clear Spec=${(aurPrimeSpec * 100).toFixed(1)}%`);
console.log(`  [2] NASA THEMIS All-Sky Cameras (2025 UIowa CNN, n=${thRes.length}, 10 NA sites)`);
console.log(`      ROC-AUC  : Pure-L1=${thAucL1.toFixed(4)} | Full(3h-Kp)=${thAucFull.toFixed(4)} | Raw Kp=${thAucKp.toFixed(4)} (Δ=+${(thAucL1 - thAucKp).toFixed(4)})`);
console.log(`      Tiers    : Low(<18)=${(thLowRate * 100).toFixed(1)}% -> Prime(>=65)=${(thPrimeRate * 100).toFixed(1)}%`);
console.log('====================================================================');
console.log('ALL REAL-HUMAN & OFFICIAL OPTICAL CAMERA KPI GATES PASSED (0 VIOLATIONS).');
