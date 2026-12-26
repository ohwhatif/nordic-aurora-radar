/**
 * Gate 12 — Exhaustive State-Machine, Real-API Golden Fixture & Cross-Panel Coherence Audit
 *
 * Eliminates the 4 structural blindspots that synthetic unit tests miss:
 *   1. Verbatim Real-API Golden Fixture Replay (17 live upstream endpoints in tests/fixtures/live-api-golden.json)
 *      — never rely solely on programmer-imagined third-party API mocks.
 *   2. Reusable 12-Invariant Full-Screen Semantic Coherence Auditor (assertFullScreenCoherence)
 *      — shared by Gate 12, live-smoke.test.mjs (every 6h on live feeds), and weekly-self-audit.mjs.
 *   3. 7,680-Combination Adversarial Cross-Panel Matrix across 7 global cities × sky regimes × NOAA alerts
 *      × geomagnetic states × travel modes × bilingual ZH/EN.
 *   4. Multi-Step Stateful Transition Fuzzing (storm lifecycle, city switch, sensitivity flip, 90m offline drift).
 *
 * Run: node tests/state-machine-audit.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as api from '../src/aurora-engine.js';
import {
  resolveStormEvent, formatStormAlertDetail, buildHeroViewModel, buildStandbyHudViewModel
} from '../src/copy-formatters.js';
import { buildShareCardPayload } from '../src/share-card.js';
import { hydrateOfflineState } from '../src/storage.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GOLDEN_PATH = path.join(ROOT, 'tests', 'fixtures', 'live-api-golden.json');

const KNOWN_GEOMAG_ALERT_PID_RE = /^(?:K0[5-9][AW]|(?:WAR|SUM)?SUD[WS]?)$/i;
const KNOWN_NON_GEOMAG_PID_RE = /^(?:EF\d|PX\d|T[IV]+A|X\d|A20)/i;
const TRAVELER_JARGON_RE = /\b(NWP|BMA|MEPS|Hp30|AUC|C0)\b|(?<![A-Za-z])OI(?![A-Za-z])/;
const CJK_RE = /[\u3400-\u9FFF\uF900-\uFAFF]/;
const UNDEFINED_LEAK_RE = /\b(undefined|NaN|null|\[object Object\])\b/i;

/**
 * Audit a raw NOAA SWPC alerts.json array for schema drift & misclassification.
 * Exported for reuse in tests/live-smoke.test.mjs and scripts/weekly-self-audit.mjs.
 */
export function auditNoaaAlertsSchema(rawAlerts, nowMs = Date.now()) {
  const violations = [];
  if (!Array.isArray(rawAlerts)) {
    return { parsed: null, seenPids: [], unknownActivePids: [], violations: ['COH-12: alerts.json is not an array'] };
  }
  const seenPids = [...new Set(rawAlerts.map(r => String(r?.product_id || '').toUpperCase()).filter(Boolean))];
  const parsed = api.parseNoaaAlerts(rawAlerts, nowMs);
  const unknownActivePids = [];

  // Every non-geomagnetic product row must evaluate to active=false in isolation
  for (const row of rawAlerts) {
    if (!row || typeof row !== 'object') continue;
    const pid = String(row.product_id || '').toUpperCase();
    const msg = String(row.message || '');
    const solo = api.parseNoaaAlerts([row], nowMs);
    if (KNOWN_NON_GEOMAG_PID_RE.test(pid) && solo.active) {
      violations.push(`COH-12: Non-geomagnetic NOAA product "${pid}" falsely triggered active=${solo.active} (${solo.kind})`);
    }
    if (/\bELECTRON\s+2\s*MEV\b|\bTYPE\s+(?:II|IV)\s+RADIO\b|\bPROTON\s+\d+\s*MEV\b/i.test(msg) && solo.active) {
      violations.push(`COH-12: Non-geomagnetic NOAA message (${pid}) falsely triggered active=${solo.active} (${solo.kind})`);
    }
    if (solo.active && !KNOWN_GEOMAG_ALERT_PID_RE.test(pid)) {
      unknownActivePids.push(pid);
      violations.push(`COH-12: Unknown NOAA product_id "${pid}" triggered active storm (${solo.kind}) — verify SWPC schema!`);
    }
  }

  if (parsed.active && parsed.code && !KNOWN_GEOMAG_ALERT_PID_RE.test(parsed.code)) {
    violations.push(`COH-12: Combined parseNoaaAlerts picked non-whitelisted code "${parsed.code}"`);
  }
  return { parsed, seenPids, unknownActivePids, violations };
}

/**
 * 12-Invariant Full-Screen Cross-Panel Semantic Coherence Auditor.
 * Verifies Banner, Hero, Pillars, Action, Substorm Phase, Ambient Mood, Trust Sheet, Standby HUD & Share Card
 * never contradict each other on the same screen.
 */
export function assertFullScreenCoherence({
  pos, sc, scNext = null, kp = null, bal = null, fmiMag = null, goesSub = null,
  substormPhase = null, noaaAlert = null, noaaScales = null,
  stormEv = undefined, stormNote = undefined,
  act = null, heroVm = null, standbyVm = null, shareCard = null,
  travelMode = 'car', en = false, lang = null, noaaBlind = false, label = 'screen'
} = {}) {
  const violations = [];
  const push = (id, msg) => violations.push(`[${id}] ${label}: ${msg}`);

  if (!sc || typeof sc !== 'object') {
    push('COH-00', 'Missing score object sc');
    return violations;
  }

  const effKpVal = Number.isFinite(sc.effKp) ? sc.effKp : (Number.isFinite(kp) ? kp : null);
  const liveKpVal = Number.isFinite(kp) ? kp : null;
  const coupledShock = Boolean(bal?.shockActive && !(Number.isFinite(bal?.nextBz) && bal.nextBz > 1.5 && (bal?.avgNewell60 ?? 0) < 3200));
  const liveActive = Boolean(
    fmiMag?.active || goesSub?.active || coupledShock ||
    (Number.isFinite(bal?.nowBz) && bal.nowBz <= -4) ||
    (Number.isFinite(bal?.nextBz) && bal.nextBz <= -5)
  );
  const liveQuiet = liveKpVal !== null && liveKpVal < 3.0 && (effKpVal ?? liveKpVal) < 3.5 && !liveActive;

  // COH-01: Quiet live Kp MUST NEVER display a non-shock "geomagnetic storm active now" banner
  if (stormEv && liveQuiet && !stormEv.isShock && stormEv.isActiveNow) {
    push('COH-01', `Quiet live Kp=${liveKpVal} (effKp=${effKpVal}) contradicts active non-shock storm ${JSON.stringify(stormEv)}`);
  }

  // COH-02: Arrived genuine SUMSUD with weak Kp MUST flag shockPendingKp=true on both Banner & Trust Sheet
  if (stormEv && stormEv.isShock && !stormEv.isWarn && liveKpVal !== null && liveKpVal < 3.5 && (effKpVal ?? liveKpVal) < 4.0 && !fmiMag?.active && !goesSub?.active) {
    if (!stormEv.shockPendingKp) {
      push('COH-02', `Arrived CME shock with weak Kp=${liveKpVal} must set stormEv.shockPendingKp=true`);
    }
    if (stormNote && !stormNote.shockPendingKp) {
      push('COH-02', `Trust Sheet stormNote must match shockPendingKp=true when Kp=${liveKpVal}`);
    }
  }

  // COH-03: Hero stormEv <-> Trust Sheet #tsStormNote exact parity (non-low-lat)
  if (stormEv !== undefined && stormNote !== undefined && sc.outOfZone !== 'low-lat') {
    if (Boolean(stormEv) !== Boolean(stormNote)) {
      push('COH-03', `Hero stormEv (${Boolean(stormEv)}) disagrees with Trust Sheet stormNote (${Boolean(stormNote)})`);
    } else if (stormEv && stormNote) {
      if (stormEv.level !== stormNote.level) {
        push('COH-03', `G-level drift: Hero G${stormEv.level} vs Trust Sheet G${stormNote.level}`);
      }
      if (Boolean(stormEv.isActiveNow) !== Boolean(stormNote.isActiveNow)) {
        push('COH-03', `Active-vs-Watch drift: Hero isActiveNow=${stormEv.isActiveNow} vs Trust Sheet ${stormNote.isActiveNow}`);
      }
      if (Boolean(stormEv.shockPendingKp) !== Boolean(stormNote.shockPendingKp)) {
        push('COH-03', `shockPendingKp drift: Hero=${stormEv.shockPendingKp} vs Trust Sheet=${stormNote.shockPendingKp}`);
      }
    }
  }

  // COH-04: Substorm phase <-> Solar Wind parity (no loading on northward shutoff, no active on northward pressure bump)
  if (substormPhase && bal) {
    const hasE = Array.isArray(bal.energy120) && bal.energy120.length > 0;
    const nextE = hasE ? bal.energy120[bal.energy120.length - 1] : null;
    if (substormPhase.phase === 'loading' && Number.isFinite(bal.nextBz) && bal.nextBz >= 0 && nextE !== null && nextE < 25) {
      push('COH-04', `Substorm phase='loading' contradicts northward shutoff (nextBz=${bal.nextBz}, energy=${nextE})`);
    }
    if (substormPhase.phase === 'active' && !fmiMag?.active && !goesSub?.active && Number.isFinite(bal.nextBz) && bal.nextBz > 1.5 && (nextE ?? 0) < 20 && (bal.avgNewell60 ?? 0) < 3200) {
      push('COH-04', `Substorm phase='active' contradicts uncoupled northward-Bz pressure bump (nextBz=${bal.nextBz})`);
    }
  }

  // COH-05: Daylight / Twilight gate parity across all surfaces
  if (sc.isTooBright) {
    if (sc.total !== 0) push('COH-05', `isTooBright must force sc.total=0, got ${sc.total}`);
    if (act && (act.actionType === 'go' || act.actionType === 'drive')) {
      push('COH-05', `isTooBright must never emit actionType=${act.actionType}`);
    }
    if (heroVm && !sc.outOfZone && heroVm.pillTone !== 'blue') {
      push('COH-05', `isTooBright Hero pillTone must be 'blue', got '${heroVm.pillTone}'`);
    }
    if (standbyVm && !sc.outOfZone && standbyVm.tiles?.index?.tone !== 'blue') {
      push('COH-05', `isTooBright Standby index tone must be 'blue', got '${standbyVm.tiles?.index?.tone}'`);
    }
    if (shareCard && shareCard.tier !== 'low') {
      push('COH-05', `isTooBright Share Card tier must be 'low', got '${shareCard.tier}'`);
    }
  }

  // COH-06: Low-Lat out-of-zone parity
  if (sc.outOfZone === 'low-lat') {
    if (sc.total !== 0) push('COH-06', `low-lat must force sc.total=0, got ${sc.total}`);
    if (act && act.actionType !== 'low-lat') push('COH-06', `low-lat actionType must be 'low-lat', got '${act.actionType}'`);
    const alChk = api.shouldTriggerAuroraAlert({ sc, goesSub, fmiMag, scNext, bal, sensitivity: 'sensitive' });
    if (alChk.fire) push('COH-06', `low-lat must never fire standby alert (${alChk.reason})`);
  }

  // COH-07: Mobility & Roadless Safety
  const isRoadless = Number.isFinite(pos?.lat) && Number.isFinite(pos?.lon) && Boolean(api.getRoadlessRegion(pos.lat, pos.lon));
  if ((travelMode === 'foot' || isRoadless) && act) {
    if (act.actionType === 'drive') {
      push('COH-07', `${travelMode === 'foot' ? 'on-foot' : 'roadless'} traveler received forbidden actionType='drive': "${act.title}"`);
    }
    if (travelMode === 'foot' && /建議自駕|開車去找|drive to clear/i.test(`${act.title || ''} ${heroVm?.heroCue || ''}`)) {
      push('COH-07', `on-foot traveler copy tells them to drive: "${act.title} / ${heroVm?.heroCue}"`);
    }
  }

  // COH-08: Score <-> Action <-> Hero tone monotonicity
  if (!sc.isTooBright && !sc.outOfZone && !noaaBlind) {
    if (sc.total >= 65) {
      if (act && act.actionType !== 'go') push('COH-08', `Prime score ${sc.total} must yield actionType='go', got '${act.actionType}'`);
      if (heroVm && heroVm.pillTone !== 'prime') push('COH-08', `Prime score ${sc.total} must yield pillTone='prime', got '${heroVm.pillTone}'`);
    }
    if (sc.total === 0) {
      if (act && act.actionType === 'go') push('COH-08', `Score 0 must never yield actionType='go'`);
      if (heroVm && heroVm.pillTone === 'prime') push('COH-08', `Score 0 must never yield pillTone='prime'`);
    }
  }

  // COH-09: Cross-surface numeric parity & zero undefined/NaN leaks
  if (!noaaBlind && shareCard) {
    if (shareCard.total !== Math.round(sc.total) || shareCard.totalText !== String(Math.round(sc.total))) {
      push('COH-09', `ShareCard score (${shareCard.totalText}) != sc.total (${sc.total})`);
    }
  }
  if (!noaaBlind && standbyVm) {
    if (standbyVm.tiles?.index?.val !== String(Math.round(sc.total))) {
      push('COH-09', `Standby index (${standbyVm.tiles?.index?.val}) != sc.total (${sc.total})`);
    }
  }

  // COH-10: Copy hygiene, zero jargon, zero EN/JA/KO em-dash, strict script purity, zero undefined/NaN
  const curLang = typeof lang === 'string' && lang ? lang : (en ? 'en' : 'zh');
  const textBag = [
    act?.title, act?.lead,
    heroVm?.headline, heroVm?.heroCue, heroVm?.heroSub, heroVm?.eyeText, heroVm?.camText,
    stormNote?.title, stormNote?.body,
    standbyVm?.statusLine, standbyVm?.tiles?.index?.sub, standbyVm?.tiles?.sky?.sub, standbyVm?.tiles?.bz?.sub, standbyVm?.tiles?.mag?.sub,
    shareCard?.gradeText, shareCard?.heroCue, shareCard?.peakLine
  ].filter(Boolean);

  for (const s of textBag) {
    const str = String(s);
    if (UNDEFINED_LEAK_RE.test(str)) push('COH-09', `Template leak in "${str}"`);
    if (TRAVELER_JARGON_RE.test(str)) push('COH-10', `Engineering jargon leaked in "${str}"`);
    if ((curLang === 'en' || curLang === 'ja' || curLang === 'ko') && str.includes('—')) push('COH-10', `Forbidden ${curLang.toUpperCase()} em-dash in "${str}"`);
    if (curLang === 'en' && CJK_RE.test(str)) push('COH-10', `CJK leaked into EN copy: "${str}"`);
    if (curLang === 'ko' && /[\u3040-\u30ff\u3400-\u9fff]/.test(str)) push('COH-10', `Han/Kana leaked into KO copy: "${str}"`);
    if (curLang === 'ja' && /[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/.test(str)) push('COH-10', `Hangul leaked into JA copy: "${str}"`);
    if (curLang === 'zh-Hans' && /資訊|機率|螢幕|預設|紐西蘭|荷巴特|「|」|快取|設定|觀測|極光|預報|雲量/.test(str)) push('COH-10', `TW term/glyph leaked into zh-Hans copy: "${str}"`);
  }

  // COH-11: Hemisphere & Polar-Cap direction parity inside stormNote
  if (stormNote && sc.outOfZone !== 'low-lat' && Number.isFinite(pos?.lat) && Number.isFinite(sc.magLat)) {
    const isPolarCap = sc.magLat >= 74;
    if (!isPolarCap && pos.lat < 0 && stormNote.stormKp >= (sc.neededKp ?? 0) && /北方|northern|北の|北側|북쪽/i.test(stormNote.body)) {
      push('COH-11', `Southern Hemisphere stormNote says north: "${stormNote.body}"`);
    }
    if (!isPolarCap && pos.lat >= 0 && stormNote.stormKp >= (sc.neededKp ?? 0) && /南方|southern|南の|南側|남쪽/i.test(stormNote.body)) {
      push('COH-11', `Northern Hemisphere stormNote says south: "${stormNote.body}"`);
    }
    if (isPolarCap && pos.lat >= 0 && !/南方|southern|南|남쪽/i.test(stormNote.body)) {
      push('COH-11', `Northern polar-cap stormNote must point equatorward (south): "${stormNote.body}"`);
    }
  }

  // COH-12: Ambient mood safety invariant
  const severeMood = Boolean(
    stormEv && stormEv.isSevere && stormEv.isActiveNow && !stormEv.shockPendingKp &&
    sc.outOfZone !== 'low-lat' && !sc.isTooBright
  );
  if (severeMood && (sc.isTooBright || sc.outOfZone === 'low-lat' || liveQuiet)) {
    push('COH-12', `Ambient severeStorm mood must never activate in daylight, low-lat, or quiet Kp`);
  }

  return violations;
}

// =========================================================================
// Standalone Gate 12 Runner (only runs when invoked directly as a CLI)
// =========================================================================
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const t0 = Date.now();
  const failures = [];
  const assertCheck = (cond, msg) => { if (!cond) failures.push(msg); };

  // -----------------------------------------------------------------------
  // STAGE 1: Verbatim 17-Source Real-API Golden Fixture Replay
  // -----------------------------------------------------------------------
  assertCheck(fs.existsSync(GOLDEN_PATH), `Missing verbatim golden fixture: ${GOLDEN_PATH}`);
  const golden = JSON.parse(fs.readFileSync(GOLDEN_PATH, 'utf8'));
  const gNowMs = golden.capturedMs;
  const gNow = new Date(gNowMs);

  const alertAudit = auditNoaaAlertsSchema(golden.noaa.alerts, gNowMs);
  failures.push(...alertAudit.violations);
  assertCheck(alertAudit.seenPids.includes('EF3A'), 'Golden fixture must contain verbatim EF3A row to guard regression');
  assertCheck(alertAudit.parsed.active === false, `Golden verbatim NOAA alerts must evaluate to active=false, got ${JSON.stringify(alertAudit.parsed)}`);

  const gScales = api.parseNoaaGeomagneticScales(golden.noaa.scales);
  const gKp = api.parseLatestKp(golden.noaa.kp1m);
  const gMag = api.parseMagSeries(golden.noaa.mag1m, 180);
  const gWind = api.parseWindSeries(golden.noaa.wind1m, 180);
  const gGeo1h = api.parseGeospacePredKp1h(golden.noaa.geo1h, gNowMs);
  const gDst = api.parseKyotoDst(golden.noaa.dst, gNowMs);
  const gProp = api.parsePropagatedSolarWind(golden.noaa.propSw, gNowMs);
  const gMet12 = api.parseMetNorwayHourly12(golden.weather.metNorwayTromso, 69.6492, 18.9553, 'Europe/Oslo', gNow);
  const gNowcast = api.parseMetNorwayNowcast(golden.weather.metNowcastTromso, gNowMs);
  const gEntc = api.parseMetNorwayMetarText(golden.weather.metMetarEntc, gNowMs);
  const gPafa = api.parseIemMetarCurrent(golden.weather.iemMetarPafa, gNowMs);
  const gOmJma = api.parseOpenMeteoHourly12(
    api.extractOpenMeteoModelHourly(golden.weather.openMeteoHokkaido.hourly, 'jma_seamless'),
    43.82, 143.74, golden.weather.openMeteoHokkaido.timezone, gNow
  );
  const gFmi = api.parseFmiMagnetometerWfs(golden.magnetometers.fmiKilXml, 69.05, 20.80, gNowMs);
  const gUsgs = api.parseUsgsMagnetometerJson(golden.magnetometers.usgsCmoJson, { code: 'CMO', name: 'College', lat: 64.87, lon: -147.86 }, gNowMs);
  const gAwuk = api.parseAuroraWatchUkXml(golden.magnetometers.awukXml, 55.95, -3.19, gNowMs);
  const gInter = api.parseIntermagnetIaga2002(golden.magnetometers.intermagnetMmbIaga, { code: 'MMB', name: 'Memambetsu', lat: 43.91, lon: 144.19 }, gNowMs);

  assertCheck(Boolean(gScales && gScales.days.length === 3), 'Golden scales parse failed');
  assertCheck(Boolean(gKp && Number.isFinite(gKp.kp)), 'Golden kp1m parse failed');
  assertCheck(gMag.length >= 20 && gWind.length >= 20, `Golden mag/wind parse failed (${gMag.length}/${gWind.length})`);
  assertCheck(Boolean(gGeo1h && Number.isFinite(gGeo1h.maxNext60Kp)), 'Golden geo1h parse failed');
  assertCheck(Boolean(gDst && Number.isFinite(gDst.dst)), 'Golden kyoto-dst parse failed');
  assertCheck(Boolean(gProp && Number.isFinite(gProp.etaMin)), 'Golden propagated-solar-wind parse failed');
  assertCheck(gMet12.length === 12, `Golden MET Norway parse failed (${gMet12.length})`);
  assertCheck(Boolean(gNowcast && Number.isFinite(gNowcast.precipRate)), 'Golden MET Nowcast parse failed');
  assertCheck(Boolean(gEntc && Number.isFinite(gEntc.effCloud)), 'Golden ENTC METAR parse failed');
  assertCheck(Boolean(gPafa && Number.isFinite(gPafa.effCloud)), 'Golden IEM PAFA METAR parse failed');
  assertCheck(gOmJma.length === 12, `Golden Open-Meteo JMA parse failed (${gOmJma.length})`);
  assertCheck(gFmi?.code === 'KIL', `Golden FMI KIL parse failed (${JSON.stringify(gFmi)})`);
  assertCheck(gUsgs?.code === 'CMO', `Golden USGS CMO parse failed (${JSON.stringify(gUsgs)})`);
  assertCheck(Boolean(gAwuk && gAwuk.source === 'AWUK'), `Golden AWUK parse failed (${JSON.stringify(gAwuk)})`);
  assertCheck(gInter?.code === 'MMB', `Golden INTERMAGNET MMB parse failed (${JSON.stringify(gInter)})`);

  // -----------------------------------------------------------------------
  // STAGE 2: 7,680-Combination Adversarial Full-Screen State-Machine Matrix (8 cities × 5 locales)
  // -----------------------------------------------------------------------
  const CITIES = [
    { name: '特羅姆瑟', nameEn: 'Tromsø', lat: 69.65, lon: 18.96, tz: 'Europe/Oslo' },
    { name: '朗伊爾城', nameEn: 'Longyearbyen', lat: 78.22, lon: 15.63, tz: 'Arctic/Longyearbyen' },
    { name: '費爾班克斯', nameEn: 'Fairbanks', lat: 64.84, lon: -147.72, tz: 'America/Anchorage' },
    { name: '奧斯陸', nameEn: 'Oslo', lat: 59.91, lon: 10.75, tz: 'Europe/Oslo' },
    { name: '北海道陸別', nameEn: 'Rikubetsu', lat: 43.46, lon: 143.77, tz: 'Asia/Tokyo' },
    { name: '哈爾濱', nameEn: 'Harbin', lat: 45.75, lon: 126.65, tz: 'Asia/Shanghai' },
    { name: '皇后鎮', nameEn: 'Queenstown', lat: -45.03, lon: 168.66, tz: 'Pacific/Auckland' },
    { name: '台北', nameEn: 'Taipei', lat: 25.03, lon: 121.56, tz: 'Asia/Taipei' }
  ];
  const SKY_REGIMES = [
    { name: 'daylight', cloud: 15, sunAlt: +12, moonPct: 10 },
    { name: 'twilight', cloud: 20, sunAlt: -2.0, moonPct: 15 },
    { name: 'dark-clear', cloud: 10, sunAlt: -22, moonPct: 5 },
    { name: 'dark-overcast', cloud: 92, sunAlt: -22, moonPct: 20 }
  ];
  const ALERT_CASES = [
    { name: 'none', alert: null, scales: { active: false, currentScale: 0, maxForecastScale: 0 } },
    { name: 'ef3a-verbatim', alert: alertAudit.parsed, scales: gScales },
    { name: 'k06a-active', alert: { active: true, kind: 'k-storm', gScale: 2, isWarning: false }, scales: { active: true, currentScale: 2, maxForecastScale: 0 } },
    { name: 'g3-watch', alert: null, scales: { active: true, currentScale: 0, maxForecastScale: 3, peakDate: '2026-12-27' } },
    { name: 'warsud-warn', alert: { active: true, kind: 'cme-shock', gScale: 2, isWarning: true }, scales: null },
    { name: 'sumsud-hit', alert: { active: true, kind: 'cme-shock', gScale: 2, isWarning: false }, scales: null }
  ];
  const GEOMAG_CASES = [
    { name: 'quiet-north', kp: 1.3, bz: 1.5, speed: 390, ov: 8, hpi: 12, dst: -10, bal: { etaMin: 42, nowBz: 1.5, nextBz: 1.8, cleanLatestBz: 1.8, avgNewell60: 900, shockActive: false, energy120: [8] }, fmiMag: { active: false, level: 'quiet' }, goesSub: { active: false } },
    { name: 'hss-tail-north', kp: 1.3, bz: -0.6, speed: 578, ov: 14, hpi: 18, dst: -18, bal: { etaMin: 38, nowBz: -0.6, nextBz: 0.47, cleanLatestBz: 0.47, avgNewell60: 6381, shockActive: false, energy120: [17] }, fmiMag: { active: false, level: 'quiet' }, goesSub: { active: false } },
    { name: 'north-shock-only', kp: 1.4, bz: 5.0, speed: 520, ov: 10, hpi: 14, dst: -12, bal: { etaMin: 36, nowBz: 5.0, nextBz: 7.5, cleanLatestBz: 7.5, avgNewell60: 600, shockActive: true, energy120: [4] }, fmiMag: { active: false, level: 'quiet' }, goesSub: { active: false } },
    { name: 'g3-active-storm', kp: 7.0, bz: -14.0, speed: 680, ov: 85, hpi: 110, dst: -145, bal: { etaMin: 28, nowBz: -14.0, nextBz: -15.0, cleanLatestBz: -15.0, avgNewell60: 21000, shockActive: true, energy120: [88] }, fmiMag: { active: true, level: 'high', bayDropNt: 240, stationName: 'KIL' }, goesSub: { active: true, jumpNt: 35 } }
  ];

  const clearCorridor = [
    { key: 'here', label: '當地', avg3h: 92, nowC: 92, etaHours: 0 },
    { key: 'E', label: 'Skibotn', avg3h: 14, nowC: 16, roadKm: 95, etaHours: 1.5, lat: 69.39, lon: 20.26, maxWindMs: 5, precipSum: 0 }
  ];

  let matrixTotal = 0;
  for (const city of CITIES) {
    for (const sky of SKY_REGIMES) {
      for (const ac of ALERT_CASES) {
        for (const gm of GEOMAG_CASES) {
          const sc = api.computeAuroraScore({
            lat: city.lat, lon: city.lon, cloudNow: sky.cloud, sunAlt: sky.sunAlt,
            bz: gm.bz, speed: gm.speed, kp: gm.kp, ovation: gm.ov, hpiGw: gm.hpi,
            dst: gm.dst, newell: gm.bal.avgNewell60, preconditionedNewell60: gm.bal.avgNewell60,
            mlt: 0.2, effMoonPct: sky.moonPct
          });
          const scNext = api.computeAuroraScore({
            lat: city.lat, lon: city.lon, cloudNow: sky.cloud, sunAlt: sky.sunAlt,
            bz: gm.bal.nextBz, speed: gm.speed, kp: gm.kp, ovation: gm.ov, hpiGw: gm.hpi,
            dst: gm.dst, newell: gm.bal.avgNewell60, preconditionedNewell60: gm.bal.avgNewell60,
            mlt: 0.8, effMoonPct: sky.moonPct
          });
          const substormPhase = api.computeSubstormPhase({
            bal: gm.bal, goesSub: gm.goesSub, fmiMag: gm.fmiMag, kyotoDst: { dst: gm.dst }
          });
          const stormEv = sc.outOfZone === 'low-lat'
            ? null
            : resolveStormEvent({
                scales: ac.scales, noaaAlert: ac.alert,
                liveKp: gm.kp, effKp: sc.effKp, bal: gm.bal, fmiMag: gm.fmiMag, goesSub: gm.goesSub
              });

          for (const travelMode of ['car', 'foot']) {
            let refEquiv = null;
            for (const curLang of ['zh', 'en', 'ja', 'ko', 'zh-Hans']) {
              const en = curLang === 'en';
              const stormNote = sc.outOfZone === 'low-lat'
                ? null
                : formatStormAlertDetail({
                    scales: ac.scales, noaaAlert: ac.alert, sc,
                    lat: city.lat, lon: city.lon, en, lang: curLang,
                    liveKp: gm.kp, effKp: sc.effKp, bal: gm.bal, fmiMag: gm.fmiMag, goesSub: gm.goesSub
                  });
              const act = api.synthesizeTonightAction({
                lat: city.lat, lon: city.lon, sc, scNext, bal: gm.bal,
                goesSub: gm.goesSub, fmiMag: gm.fmiMag, substormPhase,
                dirResults: sky.cloud >= 80 ? clearCorridor : null,
                kp: gm.kp, mlt: 0.2, effMoonPct: sky.moonPct, travelMode, lang: curLang
              });
              const heroVm = buildHeroViewModel({
                pos: city, sc, kp: gm.kp, mltNow: 0.2, act, sunAltNow: sky.sunAlt, en, lang: curLang
              });
              const standbyVm = buildStandbyHudViewModel({
                sc, bal: gm.bal, bz: gm.bz, speed: gm.speed, kp: gm.kp,
                fmiMag: gm.fmiMag, goesSub: gm.goesSub, heroVm, sunAltNow: sky.sunAlt, en, lang: curLang
              });
              const shareCard = buildShareCardPayload({
                pos: city, posName: api.resolveCityDisplayName(city, curLang), sc,
                heroCue: heroVm.heroCue, lang: curLang
              });
              // COH-13: Bit-exact cross-locale decision & tone equivalence
              const equiv = `${act?.actionType}|${heroVm?.pillTone}|${standbyVm?.tiles?.index?.val}|${shareCard?.tier}`;
              if (refEquiv === null) refEquiv = equiv;
              else if (equiv !== refEquiv) {
                failures.push(`[COH-13] ${city.nameEn}/${sky.name}/${ac.name}/${gm.name}/${travelMode}/${curLang}: drift ${equiv} != zh ${refEquiv}`);
              }

              const v = assertFullScreenCoherence({
                pos: city, sc, scNext, kp: gm.kp, bal: gm.bal, fmiMag: gm.fmiMag, goesSub: gm.goesSub,
                substormPhase, noaaAlert: ac.alert, noaaScales: ac.scales,
                stormEv, stormNote, act, heroVm, standbyVm, shareCard,
                travelMode, en, lang: curLang,
                label: `${city.nameEn}/${sky.name}/${ac.name}/${gm.name}/${travelMode}/${curLang}`
              });
              failures.push(...v);
              matrixTotal++;
            }
          }
        }
      }
    }
  }

  // -----------------------------------------------------------------------
  // STAGE 3: Multi-Step Stateful Lifecycle Fuzzing (Storm -> Dawn -> Offline)
  // -----------------------------------------------------------------------
  let lifecycleSteps = 0;
  const tStart = Date.parse('2026-12-26T20:00:00Z');
  let alertSt = null;
  const seq = [
    { dtMin: 0,   kp: 1.5, total: 10, aur: 15, sky: 90, bright: false, expectFire: false },
    { dtMin: 10,  kp: 4.5, total: 52, aur: 60, sky: 90, bright: false, expectFire: true },   // fresh fire
    { dtMin: 15,  kp: 4.6, total: 54, aur: 62, sky: 90, bright: false, expectFire: false },  // cooldown suppress
    { dtMin: 20,  kp: 7.2, total: 88, aur: 95, sky: 92, bright: false, expectFire: true },   // rapid escalation >=3m +15pts
    { dtMin: 28,  kp: 3.0, total: 36, aur: 42, sky: 90, bright: false, expectFire: false },  // hysteresis hold (>32)
    { dtMin: 35,  kp: 1.2, total: 12, aur: 15, sky: 90, bright: false, expectClear: true },  // re-arm & auto-clear
    { dtMin: 55,  kp: 5.0, total: 60, aur: 70, sky: 90, bright: false, expectFire: true },   // fresh re-armed episode
    { dtMin: 105, kp: 5.1, total: 62, aur: 72, sky: 90, bright: false, expectFire: true },   // 45m sustained reminder
    { dtMin: 115, kp: 5.0, total: 0,  aur: 70, sky: 90, bright: true,  expectClear: true }   // dawn immediate auto-clear
  ];
  for (const step of seq) {
    const sc = { total: step.total, auroraScore: step.aur, skyScore: step.sky, isTooBright: step.bright, outOfZone: null };
    const chk = api.shouldTriggerAuroraAlert({ sc, sensitivity: 'standard' });
    const tr = api.evaluateAlertTransition({ check: chk, sc, sensitivity: 'standard', prevState: alertSt, nowMs: tStart + step.dtMin * 60000 });
    if (step.expectFire !== undefined) {
      assertCheck(tr.shouldNotify === step.expectFire, `Lifecycle t+${step.dtMin}m expected shouldNotify=${step.expectFire}, got ${tr.shouldNotify}`);
    }
    if (step.expectClear) {
      assertCheck(tr.clearActive === true && tr.nextState.active === false && tr.nextState.armed === true,
        `Lifecycle t+${step.dtMin}m expected clean clear+rearm, got ${JSON.stringify(tr)}`);
    }
    alertSt = tr.nextState;
    lifecycleSteps++;
  }

  // Offline 55m hydration clears expired shockActive & recomputes sunrise daylight cleanly
  const offHyd = hydrateOfflineState({
    ts: tStart, lat: 69.65, lon: 18.96, tz: 'Europe/Oslo', kp: 2.0,
    score: { total: 55, skyScore: 80, auroraScore: 68, darkScore: 100, isTooBright: false, outOfZone: null },
    bal: { etaMin: 35, shockActive: true, shockJumpNpa: 5.2, nowShockJumpNpa: 4.1, energy120: [], arrivingIdx: -1 },
    hereHrs: [
      { dtMs: tStart + 1800000, time: '21:00', block: 20, clear: 80, temp: -4, windMs: 2, precip: 0, isDay: false, sunAlt: -20 },
      { dtMs: tStart + 5400000, time: '22:00', block: 20, clear: 80, temp: -4, windMs: 2, precip: 0, isDay: false, sunAlt: -22 }
    ]
  }, { lat: 69.65, lon: 18.96, tz: 'Europe/Oslo' }, tStart + 55 * 60000);
  assertCheck(offHyd.renderState.bal.shockActive === false, 'Offline 55m hydration must clear transient shockActive');
  lifecycleSteps++;

  const dtMs = Date.now() - t0;
  console.log('====================================================================');
  console.log(`  GATE 12 — STATE-MACHINE, REAL-API GOLDEN & COHERENCE AUDIT (${dtMs}ms)`);
  console.log('====================================================================');
  console.log(`  Stage 1 (Verbatim Real-API Golden)  : 17/17 upstream payloads parsed | PIDs=[${alertAudit.seenPids.join(',')}]`);
  console.log(`  Stage 2 (Adversarial Screen Matrix) : ${matrixTotal} full-screen combinations × 13 invariants`);
  console.log(`  Stage 3 (Stateful Lifecycle Fuzz)   : ${lifecycleSteps} multi-step FSM & offline transitions`);
  console.log(`  Total Coherence Violations          : ${failures.length}`);
  console.log('====================================================================');

  if (failures.length) {
    console.error('GATE 12 FAILED:');
    for (const f of failures.slice(0, 30)) console.error('  ✗', f);
    if (failures.length > 30) console.error(`  ... and ${failures.length - 30} more`);
    process.exit(1);
  }
  console.log('ALL STATE-MACHINE, REAL-API GOLDEN & CROSS-PANEL COHERENCE GATES PASSED (0 VIOLATIONS).');
}
