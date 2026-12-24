/**
 * Nordic Aurora Radar — Quantitative Forecast Quality Benchmark
 *
 * Evaluates our pure scientific engine against:
 *   1. Real historical geomagnetic storms, Nordic substorms, CME onsets & false-alarm traps
 *      (tests/fixtures/historical-events.json) -> Confusion Matrix, FNR, Recall, Precision, F1
 *   2. Independent NASA JPL Horizons DE441 solar & lunar ephemeris ground truth
 *      (tests/fixtures/astronomy-reference.json) -> Max & MAE error in degrees / %
 *   3. Telemetry robustness: 3-point median spike rejection & 60-min substorm preconditioning
 *   4. (When LIVE_TEST=1) Live multi-source cross-validation across 5 Nordic cities
 *      (MET Norway 2.5km vs Open-Meteo, NOAA 1m Kp vs 3h Kp, OVATION grid coverage)
 *
 * Usage:
 *   node tests/benchmark.mjs
 *   LIVE_TEST=1 node tests/benchmark.mjs
 */

import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as api from '../src/aurora-engine.js';

try { dns.setDefaultResultOrder('ipv4first'); } catch {}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HIST_PATH = path.join(__dirname, 'fixtures', 'historical-events.json');
const OMNI2_STORM_PATH = path.join(__dirname, 'fixtures', 'omni2-historical-storms.json');
const ASTRO_PATH = path.join(__dirname, 'fixtures', 'astronomy-reference.json');

function pct(num, den) {
  return den > 0 ? `${(100 * num / den).toFixed(1)}%` : 'N/A';
}

function isPredictedVisible(sc) {
  return sc.total >= 18 || sc.grade === '⚡ 雲縫極光' || sc.grade === '🌅 暮光漸暗';
}

function calcMetrics({ tp, fn, tn, fp }) {
  const total = tp + fn + tn + fp;
  const recall = (tp + fn) ? tp / (tp + fn) : 1;
  const fnr = (tp + fn) ? fn / (tp + fn) : 0;
  const specificity = (tn + fp) ? tn / (tn + fp) : 1;
  const precision = (tp + fp) ? tp / (tp + fp) : 1;
  const f1 = (precision + recall) ? (2 * precision * recall) / (precision + recall) : 0;
  const accuracy = total ? (tp + tn) / total : 1;
  const mccDen = Math.sqrt((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn));
  const mcc = mccDen > 0 ? (tp * tn - fp * fn) / mccDen : 0;
  return { tp, fn, tn, fp, total, recall, fnr, specificity, precision, f1, accuracy, mcc };
}

function classifyDomainSlice(ev) {
  if (ev.category === 'Partial-Outage') return 'Partial Feed Outages';
  if (['False-Alarm-Trap', 'Low-Lat-Control', 'GOES-Diurnal-Trap'].includes(ev.category)) return 'False-Alarm & Controls';
  if (['Overcast-Block', 'Daylight-Trap', 'Snow-Fog-Trap', 'Broken-Cloud-Storm', 'Twilight-Storm'].includes(ev.category)) return 'Weather & Daylight Traps';
  if (ev.input.lat < 0) return 'Southern Hemisphere';
  if (ev.input.lat >= 62) return 'Arctic Oval';
  return 'Sub-Auroral & Mid-Lat';
}

function calcRocAuc(posScores, negScores) {
  if (!posScores.length || !negScores.length) return 1;
  let wins = 0;
  for (const p of posScores) {
    for (const n of negScores) {
      if (p > n) wins += 1;
      else if (p === n) wins += 0.5;
    }
  }
  return wins / (posScores.length * negScores.length);
}

async function fetchJsonRetry(url, headers, retries = 3, timeoutMs = 15000) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let retryAfterMs = 0;
    try {
      const r = await fetch(url, { headers, signal: ctrl.signal });
      if (!r.ok) {
        const httpErr = new Error(`HTTP ${r.status} for ${url}`);
        if (r.status < 500 && r.status !== 408 && r.status !== 429) throw httpErr;
        if (r.status === 429) {
          const ra = Number(r.headers?.get?.('retry-after'));
          retryAfterMs = Number.isFinite(ra) && ra > 0 ? Math.min(10000, Math.round(ra * 1000)) : 2500 * (i + 1);
        }
        lastErr = httpErr;
      } else {
        return await r.json();
      }
    } catch (e) {
      if (e?.message?.startsWith('HTTP ') && !/HTTP (408|429|5\d\d)/.test(e.message)) throw e;
      const detail = e?.cause?.code || e?.name || e?.message || String(e);
      lastErr = new Error(`${detail} (${url})`);
    } finally {
      clearTimeout(timer);
    }
    if (i < retries) {
      const waitMs = retryAfterMs > 0 ? retryAfterMs : Math.round(1200 * Math.pow(1.7, i));
      await new Promise(res => setTimeout(res, waitMs));
    }
  }
  throw lastErr;
}

export function evaluateHistoricalBenchmark() {
  const data = JSON.parse(fs.readFileSync(HIST_PATH, 'utf8'));
  const vis = { tp: 0, fn: 0, tn: 0, fp: 0 };
  const alrt = { tp: 0, fn: 0, tn: 0, fp: 0 };
  const visMisses = [];
  const alertMisses = [];
  const posScores = [];
  const negScores = [];
  const alertScores = [];
  const fairOnlyScores = [];
  let brierSum = 0;
  let posCount = 0;

  const tiers = [
    { label: '0–17  (Blocked/Quiet)', lo: 0, hi: 17, n: 0, visPos: 0, alrtPos: 0, scoreSum: 0 },
    { label: '18–39 (Fair/Camera)  ', lo: 18, hi: 39, n: 0, visPos: 0, alrtPos: 0, scoreSum: 0 },
    { label: '40–64 (Good)         ', lo: 40, hi: 64, n: 0, visPos: 0, alrtPos: 0, scoreSum: 0 },
    { label: '65–99 (Prime)        ', lo: 65, hi: 99, n: 0, visPos: 0, alrtPos: 0, scoreSum: 0 }
  ];
  const sliceMap = new Map();

  for (const ev of data.events) {
    const sc = api.computeAuroraScore(ev.input);
    const predVis = isPredictedVisible(sc);
    if (ev.expectedVisible && predVis) vis.tp++;
    else if (ev.expectedVisible && !predVis) { vis.fn++; visMisses.push({ type: 'FN', ev, sc }); }
    else if (!ev.expectedVisible && !predVis) vis.tn++;
    else { vis.fp++; visMisses.push({ type: 'FP', ev, sc }); }

    const goesSub = ev.input.substormJumpNt >= 15
      ? { active: true, jumpNt: ev.input.substormJumpNt }
      : { active: false, jumpNt: ev.input.substormJumpNt || 0 };
    const bal = { shockActive: (ev.input.shockJumpNpa || 0) >= 3, etaMin: 35 };
    const alertRes = api.shouldTriggerAuroraAlert({ sc, goesSub, scNext: sc, bal });
    const predAlert = alertRes.fire;
    if (ev.expectedAlert && predAlert) alrt.tp++;
    else if (ev.expectedAlert && !predAlert) { alrt.fn++; alertMisses.push({ type: 'FN', ev, sc, alertRes }); }
    else if (!ev.expectedAlert && !predAlert) alrt.tn++;
    else { alrt.fp++; alertMisses.push({ type: 'FP', ev, sc, alertRes }); }

    // Continuous calibration & separation tracking
    const pProb = sc.total / 99;
    const y = ev.expectedVisible ? 1 : 0;
    brierSum += Math.pow(pProb - y, 2);
    if (ev.expectedVisible) {
      posCount++;
      posScores.push(sc.total);
      if (ev.expectedAlert) alertScores.push(sc.total);
      else fairOnlyScores.push(sc.total);
    } else {
      negScores.push(sc.total);
    }

    const tier = tiers.find(t => sc.total >= t.lo && sc.total <= t.hi);
    if (tier) {
      tier.n++;
      if (ev.expectedVisible) tier.visPos++;
      if (ev.expectedAlert) tier.alrtPos++;
      tier.scoreSum += sc.total;
    }

    const sName = classifyDomainSlice(ev);
    if (!sliceMap.has(sName)) {
      sliceMap.set(sName, { name: sName, tp: 0, fn: 0, tn: 0, fp: 0, posSum: 0, posN: 0, negSum: 0, negN: 0 });
    }
    const sl = sliceMap.get(sName);
    if (ev.expectedVisible) {
      sl.posSum += sc.total; sl.posN++;
      if (predVis) sl.tp++; else sl.fn++;
    } else {
      sl.negSum += sc.total; sl.negN++;
      if (!predVis) sl.tn++; else sl.fp++;
    }
  }

  const N = data.events.length;
  const brier = N ? +(brierSum / N).toFixed(4) : 0;
  const baseRate = N ? posCount / N : 0.5;
  const brierRef = baseRate * (1 - baseRate);
  const bss = brierRef > 0 ? +(1 - brier / brierRef).toFixed(4) : 1;
  const rocAuc = +calcRocAuc(posScores, negScores).toFixed(4);
  const minPos = posScores.length ? Math.min(...posScores) : 0;
  const maxNeg = negScores.length ? Math.max(...negScores) : 0;
  const gapMargin = minPos - maxNeg;
  const meanOf = arr => arr.length ? +(arr.reduce((s, x) => s + x, 0) / arr.length).toFixed(1) : null;

  const slices = [...sliceMap.values()].map(sl => ({
    name: sl.name,
    ...calcMetrics(sl),
    meanPos: sl.posN ? +(sl.posSum / sl.posN).toFixed(1) : null,
    meanNeg: sl.negN ? +(sl.negSum / sl.negN).toFixed(1) : null
  }));

  return {
    visibility: calcMetrics(vis),
    alert: calcMetrics(alrt),
    calibration: {
      brier, bss, rocAuc, minPos, maxNeg, gapMargin,
      meanAlert: meanOf(alertScores),
      meanFairOnly: meanOf(fairOnlyScores),
      meanNeg: meanOf(negScores),
      tiers: tiers.map(t => ({
        label: t.label, n: t.n,
        visRate: t.n ? +(100 * t.visPos / t.n).toFixed(1) : null,
        alertRate: t.n ? +(100 * t.alrtPos / t.n).toFixed(1) : null,
        meanScore: t.n ? +(t.scoreSum / t.n).toFixed(1) : null
      }))
    },
    slices,
    visMisses,
    alertMisses,
    count: N
  };
}

/**
 * Evaluate Pure-L1 geomagnetic storm detection across 30 YEARS (1996–2025, 3 full solar cycles)
 * of REAL NASA GSFC SPDF OMNI2 independent historical geomagnetic storms + matched quiet/northward-Bz controls.
 * Strictly strips ground Kp & Dst (kp: 0, dst: null) — zero circular leakage!
 */
export function evaluateOmni2StormCatalog() {
  if (!fs.existsSync(OMNI2_STORM_PATH)) return null;
  const data = JSON.parse(fs.readFileSync(OMNI2_STORM_PATH, 'utf8'));
  const events = Array.isArray(data.events) ? data.events : [];
  const engPos = [], engNeg = [], nwPos = [], nwNeg = [];
  const byCycle = {};
  const byClass = {};
  let trapTotal = 0, trapRejected = 0;

  for (const ev of events) {
    // Pure L1 solar wind ONLY at Alta Arctic Oval clear dark night (strictly zero Kp/Dst/OVATION input!)
    const sc = api.computeAuroraScore({
      lat: 69.97, lon: 23.27, cloudNow: 0, sunAlt: -20,
      bz: ev.bz, speed: ev.v, kp: 0, ovation: null, hpiGw: null,
      newell: ev.nw,
      preconditionedNewell60: ev.p120,
      preconditionedNewell360: ev.p360,
      preconditionedNewell720: ev.p720,
      sigmaB: ev.sigB, pdyn: ev.pdyn, dst: null, estDstStar: ev.dstS,
      mlt: 0, effMoonPct: 0
    });
    const sEng = sc.total;
    const sNw = ev.nw;
    if (ev.y === 1) { engPos.push(sEng); nwPos.push(sNw); }
    else { engNeg.push(sEng); nwNeg.push(sNw); }

    if (!byCycle[ev.sc]) byCycle[ev.sc] = { ep: [], en: [], np: [], nn: [], storms: 0, controls: 0 };
    const cy = byCycle[ev.sc];
    if (ev.y === 1) { cy.ep.push(sEng); cy.np.push(sNw); cy.storms++; }
    else { cy.en.push(sEng); cy.nn.push(sNw); cy.controls++; }

    if (!byClass[ev.cls]) byClass[ev.cls] = { n: 0, detected: 0, sumScore: 0 };
    const cl = byClass[ev.cls];
    cl.n++;
    cl.sumScore += sEng;
    if (ev.y === 1 && sEng >= 40) cl.detected++;
    if (ev.y === 0 && sEng < 40) cl.detected++;

    if (ev.cls === 'NorthBz-Trap') {
      trapTotal++;
      if (sEng < 40) trapRejected++;
    }
  }

  const rocEng = +calcRocAuc(engPos, engNeg).toFixed(4);
  const rocNw = +calcRocAuc(nwPos, nwNeg).toFixed(4);
  const cycles = Object.entries(byCycle).map(([sc, c]) => ({
    cycle: sc,
    storms: c.storms,
    controls: c.controls,
    engAuc: +calcRocAuc(c.ep, c.en).toFixed(4),
    rawNwAuc: +calcRocAuc(c.np, c.nn).toFixed(4),
    deltaAuc: +(calcRocAuc(c.ep, c.en) - calcRocAuc(c.np, c.nn)).toFixed(4)
  }));
  const severeClasses = ['G3', 'G4', 'G5'];
  const sevTotal = severeClasses.reduce((s, k) => s + (byClass[k]?.n || 0), 0);
  const sevDetected = severeClasses.reduce((s, k) => s + (byClass[k]?.detected || 0), 0);

  return {
    source: data.source,
    yearsCovered: data.summary?.yearsCovered || '1996-2025',
    scannedHours: data.totalArchiveHoursScanned || 0,
    storms: engPos.length,
    controls: engNeg.length,
    rocEng,
    rocNw,
    deltaAuc: +(rocEng - rocNw).toFixed(4),
    cycles,
    byClass,
    severeRecall: sevTotal ? sevDetected / sevTotal : 1,
    sevDetected,
    sevTotal,
    trapSpecificity: trapTotal ? trapRejected / trapTotal : 1,
    trapRejected,
    trapTotal
  };
}

export function evaluateAstronomyBenchmark() {
  const data = JSON.parse(fs.readFileSync(ASTRO_PATH, 'utf8'));
  const rows = [];
  for (const cp of data.checkpoints) {
    const dt = new Date(cp.utc);
    const predSun = api.computeSolarElevation(dt, cp.lat, cp.lon);
    const moon = api.getMoonState(dt, cp.lat, cp.lon);
    const sunErr = Math.abs(predSun - cp.jplSunAltDeg);
    const moonAltErr = Math.abs(moon.altDeg - cp.jplMoonAltDeg);
    const moonPctErr = Math.abs(moon.pct - cp.jplMoonIllumPct);
    rows.push({
      id: cp.id,
      sunPred: +predSun.toFixed(3), sunRef: cp.jplSunAltDeg, sunErr: +sunErr.toFixed(3),
      moonAltPred: +moon.altDeg.toFixed(3), moonAltRef: cp.jplMoonAltDeg, moonAltErr: +moonAltErr.toFixed(3),
      moonPctPred: moon.pct, moonPctRef: cp.jplMoonIllumPct, moonPctErr: +moonPctErr.toFixed(2)
    });
  }
  const stat = key => {
    const vals = rows.map(r => r[key]);
    const maxVal = Math.max(...vals);
    const meanVal = vals.reduce((s, v) => s + v, 0) / vals.length;
    const worst = rows.find(r => r[key] === maxVal);
    return { max: +maxVal.toFixed(3), mae: +meanVal.toFixed(3), worstId: worst?.id };
  };
  return {
    source: data.source,
    count: rows.length,
    sunAlt: stat('sunErr'),
    moonAlt: stat('moonAltErr'),
    moonIllum: stat('moonPctErr'),
    rows
  };
}

export async function evaluateLiveCrossCheck() {
  const hdrs = { 'User-Agent': 'NordicAuroraRadar-Benchmark/2.0 (https://github.com/ohwhatif/nordic-aurora-radar)' };
  const CITIES = [
    { name: 'Alta', lat: 69.9689, lon: 23.2716, tz: 'Europe/Oslo' },
    { name: 'Tromsø', lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo' },
    { name: 'Abisko', lat: 68.3495, lon: 18.8312, tz: 'Europe/Stockholm' },
    { name: 'Kirkenes', lat: 69.7271, lon: 30.0458, tz: 'Europe/Oslo' },
    { name: 'Rovaniemi', lat: 66.5039, lon: 25.7294, tz: 'Europe/Helsinki' }
  ];
  const now = new Date();
  const [kp1m, kp3h, ov, mag] = await Promise.all([
    fetchJsonRetry('https://services.swpc.noaa.gov/json/planetary_k_index_1m.json', hdrs),
    fetchJsonRetry('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json', hdrs),
    fetchJsonRetry('https://services.swpc.noaa.gov/json/ovation_aurora_latest.json', hdrs),
    fetchJsonRetry('https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json', hdrs)
  ]);
  const kp1Obj = api.parseLatestKp(kp1m);
  const kp3Obj = api.parseLatestKp(kp3h);
  const magS = api.parseMagSeries(mag, 180);
  const lagMin = magS.length ? api.computeDataLagMin(magS[magS.length - 1].time_tag, now.getTime()) : null;
  const ovCoords = Array.isArray(ov?.coordinates) ? ov.coordinates.length : 0;

  // Fetch cities sequentially (2 concurrent requests per city) to respect MET Norway / Open-Meteo rate limits
  const cityChecks = [];
  const cityErrors = [];
  for (const c of CITIES) {
    try {
      const [metJ, omJ] = await Promise.all([
        fetchJsonRetry(`https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${c.lat}&lon=${c.lon}`, hdrs),
        fetchJsonRetry(`https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lon}&hourly=temperature_2m,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,precipitation,weather_code,visibility&timezone=auto&timeformat=unixtime&forecast_days=2`, hdrs)
      ]);
      const metHrs = api.parseMetNorwayHourly12(metJ, c.lat, c.lon, c.tz, now);
      const omHrs = api.parseOpenMeteoHourly12(omJ.hourly, c.lat, c.lon, c.tz, now, omJ.utc_offset_seconds);
      const cons = api.evaluateCloudConsensus(metHrs, omHrs);
      const metT = +(metHrs.slice(0, 3).reduce((s, h) => s + h.temp, 0) / 3).toFixed(1);
      const omT = +(omHrs.slice(0, 3).reduce((s, h) => s + h.temp, 0) / 3).toFixed(1);
      cityChecks.push({
        name: c.name,
        metCloud3h: cons?.metAvg3h ?? null,
        omCloud3h: cons?.omAvg3h ?? null,
        cloudDiff: cons?.diffPct ?? null,
        consensus: cons?.level ?? 'unknown',
        metTemp3h: metT,
        omTemp3h: omT,
        tempDiff: +Math.abs(metT - omT).toFixed(1)
      });
    } catch (e) {
      cityErrors.push(`${c.name}: ${e.message}`);
    }
  }
  if (cityChecks.length < 4) {
    throw new Error(`Only ${cityChecks.length}/${CITIES.length} cities succeeded (${cityErrors.join('; ')})`);
  }

  return {
    kp1m: kp1Obj?.kp ?? null,
    kp3h: kp3Obj?.kp ?? null,
    kpDiff: (kp1Obj && kp3Obj) ? +Math.abs(kp1Obj.kp - kp3Obj.kp).toFixed(2) : null,
    ovGridPoints: ovCoords,
    noaaMagLagMin: lagMin,
    cityChecks,
    cityErrors
  };
}

export function evaluateLedgerAndCeilometerAudit() {
  const ledgerPath = path.join(__dirname, '..', 'verification', 'ledger.json');
  const traps = [
    {
      id: 'cavok_clears_low_stratus',
      ok: (() => {
        const obs = api.parseMetarSkyCover([], [], '', 'ENTC 300020Z 22010KT CAVOK 01/M01 Q1012');
        const fus = api.assimilateMetarNowcast([{ block: 86, clear: 14, cloudLow: 85, cloudMid: 5, cloudHigh: 0 }], { ...obs, ageMin: 10, source: 'MET Norway' }, 4);
        return Boolean(obs?.clearScope === 'below-5000ft' && fus.applied && fus.fusedCloud0 <= 42);
      })()
    },
    {
      id: 'cavok_preserves_mid_altostratus',
      ok: (() => {
        const obs = api.parseMetarSkyCover([], [], '', 'ENTC 300020Z 22010KT CAVOK 01/M01 Q1012');
        const fus = api.assimilateMetarNowcast([{ block: 74, clear: 26, cloudLow: 0, cloudMid: 95, cloudHigh: 80 }], { ...obs, ageMin: 10, source: 'MET Norway' }, 4);
        return Boolean(fus.applied && fus.fusedCloud0 >= 68);
      })()
    },
    {
      id: 'nsc_preserves_mid_altostratus',
      ok: (() => {
        const obs = api.parseMetarSkyCover([], [], '', 'ENAT 040320Z 18008KT 9999 NSC M02/M04 Q1010');
        const fus = api.assimilateMetarNowcast([{ block: 72, clear: 28, cloudLow: 0, cloudMid: 92, cloudHigh: 75 }], { ...obs, ageMin: 10, source: 'MET Norway' }, 3);
        return Boolean(obs?.clearScope === 'below-5000ft' && fus.applied && fus.fusedCloud0 >= 66);
      })()
    },
    {
      id: 'ncd_clears_low_keeps_cirrus',
      ok: (() => {
        const obs = api.parseMetarSkyCover([], [], '', 'EFRO 040320Z AUTO 01005KT 9999 NCD M05/M07 Q1015');
        const fus = api.assimilateMetarNowcast([{ block: 84, clear: 16, cloudLow: 80, cloudMid: 0, cloudHigh: 80 }], { ...obs, ageMin: 10, source: 'IEM' }, 5);
        return Boolean(obs?.clearScope === 'ceilometer-12kft' && fus.applied && fus.sensorObs >= 20 && fus.fusedCloud0 < 55);
      })()
    },
    {
      id: 'tempo_cavok_never_overwrites_ovc',
      ok: (() => {
        const obs = api.parseMetarSkyCover([], [], '', 'ENTC 300020Z 22014KT 9999 OVC015 01/M01 Q1002 TEMPO CAVOK');
        return Boolean(obs && obs.effCloud === 100 && obs.skyCode === 'OVC');
      })()
    },
    {
      id: 'vv_obscured_whiteout_100pct',
      ok: (() => {
        const obs = api.parseMetarSkyCover([], [], '', 'CYZF 242100Z 02008KT 1/2SM SN VV/// M10/M10');
        return Boolean(obs && obs.effCloud === 100 && obs.skyCode === 'VV');
      })()
    },
    {
      id: 'bma_cavok_never_overweights_clear_over_altostratus',
      ok: (() => {
        const obs = api.parseMetarSkyCover([], [], '', 'ENTC 040320Z 18006KT CAVOK M03/M06 Q1012');
        const bmaIn = api.resolveBmaComparableInputs(
          { block: 90, cloudLow: 0, cloudMid: 90, cloudHigh: 0 },
          { block: 5, cloudLow: 0, cloudMid: 5, cloudHigh: 0 },
          obs
        );
        const w2 = bmaIn ? api.computeAdaptiveBmaWeight(bmaIn.m1, bmaIn.m2, bmaIn.obs, 4, 10) : null;
        return Boolean(w2 === null || w2 <= 0.55);
      })()
    },
    {
      id: 'active_snow_fog_floor_never_dilutes_clear',
      ok: (() => {
        const obs = api.parseMetarSkyCover([], [], '+SN FZFG', 'ENTC 040320Z 01012KT 0400 +SN FZFG OVC005 M04/M04 Q1001');
        const fus = api.assimilateMetarNowcast([{ block: 15, clear: 85, cloudLow: 15, cloudMid: 0, cloudHigh: 0 }], { ...obs, ageMin: 12, source: 'IEM' }, 4);
        return Boolean(fus.applied && fus.fusedCloud0 >= 78);
      })()
    },
    {
      id: 'dst_main_phase_vs_quiet_recovery_guard',
      ok: (() => {
        const mainPhase = api.computeAuroraScore({ lat: 55.95, lon: -3.19, cloudNow: 10, sunAlt: -20, bz: -8, speed: 520, kp: 4.0, ovation: 10, dst: -85, mlt: 23.5 });
        const quietRec = api.computeAuroraScore({ lat: 55.95, lon: -3.19, cloudNow: 10, sunAlt: -20, bz: 4, speed: 360, kp: 1.5, ovation: 2, dst: -65, mlt: 23.5 });
        return Boolean(mainPhase.total >= 35 && quietRec.total === 0);
      })()
    },
    {
      id: 'ground_substorm_bay_drop_while_kp_lags',
      ok: (() => {
        const sc = api.computeAuroraScore({ lat: 69.05, lon: 20.79, cloudNow: 20, sunAlt: -22, bz: -3, speed: 420, kp: 1.5, ovation: 25, substormJumpNt: 45, mlt: 23.5 });
        const al = api.shouldTriggerAuroraAlert({ sc, fmiMag: { active: true, level: 'high', bayDropNt: 185 }, sensitivity: 'strong' });
        return Boolean(sc.auroraScore >= 50 && al.fire && (al.reason === 'substorm' || al.reason === 'score'));
      })()
    }
  ];

  let ledgerSummary = null;
  if (fs.existsSync(ledgerPath)) {
    const L = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    const cg = Array.isArray(L.cloudGraded) ? L.cloudGraded : [];
    const l1 = Array.isArray(L.l1Graded) ? L.l1Graded : [];
    const cloudLayeredMae = cg.length ? +(cg.reduce((a, r) => a + Math.abs(r.effCloud - r.obsCloud), 0) / cg.length).toFixed(1) : null;
    const cloudRawMae = cg.length ? +(cg.reduce((a, r) => a + Math.abs(r.rawTotal - r.obsCloud), 0) / cg.length).toFixed(1) : null;
    const byBin = new Map(l1.map(x => [x.bin30, x]));
    const instPos = [], instNeg = [], pre60Pos = [], pre60Neg = [], pre90Pos = [], pre90Neg = [], pre120Pos = [], pre120Neg = [];
    for (const x of l1) {
      // Gap-aware exponential preconditioning (only uses real prior bins; never smears x.newell across dropouts)
      const calcGapAware = (weights) => {
        let ws = 0, ns = 0;
        weights.forEach((w, k) => {
          const rec = byBin.get(x.bin30 - k);
          if (rec && Number.isFinite(rec.newell)) { ws += w; ns += rec.newell * w; }
        });
        return ws > 0 ? ns / ws : x.newell;
      };
      const pre60 = calcGapAware([0.55, 0.30, 0.15]);
      const pre90 = calcGapAware([0.42, 0.27, 0.18, 0.13]);
      const pre120 = calcGapAware([0.34, 0.24, 0.18, 0.13, 0.11]);
      if (x.hp30 >= 4.0) { instPos.push(x.newell); pre60Pos.push(pre60); pre90Pos.push(pre90); pre120Pos.push(pre120); }
      else { instNeg.push(x.newell); pre60Neg.push(pre60); pre90Neg.push(pre90); pre120Neg.push(pre120); }
    }
    const instAuc = (instPos.length >= 5 && instNeg.length >= 5) ? +calcRocAuc(instPos, instNeg).toFixed(4) : null;
    const pre60Auc = (pre60Pos.length >= 5 && pre60Neg.length >= 5) ? +calcRocAuc(pre60Pos, pre60Neg).toFixed(4) : null;
    const pre90Auc = (pre90Pos.length >= 5 && pre90Neg.length >= 5) ? +calcRocAuc(pre90Pos, pre90Neg).toFixed(4) : null;
    const pre120Auc = (pre120Pos.length >= 5 && pre120Neg.length >= 5) ? +calcRocAuc(pre120Pos, pre120Neg).toFixed(4) : null;
    ledgerSummary = {
      cloudN: cg.length, cloudLayeredMae, cloudRawMae,
      l1N: l1.length, l1Active: instPos.length, instAuc, pre60Auc, pre90Auc, pre120Auc
    };
  }
  return { traps, ledgerSummary };
}

/**
 * Deterministic 5,000-trial stratified Monte-Carlo Physics Fuzzer:
 * Verifies universal invariants across all 9 space-weather & weather drivers, polar night / midnight sun /
 * equator / antimeridian (±180°), monotonicity in cloudNow & Kp, bounded [0..99], zero NaN, and strict
 * 3-tier alert inclusion (strong => standard => sensitive).
 */
export function evaluatePhysicsMonteCarloFuzzer(trials = 5000) {
  let seed = 0x51a7c3d1;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const latBands = [
    () => 65 + rnd() * 24,      // Arctic & polar night
    () => 48 + rnd() * 17,      // Sub-auroral / mid-lat NH
    () => -30 + rnd() * 60,     // Low-lat / equator
    () => -78 + rnd() * 38      // Southern Hemisphere / Antarctic
  ];
  const lonBands = [
    () => -180 + rnd() * 360,
    () => (rnd() < 0.5 ? 179.9 : -179.9) + (rnd() - 0.5) * 0.2 // Antimeridian ±180°
  ];

  const violations = [];
  for (let i = 0; i < trials; i++) {
    const lat = latBands[i % latBands.length]();
    const lon = Math.max(-180, Math.min(180, lonBands[i % 5 === 0 ? 1 : 0]()));
    const cloudNow = Math.round(rnd() * 100);
    const sunAlt = pick([-35, -18, -10, -5.5, -4.0, -3.9, 0, 18, 45]);
    const kp = +(rnd() * 9).toFixed(2);
    const bz = +(-28 + rnd() * 38).toFixed(1);
    const speed = Math.round(280 + rnd() * 720);
    const ovation = rnd() < 0.15 ? null : Math.round(rnd() * 100);
    const hpiGw = rnd() < 0.15 ? null : Math.round(rnd() * 220);
    const newell = Math.round(rnd() * 35000);
    const preconditionedNewell60 = rnd() < 0.2 ? null : Math.round(rnd() * 28000);
    const substormJumpNt = rnd() < 0.7 ? 0 : Math.round(rnd() * 80);
    const pdyn = rnd() < 0.3 ? null : +(rnd() * 18).toFixed(1);
    const shockJumpNpa = rnd() < 0.75 ? 0 : +(rnd() * 10).toFixed(1);
    const dst = rnd() < 0.3 ? null : Math.round(-350 + rnd() * 370);
    const mlt = +(rnd() * 24).toFixed(2);
    const effMoonPct = Math.round(rnd() * 100);

    const baseArgs = {
      lat, lon, cloudNow, sunAlt, bz, speed, kp, ovation, hpiGw,
      newell, preconditionedNewell60, substormJumpNt, pdyn, shockJumpNpa, dst, mlt, effMoonPct
    };
    const sc = api.computeAuroraScore(baseArgs);

    // 1. Finite & strict domain bounds
    if (!Number.isFinite(sc.total) || sc.total < 0 || sc.total > 99 ||
        !Number.isFinite(sc.skyScore) || !Number.isFinite(sc.auroraScore) || !Number.isFinite(sc.darkScore)) {
      violations.push(`trial=${i}: non-finite or out-of-bounds score (${JSON.stringify(sc)})`);
      break;
    }
    // 2. Daylight hard gate (sunAlt >= -4° -> total === 0)
    if (sunAlt >= -4 && sc.total !== 0) {
      violations.push(`trial=${i}: daylight leak sunAlt=${sunAlt} total=${sc.total}`);
      break;
    }
    // 3. Monotonicity in cloud cover (more clouds must NEVER increase total score)
    if (cloudNow <= 85) {
      const scCloudier = api.computeAuroraScore({ ...baseArgs, cloudNow: Math.min(100, cloudNow + 15) });
      if (scCloudier.total > sc.total) {
        violations.push(`trial=${i}: cloud monotonicity violated (${cloudNow}%->${sc.total} vs +15%->${scCloudier.total})`);
        break;
      }
    }
    // 4. Monotonicity in Kp (higher Kp must NEVER decrease total score)
    if (kp <= 7.5) {
      const scMoreKp = api.computeAuroraScore({ ...baseArgs, kp: +(kp + 1.5).toFixed(2) });
      if (scMoreKp.total < sc.total) {
        violations.push(`trial=${i}: Kp monotonicity violated (Kp=${kp}->${sc.total} vs +1.5->${scMoreKp.total})`);
        break;
      }
    }
    // 5. Strict 3-tier alert nesting (strong => standard => sensitive)
    const scNext = api.computeAuroraScore({ ...baseArgs, sunAlt: Math.min(sunAlt, -10), kp: Math.min(9, kp + 0.5) });
    const fmiMag = rnd() < 0.7 ? null : { active: true, level: rnd() < 0.5 ? 'high' : 'moderate', bayDropNt: Math.round(rnd() * 250) };
    const goesSub = rnd() < 0.7 ? null : { active: true, jumpNt: Math.round(rnd() * 60) };
    const bal = { shockActive: shockJumpNpa >= 3.0, etaMin: 35 };
    const aStrong = api.shouldTriggerAuroraAlert({ sc, goesSub, fmiMag, scNext, bal, sensitivity: 'strong' });
    const aStd = api.shouldTriggerAuroraAlert({ sc, goesSub, fmiMag, scNext, bal, sensitivity: 'standard' });
    const aSens = api.shouldTriggerAuroraAlert({ sc, goesSub, fmiMag, scNext, bal, sensitivity: 'sensitive' });
    if ((aStrong.fire && !aStd.fire) || (aStd.fire && !aSens.fire)) {
      violations.push(`trial=${i}: alert nesting violated (strong=${aStrong.fire}/${aStrong.reason}, std=${aStd.fire}/${aStd.reason}, sens=${aSens.fire}/${aSens.reason})`);
      break;
    }
  }
  return { trials, violations };
}

// CLI Runner
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const hist = evaluateHistoricalBenchmark();
  const omni30 = evaluateOmni2StormCatalog();
  const astro = evaluateAstronomyBenchmark();

  console.log('\n====================================================================');
  console.log('  NORDIC AURORA RADAR — REGRESSION & EPHEMERIS SANITY REPORT');
  console.log('====================================================================\n');

  console.log(`[1A] Curated Multi-Hazard Edge-Case Scenarios (${hist.count} Cases — Trap & Boundary Guardrails)`);
  const v = hist.visibility;
  const cal = hist.calibration;
  console.log(`  Visibility Confusion Matrix : TP=${v.tp}  FN=${v.fn}  TN=${v.tn}  FP=${v.fp}`);
  console.log(`  Recall (Sensitivity)        : ${pct(v.tp, v.tp + v.fn)}  (False Negative Rate: ${pct(v.fn, v.tp + v.fn)})`);
  console.log(`  Specificity (Trap Rejection): ${pct(v.tn, v.tn + v.fp)}  (False Positive Rate: ${pct(v.fp, v.tn + v.fp)})`);
  console.log(`  Precision / F1 / Accuracy   : ${pct(v.tp, v.tp + v.fp)} / ${(v.f1 * 100).toFixed(1)}% / ${pct(v.tp + v.tn, v.total)}`);
  console.log(`  MCC / ROC-AUC / Brier (BSS) : MCC=${v.mcc.toFixed(4)} | AUC=${cal.rocAuc.toFixed(4)} | BS=${cal.brier} (BSS=${cal.bss})`);
  console.log(`  Score Tier Separation       : Alert mean=${cal.meanAlert} | Fair-only mean=${cal.meanFairOnly} | Neg mean=${cal.meanNeg} | Gap(minPos-maxNeg)=${cal.minPos}-${cal.maxNeg} (+${cal.gapMargin})`);
  if (hist.visMisses.length) {
    console.log('  Visibility Misclassifications:');
    for (const m of hist.visMisses) {
      console.log(`    - [${m.type}] ${m.ev.id} (${m.ev.city}): total=${m.sc.total}, aur=${m.sc.auroraScore}, sky=${m.sc.skyScore}, grade=${m.sc.grade}`);
    }
  }

  const a = hist.alert;
  console.log(`\n  Alert Engine Matrix         : TP=${a.tp}  FN=${a.fn}  TN=${a.tn}  FP=${a.fp}`);
  console.log(`  Alert Recall / Spec / MCC   : ${pct(a.tp, a.tp + a.fn)} / ${pct(a.tn, a.tn + a.fp)} / MCC=${a.mcc.toFixed(4)} (Acc: ${pct(a.tp + a.tn, a.total)})`);
  if (hist.alertMisses.length) {
    console.log('  Alert Misclassifications:');
    for (const m of hist.alertMisses) {
      console.log(`    - [${m.type}] ${m.ev.id} (${m.ev.city}): total=${m.sc.total}, fire=${m.alertRes.fire}, reason=${m.alertRes.reason}`);
    }
  }

  console.log('\n  Ordinal Score-Tier Reliability Table:');
  console.log('  Tier                  |  N | MeanScore | Emp. Vis % | Emp. Alert %');
  console.log('  ----------------------+----+-----------+------------+-------------');
  for (const t of cal.tiers) {
    console.log(
      `  ${t.label} | ${String(t.n).padStart(2)} | ${String(t.meanScore ?? '--').padStart(9)} | ${String(t.visRate !== null ? t.visRate + '%' : '--').padStart(10)} | ${String(t.alertRate !== null ? t.alertRate + '%' : '--').padStart(12)}`
    );
  }

  console.log('\n  Stratified Domain Breakdown:');
  console.log('  Domain Slice             |  N | TP/FN/TN/FP | Recall |  Spec  | MeanPos | MeanNeg');
  console.log('  -------------------------+----+-------------+--------+--------+---------+--------');
  for (const s of hist.slices) {
    const rec = s.tp + s.fn ? pct(s.tp, s.tp + s.fn) : '   --';
    const spec = s.tn + s.fp ? pct(s.tn, s.tn + s.fp) : '   --';
    const mat = `${s.tp}/${s.fn}/${s.tn}/${s.fp}`;
    console.log(
      `  ${s.name.padEnd(24)} | ${String(s.total).padStart(2)} | ${mat.padStart(11)} | ${rec.padStart(6)} | ${spec.padStart(6)} | ${String(s.meanPos ?? '--').padStart(7)} | ${String(s.meanNeg ?? '--').padStart(7)}`
    );
  }

  if (omni30) {
    console.log(`\n[1B] 30-Year Real NASA OMNI2 Historical Storm Catalog (${omni30.yearsCovered}, ${omni30.scannedHours.toLocaleString()}h scanned — Pure-L1 Blind, Zero Kp/Dst Input)`);
    console.log(`  Independent Real Storms     : ${omni30.storms} storms (G1–G5) vs ${omni30.controls} matched quiet/NorthBz-trap controls`);
    console.log(`  Pure-L1 Storm ROC-AUC       : Engine=${omni30.rocEng.toFixed(4)} vs Raw Instant Newell=${omni30.rocNw.toFixed(4)} (Δ=+${omni30.deltaAuc.toFixed(4)})`);
    console.log(`  G3–G5 Severe Storm Recall   : ${pct(omni30.sevDetected, omni30.sevTotal)} (${omni30.sevDetected}/${omni30.sevTotal}) | High-Speed NorthBz-Trap Rejection: ${pct(omni30.trapRejected, omni30.trapTotal)} (${omni30.trapRejected}/${omni30.trapTotal})`);
    for (const c of omni30.cycles) {
      console.log(`    Solar Cycle ${c.cycle} (${String(c.storms).padStart(3)} storms) : Engine AUC=${c.engAuc.toFixed(4)} vs Raw Newell=${c.rawNwAuc.toFixed(4)} (Δ=${c.deltaAuc >= 0 ? '+' : ''}${c.deltaAuc.toFixed(4)})`);
    }
  }

  console.log(`\n[2] Independent Astronomy Ephemeris Audit (${astro.count} NASA JPL Horizons DE441 Checkpoints)`);
  console.log(`  Solar Elevation Error       : MAE=${astro.sunAlt.mae}°  Max=${astro.sunAlt.max}° (worst: ${astro.sunAlt.worstId})`);
  console.log(`  Lunar Elevation Error       : MAE=${astro.moonAlt.mae}°  Max=${astro.moonAlt.max}° (worst: ${astro.moonAlt.worstId})`);
  console.log(`  Lunar Illumination Error    : MAE=${astro.moonIllum.mae}%  Max=${astro.moonIllum.max}% (worst: ${astro.moonIllum.worstId})`);

  // Telemetry spike rejection check (interior AND tail spike!)
  const quietWithSpike = Array.from({ length: 80 }, (_, i) => ({
    time_tag: new Date(Date.parse('2026-11-24T20:00:00Z') + i * 60000).toISOString().slice(0, 19),
    bz: (i === 65 || i === 79) ? -45.0 : 1.0,
    by: 0.5
  }));
  const balSpike = api.computeBallisticCoupling(quietWithSpike, 400);
  console.log(`\n[3] Telemetry Robustness (Interior + Latest-Tail 1-min -45 nT Sensor Spike Rejection)`);
  console.log(`  Filtered incoming Bz (true +1.0 nT): ${balSpike.nextBz} nT | cleanLatestBz: ${balSpike.cleanLatestBz} nT`);

  const realAudit = evaluateLedgerAndCeilometerAudit();
  const trapsPassed = realAudit.traps.filter(t => t.ok).length;
  console.log(`\n[4] End-to-End Pipeline Trap Matrix & Real-World Rolling Ledger Replay`);
  console.log(`  Pipeline Physics Traps         : ${trapsPassed}/${realAudit.traps.length} passed (${realAudit.traps.filter(t => !t.ok).map(t => t.id).join(', ') || 'all clean'})`);
  if (realAudit.ledgerSummary) {
    const ls = realAudit.ledgerSummary;
    console.log(`  Live Ledger Cloud (n=${ls.cloudN})      : Layered MAE=${ls.cloudLayeredMae}% vs Raw Total=${ls.cloudRawMae}% (gain=${(ls.cloudRawMae - ls.cloudLayeredMae).toFixed(1)} pts)`);
    console.log(`  Live Ledger L1 (n=${ls.l1N}, act=${ls.l1Active}) : Instant AUC=${ls.instAuc} -> Pre60 AUC=${ls.pre60Auc} -> Pre90 AUC=${ls.pre90Auc} -> Pre120 AUC=${ls.pre120Auc}`);
  }

  const fuzz = evaluatePhysicsMonteCarloFuzzer(5000);
  console.log(`\n[5] Stratified Monte-Carlo Physics Fuzzer (${fuzz.trials.toLocaleString()} Trials, 9 Drivers, ±180°/Polar/Equator)`);
  console.log(`  Invariant Violations           : ${fuzz.violations.length} (Bounds, Daylight Gate, Cloud/Kp Monotonicity, 3-Tier Alert Nesting)`);

  let liveFailed = false;
  if (process.env.LIVE_TEST === '1') {
    console.log('\n[6] Live Multi-Source Cross-Validation (5 Nordic Cities + NOAA)');
    try {
      const live = await evaluateLiveCrossCheck();
      console.log(`  NOAA Kp 1m vs 3h            : 1m=${live.kp1m} vs 3h=${live.kp3h} (|Δ|=${live.kpDiff})`);
      console.log(`  NOAA OVATION Grid / Mag Lag : ${live.ovGridPoints} grid pts | RTSW lag=${live.noaaMagLagMin} min`);
      console.log('  City        | MET 3h Cloud | OM 3h Cloud | |ΔCloud| | Consensus | MET Temp | OM Temp | |ΔTemp|');
      console.log('  ------------+--------------+-------------+----------+-----------+----------+---------+--------');
      for (const c of live.cityChecks) {
        console.log(
          `  ${c.name.padEnd(11)} | ${String(c.metCloud3h + '%').padStart(12)} | ${String(c.omCloud3h + '%').padStart(11)} | ${String(c.cloudDiff + '%').padStart(8)} | ${c.consensus.padEnd(9)} | ${String(c.metTemp3h + '°C').padStart(8)} | ${String(c.omTemp3h + '°C').padStart(7)} | ${String(c.tempDiff + '°C').padStart(6)}`
        );
      }
    } catch (e) {
      liveFailed = true;
      console.error('  Live cross-check error:', e.message);
    }
  }

  console.log('\n====================================================================\n');

  // Strict quality & calibration gate assertions
  const failed = [];
  if (v.fn > 0) failed.push(`Visibility FNR > 0 (${v.fn} false negatives)`);
  if (v.accuracy < 0.95) failed.push(`Visibility accuracy ${(v.accuracy * 100).toFixed(1)}% < 95%`);
  if (v.mcc < 0.90) failed.push(`Visibility MCC ${v.mcc.toFixed(3)} < 0.90`);
  if (a.mcc < 0.88) failed.push(`Alert MCC ${a.mcc.toFixed(3)} < 0.88`);
  if (cal.rocAuc < 0.98) failed.push(`ROC-AUC ${cal.rocAuc} < 0.98`);
  if (cal.brier > 0.14) failed.push(`Brier score ${cal.brier} > 0.14`);
  if (cal.bss < 0.45) failed.push(`Brier skill score ${cal.bss} < 0.45`);
  for (const s of hist.slices) {
    if (s.fn > 0) failed.push(`Slice "${s.name}" has ${s.fn} false negative(s)`);
    if (s.accuracy < 0.90) failed.push(`Slice "${s.name}" accuracy ${(s.accuracy * 100).toFixed(1)}% < 90%`);
  }
  if (!omni30 || omni30.storms < 500) {
    failed.push(`30-year NASA OMNI2 storm catalog missing or < 500 independent storms (got ${omni30?.storms ?? 0})`);
  } else {
    if (omni30.rocEng < 0.95) failed.push(`30-yr OMNI2 Pure-L1 Storm ROC-AUC ${omni30.rocEng} < 0.95`);
    if (omni30.deltaAuc <= 0.01) failed.push(`30-yr OMNI2 engine did not materially beat Raw Instant Newell (Δ=${omni30.deltaAuc})`);
    for (const c of omni30.cycles) {
      if (c.engAuc <= c.rawNwAuc) failed.push(`Solar Cycle ${c.cycle} Pure-L1 AUC (${c.engAuc}) did not beat Raw Newell (${c.rawNwAuc})`);
    }
    if (omni30.severeRecall < 0.95) failed.push(`30-yr G3–G5 Severe Storm Recall ${(omni30.severeRecall * 100).toFixed(1)}% < 95%`);
    if (omni30.trapSpecificity < 0.85) failed.push(`30-yr High-Speed NorthBz-Trap Rejection ${(omni30.trapSpecificity * 100).toFixed(1)}% < 85%`);
  }
  if (astro.sunAlt.max > 0.15) failed.push(`Solar elevation max error ${astro.sunAlt.max}° > 0.15°`);
  if (astro.moonAlt.max > 2.0) failed.push(`Lunar elevation max error ${astro.moonAlt.max}° > 2.0°`);
  if (astro.moonIllum.max > 2.0) failed.push(`Lunar illumination max error ${astro.moonIllum.max}% > 2.0%`);
  if (Math.abs(balSpike.nextBz - 1.0) > 0.05 || Math.abs(balSpike.cleanLatestBz - 1.0) > 0.05) {
    failed.push(`Spike filter failed: nextBz=${balSpike.nextBz}, cleanLatestBz=${balSpike.cleanLatestBz}`);
  }
  for (const tr of realAudit.traps) {
    if (!tr.ok) failed.push(`Pipeline trap failed: ${tr.id}`);
  }
  if (fuzz.violations.length) {
    failed.push(`Monte-Carlo Physics Fuzzer failed: ${fuzz.violations[0]}`);
  }
  if (realAudit.ledgerSummary) {
    const ls = realAudit.ledgerSummary;
    if (ls.cloudN >= 30 && ls.cloudLayeredMae >= ls.cloudRawMae) {
      failed.push(`Real ledger Layered MAE (${ls.cloudLayeredMae}%) did not beat Raw Total (${ls.cloudRawMae}%)`);
    }
    if (ls.instAuc !== null && ls.instAuc < 0.80) {
      failed.push(`Real ledger L1 ROC-AUC (${ls.instAuc}) fell below 0.80`);
    }
    if (ls.instAuc !== null && ls.pre60Auc !== null && ls.pre60Auc < ls.instAuc) {
      failed.push(`60m preconditioned Newell AUC (${ls.pre60Auc}) did not improve over instant (${ls.instAuc})`);
    }
    if (ls.pre60Auc !== null && ls.pre90Auc !== null && ls.pre90Auc < ls.instAuc) {
      failed.push(`90m preconditioned Newell AUC (${ls.pre90Auc}) regressed below instant (${ls.instAuc})`);
    }
    if (ls.pre120Auc !== null && ls.instAuc !== null && ls.pre120Auc < ls.instAuc) {
      failed.push(`120m preconditioned Newell AUC (${ls.pre120Auc}) regressed below instant (${ls.instAuc})`);
    }
  }
  if (liveFailed) failed.push('Live cross-check failed');

  if (failed.length) {
    console.error('BENCHMARK QUALITY GATE FAILED:', failed.join('; '));
    process.exit(1);
  }
}
