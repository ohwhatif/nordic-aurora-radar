import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as engine from '../src/aurora-engine.js';
import * as charts from '../src/charts.js';
import * as storage from '../src/storage.js';
import * as dataClient from '../src/data-client.js';
import * as copyFmt from '../src/copy-formatters.js';
import * as shareCard from '../src/share-card.js';
import { evaluateHistoricalBenchmark, evaluateAstronomyBenchmark } from './benchmark.mjs';

const api = { ...engine, ...charts };
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const allSrcRelFiles = () => fs.readdirSync(path.join(ROOT, 'src')).filter(f => f.endsWith('.js')).sort().map(f => `src/${f}`);

test('1. Solar elevation astronomy matches equinox, midnight sun, and polar night', () => {
  const midnightSun = api.computeSolarElevation(new Date('2026-06-21T00:00:00Z'), 69.97, 23.27);
  assert.ok(midnightSun > 3 && midnightSun < 7, `Expected Alta midnight sun 3..7°, got ${midnightSun}`);

  const polarNight = api.computeSolarElevation(new Date('2026-12-21T11:00:00Z'), 69.97, 23.27);
  assert.ok(polarNight < -2 && polarNight > -6, `Expected Alta polar night noon -6..-2°, got ${polarNight}`);

  const eqNoon = api.computeSolarElevation(new Date('2026-03-20T12:07:00Z'), 0, 0);
  assert.ok(eqNoon > 89, `Expected equator equinox noon >89°, got ${eqNoon}`);
});

test('2. Lunar phase, elevation, and Krisciunas-Schaefer opposition surge illuminance', () => {
  const fullMoon = api.getMoonState(new Date('2026-11-24T14:53:00Z'), 69.97, 23.27);
  assert.ok(fullMoon.pct >= 98, `Expected Full Moon >=98%, got ${fullMoon.pct}`);

  const newMoon = api.getMoonState(new Date('2026-11-09T07:02:00Z'), 69.97, 23.27);
  assert.ok(newMoon.pct <= 2, `Expected New Moon <=2%, got ${newMoon.pct}`);
  if (!newMoon.up) assert.equal(newMoon.effMoonPct, 0);

  // Quarter moon (~50% illuminated) has only ~9% of Full Moon lux due to opposition surge
  const quarter = api.getMoonState(new Date('2026-11-17T06:00:00Z'), 0, 0);
  assert.ok(quarter.pct >= 40 && quarter.pct <= 60, `Quarter moon pct=${quarter.pct}`);
  assert.ok(quarter.effMoonPct <= 18, `Quarter moon effMoonPct should reflect opposition surge (<=18%), got ${quarter.effMoonPct}`);
});

test('3. Layered cloud occlusion handles cirrus, fog, and total-cloud cap', () => {
  assert.equal(api.computeEffectiveCloud(0, 0, 0, 0), 0);
  assert.equal(api.computeEffectiveCloud(100, 0, 0, 0), 100);
  assert.equal(api.computeEffectiveCloud(0, 0, 100, 0), 30);
  assert.equal(api.computeEffectiveCloud(0, 0, 0, 100), 100);
  assert.equal(api.computeEffectiveCloud(50, 50, 0, 0), 75);
  // Strict physical maximum-random overlap cap on cloud layers (no legacy +8% overshoot)
  assert.equal(api.computeEffectiveCloud(90, 90, 0, 0, 20), 20);
  // Continuous precipitation occlusion starting at 0.05 mm/h + probabilistic fog×precip union outside cloud cap
  assert.equal(api.computeEffectiveCloud(0, 0, 0, 0, 0, 0.05), 0);
  const pLight = api.computeEffectiveCloud(0, 0, 0, 0, 0, 0.1);
  const pMod = api.computeEffectiveCloud(0, 0, 0, 0, 0, 0.5);
  const pHeavy = api.computeEffectiveCloud(0, 0, 0, 0, 0, 1.5);
  assert.ok(pLight > 0 && pLight < 15, `0.1 mm/h should ramp smoothly without cliff, got ${pLight}`);
  assert.ok(pLight < pMod && pMod < pHeavy && pHeavy <= 85, `Expected smooth monotonic precip ramp: ${pLight} < ${pMod} < ${pHeavy}`);
  const fogOnly = api.computeEffectiveCloud(0, 0, 0, 50, 0, 0);
  const fogAndPrecip = api.computeEffectiveCloud(0, 0, 0, 50, 0, 0.5);
  assert.ok(fogAndPrecip > Math.max(fogOnly, pMod), `Fog (${fogOnly}) + precip (${pMod}) must combine probabilistically: ${fogAndPrecip}`);
});

test('4. IGRF-14 / AACGM geomagnetic latitude, NH+SH MLT, and Kp thresholds', () => {
  const alta = api.computeGeomagneticLat(69.97, 23.27);
  const oslo = api.computeGeomagneticLat(59.91, 10.75);
  const taipei = api.computeGeomagneticLat(25.03, 121.56);
  const hobart = api.computeGeomagneticLat(-42.88, 147.33);
  const capeTown = api.computeGeomagneticLat(-33.92, 18.42);

  const minneapolis = api.computeGeomagneticLat(44.98, -93.27);
  const winnipeg = api.computeGeomagneticLat(49.90, -97.14);
  const london = api.computeGeomagneticLat(51.51, -0.13);

  assert.ok(alta > 65 && alta < 70, `Alta magLat=${alta}`);
  assert.ok(oslo > 56 && oslo < 61, `Oslo magLat=${oslo}`);
  assert.ok(taipei > 13 && taipei < 20, `Taipei magLat=${taipei}`);
  assert.ok(hobart < -52 && hobart > -55, `Hobart IGRF-14 Apex-110 lat=${hobart}`);
  assert.ok(capeTown < -40 && capeTown > -44, `Cape Town true IGRF-14 Apex-110 lat=${capeTown} (must unblock G5)`);
  // Non-dipole Hudson Bay / North Atlantic multipoles verified vs AACGMv2
  assert.ok(minneapolis > 53 && minneapolis < 55, `Minneapolis IGRF-14 Apex-110 lat=${minneapolis}`);
  assert.ok(winnipeg > 57.5 && winnipeg < 59.5, `Winnipeg IGRF-14 Apex-110 lat=${winnipeg}`);
  assert.ok(london > 46.5 && london < 48.5, `London IGRF-14 Apex-110 lat=${london}`);
  // Continuous across equator (zero jump at lat = 0)
  assert.ok(Math.abs(api.computeGeomagneticLat(0.01, 15) - api.computeGeomagneticLat(-0.01, 15)) < 0.5);

  assert.equal(api.requiredKpForMagLat(Math.abs(alta)), 0);
  assert.ok(api.requiredKpForMagLat(Math.abs(oslo)) >= 3);
  assert.equal(api.requiredKpForMagLat(Math.abs(taipei)), 9);

  const mltN = api.computeMLT(new Date('2026-11-23T22:00:00Z'), 69.97, 23.27);
  const mltS = api.computeMLT(new Date('2026-11-23T14:00:00Z'), -42.88, 147.33);
  assert.ok(mltN >= 0 && mltN < 24, `NH MLT out of range: ${mltN}`);
  assert.ok(mltS >= 0 && mltS < 24, `SH MLT out of range: ${mltS}`);
  // Hobart (UTC+10/11) at 14:00 UTC is local midnight (~00:00-01:00 MLT)
  assert.ok(mltS >= 22 || mltS <= 3, `Hobart 14:00Z should be near magnetic midnight, got MLT=${mltS}`);
});

test('5. Solar wind coupling, dynamic pressure, shock detector, wind chill, and extreme CME L1 ETA', () => {
  assert.equal(api.computeNewellCoupling(500, 0, 5), 0);
  const nwWeak = api.computeNewellCoupling(400, 0, -2);
  const nwStrong = api.computeNewellCoupling(650, 0, -8);
  assert.ok(nwStrong > nwWeak * 4);

  const pdyn = api.computeDynamicPressure(500, 10);
  assert.ok(Math.abs(pdyn - 4.18) < 0.05, `Expected ~4.18 nPa, got ${pdyn}`);

  const calmWind = [{ time_tag: '2026-11-23T21:00:00', speed: 350, density: 4 }, { time_tag: '2026-11-23T21:05:00', speed: 360, density: 4.5 }];
  assert.equal(api.detectPressureShock(calmWind).active, false);
  const shockWind = [{ time_tag: '2026-11-23T21:00:00', speed: 350, density: 4 }, { time_tag: '2026-11-23T21:05:00', speed: 600, density: 12 }];
  assert.equal(api.detectPressureShock(shockWind).active, true);

  assert.equal(api.computeWindChill(15, 10), 15);
  assert.ok(api.computeWindChill(-10, 10) < -18);

  // L1 ETA supports extreme CMEs (1800 km/s -> 13 min, NOT cliff back to 45 min!)
  assert.ok(api.computeL1EtaMin(700) < api.computeL1EtaMin(350));
  assert.ok(api.computeL1EtaMin(1800) <= 15 && api.computeL1EtaMin(1800) >= 8, `Expected 1800 km/s ETA 8..15m, got ${api.computeL1EtaMin(1800)}`);
  assert.equal(api.computeL1EtaMin(50), 45);
});

test('6. NOAA 1-minute Kp parser skips provisional trailing 0Z placeholders without breaking true 0.00', () => {
  const liveLike = [
    { time_tag: '2026-11-23T21:44:00', estimated_kp: 0.33, kp: '0P' },
    { time_tag: '2026-11-23T21:45:00', estimated_kp: 0.33, kp: '0P' },
    { time_tag: '2026-11-23T21:46:00', estimated_kp: 0, kp: '0Z' },
    { time_tag: '2026-11-23T21:47:00', estimated_kp: 0, kp: '0Z' },
    { time_tag: '2026-11-23T21:48:00', estimated_kp: 0, kp: '0Z' }
  ];
  assert.equal(api.parseLatestKp(liveLike).kp, 0.33);

  const stormLike = [
    { time_tag: '2026-11-23T21:00:00', estimated_kp: 5.33, kp: '5P' },
    { time_tag: '2026-11-23T21:01:00', estimated_kp: 0, kp: '0Z' },
    { time_tag: '2026-11-23T21:02:00', estimated_kp: 0, kp: '0Z' }
  ];
  assert.equal(api.parseLatestKp(stormLike).kp, 5.33);

  const trueZero = [1, 2, 3, 4, 5, 6].map(i => ({ time_tag: `2026-11-23T21:0${i}:00`, estimated_kp: 0, kp: '0Z' }));
  assert.equal(api.parseLatestKp(trueZero).kp, 0);

  const kp3h = [
    { time_tag: '2026-11-23T15:00:00', Kp: 1.67 },
    { time_tag: '2026-11-23T18:00:00', Kp: 0.67 }
  ];
  assert.equal(api.parseLatestKp(kp3h).kp, 0.67);
});

test('7. NOAA mag, wind, Kp forecast, OVATION, HPI, and GOES parsers filter bad/fill values and Safari timestamps', () => {
  // Safari-safe UTC parsing with space separator
  assert.equal(api.parseUtcMs('2026-11-23 21:51:00'), Date.parse('2026-11-23T21:51:00Z'));

  const magRows = [
    { time_tag: '2026-11-23T21:51:00', active: true, bz_gsm: -4.2, by_gsm: 1.1, bt: 5.0 },
    { time_tag: '2026-11-23T21:50:00', active: false, bz_gsm: 9.9, by_gsm: 0, bt: 9.9 },
    { time_tag: '2026-11-23T21:49:00', active: true, bz_gsm: -999.9, by_gsm: -999.9, bt: -999.9 },
    { time_tag: '2026-11-23T21:48:00', active: true, bz_gsm: -2.0, by_gsm: 0.5, bt: 3.1 }
  ];
  const parsedMag = api.parseMagSeries(magRows, 10);
  assert.equal(parsedMag.length, 2);
  assert.equal(parsedMag[0].bz, -2.0);
  assert.equal(parsedMag[1].bz, -4.2);

  const windRows = [
    { time_tag: '2026-11-23T21:51:00', active: true, proton_speed: 450, proton_density: 6.2 },
    { time_tag: '2026-11-23T21:50:00', active: true, proton_speed: -999.9, proton_density: -999.9 },
    { time_tag: '2026-11-23T21:49:00', active: true, proton_speed: 0, proton_density: 5 },
    { time_tag: '2026-11-23T21:48:00', active: false, proton_speed: 800, proton_density: 20 }
  ];
  const parsedWind = api.parseWindSeries(windRows, 10);
  assert.equal(parsedWind.length, 1);
  assert.equal(parsedWind[0].speed, 450);

  const fcObj = api.parseKpForecast([{ time_tag: '2026-11-23T21:00:00', kp: 2.33, observed: 'predicted' }]);
  assert.equal(fcObj.length, 1);
  assert.equal(fcObj[0].kp, 2.33);
  const fcArr = api.parseKpForecast([['time_tag', 'kp', 'observed'], ['2026-11-23 21:00:00', '3.00', 'predicted']]);
  assert.equal(fcArr.length, 1);
  assert.equal(fcArr[0].kp, 3);

  const ov = { coordinates: [[338, 64, 18], [0, 70, 22], [147, -43, 5]] };
  assert.equal(api.lookupOvationProb(ov, 64.14, -21.94), 18);
  assert.equal(api.lookupOvationProb(ov, 70.0, -0.1), 22);
  assert.equal(api.lookupOvationProb(ov, -42.88, 147.33), 5);

  const hpiTxt = '# comment\n2026-11-23_21:50  2026-11-23_23:07  28  19\n';
  assert.equal(api.parseHemiPower(hpiTxt, 69.97).gw, 28);
  assert.equal(api.parseHemiPower(hpiTxt, -45.0).gw, 19);

  const goesRows = [
    { time_tag: '2026-11-23T21:30:00Z', Hp: 80, arcjet_flag: false },
    { time_tag: '2026-11-23T21:35:00Z', Hp: 82, arcjet_flag: false },
    { time_tag: '2026-11-23T21:40:00Z', Hp: 85, arcjet_flag: false },
    { time_tag: '2026-11-23T21:45:00Z', Hp: 90, arcjet_flag: false },
    { time_tag: '2026-11-23T21:48:00Z', Hp: 999, arcjet_flag: true },
    { time_tag: '2026-11-23T21:50:00Z', Hp: 100, arcjet_flag: false }
  ];
  const sub = api.parseGoesSubstorm(goesRows);
  assert.ok(sub.jumpNt >= 18 && sub.active === true);
});

test('8. MET Norway cloud_area_fraction cap & exact-hour boundary + Open-Meteo unixtime & half-hour TZ alignment', () => {
  const metMock = {
    properties: {
      timeseries: [
        { time: '2026-11-23T20:00:00Z', data: { instant: { details: { air_temperature: -5, cloud_area_fraction_low: 80, cloud_area_fraction: 80 } } } },
        { time: '2026-11-23T21:00:00Z', data: { instant: { details: { air_temperature: -3, cloud_area_fraction_low: 55, cloud_area_fraction_medium: 55, cloud_area_fraction_high: 40, cloud_area_fraction: 60 } } } },
        { time: '2026-11-23T22:00:00Z', data: { instant: { details: { air_temperature: -2, cloud_area_fraction_low: 20, cloud_area_fraction: 20 } } } }
      ]
    }
  };
  const metHrs = api.parseMetNorwayHourly12(metMock, 69.97, 23.27, 'Europe/Oslo', new Date('2026-11-23T21:00:00.000Z'));
  assert.equal(metHrs[0].time, '22:00');
  // Without totalCap, random overlap(55,55,40) = 82%; with totalCap=60, capped to <= 68%!
  assert.ok(metHrs[0].block <= 68, `MET Norway cloud should be capped by cloud_area_fraction, got ${metHrs[0].block}`);

  // Open-Meteo half-hour timezone ISO mode (Adelaide +10:30)
  const omIso = {
    time: ['2026-11-24T00:00', '2026-11-24T01:00'],
    cloud_cover_low: [10, 20], cloud_cover_mid: [0, 0], cloud_cover_high: [0, 0],
    cloud_cover: [10, 20], precipitation: [0, 0], temperature_2m: [18, 17], wind_speed_10m: [10, 10]
  };
  const omHrsIso = api.parseOpenMeteoHourly12(omIso, -34.93, 138.6, 'Australia/Adelaide', new Date('2026-11-23T13:45:00Z'), 37800);
  assert.equal(omHrsIso[0].time, '00:00');
  assert.equal(omHrsIso[0].dtMs, Date.parse('2026-11-23T14:00:00Z'));
  assert.equal(omHrsIso[0].isDay, false);

  // Open-Meteo DST-proof Unix timestamp mode (timeformat=unixtime)
  const t0Sec = Math.floor(Date.parse('2026-11-23T21:00:00Z') / 1000);
  const omUnix = {
    time: [t0Sec - 3600, t0Sec, t0Sec + 3600],
    cloud_cover_low: [80, 15, 25], cloud_cover_mid: [0, 0, 0], cloud_cover_high: [0, 0, 0],
    cloud_cover: [80, 15, 25], precipitation: [0, 0, 0], temperature_2m: [2, 1, 0], wind_speed_10m: [10, 10, 10]
  };
  const omHrsUnix = api.parseOpenMeteoHourly12(omUnix, 64.15, -21.94, 'Atlantic/Reykjavik', new Date('2026-11-23T21:10:00Z'));
  assert.equal(omHrsUnix[0].time, '21:00');
  assert.equal(omHrsUnix[0].block, 15);
});

test('9. Aurora scoring invariants, monotonicity, and zero contradiction with hourly forecast & verdict', () => {
  const taipei = api.computeAuroraScore({ lat: 25.03, lon: 121.56, cloudNow: 0, sunAlt: -30, bz: -10, speed: 600, kp: 6, ovation: 0 });
  assert.equal(taipei.total, 0);
  assert.equal(taipei.outOfZone, 'low-lat');

  const daylight = api.computeAuroraScore({ lat: 69.97, lon: 23.27, cloudNow: 0, sunAlt: 5, bz: -10, speed: 600, kp: 6, ovation: 80 });
  assert.equal(daylight.total, 0);
  assert.equal(daylight.isTooBright, true);

  const cloudy = api.computeAuroraScore({ lat: 69.97, lon: 23.27, cloudNow: 85, sunAlt: -25, bz: -6, speed: 550, kp: 4, ovation: 55, hpiGw: 50 });
  const clear = api.computeAuroraScore({ lat: 69.97, lon: 23.27, cloudNow: 10, sunAlt: -25, bz: -6, speed: 550, kp: 4, ovation: 55, hpiGw: 50 });
  const quiet = api.computeAuroraScore({ lat: 69.97, lon: 23.27, cloudNow: 10, sunAlt: -25, bz: 2, speed: 320, kp: 0.33, ovation: 10, hpiGw: 12 });
  assert.ok(clear.total > cloudy.total);
  assert.ok(clear.total > quiet.total);
  assert.ok(clear.total >= 65 && clear.total <= 99);

  const nowMs = Date.parse('2026-11-23T22:00:00Z');
  const hrs = [
    { time: '23:00', dtMs: nowMs, block: 10, clear: 90, txt: '🌟 晴', temp: -4, windMs: 3, windChill: -8, isDay: false, sunAlt: -35 },
    { time: '00:00', dtMs: nowMs + 3600000, block: 10, clear: 90, txt: '🌟 晴', temp: -4, windMs: 3, windChill: -8, isDay: false, sunAlt: -38 }
  ];
  const hero = api.computeAuroraScore({
    lat: 69.97, lon: 23.27, cloudNow: 10, sunAlt: -35,
    bz: -7, speed: 580, kp: 4, ovation: 60, hpiGw: 55, newell: 8500,
    mlt: api.computeMLT(new Date(nowMs), 69.97, 23.27),
    effMoonPct: api.getMoonState(new Date(nowMs), 69.97, 23.27).effMoonPct
  });
  const fc12 = api.scoreHourlyForecast12(hrs, {
    lat: 69.97, lon: 23.27, kpForecast: [], fallbackKp: 4, ovation: 60, hpiGw: 55,
    bz: -7, speed: 580, newell: 8500
  });
  assert.equal(fc12.hours[0].score, hero.total, 'Hour-0 forecast score must match hero score');

  const hobart = api.computeAuroraScore({ lat: -42.88, lon: 147.33, cloudNow: 10, sunAlt: -25, bz: 0, speed: 350, kp: 1, ovation: 0 });
  assert.equal(hobart.outOfZone, 'need-storm');
  assert.equal(hobart.grade, '🌍 極光帶偏南');
  assert.equal(api.tGrade(hobart.grade, 'en'), 'Needs storm');
  const vHobartEn = api.evaluateVerdict({ lat: -42.88, lon: 147.33, bestDark: hrs[0], kp: 1, scoreObj: hobart, lang: 'en' });
  const vHobartZh = api.evaluateVerdict({ lat: -42.88, lon: 147.33, bestDark: hrs[0], kp: 1, scoreObj: hobart, lang: 'zh' });
  assert.match(vHobartEn.title, /south/i);
  assert.match(vHobartZh.title, /更南邊/);

  for (const sc of [taipei, daylight, cloudy, clear, quiet, hobart]) {
    assert.ok(api.tGrade(sc.grade, 'en') !== sc.grade, `Missing English tGrade for ${sc.grade}`);
    const vZh = api.evaluateVerdict({ lat: 69.97, lon: 23.27, bestDark: hrs[0], kp: 2, scoreObj: sc, lang: 'zh' });
    const vEn = api.evaluateVerdict({ lat: 69.97, lon: 23.27, bestDark: hrs[0], kp: 2, scoreObj: sc, lang: 'en' });
    assert.ok(vZh.title && vZh.lead && vEn.title && vEn.lead);
  }
});

test('10. Solar wind trend banner aligns with Newell chart energy zone', () => {
  const series = Array.from({ length: 40 }, (_, i) => ({
    time_tag: `2026-11-23T21:${String(i).padStart(2, '0')}:00`,
    bz: -3.5, by: 1.0, bt: 3.6
  }));
  const bal = api.computeBallisticCoupling(series, 700);
  const lastE = bal.energy120[bal.energy120.length - 1];
  assert.ok(lastE >= 62, `Expected Active zone >=62, got ${lastE}`);
  const trendZh = api.summarizeEnergyTrend(series, 700, bal, 'zh');
  const trendEn = api.summarizeEnergyTrend(series, 700, bal, 'en');
  assert.equal(trendZh.good, true);
  assert.equal(trendEn.good, true);
  assert.match(trendZh.text, /活躍區/);
  assert.match(trendEn.text, /Active zone/);
});

test('11. All 10 NORDIC_CORRIDORS are winter-open, land-safe, unique, fit SVG wedges, and stay west of Russian border', () => {
  assert.equal(api.NORDIC_CORRIDORS.length, 10);
  const validKeys = new Set(['E', 'N', 'S', 'W']);
  for (const c of api.NORDIC_CORRIDORS) {
    assert.ok(c.pts.length >= 2 && c.pts.length <= 4, `Expected 2..4 winter-open corridors, got ${c.pts.length}`);
    const keys = c.pts.map(p => p.key);
    assert.equal(new Set(keys).size, keys.length, 'Duplicate cardinal keys in corridor');
    for (const p of c.pts) {
      assert.ok(validKeys.has(p.key), `Invalid cardinal key ${p.key}`);
      assert.ok(Number.isFinite(p.lat) && Number.isFinite(p.lon));
      assert.ok(Number.isFinite(p.roadKm) && p.roadKm > 0, `Missing verified roadKm on ${p.label}`);
      assert.ok(p.lon <= 30.85, `Point ${p.label} lon=${p.lon} crosses Russian border`);
      assert.equal(p.isOcean, false);
      const shortName = p.label.replace(/^往[東西南北]+\s*/, '');
      assert.ok(shortName.length <= 13, `Radar wedge label too long (${shortName.length}): ${shortName}`);
    }
  }
});

test('12. All SVG builders produce clean markup with strictly uniform X-axis intervals', () => {
  const sky = api.buildSkySceneSVG({ cloudPct: 40, auroraScore: 55, moonUp: true, moonPct: 70, isTooBright: false });
  assert.ok(sky.includes('<rect') && !sky.includes('NaN') && !sky.includes('undefined'));

  const series = Array.from({ length: 120 }, (_, i) => {
    const t = new Date(Date.parse('2026-11-23T20:00:00Z') + i * 60000);
    return { time_tag: t.toISOString().slice(0, 19), bz: i > 80 ? -5 : -1, by: 1 };
  });
  const bal = api.computeBallisticCoupling(series, 400);
  const bzSvg = api.buildBzChartSVG(series, 'Europe/Oslo', 400, bal, 'zh');
  assert.ok(bzSvg.includes('<polyline') && !bzSvg.includes('NaN') && !bzSvg.includes('undefined'));
  const bzTicks = [...bzSvg.matchAll(/<text[^>]*y="150"[^>]*>(\d{2}:\d{2})<\/text>/g)].map(m => m[1]);
  assert.deepEqual(bzTicks, ['22:30', '23:00', '23:30'], `Expected uniform 30-min ticks, got ${JSON.stringify(bzTicks)}`);
  assert.equal(api.utcTagToLocalHM('2026-11-23T20:59:00', 'Europe/Oslo', 60), '22:59');

  const hrs = Array.from({ length: 12 }, (_, i) => ({
    time: `${String((22 + i) % 24).padStart(2, '0')}:00`,
    clear: i === 3 ? 90 : 50, block: i === 3 ? 10 : 50,
    score: i === 3 ? 72 : 30, temp: -2, isDay: false
  }));
  const waveSvg = api.buildSkyWaveSVG(hrs, hrs[3], 5, 'zh');
  assert.ok(waveSvg.includes('class="sc-bar"') && !waveSvg.includes('<polyline') && !waveSvg.includes('NaN') && !waveSvg.includes('undefined'));
  const waveTicks = [...waveSvg.matchAll(/<text[^>]*y="148"[^>]*>(\d{2}:\d{2})<\/text>/g)].map(m => m[1]);
  assert.deepEqual(waveTicks, ['22:00', '00:00', '02:00', '04:00', '06:00', '08:00']);

  const dirs = [
    { key: 'here', label: '📍 目前位置', lat: 69.97, lon: 23.27, avg3h: 80, isOcean: false },
    { key: 'N', label: '往東北 Skaidi', lat: 70.43, lon: 24.50, avg3h: 25, isOcean: false },
    { key: 'E', label: '往東 Lakselv', lat: 70.05, lon: 24.97, avg3h: 50, isOcean: false },
    { key: 'S', label: '往南 Kautokeino', lat: 69.01, lon: 23.04, avg3h: 70, isOcean: false },
    { key: 'W', label: '往西 Burfjord', lat: 69.94, lon: 22.05, avg3h: 90, isOcean: false }
  ];
  const radarSvg = api.buildCompassRadarSVG(dirs, { lat: 69.97, lon: 23.27 }, 'zh');
  assert.ok(radarSvg.includes('Skaidi') && !radarSvg.includes('NaN') && !radarSvg.includes('undefined'));
});

test('13. Wording consistency audit across all source files: zero awkward legacy labels remain', () => {
  const forbidden = ['此刻抵地', '已抵地球', '天空清朗', '看見指數', '天黑暗空', '貼LINE', '極光視覺', '視覺總覽', '熱呼呼的晚餐'];
  const files = ['index.html', 'src/aurora-engine.js', 'src/charts.js', 'src/app.js'];
  for (const rel of files) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    for (const term of forbidden) {
      assert.ok(!content.includes(term), `Legacy awkward term "${term}" appears in ${rel}`);
    }
  }
});

// Note: Live API end-to-end smoke tests (previously Test 14) now live in tests/live-smoke.test.mjs
// so offline unit-test runs report 0 skipped tests and CI live-api-health runs the expanded suite.

test('15. 50-city global regression test: zero G1/G4 false negatives and accurate daylight/hemisphere gates', () => {
  const CITIES = [
    ['Alta', 69.97, 23.27, 'oval'], ['Tromso', 69.65, 18.96, 'oval'], ['Lofoten', 68.23, 14.57, 'oval'],
    ['Senja', 69.35, 17.48, 'oval'], ['Narvik', 68.44, 17.43, 'oval'], ['Abisko', 68.35, 18.83, 'oval'],
    ['Kiruna', 67.86, 20.23, 'oval'], ['Kirkenes', 69.73, 30.05, 'oval'], ['Rovaniemi', 66.50, 25.73, 'oval'],
    ['Inari', 68.91, 27.03, 'oval'], ['Longyearbyen', 78.22, 15.63, 'polar'], ['Oslo', 59.91, 10.75, 'sub'],
    ['Bergen', 60.39, 5.32, 'sub'], ['Trondheim', 63.43, 10.40, 'oval'], ['Stockholm', 59.33, 18.07, 'sub'],
    ['Helsinki', 60.17, 24.94, 'sub'], ['Reykjavik', 64.15, -21.94, 'oval'], ['Akureyri', 65.69, -18.13, 'oval'],
    ['Ilulissat', 69.22, -51.10, 'polar'], ['Nuuk', 64.18, -51.69, 'oval'], ['Inverness', 57.48, -4.22, 'sub'],
    ['Edinburgh', 55.95, -3.19, 'sub'], ['Murmansk', 68.96, 33.08, 'oval'], ['London', 51.51, -0.13, 'mid'],
    ['Berlin', 52.52, 13.41, 'mid'], ['Fairbanks', 64.84, -147.72, 'oval'], ['Anchorage', 61.22, -149.90, 'sub'],
    ['Utqiagvik', 71.29, -156.79, 'oval'], ['Yellowknife', 62.45, -114.37, 'oval'], ['Whitehorse', 60.72, -135.06, 'oval'],
    ['Churchill', 58.77, -94.17, 'oval'], ['Iqaluit', 63.75, -68.52, 'oval'], ['Banff', 51.18, -115.57, 'sub'],
    ['Calgary', 51.04, -114.07, 'sub'], ['Winnipeg', 49.90, -97.14, 'sub'], ['StJohns', 47.56, -52.71, 'mid'], // IGRF-14 magLat 50.8° (neededKp 6.1, below Seattle 52.5° / Minneapolis 53.9°)
    ['Seattle', 47.61, -122.33, 'mid'], ['Minneapolis', 44.98, -93.27, 'mid'], ['Sapporo', 43.06, 141.35, 'storm'],
    ['Asahikawa', 43.77, 142.37, 'storm'], ['Tokyo', 35.68, 139.65, 'low'], ['Taipei', 25.03, 121.57, 'low'],
    ['Singapore', 1.35, 103.82, 'low'], ['Hobart', -42.88, 147.33, 'sub'], ['Queenstown', -45.03, 168.66, 'sub'],
    ['Invercargill', -46.41, 168.35, 'sub'], ['Dunedin', -45.88, 170.50, 'sub'], ['Melbourne', -37.81, 144.96, 'mid'],
    ['Ushuaia', -54.80, -68.30, 'storm'], ['McMurdo', -77.84, 166.69, 'polar']
  ];
  assert.equal(CITIES.length, 50);

  for (const [name, lat, lon, tier] of CITIES) {
    const day = api.computeAuroraScore({ lat, lon, cloudNow: 0, sunAlt: 15, bz: -1, speed: 350, kp: 1, ovation: 0 });
    assert.equal(day.total, 0, `${name} daylight must be 0`);
    if (tier === 'oval' || tier === 'sub' || tier === 'polar') {
      assert.equal(day.grade, '☀️ 天色過亮', `${name} daylight should show Too Bright, got ${day.grade}`);
    }
    if (tier === 'low') assert.equal(day.outOfZone, 'low-lat');

    const g1 = api.computeAuroraScore({
      lat, lon, cloudNow: 10, sunAlt: -25, bz: -7, speed: 550, kp: 5,
      ovation: tier === 'oval' ? 75 : (tier === 'sub' ? 35 : 0),
      hpiGw: 65, newell: Math.round(api.computeNewellCoupling(550, 2, -7)), mlt: 0.5, effMoonPct: 0
    });
    if (tier === 'oval') assert.ok(g1.total >= 65, `${name} G1 should be >=65, got ${g1.total}`);
    if (tier === 'sub') assert.ok(g1.total >= 40, `${name} G1 should be >=40, got ${g1.total}`);
    if (tier === 'low') assert.equal(g1.total, 0);

    const g4 = api.computeAuroraScore({
      lat, lon, cloudNow: 10, sunAlt: -25, bz: -18, speed: 750, kp: 8,
      ovation: tier === 'low' ? 0 : 35,
      hpiGw: 140, newell: Math.round(api.computeNewellCoupling(750, 2, -18)), mlt: 0.5, effMoonPct: 0
    });
    if (tier !== 'low') assert.ok(g4.total >= 40, `${name} G4 should be >=40, got ${g4.total}`);
    else assert.equal(g4.total, 0);
  }
});

test('16. True geomagnetic azimuth, 300km G5 red aurora, and naked-eye vs camera classification', () => {
  // Alta points NNW (~334°), Fairbanks points NNE (~21°), Queenstown points SSW (~200°)
  const altaAz = api.computeAuroraBearing(69.97, 23.27);
  const fairAz = api.computeAuroraBearing(64.84, -147.72);
  const qtAz = api.computeAuroraBearing(-45.03, 168.66);
  assert.ok(altaAz >= 325 && altaAz <= 345, `Alta bearing expected ~334° NNW, got ${altaAz}`);
  assert.ok(fairAz >= 10 && fairAz <= 32, `Fairbanks bearing expected ~21° NNE, got ${fairAz}`);
  assert.ok(qtAz >= 190 && qtAz <= 212, `Queenstown bearing expected ~200° SSW, got ${qtAz}`);

  // Sapporo during G5 storm (Kp 8.5): 300km red aurora MUST be visible above horizon (not 'below')!
  const sapporoG5 = api.computeViewingGeometry({ lat: 43.06, lon: 141.35, kp: 8.5, mlt: 0.5, lang: 'en' });
  assert.equal(sapporoG5.mode, 'low', `Sapporo G5 should show low horizon red aurora, got ${sapporoG5.mode}`);

  // Svalbard strong storm -> overhead equatorward
  const svalbard = api.computeViewingGeometry({ lat: 78.22, lon: 15.63, kp: 6, mlt: 0.5, lang: 'zh' });
  assert.equal(svalbard.mode, 'overhead-eq');

  // Naked-eye vs camera-first visibility classification
  const brightEye = api.classifyViewingMode({ scoreObj: { total: 75, auroraScore: 80, skyScore: 85, outOfZone: null, isTooBright: false }, geom: { mode: 'overhead' }, effMoonPct: 10, lang: 'en' });
  assert.equal(brightEye.tier, 'naked-eye');
  const lowHorizonCam = api.classifyViewingMode({ scoreObj: { total: 30, auroraScore: 45, skyScore: 80, outOfZone: null, isTooBright: false }, geom: { mode: 'low' }, effMoonPct: 10, lang: 'zh' });
  assert.equal(lowHorizonCam.tier, 'camera-first');
});

test('17. Shareable city URL parser and builder validate coordinates, sanitize names, and round-trip cleanly', () => {
  const built = api.buildShareUrl(
    'https://peteryux.github.io/nordic-aurora-radar/?lat=1&lon=2&lang=zh',
    { name: '挪威 · Tromsø', nameEn: 'Norway · Tromsø', lat: 69.6492, lon: 18.9553 },
    'en'
  );
  const parsed = api.parseUrlLocation(new URL(built).search);
  assert.ok(parsed);
  assert.equal(parsed.lat, 69.6492);
  assert.equal(parsed.lon, 18.9553);
  assert.equal(parsed.name, '挪威 · Tromsø');
  assert.equal(parsed.nameEn, 'Norway · Tromsø');

  assert.equal(api.parseUrlLocation('?lat=999&lon=10'), null);
  assert.equal(api.parseUrlLocation('?lat=abc&lon=10'), null);
  const xss = api.parseUrlLocation('?lat=60.1699&lon=24.9384&name=%3Cscript%3EHelsinki%3C/script%3E');
  assert.ok(xss && !xss.name.includes('<') && !xss.name.includes('>'));
});

test('18. Sub-auroral 12h forecast has zero +1h/+2h ghost score spikes when Kp is quiet', () => {
  const baseMs = Date.parse('2026-11-23T22:00:00Z');
  const hrs = Array.from({ length: 6 }, (_, i) => ({
    time: `${String((23 + i) % 24).padStart(2, '0')}:00`,
    dtMs: baseMs + i * 3600000,
    block: 5, clear: 95, txt: '🌟 晴', temp: 2, windMs: 2, windChill: 0, isDay: false, sunAlt: -30
  }));
  // Hobart & Queenstown at quiet Kp=1.0, ovation=0 -> every hour must stay strictly 0
  for (const [name, lat, lon] of [['Hobart', -42.88, 147.33], ['Queenstown', -45.03, 168.66]]) {
    const res = api.scoreHourlyForecast12(hrs, {
      lat, lon, kpForecast: [], fallbackKp: 1.0, ovation: 0, hpiGw: 12, bz: 1.0, speed: 350, newell: 200
    });
    for (let i = 0; i < res.hours.length; i++) {
      assert.equal(res.hours[i].score, 0, `${name} hour +${i}h should be 0 at Kp 1.0, got ${res.hours[i].score}`);
    }
  }
});

test('19. [P0] Sudden CME/substorm before Kp updates MUST NOT be hard-blocked at mid-latitudes', () => {
  // Edinburgh, Hobart, Queenstown, Seattle during CME onset (Bz -18, 680 km/s, Newell 18000, GOES +35 nT, HPI 110 GW)
  // while 1m/3h Kp is still lagging at 2.5 and overhead OVATION is only 3%
  const targets = [
    ['Edinburgh', 55.95, -3.19],
    ['Hobart', -42.88, 147.33],
    ['Queenstown', -45.03, 168.66],
    ['Seattle', 47.61, -122.33]
  ];
  for (const [name, lat, lon] of targets) {
    const sc = api.computeAuroraScore({
      lat, lon, cloudNow: 10, sunAlt: -25,
      bz: -18, speed: 680, kp: 2.5, ovation: 3,
      hpiGw: 110, substormJumpNt: 35, pdyn: 12, shockJumpNpa: 8, newell: 18000,
      mlt: 21.5, effMoonPct: 0
    });
    assert.equal(sc.outOfZone, null, `${name} CME/substorm onset must NOT be blocked by Gate 2`);
    assert.ok(sc.total >= 45, `${name} CME/substorm onset should score >=45, got ${sc.total}`);
  }
});

test('20. [P0] Active G4/G5 storm during civil twilight (-5°) MUST NOT be mislabeled Clear · Quiet', () => {
  const twStorm = api.computeAuroraScore({
    lat: 69.97, lon: 23.27, cloudNow: 0, sunAlt: -5.0,
    bz: -20, speed: 750, kp: 8, ovation: 95, hpiGw: 150, newell: 25000, mlt: 0.5, effMoonPct: 0
  });
  assert.notEqual(twStorm.grade, '🌌 晴朗但極光弱', 'G5 storm in twilight must never be called Clear · Quiet!');
  assert.ok(twStorm.total >= 20 || twStorm.grade === '🌅 暮光漸暗', `Expected >=20 or Twilight Active, got ${twStorm.total} (${twStorm.grade})`);
  const verdict = api.evaluateVerdict({ lat: 69.97, lon: 23.27, bestDark: null, kp: 8, scoreObj: twStorm, lang: 'en' });
  assert.ok(!/quiet/i.test(verdict.title), `Verdict must not say quiet during G5 twilight: ${verdict.title}`);
});

test('21. [P0] Alert engine fires for broken-cloud G4 storms, substorms, and incoming CME shocks', () => {
  // Broken clouds (72% cloud -> skyScore 28%) during G4 storm (auroraScore 95)
  const gapStorm = api.shouldTriggerAuroraAlert({
    sc: { total: 34, skyScore: 28, auroraScore: 95, outOfZone: null, isTooBright: false },
    goesSub: { active: false }, scNext: { total: 35 }, bal: { shockActive: false }
  });
  assert.equal(gapStorm.fire, true);

  // Incoming CME shock (scNext=72, quiet now=20)
  const incoming = api.shouldTriggerAuroraAlert({
    sc: { total: 20, skyScore: 80, auroraScore: 25, outOfZone: null, isTooBright: false },
    goesSub: { active: false },
    scNext: { total: 72, outOfZone: null, isTooBright: false },
    bal: { shockActive: true, etaMin: 28 }
  });
  assert.equal(incoming.fire, true);
  assert.equal(incoming.reason, 'incoming');
});

test('22. [P1] Ballistic L1 coupling anchors to nowMs under telemetry lag & Chart 1 splits >5min gaps', () => {
  const series = Array.from({ length: 60 }, (_, i) => {
    const t = new Date(Date.parse('2026-11-23T21:15:00Z') + i * 60000);
    return { time_tag: t.toISOString().slice(0, 19), bz: i >= 40 ? -8 : 0, by: 0 };
  });
  // Without lag (now = lastTs): Earth-arriving window is 45m earlier -> bz ~ 0
  const balNoLag = api.computeBallisticCoupling(series, 533, Date.parse('2026-11-23T22:14:00Z'));
  assert.equal(balNoLag.nowBz, 0);
  // With 45-min telemetry lag (now = 23:00Z while lastTs = 22:14Z): latest L1 surge (-8) IS hitting Earth right now!
  const balLagged = api.computeBallisticCoupling(series, 533, Date.parse('2026-11-23T23:00:00Z'));
  assert.ok(balLagged.nowBz <= -7, `Under 45m lag, latest L1 bz (-8) should be hitting Earth now, got ${balLagged.nowBz}`);

  // Telemetry gap >5 min splits into 2 polylines + dashed gap line
  const gapped = [
    ...Array.from({ length: 15 }, (_, i) => ({ time_tag: new Date(Date.parse('2026-11-23T20:00:00Z') + i * 60000).toISOString().slice(0, 19), bz: -2, by: 0 })),
    ...Array.from({ length: 15 }, (_, i) => ({ time_tag: new Date(Date.parse('2026-11-23T20:30:00Z') + i * 60000).toISOString().slice(0, 19), bz: -6, by: 0 }))
  ];
  const svg = api.buildBzChartSVG(gapped, 'UTC', 400, null, 'en');
  const polylines = svg.match(/<polyline/g) || [];
  assert.equal(polylines.length, 2, `Expected 2 separate polylines across 15-min dropout, got ${polylines.length}`);
});

test('23. NOAA G1-G5 scales parser & 3-Night Outlook handle active watches, dark windows, and polar day', () => {
  const mockScales = {
    '0': { DateStamp: '2026-11-24', G: { Scale: '0', Text: 'none' } },
    '1': { DateStamp: '2026-11-24', G: { Scale: '1', Text: 'minor' } },
    '2': { DateStamp: '2026-11-25', G: { Scale: '2', Text: 'moderate' } },
    '3': { DateStamp: '2026-11-26', G: { Scale: '0', Text: 'none' } }
  };
  const sc = api.parseNoaaGeomagneticScales(mockScales);
  assert.equal(sc.active, true);
  assert.equal(sc.currentScale, 0);
  assert.equal(sc.maxForecastScale, 2);
  assert.equal(sc.peakDate, '2026-11-25');

  // 3-Night Outlook for Alta in winter (3 nights, Night 2 has Kp 6 + 90% clear -> Promising)
  const now = new Date('2026-11-23T22:00:00Z');
  const cloudPoints = [
    { dtMs: Date.parse('2026-11-23T23:00:00Z'), clear: 15, block: 85, isDay: false },
    { dtMs: Date.parse('2026-11-24T22:00:00Z'), clear: 90, block: 10, isDay: false },
    { dtMs: Date.parse('2026-11-25T22:00:00Z'), clear: 40, block: 60, isDay: false }
  ];
  const kpForecast = [
    { ts: Date.parse('2026-11-23T23:00:00Z'), kp: 1.5 },
    { ts: Date.parse('2026-11-24T22:00:00Z'), kp: 6.0 },
    { ts: Date.parse('2026-11-25T22:00:00Z'), kp: 2.0 }
  ];
  const nights = api.summarize3NightOutlook({
    cloudPoints, kpForecast, currentKp: 1.5,
    lat: 69.97, lon: 23.27, timeZone: 'Europe/Oslo', nowDate: now, lang: 'en'
  });
  assert.equal(nights.length, 3);
  assert.equal(nights[1].tone, 'good');
  assert.equal(nights[1].gScale, 2);
  assert.equal(nights[1].bestClear, 90);
});

test('24. All 8 GLOBAL_CORRIDORS (Reykjavik, Akureyri, Fairbanks, Yellowknife, Whitehorse, Queenstown, Lake Tekapo, Hobart) are valid and matched', () => {
  assert.equal(api.GLOBAL_CORRIDORS.length, 8);
  const validKeys = new Set(['E', 'N', 'S', 'W']);
  for (const c of api.GLOBAL_CORRIDORS) {
    assert.ok(c.pts.length >= 2 && c.pts.length <= 4, `Expected 2..4 winter-open corridors, got ${c.pts.length}`);
    const keys = c.pts.map(p => p.key);
    assert.equal(new Set(keys).size, keys.length, 'Duplicate cardinal keys in global corridor');
    for (const p of c.pts) {
      assert.ok(validKeys.has(p.key), `Invalid cardinal key ${p.key}`);
      assert.ok(Number.isFinite(p.roadKm) && p.roadKm > 0, `Missing roadKm on ${p.label}`);
      assert.equal(p.isOcean, false);
      const shortName = p.label.replace(/^往[東西南北]+\s*/, '');
      assert.ok(shortName.length <= 13, `Global wedge label too long (${shortName.length}): ${shortName}`);
    }
    const matched = api.computeCompassPoints(c.match[0], c.match[1]);
    assert.equal(matched[1].label, c.pts[0].label);
  }
  // Regression: here=38% vs Borgarnes=20% must recommend Borgarnes (never call 20% "overcast"!)
  const sum = api.summarizeCompass([
    { key: 'here', label: '目前位置', avg3h: 38, isOcean: false },
    { key: 'N', label: '往北 Borgarnes', avg3h: 20, isOcean: false },
    { key: 'E', label: '往東 Þingvellir', avg3h: 100, isOcean: false }
  ], 'zh');
  assert.equal(sum.bestKey, 'N');
  assert.equal(sum.good, true);
  assert.ok(!sum.text.includes('同樣多雲'), `20% clear sky must never be called overcast: ${sum.text}`);
});

test('25. Historical 72-case storm & false-alarm benchmark, 3-pt spike rejection, preconditioning & cloud consensus', () => {
  const hist = evaluateHistoricalBenchmark();
  assert.equal(hist.count, 72);
  assert.equal(hist.visibility.fn, 0, `Visibility FNR must be 0%, got ${hist.visibility.fn} FN`);
  assert.ok(hist.visibility.accuracy >= 0.95, `Expected >=95% visibility accuracy, got ${(hist.visibility.accuracy * 100).toFixed(1)}%`);
  assert.ok(hist.visibility.mcc >= 0.95, `Expected visibility MCC >= 0.95, got ${hist.visibility.mcc}`);
  assert.ok(hist.calibration.rocAuc >= 0.99, `Expected ROC-AUC >= 0.99, got ${hist.calibration.rocAuc}`);
  assert.ok(hist.calibration.brier <= 0.14, `Expected Brier <= 0.14, got ${hist.calibration.brier}`);
  assert.equal(hist.alert.fn, 0, `Alert FNR must be 0%, got ${hist.alert.fn} FN`);
  assert.ok(hist.alert.accuracy >= 0.95, `Expected >=95% alert accuracy, got ${(hist.alert.accuracy * 100).toFixed(1)}%`);

  // 3-point causal median rejects 1-min -45 nT spike (interior AND tail) while passing real step shocks
  const spiked = Array.from({ length: 80 }, (_, i) => ({
    time_tag: new Date(Date.parse('2026-11-24T20:00:00Z') + i * 60000).toISOString().slice(0, 19),
    bz: (i === 65 || i === 79) ? -45.0 : 1.0, by: 0.5
  }));
  const balSpike = api.computeBallisticCoupling(spiked, 400);
  assert.equal(balSpike.nextBz, 1);
  assert.equal(balSpike.cleanLatestBz, 1);

  const sustained = Array.from({ length: 120 }, (_, i) => ({
    time_tag: new Date(Date.parse('2026-11-24T19:00:00Z') + i * 60000).toISOString().slice(0, 19),
    bz: i < 110 ? -6.0 : -0.5, by: 1.0
  }));
  const balPre = api.computeBallisticCoupling(sustained, 500);
  assert.equal(balPre.preconditioned, true);
  assert.ok(balPre.avgNewell60 >= 8000);
  const scNoPre = api.computeAuroraScore({ lat: 69.97, lon: 23.27, cloudNow: 10, sunAlt: -25, bz: -0.5, speed: 500, kp: 1.5, ovation: 30, newell: 1800, mlt: 0 });
  const scWithPre = api.computeAuroraScore({ lat: 69.97, lon: 23.27, cloudNow: 10, sunAlt: -25, bz: -0.5, speed: 500, kp: 1.5, ovation: 30, newell: 1800, preconditionedNewell60: balPre.avgNewell60, mlt: 0 });
  assert.ok(scWithPre.auroraScore > scNoPre.auroraScore, 'Preconditioning should lift substorm readiness');

  // Dual-model cloud consensus detection
  const agree = api.evaluateCloudConsensus([{ block: 20 }, { block: 25 }, { block: 30 }], [{ block: 25 }, { block: 30 }, { block: 35 }]);
  const diverge = api.evaluateCloudConsensus([{ block: 15 }, { block: 20 }, { block: 20 }], [{ block: 75 }, { block: 75 }, { block: 70 }]);
  assert.equal(agree.level, 'high');
  assert.equal(diverge.level, 'low');
  assert.ok(diverge.diffPct >= 50);
});

test('26. Independent NASA JPL Horizons DE441 solar & lunar ephemeris accuracy across 22 global checkpoints', () => {
  const astro = evaluateAstronomyBenchmark();
  assert.equal(astro.count, 22);
  assert.ok(astro.sunAlt.max < 0.05, `Solar elevation max error vs JPL DE441 too high: ${astro.sunAlt.max}°`);
  assert.ok(astro.moonAlt.max < 1.2, `Lunar elevation max error vs JPL DE441 too high: ${astro.moonAlt.max}°`);
  assert.ok(astro.moonIllum.max < 1.5, `Lunar illumination max error vs JPL DE441 too high: ${astro.moonIllum.max}%`);
});

test('27. Geospace 1h MHD Kp, NOAA SWPC Alerts, dual GOES merger, +1h L1 sync & strict security/GEO audit', () => {
  // 1. NOAA Geospace 1h forward predicted Kp
  const nowMs = Date.parse('2026-11-24T22:00:00Z');
  const geo = api.parseGeospacePredKp1h([
    { model_prediction_time: '2026-11-24T22:00:00Z', k: 1.67 },
    { model_prediction_time: '2026-11-24T22:35:00Z', k: 5.33 },
    { model_prediction_time: '2026-11-24T22:55:00Z', k: 4.00 }
  ], nowMs);
  assert.equal(geo.nowPredKp, 1.67);
  assert.equal(geo.maxNext60Kp, 5.33);

  // 2. NOAA SWPC official alerts (Sudden Impulse CME shock, K5 storm, and stale expiry)
  const alertShock = api.parseNoaaAlerts([
    { product_id: 'SUMSUD', issue_datetime: '2026-11-24 21:30:00.000', message: 'SUMMARY: Geomagnetic Sudden Impulse' },
    { product_id: 'K05A', issue_datetime: '2026-11-24 21:45:00.000', message: 'ALERT: Geomagnetic K-index of 5' }
  ], nowMs);
  assert.equal(alertShock.active, true);
  assert.equal(alertShock.kind, 'cme-shock');

  const alertStale = api.parseNoaaAlerts([
    { product_id: 'K07A', issue_datetime: '2026-11-24 12:00:00.000', message: 'ALERT: Geomagnetic K-index of 7' }
  ], nowMs, 3);
  assert.equal(alertStale.active, false);

  // 3. Dual-sector GOES magnetometer merger picks stronger East/West dipolarization jump
  const merged = api.mergeGoesSubstorm({ jumpNt: 6, active: false }, { jumpNt: 26, active: true });
  assert.equal(merged.active, true);
  assert.equal(merged.jumpNt, 26);
  assert.equal(merged.sector, 'west');

  // 4. Hour +1 in scoreHourlyForecast12 syncs with incoming L1 shock & Geospace 1h Kp
  const hrs = [0, 1, 2].map(i => ({
    time: `${String(22 + i).padStart(2, '0')}:00`,
    dtMs: nowMs + i * 3600000,
    block: 10, clear: 90, txt: '🌟 晴', temp: -3, precip: 0, windMs: 2, windChill: -6, isDay: false, sunAlt: -25
  }));
  const quietNowShockNext = api.scoreHourlyForecast12(hrs, {
    lat: 69.97, lon: 23.27, kpForecast: [], fallbackKp: 1.0, ovation: 15,
    bz: 1.0, nextBz: -14.0, speed: 620, newell: 400, nextNewell: 30000, predKp1h: 5.5
  });
  assert.ok(quietNowShockNext.hours[1].score > quietNowShockNext.hours[0].score + 25,
    `Hour +1 should surge on incoming L1 shock (${quietNowShockNext.hours[0].score} -> ${quietNowShockNext.hours[1].score})`);

  // 5. Security & AI-Search (GEO) invariants across HTML & repo root
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('http-equiv="Content-Security-Policy"'), 'Missing CSP meta header');
  assert.ok(html.includes("script-src 'self'"), 'CSP must lock script-src to self');
  assert.ok(html.includes('name="referrer" content="no-referrer"'), 'Missing no-referrer policy');
  assert.ok(html.includes('application/ld+json'), 'Missing JSON-LD structured data for AI Search/SEO');
  for (const rel of ['index.html', 'src/app.js', 'src/charts.js']) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const badBlank = [...src.matchAll(/target="_blank"(?![^>]*noopener[^>]*noreferrer)/g)];
    assert.equal(badBlank.length, 0, `${rel} has target="_blank" without rel="noopener noreferrer"`);
  }
  for (const f of ['llms.txt', 'robots.txt', 'sitemap.xml', 'SECURITY.md']) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `Missing required security/GEO file: ${f}`);
  }
});

test('28. explainAuroraScore single-source-of-truth across 72 events, confidence precedence & Chart 1/2 X/Y alignment', () => {
  const histData = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'historical-events.json'), 'utf8'));
  for (const ev of histData.events) {
    const raw = api.computeAuroraScore(ev.input);
    const expZh = api.explainAuroraScore({ ...ev.input, lang: 'zh' });
    const expEn = api.explainAuroraScore({ ...ev.input, lang: 'en' });
    assert.equal(expZh.score.total, raw.total, `Score drift on ${ev.id}`);
    assert.equal(expEn.score.total, raw.total, `EN score drift on ${ev.id}`);
    assert.ok(expZh.bottleneck.headline && !expZh.bottleneck.headline.includes('undefined') && !expZh.bottleneck.headline.includes('NaN'));
    assert.ok(expEn.bottleneck.headline && !expEn.bottleneck.headline.includes('undefined') && !expEn.bottleneck.headline.includes('NaN'));
    assert.equal(expZh.disclaimer.items.length, 3);
    assert.equal(expEn.disclaimer.items.length, 3);
  }

  // Hard gates
  assert.equal(api.explainAuroraScore({ lat: 25.03, lon: 121.57, cloudNow: 0, sunAlt: -30, kp: 9 }).bottleneck.key, 'gate-low-lat');
  assert.equal(api.explainAuroraScore({ lat: 52.52, lon: 13.41, cloudNow: 0, sunAlt: -30, kp: 1, ovation: 0 }).bottleneck.key, 'gate-need-storm');
  assert.equal(api.explainAuroraScore({ lat: 69.97, lon: 23.27, cloudNow: 0, sunAlt: -2.0, kp: 5 }).bottleneck.key, 'gate-daylight');

  // Physics breakdowns: smooth cloud softening, smooth twilight softening, mid-lat reachFactor < 0.85, moon weight tapering
  const broken = api.explainAuroraScore({ lat: 60.17, lon: 24.94, cloudNow: 72, sunAlt: -30, bz: -18, speed: 600, kp: 8, ovation: 80, hpiGw: 140, newell: 36000, mlt: 0 });
  assert.equal(broken.bottleneck.key, 'cloud-gaps');
  assert.ok(broken.breakdown.cloudExp < 0.78, `Expected storm-softened cloudExp < 0.78, got ${broken.breakdown.cloudExp}`);

  const tw = api.explainAuroraScore({ lat: 57.48, lon: -4.22, cloudNow: 5, sunAlt: -5.5, bz: -22, speed: 680, kp: 8.3, ovation: 82, hpiGw: 150, newell: 48000, mlt: 22 });
  assert.equal(tw.bottleneck.key, 'twilight');
  assert.ok(tw.breakdown.twilightExp < 0.65, `Expected storm-softened twilightExp < 0.65, got ${tw.breakdown.twilightExp}`);

  const reach = api.explainAuroraScore({ lat: 52.52, lon: 13.41, cloudNow: 0, sunAlt: -30, bz: -7, speed: 500, kp: 5.0, ovation: 0, hpiGw: 60, newell: 14500, mlt: 0 });
  assert.equal(reach.bottleneck.key, 'oval-reach');
  assert.ok(reach.breakdown.reachFactor < 0.85);

  const modMoon = api.explainAuroraScore({ lat: 69.97, lon: 23.27, cloudNow: 0, sunAlt: -30, kp: 2, ovation: 30, effMoonPct: 90 });
  const stormMoon = api.explainAuroraScore({ lat: 69.97, lon: 23.27, cloudNow: 0, sunAlt: -30, kp: 8, ovation: 95, hpiGw: 160, newell: 48000, effMoonPct: 90 });
  assert.ok(stormMoon.breakdown.moonWeight < modMoon.breakdown.moonWeight, 'Moon weight must taper during bright storms');

  // Confidence precedence: model-diverge (low) MUST beat sat-lag (medium) while listing BOTH reasons & exact numbers
  const conf = api.explainAuroraScore({
    lat: 68.35, lon: 18.83, cloudNow: 20, sunAlt: -25, kp: 3, ovation: 45,
    usedMet: true, noaaOk: true, noaaLagMin: 60,
    cloudConsensus: { metAvg3h: 20, omAvg3h: 60, diffPct: 40, level: 'low' },
    lang: 'en'
  });
  assert.equal(conf.confidence.level, 'low');
  assert.equal(conf.confidence.primaryReason, 'model-diverge');
  assert.ok(conf.confidence.reasons.includes('model-diverge') && conf.confidence.reasons.includes('sat-lag'));
  assert.ok(conf.confidence.details.join(' ').includes('40%') && conf.confidence.details.join(' ').includes('60'));

  // Unified Chart 1 & Chart 2 left-axis alignment (padL = 56) and higher-is-better cues
  const ser = Array.from({ length: 40 }, (_, i) => ({
    time_tag: new Date(Date.parse('2026-11-24T20:00:00Z') + i * 60000).toISOString().slice(0, 19), bz: -3, by: 1
  }));
  const hrs = Array.from({ length: 12 }, (_, i) => ({
    time: `${String((20 + i) % 24).padStart(2, '0')}:00`, clear: 50, block: 50, score: 25, temp: 0, isDay: false
  }));
  const svg1 = api.buildBzChartSVG(ser, 'UTC', 420, api.computeBallisticCoupling(ser, 420), 'zh');
  const svg2 = api.buildSkyWaveSVG(hrs, hrs[2], 2, 'zh');
  assert.ok(svg1.includes('x1="56"') && svg2.includes('x1="56"'), 'Chart 1 & Chart 2 must share identical padL=56 axis');
  assert.ok(svg1.includes('太陽風能量') && svg2.includes('觀測指數'), 'Both charts must label their single Y-axis metric clearly');
});

test('29. Bilingual city localization repairs cached/URL Chinese names when switching to English', () => {
  const staleAlta = { name: '挪威 · 阿爾塔', nameEn: '挪威 · 阿爾塔', lat: 69.9689, lon: 23.2716 };
  assert.equal(api.resolveCityDisplayName(staleAlta, 'en'), 'Norway · Alta');
  assert.equal(api.resolveCityDisplayName(staleAlta, 'zh'), '挪威 · Alta');

  const parsedAlta = api.parseUrlLocation('?lat=69.9689&lon=23.2716&name=%E6%8C%AA%E5%A8%81%E3%83%BB%E9%98%BF%E7%88%BE%E5%A1%94');
  assert.equal(parsedAlta.name, '挪威 · Alta');
  assert.equal(parsedAlta.nameEn, 'Norway · Alta');

  const parsedCustom = api.parseUrlLocation('?lat=25.0330&lon=121.5654&name=%E5%8F%B0%E7%81%A3%E3%83%BB%E5%8F%B0%E5%8C%97');
  assert.equal(parsedCustom.name, '台灣 · 台北');
  assert.equal(parsedCustom.nameEn, '');

  const geoEn = { countryName: 'Norway', city: 'Alta', locality: 'Bossekop' };
  assert.equal(api.formatReverseGeo(geoEn, 'en'), 'Norway · Alta (Bossekop)');
  const geoZh = { countryName: '挪威', city: '阿爾塔', locality: '市中心' };
  assert.equal(api.formatReverseGeo(geoZh, 'zh'), '挪威 · 阿爾塔（市中心）');
});

// ====== Exhaustive Chaos, Physics Regression, Fuzz, Monotonicity, i18n & Security Suite ======

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('30. Universal chaos & malformed-payload resilience across all 13 upstream parsers', () => {
  const HTML_502 = '<!DOCTYPE html><html><body><h1>502 Bad Gateway</h1><p>nginx 1.24 502 0</p></body></html>';
  const CHAOS = [null, undefined, '', 0, false, {}, [], [null, undefined, 42, 'str', {}], HTML_502, { error: 'rate limit', code: 429 }];
  const now = new Date('2026-11-24T22:00:00Z');

  for (const bad of CHAOS) {
    assert.deepEqual(api.parseMagSeries(bad, 10), []);
    assert.deepEqual(api.parseWindSeries(bad, 10), []);
    assert.equal(api.parseLatestActiveWind(bad), null);
    assert.deepEqual(api.parseKpForecast(bad), []);
    assert.equal(api.parseLatestKp(bad), null);
    assert.equal(api.lookupOvationProb(bad, 69.97, 23.27), null);
    assert.equal(api.parseHemiPower(bad, 69.97), null);
    assert.equal(api.parseGoesSubstorm(bad, -75, now.getTime()), null);
    assert.equal(api.parseGeospacePredKp1h(bad, now.getTime()), null);
    assert.equal(api.parseNoaaAlerts(bad, now.getTime()).active, false);
    assert.equal(api.parseNoaaGeomagneticScales(bad), null);
    assert.deepEqual(api.parseMetNorwayHourly12(bad, 69.97, 23.27, 'Europe/Oslo', now), []);
    assert.deepEqual(api.parseMetNorwayMultiDay(bad, 69.97, 23.27, 'Europe/Oslo', now), []);
    assert.deepEqual(api.parseOpenMeteoHourly12(bad, 69.97, 23.27, 'Europe/Oslo', now), []);
    assert.deepEqual(api.parseOpenMeteoMultiDay(bad, 69.97, 23.27, 'Europe/Oslo', now), []);
    assert.equal(api.formatReverseGeo(bad, 'en'), null);
    assert.equal(api.evaluateCloudConsensus(bad, bad), null);
  }

  // Specific adversarial defects previously found during audit:
  // 1. HTML 502 with 4-token numeric line must NEVER parse as HPI 502 GW
  assert.equal(api.parseHemiPower('nginx 1.24 502 0\n', 69.97), null);

  // 2. OVATION null coordinates must NEVER match (0, 0), negative lon must wrap, and 4 corners must bilinearly interpolate
  assert.equal(api.lookupOvationProb({ coordinates: [[null, null, 88]] }, 0, 0), null);
  assert.equal(api.lookupOvationProb({ coordinates: [[23, 70, null], [23, 70, -5], [23, 70, 150]] }, 70, 23), null);
  assert.equal(api.lookupOvationProb({ coordinates: [[-180, 65, 42]] }, 65, -180), 42);
  assert.equal(api.lookupOvationProb({ coordinates: [[-180, 65, 42]] }, 65, 270), null); // 90 deg away must NOT match!
  const ovGrid = { coordinates: [[23, 69, 20], [24, 69, 40], [23, 70, 60], [24, 70, 80]] };
  assert.equal(api.lookupOvationProb(ovGrid, 69.5, 23.5), 50, 'Bilinear midpoint of [20,40,60,80] must be 50');

  // 3. Out-of-range Kp fill values (-999 / 99) rejected
  assert.equal(api.parseLatestKp([{ time_tag: '2026-11-24T21:00:00Z', estimated_kp: -999 }, { time_tag: '2026-11-24T21:01:00Z', Kp: 99 }]), null);
  assert.deepEqual(api.parseKpForecast([{ time_tag: '2026-11-24T21:00:00Z', kp: -5 }, { time_tag: '2026-11-24T22:00:00Z', kp: 15 }]), []);

  // 4. Missing time_tag in mag/wind must NEVER sort last as "undefined"
  const magMissing = [
    { time_tag: '2026-11-24T21:00:00Z', active: true, bz_gsm: -5.0 },
    { active: true, bz_gsm: 9.0 },
    { time_tag: 'not-a-date', active: true, bz_gsm: 8.0 }
  ];
  const pm = api.parseMagSeries(magMissing, 10);
  assert.equal(pm.length, 1);
  assert.equal(pm[0].bz, -5.0);

  // 5. GOES -99999 fill values must NEVER trigger +100080 nT false substorm
  const goesFill = [
    { time_tag: '2026-11-24T21:30:00Z', Hp: -99999 },
    { time_tag: '2026-11-24T21:35:00Z', Hp: -99999 },
    { time_tag: '2026-11-24T21:40:00Z', Hp: 80 },
    { time_tag: '2026-11-24T21:45:00Z', Hp: 81 },
    { time_tag: '2026-11-24T21:50:00Z', Hp: 82 }
  ];
  assert.equal(api.parseGoesSubstorm(goesFill, -75, now.getTime()), null); // only 3 valid rows < 5

  // 6. Invalid item.time in MET Norway and NaN/null time/cloud in Open-Meteo must skip without throwing or turning null->0% cloud
  const metBadTime = {
    properties: {
      timeseries: [
        { time: 'not-a-date', data: { instant: { details: { cloud_area_fraction: 10 } } } },
        { time: '2026-11-24T22:00:00Z', data: { instant: { details: { cloud_area_fraction: 40, air_temperature: 'NaN' } } } }
      ]
    }
  };
  const metParsed = api.parseMetNorwayHourly12(metBadTime, 69.97, 23.27, 'Mars/Olympus', now);
  assert.equal(metParsed.length, 1);
  assert.equal(metParsed[0].block, 40);

  const omNullCloud = {
    time: [NaN, null, Math.floor(now.getTime() / 1000)],
    cloud_cover: [null, null, null],
    cloud_cover_low: [null, null, 85],
    cloud_cover_mid: [null, null, 0],
    cloud_cover_high: [null, null, 0]
  };
  const omParsed = api.parseOpenMeteoHourly12(omNullCloud, 69.97, 23.27, 'Europe/Oslo', now);
  assert.equal(omParsed.length, 1);
  assert.equal(omParsed[0].block, 85, 'Null cloud_cover must NOT become totalCap=0 -> 8% clear!');

  const omMissingLayers = {
    time: [Math.floor(now.getTime() / 1000)],
    cloud_cover: [90],
    cloud_cover_low: [null], cloud_cover_mid: [null], cloud_cover_high: [null]
  };
  assert.equal(api.parseOpenMeteoHourly12(omMissingLayers, 69.97, 23.27, 'Europe/Oslo', now)[0].block, 90);
});

test('31. Physics regressions: no latitude inversion, SWPC CANCEL, GOES diurnal/sector guard, fog/snow, dtMs consensus & dark-only outlook', () => {
  // 1. Latitude inversion guard: Oslo/Edinburgh must NEVER outscore oval-core Alta under same solar wind
  const swCommon = { cloudNow: 10, sunAlt: -30, bz: -10, speed: 550, kp: 0, ovation: 5, hpiGw: 30, newell: api.computeNewellCoupling(550, 2, -10), mlt: 0, effMoonPct: 0 };
  const scAlta = api.computeAuroraScore({ lat: 69.97, lon: 23.27, ...swCommon });
  const scOslo = api.computeAuroraScore({ lat: 59.91, lon: 10.75, ...swCommon });
  const scEdin = api.computeAuroraScore({ lat: 55.95, lon: -3.19, ...swCommon });
  assert.ok(scAlta.total >= scOslo.total && scAlta.total >= scEdin.total,
    `Oval-core Alta (${scAlta.total}) must >= Oslo (${scOslo.total}) & Edinburgh (${scEdin.total})`);

  // 2. Steady high Pdyn without jump + northward IMF must NOT false-alarm
  const steadyWind = Array.from({ length: 20 }, (_, i) => ({
    time_tag: new Date(Date.parse('2026-11-24T21:40:00Z') + i * 60000).toISOString().slice(0, 19),
    speed: 550, density: 11.2 // steady ~5.66 nPa, jump = 0
  }));
  const shSteady = api.detectPressureShock(steadyWind, Date.parse('2026-11-24T22:00:00Z'));
  assert.equal(shSteady.active, false, 'Steady high Pdyn without jump must not flag shockActive');

  const calmNorth = api.shouldTriggerAuroraAlert({
    sc: { total: 5, skyScore: 90, auroraScore: 6, outOfZone: null, isTooBright: false },
    goesSub: { active: false },
    scNext: { total: 5, skyScore: 90, auroraScore: 6, outOfZone: null, isTooBright: false },
    bal: { shockActive: true, etaMin: 35 }
  });
  assert.equal(calmNorth.fire, false, 'Northward IMF steady pressure must never fire incoming alert');

  // 3. SWPC CANCEL WARNING & Valid To expiration
  const nowMs = Date.parse('2026-11-24T22:00:00Z');
  const cancelled = api.parseNoaaAlerts([
    { product_id: 'K06W', issue_datetime: '2026-11-24 21:00:00.000', message: 'WARNING: Geomagnetic K-index of 6 expected\nValid To: 2026 Nov 25 0300 UTC' },
    { product_id: 'K06W', issue_datetime: '2026-11-24 21:40:00.000', message: 'CANCEL WARNING: Geomagnetic K-index of 6' }
  ], nowMs);
  assert.equal(cancelled.active, false, 'CANCEL WARNING must invalidate earlier K06W');

  const expired = api.parseNoaaAlerts([
    { product_id: 'K06W', issue_datetime: '2026-11-24 20:30:00.000', message: 'WARNING: Geomagnetic K-index of 6\nValid To: 2026 Nov 24 2130 UTC' }
  ], nowMs);
  assert.equal(expired.active, false, 'Expired Valid To warning must not remain active');

  // 4. GOES dayside slow diurnal drift vs nightside dipolarization + opposite-hemisphere attenuation
  const daysideRamp = Array.from({ length: 26 }, (_, i) => ({
    time_tag: new Date(Date.parse('2026-11-24T16:35:00Z') + i * 60000).toISOString().slice(0, 19), // 12:00 LT at GOES-East (-75°)
    Hp: 85 + i * 0.65 // +16.2 nT slow linear diurnal rise over 25 min (~6.5 nT / 10m)
  }));
  assert.equal(api.parseGoesSubstorm(daysideRamp, -75, Date.parse('2026-11-24T17:02:00Z')).active, false, 'Slow dayside GOES diurnal drift must not false-alarm');

  const westOnlySub = api.mergeGoesSubstorm(null, { jumpNt: 24, active: true }, 23.27); // Alta is 160° away from GOES-West (-137°)
  assert.equal(westOnlySub.sector, 'west');
  assert.ok(westOnlySub.jumpNt < 15 && westOnlySub.active === false, 'Opposite-hemisphere GOES-West substorm should be attenuated for Nordics');

  // 5. Open-Meteo WMO fog (45/48) & active snowfall occlusion
  const omFogSnow = {
    time: [Math.floor(nowMs / 1000), Math.floor(nowMs / 1000) + 3600],
    cloud_cover: [10, 20], cloud_cover_low: [10, 20], cloud_cover_mid: [0, 0], cloud_cover_high: [0, 0],
    weather_code: [45, 73], precipitation: [0, 1.2], temperature_2m: [-12, -5], wind_speed_10m: [5, 10]
  };
  const omFS = api.parseOpenMeteoHourly12(omFogSnow, 64.84, -147.72, 'America/Anchorage', new Date(nowMs));
  assert.ok(omFS[0].block >= 80, `WMO 45 ice fog must yield >=80% occlusion, got ${omFS[0].block}`);
  assert.ok(omFS[1].block >= 70, `Active 1.2mm/h snow must yield >=70% occlusion, got ${omFS[1].block}`);

  // 6. dtMs-aligned opposite-phase cloud consensus catches 100% disagreement masked by equal 3h means
  const t0 = nowMs;
  const metOpp = [{ dtMs: t0, block: 0 }, { dtMs: t0 + 3600000, block: 100 }, { dtMs: t0 + 7200000, block: 100 }];
  const omOpp = [{ dtMs: t0, block: 100 }, { dtMs: t0 + 3600000, block: 100 }, { dtMs: t0 + 7200000, block: 0 }];
  const oppCons = api.evaluateCloudConsensus(metOpp, omOpp);
  assert.equal(oppCons.level, 'low', `Opposite-phase clouds must flag low consensus, got ${oppCons.level} (diff=${oppCons.diffPct})`);

  // 7. 3-Night Outlook: never clone tonight's storm onto +2 Nights when future Kp is missing
  const nightsNoFutureKp = api.summarize3NightOutlook({
    cloudPoints: [{ dtMs: Date.parse('2026-11-23T23:00:00Z'), clear: 85, block: 15, isDay: false }],
    kpForecast: [{ ts: Date.parse('2026-11-23T21:00:00Z'), kp: 7.0 }],
    currentKp: 7.0, lat: 69.97, lon: 23.27, timeZone: 'Europe/Oslo', nowDate: new Date('2026-11-23T22:00:00Z'), lang: 'en'
  });
  assert.equal(nightsNoFutureKp[2].kpAvailable, false, '+2 Nights with no Kp forecast must not clone tonight Kp 7.0');
  assert.equal(nightsNoFutureKp[2].gScale, 0);

  // 8. lookupForecastKp matches [ts, ts + 3h) bin start instead of pulling next bin 90 min early
  const fcBins = [
    { ts: Date.parse('2026-11-24T21:00:00Z'), kp: 2.0 },
    { ts: Date.parse('2026-11-25T00:00:00Z'), kp: 6.0 }
  ];
  assert.equal(api.lookupForecastKp(fcBins, new Date('2026-11-24T22:45:00Z'), 1), 2.0);
  assert.equal(api.lookupForecastKp(fcBins, new Date('2026-11-25T00:15:00Z'), 1), 6.0);
});

test('32. computeAuroraScore domain & adversarial NaN/Infinity invariants across 320 seeded states', () => {
  const rand = mulberry32(0xA02026);
  const badVals = [NaN, Infinity, -Infinity, null, undefined, -1000, 1e6];
  // 20 adversarial NaN/extreme combinations
  for (let i = 0; i < 20; i++) {
    const bv = badVals[i % badVals.length];
    const sc = api.computeAuroraScore({
      lat: i % 3 === 0 ? bv : 69.97, lon: i % 4 === 0 ? bv : 23.27,
      cloudNow: i % 2 === 0 ? bv : 20, sunAlt: i % 5 === 0 ? bv : -25,
      bz: bv, speed: bv, kp: bv, ovation: bv, hpiGw: bv, newell: bv,
      substormJumpNt: bv, pdyn: bv, shockJumpNpa: bv, effMoonPct: bv, mlt: bv
    });
    assert.ok(Number.isInteger(sc.total) && sc.total >= 0 && sc.total <= 99, `Bad total=${sc.total}`);
    assert.ok(Number.isInteger(sc.skyScore) && sc.skyScore >= 0 && sc.skyScore <= 100);
    assert.ok(Number.isInteger(sc.auroraScore) && sc.auroraScore >= 0 && sc.auroraScore <= 100);
    assert.ok(Number.isInteger(sc.darkScore) && sc.darkScore >= 0 && sc.darkScore <= 100);
    assert.ok(Number.isFinite(sc.twilightFactor) && sc.twilightFactor >= 0 && sc.twilightFactor <= 1);
    assert.ok(api.tGrade(sc.grade, 'en') !== sc.grade, `Missing EN tGrade for ${sc.grade}`);
  }
  // 300 seeded global states
  for (let i = 0; i < 300; i++) {
    const lat = -85 + rand() * 170;
    const lon = -180 + rand() * 360;
    const sunAlt = -45 + rand() * 75;
    const sc = api.computeAuroraScore({
      lat, lon, cloudNow: rand() * 100, sunAlt,
      bz: -40 + rand() * 55, speed: 250 + rand() * 1400, kp: rand() * 9,
      ovation: rand() < 0.2 ? null : rand() * 100,
      hpiGw: rand() < 0.2 ? null : 5 + rand() * 220,
      newell: rand() < 0.2 ? null : rand() * 70000,
      substormJumpNt: rand() < 0.7 ? 0 : rand() * 45,
      pdyn: rand() < 0.5 ? null : rand() * 25,
      shockJumpNpa: rand() < 0.7 ? 0 : rand() * 15,
      mlt: rand() * 24, effMoonPct: rand() * 100
    });
    assert.ok(Number.isInteger(sc.total) && sc.total >= 0 && sc.total <= 99);
    assert.ok(Number.isInteger(sc.darkScore) && sc.darkScore >= 0 && sc.darkScore <= 100);
    if (sunAlt >= -4) { assert.equal(sc.total, 0); assert.equal(sc.isTooBright, true); }
    if (Math.abs(api.computeGeomagneticLat(lat, lon)) < 32) { assert.equal(sc.total, 0); assert.equal(sc.outOfZone, 'low-lat'); }
  }
});

test('33. Strict monotonicity invariants (clear sky 100->0 step 1%, aurora drivers, darkness, zero OVATION cliff)', () => {
  const rand = mulberry32(0x5EED42);
  const testCoords = [
    [69.97, 23.27], [64.15, -21.94], [59.91, 10.75], [55.95, -3.19], [-42.88, 147.33], [-45.03, 168.66]
  ];
  for (let s = 0; s < 30; s++) {
    const [lat, lon] = testCoords[s % testCoords.length];
    const base = {
      lat, lon, cloudNow: 15, sunAlt: -25,
      bz: -2 - rand() * 25, speed: 400 + rand() * 450, kp: 2 + rand() * 7,
      ovation: 15 + rand() * 80, hpiGw: 20 + rand() * 180,
      newell: 4000 + rand() * 45000, mlt: rand() * 24, effMoonPct: rand() * 90
    };
    // 1. Strict clear-sky monotonicity across every single 1% cloud step (100 -> 0)
    let prev = -1;
    for (let c = 100; c >= 0; c--) {
      const cur = api.computeAuroraScore({ ...base, cloudNow: c }).total;
      assert.ok(cur >= prev, `Cloud monotonicity broken at seed=${s}, cloud=${c}: ${cur} < ${prev}`);
      prev = cur;
    }
    // 2. Monotonicity in Kp, OVATION, Newell, substormJumpNt, and darkness
    let prevKp = -1;
    for (let k = 0; k <= 9; k += 1) {
      const cur = api.computeAuroraScore({ ...base, kp: k }).total;
      assert.ok(cur >= prevKp, `Kp monotonicity broken at kp=${k}: ${cur} < ${prevKp}`);
      prevKp = cur;
    }
    let prevOv = -1;
    for (let ov = 0; ov <= 100; ov += 5) {
      const cur = api.computeAuroraScore({ ...base, ovation: ov }).total;
      assert.ok(cur >= prevOv, `OVATION monotonicity broken at ov=${ov}: ${cur} < ${prevOv}`);
      prevOv = cur;
    }
    let prevDark = -1;
    for (let alt = 2; alt >= -20; alt -= 2) {
      const cur = api.computeAuroraScore({ ...base, sunAlt: alt }).total;
      assert.ok(cur >= prevDark, `Twilight monotonicity broken at sunAlt=${alt}: ${cur} < ${prevDark}`);
      prevDark = cur;
    }
    let prevMoon = -1;
    for (let m = 100; m >= 0; m -= 10) {
      const cur = api.computeAuroraScore({ ...base, effMoonPct: m }).total;
      assert.ok(cur >= prevMoon, `Moonlight monotonicity broken at effMoon=${m}: ${cur} < ${prevMoon}`);
      prevMoon = cur;
    }
  }

  // Zero +38pt cliff across OVATION 14% -> 15% in Berlin
  const b14 = api.computeAuroraScore({ lat: 52.52, lon: 13.41, cloudNow: 0, sunAlt: -25, bz: -10, speed: 550, kp: 3, ovation: 14, newell: 18000 });
  const b15 = api.computeAuroraScore({ lat: 52.52, lon: 13.41, cloudNow: 0, sunAlt: -25, bz: -10, speed: 550, kp: 3, ovation: 15, newell: 18000 });
  assert.ok(b15.total - b14.total <= 6, `OVATION 14%->15% jump too steep: ${b14.total} -> ${b15.total}`);
});

test('34. 500+ fuzzed zero-NaN / zero-undefined / zero-CJK(en) SVG integrity & epoch-1970 DoS guard', () => {
  const rand = mulberry32(0x5F6600D);
  const badPattern = /(?:NaN|undefined|Infinity|\bnull\b)/;
  const cjkRe = /[\u3400-\u9fff\uf900-\ufaff]/;

  // 150 SkySceneSVGs
  for (let i = 0; i < 150; i++) {
    const svg = api.buildSkySceneSVG({
      cloudPct: i % 15 === 0 ? NaN : (-20 + rand() * 140),
      auroraScore: i % 17 === 0 ? NaN : (-10 + rand() * 120),
      moonUp: rand() > 0.5, moonPct: i % 19 === 0 ? undefined : rand() * 100,
      isTooBright: rand() > 0.7
    });
    assert.ok(!badPattern.test(svg), `SkySceneSVG leaked NaN/undef at i=${i}`);
  }

  // 150 BzChartSVGs (incl. corrupt 1970-01-01 infinite-loop DoS check!)
  const tDos0 = Date.now();
  const dosSvg = api.buildBzChartSVG([
    { time_tag: '1970-01-01T00:00:00Z', bz: -2, by: 0 },
    { time_tag: '2026-11-24T22:00:00Z', bz: -6, by: 1 }
  ], 'Europe/Oslo', 450, null, 'en');
  assert.ok(Date.now() - tDos0 < 200, 'Corrupt 1970 timestamp must NOT hang buildBzChartSVG');
  assert.ok(!badPattern.test(dosSvg) && !cjkRe.test(dosSvg));

  for (let i = 0; i < 150; i++) {
    const lang = i % 2 === 0 ? 'en' : 'zh';
    const len = i % 10 === 0 ? 1 : (2 + Math.floor(rand() * 40));
    const tBase = Date.parse('2026-11-24T20:00:00Z');
    const ser = Array.from({ length: len }, (_, k) => ({
      time_tag: k === 1 && i % 13 === 0 ? 'bad-date' : new Date(tBase + k * (i % 7 === 0 ? 600000 : 60000)).toISOString().slice(0, 19),
      bz: i % 11 === 0 ? NaN : (-20 + rand() * 30), by: rand() * 5
    }));
    const bal = i % 3 === 0 ? api.computeBallisticCoupling(ser, 200 + rand() * 1200) : null;
    const svg = api.buildBzChartSVG(ser, i % 9 === 0 ? 'Bad/TZ' : 'Europe/Oslo', i % 13 === 0 ? NaN : 450, bal, lang);
    assert.ok(!badPattern.test(svg), `BzChartSVG leaked NaN/undef at i=${i}`);
    if (lang === 'en') assert.ok(!cjkRe.test(svg), `BzChartSVG EN leaked CJK at i=${i}`);
  }

  // 150 SkyWaveSVGs
  for (let i = 0; i < 150; i++) {
    const lang = i % 2 === 0 ? 'en' : 'zh';
    const len = i % 12 === 0 ? 0 : (2 + Math.floor(rand() * 12));
    const hrs = Array.from({ length: len }, (_, k) => ({
      time: k === 0 && i % 14 === 0 ? '' : `${String((20 + k) % 24).padStart(2, '0')}:00`,
      clear: i % 11 === 0 ? NaN : rand() * 100,
      score: i % 9 === 0 ? NaN : rand() * 99,
      temp: i % 13 === 0 ? NaN : (-35 + rand() * 65),
      isDay: rand() > 0.7
    }));
    const svg = api.buildSkyWaveSVG(hrs, hrs[1] || null, Math.floor(rand() * 15) - 2, lang);
    assert.ok(!badPattern.test(svg), `SkyWaveSVG leaked NaN/undef at i=${i}`);
    if (lang === 'en') assert.ok(!cjkRe.test(svg), `SkyWaveSVG EN leaked CJK at i=${i}`);
  }

  // 100 CompassRadarSVGs (all corridors + unavailable + XSS payload + missing keys)
  assert.equal(api.buildCompassRadarSVG([{ key: 'here', avg3h: 20 }, { key: 'N', avg3h: 10 }, { key: 'X', avg3h: 10 }, { key: 'Y', avg3h: 10 }, { key: 'Z', avg3h: 10 }], { lat: 69.97, lon: 23.27 }, 'en'), '');
  for (let i = 0; i < 100; i++) {
    const lang = i % 2 === 0 ? 'en' : 'zh';
    const c = api.CHASE_CORRIDORS[i % api.CHASE_CORRIDORS.length];
    const pts = i % 4 === 0 ? api.computeCompassPoints(60 + rand() * 10, 10 + rand() * 20, 60) : [{ key: 'here', label: '📍 目前位置', lat: c.match[0], lon: c.match[1], isOcean: false }, ...c.pts];
    const dirs = pts.map((p, idx) => ({
      ...p,
      label: idx === 1 && i === 0 ? '往東北 <script>x</script>' : p.label,
      avg3h: idx === 2 && i % 5 === 0 ? null : Math.round(rand() * 100),
      unavailable: idx === 2 && i % 5 === 0,
      isOcean: idx === 3 && i % 6 === 0
    }));
    const svg = api.buildCompassRadarSVG(dirs, { lat: c.match[0], lon: c.match[1] }, lang);
    assert.ok(!badPattern.test(svg), `CompassRadarSVG leaked NaN/undef at i=${i}`);
    assert.ok(!svg.includes('<script>'), 'CompassRadarSVG must XML-escape labels');
    if (lang === 'en') assert.ok(!cjkRe.test(svg), `CompassRadarSVG EN leaked CJK at i=${i}: ${svg}`);
  }
});

test('35. explainAuroraScore 100% parity & confidence precedence across 300 seeded fuzz states', () => {
  const rand = mulberry32(0xE491A1);
  const cjkRe = /[\u3400-\u9fff\uf900-\ufaff]/;
  for (let i = 0; i < 300; i++) {
    const lang = i % 2 === 0 ? 'en' : 'zh';
    const params = {
      lat: -75 + rand() * 150, lon: -180 + rand() * 360,
      cloudNow: rand() * 100, sunAlt: -35 + rand() * 50,
      bz: -30 + rand() * 40, speed: 300 + rand() * 900, kp: rand() * 9,
      ovation: rand() < 0.2 ? null : rand() * 100,
      hpiGw: rand() < 0.2 ? null : 10 + rand() * 200,
      newell: rand() < 0.2 ? null : rand() * 55000,
      effMoonPct: rand() * 100, moonPct: rand() * 100, moonAltDeg: -20 + rand() * 60,
      noaaOk: rand() > 0.15, noaaLagMin: rand() > 0.7 ? 65 : 5,
      usedMet: rand() > 0.3, cloudSpan3h: rand() > 0.7 ? 55 : 15,
      cloudConsensus: rand() > 0.6 ? { metAvg3h: 20, omAvg3h: 65, diffPct: 45, level: 'low' } : null,
      lang
    };
    const raw = api.computeAuroraScore(params);
    const exp = api.explainAuroraScore(params);
    assert.equal(exp.score.total, raw.total);
    assert.equal(exp.score.grade, api.tGrade(raw.grade, lang));
    assert.equal(exp.breakdown.skyScore, raw.skyScore);
    assert.equal(exp.breakdown.auroraScore, raw.auroraScore);
    assert.equal(exp.breakdown.darkScore, raw.darkScore);
    const allTxt = [exp.score.formulaText, exp.bottleneck.label, exp.bottleneck.headline, exp.bottleneck.detail, exp.confidence.badgeText, exp.confidence.headline, ...exp.confidence.details].join(' ');
    assert.ok(!/(?:NaN|undefined)/.test(allTxt), `explainAuroraScore leaked NaN/undefined at i=${i}`);
    if (lang === 'en') assert.ok(!cjkRe.test(allTxt), `explainAuroraScore EN leaked CJK at i=${i}: ${allTxt}`);
  }
});

test('36. Full i18n zero-CJK-leak audit across engine outputs & HTML-to-applyStaticI18n coverage', () => {
  const cjkRe = /[\u3400-\u9fff\uf900-\ufaff]/;
  for (const s of ['☀️ 白天', '🌅 晨昏光', '❄️ 雪', '🌧️ 雨雪', '🌟 晴', '⛅ 縫', '☁️ 陰']) {
    assert.ok(!cjkRe.test(api.tSky(s, 'en')), `tSky EN leaked CJK for ${s}`);
  }
  for (const d of ['📍 目前位置', '往東北 Skaidi', '往西北 Alta', '往東南 Oslo', '往西南 Bergen', '往北 60 km', '往南 60 km', '往東 60 km', '往西 60 km']) {
    assert.ok(!cjkRe.test(api.tDirLabel(d, 'en')), `tDirLabel EN leaked CJK for ${d}`);
  }
  const moonEn = api.getMoonState(new Date('2026-11-24T22:00:00Z'), 69.97, 23.27, 'en');
  assert.ok(!cjkRe.test(moonEn.desc), `getMoonState EN desc leaked CJK: ${moonEn.desc}`);

  const geomEn = api.computeViewingGeometry({ lat: 69.97, lon: 23.27, kp: 3, mlt: 0, lang: 'en' });
  assert.ok(!cjkRe.test(geomEn.shortText) && !cjkRe.test(geomEn.direction));

  // Verify every static Chinese text element with an id in index.html is handled in src/app.js or src/i18n.js
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const uiCode = ['src/app.js', 'src/standby-hud.js', 'src/trip-watchlist.js', 'src/trust-sheet.js', 'src/i18n.js'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  const htmlIdsWithCjk = [...html.matchAll(/<([a-z0-9]+)\b[^>]*\bid="([^"]+)"[^>]*>([^<]*[\u3400-\u9fff][^<]*)<\/\1>/gi)];
  const exemptedDynamicIds = new Set(['locName', 'tsLiveTotal']);
  for (const [, , id] of htmlIdsWithCjk) {
    if (exemptedDynamicIds.has(id)) continue;
    const handled = uiCode.includes(`'${id}'`) || uiCode.includes(`"${id}"`) || new RegExp(`\\b${id}\\s*:`).test(uiCode);
    assert.ok(handled, `HTML element #${id} has CJK default text but is not referenced in src/app.js or src/i18n.js!`);
  }
});

test('37. Strict CSP, SW manifest integrity, zero 3rd-party JS & XSS/sink hygiene audit', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const srcFiles = allSrcRelFiles();
  const allSrcCode = srcFiles.map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  const swJs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

  // 1. Parse CSP directives strictly
  const cspMatch = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/);
  assert.ok(cspMatch, 'CSP meta tag missing');
  const csp = cspMatch[1];
  assert.ok(csp.includes("default-src 'self'"));
  assert.ok(csp.includes("script-src 'self'") && !csp.includes("'unsafe-eval'"));
  assert.ok(!/script-src[^;]*unsafe-inline/.test(csp), 'script-src must never allow unsafe-inline');
  assert.ok(csp.includes("object-src 'none'") && csp.includes("base-uri 'self'") && csp.includes("form-action 'none'"));

  // Every fetch() origin across all src/*.js must be allowlisted in connect-src
  const connectMatch = csp.match(/connect-src\s+([^;]+)/);
  assert.ok(connectMatch, 'connect-src missing');
  const allowedConnect = new Set(connectMatch[1].trim().split(/\s+/));
  const fetchUrls = [...allSrcCode.matchAll(/fetch(?:WithTimeout)?\(\s*[`'"](https:\/\/[^/'"`]+)/g)].map(m => m[1]);
  assert.ok(fetchUrls.length >= 10, 'Expected >=10 fetch origins across src/*.js');
  for (const origin of new Set(fetchUrls)) {
    assert.ok(allowedConnect.has(origin), `Origin ${origin} fetched in src/*.js is missing from CSP connect-src!`);
  }

  // 2. Zero external 3rd-party JS or CSS tags
  assert.equal([...html.matchAll(/<script[^>]+src="https?:/gi)].length, 0, 'Zero external 3rd-party JS allowed');
  assert.equal([...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="https?:/gi)].length, 0, 'Zero external CSS allowed');

  // 3. Valid JSON-LD, manifest.json, and all sw.js SHELL_ASSETS exist on disk + cover EVERY src/*.js module
  const jsonLdMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(jsonLdMatch, 'JSON-LD missing');
  assert.doesNotThrow(() => JSON.parse(jsonLdMatch[1]));
  assert.doesNotThrow(() => JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')));

  const assetsMatch = swJs.match(/SHELL_ASSETS\s*=\s*\[([\s\S]*?)\]/);
  assert.ok(assetsMatch, 'SHELL_ASSETS missing in sw.js');
  const assets = [...assetsMatch[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  const assetSet = new Set(assets);
  assert.ok(assets.length >= 10);
  for (const rel of assets) {
    if (rel === './') continue;
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `SW SHELL_ASSET does not exist on disk: ${rel}`);
  }
  for (const srcRel of srcFiles) {
    assert.ok(assetSet.has(`./${srcRel}`), `Module ./${srcRel} MUST be listed in sw.js SHELL_ASSETS for offline PWA support!`);
  }

  // 4. Zero dangerous sinks (eval, new Function, document.write, inline on*= handlers)
  for (const rel of ['index.html', ...srcFiles, 'sw.js']) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!/\beval\s*\(/.test(content), `eval() found in ${rel}`);
    assert.ok(!/\bnew\s+Function\s*\(/.test(content), `new Function() found in ${rel}`);
    assert.ok(!/\bdocument\.write\s*\(/.test(content), `document.write() found in ${rel}`);
  }
  assert.equal([...html.matchAll(/\son[a-z]+\s*=/gi)].length, 0, 'Inline event handlers forbidden under strict CSP');
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.ok(css.includes('env(safe-area-inset-top') && css.includes('env(safe-area-inset-bottom'),
    'styles.css must guard both top (notch/Dynamic Island) and bottom safe-area insets for standalone PWA');
});

test('38. Kyoto Dst, NOAA Propagated SW & WSA-ENLIL parsers + chaos resilience + recovery-phase physics', () => {
  const nowMs = Date.parse('2026-11-24T12:00:00Z');
  // Chaos payloads must never throw
  for (const bad of [null, undefined, '', 42, {}, [], [null], [['time_tag', 'dst']], [{ time_tag: 'bad', dst: 'NaN' }]]) {
    assert.doesNotThrow(() => api.parseKyotoDst(bad, nowMs));
    assert.doesNotThrow(() => api.parsePropagatedSolarWind(bad, nowMs));
    assert.doesNotThrow(() => api.parseEnlilForecast(bad, nowMs));
  }

  // 1. Kyoto Dst object-array & legacy 2D-array formats + stale filter
  const dstObj = api.parseKyotoDst([
    { time_tag: '2026-11-24T10:00:00', dst: -120 },
    { time_tag: '2026-11-24T11:00:00', dst: -145 }
  ], nowMs);
  assert.equal(dstObj.dst, -145);
  assert.equal(dstObj.stormClass, 'intense');
  const dstLegacy = api.parseKyotoDst([['time_tag', 'dst'], ['2026-11-24 11:00:00', '-62']], nowMs);
  assert.equal(dstLegacy.dst, -62);
  assert.equal(dstLegacy.stormClass, 'moderate');
  assert.equal(api.parseKyotoDst([{ time_tag: '2026-11-20T00:00:00', dst: -100 }], nowMs), null);

  // Recovery-phase guard: moderate Dst -60 during quiet northward Bz must NOT inflate score, while intense Dst -150 boosts mid-lat
  const quietRecov = api.computeAuroraScore({ lat: 69.97, lon: 23.27, cloudNow: 0, sunAlt: -20, bz: 4, speed: 380, kp: 1.5, dst: -60 });
  const quietBase = api.computeAuroraScore({ lat: 69.97, lon: 23.27, cloudNow: 0, sunAlt: -20, bz: 4, speed: 380, kp: 1.5, dst: 0 });
  assert.equal(quietRecov.total, quietBase.total, 'Quiet northward-Bz recovery phase Dst=-60 must not inflate score');

  const intenseMid = api.computeAuroraScore({ lat: 55.95, lon: -3.19, cloudNow: 0, sunAlt: -20, bz: -4, speed: 500, kp: 3.0, dst: -180, mlt: 0 });
  assert.equal(intenseMid.outOfZone, null, 'Intense ring-current storm Dst=-180 must unblock Edinburgh even if Kp lags');
  assert.ok(intenseMid.effKp >= 7.0, `Expected effKp >= 7.0 for Dst=-180, got ${intenseMid.effKp}`);

  // 2. NOAA Propagated Solar Wind ETA synchronization
  const prop = api.parsePropagatedSolarWind([
    ['time_tag', 'speed', 'density', 'temperature', 'bx', 'by', 'bz', 'bt', 'vx', 'vy', 'vz', 'propagated_time_tag'],
    ['2026-11-24T11:20:00Z', 310, 2.0, 40000, 1, 2, -3, 4, -310, 0, 0, '2026-11-24T12:24:00Z']
  ], nowMs);
  assert.equal(prop.etaMin, 64);
  const mag = Array.from({ length: 10 }, (_, i) => ({ time_tag: new Date(nowMs - (10 - i) * 60000).toISOString().slice(0, 19), bz: -5, by: 2 }));
  const balSync = api.computeBallisticCoupling(mag, 310, nowMs, prop.etaMin);
  assert.equal(balSync.etaMin, 64, 'computeBallisticCoupling should synchronize with NOAA official propagated ETA');
});

test('39. WSA-ENLIL CME/HSS parser handles reverse-chronological feed & tags matching 3-Night Outlook card', () => {
  const nowDate = new Date('2026-11-24T20:00:00Z');
  const nowMs = nowDate.getTime();
  // Reverse-chronological rows matching real NOAA enlil_time_series.json order
  const enlil = api.parseEnlilForecast([
    { time_tag: '2026-11-26T02:00:00', v_r: 680, earth_particles_per_cm3: 18, cloud: 1 },
    { time_tag: '2026-11-25T23:00:00', v_r: 620, earth_particles_per_cm3: 12, cloud: 1 },
    { time_tag: '2026-11-24T22:00:00', v_r: 360, earth_particles_per_cm3: 4, cloud: 0 }
  ], nowMs);
  assert.ok(enlil && enlil.hasCme && enlil.maxSpeed === 680 && enlil.active);

  const nights = api.summarize3NightOutlook({
    cloudPoints: [
      { dtMs: Date.parse('2026-11-24T22:00:00Z'), clear: 80, isDay: false },
      { dtMs: Date.parse('2026-11-25T23:00:00Z'), clear: 75, isDay: false }
    ],
    kpForecast: [], currentKp: 2.0,
    lat: 69.97, lon: 23.27, timeZone: 'UTC', nowDate, lang: 'en', enlilForecast: enlil
  });
  assert.equal(nights[0].enlilTag, '');
  assert.ok(nights[1].enlilTag.includes('Solar storm 680 km/s'), `Expected Tomorrow night Solar storm tag, got "${nights[1].enlilTag}"`);

  // GPS reverse-geocoding anti-Simplified-Chinese guard (BigDataCloud returns 北雷萨 even for zh-Hant)
  const zhGeo = { countryCode: 'NO', countryName: '挪威', city: '北雷萨', locality: '北雷萨' };
  const enGeo = { countryCode: 'NO', countryName: 'Norway', city: 'Nordreisa', locality: 'Nordreisa' };
  assert.equal(api.formatReverseGeo(zhGeo, 'zh', enGeo), '挪威 · Nordreisa');
  assert.equal(api.formatReverseGeo(zhGeo, 'zh'), '挪威 · 北雷薩');
  assert.equal(api.formatReverseGeo({ countryCode: 'FI', countryName: '芬兰', city: '伊纳里' }, 'zh', { countryCode: 'FI', countryName: 'Finland', city: 'Inari' }), '芬蘭 · Inari');
});

test('40. Dark-window countdown, distance km, Chinese search, cross-tab action synthesizer & Clear Sky % compass', () => {
  const cjkRe = /[\u3400-\u9fff\uf900-\ufaff]/;

  // 1. Distance km (Alta <-> Tromso ~173 km; Tromso <-> Reykjavik >1500 km)
  const dAltaTromso = api.computeDistanceKm(69.9689, 23.2716, 69.6492, 18.9553);
  assert.ok(dAltaTromso > 160 && dAltaTromso < 185, `Expected ~173 km, got ${dAltaTromso}`);
  const dTromsoRvk = api.computeDistanceKm(69.6492, 18.9553, 64.1466, -21.9426);
  assert.ok(dTromsoRvk > 1600, `Expected >1600 km, got ${dTromsoRvk}`);

  // 2. Chinese city query normalization (Traditional & Simplified)
  assert.equal(api.normalizeChineseCityQuery('冰島'), 'Reykjavik');
  assert.equal(api.normalizeChineseCityQuery('特罗姆瑟'), 'Tromso');
  assert.equal(api.normalizeChineseCityQuery('黃刀鎮'), 'Yellowknife');
  assert.equal(api.normalizeChineseCityQuery('Fairbanks'), 'Fairbanks');

  // 3. computeDarkWindow across all 4 Arctic regimes
  const dwWait = api.computeDarkWindow(new Date('2026-03-15T12:00:00Z'), 69.6492, 18.9553, 'Europe/Oslo');
  assert.equal(dwWait.state, 'twilight-wait');
  assert.ok(dwWait.nextDarkHM && dwWait.darkInMin > 60, `Expected valid dark countdown, got ${JSON.stringify(dwWait)}`);

  const dwDark = api.computeDarkWindow(new Date('2026-03-15T22:00:00Z'), 69.6492, 18.9553, 'Europe/Oslo');
  assert.equal(dwDark.state, 'dark');
  assert.ok(dwDark.darkEndHM && dwDark.darkRemainMin > 60, `Expected valid dawn countdown, got ${JSON.stringify(dwDark)}`);

  const dwPolarNight = api.computeDarkWindow(new Date('2026-12-21T12:00:00Z'), 78.15, 16.04, 'Arctic/Longyearbyen');
  assert.equal(dwPolarNight.state, 'polar-night');

  const dwMidnightSun = api.computeDarkWindow(new Date('2026-06-21T22:00:00Z'), 69.6492, 18.9553, 'Europe/Oslo');
  assert.equal(dwMidnightSun.state, 'midnight-sun');

  // 4. Unified Clear Sky % polarity in summarizeCompass & buildCompassRadarSVG
  const dirs = [
    { key: 'here', label: '📍 目前位置', lat: 69.6492, lon: 18.9553, avg3h: 85, nowC: 90, temp: -3, distKm: 0, isOcean: false },
    { key: 'E', label: '往東 Skibotn', lat: 69.39, lon: 20.27, avg3h: 20, nowC: 15, temp: -6, distKm: 62, isOcean: false },
    { key: 'N', label: '往北 Kvaløya', lat: 69.75, lon: 18.5, avg3h: 80, nowC: 80, temp: -2, distKm: 22, isOcean: false },
    { key: 'S', label: '往南 Balsfjord', lat: 69.24, lon: 19.22, avg3h: 70, nowC: 70, temp: -4, distKm: 47, isOcean: false },
    { key: 'W', label: '往西 Sommarøy', lat: 69.63, lon: 18.01, avg3h: 90, nowC: 90, temp: -1, distKm: 36, isOcean: false }
  ];
  const compZh = api.summarizeCompass(dirs, 'zh');
  const compEn = api.summarizeCompass(dirs, 'en');
  assert.equal(compZh.bestKey, 'E');
  assert.equal(compZh.bestClear, 80);
  assert.equal(compZh.hereClear, 15);
  assert.equal(compZh.diff, 65);
  assert.ok(compZh.text.includes('80%'), `Expected Clear Sky 80% in ZH compass summary: ${compZh.text}`);
  assert.ok(compEn.text.includes('80% clear') && !cjkRe.test(compEn.text), `Expected EN clear sky summary without CJK: ${compEn.text}`);

  const svgZh = api.buildCompassRadarSVG(dirs, { lat: 69.6492, lon: 18.9553 }, 'zh');
  const svgEn = api.buildCompassRadarSVG(dirs, { lat: 69.6492, lon: 18.9553 }, 'en');
  assert.ok(svgZh.includes('✓ 80%') && svgZh.includes('晴空 15%') && svgZh.includes('data-dir-key="E"'), 'ZH radar SVG should show unified Clear Sky % with status glyph and clickable data-dir-key');
  assert.ok(svgEn.includes('✓ 80%') && !cjkRe.test(svgEn), 'EN radar SVG should show Clear Sky % with status glyph and zero CJK');

  // 5. Cross-tab synthesizeTonightAction (DRIVE, GO, WAIT, SLEEP, DAYLIGHT)
  const scCloudyActive = api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 88, sunAlt: -20, bz: -8, speed: 550, kp: 4 });
  const driveAct = api.synthesizeTonightAction({ lat: 69.65, lon: 18.96, sc: scCloudyActive, dirResults: dirs, kp: 4, lang: 'en' });
  assert.equal(driveAct.actionType, 'drive');
  assert.equal(driveAct.ctaView, 'dir');
  assert.ok(driveAct.lead.includes('80% clear') && driveAct.lead.includes('62 km') && !cjkRe.test(driveAct.title + driveAct.lead));

  const scClearActive = api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 10, sunAlt: -20, bz: -8, speed: 550, kp: 4 });
  const goAct = api.synthesizeTonightAction({ lat: 69.65, lon: 18.96, sc: scClearActive, dirResults: dirs, kp: 4, lang: 'zh' });
  assert.equal(goAct.actionType, 'go');
  assert.equal(goAct.ctaView, null);

  const scDay = api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 10, sunAlt: 10, bz: -5, speed: 450, kp: 3 });
  const dayAct = api.synthesizeTonightAction({ lat: 69.65, lon: 18.96, sc: scDay, darkWin: dwWait, kp: 3, lang: 'en' });
  assert.equal(dayAct.actionType, 'daylight');
  assert.ok(dayAct.lead.includes(dwWait.nextDarkHM) && !cjkRe.test(dayAct.lead));

  const allCloudyDirs = dirs.map(d => ({ ...d, avg3h: 92, nowC: 92 }));
  const scQuietCloudy = api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 95, sunAlt: -20, bz: 3, speed: 340, kp: 1 });
  const sleepAct = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96, sc: scQuietCloudy, dirResults: allCloudyDirs,
    nights3: [
      { label: 'Tonight', tone: '', bestNightScore: 5, badge: 'Cloudy' },
      { label: 'Tomorrow', tone: 'good', bestNightScore: 52, badge: 'Promising' },
      { label: 'Wed', tone: 'good', bestNightScore: 84, badge: 'Promising' }
    ],
    kp: 1, lang: 'en'
  });
  assert.equal(sleepAct.actionType, 'sleep');
  assert.ok(sleepAct.lead.includes('Wed'), `Expected SLEEP to recommend strictly highest-scoring future night (Wed), got: ${sleepAct.lead}`);

  // 6. 3-Night Outlook exposes bestNightScore for highest-score highlight
  const nightsOrd = api.summarize3NightOutlook({
    cloudPoints: [
      { dtMs: Date.parse('2026-11-24T22:00:00Z'), clear: 65, isDay: false },
      { dtMs: Date.parse('2026-11-25T22:00:00Z'), clear: 95, isDay: false }
    ],
    kpForecast: [
      { ts: Date.parse('2026-11-24T21:00:00Z'), kp: 2.5 },
      { ts: Date.parse('2026-11-25T21:00:00Z'), kp: 5.5 }
    ],
    currentKp: 2.5, lat: 69.97, lon: 23.27, timeZone: 'UTC',
    nowDate: new Date('2026-11-24T20:00:00Z'), lang: 'en'
  });
  assert.ok(nightsOrd[1].bestNightScore > nightsOrd[0].bestNightScore, `Expected Night 2 score (${nightsOrd[1].bestNightScore}) > Night 1 (${nightsOrd[0].bestNightScore})`);
});

test('41. Modular storage.js (SWR LRU, legacy cleanup, corrupt-JSON recovery, offline hydration) & data-client.js (pure snapshot + abort)', async () => {
  // In-memory mock Storage
  const mem = new Map();
  const mockStore = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k)
  };

  // 1. Corrupt JSON self-heals & invalid coordinates are rejected
  mockStore.setItem(storage.STORAGE_KEYS.POS, '{broken json');
  assert.equal(storage.loadSavedPos(mockStore), null);
  assert.equal(mem.has(storage.STORAGE_KEYS.POS), false, 'Corrupt POS JSON should be auto-removed');
  assert.equal(storage.sanitizeSavedPos({ lat: 999, lon: 10 }), null);
  const cleanPos = storage.sanitizeSavedPos({ lat: 64.1466, lon: -21.9426, name: '<b>Bad</b>', tz: 'Not/A_TZ', mode: 'weird' });
  assert.equal(cleanPos.tz, 'auto');
  assert.equal(cleanPos.mode, 'manual');
  assert.ok(!cleanPos.name.includes('<'), 'sanitizeSavedPos must strip angle brackets');

  // 2. SWR cache enforces 5-city LRU cap, prevents cross-city pollution, and cleans up legacy v4 key
  const nowMs = Date.parse('2026-11-24T22:00:00Z');
  mockStore.setItem(storage.STORAGE_KEYS.LEGACY_CACHE, JSON.stringify({ ts: nowMs - 1000, lat: 69.97, lon: 23.27, score: { total: 50 } }));
  for (let i = 0; i < 6; i++) {
    const p = { lat: 60 + i * 2, lon: 10 + i * 2, tz: 'UTC' };
    storage.writeSwrCacheEntry(p, { ts: nowMs + i * 1000, lat: p.lat, lon: p.lon, score: { total: 40 + i } }, mockStore);
  }
  assert.equal(mem.has(storage.STORAGE_KEYS.LEGACY_CACHE), false, 'Writing v6 SWR must remove legacy v4 cache key');
  const swrMap = storage.readSwrCacheMap(mockStore);
  assert.equal(Object.keys(swrMap).length, storage.SWR_MAX_LOCATIONS, 'SWR cache must evict beyond SWR_MAX_LOCATIONS');
  assert.equal(storage.findMatchingOfflineCache({ lat: 60, lon: 10 }, nowMs + 10000, mockStore), null, 'Oldest 6th city must be evicted');
  assert.equal(storage.findMatchingOfflineCache({ lat: 70, lon: 20 }, nowMs + 10000, mockStore)?.score?.total, 45);

  // 3. Pure computeLiveSnapshot + buildSwrPayload + hydrateOfflineState full round-trip
  const pos = { name: '挪威 · Alta', nameEn: 'Norway · Alta', lat: 69.9689, lon: 23.2716, tz: 'Europe/Oslo' };
  const now = new Date('2026-11-24T22:00:00Z');
  const hereHrs = Array.from({ length: 12 }, (_, i) => ({
    dtMs: now.getTime() + i * 3600000,
    time: `${String((23 + i) % 24).padStart(2, '0')}:00`,
    block: 15, clear: 85, temp: -5, windMs: 3, windChill: -9, precip: 0, txt: '🌟 晴', isDay: false
  }));
  const snap = dataClient.computeLiveSnapshot({
    pos, now,
    noaa: {
      magSeries: [{ time_tag: '2026-11-24T21:55:00', bz: -7, by: 2 }],
      windSeries: [{ time_tag: '2026-11-24T21:55:00', speed: 520, density: 6 }],
      kpForecast: [], bz: -7, speed: 520, kp: 4.0, ovation: 65, hpiGw: 55, noaaOk: true, noaaLagMin: 5
    },
    wx: {
      hereHrs, multiDayPts: [{ dtMs: now.getTime(), clear: 85, isDay: false }],
      dirResults: [{ key: 'here', label: '📍 目前位置', lat: pos.lat, lon: pos.lon, avg3h: 15, nowC: 15, temp: -5, distKm: 0 }],
      weatherSourceLabel: 'Yr.no官方', usedMet: true, cloudConsensus: null
    },
    moon: api.getMoonState(now, pos.lat, pos.lon)
  });
  assert.ok(snap.renderState.sc.total >= 50 && snap.scoredHours.length === 12);

  const payload = storage.buildSwrPayload({
    pos, lang: 'en', posName: pos.nameEn, snapshot: snap.renderState,
    verdict: { title: 'Go', lead: 'Clear' }, skySub: '-5°C', aurSub: 'Kp 4.0', darkSub: 'Dark', nowMs: now.getTime()
  });
  const rehydrated = storage.hydrateOfflineState(payload, pos, now.getTime() + 120000);
  assert.ok(rehydrated && rehydrated.scoredHours.length === 12 && rehydrated.renderState.sc.total === snap.renderState.sc.total);

  // 4. fetchWithTimeout respects parent AbortSignal immediately
  const parentCtrl = new AbortController();
  parentCtrl.abort();
  await assert.rejects(
    () => dataClient.fetchWithTimeout('https://example.test', {
      signal: parentCtrl.signal,
      fetchImpl: (_u, { signal }) => new Promise((_, rej) => {
        if (signal.aborted) rej(new Error('Aborted'));
      })
    }),
    /Aborted/
  );
});

test('42. Winter safety gates, geodesic 70°N cache, 3-sector radar SVG, sustained 3-Night outlook & global extreme edge cases', () => {
  // 1. Gale & blowing-snow corridors must NEVER be promoted to DRIVE
  const blizzardDirs = [
    { key: 'here', label: '📍 目前位置', avg3h: 92, isOcean: false, temp: -6, maxWind3h: 4, maxPrecip3h: 0 },
    { key: 'N', label: '往北 Lyngen', avg3h: 15, isOcean: false, roadKm: 75, temp: -8, maxWind3h: 15, maxPrecip3h: 0.4 },
    { key: 'S', label: '往南 Skibotn', avg3h: 20, isOcean: false, roadKm: 118, temp: -5, maxWind3h: 10, maxPrecip3h: 0.6 },
    { key: 'E', label: '往東 Kvaløya', avg3h: 88, isOcean: false, roadKm: 35, temp: -4, maxWind3h: 5, maxPrecip3h: 0 }
  ];
  assert.equal(api.isCorridorHazard(blizzardDirs[1]), true, '15 m/s gale must be hazard');
  assert.equal(api.isCorridorHazard(blizzardDirs[2]), true, '10 m/s + freezing precip blowing snow must be hazard');
  assert.equal(api.isCorridorHazard(blizzardDirs[3]), false, '5 m/s calm route must not be hazard');

  const sumHazZh = api.summarizeCompass(blizzardDirs, 'zh');
  const sumHazEn = api.summarizeCompass(blizzardDirs, 'en');
  assert.equal(sumHazZh.good, false, 'Must not recommend driving when only clearer routes are hazardous');
  assert.equal(sumHazZh.hazardOnly, true);
  assert.match(sumHazZh.text, /強風／吹雪|風險/);
  assert.match(sumHazEn.text, /hazardous|high wind/i);

  const actHaz = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96,
    sc: { total: 12, skyScore: 10, auroraScore: 72, darkScore: 100, isTooBright: false, outOfZone: null, effKp: 4, magLat: 66.5 },
    dirResults: blizzardDirs, kp: 4.0, lang: 'en'
  });
  assert.notEqual(actHaz.actionType, 'drive', 'synthesizeTonightAction must NEVER recommend DRIVE into gale/blizzard');

  // When a safe clear route ALSO exists alongside a gale route, prefer the safe route
  const mixedDirs = [
    blizzardDirs[0],
    blizzardDirs[1],
    { key: 'S', label: '往南 Skibotn', avg3h: 22, isOcean: false, roadKm: 118, temp: -7, maxWind3h: 4, maxPrecip3h: 0 }
  ];
  const sumSafe = api.summarizeCompass(mixedDirs, 'en');
  assert.equal(sumSafe.good, true);
  assert.equal(sumSafe.bestKey, 'S', 'Must pick safe clear Skibotn over gale-force Lyngen');
  const actSafe = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96,
    sc: { total: 12, skyScore: 10, auroraScore: 72, darkScore: 100, isTooBright: false, outOfZone: null, effKp: 4, magLat: 66.5 },
    dirResults: mixedDirs, kp: 4.0, lang: 'en'
  });
  assert.equal(actSafe.actionType, 'drive');
  assert.match(actSafe.lead, /118 km road/, 'Drive lead must cite verified roadKm');

  // 2. High-latitude 70°N offline SWR cache uses true geodesic km (<= 20 km), not broken degree hypot
  const mem = new Map();
  const mockStore = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k)
  };
  const nowMs = Date.parse('2026-11-24T22:00:00Z');
  storage.writeSwrCacheEntry({ lat: 70.0, lon: 23.0 }, { ts: nowMs, lat: 70.0, lon: 23.0, score: { total: 77 } }, mockStore);
  // 0.30° E at 70°N is only ~11.4 km (old Math.hypot <= 0.15 wrongly missed it!)
  assert.equal(storage.findMatchingOfflineCache({ lat: 70.0, lon: 23.3 }, nowMs + 60000, mockStore)?.score?.total, 77);
  // 0.80° E at 70°N is ~30.5 km (> 20 km) -> must NOT match
  assert.equal(storage.findMatchingOfflineCache({ lat: 70.0, lon: 23.8 }, nowMs + 60000, mockStore), null);

  // 3. 3-sector buildCompassRadarSVG (Akureyri / Abisko / Yellowknife / Tekapo): zero Google Maps <a> links + non-color glyphs
  const akureyriPts = api.computeCompassPoints(65.6885, -18.1262);
  assert.equal(akureyriPts.length, 4, 'Akureyri has here + 3 winter-open corridors (no closed F26 south)');
  const akDirs = akureyriPts.map((p, i) => ({
    ...p, avg3h: i === 1 ? 15 : (i === 2 ? 50 : 20), maxWind3h: i === 3 ? 14 : 3, maxPrecip3h: 0, temp: -4
  }));
  const akSvgEn = api.buildCompassRadarSVG(akDirs, { lat: 65.6885, lon: -18.1262 }, 'en');
  const akSvgZh = api.buildCompassRadarSVG(akDirs, { lat: 65.6885, lon: -18.1262 }, 'zh');
  assert.ok(akSvgEn.includes('Closed in winter') && akSvgZh.includes('冬季封閉'), 'Closed direction must show Closed in winter');
  assert.ok(akSvgEn.includes('✓ 85%') && akSvgEn.includes('~ 50%') && akSvgEn.includes('⚠ 80%'), 'SVG wedges must render Red-Light-safe status glyphs');
  assert.ok(!akSvgEn.includes('google.com/maps') && !akSvgEn.includes('<a '), 'SVG wedges must NOT contain accidental Google Maps links');

  // 4. 3-Night Outlook anti-cherry-pick: 1 fluke clear hour in overcast night averages to 2h sustained clear sky
  const flukePts = [
    { dtMs: Date.parse('2026-11-24T20:00:00Z'), clear: 10, block: 90, isDay: false },
    { dtMs: Date.parse('2026-11-24T21:00:00Z'), clear: 80, block: 20, isDay: false },
    { dtMs: Date.parse('2026-11-24T22:00:00Z'), clear: 10, block: 90, isDay: false },
    { dtMs: Date.parse('2026-11-24T23:00:00Z'), clear: 10, block: 90, isDay: false }
  ];
  const n3 = api.summarize3NightOutlook({
    cloudPoints: flukePts,
    kpForecast: [{ ts: Date.parse('2026-11-24T21:00:00Z'), kp: 3.0 }],
    currentKp: 3.0, lat: 69.97, lon: 23.27, timeZone: 'Europe/Oslo',
    nowDate: new Date('2026-11-24T19:00:00Z'), lang: 'en'
  });
  assert.equal(n3[0].bestClear, 45, 'Single fluke 80% hour flanked by 10% overcast must average to 45% (2h sustained)');
  assert.equal(n3[0].clearDarkHrs, 1);

  // 5. Global extremes (Antimeridian, Antarctica, Equator, Pole) & 5 new hubs (Inari, Kiruna, Akureyri, Whitehorse, Tekapo)
  for (const [lat, lon] of [[-44.0, 179.9], [-77.85, 166.67], [0.0, 0.0], [89.5, 0.0]]) {
    const pts = api.computeCompassPoints(lat, lon, 60);
    assert.equal(pts.length, 5);
    assert.equal(pts[1].isGeneric, true, 'Non-hub generic fallback points must carry isGeneric=true');
    for (const p of pts) {
      assert.ok(Number.isFinite(p.lat) && p.lat >= -90 && p.lat <= 90);
      assert.ok(Number.isFinite(p.lon) && p.lon >= -180 && p.lon <= 180);
    }
    const sc = api.computeAuroraScore({ lat, lon, cloudNow: 20, sunAlt: -15, kp: 3, bz: -3, speed: 450 });
    assert.ok(Number.isFinite(sc.total) && sc.total >= 0 && sc.total <= 99);
  }
  for (const [lat, lon, zhKey, enKey] of [
    [68.9060, 27.0275, 'Inari', 'Finland · Inari'],
    [67.8558, 20.2253, 'Kiruna', 'Sweden · Kiruna'],
    [65.6885, -18.1262, 'Akureyri', 'Iceland · Akureyri'],
    [60.7212, -135.0568, 'Whitehorse', 'Canada · Whitehorse'],
    [-44.0047, 170.4771, 'Lake Tekapo', 'New Zealand · Lake Tekapo']
  ]) {
    const m = api.matchKnownCity(lat, lon);
    assert.ok(m && m.zh.includes(zhKey) && m.en === enKey, `Missing KNOWN_CITIES entry for ${enKey}`);
  }
  assert.equal(api.normalizeChineseCityQuery('阿克雷里'), 'Akureyri');
  assert.equal(api.normalizeChineseCityQuery('蒂卡波'), 'Lake Tekapo');
});

test('43. Global dual-model NWP routing/blending & Airport METAR Laser Ceilometer Optimal Interpolation', () => {
  const nowMs = Date.parse('2026-11-24T21:30:00Z');

  // 1. Station matching (all key hubs within 55 km; distant ocean/Tokyo returns null)
  const nearTromso = api.findNearestMetarStation(69.6492, 18.9553);
  assert.equal(nearTromso?.icao, 'ENTC');
  assert.ok(nearTromso.distKm <= 10);
  const nearMsp = api.findNearestMetarStation(44.9778, -93.2650);
  assert.equal(nearMsp?.icao, 'KMSP');
  assert.equal(nearMsp?.iemId, 'MSP', 'CONUS US stations must use 3-letter FAA ID on IEM');
  assert.equal(api.findNearestMetarStation(35.6762, 139.6503), null, 'Tokyo outside 55km registry must return null');
  assert.equal(api.findNearestMetarStation(NaN, 18), null);

  // 2. IEM JSON & MET Norway raw METAR parsers + 90-min freshness / chaos rejection
  const iemOvc = api.parseIemMetarCurrent({
    data: [{ station: 'CYZF', utc_valid: '2026-11-24T21:00:00Z', skyc1: 'OVC', skyl1: 300, wxcodes: ['-SN', 'BR'], raw: 'CYZF 242100Z OVC003 -SN BR' }]
  }, nowMs);
  assert.ok(iemOvc && iemOvc.effCloud === 100 && iemOvc.ceilingM === 91 && iemOvc.skyCode === 'OVC' && iemOvc.ageMin === 30);

  const iemClr = api.parseIemMetarCurrent({
    data: [{ station: 'PAFA', utc_valid: '2026-11-24T21:10:00Z', skyc1: 'CLR', skyl1: null, raw: 'PAFA 242110Z CLR' }]
  }, nowMs);
  assert.ok(iemClr && iemClr.effCloud === 0 && iemClr.clearPct === 100 && iemClr.ceilingM === null);

  // Stale (>90m) & malformed payloads must safely return null
  assert.equal(api.parseIemMetarCurrent({ data: [{ station: 'PAFA', utc_valid: '2026-11-24T19:00:00Z', skyc1: 'CLR' }] }, nowMs), null);
  assert.equal(api.parseIemMetarCurrent(null, nowMs), null);
  assert.equal(api.parseIemMetarCurrent({ data: [{}] }, nowMs), null);

  const metNo = api.parseMetNorwayMetarText(
    'ENTC 242050Z 19010KT 9999 FEW012 01/M01 Q1029=\nENTC 242120Z 19014KT 9999 -RA SCT008 BKN011 01/M00 Q1028=',
    nowMs
  );
  assert.ok(metNo && metNo.icao === 'ENTC' && metNo.ageMin === 10 && metNo.effCloud >= 85 && metNo.ceilingM === 335);
  assert.equal(api.parseMetNorwayMetarText('garbage text', nowMs), null);

  // 3. Strictly causal Optimal Interpolation assimilation (smooth decay across +0h..+6h + +7/+8h handoff, untouched at +9h)
  const baseHrs = Array.from({ length: 10 }, (_, i) => ({
    time: `${String((21 + i) % 24).padStart(2, '0')}:00`, dtMs: nowMs + i * 3600000,
    block: 10, clear: 90, txt: '🌟 晴', temp: -5, precip: 0, windMs: 2, isDay: false, sunAlt: -20
  }));
  const fus = api.assimilateMetarNowcast(baseHrs, iemOvc, 5);
  assert.equal(fus.applied, true);
  assert.equal(fus.discrepancyFlag, true, '90% forecast-vs-METAR gap must flag discrepancy');
  assert.ok(
    fus.hours[0].block > fus.hours[1].block && fus.hours[1].block > fus.hours[2].block &&
    fus.hours[2].block > fus.hours[3].block && fus.hours[3].block > fus.hours[4].block &&
    fus.hours[4].block > fus.hours[6].block && fus.hours[6].block > fus.hours[7].block &&
    fus.hours[7].block > fus.hours[8].block && fus.hours[8].block > 10,
    'OI weight must decay smoothly & monotonically across +0h -> +8h without +3h->+4h cliff'
  );
  assert.equal(fus.hours[9].block, 10, 'Hours >= +9h must remain untouched NWP forecast');
  assert.equal(fus.hours[0].block + fus.hours[0].clear, 100);
  // Distant station (>55km) must NOT be assimilated
  assert.equal(api.assimilateMetarNowcast(baseHrs, iemOvc, 80).applied, false);

  // 4. v80 4-Center Independent Global NWP Super-Ensemble selector, extractor, and blender
  assert.equal(api.selectOpenMeteoModels(69.65, 18.96), null, 'Nordic box uses MET Norway primary');
  assert.deepEqual(api.selectNordicSecondaryModels(), ['ecmwf_ifs025', 'ukmo_seamless', 'icon_seamless'], 'Nordics must pair MET Norway with 3 independent global centers');
  assert.deepEqual(api.selectOpenMeteoModels(64.13, -21.94), ['best_match', 'ecmwf_ifs025', 'ukmo_seamless', 'icon_seamless'], 'Iceland must use 4-center super-ensemble');
  assert.deepEqual(api.selectOpenMeteoModels(62.46, -114.44), ['best_match', 'ecmwf_ifs025', 'ukmo_seamless', 'icon_seamless'], 'Canada/Global must use 4-center super-ensemble');

  const multiHourly = {
    time: [Math.floor(nowMs / 1000), Math.floor(nowMs / 1000) + 3600],
    cloud_cover_best_match: [20, 40], cloud_cover_low_best_match: [20, 40], cloud_cover_mid_best_match: [0, 0], cloud_cover_high_best_match: [0, 0],
    cloud_cover_icon_seamless: [80, 60], cloud_cover_low_icon_seamless: [80, 60], cloud_cover_mid_icon_seamless: [0, 0], cloud_cover_high_icon_seamless: [0, 0],
    precipitation_best_match: [0, 0], temperature_2m_best_match: [1, 1], wind_speed_10m_best_match: [10, 10]
  };
  const hBm = api.extractOpenMeteoModelHourly(multiHourly, 'best_match');
  const hIc = api.extractOpenMeteoModelHourly(multiHourly, 'icon_seamless');
  const hrs1 = api.parseOpenMeteoHourly12(hBm, 64.13, -21.94, 'Atlantic/Reykjavik', new Date(nowMs), 0);
  const hrs2 = api.parseOpenMeteoHourly12(hIc, 64.13, -21.94, 'Atlantic/Reykjavik', new Date(nowMs), 0);
  const blended = api.blendHourlyForecasts(hrs1, hrs2);
  assert.equal(blended[0].block, 50, '50/50 physical blend of 20% and 80% must equal 50%');
  assert.equal(blended[1].block, 50, '50/50 physical blend of 40% and 60% must equal 50%');

  // Global dual-model consensus outside Nordics must unlock High confidence & NOT claim MET Norway 2.5km
  const expGlobal = api.explainAuroraScore({
    lat: 64.13, lon: -21.94, cloudNow: 15, sunAlt: -20, bz: -5, speed: 500, kp: 3.5,
    usedMet: false, noaaOk: true, noaaLagMin: 5, lang: 'en',
    cloudConsensus: { metAvg3h: 15, omAvg3h: 20, diffPct: 5, mae3h: 5, matchedHours: 3, level: 'high' }
  });
  assert.equal(expGlobal.confidence.level, 'high', 'Dual-model consensus outside Nordics must achieve High confidence');
  assert.ok(!expGlobal.confidence.headline.includes('MET Norway'), `Non-Nordic confidence copy must not mention MET Norway: ${expGlobal.confidence.headline}`);

  // 5. Hardened METAR edge-case regressions (TEMPO/RMK strip, CB/VV///, compound -DZRA, Feb-31 Date.UTC rollover)
  const tempoClr = api.parseMetNorwayMetarText('ENTC 242120Z 19008KT CAVOK 01/M01 Q1028 TEMPO BKN015 RMK WIND 2600FT 30017KT=', nowMs);
  assert.ok(tempoClr && tempoClr.effCloud === 0 && tempoClr.skyCode === 'CLR', 'Future TEMPO BKN015 must NOT overwrite current CAVOK');
  const cbSky = api.parseMetarSkyCover([], [], '', 'ENTC 242120Z 19014KT 9999 -DZRA BKN008CB 01/M00 Q1028');
  assert.ok(cbSky && cbSky.effCloud >= 85 && cbSky.skyCode === 'BKN' && cbSky.ceilingM === 244 && cbSky.hasPrecipFog, 'Must parse BKN008CB and compound -DZRA');
  const vvObs = api.parseMetarSkyCover([], [], '', 'CYZF 242100Z 02008KT 1/2SM SN VV/// M10/M10');
  assert.ok(vvObs && vvObs.effCloud === 100 && vvObs.skyCode === 'VV', 'VV/// obscured sky must yield effCloud=100, skyCode=VV');
  const snOnly = api.parseMetarSkyCover([], [], '-SN', 'ENTC 242100Z -SN');
  assert.ok(snOnly && snOnly.skyCode === 'WX' && snOnly.effCloud >= 85, 'Snow without sky layer must NOT return skyCode CLR');
  // Feb 31 Date.UTC rollover guard: Jan 31 METAR evaluated on Mar 4 must be rejected as stale (NOT wrapped to Mar 3!)
  const mar4Ms = Date.parse('2026-03-04T00:10:00Z');
  assert.equal(api.parseMetNorwayMetarText('ENTC 312350Z 19008KT CAVOK 00/M02 Q1010=', mar4Ms), null, 'Date.UTC Feb-31 rollover must not resurrect stale Jan-31 METAR');
});

test('44. Overcast CME shock verdict never contradicts score with fake rising copy', () => {
  const scNow = api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 91, sunAlt: -20, bz: -8, speed: 550, kp: 5 });
  const scNext = api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 95, sunAlt: -20, bz: -12, speed: 650, kp: 5 });
  const actZh = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96, sc: scNow, scNext, bal: { etaMin: 34, shockActive: true }, lang: 'zh'
  });
  const actEn = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96, sc: scNow, scNext, bal: { etaMin: 34, shockActive: true }, lang: 'en'
  });
  assert.ok(!actZh.lead.includes('升至'), `Overcast shock must not say 升至 when scNext=${scNext.total}: ${actZh.lead}`);
  assert.ok(/雲層偏厚|厚雲|多雲/.test(actZh.lead) && actZh.ctaView === 'dir', 'Overcast shock must warn about clouds and link to Clear-Sky Radar');
  assert.ok(!actEn.title.toLowerCase().includes('rising') && actEn.ctaView === 'dir', `EN overcast shock must not claim rising: ${actEn.title}`);

  // Chart 2: Frameless HH:MM Best callout must stay anchored over far-left best hour (x=56), never shifted to middle daytime!
  const hrsLeftBest = Array.from({ length: 12 }, (_, i) => ({
    time: `${String((6 + i) % 24).padStart(2, '0')}:00`,
    clear: i === 0 ? 63 : 30, block: i === 0 ? 37 : 70, score: i === 0 ? 18 : 0, temp: 2,
    isDay: i >= 3 && i <= 8
  }));
  const svgLeft = api.buildSkyWaveSVG(hrsLeftBest, hrsLeftBest[0], 0, 'zh');
  const svgLeftUnsel = api.buildSkyWaveSVG(hrsLeftBest, hrsLeftBest[0], 1, 'zh');
  assert.ok(svgLeft.includes('>06:00 最佳<'), 'Best callout must include exact best hour 06:00');
  assert.ok(svgLeftUnsel.includes('data-role="best-dot" cx="56.0"'), 'Best indicator dot must anchor directly to 06:00 (x=56)');
  assert.ok(svgLeft.includes('x="92.0" y="13.5"'), 'Best callout must stay clamped near left edge above 06:00, not shifted to x=224');
  assert.ok(svgLeft.includes('天色過亮'), 'Contiguous daylight band must be clearly labeled');
});

test('45. Gate 0B parity & edge-case regressions (hour[0] Hero match, BR mist, CME warn, 6h Night+2, view strip, Abisko)', async () => {
  const { computeLiveSnapshot } = await import('../src/data-client.js');

  // 1. hour[0] score must strictly equal Hero Ring sc.total even with upstream L1 shock + Kyoto Dst -160 nT + twilight boundary
  const now = new Date('2026-03-20T17:05:00Z'); // Near twilight in Alta (69.97°N)
  const hrs12 = Array.from({ length: 12 }, (_, i) => ({
    time: `${String((18 + i) % 24).padStart(2, '0')}:00`,
    dtMs: now.getTime() + i * 3600000 + 1500000,
    block: 10, clear: 90, txt: '🌟 晴', temp: -4, precip: 0, windMs: 3, windChill: -7,
    isDay: false, sunAlt: -12 // Intentionally differs from now sunAlt to test nowOverride parity
  }));
  const magSeries = [
    { time_tag: '2026-03-20 16:00:00.000', bz: -2, by: 1 },
    { time_tag: '2026-03-20 17:04:00.000', bz: -14, by: 2 }
  ];
  const windSeries = [
    { time_tag: '2026-03-20 16:00:00.000', speed: 380, density: 4 },
    { time_tag: '2026-03-20 17:04:00.000', speed: 700, density: 28 } // Upstream L1 shock NOT yet at Earth
  ];
  const pos = { name: '挪威 · Alta', nameEn: 'Norway · Alta', lat: 69.9689, lon: 23.2716, tz: 'Europe/Oslo' };
  const moon = api.getMoonState(now, pos.lat, pos.lon);
  const snap = computeLiveSnapshot({
    pos, now, moon,
    noaa: { magSeries, windSeries, kpForecast: [], bz: -14, speed: 700, kp: 4.0, ovation: 55, hpiGw: 45, kyotoDst: { dst: -160 }, noaaOk: true },
    wx: { hereHrs: hrs12, multiDayPts: [], dirResults: [] }
  });
  assert.equal(snap.scoredHours[0].score, snap.renderState.sc.total, 'hours[0].score must exactly match Hero Ring sc.total');

  // 2. parseMetarSkyCover excludes shallow mist (BR) from 85% overcast clamp
  const brClear = api.parseMetarSkyCover(['CLR'], [null], 'BR', 'ENTC 242100Z 00000KT 3000 BR SKC M18/M20 Q1024');
  assert.ok(brClear && brClear.effCloud === 0 && !brClear.hasPrecipFog, `Clear sky with runway mist BR must stay clear, got ${brClear?.effCloud}%`);

  // 3. parseNoaaAlerts distinguishes CME Sudden Impulse WARNING from arrived SUMMARY
  const tNow = Date.parse('2026-03-20T18:00:00Z');
  const cmeWarn = api.parseNoaaAlerts([
    { product_id: 'WARSUD', issue_datetime: '2026-03-20 17:40:00.000', message: 'WARNING: Geomagnetic Sudden Impulse expected' }
  ], tNow);
  assert.equal(cmeWarn.kind, 'cme-shock');
  assert.equal(cmeWarn.isWarning, true, 'WARSUD warning must set isWarning=true');
  const cmeArr = api.parseNoaaAlerts([
    { product_id: 'SUMSUD', issue_datetime: '2026-03-20 17:40:00.000', message: 'SUMMARY: Geomagnetic Sudden Impulse 24 nT' }
  ], tNow);
  assert.equal(cmeArr.kind, 'cme-shock');
  assert.equal(cmeArr.isWarning, false, 'SUMSUD arrival summary must set isWarning=false');

  // 4. parseMetNorwayMultiDay preserves 6h step duration & next_6_hours precipitation; 3-Night sums real hours & avoids false mid-lat Kp gate when Kp missing
  const met6h = {
    properties: {
      timeseries: [
        { time: '2026-11-26T18:00:00Z', data: { instant: { details: { cloud_area_fraction: 10, cloud_area_fraction_low: 10, cloud_area_fraction_medium: 0, cloud_area_fraction_high: 0 } }, next_6_hours: { details: { precipitation_amount: 0 } } } },
        { time: '2026-11-27T00:00:00Z', data: { instant: { details: { cloud_area_fraction: 10, cloud_area_fraction_low: 10, cloud_area_fraction_medium: 0, cloud_area_fraction_high: 0 } }, next_6_hours: { details: { precipitation_amount: 0 } } } },
        { time: '2026-11-27T06:00:00Z', data: { instant: { details: { cloud_area_fraction: 10, cloud_area_fraction_low: 10, cloud_area_fraction_medium: 0, cloud_area_fraction_high: 0 } }, next_6_hours: { details: { precipitation_amount: 9.0 } } } }
      ]
    }
  };
  const mdPts = api.parseMetNorwayMultiDay(met6h, 69.97, 23.27, 'Europe/Oslo', new Date('2026-11-24T20:00:00Z'));
  assert.equal(mdPts[0].stepHrs, 6, '6-hour MET Norway step must record stepHrs=6');
  assert.ok(mdPts[2].block >= 65, `Heavy next_6_hours precipitation (9mm/6h=1.5mm/h) must occlude sky, got ${mdPts[2].block}`);
  const osloNights = api.summarize3NightOutlook({
    cloudPoints: mdPts, kpForecast: [], currentKp: 2.0,
    lat: 59.91, lon: 10.75, timeZone: 'Europe/Oslo', nowDate: new Date('2026-11-24T20:00:00Z'), lang: 'en'
  });
  assert.equal(osloNights[2].kpAvailable, false);
  assert.equal(osloNights[2].badge, 'Updating', `Mid-lat +2 Nights with missing Kp must show Updating, not false Kp gate: ${osloNights[2].badge}`);
  assert.ok(osloNights[2].clearDarkHrs >= 12, `6h MET Norway clear steps must sum to >=12 hrs, got ${osloNights[2].clearDarkHrs}`);

  // 5. buildShareUrl strips transient ?view=dir shortcut param; Abisko corridor puts Torneträsk E and Kiruna S
  const cleanedUrl = api.buildShareUrl('https://peteryux.github.io/nordic-aurora-radar/?view=dir&lang=zh', pos, 'en');
  assert.ok(!cleanedUrl.includes('view='), `buildShareUrl must strip transient view param: ${cleanedUrl}`);
  const abiskoPts = api.computeCompassPoints(68.3495, 18.8312);
  const abE = abiskoPts.find(p => p.key === 'E');
  const abS = abiskoPts.find(p => p.key === 'S');
  assert.ok(abE?.label.includes('Torneträsk') && abS?.label.includes('Kiruna'), 'Abisko E must be Torneträsk and S must be Kiruna');
});

test('46. Gate 1 1P UX regressions: honest Cloudy <30% 3-Night verdict & consumer Overview zero-jargon contract', () => {
  // 1. Reproduces real-device screenshot case (20% clear sky, Kp 2.7, no G2+ storm):
  //    must honestly classify as Cloudy / 雲偏厚 instead of misleading Watchable / 可留意
  const nowDate = new Date('2026-11-24T18:00:00Z');
  const cloudyPts = [
    { dtMs: Date.parse('2026-11-24T20:00:00Z'), clear: 20, isDay: false },
    { dtMs: Date.parse('2026-11-24T21:00:00Z'), clear: 20, isDay: false },
    { dtMs: Date.parse('2026-11-24T22:00:00Z'), clear: 18, isDay: false },
    { dtMs: Date.parse('2026-11-25T21:00:00Z'), clear: 82, isDay: false },
    { dtMs: Date.parse('2026-11-25T22:00:00Z'), clear: 85, isDay: false }
  ];
  const kpF = [
    { ts: Date.parse('2026-11-24T21:00:00Z'), kp: 2.7 },
    { ts: Date.parse('2026-11-25T21:00:00Z'), kp: 3.3 }
  ];
  const zhNights = api.summarize3NightOutlook({
    cloudPoints: cloudyPts, kpForecast: kpF, currentKp: 2.7,
    lat: 69.97, lon: 23.27, timeZone: 'Europe/Oslo', nowDate, lang: 'zh'
  });
  const enNights = api.summarize3NightOutlook({
    cloudPoints: cloudyPts, kpForecast: kpF, currentKp: 2.7,
    lat: 69.97, lon: 23.27, timeZone: 'Europe/Oslo', nowDate, lang: 'en'
  });
  assert.equal(zhNights[0].badge, '雲層過厚', `20% clear / Kp 2.7 must classify as 雲層過厚, got ${zhNights[0].badge}`);
  assert.equal(zhNights[0].tone, '', `20% clear / Kp 2.7 must not get warm/good tone, got ${zhNights[0].tone}`);
  assert.equal(enNights[0].badge, 'Cloudy', `20% clear / Kp 2.7 must classify as Cloudy, got ${enNights[0].badge}`);
  // Clear 82%+ night is never Cloudy; its tone follows the unified 0-99 tiers (full moon + Kp 3.3 peaks just under 40 → Watch)
  assert.notEqual(zhNights[1].tone, '', 'Clear 82%+ night must never be classified Cloudy/Weak');
  assert.equal(zhNights[1].tone, zhNights[1].bestNightScore >= 40 ? 'good' : 'warn', 'Clear night tone must follow unified 40-point Good threshold');

  // 2. Consumer UI (src/app.js) must NOT render od-enlil (CME ~489km/s) jargon onto 3-Night Outlook cards
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
  assert.ok(!appSrc.includes('od-enlil'), 'Consumer 3-Night Outlook cards must not render od-enlil CME speed jargon');
  assert.ok(appSrc.includes('syncBannerBudget'), 'App must enforce Banner Budget = 1 arbitration');
});

test('47. 24-hour forecast physics & UX guardrails (24h parsing, 6h-step guard, +3h Kp leak guard, bestTonight, dtMs & midnight SVG)', () => {
  const now = new Date('2026-11-24T20:00:00Z'); // 21:00 CET in Tromsø
  const nowMs = now.getTime();

  // 1. MET Norway 24h parser stops cleanly if feed switches to 6h steps early
  const metSeries = [];
  for (let i = 0; i < 20; i++) {
    metSeries.push({
      time: new Date(nowMs + i * 3600000).toISOString(),
      data: { instant: { details: { cloud_area_fraction: 15, air_temperature: -5, wind_speed: 3 } } }
    });
  }
  // Inject 6h jump after hour 19
  metSeries.push({
    time: new Date(nowMs + 25 * 3600000).toISOString(),
    data: { instant: { details: { cloud_area_fraction: 10, air_temperature: -6, wind_speed: 2 } } }
  });
  const parsedMet = api.parseMetNorwayHourly12({ properties: { timeseries: metSeries } }, 69.65, 18.96, 'Europe/Oslo', now, 24);
  assert.equal(parsedMet.length, 20, `6h-step guard must stop cleanly at 20 hourly steps, got ${parsedMet.length}`);
  assert.ok(parsedMet[0].nightKey && parsedMet[0].localDate, 'Parsed hours must include astronomical nightKey & localDate');

  // 2. Open-Meteo 24h parser returns 24 hours when requested, while default remains 12 (backwards compatibility)
  const omTimes = Array.from({ length: 36 }, (_, i) => Math.floor((nowMs + i * 3600000) / 1000));
  const omHourly = {
    time: omTimes,
    cloud_cover: omTimes.map(() => 20),
    cloud_cover_low: omTimes.map(() => 10),
    cloud_cover_mid: omTimes.map(() => 10),
    cloud_cover_high: omTimes.map(() => 0),
    temperature_2m: omTimes.map(() => -4),
    wind_speed_10m: omTimes.map(() => 12),
    precipitation: omTimes.map(() => 0)
  };
  assert.equal(api.parseOpenMeteoHourly12(omHourly, 69.65, 18.96, 'Europe/Oslo', now).length, 12);
  const om24 = api.parseOpenMeteoHourly12(omHourly, 69.65, 18.96, 'Europe/Oslo', now, null, 24);
  assert.equal(om24.length, 24, 'Open-Meteo 24h horizon must return 24 hourly rows');

  // 3. +3h Kp storm-leakage guardrail: missing kpForecast must NEVER clone live Kp 7.5 onto +12h..+23h
  const scoredLeak = api.scoreHourlyForecast12(om24, {
    lat: 69.65, lon: 18.96, kpForecast: [], fallbackKp: 7.5, bz: -18, speed: 680
  });
  assert.equal(scoredLeak.hours[0].kpFc, 7.5, 'Hour 0 keeps live Kp 7.5');
  assert.ok(scoredLeak.hours[12].kpFc <= 2.5, `Hour +12 without kpForecast must damp fallback Kp <= 2.5, got ${scoredLeak.hours[12].kpFc}`);

  // 4. bestTonight isolates tonight's nightKey even when tomorrow evening (+22h) has higher Kp
  const kpTomorrowStorm = [
    { ts: nowMs, kp: 2.0 },
    { ts: nowMs + 3 * 3600000, kp: 2.0 },
    { ts: nowMs + 6 * 3600000, kp: 2.0 },
    { ts: nowMs + 21 * 3600000, kp: 6.5 }
  ];
  const scoredSplit = api.scoreHourlyForecast12(om24, {
    lat: 69.65, lon: 18.96, kpForecast: kpTomorrowStorm, fallbackKp: 2.0
  });
  assert.equal(scoredSplit.bestTonight.nightKey, scoredSplit.activeNightKey, 'bestTonight must stay within tonight nightKey');
  assert.notEqual(scoredSplit.bestAurora.nightKey, scoredSplit.activeNightKey, 'bestAurora across 24h picks tomorrow storm');

  // 5. 24h SVG renders cleanly with midnight boundary, 4h X-ticks (<=6 ticks), and zero NaN
  const svg24Zh = api.buildSkyWaveSVG(scoredSplit.hours, scoredSplit.bestAurora, 2, 'zh');
  const svg24En = api.buildSkyWaveSVG(scoredSplit.hours, scoredSplit.bestAurora, 2, 'en');
  assert.ok(!svg24Zh.includes('NaN') && !svg24En.includes('NaN'), '24h SVG must contain zero NaN');
  assert.ok(svg24Zh.includes('data-role="midnight-line"'), '24h SVG must draw calm midnight boundary hairline');
  assert.ok(!svg24Zh.includes('stroke-dasharray'), '24h SVG must stay calm with zero dashed-line clutter');
  assert.ok(!/[\u3400-\u9fff]/.test(svg24En), 'EN 24h SVG must contain zero CJK characters');
});

test('48. Morning-hour 3-Night rollover & VLM QA regressions (Lofoten 09:03 winter, Reykjavik 08:22 activeNightKey, overcast daylight)', () => {
  // 1. Reproduces user iPhone screenshot: Lofoten 09:03 AM CET on Nov 25 (winter, dark at 15:00!)
  //    MUST show 今晚 11/25 (NOT 今晚 11/24 天色偏亮 無暗空!)
  const lofotenMorning = new Date('2026-11-25T08:03:00Z'); // 09:03 CET
  const lofotenPts = [
    { dtMs: Date.parse('2026-11-25T08:30:00Z'), clear: 15, isDay: true },  // 09:30 CET daytime
    { dtMs: Date.parse('2026-11-25T10:30:00Z'), clear: 25, isDay: true },  // 11:30 CET daytime
    { dtMs: Date.parse('2026-11-25T16:30:00Z'), clear: 68, isDay: false }, // 17:30 CET TONIGHT dark!
    { dtMs: Date.parse('2026-11-25T17:30:00Z'), clear: 64, isDay: false },
    { dtMs: Date.parse('2026-11-25T18:30:00Z'), clear: 66, isDay: false },
    { dtMs: Date.parse('2026-11-26T18:30:00Z'), clear: 74, isDay: false },
    { dtMs: Date.parse('2026-11-26T19:30:00Z'), clear: 72, isDay: false }
  ];
  const lofotenNights = api.summarize3NightOutlook({
    cloudPoints: lofotenPts,
    kpForecast: [
      { ts: Date.parse('2026-11-25T18:00:00Z'), kp: 3.7 },
      { ts: Date.parse('2026-11-26T18:00:00Z'), kp: 5.0 }
    ],
    currentKp: 2.7, lat: 68.23, lon: 14.56, timeZone: 'Europe/Oslo', nowDate: lofotenMorning, lang: 'zh'
  });
  assert.equal(lofotenNights[0].label, '今晚 11/25', `At 09:03 AM on 11/25, Night 0 must be 今晚 11/25, got ${lofotenNights[0].label}`);
  assert.notEqual(lofotenNights[0].badge, '天色過亮', `Winter Lofoten 09:03 AM must NEVER show 天色偏亮 / 無暗空, got ${lofotenNights[0].badge}`);
  assert.ok(lofotenNights[0].bestClear >= 60, `Expected tonight clear sky >=60%, got ${lofotenNights[0].bestClear}%`);

  // 2. Late-night 02:00 AM with remaining dark hours still stays on tonight's active session (11/24)
  const lateNight = new Date('2026-11-25T01:00:00Z'); // 02:00 CET
  const latePts = [
    { dtMs: Date.parse('2026-11-25T01:30:00Z'), clear: 80, isDay: false },
    { dtMs: Date.parse('2026-11-25T02:30:00Z'), clear: 82, isDay: false }
  ];
  const lateNights = api.summarize3NightOutlook({
    cloudPoints: latePts, kpForecast: [{ ts: Date.parse('2026-11-25T00:00:00Z'), kp: 4.0 }],
    currentKp: 4.0, lat: 68.23, lon: 14.56, timeZone: 'Europe/Oslo', nowDate: lateNight, lang: 'zh'
  });
  assert.equal(lateNights[0].label, '今晚 11/24', 'At 02:00 AM with dark hours remaining, Night 0 stays on ongoing 11/24 night');

  // 3. Reykjavik 08:22 AM (pre-sunrise dark) must set activeNightKey to TODAY (2026-11-25) so tonight 02:00 is not Tomorrow
  const rvkNow = new Date('2026-11-25T08:00:00Z');
  const rvkTimes = Array.from({ length: 24 }, (_, i) => Math.floor((rvkNow.getTime() + i * 3600000) / 1000));
  const rvk24 = api.parseOpenMeteoHourly12({
    time: rvkTimes, cloud_cover: rvkTimes.map(() => 20), temperature_2m: rvkTimes.map(() => 2),
    wind_speed_10m: rvkTimes.map(() => 10), precipitation: rvkTimes.map(() => 0)
  }, 64.15, -21.94, 'Atlantic/Reykjavik', rvkNow, 0, 24);
  const rvkScored = api.scoreHourlyForecast12(rvk24, { lat: 64.15, lon: -21.94, fallbackKp: 3.0 });
  assert.equal(rvkScored.activeNightKey, '2026-11-25', '08:00 AM pre-sunrise activeNightKey must be today (2026-11-25)');

  // 4. Overcast daylight wait (<25% clear) must not call 5% clear "Best window / 今晚最晴時段"
  const qtAct = api.synthesizeTonightAction({
    lat: -45.03, lon: 168.66,
    sc: { total: 0, skyScore: 7, auroraScore: 2, darkScore: 0, isTooBright: true, outOfZone: null },
    bestDark: { time: '05:00', clear: 5, score: 0 },
    darkWin: { state: 'twilight-wait', nextDarkHM: '21:28', darkInMin: 6 },
    kp: 1.0, lang: 'zh'
  });
  assert.ok(!qtAct.lead.includes('最晴時段'), `5% clear overcast must not say 最晴時段: ${qtAct.lead}`);
  assert.ok(/雲層偏厚|厚雲|多雲/.test(qtAct.lead), `5% clear overcast must honestly mention clouds: ${qtAct.lead}`);
});



test('49. 3-Night Outlook unified 0-99 scoring parity, unified tiers & explicit ★ Best label', () => {
  // 1. Reproduces user iPhone screenshot (Lofoten 10:15 AM, full moon): Tonight peaked at ~32 on the 24h chart
  //    but the old ad-hoc formula labeled all three nights green 條件佳. Now every night uses computeAuroraScore.
  const mk = (day, hours, clears) => hours.map((h, i) => ({ dtMs: Date.parse(`2026-11-${day}T${String(h).padStart(2, '0')}:30:00Z`), clear: clears[i], isDay: false }));
  const pts = [
    ...mk(25, [16, 17, 18, 19, 20, 21, 22], [68, 64, 66, 60, 55, 50, 48]),
    ...mk(26, [16, 17, 18, 19, 20, 21, 22, 23], [73, 73, 73, 73, 73, 73, 73, 73]),
    ...mk(27, [18, 19, 20], [48, 48, 48])
  ];
  const kpF = [
    { ts: Date.parse('2026-11-25T18:00:00Z'), kp: 3.7 },
    { ts: Date.parse('2026-11-26T18:00:00Z'), kp: 5.0 },
    { ts: Date.parse('2026-11-27T18:00:00Z'), kp: 3.7 }
  ];
  const args = { cloudPoints: pts, kpForecast: kpF, currentKp: 2.7, lat: 68.23, lon: 14.56, timeZone: 'Europe/Oslo', nowDate: new Date('2026-11-25T09:15:00Z') };
  const zh = api.summarize3NightOutlook({ ...args, lang: 'zh' });
  const en = api.summarize3NightOutlook({ ...args, lang: 'en' });

  // Parity: Tonight's peak equals the max of the SAME computeAuroraScore over its dark hours
  const tonightPts = pts.filter(p => p.dtMs < Date.parse('2026-11-26T06:00:00Z'));
  const directPeak = Math.max(...tonightPts.map(p => {
    const dt = new Date(p.dtMs);
    return api.computeAuroraScore({
      lat: 68.23, lon: 14.56, cloudNow: 100 - p.clear, sunAlt: api.computeSolarElevation(dt, 68.23, 14.56),
      bz: 0, speed: 400, kp: 3.7, ovation: null, mlt: api.computeMLT(dt, 68.23, 14.56),
      effMoonPct: api.getMoonState(dt, 68.23, 14.56).effMoonPct
    }).total;
  }));
  assert.equal(zh[0].bestNightScore, directPeak, `Tonight peak must equal computeAuroraScore peak ${directPeak}, got ${zh[0].bestNightScore}`);
  assert.ok(zh[0].bestNightScore < 40, `Full-moon 66% / Kp 3.7 night must stay below Good tier, got ${zh[0].bestNightScore}`);
  assert.equal(zh[0].tone, 'warn');
  assert.equal(zh[0].badge, '普通');
  assert.ok(zh[1].bestNightScore > zh[0].bestNightScore && zh[1].bestNightScore >= 40, `73% / Kp 5.0 G1 night must clearly outscore tonight, got ${zh[1].bestNightScore}`);
  assert.equal(zh[1].tone, 'good');
  assert.ok(['適合觀測', '極佳'].includes(zh[1].badge), `Good night badge must be a unified tier, got ${zh[1].badge}`);
  assert.ok(zh[2].bestNightScore < zh[1].bestNightScore && zh[2].tone !== 'good', '48% / Kp 3.7 night must not be labeled Good');
  assert.ok(zh.every(n => n.scoreAvailable === true), 'All three scored nights expose scoreAvailable');
  assert.ok(!zh.some(n => ['條件佳', '可留意', '有機會'].includes(n.badge)), 'Legacy vague badges must be gone');
  assert.ok(!en.some(n => ['Prime', 'Watch', 'Promising', 'Weak'].includes(n.badge)), 'EN tiers must use Excellent/Good/Fair/Low');
  assert.ok(!en.some(n => /[\u3400-\u9fff]/.test(`${n.label}${n.badge}`)), 'EN outlook must contain zero CJK');

  // 1b. When the hourly chart (with live L1 solar wind blended into +1..3h) covers tonight, its peak IS tonight's score
  const chartHours = tonightPts.map((p, i) => ({ dtMs: p.dtMs, isDay: false, score: i === 1 ? 93 : 20 }));
  const withChart = api.summarize3NightOutlook({ ...args, lang: 'zh', chartHours });
  assert.equal(withChart[0].bestNightScore, 93, `Tonight ~score must equal hourly chart peak 93, got ${withChart[0].bestNightScore}`);
  assert.equal(withChart[0].badge, '極佳');
  assert.equal(api.summarize3NightOutlook({ ...args, lang: 'en', chartHours })[0].badge, 'Excellent');
  assert.equal(withChart[1].bestNightScore, zh[1].bestNightScore, 'Nights beyond chart coverage keep their own unified score');

  // 2. scoreAvailable is false for Updating / Too bright / Out of zone so the UI shows a status instead of a fake score
  const pending = api.summarize3NightOutlook({ cloudPoints: [], kpForecast: [], currentKp: null, lat: 68.23, lon: 14.56, timeZone: 'Europe/Oslo', nowDate: new Date('2026-11-25T09:15:00Z'), lang: 'en' });
  assert.ok(pending.every(n => n.scoreAvailable === false && n.badge === 'Updating'));
  const polarDay = api.summarize3NightOutlook({
    cloudPoints: [{ dtMs: Date.parse('2026-06-21T22:00:00Z'), clear: 90, isDay: true }],
    kpForecast: [{ ts: Date.parse('2026-06-21T21:00:00Z'), kp: 5 }], currentKp: 5,
    lat: 69.65, lon: 18.96, timeZone: 'Europe/Oslo', nowDate: new Date('2026-06-21T12:00:00Z'), lang: 'en'
  });
  assert.equal(polarDay[0].badge, 'Too bright');
  assert.equal(polarDay[0].scoreAvailable, false);
  const taipei = api.summarize3NightOutlook({ cloudPoints: pts, kpForecast: kpF, currentKp: 3, lat: 25.03, lon: 121.56, timeZone: 'Asia/Taipei', nowDate: new Date('2026-11-25T09:15:00Z'), lang: 'en' });
  assert.ok(taipei.every(n => n.scoreAvailable === false && n.badge === 'Out of zone'));

  // 3. Consumer UI: explicit ★ Best pill gated at the unified 40-point Good tier
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
  assert.ok(appSrc.includes('od-flag-pill'), '3-Night best night must carry an explicit ★ Best pill');
  assert.ok(appSrc.includes("(n.bestNightScore ?? 0) < 40"), '★ Best must only appear when the top night reaches the Good tier');
  assert.ok(!appSrc.includes('od-tilde'), 'Scores are bare integers (no ~ prefix)');
  assert.ok(appSrc.includes('outlookInfoBtn'), 'Forecast uncertainty is explained via the card-level info button');
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.ok(!/\.od-best\s*\{[^}]*var\(--green-bg\)/.test(css), 'Best night must not use the unexplained green background fill');
});

test('50. Bilingual copy, localization & single-metric chart clarity lint gate (zh-TW / EN / color semantics / 24h / °C-°F)', async () => {
  const { STATIC_TEXT_MAP, LOADING_PLACEHOLDER_MAP } = await import('../src/i18n.js');

  // 1. Static text & loading placeholder maps: zero CJK in EN, zero banned mainland/HK terms or legacy EN jargon, no /100 or ~score
  const BANNED_ZH = /信息|默认|屏幕|视频|貼士|數據|網絡|分佈|持平|天頂|後晚|・|＆|\.\.\./;
  const BANNED_EN = /\b(Prime Conditions|Latitude Gate|Daylight Gate|All Pillars|Conf:|laser adj|No Winter Rd|Ov \d)/;
  const SCORE_TILDE = /~\s*\d/;
  const SLASH_100 = /\/100\b/;
  const ZH_SCORE_FEN = /指數[^。，；\n]{0,12}\d+\s*分(?!鐘)/;

  for (const [k, pair] of Object.entries({ ...STATIC_TEXT_MAP, ...LOADING_PLACEHOLDER_MAP })) {
    const [zh, en] = pair;
    if (k !== 'langValTxt' && k !== 'railLangTxt') assert.ok(!/[\u3400-\u9fff]/.test(en), `EN static key ${k} leaked CJK: ${en}`);
    assert.ok(!BANNED_ZH.test(zh), `ZH static key ${k} contains banned wording/punctuation: ${zh}`);
    assert.ok(!BANNED_EN.test(en), `EN static key ${k} contains banned jargon: ${en}`);
    assert.ok(!SCORE_TILDE.test(zh) && !SCORE_TILDE.test(en), `Static key ${k} uses banned ~score prefix`);
    assert.ok(!SLASH_100.test(zh) && !SLASH_100.test(en), `Static key ${k} uses banned /100 suffix`);
    assert.ok(!ZH_SCORE_FEN.test(zh), `ZH static key ${k} uses 分 as score unit: ${zh}`);
  }

  // 2. Engine outputs (verdict, synthesizeTonightAction, explainAuroraScore, summarize3NightOutlook, tGrade) across representative states
  const nowDate = new Date('2026-11-25T20:00:00Z');
  const states = [
    api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 10, sunAlt: -15, bz: -8, speed: 620, kp: 5.2, ovation: 75 }),
    api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 85, sunAlt: -15, bz: -6, speed: 550, kp: 4.5, ovation: 60 }),
    api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 10, sunAlt: 5, bz: -2, speed: 400, kp: 2.0, ovation: 20 }),
    api.computeAuroraScore({ lat: 25.03, lon: 121.56, cloudNow: 10, sunAlt: -20, bz: -2, speed: 400, kp: 3.0, ovation: 0 })
  ];
  for (const sc of states) {
    for (const lang of ['zh', 'en']) {
      const v = api.evaluateVerdict({ lat: 69.65, lon: 18.96, kp: 4.0, scoreObj: sc, lang });
      const act = api.synthesizeTonightAction({ lat: 69.65, lon: 18.96, sc, kp: 4.0, lang });
      const exp = api.explainAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 10, sunAlt: -15, bz: -5, speed: 500, kp: 4.0, ovation: 50, lang });
      const gr = api.tGrade(sc.grade, lang);
      const blob = [v.kicker, v.title, v.lead, act.title, act.lead, act.ctaLabel, exp.bottleneck.label, exp.confidence.badgeText, gr].join(' | ');
      if (lang === 'en') {
        assert.ok(!/[\u3400-\u9fff]/.test(blob), `EN engine output leaked CJK: ${blob}`);
        assert.ok(!BANNED_EN.test(blob), `EN engine output contains banned jargon: ${blob}`);
      } else {
        assert.ok(!BANNED_ZH.test(blob), `ZH engine output contains banned wording: ${blob}`);
        assert.ok(!ZH_SCORE_FEN.test(blob), `ZH engine output uses 分 as score unit: ${blob}`);
      }
      assert.ok(!SLASH_100.test(blob), `${lang} engine output contains /100: ${blob}`);
      assert.ok(!/[!！]/.test(`${v.title}${act.title}`), `${lang} verdict title must not use exclamation mark: ${v.title}`);
    }
  }

  // 3. 3-Night Outlook date/weekday format, badge length budgets & unified tier colors (no blue for Low, no red for Cloudy)
  const pts = [0, 1, 2].flatMap(d => [20, 22, 23].map(h => ({
    dtMs: Date.UTC(2026, 10, 25 + d, h, 0, 0),
    clear: d === 0 ? 15 : (d === 1 ? 88 : 55),
    isDay: false
  })));
  const kpF = [0, 1, 2].map(d => ({ ts: Date.UTC(2026, 10, 25 + d, 21, 0, 0), kp: d === 1 ? 5.5 : 2.3 }));
  const nEn = api.summarize3NightOutlook({ cloudPoints: pts, kpForecast: kpF, currentKp: 2.3, lat: 69.65, lon: 18.96, timeZone: 'Europe/Oslo', nowDate, lang: 'en' });
  const nZh = api.summarize3NightOutlook({ cloudPoints: pts, kpForecast: kpF, currentKp: 2.3, lat: 69.65, lon: 18.96, timeZone: 'Europe/Oslo', nowDate, lang: 'zh' });
  for (const n of nEn) {
    assert.match(n.dayLabel, /^(Tonight|Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/, `EN dayLabel invalid: ${n.dayLabel}`);
    assert.ok(!/^\d{1,2}\/\d{1,2}$/.test(n.dateLabel), `EN dateLabel must never use numeric M/D: ${n.dateLabel}`);
    assert.ok(n.badge.length <= 12, `EN od-badge exceeds 12-char budget: ${n.badge}`);
  }
  for (const n of nZh) {
    assert.match(n.dayLabel, /^(今晚|週[一二三四五六日])$/, `ZH dayLabel invalid: ${n.dayLabel}`);
    assert.ok(n.badge.length <= 6, `ZH od-badge exceeds 6-char budget: ${n.badge}`);
  }
  assert.equal(nEn[0].badge, 'Cloudy');
  assert.equal(nEn[0].badgeColor, '#8b94a5', 'Cloudy night must use muted grey (never red)');
  assert.equal(nEn[0].bestWindow, '', 'Cloudy/Low (<18) night must not show a fake peak time window');
  assert.ok(['#34f0b0', '#25b88a'].includes(nEn[1].badgeColor), `Good/Excellent night must use green/emerald, got ${nEn[1].badgeColor}`);
  assert.equal(nEn[1].bestWindow, '21–00', `21–23 UTC (22–00 CET) evening peak must produce 21–00 window, got ${nEn[1].bestWindow}`);

  // 4. Single-metric hourly chart clarity + zero dual-axis polyline + separated clear-sky strip + no temperature row
  const hrs24 = Array.from({ length: 24 }, (_, i) => ({
    dtMs: Date.UTC(2026, 10, 25, 11 + i, 0, 0),
    time: `${String((11 + i) % 24).padStart(2, '0')}:00`,
    clear: i < 4 ? 20 : 85,
    block: i < 4 ? 80 : 15,
    score: i < 4 ? 0 : (i === 11 ? 52 : 30),
    temp: -4,
    isDay: i < 4
  }));
  const waveEn = api.buildSkyWaveSVG(hrs24, hrs24[11], 11, 'en');
  const waveZh = api.buildSkyWaveSVG(hrs24, hrs24[11], 11, 'zh');
  assert.ok(!waveEn.includes('<polyline') && !waveZh.includes('<polyline'), 'Hourly chart must NOT overlay a clear-sky polyline on the score Y-axis');
  assert.ok(waveEn.includes('data-role="y-title"') && waveEn.includes('Score (0–99)'), 'EN hourly chart must label its single Y-axis metric');
  assert.ok(waveZh.includes('data-role="y-title"') && waveZh.includes('觀測指數'), 'ZH hourly chart must label its single Y-axis metric');
  assert.ok(waveEn.includes('>Clear<') && waveZh.includes('>晴空<'), 'Hourly chart must render the separated clear-sky context strip');
  assert.ok(!waveEn.includes('°') && !waveZh.includes('°'), 'Hourly chart axis must not clutter X-axis with temperature degrees');
  assert.ok(!waveEn.includes('#2ed39e') && !waveEn.includes('#818cf8'), 'Hourly chart must use CSS variables (zero hardcoded hex leaks in red-mode)');

  // 5. Solar wind & compass color semantics: Low/Cloudy = var(--muted), Red = driving hazard ONLY
  const bzLow = api.buildBzChartSVG(
    Array.from({ length: 20 }, (_, i) => ({ time_tag: `2026-11-25 20:${String(i).padStart(2, '0')}:00`, bz: 2 })),
    'UTC', 350, null, 'en'
  );
  assert.ok(bzLow.includes('data-role="y-title"') && bzLow.includes('var(--muted)'), 'Bz chart Low state must use var(--muted), not blue');
  assert.ok(!bzLow.includes('#66bdff') && !bzLow.includes('#22d3ee'), 'Bz chart must not use hardcoded blue/cyan hex');

  const radarCloudy = api.buildCompassRadarSVG([
    { key: 'here', avg3h: 90 },
    { key: 'N', label: '往西北 Grøtfjord', lat: 69.7794, lon: 18.5453, roadKm: 42, avg3h: 90, maxWind3h: 3, maxPrecip3h: 0, temp: -2 },
    { key: 'E', label: '往東南 Skibotn', lat: 69.3911, lon: 20.2683, roadKm: 118, avg3h: 20, maxWind3h: 15, maxPrecip3h: 1, temp: -3 }
  ], { lat: 69.6492, lon: 18.9553 }, 'en');
  assert.ok(radarCloudy.includes('var(--muted)') && radarCloudy.includes('var(--red)'), 'Radar must use muted grey for cloudy and reserve red strictly for hazards');
  assert.ok(radarCloudy.includes('data-km="42"') && radarCloudy.includes('data-km="118"') && !radarCloudy.includes(' A146,146'), 'Radar must use continuous 360° polar plotting (not rigid 4-pie wedges)');

  // 6. Fixed 24h chart, °C/°F unit switcher & zero-hex ring glow in app/HTML
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
  assert.ok(!html.includes('hz12Btn') && !html.includes('hz24Btn'), 'Fixed 24h chart must not include legacy 12h/24h toggle');
  assert.ok(html.includes('id="unitBtn"') && appSrc.includes('detectTempUnit') && !appSrc.includes('fmtTempC'), 'App must support °C/°F via detectTempUnit + fmtTemp + #unitBtn');
  assert.ok(!appSrc.includes('${sc.color}88'), 'Ring drop-shadow must use CSS var color-mix (zero hex leak in red-mode)');

  // 7. SEO & AI-Search (GEO) integrity: clean canonical (no conflicting ?lang=en hreflang/sitemap), sitemap, robots.txt, llms-full.txt & 10 valid spot pages
  assert.ok(html.includes('rel="canonical"') && !html.includes('hreflang="en"'), 'index.html must keep clean self-canonical without conflicting ?lang=en hreflang');
  const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  assert.ok(!sitemap.includes('?lang=en'), 'sitemap.xml must only list canonical URLs (no ?lang=en duplicate)');
  const robots = fs.readFileSync(path.join(ROOT, 'robots.txt'), 'utf8');
  const llmsFull = fs.readFileSync(path.join(ROOT, 'llms-full.txt'), 'utf8');
  assert.ok(robots.includes('OAI-SearchBot') && robots.includes('PerplexityBot') && robots.includes('Sitemap:'), 'robots.txt must welcome AI search crawlers and point to sitemap.xml');
  assert.ok(llmsFull.includes('Tromsø') && llmsFull.includes('Queenstown'), 'llms-full.txt must document global & Nordic destinations');
  for (const slug of ['tromso', 'lofoten', 'alta', 'abisko', 'rovaniemi', 'reykjavik', 'akureyri', 'fairbanks', 'yellowknife', 'queenstown']) {
    const spHtml = fs.readFileSync(path.join(ROOT, 'spots', slug, 'index.html'), 'utf8');
    assert.ok(sitemap.includes(`/spots/${slug}/`), `sitemap.xml missing /spots/${slug}/`);
    assert.ok(spHtml.includes(`spots/${slug}/`) && !spHtml.includes('NaN') && !spHtml.includes('undefined'), `spot page ${slug} invalid`);
    const ldMatch = spHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(ldMatch && JSON.parse(ldMatch[1])['@graph'].length >= 2, `spot page ${slug} must contain valid JSON-LD`);
  }

  // 8. Central glossary (src/glossary.js) is the single source of truth & precached in sw.js
  const { TERMS } = await import('../src/glossary.js');
  const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  assert.ok(swSrc.includes('./src/glossary.js'), 'sw.js SHELL_ASSETS must precache ./src/glossary.js');
  assert.equal(TERMS.clearSky.zh, '晴空率', 'Central glossary clearSky zh term must stay 晴空率');
  for (const rel of ['src/aurora-engine.js', 'src/charts.js', 'src/i18n.js', 'src/app.js']) {
    const modSrc = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(modSrc.includes('./glossary.js'), `${rel} must import central TERMS from ./glossary.js`);
  }
  // 9. Trust Sheet official verification links use canonical live visual pages (not stale 3-day text or raw JSON)
  assert.ok(html.includes('https://www.spaceweather.gov/communities/aurora-dashboard-experimental'), 'index.html must link to NOAA Aurora Dashboard');
  assert.ok(html.includes('https://www.spaceweather.gov/products/alerts-watches-and-warnings'), 'index.html must link to live NOAA Storm Alerts & Watches');
  assert.ok(html.includes('https://www.spaceweather.gov/products/solar-wind') && html.includes('https://kp.gfz.de/en/hp30-hp60'), 'index.html must link to NOAA Solar Wind and GFZ Hp30');
  assert.ok(!html.includes('swpc.noaa.gov/products/3-day-forecast') && !html.includes('spaceweather.gov/products/3-day-forecast'), 'Trust Sheet must not link to twice-daily stale 3-day-forecast text page');

  // 10. v28 credibility & stability guardrails: Night+1/+2 2h fluke-smoothing, Nordic ECMWF, <=20km corridor METAR, per-feed fallback & horizon-honest UI
  const flukePts = [
    ...[18, 19, 20, 21, 22].map((h, i) => ({ dtMs: Date.parse(`2026-11-26T${h}:00:00Z`), clear: i === 2 ? 95 : 5, isDay: false })),
    ...[18, 19, 20, 21, 22].map((h) => ({ dtMs: Date.parse(`2026-11-27T${h}:00:00Z`), clear: 95, isDay: false }))
  ];
  const flukeOut = api.summarize3NightOutlook({
    cloudPoints: flukePts,
    kpForecast: [{ ts: Date.parse('2026-11-26T18:00:00Z'), kp: 5.0 }, { ts: Date.parse('2026-11-27T18:00:00Z'), kp: 5.0 }],
    currentKp: 3, lat: 69.65, lon: 18.96, timeZone: 'Europe/Oslo', nowDate: new Date('2026-11-25T12:00:00Z'), lang: 'en'
  });
  assert.ok(flukeOut[1].bestNightScore < flukeOut[2].bestNightScore - 20, `Night+1 1h cloud fluke (${flukeOut[1].bestNightScore}) must score well below sustained clear Night+2 (${flukeOut[2].bestNightScore})`);
  const dcSrc = fs.readFileSync(path.join(ROOT, 'src/data-client.js'), 'utf8');
  assert.ok(dcSrc.includes('models=ecmwf_ifs025'), 'Nordic Open-Meteo comparison must request independent ecmwf_ifs025');
  assert.ok(dcSrc.includes('dMetar <= 20') && !dcSrc.includes('dMetar <= 55'), 'Corridor METAR OI must be capped at <=20 km to protect inland rain shadows');
  assert.ok(dcSrc.includes('prevRaw?.magSeries') && dcSrc.includes('liveAge <= 60'), 'NOAA & METAR must retain stale-on-error fallback to prevent score cliffs');
  assert.ok(appSrc.includes('chartHours: state.renderState.scoredHours'), 'Background ENLIL re-render must preserve chartHours parity');
  assert.ok(html.includes('id="tsConfDetail"') && !html.includes('id="outlookNote" class="od-note" hidden'), 'Trust Sheet must include #tsConfDetail and #outlookNote must be visible by default');

  // 11. v34 Dynamic Type, zero-bleed scrim, unified 夜空暗度 vocabulary, zero SVG white-RGBA leaks & Early Warning meter
  const cssSrc = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  const chartsSrc = fs.readFileSync(path.join(ROOT, 'src/charts.js'), 'utf8');
  assert.ok(cssSrc.includes('-apple-system-body') && !cssSrc.includes('html { font-size: 16px;'), 'CSS must support iOS Dynamic Type instead of locking html to fixed 16px');
  assert.ok(cssSrc.includes('body.a11y-large .factors') && cssSrc.includes('body.a11y-large .outlook-grid'), 'CSS must provide Dynamic Type reflow for 3-col metrics and 3-night outlook');
  assert.ok(cssSrc.includes('body::after') && cssSrc.includes('body.red-mode::after'), 'CSS must render a fixed bottom edge scrim beneath floating nav to prevent iOS home-indicator text bleed');
  assert.ok(appSrc.includes('syncFontScaleClass') && appSrc.includes("'a11y-large'"), 'app.js must compute live root font-size scale for real iOS Dynamic Type reflow');
  assert.ok(!html.includes('與月光') && !appSrc.includes('月光 ${') && !appSrc.includes('月亮已落下'), 'Overview UI must unify darkness terminology to 夜空暗度/暗度/全暗 (zero 月光 vocabulary drift)');
  assert.ok(!chartsSrc.includes('rgba(255,255,255'), 'src/charts.js must use CSS custom properties (--chart-grid/--chart-axis/--svg-cloud-fill) with zero hardcoded white RGBA red-mode leaks');
  const mFull = api.getMoonState(new Date('2026-11-24T14:53:00Z'), 69.97, 23.27);
  assert.equal(typeof mFull.waxing, 'boolean', 'getMoonState must expose boolean waxing phase');
  const moonCrescentSvg = api.buildMoonPhaseIcon({ pct: 28, up: true, waxing: true, isTooBright: false });
  assert.ok(moonCrescentSvg.includes('var(--moon-fill)') && !moonCrescentSvg.includes('#fff'), 'Moon phase icon must use var(--moon-fill) for zero-leak red-mode');
  const skyIcoSvg = api.buildSkyFactorIcon(90, false);
  const aurIcoSvg = api.buildAuroraFactorIcon(82);
  const odIcoSvg = api.buildOutlookSkyIcon({ score: 84, clearPct: 94, scoreAvailable: true });
  assert.ok(skyIcoSvg.includes('<svg') && aurIcoSvg.includes('<svg') && odIcoSvg.includes('<svg'), 'All visual micro-icons must render valid SVGs');
  const swMeterOpen = api.buildSolarWindMeterHtml({ bz: -6.8, speed: 540, en: false });
  const swMeterBuild = api.buildSolarWindMeterHtml({ bz: -2.0, speed: 500, energy: 34, en: false });
  const swMeterBurst = api.buildSolarWindMeterHtml({ bz: 1.0, speed: 380, energy: 28, burstActive: true, en: false });
  const swMeterNull = api.buildSolarWindMeterHtml({ bz: null, speed: null, en: false });
  assert.ok(swMeterOpen.includes('sw-meter-dot') && swMeterOpen.includes('可能爆發'), 'Early-warning signal bar must render human-readable burst signal meter');
  assert.ok(swMeterBuild.includes('var(--amber)') && swMeterBuild.includes('sw-axis-on">增強'), 'Early-warning meter must match curve/badge unified building threshold (>=25)');
  assert.ok(swMeterBurst.includes('var(--green)') && swMeterBurst.includes('sw-axis-on">爆發中') && !swMeterBurst.includes('sw-axis-on">增強'),
    'Active overhead ground/GOES burst must lift meter into green 爆發中 zone (never contradict with yellow 增強)');
  assert.equal(swMeterNull, '', 'Early-warning signal bar must hide cleanly when Bz is unavailable');

  // 12. v35 interactive 2h satellite curve scrubbing (#bzChart + #bzDetail)
  assert.ok(html.includes('id="bzDetail"') && appSrc.includes('bindBzScrubbing') && appSrc.includes('selectBzPoint'), '2h satellite chart must wire interactive scrubbing and #bzDetail readout');
  const bzSeries = Array.from({ length: 24 }, (_, i) => ({
    time_tag: new Date(Date.UTC(2026, 10, 25, 14, i * 5, 0)).toISOString().replace('T', ' ').slice(0, 19),
    bz: i < 12 ? 0.8 : -4.2,
    bt: 6.5
  }));
  const bzScrubSvg = api.buildBzChartSVG(bzSeries, 'Europe/Oslo', 480, api.computeBallisticCoupling(bzSeries, 480), 'zh', 14);
  const bzNoScrubSvg = api.buildBzChartSVG(bzSeries, 'Europe/Oslo', 480, api.computeBallisticCoupling(bzSeries, 480), 'zh', -1);
  assert.ok(bzScrubSvg.includes('data-role="scrubber"') && bzScrubSvg.includes('data-role="scrubber-dot"'), 'buildBzChartSVG must render interactive vertical scrubber hairline and active point dot when selectedIdx is set');
  assert.ok(!bzNoScrubSvg.includes('data-role="scrubber"'), 'buildBzChartSVG must omit scrubber elements when selectedIdx is -1');

  // 13. v36 Direction B (Nordic Atmospheric 1P) & 5-expert cross-generational P0 contracts
  assert.ok(!cssSrc.includes('body.red-mode .hero-tag'), 'v36 must remove legacy sepia filter hack on .hero-tag in red-mode');
  assert.ok(cssSrc.includes('grid-template-columns: 25fr 37fr 38fr;'), 'Solar-wind meter axis must align honestly to real 25%/62% thresholds');
  assert.ok(cssSrc.includes('minmax(4.2em, auto) 20px 1fr auto'), 'a11y-large 3-night outlook must keep EN/ZH day labels aligned');
  assert.ok(cssSrc.includes('body.red-mode .dir.hazard'), 'red-mode must distinguish hazard cards structurally (dashed border)');
  assert.ok(html.includes('id="hrPrevBtn"') && html.includes('id="hrNextBtn"') && html.includes('id="bzPrevBtn"') && html.includes('id="bzNextBtn"'), 'Both interactive charts must provide glove-friendly 44px stepper buttons');
  assert.ok(html.includes('id="ringSubLbl" class="ring-sub"') && !html.includes('id="ringSubLbl" class="sr-only"'), 'Hero score label (觀測指數) must be visible above the score');
  assert.ok(!html.includes('class="f-track"'), '3-condition strip must drop shouting mini progress bars');
  assert.ok(appSrc.includes('fmtWinterDrive') && appSrc.includes('auroraStrengthWord') && appSrc.includes('仍要導航'), 'app.js must expose winter drive time, plain aurora strength word, and honest hazard navigation CTA');
  assert.ok(appSrc.includes('420 - 56 - 10'), 'bindWaveScrubbing plotW must match buildSkyWaveSVG padR=10 with zero touch drift');
  // Verify WCAG AA (>=4.5:1) contrast of all red-mode text tokens against red-mode --surface (#0e0101)
  const relLum = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (h1, h2) => {
    const l1 = relLum(h1), l2 = relLum(h2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const redBlock = cssSrc.match(/body\.red-mode\s*\{([^}]+)\}/)?.[1] || '';
  const redTok = name => redBlock.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1];
  const redSurf = redTok('surface');
  assert.ok(redSurf, 'body.red-mode must define hex --surface');
  for (const tok of ['text', 'text-soft', 'muted', 'green', 'amber', 'blue', 'red']) {
    const hex = redTok(tok);
    assert.ok(hex, `body.red-mode must define hex --${tok}`);
    const ratio = contrast(hex, redSurf);
    assert.ok(ratio >= 4.5, `body.red-mode --${tok} (${hex}) vs --surface (${redSurf}) contrast ${ratio.toFixed(2)}:1 < 4.5:1 WCAG AA`);
  }

  // 14. v37 Zero-Filter GPU Atmospheric Breathing & Arctic Battery Gate
  const skyClear = api.buildSkySceneSVG({ cloudPct: 10, auroraScore: 86, moonUp: false, moonPct: 14, isTooBright: false });
  const skyCloudy = api.buildSkySceneSVG({ cloudPct: 86, auroraScore: 20, moonUp: true, moonPct: 78, isTooBright: false });
  const skyDay = api.buildSkySceneSVG({ cloudPct: 30, auroraScore: 80, moonUp: false, moonPct: 0, isTooBright: true });
  for (const s of [skyClear, skyCloudy, skyDay]) {
    assert.ok(!s.includes('<filter') && !s.includes('feGaussianBlur'), 'v37 buildSkySceneSVG must eliminate all per-frame SVG blur filters');
  }
  assert.ok(skyClear.includes('class="star-tw"') && skyClear.includes('aurCoreG'), 'Clear dark sky should render subtle star twinkle and soft feathered aurora core');
  assert.ok(!skyCloudy.includes('class="star-tw"') && !skyDay.includes('class="star-tw"'), 'Overcast or bright sky must omit star twinkle');
  assert.ok(skyCloudy.includes('cldSoftG'), 'Cloudy sky must render zero-filter radial feathered cloud gradients');
  assert.ok(cssSrc.includes('contain: strict;') && cssSrc.includes('translate3d('), 'styles.css must isolate .sky-backdrop with contain: strict and GPU translate3d');
  assert.ok(cssSrc.includes('body.red-mode .star-tw') && cssSrc.includes('body.anim-paused .star-tw'), 'Ambient sky & star twinkle must pause in red-mode and anim-paused');
  assert.ok(appSrc.includes('state.redModeEnabled') && appSrc.includes("state.activeView !== 'home'") && appSrc.includes('state.alertEnabled') && appSrc.includes('> 220'), 'syncAnimBatteryGuard must pause ambient GPU breathing on red-mode, non-home tabs, Wake-Lock monitor, and scrollY > 220');

  // 15. v38 1P 120fps ProMotion Scroll & Touch Architecture
  const skyBlk = cssSrc.match(/\.sky-backdrop\s*\{([^}]+)\}/)?.[1] || '';
  assert.ok(skyBlk.includes('position: absolute') && !skyBlk.includes('position: fixed'), '.sky-backdrop must scroll naturally with Hero (position: absolute) to eliminate fixed-sky header seam');
  assert.ok(cssSrc.includes('.hdr::before') && cssSrc.includes('body.is-scrolled .hdr::before { opacity: 1; }') && !cssSrc.includes('backdrop-filter 0.22s'), 'Sticky header must pre-mount glass layer on ::before and animate opacity only (zero backdrop-filter transition stutter)');
  const cardBlk = cssSrc.match(/\.card\s*\{([^}]+)\}/)?.[1] || '';
  const skyBodyBlk = cssSrc.match(/\.sky-body\s*\{([^}]+)\}/)?.[1] || '';
  assert.ok(!cardBlk.includes('backdrop-filter') && !skyBodyBlk.includes('backdrop-filter'), 'Scrolling .card and .sky-body must omit backdrop-filter for 120fps iOS scroll');
  assert.ok(!appSrc.includes('ptr.style.height'), 'Pull-to-refresh must never mutate height in touchmove (zero full-page reflow)');
  assert.ok(appSrc.includes('cachedRect = svg.getBoundingClientRect()') && appSrc.includes('schedulePick('), 'Chart scrubbers must cache getBoundingClientRect on pointerdown and coalesce pointermove in rAF');

  // 16. v39 Live-Verified Accuracy & Numerical Stability Guardrails
  // (a) IEM CAVOK/NCD/NSC with null skyc1..4 (e.g. Rovaniemi EFRO) must parse cleanly as 0% cloud / 100% clear
  const efroNow = Date.UTC(2026, 10, 25, 18, 5, 0);
  const efroParsed = api.parseIemMetarCurrent({
    data: [{
      station: 'EFRO', utc_valid: '2026-11-25T17:50:00Z',
      skyc1: null, skyc2: null, skyc3: null, skyc4: null,
      skyl1: null, skyl2: null, skyl3: null, skyl4: null,
      wxcodes: null, raw: 'EFRO 251750Z AUTO 01008KT 330V030 CAVOK M03/M06 Q1022'
    }]
  }, efroNow);
  assert.ok(efroParsed && efroParsed.effCloud === 0 && efroParsed.clearPct === 100 && efroParsed.skyCode === 'CLR', `IEM CAVOK with null skyc1..4 must parse as 0% cloud, got ${JSON.stringify(efroParsed)}`);

  // (b) NOAA 3h UT boundary provisional 0Z reset (00:00..00:14 / 18:00..18:14 UTC) must carry settled prior-bin Kp up to 14 min
  const kpBoundaryRows = [
    { time_tag: '2026-11-25T17:58:00', estimated_kp: 3.33, kp_index: 3 },
    { time_tag: '2026-11-25T17:59:00', estimated_kp: 3.33, kp_index: 3 },
    ...Array.from({ length: 11 }, (_, m) => ({
      time_tag: `2026-11-25T18:${String(m).padStart(2, '0')}:00`, estimated_kp: 0, kp_index: 0
    }))
  ];
  const kpSettled = api.parseLatestKp(kpBoundaryRows);
  assert.equal(kpSettled?.kp, 3.33, 'parseLatestKp must not collapse to 0.0 during first 15 min of a 3h UT bin reset');

  // (c) Smooth AR(1) Geospace 1h MHD decay over +1h..+3h eliminates +2h phantom Kp cliffs
  const baseT = Date.UTC(2026, 10, 25, 18, 0, 0);
  const hrsFlat = Array.from({ length: 6 }, (_, i) => ({
    dtMs: baseT + i * 3600000, time: `${String(19 + i).padStart(2, '0')}:00`,
    clear: 95, block: 5, sunAlt: -25, isDay: false, temp: -4
  }));
  const kfcJump = [
    { ts: baseT, kp: 3.33 },
    { ts: baseT + 3 * 3600000, kp: 4.0 }
  ];
  const scDecay = api.scoreHourlyForecast12(hrsFlat, {
    lat: 66.50, lon: 25.73, kpForecast: kfcJump, fallbackKp: 0.67,
    bz: 2.1, nextBz: 2.1, speed: 375, predKp1h: 0.67
  });
  assert.ok(scDecay.hours[2].kpFc < 2.8 && scDecay.hours[2].kpFc > scDecay.hours[1].kpFc, `Hour +2 kpFc (${scDecay.hours[2].kpFc}) must bridge smoothly between +1h (${scDecay.hours[1].kpFc}) and +4h (${scDecay.hours[4].kpFc})`);
  assert.ok(scDecay.hours[3].kpFc > scDecay.hours[2].kpFc && scDecay.hours[3].kpFc < 4.0, `Hour +3 kpFc (${scDecay.hours[3].kpFc}) must ramp smoothly toward 4.0`);

  // (d) METAR-verified ECMWF weighting & zero-flicker same-city SWR guard
  assert.ok(dcSrc.includes('metarConfirmsEcmwf'), 'data-client.js must apply METAR-verified ECMWF weighting when Yr.no misses active cloud decks');
  assert.ok(appSrc.includes('sameCityRendered') && appSrc.includes('!forceNoaa && !sameCityRendered'), 'refreshAll must not overwrite live same-city UI with stale SWR cache during 5-min auto-refresh');
});

test('51. Norway live weather & Kp audit: Svalbard AROME Arctic, 45m 0Z bin guard, obs-calibrated footer & Kirkenes road link', () => {
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');

  // (a) Svalbard (78.22°N, 15.63°E) must be inside Nordic MET box for official MET Norway AROME Arctic 2.5km
  assert.equal(api.isInNordicMetBox(78.2232, 15.6267), true, 'Svalbard Longyearbyen must use official MET Norway AROME Arctic');
  assert.equal(api.isInNordicMetBox(69.6492, 18.9553), true, 'Tromsø must remain inside Nordic MET box');
  assert.equal(api.isInNordicMetBox(64.1466, -21.9426), false, 'Reykjavik must remain outside Nordic MET box');

  // (b) 3h UT boundary all-zero startup persisting 20-40 min (e.g. 18:00..18:25 UTC after settled Kp 1.0)
  const kp25mZero = [
    { time_tag: '2026-11-25T17:58:00', estimated_kp: 1.0, kp_index: 1 },
    { time_tag: '2026-11-25T17:59:00', estimated_kp: 1.0, kp_index: 1 },
    ...Array.from({ length: 26 }, (_, m) => ({
      time_tag: `2026-11-25T18:${String(m).padStart(2, '0')}:00`, estimated_kp: 0, kp_index: 0
    }))
  ];
  assert.equal(api.parseLatestKp(kp25mZero)?.kp, 1.0, 'parseLatestKp must hold settled prior-bin Kp >= 0.67 while all startup samples in new 3h bin are still 0');

  // Genuine quiet day (prior bin 0.33 -> 0.0 for 25m) must NOT be artificially held
  const kpQuietZero = [
    { time_tag: '2026-11-25T17:59:00', estimated_kp: 0.33, kp_index: 0 },
    ...Array.from({ length: 26 }, (_, m) => ({
      time_tag: `2026-11-25T18:${String(m).padStart(2, '0')}:00`, estimated_kp: 0, kp_index: 0
    }))
  ];
  assert.equal(api.parseLatestKp(kpQuietZero)?.kp, 0, 'Genuine quiet Kp 0.33 -> 0 must report 0');

  // (c) Local weather-station calibration resolves model-diverge low confidence cleanly without cryptic airport footer tags
  const ccDiv = { level: 'low', diffPct: 45, metAvg3h: 24, omAvg3h: 69 };
  const expRaw = api.explainAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 67, sunAlt: -20, kp: 1, ovation: 8, usedMet: true, cloudConsensus: ccDiv, metarCalibrated: false, lang: 'zh' });
  assert.equal(expRaw.confidence.level, 'low');
  assert.equal(expRaw.confidence.primaryReason, 'model-diverge');

  const expCal = api.explainAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 67, sunAlt: -20, kp: 1, ovation: 8, usedMet: true, cloudConsensus: ccDiv, metarCalibrated: true, lang: 'zh' });
  assert.equal(expCal.confidence.level, 'medium');
  assert.equal(expCal.confidence.primaryReason, 'obs-calibrated');
  assert.ok(expCal.confidence.badgeText.includes('已參照當地實測'), `Expected calm local obs badge, got ${expCal.confidence.badgeText}`);

  const expCalEn = api.explainAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 67, sunAlt: -20, kp: 1, ovation: 8, usedMet: true, cloudConsensus: ccDiv, metarCalibrated: true, lang: 'en' });
  assert.equal(expCalEn.confidence.primaryReason, 'obs-calibrated');
  assert.ok(!/[\u4e00-\u9fff]/.test(expCalEn.confidence.badgeText + expCalEn.confidence.headline), 'EN obs-calibrated copy must not leak CJK');

  // (d) Global copy & regional consistency: zero cryptic airport labels anywhere in UI, clear moon wording,
  //     pole-aware Southern Hemisphere direction, honest straight-line GPS CTA, and tight global road-link bounds
  const htmlSrc = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const i18nSrc = fs.readFileSync(new URL('../src/i18n.js', import.meta.url), 'utf8');
  const fmtSrc = fs.readFileSync(new URL('../src/copy-formatters.js', import.meta.url), 'utf8');
  const uiCopySrc = appSrc + '\n' + fmtSrc;
  assert.ok(!uiCopySrc.includes('機場') && !htmlSrc.includes('機場') && !i18nSrc.includes('機場'), 'UI copy must use plain 當地氣象站 wording instead of cryptic 機場');
  assert.ok(uiCopySrc.includes("'滿月'") && uiCopySrc.includes("'有亮月'"), 'Darkness pillar moon sub-label must clearly distinguish 滿月 / 有亮月');
  const qnAct = api.synthesizeTonightAction({ lat: -45.0312, lon: 168.6626, sc: { total: 78, skyScore: 90, auroraScore: 85, darkScore: 98, isTooBright: false, outOfZone: null, magLat: 53, neededKp: 4 }, kp: 5.5, mlt: 23.0, travelMode: 'car', lang: 'zh' });
  const qnActEn = api.synthesizeTonightAction({ lat: -45.0312, lon: 168.6626, sc: { total: 78, skyScore: 90, auroraScore: 85, darkScore: 98, isTooBright: false, outOfZone: null, magLat: 53, neededKp: 4 }, kp: 5.5, mlt: 23.0, travelMode: 'car', lang: 'en' });
  const qnVmZh = copyFmt.buildHeroViewModel({ pos: { lat: -45.0312, lon: 168.6626 }, sc: { total: 78, skyScore: 90, auroraScore: 85, darkScore: 98, isTooBright: false, outOfZone: null }, kp: 5.5, mltNow: 23.0, act: qnAct, en: false });
  const qnVmEn = copyFmt.buildHeroViewModel({ pos: { lat: -45.0312, lon: 168.6626 }, sc: { total: 78, skyScore: 90, auroraScore: 85, darkScore: 98, isTooBright: false, outOfZone: null }, kp: 5.5, mltNow: 23.0, act: qnActEn, en: true });
  assert.ok(qnVmZh.heroCue.includes('南方') && !qnVmZh.heroCue.includes('北方'), `Southern Hemisphere ZH hero cue must point south: ${qnVmZh.heroCue}`);
  assert.ok(/south/i.test(qnVmEn.heroCue) && !/north/i.test(qnVmEn.heroCue), `Southern Hemisphere EN hero cue must point south: ${qnVmEn.heroCue}`);
  assert.ok(appSrc.includes('bestDir.isGeneric') && appSrc.includes('直線 ~'), 'Generic GPS compass CTA must label straight-line distance honestly');
  assert.ok(appSrc.includes('else if (pos.lon >= 4 && pos.lon <= 31.2)') && appSrc.includes('pos.lon < 26 || pos.lat >= 69.0'), 'Nordic road links must cover Finnmark/Kirkenes and exclude UK/Scotland and Murmansk');
  assert.ok(appSrc.includes('pos.lat >= 59 && pos.lon >= -126'), 'NWT Highways road link must not leak onto eastern North America');

  // (e) 3-Night Outlook clear-sky vs peak-Kp timing mismatch (e.g. Oslo Thu 11/26: 100% clear at Kp 2.7, 0% clear at Kp 5 G1)
  const osloThuBase = Date.UTC(2026, 10, 26, 16, 30, 0);
  const osloMismatchPts = [
    { dtMs: osloThuBase,               clear: 100, block: 0,   sunAlt: -10, isDay: false, stepHrs: 1 },
    { dtMs: osloThuBase + 1 * 3600000, clear: 100, block: 0,   sunAlt: -16, isDay: false, stepHrs: 1 },
    { dtMs: osloThuBase + 2 * 3600000, clear: 85,  block: 15,  sunAlt: -22, isDay: false, stepHrs: 1 },
    { dtMs: osloThuBase + 5 * 3600000, clear: 0,   block: 100, sunAlt: -38, isDay: false, stepHrs: 1 },
    { dtMs: osloThuBase + 6 * 3600000, clear: 0,   block: 100, sunAlt: -42, isDay: false, stepHrs: 1 },
    { dtMs: osloThuBase + 7 * 3600000, clear: 0,   block: 100, sunAlt: -45, isDay: false, stepHrs: 1 }
  ];
  const osloMismatchKfc = [
    { ts: Date.UTC(2026, 10, 26, 15, 0, 0), kp: 2.67 },
    { ts: Date.UTC(2026, 10, 26, 18, 0, 0), kp: 2.67 },
    { ts: Date.UTC(2026, 10, 26, 21, 0, 0), kp: 5.0 },
    { ts: Date.UTC(2026, 10, 27, 0, 0, 0),  kp: 5.0 }
  ];
  const osloN3 = api.summarize3NightOutlook({
    cloudPoints: osloMismatchPts, kpForecast: osloMismatchKfc, currentKp: 1,
    lat: 59.9139, lon: 10.7522, timeZone: 'Europe/Oslo', nowDate: new Date('2026-11-25T18:50:00Z'), lang: 'zh'
  });
  const thu = osloN3[1];
  assert.equal(thu.peakCloudMismatch, true, 'Oslo Thu 11/26 must flag peakCloudMismatch when clear evening misses overcast Kp 5 storm');
  assert.equal(thu.kpPeakClear, 0, 'kpPeakClear must report 0% clear during the overcast Kp 5 storm');
  assert.equal(thu.badge, '強極光時雲厚', 'Mismatch night badge must clearly explain why score is low');

  const osloN3En = api.summarize3NightOutlook({
    cloudPoints: osloMismatchPts, kpForecast: osloMismatchKfc, currentKp: 1,
    lat: 59.9139, lon: 10.7522, timeZone: 'Europe/Oslo', nowDate: new Date('2026-11-25T18:50:00Z'), lang: 'en'
  });
  assert.equal(osloN3En[1].badge, 'Cloudy at peak');
  assert.equal(api.traditionalRegionName('NO', 'Norway'), '挪威', 'English city search in zh-TW must localize country code NO -> 挪威');
});

test('52. Live GPS nowcast (5m Nordic radar + 15m Open-Meteo current) & anti-loophole property fuzzing (300 nights, 360 UT bins, all IEM null shapes)', () => {
  // (a) Nordic radar box excludes Svalbard (HTTP 422) while covering mainland Norway/Sweden/Finland
  assert.equal(api.isInNordicRadarBox(69.6492, 18.9553), true, 'Tromsø inside Nordic radar box');
  assert.equal(api.isInNordicRadarBox(68.3495, 18.8312), true, 'Abisko inside Nordic radar box');
  assert.equal(api.isInNordicRadarBox(66.5039, 25.7294), true, 'Rovaniemi inside Nordic radar box');
  assert.equal(api.isInNordicRadarBox(78.2232, 15.6267), false, 'Svalbard outside Nordic radar box (422)');

  // (b) 5-min MET Norway Nowcast parser + snow squall occlusion + stale guard
  const nowMs = Date.UTC(2026, 10, 25, 19, 10, 0);
  const squallJson = {
    properties: {
      meta: { updated_at: '2026-11-25T19:05:00Z', radar_coverage: 'ok' },
      timeseries: [
        { time: '2026-11-25T19:05:00Z', data: { instant: { details: { air_temperature: -1.8, wind_speed: 6.2, precipitation_rate: 0.7 } } } },
        { time: '2026-11-25T19:10:00Z', data: { instant: { details: { precipitation_rate: 1.1 } } } }
      ]
    }
  };
  const rad = api.parseMetNorwayNowcast(squallJson, nowMs);
  assert.ok(rad && rad.precipRate === 0.7 && rad.peakPrecip30m === 1.1 && rad.ageMin === 5);
  assert.equal(api.parseMetNorwayNowcast({ properties: { meta: { updated_at: '2026-11-25T18:00:00Z', radar_coverage: 'ok' }, timeseries: [{}] } }, nowMs), null, 'Stale >30m radar must be rejected');
  assert.equal(api.parseMetNorwayNowcast({ properties: { meta: { updated_at: '2026-11-25T19:05:00Z', radar_coverage: 'no coverage' }, timeseries: [{}] } }, nowMs), null, 'No radar coverage must return null');

  // (c) 15-min Open-Meteo current parser + assimilation precedence (radar overrides false clear; METAR beats 15m NWP)
  const omCur = api.parseOpenMeteoCurrent({
    current: { time: Math.floor((nowMs - 10 * 60000) / 1000), cloud_cover: 82, temperature_2m: -14.2, wind_speed_10m: 18, precipitation: 0, weather_code: 3 }
  }, nowMs);
  assert.ok(omCur && omCur.cloud === 82 && omCur.effCloud === 82 && omCur.windMs === 5);

  const clearHrs = [{ dtMs: nowMs, time: '20:00', block: 20, clear: 80, temp: -1, windMs: 2, windChill: -4, precip: 0, isDay: false, txt: '🌟 晴' }];
  const fusedRadar = api.assimilateLiveGpsNowcast(clearHrs, { radarNowcast: rad, omCurrent: omCur, hasFreshMetar: true, usedMet: true });
  assert.equal(fusedRadar.radarActive, true);
  assert.ok(fusedRadar.hours[0].block >= 90 && fusedRadar.hours[0].clear <= 10, `Active 5m radar snow squall must suppress false clear sky, got clear=${fusedRadar.hours[0].clear}%`);
  assert.equal(fusedRadar.hours[0].txt, '❄️ 雪');

  const remoteFused = api.assimilateLiveGpsNowcast(clearHrs, { radarNowcast: null, omCurrent: omCur, hasFreshMetar: false, usedMet: false });
  assert.equal(remoteFused.source, 'gps-15m');
  assert.ok(remoteFused.hours[0].block > 20 && remoteFused.hours[0].block < 82, 'Remote GPS 15m current must blend smoothly without snapping');

  const metarGuarded = api.assimilateLiveGpsNowcast(clearHrs, { radarNowcast: null, omCurrent: omCur, hasFreshMetar: true, usedMet: false });
  assert.equal(metarGuarded.applied, false, '15m Open-Meteo NWP must NEVER override a fresh local ground weather-station METAR');

  // (d) Exhaustive 8×45 = 360 UT boundary rollover minute sweep: parseLatestKp must NEVER collapse from Kp>=0.67 to 0 during all-zero startup
  for (let h = 0; h < 24; h += 3) {
    const prevH = (h + 23) % 24;
    const prevDay = h === 0 ? 24 : 25;
    for (let m = 0; m < 45; m++) {
      const rows = [
        { time_tag: `2026-11-${String(prevDay).padStart(2, '0')}T${String(prevH).padStart(2, '0')}:59:00`, estimated_kp: 1.33, kp_index: 1 },
        ...Array.from({ length: m + 1 }, (_, k) => ({
          time_tag: `2026-11-25T${String(h).padStart(2, '0')}:${String(k).padStart(2, '0')}:00`, estimated_kp: 0, kp_index: 0
        }))
      ];
      assert.equal(api.parseLatestKp(rows)?.kp, 1.33, `UT rollover ${h}:${m} collapsed to 0`);
    }
  }

  // (e) All IEM null-column raw METAR fallback sky codes
  const iemCases = [
    ['CAVOK', 0, 'CLR'], ['NCD', 0, 'CLR'], ['NSC', 0, 'CLR'],
    ['FEW015', 19, 'FEW'], ['SCT020', 44, 'SCT'], ['BKN012', 75, 'BKN'], ['OVC008', 100, 'OVC']
  ];
  for (const [tok, expCloud, expCode] of iemCases) {
    const parsed = api.parseIemMetarCurrent({
      data: [{
        station: 'TEST', utc_valid: '2026-11-25T19:00:00Z',
        skyc1: null, skyc2: null, skyc3: null, skyc4: null,
        skyl1: null, skyl2: null, skyl3: null, skyl4: null,
        wxcodes: null, raw: `TEST 251900Z AUTO 01005KT ${tok} M02/M05 Q1020`
      }]
    }, nowMs);
    assert.ok(parsed && parsed.effCloud === expCloud && parsed.skyCode === expCode, `IEM null-array fallback failed for ${tok}: got ${JSON.stringify(parsed)}`);
  }

  // (f) Property-based 3-Night contradiction fuzzing across 200 seeded randomized scenarios
  let seed = 424242;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 200; i++) {
    const lat = 58 + rnd() * 14;
    const lon = 10 + rnd() * 18;
    const base = Date.UTC(2026, 10, 26, 16, 30, 0);
    const earlyClear = Math.round(rnd() * 100);
    const lateClear = Math.round(rnd() * 100);
    const earlyKp = +(1 + rnd() * 2.2).toFixed(2);
    const lateKp = +(3.3 + rnd() * 3.2).toFixed(2);
    const pts = Array.from({ length: 12 }, (_, h) => {
      const clr = h < 4 ? earlyClear : lateClear;
      return { dtMs: base + h * 3600000, clear: clr, block: 100 - clr, sunAlt: -25, isDay: false, stepHrs: 1 };
    });
    const kfc = [
      { ts: Date.UTC(2026, 10, 26, 15, 0, 0), kp: earlyKp },
      { ts: Date.UTC(2026, 10, 26, 18, 0, 0), kp: earlyKp },
      { ts: Date.UTC(2026, 10, 26, 21, 0, 0), kp: lateKp },
      { ts: Date.UTC(2026, 10, 27, 0, 0, 0), kp: lateKp },
      { ts: Date.UTC(2026, 10, 27, 3, 0, 0), kp: lateKp }
    ];
    const n3 = api.summarize3NightOutlook({
      cloudPoints: pts, kpForecast: kfc, currentKp: 1,
      lat, lon, timeZone: 'Europe/Oslo', nowDate: new Date('2026-11-25T19:00:00Z'), lang: 'zh'
    });
    const d1 = n3[1];
    if (d1.scoreAvailable && d1.bestNightScore < 18 && d1.bestClear >= 45 && d1.maxKp >= 3.0 && d1.kpPeakClear !== null && d1.kpPeakClear < 30 && (d1.bestClear - d1.kpPeakClear) >= 25) {
      assert.equal(d1.peakCloudMismatch, true, `Fuzz #${i} missed peakCloudMismatch: ${JSON.stringify(d1)}`);
      assert.equal(d1.badge, '強極光時雲厚', `Fuzz #${i} badge mismatch: ${d1.badge}`);
    }
  }
});

test('53. v43 Dual-Model +4..23h Ensemble, Honest RSS Uncertainty Range & Live/Trend SVG Split', () => {
  const baseMs = Date.UTC(2026, 10, 25, 19, 0, 0);
  const mkMet = (i, block) => ({
    dtMs: baseMs + i * 3600000,
    time: `${String((20 + i) % 24).padStart(2, '0')}:00`,
    block, clear: 100 - block, temp: -4.2, windMs: 3.1, windChill: -9, precip: i === 5 ? 0.4 : 0,
    isDay: i >= 14 && i <= 17, sunAlt: (i >= 14 && i <= 17) ? 2 : -22, txt: i === 5 ? '❄️ 雪' : '🌟 晴'
  });
  const mkOm = (i, block) => ({
    dtMs: baseMs + i * 3600000,
    time: `${String((20 + i) % 24).padStart(2, '0')}:00`,
    block, clear: 100 - block, temp: 1.5, windMs: 9.0, precip: 0, isDay: false
  });

  // (a) Nordic horizon-aware blending: +0..2h pure MEPS, +3h 0.25 transition, +4..23h 50/50 ensemble
  const metHrs = Array.from({ length: 24 }, (_, i) => mkMet(i, 20));
  const omHrs = Array.from({ length: 24 }, (_, i) => mkOm(i, 80));
  const blended = api.blendNordicHourlyForecasts(metHrs, omHrs, { metarConfirmsEcmwf: false });
  assert.equal(blended[0].block, 20, '+0h preserves 2.5km MEPS');
  assert.equal(blended[2].block, 20, '+2h preserves 2.5km MEPS');
  assert.equal(blended[3].block, 35, '+3h applies 0.25 smooth transition (0.75*20 + 0.25*80 = 35)');
  assert.equal(blended[4].block, 50, '+4h applies 50/50 ensemble (0.5*20 + 0.5*80 = 50)');
  assert.equal(blended[23].block, 50, '+23h applies 50/50 ensemble');
  for (let i = 0; i < 24; i++) {
    assert.equal(blended[i].cloudSpread, 60, `hr ${i} raw cloudSpread must be 60`);
    assert.equal(blended[i].clearLow, 20, `hr ${i} clearLow must be 20`);
    assert.equal(blended[i].clearHigh, 80, `hr ${i} clearHigh must be 80`);
    assert.equal(blended[i].temp, -4.2, `hr ${i} must preserve MEPS surface temp`);
    assert.equal(blended[i].windMs, 3.1, `hr ${i} must preserve MEPS surface wind`);
  }
  assert.equal(blended[5].txt, '❄️ 雪', 'Precip >= 0.1 must preserve snow icon even when blended cloud drops');

  // (b) When live METAR confirms ECMWF >=20 pts closer, +0..3h blends at 0.50
  const confirmed = api.blendNordicHourlyForecasts(metHrs, omHrs, { metarConfirmsEcmwf: true });
  assert.equal(confirmed[0].block, 50, 'METAR-confirmed ECMWF damps +0h at 0.50');
  assert.equal(confirmed[3].block, 50, 'METAR-confirmed ECMWF damps +3h at 0.50');

  // (c) Unmatched timestamps must emit null spread (never fake 0)
  const partialOm = omHrs.slice(0, 6);
  const partialBlend = api.blendNordicHourlyForecasts(metHrs, partialOm);
  assert.equal(partialBlend[5].cloudSpread, 60);
  assert.equal(partialBlend[6].cloudSpread, null);
  assert.equal(partialBlend[6].clearLow, null);
  assert.equal(partialBlend[6].clearHigh, null);

  // (d) Global blendHourlyForecasts emits cloudSpread/clearLow/clearHigh on matched hours and null on unmatched
  const gBlend = api.blendHourlyForecasts(metHrs.slice(0, 8), partialOm);
  assert.equal(gBlend[0].block, 50);
  assert.equal(gBlend[0].cloudSpread, 60);
  assert.equal(gBlend[0].clearLow, 20);
  assert.equal(gBlend[0].clearHigh, 80);
  assert.equal(gBlend[7].cloudSpread, null);

  // (e) scoreHourlyForecast12 RSS uncertainty invariants across 24h (Tromsø)
  const kpFc = Array.from({ length: 10 }, (_, k) => ({ ts: baseMs + k * 3 * 3600000, kp: 3.0 }));
  const scored = api.scoreHourlyForecast12(blended, {
    lat: 69.65, lon: 18.96, kpForecast: kpFc, fallbackKp: 3.0, bz: -3, speed: 460
  });
  for (let i = 0; i < 24; i++) {
    const h = scored.hours[i];
    assert.ok(Number.isFinite(h.scoreLow) && Number.isFinite(h.scoreHigh), `hr ${i} finite score bounds`);
    assert.ok(h.scoreLow >= 0 && h.scoreLow <= h.score && h.score <= h.scoreHigh && h.scoreHigh <= 99,
      `hr ${i} invariant failed: ${h.scoreLow} <= ${h.score} <= ${h.scoreHigh}`);
    if (i < 4) {
      assert.equal(h.scoreLow, h.score, `hr ${i} live nowcast has zero uncertainty band`);
      assert.equal(h.scoreHigh, h.score, `hr ${i} live nowcast has zero uncertainty band`);
    } else if (h.isDay || h.outOfZone) {
      assert.equal(h.scoreLow, 0, `gated hr ${i} scoreLow must be 0`);
      assert.equal(h.scoreHigh, 0, `gated hr ${i} scoreHigh must be 0`);
    } else {
      assert.ok(h.scoreHigh > h.scoreLow, `ungated Trend hr ${i} with spread=60 must have non-zero band, got ${h.scoreLow}..${h.scoreHigh}`);
    }
  }

  // (f) Both models agree on 100% overcast -> 0..0 even at +10h
  const ovcHrs = Array.from({ length: 12 }, (_, i) => ({
    ...mkMet(i, 100), cloudSpread: 0, clearLow: 0, clearHigh: 0, isDay: false, sunAlt: -25
  }));
  const ovcScored = api.scoreHourlyForecast12(ovcHrs, { lat: 69.65, lon: 18.96, kpForecast: kpFc, fallbackKp: 5.0 });
  assert.equal(ovcScored.hours[8].score, 0);
  assert.equal(ovcScored.hours[8].scoreLow, 0);
  assert.equal(ovcScored.hours[8].scoreHigh, 0);

  // (g) Wider cloudSpread yields strictly wider (or equal) uncertainty band than 0 cloudSpread
  const agreeHrs = blended.map(h => ({ ...h, cloudSpread: 0, clearLow: h.clear, clearHigh: h.clear }));
  const agreeScored = api.scoreHourlyForecast12(agreeHrs, { lat: 69.65, lon: 18.96, kpForecast: kpFc, fallbackKp: 3.0 });
  assert.ok(
    (scored.hours[6].scoreHigh - scored.hours[6].scoreLow) > (agreeScored.hours[6].scoreHigh - agreeScored.hours[6].scoreLow),
    'Model cloud disagreement (spread=60) must widen score range vs model agreement (spread=0)'
  );

  // (h) Out-of-zone Taipei stays 0..0 on every hour
  const taipeiScored = api.scoreHourlyForecast12(blended, { lat: 25.03, lon: 121.56, kpForecast: kpFc, fallbackKp: 5.0 });
  for (const h of taipeiScored.hours) {
    assert.equal(h.score, 0);
    assert.equal(h.scoreLow, 0);
    assert.equal(h.scoreHigh, 0);
  }

  // (i) buildSkyWaveSVG renders Live/Trend split, bilingual zone tags, conditional whiskers, and midnight collision guard
  const svgZh = api.buildSkyWaveSVG(scored.hours, scored.bestAurora, 6, 'zh');
  const svgEn = api.buildSkyWaveSVG(scored.hours, scored.bestAurora, 6, 'en');
  assert.ok(svgZh.includes('data-role="horizon-split"'), 'ZH SVG includes Live/Trend divider');
  assert.ok(svgZh.includes('>即時<') && svgZh.includes('>趨勢<'), 'ZH SVG includes 即時 / 趨勢 zone tags');
  assert.ok(svgEn.includes('>Live<') && svgEn.includes('>Trend<'), 'EN SVG includes Live / Trend zone tags');
  assert.ok(!/[\u4e00-\u9fff]/.test(svgEn), 'EN SVG must have zero CJK leakage');
  assert.ok(!svgZh.includes('NaN') && !svgEn.includes('NaN'), 'SVG must contain zero NaN');
  assert.ok(svgZh.includes('data-role="score-range"'), 'Wide-spread Trend bars render conditional score-range whiskers');

  // Midnight at index 4 sits 7.7px right of the inter-bar Live/Trend split: both render cleanly without overlap
  const midAt4 = scored.hours.map((h, i) => ({
    ...h, time: `${String((20 + i) % 24).padStart(2, '0')}:00`
  }));
  const svgMid4 = api.buildSkyWaveSVG(midAt4, midAt4[10], 10, 'zh');
  assert.ok(svgMid4.includes('data-role="horizon-split"') && svgMid4.includes('data-role="midnight-line"'), 'Both Live/Trend rail divider and calm midnight hairline render cleanly without collision');
  assert.ok(!svgMid4.includes('stroke-dasharray'), '24h chart must not accumulate noisy dashed lines');
  assert.ok(svgMid4.includes('>明天<'), 'Midnight label 明天 still renders cleanly');
});

test('54. v47 Route A Scientific Upgrades: 51-Member ECMWF Layered Ensemble, SMHI Lapland Stations & NOAA Geospace 1h MHD Dst', async () => {
  const nowMs = Date.UTC(2026, 10, 25, 20, 15, 0);
  const baseStartSec = Math.floor(Date.UTC(2026, 10, 25, 20, 0, 0) / 1000);

  // (a) ECMWF 51-member layered cloud ensemble parser: thin cirrus vs opaque low stratus per member
  const ensHourly = { time: Array.from({ length: 24 }, (_, i) => baseStartSec + i * 3600) };
  for (let m = 0; m < 51; m++) {
    const sfx = m === 0 ? '' : `_member${String(m).padStart(2, '0')}`;
    // Spread members linearly from 0% to 100% low cloud on hr 6; pure thin high cirrus (100% high, 0% low/mid) on hr 0
    ensHourly[`cloud_cover${sfx}`] = Array.from({ length: 24 }, (_, i) => i === 0 ? 100 : Math.round((m / 50) * 100));
    ensHourly[`cloud_cover_low${sfx}`] = Array.from({ length: 24 }, (_, i) => i === 0 ? 0 : Math.round((m / 50) * 100));
    ensHourly[`cloud_cover_mid${sfx}`] = Array.from({ length: 24 }, () => 0);
    ensHourly[`cloud_cover_high${sfx}`] = Array.from({ length: 24 }, (_, i) => i === 0 ? 100 : 0);
  }
  const ensHrs = api.parseEcmwfCloudEnsemble({ hourly: ensHourly }, new Date(nowMs), 24);
  assert.equal(ensHrs.length, 24);
  assert.equal(ensHrs[0].ensMembers, 51);
  // Thin cirrus (100% high, 0% low/mid) yields effective cloud 30% -> 70% clear across all 51 members!
  assert.equal(ensHrs[0].ensBlockP50, 30, '100% high cirrus with 0% low/mid must yield 30% effective block');
  assert.equal(ensHrs[0].ensClearP50, 70);
  assert.equal(ensHrs[0].ensClearProb, 100, 'All 51 thin-cirrus members have clear=70% >= 55%');
  // Uniform 0..100% low cloud across 51 members on hr 6: P10=10, P50=50, P90=90 -> clearP10=10, clearP50=50, clearP90=90
  assert.equal(ensHrs[6].ensBlockP10, 10);
  assert.equal(ensHrs[6].ensBlockP50, 50);
  assert.equal(ensHrs[6].ensBlockP90, 90);
  assert.equal(ensHrs[6].ensClearP10, 10);
  assert.equal(ensHrs[6].ensClearP50, 50);
  assert.equal(ensHrs[6].ensClearP90, 90);
  assert.equal(ensHrs[6].ensSpread, 80);
  assert.ok(ensHrs[6].ensClearProb >= 40 && ensHrs[6].ensClearProb <= 50, `Expected ~45% clearProb (block<=45), got ${ensHrs[6].ensClearProb}`);

  // Reject hours with <15 valid members
  const tinyEns = { hourly: { time: [baseStartSec], cloud_cover: [20], cloud_cover_member01: [30] } };
  assert.equal(api.parseEcmwfCloudEnsemble(tinyEns, new Date(nowMs), 24).length, 0, '<15 members must be rejected');

  // (b) Nordic & Global fusion with 51-member ensemble
  const metHrs = Array.from({ length: 24 }, (_, i) => ({
    dtMs: (baseStartSec + i * 3600) * 1000 + 1800000,
    time: `${String((21 + i) % 24).padStart(2, '0')}:00`,
    block: 20, clear: 80, temp: -6, windMs: 2, precip: 0, isDay: false, sunAlt: -20, txt: '🌟 晴'
  }));
  const omHrs = metHrs.map(h => ({ ...h, block: 90, clear: 10, precip: 0 }));
  const nordicEns = api.blendNordicHourlyForecasts(metHrs, omHrs, { metarConfirmsEcmwf: false, ensHrs });
  assert.equal(nordicEns[0].block, 20, '+0h preserves pure 2.5km MEPS');
  assert.equal(nordicEns[2].block, 20, '+2h preserves pure 2.5km MEPS');
  // At +6h: MEPS=20, 51-member median=50 -> 50/50 = 35 (NOT 55 from noisy single-run 90!)
  assert.equal(nordicEns[6].block, 35, '+6h blends MEPS (20) with 51-member median (50) -> 35');
  assert.equal(nordicEns[6].clearLow, 10, 'Outer clearLow captures min(detLow=10, ensClearP10=10)');
  assert.equal(nordicEns[6].clearHigh, 90, 'Outer clearHigh expands to ensClearP90=90');
  assert.equal(nordicEns[6].ensMembers, 51);

  // Heavy-precip guard: when deterministic ECMWF has precip >= 0.5 and higher block than ENS median
  const omWet = metHrs.map(h => ({ ...h, block: 90, clear: 10, precip: 1.2 }));
  const nordicWet = api.blendNordicHourlyForecasts(metHrs, omWet, { metarConfirmsEcmwf: false, ensHrs });
  // synopticBlock = 0.5*50 + 0.5*90 = 70 -> 0.5*20 + 0.5*70 = 45
  assert.equal(nordicWet[6].block, 45, 'Heavy-precip guard prevents ENS median from undercutting deterministic storm');

  // Iceland global mode (replaceSecondaryFromIdx: Infinity) preserves verified best_match+ICON point forecast while attaching P10..P90
  const icelandBlend = api.blendHourlyForecasts(metHrs, omHrs, { ensHrs, replaceSecondaryFromIdx: Infinity });
  assert.equal(icelandBlend[6].block, 55, 'Iceland preserves exact 50/50 best_match+ICON point forecast (0.5*20+0.5*90=55)');
  assert.equal(icelandBlend[6].clearHigh, 90, 'Iceland still expands clearHigh to ensClearP90');
  assert.equal(icelandBlend[6].ensMembers, 51);

  // (c) SMHI Swedish Lapland ground stations + parser + 0.68 OI gain
  const abiskoSmhi = api.findNearestSmhiCloudStation(68.3495, 18.8312, 55);
  assert.ok(abiskoSmhi && abiskoSmhi.id === '188790' && abiskoSmhi.distKm < 2, `Abisko must match SMHI 188790 (<2km), got ${JSON.stringify(abiskoSmhi)}`);
  assert.equal(api.findNearestMetarStation(68.3495, 18.8312, 55), null, 'Abisko has no airport METAR within 55km');

  const smhiGood = api.parseSmhiCloudObs({ value: [{ date: nowMs - 15 * 60000, value: '12', quality: 'G' }] }, nowMs, '188790');
  assert.ok(smhiGood && smhiGood.source === 'SMHI' && smhiGood.effCloud === 12 && smhiGood.clearPct === 88 && smhiGood.skyCode === 'FEW' && smhiGood.ageMin === 15);
  assert.equal(api.parseSmhiCloudObs({ value: [{ date: nowMs - 15 * 60000, value: '12', quality: 'Y' }] }, nowMs, '188790'), null, 'Suspect quality Y must be rejected');
  assert.equal(api.parseSmhiCloudObs({ value: [{ date: nowMs - 120 * 60000, value: '12', quality: 'G' }] }, nowMs, '188790'), null, 'Stale >90m SMHI obs must be rejected');
  assert.equal(api.parseSmhiCloudObs({ value: [{ date: nowMs - 15 * 60000, value: '125', quality: 'G' }] }, nowMs, '188790'), null, 'Out-of-range >100% must be rejected');

  const smhiFus = api.assimilateMetarNowcast(omHrs, smhiGood, 0.8);
  const metarFus = api.assimilateMetarNowcast(omHrs, { ...smhiGood, source: 'MET Norway' }, 0.8);
  assert.equal(smhiFus.applied, true);
  assert.ok(smhiFus.weight0 < metarFus.weight0, `SMHI peak gain (0.68) must be slightly more conservative than METAR (0.72): ${smhiFus.weight0} vs ${metarFus.weight0}`);
  assert.ok(smhiFus.hours[0].clear > 50, `Abisko SMHI 88% clear must lift false overcast NWP, got clear=${smhiFus.hours[0].clear}%`);

  // (d) NOAA Geospace 1h Forward MHD Dst parser + despike + safe combination with Kyoto Dst
  const mhdRows = Array.from({ length: 110 }, (_, k) => {
    const t = new Date(nowMs - 55 * 60000 + k * 60000).toISOString().slice(0, 19);
    // Steady -15 nT until now, then smooth CME drop to -65 nT ahead; inject single-minute -300 nT glitch at k=80
    let dst = k < 55 ? -15 : Math.round(-15 - ((k - 55) / 54) * 50);
    if (k === 80) dst = -300;
    return { time_tag: t, dst };
  });
  const mhd = api.parseGeospaceDst1h(mhdRows, nowMs);
  assert.ok(mhd && mhd.nowDst >= -20 && mhd.nowDst <= -12, `nowDst should be ~-15 nT, got ${JSON.stringify(mhd)}`);
  assert.ok(mhd.nextDst <= -55 && mhd.nextDst >= -68, `10m rolling nextDst must capture smooth -65 nT CME drop while rejecting -300 nT spike, got ${mhd.nextDst}`);
  assert.ok(mhd.minDst > -100, `3-pt median despiker must reject -300 nT 1m spike, got minDst=${mhd.minDst}`);
  assert.equal(api.parseGeospaceDst1h([{ time_tag: new Date(nowMs - 45 * 60000).toISOString().slice(0, 19), dst: -40 }], nowMs), null, 'Stale >30m MHD Dst must return null');

  const resQuiet = api.resolveEffectiveDst({ dst: -12 }, { nowDst: -18, nextDst: -60 });
  assert.equal(resQuiet.dstNow, -12, 'NOW preserves ground-truth Kyoto when MHD within 20 nT');
  assert.equal(resQuiet.dstNext, Math.round(0.25 * -12 + 0.75 * -60), '+ETA weights forward deepening MHD Dst 75%');
  assert.equal(resQuiet.usedMhd, true);

  const resSurge = api.resolveEffectiveDst({ dst: -10 }, { nowDst: -55, nextDst: -70 });
  assert.equal(resSurge.dstNow, Math.round(0.30 * -10 + 0.70 * -55), 'NOW responds when MHD detects >20 nT rapid main-phase drop');

  // (e) Live smoke verification of all 3 Route A endpoints when LIVE_TEST=1
  if (process.env.LIVE_TEST === '1') {
    const [rEns, rSmhi, rDst] = await Promise.all([
      fetch('https://ensemble-api.open-meteo.com/v1/ensemble?latitude=69.65&longitude=18.96&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high&models=ecmwf_ifs025&timeformat=unixtime&forecast_hours=26').then(r => r.json()),
      fetch('https://opendata-download-metobs.smhi.se/api/version/1.0/parameter/16/station/188790/period/latest-hour/data.json').then(r => r.json()),
      fetch('https://services.swpc.noaa.gov/json/geospace/geospace_dst_1_hour.json').then(r => r.json())
    ]);
    const liveEns = api.parseEcmwfCloudEnsemble(rEns, new Date(), 24);
    assert.ok(liveEns.length >= 20 && liveEns[0].ensMembers >= 40, `Live ECMWF ensemble returned ${liveEns.length}h / ${liveEns[0]?.ensMembers}m`);
    const liveDst = api.parseGeospaceDst1h(rDst, Date.now());
    assert.ok(liveDst && Number.isFinite(liveDst.nowDst) && Number.isFinite(liveDst.nextDst), `Live Geospace MHD Dst failed: ${JSON.stringify(liveDst)}`);
    // SMHI Abisko may have empty latest-hour briefly during top-of-hour rollover, so verify valid JSON schema or parsed obs
    assert.ok(rSmhi && Array.isArray(rSmhi.value), 'Live SMHI Abisko 188790 returned valid JSON schema');
  }
});

test('55. Tonight 3-Night Outlook maxKp parity with 24h live-calibrated chart (no phantom stale-bin Kp 4.0)', () => {
  // Reproduces Tromsø 22:20 CET (21:20 UTC) when NOAA 3h forecast left stale 4.00 in 21:00 UTC bin
  // while live 1m Kp=1.0 and Geospace 1h MHD predKp1h=0.67, and rest of tonight is 3.00 / 3.33 / 2.67.
  const nowDate = new Date('2026-11-25T21:20:00Z');
  const baseMs = Date.UTC(2026, 10, 25, 21, 0, 0);
  const hrs24 = Array.from({ length: 24 }, (_, i) => {
    const dtMs = baseMs + i * 3600000;
    const hrCet = (22 + i) % 24;
    const isDay = hrCet >= 10 && hrCet <= 13;
    return {
      dtMs, time: `${String(hrCet).padStart(2, '0')}:00`,
      block: 35, clear: 65, temp: -1, windMs: 3, precip: 0, isDay, sunAlt: isDay ? 1 : -18
    };
  });
  const kpFc = [
    { ts: Date.UTC(2026, 10, 25, 21, 0, 0), kp: 4.0 },
    { ts: Date.UTC(2026, 10, 26, 0, 0, 0), kp: 3.0 },
    { ts: Date.UTC(2026, 10, 26, 3, 0, 0), kp: 3.33 },
    { ts: Date.UTC(2026, 10, 26, 6, 0, 0), kp: 2.67 },
    { ts: Date.UTC(2026, 10, 26, 18, 0, 0), kp: 3.67 },
    { ts: Date.UTC(2026, 10, 26, 21, 0, 0), kp: 5.0 },
    { ts: Date.UTC(2026, 10, 27, 0, 0, 0), kp: 4.33 }
  ];
  const scored = api.scoreHourlyForecast12(hrs24, {
    lat: 69.6492, lon: 18.9553, kpForecast: kpFc, fallbackKp: 1.0,
    bz: 0.5, nextBz: 0.5, speed: 380, predKp1h: 0.67
  });
  const chartTonightMaxKp = Math.max(...scored.hours.slice(0, 11).filter(h => !h.isDay).map(h => h.kpFc));
  assert.ok(chartTonightMaxKp <= 3.4, `Chart tonight max Kp should be ~3.33, got ${chartTonightMaxKp}`);

  const nights = api.summarize3NightOutlook({
    cloudPoints: hrs24, kpForecast: kpFc, currentKp: 1.0,
    lat: 69.6492, lon: 18.9553, timeZone: 'Europe/Oslo', nowDate, chartHours: scored.hours, lang: 'zh'
  });
  assert.equal(nights[0].maxKp, +chartTonightMaxKp.toFixed(1), `Tonight card maxKp (${nights[0].maxKp}) must match 24h chart max (${chartTonightMaxKp.toFixed(1)}), never phantom 4.0`);
  assert.equal(nights[1].maxKp, 5.0, 'Tomorrow night must still capture post-chart Kp 5.0 G1 storm');
  assert.equal(nights[1].gScale, 1, 'Tomorrow night must still flag G1');
});

test('56. v50 World-Class Upgrades: FMI Nordic Ground Magnetometers, Finnish Lapland Cloud Sensors, Adaptive BMA & Substorm Phase', async () => {
  const nowMs = Date.UTC(2026, 10, 26, 4, 30, 0);

  // (a) FMI WFS Magnetometer parser: DC-offset invariance (2306 nT quiet baseline), 1-sample spike rejection, real -180 nT negative bay
  const mkMagXml = (vals) => `<wfs:FeatureCollection>${vals.map((v, k) => {
    const t = new Date(nowMs - (vals.length - 1 - k) * 5 * 60000).toISOString().slice(0, 19) + 'Z';
    return `<wfs:member><BsWfs:BsWfsElement><BsWfs:Location><gml:Point><gml:pos>69.05800 20.77470 </gml:pos></gml:Point></BsWfs:Location><BsWfs:Time>${t}</BsWfs:Time><BsWfs:ParameterName>MAGNX_PT1M_AVG</BsWfs:ParameterName><BsWfs:ParameterValue>${v}</BsWfs:ParameterValue></BsWfs:BsWfsElement></wfs:member>`;
  }).join('')}</wfs:FeatureCollection>`;

  // Quiet night with huge arbitrary DC baseline (14690 nT) + single isolated -500 nT glitch spike -> MUST stay quiet!
  const quietVals = Array.from({ length: 24 }, (_, k) => k === 12 ? 14190 : 14690 + (k % 2 ? 3 : -3));
  const quietMag = api.parseFmiMagnetometerWfs(mkMagXml(quietVals), 69.6492, 18.9553, nowMs);
  assert.ok(quietMag && quietMag.code === 'KIL' && quietMag.active === false && quietMag.groundSubstormJumpNt === 0,
    `Quiet 14690 nT baseline + single glitch must stay quiet, got ${JSON.stringify(quietMag)}`);

  // Real overhead westward auroral electrojet negative bay (-180 nT drop over 20 min at Kilpisjärvi, 2306 nT DC baseline)
  const bayVals = Array.from({ length: 24 }, (_, k) => k < 18 ? 2306 : Math.round(2306 - ((k - 17) / 6) * 180));
  const bayMag = api.parseFmiMagnetometerWfs(mkMagXml(bayVals), 69.6492, 18.9553, nowMs);
  assert.ok(bayMag && bayMag.code === 'KIL' && bayMag.active === true && bayMag.bayDropNt >= 150 && bayMag.groundSubstormJumpNt >= 30,
    `Real -180 nT overhead bay must activate substorm detector, got ${JSON.stringify(bayMag)}`);

  // Out-of-range (>600 km, e.g. Iceland) returns null
  assert.equal(api.parseFmiMagnetometerWfs(mkMagXml(bayVals), 64.1466, -21.9426, nowMs), null, 'Iceland >600km from FMI chain must return null');

  // (b) FMI Finnish Lapland n_man cloud parser (oktas 0..8, NaN rejection, nearest station)
  const fmiCloudXml = `<wfs:FeatureCollection>
    <wfs:member><BsWfs:BsWfsElement><BsWfs:Location><gml:Point><gml:pos>69.03905 20.81379 </gml:pos></gml:Point></BsWfs:Location><BsWfs:Time>${new Date(nowMs - 10 * 60000).toISOString()}</BsWfs:Time><BsWfs:ParameterName>n_man</BsWfs:ParameterName><BsWfs:ParameterValue>1.0</BsWfs:ParameterValue></BsWfs:BsWfsElement></wfs:member>
    <wfs:member><BsWfs:BsWfsElement><BsWfs:Location><gml:Point><gml:pos>69.03905 20.81379 </gml:pos></gml:Point></BsWfs:Location><BsWfs:Time>${new Date(nowMs - 5 * 60000).toISOString()}</BsWfs:Time><BsWfs:ParameterName>n_man</BsWfs:ParameterName><BsWfs:ParameterValue>NaN</BsWfs:ParameterValue></BsWfs:BsWfsElement></wfs:member>
  </wfs:FeatureCollection>`;
  const fmiObs = api.parseFmiCloudObs(fmiCloudXml, 69.045, 20.80, nowMs);
  assert.ok(fmiObs && fmiObs.source === 'FMI' && fmiObs.effCloud === 13 && fmiObs.clearPct === 87 && fmiObs.skyCode === 'FEW',
    `Kilpisjärvi 1 okta must yield 13% cloud / 87% clear while ignoring NaN, got ${JSON.stringify(fmiObs)}`);

  // (c) Inverse-Variance Bayesian Model Averaging (BMA) — Tromsø marine stratus miss vs Abisko blue hole
  // Live Tromsø case: MEPS missed 1,250m stratus (6%), ECMWF caught it (86%), ENTC METAR ground truth = 75%
  const wTromso = api.computeAdaptiveBmaWeight(6, 86, 75, 4, 10);
  assert.ok(wTromso >= 0.78 && wTromso <= 0.85, `Tromsø obs-verified ECMWF BMA weight must be ~0.82-0.85, got ${wTromso}`);
  // Abisko blue-hole case: MEPS caught clear sky (14%), coarse ECMWF smeared overcast (88%), SMHI obs = 10%
  const wAbisko = api.computeAdaptiveBmaWeight(14, 88, 10, 1, 10);
  assert.ok(wAbisko >= 0.15 && wAbisko <= 0.22, `Abisko obs-verified MEPS BMA weight must keep ECMWF low (~0.15-0.22), got ${wAbisko}`);
  // Agreeing models (<18 pts apart) return null (preserve prior)
  assert.equal(api.computeAdaptiveBmaWeight(40, 50, 45, 5, 10), null);

  // Verify BMA fixes Tromsø +0..2h false optimism in blendNordicHourlyForecasts while relaxing smoothly to 50/50 by +6h
  const baseStart = Date.UTC(2026, 10, 25, 21, 0, 0);
  const metMiss = Array.from({ length: 12 }, (_, i) => ({
    dtMs: baseStart + i * 3600000, time: `${String((22 + i) % 24).padStart(2, '0')}:00`,
    block: 6, clear: 94, temp: -1, windMs: 3, precip: 0, isDay: false, sunAlt: -20, txt: '🌟 晴'
  }));
  const omHit = metMiss.map(h => ({ ...h, block: 86, clear: 14 }));
  const bmaBlended = api.blendNordicHourlyForecasts(metMiss, omHit, { metarConfirmsEcmwf: true, bmaWeight2: wTromso });
  assert.ok(bmaBlended[0].block >= 68, `Tromsø +0h BMA block (${bmaBlended[0].block}%) must reflect ~75% stratus instead of 46% 50/50`);
  assert.ok(bmaBlended[2].block >= 55 && bmaBlended[2].block < bmaBlended[0].block, `Tromsø +2h BMA block (${bmaBlended[2].block}%) must relax smoothly`);
  assert.equal(bmaBlended[6].block, 46, '+6h relaxes cleanly back to 50/50 prior');

  // (d) Substorm phase classifier
  const pActive = api.computeSubstormPhase({ fmiMag: bayMag });
  assert.equal(pActive.phase, 'active');
  assert.equal(pActive.groundTriggered, true);
  const pLoad = api.computeSubstormPhase({ bal: { energy120: [42], avgNewell60: 3600 }, fmiMag: quietMag });
  assert.equal(pLoad.phase, 'loading');
  const pRec = api.computeSubstormPhase({ fmiMag: { ...quietMag, level: 'moderate', active: false }, kyotoDst: { dst: -55 } });
  assert.equal(pRec.phase, 'recovery');
  const pQuiet = api.computeSubstormPhase({ bal: { energy120: [5], avgNewell60: 400 }, fmiMag: quietMag });
  assert.equal(pQuiet.phase, 'quiet');

  // (e) Live smoke verification of opendata.fmi.fi WFS (Magnetometer + Lapland cloud n_man) when LIVE_TEST=1
  if (process.env.LIVE_TEST === '1') {
    const start180 = new Date(Date.now() - 180 * 60000).toISOString().slice(0, 19) + 'Z';
    const endNow = new Date().toISOString().slice(0, 19) + 'Z';
    const start35 = new Date(Date.now() - 35 * 60000).toISOString().slice(0, 19) + 'Z';
    const [magXml, cldXml] = await Promise.all([
      fetch(`https://opendata.fmi.fi/wfs?service=WFS&version=2.0.0&request=getFeature&storedquery_id=fmi::observations::magnetometer::simple&starttime=${start180}&endtime=${endNow}&parameters=MAGNX_PT1M_AVG&timestep=5`).then(r => r.text()),
      fetch(`https://opendata.fmi.fi/wfs?service=WFS&version=2.0.0&request=getFeature&storedquery_id=fmi::observations::weather::simple&bbox=20,66,30,70&parameters=n_man&starttime=${start35}`).then(r => r.text())
    ]);
    const liveMag = api.parseFmiMagnetometerWfs(magXml, 69.6492, 18.9553, Date.now());
    assert.ok(liveMag && liveMag.code === 'KIL' && Number.isFinite(liveMag.amp60Nt), `Live FMI KIL magnetometer failed: ${JSON.stringify(liveMag)}`);
    const liveCld = api.parseFmiCloudObs(cldXml, 69.045, 20.80, Date.now());
    assert.ok(liveCld && liveCld.source === 'FMI' && liveCld.effCloud >= 0 && liveCld.effCloud <= 100, `Live FMI Kilpisjärvi cloud obs failed: ${JSON.stringify(liveCld)}`);
  }
});

test('57. v51 UX & Product Fixes: Layered Clouds, FMI Mag SVG, Iceland Cams, Region-Honest Trust Sheet & Bilingual Chips', async () => {
  const { SKY_CAMS, renderTrustStatGrid } = await import('../src/i18n.js');
  const { buildFmiMagChartSVG } = await import('../src/charts.js');
  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');

  // (a) Layered clouds preserved in both MET Norway and Open-Meteo hourly parsers
  const nowSec = Math.floor(Date.UTC(2026, 10, 25, 21, 0, 0) / 1000);
  const omPayload = {
    hourly: {
      time: [nowSec, nowSec + 3600],
      cloud_cover: [80, 60],
      cloud_cover_low: [15, 20],
      cloud_cover_mid: [30, 25],
      cloud_cover_high: [90, 70],
      temperature_2m: [-2, -3],
      wind_speed_10m: [4, 4],
      precipitation: [0, 0]
    }
  };
  const omHrs = api.parseOpenMeteoHourly12(omPayload.hourly, 69.65, 18.96, 'Europe/Oslo', new Date(nowSec * 1000 - 60000));
  assert.equal(omHrs[0].cloudLow, 15);
  assert.equal(omHrs[0].cloudMid, 30);
  assert.equal(omHrs[0].cloudHigh, 90);

  // (b) FMI Magnetometer parser exposes 3h despiked series & buildFmiMagChartSVG renders clean zero-dashed SVG
  const nowMs = Date.UTC(2026, 10, 26, 4, 30, 0);
  const bayVals = Array.from({ length: 24 }, (_, k) => k < 18 ? 2306 : Math.round(2306 - ((k - 17) / 6) * 180));
  const magXml = `<wfs:FeatureCollection>${bayVals.map((v, k) => {
    const t = new Date(nowMs - (bayVals.length - 1 - k) * 5 * 60000).toISOString().slice(0, 19) + 'Z';
    return `<wfs:member><BsWfs:BsWfsElement><BsWfs:Location><gml:Point><gml:pos>69.05800 20.77470 </gml:pos></gml:Point></BsWfs:Location><BsWfs:Time>${t}</BsWfs:Time><BsWfs:ParameterName>MAGNX_PT1M_AVG</BsWfs:ParameterName><BsWfs:ParameterValue>${v}</BsWfs:ParameterValue></BsWfs:BsWfsElement></wfs:member>`;
  }).join('')}</wfs:FeatureCollection>`;
  const bayMag = api.parseFmiMagnetometerWfs(magXml, 69.6492, 18.9553, nowMs);
  assert.ok(Array.isArray(bayMag.series) && bayMag.series.length === 24, 'FMI mag parser must expose 3h series');
  const magSvg = buildFmiMagChartSVG(bayMag, 'Europe/Oslo', 'zh');
  assert.ok(magSvg.includes('<polyline') && magSvg.includes('0 nT') && !magSvg.includes('NaN'), 'FMI mag SVG must render valid waveform');
  assert.ok(!magSvg.includes('stroke-dasharray'), 'FMI mag SVG must avoid dashed lines');

  // (c) Official Iceland Vegagerðin cameras in SKY_CAMS + CSP img-src whitelist
  const icelandRoadCams = Object.values(SKY_CAMS).filter(c => c.region === 'iceland' && !c.isMag);
  assert.ok(icelandRoadCams.length >= 6, `Must include >=6 official Iceland Vegagerðin cameras, got ${icelandRoadCams.length}`);
  assert.ok(icelandRoadCams.every(c => c.url.startsWith('https://www.vegagerdin.is/')), 'Iceland road cams must use official vegagerdin.is URLs');
  assert.ok(htmlSrc.includes('https://www.vegagerdin.is'), 'CSP img-src must whitelist vegagerdin.is');

  // (d) Region-honest Trust Sheet stat grid: FMI/Yr.no shown in Tromsø, hidden in Queenstown
  const fakeGrid = { innerHTML: '' };
  const fake$ = (id) => (id === 'tsStatGrid' ? fakeGrid : null);
  renderTrustStatGrid(fake$, { lat: 69.6492, lon: 18.9553 }, false);
  assert.ok(fakeGrid.innerHTML.includes('FMI') && fakeGrid.innerHTML.includes('Yr.no'), 'Tromsø Trust Sheet should show FMI & Yr.no');
  renderTrustStatGrid(fake$, { lat: -45.0312, lon: 168.6626 }, false);
  assert.ok(!fakeGrid.innerHTML.includes('FMI') && !fakeGrid.innerHTML.includes('Yr.no'), 'Queenstown Trust Sheet must NEVER claim Nordic FMI/Yr.no');
  renderTrustStatGrid(fake$, { lat: -45.0312, lon: 168.6626 }, true);
  assert.ok(!/[\u4e00-\u9fff]/.test(fakeGrid.innerHTML), 'EN Trust Sheet stat grid must have zero CJK');

  // (e) Zero dead open-meteo.com/en/docs links & default city is Tromsø
  assert.ok(!appSrc.includes('open-meteo.com/en/docs'), 'Must never link users to developer open-meteo.com/en/docs');
  assert.ok(appSrc.includes("name: '挪威 · Tromsø'") && htmlSrc.includes('>挪威 · Tromsø<'), 'Default city must be Tromsø');

  // (f) All 23 preset city chips carry bilingual data-lbl-zh & pure-English data-lbl-en
  const chipMatches = [...htmlSrc.matchAll(/<button[^>]*data-lbl-zh="([^"]+)"[^>]*data-lbl-en="([^"]+)"/g)];
  assert.equal(chipMatches.length, 26, `All 26 preset chips must carry bilingual labels, got ${chipMatches.length}`);
  assert.ok(chipMatches.every(([, , enLbl]) => !/[\u4e00-\u9fff]/.test(enLbl)), 'EN chip labels must have zero CJK');

  // (g) v52 Scrub-bar never displays unreadable wide X–Y score/cloud ranges, and 24h chart renders at most 1 range halo (selected bar only)
  assert.ok(!appSrc.includes('scoreLow}–${h.scoreHigh}') && !appSrc.includes('clearLow}%–${h.clearHigh}%'),
    'Scrub-bar must show single best-estimate point values + plain uncertainty tag instead of unreadable X–Y intervals');
  const mockTrendHrs = Array.from({ length: 12 }, (_, i) => ({
    time: `${String((18 + i) % 24).padStart(2, '0')}:00`,
    isDay: false, outOfZone: false, clear: 55, block: 45, score: 48, scoreLow: 10, scoreHigh: 78
  }));
  const waveOnly1 = api.buildSkyWaveSVG(mockTrendHrs, mockTrendHrs[6], 6, 'zh');
  const haloCount = (waveOnly1.match(/data-role="score-range"/g) || []).length;
  assert.equal(haloCount, 1, `24h chart should show range halo ONLY on the selected Trend bar, got ${haloCount}`);
});

test('58. v53 Clear-Sky Navigation Safety: No Generic Drive Links, EXTENDED_CORRIDORS, Radar 60km Dedup & Stay-Local Guard', async () => {
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');

  // (a) EXTENDED_CORRIDORS preserves legacy counts (10 Nordic + 8 Global) + adds 8 verified winter hubs + 9 Asia hubs
  assert.equal(api.NORDIC_CORRIDORS.length, 10);
  assert.equal(api.GLOBAL_CORRIDORS.length, 8);
  assert.equal(api.EXTENDED_CORRIDORS.length, 14);
  assert.equal(api.CHASE_CORRIDORS.length, 43);
  for (const c of api.EXTENDED_CORRIDORS) {
    assert.ok(c.pts.length >= 2 && c.pts.length <= 4, `Extended hub ${c.match} must have 2..4 routes`);
    const keys = new Set();
    for (const p of c.pts) {
      assert.ok(['N', 'E', 'S', 'W'].includes(p.key), `Invalid key ${p.key}`);
      assert.ok(!keys.has(p.key), `Duplicate key ${p.key}`);
      keys.add(p.key);
      assert.ok(Number.isFinite(p.lat) && Number.isFinite(p.lon) && p.roadKm > 0 && p.isOcean === false);
      const shortName = p.label.replace(/^往[東西南北]+\s*/, '');
      assert.ok(shortName.length <= 13, `Radar pill name too long: ${shortName}`);
    }
  }
  for (let i = 0; i < api.CHASE_CORRIDORS.length; i++) {
    for (let j = i + 1; j < api.CHASE_CORRIDORS.length; j++) {
      const a = api.CHASE_CORRIDORS[i].match, b = api.CHASE_CORRIDORS[j].match;
      const d = Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos(a[0] * Math.PI / 180));
      assert.ok(d >= 0.30, `Hubs ${a} and ${b} overlap too closely (${d.toFixed(2)}°)`);
    }
  }
  // Svalbard MUST stay generic (never offer 60 km road driving in polar-bear backcountry)
  const svalPts = api.computeCompassPoints(78.2232, 15.6267, 60);
  assert.equal(svalPts[1].isGeneric, true);

  // (b) Radar SVG pill deduplicates "60km · 60km" on generic points
  const genDirs = svalPts.map((p, idx) => ({ ...p, avg3h: idx === 0 ? 80 : 20, nowC: 50, temp: -8, maxWind3h: 4, maxPrecip3h: 0 }));
  const radarZh = api.buildCompassRadarSVG(genDirs, { lat: 78.2232, lon: 15.6267 }, 'zh');
  const radarEn = api.buildCompassRadarSVG(genDirs, { lat: 78.2232, lon: 15.6267 }, 'en');
  assert.ok(!radarZh.includes('60km<tspan') && !radarEn.includes('60km<tspan'), 'Radar SVG must never render duplicate 60km · 60km');
  assert.ok(radarZh.includes('>北<tspan') && radarEn.includes('>N<tspan'), 'Generic radar pills must render clean 北 · 60km / N · 60km');

  // (c) summarizeCompass: 100% clear says 已晴空 / Already clear; generic best says 看區域 / View area without quoting distance
  const clearDirs = svalPts.map((p) => ({ ...p, avg3h: 0, nowC: 0, temp: -10, maxWind3h: 2, maxPrecip3h: 0 }));
  const sumClearZh = api.summarizeCompass(clearDirs, 'zh');
  const sumClearEn = api.summarizeCompass(clearDirs, 'en');
  assert.ok(sumClearZh.bestKey === 'here' && /已晴/.test(sumClearZh.text));
  assert.ok(sumClearEn.bestKey === 'here' && sumClearEn.text.includes('Already clear'));
  const sumGenZh = api.summarizeCompass(genDirs, 'zh');
  const sumGenEn = api.summarizeCompass(genDirs, 'en');
  assert.ok(sumGenZh.text.includes('看區域') && !sumGenZh.text.includes('「往北 60 km」'));
  assert.ok(sumGenEn.text.includes('View area') && !sumGenEn.text.includes('"North 60 km"'));

  // (d) Hero CTA guards against bestKey === 'here' & generic panel uses area search instead of travelmode=driving
  assert.ok(appSrc.includes("compassSum.bestKey !== 'here'"), 'Hero CTA must never match dirResults[0] (here)');
  assert.ok(appSrc.includes('google.com/maps/search/?api=1&query='), 'Generic & stay-local compass cards must open area map search');
});

test('59. v54 Wave 1 Field-Reliability & Scientific-Accuracy Blitz', async () => {
  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const dcSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'data-client.js'), 'utf8');
  const { SKY_CAMS } = await import('../src/i18n.js');

  // (a) SW v54+: protects /spots/ from poisoning root ./index.html + cache-first SWR for static assets
  const swVer = Number((swSrc.match(/aurora-radar-shell-v(\d+)/) || [])[1] || 0);
  assert.ok(swVer >= 54, `sw.js cache version must be >= 54, got ${swVer}`);
  assert.ok(swSrc.includes("url.pathname.includes('/spots/')"), 'sw.js must guard /spots/ routes from overwriting ./index.html');

  // (b) FMI magnetometer distance box (<=600 km) & sharp recovery guard
  assert.equal(api.isInFmiNordicBox(69.6492, 18.9553), true, 'Tromsø must be inside FMI Nordic box');
  assert.equal(api.isInFmiNordicBox(66.5039, 25.7294), true, 'Rovaniemi must be inside FMI Nordic box');
  assert.equal(api.isInFmiNordicBox(60.3913, 5.3221), false, 'Bergen (>600 km from FMI chain) must be outside FMI box');

  const nowMs = Date.UTC(2026, 10, 26, 4, 30, 0);
  // Sharp recovery: deep dip 25 min ago (-220 nT) followed by steep rebound back to -90 nT (+130 nT recovery)
  const recVals = [
    2300, 2300, 2300, 2300, 2300, 2300, 2300, 2300, 2300, 2300, 2300, 2300,
    2280, 2240, 2180, 2120, 2080, 2080, 2100, 2130, 2160, 2190, 2210, 2215
  ];
  const recXml = `<wfs:FeatureCollection>${recVals.map((v, k) => {
    const t = new Date(nowMs - (recVals.length - 1 - k) * 5 * 60000).toISOString().slice(0, 19) + 'Z';
    return `<wfs:member><BsWfs:BsWfsElement><BsWfs:Location><gml:Point><gml:pos>69.05800 20.77470 </gml:pos></gml:Point></BsWfs:Location><BsWfs:Time>${t}</BsWfs:Time><BsWfs:ParameterName>MAGNX_PT1M_AVG</BsWfs:ParameterName><BsWfs:ParameterValue>${v}</BsWfs:ParameterValue></BsWfs:BsWfsElement></wfs:member>`;
  }).join('')}</wfs:FeatureCollection>`;
  const recMag = api.parseFmiMagnetometerWfs(recXml, 69.6492, 18.9553, nowMs);
  assert.ok(recMag && recMag.active === false, `Sharp recovery phase must not stay active: ${JSON.stringify(recMag)}`);

  // (c) Thin-cirrus protection in assimilateLiveGpsNowcast (unlayered 95% total cloud must not crush clear cirrus hour[0])
  const cirrusHrs = [{
    dtMs: nowMs, block: 28, clear: 72, cloudLow: 5, cloudMid: 8, cloudHigh: 85, precip: 0, temp: -2, windMs: 3
  }, {
    dtMs: nowMs + 3600000, block: 28, clear: 72, cloudLow: 5, cloudMid: 8, cloudHigh: 85, precip: 0, temp: -2, windMs: 3
  }];
  const cirrusRes = api.assimilateLiveGpsNowcast(cirrusHrs, {
    omCurrent: { effCloud: 95, isFog: false, precip: 0 }, hasFreshMetar: false, usedMet: false
  });
  assert.equal(cirrusRes.hours[0].block, 28, `Thin cirrus hour[0] block (${cirrusRes.hours[0].block}%) must not be dragged up by unlayered total cloud`);
  const stratusRes = api.assimilateLiveGpsNowcast([{ ...cirrusHrs[0], cloudLow: 60, cloudHigh: 10 }, cirrusHrs[1]], {
    omCurrent: { effCloud: 95, isFog: false, precip: 0 }, hasFreshMetar: false, usedMet: false
  });
  assert.ok(stratusRes.hours[0].block >= 45, `Real low-cloud hour[0] (${stratusRes.hours[0].block}%) must still assimilate 15m GPS cloud`);

  // (d) FMI ground substorm wired into synthesizeTonightAction, shouldTriggerAuroraAlert & explainAuroraScore
  const fmiActive = { active: true, bayDropNt: 165, code: 'KIL', groundSubstormJumpNt: 45 };
  const fmiAlert = api.shouldTriggerAuroraAlert({
    sc: { total: 32, isTooBright: false, skyScore: 55, auroraScore: 45 },
    goesSub: null,
    fmiMag: fmiActive,
    scNext: null, bal: null
  });
  assert.equal(fmiAlert.fire, true, 'Active FMI substorm must trigger alert even without GOES substorm');
  assert.equal(fmiAlert.reason, 'substorm', 'FMI substorm alert must report substorm reason');
  const fmiAct = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96,
    sc: { total: 42, skyScore: 65, auroraScore: 60, isTooBright: false, grade: 'good', outOfZone: null },
    scNext: null, bal: null, goesSub: null, fmiMag: fmiActive,
    bestDark: null, dirResults: [], nights3: [], darkWin: { isDarkNow: true },
    kp: 3.0, mlt: 23.0, effMoonPct: 0, lang: 'en'
  });
  assert.equal(fmiAct.actionType, 'go', 'Active FMI substorm under usable sky must trigger go action');
  const fmiExp = api.explainAuroraScore({
    lat: 69.65, lon: 18.96, cloudNow: 20, sunAlt: -18, bz: -3, speed: 450, kp: 3,
    substormJumpNt: 45, substormSource: 'FMI', lang: 'en'
  });
  const fmiExpZh = api.explainAuroraScore({
    lat: 69.65, lon: 18.96, cloudNow: 20, sunAlt: -18, bz: -3, speed: 450, kp: 3,
    substormJumpNt: 45, substormSource: 'FMI', lang: 'zh'
  });
  assert.ok(fmiExp.bottleneck.detail.includes('FMI burst'), `Expected FMI burst in detail: ${fmiExp.bottleneck.detail}`);
  assert.ok(fmiExpZh.bottleneck.detail.includes('FMI 地磁爆發'), `Expected FMI 地磁爆發 in detail: ${fmiExpZh.bottleneck.detail}`);

  // (e) Compass SVG closed-road tag ONLY on explicit closedDirs (Akureyri S = yes, Vík S Atlantic = no)
  const vikPts = api.computeCompassPoints(63.4186, -19.0060, 60).map((p, i) => ({
    ...p, avg3h: i === 0 ? 80 : 25, nowC: 30, temp: -1, maxWind3h: 5, maxPrecip3h: 0
  }));
  const vikSvg = api.buildCompassRadarSVG(vikPts, { lat: 63.4186, lon: -19.0060 }, 'en');
  assert.ok(!vikSvg.includes('Closed in winter'), 'Vík South (open Atlantic) must never be labeled Closed in winter');
  const akuPts = api.computeCompassPoints(65.6835, -18.0878, 60).map((p, i) => ({
    ...p, avg3h: i === 0 ? 80 : 25, nowC: 30, temp: -4, maxWind3h: 4, maxPrecip3h: 0
  }));
  const akuSvg = api.buildCompassRadarSVG(akuPts, { lat: 65.6835, lon: -18.0878 }, 'en');
  assert.ok(akuSvg.includes('Closed in winter'), 'Akureyri South (F26 Highland track) must still display Closed in winter');

  // (f) summarizeEnergyTrend requires lastE >= 25 for good=true (no green badge when energy has faded to 12)
  const fadedEnergy = api.summarizeEnergyTrend([
    { bz: -8, speed: 550 }, { bz: -7, speed: 540 }, { bz: 2, speed: 350 }, { bz: 3, speed: 340 }
  ], 340, 'en');
  assert.equal(fadedEnergy.good, false, 'Faded northward Bz must not report good=true energy trend');

  // (g) Iceland 24/7 METAR stations, isRoadCam flag, single-attempt METAR guard, iOS input zoom fix, history.state & copy hygiene
  for (const icao of ['BIVM', 'BIHN', 'BIIS']) {
    assert.ok(api.METAR_STATIONS.some(s => s.icao === icao), `Missing Iceland METAR station ${icao}`);
  }
  assert.ok(SKY_CAMS.is_hel.isRoadCam && SKY_CAMS.is_vik.isRoadCam && SKY_CAMS.is_aku.isRoadCam, 'Iceland road cams must set isRoadCam: true');
  assert.ok(dcSrc.includes('let metarTried = false'), 'fetchGroundStation must guard against duplicate sequential METAR timeouts');
  assert.ok(appSrc.includes('history.replaceState(history.state'), 'syncBrowserUrl must preserve history.state');
  assert.ok(!appSrc.includes('虛線右側'), 'app.js must not reference obsolete 虛線右側 legend');
  assert.ok(cssSrc.includes('font-size: 1rem') && htmlSrc.includes('enterkeyhint="search"'), 'City search input must prevent iOS Safari forced zoom');
});

test('60. v55 Zero-Cold-Prompt Silent GPS Auto-Follow & Arctic Nearby-City Suggestion', () => {
  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

  // (a) Never acts when permission is not granted (zero cold popups) or when URL has explicit ?lat=&lon=
  const tromsoGps = { lat: 69.6492, lon: 18.9553, mode: 'gps' };
  const abiskoCoords = { gpsLat: 68.3495, gpsLon: 18.8312 };
  assert.equal(api.evaluateSilentGpsDecision({ currentPos: tromsoGps, ...abiskoCoords, permissionState: 'prompt' }).action, 'ignore');
  assert.equal(api.evaluateSilentGpsDecision({ currentPos: tromsoGps, ...abiskoCoords, permissionState: 'denied' }).action, 'ignore');
  assert.equal(api.evaluateSilentGpsDecision({ currentPos: tromsoGps, ...abiskoCoords, permissionState: 'granted', hasUrlOverride: true }).action, 'ignore');

  // (b) Follow mode ('gps'): moved >=5 km inside aurora zone -> auto-switch; <5 km -> refresh-coords
  const movedRes = api.evaluateSilentGpsDecision({ currentPos: tromsoGps, ...abiskoCoords, permissionState: 'granted' });
  assert.equal(movedRes.action, 'auto-switch', `Expected auto-switch on 145 km road trip, got ${JSON.stringify(movedRes)}`);
  assert.ok(movedRes.distKm >= 130 && movedRes.distKm <= 160);
  const sameRes = api.evaluateSilentGpsDecision({ currentPos: tromsoGps, gpsLat: 69.655, gpsLon: 18.96, permissionState: 'granted' });
  assert.equal(sameRes.action, 'refresh-coords');

  // (c) Flying home to low latitude (Taipei 25°N) must NOT overwrite an Arctic cached GPS city into 0/99
  const homeRes = api.evaluateSilentGpsDecision({ currentPos: tromsoGps, gpsLat: 25.033, gpsLon: 121.565, permissionState: 'granted' });
  assert.equal(homeRes.action, 'ignore-low-lat');

  // (d) Manual mode: never hijacks screen; suggests switching only when physically in aurora zone (>=48°) and >=25 km away
  const manualReyk = { lat: 64.1466, lon: -21.9426, mode: 'manual' };
  const landedTromso = api.evaluateSilentGpsDecision({ currentPos: manualReyk, gpsLat: 69.6492, gpsLon: 18.9553, permissionState: 'granted' });
  assert.equal(landedTromso.action, 'suggest-nearby');
  const homeManual = api.evaluateSilentGpsDecision({ currentPos: manualReyk, gpsLat: 25.033, gpsLon: 121.565, permissionState: 'granted' });
  assert.equal(homeManual.action, 'ignore', 'Low-latitude manual visitor must never see a GPS switch suggestion');

  // (e) App & HTML & SW wiring guards
  const swVer = Number((swSrc.match(/aurora-radar-shell-v(\d+)/) || [])[1] || 0);
  assert.ok(swVer >= 55, `sw.js cache version must be >= 55, got ${swVer}`);
  assert.ok(htmlSrc.includes('id="gpsSuggestBanner"') && htmlSrc.includes('id="gpsSuggestBtn"'), 'index.html must include #gpsSuggestBanner inside #bannerSlot');
  assert.ok(appSrc.includes("navigator.permissions.query({ name: 'geolocation' })") && appSrc.includes("if (permState !== 'granted') return;"),
    'checkSilentGpsUpdate must strictly check permissions === granted before ever calling getCurrentPosition');
});

test('61. v56 Wave 2: Shareable PNG Forecast Card, Multi-City Trip Watchlist & 15 Live SEO Spot Pages', async () => {
  const { buildShareCardPayload } = await import('../src/share-card.js');
  const { loadWatchlist, toggleWatchlistCity, isCityInWatchlist, WATCHLIST_MAX } = await import('../src/storage.js');
  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const sitemap = fs.readFileSync(path.join(__dirname, '..', 'sitemap.xml'), 'utf8');

  // (a) Share card pure payload normalizer (ZH + EN, tomorrow-night honesty, clean filename & watermark)
  const cardZh = buildShareCardPayload({
    pos: { name: '挪威 · Tromsø', nameEn: 'Norway · Tromsø', lat: 69.6492, lon: 18.9553 },
    posName: '挪威 · Tromsø',
    sc: { total: 78, grade: 'prime', isTooBright: false },
    skyVal: '88%', skySub: '-4°C', aurVal: '活躍', aurSub: 'Kp 4.3', darkVal: '100%', darkSub: '全暗',
    heroCue: '現在適合出門，肉眼可見，朝頭頂與北方觀察',
    bestAurora: { time: '23:00', score: 82 }, bestIsNextNight: false,
    nights3: [{ dayLabel: '今晚', bestNightScore: 82, bestClearPct: 88, isBest: true }],
    localTimeStr: '21:30', lang: 'zh'
  });
  assert.equal(cardZh.total, 78);
  assert.equal(cardZh.tier, 'prime');
  assert.equal(cardZh.pillars.length, 3);
  assert.ok(cardZh.peakLine.includes('今晚最佳時段') && cardZh.fileName.startsWith('aurora-norway-troms'));
  assert.ok(cardZh.footerUrl.includes('OhWhatIf.com/nordic-aurora-radar'));

  const cardEnNext = buildShareCardPayload({
    pos: { nameEn: 'Iceland · Vík' }, posName: 'Iceland · Vík',
    sc: { total: 45, grade: 'good' }, bestAurora: { time: '22:00', score: 52 }, bestIsNextNight: true, lang: 'en'
  });
  assert.equal(cardEnNext.tier, 'good');
  assert.ok(cardEnNext.peakLine.includes('Best in 24h'));

  // (b) Multi-City Trip Watchlist storage: pin, dedupe (<15 km), cap at 5, unpin, round-trip persistence
  const mem = new Map();
  const mockStore = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k)
  };
  let wl = loadWatchlist(mockStore);
  assert.equal(wl.length, 0);
  const hubs = [
    { name: '挪威 · Tromsø', nameEn: 'Norway · Tromsø', lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo' },
    { name: '瑞典 · Abisko', nameEn: 'Sweden · Abisko', lat: 68.3495, lon: 18.8312, tz: 'Europe/Stockholm' },
    { name: '挪威 · Lofoten', nameEn: 'Norway · Lofoten', lat: 68.2342, lon: 14.5683, tz: 'Europe/Oslo' },
    { name: '冰島 · Reykjavik', nameEn: 'Iceland · Reykjavik', lat: 64.1466, lon: -21.9426, tz: 'Atlantic/Reykjavik' },
    { name: '冰島 · Vík', nameEn: 'Iceland · Vík', lat: 63.4186, lon: -19.0060, tz: 'Atlantic/Reykjavik' }
  ];
  for (const h of hubs) {
    const r = toggleWatchlistCity(wl, h, mockStore);
    assert.equal(r.pinned, true);
    wl = r.list;
  }
  assert.equal(wl.length, WATCHLIST_MAX);
  assert.equal(isCityInWatchlist(wl, hubs[0]), true);
  // 6th distinct city blocked with full: true
  const fullRes = toggleWatchlistCity(wl, { name: '芬蘭 · Levi', nameEn: 'Finland · Levi', lat: 67.8040, lon: 24.8080, tz: 'Europe/Helsinki' }, mockStore);
  assert.equal(fullRes.full, true);
  assert.equal(fullRes.list.length, 5);
  // Unpin existing city (even with slight GPS offset <15 km)
  const unpinRes = toggleWatchlistCity(wl, { lat: 69.66, lon: 18.96 }, mockStore);
  assert.equal(unpinRes.pinned, false);
  assert.equal(loadWatchlist(mockStore).length, 4);

  // (c) All 15 live SEO spot pages generated with strict CSP, live hydrator, JSON-LD & sitemap registration
  const all15 = [
    'tromso', 'lofoten', 'alta', 'abisko', 'rovaniemi', 'reykjavik', 'akureyri',
    'fairbanks', 'yellowknife', 'queenstown', 'vik', 'levi', 'saariselka', 'anchorage', 'banff'
  ];
  for (const slug of all15) {
    const pHtml = fs.readFileSync(path.join(__dirname, '..', 'spots', slug, 'index.html'), 'utf8');
    assert.ok(sitemap.includes(`/spots/${slug}/`), `sitemap.xml missing /spots/${slug}/`);
    assert.ok(pHtml.includes('id="spotLiveBox"') && pHtml.includes('../../src/spot-live.js'), `spot ${slug} must include live hydrator`);
    assert.ok(pHtml.includes("script-src 'self'") && !pHtml.includes("script-src 'self' 'unsafe-inline'"), `spot ${slug} CSP must forbid unsafe-inline scripts`);
    assert.ok(!pHtml.includes('NaN') && !pHtml.includes('undefined'), `spot ${slug} has NaN/undefined`);
    const ld = pHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(ld && JSON.parse(ld[1])['@graph'].length >= 2, `spot ${slug} JSON-LD invalid`);
  }

  // (d) sw.js v56+ precaches ./src/share-card.js
  const swVer = Number((swSrc.match(/aurora-radar-shell-v(\d+)/) || [])[1] || 0);
  assert.ok(swVer >= 56 && swSrc.includes('./src/share-card.js'), 'sw.js v56 must precache ./src/share-card.js');
});

test('62. v57 Zero-Script Cookieless GoatCounter Analytics (Prod-Only Guard, Privacy Slug & Strict CSP)', async () => {
  const { GOATCOUNTER_ENDPOINT, shouldSendAnalytics, normalizeCitySlug, buildAnalyticsUrl } = await import('../src/analytics.js');
  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');

  // (a) Production-only guard: fires ONLY on allowlisted HTTPS prod hosts (ohwhatif.com / GitHub Pages) with !webdriver and not prerendering
  assert.equal(shouldSendAnalytics({
    location: { protocol: 'https:', hostname: 'ohwhatif.com' },
    navigator: { webdriver: false },
    document: { visibilityState: 'visible' }
  }), true);
  assert.equal(shouldSendAnalytics({
    location: { protocol: 'https:', hostname: 'peteryux.github.io' },
    navigator: { webdriver: false },
    document: { visibilityState: 'visible' }
  }), true);
  assert.equal(shouldSendAnalytics({
    location: { protocol: 'http:', hostname: '127.0.0.1' },
    navigator: { webdriver: false },
    document: { visibilityState: 'visible' }
  }), false);
  assert.equal(shouldSendAnalytics({
    location: { protocol: 'https:', hostname: 'ohwhatif.com' },
    navigator: { webdriver: true },
    document: { visibilityState: 'visible' }
  }), false);
  assert.equal(shouldSendAnalytics({
    location: { protocol: 'https:', hostname: 'ohwhatif.com' },
    navigator: { webdriver: false },
    document: { visibilityState: 'prerender' }
  }), false);

  // (b) City slug normalizer strips accents/Nordic letters and never leaks raw GPS coordinates
  assert.equal(normalizeCitySlug({ nameEn: 'Norway · Tromsø' }), 'tromso');
  assert.equal(normalizeCitySlug({ nameEn: 'Iceland · Vík' }), 'vik');
  assert.equal(normalizeCitySlug({ nameEn: 'GPS (69.65, 18.96)' }), 'custom');
  assert.equal(normalizeCitySlug({ name: '69.65°N, 18.96°E' }), 'custom');

  // (c) Official GoatCounter /count beacon URL format (preserves /nordic-aurora-radar subpath for unified studio dashboard)
  const pvUrl = buildAnalyticsUrl({
    path: '/nordic-aurora-radar/spots/tromso/',
    title: 'Tromsø Aurora Forecast',
    referrer: 'https://www.google.com/',
    event: false,
    screenWidth: 390,
    rnd: 'abc12'
  });
  assert.ok(pvUrl.startsWith(`${GOATCOUNTER_ENDPOINT}?`) && GOATCOUNTER_ENDPOINT.includes('ohwhatif.goatcounter.com'), 'Must target ohwhatif.goatcounter.com/count');
  assert.ok(pvUrl.includes('p=%2Fnordic-aurora-radar%2Fspots%2Ftromso%2F') && pvUrl.includes('s=390') && pvUrl.includes('r=https%3A%2F%2Fwww.google.com%2F') && !pvUrl.includes('e=true'));
  const evUrl = buildAnalyticsUrl({ path: '/event/aurora/share-card', title: 'Share PNG Card', event: true, screenWidth: 390, rnd: 'xyz99' });
  assert.ok(evUrl.includes('p=%2Fevent%2Faurora%2Fshare-card') && evUrl.includes('e=true'));

  // (d) Strict zero-3rd-party-JS CSP + img-src allowlist on index.html & all 15 spot pages + sw.js precache
  assert.ok(htmlSrc.includes('https://ohwhatif.goatcounter.com'), 'index.html CSP img-src must allow ohwhatif.goatcounter.com');
  assert.ok(!htmlSrc.includes('gc.zgo.at'), 'Must NOT load external 3rd-party gc.zgo.at script');
  const vikHtml = fs.readFileSync(path.join(__dirname, '..', 'spots', 'vik', 'index.html'), 'utf8');
  assert.ok(vikHtml.includes('https://ohwhatif.goatcounter.com') && !vikHtml.includes('gc.zgo.at'));
  assert.ok(swSrc.includes('./src/analytics.js'), 'sw.js must precache ./src/analytics.js');
});

test('63. v58 576-Scenario Copy-Truth Matrix Audit & Sub-Auroral Clarity (Ask/Oslo, Edinburgh, Banff, Queenstown)', () => {
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const cities = [
    ['Tromsø', 69.65, 18.96],
    ['Svalbard', 78.22, 15.63],
    ['Reykjavik', 64.15, -21.94],
    ['Ask/Oslo', 60.06, 11.04],
    ['Edinburgh', 55.95, -3.19],
    ['Banff', 51.18, -115.57],
    ['Queenstown', -45.03, 168.66],
    ['Taipei', 25.03, 121.56]
  ];
  for (const [name, lat, lon] of cities) {
    for (const kp of [0.7, 2.5, 4.0, 6.5]) {
      for (const cloud of [10, 50, 90]) {
        for (const sunAlt of [5, -6, -20]) {
          for (const lang of ['zh', 'en']) {
            const exp = api.explainAuroraScore({ lat, lon, cloudNow: cloud, sunAlt, kp, bz: -1, speed: 400, mlt: 22, effMoonPct: 20, lang });
            const hl = exp.bottleneck.headline;
            const dt = exp.bottleneck.detail;
            assert.ok(!(exp.breakdown.effKp >= exp.breakdown.neededKp && /仍有落差|below the Kp/.test(hl)),
              `Self-contradicting Kp copy for ${name} kp=${kp} ${lang}: ${hl}`);
            assert.ok(!/NaN|undefined|null/.test(hl + dt), `Invalid token in ${name}: ${hl}`);
            if (lang === 'zh') {
              assert.ok(!/數據|信息|屏幕|貼士|分佈|持平|天頂|後晚/.test(hl + dt), `ZH lint leak in ${name}: ${hl}`);
            }
            if (name === 'Queenstown' && lang === 'zh') {
              assert.ok(!/北方低空/.test(hl), `Queenstown must say 南方低空, got: ${hl}`);
            }
          }
        }
      }
    }
  }

  // scoreHourlyForecast12 exposes auroraScore, neededKp & magLat so 24h scrub-bar explains Ask/Oslo 24-pt clear nights
  const hrs = Array.from({ length: 6 }, (_, i) => ({
    dtMs: Date.UTC(2026, 10, 26, 17 + i, 0, 0),
    time: `${String(18 + i).padStart(2, '0')}:00`,
    block: 17, clear: 83, temp: -10, windChill: -13, windMs: 3, precip: 0
  }));
  const scored = api.scoreHourlyForecast12(hrs, {
    lat: 60.06, lon: 11.04, kp: 4.0, bz: 0, speed: 400, ovation: null,
    kpForecast: [{ ts: Date.UTC(2026, 10, 26, 18, 0, 0), kp: 4.0 }]
  });
  assert.ok(Number.isFinite(scored.hours[1].auroraScore) && scored.hours[1].auroraScore < 45);
  assert.ok(Number.isFinite(scored.hours[1].neededKp) && scored.hours[1].neededKp >= 3.0);
  assert.ok(Number.isFinite(scored.hours[1].magLat) && scored.hours[1].magLat <= 59);

  // Single-source-of-truth copy-formatters + Hero neededKp guard
  const fmtSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'copy-formatters.js'), 'utf8');
  assert.ok(fmtSrc.includes('晴朗但極光偏弱') && fmtSrc.includes('此地低空微弱，需'), 'copy-formatters must explain clear-sky weak-aurora hours');
  assert.ok(fmtSrc.includes('低月') && fmtSrc.includes('Low moon'), 'copy-formatters must clarify low-horizon bright moon');
  assert.ok(fmtSrc.includes('const showNeedKp =') && appSrc.includes('buildHeroViewModel') && appSrc.includes('formatHourScrubDetail'), 'Hero aurora pill must display neededKp via pure buildHeroViewModel and copy-formatters');
});

test('64. v59 Daylight Clear-Sky Honesty, Defensive Hidden Banners & Atomic SW Shell', () => {
  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');

  // (a) Already 98% clear in Ask daytime must NEVER say 有望見晴 / 有望放晴 / clearer skies
  const askDayClear = api.synthesizeTonightAction({
    lat: 60.06, lon: 11.04,
    sc: { total: 0, skyScore: 98, auroraScore: 10, darkScore: 0, isTooBright: true, outOfZone: null, grade: '☀️ 天色過亮' },
    bestDark: { time: '19:00', clear: 83, score: 24 },
    darkWin: { state: 'twilight-wait', nextDarkHM: '15:58', darkInMin: 152 },
    kp: 0.7, lang: 'zh'
  });
  assert.ok(askDayClear.lead.includes('今晚維持晴朗，極光偏弱'), `Expected honest clear+weak copy, got: ${askDayClear.lead}`);
  assert.ok(!askDayClear.lead.includes('有望見晴') && !askDayClear.lead.includes('有望放晴') && !askDayClear.lead.includes('分鐘 後'),
    `Bad daylight clear copy/spacing: ${askDayClear.lead}`);

  // (b) Already 95% clear in Tromsø daytime with good night ahead says 維持晴朗 (not 有望放晴)
  const troDayClear = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96,
    sc: { total: 0, skyScore: 95, auroraScore: 55, darkScore: 0, isTooBright: true, outOfZone: null, grade: '☀️ 天色過亮' },
    bestDark: { time: '19:00', clear: 88, score: 72 },
    darkWin: { state: 'twilight-wait', nextDarkHM: '14:30', darkInMin: 90 },
    kp: 3.5, lang: 'zh'
  });
  assert.ok(troDayClear.lead.includes('今晚預估維持晴朗'), `Expected 維持晴朗, got: ${troDayClear.lead}`);

  // (c) Currently overcast (skyScore 15%) clearing to 80% tonight SHOULD say 有望放晴 / clearer skies
  const overcastClearingZh = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96,
    sc: { total: 0, skyScore: 15, auroraScore: 45, darkScore: 0, isTooBright: true, outOfZone: null, grade: '☀️ 天色過亮' },
    bestDark: { time: '21:00', clear: 80, score: 65 },
    darkWin: { state: 'twilight-wait', nextDarkHM: '15:00', darkInMin: 120 },
    kp: 3.0, lang: 'zh'
  });
  assert.ok(overcastClearingZh.lead.includes('今晚有望放晴'), `Expected 有望放晴 when currently cloudy, got: ${overcastClearingZh.lead}`);

  // (d) All 4 hidden banners in index.html carry inline style="display:none;" defense-in-depth
  for (const id of ['offlineBanner', 'stormBanner', 'lineTip', 'gpsSuggestBanner']) {
    const m = htmlSrc.match(new RegExp(`id="${id}"[^>]*>`));
    assert.ok(m && m[0].includes('display:none'), `Banner #${id} must carry inline style="display:none;"`);
  }

  // (e) Atomic SW serves root ./index.html from versioned CACHE_NAME + app.js listens to controllerchange
  assert.ok(/aurora-radar-shell-v\d+/.test(swSrc) && swSrc.includes("caches.open(CACHE_NAME).then(cache =>\n        cache.match('./index.html')"),
    'sw.js must serve atomic versioned ./index.html from CACHE_NAME to prevent HTML/CSS version skew');
  assert.ok(appSrc.includes("addEventListener('controllerchange'"), 'app.js must reload once on atomic SW controllerchange');
});

test('65. v60 Trust Sheet Storm Detail Card (#tsStormNote) & Pure Hero ViewModel Convergence', async () => {
  const { formatStormAlertDetail, buildHeroViewModel } = await import('../src/copy-formatters.js');
  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');

  assert.ok(htmlSrc.includes('id="tsStormNote"') && htmlSrc.includes('class="ts-storm-note"'), 'index.html must mount #tsStormNote inside #trustSheet');
  const trustSrc65 = fs.readFileSync(path.join(__dirname, '..', 'src', 'trust-sheet.js'), 'utf8');
  assert.ok(trustSrc65.includes('formatStormAlertDetail') && trustSrc65.includes("const sn = $('tsStormNote')"), 'trust-sheet.js must render #tsStormNote via formatStormAlertDetail');
  assert.ok(/aurora-radar-shell-v\d+/.test(swSrc), 'sw.js CACHE_NAME must be versioned');

  const askSc = api.computeAuroraScore({ lat: 60.06, lon: 11.04, cloudNow: 2, sunAlt: 3, kp: 0.7, ovation: 5, hpiGw: 10 });
  const g1Zh = formatStormAlertDetail({
    scales: { active: true, currentScale: 0, maxForecastScale: 1, peakDate: '2026-11-26' },
    sc: askSc, lat: 60.06, en: false, fmtDateFn: () => '11月26日'
  });
  assert.ok(g1Zh && g1Zh.title.includes('11月26日') && g1Zh.title.includes('G1'), `Expected dated G1 watch title, got: ${g1Zh?.title}`);
  assert.ok(g1Zh.body.includes('Kp 5') && g1Zh.body.includes('北方'), `Expected Kp 5 + north impact note, got: ${g1Zh.body}`);
  assert.equal(g1Zh.linkUrl, 'https://www.spaceweather.gov/products/alerts-watches-and-warnings');

  const qSc = api.computeAuroraScore({ lat: -45.0312, lon: 168.6626, cloudNow: 10, sunAlt: -20, kp: 2.0, ovation: 10, hpiGw: 20 });
  const g3SouthEn = formatStormAlertDetail({
    scales: null, noaaAlert: { active: true, kind: 'geomag', gScale: 3, isWarning: false },
    sc: qSc, lat: -45.0312, en: true
  });
  assert.ok(g3SouthEn && g3SouthEn.title.includes('G3') && g3SouthEn.body.includes('southern') && !g3SouthEn.body.includes('northern'),
    `Southern Hemisphere G3 detail must point south: ${g3SouthEn?.body}`);

  assert.equal(formatStormAlertDetail({ scales: { active: false }, noaaAlert: { active: false } }), null);

  const vm = buildHeroViewModel({
    pos: { lat: 60.06, lon: 11.04 }, sc: askSc, kp: 0.7,
    act: { actionType: 'daylight', title: 't', lead: '今晚維持晴朗，極光偏弱' }, en: false
  });
  assert.ok(vm.aurSubHtml.includes('Kp 0.7') && vm.aurSubHtml.includes('需 '), `Ask Hero aurSubHtml must show Kp 0.7 + needed threshold: ${vm.aurSubHtml}`);
  assert.equal(vm.heroCue, '今晚維持晴朗，極光偏弱');
});

test('66. v61 System-Level Cross-Card Consistency (Quiet-Aurora Drive Gate, 24h<->3-Night Identity, Twilight Honesty & Safe Compass)', async () => {
  const { formatDarkCountdownSub, formatHourScrubDetail, resolveStormEvent } = await import('../src/copy-formatters.js');
  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');

  assert.ok(/aurora-radar-shell-v\d+/.test(swSrc), 'sw.js CACHE_NAME must be versioned');
  assert.ok(!htmlSrc.includes('<div class="od-day">今晚</div>'), 'Loading skeleton must not flash hardcoded Chinese weekday in EN');
  assert.ok(appSrc.includes('resolveStormEvent') && appSrc.includes('allCloudyNearby'), 'app.js must use shared resolveStormEvent and demote all-cloudy corridors');

  // Quiet aurora in Tromsø (auroraScore 15 < skyScore 28) -> grade is Low Activity, NOT Cloudy, and NEVER recommends DRIVE 70 km!
  const troQuiet = api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 72, sunAlt: -5.6, kp: 0.3, bz: 0.5, speed: 320, ovation: 6, hpiGw: 15 });
  assert.equal(api.tGrade(troQuiet.grade, 'zh'), '極光偏弱');
  assert.equal(api.tGrade(troQuiet.grade, 'en'), 'Low activity');
  const dirs = [
    { key: 'here', label: '原地', avg3h: 72, nowC: 72, isOcean: false },
    { key: 'S', label: '往南 Balsfjord', avg3h: 14, nowC: 15, roadKm: 70, temp: -6, maxWind3h: 3, maxPrecip3h: 0, isOcean: false }
  ];
  const actQuiet = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96, sc: troQuiet, dirResults: dirs, kp: 0.3,
    bestDark: { time: '00:00', clear: 59, score: 46 }, lang: 'zh'
  });
  assert.notEqual(actQuiet.actionType, 'drive', 'Must NEVER recommend driving 70 km when aurora is quiet (15/100)');
  assert.equal(actQuiet.auroraWorthDriving, false);

  // Active aurora in Tromsø with exact diff math (86% - 28% = 58%, never 57%)
  const troActive = api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 72, sunAlt: -18, kp: 4.0, bz: -6, speed: 500, ovation: 55, hpiGw: 65 });
  const actDrive = api.synthesizeTonightAction({ lat: 69.65, lon: 18.96, sc: troActive, dirResults: dirs, kp: 4.0, lang: 'zh' });
  assert.equal(actDrive.actionType, 'drive');
  assert.ok(actDrive.lead.includes('比原地高 58%'), `Drive lead diff must match 86% - 28% = 58%, got: ${actDrive.lead}`);

  // Descending twilight 49% dark -> 暮光轉暗中 / Darkening (never 09:15 天亮)
  const darkSubZh = formatDarkCountdownSub({ darkWin: { state: 'dark', darkEndHM: '09:15' }, moon: { up: false }, en: false, sunAltNow: -5.6, sunAltNext30: -8.0, darkScore: 49 });
  assert.ok(darkSubZh.includes('暮光轉暗中') && !darkSubZh.includes('天亮'), `Unexpected evening twilight sub: ${darkSubZh}`);

  // 1-decimal Trend Kp parity (3.67 -> 約 Kp 3.7, matching Tonight 3-Night Kp 3.7)
  const det = formatHourScrubDetail({ h: { clear: 78, score: 23, kpFc: 3.67, isDay: false, darkScore: 94 }, idx: 6, tStr: '19:00', tierWord: '普通', en: false });
  assert.ok(det.kpBadge.includes('約 Kp 3.7'), `Expected 1-decimal Kp 3.7 parity, got: ${det.kpBadge}`);

  assert.equal(resolveStormEvent({ scales: { active: false }, noaaAlert: { active: false } }), null);
});

test('67. v62 Urban Skyglow Hybrid (Additive Luminance, Azimuthal Dome, Zero Fake Bortle, Honest Astro Dark & Oslo Corridors)', async () => {
  const { formatLightPollutionNote, buildHeroViewModel } = await import('../src/copy-formatters.js');
  const { TERMS } = await import('../src/glossary.js');
  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');

  assert.ok(/aurora-radar-shell-v\d+/.test(swSrc), 'sw.js CACHE_NAME must be versioned');
  assert.ok(htmlSrc.includes('id="tsLightNote"'), 'index.html must mount #tsLightNote inside #trustSheet');
  assert.equal(TERMS.darkFull.zh, '天文暗空');
  assert.equal(TERMS.darkFull.en, 'Astro dark');

  // (a) Azimuthal dome asymmetry: Kolbotn (11km south of Oslo looking NORTH through Oslo) vs Maridalen (11km north of Oslo)
  const osloGeom = api.computeViewingGeometry({ lat: 59.91, lon: 10.75, kp: 5.0, mlt: 23, lang: 'zh' });
  const kolbotn = api.estimateUrbanSkyglow({ lat: 59.81, lon: 10.80, geom: osloGeom, auroraScore: 55, effMoonPct: 0, lang: 'zh' });
  const maridalen = api.estimateUrbanSkyglow({ lat: 60.01, lon: 10.77, geom: osloGeom, auroraScore: 55, effMoonPct: 0, lang: 'zh' });
  assert.equal(kolbotn.domeImpact, 'blocking-horizon', `South of Oslo must detect blocking-horizon dome, got ${kolbotn.domeImpact}`);
  assert.equal(maridalen.domeImpact, 'behind', `North of Oslo must detect city dome behind observer, got ${maridalen.domeImpact}`);
  assert.ok(kolbotn.effectiveL > maridalen.effectiveL * 2, `Looking through Oslo dome (${kolbotn.effectiveL}) must vastly exceed looking away (${maridalen.effectiveL})`);

  // (b) Additive luminance: full moon reduces marginal city extraMagLoss (zero multiplicative double-counting)
  const osloMoonless = api.estimateUrbanSkyglow({ lat: 59.9127, lon: 10.7461, geom: osloGeom, auroraScore: 55, effMoonPct: 0, lang: 'en' });
  const osloFullMoon = api.estimateUrbanSkyglow({ lat: 59.9127, lon: 10.7461, geom: osloGeom, auroraScore: 55, effMoonPct: 100, lang: 'en' });
  assert.equal(osloMoonless.level, 'strong');
  assert.ok(osloFullMoon.extraMagLoss < osloMoonless.extraMagLoss, `Additive luminance must yield smaller extraMagLoss under full moon (${osloFullMoon.extraMagLoss} < ${osloMoonless.extraMagLoss})`);

  // (c) Unmapped coordinates: strictly unknown (never claims dark sky / Bortle 2!)
  const unmapped = api.estimateUrbanSkyglow({ lat: 61.50, lon: 8.50, geom: osloGeom, auroraScore: 40, effMoonPct: 0, lang: 'zh' });
  assert.equal(unmapped.level, 'unknown');
  assert.equal(unmapped.knownDark, false);
  const unmappedNote = formatLightPollutionNote({ urbanGlare: unmapped, pos: { mode: 'manual' }, sc: {}, en: false });
  assert.ok(unmappedNote.text.includes('未扣除') && !/Bortle/i.test(unmappedNote.text));

  // (d) Hero viewing geometry fix: sub-auroral Oslo mid-elevation evening must say 北方低空, NEVER 朝頭頂
  const osloSc = api.computeAuroraScore({ lat: 59.9127, lon: 10.7461, cloudNow: 5, sunAlt: -20, kp: 4.0, bz: -4, speed: 440, ovation: 42, hpiGw: 48, mlt: 19 });
  const osloVmZh = buildHeroViewModel({ pos: { lat: 59.9127, lon: 10.7461 }, sc: osloSc, kp: 4.0, mltNow: 19, act: { actionType: 'go', title: 'go' }, en: false });
  assert.ok(!osloVmZh.heroCue.includes('頭頂') && osloVmZh.heroCue.includes('北方低空'), `Sub-auroral Oslo mid-elevation must point to northern low horizon, not overhead: "${osloVmZh.heroCue}"`);

  // (e) Oslo curated northern dark-sky corridors present
  const osloCorridor = api.EXTENDED_CORRIDORS.find(c => Math.abs(c.match[0] - 59.91) < 0.1 && Math.abs(c.match[1] - 10.75) < 0.1);
  assert.ok(osloCorridor && osloCorridor.pts.some(p => p.label.includes('Maridalen')), 'Oslo must have curated northern dark-sky corridors');
});

test('68. v63 Compass × Azimuthal Light-Dome Integration (<=12% Tie-Breaker, Second-City Ambush Guard, Clear-Night Metro Escape & SSoT)', () => {
  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.ok(/aurora-radar-shell-v\d+/.test(swSrc), 'sw.js CACHE_NAME must be versioned');
  assert.ok(appSrc.includes('st.compassOpts = compassOpts') && appSrc.includes('compassOpts') && appSrc.includes('glareEscapeKey'),
    'app.js must share one compassOpts across synthesizeTonightAction, vActionBtn, renderWaveCard, and renderCompassPanel');

  // (a) Second-city ambush: Edinburgh -> West 60 km hits Glasgow light dome!
  const ediGeom = api.computeViewingGeometry({ lat: 55.9533, lon: -3.1883, kp: 5.0, mlt: 23, lang: 'zh' });
  const ediGlare = api.estimateUrbanSkyglow({ lat: 55.9533, lon: -3.1883, geom: ediGeom, auroraScore: 55, effMoonPct: 0, lang: 'zh' });
  const glasgowHit = api.evaluateCorridorSkyglow({
    dir: { key: 'W', label: '往西 60km', lat: 55.87, lon: -4.15, avg3h: 20, isGeneric: true },
    originGlare: ediGlare, geom: ediGeom, auroraScore: 55, effMoonPct: 0, lang: 'zh'
  });
  assert.equal(glasgowHit.status, 'other-city', `Edinburgh->West hitting Glasgow must trigger other-city warning, got ${JSON.stringify(glasgowHit)}`);
  assert.equal(glasgowHit.isWarning, true);
  assert.ok(glasgowHit.tagText.includes('格拉斯哥'), `Expected Glasgow warning tag, got "${glasgowHit.tagText}"`);

  // (b) Oslo cloudy <= 12% cloud-margin tie-breaker vs > 12% clouds-always-win
  const osloGeom = api.computeViewingGeometry({ lat: 59.9127, lon: 10.7461, kp: 4.5, mlt: 21, lang: 'zh' });
  const osloGlare = api.estimateUrbanSkyglow({ lat: 59.9127, lon: 10.7461, geom: osloGeom, auroraScore: 55, effMoonPct: 0, lang: 'zh' });
  const optsCloudy = { originGlare: osloGlare, geom: osloGeom, auroraWorthViewing: true, isTooBright: false, outOfZone: false, auroraScore: 55, effMoonPct: 0 };

  const tieDirs = [
    { key: 'here', label: '原地', avg3h: 82, nowC: 85, isOcean: false },
    { key: 'S', label: '往南 Kolbotn', lat: 59.81, lon: 10.80, roadKm: 16, avg3h: 20, nowC: 20, temp: -2, maxWind3h: 3, maxPrecip3h: 0, isOcean: false },
    { key: 'N', label: '往北 Maridalen', lat: 60.01, lon: 10.77, roadKm: 12, avg3h: 28, nowC: 28, temp: -2, maxWind3h: 3, maxPrecip3h: 0, isOcean: false }
  ];
  const tieSum = api.summarizeCompass(tieDirs, 'zh', optsCloudy);
  assert.equal(tieSum.bestKey, 'N', `Within 8% cloud margin (<=12%), Maridalen (behind dome) must beat Kolbotn (blocking dome), got ${tieSum.bestKey}`);
  assert.equal(tieSum.glareByKey.N.status, 'behind');
  assert.equal(tieSum.glareByKey.S.status, 'blocking');

  // Verify synthesizeTonightAction receives identical bestKey via compassOpts (Single Source of Truth)
  const osloCloudySc = api.computeAuroraScore({ lat: 59.9127, lon: 10.7461, cloudNow: 82, sunAlt: -20, kp: 4.5, bz: -5, speed: 480, ovation: 48, hpiGw: 55, mlt: 21 });
  const actTie = api.synthesizeTonightAction({
    lat: 59.9127, lon: 10.7461, sc: osloCloudySc, dirResults: tieDirs, kp: 4.5, mlt: 21, compassOpts: optsCloudy, lang: 'zh'
  });
  assert.equal(actTie.actionType, 'drive');
  assert.ok(actTie.lead.includes('Maridalen'), `synthesizeTonightAction must share the exact same tie-broken winner (Maridalen), got "${actTie.lead}"`);

  // Beyond 12% cloud margin (17% difference): clouds ALWAYS win, with honest glare warning
  const wideDirs = [
    { key: 'here', label: '原地', avg3h: 82, nowC: 85, isOcean: false },
    { key: 'S', label: '往南 Kolbotn', lat: 59.81, lon: 10.80, roadKm: 16, avg3h: 15, nowC: 15, temp: -2, maxWind3h: 3, maxPrecip3h: 0, isOcean: false },
    { key: 'N', label: '往北 Maridalen', lat: 60.01, lon: 10.77, roadKm: 12, avg3h: 32, nowC: 32, temp: -2, maxWind3h: 3, maxPrecip3h: 0, isOcean: false }
  ];
  const wideSum = api.summarizeCompass(wideDirs, 'zh', optsCloudy);
  assert.equal(wideSum.bestKey, 'S', `Beyond 12% cloud margin, clearer sky must still win (clouds > glare), got ${wideSum.bestKey}`);
  assert.ok(wideSum.text.includes('光害'), `Winner facing city glare must include honest glare note, got "${wideSum.text}"`);

  // (c) Clear-night Oslo: NEVER mutates bestKey away from 'here'; activates glareEscapeKey only when auroraWorthViewing=true
  const clearDirs = [
    { key: 'here', label: '原地', avg3h: 5, nowC: 5, isOcean: false },
    { key: 'N', label: '往北 Maridalen', lat: 60.01, lon: 10.77, roadKm: 12, avg3h: 5, nowC: 5, temp: -2, maxWind3h: 2, maxPrecip3h: 0, isOcean: false },
    { key: 'NE', label: '往東北 Nittedal', lat: 60.06, lon: 10.87, roadKm: 22, avg3h: 5, nowC: 5, temp: -2, maxWind3h: 2, maxPrecip3h: 0, isOcean: false }
  ];
  const clearActive = api.summarizeCompass(clearDirs, 'zh', optsCloudy);
  assert.equal(clearActive.bestKey, 'here', 'Clear night must NEVER mutate bestKey away from here');
  assert.equal(clearActive.glareEscapeActive, true);
  assert.equal(clearActive.glareEscapeKey, 'N', `Clear active Oslo night should suggest Maridalen (12km) as calm glareEscapeKey, got ${clearActive.glareEscapeKey}`);
  assert.ok(clearActive.text.includes('Maridalen') && clearActive.text.includes('市區光害'));

  const clearQuiet = api.summarizeCompass(clearDirs, 'zh', { ...optsCloudy, auroraWorthViewing: false });
  assert.equal(clearQuiet.bestKey, 'here');
  assert.equal(clearQuiet.glareEscapeActive, false);
  assert.equal(clearQuiet.glareEscapeKey, null, 'Quiet aurora night must stay calm with no glareEscapeKey');
});

test('69. v64 All-4-Auditors Sign-Off (Nightside Storm Parity, Clear-Now/Storm-Later, Svalbard Guard, Suburb GPS, Beginner Clarity & Physics Edge Cases)', async () => {
  const { formatStormAlertDetail, buildHeroViewModel, formatLightPollutionNote, formatOutlookRowStats } = await import('../src/copy-formatters.js');
  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
  const swVer69 = Number((swSrc.match(/aurora-radar-shell-v(\d+)/) || [])[1] || 0);
  assert.ok(swVer69 >= 64, `sw.js CACHE_NAME must be >= v64, got v${swVer69}`);
  assert.ok(cssSrc.includes('.dir-note { display: block;') && cssSrc.includes('.dir-tip { display: block;'), '.dir-note and .dir-tip must be block-level to prevent glued tags');

  // (a) Oslo G1 Watch: noon vs evening produces identical stable nightside Kp baseline (never flips to 5.3 / too weak!)
  const osloNoonSc = api.computeAuroraScore({ lat: 59.9127, lon: 10.7461, cloudNow: 10, sunAlt: 8, kp: 1.5, mlt: 13 });
  const osloNightSc = api.computeAuroraScore({ lat: 59.9127, lon: 10.7461, cloudNow: 10, sunAlt: -20, kp: 1.5, mlt: 22 });
  const g1Scales = { active: true, currentScale: 0, maxForecastScale: 1, peakDate: '2026-11-26' };
  const stormNoon = formatStormAlertDetail({ scales: g1Scales, sc: osloNoonSc, lat: 59.9127, lon: 10.7461, en: false });
  const stormNight = formatStormAlertDetail({ scales: g1Scales, sc: osloNightSc, lat: 59.9127, lon: 10.7461, en: false });
  assert.equal(stormNoon.body, stormNight.body, 'Daytime and nighttime G1 Watch explanation must agree 100%');
  assert.ok(!stormNoon.body.includes('通常仍不足') && stormNoon.body.includes('北方低空'), `Oslo G1 watch must describe northern low-horizon chance, got "${stormNoon.body}"`);

  // (b) Clear & Quiet NOW + Storm Later Tonight: NEVER emits sleep / "Low chance tonight"
  const clearQuietNow = api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 8, sunAlt: -20, kp: 0.3, bz: 1, speed: 320, ovation: 5, hpiGw: 10 });
  const actWait = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96, sc: clearQuietNow,
    bestDark: { time: '01:00', clear: 85, score: 65 },
    nights3: [{ dayLabel: '今晚', bestNightScore: 65, tone: 'good' }, { dayLabel: '明晚', bestNightScore: 32, tone: 'warn' }],
    kp: 0.3, lang: 'zh'
  });
  assert.equal(actWait.actionType, 'wait', `Clear quiet now with 65-pt peak later tonight must be wait, got ${actWait.actionType}`);
  assert.ok(actWait.title.includes('01:00'), `Title must point to tonight's peak time 01:00, got "${actWait.title}"`);
  const vmSleepGuard = buildHeroViewModel({
    pos: { lat: 69.65, lon: 18.96 }, sc: clearQuietNow, kp: 0.3,
    act: { actionType: 'sleep' },
    localizedNights3: [{ dayLabel: '今晚', bestNightScore: 65, tone: 'good' }, { dayLabel: '明晚', bestNightScore: 32, tone: 'warn' }],
    en: false
  });
  assert.ok(!vmSleepGuard.heroCue.includes('明晚'), `Hero must NEVER recommend weaker 明晚 when Tonight is 65, got "${vmSleepGuard.heroCue}"`);

  // (c) Svalbard roadless Arctic polar-bear guard: NEVER says 開車 or drive
  assert.equal(api.isRoadlessArctic(78.2232, 15.6267), true);
  const svActive = api.computeAuroraScore({ lat: 78.2232, lon: 15.6267, cloudNow: 85, sunAlt: -20, kp: 3.5, bz: -5, speed: 480, ovation: 50, hpiGw: 55 });
  const svDirs = [
    { key: 'here', label: '原地', avg3h: 85, nowC: 85, isOcean: false },
    { key: 'N', label: '往北 60 km', lat: 78.76, lon: 15.63, avg3h: 10, nowC: 10, temp: -12, maxWind3h: 4, maxPrecip3h: 0, isOcean: false, isGeneric: true }
  ];
  const svActZh = api.synthesizeTonightAction({ lat: 78.2232, lon: 15.6267, sc: svActive, dirResults: svDirs, kp: 3.5, lang: 'zh' });
  const svActEn = api.synthesizeTonightAction({ lat: 78.2232, lon: 15.6267, sc: svActive, dirResults: svDirs, kp: 3.5, lang: 'en' });
  assert.ok(!svActZh.title.includes('開車') && svActZh.lead.includes('北極熊'), `Svalbard must warn about roadless polar-bear zone, got "${svActZh.title} / ${svActZh.lead}"`);
  assert.ok(!/\bdrive\b/i.test(svActEn.title) && svActEn.lead.includes('Svalbard'), `Svalbard EN must not tell users to drive, got "${svActEn.title}"`);

  // (d) Suburb GPS self-skip & honest bearing relabeling + Hobart duplicate cardinal fix
  const atMaridalen = api.computeCompassPoints(60.005, 10.768);
  assert.ok(!atMaridalen.slice(1).some(p => p.label.includes('Maridalen')), 'Standing at Maridalen must skip 0 km Maridalen');
  const atAsk = api.computeCompassPoints(60.064, 11.036);
  const marFromAsk = atAsk.find(p => p.label.includes('Maridalen'));
  assert.ok(marFromAsk && !marFromAsk.label.startsWith('往北'), `From Ask, Maridalen is WSW (not North), got "${marFromAsk?.label}"`);
  assert.equal(api.tDirLabel('往南 South Arm', 'en'), 'S · South Arm', 'Hobart South Arm must not duplicate South');

  // (e) Knife-edge peakL cliff eliminated + full-moon additive dilution + coastal ocean guard
  const hobart500m = api.estimateUrbanSkyglow({ lat: -42.8866, lon: 147.3272, auroraScore: 50, effMoonPct: 0, lang: 'zh' });
  assert.equal(hobart500m.level, 'strong', 'Hobart 500m from center must stay strong (no peakL=10 cliff)');
  const reyk500m = api.estimateUrbanSkyglow({ lat: 64.1510, lon: -21.9426, auroraScore: 50, effMoonPct: 0, lang: 'zh' });
  assert.equal(reyk500m.level, 'strong', 'Reykjavik 500m from center must stay strong');
  const bergenFullMoon = api.estimateUrbanSkyglow({ lat: 60.3913, lon: 5.3221, auroraScore: 45, effMoonPct: 100, lang: 'zh' });
  assert.equal(bergenFullMoon.level, 'moderate', 'Bright full moon must dilute moderate-peak city glare via effectiveMagLoss');

  const melbGlare = api.estimateUrbanSkyglow({ lat: -37.8136, lon: 144.9631, auroraScore: 50, effMoonPct: 0, lang: 'zh' });
  const melbClear = api.summarizeCompass([
    { key: 'here', label: '原地', avg3h: 5, nowC: 5, isOcean: false },
    { key: 'S', label: '往南 60 km', lat: -38.35, lon: 144.96, avg3h: 5, nowC: 5, isOcean: true, isGeneric: true },
    { key: 'N', label: '往北 60 km', lat: -37.27, lon: 144.96, avg3h: 5, nowC: 5, isOcean: false, isGeneric: true }
  ], 'zh', { originGlare: melbGlare, auroraWorthViewing: true, isTooBright: false, outOfZone: false, auroraScore: 50, effMoonPct: 0 });
  assert.ok(!melbClear.text.includes('移往南側'), `Melbourne with Open Sea south must NOT tell users to move south into ocean: "${melbClear.text}"`);

  // (f) Beginner clarity: 18-39 Fair tier shows direction + Night Mode tip, zero 光穹, zero 北方側, McMurdo XOR, 極光強時晴空
  const fairSc = api.computeAuroraScore({ lat: 59.9127, lon: 10.7461, cloudNow: 10, sunAlt: -20, kp: 3.0, bz: -2, speed: 400, ovation: 20, hpiGw: 25, mlt: 23 });
  assert.ok(fairSc.total >= 18 && fairSc.total < 40, `Expected Fair tier 18-39, got ${fairSc.total}`);
  const fairVmZh = buildHeroViewModel({ pos: { lat: 59.9127, lon: 10.7461 }, sc: fairSc, kp: 3.0, mltNow: 23, act: { actionType: 'wait', title: '天空偏晴' }, en: false });
  assert.ok(fairVmZh.heroCue.includes('北方') && fairVmZh.showDualTrack && fairVmZh.camText.includes('長曝'), `18-39 Fair tier must display direction + Night Mode tip, got cue="${fairVmZh.heroCue}" cam="${fairVmZh.camText}"`);

  const mcmurdoVmEn = buildHeroViewModel({
    pos: { lat: -77.85, lon: 166.67 },
    sc: { total: 72, auroraScore: 80, skyScore: 95, darkScore: 100, magLat: 79, effKp: 2.0 },
    kp: 2.0, mltNow: 0, act: { actionType: 'go', title: 'go' }, en: true
  });
  assert.ok(mcmurdoVmEn.heroCue.includes('north') && !mcmurdoVmEn.heroCue.includes('south'), `McMurdo polar-cap overhead-eq must look north, got "${mcmurdoVmEn.heroCue}"`);

  const mmRow = formatOutlookRowStats({ n: { peakCloudMismatch: true, kpPeakClear: 12, bestClear: 90, maxKp: 5.0, kpAvailable: true }, idx: 1, en: false });
  assert.equal(mmRow.clearTxt, '極光強時晴空 12%');
  const osloNote = formatLightPollutionNote({ urbanGlare: api.estimateUrbanSkyglow({ lat: 59.9127, lon: 10.7461, auroraScore: 45, effMoonPct: 0, lang: 'zh' }), pos: { mode: 'manual' }, sc: {}, en: false });
  assert.ok(!/光穹|北方側|南方側/.test(osloNote.text), `Beginner copy must not contain 光穹 or 北方側: "${osloNote.text}"`);
});

test('70. v65 System-Level Tab 3 IA (觀測地圖), Copernicus GLO-30 Ridge Lower Bounds & Daily Instrument Verification Scorecard', async () => {
  const { TERMS } = await import('../src/glossary.js');
  const { HORIZON_LOWER_BOUNDS } = await import('../src/horizon-data.js');
  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const verifRaw = fs.readFileSync(path.join(__dirname, '..', 'verification', 'latest.json'), 'utf8');
  const verif = JSON.parse(verifRaw);

  // (a) sw.js v65+ + horizon-data.js in SHELL_ASSETS + Network-First for /verification/
  const swVer70 = Number((swSrc.match(/aurora-radar-shell-v(\d+)/) || [])[1] || 0);
  assert.ok(swVer70 >= 65, `sw.js CACHE_NAME must be >= v65, got v${swVer70}`);
  assert.ok(swSrc.includes('./src/horizon-data.js'), 'sw.js SHELL_ASSETS must include ./src/horizon-data.js');
  assert.ok(swSrc.includes("url.pathname.includes('/verification/')"), 'sw.js must serve /verification/ Network-First');

  // (b) Tab 3 system-level IA permanently unified as 觀測地圖 / Sky & maps with Folded Map SVG & scientifically honest forecast titles
  assert.equal(TERMS.nav.liveMap.zh, '觀測地圖');
  assert.equal(TERMS.nav.liveMap.en, 'Sky & maps');
  assert.equal(TERMS.nav.cloudMap.zh, '觀測地圖');
  assert.equal(TERMS.nav.cloudMap.en, 'Sky & maps');
  assert.ok(htmlSrc.includes('polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21 3 6"'), 'Tab 3 bottom nav must use Folded Map SVG');
  assert.ok(htmlSrc.includes('id="tsVerifCard"'), 'Trust Sheet must mount #tsVerifCard');
  assert.ok(htmlSrc.includes('動態雲量預報（Windy）') && htmlSrc.includes('北半球極光範圍預報（NOAA）'), 'Tab 3 card titles must honestly label Windy cloud & NOAA aurora forecasts');
  const trustSrc70 = fs.readFileSync(path.join(__dirname, '..', 'src', 'trust-sheet.js'), 'utf8');
  assert.ok(trustSrc70.includes('loadVerificationScorecard') && trustSrc70.includes('7 * 86400000'), 'trust-sheet.js must lazily load verification scorecard with 7-day staleness guard');

  // (c) Copernicus GLO-30 fixed-corridor horizon table: 112 curated spots, strict <=1.5 km non-interpolated lookup, advisory-only
  const keys = Object.keys(HORIZON_LOWER_BOUNDS);
  assert.ok(keys.length >= 100, `Expected >=100 curated Copernicus GLO-30 spots, got ${keys.length}`);
  const banff = api.lookupCorridorHorizon({ lat: 51.2485, lon: -115.4979, azimuthDeg: 0 });
  assert.equal(banff.matched, true, 'Banff Lake Minnewanka must match curated GLO-30 entry');
  assert.ok(banff.minDeg >= 6 && banff.blocksLow === true, `Banff Minnewanka northward ridge must report >=6° lower bound, got ${JSON.stringify(banff)}`);
  const yk = api.lookupCorridorHorizon({ lat: 62.4540, lon: -114.3718, azimuthDeg: 0 });
  assert.equal(yk.matched, true, 'Yellowknife must match curated GLO-30 entry');
  assert.equal(yk.minDeg, 0, `Flat Yellowknife shield must report 0° horizon, got ${yk.minDeg}`);
  assert.equal(yk.blocksLow, false);
  const unmapped = api.lookupCorridorHorizon({ lat: 61.5000, lon: 8.5000, azimuthDeg: 0 });
  assert.equal(unmapped.matched, false, 'Unmapped mountain coordinate >1.5 km from curated points must NEVER interpolate');
  assert.equal(unmapped.blocksLow, false);

  // (d) Daily independent verification scorecard schema, resilience & small-sample honesty guard
  const verifScriptSrc = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'generate-verification-scorecard.mjs'), 'utf8');
  assert.ok(verifScriptSrc.includes('ohwhatif/nordic-aurora-radar') && !verifScriptSrc.includes('peteryuX'), 'Verification script UA must reference ohwhatif/nordic-aurora-radar');
  assert.ok(verifScriptSrc.includes('hours=36') && verifScriptSrc.includes('selectOpenMeteoModels') && verifScriptSrc.includes('fetchIemHistoricalMetarBatch'), 'Verification script must use batched 36h METAR, production dual-model NWP, and batched IEM fallback');
  assert.ok(Number.isFinite(Date.parse(verif.generatedAt)), `verification/latest.json generatedAt must be valid ISO date, got ${verif.generatedAt}`);
  assert.ok(!verifRaw.includes('NaN') && !verifRaw.includes('機場'), 'verification/latest.json must never contain NaN or cryptic 機場');
  assert.ok(verif.cloudAudit && verif.cloudAudit.samples >= 5, `Expected >=5 rolling 30d METAR cloud samples, got ${verif.cloudAudit?.samples}`);
  assert.ok(Number.isInteger(verif.cloudAudit.airportsCheckedNow) && verif.cloudAudit.airportsCheckedNow >= 1, `Expected valid airportsCheckedNow >=1, got ${verif.cloudAudit?.airportsCheckedNow}`);
  assert.ok(Array.isArray(verif.cloudAudit.byStation) && verif.cloudAudit.byStation.length >= 5, `Expected >=5 stations in cloudAudit.byStation, got ${verif.cloudAudit?.byStation?.length}`);
  assert.ok(verif.geomagAudit && verif.geomagAudit.gfzHp30Bins30d >= 1000, `Expected 30-day GFZ Hp30 bins >=1000, got ${verif.geomagAudit?.gfzHp30Bins30d}`);
  if (verif.geomagAudit.smallSampleGuard) {
    assert.equal(verif.geomagAudit.l1RocAuc, null, 'Small-sample guard (<5 active events) must suppress l1RocAuc to null');
  }
});

test('71. v66 Mainstream Complete & 6-Stage Real Human Driving/Chasing Journey Simulation (No Whiplash, Offline Fjord Survival, Spot SEO Live, Share Card, Trip Compare, USGS Mag)', async () => {
  // (a) Real ES module import of spot-live.js (catches broken exports immediately!) + zero regression on live bugs
  const spotLiveMod = await import('../src/spot-live.js');
  assert.equal(typeof spotLiveMod.hydrateSpotLive, 'function', 'src/spot-live.js must cleanly import & export hydrateSpotLive');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(!/\beffectiveCloud\s*\(/.test(appSrc), 'app.js must call computeEffectiveCloud, never undefined effectiveCloud');
  assert.ok(!appSrc.includes("$('localClk')"), 'app.js shareForecastCard must read $("clk"), never nonexistent $("localClk")');
  assert.ok(!/\bzp\.hour\b/.test(appSrc), 'app.js compareTripCities must read zp.hourStr, never undefined zp.hour');
  const swVer71 = Number((swSrc.match(/aurora-radar-shell-v(\d+)/) || [])[1] || 0);
  assert.ok(swVer71 >= 66, `sw.js must be >= aurora-radar-shell-v66, got v${swVer71}`);
  assert.ok(htmlSrc.includes('https://geomag.usgs.gov'), 'index.html CSP connect-src must whitelist https://geomag.usgs.gov');
  assert.ok(htmlSrc.includes('id="windyLayerChips"') && htmlSrc.includes('data-overlay="lclouds"') && htmlSrc.includes('data-overlay="satellite"'), 'Tab 3 must expose 3-pill Windy layer switcher');
  assert.ok(htmlSrc.includes('id="searchResults"'), 'Location picker must mount #searchResults candidate container');

  // (b) Share PNG Card auto-computes isBest highlight & preserves local clock
  const { buildShareCardPayload } = await import('../src/share-card.js');
  const cardPayload = buildShareCardPayload({
    pos: { name: '挪威 · Tromsø', nameEn: 'Norway · Tromsø' },
    posName: '挪威 · Tromsø',
    sc: { total: 74, grade: 'prime', isTooBright: false },
    localTimeStr: '23:15',
    nights3: [
      { dayLabel: '今晚', bestNightScore: 52, bestClearPct: 60, tone: 'good' },
      { dayLabel: '明晚', bestNightScore: 78, bestClearPct: 88, tone: 'good' },
      { dayLabel: '後天', bestNightScore: 30, bestClearPct: 40, tone: 'warn' }
    ],
    lang: 'zh'
  });
  assert.equal(cardPayload.localTimeStr, '23:15');
  assert.equal(cardPayload.outlook[0].isBest, false);
  assert.equal(cardPayload.outlook[1].isBest, true, 'Share PNG card must auto-highlight highest-scoring night >=18 as isBest');
  assert.equal(cardPayload.outlook[2].isBest, false);

  // (c) Real Human Chase Journey Stage 1 & 2: Mid-Drive Anti-Whiplash (NWP noise shorter-road + prevBestKey hysteresis)
  const hotelDirsStage1 = [
    { key: 'here', label: '原地', avg3h: 82, nowC: 85, isOcean: false },
    { key: 'W', label: '往西 Sommarøy', lat: 69.63, lon: 18.01, roadKm: 58, avg3h: 24, nowC: 25, temp: -4, maxWind3h: 4, maxPrecip3h: 0, isOcean: false },
    { key: 'SE', label: '往東南 Skibotn', lat: 69.39, lon: 20.27, roadKm: 118, avg3h: 21, nowC: 20, temp: -12, maxWind3h: 3, maxPrecip3h: 0, isOcean: false }
  ];
  const stage1NoPrev = api.summarizeCompass(hotelDirsStage1, 'zh');
  assert.equal(stage1NoPrev.bestKey, 'W', `Within 3% NWP noise (21% vs 24%), shorter drive Sommarøy (58km) must beat Skibotn (118km), got ${stage1NoPrev.bestKey}`);

  // Stage 2: Driver is ALREADY committed to Skibotn (prevBestKey: 'SE'), NWP jitters 5% (Skibotn 26% vs Sommarøy 21%)
  const midDriveJitter = [
    { key: 'here', label: '原地', avg3h: 80, nowC: 80, isOcean: false },
    { key: 'W', label: '往西 Sommarøy', lat: 69.63, lon: 18.01, roadKm: 58, avg3h: 21, nowC: 22, temp: -4, maxWind3h: 4, maxPrecip3h: 0, isOcean: false },
    { key: 'SE', label: '往東南 Skibotn', lat: 69.39, lon: 20.27, roadKm: 118, avg3h: 26, nowC: 24, temp: -12, maxWind3h: 3, maxPrecip3h: 0, isOcean: false }
  ];
  const stage2Hold = api.summarizeCompass(midDriveJitter, 'zh', { prevBestKey: 'SE' });
  assert.equal(stage2Hold.bestKey, 'SE', `Mid-drive hysteresis must hold committed Skibotn (26% <= 35%, 5% margin <= 10%) instead of causing a winter U-turn, got ${stage2Hold.bestKey}`);

  // Stage 3: Genuine Reversal! Skibotn collapses to 82% cloud while Sommarøy opens to 15% cloud -> MUST switch cleanly
  const stage3Collapse = [
    { key: 'here', label: '原地', avg3h: 78, nowC: 80, isOcean: false },
    { key: 'W', label: '往西 Sommarøy', lat: 69.63, lon: 18.01, roadKm: 58, avg3h: 15, nowC: 18, temp: -4, maxWind3h: 4, maxPrecip3h: 0, isOcean: false },
    { key: 'SE', label: '往東南 Skibotn', lat: 69.39, lon: 20.27, roadKm: 118, avg3h: 82, nowC: 40, temp: -12, maxWind3h: 3, maxPrecip3h: 0, isOcean: false }
  ];
  const stage3Switch = api.summarizeCompass(stage3Collapse, 'zh', { prevBestKey: 'SE' });
  assert.equal(stage3Switch.bestKey, 'W', `When committed Skibotn genuinely clouds over (82%), compass must switch to clear Sommarøy, got ${stage3Switch.bestKey}`);

  // Stage 3b: Origin/Current position unexpectedly clears (20% cloud) -> stop driving immediately!
  const stage3bOriginClears = [
    { key: 'here', label: '原地', avg3h: 20, nowC: 18, isOcean: false },
    { key: 'SE', label: '往東南 Skibotn', lat: 69.39, lon: 20.27, roadKm: 118, avg3h: 15, nowC: 15, temp: -12, maxWind3h: 3, maxPrecip3h: 0, isOcean: false }
  ];
  const stage3bStay = api.summarizeCompass(stage3bOriginClears, 'zh', { prevBestKey: 'SE' });
  assert.equal(stage3bStay.bestKey, 'here', 'When current sky clears to 80%, must immediately advise staying local instead of driving');

  // (d) Stage 4: Fjord Dead-Zone Offline Survival (42 km from hotel, 2 hours later)
  const storage = await import('../src/storage.js');
  const mem = new Map();
  const mockStore = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k)
  };
  const hotelMs = Date.UTC(2026, 10, 26, 19, 0, 0); // 20:00 CET
  const hereHrsHotel = [
    { time: '20:00', dtMs: hotelMs + 1800000, block: 85, clear: 15, temp: -3, windMs: 3, precip: 0, isDay: false },
    { time: '21:00', dtMs: hotelMs + 5400000, block: 55, clear: 45, temp: -4, windMs: 3, precip: 0, isDay: false },
    { time: '22:00', dtMs: hotelMs + 9000000, block: 10, clear: 90, temp: -5, windMs: 2, precip: 0, isDay: false },
    { time: '23:00', dtMs: hotelMs + 12600000, block: 12, clear: 88, temp: -6, windMs: 2, precip: 0, isDay: false }
  ];
  storage.writeSwrCacheEntry({ lat: 69.6492, lon: 18.9553 }, {
    ts: hotelMs, lang: 'zh', posName: '挪威 · Tromsø',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo',
    kp: 4.0, bz: -5.0, speed: 480, sunAltNow: -20, mlt: 21.5,
    score: { total: 14, skyScore: 15, auroraScore: 65, darkScore: 100, grade: 'low', isTooBright: false },
    hereHrs: hereHrsHotel, dirResults: [], nights3: [], kpForecast: []
  }, mockStore);
  const fjordPos = { lat: 69.35, lon: 19.65, tz: 'Europe/Oslo' }; // ~43 km SE of Tromsø
  const fjordMs = hotelMs + 2 * 3600000; // 22:00 CET (2 hours later)
  assert.equal(storage.findMatchingOfflineCache(fjordPos, fjordMs, mockStore), null, 'Default 20km SWR pre-paint must stay strict');
  const fbHit = storage.findMatchingOfflineCache(fjordPos, fjordMs, mockStore, { maxFallbackKm: 150 });
  assert.ok(fbHit && fbHit._fallbackDistKm >= 35 && fbHit._fallbackDistKm <= 55, `150km offline fjord fallback must recover Tromsø cache (~43km), got ${JSON.stringify(fbHit?._fallbackDistKm)}`);
  const hyd = storage.hydrateOfflineState(fbHit, fjordPos, fjordMs);
  assert.equal(hyd.renderState.hereHrs[0].time, '22:00', `Offline hydration at 22:00 must advance hour pointer from 20:00 to 22:00, got ${hyd.renderState.hereHrs[0].time}`);
  assert.ok(hyd.renderState.sc.skyScore >= 85 && hyd.renderState.sc.total > 40, `Offline hydration at 22:00 must advance hero score to clear 22:00 forecast, got ${JSON.stringify(hyd.renderState.sc)}`);

  // (e) Stage 5: Radiation/Ice-Fog Detection + Silent USGS North America Ground Magnetometer (0.8m lag)
  const metFogPayload = {
    properties: {
      timeseries: [{
        time: new Date(hotelMs).toISOString().replace('.000Z', 'Z'),
        data: {
          instant: { details: { air_temperature: -14.0, dew_point_temperature: -14.7, wind_speed: 1.4, cloud_area_fraction: 5, cloud_area_fraction_low: 5, cloud_area_fraction_medium: 0, cloud_area_fraction_high: 0, fog_area_fraction: 0 } },
          next_1_hours: { details: { precipitation_amount: 0 } }
        }
      }]
    }
  };
  const fogHrs = api.parseMetNorwayHourly12(metFogPayload, 69.39, 20.27, 'Europe/Oslo', new Date(hotelMs - 60000), 1);
  assert.equal(fogHrs[0].iceFogRisk, true, 'Calm -14°C air with 0.7°C dew-point spread must flag iceFogRisk');

  const cmoSt = api.findNearestUsgsMagStation(64.8378, -147.7164);
  assert.ok(cmoSt && cmoSt.code === 'CMO' && cmoSt.distKm < 20, `Fairbanks must match USGS CMO <20 km, got ${JSON.stringify(cmoSt)}`);
  assert.equal(api.findNearestUsgsMagStation(-45.0312, 168.6626), null, 'Queenstown NZ must NOT match USGS North America stations');
  const usgsTimes = Array.from({ length: 60 }, (_, i) => new Date(hotelMs - (59 - i) * 60000).toISOString());
  const usgsVals = Array.from({ length: 60 }, (_, i) => (i >= 58 ? null : (i < 42 ? 12750 : 12750 - (i - 41) * 14)));
  const usgsRes = api.parseUsgsMagnetometerJson({ times: usgsTimes, values: [{ id: 'H', values: usgsVals }] }, cmoSt, hotelMs);
  assert.ok(usgsRes && usgsRes.source === 'USGS' && usgsRes.code === 'CMO' && usgsRes.active === true && usgsRes.bayDropNt >= 180 && usgsRes.groundSubstormJumpNt >= 25,
    `USGS CMO -220 nT substorm bay (with trailing nulls) must trigger active ground substorm, got ${JSON.stringify(usgsRes)}`);

  // Trust Sheet stat grid honesty: USGS shown in Fairbanks, absent in Queenstown
  const { renderTrustStatGrid } = await import('../src/i18n.js');
  const fakeGrid = { innerHTML: '' };
  renderTrustStatGrid((id) => (id === 'tsStatGrid' ? fakeGrid : null), { lat: 64.8378, lon: -147.7164 }, false);
  assert.ok(fakeGrid.innerHTML.includes('USGS') && fakeGrid.innerHTML.includes('CMO'), 'Fairbanks Trust Sheet must display USGS CMO');
  renderTrustStatGrid((id) => (id === 'tsStatGrid' ? fakeGrid : null), { lat: -45.0312, lon: 168.6626 }, false);
  assert.ok(!fakeGrid.innerHTML.includes('USGS') && !fakeGrid.innerHTML.includes('FMI'), 'Queenstown Trust Sheet must stay free of northern ground mag claims');
});

test('72. v67 Public Live Verification Page, In-App Field Feedback Loop & Copernicus DEM Enriched SEO Pages', async () => {
  const verifMod = await import('../src/verification-page.js');
  assert.equal(typeof verifMod.hydrateVerificationPage, 'function', 'src/verification-page.js must cleanly import & export hydrateVerificationPage');

  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const verifHtml = fs.readFileSync(path.join(__dirname, '..', 'verification', 'index.html'), 'utf8');
  const sitemapXml = fs.readFileSync(path.join(__dirname, '..', 'sitemap.xml'), 'utf8');
  const banffHtml = fs.readFileSync(path.join(__dirname, '..', 'spots', 'banff', 'index.html'), 'utf8');

  const swVer72 = Number((swSrc.match(/aurora-radar-shell-v(\d+)/) || [])[1] || 0);
  assert.ok(swVer72 >= 67, `sw.js CACHE_NAME must be >= aurora-radar-shell-v67, got v${swVer72}`);
  assert.ok(swSrc.includes('./src/verification-page.js'), 'sw.js SHELL_ASSETS must include ./src/verification-page.js');
  assert.ok(htmlSrc.includes('id="tsFeedbackLink"') && htmlSrc.includes('href="verification/"'), 'Trust Sheet must link to live verification/ page and #tsFeedbackLink');
  assert.ok(verifHtml.includes('../src/verification-page.js') && verifHtml.includes('id="vLayeredMae"'), 'verification/index.html must mount live scorecard DOM & hydrator');
  assert.ok(sitemapXml.includes('/verification/'), 'sitemap.xml must include /verification/');
  assert.ok(banffHtml.includes('Copernicus DEM') && banffHtml.includes('遠山至少遮蔽'), 'SEO spot pages must surface real Copernicus GLO-30 mountain-ridge horizon data');
  assert.ok(banffHtml.includes('需要 Kp 幾才看得到'), 'SEO spot pages must include Traditional Chinese FAQ JSON-LD');
  for (const tpl of ['field-sky-report.yml', 'bug-report.yml', 'feature-request.yml']) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', '.github', 'ISSUE_TEMPLATE', tpl)), `Missing issue template ${tpl}`);
  }
});

test('73. Multi-App Same-Origin PWA Isolation (Prefix-Scoped SW Cache Pruning & Manifest ID)', async () => {
  const vm = await import('node:vm');
  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));

  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.equal(manifest.id, './', 'manifest.json must declare explicit relative id for multi-PWA origin isolation');
  assert.equal(manifest.orientation, 'any', 'manifest.json must allow both portrait and landscape cockpits');
  assert.ok(!/zero cookies or tracking pixels/i.test(htmlSrc), 'index.html JSON-LD must honestly reflect cookieless production pageview counting');
  assert.ok(!/\bcaches\.match\(/.test(swSrc), 'sw.js must not call unscoped global caches.match(); scope reads to CACHE_NAME');

  const swVer73 = Number((swSrc.match(/aurora-radar-shell-v(\d+)/) || [])[1] || 0);
  assert.ok(swVer73 >= 75, `sw.js must be >= v75 with safe SKIP_WAITING handoff & prefix-scoped pruning, got v${swVer73}`);

  const listeners = {};
  const deleted = [];
  let claimed = false;
  let skipped = 0;
  const mockKeys = [
    'aurora-radar-shell-v66',
    'aurora-radar-shell-v67',
    `aurora-radar-shell-v${swVer73}`,
    'other-studio-app-v1',
    'workbox-precache-v2'
  ];
  const sandbox = {
    URL,
    Request: class MockRequest {
      constructor(u, opts) { this.url = new URL(u, 'https://studio.example/nordic-aurora-radar/').href; this.opts = opts; }
    },
    Response,
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: async () => new Response('ok', { status: 200 }),
    caches: {
      keys: async () => [...mockKeys],
      delete: async (k) => { deleted.push(k); return true; },
      open: async () => ({ match: async () => null, put: async () => {} })
    },
    self: {
      location: { origin: 'https://studio.example' },
      addEventListener: (type, fn) => { listeners[type] = fn; },
      skipWaiting: async () => { skipped++; },
      clients: { claim: async () => { claimed = true; } }
    }
  };
  vm.runInNewContext(swSrc, sandbox);
  assert.equal(typeof listeners.install, 'function', 'sw.js must register install listener');
  assert.equal(typeof listeners.message, 'function', 'sw.js must register message listener for SKIP_WAITING');
  assert.equal(typeof listeners.activate, 'function', 'sw.js must register activate listener');

  let installPending = null;
  listeners.install({ waitUntil: (p) => { installPending = p; } });
  await installPending;
  assert.equal(skipped, 0, 'install must NOT unconditionally call skipWaiting() underneath active tabs / Standby HUD');

  listeners.message({ data: { type: 'SKIP_WAITING' } });
  assert.equal(skipped, 1, 'message { type: SKIP_WAITING } must trigger self.skipWaiting()');

  let pending = null;
  listeners.activate({ waitUntil: (p) => { pending = p; } });
  await pending;

  assert.deepEqual(deleted.sort(), ['aurora-radar-shell-v66', 'aurora-radar-shell-v67'],
    `activate must delete ONLY stale aurora-radar-shell-* caches, got ${JSON.stringify(deleted)}`);
  assert.equal(claimed, true, 'activate must call self.clients.claim()');
});

test('74. Direction 2 Non-Nordic Ground Obs: 20 AK/CA METAR stations, AuroraWatch UK live magnetometer, Iceland & NA cams/plots', async () => {
  const { buildFmiMagChartSVG } = await import('../src/charts.js');
  const { SKY_CAMS, renderTrustStatGrid } = await import('../src/i18n.js');
  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

  // (a) Newly added Alaska & Canada live METAR stations match cleanly within 55 km
  const newSpots = [
    [64.835, -147.614, 'PAFB'], // Fort Wainwright / Fairbanks
    [64.666, -147.101, 'PAEI'], // Eielson AFB (Chena corridor)
    [63.994, -145.721, 'PABI'], // Delta Junction
    [62.320, -150.095, 'PATK'], // Talkeetna (Denali corridor)
    [60.840, -115.783, 'CYHY'], // Hay River, NT
    [64.043, -139.128, 'CYDA'], // Dawson City, YT
    [63.756, -68.556,  'CYFB']  // Iqaluit, NU
  ];
  for (const [lat, lon, expected] of newSpots) {
    const st = api.findNearestMetarStation(lat, lon);
    assert.ok(st && st.icao === expected && st.distKm < 15, `Expected ${expected} near (${lat},${lon}), got ${JSON.stringify(st)}`);
  }

  // (b) AuroraWatch UK bounding box & XML parser (active >50 nT, red alert >=200 nT, stale >90m guard)
  assert.equal(api.isInUkMagBox(55.9533, -3.1883), true, 'Edinburgh must be inside UK magnetometer box');
  assert.equal(api.isInUkMagBox(57.1497, -2.0943), true, 'Aberdeen must be inside UK magnetometer box');
  assert.equal(api.isInUkMagBox(69.6492, 18.9553), false, 'Tromsø must NOT match UK magnetometer box');
  assert.equal(api.isInUkMagBox(64.1466, -21.9426), false, 'Reykjavik must NOT match UK magnetometer box');

  const nowMs = Date.UTC(2026, 11, 1, 22, 30, 0);
  const mkXml = (vals, offsetMin = 15) => `<site_activity>` + vals.map((v, idx) => {
    const dt = new Date(nowMs - ((vals.length - 1 - idx) * 60 + offsetMin) * 60000).toISOString().replace('.000Z', '+0000');
    return `<activity status_id="${v >= 200 ? 'red' : (v >= 100 ? 'amber' : (v >= 50 ? 'yellow' : 'green'))}"><datetime>${dt}</datetime><value>${v}</value></activity>`;
  }).join('') + `</site_activity>`;

  const awukActive = api.parseAuroraWatchUkXml(mkXml([18, 22, 35, 62, 128, 215], 10), 55.95, -3.19, nowMs);
  assert.ok(awukActive && awukActive.source === 'AWUK' && awukActive.unsigned === true && awukActive.active === true && awukActive.level === 'high' && awukActive.bayDropNt === 215 && awukActive.groundSubstormJumpNt >= 25,
    `Expected high active AuroraWatch UK burst, got ${JSON.stringify(awukActive)}`);

  const awukStale = api.parseAuroraWatchUkXml(mkXml([12, 15, 20, 88], 130), 55.95, -3.19, nowMs);
  assert.equal(awukStale, null, 'AuroraWatch UK feed older than 90m must be discarded');

  // (c) Unsigned |ΔB| magnetometer SVG plots upward with +50 threshold guide
  const awukSvg = buildFmiMagChartSVG(awukActive, 'Europe/London', 'en');
  assert.ok(awukSvg.includes('0 nT') && awukSvg.includes('+50') && !awukSvg.includes('>-50<'),
    'Unsigned AuroraWatch UK chart must plot upward with +50 threshold guide');

  // (d) Iceland & North America live sky cams / magnetometer plots & CSP wiring
  for (const k of ['is_thv', 'is_hof', 'is_myv', 'is_mag', 'na_mag']) {
    assert.ok(SKY_CAMS[k] && SKY_CAMS[k].url.startsWith('https://'), `SKY_CAMS.${k} must exist with HTTPS url`);
    assert.ok(!SKY_CAMS[k].capEn.includes('—'), `SKY_CAMS.${k}.capEn must not contain em-dash`);
  }
  assert.equal(SKY_CAMS.is_mag.isMag, true);
  assert.equal(SKY_CAMS.na_mag.isMag, true);
  assert.ok(htmlSrc.includes('https://flux.phys.uit.no') && htmlSrc.includes('https://aurorawatch-api.lancs.ac.uk'),
    'index.html CSP must whitelist UiT Leirvogur magnetometer image and AuroraWatch UK XML endpoint');

  // (e) Trust Sheet stat grid honesty for UK
  const fakeGrid = { innerHTML: '' };
  renderTrustStatGrid((id) => (id === 'tsStatGrid' ? fakeGrid : null), { lat: 55.9533, lon: -3.1883 }, true);
  assert.ok(fakeGrid.innerHTML.includes('AuroraWatch UK'), 'Edinburgh Trust Sheet must attribute AuroraWatch UK');
});

test('75. Hero Dual-Track Redesign, Sky Cam Long-Exposure Note & Restrained Verification MAE Clarity', async () => {
  const { buildHeroViewModel } = await import('../src/copy-formatters.js');
  const { renderSkyCamCaption } = await import('../src/i18n.js');
  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const verifHtml = fs.readFileSync(path.join(__dirname, '..', 'verification', 'index.html'), 'utf8');
  const verifJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'verification-page.js'), 'utf8');

  // (a) Hero compact index pill (no /99 denominator) & dual-track DOM presence
  assert.ok(htmlSrc.includes('id="vHeadline"') && htmlSrc.includes('id="dualTrack"') && htmlSrc.includes('id="dtEyeVal"') && htmlSrc.includes('id="dtCamVal"'),
    'index.html must include Hero headline and Naked Eye vs Phone Night Mode dual-track elements');
  assert.ok(!htmlSrc.includes('/ 99'), 'Hero index pill must NOT include / 99 denominator');

  // (b) Tromsø 20 real-world field case (76% clear, Kp 1.3): honest dual-track split
  const vm20Zh = buildHeroViewModel({
    pos: { lat: 69.65, lon: 18.96 },
    sc: { total: 20, skyScore: 76, auroraScore: 26, darkScore: 98, isTooBright: false, outOfZone: null, magLat: 66.8, neededKp: 1.0 },
    kp: 1.3, mltNow: 1, act: { actionType: 'wait', title: 'wait' }, en: false
  });
  assert.equal(vm20Zh.headline, '有機會拍到微光');
  assert.equal(vm20Zh.eyeText, '偏淡，多似灰白霧');
  assert.equal(vm20Zh.camText, '長曝有機會顯綠');

  const vm20En = buildHeroViewModel({
    pos: { lat: 69.65, lon: 18.96 },
    sc: { total: 20, skyScore: 76, auroraScore: 26, darkScore: 98, isTooBright: false, outOfZone: null, magLat: 66.8, neededKp: 1.0 },
    kp: 1.3, mltNow: 1, act: { actionType: 'wait', title: 'wait' }, en: true
  });
  assert.equal(vm20En.headline, 'Faint Glow Possible');
  assert.equal(vm20En.eyeText, 'Faint, often gray-white');
  assert.equal(vm20En.camText, 'Night mode may catch green');
  assert.ok(!`${vm20En.headline} ${vm20En.heroCue} ${vm20En.eyeText} ${vm20En.camText}`.includes('—'), 'EN Hero copy must contain zero em-dashes');

  // (c) Live Sky Cam exposure & distance note: visible on optical cams, hidden on magnetometer plots
  const capEl = { innerHTML: '' };
  const noteEl = { textContent: '', style: { display: '' } };
  const fake$ = (id) => (id === 'skyCamCap' ? capEl : (id === 'skyCamNote' ? noteEl : null));

  renderSkyCamCaption(fake$, 'uit', false);
  assert.equal(noteEl.style.display, '');
  assert.ok(noteEl.textContent.includes('長曝光') && noteEl.textContent.includes('公里'), 'All-sky ZH note must explain exposure & distance');

  renderSkyCamCaption(fake$, 'uit', true);
  assert.equal(noteEl.style.display, '');
  assert.ok(noteEl.textContent.includes('long exposures') && !noteEl.textContent.includes('—'), 'All-sky EN note must explain exposure with zero em-dash');

  renderSkyCamCaption(fake$, 'fmi', true);
  assert.equal(noteEl.style.display, 'none', 'Magnetometer plots must hide optical exposure note');

  // (d) Verification page restrained single-cue MAE clarity (no noisy over-repetition)
  assert.ok(verifHtml.includes('lower is better') && verifHtml.includes('越低越準'),
    'verification/index.html must include clear MAE direction cue');
  const lowerMatches = verifHtml.match(/越低越準/g) || [];
  assert.ok(lowerMatches.length <= 2, `verification/index.html must stay restrained (<=2 MAE direction cues across entire page), found ${lowerMatches.length}`);
  assert.ok(verifJs.includes('less error than raw total'), 'verification-page.js must explain MAE delta in plain language');
});

test('76. Direction 3 Car/Cabin Standby Aurora HUD: 3-tier alert sensitivity, preference persistence, pure-OLED black CSS & SW v72', async () => {
  const { loadAlertPrefs, saveAlertPrefs } = await import('../src/storage.js');
  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');

  // (a) 3-tier sensitivity thresholds (sensitive >=20, standard >=40, strong >=65) + strict daylight gate
  const sc22 = { total: 22, skyScore: 76, auroraScore: 28, isTooBright: false, outOfZone: null };
  const sc50 = { total: 50, skyScore: 84, auroraScore: 60, isTooBright: false, outOfZone: null };
  const sc72 = { total: 72, skyScore: 90, auroraScore: 85, isTooBright: false, outOfZone: null };
  const scDay = { total: 0, skyScore: 90, auroraScore: 90, isTooBright: true, outOfZone: null };

  assert.equal(api.shouldTriggerAuroraAlert({ sc: sc22, sensitivity: 'sensitive' }).fire, true, 'Sensitive mode must fire at index 22 (faint night-mode arc)');
  assert.equal(api.shouldTriggerAuroraAlert({ sc: sc22, sensitivity: 'standard' }).fire, false, 'Standard mode must stay quiet at index 22');
  assert.equal(api.shouldTriggerAuroraAlert({ sc: sc50, sensitivity: 'standard' }).fire, true, 'Standard mode must fire at index 50');
  assert.equal(api.shouldTriggerAuroraAlert({ sc: sc50, sensitivity: 'strong' }).fire, false, 'Strong mode must stay quiet at index 50');
  assert.equal(api.shouldTriggerAuroraAlert({ sc: sc72, sensitivity: 'strong' }).fire, true, 'Strong mode must fire at index 72');
  assert.equal(api.shouldTriggerAuroraAlert({ sc: scDay, sensitivity: 'sensitive' }).fire, false, 'Daylight gate must never fire even in sensitive mode');

  // (b) Persisted alert preferences with sanitization
  const mem = new Map();
  const mockStore = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  assert.deepEqual(loadAlertPrefs(mockStore), { sensitivity: 'standard', muted: false, dim: false });
  saveAlertPrefs({ sensitivity: 'sensitive', muted: true, dim: true }, mockStore);
  assert.deepEqual(loadAlertPrefs(mockStore), { sensitivity: 'sensitive', muted: true, dim: true });
  saveAlertPrefs({ sensitivity: 'bogus', muted: 0, dim: 1 }, mockStore);
  assert.deepEqual(loadAlertPrefs(mockStore), { sensitivity: 'standard', muted: false, dim: true });

  // (c) Defensively hidden #standbyHud DOM, pure OLED #000000 CSS, zero-blue-light red mode & SW v72
  assert.ok(htmlSrc.includes('id="standbyHud"') && htmlSrc.includes('style="display:none;"') && htmlSrc.includes('id="standbyOpenBtn"'),
    'index.html must include defensively hidden #standbyHud and #standbyOpenBtn');
  assert.ok(cssSrc.includes('.standby-hud {') && cssSrc.includes('background: #000000;') && cssSrc.includes('body.red-mode .standby-hud'),
    'styles.css must define pure #000000 OLED background and zero-blue-light red mode for .standby-hud');
  const swVer76 = Number((swSrc.match(/aurora-radar-shell-v(\d+)/) || [])[1] || 0);
  assert.ok(swVer76 >= 72, `sw.js CACHE_NAME must be >= aurora-radar-shell-v72, got v${swVer76}`);
});

test('77. v74 Apple 1P Multi-Orientation Observatory, Zero Undefined CSS Vars, Scoped @media & EN Zero-Em-Dash Contracts', async () => {
  const { STATIC_TEXT_MAP, SKY_CAMS } = await import('../src/i18n.js');
  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src/app.js'), 'utf8');

  // Brace-balanced @media extractor so responsive assertions are scoped to their exact media query
  const extractMediaBlock = (queryRe) => {
    const m = queryRe.exec(cssSrc);
    if (!m) return '';
    let i = m.index + m[0].length;
    let depth = 1;
    const start = i;
    while (i < cssSrc.length && depth > 0) {
      if (cssSrc[i] === '{') depth++;
      else if (cssSrc[i] === '}') depth--;
      i++;
    }
    return cssSrc.slice(start, i - 1);
  };
  const hasRuleIn = (src, selectorRe, propRe) => {
    const m = src.match(new RegExp(`${selectorRe}\\s*\\{([^}]*)\\}`, 'g'));
    return Boolean(m && m.some(block => new RegExp(propRe).test(block)));
  };

  // (a) Zero undefined CSS custom properties anywhere in styles.css
  const definedVars = new Set([...cssSrc.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map(m => m[1]));
  const usedVars = new Set([...cssSrc.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)].map(m => m[1]));
  const missingVars = [...usedVars].filter(v => !definedVars.has(v));
  assert.deepEqual(missingVars, [], `styles.css references undefined CSS variables: ${missingVars.join(', ')}`);

  // (b) Header pill labels & macOS/iPadOS Sidebar DOM IDs stay aligned with STATIC_TEXT_MAP
  const expectedBilingualIds = [
    ['redBtnLbl', '紅光夜視', 'Red light'],
    ['alertBtnLbl', '待機模式', 'Standby'],
    ['trustBtnLbl', '設定', 'Settings'],
    ['railSub', '極光即時觀測站', 'Live Aurora Observatory'],
    ['railNavHomeTxt', '總覽', 'Overview'],
    ['railNavDirTxt', '找晴空', 'Clear skies'],
    ['railNavSatTxt', '觀測地圖', 'Sky & maps'],
    ['railLocLbl', '觀測地點', 'Locations'],
    ['railSearchTxt', '搜尋…', 'Search…'],
    ['railRedTxt', '紅光夜視', 'Red light'],
    ['railStandbyTxt', '待機模式', 'Standby'],
    ['railLangTxt', '繁體中文', 'English'],
    ['railTrustTxt', '說明', 'Info'],
    ['railMoreTxt', '更多地點與行程…', 'More cities & trip…'],
    ['hdrShareCardTxt', '存成圖卡', 'Save card'],
    ['hdrShareLinkTxt', '分享連結', 'Share']
  ];
  for (const [id, zh, en] of expectedBilingualIds) {
    assert.ok(htmlSrc.includes(`id="${id}"`), `index.html missing #${id}`);
    assert.deepEqual(STATIC_TEXT_MAP[id], [zh, en], `STATIC_TEXT_MAP.${id} drift`);
  }
  for (const reqId of ['desktopRail', 'railCities', 'railUnitBtn', 'railMoreBtn', 'hdrRefBtn', 'windyCard', 'ovationCard']) {
    assert.ok(htmlSrc.includes(`id="${reqId}"`), `index.html missing #${reqId}`);
  }
  assert.ok(!htmlSrc.includes('style="height: 330px;"'), '#windyWrap height must live in CSS, not inline style');
  assert.ok(!appSrc.includes('role="listitem"'), '#railCities buttons must preserve native button role (no role="listitem" override)');
  assert.ok(appSrc.includes('el.inert = modalOpen'), 'Modal/Standby open state must lock background landmarks with inert');
  assert.ok(appSrc.includes("document.body.classList.contains('standby-open')") && appSrc.includes('.standby-hud, .desk-rail'),
    'Pull-to-refresh must not trigger inside Standby HUD or sidebar');
  assert.ok(appSrc.includes("satView.classList.toggle('no-skycam'"), 'Tab 3 layout must use explicit .has-skycam/.no-skycam classes');
  assert.ok(cssSrc.includes('#trustSheet.ctx-explain .sheet-quick-actions { display: none; }'),
    '#trustSheet must hide duplicate quick-action wall in contextual explain mode');
  assert.ok(cssSrc.includes('width: calc(100% + var(--card-px) * 2)'),
    '.sw-toggle-btn must use tokenized --card-px/--card-py/--card-r so it never overflows tight cards');

  // (c) Scoped @media responsive architecture contracts (exact media blocks verified!)
  const tabletBlock = extractMediaBlock(/@media\s*\(min-width:\s*720px\)\s*\{/);
  const desktopBlock = extractMediaBlock(/@media\s*\(min-width:\s*1024px\)\s*and\s*\(orientation:\s*landscape\),\s*\(min-width:\s*1180px\)\s*\{/);
  const ipadCompactBlock = extractMediaBlock(/@media\s*\(min-width:\s*1024px\)\s*and\s*\(max-height:\s*790px\)\s*\{/);
  const ipadTouchBlock = extractMediaBlock(/@media\s*\(min-width:\s*1024px\)\s*and\s*\(any-pointer:\s*coarse\)\s*\{/);
  const phoneLandBlock = extractMediaBlock(/@media\s*\(orientation:\s*landscape\)\s*and\s*\(max-height:\s*500px\)\s*and\s*\(min-width:\s*568px\)\s*and\s*\(max-width:\s*1023px\)\s*\{/);

  assert.ok(tabletBlock.length > 200 && tabletBlock.includes('border-right: none;'), 'Tablet (>=720px) block must reset .f-box border-right hairline');
  assert.ok(desktopBlock.length > 500, 'Desktop & iPad Landscape @media block missing');
  assert.ok(ipadCompactBlock.length > 100, 'iPad Mini/Air compact-height (max-height: 790px) @media block missing');
  assert.ok(ipadTouchBlock.length > 100, 'iPad Landscape any-pointer: coarse touch-target @media block missing');
  assert.ok(phoneLandBlock.length > 500, 'iPhone Landscape cockpit @media block missing');

  assert.ok(hasRuleIn(cssSrc, ':where\\([^)]+\\):focus-visible', 'outline:'), 'Global Apple 1P :focus-visible ring required');
  assert.ok(hasRuleIn(tabletBlock, '\\.sky-hero', 'display:\\s*grid'), 'Tablet block must define Panoramic .sky-hero');
  assert.ok(hasRuleIn(tabletBlock, '\\.sheet-handle', 'display:\\s*none'), 'Tablet/Desktop centered modals must hide mobile .sheet-handle');
  assert.ok(hasRuleIn(desktopBlock, '\\.desk-rail', 'display:\\s*flex') && hasRuleIn(desktopBlock, '\\.desk-rail', 'backdrop-filter:'),
    'Desktop/iPad Landscape must activate vibrancy .desk-rail');
  assert.ok(hasRuleIn(desktopBlock, '\\.bottom-nav', 'display:\\s*none'), 'Desktop/iPad Landscape must hide .bottom-nav');
  assert.ok(hasRuleIn(desktopBlock, '\\.hdr-tools', 'display:\\s*none'), 'Desktop/iPad Landscape must hide duplicate .hdr-tools');
  assert.ok(hasRuleIn(desktopBlock, '\\.hdr-desk-actions', 'display:\\s*flex'), 'Desktop/iPad Landscape must show .hdr-desk-actions');
  assert.ok(hasRuleIn(desktopBlock, 'body::after', 'display:\\s*none'), 'Desktop/iPad Landscape must disable mobile bottom scrim');
  assert.ok(hasRuleIn(desktopBlock, '\\.rail-util-btn\\.alert-on', 'var\\(--green-bg\\)'), 'Sidebar Standby button must show active green state');
  assert.ok(hasRuleIn(desktopBlock, '#v-sat\\.view\\.on\\.no-skycam\\s*>\\s*#windyCard', 'grid-column:\\s*1'), 'Tab 3 desktop must use explicit .no-skycam class');
  assert.ok(hasRuleIn(ipadTouchBlock, '\\.rail-nav-btn', 'min-height:\\s*44px') && hasRuleIn(ipadTouchBlock, '\\.hdr-act-btn', 'min-height:\\s*44px'),
    'iPad any-pointer:coarse must enforce >=44px touch targets on sidebar and header');
  assert.ok(hasRuleIn(phoneLandBlock, '\\.nav-btn', 'flex-direction:\\s*row'), 'iPhone Landscape must use compact horizontal pill nav');
  assert.ok(hasRuleIn(phoneLandBlock, '\\.sb-tool-btn::after', 'inset:') && hasRuleIn(phoneLandBlock, '\\.sb-sens-btn::after,\\s*\\.sb-act-btn::after', 'inset:'),
    'iPhone Landscape Standby HUD controls must expand hit area to >=44px for gloves without overlapping Stop');
  assert.ok(!cssSrc.includes('outlook-note'), 'Dead typo selector .outlook-note must stay replaced by .od-note');
  assert.ok(!cssSrc.includes(':has(> #skyCamCard'), 'Brittle inline-style :has([style*="none"]) Tab 3 selector must stay replaced by classes');

  // (d) Repository-wide EN zero-em-dash lint across STATIC_TEXT_MAP, SKY_CAMS, and all EN ternaries in src/app.js
  for (const [k, pair] of Object.entries(STATIC_TEXT_MAP)) {
    if (Array.isArray(pair) && typeof pair[1] === 'string') {
      assert.ok(!pair[1].includes('—'), `STATIC_TEXT_MAP.${k} EN must not contain em-dash "—": "${pair[1]}"`);
    }
  }
  for (const [k, cam] of Object.entries(SKY_CAMS)) {
    if (typeof cam?.capEn === 'string') {
      assert.ok(!cam.capEn.includes('—'), `SKY_CAMS.${k}.capEn must not contain em-dash "—": "${cam.capEn}"`);
    }
  }
  const appLines = appSrc.split('\n');
  for (let i = 0; i < appLines.length; i++) {
    const ln = appLines[i];
    if (!ln.includes('—') || ln.trim().startsWith('*') || ln.trim().startsWith('//')) continue;
    // Flag any non-CJK line containing an em-dash (Chinese UI copy may use — where appropriate; English prose must not)
    if (!/[\u4e00-\u9fff]/.test(ln)) {
      assert.fail(`src/app.js:${i + 1} EN string must not contain em-dash "—": ${ln.trim()}`);
    }
  }
});

test('78. v76 Live Location Car-Chase GPS, Ceilometer Ceiling-Blindness Guard (CAVOK/NSC/NCD) & Live Verification Integrity', () => {
  // (a) parseMetarSkyCover tags exact aviation clearScope
  const cavok = api.parseMetarSkyCover([], [], '', 'ENTC 300020Z 22010KT CAVOK 01/M01 Q1012');
  const nsc = api.parseMetarSkyCover([], [], '', 'ENAT 040320Z 18008KT 9999 NSC M02/M04 Q1010');
  const ncd = api.parseMetarSkyCover([], [], '', 'EFRO 040320Z AUTO 01005KT 9999 NCD M05/M07 Q1015');
  const skc = api.parseMetarSkyCover([], [], '', 'PAFA 040320Z 00000KT 10SM SKC M18/M22 A2992');
  assert.equal(cavok?.clearScope, 'below-5000ft', 'CAVOK must tag clearScope=below-5000ft');
  assert.equal(nsc?.clearScope, 'below-5000ft', 'NSC must tag clearScope=below-5000ft');
  assert.equal(ncd?.clearScope, 'ceilometer-12kft', 'NCD must tag clearScope=ceilometer-12kft');
  assert.equal(skc?.clearScope, 'all-sky', 'SKC must tag clearScope=all-sky');

  // (b) Ceiling-blindness OI physics: CAVOK clears false low stratus, but refuses to erase 95% mid-level altostratus!
  const lowStratusHrs = [
    { block: 86, clear: 14, cloudLow: 85, cloudMid: 5, cloudHigh: 0, isDay: false, temp: -3, precip: 0 },
    { block: 80, clear: 20, cloudLow: 80, cloudMid: 5, cloudHigh: 0, isDay: false, temp: -3, precip: 0 }
  ];
  const lowFus = api.assimilateMetarNowcast(lowStratusHrs, { ...cavok, ageMin: 10, source: 'MET Norway' }, 4);
  assert.ok(lowFus.applied && lowFus.fusedCloud0 <= 42,
    `CAVOK must still clear false NWP low stratus (<=42%), got ${lowFus.fusedCloud0}%`);

  const midAltostratusHrs = [
    { block: 74, clear: 26, cloudLow: 0, cloudMid: 95, cloudHigh: 80, isDay: false, temp: -3, precip: 0 },
    { block: 74, clear: 26, cloudLow: 0, cloudMid: 95, cloudHigh: 80, isDay: false, temp: -3, precip: 0 }
  ];
  const midFus = api.assimilateMetarNowcast(midAltostratusHrs, { ...cavok, ageMin: 10, source: 'MET Norway' }, 4);
  assert.ok(midFus.applied && midFus.fusedCloud0 >= 68,
    `CAVOK (blind >5,000ft) must NOT hallucinate clear sky over 95% mid-level altostratus, got ${midFus.fusedCloud0}%`);

  const highCirrusHrs = [
    { block: 84, clear: 16, cloudLow: 80, cloudMid: 0, cloudHigh: 80, isDay: false, temp: -5, precip: 0 }
  ];
  const ncdFus = api.assimilateMetarNowcast(highCirrusHrs, { ...ncd, ageMin: 10, source: 'IEM' }, 5);
  assert.ok(ncdFus.applied && ncdFus.sensorObs >= 20 && ncdFus.fusedCloud0 < 55,
    `NCD (blind >12,000ft) must clear false low stratus while retaining high cirrus (~24%), got sensorObs=${ncdFus.sensorObs}% fused=${ncdFus.fusedCloud0}%`);

  // (c) Scorecard generator & realworld-validation integrity contracts
  const scorecardSrc = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'generate-verification-scorecard.mjs'), 'utf8');
  const rwSrc = fs.readFileSync(path.join(__dirname, '..', 'tests', 'realworld-validation.mjs'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const verifHtml = fs.readFileSync(path.join(__dirname, '..', 'verification', 'index.html'), 'utf8');
  assert.ok(!scorecardSrc.includes('obs.cloudPct'), 'Dead obs.cloudPct bug must stay replaced by obs.effCloud');
  assert.ok(scorecardSrc.includes('api.parseMetarSkyCover(') && scorecardSrc.includes('summarizeByLead('),
    'Scorecard generator must unify METAR parsing via api.parseMetarSkyCover and emit byLead stats');
  assert.ok(rwSrc.includes('api.parseMetarSkyCover(') && rwSrc.includes('ipv4first') && rwSrc.includes('omniArchiveOk'),
    'realworld-validation.mjs must use ipv4first, unified METAR parsing, and fault-isolate NASA archive outages');
  assert.ok(appSrc.includes('gpsGrantedSession') && appSrc.includes("if (state.pos.mode === 'gps') checkSilentGpsUpdate(false);"),
    'src/app.js must poll silent GPS inside auto-refresh loop for car-chase Standby sessions');
  assert.ok(verifHtml.includes('id="vStationBody"') && verifHtml.includes('id="vLeadRow"'),
    'verification/index.html must mount live 9-station and lead-time breakdown tables');
});

test('79. v77 Double Breakthrough: 120m Preconditioning, Pdyn-Coupled Newell 4D Monotonicity & STEPS Damped-Tendency Nowcast', () => {
  // (a) 120m magnetotail preconditioning window (tau=60m) with backward-compatible avgNewell60/avgNewell90 aliases
  const nowMs = Date.UTC(2026, 2, 10, 22, 0, 0);
  const mag120 = Array.from({ length: 140 }, (_, i) => ({
    time_tag: new Date(nowMs - (140 - i) * 60000).toISOString(),
    bz: i < 100 ? -8.5 : -2.0,
    by: 3.0
  }));
  const bal = api.computeBallisticCoupling(mag120, 520, nowMs);
  assert.ok(Number.isFinite(bal.avgNewell120) && bal.avgNewell120 >= 5500,
    `120m causal preconditioning should retain sustained magnetotail loading, got ${bal.avgNewell120}`);
  assert.equal(bal.avgNewell60, bal.avgNewell120, 'avgNewell60 alias must equal avgNewell120');
  assert.equal(bal.avgNewell90, bal.avgNewell120, 'avgNewell90 alias must equal avgNewell120');
  assert.ok(Number.isFinite(bal.nextAvgNewell120), 'nextAvgNewell120 must be finite');

  // (b) Newell (2008) Pdyn-coupled effNewell: higher dynamic pressure boosts score even in 1.5–4.0 nPa regime
  const baseParams = {
    lat: 69.97, lon: 23.27, cloudNow: 0, sunAlt: -20, bz: -6, speed: 520, kp: 0,
    ovation: null, newell: 8500, preconditionedNewell60: 7800, mlt: 0, effMoonPct: 0
  };
  const scLowPdyn = api.computeAuroraScore({ ...baseParams, pdyn: 1.0 });
  const scNomPdyn = api.computeAuroraScore({ ...baseParams, pdyn: 2.0 });
  const scHighPdyn = api.computeAuroraScore({ ...baseParams, pdyn: 4.0 });
  assert.ok(scLowPdyn.total <= scNomPdyn.total && scNomPdyn.total < scHighPdyn.total,
    `Pdyn coupling must increase score smoothly across moderate solar wind (1->2->4 nPa): ${scLowPdyn.total} -> ${scNomPdyn.total} -> ${scHighPdyn.total}`);

  // (c) Strict monotonicity across the C0 onset boundary (newell - preVal crossing 10000)
  const preVals = [0, 2000, 4500, 4999, 5000, 5001, 7000, 12000, 18000];
  let prevScore = -1;
  for (const pv of preVals) {
    const s = api.computeAuroraScore({ ...baseParams, newell: 15000, preconditionedNewell60: pv, pdyn: 2.5 }).total;
    assert.ok(s >= prevScore, `Score must be strictly non-decreasing in preVal across onset boundary (pre=${pv}: ${prevScore} -> ${s})`);
    prevScore = s;
  }

  // (d) Sudden CME step-onset & interplanetary shock responsiveness (no 120m lag blindness)
  const scOnset = api.computeAuroraScore({ ...baseParams, newell: 22000, preconditionedNewell60: 2000, pdyn: 3.0, shockJumpNpa: 0 });
  const scShock = api.computeAuroraScore({ ...baseParams, newell: 22000, preconditionedNewell60: 2000, pdyn: 9.0, shockJumpNpa: 5.5 });
  assert.ok(scOnset.effKp >= 3.8 && scOnset.total >= 60, `Sudden CME onset must respond immediately, got effKp=${scOnset.effKp}, total=${scOnset.total}`);
  assert.ok(scShock.effKp >= 5.0 && scShock.total >= scOnset.total, `Shock arrival must boost effKp & score, got effKp=${scShock.effKp}, total=${scShock.total}`);

  // (e) explainAuroraScore reports 120m preconditioning label
  const expZh = api.explainAuroraScore({ ...baseParams, newell: 12000, preconditionedNewell60: 11000, lang: 'zh' });
  const expEn = api.explainAuroraScore({ ...baseParams, newell: 12000, preconditionedNewell60: 11000, lang: 'en' });
  assert.ok(expZh.bottleneck.detail.includes('近 2 小時蓄能'), `Expected 2h ZH label, got: ${expZh.bottleneck.detail}`);
  assert.ok(expEn.bottleneck.detail.includes('recent solar wind buildup'), `Expected recent buildup EN label, got: ${expEn.bottleneck.detail}`);

  // (f) STEPS damped-tendency Kalman nowcast: dampens false NWP sudden-clearing jump at +1h/+2h while preserving incoming t+2h altostratus under CAVOK
  const ovcObs = api.parseMetarSkyCover(['OVC'], [1200], '', 'ENTC 040120Z 18008KT OVC012 M03/M05 Q1010');
  const suddenClearHrs = [
    { block: 95, clear: 5, cloudLow: 95, cloudMid: 0, cloudHigh: 0, isDay: false, temp: -3, precip: 0 },
    { block: 10, clear: 90, cloudLow: 10, cloudMid: 0, cloudHigh: 0, isDay: false, temp: -3, precip: 0 },
    { block: 10, clear: 90, cloudLow: 10, cloudMid: 0, cloudHigh: 0, isDay: false, temp: -3, precip: 0 },
    { block: 10, clear: 90, cloudLow: 10, cloudMid: 0, cloudHigh: 0, isDay: false, temp: -3, precip: 0 }
  ];
  const damped = api.assimilateMetarNowcast(suddenClearHrs, { ...ovcObs, ageMin: 5, source: 'IEM' }, 2);
  assert.ok(damped.applied && damped.hours[1].block >= 50,
    `STEPS damped-tendency nowcast must dampen noisy NWP sudden 95->10% clearing at +1h (>=50%), got ${damped.hours[1].block}%`);

  const cavok = api.parseMetarSkyCover([], [], '', 'ENTC 040120Z 18008KT CAVOK M03/M06 Q1015');
  const incomingMidHrs = [
    { block: 80, clear: 20, cloudLow: 80, cloudMid: 0, cloudHigh: 0, isDay: false, temp: -3, precip: 0 },
    { block: 35, clear: 65, cloudLow: 20, cloudMid: 30, cloudHigh: 0, isDay: false, temp: -3, precip: 0 },
    { block: 74, clear: 26, cloudLow: 0, cloudMid: 95, cloudHigh: 80, isDay: false, temp: -3, precip: 0 },
    { block: 80, clear: 20, cloudLow: 10, cloudMid: 95, cloudHigh: 80, isDay: false, temp: -3, precip: 0 }
  ];
  const cavokF = api.assimilateMetarNowcast(incomingMidHrs, { ...cavok, ageMin: 10, source: 'MET Norway' }, 4);
  assert.ok(cavokF.applied && cavokF.hours[0].block <= 30 && cavokF.hours[2].block >= 68,
    `Per-hour clearScope must clear false t0 low stratus (<=30%) while preserving incoming t+2h altostratus (>=68%), got t0=${cavokF.hours[0].block}%, t+2h=${cavokF.hours[2].block}%`);
});

test('80. v78 First-Principles Geophysics: Newell Viscous Flank Coupling, Burton 6h Ring Current & Taylor Wind-Advection tau(U)', () => {
  // (a) Burton (1975) 360m ring-current integral captures sustained 6h southward Bz even after recent 2h eases
  const nowMs = Date.UTC(2026, 2, 15, 22, 0, 0);
  const mag420 = Array.from({ length: 420 }, (_, i) => ({
    time_tag: new Date(nowMs - (420 - i) * 60000).toISOString(),
    bz: i < 260 ? -12.0 : -1.0, // Strong storm 3-6h ago, eased recently
    by: 3.0
  }));
  const bal6h = api.computeBallisticCoupling(mag420, 560, nowMs);
  assert.ok(Number.isFinite(bal6h.avgNewell360) && bal6h.avgNewell360 > bal6h.avgNewell120,
    `6h Burton ring-current integral (${bal6h.avgNewell360}) must preserve earlier storm loading above 2h substorm window (${bal6h.avgNewell120})`);
  assert.ok(Number.isFinite(bal6h.nextAvgNewell360), 'nextAvgNewell360 must be finite');

  // (b) Newell (2008) Kelvin-Helmholtz viscous coupling (sqrt(Pdyn)*V): higher HSS speed raises score even at fixed Newell
  const hssBase = {
    lat: 69.97, lon: 23.27, cloudNow: 0, sunAlt: -20, bz: -1, kp: 0, ovation: null,
    newell: 2200, preconditionedNewell60: 2200, preconditionedNewell360: 2200, pdyn: 3.0, mlt: 0
  };
  const scSlow = api.computeAuroraScore({ ...hssBase, speed: 350 });
  const scHss = api.computeAuroraScore({ ...hssBase, speed: 750 });
  assert.ok(scHss.effKp > scSlow.effKp && scHss.total > scSlow.total,
    `Viscous HSS coupling must lift effKp & score from slow wind (${scSlow.effKp}/${scSlow.total}) to 750 km/s HSS (${scHss.effKp}/${scHss.total})`);

  // (c) Mid-latitude storm expansion (Oslo & Hobart): sustained 6h ring-current loading unlocks sub-auroral visibility
  const osloShort = api.computeAuroraScore({
    lat: 59.91, lon: 10.75, cloudNow: 0, sunAlt: -20, bz: -5, speed: 550, kp: 0, ovation: null,
    newell: 5000, preconditionedNewell60: 5000, preconditionedNewell360: 5000, pdyn: 3.5, mlt: 0
  });
  const osloStorm6h = api.computeAuroraScore({
    lat: 59.91, lon: 10.75, cloudNow: 0, sunAlt: -20, bz: -5, speed: 550, kp: 0, ovation: null,
    newell: 5000, preconditionedNewell60: 5000, preconditionedNewell360: 14000, pdyn: 3.5, mlt: 0
  });
  assert.ok(osloStorm6h.effKp > osloShort.effKp && osloStorm6h.total > osloShort.total,
    `Sustained 6h Burton storm loading must expand oval reach for Oslo (${osloShort.total} -> ${osloStorm6h.total})`);

  // (d) Pure unified-lag linear Kalman: monotonic decay in elapsed lag (idx + age/60) without noisy 10m wind heuristics
  const clearObs = api.parseMetarSkyCover(['SKC'], [null], '', 'NZQN 040120Z 00000KT 9999 SKC 04/00 Q1018');
  const overcastHrs = Array.from({ length: 4 }, () => ({
    block: 90, clear: 10, cloudLow: 90, cloudMid: 0, cloudHigh: 0, windMs: 4.0, precip: 0, temp: 2, isDay: false
  }));
  const freshFus = api.assimilateMetarNowcast(overcastHrs, { ...clearObs, ageMin: 5, source: 'IEM' }, 3);
  const olderFus = api.assimilateMetarNowcast(overcastHrs, { ...clearObs, ageMin: 50, source: 'IEM' }, 3);
  assert.ok(freshFus.hours[0].block < freshFus.hours[1].block && freshFus.hours[1].block < freshFus.hours[2].block && freshFus.hours[2].block < freshFus.hours[3].block,
    'Unified-lag Kalman weight must decay monotonically +0h -> +3h');
  assert.ok(freshFus.hours[1].block < olderFus.hours[1].block,
    `Fresher METAR (5m old: ${freshFus.hours[1].block}%) must retain higher observation weight than 50m old (${olderFus.hours[1].block}%)`);
});

test('81. v79 Pareto-Breaking Physics: Two-Channel Decoupling (12h Burton + Borovsky sigmaB), Strict Dst Recovery Guard & Front-Gated 6h Cloud Bias', () => {
  // (a) 12h Burton ring current (avgNewell720) & 60m Borovsky magnetic turbulence (nowSigmaB) in computeBallisticCoupling
  const nowMs = Date.UTC(2026, 2, 20, 22, 0, 0);
  const mag780 = Array.from({ length: 780 }, (_, i) => ({
    time_tag: new Date(nowMs - (780 - i) * 60000).toISOString(),
    bz: i < 420 ? -12.0 : (i % 4 < 2 ? -5.0 : 3.0), // Sustained early storm + recent Alfvénic fluctuations
    by: i % 4 < 2 ? 6.0 : -4.0
  }));
  const bal = api.computeBallisticCoupling(mag780, 580, nowMs);
  assert.ok(Number.isFinite(bal.avgNewell720) && bal.avgNewell720 > bal.avgNewell120,
    `12h Burton integral (${bal.avgNewell720}) must preserve early storm loading above 2h window (${bal.avgNewell120})`);
  assert.ok(Number.isFinite(bal.nowSigmaB) && bal.nowSigmaB >= 2.0 && Number.isFinite(bal.nextSigmaB) && bal.nextSigmaB >= 2.0,
    `Borovsky 60m RMS turbulence must detect Alfvénic fluctuations (>=2 nT), got now=${bal.nowSigmaB}, next=${bal.nextSigmaB}`);

  // (b) Strict Two-Channel Decoupling: Borovsky sigmaB expands mid-latitude oval reach (effKp) without polluting swAdj
  const osloBase = {
    lat: 59.91, lon: 10.75, cloudNow: 0, sunAlt: -20, bz: -4, speed: 600, kp: 0, ovation: null,
    newell: 4500, preconditionedNewell60: 4500, preconditionedNewell360: 4500, preconditionedNewell720: 4500,
    pdyn: 3.0, mlt: 0
  };
  const osloQuietSig = api.computeAuroraScore({ ...osloBase, sigmaB: 0 });
  const osloTurbSig = api.computeAuroraScore({ ...osloBase, sigmaB: 5.5 });
  assert.ok(osloTurbSig.effKp > osloQuietSig.effKp && osloTurbSig.total > osloQuietSig.total,
    `Borovsky turbulence sigmaB must lift planetary effKp & Oslo mid-lat score (${osloQuietSig.effKp}/${osloQuietSig.total} -> ${osloTurbSig.effKp}/${osloTurbSig.total})`);

  // (c) Strict Dst recovery-phase guard: deep Dst=-110 nT during DEAD recovery (Bz=+6 nT, Kp=1.5, low Newell) must NOT fire false mid-lat storm!
  const deadRecovery = api.computeAuroraScore({
    lat: 55.95, lon: -3.19, cloudNow: 0, sunAlt: -20, bz: 6.0, speed: 380, kp: 1.5, ovation: 1,
    newell: 300, preconditionedNewell60: 400, pdyn: 1.5, dst: -110, mlt: 0
  });
  const activeDeepStorm = api.computeAuroraScore({
    lat: 55.95, lon: -3.19, cloudNow: 0, sunAlt: -20, bz: -8.0, speed: 560, kp: 4.0, ovation: 12,
    newell: 9000, preconditionedNewell60: 8000, pdyn: 4.0, dst: -110, mlt: 0
  });
  assert.equal(deadRecovery.total, 0, `Dead post-storm Dst=-110 recovery with Bz=+6 & Kp=1.5 must be gated (0), got ${deadRecovery.total}`);
  assert.ok(activeDeepStorm.total >= 40, `Active Dst=-110 storm must still reach Good tier (>=40), got ${activeDeepStorm.total}`);

  // (d) computeMetarRunningBias6h & Front-Gated Asymmetric 6h Running Bias (M2b)
  const skc = api.parseMetarSkyCover(['SKC'], [null], '', 'NZQN 040120Z 00000KT 9999 SKC 04/00 Q1018');
  const ovc = api.parseMetarSkyCover(['OVC'], [1000], '', 'ENTC 040120Z 18008KT OVC010 M02/M04 Q1008');
  const pairsNeg = Array.from({ length: 4 }, () => ({ obs: skc, nwp: { block: 80, cloudLow: 80, cloudMid: 0, cloudHigh: 0 } }));
  assert.equal(api.computeMetarRunningBias6h(pairsNeg), -80, '4 hours of SKC vs 80% NWP must compute -80 running bias');

  // Stationary lee clearing: negative 6h bias lowers persistent biased NWP at +2h
  const stationaryHrs = Array.from({ length: 4 }, () => ({ block: 80, clear: 20, cloudLow: 80, cloudMid: 0, cloudHigh: 0, precip: 0, temp: -2, isDay: false }));
  const noBiasFus = api.assimilateMetarNowcast(stationaryHrs, { ...skc, ageMin: 10, source: 'IEM' }, 3);
  const negBiasFus = api.assimilateMetarNowcast(stationaryHrs, { ...skc, ageMin: 10, source: 'IEM', runningBias6h: -50 }, 3);
  assert.ok(negBiasFus.hours[2].block < noBiasFus.hours[2].block,
    `Stationary negative 6h bias must reduce false lee clouds at +2h (${negBiasFus.hours[2].block}% < ${noBiasFus.hours[2].block}%)`);

  // Approaching frontal precipitation: negative 6h bias MUST be gated off (zero false clearing!)
  const frontHrs = [
    { block: 20, clear: 80, cloudLow: 20, cloudMid: 0, cloudHigh: 0, precip: 0, temp: -2, isDay: false },
    { block: 60, clear: 40, cloudLow: 60, cloudMid: 0, cloudHigh: 0, precip: 0.2, temp: -2, isDay: false },
    { block: 95, clear: 5, cloudLow: 95, cloudMid: 0, cloudHigh: 0, precip: 0.5, temp: -2, isDay: false },
    { block: 95, clear: 5, cloudLow: 95, cloudMid: 0, cloudHigh: 0, precip: 0.5, temp: -2, isDay: false }
  ];
  const frontNoBias = api.assimilateMetarNowcast(frontHrs, { ...skc, ageMin: 10, source: 'IEM' }, 3);
  const frontWithNegBias = api.assimilateMetarNowcast(frontHrs, { ...skc, ageMin: 10, source: 'IEM', runningBias6h: -50 }, 3);
  assert.equal(frontWithNegBias.hours[2].block, frontNoBias.hours[2].block,
    `Approaching precipitation front must gate off negative 6h bias completely (${frontWithNegBias.hours[2].block}% vs ${frontNoBias.hours[2].block}%)`);

  // Persistent missed overcast (positive 6h bias): raises NWP background to prevent False-Clear
  const clearNwpHrs = Array.from({ length: 4 }, () => ({ block: 15, clear: 85, cloudLow: 15, cloudMid: 0, cloudHigh: 0, precip: 0, temp: -2, isDay: false }));
  const posNoBias = api.assimilateMetarNowcast(clearNwpHrs, { ...ovc, ageMin: 10, source: 'IEM' }, 3);
  const posWithBias = api.assimilateMetarNowcast(clearNwpHrs, { ...ovc, ageMin: 10, source: 'IEM', runningBias6h: 50 }, 3);
  assert.ok(posWithBias.hours[2].block > posNoBias.hours[2].block,
    `Positive missed-overcast 6h bias must raise +2h cloud floor (${posWithBias.hours[2].block}% > ${posNoBias.hours[2].block}%)`);

  // (e) Live 6-hour observation history extraction (MET Norway, IEM ASOS CSV, SMHI, FMI) + Open-Meteo past_hours=6 matcher
  const met6Txt = [
    'ENTC 201720Z 18008KT 9999 OVC015 M02/M04 Q1008',
    'ENTC 201820Z 18008KT 9999 OVC015 M02/M04 Q1008',
    'ENTC 201920Z 18008KT 9999 OVC015 M02/M04 Q1008',
    'ENTC 202020Z 18008KT 9999 OVC015 M02/M04 Q1008',
    'ENTC 202120Z 18008KT 9999 OVC015 M02/M04 Q1008',
    'ENTC 202150Z 18008KT 9999 OVC015 M02/M04 Q1008'
  ].join('\n');
  const met6Obs = api.parseMetNorwayMetarText(met6Txt, nowMs);
  assert.ok(met6Obs && Array.isArray(met6Obs.history6h) && met6Obs.history6h.length >= 5,
    `MET Norway metar.txt must extract 6h hourly history6h, got ${met6Obs?.history6h?.length}`);

  const iemCsv = [
    'station,valid,skyc1,skyc2,skyc3,skyc4,skyl1,skyl2,skyl3,skyl4,wxcodes,metar',
    'PAFA,2026-03-20 17:53,CLR,M,M,M,M,M,M,M,M,PAFA 201753Z 00000KT 10SM CLR',
    'PAFA,2026-03-20 18:53,CLR,M,M,M,M,M,M,M,M,PAFA 201853Z 00000KT 10SM CLR',
    'PAFA,2026-03-20 19:53,CLR,M,M,M,M,M,M,M,M,PAFA 201953Z 00000KT 10SM CLR',
    'PAFA,2026-03-20 20:53,CLR,M,M,M,M,M,M,M,M,PAFA 202053Z 00000KT 10SM CLR',
    'PAFA,2026-03-20 21:53,CLR,M,M,M,M,M,M,M,M,PAFA 202153Z 00000KT 10SM CLR'
  ].join('\n');
  const iem6 = api.parseIemAsosHistoryCsv(iemCsv, nowMs);
  assert.ok(iem6?.latest && iem6.history6h.length === 5, `IEM ASOS CSV must parse 5 hourly history6h entries, got ${iem6?.history6h?.length}`);

  const smhi6 = api.parseSmhiCloudObs({
    value: [0, 1, 2, 3, 4].map(k => ({ date: nowMs - k * 3600000, value: '100', quality: 'G' }))
  }, nowMs, '188790');
  assert.ok(smhi6 && smhi6.history6h.length === 5, `SMHI latest-day must extract 5 hourly history6h entries, got ${smhi6?.history6h?.length}`);

  const fmi6Xml = '<wfs:FeatureCollection>' + [0, 1, 2, 3].map(k =>
    `<wfs:member><BsWfs:BsWfsElement><BsWfs:Location><gml:Point><gml:pos>69.039 20.814</gml:pos></gml:Point></BsWfs:Location><BsWfs:Time>${new Date(nowMs - k * 3600000).toISOString()}</BsWfs:Time><BsWfs:ParameterName>n_man</BsWfs:ParameterName><BsWfs:ParameterValue>8.0</BsWfs:ParameterValue></BsWfs:BsWfsElement></wfs:member>`
  ).join('') + '</wfs:FeatureCollection>';
  const fmi6 = api.parseFmiCloudObs(fmi6Xml, 69.05, 20.79, nowMs, 55);
  assert.ok(fmi6 && fmi6.history6h.length === 4, `FMI 6h WFS must extract 4 hourly history6h entries, got ${fmi6?.history6h?.length}`);

  // Match past-6h Open-Meteo NWP (15% cloud) against persistent 100% OVC METAR -> +85 running bias
  const pastOm = api.parseOpenMeteoPastHourly({
    time: Array.from({ length: 8 }, (_, i) => Math.floor((nowMs - (6 - i) * 3600000) / 1000)),
    cloud_cover: Array(8).fill(15), cloud_cover_low: Array(8).fill(15),
    cloud_cover_mid: Array(8).fill(0), cloud_cover_high: Array(8).fill(0), precipitation: Array(8).fill(0)
  }, new Date(nowMs), 0, 6);
  assert.ok(pastOm.length >= 6, `parseOpenMeteoPastHourly must return >=6 causal past hours, got ${pastOm.length}`);
  const liveBias = api.matchStationHistory6hToNwp(met6Obs.history6h, pastOm);
  assert.ok(Number.isFinite(liveBias) && liveBias >= 80, `Persistent OVC vs 15% NWP must produce >=+80 runningBias6h, got ${liveBias}`);
});

test('82. v80 4-Center Independent Global NWP Super-Ensemble & INTERMAGNET Global Ground Magnetometers', () => {
  const nowMs = Date.parse('2026-03-20T22:00:00Z');

  // (a) blendMultiModelHourly: averages 4 independent NWP dynamical cores cleanly & preserves precipitation max + layer averages
  const mkList = (blocks, precips = [0, 0, 0]) => blocks.map((b, i) => ({
    dtMs: nowMs + i * 3600000,
    time: `${String((22 + i) % 24).padStart(2, '0')}:00`,
    block: b, clear: 100 - b,
    cloudLow: b, cloudMid: Math.round(b * 0.5), cloudHigh: 0,
    precip: precips[i] || 0, temp: -3, windMs: 4, isDay: false
  }));
  const super4 = api.blendMultiModelHourly([
    mkList([80, 60, 20], [0.0, 0.0, 0.0]),
    mkList([40, 40, 20], [0.0, 0.6, 0.0]),
    mkList([60, 20, 40], [0.0, 0.0, 0.0]),
    mkList([20, 40, 0],  [0.0, 0.0, 0.0])
  ]);
  assert.equal(super4.length, 3, 'blendMultiModelHourly must preserve all forecast hours');
  assert.equal(super4[0].block, 50, `Equal-weight 4-center blend of [80,40,60,20] must be 50%, got ${super4[0].block}%`);
  assert.equal(super4[0].clear, 50, 'clear must equal 100 - block');
  assert.equal(super4[1].block, 40, `Equal-weight 4-center blend of [60,40,20,40] must be 40%, got ${super4[1].block}%`);
  assert.equal(super4[1].precip, 0.6, 'blendMultiModelHourly must take conservative max precipitation across centers');

  // BMA primary-center emphasis shifts hour[0] toward primary model and decays smoothly by +6h
  const super4Bma = api.blendMultiModelHourly([
    mkList([80, 80, 80]),
    mkList([20, 20, 20]),
    mkList([20, 20, 20]),
    mkList([20, 20, 20])
  ], { bmaWeightPrimary: 0.7 });
  assert.ok(super4Bma[0].block > 50 && super4Bma[0].block < 75, `BMA primary weight 0.7 must lift hour[0] above equal mean 35% (got ${super4Bma[0].block}%)`);
  assert.ok(super4Bma[2].block < super4Bma[0].block, 'BMA primary weight must decay smoothly toward equal-weight mean with lead time');

  // (b) findNearestIntermagnetStation: global Southern Hemisphere, Greenland & Antarctica coverage (KAK ring-current station intentionally excluded)
  const qtn = api.findNearestIntermagnetStation(-45.0312, 168.6626); // Queenstown NZ -> EYR
  const hba = api.findNearestIntermagnetStation(-42.8821, 147.3272); // Hobart AU -> CNB
  const spk = api.findNearestIntermagnetStation(43.0618, 141.3545);  // Sapporo JP -> null (KAK 29.4° magLat is a Kyoto Dst station, not auroral electrojet)
  const nuuk = api.findNearestIntermagnetStation(64.1814, -51.6941); // Nuuk GL -> NAQ
  const sba = api.findNearestIntermagnetStation(-77.85, 166.78);     // Scott Base AQ -> SBA
  const eq = api.findNearestIntermagnetStation(0.0, 0.0);            // Equatorial Atlantic -> null
  assert.equal(qtn?.code, 'EYR', `Queenstown must match Eyrewell (EYR), got ${qtn?.code}`);
  assert.equal(hba?.code, 'CNB', `Hobart must match Canberra (CNB), got ${hba?.code}`);
  assert.equal(spk?.code, 'MMB', `Sapporo must match non-Dst Hokkaido Memambetsu (MMB), got ${spk?.code}`);
  assert.ok(api.INTERMAGNET_MAG_STATIONS.every(s => s.code !== 'KAK'), 'Low-lat Kyoto Dst station KAK must remain excluded');
  assert.equal(nuuk?.code, 'NAQ', `Nuuk must match Narsarsuaq (NAQ), got ${nuuk?.code}`);
  assert.equal(sba?.code, 'SBA', `McMurdo/Scott Base must match SBA, got ${sba?.code}`);
  assert.equal(eq, null, 'Location >1100km from any INTERMAGNET observatory must return null');

  // (c) parseIntermagnetIaga2002: DC-offset-invariant substorm bay detection + 99999 sentinel rejection + stale guard
  const lines = [
    ' Format                 IAGA-2002                                    |',
    ' Data Type              variation                                    |',
    ' Reported               HDZF                                         |',
    'DATE       TIME         DOY     EYRH      EYRD      EYRZ      EYRF   |'
  ];
  for (let k = 0; k < 60; k++) {
    const dt = new Date(nowMs - (59 - k) * 60000);
    const iso = dt.toISOString();
    // Inject missing 99999.00 sentinel on minute 57 & 88888.00 on minute 58 to test sentinel filtering
    let hVal = k < 42 ? 20850.00 : (20850.00 - ((k - 41) / 18) * 320);
    if (k === 57) hVal = 99999.00;
    if (k === 58) hVal = 88888.00;
    lines.push(`${iso.slice(0, 10)} ${iso.slice(11, 23)} 079  ${hVal.toFixed(2).padStart(9)}  120.00  -54000.00  58000.00`);
  }
  const parsed = api.parseIntermagnetIaga2002(lines.join('\n'), qtn, nowMs);
  assert.ok(parsed, 'Valid IAGA-2002 substorm bay feed must parse');
  assert.equal(parsed.source, 'INTERMAGNET');
  assert.equal(parsed.code, 'EYR');
  assert.ok(parsed.bayDropNt >= 280 && parsed.bayDropNt <= 340, `Expected ~320 nT substorm bay drop (ignoring 99999/88888 sentinels), got ${parsed.bayDropNt}`);
  assert.equal(parsed.active, true, '320 nT bay drop must trigger active=true');
  assert.equal(parsed.level, 'high', `320 nT bay drop must classify as high, got ${parsed.level}`);

  // Stale guard (>90 min old data must return null; hourly-batched EYR/SBA allowed up to <=90 min)
  const stale = api.parseIntermagnetIaga2002(lines.join('\n'), qtn, nowMs + 100 * 60000);
  assert.equal(stale, null, 'IAGA-2002 data older than 90 min must be rejected as stale');
});

test('83. v80 Real-World Human-Centered Scenarios: 4-Center Disagreement Honesty, Global Roadless Safety, Mid-Lat Storm Horizon & Extreme Cold Field Guard', () => {
  const nowMs = Date.parse('2026-03-20T22:00:00Z');
  const mkHrs = (blocks) => blocks.map((b, i) => ({ dtMs: nowMs + i * 3600000, block: b, clear: 100 - b }));

  // (a) 4-Center Disagreement Honesty: when best_match & ECMWF both say clear (15-20%) but UKMO & ICON say overcast (85-90%),
  //     evaluateMultiModelConsensus MUST flag low confidence (never hide 75% spread behind 2-model check!)
  const hiddenSplit = api.evaluateMultiModelConsensus([
    mkHrs([15, 15, 20]),
    mkHrs([20, 20, 20]),
    mkHrs([85, 85, 80]),
    mkHrs([90, 90, 85])
  ]);
  assert.ok(hiddenSplit && hiddenSplit.level === 'low' && hiddenSplit.diffPct >= 70 && hiddenSplit.modelCount === 4,
    `4-center split [15,20,85,90] must flag level=low with diffPct>=70, got ${JSON.stringify(hiddenSplit)}`);
  const expSplitEn = api.explainAuroraScore({
    lat: -45.03, lon: 168.66, cloudNow: 52, sunAlt: -20, bz: -6, speed: 500, kp: 4.5,
    usedMet: false, noaaOk: true, noaaLagMin: 5, cloudConsensus: hiddenSplit, lang: 'en'
  });
  assert.equal(expSplitEn.confidence.level, 'low', 'Hidden UKMO/ICON disagreement must downgrade confidence to low');

  // (b) Global Roadless Wilderness Guard: Svalbard, Greenland, Churchill, Stewart Island (and NEVER Iceland/Tromsø!)
  assert.equal(api.getRoadlessRegion(78.22, 15.63), 'svalbard');
  assert.equal(api.getRoadlessRegion(69.22, -51.10), 'greenland');      // Ilulissat
  assert.equal(api.getRoadlessRegion(64.18, -51.69), 'greenland');      // Nuuk
  assert.equal(api.getRoadlessRegion(58.77, -94.17), 'churchill');      // Churchill MB
  assert.equal(api.getRoadlessRegion(-46.90, 168.13), 'stewart-island'); // Oban, Stewart Island
  assert.equal(api.getRoadlessRegion(64.15, -21.94), null, 'Reykjavík Iceland has ring road and must NOT be marked roadless');
  assert.equal(api.getRoadlessRegion(69.65, 18.96), null, 'Tromsø Norway has road corridors and must NOT be marked roadless');

  // Churchill overcast + active storm must warn about polar bears / no highway out instead of telling tourist to drive
  const churchillAct = api.synthesizeTonightAction({
    lat: 58.77, lon: -94.17,
    sc: { total: 12, skyScore: 15, auroraScore: 70, darkScore: 100, isTooBright: false, outOfZone: null },
    dirResults: [
      { key: 'here', label: '📍 目前位置', avg3h: 85, isOcean: false, unavailable: false },
      { key: 'W', label: '往西 60 km', avg3h: 15, isOcean: false, unavailable: false, distKm: 60, isGeneric: true, maxWind3h: 4, maxPrecip3h: 0, temp: -18 }
    ],
    lang: 'en'
  });
  assert.ok(churchillAct.lead.includes('Churchill') && churchillAct.lead.includes('polar bear') && !churchillAct.title.includes('—'),
    `Churchill roadless guard must mention polar bear / no highway with zero em-dash, got: ${churchillAct.title} | ${churchillAct.lead}`);

  // (c) Mid-Latitude 'need-storm' Actionable 3-Night Horizon (storm forecast tomorrow vs quiet 3 nights)
  const scNeed = { total: 0, skyScore: 85, auroraScore: 10, darkScore: 100, isTooBright: false, outOfZone: 'need-storm', magLat: 54.5, neededKp: 5 };
  const ediUpcoming = api.synthesizeTonightAction({
    lat: 55.95, lon: -3.19, sc: scNeed, kp: 2.3,
    nights3: [
      { label: 'Tonight', maxKp: 2.7, kpAvailable: true, badge: 'Low' },
      { label: 'Tomorrow', maxKp: 6.0, kpAvailable: true, badge: 'Good' }
    ],
    lang: 'en'
  });
  assert.ok(ediUpcoming.lead.includes('Kp 6.0') && ediUpcoming.lead.includes('Tomorrow'),
    `Mid-lat user must be alerted when NOAA forecasts Kp 6.0 tomorrow, got: ${ediUpcoming.lead}`);
  const ediQuiet = api.synthesizeTonightAction({
    lat: 55.95, lon: -3.19, sc: scNeed, kp: 1.7,
    nights3: [
      { label: '今晚', maxKp: 2.3, kpAvailable: true, badge: '偏低' },
      { label: '明晚', maxKp: 2.7, kpAvailable: true, badge: '偏低' },
      { label: '後晚', maxKp: 2.0, kpAvailable: true, badge: '偏低' }
    ],
    lang: 'zh'
  });
  assert.ok(ediQuiet.lead.includes('暫時不用為極光熬夜'), `Quiet 3-night mid-lat forecast should let user sleep peacefully, got: ${ediQuiet.lead}`);

  // (d) Midnight Sun seasonal guidance + Daytime peak-hour cue
  const midSunEn = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96,
    sc: { total: 0, skyScore: 80, auroraScore: 40, darkScore: 0, isTooBright: true, outOfZone: null },
    darkWin: { state: 'midnight-sun' }, lang: 'en'
  });
  assert.ok(midSunEn.lead.includes('Queenstown') && !midSunEn.lead.includes('—'),
    `Northern midnight sun must mention Southern Hemisphere dark season with zero em-dash, got: ${midSunEn.lead}`);

  const dayPlanZh = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96,
    sc: { total: 0, skyScore: 20, auroraScore: 50, darkScore: 0, isTooBright: true, outOfZone: null },
    bestDark: { time: '01:00', clear: 82, score: 66 },
    darkWin: { state: 'twilight-wait', nextDarkHM: '17:30', darkInMin: 180 },
    lang: 'zh'
  });
  assert.ok(dayPlanZh.lead.includes('今晚有望放晴') && dayPlanZh.lead.includes('01:00'),
    `Daytime planner must surface exact peak dark hour 01:00, got: ${dayPlanZh.lead}`);

  // (e) Extreme Arctic Cold (-28C wind chill) practical field safety at GO time + Blizzard-blocked / Local-clearing Hero honesty
  const coldGoZh = api.synthesizeTonightAction({
    lat: 62.45, lon: -114.37,
    sc: { total: 74, skyScore: 90, auroraScore: 82, darkScore: 100, isTooBright: false, outOfZone: null, effKp: 4.5 },
    nowHour: { windChill: -28, temp: -22, windMs: 5, iceFogRisk: false },
    lang: 'zh'
  });
  assert.ok(coldGoZh.actionType === 'go' && coldGoZh.lead.includes('-28°C') && coldGoZh.lead.includes('電池'),
    `Extreme cold GO verdict must warn about frostbite & phone battery, got: ${coldGoZh.lead}`);

  const localClearAct = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96,
    sc: { total: 10, skyScore: 15, auroraScore: 72, darkScore: 100, isTooBright: false, outOfZone: null },
    dirResults: [
      { key: 'here', label: '📍 目前位置', avg3h: 85, isOcean: false, unavailable: false },
      { key: 'E', label: '往東 Skibotn', avg3h: 20, isOcean: false, unavailable: false, roadKm: 115, etaHours: 2, hereAtEtaAvg3h: 25, maxWind3h: 4, maxPrecip3h: 0, temp: -4 }
    ],
    lang: 'en'
  });
  assert.equal(localClearAct.actionType, 'wait', 'When local sky clears by driving ETA during active storm, Hero must advise waiting safely instead of driving');
  assert.ok(localClearAct.title.toLowerCase().includes('clearing soon') && !localClearAct.title.includes('—'),
    `Unexpected local-clearing Hero title: ${localClearAct.title}`);
});

test('84. v81 Midnight Stay-or-Sleep Advisor & Field Stability Contracts', () => {
  const clearFairSc = { total: 24, skyScore: 78, auroraScore: 28, darkScore: 100, isTooBright: false, outOfZone: null, effKp: 2.3 };
  const clearQuietSc = { total: 12, skyScore: 82, auroraScore: 14, darkScore: 100, isTooBright: false, outOfZone: null, effKp: 1.7 };

  // (a) Magnetotail loading under clear sky -> stay 30-45 min (prevents quitting 15 min before eruption!)
  const stayZh = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96, sc: clearQuietSc,
    substormPhase: { phase: 'loading', groundTriggered: false },
    lang: 'zh'
  });
  const stayEn = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96, sc: clearFairSc,
    substormPhase: { phase: 'loading', groundTriggered: false },
    lang: 'en'
  });
  assert.equal(stayZh.actionType, 'wait');
  assert.ok(stayZh.title.includes('30–45'), `Loading phase ZH must advise staying 30-45 min, got: ${stayZh.title}`);
  assert.ok(stayEn.title.includes('30 to 45 min') && !stayEn.title.includes('—') && !stayEn.lead.includes('—'),
    `Loading phase EN must advise staying with zero em-dash, got: ${stayEn.title} | ${stayEn.lead}`);

  // (b) Substorm recovery with NO fresh southward wave -> warm up or rest
  const fadeZh = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96, sc: clearQuietSc,
    substormPhase: { phase: 'recovery', groundTriggered: true },
    bal: { nextBz: 2.0, shockActive: false },
    lang: 'zh'
  });
  const fadeEn = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96, sc: clearFairSc,
    substormPhase: { phase: 'recovery', groundTriggered: true },
    bal: { nextBz: 1.5, shockActive: false },
    lang: 'en'
  });
  assert.equal(fadeZh.actionType, 'sleep');
  assert.ok(fadeZh.title.includes('尾聲') && fadeZh.lead.includes('取暖'), `Recovery ZH must advise warming up/resting, got: ${fadeZh.title}`);
  assert.ok(fadeEn.title.includes('fading') && !fadeEn.title.includes('—') && !fadeEn.lead.includes('—'),
    `Recovery EN must advise warming up with zero em-dash, got: ${fadeEn.title}`);

  // (c) Recovery WITH fresh southward solar wind wave (nextBz = -7.5 nT) -> MUST NOT tell user burst is over!
  const secondWaveEn = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96, sc: clearFairSc,
    substormPhase: { phase: 'recovery', groundTriggered: true },
    bal: { nextBz: -7.5, shockActive: false },
    lang: 'en'
  });
  assert.ok(!secondWaveEn.title.includes('fading'), `Fresh southward nextBz=-7.5 must NOT say burst is fading, got: ${secondWaveEn.title}`);
});

test('85. v82 Demand-Weighted Human-Utility Fixes (Fair-Tier Urban Glare, All-Overcast Honesty, On-Foot Mode) & SEO/GEO Closed Loop', async () => {
  const { buildHeroViewModel } = await import('../src/copy-formatters.js');

  // (a) Fair-tier (18-39) urban glare warning + stayAdvisor preservation in buildHeroViewModel
  const fairUrbanSc = { total: 28, skyScore: 80, auroraScore: 34, darkScore: 100, isTooBright: false, outOfZone: null, effKp: 2.3 };
  const urbanGlare = { level: 'strong', cityName: 'Reykjavík', escapeDir: 'north', escapeDirShort: '北', stormPierces: false };
  const vmGlareZh = buildHeroViewModel({
    pos: { lat: 64.15, lon: -21.94 }, sc: fairUrbanSc, kp: 2.3, mltNow: 23,
    act: { actionType: 'wait', title: '天空偏晴' }, urbanGlare, en: false
  });
  const vmGlareEn = buildHeroViewModel({
    pos: { lat: 64.15, lon: -21.94 }, sc: fairUrbanSc, kp: 2.3, mltNow: 23,
    act: { actionType: 'wait', title: 'Clear skies' }, urbanGlare, en: true
  });
  assert.ok(vmGlareZh.heroCue.includes('光害') || vmGlareZh.heroCue.includes('路燈'), `Fair-tier urban glare ZH must warn about city lights, got: ${vmGlareZh.heroCue}`);
  assert.ok(vmGlareEn.heroCue.includes('city lights') && !vmGlareEn.heroCue.includes('—'), `Fair-tier urban glare EN must warn about city lights with zero em-dash, got: ${vmGlareEn.heroCue}`);

  const vmStayEn = buildHeroViewModel({
    pos: { lat: 69.65, lon: 18.96 }, sc: fairUrbanSc, kp: 2.3, mltNow: 23,
    act: { actionType: 'wait', stayAdvisor: 'loading', title: 'Geomagnetic energy building: worth staying 30 to 45 min' },
    urbanGlare, en: true
  });
  assert.ok(vmStayEn.heroCue.includes('30 to 45 min') && vmStayEn.heroCue.includes('city lights'),
    `buildHeroViewModel must preserve stayAdvisor in heroCue, got: ${vmStayEn.heroCue}`);

  // (b) All-overcast active storm -> honest Hero copy instead of dead-end "Find clear skies"
  const allOvcAct = api.synthesizeTonightAction({
    lat: 55.95, lon: -3.19,
    sc: { total: 8, skyScore: 15, auroraScore: 70, darkScore: 100, isTooBright: false, outOfZone: null },
    dirResults: [
      { key: 'here', label: '📍 目前位置', avg3h: 85, isOcean: false, unavailable: false },
      { key: 'N', label: '往北', avg3h: 82, isOcean: false, unavailable: false, roadKm: 60, maxWind3h: 5, maxPrecip3h: 0, temp: 2 }
    ],
    lang: 'zh'
  });
  assert.ok(allOvcAct.title.includes('周邊同樣多雲') && !allOvcAct.lead.includes('找晴空'),
    `All-overcast active storm must give honest Hero advice instead of dead-end CTA, got: ${allOvcAct.title} | ${allOvcAct.lead}`);

  // (c) On-foot travelMode suppresses 60 km driving prompts in both synthesizeTonightAction and summarizeCompass
  const footDirs = [
    { key: 'here', label: '📍 目前位置', avg3h: 88, isOcean: false, unavailable: false },
    { key: 'E', label: '往東 Skibotn', avg3h: 12, isOcean: false, unavailable: false, roadKm: 115, maxWind3h: 4, maxPrecip3h: 0, temp: -4 }
  ];
  const footAct = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96,
    sc: { total: 10, skyScore: 12, auroraScore: 72, darkScore: 100, isTooBright: false, outOfZone: null },
    dirResults: footDirs, travelMode: 'foot', lang: 'en'
  });
  assert.equal(footAct.actionType, 'wait', 'On-foot mode must not issue a drive actionType');
  assert.ok(footAct.lead.includes('On foot') && !footAct.title.includes('drive'), `Unexpected foot-mode Hero copy: ${footAct.title} | ${footAct.lead}`);
  const footComp = api.summarizeCompass(footDirs, 'zh', { travelMode: 'foot' });
  assert.equal(footComp.good, false);
  assert.ok(footComp.footMode && footComp.text.includes('無車步行'), `Unexpected foot-mode compass summary: ${footComp.text}`);

  // (d) SEO/GEO static SSR & ohwhatif.com closed loop + IndexNow workflow integrity
  const verifHtml = fs.readFileSync(path.join(ROOT, 'verification/index.html'), 'utf8');
  assert.ok(!verifHtml.includes('Loading live scorecard'), 'verification/index.html must contain static SSR numbers instead of Loading placeholder');
  const tromsoHtml = fs.readFileSync(path.join(ROOT, 'spots/tromso/index.html'), 'utf8');
  assert.ok(!tromsoHtml.includes('Loading live sky'), 'spots/tromso/index.html must not contain Loading live sky placeholder');
  assert.ok(tromsoHtml.includes('https://ohwhatif.com/aurora-tonight/tromso/'), 'Spot page must link to EN ohwhatif.com 24h hourly table');
  assert.ok(tromsoHtml.includes('https://ohwhatif.com/zh/aurora-tonight/tromso/'), 'Spot page must link to ZH ohwhatif.com 24h hourly table');
  assert.ok(tromsoHtml.includes('https://ohwhatif.com/aurora-guide/') && tromsoHtml.includes('https://ohwhatif.com/zh/aurora-guide/'), 'Spot page must link to EN & ZH 2026 forecast guides');
  const sitemapXml = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  assert.ok(!sitemapXml.includes('<lastmod>2026-11-26</lastmod>'), 'sitemap.xml lastmod must be dynamically updated beyond 2026-11-26');
  const wfYml = fs.readFileSync(path.join(ROOT, '.github/workflows/daily-verification.yml'), 'utf8');
  assert.ok(wfYml.includes('https://api.indexnow.org/indexnow') && wfYml.includes('4f9b2c8e1a6d4370b5c9e2f8a1d3076e'), 'daily-verification.yml must include IndexNow notification');
});

test('86. v83 Earth Science Peer-Review Root-Cause Fixes (XYZF Declination Rotation, Mid-Lat MPB & Sq Guard, 24h Baseline, Mid-Cloud Alignment, Scorecard Rigor)', () => {
  const nowMs = Date.parse('2026-12-06T00:15:00Z'); // 00:15 UTC midnight boundary!

  // (a) Scott Base (SBA, X0=-9270, Y0=+10057, D ≈ +133°): XYZF westward electrojet weakens |H| by -300 nT
  //     -> X rises (+203 nT) and Y drops (-221 nT); naive p[3] X-only parser would INVERT sign!
  const sba = api.findNearestIntermagnetStation(-77.85, 166.78);
  const h0 = Math.hypot(-9270, 10057);
  const ux = -9270 / h0, uy = 10057 / h0;
  const sbaLines = [
    ' Format                 IAGA-2002                                    |',
    ' Reported               XYZF                                         |',
    'DATE       TIME         DOY     SBAX      SBAY      SBAZ      SBAF   |'
  ];
  // 20 hours of data: quiet for first 16h, then sustained 4h -300 nT storm (proves 24h baseline resists 4h storm!)
  for (let m = 0; m < 1200; m += 2) {
    const dt = new Date(nowMs - (1198 - m) * 60000);
    const iso = dt.toISOString();
    const dH = m >= 960 ? -300 : 0; // Last 4 hours sustained -300 nT along geomagnetic north
    const x = -9270 + dH * ux;
    const y = 10057 + dH * uy;
    sbaLines.push(`${iso.slice(0, 10)} ${iso.slice(11, 23)} 340 ${x.toFixed(2).padStart(9)} ${y.toFixed(2).padStart(9)} -60673.67 62195.55`);
  }
  const sbaParsed = api.parseIntermagnetIaga2002(sbaLines.join('\n'), sba, nowMs);
  assert.ok(sbaParsed, 'SBA 20h XYZF feed must parse cleanly');
  assert.equal(sbaParsed.reportedFormat, 'XYZF');
  assert.ok(sbaParsed.baselineHours >= 19, `Must preserve >=19h quiet baseline, got ${sbaParsed.baselineHours}h`);
  assert.ok(sbaParsed.bayDropNt >= 270 && sbaParsed.bayDropNt <= 320, `SBA declination-rotated bayDropNt must be ~300 nT (NOT inverted 0!), got ${sbaParsed.bayDropNt}`);
  assert.equal(sbaParsed.active, true);
  assert.equal(sbaParsed.level, 'high');

  // (b) Mid-latitude Eyrewell (EYR, regime='midlat-mpb'):
  //     (i) Rapid +130 nT Mid-Latitude Positive Bay (MPB) in XYZF MUST trigger active=true with bayPolarity='positive-mpb'
  const eyr = api.findNearestIntermagnetStation(-43.474, 172.393);
  const eyrH0 = Math.hypot(19054, 8546);
  const eux = 19054 / eyrH0, euy = 8546 / eyrH0;
  const eyrMpb = [
    ' Format                 IAGA-2002                                    |',
    ' Reported               XYZF                                         |',
    'DATE       TIME         DOY     EYRX      EYRY      EYRZ      EYRF   |'
  ];
  for (let m = 0; m < 240; m++) {
    const dt = new Date(nowMs - (239 - m) * 60000);
    const iso = dt.toISOString();
    const dH = m >= 210 ? ((m - 209) / 30) * 130 : 0; // Rapid +130 nT positive MPB over 30 min
    const x = 19054 + dH * eux, y = 8546 + dH * euy;
    eyrMpb.push(`${iso.slice(0, 10)} ${iso.slice(11, 23)} 340 ${x.toFixed(2).padStart(9)} ${y.toFixed(2).padStart(9)} -53160.83 57120.89`);
  }
  const mpbRes = api.parseIntermagnetIaga2002(eyrMpb.join('\n'), eyr, nowMs);
  assert.ok(mpbRes && mpbRes.active && mpbRes.bayPolarity === 'positive-mpb' && mpbRes.bayDropNt >= 110,
    `Mid-lat EYR positive MPB (+130 nT) must trigger active=true & positive-mpb, got ${JSON.stringify(mpbRes)}`);

  //     (ii) Slow 12-hour diurnal Sq tide (+45 nT peak-to-peak over 6h) MUST NOT false-trigger mid-lat EYR!
  const eyrSq = [
    ' Format                 IAGA-2002                                    |',
    ' Reported               XYZF                                         |',
    'DATE       TIME         DOY     EYRX      EYRY      EYRZ      EYRF   |'
  ];
  for (let m = 0; m < 720; m += 2) {
    const dt = new Date(nowMs - (718 - m) * 60000);
    const iso = dt.toISOString();
    const dH = 45 * Math.sin((m / 720) * Math.PI); // Slow quiet-day Sq sinusoid (<=0.2 nT/min)
    const x = 19054 + dH * eux, y = 8546 + dH * euy;
    eyrSq.push(`${iso.slice(0, 10)} ${iso.slice(11, 23)} 340 ${x.toFixed(2).padStart(9)} ${y.toFixed(2).padStart(9)} -53160.83 57120.89`);
  }
  const sqRes = api.parseIntermagnetIaga2002(eyrSq.join('\n'), eyr, nowMs);
  assert.ok(sqRes && !sqRes.active && sqRes.level === 'quiet',
    `Slow 12h diurnal Sq tide (+45 nT) must remain quiet at EYR, got active=${sqRes?.active} level=${sqRes?.level} bay=${sqRes?.bayDropNt}`);

  // (c) Mid-cloud optical operator alignment: METAR OVC100 (10,000 ft) == computeEffectiveCloud(0, 100, 0) == 100%
  const ovcMid = api.parseMetarSkyCover(['OVC'], [10000], '', 'ENTC 060020Z 18005KT 9999 OVC100 M03/M06 Q1010');
  const nwpMid = api.computeEffectiveCloud(0, 100, 0, 0, 100, 0);
  assert.equal(ovcMid?.effCloud, 100, `METAR mid-level OVC100 must yield effCloud=100 matching NWP operator, got ${ovcMid?.effCloud}`);
  assert.equal(ovcMid?.effCloud, nwpMid, 'parseMetarSkyCover and computeEffectiveCloud must share identical mid-cloud weight (1.00)');

  // (d) Verification scorecard hygiene checks (AviationWeather branch preserves engineVersion, matched-cohort OI, >=10 episodes, PR-AUC)
  const scSrc = fs.readFileSync(path.join(ROOT, 'scripts/generate-verification-scorecard.mjs'), 'utf8');
  assert.ok(scSrc.includes('oiMatchedLayeredMaePct') && scSrc.includes('allSkyOiMaePct'), 'Scorecard must compute strictly matched-cohort OI & all-sky MAE');
  assert.ok(scSrc.includes('countIndependentEpisodes') && scSrc.includes('l1IndependentEpisodes < 10'), 'Scorecard must enforce >=10 independent Hp30 episodes guard');
  assert.ok(scSrc.includes('calcPrAuc') && scSrc.includes('l1PrAuc'), 'Scorecard must compute PR-AUC alongside ROC-AUC');
  assert.ok(scSrc.includes("f0?.model !== 'met_meps'"), 'Scorecard must never apply Open-Meteo runningBias6h cross-model onto Nordic MEPS');
  const awBlock = scSrc.slice(scSrc.indexOf('awHistByIcao.get(it.icao)'), scSrc.indexOf('if (needIemItems.length)'));
  assert.ok(awBlock.includes('engineVersion: it.engineVersion') && awBlock.includes('runningBias6h: it.runningBias6h'),
    'AviationWeather grading branch must preserve engineVersion and runningBias6h');
});

test('87. v84 100k-Session Mega Global UX Stress Fixes (Zero undefined Leak, Fair Clear-Sky Glare Cue, Low-Score Go Guard, Stale Mid-Lat Confidence & Pre-Dawn Offline Daylight Gate)', async () => {
  const { buildHeroViewModel } = await import('../src/copy-formatters.js');
  const { hydrateOfflineState, buildSwrPayload } = await import('../src/storage.js');

  // (a) Sleep Hero cue must fall back to futureBest.label (NEVER emit literal "undefined" when dayLabel is absent!)
  const sleepVmZh = buildHeroViewModel({
    pos: { lat: 78.22, lon: 15.63 },
    sc: { total: 1, skyScore: 28, auroraScore: 5, darkScore: 100, isTooBright: false, outOfZone: null },
    kp: 0.4, mltNow: 23,
    act: { actionType: 'sleep', title: '目前機率偏低，建議先休息' },
    localizedNights3: [
      { label: '今晚', tone: '', bestNightScore: 5 },
      { label: '明晚', tone: 'good', bestNightScore: 58 }
    ],
    en: false
  });
  assert.ok(!sleepVmZh.heroCue.includes('undefined') && sleepVmZh.heroCue.includes('明晚'),
    `Sleep Hero cue must never leak undefined, got: ${sleepVmZh.heroCue}`);

  // (b) Fair-tier (18-39) clear-sky + actionType='go' in strong urban glare must NOT say "watch for cloud gaps" and MUST warn about city lights
  const fairClearGoEn = buildHeroViewModel({
    pos: { lat: -37.81, lon: 144.96 },
    sc: { total: 35, skyScore: 66, auroraScore: 55, darkScore: 100, isTooBright: false, outOfZone: null, magLat: -46.8 },
    kp: 5.8, mltNow: 23,
    act: { actionType: 'go', title: 'Clear skies — worth keeping watch' },
    urbanGlare: { level: 'strong', stormPierces: false, cityName: 'Melbourne' },
    en: true
  });
  assert.ok(!/cloud gaps/i.test(fairClearGoEn.heroCue) && /city lights/i.test(fairClearGoEn.heroCue),
    `Clear-sky Fair-tier go must warn about city lights instead of cloud gaps, got: ${fairClearGoEn.heroCue}`);

  // (c) Low-score (<18) twilight/overcast active magnetometer must NOT issue actionType='go' or dead-end Find clear skies when all corridors overcast
  const lowDuskAct = api.synthesizeTonightAction({
    lat: 59.91, lon: 10.75,
    sc: { total: 10, skyScore: 34, auroraScore: 72, darkScore: 25, isTooBright: false, outOfZone: null, grade: '⚡ 雲縫極光' },
    fmiMag: { active: true, level: 'high', bayDropNt: 220 },
    dirResults: [
      { key: 'here', label: '📍 目前位置', avg3h: 66, isOcean: false, unavailable: false },
      { key: 'N', label: '往北', avg3h: 82, isOcean: false, unavailable: false, roadKm: 60, maxWind3h: 4, maxPrecip3h: 0, temp: -2 }
    ],
    lang: 'en'
  });
  assert.notEqual(lowDuskAct.actionType, 'go', 'Score < 18 must never issue actionType=go even during active magnetometer');
  assert.ok(/also overcast/i.test(lowDuskAct.title), `All-overcast active storm (skyScore=34) must report nearby areas also overcast, got: ${lowDuskAct.title}`);

  // (d) Mid-lat need-storm with stale NOAA (>45m lag) must downgrade confidence to medium (sat-lag), NOT high (latitude-gate)
  const expStaleMid = api.explainAuroraScore({
    lat: 51.18, lon: -115.57, cloudNow: 15, sunAlt: -25, bz: 1.0, speed: 360, kp: 1.3,
    usedMet: false, noaaOk: true, noaaLagMin: 110, lang: 'en'
  });
  assert.equal(expStaleMid.confidence.level, 'medium', `Mid-lat need-storm with 110m NOAA lag must downgrade confidence to medium, got ${expStaleMid.confidence.level}`);

  // (e) Offline cache aged 25 min (<45m) crossing sunrise MUST immediately zero out stale nighttime aurora score!
  const pos = { name: 'Oslo', nameEn: 'Oslo', lat: 59.9139, lon: 10.7522, tz: 'Europe/Oslo' };
  // Find exact minute where sun crosses from <-4° (dark) to >-3.5° (daylight) in Oslo on Feb 14, 2026
  const preDawnMs = Date.UTC(2026, 1, 14, 6, 20, 0);
  const postDawnMs = preDawnMs + 25 * 60000; // Only 25 minutes later (< 45m shift threshold!)
  const sunBefore = api.computeSolarElevation(new Date(preDawnMs), pos.lat, pos.lon);
  const sunAfter = api.computeSolarElevation(new Date(postDawnMs), pos.lat, pos.lon);
  assert.ok(sunBefore < -4 && sunAfter > -3.5, `Test setup must cross -4° dawn: before=${sunBefore.toFixed(2)}°, after=${sunAfter.toFixed(2)}°`);
  const hereHrs = Array.from({ length: 6 }, (_, h) => {
    const dt = new Date(preDawnMs + h * 3600000);
    return { dtMs: dt.getTime(), time: dt.toISOString().slice(11, 16), block: 10, clear: 90, temp: -3, windMs: 3, precip: 0 };
  });
  const snap = {
    pos, kp: 6.0, bz: -12, speed: 600, ovation: 65, hpiGw: 70,
    bal: { etaMin: 40, nowBz: -12, nextBz: -12, energy120: [70], arrivingIdx: 0 },
    sc: api.computeAuroraScore({ lat: pos.lat, lon: pos.lon, cloudNow: 10, sunAlt: sunBefore, bz: -12, speed: 600, kp: 6.0 }),
    scNext: api.computeAuroraScore({ lat: pos.lat, lon: pos.lon, cloudNow: 10, sunAlt: sunAfter, bz: -12, speed: 600, kp: 6.0 }),
    hereHrs, dirResults: [], nights3: [], multiDayPts: [], kpForecast: [], mltNow: 7, sunAltNow: sunBefore, moon: { effMoonPct: 0 }
  };
  const payload = buildSwrPayload({ pos, lang: 'en', posName: 'Oslo', snapshot: snap, verdict: { title: 't', lead: 'l' }, skySub: '', aurSub: '', darkSub: '' });
  payload.ts = preDawnMs;
  const hyd = hydrateOfflineState(payload, pos, postDawnMs);
  assert.ok(hyd && hyd.renderState.sc.total === 0 && hyd.renderState.sc.isTooBright === true,
    `Pre-dawn (<45m) offline cache crossing sunrise must zero out score, got total=${hyd?.renderState?.sc?.total}, sunAlt=${hyd?.renderState?.sunAltNow}`);
});

test('88. v85 Pure-L1 O\'Brien-McPherron (2000) Ring-Current Dst* ODE: Analytical Invariance, Ballistic Integration, Mid-Lat Fallback & Arctic Non-Interference', () => {
  // (a) Analytical exponential integrator invariance: 60 x 1-minute steps === 1 x 1-hour step (machine precision)
  const oneHour = api.computeBurtonDstStep(-30, 580, -10, 1);
  let sixtyMin = -30;
  for (let m = 0; m < 60; m++) sixtyMin = api.computeBurtonDstStep(sixtyMin, 580, -10, 1 / 60);
  assert.ok(Math.abs(oneHour - sixtyMin) < 1e-9, `1h step (${oneHour}) must equal 60x1m steps (${sixtyMin})`);
  assert.ok(oneHour < -45, `Sustained V=580 Bz=-10 must deepen Dst* below -45 nT, got ${oneHour}`);
  const quietDecay = api.computeBurtonDstStep(-100, 380, 2, 1);
  assert.ok(quietDecay > -100 && quietDecay < -80, `Northward Bz must decay Dst* smoothly over ~7.7h tau, got ${quietDecay}`);

  // (b) computeBallisticCoupling: short <6h series returns null (prevents un-spun-up bias); >=6h storm integrates causal nowDstStarL1 & nextDstStarL1
  const nowMs = Date.UTC(2026, 2, 20, 22, 0, 0);
  const shortMag = Array.from({ length: 120 }, (_, i) => ({
    time_tag: new Date(nowMs - (120 - i) * 60000).toISOString(), bz: -10, by: 2
  }));
  const balShort = api.computeBallisticCoupling(shortMag, 550, nowMs);
  assert.equal(balShort.nowDstStarL1, null, 'Short 2h L1 series (<6h) must keep nowDstStarL1=null');

  const stormMag = Array.from({ length: 600 }, (_, i) => ({
    time_tag: new Date(nowMs - (600 - i) * 60000).toISOString(),
    bz: i < 540 ? -11 : -2, by: 3
  }));
  const balStorm = api.computeBallisticCoupling(stormMag, 560, nowMs);
  assert.ok(Number.isFinite(balStorm.nowDstStarL1) && balStorm.nowDstStarL1 < -80,
    `9h sustained Bz=-11 V=560 storm must deepen nowDstStarL1 < -80 nT, got ${balStorm.nowDstStarL1}`);
  assert.ok(Number.isFinite(balStorm.nextDstStarL1) && balStorm.nextDstStarL1 > balStorm.nowDstStarL1,
    `Recent Bz=-2 recovery at L1 must make nextDstStarL1 (${balStorm.nextDstStarL1}) slightly less negative than Earth-arriving nowDstStarL1 (${balStorm.nowDstStarL1})`);

  // (c) High-latitude Arctic oval (Alta neededKp < 2.5): estDstStar MUST have zero interference (preserves #1 AE/Kp skill!)
  const altaBase = {
    lat: 69.97, lon: 23.27, cloudNow: 0, sunAlt: -20, bz: -4, speed: 500, kp: 0,
    ovation: null, newell: 6000, preconditionedNewell60: 5000, preconditionedNewell360: 4000,
    preconditionedNewell720: 3500, sigmaB: 2.0, pdyn: 2.5, dst: null, mlt: 0
  };
  assert.equal(
    api.computeAuroraScore({ ...altaBase, estDstStar: null }).total,
    api.computeAuroraScore({ ...altaBase, estDstStar: -180 }).total,
    'Arctic oval (Alta) must be 100% invariant to estDstStar'
  );

  // (d) Mid-latitude Oslo pure-L1 fallback: suppresses brief 1h non-storm blip, tracks deep ring-current storm,
  //     and keeps moderate storm dead recovery below Green (>=40) alert threshold
  const osloBlip = api.computeAuroraScore({
    lat: 59.91, lon: 10.75, cloudNow: 0, sunAlt: -20, bz: -8, speed: 600, kp: 0,
    ovation: null, newell: 14000, preconditionedNewell60: 7000, preconditionedNewell360: 3000,
    preconditionedNewell720: 2000, sigmaB: 2.0, pdyn: 3.0, dst: null, estDstStar: -12, mlt: 0
  });
  const osloStorm = api.computeAuroraScore({
    lat: 59.91, lon: 10.75, cloudNow: 0, sunAlt: -20, bz: -8, speed: 600, kp: 0,
    ovation: null, newell: 14000, preconditionedNewell60: 12000, preconditionedNewell360: 11000,
    preconditionedNewell720: 9500, sigmaB: 3.5, pdyn: 4.5, dst: null, estDstStar: -135, mlt: 0
  });
  const osloModRec = api.computeAuroraScore({
    lat: 59.91, lon: 10.75, cloudNow: 0, sunAlt: -20, bz: 3, speed: 420, kp: 0,
    ovation: null, newell: 200, preconditionedNewell60: 500, preconditionedNewell360: 3000,
    preconditionedNewell720: 4500, sigmaB: 0.5, pdyn: 2.0, dst: null, estDstStar: -70, mlt: 0
  });
  assert.ok(osloStorm.total >= 65 && osloStorm.total > osloBlip.total + 30,
    `Oslo intense Dst*=-135 storm (${osloStorm.total}) must cleanly separate from brief Dst*=-12 blip (${osloBlip.total})`);
  assert.ok(osloModRec.total < 40,
    `Oslo moderate-storm dead recovery (Dst*=-70, Bz=+3) must never trigger Green >=40 alert, got ${osloModRec.total}`);

  // (e) Live observed Kyoto/MHD dst precedence: when dst !== null, estDstStar must not override observed Dst
  const withLiveDst = api.computeAuroraScore({
    lat: 55.95, lon: -3.19, cloudNow: 0, sunAlt: -20, bz: 6.0, speed: 380, kp: 1.5, ovation: 1,
    newell: 300, preconditionedNewell60: 400, pdyn: 1.5, dst: -110, estDstStar: -180, mlt: 0
  });
  assert.equal(withLiveDst.total, 0, 'Live observed Dst dead-recovery guard must take strict precedence over estDstStar');
});

test('89. v86 VLM Red-Team Breaches: NOAA Blind Honesty, Midnight-Sun Zero Em-Dash, South Compass Clearance & Verification Honesty', () => {
  // (a) explainAuroraScore: total NOAA blind outage downgrades to LOW confidence, while partial stale telemetry stays MEDIUM
  const blindExpEn = api.explainAuroraScore({
    lat: 69.65, lon: 18.96, cloudNow: 10, sunAlt: -20,
    bz: null, speed: null, kp: null, ovation: null, hpiGw: null,
    noaaOk: false, usedMet: true, lang: 'en'
  });
  assert.equal(blindExpEn.confidence.level, 'low', 'Total NOAA 503 outage must downgrade confidence to low');
  assert.match(blindExpEn.confidence.badgeText, /low/i);

  const partialExpEn = api.explainAuroraScore({
    lat: 69.65, lon: 18.96, cloudNow: 10, sunAlt: -20,
    bz: -4, speed: 460, kp: 3.3, ovation: 30, hpiGw: null,
    noaaOk: false, usedMet: true, lang: 'en'
  });
  assert.equal(partialExpEn.confidence.level, 'medium', 'Partial fallback with valid Kp/Bz telemetry keeps medium confidence');

  // (b) buildHeroViewModel: total NOAA outage on clear sky MUST NOT falsely claim "Quiet Geomagnetic Activity"
  const scBlind = api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 10, sunAlt: -20, bz: null, speed: null, kp: null, ovation: null });
  const vmEn = copyFmt.buildHeroViewModel({ pos: { lat: 69.65, lon: 18.96 }, sc: scBlind, kp: null, noaaBlind: true, en: true });
  const vmZh = copyFmt.buildHeroViewModel({ pos: { lat: 69.65, lon: 18.96 }, sc: scBlind, kp: null, noaaBlind: true, en: false });
  assert.match(vmEn.headline, /NOAA Feed Offline/i);
  assert.ok(!/quiet/i.test(vmEn.headline), `NOAA blind headline must never claim Quiet: ${vmEn.headline}`);
  assert.match(vmZh.headline, /NOAA/);
  assert.ok(!vmZh.headline.includes('極光活動偏弱'), `NOAA blind zh headline must never claim quiet aurora: ${vmZh.headline}`);

  // (c) formatWavePeakSummary: midnight-sun copy has zero em-dash and never says "check back after dark"
  const dayHrs = Array.from({ length: 12 }, (_, i) => ({ time: `${String(i).padStart(2, '0')}:00`, isDay: true, score: 0, clear: 90, block: 10 }));
  const msEn = copyFmt.formatWavePeakSummary({ vis: dayHrs, bestInVis: null, darkState: 'midnight-sun', en: true });
  const msZh = copyFmt.formatWavePeakSummary({ vis: dayHrs, bestInVis: null, darkState: 'midnight-sun', en: false });
  assert.ok(!msEn.includes('—'), `EN midnight-sun wave summary must never use em-dash: ${msEn}`);
  assert.ok(/midnight sun/i.test(msEn) && !/after dark/i.test(msEn), `EN midnight-sun wave summary mismatch: ${msEn}`);
  assert.match(msZh, /極晝/);

  // (d) formatHourScrubDetail: noaaBlind never displays fake ~Kp 0.0
  const scrubEn = copyFmt.formatHourScrubDetail({
    h: { isDay: false, score: 2, clear: 90, dark: 100, temp: -4, windChill: -4, windMs: 2, kpFc: null, isTrend: false },
    idx: 0, tStr: '22:00', fmtTempFn: t => `${t}°C`, tierWord: 'Low', scCol: 'var(--muted)', noaaBlind: true, en: true
  });
  assert.ok(/NOAA offline/i.test(scrubEn.plainText) && !/Kp 0\.0/i.test(scrubEn.plainText),
    `Hour scrub during NOAA blind must not fabricate Kp 0.0: ${scrubEn.plainText}`);

  // (e) buildCompassRadarSVG: South beacon label pill must stay >= 20px above the S compass letter (y=311)
  const southDirs = [
    { key: 'here', label: 'Here', avg3h: 40, isOcean: false, distKm: 0, lat: 69.65, lon: 18.96 },
    { key: 'S', label: 'Balsfjord', avg3h: 97, isOcean: false, distKm: 45, lat: 69.25, lon: 18.96, maxWind3h: 14 },
    { key: 'N', label: 'Kvaløya', avg3h: 20, isOcean: false, distKm: 35, lat: 69.95, lon: 18.96 }
  ];
  const radarSvg = api.buildCompassRadarSVG(southDirs, 'en', { lat: 69.65, lon: 18.96 });
  assert.ok(radarSvg.includes('y="311"'), 'South compass marker should sit at y=311 for clean pill clearance');
  const balsMatch = /<rect[^>]*y="([0-9.]+)"[^>]*height="30"[^>]*\/>\s*<text[^>]*>Balsfjord/.exec(radarSvg);
  assert.ok(balsMatch && Number(balsMatch[1]) + 30 <= 290, `South beacon pill bottom must clear S label (y=311), got y=${balsMatch?.[1]}`);

  // (f) verification/index.html & spot-live.js honesty guards
  const verHtml = fs.readFileSync(path.join(ROOT, 'verification/index.html'), 'utf8');
  assert.ok(!verHtml.includes('Independent Zero-Fitting Verification'), 'verification/index.html must not claim stale Zero-Fitting headline');
  assert.ok(!verHtml.includes('ROC 0.902'), 'verification/index.html must not carry stale ROC 0.902 copy');
  assert.ok(verHtml.includes('0.9641') && verHtml.includes('0.9979'), 'verification/index.html must cite current v85 untouched 10-year metrics');

  const spotLiveJs = fs.readFileSync(path.join(ROOT, 'src/spot-live.js'), 'utf8');
  assert.ok(!/kp\s*\?\?\s*2/.test(spotLiveJs), 'spot-live.js must not fabricate fake Kp 2 when NOAA Kp is offline');

  // (g) scoreHourlyForecast + summarize3NightOutlook: missing NOAA Kp must keep kpFc=null & kpAvailable=false (no fake Kp 0.0)
  const baseMs = Date.UTC(2026, 10, 25, 20, 0, 0);
  const rawHrs = Array.from({ length: 12 }, (_, h) => ({
    dtMs: baseMs + h * 3600000, time: `${String((20 + h) % 24).padStart(2, '0')}:00`,
    clear: 85, block: 15, sunAlt: -20, isDay: false, temp: -5, windMs: 3, precip: 0
  }));
  const blindScored = api.scoreHourlyForecast12(rawHrs, {
    lat: 69.65, lon: 18.96, kpForecast: [], fallbackKp: null, predKp1h: null, bz: null, speed: null, ovation: null
  });
  assert.equal(blindScored.hours[0].kpFc, null, 'Total NOAA outage must preserve kpFc=null instead of 0');
  const blindN3 = api.summarize3NightOutlook({
    cloudPoints: rawHrs, kpForecast: [], currentKp: null, lat: 69.65, lon: 18.96, timeZone: 'Europe/Oslo',
    nowDate: new Date(baseMs), chartHours: blindScored.hours
  });
  assert.equal(blindN3[0].kpAvailable, false, 'Tonight outlook must mark kpAvailable=false when all NOAA Kp feeds are offline');
});

test('90. v87 Physics-Ceiling Field UX: Honest Sky Range, 1-Tap Local Cloudy Rescue, Clock Anchors, Fair 3s Photo Check, Universal Glare Guard & Offline Corridor Survival', () => {
  // (a) computeHeroSkyRange: surfaces honest range on >=25% model split or >=35% ensemble spread; suppresses when METAR-calibrated
  const splitRange = copyFmt.computeHeroSkyRange({ cloudConsensus: { metAvg3h: 18, omAvg3h: 82, diffPct: 64 }, metarCalibrated: false });
  assert.deepEqual(splitRange, { lo: 18, hi: 82, spread: 64, source: 'models' });
  assert.equal(copyFmt.computeHeroSkyRange({ cloudConsensus: { metAvg3h: 18, omAvg3h: 82, diffPct: 64 }, metarCalibrated: true }), null,
    'Fresh nearby METAR observation should override model-split range');
  const ensRange = copyFmt.computeHeroSkyRange({ nowHour: { clearLow: 25, clearHigh: 72 }, metarCalibrated: false });
  assert.deepEqual(ensRange, { lo: 25, hi: 72, spread: 47, source: 'ensemble' });

  // (b) buildHeroViewModel: 1-tap local cloudy override turns false-clear into instant escape guidance
  const scClear = api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 15, sunAlt: -20, bz: -8, speed: 550, kp: 4.5, ovation: 55 });
  const lcZh = copyFmt.buildHeroViewModel({
    pos: { lat: 69.65, lon: 18.96 }, sc: scClear, kp: 4.5,
    localCloudyOverride: true, escapeSummary: { label: '往東南 Skibotn', clear3h: 84 }, en: false
  });
  const lcEn = copyFmt.buildHeroViewModel({
    pos: { lat: 69.65, lon: 18.96 }, sc: scClear, kp: 4.5,
    localCloudyOverride: true, escapeSummary: { label: 'SE Skibotn', clear3h: 84 }, en: true
  });
  assert.match(lcZh.headline, /陰天/);
  assert.ok(lcZh.heroCue.includes('Skibotn') && lcZh.heroCue.includes('84%'));
  assert.match(lcEn.headline, /Marked Cloudy/i);
  assert.ok(!`${lcEn.headline} ${lcEn.heroCue} ${lcEn.heroSub}`.includes('—'), 'EN local cloudy override must have zero em-dashes');

  // (c) buildHeroViewModel: wide model split caution & Fair-tier 3s grey-cloud phone test
  const splitVmZh = copyFmt.buildHeroViewModel({
    pos: { lat: 69.65, lon: 18.96 }, sc: scClear, kp: 4.5, skyRange: splitRange, act: { actionType: 'go', title: 'go' }, en: false
  });
  assert.match(splitVmZh.heroSub, /落差大|實拍/);
  const scFair = { total: 26, skyScore: 80, auroraScore: 30, darkScore: 95, isTooBright: false, outOfZone: null, neededKp: 1.0, magLat: 66.5 };
  const fairVmZh = copyFmt.buildHeroViewModel({ pos: { lat: 69.65, lon: 18.96 }, sc: scFair, kp: 2.0, act: { actionType: 'go', title: 'go' }, en: false });
  const fairVmEn = copyFmt.buildHeroViewModel({ pos: { lat: 69.65, lon: 18.96 }, sc: scFair, kp: 2.0, act: { actionType: 'go', title: 'go' }, en: true });
  assert.ok(fairVmZh.heroSub.includes('灰雲') && fairVmZh.heroSub.includes('3 秒'), `Fair ZH heroSub must warn about grey-cloud 3s test: ${fairVmZh.heroSub}`);
  assert.ok(fairVmEn.heroSub.includes('gray cloud') && fairVmEn.heroSub.includes('3s') && !fairVmEn.heroSub.includes('—'), `Fair EN heroSub mismatch: ${fairVmEn.heroSub}`);

  // (d) Universal urban-glare safety net: even recovery/wait states on clear urban nights warn about city lights
  const glareObj = { level: 'strong', cityName: 'Tromsø', escapeDir: 'north', escapeDirShort: '北', stormPierces: false };
  const recGlareEn = copyFmt.buildHeroViewModel({
    pos: { lat: 69.65, lon: 18.96 }, sc: scFair, kp: 2.0, urbanGlare: glareObj,
    act: { actionType: 'wait', stayAdvisor: 'recovery', title: 'This burst is fading: warm up or rest' }, en: true
  });
  assert.match(recGlareEn.heroCue, /city lights/i, `Universal urban glare guard must catch wait/recovery states: ${recGlareEn.heroCue}`);

  // (e) synthesizeTonightAction exact local clock anchors (rounded to 5m)
  const nowRef = new Date('2026-11-25T20:05:00Z'); // 21:05 in Europe/Oslo (+1)
  const actLoadZh = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96, sc: scFair, substormPhase: { phase: 'loading' },
    kp: 2.3, nowDate: nowRef, timeZone: 'Europe/Oslo', lang: 'zh'
  });
  const actRecZh = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96, sc: scFair, substormPhase: { phase: 'recovery' },
    bal: { etaMin: 40, nextBz: 2.0 }, kp: 2.0, nowDate: nowRef, timeZone: 'Europe/Oslo', lang: 'zh'
  });
  assert.ok(/\d{2}:\d{2}/.test(actLoadZh.title), `Loading advisor with clock must show HH:MM: ${actLoadZh.title}`);
  assert.ok(/\d{2}:\d{2}/.test(actRecZh.title), `Recovery advisor with clock must show HH:MM: ${actRecZh.title}`);

  // (f) hydrateOfflineState preserves dirResults (including returnHazard) & exposes offlineAgeMin
  const baseMs = Date.UTC(2026, 10, 25, 20, 0, 0);
  const pos = { lat: 69.65, lon: 18.96, tz: 'Europe/Oslo' };
  const payload = storage.buildSwrPayload({
    pos, lang: 'zh', posName: 'Tromsø',
    snapshot: {
      bal: { etaMin: 40, nowBz: -8, nextBz: -8 }, moon: { effMoonPct: 10 }, sc: scClear, scNext: scClear,
      bestDark: null, hereHrs: [{ dtMs: baseMs, time: '21:00', block: 15, clear: 85, temp: -5, windMs: 3, precip: 0, isDay: false }],
      dirResults: [
        { key: 'here', label: '📍 目前位置', avg3h: 15, nowC: 15 },
        { key: 'SE', label: '往東南 Skibotn', avg3h: 10, nowC: 10, returnHazard: true, returnMaxWind: 14 }
      ],
      nights3: [], multiDayPts: [], kpForecast: [], kp: 4.5, bz: -8, speed: 550, ovation: 55, hpiGw: 60,
      mltNow: 22, sunAltNow: -20, weatherSourceLabel: 'Yr.no 官方', usedMet: true, cloudConsensus: null
    },
    verdict: { title: 't', lead: 'l' }, skySub: '', aurSub: '', darkSub: '', nowMs: baseMs
  });
  const hyd = storage.hydrateOfflineState(payload, pos, baseMs + 25 * 60000);
  assert.equal(hyd.renderState.offlineAgeMin, 25);
  assert.equal(hyd.renderState.dirResults[1].returnHazard, true);
});

test('91. v88 Cross-Surface Parity: Honest NOAA-Blind & Local-Cloudy Sync Across Standby HUD, Share Card, Trust Sheet & Session Persistence', () => {
  const scBlind = { total: 2, skyScore: 85, auroraScore: 3, darkScore: 95, isTooBright: false, outOfZone: null, grade: 'low', color: '#94a3b8' };
  const scLocal = { total: 16, skyScore: 8, auroraScore: 86, darkScore: 95, isTooBright: false, outOfZone: null, grade: 'low', color: '#fbbf24' };

  // (a) Standby HUD: NOAA blind renders '--' instead of fake '2' or 'Kp 0.0', and local cloudy override shows '現場陰天' / 'Cloudy'
  const hudBlindZh = copyFmt.buildStandbyHudViewModel({ sc: scBlind, kp: null, noaaBlind: true, en: false });
  const hudBlindEn = copyFmt.buildStandbyHudViewModel({ sc: scBlind, kp: null, noaaBlind: true, en: true });
  assert.equal(hudBlindZh.tiles.index.val, '--');
  assert.equal(hudBlindZh.tiles.mag.val, '--');
  assert.match(hudBlindZh.tiles.index.sub, /NOAA 離線/);
  assert.equal(hudBlindEn.tiles.index.val, '--');
  assert.equal(hudBlindEn.tiles.mag.val, '--');
  assert.match(hudBlindEn.tiles.index.sub, /NOAA offline/i);
  assert.ok(!`${hudBlindEn.tiles.index.sub} ${hudBlindEn.tiles.bz.sub} ${hudBlindEn.tiles.mag.sub}`.includes('—'), 'EN Standby HUD must have zero em-dashes');

  const hudCloudyZh = copyFmt.buildStandbyHudViewModel({ sc: scLocal, localCloudyOverride: true, en: false });
  const hudCloudyEn = copyFmt.buildStandbyHudViewModel({ sc: scLocal, localCloudyOverride: true, en: true });
  assert.equal(hudCloudyZh.tiles.index.val, '16');
  assert.equal(hudCloudyZh.tiles.sky.val, '現場陰天');
  assert.match(hudCloudyZh.tiles.sky.sub, /手動回報/);
  assert.equal(hudCloudyEn.tiles.sky.val, 'Cloudy');
  assert.match(hudCloudyEn.tiles.sky.sub, /Your report/i);

  // (b) Share card payload & canvas renderer: noaaBlind renders '--', suppresses peakLine & blind outlook rows; localCloudyOverride labels 'Cloudy Here'
  const cardBlindEn = shareCard.buildShareCardPayload({
    pos: { name: 'Norway · Tromsø', nameEn: 'Norway · Tromsø' },
    posName: 'Norway · Tromsø',
    sc: scBlind,
    skyVal: '85%',
    aurVal: 'Offline',
    darkVal: '95%',
    bestAurora: { time: '23:00', score: 54 },
    nights3: [
      { dayLabel: 'Tonight', bestNightScore: 2, bestClearPct: 85, kpAvailable: false, isBest: true },
      { dayLabel: 'Tomorrow', bestNightScore: 3, bestClearPct: 60, kpAvailable: false }
    ],
    noaaBlind: true,
    lang: 'en'
  });
  assert.equal(cardBlindEn.totalText, '--');
  assert.equal(cardBlindEn.gradeText, 'NOAA Offline');
  assert.equal(cardBlindEn.peakLine, '');
  assert.equal(cardBlindEn.outlook[0].score, '--');
  assert.equal(cardBlindEn.outlook[0].isBest, false);

  const drawnTexts = [];
  const fakeGrad = { addColorStop() {} };
  const fakeCtx = {
    createLinearGradient: () => fakeGrad,
    createRadialGradient: () => fakeGrad,
    fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, arcTo() {}, closePath() {},
    arc() {}, stroke() {}, fill() {}, save() {}, restore() {}, clip() {},
    measureText: (t) => ({ width: String(t).length * 14 }),
    fillText(txt, x, y) {
      assert.ok(Number.isFinite(x) && Number.isFinite(y), `Canvas fillText coords must be finite for "${txt}"`);
      drawnTexts.push(String(txt));
    }
  };
  shareCard.renderShareCardCanvas(cardBlindEn, { getContext: () => fakeCtx, width: 0, height: 0 });
  assert.ok(drawnTexts.includes('--') && drawnTexts.includes('NOAA Offline'), 'NOAA-blind share card canvas must render "--" and "NOAA Offline"');
  assert.ok(!drawnTexts.includes('2'), 'NOAA-blind share card canvas must not leak fake score "2"');

  const cardCloudyZh = shareCard.buildShareCardPayload({
    pos: { name: '挪威 · Tromsø', nameEn: 'Norway · Tromsø' },
    posName: '挪威 · Tromsø',
    sc: scLocal,
    localCloudyOverride: true,
    lang: 'zh'
  });
  assert.equal(cardCloudyZh.totalText, '16');
  assert.equal(cardCloudyZh.gradeText, '現場陰天');

  // (c) app.js cross-surface invariants: effSc computed before Trust Sheet, sessionStorage persistence, clear on location switch, alert guard
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
  assert.ok(appSrc.indexOf('st.effSc = effSc;') > 0 && appSrc.indexOf('st.effSc = effSc;') < appSrc.indexOf('renderTrustSheetLive(expNow, effSc'),
    'renderFromState must compute effSc before rendering Trust Sheet');
  assert.ok(appSrc.includes("LOCAL_CLOUDY_KEY = 'aurora_local_cloudy_v1'"), 'localCloudyOverride must persist via sessionStorage');
  const uiAll91 = appSrc + fs.readFileSync(path.join(ROOT, 'src/trip-watchlist.js'), 'utf8');
  const standbySrc91 = fs.readFileSync(path.join(ROOT, 'src/standby-hud.js'), 'utf8');
  assert.ok((uiAll91.match(/clearLocalCloudyOverride\(\)/g) || []).length >= 5, 'localCloudyOverride must clear on GPS/preset/search city switches, expiry, and reset');
  assert.ok(standbySrc91.includes('if (state.renderState?.noaaBlind && !fmiMag?.active) return;'), 'maybeTriggerAlert must suppress alerts during total NOAA outage');
});

test('92. v89 Science & Beginner UX Polish: Koschmieder Vertical Fog Optics, Polar Night Twilight, Day-3 Pending Score, On-Foot Demotion & Sky-Cam Auto-Retry', () => {
  const nowMs = Date.UTC(2026, 11, 16, 10, 50, 0);

  // (a) Koschmieder-Beer-Lambert vertical fog attenuation: dense fog (vis=180m) stays opaque, shallow valley mist (vis=1000m) avoids false-overcast
  const omFogVis = {
    time: [Math.floor(nowMs / 1000), Math.floor(nowMs / 1000) + 3600, Math.floor(nowMs / 1000) + 7200],
    cloud_cover: [20, 20, 20], cloud_cover_low: [20, 20, 20], cloud_cover_mid: [0, 0, 0], cloud_cover_high: [0, 0, 0],
    weather_code: [45, 45, 45], visibility: [180, 1000, 6000],
    precipitation: [0, 0, 0], temperature_2m: [-8, -6, 10], wind_speed_10m: [4, 4, 6]
  };
  const fogHrs = api.parseOpenMeteoHourly12(omFogVis, 69.65, 18.96, 'Europe/Oslo', new Date(nowMs));
  assert.ok(fogHrs[0].block >= 80, `Dense fog (vis=180m) must remain >=80% occluded, got ${fogHrs[0].block}`);
  assert.ok(fogHrs[1].block >= 35 && fogHrs[1].block <= 55, `Shallow valley mist (vis=1000m) must taper smoothly (35-55%), got ${fogHrs[1].block}`);
  assert.ok(fogHrs[2].block <= 30, `Clear-visibility (6000m) WMO 45 false-fog artifact must stay <=30% occluded, got ${fogHrs[2].block}`);

  // (b) Polar Night twilight (-4° <= sunAlt < 0°) renders '暮光過亮' / 'Twilight · Too Bright' instead of '白晝過亮'
  const scBright = { total: 0, skyScore: 56, auroraScore: 10, darkScore: 0, isTooBright: true, outOfZone: null, neededKp: 1.0, magLat: 66.5 };
  const twZh = copyFmt.buildHeroViewModel({ pos: { lat: 69.65, lon: 18.96 }, sc: scBright, kp: 0.7, sunAltNow: -2.8, en: false });
  const twEn = copyFmt.buildHeroViewModel({ pos: { lat: 69.65, lon: 18.96 }, sc: scBright, kp: 0.7, sunAltNow: -2.8, en: true });
  const dayZh = copyFmt.buildHeroViewModel({ pos: { lat: 69.65, lon: 18.96 }, sc: scBright, kp: 0.7, sunAltNow: 12.0, en: false });
  assert.equal(twZh.headline, '暮光過亮');
  assert.equal(twEn.headline, 'Twilight · Too Bright');
  assert.equal(dayZh.headline, '白晝過亮');

  // (c) Day 3 pending Kp (kpAvailable === false) masks score to '--' even when NOAA is online
  const cardPending = shareCard.buildShareCardPayload({
    pos: { name: 'Norway · Tromsø', nameEn: 'Norway · Tromsø' },
    posName: 'Norway · Tromsø',
    sc: { total: 81, skyScore: 81, auroraScore: 94, darkScore: 100, grade: 'prime', isTooBright: false, outOfZone: null },
    nights3: [
      { dayLabel: 'Tonight', bestNightScore: 81, bestClearPct: 81, kpAvailable: true, isBest: true },
      { dayLabel: 'Tue', bestNightScore: 32, bestClearPct: 81, kpAvailable: true },
      { dayLabel: 'Wed', bestNightScore: 2, bestClearPct: 81, kpAvailable: false }
    ],
    noaaBlind: false,
    lang: 'en'
  });
  assert.equal(cardPending.outlook[2].score, '--', 'Day 3 with kpAvailable=false must show "--" instead of fake "2"');
  assert.equal(cardPending.outlook[2].isBest, false);

  // (d) Radar SVG dynamic ring-label placement stays well inside 320×320 viewBox with zero NaN
  const rovDirs = [
    { key: 'here', label: '📍 目前位置', avg3h: 100, nowC: 100 },
    { key: 'N', label: '往北 Luosto', lat: 67.14, lon: 26.90, avg3h: 100, nowC: 100, roadKm: 112 },
    { key: 'E', label: '往東 Kemijärvi', lat: 66.71, lon: 27.43, avg3h: 100, nowC: 100, roadKm: 86 },
    { key: 'S', label: '往南 Ranua', lat: 65.93, lon: 26.52, avg3h: 100, nowC: 100, roadKm: 81 },
    { key: 'W', label: '往西 Pello', lat: 66.77, lon: 23.96, avg3h: 100, nowC: 100, roadKm: 100 }
  ];
  const rovSvg = api.buildCompassRadarSVG(rovDirs, { lat: 66.5039, lon: 25.7294 }, 'zh');
  assert.ok(!rovSvg.includes('NaN') && rovSvg.includes('120 km'), 'Dynamic ring-label quadrant SVG must be valid');

  // (e) app.js invariants: Day-3 pending guard, On-Foot button demotion, Sky-Cam single auto-retry, clean non-duplicate error state
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
  assert.ok(appSrc.includes('const rowKpPending = !rowNoaaBlind && n.kpAvailable === false;'), 'render3NightOutlook must mask pending Day-3 Kp');
  assert.ok(appSrc.includes("const isOnFoot = compassOpts?.travelMode === 'foot';") && appSrc.includes('const demoteToMap = isOnFoot ||'), 'On-foot mode must demote remote driving buttons to Map');
  assert.ok(appSrc.includes('let autoRetried = false;') && appSrc.includes("setHtml('skyCamCap', '');"), 'Sky cam must auto-retry once and avoid duplicate error captions');
});

test('93. v90 Standby Polar-Twilight Honesty, Zero EN Em-Dashes in Core Engine & Exported Fog Optics', () => {
  // (a) buildStandbyHudViewModel respects sunAltNow < 0 even when heroVm is absent (polar night twilight)
  const scBright = { total: 0, skyScore: 70, auroraScore: 25, darkScore: 0, isTooBright: true, outOfZone: null };
  const sbTwZh = copyFmt.buildStandbyHudViewModel({ sc: scBright, heroVm: null, sunAltNow: -2.4, en: false });
  const sbTwEn = copyFmt.buildStandbyHudViewModel({ sc: scBright, heroVm: null, sunAltNow: -2.4, en: true });
  const sbDayZh = copyFmt.buildStandbyHudViewModel({ sc: scBright, heroVm: null, sunAltNow: 10.0, en: false });
  assert.equal(sbTwZh.tiles.index.sub, '暮光過亮');
  assert.equal(sbTwEn.tiles.index.sub, 'Twilight · too bright');
  assert.equal(sbDayZh.tiles.index.sub, '白晝過亮');

  // (b) inferOpenMeteoFog is exported for daily scorecard parity
  assert.equal(typeof api.inferOpenMeteoFog, 'function');
  assert.ok(api.inferOpenMeteoFog({ weather_code: [45], visibility: [150] }, 0) >= 85);
  assert.ok(api.inferOpenMeteoFog({ weather_code: [45], visibility: [1500] }, 0) <= 25);

  // (c) Zero EN em-dashes across evaluateVerdict, synthesizeTonightAction, summarizeCompass, and explainAuroraScore
  const checkNoEmDash = (label, text) => {
    assert.ok(!String(text || '').includes('—'), `${label} must not contain EN em-dash: "${text}"`);
  };
  const scOvercast = { total: 5, skyScore: 10, auroraScore: 20, darkScore: 100, isTooBright: false, outOfZone: null, grade: '☁️ 雲層過厚', neededKp: 1, magLat: 66.5, effKp: 1.5 };
  const scStormCloud = { total: 10, skyScore: 15, auroraScore: 75, darkScore: 100, isTooBright: false, outOfZone: null, grade: '☁️ 雲厚遮蔽', neededKp: 1, magLat: 66.5, effKp: 5.0 };
  const scPrime = { total: 82, skyScore: 90, auroraScore: 92, darkScore: 100, isTooBright: false, outOfZone: null, grade: '🌟 極佳', neededKp: 1, magLat: 66.5, effKp: 5.5 };
  for (const sc of [scOvercast, scStormCloud, scPrime]) {
    const v = api.evaluateVerdict({ lat: 69.65, lon: 18.96, kp: sc.effKp, scoreObj: sc, lang: 'en' });
    checkNoEmDash('evaluateVerdict.title', v.title);
    checkNoEmDash('evaluateVerdict.lead', v.lead);
    const a = api.synthesizeTonightAction({ lat: 69.65, lon: 18.96, sc, kp: sc.effKp, lang: 'en' });
    checkNoEmDash('synthesizeTonightAction.title', a.title);
    checkNoEmDash('synthesizeTonightAction.lead', a.lead);
  }
  const compEn = api.summarizeCompass([
    { key: 'here', label: '📍 目前位置', avg3h: 10, nowC: 10 },
    { key: 'N', label: '往北 60 km', avg3h: 15, nowC: 15, isGeneric: true, distKm: 60 },
    { key: 'S', label: '往南 60 km', avg3h: 20, nowC: 20, isGeneric: true, distKm: 60 }
  ], 'en');
  checkNoEmDash('summarizeCompass.text', compEn.text);

  // (d) resolveCityDisplayName always returns a string even on corrupted non-string saved pos
  assert.equal(typeof api.resolveCityDisplayName({ lat: 10, lon: 10, name: 12345, nameEn: {} }, 'en'), 'string');
  assert.equal(typeof api.resolveCityDisplayName({ lat: 10, lon: 10, name: {}, nameEn: null }, 'zh'), 'string');
});

test('94. v91 Natural Auroral-Oval Storm Copy (Never "Kp 0" or "估最高", Clean Punctuation)', () => {
  const g1Watch = { active: true, currentScale: 0, maxForecastScale: 1, peakDate: '2026-12-20' };
  const tromsoSc = api.computeAuroraScore({ lat: 69.6492, lon: 18.9553, cloudNow: 70, sunAlt: -18, kp: 1.0, ovation: 2 });
  const trZh = copyFmt.formatStormAlertDetail({ scales: g1Watch, sc: tromsoSc, lat: 69.6492, lon: 18.9553, en: false, fmtDateFn: () => '12/20' });
  const trEn = copyFmt.formatStormAlertDetail({ scales: g1Watch, sc: tromsoSc, lat: 69.6492, lon: 18.9553, en: true, fmtDateFn: () => '20 Dec' });

  assert.equal(trZh.title, 'NOAA 12/20 G1 輕度地磁暴預警');
  assert.ok(!trZh.body.includes('Kp 0'), `Tromsø storm copy must never say "Kp 0": ${trZh.body}`);
  assert.ok(!trZh.body.startsWith('估最高'), `Tromsø storm copy must not start with clipped "估最高": ${trZh.body}`);
  assert.ok(!trZh.body.includes('。 '), `ZH storm copy must not have stray ASCII space after fullwidth period: ${trZh.body}`);
  assert.ok(trZh.body.includes('極光帶下方') && trZh.body.includes('未來三晚'), `Expected natural oval + 3-night phrasing: ${trZh.body}`);

  assert.ok(!trEn.body.includes('Kp 0'), `EN Tromsø storm copy must never say "Kp 0": ${trEn.body}`);
  assert.ok(trEn.body.includes('under the auroral oval'), `Expected natural EN oval phrasing: ${trEn.body}`);

  // Sub-auroral Oslo still explains its real Kp threshold cleanly
  const osloSc = api.computeAuroraScore({ lat: 59.9139, lon: 10.7522, cloudNow: 10, sunAlt: -18, kp: 1.0, ovation: 2 });
  const osZh = copyFmt.formatStormAlertDetail({ scales: g1Watch, sc: osloSc, lat: 59.9139, lon: 10.7522, en: false, fmtDateFn: () => '12/20' });
  assert.ok(osZh.body.includes('通常需 Kp ') && !osZh.body.includes('Kp 0'), `Oslo storm copy must show real threshold: ${osZh.body}`);
});

test('95. v92 Quality Polish: ENGINE_VERSION, padLatinInZh, Expanded TW City Aliases, Natural Explanations & Null-Kp Scrub Hygiene', () => {
  // (a) ENGINE_VERSION exported cleanly
  assert.equal(api.ENGINE_VERSION, 'v110');

  // (b) padLatinInZh inserts ASCII space ONLY at CJK<->Latin boundaries, never between CJK<->CJK
  assert.equal(api.padLatinInZh('接近', 'Tromsø', '市中心'), '接近 Tromsø 市中心');
  assert.equal(api.padLatinInZh('接近', '奧斯陸', '市中心'), '接近奧斯陸市中心');
  assert.equal(api.padLatinInZh('讀取', '北歐地磁圖', '中…'), '讀取北歐地磁圖中…');
  assert.equal(api.padLatinInZh('讀取', 'Kiruna', '實拍中…'), '讀取 Kiruna 實拍中…');

  // (c) Expanded Taiwanese travel city aliases + toTraditionalPlace export
  assert.equal(api.normalizeChineseCityQuery('維克'), 'Vik');
  assert.equal(api.normalizeChineseCityQuery('米湖'), 'Myvatn');
  assert.equal(api.normalizeChineseCityQuery('玻璃屋'), 'Saariselka');
  assert.equal(api.normalizeChineseCityQuery('安克拉治'), 'Anchorage');
  assert.equal(api.normalizeChineseCityQuery('班夫'), 'Banff');
  assert.equal(api.toTraditionalPlace('雷克雅未克'), '雷克雅維克');

  // (d) explainAuroraScore outputs natural ZH & EN with zero engineering jargon, zero double colons, zero em-dashes
  const expZh = api.explainAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 88, sunAlt: -18, kp: 2.5, bz: -3, speed: 420, lang: 'zh' });
  const expEn = api.explainAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 88, sunAlt: -18, kp: 2.5, bz: -3, speed: 420, lang: 'en' });
  assert.ok(!/主要瓶頸|指數歸零|視野寬容|太陽風增益|非線性指數/.test(expZh.bottleneck.headline + expZh.bottleneck.detail));
  assert.ok(!expEn.bottleneck.headline.includes('—'), `EN explain headline must have zero em-dashes: ${expEn.bottleneck.headline}`);
  assert.ok((expEn.bottleneck.headline.match(/:/g) || []).length <= 1, `EN explain headline must not have double colons: ${expEn.bottleneck.headline}`);

  // (e) formatHourScrubDetail gracefully handles kpFc=null without "Kp null" or double spaces, and uses SI "m/s"
  const nullKpDetZh = copyFmt.formatHourScrubDetail({
    h: { time: '02:00', isDay: false, clear: 72, score: 30, darkScore: 95, kpFc: null, temp: -6, windMs: 13 },
    idx: 2, tStr: '02:00', lastScore: { neededKp: 1, magLat: 66.8 }, tierWord: '普通', en: false
  });
  const nullKpDetEn = copyFmt.formatHourScrubDetail({
    h: { time: '02:00', isDay: false, clear: 72, score: 30, darkScore: 95, kpFc: null, temp: -6, windMs: 13 },
    idx: 2, tStr: '02:00', lastScore: { neededKp: 1, magLat: 66.8 }, tierWord: 'Fair', en: true
  });
  assert.ok(nullKpDetZh.plainText.includes('Kp --') && !nullKpDetZh.plainText.includes('  '), `Null-Kp ZH scrub must say Kp -- cleanly: "${nullKpDetZh.plainText}"`);
  assert.ok(nullKpDetZh.plainText.includes('13 m/s'), `ZH scrub wind must use SI space: "${nullKpDetZh.plainText}"`);
  assert.ok(nullKpDetEn.plainText.includes('Kp --') && nullKpDetEn.plainText.includes('47 km/h'), `EN scrub must say Kp -- and 47 km/h: "${nullKpDetEn.plainText}"`);

  // (f) buildStandbyHudViewModel emits atomic statusParts for clean zero-orphan-middot wrapping
  const sbVm = copyFmt.buildStandbyHudViewModel({
    sc: { total: 55, skyScore: 80, darkScore: 98, isTooBright: false },
    bal: { cleanLatestBz: -5.4, etaMin: 40 }, bz: -5.4, speed: 490, kp: 3.4,
    sensitivity: 'standard', activeAlert: null, wakeLockFailed: false, en: false
  });
  assert.ok(Array.isArray(sbVm.statusParts) && sbVm.statusParts.length === 3, `Standby statusParts must expose 3 atomic segments: ${JSON.stringify(sbVm.statusParts)}`);
});

test('96. v93 Score Scale Clarity (/99 + Tier Benchmark) & Zero-Orphan Hero Footnote Separator', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const shareSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'share-card.js'), 'utf8');

  // (a) Hero pill exposes explicit /99 denominator and visible inline tier label alongside sr-only ringGrade
  assert.ok(html.includes('id="ringMax" class="ring-max"') && html.includes('/99</span>'), 'Hero pill must include explicit /99 denominator (#ringMax)');
  assert.ok(html.includes('id="ringTier" class="ring-tier"'), 'Hero pill must include visible tier label (#ringTier)');
  assert.ok(appSrc.includes("$('ringMax')") && appSrc.includes("$('ringTier')"), 'app.js must sync #ringMax visibility and #ringTier label');

  // (b) 24h scrub bar formats explicit /99 denominator in both plainText and HTML (live & trend hours)
  const liveScrubZh = copyFmt.formatHourScrubDetail({
    h: { time: '22:00', isDay: false, clear: 80, score: 9, darkScore: 96, kpFc: 2, temp: -4, windMs: 3 },
    idx: 1, tStr: '22:00', lastScore: { neededKp: 1, magLat: 66.8 }, tierWord: '偏低', en: false
  });
  const trendScrubEn = copyFmt.formatHourScrubDetail({
    h: { time: '04:00', isDay: false, clear: 75, score: 52, darkScore: 96, kpFc: 3, temp: -5, windMs: 4 },
    idx: 8, tStr: '04:00', lastScore: { neededKp: 1, magLat: 66.8 }, tierWord: 'Good', en: true
  });
  assert.ok(liveScrubZh.plainText.includes('9/99 偏低') && liveScrubZh.html.includes('9<span class="sb-max">/99</span> 偏低'), `Live ZH scrub must include 9/99 偏低: ${liveScrubZh.plainText}`);
  assert.ok(trendScrubEn.plainText.includes('~52/99 Good') && trendScrubEn.html.includes('~52<span class="sb-max">/99</span> Good'), `Trend EN scrub must include ~52/99 Good: ${trendScrubEn.plainText}`);

  // (c) 3-Night Outlook, Standby HUD, Daylight footnote & Share Card all surface explicit /99 or 0–99 scale
  assert.ok(appSrc.includes('<span class="od-max">/99</span>'), '3-Night Outlook must render /99 denominator');
  const standbySrc96 = fs.readFileSync(path.join(__dirname, '..', 'src', 'standby-hud.js'), 'utf8');
  assert.ok(standbySrc96.includes("setTile('sbValIndex', 'sbSubIndex', vm.tiles.index, '<span class=\"sb-max\">/99</span>')"), 'Standby HUD must render /99 denominator on index tile');
  assert.ok(appSrc.includes('/99` : `今晚') || appSrc.includes('est. ${Math.round(b.score)}/99'), 'Daylight best-tonight footnote must include /99');
  assert.ok(shareSrc.includes('觀測指數 · 0–99') && shareSrc.includes('SCORE · 0–99'), 'Share Card ring header must display 0–99 scale');
  assert.ok(shareSrc.includes("ctx.fillText('/99'"), 'Share Card 3-night outlook tiles must display /99');

  // (d) Hero footnote tags drop inline .meta-sep hairlines so wrapped tags never leave an orphan vertical bar
  assert.ok(!appSrc.includes("heroTags.join('<span class=\"meta-sep\""), 'heroTags must use flex gap instead of inline .meta-sep hairline');
});

test('97. v94 Physics-First Single-Channel C0 Engine & MiroFish Crowd-Audit Guards', async () => {
  const { buildShareCardPayload } = await import('../src/share-card.js');
  const charts = await import('../src/charts.js');

  // (a) Single-channel C0 physics: zero additive precondAdj/pdynAdj & zero step cliffs across shock/substorm boundaries
  const baseP = { lat: 69.65, lon: 18.96, cloudNow: 15, sunAlt: -20, bz: -6, speed: 500, kp: 2.0, ovation: 25, newell: 9500, preconditionedNewell60: 8500, pdyn: 4.5, mlt: 0 };
  const expShock = api.explainAuroraScore({ ...baseP, shockJumpNpa: 4.2, lang: 'zh' });
  assert.equal(expShock.breakdown.precondAdj, 0, 'v94 removes double-counted additive precondAdj');
  assert.equal(expShock.breakdown.pdynAdj, 0, 'v94 removes double-counted additive pdynAdj');
  assert.ok(expShock.breakdown.activeBoosts.includes('preconditioned'), '120m preconditioning boost still truthfully attributed');
  assert.ok(expShock.breakdown.activeBoosts.includes('pressure-shock'), 'pressure shock boost still truthfully attributed');

  const sBeforeShock = api.computeAuroraScore({ ...baseP, shockJumpNpa: 2.95 }).total;
  const sAfterShock = api.computeAuroraScore({ ...baseP, shockJumpNpa: 3.05 }).total;
  assert.ok(sAfterShock >= sBeforeShock && (sAfterShock - sBeforeShock) <= 2,
    `C0 shock ramp must have zero step cliff across 3.0 nPa (${sBeforeShock} -> ${sAfterShock})`);

  const sBeforeSub = api.computeAuroraScore({ ...baseP, substormJumpNt: 14.9 }).total;
  const sAfterSub = api.computeAuroraScore({ ...baseP, substormJumpNt: 15.1 }).total;
  assert.ok(sAfterSub >= sBeforeSub && (sAfterSub - sBeforeSub) <= 2,
    `C0 substorm Kp ramp must have zero step cliff across 15 nT (${sBeforeSub} -> ${sAfterSub})`);

  // (b) Twilight + strong aurora never contradicts Pillar 2 with "極光活動偏弱" / "Quiet Geomagnetic Activity"
  const twSc = api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 15, sunAlt: -4.8, bz: -6, speed: 520, kp: 4.5, ovation: 55, newell: 9000, mlt: 22 });
  assert.ok(!twSc.isTooBright && twSc.total < 18 && twSc.auroraScore >= 50, `Twilight scenario precondition failed: ${JSON.stringify(twSc)}`);
  const twAct = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96, sc: twSc, bestDark: { time: '22:00', clear: 85, score: 72 }, kp: 4.5, lang: 'zh'
  });
  const twVmZh = copyFmt.buildHeroViewModel({ pos: { lat: 69.65, lon: 18.96 }, sc: twSc, kp: 4.5, act: twAct, en: false });
  const twVmEn = copyFmt.buildHeroViewModel({ pos: { lat: 69.65, lon: 18.96 }, sc: twSc, kp: 4.5, act: twAct, en: true });
  assert.ok(twVmZh.headline.includes('暮光') && !twVmZh.headline.includes('偏弱'), `Twilight ZH headline must mention twilight, got: ${twVmZh.headline}`);
  assert.ok(twVmEn.headline.includes('Twilight') && !twVmEn.headline.includes('Quiet'), `Twilight EN headline must mention twilight, got: ${twVmEn.headline}`);
  assert.equal(twAct.preserveCue, true, 'Twilight wait action must preserve its specific cue');

  // (c) Go safety cue, incoming surge clock, and foot-mode indoor warmup
  const goSc = { total: 74, skyScore: 90, auroraScore: 82, darkScore: 98, isTooBright: false, magLat: 64, neededKp: 1, outOfZone: null };
  const goAct = api.synthesizeTonightAction({ lat: 66.5, lon: 25.7, sc: goSc, nowHour: { windChill: -26 }, kp: 4.0, lang: 'zh' });
  const goVm = copyFmt.buildHeroViewModel({ pos: { lat: 66.5, lon: 25.7 }, sc: goSc, kp: 4.0, act: goAct, en: false });
  assert.ok(goVm.heroSub.includes('-26°C') && goVm.heroSub.includes('防凍'), `Go heroSub must surface frostbite safety cue, got: ${goVm.heroSub}`);

  const footRec = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96,
    sc: { total: 22, skyScore: 80, auroraScore: 28, darkScore: 98, isTooBright: false, outOfZone: null },
    bal: { etaMin: 40, nextBz: 1.5 },
    substormPhase: { phase: 'recovery' },
    travelMode: 'foot', nowDate: new Date('2026-12-23T21:00:00Z'), timeZone: 'Europe/Oslo', lang: 'zh'
  });
  assert.ok(!footRec.title.includes('回車') && !footRec.lead.includes('回車') && footRec.title.includes('室內'),
    `Foot-mode recovery must tell walkers to warm up indoors, got: ${footRec.title} / ${footRec.lead}`);

  // (d) summarizeCompass de-prioritizes returnHazard when a safe clear alternative exists
  const compRet = api.summarizeCompass([
    { key: 'here', label: '原地', avg3h: 90, nowC: 90, maxWind3h: 3, maxPrecip3h: 0, temp: -5 },
    { key: 'a', label: 'A 路線', avg3h: 15, nowC: 20, maxWind3h: 4, maxPrecip3h: 0, temp: -5, returnHazard: true, roadKm: 60 },
    { key: 'b', label: 'B 路線', avg3h: 22, nowC: 25, maxWind3h: 4, maxPrecip3h: 0, temp: -5, returnHazard: false, roadKm: 65 }
  ], 'zh');
  assert.equal(compRet.bestKey, 'b', `summarizeCompass must prefer safe-return corridor B over return-blizzard A, got ${compRet.bestKey}`);

  // (e) No duplicate "明晚 明晚", safe Day+1 Kp 4.7 display, anchored sky range, INV-13 share card parity & daylight overcast icon
  const waveHtml = copyFmt.formatWavePeakSummary({
    vis: [{ time: '22:00', isDay: false, score: 52, clear: 80 }],
    bestInVis: { time: '22:00', isDay: false, score: 52, clear: 80 },
    bestTimeLbl: '明晚 22:00', bestIsNextNight: true, en: false
  });
  assert.ok(!waveHtml.includes('明晚 <strong>明晚'), `Wave summary must never duplicate 明晚 prefix: ${waveHtml}`);

  const row47 = copyFmt.formatOutlookRowStats({ n: { maxKp: 4.7, peakKp: 4.7, bestClear: 70, peakClear: 70, bestNightScore: 55, bestWindow: '22:00' }, idx: 1, en: true });
  assert.ok(row47.kpTxt.includes('4.7') && !row47.kpTxt.includes('Kp 5'), `Day+1 Kp 4.7 must not round up to Kp 5 storm threshold: ${row47.kpTxt}`);

  const anchored = copyFmt.computeHeroSkyRange({ cloudConsensus: { metAvg3h: 20, omAvg3h: 65, diffPct: 45 }, nowHour: { clear: 25 } });
  assert.ok(anchored && anchored.lo <= 25 && anchored.hi >= 25, `computeHeroSkyRange must contain nowHour.clear (25): ${JSON.stringify(anchored)}`);

  const cardPayload = buildShareCardPayload({
    pos: { lat: 69.65, lon: 18.96 }, posName: 'Tromsø',
    sc: { total: 55, skyScore: 80, auroraScore: 70, darkScore: 98, isTooBright: false, grade: '🟢 適合觀測' },
    nights3: [{ dayLabel: '今晚', bestNightScore: 48, bestClear: 92, peakClear: 60, kpPeakClear: 18, peakCloudMismatch: true, tone: 'warn' }],
    lang: 'zh'
  });
  assert.equal(cardPayload.outlook[0].clear, '18%', `Share Card must honor peakCloudMismatch/kpPeakClear (INV-13), got ${cardPayload.outlook[0].clear}`);

  const overcastDaySvg = charts.buildSkyFactorIcon(15, true);
  assert.ok(!overcastDaySvg.includes('<circle cx="8" cy="8" r="3.1"'), 'Daylight heavy overcast must render cloud icon instead of bright sun');
});

test('98. v95 Validation Cleanliness, 24-Airport Prospective Audit, 30-Yr 734-Storm OMNI2 Catalog, 100k Sessions & Self-Improving Governance Loop', () => {
  // (a) Daily prospective verification scorecard tracks >= 24 diverse global aurora-belt airports & uses null-safe toFinite + matched-cohort L1 baselines
  const scSrc = fs.readFileSync(path.join(ROOT, 'scripts/generate-verification-scorecard.mjs'), 'utf8');
  const airportMatches = scSrc.match(/\{\s*icao:\s*'[A-Z0-9]{4}'/g) || [];
  assert.ok(airportMatches.length >= 24, `Daily verification must track >= 24 global aurora airports, got ${airportMatches.length}`);
  assert.ok((scSrc.includes('function toFinite(') || scSrc.includes('{ toFinite } = api')) && scSrc.includes('l1CompleteInstRocAuc') && scSrc.includes('oiMatchedLayeredBrierClr'),
    'Scorecard must guard null-zeroing, compute matched-cohort Brier, and export matched complete-cohort L1 baselines');
  assert.ok(scSrc.includes('obsMs: obs.obsMs') && scSrc.includes('effectiveLeadMin'),
    'Scorecard must anchor prospective lead time to obs.obsMs and record honest effectiveLeadMin');
  assert.ok(!scSrc.includes("engineVersion: 'v90'"), 'Scorecard must never hardcode stale engineVersion v90');

  // (b) 30-year NASA OMNI2 real historical storm catalog exists with >= 500 independent storms across 3 solar cycles
  const omniPath = path.join(ROOT, 'tests/fixtures/omni2-historical-storms.json');
  assert.ok(fs.existsSync(omniPath), '30-year NASA OMNI2 real historical storm catalog fixture must exist');
  const omni = JSON.parse(fs.readFileSync(omniPath, 'utf8'));
  assert.ok((omni.summary?.independentStorms || 0) >= 500, `Expected >= 500 real independent storms, got ${omni.summary?.independentStorms}`);
  assert.ok(omni.summary?.bySolarCycle?.SC23 > 0 && omni.summary?.bySolarCycle?.SC24 > 0 && omni.summary?.bySolarCycle?.SC25 > 0,
    '30-year OMNI2 storm catalog must span Solar Cycles 23, 24, and 25');

  // (c) Field utility audit upgraded to 100,000 sessions
  const fuSrc = fs.readFileSync(path.join(ROOT, 'tests/field-utility-audit.mjs'), 'utf8');
  assert.ok(/const\s+N\s*=\s*100000\b/.test(fuSrc), 'field-utility-audit.mjs must run N = 100000 global sessions');

  // (d) Canonical Self-Improving Architecture artifacts wired cleanly
  const agentsMd = fs.readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8');
  assert.ok(agentsMd.split('\n').length <= 85, `AGENTS.md constitution must stay concise (<= 85 lines), got ${agentsMd.split('\n').length}`);
  assert.ok(fs.existsSync(path.join(ROOT, 'tests/mirofish-crowd.test.mjs')), 'Gate 10 mirofish-crowd.test.mjs must exist');
  assert.ok(fs.existsSync(path.join(ROOT, 'tests/governance-guard.mjs')), 'Gate 11 governance-guard.mjs must exist');
  assert.ok(fs.existsSync(path.join(ROOT, 'scripts/weekly-self-audit.mjs')), 'weekly-self-audit.mjs must exist');
  assert.ok(fs.existsSync(path.join(ROOT, '.github/workflows/weekly-self-audit.yml')), 'weekly-self-audit.yml must exist');
  const ciYml = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  assert.ok(ciYml.includes('tests/mirofish-crowd.test.mjs') && ciYml.includes('tests/governance-guard.mjs'),
    'ci.yml must run both Gate 10 (MiroFish) and Gate 11 (Governance Guard)');
});

test('99. v96 Earth-Science First-Principles Upgrades: Wang (2003) Dst*, Weber-Fechner Moon, Cusp MLT, FMI 3-Axis R-Index, Front-Safe OI & 4-Model BMA', () => {
  // (a) Wang (2003) pressure-coupled Dst* ODE: higher Pdyn amplifies storm main-phase injection while 4-arg default stays intact
  const dstBase = api.computeBurtonDstStep(-40, 700, -25, 1);
  const dstNom = api.computeBurtonDstStep(-40, 700, -25, 1, 3.0);
  const dstGannon = api.computeBurtonDstStep(-40, 700, -25, 1, 48.0);
  assert.ok(Math.abs(dstBase - dstNom) < 1e-9, 'Wang (2003) Dst* at Pdyn=3.0 nPa must exactly match 4-arg OBM default');
  assert.ok(dstGannon < dstBase - 30, `High Pdyn=48 nPa must deepen Dst* substantially (${dstGannon} vs ${dstBase})`);

  // (b) Arrival-time causal Dst* ODE & Earth-arriving nowSpeed: fast stream overtaking slow upstream -40 nT parcel must NOT leak into NOW
  const nowMs = Date.UTC(2026, 11, 24, 22, 0, 0);
  const magOvertake = Array.from({ length: 400 }, (_, i) => {
    const tMs = nowMs - (400 - i) * 60000;
    const isSlowUpstream = i >= 355 && i <= 375; // 25..45m ago at 300 km/s (ETA ~80m -> still 35..55m upstream!)
    return { time_tag: new Date(tMs).toISOString(), bz: isSlowUpstream ? -40 : 1.0, by: 1.0, bx: i % 2 ? 4 : -4 };
  });
  const windOvertake = Array.from({ length: 400 }, (_, i) => {
    const tMs = nowMs - (400 - i) * 60000;
    const speed = (i >= 355 && i <= 375) ? 300 : (i > 375 ? 1200 : 400);
    return { time_tag: new Date(tMs).toISOString(), speed, density: 4 };
  });
  const balOver = api.computeBallisticCoupling(magOvertake, windOvertake, nowMs);
  assert.ok(Number.isFinite(balOver.nowDstStarL1) && balOver.nowDstStarL1 > -10,
    `Unarrived slow -40 nT upstream parcel must NOT leak into nowDstStarL1, got ${balOver.nowDstStarL1}`);
  assert.ok(balOver.nextDstStarL1 < balOver.nowDstStarL1 - 10,
    `Incoming L1 nextDstStarL1 (${balOver.nextDstStarL1}) must still capture the upstream -40 nT storm`);
  assert.ok(Number.isFinite(balOver.nowSpeed) && balOver.nowSigmaB >= 3.5,
    `computeBallisticCoupling must expose Earth-arriving nowSpeed (${balOver.nowSpeed}) and 3D sigmaB (${balOver.nowSigmaB})`);

  // (c) Single-channel Wang/OBM Dst* mid-latitude reach: observed-Dst dead recovery stays <18, pure-L1 active storm beats recovery cleanly
  const deadRecObsDst = api.computeAuroraScore({
    lat: 59.91, lon: 10.75, cloudNow: 0, sunAlt: -15, bz: 5, speed: 400, kp: 1.7,
    ovation: null, newell: 150, preconditionedNewell60: 200, mlt: 0, dst: -120, estDstStar: -120
  });
  const deadRecPureL1 = api.computeAuroraScore({
    lat: 59.91, lon: 10.75, cloudNow: 0, sunAlt: -15, bz: 5, speed: 400, kp: 0,
    ovation: null, newell: 150, preconditionedNewell60: 200, mlt: 0, dst: null, estDstStar: -120
  });
  const activeStormOslo = api.computeAuroraScore({
    lat: 59.91, lon: 10.75, cloudNow: 0, sunAlt: -15, bz: -12, speed: 620, kp: 0,
    ovation: null, newell: 16000, preconditionedNewell60: 14000, mlt: 0, dst: null, estDstStar: -120
  });
  assert.ok(deadRecObsDst.total < 18, `Observed-Dst dead northward-Bz recovery at Oslo must stay Quiet (<18), got ${deadRecObsDst.total}`);
  assert.ok(deadRecPureL1.total < 40 && activeStormOslo.total >= 60 && activeStormOslo.total - deadRecPureL1.total >= 25,
    `Pure-L1 Dst*=-120 must separate active storm (${activeStormOslo.total}) cleanly above quiet recovery (${deadRecPureL1.total})`);

  // (d) High-Pdyn oval compression + 630nm red-aurora sightline + honest polar-cap equatorward elevation
  assert.ok(api.ovalEquatorwardEdge(6.7, 22) < api.ovalEquatorwardEdge(6.7) - 3.0,
    'High Pdyn=22 nPa must compress oval equatorward by >3°');
  const sapG5 = api.computeViewingGeometry({ lat: 43.06, lon: 141.35, kp: 9.0, pdyn: 25, mlt: 0.5, lang: 'en' });
  assert.ok(sapG5.elevUpperDeg >= 25, `G5 high-Pdyn red 630nm aurora at Sapporo should exceed 25° elevation, got ${sapG5.elevUpperDeg}°`);
  const svalG5 = api.computeViewingGeometry({ lat: 78.22, lon: 15.63, kp: 9.0, mlt: 0.5, lang: 'en' });
  assert.ok(svalG5.elevGreenDeg < 5, `Svalbard at Kp 9 must not clamp fake 8° green elevation, got ${svalG5.elevGreenDeg}°`);

  // (e) Full Krisciunas-Schaefer lunar airmass + Weber-Fechner lunar & cloud×moon contrast
  const faintDark = api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 0, sunAlt: -20, bz: 0, speed: 380, kp: 1.5, mlt: 0, effMoonPct: 0 });
  const faintFullMoon = api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 0, sunAlt: -20, bz: 0, speed: 380, kp: 1.5, mlt: 0, effMoonPct: 100 });
  const stormDark = api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 0, sunAlt: -20, bz: -18, speed: 680, kp: 7, mlt: 0, effMoonPct: 0 });
  const stormFullMoon = api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 0, sunAlt: -20, bz: -18, speed: 680, kp: 7, mlt: 0, effMoonPct: 100 });
  assert.ok(faintFullMoon.total <= faintDark.total * 0.55,
    `Weber-Fechner must strongly attenuate faint Kp 1.5 under full moon (${faintDark.total} -> ${faintFullMoon.total})`);
  assert.ok(stormFullMoon.total >= stormDark.total * 0.90,
    `Bright Kp 7 storm must punch through full moon (${stormDark.total} -> ${stormFullMoon.total})`);

  // (f) High-latitude Polar-Night Dayside Cusp MLT (Svalbard 75.3° MLAT peaks at 12 MLT; Tromsø <71° keeps 00:30 MLT peak)
  const svalNoon = api.computeAuroraScore({ lat: 78.15, lon: 16.04, cloudNow: 0, sunAlt: -15, bz: -2, speed: 420, kp: 2, ovation: null, mlt: 12.0 });
  const svalMid = api.computeAuroraScore({ lat: 78.15, lon: 16.04, cloudNow: 0, sunAlt: -15, bz: -2, speed: 420, kp: 2, ovation: null, mlt: 0.5 });
  assert.ok(svalNoon.auroraScore > svalMid.auroraScore,
    `Svalbard polar-night dayside cusp (12 MLT: ${svalNoon.auroraScore}) must exceed nightside (0.5 MLT: ${svalMid.auroraScore})`);

  // (g) FMI 3-axis MAGNX/Y/Z parser computes van de Kamp (2026) R-index & Biot-Savart electrojet position
  const mk3AxisXml = (xVals, yVals, zVals) => {
    const out = ['<wfs:FeatureCollection>'];
    const add = (param, vals) => vals.forEach((v, i) => {
      const t = new Date(nowMs - (vals.length - 1 - i) * 2 * 60000).toISOString();
      out.push(`<wfs:member><BsWfs:BsWfsElement><BsWfs:Location><gml:Point><gml:pos>69.058 20.775</gml:pos></gml:Point></BsWfs:Location><BsWfs:Time>${t}</BsWfs:Time><BsWfs:ParameterName>${param}</BsWfs:ParameterName><BsWfs:ParameterValue>${v}</BsWfs:ParameterValue></BsWfs:BsWfsElement></wfs:member>`);
    });
    add('MAGNX_PT1M_AVG', xVals);
    add('MAGNY_PT1M_AVG', yVals);
    add('MAGNZ_PT1M_AVG', zVals);
    out.push('</wfs:FeatureCollection>');
    return out.join('');
  };
  const xBay = [11000, 11000, 11000, 11000, 10980, 10900, 10820, 10740, 10680];
  const yBay = [1200, 1200, 1200, 1200, 1210, 1245, 1210, 1260, 1220];
  const zOverhead = [51000, 51000, 51000, 51000, 51005, 51010, 51000, 51015, 51010];
  const fmi3 = api.parseFmiMagnetometerWfs(mk3AxisXml(xBay, yBay, zOverhead), 69.05, 20.78, nowMs);
  assert.ok(fmi3 && fmi3.active && Number.isFinite(fmi3.rIndex10m) && fmi3.rIndex10m >= 95,
    `3-axis FMI parser must compute active R-index >=95, got ${JSON.stringify(fmi3?.rIndex10m)}`);
  assert.equal(fmi3.electrojetPos, 'overhead', `Small dZ with -320 nT bay must triangulate overhead electrojet, got ${fmi3.electrojetPos}`);

  // (h) Restored dew_point_2m, true N-model IV-BMA & trace-drizzle outlier guard
  const omEx = api.extractOpenMeteoModelHourly({
    time: ['2026-12-24T22:00'],
    cloud_cover_ecmwf_ifs025: [10], dew_point_2m_ecmwf_ifs025: [-24.2]
  }, 'ecmwf_ifs025');
  assert.deepEqual(omEx?.dew_point_2m, [-24.2], 'extractOpenMeteoModelHourly must preserve dew_point_2m for iceFogRisk');
  const mkH = (b, pr = 0) => [{ dtMs: nowMs, block: b, clear: 100 - b, cloudLow: b, cloudMid: b, cloudHigh: 0, precip: pr, temp: -5, isDay: false, txt: '' }];
  const bmaW = api.computeMultiModelBmaWeights([mkH(100)[0], mkH(0)[0], mkH(100)[0], mkH(100)[0]], { effCloud: 0, clearScope: 'all-sky' }, 2, 10);
  const blended4 = api.blendMultiModelHourly([mkH(100), mkH(0), mkH(100), mkH(100)], { bmaWeights: bmaW });
  assert.ok(Array.isArray(bmaW) && bmaW[1] > 0.7 && blended4[0].block <= 25,
    `True 4-model IV-BMA must favor hitting ECMWF (<=25%), got ${blended4[0].block}% (w=${JSON.stringify(bmaW)})`);
  const clearTrace = api.blendMultiModelHourly([mkH(10, 0), mkH(10, 0.1), mkH(10, 0), mkH(10, 0)]);
  assert.equal(clearTrace[0].precip, 0, 'Lone 0.1 mm/h trace drizzle on clear 10% sky must be suppressed');

  // (i) WMO cumulative METAR layers, MIFG/IC fog, monotonic resolveScopeAdjustedObs & front-safe / anisotropic OI
  assert.equal(api.parseMetarSkyCover([], [], '', 'METAR ENTC 241000Z 18005KT 9999 SCT020 SCT080')?.effCloud, 44);
  assert.equal(api.parseMetarSkyCover([], [], '', 'METAR ENTC 241000Z 18005KT 9999 SCT020 BKN080')?.effCloud, 75);
  assert.equal(api.parseMetarSkyCover(['CLR'], [null], 'MIFG', 'METAR PAFA 241000Z 00000KT 2SM MIFG CLR')?.effCloud, 55);
  const hMid80 = { block: 76, cloudLow: 0, cloudMid: 80, cloudHigh: 50 };
  const sClr = api.resolveScopeAdjustedObs({ effCloud: 0, clearScope: 'ceilometer-12kft' }, hMid80);
  const sFew = api.resolveScopeAdjustedObs({ effCloud: 19, clearScope: 'ceilometer-12kft' }, hMid80);
  assert.ok(sFew >= sClr, `resolveScopeAdjustedObs must be monotonic (${sClr}% -> ${sFew}%)`);
  const frontHrs = [0, 95, 100, 100].map((b, i) => ({
    dtMs: nowMs + i * 3600000, block: b, clear: 100 - b, cloudLow: b, cloudMid: b, cloudHigh: 0, precip: i >= 1 ? 1.5 : 0, temp: -4, isDay: false, txt: '🌟 晴'
  }));
  const frontFus = api.assimilateMetarNowcast(frontHrs, { effCloud: 0, clearScope: 'all-sky', ageMin: 10, hasPrecipFog: false }, 2);
  assert.ok(frontFus.hours[1].block >= 80, `Incoming 1.5 mm/h blizzard must not be erased to clear, got ${frontFus.hours[1].block}%`);
  const ridgeFus = api.assimilateMetarNowcast(
    [{ dtMs: nowMs, block: 10, clear: 90, isDay: false, precip: 0, temp: -5 }],
    { effCloud: 100, clearScope: 'all-sky', ageMin: 10, hasPrecipFog: false },
    45,
    { stationNwpCloud0: 95 }
  );
  assert.ok(ridgeFus.hours[0].block <= 25, `Anisotropic cross-ridge guard must protect lee-side clear hole from coastal stratus, got ${ridgeFus.hours[0].block}%`);
});

test('100. v97 Global Aurora-Zone Accuracy (Harbin/East Asia/Siberia/Global METAR & Glare), Trad->Simp Search, BKN/// + FU/HZ METAR, Global Brand & Zero-PNG Trust Sheet Containment', () => {
  // (a) Traditional Chinese search normalization + universal toSimplifiedPlace / toTraditionalPlace
  assert.equal(api.normalizeChineseCityQuery('哈爾濱'), 'Harbin');
  assert.equal(api.normalizeChineseCityQuery('漠河'), 'Mohe');
  assert.equal(api.normalizeChineseCityQuery('長春'), 'Changchun');
  assert.equal(api.normalizeChineseCityQuery('瀋陽'), 'Shenyang');
  assert.equal(api.normalizeChineseCityQuery('烏魯木齊'), 'Urumqi');
  assert.equal(api.normalizeChineseCityQuery('摩爾曼斯克'), 'Murmansk');
  assert.equal(api.toSimplifiedPlace('哈爾濱市'), '哈尔滨市');
  assert.equal(api.toSimplifiedPlace('滿洲里'), '满洲里');
  assert.equal(api.toTraditionalPlace('哈尔滨太平国际机场'), '哈爾濱太平國際機場');

  // (b) Global aurora-capable live METAR coverage across all 6 bands (>=120 verified airports)
  assert.ok(api.METAR_STATIONS.length >= 120, `Expected >=120 global METAR airports, got ${api.METAR_STATIONS.length}`);
  for (const [label, lat, lon, expectedIcao] of [
    ['Harbin', 45.75, 126.65, 'ZYHB'],
    ['Changchun', 43.89, 125.32, 'ZYCC'],
    ['Shenyang', 41.80, 123.43, 'ZYTX'],
    ['Urumqi', 43.83, 87.62, 'ZWWW'],
    ['Beijing', 39.90, 116.41, 'ZBAA'],
    ['Asahikawa', 43.77, 142.37, 'RJEC'],
    ['Murmansk', 68.96, 33.08, 'ULMM'],
    ['Yakutsk', 62.03, 129.68, 'UEEE'],
    ['Montreal', 45.50, -73.57, 'CYUL'],
    ['Chicago', 41.88, -87.63, 'KORD'],
    ['Berlin', 52.52, 13.41, 'EDDB'],
    ['Melbourne', -37.81, 144.96, 'YMML']
  ]) {
    const st = api.findNearestMetarStation(lat, lon);
    assert.equal(st?.icao, expectedIcao, `${label} must match live METAR ${expectedIcao}, got ${st?.icao}`);
  }

  // (c) Global METAR parser fixes: unknown-height BKN/// recovery, wildfire smoke FU, dense winter haze HZ <= 3000m
  const sapporoUnk = api.parseMetarSkyCover(['FEW', 'SCT'], [1000, 5000], '', 'METAR RJCC 241330Z 03004KT 9999 FEW010 SCT050 BKN/// M03/M06 Q1021');
  assert.equal(sapporoUnk?.effCloud, 75, `BKN/// omitted from JSON skyc must still resolve to 75% BKN, got ${sapporoUnk?.effCloud}`);
  const harbinSnow = api.parseMetarSkyCover(['CLR'], [null], '-SN', 'METAR ZYHB 241100Z 35004MPS 9999 -SN NSC M21/M24 Q1031 NOSIG');
  assert.equal(harbinSnow?.effCloud, 85, `Harbin -SN NSC must resolve to 85% precip occlusion, got ${harbinSnow?.effCloud}`);
  const harbinHaze = api.parseMetarSkyCover([], [], 'HZ', 'METAR ZYHB 241100Z 35004MPS 3000 HZ NSC M18/M22 Q1031 NOSIG');
  assert.equal(harbinHaze?.effCloud, 45, `Dense winter smog 3000 HZ must attenuate clear sky to >=45%, got ${harbinHaze?.effCloud}`);
  const mildHaze = api.parseMetarSkyCover([], [], 'HZ', 'METAR ZYHB 241100Z 35004MPS 9999 HZ NSC M18/M22 Q1031 NOSIG');
  assert.equal(mildHaze?.effCloud, 0, `High-visibility 9999 HZ must stay clear (0%), got ${mildHaze?.effCloud}`);
  const wildfireSmoke = api.parseMetarSkyCover(['CLR'], [null], 'FU', 'METAR PAFA 150653Z 00000KT 2SM FU CLR 14/08 A2992');
  assert.equal(wildfireSmoke?.effCloud, 55, `Wildfire smoke FU must attenuate sky to >=55%, got ${wildfireSmoke?.effCloud}`);

  // (d) Harbin 10M-metro urban skyglow + geomagnetic storm calibration (Quiet/G1 blocked; G4/G5 strong)
  const hrbGlare = api.estimateUrbanSkyglow({ lat: 45.7567, lon: 126.6424, auroraScore: 68, lang: 'zh' });
  assert.equal(hrbGlare.level, 'strong', `Downtown Harbin must report strong urban skyglow, got ${hrbGlare.level}`);
  assert.equal(hrbGlare.cityName, '哈爾濱');
  const hrbQuiet = api.computeAuroraScore({ lat: 45.75, lon: 126.65, cloudNow: 10, sunAlt: -25, bz: 1, speed: 380, kp: 3.7, ovation: 0, mlt: 20.5 });
  assert.equal(hrbQuiet.outOfZone, 'need-storm', 'Harbin at Kp 3.7 must honestly report need-storm');
  const hrbG5 = api.computeAuroraScore({ lat: 45.75, lon: 126.65, cloudNow: 10, sunAlt: -25, bz: -35, speed: 850, kp: 9.0, ovation: 40, pdyn: 25, dst: -412, mlt: 0.5 });
  assert.ok(hrbG5.total >= 75 && !hrbG5.outOfZone, `Harbin G5 superstorm must score >=75, got ${hrbG5.total}`);

  // (e) Option A global brand (preserving /nordic-aurora-radar/ URL), zero-PNG button copy & Trust Sheet overflow containment
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const manifestJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const i18nJs = fs.readFileSync(path.join(ROOT, 'src/i18n.js'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.ok(indexHtml.includes('<title>Aurora Radar｜極光即時雷達'), 'index.html title must use global Aurora Radar brand');
  assert.ok(indexHtml.includes('https://ohwhatif.com/nordic-aurora-radar/'), 'Canonical URL must stay /nordic-aurora-radar/ for zero broken links');
  assert.equal(manifestJson.name, 'Aurora Radar｜極光即時雷達');
  assert.ok(!indexHtml.includes('（PNG）') && !i18nJs.includes('PNG'), 'User-facing button labels must never contain technical PNG jargon');
  assert.ok(cssSrc.includes('.sheet-quick-actions {\n  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr))'),
    '.sheet-quick-actions must use minmax(0, 1fr) to prevent mobile horizontal blowout');
  assert.ok(cssSrc.includes('overflow-x: hidden; overflow-y: auto;'), '.sheet-body must lock overflow-x: hidden');
});

test('101. v98 Multi-Device Button/Layout Hardening, Zero Traveler UI Jargon, Global Share Card Brand & EN Overhead Cue', async () => {
  const cssSrc = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
  const shareSrc = fs.readFileSync(path.join(ROOT, 'src/share-card.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

  // (a) Top segmented nav selector bug fixed (zero dead .bottom-nav-inner typo!) + Tab 3 card containment + mobile 1-col tiers + Standby XL wrap
  assert.ok(!cssSrc.includes('.bottom-nav-inner'), 'styles.css must never contain dead .bottom-nav-inner selector typo');
  assert.ok(cssSrc.includes('.bottom-inner { display: inline-grid; grid-template-columns: repeat(3, auto); gap: 2px; }'),
    'styles.css must size tablet/landscape .bottom-inner tracks with repeat(3, auto)');
  assert.ok(cssSrc.includes('.ts-tiers { display: grid; grid-template-columns: 1fr;'),
    '.ts-tiers must default to 1-column on mobile phones to prevent skinny multi-line crush');
  assert.ok(cssSrc.includes('body.a11y-large .sb-hdr { flex-wrap: wrap;'),
    'Standby HUD header must wrap cleanly under a11y-large so city name never truncates to ellipsis');
  assert.ok(cssSrc.includes('body.a11y-large .fc-conf-btn { white-space: normal;'),
    '#fcConfBtn must allow clean wrapping under a11y-large/xlarge to prevent 24px XXL horizontal overflow');
  assert.ok(swSrc.includes("CACHE_NAME = 'aurora-radar-shell-v110'"), 'sw.js CACHE_NAME must match v110');
  assert.ok(!appSrc.includes('附近實測') && !appSrc.includes('模式預估') && !appSrc.includes('遠距測站'), 'Hero #fSkySub must never glue internal weather-source tags onto outdoor temperature');

  // (b) Zero NWP/ENS/MHD/Hp30/AUC jargon in traveler-facing Trust Sheet stat grid, verification card & confidence copy
  const { renderTrustStatGrid } = await import('../src/i18n.js');
  for (const pos of [
    { lat: 69.65, lon: 18.96 },
    { lat: 64.84, lon: -147.72 },
    { lat: -45.03, lon: 168.66 },
    { lat: 45.75, lon: 126.65 }
  ]) {
    for (const en of [false, true]) {
      const fake = { innerHTML: '' };
      renderTrustStatGrid((id) => (id === 'tsStatGrid' ? fake : null), pos, en);
      assert.ok(!/\b(NWP|ENS|MHD|Hp30|AUC|PNG)\b/.test(fake.innerHTML),
        `tsStatGrid leaked engineering jargon (${pos.lat},${pos.lon},en=${en}): ${fake.innerHTML}`);
    }
  }
  assert.ok(!htmlSrc.includes('MHD Dst'), 'index.html static fallback must not show MHD Dst jargon');
  assert.ok(!appSrc.includes('30d GFZ Hp30') && !appSrc.includes('L1 ROC-AUC') && !appSrc.includes('raw NWP output'),
    'Traveler-facing Trust Sheet cards must not leak Hp30, ROC-AUC, or raw NWP jargon');
  const expEn = api.explainAuroraScore({
    lat: 45.75, lon: 126.65, cloudNow: 45, sunAlt: -25, kp: 5.0, bz: -6, speed: 500, mlt: 23,
    usedMet: false,
    cloudConsensus: { metAvg3h: 20, omAvg3h: 70, diffPct: 50, level: 'low', modelCount: 2 },
    lang: 'en'
  });
  assert.ok(!/\bNWP\b/.test(`${expEn.confidence.badge} ${expEn.confidence.detail}`), `Confidence detail leaked NWP jargon: ${expEn.confidence.detail}`);

  // (c) Global Share Card top brand stamp & EN high-lat expanded-oval overhead direction cue
  assert.ok(shareSrc.includes("ctx.fillText('AURORA RADAR'") && !shareSrc.includes("ctx.fillText('NORDIC AURORA RADAR'"),
    'Share Card must use global AURORA RADAR header stamp');
  const { buildHeroViewModel } = await import('../src/copy-formatters.js');
  const vmTromso = buildHeroViewModel({
    pos: { lat: 69.65, lon: 18.96 },
    sc: { total: 48, skyScore: 55, auroraScore: 90, darkScore: 99, effKp: 6.2, magLat: 67, isTooBright: false, outOfZone: null },
    kp: 5.0, mltNow: 23,
    act: { actionType: 'go', title: 'Go out now' },
    en: true
  });
  assert.ok(/overhead/i.test(vmTromso.heroCue),
    `Tromsø expanded-oval EN heroCue must explicitly mention overhead (never ambiguous southern-only), got "${vmTromso.heroCue}"`);
});

test('102. v99 Asia & Global Low-Lat Full-Stack Upgrade: 139+ METARs, MMB/ARS Magnetometers, Border-Safe Corridors, 630nm G3 Red-Aurora Camera Guidance & Hokkaido Roads', async () => {
  // (a) Expanded live-verified Asian & Siberian METAR ceilometer coverage
  assert.ok(api.METAR_STATIONS.length >= 135, `Expected >=135 global METAR stations, got ${api.METAR_STATIONS.length}`);
  for (const [label, lat, lon, expectedIcao] of [
    ['Wakkanai', 45.4156, 141.6731, 'RJCW'],
    ['Monbetsu', 44.3563, 143.3544, 'RJEB'],
    ['Nakashibetsu', 43.578, 144.960, 'RJCN'],
    ['Norilsk', 69.3558, 88.1893, 'UOOO'],
    ['Salekhard', 66.53, 66.60, 'USDD'],
    ['Ulaanbaatar', 47.92, 106.92, 'ZMCK'],
    ['Oskemen/Altay-W', 50.03, 82.50, 'UASK'],
    ['Blagoveshchensk/Heihe', 50.25, 127.53, 'UHBB']
  ]) {
    const st = api.findNearestMetarStation(lat, lon, 120);
    assert.equal(st?.icao, expectedIcao, `${label} must resolve to live METAR ${expectedIcao}, got ${st?.icao}`);
  }

  // (b) Live-verified Asian/Eurasian INTERMAGNET ground magnetometers (MMB Hokkaido & ARS Urals/Siberia)
  const mmb = api.findNearestIntermagnetStation(43.4622, 143.7736);
  assert.equal(mmb?.code, 'MMB', 'Rikubetsu must match JMA Memambetsu (MMB) observatory');
  assert.equal(mmb?.regime, 'midlat-mpb', 'MMB must use midlat-mpb high-pass guard to avoid Sq/Dst double-counting');
  assert.ok(mmb.distKm < 70, `Rikubetsu->MMB expected <70 km, got ${mmb.distKm}`);
  const ars = api.findNearestIntermagnetStation(56.8389, 60.6057);
  assert.equal(ars?.code, 'ARS', 'Yekaterinburg must match Arti (ARS) observatory');

  // (c) Border-safe & ocean-safe curated Asian chase corridors
  for (const [name, lat, lon, maxLat] of [
    ['Wakkanai', 45.42, 141.67, 45.55],
    ['Nayoro', 44.36, 142.46, 44.60],
    ['Rikubetsu', 43.46, 143.77, 44.10],
    ['Sapporo', 43.06, 141.35, 43.50],
    ['Mohe', 52.97, 122.53, 53.55],
    ['Altay/Hemu', 48.57, 87.44, 48.80],
    ['Harbin', 45.76, 126.64, 46.20],
    ['Murmansk', 68.96, 33.08, 69.40],
    ['Yakutsk', 62.03, 129.73, 62.80]
  ]) {
    const pts = api.computeCompassPoints(lat, lon);
    assert.ok(pts.length >= 4, `${name} must return here + >=3 curated corridors`);
    assert.ok(pts.slice(1).every(p => !p.isGeneric && p.lat <= maxLat),
      `${name} corridors must be curated and border/ocean safe (lat <= ${maxLat}): ${JSON.stringify(pts.slice(1))}`);
  }

  // (d) Hemisphere-honest 630nm G3 low-latitude red-aurora camera guidance (without inflating general score!)
  const scHkdG3 = api.computeAuroraScore({
    lat: 43.4622, lon: 143.7736, cloudNow: 5, sunAlt: -25,
    kp: 7.0, bz: -15, speed: 620, dst: -110, pdyn: 12, effMoonPct: 10, mlt: 23.5
  });
  assert.ok(scHkdG3.total < 18, `Rikubetsu G3 general score must stay <18 (no false-alarm hype), got ${scHkdG3.total}`);
  const geomHkdG3 = api.computeViewingGeometry({ lat: 43.4622, lon: 143.7736, kp: 7.0, mlt: 23.5, pdyn: 12, lang: 'zh' });
  const modeZh = api.classifyViewingMode({ scoreObj: scHkdG3, geom: geomHkdG3, effMoonPct: 10, lang: 'zh' });
  const modeEn = api.classifyViewingMode({ scoreObj: scHkdG3, geom: geomHkdG3, effMoonPct: 10, lang: 'en' });
  assert.equal(modeZh.tier, 'camera-red-lowlat', 'Hokkaido G3 must classify as camera-red-lowlat');
  assert.ok(modeZh.text.includes('北方低空') && modeZh.text.includes('暗紅極光'), `Unexpected ZH red-aurora text: ${modeZh.text}`);
  assert.ok(/northern red glow/i.test(modeEn.text), `Unexpected EN red-aurora text: ${modeEn.text}`);

  const { buildHeroViewModel } = await import('../src/copy-formatters.js');
  const vmHkd = buildHeroViewModel({
    pos: { lat: 43.4622, lon: 143.7736 }, sc: scHkdG3, kp: 7.0, mltNow: 23.5,
    act: { actionType: 'sleep', title: '靜待後續' }, en: false
  });
  assert.equal(vmHkd.eyeTone, 'muted', 'Hokkaido G3 naked-eye tone must remain muted');
  assert.ok(vmHkd.camText.includes('北方低空') && vmHkd.camText.includes('紅光'), `Unexpected Hokkaido G3 camText: ${vmHkd.camText}`);
  assert.ok(vmHkd.heroCue.includes('北方低空') && vmHkd.heroCue.includes('暗紅極光'), `Unexpected Hokkaido G3 heroCue: ${vmHkd.heroCue}`);

  // Southern hemisphere mirror: Melbourne G3 points SOUTH, never north
  const scMelG3 = api.computeAuroraScore({
    lat: -37.8136, lon: 144.9631, cloudNow: 5, sunAlt: -25,
    kp: 7.0, bz: -15, speed: 620, dst: -110, pdyn: 12, effMoonPct: 10, mlt: 23.5
  });
  const geomMelG3 = api.computeViewingGeometry({ lat: -37.8136, lon: 144.9631, kp: 7.0, mlt: 23.5, pdyn: 12, lang: 'zh' });
  const modeMelZh = api.classifyViewingMode({ scoreObj: scMelG3, geom: geomMelG3, effMoonPct: 10, lang: 'zh' });
  if (modeMelZh.tier === 'camera-red-lowlat') {
    assert.ok(modeMelZh.text.includes('南方低空') && !modeMelZh.text.includes('北方'), `Melbourne must point south: ${modeMelZh.text}`);
  }

  // (e) Asian search aliases, zero-CJK EN corridor labels, JMA 5 km Trust Sheet credit, Hokkaido official road links & Picker Asia group
  assert.equal(api.normalizeChineseCityQuery('陸別'), 'Rikubetsu');
  assert.equal(api.normalizeChineseCityQuery('名寄'), 'Nayoro');
  assert.equal(api.normalizeChineseCityQuery('禾木'), 'Altay');
  assert.equal(api.normalizeChineseCityQuery('北紅村'), 'Mohe');
  assert.equal(api.normalizeChineseCityQuery('諾里爾斯克'), 'Norilsk');
  assert.equal(api.normalizeChineseCityQuery('烏蘭巴托'), 'Ulaanbaatar');
  for (const pt of api.computeCompassPoints(43.46, 143.77).slice(1)) {
    const enLbl = api.tDirLabel(pt.label, 'en');
    assert.ok(!/[\u4e00-\u9fff]/.test(enLbl), `Rikubetsu EN corridor label leaked CJK: "${enLbl}"`);
  }

  const { renderTrustStatGrid } = await import('../src/i18n.js');
  const fakeJma = { innerHTML: '' };
  renderTrustStatGrid((id) => (id === 'tsStatGrid' ? fakeJma : null), { lat: 43.4622, lon: 143.7736 }, true);
  assert.ok(fakeJma.innerHTML.includes('Japan Met 5 km') && fakeJma.innerHTML.includes('MMB station'),
    `Hokkaido Trust Sheet must show Japan Met 5 km and MMB station, got ${fakeJma.innerHTML}`);

  const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
  assert.ok(htmlSrc.includes('id="pickerGrpAsia"') && htmlSrc.includes('北海道陸別') && htmlSrc.includes('漠河 Mohe'),
    'index.html picker must expose Asia & Northern Eurasia preset city group');
  assert.ok(appSrc.includes('northern-road.ceri.go.jp/navi/') && appSrc.includes('info-road.hdb.hkd.mlit.go.jp'),
    'src/app.js must provide official Hokkaido MLIT & CERI winter road links');
});

test('103. v100 Global Accuracy Upgrade & Physics-First Carpet-Sweep Refactor: JMA 4-Center NWP, 17 INTERMAGNET Mags, 164 METARs + C0 75km Taper, 190 DEM Horizons, Null-Safety Fixes & Zero Unnecessary Exports', async () => {
  // (a) Ablation-proven Japan JMA 4-center ensemble routing (1,550 real METAR hours: RJCC -1.19 pts, RJCW -2.38 pts)
  assert.deepEqual(
    api.selectOpenMeteoModels(43.4622, 143.7736),
    ['jma_seamless', 'ecmwf_ifs025', 'ukmo_seamless', 'icon_seamless'],
    'Japan coordinates must explicitly use jma_seamless 4-center ensemble'
  );
  assert.deepEqual(
    api.selectOpenMeteoModels(62.454, -114.372),
    ['best_match', 'ecmwf_ifs025', 'ukmo_seamless', 'icon_seamless'],
    'Canada must keep proven optimal best_match 4-center ensemble'
  );

  // (b) Smooth C0 50..75 km METAR distance taper (bit-identical <=50km, unlocks Rikubetsu 56km & Stewart Island 56km, zero cliff!)
  const stRiku = api.findNearestMetarStation(43.4622, 143.7736);
  assert.equal(stRiku?.icao, 'RJCM', `Rikubetsu must now resolve RJCM (~56 km) within 75 km C0 taper, got ${JSON.stringify(stRiku)}`);
  const stStew = api.findNearestMetarStation(-46.8989, 168.1282);
  assert.equal(stStew?.icao, 'NZNV', `Stewart Island must now resolve NZNV (~56 km) within 75 km C0 taper, got ${JSON.stringify(stStew)}`);
  const baseHrs = Array.from({ length: 10 }, (_, i) => ({
    dtMs: Date.UTC(2026, 11, 25, 12 + i), block: 10, clear: 90, temp: -5, precip: 0, isDay: false, txt: '🌟 晴'
  }));
  const ovcObs = { effCloud: 95, ageMin: 10, clearScope: 'all-sky', source: 'IEM' };
  const f50 = api.assimilateMetarNowcast(baseHrs, ovcObs, 50);
  const f56 = api.assimilateMetarNowcast(baseHrs, ovcObs, 56);
  const f74 = api.assimilateMetarNowcast(baseHrs, ovcObs, 74);
  const f75 = api.assimilateMetarNowcast(baseHrs, ovcObs, 75);
  assert.equal(f56.applied, true, '56 km station (Rikubetsu/Stewart Is) must apply smoothly');
  assert.ok(f50.weight0 > f56.weight0 && f56.weight0 > f74.weight0 && f74.weight0 > 0,
    `OI spatial weight must taper monotonically to 0 across 50->56->74 km: ${f50.weight0}, ${f56.weight0}, ${f74.weight0}`);
  assert.equal(f75.applied, false, '>=75 km must cleanly reach 0 / unapplied');

  // (c) 13 new live-verified METAR stations (total >= 160)
  assert.ok(api.METAR_STATIONS.length >= 160, `Expected >=160 global METAR stations, got ${api.METAR_STATIONS.length}`);
  for (const [label, lat, lon, expectedIcao] of [
    ['Ilulissat', 69.2198, -51.0986, 'BGJN'],
    ['Faroes/Tórshavn', 62.0107, -6.7741, 'EKVG'],
    ['El Calafate', -50.3379, -72.2648, 'SAWC'],
    ['Voyageurs MN', 48.484, -92.827, 'KINL'],
    ['Acadia ME', 44.39, -68.20, 'KBHB'],
    ['Glacier Park MT', 48.30, -114.26, 'KGPI'],
    ['Great Ocean Rd VIC', -38.15, 144.35, 'YMAV'],
    ['Orkney', 58.98, -2.96, 'EGPA']
  ]) {
    const st = api.findNearestMetarStation(lat, lon);
    assert.equal(st?.icao, expectedIcao, `${label} must resolve ${expectedIcao}, got ${st?.icao}`);
  }

  // (d) 7 new live-verified BGS GIN INTERMAGNET observatories (17 total) + 85-min hourly-batch freshness for EYR/SBA
  assert.equal(api.INTERMAGNET_MAG_STATIONS.length, 17, 'Expected 17 live-verified INTERMAGNET observatories');
  assert.equal(api.findNearestIntermagnetStation(78.2232, 15.6267)?.code, 'HRN', 'Svalbard must match Hornsund (HRN)');
  assert.equal(api.findNearestIntermagnetStation(69.2198, -51.0986)?.code, 'GDH', 'Ilulissat must match Qeqertarsuaq (GDH)');
  assert.equal(api.findNearestIntermagnetStation(53.55, 9.99)?.code, 'WNG', 'Northern Germany/Denmark must match Wingst (WNG)');
  assert.equal(api.findNearestIntermagnetStation(53.35, -6.26)?.code, 'VAL', 'Ireland must match Valentia (VAL)');
  assert.equal(api.findNearestIntermagnetStation(54.35, 18.65)?.code, 'HLP', 'Baltics/Poland must match Hel (HLP)');
  assert.equal(api.findNearestIntermagnetStation(-67.60, 62.88)?.code, 'MAW', 'East Antarctica must match Mawson (MAW)');
  assert.equal(api.findNearestIntermagnetStation(-66.28, 110.53)?.code, 'CSY', 'Casey Antarctica must match Casey (CSY)');

  // Verify 82-min lag EYR hourly-batch is accepted while 95-min stale is rejected
  const now82 = Date.UTC(2026, 11, 25, 9, 22, 0);
  const eyrSt = api.findNearestIntermagnetStation(-45.03, 168.66);
  const iagaLines = [
    ' Format                 IAGA-2002                                    |',
    ' Reported               XYZF                                         |',
    'DATE       TIME         DOY     EYRX      EYRY      EYRZ      EYRF   |'
  ];
  for (let m = 180; m >= 82; m--) {
    const dt = new Date(now82 - m * 60000);
    iagaLines.push(`${dt.toISOString().slice(0, 10)} ${dt.toISOString().slice(11, 19)}.000 359     19090.00   8555.00 -53100.00  56900.00`);
  }
  const eyrFresh = api.parseIntermagnetIaga2002(iagaLines.join('\n'), eyrSt, now82);
  assert.ok(eyrFresh && eyrFresh.ageMin === 82, `Hourly-batched EYR at 82m lag must be accepted, got ${JSON.stringify(eyrFresh)}`);

  // (e) Critical Null-to-Zero Bug Regression Guards: USGS telemetry null dropouts must NEVER inject 0 nT spikes!
  const t0 = Date.UTC(2026, 11, 25, 9, 0, 0);
  const usgsTimes = Array.from({ length: 40 }, (_, i) => new Date(t0 - (39 - i) * 60000).toISOString());
  const usgsVals = Array.from({ length: 40 }, (_, i) => (i >= 36 && i <= 38) ? null : 13200);
  const usgsParsed = api.parseUsgsMagnetometerJson(
    { times: usgsTimes, values: [{ id: 'H', values: usgsVals }] },
    { code: 'CMO', name: 'College', lat: 64.87, lon: -147.86, low: 70, high: 240 },
    t0 + 60000
  );
  assert.ok(usgsParsed && usgsParsed.bayDropNt < 5 && usgsParsed.active === false,
    `Consecutive USGS null dropouts must NEVER coerce to 0 nT fake substorm spikes, got ${JSON.stringify(usgsParsed)}`);

  // classifyViewingMode must never treat null elevGreenDeg as < 4
  const nullGeomMode = api.classifyViewingMode({
    scoreObj: { total: 5, skyScore: 95, auroraScore: 20, effKp: 7.5, outOfZone: null, isTooBright: false },
    geom: { mode: 'low', elevUpperDeg: 10, elevGreenDeg: null, azimuthDeg: 0 },
    effMoonPct: 0, lang: 'en'
  });
  assert.notEqual(nullGeomMode.tier, 'camera-red-lowlat', 'null elevGreenDeg must never coerce to 0 < 4');

  // (f) 6 new curated global corridors (41 hubs total) + 190 Copernicus GLO-30 DEM horizon points + official road links
  for (const [name, lat, lon] of [
    ['Inverness', 57.48, -4.22],
    ['Edinburgh', 55.95, -3.19],
    ['Voyageurs', 48.48, -92.83],
    ['Acadia', 44.39, -68.20],
    ['Ushuaia', -54.80, -68.30],
    ['Great Ocean Rd', -38.35, 144.32]
  ]) {
    const pts = api.computeCompassPoints(lat, lon);
    assert.ok(pts.length >= 4 && pts.slice(1).every(p => !p.isGeneric), `${name} must resolve curated corridors`);
    for (const pt of pts.slice(1)) {
      const enLbl = api.tDirLabel(pt, 'en');
      assert.ok(!/[\u4e00-\u9fff]/.test(enLbl), `${name} EN corridor label leaked CJK: "${enLbl}"`);
    }
  }
  assert.ok(api.HORIZON_LOWER_BOUNDS.length >= 180, `Expected >=180 Copernicus GLO-30 DEM horizon entries, got ${api.HORIZON_LOWER_BOUNDS.length}`);
  const svalH = api.lookupCorridorHorizon({ lat: 78.2232, lon: 15.6267 });
  assert.ok(svalH.matched && svalH.maxDeg >= 10, `Svalbard Longyearbyen must have real DEM ridge >=10°, got ${JSON.stringify(svalH)}`);
  const ushH = api.lookupCorridorHorizon({ lat: -54.80, lon: -68.30 });
  assert.equal(ushH.matched, true, 'Ushuaia must be covered by Copernicus GLO-30 DEM horizon table');

  // (g) Zero UNNECESSARY_EXPORTs across entire src/ codebase (carpet-sweep hygiene invariant)
  const { scanExportsAndComplexity } = await import('./governance-guard.mjs');
  const audit = scanExportsAndComplexity();
  assert.equal(audit.trueDead.length, 0, `TRUE_DEAD_CODE must be 0, got ${JSON.stringify(audit.trueDead)}`);
  assert.equal(audit.unnecessaryExport.length, 0, `UNNECESSARY_EXPORT must be 0 after v100 carpet-sweep, got ${JSON.stringify(audit.unnecessaryExport)}`);
});

test('104. v101 Exhaustive State-Machine & Cross-Panel Coherence Audit: EF3A Rejection, Synoptic Expiry, Storm-vs-Kp Reconciliation, Substorm FSM & Shock/Mobility Guards', async () => {
  const { resolveStormEvent, formatStormAlertDetail } = await import('../src/copy-formatters.js');
  const { hydrateOfflineState } = await import('../src/storage.js');

  // (a) Real NOAA SWPC product_id audit: EF3A radiation-belt electrons, TIIA/TIVA radio bursts, A20F, PX2A MUST NEVER trigger cme-shock!
  const tLive = Date.parse('2026-12-25T10:26:00Z');
  const nonGeomagRows = [
    {
      product_id: 'EF3A', issue_datetime: '2026-12-25 09:27:22.663',
      message: 'Space Weather Message Code: ALTEF3\nCONTINUED ALERT: Electron 2MeV Integral Flux exceeded 1,000pfu'
    },
    {
      product_id: 'TIIA', issue_datetime: '2026-12-25 10:10:00.000',
      message: 'Space Weather Message Code: ALTTP2\nALERT: Type II Radio Emission\nEstimate Velocity: 1377 km/s'
    },
    {
      product_id: 'TIVA', issue_datetime: '2026-12-25 10:15:00.000',
      message: 'Space Weather Message Code: ALTTP4\nALERT: Type IV Radio Emission'
    },
    {
      product_id: 'A20F', issue_datetime: '2026-12-25 10:00:00.000',
      message: 'Space Weather Message Code: WATA20\nWATCH: Geomagnetic Storm Category G1 Predicted'
    },
    {
      product_id: 'PX2A', issue_datetime: '2026-12-25 10:20:00.000',
      message: 'ALERT: Proton 10MeV Integral Flux exceeded 10pfu'
    }
  ];
  const parsedNonGeomag = api.parseNoaaAlerts(nonGeomagRows, tLive);
  assert.equal(parsedNonGeomag.active, false, `Non-geomagnetic NOAA products (EF3A/TIIA/TIVA/A20F/PX2A) must never fire active storm banner, got ${JSON.stringify(parsedNonGeomag)}`);

  // (b) Synoptic Period expiry on K05A-K09A (including UTC midnight rollover) & WARSUD Valid To / SUMSUD 60m cap
  const k06Synoptic = [{
    product_id: 'K06A',
    issue_datetime: '2026-12-24 20:46:40.557',
    message: 'Space Weather Message Code: ALTK06\nALERT: Geomagnetic K-index of 6\nThreshold Reached: 2026 Dec 24 2040 UTC\nSynoptic Period: 1800-2100\nNOAA Scale: G2 - Moderate'
  }];
  assert.equal(api.parseNoaaAlerts(k06Synoptic, Date.parse('2026-12-24T20:55:00Z')).active, true, 'K06A must be active during its 1800-2100 synoptic period');
  assert.equal(api.parseNoaaAlerts(k06Synoptic, Date.parse('2026-12-24T21:15:00Z')).active, true, 'K06A stays active within 20m synoptic reporting grace');
  assert.equal(api.parseNoaaAlerts(k06Synoptic, Date.parse('2026-12-24T21:25:00Z')).active, false, 'K06A must expire cleanly once 1800-2100 synoptic period + 20m grace has passed');

  const k06MidnightLate = [{
    product_id: 'K06A',
    issue_datetime: '2026-12-25 00:06:00.000',
    message: 'ALERT: Geomagnetic K-index of 6\nSynoptic Period: 2100-2400'
  }];
  assert.equal(api.parseNoaaAlerts(k06MidnightLate, Date.parse('2026-12-25T00:15:00Z')).active, true, 'Late-posted 2100-2400 alert valid within 20m past midnight');
  assert.equal(api.parseNoaaAlerts(k06MidnightLate, Date.parse('2026-12-25T00:25:00Z')).active, false, 'Late-posted 2100-2400 alert must expire by 00:25 UTC (midnight wrap)');

  const warSudExpired = [{
    product_id: 'WARSUD',
    issue_datetime: '2026-12-25 09:30:00.000',
    message: 'WARNING: Geomagnetic Sudden Impulse expected\nValid From: 2026 Dec 25 0930 UTC\nValid To: 2026 Dec 25 1000 UTC'
  }];
  assert.equal(api.parseNoaaAlerts(warSudExpired, Date.parse('2026-12-25T09:50:00Z')).active, true, 'WARSUD active before Valid To');
  assert.equal(api.parseNoaaAlerts(warSudExpired, Date.parse('2026-12-25T10:05:00Z')).active, false, 'WARSUD must expire after Valid To');

  const sumSudRows = [{
    product_id: 'SUMSUD',
    issue_datetime: '2026-12-25 09:20:00.000',
    message: 'SUMMARY: Geomagnetic Sudden Impulse\nDeviation: 28 nT'
  }];
  assert.equal(api.parseNoaaAlerts(sumSudRows, Date.parse('2026-12-25T10:00:00Z')).active, true, 'SUMSUD active at 40 min');
  assert.equal(api.parseNoaaAlerts(sumSudRows, Date.parse('2026-12-25T10:25:00Z')).active, false, 'SUMSUD must expire after 60 min');

  const extWarn = api.parseNoaaAlerts([
    { product_id: 'K05W', issue_datetime: '2026-12-25 08:00:00.000', message: 'WARNING: Geomagnetic K-index of 5 expected\nValid To: 2026 Dec 25 1500 UTC' },
    { product_id: 'K05W', issue_datetime: '2026-12-25 10:00:00.000', message: 'EXTENDED WARNING: Geomagnetic K-index of 5 expected\nNow Valid Until: 2026 Dec 25 1800 UTC' }
  ], Date.parse('2026-12-25T10:15:00Z'));
  assert.equal(extWarn.issueTime, '2026-12-25 10:00:00.000', 'Same-rank EXTENDED WARNING must update issueTime to latest issuance');

  // (c) Cartesian Cross-Panel Storm Reconciliation Matrix (Banner vs Hero Kp vs Trust Sheet #tsStormNote)
  const alertVariants = [
    null,
    { active: true, kind: 'k-storm', gScale: 1, isWarning: false },
    { active: true, kind: 'k-storm', gScale: 2, isWarning: false },
    { active: true, kind: 'k-storm', gScale: 3, isWarning: false },
    { active: true, kind: 'k-storm', gScale: 3, isWarning: true },
    { active: true, kind: 'cme-shock', gScale: 2, isWarning: true },
    { active: true, kind: 'cme-shock', gScale: 2, isWarning: false }
  ];
  const scaleVariants = [
    null,
    { active: true, currentScale: 0, maxForecastScale: 2, peakDate: '2026-12-26' },
    { active: true, currentScale: 1, maxForecastScale: 0, peakDate: null },
    { active: true, currentScale: 2, maxForecastScale: 2, peakDate: '2026-12-26' },
    { active: true, currentScale: 3, maxForecastScale: 0, peakDate: null }
  ];
  const liveStates = [
    { name: 'quiet-north', liveKp: 1.3, effKp: 1.5, bal: { nowBz: 0.4, nextBz: 0.5, shockActive: false, avgNewell60: 1500 }, fmiMag: null, goesSub: null, quiet: true },
    { name: 'north-shock-only', liveKp: 1.4, effKp: 1.6, bal: { nowBz: 4.0, nextBz: 6.0, shockActive: true, avgNewell60: 800 }, fmiMag: null, goesSub: null, quiet: true },
    { name: 'dst-dip-active', liveKp: 2.5, effKp: 5.2, bal: { nowBz: -2.0, nextBz: -3.0, shockActive: false, avgNewell60: 4500 }, fmiMag: null, goesSub: null, quiet: false },
    { name: 'real-g3-storm', liveKp: 6.7, effKp: 7.0, bal: { nowBz: -12.0, nextBz: -14.0, shockActive: true, avgNewell60: 18000 }, fmiMag: { active: true }, goesSub: null, quiet: false }
  ];
  const scTromso = api.computeAuroraScore({ lat: 69.65, lon: 18.96, cloudNow: 10, sunAlt: -20, kp: 1.3, ovation: 10, hpiGw: 15 });
  let matrixChecks = 0;
  for (const al of alertVariants) {
    for (const scObj of scaleVariants) {
      for (const ls of liveStates) {
        const ev = resolveStormEvent({ scales: scObj, noaaAlert: al, liveKp: ls.liveKp, effKp: ls.effKp, bal: ls.bal, fmiMag: ls.fmiMag, goesSub: ls.goesSub });
        matrixChecks++;
        if (ls.quiet && ev) {
          // SM-1: Quiet live Kp MUST NEVER claim a non-shock geomagnetic storm is active right now!
          if (!ev.isShock) {
            assert.equal(ev.isActiveNow, false, `Contradiction (${ls.name}): quiet Kp ${ls.liveKp} cannot show active non-shock storm ${JSON.stringify(ev)}`);
          } else if (!ev.isWarn) {
            // SM-2: Arrived genuine SUMSUD with weak Kp MUST flag shockPendingKp=true!
            assert.equal(ev.shockPendingKp, true, `Arrived SUMSUD with quiet Kp ${ls.liveKp} must set shockPendingKp=true`);
            for (const en of [false, true]) {
              const note = formatStormAlertDetail({
                scales: scObj, noaaAlert: al, sc: scTromso, lat: 69.65, lon: 18.96, en,
                liveKp: ls.liveKp, effKp: ls.effKp, bal: ls.bal, fmiMag: ls.fmiMag, goesSub: ls.goesSub
              });
              assert.equal(note?.shockPendingKp, true, 'Trust Sheet storm note must match shockPendingKp=true');
              if (en) assert.ok(!note.title.includes('—') && !note.body.includes('—'), `EN storm note leaked em-dash: ${note.body}`);
            }
          }
        }
        // SM-3: Real active storm dip (effKp=5.2 via Dst*) or full G3 storm MUST preserve active status
        if (!ls.quiet && al?.active && !al.isWarning && al.kind === 'k-storm') {
          assert.equal(ev?.isActiveNow, true, `Active storm ${ls.name} must not be falsely suppressed`);
        }
      }
    }
  }
  assert.ok(matrixChecks >= 140, `Expected full Cartesian matrix >=140 cases, checked ${matrixChecks}`);

  // (d) Substorm Phase FSM: dying northward-Bz HSS tail & uncoupled northward pressure bump MUST stay quiet (or recovery if Dst<=-45)
  const quietMag = { active: false, level: 'quiet' };
  const hssTailLive = api.computeSubstormPhase({
    bal: { energy120: [30, 22, 17], nextBz: 0.47, avgNewell60: 6381, shockActive: false },
    fmiMag: quietMag
  });
  assert.equal(hssTailLive.phase, 'quiet', `Northward-Bz decaying HSS tail (nextBz=+0.47, energy=17) must not claim loading, got ${hssTailLive.phase}`);

  const northShockPhase = api.computeSubstormPhase({
    bal: { energy120: [4, 4, 4], nextBz: 8.0, avgNewell60: 500, shockActive: true },
    fmiMag: quietMag
  });
  assert.equal(northShockPhase.phase, 'quiet', `Uncoupled northward-Bz pressure bump must not claim active substorm, got ${northShockPhase.phase}`);

  const hssTailRecovery = api.computeSubstormPhase({
    bal: { energy120: [12], nextBz: 1.0, avgNewell60: 5000, shockActive: false },
    fmiMag: quietMag, kyotoDst: { dst: -60 }
  });
  assert.equal(hssTailRecovery.phase, 'recovery', 'Northward shutoff with Dst=-60 must transition to recovery, not loading');

  const trueLoading = api.computeSubstormPhase({
    bal: { energy120: [38], nextBz: -4.5, avgNewell60: 5200, shockActive: false },
    fmiMag: quietMag
  });
  assert.equal(trueLoading.phase, 'loading', 'Sustained southward growth phase must report loading');

  const trueShock = api.computeSubstormPhase({
    bal: { energy120: [55], nextBz: -6.0, avgNewell60: 7000, shockActive: true },
    fmiMag: quietMag
  });
  assert.equal(trueShock.phase, 'active', 'Coupled southward shock must report active');

  // (e) Mobility Safety & Uncoupled Shock Audit in isAuroraWorthViewing & synthesizeTonightAction
  const scCloudyQuiet = { total: 4, skyScore: 10, auroraScore: 8, darkScore: 100, isTooBright: false, outOfZone: null };
  const scNextQuiet = { total: 5, skyScore: 15, auroraScore: 9, darkScore: 100, isTooBright: false, outOfZone: null };
  assert.equal(
    api.isAuroraWorthViewing({ sc: scCloudyQuiet, scNext: scNextQuiet, bal: { shockActive: true, nextBz: 8.0 } }),
    false,
    'Northward-Bz pressure bump with auroraScore 8-9 must not tell travelers to chase clear skies'
  );
  const scNextShock = { total: 22, skyScore: 25, auroraScore: 75, darkScore: 100, isTooBright: false, outOfZone: null };
  const footShockAct = api.synthesizeTonightAction({
    lat: 69.65, lon: 18.96, sc: scCloudyQuiet, scNext: scNextShock,
    bal: { shockActive: true, nextBz: -9.0, etaMin: 35 }, travelMode: 'foot', lang: 'en'
  });
  assert.notEqual(footShockAct.actionType, 'drive', `On-foot traveler must never receive actionType='drive' on cloudy shock: ${JSON.stringify(footShockAct)}`);
  const svalShockAct = api.synthesizeTonightAction({
    lat: 78.22, lon: 15.63, sc: scCloudyQuiet, scNext: scNextShock,
    bal: { shockActive: true, nextBz: -9.0, etaMin: 35 }, travelMode: 'car', lang: 'zh'
  });
  assert.notEqual(svalShockAct.actionType, 'drive', `Roadless Svalbard traveler must never receive actionType='drive' on cloudy shock: ${JSON.stringify(svalShockAct)}`);

  // (f) Offline SWR hydration clears expired bal.shockActive after >=45 min
  const tSaved = Date.parse('2026-12-25T20:00:00Z');
  const hydrated = hydrateOfflineState({
    ts: tSaved, lat: 69.65, lon: 18.96, tz: 'Europe/Oslo', kp: 2.0,
    score: scTromso, scNext: scTromso,
    bal: { etaMin: 35, shockActive: true, shockJumpNpa: 4.5, nowShockJumpNpa: 3.2, energy120: [], arrivingIdx: -1 },
    hereHrs: [
      { dtMs: tSaved + 1800000, time: '21:00', block: 20, clear: 80, temp: -4, windMs: 2, precip: 0, isDay: false, sunAlt: -20 },
      { dtMs: tSaved + 5400000, time: '22:00', block: 20, clear: 80, temp: -4, windMs: 2, precip: 0, isDay: false, sunAlt: -22 }
    ]
  }, { lat: 69.65, lon: 18.96, tz: 'Europe/Oslo' }, tSaved + 55 * 60000);
  assert.equal(hydrated.renderState.bal.shockActive, false, 'Offline cache >=45m old must expire transient bal.shockActive');
  assert.equal(hydrated.renderState.bal.shockJumpNpa, 0, 'Offline cache >=45m old must reset shockJumpNpa to 0');

  // (g) Zero dead code & zero unnecessary exports maintained after v101
  const { scanExportsAndComplexity } = await import('./governance-guard.mjs');
  const audit101 = scanExportsAndComplexity();
  assert.equal(audit101.trueDead.length, 0, `TRUE_DEAD_CODE must remain 0, got ${JSON.stringify(audit101.trueDead)}`);
  assert.equal(audit101.unnecessaryExport.length, 0, `UNNECESSARY_EXPORT must remain 0, got ${JSON.stringify(audit101.unnecessaryExport)}`);
});

test('105. v103 Global 5-Locale Expansion: normalizeLang, multi-script aliases, 27 KNOWN_CITIES, Abashiri/Hulunbuir corridors & road-portal guards', async () => {
  // (a) 5-locale normalizeLang & buildShareUrl round-trip
  assert.deepEqual(api.SUPPORTED_LOCALES, ['zh', 'en', 'ja', 'ko', 'zh-Hans']);
  assert.equal(api.normalizeLang('zh-CN'), 'zh-Hans');
  assert.equal(api.normalizeLang('zh-SG'), 'zh-Hans');
  assert.equal(api.normalizeLang('zh-TW'), 'zh');
  assert.equal(api.normalizeLang('zh-HK'), 'zh');
  assert.equal(api.normalizeLang('ja-JP'), 'ja');
  assert.equal(api.normalizeLang('ko-KR'), 'ko');
  assert.equal(api.normalizeLang('en-GB'), 'en');
  for (const L of api.SUPPORTED_LOCALES) {
    const u = api.buildShareUrl('https://ohwhatif.com/nordic-aurora-radar/', { lat: 69.6492, lon: 18.9553, name: '挪威 · Tromsø', nameEn: 'Norway · Tromsø' }, L);
    assert.equal(new URL(u).searchParams.get('lang'), L, `buildShareUrl round-trip failed for ${L}`);
  }

  // (b) Multi-script JA / KO / zh-Hans city search aliases
  assert.equal(api.normalizeChineseCityQuery('トロムソ'), 'Tromso');
  assert.equal(api.normalizeChineseCityQuery('女満別'), 'Abashiri');
  assert.equal(api.normalizeChineseCityQuery('레이캬비크'), 'Reykjavik');
  assert.equal(api.normalizeChineseCityQuery('트롬쇠'), 'Tromso');
  assert.equal(api.normalizeChineseCityQuery('삿포로'), 'Sapporo');
  assert.equal(api.normalizeChineseCityQuery('哈尔滨'), 'Harbin');
  assert.equal(api.normalizeChineseCityQuery('陆别'), 'Rikubetsu');

  // (c) KNOWN_CITIES 27-hub coverage + Abashiri & Hulunbuir corridors
  const { KNOWN_CITIES } = await import('../src/geo-catalog.js');
  assert.equal(KNOWN_CITIES.length, 27, `Expected 27 KNOWN_CITIES hubs, got ${KNOWN_CITIES.length}`);
  for (const hub of ['Wakkanai', 'Rikubetsu', 'Abashiri', 'Sapporo', 'Mohe', 'Altay / Hemu', 'Harbin', 'Murmansk', 'Edinburgh']) {
    assert.ok(KNOWN_CITIES.some(c => c.en.includes(hub)), `Missing KNOWN_CITIES hub: ${hub}`);
  }
  const hasAbashiriCor = api.CHASE_CORRIDORS.some(c => Array.isArray(c.match) && Math.hypot(c.match[0] - 44.02, c.match[1] - 144.27) < 0.25);
  const hasHulunbuirCor = api.CHASE_CORRIDORS.some(c => Array.isArray(c.match) && Math.hypot(c.match[0] - 49.21, c.match[1] - 119.77) < 0.25);
  assert.ok(hasAbashiriCor, 'Abashiri [44.02, 144.27] must have a border-safe chase corridor');
  assert.ok(hasHulunbuirCor, 'Hulunbuir/Hailar [49.21, 119.77] must have a border-safe chase corridor');

  // (d) Murmansk (33.08°E) road-portal longitude guard & US/CA 511 portals in src/app.js
  const appSrc = fs.readFileSync(path.resolve('src/app.js'), 'utf8');
  assert.ok(appSrc.includes('pos.lon >= 4 && pos.lon <= 31.2'), 'Nordic road portal box must stop at lon <= 31.2 so Murmansk never shows Finland Fintraffic');
  for (const portalId of ['roadNd', 'roadMb', 'roadOn', 'roadNe']) {
    assert.ok(appSrc.includes(`id: '${portalId}'`), `Missing North America road portal ${portalId}`);
  }

  // (e) All 4 new flat locale ES modules exist in sw.js SHELL_ASSETS
  const swSrc = fs.readFileSync(path.resolve('sw.js'), 'utf8');
  for (const f of ['./src/locale-runtime.js', './src/locale-ja.js', './src/locale-ko.js', './src/locale-zh-hans.js']) {
    assert.ok(swSrc.includes(f), `sw.js SHELL_ASSETS missing ${f}`);
  }

  // (f) index.html exposes 5-locale custom red-mode-safe pickers + Asia presets + JSON-LD inLanguage
  const htmlSrc = fs.readFileSync(path.resolve('index.html'), 'utf8');
  assert.ok(htmlSrc.includes('id="langPickerBar"') && htmlSrc.includes('id="railLangMenu"'), 'Missing 5-locale picker containers');
  assert.ok(htmlSrc.includes('"inLanguage": ["zh-Hant", "en", "ja", "ko", "zh-Hans"]'), 'JSON-LD inLanguage must list all 5 locales');
  for (const city of ['Abashiri', 'Sapporo', 'Harbin']) {
    assert.ok(htmlSrc.includes(`data-lbl-en="${city}"`), `Missing Asia preset chip ${city}`);
  }
});

test('106. v108 Optical & Real-Human Ground-Truth Verification: 13 Multi-Region All-Sky Cameras, Daytime-Shutter Guard, Optical Cloud CNN & CI Gate 14', async () => {
  const { OPTICAL_CAMERAS, MULTI_YEAR_OPTICAL_BENCHMARKS, runLiveOpticalAudit } = await import('../scripts/optical-camera-audit.mjs');
  assert.equal(OPTICAL_CAMERAS.length, 13, 'Must track 13 live official scientific all-sky cameras (3 Nordic EU + 4 Alaska/Arctic + 6 Canada)');
  assert.ok(OPTICAL_CAMERAS.some(c => c.site === 'skib' && c.url.includes('fox.phys.uit.no')), 'Must include UiT Skibotn Tromsø corridor camera');
  assert.ok(OPTICAL_CAMERAS.some(c => c.site === 'sod' && c.url.includes('sgo.fi')), 'Must include SGO Sodankylä Finland camera');
  assert.ok(OPTICAL_CAMERAS.some(c => c.site === 'pfrr' && c.url.includes('smileasi_pfrr')), 'Must include UCalgary SMILE ASI Poker Flat Alaska');
  assert.ok(OPTICAL_CAMERAS.some(c => c.site === 'yknf' && c.url.includes('trexrgb_yknf')), 'Must include UCalgary Yellowknife TREx RGB');

  // Verify permanent multi-year blind optical benchmark invariants
  const au = MULTI_YEAR_OPTICAL_BENCHMARKS.aurorasaurus11yr;
  assert.equal(au.pureOpticalSamples, 19286);
  assert.ok(au.fullTelemetryRocAuc > au.rawKpOnlyRocAuc + 0.10, 'Engine must beat raw Kp by >0.10 ROC-AUC on 11-year real human eyes');
  assert.ok(au.pureL1BlindRocAuc > au.rawKpOnlyRocAuc + 0.08, 'Pure-L1 blind engine must beat raw Kp on real humans');
  assert.ok(au.withinNightDeconfoundedRocAuc > au.withinNightRawKpRocAuc + 0.10, 'Within-night de-confounded ROC must beat raw Kp');
  const th = MULTI_YEAR_OPTICAL_BENCHMARKS.themis2025NorthAmerica;
  assert.equal(th.cleanClear30mWindows, 4202);
  assert.ok(th.pureL1BlindRocAuc > th.rawKpOnlyRocAuc + 0.12, 'Pure-L1 blind engine must beat raw Kp on full-season 2025 NASA THEMIS ASI');
  const oc = MULTI_YEAR_OPTICAL_BENCHMARKS.trex2026OpticalCloud;
  assert.equal(oc.cleanNightHours, 2760);
  assert.ok(oc.layeredRocAuc > oc.rawTotalRocAuc && oc.layeredBrier < oc.rawTotalBrier, 'Layered effective cloud must beat raw total on optical all-sky camera cloud CNN');

  // Verify nighttime-stale rejection vs daytime shutter-closed separation (mocked fetch, zero network!)
  // Case A: 2026-12-28T22:45Z -> Nordic EU (skib/sod/oul) is astronomical night; Canada/Alaska (pina/luck/pfrr/tool) is daytime!
  const dayMixMs = Date.UTC(2026, 11, 28, 22, 45, 0);
  const mixRes = await runLiveOpticalAudit({
    nowMs: dayMixMs,
    hpMap: new Map([[Math.floor(dayMixMs / 1800000), 2.0]]),
    l1Latest: { bz: 1, speed: 380, newell: 1200 },
    causalDstStar: -5,
    ledgerOpticalGraded: [],
    prevOpticalAudit: null,
    fetchWithRetry: async () => ({
      headers: { get: () => '2026-12-19T05:00:00Z' },
      json: async () => [],
      arrayBuffer: async () => new ArrayBuffer(0)
    }),
    api
  });
  const snapBySite = Object.fromEntries(mixRes.opticalAudit.latestSnapshots.map(s => [s.site, s.status]));
  assert.equal(snapBySite.skib, 'stale', 'Nighttime frozen camera (Skibotn at 22:45 UTC) must be flagged stale');
  assert.equal(snapBySite.pfrr, 'daylight_or_twilight', 'Daytime shutter-closed camera (Poker Flat AK at 22:45 UTC = 13:45 AKST) must report daylight_or_twilight, never false stale');
  assert.equal(snapBySite.yknf, 'daylight_or_twilight', 'Daytime shutter-closed camera (Yellowknife at 22:45 UTC = 15:45 MST) must report daylight_or_twilight, never false stale');
  assert.equal(mixRes.opticalAudit.camerasOnlineNow, 0);
  assert.equal(mixRes.opticalAudit.smallSampleGuard, true);
  assert.equal(mixRes.opticalAudit.rocAuc, null);

  // Verify verification/index.html, verification-page.js, Gate 14 KPI test & fixture all exist & mount cleanly
  const verHtml = fs.readFileSync(path.resolve('verification/index.html'), 'utf8');
  const verJs = fs.readFileSync(path.resolve('src/verification-page.js'), 'utf8');
  assert.ok(verHtml.includes('id="vOpticalStatus"') && verHtml.includes('id="vOpticalBody"'), 'verification/index.html must mount live optical camera monitor DOM');
  assert.ok(verHtml.includes('Aurorasaurus') && verHtml.includes('THEMIS ASI') && verHtml.includes('Optical Cloud CNN'), 'verification/index.html must publish all 3 optical benchmarks');
  assert.ok(verJs.includes('vOpticalStatus') && verJs.includes('vOpticalBody') && verJs.includes('predScoreL1'), 'src/verification-page.js must hydrate 13-cam opticalAudit & L1 scores');
  assert.ok(fs.existsSync(path.resolve('scripts/analyze-allsky-frame.py')), 'Calibrated 557.7nm Python analyzer must exist');
  assert.ok(fs.existsSync(path.resolve('scripts/audit-optical-ground-truth.mjs')), 'Reproducible Aurorasaurus audit CLI must exist');
  assert.ok(fs.existsSync(path.resolve('tests/optical-ground-truth.test.mjs')), 'Gate 14 optical ground-truth KPI gate must exist');
  assert.ok(fs.existsSync(path.resolve('tests/fixtures/optical-ground-truth-stratified.json')), 'Verbatim stratified optical ground-truth fixture must exist');
});

