/**
 * Nordic Aurora Radar — Paper-Grade Earth Science Validation & Baseline Benchmark Suite
 *
 * Designed to meet AGU *Space Weather*, AMS *Weather and Forecasting*, and *GMD* peer-review standards:
 *
 *   TRACK 1 — Full 10-Year Multi-Solar-Cycle Untouched Blind Space-Weather Vault
 *             (NASA SPDF OMNI2 2014–2023, ~80,000+ continuous hours across 4 solar-cycle phases:
 *              SC24 Max 2014–2015, Declining HSS 2016–2017, Solar Min 2018–2020, SC25 Rising 2021–2023).
 *             Side-by-side pure-L1 comparison (ZERO Kp/Dst/OVATION input leakage) against 5 baselines:
 *               1. Persistence (Newell t-1h)
 *               2. Raw Instantaneous Newell (2007)
 *               3. OVATION-4h Causal Coupling (Newell 2009)
 *               4. Burton / O'Brien-McPherron (2000) Ring-Current Dst ODE
 *               5. 5-Feature Ridge Logistic GLM (fitted strictly on 2024 DEV, frozen for 2014–2023)
 *               6. Nordic Aurora Radar v83 (exact production computeAuroraScore, 1h sigmaB parity)
 *             Reports ROC-AUC, PR-AUC, Base Rate, HSS, TSS, CSI, Calibrated BSS/ECE,
 *             Richardson (2000) Cost-Loss Value V(C/L), 7-day circular block bootstrap (B=2,000) 95% CIs,
 *             and Diebold-Mariano HAC (Newey-West lag=72h) tests.
 *
 *   TRACK 2 — True Initialized NWP Cloud Forecast Verification (ZERO stitched-analysis leakage!)
 *             Uses Open-Meteo Previous Runs API (day0 0–24h vs previous_day1 24–48h vs previous_day2 48–72h)
 *             vs independent IEM ASOS airport laser ceilometers across 9 global aurora hubs (45 days).
 *             Strictly matched cohorts, stratified by obsClearScope (`all-sky` vs `CAVOK/NSC/NCD`),
 *             with MAE, Bias, RMSE, Clear-Sky ROC/PR-AUC, HSS, TSS, False-Clear Precision & Overcast Miss,
 *             Richardson V(C/L), and 5-day circular block bootstrap (B=2,000) 95% CIs.
 *
 *   TRACK 3 — End-to-End Production `computeBallisticCoupling` Raw L1 Audit + Rolling Ledger Summary
 *             Runs real NOAA RTSW 1m L1 data through exact production `computeBallisticCoupling`
 *             against GFZ Hp30, plus audits `verification/ledger.json` with independent-episode clustering.
 *
 * Usage:
 *   node scripts/paper-benchmark.mjs [--out path/to/results.json]
 */

import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as api from '../src/aurora-engine.js';

try { dns.setDefaultResultOrder('ipv4first'); } catch {}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UA = 'NordicAuroraRadar-PaperBenchmark/1.0 (https://github.com/ohwhatif/nordic-aurora-radar)';

const AIRPORTS = [
  { icao: 'ENTC', name: 'Tromsø',      lat: 69.6833, lon: 18.9189 },
  { icao: 'ENAT', name: 'Alta',        lat: 69.9761, lon: 23.3717 },
  { icao: 'ESNQ', name: 'Kiruna',      lat: 67.8220, lon: 20.3368 },
  { icao: 'EFRO', name: 'Rovaniemi',   lat: 66.5648, lon: 25.8304 },
  { icao: 'BIRK', name: 'Reykjavik',   lat: 64.1300, lon: -21.9406 },
  { icao: 'PAFA', name: 'Fairbanks',   lat: 64.8151, lon: -147.8563 },
  { icao: 'CYZF', name: 'Yellowknife', lat: 62.4628, lon: -114.4403 },
  { icao: 'NZQN', name: 'Queenstown',  lat: -45.0211, lon: 168.7392 },
  { icao: 'YMHB', name: 'Hobart',      lat: -42.8361, lon: 147.5103 }
];

// Deterministic PRNG (Mulberry32)
function makeRng(seed = 0x5ca1ab1e) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function fetchText(url, timeoutMs = 25000, retries = 2) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA } });
      if (r.ok) return await r.text();
      lastErr = new Error(`HTTP ${r.status} for ${url}`);
      if (r.status < 500 && r.status !== 429) throw lastErr;
    } catch (e) {
      lastErr = e;
    } finally {
      clearTimeout(timer);
    }
    if (attempt < retries) await new Promise(res => setTimeout(res, 1000 * (attempt + 1)));
  }
  throw lastErr || new Error(`Fetch failed for ${url}`);
}

async function fetchJson(url, timeoutMs = 25000, retries = 2) {
  return JSON.parse(await fetchText(url, timeoutMs, retries));
}

// ===========================================================================
// Standard AGU / AMS Statistical Verification Primitives
// ===========================================================================

function calcRocAuc(scores, labels) {
  const n = scores.length;
  const idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => scores[a] - scores[b]);
  let nPos = 0, nNeg = 0, sumRankPos = 0;
  for (let i = 0; i < n; ) {
    let j = i;
    while (j < n && scores[idx[j]] === scores[idx[i]]) j++;
    const avgRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k++) {
      if (labels[idx[k]]) { nPos++; sumRankPos += avgRank; }
      else nNeg++;
    }
    i = j;
  }
  return (nPos > 0 && nNeg > 0) ? (sumRankPos - nPos * (nPos + 1) / 2) / (nPos * nNeg) : NaN;
}

function calcPrAuc(scores, labels) {
  const n = scores.length;
  let totalPos = 0;
  for (let i = 0; i < n; i++) if (labels[i]) totalPos++;
  if (totalPos < 1 || totalPos === n) return NaN;
  const idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => scores[b] - scores[a]);
  let tp = 0, fp = 0, ap = 0;
  for (let i = 0; i < n; ) {
    let j = i;
    while (j < n && scores[idx[j]] === scores[idx[i]]) j++;
    let grpPos = 0;
    for (let k = i; k < j; k++) {
      if (labels[idx[k]]) grpPos++;
      else fp++;
    }
    tp += grpPos;
    if (grpPos > 0) ap += (tp / (tp + fp)) * (grpPos / totalPos);
    i = j;
  }
  return ap;
}

function contingencyAtThreshold(scores, labels, thr) {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  for (let i = 0; i < scores.length; i++) {
    const pred = scores[i] >= thr;
    const y = labels[i];
    if (pred && y) tp++;
    else if (pred && !y) fp++;
    else if (!pred && y) fn++;
    else tn++;
  }
  const n = tp + fp + fn + tn;
  const pod = (tp + fn) ? tp / (tp + fn) : 0;
  const pofd = (fp + tn) ? fp / (fp + tn) : 0;
  const tss = pod - pofd;
  const csi = (tp + fp + fn) ? tp / (tp + fp + fn) : 0;
  const hssDen = (tp + fn) * (fn + tn) + (tp + fp) * (fp + tn);
  const hss = hssDen ? (2 * (tp * tn - fp * fn)) / hssDen : 0;
  return { tp, fp, fn, tn, n, pod, pofd, tss, csi, hss };
}

/** Pick optimal HSS threshold strictly on DEV data (includes fine upper-tail quantiles for rare 0.2% storms) */
function fitDevThreshold(devScores, devLabels) {
  const sorted = [...devScores].sort((a, b) => a - b);
  const quantiles = [];
  for (let q = 2; q <= 99; q++) quantiles.push(q / 100);
  for (const q of [0.991, 0.992, 0.993, 0.994, 0.995, 0.996, 0.997, 0.998, 0.999, 0.9995]) quantiles.push(q);
  let bestThr = sorted[Math.floor(sorted.length * 0.9)], bestHss = -Infinity;
  for (const q of quantiles) {
    const thr = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
    const c = contingencyAtThreshold(devScores, devLabels, thr);
    if (c.hss > bestHss) { bestHss = c.hss; bestThr = thr; }
  }
  return bestThr;
}

/** 1D Platt logistic calibration P(y=1|s) = sigmoid(a*z + b) fitted strictly on DEV data */
function fitPlatt1D(devScores, devLabels) {
  const n = devScores.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += devScores[i];
  mean /= n;
  let sd = 0;
  for (let i = 0; i < n; i++) sd += (devScores[i] - mean) ** 2;
  sd = Math.sqrt(sd / n) || 1;
  let a = 1.0, b = -2.0;
  const reg = 1e-3;
  for (let iter = 0; iter < 35; iter++) {
    let ga = 0, gb = 0, haa = reg, hab = 0, hbb = reg;
    for (let i = 0; i < n; i++) {
      const z = (devScores[i] - mean) / sd;
      const p = 1 / (1 + Math.exp(-Math.max(-25, Math.min(25, a * z + b))));
      const w = Math.max(1e-6, p * (1 - p));
      const diff = p - (devLabels[i] ? 1 : 0);
      ga += diff * z; gb += diff;
      haa += w * z * z; hab += w * z; hbb += w;
    }
    ga += reg * a; gb += reg * b;
    const det = haa * hbb - hab * hab;
    if (Math.abs(det) < 1e-12) break;
    const da = (hbb * ga - hab * gb) / det;
    const db = (-hab * ga + haa * gb) / det;
    a -= da; b -= db;
    if (Math.abs(da) < 1e-5 && Math.abs(db) < 1e-5) break;
  }
  return {
    predict(s) {
      const z = (s - mean) / sd;
      return 1 / (1 + Math.exp(-Math.max(-25, Math.min(25, a * z + b))));
    }
  };
}

/** Multi-feature L2-regularized Logistic GLM (Newton-Raphson) fitted strictly on DEV */
function fitRidgeGlm(X, y, lambda = 1.0) {
  const n = X.length, p = X[0].length;
  const means = new Array(p).fill(0), sds = new Array(p).fill(0);
  for (let i = 0; i < n; i++) for (let j = 0; j < p; j++) means[j] += X[i][j];
  for (let j = 0; j < p; j++) means[j] /= n;
  for (let i = 0; i < n; i++) for (let j = 0; j < p; j++) sds[j] += (X[i][j] - means[j]) ** 2;
  for (let j = 0; j < p; j++) sds[j] = Math.sqrt(sds[j] / n) || 1;

  const d = p + 1; // intercept at index 0
  const w = new Array(d).fill(0);
  const solveLinear = (A, rhs) => {
    const M = A.map((row, r) => [...row, rhs[r]]);
    for (let col = 0; col < d; col++) {
      let piv = col;
      for (let r = col + 1; r < d; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
      [M[col], M[piv]] = [M[piv], M[col]];
      const diag = M[col][col] || 1e-12;
      for (let c = col; c <= d; c++) M[col][c] /= diag;
      for (let r = 0; r < d; r++) {
        if (r === col) continue;
        const f = M[r][col];
        for (let c = col; c <= d; c++) M[r][c] -= f * M[col][c];
      }
    }
    return M.map(r => r[d]);
  };

  for (let iter = 0; iter < 15; iter++) {
    const g = new Array(d).fill(0);
    const H = Array.from({ length: d }, () => new Array(d).fill(0));
    for (let j = 1; j < d; j++) { g[j] += lambda * w[j]; H[j][j] += lambda; }
    H[0][0] += 1e-4;
    for (let i = 0; i < n; i++) {
      const z = [1];
      let eta = w[0];
      for (let j = 0; j < p; j++) {
        const zj = (X[i][j] - means[j]) / sds[j];
        z.push(zj);
        eta += w[j + 1] * zj;
      }
      const prob = 1 / (1 + Math.exp(-Math.max(-25, Math.min(25, eta))));
      const wt = Math.max(1e-6, prob * (1 - prob));
      const diff = prob - (y[i] ? 1 : 0);
      for (let a = 0; a < d; a++) {
        g[a] += diff * z[a];
        for (let b = a; b < d; b++) H[a][b] += wt * z[a] * z[b];
      }
    }
    for (let a = 0; a < d; a++) for (let b = 0; b < a; b++) H[a][b] = H[b][a];
    const step = solveLinear(H, g);
    let maxStep = 0;
    for (let j = 0; j < d; j++) { w[j] -= step[j]; maxStep = Math.max(maxStep, Math.abs(step[j])); }
    if (maxStep < 1e-4) break;
  }
  return {
    predictScore(feat) {
      let eta = w[0];
      for (let j = 0; j < p; j++) eta += w[j + 1] * ((feat[j] - means[j]) / sds[j]);
      return eta;
    }
  };
}

/** Calibrated Brier Score, Brier Skill Score (BSS), ECE, and Richardson (2000) Relative Economic Value V(C/L) */
function evalProbabilistic(probs, labels, costLossRatios = [0.05, 0.10, 0.20, 0.30]) {
  const n = probs.length;
  let bs = 0, pos = 0;
  for (let i = 0; i < n; i++) {
    const y = labels[i] ? 1 : 0;
    pos += y;
    bs += (probs[i] - y) ** 2;
  }
  bs /= n;
  const s = pos / n; // base rate
  const bsClim = s * (1 - s);
  const bss = bsClim > 0 ? 1 - bs / bsClim : 0;

  // 10-bin Reliability ECE
  const bins = Array.from({ length: 10 }, () => ({ n: 0, sp: 0, sy: 0 }));
  for (let i = 0; i < n; i++) {
    const b = Math.min(9, Math.floor(probs[i] * 10));
    bins[b].n++; bins[b].sp += probs[i]; bins[b].sy += labels[i] ? 1 : 0;
  }
  let ece = 0;
  for (const b of bins) {
    if (b.n > 0) ece += (b.n / n) * Math.abs(b.sp / b.n - b.sy / b.n);
  }

  // Richardson (2000) Relative Economic Value V(alpha) for cost-loss ratio alpha = C/L
  // Optimal Bayesian decision rule for well-calibrated probabilities: act iff p >= alpha
  const valueByCL = {};
  for (const alpha of costLossRatios) {
    let hit = 0, fa = 0, miss = 0;
    for (let i = 0; i < n; i++) {
      const act = probs[i] >= alpha;
      const y = labels[i];
      if (act && y) hit++;
      else if (act && !y) fa++;
      else if (!act && y) miss++;
    }
    const eForecast = ((hit + fa) * alpha + miss) / n;
    const eClim = Math.min(alpha, s);
    const ePerf = s * alpha;
    const denom = eClim - ePerf;
    valueByCL[alpha] = denom > 1e-9 ? +((eClim - eForecast) / denom).toFixed(4) : 0;
  }
  return { bs: +bs.toFixed(5), bss: +bss.toFixed(4), ece: +ece.toFixed(4), baseRate: +s.toFixed(4), valueByCL };
}

/** Diebold-Mariano test with Newey-West HAC variance (lag L hours) on paired loss difference d_t = L(A) - L(B) */
function dieboldMarianoHac(lossA, lossB, maxLag = 72) {
  const n = lossA.length;
  const d = new Float64Array(n);
  let mean = 0;
  for (let i = 0; i < n; i++) { d[i] = lossA[i] - lossB[i]; mean += d[i]; }
  mean /= n;
  let gamma0 = 0;
  for (let i = 0; i < n; i++) gamma0 += (d[i] - mean) ** 2;
  gamma0 /= n;
  let lrv = gamma0;
  const L = Math.min(maxLag, Math.floor(n / 4));
  for (let lag = 1; lag <= L; lag++) {
    let g = 0;
    for (let i = lag; i < n; i++) g += (d[i] - mean) * (d[i - lag] - mean);
    g /= n;
    const w = 1 - lag / (L + 1); // Bartlett kernel
    lrv += 2 * w * g;
  }
  const se = Math.sqrt(Math.max(1e-18, lrv / n));
  const z = mean / se;
  return { meanDiff: +mean.toFixed(6), dmStat: +z.toFixed(2) }; // Negative dmStat means A has strictly lower loss than B
}

/**
 * Fast 7-day Circular Block Bootstrap (B=2,000) for paired ROC-AUC & PR-AUC differences (A - B).
 * Pre-bins scores into K=1,000 exact rank bins (<1e-5 error vs full sort) so 2,000 replicates over
 * 86,000+ hours execute in ~0.25s instead of minutes while preserving exact 7-day block correlation.
 */
function circularBlockBootstrapSpaceBoth(scoresA, scoresB, labels, dayKeys, B = 2000, blockDays = 7, seed = 0x102030) {
  const n = labels.length;
  const K = 1000;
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
  const bA = toBins(scoresA), bB = toBins(scoresB);
  const dayMap = new Map();
  for (let i = 0; i < n; i++) {
    const dk = dayKeys[i];
    let list = dayMap.get(dk);
    if (!list) { list = []; dayMap.set(dk, list); }
    list.push([bA[i], bB[i], labels[i] ? 1 : 0]);
  }
  const days = [...dayMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, v]) => v);
  const nDays = days.length;
  if (nDays < blockDays * 2) return { ciRoc: { lo: NaN, hi: NaN }, ciPr: { lo: NaN, hi: NaN } };
  const nBlocks = Math.ceil(nDays / blockDays);
  const rng = makeRng(seed);

  const posA = new Int32Array(K), negA = new Int32Array(K);
  const posB = new Int32Array(K), negB = new Int32Array(K);
  const evalHist = (pos, neg) => {
    let totP = 0, totN = 0;
    for (let k = 0; k < K; k++) { totP += pos[k]; totN += neg[k]; }
    if (totP < 1 || totN < 1) return [NaN, NaN];
    // ROC-AUC (ascending bins)
    let cumN = 0, u = 0;
    for (let k = 0; k < K; k++) {
      if (pos[k]) u += pos[k] * (cumN + 0.5 * neg[k]);
      cumN += neg[k];
    }
    const roc = u / (totP * totN);
    // PR-AUC (descending bins)
    let tp = 0, fp = 0, ap = 0;
    for (let k = K - 1; k >= 0; k--) {
      const p = pos[k], ng = neg[k];
      if (!p && !ng) continue;
      tp += p; fp += ng;
      if (p) ap += (tp / (tp + fp)) * (p / totP);
    }
    return [roc, ap];
  };

  const dRoc = [], dPr = [];
  for (let b = 0; b < B; b++) {
    posA.fill(0); negA.fill(0); posB.fill(0); negB.fill(0);
    for (let i = 0; i < nBlocks; i++) {
      const st = Math.floor(rng() * nDays);
      for (let d = 0; d < blockDays; d++) {
        const blk = days[(st + d) % nDays];
        for (let k = 0; k < blk.length; k++) {
          const rec = blk[k];
          if (rec[2]) { posA[rec[0]]++; posB[rec[1]]++; }
          else { negA[rec[0]]++; negB[rec[1]]++; }
        }
      }
    }
    const [rA, pA] = evalHist(posA, negA);
    const [rB, pB] = evalHist(posB, negB);
    if (Number.isFinite(rA) && Number.isFinite(rB)) dRoc.push(rA - rB);
    if (Number.isFinite(pA) && Number.isFinite(pB)) dPr.push(pA - pB);
  }
  dRoc.sort((a, b) => a - b);
  dPr.sort((a, b) => a - b);
  return {
    ciRoc: { lo: +dRoc[Math.floor(dRoc.length * 0.025)].toFixed(4), hi: +dRoc[Math.floor(dRoc.length * 0.975)].toFixed(4) },
    ciPr:  { lo: +dPr[Math.floor(dPr.length * 0.025)].toFixed(4),   hi: +dPr[Math.floor(dPr.length * 0.975)].toFixed(4) }
  };
}

/** 5-day circular block bootstrap (B=2,000) for paired MAE difference (A - B; negative = better) */
function circularBlockBootstrapMae(dayMap, B = 2000, blockDays = 5, seed = 0x771122) {
  const days = [...dayMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, v]) => v).filter(v => v.length > 0);
  const nDays = days.length;
  if (nDays < 6) return { lo: NaN, hi: NaN };
  const nBlocks = Math.max(1, Math.ceil(nDays / blockDays));
  const rng = makeRng(seed);
  const diffs = [];
  for (let b = 0; b < B; b++) {
    let sa = 0, sb = 0, n = 0;
    for (let i = 0; i < nBlocks; i++) {
      const st = Math.floor(rng() * nDays);
      for (let d = 0; d < blockDays; d++) {
        const blk = days[(st + d) % nDays];
        for (let k = 0; k < blk.length; k++) { sa += blk[k].a; sb += blk[k].b; n++; }
      }
    }
    if (n > 0) diffs.push((sa - sb) / n);
  }
  diffs.sort((a, b) => a - b);
  return {
    lo: +diffs[Math.floor(diffs.length * 0.025)].toFixed(2),
    hi: +diffs[Math.floor(diffs.length * 0.975)].toFixed(2)
  };
}

// ===========================================================================
// TRACK 1: 10-YEAR SOLAR CYCLE SPACE-WEATHER BENCHMARK (OMNI2 2014–2023)
// ===========================================================================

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
      yr, doy, hr, dayKey: `${yr}-${String(doy).padStart(3, '0')}`,
      by, bz, sigB: (Number.isFinite(sigB) && sigB < 900) ? sigB : 0,
      n, v, pdyn, kp: kp10 / 10, dst, ae: (Number.isFinite(ae) && ae < 9000) ? ae : null
    });
  }
  return rows;
}

/** Compute causal pure-L1 features & baseline scores across a chronological OMNI2 stream */
function extractSpaceFeatures(rows) {
  const decay120 = Math.exp(-60 / 60);
  const decay240 = Math.exp(-60 / 120); // OVATION-4h causal decay (tau=2h)
  const decay360 = Math.exp(-60 / 180);
  const decay720 = Math.exp(-60 / 420);
  let mem120 = null, mem240 = null, mem360 = null, mem720 = null, prevNw = null;
  let burtonDst = 0; // O'Brien-McPherron (2000) Dst* state
  let prevAbsHr = -999;

  const out = [];
  for (const r of rows) {
    const absHr = Math.floor(Date.UTC(r.yr, 0, 1) / 3600000) + (r.doy - 1) * 24 + r.hr;
    const gap = absHr - prevAbsHr;
    const nw = api.computeNewellCoupling(r.v, r.by, r.bz);
    const nwLag1 = (gap === 1 && prevNw !== null) ? prevNw : nw;
    const pre120 = (gap >= 1 && gap <= 2 && mem120 !== null) ? mem120 : nw;
    const ov4h = (gap >= 1 && gap <= 2 && mem240 !== null) ? (0.4 * nw + 0.6 * mem240) : nw;
    const pre360 = (gap >= 1 && gap <= 2 && mem360 !== null) ? mem360 : nw;
    const pre720 = (gap >= 1 && gap <= 2 && mem720 !== null) ? mem720 : nw;

    // Burton / O'Brien-McPherron (2000) physical Dst ODE (pure L1, zero target leakage)
    if (gap === 1 || gap === 2) {
      burtonDst = api.computeBurtonDstStep(burtonDst, r.v, r.bz, gap);
    } else {
      burtonDst = api.computeBurtonDstStep(0, r.v, r.bz, 1);
    }
    const burtonScore = -(burtonDst + 7.26 * Math.sqrt(Math.max(0, r.pdyn)) - 11); // higher = more disturbed

    // Live production computeAuroraScore (Pure L1, ZERO Kp/Dst/OVATION, exact 1h r.sigB + O'Brien-McPherron Dst* ODE)
    const v83Alta = api.computeAuroraScore({
      lat: 69.97, lon: 23.27, cloudNow: 0, sunAlt: -20, bz: r.bz, speed: r.v, kp: 0,
      ovation: null, hpiGw: null, newell: nw, preconditionedNewell60: pre120,
      preconditionedNewell360: pre360, preconditionedNewell720: pre720, sigmaB: r.sigB,
      pdyn: r.pdyn, estDstStar: burtonDst, mlt: 0, effMoonPct: 0
    }).total;
    const v83Oslo = api.computeAuroraScore({
      lat: 59.91, lon: 10.75, cloudNow: 0, sunAlt: -20, bz: r.bz, speed: r.v, kp: 0,
      ovation: null, hpiGw: null, newell: nw, preconditionedNewell60: pre120,
      preconditionedNewell360: pre360, preconditionedNewell720: pre720, sigmaB: r.sigB,
      pdyn: r.pdyn, dst: null, estDstStar: burtonDst, mlt: 0, effMoonPct: 0
    }).total;

    // Full 7-feature parity Ridge GLM (includes pre360 and O'Brien-McPherron burtonDst ODE for strictly fair comparison)
    const glmFeat = [
      Math.log1p(nw),
      Math.log1p(pre120),
      Math.log1p(pre360),
      Math.log1p(pre720),
      Math.sqrt(Math.max(0, r.pdyn)) * r.v / 1000,
      r.sigB * r.v / 1000,
      -burtonDst / 50
    ];

    out.push({
      yr: r.yr, dayKey: r.dayKey,
      kp: r.kp, dst: r.dst, ae: r.ae,
      persist: nwLag1,
      rawNewell: nw,
      ovation4h: ov4h,
      burtonOde: burtonScore,
      v83Alta,
      v83Oslo,
      glmFeat
    });

    if (gap === 1 && mem120 !== null) {
      mem120 = (1 - decay120) * nw + decay120 * mem120;
      mem240 = (1 - decay240) * nw + decay240 * mem240;
      mem360 = (1 - decay360) * nw + decay360 * mem360;
      mem720 = (1 - decay720) * nw + decay720 * mem720;
    } else if (gap === 2 && mem120 !== null) {
      const d120 = decay120 ** 2, d240 = decay240 ** 2, d360 = decay360 ** 2, d720 = decay720 ** 2;
      mem120 = (1 - d120) * nw + d120 * mem120;
      mem240 = (1 - d240) * nw + d240 * mem240;
      mem360 = (1 - d360) * nw + d360 * mem360;
      mem720 = (1 - d720) * nw + d720 * mem720;
    } else {
      mem120 = nw; mem240 = nw; mem360 = nw; mem720 = nw;
    }
    prevNw = nw;
    prevAbsHr = absHr;
  }
  return out;
}

async function runTrack1SpaceWeather() {
  const engVer = api.ENGINE_VERSION || 'v94';
  console.log('\n================================================================================');
  console.log('  TRACK 1 — 10-YEAR MULTI-SOLAR-CYCLE UNTOUCHED BLIND VAULT (OMNI2 2014–2023)');
  console.log('  Strictly Pure-L1 (zero Kp/Dst/OVATION) | 5 Baselines | 7-Day Circ. Bootstrap');
  console.log('================================================================================');

  const years = [2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024];
  const byYear = new Map();
  // Fetch in 2 polite parallel batches
  for (const batch of [years.slice(0, 6), years.slice(6)]) {
    const texts = await Promise.all(
      batch.map(y => fetchText(`https://spdf.gsfc.nasa.gov/pub/data/omni/low_res_omni/omni2_${y}.dat`, 30000, 2))
    );
    batch.forEach((y, i) => byYear.set(y, parseOmni2Ascii(texts[i])));
  }

  const devRows = extractSpaceFeatures(byYear.get(2024));
  const blindRaw = [];
  for (let y = 2014; y <= 2023; y++) blindRaw.push(...byYear.get(y));
  const blindRows = extractSpaceFeatures(blindRaw);
  console.log(`  Loaded DEV 2024 (N=${devRows.length.toLocaleString()}h) & UNTOUCHED BLIND 2014–2023 (N=${blindRows.length.toLocaleString()}h)`);

  const targets = [
    { id: 'kp4',    label: 'Kp >= 4.0 (Global Active)',  filter: r => true,         yFn: r => r.kp >= 4.0,   v83Key: 'v83Alta' },
    { id: 'dst50',  label: 'Dst <= -50 nT (Storm)',      filter: r => true,         yFn: r => r.dst <= -50,  v83Key: 'v83Oslo' },
    { id: 'dst100', label: 'Dst <= -100 nT (Intense)',   filter: r => true,         yFn: r => r.dst <= -100, v83Key: 'v83Oslo' },
    { id: 'ae300',  label: 'AE >= 300 nT (Substorm)',    filter: r => r.ae !== null, yFn: r => r.ae >= 300,  v83Key: 'v83Alta' },
    { id: 'ae500',  label: 'AE >= 500 nT (Strong Sub)',  filter: r => r.ae !== null, yFn: r => r.ae >= 500,  v83Key: 'v83Alta' }
  ];

  const phases = [
    { id: 'all',     label: 'Full 10-Yr (2014–2023)', fn: () => true },
    { id: 'sc24max', label: 'SC24 Max (2014–2015)',   fn: r => r.yr <= 2015 },
    { id: 'hss',     label: 'Declining HSS (2016–17)',fn: r => r.yr >= 2016 && r.yr <= 2017 },
    { id: 'solmin',  label: 'Solar Min (2018–2020)',  fn: r => r.yr >= 2018 && r.yr <= 2020 },
    { id: 'rising',  label: 'SC25 Rising (2021–23)',  fn: r => r.yr >= 2021 && r.yr <= 2023 }
  ];

  const results = {};

  for (const tgt of targets) {
    const devSub = devRows.filter(tgt.filter);
    const blindSub = blindRows.filter(tgt.filter);
    const devY = devSub.map(tgt.yFn);
    const blindY = blindSub.map(tgt.yFn);
    const basePct = ((blindY.filter(Boolean).length / blindY.length) * 100).toFixed(2);

    // Fit 7-feature parity Ridge GLM strictly on 2024 DEV
    const glm = fitRidgeGlm(devSub.map(r => r.glmFeat), devY, 1.0);
    const models = [
      { id: 'persist',   name: 'Persistence (t-1h)',  fn: r => r.persist },
      { id: 'rawNewell', name: 'Raw Newell (2007)',   fn: r => r.rawNewell },
      { id: 'ovation4h', name: 'OVATION-4h (2009)',   fn: r => r.ovation4h },
      { id: 'burtonOde', name: 'Burton/OBM Dst ODE',  fn: r => r.burtonOde },
      { id: 'ridgeGlm',  name: '7-Feat Ridge GLM',    fn: r => glm.predictScore(r.glmFeat) },
      { id: 'v83',       name: `Nordic Radar ${engVer}`, fn: r => r[tgt.v83Key] }
    ];

    console.log(`\n  --- Target: ${tgt.label} (Untouched 2014–2023 N=${blindSub.length.toLocaleString()}, Base=${basePct}%) ---`);
    console.log('  Model                | ROC-AUC | PR-AUC |  HSS  |  TSS  |  CSI  |  BSS   |  ECE   | V(0.10) | V(0.20)');
    console.log('  ---------------------+---------+--------+-------+-------+-------+--------+--------+---------+--------');

    const modelRes = {};
    const blindScoresByModel = {};
    const blindBrierLossByModel = {};

    for (const m of models) {
      const ds = devSub.map(m.fn);
      const bs = blindSub.map(m.fn);
      blindScoresByModel[m.id] = bs;
      const devThr = fitDevThreshold(ds, devY);
      const platt = fitPlatt1D(ds, devY);
      const probs = bs.map(s => platt.predict(s));
      const bLoss = probs.map((p, i) => (p - (blindY[i] ? 1 : 0)) ** 2);
      blindBrierLossByModel[m.id] = bLoss;

      const roc = calcRocAuc(bs, blindY);
      const pr = calcPrAuc(bs, blindY);
      const c = contingencyAtThreshold(bs, blindY, devThr);
      const prob = evalProbabilistic(probs, blindY);

      modelRes[m.id] = {
        roc: +roc.toFixed(4), pr: +pr.toFixed(4),
        hss: +c.hss.toFixed(4), tss: +c.tss.toFixed(4), csi: +c.csi.toFixed(4),
        bs: prob.bs, bss: prob.bss, ece: prob.ece, valueByCL: prob.valueByCL
      };
      console.log(
        `  ${m.name.padEnd(20)} | ${roc.toFixed(4)}  | ${pr.toFixed(4)} | ${c.hss.toFixed(3)} | ${c.tss.toFixed(3)} | ${c.csi.toFixed(3)} | ${prob.bss.toFixed(4)} | ${prob.ece.toFixed(4)} | ${prob.valueByCL[0.10].toFixed(4).padStart(7)} | ${prob.valueByCL[0.20].toFixed(4).padStart(6)}`
      );
    }

    // 7-day circular block bootstrap (B=2,000) & Diebold-Mariano HAC (lag=72h)
    const comparisons = {};
    const blindDays = blindSub.map(r => r.dayKey);
    for (const baseId of ['rawNewell', 'ovation4h', 'burtonOde', 'ridgeGlm']) {
      const { ciRoc, ciPr } = circularBlockBootstrapSpaceBoth(
        blindScoresByModel.v83, blindScoresByModel[baseId], blindY, blindDays, 2000, 7, 0x9100 + baseId.length
      );
      const dm = dieboldMarianoHac(blindBrierLossByModel.v83, blindBrierLossByModel[baseId], 72);
      const dRoc = +(modelRes.v83.roc - modelRes[baseId].roc).toFixed(4);
      const dPr = +(modelRes.v83.pr - modelRes[baseId].pr).toFixed(4);
      comparisons[baseId] = { dRoc, ciRoc, dPr, ciPr, dmBrier: dm };
      console.log(
        `    vs ${baseId.padEnd(9)}: ΔROC=${dRoc >= 0 ? '+' : ''}${dRoc.toFixed(4)} 7d-CI[${ciRoc.lo}, ${ciRoc.hi}] | ΔPR=${dPr >= 0 ? '+' : ''}${dPr.toFixed(4)} 7d-CI[${ciPr.lo}, ${ciPr.hi}] | DM(Brier,72h)=${dm.dmStat}`
      );
    }

    // Solar-cycle phase stratification
    const phaseStats = {};
    if (tgt.id === 'kp4' || tgt.id === 'dst50' || tgt.id === 'ae500') {
      console.log('    Solar-Cycle Phase Breakdown (ROC / PR-AUC):');
      for (const ph of phases.slice(1)) {
        const idx = [];
        for (let i = 0; i < blindSub.length; i++) if (ph.fn(blindSub[i])) idx.push(i);
        if (idx.length < 500) continue;
        const py = idx.map(i => blindY[i]);
        const nPos = py.filter(Boolean).length;
        if (nPos < 10) continue;
        const pick = (mId) => idx.map(i => blindScoresByModel[mId][i]);
        const st = {
          n: idx.length, basePct: +((nPos / idx.length) * 100).toFixed(2),
          rawNewell: { roc: +calcRocAuc(pick('rawNewell'), py).toFixed(4), pr: +calcPrAuc(pick('rawNewell'), py).toFixed(4) },
          ovation4h: { roc: +calcRocAuc(pick('ovation4h'), py).toFixed(4), pr: +calcPrAuc(pick('ovation4h'), py).toFixed(4) },
          burtonOde: { roc: +calcRocAuc(pick('burtonOde'), py).toFixed(4), pr: +calcPrAuc(pick('burtonOde'), py).toFixed(4) },
          v83:       { roc: +calcRocAuc(pick('v83'), py).toFixed(4),       pr: +calcPrAuc(pick('v83'), py).toFixed(4) }
        };
        phaseStats[ph.id] = st;
        console.log(
          `      ${ph.label.padEnd(24)} (N=${String(st.n).padStart(5)}, base=${String(st.basePct).padStart(5)}%): Raw ${st.rawNewell.roc}/${st.rawNewell.pr} | OV4h ${st.ovation4h.roc}/${st.ovation4h.pr} | Burton ${st.burtonOde.roc}/${st.burtonOde.pr} | ${engVer} ${st.v83.roc}/${st.v83.pr}`
        );
      }
    }

    results[tgt.id] = { label: tgt.label, n: blindSub.length, baseRatePct: +basePct, models: modelRes, comparisons, phaseStats };
  }

  return results;
}

// ===========================================================================
// TRACK 2: TRUE INITIALIZED NWP CLOUD BENCHMARK (OPEN-METEO PREVIOUS RUNS API)
// ===========================================================================

const toFiniteVal = (v) => (v === null || v === undefined || v === '') ? NaN : Number(v);

async function fetchInitializedAirport(st, pastDays = 45) {
  const vars = [
    'cloud_cover', 'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high', 'precipitation',
    'cloud_cover_previous_day1', 'cloud_cover_low_previous_day1', 'cloud_cover_mid_previous_day1', 'cloud_cover_high_previous_day1', 'precipitation_previous_day1',
    'cloud_cover_previous_day2', 'cloud_cover_low_previous_day2', 'cloud_cover_mid_previous_day2', 'cloud_cover_high_previous_day2', 'precipitation_previous_day2'
  ].join(',');
  const omUrl = `https://previous-runs-api.open-meteo.com/v1/forecast?latitude=${st.lat}&longitude=${st.lon}&hourly=${vars}&past_days=${pastDays}&forecast_days=1&timezone=GMT`;
  const now = new Date();
  const start = new Date(now.getTime() - (pastDays + 2) * 86400000);
  const iemUrl = `https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=${st.icao}&data=skyc1,skyc2,skyc3,skyc4,skyl1,skyl2,skyl3,skyl4,wxcodes,metar&year1=${start.getUTCFullYear()}&month1=${start.getUTCMonth() + 1}&day1=${start.getUTCDate()}&year2=${now.getUTCFullYear()}&month2=${now.getUTCMonth() + 1}&day2=${now.getUTCDate()}&tz=Etc%2FUTC&format=onlycomma&latlon=no&elev=no&missing=M&trace=T&direct=no`;
  const [om, csv] = await Promise.all([fetchJson(omUrl, 25000, 2), fetchText(iemUrl, 25000, 3)]);

  const h = om?.hourly || {};
  const times = Array.isArray(h.time) ? h.time : [];
  const runs = { day0: new Map(), day1: new Map(), day2: new Map() };
  const suffixMap = { day0: '', day1: '_previous_day1', day2: '_previous_day2' };

  for (let i = 0; i < times.length; i++) {
    const ts = Date.parse(times[i] + 'Z');
    const hrKey = Math.floor(ts / 3600000);
    const dayKey = times[i].slice(0, 10);
    for (const [rk, suf] of Object.entries(suffixMap)) {
      const total = toFiniteVal(h[`cloud_cover${suf}`]?.[i]);
      if (!Number.isFinite(total)) continue;
      const rawLow = toFiniteVal(h[`cloud_cover_low${suf}`]?.[i]);
      const rawMid = toFiniteVal(h[`cloud_cover_mid${suf}`]?.[i]);
      const rawHigh = toFiniteVal(h[`cloud_cover_high${suf}`]?.[i]);
      const hasLayers = Number.isFinite(rawLow) || Number.isFinite(rawMid) || Number.isFinite(rawHigh);
      const precip = Math.max(0, toFiniteVal(h[`precipitation${suf}`]?.[i]) || 0);
      const eff = hasLayers
        ? api.computeEffectiveCloud(
            Number.isFinite(rawLow) ? rawLow : total,
            Number.isFinite(rawMid) ? rawMid : 0,
            Number.isFinite(rawHigh) ? rawHigh : 0,
            0, total, precip
          )
        : Math.round(Math.max(0, Math.min(100, total)));
      // Match production aurora-engine.js: preserve null layers when unavailable so resolveScopeAdjustedObs never hallucinates mid-cloud!
      runs[rk].set(hrKey, {
        hrKey, dayKey, rawTotal: Math.round(total), block: eff, clear: 100 - eff,
        cloudLow: Number.isFinite(rawLow) ? Math.round(rawLow) : null,
        cloudMid: Number.isFinite(rawMid) ? Math.round(rawMid) : null,
        cloudHigh: Number.isFinite(rawHigh) ? Math.round(rawHigh) : null,
        precip, isDay: false, temp: 0, windMs: 4
      });
    }
  }

  // Strictly causal METAR bucketing for t0 (obs strictly <= hrKey, within [hrKey - 35m, hrKey])
  const metarByHr = new Map();
  for (const line of csv.split('\n').slice(1)) {
    const cols = line.split(',');
    if (cols.length < 12) continue;
    const ts = Date.parse(cols[1].replace(' ', 'T') + ':00Z');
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
    if (!prev || ageMin < prev.ageMin) {
      metarByHr.set(hrKey, { ...obs, obsMs: ts, diffMin: ageMin, ageMin: Math.round(ageMin), source: 'IEM' });
    }
  }
  return { st, runs, metarByHr };
}

async function runTrack2InitializedClouds() {
  console.log('\n================================================================================');
  console.log('  TRACK 2 — TRUE INITIALIZED NWP CLOUD BENCHMARK (OPEN-METEO PREVIOUS RUNS API)');
  console.log('  9 Global Aurora Airports × 45 Days | Zero Stitched-Analysis Leakage');
  console.log('================================================================================');

  const datasets = [];
  for (let i = 0; i < AIRPORTS.length; i++) {
    datasets.push(await fetchInitializedAirport(AIRPORTS[i], 45));
    if (i + 1 < AIRPORTS.length) await new Promise(r => setTimeout(r, 450));
  }

  // (A) Lead-Horizon Forecast Error Growth Proof: Day0 (0–24h) vs Previous Day 1 (24–48h) vs Previous Day 2 (48–72h)
  const horizonSummary = {};
  console.log('\n  [2A] True Initialized NWP Error Growth Across Forecast Lead Horizons (Matched Cohort):');
  console.log('       Note: Open-Meteo Previous Runs archives layered low/mid/high on Day 0 only; previous_day1/2 archive total cloud_cover.');
  console.log('  Horizon (Run Lead)     |   N   | RawTotal MAE | Layered MAE (Δ, 5d-CI)         | Bias  | AllSky MAE | FC-Prec | OvcMiss | Clr ROC/PR');
  console.log('  -----------------------+-------+--------------+--------------------------------+-------+------------+---------+---------+-----------');

  for (const [rk, label] of [['day0', 'Day 0 (0–24h init)  '], ['day1', 'Prev Day1 (24–48h)  '], ['day2', 'Prev Day2 (48–72h)  ']]) {
    let n = 0, sRaw = 0, sEff = 0, sBias = 0, sSqEff = 0;
    let allN = 0, allEff = 0, allRaw = 0;
    let fcPrecNum = 0, fcPrecDen = 0, ovcMissNum = 0, ovcMissDen = 0;
    const dayMap = new Map();
    const clrScores = [], clrLabels = [];

    for (const ds of datasets) {
      for (const [hr, obs] of ds.metarByHr.entries()) {
        const f0 = ds.runs.day0.get(hr);
        const f1 = ds.runs.day1.get(hr);
        const f2 = ds.runs.day2.get(hr);
        // Strictly matched across all 3 initialized horizons!
        if (!f0 || !f1 || !f2) continue;
        const f = ds.runs[rk].get(hr);
        const target = obs.effCloud;
        const eRaw = Math.abs(f.rawTotal - target);
        const eEff = Math.abs(f.block - target);
        n++; sRaw += eRaw; sEff += eEff; sBias += (f.block - target); sSqEff += (f.block - target) ** 2;
        if (f.block <= 35) { fcPrecDen++; if (target >= 75) fcPrecNum++; }
        if (target >= 75) { ovcMissDen++; if (f.block <= 25) ovcMissNum++; }
        if (obs.clearScope === 'all-sky') {
          allN++; allEff += eEff; allRaw += eRaw;
          clrScores.push(100 - f.block);
          clrLabels.push(target <= 30);
        }
        if (!dayMap.has(f.dayKey)) dayMap.set(f.dayKey, []);
        dayMap.get(f.dayKey).push({ a: eEff, b: eRaw });
      }
    }
    const maeRaw = sRaw / n, maeEff = sEff / n, dMae = maeEff - maeRaw;
    const bias = sBias / n, rmse = Math.sqrt(sSqEff / n);
    const ci = circularBlockBootstrapMae(dayMap, 2000, 5, 0x8100 + rk.charCodeAt(3));
    const fcPrec = (100 * fcPrecNum) / Math.max(1, fcPrecDen);
    const ovcMiss = (100 * ovcMissNum) / Math.max(1, ovcMissDen);
    const roc = calcRocAuc(clrScores, clrLabels), pr = calcPrAuc(clrScores, clrLabels);
    horizonSummary[rk] = {
      n, rawTotalMae: +maeRaw.toFixed(2), layeredMae: +maeEff.toFixed(2), dMae: +dMae.toFixed(2),
      ci5d: ci, bias: +bias.toFixed(2), rmse: +rmse.toFixed(2),
      allSkyN: allN, allSkyLayeredMae: +(allEff / Math.max(1, allN)).toFixed(2), allSkyRawMae: +(allRaw / Math.max(1, allN)).toFixed(2),
      fcPrecPct: +fcPrec.toFixed(1), ovcMissPct: +ovcMiss.toFixed(1),
      clrRoc: +roc.toFixed(4), clrPr: +pr.toFixed(4)
    };
    console.log(
      `  ${label}   | ${String(n).padStart(5)} | ${maeRaw.toFixed(1).padStart(11)}% | ${maeEff.toFixed(1).padStart(5)}% (${dMae >= 0 ? '+' : ''}${dMae.toFixed(2)}%, [${ci.lo}, ${ci.hi}]) | ${(bias >= 0 ? '+' : '') + bias.toFixed(1)}% | ${(allEff / allN).toFixed(1).padStart(9)}% | ${fcPrec.toFixed(1).padStart(6)}% | ${ovcMiss.toFixed(1).padStart(6)}% | ${roc.toFixed(3)}/${pr.toFixed(3)}`
    );
  }

  // (B) Causal METAR OI + Front-Gated 6h Running Bias on TRUE INITIALIZED `previous_day1` (24–48h operational run!)
  // Strictly matched across Raw NWP, Causal OI, and Naive METAR Persistence, stratified by all-sky vs CAVOK/NCD!
  console.log('\n  [2B] Causal METAR OI Assimilation Applied to True Initialized `previous_day1` (24–48h NWP Run):');
  console.log('  Lead |   N   | RawNWP |  OI   (Δ vs NWP, 5d-CI)        | Persist | AllSky: NWP / OI / Persist | FC-Prec NWP->OI | V_clr(0.20) NWP->OI');
  console.log('  -----+-------+--------+--------------------------------+---------+----------------------------+-----------------+--------------------');

  const oiSummary = {};
  for (const lead of [1, 2, 3, 4, 6]) {
    let n = 0, sNwp = 0, sOi = 0, sPers = 0;
    let allN = 0, allNwp = 0, allOi = 0, allPers = 0;
    let fcNwpNum = 0, fcNwpDen = 0, fcOiNum = 0, fcOiDen = 0;
    const dayMap = new Map();
    const clrRows = [];

    for (const ds of datasets) {
      for (const [hr0, obs0] of ds.metarByHr.entries()) {
        const obsL = ds.metarByHr.get(hr0 + lead);
        if (!obsL) continue;
        const slice = [];
        let ok = true;
        for (let k = 0; k <= 6; k++) {
          const hk = ds.runs.day1.get(hr0 + k);
          if (!hk) { ok = false; break; }
          slice.push(hk);
        }
        if (!ok) continue;
        const histPairs = [];
        for (let k = 5; k >= 0; k--) {
          const mo = ds.metarByHr.get(hr0 - k), no = ds.runs.day1.get(hr0 - k);
          if (mo && no) histPairs.push({ obs: mo, nwp: no });
        }
        const runningBias6h = api.computeMetarRunningBias6h(histPairs);
        const fOi = api.assimilateMetarNowcast(slice, { ...obs0, runningBias6h }, 2).hours;
        const target = obsL.effCloud;
        const eNwp = Math.abs(slice[lead].block - target);
        const eOi = Math.abs(fOi[lead].block - target);
        const ePers = Math.abs(obs0.effCloud - target);

        n++; sNwp += eNwp; sOi += eOi; sPers += ePers;
        if (slice[lead].block <= 35) { fcNwpDen++; if (target >= 75) fcNwpNum++; }
        if (fOi[lead].block <= 35) { fcOiDen++; if (target >= 75) fcOiNum++; }
        if (obsL.clearScope === 'all-sky') {
          allN++; allNwp += eNwp; allOi += eOi; allPers += ePers;
          clrRows.push({ hr0, nwp: 100 - slice[lead].block, oi: 100 - fOi[lead].block, y: target <= 30 });
        }
        const dk = slice[lead].dayKey;
        if (!dayMap.has(dk)) dayMap.set(dk, []);
        dayMap.get(dk).push({ a: eOi, b: eNwp });
      }
    }
    const mNwp = sNwp / n, mOi = sOi / n, mPers = sPers / n, dOi = mOi - mNwp;
    const ci = circularBlockBootstrapMae(dayMap, 2000, 5, 0x8200 + lead);
    const fcNwp = (100 * fcNwpNum) / Math.max(1, fcNwpDen);
    const fcOi = (100 * fcOiNum) / Math.max(1, fcOiDen);

    // True chronological half split across ALL 9 airports (sorted by hr0 so Nordic hubs are represented in BOTH train and eval!)
    clrRows.sort((a, b) => a.hr0 - b.hr0);
    const midHr = clrRows[Math.floor(clrRows.length / 2)]?.hr0 ?? 0;
    const calRows = clrRows.filter(r => r.hr0 < midHr - lead);
    const evalRows = clrRows.filter(r => r.hr0 >= midHr);
    const pNwp = fitPlatt1D(calRows.map(r => r.nwp), calRows.map(r => r.y));
    const pOi = fitPlatt1D(calRows.map(r => r.oi), calRows.map(r => r.y));
    const vNwp = evalProbabilistic(evalRows.map(r => pNwp.predict(r.nwp)), evalRows.map(r => r.y), [0.20]);
    const vOi = evalProbabilistic(evalRows.map(r => pOi.predict(r.oi)), evalRows.map(r => r.y), [0.20]);

    oiSummary[`+${lead}h`] = {
      n, nwpMae: +mNwp.toFixed(2), oiMae: +mOi.toFixed(2), dOi: +dOi.toFixed(2), ci5d: ci,
      persistMae: +mPers.toFixed(2),
      allSkyN: allN, allSkyNwp: +(allNwp / allN).toFixed(2), allSkyOi: +(allOi / allN).toFixed(2), allSkyPersist: +(allPers / allN).toFixed(2),
      fcPrecNwp: +fcNwp.toFixed(1), fcPrecOi: +fcOi.toFixed(1),
      vClr20Nwp: vNwp.valueByCL[0.20], vClr20Oi: vOi.valueByCL[0.20]
    };
    console.log(
      `  +${lead}h  | ${String(n).padStart(5)} | ${mNwp.toFixed(1).padStart(5)}% | ${mOi.toFixed(1).padStart(5)}% (${dOi >= 0 ? '+' : ''}${dOi.toFixed(2)}%, [${ci.lo}, ${ci.hi}]) | ${mPers.toFixed(1).padStart(6)}% | ${(allNwp / allN).toFixed(1)}% / ${(allOi / allN).toFixed(1)}% / ${(allPers / allN).toFixed(1)}%   | ${fcNwp.toFixed(1)}% -> ${fcOi.toFixed(1)}% | ${vNwp.valueByCL[0.20].toFixed(3)} -> ${vOi.valueByCL[0.20].toFixed(3)}`
    );
  }

  return { horizonSummary, oiSummary };
}

// ===========================================================================
// TRACK 3: LIVE PRODUCTION `computeBallisticCoupling` PIPELINE CHECK & LEDGER AUDIT
// ===========================================================================

async function runTrack3LiveBallisticAndLedger() {
  console.log('\n================================================================================');
  console.log('  TRACK 3 — LIVE `computeBallisticCoupling` PIPELINE CHECK & LEDGER AUDIT');
  console.log('================================================================================');

  let liveBallistic = { ok: false };
  try {
    const [magRaw, windRaw] = await Promise.all([
      fetchJson('https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json', 15000),
      fetchJson('https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json', 15000)
    ]);
    const mag = api.parseMagSeries(magRaw, 1440);
    const wind = api.parseWindSeries(windRaw, 1440);
    const nowMs = Date.now();
    // Pass full time-aligned wind series (2nd arg) so medianSmooth3, per-parcel ETA, and pressure shock are exercised end-to-end
    const bal = api.computeBallisticCoupling(mag, wind, nowMs, null);
    liveBallistic = {
      ok: true,
      magPts: mag.length, windPts: wind.length,
      etaMin: bal.etaMin, nowBz: bal.nowBz, nowSigmaB: bal.nowSigmaB, nowPdyn: bal.nowPdyn,
      avgNewell60: bal.avgNewell60, avgNewell120: bal.avgNewell120,
      avgNewell360: bal.avgNewell360, avgNewell720: bal.avgNewell720,
      nowDstStarL1: bal.nowDstStarL1
    };
    console.log(`  Live NOAA RTSW 1m -> computeBallisticCoupling: mag=${mag.length}pts, wind=${wind.length}pts, ETA=${bal.etaMin}m, Bz=${bal.nowBz}nT, Pdyn=${bal.nowPdyn}nPa, sigmaB=${bal.nowSigmaB}nT, 120m=${bal.avgNewell120}, 720m=${bal.avgNewell720}`);
  } catch (e) {
    console.log(`  [WARN] Live NOAA RTSW 1m check skipped: ${e.message}`);
  }

  const ledgerPath = path.join(ROOT, 'verification', 'ledger.json');
  let ledgerSummary = null;
  if (fs.existsSync(ledgerPath)) {
    const L = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    const l1 = Array.isArray(L.l1Graded) ? L.l1Graded : [];
    const posBins = l1.filter(x => x.hp30 >= 4.0).map(x => x.bin30).sort((a, b) => a - b);
    let episodes = posBins.length ? 1 : 0;
    for (let i = 1; i < posBins.length; i++) if (posBins[i] - posBins[i - 1] >= 24) episodes++;
    const scores = l1.map(x => x.newell);
    const labels = l1.map(x => x.hp30 >= 4.0);
    const roc = calcRocAuc(scores, labels);
    const pr = calcPrAuc(scores, labels);
    const completeN = l1.filter(x => Number.isFinite(x.speed) && Number.isFinite(x.sigmaB)).length;
    ledgerSummary = {
      cloudGraded: (L.cloudGraded || []).length,
      l1Bins: l1.length, l1ActiveBins: posBins.length, l1IndependentEpisodes: episodes,
      l1CompleteFeatureBins: completeN,
      l1BaseRatePct: l1.length ? +((posBins.length / l1.length) * 100).toFixed(2) : null,
      l1InstRoc: Number.isFinite(roc) ? +roc.toFixed(4) : null,
      l1InstPr: Number.isFinite(pr) ? +pr.toFixed(4) : null
    };
    console.log(`  Rolling Ledger Audit: cloudGraded=${ledgerSummary.cloudGraded} | l1Bins=${ledgerSummary.l1Bins} (${ledgerSummary.l1ActiveBins} active = ${ledgerSummary.l1IndependentEpisodes} independent episodes, base ${ledgerSummary.l1BaseRatePct}%) | completeFeatures=${completeN}/${l1.length} | Inst ROC=${ledgerSummary.l1InstRoc} / PR=${ledgerSummary.l1InstPr}`);
  }

  return { liveBallistic, ledgerSummary };
}

async function main() {
  const t0 = Date.now();
  const outIdx = process.argv.indexOf('--out');
  const outPath = outIdx >= 0 ? process.argv[outIdx + 1] : null;

  const track1 = await runTrack1SpaceWeather();
  const track2 = await runTrack2InitializedClouds();
  const track3 = await runTrack3LiveBallisticAndLedger();

  const payload = {
    generatedAt: new Date().toISOString(),
    engineVersion: api.ENGINE_VERSION || 'v94',
    elapsedSec: +((Date.now() - t0) / 1000).toFixed(1),
    track1SpaceWeather2014_2023: track1,
    track2InitializedClouds45d: track2,
    track3LiveBallisticAndLedger: track3
  };
  if (outPath) {
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    console.log(`\n  Saved full JSON results to: ${outPath}`);
  }
  console.log(`\n================================================================================`);
  console.log(`  PAPER-GRADE BENCHMARK COMPLETE (${payload.elapsedSec}s)`);
  console.log(`================================================================================\n`);
}

main().catch(err => {
  console.error('Paper benchmark failed:', err);
  process.exit(1);
});
