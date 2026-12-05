import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEYS, SWR_MAX_AGE_MS, ENLIL_TTL_MS,
  safeGet, safeSet, safeRemove, safeReadJson,
  sanitizeSavedPos, loadSavedPos, savePos,
  loadRedMode, saveRedMode, saveLangPref,
  loadAlertPrefs, saveAlertPrefs,
  readCachedEnlil, writeCachedEnlil,
  swrCoordKey, readSwrCacheMap, writeSwrCacheEntry,
  findMatchingOfflineCache, buildSwrPayload, hydrateOfflineState,
  loadWatchlist, saveWatchlist, isCityInWatchlist, toggleWatchlistCity
} from '../src/storage.js';
import * as api from '../src/aurora-engine.js';

function makeMemoryStorage() {
  const m = new Map();
  return {
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { m.set(k, String(v)); },
    removeItem(k) { m.delete(k); },
    _map: m
  };
}

function makeQuotaStorage() {
  return {
    getItem() { return null; },
    setItem() { throw new DOMException('QuotaExceededError', 'QuotaExceededError'); },
    removeItem() { throw new Error('Read-only storage'); }
  };
}

function buildSampleSwr(baseMs, pos = { lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', name: '挪威 · Tromsø' }) {
  const hereHrs = Array.from({ length: 24 }, (_, i) => {
    const dtMs = baseMs + i * 3600000 + 30 * 60000;
    const sunAlt = api.computeSolarElevation(new Date(dtMs), pos.lat, pos.lon);
    return {
      time: `${String(new Date(dtMs).getUTCHours()).padStart(2, '0')}:00`,
      dtMs,
      block: i < 4 ? 20 : 45,
      clear: i < 4 ? 80 : 55,
      isDay: sunAlt >= -4,
      temp: -4,
      windMs: 3,
      precip: 0
    };
  });
  const sc = api.computeAuroraScore({
    lat: pos.lat, lon: pos.lon, cloudNow: 20, sunAlt: -20, kp: 3.5, ovation: 45, mlt: 23.0
  });
  const snapshot = {
    bal: { etaMin: 42, nowBz: -5, nextBz: -6, nowNewell: 7500, nextNewell: 8500, cleanLatestBz: -6, avgNewell60: 7000, nextAvgNewell60: 8000, preconditioned: true, nowPdyn: 3.1, nowShockJumpNpa: 0, pdyn: 3.5, shockActive: false, shockJumpNpa: 0 },
    moon: api.getMoonState(new Date(baseMs), pos.lat, pos.lon),
    sc, scNext: sc, bestDark: { dtMs: hereHrs[1].dtMs, time: hereHrs[1].time, score: 62 },
    hereHrs, dirResults: [{ key: 'here', avg3h: 20 }], nights3: [], multiDayPts: hereHrs,
    kpForecast: [{ ts: baseMs + 3600000, kp: 3.5 }, { ts: baseMs + 7200000, kp: 4.0 }],
    kp: 3.5, bz: -5, speed: 480, ovation: 45, hpiGw: 48, predKp1h: null, kyotoDst: { dst: -35 },
    mltNow: api.computeMLT(new Date(baseMs), pos.lat, pos.lon),
    sunAltNow: -20, weatherSourceLabel: 'Yr.no 官方', usedMet: true, cloudConsensus: null
  };
  return buildSwrPayload({
    pos, lang: 'zh', posName: pos.name, snapshot, verdict: { title: 'Test' },
    skySub: '晴空', aurSub: '活躍', darkSub: '暗夜', nowMs: baseMs
  });
}

test('storage 1: hydrateOfflineState shifted-clock sweep (+2m..+18h) NEVER produces NaN MLT/sunAlt/score', () => {
  const baseMs = Date.parse('2026-11-24T20:00:00Z');
  const pos = { lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', name: '挪威 · Tromsø' };
  const payload = buildSampleSwr(baseMs, pos);
  const store = makeMemoryStorage();
  writeSwrCacheEntry(pos, payload, store);

  const offsetsMin = [2, 44, 45, 120, 480, 1079];
  for (const offMin of offsetsMin) {
    const tNow = baseMs + offMin * 60000;
    const hit = findMatchingOfflineCache(pos, tNow, store);
    assert.ok(hit, `Expected SWR cache hit at +${offMin}m`);
    const hyd = hydrateOfflineState(hit, pos, tNow);
    assert.ok(hyd && hyd.renderState, `Expected hydrated state at +${offMin}m`);
    assert.ok(Number.isFinite(hyd.renderState.mltNow) && hyd.renderState.mltNow >= 0 && hyd.renderState.mltNow < 24,
      `mltNow must be finite in [0,24) at +${offMin}m, got ${hyd.renderState.mltNow}`);
    assert.ok(Number.isFinite(hyd.renderState.sunAltNow), `sunAltNow NaN at +${offMin}m`);
    assert.ok(Number.isFinite(hyd.renderState.sc?.total), `sc.total NaN at +${offMin}m`);
    assert.ok(Number.isFinite(hyd.renderState.scNext?.total), `scNext.total NaN at +${offMin}m`);
    for (const hr of hyd.scoredHours) {
      assert.ok(Number.isFinite(hr.score), `scoredHours score NaN at +${offMin}m`);
    }
  }

  // Exact 18h expiration boundary
  assert.equal(findMatchingOfflineCache(pos, baseMs + SWR_MAX_AGE_MS, store), null);
});

test('storage 2: ENLIL 6h TTL, QuotaExceededError resilience & corrupt JSON auto-cleanup', () => {
  const store = makeMemoryStorage();
  const t0 = Date.parse('2026-11-24T20:00:00Z');
  assert.equal(writeCachedEnlil({ arrival: '2026-11-26' }, t0, store), true);
  assert.deepEqual(readCachedEnlil(t0 + ENLIL_TTL_MS - 1000, store), { arrival: '2026-11-26' });
  assert.equal(readCachedEnlil(t0 + ENLIL_TTL_MS, store), null);

  // QuotaExceededError must never throw
  const quota = makeQuotaStorage();
  assert.equal(safeSet('k', 'v', quota), false);
  assert.equal(safeRemove('k', quota), false);
  assert.equal(writeSwrCacheEntry({ lat: 69.65, lon: 18.95 }, buildSampleSwr(t0), quota), false);

  // Corrupt JSON auto-cleaned
  store.setItem(STORAGE_KEYS.POS, '{not-valid-json');
  assert.equal(loadSavedPos(store), null);
  assert.equal(safeGet(STORAGE_KEYS.POS, store), null);

  store.setItem(STORAGE_KEYS.SWR, '["bad-array"]');
  assert.deepEqual(readSwrCacheMap(store), {});
  assert.equal(safeGet(STORAGE_KEYS.SWR, store), null);
});

test('storage 3: v4->v6 migration, 5-city LRU eviction & antimeridian (±180°) cache matching', () => {
  const store = makeMemoryStorage();
  const t0 = Date.parse('2026-11-24T20:00:00Z');

  // Legacy v4 read works when within 20 km, then gets removed on first v6 write
  const legacyEntry = buildSampleSwr(t0, { lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', name: 'Tromsø' });
  store.setItem(STORAGE_KEYS.LEGACY_CACHE, JSON.stringify(legacyEntry));
  assert.ok(findMatchingOfflineCache({ lat: 69.65, lon: 18.96 }, t0 + 60000, store));

  // Write 6 distinct cities -> v6 keeps newest 5 and drops legacy key
  const coords = [
    [69.65, 18.95], [69.97, 23.27], [67.85, 20.22],
    [66.50, 25.72], [64.15, -21.94], [64.84, -147.72]
  ];
  coords.forEach(([lat, lon], idx) => {
    const p = { lat, lon, tz: 'UTC', name: `City${idx}` };
    writeSwrCacheEntry(p, buildSampleSwr(t0 + idx * 1000, p), store);
  });
  assert.equal(safeGet(STORAGE_KEYS.LEGACY_CACHE, store), null);
  assert.equal(Object.keys(readSwrCacheMap(store)).length, 5);
  assert.equal(findMatchingOfflineCache({ lat: 69.65, lon: 18.95 }, t0 + 10000, store), null, 'Oldest 6th city should be evicted');

  // Antimeridian (±180°) match: 66.0°N, 179.95°E vs 66.0°N, -179.95°W (~4.5 km apart!)
  const antiStore = makeMemoryStorage();
  const eastSide = { lat: 66.0, lon: 179.95, tz: 'UTC', name: 'Chukotka E' };
  writeSwrCacheEntry(eastSide, buildSampleSwr(t0, eastSide), antiStore);
  const westQuery = { lat: 66.0, lon: -179.95 };
  assert.ok(findMatchingOfflineCache(westQuery, t0 + 60000, antiStore), 'Antimeridian ±180° coords within 5 km must match cache');
  assert.equal(swrCoordKey(69.6492, 18.9553), '69.65,18.96');
});

test('storage 4: sanitizeSavedPos, alert prefs, red mode & 5-city watchlist management', () => {
  const store = makeMemoryStorage();
  assert.equal(sanitizeSavedPos({ lat: 95, lon: 0 }), null);
  assert.equal(sanitizeSavedPos({ lat: 69.65, lon: 18.95, tz: 'Invalid/Zone' }).tz, 'auto');
  assert.equal(savePos({ lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', name: 'Tromsø', mode: 'gps' }, store), true);
  assert.equal(loadSavedPos(store)?.mode, 'gps');

  assert.equal(loadRedMode(store), false);
  saveRedMode(true, store);
  assert.equal(loadRedMode(store), true);
  assert.equal(saveLangPref('en', store), true);

  saveAlertPrefs({ sensitivity: 'strong', muted: true, dim: true }, store);
  assert.deepEqual(loadAlertPrefs(store), { sensitivity: 'strong', muted: true, dim: true });
  saveAlertPrefs({ sensitivity: 'bogus' }, store);
  assert.equal(loadAlertPrefs(store).sensitivity, 'standard');

  // Watchlist toggle + 5-city cap
  let list = loadWatchlist(store);
  for (let i = 0; i < 6; i++) {
    const res = toggleWatchlistCity(list, { name: `Spot ${i}`, nameEn: `Spot ${i}`, lat: 60 + i, lon: 15 + i, tz: 'Europe/Oslo' }, store);
    list = res.list;
  }
  assert.equal(list.length, 5);
  assert.equal(isCityInWatchlist(list, { lat: 61, lon: 16 }), true);
  const removed = toggleWatchlistCity(list, { lat: 61, lon: 16 }, store);
  assert.equal(removed.pinned, false);
  assert.equal(removed.list.length, 4);
  assert.equal(saveWatchlist(removed.list, store), true);
});
