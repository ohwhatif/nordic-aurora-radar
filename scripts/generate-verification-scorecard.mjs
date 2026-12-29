/**
 * Daily Automated 30-Day Independent Instrument Verification Scorecard Generator
 *
 * Blind, zero-circularity scientific verification against independent public instruments:
 *   1. Cloud Forecast Audit (24 Global Aurora-Belt Airports):
 *      - Independent ground truth: AviationWeather.gov / IEM official airport METAR laser ceilometers
 *      - Evaluated model: RAW layered effective cloud (MET Norway 2.5 km + Open-Meteo dual-model,
 *        strictly BEFORE any METAR assimilation -> zero target leakage) vs Raw Total Cloud baseline
 *      - Prospective rolling ledger (verification/ledger.json): locks +1h / +3h / +6h / +12h forecasts
 *        at t0 and grades them prospectively on subsequent runs against historical IEM METAR
 *        alongside Naive Persistence (obs(t0)).
 *   2. Geomagnetic Activity Audit (30-Day Rolling):
 *      - Independent ground truth: GFZ Potsdam 30-minute Hp30 index (rolling 30 days)
 *      - Evaluated predictor: Pure L1 solar-wind Newell coupling (strictly stripping Kp & Dst!)
 *      - Enforces strict small-sample guard (<10 independent episodes -> rocAuc: null, never inflated).
 *
 * Atomic publish: NEVER overwrites verification/latest.json if upstream feeds fail or yield NaN.
 * Run: node scripts/generate-verification-scorecard.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns';
import { fileURLToPath } from 'node:url';
import * as api from '../src/aurora-engine.js';
import { runLiveOpticalAudit, MULTI_YEAR_OPTICAL_BENCHMARKS } from './optical-camera-audit.mjs';

try { dns.setDefaultResultOrder('ipv4first'); } catch {}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERIF_DIR = path.join(ROOT, 'verification');
const LEDGER_PATH = path.join(VERIF_DIR, 'ledger.json');
const LATEST_PATH = path.join(VERIF_DIR, 'latest.json');

const UA = 'NordicAuroraRadar-DailyVerify/1.2 (https://github.com/ohwhatif/nordic-aurora-radar)';

const { toFinite } = api;

// 28 diverse global aurora-belt airports matching src/geo-catalog.js METAR_STATIONS
// (10 Nordic MEPS 2.5km + 3 Iceland/Greenland + 6 Alaska/Canada + 6 Eurasia/East Asia + 3 Southern Hemisphere)
const AIRPORTS = [
  { icao: 'ENTC', name: 'Tromsø',      lat: 69.683,  lon: 18.919,   nordic: true  },
  { icao: 'ENAT', name: 'Alta',        lat: 69.976,  lon: 23.372,   nordic: true  },
  { icao: 'ENSH', name: 'Svolvær',     lat: 68.243,  lon: 14.669,   nordic: true  },
  { icao: 'ENSB', name: 'Svalbard',    lat: 78.246,  lon: 15.466,   nordic: true  },
  { icao: 'ENKR', name: 'Kirkenes',    lat: 69.726,  lon: 29.891,   nordic: true  },
  { icao: 'ENGM', name: 'Oslo',        lat: 60.194,  lon: 11.100,   nordic: true  },
  { icao: 'ESNQ', name: 'Kiruna',      lat: 67.822,  lon: 20.337,   nordic: true  },
  { icao: 'EFRO', name: 'Rovaniemi',   lat: 66.565,  lon: 25.830,   nordic: true  },
  { icao: 'EFIV', name: 'Ivalo',       lat: 68.607,  lon: 27.405,   nordic: true  },
  { icao: 'EFKT', name: 'Kittilä',     lat: 67.701,  lon: 24.847,   nordic: true  },
  { icao: 'BIRK', name: 'Reykjavik',   lat: 64.130,  lon: -21.941,  nordic: false },
  { icao: 'BIAR', name: 'Akureyri',    lat: 65.660,  lon: -18.073,  nordic: false },
  { icao: 'BGGH', name: 'Nuuk',        lat: 64.191,  lon: -51.678,  nordic: false },
  { icao: 'PAFA', name: 'Fairbanks',   lat: 64.815,  lon: -147.856, nordic: false },
  { icao: 'PANC', name: 'Anchorage',   lat: 61.174,  lon: -149.996, nordic: false },
  { icao: 'CYZF', name: 'Yellowknife', lat: 62.463,  lon: -114.440, nordic: false },
  { icao: 'CYXY', name: 'Whitehorse',  lat: 60.710,  lon: -135.067, nordic: false },
  { icao: 'CYYQ', name: 'Churchill',   lat: 58.739,  lon: -94.065,  nordic: false },
  { icao: 'CYYC', name: 'Calgary',     lat: 51.114,  lon: -114.020, nordic: false },
  { icao: 'EGPH', name: 'Edinburgh',   lat: 55.950,  lon: -3.373,   nordic: false },
  { icao: 'ULMM', name: 'Murmansk',    lat: 68.783,  lon: 32.750,   nordic: false },
  { icao: 'UEEE', name: 'Yakutsk',     lat: 62.017,  lon: 129.717,  nordic: false },
  { icao: 'ZYHB', name: 'Harbin',      lat: 45.623,  lon: 126.250,  nordic: false },
  { icao: 'RJCW', name: 'Wakkanai',    lat: 45.404,  lon: 141.802,  nordic: false },
  { icao: 'RJCC', name: 'Sapporo',     lat: 42.775,  lon: 141.692,  nordic: false },
  { icao: 'NZQN', name: 'Queenstown',  lat: -45.021, lon: 168.739,  nordic: false },
  { icao: 'YMHB', name: 'Hobart',      lat: -42.836, lon: 147.510,  nordic: false },
  { icao: 'SAWH', name: 'Ushuaia',     lat: -54.843, lon: -68.296,  nordic: false }
];

async function fetchWithRetry(url, { timeoutMs = 15000, retries = 2, retryDelayMs = 1000 } = {}) {
  let lastErr = null;
  let retryAfterMs = 0;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    retryAfterMs = 0;
    try {
      const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA } });
      if (r.ok) return r;
      lastErr = new Error(`HTTP ${r.status}`);
      if (r.status === 429) {
        const ra = Number(r.headers?.get?.('retry-after'));
        retryAfterMs = Number.isFinite(ra) && ra > 0 ? Math.min(10000, Math.round(ra * 1000)) : 2500 * (attempt + 1);
      }
      if (r.status < 500 && r.status !== 429) throw lastErr;
    } catch (e) {
      lastErr = e;
    } finally {
      clearTimeout(t);
    }
    if (attempt < retries) {
      const waitMs = retryAfterMs > 0 ? retryAfterMs : retryDelayMs * (attempt + 1);
      await new Promise(resolve => setTimeout(resolve, waitMs));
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

/** Step-wise Average Precision (PR-AUC) for imbalanced geomagnetic event verification */
function calcPrAuc(pairs) {
  if (!Array.isArray(pairs) || pairs.length < 10) return null;
  const totalPos = pairs.reduce((a, p) => a + (p.y ? 1 : 0), 0);
  if (totalPos < 5 || totalPos === pairs.length) return null;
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
  return +ap.toFixed(3);
}

/** Count independent geomagnetic episodes separated by at least `gapBins` (24 × 30m = 12h) */
function countIndependentEpisodes(activeBinIds, gapBins = 24) {
  if (!Array.isArray(activeBinIds) || !activeBinIds.length) return 0;
  const sorted = [...activeBinIds].sort((a, b) => a - b);
  let episodes = 1;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] - sorted[i - 1] >= gapBins) episodes++;
  }
  return episodes;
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
          l1Graded: Array.isArray(parsed.l1Graded) ? parsed.l1Graded : [],
          opticalGraded: Array.isArray(parsed.opticalGraded) ? parsed.opticalGraded : []
        };
      }
    }
  } catch {}
  return { cloudPending: [], cloudGraded: [], cloudZeroLead: [], l1Graded: [], opticalGraded: [] };
}

function computeHourlyCloudPair(hObj, idx) {
  if (!hObj) return null;
  const total = toFinite(hObj.cloud_cover?.[idx]);
  if (!Number.isFinite(total)) return null;
  const low = toFinite(hObj.cloud_cover_low?.[idx]);
  const mid = toFinite(hObj.cloud_cover_mid?.[idx]);
  const high = toFinite(hObj.cloud_cover_high?.[idx]);
  const precip = Math.max(0, toFinite(hObj.precipitation?.[idx]) || 0);
  const fog = typeof api.inferOpenMeteoFog === 'function' ? api.inferOpenMeteoFog(hObj, idx) : 0;
  const eff = api.computeEffectiveCloud(
    Number.isFinite(low) ? low : total,
    Number.isFinite(mid) ? mid : total * 0.5,
    Number.isFinite(high) ? high : 0,
    fog,
    total,
    precip
  );
  return { eff, total, precip };
}

function parseOpenMeteoDualForecast(omItem, dualModels) {
  const results = [];
  const hourly = omItem?.hourly;
  const times = hourly?.time;
  if (!Array.isArray(times)) return results;

  const modelList = Array.isArray(dualModels) && dualModels.length ? dualModels : null;
  const extracted = modelList
    ? modelList.map(m => api.extractOpenMeteoModelHourly(hourly, m)).filter(Boolean)
    : [hourly];
  const modelTag = modelList
    ? (modelList.length >= 3 ? `om_${modelList.length}center` : 'om_dual_ecmwf')
    : 'om_single';

  for (let i = 0; i < Math.min(60, times.length); i++) {
    const dtMs = Date.parse(times[i] + 'Z');
    if (!Number.isFinite(dtMs)) continue;
    const pairs = extracted.map(h => computeHourlyCloudPair(h, i)).filter(Boolean);
    if (!pairs.length) continue;
    const eff = pairs.reduce((s, p) => s + p.eff, 0) / pairs.length;
    const total = pairs.reduce((s, p) => s + p.total, 0) / pairs.length;
    const precip = Math.max(...pairs.map(p => p.precip));
    const pickLayer = (k) => {
      const vals = extracted.map(h => toFinite(h?.[k]?.[i])).filter(Number.isFinite);
      if (vals.length) return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
      const fb = toFinite(hourly?.[k]?.[i]);
      return Number.isFinite(fb) ? Math.round(fb) : null;
    };
    const cLow = pickLayer('cloud_cover_low');
    const cMid = pickLayer('cloud_cover_mid');
    const cHigh = pickLayer('cloud_cover_high');
    results.push({
      dtMs, effCloud: Math.round(eff), rawTotal: Math.round(total),
      cloudLow: cLow ?? Math.round(total), cloudMid: cMid ?? Math.round(total * 0.5), cloudHigh: cHigh ?? 0,
      precip, model: modelTag
    });
  }
  return results;
}

async function fetchRawNwpForecasts(airports, nowMs) {
  const byIcao = new Map();
  const pastByIcao = new Map();
  const toPastNwp = (rows) => rows
    .filter(r => Number.isFinite(r.dtMs) && r.dtMs <= nowMs + 15 * 60000 && r.dtMs >= nowMs - 6.5 * 3600000)
    .map(r => ({ dtMs: r.dtMs, block: r.effCloud, cloudLow: r.cloudLow, cloudMid: r.cloudMid, cloudHigh: r.cloudHigh, precip: r.precip || 0 }));

  // 1. Nordic stations via MET Norway 2.5km MEPS (polite 150ms pacing across 10 Nordic hubs)
  const nordicList = airports.filter(a => a.nordic);
  for (let ni = 0; ni < nordicList.length; ni++) {
    const ap = nordicList[ni];
    if (ni > 0) await new Promise(resolve => setTimeout(resolve, 150));
    try {
      const j = await fetchJson(`https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${ap.lat.toFixed(4)}&lon=${ap.lon.toFixed(4)}`, 14000);
      const ts = j?.properties?.timeseries;
      if (Array.isArray(ts)) {
        const rows = [];
        for (const row of ts.slice(0, 18)) {
          const dtMs = Date.parse(row.time);
          const d = row?.data?.instant?.details;
          if (!Number.isFinite(dtMs) || !d) continue;
          const total = toFinite(d.cloud_area_fraction);
          if (!Number.isFinite(total)) continue;
          const rawLow = toFinite(d.cloud_area_fraction_low);
          const rawMid = toFinite(d.cloud_area_fraction_medium);
          const rawHigh = toFinite(d.cloud_area_fraction_high);
          const cLow = Number.isFinite(rawLow) ? rawLow : total;
          const cMid = Number.isFinite(rawMid) ? rawMid : total * 0.5;
          const cHigh = Number.isFinite(rawHigh) ? rawHigh : 0;
          const precip = Math.max(0, toFinite(row?.data?.next_1_hours?.details?.precipitation_amount) || 0);
          const fog = toFinite(d.fog_area_fraction);
          const eff = api.computeEffectiveCloud(cLow, cMid, cHigh, Number.isFinite(fog) ? fog : 0, total, precip);
          rows.push({
            dtMs, effCloud: Math.round(eff), rawTotal: Math.round(total),
            cloudLow: Math.round(cLow), cloudMid: Math.round(cMid), cloudHigh: Math.round(cHigh),
            precip, model: 'met_meps'
          });
        }
        if (rows.length) byIcao.set(ap.icao, rows);
      }
    } catch (e) {
      console.warn(`[warn] MET Norway fetch failed for ${ap.icao}:`, e.message);
    }
  }
  // 1b. Nordic 3-center secondary models (ECMWF + UKMO + ICON) blended with 2.5 km MEPS via production blendNordicHourlyForecasts
  const nordicOmModels = api.selectNordicSecondaryModels();
  const omFields = 'cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,precipitation,weather_code,visibility';
  if (nordicList.length && nordicOmModels?.length) {
    try {
      const nLats = nordicList.map(a => a.lat.toFixed(4)).join(',');
      const nLons = nordicList.map(a => a.lon.toFixed(4)).join(',');
      const nRaw = await fetchJson(
        `https://api.open-meteo.com/v1/forecast?latitude=${nLats}&longitude=${nLons}&hourly=${omFields}&models=${nordicOmModels.join(',')}&past_hours=6&forecast_days=2&timezone=GMT`,
        14000
      );
      const nArr = Array.isArray(nRaw) ? nRaw : [nRaw];
      for (let i = 0; i < nordicList.length && i < nArr.length; i++) {
        const ap = nordicList[i];
        const metRows = byIcao.get(ap.icao);
        const secRows = parseOpenMeteoDualForecast(nArr[i], nordicOmModels);
        if (!metRows?.length || !secRows.length) continue;
        const metInput = metRows.map(r => ({
          dtMs: r.dtMs, block: r.effCloud, clear: 100 - r.effCloud,
          cloudLow: r.cloudLow, cloudMid: r.cloudMid, cloudHigh: r.cloudHigh, precip: r.precip || 0
        }));
        const secInput = secRows.map(r => ({
          dtMs: r.dtMs, block: r.effCloud, clear: 100 - r.effCloud,
          cloudLow: r.cloudLow, cloudMid: r.cloudMid, cloudHigh: r.cloudHigh, precip: r.precip || 0
        }));
        const blended = api.blendNordicHourlyForecasts(metInput, secInput, { metarConfirmsEcmwf: false });
        byIcao.set(ap.icao, metRows.map((r, idx) => {
          const b = blended[idx];
          if (!b || !Number.isFinite(b.block)) return r;
          return {
            ...r, effCloud: Math.round(b.block),
            cloudLow: Number.isFinite(b.cloudLow) ? b.cloudLow : r.cloudLow,
            cloudMid: Number.isFinite(b.cloudMid) ? b.cloudMid : r.cloudMid,
            cloudHigh: Number.isFinite(b.cloudHigh) ? b.cloudHigh : r.cloudHigh,
            model: 'nordic_4center'
          };
        }));
      }
    } catch (e) {
      console.warn('[warn] Nordic secondary 3-center fetch failed (falling back to MEPS only):', e.message);
    }
  }
  // Same-model discipline (v83/v100): MET Norway locationforecast/2.0 does not expose past 6h forecast history,
  // so we intentionally do NOT apply Open-Meteo cross-model runningBias6h onto MEPS/nordic_4center.

  // 2. Non-Nordic stations batched by production multi-model group with past_hours=6 + single-model 429 rescue
  const omGroups = new Map();
  for (const ap of airports) {
    if (byIcao.has(ap.icao)) continue;
    const dualModels = api.selectOpenMeteoModels(ap.lat, ap.lon);
    const gKey = dualModels ? dualModels.join(',') : 'single';
    if (!omGroups.has(gKey)) omGroups.set(gKey, { dualModels, list: [] });
    omGroups.get(gKey).list.push(ap);
  }
  const applyOmBatch = (raw, list, modelsUsed) => {
    const arr = Array.isArray(raw) ? raw : [raw];
    for (let i = 0; i < list.length && i < arr.length; i++) {
      const rows = parseOpenMeteoDualForecast(arr[i], modelsUsed);
      if (rows.length) {
        byIcao.set(list[i].icao, rows);
        const pRows = toPastNwp(rows);
        if (pRows.length) pastByIcao.set(list[i].icao, pRows);
      }
    }
  };
  for (const { dualModels, list } of omGroups.values()) {
    const lats = list.map(a => a.lat.toFixed(4)).join(',');
    const lons = list.map(a => a.lon.toFixed(4)).join(',');
    const modelParam = dualModels ? `&models=${dualModels.join(',')}` : '';
    try {
      const raw = await fetchJson(
        `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&hourly=${omFields}${modelParam}&past_hours=6&forecast_days=2&timezone=GMT`,
        14000
      );
      applyOmBatch(raw, list, dualModels);
    } catch (e) {
      console.warn(`[warn] Open-Meteo batch (${list.map(a => a.icao).join(',')}) failed:`, e.message);
      if (dualModels) {
        // Lightweight single-model best_match rescue (4x lighter quota when GitHub runner IP hits HTTP 429)
        await new Promise(resolve => setTimeout(resolve, 2500));
        try {
          const rescueRaw = await fetchJson(
            `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&hourly=${omFields}&past_hours=6&forecast_days=2&timezone=GMT`,
            14000
          );
          applyOmBatch(rescueRaw, list, null);
        } catch (e2) {
          console.warn(`[warn] Open-Meteo single-model rescue (${list.map(a => a.icao).join(',')}) failed:`, e2.message);
        }
      }
    }
  }
  return { byIcao, pastByIcao };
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
    let sEff = 0, sRaw = 0, sPers = 0, nPers = 0, sBias = 0;
    // Strictly matched-cohort accumulators (evaluated on the EXACT same rows where oiCloud exists!)
    let sOi = 0, sOiMatchEff = 0, sOiMatchRaw = 0, sOiMatchPers = 0, nOi = 0, nOiPers = 0;
    // All-sky stratified accumulators (excludes ceiling-blind CAVOK/NSC/NCD rows where Persistence scores 0%)
    let sAllEff = 0, sAllPers = 0, nAllPers = 0, nAll = 0;
    let sAllOi = 0, sAllOiEff = 0, sAllOiPers = 0, nAllOi = 0, nAllOiPers = 0;
    let brierEff = 0, brierOi = 0, brierOiMatchEff = 0, nSky = 0, nSkyOi = 0, oiFcNum = 0, oiFcDen = 0;
    for (const r of rows) {
      const eEff = Math.abs(r.effCloud - r.obsCloud);
      const eRaw = Math.abs((Number.isFinite(r.rawTotal) ? r.rawTotal : r.effCloud) - r.obsCloud);
      const hasPers = Number.isFinite(r.persistCloud);
      const ePers = hasPers ? Math.abs(r.persistCloud - r.obsCloud) : 0;
      const isAllSky = (r.obsClearScope || 'all-sky') === 'all-sky';
      sEff += eEff;
      sRaw += eRaw;
      sBias += (r.effCloud - r.obsCloud);
      if (hasPers) { sPers += ePers; nPers++; }
      const hasOi = Number.isFinite(r.oiCloud);
      if (hasOi) {
        const eOi = Math.abs(r.oiCloud - r.obsCloud);
        sOi += eOi;
        sOiMatchEff += eEff;
        sOiMatchRaw += eRaw;
        nOi++;
        if (hasPers) { sOiMatchPers += ePers; nOiPers++; }
        if (r.oiCloud <= 35) { oiFcDen++; if (r.obsCloud >= 75) oiFcNum++; }
      }
      if (isAllSky) {
        nAll++;
        sAllEff += eEff;
        if (hasPers) { sAllPers += ePers; nAllPers++; }
        const yClr = r.obsCloud <= 30 ? 1 : 0;
        const bEff = (1 / (1 + Math.exp((r.effCloud - 30) / 15)) - yClr) ** 2;
        brierEff += bEff;
        nSky++;
        if (hasOi) {
          nAllOi++;
          sAllOi += Math.abs(r.oiCloud - r.obsCloud);
          sAllOiEff += eEff;
          if (hasPers) { sAllOiPers += ePers; nAllOiPers++; }
          brierOi += (1 / (1 + Math.exp((r.oiCloud - 30) / 15)) - yClr) ** 2;
          brierOiMatchEff += bEff;
          nSkyOi++;
        }
      }
    }
    out.push({
      leadH,
      samples: rows.length,
      oiSamples: nOi,
      layeredMaePct: +(sEff / rows.length).toFixed(1),
      rawTotalMaePct: +(sRaw / rows.length).toFixed(1),
      oiMaePct: nOi >= 3 ? +(sOi / nOi).toFixed(1) : null,
      oiMatchedLayeredMaePct: nOi >= 3 ? +(sOiMatchEff / nOi).toFixed(1) : null,
      oiMatchedRawMaePct: nOi >= 3 ? +(sOiMatchRaw / nOi).toFixed(1) : null,
      oiMatchedPersistMaePct: nOiPers >= 3 ? +(sOiMatchPers / nOiPers).toFixed(1) : null,
      persistenceMaePct: nPers >= 3 ? +(sPers / nPers).toFixed(1) : null,
      allSkySamples: nAll,
      allSkyLayeredMaePct: nAll >= 3 ? +(sAllEff / nAll).toFixed(1) : null,
      allSkyPersistMaePct: nAllPers >= 3 ? +(sAllPers / nAllPers).toFixed(1) : null,
      allSkyOiSamples: nAllOi,
      allSkyOiMaePct: nAllOi >= 3 ? +(sAllOi / nAllOi).toFixed(1) : null,
      allSkyOiMatchedLayeredMaePct: nAllOi >= 3 ? +(sAllOiEff / nAllOi).toFixed(1) : null,
      allSkyOiMatchedPersistMaePct: nAllOiPers >= 3 ? +(sAllOiPers / nAllOiPers).toFixed(1) : null,
      layeredBrierClr: nSky >= 3 ? +(brierEff / nSky).toFixed(4) : null,
      oiBrierClr: nSkyOi >= 3 ? +(brierOi / nSkyOi).toFixed(4) : null,
      oiMatchedLayeredBrierClr: nSkyOi >= 3 ? +(brierOiMatchEff / nSkyOi).toFixed(4) : null,
      oiFalseClearPct: oiFcDen >= 5 ? +((oiFcNum / oiFcDen) * 100).toFixed(1) : null,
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

  // ---- TRACK A: Independent 24-Airport METAR Laser Ceilometer Verification ----
  // Fetch 36h history for all 24 global aurora-belt stations in ONE single request (gives both live obs & prospective grading history!)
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
    awHistByIcao.get(id).push({ dtMs: obsMs, cloud: det.cloud, clearScope: det.clearScope, rawObs: det.rawObs });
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

  const findBestObs = (list, targetMs, minObsMs = 0) => {
    if (!Array.isArray(list) || !list.length) return null;
    let best = null, bestDiff = Infinity;
    for (const h of list) {
      if (minObsMs > 0 && h.dtMs < minObsMs) continue;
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
    // Enforce honest minimum lead time so :50 METARs never shrink +1h forecasts down to ~30 min
    const baseMs = Number.isFinite(it.obsMs) ? it.obsMs : (Number.isFinite(it.issuedMs) ? it.issuedMs : 0);
    const minObsMs = baseMs > 0 ? baseMs + it.leadH * 3600000 - 20 * 60000 : 0;
    const hit = findBestObs(awHistByIcao.get(it.icao), it.validMs, minObsMs);
    if (hit) {
      gradedKeys.add(key);
      const effLeadMin = baseMs > 0 ? Math.round((hit.dtMs - baseMs) / 60000) : null;
      ledger.cloudGraded.push({
        icao: it.icao, leadH: it.leadH, validMs: it.validMs,
        obsCloud: hit.cloud,
        obsClearScope: hit.clearScope || 'all-sky',
        effCloud: it.effCloud,
        rawTotal: it.rawTotal,
        ...(Number.isFinite(it.oiCloud) ? { oiCloud: it.oiCloud } : {}),
        ...(Number.isFinite(it.runningBias6h) ? { runningBias6h: it.runningBias6h } : {}),
        ...(it.engineVersion ? { engineVersion: it.engineVersion } : {}),
        ...(Number.isFinite(effLeadMin) ? { effectiveLeadMin: effLeadMin } : {}),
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
      const baseMs = Number.isFinite(it.obsMs) ? it.obsMs : (Number.isFinite(it.issuedMs) ? it.issuedMs : 0);
      const minObsMs = baseMs > 0 ? baseMs + it.leadH * 3600000 - 20 * 60000 : 0;
      const hit = findBestObs(iemHist.get(it.icao), it.validMs, minObsMs);
      if (hit) {
        gradedKeys.add(key);
        const effLeadMin = baseMs > 0 ? Math.round((hit.dtMs - baseMs) / 60000) : null;
        ledger.cloudGraded.push({
          icao: it.icao, leadH: it.leadH, validMs: it.validMs,
          obsCloud: hit.cloud,
          obsClearScope: hit.clearScope || 'all-sky',
          effCloud: it.effCloud,
          rawTotal: it.rawTotal,
          ...(Number.isFinite(it.oiCloud) ? { oiCloud: it.oiCloud } : {}),
          ...(Number.isFinite(it.runningBias6h) ? { runningBias6h: it.runningBias6h } : {}),
          ...(it.engineVersion ? { engineVersion: it.engineVersion } : {}),
          ...(Number.isFinite(effLeadMin) ? { effectiveLeadMin: effLeadMin } : {}),
          persistCloud: it.persistCloud,
          ...(it.model ? { model: it.model } : {})
        });
      } else if (nowMs - it.validMs <= 48 * 3600000) {
        // Re-queue for up to 48h on transient IEM/METAR delay instead of silently dropping (avoids survivorship bias)
        stillPending.push(it);
      }
    }
  }

  // 2. Fetch fresh raw NWP for all 24 airports: log lead=0h snapshot + lock prospective +1h/+3h/+6h/+12h forecasts
  const zeroKeys = new Set(ledger.cloudZeroLead.map(r => `${r.icao}|${r.ts}`));
  const pendingKeys = new Set(stillPending.map(r => `${r.icao}|${r.leadH}|${r.validMs}`));
  const eligibleAirports = AIRPORTS.filter(ap => {
    const obs = metarByIcao.get(ap.icao);
    return obs && Math.abs(nowMs - obs.obsMs) <= 90 * 60000;
  });
  const { byIcao: nwpByIcao, pastByIcao: pastNwpByIcao } = await fetchRawNwpForecasts(eligibleAirports, nowMs);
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

    // Causal Post-METAR-OI + Front-Gated 6h Running Bias computed strictly at t0 across +0h..+6h (+7/+8h handoff)
    const oiByDt = new Map();
    let runningBias6h = null;
    if (obs.rawObs) {
      const histRaw = (awHistByIcao.get(ap.icao) || [])
        .filter(h => h.rawObs && h.dtMs <= nowMs + 10 * 60000 && h.dtMs >= nowMs - 6.5 * 3600000);
      const byHr = new Map();
      for (const h of histRaw) {
        const hb = Math.round(h.dtMs / 3600000);
        const hd = Math.abs(h.dtMs - hb * 3600000);
        const prev = byHr.get(hb);
        if (!prev || hd < prev.hd) byHr.set(hb, { obs: { ...h.rawObs, obsMs: h.dtMs }, hd });
      }
      const hist6h = [...byHr.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v.obs).slice(-6);
      const pastNwp = pastNwpByIcao.get(ap.icao) || [];
      // Same-model guard: only compute runningBias6h when pastNwp comes from the same NWP model family (never cross-model onto MEPS)
      if (f0?.model !== 'met_meps' && f0?.model !== 'nordic_4center' && pastNwp.length >= 2) {
        runningBias6h = api.matchStationHistory6hToNwp(hist6h, pastNwp);
      }

      const ageMin = Math.max(0, Math.round((nowMs - obs.obsMs) / 60000));
      const baseSlice = fc.slice(f0Idx, f0Idx + 10).map(h => ({
        dtMs: h.dtMs, block: h.effCloud, clear: 100 - h.effCloud,
        cloudLow: h.cloudLow, cloudMid: h.cloudMid, cloudHigh: h.cloudHigh,
        precip: h.precip || 0
      }));
      const fus = api.assimilateMetarNowcast(baseSlice, {
        ...obs.rawObs, ageMin, source: 'METAR',
        ...(Number.isFinite(runningBias6h) ? { runningBias6h } : {})
      }, 1);
      if (fus.applied && Array.isArray(fus.hours)) {
        for (const fh of fus.hours.slice(0, 10)) oiByDt.set(fh.dtMs, fh.block);
      }
    }

    // Lock prospective +1h, +3h, +6h, +12h forecasts anchored to obs.obsMs (prevents +1h collapsing to 30–42 min!)
    for (const leadH of [1, 3, 6, 12]) {
      const anchorMs = obs.obsMs;
      const targetMs = anchorMs + leadH * 3600000;
      const minValidMs = targetMs - 15 * 60000;
      let hit = null, hd = Infinity;
      for (const h of fc) {
        if (h.dtMs < minValidMs) continue;
        const d = Math.abs(h.dtMs - targetMs);
        if (d < hd) { hd = d; hit = h; }
      }
      const pKey = `${ap.icao}|${leadH}|${hit?.dtMs}`;
      if (hit && hd <= 50 * 60000 && !pendingKeys.has(pKey) && !gradedKeys.has(pKey)) {
        pendingKeys.add(pKey);
        const oiCloud = (leadH <= 6 && oiByDt.has(hit.dtMs)) ? oiByDt.get(hit.dtMs) : null;
        stillPending.push({
          icao: ap.icao, leadH, issuedMs: nowMs, obsMs: obs.obsMs, validMs: hit.dtMs,
          effCloud: hit.effCloud, rawTotal: hit.rawTotal, persistCloud: obs.cloud,
          engineVersion: api.ENGINE_VERSION || 'v95',
          ...(Number.isFinite(oiCloud) ? { oiCloud } : {}),
          ...(Number.isFinite(runningBias6h) ? { runningBias6h } : {}),
          ...(hit.model ? { model: hit.model } : {})
        });
      }
    }
  }

  // Trim all rolling ledgers to 30 days (sized for 28 global stations × 4 leads × 4 runs/day × 30d)
  ledger.cloudPending = stillPending.filter(x => x.validMs >= cutoff30d).slice(-2400);
  ledger.cloudGraded = ledger.cloudGraded.filter(x => x.validMs >= cutoff30d).slice(-15000);
  ledger.cloudZeroLead = ledger.cloudZeroLead.filter(x => x.ts >= cutoff30d).slice(-4200);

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
  const isV79Plus = (ver) => typeof ver === 'string' && /^v\d+$/.test(ver) && Number(ver.slice(1)) >= 79;
  const v79Pool = ledger.cloudGraded.filter(r => isV79Plus(r?.engineVersion));
  const v79ByLead = v79Pool.length >= 3 ? summarizeByLead(v79Pool) : [];
  const byClearScope = summarizeByClearScope(cloudPool);

  // ---- TRACK B: 90-Day Independent GFZ Potsdam Hp30 + Pure-L1 Solar-Wind Audit ----
  const cutoff90d = nowMs - 90 * 86400000;
  const start90Iso = new Date(cutoff90d).toISOString().slice(0, 19) + 'Z';
  const endNowIso = new Date(nowMs).toISOString().slice(0, 19) + 'Z';
  let gfzHp = null;
  for (const gfzHost of ['kp.gfz.de', 'kp.gfz-potsdam.de']) {
    try {
      gfzHp = await fetchJson(`https://${gfzHost}/app/json/?start=${start90Iso}&end=${endNowIso}&index=Hp30`, 15000);
      if (gfzHp && Array.isArray(gfzHp.Hp30)) break;
    } catch (e) {
      const detail = e?.cause?.code || e?.message || String(e);
      console.warn(`[warn] GFZ Hp30 fetch failed (${gfzHost}):`, detail);
    }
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

  // Pure L1 RTSW 1m -> median spike filter -> ballistic arrival -> match independent GFZ Hp30 bins (strictly zero Kp/Dst leakage!)
  try {
    const [magRaw, windRaw] = await Promise.all([
      fetchJson('https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json', 12000),
      fetchJson('https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json', 12000)
    ]);
    const magParsed = api.parseMagSeries(magRaw, 1440);
    const cleanBz = typeof api.medianSmooth3 === 'function' ? api.medianSmooth3(magParsed.map(r => r.bz)) : null;
    const mag = cleanBz ? magParsed.map((r, i) => ({ ...r, bz: cleanBz[i] })) : magParsed;
    const wind = api.parseWindSeries(windRaw, 1440);
    const windByMin = new Map();
    for (const w of wind) {
      const mKey = Math.floor(Date.parse(w.time_tag + (w.time_tag.endsWith('Z') ? '' : 'Z')) / 60000);
      if (Number.isFinite(mKey)) windByMin.set(mKey, { speed: w.speed, density: w.density });
    }
    const findWindNear = (mKey) => {
      for (const off of [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5]) {
        const rec = windByMin.get(mKey + off);
        if (rec && Number.isFinite(rec.speed)) return rec;
      }
      return null;
    };
    const existingBins = new Set(ledger.l1Graded.map(x => x.bin30));
    // Group L1 Newell, Bz, real measured speed, Pdyn, and Borovsky transverse magnetic turbulence sigmaB by arrival 30-min bin
    const arrivalBuckets = new Map();
    for (const pt of mag) {
      const ms = Date.parse(pt.time_tag + (pt.time_tag.endsWith('Z') ? '' : 'Z'));
      if (!Number.isFinite(ms)) continue;
      const wRec = findWindNear(Math.floor(ms / 60000));
      const realSpd = Number.isFinite(wRec?.speed) ? wRec.speed : null;
      const spdForProp = realSpd ?? 400;
      const dens = Number.isFinite(wRec?.density) ? wRec.density : null;
      const pdyn = (realSpd !== null && dens !== null) ? (1.6726e-6 * dens * realSpd * realSpd) : null;
      const etaMin = api.computeL1EtaMin(spdForProp);
      const arrBin30 = Math.floor((ms + etaMin * 60000) / 1800000);
      const by = pt.by || 0;
      const newell = api.computeNewellCoupling(spdForProp, by, pt.bz);
      if (!arrivalBuckets.has(arrBin30)) arrivalBuckets.set(arrBin30, { nw: [], sp: [], pd: [], by: [], bz: [] });
      const b = arrivalBuckets.get(arrBin30);
      b.nw.push(newell);
      if (realSpd !== null) b.sp.push(realSpd); // Never impute synthetic 400 km/s into real speed cohort
      if (pdyn !== null && Number.isFinite(pdyn)) b.pd.push(pdyn);
      b.by.push(by);
      b.bz.push(pt.bz);
    }
    for (const [bin30, b] of arrivalBuckets.entries()) {
      if (existingBins.has(bin30) || b.nw.length < 10 || !hpMap.has(bin30)) continue;
      const avgNewell = b.nw.reduce((a, v) => a + v, 0) / b.nw.length;
      const avgSpeed = b.sp.length >= 5 ? (b.sp.reduce((a, v) => a + v, 0) / b.sp.length) : null;
      const avgPdyn = b.pd.length >= 5 ? (b.pd.reduce((a, v) => a + v, 0) / b.pd.length) : null;
      const meanBy = b.by.reduce((a, v) => a + v, 0) / b.by.length;
      const meanBz = b.bz.reduce((a, v) => a + v, 0) / b.bz.length;
      let sumSq = 0;
      for (let i = 0; i < b.by.length; i++) sumSq += (b.by[i] - meanBy) ** 2 + (b.bz[i] - meanBz) ** 2;
      const sigmaB = Math.min(25, Math.sqrt(sumSq / b.by.length));
      const hpVal = hpMap.get(bin30);
      ledger.l1Graded.push({
        bin30,
        ts: bin30 * 1800000,
        newell: +avgNewell.toFixed(0),
        bz: +meanBz.toFixed(2),
        ...(avgSpeed !== null ? { speed: +avgSpeed.toFixed(0) } : {}),
        ...(avgPdyn !== null ? { pdyn: +avgPdyn.toFixed(2) } : {}),
        sigmaB: +sigmaB.toFixed(2),
        hp30: +hpVal.toFixed(2)
      });
    }
  } catch (e) {
    console.warn('[warn] RTSW L1 fetch failed:', e.message);
  }

  ledger.l1Graded = ledger.l1Graded
    .filter(x => x.ts >= cutoff90d)
    .sort((a, b) => a.bin30 - b.bin30)
    .slice(-4500);
  const l1ByBin = new Map(ledger.l1Graded.map(x => [x.bin30, x]));
  const calcGapAwarePre = (x, weights) => {
    let ws = 0, ns = 0;
    weights.forEach((w, k) => {
      const rec = l1ByBin.get(x.bin30 - k);
      if (rec && Number.isFinite(rec.newell)) { ws += w; ns += rec.newell * w; }
    });
    return ws > 0 ? ns / ws : x.newell;
  };
  const calcExpIntegral = (x, nBins, tauBins) => {
    let ws = 0, ns = 0;
    for (let k = 0; k < nBins; k++) {
      const rec = l1ByBin.get(x.bin30 - k);
      if (rec && Number.isFinite(rec.newell)) {
        const w = Math.exp(-k / tauBins);
        ws += w;
        ns += rec.newell * w;
      }
    }
    return ws > 0 ? ns / ws : x.newell;
  };
  const l1Pairs = ledger.l1Graded.map(x => ({ s: x.newell, y: x.hp30 >= 4.0 ? 1 : 0 }));
  const l1Precond60Pairs = ledger.l1Graded.map(x => ({ s: calcGapAwarePre(x, [0.55, 0.30, 0.15]), y: x.hp30 >= 4.0 ? 1 : 0 }));
  const l1Precond90Pairs = ledger.l1Graded.map(x => ({ s: calcGapAwarePre(x, [0.42, 0.27, 0.18, 0.13]), y: x.hp30 >= 4.0 ? 1 : 0 }));
  const l1Precond120Pairs = ledger.l1Graded.map(x => ({ s: calcGapAwarePre(x, [0.35, 0.25, 0.18, 0.13, 0.09]), y: x.hp30 >= 4.0 ? 1 : 0 }));
  const l1Precond360Pairs = ledger.l1Graded.map(x => ({ s: calcExpIntegral(x, 12, 6.0), y: x.hp30 >= 4.0 ? 1 : 0 }));
  const l1Precond720Pairs = ledger.l1Graded.map(x => ({ s: calcExpIntegral(x, 24, 14.0), y: x.hp30 >= 4.0 ? 1 : 0 }));

  // Complete-feature cohort ONLY: never evaluate computeAuroraScore on rows missing speed/sigmaB,
  // and compute strictly matched complete-cohort Inst/120m/360m baselines + causal estDstStar!
  const l1CompleteRows = [];
  const l1V79ScorePairs = [];
  const l1CompleteInstPairs = [];
  const l1CompletePre120Pairs = [];
  const l1CompletePre360Pairs = [];
  let causalDstStar = 0;
  let prevDstBin = -999999;
  ledger.l1Graded.forEach((x, idx) => {
    const gapBins = x.bin30 - prevDstBin;
    if (Number.isFinite(x.speed) && Number.isFinite(x.bz) && typeof api.computeBurtonDstStep === 'function') {
      const dtH = (gapBins >= 1 && gapBins <= 4) ? gapBins * 0.5 : 0.5;
      const pArg = Number.isFinite(x.pdyn) ? x.pdyn : null;
      causalDstStar = (gapBins >= 1 && gapBins <= 4)
        ? api.computeBurtonDstStep(causalDstStar, x.speed, x.bz, dtH, pArg)
        : api.computeBurtonDstStep(0, x.speed, x.bz, 0.5, pArg);
      prevDstBin = x.bin30;
    } else if (gapBins > 4) {
      causalDstStar = 0;
    }
    if (!Number.isFinite(x.speed) || !Number.isFinite(x.sigmaB)) return;
    l1CompleteRows.push(x);
    const yAct = x.hp30 >= 4.0 ? 1 : 0;
    const sc = api.computeAuroraScore({
      lat: 69.97, lon: 23.27, cloudNow: 0, sunAlt: -20,
      bz: Number.isFinite(x.bz) ? x.bz : 0,
      speed: x.speed,
      kp: 0, ovation: null, newell: x.newell,
      preconditionedNewell60: l1Precond120Pairs[idx].s,
      preconditionedNewell360: l1Precond360Pairs[idx].s,
      preconditionedNewell720: l1Precond720Pairs[idx].s,
      sigmaB: x.sigmaB,
      pdyn: Number.isFinite(x.pdyn) ? x.pdyn : null,
      estDstStar: causalDstStar,
      mlt: 0
    });
    l1V79ScorePairs.push({ s: sc.total, y: yAct });
    l1CompleteInstPairs.push({ s: x.newell, y: yAct });
    l1CompletePre120Pairs.push({ s: l1Precond120Pairs[idx].s, y: yAct });
    l1CompletePre360Pairs.push({ s: l1Precond360Pairs[idx].s, y: yAct });
  });

  const l1PosBins = ledger.l1Graded.filter(x => x.hp30 >= 4.0).map(x => x.bin30);
  const l1PosCount = l1PosBins.length;
  const l1IndependentEpisodes = countIndependentEpisodes(l1PosBins, 24);
  const l1CompletePosBins = l1CompleteRows.filter(x => x.hp30 >= 4.0).map(x => x.bin30);
  const l1CompleteEpisodes = countIndependentEpisodes(l1CompletePosBins, 24);
  const l1BaseRatePct = l1Pairs.length ? +((l1PosCount / l1Pairs.length) * 100).toFixed(2) : null;
  const l1CompleteBaseRatePct = l1CompleteRows.length ? +((l1CompletePosBins.length / l1CompleteRows.length) * 100).toFixed(2) : null;
  const l1RocAuc = calcRocAuc(l1Pairs);
  const l1PrAuc = calcPrAuc(l1Pairs);
  const l1PrecondRocAuc = calcRocAuc(l1Precond60Pairs);
  const l1Precond90RocAuc = calcRocAuc(l1Precond90Pairs);
  const l1Precond120RocAuc = calcRocAuc(l1Precond120Pairs);
  const l1Precond120PrAuc = calcPrAuc(l1Precond120Pairs);
  const l1Precond360RocAuc = calcRocAuc(l1Precond360Pairs);
  const l1Precond720RocAuc = calcRocAuc(l1Precond720Pairs);
  const l1V79ScoreReady = l1CompleteEpisodes >= 10 && l1V79ScorePairs.length >= 96;
  const l1V79ScoreRocAuc = l1V79ScoreReady ? calcRocAuc(l1V79ScorePairs) : null;
  const l1V79ScorePrAuc = l1V79ScoreReady ? calcPrAuc(l1V79ScorePairs) : null;
  const l1CompleteInstRocAuc = l1V79ScoreReady ? calcRocAuc(l1CompleteInstPairs) : null;
  const l1CompletePre120RocAuc = l1V79ScoreReady ? calcRocAuc(l1CompletePre120Pairs) : null;
  const l1CompletePre360RocAuc = l1V79ScoreReady ? calcRocAuc(l1CompletePre360Pairs) : null;
  // Statistical independence guard: require >=10 independent storm episodes (>=12h separation) & >=96 matched bins
  const l1SmallSample = l1IndependentEpisodes < 10 || l1PosCount < 15 || l1Pairs.length < 96;

  // Transparent Dark-Hours-Only (sunAlt < -4°) cloud stratification (isolates actual aurora-viewing nights from daytime cumulus)
  const airportByIcao = new Map(AIRPORTS.map(a => [a.icao, a]));
  const darkPool = cloudPool.filter(x => {
    const ap = airportByIcao.get(x?.icao);
    return ap && Number.isFinite(x?.validMs) && api.computeSolarElevation(new Date(x.validMs), ap.lat, ap.lon) < -4;
  });
  const darkAllSky = darkPool.filter(x => (x.obsClearScope || 'all-sky') === 'all-sky');
  const darkMeanAbs = (arr, k) => {
    const valid = arr.filter(x => Number.isFinite(x?.[k]) && Number.isFinite(x?.obsCloud));
    return valid.length ? +(valid.reduce((s, x) => s + Math.abs(x[k] - x.obsCloud), 0) / valid.length).toFixed(1) : null;
  };
  const darkByLead = [1, 3, 6].map(lh => {
    const sub = darkAllSky.filter(x => x.leadH === lh && Number.isFinite(x.oiCloud));
    return {
      leadH: lh,
      samples: sub.length,
      layeredMaePct: darkMeanAbs(sub, 'effCloud'),
      oiMaePct: darkMeanAbs(sub, 'oiCloud'),
      persistMaePct: darkMeanAbs(sub, 'persistCloud')
    };
  }).filter(x => x.samples > 0);

  // Validate before writing (atomic guardrail: never write corrupted / NaN JSON!)
  const hasValidCloud = Number.isFinite(layeredMae);
  const hasValidGeomag = gfzBins >= 200;
  if (!hasValidCloud && !hasValidGeomag) {
    console.error('Aborting publish: neither cloud nor geomagnetic independent feed succeeded.');
    process.exit(1);
  }
  let prevLatestObj = null;
  if (fs.existsSync(LATEST_PATH)) {
    try { prevLatestObj = JSON.parse(fs.readFileSync(LATEST_PATH, 'utf8')); } catch {}
  }
  if (!hasValidGeomag && prevLatestObj) {
    const prevGa = prevLatestObj?.geomagAudit;
    if (Number.isFinite(prevGa?.gfzHp30Bins30d) && prevGa.gfzHp30Bins30d >= 200) {
      gfzBins = prevGa.gfzHp30Bins30d;
      gfzActive = Number.isFinite(prevGa.activeEvents30d) ? prevGa.activeEvents30d : gfzActive;
      gfzStorm = Number.isFinite(prevGa.stormEvents30d) ? prevGa.stormEvents30d : gfzStorm;
      console.warn(`GFZ Hp30 transient outage detected; preserved prior valid 30d counts (${gfzBins} bins).`);
    }
  }

  // ---- TRACK C: Live 7-Camera Official All-Sky Optical Audit (UCalgary TREx RGB + UiT TGO Skibotn) ----
  const lastL1Row = ledger.l1Graded.length ? ledger.l1Graded[ledger.l1Graded.length - 1] : null;
  const l1Latest = lastL1Row ? {
    ...lastL1Row,
    pre120: calcGapAwarePre(lastL1Row, [0.35, 0.25, 0.18, 0.13, 0.09]),
    pre360: calcExpIntegral(lastL1Row, 12, 6.0),
    pre720: calcExpIntegral(lastL1Row, 24, 14.0)
  } : null;
  const opticalRes = await runLiveOpticalAudit({
    nowMs,
    hpMap,
    l1Latest,
    causalDstStar,
    ledgerOpticalGraded: ledger.opticalGraded,
    prevOpticalAudit: prevLatestObj?.opticalAudit || null,
    fetchWithRetry,
    api
  });
  ledger.opticalGraded = opticalRes.opticalGraded;

  const latest = {
    version: 3,
    engineVersion: api.ENGINE_VERSION || 'v108',
    generatedAt: nowIso,
    windowDays: 30,
    cloudAudit: {
      mode: useProspective ? 'prospective-lead' : 'raw-nwp-nowcast',
      samples: cloudPool.length,
      prospectiveSamples: ledger.cloudGraded.length,
      pendingProspective: ledger.cloudPending.length,
      v79ProspectiveSamples: v79Pool.length,
      v79PendingSamples: ledger.cloudPending.filter(x => isV79Plus(x?.engineVersion)).length,
      airportsTracked: AIRPORTS.length,
      airportsGraded: byStation.filter(s => s.samples > 0).length,
      airportsCheckedNow,
      darkSamples: darkPool.length,
      darkAllSkyLayeredMaePct: darkMeanAbs(darkAllSky, 'effCloud'),
      ...(darkByLead.length ? { darkAllSkyByLead: darkByLead } : {}),
      layeredMaePct: layeredMae,
      rawTotalMaePct: rawTotalMae,
      persistenceMaePct: persistMae,
      falseClearRatePct: falseClearRate,
      falseClearDefinition: 'P(obs>=75% | pred<=35%)',
      uniqueFalseClearEvents,
      byLead,
      ...(v79ByLead.length ? { v79ByLead } : {}),
      byClearScope,
      byStation
    },
    geomagAudit: {
      gfzHp30Bins30d: gfzBins,
      activeEvents30d: gfzActive,
      stormEvents30d: gfzStorm,
      l1MatchedBins: l1Pairs.length,
      l1CompleteFeatureBins: l1CompleteRows.length,
      l1ActiveEvents: l1PosCount,
      l1IndependentEpisodes,
      l1CompleteEpisodes,
      l1BaseRatePct,
      l1CompleteBaseRatePct,
      l1RocAuc: l1SmallSample ? null : l1RocAuc,
      l1PrAuc: l1SmallSample ? null : l1PrAuc,
      l1PrecondRocAuc: l1SmallSample ? null : l1PrecondRocAuc,
      l1Precond90RocAuc: l1SmallSample ? null : l1Precond90RocAuc,
      l1Precond120RocAuc: l1SmallSample ? null : l1Precond120RocAuc,
      l1Precond120PrAuc: l1SmallSample ? null : l1Precond120PrAuc,
      l1Precond360RocAuc: l1SmallSample ? null : l1Precond360RocAuc,
      l1Precond720RocAuc: l1SmallSample ? null : l1Precond720RocAuc,
      l1CompleteInstRocAuc: (l1SmallSample || !l1V79ScoreReady) ? null : l1CompleteInstRocAuc,
      l1CompletePre120RocAuc: (l1SmallSample || !l1V79ScoreReady) ? null : l1CompletePre120RocAuc,
      l1CompletePre360RocAuc: (l1SmallSample || !l1V79ScoreReady) ? null : l1CompletePre360RocAuc,
      l1V79ScoreRocAuc: (l1SmallSample || !l1V79ScoreReady) ? null : l1V79ScoreRocAuc,
      l1V79ScorePrAuc: (l1SmallSample || !l1V79ScoreReady) ? null : l1V79ScorePrAuc,
      smallSampleGuard: l1SmallSample
    },
    opticalAudit: opticalRes.opticalAudit,
    opticalBenchmarks: MULTI_YEAR_OPTICAL_BENCHMARKS,
    sources: [
      `AviationWeather.gov & IEM Official Airport METAR Ceilometers (${AIRPORTS.length} global aurora-belt stations)`,
      'GFZ Potsdam 30-min Hp30 Geomagnetic Index',
      'NOAA SWPC DSCOVR/ACE Real-Time L1 Solar Wind',
      'UiT TGO Skibotn, SGO/Univ. of Oulu Finland, UCalgary SMILE ASI (Alaska/Arctic) & TREx RGB (13 live all-sky optical cameras)',
      'NASA/NSF Aurorasaurus 11-Year Human Sightings (2014–2025), NASA THEMIS ASI (UIowa Wu et al. 2026 CNN) & UCalgary TREx RGB Cloud CNN'
    ],
    disclaimerZh: `僅驗證數值預報與當地氣象觀測站同化雲量（全球 ${AIRPORTS.length} 座極光帶氣象觀測站、同模型 6h 偏差與 +1/+3/+6h 短臨）、地磁擾動準度（對照雷射測雲儀與 GFZ Hp30）與 13 座官方全天空光學相機（須滿 10 筆極光與 10 筆晴朗無極光方解鎖滾動 AUC），非單點肉眼極光保證。`,
    disclaimerEn: `Verifies raw NWP & causal METAR-assimilated cloud forecasts (${AIRPORTS.length} global aurora-belt airports, matched-cohort same-model bias + +1/+3/+6h nowcast), geomagnetic activity against GFZ Hp30, and 13 live official all-sky optical cameras across Europe, Alaska & Canada (unlocks rolling optical AUC at >=10 aurora + >=10 clear non-aurora windows); not a local naked-eye visibility guarantee.`
  };

  const jsonStr = JSON.stringify(latest, null, 2);
  if (/\bNaN\b|\bInfinity\b/.test(jsonStr)) {
    throw new Error('Validation failed: NaN/Infinity detected in scorecard payload');
  }

  fs.mkdirSync(VERIF_DIR, { recursive: true });
  fs.writeFileSync(LEDGER_PATH, JSON.stringify(ledger) + '\n', 'utf8');
  fs.writeFileSync(LATEST_PATH, jsonStr + '\n', 'utf8');

  // Static SSR injection into verification/index.html so zero-JS crawlers & AI search read real live metrics instead of "Loading live scorecard…"
  const VERIF_HTML_PATH = path.join(VERIF_DIR, 'index.html');
  if (fs.existsSync(VERIF_HTML_PATH)) {
    const escHtml = (s) => String(s ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const ca = latest.cloudAudit || {};
    const ga = latest.geomagAudit || {};
    const oa = latest.opticalAudit || {};
    const dateStr = nowIso.replace('T', ' ').slice(0, 16) + ' UTC';
    const engTag = latest.engineVersion ? ` · ${latest.engineVersion}` : '';
    const warmTag = (ca.samples || 0) < 30 ? ` · Warming up (${ca.samples || 0} samples)` : '';
    const statusTxt = `LIVE${engTag} · 6h Audit Active${warmTag}`;
    const diffPts = (Number.isFinite(ca.rawTotalMaePct) && Number.isFinite(ca.layeredMaePct))
      ? +(ca.rawTotalMaePct - ca.layeredMaePct).toFixed(1)
      : null;
    const layeredMaeTxt = Number.isFinite(ca.layeredMaePct) ? `${ca.layeredMaePct}%` : '--';
    const baseTxt = Number.isFinite(ca.rawTotalMaePct)
      ? (diffPts !== null && diffPts > 0
          ? `${diffPts} pts less error than raw total (${ca.rawTotalMaePct}%)`
          : `vs raw total ${ca.rawTotalMaePct}%`)
      : 'Raw baseline accumulating';
    const fcTxt = Number.isFinite(ca.falseClearRatePct) ? ` · False-clear ${ca.falseClearRatePct}%` : '';
    const cloudBaseTxt = `${baseTxt}${fcTxt}`;
    const stationsTxt = `${ca.samples ?? 0} checks (${ca.airportsCheckedNow ?? '--'}/${ca.airportsTracked ?? AIRPORTS.length} live)`;
    const v79Tag = Number.isFinite(ca.v79ProspectiveSamples)
      ? ` · v79+: ${ca.v79ProspectiveSamples} graded / ${ca.v79PendingSamples ?? 0} locked`
      : '';
    const prospTxt = `Prospective +1/+3/+6/+12h: ${ca.prospectiveSamples ?? 0} graded · ${ca.pendingProspective ?? 0} locked${v79Tag}`;
    const hpBinsTxt = Number.isFinite(ga.gfzHp30Bins30d) ? `${ga.gfzHp30Bins30d.toLocaleString('en-US')}` : '--';
    const hpEvTxt = `Active (≥4): ${ga.activeEvents30d ?? 0} · Storm (≥5): ${ga.stormEvents30d ?? 0}`;
    let l1AucTxt = 'Accumulating';
    let l1NoteTxt = `${ga.l1MatchedBins ?? 0} bins (${ga.l1IndependentEpisodes ?? 0}/10 independent Hp30≥4 episodes) · unlocks at ≥10 episodes`;
    if (!ga.smallSampleGuard && Number.isFinite(ga.l1RocAuc)) {
      const useComplete = Number.isFinite(ga.l1V79ScoreRocAuc);
      const heroAuc = useComplete
        ? ga.l1V79ScoreRocAuc
        : (Number.isFinite(ga.l1Precond120RocAuc) ? ga.l1Precond120RocAuc : ga.l1RocAuc);
      const heroPr = useComplete
        ? ga.l1V79ScorePrAuc
        : (Number.isFinite(ga.l1Precond120PrAuc) ? ga.l1Precond120PrAuc : ga.l1PrAuc);
      l1AucTxt = Number.isFinite(heroPr) ? `ROC ${heroAuc} · PR ${heroPr}` : `${heroAuc}`;
      const instRef = useComplete && Number.isFinite(ga.l1CompleteInstRocAuc) ? ga.l1CompleteInstRocAuc : ga.l1RocAuc;
      const pre120Ref = useComplete && Number.isFinite(ga.l1CompletePre120RocAuc) ? ga.l1CompletePre120RocAuc : ga.l1Precond120RocAuc;
      const pre360Ref = useComplete && Number.isFinite(ga.l1CompletePre360RocAuc) ? ga.l1CompletePre360RocAuc : ga.l1Precond360RocAuc;
      const cohortBins = useComplete && Number.isFinite(ga.l1CompleteFeatureBins) ? ga.l1CompleteFeatureBins : (ga.l1MatchedBins ?? 0);
      const cohortEp = useComplete && Number.isFinite(ga.l1CompleteEpisodes) ? ga.l1CompleteEpisodes : (ga.l1IndependentEpisodes ?? 0);
      const cohortBase = useComplete && Number.isFinite(ga.l1CompleteBaseRatePct) ? ga.l1CompleteBaseRatePct : (ga.l1BaseRatePct ?? '--');
      const preParts = [`Inst ${instRef}`];
      if (Number.isFinite(pre120Ref)) preParts.push(`120m ${pre120Ref}`);
      if (Number.isFinite(pre360Ref)) preParts.push(`6h ${pre360Ref}`);
      l1NoteTxt = `${cohortBins} bins (${cohortEp} episodes, base ${cohortBase}%) · ${preParts.join(' → ')}`;
    }
    const optValTxt = (!oa.smallSampleGuard && Number.isFinite(oa.rocAuc))
      ? `ROC ${oa.rocAuc}${Number.isFinite(oa.rocAucL1) ? ` · L1 ${oa.rocAucL1}` : ''}`
      : `${oa.camerasOnlineNow ?? 0}/${oa.camerasTracked ?? 13} dark live (${oa.samples ?? 0} frames)`;
    const optNoteTxt = (!oa.smallSampleGuard && Number.isFinite(oa.rocAuc))
      ? `557.7 nm live optical (${oa.auroraDetectedSamples} aurora / ${oa.clearNoAuroraSamples} clear) · ${oa.camerasDarkNow ?? 0} dark, ${oa.camerasDaylightNow ?? 0} daylight`
      : `Dark: ${oa.camerasDarkNow ?? 0}, Daylight: ${oa.camerasDaylightNow ?? 0} · Logged: ${oa.auroraDetectedSamples ?? 0} aurora, ${oa.clearNoAuroraSamples ?? 0} clear, ${oa.overcastOrMoonlitSamples ?? 0} cloud/moon · unlocks AUC at ≥10 each`;
    const discTxt = [latest.disclaimerEn, latest.disclaimerZh].filter(Boolean).join(' / ');

    let vHtml = fs.readFileSync(VERIF_HTML_PATH, 'utf8');
    const replaceById = (html, id, tag, val, clsOpt = null) => html.replace(
      new RegExp(`(<${tag}\\s+id="${id}"[^>]*>)([\\s\\S]*?)(<\\/${tag}>)`),
      (_, open, _inner, close) => {
        const nextOpen = clsOpt ? open.replace(/class="[^"]*"/, `class="${clsOpt}"`) : open;
        return `${nextOpen}${escHtml(val)}${close}`;
      }
    );
    vHtml = replaceById(vHtml, 'vStatusPill', 'span', statusTxt, 'v-pill ok');
    vHtml = replaceById(vHtml, 'vUpdatedAt', 'span', `Updated: ${dateStr}`);
    vHtml = replaceById(vHtml, 'vLayeredMae', 'strong', layeredMaeTxt);
    vHtml = replaceById(vHtml, 'vCloudBase', 'small', cloudBaseTxt);
    vHtml = replaceById(vHtml, 'vStations', 'strong', stationsTxt);
    vHtml = replaceById(vHtml, 'vProspCount', 'small', prospTxt);
    vHtml = replaceById(vHtml, 'vHp30Bins', 'strong', hpBinsTxt);
    vHtml = replaceById(vHtml, 'vHp30Events', 'small', hpEvTxt);
    vHtml = replaceById(vHtml, 'vL1Auc', 'strong', l1AucTxt);
    vHtml = replaceById(vHtml, 'vL1Note', 'small', l1NoteTxt);
    vHtml = replaceById(vHtml, 'vOpticalStatus', 'strong', optValTxt);
    vHtml = replaceById(vHtml, 'vOpticalNote', 'small', optNoteTxt);
    vHtml = replaceById(vHtml, 'vDisclaimer', 'p', discTxt);
    fs.writeFileSync(VERIF_HTML_PATH, vHtml, 'utf8');
  }

  // Keep sitemap.xml <lastmod> synchronized with today's UTC date
  const SITEMAP_PATH = path.join(ROOT, 'sitemap.xml');
  if (fs.existsSync(SITEMAP_PATH)) {
    const todayUtc = nowIso.slice(0, 10);
    const prevXml = fs.readFileSync(SITEMAP_PATH, 'utf8');
    const nextXml = prevXml.replace(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/g, `<lastmod>${todayUtc}</lastmod>`);
    if (nextXml !== prevXml) fs.writeFileSync(SITEMAP_PATH, nextXml, 'utf8');
  }

  console.log('Generated verification/latest.json + static SSR verification/index.html + sitemap.xml:');
  console.log(jsonStr);
}

run().catch(err => {
  console.error('Verification scorecard error:', err);
  process.exit(1);
});
