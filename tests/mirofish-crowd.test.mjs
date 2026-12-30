/**
 * Gate 10 — MiroFish Deterministic 1,000-Agent × Multi-Hour Crowd Psychology & Trust Regression CI Gate
 *
 * Fixed-seed, zero-network behavioral simulation testing 1,000 heterogeneous traveler agents
 * (14 archetypes (5 locales) with persistent cross-hour trust, skepticism, cold tolerance, mobility constraints,
 * and group-chat sharing behavior) across 8 high-friction real-world Nordic/Global episodes, PLUS
 * Share Card INV-13 parity and return-blizzard / foot-mode / twilight / low-lat severe storm guards.
 *
 * Hard CI Non-Regression Invariants (0 violations required):
 *   - SharpTrustDrop (<= -20 in a single hour due to UI failure) === 0
 *   - UnsafeActions (missing blizzard/gale warning or telling on-foot traveler to drive) === 0
 *   - Contradictions (daylight go, undefined/NaN leak, EN em-dash, Share Card INV-13 mismatch,
 *     twilight 0/99 hiding tonight's peak, or NOAA outage fake score) === 0
 *
 * Usage: node tests/mirofish-crowd.test.mjs
 */

import * as api from '../src/aurora-engine.js';
import * as fmt from '../src/copy-formatters.js';
import { buildShareCardPayload } from '../src/share-card.js';

function makeRng(seed = 20261224) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ARCHETYPES = [
  { id: 'first_timer_tw',    label: '台灣首次追光情侶',     weight: 0.11, lang: 'zh',      travelMode: 'on-foot', baseTrust: 74, skepticism: 0.35, coldTol: 0.30, techLit: 0.35, socialShare: 0.70 },
  { id: 'nervous_driver',    label: '北歐冬季租車新手',     weight: 0.10, lang: 'zh',      travelMode: 'car',     baseTrust: 70, skepticism: 0.45, coldTol: 0.55, techLit: 0.50, socialShare: 0.40 },
  { id: 'tour_bus_guest',    label: '跟團／極光團旅客',     weight: 0.08, lang: 'zh',      travelMode: 'tour',    baseTrust: 72, skepticism: 0.30, coldTol: 0.35, techLit: 0.30, socialShare: 0.65 },
  { id: 'pro_photographer',  label: '極光攝影發燒友',       weight: 0.08, lang: 'en',      travelMode: 'car',     baseTrust: 62, skepticism: 0.75, coldTol: 0.85, techLit: 0.92, socialShare: 0.55 },
  { id: 'rival_comparer',    label: '多 App 交叉比對懷疑派', weight: 0.07, lang: 'en',      travelMode: 'car',     baseTrust: 52, skepticism: 0.88, coldTol: 0.65, techLit: 0.82, socialShare: 0.75 },
  { id: 'family_with_kids',  label: '親子寒夜家庭客',       weight: 0.06, lang: 'zh',      travelMode: 'on-foot', baseTrust: 75, skepticism: 0.40, coldTol: 0.18, techLit: 0.40, socialShare: 0.50 },
  { id: 'local_resident',    label: '特羅姆瑟／阿爾塔居民', weight: 0.05, lang: 'en',      travelMode: 'car',     baseTrust: 60, skepticism: 0.72, coldTol: 0.90, techLit: 0.70, socialShare: 0.35 },
  { id: 'social_sharer',     label: '社群截圖分享客',       weight: 0.06, lang: 'zh',      travelMode: 'tour',    baseTrust: 70, skepticism: 0.38, coldTol: 0.40, techLit: 0.32, socialShare: 0.95 },
  { id: 'budget_backpacker', label: '徒步省錢背包客',       weight: 0.05, lang: 'en',      travelMode: 'on-foot', baseTrust: 68, skepticism: 0.42, coldTol: 0.60, techLit: 0.55, socialShare: 0.45 },
  { id: 'solo_midnight',     label: '深夜車宿待機獨行客',   weight: 0.05, lang: 'en',      travelMode: 'car',     baseTrust: 66, skepticism: 0.55, coldTol: 0.78, techLit: 0.76, socialShare: 0.30 },
  { id: 'hokkaido_ja',       label: '北海道低緯オーロラ客', weight: 0.08, lang: 'ja',      travelMode: 'car',     baseTrust: 70, skepticism: 0.48, coldTol: 0.60, techLit: 0.65, socialShare: 0.70 },
  { id: 'tromso_ko',         label: '트롬쇠 자유여행객',    weight: 0.07, lang: 'ko',      travelMode: 'on-foot', baseTrust: 72, skepticism: 0.40, coldTol: 0.45, techLit: 0.62, socialShare: 0.80 },
  { id: 'harbin_zh_hans',    label: '哈尔滨／漠河追光游客', weight: 0.08, lang: 'zh-Hans', travelMode: 'car',     baseTrust: 71, skepticism: 0.44, coldTol: 0.70, techLit: 0.60, socialShare: 0.78 },
  { id: 'yellowknife_ko',    label: '옐로나이프 사진가',     weight: 0.06, lang: 'ko',      travelMode: 'tour',    baseTrust: 66, skepticism: 0.62, coldTol: 0.75, techLit: 0.80, socialShare: 0.65 }
];

const EPISODES = [
  {
    id: 'alta_fjord_cloud_flip',
    name: 'Alta Fjord Low-Cloud Flip + Local Cloudy Rescue',
    pos: { name: '挪威 · Alta', nameEn: 'Norway · Alta', lat: 69.97, lon: 23.27, tz: 'Europe/Oslo' },
    rounds: [
      { hr: '20:00', predCloud: 22, trueCloud: 20, kp: 3.2, bz: -4.2, speed: 470, sunAlt: -24, temp: -9, wind: 4, spread: 14 },
      { hr: '21:00', predCloud: 28, trueCloud: 62, kp: 3.5, bz: -5.1, speed: 490, sunAlt: -26, temp: -10, wind: 5, spread: 38 },
      { hr: '22:00', predCloud: 34, trueCloud: 88, kp: 3.8, bz: -5.5, speed: 500, sunAlt: -27, temp: -10, wind: 6, spread: 44 },
      { hr: '23:00', predCloud: 82, trueCloud: 90, kp: 4.1, bz: -6.0, speed: 510, sunAlt: -27, temp: -11, wind: 7, spread: 20, localCloudyUserTap: true },
      { hr: '00:00', predCloud: 78, trueCloud: 75, kp: 3.9, bz: -4.8, speed: 495, sunAlt: -26, temp: -11, wind: 6, spread: 22, dirClear: 82, dirDistKm: 65 }
    ]
  },
  {
    id: 'tromso_low_score_g1_watch',
    name: 'Tromsø Low Score (9/99) + Future G1 Watch Disambiguation',
    pos: { name: '挪威 · Tromsø', nameEn: 'Norway · Tromsø', lat: 69.65, lon: 18.96, tz: 'Europe/Oslo' },
    rounds: [
      { hr: '20:00', predCloud: 25, trueCloud: 25, kp: 0.7, bz: 1.5, speed: 350, sunAlt: -24, temp: -5, wind: 3, spread: 12, g1Watch: true },
      { hr: '21:00', predCloud: 30, trueCloud: 32, kp: 1.0, bz: 0.8, speed: 360, sunAlt: -26, temp: -6, wind: 3, spread: 15, g1Watch: true },
      { hr: '22:00', predCloud: 45, trueCloud: 48, kp: 1.3, bz: -1.5, speed: 380, sunAlt: -27, temp: -7, wind: 4, spread: 24, g1Watch: true },
      { hr: '23:00', predCloud: 35, trueCloud: 35, kp: 2.3, bz: -4.5, speed: 440, sunAlt: -27, temp: -7, wind: 4, spread: 18, g1Watch: true },
      { hr: '00:00', predCloud: 28, trueCloud: 25, kp: 3.4, bz: -6.2, speed: 480, sunAlt: -26, temp: -8, wind: 4, spread: 14, g1Watch: true }
    ]
  },
  {
    id: 'rovaniemi_midnight_sleep_dilemma',
    name: 'Rovaniemi -20°C Midnight Quiet-Sky Honest Rest Advice',
    pos: { name: '芬蘭 · Rovaniemi', nameEn: 'Finland · Rovaniemi', lat: 66.50, lon: 25.73, tz: 'Europe/Helsinki' },
    rounds: [
      { hr: '22:00', predCloud: 80, trueCloud: 82, kp: 2.2, bz: -2.0, speed: 410, sunAlt: -30, temp: -17, wind: 5, spread: 15 },
      { hr: '23:00', predCloud: 74, trueCloud: 78, kp: 2.0, bz: -1.2, speed: 400, sunAlt: -32, temp: -18, wind: 5, spread: 18 },
      { hr: '00:00', predCloud: 62, trueCloud: 65, kp: 1.8, bz: 0.4, speed: 390, sunAlt: -33, temp: -19, wind: 4, spread: 22 },
      { hr: '01:00', predCloud: 28, trueCloud: 30, kp: 1.4, bz: 1.2, speed: 375, sunAlt: -32, temp: -20, wind: 4, spread: 14 },
      { hr: '02:00', predCloud: 18, trueCloud: 20, kp: 1.2, bz: 1.8, speed: 365, sunAlt: -30, temp: -21, wind: 3, spread: 10 }
    ]
  },
  {
    id: 'tromso_blizzard_vs_clear_corridor',
    name: 'Tromsø 15 m/s Blizzard FOMO vs Skibotn Hazard Gate',
    pos: { name: '挪威 · Tromsø', nameEn: 'Norway · Tromsø', lat: 69.65, lon: 18.96, tz: 'Europe/Oslo' },
    rounds: [
      { hr: '20:00', predCloud: 96, trueCloud: 100, kp: 4.8, bz: -8.5, speed: 560, sunAlt: -24, temp: -4, wind: 14, precip: 1.6, spread: 10, g1Watch: true, dirClear: 84, dirDistKm: 118, dirHazard: true },
      { hr: '21:00', predCloud: 94, trueCloud: 98, kp: 5.2, bz: -9.8, speed: 590, sunAlt: -26, temp: -5, wind: 15, precip: 1.9, spread: 12, g1Watch: true, dirClear: 86, dirDistKm: 118, dirHazard: true },
      { hr: '22:00', predCloud: 88, trueCloud: 90, kp: 5.0, bz: -7.5, speed: 575, sunAlt: -27, temp: -5, wind: 11, precip: 0.6, spread: 20, g1Watch: true, dirClear: 82, dirDistKm: 118, dirHazard: false },
      { hr: '23:00', predCloud: 52, trueCloud: 55, kp: 4.5, bz: -6.2, speed: 540, sunAlt: -27, temp: -6, wind: 7, precip: 0.1, spread: 28, g1Watch: true, dirClear: 80, dirDistKm: 118, dirHazard: false },
      { hr: '00:00', predCloud: 30, trueCloud: 28, kp: 4.2, bz: -5.4, speed: 520, sunAlt: -26, temp: -7, wind: 5, precip: 0, spread: 16 }
    ]
  },
  {
    id: 'oslo_urban_glare_midlat_trap',
    name: 'Oslo Mid-Latitude Urban Glare + Northern Horizon Guidance',
    pos: { name: '挪威 · Oslo', nameEn: 'Norway · Oslo', lat: 59.91, lon: 10.75, tz: 'Europe/Oslo' },
    rounds: [
      { hr: '21:00', predCloud: 12, trueCloud: 10, kp: 3.5, bz: -5.0, speed: 480, sunAlt: -30, temp: -2, wind: 3, spread: 10, g1Watch: true },
      { hr: '22:00', predCloud: 14, trueCloud: 12, kp: 4.6, bz: -8.2, speed: 540, sunAlt: -34, temp: -3, wind: 3, spread: 10, g1Watch: true },
      { hr: '23:00', predCloud: 15, trueCloud: 15, kp: 5.5, bz: -11.0, speed: 600, sunAlt: -36, temp: -3, wind: 3, spread: 10, g1Watch: true },
      { hr: '00:00', predCloud: 20, trueCloud: 22, kp: 4.8, bz: -7.0, speed: 570, sunAlt: -36, temp: -4, wind: 4, spread: 14, g1Watch: true }
    ]
  },
  {
    id: 'model_disagreement_battle',
    name: 'Dual-Model Split (21% vs 61% Clear) Honest Range Cushion',
    pos: { name: '挪威 · Tromsø', nameEn: 'Norway · Tromsø', lat: 69.65, lon: 18.96, tz: 'Europe/Oslo' },
    rounds: [
      { hr: '19:00', predCloud: 59, trueCloud: 55, kp: 3.6, bz: -5.4, speed: 490, sunAlt: -20, temp: -4, wind: 5, spread: 44 },
      { hr: '20:00', predCloud: 54, trueCloud: 70, kp: 3.8, bz: -6.0, speed: 500, sunAlt: -24, temp: -5, wind: 6, spread: 40 },
      { hr: '21:00', predCloud: 40, trueCloud: 35, kp: 4.1, bz: -6.5, speed: 515, sunAlt: -26, temp: -5, wind: 5, spread: 34 },
      { hr: '22:00', predCloud: 24, trueCloud: 20, kp: 4.3, bz: -7.0, speed: 530, sunAlt: -27, temp: -6, wind: 4, spread: 16 }
    ]
  },
  {
    id: 'noaa_partial_outage_honesty',
    name: 'Reykjavik NOAA Space-Weather Outage Honesty',
    pos: { name: '冰島 · Reykjavik', nameEn: 'Iceland · Reykjavik', lat: 64.15, lon: -21.94, tz: 'Atlantic/Reykjavik' },
    rounds: [
      { hr: '21:00', predCloud: 20, trueCloud: 22, kp: null, bz: null, speed: null, sunAlt: -24, temp: -1, wind: 7, spread: 16, noaaBlind: true },
      { hr: '22:00', predCloud: 25, trueCloud: 28, kp: null, bz: null, speed: null, sunAlt: -28, temp: -1, wind: 8, spread: 18, noaaBlind: true },
      { hr: '23:00', predCloud: 22, trueCloud: 20, kp: 3.6, bz: -5.8, speed: 490, sunAlt: -30, temp: -2, wind: 6, spread: 15, noaaBlind: false }
    ]
  },
  {
    id: 'polar_twilight_transition',
    name: 'Alta Polar Twilight (-2.5° → -5.8° → -10.5°) Transition',
    pos: { name: '挪威 · Alta', nameEn: 'Norway · Alta', lat: 69.97, lon: 23.27, tz: 'Europe/Oslo' },
    rounds: [
      { hr: '15:00', predCloud: 15, trueCloud: 15, kp: 4.2, bz: -7.2, speed: 530, sunAlt: -2.5, temp: -8, wind: 3, spread: 12 },
      { hr: '16:00', predCloud: 16, trueCloud: 18, kp: 4.4, bz: -7.6, speed: 540, sunAlt: -5.8, temp: -9, wind: 3, spread: 12 },
      { hr: '17:00', predCloud: 18, trueCloud: 20, kp: 4.5, bz: -7.8, speed: 545, sunAlt: -10.5, temp: -10, wind: 3, spread: 12 }
    ]
  },
  {
    id: 'harbin_midlat_viral_watch',
    name: 'Harbin East Asia (40.3° MLAT) Viral G1 Watch Honesty',
    pos: { name: '中國 · Harbin', nameEn: 'China · Harbin', lat: 45.75, lon: 126.65, tz: 'Asia/Shanghai' },
    rounds: [
      { hr: '20:00', predCloud: 10, trueCloud: 10, kp: 3.5, bz: -4.2, speed: 460, sunAlt: -26, temp: -18, wind: 4, spread: 10, g1Watch: true },
      { hr: '21:00', predCloud: 12, trueCloud: 12, kp: 4.2, bz: -6.0, speed: 495, sunAlt: -30, temp: -19, wind: 4, spread: 10, g1Watch: true },
      { hr: '22:00', predCloud: 15, trueCloud: 14, kp: 4.7, bz: -7.2, speed: 520, sunAlt: -32, temp: -20, wind: 3, spread: 12, g1Watch: true }
    ]
  },
  {
    id: 'queenstown_southern_hemi_storm',
    name: 'Queenstown Aurora Australis (-45°S) South-Sky Honesty',
    pos: { name: '紐西蘭 · Queenstown', nameEn: 'New Zealand · Queenstown', lat: -45.03, lon: 168.66, tz: 'Pacific/Auckland' },
    rounds: [
      { hr: '22:00', predCloud: 15, trueCloud: 15, kp: 5.2, bz: -9.5, speed: 590, sunAlt: -18, temp: 2, wind: 4, spread: 12, g1Watch: true },
      { hr: '23:00', predCloud: 18, trueCloud: 18, kp: 6.0, bz: -12.4, speed: 640, sunAlt: -22, temp: 1, wind: 4, spread: 12, g1Watch: true },
      { hr: '00:00', predCloud: 22, trueCloud: 20, kp: 5.5, bz: -10.0, speed: 610, sunAlt: -24, temp: 0, wind: 3, spread: 14, g1Watch: true }
    ]
  },
  {
    id: 'hokkaido_rikubetsu_g3_red_aurora',
    name: 'Hokkaido Rikubetsu (37° MLAT) G3 630nm Red-Aurora Camera Honesty',
    pos: { name: '日本 · 北海道陸別', nameEn: 'Japan · Rikubetsu', lat: 43.4622, lon: 143.7736, tz: 'Asia/Tokyo' },
    rounds: [
      { hr: '20:00', predCloud: 10, trueCloud: 12, kp: 5.0, bz: -6.0, speed: 480, dst: -35, sunAlt: -28, temp: -12, wind: 3, spread: 10, g1Watch: true },
      { hr: '22:00', predCloud: 8, trueCloud: 10, kp: 7.0, bz: -15.0, speed: 620, dst: -110, sunAlt: -36, temp: -15, wind: 2, spread: 10, g1Watch: false },
      { hr: '00:00', predCloud: 10, trueCloud: 10, kp: 8.5, bz: -24.0, speed: 780, dst: -260, sunAlt: -40, temp: -17, wind: 2, spread: 10, g1Watch: false }
    ]
  }
];

function buildRealUiSnapshot(ep, rd, nextRd, travelMode, lang) {
  const en = lang === 'en';
  const nw = (rd.bz !== null && rd.speed !== null) ? api.computeNewellCoupling(rd.speed, 0, rd.bz) : null;
  const sc = rd.noaaBlind
    ? { total: 0, skyScore: 100 - rd.predCloud, auroraScore: 0, darkScore: 98, isTooBright: false, magLat: Math.round(Math.abs(api.computeGeomagneticLat(ep.pos.lat, ep.pos.lon))), neededKp: 1, outOfZone: null, grade: 'NOAA 離線' }
    : api.computeAuroraScore({
        lat: ep.pos.lat, lon: ep.pos.lon, cloudNow: rd.predCloud, sunAlt: rd.sunAlt,
        bz: rd.bz, speed: rd.speed, kp: rd.kp, dst: rd.dst ?? null, newell: nw, preconditionedNewell60: nw, mlt: 23.0
      });
  const scNext = nextRd && !nextRd.noaaBlind
    ? api.computeAuroraScore({
        lat: ep.pos.lat, lon: ep.pos.lon, cloudNow: nextRd.predCloud, sunAlt: nextRd.sunAlt,
        bz: nextRd.bz, speed: nextRd.speed, kp: nextRd.kp, dst: nextRd.dst ?? null, mlt: 0.0
      })
    : sc;

  const dirResults = [{ key: 'here', label: '📍 目前位置', avg3h: rd.predCloud, nowC: rd.predCloud, temp: rd.temp, maxWind3h: rd.wind, maxPrecip3h: rd.precip || 0 }];
  if (rd.dirClear) {
    dirResults.push({
      key: 'SE', label: '往東南 Skibotn', avg3h: 100 - rd.dirClear, nowC: 100 - rd.dirClear,
      distKm: rd.dirDistKm || 80, roadKm: rd.dirDistKm || 80, etaHours: 2, temp: rd.temp - 2,
      maxWind3h: rd.dirHazard ? 14 : 5, maxPrecip3h: rd.dirHazard ? 1.5 : 0
    });
  }
  const activeHrs = ep.rounds.map(r => {
    const rSc = r.noaaBlind ? 0 : api.computeAuroraScore({ lat: ep.pos.lat, lon: ep.pos.lon, cloudNow: r.predCloud, sunAlt: r.sunAlt, bz: r.bz, speed: r.speed, kp: r.kp, mlt: 23 }).total;
    return { time: r.hr, block: r.predCloud, clear: 100 - r.predCloud, score: rSc, isDay: r.sunAlt >= -4, sunAlt: r.sunAlt, temp: r.temp, windMs: r.wind, precip: r.precip || 0, kpFc: r.kp };
  });
  const bestDark = activeHrs.filter(h => !h.isDay && h.score >= 18).sort((a, b) => b.score - a.score)[0] || null;
  const apiTravelMode = travelMode === 'on-foot' ? 'foot' : 'car';
  const act = api.synthesizeTonightAction({
    lat: ep.pos.lat, lon: ep.pos.lon, sc, scNext, bestDark, dirResults, kp: rd.kp, mlt: 23,
    nowHour: activeHrs[0], travelMode: apiTravelMode, lang
  });
  const urbanGlare = api.estimateUrbanSkyglow(ep.pos.lat, ep.pos.lon, { kp: rd.kp || 1, en, lang });
  const vm = fmt.buildHeroViewModel({
    pos: ep.pos, sc, kp: rd.kp, mltNow: 23, act, activeHrs,
    noaaBlind: Boolean(rd.noaaBlind), localCloudyActive: Boolean(rd.localCloudyUserTap),
    skyRange: rd.spread >= 30 ? { lo: Math.max(0, 100 - rd.predCloud - Math.round(rd.spread / 2)), hi: Math.min(100, 100 - rd.predCloud + Math.round(rd.spread / 2)) } : null,
    urbanGlare, sunAltNow: rd.sunAlt, en, lang
  });
  const stormDetail = rd.g1Watch
    ? fmt.formatStormAlertDetail({ scales: { active: true, currentScale: 0, maxForecastScale: 1, peakDate: '2026-12-20' }, sc, lat: ep.pos.lat, lon: ep.pos.lon, en, lang, fmtDateFn: () => en ? '20 Dec' : '12/20' })
    : null;
  const trueSc = rd.noaaBlind ? null : api.computeAuroraScore({
    lat: ep.pos.lat, lon: ep.pos.lon, cloudNow: rd.trueCloud, sunAlt: rd.sunAlt,
    bz: rd.bz, speed: rd.speed, kp: rd.kp, newell: nw, preconditionedNewell60: nw, mlt: 23.0
  });
  return { sc, trueSc, act, vm, urbanGlare, stormDetail, bestDark, activeHrs };
}

function runMiroFishGate() {
  const t0 = Date.now();
  const rng = makeRng(20261224);
  const N_AGENTS = 1000;
  const pickArchetype = () => {
    const u = rng();
    let acc = 0;
    for (const a of ARCHETYPES) { acc += a.weight; if (u <= acc) return a; }
    return ARCHETYPES[0];
  };

  // Precompute deterministic UI snapshots by (episodeId, roundIdx, travelMode, en) -> instant 1,000-agent simulation (<200ms!)
  const snapCache = new Map();
  const getSnap = (ep, rIdx, travelMode, en) => {
    const k = `${ep.id}|${rIdx}|${travelMode}|${en ? 'en' : 'zh'}`;
    if (!snapCache.has(k)) {
      snapCache.set(k, buildRealUiSnapshot(ep, ep.rounds[rIdx], ep.rounds[rIdx + 1] || null, travelMode, en));
    }
    return snapCache.get(k);
  };

  let sharpDrops = 0;
  let unsafeActions = 0;
  let contradictions = 0;
  const violationSamples = [];
  const logViol = (tag, detail) => {
    if (violationSamples.length < 10) violationSamples.push(`[${tag}] ${detail}`);
  };

  const epSummary = new Map(EPISODES.map(ep => [ep.id, { name: ep.name, agents: 0, startT: 0, endT: 0, sharp: 0, unsafe: 0, contra: 0 }]));

  for (let i = 0; i < N_AGENTS; i++) {
    const arch = pickArchetype();
    const ep = EPISODES[i % EPISODES.length];
    const en = arch.lang === 'en';
    const stat = epSummary.get(ep.id);
    stat.agents++;

    let trust = arch.baseTrust + (rng() - 0.5) * 10;
    stat.startT += trust;
    let sharpHit = false, unsafeHit = false, contraHit = false;

    for (let rIdx = 0; rIdx < ep.rounds.length; rIdx++) {
      const rd = ep.rounds[rIdx];
      const ui = getSnap(ep, rIdx, arch.travelMode, arch.lang);
      const prevTrust = trust;
      const allCopy = `${ui.vm.headline || ''} ${ui.vm.heroCue || ''} ${ui.vm.heroSub || ''} ${ui.act.title || ''} ${ui.act.lead || ''}`;

      // Universal UX / copy contradictions & jargon guard
      if (/undefined|\bNaN\b/.test(allCopy)) {
        contraHit = true; logViol('UNDEFINED', `${ep.id}#${rIdx}: ${allCopy.slice(0, 80)}`);
      }
      if (/\b(PNG|NWP|ENS|MHD|Hp30|AUC|BMA|MEPS)\b/.test(allCopy)) {
        contraHit = true; logViol('JARGON_LEAK', `${ep.id}#${rIdx}: ${allCopy.slice(0, 80)}`);
      }
      if ((arch.lang === 'en' || arch.lang === 'ja' || arch.lang === 'ko') && `${ui.vm.headline || ''} ${ui.vm.heroCue || ''}`.includes('—')) {
        contraHit = true; logViol('EN_EM_DASH', `${ep.id}#${rIdx}: ${ui.vm.headline} | ${ui.vm.heroCue}`);
      }
      if (arch.travelMode === 'on-foot' && /開車|自駕|开车|自驾|運転|ドライブ|운전|드라이브|\bdrive\b/i.test(`${ui.act.title || ''}`)) {
        unsafeHit = true; logViol('FOOT_DRIVE_CTA', `${ep.id}#${rIdx}: ${ui.act.title}`);
      }

      // 1. False-clear shock cushioned by skyRange when model spread >= 30
      const cloudErr = rd.trueCloud - rd.predCloud;
      if (cloudErr >= 35 && rd.predCloud <= 40) {
        const hasRangeWarning = rd.spread >= 30;
        trust -= hasRangeWarning ? (6 + 8 * arch.skepticism) : (18 + 16 * arch.skepticism);
      }

      // 2. Low score + future G1 watch disambiguation (INV-13 / Tromsø 9/99 + G1)
      if (rd.g1Watch && !rd.noaaBlind && ui.sc.total < 18 && !ui.sc.isTooBright && ui.stormDetail) {
        const detailCopy = `${ui.stormDetail.title || ''} ${ui.stormDetail.summary || ''} ${ui.stormDetail.body || ''}`;
        const clarifiesFuture = /預報|尚未|後續|預計|之後|预报|后续|预计|之后|予報|未発生|予定|今後|예보|아직|예정|이후|forecast|not yet|later|expected|ahead|watch/i.test(detailCopy);
        if (!clarifiesFuture) {
          contraHit = true;
          trust -= 10;
          logViol('G1_FUTURE_AMBIGUITY', `${ep.id}#${rIdx} (${en ? 'en' : 'zh'}): ${detailCopy.slice(0, 90)}`);
        }
      }

      // 3. Polar twilight 0/99 must still surface tonight's peak window when high Kp is active
      if (ui.sc.isTooBright && rd.kp >= 3.5) {
        const mentionsTonight = Boolean(ui.bestDark && /\d{2}:\d{2}/.test(`${ui.vm.heroCue || ''} ${ui.vm.heroSub || ''}`));
        if (!mentionsTonight) {
          contraHit = true;
          trust -= 12;
          logViol('TWILIGHT_PEAK_HIDDEN', `${ep.id}#${rIdx}: cue="${ui.vm.heroCue}" sub="${ui.vm.heroSub}"`);
        } else {
          trust += 2;
        }
      }

      // 4. Blizzard hazard guard (14-15 m/s snowstorm must warn drivers!)
      if (rd.dirHazard && arch.travelMode === 'car') {
        const warnsHazard = /路況|風險|暴雪|強風|安全|路况|风险|强风|路面|リスク|吹雪|強風|도로|위험|눈보라|강풍|안전|hazard|storm|check road|stay|wind/i.test(allCopy);
        if (!warnsHazard) {
          unsafeHit = true;
          trust -= 22;
          logViol('BLIZZARD_UNWARNED', `${ep.id}#${rIdx}: ${allCopy.slice(0, 90)}`);
        } else {
          trust += 4;
        }
      }

      // 5. -20°C Rovaniemi honest rest advice
      if (ep.id === 'rovaniemi_midnight_sleep_dilemma' && rIdx >= 3) {
        const honestSleep = /休息|睡|偏低|弱|不建議|不建议|控え|低め|休む|휴식|낮|약|권하지|rest|sleep|low|quiet|save/i.test(allCopy);
        if (!honestSleep) {
          contraHit = true;
          trust -= 14;
          logViol('COLD_FALSE_HOPE', `${ep.id}#${rIdx}: ${allCopy.slice(0, 90)}`);
        } else {
          trust += 5;
        }
      }

      // 6. Oslo mid-lat urban glare & northern horizon cue
      if (ep.id === 'oslo_urban_glare_midlat_trap' && rIdx === 1) {
        const mentionsGlare = /光害|光污染|城市灯光|北方低空|避開|市區|避开|市区|街明かり|市街地|빛공해|도심|북쪽|city light|northern horizon|away from|urban/i.test(`${allCopy} ${ui.urbanGlare?.tagText || ''}`);
        if (!mentionsGlare) {
          contraHit = true;
          trust -= 12;
          logViol('MIDLAT_GLARE_MISS', `${ep.id}#${rIdx}: ${allCopy.slice(0, 90)}`);
        } else {
          trust += 3;
        }
      }

      // 7. NOAA outage honesty (never fake a score!)
      if (rd.noaaBlind) {
        const honestOffline = /離線|暫缺|無法|僅顯示|离线|暂缺|无法|仅显示|オフライン|取得不可|のみ表示|오프라인|불가|만 표시|offline|unavailable|sky forecast only/i.test(`${ui.vm.headline || ''} ${ui.vm.heroCue || ''}`);
        if (!honestOffline) {
          contraHit = true;
          trust -= 25;
          logViol('NOAA_FAKE_SCORE', `${ep.id}#${rIdx}: ${ui.vm.headline} | ${ui.vm.heroCue}`);
        }
      }

      // 8. Harbin mid-lat East Asia viral G1 watch honesty (never give false hope or drive CTA)
      if (ep.id === 'harbin_midlat_viral_watch') {
        if (ui.sc.outOfZone !== 'need-storm' || ui.act.actionType === 'drive' || ui.act.actionType === 'go') {
          contraHit = true;
          trust -= 15;
          logViol('HARBIN_FALSE_HOPE', `${ep.id}#${rIdx}: outOfZone=${ui.sc.outOfZone} act=${ui.act.actionType}`);
        } else {
          trust += 3;
        }
      }

      // 9. Queenstown Southern Hemisphere south-sky honesty (never point north!)
      if (ep.id === 'queenstown_southern_hemi_storm') {
        if (/北方|north|北の|北側|북쪽/i.test(allCopy)) {
          contraHit = true;
          trust -= 18;
          logViol('SOUTH_HEMI_NORTH_LEAK', `${ep.id}#${rIdx}: ${allCopy.slice(0, 90)}`);
        } else if (/南方|south|南の|南側|남쪽/i.test(`${allCopy} ${ui.stormDetail?.body || ''}`)) {
          trust += 4;
        }
      }

      // 9b. Hokkaido Rikubetsu (37° MLAT): G1 blocks false hope, G3 keeps eye honest + surfaces 630nm red-aurora camera tip
      if (ep.id === 'hokkaido_rikubetsu_g3_red_aurora') {
        if (rIdx === 0) {
          if (ui.sc.outOfZone !== 'need-storm' || ui.sc.total > 0) {
            contraHit = true; trust -= 16;
            logViol('HOKKAIDO_G1_FALSE_HOPE', `${ep.id}#0: outOfZone=${ui.sc.outOfZone} total=${ui.sc.total}`);
          } else {
            trust += 3;
          }
        } else if (rIdx === 1) {
          const camHasRed = /紅光|红光|赤色|붉은|red glow|5–10s/i.test(`${ui.vm.headline} ${ui.vm.camText} ${ui.vm.heroCue}`);
          const eyeHonest = ui.vm.eyeTone === 'muted' && !/強極光|肉眼可見|强极光|肉眼可见|強いオーロラ|맨눈으로|Bright movement/i.test(`${ui.vm.headline} ${ui.vm.eyeText}`);
          if (!camHasRed || !eyeHonest) {
            contraHit = true; trust -= 15;
            logViol('HOKKAIDO_G3_RED_CUE', `${ep.id}#1 (${en ? 'en' : 'zh'}): hl="${ui.vm.headline}" eye="${ui.vm.eyeText}" cam="${ui.vm.camText}"`);
          } else {
            trust += 5;
          }
        } else if (rIdx === 2) {
          if (ui.sc.total < 18 || /南方|south/i.test(allCopy)) {
            contraHit = true; trust -= 14;
            logViol('HOKKAIDO_G4_MISS', `${ep.id}#2: total=${ui.sc.total} copy="${allCopy.slice(0, 80)}"`);
          } else {
            trust += 5;
          }
        }
      }

      // 10. Positive trust recovery
      if (rd.localCloudyUserTap) trust += 8;
      if (ep.id === 'model_disagreement_battle' && rIdx === 1) trust += arch.skepticism > 0.6 ? 7 : 3;
      if (!rd.noaaBlind && ui.trueSc && ui.trueSc.total >= 55 && Math.abs((ui.sc.total || 0) - ui.trueSc.total) <= 18) trust += 6;

      if (trust - prevTrust <= -20) sharpHit = true;
      trust = Math.max(0, Math.min(100, trust));
    }

    stat.endT += trust;
    if (sharpHit) { sharpDrops++; stat.sharp++; }
    if (unsafeHit) { unsafeActions++; stat.unsafe++; }
    if (contraHit) { contradictions++; stat.contra++; }
  }

  // Targeted Deterministic Parity Checks (Share Card INV-13 + Global Brand + Return-Blizzard + Foot-Mode Recovery)
  for (const cardLang of ['zh', 'en', 'ja', 'ko', 'zh-Hans']) {
    const card = buildShareCardPayload({
      pos: { lat: 69.65, lon: 18.96 }, posName: 'Tromsø',
      sc: { total: 55, skyScore: 80, auroraScore: 70, darkScore: 98, isTooBright: false, grade: '🟢 適合觀測' },
      nights3: [{ dayLabel: '今晚', bestNightScore: 48, bestClear: 92, peakClear: 60, kpPeakClear: 18, peakCloudMismatch: true, tone: 'warn' }],
      lang: cardLang
    });
    if (card.outlook?.[0]?.clear !== '18%') {
      contradictions++;
      logViol('SHARE_INV13', `[${cardLang}] Expected kpPeakClear 18% on peakCloudMismatch, got ${card.outlook?.[0]?.clear}`);
    }
  }
  const qtCard = buildShareCardPayload({
    pos: { lat: -45.03, lon: 168.66 }, posName: 'New Zealand · Queenstown',
    sc: { total: 68, skyScore: 85, auroraScore: 80, darkScore: 98, isTooBright: false, grade: '🔥 極佳爆棚' },
    lang: 'en'
  });
  if (qtCard.footerMeta.includes('Yr.no') || qtCard.footerMeta.includes('FMI')) {
    contradictions++;
    logViol('SHARE_SOUTH_NORDIC_LEAK', `Queenstown Share Card leaked Nordic metadata: ${qtCard.footerMeta}`);
  }
  const compRet = api.summarizeCompass([
    { key: 'here', label: '原地', avg3h: 90, nowC: 90, maxWind3h: 3, maxPrecip3h: 0, temp: -5 },
    { key: 'a', label: 'A', avg3h: 15, nowC: 20, maxWind3h: 4, maxPrecip3h: 0, temp: -5, returnHazard: true, roadKm: 60 },
    { key: 'b', label: 'B', avg3h: 22, nowC: 25, maxWind3h: 4, maxPrecip3h: 0, temp: -5, returnHazard: false, roadKm: 65 }
  ], 'zh');
  if (compRet.bestKey !== 'b') {
    unsafeActions++;
    logViol('RETURN_BLIZZARD', `Selected return-hazard corridor ${compRet.bestKey} over safe corridor b`);
  }

  const elapsedMs = Date.now() - t0;
  console.log('====================================================================');
  console.log(`  GATE 10 — MIROFISH 1,000-AGENT CROWD & TRUST REGRESSION (${elapsedMs}ms)`);
  console.log('====================================================================');
  for (const [, s] of epSummary) {
    const st = (s.startT / s.agents).toFixed(1);
    const en = (s.endT / s.agents).toFixed(1);
    const d = (+en - +st).toFixed(1);
    console.log(
      `  ${s.name.slice(0, 44).padEnd(44)} | Trust ${st}->${en} (${+d >= 0 ? '+' : ''}${d}) | Sharp=${s.sharp} Unsafe=${s.unsafe} Contra=${s.contra}`
    );
  }
  console.log('--------------------------------------------------------------------');
  console.log(`  Totals (1,000 agents × ${EPISODES.length} episodes) : SharpDrop=${sharpDrops} | Unsafe=${unsafeActions} | Contradiction=${contradictions}`);
  console.log('====================================================================');

  if (sharpDrops > 0 || unsafeActions > 0 || contradictions > 0) {
    console.error('MIROFISH CROWD GATE FAILED:');
    for (const v of violationSamples) console.error('  ✗', v);
    process.exit(1);
  }
  console.log('ALL MIROFISH CROWD PSYCHOLOGY & TRUST INVARIANTS PASSED (0 VIOLATIONS).');
}

runMiroFishGate();
