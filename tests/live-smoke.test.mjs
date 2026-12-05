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

async function fetchRetry(url, { asText = false, timeoutMs = 15000, retries = 2 } = {}) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctrl.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return asText ? await r.text() : await r.json();
    } catch (e) {
      lastErr = e;
      if (i < retries) await new Promise(res => setTimeout(res, 600 * (i + 1)));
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

test('live-smoke 2: Ground ceilometers (AviationWeather METAR), MET Nowcast Doppler & GFZ Hp30', async () => {
  const [metarArr, nowcast, gfz] = await Promise.all([
    fetchRetry('https://aviationweather.gov/api/data/metar?ids=ENTC,ENAT,BIRK,PAFA&hours=3&format=json'),
    fetchRetry('https://api.met.no/weatherapi/nowcast/2.0/complete?lat=69.6492&lon=18.9553'),
    fetchRetry(`https://kp.gfz.de/app/json/?start=${new Date(Date.now() - 48 * 3600000).toISOString().slice(0, 19)}Z&end=${new Date().toISOString().slice(0, 19)}Z&index=Hp30`)
  ]);

  assert.ok(Array.isArray(metarArr) && metarArr.length >= 2, 'Expected >=2 live airport METAR reports');
  const parsedRadar = api.parseMetNorwayNowcast(nowcast, Date.now());
  assert.ok(parsedRadar && Number.isFinite(parsedRadar.precipRate), 'Expected live MET Norway 5-min nowcast parse');
  assert.ok(Array.isArray(gfz?.Hp30) && gfz.Hp30.length >= 24, 'Expected >=24 live GFZ Hp30 bins');
});
