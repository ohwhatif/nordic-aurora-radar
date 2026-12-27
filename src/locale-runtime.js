/**
 * Aurora Radar — 5-Locale Runtime Resolver (zh / en / ja / ko / zh-Hans)
 *
 * Keeps Taiwan Traditional Chinese (zh) and English (en) inline at call sites so all
 * legacy assertions stay byte-identical, while resolving ja / ko / zh-Hans from native
 * flat ES locale packs with zero external dependencies.
 */

import { resolveLang } from './glossary.js';

export const LOCALE_PACKS = {};

const LOCALE_LOADERS = {
  ja: () => import('./locale-ja.js').then(m => m.LOCALE_JA),
  ko: () => import('./locale-ko.js').then(m => m.LOCALE_KO),
  'zh-Hans': () => import('./locale-zh-hans.js').then(m => m.LOCALE_ZH_HANS)
};
const inflightPacks = {};

/**
 * Dynamically load a non-core locale pack (ja / ko / zh-Hans) on demand.
 * zh & en stay inline at call sites (zero extra bytes downloaded).
 */
export async function ensureLocalePack(langOrEn) {
  const L = resolveLang(langOrEn, 'zh');
  if (L === 'zh' || L === 'en') return null;
  if (LOCALE_PACKS[L]) return LOCALE_PACKS[L];
  const loader = LOCALE_LOADERS[L];
  if (!loader) return null;
  if (!inflightPacks[L]) {
    inflightPacks[L] = loader().then(pack => {
      LOCALE_PACKS[L] = pack;
      return pack;
    }).catch(err => {
      delete inflightPacks[L];
      throw err;
    });
  }
  return inflightPacks[L];
}

// Node.js test/verification runners expect synchronous access to all 3 locale packs.
// Browsers lazy-load only the active locale via ensureLocalePack(), saving ~296 KB on cold load.
if (typeof window === 'undefined') {
  await Promise.all(Object.keys(LOCALE_LOADERS).map(L => ensureLocalePack(L)));
}

function interpolate(tpl, vars) {
  if (!vars || typeof tpl !== 'string') return String(tpl ?? '');
  return tpl.replace(/\{([A-Za-z0-9_]+)\}/g, (full, k) => (
    Object.prototype.hasOwnProperty.call(vars, k) && vars[k] !== undefined && vars[k] !== null
      ? String(vars[k])
      : ''
  ));
}

/**
 * Resolve a localized dynamic message string.
 * - `zh` returns `zhStr` verbatim (byte-identical to pre-v103 zh-Hant)
 * - `en` returns `enStr` verbatim (byte-identical to pre-v103 en)
 * - `ja` / `ko` / `zh-Hans` resolve `LOCALE_PACKS[L].msg[key]` with `{var}` interpolation
 */
export function tx(langOrEn, key, vars, zhStr, enStr) {
  const L = resolveLang(langOrEn, 'zh');
  if (L === 'zh') return zhStr;
  if (L === 'en') return enStr;
  const pack = LOCALE_PACKS[L];
  const entry = pack?.msg?.[key];
  if (typeof entry === 'function') return entry(vars || {});
  if (typeof entry === 'string') return interpolate(entry, vars);
  return enStr;
}

export function tStatic(id, langOrEn, zhStr, enStr) {
  const L = resolveLang(langOrEn, 'zh');
  if (L === 'zh') return zhStr;
  if (L === 'en') return enStr;
  return LOCALE_PACKS[L]?.staticText?.[id] ?? enStr;
}

export function tLoading(id, langOrEn, zhStr, enStr) {
  const L = resolveLang(langOrEn, 'zh');
  if (L === 'zh') return zhStr;
  if (L === 'en') return enStr;
  return LOCALE_PACKS[L]?.loadingText?.[id] ?? enStr;
}

export function tAria(id, langOrEn, zhStr, enStr) {
  const L = resolveLang(langOrEn, 'zh');
  if (L === 'zh') return zhStr;
  if (L === 'en') return enStr;
  return LOCALE_PACKS[L]?.aria?.[id] ?? enStr;
}

export function tSkyCam(key, langOrEn, zhStr, enStr) {
  const L = resolveLang(langOrEn, 'zh');
  if (L === 'zh') return zhStr;
  if (L === 'en') return enStr;
  return LOCALE_PACKS[L]?.skyCams?.[key] ?? enStr;
}

export function tPresetChip(lblEn, langOrEn, lblZh) {
  const L = resolveLang(langOrEn, 'zh');
  if (L === 'zh') return lblZh;
  if (L === 'en') return lblEn;
  return LOCALE_PACKS[L]?.presetChips?.[lblEn] ?? lblEn;
}

export function tKnownCity(cityObj, langOrEn) {
  if (!cityObj) return '';
  const L = resolveLang(langOrEn, 'zh');
  if (L === 'zh') return cityObj.zh;
  if (L === 'en') return cityObj.en;
  return LOCALE_PACKS[L]?.knownCities?.[cityObj.en] ?? cityObj.en;
}

export function tGlareCity(centerObj, langOrEn) {
  if (!centerObj) return '';
  const L = resolveLang(langOrEn, 'zh');
  if (L === 'zh') return centerObj.name;
  if (L === 'en') return centerObj.nameEn;
  return LOCALE_PACKS[L]?.glareCities?.[centerObj.id] ?? centerObj.nameEn;
}

const WEEKDAYS = Object.freeze({
  zh:        ['週日', '週一', '週二', '週三', '週四', '週五', '週六'],
  en:        ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  ja:        ['日曜', '月曜', '火曜', '水曜', '木曜', '金曜', '土曜'],
  ko:        ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'],
  'zh-Hans': ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
});

export function tWeekday(dayIdx, langOrEn) {
  const L = resolveLang(langOrEn, 'zh');
  const arr = WEEKDAYS[L] || WEEKDAYS.en;
  return arr[((Number(dayIdx) % 7) + 7) % 7] || '';
}

const COMPASS_16 = Object.freeze({
  zh:        ['北', '北北東', '東北', '東北東', '東', '東南東', '東南', '南南東', '南', '南南西', '西南', '西南西', '西', '西北西', '西北', '北北西'],
  en:        ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'],
  ja:        ['北', '北北東', '北東', '東北東', '東', '東南東', '南東', '南南東', '南', '南南西', '南西', '西南西', '西', '西北西', '北西', '北北西'],
  ko:        ['북', '북북동', '북동', '동북동', '동', '동남동', '남동', '남남동', '남', '남남서', '남서', '서남서', '서', '서북서', '북서', '북북서'],
  'zh-Hans': ['北', '北北东', '东北', '东北东', '东', '东南东', '东南', '南南东', '南', '南南西', '西南', '西南西', '西', '西北西', '西北', '北北西']
});

export function tCompass16(idx, langOrEn) {
  const L = resolveLang(langOrEn, 'zh');
  const arr = COMPASS_16[L] || COMPASS_16.en;
  return arr[((Number(idx) % 16) + 16) % 16] || '';
}

const CARDINAL_PREFIX = Object.freeze({
  ja:        { '往東北': '北東', '往西北': '北西', '往東南': '南東', '往西南': '南西', '往北': '北', '往南': '南', '往東': '東', '往西': '西' },
  ko:        { '往東北': '북동', '往西北': '북서', '往東南': '남동', '往西南': '남서', '往北': '북쪽', '往南': '남쪽', '往東': '동쪽', '往西': '서쪽' },
  'zh-Hans': { '往東北': '往东北', '往西北': '往西北', '往東南': '往东南', '往西南': '往西南', '往北': '往北', '往南': '往南', '往東': '往东', '往西': '往西' }
});

export function tCorridorLabel(pt, langOrEn) {
  if (!pt) return '';
  const L = resolveLang(langOrEn, 'zh');
  if (L === 'zh') return pt.label || '';
  if (L === 'en') {
    if (pt.labelEn) return pt.labelEn;
    return String(pt.label || '')
      .replace('往東北 ', 'NE · ').replace('往西北 ', 'NW · ')
      .replace('往東南 ', 'SE · ').replace('往西南 ', 'SW · ')
      .replace('往北 ', 'North ').replace('往南 ', 'South ')
      .replace('往東 ', 'East ').replace('往西 ', 'West ');
  }
  const rawZh = String(pt.label || '').replace(/^[⬆️⬇️➡️⬅️]+\s*/, '');
  const m = /^(往東北|往西北|往東南|往西南|往北|往南|往東|往西)\s*(.*)$/.exec(rawZh);
  if (!m) return LOCALE_PACKS[L]?.corridorPlaces?.[rawZh] ?? pt.labelEn ?? rawZh;
  const dirLbl = CARDINAL_PREFIX[L]?.[m[1]] ?? m[1];
  const placeZh = m[2].trim();
  const kmOnly = /^(\d+\s*km)$/i.exec(placeZh);
  if (kmOnly) return `${dirLbl} ${kmOnly[1]}`;
  const placeEn = pt.labelEn
    ? String(pt.labelEn).replace(/^(?:NE|NW|SE|SW|N|S|E|W)\s*·\s*|^(?:North|South|East|West)\s+/i, '').trim()
    : placeZh;
  const locPlace = LOCALE_PACKS[L]?.corridorPlaces?.[placeZh]
    ?? LOCALE_PACKS[L]?.corridorPlaces?.[placeEn]
    ?? (L === 'zh-Hans' ? placeZh : placeEn);
  return locPlace ? `${dirLbl} · ${locPlace}` : dirLbl;
}

export function tRoadNote(pt, langOrEn) {
  if (!pt) return '';
  const L = resolveLang(langOrEn, 'zh');
  if (L === 'zh') return pt.roadNote || '';
  if (L === 'en') return pt.roadNoteEn || '';
  const key = pt.roadNoteEn || '';
  if (!key) return '';
  return LOCALE_PACKS[L]?.roadNotes?.[key] ?? key;
}

export function tDirWord(lookSouth, langOrEn, form = 'long') {
  const L = resolveLang(langOrEn, 'zh');
  if (L === 'zh') return form === 'short' ? (lookSouth ? '南' : '北') : (lookSouth ? '南方' : '北方');
  if (L === 'en') return form === 'adj' ? (lookSouth ? 'southern' : 'northern') : (lookSouth ? 'south' : 'north');
  if (L === 'ja') return form === 'short' ? (lookSouth ? '南' : '北') : (lookSouth ? '南' : '北');
  if (L === 'ko') return form === 'short' ? (lookSouth ? '남' : '북') : (lookSouth ? '남쪽' : '북쪽');
  return form === 'short' ? (lookSouth ? '南' : '北') : (lookSouth ? '南方' : '北方');
}
