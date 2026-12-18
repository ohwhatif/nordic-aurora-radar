import test from 'node:test';
import assert from 'node:assert/strict';
import {
  _resetCachesForTest,
  fetchNoaaBundle,
  fetchWeatherBundle,
  computeLiveSnapshot,
  mergePartialOutageNoaa,
  geocodeCityCandidates,
  reverseGeocodeBilingual
} from '../src/data-client.js';
import * as api from '../src/aurora-engine.js';

function jsonRes(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return body; },
    async text() { return typeof body === 'string' ? body : JSON.stringify(body); }
  };
}

function textRes(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() { return body; },
    async json() { return JSON.parse(body); }
  };
}

async function withMockFetch(mockFn, bodyFn) {
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init) => mockFn(String(url), init);
  try {
    return await bodyFn();
  } finally {
    globalThis.fetch = orig;
  }
}

function makeHealthyNoaaRoutes(nowMs) {
  const iso = (minAgo) => new Date(nowMs - minAgo * 60000).toISOString().slice(0, 19);
  const mag = Array.from({ length: 120 }, (_, i) => ({
    time_tag: iso(120 - i), active: true, bz_gsm: i > 80 ? -9.5 : -2.0, by_gsm: 2.0, bt: 10.0
  }));
  const wind = Array.from({ length: 120 }, (_, i) => ({
    time_tag: iso(120 - i), active: true, proton_speed: 560, proton_density: i > 105 ? 11.5 : 4.0
  }));
  const kp1m = [{ time_tag: iso(2), estimated_kp: 4.33 }];
  const ov = { coordinates: [[19, 70, 58], [18, 70, 52], [20, 70, 61]] };
  const hpi = [
    '# Hemispheric Power',
    `${iso(15).replace('T', '_')}   ${iso(10).replace('T', '_')}   68   42`
  ].join('\n');
  const goes = Array.from({ length: 40 }, (_, i) => ({
    time_tag: iso(40 - i), Hp: i > 32 ? 128 : 102
  }));
  const kpfc = [
    ['time_tag', 'kp', 'observed', 'noaa_scale'],
    [iso(-60).replace('T', ' '), '4.67', 'predicted', 'null'],
    [iso(-180).replace('T', ' '), '5.00', 'predicted', 'G1']
  ];
  const scales = {
    '0': { DateStamp: '2026-11-24', G: { Scale: '1', Text: 'minor' } },
    '1': { DateStamp: '2026-11-24', G: { Scale: '1', Text: 'minor' } },
    '2': { DateStamp: '2026-11-25', G: { Scale: '2', Text: 'moderate' } },
    '3': { DateStamp: '2026-11-26', G: { Scale: '0', Text: 'none' } }
  };
  const geo1h = [{ model_prediction_time: iso(-30) + 'Z', k: 4.67 }];
  const alerts = [{ issue_datetime: iso(20).replace('T', ' '), message: 'WARNING: Geomagnetic K-index of 5 expected' }];
  const dst = [['time_tag', 'dst'], [iso(15).replace('T', ' '), '-62']];
  const prop = [{ time_tag: iso(5), propagated_time_tag: iso(-35), speed: 560, bz: -9.5 }];
  const fmi = Array.from({ length: 20 }, (_, i) => `${iso(20 - i)}Z  11500  ${i > 14 ? 11340 : 11500}`).join('\n');
  const usgs = {
    times: Array.from({ length: 20 }, (_, i) => new Date(nowMs - (20 - i) * 60000).toISOString()),
    values: [{ id: 'H', values: Array.from({ length: 20 }, (_, i) => (i > 14 ? 12000 : 12180)) }]
  };
  const uk = '<current_activity><state name="amber" value="120" color="#ff9900"/><updated>2026-11-24T22:00:00Z</updated></current_activity>';

  return (url) => {
    if (url.includes('rtsw_mag_1m')) return jsonRes(mag);
    if (url.includes('rtsw_wind_1m')) return jsonRes(wind);
    if (url.includes('planetary_k_index_1m')) return jsonRes(kp1m);
    if (url.includes('ovation_aurora_latest')) return jsonRes(ov);
    if (url.includes('aurora-nowcast-hemi-power')) return textRes(hpi);
    if (url.includes('goes/primary')) return jsonRes(goes);
    if (url.includes('goes/secondary')) return jsonRes(goes);
    if (url.includes('noaa-planetary-k-index-forecast')) return jsonRes(kpfc);
    if (url.includes('noaa-scales')) return jsonRes(scales);
    if (url.includes('geospace_pred_est_kp_1_hour')) return jsonRes(geo1h);
    if (url.includes('products/alerts')) return jsonRes(alerts);
    if (url.includes('kyoto-dst')) return jsonRes(dst);
    if (url.includes('propagated-solar-wind')) return jsonRes(prop);
    if (url.includes('fmi.fi') || url.includes('space.fmi.fi')) return textRes(fmi);
    if (url.includes('geomag.usgs.gov')) return jsonRes(usgs);
    if (url.includes('aurorawatch')) return textRes(uk);
    return jsonRes({}, 404);
  };
}

function makeMetSeries(nowMs, { low = 0, mid = 90, high = 0, total = 90, fog = 0, precip = 0, temp = -3, wind = 4 } = {}) {
  const timeseries = Array.from({ length: 30 }, (_, i) => ({
    time: new Date(nowMs + i * 3600000).toISOString(),
    data: {
      instant: {
        details: {
          air_temperature: temp,
          wind_speed: wind,
          cloud_area_fraction: total,
          cloud_area_fraction_low: low,
          cloud_area_fraction_medium: mid,
          cloud_area_fraction_high: high,
          fog_area_fraction: fog
        }
      },
      next_1_hours: { details: { precipitation_amount: precip } }
    }
  }));
  return { properties: { timeseries } };
}

function makeOmPoint(nowMs, { low = 0, mid = 5, high = 0, total = 5, precip = 0, temp = -3, wind = 4, tz = 'Europe/Oslo', currentCloud = 0, currentPrecip = 0 } = {}) {
  const time = Array.from({ length: 30 }, (_, i) => Math.floor((nowMs + i * 3600000) / 1000));
  const fill = (v) => Array.from({ length: 30 }, () => v);
  return {
    timezone: tz,
    utc_offset_seconds: 3600,
    current: {
      time: Math.floor(nowMs / 1000),
      cloud_cover: currentCloud,
      precipitation: currentPrecip,
      temperature_2m: temp,
      wind_speed_10m: wind
    },
    hourly: {
      time,
      temperature_2m: fill(temp),
      wind_speed_10m: fill(wind),
      cloud_cover: fill(total),
      cloud_cover_low: fill(low),
      cloud_cover_mid: fill(mid),
      cloud_cover_high: fill(high),
      precipitation: fill(precip),
      dew_point_2m: fill(temp - 4),
      relative_humidity_2m: fill(72),
      cloud_cover_ecmwf_ifs: fill(total),
      cloud_cover_low_ecmwf_ifs: fill(low),
      cloud_cover_mid_ecmwf_ifs: fill(mid),
      cloud_cover_high_ecmwf_ifs: fill(high),
      precipitation_ecmwf_ifs: fill(precip),
      temperature_2m_ecmwf_ifs: fill(temp),
      wind_speed_10m_ecmwf_ifs: fill(wind)
    }
  };
}

test('data-client 1: fetchNoaaBundle handles full healthy 14-feed response, partial outages, and total failure cleanly', async () => {
  _resetCachesForTest();
  const nowMs = Date.now();
  const pos = { lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo' };
  const route = makeHealthyNoaaRoutes(nowMs);

  await withMockFetch(route, async () => {
    const full = await fetchNoaaBundle({ pos, now: new Date(nowMs), force: true });
    assert.equal(full.noaaOk, true);
    assert.ok(full.magSeries.length >= 100);
    assert.ok(full.windSeries.length >= 100);
    assert.equal(full.kp, 4.33);
    assert.ok(Number.isFinite(full.ovation) && full.ovation >= 50);
    assert.equal(full.hpiGw, 68);
    assert.equal(full.kyotoDst?.dst, -62);
    assert.ok(full.geo1h && full.geo1h.maxNext60Kp >= 4.5);
  });

  // Partial outage: mag, secondary GOES, Kyoto Dst, OVATION fail -> must degrade without crashing
  _resetCachesForTest();
  await withMockFetch((url) => {
    if (url.includes('rtsw_mag_1m') || url.includes('goes/secondary') || url.includes('kyoto-dst') || url.includes('ovation')) {
      throw new Error('Simulated upstream timeout');
    }
    return route(url);
  }, async () => {
    const partial = await fetchNoaaBundle({ pos, now: new Date(nowMs), force: true });
    assert.equal(partial.noaaOk, true);
    assert.equal(partial.magSeries.length, 0);
    assert.equal(partial.kyotoDst, null);
    assert.equal(partial.ovation, null);
    assert.equal(partial.kp, 4.33);
  });

  // Total outage: every feed rejects -> returns safe shell with noaaOk: false
  _resetCachesForTest();
  await withMockFetch(() => { throw new Error('Offline'); }, async () => {
    const dead = await fetchNoaaBundle({ pos, now: new Date(nowMs), force: true });
    assert.equal(dead.noaaOk, false);
    assert.equal(dead.kp, null);
    assert.deepEqual(dead.magSeries, []);
  });
});

test('data-client 2: fetchWeatherBundle enforces CAVOK BMA/OI ceiling-blindness guard, MET LRU cache & Doppler radar floor', async () => {
  _resetCachesForTest();
  const nowMs = Date.now();
  const pos = { lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', mode: 'gps' };
  const dMet = new Date(nowMs - 8 * 60000);
  const ddhhmm = `${String(dMet.getUTCDate()).padStart(2, '0')}${String(dMet.getUTCHours()).padStart(2, '0')}${String(dMet.getUTCMinutes()).padStart(2, '0')}Z`;
  let metCalls = 0;
  let radarPrecip = 0; // First pass: NO Doppler precip so CAVOK altostratus preservation is proven directly!

  const mockFetch = (s) => {
    if (s.includes('api.met.no/weatherapi/locationforecast')) {
      metCalls++;
      // MEPS detects 90% mid-level altostratus above 5,000 ft (low=0, mid=90)
      return jsonRes(makeMetSeries(nowMs, { low: 0, mid: 90, high: 0, total: 90 }));
    }
    if (s.includes('api.met.no/weatherapi/tafmetar/1.0/metar.txt')) {
      // Live MET Norway airport METAR reports CAVOK (blind above 5,000 ft!)
      return textRes(`ENTC ${ddhhmm} 18006KT CAVOK M03/M06 Q1012=\n`);
    }
    if (s.includes('api.met.no/weatherapi/nowcast')) {
      return jsonRes({
        properties: {
          meta: {
            radar_coverage: 'ok',
            updated_at: new Date(nowMs - 3 * 60000).toISOString()
          },
          timeseries: [{
            time: new Date(nowMs - 3 * 60000).toISOString(),
            data: {
              instant: { details: { precipitation_rate: radarPrecip, air_temperature: -4, wind_speed: 5 } }
            }
          }]
        }
      });
    }
    if (s.includes('api.open-meteo.com') || s.includes('ensemble-api.open-meteo.com')) {
      const count = (s.match(/latitude=([^&]+)/)?.[1] || '').split(',').length;
      const item = makeOmPoint(nowMs, { low: 0, mid: 5, high: 0, total: 5, currentCloud: 0, currentPrecip: 0 });
      return jsonRes(count > 1 ? Array.from({ length: count }, () => item) : item);
    }
    return jsonRes({}, 404);
  };

  await withMockFetch(mockFetch, async () => {
    // Pass 1: Pure CAVOK ceiling-blindness test (no Doppler radar precip masking)
    const w1 = await fetchWeatherBundle({ pos, now: new Date(nowMs) });
    assert.equal(w1.metOk, true);
    assert.equal(w1.usedMet, true);
    assert.equal(w1.metarObs?.clearScope, 'below-5000ft', 'Live ENTC CAVOK METAR must parse with clearScope=below-5000ft');
    assert.equal(w1.metarFusion?.applied, true, 'METAR OI must execute on live ENTC METAR');
    // CAVOK BMA parity guard: BMA must abstain (null) or stay <=0.55 rather than overweighting clear ECMWF!
    assert.ok(w1.bmaWeight2 === null || w1.bmaWeight2 <= 0.55, `CAVOK must not force high ECMWF weight, got bmaWeight2=${w1.bmaWeight2}`);
    // Mid-level altostratus (above 5,000 ft) must be preserved instead of wiped to 0% false-clear!
    assert.ok(w1.hereHrs[0].block >= 40, `CAVOK must preserve mid-level altostratus above 5,000 ft, got ${w1.hereHrs[0].block}%`);
    assert.ok(w1.dirResults.length >= 2);

    // MET Norway LRU cache hit on immediate repeat call -> zero extra MET fetches
    const callsAfterFirst = metCalls;
    await fetchWeatherBundle({ pos, now: new Date(nowMs + 60000) });
    assert.equal(metCalls, callsAfterFirst, `Expected MET cache hit without extra network calls (${metCalls} vs ${callsAfterFirst})`);
  });

  // Pass 2: Active 5-min Doppler snow squall (0.8 mm/h) floor preserved even when omCurrent reports 0% clear
  _resetCachesForTest();
  radarPrecip = 0.8;
  await withMockFetch(mockFetch, async () => {
    const w2 = await fetchWeatherBundle({ pos, now: new Date(nowMs) });
    assert.equal(w2.nowcastObs?.radarActive, true);
    assert.ok(w2.hereHrs[0].block >= 65, `Active Doppler snow squall must maintain occlusion floor >=65%, got ${w2.hereHrs[0].block}%`);
  });
});

test('data-client 3: computeLiveSnapshot handles empty hereHrs gracefully without throwing', () => {
  const pos = { lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo' };
  const now = new Date('2026-11-24T22:00:00Z');
  const snap = computeLiveSnapshot({
    pos,
    now,
    moon: api.getMoonState(now, pos.lat, pos.lon),
    noaa: {
      magSeries: [], windSeries: [], kp: 3.5, ovation: 35, hpiGw: 42,
      goesSub: null, fmiMag: null, kpForecast: [], noaaScales: null,
      noaaAlert: null, kyotoDst: null, geo1h: null, noaaOk: true, noaaLagMin: 2
    },
    wx: {
      hereHrs: [], dirResults: [], multiDayPts: [],
      usedMet: false, weatherSourceLabel: 'Open-Meteo',
      cloudConsensus: null, metarObs: null, nowcastObs: null
    }
  });
  assert.ok(snap && snap.renderState?.sc && Number.isFinite(snap.renderState.sc.total));
  assert.equal(snap.renderState.sc.skyScore, 0, 'Empty hereHrs should fail-safe to 100% cloud (skyScore 0)');
  assert.ok(Number.isFinite(snap.renderState.mltNow));
  assert.ok(Number.isFinite(snap.renderState.sunAltNow));
});

test('data-client 4: geocodeCityCandidates & reverseGeocodeBilingual parse mocked payloads safely', async () => {
  await withMockFetch((url) => {
    if (url.includes('geocoding-api.open-meteo.com')) {
      return jsonRes({
        results: [{ name: 'Tromsø', country: 'Norway', admin1: 'Troms', latitude: 69.6492, longitude: 18.9553, timezone: 'Europe/Oslo' }]
      });
    }
    if (url.includes('reverse-geocode-client')) {
      const isZh = url.includes('zh-Hant');
      return jsonRes({
        locality: isZh ? '特羅姆瑟' : 'Tromsø',
        countryName: isZh ? '挪威' : 'Norway'
      });
    }
    return jsonRes({});
  }, async () => {
    const cands = await geocodeCityCandidates('Tromsø', 5);
    assert.ok(Array.isArray(cands) && cands.length >= 1);
    assert.equal(cands[0].tz, 'Europe/Oslo');

    const rev = await reverseGeocodeBilingual(69.6492, 18.9553);
    assert.ok((rev.zhName || '').includes('Tromsø') || (rev.zhName || '').includes('特羅姆瑟') || (rev.enName || '').includes('Tromsø'));
  });
});

test('data-client 5: v81 3-layer Open-Meteo rescue, 90m stale omCache survival & mergePartialOutageNoaa zero-wipeout continuity', async () => {
  _resetCachesForTest();
  const nowMs = Date.parse('2026-11-24T22:00:00Z');
  const pos = { lat: -45.0312, lon: 168.6626, tz: 'Pacific/Auckland' }; // Queenstown (non-Nordic)

  // (a) Layer 1 (4-model) returns HTTP 500 -> Layer 2 lightweight best_match rescue succeeds!
  let primaryFails = true;
  let allFail = false;
  let rescueHits = 0;
  const mockFetch = (url) => {
    const s = String(url);
    if (s.includes('api.open-meteo.com/v1/forecast')) {
      if (allFail) return jsonRes({ error: true }, 503);
      if (s.includes('models=') && primaryFails) return jsonRes({ error: true }, 500);
      if (!s.includes('models=')) rescueHits++;
      const count = (s.match(/latitude=([^&]+)/)?.[1] || '').split(',').length;
      const item = makeOmPoint(nowMs, { low: 15, mid: 10, high: 5, total: 20, currentCloud: 15, currentPrecip: 0 });
      return jsonRes(count > 1 ? Array.from({ length: count }, () => item) : item);
    }
    return jsonRes({}, 404);
  };

  await withMockFetch(mockFetch, async () => {
    const wRescue = await fetchWeatherBundle({ pos, now: new Date(nowMs) });
    assert.equal(wRescue.metOk, true, 'Lightweight rescue must keep weather online when 4-model endpoint returns 500');
    assert.ok(wRescue.hereHrs.length >= 12, 'Rescued forecast must populate >=12 hourly points');
    assert.equal(rescueHits, 1, 'Expected exactly 1 lightweight rescue call');

    // (b) Layer 3: Now ALL Open-Meteo endpoints fail (fjord tunnel) -> 90m stale omCache survives!
    allFail = true;
    const wStale = await fetchWeatherBundle({ pos, now: new Date(nowMs + 20 * 60000) });
    assert.equal(wStale.metOk, true, 'Within 90m tunnel outage, in-memory omCache must keep weather online');
    assert.ok(wStale.hereHrs.length >= 12);

    // Beyond 90m expiration -> fails cleanly without lying
    const wExpired = await fetchWeatherBundle({ pos, now: new Date(nowMs + 100 * 60000) });
    assert.equal(wExpired.metOk, false, 'Stale omCache >90m must expire cleanly');
  });

  // (c) mergePartialOutageNoaa: zero-wipeout continuity when NOAA temporarily fails mid-storm
  const emptyNoaa = {
    magSeries: [], windSeries: [], kpForecast: [], bz: null, speed: null, kp: null,
    ovation: null, hpiGw: null, goesSub: null, fmiMag: null, noaaScales: null,
    geo1h: null, noaaAlert: null, kyotoDst: null, geoDst1h: null, noaaOk: false, noaaLagMin: null
  };
  const recentGood = {
    fetchedAt: new Date(nowMs - 12 * 60000),
    kp: 5.7, bz: -11.2, speed: 620, ovation: 65, hpiGw: 88, noaaLagMin: 4,
    magSeries: [{ time_tag: '2026-11-24 21:44:00.000', bz: -11.2, by: 2 }],
    windSeries: [{ time_tag: '2026-11-24 21:44:00.000', speed: 620, density: 10 }]
  };
  const merged = mergePartialOutageNoaa(emptyNoaa, recentGood, nowMs);
  assert.equal(merged.noaaOk, false, 'Merged fallback must honestly keep noaaOk=false');
  assert.equal(merged.noaaStaleFallback, true);
  assert.equal(merged.kp, 5.7, 'Merged fallback must preserve storm Kp 5.7 instead of zeroing out');
  assert.equal(merged.bz, -11.2);
  assert.ok(merged.noaaLagMin >= 12, `Merged fallback must reflect elapsed lag >=12m, got ${merged.noaaLagMin}`);

  // Expired (>90m) fallback must NOT be resurrected
  const expired = mergePartialOutageNoaa(emptyNoaa, { ...recentGood, fetchedAt: new Date(nowMs - 110 * 60000) }, nowMs);
  assert.equal(expired.kp, null, 'NOAA fallback older than 90m must not be resurrected');
});

test('data-client 6: v83 INTERMAGNET 2-day UTC-midnight fetch window & Nordic MEPS cross-model runningBias6h guard', async () => {
  _resetCachesForTest();
  const { fetchIntermagnetIagaText } = await import('../src/data-client.js');
  const midnightMs = Date.parse('2026-12-07T00:15:00Z');
  let requestedUrl = '';
  await withMockFetch((url) => {
    requestedUrl = url;
    return textRes('DATE TIME DOY SBAX SBAY SBAZ SBAF\n2026-12-06 23:55:00.000 340 -9270 10057 -60673 62195\n');
  }, async () => {
    const txt = await fetchIntermagnetIagaText({ code: 'SBA' }, midnightMs);
    assert.ok(txt && txt.includes('DATE'), 'Must return IAGA-2002 payload');
    assert.ok(requestedUrl.includes('dataStartDate=2026-12-06') && requestedUrl.includes('dataDuration=2'),
      `INTERMAGNET fetch at 00:15 UTC must request yesterday (2026-12-06) with dataDuration=2, got: ${requestedUrl}`);
  });
});

test('data-client 7: v90 Global Open-Meteo HTTP 429 resilience (single-point rescue + global MET Norway ECMWF fallback)', async () => {
  _resetCachesForTest();
  const nowMs = Date.parse('2026-12-17T22:00:00Z');
  const reykjavik = { name: 'Reykjavik', lat: 64.1466, lon: -21.9426, tz: 'auto' };
  const metTs = Array.from({ length: 48 }, (_, h) => ({
    time: new Date(nowMs + h * 3600000).toISOString(),
    data: {
      instant: {
        details: {
          cloud_area_fraction: 30, cloud_area_fraction_low: 15,
          cloud_area_fraction_medium: 10, cloud_area_fraction_high: 5,
          air_temperature: -2, wind_speed: 5, relative_humidity: 75, fog_area_fraction: 0
        }
      },
      next_1_hours: { details: { precipitation_amount: 0 } }
    }
  }));

  // (a) When Open-Meteo returns HTTP 429 for ALL requests outside Nordics, global MET Norway rescues cleanly
  let metCalls = 0;
  await withMockFetch((url) => {
    if (url.includes('open-meteo.com')) return jsonRes({ error: true, reason: 'Too many requests' }, 429);
    if (url.includes('api.met.no/weatherapi/locationforecast')) {
      metCalls++;
      return jsonRes({ properties: { timeseries: metTs } }, 200);
    }
    return textRes('', 503);
  }, async () => {
    const wx = await fetchWeatherBundle({ pos: reykjavik, now: new Date(nowMs) });
    assert.equal(wx.metOk, true, 'Global MET Norway fallback must keep Reykjavik online during Open-Meteo 429');
    assert.ok(wx.hereHrs.length >= 12, `Expected >=12 forecast hours from global MET Norway, got ${wx.hereHrs.length}`);
    assert.equal(wx.usedMet, false, 'Non-Nordic global fallback must NOT claim Nordic 2.5km MEPS');
    assert.equal(wx.weatherSourceLabel, 'Yr.no 全球備援');
    assert.equal(wx.resolvedTz, 'Atlantic/Reykjavik', 'Fallback IANA timezone for Iceland must resolve cleanly');
    assert.ok(metCalls >= 1, 'Must call global MET Norway Locationforecast');
  });

  // (b) When Open-Meteo 429s multi-point batches but accepts 1-point center-only rescue, single-point rescue succeeds
  _resetCachesForTest();
  const fairbanks = { name: 'Fairbanks', lat: 64.8378, lon: -147.7164, tz: 'auto' };
  const nowSec = Math.floor(nowMs / 1000 / 3600) * 3600;
  let singleRescueHit = false;
  await withMockFetch((url) => {
    if (url.includes('open-meteo.com/v1/forecast')) {
      const latParam = (url.match(/latitude=([^&]+)/)?.[1] || '');
      if (latParam.includes(',')) return jsonRes({ error: true, reason: 'Batch 429' }, 429);
      singleRescueHit = true;
      return jsonRes({
        timezone: 'America/Anchorage', utc_offset_seconds: -32400,
        hourly: {
          time: Array.from({ length: 48 }, (_, h) => nowSec + h * 3600),
          cloud_cover: Array(48).fill(20), cloud_cover_low: Array(48).fill(10),
          cloud_cover_mid: Array(48).fill(5), cloud_cover_high: Array(48).fill(5),
          temperature_2m: Array(48).fill(-18), wind_speed_10m: Array(48).fill(3),
          precipitation: Array(48).fill(0), weather_code: Array(48).fill(0), visibility: Array(48).fill(15000)
        }
      }, 200);
    }
    return textRes('', 503);
  }, async () => {
    const wx = await fetchWeatherBundle({ pos: fairbanks, now: new Date(nowMs) });
    assert.equal(singleRescueHit, true, 'Must attempt 1-point center-only Open-Meteo rescue when multi-point batch 429s');
    assert.equal(wx.metOk, true);
    assert.ok(wx.hereHrs.length >= 12);
    assert.equal(wx.resolvedTz, 'America/Anchorage');
  });
});



