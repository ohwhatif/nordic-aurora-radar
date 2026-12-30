/**
 * Aurora Radar — Pure First-Principles Physics, Astronomy & Scoring Core
 *
 * Zero DOM dependencies, zero upstream API parsing, zero circular imports.
 * Contains: solar/lunar ephemeris, cloud optical attenuation, geomagnetic & viewing
 * geometry, Newell/Wang/Borovsky solar-wind coupling, urban skyglow & core scorer.
 */

import { TERMS, term, LOCALE_META, normalizeLang, resolveLang } from './glossary.js';
import { tx, tKnownCity, tGlareCity, tCompass16, tCorridorLabel, tDirWord } from './locale-runtime.js';
import { HORIZON_LOWER_BOUNDS } from './horizon-data.js';
import {
  SIMP_TO_TRAD_GEO, TRAD_TO_SIMP_GEO, CN_TO_TW_PLACES,
  ZH_CITY_ALIASES, URBAN_GLARE_CENTERS,
  NORDIC_CORRIDORS, GLOBAL_CORRIDORS, EXTENDED_CORRIDORS, ASIA_CORRIDORS,
  KNOWN_CITIES
} from './geo-catalog.js';

// ====== 5-Locale Formatting State & Helpers ======
let currentLang = 'zh';

export function detectDefaultLang() {
  try {
    if (typeof location !== 'undefined') {
      const ql = new URLSearchParams(location.search).get('lang');
      if (ql) {
        const norm = normalizeLang(ql, null);
        if (norm) return norm;
      }
    }
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('aurora_lang_v4');
      if (saved) {
        const norm = normalizeLang(saved, null);
        if (norm) return norm;
      }
    }
    if (typeof navigator !== 'undefined' && navigator.language) {
      return normalizeLang(navigator.language, 'en');
    }
  } catch (e) {}
  return 'zh';
}

export function getLang() { return currentLang; }
export function setLang(l) { currentLang = normalizeLang(l, 'zh'); return currentLang; }
export function isEn(lang) { return resolveLang(lang ?? currentLang, 'zh') === 'en'; }


export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Join ZH segments with an inner label (city/station/model), inserting ASCII spaces ONLY at CJK<->Latin/digit boundaries. */
export function padLatinInZh(before, mid, after = '') {
  const b = String(before ?? '');
  const m = String(mid ?? '').trim();
  const a = String(after ?? '');
  if (!m) return `${b}${a}`;
  const isCjkEnd = /[\u3400-\u9fff\uf900-\ufaff]$/.test(b);
  const isCjkStart = /^[\u3400-\u9fff\uf900-\ufaff]/.test(a);
  const mStartsLatin = /^[A-Za-z0-9\u00c0-\u024f]/.test(m);
  const mEndsLatin = /[A-Za-z0-9\u00c0-\u024f]$/.test(m);
  const spL = (isCjkEnd && mStartsLatin) ? ' ' : '';
  const spR = (mEndsLatin && isCjkStart) ? ' ' : '';
  return `${b}${spL}${m}${spR}${a}`;
}

export function toFinite(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v === null || v === undefined || typeof v === 'boolean') return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const SKY_KEY_MAP = Object.freeze({
  '☀️ 白天': ['eng.skyDay', 'Day'],
  '🌅 晨昏光': ['eng.skyTwilight', 'Twilight'],
  '❄️ 雪': ['eng.skySnow', 'Snow'],
  '🌧️ 雨雪': ['eng.skyRain', 'Rain'],
  '🌟 晴': ['eng.skyClear', 'Clear'],
  '⛅ 縫': ['eng.skyPartly', 'Partly cloudy'],
  '☁️ 陰': ['eng.skyCloudy', 'Cloudy']
});

export function tSky(zhTxt, lang) {
  const L = resolveLang(lang ?? currentLang, 'zh');
  if (L === 'zh') return zhTxt;
  const hit = SKY_KEY_MAP[zhTxt];
  return hit ? tx(L, hit[0], null, zhTxt, hit[1]) : zhTxt;
}

export const CHASE_CORRIDORS = [...NORDIC_CORRIDORS, ...GLOBAL_CORRIDORS, ...EXTENDED_CORRIDORS, ...ASIA_CORRIDORS];

const _CORRIDOR_PLACE_EN = new Map(
  CHASE_CORRIDORS.flatMap(c => c.pts.filter(p => p.labelEn).map(p => [
    String(p.label).replace(/^往[東西南北]+\s*/, '').trim(),
    String(p.labelEn).replace(/^(?:NE|NW|SE|SW|N|S|E|W)\s*·\s*|^(?:North|South|East|West)\s+/i, '').trim()
  ]))
);

export function tDirLabel(lbl, lang) {
  const L = resolveLang(lang ?? currentLang, 'zh');
  if (lbl && typeof lbl === 'object') {
    if (L === 'zh') return String(lbl.label ?? '').replace(/^📍\s*/, '');
    if (L === 'en' && lbl.labelEn) return String(lbl.labelEn);
    if (L !== 'en') return tCorridorLabel(lbl, L).replace(/^📍\s*/, '');
    lbl = lbl.label ?? '';
  }
  const cleanRaw = String(lbl ?? '').replace(/^📍\s*/, '');
  if (L === 'zh') return cleanRaw;
  if (cleanRaw === '目前位置' || cleanRaw === 'Current Spot') {
    return tx(L, 'eng.currentSpot', null, '目前位置', 'Current Spot');
  }
  if (L !== 'en') {
    const placeMatch = /^(?:往東北|往西北|往東南|往西南|往北|往南|往東|往西)\s*(.+)$/.exec(cleanRaw.replace(/^[⬆️⬇️➡️⬅️]+\s*/, ''));
    const enGuess = placeMatch ? _CORRIDOR_PLACE_EN.get(placeMatch[1].trim()) : null;
    return tCorridorLabel({ label: cleanRaw, labelEn: enGuess || undefined }, L);
  }
  let s = cleanRaw
    .replace('目前位置', 'Current Spot')
    .replace(/^[⬆️⬇️➡️⬅️]+\s*/, '')
    .replace('往東北 ', 'NE · ').replace('往西北 ', 'NW · ')
    .replace('往東南 ', 'SE · ').replace('往西南 ', 'SW · ')
    .replace(/^往北\s+(North\b)/i, 'N · $1')
    .replace(/^往南\s+(South\b)/i, 'S · $1')
    .replace(/^往東\s+(East\b)/i, 'E · $1')
    .replace(/^往西\s+(West\b)/i, 'W · $1')
    .replace('往北 ', 'North ').replace('往南 ', 'South ')
    .replace('往東 ', 'East ').replace('往西 ', 'West ');
  if (/[\u4e00-\u9fff]/.test(s)) {
    for (const [zhPlace, enPlace] of _CORRIDOR_PLACE_EN) {
      if (s.includes(zhPlace)) { s = s.replace(zhPlace, enPlace); break; }
    }
  }
  return s;
}

// Internal grade keys (emoji + ZH) are stable identifiers used by tests & validation fixtures.
// Displayed words follow the single 5-locale UI glossary: Excellent / Good / Fair (+ plain-language blockers).
const GRADE_DISPLAY = {
  '🌏 緯度過低': TERMS.status.outOfZone,
  '🌍 極光帶偏北': TERMS.status.needsStorm,
  '🌍 極光帶偏南': TERMS.status.needsStorm,
  '☀️ 天色過亮': TERMS.status.tooBright,
  '🌅 暮光漸暗': TERMS.status.twilightFull,
  '🌟 極佳條件': TERMS.tier.excellent,
  '🟢 適合觀測': TERMS.tier.good,
  '✨ 有機會看見': TERMS.tier.fair,
  '⚡ 雲縫極光': TERMS.status.cloudGaps,
  '🌌 晴朗但極光弱': TERMS.status.lowActivity,
  '☁️ 雲層過厚': TERMS.status.cloudy
};

export function tGrade(zhGrade, lang) {
  const entry = GRADE_DISPLAY[zhGrade];
  if (!entry) return zhGrade;
  return term(entry, resolveLang(lang ?? currentLang, 'zh'));
}

// ====== Time, Geography & URL Helpers ======

/** Safari-safe UTC timestamp parser (handles both "YYYY-MM-DD HH:MM:SS" and ISO "T...Z") */
export function parseUtcMs(tag) {
  if (typeof tag === 'number' && Number.isFinite(tag)) {
    return tag > 1e12 ? tag : tag * 1000;
  }
  if (!tag || typeof tag !== 'string') return NaN;
  const s = tag.trim().replace(' ', 'T');
  return Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : s + 'Z');
}

export function isInNordicMetBox(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  const mainland = lat >= 55.0 && lat <= 72.0 && lon >= 4.0 && lon <= 33.0;
  const svalbard = lat >= 74.0 && lat <= 81.0 && lon >= 10.0 && lon <= 35.0;
  return mainland || svalbard;
}

/**
 * Roadless / remote wilderness guard across global aurora hubs where 60 km inter-town driving
 * does not exist or enters polar-bear / ice-sheet / island terrain:
 * - Svalbard (NO): no inter-town roads, armed polar-bear guard required outside Longyearbyen
 * - Greenland (GL): zero inter-town highways across the entire island (ice sheet / fjord)
 * - Churchill, Manitoba (CA): no highway out of town + active polar-bear alert zone
 * - Stewart Island / Rakiura (NZ): small dark-sky island (~20 km local road only)
 */
export function getRoadlessRegion(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat >= 74.0 && lat <= 81.0 && lon >= 10.0 && lon <= 35.0) return 'svalbard';
  // Greenland (carefully excludes Iceland: Iceland sits 63.2..66.6N, -24.6..-13.4W)
  const inIceland = lat >= 63.0 && lat <= 66.8 && lon >= -25.0 && lon <= -13.0;
  if (!inIceland && lat >= 59.5 && lat <= 83.8 && lon >= -73.5 && lon <= -11.5) return 'greenland';
  if (lat >= 58.3 && lat <= 59.2 && lon >= -95.0 && lon <= -93.2) return 'churchill';
  if (lat >= -47.35 && lat <= -46.75 && lon >= 167.4 && lon <= 168.3) return 'stewart-island';
  return null;
}

/** Backwards-compatible boolean roadless wilderness helper */
export function isRoadlessArctic(lat, lon) {
  return Boolean(getRoadlessRegion(lat, lon));
}

/** Mainland Nordic Doppler radar footprint for MET Norway Nowcast 2.0 (5-min live rain/snow; Svalbard returns 422) */
export function isInNordicRadarBox(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && lat >= 55.0 && lat <= 71.5 && lon >= 4.0 && lon <= 32.0;
}

function bearingToPrefixZh(deg) {
  const dirs = ['往北', '往東北', '往東', '往東南', '往南', '往西南', '往西', '往西北'];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

export function computeCompassPoints(lat, lon, distKm = 60) {
  const here = { key: 'here', label: '📍 目前位置', lat: +lat.toFixed(4), lon: +lon.toFixed(4), isOcean: false };
  for (const c of CHASE_CORRIDORS) {
    const hubDist = Math.hypot(lat - c.match[0], (lon - c.match[1]) * Math.cos(lat * Math.PI / 180));
    if (hubDist < 0.25) {
      const hereMeta = Array.isArray(c.closedDirs) && c.closedDirs.length ? { ...here, closedDirs: [...c.closedDirs] } : here;
      const pts = [];
      for (const p of c.pts) {
        const dKm = computeDistanceKm(lat, lon, p.lat, p.lon);
        // Never suggest the exact spot the traveler is already standing at (e.g., GPS at Maridalen -> 0 km Maridalen)
        if (dKm < 4) continue;
        if (hubDist < 0.08) {
          pts.push({ ...p });
        } else {
          // Observer is in a suburb (>9 km from city center): recompute honest compass bearing prefix
          const brg = computeBearingDeg(lat, lon, p.lat, p.lon);
          const relabeled = /^往[東西南北]+\s+/.test(p.label)
            ? p.label.replace(/^往[東西南北]+/, bearingToPrefixZh(brg))
            : p.label;
          pts.push({ ...p, label: relabeled, roadKm: undefined });
        }
      }
      if (pts.length >= 2) return [hereMeta, ...pts];
    }
  }
  const dLat = distKm / 111.32;
  const cosLat = Math.max(0.1, Math.cos(lat * Math.PI / 180));
  const dLon = distKm / (111.32 * cosLat);
  return [
    here,
    { key: 'N', label: `往北 ${distKm} km`, lat: +Math.min(89.5, lat + dLat).toFixed(4), lon: +lon.toFixed(4), isOcean: false, isGeneric: true },
    { key: 'S', label: `往南 ${distKm} km`, lat: +Math.max(-89.5, lat - dLat).toFixed(4), lon: +lon.toFixed(4), isOcean: false, isGeneric: true },
    { key: 'E', label: `往東 ${distKm} km`, lat: +lat.toFixed(4), lon: +(((lon + dLon + 540) % 360) - 180).toFixed(4), isOcean: false, isGeneric: true },
    { key: 'W', label: `往西 ${distKm} km`, lat: +lat.toFixed(4), lon: +(((lon - dLon + 540) % 360) - 180).toFixed(4), isOcean: false, isGeneric: true }
  ];
}

export function getZoneParts(dateObj, timeZone) {
  const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
  if (!Number.isFinite(d.getTime())) {
    return { dateStr: '----/--/--', hourStr: '--', minStr: '--', isoHour: '' };
  }
  const tz = (timeZone && timeZone !== 'auto') ? timeZone : 'UTC';
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(d);
  } catch (e) {
    try {
      parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false
      }).formatToParts(d);
    } catch (e2) {
      return { dateStr: '----/--/--', hourStr: '--', minStr: '--', isoHour: '' };
    }
  }
  const map = {};
  for (const p of parts) map[p.type] = p.value;
  const hh = map.hour === '24' ? '00' : map.hour;
  return {
    dateStr: `${map.year}-${map.month}-${map.day}`,
    hourStr: hh,
    minStr: map.minute,
    isoHour: `${map.year}-${map.month}-${map.day}T${hh}:00`
  };
}

export function utcTagToLocalHM(utcTag, timeZone, offsetMin = 0) {
  if (!utcTag) return '--:--';
  try {
    const ms = parseUtcMs(utcTag);
    if (!Number.isFinite(ms)) return '--:--';
    const off = Number.isFinite(offsetMin) ? offsetMin : 0;
    const shifted = new Date(ms + off * 60000);
    const z = getZoneParts(shifted, timeZone);
    return `${z.hourStr}:${z.minStr}`;
  } catch (e) {
    return '--:--';
  }
}

export function matchKnownCity(lat, lon, maxDeg = 0.08) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  for (const c of KNOWN_CITIES) {
    if (Math.abs(lat - c.lat) <= maxDeg && Math.abs(lon - c.lon) <= maxDeg) return c;
  }
  return null;
}

export function hasCjkChars(str) {
  return /[\u3400-\u9fff\uf900-\ufaff]/.test(String(str || ''));
}

export function resolveCityDisplayName(pos, lang = currentLang) {
  if (!pos || typeof pos !== 'object') return '';
  const L = resolveLang(lang ?? currentLang, 'zh');
  const matched = matchKnownCity(pos.lat, pos.lon);
  if (matched) return tKnownCity(matched, L);
  const nameEn = typeof pos.nameEn === 'string' ? pos.nameEn : '';
  const name = typeof pos.name === 'string' ? pos.name : '';
  if (L === 'en') {
    if (nameEn && !hasCjkChars(nameEn)) return nameEn;
    if (name && !hasCjkChars(name)) return name;
    return nameEn || name || '';
  }
  if (L === 'ja' || L === 'ko' || L === 'zh-Hans') {
    const locField = L === 'ja' ? pos.nameJa : (L === 'ko' ? pos.nameKo : pos.nameZhHans);
    if (typeof locField === 'string' && locField.trim()) return locField.trim();
    if (L === 'zh-Hans' && name) return toSimplifiedPlace(name).replace(/\s*\u30fb\s*/g, ' · ');
    return (nameEn && !hasCjkChars(nameEn)) ? nameEn : (name || nameEn || '').replace(/\s*\u30fb\s*/g, ' · ');
  }
  // Legacy saved names used the Japanese middle dot (・); normalize to the app-wide " · " separator
  return (name || nameEn || '').replace(/\s*\u30fb\s*/g, ' · ');
}

export function toTraditionalPlace(str) {
  if (!str || typeof str !== 'string') return '';
  let out = str;
  for (const [src, dst] of CN_TO_TW_PLACES) {
    if (out.includes(src)) out = out.replaceAll(src, dst);
  }
  return out.replace(/[\u4e00-\u9fff]/g, ch => SIMP_TO_TRAD_GEO[ch] || ch);
}

/** Convert Traditional Chinese city query to Simplified Chinese fallback for Open-Meteo geocoding */
export function toSimplifiedPlace(str) {
  if (!str || typeof str !== 'string') return '';
  return str.replace(/[\u4e00-\u9fff]/g, ch => TRAD_TO_SIMP_GEO[ch] || ch);
}

const _regionDisplayNames = {};
function localeRegionName(countryCode, fallbackName, lang = 'zh') {
  const L = resolveLang(lang, 'zh');
  if (typeof countryCode === 'string' && /^[A-Za-z]{2}$/.test(countryCode)) {
    try {
      if (!_regionDisplayNames[L] && typeof Intl !== 'undefined' && Intl.DisplayNames) {
        const tag = L === 'zh' ? 'zh-Hant-TW' : (LOCALE_META[L]?.intlLocale || 'en-US');
        _regionDisplayNames[L] = new Intl.DisplayNames([tag], { type: 'region' });
      }
      const n = _regionDisplayNames[L] ? _regionDisplayNames[L].of(countryCode.toUpperCase()) : null;
      if (n && n !== countryCode.toUpperCase()) return n;
    } catch (e) {}
  }
  if (L === 'zh') return toTraditionalPlace(fallbackName);
  if (L === 'zh-Hans') return toSimplifiedPlace(fallbackName);
  return String(fallbackName || '');
}

export function traditionalRegionName(countryCode, fallbackName) {
  return localeRegionName(countryCode, fallbackName, 'zh');
}

export function formatReverseGeo(geoJson, lang = currentLang, enGeoJson = null) {
  if (!geoJson || typeof geoJson !== 'object') return null;
  const L = resolveLang(lang ?? currentLang, 'zh');
  const cc = String(geoJson.countryCode || enGeoJson?.countryCode || '').trim().toUpperCase();
  const isCjkCountry = ['TW', 'HK', 'MO', 'CN', 'JP', 'KR'].includes(cc);
  const pickCity = (g) => {
    if (!g || typeof g !== 'object') return '';
    return (typeof g.city === 'string' && g.city.trim())
      ? g.city.trim()
      : (typeof g.locality === 'string' && g.locality.trim()
        ? g.locality.trim()
        : (typeof g.principalSubdivision === 'string' ? g.principalSubdivision.trim() : ''));
  };
  const pickLoc = (g) => (g && typeof g.locality === 'string' ? g.locality.trim() : '');

  if (L === 'en') {
    const src = enGeoJson || geoJson;
    const country = typeof src.countryName === 'string' ? src.countryName.trim() : '';
    const city = pickCity(src);
    const locality = pickLoc(src);
    if (!country && !city) return null;
    const prefix = (country && country !== city) ? country + ' · ' : '';
    if (city && locality && locality !== city) return `${prefix}${city} (${locality})`;
    return city ? `${prefix}${city}` : country;
  }

  if (L === 'ja' || L === 'ko' || L === 'zh-Hans') {
    const rawCountry = typeof geoJson.countryName === 'string' ? geoJson.countryName.trim() : '';
    const country = localeRegionName(cc, rawCountry, L);
    const city = pickCity(geoJson) || pickCity(enGeoJson);
    const locality = pickLoc(geoJson) || pickLoc(enGeoJson);
    if (!country && !city) return null;
    const prefix = (country && country !== city) ? `${country} · ` : '';
    if (city && locality && locality !== city) {
      return L === 'ko' ? `${prefix}${city} (${locality})` : `${prefix}${city}（${locality}）`;
    }
    return city ? `${prefix}${city}` : country;
  }

  // Traditional Chinese mode: always resolve authentic zh-Hant-TW country name via ISO countryCode,
  // and for non-CJK countries prefer the local Latin city name (e.g. 挪威 · Nordreisa) to avoid BigDataCloud's Simplified Chinese transliterations.
  const rawCountry = typeof geoJson.countryName === 'string' ? geoJson.countryName.trim() : '';
  const country = traditionalRegionName(cc, rawCountry);
  const citySrc = (!isCjkCountry && enGeoJson) ? enGeoJson : geoJson;
  const city = isCjkCountry || !enGeoJson ? toTraditionalPlace(pickCity(citySrc)) : pickCity(citySrc);
  const locality = isCjkCountry || !enGeoJson ? toTraditionalPlace(pickLoc(citySrc)) : pickLoc(citySrc);
  if (!country && !city) return null;
  const prefix = (country && country !== city) ? country + ' · ' : '';
  if (city && locality && locality !== city) return `${prefix}${city}（${locality}）`;
  return city ? `${prefix}${city}` : country;
}

export function parseUrlLocation(searchStr) {
  if (!searchStr || typeof searchStr !== 'string') return null;
  try {
    const sp = new URLSearchParams(searchStr);
    if (!sp.has('lat') || !sp.has('lon')) return null;
    const lat = parseFloat(sp.get('lat'));
    const lon = parseFloat(sp.get('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    const rawName = (sp.get('name') || '').replace(/[\r\n\t<>]/g, '').replace(/\s*\u30fb\s*/g, ' · ').trim().slice(0, 60);
    const fallbackName = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;
    const matched = matchKnownCity(lat, lon);
    let tz = (sp.get('tz') || (matched ? matched.tz : 'auto')).trim();
    if (tz !== 'auto') {
      try { new Intl.DateTimeFormat('en-CA', { timeZone: tz }); } catch (e) { tz = 'auto'; }
    }
    const name = matched ? matched.zh : (rawName || fallbackName);
    const nameEn = matched ? matched.en : (hasCjkChars(rawName) ? '' : (rawName || fallbackName));
    return { name, nameEn, lat: +lat.toFixed(4), lon: +lon.toFixed(4), tz, mode: 'manual', accuracy: null };
  } catch (e) { return null; }
}

export function buildShareUrl(baseHref, pos, lang) {
  try {
    const u = new URL(baseHref);
    u.searchParams.delete('view');
    const normL = lang ? normalizeLang(lang, null) : null;
    if (pos && Number.isFinite(pos.lat) && Number.isFinite(pos.lon)) {
      u.searchParams.set('lat', pos.lat.toFixed(4));
      u.searchParams.set('lon', pos.lon.toFixed(4));
      const displayName = resolveCityDisplayName(pos, normL || lang);
      if (displayName) u.searchParams.set('name', displayName);
    }
    if (normL) u.searchParams.set('lang', normL);
    return u.toString();
  } catch (e) { return baseHref; }
}

// ====== Solar & Lunar Astronomy ======

/** Exact J2000 analytical solar ephemeris (declination, subsolar longitude, elevation <0.01° vs Meeus) */
function computeSolarCoords(dateObj) {
  const d = dateObj.getTime() / 86400000 - 10957.5;
  const r = Math.PI / 180;
  const g = (357.529 + 0.98560028 * d) * r;
  const L = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * r;
  const e = (23.439 - 0.00000036 * d) * r;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (280.46061837 + 360.98564736629 * d) * r;
  const sunLonDeg = ((((ra - gmst) / r) % 360) + 540) % 360 - 180;
  return { ra, dec, gmst, decDeg: dec / r, sunLonDeg };
}

export function computeSolarElevation(dateObj, lat, lon) {
  const r = Math.PI / 180;
  const { ra, dec, gmst } = computeSolarCoords(dateObj);
  const ha = gmst + lon * r - ra;
  const latR = lat * r;
  return Math.asin(Math.max(-1, Math.min(1, Math.sin(latR) * Math.sin(dec) + Math.cos(latR) * Math.cos(dec) * Math.cos(ha)))) / r;
}

/** Great-circle Haversine distance in kilometers */
export function computeDistanceKm(lat1, lon1, lat2, lon2) {
  if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return NaN;
  const r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r;
  const dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

/** Map common Traditional/Simplified Chinese travel city names to geocodable Latin names */
export function normalizeChineseCityQuery(rawQuery) {
  const q = String(rawQuery || '').trim();
  if (!q) return '';
  for (const [re, target] of ZH_CITY_ALIASES) {
    if (re.test(q)) return target;
  }
  return q;
}

/**
 * Compute exact local dark-sky window (-4° usable aurora threshold & -12° full astronomical dark)
 * using our NASA JPL DE441-verified computeSolarElevation (<1 min precision, <0.3 ms CPU).
 */
export function computeDarkWindow(nowDate, lat, lon, timeZone = 'UTC') {
  const d0 = (nowDate instanceof Date && Number.isFinite(nowDate.getTime())) ? nowDate : new Date();
  const t0 = d0.getTime();
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { state: 'unknown', isDarkNow: false, sunAltNow: 0, nextDarkMs: null, nextDarkHM: '', darkInMin: null, darkEndMs: null, darkEndHM: '', darkRemainMin: null };
  }
  const sunAltNow = computeSolarElevation(d0, lat, lon);
  const isDarkNow = sunAltNow < -4;
  const STEP = 10 * 60000;
  const refine = (a, b, targetAlt, wantBelow) => {
    let lo = a, hi = b;
    for (let i = 0; i < 6; i++) {
      const mid = (lo + hi) / 2;
      const alt = computeSolarElevation(new Date(mid), lat, lon);
      if ((wantBelow ? alt < targetAlt : alt >= targetAlt)) hi = mid;
      else lo = mid;
    }
    return hi;
  };
  const fmtHM = (ms) => {
    if (!Number.isFinite(ms)) return '';
    const z = getZoneParts(new Date(ms), timeZone);
    return `${z.hourStr}:${z.minStr}`;
  };

  let nextDarkMs = null;
  let darkEndMs = null;
  if (!isDarkNow) {
    let prevT = t0, prevAlt = sunAltNow;
    for (let m = STEP; m <= 24 * 3600000; m += STEP) {
      const curT = t0 + m;
      const curAlt = computeSolarElevation(new Date(curT), lat, lon);
      if (prevAlt >= -4 && curAlt < -4) {
        nextDarkMs = refine(prevT, curT, -4, true);
        break;
      }
      prevT = curT; prevAlt = curAlt;
    }
    if (nextDarkMs === null) {
      return { state: 'midnight-sun', isDarkNow: false, sunAltNow: +sunAltNow.toFixed(1), nextDarkMs: null, nextDarkHM: '', darkInMin: null, darkEndMs: null, darkEndHM: '', darkRemainMin: null };
    }
    // Find when that upcoming dark window ends
    let pT = nextDarkMs, pA = -4.1;
    for (let m = STEP; m <= 24 * 3600000; m += STEP) {
      const cT = nextDarkMs + m;
      const cA = computeSolarElevation(new Date(cT), lat, lon);
      if (pA < -4 && cA >= -4) {
        darkEndMs = refine(pT, cT, -4, false);
        break;
      }
      pT = cT; pA = cA;
    }
    return {
      state: 'twilight-wait',
      isDarkNow: false,
      sunAltNow: +sunAltNow.toFixed(1),
      nextDarkMs,
      nextDarkHM: fmtHM(nextDarkMs),
      darkInMin: Math.max(1, Math.round((nextDarkMs - t0) / 60000)),
      darkEndMs,
      darkEndHM: fmtHM(darkEndMs),
      darkRemainMin: null
    };
  }

  // Currently dark (sun < -4°): find when dawn arrives within 24h
  let prevT = t0, prevAlt = sunAltNow;
  for (let m = STEP; m <= 24 * 3600000; m += STEP) {
    const curT = t0 + m;
    const curAlt = computeSolarElevation(new Date(curT), lat, lon);
    if (prevAlt < -4 && curAlt >= -4) {
      darkEndMs = refine(prevT, curT, -4, false);
      break;
    }
    prevT = curT; prevAlt = curAlt;
  }
  if (darkEndMs === null) {
    return { state: 'polar-night', isDarkNow: true, sunAltNow: +sunAltNow.toFixed(1), nextDarkMs: null, nextDarkHM: '', darkInMin: 0, darkEndMs: null, darkEndHM: '', darkRemainMin: null };
  }
  return {
    state: 'dark',
    isDarkNow: true,
    sunAltNow: +sunAltNow.toFixed(1),
    nextDarkMs: null,
    nextDarkHM: '',
    darkInMin: 0,
    darkEndMs,
    darkEndHM: fmtHM(darkEndMs),
    darkRemainMin: Math.max(1, Math.round((darkEndMs - t0) / 60000))
  };
}

/**
 * Analytical ELP lunar phase, topocentric elevation, and physical sky-brightness factor.
 * Uses unrounded Krisciunas & Schaefer (1991) opposition surge so a 50% quarter moon (~9% of Full Moon lux)
 * does not falsely trigger bright-moon exposure or darkness penalties, with zero quantization jump near 100%.
 */
export function getMoonState(dateObj, lat = 69.97, lon = 23.27, lang) {
  const L = resolveLang(lang ?? currentLang, 'zh');
  const d = dateObj.getTime() / 86400000 - 10957.5;
  const r = Math.PI / 180;
  const L_m = (218.316 + 13.176396 * d) * r;
  const M = (134.963 + 13.064993 * d) * r;
  const F = (93.272 + 13.229350 * d) * r;
  const Ms = (357.529 + 0.98560028 * d) * r;
  const Ls = (280.459 + 0.98564736 * d + 1.915 * Math.sin(Ms)) * r;
  const D = L_m - Ls;
  const lonM = L_m + (6.289 * Math.sin(M) + 1.274 * Math.sin(2 * D - M) + 0.658 * Math.sin(2 * D)) * r;
  const latM = 5.128 * Math.sin(F) * r;
  const e = 23.439 * r;
  const ra = Math.atan2(Math.sin(lonM) * Math.cos(e) - Math.tan(latM) * Math.sin(e), Math.cos(lonM));
  const dec = Math.asin(Math.sin(latM) * Math.cos(e) + Math.cos(latM) * Math.sin(e) * Math.sin(lonM));
  const ha = (280.46061837 + 360.98564736629 * d) * r + lon * r - ra;
  const latR = lat * r;
  const altGeo = Math.asin(Math.max(-1, Math.min(1, Math.sin(latR) * Math.sin(dec) + Math.cos(latR) * Math.cos(dec) * Math.cos(ha))));
  const altDeg = +(altGeo / r - 0.95 * Math.cos(altGeo)).toFixed(1);

  const cosElong = Math.max(-1, Math.min(1, Math.cos(lonM - Ls) * Math.cos(latM)));
  const pct = Math.max(0, Math.min(100, Math.round(((1 - cosElong) / 2) * 100)));
  const up = altDeg > 0;
  // Full Krisciunas & Schaefer (1991) topocentric airmass extinction (removes legacy 25° flat-top clamp)
  let altFactor = 0;
  if (up) {
    const zRad = (90 - Math.max(0.5, altDeg)) * r;
    const airmass = 1 / Math.sqrt(Math.max(0.04, 1 - 0.96 * Math.sin(zRad) ** 2));
    const ext = Math.pow(10, -0.4 * 0.172 * (airmass - 1));
    altFactor = Math.min(1, (Math.sin(altDeg * r) * ext) / 0.88);
  }

  // Unrounded Krisciunas & Schaefer (1991) phase angle avoids 18-30% lux quantization jump at 99%->100%
  const alphaDeg = Math.acos(Math.max(-1, Math.min(1, -cosElong))) / r;
  const luxFrac = Math.pow(10, -0.4 * (0.026 * alphaDeg + 4e-9 * Math.pow(alphaDeg, 4)));
  const effMoonPct = Math.max(0, Math.min(100, Math.round(100 * luxFrac * altFactor)));

  let desc = tx(L, 'eng.moonDim', null, '月光微弱（暗空極佳）', 'Dim moon (dark sky)');
  if (!up) desc = tx(L, 'eng.moonDown', { pct }, `月亮已落下（相位 ${pct}%，暗空極佳）`, `Moon down (${pct}% phase, dark sky)`);
  else if (effMoonPct >= 55) desc = tx(L, 'eng.moonBright', { alt: Math.round(altDeg) }, `月光較亮（高掛 ${Math.round(altDeg)}°）`, `Bright moon (${Math.round(altDeg)}° alt)`);
  else if (effMoonPct >= 20) desc = tx(L, 'eng.moonMod', { alt: Math.round(altDeg) }, `中度月光（仰角 ${Math.round(altDeg)}°）`, `Moderate moon (${Math.round(altDeg)}° alt)`);
  const waxing = Math.sin(lonM - Ls) >= 0;
  return { pct, altDeg, up, effMoonPct, waxing, desc };
}

// ====== Cloud Attenuation, Geomagnetics & Viewing Geometry ======

/** Layered cloud, fog & active precipitation occlusion with strict cloud-layer total cap + probabilistic fog/precip union */
export function computeEffectiveCloud(low, mid, high = 0, fog = 0, totalCap = null, precipMm = 0) {
  const clamp01 = x => {
    const v = toFinite(x);
    return Math.max(0, Math.min(1, (v !== null ? v : 0) / 100));
  };
  const l = clamp01(low), m = clamp01(mid), h = clamp01(high), f = clamp01(fog);
  const pr = toFinite(precipMm);
  // Continuous precipitation optical occlusion starting smoothly at 0.05 mm/h (no discontinuous step cliff)
  const precipOcc = (pr !== null && pr > 0.05)
    ? Math.min(0.85, 0.42 * Math.log1p(4.0 * (pr - 0.05)))
    : 0;
  let cSky = 1 - (1 - l) * (1 - m) * (1 - 0.30 * h);
  const capVal = toFinite(totalCap);
  if (capVal !== null) {
    cSky = Math.min(cSky, Math.max(0, Math.min(1, capVal / 100)));
  }
  const occ = 1 - (1 - cSky) * (1 - f) * (1 - precipOcc);
  return Math.max(0, Math.min(100, Math.round(100 * occ)));
}

/**
 * Pure first-principles IGRF-14 (2025.0, spherical harmonics n=1..13) Modified Apex-110
 * geomagnetic latitude correction table (Richmond 1995; Laundal & Richmond 2017).
 * Stores signed Int8 delta (0.2° step) relative to the analytic IGRF-14 centered dipole
 * on a 5° lat × 10° lon global grid (37×36 = 1,332 nodes, traced from h=110 km to apex r_A).
 * Verified zero-fitting MAE = 0.236° vs AACGMv2 across 14,122 Aurorasaurus coords (NA 0.250°,
 * EU 0.212°, Nordics 0.151°, SH 0.222°; |lat|>=58° MAE 0.144°, low-lat |lat|<30° max 10.98°).
 */
const IGRF14_APEX_DELTA_B64 =
  'Hx8fHx8fHx8fHyAgICAgIB8fHx8fHx8fHx8fHx8fHx8fHx8fFBUVFhcYGRobHB0eHyAgISEiIiMjJCQlJSUlJCMhHxwZFxYVBggKDQ8SFBYYGhscHR4fHyAgICEiIiIiIiEhISAcEQkEAwME+v8CBgkNEBMWGBobGxwcHBwcHB0cHRwbGRYSDAP35+Ho7fL29Pn9AgYKDhEUFxkaGhkYFhYWFhYWFhUTEAwG/vTq4d7h5erv8fb6/wMHDBAUFhgYFxUSEA4NDQ4ODw4MCQT+9+7n4uDh5ent8PT5/QEFCg4SFRcWFBEMCAUEBAUGBwcFAv748uzn5OLk5ent8PT4+/8DCAwQFBYVEQsF//v5+vv9/v///fr18ezp5ubm6Ort8fT3+v4CBQoPEhQSDQb99vHu7vDz9vj5+Pbz8O3r6enp6uzu8vT3+vwAAwgNERMQCgD27Obj4+bq7vL09PPy8O/u7Ozs7O3v8/X3+fz+AQYKDxEOBvrt49vY2Nvh5+zv8fLx8fHw8O/u7u/w9Pb3+fv9AAMIDRAMAvTl2dHNztLZ4eft7/Hy8vP08/Lx8PDy9ff4+fv8/gEGDA8K/u7d0cjExMrS2+Tr7/Hz9Pb39vXz8vL09/n5+vr8/QAFCg0I++jWyL+7vMPM1+Lq7/L09/j6+vj29PT1+fr6+vv7/P4DCQwG9+PPwLe0t77J1eHr8PT2+fv+/vv49vb3+/z8+/v7+/0BBwoE897JurGvs7vH1eLs8vb5/P4BAf76+Pf5/f79+/r6+vv+DxD779nDtKyssbrH1eTu9fn7/gEEBAD7+fn6/v79+/n2AwEECQwD9tS/sKmqsLrH1+Xw9/v+AQQHBgH8+fn8/fsHAv/+/f4DCAoB7sy8raiqsbzJ2ejz+f4BAwYJCAL9+vr7BAQC//79/f4CCAj+69O2rKirs77L2ujy+f4BBAYIBwL9+fcGAQIB//39/f8DBwf86dG9tqestL7I5PH7AgcKDA4QDgkD//7//wEA/v39/gADBgX759C9srC0vcjU4/L8BAgLDQ8QDggC/fz9/v/+/fz8/gAEBgT559K/tbK3wMvY5vT/BgoNDxESDwkC/fv8/Pz9/Pv8/gEEBQL459TDube8xM/b6vcBCAwPERMTEAoD/vv7+vr6+vv8/gEEBQH36NbIv73BydTg7fkDCg4SFBUUEQsE/vv6+fn5+fr8/gEDBAD26drNxcPHz9nk8PwFDBAUFhYVEgwF//v5+Pf3+Pn7/gEDA//2697TzMvO1d7p9P4HDhIVFxgWEw0GAPz5+Pf2+Pn7/gEDAv727OHZ09LV2+Pt9wEJDxQXGRkXEw4HAv36+Pf3+Pn8/gECAf327uXe2tnb4enx+gMKEBUYGhoYFA8JA//7+vj4+fr8/gABAPz27+ji39/i5+31/QQLERYZGxoZFRALBQH9/Pv6+vv9/wAA//v28Orm5OXn7PL4/wYNEhYZGxsZFhEMBwP/AP79/f3+/wD//fr18Ozp6Ons8PX7AQcNEhcZGxoZFhMPCgYDAwIA/wAAAAD++/j08O3s7O7x9Pn+BAkOExYZGhoZFhQQDQkGCAYEAwMCAgD++/by7+/v8PL1+f0CBgsPEhUYGBkYFxQSDwwKDQsKCQcHBgQC/fbw8fP19/r9AAMGCg0PEhQWFxcXFhUTEhAOERAQDw8PDw8QERAMCggHBwcICgsMDg8REhMUFRUVFBQUExMSEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhIS';

let _igrf14DeltaGrid = null;
function getIgrf14DeltaGrid() {
  if (_igrf14DeltaGrid) return _igrf14DeltaGrid;
  const bin = atob(IGRF14_APEX_DELTA_B64);
  const out = new Int8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    const b = bin.charCodeAt(i);
    out[i] = b > 127 ? b - 256 : b;
  }
  _igrf14DeltaGrid = out;
  return out;
}

export function computeGeomagneticLat(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return 0;
  const latC = Math.max(-90, Math.min(90, lat));
  const D2R = Math.PI / 180;
  // Base IGRF-14 centered dipole (pole 80.85°N, -72.76°E)
  const latR = latC * D2R, lonR = lon * D2R;
  const pLat = 80.85 * D2R, pLon = -72.76 * D2R;
  const sinDip = Math.max(-1, Math.min(1,
    Math.sin(latR) * Math.sin(pLat) + Math.cos(latR) * Math.cos(pLat) * Math.cos(lonR - pLon)
  ));
  const dipLat = Math.asin(sinDip) * (180 / Math.PI);
  // Bilinear interpolation of pure IGRF-14 non-dipole Apex-110 delta (5° lat × 10° lon)
  const grid = getIgrf14DeltaGrid();
  const lonN = ((lon + 180) % 360 + 360) % 360;
  const fy = (latC + 90) / 5;
  const fx = lonN / 10;
  const i0 = Math.min(35, Math.floor(fy));
  const j0 = Math.floor(fx) % 36;
  const j1 = (j0 + 1) % 36;
  const ty = fy - i0, txF = fx - Math.floor(fx);
  const g00 = grid[i0 * 36 + j0] * 0.2;
  const g01 = grid[i0 * 36 + j1] * 0.2;
  const g10 = grid[(i0 + 1) * 36 + j0] * 0.2;
  const g11 = grid[(i0 + 1) * 36 + j1] * 0.2;
  const delta = (1 - ty) * ((1 - txF) * g00 + txF * g01) + ty * ((1 - txF) * g10 + txF * g11);
  return Math.max(-90, Math.min(90, dipLat + delta));
}

/**
 * Exact spherical dipole Magnetic Local Time (0-24h).
 * Uses true J2000 subsolar (declination, longitude) rather than mean-time approximation (<1 min global error).
 */
export function computeMLT(dateObj, lat, lon) {
  const toR = d => d * Math.PI / 180;
  const phiP = toR(lat >= 0 ? 80.85 : 74.5);
  const lamP = toR(lat >= 0 ? -72.76 : -54.0);
  const dipoleLon = (la, lo) => {
    const phi = toR(la), dl = toR(lo) - lamP;
    const y = Math.cos(phi) * Math.sin(dl);
    const x = Math.sin(phiP) * Math.cos(phi) * Math.cos(dl) - Math.cos(phiP) * Math.sin(phi);
    return Math.atan2(y, x) * 180 / Math.PI;
  };
  const { decDeg, sunLonDeg } = computeSolarCoords(dateObj);
  const dL = dipoleLon(lat, lon) - dipoleLon(decDeg, sunLonDeg);
  return (((dL / 15 + 12) % 24) + 24) % 24;
}

/** Overhead auroral oval equatorward edge (Feldstein-Starkov + Shue/Nakayama Pdyn compression, degrees mag lat) */
export function ovalEquatorwardEdge(kp, pdyn = null) {
  const k = Number.isFinite(kp) ? Math.max(0, Math.min(9.5, kp)) : 0;
  const pShift = (pdyn !== null && Number.isFinite(pdyn) && pdyn > 3) ? Math.min(4.5, 1.8 * Math.log(pdyn / 3)) : 0;
  return Math.max(39.0, 67.0 - 2.15 * k - pShift);
}

/** Horizon-visibility Kp threshold (accounts for 120-300 km aurora horizon sightline equatorward of oval), clamped to Kp 9.0 */
export function requiredKpForMagLat(absMagLat) {
  if (!Number.isFinite(absMagLat) || absMagLat >= 65.8) return 0;
  if (absMagLat >= 53.5) return +((65.8 - absMagLat) / 2.05).toFixed(1);
  return Math.min(9.0, +(6.0 + (53.5 - absMagLat) / 5.8).toFixed(1));
}

function compassLabel16(deg, lang) {
  const L = resolveLang(lang ?? currentLang, 'zh');
  const idx = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  if (L === 'zh') {
    const dirsZh = ['正北', '北北東', '東北', '東北東', '正東', '東南東', '東南', '南南東', '正南', '南南西', '西南', '西南西', '正西', '西北西', '西北', '北北西'];
    return dirsZh[idx];
  }
  return tCompass16(idx, L);
}

/** Great-circle initial azimuth (0-359°) from observer toward the active geomagnetic auroral pole */
export function computeAuroraBearing(lat, lon) {
  const toR = d => d * Math.PI / 180;
  const phi1 = toR(lat), lam1 = toR(lon);
  const phi2 = toR(lat >= 0 ? 80.85 : -74.5);
  const lam2 = toR(lat >= 0 ? -72.76 : 126.0);
  const dLam = lam2 - lam1;
  const y = Math.sin(dLam) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLam);
  return (Math.round(Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
}

/**
 * Spherical-Earth aurora viewing geometry (Re=6371 km).
 * Shares ovalEquatorwardEdge(kp, pdyn) with scoring, models 300-600 km storm-time O(1D) 630nm red aurora
 * (FRIPON / Nakayama & Kataoka 2026), and handles polar-cap stations looking equatorward without fake 8° clamps.
 */
export function computeViewingGeometry({ lat = 69.97, lon = 23.27, kp = 0, mlt = null, pdyn = null, lang } = {}) {
  const L = resolveLang(lang ?? currentLang, 'zh');
  const curKp = (kp !== null && Number.isFinite(kp)) ? Math.max(0, Math.min(9.5, kp)) : 0;
  const absMag = Math.abs(computeGeomagneticLat(lat, lon));
  const mltShift = (mlt !== null && Number.isFinite(mlt)) ? (2.0 * Math.cos((mlt - 0.5) * Math.PI / 12)) : 0;
  const ovalEdge = Math.max(34.0, ovalEquatorwardEdge(curKp, pdyn) - mltShift);
  const ovalPoleEdge = Math.min(77.0, ovalEdge + 8.5 + curKp * 0.6);
  const deltaDeg = ovalEdge - absMag;

  const poleAz = computeAuroraBearing(lat, lon);
  const eqAz = (poleAz + 180) % 360;
  const poleTxt = `${compassLabel16(poleAz, L)} ${poleAz}°`;
  const eqTxt = `${compassLabel16(eqAz, L)} ${eqAz}°`;
  const poleDir = lat >= 0
    ? tx(L, 'eng.poleNorth', null, '北方', 'North')
    : tx(L, 'eng.poleSouth', null, '南方', 'South');

  const Re = 6371;
  const elevAt = (distDeg, h) => {
    const psi = (distDeg * 111.32) / Re;
    return Math.atan2((Re + h) * Math.cos(psi) - Re, (Re + h) * Math.sin(psi)) * 180 / Math.PI;
  };

  if (absMag > ovalPoleEdge + 0.5) {
    const deltaEq = absMag - ovalPoleEdge;
    const rawEqGreen = elevAt(deltaEq, 120);
    const rawEqUpper = elevAt(deltaEq, curKp >= 6 ? 350 : 220);
    if (rawEqUpper < 2) {
      return {
        mode: 'below', azimuthDeg: eqAz,
        elevGreenDeg: +rawEqGreen.toFixed(1), elevUpperDeg: +rawEqUpper.toFixed(1), direction: eqTxt,
        shortText: tx(L, 'eng.geomEqBelow', { eq: eqTxt },
          `極光帶南移至${eqTxt} 地平線以下`,
          `Oval shifted equatorward below ${eqTxt} horizon`)
      };
    }
    const eqGreen = Math.max(1, Math.min(82, rawEqGreen > 0 ? rawEqGreen : Math.max(1, rawEqUpper * 0.45)));
    const eqUpper = Math.max(eqGreen + 4, Math.min(86, rawEqUpper));
    return {
      mode: 'overhead-eq', azimuthDeg: eqAz,
      elevGreenDeg: +eqGreen.toFixed(1), elevUpperDeg: +eqUpper.toFixed(1), direction: eqTxt,
      shortText: tx(L, 'eng.geomEqOval', { eq: eqTxt, lo: Math.round(eqGreen), hi: Math.round(eqUpper) },
        `朝${eqTxt}（仰角約 ${Math.round(eqGreen)}°–${Math.round(eqUpper)}°，極光帶偏赤道側）`,
        `Toward ${eqTxt} (~${Math.round(eqGreen)}°–${Math.round(eqUpper)}°, equatorward oval)`)
    };
  }
  if (deltaDeg <= 0.5) {
    return {
      mode: 'overhead', azimuthDeg: poleAz, elevGreenDeg: 90, elevUpperDeg: 90, direction: poleTxt,
      shortText: tx(L, 'eng.geomOverhead', { pole: poleTxt },
        `頭頂與全天空（可先朝${poleTxt} 觀察）`,
        `Overhead & all sky (start toward ${poleTxt})`)
    };
  }

  const elevGreen = elevAt(deltaDeg, 120);
  const elevUpper = elevAt(deltaDeg, 200);
  // Storm-time 630.0 nm O(1D) red aurora emission climbs from 300 km (Kp 6) to 600 km (G4-G5 / high Pdyn)
  const redStormFrac = Math.max(
    Math.max(0, Math.min(1, (curKp - 6) / 2.5)),
    (pdyn !== null && Number.isFinite(pdyn) && pdyn > 10) ? Math.min(1, (pdyn - 10) / 15) : 0
  );
  const elevRed = elevAt(deltaDeg, 300 + 300 * redStormFrac);
  const topElev = (curKp >= 6 || redStormFrac > 0) ? Math.max(elevUpper, elevRed) : elevUpper;
  const lo = Math.max(3, Math.round(elevGreen > 0 ? elevGreen : Math.max(3, elevUpper)));
  const hi = Math.min(85, Math.max(lo + 4, Math.round(topElev)));

  if (elevGreen >= 18) {
    return {
      mode: 'mid', azimuthDeg: poleAz, elevGreenDeg: +elevGreen.toFixed(1), elevUpperDeg: +elevUpper.toFixed(1), direction: poleTxt,
      shortText: tx(L, 'eng.geomMid', { pole: poleTxt, lo, hi },
        `朝${poleTxt}，仰角約 ${lo}°–${hi}°`,
        `Face ${poleTxt} (~${lo}°–${hi}° elevation)`)
    };
  }
  if (topElev >= 5) {
    const isRed = curKp >= 6 && elevGreen < 4;
    const redNote = isRed
      ? tx(L, 'eng.geomLowRedNote', null, '相機易拍出暗紅極光', 'red upper glow on camera')
      : tx(L, 'eng.geomLowCamNote', null, '需無遮蔽地平線＋手機夜拍', 'clear horizon + phone Night Mode');
    return {
      mode: 'low', azimuthDeg: poleAz, elevGreenDeg: +elevGreen.toFixed(1), elevUpperDeg: +topElev.toFixed(1), direction: poleTxt,
      shortText: tx(L, 'eng.geomLow', { pole: poleTxt, lo, hi, note: redNote },
        `朝${poleTxt} 低空約 ${lo}°–${hi}°（${redNote}）`,
        `Low toward ${poleTxt} (~${lo}°–${hi}°, ${redNote})`)
    };
  }
  return {
    mode: 'below', azimuthDeg: poleAz, elevGreenDeg: +elevGreen.toFixed(1), elevUpperDeg: +topElev.toFixed(1), direction: poleDir,
    shortText: tx(L, 'eng.geomBelow', { pole: poleTxt },
      `目前位於${poleTxt} 地平線以下`,
      `Below the ${poleTxt} horizon right now`)
  };
}

/**
 * Distinguish naked-eye visibility vs camera-only visibility based on aurora brightness,
 * horizon airmass attenuation, moonlight/twilight contrast, and sky clarity.
 */
export function classifyViewingMode({ scoreObj, geom, effMoonPct = 0, lang } = {}) {
  const L = resolveLang(lang ?? currentLang, 'zh');
  if (!scoreObj || scoreObj.outOfZone || scoreObj.isTooBright || scoreObj.skyScore < 15) {
    return { tier: 'none', text: '' };
  }
  if (scoreObj.total >= 55 && scoreObj.auroraScore >= 52 && geom?.mode !== 'low' && effMoonPct < 75) {
    return {
      tier: 'naked-eye',
      text: tx(L, 'eng.visNakedEye', null, '肉眼可見明顯綠光與舞動', 'Naked-eye visible green arcs & motion')
    };
  }
  if (scoreObj.total >= 32 && scoreObj.auroraScore >= 40 && geom?.mode !== 'low') {
    return {
      tier: 'naked-eye-soft',
      text: tx(L, 'eng.visNakedSoft', null,
        '肉眼可見微綠／灰白光帶 · 手機夜拍色彩鮮明',
        'Visible to naked eye (faint green/gray) · vivid on phone')
    };
  }
  if (scoreObj.total >= 15 || (scoreObj.auroraScore >= 45 && scoreObj.skyScore >= 20)) {
    return {
      tier: 'camera-first',
      text: tx(L, 'eng.visCameraFirst', null,
        '肉眼可能僅見淡白霧 · 建議用手機夜拍確認綠／紅光',
        'Faint to naked eye · phone Night Mode reveals green/red first')
    };
  }
  if (scoreObj.skyScore >= 55) {
    const upDeg = toFinite(geom?.elevUpperDeg);
    const grDeg = toFinite(geom?.elevGreenDeg);
    const kpEff = toFinite(scoreObj.effKp);
    const isRedStormHorizon = geom?.mode === 'low'
      && upDeg !== null && upDeg >= 8
      && grDeg !== null && grDeg < 4
      && kpEff !== null && kpEff >= 6.8;
    if (isRedStormHorizon) {
      const south = Number.isFinite(geom.azimuthDeg) && geom.azimuthDeg >= 90 && geom.azimuthDeg <= 270;
      const dir = tDirWord(south, L, L === 'en' ? 'adj' : 'long');
      return {
        tier: 'camera-red-lowlat',
        text: tx(L, 'eng.visRedLowLat', { dir },
          `${dir}低空長曝 5–10 秒有機會拍出暗紅極光（需避開市區光害）`,
          `Low ${dir} red glow possible on 5–10s Night Mode (away from city lights)`)
      };
    }
    return {
      tier: 'camera-test',
      text: tx(L, 'eng.visCameraTest', null,
        '天空晴朗，可用手機長曝 5–10 秒試拍確認微光',
        'Take a 5–10s phone test shot to check for faint glow')
    };
  }
  return { tier: 'none', text: '' };
}

// ====== Solar Wind Physics & Ballistic Coupling ======

/** L1->Earth propagation time (1.44M km / v); supports slow wind & extreme CMEs 100..3000 km/s (clamped 8..95m) */
export function computeL1EtaMin(speed) {
  if (!Number.isFinite(speed) || speed < 100 || speed > 3000) return 45;
  return Math.max(8, Math.min(95, Math.round(1440000 / (speed * 60))));
}

/** Newell et al. (2007) magnetopause coupling dPhi/dt = v^(4/3) * BT^(2/3) * sin^(8/3)(theta/2) */
export function computeNewellCoupling(speed, by, bz) {
  if (!Number.isFinite(speed) || speed <= 0 || !Number.isFinite(bz)) return 0;
  const byV = Number.isFinite(by) ? by : 0;
  const bt = Math.hypot(byV, bz);
  if (bt < 0.05) return 0;
  const theta = Math.atan2(Math.abs(byV), bz);
  return Math.pow(speed, 4 / 3) * Math.pow(bt, 2 / 3) * Math.pow(Math.sin(theta / 2), 8 / 3);
}

/** Solar wind dynamic pressure P_dyn (nPa) = 1.6726e-6 * n_p * v^2 */
export function computeDynamicPressure(speed, density) {
  if (!Number.isFinite(speed) || !Number.isFinite(density) || speed <= 0 || density < 0) return null;
  return +(1.6726e-6 * density * speed * speed).toFixed(2);
}

/**
 * 3-point rolling median filter for 1-minute satellite telemetry.
 * Rejects single-minute DSCOVR/ACE spikes (including anomalous tail glitches exceeding tailSpikeThreshold)
 * while passing real 2+ minute step shocks and monotonic substorm ramps without attenuation.
 */
export function medianSmooth3(values, tailSpikeThreshold = 15) {
  if (!Array.isArray(values) || values.length < 3) return Array.isArray(values) ? [...values] : [];
  const med3 = (a, b, c) => {
    if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) return b;
    if ((a <= b && b <= c) || (c <= b && b <= a)) return b;
    if ((b <= a && a <= c) || (c <= a && a <= b)) return a;
    return c;
  };
  const out = new Array(values.length);
  out[0] = values[0];
  for (let i = 1; i < values.length - 1; i++) {
    out[i] = med3(values[i - 1], values[i], values[i + 1]);
  }
  const n = values.length;
  const a = values[n - 3], b = values[n - 2], c = values[n - 1];
  const prevStep = (Number.isFinite(a) && Number.isFinite(b)) ? Math.abs(b - a) : 0;
  const tailJump = (Number.isFinite(b) && Number.isFinite(c)) ? Math.abs(c - b) : 0;
  out[n - 1] = tailJump > Math.max(tailSpikeThreshold, prevStep * 3) ? med3(a, b, c) : c;
  return out;
}

/**
 * Detect CME / CIR dynamic pressure shock using median-smoothed 30-min window,
 * staleness guard, and jump requirement (steady high pressure without a jump will not false-alarm).
 */
export function detectPressureShock(windSeries, nowMs = null) {
  if (!Array.isArray(windSeries) || !windSeries.length) return { pdyn: null, jumpNpa: 0, active: false };
  const rows = [];
  for (const r of windSeries) {
    if (!r) continue;
    const p = computeDynamicPressure(r.speed, r.density);
    if (p !== null) rows.push({ p, ts: parseUtcMs(r.time_tag) });
  }
  if (!rows.length) return { pdyn: null, jumpNpa: 0, active: false };
  const smoothP = medianSmooth3(rows.map(x => x.p), 5.0);
  const cleanRows = rows.map((x, i) => ({ p: +smoothP[i].toFixed(2), ts: x.ts }));
  const latest = cleanRows[cleanRows.length - 1];
  const stale = Number.isFinite(nowMs) && Number.isFinite(latest.ts) && (nowMs - latest.ts) > 30 * 60000;
  const win = Number.isFinite(latest.ts)
    ? cleanRows.filter(x => Number.isFinite(x.ts) && x.ts >= latest.ts - 30 * 60000)
    : cleanRows.slice(-30);
  const sortedP = win.map(x => x.p).sort((a, b) => a - b);
  const baseP = sortedP.length >= 4 ? sortedP[1] : sortedP[0];
  const jumpNpa = +Math.max(0, latest.p - baseP).toFixed(2);
  const active = !stale && (jumpNpa >= 3.0 || (latest.p >= 6.0 && jumpNpa >= 1.5));
  return { pdyn: latest.p, jumpNpa, active };
}

export function computeWindChill(tempC, windMs) {
  if (!Number.isFinite(tempC)) return 0;
  const vKmh = Number.isFinite(windMs) ? windMs * 3.6 : 0;
  if (tempC > 10 || vKmh < 4.8) return +tempC.toFixed(1);
  const v16 = Math.pow(vKmh, 0.16);
  return +(13.12 + 0.6215 * tempC - 11.37 * v16 + 0.3965 * tempC * v16).toFixed(1);
}

export function computeDataLagMin(isoTag, nowMs = Date.now()) {
  const ts = parseUtcMs(isoTag);
  if (!Number.isFinite(ts)) return null;
  return Math.max(0, Math.round((nowMs - ts) / 60000));
}

/** Smooth non-saturating Newell coupling -> 4..100 energy scale (calibrated to raw Newell dPhi/dt) */
function newellToEnergy(nw) {
  if (!Number.isFinite(nw) || nw <= 0) return 4;
  return Math.max(4, Math.min(100, Math.round(4 + 96 * (1 - Math.exp(-nw / 14500)))));
}

export function bzToEnergy(bz, speed = 420) {
  if (!Number.isFinite(bz)) return 0;
  const vScale = (Number.isFinite(speed) && speed > 200) ? Math.pow(speed / 420, 0.9) : 1;
  const e = bz < 0 ? (20 + (-bz) * 10.5 * vScale) : (20 - bz * 6);
  return Math.max(4, Math.min(100, Math.round(e)));
}

/**
 * First-principles O'Brien & McPherron (2000, JGR 105, 7707-7719) + Wang et al. (2003, JGR 108, A9, 1341)
 * pressure-coupled ring-current Dst* ODE step (exact analytical exponential integrator over dtHours):
 *   Ey = V * max(0, -Bz) * 1e-3 (mV/m), Q = -4.4 * (Pdyn / 3)^0.20 * max(0, Ey - 0.49) (nT/h),
 *   tau = 2.40 * exp(9.74 / (4.69 + Ey)) (hours).
 * Strictly monotonic in prevDstStar (more negative), speedKms, bzNt (more negative), and pdynNpa (higher).
 */
export function computeBurtonDstStep(prevDstStar = 0, speedKms = 400, bzNt = 0, dtHours = 1, pdynNpa = null) {
  const prev = Number.isFinite(prevDstStar) ? Math.max(-1000, Math.min(200, prevDstStar)) : 0;
  const v = Number.isFinite(speedKms) ? Math.max(100, Math.min(3000, speedKms)) : 400;
  const bz = Number.isFinite(bzNt) ? bzNt : 0;
  const dt = Number.isFinite(dtHours) && dtHours > 0 ? Math.min(24, dtHours) : 1;
  const ey = v * Math.max(0, -bz) * 1e-3;
  const pScale = (pdynNpa !== null && Number.isFinite(pdynNpa) && pdynNpa > 0)
    ? Math.pow(Math.max(0.25, Math.min(80, pdynNpa)) / 3.0, 0.20)
    : 1.0;
  const q = ey > 0.49 ? -4.4 * pScale * (ey - 0.49) : 0;
  const tauH = 2.40 * Math.exp(9.74 / (4.69 + ey));
  const decay = Math.exp(-dt / tauH);
  return Math.max(-1000, Math.min(200, prev * decay + q * tauH * (1 - decay)));
}

/**
 * Split L1 telemetry (up to 24h) into Earth-arriving (now) vs incoming (+ETA) windows using per-parcel ballistic
 * advection, 3-point causal median spike rejection (mag + solar wind), 30-min capped epoch-minute wind
 * alignment, multi-timescale causal exponential integrals (120m substorm + 360m/720m Burton ring-current),
 * Wang (2003)/O'Brien-McPherron (2000) arrival-time causal L1 ring-current Dst* ODE, Borovsky (2003) 60m
 * 3D/2D RMS magnetic field turbulence (sigmaB), and separate Earth-arriving vs L1 shock & speed states.
 */
export function computeBallisticCoupling(magSeries, windSeriesOrSpeed, nowMs = null, noaaPropEtaMin = null) {
  if (!Array.isArray(magSeries) || !magSeries.length) {
    return {
      etaMin: 45, nowSpeed: null, nowBz: null, nowNewell: null, nextBz: null, nextNewell: null,
      cleanLatestBz: null, avgNewell60: null, avgNewell90: null, avgNewell120: null,
      avgNewell360: null, avgNewell720: null,
      nextAvgNewell60: null, nextAvgNewell120: null,
      nextAvgNewell360: null, nextAvgNewell720: null,
      nowDstStarL1: null, nextDstStarL1: null,
      nowSigmaB: 0, nextSigmaB: 0,
      precondCoverage: 0, preconditioned: false,
      nowPdyn: null, nowShockJumpNpa: 0,
      pdyn: null, shockActive: false, shockJumpNpa: 0, energy120: [], arrivingIdx: -1
    };
  }
  const isWindArr = Array.isArray(windSeriesOrSpeed) && windSeriesOrSpeed.length > 0;
  const windPts = [];
  const windByMin = new Map();
  let latestSpd = 380;
  let medianWindSpd = 400;
  if (isWindArr) {
    for (const w of windSeriesOrSpeed) {
      if (!w || !Number.isFinite(w.speed)) continue;
      const wTs = parseUtcMs(w.time_tag);
      if (Number.isFinite(wTs)) {
        windPts.push({ ts: wTs, speed: w.speed, density: Number.isFinite(w.density) ? w.density : null });
      } else {
        latestSpd = w.speed;
      }
    }
    windPts.sort((a, b) => a.ts - b.ts);
    if (windPts.length) {
      // Reject single-minute DSCOVR/ACE/SOLAR-1 plasma speed glitches before ETA & Newell calculation
      const smoothSpd = medianSmooth3(windPts.map(wp => wp.speed), 120);
      for (let i = 0; i < windPts.length; i++) {
        windPts[i].speed = smoothSpd[i];
        windPts[i].pdyn = computeDynamicPressure(smoothSpd[i], windPts[i].density);
        windByMin.set(Math.round(windPts[i].ts / 60000), windPts[i]);
      }
      latestSpd = windPts[windPts.length - 1].speed;
      const sortedV = [...smoothSpd].sort((a, b) => a - b);
      medianWindSpd = sortedV[Math.floor(sortedV.length / 2)] || latestSpd;
    }
  } else if (Number.isFinite(windSeriesOrSpeed) && windSeriesOrSpeed >= 100) {
    latestSpd = windSeriesOrSpeed;
    medianWindSpd = windSeriesOrSpeed;
  }

  const shock = isWindArr ? detectPressureShock(windSeriesOrSpeed, nowMs) : { pdyn: null, jumpNpa: 0, active: false };
  const baseEtaMin = computeL1EtaMin(latestSpd);
  const etaOffset = (Number.isFinite(noaaPropEtaMin) && noaaPropEtaMin >= 10 && noaaPropEtaMin <= 120)
    ? Math.max(-20, Math.min(20, Math.round(noaaPropEtaMin - baseEtaMin)))
    : 0;
  const etaMin = Math.max(10, Math.min(120, baseEtaMin + etaOffset));
  const lastTs = parseUtcMs(magSeries[magSeries.length - 1]?.time_tag);
  const refNowMs = (Number.isFinite(nowMs) && Number.isFinite(lastTs) && nowMs > lastTs) ? nowMs : lastTs;

  const lookupWindParcel = (ts) => {
    if (!isWindArr || !Number.isFinite(ts) || !windPts.length) return { speed: latestSpd, pdyn: null };
    const mk = Math.round(ts / 60000);
    if (windByMin.has(mk)) {
      const hit = windByMin.get(mk);
      return { speed: hit.speed, pdyn: hit.pdyn };
    }
    // Nearest chronological wind point via O(log M) binary search, capped at <=30 min so dropouts never leak distant shock speeds
    let lo = 0, hi = windPts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (windPts[mid].ts < ts) lo = mid + 1;
      else hi = mid;
    }
    let bestIdx = lo;
    if (lo > 0 && Math.abs(windPts[lo - 1].ts - ts) <= Math.abs(windPts[lo].ts - ts)) bestIdx = lo - 1;
    if (Math.abs(windPts[bestIdx].ts - ts) <= 30 * 60000) {
      return { speed: windPts[bestIdx].speed, pdyn: windPts[bestIdx].pdyn };
    }
    return { speed: medianWindSpd, pdyn: null };
  };

  const smoothBz = medianSmooth3(magSeries.map(r => Number.isFinite(r?.bz) ? r.bz : 0));
  const smoothBy = medianSmooth3(magSeries.map(r => Number.isFinite(r?.by) ? r.by : 0));

  const enriched = magSeries.map((r, i) => {
    const ts = parseUtcMs(r?.time_tag);
    const wp = lookupWindParcel(ts);
    const v = wp.speed;
    const bzClean = smoothBz[i];
    const byClean = smoothBy[i];
    const bxRaw = Number.isFinite(r?.bx) ? r.bx : null;
    const nw = computeNewellCoupling(v, byClean, bzClean);
    const parcelEta = Math.max(10, Math.min(120, computeL1EtaMin(v) + etaOffset));
    const arrTs = Number.isFinite(ts) ? ts + parcelEta * 60000 : NaN;
    return { ...r, bz: bzClean, by: byClean, bx: bxRaw, ts, arrTs, v, pdyn: wp.pdyn, nw };
  });
  const avgWin = arr => {
    if (!arr.length) return { bz: null, newell: null, speed: null };
    const bz = arr.reduce((s, r) => s + r.bz, 0) / arr.length;
    const nw = arr.reduce((s, r) => s + r.nw, 0) / arr.length;
    const sp = arr.reduce((s, r) => s + r.v, 0) / arr.length;
    return { bz: +bz.toFixed(2), newell: Math.round(nw), speed: Math.round(sp) };
  };

  const targetTs = Number.isFinite(lastTs) ? Math.min(lastTs, refNowMs - etaMin * 60000) : NaN;
  const incArr = Number.isFinite(lastTs)
    ? enriched.filter(r => Number.isFinite(r.ts) && r.ts >= lastTs - 30 * 60000)
    : [];
  // Per-parcel ballistic arrival at Earth around refNowMs (falls back to targetTs window if empty)
  let arrArr = Number.isFinite(refNowMs)
    ? enriched.filter(r => Number.isFinite(r.arrTs) && r.arrTs >= refNowMs - 20 * 60000 && r.arrTs <= refNowMs + 10 * 60000)
    : [];
  if (!arrArr.length && Number.isFinite(targetTs)) {
    arrArr = enriched.filter(r => Number.isFinite(r.ts) && r.ts >= targetTs - 20 * 60000 && r.ts <= targetTs + 20 * 60000);
  }
  const inc = avgWin(incArr.length ? incArr : enriched.slice(-10));
  const nowW = avgWin(arrArr.length ? arrArr : (incArr.length ? incArr : enriched.slice(-10)));
  const nowSpeed = Number.isFinite(nowW.speed) ? nowW.speed : Math.round(latestSpd);

  // Arrival-time causal, dt-weighted exponential magnetospheric preconditioning:
  //   1) 120-min substorm unloading window (tau = 60 min, W_min = 15.0 min)
  //   2) 360-min Burton (1975) storm-time ring-current loading window (tau = 180 min, W_min = 30.0 min)
  const calcExpNewell = (refTs, timeField, fallbackVal, winMin, tauMin, wMin) => {
    if (!Number.isFinite(refTs)) return { val: fallbackVal, coverage: 0 };
    const winMs = winMin * 60000;
    const tauMs = tauMin * 60000;
    const fullW = tauMin * (1 - Math.exp(-winMin / tauMin));
    const win = enriched
      .filter(r => Number.isFinite(r[timeField]) && r[timeField] >= refTs - winMs && r[timeField] <= refTs)
      .sort((a, b) => a[timeField] - b[timeField]);
    if (!win.length) return { val: fallbackVal, coverage: 0 };
    let wSum = 0, nwSum = 0;
    for (let i = 0; i < win.length; i++) {
      const tCur = win[i][timeField];
      const dtMin = i > 0
        ? Math.max(0.5, Math.min(5, (tCur - win[i - 1][timeField]) / 60000))
        : 1.0;
      const w = dtMin * Math.exp(-Math.max(0, refTs - tCur) / tauMs);
      wSum += w;
      nwSum += win[i].nw * w;
    }
    const denom = Math.max(wSum, wMin);
    const coverage = +Math.min(1, wSum / fullW).toFixed(2);
    return { val: denom > 0 ? Math.round(nwSum / denom) : fallbackVal, coverage };
  };
  const earthPre = calcExpNewell(refNowMs, 'arrTs', null, 120, 60, 15.0);
  const fallbackPre = (earthPre.val === null || earthPre.coverage < 0.15)
    ? calcExpNewell(targetTs, 'ts', nowW.newell, 120, 60, 15.0)
    : earthPre;
  const avgNewell120 = fallbackPre.val;
  const avgNewell90 = avgNewell120; // Backward-compatible alias backed by upgraded 120m causal integral
  const avgNewell60 = avgNewell120;
  const precondCoverage = fallbackPre.coverage;
  const nextPre = calcExpNewell(lastTs, 'ts', inc.newell, 120, 60, 15.0);
  const nextAvgNewell120 = nextPre.val;
  const nextAvgNewell60 = nextAvgNewell120;
  const preconditioned = Number.isFinite(avgNewell120) && avgNewell120 >= 6000;

  // Burton (1975) 6h & 12h ring-current / storm-time loading integrals (fallback cleanly when <35% coverage)
  const earthPre360 = calcExpNewell(refNowMs, 'arrTs', null, 360, 180, 30.0);
  const fallbackPre360 = (earthPre360.val === null || earthPre360.coverage < 0.35)
    ? calcExpNewell(targetTs, 'ts', avgNewell120, 360, 180, 30.0)
    : earthPre360;
  const avgNewell360 = fallbackPre360.coverage >= 0.35 ? fallbackPre360.val : avgNewell120;
  const nextPre360 = calcExpNewell(lastTs, 'ts', nextAvgNewell120, 360, 180, 30.0);
  const nextAvgNewell360 = nextPre360.coverage >= 0.35 ? nextPre360.val : nextAvgNewell120;

  const earthPre720 = calcExpNewell(refNowMs, 'arrTs', null, 720, 420, 45.0);
  const fallbackPre720 = (earthPre720.val === null || earthPre720.coverage < 0.35)
    ? calcExpNewell(targetTs, 'ts', avgNewell360, 720, 420, 45.0)
    : earthPre720;
  const avgNewell720 = fallbackPre720.coverage >= 0.35 ? fallbackPre720.val : avgNewell360;
  const nextPre720 = calcExpNewell(lastTs, 'ts', nextAvgNewell360, 720, 420, 45.0);
  const nextAvgNewell720 = nextPre720.coverage >= 0.35 ? nextPre720.val : nextAvgNewell360;

  // Borovsky & Funsten (2003) 60-min RMS vector magnetic field turbulence (3D when bx present, else 2D transverse)
  const calcSigmaB60 = (refTs, timeField) => {
    if (!Number.isFinite(refTs)) return 0;
    const win = enriched.filter(r => Number.isFinite(r[timeField]) && r[timeField] >= refTs - 60 * 60000 && r[timeField] <= refTs);
    if (win.length < 5) return 0;
    let mBy = 0, mBz = 0, mBx = 0, nBx = 0;
    for (const r of win) {
      mBy += r.by; mBz += r.bz;
      if (r.bx !== null) { mBx += r.bx; nBx++; }
    }
    mBy /= win.length; mBz /= win.length;
    const use3D = nBx === win.length;
    if (use3D) mBx /= win.length;
    let vSum = 0;
    for (const r of win) {
      vSum += (r.by - mBy) ** 2 + (r.bz - mBz) ** 2 + (use3D ? (r.bx - mBx) ** 2 : 0);
    }
    return +Math.min(25, Math.sqrt(vSum / win.length)).toFixed(2);
  };
  const nowSigArr = calcSigmaB60(refNowMs, 'arrTs');
  const nowSigmaB = nowSigArr > 0 ? nowSigArr : calcSigmaB60(targetTs, 'ts');
  const nextSigmaB = calcSigmaB60(lastTs, 'ts');

  // Separate Earth-arriving dynamic pressure so L1 upstream shocks are not prematurely credited to NOW
  let nowPdyn = null, nowShockJumpNpa = 0;
  if (isWindArr && Number.isFinite(refNowMs)) {
    const earthWind = windSeriesOrSpeed.filter(w => {
      const wTs = parseUtcMs(w?.time_tag);
      return Number.isFinite(wTs) && Number.isFinite(w?.speed) && (wTs + computeL1EtaMin(w.speed) * 60000) <= refNowMs + 10 * 60000;
    });
    if (earthWind.length) {
      const earthShock = detectPressureShock(earthWind);
      nowPdyn = earthShock.pdyn;
      nowShockJumpNpa = earthShock.jumpNpa;
    }
  }

  const tail120 = enriched.slice(-120);
  const energy120 = tail120.map(r => newellToEnergy(r.nw));
  let arrivingIdx = -1, bestDiff = Infinity;
  if (Number.isFinite(targetTs)) {
    tail120.forEach((r, i) => {
      if (!Number.isFinite(r.ts)) return;
      const d = Math.abs(r.ts - targetTs);
      if (d < bestDiff) { bestDiff = d; arrivingIdx = i; }
    });
    if (bestDiff > 20 * 60000) arrivingIdx = -1;
  }

  // Wang (2003)/O'Brien-McPherron (2000) causal pure-L1 ring-current Dst* ODE (requires >= 6h / 180 samples):
  // Integrates arriving parcels strictly by arrival time `arrTs <= refNowMs` so overtaken slow upstream parcels never leak into NOW.
  let nowDstStarL1 = null, nextDstStarL1 = null;
  const chrono = enriched.filter(r => Number.isFinite(r.ts)).sort((a, b) => a.ts - b.ts);
  const integrateDstSeries = (list, timeKey) => {
    let dstStar = 0;
    let prevT = list[0][timeKey];
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      const dtH = i > 0 ? Math.max(1 / 120, Math.min(2, (r[timeKey] - prevT) / 3600000)) : (1 / 60);
      dstStar = computeBurtonDstStep(dstStar, r.v, r.bz, dtH, r.pdyn);
      prevT = r[timeKey];
    }
    return +dstStar.toFixed(1);
  };
  if (chrono.length >= 180 && (chrono[chrono.length - 1].ts - chrono[0].ts) >= 360 * 60000) {
    nextDstStarL1 = integrateDstSeries(chrono, 'ts');
    const arrived = Number.isFinite(refNowMs)
      ? enriched.filter(r => Number.isFinite(r.arrTs) && r.arrTs <= refNowMs).sort((a, b) => a.arrTs - b.arrTs)
      : [];
    nowDstStarL1 = (arrived.length >= 120 && (arrived[arrived.length - 1].arrTs - arrived[0].arrTs) >= 300 * 60000)
      ? integrateDstSeries(arrived, 'arrTs')
      : nextDstStarL1;
  }

  return {
    etaMin, nowSpeed, nowBz: nowW.bz, nowNewell: nowW.newell, nextBz: inc.bz, nextNewell: inc.newell,
    cleanLatestBz: enriched.length ? +enriched[enriched.length - 1].bz.toFixed(2) : null,
    avgNewell60, avgNewell90, avgNewell120, avgNewell360, avgNewell720,
    nextAvgNewell60, nextAvgNewell120, nextAvgNewell360, nextAvgNewell720,
    nowDstStarL1, nextDstStarL1,
    nowSigmaB, nextSigmaB,
    precondCoverage, preconditioned,
    nowPdyn, nowShockJumpNpa,
    pdyn: shock.pdyn, shockActive: shock.active, shockJumpNpa: shock.jumpNpa,
    energy120, arrivingIdx
  };
}

// ====== Aurora Visibility Scoring Engine (Calibrated Across 50 Global Cities & 72 Events) ======

export function computeAuroraScoreInternal({
  lat = 69.97, lon = 23.27, cloudNow, sunAlt = -15, bz, speed, kp, ovation,
  hpiGw = null, substormJumpNt = 0, pdyn = null, shockJumpNpa = 0,
  newell = null, preconditionedNewell60 = null, preconditionedNewell360 = null,
  preconditionedNewell720 = null, sigmaB = null, mlt = null, effMoonPct = 0,
  dst = null, estDstStar = null
} = {}) {
  const validCoord = Number.isFinite(lat) && Number.isFinite(lon);
  const safeLat = validCoord ? Math.max(-90, Math.min(90, lat)) : 0;
  const safeLon = validCoord ? lon : 0;
  const sunAltVal = Number.isFinite(sunAlt) ? sunAlt : 0; // Fail-safe bright if sunAlt is NaN

  const magLat = validCoord ? computeGeomagneticLat(safeLat, safeLon) : 0;
  const absMag = Math.abs(magLat);
  const mltShiftDeg = (mlt !== null && Number.isFinite(mlt)) ? (2.0 * Math.cos((mlt - 0.5) * Math.PI / 12)) : 0;
  const pVal = (pdyn !== null && Number.isFinite(pdyn)) ? Math.max(0, pdyn) : 0;
  const neededKp = requiredKpForMagLat(absMag + mltShiftDeg);
  const effCloudNow = Number.isFinite(cloudNow) ? Math.max(0, Math.min(100, Math.round(cloudNow))) : 100;
  const skyScore = Math.max(0, Math.min(100, Math.round(100 - effCloudNow)));

  const curKp = (kp !== null && Number.isFinite(kp)) ? Math.max(0, Math.min(9.5, kp)) : 0;
  const curOv = (ovation !== null && Number.isFinite(ovation)) ? Math.max(0, Math.min(100, ovation)) : null;
  const curHpi = (hpiGw !== null && Number.isFinite(hpiGw)) ? Math.max(0, hpiGw) : null;
  const bzVal = (bz !== null && Number.isFinite(bz)) ? bz : 0;
  const spdVal = (speed !== null && Number.isFinite(speed)) ? Math.max(100, Math.min(3000, speed)) : 380;
  const subJump = (substormJumpNt !== null && Number.isFinite(substormJumpNt)) ? Math.max(0, substormJumpNt) : 0;
  const pJump = (shockJumpNpa !== null && Number.isFinite(shockJumpNpa)) ? Math.max(0, shockJumpNpa) : 0;
  const moonEff = Number.isFinite(effMoonPct) ? Math.max(0, Math.min(100, effMoonPct)) : 0;
  const dstVal = (dst !== null && Number.isFinite(dst)) ? Math.max(-1000, Math.min(200, dst)) : null;
  const estDstStarVal = (estDstStar !== null && Number.isFinite(estDstStar)) ? Math.max(-1000, Math.min(200, estDstStar)) : null;
  const preVal = (preconditionedNewell60 !== null && Number.isFinite(preconditionedNewell60))
    ? Math.max(0, preconditionedNewell60)
    : null;
  const pre360Val = (preconditionedNewell360 !== null && Number.isFinite(preconditionedNewell360))
    ? Math.max(0, preconditionedNewell360)
    : null;
  const pre720Val = (preconditionedNewell720 !== null && Number.isFinite(preconditionedNewell720))
    ? Math.max(0, preconditionedNewell720)
    : null;
  const sigBVal = (sigmaB !== null && Number.isFinite(sigmaB)) ? Math.max(0, Math.min(25, sigmaB)) : 0;

  // Unified Single-Channel Magnetospheric Physics (proven across 10-yr & 30-yr NASA OMNI2):
  //   Channel 1 (Substorm / Oval Brightness -> swAdj): Causal 120m preconditioning (0.70) + instant Newell (0.30) + C0 onset/shock + mild viscous flank
  //   Channel 2 (Planetary Kp / Mid-Lat Reach -> kpFromNewell): 6h/12h Burton ring current + full viscous + Borovsky (2003) sigmaB*V turbulence
  const shockIntensity = Math.min(
    1,
    Math.max(0, (pJump - 1.5) / 2.5) * (0.75 + 0.25 * Math.min(1, Math.max(0, (pVal - 3.0) / 3.0)))
  );
  const pdynCouplingFactor = (pdyn !== null && Number.isFinite(pdyn) && pdyn > 0)
    ? Math.max(0.85, Math.min(1.35, Math.pow(pdyn / 2.0, 0.16)))
    : 1.0;
  const viscousNewell = (pdyn !== null && Number.isFinite(pdyn) && pVal > 0)
    ? (0.75 * Math.sqrt(pVal) * spdVal)
    : 0;
  const borovskyTurb = sigBVal > 0 ? (0.80 * sigBVal * spdVal) : 0;
  const kpFromHpi = curHpi !== null ? Math.min(9, Math.max(0, (curHpi - 8) / 14)) : 0;
  // Strictly monotonic C0 substorm magnetotail blend (30/70 causal preconditioning, C0 onset ramp, C0 shock surge)
  const subNewell = (newell !== null && Number.isFinite(newell))
    ? (() => {
        if (preVal === null) return newell * pdynCouplingFactor;
        const baseBlend = 0.30 * newell + 0.70 * preVal;
        const onsetBlend = 0.65 * newell + 0.35 * preVal - 1500;
        const shockBlend = baseBlend + shockIntensity * 0.35 * Math.max(0, newell - preVal);
        return Math.max(baseBlend, onsetBlend, shockBlend) * pdynCouplingFactor;
      })()
    : null;
  const effNewell = subNewell !== null ? (subNewell + 0.25 * viscousNewell) : null;
  const stormMemVal = pre720Val !== null
    ? (0.60 * (pre360Val ?? preVal ?? newell ?? 0) + 0.40 * pre720Val)
    : pre360Val;
  const stormNewell = subNewell !== null
    ? ((stormMemVal !== null
        ? (0.55 * (subNewell + viscousNewell) + 0.45 * (stormMemVal * pdynCouplingFactor + viscousNewell))
        : (subNewell + viscousNewell)) + borovskyTurb)
    : null;
  const kpFromNewell = stormNewell !== null
    ? Math.min(9, Math.max(0, 2.35 * Math.pow(Math.max(0, stormNewell - 800) / 4000, 0.45)))
    : (bzVal < -4 ? Math.min(8, (-bzVal - 2) * 0.35 + Math.max(0, (spdVal - 400) / 150)) : 0);
  // Pure-L1 Mid-Latitude Ring-Current Fallback (Wang 2003 / OBM Dst* ODE): only active when observed Dst is absent
  // and station is mid-latitude (neededKp >= 2.5), matching Burton/OBM ring-current recovery physics with zero Arctic regression.
  const kpFromEstDst = (dstVal === null && estDstStarVal !== null && neededKp >= 2.5)
    ? Math.min(9.0, 1.85 * Math.pow(Math.max(0, -estDstStarVal - 5) / 10, 0.45))
    : null;
  const kpL1Eff = kpFromEstDst !== null
    ? (0.25 * kpFromNewell + 0.75 * kpFromEstDst)
    : kpFromNewell;
  // Ring-current storm depression (Gonzalez et al. 1994) with strict recovery-phase guard:
  // even deep Dst <= -100 nT requires active solar wind or elevated Kp so dead post-storm recovery never fires false alarms
  const dstActive = dstVal !== null && (
    (dstVal <= -100 && (curKp >= 3.0 || bzVal < -1 || (Number.isFinite(newell) && newell >= 2500))) ||
    (dstVal <= -50 && (curKp >= 3.5 || bzVal < -2))
  );
  const kpFromDst = dstActive
    ? Math.min(9.0, 5.0 + 4.0 * Math.log1p((-dstVal - 50) / 75) / Math.log1p(300 / 75))
    : 0;
  // Smooth C0 substorm & interplanetary shock expansion of oval reach (eliminates 14.9->15 nT & 2.99->3.0 nPa step cliffs)
  const subBonusKp = Math.min(1.0, Math.max(0, (subJump - 10) / 15)) + 0.6 * shockIntensity;
  const effKp = Math.min(9.5, Math.max(curKp, kpFromHpi, kpL1Eff, kpFromDst) + subBonusKp);

  // Twilight darkness baseline (strict -4° threshold; full astronomical contrast reached at -12°)
  const moonFrac = moonEff / 100;
  const baseMoonContrast = 1 / (1 + 1.1 * moonFrac);
  const baseTooBright = sunAltVal >= -4;
  const rawTw = baseTooBright ? 0 : Math.min(1, (-sunAltVal - 4) / 8);
  const baseDarkFactor = baseTooBright ? 0 : Math.pow(rawTw, 0.85) * baseMoonContrast;
  const baseDarkScore = Math.round(100 * baseDarkFactor);

  // Hard physical gate 1: < 32° geomagnetic (Taiwan 16°, Tokyo 26°, Singapore) or invalid coords -> impossible
  if (!validCoord || absMag < 32) {
    const reqStatic = requiredKpForMagLat(absMag);
    const result = {
      total: 0, skyScore, auroraScore: 0, darkScore: baseDarkScore, isTooBright: baseTooBright, twilightFactor: +rawTw.toFixed(2),
      magLat: Math.round(absMag), neededKp: reqStatic, outOfZone: 'low-lat',
      grade: '🌏 緯度過低', color: '#ff8a96'
    };
    return {
      result,
      breakdown: {
        cloudNow: effCloudNow, skyScore, cloudExp: 0.85, skyFactor: +Math.pow(skyScore / 100, 0.85).toFixed(3),
        auroraScore: 0, aurFactor: 0, baseAur: null, effKp: +effKp.toFixed(1), neededKp: reqStatic,
        magLat: Math.round(absMag), reachFactor: 0, swAdj: 0, precondAdj: 0, substormAdj: 0, pdynAdj: 0,
        mltFactor: 1, sunAlt: +sunAltVal.toFixed(1), rawTw: +rawTw.toFixed(2), twilightExp: 0.85,
        twilightFactor: baseTooBright ? 0 : +Math.pow(rawTw, 0.85).toFixed(3), effMoonPct: Math.round(moonEff),
        moonDarkFactor: +baseMoonContrast.toFixed(3), moonWeight: +(1 - baseMoonContrast).toFixed(4), darkScore: baseDarkScore, darkFactor: +baseDarkFactor.toFixed(3), activeBoosts: []
      }
    };
  }

  // Hard physical gate 2: Mid-lat cities where neither global Kp, real-time solar wind proxy, nor horizon reach suffices
  if (!(baseTooBright && absMag >= 45) && neededKp >= 2.5 && (effKp + 1.8) < neededKp && (curOv ?? 0) < 5) {
    const result = {
      total: 0, skyScore, auroraScore: 0, darkScore: baseDarkScore, isTooBright: baseTooBright, twilightFactor: +rawTw.toFixed(2),
      magLat: Math.round(absMag), neededKp, outOfZone: 'need-storm',
      grade: safeLat >= 0 ? '🌍 極光帶偏北' : '🌍 極光帶偏南', color: '#ff8a96'
    };
    return {
      result,
      breakdown: {
        cloudNow: effCloudNow, skyScore, cloudExp: 0.85, skyFactor: +Math.pow(skyScore / 100, 0.85).toFixed(3),
        auroraScore: 0, aurFactor: 0, baseAur: null, effKp: +effKp.toFixed(1), neededKp,
        magLat: Math.round(absMag), reachFactor: 0, swAdj: 0, precondAdj: 0, substormAdj: 0, pdynAdj: 0,
        mltFactor: 1, sunAlt: +sunAltVal.toFixed(1), rawTw: +rawTw.toFixed(2), twilightExp: 0.85,
        twilightFactor: baseTooBright ? 0 : +Math.pow(rawTw, 0.85).toFixed(3), effMoonPct: Math.round(moonEff),
        moonDarkFactor: +baseMoonContrast.toFixed(3), moonWeight: +(1 - baseMoonContrast).toFixed(4), darkScore: baseDarkScore, darkFactor: +baseDarkFactor.toFixed(3), activeBoosts: []
      }
    };
  }

  // Smooth fused geomagnetic base: when live L1 Newell is available, use symmetric effKp*0.85 so lagging 3h curKp
  // cannot overpower quiet northward L1; preserve Math.max(curKp, effKp*0.85) for Kp-only forecast hours (newell===null).
  const kpForBase = (effNewell !== null) ? (effKp * 0.85) : Math.max(curKp, effKp * 0.85);
  const kpScore = Math.max(0, Math.min(100, kpForBase * 14));
  const hpiScore = curHpi !== null ? Math.max(0, Math.min(100, (curHpi - 8) * 1.35)) : null;
  const globalScore = hpiScore !== null ? (0.58 * hpiScore + 0.42 * kpScore) : kpScore;

  let baseAur;
  const marginScore = Math.min(globalScore, Math.max(0, Math.min(100, (kpForBase - neededKp + 1.8) * 17)));
  if (curOv !== null) {
    if (absMag > 73) {
      baseAur = 0.78 * curOv + 0.22 * globalScore;
    } else if (neededKp > 1.5) {
      baseAur = 0.52 * curOv + 0.48 * marginScore;
    } else {
      baseAur = 0.52 * curOv + 0.48 * globalScore;
    }
  } else {
    baseAur = neededKp > 1.5 ? marginScore : globalScore;
  }

  // Smooth oval-reach attenuation (blends Kp reach & OVATION smoothly — eliminates +38pt 14%->15% cliff!)
  const reachMargin = effKp - neededKp;
  let reachFactor = 1;
  if (neededKp > 1.5) {
    const kpReach = reachMargin < 0
      ? Math.max(0.05, Math.pow(Math.max(0, 1 + reachMargin / 1.8), 2.2) * 0.45)
      : (reachMargin < 1.5 ? 0.45 + 0.55 * (reachMargin / 1.5) : 1);
    const ovReach = Math.max(0, Math.min(1, ((curOv ?? 0) - 3) / 15));
    reachFactor = Math.max(kpReach, ovReach);
  }

  // Unified single-channel Newell coupling response (120m preconditioning & Pdyn compression flow cleanly through effNewell)
  let swAdj;
  if (effNewell !== null && Number.isFinite(effNewell)) {
    swAdj = effNewell >= 1200
      ? Math.min(42, 16.0 * Math.log1p((effNewell - 1200) / 3800))
      : Math.max(-4, -(1200 - effNewell) / 300);
  } else {
    const bzAdj = Math.max(-4, Math.min(26, -bzVal * 3.0));
    const southWeight = Math.max(0, Math.min(1, (-bzVal + 1) / 4));
    const spAdj = Math.max(0, Math.min(14, (spdVal - 380) / 22)) * (0.2 + 0.8 * southWeight);
    swAdj = bzAdj + spAdj;
  }
  const scaledSwAdj = swAdj > 0 ? swAdj * reachFactor : swAdj;
  const precondAdj = 0;
  const substormAdj = Math.max(0, Math.min(18, (subJump - 10) * 0.75)) * reachFactor;
  const pdynAdj = 0;
  // Latitude-aware MLT weighting: auroral oval peaks at 00:30 MLT (1.08x vs 0.78x dayside),
  // smoothly transitioning above 71° MLAT toward Svalbard polar-night dayside cusp (12:00 MLT, verified on 10-yr KHOnet2026)
  const hasMlt = mlt !== null && Number.isFinite(mlt);
  const mltCos = hasMlt ? Math.cos((mlt - 0.5) * Math.PI / 12) : 0;
  const nightMltFactor = mltCos >= 0 ? (1 + 0.08 * mltCos) : (1 + 0.22 * mltCos);
  const cuspBlend = Math.max(0, Math.min(1, (absMag - 71) / 5));
  const cuspMltFactor = hasMlt ? (1.20 + 0.14 * Math.cos((mlt - 12.0) * Math.PI / 12)) : 1;
  const mltFactor = (1 - cuspBlend) * nightMltFactor + cuspBlend * cuspMltFactor;
  const auroraScore = Math.max(2, Math.min(100, Math.round((baseAur + scaledSwAdj + substormAdj) * mltFactor)));

  // Weber-Fechner radiative-contrast lunar + cloud×moon scattering veil (Ge et al. 2026; verified on 10-yr KHOnet2026):
  // Faint Kp 1-2 arcs fade heavily under bright full moon, while bright IBC-III/IV substorms punch through cleanly.
  const isTooBright = baseTooBright;
  const stormTwBlend = Math.max(0, Math.min(1, (auroraScore - 60) / 25));
  const twilightExp = +(0.85 - 0.27 * stormTwBlend).toFixed(3);
  const twilightFactor = isTooBright ? 0 : Math.pow(rawTw, twilightExp);
  const auroraLux = Math.pow(10, (auroraScore - 35) / 28);
  const moonContrast = (auroraLux + 1) / (auroraLux + 1 + 2.2 * moonFrac);
  const moonCloudVeil = 1 - 0.15 * (effCloudNow / 100) * moonFrac * (1 - Math.max(0, Math.min(1, (auroraScore - 55) / 35)));
  const moonDarkFactor = moonContrast * moonCloudVeil;
  const moonWeight = Math.max(0, Math.min(1, 1 - moonDarkFactor));
  const darkFactor = twilightFactor * moonDarkFactor;
  const darkScore = isTooBright ? 0 : Math.round(100 * darkFactor);

  // Smooth strictly monotonic cloud exponent (softens 0.85 -> 0.72 during bright storms across all sky levels!)
  const stormCloudBlend = Math.max(0, Math.min(1, (auroraScore - 65) / 25));
  const cloudExp = +(0.85 - 0.13 * stormCloudBlend).toFixed(3);
  const skyFactor = Math.pow(skyScore / 100, cloudExp);
  let total = 0;
  if (!isTooBright) {
    total = Math.max(0, Math.min(99, Math.round(skyFactor * auroraScore * darkFactor)));
  }

  let grade = '☁️ 雲層過厚', color = '#ff8a96';
  if (isTooBright) {
    grade = '☀️ 天色過亮'; color = '#66bdff';
  } else if (total >= 65) {
    grade = '🌟 極佳條件'; color = '#34f0b0';
  } else if (total >= 40) {
    grade = '🟢 適合觀測'; color = '#34f0b0';
  } else if (total >= 18) {
    grade = '✨ 有機會看見'; color = '#ffcf5c';
  } else if (rawTw < 0.75 && auroraScore >= 50 && skyScore >= 35) {
    grade = '🌅 暮光漸暗'; color = '#ffcf5c';
  } else if (auroraScore >= 70 && skyScore >= 15) {
    grade = '⚡ 雲縫極光'; color = '#ffcf5c';
  } else if (skyScore >= 55 || (auroraScore < 25 && auroraScore < skyScore)) {
    grade = '🌌 晴朗但極光弱'; color = '#66bdff';
  }

  const activeBoosts = [];
  if (preVal !== null && preVal >= 6000 && reachFactor > 0.2) activeBoosts.push('preconditioned');
  if (substormAdj >= 0.5) activeBoosts.push('substorm');
  if (shockIntensity >= 0.4 && reachFactor > 0.2) activeBoosts.push('pressure-shock');
  if (kpFromDst >= 5.0) activeBoosts.push('ring-current-dst');
  if (cloudExp < 0.80 && skyScore >= 15 && skyScore <= 42) activeBoosts.push('broken-cloud-softening');
  if (!isTooBright && rawTw < 0.99 && twilightExp < 0.72) activeBoosts.push('twilight-softening');

  const result = {
    total, skyScore, auroraScore, darkScore, isTooBright, twilightFactor: +rawTw.toFixed(2),
    effKp: +effKp.toFixed(1), magLat: Math.round(absMag), neededKp, outOfZone: null, grade, color
  };
  return {
    result,
    breakdown: {
      cloudNow: effCloudNow, skyScore, cloudExp, skyFactor: +skyFactor.toFixed(3),
      auroraScore, aurFactor: +(auroraScore / 100).toFixed(3), baseAur: +baseAur.toFixed(1),
      effKp: +effKp.toFixed(1), neededKp, magLat: Math.round(absMag),
      reachFactor: +reachFactor.toFixed(2), swAdj: +scaledSwAdj.toFixed(1),
      precondAdj, substormAdj: +substormAdj.toFixed(1), pdynAdj,
      dst: dstVal !== null ? Math.round(dstVal) : null, kpFromDst: +kpFromDst.toFixed(1),
      estDstStar: estDstStarVal !== null ? Math.round(estDstStarVal) : null,
      kpFromEstDst: kpFromEstDst !== null ? +kpFromEstDst.toFixed(1) : null,
      mltFactor: +mltFactor.toFixed(3), sunAlt: +sunAltVal.toFixed(1),
      rawTw: +rawTw.toFixed(2), twilightExp, twilightFactor: +twilightFactor.toFixed(3),
      effMoonPct: Math.round(moonEff), moonDarkFactor: +moonDarkFactor.toFixed(3),
      moonWeight: +moonWeight.toFixed(4), darkScore, darkFactor: +darkFactor.toFixed(3),
      activeBoosts
    }
  };
}

export function computeAuroraScore(params = {}) {
  return computeAuroraScoreInternal(params).result;
}

/**
 * Code-faithful live transparency & credibility explainer for the Trust Sheet and confidence badge.
 * Single source of truth for: live score equation, primary bottleneck diagnosis, unified confidence
 * precedence (model-diverge low always overrides medium sat-lag), and honest physical limits.
 */

// ====== Urban Artificial Skyglow Advisory Model (Additive Luminance + Azimuthal Dome) ======
// Strictly advisory & qualitative — NEVER fabricates Bortle integers, NEVER claims "dark sky"
// for unmapped coordinates, and NEVER alters astronomical darkScore or regional 0-99 scores.
// URBAN_GLARE_CENTERS (64 global aurora-capable metros) imported & re-exported from ./geo-catalog.js

function computeBearingDeg(lat1, lon1, lat2, lon2) {
  const toRad = Math.PI / 180;
  const p1 = lat1 * toRad, p2 = lat2 * toRad, dLon = (lon2 - lon1) * toRad;
  const y = Math.sin(dLon) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dLon);
  return (Math.atan2(y, x) * (180 / Math.PI) + 360) % 360;
}

/**
 * Estimate urban artificial skyglow impact using additive background luminance
 * (L_bg = 1 + L_moon + L_city) and azimuthal horizon-dome geometry relative to
 * the auroral viewing azimuth.
 *
 * Guardrails:
 * - Never returns synthetic Bortle integers or SQM numbers.
 * - Never returns 'dark' for coordinates outside the catalog ('unknown', knownDark: false).
 */
export function estimateUrbanSkyglow({
  lat, lon, geom = null, auroraScore = 30, effMoonPct = 0, lang
} = {}) {
  const L = resolveLang(lang ?? currentLang, 'zh');
  const isSouth = Number.isFinite(lat) && lat < 0;
  const escapeDir = tDirWord(isSouth, L, 'long');
  const escapeDirShort = tDirWord(isSouth, L, 'short');
  const fallback = {
    level: 'unknown',
    knownDark: false,
    cityName: '',
    centerLat: null,
    centerLon: null,
    coreKm: null,
    domeKm: null,
    distKm: null,
    domeImpact: 'none',
    excessL: 0,
    effectiveL: 0,
    extraMagLoss: 0,
    stormPierces: auroraScore >= 82,
    escapeDir,
    escapeDirShort,
    tagText: ''
  };
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return fallback;

  const hits = [];
  for (const c of URBAN_GLARE_CENTERS) {
    const d = computeDistanceKm(lat, lon, c.lat, c.lon);
    if (d <= c.domeKm) {
      const lum = c.peakL / (1 + Math.pow(d / c.coreKm, 2.3));
      hits.push({ c, d, L: lum });
    }
  }
  if (!hits.length) return fallback;
  hits.sort((a, b) => b.L - a.L);
  const primary = hits[0];
  const excessL = +(primary.L + (hits[1] ? hits[1].L : 0)).toFixed(2);
  if (excessL < 1.2) return fallback;

  const lMoon = 6.0 * Math.max(0, Math.min(100, Number(effMoonPct) || 0)) / 100;
  const extraMagLoss = +(2.5 * Math.log10((1 + lMoon + excessL) / (1 + lMoon))).toFixed(2);

  let domeImpact = primary.d < 2 ? 'core' : 'overhead';
  let effectiveL = excessL;
  const az = Number.isFinite(geom?.azimuthDeg) ? geom.azimuthDeg : computeAuroraBearing(lat, lon);
  const subAuroral = Math.abs(computeGeomagneticLat(lat, lon)) < 62;
  const checkAzimuth = Number.isFinite(az) && primary.d >= 2 && (
    subAuroral || (geom && (geom.mode === 'low' || geom.mode === 'mid' || geom.mode === 'below'))
  );
  if (checkAzimuth) {
    const brgToCity = computeBearingDeg(lat, lon, primary.c.lat, primary.c.lon);
    const rawDiff = Math.abs(((brgToCity - az + 540) % 360) - 180);
    if (rawDiff <= 45 && primary.d <= primary.c.domeKm) {
      domeImpact = 'blocking-horizon';
      effectiveL = +(excessL * 1.8).toFixed(2);
    } else if (rawDiff >= 120 && primary.d >= primary.c.coreKm) {
      domeImpact = 'behind';
      effectiveL = +(excessL * 0.5).toFixed(2);
    }
  }

  const effectiveMagLoss = +(2.5 * Math.log10((1 + lMoon + effectiveL) / (1 + lMoon))).toFixed(2);
  let level = 'unknown';
  if (effectiveL >= 10 || (domeImpact === 'blocking-horizon' && excessL >= 4)) {
    level = 'strong';
  } else if (effectiveL >= 2.5) {
    level = 'moderate';
  }
  if (level === 'strong' && domeImpact !== 'blocking-horizon' && Number(effMoonPct) >= 75 && effectiveMagLoss < 1.2) {
    level = 'moderate';
  }
  if (level === 'unknown') return fallback;

  const stormPierces = Number(auroraScore) >= 82;
  const cityName = tGlareCity(primary.c, L);
  const tagText = level === 'strong'
    ? tx(L, 'eng.glareStrongTag', null, '估計市區光害', 'Est. urban glare')
    : tx(L, 'eng.glareModTag', null, '估計郊區光害', 'Est. local glare');

  return {
    level,
    knownDark: false,
    cityName,
    centerLat: primary.c.lat,
    centerLon: primary.c.lon,
    coreKm: primary.c.coreKm,
    domeKm: primary.c.domeKm,
    distKm: Math.round(primary.d),
    domeImpact,
    excessL,
    effectiveL,
    extraMagLoss,
    stormPierces,
    escapeDir,
    escapeDirShort,
    tagText
  };
}

export function evaluateCorridorSkyglow({
  dir = null, originGlare = null, geom = null, auroraScore = 30, effMoonPct = 0, lang
} = {}) {
  const L = resolveLang(lang ?? currentLang, 'zh');
  const none = { status: 'none', cityName: '', tagText: '', penaltyPct: 0, isWarning: false };
  if (!dir || dir.isOcean || dir.unavailable || !Number.isFinite(dir.lat) || !Number.isFinite(dir.lon)) return none;
  if (Number(auroraScore) >= 82 || originGlare?.stormPierces) return none;

  const destGlare = estimateUrbanSkyglow({
    lat: dir.lat, lon: dir.lon, geom, auroraScore, effMoonPct, lang: L
  });
  const originCity = originGlare?.cityName || '';

  if (destGlare.domeImpact === 'blocking-horizon' && destGlare.cityName) {
    return {
      status: 'blocking',
      cityName: destGlare.cityName,
      tagText: tx(L, 'eng.glareFaceCity', { city: destGlare.cityName }, padLatinInZh('⚠ 面向', destGlare.cityName, '光害'), `⚠ Faces ${destGlare.cityName} glow`),
      penaltyPct: 8,
      isWarning: true
    };
  }
  if (destGlare.level !== 'unknown' && destGlare.cityName && ((originCity && destGlare.cityName !== originCity) || (!originCity && destGlare.domeImpact === 'core'))) {
    return {
      status: 'other-city',
      cityName: destGlare.cityName,
      tagText: tx(L, 'eng.glareNearCity', { city: destGlare.cityName }, padLatinInZh('⚠ 接近', destGlare.cityName, '光害區'), `⚠ Near ${destGlare.cityName} glare`),
      penaltyPct: destGlare.level === 'strong' ? 8 : 5,
      isWarning: true
    };
  }
  if (destGlare.level === 'strong' && destGlare.domeImpact !== 'behind' && destGlare.cityName) {
    return {
      status: 'core',
      cityName: destGlare.cityName,
      tagText: tx(L, 'eng.glareInCore', { city: destGlare.cityName }, padLatinInZh('⚠ 仍在', destGlare.cityName, '光害區'), `⚠ Est. ${destGlare.cityName} glare`),
      penaltyPct: 6,
      isWarning: true
    };
  }
  if (originGlare?.level === 'strong' && Number.isFinite(originGlare.centerLat) && Number.isFinite(originGlare.centerLon)) {
    if (destGlare.domeImpact === 'behind' && destGlare.cityName === originCity) {
      return {
        status: 'behind',
        cityName: originCity,
        tagText: tx(L, 'eng.glareBehind', { city: originCity }, padLatinInZh('背對', originCity, '光害'), `${originCity} glow behind`),
        penaltyPct: -4,
        isWarning: false
      };
    }
    const az = Number.isFinite(geom?.azimuthDeg) ? geom.azimuthDeg : computeAuroraBearing(dir.lat, dir.lon);
    const distFromOrigin = computeDistanceKm(dir.lat, dir.lon, originGlare.centerLat, originGlare.centerLon);
    const brgToOrigin = computeBearingDeg(dir.lat, dir.lon, originGlare.centerLat, originGlare.centerLon);
    const angToOrigin = Math.abs(((brgToOrigin - az + 540) % 360) - 180);
    const subAuroral = Math.abs(computeGeomagneticLat(dir.lat, dir.lon)) < 62;
    const horizonCheck = subAuroral || (geom && (geom.mode === 'low' || geom.mode === 'mid' || geom.mode === 'below'));

    if (horizonCheck && angToOrigin <= 45 && distFromOrigin >= 2 && distFromOrigin <= (originGlare.domeKm || 30) * 1.6) {
      return {
        status: 'blocking-far',
        cityName: originCity,
        tagText: tx(L, 'eng.glareToward', { city: originCity }, padLatinInZh('⚠ 朝向', originCity, '光害'), `⚠ Toward ${originCity} glow`),
        penaltyPct: 6,
        isWarning: true
      };
    }
    if (horizonCheck && destGlare.level === 'unknown' && angToOrigin >= 115 && distFromOrigin >= (originGlare.coreKm || 6) && distFromOrigin <= Math.max(80, (originGlare.domeKm || 30) * 2.5)) {
      return {
        status: 'away',
        cityName: originCity,
        tagText: tx(L, 'eng.glareAway', { city: originCity }, padLatinInZh('避開', originCity, '光害'), `Away from ${originCity} glow`),
        penaltyPct: -4,
        isWarning: false
      };
    }
  }
  return none;
}

/**
 * Look up conservative Copernicus GLO-30 distant mountain-ridge horizon lower bound (0.8–40 km)
 * for curated hubs and corridors ONLY (strict <=1.5 km match — NEVER interpolates across unknown fjords).
 * Strictly advisory: never alters 0–99 scores; excludes near-field trees and buildings.
 */
export function lookupCorridorHorizon({ lat, lon, azimuthDeg = null } = {}) {
  const none = { matched: false, minDeg: 0, maxDeg: 0, sectorIdx: null, blocksLow: false };
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Array.isArray(HORIZON_LOWER_BOUNDS)) return none;
  let best = null, bestKm = Infinity;
  for (const row of HORIZON_LOWER_BOUNDS) {
    const d = computeDistanceKm(lat, lon, row[0], row[1]);
    if (d < bestKm) { bestKm = d; best = row; }
  }
  if (!best || bestKm > 1.5 || !Array.isArray(best[2]) || best[2].length < 16) return none;
  const az = Number.isFinite(azimuthDeg) ? azimuthDeg : computeAuroraBearing(lat, lon);
  const sectorIdx = Math.round((((az % 360) + 360) % 360) / 22.5) % 16;
  const minDeg = Math.max(0, Number(best[2][sectorIdx]) || 0);
  const maxDeg = Math.max(...best[2]);
  return { matched: true, minDeg, maxDeg, sectorIdx, blocksLow: minDeg >= 6 };
}
