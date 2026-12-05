/**
 * Daily Automated 30-Day Independent Instrument Verification Scorecard Generator
 *
 * Blind, zero-circularity scientific verification against independent public instruments:
 *   1. Cloud Forecast Audit (9 Global Aurora Airports):
 *      - Independent ground truth: AviationWeather.gov / IEM official airport METAR laser ceilometers
 *      - Evaluated model: RAW layered effective cloud (MET Norway 2.5 km + Open-Meteo dual-model,
 *        strictly BEFORE any METAR assimilation -> zero target leakage) vs Raw Total Cloud baseline
 *      - Prospective rolling ledger (verification/ledger.json): locks +3h / +6h / +12h forecasts
 *        at t0 and grades them prospectively on subsequent runs against historical IEM METAR
 *        alongside Naive Persistence (obs(t0)).
 *   2. Geomagnetic Activity Audit (30-Day Rolling):
 *      - Independent ground truth: GFZ Potsdam 30-minute Hp30 index (rolling 30 days)
 *      - Evaluated predictor: Pure L1 solar-wind Newell coupling (strictly stripping Kp & Dst!)
 *      - Enforces strict small-sample guard (<5 active events -> rocAuc: null, never inflated).
 *
 * Atomic publish: NEVER overwrites verification/latest.json if upstream feeds fail or yield NaN.
 * Run: node scripts/generate-verification-scorecard.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns';
import { fileURLToPath } from 'node:url';
import * as api from '../src/aurora-engine.js';

try { dns.setDefaultResultOrder('ipv4first'); } catch {}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERIF_DIR = path.join(ROOT, 'verification');
const LEDGER_PATH = path.join(VERIF_DIR, 'ledger.json');
const LATEST_PATH = path.join(VERIF_DIR, 'latest.json');

const UA = 'NordicAuroraRadar-DailyVerify/1.1 (https://github.com/ohwhatif/nordic-aurora-radar)';

const AIRPORTS = [
  { icao: 'ENTC', name: 'Tromsø',      lat: 69.6833, lon: 18.9189, nordic: true  },
  { icao: 'ENAT', name: 'Alta',        lat: 69.9761, lon: 23.3717, nordic: true  },
  { icao: 'ESNQ', name: 'Kiruna',      lat: 67.8219, lon: 20.3368, nordic: true  },
  { icao: 'EFRO', name: 'Rovaniemi',   lat: 66.5648, lon: 25.8304, nordic: true  },
  { icao: 'BIRK', name: 'Reykjavik',   lat: 64.1300, lon: -21.9406, nordic: false },
  { icao: 'PAFA', name: 'Fairbanks',   lat: 64.8151, lon: -147.8563, nordic: false },
  { icao: 'CYZF', name: 'Yellowknife', lat: 62.4628, lon: -114.4403, nordic: false },
  { icao: 'NZQN', name: 'Queenstown',  lat: -45.0211, lon: 168.7392, nordic: false },
  { icao: 'YMHB', name: 'Hobart',      lat: -42.8361, lon: 147.5103, nordic: false }
];

async function fetchWithRetry(url, { timeoutMs = 15000, retries = 2, retryDelayMs = 1000 } = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA } });
      if (r.ok) return r;
      lastErr = new Error(`HTTP ${r.status}`);
      if (r.status < 500 && r.status !== 429) throw lastErr;
    } catch (e) {
      lastErr = e;
    } finally {
      clearTimeout(t);
    }
    if (attempt < retries) {
      await new Promise(resolve => setTimeout(resolve, retryDelayMs * (attempt + 1)));
    }
  }
  throw lastErr || new Error('Fetch failed');
}

async function fetchJson(url, timeoutMs = 15000) {
  const r = await fetchWithRetry(url, { timeoutMs, retries: 2 });
  return await r.json();
}

async function fetchText(url, timeoutMs = 15000) {
  const r = await fetchWithRetry(url, { timeoutMs, retries: 2 });
  return await r.text();
}

function metarObservedDetail(m) {
  if (!m || typeof m !== 'object') return null;
  const hasClouds = Array.isArray(m.clouds) && m.clouds.length > 0;
  const skyc = hasClouds
    ? m.clouds.map(c => String(c.cover || '').toUpperCase())
    : (m.cover ? [String(m.cover).toUpperCase()] : []);
  const skyl = hasClouds
    ? m.clouds.map(c => (c.base !== null && c.base !== undefined && c.base !== '' && Number.isFinite(Number(c.base))) ? Number(c.base) : null)
    : [null];
  const parsed = api.parseMetarSkyCover(skyc, skyl, String(m.wxString || ''), String(m.rawOb || ''));
  return parsed ? { cloud: parsed.effCloud, clearScope: parsed.clearScope || 'all-sky', rawObs: parsed } : null;
}

function parseRawMetarDetail(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const parsed = api.parseMetarSkyCover([], [], '', raw);
  return parsed ? { cloud: parsed.effCloud, clearScope: parsed.clearScope || 'all-sky', rawObs: parsed } : null;
}

function calcRocAuc(pairs) {
  if (!Array.isArray(pairs) || pairs.length < 10) return null;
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
  if (nPos < 5 || nNeg < 5) return null;
  return +((sumRankPos - nPos * (nPos + 1) / 2) / (nPos * nNeg)).toFixed(3);
}

function loadLedger() {
  try {
    if (fs.existsSync(LEDGER_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(LEDGER_PATH, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        return {
          cloudPending: Array.isArray(parsed.cloudPending) ? parsed.cloudPending : [],
          cloudGraded: Array.isArray(parsed.cloudGraded) ? parsed.cloudGraded : [],
          cloudZeroLead: Array.isArray(parsed.cloudZeroLead) ? parsed.cloudZeroLead : [],
          l1Graded: Array.isArray(parsed.l1Graded) ? parsed.l1Graded : []
        };
      }
    }
  } catch {}
  return { cloudPending: [], cloudGraded: [], cloudZeroLead: [], l1Graded: [] };
}

function computeHourlyCloudPair(hObj, idx) {
  if (!hObj) return null;
  const total = Number(hObj.cloud_cover?.[idx]);
  if (!Number.isFinite(total)) return null;
  const low = Number(hObj.cloud_cover_low?.[idx]);
  const mid = Number(hObj.cloud_cover_mid?.[idx]);
  const high = Number(hObj.cloud_cover_high?.[idx]);
  const eff = api.computeEffectiveCloud(
    Number.isFinite(low) ? low : total,
    Number.isFinite(mid) ? mid : total * 0.5,
    Number.isFinite(high) ? high : 0,
    0,
    total
  );
  return { eff, total };
}

function parseOpenMeteoDualForecast(omItem, dualModels) {
  const results = [];
  const hourly = omItem?.hourly;
  const times = hourly?.time;
  if (!Array.isArray(times)) return results;

  const hA = dualModels ? api.extractOpenMeteoModelHourly(hourly, dualModels[0]) : hourly;
  const hB = dualModels ? api.extractOpenMeteoModelHourly(hourly, dualModels[1]) : null;
  const modelTag = dualModels
    ? (dualModels[1] === 'icon_seamless' ? 'om_dual_icon' : 'om_dual_ecmwf')
    : 'om_single';

  for (let i = 0; i < Math.min(48, times.length); i++) {
    const dtMs = Date.parse(times[i] + 'Z');
    if (!Number.isFinite(dtMs)) continue;
    const pA = computeHourlyCloudPair(hA, i);
    const pB = computeHourlyCloudPair(hB, i);
    let eff = null, total = null, cLow = null, cMid = null, cHigh = null;
    const pickLayer = (k) => {
      const a = Number(hA?.[k]?.[i]);
      const b = Number(hB?.[k]?.[i]);
      if (Number.isFinite(a) && Number.isFinite(b)) return Math.round(0.5 * (a + b));
      if (Number.isFinite(a)) return Math.round(a);
      if (Number.isFinite(b)) return Math.round(b);
      const fb = Number(hourly?.[k]?.[i]);
      return Number.isFinite(fb) ? Math.round(fb) : null;
    };
    if (pA && pB) {
      eff = 0.5 * (pA.eff + pB.eff);
      total = 0.5 * (pA.total + pB.total);
    } else if (pA || pB) {
      const p = pA || pB;
      eff = p.eff;
      total = p.total;
    } else {
      const fallback = computeHourlyCloudPair(hourly, i);
      if (!fallback) continue;
      eff = fallback.eff;
      total = fallback.total;
    }
    cLow = pickLayer('cloud_cover_low');
    cMid = pickLayer('cloud_cover_mid');
    cHigh = pickLayer('cloud_cover_high');
    results.push({
      dtMs, effCloud: Math.round(eff), rawTotal: Math.round(total),
      cloudLow: cLow ?? Math.round(total), cloudMid: cMid ?? Math.round(total * 0.5), cloudHigh: cHigh ?? 0,
      model: modelTag
    });
  }
  return results;
}

async function fetchRawNwpForecasts(airports) {
  const byIcao = new Map();
  // 1. Nordic stations via MET Norway 2.5km MEPS
  for (const ap of airports.filter(a => a.nordic)) {
    try {
      const j = await fetchJson(`https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${ap.lat.toFixed(4)}&lon=${ap.lon.toFixed(4)}`, 14000);
      const ts = j?.properties?.timeseries;
      if (Array.isArray(ts)) {
        const rows = [];
        for (const row of ts.slice(0, 18)) {
          const dtMs = Date.parse(row.time);
          const d = row?.data?.instant?.details;
          if (!Number.isFinite(dtMs) || !d) continue;
          const total = Number(d.cloud_area_fraction ?? 0);
          const cLow = Number.isFinite(Number(d.cloud_area_fraction_low)) ? Number(d.cloud_area_fraction_low) : total;
          const cMid = Number.isFinite(Number(d.cloud_area_fraction_medium)) ? Number(d.cloud_area_fraction_medium) : total * 0.5;
          const cHigh = Number.isFinite(Number(d.cloud_area_fraction_high)) ? Number(d.cloud_area_fraction_high) : 0;
          const eff = api.computeEffectiveCloud(cLow, cMid, cHigh, d.fog_area_fraction ?? 0, total);
          rows.push({
            dtMs, effCloud: Math.round(eff), rawTotal: Math.round(total),
            cloudLow: Math.round(cLow), cloudMid: Math.round(cMid), cloudHigh: Math.round(cHigh),
            model: 'met_meps'
          });
        }
        if (rows.length) byIcao.set(ap.icao, rows);
      }
    } catch (e) {
      console.warn(`[warn] MET Norway fetch failed for ${ap.icao}:`, e.message);
    }
  }

  // 2. Non-Nordic stations batched by production dual-model group (Iceland ICON vs Global ECMWF)
  const omGroups = new Map();
  for (const ap of airports) {
    if (byIcao.has(ap.icao)) continue;
    const dualModels = api.selectOpenMeteoModels(ap.lat, ap.lon);
    const gKey = dualModels ? dualModels.join(',') : 'single';
    if (!omGroups.has(gKey)) omGroups.set(gKey, { dualModels, list: [] });
    omGroups.get(gKey).list.push(ap);
  }
  for (const { dualModels, list } of omGroups.values()) {
    const lats = list.map(a => a.lat.toFixed(4)).join(',');
    const lons = list.map(a => a.lon.toFixed(4)).join(',');
    const modelParam = dualModels ? `&models=${dualModels.join(',')}` : '';
    try {
      const raw = await fetchJson(
        `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high${modelParam}&forecast_days=2&timezone=GMT`,
        14000
      );
      const arr = Array.isArray(raw) ? raw : [raw];
      for (let i = 0; i < list.length && i < arr.length; i++) {
        const rows = parseOpenMeteoDualForecast(arr[i], dualModels);
        if (rows.length) byIcao.set(list[i].icao, rows);
      }
    } catch (e) {
      console.warn(`[warn] Open-Meteo batch (${list.map(a => a.icao).join(',')}) failed:`, e.message);
    }
  }
  return byIcao;
}

/**
 * Single batched IEM ASOS historical METAR fetch across all requested ICAOs.
 * Prevents HTTP 429 rate-limiting from per-station loops and uses inclusive day2 (+24h).
 */
async function fetchIemHistoricalMetarBatch(icaos, startMs, endMs) {
  const byIcao = new Map();
  if (!Array.isArray(icaos) || !icaos.length) return byIcao;
  const s = new Date(startMs - 30 * 60000);
  // IEM asos.py year2/month2/day2 is exclusive (00:00Z of day2), so advance by +24h to cover full endMs date
  const e = new Date(endMs + 24 * 3600000 + 30 * 60000);
  const stParams = icaos.map(id => `station=${encodeURIComponent(id)}`).join('&');
  const url = `https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?${stParams}&data=metar&year1=${s.getUTCFullYear()}&month1=${s.getUTCMonth() + 1}&day1=${s.getUTCDate()}&year2=${e.getUTCFullYear()}&month2=${e.getUTCMonth() + 1}&day2=${e.getUTCDate()}&tz=Etc%2FUTC&format=onlycomma&latlon=no&elev=no&missing=M&trace=T&direct=no&report_type=3&report_type=4`;
  const txt = await fetchText(url, 18000);
  for (const line of txt.split(/\r?\n/).slice(1)) {
    const idx1 = line.indexOf(',');
    const idx2 = line.indexOf(',', idx1 + 1);
    if (idx1 < 0 || idx2 < 0) continue;
    const id = line.slice(0, idx1).trim().toUpperCase();
    const tsStr = line.slice(idx1 + 1, idx2).trim().replace(' ', 'T') + 'Z';
    const raw = line.slice(idx2 + 1).trim();
    const dtMs = Date.parse(tsStr);
    const det = parseRawMetarDetail(raw);
    if (id && Number.isFinite(dtMs) && det !== null) {
      if (!byIcao.has(id)) byIcao.set(id, []);
      byIcao.get(id).push({ dtMs, cloud: det.cloud, clearScope: det.clearScope });
    }
  }
  return byIcao;
}

function summarizeByStation(pool) {
  const map = new Map();
  for (const r of pool) {
    if (!r?.icao || !Number.isFinite(r.obsCloud) || !Number.isFinite(r.effCloud)) continue;
    if (!map.has(r.icao)) {
      map.set(r.icao, { n: 0, sEff: 0, sRaw: 0, sBias: 0, clearPreds: 0, falseClears: 0 });
    }
    const b = map.get(r.icao);
    b.n++;
    b.sEff += Math.abs(r.effCloud - r.obsCloud);
    b.sRaw += Math.abs((Number.isFinite(r.rawTotal) ? r.rawTotal : r.effCloud) - r.obsCloud);
    b.sBias += (r.effCloud - r.obsCloud);
    if (r.effCloud <= 35) {
      b.clearPreds++;
      if (r.obsCloud >= 75) b.falseClears++;
    }
  }
  const out = [];
  for (const ap of AIRPORTS) {
    const b = map.get(ap.icao);
    if (!b || b.n === 0) continue;
    out.push({
      icao: ap.icao,
      name: ap.name,
      samples: b.n,
      layeredMaePct: +(b.sEff / b.n).toFixed(1),
      rawTotalMaePct: +(b.sRaw / b.n).toFixed(1),
      biasPct: +(b.sBias / b.n).toFixed(1),
      falseClearCount: b.falseClears,
      clearPredCount: b.clearPreds
    });
  }
  return out;
}

function summarizeByLead(pool) {
  const out = [];
  for (const leadH of [1, 3, 6, 12]) {
    const rows = pool.filter(r => r?.leadH === leadH && Number.isFinite(r.obsCloud) && Number.isFinite(r.effCloud));
    if (!rows.length) continue;
    let sEff = 0, sRaw = 0, sPers = 0, nPers = 0, sOi = 0, nOi = 0, sBias = 0;
    for (const r of rows) {
      sEff += Math.abs(r.effCloud - r.obsCloud);
      sRaw += Math.abs((Number.isFinite(r.rawTotal) ? r.rawTotal : r.effCloud) - r.obsCloud);
      sBias += (r.effCloud - r.obsCloud);
      if (Number.isFinite(r.persistCloud)) { sPers += Math.abs(r.persistCloud - r.obsCloud); nPers++; }
      if (Number.isFinite(r.oiCloud)) { sOi += Math.abs(r.oiCloud - r.obsCloud); nOi++; }
    }
    out.push({
      leadH,
      samples: rows.length,
      layeredMaePct: +(sEff / rows.length).toFixed(1),
      rawTotalMaePct: +(sRaw / rows.length).toFixed(1),
      oiMaePct: nOi >= 3 ? +(sOi / nOi).toFixed(1) : null,
      persistenceMaePct: nPers >= 3 ? +(sPers / nPers).toFixed(1) : null,
      biasPct: +(sBias / rows.length).toFixed(1)
    });
  }
  return out;
}

function summarizeByClearScope(pool) {
  const scopes = ['all-sky', 'ceilometer-12kft', 'below-5000ft'];
  const out = [];
  for (const scope of scopes) {
    const rows = pool.filter(r => (r?.obsClearScope || 'all-sky') === scope && Number.isFinite(r.obsCloud) && Number.isFinite(r.effCloud));
    if (!rows.length) continue;
    const mae = rows.reduce((s, r) => s + Math.abs(r.effCloud - r.obsCloud), 0) / rows.length;
    const rawMae = rows.reduce((s, r) => s + Math.abs((Number.isFinite(r.rawTotal) ? r.rawTotal : r.effCloud) - r.obsCloud), 0) / rows.length;
    out.push({ scope, samples: rows.length, layeredMaePct: +mae.toFixed(1), rawTotalMaePct: +rawMae.toFixed(1) });
  }
  return out;
}

async function run() {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cutoff30d = nowMs - 30 * 86400000;
  const ledger = loadLedger();

  // ---- TRACK A: Independent 9-Airport METAR Laser Ceilometer Verification ----
  // Fetch 36h history for all 9 stations in ONE single request (gives both live obs & prospective grading history!)
  let liveMetars = [];
  try {
    const ids = AIRPORTS.map(a => a.icao).join(',');
    const arr = await fetchJson(`https://aviationweather.gov/api/data/metar?ids=${ids}&hours=36&format=json`, 15000);
    if (Array.isArray(arr)) liveMetars = arr;
  } catch (e) {
    console.warn('[warn] AviationWeather 36h METAR fetch failed:', e.message);
  }
  const metarByIcao = new Map();
  const awHistByIcao = new Map();
  for (const m of liveMetars) {
    const id = String(m.icaoId || '').toUpperCase();
    if (!id) continue;
    const obsMs = Number.isFinite(m.obsTime) ? m.obsTime * 1000 : Date.parse(m.reportTime || '');
    if (!Number.isFinite(obsMs)) continue;
    const det = metarObservedDetail(m);
    if (!det) continue;
    if (!awHistByIcao.has(id)) awHistByIcao.set(id, []);
    awHistByIcao.get(id).push({ dtMs: obsMs, cloud: det.cloud, clearScope: det.clearScope });
    const prev = metarByIcao.get(id);
    if (!prev || obsMs > prev.obsMs) {
      metarByIcao.set(id, { obsMs, cloud: det.cloud, clearScope: det.clearScope, rawObs: det.rawObs });
    }
  }

  // Fallback to IEM currents.json for any airport missing a fresh AviationWeather obs
  const missingLive = AIRPORTS.filter(ap => {
    const obs = metarByIcao.get(ap.icao);
    return !obs || Math.abs(nowMs - obs.obsMs) > 90 * 60000;
  });
  for (const ap of missingLive) {
    try {
      const j = await fetchJson(`https://mesonet.agron.iastate.edu/api/1/currents.json?station=${encodeURIComponent(ap.icao)}`, 10000);
      const obs = api.parseIemMetarCurrent(j, nowMs);
      if (obs && Number.isFinite(obs.obsMs) && Number.isFinite(obs.effCloud)) {
        metarByIcao.set(ap.icao, { obsMs: obs.obsMs, cloud: Math.round(obs.effCloud), clearScope: obs.clearScope || 'all-sky', rawObs: obs });
      }
    } catch {}
  }

  // 1. Grade any previously locked prospective forecasts (+1h/+3h/+6h/+12h) whose valid time has passed!
  const dueItems = [];
  const stillPending = [];
  for (const item of ledger.cloudPending) {
    if (!item || !Number.isFinite(item.validMs)) continue;
    if (item.validMs < cutoff30d) continue;
    if (item.validMs <= nowMs - 20 * 60000) {
      dueItems.push(item);
    } else {
      stillPending.push(item);
    }
  }

  const findBestObs = (list, targetMs) => {
    if (!Array.isArray(list) || !list.length) return null;
    let best = null, bestDiff = Infinity;
    for (const h of list) {
      const d = Math.abs(h.dtMs - targetMs);
      if (d < bestDiff) { bestDiff = d; best = h; }
    }
    return best && bestDiff <= 25 * 60000 ? best : null;
  };

  // First try matching from AviationWeather 36h batch; collect any unmatched items for a single batched IEM fallback
  const needIemItems = [];
  const gradedKeys = new Set(ledger.cloudGraded.map(r => `${r.icao}|${r.leadH}|${r.validMs}`));
  for (const it of dueItems) {
    const key = `${it.icao}|${it.leadH}|${it.validMs}`;
    if (gradedKeys.has(key)) continue;
    const hit = findBestObs(awHistByIcao.get(it.icao), it.validMs);
    if (hit) {
      gradedKeys.add(key);
      ledger.cloudGraded.push({
        icao: it.icao, leadH: it.leadH, validMs: it.validMs,
        obsCloud: hit.cloud,
        obsClearScope: hit.clearScope || 'all-sky',
        effCloud: it.effCloud,
        rawTotal: it.rawTotal,
        ...(Number.isFinite(it.oiCloud) ? { oiCloud: it.oiCloud } : {}),
        persistCloud: it.persistCloud,
        ...(it.model ? { model: it.model } : {})
      });
    } else {
      needIemItems.push(it);
    }
  }

  if (needIemItems.length) {
    const icaos = [...new Set(needIemItems.map(x => x.icao))];
    const minMs = Math.min(...needIemItems.map(x => x.validMs));
    const maxMs = Math.max(...needIemItems.map(x => x.validMs));
    let iemHist = new Map();
    try {
      iemHist = await fetchIemHistoricalMetarBatch(icaos, minMs, maxMs);
    } catch (e) {
      console.warn('[warn] IEM batched historical METAR fallback failed:', e.message);
    }
    for (const it of needIemItems) {
      const key = `${it.icao}|${it.leadH}|${it.validMs}`;
      if (gradedKeys.has(key)) continue;
      const hit = findBestObs(iemHist.get(it.icao), it.validMs);
      if (hit) {
        gradedKeys.add(key);
        ledger.cloudGraded.push({
          icao: it.icao, leadH: it.leadH, validMs: it.validMs,
          obsCloud: hit.cloud,
          obsClearScope: hit.clearScope || 'all-sky',
          effCloud: it.effCloud,
          rawTotal: it.rawTotal,
          ...(Number.isFinite(it.oiCloud) ? { oiCloud: it.oiCloud } : {}),
          persistCloud: it.persistCloud,
          ...(it.model ? { model: it.model } : {})
        });
      }
    }
  }

  // 2. Fetch fresh raw NWP for all 9 airports: log lead=0h snapshot + lock prospective +1h/+3h/+6h/+12h forecasts
  const zeroKeys = new Set(ledger.cloudZeroLead.map(r => `${r.icao}|${r.ts}`));
  const pendingKeys = new Set(stillPending.map(r => `${r.icao}|${r.leadH}|${r.validMs}`));
  const eligibleAirports = AIRPORTS.filter(ap => {
    const obs = metarByIcao.get(ap.icao);
    return obs && Math.abs(nowMs - obs.obsMs) <= 90 * 60000;
  });
  const nwpByIcao = await fetchRawNwpForecasts(eligibleAirports);
  let airportsCheckedNow = 0;
  for (const ap of eligibleAirports) {
    const obs = metarByIcao.get(ap.icao);
    const fc = nwpByIcao.get(ap.icao) || [];
    if (!fc.length) continue;
    airportsCheckedNow++;

    // Nearest hour to current METAR obs (strictly raw NWP BEFORE METAR assimilation)
    let f0Idx = 0, f0Diff = Math.abs(fc[0].dtMs - obs.obsMs);
    for (let i = 1; i < fc.length; i++) {
      const d = Math.abs(fc[i].dtMs - obs.obsMs);
      if (d < f0Diff) { f0Diff = d; f0Idx = i; }
    }
    const f0 = fc[f0Idx];
    const zKey = `${ap.icao}|${obs.obsMs}`;
    if (f0Diff <= 65 * 60000 && !zeroKeys.has(zKey)) {
      zeroKeys.add(zKey);
      ledger.cloudZeroLead.push({
        icao: ap.icao, ts: obs.obsMs,
        obsCloud: obs.cloud, obsClearScope: obs.clearScope || 'all-sky',
        effCloud: f0.effCloud, rawTotal: f0.rawTotal,
        ...(f0.model ? { model: f0.model } : {})
      });
    }

    // Causal Post-METAR-OI computed strictly at t0 using obs(t0) for assimilated +0h..+3h hours (never leaking unassimilated idx>=4!)
    const oiByDt = new Map();
    if (obs.rawObs) {
      const ageMin = Math.max(0, Math.round((nowMs - obs.obsMs) / 60000));
      const baseSlice = fc.slice(f0Idx, f0Idx + 4).map(h => ({
        dtMs: h.dtMs, block: h.effCloud, clear: 100 - h.effCloud,
        cloudLow: h.cloudLow, cloudMid: h.cloudMid, cloudHigh: h.cloudHigh
      }));
      const fus = api.assimilateMetarNowcast(baseSlice, { ...obs.rawObs, ageMin, source: 'METAR' }, 1);
      if (fus.applied && Array.isArray(fus.hours)) {
        for (const fh of fus.hours.slice(0, 4)) oiByDt.set(fh.dtMs, fh.block);
      }
    }

    // Lock prospective +1h, +3h, +6h, +12h forecasts for future grading
    for (const leadH of [1, 3, 6, 12]) {
      const targetMs = nowMs + leadH * 3600000;
      let hit = null, hd = Infinity;
      for (const h of fc) {
        const d = Math.abs(h.dtMs - targetMs);
        if (d < hd) { hd = d; hit = h; }
      }
      const pKey = `${ap.icao}|${leadH}|${hit?.dtMs}`;
      if (hit && hd <= 45 * 60000 && !pendingKeys.has(pKey) && !gradedKeys.has(pKey)) {
        pendingKeys.add(pKey);
        const oiCloud = (leadH <= 3 && oiByDt.has(hit.dtMs)) ? oiByDt.get(hit.dtMs) : null;
        stillPending.push({
          icao: ap.icao, leadH, issuedMs: nowMs, validMs: hit.dtMs,
          effCloud: hit.effCloud, rawTotal: hit.rawTotal, persistCloud: obs.cloud,
          ...(Number.isFinite(oiCloud) ? { oiCloud } : {}),
          ...(hit.model ? { model: hit.model } : {})
        });
      }
    }
  }

  // Trim all rolling ledgers to 30 days
  ledger.cloudPending = stillPending.filter(x => x.validMs >= cutoff30d).slice(-500);
  ledger.cloudGraded = ledger.cloudGraded.filter(x => x.validMs >= cutoff30d).slice(-1400);
  ledger.cloudZeroLead = ledger.cloudZeroLead.filter(x => x.ts >= cutoff30d).slice(-600);

  // Compute cloud stats (prefer prospective graded once >= 12 samples exist, otherwise report zero-lead + prospective counts honestly)
  const useProspective = ledger.cloudGraded.length >= 12;
  const cloudPool = useProspective ? ledger.cloudGraded : ledger.cloudZeroLead;
  let layeredMae = null, rawTotalMae = null, persistMae = null, falseClearRate = null;
  let uniqueFalseClearEvents = 0;
  if (cloudPool.length >= 3) {
    let sEff = 0, sRaw = 0, sPers = 0, nPers = 0, fcClearPreds = 0, fcFalseClears = 0;
    const fcEventKeys = new Set();
    for (const r of cloudPool) {
      sEff += Math.abs(r.effCloud - r.obsCloud);
      sRaw += Math.abs(r.rawTotal - r.obsCloud);
      if (Number.isFinite(r.persistCloud)) { sPers += Math.abs(r.persistCloud - r.obsCloud); nPers++; }
      // False-clear trap: model predicts >=65% clear (<=35% cloud) while ceilometer observes >=75% overcast
      if (r.effCloud <= 35) {
        fcClearPreds++;
        if (r.obsCloud >= 75) {
          fcFalseClears++;
          fcEventKeys.add(`${r.icao}|${Math.floor((r.validMs || r.ts || 0) / (6 * 3600000))}`);
        }
      }
    }
    layeredMae = +(sEff / cloudPool.length).toFixed(1);
    rawTotalMae = +(sRaw / cloudPool.length).toFixed(1);
    persistMae = nPers >= 3 ? +(sPers / nPers).toFixed(1) : null;
    falseClearRate = fcClearPreds >= 15 ? +((fcFalseClears / fcClearPreds) * 100).toFixed(1) : null;
    uniqueFalseClearEvents = fcEventKeys.size;
  }
  const byStation = summarizeByStation(cloudPool);
  const byLead = useProspective ? summarizeByLead(cloudPool) : [];
  const byClearScope = summarizeByClearScope(cloudPool);

  // ---- TRACK B: 30-Day Independent GFZ Potsdam Hp30 + Pure-L1 Solar-Wind Audit ----
  const start30Iso = new Date(cutoff30d).toISOString().slice(0, 19) + 'Z';
  const endNowIso = new Date(nowMs).toISOString().slice(0, 19) + 'Z';
  let gfzHp = null;
  try {
    gfzHp = await fetchJson(`https://kp.gfz.de/app/json/?start=${start30Iso}&end=${endNowIso}&index=Hp30`, 15000);
  } catch (e) {
    console.warn('[warn] GFZ Hp30 fetch failed:', e.message);
  }
  const hpMap = new Map();
  let gfzBins = 0, gfzActive = 0, gfzStorm = 0;
  if (gfzHp && Array.isArray(gfzHp.datetime) && Array.isArray(gfzHp.Hp30)) {
    for (let i = 0; i < gfzHp.datetime.length; i++) {
      const ms = Date.parse(gfzHp.datetime[i]);
      const val = Number(gfzHp.Hp30[i]);
      if (!Number.isFinite(ms) || !Number.isFinite(val)) continue;
      const bin30 = Math.floor(ms / 1800000);
      hpMap.set(bin30, val);
      gfzBins++;
      if (val >= 4.0) gfzActive++;
      if (val >= 5.0) gfzStorm++;
    }
  }

  // Pure L1 RTSW 1m -> ballistic arrival -> match independent GFZ Hp30 bins (strictly zero Kp/Dst leakage!)
  try {
    const [magRaw, windRaw] = await Promise.all([
      fetchJson('https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json', 12000),
      fetchJson('https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json', 12000)
    ]);
    const mag = api.parseMagSeries(magRaw, 1440);
    const wind = api.parseWindSeries(windRaw, 1440);
    const windByMin = new Map();
    for (const w of wind) {
      const mKey = Math.floor(Date.parse(w.time_tag + (w.time_tag.endsWith('Z') ? '' : 'Z')) / 60000);
      if (Number.isFinite(mKey)) windByMin.set(mKey, w.speed);
    }
    const existingBins = new Set(ledger.l1Graded.map(x => x.bin30));
    // Group L1 Newell coupling by arrival 30-min bin
    const arrivalBuckets = new Map();
    for (const pt of mag) {
      const ms = Date.parse(pt.time_tag + (pt.time_tag.endsWith('Z') ? '' : 'Z'));
      if (!Number.isFinite(ms)) continue;
      const spd = windByMin.get(Math.floor(ms / 60000)) || 400;
      const etaMin = api.computeL1EtaMin(spd);
      const arrBin30 = Math.floor((ms + etaMin * 60000) / 1800000);
      const newell = api.computeNewellCoupling(spd, pt.by || 0, pt.bz);
      if (!arrivalBuckets.has(arrBin30)) arrivalBuckets.set(arrBin30, []);
      arrivalBuckets.get(arrBin30).push(newell);
    }
    for (const [bin30, vals] of arrivalBuckets.entries()) {
      if (existingBins.has(bin30) || vals.length < 10 || !hpMap.has(bin30)) continue;
      const avgNewell = vals.reduce((a, b) => a + b, 0) / vals.length;
      const hpVal = hpMap.get(bin30);
      ledger.l1Graded.push({
        bin30,
        ts: bin30 * 1800000,
        newell: +avgNewell.toFixed(0),
        hp30: +hpVal.toFixed(2)
      });
    }
  } catch (e) {
    console.warn('[warn] RTSW L1 fetch failed:', e.message);
  }

  ledger.l1Graded = ledger.l1Graded.filter(x => x.ts >= cutoff30d).slice(-1600);
  const l1ByBin = new Map(ledger.l1Graded.map(x => [x.bin30, x]));
  const calcGapAwarePre = (x, weights) => {
    let ws = 0, ns = 0;
    weights.forEach((w, k) => {
      const rec = l1ByBin.get(x.bin30 - k);
      if (rec && Number.isFinite(rec.newell)) { ws += w; ns += rec.newell * w; }
    });
    return ws > 0 ? ns / ws : x.newell;
  };
  const l1Pairs = ledger.l1Graded.map(x => ({ s: x.newell, y: x.hp30 >= 4.0 ? 1 : 0 }));
  const l1Precond60Pairs = ledger.l1Graded.map(x => ({ s: calcGapAwarePre(x, [0.55, 0.30, 0.15]), y: x.hp30 >= 4.0 ? 1 : 0 }));
  const l1Precond90Pairs = ledger.l1Graded.map(x => ({ s: calcGapAwarePre(x, [0.42, 0.27, 0.18, 0.13]), y: x.hp30 >= 4.0 ? 1 : 0 }));
  const l1PosCount = l1Pairs.reduce((a, p) => a + p.y, 0);
  const l1RocAuc = calcRocAuc(l1Pairs);
  const l1PrecondRocAuc = calcRocAuc(l1Precond60Pairs);
  const l1Precond90RocAuc = calcRocAuc(l1Precond90Pairs);
  const l1SmallSample = l1PosCount < 5 || l1Pairs.length < 24;

  // Validate before writing (atomic guardrail: never write corrupted / NaN JSON!)
  const hasValidCloud = Number.isFinite(layeredMae);
  const hasValidGeomag = gfzBins >= 200;
  if (!hasValidCloud && !hasValidGeomag) {
    console.error('Aborting publish: neither cloud nor geomagnetic independent feed succeeded.');
    process.exit(1);
  }

  const latest = {
    version: 1,
    generatedAt: nowIso,
    windowDays: 30,
    cloudAudit: {
      mode: useProspective ? 'prospective-lead' : 'raw-nwp-nowcast',
      samples: cloudPool.length,
      prospectiveSamples: ledger.cloudGraded.length,
      pendingProspective: ledger.cloudPending.length,
      airportsCheckedNow,
      layeredMaePct: layeredMae,
      rawTotalMaePct: rawTotalMae,
      persistenceMaePct: persistMae,
      falseClearRatePct: falseClearRate,
      uniqueFalseClearEvents,
      byLead,
      byClearScope,
      byStation
    },
    geomagAudit: {
      gfzHp30Bins30d: gfzBins,
      activeEvents30d: gfzActive,
      stormEvents30d: gfzStorm,
      l1MatchedBins: l1Pairs.length,
      l1ActiveEvents: l1PosCount,
      l1RocAuc: l1SmallSample ? null : l1RocAuc,
      l1PrecondRocAuc: l1SmallSample ? null : l1PrecondRocAuc,
      l1Precond90RocAuc: l1SmallSample ? null : l1Precond90RocAuc,
      smallSampleGuard: l1SmallSample
    },
    sources: [
      'AviationWeather.gov & IEM Official Airport METAR Ceilometers (9 stations)',
      'GFZ Potsdam 30-min Hp30 Geomagnetic Index',
      'NOAA SWPC DSCOVR/ACE Real-Time L1 Solar Wind'
    ],
    disclaimerZh: '僅驗證原始數值預報雲量與地磁擾動準度（對照當地氣象觀測站雷射測雲儀與 GFZ Hp30），非單點肉眼極光保證。',
    disclaimerEn: 'Verifies raw NWP cloud forecasts and geomagnetic activity against independent airport METAR ceilometers and GFZ Hp30 — not a local naked-eye visibility guarantee.'
  };

  const jsonStr = JSON.stringify(latest, null, 2);
  if (/\bNaN\b|\bInfinity\b/.test(jsonStr)) {
    throw new Error('Validation failed: NaN/Infinity detected in scorecard payload');
  }

  fs.mkdirSync(VERIF_DIR, { recursive: true });
  fs.writeFileSync(LEDGER_PATH, JSON.stringify(ledger, null, 2) + '\n', 'utf8');
  fs.writeFileSync(LATEST_PATH, jsonStr + '\n', 'utf8');
  console.log('Generated verification/latest.json:');
  console.log(jsonStr);
}

run().catch(err => {
  console.error('Verification scorecard error:', err);
  process.exit(1);
});
