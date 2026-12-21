/**
 * Live Multi-Source API Smoke Test Suite (scheduled / manual CI live-api-health job).
 * Extracted from tests/aurora.test.mjs so offline unit-tests report 0 skipped tests.
 * Run: LIVE_TEST=1 node --test tests/live-smoke.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns';
import * as api from '../src/aurora-engine.js';

try { dns.setDefaultResultOrder('ipv4first'); } catch {}

const UA = 'nordic-aurora-radar-live-smoke/2.0 (https://github.com/ohwhatif/nordic-aurora-radar)';

async function fetchRetry(url, { asText = false, timeoutMs = 15000, retries = 3, baseDelayMs = 1000 } = {}) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let retryAfterMs = 0;
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctrl.signal });
      if (!r.ok) {
        const httpErr = new Error(`HTTP ${r.status} (${url})`);
        httpErr.httpStatus = r.status;
        httpErr.isTransient = r.status === 408 || r.status === 429 || r.status >= 500;
        if (!httpErr.isTransient) throw httpErr;
        if (r.status === 429) {
          const ra = Number(r.headers?.get?.('retry-after'));
          retryAfterMs = Number.isFinite(ra) && ra > 0 ? Math.min(10000, Math.round(ra * 1000)) : 2500 * (i + 1);
        }
        throw httpErr;
      }
      return asText ? await r.text() : await r.json();
    } catch (e) {
      if (e?.httpStatus && !e.isTransient) throw e;
      const causeCode = e?.cause?.code || e?.name || 'ERR';
      const msg = e?.httpStatus ? e.message : `${e?.message || 'fetch failed'} [${causeCode}] (${url})`;
      lastErr = new Error(msg, { cause: e });
      lastErr.isTransient = e?.isTransient ?? true;
      if (i < retries) {
        const waitMs = retryAfterMs > 0 ? retryAfterMs : Math.round(baseDelayMs * Math.pow(1.8, i));
        await new Promise(res => setTimeout(res, waitMs));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

test('live-smoke 1: Core NOAA SWPC, MET Norway & Open-Meteo production feeds parse cleanly', async () => {
  const [mag, wind, kp1m, ov, hpi, goes1, goes2, kpfc, scales, geo1h, alerts, dst, met, om] = await Promise.all([
    fetchRetry('https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json'),
    fetchRetry('https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json'),
    fetchRetry('https://services.swpc.noaa.gov/json/planetary_k_index_1m.json'),
    fetchRetry('https://services.swpc.noaa.gov/json/ovation_aurora_latest.json'),
    fetchRetry('https://services.swpc.noaa.gov/text/aurora-nowcast-hemi-power.txt', { asText: true }),
    fetchRetry('https://services.swpc.noaa.gov/json/goes/primary/magnetometers-6-hour.json'),
    fetchRetry('https://services.swpc.noaa.gov/json/goes/secondary/magnetometers-6-hour.json'),
    fetchRetry('https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json'),
    fetchRetry('https://services.swpc.noaa.gov/products/noaa-scales.json'),
    fetchRetry('https://services.swpc.noaa.gov/json/geospace/geospace_pred_est_kp_1_hour.json'),
    fetchRetry('https://services.swpc.noaa.gov/products/alerts.json'),
    fetchRetry('https://services.swpc.noaa.gov/products/kyoto-dst.json'),
    fetchRetry('https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=69.9689&lon=23.2716'),
    fetchRetry('https://api.open-meteo.com/v1/forecast?latitude=64.1466&longitude=-21.9426&hourly=temperature_2m,wind_speed_10m,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,precipitation&timezone=auto&timeformat=unixtime&forecast_days=4')
  ]);

  const magS = api.parseMagSeries(mag, 180);
  const windS = api.parseWindSeries(wind, 180);
  const kpObj = api.parseLatestKp(kp1m);
  const ovAlta = api.lookupOvationProb(ov, 69.9689, 23.2716);
  const hpiObj = api.parseHemiPower(hpi, 69.9689);
  const goesSub = api.mergeGoesSubstorm(api.parseGoesSubstorm(goes1), api.parseGoesSubstorm(goes2));
  const kpFcList = api.parseKpForecast(kpfc);
  const scParsed = api.parseNoaaGeomagneticScales(scales);
  const geoParsed = api.parseGeospacePredKp1h(geo1h, Date.now());
  const alertParsed = api.parseNoaaAlerts(alerts, Date.now());
  const dstParsed = api.parseKyotoDst(dst, Date.now());
  const met12 = api.parseMetNorwayHourly12(met, 69.9689, 23.2716, 'Europe/Oslo', new Date());
  const om12 = api.parseOpenMeteoHourly12(om.hourly, 64.1466, -21.9426, om.timezone, new Date());

  assert.ok(magS.length > 0 && windS.length > 0 && kpObj && Number.isFinite(ovAlta));
  assert.ok(hpiObj && goesSub && kpFcList.length > 10 && scParsed && scParsed.days.length === 3);
  assert.ok(geoParsed && Number.isFinite(geoParsed.maxNext60Kp), 'Geospace 1h Kp failed live parse');
  assert.equal(typeof alertParsed.active, 'boolean');
  assert.ok(dstParsed === null || Number.isFinite(dstParsed.dst));
  assert.equal(met12.length, 12);
  assert.equal(om12.length, 12);
});

test('live-smoke 2: Production ground ceilometers (AviationWeather METAR) & MET Nowcast Doppler', async () => {
  const [metarArr, nowcast] = await Promise.all([
    fetchRetry('https://aviationweather.gov/api/data/metar?ids=ENTC,ENAT,BIRK,PAFA&hours=3&format=json'),
    fetchRetry('https://api.met.no/weatherapi/nowcast/2.0/complete?lat=69.6492&lon=18.9553')
  ]);

  assert.ok(Array.isArray(metarArr) && metarArr.length >= 2, 'Expected >=2 live airport METAR reports');
  const parsedRadar = api.parseMetNorwayNowcast(nowcast, Date.now());
  assert.ok(parsedRadar && Number.isFinite(parsedRadar.precipRate), 'Expected live MET Norway 5-min nowcast parse');
});

test('live-smoke 3: Independent verification archive (GFZ Potsdam Hp30)', async () => {
  const start = `${new Date(Date.now() - 48 * 3600000).toISOString().slice(0, 19)}Z`;
  const end = `${new Date().toISOString().slice(0, 19)}Z`;
  const urls = [
    `https://kp.gfz.de/app/json/?start=${start}&end=${end}&index=Hp30`,
    `https://kp.gfz-potsdam.de/app/json/?start=${start}&end=${end}&index=Hp30`
  ];
  let gfz = null;
  let lastErr = null;
  for (const url of urls) {
    try {
      gfz = await fetchRetry(url, { timeoutMs: 15000, retries: 2, baseDelayMs: 2000 });
      break;
    } catch (e) {
      lastErr = e;
      if (!e?.isTransient) throw e;
    }
  }
  if (!gfz) {
    // GFZ Potsdam is an academic verification archive (not a live web-app runtime dependency);
    // transient connect timeouts from CI runners emit a visible warning rather than aborting
    // downstream live benchmark & anti-overfit suites. Schema regressions still fail strictly below.
    console.warn(`::warning::GFZ Potsdam Hp30 temporarily unreachable (${lastErr?.message || 'network timeout'}) — non-production archive check deferred`);
    return;
  }
  assert.ok(Array.isArray(gfz?.Hp30) && gfz.Hp30.length >= 24, 'Expected >=24 live GFZ Hp30 bins');
});
