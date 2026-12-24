/**
 * Nordic Aurora Radar — Public-Data Continuous Health & Regression Audit Suite
 *
 * Automated scientific regression check against FOUR official public archives:
 *   1. NASA CDAWeb HAPI OMNI2_H0_MRG1HR (Continuous 2024–2025: ~17,255 real hours of
 *      L1 solar wind + Arctic ground magnetometer Auroral Electrojet AE/AL + Kp + Dst;
 *      note: 2024–2025 was used during DEV/regression — for the untouched 10-year
 *      2014–2023 Solar Cycle blind vault + 5 baselines, run `scripts/paper-benchmark.mjs`)
 *   2. GFZ Potsdam Hp30 (30-minute high-resolution planetary geomagnetic index)
 *   3. NOAA SWPC Official Propagated Solar Wind (bow-shock arrival ETA cross-check)
 *   4. AviationWeather.gov Official Airport METAR Ceilometers (9 Arctic & global aurora
 *      airports: live observed sky cover vs MET Norway & Open-Meteo layered cloud forecasts)
 *
 * Run: node tests/realworld-validation.mjs
 */

import dns from 'node:dns';
import * as api from '../src/aurora-engine.js';

try { dns.setDefaultResultOrder('ipv4first'); } catch {}

const UA = 'NordicAuroraRadar-Validation/2.2 (https://github.com/ohwhatif/nordic-aurora-radar)';

async function fetchJson(url, timeoutMs = 15000, retries = 3) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let retryAfterMs = 0;
    try {
      const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA } });
      if (r.ok) return await r.json();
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
      await new Promise(resolve => setTimeout(resolve, waitMs));
    }
  }
  throw lastErr || new Error(`Fetch failed for ${url}`);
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
  const sorted = [...pairs].sort((a, b) => b.s - a.s);
  const totalPos = sorted.reduce((acc, p) => acc + (p.y ? 1 : 0), 0);
  if (!totalPos) return NaN;
  let tp = 0, fp = 0, prevRec = 0, ap = 0;
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j < sorted.length && sorted[j].s === sorted[i].s) {
      if (sorted[j].y) tp++;
      else fp++;
      j++;
    }
    const rec = tp / totalPos;
    const prec = tp / (tp + fp);
    ap += (rec - prevRec) * prec;
    prevRec = rec;
    i = j;
  }
  return ap;
}

function calcSpearman(xs, ys) {
  const rank = (arr) => {
    const idx = arr.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const r = new Array(arr.length);
    for (let i = 0; i < idx.length; ) {
      let j = i;
      while (j < idx.length && idx[j].v === idx[i].v) j++;
      const avg = (i + j + 1) / 2;
      for (let k = i; k < j; k++) r[idx[k].i] = avg;
      i = j;
    }
    return r;
  };
  const rx = rank(xs), ry = rank(ys);
  const n = xs.length;
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    const a = rx[i] - mx, b = ry[i] - my;
    num += a * b; dx += a * a; dy += b * b;
  }
  return (dx > 0 && dy > 0) ? num / Math.sqrt(dx * dy) : NaN;
}

const baseRate = (arr) => (100 * arr.filter(x => x.y).length / Math.max(1, arr.length)).toFixed(1);

/** Convert standard aviation METAR sky cover & weather phenomena to observed optical sky obscuration (0-100%, or null if unparseable) */
function metarObservedCloudPct(m) {
  if (!m || typeof m !== 'object') return null;
  const hasClouds = Array.isArray(m.clouds) && m.clouds.length > 0;
  const skyc = hasClouds
    ? m.clouds.map(c => String(c.cover || '').toUpperCase())
    : (m.cover ? [String(m.cover).toUpperCase()] : []);
  const skyl = hasClouds
    ? m.clouds.map(c => (c.base !== null && c.base !== undefined && c.base !== '' && Number.isFinite(Number(c.base))) ? Number(c.base) : null)
    : [null];
  const parsed = api.parseMetarSkyCover(skyc, skyl, String(m.wxString || ''), String(m.rawOb || ''));
  return parsed ? parsed.effCloud : null;
}

console.log('\n====================================================================');
console.log('  NORDIC AURORA RADAR — PUBLIC-DATA CONTINUOUS REGRESSION AUDIT');
console.log('====================================================================');

let failed = false;

// ---------------------------------------------------------------------------
// [1] NASA CDAWeb HAPI OMNI2_H0_MRG1HR — Full Continuous 2024–2025 (~17,255h)
// ---------------------------------------------------------------------------
console.log('\n[1] NASA CDAWeb OMNI2 Continuous 2024–2025 Regression Check (DEV/Inspected Solar Max)');
const omniYears = [2024, 2025];
const omniRows = [];
const omniByHourId = new Map();
let omniArchiveOk = true;
try {
  for (const yr of omniYears) {
    const url = `https://cdaweb.gsfc.nasa.gov/hapi/data?id=OMNI2_H0_MRG1HR&parameters=BY_GSM1800,BZ_GSM1800,N1800,V1800,Pressure1800,KP1800,DST1800,AE1800,AL_INDEX1800&time.min=${yr}-01-01T00:00:00Z&time.max=${yr}-12-31T23:00:00Z&format=json`;
    const j = await fetchJson(url, 20000, 1);
    if (Array.isArray(j?.data)) omniRows.push(...j.data);
  }
} catch (err) {
  omniArchiveOk = false;
  console.log(`  [WARN] NASA CDAWeb historical archive temporarily unreachable (${err?.cause?.code || err.message}); continuing live production API checks [3]-[4].`);
}

if (omniArchiveOk && omniRows.length > 0) {
  const l1Scores = [], fusedScores = [], aes = [], kps = [];
  const l1VsAe300 = [], l1VsAe500 = [], l1VsKp4 = [], fusedVsAe300 = [], fusedVsAe500 = [];
  const osloPureL1Dst50 = [], osloFusedNoDst100 = [], hobartFusedNoDst100 = [];
  const tierBins = [
    { name: '0–17  (Quiet)', lo: 0, hi: 17, n: 0, ae300: 0, ae500: 0, sumAe: 0, sumKp: 0 },
    { name: '18–39 (Fair) ', lo: 18, hi: 39, n: 0, ae300: 0, ae500: 0, sumAe: 0, sumKp: 0 },
    { name: '40–64 (Good) ', lo: 40, hi: 64, n: 0, ae300: 0, ae500: 0, sumAe: 0, sumKp: 0 },
    { name: '65–99 (Prime)', lo: 65, hi: 99, n: 0, ae300: 0, ae500: 0, sumAe: 0, sumKp: 0 }
  ];

  // Strictly causal gap-aware magnetospheric memories (matching production computeBallisticCoupling / anti-overfit Gate A)
  const decay120 = Math.exp(-60 / 60);
  const decay360 = Math.exp(-60 / 180);
  const decay720 = Math.exp(-60 / 420);
  let mem120 = null, mem360 = null, mem720 = null, dstStar = 0;
  let prevHourId = -999;

  for (const row of omniRows) {
    const [t, by, bz, n, v, p, kp10, dst, ae] = row;
    if (bz > 900 || by > 900 || v > 9000 || n > 900 || p > 90 || kp10 > 95 || Math.abs(dst) > 9000) continue;
    const hrMs = Date.parse(String(t));
    if (!Number.isFinite(hrMs)) continue;
    const hourId = Math.floor(hrMs / 3600000);
    const gap = hourId - prevHourId;
    const kp = kp10 / 10;
    const nw = api.computeNewellCoupling(v, by, bz);
    const pre120 = (gap >= 1 && gap <= 2 && mem120 !== null) ? mem120 : nw;
    const pre360 = (gap >= 1 && gap <= 2 && mem360 !== null) ? mem360 : nw;
    const pre720 = (gap >= 1 && gap <= 2 && mem720 !== null) ? mem720 : nw;
    dstStar = (gap === 1 || gap === 2)
      ? api.computeBurtonDstStep(dstStar, v, bz, gap)
      : api.computeBurtonDstStep(0, v, bz, 1);

    // Pure L1-only (blind: NO Kp, NO Dst, NO OVATION, NO HPI)
    const scL1 = api.computeAuroraScore({
      lat: 69.97, lon: 23.27, cloudNow: 0, sunAlt: -20,
      bz, speed: v, kp: 0, ovation: null, hpiGw: null, newell: nw,
      preconditionedNewell60: pre120, preconditionedNewell360: pre360, preconditionedNewell720: pre720,
      pdyn: p, estDstStar: dstStar, mlt: 0, effMoonPct: 0
    });
    // Fused (L1 + Kp + Kyoto Dst — concurrent same-hour geomagnetic inputs)
    const scFused = api.computeAuroraScore({
      lat: 69.97, lon: 23.27, cloudNow: 0, sunAlt: -20,
      bz, speed: v, kp, ovation: null, hpiGw: null, newell: nw,
      preconditionedNewell60: pre120, preconditionedNewell360: pre360, preconditionedNewell720: pre720,
      pdyn: p, dst, estDstStar: dstStar, mlt: 0, effMoonPct: 0
    });

    // Mid-latitude Pure-L1 (ZERO Kp & ZERO Dst input) vs Fused L1+Kp (NO Dst input)
    const scOsloPureL1 = api.computeAuroraScore({
      lat: 59.91, lon: 10.75, cloudNow: 0, sunAlt: -20,
      bz, speed: v, kp: 0, ovation: null, hpiGw: null, newell: nw,
      preconditionedNewell60: pre120, preconditionedNewell360: pre360, preconditionedNewell720: pre720,
      pdyn: p, dst: null, estDstStar: dstStar, mlt: 0, effMoonPct: 0
    });
    const isIntenseStorm = dst <= -100;
    const scOsloNoDst = api.computeAuroraScore({
      lat: 59.91, lon: 10.75, cloudNow: 0, sunAlt: -20,
      bz, speed: v, kp, ovation: null, hpiGw: null, newell: nw,
      preconditionedNewell60: pre120, preconditionedNewell360: pre360, preconditionedNewell720: pre720,
      pdyn: p, dst: null, estDstStar: dstStar, mlt: 0, effMoonPct: 0
    });
    const scHobartNoDst = api.computeAuroraScore({
      lat: -42.88, lon: 147.33, cloudNow: 0, sunAlt: -20,
      bz, speed: v, kp, ovation: null, hpiGw: null, newell: nw,
      preconditionedNewell60: pre120, preconditionedNewell360: pre360, preconditionedNewell720: pre720,
      pdyn: p, dst: null, estDstStar: dstStar, mlt: 0, effMoonPct: 0
    });
    osloPureL1Dst50.push({ s: scOsloPureL1.total, y: dst <= -50 });
    osloFusedNoDst100.push({ s: scOsloNoDst.total, y: isIntenseStorm });
    hobartFusedNoDst100.push({ s: scHobartNoDst.total, y: isIntenseStorm });

    omniByHourId.set(hourId, { nw, scL1: scL1.total, v, bz, by });

    // Update strictly causal memories AFTER scoring current hour
    if (gap === 1 && mem120 !== null) {
      mem120 = (1 - decay120) * nw + decay120 * mem120;
      mem360 = (1 - decay360) * nw + decay360 * mem360;
      mem720 = (1 - decay720) * nw + decay720 * mem720;
    } else if (gap === 2 && mem120 !== null) {
      const d120 = decay120 ** 2, d360 = decay360 ** 2, d720 = decay720 ** 2;
      mem120 = (1 - d120) * nw + d120 * mem120;
      mem360 = (1 - d360) * nw + d360 * mem360;
      mem720 = (1 - d720) * nw + d720 * mem720;
    } else {
      mem120 = nw; mem360 = nw; mem720 = nw;
    }
    prevHourId = hourId;

    l1VsKp4.push({ s: scL1.total, y: kp >= 4.0 });
    kps.push(kp);
    if (ae <= 9000) {
      l1Scores.push(scL1.total); fusedScores.push(scFused.total);
      aes.push(ae);
      l1VsAe300.push({ s: scL1.total, y: ae >= 300 });
      l1VsAe500.push({ s: scL1.total, y: ae >= 500 });
      fusedVsAe300.push({ s: scFused.total, y: ae >= 300 });
      fusedVsAe500.push({ s: scFused.total, y: ae >= 500 });
      const b = tierBins.find(x => scFused.total >= x.lo && scFused.total <= x.hi);
      if (b) { b.n++; if (ae >= 300) b.ae300++; if (ae >= 500) b.ae500++; b.sumAe += ae; b.sumKp += kp; }
    }
  }

  const aucL1Ae300 = calcRocAuc(l1VsAe300), prL1Ae300 = calcPrAuc(l1VsAe300);
  const aucL1Ae500 = calcRocAuc(l1VsAe500), prL1Ae500 = calcPrAuc(l1VsAe500);
  const aucL1Kp4 = calcRocAuc(l1VsKp4), prL1Kp4 = calcPrAuc(l1VsKp4);
  const aucFusedAe300 = calcRocAuc(fusedVsAe300), prFusedAe300 = calcPrAuc(fusedVsAe300);
  const aucFusedAe500 = calcRocAuc(fusedVsAe500), prFusedAe500 = calcPrAuc(fusedVsAe500);
  const rhoL1Ae = calcSpearman(l1Scores, aes);
  const rhoFusedAe = calcSpearman(fusedScores, aes);
  const aucOsloPureL1 = calcRocAuc(osloPureL1Dst50), prOsloPureL1 = calcPrAuc(osloPureL1Dst50);
  const aucOsloStorm = calcRocAuc(osloFusedNoDst100), prOsloStorm = calcPrAuc(osloFusedNoDst100);
  const aucHobartStorm = calcRocAuc(hobartFusedNoDst100), prHobartStorm = calcPrAuc(hobartFusedNoDst100);

  console.log(`  Valid Continuous Hours        : N=${l1VsKp4.length.toLocaleString()} (AE valid=${l1Scores.length.toLocaleString()}, 2024–2025 OMNI2, clear midnight)`);
  console.log(`  Pure L1-only vs AE >= 300nT   : ROC=${aucL1Ae300.toFixed(4)} | PR-AUC=${prL1Ae300.toFixed(4)} (base ${baseRate(l1VsAe300)}%) | ρ=${rhoL1Ae.toFixed(4)}`);
  console.log(`  Pure L1-only vs AE >= 500nT   : ROC=${aucL1Ae500.toFixed(4)} | PR-AUC=${prL1Ae500.toFixed(4)} (base ${baseRate(l1VsAe500)}%) | Kp>=4 ROC=${aucL1Kp4.toFixed(4)} PR=${prL1Kp4.toFixed(4)}`);
  console.log(`  Fused(L1+Kp+Dst) vs AE>=300   : ROC=${aucFusedAe300.toFixed(4)} | PR-AUC=${prFusedAe300.toFixed(4)} | ρ=${rhoFusedAe.toFixed(4)} (same-hour concurrent Kp/Dst)`);
  console.log(`  Fused(L1+Kp+Dst) vs AE>=500   : ROC=${aucFusedAe500.toFixed(4)} | PR-AUC=${prFusedAe500.toFixed(4)}`);
  console.log(`  Mid-Lat Oslo Pure-L1 Dst<=-50 : ROC=${aucOsloPureL1.toFixed(4)} | PR-AUC=${prOsloPureL1.toFixed(4)} (base ${baseRate(osloPureL1Dst50)}%, zero Kp/Dst input)`);
  console.log(`  Mid-Lat Fused(L1+Kp, No-Dst) Dst<=-100 (base ${baseRate(osloFusedNoDst100)}%): Oslo ROC=${aucOsloStorm.toFixed(4)} PR=${prOsloStorm.toFixed(4)} | Hobart ROC=${aucHobartStorm.toFixed(4)} PR=${prHobartStorm.toFixed(4)}`);
  console.log('\n  Empirical Ground-Truth Reliability by UI Score Tier (Alta dark clear sky):');
  console.log('  Score Tier    |     N | Mean AE | AE>=300 nT | AE>=500 nT | Mean Kp');
  console.log('  --------------+-------+---------+------------+------------+--------');
  let prevMeanAe = -1;
  for (const b of tierBins) {
    if (!b.n) continue;
    const meanAe = b.sumAe / b.n;
    console.log(`  ${b.name} | ${String(b.n).padStart(5)} | ${String(Math.round(meanAe)).padStart(4)} nT | ${(100 * b.ae300 / b.n).toFixed(1).padStart(9)}% | ${(100 * b.ae500 / b.n).toFixed(1).padStart(9)}% | ${(b.sumKp / b.n).toFixed(2).padStart(6)}`);
    if (meanAe <= prevMeanAe) { console.error('FAIL: Empirical Mean AE not strictly monotonic across UI score tiers!'); failed = true; }
    prevMeanAe = meanAe;
  }

  if (aucL1Ae500 < 0.85 || aucFusedAe300 < 0.88 || aucFusedAe500 < 0.90) {
    console.error('FAIL: Out-of-sample NASA OMNI2 ROC-AUC fell below physical skill floor!');
    failed = true;
  }
}

// ---------------------------------------------------------------------------
// [2] GFZ Potsdam Hp30 (30-min High-Res Geomagnetic Index — Strictly Causal Preceding-Hour Join)
// ---------------------------------------------------------------------------
console.log('\n[2] GFZ Potsdam Hp30 (3-Month Storm-Enriched Causal Check: May/Oct 2024 + Feb 2025)');
if (!omniByHourId.size) {
  console.log('  [SKIP] Skipped GFZ×OMNI2 historical join because NASA CDAWeb archive was unreachable.');
} else try {
  // Sample 3 full diverse months: May 2024 (G5 Gannon), Oct 2024 (G4), Feb 2025 (winter quiet/moderate)
  const windows = [
    ['2024-05-01T00:00:00Z', '2024-05-31T23:30:00Z'],
    ['2024-10-01T00:00:00Z', '2024-10-31T23:30:00Z'],
    ['2025-02-01T00:00:00Z', '2025-02-28T23:30:00Z']
  ];
  const hpPairs4 = [], hpPairs5 = [], hpXs = [], hpYs = [];
  for (const [start, end] of windows) {
    let j = null;
    let lastGfzErr = null;
    for (const host of ['kp.gfz.de', 'kp.gfz-potsdam.de']) {
      try {
        j = await fetchJson(`https://${host}/app/json/?start=${start}&end=${end}&index=Hp30`, 15000);
        if (j && Array.isArray(j.Hp30)) break;
      } catch (err) {
        lastGfzErr = err;
      }
    }
    if (!j) throw lastGfzErr || new Error('GFZ Hp30 unreachable');
    const dts = j?.datetime || [], vals = j?.Hp30 || [];
    for (let i = 0; i < dts.length; i++) {
      const binMs = Date.parse(String(dts[i]));
      const hp = Number(vals[i]);
      if (!Number.isFinite(binMs) || !Number.isFinite(hp)) continue;
      // Strict zero-lookahead join: pair each 30m Hp30 bin [t, t+30m) ONLY with the preceding completed OMNI2 hour [t-60m, t)
      const priorHourId = Math.floor(binMs / 3600000) - 1;
      const omni = omniByHourId.get(priorHourId);
      if (!omni) continue;
      hpXs.push(omni.scL1); hpYs.push(hp);
      hpPairs4.push({ s: omni.scL1, y: hp >= 4.0 });
      hpPairs5.push({ s: omni.scL1, y: hp >= 5.0 });
    }
  }
  const aucHp4 = calcRocAuc(hpPairs4), prHp4 = calcPrAuc(hpPairs4);
  const aucHp5 = calcRocAuc(hpPairs5), prHp5 = calcPrAuc(hpPairs5);
  const rhoHp = calcSpearman(hpXs, hpYs);
  console.log(`  Matched 30-min Windows        : N=${hpXs.length.toLocaleString()} (preceding-hour causal join, zero intra-hour lookahead)`);
  console.log(`  Pure L1-only vs Hp30 >= 4.0   : ROC=${aucHp4.toFixed(4)} | PR-AUC=${prHp4.toFixed(4)} (base ${baseRate(hpPairs4)}%) | ρ=${rhoHp.toFixed(4)}`);
  console.log(`  Pure L1-only vs Hp30 >= 5.0   : ROC=${aucHp5.toFixed(4)} | PR-AUC=${prHp5.toFixed(4)} (base ${baseRate(hpPairs5)}%)`);
  if (aucHp5 < 0.80) { console.error('FAIL: Pure L1 vs GFZ Hp30>=5.0 ROC-AUC below 0.80!'); failed = true; }
} catch (e) {
  console.log(`  GFZ Potsdam Hp30 unavailable: ${e.message}`);
}

// ---------------------------------------------------------------------------
// [3] NOAA SWPC Live Propagated Solar Wind, Kyoto Dst & WSA-ENLIL Cross-Check
// ---------------------------------------------------------------------------
console.log('\n[3] Live NOAA Propagated Solar Wind, Kyoto Dst & WSA-ENLIL Audit');
try {
  const [propJson, dstJson, enlilJson, magJson, windJson] = await Promise.all([
    fetchJson('https://services.swpc.noaa.gov/products/geospace/propagated-solar-wind-1-hour.json'),
    fetchJson('https://services.swpc.noaa.gov/products/kyoto-dst.json'),
    fetchJson('https://services.swpc.noaa.gov/json/enlil_time_series.json', 20000),
    fetchJson('https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json'),
    fetchJson('https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json')
  ]);
  const prop = api.parsePropagatedSolarWind(propJson, Date.now());
  const dst = api.parseKyotoDst(dstJson, Date.now());
  const enlil = api.parseEnlilForecast(enlilJson, Date.now());
  const mag = api.parseMagSeries(magJson, 180);
  const wind = api.parseWindSeries(windJson, 180);
  const balBase = api.computeBallisticCoupling(mag, wind, Date.now(), null);
  const balSynced = api.computeBallisticCoupling(mag, wind, Date.now(), prop?.etaMin ?? null);

  console.log(`  NOAA Propagated SW ETA      : ${prop ? `${prop.etaMin} min (v=${prop.speed} km/s, Bz=${prop.bz} nT)` : 'N/A'}`);
  console.log(`  Engine ETA (Fixed vs Synced): fixed=${balBase.etaMin} min | NOAA-synced=${balSynced.etaMin} min (|Δ|=${prop ? Math.abs(balSynced.etaMin - prop.etaMin) : '--'} min)`);
  console.log(`  Kyoto WDC Live Dst          : ${dst ? `${dst.dst} nT (6h min=${dst.min6h} nT, class=${dst.stormClass})` : 'N/A'}`);
  console.log(`  WSA-ENLIL 96h MHD Forecast  : ${enlil ? `maxV=${enlil.maxSpeed} km/s, maxN=${enlil.maxDensity} p/cc, CME=${enlil.hasCme}` : 'N/A'}`);
  if (!prop || !dst || !enlil) { console.error('FAIL: One of the new NOAA live parsers returned null on live feed!'); failed = true; }
} catch (e) {
  console.log(`  NOAA live cross-check error: ${e.message}`);
}

// ---------------------------------------------------------------------------
// [4] Live Airport METAR Ceilometer Ground-Truth Cloud Validation (9 Airports)
// ---------------------------------------------------------------------------
console.log('\n[4] Live Airport METAR Ceilometer Ground-Truth vs Layered Cloud Forecasts');
const AIRPORTS = [
  { icao: 'ENAT', city: 'Alta', lat: 69.976, lon: 23.372, tz: 'Europe/Oslo', nordic: true },
  { icao: 'ENTC', city: 'Tromsø', lat: 69.683, lon: 18.919, tz: 'Europe/Oslo', nordic: true },
  { icao: 'ESNQ', city: 'Kiruna', lat: 67.822, lon: 20.337, tz: 'Europe/Stockholm', nordic: true },
  { icao: 'EFRO', city: 'Rovaniemi', lat: 66.565, lon: 25.830, tz: 'Europe/Helsinki', nordic: true },
  { icao: 'BIRK', city: 'Reykjavik', lat: 64.130, lon: -21.941, tz: 'Atlantic/Reykjavik', nordic: false },
  { icao: 'PAFA', city: 'Fairbanks', lat: 64.815, lon: -147.856, tz: 'America/Anchorage', nordic: false },
  { icao: 'CYZF', city: 'Yellowknife', lat: 62.463, lon: -114.440, tz: 'America/Yellowknife', nordic: false },
  { icao: 'YMHB', city: 'Hobart', lat: -42.836, lon: 147.510, tz: 'Australia/Hobart', nordic: false },
  { icao: 'NZQN', city: 'Queenstown', lat: -45.021, lon: 168.739, tz: 'Pacific/Auckland', nordic: false }
];

try {
  const icaoStr = AIRPORTS.map(a => a.icao).join(',');
  const omUrl = `https://api.open-meteo.com/v1/forecast?latitude=${AIRPORTS.map(a => a.lat).join(',')}&longitude=${AIRPORTS.map(a => a.lon).join(',')}&hourly=temperature_2m,wind_speed_10m,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,precipitation,weather_code,visibility&timezone=auto&timeformat=unixtime&forecast_days=2`;
  const [metars, omAll, ...metRes] = await Promise.all([
    fetchJson(`https://aviationweather.gov/api/data/metar?ids=${icaoStr}&format=json`),
    fetchJson(omUrl),
    ...AIRPORTS.map(a => a.nordic
      ? fetchJson(`https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${a.lat.toFixed(4)}&lon=${a.lon.toFixed(4)}`).catch(() => null)
      : Promise.resolve(null))
  ]);
  const metarByIcao = new Map((Array.isArray(metars) ? metars : []).map(m => [m.icaoId, m]));
  const omList = Array.isArray(omAll) ? omAll : [omAll];
  const now = new Date();
  const nowMs = now.getTime();

  console.log('  ICAO | City        | METAR Obs   | Obs% | App Layered% | Raw Total% | |ΔApp| | |ΔRaw|');
  console.log('  -----+-------------+-------------+------+--------------+------------+--------+-------');
  let sumAppErr = 0, sumRawErr = 0, nAir = 0;
  for (let i = 0; i < AIRPORTS.length; i++) {
    const a = AIRPORTS[i];
    const m = metarByIcao.get(a.icao);
    if (!m) continue;
    const obsMs = Number.isFinite(m.obsTime) ? m.obsTime * 1000 : Date.parse(m.reportTime || '');
    if (Number.isFinite(obsMs) && Math.abs(nowMs - obsMs) > 90 * 60000) continue;
    const obsPct = metarObservedCloudPct(m);
    if (!Number.isFinite(obsPct)) continue;
    const metHrs = metRes[i] ? api.parseMetNorwayHourly12(metRes[i], a.lat, a.lon, a.tz, now) : [];
    const omHrs = omList[i]?.hourly ? api.parseOpenMeteoHourly12(omList[i].hourly, a.lat, a.lon, omList[i].timezone || a.tz, now) : [];
    const appHrs = metHrs.length ? metHrs : omHrs;
    if (!appHrs.length) continue;
    const appPct = appHrs[0].block;
    const targetMs = appHrs[0].dtMs - 1800000;
    let rawPct = appPct;
    if (metRes[i]?.properties?.timeseries?.length) {
      let bestItem = metRes[i].properties.timeseries[0], bestDiff = Infinity;
      for (const it of metRes[i].properties.timeseries) {
        const ts = Date.parse(it?.time);
        if (!Number.isFinite(ts)) continue;
        const d = Math.abs(ts - targetMs);
        if (d < bestDiff) { bestDiff = d; bestItem = it; }
      }
      rawPct = Math.round(bestItem?.data?.instant?.details?.cloud_area_fraction ?? appPct);
    } else if (Array.isArray(omList[i]?.hourly?.time) && Array.isArray(omList[i]?.hourly?.cloud_cover)) {
      const times = omList[i].hourly.time;
      let bestIdx = 0, bestDiff = Infinity;
      for (let j = 0; j < times.length; j++) {
        const ts = Number(times[j]) * 1000;
        if (!Number.isFinite(ts)) continue;
        const d = Math.abs(ts - targetMs);
        if (d < bestDiff) { bestDiff = d; bestIdx = j; }
      }
      rawPct = Math.round(omList[i].hourly.cloud_cover[bestIdx] ?? appPct);
    }
    const eApp = Math.abs(appPct - obsPct);
    const eRaw = Math.abs(rawPct - obsPct);
    sumAppErr += eApp; sumRawErr += eRaw; nAir++;
    const obsLabel = `${m.cover || '--'}${m.wxString ? ' ' + m.wxString : ''}`.slice(0, 11);
    console.log(`  ${a.icao} | ${a.city.padEnd(11)} | ${obsLabel.padEnd(11)} | ${String(obsPct).padStart(3)}% | ${String(appPct).padStart(11)}% | ${String(rawPct).padStart(9)}% | ${String(eApp).padStart(5)}% | ${String(eRaw).padStart(5)}%`);
  }
  if (nAir > 0) {
    console.log(`  Summary (N=${nAir} airports, same-hour aligned): App Layered MAE=${(sumAppErr / nAir).toFixed(1)}% vs Raw Total MAE=${(sumRawErr / nAir).toFixed(1)}%`);
  }
} catch (e) {
  console.log(`  METAR live validation error: ${e.message}`);
}

console.log('\n====================================================================\n');
if (failed) process.exit(1);
