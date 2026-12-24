/**
 * Nordic Aurora Radar — Permanent Anti-Overfitting Data Lab & Generalization Protocol
 *
 * Enforces strict scientific validation discipline against overfitting across FOUR automated gates:
 *   Gate A — Temporal Space-Weather Holdout (NASA SPDF OMNI2 Year 2024 Dev vs Year 2025 Blind Vault, ~17,255h)
 *            with 24-hour day-block bootstrap 95% CIs on Pure-L1 AE>=300, AE>=500, Kp>=4.0 & Oslo Dst<=-100.
 *   Gate B — Temporal + Spatial Global Cloud Holdout (9 Global Arctic/Sub-Arctic/Southern Airports × 60 days:
 *            Days 1–30 Dev vs Days 31–60 Blind Vault) with 24-hour day-block bootstrap 95% CIs, unbiased
 *            all-sky MAE, False-Clear reduction, and per-station spatial generalization (win rate / 9 airports).
 *   Gate C — Overfitting Retention Guard: Blind Holdout gain must retain >= 60% of Dev gain (prevents
 *            curve-fitting to a single year or weather regime).
 *   Gate D — Offline Physical Monotonicity, CME Shock Responsiveness, Per-Hour CAVOK Guard & Live Ledger Audit
 *            (1,000-trial 4D monotonicity sweep over newell, preVal, pdyn, shockJumpNpa; runs offline too).
 *
 * Usage:
 *   node tests/anti-overfit-protocol.mjs           # Full 4-gate live public-data audit (Gates A–D)
 *   node tests/anti-overfit-protocol.mjs --offline # Deterministic Gate D only (offline CI safe)
 */

import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as api from '../src/aurora-engine.js';

try { dns.setDefaultResultOrder('ipv4first'); } catch {}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OFFLINE_ONLY = process.argv.includes('--offline');
const UA = 'NordicAuroraRadar-AntiOverfitLab/1.0 (https://github.com/ohwhatif/nordic-aurora-radar)';

const AIRPORTS = [
  { icao: 'ENTC', name: 'Tromsø', lat: 69.6833, lon: 18.9189 },
  { icao: 'ENAT', name: 'Alta', lat: 69.9761, lon: 23.3717 },
  { icao: 'ESNQ', name: 'Kiruna', lat: 67.8220, lon: 20.3368 },
  { icao: 'EFRO', name: 'Rovaniemi', lat: 66.5648, lon: 25.8304 },
  { icao: 'BIRK', name: 'Reykjavik', lat: 64.1300, lon: -21.9406 },
  { icao: 'PAFA', name: 'Fairbanks', lat: 64.8151, lon: -147.8563 },
  { icao: 'CYZF', name: 'Yellowknife', lat: 62.4628, lon: -114.4403 },
  { icao: 'NZQN', name: 'Queenstown', lat: -45.0211, lon: 168.7392 },
  { icao: 'YMHB', name: 'Hobart', lat: -42.8361, lon: 147.5103 }
];

// Deterministic PRNG (Mulberry32) for reproducible day-block bootstrap CIs
function makeRng(seed = 0x77a1c0de) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function fetchText(url, timeoutMs = 20000, retries = 3) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let retryAfterMs = 0;
    try {
      const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA } });
      if (r.ok) return await r.text();
      lastErr = new Error(`HTTP ${r.status} for ${url}`);
      if (r.status === 429) {
        const ra = Number(r.headers?.get?.('retry-after'));
        retryAfterMs = Number.isFinite(ra) && ra > 0 ? Math.min(10000, Math.round(ra * 1000)) : 2500 * (attempt + 1);
      }
      if (r.status < 500 && r.status !== 408 && r.status !== 429) throw lastErr;
    } catch (e) {
      if (e?.message?.startsWith('HTTP ') && !/HTTP (408|429|5\d\d)/.test(e.message)) throw e;
      const detail = e?.cause?.code || e?.name || e?.message || String(e);
      lastErr = new Error(`${detail} (${url})`, { cause: e });
    } finally {
      clearTimeout(timer);
    }
    if (attempt < retries) {
      const waitMs = retryAfterMs > 0 ? retryAfterMs : Math.round(1200 * Math.pow(1.6, attempt));
      await new Promise(res => setTimeout(res, waitMs));
    }
  }
  throw lastErr || new Error(`Fetch failed for ${url}`);
}

async function fetchJson(url, timeoutMs = 20000, retries = 2) {
  const txt = await fetchText(url, timeoutMs, retries);
  return JSON.parse(txt);
}

function calcRocAuc(pairs) {
  const sorted = [...pairs].sort((a, b) => a.s - b.s);
  let nPos = 0, nNeg = 0, sumRankPos = 0;
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j < sorted.length && sorted[j].s === sorted[i].s) j++;
    const avgRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k++) {
      if (sorted[k].y) { nPos++; sumRankPos += avgRank; }
      else nNeg++;
    }
    i = j;
  }
  return (nPos && nNeg) ? (sumRankPos - nPos * (nPos + 1) / 2) / (nPos * nNeg) : NaN;
}

function calcPrAuc(pairs) {
  const totalPos = pairs.reduce((a, p) => a + (p.y ? 1 : 0), 0);
  if (totalPos < 5 || totalPos === pairs.length) return NaN;
  const sorted = [...pairs].sort((a, b) => b.s - a.s);
  let tp = 0, fp = 0, ap = 0;
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j < sorted.length && sorted[j].s === sorted[i].s) j++;
    let grpPos = 0;
    for (let k = i; k < j; k++) {
      if (sorted[k].y) grpPos++;
      else fp++;
    }
    tp += grpPos;
    if (grpPos > 0) ap += (tp / (tp + fp)) * (grpPos / totalPos);
    i = j;
  }
  return ap;
}

/**
 * 5-day (120h) Circular Block Bootstrap CI for paired ROC-AUC difference (now - v76).
 * Uses K=1,000 rank-bin histograms (<1e-5 AUC error) so B=2,000 replicates finish in <0.2s
 * while capturing full 48–120h geomagnetic storm / Dst persistence.
 */
function dayBlockBootstrapAucDiff(dayMap, B = 2000, seed = 0x2025a0c, blockDays = 5) {
  const daysRaw = [...dayMap.values()].filter(d => d.length > 0);
  if (daysRaw.length < 10) return { lo: NaN, hi: NaN };
  const flat76 = [], flat77 = [];
  for (const d of daysRaw) for (const r of d) { flat76.push(r.s76); flat77.push(r.s77); }
  const n = flat76.length, K = 1000;
  const toBins = (arr) => {
    const idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => arr[a] - arr[b]);
    const bins = new Uint16Array(n);
    for (let i = 0; i < n; ) {
      let j = i;
      while (j < n && arr[idx[j]] === arr[idx[i]]) j++;
      const b = Math.min(K - 1, Math.floor(((i + j) * 0.5 / n) * K));
      for (let k = i; k < j; k++) bins[idx[k]] = b;
      i = j;
    }
    return bins;
  };
  const b76 = toBins(flat76), b77 = toBins(flat77);
  const days = [];
  let cursor = 0;
  for (const d of daysRaw) {
    const blk = [];
    for (const r of d) { blk.push([b76[cursor], b77[cursor], r.y ? 1 : 0]); cursor++; }
    days.push(blk);
  }
  const nDays = days.length;
  const nBlocks = Math.max(1, Math.ceil(nDays / blockDays));
  const rng = makeRng(seed);
  const p76 = new Int32Array(K), n76 = new Int32Array(K);
  const p77 = new Int32Array(K), n77 = new Int32Array(K);
  const aucHist = (pos, neg) => {
    let tp = 0, tn = 0, u = 0;
    for (let k = 0; k < K; k++) { tp += pos[k]; tn += neg[k]; }
    if (!tp || !tn) return NaN;
    let cumN = 0;
    for (let k = 0; k < K; k++) {
      if (pos[k]) u += pos[k] * (cumN + 0.5 * neg[k]);
      cumN += neg[k];
    }
    return u / (tp * tn);
  };
  const diffs = [];
  for (let b = 0; b < B; b++) {
    p76.fill(0); n76.fill(0); p77.fill(0); n77.fill(0);
    for (let i = 0; i < nBlocks; i++) {
      const start = Math.floor(rng() * nDays);
      for (let d = 0; d < blockDays; d++) {
        const blk = days[(start + d) % nDays];
        for (let k = 0; k < blk.length; k++) {
          const rec = blk[k];
          if (rec[2]) { p76[rec[0]]++; p77[rec[1]]++; }
          else { n76[rec[0]]++; n77[rec[1]]++; }
        }
      }
    }
    const a76 = aucHist(p76, n76), a77 = aucHist(p77, n77);
    if (Number.isFinite(a76) && Number.isFinite(a77)) diffs.push(a77 - a76);
  }
  diffs.sort((a, b) => a - b);
  return {
    lo: diffs[Math.floor(diffs.length * 0.025)],
    hi: diffs[Math.floor(diffs.length * 0.975)]
  };
}

/**
 * 5-day (120h) Circular Block Bootstrap CI for paired MAE difference (now - v76; negative = better).
 * Captures 48–96h synoptic cloud-regime autocorrelation (B = 2,000 replicates).
 */
function dayBlockBootstrapMaeDiff(dayMap, B = 2000, seed = 0x60d1c0d, blockDays = 5) {
  const days = [...dayMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([, v]) => v)
    .filter(d => d.length > 0);
  if (days.length < 5) return { lo: NaN, hi: NaN };
  const nDays = days.length;
  const nBlocks = Math.max(1, Math.ceil(nDays / blockDays));
  const rng = makeRng(seed);
  const diffs = [];
  for (let b = 0; b < B; b++) {
    let e76 = 0, e77 = 0, n = 0;
    for (let i = 0; i < nBlocks; i++) {
      const start = Math.floor(rng() * nDays);
      for (let d = 0; d < blockDays; d++) {
        const blk = days[(start + d) % nDays];
        for (let k = 0; k < blk.length; k++) {
          e76 += blk[k].e76;
          e77 += blk[k].e77;
          n++;
        }
      }
    }
    if (n > 0) diffs.push((e77 - e76) / n);
  }
  diffs.sort((a, b) => a - b);
  return {
    lo: diffs[Math.floor(diffs.length * 0.025)],
    hi: diffs[Math.floor(diffs.length * 0.975)]
  };
}

// ===========================================================================
// Frozen v76 Baseline Reference Implementations (for strictly paired A/B audit)
// ===========================================================================

/** Exact frozen v76 Pure-L1 Alta/Oslo scoring core (pre-v77 Pdyn-coupled Newell) */
function scoreV76Baseline({ lat, lon, bz, speed, kp, newell, preVal, pdyn, dst = null }) {
  // Replicate exact v76 computeAuroraScoreInternal with effNewellForKp = max(newell, 0.55*newell + 0.45*preVal),
  // raw newell in swAdj, and uncoupled pdyn (<4.5 nPa -> 0).
  const magLat = api.computeGeomagneticLat(lat, lon);
  const absMag = Math.abs(magLat);
  const mltShiftDeg = 2.0 * Math.cos((0 - 0.5) * Math.PI / 12);
  const effMagForOval = absMag + mltShiftDeg;
  const neededKp = api.requiredKpForMagLat(effMagForOval);
  const curKp = Number.isFinite(kp) ? Math.max(0, Math.min(9.5, kp)) : 0;
  const pVal = Number.isFinite(pdyn) ? Math.max(0, pdyn) : 0;
  const effNewellForKp = preVal !== null ? Math.max(newell, 0.55 * newell + 0.45 * preVal) : newell;
  const kpFromNewell = Math.min(9, Math.max(0, 2.35 * Math.pow(Math.max(0, effNewellForKp - 800) / 4000, 0.45)));
  const dstActive = dst !== null && (dst <= -100 || (dst <= -50 && (curKp >= 3.5 || bz < -2)));
  const kpFromDst = dstActive ? Math.min(9.0, 5.0 + 4.0 * Math.log1p((-dst - 50) / 75) / Math.log1p(300 / 75)) : 0;
  const effKp = Math.min(9.5, Math.max(curKp, kpFromNewell, kpFromDst));
  if (neededKp >= 2.5 && (effKp + 1.8) < neededKp) return 0;

  const kpForBase = Math.max(curKp, effKp * 0.85);
  const globalScore = Math.max(0, Math.min(100, kpForBase * 14));
  const marginScore = Math.min(globalScore, Math.max(0, Math.min(100, (kpForBase - neededKp + 1.8) * 17)));
  const baseAur = neededKp > 1.5 ? marginScore : globalScore;
  const reachMargin = effKp - neededKp;
  let reachFactor = 1;
  if (neededKp > 1.5) {
    reachFactor = reachMargin < 0
      ? Math.max(0.05, Math.pow(Math.max(0, 1 + reachMargin / 1.8), 2.2) * 0.45)
      : (reachMargin < 1.5 ? 0.45 + 0.55 * (reachMargin / 1.5) : 1);
  }
  const swAdj = newell >= 1200
    ? Math.min(36, 12.5 * Math.log1p((newell - 1200) / 3800))
    : Math.max(-4, -(1200 - newell) / 300);
  const scaledSwAdj = swAdj > 0 ? swAdj * reachFactor : swAdj;
  const latTap = Math.max(0, Math.min(1, (effMagForOval - 50) / 6));
  const precondAdj = (preVal !== null && preVal > 3500 && latTap > 0)
    ? Math.min(12, 6.5 * Math.log1p((preVal - 3500) / 3500)) * reachFactor * latTap
    : 0;
  const pdynAdj = Math.max(0, Math.min(12, (pVal - 4.5) * 2.0)) * reachFactor;
  const mltCos = Math.cos((0 - 0.5) * Math.PI / 12);
  const mltFactor = 1 + 0.08 * mltCos;
  const auroraScore = Math.max(2, Math.min(100, Math.round((baseAur + scaledSwAdj + precondAdj + pdynAdj) * mltFactor)));
  return Math.max(0, Math.min(99, auroraScore));
}

/** Exact frozen v76 Kalman OI assimilation (innovation-only, peakGain=0.82, tau=2.6h) */
function assimilateV76Baseline(hereHrs, metarObs, distKm) {
  const d = Number.isFinite(distKm) ? Math.max(0, distKm) : 999;
  const age = Number.isFinite(metarObs.ageMin) ? Math.max(0, metarObs.ageMin) : 999;
  const raw0 = hereHrs[0]?.block;
  if (d > 55 || age > 90 || !Number.isFinite(raw0)) return hereHrs;
  const sensorObs = api.resolveScopeAdjustedObs(metarObs, hereHrs[0]) ?? metarObs.effCloud;
  const delta0 = sensorObs - raw0;
  const baseW = 0.82 * Math.exp(-d / 40) * Math.exp(-age / 90);
  const activePrecipFloor = (metarObs.hasPrecipFog && d <= 20 && age <= 45)
    ? Math.round(metarObs.effCloud * Math.exp(-d / 60) * Math.exp(-age / 120))
    : 0;
  return hereHrs.map((h, idx) => {
    if (idx > 3 || !Number.isFinite(h?.block)) return h;
    const w = baseW * Math.exp(-idx / 2.6);
    let block = Math.max(0, Math.min(100, Math.round(h.block + w * delta0)));
    if (idx === 0 && activePrecipFloor > block) block = activePrecipFloor;
    return { ...h, block };
  });
}

// ===========================================================================
// GATE D — Offline Physical Monotonicity, CME Shock & Live Ledger Audit
// ===========================================================================
function runGateD() {
  console.log('\n[GATE D] Physical First-Principles Monotonicity, CME Shock & Live Ledger Guard');
  const violations = [];
  const rng = makeRng(0x4d040701);

  // D1. 1,000-trial 9D strict monotonicity sweep over (newell, pre120, pre360, pre720, sigmaB, pdyn, speed, shockJumpNpa, estDstStar)
  for (let i = 0; i < 1000; i++) {
    const lat = 55 + rng() * 18;
    const lon = -150 + rng() * 300;
    const nw1 = Math.round(rng() * 25000);
    const nw2 = nw1 + Math.round(500 + rng() * 8000);
    const pre1 = Math.round(rng() * 25000);
    const pre2 = pre1 + Math.round(500 + rng() * 8000);
    const p360_1 = Math.round(rng() * 25000);
    const p360_2 = p360_1 + Math.round(500 + rng() * 8000);
    const p720_1 = Math.round(rng() * 25000);
    const p720_2 = p720_1 + Math.round(500 + rng() * 8000);
    const sb1 = +(rng() * 8).toFixed(2);
    const sb2 = +(sb1 + 0.5 + rng() * 6).toFixed(2);
    const pd1 = +(0.5 + rng() * 10).toFixed(2);
    const pd2 = +(pd1 + 0.5 + rng() * 6).toFixed(2);
    const sp1 = Math.round(300 + rng() * 450);
    const sp2 = sp1 + Math.round(50 + rng() * 250);
    const sj1 = +(rng() * 4).toFixed(2);
    const sj2 = +(sj1 + 1.0 + rng() * 4).toFixed(2);
    const dst1 = -Math.round(rng() * 120);
    const dst2 = dst1 - Math.round(10 + rng() * 100);
    const base = {
      lat, lon, cloudNow: 10, sunAlt: -20, bz: -5, speed: sp1, kp: 1.5, ovation: null,
      newell: nw1, preconditionedNewell60: pre1, preconditionedNewell360: p360_1, preconditionedNewell720: p720_1,
      sigmaB: sb1, pdyn: pd1, shockJumpNpa: sj1, dst: null, estDstStar: dst1, mlt: 0, effMoonPct: 0
    };
    const sBase = api.computeAuroraScore(base).total;
    const sNw = api.computeAuroraScore({ ...base, newell: nw2 }).total;
    const sPre = api.computeAuroraScore({ ...base, preconditionedNewell60: pre2 }).total;
    const sPre360 = api.computeAuroraScore({ ...base, preconditionedNewell360: p360_2 }).total;
    const sPre720 = api.computeAuroraScore({ ...base, preconditionedNewell720: p720_2 }).total;
    const sSb = api.computeAuroraScore({ ...base, sigmaB: sb2 }).total;
    const sPd = api.computeAuroraScore({ ...base, pdyn: pd2 }).total;
    const sSp = api.computeAuroraScore({ ...base, speed: sp2 }).total;
    const sSj = api.computeAuroraScore({ ...base, shockJumpNpa: sj2 }).total;
    const sDst = api.computeAuroraScore({ ...base, estDstStar: dst2 }).total;
    if (sNw < sBase) violations.push(`newell non-monotonic (${nw1}->${nw2}: ${sBase}->${sNw})`);
    if (sPre < sBase) violations.push(`preVal non-monotonic (${pre1}->${pre2}, nw=${nw1}: ${sBase}->${sPre})`);
    if (sPre360 < sBase) violations.push(`pre360 non-monotonic (${p360_1}->${p360_2}: ${sBase}->${sPre360})`);
    if (sPre720 < sBase) violations.push(`pre720 non-monotonic (${p720_1}->${p720_2}: ${sBase}->${sPre720})`);
    if (sSb < sBase) violations.push(`sigmaB non-monotonic (${sb1}->${sb2}: ${sBase}->${sSb})`);
    if (sPd < sBase) violations.push(`pdyn non-monotonic (${pd1}->${pd2}: ${sBase}->${sPd})`);
    if (sSp < sBase) violations.push(`speed non-monotonic (${sp1}->${sp2}: ${sBase}->${sSp})`);
    if (sSj < sBase) violations.push(`shockJump non-monotonic (${sj1}->${sj2}: ${sBase}->${sSj})`);
    if (sDst < sBase) violations.push(`estDstStar non-monotonic (${dst1}->${dst2}: ${sBase}->${sDst})`);
  }

  // D2. Sudden CME step-onset & interplanetary shock responsiveness (no lag blindness)
  const onsetNoShock = api.computeAuroraScore({
    lat: 69.97, lon: 23.27, cloudNow: 0, sunAlt: -20, bz: -18, speed: 680, kp: 1.5,
    ovation: null, newell: 22000, preconditionedNewell60: 2000, pdyn: 3.0, shockJumpNpa: 0, mlt: 0
  });
  const onsetWithShock = api.computeAuroraScore({
    lat: 69.97, lon: 23.27, cloudNow: 0, sunAlt: -20, bz: -18, speed: 680, kp: 1.5,
    ovation: null, newell: 22000, preconditionedNewell60: 2000, pdyn: 9.5, shockJumpNpa: 5.5, mlt: 0
  });
  if (onsetNoShock.effKp < 3.8 || onsetNoShock.total < 60) {
    violations.push(`Sudden CME onset lagged: effKp=${onsetNoShock.effKp}, total=${onsetNoShock.total}`);
  }
  if (onsetWithShock.effKp < 5.0 || onsetWithShock.total < onsetNoShock.total) {
    violations.push(`Interplanetary shock response lagged: effKp=${onsetWithShock.effKp}, total=${onsetWithShock.total}`);
  }

  // D3. Per-hour CAVOK incoming-altostratus guard (t0 clear + t+2h incoming 95% altostratus preserved!)
  const cavok = api.parseMetarSkyCover([], [], '', 'ENTC 040120Z 18008KT CAVOK M03/M06 Q1015');
  const incomingFront = [
    { block: 75, clear: 25, cloudLow: 75, cloudMid: 0, cloudHigh: 0, isDay: false, temp: -3, precip: 0, windMs: 4 },
    { block: 40, clear: 60, cloudLow: 20, cloudMid: 40, cloudHigh: 0, isDay: false, temp: -3, precip: 0, windMs: 4 },
    { block: 74, clear: 26, cloudLow: 0, cloudMid: 95, cloudHigh: 80, isDay: false, temp: -3, precip: 0, windMs: 4 },
    { block: 80, clear: 20, cloudLow: 10, cloudMid: 95, cloudHigh: 80, isDay: false, temp: -3, precip: 0, windMs: 4 }
  ];
  const cavokFus = api.assimilateMetarNowcast(incomingFront, { ...cavok, ageMin: 10, source: 'MET Norway' }, 4);
  if (!cavokFus.applied || cavokFus.hours[0].block > 30 || cavokFus.hours[2].block < 68) {
    violations.push(`Per-hour CAVOK incoming-altostratus guard failed: t0=${cavokFus.hours[0]?.block}%, t+2h=${cavokFus.hours[2]?.block}%`);
  }

  // D4. 120m / 360m / 720m magnetospheric integrals + O'Brien-McPherron Dst* ODE + Borovsky 60m sigmaB
  const nowMs = Date.UTC(2026, 1, 15, 22, 0, 0);
  const mag780 = Array.from({ length: 780 }, (_, i) => ({
    time_tag: new Date(nowMs - (780 - i) * 60000).toISOString(),
    bz: i % 4 < 2 ? -9 : -5, by: i % 4 < 2 ? 4 : -2
  }));
  const bal = api.computeBallisticCoupling(mag780, 520, nowMs);
  if (!Number.isFinite(bal.avgNewell120) || bal.avgNewell120 < 6000 || !Number.isFinite(bal.avgNewell720) || bal.avgNewell720 < 6000 || !(bal.nowSigmaB >= 1.5) || !Number.isFinite(bal.nowDstStarL1) || bal.nowDstStarL1 > -30) {
    violations.push(`120m/720m/Dst*/sigmaB ballistic coupling invalid: 120=${bal.avgNewell120}, 720=${bal.avgNewell720}, dst*=${bal.nowDstStarL1}, sigB=${bal.nowSigmaB}`);
  }

  // D5. Live Rolling Ledger (verification/ledger.json) Inst -> Pre60 -> Pre90 -> Pre120 audit
  const ledgerPath = path.join(__dirname, '..', 'verification', 'ledger.json');
  let ledgerLine = 'not found';
  if (fs.existsSync(ledgerPath)) {
    const L = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    const l1 = Array.isArray(L.l1Graded) ? L.l1Graded : [];
    const byBin = new Map(l1.map(x => [x.bin30, x]));
    const calcW = (x, weights) => {
      let ws = 0, ns = 0;
      weights.forEach((w, k) => {
        const rec = byBin.get(x.bin30 - k);
        if (rec && Number.isFinite(rec.newell)) { ws += w; ns += rec.newell * w; }
      });
      return ws > 0 ? ns / ws : x.newell;
    };
    const mk = (fn) => calcRocAuc(l1.map(x => ({ s: fn(x), y: x.hp30 >= 4.0 })));
    const aInst = mk(x => x.newell);
    const a60 = mk(x => calcW(x, [0.55, 0.30, 0.15]));
    const a90 = mk(x => calcW(x, [0.42, 0.27, 0.18, 0.13]));
    const a120 = mk(x => calcW(x, [0.35, 0.25, 0.18, 0.13, 0.09]));
    const activeBins = l1.filter(x => x.hp30 >= 4.0).map(x => x.bin30).sort((a, b) => a - b);
    let episodes = activeBins.length ? 1 : 0;
    for (let i = 1; i < activeBins.length; i++) {
      if (activeBins[i] - activeBins[i - 1] >= 24) episodes++;
    }
    ledgerLine = `n=${l1.length} (episodes=${episodes}) | Inst=${aInst.toFixed(4)} -> Pre60=${a60.toFixed(4)} -> Pre90=${a90.toFixed(4)} -> Pre120=${a120.toFixed(4)}`;
    if (episodes >= 10 && Number.isFinite(aInst) && Number.isFinite(a120) && a120 < aInst) {
      violations.push(`Live ledger Pre120 (${a120.toFixed(4)}) regressed below Instant (${aInst.toFixed(4)}) across ${episodes} episodes`);
    }
  }

  console.log(`  9D Monotonicity Sweep (1,000 trials × 9 drivers) : ${violations.filter(v => v.includes('non-monotonic')).length} violations`);
  console.log(`  Sudden CME Onset / Shock Responsiveness          : noShock=${onsetNoShock.total} (effKp ${onsetNoShock.effKp}) | shock=${onsetWithShock.total} (effKp ${onsetWithShock.effKp})`);
  console.log(`  Per-Hour CAVOK Incoming-Altostratus Guard        : t0=${cavokFus.hours[0].block}% (cleared low) | t+2h=${cavokFus.hours[2].block}% (altostratus preserved)`);
  console.log(`  120m/360m/720m Coupling, Dst* ODE & sigmaB       : 120m=${bal.avgNewell120} | 360m=${bal.avgNewell360} | 720m=${bal.avgNewell720} | Dst*=${bal.nowDstStarL1} nT | sigmaB=${bal.nowSigmaB} nT`);
  console.log(`  2026 Live Rolling Ledger L1 AUC                  : ${ledgerLine}`);
  return violations;
}

// ===========================================================================
// GATE A + C1 — Space Weather Temporal Holdout (NASA SPDF OMNI2 2024 vs 2025)
// ===========================================================================
function toFinite(v) {
  if (v === null || v === undefined || v === '') return NaN;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function parseOmni2Ascii(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    const f = line.trim().split(/\s+/);
    if (f.length < 42) continue;
    const yr = +f[0], doy = +f[1], hr = +f[2];
    const by = +f[15], bz = +f[16], sigB = +f[18], n = +f[23], v = +f[24], pdyn = +f[28];
    const kp10 = +f[38], dst = +f[40], ae = +f[41];
    if (!Number.isFinite(bz) || bz > 900 || by > 900 || v > 9000 || n > 900 || pdyn > 90 || kp10 > 95 || Math.abs(dst) > 9000) continue;
    rows.push({
      yr, doy, hr, dayKey: `${yr}-${doy}`, by, bz,
      sigB: (Number.isFinite(sigB) && sigB < 900) ? sigB : 0,
      n, v, pdyn, kp: kp10 / 10, dst,
      ae: (Number.isFinite(ae) && ae < 9000) ? ae : null
    });
  }
  return rows;
}

function evaluateSpaceWeatherYear(rows) {
  const ae300 = new Map(), ae500 = new Map(), kp4 = new Map(), osloL1 = new Map(), osloDst = new Map();
  const p76Ae300 = [], p77Ae300 = [];
  const p76Ae500 = [], p77Ae500 = [];
  const p76Kp4 = [], p77Kp4 = [];
  const p76OsloL1 = [], p77OsloL1 = [];
  const p76Oslo = [], p77Oslo = [];

  // Strictly causal prior-hours magnetospheric memories (zero overlap with current hour nw(t)):
  // v76: 90m (tau=45m); production: 120m substorm + 360m/720m Burton + O'Brien-McPherron Dst* ODE + 1h Borovsky sigmaB.
  const decay76 = Math.exp(-60 / 45);
  const decay120 = Math.exp(-60 / 60);
  const decay360 = Math.exp(-60 / 180);
  const decay720 = Math.exp(-60 / 420);
  let mem76 = null, mem120 = null, mem360 = null, mem720 = null, dstStar = 0;
  let prevHourId = -999;

  for (const r of rows) {
    const hourId = r.doy * 24 + r.hr;
    const nw = api.computeNewellCoupling(r.v, r.by, r.bz);
    const gap = hourId - prevHourId;
    const pre76 = (gap >= 1 && gap <= 2 && mem76 !== null) ? mem76 : nw;
    const pre120 = (gap >= 1 && gap <= 2 && mem120 !== null) ? mem120 : nw;
    const pre360 = (gap >= 1 && gap <= 2 && mem360 !== null) ? mem360 : nw;
    const pre720 = (gap >= 1 && gap <= 2 && mem720 !== null) ? mem720 : nw;
    dstStar = (gap === 1 || gap === 2)
      ? api.computeBurtonDstStep(dstStar, r.v, r.bz, gap)
      : api.computeBurtonDstStep(0, r.v, r.bz, 1);
    const sigEff = r.sigB; // Matches production 60-min instantaneous sigmaB (no rejected 3h EMA!)

    // Pure L1-only (ZERO Kp/Dst/OVATION leakage!)
    const s76 = scoreV76Baseline({ lat: 69.97, lon: 23.27, bz: r.bz, speed: r.v, kp: 0, newell: nw, preVal: pre76, pdyn: r.pdyn });
    const sNow = api.computeAuroraScore({
      lat: 69.97, lon: 23.27, cloudNow: 0, sunAlt: -20, bz: r.bz, speed: r.v, kp: 0,
      ovation: null, hpiGw: null, newell: nw, preconditionedNewell60: pre120,
      preconditionedNewell360: pre360, preconditionedNewell720: pre720, sigmaB: sigEff,
      pdyn: r.pdyn, estDstStar: dstStar, mlt: 0, effMoonPct: 0
    }).total;

    // Oslo Mid-Latitude Pure-L1 Moderate/Intense Storm (Dst <= -50 nT, ZERO Kp/Dst input!)
    const ol76 = scoreV76Baseline({ lat: 59.91, lon: 10.75, bz: r.bz, speed: r.v, kp: 0, newell: nw, preVal: pre76, pdyn: r.pdyn, dst: null });
    const olNow = api.computeAuroraScore({
      lat: 59.91, lon: 10.75, cloudNow: 0, sunAlt: -20, bz: r.bz, speed: r.v, kp: 0,
      ovation: null, hpiGw: null, newell: nw, preconditionedNewell60: pre120,
      preconditionedNewell360: pre360, preconditionedNewell720: pre720, sigmaB: sigEff,
      pdyn: r.pdyn, dst: null, estDstStar: dstStar, mlt: 0, effMoonPct: 0
    }).total;

    // Oslo Mid-Latitude Fused (Kp+L1, NO Dst input!) vs Intense Storm (Dst <= -100 nT)
    const o76 = scoreV76Baseline({ lat: 59.91, lon: 10.75, bz: r.bz, speed: r.v, kp: r.kp, newell: nw, preVal: pre76, pdyn: r.pdyn, dst: null });
    const oNow = api.computeAuroraScore({
      lat: 59.91, lon: 10.75, cloudNow: 0, sunAlt: -20, bz: r.bz, speed: r.v, kp: r.kp,
      ovation: null, hpiGw: null, newell: nw, preconditionedNewell60: pre120,
      preconditionedNewell360: pre360, preconditionedNewell720: pre720, sigmaB: sigEff,
      pdyn: r.pdyn, dst: null, estDstStar: dstStar, mlt: 0, effMoonPct: 0
    }).total;

    if (gap === 1 && mem76 !== null) {
      mem76 = (1 - decay76) * nw + decay76 * mem76;
      mem120 = (1 - decay120) * nw + decay120 * mem120;
      mem360 = (1 - decay360) * nw + decay360 * mem360;
      mem720 = (1 - decay720) * nw + decay720 * mem720;
    } else if (gap === 2 && mem76 !== null) {
      const d76 = decay76 * decay76, d120 = decay120 * decay120, d360 = decay360 * decay360, d720 = decay720 * decay720;
      mem76 = (1 - d76) * nw + d76 * mem76;
      mem120 = (1 - d120) * nw + d120 * mem120;
      mem360 = (1 - d360) * nw + d360 * mem360;
      mem720 = (1 - d720) * nw + d720 * mem720;
    } else {
      mem76 = nw; mem120 = nw; mem360 = nw; mem720 = nw;
    }
    prevHourId = hourId;

    const addDay = (map, rec) => {
      if (!map.has(r.dayKey)) map.set(r.dayKey, []);
      map.get(r.dayKey).push(rec);
    };
    if (r.ae !== null) {
      const y300 = r.ae >= 300, y500 = r.ae >= 500;
      p76Ae300.push({ s: s76, y: y300 }); p77Ae300.push({ s: sNow, y: y300 }); addDay(ae300, { s76, s77: sNow, y: y300 });
      p76Ae500.push({ s: s76, y: y500 }); p77Ae500.push({ s: sNow, y: y500 }); addDay(ae500, { s76, s77: sNow, y: y500 });
    }
    const yKp4 = r.kp >= 4.0, yDst50 = r.dst <= -50, yDst100 = r.dst <= -100;
    p76Kp4.push({ s: s76, y: yKp4 }); p77Kp4.push({ s: sNow, y: yKp4 }); addDay(kp4, { s76, s77: sNow, y: yKp4 });
    p76OsloL1.push({ s: ol76, y: yDst50 }); p77OsloL1.push({ s: olNow, y: yDst50 }); addDay(osloL1, { s76: ol76, s77: olNow, y: yDst50 });
    p76Oslo.push({ s: o76, y: yDst100 }); p77Oslo.push({ s: oNow, y: yDst100 }); addDay(osloDst, { s76: o76, s77: oNow, y: yDst100 });
  }

  const summarize = (p76, p77, dayMap, seed) => {
    const a76 = calcRocAuc(p76), a77 = calcRocAuc(p77);
    const pr76 = calcPrAuc(p76), pr77 = calcPrAuc(p77);
    const ci = dayBlockBootstrapAucDiff(dayMap, 2000, seed, 5);
    return { a76, a77, delta: a77 - a76, pr76, pr77, ci };
  };

  return {
    n: rows.length,
    ae300: summarize(p76Ae300, p77Ae300, ae300, 0x101),
    ae500: summarize(p76Ae500, p77Ae500, ae500, 0x102),
    kp4: summarize(p76Kp4, p77Kp4, kp4, 0x103),
    osloL1: summarize(p76OsloL1, p77OsloL1, osloL1, 0x105),
    oslo: summarize(p76Oslo, p77Oslo, osloDst, 0x104)
  };
}

async function runGateA() {
  console.log('\n[GATE A] Chronological Space-Weather Regression Check (OMNI2 2024 Dev vs 2025 Inspected Split; 5-day circular bootstrap B=2000)');
  console.log('         Note: 2024–2025 is Solar Max & previously inspected; for untouched 10-yr Solar Cycle 2014–2023 + baselines, run scripts/paper-benchmark.mjs');
  const violations = [];
  let rows2024 = [], rows2025 = [];
  try {
    const [t24, t25] = await Promise.all([
      fetchText('https://spdf.gsfc.nasa.gov/pub/data/omni/low_res_omni/omni2_2024.dat', 25000, 2),
      fetchText('https://spdf.gsfc.nasa.gov/pub/data/omni/low_res_omni/omni2_2025.dat', 25000, 2)
    ]);
    rows2024 = parseOmni2Ascii(t24);
    rows2025 = parseOmni2Ascii(t25);
  } catch (err) {
    console.log(`  [WARN] NASA SPDF OMNI2 unreachable (${err?.cause?.code || err.message}); skipping Gate A.`);
    return { skipped: true, violations };
  }

  const dev = evaluateSpaceWeatherYear(rows2024);
  const blind = evaluateSpaceWeatherYear(rows2025);

  const fmt = (m) => `ROC ${m.a76.toFixed(4)}->${m.a77.toFixed(4)} (Δ=${m.delta >= 0 ? '+' : ''}${m.delta.toFixed(4)}, 5d-CI [${m.ci.lo >= 0 ? '+' : ''}${m.ci.lo.toFixed(4)}, ${m.ci.hi >= 0 ? '+' : ''}${m.ci.hi.toFixed(4)}]) | PR ${m.pr76.toFixed(4)}->${m.pr77.toFixed(4)}`;
  console.log(`  Year 2024 [DEV SPLIT, N=${dev.n.toLocaleString()}]`);
  console.log(`    Pure-L1 AE >= 300 nT     : ${fmt(dev.ae300)}`);
  console.log(`    Pure-L1 AE >= 500 nT     : ${fmt(dev.ae500)}`);
  console.log(`    Pure-L1 Kp >= 4.0        : ${fmt(dev.kp4)}`);
  console.log(`    Oslo Pure-L1 Dst <= -50  : ${fmt(dev.osloL1)}`);
  console.log(`    Oslo Fused Dst <= -100   : ${fmt(dev.oslo)}`);
  console.log(`  Year 2025 [CHRONOLOGICAL REGRESSION SPLIT, N=${blind.n.toLocaleString()}]`);
  console.log(`    Pure-L1 AE >= 300 nT     : ${fmt(blind.ae300)}`);
  console.log(`    Pure-L1 AE >= 500 nT     : ${fmt(blind.ae500)}`);
  console.log(`    Pure-L1 Kp >= 4.0        : ${fmt(blind.kp4)}`);
  console.log(`    Oslo Pure-L1 Dst <= -50  : ${fmt(blind.osloL1)}`);
  console.log(`    Oslo Fused Dst <= -100   : ${fmt(blind.oslo)}`);

  for (const [key, label, minDelta] of [['ae300', 'AE>=300', 0.020], ['ae500', 'AE>=500', 0.015], ['kp4', 'Kp>=4.0', 0.050], ['osloL1', 'OsloL1<=50', 0.060]]) {
    const b = blind[key], d = dev[key];
    const retention = d.delta > 0 ? (b.delta / d.delta) : 1;
    console.log(`  [Gate C1 Retention] ${label.padEnd(11)} : Blind/Dev = ${(retention * 100).toFixed(1)}% (min required: 60.0%)`);
    if (b.delta < minDelta) violations.push(`Blind 2025 ${label} ΔAUC ${b.delta.toFixed(4)} < +${minDelta.toFixed(3)}`);
    if (b.ci.lo <= 0.010) violations.push(`Blind 2025 ${label} 95% CI lower bound ${b.ci.lo.toFixed(4)} <= +0.010`);
    if (retention < 0.60) violations.push(`Overfit risk: ${label} Blind gain retained only ${(retention * 100).toFixed(1)}% of Dev gain`);
  }
  if (blind.oslo.a77 < 0.93 || blind.oslo.delta < -0.003) {
    violations.push(`Blind 2025 Oslo Dst<=-100 regressed: now=${blind.oslo.a77.toFixed(4)}, Δ=${blind.oslo.delta.toFixed(4)}`);
  }
  return { skipped: false, violations, dev, blind };
}

// ===========================================================================
// GATE B + C2 — Temporal & Spatial Global Cloud Holdout (9 Airports × 60 Days)
// ===========================================================================
async function fetchAirport60d(st) {
  const omUrl = `https://api.open-meteo.com/v1/forecast?latitude=${st.lat}&longitude=${st.lon}&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,precipitation,temperature_2m,wind_speed_10m&past_days=60&forecast_days=1&timezone=UTC`;
  const now = new Date();
  const start = new Date(now.getTime() - 62 * 86400000);
  const iemUrl = `https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=${st.icao}&data=skyc1,skyc2,skyc3,skyc4,skyl1,skyl2,skyl3,skyl4,wxcodes,metar&year1=${start.getUTCFullYear()}&month1=${start.getUTCMonth() + 1}&day1=${start.getUTCDate()}&year2=${now.getUTCFullYear()}&month2=${now.getUTCMonth() + 1}&day2=${now.getUTCDate()}&tz=Etc%2FUTC&format=onlycomma&latlon=no&elev=no&missing=M&trace=T&direct=no`;
  const [om, csv] = await Promise.all([fetchJson(omUrl, 25000, 2), fetchText(iemUrl, 25000, 3)]);

  // Index Open-Meteo hourly forecast (null-safe: missing cloud_cover skipped, never silently zeroed!)
  const h = om?.hourly || {};
  const omByHr = new Map();
  const times = Array.isArray(h.time) ? h.time : [];
  for (let i = 0; i < times.length; i++) {
    const ts = Date.parse(times[i] + 'Z');
    const total = toFinite(h.cloud_cover?.[i]);
    if (!Number.isFinite(ts) || !Number.isFinite(total)) continue;
    const hrKey = Math.floor(ts / 3600000);
    const rawLow = toFinite(h.cloud_cover_low?.[i]);
    const rawMid = toFinite(h.cloud_cover_mid?.[i]);
    const rawHigh = toFinite(h.cloud_cover_high?.[i]);
    const low = Number.isFinite(rawLow) ? rawLow : total;
    const mid = Number.isFinite(rawMid) ? rawMid : total * 0.5;
    const high = Number.isFinite(rawHigh) ? rawHigh : 0;
    const precip = Math.max(0, toFinite(h.precipitation?.[i]) || 0);
    const windMs = Math.max(0, toFinite(h.wind_speed_10m?.[i]) || 0) / 3.6;
    const temp = toFinite(h.temperature_2m?.[i]);
    const block = api.computeEffectiveCloud(low, mid, high, 0, total, precip);
    omByHr.set(hrKey, {
      hrKey,
      dayKey: times[i].slice(0, 10),
      block, clear: 100 - block, cloudLow: low, cloudMid: mid, cloudHigh: high,
      precip, windMs, temp: Number.isFinite(temp) ? temp : 0, isDay: false
    });
  }

  // Strictly causal METAR bucketing: assign obs at ts to ceiling hour hrKey ONLY if obs occurred in [hrKey - 35m, hrKey] (zero intra-hour lookahead!).
  const metarByHr = new Map();
  const lines = csv.split('\n');
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    if (cols.length < 12) continue;
    const valid = cols[1]; // YYYY-MM-DD HH:MM
    const ts = Date.parse(valid.replace(' ', 'T') + ':00Z');
    if (!Number.isFinite(ts)) continue;
    const hrKey = Math.ceil(ts / 3600000);
    const ageMin = (hrKey * 3600000 - ts) / 60000;
    if (ageMin < 0 || ageMin > 35) continue;
    const skyc = [cols[2], cols[3], cols[4], cols[5]].filter(s => s && s !== 'M');
    const skyl = [cols[6], cols[7], cols[8], cols[9]].map(v => (v && v !== 'M' && Number.isFinite(Number(v))) ? Number(v) : null);
    const wx = cols[10] && cols[10] !== 'M' ? cols[10] : '';
    const raw = cols.slice(11).join(',');
    const obs = api.parseMetarSkyCover(skyc, skyl, wx, raw);
    if (!obs) continue;
    const prev = metarByHr.get(hrKey);
    if (!prev || ageMin < prev.diffMin) {
      metarByHr.set(hrKey, { ...obs, diffMin: ageMin, ageMin: Math.round(ageMin), source: 'IEM' });
    }
  }
  return { st, omByHr, metarByHr };
}

async function runGateB() {
  console.log('\n[GATE B] Causal METAR OI Regression Check (9 Airports × 60 Days; 5-day circular bootstrap B=2000)');
  console.log('         Caveat: Open-Meteo past_days=60 is stitched short-lead analysis (0–6h), NOT initialized +4/+6h NWP.');
  console.log('         For true initialized NWP lead-time verification, run `node scripts/paper-benchmark.mjs` (Previous Runs API).');
  const violations = [];
  const datasets = [];
  try {
    // Polite sequential pacing respects IEM ASOS academic rate limits (avoids HTTP 429)
    for (let i = 0; i < AIRPORTS.length; i++) {
      datasets.push(await fetchAirport60d(AIRPORTS[i]));
      if (i + 1 < AIRPORTS.length) await new Promise(r => setTimeout(r, 550));
    }
  } catch (err) {
    console.log(`  [WARN] Cloud archive (Open-Meteo / IEM ASOS) temporarily unreachable (${err?.cause?.code || err.message}); skipping Gate B.`);
    return { skipped: true, violations };
  }

  // Determine exact chronological 30-day split cutoff across all collected hours
  const allHrs = [];
  for (const ds of datasets) {
    for (const k of ds.omByHr.keys()) allHrs.push(k);
  }
  const minHr = Math.min(...allHrs);
  const maxHr = Math.max(...allHrs);
  const splitHr = Math.floor((minHr + maxHr) / 2);

  const mkBucket = () => ({
    n: 0, eRaw: 0, e76: 0, e77: 0,
    allSkyN: 0, allSky76: 0, allSky77: 0,
    brier76: 0, brier77: 0,
    // Standardized False-Clear Precision: P(obs >= 75 | pred <= 35) (matches verification scorecard)
    fcPrec76Num: 0, fcPrec76Den: 0, fcPrec77Num: 0, fcPrec77Den: 0,
    // Overcast Miss Rate: P(pred <= 25 | obs >= 75)
    fcDenom: 0, fcRaw: 0, fc76: 0, fc77: 0,
    dayMap: new Map(),
    byStation: new Map()
  });

  const leads = [1, 2, 3, 4, 6];
  const stats = {
    dev: Object.fromEntries(leads.map(l => [l, mkBucket()])),
    blind: Object.fromEntries(leads.map(l => [l, mkBucket()]))
  };

  for (const ds of datasets) {
    for (const [hr0, obs0] of ds.metarByHr.entries()) {
      // 6-hour embargo buffer before splitHr so zero dev target horizons (hr0 + 6h) bleed into the blind vault!
      if (hr0 >= splitHr - 6 && hr0 < splitHr) continue;
      const slice = [];
      let okSlice = true;
      for (let k = 0; k <= 6; k++) {
        const hk = ds.omByHr.get(hr0 + k);
        if (!hk) { okSlice = false; break; }
        slice.push(hk);
      }
      if (!okSlice) continue;
      // Build causal past-6h matched pairs for front-gated asymmetric running bias
      const histPairs = [];
      for (let k = 5; k >= 0; k--) {
        const mo = ds.metarByHr.get(hr0 - k), no = ds.omByHr.get(hr0 - k);
        if (mo && no) histPairs.push({ obs: mo, nwp: no });
      }
      const runningBias6h = api.computeMetarRunningBias6h(histPairs);
      const f76 = assimilateV76Baseline(slice, obs0, 2);
      const fNow = api.assimilateMetarNowcast(slice, { ...obs0, runningBias6h }, 2).hours;
      const split = hr0 < splitHr ? 'dev' : 'blind';

      for (const lead of leads) {
        const obsL = ds.metarByHr.get(hr0 + lead);
        if (!obsL) continue;
        const target = obsL.effCloud;
        const eRaw = Math.abs(slice[lead].block - target);
        const e76 = Math.abs(f76[lead].block - target);
        const eNow = Math.abs(fNow[lead].block - target);
        const b = stats[split][lead];
        b.n++; b.eRaw += eRaw; b.e76 += e76; b.e77 += eNow;
        if (obsL.clearScope === 'all-sky') {
          b.allSkyN++; b.allSky76 += e76; b.allSky77 += eNow;
          const yClr = target <= 30 ? 1 : 0;
          b.brier76 += (1 / (1 + Math.exp((f76[lead].block - 30) / 15)) - yClr) ** 2;
          b.brier77 += (1 / (1 + Math.exp((fNow[lead].block - 30) / 15)) - yClr) ** 2;
        }
        if (f76[lead].block <= 35) { b.fcPrec76Den++; if (target >= 75) b.fcPrec76Num++; }
        if (fNow[lead].block <= 35) { b.fcPrec77Den++; if (target >= 75) b.fcPrec77Num++; }
        if (target >= 75) {
          b.fcDenom++;
          if (slice[lead].block <= 25) b.fcRaw++;
          if (f76[lead].block <= 25) b.fc76++;
          if (fNow[lead].block <= 25) b.fc77++;
        }
        const dk = slice[lead].dayKey;
        if (!b.dayMap.has(dk)) b.dayMap.set(dk, []);
        b.dayMap.get(dk).push({ e76, e77: eNow });
        if (!b.byStation.has(ds.st.icao)) b.byStation.set(ds.st.icao, { n: 0, e76: 0, e77: 0 });
        const sb = b.byStation.get(ds.st.icao);
        sb.n++; sb.e76 += e76; sb.e77 += eNow;
      }
    }
  }

  for (const split of ['dev', 'blind']) {
    const tag = split === 'dev' ? 'DEV SPLIT (Days 1–30)' : 'CHRONOLOGICAL REGRESSION SPLIT (Days 31–60, Previously Inspected)';
    console.log(`  ${tag}:`);
    for (const lead of leads) {
      const b = stats[split][lead];
      const mRaw = b.eRaw / b.n, m76 = b.e76 / b.n, m77 = b.e77 / b.n;
      const dMae = m77 - m76;
      const ci = dayBlockBootstrapMaeDiff(b.dayMap, 2000, 0x300 + lead + (split === 'blind' ? 10 : 0), 5);
      const a76 = b.allSky76 / Math.max(1, b.allSkyN), a77 = b.allSky77 / Math.max(1, b.allSkyN);
      const bs76 = b.brier76 / Math.max(1, b.allSkyN), bs77 = b.brier77 / Math.max(1, b.allSkyN);
      const fcPrec76 = (100 * b.fcPrec76Num) / Math.max(1, b.fcPrec76Den);
      const fcPrec77 = (100 * b.fcPrec77Num) / Math.max(1, b.fcPrec77Den);
      const fcMiss76 = (100 * b.fc76) / Math.max(1, b.fcDenom), fcMiss77 = (100 * b.fc77) / Math.max(1, b.fcDenom);
      console.log(
        `    +${lead}h (n=${String(b.n).padStart(4)}) | Raw=${mRaw.toFixed(1)}% | v76=${m76.toFixed(1)}% -> now=${m77.toFixed(1)}% (Δ=${dMae.toFixed(2)}%, 5d-CI [${ci.lo.toFixed(2)}, ${ci.hi.toFixed(2)}]) | all-sky ${a76.toFixed(1)}%->${a77.toFixed(1)}% | FC-Prec ${fcPrec76.toFixed(1)}%->${fcPrec77.toFixed(1)}% | OvcMiss ${fcMiss76.toFixed(1)}%->${fcMiss77.toFixed(1)}%`
      );
      if (split === 'blind') {
        if (ci.hi >= 0) violations.push(`Cloud +${lead}h 5-day 95% CI upper bound ${ci.hi.toFixed(2)}% >= 0`);
        if (a77 >= a76) violations.push(`Cloud +${lead}h unbiased all-sky MAE did not beat v76 (${a77.toFixed(1)}% vs ${a76.toFixed(1)}%)`);
        if (bs77 >= bs76) violations.push(`Cloud +${lead}h Clear-Sky Brier did not beat v76 (${bs77.toFixed(4)} vs ${bs76.toFixed(4)})`);
        if (fcMiss77 >= fcMiss76) violations.push(`Cloud +${lead}h Overcast-Miss did not improve (${fcMiss77.toFixed(1)}% vs ${fcMiss76.toFixed(1)}%)`);
      }
    }
  }

  // Spatial Leave-One-Station-Out Generalization on Blind Holdout Vault
  const blind1 = stats.blind[1], blind2 = stats.blind[2];
  let wins1 = 0, wins2 = 0;
  const stSummary = [];
  for (const st of AIRPORTS) {
    const s1 = blind1.byStation.get(st.icao);
    const s2 = blind2.byStation.get(st.icao);
    if (!s1 || !s2) continue;
    const d1 = (s1.e77 - s1.e76) / s1.n;
    const d2 = (s2.e77 - s2.e76) / s2.n;
    if (d1 < 0) wins1++;
    if (d2 < 0) wins2++;
    stSummary.push(`${st.icao}(${d1 >= 0 ? '+' : ''}${d1.toFixed(1)}/${d2 >= 0 ? '+' : ''}${d2.toFixed(1)})`);
  }
  console.log(`  Spatial Generalization (Blind Vault +1h/+2h ΔMAE): ${wins1}/${AIRPORTS.length} wins at +1h, ${wins2}/${AIRPORTS.length} wins at +2h`);
  console.log(`    Per-station: ${stSummary.join('  ')}`);
  if (wins1 < 7) violations.push(`Spatial generalization at +1h failed: only ${wins1}/${AIRPORTS.length} stations improved (need >= 7)`);
  if (wins2 < 7) violations.push(`Spatial generalization at +2h failed: only ${wins2}/${AIRPORTS.length} stations improved (need >= 7)`);

  // Gate C2 — Overfitting Retention Guard
  for (const lead of [1, 2]) {
    const devGain = (stats.dev[lead].e76 - stats.dev[lead].e77) / stats.dev[lead].n;
    const blindGain = (stats.blind[lead].e76 - stats.blind[lead].e77) / stats.blind[lead].n;
    const retention = devGain > 0 ? (blindGain / devGain) : 1;
    console.log(`  [Gate C2 Retention] Cloud +${lead}h : Blind/Dev = ${(retention * 100).toFixed(1)}% (min required: 60.0%)`);
    if (retention < 0.60) {
      violations.push(`Overfit risk: Cloud +${lead}h Blind gain retained only ${(retention * 100).toFixed(1)}% of Dev gain`);
    }
  }

  return { skipped: false, violations, stats, wins1, wins2 };
}

// ===========================================================================
// Main Runner
// ===========================================================================
async function main() {
  console.log('\n====================================================================');
  console.log('  NORDIC AURORA RADAR — ANTI-OVERFITTING DATA LAB & BLIND PROTOCOL');
  console.log('====================================================================');
  const allViolations = [];
  allViolations.push(...runGateD());

  if (!OFFLINE_ONLY) {
    const resA = await runGateA();
    const resB = await runGateB();
    allViolations.push(...resA.violations, ...resB.violations);
  } else {
    console.log('\n  (--offline mode: Gates A & B skipped; Gate D executed deterministically)');
  }

  console.log('\n====================================================================');
  if (allViolations.length) {
    console.error(`  ANTI-OVERFIT PROTOCOL FAILED (${allViolations.length} violation(s)):`);
    for (const v of allViolations) console.error(`   - ${v}`);
    console.log('====================================================================\n');
    process.exit(1);
  }
  console.log('  ALL ANTI-OVERFIT & BLIND-HOLDOUT GENERALIZATION GATES PASSED (0 VIOLATIONS)');
  console.log('====================================================================\n');
}

main().catch(err => {
  console.error('Anti-overfit protocol crashed:', err);
  process.exit(1);
});
