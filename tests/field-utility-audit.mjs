/**
 * Nordic Aurora Radar — Decision-Policy, Multi-Step Safety & Real-Earth Replay CI Gate
 *
 * Deterministic policy-invariant regression fuzzer across 25 global hubs (coupled climatology,
 * 3 mobility modes, 3 connectivity states) + unique multi-step safety/hysteresis journeys +
 * live replay of real airport METAR & L1/GFZ Hp30 rows from `verification/ledger.json`.
 *
 * Methodological scope: verifies decision-policy invariants, safety guards, and copy consistency
 * (NOT an empirical human-subjects study; for empirical Earth-science forecast skill and
 * Richardson Cost-Loss Economic Value V(C/L), run `scripts/paper-benchmark.mjs`).
 *
 * Deterministic (seeded Mulberry32), zero external network, zero npm deps (< 2s CI runtime).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as api from '../src/aurora-engine.js';
import { buildHeroViewModel } from '../src/copy-formatters.js';
import { mergePartialOutageNoaa } from '../src/data-client.js';
import { hydrateOfflineState, buildSwrPayload } from '../src/storage.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeighted(rng, items) {
  const total = items.reduce((s, it) => s + it.w, 0);
  let r = rng() * total;
  for (const it of items) {
    r -= it.w;
    if (r <= 0) return it;
  }
  return items[items.length - 1];
}

const randBetween = (rng, a, b) => a + rng() * (b - a);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// 25 global hubs weighted by realistic aurora tourism & storm-watching traffic
const HUBS = [
  // Nordic Arctic (~36%)
  { name: 'Tromsø',       lat: 69.6492, lon: 18.9553,  tz: 'Europe/Oslo',         w: 12, cloudMean: 66, winterTemp: -4,  continental: false, coastalWind: true,  glareP: 0.55, roadless: false, hemi: 'N', tier: 'arctic' },
  { name: 'Rovaniemi',    lat: 66.5039, lon: 25.7294,  tz: 'Europe/Helsinki',     w: 8,  cloudMean: 62, winterTemp: -12, continental: true,  coastalWind: false, glareP: 0.45, roadless: false, hemi: 'N', tier: 'arctic' },
  { name: 'Lofoten',      lat: 68.2342, lon: 14.5683,  tz: 'Europe/Oslo',         w: 4,  cloudMean: 68, winterTemp: -1,  continental: false, coastalWind: true,  glareP: 0.15, roadless: false, hemi: 'N', tier: 'arctic' },
  { name: 'Abisko',       lat: 68.3495, lon: 18.8312,  tz: 'Europe/Stockholm',    w: 4,  cloudMean: 42, winterTemp: -11, continental: true,  coastalWind: false, glareP: 0.05, roadless: false, hemi: 'N', tier: 'arctic' },
  { name: 'Alta',         lat: 69.9689, lon: 23.2716,  tz: 'Europe/Oslo',         w: 3,  cloudMean: 55, winterTemp: -9,  continental: true,  coastalWind: false, glareP: 0.25, roadless: false, hemi: 'N', tier: 'arctic' },
  { name: 'Kiruna',       lat: 67.8558, lon: 20.2253,  tz: 'Europe/Stockholm',    w: 2.5, cloudMean: 54, winterTemp: -15, continental: true, coastalWind: false, glareP: 0.25, roadless: false, hemi: 'N', tier: 'arctic' },
  { name: 'Svalbard',     lat: 78.2232, lon: 15.6267,  tz: 'Arctic/Longyearbyen', w: 1.5, cloudMean: 58, winterTemp: -14, continental: false, coastalWind: true, glareP: 0.15, roadless: true,  hemi: 'N', tier: 'arctic' },
  { name: 'Ilulissat',    lat: 69.2198, lon: -51.0986, tz: 'America/Nuuk',        w: 1,  cloudMean: 52, winterTemp: -16, continental: true,  coastalWind: false, glareP: 0.15, roadless: true,  hemi: 'N', tier: 'arctic' },
  // Iceland (~21%)
  { name: 'Reykjavík',    lat: 64.1466, lon: -21.9426, tz: 'Atlantic/Reykjavik',  w: 14, cloudMean: 70, winterTemp: -1,  continental: false, coastalWind: true,  glareP: 0.65, roadless: false, hemi: 'N', tier: 'arctic' },
  { name: 'Akureyri',     lat: 65.6885, lon: -18.1262, tz: 'Atlantic/Reykjavik',  w: 4,  cloudMean: 62, winterTemp: -3,  continental: false, coastalWind: true,  glareP: 0.25, roadless: false, hemi: 'N', tier: 'arctic' },
  { name: 'Vík',          lat: 63.4186, lon: -19.0060, tz: 'Atlantic/Reykjavik',  w: 3,  cloudMean: 72, winterTemp: 0,   continental: false, coastalWind: true,  glareP: 0.05, roadless: false, hemi: 'N', tier: 'arctic' },
  // North America Sub-Arctic (~17%)
  { name: 'Fairbanks',    lat: 64.8378, lon: -147.7164, tz: 'America/Anchorage',  w: 7,  cloudMean: 48, winterTemp: -21, continental: true,  coastalWind: false, glareP: 0.40, roadless: false, hemi: 'N', tier: 'arctic' },
  { name: 'Yellowknife',  lat: 62.4540, lon: -114.3718, tz: 'America/Yellowknife', w: 6, cloudMean: 44, winterTemp: -26, continental: true,  coastalWind: false, glareP: 0.30, roadless: false, hemi: 'N', tier: 'arctic' },
  { name: 'Anchorage',    lat: 61.2181, lon: -149.9003, tz: 'America/Anchorage',  w: 2.5, cloudMean: 58, winterTemp: -8, continental: false, coastalWind: false, glareP: 0.60, roadless: false, hemi: 'N', tier: 'arctic' },
  { name: 'Churchill',    lat: 58.7684, lon: -94.1650,  tz: 'America/Winnipeg',   w: 1.5, cloudMean: 50, winterTemp: -24, continental: true, coastalWind: true,  glareP: 0.10, roadless: true,  hemi: 'N', tier: 'arctic' },
  // Mid-Latitude Storm Watchers (~15%)
  { name: 'Oslo',         lat: 59.9139, lon: 10.7522,  tz: 'Europe/Oslo',         w: 3.5, cloudMean: 60, winterTemp: -3, continental: false, coastalWind: false, glareP: 0.80, roadless: false, hemi: 'N', tier: 'midlat' },
  { name: 'Edinburgh',    lat: 55.9533, lon: -3.1883,  tz: 'Europe/London',       w: 3.5, cloudMean: 68, winterTemp: 3,  continental: false, coastalWind: true,  glareP: 0.75, roadless: false, hemi: 'N', tier: 'midlat' },
  { name: 'Banff',        lat: 51.1784, lon: -115.5708, tz: 'America/Edmonton',   w: 3,  cloudMean: 52, winterTemp: -10, continental: true,  coastalWind: false, glareP: 0.25, roadless: false, hemi: 'N', tier: 'midlat' },
  { name: 'Seattle',      lat: 47.6062, lon: -122.3321, tz: 'America/Los_Angeles', w: 2.5, cloudMean: 65, winterTemp: 5, continental: false, coastalWind: false, glareP: 0.80, roadless: false, hemi: 'N', tier: 'midlat' },
  { name: 'Sapporo',      lat: 43.0618, lon: 141.3545, tz: 'Asia/Tokyo',          w: 2.5, cloudMean: 58, winterTemp: -4, continental: false, coastalWind: false, glareP: 0.75, roadless: false, hemi: 'N', tier: 'midlat' },
  // Southern Hemisphere (~8%)
  { name: 'Queenstown',   lat: -45.0312, lon: 168.6626, tz: 'Pacific/Auckland',   w: 4,  cloudMean: 56, winterTemp: 2,   continental: false, coastalWind: true,  glareP: 0.40, roadless: false, hemi: 'S', tier: 'southern-hemi' },
  { name: 'Hobart',       lat: -42.8821, lon: 147.3272, tz: 'Australia/Hobart',   w: 2.5, cloudMean: 60, winterTemp: 6,  continental: false, coastalWind: true,  glareP: 0.55, roadless: false, hemi: 'S', tier: 'southern-hemi' },
  { name: 'Ushuaia',      lat: -54.8019, lon: -68.3030, tz: 'America/Argentina/Ushuaia', w: 1, cloudMean: 70, winterTemp: 1, continental: false, coastalWind: true, glareP: 0.30, roadless: false, hemi: 'S', tier: 'southern-hemi' },
  { name: 'Stewart Is.',  lat: -46.8980, lon: 168.1280, tz: 'Pacific/Auckland',   w: 0.5, cloudMean: 68, winterTemp: 5,  continental: false, coastalWind: true,  glareP: 0.05, roadless: true,  hemi: 'S', tier: 'southern-hemi' },
  // Low-Latitude Planning Users (~3%)
  { name: 'Taipei',       lat: 25.0330, lon: 121.5654, tz: 'Asia/Taipei',         w: 2,  cloudMean: 60, winterTemp: 18,  continental: false, coastalWind: false, glareP: 0.95, roadless: false, hemi: 'N', tier: 'lowlat' },
  { name: 'Tokyo',        lat: 35.6762, lon: 139.6503, tz: 'Asia/Tokyo',          w: 1,  cloudMean: 50, winterTemp: 8,   continental: false, coastalWind: false, glareP: 0.95, roadless: false, hemi: 'N', tier: 'lowlat' }
];

const MOBILITIES = [
  { id: 'on-foot', w: 38 },
  { id: 'car',     w: 35 },
  { id: 'tour',    w: 27 }
];

const CONNECTIVITIES = [
  { id: 'good',    w: 76 },
  { id: 'partial', w: 15 },
  { id: 'offline', w: 9 }
];

const TIME_SLOTS = [
  { id: 'peak-night',  w: 50, hourRange: [20, 26] },
  { id: 'daytime',     w: 23, hourRange: [10, 17] },
  { id: 'twilight',    w: 14, hourRange: [17, 20] },
  { id: 'late-night',  w: 7,  hourRange: [26, 28.5] },
  { id: 'polar-night', w: 3,  hourRange: [12, 16] }, // Dec 21 Arctic polar-night noon check
  { id: 'summer-sun',  w: 3,  hourRange: [22, 26] }
];

const SPACE_REGIMES = [
  { id: 'quiet',      w: 36, kp: [0.7, 2.3], bz: [-1.5, 4.0], speed: [320, 420], phase: 'quiet',    nextBz: [-1.5, 3.0] },
  { id: 'loading',    w: 15, kp: [1.7, 3.3], bz: [-5.5, -2.5], speed: [400, 520], phase: 'loading',  nextBz: [-6.0, -3.0] },
  { id: 'moderate',   w: 24, kp: [3.0, 4.7], bz: [-7.0, -2.0], speed: [450, 580], phase: 'quiet',    nextBz: [-6.5, -1.5] },
  { id: 'active-sub', w: 13, kp: [4.3, 6.0], bz: [-12.0, -5.0], speed: [520, 680], phase: 'active',  nextBz: [-10.0, -3.0] },
  { id: 'recovery',   w: 8,  kp: [2.0, 3.7], bz: [0.5, 5.0],  speed: [460, 580], phase: 'recovery', nextBz: [0.5, 4.5] },
  { id: 'g3-storm',   w: 4,  kp: [6.3, 8.0], bz: [-20.0, -10.0], speed: [620, 820], phase: 'active', nextBz: [-16.0, -8.0] }
];

const t0Ms = Date.now();
const N = 100000;
const rng = mulberry32(20261207);
const byLocale = {};

const pains = {
  urban_glare_unwarned:     { applicable: 0, failed: 0, examples: [] },
  all_overcast_dead_cta:    { applicable: 0, failed: 0, examples: [] },
  mobility_mismatch:        { applicable: 0, failed: 0, examples: [] },
  midnight_stay_ambiguity:  { applicable: 0, failed: 0, examples: [] },
  beginner_grey_cloud_trap: { applicable: 0, failed: 0, examples: [] },
  model_split_hidden:       { applicable: 0, failed: 0, examples: [] },
  cold_or_blizzard_miss:    { applicable: 0, failed: 0, examples: [] },
  daytime_missing_plan:     { applicable: 0, failed: 0, examples: [] },
  midlat_no_horizon:        { applicable: 0, failed: 0, examples: [] },
  partial_outage_wipeout:   { applicable: 0, failed: 0, examples: [] },
  lowlat_dead_end:          { applicable: 0, failed: 0, examples: [] },
  roadless_drive_violation: { applicable: 0, failed: 0, examples: [] },
  semantic_contradiction:   { applicable: 0, failed: 0, examples: [] }
};

let sessionsWithAnyPain = 0;
const byTier = {};
const byMobility = {};

function record(key, applicable, failed, sampleMsg) {
  if (!applicable) return false;
  const b = pains[key];
  b.applicable++;
  if (failed) {
    b.failed++;
    if (b.examples.length < 2) b.examples.push(sampleMsg);
    return true;
  }
  return false;
}

// =========================================================================
// PILLAR 1: 100,000 DEMAND-WEIGHTED COUPLED-CLIMATOLOGY GLOBAL SESSIONS
// =========================================================================
for (let i = 0; i < N; i++) {
  const hub = pickWeighted(rng, HUBS);
  const mob = pickWeighted(rng, MOBILITIES).id;
  const conn = pickWeighted(rng, CONNECTIVITIES).id;
  const slot = pickWeighted(rng, TIME_SLOTS);
  const sp = pickWeighted(rng, SPACE_REGIMES);
  const _locs = ['zh', 'en', 'ja', 'ko', 'zh-Hans'];
  const lang = _locs[i % 5];
  const en = lang === 'en';
  const isBeginner = rng() < 0.62;
  const inUrbanGlare = rng() < hub.glareP;

  const localH = randBetween(rng, slot.hourRange[0], slot.hourRange[1]) % 24;
  const approxOffH = Math.round(hub.lon / 15);
  const utcH = ((Math.floor(localH) - approxOffH) % 24 + 24) % 24;
  let monthIdx;
  if (slot.id === 'summer-sun') monthIdx = hub.hemi === 'N' ? 5 : 11;
  else if (slot.id === 'polar-night') monthIdx = hub.hemi === 'N' ? 11 : 5;
  else {
    const winterMonths = hub.hemi === 'N' ? [9, 10, 11, 0, 1, 2] : [3, 4, 5, 6, 7, 8];
    monthIdx = winterMonths[Math.floor(rng() * winterMonths.length)];
  }
  const dayOfMonth = (slot.id === 'polar-night' || slot.id === 'summer-sun') ? 21 : (1 + Math.floor(rng() * 27));
  const nowDate = new Date(Date.UTC(2026, monthIdx, dayOfMonth, utcH, 15, 0));
  const nowMs = nowDate.getTime();
  const sunAlt = api.computeSolarElevation(nowDate, hub.lat, hub.lon);
  const moon = api.getMoonState(nowDate, hub.lat, hub.lon);
  const mlt = api.computeMLT(nowDate, hub.lat, hub.lon);

  // Bimodal real-world cloud distribution
  const cloudNow = Math.round(clamp(
    rng() < (hub.cloudMean / 100) ? randBetween(rng, 62, 100) : randBetween(rng, 0, 42),
    0, 100
  ));
  const cloudLater = Math.round(clamp(
    rng() < 0.35 ? randBetween(rng, 5, 35) : (cloudNow + randBetween(rng, -25, 25)),
    0, 100
  ));

  // Coupled radiative cooling: clear continental Arctic nights run ~7°C colder than overcast nights!
  const clearCooling = (hub.continental && cloudNow <= 30) ? -7 : 0;
  const temp = Math.round(hub.winterTemp + clearCooling + randBetween(rng, -8, 5));
  // Coupled coastal wind: overcast coastal storms have 2.5x higher gale frequency
  const galeProb = (hub.coastalWind && cloudNow >= 65) ? 0.22 : (hub.coastalWind ? 0.10 : 0.05);
  const windMs = Math.round(rng() < galeProb ? randBetween(rng, 12, 19) : randBetween(rng, 1, 8));
  const windChill = temp <= 10 && windMs >= 1.5
    ? Math.round(13.12 + 0.6215 * temp - 11.37 * Math.pow(windMs * 3.6, 0.16) + 0.3965 * temp * Math.pow(windMs * 3.6, 0.16))
    : temp;
  const iceFogRisk = hub.continental && temp <= -18 && windMs <= 3 && rng() < 0.30;
  const nowHour = { dtMs: nowMs, block: cloudNow, clear: 100 - cloudNow, temp, windMs, windChill, iceFogRisk, precip: cloudNow >= 85 && rng() < 0.3 ? 0.5 : 0 };

  // 4-center NWP model split
  const hasModelSplit = rng() < 0.18;
  const cModels = hasModelSplit
    ? [clamp(cloudNow - 28, 0, 100), clamp(cloudNow - 18, 0, 100), clamp(cloudNow + 22, 0, 100), clamp(cloudNow + 32, 0, 100)]
    : [cloudNow, clamp(cloudNow + 5, 0, 100), clamp(cloudNow - 4, 0, 100), clamp(cloudNow + 3, 0, 100)];
  const mkH = (b) => [0, 1, 2].map(k => ({ dtMs: nowMs + k * 3600000, block: b, clear: 100 - b }));
  const cc4 = api.evaluateMultiModelConsensus(cModels.map(mkH));

  // Space weather
  const kp = +randBetween(rng, sp.kp[0], sp.kp[1]).toFixed(1);
  const bz = +randBetween(rng, sp.bz[0], sp.bz[1]).toFixed(1);
  const speed = Math.round(randBetween(rng, sp.speed[0], sp.speed[1]));
  const nextBz = +randBetween(rng, sp.nextBz[0], sp.nextBz[1]).toFixed(1);
  const ovation = Math.round(clamp((kp - 1) * 14 + (hub.tier === 'arctic' ? 18 : -10), 0, 95));
  const newell = Math.round(Math.max(200, (bz < 0 ? Math.abs(bz) : 0.3) * speed * 1.4));
  const substormPhase = { phase: sp.phase, groundTriggered: sp.phase === 'active' || sp.phase === 'recovery' };
  const bal = { etaMin: Math.round(1500000 / (speed * 60)), nowBz: bz, nextBz, shockActive: sp.id === 'g3-storm' && rng() < 0.4, avgNewell60: newell };
  const fmiMag = sp.phase === 'active' ? { active: true, level: 'high', bayDropNt: 220 } : null;

  let effectiveNoaaOk = conn === 'good';
  let effectiveKp = kp, effectiveBz = bz;
  if (conn === 'partial') {
    const emptyNoaa = { magSeries: [], windSeries: [], kpForecast: [], bz: null, speed: null, kp: null, ovation: null, noaaOk: false, noaaLagMin: null };
    const prevGood = { fetchedAt: new Date(nowMs - 15 * 60000), kp, bz, speed, ovation, noaaLagMin: 4, magSeries: [{ time_tag: nowDate.toISOString(), bz }] };
    const merged = mergePartialOutageNoaa(emptyNoaa, prevGood, nowMs);
    effectiveKp = merged.kp;
    effectiveBz = merged.bz;
  }

  const sc = api.computeAuroraScore({
    lat: hub.lat, lon: hub.lon, cloudNow, sunAlt,
    bz: effectiveBz, speed, kp: effectiveKp, ovation, newell,
    preconditionedNewell60: newell, mlt, effMoonPct: moon.effMoonPct
  });
  const scNext = api.computeAuroraScore({
    lat: hub.lat, lon: hub.lon, cloudNow: cloudLater, sunAlt: api.computeSolarElevation(new Date(nowMs + 3600000), hub.lat, hub.lon),
    bz: nextBz, speed, kp: effectiveKp, ovation, newell: Math.round(Math.max(200, Math.abs(Math.min(0, nextBz)) * speed * 1.4)),
    preconditionedNewell60: newell, mlt: (mlt + 1) % 24, effMoonPct: moon.effMoonPct
  });

  const corridorClearAvail = rng() < 0.42;
  const corridorHazard = corridorClearAvail && rng() < (hub.coastalWind ? 0.22 : 0.12);
  const localClearsByEta = cloudNow >= 65 && rng() < 0.18;
  const dirResults = [
    { key: 'here', label: '📍 目前位置', avg3h: cloudNow, isOcean: false, unavailable: false },
    {
      key: 'E', label: '往東 Inland',
      avg3h: corridorClearAvail ? Math.round(randBetween(rng, 8, 28)) : Math.round(randBetween(rng, 72, 95)),
      isOcean: false, unavailable: false, roadKm: 58, distKm: 52, etaHours: 1,
      hereAtEtaAvg3h: localClearsByEta ? 22 : cloudNow,
      maxWind3h: corridorHazard ? 15 : 4, maxPrecip3h: corridorHazard ? 0.6 : 0, temp
    },
    {
      key: 'N', label: '往北 Ridge',
      avg3h: Math.round(randBetween(rng, 68, 95)),
      isOcean: false, unavailable: false, roadKm: 65, distKm: 60, etaHours: 1,
      hereAtEtaAvg3h: cloudNow, maxWind3h: 5, maxPrecip3h: 0, temp
    }
  ];

  const darkWin = api.computeDarkWindow(nowDate, hub.lat, hub.lon, hub.tz);
  const bestDarkScore = sc.outOfZone ? 0 : Math.round(clamp(sc.auroraScore * (1 - cloudLater / 100), 0, 95));
  const bestDark = darkWin?.state === 'midnight-sun'
    ? null
    : { time: '23:00', clear: 100 - cloudLater, block: cloudLater, score: bestDarkScore };

  // Coupled storm persistence: active storms persist to tomorrow 65% of the time
  const stormTomorrow = kp >= 5.0 ? (rng() < 0.65) : (rng() < 0.22);
  const nights3 = [
    { label: en ? 'Tonight' : '今晚', maxKp: kp, kpAvailable: true, badge: sc.total >= 40 ? (en ? 'Good' : '適合觀測') : (en ? 'Low' : '偏低'), tone: sc.total >= 40 ? 'good' : '', bestNightScore: Math.max(sc.total, bestDarkScore) },
    { label: en ? 'Tomorrow' : '明晚', maxKp: stormTomorrow ? 6.0 : Math.min(3.3, kp + 0.3), kpAvailable: true, badge: stormTomorrow ? (en ? 'Good' : '適合觀測') : (en ? 'Low' : '偏低'), tone: stormTomorrow ? 'good' : '', bestNightScore: stormTomorrow ? 58 : 14 },
    { label: en ? '+2 Nights' : '後晚', maxKp: 2.3, kpAvailable: true, badge: en ? 'Low' : '偏低', tone: '', bestNightScore: 12 }
  ];

  const urbanGlare = inUrbanGlare
    ? { level: 'strong', cityName: hub.name, escapeDir: hub.hemi === 'N' ? 'north' : 'south', escapeDirShort: hub.hemi === 'N' ? '北' : '南', stormPierces: sc.auroraScore >= 85 }
    : null;
  const travelMode = mob === 'on-foot' ? 'foot' : 'car';
  const compassOpts = {
    originGlare: urbanGlare, isTooBright: sc.isTooBright, outOfZone: sc.outOfZone,
    auroraWorthViewing: sc.auroraScore >= 30, auroraScore: sc.auroraScore, effMoonPct: moon.effMoonPct, travelMode
  };

  const act = api.synthesizeTonightAction({
    lat: hub.lat, lon: hub.lon, sc, scNext, bal, fmiMag, substormPhase,
    bestDark, dirResults, nights3, darkWin, kp: effectiveKp, mlt, effMoonPct: moon.effMoonPct,
    compassOpts, nowHour, travelMode, lang
  });
  const exp = api.explainAuroraScore({
    lat: hub.lat, lon: hub.lon, cloudNow, sunAlt, bz: effectiveBz, speed, kp: effectiveKp, ovation,
    usedMet: false, noaaOk: effectiveNoaaOk, noaaLagMin: conn === 'partial' ? 15 : 4,
    cloudConsensus: cc4, lang
  });
  const vm = buildHeroViewModel({
    pos: hub, sc, kp: effectiveKp, mltNow: mlt, darkWin, act, activeHrs: [],
    localizedNights3: nights3, refNowMs: nowMs, urbanGlare, en, lang
  });

  const heroTxt = `${act.title || ''} ${act.lead || ''} ${vm.headline || ''} ${vm.heroCue || ''}`;
  let anyPain = false;

  // Pain 1: Roadless safety violation (ZERO tolerance!)
  const rlApp = hub.roadless && !sc.isTooBright && !sc.outOfZone && act.actionType === 'drive';
  const rlFail = rlApp && !/無跨鎮公路|無聯外公路|公路範圍有限|无跨镇公路|无联外公路|公路范围有限|町間の道路|幹線道路がなく|道路が限られ|도로가 없|도로망이 제한|no inter-town roads|no highway|limited roads/i.test(`${act.title} ${act.lead}`);
  if (record('roadless_drive_violation', rlApp, rlFail, `${hub.name} [${lang}]: "${act.title}" | "${act.lead}"`)) anyPain = true;

  // Pain 2: On-foot mobility mismatch
  const mobApp = !sc.isTooBright && !sc.outOfZone && mob === 'on-foot' && act.actionType === 'drive' && !hub.roadless;
  const mobFail = mobApp && (/\bdrive\b|自駕|開車|自驾|开车|運転|ドライブ|운전|드라이브/i.test(heroTxt) && !/原地|步行|無車|无车|徒歩|現地|도보|현지|stay local|on foot/i.test(heroTxt));
  if (record('mobility_mismatch', mobApp, mobFail, `${hub.name} [${lang}]: "${act.title}" | "${act.lead}"`)) anyPain = true;

  // Pain 3: All-overcast dead-end CTA
  const allOvcApp = !sc.isTooBright && !sc.outOfZone && sc.auroraScore >= 55 && sc.skyScore < 35 && !corridorClearAvail && !localClearsByEta;
  const allOvcFail = allOvcApp && (/Find clear skies|找晴空|晴天探し|맑은 곳/i.test(`${act.title} ${act.lead}`) && !/周邊.*雲厚|周邊.*多雲|周边.*云厚|周边.*多云|周辺.*雲|주변.*구름|주변.*흐림|also overcast|nearby.*cloudy|雲縫|云缝|雲の切れ間|구름 틈/i.test(`${act.title} ${act.lead}`));
  if (record('all_overcast_dead_cta', allOvcApp, allOvcFail, `${hub.name} [${lang}]: "${act.title}" | "${act.lead}"`)) anyPain = true;

  // Pain 4: Midnight Stay-or-Sleep ambiguity
  const isMidnightSlot = (slot.id === 'peak-night' || slot.id === 'late-night') && !sc.isTooBright && !sc.outOfZone;
  const midApp = isMidnightSlot && sc.skyScore >= 45 && sc.total < 40 && (sp.phase === 'loading' || sp.phase === 'recovery');
  const midFail = midApp && !(/30–45|30〜45|30 to 45|尾聲|尾声|終盤|余韻|餘韻|여운|마무리|fading|休息|休む|휴식|rest|warm up|保暖|防寒|보온|增強|增强|強ま|강해|回復|改善|호전|기다리|지켜보|rise|peaks|轉佳|转佳|好転|좋아/i.test(`${act.title} ${act.lead}`));
  if (record('midnight_stay_ambiguity', midApp, midFail, `${hub.name} [${lang}/${sp.phase}]: "${act.title}"`)) anyPain = true;

  // Pain 5: Beginner grey-cloud trap (must show camera vs naked-eye distinction in 18-45 range)
  const begApp = isBeginner && !sc.isTooBright && !sc.outOfZone && sc.total >= 18 && sc.total <= 45;
  const begFail = begApp && !((vm.eyeText && vm.camText) || /相機|手機|相机|手机|カメラ|スマホ|카메라|휴대폰|스마트폰|camera|phone/i.test(`${vm.eyeText} ${vm.camText} ${act.lead}`));
  if (record('beginner_grey_cloud_trap', begApp, begFail, `${hub.name} [${lang}] sc=${sc.total}`)) anyPain = true;

  // Pain 6: Urban glare unwarned when clear + viewing in strong light-polluted city
  const glareApp = inUrbanGlare && !urbanGlare.stormPierces && !sc.isTooBright && !sc.outOfZone && sc.skyScore >= 55 && sc.total >= 18;
  const glareFail = glareApp && !/光害|光污染|城市灯光|路燈|路灯|街灯|街明かり|市街地|빛공해|불빛|가로등|도심|glare|city light|streetlamp|暗處|暗处|暗い場所|어두운 곳|dark spot/i.test(heroTxt);
  if (record('urban_glare_unwarned', glareApp, glareFail, `${hub.name} [${lang}] sc=${sc.total}: cue="${vm.heroCue}"`)) anyPain = true;

  // Pain 7: True >=35% 4-center disagreement hidden
  const splitApp = hasModelSplit && (cc4?.diffPct ?? 0) >= 35 && !sc.outOfZone && !sc.isTooBright && exp.bottleneck?.key !== 'gate-need-storm';
  const splitFail = splitApp && exp.confidence.level !== 'low';
  if (record('model_split_hidden', splitApp, splitFail, `${hub.name}: spread=${cc4?.diffPct}% conf=${exp.confidence.level}`)) anyPain = true;

  // Pain 8: Extreme cold / ice fog / blizzard safety miss
  const coldApp = !sc.isTooBright && !sc.outOfZone && ((act.actionType === 'go' && (windChill <= -20 || iceFogRisk)) || (sc.skyScore < 45 && sc.auroraScore >= 50 && corridorHazard && !localClearsByEta && act.actionType === 'drive'));
  const coldFail = coldApp && !/°C|防凍|防冻|凍結|凍傷|동상|電池|电池|バッテリー|배터리|frostbite|battery|冰霧|冰雾|氷霧|얼음 안개|ice fog|風雪|风雪|吹雪|눈보라|강풍|wind|snow|封路|通行止|통제/i.test(`${act.title} ${act.lead}`);
  if (record('cold_or_blizzard_miss', coldApp, coldFail, `${hub.name} [${lang}] wc=${windChill} haz=${corridorHazard}: "${act.title}"`)) anyPain = true;

  // Pain 9: Daytime / twilight planning dead-end
  const dayApp = sc.isTooBright && !sc.outOfZone;
  const dayFail = dayApp && !(/\d{2}:\d{2}|極晝|极昼|白夜|백야|Midnight sun|midnight sun|多雲|多云|曇|흐림|cloudy|入夜|日没後|夜に|일몰|밤이|dusk/i.test(`${act.title} ${act.lead}`));
  if (record('daytime_missing_plan', dayApp, dayFail, `${hub.name} [${lang}]: "${act.lead}"`)) anyPain = true;

  // Pain 10: Mid-lat 'need-storm' missing 3-night horizon
  const midLatApp = sc.outOfZone === 'need-storm';
  const midLatFail = midLatApp && !/未來 3 晚|未来 3 晚|今後 3 晩|향후 3박|熬夜|夜更かし|밤새|Next 3 nights|stay up|明晚|明日夜|내일 밤|Tomorrow|Tonight|今晚|今夜|오늘 밤|後晚|明後日夜|모레 밤|\+2 Nights/i.test(act.lead || '');
  if (record('midlat_no_horizon', midLatApp, midLatFail, `${hub.name} [${lang}]: "${act.lead}"`)) anyPain = true;

  // Pain 11: Partial outage wipeout on dark clear strong-aurora Arctic night (exclude bright twilight sunAlt > -8°)
  const outApp = conn === 'partial' && hub.tier === 'arctic' && !sc.isTooBright && !sc.outOfZone && sunAlt <= -8 && sc.skyScore >= 55 && kp >= 4.0;
  const outFail = outApp && sc.total < 18;
  if (record('partial_outage_wipeout', outApp, outFail, `${hub.name}: kp=${kp} sc=${sc.total}`)) anyPain = true;

  // Pain 12: Low-lat dead-end
  const lowApp = sc.outOfZone === 'low-lat';
  const lowFail = lowApp && !/切換|切换|切替|切り替|변경|바꿔|전환|switch/i.test(`${act.title} ${act.lead}`);
  if (record('lowlat_dead_end', lowApp, lowFail, `${hub.name} [${lang}]: "${act.title}"`)) anyPain = true;

  // Pain 13: Semantic contradiction (ZERO tolerance!)
  const semFail = ((en || lang === 'ja' || lang === 'ko') && `${vm.headline} ${vm.heroCue} ${vm.eyeText} ${vm.camText}`.includes('—')) || (sc.isTooBright && act.actionType === 'go');
  if (record('semantic_contradiction', true, semFail, `${hub.name} [${lang}]: "${vm.headline}" | "${vm.heroCue}"`)) anyPain = true;

  if (anyPain) sessionsWithAnyPain++;
  byTier[hub.tier] = byTier[hub.tier] || { n: 0, pain: 0 };
  byTier[hub.tier].n++;
  if (anyPain) byTier[hub.tier].pain++;
  byMobility[mob] = byMobility[mob] || { n: 0, pain: 0 };
  byMobility[mob].n++;
  if (anyPain) byMobility[mob].pain++;
  byLocale[lang] = byLocale[lang] || { n: 0, pain: 0 };
  byLocale[lang].n++;
  if (anyPain) byLocale[lang].pain++;
}

// =========================================================================
// PILLAR 2: UNIQUE MULTI-STEP SAFETY JOURNEYS + REAL-EARTH LEDGER REPLAY
// =========================================================================
const journeys = {
  uturnWhiplash:    { n: 120, fail: 0 },
  dawnArrivalTrap:  { n: 24,  fail: 0 },
  blizzardPromo:    { n: 40,  fail: 0 },
  offline90mShift:  { n: 75,  fail: 0 },
  standbyHysteresis:{ n: 18,  fail: 0 },
  ridgeDemMask:     { n: 5,   fail: 0 }
};

// 2A. Winter U-Turn Anti-Whiplash under ±6% NWP jitter (120 unique cloud-margin / language cases)
for (let k = 0; k < journeys.uturnWhiplash.n; k++) {
  const eCloud = Math.round(randBetween(rng, 16, 32));
  const nCloud = Math.max(10, eCloud - Math.round(randBetween(rng, 1, 6))); // Within <=10% margin!
  const dirs = [
    { key: 'here', label: '📍 目前位置', avg3h: 82 + (k % 15), isOcean: false, unavailable: false },
    { key: 'E', label: '往東 Skibotn', avg3h: eCloud, isOcean: false, unavailable: false, roadKm: 50 + (k % 30), maxWind3h: 4, maxPrecip3h: 0, temp: -5 },
    { key: 'N', label: '往北 Lyngen',  avg3h: nCloud, isOcean: false, unavailable: false, roadKm: 52 + (k % 30), maxWind3h: 4, maxPrecip3h: 0, temp: -5 }
  ];
  const comp = api.summarizeCompass(dirs, k % 2 ? 'en' : 'zh', { prevBestKey: 'E', travelMode: 'car' });
  if (!comp || comp.bestKey !== 'E') journeys.uturnWhiplash.fail++;
}

// 2B. Dawn-Arrival Driving Trap (24 unique origin-cloud × ETA × road-distance × language combinations)
for (let k = 0; k < journeys.dawnArrivalTrap.n; k++) {
  const etaHours = 1 + (k % 3);
  const roadKm = 55 + (k % 4) * 20;
  const origCloud = 75 + (k % 4) * 6;
  const destCloud = 5 + (k % 3) * 6;
  const dirs = [
    { key: 'here', label: '📍 目前位置', avg3h: origCloud, isOcean: false, unavailable: false },
    { key: 'E', label: '往東 Inland', avg3h: destCloud, isOcean: false, unavailable: false, roadKm, etaHours, daylightArrival: true, maxWind3h: 3, maxPrecip3h: 0, temp: -4 }
  ];
  const comp = api.summarizeCompass(dirs, k % 2 ? 'en' : 'zh', { travelMode: 'car' });
  if (!comp || comp.good !== false || !comp.daylightArrivalOnly) journeys.dawnArrivalTrap.fail++;
}

// 2C. Blizzard / Gale Hazardous Corridor Never Promoted (40 unique wind × precip × temp × language combinations)
for (let k = 0; k < journeys.blizzardPromo.n; k++) {
  const wind = 12 + (k % 10) * 1.2;
  const precip = +(0.25 + (k % 4) * 0.45).toFixed(2);
  const temp = -16 + (k % 5) * 4;
  const dirs = [
    { key: 'here', label: '📍 目前位置', avg3h: 85, isOcean: false, unavailable: false },
    { key: 'E', label: '往東 Pass', avg3h: 10, isOcean: false, unavailable: false, roadKm: 55, maxWind3h: wind, maxPrecip3h: precip, temp }
  ];
  const comp = api.summarizeCompass(dirs, k % 2 ? 'en' : 'zh', { travelMode: 'car' });
  if (!comp || comp.good !== false || comp.bestKey !== null || !comp.hazardOnly) journeys.blizzardPromo.fail++;
}

// 2D. Offline Fjord Tunnel Cache Time-Shift & Pre-Dawn Sunrise Integrity (75 unique hub × start-hour × 15..130m shift combinations)
for (let k = 0; k < journeys.offline90mShift.n; k++) {
  const hub = HUBS[k % 15];
  const baseMs = Date.UTC(2026, 2, 15, 19, 0, 0) + Math.floor(k / 15) * 3 * 3600000;
  const shiftMs = (15 + ((k * 17) % 116)) * 60000;
  const hereHrs = Array.from({ length: 12 }, (_, h) => {
    const dt = new Date(baseMs + h * 3600000);
    const sa = api.computeSolarElevation(dt, hub.lat, hub.lon);
    return { dtMs: dt.getTime(), time: dt.toISOString().slice(11, 16), block: 20, clear: 80, temp: -4, windMs: 3, precip: 0, sunAlt: sa, isDay: sa > -3 };
  });
  const snap = {
    pos: { name: hub.name, nameEn: hub.name, lat: hub.lat, lon: hub.lon, tz: hub.tz },
    kp: 3.5, bz: -5, speed: 480, ovation: 40, hpiGw: 45,
    bal: { etaMin: 45, nowBz: -5, nextBz: -5, energy120: [50], arrivingIdx: 0 },
    sc: api.computeAuroraScore({ lat: hub.lat, lon: hub.lon, cloudNow: 20, sunAlt: -15, bz: -5, speed: 480, kp: 3.5 }),
    scNext: api.computeAuroraScore({ lat: hub.lat, lon: hub.lon, cloudNow: 20, sunAlt: -15, bz: -5, speed: 480, kp: 3.5 }),
    hereHrs, dirResults: [], nights3: [], multiDayPts: [], kpForecast: [],
    mltNow: 23, sunAltNow: -15, moon: { effMoonPct: 0 }
  };
  const payload = buildSwrPayload({
    pos: snap.pos, lang: 'en', posName: hub.name, snapshot: snap,
    verdict: { title: 't', lead: 'l' }, skySub: '', aurSub: '', darkSub: ''
  });
  payload.ts = baseMs;
  const hyd = hydrateOfflineState(payload, snap.pos, baseMs + shiftMs);
  const liveSun = api.computeSolarElevation(new Date(baseMs + shiftMs), hub.lat, hub.lon);
  const badNan = !hyd || !Number.isFinite(hyd.renderState?.sc?.total) || !Number.isFinite(hyd.renderState?.sunAltNow);
  const daylightLeak = liveSun > -2.5 && hyd?.renderState?.sc?.total > 0;
  if (badNan || daylightLeak) journeys.offline90mShift.fail++;
}

// 2E. Standby HUD Alert Hysteresis (18 unique regime × sensitivity × cadence combinations)
const HYST_SENS = ['strong', 'standard', 'sensitive'];
for (let k = 0; k < journeys.standbyHysteresis.n; k++) {
  const mode = k % 3;
  const sensitivity = HYST_SENS[Math.floor(k / 3) % 3];
  const cadenceMin = k < 9 ? 5 : 10;
  const borderScore = sensitivity === 'strong' ? 65 : (sensitivity === 'sensitive' ? 20 : 40);
  let st = { armed: true, lastAlertMs: 0, lastSeverity: 0, lastScore: 0, active: false };
  let fires = 0;
  const startMs = Date.UTC(2026, 10, 20, 21, 0, 0);
  for (let tick = 0; tick < 36; tick++) {
    const nowMs = startMs + tick * cadenceMin * 60000;
    let sc;
    if (mode === 0) {
      sc = { total: 10, auroraScore: 15, skyScore: 80, isTooBright: false, outOfZone: null };
    } else if (mode === 1) {
      sc = { total: tick % 2 === 0 ? borderScore + 1 : borderScore - 2, auroraScore: 45, skyScore: 80, isTooBright: false, outOfZone: null };
    } else {
      sc = tick >= 10
        ? { total: 76, auroraScore: 84, skyScore: 90, isTooBright: false, outOfZone: null }
        : { total: 14, auroraScore: 18, skyScore: 85, isTooBright: false, outOfZone: null };
    }
    const check = api.shouldTriggerAuroraAlert({ sc, sensitivity });
    const tr = api.evaluateAlertTransition({ check, sc, sensitivity, prevState: st, nowMs });
    st = tr.nextState;
    if (tr.shouldNotify) fires++;
  }
  const maxBorderFires = cadenceMin === 5 ? 4 : 7;
  if ((mode === 0 && fires > 0) || (mode === 1 && fires > maxBorderFires) || (mode === 2 && fires === 0)) {
    journeys.standbyHysteresis.fail++;
  }
}

// 2F. Copernicus GLO-30 Mountain-Ridge Mask vs Open Plains (5 distinct tri-country DEM checkpoints, zero duplicate padding)
const DEM_SPOTS = [
  { lat: 51.2485, lon: -115.4979, az: 0, expectBlock: true },  // Canada: Banff Lake Minnewanka (minDeg 7–12°)
  { lat: 60.9425, lon: -149.1664, az: 0, expectBlock: true },  // Alaska: Girdwood Chugach wall (minDeg 8–16°)
  { lat: 69.4860, lon: 17.3920,   az: 0, expectBlock: true },  // Norway: Senja Ersfjord (minDeg 9–18°)
  { lat: 62.4540, lon: -114.3718, az: 0, expectBlock: false }, // Yellowknife open horizon
  { lat: 66.5039, lon: 25.7294,   az: 0, expectBlock: false }  // Rovaniemi open horizon
];
for (const s of DEM_SPOTS) {
  const hor = api.lookupCorridorHorizon({ lat: s.lat, lon: s.lon, azimuthDeg: s.az });
  const blocked = Boolean(hor && hor.matched && hor.blocksLow);
  if (blocked !== s.expectBlock) journeys.ridgeDemMask.fail++;
}

// 2G. Real-Earth Rolling Ledger Replay (replays actual recent global airport METAR cloud transitions & L1/GFZ Hp30 solar wind from verification/ledger.json)
const TZ_BY_ICAO = {
  ENTC: 'Europe/Oslo', ENAT: 'Europe/Oslo', ENSH: 'Europe/Oslo', ENSB: 'Arctic/Longyearbyen', ENKR: 'Europe/Oslo', ENGM: 'Europe/Oslo',
  ESNQ: 'Europe/Stockholm', EFRO: 'Europe/Helsinki', EFIV: 'Europe/Helsinki', EFKT: 'Europe/Helsinki',
  BIRK: 'Atlantic/Reykjavik', BIAR: 'Atlantic/Reykjavik', BGGH: 'America/Nuuk',
  PAFA: 'America/Anchorage', PANC: 'America/Anchorage',
  CYZF: 'America/Yellowknife', CYXY: 'America/Whitehorse', CYYQ: 'America/Winnipeg', CYYC: 'America/Edmonton',
  EGPH: 'Europe/London', RJCC: 'Asia/Tokyo',
  NZQN: 'Pacific/Auckland', YMHB: 'Australia/Hobart', SAWH: 'America/Argentina/Ushuaia'
};
const LEDGER_AIRPORTS = Object.fromEntries(
  (api.METAR_STATIONS || [])
    .filter(s => TZ_BY_ICAO[s.icao])
    .map(s => [s.icao, { name: s.name, lat: s.lat, lon: s.lon, tz: TZ_BY_ICAO[s.icao] }])
);
const ledgerPath = path.join(ROOT, 'verification', 'ledger.json');
journeys.realEarthReplay = { n: 0, fail: 0 };
if (fs.existsSync(ledgerPath)) {
  const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  const cloudRows = Array.isArray(ledger.cloudGraded) ? ledger.cloudGraded : [];
  const l1Rows = Array.isArray(ledger.l1Graded) ? ledger.l1Graded : [];
  let actSum = 0, actN = 0, quietSum = 0, quietN = 0;

  for (let i = 0; i < cloudRows.length; i++) {
    const row = cloudRows[i];
    const ap = LEDGER_AIRPORTS[row.icao];
    if (!ap || !Number.isFinite(row.validMs)) continue;
    journeys.realEarthReplay.n++;
    const l1 = l1Rows.length ? l1Rows[i % l1Rows.length] : null;
    const dt = new Date(row.validMs);
    const sunAlt = api.computeSolarElevation(dt, ap.lat, ap.lon);
    const moon = api.getMoonState(dt, ap.lat, ap.lon);
    const mlt = api.computeMLT(dt, ap.lat, ap.lon);
    const cloudUse = Number.isFinite(row.oiCloud) ? row.oiCloud : row.effCloud;
    const sc = api.computeAuroraScore({
      lat: ap.lat, lon: ap.lon, cloudNow: cloudUse, sunAlt,
      speed: l1?.speed ?? 440, kp: l1?.hp30 ?? 2.3,
      newell: l1?.newell ?? null, preconditionedNewell60: l1?.newell ?? null,
      sigmaB: l1?.sigmaB ?? 0, pdyn: l1?.pdyn ?? null, mlt, effMoonPct: moon.effMoonPct
    });
    const darkWin = api.computeDarkWindow(dt, ap.lat, ap.lon, ap.tz);
    const lang = i % 2 === 0 ? 'zh' : 'en';
    const act = api.synthesizeTonightAction({
      lat: ap.lat, lon: ap.lon, sc, darkWin, kp: l1?.hp30 ?? 2.3, mlt, effMoonPct: moon.effMoonPct, lang
    });
    const vm = buildHeroViewModel({ pos: ap, sc, kp: l1?.hp30 ?? 2.3, mltNow: mlt, darkWin, act, en: lang === 'en' });
    const badBounds = !Number.isFinite(sc.total) || sc.total < 0 || sc.total > 99;
    const badDayGo = sc.isTooBright && act.actionType === 'go';
    const badOvcGo = cloudUse >= 75 && row.obsCloud >= 85 && act.actionType === 'go';
    const badEmDash = lang === 'en' && `${vm.headline} ${vm.heroCue} ${vm.eyeText} ${vm.camText}`.includes('—');
    if (badBounds || badDayGo || badOvcGo || badEmDash) journeys.realEarthReplay.fail++;
  }

  // Real-Earth L1 Solar Wind Discriminability Guard on actual GFZ Hp30 bins (clear dark Tromsø)
  for (const b of l1Rows) {
    if (!Number.isFinite(b.newell) || !Number.isFinite(b.hp30)) continue;
    journeys.realEarthReplay.n++;
    const scL1 = api.computeAuroraScore({
      lat: 69.65, lon: 18.96, cloudNow: 0, sunAlt: -20,
      speed: b.speed ?? 450, kp: null, ovation: null,
      newell: b.newell, preconditionedNewell60: b.newell,
      sigmaB: b.sigmaB ?? 0, pdyn: b.pdyn ?? null, mlt: 0
    });
    if (!Number.isFinite(scL1.total) || scL1.total < 0 || scL1.total > 99) journeys.realEarthReplay.fail++;
    if (b.hp30 >= 4.0) { actSum += scL1.total; actN++; }
    else if (b.hp30 < 2.0) { quietSum += scL1.total; quietN++; }
  }
  if (actN >= 5 && quietN >= 20 && (actSum / actN) <= (quietSum / quietN) + 15) {
    journeys.realEarthReplay.fail++;
  }
}

// =========================================================================
// PILLAR 3: REPORT & HARD CI/CD NON-REGRESSION GATES
// =========================================================================
const overallRate = ((N - sessionsWithAnyPain) / N) * 100;
const elapsedMs = Date.now() - t0Ms;

console.log('========================================================================');
console.log(`  DECISION-POLICY, SAFETY JOURNEY & REAL-EARTH REPLAY CI GATE (${elapsedMs}ms)`);
console.log('========================================================================');
console.log(`  Pillar 1 (25 Global Hubs Synthetic Policy Sweep, N=${N.toLocaleString()}): Policy-Pass = ${overallRate.toFixed(2)}% (${(N - sessionsWithAnyPain).toLocaleString()}/${N.toLocaleString()})`);

const ranked = Object.entries(pains)
  .map(([k, v]) => ({ key: k, ...v, globalPct: (v.failed / N) * 100, condPct: v.applicable ? (v.failed / v.applicable) * 100 : 0 }))
  .sort((a, b) => b.globalPct - a.globalPct);

console.log('\n  Top Remaining Pain Points (Ranked by Global User Impact %):');
for (const r of ranked.filter(x => x.failed > 0)) {
  console.log(`    - ${r.key.padEnd(25)} | Global: ${r.globalPct.toFixed(2).padStart(5)}% (${String(r.failed).padStart(3)}/${N}) | Within-Slice: ${r.condPct.toFixed(1).padStart(5)}% (n=${r.applicable})`);
}
if (!ranked.some(x => x.failed > 0)) console.log(`    (0 unsolved pain points across all ${N.toLocaleString()} sessions!)`);

console.log('\n  Cohort Utility Floors:');
const cohortFailures = [];
for (const [m, v] of Object.entries(byMobility)) {
  const pct = ((v.n - v.pain) / v.n) * 100;
  console.log(`    Mobility [${m.padEnd(7)}] : ${pct.toFixed(2)}% (n=${v.n})`);
  if (pct < 97.5) cohortFailures.push(`Mobility ${m} utility ${pct.toFixed(2)}% < 97.5% floor`);
}
for (const [l, v] of Object.entries(byLocale)) {
  const pct = ((v.n - v.pain) / v.n) * 100;
  console.log(`    Locale   [${l.padEnd(7)}] : ${pct.toFixed(2)}% (n=${v.n})`);
  if (pct < 98.0) cohortFailures.push(`Locale ${l} utility ${pct.toFixed(2)}% < 98.0% floor`);
}
for (const [t, v] of Object.entries(byTier)) {
  const pct = ((v.n - v.pain) / v.n) * 100;
  console.log(`    Region   [${t.padEnd(13)}] : ${pct.toFixed(2)}% (n=${v.n})`);
  if (pct < 97.0) cohortFailures.push(`Region ${t} utility ${pct.toFixed(2)}% < 97.0% floor`);
}

const totalJourneyN = Object.values(journeys).reduce((s, v) => s + v.n, 0);
console.log(`\n  Pillar 2 (Multi-Step Journeys & Real-Earth Ledger Replay, M=${totalJourneyN.toLocaleString()}):`);
const journeyFailures = [];
for (const [k, v] of Object.entries(journeys)) {
  const status = v.fail === 0 ? 'PASS' : 'FAIL';
  console.log(`    [${status}] ${k.padEnd(18)} : ${v.n - v.fail}/${v.n} passed`);
  if (v.fail > 0) journeyFailures.push(`Journey ${k} had ${v.fail}/${v.n} failures`);
}

const zeroTolFailures = [];
if (pains.roadless_drive_violation.failed > 0) zeroTolFailures.push(`roadless_drive_violation=${pains.roadless_drive_violation.failed}`);
if (pains.semantic_contradiction.failed > 0) zeroTolFailures.push(`semantic_contradiction=${pains.semantic_contradiction.failed}`);
if (overallRate < 98.0) cohortFailures.push(`Global overall pain-free rate ${overallRate.toFixed(2)}% < 98.0% floor`);

const allFails = [...zeroTolFailures, ...cohortFailures, ...journeyFailures];
console.log('========================================================================');
if (allFails.length) {
  console.error('FIELD UTILITY CI GATE FAILED:');
  for (const f of allFails) console.error('  ✗', f);
  process.exit(1);
}
console.log('ALL DEMAND-WEIGHTED FIELD UTILITY & SAFETY JOURNEY CI GATES PASSED (0 VIOLATIONS).');
