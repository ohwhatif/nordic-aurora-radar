/**
 * Nordic Aurora Radar — Safe LocalStorage, Preferences & Offline SWR Cache
 *
 * Isolates all browser storage I/O behind defensive try/catch wrappers,
 * enforces coordinate-keyed SWR caching (never mixing cities), cleans up
 * legacy cache keys, and reconstructs full 3-tab offline render states.
 */

import {
  matchKnownCity, hasCjkChars, getMoonState, scoreHourlyForecast12, computeDistanceKm,
  computeSolarElevation, computeMLT, computeAuroraScore
} from './aurora-engine.js';

export const STORAGE_KEYS = {
  POS: 'aurora_pos_v2',
  RED: 'aurora_red_v1',
  LANG: 'aurora_lang_v4',
  SWR: 'aurora_swr_v6',
  LEGACY_CACHE: 'aurora_cache_v4',
  ENLIL: 'aurora_enlil_v1',
  WATCHLIST: 'aurora_trip_v1',
  ALERT_PREFS: 'aurora_alert_v1',
  TRAVEL_MODE: 'aurora_travel_mode_v1'
};

export const SWR_MAX_LOCATIONS = 5;
export const WATCHLIST_MAX = 5;
export const SWR_MAX_AGE_MS = 18 * 3600 * 1000;
export const ENLIL_TTL_MS = 6 * 3600 * 1000;

function getStorage(storeOpt) {
  if (storeOpt) return storeOpt;
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

export function safeGet(key, storeOpt) {
  try { return getStorage(storeOpt)?.getItem(key) ?? null; } catch { return null; }
}

export function safeSet(key, value, storeOpt) {
  try { getStorage(storeOpt)?.setItem(key, value); return true; } catch { return false; }
}

export function safeRemove(key, storeOpt) {
  try { getStorage(storeOpt)?.removeItem(key); return true; } catch { return false; }
}

export function safeReadJson(key, storeOpt) {
  const raw = safeGet(key, storeOpt);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch {
    safeRemove(key, storeOpt);
    return null;
  }
}

export function sanitizeSavedPos(sp) {
  if (!sp || typeof sp !== 'object') return null;
  if (typeof sp.lat !== 'number' || typeof sp.lon !== 'number') return null;
  if (!Number.isFinite(sp.lat) || !Number.isFinite(sp.lon) || sp.lat < -90 || sp.lat > 90 || sp.lon < -180 || sp.lon > 180) return null;
  let tz = (typeof sp.tz === 'string' && sp.tz.trim()) ? sp.tz.trim() : 'auto';
  if (tz !== 'auto') {
    try { new Intl.DateTimeFormat('en-CA', { timeZone: tz }); } catch { tz = 'auto'; }
  }
  const matched = matchKnownCity(sp.lat, sp.lon);
  const cleanStr = s => (typeof s === 'string' ? s.replace(/[\r\n\t<>]/g, '').trim().slice(0, 60) : '');
  const fallback = `${Math.abs(sp.lat).toFixed(2)}°${sp.lat >= 0 ? 'N' : 'S'}, ${Math.abs(sp.lon).toFixed(2)}°${sp.lon >= 0 ? 'E' : 'W'}`;
  const name = matched ? matched.zh : (cleanStr(sp.name) || fallback);
  const nameEn = matched ? matched.en : (cleanStr(sp.nameEn) || (hasCjkChars(name) ? '' : name));
  const mode = (sp.mode === 'gps' || sp.mode === 'gps-err' || sp.mode === 'manual') ? sp.mode : 'manual';
  const accuracy = (typeof sp.accuracy === 'number' && Number.isFinite(sp.accuracy) && sp.accuracy >= 0) ? sp.accuracy : null;
  return { name, nameEn, lat: +sp.lat.toFixed(4), lon: +sp.lon.toFixed(4), tz, mode, accuracy };
}

export function loadSavedPos(storeOpt) {
  const parsed = safeReadJson(STORAGE_KEYS.POS, storeOpt);
  if (!parsed) return null;
  const clean = sanitizeSavedPos(parsed);
  if (!clean) safeRemove(STORAGE_KEYS.POS, storeOpt);
  return clean;
}

export function savePos(pos, storeOpt) {
  return safeSet(STORAGE_KEYS.POS, JSON.stringify(pos), storeOpt);
}

export function loadRedMode(storeOpt) {
  return safeGet(STORAGE_KEYS.RED, storeOpt) === '1';
}

export function saveRedMode(enabled, storeOpt) {
  return safeSet(STORAGE_KEYS.RED, enabled ? '1' : '0', storeOpt);
}

export function saveLangPref(lang, storeOpt) {
  return safeSet(STORAGE_KEYS.LANG, lang, storeOpt);
}

export function loadAlertPrefs(storeOpt) {
  const parsed = safeReadJson(STORAGE_KEYS.ALERT_PREFS, storeOpt);
  const sens = (parsed?.sensitivity === 'sensitive' || parsed?.sensitivity === 'strong')
    ? parsed.sensitivity
    : 'standard';
  return {
    sensitivity: sens,
    muted: Boolean(parsed?.muted),
    dim: Boolean(parsed?.dim)
  };
}

export function saveAlertPrefs(prefs, storeOpt) {
  const clean = {
    sensitivity: (prefs?.sensitivity === 'sensitive' || prefs?.sensitivity === 'strong') ? prefs.sensitivity : 'standard',
    muted: Boolean(prefs?.muted),
    dim: Boolean(prefs?.dim)
  };
  return safeSet(STORAGE_KEYS.ALERT_PREFS, JSON.stringify(clean), storeOpt);
}

export function readCachedEnlil(nowMs = Date.now(), storeOpt) {
  const parsed = safeReadJson(STORAGE_KEYS.ENLIL, storeOpt);
  if (parsed && Number.isFinite(parsed.ts) && (nowMs - parsed.ts < ENLIL_TTL_MS) && parsed.data) {
    return parsed.data;
  }
  return null;
}

export function writeCachedEnlil(data, nowMs = Date.now(), storeOpt) {
  return safeSet(STORAGE_KEYS.ENLIL, JSON.stringify({ ts: nowMs, data }), storeOpt);
}

export function swrCoordKey(lat, lon) {
  return `${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}`;
}

export function readSwrCacheMap(storeOpt) {
  const parsed = safeReadJson(STORAGE_KEYS.SWR, storeOpt);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (parsed !== null) safeRemove(STORAGE_KEYS.SWR, storeOpt);
    return {};
  }
  return parsed;
}

export function writeSwrCacheEntry(pos, entry, storeOpt) {
  const map = readSwrCacheMap(storeOpt);
  map[swrCoordKey(pos.lat, pos.lon)] = entry;
  const keys = Object.keys(map).sort((a, b) => (map[b]?.ts || 0) - (map[a]?.ts || 0));
  const trimmed = {};
  for (const key of keys.slice(0, SWR_MAX_LOCATIONS)) trimmed[key] = map[key];
  const ok = safeSet(STORAGE_KEYS.SWR, JSON.stringify(trimmed), storeOpt);
  // Remove legacy single-city key once v6 map persists cleanly (prevents double storage bloat)
  if (ok) safeRemove(STORAGE_KEYS.LEGACY_CACHE, storeOpt);
  return ok;
}

export function findMatchingOfflineCache(pos, nowMs = Date.now(), storeOpt, opts = null) {
  const map = readSwrCacheMap(storeOpt);
  const maxFallbackKm = Number.isFinite(opts?.maxFallbackKm) ? Math.max(20, opts.maxFallbackKm) : 20;
  let best = null;
  let bestDistKm = Infinity;
  let fallback = null;
  let fallbackDistKm = Infinity;
  for (const entry of Object.values(map)) {
    if (!entry || typeof entry !== 'object' || !entry.score || typeof entry.score.total !== 'number') continue;
    if (!Number.isFinite(entry.ts) || nowMs - entry.ts >= SWR_MAX_AGE_MS) continue;
    if (!Number.isFinite(entry.lat) || !Number.isFinite(entry.lon)) continue;
    const distKm = computeDistanceKm(entry.lat, entry.lon, pos.lat, pos.lon);
    if (distKm <= 20 && distKm < bestDistKm) { bestDistKm = distKm; best = entry; }
    else if (maxFallbackKm > 20 && distKm <= maxFallbackKm && distKm < fallbackDistKm) {
      fallbackDistKm = distKm;
      fallback = entry;
    }
  }
  if (best) return best;
  if (fallback) return { ...fallback, _fallbackDistKm: Math.round(fallbackDistKm) };

  // Backward-compatible read of legacy aurora_cache_v4 ONLY when coordinates match
  const legacy = safeReadJson(STORAGE_KEYS.LEGACY_CACHE, storeOpt);
  if (legacy && legacy.score && typeof legacy.score.total === 'number'
    && Number.isFinite(legacy.ts) && nowMs - legacy.ts < SWR_MAX_AGE_MS
    && Number.isFinite(legacy.lat) && Number.isFinite(legacy.lon)) {
    const legDist = computeDistanceKm(legacy.lat, legacy.lon, pos.lat, pos.lon);
    if (legDist <= 20) return legacy;
    if (maxFallbackKm > 20 && legDist <= maxFallbackKm) {
      return { ...legacy, _fallbackDistKm: Math.round(legDist) };
    }
  }
  return null;
}

/** Build a lightweight serializable SWR snapshot for full 3-tab offline recovery */
export function buildSwrPayload({ pos, lang, posName, snapshot, verdict, skySub, aurSub, darkSub, nowMs = Date.now() }) {
  const { bal, moon, sc, scNext, bestDark, hereHrs, dirResults, nights3, multiDayPts, kpForecast, kp, bz, speed, ovation, hpiGw, predKp1h, kyotoDst, mltNow, sunAltNow, weatherSourceLabel, usedMet, cloudConsensus } = snapshot;
  const compactMultiDay = Array.isArray(multiDayPts)
    ? multiDayPts.slice(0, 84).map(p => ({ dtMs: p.dtMs, clear: p.clear, block: p.block, isDay: p.isDay, ...(p.stepHrs > 1 ? { stepHrs: p.stepHrs } : {}) }))
    : null;
  return {
    ts: nowMs, lang, posName,
    lat: pos.lat, lon: pos.lon, tz: pos.tz,
    kp, bz, speed, ovation, hpiGw, predKp1h, kyotoDst, mlt: mltNow, sunAltNow,
    effMoonPct: moon.effMoonPct, moon, bestDark, score: sc, scNext,
    weatherSourceLabel, usedMet, cloudConsensus,
    hereHrs, dirResults, nights3, multiDayPts: compactMultiDay,
    kpForecast: Array.isArray(kpForecast) ? kpForecast.slice(0, 32) : [],
    bal: {
      etaMin: bal.etaMin, nowBz: bal.nowBz, nextBz: bal.nextBz,
      nowNewell: bal.nowNewell, nextNewell: bal.nextNewell,
      cleanLatestBz: bal.cleanLatestBz, avgNewell60: bal.avgNewell60,
      nextAvgNewell60: bal.nextAvgNewell60,
      avgNewell360: bal.avgNewell360 ?? null,
      nextAvgNewell360: bal.nextAvgNewell360 ?? null,
      avgNewell720: bal.avgNewell720 ?? null,
      nextAvgNewell720: bal.nextAvgNewell720 ?? null,
      nowDstStarL1: bal.nowDstStarL1 ?? null,
      nextDstStarL1: bal.nextDstStarL1 ?? null,
      nowSigmaB: bal.nowSigmaB ?? 0,
      nextSigmaB: bal.nextSigmaB ?? 0,
      preconditioned: bal.preconditioned, nowPdyn: bal.nowPdyn,
      nowShockJumpNpa: bal.nowShockJumpNpa, pdyn: bal.pdyn,
      shockActive: bal.shockActive, shockJumpNpa: bal.shockJumpNpa,
      energy120: [], arrivingIdx: -1
    },
    v: verdict, skySub, aurSub, darkSub
  };
}

/** Rehydrate a cached SWR payload into a full 3-tab render state when offline */
export function hydrateOfflineState(cached, pos, nowMs = Date.now()) {
  if (!cached || !Array.isArray(cached.hereHrs) || !cached.hereHrs.length) return null;
  const minsAgo = Math.max(1, Math.round((nowMs - cached.ts) / 60000));
  const cachedPos = { ...pos, tz: cached.tz || pos.tz };

  // Advance cached hourly forecast pointer to actual current time (dtMs is hour midpoint = start + 30m!)
  let startIdx = 0;
  for (let i = 0; i < cached.hereHrs.length; i++) {
    const dt = cached.hereHrs[i]?.dtMs;
    if (Number.isFinite(dt) && dt >= nowMs - 15 * 60000) { startIdx = i; break; }
    if (i === cached.hereHrs.length - 1) startIdx = i;
  }
  const shifted = startIdx > 0 && (nowMs - cached.ts) >= 45 * 60000;
  const activeHereHrs = shifted ? cached.hereHrs.slice(startIdx) : cached.hereHrs;
  const liveNowDate = new Date(nowMs);
  // Deterministic astronomical solar elevation needs zero network: ALWAYS evaluate at actual nowMs
  // so an offline cache aged 15–44 min across sunrise never displays a stale nighttime aurora score in broad daylight!
  const liveSunAlt = computeSolarElevation(liveNowDate, cachedPos.lat, cachedPos.lon);
  const crossedIntoDaylight = Number.isFinite(liveSunAlt) && liveSunAlt > -4 && !cached.score?.isTooBright;
  const needRescoreNow = shifted || crossedIntoDaylight;
  const refDate = needRescoreNow ? liveNowDate : new Date(cached.ts);
  const liveMlt = needRescoreNow
    ? computeMLT(refDate, cachedPos.lat, cachedPos.lon)
    : (cached.mlt ?? null);
  const cachedMoon = needRescoreNow
    ? getMoonState(refDate, cachedPos.lat, cachedPos.lon)
    : (cached.moon || getMoonState(refDate, cachedPos.lat, cachedPos.lon));

  const cachedScored = scoreHourlyForecast12(activeHereHrs, {
    lat: cachedPos.lat, lon: cachedPos.lon,
    kpForecast: Array.isArray(cached.kpForecast) ? cached.kpForecast : [],
    fallbackKp: cached.kp ?? 0, ovation: cached.ovation ?? null, hpiGw: cached.hpiGw ?? null,
    bz: cached.bal?.nowBz ?? cached.bz ?? null, nextBz: cached.bal?.nextBz ?? null, speed: cached.speed ?? null,
    newell: cached.bal?.nowNewell ?? null, nextNewell: cached.bal?.nextNewell ?? null,
    predKp1h: cached.predKp1h ?? null,
    preconditionedNewell60: cached.bal?.avgNewell60 ?? null,
    nextPreconditionedNewell60: cached.bal?.nextAvgNewell60 ?? cached.bal?.avgNewell60 ?? null,
    preconditionedNewell360: cached.bal?.avgNewell360 ?? null,
    nextPreconditionedNewell360: cached.bal?.nextAvgNewell360 ?? cached.bal?.avgNewell360 ?? null,
    preconditionedNewell720: cached.bal?.avgNewell720 ?? null,
    nextPreconditionedNewell720: cached.bal?.nextAvgNewell720 ?? cached.bal?.avgNewell720 ?? null,
    sigmaB: cached.bal?.nowSigmaB ?? 0,
    nextSigmaB: cached.bal?.nextSigmaB ?? cached.bal?.nowSigmaB ?? 0,
    pdyn: cached.bal?.nowPdyn ?? null, nextPdyn: cached.bal?.pdyn ?? null,
    shockJumpNpa: cached.bal?.nowShockJumpNpa ?? 0, nextShockJumpNpa: cached.bal?.shockJumpNpa ?? 0,
    dst: cached.kyotoDst?.dst ?? null,
    estDstStar: cached.bal?.nowDstStarL1 ?? null,
    nextEstDstStar: cached.bal?.nextDstStarL1 ?? cached.bal?.nowDstStarL1 ?? null,
    nowOverride: Number.isFinite(liveSunAlt)
      ? { sunAlt: liveSunAlt, moon: cachedMoon, mlt: liveMlt }
      : null
  });

  // When offline cache aged >=45m OR crossed sunrise into daylight, recompute the hero score at actual nowMs!
  const h0 = activeHereHrs[0];
  const shiftedSc = needRescoreNow && h0
    ? computeAuroraScore({
        lat: cachedPos.lat, lon: cachedPos.lon,
        cloudNow: h0.block, sunAlt: liveSunAlt,
        kp: cachedScored.hours[0]?.kp ?? cached.kp ?? 0,
        mlt: liveMlt, effMoonPct: cachedMoon.effMoonPct,
        precipMm: h0.precip ?? 0
      })
    : cached.score;
  const shiftedScNext = needRescoreNow && activeHereHrs[1]
    ? computeAuroraScore({
        lat: cachedPos.lat, lon: cachedPos.lon,
        cloudNow: activeHereHrs[1].block,
        sunAlt: computeSolarElevation(new Date(nowMs + 3600000), cachedPos.lat, cachedPos.lon),
        kp: cachedScored.hours[1]?.kp ?? cached.kp ?? 0,
        mlt: computeMLT(new Date(nowMs + 3600000), cachedPos.lat, cachedPos.lon),
        effMoonPct: cachedMoon.effMoonPct,
        precipMm: activeHereHrs[1].precip ?? 0
      })
    : (cached.scNext || cached.score);

  const effectiveBest = shifted ? (cachedScored.bestAurora || null) : (cached.bestDark || cachedScored.bestAurora || null);
  const selectedHourIdx = effectiveBest
    ? Math.max(0, cachedScored.hours.findIndex(h => (Number.isFinite(effectiveBest.dtMs) && Number.isFinite(h.dtMs)) ? h.dtMs === effectiveBest.dtMs : h.time === effectiveBest.time))
    : 0;
  const rawBal = cached.bal || { etaMin: 45, energy120: [], arrivingIdx: -1 };
  const hydratedBal = (minsAgo >= 45 || crossedIntoDaylight)
    ? { ...rawBal, shockActive: false, shockJumpNpa: 0, nowShockJumpNpa: 0 }
    : rawBal;
  return {
    scoredHours: cachedScored.hours,
    bestAurora: cachedScored.bestAurora,
    selectedHourIdx,
    renderState: {
      pos: cachedPos, magSeries: [], chartSeries: [], speed: cached.speed ?? null, bz: cached.bz ?? null,
      kp: cached.kp ?? null, ovation: cached.ovation ?? null, hpiGw: cached.hpiGw ?? null,
      goesSub: null, noaaScales: null, noaaAlert: null, kyotoDst: cached.kyotoDst ?? null,
      enlilForecast: null, predKp1h: cached.predKp1h ?? null, bal: hydratedBal,
      noaaOk: false, noaaLagMin: minsAgo, offlineAgeMin: minsAgo, hereHrs: activeHereHrs, dirResults: cached.dirResults || [],
      weatherSourceLabel: cached.weatherSourceLabel || 'Cached', usedMet: Boolean(cached.usedMet),
      cloudConsensus: cached.cloudConsensus || null, sunAltNow: liveSunAlt, mltNow: liveMlt,
      moon: cachedMoon,
      sc: shiftedSc, scNext: shiftedScNext,
      bestDark: effectiveBest,
      nights3: cached.nights3 || [], multiDayPts: cached.multiDayPts || null,
      kpForecast: Array.isArray(cached.kpForecast) ? cached.kpForecast : [], fetchedAt: refDate
    }
  };
}

/** Load sanitized Multi-City Trip Watchlist (max 5 pinned cities) */
export function loadWatchlist(storeOpt) {
  const parsed = safeReadJson(STORAGE_KEYS.WATCHLIST, storeOpt);
  if (!Array.isArray(parsed)) return [];
  const out = [];
  for (const raw of parsed) {
    const clean = sanitizeSavedPos(raw);
    if (!clean) continue;
    if (out.some(c => computeDistanceKm(c.lat, c.lon, clean.lat, clean.lon) < 15)) continue;
    out.push({ name: clean.name, nameEn: clean.nameEn, lat: clean.lat, lon: clean.lon, tz: clean.tz });
    if (out.length >= WATCHLIST_MAX) break;
  }
  return out;
}

export function saveWatchlist(list, storeOpt) {
  const safe = Array.isArray(list) ? list.slice(0, WATCHLIST_MAX) : [];
  return safeSet(STORAGE_KEYS.WATCHLIST, JSON.stringify(safe), storeOpt);
}

export function isCityInWatchlist(list, pos) {
  if (!Array.isArray(list) || !pos || !Number.isFinite(pos.lat) || !Number.isFinite(pos.lon)) return false;
  return list.some(c => computeDistanceKm(c.lat, c.lon, pos.lat, pos.lon) < 15);
}

export function toggleWatchlistCity(list, pos, storeOpt) {
  const cur = Array.isArray(list) ? [...list] : [];
  if (!pos || !Number.isFinite(pos.lat) || !Number.isFinite(pos.lon)) {
    return { list: cur, pinned: false, full: false };
  }
  const idx = cur.findIndex(c => computeDistanceKm(c.lat, c.lon, pos.lat, pos.lon) < 15);
  if (idx >= 0) {
    cur.splice(idx, 1);
    saveWatchlist(cur, storeOpt);
    return { list: cur, pinned: false, full: false };
  }
  if (cur.length >= WATCHLIST_MAX) {
    return { list: cur, pinned: false, full: true };
  }
  const clean = sanitizeSavedPos(pos);
  if (!clean) return { list: cur, pinned: false, full: false };
  cur.push({ name: clean.name, nameEn: clean.nameEn, lat: clean.lat, lon: clean.lon, tz: clean.tz });
  saveWatchlist(cur, storeOpt);
  return { list: cur, pinned: true, full: false };
}

/** Load user mobility preference ('car' | 'foot', defaults to 'car') */
export function loadTravelMode(storeOpt) {
  return safeGet(STORAGE_KEYS.TRAVEL_MODE, storeOpt) === 'foot' ? 'foot' : 'car';
}

export function saveTravelMode(mode, storeOpt) {
  return safeSet(STORAGE_KEYS.TRAVEL_MODE, mode === 'foot' ? 'foot' : 'car', storeOpt);
}


