/**
 * Live Multi-Source API Smoke, Schema-Drift & Real-World Semantic Coherence Suite
 * (runs every 6h in scheduled CI live-api-health job & via workflow_dispatch).
 * Extracted from tests/aurora.test.mjs so offline unit-tests report 0 skipped tests.
 * Run: LIVE_TEST=1 node --test tests/live-smoke.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns';
import * as api from '../src/aurora-engine.js';
import { computeLiveSnapshot } from '../src/data-client.js';
import {
  resolveStormEvent, formatStormAlertDetail, buildHeroViewModel, buildStandbyHudViewModel
} from '../src/copy-formatters.js';
import { buildShareCardPayload } from '../src/share-card.js';
import { auditNoaaAlertsSchema, assertFullScreenCoherence } from './state-machine-audit.mjs';

try { dns.setDefaultResultOrder('ipv4first'); } catch {}

const UA = 'nordic-aurora-radar-live-smoke/3.0 (https://github.com/ohwhatif/nordic-aurora-radar)';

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

let sharedNoaaRaw = null;

test('live-smoke 1: Core NOAA SWPC (incl. alerts schema-drift audit), MET Norway & Open-Meteo production feeds', async () => {
  const now = new Date();
  const nowMs = now.getTime();
  const [mag, wind, kp1m, ov, hpi, goes1, goes2, kpfc, scales, geo1h, alerts, dst, propSw, met, om] = await Promise.all([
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
    fetchRetry('https://services.swpc.noaa.gov/products/geospace/propagated-solar-wind-1-hour.json'),
    fetchRetry('https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=69.9689&lon=23.2716'),
    fetchRetry('https://api.open-meteo.com/v1/forecast?latitude=64.1466&longitude=-21.9426&hourly=temperature_2m,wind_speed_10m,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,precipitation&timezone=auto&timeformat=unixtime&forecast_days=4')
  ]);

  sharedNoaaRaw = { now, nowMs, mag, wind, kp1m, ov, hpi, goes1, goes2, kpfc, scales, geo1h, alerts, dst, propSw };

  const magS = api.parseMagSeries(mag, 180);
  const windS = api.parseWindSeries(wind, 180);
  const kpObj = api.parseLatestKp(kp1m);
  const ovAlta = api.lookupOvationProb(ov, 69.9689, 23.2716);
  const hpiObj = api.parseHemiPower(hpi, 69.9689);
  const goesSub = api.mergeGoesSubstorm(api.parseGoesSubstorm(goes1, -75, nowMs), api.parseGoesSubstorm(goes2, -137, nowMs));
  const kpFcList = api.parseKpForecast(kpfc);
  const scParsed = api.parseNoaaGeomagneticScales(scales);
  const geoParsed = api.parseGeospacePredKp1h(geo1h, nowMs);
  const alertAudit = auditNoaaAlertsSchema(alerts, nowMs);
  const dstParsed = api.parseKyotoDst(dst, nowMs);
  const propParsed = api.parsePropagatedSolarWind(propSw, nowMs);
  const met12 = api.parseMetNorwayHourly12(met, 69.9689, 23.2716, 'Europe/Oslo', now);
  const om12 = api.parseOpenMeteoHourly12(om.hourly, 64.1466, -21.9426, om.timezone, now);

  assert.ok(magS.length > 0 && windS.length > 0 && kpObj && Number.isFinite(ovAlta));
  assert.ok(hpiObj && goesSub && kpFcList.length > 10 && scParsed && scParsed.days.length === 3);
  assert.ok(geoParsed && Number.isFinite(geoParsed.maxNext60Kp), 'Geospace 1h Kp failed live parse');
  assert.equal(alertAudit.violations.length, 0, `Live NOAA alerts.json schema/misclassification violation: ${alertAudit.violations.join(' | ')}`);
  assert.ok(dstParsed === null || Number.isFinite(dstParsed.dst));
  assert.ok(propParsed === null || Number.isFinite(propParsed.etaMin));
  assert.equal(met12.length, 12);
  assert.equal(om12.length, 12);
});

test('live-smoke 2: Production ground ceilometers (AviationWeather/MET Norway METAR) & MET Nowcast Doppler', async () => {
  const [metarArr, metNoMetar, nowcast] = await Promise.all([
    fetchRetry('https://aviationweather.gov/api/data/metar?ids=ENTC,ENAT,BIRK,PAFA&hours=3&format=json').catch(() => null),
    fetchRetry('https://api.met.no/weatherapi/tafmetar/1.0/metar.txt?icao=ENTC', { asText: true }),
    fetchRetry('https://api.met.no/weatherapi/nowcast/2.0/complete?lat=69.6492&lon=18.9553')
  ]);

  const parsedEntc = api.parseMetNorwayMetarText(metNoMetar, Date.now());
  assert.ok(parsedEntc && Number.isFinite(parsedEntc.effCloud), 'Expected live MET Norway ENTC METAR parse');
  if (metarArr) {
    assert.ok(Array.isArray(metarArr) && metarArr.length >= 2, 'Expected >=2 live airport METAR reports from AviationWeather');
  } else {
    console.warn('::warning::AviationWeather METAR transiently timed out; MET Norway ENTC METAR verified healthy');
  }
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
    console.warn(`::warning::GFZ Potsdam Hp30 temporarily unreachable (${lastErr?.message || 'network timeout'}) — non-production archive check deferred`);
    return;
  }
  assert.ok(Array.isArray(gfz?.Hp30) && gfz.Hp30.length >= 24, 'Expected >=24 live GFZ Hp30 bins');
});

test('live-smoke 4: Live Real-Time 6-City × 5-Locale × Mobility Full-Screen Semantic Coherence Audit (60 Live Screens)', async () => {
  assert.ok(sharedNoaaRaw, 'live-smoke 1 must populate shared live NOAA bundle');
  const { now, nowMs, mag, wind, kp1m, ov, hpi, goes1, goes2, kpfc, scales, geo1h, alerts, dst, propSw } = sharedNoaaRaw;

  const magSeries = api.parseMagSeries(mag, 1440);
  const windSeries = api.parseWindSeries(wind, 1440);
  const kpObj = api.parseLatestKp(kp1m);
  const kpForecast = api.parseKpForecast(kpfc);
  const noaaScales = api.parseNoaaGeomagneticScales(scales);
  const geoParsed = api.parseGeospacePredKp1h(geo1h, nowMs);
  const noaaAlert = api.parseNoaaAlerts(alerts, nowMs);
  const kyotoDst = api.parseKyotoDst(dst, nowMs);
  const propParsed = api.parsePropagatedSolarWind(propSw, nowMs);
  const g1 = api.parseGoesSubstorm(goes1, -75, nowMs);
  const g2 = api.parseGoesSubstorm(goes2, -137, nowMs);

  const liveCities = [
    { name: '特羅姆瑟', nameEn: 'Tromsø', lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', met: true },
    { name: '朗伊爾城', nameEn: 'Longyearbyen', lat: 78.2232, lon: 15.6267, tz: 'Arctic/Longyearbyen', met: true },
    { name: '費爾班克斯', nameEn: 'Fairbanks', lat: 64.8378, lon: -147.7164, tz: 'America/Anchorage', met: false },
    { name: '哈爾濱', nameEn: 'Harbin', lat: 45.7567, lon: 126.6424, tz: 'Asia/Shanghai', met: false },
    { name: '皇后鎮', nameEn: 'Queenstown', lat: -45.0312, lon: 168.6626, tz: 'Pacific/Auckland', met: false },
    { name: '台北', nameEn: 'Taipei', lat: 25.0330, lon: 121.5654, tz: 'Asia/Taipei', met: false }
  ];

  // Batch Open-Meteo in one single multi-coord request + 2 Nordic MET Norway calls
  const omCities = liveCities.filter(c => !c.met);
  const [metTromso, metSval, omMulti] = await Promise.all([
    fetchRetry('https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=69.6492&lon=18.9553'),
    fetchRetry('https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=78.2232&lon=15.6267'),
    fetchRetry(`https://api.open-meteo.com/v1/forecast?latitude=${omCities.map(c => c.lat).join(',')}&longitude=${omCities.map(c => c.lon).join(',')}&hourly=temperature_2m,wind_speed_10m,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,precipitation,weather_code,visibility&timezone=auto&timeformat=unixtime&forecast_days=2`)
  ]);
  const omArr = Array.isArray(omMulti) ? omMulti : [omMulti];

  const violations = [];
  let omIdx = 0;
  for (const city of liveCities) {
    const hereHrs = city.met
      ? api.parseMetNorwayHourly12(city.nameEn === 'Tromsø' ? metTromso : metSval, city.lat, city.lon, city.tz, now)
      : api.parseOpenMeteoHourly12(omArr[omIdx++]?.hourly, city.lat, city.lon, city.tz, now);
    assert.ok(hereHrs.length >= 12, `Live weather failed for ${city.nameEn}`);

    const lastMag = magSeries[magSeries.length - 1];
    const lastWind = windSeries[windSeries.length - 1];
    const snap = computeLiveSnapshot({
      pos: city, now,
      noaa: {
        magSeries, windSeries, kpForecast,
        bz: lastMag?.bz ?? null, speed: lastWind?.speed ?? null,
        kp: kpObj?.kp ?? geoParsed?.nowPredKp ?? null,
        ovation: api.lookupOvationProb(ov, city.lat, city.lon),
        hpiGw: api.parseHemiPower(hpi, city.lat)?.gw ?? null,
        goesSub: api.mergeGoesSubstorm(g1, g2, city.lon),
        fmiMag: null, noaaScales, geo1h: geoParsed, noaaAlert, kyotoDst, geoDst1h: null, propSw: propParsed,
        noaaOk: true, noaaLagMin: lastMag ? api.computeDataLagMin(lastMag.time_tag, nowMs) : null
      },
      wx: { hereHrs, multiDayPts: [], dirResults: [] }
    });
    const st = snap.renderState;
    const stormEv = st.sc.outOfZone === 'low-lat'
      ? null
      : resolveStormEvent({
          scales: st.noaaScales, noaaAlert: st.noaaAlert,
          liveKp: st.kp, effKp: st.sc.effKp, bal: st.bal, fmiMag: st.fmiMag, goesSub: st.goesSub
        });

    for (const travelMode of ['car', 'foot']) {
      for (const lang of ['zh', 'en', 'ja', 'ko', 'zh-Hans']) {
        const en = lang === 'en';
        const stormNote = st.sc.outOfZone === 'low-lat'
          ? null
          : formatStormAlertDetail({
              scales: st.noaaScales, noaaAlert: st.noaaAlert, sc: st.sc,
              lat: city.lat, lon: city.lon, en, lang,
              liveKp: st.kp, effKp: st.sc.effKp, bal: st.bal, fmiMag: st.fmiMag, goesSub: st.goesSub
            });
        const act = api.synthesizeTonightAction({
          lat: city.lat, lon: city.lon, sc: st.sc, scNext: st.scNext, bal: st.bal,
          goesSub: st.goesSub, fmiMag: st.fmiMag, substormPhase: st.substormPhase,
          bestDark: st.bestDark, kp: st.kp, mlt: st.mltNow, effMoonPct: st.moon.effMoonPct,
          travelMode, nowDate: now, timeZone: city.tz, lang
        });
        const heroVm = buildHeroViewModel({
          pos: city, sc: st.sc, kp: st.kp, mltNow: st.mltNow, act,
          activeHrs: snap.scoredHours, refNowMs: nowMs, sunAltNow: st.sunAltNow, en, lang
        });
        const standbyVm = buildStandbyHudViewModel({
          sc: st.sc, bal: st.bal, bz: st.bz, speed: st.speed, kp: st.kp,
          fmiMag: st.fmiMag, goesSub: st.goesSub, heroVm, sunAltNow: st.sunAltNow, en, lang
        });
        const shareCard = buildShareCardPayload({
          pos: city, posName: api.resolveCityDisplayName(city, lang), sc: st.sc,
          heroCue: heroVm.heroCue, lang
        });

        const v = assertFullScreenCoherence({
          pos: city, sc: st.sc, scNext: st.scNext, kp: st.kp, bal: st.bal,
          fmiMag: st.fmiMag, goesSub: st.goesSub, substormPhase: st.substormPhase,
          noaaAlert: st.noaaAlert, noaaScales: st.noaaScales,
          stormEv, stormNote, act, heroVm, standbyVm, shareCard,
          travelMode, en, lang,
          label: `LIVE(${city.nameEn}/${travelMode}/${lang} Kp=${st.kp} sc=${st.sc.total})`
        });
        violations.push(...v);
      }
    }
  }
  assert.equal(violations.length, 0, `Live real-world cross-panel coherence violations:\n  ${violations.join('\n  ')}`);
});

test('live-smoke 5: Live Global 4-Network Ground Magnetometers (FMI, USGS, AuroraWatch UK, BGS INTERMAGNET)', async () => {
  const nowMs = Date.now();
  const start180 = new Date(nowMs - 180 * 60000).toISOString().slice(0, 19) + 'Z';
  const start4h = new Date(nowMs - 240 * 60000).toISOString().slice(0, 19) + 'Z';
  const endNow = new Date(nowMs).toISOString().slice(0, 19) + 'Z';
  const yest = new Date(nowMs - 86400000).toISOString().slice(0, 10);

  const probes = [
    {
      name: 'FMI KIL',
      url: `https://opendata.fmi.fi/wfs?service=WFS&version=2.0.0&request=getFeature&storedquery_id=fmi::observations::magnetometer::simple&starttime=${start180}&endtime=${endNow}&parameters=MAGNX_PT1M_AVG&timestep=5`,
      asText: true,
      parse: (raw) => api.parseFmiMagnetometerWfs(raw, 69.05, 20.80, nowMs)
    },
    {
      name: 'USGS CMO',
      url: `https://geomag.usgs.gov/ws/data/?id=CMO&elements=H&sampling_period=60&type=variation&format=json&starttime=${start4h}&endtime=${endNow}`,
      asText: false,
      parse: (raw) => api.parseUsgsMagnetometerJson(raw, { code: 'CMO', name: 'College', lat: 64.87, lon: -147.86 }, nowMs)
    },
    {
      name: 'AuroraWatch UK',
      url: 'https://aurorawatch-api.lancs.ac.uk/0.2/status/alerting-site-activity.xml',
      asText: true,
      parse: (raw) => api.parseAuroraWatchUkXml(raw, 55.95, -3.19, nowMs)
    },
    {
      name: 'BGS INTERMAGNET MMB',
      url: `https://imag-data.bgs.ac.uk/GIN_V1/GINServices?Request=GetData&format=IAGA2002&observatoryIagaCode=MMB&samplesPerDay=minute&dataStartDate=${yest}&dataDuration=2`,
      asText: true,
      parse: (raw) => api.parseIntermagnetIaga2002(raw, { code: 'MMB', name: 'Memambetsu', lat: 43.91, lon: 144.19 }, nowMs)
    }
  ];

  let okCount = 0;
  for (const p of probes) {
    let raw = null;
    try {
      raw = await fetchRetry(p.url, { asText: p.asText, timeoutMs: 12000, retries: 2 });
    } catch (e) {
      if (e?.isTransient) {
        console.warn(`::warning::${p.name} transiently unreachable (${e.message})`);
        continue;
      }
      throw e;
    }
    const parsed = p.parse(raw);
    assert.ok(parsed && Number.isFinite(parsed.bayDropNt), `${p.name} returned payload but parser failed to extract bayDropNt`);
    assert.ok(parsed.bayDropNt >= 0 && parsed.bayDropNt <= 5000, `${p.name} bayDropNt out of physical bounds: ${parsed.bayDropNt}`);
    assert.ok(parsed.ageMin >= 0 && parsed.ageMin <= 180, `${p.name} ageMin out of bounds: ${parsed.ageMin}`);
    okCount++;
  }
  assert.ok(okCount >= 2, `Expected at least 2/4 global magnetometer networks live & valid, got ${okCount}`);
});

test('live-smoke 6: Live 13-Observatory Official All-Sky Optical Cameras (Nordic EU, Alaska & Canada) & 557.7 nm Pipeline', async () => {
  const { OPTICAL_CAMERAS, runLiveOpticalAudit } = await import('../scripts/optical-camera-audit.mjs');
  const nowMs = Date.now();
  const res = await runLiveOpticalAudit({
    nowMs,
    hpMap: new Map([[Math.floor(nowMs / 1800000), 2.33]]),
    l1Latest: { bz: -1.5, speed: 420, pdyn: 2.0, newell: 3200, pre120: 3000, pre360: 2800, pre720: 2500, sigmaB: 1.8 },
    causalDstStar: -10,
    ledgerOpticalGraded: [],
    prevOpticalAudit: null,
    fetchWithRetry: async (url, { timeoutMs = 10000 } = {}) => {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA } });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r;
      } finally {
        clearTimeout(t);
      }
    },
    api
  });

  const oa = res.opticalAudit;
  assert.equal(oa.camerasTracked, 13, `Expected 13 tracked scientific all-sky cameras, got ${oa.camerasTracked}`);
  assert.equal(oa.latestSnapshots.length, OPTICAL_CAMERAS.length);
  const activeOrDaylight = oa.latestSnapshots.filter(s =>
    ['aurora_detected', 'clear_no_aurora', 'overcast_or_moonlit', 'daylight_or_twilight'].includes(s.status)
  );
  assert.ok(activeOrDaylight.length >= 6, `Expected >=6/13 cameras healthy (live dark or normal daytime shutter), got ${activeOrDaylight.length}: ${JSON.stringify(oa.latestSnapshots.map(s => `${s.site}:${s.status}`))}`);

  // Verify every live dark-sky graded frame has physically valid 557.7nm optical telemetry & multi-channel causal scores
  for (const s of oa.latestSnapshots) {
    if (['aurora_detected', 'clear_no_aurora', 'overcast_or_moonlit'].includes(s.status)) {
      assert.ok(Number.isFinite(s.medLuma) && s.medLuma >= 0 && s.medLuma <= 255, `${s.site} invalid medLuma: ${s.medLuma}`);
      assert.ok(Number.isFinite(s.green5577FracPct) && s.green5577FracPct >= 0 && s.green5577FracPct <= 100, `${s.site} invalid green5577FracPct: ${s.green5577FracPct}`);
      assert.ok(Number.isFinite(s.predScore) && s.predScore >= 0 && s.predScore <= 99, `${s.site} invalid predScore: ${s.predScore}`);
      assert.ok(Number.isFinite(s.predScoreL1) && s.predScoreL1 >= 0 && s.predScoreL1 <= 99, `${s.site} invalid predScoreL1: ${s.predScoreL1}`);
    }
  }
  console.log(`Live optical check OK: ${oa.camerasOnlineNow} dark-online, ${oa.camerasDaylightNow} daytime-shutter, ${oa.samples} dark frames graded`);
});

