#!/usr/bin/env node
/**
 * Nordic Aurora Radar — Real-App End-to-End Headless Browser Regression Suite
 *
 * Unlike static mock HTML tests, this harness serves the ACTUAL production index.html,
 * styles.css, src/app.js, src/data-client.js, src/aurora-engine.js, and src/charts.js
 * in headless Chrome with deterministic real-world adversarial API fixtures, asserting
 * semantic truth + layout invariants directly on the real rendered DOM.
 *
 * Run: node tests/e2e-real-app.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const chrome = ['google-chrome', 'chromium', 'chromium-browser'].find(b => {
  try { execFileSync('which', [b], { stdio: 'pipe' }); return true; } catch { return false; }
});
if (!chrome) {
  console.error('ERROR: No Chrome/Chromium binary available for real-app E2E tests.');
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

/** Build deterministic fetch stub + Date freeze script for a given scenario */
function buildInterceptorScript(sc) {
  return `<script>
(() => {
  // Freeze wall-clock deterministically & disable recurring background intervals during deterministic E2E boot
  window.setInterval = () => 0;
  const FIXED_MS = ${sc.nowMs};
  const OrigDate = Date;
  class MockDate extends OrigDate {
    constructor(...args) {
      if (args.length === 0) super(FIXED_MS);
      else super(...args);
    }
    static now() { return FIXED_MS; }
  }
  MockDate.UTC = OrigDate.UTC;
  MockDate.parse = OrigDate.parse;
  window.Date = MockDate;

  // Deterministic root font & per-iframe isolated storage shim (avoid clobbering shared localStorage across parallel iframes)
  document.documentElement.style.fontSize = '${sc.rootPx || 17}px';
  const _memStore = new Map([
    ['aurora_lang_v4', ${JSON.stringify(sc.lang || 'zh')}],
    ...( ${JSON.stringify(Boolean(sc.redMode))} ? [['aurora_red_v1', '1']] : [])
  ]);
  try {
    Object.defineProperty(window, 'localStorage', {
      value: {
        getItem: (k) => (_memStore.has(k) ? _memStore.get(k) : null),
        setItem: (k, v) => _memStore.set(String(k), String(v)),
        removeItem: (k) => _memStore.delete(String(k)),
        clear: () => _memStore.clear()
      },
      configurable: true
    });
  } catch {}
  if (navigator.serviceWorker) {
    Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
  }
  // Isolate session history per iframe so concurrent E2E modals never trigger cross-iframe popstate races
  try {
    window.history.pushState = () => {};
    window.history.back = () => {};
  } catch {}

  const SC = ${JSON.stringify(sc)};
  window.addEventListener('error', (e) => {
    try { window.parent.__E2E_ERRORS__.push(SC.id + ' ERR: ' + (e.message || e.error)); } catch {}
  });
  window.addEventListener('unhandledrejection', (e) => {
    try { window.parent.__E2E_ERRORS__.push(SC.id + ' REJ: ' + (e.reason?.stack || e.reason)); } catch {}
  });

  function makeMetSeries(baseMs, cloudFn, tempC = -1.2) {
    const out = [];
    for (let h = 0; h < 72; h++) {
      const ts = baseMs + h * 3600000;
      const cld = cloudFn(h, ts);
      out.push({
        time: new OrigDate(ts).toISOString().replace(/\\.000Z$/, 'Z'),
        data: {
          instant: {
            details: {
              air_temperature: tempC,
              wind_speed: 3.4,
              cloud_area_fraction: cld,
              cloud_area_fraction_low: cld,
              cloud_area_fraction_medium: 0,
              cloud_area_fraction_high: 0,
              fog_area_fraction: 0
            }
          },
          next_1_hours: { details: { precipitation_amount: 0 } }
        }
      });
    }
    return { properties: { meta: { updated_at: new OrigDate(FIXED_MS - 600000).toISOString() }, timeseries: out } };
  }

  function makeOmPoint(baseMs, cloudFn, tz, utcOff, tempC = -1.0, curCloud = null) {
    const time = [], cloud = [], low = [], mid = [], high = [], temp = [], wind = [], precip = [], wc = [], vis = [];
    for (let h = 0; h < 72; h++) {
      const ts = baseMs + h * 3600000;
      const cld = cloudFn(h, ts);
      time.push(Math.floor(ts / 1000));
      cloud.push(cld); low.push(cld); mid.push(0); high.push(0);
      temp.push(tempC); wind.push(10); precip.push(0); wc.push(cld > 80 ? 3 : 1); vis.push(15000);
    }
    const baseObj = {
      timezone: tz,
      utc_offset_seconds: utcOff,
      current: {
        time: Math.floor((FIXED_MS - 600000) / 1000),
        interval: 900,
        cloud_cover: curCloud !== null ? curCloud : cloud[0],
        temperature_2m: tempC,
        wind_speed_10m: 10,
        precipitation: 0,
        weather_code: (curCloud !== null ? curCloud : cloud[0]) > 80 ? 3 : 1
      },
      hourly: {
        time,
        temperature_2m: temp,
        wind_speed_10m: wind,
        cloud_cover: cloud,
        cloud_cover_low: low,
        cloud_cover_mid: mid,
        cloud_cover_high: high,
        precipitation: precip,
        weather_code: wc,
        visibility: vis,
        cloud_cover_best_match: cloud,
        cloud_cover_low_best_match: low,
        cloud_cover_mid_best_match: mid,
        cloud_cover_high_best_match: high,
        cloud_cover_ecmwf_ifs025: cloud,
        cloud_cover_low_ecmwf_ifs025: low,
        cloud_cover_mid_ecmwf_ifs025: mid,
        cloud_cover_high_ecmwf_ifs025: high
      }
    };
    return baseObj;
  }

  const baseHourMs = Math.floor(FIXED_MS / 3600000) * 3600000;
  const kp1mRows = SC.kp1mZeroRollover
    ? [
        { time_tag: '2026-11-25T17:58:00', estimated_kp: 1.0, kp_index: 1 },
        { time_tag: '2026-11-25T17:59:00', estimated_kp: 1.0, kp_index: 1 },
        ...Array.from({ length: 23 }, (_, m) => ({
          time_tag: '2026-11-25T18:' + String(m).padStart(2, '0') + ':00', estimated_kp: 0, kp_index: 0
        }))
      ]
    : [{ time_tag: new OrigDate(FIXED_MS - 120000).toISOString().slice(0, 19), estimated_kp: SC.kpNow ?? 1.0, kp_index: Math.round(SC.kpNow ?? 1.0) }];

  const kpFcRows = [
    ['time_tag', 'kp', 'observed', 'noaa_scale'],
    ...(SC.kpForecast || [
      ['2026-11-25 18:00:00', String(SC.kpNow ?? 1.0), 'estimated', null],
      ['2026-11-25 21:00:00', '4.00', 'predicted', null],
      ['2026-11-26 15:00:00', '2.67', 'predicted', null],
      ['2026-11-26 18:00:00', '2.67', 'predicted', null],
      ['2026-11-26 21:00:00', '5.00', 'predicted', 'G1'],
      ['2026-11-27 00:00:00', '5.00', 'predicted', 'G1'],
      ['2026-11-27 03:00:00', '5.00', 'predicted', 'G1'],
      ['2026-11-27 06:00:00', '3.67', 'predicted', null]
    ])
  ];

  const magRows = Array.from({ length: 90 }, (_, i) => ({
    time_tag: new OrigDate(FIXED_MS - (90 - i) * 60000).toISOString().slice(0, 19),
    active: true,
    bz_gsm: SC.bz ?? 0.5,
    bt: Math.abs(SC.bz ?? 0.5) + 3
  }));
  const windRows = Array.from({ length: 90 }, (_, i) => ({
    time_tag: new OrigDate(FIXED_MS - (90 - i) * 60000).toISOString().slice(0, 19),
    active: true,
    proton_speed: SC.speed ?? 380,
    proton_density: 5
  }));

  const ovCoords = [];
  for (let la = -89; la <= 89; la += 2) {
    ovCoords.push([((Math.round(SC.lon) % 360) + 360) % 360, la, SC.ov ?? 8]);
  }

  const mkResp = (body, ct = 'application/json') =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200, headers: { 'Content-Type': ct } });

  const origFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : (input?.url || '');
    if (url.startsWith(location.origin) || url.startsWith('/') || url.startsWith('./')) return origFetch(input, init);

    if (url.includes('rtsw_mag_1m.json')) return mkResp(magRows);
    if (url.includes('rtsw_wind_1m.json')) return mkResp(windRows);
    if (url.includes('planetary_k_index_1m.json')) return mkResp(kp1mRows);
    if (url.includes('ovation_aurora_latest.json')) return mkResp({ coordinates: ovCoords });
    if (url.includes('aurora-nowcast-hemi-power.txt')) return mkResp('2026-11-25_18:15  2026-11-25_18:15   ' + (SC.hpi ?? 14) + '   ' + (SC.hpi ?? 14), 'text/plain');
    if (url.includes('magnetometers-6-hour.json')) return mkResp([]);
    if (url.includes('noaa-planetary-k-index-forecast.json')) return mkResp(kpFcRows);
    if (url.includes('noaa-scales.json')) {
      return mkResp({
        '0': { DateStamp: SC.gDate0 || '2026-11-25', G: { Scale: SC.gNow || '0' } },
        '1': { DateStamp: SC.gDate1 || '2026-11-26', G: { Scale: SC.gTomorrow || '1' } },
        '2': { DateStamp: '2026-11-27', G: { Scale: '0' } }
      });
    }
    if (url.includes('geospace_pred_est_kp_1_hour.json')) {
      return mkResp([{ model_prediction_time: new OrigDate(FIXED_MS + 3600000).toISOString(), k: SC.kpNow ?? 1.0 }]);
    }
    if (url.includes('alerts.json')) return mkResp(Array.isArray(SC.alertsJson) ? SC.alertsJson : []);
    if (url.includes('kyoto-dst.json')) return mkResp([['time_tag', 'dst'], ['2026-11-25 18:00:00', String(SC.dst ?? -5)]]);
    if (url.includes('propagated-solar-wind-1-hour.json')) return mkResp([]);
    if (url.includes('enlil_time_series.json')) return mkResp([]);

    if (url.includes('api.met.no/weatherapi/nowcast/2.0/complete')) {
      if (!SC.radarPrecip) return new Response('', { status: 422 });
      return mkResp({
        properties: {
          meta: { updated_at: new OrigDate(FIXED_MS - 180000).toISOString(), radar_coverage: 'ok' },
          timeseries: [
            { time: new OrigDate(FIXED_MS - 180000).toISOString(), data: { instant: { details: { air_temperature: -1.4, wind_speed: 4.5, precipitation_rate: SC.radarPrecip } } } },
            { time: new OrigDate(FIXED_MS + 120000).toISOString(), data: { instant: { details: { precipitation_rate: SC.radarPrecip } } } }
          ]
        }
      });
    }

    const askCloudAt = (ts) => {
      const iso = new OrigDate(ts).toISOString();
      if (iso < '2026-11-26T16:00') return 2;   // 13:00-16:00 CET: 98% clear
      if (iso < '2026-11-26T20:00') return 17;  // 17:00-20:00 CET: 83% clear (19:00 peak)
      if (iso < '2026-11-27T06:00') return 88;  // 21:00-06:00 CET: 12% clear (22:00 G1 Kp 5.0 under clouds)
      return 30;
    };
    const tromsoLaterCloudAt = (ts) => {
      const iso = new OrigDate(ts).toISOString();
      if (iso < '2026-11-26T20:30') return 72;  // 14:00-21:00 CET: 28% clear (cloudy now)
      if (iso < '2026-11-27T00:00') return 41;  // 22:00-01:00 CET: 59% clear (better later)
      return 80;
    };

    if (url.includes('api.met.no/weatherapi/locationforecast/2.0/complete')) {
      const mLat = parseFloat((url.match(/lat=([^&]+)/) || [])[1] || SC.lat);
      const isCenter = Math.abs(mLat - SC.lat) < 0.05;
      const fn = (h, ts) => {
        if (!isCenter && SC.corridorClear !== undefined) return 100 - SC.corridorClear;
        if (SC.askDaytimeG1) return askCloudAt(ts);
        if (SC.tromsoQuietLaterGood) return tromsoLaterCloudAt(ts);
        if (SC.osloMismatch) {
          // Tonight clear (0% cloud), Thu 11/26 early evening clear, Thu 11/26 19:00..06:00 CET overcast (100% cloud)
          const d = new OrigDate(ts);
          const iso = d.toISOString();
          if (iso >= '2026-11-26T18:00' && iso < '2026-11-27T06:00') return 100;
          return 0;
        }
        return SC.metCloud ?? 20;
      };
      return mkResp(makeMetSeries(baseHourMs, fn));
    }

    if (url.includes('api.met.no/weatherapi/tafmetar/1.0/metar.txt')) {
      if (!SC.metarRaw) return new Response('', { status: 404 });
      return mkResp(SC.metarRaw, 'text/plain');
    }
    if (url.includes('mesonet.agron.iastate.edu')) {
      return mkResp({ data: [] });
    }
    if (url.includes('opendata-download-metobs.smhi.se')) {
      if (SC.smhiCloud === undefined) return new Response('', { status: 404 });
      return mkResp({
        station: { key: '188790', name: 'Abisko Aut' },
        value: [{ date: FIXED_MS - 15 * 60000, value: String(SC.smhiCloud), quality: 'G' }]
      });
    }
    if (url.includes('ensemble-api.open-meteo.com/v1/ensemble')) {
      if (!SC.ensRange) return new Response('', { status: 404 });
      const [loB, hiB] = SC.ensRange;
      const hourly = { time: Array.from({ length: 26 }, (_, h) => Math.floor((baseHourMs + h * 3600000) / 1000)) };
      for (let m = 0; m < 51; m++) {
        const sfx = m === 0 ? '' : '_member' + String(m).padStart(2, '0');
        const val = Math.round(loB + (m / 50) * (hiB - loB));
        hourly['cloud_cover' + sfx] = hourly.time.map(() => val);
        hourly['cloud_cover_low' + sfx] = hourly.time.map(() => val);
        hourly['cloud_cover_mid' + sfx] = hourly.time.map(() => 0);
        hourly['cloud_cover_high' + sfx] = hourly.time.map(() => 0);
      }
      return mkResp({ hourly });
    }
    if (url.includes('opendata.fmi.fi/wfs')) {
      if (url.includes('magnetometer')) {
        if (!SC.fmiBayDrop) return new Response('<wfs:FeatureCollection/>', { status: 200, headers: { 'Content-Type': 'text/xml' } });
        const vals = Array.from({ length: 24 }, (_, k) => k < 18 ? 2306 : Math.round(2306 - ((k - 17) / 6) * SC.fmiBayDrop));
        const xml = '<wfs:FeatureCollection>' + vals.map((v, k) => {
          const t = new OrigDate(FIXED_MS - (vals.length - 1 - k) * 5 * 60000).toISOString().slice(0, 19) + 'Z';
          return '<wfs:member><BsWfs:BsWfsElement><BsWfs:Location><gml:Point><gml:pos>69.05800 20.77470 </gml:pos></gml:Point></BsWfs:Location><BsWfs:Time>' + t + '</BsWfs:Time><BsWfs:ParameterName>MAGNX_PT1M_AVG</BsWfs:ParameterName><BsWfs:ParameterValue>' + v + '</BsWfs:ParameterValue></BsWfs:BsWfsElement></wfs:member>';
        }).join('') + '</wfs:FeatureCollection>';
        return mkResp(xml, 'text/xml');
      }
      if (SC.fmiOktas === undefined) return new Response('<wfs:FeatureCollection/>', { status: 200, headers: { 'Content-Type': 'text/xml' } });
      const t = new OrigDate(FIXED_MS - 10 * 60000).toISOString().slice(0, 19) + 'Z';
      const xml = '<wfs:FeatureCollection><wfs:member><BsWfs:BsWfsElement><BsWfs:Location><gml:Point><gml:pos>69.03905 20.81379 </gml:pos></gml:Point></BsWfs:Location><BsWfs:Time>' + t + '</BsWfs:Time><BsWfs:ParameterName>n_man</BsWfs:ParameterName><BsWfs:ParameterValue>' + SC.fmiOktas + '.0</BsWfs:ParameterValue></BsWfs:BsWfsElement></wfs:member></wfs:FeatureCollection>';
      return mkResp(xml, 'text/xml');
    }
    if (url.includes('geospace_dst_1_hour.json')) {
      if (SC.mhdDst === undefined) return mkResp([]);
      const rows = Array.from({ length: 90 }, (_, k) => ({
        time_tag: new OrigDate(FIXED_MS - 40 * 60000 + k * 60000).toISOString().slice(0, 19),
        dst: SC.mhdDst
      }));
      return mkResp(rows);
    }
    if (url.includes('geomag.usgs.gov/ws/data/')) {
      if (!SC.usgsBayDrop) return mkResp({ times: [], values: [] });
      const times = Array.from({ length: 60 }, (_, k) => new OrigDate(FIXED_MS - (59 - k) * 60000).toISOString());
      const vals = Array.from({ length: 60 }, (_, k) => (k >= 58 ? null : (k < 42 ? 12750 : Math.round(12750 - ((k - 41) / 16) * SC.usgsBayDrop))));
      return mkResp({ times, values: [{ id: 'H', values: vals }] });
    }
    if (url.includes('aurorawatch-api.lancs.ac.uk')) {
      if (!SC.awukNt) return new Response('<site_activity/>', { status: 200, headers: { 'Content-Type': 'text/xml' } });
      const vals = [14, 21, 38, 65, 112, SC.awukNt];
      const xml = '<site_activity>' + vals.map((v, idx) => {
        const dt = new OrigDate(FIXED_MS - ((vals.length - 1 - idx) * 60 + 10) * 60000).toISOString().replace('.000Z', '+0000');
        const stId = v >= 200 ? 'red' : (v >= 100 ? 'amber' : (v >= 50 ? 'yellow' : 'green'));
        return '<activity status_id="' + stId + '"><datetime>' + dt + '</datetime><value>' + v + '</value></activity>';
      }).join('') + '</site_activity>';
      return mkResp(xml, 'text/xml');
    }
    if (url.includes('imag-data.bgs.ac.uk/GIN_V1/GINServices')) {
      if (!SC.interBayDrop) return mkResp('', 'text/plain');
      const hdr = [
        ' Format                 IAGA-2002                                    |',
        ' Data Type              variation                                    |',
        ' Reported               HDZF                                         |',
        'DATE       TIME         DOY     EYRH      EYRD      EYRZ      EYRF   |'
      ];
      for (let k = 0; k < 60; k++) {
        const dt = new OrigDate(FIXED_MS - (59 - k) * 60000);
        const iso = dt.toISOString();
        const hVal = k < 42 ? 20850.00 : (20850.00 - ((k - 41) / 18) * SC.interBayDrop);
        hdr.push(iso.slice(0, 10) + ' ' + iso.slice(11, 23) + ' 329  ' + hVal.toFixed(2).padStart(9) + '  120.00  -54000.00  58000.00');
      }
      return mkResp(hdr.join('\\n'), 'text/plain');
    }
    if (url.includes('api.open-meteo.com/v1/elevation')) {
      const lats = (url.match(/latitude=([^&]+)/) || ['', ''])[1].split(',');
      return mkResp({ elevation: lats.map(() => 120) });
    }
    if (url.includes('api.open-meteo.com/v1/forecast')) {
      const lats = (url.match(/latitude=([^&]+)/) || ['', ''])[1].split(',');
      const arr = lats.map((_, idx) => makeOmPoint(
        baseHourMs,
        (h, ts) => {
          if (SC.etaClosingTrap) {
            if (idx === 0) return 85; // Center overcast
            if (idx === 1) return h === 0 ? 10 : 92; // Corridor 1: clear NOW (10%), CLOSES to 92% on arrival!
            return h === 0 ? 60 : 12; // Corridor 2+: clears to 12% by arrival!
          }
          if (idx > 0 && SC.corridorClear !== undefined) return 100 - SC.corridorClear;
          if (SC.askDaytimeG1) return askCloudAt(ts);
          if (SC.tromsoQuietLaterGood) return tromsoLaterCloudAt(ts);
          if (SC.osloMismatch) {
            const iso = new OrigDate(ts).toISOString();
            if (iso >= '2026-11-26T18:00' && iso < '2026-11-27T06:00') return 100;
            return 0;
          }
          return SC.omCloud ?? SC.metCloud ?? 20;
        },
        SC.tz,
        SC.utcOff ?? 3600,
        SC.tempC ?? -1,
        SC.askDaytimeG1 ? 2 : (SC.tromsoQuietLaterGood ? 72 : (SC.omCloud ?? SC.metCloud ?? 20))
      ));
      return mkResp(arr);
    }
    if (url.includes('geocoding-api.open-meteo.com/v1/search')) {
      return mkResp({
        results: [{
          name: SC.searchResultName || 'Oslo',
          country: SC.searchResultCountry || 'Norway',
          country_code: SC.searchResultCC || 'NO',
          latitude: SC.lat,
          longitude: SC.lon,
          timezone: SC.tz
        }]
      });
    }
    return new Response('', { status: 404 });
  };

  // Optional automated city search trigger once initial boot completes
  let searchTriggered = false;
  async function checkAndEmit() {
    const locTxt = (document.getElementById('locName')?.textContent || '').trim();
    const busy = !window.__AURORA_APP__ || !locTxt || document.body.classList.contains('is-loading') || document.body.classList.contains('is-syncing');
    if (busy) { setTimeout(checkAndEmit, 40); return; }
    if (SC.runSearchQuery && !searchTriggered) {
      searchTriggered = true;
      const inp = document.getElementById('cityInput');
      const form = document.getElementById('cityForm');
      if (inp && form) {
        inp.value = SC.runSearchQuery;
        form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      }
      setTimeout(checkAndEmit, 60);
      return;
    }
    if (SC.runSearchQuery && !document.getElementById('locName')?.textContent?.includes(SC.searchResultName || SC.runSearchQuery)) {
      setTimeout(checkAndEmit, 40);
      return;
    }
    const issues = [];
    const vw = window.innerWidth;
    for (const gSel of ['.cond-foot', '.od-row-sub', '.scrub-bar', '.hdr']) {
      for (const grp of document.querySelectorAll(gSel)) {
        const kids = Array.from(grp.children).filter(c => {
          const r = c.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && getComputedStyle(c).position !== 'absolute';
        });
        for (let i = 0; i < kids.length; i++) {
          const a = kids[i].getBoundingClientRect();
          if (kids[i].scrollWidth > kids[i].clientWidth + 2) {
            const innerSpill = Array.from(kids[i].querySelectorAll('*')).some(ch => ch.getBoundingClientRect().right > a.right + 2);
            if (innerSpill) issues.push('FLEX_SPILLOVER in ' + gSel + ': ' + kids[i].className);
          }
          for (let j = i + 1; j < kids.length; j++) {
            const b = kids[j].getBoundingClientRect();
            const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (ox > 1.5 && oy > 1.5) issues.push('OVERLAP in ' + gSel + ': ' + kids[i].className + ' vs ' + kids[j].className);
          }
        }
      }
    }
    if (document.documentElement.scrollWidth > vw + 1) issues.push('H_OVERFLOW:' + document.documentElement.scrollWidth);
    const roadEl = document.getElementById('roadLinks');
    const roadVisible = roadEl && getComputedStyle(roadEl).display !== 'none';
    const waveSvgHtml = document.getElementById('skyWaveChart')?.innerHTML || '';
    const homeBestText = document.getElementById('homeBest')?.textContent?.trim() || '';
    let hourDetailTrend = '';
    if (typeof window.__AURORA_APP__?.selectForecastHour === 'function') {
      window.__AURORA_APP__.selectForecastHour(6);
      hourDetailTrend = document.getElementById('hourDetail')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      const sb = document.querySelector('.scrub-bar');
      if (sb) {
        const kids = Array.from(sb.children).filter(c => c.getBoundingClientRect().width > 0);
        for (let i = 0; i < kids.length; i++) {
          const a = kids[i].getBoundingClientRect();
          for (let j = i + 1; j < kids.length; j++) {
            const b = kids[j].getBoundingClientRect();
            if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1.5) {
              issues.push('OVERLAP in .scrub-bar(trend): ' + kids[i].className + ' vs ' + kids[j].className);
            }
          }
        }
      }
      if (document.documentElement.scrollWidth > vw + 1) issues.push('H_OVERFLOW_TREND:' + document.documentElement.scrollWidth);
    }
    window.scrollTo(0, 95);
    window.dispatchEvent(new Event('scroll'));
    const stgEl = document.querySelector('.sky-stage');
    if (stgEl && parseFloat(getComputedStyle(stgEl).opacity) < 0.99) {
      issues.push('HERO_GHOST_FADE_ON_SCROLL: opacity=' + getComputedStyle(stgEl).opacity);
    }
    window.scrollTo(0, 0);

    // Universal Real-DOM Invariant 1: Zero orphan / empty visible banners in #bannerSlot
    const bannerSlot = document.getElementById('bannerSlot');
    if (bannerSlot) {
      for (const ch of Array.from(bannerSlot.children)) {
        const cs = getComputedStyle(ch);
        const r = ch.getBoundingClientRect();
        if (cs.display !== 'none' && r.height > 1) {
          const txt = (ch.textContent || '').replace(/\\s+/g, ' ').trim();
          if (!txt || txt.length < 3) issues.push('DOM_ORPHAN_BANNER: empty visible banner #' + ch.id);
          if (ch.id === 'gpsSuggestBanner') {
            const gTxt = document.getElementById('gpsSuggestTxt')?.textContent?.trim() || '';
            if (!gTxt) issues.push('DOM_ORPHAN_BANNER: #gpsSuggestBanner visible without #gpsSuggestTxt');
          }
        }
      }
    }

    // Universal Real-DOM Invariant 2: Cross-card clear-sky truth & copy hygiene in #v-home
    const vHomeTxt = (document.getElementById('v-home')?.innerText || '').trim();
    const fSkyNum = parseInt(document.getElementById('fSkyVal')?.textContent || '', 10);
    const vTitleTxt = document.getElementById('vTitle')?.textContent?.trim() || '';
    if (Number.isFinite(fSkyNum) && fSkyNum >= 70 && /有望見晴|有望放晴|clearer skies/i.test(vTitleTxt)) {
      issues.push('DOM_CROSS_CARD_SKY_CONTRADICTION: fSkyVal=' + fSkyNum + '% but vTitle="' + vTitleTxt + '"');
    }
    if (/\\bNaN\\b|\\bundefined\\b|\\[object |分鐘 後|小時 後/.test(vHomeTxt)) {
      issues.push('DOM_TOKEN_LEAK in #v-home');
    }
    const zhLeakM = SC.lang === 'zh' ? vHomeTxt.match(/數據|信息|屏幕|貼士|分佈|(?<!維)持平|天頂|後晚/) : null;
    if (zhLeakM) {
      issues.push('DOM_ZH_LINT_LEAK in #v-home: "' + zhLeakM[0] + '"');
    }
    const vHomeClean = vHomeTxt.replace(/繁體中文|日本語|한국어|简体中文/g, '');
    if (SC.lang === 'en' && /[\\u3040-\\u30ff\\u3400-\\u9fff\\uac00-\\ud7af]/.test(vHomeClean)) {
      issues.push('DOM_EN_CJK_LEAK in #v-home');
    }
    if (SC.lang === 'ja' && /[\\uac00-\\ud7af\\u1100-\\u11ff\\u3130-\\u318f]/.test(vHomeClean)) {
      issues.push('DOM_JA_HANGUL_LEAK in #v-home');
    }
    if (SC.lang === 'ko' && /[\\u3040-\\u30ff\\u3400-\\u9fff]/.test(vHomeClean)) {
      issues.push('DOM_KO_CJK_LEAK in #v-home');
    }
    if (SC.lang === 'zh-Hans' && /資訊|機率|螢幕|預設|紐西蘭|荷巴特|「|」|快取|設定|觀測|極光|預報|雲量/.test(vHomeClean)) {
      issues.push('DOM_ZH_HANS_TW_LEAK in #v-home');
    }
    if ((SC.lang === 'en' || SC.lang === 'ja' || SC.lang === 'ko') && vHomeClean.includes('—')) {
      issues.push('DOM_EM_DASH_LEAK in #v-home (' + SC.lang + ')');
    }
    if (document.documentElement.scrollWidth > window.innerWidth + 2) {
      issues.push('DOM_HORIZONTAL_OVERFLOW: scrollW=' + document.documentElement.scrollWidth + ' > innerW=' + window.innerWidth);
    }

    // Universal Real-DOM Invariant 4: Quiet-Aurora Drive Gate (Hero must NEVER tell users to drive when bottleneck is Low Activity)
    const tsBadgeTxt = document.getElementById('tsLiveBadge')?.textContent?.trim() || '';
    const fAurValTxt = document.getElementById('fAurVal')?.textContent?.trim() || '';
    const actBtnEl = document.getElementById('vActionBtn');
    const vActionBtnVisible = Boolean(actBtnEl && getComputedStyle(actBtnEl).display !== 'none');
    if (/極光偏弱|Low activity/i.test(tsBadgeTxt) && /偏弱|Quiet/i.test(fAurValTxt)) {
      if (/周邊有晴空可轉移|drive to clear|clearer skies nearby/i.test(vTitleTxt) || vActionBtnVisible) {
        issues.push('DOM_QUIET_DRIVE_CONTRADICTION: badge="' + tsBadgeTxt + '" aur="' + fAurValTxt + '" but vTitle="' + vTitleTxt + '" btnVis=' + vActionBtnVisible);
      }
    }

    // Universal Real-DOM Invariant 5: Severe Storm Banner vs Quiet Aurora Pillar Contradiction Guard
    const stormBannerEl = document.getElementById('stormBanner');
    const stormBannerVisible = Boolean(stormBannerEl && getComputedStyle(stormBannerEl).display !== 'none');
    const stormBannerText = stormBannerVisible ? (stormBannerEl.textContent || '').replace(/\\s+/g, ' ').trim() : '';
    const bodyMood = document.body.dataset.mood || '';
    if (stormBannerVisible && /偏弱|Quiet/i.test(fAurValTxt)) {
      if (/地磁暴.*進行中|geomagnetic storm.*now/i.test(stormBannerText)) {
        issues.push('DOM_STORM_VS_QUIET_KP_CONTRADICTION: banner="' + stormBannerText + '" vs aur="' + fAurValTxt + '"');
      }
      if (/衝擊抵達|Solar storm arrived/i.test(stormBannerText) && !/Kp 仍低|Kp still low/i.test(stormBannerText)) {
        issues.push('DOM_SHOCK_VS_QUIET_KP_CONTRADICTION: banner="' + stormBannerText + '" vs aur="' + fAurValTxt + '"');
      }
    }

    // Universal Real-DOM Invariant 3: Interactive click on Hero storm / severe banner / urban-glare tags opens visible Trust Sheet cards
    let stormClickOk = null;
    let tsStormNoteText = '';
    let tsStormLinkHref = '';
    const stormBtn = document.querySelector('#heroTags [data-open-trust="storm"]')
      || (stormBannerVisible ? (document.getElementById('fcConfBtn') || document.getElementById('trustBtn')) : null);
    if (stormBtn && getComputedStyle(stormBtn).display !== 'none') {
      stormBtn.click();
      const sheet = document.getElementById('trustSheet');
      const sn = document.getElementById('tsStormNote');
      const snOpen = Boolean(sheet && sheet.classList.contains('open'));
      const snVis = Boolean(sn && getComputedStyle(sn).display !== 'none' && sn.getBoundingClientRect().height > 10);
      tsStormNoteText = (sn?.textContent || '').replace(/\\s+/g, ' ').trim();
      const snLink = sn?.querySelector('a[href*="alerts-watches-and-warnings"]');
      tsStormLinkHref = snLink?.getAttribute('href') || '';
      const snRel = snLink?.getAttribute('rel') || '';
      stormClickOk = Boolean(snOpen && snVis && tsStormNoteText.length > 15 && tsStormLinkHref && snRel.includes('noopener') && snRel.includes('noreferrer'));
      if (!stormClickOk) {
        issues.push('DOM_STORM_CLICK_EMPTY: open=' + snOpen + ' vis=' + snVis + ' txt="' + tsStormNoteText.slice(0, 60) + '" href="' + tsStormLinkHref + '"');
      }
      if (typeof window.__AURORA_APP__?.closeTrustSheet === 'function') {
        window.__AURORA_APP__.closeTrustSheet();
      }
    }

    let lightClickOk = null;
    let tsLightNoteText = (document.getElementById('tsLightNote')?.textContent || '').replace(/\\s+/g, ' ').trim();
    const lightBtn = document.querySelector('#heroTags [data-open-trust="light"]');
    if (lightBtn && getComputedStyle(lightBtn).display !== 'none') {
      lightBtn.click();
      const sheet = document.getElementById('trustSheet');
      const ln = document.getElementById('tsLightNote');
      const lnOpen = Boolean(sheet && sheet.classList.contains('open'));
      const lnVis = Boolean(ln && getComputedStyle(ln).display !== 'none' && ln.getBoundingClientRect().height > 10);
      tsLightNoteText = (ln?.textContent || '').replace(/\\s+/g, ' ').trim();
      lightClickOk = Boolean(lnOpen && lnVis && tsLightNoteText.length > 15 && !/Bortle|SQM/i.test(tsLightNoteText));
      if (!lightClickOk) {
        issues.push('DOM_LIGHT_CLICK_INVALID: open=' + lnOpen + ' vis=' + lnVis + ' txt="' + tsLightNoteText.slice(0, 60) + '"');
      }
      if (typeof window.__AURORA_APP__?.closeTrustSheet === 'function') {
        window.__AURORA_APP__.closeTrustSheet();
      }
    }

    if (!SC.checkDesktopLayout && !SC.checkOfflineFjord) {
      const tb = document.getElementById('trustBtn');
      const ts = document.getElementById('trustSheet');
      const sb = ts?.querySelector('.sheet-body');
      const sp = ts?.querySelector('.sheet-panel');
      if (tb && ts && sb && sp && getComputedStyle(tb).display !== 'none') {
        tb.click();
        void sb.offsetHeight;
        const overflowPx = sb.scrollWidth - sb.clientWidth;
        const spRect = sp.getBoundingClientRect();
        const qaBtns = Array.from(ts.querySelectorAll('.sheet-quick-actions .qa-btn'));
        const qaHost = document.querySelector('#trustSheet .sheet-quick-actions');
        const qaVisible = Boolean(qaHost && getComputedStyle(qaHost).display !== 'none');
        const badQa = qaVisible ? qaBtns.filter(b => {
          const r = b.getBoundingClientRect();
          return r.width <= 0 || r.left < spRect.left - 1 || r.right > spRect.right + 1;
        }) : [];
        const qaTxt = qaBtns.map(b => (b.textContent || '').trim()).join(' | ');
        const statTxt = (document.getElementById('tsStatGrid')?.textContent || '').trim();
        const verifTxt = (document.getElementById('tsVerifCard')?.textContent || '').trim();
        if (overflowPx > 1) issues.push('TRUST_SHEET_HOVERFLOW: scrollW=' + sb.scrollWidth + ' clientW=' + sb.clientWidth);
        if (badQa.length) issues.push('TRUST_SHEET_QA_CLIP: ' + badQa.map(b => b.id + '=' + Math.round(b.getBoundingClientRect().right) + '>' + Math.round(spRect.right)).join(','));
        if (/\\bPNG\\b/i.test(qaTxt)) issues.push('TRUST_SHEET_PNG_JARGON: ' + qaTxt);
        if (/\\b(NWP|ENS|MHD|Hp30|AUC)\\b/.test(statTxt + ' ' + verifTxt)) issues.push('TRUST_SHEET_JARGON: ' + (statTxt + ' ' + verifTxt).slice(0, 120));
        document.getElementById('trustCloseBtn')?.click();
      }
    }

    let skyCamSwitchCheck = null;
    if (SC.checkSkyCamSwitch) {
      const irfBtn = document.getElementById('camBtnIrf');
      const wrap = document.getElementById('skyCamWrap');
      const img = document.getElementById('skyCamImg');
      const loaderTxt = document.getElementById('skyCamLoaderTxt');
      if (irfBtn && wrap && img) {
        irfBtn.click();
        const loadingOn = wrap.classList.contains('is-loading');
        const imgOpacity = getComputedStyle(img).opacity;
        const txt = (loaderTxt?.textContent || '').trim();
        img.dispatchEvent(new Event('load'));
        const loadingOff = !wrap.classList.contains('is-loading');
        const loadedOpacity = getComputedStyle(img).opacity;
        skyCamSwitchCheck = { loadingOn, imgOpacity, txt, loadingOff, loadedOpacity };
      }
    }

    let standbyHudCheck = null;
    if (SC.checkStandbyHud) {
      const hud = document.getElementById('standbyHud');
      const alertBtn = document.getElementById('alertBtn');
      if (hud && alertBtn) {
        alertBtn.click();
        await new Promise(r => setTimeout(r, 30));
        const opened = getComputedStyle(hud).display !== 'none';
        const bg = getComputedStyle(hud).backgroundColor;
        const bzTxt = (document.getElementById('sbValBz')?.textContent || '').trim();
        const magTxt = (document.getElementById('sbValMag')?.textContent || '').trim();
        const magLbl = (document.getElementById('sbLblMag')?.textContent || '').trim();
        document.getElementById('sbSensSensitive')?.click();
        document.getElementById('sbDimBtn')?.click();
        const sensOn = document.getElementById('sbSensSensitive')?.classList.contains('on') || false;
        const dimOn = hud.classList.contains('is-dim');
        document.getElementById('sbMinBtn')?.click();
        const minimized = getComputedStyle(hud).display === 'none';
        const monTxt = (document.getElementById('monitorBar')?.textContent || '').trim();
        document.getElementById('sbStopBtn')?.click();
        standbyHudCheck = { opened, bg, bzTxt, magTxt, magLbl, sensOn, dimOn, minimized, monTxt };
      }
    }

    const nextPaint = () => { void document.body.offsetHeight; return new Promise(r => setTimeout(r, 12)); };
    let offlineFjordCheck = null;
    if (SC.checkOfflineFjord) {
      try { Object.defineProperty(navigator, 'onLine', { value: false, configurable: true }); } catch {}
      window.dispatchEvent(new Event('offline'));
      document.getElementById('navSat')?.click();
      await nextPaint();
      const box = document.getElementById('windyOfflineBox');
      const boxTxt = (box?.textContent || '').trim();
      const wfDisp = document.getElementById('windyFrame') ? getComputedStyle(document.getElementById('windyFrame')).display : '';
      offlineFjordCheck = { hasOfflineBox: Boolean(box && boxTxt.length > 10), wfHidden: wfDisp === 'none', boxTxt };
      document.getElementById('navHome')?.click();
      await nextPaint();
    }

    let desktopCheck = null;
    if (SC.checkDesktopLayout) {
      const vwCur = window.innerWidth;
      const vhCur = window.innerHeight;
      const railEl = document.getElementById('desktopRail');
      const railRect = railEl?.getBoundingClientRect();
      const railVisible = Boolean(railEl && getComputedStyle(railEl).display !== 'none' && railRect.width >= 235);
      const railZ = railEl ? parseInt(getComputedStyle(railEl).zIndex || '0', 10) : 0;
      const railCityCount = document.querySelectorAll('#railCities .rail-city').length;
      const railActiveCity = (document.querySelector('#railCities .rail-city.on .rail-city-name')?.textContent || '').trim();
      const railBg = railEl ? getComputedStyle(railEl).backgroundColor : '';
      const railOnEl = document.querySelector('#desktopRail .rail-nav-btn.on');
      const railOnBg = railOnEl ? getComputedStyle(railOnEl).backgroundColor : '';
      const navEl = document.querySelector('.bottom-nav');
      const navDisp = navEl ? getComputedStyle(navEl).display : '';
      const navRect = navEl?.getBoundingClientRect();
      const navBtnDir = document.querySelector('.nav-btn') ? getComputedStyle(document.querySelector('.nav-btn')).flexDirection : '';
      const locRect = document.querySelector('.hdr-loc-btn')?.getBoundingClientRect();
      const toolsEl = document.querySelector('.hdr-tools');
      const toolsHidden = toolsEl ? getComputedStyle(toolsEl).display === 'none' : false;
      const deskActRect = document.querySelector('.hdr-desk-actions')?.getBoundingClientRect();
      const rightHdrLeft = Math.round((railVisible ? deskActRect?.left : toolsEl?.getBoundingClientRect().left) || 0);
      const baseZ = railVisible ? railZ : parseInt(getComputedStyle(navEl).zIndex || '0', 10);
      const pillLabels = (railVisible
        ? ['hdrShareCardTxt', 'hdrShareLinkTxt']
        : []
      ).map(id => {
        const el = document.getElementById(id);
        return { id, text: (el?.textContent || '').trim(), width: Math.round(el?.getBoundingClientRect().width || 0) };
      });
      const firstIcoR = document.querySelector('.hdr-tools .icon-btn')?.getBoundingClientRect();
      const seIconCircular = Boolean(firstIcoR && Math.abs(firstIcoR.width - firstIcoR.height) <= 1.5);
      const topNavNoClash = railVisible
        ? true
        : Boolean(navRect && locRect && locRect.right < navRect.left - 4 && navRect.right < rightHdrLeft - 4);
      const stageRect = document.querySelector('.sky-stage')?.getBoundingClientRect();
      const bodyRect = document.querySelector('.sky-body')?.getBoundingClientRect();
      const heroPanoramic = Boolean(stageRect && bodyRect && stageRect.right < bodyRect.left + 2 && Math.abs(stageRect.width - bodyRect.width) < 3);
      const waveRect = document.getElementById('waveCard')?.getBoundingClientRect();
      const outRect = document.getElementById('outlookCard')?.getBoundingClientRect();
      const swRect = document.getElementById('solarWindCard')?.getBoundingClientRect();
      const desktopBentoFlush = Boolean(
        waveRect && outRect && swRect &&
        waveRect.right < outRect.left + 2 &&
        Math.abs(waveRect.width - outRect.width) < 3 &&
        Math.abs(waveRect.bottom - swRect.bottom) < 5
      );
      const ipadBentoFlush = Boolean(outRect && swRect && outRect.right < swRect.left + 2 && Math.abs(outRect.height - swRect.height) < 5);

      // Click Tab 2 (找晴空) via sidebar on desktop or segmented top bar on tablet/phone
      (railVisible ? document.getElementById('railNavDir') : document.getElementById('navDir'))?.click();
      await nextPaint();
      const dirRadarRect = document.querySelector('#v-dir .radar-wrap')?.getBoundingClientRect();
      const dirListRect = document.getElementById('compassBox')?.getBoundingClientRect();
      const tab2TwoCol = Boolean(dirRadarRect && dirListRect && dirRadarRect.right < dirListRect.left + 2);
      const tab2Overflow = document.documentElement.scrollWidth > vwCur + 1;

      // Click Tab 3 (觀測地圖) -> verify Desktop sticky above-the-fold Windy wall & .no-skycam equal-height wall
      (railVisible ? document.getElementById('railNavSat') : document.getElementById('navSat'))?.click();
      await nextPaint();
      const satEl = document.getElementById('v-sat');
      const hasCamClass = Boolean(satEl?.classList.contains('has-skycam'));
      const noCamClass = Boolean(satEl?.classList.contains('no-skycam'));
      const camRect = document.getElementById('skyCamCard')?.getBoundingClientRect();
      const ovRect = document.getElementById('ovationCard')?.getBoundingClientRect();
      const windyCardRect = document.getElementById('windyCard')?.getBoundingClientRect();
      const tab3WallOk = hasCamClass
        ? (railVisible
            ? Boolean(camRect && windyCardRect && camRect.width > 0 && camRect.right < windyCardRect.left + 2 && Math.abs(camRect.top - windyCardRect.top) < 4 && windyCardRect.bottom <= vhCur + 6)
            : Boolean(camRect && ovRect && windyCardRect && camRect.width > 0 && camRect.right < windyCardRect.left + 2 && Math.abs(windyCardRect.bottom - ovRect.bottom) < 6))
        : Boolean(noCamClass && ovRect && windyCardRect && windyCardRect.right < ovRect.left + 2 && Math.abs(windyCardRect.bottom - ovRect.bottom) < 6);
      const tab3Overflow = document.documentElement.scrollWidth > vwCur + 1;

      // Switch back to Tab 1
      (railVisible ? document.getElementById('railNavHome') : document.getElementById('navHome'))?.click();
      await nextPaint();

      // Click City Picker Modal -> verify centered modal stacked ABOVE rail/nav + native inert lock
      document.getElementById('pickBtn')?.click();
      await nextPaint();
      const citySheet = document.getElementById('picker');
      const cityPanel = citySheet?.querySelector('.sheet-panel')?.getBoundingClientRect();
      const cityZ = citySheet ? parseInt(getComputedStyle(citySheet).zIndex || '0', 10) : 0;
      const inertOnModal = Boolean(document.getElementById('appWrap')?.inert === true);
      const cityModalOk = Boolean(
        citySheet?.classList.contains('open') && cityZ > baseZ &&
        cityPanel && cityPanel.left > 14 && cityPanel.right < vwCur - 14 && cityPanel.top >= 8 && cityPanel.bottom <= vhCur - 8
      );
      document.getElementById('pickerCloseBtn')?.click();
      await nextPaint();
      const inertReleased = Boolean(document.getElementById('appWrap')?.inert === false);

      // Click Trust / Settings Modal via sidebar on desktop or header on tablet
      (railVisible ? document.getElementById('railTrustBtn') : document.getElementById('trustBtn'))?.click();
      await nextPaint();
      const trustSheet = document.getElementById('trustSheet');
      const trustPanel = trustSheet?.querySelector('.sheet-panel')?.getBoundingClientRect();
      const trustZ = trustSheet ? parseInt(getComputedStyle(trustSheet).zIndex || '0', 10) : 0;
      const qaEl = trustSheet?.querySelector('.sheet-quick-actions');
      const trustExplainDedupOk = railVisible ? (getComputedStyle(qaEl).display === 'none') : true;
      const trustModalOk = Boolean(
        trustSheet?.classList.contains('open') && trustZ > baseZ && trustExplainDedupOk &&
        trustPanel && trustPanel.left > 14 && trustPanel.right < vwCur - 14 && trustPanel.top >= 8 && trustPanel.bottom <= vhCur - 8
      );
      document.getElementById('trustCloseBtn')?.click();
      await nextPaint();

      // Open Standby HUD -> verify true OLED #000000, 4-col row, #railStandbyBtn active sync, >=44px non-overlapping hit targets
      (railVisible ? document.getElementById('railStandbyBtn') : document.getElementById('alertBtn'))?.click();
      await nextPaint();
      const hud = document.getElementById('standbyHud');
      const hudZ = hud ? parseInt(getComputedStyle(hud).zIndex || '0', 10) : 0;
      const hudBg = hud ? getComputedStyle(hud).backgroundColor : '';
      const tiles = Array.from(document.querySelectorAll('#standbyHud .sb-tile')).map(t => t.getBoundingClientRect());
      const hudFourCol = tiles.length === 4 && Math.abs(tiles[0].top - tiles[3].top) < 4 && tiles[0].right < tiles[1].left + 2;
      const hudScrollOverflow = hud ? (hud.scrollHeight - hud.clientHeight) : 999;
      const railStandbyActive = Boolean(
        document.getElementById('railStandbyBtn')?.classList.contains('alert-on') &&
        document.getElementById('railStandbyBtn')?.getAttribute('aria-pressed') === 'true'
      );
      const hudBtns = Array.from(document.querySelectorAll('#standbyHud .sb-tool-btn, #standbyHud .sb-sens-btn, #standbyHud .sb-act-btn'));
      const hudHitTargetsOk = hudBtns.every(b => {
        const h = b.getBoundingClientRect().height;
        const afterH = parseFloat(getComputedStyle(b, '::after').height) || 0;
        return Math.max(h, afterH) >= 43.5;
      });
      const sensR = document.getElementById('sbSensStrong')?.getBoundingClientRect();
      const stopR = document.getElementById('sbStopBtn')?.getBoundingClientRect();
      const hudNoOverlapStop = Boolean(!sensR || !stopR || (stopR.top - sensR.bottom) >= 7);
      document.getElementById('sbStopBtn')?.click();
      await nextPaint();

      desktopCheck = {
        vw: vwCur, vh: vhCur,
        railVisible, railCityCount, railActiveCity, railStandbyActive, railBg, railOnBg,
        navDisp, navTop: Math.round(navRect?.top || 0), navHeight: Math.round(navRect?.height || 0), navHorizontal: navBtnDir === 'row',
        topNavNoClash, toolsHidden, seIconCircular,
        locRight: Math.round(locRect?.right || 0),
        toolsLeft: rightHdrLeft,
        pillLabels,
        heroPanoramic, desktopBentoFlush, ipadBentoFlush,
        tab2TwoCol, tab2Overflow, tab3WallOk, tab3Overflow, hasCamClass, noCamClass,
        cityModalOk, trustModalOk, inertOk: inertOnModal && inertReleased,
        hudOk: Boolean(hudZ > baseZ && hudBg === 'rgb(0, 0, 0)'),
        hudFourCol, hudScrollOverflow, hudHitTargetsOk, hudNoOverlapStop, hudBg,
        redModeOn: document.body.classList.contains('red-mode')
      };
    }

    const out = {
      locName: document.getElementById('locName')?.textContent?.trim() || '',
      ringGrade: document.getElementById('ringGrade')?.textContent?.trim() || '',
      vHeadline: document.getElementById('vHeadline')?.textContent?.trim() || '',
      dualTrackVisible: document.getElementById('dualTrack')?.style.display !== 'none',
      dtEyeVal: document.getElementById('dtEyeVal')?.textContent?.trim() || '',
      dtCamVal: document.getElementById('dtCamVal')?.textContent?.trim() || '',
      vTitle: vTitleTxt,
      vActionBtnVisible,
      tsLiveBadge: tsBadgeTxt,
      fSkyVal: document.getElementById('fSkyVal')?.textContent?.trim() || '',
      fAurSub: document.getElementById('fAurSub')?.textContent?.trim() || '',
      fDarkSub: document.getElementById('fDarkSub')?.textContent?.trim() || '',
      heroTagsText: document.getElementById('heroTags')?.textContent?.replace(/\\s+/g, ' ').trim() || '',
      stormBannerVisible,
      stormBannerText,
      bodyMood,
      citySwitchBannerPurged: (() => {
        if (!SC.checkCitySwitchPurge) return null;
        const chip = document.querySelector('#presetChips .chip[data-lat="69.9689"]') || document.querySelector('#presetChips .chip');
        if (!chip) return null;
        chip.click();
        const afterDisp = getComputedStyle(document.getElementById('stormBanner')).display;
        return afterDisp === 'none';
      })(),
      docLang: document.documentElement.lang,
      hotLangSwitch: await (async () => {
        if (!SC.checkHotLangSwitch) return null;
        const preloadedUnused = performance.getEntriesByType('resource')
          .map(e => e.name)
          .filter(n => /locale-(ja|ko|zh-hans)\.js/.test(n));
        const expectBcp = { ja: 'ja', ko: 'ko', 'zh-Hans': 'zh-Hans', en: 'en', zh: 'zh-Hant' };
        const steps = ['ja', 'ko', 'zh-Hans', 'en', 'zh'];
        const results = [];
        const langBtn = document.getElementById('langBtn');
        const trustBtn = document.getElementById('trustBtn');
        trustBtn?.click();
        for (const code of steps) {
          langBtn?.click();
          const bar = document.getElementById('langPickerBar');
          const barWasOpen = Boolean(bar && !bar.hidden);
          const opt = document.querySelector('#langPickerBar [data-lang-opt="' + code + '"]');
          opt?.click();
          for (let t = 0; t < 60 && document.documentElement.lang !== expectBcp[code]; t++) {
            await new Promise(r => setTimeout(r, 15));
          }
          const curLang = document.documentElement.lang;
          const navHome = document.getElementById('navHome')?.textContent?.trim() || '';
          const langLbl = document.getElementById('langLblTxt')?.textContent?.trim() || '';
          const langVal = document.getElementById('langValTxt')?.textContent?.trim() || '';
          const barClosed = Boolean(bar && bar.hidden);
          results.push({ code, curLang, navHome, langLbl, langVal, barWasOpen, barClosed, preloadedUnusedCount: preloadedUnused.length });
        }
        return results;
      })(),
      railLangMenuCheck: (() => {
        if (!SC.checkRailLangMenu) return null;
        const btn = document.getElementById('railLangBtn');
        const menu = document.getElementById('railLangMenu');
        if (!btn || !menu) return { ok: false, reason: 'missing' };
        btn.click();
        const openDisp = getComputedStyle(menu).display;
        const optCount = menu.querySelectorAll('[data-lang-opt]').length;
        const isHiddenAfterClick = menu.hidden;
        btn.click();
        return { ok: !isHiddenAfterClick && openDisp !== 'none' && optCount === 5 && menu.hidden, openDisp, optCount };
      })(),
      mobileLangPickerRedCheck: (() => {
        if (!SC.checkMobileLangPicker) return null;
        document.getElementById('trustBtn')?.click();
        document.getElementById('langBtn')?.click();
        const bar = document.getElementById('langPickerBar');
        const optCount = bar?.querySelectorAll('[data-lang-opt]').length || 0;
        const openDisp = bar ? getComputedStyle(bar).display : 'none';
        const pill = bar?.querySelector('[data-lang-opt="zh-Hans"]');
        const pillColor = pill ? getComputedStyle(pill).color : '';
        const langLbl = document.getElementById('langLblTxt')?.textContent?.trim() || '';
        const unitLbl = document.getElementById('unitLblTxt')?.textContent?.trim() || '';
        const segOpts = document.querySelectorAll('#unitBtn .ts-seg-opt').length;
        const prefsH = Math.round(document.querySelector('.ts-prefs')?.getBoundingClientRect().height || 0);
        const barH = Math.round(bar?.getBoundingClientRect().height || 0);
        const unitH = Math.round(document.getElementById('unitBtn')?.getBoundingClientRect().height || 0);
        return {
          ok: Boolean(bar && !bar.hidden && optCount === 5 && openDisp !== 'none' && langLbl === '语言' && unitLbl === '温度单位' && segOpts === 2 && prefsH >= 280 && barH >= 200 && unitH >= 28),
          optCount, openDisp, pillColor, langLbl, unitLbl, segOpts, prefsH, barH, unitH
        };
      })(),
      stormClickOk,
      tsStormNoteText,
      tsStormLinkHref,
      lightClickOk,
      tsLightNoteText,
      fcConfBtn: document.getElementById('fcConfBtn')?.textContent?.trim() || '',
      pMet: document.getElementById('pMet')?.textContent?.trim() || '',
      pMetHref: document.getElementById('pMet')?.getAttribute('href') || '',
      tsStatText: document.getElementById('tsStatGrid')?.textContent?.trim() || '',
      tsProHtml: document.getElementById('tsProBody')?.innerHTML || '',
      tsConfRow: document.getElementById('tsConfRow')?.textContent?.trim() || '',
      tsMetarNote: document.getElementById('tsMetarNote')?.textContent?.trim() || '',
      tsValSky: document.getElementById('tsValSky')?.textContent?.trim() || '',
      tsValAur: document.getElementById('tsValAur')?.textContent?.trim() || '',
      tsValDark: document.getElementById('tsValDark')?.textContent?.trim() || '',
      tsValOut: document.getElementById('tsValOut')?.textContent?.trim() || '',
      tsDiagTxt: document.getElementById('tsDiagTxt')?.textContent?.trim() || '',
      vActionBtn: document.getElementById('vActionBtn')?.textContent?.trim() || '',
      bzBadge: document.getElementById('bzBadge')?.textContent?.trim() || '',
      energyBanner: document.getElementById('energyBanner')?.textContent?.trim() || '',
      navSat: document.getElementById('navSat')?.textContent?.trim() || '',
      skyCamEnabled: document.getElementById('skyCamCard')?.style.display !== 'none',
      skyCamNote: document.getElementById('skyCamNote')?.textContent?.trim() || '',
      skyCamSwitchCheck,
      standbyHudCheck,
      offlineFjordCheck,
      desktopCheck,
      compassSummaryText: document.getElementById('compassSummary')?.textContent?.trim() || '',
      compassHtml: document.getElementById('compassBox')?.innerHTML || '',
      outlookText: document.getElementById('outlookGrid')?.textContent?.replace(/\\s+/g, ' ').trim() || '',
      waveSvgHtml,
      homeBestText,
      hourDetailTrend,
      roadVisible,
      roadText: roadVisible ? (roadEl.textContent || '').trim() : '',
      bodyText: document.body.innerText || '',
      issues
    };
    try {
      window.parent.__E2E_RESULTS__ = window.parent.__E2E_RESULTS__ || {};
      window.parent.__E2E_RESULTS__[SC.id] = out;
    } catch {}
  }
  document.addEventListener('DOMContentLoaded', () => setTimeout(() => {
    checkAndEmit().catch(e => {
      try { window.parent.__E2E_ERRORS__.push(SC.id + ': ' + (e?.stack || e)); } catch {}
    });
  }, 60));
})();
</script>`;
}

const SCENARIOS = [
  {
    id: 'tromso-radar-rollover',
    label: 'Tromsø 19px: 5m radar snow squall + 22m 0Z Kp rollover + local obs + Live/Trend 24h + units + skyCam loader',
    query: '?lat=69.6492&lon=18.9553',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 19, lang: 'zh',
    nowMs: Date.UTC(2026, 10, 25, 18, 22, 0),
    kp1mZeroRollover: true, metCloud: 22, omCloud: 72,
    metarRaw: 'ENTC 251820Z 20006KT 9999 BKN025 00/M02 Q1024',
    radarPrecip: 0.8,
    checkSkyCamSwitch: true,
    verify(r) {
      const errs = [];
      if (r.locName !== '挪威 · Tromsø') errs.push(`Expected 挪威 · Tromsø, got "${r.locName}"`);
      if (!r.vHeadline || !r.dualTrackVisible || !r.dtEyeVal || !r.dtCamVal) {
        errs.push(`Expected Hero headline & visible dual-track cards, got hl="${r.vHeadline}" eye="${r.dtEyeVal}" cam="${r.dtCamVal}"`);
      }
      if (!r.skyCamNote.includes('長曝光')) errs.push(`Expected Sky Cam long-exposure note, got "${r.skyCamNote}"`);
      if (!r.fAurSub.includes('Kp 1.0')) errs.push(`Expected Kp 1.0 (not 0.0 during UT rollover), got "${r.fAurSub}"`);
      if (r.bodyText.includes('機場')) errs.push('Found forbidden cryptic word 機場 in real DOM');
      if (r.vActionBtn.includes('與實拍')) errs.push(`Hero dir CTA must NOT claim 與實拍, got "${r.vActionBtn}"`);
      if (r.navSat !== '觀測地圖') errs.push(`Tab 3 navSat must stay permanently unified as 觀測地圖, got "${r.navSat}"`);
      if (!r.skyCamEnabled) errs.push('Tromsø (inside Nordic cam range) must keep skyCamCard enabled');
      if (!r.skyCamSwitchCheck?.loadingOn || r.skyCamSwitchCheck.imgOpacity !== '0' || !r.skyCamSwitchCheck.txt.includes('Kiruna') || !r.skyCamSwitchCheck.loadingOff) {
        errs.push(`Sky cam switch loader check failed: ${JSON.stringify(r.skyCamSwitchCheck)}`);
      }
      if (!r.tsValSky.endsWith('%') || !r.tsValAur.endsWith('/100') || !r.tsValDark.endsWith('%') || !r.tsValOut.endsWith('/99')) {
        errs.push(`Trust Sheet formula cells must carry explicit units (%, /100, %, /99), got sky="${r.tsValSky}" aur="${r.tsValAur}" dark="${r.tsValDark}" out="${r.tsValOut}"`);
      }
      if (!r.tsDiagTxt.includes('/100') || r.tsDiagTxt.includes('主要瓶頸') || r.tsDiagTxt.includes('）。（')) {
        errs.push(`Trust Sheet diagnostic prose must be natural & show /100 aurora scale without jargon or ）。（, got "${r.tsDiagTxt}"`);
      }
      if (!r.fcConfBtn.includes('已參照當地實測')) errs.push(`Expected 已參照當地實測 badge, got "${r.fcConfBtn}"`);
      if (!r.fDarkSub.includes('滿月')) errs.push(`Expected 滿月 in Darkness sub-label, got "${r.fDarkSub}"`);
      if (!r.tsConfRow.includes('Radar 5m')) errs.push(`Expected Radar 5m in Trust Sheet telemetry, got "${r.tsConfRow}"`);
      if (!r.waveSvgHtml.includes('data-role="horizon-split"') || !r.waveSvgHtml.includes('>即時<') || !r.waveSvgHtml.includes('>趨勢<')) {
        errs.push('Expected 24h skyWaveChart to render Live/Trend split (即時 / 趨勢)');
      }
      if (!r.hourDetailTrend.includes('雲況變數大') || !r.hourDetailTrend.includes('晴空約 44%') || /\d+–\d+/.test(r.hourDetailTrend)) {
        errs.push(`Expected +6h Trend scrub-bar to show single estimate 晴空約 44% + 雲況變數大 (zero unreadable X–Y range), got "${r.hourDetailTrend}"`);
      }
      const clr = parseInt(r.fSkyVal, 10);
      if (!(clr <= 10)) errs.push(`Active 0.8mm/h 5m radar snow squall must cap clear sky <=10%, got "${r.fSkyVal}"`);
      if (r.issues.length) errs.push(...r.issues);
      return errs;
    }
  },
  {
    id: 'oslo-search-mismatch',
    label: 'Oslo 19px: English search -> 挪威 · Oslo + Thu 11/26 強極光時雲厚 + unified 觀測地圖 (cam hidden) + curated northern dark-sky spots (stay-local 看地圖)',
    query: '?lat=69.6492&lon=18.9553',
    runSearchQuery: 'Oslo',
    searchResultName: 'Oslo', searchResultCountry: 'Norway', searchResultCC: 'NO',
    lat: 59.9127, lon: 10.7461, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 19, lang: 'zh',
    nowMs: Date.UTC(2026, 10, 25, 18, 50, 0),
    osloMismatch: true, kpNow: 1.0,
    verify(r) {
      const errs = [];
      if (r.locName !== '挪威 · Oslo') errs.push(`English search "Oslo" must render 挪威 · Oslo, got "${r.locName}"`);
      if (r.navSat !== '觀測地圖') errs.push(`Oslo Tab 3 navSat must stay permanently unified as 觀測地圖, got "${r.navSat}"`);
      if (r.skyCamEnabled) errs.push('Oslo (outside Arctic observatory cam range) must hide skyCamCard');
      if (!r.outlookText.includes('強極光時雲厚')) errs.push(`Expected 強極光時雲厚 on Oslo Thu 11/26, got "${r.outlookText}"`);
      if (!r.outlookText.includes('極光強時晴空 0%')) errs.push(`Expected 極光強時晴空 0% on Oslo Thu 11/26, got "${r.outlookText}"`);
      if (r.compassHtml.includes('travelmode=driving')) errs.push('Already-clear Oslo must NEVER emit turn-by-turn travelmode=driving links');
      if (!r.compassHtml.includes('Maridalen')) errs.push('Oslo compass must surface curated northern dark-sky spot Maridalen / Sognsvann');
      if (!r.compassHtml.includes('看地圖')) errs.push('Already-clear Oslo must demote corridor button to 看地圖');
      if (r.compassHtml.includes('避光害參考')) errs.push('Quiet-aurora Oslo (Kp 1.0) must NOT show 避光害參考 escape badge');
      if (r.issues.length) errs.push(...r.issues);
      return errs;
    }
  },
  {
    id: 'queenstown-south-zh',
    label: 'Queenstown ZH: Southern Hemisphere prime storm points SOUTH + NZTA road + region-honest Trust Sheet + stay-local Map demotion',
    query: '?lat=-45.0312&lon=168.6626',
    lat: -45.0312, lon: 168.6626, tz: 'Pacific/Auckland', utcOff: 46800, rootPx: 17, lang: 'zh',
    nowMs: Date.UTC(2026, 5, 15, 12, 0, 0), // Southern winter midnight (00:00 NZST)
    kpNow: 7.5, bz: -16, speed: 620, ov: 82, hpi: 140, metCloud: 5, omCloud: 5,
    verify(r) {
      const errs = [];
      if (!r.vTitle.includes('南方')) errs.push(`Southern Hemisphere prime cue must say 南方, got "${r.vTitle}"`);
      if (r.vHeadline !== '強極光高機率可見' || !r.dtEyeVal.includes('舞動') || !r.dtCamVal.includes('1–2 秒')) {
        errs.push(`Prime Hero dual-track mismatch: hl="${r.vHeadline}" eye="${r.dtEyeVal}" cam="${r.dtCamVal}"`);
      }
      if (r.vTitle.includes('北方')) errs.push(`Southern Hemisphere must NEVER say 北方, got "${r.vTitle}"`);
      if (!r.roadVisible || !r.roadText.includes('紐西蘭 NZTA')) errs.push(`Expected NZTA road link, got visible=${r.roadVisible} "${r.roadText}"`);
      if (r.roadText.includes('挪威') || r.roadText.includes('塔斯馬尼亞')) errs.push(`Wrong road link leaked: "${r.roadText}"`);
      if (r.pMetHref.includes('open-meteo.com/en/docs')) errs.push(`Dead Open-Meteo API docs link leaked: "${r.pMetHref}"`);
      if (!r.pMetHref.includes('windy.com')) errs.push(`Non-Nordic pMet must link to Windy cloud map, got "${r.pMetHref}"`);
      if (r.tsStatText.includes('FMI') || r.tsStatText.includes('Yr.no')) errs.push(`Queenstown Trust Sheet must NOT claim Nordic FMI/Yr.no, got "${r.tsStatText}"`);
      if (!r.compassHtml.includes('周邊晴空參考') || r.compassHtml.includes('travelmode=driving')) {
        errs.push('Already-clear Queenstown (95% clear) must demote compass cards to calm reference map instead of shouting Drive');
      }
      return errs;
    }
  },
  {
    id: 'queenstown-south-en',
    label: 'Queenstown EN: Southern Hemisphere prime storm points south + zero CJK leak',
    query: '?lat=-45.0312&lon=168.6626',
    lat: -45.0312, lon: 168.6626, tz: 'Pacific/Auckland', utcOff: 46800, rootPx: 17, lang: 'en',
    nowMs: Date.UTC(2026, 5, 15, 12, 0, 0),
    kpNow: 7.5, bz: -16, speed: 620, ov: 82, hpi: 140, metCloud: 5, omCloud: 5,
    verify(r) {
      const errs = [];
      if (!/south/i.test(r.vTitle)) errs.push(`EN Southern Hemisphere cue must say south, got "${r.vTitle}"`);
      if (/north/i.test(r.vTitle)) errs.push(`EN Southern Hemisphere must NEVER say north, got "${r.vTitle}"`);
      if (`${r.vHeadline} ${r.vTitle} ${r.dtEyeVal} ${r.dtCamVal}`.includes('—')) {
        errs.push(`EN Hero copy must contain zero em-dashes: "${r.vHeadline} | ${r.vTitle}"`);
      }
      if (/[\u4e00-\u9fff]/.test(r.bodyText)) errs.push('EN real-app DOM leaked Chinese characters');
      return errs;
    }
  },
  {
    id: 'edinburgh-road-bounds',
    label: 'Edinburgh (Scotland): hides Nordic road links (no Norway Vegvesen leak)',
    query: '?lat=55.9533&lon=-3.1883&name=Edinburgh',
    lat: 55.9533, lon: -3.1883, tz: 'Europe/London', utcOff: 0, rootPx: 17, lang: 'zh',
    nowMs: Date.UTC(2026, 10, 25, 20, 0, 0),
    kpNow: 2.0, metCloud: 40, omCloud: 40,
    verify(r) {
      const errs = [];
      if (r.roadVisible) errs.push(`Edinburgh must NOT show Nordic road links, got "${r.roadText}"`);
      return errs;
    }
  },
  {
    id: 'montreal-road-bounds',
    label: 'Montreal (Eastern Canada): hides NWT Yellowknife road links',
    query: '?lat=45.5017&lon=-73.5673&name=Montreal',
    lat: 45.5017, lon: -73.5673, tz: 'America/Toronto', utcOff: -18000, rootPx: 17, lang: 'zh',
    nowMs: Date.UTC(2026, 10, 26, 2, 0, 0),
    kpNow: 2.0, metCloud: 40, omCloud: 40,
    verify(r) {
      const errs = [];
      if (r.roadVisible) errs.push(`Montreal must NOT show Yellowknife NWT road links, got "${r.roadText}"`);
      return errs;
    }
  },
  {
    id: 'svalbard-arome-cta',
    label: 'Svalbard 78.22°N: Yr.no AROME Arctic + no mainland roads + honest 直線 generic CTA + safe area map',
    query: '?lat=78.2232&lon=15.6267&name=Svalbard',
    lat: 78.2232, lon: 15.6267, tz: 'Arctic/Longyearbyen', utcOff: 3600, rootPx: 17, lang: 'zh',
    nowMs: Date.UTC(2026, 10, 25, 20, 0, 0),
    kpNow: 3.0, ov: 35, metCloud: 90, omCloud: 88, corridorClear: 92,
    verify(r) {
      const errs = [];
      if (!r.pMet.includes('Yr.no')) errs.push(`Svalbard must use official MET Norway Yr.no AROME Arctic, got "${r.pMet}"`);
      if (r.roadVisible) errs.push(`Svalbard must NOT show mainland highway links, got "${r.roadText}"`);
      if (!r.vActionBtn.includes('直線 ~')) errs.push(`Generic Svalbard compass CTA must say 直線 ~, got "${r.vActionBtn}"`);
      if (r.vActionBtn.includes('公路')) errs.push(`Generic Svalbard compass CTA must NEVER claim 公路, got "${r.vActionBtn}"`);
      if (r.compassHtml.includes('travelmode=driving')) errs.push('Svalbard generic points must NEVER emit travelmode=driving');
      return errs;
    }
  },
  {
    id: 'kirkenes-vegvesen',
    label: 'Kirkenes (30.05°E): includes Norway Vegvesen road link',
    query: '?lat=69.7271&lon=30.0458',
    lat: 69.7271, lon: 30.0458, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 17, lang: 'zh',
    nowMs: Date.UTC(2026, 10, 25, 20, 0, 0),
    kpNow: 2.0, metCloud: 30, omCloud: 30,
    verify(r) {
      const errs = [];
      if (!r.roadVisible || !r.roadText.includes('挪威 Vegvesen')) {
        errs.push(`Kirkenes must include 挪威 Vegvesen road link, got visible=${r.roadVisible} "${r.roadText}"`);
      }
      return errs;
    }
  },
  {
    id: 'abisko-smhi-ens-mhd',
    label: 'Abisko 19px: SMHI 188790 ground calibration + 51-member ECMWF Ensemble + Geospace 1h MHD Dst',
    query: '?lat=68.3495&lon=18.8312&name=Abisko',
    lat: 68.3495, lon: 18.8312, tz: 'Europe/Stockholm', utcOff: 3600, rootPx: 19, lang: 'zh',
    nowMs: Date.UTC(2026, 10, 25, 20, 0, 0),
    kpNow: 3.5, bz: -5.5, speed: 520, ov: 55, dst: -10, mhdDst: -58,
    metCloud: 75, omCloud: 70, smhiCloud: 12, ensRange: [10, 90],
    verify(r) {
      const errs = [];
      if (!r.tsConfRow.includes('MHD Dst')) errs.push(`Expected MHD Dst in Trust Sheet telemetry, got "${r.tsConfRow}"`);
      if (!r.tsConfRow.includes('SMHI 188790 88% clr')) errs.push(`Expected SMHI 188790 88% clr in telemetry, got "${r.tsConfRow}"`);
      if (!r.tsConfRow.includes('ENS 51m')) errs.push(`Expected ENS 51m in telemetry, got "${r.tsConfRow}"`);
      if (!r.tsMetarNote.includes('當地氣象站（Abisko，距 1 km）')) {
        errs.push(`Expected calm Abisko 1 km station note, got "${r.tsMetarNote}"`);
      }
      if (r.tsMetarNote.includes('SMHI') || r.tsMetarNote.includes('機場')) {
        errs.push(`Station note must stay jargon-free, got "${r.tsMetarNote}"`);
      }
      if (!r.hourDetailTrend.includes('雲況變數大') || !r.hourDetailTrend.includes('晴空約 ') || /\d+–\d+/.test(r.hourDetailTrend)) {
        errs.push(`Expected +6h Trend scrub-bar with 51-member P10..P90 wide spread to show single point 晴空約 % + 雲況變數大 (zero unreadable X–Y range), got "${r.hourDetailTrend}"`);
      }
      if (r.issues.length) errs.push(...r.issues);
      return errs;
    }
  },
  {
    id: 'kilpisjarvi-fmi-bma-substorm',
    label: 'Kilpisjärvi 19px: FMI KIL live overhead substorm (-165 nT) + FMI n_man cloud + Adaptive BMA + Pro Telemetry',
    query: '?lat=69.045&lon=20.80&name=Kilpisjarvi',
    lat: 69.045, lon: 20.80, tz: 'Europe/Helsinki', utcOff: 7200, rootPx: 19, lang: 'zh',
    nowMs: Date.UTC(2026, 10, 25, 20, 0, 0),
    kpNow: 2.0, bz: 0.5, speed: 390, ov: 20,
    metCloud: 85, omCloud: 15, fmiOktas: 1, fmiBayDrop: 165, ensRange: [10, 35],
    verify(r) {
      const errs = [];
      if (!r.bzBadge.includes('頭頂爆發中')) errs.push(`Expected live overhead substorm badge 頭頂爆發中, got "${r.bzBadge}"`);
      if (!r.energyBanner.includes('Kilpisjärvi') || !r.energyBanner.includes('爆發') || /\bnT\b/.test(r.energyBanner)) {
        errs.push(`Expected plain Kilpisjärvi overhead burst summary (zero nT jargon), got "${r.energyBanner}"`);
      }
      if (!r.tsConfRow.includes('FMI KIL -165 nT')) errs.push(`Expected FMI KIL -165 nT in Trust Sheet telemetry, got "${r.tsConfRow}"`);
      if (!r.tsConfRow.includes('FMI 87% clr')) errs.push(`Expected FMI 87% clr in Trust Sheet telemetry, got "${r.tsConfRow}"`);
      if (!r.tsConfRow.includes('BMA ')) errs.push(`Expected Adaptive BMA weight in Trust Sheet telemetry, got "${r.tsConfRow}"`);
      if (!r.tsProHtml.includes('ts-pro-layers') || !r.tsProHtml.includes('ts-pro-mag-svg')) {
        errs.push(`Expected Pro Telemetry layered clouds + FMI magnetometer SVG in Trust Sheet, got "${r.tsProHtml.slice(0, 120)}"`);
      }
      if (r.issues.length) errs.push(...r.issues);
      return errs;
    }
  },
  {
    id: 'reykjavik-iceland-cams',
    label: 'Reykjavik 19px: Official Iceland Vegagerðin live cams active (skyCamEnabled = true, navSat = 觀測地圖) + Windy weather link',
    query: '?lat=64.1466&lon=-21.9426',
    lat: 64.1466, lon: -21.9426, tz: 'Atlantic/Reykjavik', utcOff: 0, rootPx: 19, lang: 'zh',
    nowMs: Date.UTC(2026, 10, 25, 22, 0, 0),
    kpNow: 3.5, bz: -4.0, speed: 460, ov: 48, metCloud: 25, omCloud: 25,
    verify(r) {
      const errs = [];
      if (r.navSat !== '觀測地圖') errs.push(`Reykjavik Tab 3 navSat must stay permanently unified as 觀測地圖, got "${r.navSat}"`);
      if (!r.skyCamEnabled) errs.push('Reykjavik (inside Iceland official cam range) must keep skyCamCard enabled');
      if (r.pMetHref.includes('open-meteo.com/en/docs')) errs.push(`Reykjavik must not link to open-meteo docs: "${r.pMetHref}"`);
      if (!r.tsProHtml.includes('ts-pro-layers')) errs.push(`Reykjavik Trust Sheet Pro panel must show layered clouds`);
      if (r.issues.length) errs.push(...r.issues);
      return errs;
    }
  },
  {
    id: 'ask-daytime-g1-watch',
    label: 'Ask/Oslo 19px daytime: 98% clear daylight honesty + Kp 0.7 need threshold + clickable G1 storm detail + Co-Temporal 83%/Kp 3.7(5.0) parity',
    query: '?lat=60.06&lon=11.04&name=Ask',
    lat: 60.06, lon: 11.04, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 19, lang: 'zh',
    nowMs: Date.UTC(2026, 10, 26, 12, 30, 0), // 13:30 CET daytime in Ask, Norway
    askDaytimeG1: true, kpNow: 0.7, bz: 0.8, speed: 360, ov: 5, hpi: 10,
    gDate0: '2026-11-26', gNow: '0', gDate1: '2026-11-26', gTomorrow: '1',
    kpForecast: [
      ['2026-11-26 12:00:00', '0.67', 'observed', null],
      ['2026-11-26 15:00:00', '2.33', 'predicted', null],
      ['2026-11-26 18:00:00', '3.67', 'predicted', null],
      ['2026-11-26 21:00:00', '5.00', 'predicted', 'G1'],
      ['2026-11-27 00:00:00', '4.33', 'predicted', null],
      ['2026-11-27 03:00:00', '3.00', 'predicted', null],
      ['2026-11-27 18:00:00', '2.33', 'predicted', null],
      ['2026-11-28 18:00:00', '2.00', 'predicted', null]
    ],
    verify(r) {
      const errs = [];
      const skyPct = parseInt(r.fSkyVal, 10);
      if (!(skyPct >= 90)) errs.push(`Expected Ask daytime clear sky >=90%, got "${r.fSkyVal}"`);
      if (/有望見晴|有望放晴/.test(r.vTitle)) errs.push(`Already-clear Ask daytime must NEVER say 有望見晴, got "${r.vTitle}"`);
      if (!r.fAurSub.includes('Kp 0.7') || !r.fAurSub.includes('需 ')) {
        errs.push(`Sub-auroral Ask Hero aurSub must show Kp 0.7 + local threshold (需 X), got "${r.fAurSub}"`);
      }
      if (!r.heroTagsText.includes('G1')) errs.push(`Expected clickable G1 storm tag in #heroTags, got "${r.heroTagsText}"`);
      if (r.stormClickOk !== true) errs.push(`Clicking G1 storm tag must open visible #tsStormNote with NOAA link (got stormClickOk=${r.stormClickOk})`);
      if (!r.tsStormNoteText.includes('G1') || !r.tsStormNoteText.includes('Kp 5')) {
        errs.push(`#tsStormNote must explain G1 (Kp 5) local impact, got "${r.tsStormNoteText}"`);
      }
      if (!r.homeBestText.includes('晴朗但極光偏弱')) {
        errs.push(`24h wave peak for 83% clear faint aurora must say 晴朗但極光偏弱 (not 雲層稍薄), got "${r.homeBestText}"`);
      }
      if (!r.outlookText.includes('晴空率 83%') || r.outlookText.includes('98%')) {
        errs.push(`Tonight 3-Night row must show co-temporal peak clear 83% (not 16:00's 98%), got "${r.outlookText}"`);
      }
      if (!r.outlookText.includes('Kp 3.7（高至 5.0）')) {
        errs.push(`Tonight 3-Night row must distinguish peak-hour Kp 3.7 from later cloudy Kp 5.0, got "${r.outlookText}"`);
      }
      if (r.issues.length) errs.push(...r.issues);
      return errs;
    }
  },
  {
    id: 'tromso-quiet-cloudy-twilight',
    label: 'Tromsø 19px twilight: Quiet aurora (Kp 0.3) blocks 70km Drive CTA + Ring=Trust 極光偏弱 + 暮光轉暗中 + 24h<->3-Night 22–01/59% exact identity',
    query: '?lat=69.6492&lon=18.9553',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 19, lang: 'zh',
    nowMs: Date.UTC(2026, 10, 26, 13, 50, 0), // 14:50 CET evening twilight in Tromsø (sun ~ -5.6° descending)
    tromsoQuietLaterGood: true, corridorClear: 86, kpNow: 0.3, bz: 0.5, speed: 320, ov: 6, hpi: 15,
    gDate0: '2026-11-26', gNow: '0', gDate1: '2026-11-26', gTomorrow: '1',
    kpForecast: [
      ['2026-11-26 12:00:00', '0.33', 'observed', null],
      ['2026-11-26 15:00:00', '1.67', 'predicted', null],
      ['2026-11-26 18:00:00', '3.00', 'predicted', null],
      ['2026-11-26 21:00:00', '5.00', 'predicted', 'G1'],
      ['2026-11-27 00:00:00', '4.33', 'predicted', null],
      ['2026-11-27 03:00:00', '3.00', 'predicted', null],
      ['2026-11-27 18:00:00', '3.33', 'predicted', null],
      ['2026-11-28 18:00:00', '2.67', 'predicted', null]
    ],
    verify(r) {
      const errs = [];
      if (r.ringGrade !== '極光偏弱') errs.push(`Ring grade must match Trust Sheet bottleneck 極光偏弱 (not 雲層過厚), got "${r.ringGrade}"`);
      if (r.vActionBtnVisible) errs.push(`Hero must NOT push 70km Drive CTA when aurora is quiet (Kp 0.3), got "${r.vActionBtn}"`);
      if (/周邊有晴空可轉移|drive to clear/i.test(r.vTitle)) errs.push(`Hero title must NOT shout drive when aurora is quiet, got "${r.vTitle}"`);
      if (!r.fDarkSub.includes('暮光轉暗中') || r.fDarkSub.includes('天亮')) {
        errs.push(`Descending evening twilight must say 暮光轉暗中 (never tomorrow's 天亮), got "${r.fDarkSub}"`);
      }
      if (!r.homeBestText.includes('22:00–01:00')) errs.push(`Expected 24h peak window 22:00–01:00, got "${r.homeBestText}"`);
      if (!r.outlookText.includes('22–01') || !r.outlookText.includes('晴空率 59%')) {
        errs.push(`Tonight 3-Night row must exactly match 24h peak window 22–01 & 59% clear, got "${r.outlookText}"`);
      }
      if (r.issues.length) errs.push(...r.issues);
      return errs;
    }
  },
  {
    id: 'oslo-urban-glare-geometry',
    label: 'Oslo Sentrum 19px evening storm: clickable 估計市區光害 -> #tsLightNote (zero Bortle) + 北方低空 (never 朝頭頂) + curated Maridalen',
    query: '?lat=59.9127&lon=10.7461&name=Oslo',
    lat: 59.9127, lon: 10.7461, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 19, lang: 'zh',
    nowMs: Date.UTC(2026, 10, 26, 17, 0, 0), // 18:00 CET dark evening in Oslo Sentrum (MLT ~19, mid-elevation horizon)
    kpNow: 4.0, bz: -4, speed: 440, ov: 42, hpi: 48, metCloud: 5, omCloud: 5,
    gDate0: '2026-11-26', gNow: '1', gDate1: '2026-11-27', gTomorrow: '0',
    verify(r) {
      const errs = [];
      if (!r.heroTagsText.includes('估計市區光害')) errs.push(`Oslo Sentrum night must show 估計市區光害 tag in #heroTags, got "${r.heroTagsText}"`);
      if (r.lightClickOk !== true) errs.push(`Clicking 估計市區光害 must open visible #tsLightNote without Bortle numbers (got lightClickOk=${r.lightClickOk})`);
      if (!r.tsLightNoteText.includes('未扣除市區光害') || /Bortle/i.test(r.tsLightNoteText)) {
        errs.push(`#tsLightNote must honestly explain Sun+Moon boundary without fake Bortle integer, got "${r.tsLightNoteText}"`);
      }
      if (r.vTitle.includes('頭頂') || !r.vTitle.includes('北方低空') || !r.vTitle.includes('避開光害')) {
        errs.push(`Sub-auroral Oslo evening go-cue must say 避開光害 + 北方低空 (never falsely 朝頭頂), got "${r.vTitle}"`);
      }
      if (!r.compassHtml.includes('Maridalen')) errs.push('Oslo compass must include Maridalen / Sognsvann');
      if (!r.compassSummaryText.includes('Maridalen') || !r.compassSummaryText.includes('市區光害')) {
        errs.push(`Active clear Oslo #compassSummary must suggest Maridalen to escape city glare, got "${r.compassSummaryText}"`);
      }
      if (!r.compassHtml.includes('避光害參考') || !r.compassHtml.includes('背對奧斯陸光害')) {
        errs.push('Active clear Oslo #compassBox must show 避光害參考 badge and 背對奧斯陸光害 geometry tag');
      }
      if (r.compassHtml.includes('travelmode=driving')) {
        errs.push('Already-clear Oslo glare-escape must keep calm 看地圖 links (zero travelmode=driving)');
      }
      if (r.issues.length) errs.push(...r.issues);
      return errs;
    }
  },
  {
    id: 'fairbanks-usgs-eta-chase',
    label: 'Fairbanks 19px: USGS CMO live substorm (-210 nT) + ETA arrival-sky avoids closing cloud trap (picks clearing corridor)',
    query: '?lat=64.8378&lon=-147.7164',
    lat: 64.8378, lon: -147.7164, tz: 'America/Anchorage', utcOff: -32400, rootPx: 19, lang: 'zh',
    nowMs: Date.UTC(2026, 10, 26, 8, 0, 0), // 23:00 AKST dark night
    kpNow: 3.5, bz: -5.5, speed: 500, ov: 55, hpi: 62, usgsBayDrop: 210, etaClosingTrap: true, checkStandbyHud: true,
    verify(r) {
      const errs = [];
      if (!r.tsConfRow.includes('USGS CMO -')) errs.push(`Expected USGS CMO substorm telemetry in Trust Sheet, got "${r.tsConfRow}"`);
      if (!r.tsStatText.includes('USGS')) errs.push(`Expected USGS ground mag in Fairbanks Trust Sheet stat grid, got "${r.tsStatText}"`);
      if (!r.tsProHtml.includes('ts-pro-mag-svg') || !r.tsProHtml.includes('ΔH')) {
        errs.push(`Expected USGS ΔH magnetometer SVG in Fairbanks Trust Sheet Pro panel`);
      }
      const sb = r.standbyHudCheck;
      if (!sb || !sb.opened || sb.bg !== 'rgb(0, 0, 0)' || !sb.bzTxt.includes('nT') || !sb.magLbl.includes('CMO') || !sb.magTxt.includes('-') || !sb.sensOn || !sb.dimOn || !sb.minimized || !sb.monTxt.includes('待機畫面')) {
        errs.push(`Standby HUD E2E check failed: ${JSON.stringify(sb)}`);
      }
      if (!r.compassHtml.includes('抵達後 3h')) errs.push(`Expected ETA arrival-window label 抵達後 3h on long Fairbanks corridors`);
      if (!r.compassHtml.includes('↗')) errs.push(`Expected clearing arrival trend arrow ↗ on corridor clearing by ETA`);
      if (r.compassSummaryText.includes('Cleary Summit')) {
        errs.push(`ETA arrival sky must REJECT Cleary Summit closing trap (10% now -> 92% on arrival), got "${r.compassSummaryText}"`);
      }
      if (r.issues.length) errs.push(...r.issues);
      return errs;
    }
  },
  {
    id: 'edinburgh-awuk-live',
    label: 'Edinburgh EN 19px: AuroraWatch UK live unsigned magnetometer (185 nT) + Trust Sheet |ΔB| SVG chart',
    query: '?lat=55.9533&lon=-3.1883&name=Edinburgh',
    lat: 55.9533, lon: -3.1883, tz: 'Europe/London', utcOff: 0, rootPx: 19, lang: 'en',
    nowMs: Date.UTC(2026, 10, 26, 22, 0, 0),
    kpNow: 5.0, bz: -7.5, speed: 540, ov: 52, hpi: 68, omCloud: 12, awukNt: 185,
    verify(r) {
      const errs = [];
      if (!r.tsConfRow.includes('AWUK')) errs.push(`Expected AWUK telemetry in Edinburgh Trust Sheet, got "${r.tsConfRow}"`);
      if (!r.tsStatText.includes('AuroraWatch UK')) errs.push(`Expected AuroraWatch UK in Edinburgh Trust Sheet stat grid, got "${r.tsStatText}"`);
      if (!r.tsProHtml.includes('ts-pro-mag-svg') || !r.tsProHtml.includes('|ΔB|')) {
        errs.push(`Expected AuroraWatch UK unsigned |ΔB| magnetometer SVG in Trust Sheet Pro panel`);
      }
      if (!r.energyBanner.includes('Nearby ground sensor') || /\bnT\b/.test(r.energyBanner)) {
        errs.push(`Expected plain UK ground sensor burst banner (zero nT jargon), got "${r.energyBanner}"`);
      }
      if (r.issues.length) errs.push(...r.issues);
      return errs;
    }
  },
  {
    id: 'desktop-1280-zh-full',
    label: 'Desktop 1280×800 ZH: macOS Sidebar + Panoramic Hero + Equal-Height Bento + Tab 3 Wall + Modals + 4-col HUD',
    query: '?lat=69.6492&lon=18.9553',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 16, lang: 'zh', vw: 1280, vh: 800,
    nowMs: Date.UTC(2026, 10, 25, 20, 5, 0),
    kpNow: 5.0, bz: -8.4, speed: 560, ov: 68, hpi: 68, metCloud: 8, omCloud: 8,
    checkDesktopLayout: true,
    verify: (r) => assertResponsiveLayout(r, { mode: 'desktop', expectedPills: ['存成圖卡', '分享連結'] })
  },
  {
    id: 'desktop-1024-en-tight',
    label: 'Desktop 1024×768 EN Tight: macOS Sidebar + Panoramic Bento + Natural EN semicolon prose + All tabs & HUD',
    query: '?lat=69.6492&lon=18.9553',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 16, lang: 'en', vw: 1024, vh: 768,
    nowMs: Date.UTC(2026, 10, 25, 20, 5, 0),
    kpNow: 5.0, bz: -8.4, speed: 560, ov: 68, hpi: 68, metCloud: 8, omCloud: 8,
    checkDesktopLayout: true,
    verify: (r) => assertResponsiveLayout(r, { mode: 'desktop', expectedPills: ['Save card', 'Share'], checkEnSemicolon: true })
  },
  {
    id: 'desktop-1280-red',
    label: 'Desktop 1280×800 Red Mode: Zero-blue-light macOS Sidebar & Pure-OLED red Standby HUD',
    query: '?lat=69.6492&lon=18.9553',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 16, lang: 'zh', vw: 1280, vh: 800, redMode: true,
    nowMs: Date.UTC(2026, 10, 25, 20, 5, 0),
    kpNow: 5.0, bz: -8.4, speed: 560, ov: 68, hpi: 68, metCloud: 8, omCloud: 8,
    checkDesktopLayout: true,
    verify: (r) => assertResponsiveLayout(r, { mode: 'desktop', expectedPills: ['存成圖卡', '分享連結'], checkRedMode: true })
  },
  {
    id: 'tablet-768-ipad',
    label: 'iPad Portrait 768×1024: Apple Top Segmented Nav + Panoramic Hero + Equal-Height Bento + Centered Modals',
    query: '?lat=69.6492&lon=18.9553',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 17, lang: 'zh', vw: 768, vh: 1024,
    nowMs: Date.UTC(2026, 10, 25, 20, 5, 0),
    kpNow: 5.0, bz: -8.4, speed: 560, ov: 68, hpi: 68, metCloud: 8, omCloud: 8,
    checkDesktopLayout: true,
    verify: (r) => assertResponsiveLayout(r, { mode: 'tablet', expectedPills: null, checkSeCircular: true })
  },
  {
    id: 'ipad-1180-landscape',
    label: 'iPad Air Landscape 1180×820: Persistent Sidebar + Strict 50/50 Bento + Sticky Windy + 4-Col OLED HUD',
    query: '?lat=69.6492&lon=18.9553',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 17, lang: 'zh', vw: 1180, vh: 820,
    nowMs: Date.UTC(2026, 10, 25, 20, 5, 0),
    kpNow: 5.0, bz: -8.4, speed: 560, ov: 68, hpi: 68, metCloud: 8, omCloud: 8,
    checkDesktopLayout: true,
    verify: (r) => assertResponsiveLayout(r, { mode: 'desktop', expectedPills: ['存成圖卡', '分享連結'] })
  },
  {
    id: 'iphone-844-landscape',
    label: 'iPhone 15 Landscape 844×390: Top Segmented Cockpit + 2-Col Tab 2/3 + Zero-Scroll >=44px Non-Overlapping OLED HUD',
    query: '?lat=69.6492&lon=18.9553',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 17, lang: 'zh', vw: 844, vh: 390,
    nowMs: Date.UTC(2026, 10, 25, 20, 5, 0),
    kpNow: 5.0, bz: -8.4, speed: 560, ov: 68, hpi: 68, metCloud: 8, omCloud: 8,
    checkDesktopLayout: true,
    verify: (r) => assertResponsiveLayout(r, { mode: 'phone-landscape', expectedPills: null, checkSeCircular: true })
  },
  {
    id: 'iphone-844-landscape-red',
    label: 'iPhone 15 Landscape 844×390 Red Mode: Scotopic Top-Nav Cockpit + Zero-Scroll >=44px OLED HUD',
    query: '?lat=69.6492&lon=18.9553',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 17, lang: 'zh', vw: 844, vh: 390, redMode: true,
    nowMs: Date.UTC(2026, 10, 25, 20, 5, 0),
    kpNow: 5.0, bz: -8.4, speed: 560, ov: 68, hpi: 68, metCloud: 8, omCloud: 8,
    checkDesktopLayout: true,
    verify: (r) => assertResponsiveLayout(r, { mode: 'phone-landscape', expectedPills: null, checkSeCircular: true, checkRedMode: true })
  },
  {
    id: 'iphone-se-667-landscape',
    label: 'iPhone SE Landscape 667×375: Circular Icons + Top Segmented Cockpit + 2-Col Tab 2/3 + Zero-Scroll OLED HUD',
    query: '?lat=69.6492&lon=18.9553',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 16, lang: 'zh', vw: 667, vh: 375,
    nowMs: Date.UTC(2026, 10, 25, 20, 5, 0),
    kpNow: 5.0, bz: -8.4, speed: 560, ov: 68, hpi: 68, metCloud: 8, omCloud: 8,
    checkDesktopLayout: true,
    verify: (r) => assertResponsiveLayout(r, { mode: 'phone-landscape', expectedPills: null, checkSeCircular: true })
  },
  {
    id: 'ipad-mini-744-portrait',
    label: 'iPad Mini Portrait 744×1133: Apple Top Segmented Nav + Panoramic Hero + Equal-Height Bento + Centered Modals',
    query: '?lat=69.6492&lon=18.9553',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 17, lang: 'zh', vw: 744, vh: 1133,
    nowMs: Date.UTC(2026, 10, 25, 20, 5, 0),
    kpNow: 5.0, bz: -8.4, speed: 560, ov: 68, hpi: 68, metCloud: 8, omCloud: 8,
    checkDesktopLayout: true,
    verify: (r) => assertResponsiveLayout(r, { mode: 'tablet', expectedPills: null, checkSeCircular: true })
  },
  {
    id: 'desktop-oslo-noskycam',
    label: 'Desktop 1280×800 Oslo (Non-Cam): .no-skycam Flush Tab 3 + Unlisted Active City in Sidebar + Inert Lock',
    query: '?lat=59.9139&lon=10.7522&name=挪威 · Oslo&nameEn=Norway · Oslo',
    lat: 59.9139, lon: 10.7522, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 16, lang: 'zh', vw: 1280, vh: 800,
    nowMs: Date.UTC(2026, 10, 25, 20, 5, 0),
    kpNow: 6.0, bz: -10.5, speed: 620, ov: 55, hpi: 85, metCloud: 10, omCloud: 10,
    checkDesktopLayout: true,
    verify: (r) => {
      const errs = assertResponsiveLayout(r, { mode: 'desktop', expectedPills: ['存成圖卡', '分享連結'], expectNoCam: true });
      if (!r.desktopCheck?.railActiveCity?.includes('Oslo')) {
        errs.push(`desktop-oslo: Unlisted active city Oslo must appear active in #railCities, got "${r.desktopCheck?.railActiveCity}"`);
      }
      return errs;
    }
  },
  {
    id: 'iphone-se-667-landscape-en',
    label: 'iPhone SE Landscape EN 667×375: Zero Header-vs-TopNav Overlap + Zero Tab 3 Overflow + Compact Standby HUD',
    query: '?lat=69.6492&lon=18.9553&lang=en',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 16, lang: 'en', vw: 667, vh: 375,
    nowMs: Date.UTC(2026, 10, 25, 20, 5, 0),
    kpNow: 5.0, bz: -8.4, speed: 560, ov: 68, hpi: 68, metCloud: 8, omCloud: 8,
    checkDesktopLayout: true,
    verify: (r) => assertResponsiveLayout(r, { mode: 'phone-landscape', expectedPills: null, checkSeCircular: true })
  },
  {
    id: 'harbin-east-asia-21px',
    label: 'Harbin 21px (iOS XL): East Asia 40° MLAT storm-need honesty + zero Nordic roads + zero Trust Sheet overflow',
    query: '?lat=45.7567&lon=126.6424&name=中國 · 哈爾濱&nameEn=China · Harbin',
    lat: 45.7567, lon: 126.6424, tz: 'Asia/Shanghai', utcOff: 28800, rootPx: 21, lang: 'zh', vw: 390, vh: 844,
    nowMs: Date.UTC(2026, 10, 25, 12, 0, 0),
    kpNow: 3.7, bz: -4.5, speed: 580, ov: 0, hpi: 35, metCloud: 15, omCloud: 15,
    verify(r) {
      const errs = [];
      if (r.roadVisible) errs.push(`Harbin must NOT show Nordic/NA road links, got "${r.roadText}"`);
      if (!/8\.\d/.test(r.vLead) && !/8\.\d/.test(r.fAurSub)) {
        errs.push(`Harbin (40° MLAT) must show Kp ~8.x requirement, got lead="${r.vLead}" aurSub="${r.fAurSub}"`);
      }
      return errs;
    }
  },
  {
    id: 'hokkaido-rikubetsu-g3-red',
    label: 'Hokkaido Rikubetsu 19px: G3 630nm red-aurora camera cue + MMB mag + JMA 5km + Hokkaido roads & corridors',
    query: '?lat=43.4622&lon=143.7736&name=日本 · 北海道陸別&nameEn=Japan · Rikubetsu',
    lat: 43.4622, lon: 143.7736, tz: 'Asia/Tokyo', utcOff: 32400, rootPx: 19, lang: 'zh', vw: 390, vh: 844,
    nowMs: Date.UTC(2026, 10, 25, 13, 30, 0),
    kpNow: 7.0, bz: -15.0, speed: 620, ov: 0, hpi: 110, metCloud: 8, omCloud: 8,
    interBayDrop: 85,
    verify(r) {
      const errs = [];
      if (!r.roadVisible || !r.roadText.includes('北海道北之道') || !r.roadText.includes('國土交通省')) {
        errs.push(`Hokkaido Rikubetsu must show official Hokkaido MLIT/CERI road links, got visible=${r.roadVisible} "${r.roadText}"`);
      }
      if (!r.tsStatText.includes('MMB') || !r.tsStatText.includes('日本氣象廳 5 km')) {
        errs.push(`Hokkaido Trust Sheet must credit MMB magnetometer and 日本氣象廳 5 km model, got "${r.tsStatText}"`);
      }
      if (!r.compassHtml.includes('網走海岸') && !r.compassHtml.includes('足寄十勝')) {
        errs.push('Hokkaido Rikubetsu must use curated Hokkaido corridors instead of generic 60 km spokes');
      }
      if (!/低空紅極光|紅光/.test(`${r.vHeadline} ${r.dtCamVal}`)) {
        errs.push(`Hokkaido G3 storm must surface 630nm low-horizon red-aurora camera cue, got hl="${r.vHeadline}" cam="${r.dtCamVal}"`);
      }
      if (!/肉眼難見|極淡/.test(r.dtEyeVal)) {
        errs.push(`Hokkaido G3 storm must keep naked-eye guidance honest, got eye="${r.dtEyeVal}"`);
      }
      return errs;
    }
  },
  {
    id: 'mobile-offline-fjord',
    label: 'Mobile 390×844 Offline Fjord PWA: Graceful Windy Offline Placeholder (Zero Uncaught Errors)',
    query: '?lat=69.6492&lon=18.9553',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 17, lang: 'zh', vw: 390, vh: 844,
    nowMs: Date.UTC(2026, 10, 25, 20, 5, 0),
    kpNow: 5.0, bz: -8.4, speed: 560, ov: 68, hpi: 68, metCloud: 8, omCloud: 8,
    checkOfflineFjord: true,
    verify: (r) => {
      const errs = [];
      const o = r.offlineFjordCheck;
      if (!o || !o.hasOfflineBox || !o.wfHidden) {
        errs.push(`offline-fjord: Expected #windyOfflineBox visible & iframe hidden, got ${JSON.stringify(o)}`);
      }
      if (r.issues.length) errs.push(...r.issues);
      return errs;
    }
  },
  {
    id: 'tromso-ef3a-live-regression',
    label: 'Tromsø 11:26 Twilight + Verbatim EF3A & Expired K06A: Zero False Shock Banner + Quiet Solar Wind + Non-Storm Mood',
    query: '?lat=69.6492&lon=18.9553',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 17, lang: 'zh', vw: 390, vh: 844,
    nowMs: Date.UTC(2026, 11, 25, 10, 26, 0),
    kpNow: 1.3, bz: 0.47, speed: 578, ov: 12, hpi: 18, metCloud: 25, omCloud: 25,
    gNow: '0', gTomorrow: '0',
    alertsJson: [
      {
        product_id: 'EF3A',
        issue_datetime: '2026-12-25 09:27:22.663',
        message: 'Space Weather Message Code: ALTEF3\nCONTINUED ALERT: Electron 2MeV Integral Flux exceeded 1,000pfu'
      },
      {
        product_id: 'K06A',
        issue_datetime: '2026-12-24 20:46:40.557',
        message: 'Space Weather Message Code: ALTK06\nALERT: Geomagnetic K-index of 6\nThreshold Reached: 2026 Dec 24 2040 UTC\nSynoptic Period: 1800-2100\nNOAA Scale: G2 - Moderate'
      }
    ],
    verify(r) {
      const errs = [];
      if (r.stormBannerVisible) {
        errs.push(`EF3A/expired-K06A regression: #stormBanner must be hidden, got "${r.stormBannerText}"`);
      }
      if (r.bodyMood === 'storm') {
        errs.push('EF3A/expired-K06A regression: body.dataset.mood must not be "storm"');
      }
      if (/衝擊|地磁暴/.test(r.heroTagsText)) {
        errs.push(`EF3A/expired-K06A regression: #heroTags leaked phantom storm pill "${r.heroTagsText}"`);
      }
      if (/爆發|強/.test(r.bzBadge)) {
        errs.push(`Northward-Bz quiet wind must not claim burst/strong in #bzBadge, got "${r.bzBadge}"`);
      }
      return errs;
    }
  },
  {
    id: 'tromso-sumsud-lowkp-reconcile',
    label: 'Tromsø Genuine SUMSUD + Weak Kp 1.4: Reconciled Shock-Pending-Kp Banner + Matching Trust Sheet + City-Switch Banner Purge',
    query: '?lat=69.6492&lon=18.9553',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 17, lang: 'zh', vw: 390, vh: 844,
    nowMs: Date.UTC(2026, 11, 25, 20, 0, 0),
    kpNow: 1.4, bz: 0.5, speed: 480, ov: 10, hpi: 15, metCloud: 15, omCloud: 15,
    gNow: '0', gTomorrow: '0',
    alertsJson: [
      {
        product_id: 'SUMSUD',
        issue_datetime: '2026-12-25 19:40:00.000',
        message: 'Space Weather Message Code: SUMSUD\nSUMMARY: Geomagnetic Sudden Impulse\nObserved: 2026 Dec 25 1938 UTC\nDeviation: 28 nT'
      }
    ],
    checkCitySwitchPurge: true,
    verify(r) {
      const errs = [];
      if (!r.stormBannerVisible || !r.stormBannerText.includes('衝擊初抵') || !r.stormBannerText.includes('Kp 仍低')) {
        errs.push(`Genuine SUMSUD + weak Kp 1.4 must show reconciled shock-pending-Kp banner, got vis=${r.stormBannerVisible} "${r.stormBannerText}"`);
      }
      if (!r.stormClickOk || !r.tsStormNoteText.includes('目前 Kp 仍低')) {
        errs.push(`Clicking reconciled #stormBanner must open matching Trust Sheet note, got ok=${r.stormClickOk} "${r.tsStormNoteText}"`);
      }
      if (r.bodyMood === 'storm') {
        errs.push('Shock-pending-Kp (weak Kp 1.4) must not trigger crimson body.dataset.mood="storm"');
      }
      if (r.citySwitchBannerPurged !== true) {
        errs.push(`Switching city must purge #stormBanner immediately before fetch settles, got ${r.citySwitchBannerPurged}`);
      }
      return errs;
    }
  },
  {
    id: 'ja-rikubetsu-mobile',
    label: 'JA Mobile (390×844): Rikubetsu 17px Japanese UI + zero Hangul/em-dash',
    query: '?lat=43.4622&lon=143.7736&lang=ja',
    lat: 43.4622, lon: 143.7736, tz: 'Asia/Tokyo', utcOff: 32400, rootPx: 17, lang: 'ja', vw: 390, vh: 844,
    nowMs: Date.UTC(2026, 11, 25, 14, 0, 0), kpNow: 2.0, bz: 0.2, speed: 420, ov: 5, hpi: 15, metCloud: 20, omCloud: 20,
    verify(r) {
      const errs = [];
      if (r.docLang !== 'ja') errs.push(`Expected docLang=ja, got ${r.docLang}`);
      if (!/[\u3040-\u30ff]/.test((r.vHeadline || '') + (r.vTitle || ''))) errs.push('JA hero missing Japanese kana');
      return errs;
    }
  },
  {
    id: 'ja-abashiri-mobile',
    label: 'JA Mobile (390×844): Abashiri 19px border-safe corridor + Japanese copy',
    query: '?lat=44.0206&lon=144.2735&lang=ja',
    lat: 44.0206, lon: 144.2735, tz: 'Asia/Tokyo', utcOff: 32400, rootPx: 19, lang: 'ja', vw: 390, vh: 844,
    nowMs: Date.UTC(2026, 11, 25, 14, 0, 0), kpNow: 6.0, bz: -12, speed: 620, ov: 65, hpi: 85, metCloud: 25, omCloud: 25,
    verify(r) {
      const errs = [];
      if (r.docLang !== 'ja') errs.push(`Expected docLang=ja, got ${r.docLang}`);
      return errs;
    }
  },
  {
    id: 'ko-tromso-mobile',
    label: 'KO Mobile (390×844): Tromsø 17px Korean UI + keep-all + zero Han/Kana',
    query: '?lat=69.6492&lon=18.9553&lang=ko',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 17, lang: 'ko', vw: 390, vh: 844,
    nowMs: Date.UTC(2026, 11, 25, 21, 0, 0), kpNow: 4.5, bz: -6, speed: 520, ov: 55, hpi: 50, metCloud: 18, omCloud: 18,
    verify(r) {
      const errs = [];
      if (r.docLang !== 'ko') errs.push(`Expected docLang=ko, got ${r.docLang}`);
      if (!/[\uac00-\ud7af]/.test((r.vHeadline || '') + (r.vTitle || ''))) errs.push('KO hero missing Hangul');
      return errs;
    }
  },
  {
    id: 'ko-yellowknife-mobile',
    label: 'KO Mobile (390×844): Yellowknife 19px Korean UI + NWT portal check',
    query: '?lat=62.4540&lon=-114.3718&lang=ko',
    lat: 62.4540, lon: -114.3718, tz: 'America/Yellowknife', utcOff: -25200, rootPx: 19, lang: 'ko', vw: 390, vh: 844,
    nowMs: Date.UTC(2026, 11, 26, 5, 0, 0), kpNow: 3.5, bz: -4, speed: 480, ov: 45, hpi: 40, metCloud: 22, omCloud: 22,
    verify(r) {
      const errs = [];
      if (r.docLang !== 'ko') errs.push(`Expected docLang=ko, got ${r.docLang}`);
      return errs;
    }
  },
  {
    id: 'zh-hans-harbin-mobile',
    label: 'zh-Hans Mobile (390×844): Harbin 17px Mainland Simplified Chinese',
    query: '?lat=45.7567&lon=126.6424&lang=zh-Hans',
    lat: 45.7567, lon: 126.6424, tz: 'Asia/Shanghai', utcOff: 28800, rootPx: 17, lang: 'zh-Hans', vw: 390, vh: 844,
    nowMs: Date.UTC(2026, 11, 25, 14, 0, 0), kpNow: 2.0, bz: 0.2, speed: 420, ov: 5, hpi: 15, metCloud: 25, omCloud: 25,
    verify(r) {
      const errs = [];
      if (r.docLang !== 'zh-Hans') errs.push(`Expected docLang=zh-Hans, got ${r.docLang}`);
      if (r.locName && !r.locName.includes('哈尔滨')) errs.push(`Expected Simplified 哈尔滨, got "${r.locName}"`);
      return errs;
    }
  },
  {
    id: 'zh-hans-mohe-mobile',
    label: 'zh-Hans Mobile (390×844): Mohe 19px Mainland Simplified Chinese',
    query: '?lat=52.9718&lon=122.5362&lang=zh-Hans',
    lat: 52.9718, lon: 122.5362, tz: 'Asia/Shanghai', utcOff: 28800, rootPx: 19, lang: 'zh-Hans', vw: 390, vh: 844,
    nowMs: Date.UTC(2026, 11, 25, 14, 0, 0), kpNow: 5.0, bz: -8, speed: 550, ov: 50, hpi: 60, metCloud: 20, omCloud: 20,
    verify(r) {
      const errs = [];
      if (r.docLang !== 'zh-Hans') errs.push(`Expected docLang=zh-Hans, got ${r.docLang}`);
      return errs;
    }
  },
  {
    id: 'ja-desktop-1280-rail-menu',
    label: 'JA Desktop (1280×800): 5-locale #railLangMenu popover open/close',
    query: '?lat=69.6492&lon=18.9553&lang=ja',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 16, lang: 'ja', vw: 1280, vh: 800,
    nowMs: Date.UTC(2026, 11, 25, 21, 0, 0), kpNow: 4.0, bz: -5, speed: 510, ov: 45, hpi: 45, metCloud: 20, omCloud: 20,
    checkRailLangMenu: true,
    verify(r) {
      const errs = [];
      if (r.docLang !== 'ja') errs.push(`Expected docLang=ja, got ${r.docLang}`);
      if (!r.railLangMenuCheck?.ok) errs.push(`#railLangMenu popover failed: ${JSON.stringify(r.railLangMenuCheck)}`);
      return errs;
    }
  },
  {
    id: 'ko-desktop-1280',
    label: 'KO Desktop (1280×800): Korean sidebar + 50/50 Bento layout',
    query: '?lat=69.6492&lon=18.9553&lang=ko',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 16, lang: 'ko', vw: 1280, vh: 800,
    nowMs: Date.UTC(2026, 11, 25, 21, 0, 0), kpNow: 4.0, bz: -5, speed: 510, ov: 45, hpi: 45, metCloud: 20, omCloud: 20,
    verify(r) {
      const errs = [];
      if (r.docLang !== 'ko') errs.push(`Expected docLang=ko, got ${r.docLang}`);
      return errs;
    }
  },
  {
    id: 'zh-hans-mobile-red-picker',
    label: 'zh-Hans Mobile Red-Mode (390×844): #langPickerBar 5-pill custom bar',
    query: '?lat=69.6492&lon=18.9553&lang=zh-Hans',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 17, lang: 'zh-Hans', vw: 390, vh: 844, redMode: true,
    nowMs: Date.UTC(2026, 11, 25, 21, 0, 0), kpNow: 4.0, bz: -5, speed: 510, ov: 45, hpi: 45, metCloud: 20, omCloud: 20,
    checkMobileLangPicker: true,
    verify(r) {
      const errs = [];
      if (!r.mobileLangPickerRedCheck?.ok) errs.push(`#langPickerBar failed: ${JSON.stringify(r.mobileLangPickerRedCheck)}`);
      return errs;
    }
  },
  {
    id: 'hot-lang-switch-5way',
    label: '5-Way Live Hot Language Switch: zh → ja → ko → zh-Hans → en → zh (no reload)',
    query: '?lat=69.6492&lon=18.9553&lang=zh',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo', utcOff: 3600, rootPx: 17, lang: 'zh', vw: 390, vh: 844,
    nowMs: Date.UTC(2026, 11, 25, 21, 0, 0), kpNow: 4.0, bz: -5, speed: 510, ov: 45, hpi: 45, metCloud: 20, omCloud: 20,
    checkHotLangSwitch: true,
    verify(r) {
      const errs = [];
      const res = r.hotLangSwitch;
      if (!Array.isArray(res) || res.length !== 5) return [`Missing hotLangSwitch results: ${JSON.stringify(res)}`];
      const expectBcp = { ja: 'ja', ko: 'ko', 'zh-Hans': 'zh-Hans', en: 'en', zh: 'zh-Hant' };
      const expectLbl = { ja: '言語', ko: '언어', 'zh-Hans': '语言', en: 'Language', zh: '語言' };
      const expectVal = { ja: '日本語', ko: '한국어', 'zh-Hans': '简体中文', en: 'English', zh: '繁體中文' };
      const seenNav = new Set();
      for (const st of res) {
        if (!st.barWasOpen) errs.push(`Picker failed to open for ${st.code}`);
        if (!st.barClosed) errs.push(`Picker failed to close after selecting ${st.code}`);
        if (st.curLang !== expectBcp[st.code]) errs.push(`After switching to ${st.code}, docLang=${st.curLang} != ${expectBcp[st.code]}`);
        if (st.langLbl !== expectLbl[st.code]) errs.push(`After switching to ${st.code}, #langLblTxt=${st.langLbl} != ${expectLbl[st.code]}`);
        if (st.langVal !== expectVal[st.code]) errs.push(`After switching to ${st.code}, #langValTxt=${st.langVal} != ${expectVal[st.code]}`);
        seenNav.add(st.navHome);
      }
      if (res[0]?.preloadedUnusedCount !== 0) {
        errs.push(`Expected 0 unused locale packs on cold zh startup, got ${res[0]?.preloadedUnusedCount}`);
      }
      if (seenNav.size < 4) errs.push(`Expected distinct #navHome labels across 5 locales, got ${JSON.stringify([...seenNav])}`);
      return errs;
    }
  }
];

/** Shared responsive layout contract verifier for Desktop/iPad Landscape (>=1024px), Tablet Portrait, & iPhone Landscape */
function assertResponsiveLayout(r, { mode, expectedPills, checkEnSemicolon = false, checkRedMode = false, checkSeCircular = false, expectNoCam = false }) {
  const errs = [];
  const d = r.desktopCheck;
  if (!d) return ['Missing desktopCheck output'];
  if (!d.heroPanoramic) errs.push(`${mode}: Unified 50/50 Panoramic Hero failed`);
  if (expectedPills && d.pillLabels.some((p, i) => p.width < 16 || p.text !== expectedPills[i])) {
    errs.push(`${mode}: Header action pills mismatch: ${JSON.stringify(d.pillLabels)}`);
  }
  if (d.locRight >= d.toolsLeft - 6) {
    errs.push(`${mode}: Header clash (locRight=${d.locRight}, toolsLeft=${d.toolsLeft})`);
  }
  if (!d.topNavNoClash) {
    errs.push(`${mode}: Top segmented nav collided with header location or tools`);
  }
  if (!d.cityModalOk || !d.trustModalOk) {
    errs.push(`${mode}: Centered modal z-index/bounds/dedup failed (city=${d.cityModalOk}, trust=${d.trustModalOk})`);
  }
  if (!d.inertOk) {
    errs.push(`${mode}: Native inert background lock failed during modal open/close`);
  }
  if (d.tab2Overflow || d.tab3Overflow) {
    errs.push(`${mode}: Horizontal overflow (tab2=${d.tab2Overflow}, tab3=${d.tab3Overflow})`);
  }
  if (!d.hudHitTargetsOk) {
    errs.push(`${mode}: Standby HUD controls must maintain >=44px glove hit height`);
  }
  if (!d.hudNoOverlapStop) {
    errs.push(`${mode}: Standby HUD sensitivity row hit-box must not overlap destructive Stop button`);
  }
  if (expectNoCam && !d.noCamClass) {
    errs.push(`${mode}: Non-cam city must set .no-skycam class on #v-sat`);
  }
  if (mode === 'desktop') {
    if (!d.railVisible || d.railCityCount < 8) errs.push(`desktop: macOS sidebar invalid (visible=${d.railVisible}, cities=${d.railCityCount})`);
    if (!d.railStandbyActive) errs.push('desktop: #railStandbyBtn must sync .alert-on & aria-pressed="true" when Standby is active');
    if (d.navDisp !== 'none') errs.push(`desktop: Mobile bottom-nav must be hidden (display=${d.navDisp})`);
    if (!d.toolsHidden) errs.push('desktop: Duplicate .hdr-tools must be hidden when sidebar is active');
    if (!d.desktopBentoFlush) errs.push('desktop: Strict 50/50 Wave vs Outlook+EarlyWarning alignment failed');
    if (!d.tab2TwoCol || !d.tab3WallOk) errs.push(`desktop: Tab 2/3 layout failed (tab2=${d.tab2TwoCol}, tab3Wall=${d.tab3WallOk})`);
    if (!d.hudOk || !d.hudFourCol) errs.push(`desktop: 4-col Pure-OLED Standby HUD failed (ok=${d.hudOk}, fourCol=${d.hudFourCol}, bg=${d.hudBg})`);
  } else if (mode === 'phone-landscape') {
    if (d.railVisible) errs.push('phone-landscape: Desktop sidebar must stay hidden on phone landscape');
    if (checkSeCircular && !d.seIconCircular) errs.push('phone-landscape: Header icon buttons must remain circular (not squashed oval)');
    if (!d.navHorizontal || d.navTop > 24 || d.navHeight > 44) errs.push(`phone-landscape: Top segmented nav invalid (row=${d.navHorizontal}, top=${d.navTop}, h=${d.navHeight})`);
    if (!d.ipadBentoFlush) errs.push('phone-landscape: Bottom 50/50 Bento row must align equal height');
    if (!d.tab2TwoCol || !d.tab3WallOk) errs.push(`phone-landscape: Tab 2/3 2-col layout failed (tab2=${d.tab2TwoCol}, tab3Wall=${d.tab3WallOk})`);
    if (!d.hudOk || !d.hudFourCol) errs.push(`phone-landscape: 4-col Pure-OLED Standby HUD failed (ok=${d.hudOk}, fourCol=${d.hudFourCol}, bg=${d.hudBg})`);
    if (d.hudScrollOverflow > 2) errs.push(`phone-landscape: Standby HUD must fit zero-scroll (overflow=${d.hudScrollOverflow}px)`);
  } else {
    if (d.railVisible) errs.push('tablet: Desktop sidebar must stay hidden on portrait tablet');
    if (checkSeCircular && !d.seIconCircular) errs.push('tablet: Header icon buttons must remain circular');
    if (!d.ipadBentoFlush) errs.push('tablet: Bottom 3-Night & Early-Warning Bento row must align equal height');
    if (!d.navHorizontal || d.navTop > 28) errs.push(`tablet: Apple iPadOS 18 segmented nav must dock at top (row=${d.navHorizontal}, navTop=${d.navTop})`);
    if (!d.hudOk) errs.push(`tablet: Standby HUD failed (bg=${d.hudBg})`);
  }
  if (checkEnSemicolon && (r.energyBanner.includes('—') || !r.energyBanner.includes('; '))) {
    errs.push(`EN solar-wind banner must use natural semicolon (no em-dash), got "${r.energyBanner}"`);
  }
  if (checkRedMode) {
    if (!d.redModeOn) errs.push('Red Mode failed to activate body.red-mode');
    if (mode === 'desktop') {
      const parseRgb = (s) => (s.match(/\d+/g) || []).slice(0, 3).map(Number);
      const [rr, rg, rb] = parseRgb(d.railBg);
      const [ar, ag, ab] = parseRgb(d.railOnBg);
      if (!(rr > rb && rb <= 10 && rg <= 10)) errs.push(`Red-mode sidebar leaked non-red color: ${d.railBg}`);
      if (!(ar > 200 && ab < 60 && ar > ab * 4)) errs.push(`Red-mode active sidebar item leaked non-red color: ${d.railOnBg}`);
    }
  }
  if (r.issues.length) errs.push(...r.issues);
  return errs;
}

const indexHtmlRaw = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const BATCH_SIZE = 6;
const BATCHES = [];
for (let i = 0; i < SCENARIOS.length; i += BATCH_SIZE) {
  BATCHES.push(SCENARIOS.slice(i, i + BATCH_SIZE));
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  if (u.pathname === '/harness') {
    const batchIdx = Number(u.searchParams.get('batch') || '0');
    const batchScenarios = BATCHES[batchIdx] || [];
    const frames = batchScenarios.map(sc => {
      const sep = sc.query.startsWith('?') ? '&' : '?';
      return `<iframe src="/e2e${sc.query}${sep}id=${encodeURIComponent(sc.id)}" width="${sc.vw || 390}" height="${sc.vh || 844}"></iframe>`;
    }).join('\n');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>E2E Harness Batch ${batchIdx}</title>
<script>window.__E2E_RESULTS__ = {}; window.__E2E_ERRORS__ = [];</script></head><body>${frames}
<script>
let tries = 0;
function pollDone() {
  tries++;
  if (Object.keys(window.__E2E_RESULTS__).length >= ${batchScenarios.length} || tries > 320) {
    const pre = document.createElement('pre');
    pre.id = '__E2E_ALL__';
    pre.textContent = JSON.stringify({ results: window.__E2E_RESULTS__, errors: window.__E2E_ERRORS__ });
    document.body.appendChild(pre);
    return;
  }
  setTimeout(pollDone, 50);
}
setTimeout(pollDone, 120);
</script></body></html>`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }
  if (u.pathname === '/e2e') {
    const id = u.searchParams.get('id');
    const sc = SCENARIOS.find(s => s.id === id);
    if (!sc) { res.writeHead(404); res.end('unknown scenario'); return; }
    // Restrict img/frame to local origin ONLY and disable infinite CSS animations so virtual-time settles immediately
    const localCsp = `<meta http-equiv="Content-Security-Policy" content="default-src 'self' 'unsafe-inline' data:; img-src 'self' data:; frame-src 'self'; connect-src 'self';"><style>*,*::before,*::after{animation:none!important;transition:none!important;}</style>`;
    const html = indexHtmlRaw
      .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/i, localCsp)
      .replace('<script type="module" src="src/app.js"></script>', `${buildInterceptorScript(sc)}\n  <script type="module" src="src/app.js"></script>`);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }
  const rel = u.pathname === '/' ? 'index.html' : u.pathname.replace(/^\/+/, '');
  const full = path.resolve(ROOT, rel);
  if (!full.startsWith(ROOT) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  const ext = path.extname(full);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'public, max-age=300' });
  fs.createReadStream(full).pipe(res);
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();

console.log('=== NORDIC AURORA RADAR — REAL-APP E2E HEADLESS BROWSER SUITE ===');
let totalFails = 0;

try {
  const results = {};
  const allErrors = [];
  async function runBatch(b) {
    let lastErr;
    for (const budget of [22000, 32000]) {
      try {
        const { stdout: dom } = await execFileAsync(chrome, [
          '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
          '--disable-extensions', '--disable-background-networking', '--no-first-run', '--disable-sync',
          '--window-size=1400,1100', `--virtual-time-budget=${budget}`, '--dump-dom',
          `http://127.0.0.1:${port}/harness?batch=${b}`
        ], { encoding: 'utf8', timeout: 45000, maxBuffer: 25 * 1024 * 1024 });

        const m = dom.match(/<pre id="__E2E_ALL__">([\s\S]*?)<\/pre>/);
        if (!m) throw new Error(`E2E harness batch ${b} did not emit __E2E_ALL__ (domLen=${dom.length}, tail=${dom.slice(-240)})`);
        const decoded = m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"');
        const parsed = JSON.parse(decoded);
        const resObj = parsed.results || parsed;
        if (Object.keys(resObj).length < BATCHES[b].length && budget < 32000) {
          throw new Error(`Incomplete batch ${b}: got ${Object.keys(resObj).length}/${BATCHES[b].length}`);
        }
        Object.assign(results, resObj);
        if (parsed.errors?.length) allErrors.push(...parsed.errors);
        return;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  }
  for (let b = 0; b < BATCHES.length; b++) {
    await runBatch(b);
  }
  if (allErrors.length) console.log('Page errors:', allErrors);

  for (const sc of SCENARIOS) {
    const data = results[sc.id];
    if (!data) {
      totalFails++;
      console.log(`[FAIL] ${sc.label}\n    ⚠ Scenario did not emit result`);
      continue;
    }
    // Enforce universal DOM invariants across EVERY scenario (deduped with scenario-specific checks)
    const errs = Array.from(new Set([...sc.verify(data), ...(data.issues || [])]));
    if (errs.length) {
      totalFails += errs.length;
      console.log(`[FAIL (${errs.length})] ${sc.label}`);
      for (const e of errs) console.log(`    ⚠ ${e}`);
    } else {
      console.log(`[PASS] ${sc.label}`);
    }
  }
} finally {
  server.close();
}

// Atomic Service Worker Shell & Asset Manifest Integrity Check
{
  const swErrs = [];
  const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const cacheM = swSrc.match(/CACHE_NAME\s*=\s*'([^']+)'/);
  if (!cacheM) swErrs.push('sw.js missing CACHE_NAME');
  const assetsM = swSrc.match(/SHELL_ASSETS\s*=\s*\[([\s\S]*?)\];/);
  if (!assetsM) {
    swErrs.push('sw.js missing SHELL_ASSETS array');
  } else {
    const entries = [...assetsM[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
    for (const rel of entries) {
      if (rel === './') continue;
      const diskPath = path.resolve(ROOT, rel.replace(/^\.\//, ''));
      if (!fs.existsSync(diskPath) || fs.statSync(diskPath).size === 0) {
        swErrs.push(`SHELL_ASSETS missing or empty on disk: ${rel}`);
      }
    }
    const srcFiles = fs.readdirSync(path.join(ROOT, 'src')).filter(f => f.endsWith('.js'));
    for (const sf of srcFiles) {
      if (!entries.includes(`./src/${sf}`)) {
        swErrs.push(`src/${sf} not listed in sw.js SHELL_ASSETS`);
      }
    }
  }
  if (!swSrc.includes("cache.match('./index.html')")) {
    swErrs.push('sw.js must serve root ./index.html atomically from CACHE_NAME');
  }
  if (swErrs.length) {
    totalFails += swErrs.length;
    console.log(`[FAIL (${swErrs.length})] Atomic SW Shell & Asset Manifest Integrity (${cacheM?.[1] || 'unknown'})`);
    for (const e of swErrs) console.log(`    ⚠ ${e}`);
  } else {
    console.log(`[PASS] Atomic SW Shell & Asset Manifest Integrity (${cacheM[1]})`);
  }
}

console.log(`\nTotal real-app E2E issues across ${SCENARIOS.length} scenarios + SW integrity: ${totalFails}`);
process.exit(totalFails > 0 ? 1 : 0);
