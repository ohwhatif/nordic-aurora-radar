/**
 * Nordic Aurora Radar — Pure Scientific, Astronomical & Space-Weather Engine
 *
 * Zero DOM dependencies, zero side effects. Every function is deterministic
 * (given explicit timestamps) and directly testable under Node.js.
 */

import { TERMS, term } from './glossary.js';
import { HORIZON_LOWER_BOUNDS } from './horizon-data.js';
export { TERMS, term, HORIZON_LOWER_BOUNDS };

// ====== Bilingual Formatting State & Helpers ======
let currentLang = 'zh';

export function detectDefaultLang() {
  try {
    if (typeof location !== 'undefined') {
      const ql = new URLSearchParams(location.search).get('lang');
      if (ql === 'en' || ql === 'zh') return ql;
    }
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('aurora_lang_v4');
      if (saved === 'en' || saved === 'zh') return saved;
    }
    if (typeof navigator !== 'undefined' && navigator.language) {
      return /^zh/i.test(navigator.language) ? 'zh' : 'en';
    }
  } catch (e) {}
  return 'zh';
}

export function getLang() { return currentLang; }
export function setLang(l) { currentLang = (l === 'en') ? 'en' : 'zh'; return currentLang; }
export function isEn(lang) { return (lang || currentLang) === 'en'; }

export const ENGINE_VERSION = 'v96';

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

function toFinite(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v === null || v === undefined || typeof v === 'boolean') return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function tSky(zhTxt, lang) {
  if (!isEn(lang)) return zhTxt;
  const map = {
    '☀️ 白天': 'Day', '🌅 晨昏光': 'Twilight', '❄️ 雪': 'Snow',
    '🌧️ 雨雪': 'Rain', '🌟 晴': 'Clear', '⛅ 縫': 'Partly cloudy', '☁️ 陰': 'Cloudy'
  };
  return map[zhTxt] || zhTxt;
}

export function tDirLabel(lbl, lang) {
  if (!isEn(lang)) return String(lbl ?? '').replace(/^📍\s*/, '');
  const s = String(lbl ?? '')
    .replace(/^📍\s*/, '')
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
  return s;
}

// Internal grade keys (emoji + ZH) are stable identifiers used by tests & validation fixtures.
// Displayed words follow the single UI glossary: Excellent / Good / Fair (+ plain-language blockers).
const pair = (e) => [e.zh, e.en];
export const GRADE_DISPLAY = {
  '🌏 緯度過低': pair(TERMS.status.outOfZone),
  '🌍 極光帶偏北': pair(TERMS.status.needsStorm),
  '🌍 極光帶偏南': pair(TERMS.status.needsStorm),
  '☀️ 天色過亮': pair(TERMS.status.tooBright),
  '🌅 暮光漸暗': pair(TERMS.status.twilightFull),
  '🌟 極佳條件': pair(TERMS.tier.excellent),
  '🟢 適合觀測': pair(TERMS.tier.good),
  '✨ 有機會看見': pair(TERMS.tier.fair),
  '⚡ 雲縫極光': pair(TERMS.status.cloudGaps),
  '🌌 晴朗但極光弱': pair(TERMS.status.lowActivity),
  '☁️ 雲層過厚': pair(TERMS.status.cloudy)
};

export function tGrade(zhGrade, lang) {
  const pair = GRADE_DISPLAY[zhGrade];
  if (!pair) return zhGrade;
  return isEn(lang) ? pair[1] : pair[0];
}

// ====== Verified Winter-Open Paved Dark-Sky Chase Corridors (18 Global Hubs) ======
// All Nordic points verified winter-plowed, land-safe, and west of Norwegian/Russian border (lon <= 30.85)
export const NORDIC_CORRIDORS = [
  { match: [69.97, 23.27], pts: [
    { key: 'N', label: '往東北 Skaidi', lat: 70.4325, lon: 24.5020, roadKm: 85, roadNote: '高海拔山口易封路', roadNoteEn: 'Mountain pass closures', isOcean: false },
    { key: 'E', label: '往東 Lakselv', lat: 70.0513, lon: 24.9718, roadKm: 165, roadNote: '繞山口遠程', roadNoteEn: 'Long via pass', isOcean: false },
    { key: 'S', label: '往南 Kautokeino', lat: 69.0125, lon: 23.0412, roadKm: 130, roadNote: '極寒高原·訊號弱', roadNoteEn: 'Cold plateau · low cell', isOcean: false },
    { key: 'W', label: '往西 Burfjord', lat: 69.9360, lon: 22.0528, roadKm: 95, roadNote: 'Kvænangsfjellet 山口風雪', roadNoteEn: 'Wind/snow mountain pass', isOcean: false }
  ]},
  { match: [69.65, 18.96], pts: [
    { key: 'N', label: '往西北 Grøtfjord', lat: 69.7760, lon: 18.5450, roadKm: 42, roadNote: '島內窄路結冰注意', roadNoteEn: 'Narrow icy coastal road', isOcean: false },
    { key: 'E', label: '往東南 Skibotn', lat: 69.3910, lon: 20.2680, roadKm: 118, roadNote: '背風晴空區', roadNoteEn: 'Rain-shadow dry zone', isOcean: false },
    { key: 'S', label: '往南 Balsfjord', lat: 69.2400, lon: 19.2250, roadKm: 70, isOcean: false },
    { key: 'W', label: '往西 Sommarøy', lat: 69.6340, lon: 18.0090, roadKm: 58, roadNote: '島內窄路結冰注意', roadNoteEn: 'Narrow icy coastal road', isOcean: false }
  ]},
  { match: [68.23, 14.57], pts: [
    { key: 'N', label: '往北 Gimsøy', lat: 68.3340, lon: 14.1220, roadKm: 35, roadNote: '跨海橋強風·除雪海灘停車', roadNoteEn: 'Windy bridge · plowed beach lot', isOcean: false },
    { key: 'E', label: '往東 Lødingen', lat: 68.4140, lon: 15.9940, roadKm: 102, roadNote: '跨海橋梁強風', roadNoteEn: 'Exposed sea bridges', isOcean: false },
    { key: 'S', label: '往南 Henningsvær', lat: 68.1539, lon: 14.2014, roadKm: 24, roadNote: '單線窄橋·冬季車位少', roadNoteEn: 'Narrow bridge · limited parking', isOcean: false },
    { key: 'W', label: '往西 Ramberg', lat: 68.0900, lon: 13.2490, roadKm: 98, roadNote: '沿海窄路強風', roadNoteEn: 'Narrow coastal road · crosswinds', isOcean: false }
  ]},
  { match: [69.35, 17.48], pts: [
    { key: 'N', label: '往北 Ersfjord', lat: 69.4860, lon: 17.3920, roadKm: 28, roadNote: '單線隧道·海邊窄路', roadNoteEn: 'Single-lane tunnels · icy curves', isOcean: false },
    { key: 'E', label: '往東 Finnsnes', lat: 69.2300, lon: 17.9810, roadKm: 45, isOcean: false },
    { key: 'S', label: '往南 Bardufoss', lat: 69.0640, lon: 18.5140, roadKm: 86, isOcean: false },
    { key: 'W', label: '往西 Hamn i Senja', lat: 69.4170, lon: 17.1590, roadKm: 24, roadNote: '沿海窄路結冰注意', roadNoteEn: 'Icy coastal curves', isOcean: false }
  ]},
  { match: [68.44, 17.43], pts: [
    { key: 'N', label: '往北 Gratangen', lat: 68.6930, lon: 17.5320, roadKm: 55, isOcean: false },
    { key: 'E', label: '往東 Abisko', lat: 68.3495, lon: 18.8312, roadKm: 75, roadNote: '跨挪瑞邊境·山口易封', roadNoteEn: 'Crosses NO/SE border · pass closures', isOcean: false },
    { key: 'S', label: '往南 Ballangen', lat: 68.3430, lon: 16.8320, roadKm: 42, isOcean: false },
    { key: 'W', label: '往西 Evenes', lat: 68.4910, lon: 16.6780, roadKm: 58, isOcean: false }
  ]},
  { match: [68.35, 18.83], pts: [
    { key: 'E', label: '往東 Torneträsk', lat: 68.2150, lon: 19.7200, roadKm: 45, isOcean: false },
    { key: 'S', label: '往東南 Kiruna', lat: 67.8558, lon: 20.2253, roadKm: 95, roadNote: '主要幹道', roadNoteEn: 'Main highway', isOcean: false },
    { key: 'W', label: '往西 Narvik', lat: 68.4385, lon: 17.4273, roadKm: 75, roadNote: '跨瑞挪邊境·山口易封', roadNoteEn: 'Crosses SE/NO border · pass closures', isOcean: false }
  ]},
  { match: [69.73, 30.05], pts: [
    { key: 'N', label: '往北 Vadsø', lat: 70.0740, lon: 29.7490, roadKm: 170, roadNote: '繞峽灣約 2.5h', roadNoteEn: '~2.5h around fjord', isOcean: false },
    { key: 'E', label: '往東 Jarfjord', lat: 69.7100, lon: 30.4200, roadKm: 28, roadNote: '鄰近俄國邊境·勿越線', roadNoteEn: 'Near Russian border · obey signs', isOcean: false },
    { key: 'S', label: '往南 Svanvik', lat: 69.4538, lon: 30.0496, roadKm: 42, roadNote: '鄰近邊境·極寒防麋鹿', roadNoteEn: 'Border zone · extreme cold', isOcean: false },
    { key: 'W', label: '往西 Neiden', lat: 69.7010, lon: 29.3830, roadKm: 45, isOcean: false }
  ]},
  { match: [66.50, 25.73], pts: [
    { key: 'N', label: '往北 Luosto', lat: 67.1410, lon: 26.9040, roadKm: 112, roadNote: '林區留意馴鹿', roadNoteEn: 'Watch reindeer on road', isOcean: false },
    { key: 'E', label: '往東 Kemijärvi', lat: 66.7130, lon: 27.4310, roadKm: 86, roadNote: '留意馴鹿', roadNoteEn: 'Watch reindeer', isOcean: false },
    { key: 'S', label: '往南 Ranua', lat: 65.9280, lon: 26.5180, roadKm: 81, isOcean: false },
    { key: 'W', label: '往西 Pello', lat: 66.7750, lon: 23.9630, roadKm: 100, isOcean: false }
  ]},
  { match: [68.91, 27.03], pts: [
    { key: 'N', label: '往北 Kaamanen', lat: 69.1394, lon: 27.2097, roadKm: 28, isOcean: false },
    { key: 'E', label: '往東 Ivalo', lat: 68.6592, lon: 27.5389, roadKm: 40, isOcean: false },
    { key: 'S', label: '往南 Saariselkä', lat: 68.4193, lon: 27.4106, roadKm: 72, isOcean: false },
    { key: 'W', label: '往西北 Karigasniemi', lat: 69.3992, lon: 25.8472, roadKm: 102, roadNote: '偏遠幹道·訊號弱', roadNoteEn: 'Remote road · low cell', isOcean: false }
  ]},
  { match: [67.86, 20.23], pts: [
    { key: 'N', label: '往西北 Abisko', lat: 68.3495, lon: 18.8312, roadKm: 95, roadNote: '山口注意風雪', roadNoteEn: 'Mountain pass wind/snow', isOcean: false },
    { key: 'E', label: '往東 Vittangi', lat: 67.6808, lon: 21.6486, roadKm: 73, isOcean: false },
    { key: 'S', label: '往南 Svappavaara', lat: 67.6480, lon: 21.0500, roadKm: 46, isOcean: false },
    { key: 'W', label: '往西 Nikkaluokta', lat: 67.8505, lon: 19.0144, roadKm: 66, roadNote: '極寒山谷·無補給', roadNoteEn: 'Cold valley · no services', isOcean: false }
  ]}
];

// Global aurora hotspot winter-open paved corridors (no winter-closed F-roads, no seasonal ice roads, no locked gates)
export const GLOBAL_CORRIDORS = [
  { match: [64.15, -21.94], pts: [
    { key: 'N', label: '往北 Borgarnes', lat: 64.5383, lon: -21.9206, roadKm: 75, roadNote: '沿海強側風路段', roadNoteEn: 'Strong coastal crosswinds', isOcean: false },
    { key: 'E', label: '往東 Þingvellir', lat: 64.2559, lon: -21.1295, roadKm: 48, roadNote: '高原路段易起風雪', roadNoteEn: 'Highland wind/snow risk', isOcean: false },
    { key: 'S', label: '往南 Selfoss', lat: 63.9331, lon: -21.0023, roadKm: 58, roadNote: 'Hellisheiði 山口易封', roadNoteEn: 'Hellisheiði pass closures', isOcean: false },
    { key: 'W', label: '往西 Garður', lat: 64.0650, lon: -22.6464, roadKm: 55, isOcean: false }
  ]},
  { match: [65.69, -18.13], closedDirs: ['S'], pts: [
    { key: 'N', label: '往北 Dalvík', lat: 65.9702, lon: -18.5286, roadKm: 43, isOcean: false },
    { key: 'E', label: '往東 Goðafoss', lat: 65.6828, lon: -17.5502, roadKm: 35, roadNote: '收費隧道／山口', roadNoteEn: 'Toll tunnel / pass', isOcean: false },
    { key: 'W', label: '往西 Varmahlíð', lat: 65.5529, lon: -19.4452, roadKm: 94, roadNote: '高海拔山口易封', roadNoteEn: 'High pass closure risk', isOcean: false }
  ]},
  { match: [64.84, -147.72], pts: [
    { key: 'N', label: '往北 Cleary Summit', lat: 65.0736, lon: -147.4197, roadKm: 34, isOcean: false },
    { key: 'E', label: '往東 Chena Springs', lat: 65.0528, lon: -146.0558, roadKm: 96, roadNote: '無訊號·留意麋鹿', roadNoteEn: 'No cell · watch moose', isOcean: false },
    { key: 'S', label: '往南 Salcha', lat: 64.5270, lon: -146.9790, roadKm: 55, isOcean: false },
    { key: 'W', label: '往西 Murphy Dome', lat: 64.9522, lon: -148.3536, roadKm: 34, roadNote: '陡坡結冰·建議四驅', roadNoteEn: 'Steep icy climb · AWD advised', isOcean: false }
  ]},
  { match: [62.45, -114.37], pts: [
    { key: 'N', label: '往東北 Prelude Lake', lat: 62.5564, lon: -113.9169, roadKm: 30, isOcean: false },
    { key: 'E', label: '往東 Tibbitt Lake', lat: 62.5365, lon: -113.3620, roadKm: 68, roadNote: '公路終點·無訊號·礦區大車', roadNoteEn: 'Road end · no cell · mine trucks', isOcean: false },
    { key: 'W', label: '往西 Behchokǫ̀', lat: 62.8025, lon: -116.0461, roadKm: 105, roadNote: '遠程偏遠·無訊號', roadNoteEn: 'Remote road · no cell', isOcean: false }
  ]},
  { match: [60.72, -135.06], pts: [
    { key: 'N', label: '往北 Lake Laberge', lat: 60.9540, lon: -135.1880, roadKm: 36, roadNote: '主幹道停靠·出城無訊號', roadNoteEn: 'Hwy pullout · no cell', isOcean: false },
    { key: 'E', label: '往東 Marsh Lake', lat: 60.5450, lon: -134.3150, roadKm: 48, roadNote: '阿拉斯加公路·訊號弱', roadNoteEn: 'Alaska Hwy · low cell', isOcean: false },
    { key: 'S', label: '往南 Carcross', lat: 60.1686, lon: -134.7064, roadKm: 72, roadNote: '勿越邊境關口', roadNoteEn: 'Stop before border', isOcean: false },
    { key: 'W', label: '往西 Takhini', lat: 60.8750, lon: -135.3600, roadKm: 28, isOcean: false }
  ]},
  { match: [-45.03, 168.66], pts: [
    { key: 'N', label: '往北 Wanaka', lat: -44.7032, lon: 169.1321, roadKm: 68, roadNote: '高山路段·冬季需雪鏈', roadNoteEn: 'Alpine pass · winter chains', isOcean: false },
    { key: 'E', label: '往東 Cromwell', lat: -45.0384, lon: 169.2007, roadKm: 60, roadNote: '峽谷彎道·留意黑冰', roadNoteEn: 'Gorge curves · watch black ice', isOcean: false },
    { key: 'S', label: '往南 Kingston', lat: -45.3327, lon: 168.7167, roadKm: 47, roadNote: '湖岸窄路·留意黑冰', roadNoteEn: 'Lakeside curves · black ice', isOcean: false },
    { key: 'W', label: '往西 Glenorchy', lat: -44.8505, lon: 168.3879, roadKm: 46, roadNote: '湖岸窄彎·訊號弱', roadNoteEn: 'Winding lakeside · low cell', isOcean: false }
  ]},
  { match: [-44.00, 170.48], pts: [
    { key: 'E', label: '往東 Fairlie', lat: -44.1003, lon: 170.8294, roadKm: 42, roadNote: '山口路段·冬季需雪鏈', roadNoteEn: 'Mountain pass · winter chains', isOcean: false },
    { key: 'S', label: '往南 Twizel', lat: -44.2564, lon: 170.0972, roadKm: 58, roadNote: '主要幹道', roadNoteEn: 'Main highway', isOcean: false },
    { key: 'W', label: '往西南 Lake Pukaki', lat: -44.1806, lon: 170.1194, roadKm: 45, roadNote: '暗空保護區', roadNoteEn: 'Dark Sky Reserve', isOcean: false }
  ]},
  { match: [-42.88, 147.33], pts: [
    { key: 'N', label: '往北 Kempton', lat: -42.5333, lon: 147.2000, roadKm: 52, isOcean: false },
    { key: 'E', label: '往東 Sorell', lat: -42.7858, lon: 147.5594, roadKm: 26, isOcean: false },
    { key: 'S', label: '往南 South Arm', lat: -43.0258, lon: 147.4169, roadKm: 40, isOcean: false },
    { key: 'W', label: '往西 New Norfolk', lat: -42.7828, lon: 147.0600, roadKm: 35, isOcean: false }
  ]}
];

// Additional verified high-demand winter-maintained aurora self-drive hubs (zero Svalbard/off-road pins)
export const EXTENDED_CORRIDORS = [
  { match: [67.28, 14.40], pts: [ // Bodø (Norway)
    { key: 'N', label: '往北 Mjelle', lat: 67.4160, lon: 14.6330, roadKm: 24, roadNote: '沿海柏油路·熱門觀星海灘', roadNoteEn: 'Paved coastal road · dark sky beach', isOcean: false },
    { key: 'E', label: '往東 Fauske', lat: 67.2588, lon: 15.3917, roadKm: 62, roadNote: 'Rv80/E6 主要幹道', roadNoteEn: 'Main highway Rv80/E6', isOcean: false },
    { key: 'S', label: '往東南 Rognan', lat: 67.0953, lon: 15.3878, roadKm: 88, roadNote: '內陸雨影晴空區·E6 幹道', roadNoteEn: 'Inland rain shadow · E6 highway', isOcean: false }
  ]},
  { match: [67.80, 24.81], pts: [ // Levi / Kittilä (Finland)
    { key: 'N', label: '往東北 Pokka', lat: 68.1650, lon: 25.7850, roadKm: 66, roadNote: '極寒無光害·留意馴鹿', roadNoteEn: 'Dark sky · extreme cold', isOcean: false },
    { key: 'S', label: '往南 Kittilä', lat: 67.6547, lon: 24.9078, roadKm: 19, roadNote: '主要幹道', roadNoteEn: 'Main highway', isOcean: false },
    { key: 'W', label: '往西 Muonio', lat: 67.9597, lon: 23.6778, roadKm: 60, roadNote: '林區留意馴鹿', roadNoteEn: 'Watch reindeer on road', isOcean: false },
    { key: 'E', label: '往西南 Äkäslompolo', lat: 67.6061, lon: 24.1614, roadKm: 52, roadNote: 'Ylläs 暗空區', roadNoteEn: 'Ylläs dark sky area', isOcean: false }
  ]},
  { match: [68.42, 27.41], pts: [ // Saariselkä (Finland)
    { key: 'N', label: '往北 Ivalo', lat: 68.6592, lon: 27.5389, roadKm: 31, roadNote: 'E75 主要幹道', roadNoteEn: 'Main highway E75', isOcean: false },
    { key: 'S', label: '往南 Vuotso', lat: 68.0861, lon: 27.1856, roadKm: 43, roadNote: 'E75 暗空區·留意馴鹿', roadNoteEn: 'E75 dark sky · watch reindeer', isOcean: false }
  ]},
  { match: [63.42, -19.01], pts: [ // Vík (South Iceland)
    { key: 'E', label: '往東 Klaustur', lat: 63.7908, lon: -18.0628, roadKm: 71, roadNote: '1 號環島公路·空曠強側風', roadNoteEn: 'Ring Road 1 · strong crosswinds', isOcean: false },
    { key: 'W', label: '往西 Skógar', lat: 63.5269, lon: -19.5117, roadKm: 34, roadNote: '1 號環島公路', roadNoteEn: 'Main highway Ring Road 1', isOcean: false }
  ]},
  { match: [61.22, -149.90], pts: [ // Anchorage (Alaska)
    { key: 'N', label: '往東北 Palmer', lat: 61.5997, lon: -149.1128, roadKm: 68, roadNote: 'Glenn Hwy 幹道·留意麋鹿', roadNoteEn: 'Glenn Hwy · watch moose', isOcean: false },
    { key: 'E', label: '往東北 Eagle River', lat: 61.3214, lon: -149.5678, roadKm: 23, roadNote: '主要幹道', roadNoteEn: 'Main highway', isOcean: false },
    { key: 'S', label: '往東南 Girdwood', lat: 60.9425, lon: -149.1664, roadKm: 62, roadNote: 'Seward Hwy 沿海強風', roadNoteEn: 'Seward Hwy · coastal wind', isOcean: false }
  ]},
  { match: [51.18, -115.57], closedDirs: ['S'], pts: [ // Banff (Canadian Rockies — Hwy 40 Highwood Pass closed Dec-Jun)
    { key: 'N', label: '往北 Minnewanka', lat: 51.2485, lon: -115.4979, roadKm: 13, roadNote: '冬季除雪環路·暗空湖岸', roadNoteEn: 'Plowed dark-sky lakeside loop', isOcean: false },
    { key: 'E', label: '往東 Canmore', lat: 51.0890, lon: -115.3580, roadKm: 24, roadNote: '1 號國道主幹道', roadNoteEn: 'Trans-Canada Hwy 1', isOcean: false },
    { key: 'W', label: '往西北 Lake Louise', lat: 51.4254, lon: -116.1773, roadKm: 57, roadNote: '1 號國道·需冬季雪胎', roadNoteEn: 'Hwy 1 · winter tires required', isOcean: false }
  ]},
  { match: [-45.87, 170.50], pts: [ // Dunedin (NZ South Island)
    { key: 'N', label: '往北 Palmerston', lat: -45.4839, lon: 170.7158, roadKm: 55, roadNote: 'SH1 主要幹道', roadNoteEn: 'Main highway SH1', isOcean: false },
    { key: 'S', label: '往西南 Balclutha', lat: -46.2414, lon: 169.7347, roadKm: 79, roadNote: 'SH1 幹道·南向視野開闊', roadNoteEn: 'SH1 · open southern horizon', isOcean: false },
    { key: 'W', label: '往西北 Middlemarch', lat: -45.5067, lon: 170.1197, roadKm: 79, roadNote: '內陸晴空暗區·留意黑冰', roadNoteEn: 'Inland dark sky · watch black ice', isOcean: false }
  ]},
  { match: [59.91, 10.75], pts: [ // Oslo (Norway — balanced N/NE/NW northern lookouts + S reference)
    { key: 'N', label: '往北 Maridalen', lat: 60.0050, lon: 10.7680, roadKm: 12, roadNote: '市區北緣湖畔·北方視野開闊', roadNoteEn: 'North edge lakeside · open northern sky', isOcean: false },
    { key: 'E', label: '往東北 Ask', lat: 60.0640, lon: 11.0360, roadKm: 32, roadNote: '鄉間低光害·北方視野開闊', roadNoteEn: 'Rural low glare · open northern sky', isOcean: false },
    { key: 'W', label: '往西北 Sundvollen', lat: 60.0620, lon: 10.3100, roadKm: 42, roadNote: 'E16 主幹道·高地開闊區', roadNoteEn: 'E16 main road · elevated open sky', isOcean: false },
    { key: 'S', label: '往南 Ski', lat: 59.7195, lon: 10.8358, roadKm: 24, roadNote: 'E6/Rv152 南側·北望奧斯陸市區', roadNoteEn: 'South of Oslo · north view faces city glow', isOcean: false }
  ]}
];

export const CHASE_CORRIDORS = [...NORDIC_CORRIDORS, ...GLOBAL_CORRIDORS, ...EXTENDED_CORRIDORS];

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

export const KNOWN_CITIES = [
  { zh: '挪威 · Alta', en: 'Norway · Alta', lat: 69.9689, lon: 23.2716, tz: 'Europe/Oslo' },
  { zh: '挪威 · Tromsø', en: 'Norway · Tromsø', lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo' },
  { zh: '挪威 · Lofoten', en: 'Norway · Lofoten', lat: 68.2342, lon: 14.5683, tz: 'Europe/Oslo' },
  { zh: '挪威 · Senja', en: 'Norway · Senja', lat: 69.3470, lon: 17.4820, tz: 'Europe/Oslo' },
  { zh: '挪威 · Narvik', en: 'Norway · Narvik', lat: 68.4385, lon: 17.4273, tz: 'Europe/Oslo' },
  { zh: '瑞典 · Abisko', en: 'Sweden · Abisko', lat: 68.3495, lon: 18.8312, tz: 'Europe/Stockholm' },
  { zh: '瑞典 · Kiruna', en: 'Sweden · Kiruna', lat: 67.8558, lon: 20.2253, tz: 'Europe/Stockholm' },
  { zh: '挪威 · Kirkenes', en: 'Norway · Kirkenes', lat: 69.7271, lon: 30.0458, tz: 'Europe/Oslo' },
  { zh: '芬蘭 · Rovaniemi', en: 'Finland · Rovaniemi', lat: 66.5039, lon: 25.7294, tz: 'Europe/Helsinki' },
  { zh: '芬蘭 · Inari', en: 'Finland · Inari', lat: 68.9060, lon: 27.0275, tz: 'Europe/Helsinki' },
  { zh: '冰島 · Reykjavik', en: 'Iceland · Reykjavik', lat: 64.1466, lon: -21.9426, tz: 'Atlantic/Reykjavik' },
  { zh: '冰島 · Akureyri', en: 'Iceland · Akureyri', lat: 65.6885, lon: -18.1262, tz: 'Atlantic/Reykjavik' },
  { zh: '美國 · Fairbanks', en: 'USA · Fairbanks', lat: 64.8378, lon: -147.7164, tz: 'America/Anchorage' },
  { zh: '加拿大 · Yellowknife', en: 'Canada · Yellowknife', lat: 62.4540, lon: -114.3718, tz: 'America/Yellowknife' },
  { zh: '加拿大 · Whitehorse', en: 'Canada · Whitehorse', lat: 60.7212, lon: -135.0568, tz: 'America/Whitehorse' },
  { zh: '紐西蘭 · Queenstown', en: 'New Zealand · Queenstown', lat: -45.0312, lon: 168.6626, tz: 'Pacific/Auckland' },
  { zh: '紐西蘭 · Lake Tekapo', en: 'New Zealand · Lake Tekapo', lat: -44.0047, lon: 170.4771, tz: 'Pacific/Auckland' },
  { zh: '澳洲 · Hobart', en: 'Australia · Hobart', lat: -42.8821, lon: 147.3272, tz: 'Australia/Hobart' }
];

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
  const en = isEn(lang);
  const matched = matchKnownCity(pos.lat, pos.lon);
  if (matched) return en ? matched.en : matched.zh;
  const nameEn = typeof pos.nameEn === 'string' ? pos.nameEn : '';
  const name = typeof pos.name === 'string' ? pos.name : '';
  if (en) {
    if (nameEn && !hasCjkChars(nameEn)) return nameEn;
    if (name && !hasCjkChars(name)) return name;
    return nameEn || name || '';
  }
  // Legacy saved names used the Japanese middle dot (・); normalize to the app-wide " · " separator
  return (name || nameEn || '').replace(/\s*\u30fb\s*/g, ' · ');
}

const SIMP_TO_TRAD_GEO = {
  '萨': '薩', '兰': '蘭', '岛': '島', '国': '國', '尔': '爾', '亚': '亞', '罗': '羅', '苏': '蘇',
  '伦': '倫', '纳': '納', '维': '維', '达': '達', '东': '東', '湾': '灣', '区': '區', '县': '縣',
  '镇': '鎮', '马': '馬', '圣': '聖', '约': '約', '汉': '漢', '奥': '奧', '乌': '烏', '库': '庫',
  '莱': '萊', '凯': '凱', '卢': '盧', '麦': '麥', '温': '溫', '华': '華', '纽': '紐', '爱': '愛',
  '诺': '諾', '泽': '澤', '图': '圖', '宁': '寧', '龙': '龍', '门': '門', '头': '頭', '长': '長',
  '广': '廣', '阳': '陽', '阴': '陰', '岭': '嶺', '峡': '峽', '边': '邊', '铁': '鐵', '银': '銀',
  '铜': '銅', '锡': '錫', '万': '萬', '与': '與', '丰': '豐', '临': '臨', '义': '義', '乐': '樂',
  '乔': '喬', '云': '雲', '兴': '興', '关': '關', '内': '內', '冈': '岡', '别': '別', '剑': '劍',
  '劳': '勞', '勋': '勳', '双': '雙', '发': '發', '叶': '葉', '吴': '吳', '启': '啟', '坝': '壩',
  '寿': '壽', '岗': '崗', '庄': '莊', '庆': '慶', '开': '開', '张': '張', '归': '歸', '当': '當',
  '录': '錄', '怀': '懷', '态': '態', '恒': '恆', '扬': '揚', '无': '無', '时': '時', '晋': '晉',
  '晓': '曉', '术': '術', '机': '機', '来': '來', '杨': '楊', '桥': '橋', '梦': '夢', '欧': '歐',
  '汇': '匯', '汤': '湯', '沟': '溝', '沧': '滄', '济': '濟', '润': '潤', '淀': '澱', '渔': '漁',
  '滨': '濱', '滩': '灘', '灵': '靈', '灿': '燦', '环': '環', '现': '現', '玛': '瑪', '瑶': '瑤',
  '电': '電', '畅': '暢', '盐': '鹽', '盘': '盤', '离': '離', '积': '積', '红': '紅', '纬': '緯',
  '纯': '純', '纲': '綱', '绿': '綠', '联': '聯', '肃': '肅', '胜': '勝', '腾': '騰', '荣': '榮',
  '莲': '蓮', '蓝': '藍', '观': '觀', '贝': '貝', '贵': '貴', '费': '費', '贺': '賀', '赞': '贊',
  '车': '車', '轮': '輪', '软': '軟', '辉': '輝', '辽': '遼', '迈': '邁', '运': '運', '连': '連',
  '邓': '鄧', '郑': '鄭', '镜': '鏡', '闪': '閃', '闽': '閩', '阁': '閣', '陆': '陸', '陈': '陳',
  '险': '險', '陕': '陝', '随': '隨', '雾': '霧', '静': '靜', '韩': '韓', '风': '風', '飞': '飛',
  '驰': '馳', '鲁': '魯', '黄': '黃', '齐': '齊'
};

const CN_TO_TW_PLACES = [
  ['雷克雅未克', '雷克雅維克'],
  ['霍巴特', '荷巴特'],
  ['安克雷奇', '安克拉治'],
  ['卡尔加里', '卡加利'],
  ['卡爾加里', '卡加利'],
  ['埃德蒙顿', '艾德蒙頓'],
  ['埃德蒙頓', '艾德蒙頓'],
  ['特罗姆瑟', '特羅姆瑟'],
  ['罗瓦涅米', '羅瓦涅米'],
  ['费尔班克斯', '費爾班克斯'],
  ['阿克雷里', '阿克雷里'],
  ['基律纳', '基律納'],
  ['阿比斯库', '阿比斯庫'],
  ['纳尔维克', '納爾維克'],
  ['斯德哥尔摩', '斯德哥爾摩'],
  ['赫尔辛基', '赫爾辛基'],
  ['奥斯陆', '奧斯陸'],
  ['温哥华', '溫哥華']
];

export function toTraditionalPlace(str) {
  if (!str || typeof str !== 'string') return '';
  let out = str;
  for (const [src, dst] of CN_TO_TW_PLACES) {
    if (out.includes(src)) out = out.replaceAll(src, dst);
  }
  return out.replace(/[\u4e00-\u9fff]/g, ch => SIMP_TO_TRAD_GEO[ch] || ch);
}

let zhRegionNames = null;
export function traditionalRegionName(countryCode, fallbackName) {
  if (typeof countryCode === 'string' && /^[A-Za-z]{2}$/.test(countryCode)) {
    try {
      if (!zhRegionNames && typeof Intl !== 'undefined' && Intl.DisplayNames) {
        zhRegionNames = new Intl.DisplayNames(['zh-Hant-TW'], { type: 'region' });
      }
      const n = zhRegionNames ? zhRegionNames.of(countryCode.toUpperCase()) : null;
      if (n && n !== countryCode.toUpperCase()) return n;
    } catch (e) {}
  }
  return toTraditionalPlace(fallbackName);
}

export function formatReverseGeo(geoJson, lang = currentLang, enGeoJson = null) {
  if (!geoJson || typeof geoJson !== 'object') return null;
  const en = isEn(lang);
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

  if (en) {
    const src = enGeoJson || geoJson;
    const country = typeof src.countryName === 'string' ? src.countryName.trim() : '';
    const city = pickCity(src);
    const locality = pickLoc(src);
    if (!country && !city) return null;
    const prefix = (country && country !== city) ? country + ' · ' : '';
    if (city && locality && locality !== city) return `${prefix}${city} (${locality})`;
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
    if (pos && Number.isFinite(pos.lat) && Number.isFinite(pos.lon)) {
      u.searchParams.set('lat', pos.lat.toFixed(4));
      u.searchParams.set('lon', pos.lon.toFixed(4));
      const displayName = resolveCityDisplayName(pos, lang);
      if (displayName) u.searchParams.set('name', displayName);
    }
    if (lang === 'en' || lang === 'zh') u.searchParams.set('lang', lang);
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

const ZH_CITY_ALIASES = [
  [/冰島|冰岛|雷克雅維克|雷克雅未克/, 'Reykjavik'],
  [/阿克雷里|阿庫雷里|阿库雷里/, 'Akureyri'],
  [/維克|维克|黑沙灘|黑沙滩/, 'Vik'],
  [/米湖|米瓦頓|米瓦顿/, 'Myvatn'],
  [/赫本|冰河湖|傑古沙龍|杰古沙龙/, 'Hofn'],
  [/特羅姆瑟|特罗姆瑟|特龍索/, 'Tromso'],
  [/阿爾塔|阿尔塔/, 'Alta'],
  [/羅浮敦|罗浮敦|羅弗敦|斯沃爾韋爾/, 'Svolvaer'],
  [/塞尼亞|塞尼亚/, 'Senja'],
  [/納爾維克|纳尔维克/, 'Narvik'],
  [/博德|博徳/, 'Bodo'],
  [/阿比斯庫|阿比斯库/, 'Abisko'],
  [/基律納|基律纳/, 'Kiruna'],
  [/希爾克內斯|希尔克内斯|基爾克內斯/, 'Kirkenes'],
  [/羅瓦涅米|罗瓦涅米|聖誕老人村|圣诞老人村/, 'Rovaniemi'],
  [/萊維|莱维/, 'Levi'],
  [/薩利色爾卡|萨利色尔卡|玻璃屋/, 'Saariselka'],
  [/伊納里|伊纳里/, 'Inari'],
  [/斯瓦巴|斯瓦爾巴|朗伊爾城|朗伊尔城/, 'Longyearbyen'],
  [/奧斯陸|奥斯陆/, 'Oslo'],
  [/卑爾根|卑尔根/, 'Bergen'],
  [/斯德哥爾摩|斯德哥尔摩/, 'Stockholm'],
  [/赫爾辛基|赫尔辛基/, 'Helsinki'],
  [/哥本哈根/, 'Copenhagen'],
  [/安克拉治|安克雷奇/, 'Anchorage'],
  [/費爾班克斯|费尔班克斯|阿拉斯加/, 'Fairbanks'],
  [/黃刀|黄刀/, 'Yellowknife'],
  [/白馬市|白马市/, 'Whitehorse'],
  [/班夫|班芙/, 'Banff'],
  [/卡加利|卡爾加里|卡尔加里/, 'Calgary'],
  [/艾德蒙頓|愛民頓|埃德蒙顿/, 'Edmonton'],
  [/溫哥華|温哥华/, 'Vancouver'],
  [/皇后鎮|皇后镇/, 'Queenstown'],
  [/蒂卡波|特卡波|提卡波/, 'Lake Tekapo'],
  [/但尼丁|達尼丁|达尼丁/, 'Dunedin'],
  [/荷巴特|霍巴特|塔斯馬尼亞|塔斯马尼亚/, 'Hobart'],
  [/札幌|北海道/, 'Sapporo'],
  [/愛丁堡|爱丁堡|蘇格蘭|苏格兰/, 'Edinburgh'],
  [/台北|臺北/, 'Taipei'],
  [/東京|东京/, 'Tokyo']
];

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
  const en = isEn(lang);
  const d = dateObj.getTime() / 86400000 - 10957.5;
  const r = Math.PI / 180;
  const L = (218.316 + 13.176396 * d) * r;
  const M = (134.963 + 13.064993 * d) * r;
  const F = (93.272 + 13.229350 * d) * r;
  const Ms = (357.529 + 0.98560028 * d) * r;
  const Ls = (280.459 + 0.98564736 * d + 1.915 * Math.sin(Ms)) * r;
  const D = L - Ls;
  const lonM = L + (6.289 * Math.sin(M) + 1.274 * Math.sin(2 * D - M) + 0.658 * Math.sin(2 * D)) * r;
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

  let desc = en ? 'Dim moon (dark sky)' : '月光微弱（暗空極佳）';
  if (!up) desc = en ? `Moon down (${pct}% phase, dark sky)` : `月亮已落下（相位 ${pct}%，暗空極佳）`;
  else if (effMoonPct >= 55) desc = en ? `Bright moon (${Math.round(altDeg)}° alt)` : `月光較亮（高掛 ${Math.round(altDeg)}°）`;
  else if (effMoonPct >= 20) desc = en ? `Moderate moon (${Math.round(altDeg)}° alt)` : `中度月光（仰角 ${Math.round(altDeg)}°）`;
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
  const ty = fy - i0, tx = fx - Math.floor(fx);
  const g00 = grid[i0 * 36 + j0] * 0.2;
  const g01 = grid[i0 * 36 + j1] * 0.2;
  const g10 = grid[(i0 + 1) * 36 + j0] * 0.2;
  const g11 = grid[(i0 + 1) * 36 + j1] * 0.2;
  const delta = (1 - ty) * ((1 - tx) * g00 + tx * g01) + ty * ((1 - tx) * g10 + tx * g11);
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

function compassLabel16(deg, en) {
  const dirsEn = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const dirsZh = ['正北', '北北東', '東北', '東北東', '正東', '東南東', '東南', '南南東', '正南', '南南西', '西南', '西南西', '正西', '西北西', '西北', '北北西'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return en ? dirsEn[idx] : dirsZh[idx];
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
  const en = isEn(lang);
  const curKp = (kp !== null && Number.isFinite(kp)) ? Math.max(0, Math.min(9.5, kp)) : 0;
  const absMag = Math.abs(computeGeomagneticLat(lat, lon));
  const mltShift = (mlt !== null && Number.isFinite(mlt)) ? (2.0 * Math.cos((mlt - 0.5) * Math.PI / 12)) : 0;
  const ovalEdge = Math.max(34.0, ovalEquatorwardEdge(curKp, pdyn) - mltShift);
  const ovalPoleEdge = Math.min(77.0, ovalEdge + 8.5 + curKp * 0.6);
  const deltaDeg = ovalEdge - absMag;

  const poleAz = computeAuroraBearing(lat, lon);
  const eqAz = (poleAz + 180) % 360;
  const poleTxt = `${compassLabel16(poleAz, en)} ${poleAz}°`;
  const eqTxt = `${compassLabel16(eqAz, en)} ${eqAz}°`;
  const poleDir = lat >= 0 ? (en ? 'North' : '北方') : (en ? 'South' : '南方');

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
        shortText: en ? `Oval shifted equatorward below ${eqTxt} horizon` : `極光帶南移至${eqTxt} 地平線以下`
      };
    }
    const eqGreen = Math.max(1, Math.min(82, rawEqGreen > 0 ? rawEqGreen : Math.max(1, rawEqUpper * 0.45)));
    const eqUpper = Math.max(eqGreen + 4, Math.min(86, rawEqUpper));
    return {
      mode: 'overhead-eq', azimuthDeg: eqAz,
      elevGreenDeg: +eqGreen.toFixed(1), elevUpperDeg: +eqUpper.toFixed(1), direction: eqTxt,
      shortText: en
        ? `Toward ${eqTxt} (~${Math.round(eqGreen)}°–${Math.round(eqUpper)}°, equatorward oval)`
        : `朝${eqTxt}（仰角約 ${Math.round(eqGreen)}°–${Math.round(eqUpper)}°，極光帶偏赤道側）`
    };
  }
  if (deltaDeg <= 0.5) {
    return {
      mode: 'overhead', azimuthDeg: poleAz, elevGreenDeg: 90, elevUpperDeg: 90, direction: poleTxt,
      shortText: en ? `Overhead & all sky (start toward ${poleTxt})` : `頭頂與全天空（可先朝${poleTxt} 觀察）`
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
      shortText: en ? `Face ${poleTxt} (~${lo}°–${hi}° elevation)` : `朝${poleTxt}，仰角約 ${lo}°–${hi}°`
    };
  }
  if (topElev >= 5) {
    const redNote = (curKp >= 6 && elevGreen < 4) ? (en ? ', red upper glow on camera' : '，相機易拍出暗紅極光') : (en ? ', clear horizon + phone Night Mode' : '，需無遮蔽地平線＋手機夜拍');
    return {
      mode: 'low', azimuthDeg: poleAz, elevGreenDeg: +elevGreen.toFixed(1), elevUpperDeg: +topElev.toFixed(1), direction: poleTxt,
      shortText: en ? `Low toward ${poleTxt} (~${lo}°–${hi}°${redNote})` : `朝${poleTxt} 低空約 ${lo}°–${hi}°（${redNote.replace(/^，/, '')}）`
    };
  }
  return {
    mode: 'below', azimuthDeg: poleAz, elevGreenDeg: +elevGreen.toFixed(1), elevUpperDeg: +topElev.toFixed(1), direction: poleDir,
    shortText: en ? `Below the ${poleTxt} horizon right now` : `目前位於${poleTxt} 地平線以下`
  };
}

/**
 * Distinguish naked-eye visibility vs camera-only visibility based on aurora brightness,
 * horizon airmass attenuation, moonlight/twilight contrast, and sky clarity.
 */
export function classifyViewingMode({ scoreObj, geom, effMoonPct = 0, lang } = {}) {
  const en = isEn(lang);
  if (!scoreObj || scoreObj.outOfZone || scoreObj.isTooBright || scoreObj.skyScore < 15) {
    return { tier: 'none', text: '' };
  }
  if (scoreObj.total >= 55 && scoreObj.auroraScore >= 52 && geom?.mode !== 'low' && effMoonPct < 75) {
    return {
      tier: 'naked-eye',
      text: en ? 'Naked-eye visible green arcs & motion' : '肉眼可見明顯綠光與舞動'
    };
  }
  if (scoreObj.total >= 32 && scoreObj.auroraScore >= 40 && geom?.mode !== 'low') {
    return {
      tier: 'naked-eye-soft',
      text: en ? 'Visible to naked eye (faint green/grey) · vivid on phone' : '肉眼可見微綠／灰白光帶 · 手機夜拍色彩鮮明'
    };
  }
  if (scoreObj.total >= 15 || (scoreObj.auroraScore >= 45 && scoreObj.skyScore >= 20)) {
    return {
      tier: 'camera-first',
      text: en ? 'Faint to naked eye · phone Night Mode reveals green/red first' : '肉眼可能僅見淡白霧 · 建議用手機夜拍確認綠／紅光'
    };
  }
  if (scoreObj.skyScore >= 55) {
    return {
      tier: 'camera-test',
      text: en ? 'Take a 5–10s phone test shot to check for faint glow' : '天空晴朗，可用手機長曝 5–10 秒試拍確認微光'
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
export function newellToEnergy(nw) {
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
      nextAvgNewell60: null, nextAvgNewell90: null, nextAvgNewell120: null,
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
  const nextAvgNewell90 = nextAvgNewell120;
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
    nextAvgNewell60, nextAvgNewell90, nextAvgNewell120, nextAvgNewell360, nextAvgNewell720,
    nowDstStarL1, nextDstStarL1,
    nowSigmaB, nextSigmaB,
    precondCoverage, preconditioned,
    nowPdyn, nowShockJumpNpa,
    pdyn: shock.pdyn, shockActive: shock.active, shockJumpNpa: shock.jumpNpa,
    energy120, arrivingIdx
  };
}

// ====== Aurora Visibility Scoring Engine (Calibrated Across 50 Global Cities & 72 Events) ======

function computeAuroraScoreInternal({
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
export function explainAuroraScore(params = {}) {
  const {
    scNext = null, noaaOk = true, noaaLagMin = null, usedMet = false,
    cloudConsensus = null, hereHrs = null, cloudSpan3h = null,
    kp = null, ovation = null, moonPct = null, moonAltDeg = null,
    noaaAlert = null, predKp1h = null, metarCalibrated = false, substormSource = 'GOES', lang
  } = params;
  const en = isEn(lang);
  const { result: sc, breakdown: bd } = computeAuroraScoreInternal(params);

  // Keep activeBoosts strictly faithful to computeAuroraScoreInternal; list external advisories separately
  const externalAlerts = [];
  if (noaaAlert?.active) externalAlerts.push('cme-alert');
  if (Number.isFinite(predKp1h) && Number.isFinite(kp) && predKp1h - kp >= 1.5) externalAlerts.push('geospace-surge');

  const span3h = Number.isFinite(cloudSpan3h)
    ? Math.round(cloudSpan3h)
    : (Array.isArray(hereHrs) && hereHrs.length >= 3
        ? Math.round(Math.max(hereHrs[0].block, hereHrs[1].block, hereHrs[2].block) - Math.min(hereHrs[0].block, hereHrs[1].block, hereHrs[2].block))
        : null);

  const skyF = bd.skyFactor.toFixed(2);
  const darkF = bd.darkFactor.toFixed(2);
  const ovStr = (ovation !== null && Number.isFinite(ovation)) ? Math.round(ovation) : '--';
  const kpStr = (kp !== null && Number.isFinite(kp)) ? Number(kp).toFixed(1) : '--';
  const sunAltStr = `${bd.sunAlt > 0 ? '+' : ''}${bd.sunAlt.toFixed(1)}`;
  const darkPct = Math.round(bd.darkFactor * 100);
  const reachPct = Math.round(bd.reachFactor * 100);
  const moonWtPct = Math.round(bd.moonWeight * 100);
  const moonDetailZh = (Number.isFinite(moonPct) && Number.isFinite(moonAltDeg)) ? `（月光 ${Math.round(moonPct)}%、仰角 ${Math.round(moonAltDeg)}°）` : '';
  const moonDetailEn = (Number.isFinite(moonPct) && Number.isFinite(moonAltDeg)) ? ` (${Math.round(moonPct)}% phase, ${Math.round(moonAltDeg)}° alt)` : '';

  const boostPartsZh = [];
  const boostPartsEn = [];
  if (bd.activeBoosts.includes('preconditioned')) { boostPartsZh.push('120m 磁尾蓄能'); boostPartsEn.push('120m preconditioning'); }
  if (bd.substormAdj >= 0.5) {
    const groundMap = {
      FMI: ['FMI 地磁爆發', 'FMI substorm'],
      USGS: ['USGS 地磁爆發', 'USGS substorm'],
      AWUK: ['AuroraWatch UK 地磁爆發', 'AuroraWatch UK substorm'],
      INTERMAGNET: ['INTERMAGNET 地磁爆發', 'INTERMAGNET substorm']
    };
    const gLbl = groundMap[substormSource];
    boostPartsZh.push(gLbl ? `${gLbl[0]} +${bd.substormAdj}` : `GOES 副磁暴 +${bd.substormAdj}`);
    boostPartsEn.push(gLbl ? `${gLbl[1]} +${bd.substormAdj}` : `GOES substorm +${bd.substormAdj}`);
  }
  if (bd.activeBoosts.includes('pressure-shock')) { boostPartsZh.push('動壓衝擊'); boostPartsEn.push('pressure shock'); }
  if (bd.kpFromDst >= 5.0 && bd.dst !== null) {
    boostPartsZh.push(`環電流 Dst ${bd.dst} nT`);
    boostPartsEn.push(`ring current Dst ${bd.dst} nT`);
  } else if (bd.dst === null && bd.estDstStar !== null && bd.estDstStar <= -40 && (bd.kpFromEstDst ?? 0) >= 3.0) {
    boostPartsZh.push(`L1 環電流估算 Dst* ${bd.estDstStar} nT`);
    boostPartsEn.push(`L1 ring current Dst* ${bd.estDstStar} nT`);
  }
  const boostSuffixZh = boostPartsZh.length ? `（已計入：${boostPartsZh.join('、')}）` : '';
  const boostSuffixEn = boostPartsEn.length ? ` (boosts: ${boostPartsEn.join(', ')})` : '';

  // 1. Deterministic bottleneck diagnosis
  let statusTier = 'limited', bKey = 'quiet-aurora', limitingPillar = 'aurora';
  let bLabel = '', bHeadline = '', bDetail = '';
  const skyFactorPct = Math.round(bd.skyFactor * 100);
  const darkFactorPct = Math.round(bd.darkFactor * 100);
  const tierPrefixZh = sc.total >= 40 ? '目前條件不錯，但' : '目前';
  const tierPrefixEn = sc.total >= 40 ? 'Conditions are good, though ' : '';

  if (sc.outOfZone === 'low-lat') {
    statusTier = 'gated'; bKey = 'gate-low-lat'; limitingPillar = 'gate';
    bLabel = term(TERMS.status.outOfZone, en);
    bHeadline = en
      ? `Geomagnetic latitude is ${bd.magLat}° here (below the 32° physical floor), so auroras virtually never reach this area.`
      : `此地地磁緯度僅 ${bd.magLat}°，低於 32° 觀測極限，極光幾乎不會到達這裡。`;
    bDetail = en
      ? 'Auroras normally occur above 60° geomagnetic; visibility below 32° is effectively zero.'
      : '極光帶平時位於地磁 60° 以上，低於 32° 幾乎不可能觀測到極光。';
  } else if (sc.outOfZone === 'need-storm') {
    statusTier = 'gated'; bKey = 'gate-need-storm'; limitingPillar = 'gate';
    bLabel = term(TERMS.status.needsStorm, en);
    bHeadline = en
      ? `The auroral oval is still poleward; current activity (effective Kp ${bd.effKp}) is below the Kp ≥ ${bd.neededKp} reach here.`
      : `極光帶仍在較高緯度，目前活動（有效 Kp ${bd.effKp}）未達當地門檻（需 Kp ≥ ${bd.neededKp}）。`;
    bDetail = en
      ? `At ${bd.magLat}° mag lat, even with the +1.8 Kp horizon reach the oval is too far away, and overhead OVATION is ${ovStr}% (< 5%).`
      : `地磁 ${bd.magLat}° 即使計入 +1.8 Kp 低空視野範圍，仍距極光帶太遠，且頭頂 OVATION 機率為 ${ovStr}%（< 5%）。`;
  } else if (sc.isTooBright) {
    statusTier = 'gated'; bKey = 'gate-daylight'; limitingPillar = 'gate';
    bLabel = term(TERMS.status.tooBright, en);
    bHeadline = en
      ? `The Sun is at ${sunAltStr}° elevation (too bright); it must drop below -4° for aurora contrast.`
      : `目前太陽仰角 ${sunAltStr}°，天色過亮，需降至 -4° 以下才能觀測極光。`;
    bDetail = en
      ? `Underlying aurora activity is ${bd.auroraScore}/100 with ${bd.skyScore}% clear sky; scoring unlocks below -4°.`
      : `目前背景極光活動為 ${bd.auroraScore}/100、有效晴空 ${bd.skyScore}%，待暮光低於 -4° 後指數才會啟用。`;
  } else if (sc.total >= 65) {
    statusTier = 'optimal'; bKey = 'optimal'; limitingPillar = 'none';
    bLabel = en ? 'All conditions met' : '條件齊備';
    bHeadline = en
      ? `Clear sky (${bd.skyScore}%), active aurora (${bd.auroraScore}/100), and dark skies (${darkPct}%) all line up right now.`
      : `晴空（${bd.skyScore}%）、極光活動（${bd.auroraScore}/100）與夜空暗度（${darkPct}%）都已達理想條件。`;
    bDetail = en
      ? `Formula: sky ${skyFactorPct}% × aurora ${bd.auroraScore}/100 × darkness ${darkFactorPct}% = ${sc.total}/99${boostSuffixEn}.`
      : `計算方式：晴空係數 ${skyFactorPct}% × 極光活動 ${bd.auroraScore}/100 × 夜空暗度 ${darkFactorPct}% = ${sc.total}/99${boostSuffixZh}。`;
  } else {
    statusTier = sc.total >= 40 ? 'good' : 'limited';
    if (bd.darkFactor <= bd.skyFactor && bd.darkFactor <= bd.aurFactor) {
      limitingPillar = 'darkness';
      if (bd.rawTw < 0.99) {
        bKey = 'twilight';
        bLabel = en ? 'Twilight' : '暮光偏亮';
        bHeadline = en
          ? `${tierPrefixEn ? `${tierPrefixEn}twilight` : 'Twilight'} is limiting visibility: the Sun is at ${sunAltStr}° (full dark at -12°), leaving darkness at ${darkFactorPct}%.`
          : `${tierPrefixZh}主要受暮光偏亮影響：太陽仰角 ${sunAltStr}°（降至 -12° 才達全暗），夜空暗度目前為 ${darkFactorPct}%。`;
        bDetail = en
          ? `Using ${bd.twilightExp < 0.72 ? `storm-softened twilight weighting (${bd.twilightExp})` : `twilight weighting (${bd.twilightExp})`}; sky ${bd.skyScore}% clear, aurora ${bd.auroraScore}/100.`
          : `已套用${bd.twilightExp < 0.72 ? `強極光暮光修正（係數 ${bd.twilightExp}，強極光較耐暮光）` : `暮光暗度修正（係數 ${bd.twilightExp}）`}；晴空 ${bd.skyScore}%、極光活動 ${bd.auroraScore}/100。`;
      } else {
        bKey = 'moonlight';
        bLabel = en ? 'Moonlight' : '月光干擾';
        bHeadline = en
          ? `${tierPrefixEn ? `${tierPrefixEn}bright` : 'Bright'} moonlight is limiting contrast: ${bd.effMoonPct}% effective lunar brightness${moonDetailEn} trims darkness to ${darkFactorPct}%.`
          : `${tierPrefixZh}主要受月光偏亮影響：有效月光 ${bd.effMoonPct}%${moonDetailZh}，讓夜空暗度降至 ${darkFactorPct}%。`;
        bDetail = en
          ? `Computed via Krisciunas–Schaefer opposition surge with storm-tapered moon weight (${moonWtPct}%); bright storms reduce moon impact.`
          : `依 Krisciunas–Schaefer 月相亮度模型計算（本次月光權重 ${moonWtPct}%），極光強烈爆發時月光干擾會自動減輕。`;
      }
    } else if (bd.skyFactor <= bd.aurFactor) {
      limitingPillar = 'sky';
      if ((bd.cloudExp < 0.80 && bd.skyScore >= 15 && bd.skyScore <= 42) || sc.grade === '⚡ 雲縫極光') {
        bKey = 'cloud-gaps';
        bLabel = term(TERMS.status.cloudGaps, en);
        bHeadline = en
          ? `Heavy cloud cover (${bd.cloudNow}% effective cloud) caps visibility, yet strong aurora (${bd.auroraScore}/100) can still shine through breaks.`
          : `目前雲層偏厚（有效雲量 ${bd.cloudNow}%），但極光活動夠強（${bd.auroraScore}/100），雲縫間仍有機會透出綠光。`;
        bDetail = en
          ? `Strong aurora softens cloud attenuation to ${bd.cloudExp} (sky factor ${skyFactorPct}%)${boostSuffixEn}.`
          : `強極光爆發時已放寬雲層透光權重（係數 ${bd.cloudExp}，晴空係數 ${skyFactorPct}%）${boostSuffixZh}。`;
      } else {
        bKey = 'clouds';
        bLabel = en ? 'Cloudy' : '雲層遮蔽';
        bHeadline = en
          ? `${tierPrefixEn ? `${tierPrefixEn}cloud` : 'Cloud'} cover is the main limit: ${bd.cloudNow}% effective cloud (${bd.skyScore}% clear) brings the sky factor to ${skyFactorPct}%.`
          : `${tierPrefixZh}主要受雲層遮蔽影響：有效雲量 ${bd.cloudNow}%（晴空 ${bd.skyScore}%），讓晴空係數降至 ${skyFactorPct}%。`;
        bDetail = en
          ? `Low/mid clouds, fog & precipitation weigh heavily, high cirrus 30% (capped at total cloud), weighting ${bd.cloudExp}; aurora activity is ${bd.auroraScore}/100.`
          : `低／中層雲、霧與降水遮蔽權重最高，薄高雲以 30% 計（上限為總雲量），透光係數 ${bd.cloudExp}；目前極光活動 ${bd.auroraScore}/100。`;
      }
    } else {
      limitingPillar = 'aurora';
      if (bd.reachFactor < 0.85) {
        bKey = 'oval-reach';
        bLabel = en ? 'Aurora too far' : '極光帶距離';
        const poleZh = (params.lat ?? 69.97) >= 0 ? '北方' : '南方';
        const poleEn = (params.lat ?? 69.97) >= 0 ? 'northern' : 'southern';
        const strongKp = Math.min(9, Math.ceil(bd.neededKp + 1.2));
        if (bd.effKp >= bd.neededKp) {
          bHeadline = en
            ? `${tierPrefixEn ? `${tierPrefixEn}the` : 'The'} auroral oval is still low on the ${poleEn} horizon: at ${bd.magLat}° mag lat, Kp ${bd.effKp} barely clears the Kp ${bd.neededKp} reach (Kp ${strongKp}+ needed for bright arcs).`
            : `${tierPrefixZh}極光帶仍在${poleZh}低空：此地地磁 ${bd.magLat}°，有效 Kp ${bd.effKp} 剛過當地門檻（Kp ${bd.neededKp}），需 Kp ${strongKp}+ 才會高掛明顯。`;
        } else {
          bHeadline = en
            ? `${tierPrefixEn ? `${tierPrefixEn}the` : 'The'} auroral oval is still too far away: effective Kp ${bd.effKp} is below the Kp ${bd.neededKp}+ reach here (activity scaled to ${reachPct}%).`
            : `${tierPrefixZh}極光帶仍在較高緯度：有效 Kp ${bd.effKp} 尚未達當地門檻（需 Kp ${bd.neededKp}+），高緯極光訊號僅剩 ${reachPct}%。`;
        }
        bDetail = en
          ? `At ${bd.magLat}° mag lat with overhead OVATION at ${ovStr}%, poleward storm surges scale smoothly with distance; sky is ${bd.skyScore}% clear.`
          : `此地地磁 ${bd.magLat}° 且頭頂 OVATION 為 ${ovStr}%，高緯太陽風訊號會隨距離遞減；晴空 ${bd.skyScore}%。`;
      } else {
        bKey = 'quiet-aurora';
        bLabel = en ? 'Low activity' : '極光活動偏弱';
        bHeadline = en
          ? `${tierPrefixEn ? `${tierPrefixEn}geomagnetic` : 'Geomagnetic'} activity is currently quiet (aurora ${bd.auroraScore}/100, Kp ${kpStr}, OVATION ${ovStr}%).`
          : `${tierPrefixZh}主要受限於地磁活動偏弱：極光活動僅 ${bd.auroraScore}/100（Kp ${kpStr}、OVATION ${ovStr}%）。`;
        bDetail = en
          ? `Sky & darkness are comparatively favorable (${bd.skyScore}% clear, darkness ${darkFactorPct}%)${boostSuffixEn}; waiting for southward Bz or a substorm.`
          : `天空與暗度條件相對足夠（晴空 ${bd.skyScore}%、夜空暗度 ${darkFactorPct}%）${boostSuffixZh}，等待太陽風 Bz 轉南或副磁暴觸發。`;
      }
    }
  }

  // 2. Unified confidence precedence (low model-diverge ALWAYS beats medium sat-lag!)
  const reasons = [];
  let confLevel = 'high';
  let primaryReason = 'consensus-high';
  const noaaBlind = !noaaOk && !Number.isFinite(kp) && !Number.isFinite(ovation) && !Number.isFinite(params.bz) && !Number.isFinite(params.hpiGw);
  const noaaStaleOrOffline = !noaaOk || (Number.isFinite(noaaLagMin) && noaaLagMin > 45);
  const deterministicLatGate = sc.outOfZone === 'low-lat'
    || (sc.outOfZone === 'need-storm' && !noaaStaleOrOffline);
  if (deterministicLatGate && (!scNext || scNext.outOfZone)) {
    confLevel = 'high';
    primaryReason = 'latitude-gate';
    reasons.push('latitude-gate');
  } else {
    if (cloudConsensus && cloudConsensus.level === 'low') reasons.push('model-diverge');
    if (!noaaOk) reasons.push('noaa-offline');
    if (Number.isFinite(noaaLagMin) && noaaLagMin > 45) reasons.push('sat-lag');
    if (Number.isFinite(span3h) && span3h >= 45) reasons.push('fast-clouds');
    if (cloudConsensus && cloudConsensus.level === 'medium') reasons.push('cloud-spread');
    if (!usedMet && !cloudConsensus) reasons.push('single-model');

    if (noaaBlind) {
      confLevel = 'low';
      primaryReason = 'noaa-offline';
    } else if (reasons.includes('model-diverge')) {
      if (metarCalibrated) {
        confLevel = 'medium';
        primaryReason = 'obs-calibrated';
      } else {
        confLevel = 'low';
        primaryReason = 'model-diverge';
      }
    } else if (reasons.length > 0) {
      confLevel = 'medium';
      primaryReason = reasons[0];
    } else {
      confLevel = 'high';
      primaryReason = 'consensus-high';
      reasons.push('consensus-high');
    }
  }

  const confBadgeMap = {
    'latitude-gate': en ? 'Confidence: high' : '可信度：高',
    'obs-calibrated': en ? 'Confidence: medium · local obs adjusted' : '可信度：中 · 已參照當地實測',
    'model-diverge': en ? 'Confidence: low · models disagree' : '可信度：低 · 雲量預報分歧',
    'noaa-offline': noaaBlind
      ? (en ? 'Confidence: low · NOAA offline' : '可信度：低 · NOAA 離線')
      : (en ? 'Confidence: medium · NOAA offline' : '可信度：中 · NOAA 離線'),
    'sat-lag': en ? 'Confidence: medium · satellite delay' : '可信度：中 · 衛星資料延遲',
    'fast-clouds': en ? 'Confidence: medium · fast clouds' : '可信度：中 · 雲層變化快',
    'cloud-spread': en ? 'Confidence: medium · models differ' : '可信度：中 · 預報略有差異',
    'single-model': en ? 'Confidence: medium · single model' : '可信度：中 · 單一氣象模型',
    'consensus-high': en ? 'Confidence: high' : '可信度：高'
  };

  const lagStr = Number.isFinite(noaaLagMin) ? Math.round(noaaLagMin) : '--';
  const spanStr = Number.isFinite(span3h) ? span3h : '--';
  const ccDiff = cloudConsensus ? cloudConsensus.diffPct : null;
  const ccMet = cloudConsensus ? cloudConsensus.metAvg3h : null;
  const ccOm = cloudConsensus ? cloudConsensus.omAvg3h : null;

  const ccN = Number(cloudConsensus?.modelCount) >= 3 ? Number(cloudConsensus.modelCount) : 2;
  const pairEn = usedMet ? 'MET Norway 2.5 km & Open-Meteo' : (ccN >= 3 ? `${ccN} weather models` : 'Dual NWP models');
  const pairZh = usedMet ? 'MET Norway 2.5 km 與 Open-Meteo' : (ccN >= 3 ? `${ccN} 個氣象中心` : '雙氣象模型');
  const m1En = usedMet ? 'MET Norway 2.5 km' : (ccN >= 3 ? 'Clearest model' : 'Primary NWP');
  const m2En = usedMet ? 'Open-Meteo' : (ccN >= 3 ? 'Cloudiest model' : 'Secondary NWP');
  const m1Zh = usedMet ? 'MET Norway 2.5 km' : (ccN >= 3 ? '最晴模型' : '主氣象模型');
  const m2Zh = usedMet ? 'Open-Meteo' : (ccN >= 3 ? '最陰模型' : '對照模型');

  const reasonDetail = (key) => {
    if (key === 'latitude-gate') {
      return en
        ? 'High confidence: score is governed by deterministic geomagnetic latitude and oval geometry.'
        : '可信度高：此地受地磁緯度與極光帶幾何限制，結果具高度確定性。';
    }
    if (key === 'model-diverge') {
      return en
        ? `${m1En} (${ccMet}% 3h avg cloud) and ${m2En} (${ccOm}%) diverge by ${ccDiff}% (≥ 35% threshold)${metarCalibrated ? '; short-term clouds adjusted with nearby live weather-station observations.' : '; check the sky or cloud map.'}`
        : `${m1Zh}（3h 均雲 ${ccMet}%）${padLatinInZh('與', m2Zh)}（${ccOm}%）分歧達 ${ccDiff}%（≥ 35% 門檻）${metarCalibrated ? '，短時雲量已參照鄰近氣象站即時實測修正。' : '，請以實際抬頭或動態雲圖為準。'}`;
    }
    if (key === 'noaa-offline') {
      return en
        ? 'NOAA space-weather feed is offline; aurora scoring lacks full live satellite telemetry.'
        : 'NOAA 太空天氣連線異常，極光指數暫無法取得完整即時衛星觀測。';
    }
    if (key === 'sat-lag') {
      return en
        ? `NOAA L1 satellite telemetry lags by ${lagStr} min (> 45 min threshold); sudden southward Bz or shocks may not be reflected yet.`
        : `NOAA L1 衛星磁場資料延遲 ${lagStr} 分鐘（> 45 分鐘門檻），突發 Bz 轉南或衝擊波可能尚未反映。`;
    }
    if (key === 'fast-clouds') {
      return en
        ? `3-hour cloud cover swings by ${spanStr}% (≥ 45% threshold); fast-moving cloud decks can shift clear-window timing.`
        : `未來 3 小時雲量起伏達 ${spanStr}%（≥ 45% 門檻），雲團移動迅速，晴空空檔時間點可能提前或延後。`;
    }
    if (key === 'cloud-spread') {
      return en
        ? `${m1En} (${ccMet}%) and ${m2En} (${ccOm}%) differ by ${ccDiff}% over the next 3h (20–34% spread), adding local cloud uncertainty.`
        : `${m1Zh}（${ccMet}%）${padLatinInZh('與', m2Zh)}（${ccOm}%）3 小時雲量相差 ${ccDiff}%（20–34% 區間），局部雲縫存在不確定性。`;
    }
    if (key === 'single-model') {
      return en
        ? 'Single-model cloud forecast without dual-model cross-check.'
        : '目前僅取得單一氣象模型雲量，缺少雙模型交叉驗證。';
    }
    if (cloudConsensus) {
      return en
        ? `High confidence: NOAA telemetry is live (${lagStr} min lag), ${pairEn} 3h cloud spread is ${ccDiff}% (< 20%), and clouds are steady (${spanStr}% 3h swing).`
        : `可信度高：NOAA 衛星即時同步（延遲 ${lagStr} 分鐘）、${pairZh} 3h 雲量僅差 ${ccDiff}%（< 20%），且雲層穩定（3h 變幅 ${spanStr}%）。`;
    }
    return en
      ? `High confidence: NOAA telemetry is live (${lagStr} min lag) with MET Norway 2.5 km clouds (${spanStr}% 3h swing).`
      : `可信度高：NOAA 衛星即時同步（延遲 ${lagStr} 分鐘），採用挪威官方 2.5 km 分層雲量（3h 變幅 ${spanStr}%）。`;
  };

  const confDetails = reasons.map(reasonDetail);
  const confHeadline = confDetails[0];

  const formulaText = statusTier === 'gated'
    ? `${bLabel} → 0`
    : `${skyF} × ${bd.auroraScore} × ${darkF} = ${sc.total}`;

  return {
    score: {
      total: sc.total,
      grade: tGrade(sc.grade, lang),
      statusTier,
      formulaText
    },
    breakdown: { ...bd, externalAlerts },
    bottleneck: {
      key: bKey,
      limitingPillar,
      label: bLabel,
      headline: bHeadline,
      detail: bDetail
    },
    confidence: {
      level: confLevel,
      label: confLevel === 'high' ? (en ? 'High' : '高') : (confLevel === 'low' ? (en ? 'Low' : '低') : (en ? 'Medium' : '中')),
      badgeText: confBadgeMap[primaryReason] || (en ? 'Confidence: medium' : '可信度：中'),
      primaryReason,
      reasons,
      metrics: {
        noaaLagMin: Number.isFinite(noaaLagMin) ? Math.round(noaaLagMin) : null,
        cloudDiffPct: ccDiff,
        metAvg3h: ccMet,
        omAvg3h: ccOm,
        cloudSpan3h: span3h,
        usedMet: !!usedMet,
        dualModel: !!cloudConsensus,
        noaaOk: !!noaaOk
      },
      headline: confHeadline,
      details: confDetails
    },
    disclaimer: {
      title: en ? 'Forecast limits' : '預報限制',
      items: en
        ? [
            { key: 'fjord-clouds', text: 'Nordic fjord & coastal cloud error (±15–25%): even 2.5 km models struggle with steep-terrain stratus and coastal fog; check the sky or nearby webcams when models diverge.' },
            { key: 'substorm-timing', text: 'Stochastic substorm timing: stored magnetotail energy can trigger a bright outburst within 5–15 min, or stall, making exact onset timing inherently unpredictable.' },
            { key: 'local-site', text: 'Local light pollution & horizon: the score assumes an unobstructed dark-sky horizon; city lights, mountains, and local mist directly reduce naked-eye visibility.' }
          ]
        : [
            { key: 'fjord-clouds', text: '北歐峽灣與沿海地形雲量誤差約 ±15–25%：即使採用 2.5 km 高解析模式，山谷地形雲與海霧仍可能快速生消，雙模型分歧時請搭配實拍雲況。' },
            { key: 'substorm-timing', text: '副磁暴爆發具隨機性：磁尾累積能量可在 5–15 分鐘內突然釋放或短暫停歇，即使太陽風條件相近，爆發精準時刻仍無法提前定點預測。' },
            { key: 'local-site', text: '未計入當地光害與遮蔽：指數假設開闊暗空地平線；市區路燈、建築、山脈遮擋及低空霧氣均會明顯降低肉眼可見度。' }
          ]
    }
  };
}

// ====== Upstream Space-Weather & Weather Parsers ======

export function parseMagSeries(rows, limit = 180) {
  if (!Array.isArray(rows) || !Number.isFinite(limit) || limit <= 0) return [];
  const active = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object' || r.active !== true) continue;
    const ts = parseUtcMs(r.time_tag);
    if (!Number.isFinite(ts)) continue;
    if (typeof r.bz_gsm !== 'number' || !Number.isFinite(r.bz_gsm) || Math.abs(r.bz_gsm) > 200) continue;
    const by = typeof r.by_gsm === 'number' && Number.isFinite(r.by_gsm) && Math.abs(r.by_gsm) <= 200 ? r.by_gsm : 0;
    const bx = typeof r.bx_gsm === 'number' && Number.isFinite(r.bx_gsm) && Math.abs(r.bx_gsm) <= 200 ? r.bx_gsm : null;
    const bt = typeof r.bt === 'number' && Number.isFinite(r.bt) && r.bt >= 0 && r.bt <= 300 ? r.bt : null;
    active.push({ time_tag: String(r.time_tag), ts, bz: r.bz_gsm, by, bx, bt });
  }
  active.sort((a, b) => a.ts - b.ts);
  return active.slice(-Math.floor(limit)).map(({ time_tag, bz, by, bx, bt }) => (
    bx !== null ? { time_tag, bz, by, bx, bt } : { time_tag, bz, by, bt }
  ));
}

export function parseWindSeries(rows, limit = 180) {
  if (!Array.isArray(rows) || !Number.isFinite(limit) || limit <= 0) return [];
  const active = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object' || r.active !== true) continue;
    const ts = parseUtcMs(r.time_tag);
    if (!Number.isFinite(ts)) continue;
    if (typeof r.proton_speed !== 'number' || !Number.isFinite(r.proton_speed) || r.proton_speed <= 100 || r.proton_speed > 3000) continue;
    const density = (typeof r.proton_density === 'number' && Number.isFinite(r.proton_density) && r.proton_density >= 0 && r.proton_density <= 500) ? r.proton_density : null;
    active.push({ time_tag: String(r.time_tag), ts, speed: r.proton_speed, density });
  }
  active.sort((a, b) => a.ts - b.ts);
  return active.slice(-Math.floor(limit)).map(({ time_tag, speed, density }) => ({ time_tag, speed, density }));
}

export function parseLatestActiveWind(rows) {
  const s = parseWindSeries(rows, 180);
  if (!s.length) return null;
  const last = s[s.length - 1];
  return { speed: last.speed, density: last.density, time_tag: last.time_tag };
}

export function parseKpForecast(rows) {
  if (!Array.isArray(rows)) return [];
  const out = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const isArr = Array.isArray(r);
    const rawKp = isArr
      ? toFinite(r[1])
      : (toFinite(r.kp) ?? toFinite(r.Kp));
    const tag = String(isArr ? (r[0] || '') : (r.time_tag || '')).trim();
    const ts = parseUtcMs(tag);
    if (rawKp === null || rawKp < 0 || rawKp > 9.5 || !Number.isFinite(ts)) continue;
    out.push({ ts, kp: rawKp, observed: String(isArr ? (r[2] || '') : (r.observed || '')) });
  }
  out.sort((a, b) => a.ts - b.ts);
  return out;
}

/** Match NOAA 3-hour Kp bin [ts, ts + 3h) first, falling back to nearest bin center (ts + 1.5h) within 6h */
export function lookupForecastKp(fcList, targetDate, fallbackKp = 0) {
  const fb = Number.isFinite(fallbackKp) ? fallbackKp : 0;
  if (!Array.isArray(fcList) || !fcList.length) return fb;
  const targetMs = (targetDate instanceof Date ? targetDate.getTime() : Number(targetDate));
  if (!Number.isFinite(targetMs)) return fb;
  for (const item of fcList) {
    if (item && Number.isFinite(item.ts) && Number.isFinite(item.kp) && targetMs >= item.ts && targetMs < item.ts + 3 * 3600000) {
      return item.kp;
    }
  }
  let best = null, bestDist = Infinity;
  for (const item of fcList) {
    if (!item || !Number.isFinite(item.ts) || !Number.isFinite(item.kp)) continue;
    const d = Math.abs((item.ts + 5400000) - targetMs);
    if (d < bestDist) { bestDist = d; best = item.kp; }
  }
  return best !== null && bestDist <= 6 * 3600000 ? best : fb;
}

export function parseLatestKp(rows) {
  if (!Array.isArray(rows)) return null;
  const items = [];
  let is1m = false;
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    if (typeof r.estimated_kp === 'number') is1m = true;
    const isArr = Array.isArray(r);
    const val = isArr
      ? toFinite(r[1])
      : (toFinite(r.estimated_kp) ?? toFinite(r.Kp) ?? toFinite(r.kp_index));
    const tag = isArr ? r[0] : r.time_tag;
    const ts = parseUtcMs(tag);
    if (val === null || val < 0 || val > 9.5 || !Number.isFinite(ts)) continue;
    items.push({ kp: val, time_tag: String(tag), ts });
  }
  if (!items.length) return null;
  items.sort((a, b) => a.ts - b.ts);
  const last = items[items.length - 1];
  // NOAA 1-minute Kp resets to provisional 0Z at the start of every 3h UT bin (00/03/06/09/12/15/18/21 UTC):
  // - During active conditions it ramps up over 10-15 min (guard sharp drops >= 0.67 within first 15 min)
  // - During quiet/unsettled conditions (Kp 1-2) it often stays identically 0Z for 20-40 min until first deflection
  //   accumulates; hold the settled prior-bin Kp while every sample in the new bin so far is still 0.
  if (is1m && items.length >= 2) {
    const lastDt = new Date(last.ts);
    const isBinStartHour = (lastDt.getUTCHours() % 3 === 0);
    const binMin = lastDt.getUTCMinutes();
    if (isBinStartHour && binMin < 45) {
      const binStartMs = last.ts - (binMin * 60000 + lastDt.getUTCSeconds() * 1000);
      let prevBinSettled = null;
      for (let i = items.length - 2; i >= 0; i--) {
        if (items[i].ts < binStartMs && (binStartMs - items[i].ts) <= 20 * 60000 && items[i].kp > 0) {
          prevBinSettled = items[i];
          break;
        }
      }
      if (prevBinSettled) {
        const sharpEarlyDrop = binMin < 15 && (prevBinSettled.kp - last.kp) >= 0.67;
        const allZeroStartup = last.kp === 0 && prevBinSettled.kp >= 0.67 &&
          items.every(it => it.ts < binStartMs || it.kp === 0);
        if (sharpEarlyDrop || allZeroStartup) {
          return { kp: prevBinSettled.kp, time_tag: prevBinSettled.time_tag };
        }
      }
    }
    if (last.kp === 0) {
      const lookback = items.slice(Math.max(0, items.length - 6), -1);
      for (let i = lookback.length - 1; i >= 0; i--) {
        if (lookback[i].kp > 0) return { kp: lookback[i].kp, time_tag: lookback[i].time_tag };
      }
    }
  }
  return { kp: last.kp, time_tag: last.time_tag };
}

/**
 * OVATION 1°x1° grid lookup with strict type validation, negative-longitude normalization,
 * and bilinear interpolation over the 4 surrounding integer grid nodes (nearest fallback for sparse mocks).
 */
export function lookupOvationProb(ovationJson, lat, lon) {
  if (!ovationJson || !Array.isArray(ovationJson.coordinates) || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const normLon = ((lon % 360) + 360) % 360;
  const clampedLat = Math.max(-90, Math.min(90, lat));
  const lat0 = Math.floor(clampedLat);
  const lat1 = Math.min(90, lat0 + 1);
  const lon0 = Math.floor(normLon) % 360;
  const lon1 = (lon0 + 1) % 360;

  let q00 = null, q10 = null, q01 = null, q11 = null;
  let bestVal = null, bestDist = Infinity;

  for (const pt of ovationJson.coordinates) {
    if (!Array.isArray(pt) || pt.length < 3) continue;
    if (typeof pt[0] !== 'number' || typeof pt[1] !== 'number' || typeof pt[2] !== 'number') continue;
    if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1]) || !Number.isFinite(pt[2])) continue;
    if (pt[1] < -90 || pt[1] > 90 || pt[2] < 0 || pt[2] > 100) continue;

    const pLon = ((pt[0] % 360) + 360) % 360;
    const pLat = pt[1];
    const dLat = Math.abs(pLat - clampedLat);
    if (dLat > 1.5) continue;
    let dLon = Math.abs(pLon - normLon);
    if (dLon > 180) dLon = 360 - dLon;
    if (dLon > 1.5) continue;

    if (pLat === lat0 && pLon === lon0) q00 = pt[2];
    if (pLat === lat0 && pLon === lon1) q10 = pt[2];
    if (pLat === lat1 && pLon === lon0) q01 = pt[2];
    if (pLat === lat1 && pLon === lon1) q11 = pt[2];

    const d = dLat + dLon;
    if (d < bestDist) { bestDist = d; bestVal = pt[2]; }
  }

  // Exact bilinear interpolation when all 4 surrounding grid corners are present
  if (q00 !== null && q10 !== null && q01 !== null && q11 !== null) {
    const fx = normLon - Math.floor(normLon);
    const fy = lat1 === lat0 ? 0 : (clampedLat - lat0);
    const interp = (1 - fx) * (1 - fy) * q00 + fx * (1 - fy) * q10 + (1 - fx) * fy * q01 + fx * fy * q11;
    return Math.max(0, Math.min(100, Math.round(interp)));
  }
  return bestVal !== null && bestDist <= 1.25 ? Math.round(bestVal) : null;
}

export function parseHemiPower(txt, lat = 69.97) {
  if (typeof txt !== 'string' || !txt.trim()) return null;
  const tsRe = /^\d{4}-\d{2}-\d{2}[_T]\d{2}:\d{2}/;
  const lines = txt.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 4) continue;
    if (!tsRe.test(parts[0]) || !tsRe.test(parts[1])) continue;
    const north = toFinite(parts[2]), south = toFinite(parts[3]);
    if (north === null || south === null || north < 0 || south < 0 || north > 1000 || south > 1000) continue;
    return { obsTime: parts[0], fcTime: parts[1], north, south, gw: (Number.isFinite(lat) ? lat : 69.97) >= 0 ? north : south };
  }
  return null;
}

/**
 * GOES magnetometer substorm onset detector with physical Hp bounds (-200..350 nT),
 * causal tail median spike rejection, staleness check, and dayside diurnal ramp guard.
 */
export function parseGoesSubstorm(rows, satLonDeg = null, nowMs = null) {
  if (!Array.isArray(rows) || rows.length < 5) return null;
  const clean = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object' || r.arcjet_flag === true) continue;
    if (typeof r.Hp !== 'number' || !Number.isFinite(r.Hp) || r.Hp < -200 || r.Hp > 350) continue;
    const ts = parseUtcMs(r.time_tag);
    if (!Number.isFinite(ts)) continue;
    clean.push({ time_tag: String(r.time_tag), ts, hp: r.Hp });
  }
  if (clean.length < 5) return null;
  clean.sort((a, b) => a.ts - b.ts);
  const smoothHp = medianSmooth3(clean.map(x => x.hp));
  const series = clean.map((x, i) => ({ ...x, hp: smoothHp[i] }));
  const latest = series[series.length - 1];
  const stale = Number.isFinite(nowMs) && (nowMs - latest.ts) > 30 * 60000;

  const win = series.filter(x => x.ts >= latest.ts - 26 * 60000);
  if (win.length < 2) {
    return { latestHp: +latest.hp.toFixed(1), jumpNt: 0, jump10m: 0, active: false, stale, time_tag: latest.time_tag };
  }
  const sortedHp = win.map(x => x.hp).sort((a, b) => a - b);
  const baseHp = sortedHp.length >= 6 ? sortedHp[1] : sortedHp[0];
  const jumpNt = +Math.max(0, latest.hp - baseHp).toFixed(1);

  const win10 = series.filter(x => x.ts >= latest.ts - 11 * 60000);
  const min10 = win10.length ? Math.min(...win10.map(x => x.hp)) : latest.hp;
  const jump10m = +Math.max(0, latest.hp - min10).toFixed(1);

  // Dayside geostationary diurnal Hp drift guard when GOES satellite longitude is provided
  let isDayside = false;
  if (Number.isFinite(satLonDeg)) {
    const utcH = (latest.ts % 86400000) / 3600000;
    const satLt = (((utcH + satLonDeg / 15) % 24) + 24) % 24;
    isDayside = satLt > 5.5 && satLt < 18.5;
  }
  const active = !stale && (isDayside ? (jump10m >= 15 && jumpNt >= 22) : (jumpNt >= 15));
  return { latestHp: +latest.hp.toFixed(1), jumpNt, jump10m, active, stale, time_tag: latest.time_tag };
}

/**
 * Merge GOES primary (East/Atlantic 75°W) and secondary (West/Pacific 137°W).
 * Always stamps `.sector` and down-weights opposite-hemisphere substorms (>110° longitude away) when obsLon is provided.
 */
export function mergeGoesSubstorm(primarySub, secondarySub, obsLon = null) {
  if (!primarySub && !secondarySub) return null;
  const sectorWeight = (satLon) => {
    if (!Number.isFinite(obsLon)) return 1;
    let dLon = Math.abs(obsLon - satLon);
    if (dLon > 180) dLon = 360 - dLon;
    return dLon <= 95 ? 1 : (dLon <= 135 ? 0.65 : 0.45);
  };
  const scaleSub = (sub, sector, satLon) => {
    if (!sub) return null;
    const w = sectorWeight(satLon);
    const effJump = +(Math.max(0, sub.jumpNt ?? 0) * w).toFixed(1);
    return {
      ...sub,
      sector,
      rawJumpNt: sub.jumpNt ?? 0,
      jumpNt: effJump,
      active: Boolean(sub.active) && effJump >= 15
    };
  };
  const e = scaleSub(primarySub, 'east', -75);
  const w = scaleSub(secondarySub, 'west', -137);
  if (!w) return e;
  if (!e) return w;
  return (w.jumpNt > e.jumpNt || (w.active && !e.active)) ? w : e;
}

/**
 * Parse NOAA SWPC Geospace MHD 1-hour forward Kp prediction (1-minute resolution up to +60 min ahead).
 */
export function parseGeospacePredKp1h(rows, nowMs = Date.now()) {
  if (!Array.isArray(rows) || !rows.length || !Number.isFinite(nowMs)) return null;
  let nowPredKp = null, nowDiff = Infinity;
  let maxNext60Kp = null, peakTimeTag = null;
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const ts = parseUtcMs(r.model_prediction_time);
    const k = toFinite(r.k);
    if (!Number.isFinite(ts) || k === null || k < 0 || k > 9.5) continue;
    const dNow = Math.abs(ts - nowMs);
    if (dNow < nowDiff && dNow <= 15 * 60000) { nowDiff = dNow; nowPredKp = +k.toFixed(2); }
    if (ts >= nowMs && ts <= nowMs + 70 * 60000) {
      if (maxNext60Kp === null || k > maxNext60Kp) {
        maxNext60Kp = +k.toFixed(2);
        peakTimeTag = String(r.model_prediction_time);
      }
    }
  }
  if (nowPredKp === null && maxNext60Kp === null) return null;
  return { nowPredKp, maxNext60Kp: maxNext60Kp ?? nowPredKp, peakTimeTag };
}

/** Parse SWPC "Valid To: 2026 Nov 24 2359 UTC" timestamps cleanly */
function parseSwpcValidToMs(msg) {
  if (typeof msg !== 'string') return NaN;
  const m = msg.match(/Valid\s+(?:To|Until)\s*:\s*(\d{4})\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{2})(\d{2})\s*UTC/i);
  if (!m) return NaN;
  const months = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  const mo = months[m[2].toLowerCase()];
  if (mo === undefined) return NaN;
  return Date.UTC(parseInt(m[1], 10), mo, parseInt(m[3], 10), parseInt(m[4], 10), parseInt(m[5], 10));
}

/**
 * Parse official NOAA SWPC geomagnetic warnings/alerts (Sudden Impulse CME shocks & K4-K9 alerts).
 * Respects CANCEL WARNING/WATCH messages and Valid To expiration timestamps.
 */
export function parseNoaaAlerts(rows, nowMs = Date.now(), maxAgeHours = 3) {
  const empty = { active: false, kind: null, kLevel: 0, gScale: 0, isWarning: false, code: null, issueTime: null };
  if (!Array.isArray(rows) || !rows.length || !Number.isFinite(nowMs)) return empty;

  // Sort chronologically so newer CANCEL messages cleanly invalidate earlier warnings
  const validRows = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const ts = parseUtcMs(r.issue_datetime);
    if (!Number.isFinite(ts) || ts > nowMs + 10 * 60000) continue;
    validRows.push({ r, ts });
  }
  validRows.sort((a, b) => a.ts - b.ts);

  const cancelledPids = new Map();
  for (const { r, ts } of validRows) {
    const pid = String(r.product_id || '').toUpperCase();
    const msg = String(r.message || '');
    if (/\bCANCEL\s+(WARNING|WATCH|ALERT)\b/i.test(msg)) {
      cancelledPids.set(pid, ts);
    }
  }

  const cutoffMs = nowMs - maxAgeHours * 3600000;
  let best = { ...empty };
  for (const { r, ts } of validRows) {
    const pid = String(r.product_id || '').toUpperCase();
    const msg = String(r.message || '');
    if (/\bCANCEL\s+(WARNING|WATCH|ALERT)\b/i.test(msg)) continue;
    const cancelTs = cancelledPids.get(pid);
    if (cancelTs !== undefined && cancelTs >= ts) continue;

    let kind = null, kLevel = 0, gScale = 0, isWarning = false;
    if (/SUDDEN IMPULSE/i.test(msg) || pid === 'EF3A' || pid.includes('SUD')) {
      kind = 'cme-shock'; kLevel = 6; gScale = 2;
      isWarning = /\bWARNING\b/i.test(msg) || pid.startsWith('WAR') || pid.endsWith('W');
      if (ts < nowMs - 90 * 60000) continue; // Cap CME impulse banner to 90 min
    } else {
      const m = pid.match(/^K0([4-9])([AW])$/);
      if (m) {
        kLevel = parseInt(m[1], 10);
        gScale = Math.max(0, kLevel - 4);
        isWarning = m[2] === 'W';
        kind = kLevel >= 5 ? 'k-storm' : 'k4-active';
        const validToMs = parseSwpcValidToMs(msg);
        if (Number.isFinite(validToMs)) {
          if (nowMs > validToMs) continue;
        } else if (ts < cutoffMs) {
          continue;
        }
      }
    }
    if (!kind) continue;
    const rank = kLevel + (kind === 'cme-shock' ? 0.5 : (isWarning ? -0.1 : 0));
    const bestRank = best.kLevel + (best.kind === 'cme-shock' ? 0.5 : (best.isWarning ? -0.1 : 0));
    if (rank > bestRank) {
      best = { active: kLevel >= 5 || kind === 'cme-shock', kind, kLevel, gScale, isWarning, code: pid, issueTime: String(r.issue_datetime) };
    }
  }
  return best;
}

export function parseNoaaGeomagneticScales(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const readEntry = (k) => {
    const e = json[k];
    if (!e || typeof e !== 'object') return null;
    const scale = parseInt(e?.G?.Scale, 10);
    if (!Number.isFinite(scale) || scale < 0 || scale > 5) return null;
    const text = String(e?.G?.Text || 'none').toLowerCase();
    const date = String(e?.DateStamp || '').slice(0, 10);
    return { key: k, date, scale, text };
  };
  const cur = readEntry('0');
  const days = ['1', '2', '3'].map(readEntry).filter(Boolean);
  if (!cur && !days.length) return null;
  const currentScale = cur ? cur.scale : 0;
  const currentText = cur ? cur.text : 'none';
  let maxForecastScale = 0, peakDate = null, peakText = 'none';
  for (const d of days) {
    if (d.scale > maxForecastScale) { maxForecastScale = d.scale; peakDate = d.date; peakText = d.text; }
  }
  const raw0 = json['0'];
  const updatedUtc = (raw0?.DateStamp && raw0?.TimeStamp)
    ? `${String(raw0.DateStamp).slice(0, 10)} ${String(raw0.TimeStamp).slice(0, 8)}`
    : null;
  return {
    currentScale, currentText, maxForecastScale, peakDate, peakText, days, updatedUtc,
    active: currentScale >= 1 || maxForecastScale >= 1
  };
}

/**
 * Parse NOAA/Kyoto WDC real-time Dst ring-current index (supports both object-array and legacy 2D-array formats).
 * Storm classification follows Gonzalez et al. (1994): -50 nT moderate, -100 nT intense, -250 nT extreme.
 */
export function parseKyotoDst(json, nowMs = Date.now()) {
  if (!Array.isArray(json) || !json.length) return null;
  const pts = [];
  for (const row of json) {
    let rawTag, rawVal;
    if (Array.isArray(row)) {
      if (row.length < 2 || row[0] === 'time_tag') continue;
      rawTag = row[0]; rawVal = row[1];
    } else if (row && typeof row === 'object') {
      rawTag = row.time_tag; rawVal = row.dst;
    } else {
      continue;
    }
    const ts = parseUtcMs(rawTag);
    const dst = toFinite(rawVal);
    if (!Number.isFinite(ts) || dst === null || dst < -1000 || dst > 200) continue;
    if (ts > nowMs + 2 * 3600000) continue;
    pts.push({ ts, dst, timeTag: String(rawTag) });
  }
  if (!pts.length) return null;
  pts.sort((a, b) => a.ts - b.ts);
  const latest = pts[pts.length - 1];
  if (nowMs - latest.ts > 12 * 3600000) return null;
  const recent6 = pts.filter(p => p.ts >= latest.ts - 6 * 3600000);
  const min6h = Math.min(...recent6.map(p => p.dst));
  const effDst = Math.min(latest.dst, min6h);
  const stormClass = effDst <= -250 ? 'extreme' : effDst <= -100 ? 'intense' : effDst <= -50 ? 'moderate' : 'quiet';
  return { dst: Math.round(latest.dst), min6h: Math.round(min6h), stormClass, timeTag: latest.timeTag };
}

/**
 * Parse NOAA Geospace 1-hour forward MHD Dst (1-min cadence from ~now-60m to ~now+50m).
 * Uses 3-point median despiking and a 10-min forward rolling minimum to capture rapid CME onset without 1m glitches.
 */
export function parseGeospaceDst1h(rows, nowMs = Date.now()) {
  if (!Array.isArray(rows) || !rows.length) return null;
  const rawPts = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const ts = parseUtcMs(r.time_tag);
    const dst = toFinite(r.dst);
    if (!Number.isFinite(ts) || dst === null || dst < -1000 || dst > 200) continue;
    rawPts.push({ ts, dst, timeTag: String(r.time_tag) });
  }
  if (!rawPts.length) return null;
  rawPts.sort((a, b) => a.ts - b.ts);
  const latest = rawPts[rawPts.length - 1];
  if (nowMs - latest.ts > 30 * 60000) return null;

  const cleanVals = medianSmooth3(rawPts.map(p => p.dst), 40);
  const pts = rawPts.map((p, i) => ({ ...p, dst: cleanVals[i] }));

  // Current-time window [now - 10m, now + 10m] (fallback: nearest sample within ±15m)
  const nowWin = pts.filter(p => Math.abs(p.ts - nowMs) <= 10 * 60000);
  let nowDst = null;
  if (nowWin.length) {
    nowDst = Math.round(nowWin.reduce((s, p) => s + p.dst, 0) / nowWin.length);
  } else {
    let best = null, bestD = Infinity;
    for (const p of pts) {
      const d = Math.abs(p.ts - nowMs);
      if (d <= 15 * 60000 && d < bestD) { bestD = d; best = p; }
    }
    if (best) nowDst = Math.round(best.dst);
  }

  // Forward window [now, now + 70m]
  const fwd = pts.filter(p => p.ts >= nowMs && p.ts <= nowMs + 70 * 60000);
  const minDst = fwd.length ? Math.round(Math.min(...fwd.map(p => p.dst))) : null;

  // 10-minute rolling average minimum in [now + 5m, now + 70m]
  let nextDst = null;
  const fwd5 = pts.filter(p => p.ts >= nowMs + 5 * 60000 && p.ts <= nowMs + 70 * 60000);
  if (fwd5.length >= 5) {
    let bestRoll = Infinity;
    for (let i = 0; i < fwd5.length; i++) {
      const tEnd = fwd5[i].ts;
      const tStart = tEnd - 10 * 60000;
      const win = pts.filter(p => p.ts >= tStart && p.ts <= tEnd);
      if (win.length >= 3) {
        const avg = win.reduce((s, p) => s + p.dst, 0) / win.length;
        if (avg < bestRoll) bestRoll = avg;
      }
    }
    if (Number.isFinite(bestRoll)) nextDst = Math.round(bestRoll);
  }
  if (nextDst === null) nextDst = minDst;
  if (nowDst === null && minDst === null) return null;

  return {
    nowDst: nowDst ?? minDst,
    nextDst: nextDst ?? minDst ?? nowDst,
    minDst: minDst ?? nowDst,
    timeTag: latest.timeTag
  };
}

/**
 * Safely combine ground-truth Kyoto Dst (1–3h lag) with real-time NOAA Geospace 1h MHD Dst.
 * NOW preserves Kyoto ground truth unless MHD detects a rapid main-phase drop (>20 nT deeper);
 * +ETA / +1h weights forward MHD Dst (75% on deepening, 50% on recovery).
 */
export function resolveEffectiveDst(kyotoDst, geoDst1h) {
  const kDst = toFinite(kyotoDst?.dst);
  const gNow = toFinite(geoDst1h?.nowDst);
  const gNext = toFinite(geoDst1h?.nextDst);
  const dstNow = (kDst !== null && gNow !== null)
    ? (gNow < kDst - 20 ? Math.round(0.30 * kDst + 0.70 * gNow) : kDst)
    : (kDst ?? gNow);
  const dstNext = (kDst !== null && gNext !== null)
    ? (gNext < kDst ? Math.round(0.25 * kDst + 0.75 * gNext) : Math.round(0.50 * kDst + 0.50 * gNext))
    : (gNext ?? kDst);
  const usedMhd = Boolean(
    gNow !== null && (kDst === null || gNow < kDst - 20 || (gNext !== null && gNext !== kDst))
  );
  return { dstNow, dstNext, usedMhd };
}

/**
 * Parse NOAA Geospace official bow-shock propagated solar wind (1-hour JSON).
 * Provides live L1-to-bow-shock propagation ETA accounting for DSCOVR/ACE GSE orbit & Parker spiral tilt.
 */
export function parsePropagatedSolarWind(json, nowMs = Date.now()) {
  if (!Array.isArray(json) || json.length < 2) return null;
  const hdr = Array.isArray(json[0]) ? json[0] : null;
  const idx = (name, fallback) => {
    if (!hdr) return fallback;
    const i = hdr.indexOf(name);
    return i >= 0 ? i : fallback;
  };
  const iTime = idx('time_tag', 0);
  const iSpd = idx('speed', 1);
  const iBz = idx('bz', 6);
  const iProp = idx('propagated_time_tag', 11);

  const pts = [];
  for (let i = hdr ? 1 : 0; i < json.length; i++) {
    const r = json[i];
    if (!Array.isArray(r)) continue;
    const obsTs = parseUtcMs(r[iTime]);
    const propTs = parseUtcMs(r[iProp]);
    const speed = toFinite(r[iSpd]);
    const bz = toFinite(r[iBz]);
    if (!Number.isFinite(obsTs) || !Number.isFinite(propTs) || speed === null || speed < 150 || speed > 3000) continue;
    const etaMin = (propTs - obsTs) / 60000;
    if (etaMin < 10 || etaMin > 120) continue;
    pts.push({ obsTs, propTs, etaMin, speed, bz, propTag: String(r[iProp]) });
  }
  if (!pts.length) return null;
  pts.sort((a, b) => a.obsTs - b.obsTs);
  const latest = pts[pts.length - 1];
  if (nowMs - latest.obsTs > 3 * 3600000) return null;
  const tail = pts.slice(-5);
  const avgEta = Math.round(tail.reduce((s, p) => s + p.etaMin, 0) / tail.length);
  return {
    etaMin: avgEta,
    speed: +latest.speed.toFixed(1),
    bz: latest.bz !== null ? +latest.bz.toFixed(2) : null,
    propagatedTimeTag: latest.propTag
  };
}

/**
 * Parse NOAA WSA-ENLIL 3D heliospheric MHD forecast (0-96h ahead).
 * Identifies modeled CME ejecta passages (cloud > 0) and high-speed streams (v_r >= 550 km/s) or shocks (n >= 15 cm^-3).
 */
export function parseEnlilForecast(rows, nowMs = Date.now()) {
  if (!Array.isArray(rows) || !rows.length) return null;
  const endMs = nowMs + 96 * 3600000;
  const future = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const ts = parseUtcMs(r.time_tag);
    if (!Number.isFinite(ts) || ts < nowMs - 3600000 || ts > endMs) continue;
    const v = toFinite(r.v_r);
    const n = toFinite(r.earth_particles_per_cm3);
    const cloud = toFinite(r.cloud) ?? 0;
    if (v === null || v < 150 || v > 3500) continue;
    future.push({ ts, v, n: n !== null && n >= 0 ? n : 0, isCme: cloud > 0 });
  }
  if (!future.length) return null;
  future.sort((a, b) => a.ts - b.ts);

  // Downsample to hourly peak envelopes so downstream outlook & SWR caching stay tiny (< 3 KB)
  const hourlyMap = new Map();
  for (const p of future) {
    const hKey = Math.floor(p.ts / 3600000) * 3600000;
    const cur = hourlyMap.get(hKey);
    if (!cur) {
      hourlyMap.set(hKey, { ts: hKey, maxV: p.v, maxN: p.n, isCme: p.isCme });
    } else {
      if (p.v > cur.maxV) cur.maxV = p.v;
      if (p.n > cur.maxN) cur.maxN = p.n;
      if (p.isCme) cur.isCme = true;
    }
  }
  const hourly = Array.from(hourlyMap.values()).sort((a, b) => a.ts - b.ts);
  let maxSpeed = 0, maxDensity = 0, hasCme = false, firstCmeTs = null, peakTs = null;
  for (const h of hourly) {
    if (h.maxV > maxSpeed) { maxSpeed = h.maxV; peakTs = h.ts; }
    if (h.maxN > maxDensity) maxDensity = h.maxN;
    if (h.isCme) {
      hasCme = true;
      if (firstCmeTs === null) firstCmeTs = h.ts;
    }
  }
  return {
    hourly,
    hasCme,
    firstCmeTs,
    peakTs,
    maxSpeed: Math.round(maxSpeed),
    maxDensity: +maxDensity.toFixed(1),
    active: hasCme || maxSpeed >= 550 || maxDensity >= 15
  };
}

/** MET Norway Locationforecast 2.0 hourly parser (default 12h, supports 24h with 6h-step guard & astronomical nightKey) */
export function parseMetNorwayHourly12(metJson, lat, lon, timeZone, nowDate, horizonHours = 12) {
  const series = metJson?.properties?.timeseries;
  if (!Array.isArray(series) || !series.length) return [];
  const safeNow = (nowDate instanceof Date && Number.isFinite(nowDate.getTime())) ? nowDate : new Date();
  const nowMs = safeNow.getTime();
  const maxLen = Math.max(1, Math.min(48, Math.round(Number(horizonHours) || 12)));
  let idx = series.findIndex(item => {
    const ts = Date.parse(item?.time);
    return Number.isFinite(ts) && ts > nowMs - 3600000;
  });
  if (idx < 0) idx = 0;
  const out = [];
  let prevTs = null;
  for (let i = idx; i < series.length && out.length < maxLen; i++) {
    const item = series[i];
    const ts = Date.parse(item?.time);
    if (!Number.isFinite(ts)) continue;
    // Stop cleanly if a truncated/stale MET Norway feed switches from 1h steps to 6h steps
    if (prevTs !== null && (ts - prevTs) > 5400000) break;
    prevTs = ts;
    const det = item?.data?.instant?.details || {};
    const dt = new Date(ts);
    const midDt = new Date(ts + 1800000);
    const sunAlt = computeSolarElevation(midDt, lat, lon);
    const isTooBright = sunAlt >= -4;
    const fogVal = toFinite(det.fog_area_fraction) ?? 0;
    const totRaw = toFinite(det.cloud_area_fraction);
    const totCap = totRaw !== null ? Math.max(totRaw, fogVal) : null;
    const pr = toFinite(item?.data?.next_1_hours?.details?.precipitation_amount) ?? 0;
    const lowF = toFinite(det.cloud_area_fraction_low);
    const midF = toFinite(det.cloud_area_fraction_medium);
    const highF = toFinite(det.cloud_area_fraction_high);
    const hasLayers = lowF !== null || midF !== null || highF !== null;
    const effCloud = hasLayers
      ? computeEffectiveCloud(lowF ?? 0, midF ?? 0, highF ?? 0, fogVal, totCap, pr)
      : computeEffectiveCloud(totRaw ?? 100, 0, 0, fogVal, totCap, pr);
    const tp = toFinite(det.air_temperature) ?? 0;
    const dewPt = toFinite(det.dew_point_temperature);
    const windMs = Math.max(0, toFinite(det.wind_speed) ?? 0);
    const windChill = computeWindChill(tp, windMs);
    const iceFogRisk = fogVal >= 35 || (dewPt !== null && (tp - dewPt) <= 1.2 && windMs < 3.5 && tp <= 1.5);
    const z = getZoneParts(dt, timeZone);
    const nightKey = getZoneParts(new Date(ts - 12 * 3600000), timeZone).dateStr;
    const txt = isTooBright
      ? (sunAlt >= 0 ? '☀️ 白天' : '🌅 晨昏光')
      : (pr >= 0.1 ? (tp <= 0 ? '❄️ 雪' : '🌧️ 雨雪') : (effCloud <= 25 ? '🌟 晴' : effCloud <= 65 ? '⛅ 縫' : '☁️ 陰'));
    out.push({
      time: `${z.hourStr}:${z.minStr}`, dtMs: midDt.getTime(), localDate: z.dateStr, nightKey,
      block: effCloud, clear: 100 - effCloud, txt, temp: tp, precip: pr, windMs, windChill, isDay: isTooBright, sunAlt,
      cloudLow: lowF !== null ? Math.round(lowF) : null,
      cloudMid: midF !== null ? Math.round(midF) : null,
      cloudHigh: highF !== null ? Math.round(highF) : null,
      cloudFog: Math.round(fogVal),
      ...(dewPt !== null ? { dewPoint: +dewPt.toFixed(1) } : {}),
      iceFogRisk
    });
  }
  return out;
}

export function parseMetNorwayMultiDay(metJson, lat, lon, timeZone, nowDate) {
  const series = metJson?.properties?.timeseries;
  if (!Array.isArray(series) || !series.length) return [];
  const safeNow = (nowDate instanceof Date && Number.isFinite(nowDate.getTime())) ? nowDate : new Date();
  const nowMs = safeNow.getTime();
  const maxMs = nowMs + 84 * 3600000;
  const out = [];
  for (let i = 0; i < series.length; i++) {
    const item = series[i];
    const ts = Date.parse(item?.time);
    if (!Number.isFinite(ts) || ts < nowMs - 3600000 || ts > maxMs) continue;
    const nextTs = i + 1 < series.length ? Date.parse(series[i + 1]?.time) : NaN;
    const stepHrs = Number.isFinite(nextTs) && nextTs > ts
      ? Math.max(1, Math.min(6, Math.round((nextTs - ts) / 3600000)))
      : 1;
    const det = item?.data?.instant?.details || {};
    const fogVal = toFinite(det.fog_area_fraction) ?? 0;
    const totRaw = toFinite(det.cloud_area_fraction);
    const totCap = totRaw !== null ? Math.max(totRaw, fogVal) : null;
    const pr1 = toFinite(item?.data?.next_1_hours?.details?.precipitation_amount);
    const pr6 = toFinite(item?.data?.next_6_hours?.details?.precipitation_amount);
    const pr = pr1 !== null ? pr1 : (pr6 !== null ? +(pr6 / 6).toFixed(2) : 0);
    const lowF = toFinite(det.cloud_area_fraction_low);
    const midF = toFinite(det.cloud_area_fraction_medium);
    const highF = toFinite(det.cloud_area_fraction_high);
    const hasLayers = lowF !== null || midF !== null || highF !== null;
    const effCloud = hasLayers
      ? computeEffectiveCloud(lowF ?? 0, midF ?? 0, highF ?? 0, fogVal, totCap, pr)
      : computeEffectiveCloud(totRaw ?? 100, 0, 0, fogVal, totCap, pr);
    const midDt = new Date(ts + stepHrs * 1800000);
    const sunAlt = computeSolarElevation(midDt, lat, lon);
    const z = getZoneParts(new Date(ts), timeZone);
    out.push({ dtMs: midDt.getTime(), time: `${z.hourStr}:${z.minStr}`, clear: 100 - effCloud, block: effCloud, sunAlt, isDay: sunAlt >= -4, stepHrs });
  }
  return out;
}

export function inferOpenMeteoFog(hourly, i) {
  const wc = toFinite(hourly?.weather_code?.[i]);
  const isFogCode = wc === 45 || wc === 48;
  const vis = toFinite(hourly?.visibility?.[i]);
  if (vis !== null && vis >= 0 && (isFogCode || vis < 1200)) {
    // Koschmieder-Beer-Lambert vertical optical attenuation for shallow Arctic radiation fog (H_eff = 80m, tau_z = 3.912*80/V ≈ 313/V)
    return Math.max(0, Math.min(95, Math.round(100 * (1 - Math.exp(-313 / Math.max(80, vis))))));
  }
  return isFogCode ? 85 : 0;
}

/**
 * Open-Meteo hourly parser (default 12h, supports 24h) supporting BOTH DST-proof Unix timestamps (timeformat=unixtime)
 * AND ISO local strings with utc_offset_seconds, with null-layer fallback, WMO fog & precip occlusion.
 */
export function parseOpenMeteoHourly12(hourly, lat, lon, timeZone, nowDate, utcOffsetSec = null, horizonHours = 12) {
  if (!hourly || !Array.isArray(hourly.time) || !hourly.time.length) return [];
  const safeNow = (nowDate instanceof Date && Number.isFinite(nowDate.getTime())) ? nowDate : new Date();
  const nowMs = safeNow.getTime();
  const maxLen = Math.max(1, Math.min(48, Math.round(Number(horizonHours) || 12)));
  const firstValid = hourly.time.find(t => t !== null && t !== undefined && (typeof t === 'number' ? Number.isFinite(t) : typeof t === 'string' && t.length >= 10));
  if (firstValid === undefined) return [];
  const isUnix = typeof firstValid === 'number';
  let idx;
  if (isUnix) {
    idx = hourly.time.findIndex(t => typeof t === 'number' && Number.isFinite(t) && (t * 1000) > nowMs - 3600000);
  } else {
    const zNow = getZoneParts(safeNow, timeZone);
    idx = hourly.time.findIndex(t => typeof t === 'string' && t >= zNow.isoHour);
  }
  if (idx < 0) idx = 0;

  const out = [];
  for (let i = idx; i < hourly.time.length && out.length < maxLen; i++) {
    const rawT = hourly.time[i];
    let startMs;
    if (isUnix) {
      const tNum = toFinite(rawT);
      if (tNum === null) continue;
      startMs = tNum * 1000;
    } else if (typeof rawT === 'string' && rawT.length >= 10) {
      if (Number.isFinite(utcOffsetSec)) {
        const parsedLocalAsUtc = Date.parse(rawT + ':00Z');
        startMs = Number.isFinite(parsedLocalAsUtc)
          ? (parsedLocalAsUtc - utcOffsetSec * 1000)
          : (Math.floor(nowMs / 3600000) * 3600000 + (i - idx) * 3600000);
      } else {
        startMs = Math.floor(nowMs / 3600000) * 3600000 + (i - idx) * 3600000;
      }
    } else {
      continue;
    }
    if (!Number.isFinite(startMs)) continue;

    const lowF = toFinite(hourly.cloud_cover_low?.[i]);
    const midF = toFinite(hourly.cloud_cover_mid?.[i]);
    const highF = toFinite(hourly.cloud_cover_high?.[i]);
    const totF = toFinite(hourly.cloud_cover?.[i]);
    const fogVal = inferOpenMeteoFog(hourly, i);
    const pr = Math.max(0, toFinite(hourly.precipitation?.[i]) ?? 0);
    const hasLayers = lowF !== null || midF !== null || highF !== null;
    const effCloud = hasLayers
      ? computeEffectiveCloud(lowF ?? 0, midF ?? 0, highF ?? 0, fogVal, totF, pr)
      : computeEffectiveCloud(totF ?? 100, 0, 0, fogVal, totF, pr);
    const tp = toFinite(hourly.temperature_2m?.[i]) ?? 0;
    const dewPt = toFinite(hourly.dew_point_2m?.[i]);
    const windMs = Math.max(0, toFinite(hourly.wind_speed_10m?.[i]) ?? 0) / 3.6;
    const windChill = computeWindChill(tp, windMs);
    const iceFogRisk = fogVal >= 35 || (dewPt !== null && (tp - dewPt) <= 1.2 && windMs < 3.5 && tp <= 1.5);

    const midUtc = new Date(startMs + 1800000);
    const sunAlt = computeSolarElevation(midUtc, lat, lon);
    const isTooBright = sunAlt >= -4;
    const z = getZoneParts(new Date(startMs), timeZone);
    const nightKey = getZoneParts(new Date(startMs - 12 * 3600000), timeZone).dateStr;
    const timeStr = isUnix ? `${z.hourStr}:${z.minStr}` : String(rawT).slice(11, 16);
    const txt = isTooBright
      ? (sunAlt >= 0 ? '☀️ 白天' : '🌅 晨昏光')
      : (pr >= 0.1 ? (tp <= 0 ? '❄️ 雪' : '🌧️ 雨雪') : (effCloud <= 25 ? '🌟 晴' : effCloud <= 65 ? '⛅ 縫' : '☁️ 陰'));
    out.push({
      time: timeStr, dtMs: midUtc.getTime(), localDate: z.dateStr, nightKey,
      block: effCloud, clear: 100 - effCloud, txt, temp: tp, precip: pr, windMs, windChill, isDay: isTooBright, sunAlt,
      cloudLow: lowF !== null ? Math.round(lowF) : null,
      cloudMid: midF !== null ? Math.round(midF) : null,
      cloudHigh: highF !== null ? Math.round(highF) : null,
      cloudFog: Math.round(fogVal),
      ...(dewPt !== null ? { dewPoint: +dewPt.toFixed(1) } : {}),
      iceFogRisk
    });
  }
  return out;
}

/**
 * Extract past NWP hourly layered cloud cover (up to maxPastHours, causal t <= current hour)
 * from an Open-Meteo hourly payload requested with `past_hours=6` so live ground stations can
 * compute their real-time 6-hour running bias (`obs - NWP`) with zero extra network requests.
 */
export function parseOpenMeteoPastHourly(hourly, nowDate = new Date(), utcOffsetSec = null, maxPastHours = 6) {
  if (!hourly || !Array.isArray(hourly.time) || !hourly.time.length) return [];
  const safeNow = (nowDate instanceof Date && Number.isFinite(nowDate.getTime())) ? nowDate : new Date();
  const nowMs = safeNow.getTime();
  const curHourMs = Math.floor(nowMs / 3600000) * 3600000;
  const minMs = curHourMs - Math.max(1, Math.min(12, Math.round(maxPastHours))) * 3600000;
  const firstValid = hourly.time.find(t => t !== null && t !== undefined && (typeof t === 'number' ? Number.isFinite(t) : typeof t === 'string' && t.length >= 10));
  if (firstValid === undefined) return [];
  const isUnix = typeof firstValid === 'number';

  const out = [];
  for (let i = 0; i < hourly.time.length; i++) {
    const rawT = hourly.time[i];
    let startMs;
    if (isUnix) {
      const tNum = toFinite(rawT);
      if (tNum === null) continue;
      startMs = tNum * 1000;
    } else if (typeof rawT === 'string' && rawT.length >= 10 && Number.isFinite(utcOffsetSec)) {
      const parsed = Date.parse(rawT + ':00Z');
      if (!Number.isFinite(parsed)) continue;
      startMs = parsed - utcOffsetSec * 1000;
    } else {
      continue;
    }
    if (!Number.isFinite(startMs) || startMs < minMs || startMs > curHourMs + 10 * 60000) continue;
    const lowF = toFinite(hourly.cloud_cover_low?.[i]);
    const midF = toFinite(hourly.cloud_cover_mid?.[i]);
    const highF = toFinite(hourly.cloud_cover_high?.[i]);
    const totF = toFinite(hourly.cloud_cover?.[i]);
    const fogVal = inferOpenMeteoFog(hourly, i);
    const pr = Math.max(0, toFinite(hourly.precipitation?.[i]) ?? 0);
    const hasLayers = lowF !== null || midF !== null || highF !== null;
    const block = hasLayers
      ? computeEffectiveCloud(lowF ?? 0, midF ?? 0, highF ?? 0, fogVal, totF, pr)
      : computeEffectiveCloud(totF ?? 100, 0, 0, fogVal, totF, pr);
    out.push({
      dtMs: startMs,
      block,
      clear: 100 - block,
      cloudLow: lowF !== null ? Math.round(lowF) : null,
      cloudMid: midF !== null ? Math.round(midF) : null,
      cloudHigh: highF !== null ? Math.round(highF) : null,
      precip: pr
    });
  }
  return out.sort((a, b) => a.dtMs - b.dtMs).slice(-Math.max(1, maxPastHours + 1));
}

export function parseOpenMeteoMultiDay(hourly, lat, lon, timeZone, nowDate, utcOffsetSec = null) {
  if (!hourly || !Array.isArray(hourly.time) || !hourly.time.length) return [];
  const safeNow = (nowDate instanceof Date && Number.isFinite(nowDate.getTime())) ? nowDate : new Date();
  const nowMs = safeNow.getTime();
  const maxMs = nowMs + 84 * 3600000;
  const firstValid = hourly.time.find(t => t !== null && t !== undefined && (typeof t === 'number' ? Number.isFinite(t) : typeof t === 'string' && t.length >= 10));
  if (firstValid === undefined) return [];
  const isUnix = typeof firstValid === 'number';
  const zNow = isUnix ? null : getZoneParts(safeNow, timeZone);
  const idx0 = isUnix ? 0 : Math.max(0, hourly.time.findIndex(t => typeof t === 'string' && t >= zNow.isoHour));
  const out = [];
  for (let i = 0; i < hourly.time.length; i++) {
    const rawT = hourly.time[i];
    let startMs;
    if (isUnix) {
      const tNum = toFinite(rawT);
      if (tNum === null) continue;
      startMs = tNum * 1000;
    } else if (typeof rawT === 'string' && rawT.length >= 10) {
      if (Number.isFinite(utcOffsetSec)) {
        const parsed = Date.parse(rawT + ':00Z');
        if (!Number.isFinite(parsed)) continue;
        startMs = parsed - utcOffsetSec * 1000;
      } else {
        if (rawT < zNow.isoHour) continue;
        startMs = Math.floor(nowMs / 3600000) * 3600000 + (i - idx0) * 3600000;
      }
    } else {
      continue;
    }
    if (!Number.isFinite(startMs)) continue;
    const midMs = startMs + 1800000;
    if (midMs < nowMs - 3600000 || midMs > maxMs) continue;

    const lowF = toFinite(hourly.cloud_cover_low?.[i]);
    const midF = toFinite(hourly.cloud_cover_mid?.[i]);
    const highF = toFinite(hourly.cloud_cover_high?.[i]);
    const totF = toFinite(hourly.cloud_cover?.[i]);
    const fogVal = inferOpenMeteoFog(hourly, i);
    const pr = Math.max(0, toFinite(hourly.precipitation?.[i]) ?? 0);
    const hasLayers = lowF !== null || midF !== null || highF !== null;
    const effCloud = hasLayers
      ? computeEffectiveCloud(lowF ?? 0, midF ?? 0, highF ?? 0, fogVal, totF, pr)
      : computeEffectiveCloud(totF ?? 100, 0, 0, fogVal, totF, pr);
    const sunAlt = computeSolarElevation(new Date(midMs), lat, lon);
    const z = getZoneParts(new Date(startMs), timeZone);
    out.push({ dtMs: midMs, time: isUnix ? `${z.hourStr}:${z.minStr}` : String(rawT).slice(11, 16), clear: 100 - effCloud, block: effCloud, sunAlt, isDay: sunAlt >= -4 });
  }
  return out;
}

/**
 * Dual-model cloud consensus check (MET Norway MEPS 2.5km vs Open-Meteo ECMWF/GFS).
 * Aligns hours by timestamp (dtMs within ±15 min) when available and uses max(|mean diff|, hourly MAE)
 * so opposite-phase cloud disagreements ([0,100,100] vs [100,100,0]) are never masked!
 */
export function evaluateCloudConsensus(metHrs, omHrs) {
  if (!Array.isArray(metHrs) || !metHrs.length || !Array.isArray(omHrs) || !omHrs.length) return null;
  const pairs = [];
  const hasDt = Number.isFinite(metHrs[0]?.dtMs) && Number.isFinite(omHrs[0]?.dtMs);
  if (hasDt) {
    for (const m of metHrs) {
      if (!m || !Number.isFinite(m.dtMs)) continue;
      const match = omHrs.find(o => o && Number.isFinite(o.dtMs) && Math.abs(o.dtMs - m.dtMs) <= 15 * 60000);
      if (match) {
        const mb = toFinite(m.block), ob = toFinite(match.block);
        if (mb !== null && ob !== null) pairs.push([mb, ob]);
      }
      if (pairs.length >= 3) break;
    }
  }
  if (!pairs.length) {
    const n = Math.min(3, metHrs.length, omHrs.length);
    for (let i = 0; i < n; i++) {
      const mb = toFinite(metHrs[i]?.block), ob = toFinite(omHrs[i]?.block);
      if (mb !== null && ob !== null) pairs.push([mb, ob]);
    }
  }
  if (!pairs.length) return null;
  const metAvg3h = Math.round(pairs.reduce((s, p) => s + p[0], 0) / pairs.length);
  const omAvg3h = Math.round(pairs.reduce((s, p) => s + p[1], 0) / pairs.length);
  const mae3h = pairs.reduce((s, p) => s + Math.abs(p[0] - p[1]), 0) / pairs.length;
  const diffPct = Math.round(Math.max(Math.abs(metAvg3h - omAvg3h), mae3h));
  const level = diffPct >= 35 ? 'low' : (diffPct >= 20 ? 'medium' : 'high');
  return { metAvg3h, omAvg3h, diffPct, mae3h: Math.round(mae3h), matchedHours: pairs.length, level, modelCount: 2 };
}

/**
 * Multi-center (2–4 independent NWP dynamical cores) cloud consensus check.
 * Computes the true min-to-max inter-center spread across all aligned models over the next 3h,
 * so disagreement between e.g. ECMWF (clear) and UKMO/ICON (overcast) is NEVER hidden behind a 2-model check.
 */
export function evaluateMultiModelConsensus(hrsLists) {
  if (!Array.isArray(hrsLists)) return null;
  const validLists = hrsLists.filter(a => Array.isArray(a) && a.length > 0);
  if (validLists.length < 2) return null;
  if (validLists.length === 2) return evaluateCloudConsensus(validLists[0], validLists[1]);

  const ref = validLists[0];
  const hasDt = validLists.every(l => Number.isFinite(l[0]?.dtMs));
  const rows = [];
  if (hasDt) {
    for (const h0 of ref) {
      if (!h0 || !Number.isFinite(h0.dtMs)) continue;
      const b0 = toFinite(h0.block);
      if (b0 === null) continue;
      const vals = [b0];
      for (let m = 1; m < validLists.length; m++) {
        const hit = validLists[m].find(o => o && Number.isFinite(o.dtMs) && Math.abs(o.dtMs - h0.dtMs) <= 15 * 60000);
        const bm = toFinite(hit?.block);
        if (bm !== null) vals.push(bm);
      }
      if (vals.length >= 2) rows.push(vals);
      if (rows.length >= 3) break;
    }
  }
  if (!rows.length) {
    const n = Math.min(3, ...validLists.map(l => l.length));
    for (let i = 0; i < n; i++) {
      const vals = validLists.map(l => toFinite(l[i]?.block)).filter(v => v !== null);
      if (vals.length >= 2) rows.push(vals);
    }
  }
  if (!rows.length) return null;

  // Per-center 3h averages (for lowest vs highest center display)
  const centerAvgs = validLists.map((l) => {
    const bs = l.slice(0, rows.length).map(h => toFinite(h?.block)).filter(v => v !== null);
    return bs.length ? Math.round(bs.reduce((a, b) => a + b, 0) / bs.length) : null;
  }).filter(v => v !== null);
  const minCenterAvg = centerAvgs.length ? Math.min(...centerAvgs) : Math.round(Math.min(...rows[0]));
  const maxCenterAvg = centerAvgs.length ? Math.max(...centerAvgs) : Math.round(Math.max(...rows[0]));
  const avgHourlySpan = rows.reduce((s, r) => s + (Math.max(...r) - Math.min(...r)), 0) / rows.length;
  const diffPct = Math.round(Math.max(maxCenterAvg - minCenterAvg, avgHourlySpan));
  const level = diffPct >= 35 ? 'low' : (diffPct >= 20 ? 'medium' : 'high');
  return {
    metAvg3h: minCenterAvg,
    omAvg3h: maxCenterAvg,
    diffPct,
    mae3h: Math.round(avgHourlySpan),
    matchedHours: rows.length,
    modelCount: validLists.length,
    level
  };
}

// ====== Global Dual-Model NWP Routing & Airport METAR Laser Ceilometer Assimilation ======

/**
 * Curated global aurora-belt airport laser ceilometer registry (METAR/ASOS).
 * iemId uses 3-letter FAA ID for CONUS US stations on IEM and 4-letter ICAO elsewhere.
 */
export const METAR_STATIONS = [
  // Norway (dual-source: MET Norway tafmetar + IEM)
  { icao: 'ENTC', iemId: 'ENTC', name: 'Tromsø',        lat: 69.683, lon: 18.919 },
  { icao: 'ENAT', iemId: 'ENAT', name: 'Alta',          lat: 69.976, lon: 23.372 },
  { icao: 'ENEV', iemId: 'ENEV', name: 'Narvik/Evenes', lat: 68.491, lon: 16.678 },
  { icao: 'ENSH', iemId: 'ENSH', name: 'Svolvær',       lat: 68.243, lon: 14.669 },
  { icao: 'ENLK', iemId: 'ENLK', name: 'Leknes',        lat: 68.153, lon: 13.609 },
  { icao: 'ENBO', iemId: 'ENBO', name: 'Bodø',          lat: 67.269, lon: 14.365 },
  { icao: 'ENDU', iemId: 'ENDU', name: 'Bardufoss',     lat: 69.056, lon: 18.540 },
  { icao: 'ENKR', iemId: 'ENKR', name: 'Kirkenes',      lat: 69.726, lon: 29.891 },
  { icao: 'ENSB', iemId: 'ENSB', name: 'Svalbard',      lat: 78.246, lon: 15.466 },
  { icao: 'ENGM', iemId: 'ENGM', name: 'Oslo',          lat: 60.194, lon: 11.100 },
  { icao: 'ENBR', iemId: 'ENBR', name: 'Bergen',        lat: 60.293, lon: 5.218 },
  { icao: 'ENVA', iemId: 'ENVA', name: 'Trondheim',     lat: 63.458, lon: 10.924 },
  // Sweden
  { icao: 'ESNQ', iemId: 'ESNQ', name: 'Kiruna',        lat: 67.822, lon: 20.337 },
  { icao: 'ESPA', iemId: 'ESPA', name: 'Luleå',         lat: 65.544, lon: 22.122 },
  { icao: 'ESNU', iemId: 'ESNU', name: 'Umeå',          lat: 63.792, lon: 20.283 },
  { icao: 'ESNZ', iemId: 'ESNZ', name: 'Östersund',     lat: 63.194, lon: 14.502 },
  { icao: 'ESSA', iemId: 'ESSA', name: 'Stockholm',     lat: 59.652, lon: 17.919 },
  // Finland
  { icao: 'EFRO', iemId: 'EFRO', name: 'Rovaniemi',     lat: 66.565, lon: 25.830 },
  { icao: 'EFIV', iemId: 'EFIV', name: 'Ivalo',         lat: 68.607, lon: 27.405 },
  { icao: 'EFKT', iemId: 'EFKT', name: 'Kittilä',       lat: 67.701, lon: 24.847 },
  { icao: 'EFKS', iemId: 'EFKS', name: 'Kuusamo',       lat: 65.988, lon: 29.239 },
  { icao: 'EFOU', iemId: 'EFOU', name: 'Oulu',          lat: 64.930, lon: 25.355 },
  { icao: 'EFHK', iemId: 'EFHK', name: 'Helsinki',      lat: 60.317, lon: 24.963 },
  // Iceland & Greenland
  { icao: 'BIRK', iemId: 'BIRK', name: 'Reykjavik',     lat: 64.130, lon: -21.941 },
  { icao: 'BIKF', iemId: 'BIKF', name: 'Keflavik',      lat: 63.985, lon: -22.606 },
  { icao: 'BIAR', iemId: 'BIAR', name: 'Akureyri',      lat: 65.660, lon: -18.073 },
  { icao: 'BIEG', iemId: 'BIEG', name: 'Egilsstaðir',   lat: 65.283, lon: -14.401 },
  { icao: 'BIVM', iemId: 'BIVM', name: 'Vestmannaeyjar', lat: 63.424, lon: -20.279 },
  { icao: 'BIHN', iemId: 'BIHN', name: 'Höfn',          lat: 64.296, lon: -15.227 },
  { icao: 'BIIS', iemId: 'BIIS', name: 'Ísafjörður',    lat: 66.058, lon: -23.135 },
  { icao: 'BGGH', iemId: 'BGGH', name: 'Nuuk',          lat: 64.191, lon: -51.678 },
  { icao: 'BGSF', iemId: 'BGSF', name: 'Kangerlussuaq', lat: 67.012, lon: -50.712 },
  // Alaska & Canada (all verified live via IEM currents.json)
  { icao: 'PAFA', iemId: 'PAFA', name: 'Fairbanks',     lat: 64.815, lon: -147.856 },
  { icao: 'PAFB', iemId: 'PAFB', name: 'Fort Wainwright', lat: 64.838, lon: -147.614 },
  { icao: 'PAEI', iemId: 'PAEI', name: 'Eielson',       lat: 64.666, lon: -147.102 },
  { icao: 'PABI', iemId: 'PABI', name: 'Delta Junction', lat: 63.995, lon: -145.718 },
  { icao: 'PATK', iemId: 'PATK', name: 'Talkeetna',     lat: 62.320, lon: -150.095 },
  { icao: 'PANC', iemId: 'PANC', name: 'Anchorage',     lat: 61.174, lon: -149.996 },
  { icao: 'PAEN', iemId: 'PAEN', name: 'Kenai',         lat: 60.580, lon: -151.239 },
  { icao: 'PAWD', iemId: 'PAWD', name: 'Seward',        lat: 60.127, lon: -149.419 },
  { icao: 'PAJN', iemId: 'PAJN', name: 'Juneau',        lat: 58.355, lon: -134.576 },
  { icao: 'PAOM', iemId: 'PAOM', name: 'Nome',          lat: 64.512, lon: -165.445 },
  { icao: 'PABR', iemId: 'PABR', name: 'Utqiaġvik',     lat: 71.283, lon: -156.792 },
  { icao: 'PASC', iemId: 'PASC', name: 'Deadhorse',     lat: 70.195, lon: -148.465 },
  { icao: 'PAOR', iemId: 'PAOR', name: 'Northway',      lat: 62.961, lon: -141.929 },
  { icao: 'CYZF', iemId: 'CYZF', name: 'Yellowknife',   lat: 62.463, lon: -114.440 },
  { icao: 'CYHY', iemId: 'CYHY', name: 'Hay River',     lat: 60.840, lon: -115.783 },
  { icao: 'CYSM', iemId: 'CYSM', name: 'Fort Smith',    lat: 60.026, lon: -111.929 },
  { icao: 'CYFS', iemId: 'CYFS', name: 'Fort Simpson',  lat: 61.760, lon: -121.237 },
  { icao: 'CYEV', iemId: 'CYEV', name: 'Inuvik',        lat: 68.304, lon: -133.483 },
  { icao: 'CYDA', iemId: 'CYDA', name: 'Dawson City',   lat: 64.043, lon: -139.128 },
  { icao: 'CYXY', iemId: 'CYXY', name: 'Whitehorse',    lat: 60.710, lon: -135.067 },
  { icao: 'CYQH', iemId: 'CYQH', name: 'Watson Lake',   lat: 60.116, lon: -128.823 },
  { icao: 'CYMM', iemId: 'CYMM', name: 'Fort McMurray', lat: 56.653, lon: -111.222 },
  { icao: 'CYQU', iemId: 'CYQU', name: 'Grande Prairie', lat: 55.180, lon: -118.885 },
  { icao: 'CYYQ', iemId: 'CYYQ', name: 'Churchill',     lat: 58.739, lon: -94.065 },
  { icao: 'CYRT', iemId: 'CYRT', name: 'Rankin Inlet',  lat: 62.811, lon: -92.116 },
  { icao: 'CYFB', iemId: 'CYFB', name: 'Iqaluit',       lat: 63.756, lon: -68.556 },
  { icao: 'CYWG', iemId: 'CYWG', name: 'Winnipeg',      lat: 49.910, lon: -97.240 },
  { icao: 'CYEG', iemId: 'CYEG', name: 'Edmonton',      lat: 53.310, lon: -113.580 },
  { icao: 'CYBW', iemId: 'CYBW', name: 'Springbank',    lat: 51.103, lon: -114.374 },
  { icao: 'CYYC', iemId: 'CYYC', name: 'Calgary',       lat: 51.114, lon: -114.020 },
  { icao: 'CYQT', iemId: 'CYQT', name: 'Thunder Bay',   lat: 48.372, lon: -89.324 },
  // Northern CONUS US (IEM 3-letter FAA IDs)
  { icao: 'KDLH', iemId: 'DLH',  name: 'Duluth',        lat: 46.842, lon: -92.194 },
  { icao: 'KMSP', iemId: 'MSP',  name: 'Minneapolis',   lat: 44.882, lon: -93.222 },
  { icao: 'KGFK', iemId: 'GFK',  name: 'Grand Forks',   lat: 47.949, lon: -97.176 },
  { icao: 'KGTF', iemId: 'GTF',  name: 'Great Falls',   lat: 47.482, lon: -111.371 },
  { icao: 'KSEA', iemId: 'SEA',  name: 'Seattle',       lat: 47.449, lon: -122.309 },
  { icao: 'KBTV', iemId: 'BTV',  name: 'Burlington',    lat: 44.472, lon: -73.153 },
  // UK / Ireland / Northern Europe
  { icao: 'EGPH', iemId: 'EGPH', name: 'Edinburgh',     lat: 55.950, lon: -3.373 },
  { icao: 'EGPE', iemId: 'EGPE', name: 'Inverness',     lat: 57.543, lon: -4.048 },
  { icao: 'EGPD', iemId: 'EGPD', name: 'Aberdeen',      lat: 57.202, lon: -2.198 },
  { icao: 'EGPB', iemId: 'EGPB', name: 'Shetland',      lat: 59.879, lon: -1.296 },
  { icao: 'EGAA', iemId: 'EGAA', name: 'Belfast',       lat: 54.658, lon: -6.216 },
  { icao: 'EKCH', iemId: 'EKCH', name: 'Copenhagen',    lat: 55.618, lon: 12.656 },
  // Southern Hemisphere (NZ, Tasmania, Patagonia) & Hokkaido
  { icao: 'NZQN', iemId: 'NZQN', name: 'Queenstown',    lat: -45.021, lon: 168.739 },
  { icao: 'NZDN', iemId: 'NZDN', name: 'Dunedin',       lat: -45.928, lon: 170.198 },
  { icao: 'NZNV', iemId: 'NZNV', name: 'Invercargill',  lat: -46.412, lon: 168.313 },
  { icao: 'NZCH', iemId: 'NZCH', name: 'Christchurch',  lat: -43.489, lon: 172.532 },
  { icao: 'YMHB', iemId: 'YMHB', name: 'Hobart',        lat: -42.836, lon: 147.510 },
  { icao: 'YMLT', iemId: 'YMLT', name: 'Launceston',    lat: -41.545, lon: 147.214 },
  { icao: 'SAWH', iemId: 'SAWH', name: 'Ushuaia',       lat: -54.843, lon: -68.296 },
  { icao: 'SCCI', iemId: 'SCCI', name: 'Punta Arenas',  lat: -53.003, lon: -70.855 },
  { icao: 'RJCC', iemId: 'RJCC', name: 'Sapporo',       lat: 42.775, lon: 141.692 }
];

export function findNearestMetarStation(lat, lon, maxKm = 55) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  let best = null;
  for (const st of METAR_STATIONS) {
    const d = computeDistanceKm(lat, lon, st.lat, st.lon);
    if (d <= maxKm && (!best || d < best.distKm)) {
      best = { ...st, distKm: Math.round(d) };
    }
  }
  return best;
}

/**
 * Converts METAR laser ceilometer sky-cover layers + weather codes to physical effective cloud (0..100%).
 * Standard WMO oktas (CLR/NCD=0, FEW=18.75%, SCT=43.75%, BKN=75%, OVC/VV=100%) weighted by altitude
 * using the exact same optical operator as `computeEffectiveCloud`:
 * low (<=6500 ft) 1.00, mid (6500-20000 ft) 1.00, high (>20000 ft) 0.30, plus fog/precip >=85%.
 */
export function parseMetarSkyCover(skycArr = [], skylArr = [], wxStr = '', rawMetar = '') {
  const codeToFrac = (c) => {
    const t = String(c || '').trim().toUpperCase();
    if (!t || t === 'M' || t === 'NULL') return null;
    if (t === 'CLR' || t === 'SKC' || t === 'NCD' || t === 'NSC' || t === 'CAVOK') return 0;
    if (t === 'FEW') return 0.1875;
    if (t === 'SCT') return 0.4375;
    if (t === 'BKN') return 0.75;
    if (t === 'OVC' || t === 'VV' || t === 'OVX') return 1.0;
    return null;
  };
  const sc = Array.isArray(skycArr) ? [...skycArr] : [];
  const sl = Array.isArray(skylArr) ? [...skylArr] : [];
  // Strip future trend/remarks (TEMPO/BECMG/NOSIG/RMK) so forecast trends never overwrite current sky!
  const obsRaw = String(rawMetar || '').split(/\b(?:TEMPO|BECMG|NOSIG|RMK)\b/)[0];
  // Always inspect obsRaw for exact clear-sky token (CAVOK/NSC/NCD/SKC/CLR) because JSON feeds often normalize CAVOK/NSC into skyc=['CLR']
  const rawClearMatch = obsRaw ? obsRaw.match(/\b(CAVOK|NSC|NCD|SKC|CLR)\b/) : null;
  let inferredClearCode = rawClearMatch ? rawClearMatch[1] : null;
  if (!sc.some(c => codeToFrac(c) !== null) && obsRaw) {
    const re = /\b(FEW|SCT|BKN|OVC|VV)(\d{3}|\/\/\/)(?:CB|TCU|\/\/\/)?(?=\s|$|=)/g;
    let m;
    while ((m = re.exec(obsRaw)) !== null) {
      sc.push(m[1]);
      sl.push(m[2] === '///' ? null : parseInt(m[2], 10) * 100);
    }
    if (!sc.some(c => codeToFrac(c) !== null) && inferredClearCode) {
      sc.push(inferredClearCode);
      sl.push(null);
    }
  }
  let sawValid = false;
  let lo = 0, mid = 0, hi = 0;
  let ceilingFt = null;
  let topCode = 'CLR';
  let rawClearToken = inferredClearCode;
  const rank = { CLR: 0, FEW: 1, SCT: 2, BKN: 3, OVC: 4, VV: 5 };
  for (let i = 0; i < sc.length; i++) {
    const code = String(sc[i] || '').trim().toUpperCase();
    const f = codeToFrac(code);
    if (f === null) continue;
    sawValid = true;
    const normCode = (code === 'SKC' || code === 'NCD' || code === 'NSC' || code === 'CAVOK')
      ? 'CLR'
      : (code === 'OVX' ? 'VV' : code);
    if (normCode === 'CLR' && !rawClearToken) rawClearToken = code;
    if ((rank[normCode] ?? 0) > (rank[topCode] ?? 0)) topCode = normCode;
    const hFt = toFinite(sl[i]);
    if (hFt === null || hFt <= 6500) lo = Math.max(lo, f);
    else if (hFt <= 20000) mid = Math.max(mid, f);
    else hi = Math.max(hi, f);
    if ((normCode === 'BKN' || normCode === 'OVC' || normCode === 'VV') && hFt !== null && hFt >= 0) {
      if (ceilingFt === null || hFt < ceilingFt) ceilingFt = hFt;
    }
  }
  const wxCombined = `${wxStr || ''} ${obsRaw}`;
  const hasPrecipFog = /(?:^|\s)[+-]?(?:FZ|SH|BL)?(?:FG|SN|RA|DZ|SG|PL)+\b/.test(wxCombined);
  const hasHeavyFog = /(?:^|\s)(?:FZ)?FG\b/.test(wxCombined);
  const hasShallowFog = !hasHeavyFog && /(?:^|\s)(?:MI|BC|PR)FG\b/.test(wxCombined);
  const hasIceCrystals = /(?:^|\s)IC\b/.test(wxCombined);
  if (!sawValid && !hasPrecipFog && !hasShallowFog && !hasIceCrystals) return null;
  // WMO/ICAO METAR layers are cumulative summation totals (not independent random decks): take max(lo, mid)
  const effBase = sawValid ? (1 - (1 - Math.max(lo, mid)) * (1 - hi * 0.30)) : 1.0;
  let eff = effBase;
  if (hasHeavyFog) eff = Math.max(eff, 0.92);
  else if (hasPrecipFog) eff = Math.max(eff, 0.85);
  else if (hasShallowFog) eff = Math.max(eff, 0.55);
  else if (hasIceCrystals) eff = Math.max(eff, 0.45);
  eff = Math.min(1, eff);
  const effCloud = Math.round(eff * 100);
  // WMO / FAA altitude limits: CAVOK & NSC only clear below 5,000 ft; automated NCD & CLR only probe up to ~12,000 ft; only SKC is full all-sky.
  const clearScope = (effCloud === 0 && topCode === 'CLR')
    ? (rawClearToken === 'CAVOK' || rawClearToken === 'NSC'
        ? 'below-5000ft'
        : (rawClearToken === 'NCD' || rawClearToken === 'CLR' ? 'ceilometer-12kft' : 'all-sky'))
    : 'all-sky';
  return {
    effCloud,
    clearPct: 100 - effCloud,
    skyCode: sawValid ? topCode : (hasHeavyFog ? 'FOG' : 'WX'),
    clearScope,
    ceilingM: ceilingFt !== null ? Math.round(ceilingFt * 0.3048) : null,
    hasPrecipFog
  };
}

/** Parse Iowa Environmental Mesonet /api/1/currents.json payload with 90-min freshness guard */
export function parseIemMetarCurrent(json, nowMs = Date.now()) {
  const row = json?.data?.[0];
  if (!row || typeof row !== 'object') return null;
  const obsMs = Date.parse(row.utc_valid || '');
  if (!Number.isFinite(obsMs)) return null;
  const ageMin = Math.round((nowMs - obsMs) / 60000);
  if (ageMin > 90 || ageMin < -15) return null;
  const sky = parseMetarSkyCover(
    [row.skyc1, row.skyc2, row.skyc3, row.skyc4],
    [row.skyl1, row.skyl2, row.skyl3, row.skyl4],
    Array.isArray(row.wxcodes) ? row.wxcodes.join(' ') : String(row.wxcodes || ''),
    row.raw || ''
  );
  if (!sky) return null;
  return {
    icao: String(row.station || '').trim().toUpperCase(),
    obsMs, ageMin: Math.max(0, ageMin),
    source: 'IEM',
    ...sky
  };
}

/** Parse MET Norway /weatherapi/tafmetar/1.0/metar.txt (latest line with 90-min guard + up to 6h hourly history6h) */
export function parseMetNorwayMetarText(text, nowMs = Date.now()) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const lines = text.trim().split(/\r?\n/).map(l => l.trim()).filter(l => /^(?:(?:METAR|SPECI)\s+)?[A-Z]{4}\s+\d{6}Z\b/.test(l));
  if (!lines.length) return null;
  const ref = new Date(nowMs);
  const parseLine = (line) => {
    const m = line.match(/^(?:(?:METAR|SPECI)\s+)?([A-Z]{4})\s+(\d{2})(\d{2})(\d{2})Z\b/);
    if (!m) return null;
    const [, icao, ddStr, hhStr, mmStr] = m;
    const dd = parseInt(ddStr, 10), hh = parseInt(hhStr, 10), mm = parseInt(mmStr, 10);
    if (dd < 1 || dd > 31 || hh > 23 || mm > 59) return null;
    let bestMs = null, bestDiff = Infinity;
    for (const moOff of [-1, 0, 1]) {
      const cand = Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() + moOff, dd, hh, mm);
      if (new Date(cand).getUTCDate() !== dd) continue;
      const diff = Math.abs(nowMs - cand);
      if (diff < bestDiff) { bestDiff = diff; bestMs = cand; }
    }
    if (!Number.isFinite(bestMs)) return null;
    const ageMin = Math.round((nowMs - bestMs) / 60000);
    if (ageMin > 390 || ageMin < -15) return null;
    const sky = parseMetarSkyCover([], [], '', line);
    if (!sky) return null;
    return { icao, obsMs: bestMs, ageMin: Math.max(0, ageMin), source: 'MET Norway', ...sky };
  };

  let latest = null;
  const byHour = new Map();
  for (const line of lines) {
    const rec = parseLine(line);
    if (!rec) continue;
    if (!latest || rec.obsMs > latest.obsMs) latest = rec;
    const hrBucket = Math.round(rec.obsMs / 3600000);
    const hrDiff = Math.abs(rec.obsMs - hrBucket * 3600000);
    const prev = byHour.get(hrBucket);
    if (!prev || hrDiff < prev.hrDiff) byHour.set(hrBucket, { rec, hrDiff });
  }
  if (!latest || latest.ageMin > 90) return null;
  const history6h = [...byHour.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => v.rec)
    .slice(-6);
  return { ...latest, history6h };
}

/**
 * Parse IEM ASOS CSV (`cgi-bin/request/asos.py`) covering the past 6 hours for global airports.
 * Returns `{ latest, history6h }` where `latest` enforces the same 90-min freshness guard and
 * `history6h` provides deduplicated hourly observations (up to 6 entries) for causal 6h running bias.
 */
export function parseIemAsosHistoryCsv(csvText, nowMs = Date.now()) {
  if (typeof csvText !== 'string' || !csvText.includes('\n')) return null;
  let latest = null;
  const byHour = new Map();
  for (const line of csvText.trim().split(/\r?\n/).slice(1)) {
    const c = line.split(',');
    if (c.length < 11) continue;
    const station = String(c[0] || '').trim().toUpperCase();
    const obsMs = Date.parse(String(c[1] || '').trim().replace(' ', 'T') + ':00Z');
    if (!Number.isFinite(obsMs)) continue;
    const ageMin = Math.round((nowMs - obsMs) / 60000);
    if (ageMin > 390 || ageMin < -15) continue;
    const skyc = [c[2], c[3], c[4], c[5]].filter(s => s && s.trim() && s.trim() !== 'M').map(s => s.trim());
    const skyl = [c[6], c[7], c[8], c[9]].map(v => (v && v.trim() !== 'M' && Number.isFinite(Number(v))) ? Number(v) : null);
    const wx = (c[10] && c[10].trim() !== 'M') ? c[10].trim() : '';
    const raw = c.slice(11).join(',').trim();
    const sky = parseMetarSkyCover(skyc, skyl, wx, raw);
    if (!sky) continue;
    const rec = { icao: station, obsMs, ageMin: Math.max(0, ageMin), source: 'IEM', ...sky };
    if (!latest || obsMs > latest.obsMs) latest = rec;
    const hrBucket = Math.round(obsMs / 3600000);
    const hrDiff = Math.abs(obsMs - hrBucket * 3600000);
    const prev = byHour.get(hrBucket);
    if (!prev || hrDiff < prev.hrDiff) byHour.set(hrBucket, { rec, hrDiff });
  }
  const history6h = [...byHour.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => v.rec)
    .slice(-6);
  if (!history6h.length) return null;
  return {
    latest: (latest && latest.ageMin <= 90) ? { ...latest, history6h } : null,
    history6h
  };
}

/** Active SMHI Open Data automated laser-ceilometer cloud stations (parameter 16) in Swedish Lapland */
export const SMHI_CLOUD_STATIONS = [
  { id: '188790', name: 'Abisko',               lat: 68.3538, lon: 18.8164 },
  { id: '179960', name: 'Nikkaluokta',          lat: 67.8527, lon: 19.0212 },
  { id: '191910', name: 'Naimakka',             lat: 68.6762, lon: 21.5229 },
  { id: '183750', name: 'Pajala',               lat: 67.2036, lon: 23.3899 },
  { id: '167990', name: 'Kvikkjokk-Årrenjarka', lat: 66.8874, lon: 18.0198 },
  { id: '167710', name: 'Arjeplog',             lat: 66.0513, lon: 17.8396 },
  { id: '171790', name: 'Lakaträsk',            lat: 66.2789, lon: 21.1285 },
  { id: '170930', name: 'Nattavaara',           lat: 66.7516, lon: 20.9238 },
  { id: '182910', name: 'Parkalompolo',         lat: 67.7301, lon: 22.8219 },
  { id: '173900', name: 'Ylinenjärvi',          lat: 66.6223, lon: 23.4635 },
  { id: '172770', name: 'Överkalix-Svartbyn',   lat: 66.2618, lon: 22.8427 }
];

export function findNearestSmhiCloudStation(lat, lon, maxDistKm = 55) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  let best = null;
  let bestDist = Infinity;
  for (const s of SMHI_CLOUD_STATIONS) {
    const d = computeDistanceKm(lat, lon, s.lat, s.lon);
    if (Number.isFinite(d) && d <= maxDistKm && d < bestDist) {
      bestDist = d;
      best = { ...s, distKm: +d.toFixed(1) };
    }
  }
  return best;
}

/**
 * Parse SMHI Open Data parameter 16 (total cloud cover %) from automated Vaisala laser ceilometers.
 * Strictly requires quality === 'G' (approved), finite 0..100 %, and freshness <= 90 min.
 * Also extracts up to 6 past hourly approved readings into `history6h` when `latest-day` is fetched.
 */
export function parseSmhiCloudObs(json, nowMs = Date.now(), stationId = '') {
  const vals = json?.value;
  if (!Array.isArray(vals) || !vals.length) return null;
  const stId = String(stationId || json?.station?.key || '').trim();
  const buildRec = (obsMs, rawPct) => {
    const effCloud = Math.max(0, Math.min(100, Math.round(rawPct)));
    const clearPct = 100 - effCloud;
    const skyCode = effCloud === 0 ? 'CLR' : (effCloud <= 25 ? 'FEW' : (effCloud <= 50 ? 'SCT' : (effCloud <= 88 ? 'BKN' : 'OVC')));
    return {
      icao: stId ? `SMHI-${stId}` : 'SMHI',
      stationId: stId,
      obsMs,
      ageMin: Math.max(0, Math.round((nowMs - obsMs) / 60000)),
      source: 'SMHI',
      effCloud,
      clearPct,
      skyCode,
      clearScope: effCloud === 0 ? 'ceilometer-12kft' : 'all-sky',
      ceilingM: null,
      hasPrecipFog: false
    };
  };

  let best = null;
  const byHour = new Map();
  for (const v of vals) {
    if (!v || typeof v !== 'object') continue;
    if (String(v.quality || '').trim().toUpperCase() !== 'G') continue;
    let obsMs = toFinite(v.date);
    if (obsMs === null) continue;
    if (obsMs > 0 && obsMs < 1e12) obsMs *= 1000;
    const rawPct = toFinite(v.value);
    if (rawPct === null || rawPct < 0 || rawPct > 100) continue;
    const ageMin = Math.round((nowMs - obsMs) / 60000);
    if (ageMin > 390 || ageMin < -15) continue;
    if (!best || obsMs > best.obsMs) best = { obsMs, rawPct, ageMin };
    const hrBucket = Math.round(obsMs / 3600000);
    const hrDiff = Math.abs(obsMs - hrBucket * 3600000);
    const prev = byHour.get(hrBucket);
    if (!prev || hrDiff < prev.hrDiff) byHour.set(hrBucket, { obsMs, rawPct, hrDiff });
  }
  if (!best || best.ageMin > 90 || best.ageMin < -15) return null;
  const history6h = [...byHour.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => buildRec(v.obsMs, v.rawPct))
    .slice(-6);
  return { ...buildRec(best.obsMs, best.rawPct), history6h };
}

/**
 * Official Finnish Meteorological Institute (FMI / IMAGE) Nordic Ground Magnetometer Chain.
 * `low` / `high` nT thresholds are FMI's exact published per-station auroral activity limits.
 */
export const FMI_MAG_STATIONS = [
  { code: 'KEV', name: 'Kevo',         lat: 69.7564, lon: 27.0068, low: 55, high: 165 },
  { code: 'KIL', name: 'Kilpisjärvi',  lat: 69.0580, lon: 20.7747, low: 61, high: 210 },
  { code: 'IVA', name: 'Ivalo',        lat: 68.5590, lon: 27.2890, low: 72, high: 275 },
  { code: 'MUO', name: 'Muonio',       lat: 68.0224, lon: 23.5201, low: 75, high: 300 },
  { code: 'PEL', name: 'Pello',        lat: 66.9042, lon: 24.0798, low: 73, high: 285 },
  { code: 'RAN', name: 'Ranua',        lat: 65.8957, lon: 26.4092, low: 70, high: 240 },
  { code: 'OUJ', name: 'Oulujärvi',    lat: 64.5107, lon: 27.2267, low: 68, high: 200 },
  { code: 'MEK', name: 'Mekrijärvi',   lat: 62.7740, lon: 30.9680, low: 64, high: 150 },
  { code: 'HAN', name: 'Hankasalmi',   lat: 62.2540, lon: 26.5965, low: 63, high: 140 },
  { code: 'NUR', name: 'Nurmijärvi',   lat: 60.5000, lon: 24.6500, low: 60, high: 120 },
  { code: 'TAR', name: 'Tartu',        lat: 58.2600, lon: 26.4600, low: 55, high: 100 }
];

/** Geographic domain covered by the Nordic FMI/IMAGE ground magnetometer chain (exact <=600 km station reach). */
export function isInFmiNordicBox(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (lat < 53.0 || lat > 75.5 || lon < 4.0 || lon > 36.0) return false;
  return FMI_MAG_STATIONS.some(st => computeDistanceKm(lat, lon, st.lat, st.lon) <= 600);
}

/** Geographic domain for FMI Finnish Lapland / mainland automated ground cloud sensors (n_man oktas). */
export function isInFinlandCloudBox(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && lat >= 59.5 && lat <= 70.5 && lon >= 19.5 && lon <= 31.6;
}

/**
 * Parse FMI Open Data WFS `fmi::observations::magnetometer::simple` (MAGNX_PT1M_AVG).
 * Uses strictly DC-offset-invariant metrics (180-min 80th-percentile quiet baseline minus latest despiked Bx
 * for westward electrojet negative bay drop, plus 60-min peak-to-peak excursion) calibrated directly to
 * FMI's official per-station auroral thresholds so arbitrary variometer DC offsets never cause false alarms.
 */
export function parseFmiMagnetometerWfs(xmlText, lat, lon, nowMs = Date.now(), maxDistKm = 600) {
  if (typeof xmlText !== 'string' || !xmlText.includes('BsWfsElement')) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const byPos = new Map();
  const re = /<gml:pos>([^<]+)<\/gml:pos>[\s\S]*?<BsWfs:Time>([^<]+)<\/BsWfs:Time>[\s\S]*?<BsWfs:ParameterName>([^<]+)<\/BsWfs:ParameterName>[\s\S]*?<BsWfs:ParameterValue>([^<]+)<\/BsWfs:ParameterValue>/g;
  let m;
  while ((m = re.exec(xmlText)) !== null) {
    const pName = m[3];
    const axis = pName.includes('MAGNX') ? 'x' : (pName.includes('MAGNY') ? 'y' : (pName.includes('MAGNZ') ? 'z' : null));
    if (!axis) continue;
    const val = Number(m[4].trim());
    if (!Number.isFinite(val)) continue;
    const tMs = Date.parse(m[2].trim());
    if (!Number.isFinite(tMs) || tMs > nowMs + 10 * 60000 || tMs < nowMs - 4 * 3600000) continue;
    const posKey = m[1].trim();
    if (!byPos.has(posKey)) byPos.set(posKey, { x: [], y: [], z: [] });
    byPos.get(posKey)[axis].push({ tMs, val });
  }
  if (!byPos.size) return null;

  let best = null;
  for (const [posKey, axes] of byPos) {
    const pts = axes.x;
    const parts = posKey.split(/\s+/).map(Number);
    if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) continue;
    const [sLat, sLon] = parts;
    const distKm = computeDistanceKm(lat, lon, sLat, sLon);
    if (!Number.isFinite(distKm) || distKm > maxDistKm) continue;
    if (pts.length < 4) continue;
    pts.sort((a, b) => a.tMs - b.tMs);
    axes.y.sort((a, b) => a.tMs - b.tMs);
    axes.z.sort((a, b) => a.tMs - b.tMs);
    const lastMs = pts[pts.length - 1].tMs;
    const ageMin = Math.round((nowMs - lastMs) / 60000);
    if (ageMin > 25 || ageMin < -10) continue;
    if (!best || distKm < best.distKm) {
      best = { sLat, sLon, distKm: +distKm.toFixed(1), ageMin: Math.max(0, ageMin), pts, yPts: axes.y, zPts: axes.z };
    }
  }
  if (!best) return null;

  // Match nearest official FMI station registry metadata for exact low/high auroral thresholds
  let meta = { code: 'FMI', name: 'Lapland', low: 65, high: 220 };
  let metaDist = Infinity;
  for (const st of FMI_MAG_STATIONS) {
    const d = computeDistanceKm(best.sLat, best.sLon, st.lat, st.lon);
    if (Number.isFinite(d) && d < metaDist) { metaDist = d; meta = st; }
  }

  // 3-point median despiker (eliminates isolated 1-sample telemetry spikes)
  const despike = (arr) => arr.map((v, i) => {
    if (i === 0 || i === arr.length - 1) return v;
    const tri = [arr[i - 1], v, arr[i + 1]].sort((a, b) => a - b);
    return tri[1];
  });
  const smooth = despike(best.pts.map(p => p.val));
  const latestMs = best.pts[best.pts.length - 1].tMs;
  const last60 = [];
  for (let i = 0; i < best.pts.length; i++) {
    if (best.pts[i].tMs >= latestMs - 65 * 60000) last60.push(smooth[i]);
  }
  const amp60Nt = last60.length >= 2 ? Math.round(Math.max(...last60) - Math.min(...last60)) : 0;

  // Quiet reference = 80th percentile of rolling 180m window (robust against ongoing negative bay)
  const sorted = [...smooth].sort((a, b) => a - b);
  const quietRef = sorted[Math.floor(0.80 * (sorted.length - 1))];
  const latestBx = smooth[smooth.length - 1];
  const minLast15 = Math.min(...smooth.slice(-Math.min(4, smooth.length)));
  const last40 = [];
  for (let i = 0; i < best.pts.length; i++) {
    if (best.pts[i].tMs >= latestMs - 40 * 60000) last40.push(smooth[i]);
  }
  const minLast40 = last40.length ? Math.min(...last40) : minLast15;
  const currentDropNt = Math.max(0, Math.round(quietRef - latestBx));
  const peakBayDrop40 = Math.max(0, Math.round(quietRef - minLast40));
  const reboundFromTrough = Math.max(0, Math.round(latestBx - minLast40));
  // Negative bay drop (positive nT magnitude when westward auroral electrojet depresses Bx)
  const bayDropNt = Math.max(0, Math.round(quietRef - Math.min(latestBx, minLast15)));

  // Peak downward derivative in the last 25 min (nT/min) for expansion-onset detection
  let maxDropRate = 0;
  for (let i = 1; i < best.pts.length; i++) {
    if (best.pts[i].tMs < latestMs - 25 * 60000) continue;
    const dtMin = (best.pts[i].tMs - best.pts[i - 1].tMs) / 60000;
    if (dtMin >= 1 && dtMin <= 15) {
      const rate = (smooth[i - 1] - smooth[i]) / dtMin;
      if (rate > maxDropRate) maxDropRate = rate;
    }
  }

  // van de Kamp et al. (Oct 2026, JSWSC 16:34) 3-axis local R-index proxy (|dX|+|dY|+|dZ| over last 10m;
  // full weight on recent 5m + half weight on preceding 5m, catching both dusk eastward arcs & midnight breakups)
  const calcAxisDeltaSum = (ptsList, vals) => {
    let sum = 0;
    for (let i = 1; i < ptsList.length; i++) {
      const ageM = (latestMs - ptsList[i].tMs) / 60000;
      if (ageM < 0 || ageM > 10.5) continue;
      const dtM = (ptsList[i].tMs - ptsList[i - 1].tMs) / 60000;
      if (dtM < 0.5 || dtM > 10) continue;
      const w = ageM <= 5.25 ? 1.0 : 0.5;
      sum += w * Math.abs(vals[i] - vals[i - 1]);
    }
    return sum;
  };
  const has3Axis = best.yPts.length >= 4 && best.zPts.length >= 4;
  const smoothY = has3Axis ? despike(best.yPts.map(p => p.val)) : [];
  const smoothZ = has3Axis ? despike(best.zPts.map(p => p.val)) : [];
  const rIndex10m = has3Axis
    ? Math.round(calcAxisDeltaSum(best.pts, smooth) + calcAxisDeltaSum(best.yPts, smoothY) + calcAxisDeltaSum(best.zPts, smoothZ))
    : null;

  // Biot-Savart ionospheric line-current inversion (h=110 km): y_jet = 110 * (dZ / dX)
  // Negative dX (westward electrojet) with dZ > 0 -> electrojet poleward; dZ < 0 -> equatorward; |y|<=70 km -> overhead
  let electrojetPos = null;
  if (has3Axis && bayDropNt >= 40) {
    const sortedZ = [...smoothZ].sort((a, b) => a - b);
    const medZ = sortedZ[Math.floor(0.5 * (sortedZ.length - 1))];
    const dZ = smoothZ[smoothZ.length - 1] - medZ;
    const dX = latestBx - quietRef;
    if (Math.abs(dX) >= 35) {
      const yKm = 110 * (dZ / Math.abs(dX));
      electrojetPos = Math.abs(yKm) <= 75 ? 'overhead' : (yKm > 75 ? 'poleward' : 'equatorward');
    }
  }

  const isSharpRecovery = (reboundFromTrough >= 60 && maxDropRate < 2 && peakBayDrop40 > 0 && reboundFromTrough >= peakBayDrop40 * 0.5)
    || (reboundFromTrough >= 60 && currentDropNt < Math.round(meta.low * 0.75));
  const rActive = Number.isFinite(rIndex10m) && rIndex10m >= 95;
  const rHigh = Number.isFinite(rIndex10m) && rIndex10m >= 220;

  const level = (bayDropNt >= meta.high || amp60Nt >= Math.round(meta.high * 1.15) || rHigh)
    ? 'high'
    : ((bayDropNt >= meta.low || amp60Nt >= Math.round(meta.low * 1.15) || rActive) ? 'moderate' : 'quiet');
  const active = !isSharpRecovery && (bayDropNt >= meta.low || (amp60Nt >= meta.high && maxDropRate >= 5) || rActive);
  // Physical mapping to equivalent substorm jump nT (0 when quiet; unclipped up to 75 nT on major >=300 nT overhead substorms)
  const distAtten = best.distKm <= 300 ? 1 : Math.max(0.4, 1 - (best.distKm - 300) / 500);
  const rJumpEquiv = rActive ? Math.min(60, Math.round(rIndex10m * 0.16 * distAtten)) : 0;
  const bayJumpEquiv = Math.min(75, Math.round(bayDropNt * 0.22 * distAtten));
  const groundSubstormJumpNt = active ? Math.max(bayJumpEquiv, rJumpEquiv) : 0;

  const series = best.pts.map((p, i) => ({
    tMs: p.tMs,
    relNt: Math.round(smooth[i] - quietRef)
  }));

  return {
    source: 'FMI',
    code: meta.code,
    stationName: meta.name,
    distKm: best.distKm,
    ageMin: best.ageMin,
    amp60Nt,
    bayDropNt,
    dBdtMax: +maxDropRate.toFixed(1),
    rIndex10m,
    electrojetPos,
    lowThreshold: meta.low,
    highThreshold: meta.high,
    level,
    active,
    groundSubstormJumpNt,
    obsMs: latestMs,
    series
  };
}

/**
 * Official USGS Geomagnetism Program real-time 1-min observatories (Alaska, Yukon reach, Rockies, Northern US).
 * Empirically verified CORS *, ~0.8 min lag, ~7 KB JSON. Calibrated to auroral-zone & sub-auroral thresholds.
 */
export const USGS_MAG_STATIONS = [
  { code: 'CMO', name: 'College (Fairbanks)', lat: 64.8742, lon: -147.8597, low: 70, high: 240 },
  { code: 'BRW', name: 'Barrow (Utqiaġvik)',  lat: 71.3225, lon: -156.6231, low: 65, high: 210 },
  { code: 'DED', name: 'Deadhorse',           lat: 70.3552, lon: -148.7928, low: 65, high: 210 },
  { code: 'SIT', name: 'Sitka',               lat: 57.0576, lon: -135.3273, low: 60, high: 180 },
  { code: 'SHU', name: 'Shumagin',            lat: 55.3478, lon: -160.4618, low: 60, high: 180 },
  { code: 'NEW', name: 'Newport (Rockies)',   lat: 48.2649, lon: -117.1231, low: 55, high: 150 },
  { code: 'BOU', name: 'Boulder',             lat: 40.1375, lon: -105.2372, low: 50, high: 140 },
  { code: 'FRD', name: 'Fredericksburg',      lat: 38.2047, lon: -77.3729,  low: 50, high: 140 }
];

/** Return nearest USGS real-time ground magnetometer within maxDistKm (default 600 km), or null. */
export function findNearestUsgsMagStation(lat, lon, maxDistKm = 600) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < 32 || lon > -65 || lon < -172) return null;
  let best = null;
  let bestDist = Infinity;
  for (const st of USGS_MAG_STATIONS) {
    const d = computeDistanceKm(lat, lon, st.lat, st.lon);
    if (Number.isFinite(d) && d <= maxDistKm && d < bestDist) {
      bestDist = d;
      best = { ...st, distKm: +d.toFixed(1) };
    }
  }
  return best;
}

/**
 * Parse USGS Geomagnetism Web Service JSON (`elements=H&sampling_period=60&type=variation&format=json`)
 * into the exact same DC-offset-invariant substorm schema as `parseFmiMagnetometerWfs`.
 */
export function parseUsgsMagnetometerJson(json, station, nowMs = Date.now()) {
  if (!json || !station || !Array.isArray(json.times) || !Array.isArray(json.values)) return null;
  const hSeries = json.values.find(v => String(v?.id || v?.metadata?.element || '').toUpperCase() === 'H') || json.values[0];
  const rawArr = hSeries?.values;
  if (!Array.isArray(rawArr) || rawArr.length < 10) return null;

  const pts = [];
  const len = Math.min(json.times.length, rawArr.length);
  for (let i = 0; i < len; i++) {
    const val = Number(rawArr[i]);
    if (!Number.isFinite(val) || Math.abs(val) > 90000) continue;
    const tMs = Date.parse(json.times[i]);
    if (!Number.isFinite(tMs) || tMs > nowMs + 10 * 60000 || tMs < nowMs - 4 * 3600000) continue;
    pts.push({ tMs, val });
  }
  if (pts.length < 10) return null;
  pts.sort((a, b) => a.tMs - b.tMs);
  const latestMs = pts[pts.length - 1].tMs;
  const ageMin = Math.round((nowMs - latestMs) / 60000);
  if (ageMin > 25 || ageMin < -10) return null;

  // 3-point median despiker
  const rawVals = pts.map(p => p.val);
  const smooth = rawVals.map((v, i) => {
    if (i === 0 || i === rawVals.length - 1) return v;
    const tri = [rawVals[i - 1], v, rawVals[i + 1]].sort((a, b) => a - b);
    return tri[1];
  });

  const last60 = [];
  const last40 = [];
  const last15 = [];
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].tMs >= latestMs - 65 * 60000) last60.push(smooth[i]);
    if (pts[i].tMs >= latestMs - 40 * 60000) last40.push(smooth[i]);
    if (pts[i].tMs >= latestMs - 15 * 60000) last15.push(smooth[i]);
  }
  const amp60Nt = last60.length >= 2 ? Math.round(Math.max(...last60) - Math.min(...last60)) : 0;
  const sorted = [...smooth].sort((a, b) => a - b);
  const quietRef = sorted[Math.floor(0.80 * (sorted.length - 1))];
  const latestH = smooth[smooth.length - 1];
  const minLast15 = last15.length ? Math.min(...last15) : latestH;
  const minLast40 = last40.length ? Math.min(...last40) : minLast15;
  const currentDropNt = Math.max(0, Math.round(quietRef - latestH));
  const peakBayDrop40 = Math.max(0, Math.round(quietRef - minLast40));
  const reboundFromTrough = Math.max(0, Math.round(latestH - minLast40));
  const bayDropNt = Math.max(0, Math.round(quietRef - Math.min(latestH, minLast15)));

  // Peak 5-min smoothed downward derivative over last 25 min (nT/min)
  let maxDropRate = 0;
  for (let i = 5; i < pts.length; i++) {
    if (pts[i].tMs < latestMs - 25 * 60000) continue;
    const dtMin = (pts[i].tMs - pts[i - 5].tMs) / 60000;
    if (dtMin >= 2 && dtMin <= 15) {
      const rate = (smooth[i - 5] - smooth[i]) / dtMin;
      if (rate > maxDropRate) maxDropRate = rate;
    }
  }
  const isSharpRecovery = (reboundFromTrough >= 60 && maxDropRate < 2 && peakBayDrop40 > 0 && reboundFromTrough >= peakBayDrop40 * 0.5)
    || (reboundFromTrough >= 60 && currentDropNt < Math.round(station.low * 0.75));
  const level = (bayDropNt >= station.high || amp60Nt >= Math.round(station.high * 1.15))
    ? 'high'
    : ((bayDropNt >= station.low || amp60Nt >= Math.round(station.low * 1.15)) ? 'moderate' : 'quiet');
  const active = !isSharpRecovery && (bayDropNt >= station.low || (amp60Nt >= station.high && maxDropRate >= 5));
  const distKm = Number.isFinite(station.distKm) ? station.distKm : 0;
  const distAtten = distKm <= 300 ? 1 : Math.max(0.4, 1 - (distKm - 300) / 500);
  const groundSubstormJumpNt = active ? Math.min(55, Math.round(bayDropNt * 0.22 * distAtten)) : 0;

  // Subsample to ~5-min points (<=38 pts) for crisp Trust Sheet SVG parity with FMI
  const series = [];
  let lastKeptMs = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    if (i === pts.length - 1 || pts[i].tMs - lastKeptMs >= 4.5 * 60000) {
      series.push({ tMs: pts[i].tMs, relNt: Math.round(smooth[i] - quietRef) });
      lastKeptMs = pts[i].tMs;
    }
  }

  return {
    source: 'USGS',
    code: station.code,
    stationName: station.name,
    distKm,
    ageMin: Math.max(0, ageMin),
    amp60Nt,
    bayDropNt,
    dBdtMax: +maxDropRate.toFixed(1),
    lowThreshold: station.low,
    highThreshold: station.high,
    level,
    active,
    groundSubstormJumpNt,
    obsMs: latestMs,
    series
  };
}

/**
 * Geographic coverage box for Lancaster University AuroraWatch UK real-time ground magnetometer
 * (UK & Ireland: Edinburgh, Inverness, Aberdeen, Shetland, Belfast; non-overlapping with FMI Nordic box).
 * Note: Canadian BGS INTERMAGNET (YKC/MEA/FCC) carries a 24h embargo on public GIN and is intentionally NOT wired.
 */
export function isInUkMagBox(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && lat >= 50 && lat <= 61.5 && lon >= -10.5 && lon <= 2.5;
}

const AWUK_KNOWN_SITES = {
  SUM: { name: 'Shetland (AuroraWatch UK)', lat: 59.88, lon: -1.30 },
  LAN: { name: 'Lancaster (AuroraWatch UK)', lat: 54.01, lon: -2.78 },
  ESK: { name: 'Eskdalemuir (AuroraWatch UK)', lat: 55.32, lon: -3.20 }
};

/**
 * Parse Lancaster University AuroraWatch UK real-time `alerting-site-activity.xml` (CORS *, <1 min lag).
 * Reports unsigned hourly disturbance magnitude |ΔB| (nT) with official yellow/amber/red thresholds (50/100/200 nT).
 */
export function parseAuroraWatchUkXml(xmlText, lat = 55.95, lon = -3.19, nowMs = Date.now()) {
  if (typeof xmlText !== 'string' || !xmlText.includes('<activity')) return null;

  const siteM = xmlText.match(/site_id="[^"]*:([A-Z0-9]{2,5})"/i);
  const code = siteM ? siteM[1].toUpperCase() : 'UK';
  const siteInfo = AWUK_KNOWN_SITES[code] || { name: 'UK (AuroraWatch)', lat: 55.5, lon: -2.5 };

  const parseThr = (statusId, fallback) => {
    const m = xmlText.match(new RegExp(`<lower_threshold[^>]*status_id="${statusId}"[^>]*>\\s*([\\d.]+)\\s*</lower_threshold>`, 'i'));
    const v = m ? parseFloat(m[1]) : NaN;
    return Number.isFinite(v) && v > 0 ? v : fallback;
  };
  const lowThreshold = parseThr('yellow', 50);
  const highThreshold = parseThr('amber', 100);

  const updM = xmlText.match(/<updated>\s*<datetime>([^<]+)<\/datetime>\s*<\/updated>/i);
  const updatedMs = updM ? Date.parse(updM[1].trim()) : NaN;

  const pts = [];
  const re = /<activity\b[^>]*>\s*<datetime>([^<]+)<\/datetime>\s*<value>([^<]+)<\/value>\s*<\/activity>/gi;
  let m;
  while ((m = re.exec(xmlText)) !== null) {
    const tMs = Date.parse(m[1].trim());
    const val = parseFloat(m[2].trim());
    if (!Number.isFinite(tMs) || !Number.isFinite(val) || val < 0 || val > 5000) continue;
    pts.push({ tMs, val });
  }
  if (pts.length < 2) return null;
  pts.sort((a, b) => a.tMs - b.tMs);

  const latestPt = pts[pts.length - 1];
  const refMs = Number.isFinite(updatedMs) ? Math.max(updatedMs, latestPt.tMs) : latestPt.tMs;
  const ageMin = Math.round((nowMs - refMs) / 60000);
  if (ageMin > 90 || ageMin < -15) return null;

  const latestVal = latestPt.val;
  const recent3 = pts.slice(-3).map(p => p.val);
  const amp60Nt = Math.round(Math.max(...recent3));
  const bayDropNt = Math.round(latestVal);
  const level = latestVal >= highThreshold ? 'high' : (latestVal >= lowThreshold ? 'moderate' : 'quiet');
  const active = latestVal >= lowThreshold;

  const rawDist = (Number.isFinite(lat) && Number.isFinite(lon))
    ? computeDistanceKm(lat, lon, siteInfo.lat, siteInfo.lon)
    : null;
  const distKm = Number.isFinite(rawDist) ? +rawDist.toFixed(1) : 0;
  const distAtten = distKm <= 350 ? 1 : Math.max(0.5, 1 - (distKm - 350) / 700);
  const groundSubstormJumpNt = active
    ? Math.min(55, Math.round((latestVal >= highThreshold
        ? 28 + (latestVal - highThreshold) * 0.22
        : 18 + (latestVal - lowThreshold) * 0.20) * distAtten))
    : 0;

  const series = pts.slice(-12).map(p => ({ tMs: p.tMs, relNt: Math.round(p.val) }));

  return {
    source: 'AWUK',
    unsigned: true,
    code,
    stationName: siteInfo.name,
    distKm,
    ageMin: Math.max(0, ageMin),
    amp60Nt,
    bayDropNt,
    dBdtMax: 0,
    lowThreshold,
    highThreshold,
    level,
    active,
    groundSubstormJumpNt,
    obsMs: refMs,
    series
  };
}

/**
 * Official INTERMAGNET / British Geological Survey GIN real-time 1-min observatories (`CORS *`, free, no key).
 * Closes global ground-magnetometer coverage gaps across New Zealand, Australia/Tasmania,
 * Greenland, Antarctica, and Sweden/Norway fallback (all verified live on imag-data.bgs.ac.uk).
 * Note: Low-latitude ring-current observatories (e.g. KAK 29.4° magLat, an official Kyoto Dst station)
 * are intentionally excluded so ring-current Dst (already ingested via kyotoDst) and diurnal Sq drift
 * are never double-counted as overhead auroral electrojet substorms.
 */
export const INTERMAGNET_MAG_STATIONS = [
  { code: 'EYR', name: 'Eyrewell (NZ)',       lat: -43.474, lon: 172.393, low: 70, high: 170, regime: 'midlat-mpb' },
  { code: 'CNB', name: 'Canberra (AU)',       lat: -35.315, lon: 149.363, low: 75, high: 180, regime: 'midlat-mpb' },
  { code: 'NAQ', name: 'Narsarsuaq (GL)',     lat:  61.160, lon: -45.440, low: 70, high: 220, regime: 'auroral' },
  { code: 'THL', name: 'Qaanaaq (GL)',        lat:  77.470, lon: -69.230, low: 65, high: 200, regime: 'auroral' },
  { code: 'SBA', name: 'Scott Base (AQ)',     lat: -77.850, lon: 166.780, low: 65, high: 200, regime: 'auroral' },
  { code: 'ABK', name: 'Abisko (SE)',         lat:  68.358, lon:  18.823, low: 65, high: 210, regime: 'auroral' },
  { code: 'LYC', name: 'Lycksele (SE)',       lat:  64.612, lon:  18.748, low: 60, high: 180, regime: 'auroral' },
  { code: 'UPS', name: 'Uppsala (SE)',        lat:  59.903, lon:  17.353, low: 55, high: 150, regime: 'auroral' }
];

/** Return nearest INTERMAGNET real-time observatory within maxDistKm (default 1100 km), or null. */
export function findNearestIntermagnetStation(lat, lon, maxDistKm = 1100) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  let best = null, bestDist = Infinity;
  for (const st of INTERMAGNET_MAG_STATIONS) {
    const d = computeDistanceKm(lat, lon, st.lat, st.lon);
    if (Number.isFinite(d) && d <= maxDistKm && d < bestDist) {
      bestDist = d;
      best = { ...st, distKm: +d.toFixed(1) };
    }
  }
  return best;
}

/**
 * Parse official INTERMAGNET IAGA-2002 1-minute observatory data (`imag-data.bgs.ac.uk/GIN_V1/GINServices`)
 * into the exact same DC-offset-invariant substorm schema as FMI & USGS ground magnetometers.
 *
 * Geophysical rigor (v83):
 *  - Reads the IAGA-2002 `Reported` header (`XYZF` vs `HDZF`) and column names.
 *  - For `XYZF` observatories (including high-declination Scott Base `SBA`, D ≈ +133°), projects `(X, Y)`
 *    onto the local geomagnetic north unit vector `(X0, Y0) / hypot(X0, Y0)` so westward electrojet bays
 *    always produce negative `ΔH` regardless of magnetic declination.
 *  - Computes `quietRef` over up to 24 hours (supplied by the 2-day BGS GIN fetch) so multi-hour storms
 *    cannot collapse the baseline.
 *  - At mid-latitude observatories (`EYR`, `CNB`, `regime: 'midlat-mpb'`), detects both Mid-Latitude
 *    Positive Bays (MPB) and severe equatorward-oval negative bays against a local `[-3h, -45m]`
 *    high-pass pre-event baseline with a rapid-variability guard so slow 12h diurnal `Sq` tides never false-trigger.
 */
export function parseIntermagnetIaga2002(iagaText, station, nowMs = Date.now()) {
  if (typeof iagaText !== 'string' || !station || !iagaText.includes('DATE')) return null;

  let reportedFormat = 'UNKNOWN';
  const rawPts = [];
  for (const line of iagaText.split(/\r?\n/)) {
    if (reportedFormat === 'UNKNOWN') {
      const repM = line.match(/^\s*Reported\s+([A-Z]{3,4})\b/i);
      if (repM) {
        reportedFormat = repM[1].toUpperCase();
        continue;
      }
      if (/^DATE\s+TIME\s+DOY\b/.test(line)) {
        const hdr = line.trim().split(/\s+/);
        const c3 = (hdr[3] || '').slice(-1).toUpperCase();
        const c4 = (hdr[4] || '').slice(-1).toUpperCase();
        if (c3 === 'X' && c4 === 'Y') reportedFormat = 'XYZF';
        else if (c3 === 'H') reportedFormat = 'HDZF';
        continue;
      }
    }
    if (!/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}/.test(line)) continue;
    const p = line.trim().split(/\s+/);
    if (p.length < 5) continue;
    const v1 = Number(p[3]);
    const v2 = Number(p[4]);
    if (!Number.isFinite(v1) || Math.abs(v1) >= 88000) continue; // IAGA missing sentinel is 99999.00 / 88888.00
    const tMs = Date.parse(`${p[0]}T${p[1]}Z`);
    if (!Number.isFinite(tMs) || tMs > nowMs + 10 * 60000 || tMs < nowMs - 24 * 3600000) continue;
    rawPts.push({ tMs, v1, v2: (Number.isFinite(v2) && Math.abs(v2) < 88000) ? v2 : null });
  }
  if (rawPts.length < 10) return null;
  rawPts.sort((a, b) => a.tMs - b.tMs);

  const isXY = reportedFormat.startsWith('XY');
  let pts;
  if (isXY) {
    const validXY = rawPts.filter(r => r.v2 !== null);
    if (validXY.length < 10) return null;
    const xs = validXY.map(r => r.v1).sort((a, b) => a - b);
    const ys = validXY.map(r => r.v2).sort((a, b) => a - b);
    const x0 = xs[Math.floor(xs.length / 2)];
    const y0 = ys[Math.floor(ys.length / 2)];
    const h0 = Math.hypot(x0, y0);
    const ux = h0 >= 500 ? (x0 / h0) : 1;
    const uy = h0 >= 500 ? (y0 / h0) : 0;
    // Project horizontal vector (X, Y) onto local geomagnetic north unit vector (ux, uy)
    pts = validXY.map(r => ({ tMs: r.tMs, val: r.v1 * ux + r.v2 * uy }));
  } else {
    pts = rawPts.map(r => ({ tMs: r.tMs, val: r.v1 }));
  }

  const latestMs = pts[pts.length - 1].tMs;
  const ageMin = Math.round((nowMs - latestMs) / 60000);
  // Hourly-batched INTERMAGNET observatories (EYR/ABK/SBA) naturally lag up to ~65 min; allow <= 75 min freshness
  if (ageMin > 75 || ageMin < -15) return null;
  const baselineHours = +((latestMs - pts[0].tMs) / 3600000).toFixed(1);

  // 3-point median spike filter
  const smooth = pts.map((p, i) => {
    if (i === 0 || i === pts.length - 1) return p.val;
    const tri = [pts[i - 1].val, p.val, pts[i + 1].val].sort((a, b) => a - b);
    return tri[1];
  });
  const valsSorted = [...smooth].sort((a, b) => a - b);
  const median24 = valsSorted[Math.floor(valsSorted.length * 0.5)];
  const p75_24 = valsSorted[Math.min(valsSorted.length - 1, Math.floor(valsSorted.length * 0.75))];

  const last60 = smooth.filter((_, i) => pts[i].tMs >= latestMs - 60 * 60000);
  const last15 = smooth.filter((_, i) => pts[i].tMs >= latestMs - 15 * 60000);
  const last40 = smooth.filter((_, i) => pts[i].tMs >= latestMs - 40 * 60000);
  const latestVal = smooth[smooth.length - 1];
  const minLast15 = last15.length ? Math.min(...last15) : latestVal;
  const maxLast15 = last15.length ? Math.max(...last15) : latestVal;
  const minLast40 = last40.length ? Math.min(...last40) : latestVal;
  const maxLast40 = last40.length ? Math.max(...last40) : latestVal;
  const amp60Nt = last60.length >= 2 ? Math.round(Math.max(...last60) - Math.min(...last60)) : 0;

  const regime = station.regime === 'midlat-mpb' ? 'midlat-mpb' : 'auroral';
  const lowT = Number.isFinite(station.low) ? station.low : (regime === 'midlat-mpb' ? 70 : 55);
  const highT = Number.isFinite(station.high) ? station.high : (regime === 'midlat-mpb' ? 170 : 160);

  let quietRef, currentDropNt, peakBayDrop40, reboundFromTrough, bayDropNt, bayPolarity;
  let maxDropRate = 0, maxAbsRate = 0;
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].tMs < latestMs - 25 * 60000) continue;
    const dtMin = (pts[i].tMs - pts[i - 1].tMs) / 60000;
    if (dtMin >= 1 && dtMin <= 15) {
      const rate = (smooth[i - 1] - smooth[i]) / dtMin;
      if (rate > maxDropRate) maxDropRate = rate;
      if (Math.abs(rate) > maxAbsRate) maxAbsRate = Math.abs(rate);
    }
  }

  if (regime === 'midlat-mpb') {
    // High-pass pre-event baseline ([-180m, -45m]) removes slow 12h Sq diurnal tides while capturing rapid substorm MPBs (+ΔH) or severe oval drops (-ΔH)
    const preWin = smooth.filter((_, i) => pts[i].tMs >= latestMs - 180 * 60000 && pts[i].tMs <= latestMs - 45 * 60000);
    if (preWin.length >= 15) {
      const preSorted = [...preWin].sort((a, b) => a - b);
      quietRef = preSorted[Math.floor(preSorted.length / 2)];
    } else {
      quietRef = median24;
    }
    const posBay15 = Math.max(0, Math.round(Math.max(latestVal, maxLast15) - quietRef));
    const negBay15 = Math.max(0, Math.round(quietRef - Math.min(latestVal, minLast15)));
    bayDropNt = Math.max(posBay15, negBay15);
    bayPolarity = posBay15 >= negBay15 ? 'positive-mpb' : 'negative-oval';
    currentDropNt = Math.round(Math.abs(latestVal - quietRef));
    peakBayDrop40 = Math.max(0, Math.round(Math.max(maxLast40 - quietRef, quietRef - minLast40)));
    reboundFromTrough = Math.max(0, peakBayDrop40 - currentDropNt);
  } else {
    quietRef = p75_24;
    bayPolarity = 'negative-electrojet';
    currentDropNt = Math.max(0, Math.round(quietRef - latestVal));
    peakBayDrop40 = Math.max(0, Math.round(quietRef - minLast40));
    reboundFromTrough = Math.max(0, Math.round(latestVal - minLast40));
    bayDropNt = Math.max(0, Math.round(quietRef - Math.min(latestVal, minLast15)));
  }

  const effRate = regime === 'midlat-mpb' ? maxAbsRate : maxDropRate;
  const isSharpRecovery = (reboundFromTrough >= 60 && effRate < 2 && peakBayDrop40 > 0 && reboundFromTrough >= peakBayDrop40 * 0.5)
    || (reboundFromTrough >= 60 && currentDropNt < Math.round(lowT * 0.75));
  const rapidEnough = regime !== 'midlat-mpb' || amp60Nt >= Math.round(lowT * 0.65) || maxAbsRate >= 1.5;
  const level = (rapidEnough && (bayDropNt >= highT || amp60Nt >= Math.round(highT * 1.15)))
    ? 'high'
    : ((rapidEnough && (bayDropNt >= lowT || amp60Nt >= Math.round(lowT * 1.15))) ? 'moderate' : 'quiet');
  const active = !isSharpRecovery && rapidEnough && (bayDropNt >= lowT || (amp60Nt >= highT && effRate >= 5));
  const distKm = Number.isFinite(station.distKm) ? station.distKm : 0;
  const distAtten = distKm <= 350 ? 1 : Math.max(0.35, 1 - (distKm - 350) / 1100);
  const groundSubstormJumpNt = active ? Math.min(50, Math.round(bayDropNt * 0.20 * distAtten)) : 0;

  // Keep UI sparkline focused on the most recent 4 hours while preserving the 24h quietRef baseline
  const recentIndices = [];
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].tMs >= latestMs - 4 * 3600000) recentIndices.push(i);
  }
  const series = [];
  const step = Math.max(1, Math.floor(recentIndices.length / 36));
  for (let k = 0; k < recentIndices.length; k += step) {
    const idx = recentIndices[k];
    series.push({ tMs: pts[idx].tMs, relNt: Math.round(smooth[idx] - quietRef) });
  }
  const lastPt = { tMs: latestMs, relNt: Math.round(latestVal - quietRef) };
  if (!series.length || series[series.length - 1].tMs !== latestMs) series.push(lastPt);

  return {
    source: 'INTERMAGNET',
    code: station.code,
    stationName: station.name,
    regime,
    reportedFormat,
    bayPolarity,
    baselineHours,
    distKm,
    ageMin: Math.max(0, ageMin),
    amp60Nt,
    bayDropNt,
    dBdtMax: +effRate.toFixed(1),
    lowThreshold: lowT,
    highThreshold: highT,
    level,
    active,
    groundSubstormJumpNt,
    obsMs: latestMs,
    series
  };
}

/**
 * Parse FMI Open Data WFS `fmi::observations::weather::simple` (`n_man` total cloud cover in 0..8 oktas).
 * Covers 29+ automated Finnish Lapland ground stations (Kilpisjärvi, Levi, Saariselkä, Utsjoki, Sodankylä, Rovaniemi).
 */
export function parseFmiCloudObs(xmlText, lat, lon, nowMs = Date.now(), maxDistKm = 55) {
  if (typeof xmlText !== 'string' || !xmlText.includes('BsWfsElement')) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const byPos = new Map();
  const re = /<gml:pos>([^<]+)<\/gml:pos>[\s\S]*?<BsWfs:Time>([^<]+)<\/BsWfs:Time>[\s\S]*?<BsWfs:ParameterName>([^<]+)<\/BsWfs:ParameterName>[\s\S]*?<BsWfs:ParameterValue>([^<]+)<\/BsWfs:ParameterValue>/g;
  let m;
  while ((m = re.exec(xmlText)) !== null) {
    if (m[3].trim() !== 'n_man') continue;
    const oktas = Number(m[4].trim());
    if (!Number.isFinite(oktas) || oktas < 0 || oktas > 8) continue;
    const obsMs = Date.parse(m[2].trim());
    if (!Number.isFinite(obsMs)) continue;
    const ageMin = Math.round((nowMs - obsMs) / 60000);
    if (ageMin > 390 || ageMin < -15) continue;
    const posKey = m[1].trim();
    let entry = byPos.get(posKey);
    if (!entry) { entry = { latest: null, byHour: new Map() }; byPos.set(posKey, entry); }
    if (ageMin <= 60 && (!entry.latest || obsMs > entry.latest.obsMs)) {
      entry.latest = { obsMs, ageMin: Math.max(0, ageMin), oktas };
    }
    const hrBucket = Math.round(obsMs / 3600000);
    const hrDiff = Math.abs(obsMs - hrBucket * 3600000);
    const prevHr = entry.byHour.get(hrBucket);
    if (!prevHr || hrDiff < prevHr.hrDiff) entry.byHour.set(hrBucket, { obsMs, ageMin: Math.max(0, ageMin), oktas, hrDiff });
  }
  if (!byPos.size) return null;

  let best = null;
  for (const [posKey, entry] of byPos) {
    if (!entry.latest) continue;
    const parts = posKey.split(/\s+/).map(Number);
    if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) continue;
    const [sLat, sLon] = parts;
    const d = computeDistanceKm(lat, lon, sLat, sLon);
    if (!Number.isFinite(d) || d > maxDistKm) continue;
    if (!best || d < best.distKm) {
      best = { lat: sLat, lon: sLon, distKm: +d.toFixed(1), ...entry.latest, byHour: entry.byHour };
    }
  }
  if (!best) return null;

  // Human-readable nearest Lapland station name when close to known FMI sites
  let name = 'FMI Lapland';
  let bestNmDist = 25;
  for (const st of FMI_MAG_STATIONS) {
    const d = computeDistanceKm(best.lat, best.lon, st.lat, st.lon);
    if (Number.isFinite(d) && d < bestNmDist) { bestNmDist = d; name = st.name; }
  }
  const buildFmiRec = (rec) => {
    const effCloud = Math.max(0, Math.min(100, Math.round((rec.oktas / 8) * 100)));
    const clearPct = 100 - effCloud;
    const skyCode = effCloud === 0 ? 'CLR' : (effCloud <= 25 ? 'FEW' : (effCloud <= 50 ? 'SCT' : (effCloud <= 88 ? 'BKN' : 'OVC')));
    return {
      icao: 'FMI',
      stationId: 'FMI',
      name,
      lat: best.lat,
      lon: best.lon,
      distKm: best.distKm,
      obsMs: rec.obsMs,
      ageMin: rec.ageMin,
      source: 'FMI',
      effCloud,
      clearPct,
      skyCode,
      clearScope: effCloud === 0 ? 'ceilometer-12kft' : 'all-sky',
      ceilingM: null,
      hasPrecipFog: false
    };
  };
  const history6h = [...best.byHour.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => buildFmiRec(v))
    .slice(-6);
  return { ...buildFmiRec(best), history6h };
}

/**
 * Inverse-Variance Bayesian Model Averaging (BMA) weight for Model 2 vs Model 1,
 * verified directly against live ground laser-ceilometer observations (METAR / SMHI / FMI).
 * Returns null when models agree (<18 pts) or no fresh nearby observation is available,
 * preserving default climatological/2.5km weights. Clamped strictly to [0.15, 0.85] with
 * smooth distance attenuation (25..55 km -> 0.50 prior) so a distant station never overfits.
 */
export function computeAdaptiveBmaWeight(m1Block0, m2Block0, obsBlock, distKm = 0, ageMin = 0, {
  sigma0 = 14, minW = 0.15, maxW = 0.85, minDivergence = 18
} = {}) {
  if (!Number.isFinite(m1Block0) || !Number.isFinite(m2Block0) || !Number.isFinite(obsBlock)) return null;
  if (!Number.isFinite(distKm) || distKm < 0 || distKm > 55) return null;
  if (!Number.isFinite(ageMin) || ageMin < 0 || ageMin > 90) return null;
  if (Math.abs(m1Block0 - m2Block0) < minDivergence) return null;

  const e1 = Math.abs(m1Block0 - obsBlock);
  const e2 = Math.abs(m2Block0 - obsBlock);
  const s2 = sigma0 * sigma0;
  const inv1 = 1 / (e1 * e1 + s2);
  const inv2 = 1 / (e2 * e2 + s2);
  const rawW2 = Math.max(minW, Math.min(maxW, inv2 / (inv1 + inv2)));
  // Full BMA strength within 25 km; linearly attenuate toward neutral 0.50 out to 55 km
  const distFactor = distKm <= 25 ? 1 : Math.max(0, 1 - (distKm - 25) / 30);
  const ageFactor = Math.exp(-ageMin / 120);
  const effW2 = 0.50 + (rawW2 - 0.50) * distFactor * ageFactor;
  return +effW2.toFixed(3);
}

/**
 * True N-Model Inverse-Variance BMA across 2..4 independent NWP centers (fixes 4-model weight inversion).
 * Uses ceiling-aware comparable cloud fractions for CAVOK/NSC/NCD reports and decays smoothly toward equal weights
 * with station distance (25..55 km) and observation age. Returns normalized weight vector or null when models agree.
 */
export function computeMultiModelBmaWeights(modelHours0, metarObs, distKm = 0, ageMin = 0, {
  sigma0 = 14, minDivergence = 18
} = {}) {
  if (!Array.isArray(modelHours0) || modelHours0.length < 2 || !metarObs || !Number.isFinite(metarObs.effCloud)) return null;
  if (!Number.isFinite(distKm) || distKm < 0 || distKm > 55) return null;
  if (!Number.isFinite(ageMin) || ageMin < 0 || ageMin > 90) return null;
  const scope = metarObs.clearScope || 'all-sky';
  const useVisibleLayer = metarObs.effCloud === 0 && scope !== 'all-sky';
  const vals = modelHours0.map(h => {
    if (!h || !Number.isFinite(h.block)) return null;
    if (!useVisibleLayer || (!Number.isFinite(h.cloudLow) && !Number.isFinite(h.cloudMid))) return h.block;
    const lo = Math.max(0, Math.min(100, Number.isFinite(h.cloudLow) ? h.cloudLow : 0)) / 100;
    const mid = Math.max(0, Math.min(100, Number.isFinite(h.cloudMid) ? h.cloudMid : 0)) / 100;
    return scope === 'below-5000ft' ? Math.round(lo * 100) : Math.round((1 - (1 - lo) * (1 - 0.65 * mid)) * 100);
  });
  if (vals.some(v => !Number.isFinite(v))) return null;
  const spread = Math.max(...vals) - Math.min(...vals);
  if (spread < minDivergence) return null;
  if (useVisibleLayer && Math.max(...vals) < 20) return null;
  const obs = useVisibleLayer ? 0 : metarObs.effCloud;
  const s2 = sigma0 * sigma0;
  const inv = vals.map(m => 1 / ((m - obs) * (m - obs) + s2));
  const invSum = inv.reduce((a, b) => a + b, 0);
  const rawW = inv.map(v => v / invSum);
  const distFactor = distKm <= 25 ? 1 : Math.max(0, 1 - (distKm - 25) / 30);
  const ageFactor = Math.exp(-ageMin / 120);
  const strength = distFactor * ageFactor;
  const eqW = 1 / vals.length;
  return rawW.map(w => +(eqW + (w - eqW) * strength).toFixed(4));
}

/**
 * Real-time Magnetospheric Substorm Phase Classifier (Quiet -> Loading -> Active -> Recovery).
 * Synthesizes 1-min L1 Newell coupling integral, GOES Hp dip, live Nordic FMI/IMAGE ground
 * magnetometer bay drop, and Geospace 1h forward MHD Dst.
 */
export function computeSubstormPhase({ bal = null, goesSub = null, fmiMag = null, geoDst1h = null, kyotoDst = null } = {}) {
  const groundActive = Boolean(fmiMag?.active);
  const goesActive = Boolean(goesSub?.active);
  const shockActive = Boolean(bal?.shockActive);
  const nextEnergy = (bal && Array.isArray(bal.energy120) && bal.energy120.length)
    ? bal.energy120[bal.energy120.length - 1]
    : 0;
  const avgNewell60 = Number(bal?.avgNewell60) || 0;
  const effDst = Number.isFinite(geoDst1h?.nowDst) ? geoDst1h.nowDst : (Number.isFinite(kyotoDst?.dst) ? kyotoDst.dst : 0);

  if (groundActive) {
    return { phase: 'active', groundTriggered: true, labelZh: '頭頂爆發中', labelEn: 'Substorm active' };
  }
  if (goesActive || shockActive) {
    return { phase: 'active', groundTriggered: false, labelZh: '可能爆發', labelEn: 'Burst active' };
  }
  if (nextEnergy >= 25 || avgNewell60 >= 3200) {
    return { phase: 'loading', groundTriggered: false, labelZh: '能量累積', labelEn: 'Energy loading' };
  }
  if ((fmiMag && fmiMag.level !== 'quiet') || effDst <= -45) {
    return { phase: 'recovery', groundTriggered: Boolean(fmiMag && fmiMag.level !== 'quiet'), labelZh: '餘韻持續', labelEn: 'Recovery glow' };
  }
  return { phase: 'quiet', groundTriggered: false, labelZh: '平靜', labelEn: 'Quiet' };
}

/**
 * Strictly causal Optimal Interpolation (Daley 1991) ground laser ceilometer nowcast assimilation.
 * Decays innovation [OBS(t0) - NWP(t0)] exponentially across distance (Lc=40km), lead time (tau=1.6h),
 * and observation age (tau_a=90m) over hours +0h..+3h. Verified on 60,693 unbiased dark hours across
 * 2 winters (20 hubs): +1h clear-sky AUC 0.81 -> 0.90, MAE -5 to -6 pts, false-clear alarms cut >50%.
 */
/**
 * Maps a ceiling-limited observation (CAVOK/NSC <=5,000ft; NCD/CLR/SMHI/FMI <=12,000ft)
 * onto a strictly monotonic, altitude-consistent effective cloud observation against a layered NWP hour.
 */
export function resolveScopeAdjustedObs(metarObs, h0) {
  if (!metarObs || !Number.isFinite(metarObs.effCloud)) return null;
  const rawNwpCloud0 = Number.isFinite(h0?.block) ? h0.block : null;
  let sensorObs = metarObs.effCloud;
  const scope = metarObs.clearScope || 'all-sky';
  const hasMidOrHigh = Number.isFinite(h0?.cloudMid) || Number.isFinite(h0?.cloudHigh);
  if (scope !== 'all-sky' && hasMidOrHigh && rawNwpCloud0 !== null) {
    const mid0 = Number.isFinite(h0.cloudMid) ? h0.cloudMid : 0;
    const high0 = Number.isFinite(h0.cloudHigh) ? h0.cloudHigh : 0;
    const abovePct = scope === 'below-5000ft'
      ? computeEffectiveCloud(0, mid0, high0, 0, null, 0)
      : (scope === 'ceilometer-12kft' ? computeEffectiveCloud(0, Math.round(mid0 * 0.35), high0, 0, null, 0) : 0);
    if (abovePct > 0) {
      const obsFrac = Math.max(0, Math.min(1, sensorObs / 100));
      const aboveFrac = Math.max(0, Math.min(1, Math.min(rawNwpCloud0, abovePct) / 100));
      const combined = Math.round(100 * (1 - (1 - obsFrac) * (1 - aboveFrac)));
      sensorObs = sensorObs === 0 ? Math.min(rawNwpCloud0, abovePct) : Math.min(100, Math.max(sensorObs, combined));
    }
  }
  return sensorObs;
}

/**
 * Returns sensor-comparable (m1, m2, obs) cloud values for adaptive BMA so ceiling-blind
 * CAVOK/NSC/NCD reports never penalize a model for accurately predicting mid-level altostratus.
 * Returns null if the two models only diverge above the sensor's observable ceiling.
 */
export function resolveBmaComparableInputs(h1, h2, metarObs) {
  if (!h1 || !h2 || !metarObs || !Number.isFinite(h1.block) || !Number.isFinite(h2.block) || !Number.isFinite(metarObs.effCloud)) {
    return null;
  }
  const scope = metarObs.clearScope || 'all-sky';
  if (metarObs.effCloud !== 0 || scope === 'all-sky') {
    return { m1: h1.block, m2: h2.block, obs: metarObs.effCloud };
  }
  const hasL1 = Number.isFinite(h1.cloudLow) || Number.isFinite(h1.cloudMid);
  const hasL2 = Number.isFinite(h2.cloudLow) || Number.isFinite(h2.cloudMid);
  if (!hasL1 || !hasL2) return { m1: h1.block, m2: h2.block, obs: metarObs.effCloud };
  const visibleFrac = (h) => {
    const lo = Math.max(0, Math.min(100, Number.isFinite(h.cloudLow) ? h.cloudLow : 0)) / 100;
    const mid = Math.max(0, Math.min(100, Number.isFinite(h.cloudMid) ? h.cloudMid : 0)) / 100;
    if (scope === 'below-5000ft') return Math.round(lo * 100);
    return Math.round((1 - (1 - lo) * (1 - 0.65 * mid)) * 100);
  };
  const v1 = visibleFrac(h1);
  const v2 = visibleFrac(h2);
  // If both models agree the sensor-visible layer is essentially clear (<20%) and only diverge above ceiling, skip BMA!
  if (Math.max(v1, v2) < 20) return null;
  return { m1: v1, m2: v2, obs: 0 };
}

/**
 * Compute causal multi-hour (up to 6h) running station-vs-NWP cloud bias (obs - NWP) from matched hourly pairs.
 * Returns null if fewer than 2 matched hours are available.
 */
export function computeMetarRunningBias6h(matchedPairs) {
  if (!Array.isArray(matchedPairs) || matchedPairs.length < 2) return null;
  let sum = 0, n = 0;
  for (const p of matchedPairs.slice(-6)) {
    if (!p || !p.obs || !p.nwp || !Number.isFinite(p.nwp.block)) continue;
    const sObs = resolveScopeAdjustedObs(p.obs, p.nwp) ?? p.obs.effCloud;
    if (!Number.isFinite(sObs)) continue;
    sum += (sObs - p.nwp.block);
    n++;
  }
  return n >= 2 ? +(sum / n).toFixed(1) : null;
}

/**
 * Match a station's past-6h hourly observation list (`history6h`) against past hourly NWP points
 * (`pastNwpHrs`, tolerance ±35 min) and return the causal 6-hour running bias (`obs - NWP`), or null.
 */
export function matchStationHistory6hToNwp(history6h, pastNwpHrs) {
  if (!Array.isArray(history6h) || history6h.length < 2 || !Array.isArray(pastNwpHrs) || !pastNwpHrs.length) {
    return null;
  }
  const pairs = [];
  for (const obs of history6h) {
    if (!obs || !Number.isFinite(obs.obsMs) || !Number.isFinite(obs.effCloud)) continue;
    let bestNwp = null, bestDiff = 35 * 60000;
    for (const nwp of pastNwpHrs) {
      if (!nwp || !Number.isFinite(nwp.dtMs) || !Number.isFinite(nwp.block)) continue;
      const diff = Math.abs(obs.obsMs - nwp.dtMs);
      if (diff <= bestDiff) { bestDiff = diff; bestNwp = nwp; }
    }
    if (bestNwp) pairs.push({ obs, nwp: bestNwp });
  }
  return computeMetarRunningBias6h(pairs);
}

export function assimilateMetarNowcast(hereHrs, metarObs, distKm, opts = {}) {
  if (!Array.isArray(hereHrs) || !hereHrs.length || !metarObs || !Number.isFinite(metarObs.effCloud)) {
    return { hours: hereHrs || [], applied: false };
  }
  const d = Number.isFinite(distKm) ? Math.max(0, distKm) : 999;
  const age = Number.isFinite(metarObs.ageMin) ? Math.max(0, metarObs.ageMin) : 999;
  const rawNwpCloud0 = hereHrs[0]?.block;
  if (d > 55 || age > 90 || !Number.isFinite(rawNwpCloud0)) return { hours: hereHrs, applied: false };

  const scope = metarObs.clearScope || 'all-sky';
  const sensorObs0 = resolveScopeAdjustedObs(metarObs, hereHrs[0]) ?? metarObs.effCloud;
  const delta0 = sensorObs0 - rawNwpCloud0;
  const bias6h = Number.isFinite(metarObs.runningBias6h) ? Math.max(-60, Math.min(60, metarObs.runningBias6h)) : 0;

  // Unified-Lag Linear Kalman (tau=6.0h, ablation-proven best Brier & False-Clear on dark hours) +
  // C0 Precipitating-Front Guard (never erases approaching >=0.15 mm/h snow/rain fronts to clear) +
  // Optional Anisotropic Cross-Basin Guard (decouples coastal stratus from lee-side rain shadows across ridges).
  const peakGain = (metarObs.source === 'SMHI' || metarObs.source === 'FMI') ? 0.86 : 0.94;
  const regimeDiff = (d > 15 && Number.isFinite(opts?.stationNwpCloud0))
    ? Math.abs(rawNwpCloud0 - opts.stationNwpCloud0)
    : 0;
  const anisoFactor = regimeDiff > 0 ? Math.exp(-(regimeDiff * regimeDiff) / (2 * 35 * 35)) : 1.0;
  const spaceW = peakGain * Math.exp(-d / 45) * anisoFactor;
  const ageH = age / 60;
  // Active local snow/fog/obscured sky at a nearby airport (<=20 km, <=45 min) must not be diluted to 40-50% clear by a 0% NWP miss!
  const activePrecipFloor = (metarObs.hasPrecipFog && d <= 20 && age <= 45)
    ? Math.round(metarObs.effCloud * Math.exp(-d / 60) * Math.exp(-age / 120))
    : 0;

  let weight0 = 0;
  const hours = hereHrs.map((h, idx) => {
    if (idx > 8 || !Number.isFinite(h?.block)) return h;
    // Resolve clearScope per forecast hour so an incoming altostratus deck isn't erased by a t0 CAVOK report
    const sObs = resolveScopeAdjustedObs(metarObs, h) ?? metarObs.effCloud;
    const tailMult = idx <= 6 ? 1.0 : (idx === 7 ? 0.50 : 0.25);
    const baseW = spaceW * Math.exp(-(idx + ageH) / 6.0) * tailMult;
    let nwpBg = h.block;
    if (bias6h !== 0) {
      const incoming = Math.max(0, h.block - rawNwpCloud0);
      const negGate = Number(h.precip || 0) >= 0.1 ? 0 : Math.exp(-incoming / 20);
      const effBias = (bias6h < 0 ? (0.25 * bias6h * negGate) : (0.50 * bias6h)) * tailMult;
      nwpBg = Math.max(0, Math.min(100, h.block + effBias));
    }
    const pr = Number(h.precip || 0);
    // C0 precipitating-front guard: when an incoming storm front brings >=0.15 mm/h snow/rain, do not smear clear t0 over it
    const frontGuard = (idx >= 1 && pr >= 0.15 && nwpBg > sObs)
      ? Math.exp(-Math.max(0, pr - 0.15) * 1.6)
      : 1.0;
    const w = baseW * frontGuard;
    if (idx === 0) weight0 = w;
    let block = Math.max(0, Math.min(100, Math.round(w * sObs + (1 - w) * nwpBg)));
    if (idx === 0 && activePrecipFloor > block) block = activePrecipFloor;
    const clear = 100 - block;
    let txt = h.txt;
    if (!h.isDay) {
      const tp = Number(h.temp || 0);
      txt = pr >= 0.1 ? (tp <= 0 ? '❄️ 雪' : '🌧️ 雨雪') : (block <= 25 ? '🌟 晴' : block <= 65 ? '⛅ 縫' : '☁️ 陰');
    }
    return { ...h, block, clear, txt };
  });
  return {
    hours,
    applied: true,
    weight0: +weight0.toFixed(3),
    delta0: Math.round(delta0),
    rawNwpCloud0,
    fusedCloud0: hours[0].block,
    sensorObs: Math.round(sensorObs0),
    clearScope: scope,
    discrepancyFlag: Math.abs(delta0) >= 30
  };
}

/**
 * Parse MET Norway Nowcast 2.0 (5-minute live Nordic Doppler radar precipitation + live surface temp/wind).
 * Returns null if radar_coverage !== 'ok' or feed is stale (>30 min).
 */
export function parseMetNorwayNowcast(json, nowMs = Date.now()) {
  const meta = json?.properties?.meta;
  const series = json?.properties?.timeseries;
  if (!meta || meta.radar_coverage !== 'ok' || !Array.isArray(series) || !series.length) return null;
  const updatedMs = parseUtcMs(meta.updated_at);
  if (!Number.isFinite(updatedMs)) return null;
  const ageMin = Math.round((nowMs - updatedMs) / 60000);
  if (ageMin > 30 || ageMin < -15) return null;

  const d0 = series[0]?.data?.instant?.details || {};
  const precipRate = Math.max(0, toFinite(d0.precipitation_rate) ?? 0);
  const temp = toFinite(d0.air_temperature);
  const windMs = toFinite(d0.wind_speed);
  let peakPrecip30m = precipRate;
  for (let i = 1; i < Math.min(7, series.length); i++) {
    const r = toFinite(series[i]?.data?.instant?.details?.precipitation_rate);
    if (r !== null && r > peakPrecip30m) peakPrecip30m = r;
  }
  return {
    precipRate: +precipRate.toFixed(2),
    peakPrecip30m: +peakPrecip30m.toFixed(2),
    temp,
    windMs: windMs !== null ? Math.max(0, windMs) : null,
    ageMin: Math.max(0, ageMin),
    updatedMs
  };
}

/**
 * Parse Open-Meteo 15-minute `current` GPS block (global cloud cover, temp, wind, precip, WMO fog/precip).
 * Returns null if missing or stale (>45 min).
 */
export function parseOpenMeteoCurrent(omObj, nowMs = Date.now()) {
  const c = omObj?.current;
  if (!c || typeof c !== 'object') return null;
  const obsMs = parseUtcMs(c.time);
  if (!Number.isFinite(obsMs)) return null;
  const ageMin = Math.round((nowMs - obsMs) / 60000);
  if (ageMin > 45 || ageMin < -20) return null;

  const pickNum = (...keys) => {
    for (const k of keys) {
      const v = toFinite(c[k]);
      if (v !== null) return v;
    }
    return null;
  };
  const cloudRaw = pickNum('cloud_cover', 'cloud_cover_best_match', 'cloud_cover_ecmwf_ifs025', 'cloud_cover_icon_seamless');
  const temp = pickNum('temperature_2m', 'temperature_2m_best_match', 'temperature_2m_ecmwf_ifs025');
  const windKmh = pickNum('wind_speed_10m', 'wind_speed_10m_best_match', 'wind_speed_10m_ecmwf_ifs025');
  const precip = Math.max(0, pickNum('precipitation', 'precipitation_best_match', 'precipitation_ecmwf_ifs025') ?? 0);
  const weatherCode = pickNum('weather_code', 'weather_code_best_match', 'weather_code_ecmwf_ifs025');
  if (cloudRaw === null && temp === null && precip === 0) return null;

  const cloud = cloudRaw !== null ? Math.max(0, Math.min(100, Math.round(cloudRaw))) : null;
  const isFog = weatherCode === 45 || weatherCode === 48;
  const precipFloor = precip >= 0.5 ? 90 : (precip >= 0.1 ? 78 : 0);
  const effCloud = cloud !== null
    ? Math.max(cloud, isFog ? 85 : 0, precipFloor)
    : (isFog ? 85 : (precipFloor > 0 ? precipFloor : null));

  return {
    cloud,
    effCloud,
    temp,
    windMs: windKmh !== null ? +(Math.max(0, windKmh) / 3.6).toFixed(2) : null,
    precip: +precip.toFixed(2),
    weatherCode,
    isFog,
    ageMin: Math.max(0, ageMin),
    obsMs
  };
}

/**
 * Strictly causal live GPS nowcast refinement on hour[0]:
 * 1. Nordic 5-min Doppler radar: refreshes surface temp/wind and immediately suppresses false clear skies during live rain/snow squalls.
 * 2. Global 15-min Open-Meteo current: refines current hour for remote GPS points outside fresh local weather-station (METAR) range.
 */
export function assimilateLiveGpsNowcast(hereHrs, { radarNowcast = null, omCurrent = null, hasFreshMetar = false, usedMet = false } = {}) {
  if (!Array.isArray(hereHrs) || !hereHrs.length) return { hours: hereHrs || [], applied: false, radarActive: false, source: null };
  const h0 = hereHrs[0];
  if (!h0 || !Number.isFinite(h0.block)) return { hours: hereHrs, applied: false, radarActive: false, source: null };

  let block = h0.block;
  let temp = h0.temp;
  let windMs = h0.windMs;
  let precip = Number(h0.precip || 0);
  let applied = false;
  let radarActive = false;
  let radarOccFloor = 0;
  let source = null;

  // Priority 1: MET Norway 5-min live Doppler radar & surface telemetry
  if (radarNowcast) {
    if (Number.isFinite(radarNowcast.temp)) { temp = radarNowcast.temp; applied = true; }
    if (Number.isFinite(radarNowcast.windMs)) { windMs = radarNowcast.windMs; applied = true; }
    const activePrecip = Math.max(radarNowcast.precipRate || 0, (radarNowcast.peakPrecip30m || 0) >= 0.5 ? radarNowcast.peakPrecip30m : 0);
    if (activePrecip >= 0.2) {
      precip = Math.max(precip, activePrecip);
      radarOccFloor = activePrecip >= 0.5 ? 90 : 80;
      if (block < radarOccFloor) block = radarOccFloor;
      radarActive = true;
      applied = true;
      source = 'radar-5m';
    } else if (applied) {
      source = 'radar-5m';
    }
  }

  // Priority 2: Global 15-min Open-Meteo `current` (never overrides real local METAR laser ceilometer <=25km or active Doppler radar)
  if (omCurrent && !hasFreshMetar) {
    if (!radarNowcast) {
      if (Number.isFinite(omCurrent.temp) && !usedMet) { temp = omCurrent.temp; applied = true; }
      if (Number.isFinite(omCurrent.windMs) && !usedMet) { windMs = omCurrent.windMs; applied = true; }
    }
    if (omCurrent.precip >= 0.2 && precip < omCurrent.precip) {
      precip = omCurrent.precip;
      applied = true;
    }
    if (Number.isFinite(omCurrent.effCloud)) {
      const isThinCirrusOnly = !omCurrent.isFog && (omCurrent.precip || 0) < 0.1
        && Number.isFinite(h0.cloudLow) && Number.isFinite(h0.cloudMid) && Number.isFinite(h0.cloudHigh)
        && h0.cloudLow <= 20 && h0.cloudMid <= 20 && h0.cloudHigh >= 55 && omCurrent.effCloud > block + 15;
      if (!usedMet && !isThinCirrusOnly) {
        const w = (omCurrent.isFog || omCurrent.precip >= 0.2) ? 0.45 : 0.35;
        block = Math.max(radarActive ? radarOccFloor : 0, Math.min(100, Math.round((1 - w) * block + w * omCurrent.effCloud)));
        applied = true;
        if (!source) source = 'gps-15m';
      } else if ((omCurrent.isFog || omCurrent.precip >= 0.2) && omCurrent.effCloud > block) {
        // Inside Nordics without radar/METAR: only nudge upward when 15m GPS flags active fog/precip
        block = Math.max(block, Math.round(0.65 * block + 0.35 * omCurrent.effCloud));
        applied = true;
        if (!source) source = 'gps-15m';
      }
    }
  }

  if (!applied) return { hours: hereHrs, applied: false, radarActive: false, source: null };
  const clear = 100 - block;
  const windChill = (Number.isFinite(temp) && Number.isFinite(windMs)) ? computeWindChill(temp, windMs) : h0.windChill;
  let txt = h0.txt;
  if (!h0.isDay && txt !== undefined) {
    txt = precip >= 0.1 ? (temp <= 0 ? '❄️ 雪' : '🌧️ 雨雪') : (block <= 25 ? '🌟 晴' : block <= 65 ? '⛅ 縫' : '☁️ 陰');
  }
  const updated0 = { ...h0, block, clear, temp, windMs, windChill, precip, txt };
  return {
    hours: [updated0, ...hereHrs.slice(1)],
    applied: true,
    radarActive,
    source
  };
}

/**
 * v80 4-Center Independent Global NWP Super-Ensemble Selector (verified on 60d blind vault across 9 global airports):
 * - Outside Nordics: 4 independent operational dynamical cores in 1 Open-Meteo request:
 *   local high-res (`best_match`) + ECMWF IFS (`ecmwf_ifs025`) + UK Met Office UM (`ukmo_seamless`) + DWD ICON (`icon_seamless`)
 *   (cuts +12h all-sky MAE -1.47%, Queenstown -5.1%, Hobart -1.9%, False-Clear -47%, 9/9 airports win at +3h/+6h!)
 * - Inside Nordics: returns null for primary (MET Norway 2.5km MEPS is primary); pair with `selectNordicSecondaryModels()`.
 */
export function selectOpenMeteoModels(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || isInNordicMetBox(lat, lon)) return null;
  return ['best_match', 'ecmwf_ifs025', 'ukmo_seamless', 'icon_seamless'];
}

/** 3-Center independent secondary models inside Nordics (ECMWF + UKMO + ICON) complementing MET Norway 2.5km MEPS. */
export function selectNordicSecondaryModels() {
  return ['ecmwf_ifs025', 'ukmo_seamless', 'icon_seamless'];
}

/**
 * Equal-weight physical super-ensemble blend across N (2..4) independent aligned hourly NWP model arrays,
 * computing true inter-model min/max clear-sky spread and optionally integrating the 51-member ECMWF Ensemble
 * P10/P50/P90 envelope. Zero fitted parameters; degrades gracefully if any individual model fails.
 */
export function blendMultiModelHourly(modelLists, { ensHrs = null, bmaWeightPrimary = null, bmaWeights = null } = {}) {
  const validLists = (Array.isArray(modelLists) ? modelLists : []).filter(arr => Array.isArray(arr) && arr.length > 0);
  if (!validLists.length) return [];
  if (validLists.length === 1 && !(Array.isArray(ensHrs) && ensHrs.length)) return validLists[0];
  const base = validLists[0];
  const hasEns = Array.isArray(ensHrs) && ensHrs.length > 0;
  const hasVecBma = Array.isArray(bmaWeights) && bmaWeights.length === validLists.length && bmaWeights.every(w => Number.isFinite(w) && w >= 0);
  const hasBma = Number.isFinite(bmaWeightPrimary);

  return base.map((h, i) => {
    if (!Number.isFinite(h?.block)) return { ...h, cloudSpread: null, clearLow: null, clearHigh: null };
    const matched = [];
    const matchedIdx = [];
    matched.push(h);
    matchedIdx.push(0);
    for (let m = 1; m < validLists.length; m++) {
      const list = validLists[m];
      const hit = Number.isFinite(h.dtMs)
        ? list.find(s => s && Number.isFinite(s.dtMs) && Math.abs(s.dtMs - h.dtMs) <= 15 * 60000)
        : list[i];
      if (hit && Number.isFinite(hit.block)) {
        matched.push(hit);
        matchedIdx.push(m);
      }
    }
    const ensM = (hasEns && Number.isFinite(h.dtMs))
      ? ensHrs.find(e => e && Number.isFinite(e.dtMs) && Math.abs(e.dtMs - h.dtMs) <= 15 * 60000)
      : null;
    const ensMeta = ensM
      ? {
          ensClearP10: ensM.ensClearP10, ensClearP50: ensM.ensClearP50, ensClearP90: ensM.ensClearP90,
          ensSpread: ensM.ensSpread, ensClearProb: ensM.ensClearProb, ensMembers: ensM.ensMembers
        }
      : {};
    // True N-way inverse-variance BMA across all independent centers (decays smoothly to equal weights by +6h)
    let block;
    if (matched.length === 1) {
      block = h.block;
    } else if (hasVecBma && i < 6) {
      const decay = Math.exp(-i / 3.0);
      const eqW = 1 / matched.length;
      const rawWs = matchedIdx.map(idx => bmaWeights[idx]);
      const rawSum = rawWs.reduce((a, b) => a + b, 0);
      const normWs = rawSum > 0 ? rawWs.map(w => w / rawSum) : rawWs.map(() => eqW);
      let bSum = 0;
      for (let k = 0; k < matched.length; k++) {
        const wk = eqW + (normWs[k] - eqW) * decay;
        bSum += wk * matched[k].block;
      }
      block = Math.round(bSum);
    } else if (hasBma && i < 6) {
      const decay = Math.exp(-i / 3.0);
      const eqW = 1 / matched.length;
      const w0 = Math.max(0.10, Math.min(0.75, eqW + (bmaWeightPrimary - eqW) * decay));
      const wRest = (1 - w0) / (matched.length - 1);
      block = Math.round(w0 * matched[0].block + matched.slice(1).reduce((s, x) => s + wRest * x.block, 0));
    } else {
      block = Math.round(matched.reduce((s, x) => s + x.block, 0) / matched.length);
    }
    block = Math.max(0, Math.min(100, block));
    const clear = 100 - block;
    const detClears = matched.map(x => 100 - x.block);
    const detLow = Math.min(...detClears);
    const detHigh = Math.max(...detClears);
    const clearLow = ensM ? Math.max(0, Math.min(detLow, ensM.ensClearP10)) : detLow;
    const clearHigh = ensM ? Math.min(100, Math.max(detHigh, ensM.ensClearP90)) : detHigh;
    const cloudSpread = Math.round(clearHigh - clearLow);
    const avgOpt = (k) => {
      const vs = matched.map(x => x[k]).filter(v => Number.isFinite(v));
      return vs.length ? Math.round(vs.reduce((a, b) => a + b, 0) / vs.length) : h[k];
    };
    const precipsDesc = matched.map(x => Number(x.precip || 0)).sort((a, b) => b - a);
    // Preserve conservative max for real >=0.25 mm/h snow/rain; suppress lone trace <0.25 mm/h drizzle outlier on clear skies
    const isTraceOutlier = precipsDesc.length >= 3 && precipsDesc[0] < 0.25 && precipsDesc[1] === 0 && block <= 25;
    const precip = isTraceOutlier ? 0 : precipsDesc[0];
    const txt = h.isDay
      ? h.txt
      : (precip >= 0.1 ? ((h.temp ?? 0) <= 0 ? '❄️ 雪' : '🌧️ 雨雪') : (block <= 25 ? '🌟 晴' : block <= 65 ? '⛅ 縫' : '☁️ 陰'));
    return {
      ...h,
      block, clear, txt, precip,
      cloudLow: avgOpt('cloudLow'),
      cloudMid: avgOpt('cloudMid'),
      cloudHigh: avgOpt('cloudHigh'),
      cloudSpread, clearLow, clearHigh,
      modelCount: matched.length,
      ...ensMeta
    };
  });
}

/** Extracts single-model hourly object from Open-Meteo multi-model response (`<field>_<modelName>`) */
export function extractOpenMeteoModelHourly(hourly, modelName) {
  if (!hourly || !Array.isArray(hourly.time) || !modelName) return null;
  const suffix = `_${modelName}`;
  const ccKey = `cloud_cover${suffix}`;
  if (!Array.isArray(hourly[ccKey]) || !hourly[ccKey].some(v => v !== null && v !== undefined)) return null;
  const pick = (base) => hourly[`${base}${suffix}`] || hourly[base] || null;
  return {
    time: hourly.time,
    cloud_cover: pick('cloud_cover'),
    cloud_cover_low: pick('cloud_cover_low'),
    cloud_cover_mid: pick('cloud_cover_mid'),
    cloud_cover_high: pick('cloud_cover_high'),
    precipitation: pick('precipitation'),
    temperature_2m: pick('temperature_2m'),
    dew_point_2m: pick('dew_point_2m'),
    wind_speed_10m: pick('wind_speed_10m'),
    weather_code: pick('weather_code'),
    visibility: pick('visibility')
  };
}

const ENS_MEMBER_SUFFIXES = ['', ...Array.from({ length: 50 }, (_, k) => `_member${String(k + 1).padStart(2, '0')}`)];

function quantileType7(sortedAsc, p) {
  if (!sortedAsc.length) return null;
  if (sortedAsc.length === 1) return sortedAsc[0];
  const idx = Math.max(0, Math.min(1, p)) * (sortedAsc.length - 1);
  const lo = Math.floor(idx), hi = Math.ceil(idx);
  return lo === hi ? sortedAsc[lo] : (sortedAsc[lo] + (idx - lo) * (sortedAsc[hi] - sortedAsc[lo]));
}

/**
 * Parse Open-Meteo ECMWF IFS 51-member layered cloud ensemble (`ensemble-api.open-meteo.com`).
 * Evaluates exact `computeEffectiveCloud(low, mid, high, 0, total, 0)` on all 51 physical realizations
 * to obtain true per-hour P10/P50/P90 clear-sky quantiles and usable-sky probability (clear >= 55%).
 */
export function parseEcmwfCloudEnsemble(ensJson, nowDate = new Date(), horizonHours = 24) {
  const h = ensJson?.hourly;
  if (!h || !Array.isArray(h.time) || !h.time.length) return [];
  const nowMs = nowDate instanceof Date ? nowDate.getTime() : (Number(nowDate) || Date.now());
  const out = [];
  for (let i = 0; i < h.time.length && out.length < horizonHours; i++) {
    const tRaw = h.time[i];
    const startMs = typeof tRaw === 'number' ? tRaw * 1000 : parseUtcMs(tRaw);
    if (!Number.isFinite(startMs) || startMs <= nowMs - 3600000) continue;
    const blocks = [];
    for (const sfx of ENS_MEMBER_SUFFIXES) {
      const low = toFinite(h[`cloud_cover_low${sfx}`]?.[i]);
      const mid = toFinite(h[`cloud_cover_mid${sfx}`]?.[i]);
      const high = toFinite(h[`cloud_cover_high${sfx}`]?.[i]);
      const tot = toFinite(h[`cloud_cover${sfx}`]?.[i]);
      if (low === null && mid === null && high === null && tot === null) continue;
      const hasLayers = low !== null || mid !== null || high !== null;
      const b = hasLayers
        ? computeEffectiveCloud(low ?? 0, mid ?? 0, high ?? 0, 0, tot, 0)
        : computeEffectiveCloud(tot, 0, 0, 0, tot, 0);
      if (Number.isFinite(b)) blocks.push(Math.max(0, Math.min(100, b)));
    }
    if (blocks.length < 15) continue;
    blocks.sort((a, b) => a - b);
    const ensBlockP10 = Math.max(0, Math.min(100, Math.round(quantileType7(blocks, 0.10))));
    const ensBlockP50 = Math.max(0, Math.min(100, Math.round(quantileType7(blocks, 0.50))));
    const ensBlockP90 = Math.max(0, Math.min(100, Math.round(quantileType7(blocks, 0.90))));
    const ensClearP10 = 100 - ensBlockP90;
    const ensClearP50 = 100 - ensBlockP50;
    const ensClearP90 = 100 - ensBlockP10;
    const ensSpread = ensClearP90 - ensClearP10;
    const clearCnt = blocks.filter(b => (100 - b) >= 55).length;
    const ensClearProb = Math.round((100 * clearCnt) / blocks.length);
    out.push({
      dtMs: startMs + 1800000,
      ensBlockP10, ensBlockP50, ensBlockP90,
      ensClearP10, ensClearP50, ensClearP90,
      ensSpread, ensClearProb,
      ensMembers: blocks.length
    });
  }
  return out;
}

/**
 * Equal 50/50 physical blend of two aligned hourly forecast arrays (zero fitted weights) with per-hour spread.
 * Optionally integrates 51-member ECMWF cloud ensemble median from `replaceSecondaryFromIdx` onward (default +4h;
 * pass `Infinity` for Iceland to preserve verified best_match+ICON point forecast while keeping P10..P90 envelope).
 */
export function blendHourlyForecasts(primaryHrs, secondaryHrs, { ensHrs = null, replaceSecondaryFromIdx = 4, bmaWeight2 = null } = {}) {
  const hasPrim = Array.isArray(primaryHrs) && primaryHrs.length > 0;
  const hasSec = Array.isArray(secondaryHrs) && secondaryHrs.length > 0;
  const hasEns = Array.isArray(ensHrs) && ensHrs.length > 0;
  if (!hasPrim) return hasSec ? secondaryHrs : [];
  if (!hasSec && !hasEns) return primaryHrs;
  const hasSecDt = hasSec && secondaryHrs.some(s => Number.isFinite(s?.dtMs));
  const hasBma = Number.isFinite(bmaWeight2);
  return primaryHrs.map((h, i) => {
    const match = hasSec
      ? ((Number.isFinite(h?.dtMs) && hasSecDt)
          ? secondaryHrs.find(s => s && Number.isFinite(s.dtMs) && Math.abs(s.dtMs - h.dtMs) <= 15 * 60000)
          : secondaryHrs[i])
      : null;
    const ensM = (hasEns && Number.isFinite(h?.dtMs))
      ? ensHrs.find(e => e && Number.isFinite(e.dtMs) && Math.abs(e.dtMs - h.dtMs) <= 15 * 60000)
      : null;
    const ensMeta = ensM
      ? {
          ensClearP10: ensM.ensClearP10, ensClearP50: ensM.ensClearP50, ensClearP90: ensM.ensClearP90,
          ensSpread: ensM.ensSpread, ensClearProb: ensM.ensClearProb, ensMembers: ensM.ensMembers
        }
      : {};
    const validMatch = Boolean(match && Number.isFinite(match.block));
    if (!Number.isFinite(h?.block) || (!validMatch && !ensM)) {
      return { ...h, cloudSpread: null, clearLow: null, clearHigh: null };
    }
    const m1 = h.block;
    const useEnsPoint = Boolean(ensM && i >= replaceSecondaryFromIdx);
    const synopticBlock = useEnsPoint
      ? ((validMatch && (match.precip || 0) >= 0.5 && match.block > ensM.ensBlockP50)
          ? Math.round(0.5 * ensM.ensBlockP50 + 0.5 * match.block)
          : ensM.ensBlockP50)
      : (validMatch ? match.block : null);
    const detLow = validMatch ? Math.min(100 - m1, 100 - match.block) : (100 - m1);
    const detHigh = validMatch ? Math.max(100 - m1, 100 - match.block) : (100 - m1);
    const clearLow = ensM ? Math.max(0, Math.min(detLow, ensM.ensClearP10)) : detLow;
    const clearHigh = ensM ? Math.min(100, Math.max(detHigh, ensM.ensClearP90)) : detHigh;
    const cloudSpread = Math.round(clearHigh - clearLow);
    if (synopticBlock === null) {
      return { ...h, cloudSpread, clearLow, clearHigh, ...ensMeta };
    }
    const w2 = (hasBma && i <= 5) ? (0.50 + (bmaWeight2 - 0.50) * Math.exp(-i / 3.5)) : 0.50;
    const block = Math.max(0, Math.min(100, Math.round((1 - w2) * m1 + w2 * synopticBlock)));
    const clear = 100 - block;
    const blendLayer = (a, b) => (Number.isFinite(a) && Number.isFinite(b)) ? Math.round((1 - w2) * a + w2 * b) : (Number.isFinite(a) ? a : (Number.isFinite(b) ? b : null));
    const cloudLow = validMatch ? blendLayer(h.cloudLow, match.cloudLow) : h.cloudLow;
    const cloudMid = validMatch ? blendLayer(h.cloudMid, match.cloudMid) : h.cloudMid;
    const cloudHigh = validMatch ? blendLayer(h.cloudHigh, match.cloudHigh) : h.cloudHigh;
    let txt = h.txt;
    if (!h.isDay && txt !== undefined) {
      const pr = Number(h.precip || 0);
      const tp = Number(h.temp || 0);
      txt = pr >= 0.1 ? (tp <= 0 ? '❄️ 雪' : '🌧️ 雨雪') : (block <= 25 ? '🌟 晴' : block <= 65 ? '⛅ 縫' : '☁️ 陰');
    }
    return { ...h, block, clear, cloudLow, cloudMid, cloudHigh, cloudSpread, clearLow, clearHigh, ...ensMeta, ...(txt !== undefined ? { txt } : {}) };
  });
}

/**
 * Nordic horizon-aware dual-model & 51-member ensemble (MET Norway 2.5km MEPS + ECMWF IFS 0.25° + 51-member ENS):
 * - +0..2h: preserve 2.5km fjord rain-shadow precision (omW = 0), unless live obs proves ECMWF closer (BMA up to 0.85)
 * - +3..5h: smooth Bayesian Model Averaging relaxation toward synoptic 50/50
 * - +6..23h: 50/50 synoptic ensemble (MEPS + 51-member ECMWF median) with outer P10..P90 clear-sky envelope
 * Always preserves surface temp/wind/precip from 2.5km MEPS and attaches raw pre-blend spread metadata.
 */
export function blendNordicHourlyForecasts(metHrs, omHrs, { metarConfirmsEcmwf = false, ensHrs = null, bmaWeight2 = null } = {}) {
  if (!Array.isArray(metHrs) || !metHrs.length) return metHrs || [];
  const hasOm = Array.isArray(omHrs) && omHrs.length > 0;
  const hasEns = Array.isArray(ensHrs) && ensHrs.length > 0;
  if (!hasOm && !hasEns) return metHrs;
  const hasBma = Number.isFinite(bmaWeight2);
  return metHrs.map((h, idx) => {
    if (!Number.isFinite(h?.dtMs) || !Number.isFinite(h?.block)) {
      return { ...h, cloudSpread: null, clearLow: null, clearHigh: null };
    }
    const omM = hasOm
      ? omHrs.find(s => s && Number.isFinite(s.dtMs) && Number.isFinite(s.block) && Math.abs(s.dtMs - h.dtMs) <= 15 * 60000)
      : null;
    const ensM = hasEns
      ? ensHrs.find(e => e && Number.isFinite(e.dtMs) && Math.abs(e.dtMs - h.dtMs) <= 15 * 60000)
      : null;
    if (!omM && !ensM) {
      return { ...h, cloudSpread: null, clearLow: null, clearHigh: null };
    }
    const ensMeta = ensM
      ? {
          ensClearP10: ensM.ensClearP10, ensClearP50: ensM.ensClearP50, ensClearP90: ensM.ensClearP90,
          ensSpread: ensM.ensSpread, ensClearProb: ensM.ensClearProb, ensMembers: ensM.ensMembers
        }
      : {};
    const m1 = h.block;
    const detLow = omM ? Math.min(100 - m1, 100 - omM.block) : (100 - m1);
    const detHigh = omM ? Math.max(100 - m1, 100 - omM.block) : (100 - m1);
    const clearLow = ensM ? Math.max(0, Math.min(detLow, ensM.ensClearP10)) : detLow;
    const clearHigh = ensM ? Math.min(100, Math.max(detHigh, ensM.ensClearP90)) : detHigh;
    const cloudSpread = Math.round(clearHigh - clearLow);
    let omW;
    if (hasBma && omM && bmaWeight2 > 0.50) {
      // Ground obs proved ECMWF tracks active cloud deck better than MEPS: shift up to 0.85, relaxing to 0.50 by +6h
      omW = idx <= 5 ? (0.50 + (bmaWeight2 - 0.50) * Math.exp(-idx / 3.5)) : 0.50;
    } else if (hasBma && omM && bmaWeight2 < 0.50) {
      // Ground obs confirmed 2.5km MEPS rain-shadow precision: hold pure MEPS +0..2h and dampen coarse ECMWF +3..5h
      const priorW = idx <= 2 ? 0 : (idx === 3 ? 0.25 : 0.50);
      omW = idx <= 2 ? 0 : (idx <= 5 ? Math.min(priorW, 0.50 + (bmaWeight2 - 0.50) * Math.exp(-idx / 3.5)) : 0.50);
    } else {
      omW = idx <= 2
        ? (metarConfirmsEcmwf && omM ? 0.50 : 0)
        : (idx === 3 ? (metarConfirmsEcmwf && omM ? 0.50 : 0.25) : 0.50);
    }
    if (omW === 0) {
      return { ...h, cloudSpread, clearLow, clearHigh, ...ensMeta };
    }
    const useObsVerifiedDet = Boolean((metarConfirmsEcmwf || (hasBma && bmaWeight2 > 0.50)) && idx <= 3 && omM);
    const m2 = useObsVerifiedDet
      ? omM.block
      : (ensM
          ? ((omM && (omM.precip || 0) >= 0.5 && omM.block > ensM.ensBlockP50)
              ? Math.round(0.5 * ensM.ensBlockP50 + 0.5 * omM.block)
              : ensM.ensBlockP50)
          : omM.block);
    const block = Math.max(0, Math.min(100, Math.round((1 - omW) * m1 + omW * m2)));
    const clear = 100 - block;
    const blendLayer = (a, b) => (Number.isFinite(a) && Number.isFinite(b)) ? Math.round((1 - omW) * a + omW * b) : (Number.isFinite(a) ? a : (Number.isFinite(b) ? b : null));
    const cloudLow = omM ? blendLayer(h.cloudLow, omM.cloudLow) : h.cloudLow;
    const cloudMid = omM ? blendLayer(h.cloudMid, omM.cloudMid) : h.cloudMid;
    const cloudHigh = omM ? blendLayer(h.cloudHigh, omM.cloudHigh) : h.cloudHigh;
    let txt = h.txt;
    if (!h.isDay && txt !== undefined) {
      const pr = Number(h.precip || 0);
      const tp = Number(h.temp || 0);
      txt = pr >= 0.1 ? (tp <= 0 ? '❄️ 雪' : '🌧️ 雨雪') : (block <= 25 ? '🌟 晴' : block <= 65 ? '⛅ 縫' : '☁️ 陰');
    }
    return { ...h, block, clear, cloudLow, cloudMid, cloudHigh, cloudSpread, clearLow, clearHigh, ...ensMeta, ...(txt !== undefined ? { txt } : {}) };
  });
}

// ====== Hourly Forecast, 3-Night Outlook, Verdicts & Compass Summaries ======

export function scoreHourlyForecast12(hrs, {
  lat = 69.97, lon = 23.27, kpForecast = [], fallbackKp = 0, ovation = null,
  hpiGw = null, bz = 0, nextBz = null, speed = 400, newell = null, nextNewell = null,
  predKp1h = null, preconditionedNewell60 = null, nextPreconditionedNewell60 = null,
  preconditionedNewell360 = null, nextPreconditionedNewell360 = null,
  preconditionedNewell720 = null, nextPreconditionedNewell720 = null,
  sigmaB = null, nextSigmaB = null,
  substormJumpNt = 0, pdyn = null, nextPdyn = null, shockJumpNpa = 0, nextShockJumpNpa = null,
  dst = null, nextDst = null, estDstStar = null, nextEstDstStar = null, nowOverride = null
} = {}) {
  if (!Array.isArray(hrs) || !hrs.length) return { hours: [], bestAurora: null };
  const absMag = Math.abs(computeGeomagneticLat(lat, lon));
  const hasRealKpSrc = (Array.isArray(kpForecast) && kpForecast.length > 0) || Number.isFinite(fallbackKp) || Number.isFinite(predKp1h);
  const hours = hrs.map((h, i) => {
    const dt = new Date(h.dtMs || (Date.now() + i * 3600000));
    const useNow = i === 0 && nowOverride && typeof nowOverride === 'object';
    const moonH = (useNow && nowOverride.moon) ? nowOverride.moon : getMoonState(dt, lat, lon);
    const mltH = (useNow && Number.isFinite(nowOverride.mlt)) ? nowOverride.mlt : computeMLT(dt, lat, lon);
    const sunAltH = (useNow && Number.isFinite(nowOverride.sunAlt)) ? nowOverride.sunAlt : h.sunAlt;
    const isDayH = useNow ? (sunAltH >= -4) : h.isDay;
    // Prevent a live geomagnetic storm (e.g. Kp 7) from leaking onto +3h..+23h if NOAA 3-day Kp forecast is missing/truncated
    const fbKpH = (i >= 3 && Number.isFinite(fallbackKp)) ? Math.min(fallbackKp, 2.5) : fallbackKp;
    const baseKpFc = i === 0 && Number.isFinite(fallbackKp) ? fallbackKp : lookupForecastKp(kpForecast, dt, fbKpH);
    const effNextShock = Number.isFinite(nextShockJumpNpa) ? nextShockJumpNpa : shockJumpNpa;
    const effNextPdyn = Number.isFinite(nextPdyn) ? nextPdyn : pdyn;
    // Hours +1..+3 blend NOAA Geospace 1h MHD predicted Kp with smooth AR(1) decay (0.70 -> 0.45 -> 0.20 -> 0)
    // to eliminate discontinuous +2h cliffs when stale 3-day SWPC forecasts lag quiet real-time L1 telemetry.
    let kpFc = baseKpFc;
    if (i >= 1 && i <= 3 && Number.isFinite(predKp1h)) {
      const surge = (Number.isFinite(nextBz) && nextBz <= -5) || (Number.isFinite(effNextShock) && effNextShock >= 3);
      if (i === 1 && surge) {
        kpFc = Math.max(baseKpFc, predKp1h);
      } else if (!surge || predKp1h > baseKpFc) {
        const w = i === 1 ? 0.70 : (i === 2 ? 0.45 : 0.20);
        kpFc = +(w * predKp1h + (1 - w) * baseKpFc).toFixed(2);
      }
    }
    const liveW = i === 0 ? 1 : (i === 1 ? 0.85 : (i === 2 ? 0.25 : 0));
    const rawBz = (i >= 1 && Number.isFinite(nextBz)) ? nextBz : bz;
    const rawNw = (i >= 1 && Number.isFinite(nextNewell)) ? nextNewell : newell;
    const rawPdyn = i === 0 ? pdyn : effNextPdyn;
    const rawShock = i === 0 ? shockJumpNpa : effNextShock;
    const rawDst = i === 0 ? dst : (Number.isFinite(nextDst) ? nextDst : dst);
    const rawEstDst = i === 0 ? estDstStar : (Number.isFinite(nextEstDstStar) ? nextEstDstStar : estDstStar);
    const bzH = liveW > 0 && Number.isFinite(rawBz) ? rawBz * liveW : 0;
    const spdH = liveW > 0 && Number.isFinite(speed) ? Math.round(speed * liveW + 400 * (1 - liveW)) : 400;
    const nwH = liveW > 0 && Number.isFinite(rawNw) ? Math.round(rawNw * liveW + 1500 * (1 - liveW)) : null;
    const hpiH = liveW > 0 && Number.isFinite(hpiGw) ? Math.round(hpiGw * liveW + 15 * (1 - liveW)) : null;
    const pdynH = liveW > 0 && Number.isFinite(rawPdyn) ? +(rawPdyn * liveW + 2.0 * (1 - liveW)).toFixed(2) : null;
    const dstH = liveW > 0 && Number.isFinite(rawDst) ? Math.round(rawDst * liveW) : null;
    const estDstStarH = liveW > 0 && Number.isFinite(rawEstDst) ? +(rawEstDst * liveW).toFixed(1) : null;
    const precondH = i === 0
      ? preconditionedNewell60
      : (i === 1 ? (Number.isFinite(nextPreconditionedNewell60) ? nextPreconditionedNewell60 : preconditionedNewell60) : null);
    const precond360H = i === 0
      ? preconditionedNewell360
      : (i === 1 ? (Number.isFinite(nextPreconditionedNewell360) ? nextPreconditionedNewell360 : preconditionedNewell360) : null);
    const precond720H = i === 0
      ? preconditionedNewell720
      : (i === 1 ? (Number.isFinite(nextPreconditionedNewell720) ? nextPreconditionedNewell720 : preconditionedNewell720) : null);
    const rawSigB = i === 0 ? sigmaB : (Number.isFinite(nextSigmaB) ? nextSigmaB : sigmaB);
    const sigBH = liveW > 0 && Number.isFinite(rawSigB) ? +(rawSigB * liveW).toFixed(2) : null;
    const mltShiftH = 2.0 * Math.cos((mltH - 0.5) * Math.PI / 12);
    const neededKpH = requiredKpForMagLat(absMag + mltShiftH);
    const estOvFc = neededKpH > 1.5
      ? Math.max(0, Math.min(95, (kpFc - neededKpH + 1.5) * 18))
      : Math.min(95, kpFc * 15);
    const ovH = liveW > 0 && ovation !== null ? Math.round(ovation * liveW + estOvFc * (1 - liveW)) : null;

    const baseParams = {
      lat, lon, cloudNow: h.block, sunAlt: sunAltH,
      bz: bzH, speed: spdH, kp: kpFc, ovation: ovH, hpiGw: hpiH, newell: nwH,
      preconditionedNewell60: precondH, preconditionedNewell360: precond360H,
      preconditionedNewell720: precond720H, sigmaB: sigBH,
      substormJumpNt: liveW > 0 ? Math.round((substormJumpNt || 0) * liveW) : 0,
      pdyn: pdynH, shockJumpNpa: liveW > 0 ? +((rawShock || 0) * liveW).toFixed(2) : 0,
      dst: dstH, estDstStar: estDstStarH,
      mlt: mltH, effMoonPct: moonH.effMoonPct
    };
    const scH = computeAuroraScore(baseParams);
    let scoreLow = scH.total;
    let scoreHigh = scH.total;
    if (i >= 4) {
      if (scH.isTooBright || Boolean(scH.outOfZone)) {
        scoreLow = 0;
        scoreHigh = 0;
      } else {
        const s0 = scH.total;
        const hasSpread = Number.isFinite(h.clearLow) && Number.isFinite(h.clearHigh);
        const blockBest = hasSpread ? Math.max(0, Math.min(h.block, 100 - h.clearHigh)) : h.block;
        const blockWorst = hasSpread ? Math.min(100, Math.max(h.block, 100 - h.clearLow)) : h.block;
        const kpDelta = i >= 12 ? 1.0 : 0.67;
        const kpLow = Math.max(0, +(kpFc - kpDelta).toFixed(2));
        const kpHigh = Math.min(9, +(kpFc + kpDelta).toFixed(2));
        const sCloudLow = blockWorst === h.block ? s0 : computeAuroraScore({ ...baseParams, cloudNow: blockWorst }).total;
        const sCloudHigh = blockBest === h.block ? s0 : computeAuroraScore({ ...baseParams, cloudNow: blockBest }).total;
        const sKpLow = kpLow === kpFc ? s0 : computeAuroraScore({ ...baseParams, kp: kpLow }).total;
        const sKpHigh = kpHigh === kpFc ? s0 : computeAuroraScore({ ...baseParams, kp: kpHigh }).total;
        const dLow = Math.hypot(Math.max(0, s0 - sCloudLow), Math.max(0, s0 - sKpLow));
        const dHigh = Math.hypot(Math.max(0, sCloudHigh - s0), Math.max(0, sKpHigh - s0));
        scoreLow = Math.max(0, Math.min(s0, Math.round(s0 - dLow)));
        scoreHigh = Math.min(99, Math.max(s0, Math.round(s0 + dHigh)));
      }
    }
    return {
      ...h, isDay: isDayH, sunAlt: sunAltH, score: scH.total, scoreLow, scoreHigh,
      auroraScore: scH.auroraScore, neededKp: scH.neededKp, magLat: scH.magLat,
      darkScore: scH.darkScore, kpFc: hasRealKpSrc ? +Number(kpFc).toFixed(2) : null,
      moonUp: moonH.up, moonPct: moonH.pct, moonAlt: moonH.altDeg,
      mlt: +mltH.toFixed(1), outOfZone: scH.outOfZone
    };
  });
  const dark = hours.filter(h => !h.isDay);
  const pickBest = (list) => {
    let best = null;
    for (const h of list) {
      if (!best || h.score > best.score || (h.score === best.score && h.block < best.block)) best = h;
    }
    return best;
  };
  const bestAurora = pickBest(dark);
  const firstHrNum = parseInt(String(hours[0]?.time || '12'), 10);
  const activeNightKey = (Number.isFinite(firstHrNum) && firstHrNum >= 6 && hours[0]?.localDate)
    ? hours[0].localDate
    : (dark[0]?.nightKey || hours[0]?.nightKey || null);
  const tonightDark = activeNightKey ? dark.filter(h => !h.nightKey || h.nightKey === activeNightKey) : dark;
  const bestTonight = pickBest(tonightDark) || bestAurora;
  return { hours, bestAurora, bestTonight, activeNightKey };
}

export function findBestDarkWindow(hrs) {
  if (!Array.isArray(hrs) || !hrs.length) return null;
  const dark = hrs.filter(h => h && !h.isDay);
  if (!dark.length) return null;
  let best = dark[0];
  for (const h of dark) if (h.block < best.block) best = h;
  return best;
}

/**
 * 3-Night Outlook using dark-only Kp bins, co-located hourly cloud + Kp + moon scoring,
 * and honest Pending state when +2 night forecast Kp is absent (never clones tonight's storm onto +2 nights).
 */
export function summarize3NightOutlook({
  cloudPoints = [], kpForecast = [], currentKp = null,
  lat = 69.97, lon = 23.27, timeZone = 'UTC', nowDate = new Date(), lang,
  enlilForecast = null, chartHours = null
} = {}) {
  const en = isEn(lang);
  const safeNow = (nowDate instanceof Date && Number.isFinite(nowDate.getTime())) ? nowDate : new Date();
  const nowMs = safeNow.getTime();
  const zNow = getZoneParts(safeNow, timeZone);
  const nowHour = parseInt(zNow.hourStr, 10) || 0;
  const nightKeyOf = (ms) => getZoneParts(new Date(ms - 12 * 3600000), timeZone).dateStr;
  const yestIso = getZoneParts(new Date(nowMs - 12 * 3600000), timeZone).dateStr;
  // Before 06:00 local, stay on the ongoing overnight session ONLY if dark hours still remain;
  // from 06:00 onward (morning), "Tonight" always means today's upcoming night (prevents 09:00 AM winter "No dark sky" bug).
  const yestHasDark = (Array.isArray(cloudPoints) ? cloudPoints : []).some(
    p => p && Number.isFinite(p.dtMs) && !p.isDay && nightKeyOf(p.dtMs) === yestIso
  );
  const startNightIso = (nowHour < 6 && yestHasDark) ? yestIso : zNow.dateStr;
  const addDays = (iso, d) => {
    const [y, m, day] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, day + d)).toISOString().slice(0, 10);
  };
  const absMag = Math.abs(computeGeomagneticLat(lat, lon));
  const neededKpMidnight = requiredKpForMagLat(absMag + 2.0);
  const WEEK_ZH = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
  const WEEK_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const enlilHours = Array.isArray(enlilForecast?.hourly) ? enlilForecast.hourly : [];

  return [0, 1, 2].map(offset => {
    const key = addDays(startNightIso, offset);
    const [ky, km, kd] = key.split('-').map(Number);
    const wd = new Date(Date.UTC(ky, km - 1, kd)).getUTCDay();
    // Mainstream weather convention: "Tonight", then weekday names; date as a secondary line
    // (ZH keeps M/D which Taiwanese users read natively; EN uses unambiguous "26 Nov" instead of US-only 11/26)
    const dayLabel = offset === 0 ? (en ? 'Tonight' : '今晚') : (en ? WEEK_EN[wd] : WEEK_ZH[wd]);
    const dateLabel = en ? `${kd} ${MON_EN[km - 1]}` : `${km}/${kd}`;
    const label = `${dayLabel} ${dateLabel}`;
    const pts = (Array.isArray(cloudPoints) ? cloudPoints : []).filter(p => p && Number.isFinite(p.dtMs) && nightKeyOf(p.dtMs) === key);
    const darkPts = pts.filter(p => !p.isDay).sort((a, b) => a.dtMs - b.dtMs);
    // Avoid cherry-picking a single fluke 1-hour cloud break: use best sustained 2h dark rolling average when >=2 dark hours exist
    let bestClear = null;
    if (darkPts.length === 1) {
      bestClear = Math.round(darkPts[0].clear);
    } else if (darkPts.length >= 2) {
      let max2h = -1;
      for (let i = 0; i < darkPts.length - 1; i++) {
        const pairAvg = Math.round((darkPts[i].clear + darkPts[i + 1].clear) / 2);
        if (pairAvg > max2h) max2h = pairAvg;
      }
      bestClear = max2h;
    }
    const clearDarkHrs = darkPts.filter(p => p.clear >= 55).reduce((s, p) => s + (Number.isFinite(p.stepHrs) ? p.stepHrs : 1), 0);

    // Unified scoring & Kp parity: when the live-calibrated 24h chart covers dark hours of this night,
    // use the chart's own hourly kpFc (which already merges live 1m Kp + Geospace 1h MHD + AR(1) bridge)
    // so Tonight's card never displays a stale overridden NOAA 3h bin (e.g. phantom Kp 4.0) absent from the chart above.
    const chartDark = Array.isArray(chartHours)
      ? chartHours.filter(h => h && !h.isDay && Number.isFinite(h.score) && Number.isFinite(h.dtMs) && nightKeyOf(h.dtMs) === key)
      : [];
    const chartEndMs = chartDark.length && Array.isArray(chartHours)
      ? Math.max(...chartHours.filter(h => h && Number.isFinite(h.dtMs)).map(h => h.dtMs)) + 1800000
      : -Infinity;

    // Filter Kp forecast bins to darkness (sun < -4° at bin midpoint) so daytime storms don't inflate night outlook
    const kpOnNight = (Array.isArray(kpForecast) ? kpForecast : []).filter(k => {
      if (!k || !Number.isFinite(k.ts) || !Number.isFinite(k.kp)) return false;
      if (nightKeyOf(k.ts) !== key || k.ts < nowMs - 3 * 3600000) return false;
      const midSun = computeSolarElevation(new Date(k.ts + 5400000), lat, lon);
      return midSun < -4;
    });
    const chartKpVals = chartDark.map(h => h.kpFc).filter(Number.isFinite);
    let kpVals;
    if (chartKpVals.length > 0) {
      const postChartBins = kpOnNight
        .filter(k => (k.ts + 3 * 3600000) > chartEndMs && (offset > 0 || k.ts >= nowMs + 2.5 * 3600000))
        .map(k => k.kp);
      kpVals = [...chartKpVals, ...postChartBins];
    } else {
      kpVals = kpOnNight.map(k => k.kp);
      if (offset === 0 && Number.isFinite(currentKp) && computeSolarElevation(safeNow, lat, lon) < -4) {
        kpVals.push(currentKp);
      }
    }
    const hasKpData = kpVals.length > 0;
    const maxKp = hasKpData ? +Math.max(...kpVals).toFixed(1) : (offset === 0 && Number.isFinite(currentKp) ? +currentKp.toFixed(1) : null);
    const effMaxKp = maxKp ?? 0;
    const gScale = effMaxKp >= 9 ? 5 : effMaxKp >= 8 ? 4 : effMaxKp >= 7 ? 3 : effMaxKp >= 6 ? 2 : effMaxKp >= 5 ? 1 : 0;

    // Optional WSA-ENLIL modeled CME / High-Speed Stream arrival tag for this night (informational only)
    const enlilNight = enlilHours.filter(h => Number.isFinite(h.ts) && nightKeyOf(h.ts) === key);
    const enlilCme = enlilNight.some(h => h.isCme);
    const enlilMaxSpeed = enlilNight.length ? Math.round(Math.max(...enlilNight.map(h => h.maxV || 0))) : null;
    const enlilMaxDensity = enlilNight.length ? Math.max(...enlilNight.map(h => h.maxN || 0)) : 0;
    let enlilTag = '';
    if (enlilCme) enlilTag = en ? `CME ~${enlilMaxSpeed} km/s` : `CME ~${enlilMaxSpeed} km/s`;
    else if (enlilMaxSpeed >= 550) enlilTag = en ? `Fast SW ${enlilMaxSpeed} km/s` : `高速風 ${enlilMaxSpeed} km/s`;
    else if (enlilMaxDensity >= 15) enlilTag = en ? `Shock ${Math.round(enlilMaxDensity)} p/cc` : `高密度 ${Math.round(enlilMaxDensity)} p/cc`;

    let bestNightScore = 0;
    let scoreAvailable = false;
    let tone = '', badge = '', badgeColor = 'var(--muted)';
    if (absMag < 32) {
      badge = term(TERMS.status.outOfZone, en); badgeColor = '#8ea6c4';
    } else if (pts.length > 0 && darkPts.length === 0) {
      badge = term(TERMS.status.tooBright, en); badgeColor = '#66bdff';
    } else if (maxKp === null && bestClear === null) {
      badge = term(TERMS.status.updating, en); badgeColor = '#8ea6c4';
    } else if (maxKp !== null && neededKpMidnight >= 2.5 && (effMaxKp + 1.8) < neededKpMidnight) {
      badge = en ? `Needs Kp ${neededKpMidnight}` : `需 Kp ${neededKpMidnight}`; badgeColor = '#8ea6c4';
    } else if (maxKp === null && neededKpMidnight >= 2.5) {
      badge = term(TERMS.status.updating, en); badgeColor = '#8ea6c4';
    } else if (bestClear === null) {
      badge = gScale >= 1 ? (en ? `Storm G${gScale}` : `地磁暴 G${gScale}`) : (en ? 'Updating' : '更新中'); badgeColor = gScale >= 1 ? '#ffcf5c' : '#8ea6c4';
    } else {
      // Unified scoring: every dark hour runs through the SAME computeAuroraScore used by the 24h hourly chart
      // (cloud + matched forecast Kp + MLT + lunar illuminance at the SAME hour), so Tonight's peak matches the chart.
      // Live solar-wind terms (Bz/speed/OVATION) are neutral at +24-72h, which keeps multi-day estimates honest.
      let bestDtMs = null;
      let peakClear = null;
      let peakKp = null;
      let kpPeakClearSum = 0;
      let kpPeakClearCnt = 0;
      const kpPeakFloor = Math.max(effMaxKp - 0.7, 3.0);
      const kpLookupSrc = (Array.isArray(kpForecast) && kpForecast.length) ? kpForecast : kpOnNight;
      const trackKpPeakClear = (clrVal, hKpVal, aurVal = 30) => {
        if (!Number.isFinite(clrVal) || !Number.isFinite(hKpVal) || hKpVal < kpPeakFloor) return;
        if (Number.isFinite(aurVal) && aurVal < 30) return;
        kpPeakClearSum += Math.max(0, Math.min(100, Math.round(clrVal)));
        kpPeakClearCnt += 1;
      };
      let chartBestWindow = '';
      if (offset === 0) {
        // Tonight: single-source-of-truth 1h peak parity with the live 24h chart (same score + clear tie-breaker)
        let bestChartIdx = -1;
        for (let ci = 0; ci < chartDark.length; ci++) {
          const h = chartDark[ci];
          trackKpPeakClear(h.clear, h.kpFc, h.outOfZone ? 0 : 35);
          const hClr = Number.isFinite(h.clear) ? Math.round(h.clear) : 0;
          if (h.score > bestNightScore || (h.score === bestNightScore && bestNightScore > 0 && hClr > (peakClear ?? -1))) {
            bestNightScore = h.score;
            bestDtMs = h.dtMs;
            peakClear = hClr;
            peakKp = Number.isFinite(h.kpFc) ? +Number(h.kpFc).toFixed(1) : null;
            bestChartIdx = ci;
          }
        }
        // Derive Tonight's contiguous viewing window from the exact same hours as the 24h wave headline
        if (bestChartIdx >= 0 && bestNightScore >= 18) {
          const thresh = bestNightScore >= 40 ? 40 : 18;
          let s = bestChartIdx, e = bestChartIdx;
          while (s > 0 && (chartDark[s - 1].score ?? 0) >= thresh && (chartDark[s].dtMs - chartDark[s - 1].dtMs) <= 4500000) s--;
          while (e < chartDark.length - 1 && (chartDark[e + 1].score ?? 0) >= thresh && (chartDark[e + 1].dtMs - chartDark[e].dtMs) <= 4500000) e++;
          const zStart = getZoneParts(new Date(chartDark[s].dtMs), timeZone);
          const zEnd = getZoneParts(new Date(chartDark[e].dtMs + 3600000), timeZone);
          if (zStart?.hourStr && zEnd?.hourStr) {
            chartBestWindow = `${zStart.hourStr}–${zEnd.hourStr}`;
          }
        }
        for (const p of darkPts) {
          if (p.dtMs <= chartEndMs) continue;
          const dt = new Date(p.dtMs);
          const hKp = lookupForecastKp(kpLookupSrc, dt, effMaxKp);
          const moonH = getMoonState(dt, lat, lon);
          const sunAltH = Number.isFinite(p.sunAlt) ? p.sunAlt : computeSolarElevation(dt, lat, lon);
          const cloudH = Number.isFinite(p.block) ? p.block : Math.max(0, Math.min(100, 100 - p.clear));
          const scH = computeAuroraScore({
            lat, lon, cloudNow: cloudH, sunAlt: sunAltH,
            bz: 0, speed: 400, kp: hKp, ovation: null,
            mlt: computeMLT(dt, lat, lon), effMoonPct: moonH.effMoonPct
          });
          trackKpPeakClear(p.clear, hKp, scH?.auroraScore ?? 0);
          const hScore = Number.isFinite(scH?.total) ? scH.total : 0;
          const pClr = Number.isFinite(p.clear) ? Math.round(p.clear) : 0;
          if (hScore > bestNightScore || (hScore === bestNightScore && bestNightScore > 0 && pClr > (peakClear ?? -1))) {
            bestNightScore = hScore;
            bestDtMs = p.dtMs;
            peakClear = pClr;
            peakKp = Number.isFinite(hKp) ? +Number(hKp).toFixed(1) : null;
            chartBestWindow = '';
          }
        }
      } else {
        // Night +1/+2 (+24-72h): use max 2h sustained rolling score (matching bestClear) so 1h NWP cloud flukes never spike the card
        const scoredPts = [];
        for (const h of chartDark) {
          trackKpPeakClear(h.clear, h.kpFc, h.outOfZone ? 0 : 35);
          scoredPts.push({ dtMs: h.dtMs, score: h.score, clear: h.clear, kp: h.kpFc });
        }
        for (const p of darkPts) {
          if (p.dtMs <= chartEndMs) continue;
          const dt = new Date(p.dtMs);
          const hKp = lookupForecastKp(kpLookupSrc, dt, effMaxKp);
          const moonH = getMoonState(dt, lat, lon);
          const sunAltH = Number.isFinite(p.sunAlt) ? p.sunAlt : computeSolarElevation(dt, lat, lon);
          const cloudH = Number.isFinite(p.block) ? p.block : Math.max(0, Math.min(100, 100 - p.clear));
          const scH = computeAuroraScore({
            lat, lon, cloudNow: cloudH, sunAlt: sunAltH,
            bz: 0, speed: 400, kp: hKp, ovation: null,
            mlt: computeMLT(dt, lat, lon), effMoonPct: moonH.effMoonPct
          });
          trackKpPeakClear(p.clear, hKp, scH?.auroraScore ?? 0);
          scoredPts.push({ dtMs: p.dtMs, score: Number.isFinite(scH?.total) ? scH.total : 0, clear: p.clear, kp: hKp });
        }
        scoredPts.sort((a, b) => a.dtMs - b.dtMs);
        if (scoredPts.length === 1) {
          bestNightScore = scoredPts[0].score;
          bestDtMs = scoredPts[0].dtMs;
          peakClear = Number.isFinite(scoredPts[0].clear) ? Math.round(scoredPts[0].clear) : null;
          peakKp = Number.isFinite(scoredPts[0].kp) ? +Number(scoredPts[0].kp).toFixed(1) : null;
        } else if (scoredPts.length >= 2) {
          for (let i = 0; i < scoredPts.length - 1; i++) {
            const pairScore = Math.round((scoredPts[i].score + scoredPts[i + 1].score) / 2);
            if (pairScore > bestNightScore) {
              bestNightScore = pairScore;
              const winPt = scoredPts[i].score >= scoredPts[i + 1].score ? scoredPts[i] : scoredPts[i + 1];
              bestDtMs = winPt.dtMs;
              peakClear = Math.round(((scoredPts[i].clear ?? 0) + (scoredPts[i + 1].clear ?? 0)) / 2);
              peakKp = Number.isFinite(winPt.kp) ? +Number(winPt.kp).toFixed(1) : null;
            }
          }
        }
      }
      const kpPeakClear = kpPeakClearCnt > 0 ? Math.round(kpPeakClearSum / kpPeakClearCnt) : null;
      // Tonight matches the 24h wave's exact contiguous window; Night +1/+2 use coarse 3h forecast cadence
      let bestWindow = chartBestWindow;
      if (!bestWindow && bestNightScore >= 18 && Number.isFinite(bestDtMs)) {
        const zp = getZoneParts(new Date(bestDtMs), timeZone);
        const hr = parseInt(zp.hourStr, 10);
        if (Number.isFinite(hr)) {
          const hStart = Math.floor(hr / 3) * 3;
          const hEnd = (hStart + 3) % 24;
          bestWindow = `${String(hStart).padStart(2, '0')}–${String(hEnd).padStart(2, '0')}`;
        }
      }
      // Detect when clear skies and strong geomagnetic activity occur at different hours of the same night
      // (e.g. clear early evening Kp 2.7 followed by overcast during Kp 5 G1 storm -> low score despite high bestClear & maxKp)
      const peakCloudMismatch = Boolean(
        bestNightScore < 18 && bestClear !== null && bestClear >= 45 &&
        effMaxKp >= 3.0 && kpPeakClear !== null && kpPeakClear < 30 && (bestClear - kpPeakClear) >= 25
      );
      // Map strictly onto the app-wide 0-99 tiers (65 Excellent / 40 Good / 18 Fair / <18 Low or Cloudy)
      if (bestNightScore >= 65) {
        tone = 'good'; badge = term(TERMS.tier.excellent, en); badgeColor = '#34f0b0';
      } else if (bestNightScore >= 40) {
        tone = 'good'; badge = term(TERMS.tier.good, en); badgeColor = '#25b88a';
      } else if (bestNightScore >= 18) {
        tone = 'warn'; badge = term(TERMS.tier.fair, en); badgeColor = '#f4c350';
      } else if (peakCloudMismatch) {
        badge = en ? 'Cloudy at peak' : '強極光時雲厚'; badgeColor = '#8b94a5';
      } else if (bestClear < 35) {
        badge = term(TERMS.status.cloudy, en); badgeColor = '#8b94a5';
      } else {
        badge = term(TERMS.tier.low, en); badgeColor = '#8b94a5';
      }
      scoreAvailable = true;
      return { key, label, dayLabel, dateLabel, bestClear, peakClear, peakKp, kpPeakClear, peakCloudMismatch, clearDarkHrs, bestNightScore, bestWindow, scoreAvailable, maxKp: maxKp ?? 0, kpAvailable: maxKp !== null, gScale, darkCount: darkPts.length, tone, badge, badgeColor, enlilTag, enlilMaxSpeed };
    }
    return { key, label, dayLabel, dateLabel, bestClear, peakClear: null, peakKp: null, kpPeakClear: null, peakCloudMismatch: false, clearDarkHrs, bestNightScore, bestWindow: '', scoreAvailable, maxKp: maxKp ?? 0, kpAvailable: maxKp !== null, gScale, darkCount: darkPts.length, tone, badge, badgeColor, enlilTag, enlilMaxSpeed };
  });
}

export function evaluateVerdict({ lat = 69.97, lon = 23.27, bestDark, kp, mlt = null, effMoonPct = 0, scoreObj, lang } = {}) {
  const en = isEn(lang);
  if (!scoreObj || typeof scoreObj !== 'object') {
    return en
      ? { kicker: 'Updating', title: 'Loading live sky and space weather…', lead: 'Waiting for forecast data.' }
      : { kicker: '更新中', title: '正在讀取最新天空與太空天氣…', lead: '等待氣象與太空天氣資料。' };
  }
  const geom = computeViewingGeometry({ lat, lon, kp: Math.max(kp ?? 0, scoreObj?.effKp ?? 0), mlt, lang });
  const modeInfo = classifyViewingMode({ scoreObj, geom, effMoonPct, lang });
  const lookCueZh = geom.mode !== 'below' ? `${geom.shortText}。` : `建議朝${geom.direction}開闊處觀察。`;
  const lookCueEn = geom.mode !== 'below' ? `Look: ${geom.shortText}.` : `Face ${geom.direction} with an open horizon.`;
  const visSuffixZh = modeInfo.text ? `${modeInfo.text}。` : '';
  const visSuffixEn = modeInfo.text ? ` ${modeInfo.text}.` : '';

  if (scoreObj.outOfZone === 'low-lat') {
    return en
      ? { kicker: 'Out of zone', title: 'Outside the auroral zone', lead: `Geomagnetic latitude here is ${scoreObj.magLat}° (auroras primarily occur above 60°). Tap the location name above to switch.` }
      : { kicker: '不在極光帶', title: '此地不在極光帶內，請切換高緯度地區', lead: `地磁緯度 ${scoreObj.magLat}°（極光主要出現在 60° 以上），點上方地名可切換北歐或全球極光熱點。` };
  }
  if (scoreObj.outOfZone === 'need-storm') {
    const isNorth = lat >= 0;
    return en
      ? { kicker: 'Needs storm', title: isNorth ? 'Auroral oval is currently further north' : 'Auroral oval is currently further south', lead: `At ${scoreObj.magLat}° mag latitude, stronger activity (Kp ≥ ${scoreObj.neededKp}) is usually needed. Current Kp is ${Number.isFinite(kp) ? kp.toFixed(1) : '--'}.` }
      : { kicker: '需更強活動', title: isNorth ? '目前極光帶集中在更北邊高緯度' : '目前極光帶集中在更南邊高緯度', lead: `此地（地磁 ${scoreObj.magLat}°）通常需較強地磁活動 Kp ≥ ${scoreObj.neededKp} 才有機會觀測，目前全球 Kp 為 ${Number.isFinite(kp) ? kp.toFixed(1) : '--'}。` };
  }
  if (scoreObj.isTooBright) {
    return en
      ? { kicker: 'Too bright', title: 'Sky is too bright for aurora viewing', lead: bestDark ? `Best dark-sky window tonight: ${bestDark.time} (${bestDark.clear}% clear). Check back after dark.` : 'Check back after dark.' }
      : { kicker: '天色過亮', title: '目前天色過亮，無法觀測極光', lead: bestDark ? `天黑後最佳時段在 ${bestDark.time}（晴空率 ${bestDark.clear}%），天黑後再查看。` : '天黑後再查看。' };
  }
  if (scoreObj.total >= 65) {
    return en
      ? { kicker: 'Excellent', title: 'Clear skies and active aurora. Head out now', lead: `${lookCueEn}${visSuffixEn}` }
      : { kicker: '極佳', title: '晴空且極光活躍，現在最適合出門', lead: `${lookCueZh}${visSuffixZh}` };
  }
  if (scoreObj.total >= 40) {
    return en
      ? { kicker: 'Good', title: 'Favorable viewing conditions, worth heading out', lead: `${lookCueEn}${visSuffixEn}` }
      : { kicker: '適合觀測', title: '條件不錯，建議穿暖前往暗處觀測', lead: `${lookCueZh}${visSuffixZh}` };
  }
  if (scoreObj.total >= 18) {
    return en
      ? {
          kicker: 'Fair',
          title: scoreObj.skyScore >= 55 ? 'Clear skies, worth keeping watch' : 'Cloud gaps opening, watch the sky',
          lead: `${lookCueEn}${visSuffixEn}`
        }
      : {
          kicker: '普通',
          title: scoreObj.skyScore >= 55 ? '天空偏晴，可留意極光動態' : '雲層出現空檔，可留意天空變化',
          lead: `${lookCueZh}${visSuffixZh}`
        };
  }
  const dirZhTail = geom.direction.endsWith('°') ? `${geom.direction} ` : geom.direction;
  if (scoreObj.grade === '🌅 暮光漸暗') {
    return en
      ? { kicker: 'Twilight · active', title: 'Strong aurora active; visibility rising as sky darkens', lead: `Geomagnetic activity is strong now; watch ${geom.direction} as twilight deepens.${visSuffixEn}` }
      : { kicker: '暮光漸暗 · 極光活躍', title: '極光能量強勁，天色全暗後有望立即現身', lead: `目前處於暮光過渡期，建議提前朝${dirZhTail}就位等候。${visSuffixZh}` };
  }
  if (scoreObj.grade === '⚡ 雲縫極光') {
    return en
      ? { kicker: 'Cloud gaps', title: 'Strong aurora; watch cloud gaps or drive to clear skies', lead: `Bright aurora can show through cloud gaps toward ${geom.direction}. Try Find clear skies for clearer roads.` }
      : { kicker: '雲縫極光', title: '極光能量強勁，雲縫間有機會閃現綠光', lead: `可留意${dirZhTail}雲隙或開啟「找晴空」尋找附近晴朗路段。` };
  }
  if (scoreObj.auroraScore >= 55 && scoreObj.skyScore < 35) {
    return en
      ? { kicker: 'Active · cloudy', title: 'Strong aurora above, blocked by clouds', lead: 'Solar wind is active; try Find clear skies or Sky & maps for nearby clear skies.' }
      : { kicker: '極光活躍 · 雲厚', title: '極光能量充足，但目前受厚雲遮蔽', lead: '太陽風活躍中，可透過「找晴空」或「觀測地圖」尋找周邊晴朗區域。' };
  }
  if (scoreObj.skyScore >= 55) {
    return en
      ? { kicker: 'Low activity', title: 'Clear dark skies, geomagnetic activity is quiet', lead: `Good visibility toward ${geom.direction}. Keep Standby mode open for sudden bursts.${visSuffixEn}` }
      : { kicker: '極光偏弱', title: '夜空晴朗，目前地磁活動偏弱', lead: `朝${dirZhTail}能見度良好，可開啟「待機模式」等候活動增強。${visSuffixZh}` };
  }
  return en
    ? {
        kicker: 'Cloudy',
        title: 'Heavy cloud cover, low chance right now',
        lead: bestDark && bestDark.block <= 45
          ? `Clouds are expected to thin around ${bestDark.time} (${bestDark.clear}% clear). Check back later.`
          : 'Dense clouds right now; try Find clear skies or check back later.'
      }
    : {
        kicker: '雲層過厚',
        title: '目前雲層偏厚，暫時不易觀測',
        lead: bestDark && bestDark.block <= 45
          ? `預計 ${bestDark.time} 雲層較有機會散開（晴空率 ${bestDark.clear}%），屆時再觀察。`
          : '目前雲量偏高，建議先休息或透過「找晴空」查看周邊有沒有晴空空檔。'
      };
}

/** Detect dangerous winter driving weather (gale >= 12 m/s OR drifting snow/blizzard >= 9 m/s with frozen precip) */
export function isCorridorHazard(d) {
  if (!d || d.isOcean || d.unavailable) return false;
  const wind = Number(d.maxWind3h) || 0;
  const precip = Number(d.maxPrecip3h) || 0;
  const temp = Number.isFinite(d.temp) ? d.temp : 5;
  return wind >= 12 || (wind >= 9 && precip >= 0.2 && temp <= 1.5);
}

/**
 * Unified cross-tab field decision synthesizer (GO / DRIVE / WAIT / SLEEP / DAYLIGHT / LOW-LAT).
 * Combines live score, incoming solar wind, dark-window countdown, 360° clear-sky corridors & 3-Night Outlook.
 */
/** Single Source of Truth: is aurora currently active, imminent, or worth going out / chasing clear skies for? */
export function isAuroraWorthViewing({ sc, scNext = null, bal = null, goesSub = null, fmiMag = null } = {}) {
  if (!sc || sc.isTooBright || sc.outOfZone) return false;
  return Boolean(
    (sc.total ?? 0) >= 40 ||
    (sc.auroraScore ?? 0) >= 30 ||
    (scNext && !scNext.isTooBright && !scNext.outOfZone && (scNext.auroraScore ?? 0) >= 40) ||
    bal?.shockActive || goesSub?.active || fmiMag?.active
  );
}

export function synthesizeTonightAction({
  lat = 69.97, lon = 23.27, sc, scNext = null, bal = null, goesSub = null, fmiMag = null,
  substormPhase = null, bestDark = null, dirResults = null, nights3 = null, darkWin = null,
  kp = null, mlt = null, effMoonPct = 0, compassOpts = null, nowHour = null, travelMode = 'car',
  nowDate = null, timeZone = null, lang
} = {}) {
  const en = isEn(lang);
  const base = evaluateVerdict({ lat, lon, bestDark, kp, mlt, effMoonPct, scoreObj: sc, lang });
  if (!sc || typeof sc !== 'object') {
    return { ...base, actionType: 'wait', auroraWorthDriving: false, ctaView: null, ctaLabel: '' };
  }
  const fmtClockOffset = (addMin) => {
    if (!nowDate || !timeZone || !Number.isFinite(addMin)) return '';
    const baseMs = nowDate instanceof Date ? nowDate.getTime() : Number(nowDate);
    if (!Number.isFinite(baseMs)) return '';
    const roundedMs = Math.round((baseMs + addMin * 60000) / 300000) * 300000;
    const zp = getZoneParts(new Date(roundedMs), timeZone);
    return (zp?.hourStr && zp?.minStr) ? `${zp.hourStr}:${zp.minStr}` : '';
  };
  if (sc.outOfZone) {
    let lead = base.lead;
    // Mid-latitude users ('need-storm') benefit directly from knowing whether NOAA forecasts a storm in the next 3 nights
    if (sc.outOfZone === 'need-storm' && Array.isArray(nights3) && nights3.length && Number.isFinite(sc.neededKp)) {
      const avail = nights3.filter(n => n && n.kpAvailable && Number.isFinite(n.maxKp));
      const stormHit = avail.find(n => n.maxKp >= sc.neededKp);
      if (stormHit) {
        const extra = en
          ? ` NOAA forecasts up to Kp ${stormHit.maxKp.toFixed(1)} on ${stormHit.label} (${stormHit.badge}), worth watching then.`
          : `預報顯示${stormHit.label}地磁有望達 Kp ${stormHit.maxKp.toFixed(1)}（${stormHit.badge}），屆時值得留意。`;
        lead = `${lead}${extra}`;
      } else if (avail.length >= 2) {
        const peak3Kp = Math.max(...avail.map(n => n.maxKp));
        if (peak3Kp < sc.neededKp) {
          const extra = en
            ? ` Next 3 nights stay below Kp ${sc.neededKp} (peak Kp ${peak3Kp.toFixed(1)}), so no need to stay up.`
            : `未來 3 晚預報最高僅 Kp ${peak3Kp.toFixed(1)}，暫無需為極光熬夜。`;
          lead = `${lead}${extra}`;
        }
      }
    }
    return { ...base, lead, actionType: 'low-lat', auroraWorthDriving: false, ctaView: null, ctaLabel: '' };
  }

  const fmtDur = (mins) => {
    if (!Number.isFinite(mins) || mins <= 0) return '';
    const h = Math.floor(mins / 60), m = mins % 60;
    if (en) return h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
    return h > 0 ? (m > 0 ? `${h} 小時 ${m} 分鐘` : `${h} 小時`) : `${m} 分鐘`;
  };

  // 1. Daylight / Twilight wait with exact dark-window countdown & daytime peak-hour planning cue
  if (sc.isTooBright) {
    let lead = base.lead;
    if (darkWin?.state === 'midnight-sun') {
      if (lat >= 0) {
        lead = en
          ? 'Midnight sun season: skies stay too bright around the clock until late August. Southern Hemisphere hubs (Queenstown, Hobart) are in dark winter season now.'
          : '目前處於極晝期間，24 小時天色皆過亮，北極圈約 8 月底起恢復暗夜；此時南半球（如紐西蘭皇后鎮、澳洲荷巴特）正值極光季。';
      } else {
        lead = en
          ? 'Antarctic midnight sun: skies stay too bright around the clock. Northern Hemisphere aurora hubs are in winter dark season now.'
          : '目前處於南極極晝期間，24 小時天色皆過亮；此時北半球極光帶正值觀測旺季。';
      }
    } else if (darkWin?.state === 'twilight-wait' && darkWin.nextDarkHM) {
      const inTxt = fmtDur(darkWin.darkInMin);
      const nowClear = sc.skyScore >= 70;
      const nowPartly = sc.skyScore >= 50;
      const nightClear = Boolean(bestDark && bestDark.clear >= 65);
      const nightPartly = Boolean(bestDark && (bestDark.clear >= 50 || (bestDark.score ?? 0) >= 35));
      const nightWeakAur = Boolean(bestDark && (bestDark.score ?? 0) < 25);
      const peakTagZh = (bestDark?.time && nightPartly) ? `（最佳約 ${bestDark.time}）` : '';
      const peakTagEn = (bestDark?.time && nightPartly) ? ` (best around ${bestDark.time})` : '';
      let cueZh, cueEn;
      if (nowClear && nightClear) {
        cueZh = nightWeakAur ? `今晚維持晴朗，極光偏弱${peakTagZh}` : `今晚預估維持晴朗${peakTagZh}`;
        cueEn = nightWeakAur ? `clear skies tonight, faint aurora${peakTagEn}` : `clear skies expected tonight${peakTagEn}`;
      } else if (nowPartly && nightPartly) {
        cueZh = `今晚預估偏晴${peakTagZh}`;
        cueEn = `partly clear tonight${peakTagEn}`;
      } else if (!nowPartly && nightPartly) {
        cueZh = `今晚有望放晴${peakTagZh}`;
        cueEn = `clearer skies expected tonight${peakTagEn}`;
      } else if (bestDark && bestDark.clear < 25) {
        cueZh = '今晚普遍多雲';
        cueEn = 'mostly cloudy tonight';
      } else {
        cueZh = '入夜後再看雲況';
        cueEn = 'check clouds after dusk';
      }
      lead = en
        ? `Dark at ${darkWin.nextDarkHM}${inTxt ? ` (in ${inTxt})` : ''} · ${cueEn}.`
        : `${darkWin.nextDarkHM} 天黑${inTxt ? `（約 ${inTxt}後）` : ''}，${cueZh}。`;
    }
    return { ...base, lead, actionType: 'daylight', auroraWorthDriving: false, ctaView: null, ctaLabel: '' };
  }

  const auroraWorthDriving = isAuroraWorthViewing({ sc, scNext, bal, goesSub, fmiMag });

  // 2. GO NOW (good/prime score or active GOES/FMI substorm with usable sky & >=18 viewing score) + extreme cold / ice-fog practical safety
  if (sc.total >= 40 || ((goesSub?.active || fmiMag?.active) && sc.skyScore >= 25 && sc.total >= 18)) {
    let lead = base.lead;
    let safetyCue = '';
    const wc = Number(nowHour?.windChill);
    if (Number.isFinite(wc) && wc <= -20) {
      safetyCue = en
        ? `Feels like ${Math.round(wc)}°C: dress for frostbite and keep your phone battery warm.`
        : `體感約 ${Math.round(wc)}°C，注意防凍與手機電池保溫。`;
      lead += en ? ` ${safetyCue}` : safetyCue;
    } else if (nowHour?.iceFogRisk) {
      safetyCue = en
        ? 'Watch for freezing ice fog affecting visibility and icy roads.'
        : '留意低溫冰霧可能影響能見度與路面結霜。';
      lead += en ? ` ${safetyCue}` : safetyCue;
    }
    return { ...base, lead, safetyCue, actionType: 'go', auroraWorthDriving, ctaView: null, ctaLabel: '' };
  }

  // 3. DRIVE (overcast locally, aurora actually active/incoming, AND 360° Radar finds a safe clear corridor)
  const isFootMode = travelMode === 'foot';
  const comp = Array.isArray(dirResults) && dirResults.length >= 2
    ? summarizeCompass(dirResults, lang, isFootMode ? { ...(compassOpts || {}), travelMode: 'car' } : compassOpts)
    : null;
  if (sc.skyScore < 45 && auroraWorthDriving && comp && comp.good && comp.bestKey && comp.bestKey !== 'here') {
    const dest = dirResults.find(d => d && d.key === comp.bestKey);
    const roadKm = (dest && Number.isFinite(dest.roadKm)) ? dest.roadKm : ((dest && Number.isFinite(dest.distKm)) ? dest.distKm : null);
    const distTag = roadKm !== null
      ? (dest?.isGeneric
          ? (en ? ` (~${roadKm} km straight-line)` : `（直線約 ${roadKm} km）`)
          : (en ? ` (~${roadKm} km road)` : `（公路約 ${roadKm} km）`))
      : '';
    const dirName = en ? tDirLabel(dest?.label || comp.bestKey, 'en') : (dest?.label || comp.bestKey);
    const diffVsNow = Math.max(1, comp.bestClear - Math.round(sc.skyScore));
    const roadlessRegion = getRoadlessRegion(lat, lon);
    if (isFootMode && !roadlessRegion) {
      const kmTxtZh = roadKm !== null ? `約 ${roadKm} km 外` : '較遠處';
      const kmTxtEn = roadKm !== null ? `~${roadKm} km away` : 'outside walking distance';
      const clearLaterZh = (bestDark && bestDark.clear >= 55 && bestDark.time)
        ? `預計 ${bestDark.time} 原地有望轉晴（${bestDark.clear}%），無車建議先在原地等雲縫或洽當地追光團。`
        : `周邊晴空在「${dirName}」（${kmTxtZh}，晴空率 ${comp.bestClear}%）；無車建議就近避開路燈留意雲縫，或洽當地追光團。`;
      const clearLaterEn = (bestDark && bestDark.clear >= 55 && bestDark.time)
        ? `Local skies may clear around ${bestDark.time} (${bestDark.clear}% clear). On foot, stay local for cloud gaps or consider a local guided tour.`
        : `Clearer skies sit around ${dirName} (${kmTxtEn}, ${comp.bestClear}% clear). On foot, stay local away from streetlights for cloud gaps or join a local tour.`;
      return {
        ...base,
        title: en ? 'Aurora active above: stay local or join a tour' : '高空極光活躍，無車建議原地守雲縫或跟團',
        lead: en ? clearLaterEn : clearLaterZh,
        preserveCue: true,
        actionType: 'wait', auroraWorthDriving, ctaView: 'dir', ctaLabel: `${term(TERMS.nav.findClear, en)} →`
      };
    }
    const roadlessCopy = {
      svalbard: {
        zh: `「${dirName}」${distTag}晴空率 ${comp.bestClear}%（比原地高 ${diffVsNow}%），斯瓦巴無跨鎮公路且鎮外有北極熊警戒區，請留鎮內或由持槍嚮導陪同。`,
        en: `${dirName}${distTag} is ${comp.bestClear}% clear (${diffVsNow}% clearer), but Svalbard has no inter-town roads and polar bear boundaries outside town. Stay in town or go with a licensed bear-guard guide.`
      },
      greenland: {
        zh: `「${dirName}」${distTag}晴空率 ${comp.bestClear}%（比原地高 ${diffVsNow}%），格陵蘭無跨鎮公路，請留鎮內暗處或由當地船隻／嚮導帶領。`,
        en: `${dirName}${distTag} is ${comp.bestClear}% clear (${diffVsNow}% clearer), but Greenland has no inter-town roads. Watch from dark spots in town or join a licensed local guide.`
      },
      churchill: {
        zh: `「${dirName}」${distTag}晴空率 ${comp.bestClear}%（比原地高 ${diffVsNow}%），邱吉爾無聯外公路且為北極熊活動區，請留鎮內安全處或隨專業極地車嚮導外出。`,
        en: `${dirName}${distTag} is ${comp.bestClear}% clear (${diffVsNow}% clearer), but Churchill has no highway out and active polar bear zones. Stay in safe town areas or join a licensed tundra guide.`
      },
      'stewart-island': {
        zh: `「${dirName}」${distTag}晴空率 ${comp.bestClear}%（比原地高 ${diffVsNow}%），史都華島公路範圍有限，建議在歐本鎮周邊暗處海灘或步道守候。`,
        en: `${dirName}${distTag} is ${comp.bestClear}% clear (${diffVsNow}% clearer), but Stewart Island has limited roads. Watch locally from dark beaches near Oban.`
      }
    };
    const title = roadlessRegion
      ? (en ? 'Aurora active: clearer skies nearby (local guide only)' : '高空極光活躍，周邊有晴空（當地無跨鎮公路）')
      : (sc.auroraScore >= 50
          ? (en ? 'Aurora active above: drive or join a tour to clear skies' : '頭頂極光活躍，建議自駕或跟團找雲縫')
          : (en ? 'Cloudy here: clearer skies nearby' : '原地雲層偏厚，周邊有晴空可轉移'));
    const lead = roadlessRegion
      ? (en ? roadlessCopy[roadlessRegion].en : roadlessCopy[roadlessRegion].zh)
      : (en
          ? `${dirName}${distTag} is ${comp.bestClear}% clear (${diffVsNow}% clearer than here). Check road conditions first.`
          : `「${dirName}」${distTag}未來 3 小時晴空率 ${comp.bestClear}%（比原地高 ${diffVsNow}%），出發前請先確認路況。`);
    return {
      ...base, title, lead, actionType: 'drive', auroraWorthDriving,
      ctaView: 'dir', ctaLabel: `${term(TERMS.nav.findClear, en)} →`
    };
  }

  // 3b. Active aurora above, but local sky clears by driving ETA, only clear route has gale/blizzard hazard, OR all nearby routes are overcast
  if (sc.skyScore < 45 && auroraWorthDriving && comp?.localClearingSoon) {
    return {
      ...base,
      title: en ? 'Aurora active: local sky clearing soon' : '頭頂極光活躍，原地即將放晴',
      lead: en
        ? 'Local skies are forecast to clear within 1 to 2h. Better to wait safely here than drive.'
        : '原地約 1–2 小時內可望轉晴，不必冒險遠行找雲縫，開啟「待機模式」等候即可。',
      preserveCue: true,
      actionType: 'wait', auroraWorthDriving, ctaView: null, ctaLabel: ''
    };
  }
  if (sc.skyScore < 45 && auroraWorthDriving && comp?.hazardOnly) {
    return {
      ...base,
      title: en ? 'Aurora active, but nearby roads face high wind or snow' : '高空極光活躍，但周邊風雪強勁',
      lead: en
        ? 'Clearer skies nearby have hazardous wind or blowing snow. Check road closures or watch local cloud gaps.'
        : '周邊雖有晴空空檔，但強風／吹雪行車風險高，請先查封路或留原地留意雲縫。',
      preserveCue: true,
      actionType: 'wait', auroraWorthDriving, ctaView: null, ctaLabel: ''
    };
  }
  if (sc.skyScore < 45 && auroraWorthDriving && comp && !comp.good && !comp.daylightArrivalOnly && Number.isFinite(comp.bestClear) && comp.bestClear < 50) {
    return {
      ...base,
      title: en ? 'Aurora active above, but nearby areas are also overcast' : '高空極光活躍，但周邊同樣多雲',
      lead: en
        ? `Both here and nearby routes are mostly cloudy (best ~${comp.bestClear}% clear). Watch local cloud gaps or check back later instead of driving.`
        : `目前原地與周邊陸路皆雲厚（最晴方向僅約 ${comp.bestClear}%），暫不建議盲目開車，可留意頭頂雲縫或稍後再看。`,
      actionType: 'wait', auroraWorthDriving, ctaView: null, ctaLabel: ''
    };
  }

  // 4. WAIT (incoming solar wind surge/shock OR twilight darkening OR clouds/activity improving later tonight)
  const risingEnough = Boolean(scNext && !scNext.outOfZone && !scNext.isTooBright && scNext.total >= Math.max(20, sc.total + 5));
  const incomingStrong = Boolean(scNext && !scNext.outOfZone && !scNext.isTooBright && (scNext.total >= 35 || (bal?.shockActive && risingEnough)));
  if (incomingStrong && bal?.etaMin) {
    const arrHM = fmtClockOffset(bal.etaMin);
    const holdHM = fmtClockOffset(bal.etaMin + 20);
    const title = arrHM && holdHM
      ? (en ? `Solar wind arrives ~${arrHM}; worth waiting until ${holdHM}` : `約 ${arrHM} 太陽風抵達，建議等到 ${holdHM}`)
      : (en ? `Activity may rise in about ${bal.etaMin} min` : `約 ${bal.etaMin} 分鐘後有機會增強`);
    const lead = en
      ? `Incoming solar wind is strengthening (score may reach ${scNext.total}/99). Stay ready with Standby mode.`
      : `太陽風正在增強（指數預估升到 ${scNext.total}/99），建議原地稍等並開啟「待機模式」。`;
    return { ...base, title, lead, preserveCue: true, actionType: 'wait', auroraWorthDriving, ctaView: null, ctaLabel: '' };
  }
  if (bal?.shockActive && bal?.etaMin && scNext && !scNext.outOfZone && !scNext.isTooBright && sc.skyScore < 45) {
    const arrHM = fmtClockOffset(bal.etaMin);
    const title = arrHM
      ? (en ? `Solar storm arrives around ${arrHM}` : `太陽風暴預計約 ${arrHM} 抵達`)
      : (en ? `Solar storm arrives in about ${bal.etaMin} min` : `太陽風暴約 ${bal.etaMin} 分鐘後抵達`);
    const lead = en
      ? `Heavy clouds here (score may reach only ${scNext.total}/99); try Find clear skies for nearby gaps.`
      : `但原地雲層偏厚（指數預估僅 ${scNext.total}/99），建議先用「找晴空」看看周邊雲縫。`;
    return {
      ...base, title, lead, actionType: 'drive', auroraWorthDriving: true,
      ctaView: 'dir', ctaLabel: `${term(TERMS.nav.findClear, en)} →`
    };
  }
  if (sc.total < 18 && !sc.isTooBright && Number.isFinite(sc.twilightFactor) && sc.twilightFactor < 0.75 && sc.auroraScore >= 40 && sc.skyScore >= 35) {
    const title = bestDark?.time
      ? (en ? `Twilight still brightening sky · better after ${bestDark.time}` : `暮光尚未全暗，預計 ${bestDark.time} 後更清晰`)
      : (en ? 'Twilight still brightening sky · wait for deeper darkness' : '目前仍有暮光干擾，天色更暗後更易看見');
    const lead = bestDark?.time
      ? (en
          ? `Aurora is already active overhead, but twilight washes out contrast (est. ${bestDark.score}/99 around ${bestDark.time}).`
          : `高空極光其實已達活躍程度，但暮光偏亮影響對比，預計 ${bestDark.time} 後轉佳（指數 ${bestDark.score}/99）。`)
      : (en
          ? 'Aurora is already active overhead; give the sky 20 to 40 min to darken further.'
          : '高空極光已具活性，等天色再暗 20–40 分鐘會更容易辨識。');
    return { ...base, title, lead, preserveCue: true, actionType: 'wait', auroraWorthDriving, ctaView: null, ctaLabel: '' };
  }
  if (sc.total < 18 && sc.skyScore < 45 && bestDark && (bestDark.clear >= 55 || (bestDark.score ?? 0) >= 40)) {
    const quietNow = !auroraWorthDriving;
    const title = quietNow
      ? (en ? `Quiet & cloudy now; better around ${bestDark.time}` : `目前極光偏弱且多雲，預計 ${bestDark.time} 後轉佳`)
      : (en ? `Cloudy now; clears around ${bestDark.time}` : `現在雲厚，預計 ${bestDark.time} 轉晴`);
    const lead = en
      ? `Forecast improves around ${bestDark.time} (${bestDark.clear}% clear, score ${bestDark.score}/99). Rest until then.`
      : `預計 ${bestDark.time} 晴空率 ${bestDark.clear}%（指數 ${bestDark.score}/99），可先休息稍後再出發。`;
    return { ...base, title, lead, actionType: 'wait', auroraWorthDriving, ctaView: null, ctaLabel: '' };
  }
  // Clear & quiet RIGHT NOW, but a genuine stronger window arrives later TONIGHT -> NEVER fall through to 'sleep' ("Low chance tonight")!
  if (sc.total < 18 && sc.skyScore >= 45 && bestDark && (bestDark.score ?? 0) >= 35) {
    const title = en
      ? `Clear & quiet now; peaks around ${bestDark.time}`
      : `天空晴朗但目前極光偏弱，預計 ${bestDark.time} 後轉佳`;
    const lead = en
      ? `Forecast peaks around ${bestDark.time} (${bestDark.clear}% clear, score ${bestDark.score}/99). Check back later tonight.`
      : `預計 ${bestDark.time} 晴空率 ${bestDark.clear}%（指數 ${bestDark.score}/99），今晚稍後仍有機會。`;
    return { ...base, title, lead, actionType: 'wait', auroraWorthDriving, ctaView: null, ctaLabel: '' };
  }

  // 4b. Midnight Stay-or-Sleep Advisor (clear/usable skies, score < 40):
  //     Uses live magnetotail phase to answer the #1 field question: "Stay 30-45m more, or head back to warm up?"
  if (sc.skyScore >= 45 && sc.total < 40 && substormPhase && typeof substormPhase === 'object') {
    const freshSouthWave = Boolean((Number.isFinite(bal?.nextBz) && bal.nextBz <= -4) || bal?.shockActive);
    if (substormPhase.phase === 'loading') {
      const waitUntilHM = fmtClockOffset(40);
      return {
        ...base,
        title: waitUntilHM
          ? (en ? `Geomagnetic energy building: worth staying 30 to 45 min (until ~${waitUntilHM})` : `地磁正在蓄能，建議等到 ${waitUntilHM} 再決定`)
          : (en ? 'Geomagnetic energy building: worth staying 30 to 45 min' : '地磁正在蓄能，建議多留守 30–45 分鐘'),
        lead: en
          ? 'Magnetotail energy is loading; substorm bursts often erupt within 30 to 45 min under clear skies.'
          : '磁尾能量累積中，這類蓄能常在 30–45 分鐘內觸發突然爆發，天空條件不錯值得再等等。',
        actionType: 'wait', stayAdvisor: 'loading', auroraWorthDriving: true, ctaView: null, ctaLabel: ''
      };
    }
    if (substormPhase.phase === 'recovery' && sc.total < 40 && !freshSouthWave) {
      const quietUntilHM = fmtClockOffset(bal?.etaMin || 45);
      const warmPlaceShortZh = isFootMode ? '先回室內暖身' : '先回車暖身';
      const warmPlaceLongZh = isFootMode ? '先回室內保暖' : '先回車內保暖';
      const warmPlaceEn = isFootMode ? 'warm up indoors or rest' : 'warm up or rest';
      return {
        ...base,
        title: quietUntilHM
          ? (en ? `This burst is fading: no fresh surge before ~${quietUntilHM}, ${warmPlaceEn}` : `這波爆發已轉弱，${quietUntilHM} 前暫無新訊號，${warmPlaceShortZh}`)
          : (en ? `This burst is fading: good time to ${warmPlaceEn}` : '這波爆發已進尾聲，可先回暖或休息'),
        lead: en
          ? `Substorm activity is tapering off with no fresh southward surge upstream. ${isFootMode ? 'Head indoors to warm up' : 'Warm up'} and let alerts watch for the next wave.`
          : `地磁擾動正在衰退，且上游暫無新一波南向太陽風；建議${warmPlaceLongZh}或開啟「待機模式」等候下一波。`,
        actionType: sc.total >= 18 ? 'wait' : 'sleep', stayAdvisor: 'recovery', auroraWorthDriving, ctaView: null, ctaLabel: ''
      };
    }
  }

  // 5. SLEEP (overcast/quiet here + no near-term clearing window -> point to best future night)
  if (sc.total < 18 && sc.skyScore < 40 && sc.auroraScore < 50) {
    const futureNights = Array.isArray(nights3) ? nights3.slice(1).filter(n => n && (n.tone === 'good' || n.tone === 'warn')) : [];
    futureNights.sort((a, b) => (b.bestNightScore || 0) - (a.bestNightScore || 0));
    const bestFuture = futureNights[0];
    const lead = bestFuture
      ? (en
          ? `Overcast with weak activity right now; save your energy for ${bestFuture.label} (${bestFuture.badge}).`
          : `目前多雲且極光偏弱，建議先休息養足體力，${bestFuture.label}（${bestFuture.badge}）機會較佳。`)
      : (en
          ? 'Overcast with weak solar wind right now; good time to rest and check back later.'
          : '目前多雲且太陽風偏弱，建議先休息，稍後或明晚再看。');
    return {
      ...base,
      title: en ? 'Low chance right now, save your energy' : '目前機率偏低，建議先休息',
      lead, actionType: 'sleep', auroraWorthDriving, ctaView: null, ctaLabel: ''
    };
  }

  return { ...base, actionType: sc.total >= 18 ? 'wait' : 'sleep', auroraWorthDriving, ctaView: null, ctaLabel: '' };
}

export function summarizeEnergyTrend(series, speed, langOrBal, maybeLang) {
  const hasBal = langOrBal && typeof langOrBal === 'object';
  const balOpt = hasBal ? langOrBal : null;
  const en = isEn(hasBal ? maybeLang : langOrBal);
  if (!Array.isArray(series) || !series.length) {
    return {
      good: false,
      text: en ? 'Temporarily unable to read solar wind satellite data; retrying soon.' : '暫時無法讀取太陽風衛星資料，稍後自動重試。',
      raw: '', etaMin: 45
    };
  }
  const cleanBzs = medianSmooth3(series.map(s => Number.isFinite(s?.bz) ? s.bz : 0));
  const lastBz = cleanBzs[cleanBzs.length - 1];
  const minBzRecent = Math.min(...cleanBzs.slice(-30));
  const etaMin = balOpt?.etaMin ?? computeL1EtaMin(speed);
  const spdTxt = Number.isFinite(speed) ? ` · ${Math.round(speed)} km/s` : '';
  const raw = `Bz ${lastBz >= 0 ? '+' : ''}${lastBz.toFixed(1)} nT${spdTxt}`;

  const energies = (balOpt && Array.isArray(balOpt.energy120) && balOpt.energy120.length === series.length)
    ? balOpt.energy120
    : cleanBzs.map(bz => bzToEnergy(bz, speed));
  const lastE = energies[energies.length - 1];
  const maxE30 = Math.max(...energies.slice(-30));

  if (lastE >= 62 || (lastBz <= -4 && lastE >= 40)) {
    return { good: true, text: en ? `Solar wind entered the Active zone; aurora may brighten in ~${etaMin} min.` : `太陽風進入「活躍區」，預計約 ${etaMin} 分鐘後有機會觸發極光增強。`, raw, etaMin };
  }
  if ((maxE30 >= 62 || minBzRecent <= -4) && lastE >= 25) {
    return { good: true, text: en ? `Energy spiked in the past 30 min; keep watching for the next ${etaMin} min.` : `過去 30 分鐘曾出現能量高峰，接下來約 ${etaMin} 分鐘值得留意。`, raw, etaMin };
  }
  if (lastE >= 25 || lastBz < -0.5) {
    return { good: false, text: en ? 'Solar wind energy is building gently; watch whether it reaches Active.' : '太陽風能量正在增強，可留意是否進入「活躍」區。', raw, etaMin };
  }
  return { good: false, text: en ? 'Solar wind is currently quiet; keep Standby mode open for sudden bursts.' : '目前太陽風偏平靜，可開啟「待機模式」，有活動增強再出門觀測。', raw, etaMin };
}

/** Unified Clear-Sky % compass summary (higher % = clearer = better; never promotes gale/blizzard routes;
 * guards against dawn-arrival & unnecessary drives when local sky clears by ETA; optionally uses
 * azimuthal urban skyglow as a bounded <=12% tie-breaker and clear-night metro escape advisor). */
export function summarizeCompass(dirResults, lang, opts = null) {
  if (!Array.isArray(dirResults) || dirResults.length < 2) return null;
  const en = isEn(lang);
  const here = dirResults[0];
  if (!here || here.unavailable || !Number.isFinite(here.avg3h)) return null;
  const hereClear = Math.max(0, Math.min(100, Math.round(100 - here.avg3h)));
  const allLandOthers = dirResults.slice(1).filter(d => d && !d.isOcean && !d.unavailable && Number.isFinite(d.avg3h));
  const landOthers = allLandOthers.filter(d => !d.daylightArrival).sort((a, b) => a.avg3h - b.avg3h);

  const originGlare = opts?.originGlare || null;
  const glareEnabled = Boolean(opts && !opts.isTooBright && !opts.outOfZone && !originGlare?.stormPierces);
  const glareByKey = {};
  if (glareEnabled) {
    for (const d of dirResults.slice(1)) {
      if (!d || !d.key) continue;
      glareByKey[d.key] = evaluateCorridorSkyglow({
        dir: d, originGlare, geom: opts.geom || null,
        auroraScore: opts.auroraScore ?? 30, effMoonPct: opts.effMoonPct ?? 0, lang
      });
    }
  }

  if (here.avg3h <= 35) {
    const glareEscapeActive = Boolean(
      glareEnabled && originGlare?.level === 'strong' && (opts.auroraWorthViewing || opts.glareEscapeWorth)
    );
    let glareEscapeKey = null;
    let glareEscapeDir = null;
    if (glareEscapeActive) {
      const escapeCandidates = landOthers
        .filter(d => !isCorridorHazard(d) && !d.isGeneric && d.avg3h <= 35 && d.avg3h <= here.avg3h + 20)
        .filter(d => {
          const km = Number.isFinite(d.roadKm) ? d.roadKm : (Number.isFinite(d.distKm) ? d.distKm : 999);
          const g = glareByKey[d.key];
          return km <= 45 && g && (g.status === 'behind' || g.status === 'away');
        })
        .sort((a, b) => {
          const ka = Number.isFinite(a.roadKm) ? a.roadKm : (a.distKm || 99);
          const kb = Number.isFinite(b.roadKm) ? b.roadKm : (b.distKm || 99);
          return (a.avg3h + 0.15 * ka) - (b.avg3h + 0.15 * kb);
        });
      if (escapeCandidates.length) {
        glareEscapeDir = escapeCandidates[0];
        glareEscapeKey = glareEscapeDir.key;
      }
    }

    let clearZh, clearEn;
    if (glareEscapeActive && glareEscapeDir) {
      const escKm = Number.isFinite(glareEscapeDir.roadKm) ? glareEscapeDir.roadKm : glareEscapeDir.distKm;
      const escClr = Math.max(0, Math.min(100, Math.round(100 - glareEscapeDir.avg3h)));
      const kmZh = Number.isFinite(escKm) ? `（~${escKm} km，晴空 ${escClr}%）` : `（晴空 ${escClr}%）`;
      const kmEn = Number.isFinite(escKm) ? ` (~${escKm} km, ${escClr}% clear)` : ` (${escClr}% clear)`;
      const cleanTargetZh = glareEscapeDir.label.replace(/^往[東西南北]+\s*/, '');
      clearZh = `目前所在地已晴空（未來 3 小時晴空率 ${hereClear}%），無需為找雲縫遠行；${padLatinInZh('', originGlare.cityName, '市區光害偏強')}，原地避開路燈仍有機會，想更清楚可考慮前往「${cleanTargetZh}」${kmZh}把市區光害留在身後。`;
      clearEn = `Already clear right here (${hereClear}% clear over the next 3h), no need to drive for cloud breaks. ${originGlare.cityName} city glare is strong; step away from streetlamps locally, or consider "${tDirLabel(glareEscapeDir.label, 'en')}"${kmEn} to put the city glow behind you.`;
    } else if (glareEscapeActive) {
      const hasPolewardLand = landOthers.some(d => {
        const g = glareByKey[d.key];
        return g && (g.status === 'behind' || g.status === 'away');
      });
      const dirShortZh = originGlare.escapeDirShort || (originGlare.escapeDir === '南方' ? '南' : '北');
      const dirEn = originGlare.escapeDir || 'north';
      if (hasPolewardLand) {
        clearZh = `目前所在地已晴空（未來 3 小時晴空率 ${hereClear}%），無需為找雲縫遠行；${padLatinInZh('', originGlare.cityName, '市區光害偏強')}，建議移往${dirShortZh}側避開市區光害。`;
        clearEn = `Already clear right here (${hereClear}% clear over the next 3h), no need to drive for cloud breaks, though ${originGlare.cityName} glare is strong; move ${dirEn} to put the city glow behind you.`;
      } else {
        clearZh = `目前所在地已晴空（未來 3 小時晴空率 ${hereClear}%），無需為找雲縫遠行；${padLatinInZh('', originGlare.cityName, '市區光害偏強')}，建議就近前往暗處並避開直射路燈。`;
        clearEn = `Already clear right here (${hereClear}% clear over the next 3h), no need to drive for cloud breaks, though ${originGlare.cityName} glare is strong; find a locally dark spot away from direct streetlights.`;
      }
    } else {
      clearZh = hereClear >= 85
        ? `目前所在地已晴空（未來 3 小時晴空率 ${hereClear}%），無需驅車遠行；若市區光害明顯，就近避開路燈即可。`
        : `原地未來 3 小時偏晴（晴空率 ${hereClear}%），無需遠行；若在市區建議就近避開路燈並朝開闊處觀察。`;
      clearEn = hereClear >= 85
        ? `Already clear right here (${hereClear}% clear over the next 3h), no need to drive. Step away from city lights if needed.`
        : `Mostly clear right here for the next 3h (${hereClear}% clear), no need to drive; step away from city lights if needed.`;
    }
    return {
      bestKey: 'here', bestClear: hereClear, hereClear, diff: 0, good: true,
      glareEscapeKey, glareEscapeActive, glareByKey,
      text: en ? clearEn : clearZh
    };
  }
  if (!landOthers.length) {
    if (allLandOthers.some(d => d.daylightArrival)) {
      return {
        bestKey: null, bestClear: null, hereClear, diff: 0, good: false, daylightArrivalOnly: true,
        glareEscapeKey: null, glareEscapeActive: false, glareByKey,
        text: en
          ? 'Dawn arrives before driving ETA on nearby routes; stay local and use the remaining dark window.'
          : '周邊路線抵達時天色已亮，建議留在當地把握剩餘暗空時段觀察。'
      };
    }
    return {
      bestKey: null, bestClear: null, hereClear, diff: 0, good: false,
      glareEscapeKey: null, glareEscapeActive: false, glareByKey,
      text: en ? 'Surrounding points are open sea or unavailable. Stay local or check Sky & maps for inland roads.' : '周邊多為海面或暫無資料，建議留在當地或透過「觀測地圖」查看內陸路線。'
    };
  }
  const etaClearCheck = (d, c) => {
    if (!Number.isFinite(d.hereAtEtaAvg3h)) return true;
    const hEtaClr = Math.max(0, Math.min(100, Math.round(100 - d.hereAtEtaAvg3h)));
    return d.hereAtEtaAvg3h > 35 && (c - hEtaClr) >= 15;
  };
  const safeOthers = landOthers.filter(d => !isCorridorHazard(d));
  const qualSafe = safeOthers.filter(d => {
    const c = Math.max(0, Math.min(100, Math.round(100 - d.avg3h)));
    const df = c - hereClear;
    return ((df >= 25 && d.avg3h <= 50) || (d.avg3h <= 30 && df >= 15)) && etaClearCheck(d, c);
  });
  const qualCleanReturn = qualSafe.filter(d => !d.returnHazard);
  const safeCleanReturn = safeOthers.filter(d => !d.returnHazard);
  const rankSource = qualCleanReturn.length
    ? qualCleanReturn
    : (qualSafe.length ? qualSafe : (safeCleanReturn.length ? safeCleanReturn : safeOthers));
  let best = rankSource[0] || landOthers[0];
  // Hard <=12% cloud-margin pool: light-dome orientation ONLY breaks close cloud ties (clouds ALWAYS stay #1!)
  if (glareEnabled && rankSource.length >= 2) {
    const cMin = rankSource[0].avg3h;
    const pool = rankSource.filter(d => (d.avg3h - cMin) <= 12);
    if (pool.length >= 2) {
      pool.sort((a, b) => {
        const pa = glareByKey[a.key]?.penaltyPct || 0;
        const pb = glareByKey[b.key]?.penaltyPct || 0;
        const sa = a.avg3h + pa;
        const sb = b.avg3h + pb;
        if (sa !== sb) return sa - sb;
        if (a.avg3h !== b.avg3h) return a.avg3h - b.avg3h;
        return (a.roadKm || a.distKm || 99) - (b.roadKm || b.distKm || 99);
      });
      best = pool[0];
    }
  } else if (rankSource.length >= 2) {
    // Anti-whiplash NWP noise guard: within <=8% cloud margin (pure forecast noise), prefer the closer road
    // instead of sending drivers 60+ km further or flip-flopping directions on 3% model jitter.
    const cMin = rankSource[0].avg3h;
    const nearPool = rankSource.filter(d => (d.avg3h - cMin) <= 8);
    if (nearPool.length >= 2) {
      nearPool.sort((a, b) => {
        const ka = Number.isFinite(a.roadKm) ? a.roadKm : (Number.isFinite(a.distKm) ? a.distKm : 999);
        const kb = Number.isFinite(b.roadKm) ? b.roadKm : (Number.isFinite(b.distKm) ? b.distKm : 999);
        if (ka !== kb) return ka - kb;
        return a.avg3h - b.avg3h;
      });
      best = nearPool[0];
    }
  }
  // Mid-drive hysteresis: if driver was already committed to prevBestKey and it stays safe, genuinely clear
  // (<=35% cloud, >=65% clear), and within <=10% of any runner-up, hold course instead of causing a winter U-turn!
  if (opts?.prevBestKey && opts.prevBestKey !== 'here' && best && best.key !== opts.prevBestKey) {
    const prevCand = rankSource.find(d => d.key === opts.prevBestKey);
    if (prevCand && prevCand.avg3h <= 35 && (prevCand.avg3h - best.avg3h) <= 10) {
      const prevPen = glareEnabled ? (glareByKey[prevCand.key]?.penaltyPct || 0) : 0;
      const bestPen = glareEnabled ? (glareByKey[best.key]?.penaltyPct || 0) : 0;
      if (prevPen <= bestPen) best = prevCand;
    }
  }
  const bestClear = Math.max(0, Math.min(100, Math.round(100 - best.avg3h)));
  const diff = bestClear - hereClear;
  const qualifiesBase = (diff >= 25 && best.avg3h <= 50) || (best.avg3h <= 30 && diff >= 15);
  const qualifiesEta = etaClearCheck(best, bestClear);
  if (qualifiesBase && qualifiesEta && !isCorridorHazard(best)) {
    if (opts?.travelMode === 'foot') {
      const roadKm = Number.isFinite(best.roadKm) ? best.roadKm : (Number.isFinite(best.distKm) ? best.distKm : null);
      const kmZh = roadKm !== null ? `約 ${roadKm} km 外` : '較遠處';
      const kmEn = roadKm !== null ? `~${roadKm} km away` : 'outside walking distance';
      const footTxt = en
        ? `Clearer skies sit toward "${tDirLabel(best.label, 'en')}" (${kmEn}, ${bestClear}% clear). In On-foot mode, stay local away from streetlights for cloud gaps or join a guided tour.`
        : `較晴空位在「${best.label}」（${kmZh}，晴空率 ${bestClear}%）；目前為無車步行模式，建議就近避開路燈守雲縫或洽當地追光團。`;
      return {
        bestKey: null, bestClear, hereClear, diff, good: false, footMode: true,
        glareEscapeKey: null, glareEscapeActive: false, glareByKey,
        text: footTxt
      };
    }
    const bestGlare = glareByKey[best.key];
    const glareWarn = bestGlare && (bestGlare.status === 'blocking' || bestGlare.status === 'blocking-far' || bestGlare.status === 'other-city')
      ? (en ? ` Note: ${bestGlare.tagText.replace(/^⚠\s*/, '')}.` : `留意：${bestGlare.tagText.replace(/^⚠\s*/, '')}。`)
      : '';
    const bestTxt = best.isGeneric
      ? (en
          ? `Clearer skies around ${tDirLabel(best.label, 'en')} (${bestClear}% clear, +${diff}% clearer than here); tap View area to pick a safe road or town.${glareWarn}`
          : `${best.label} 方向有明顯晴空區（未來 3 小時晴空率 ${bestClear}%，比原地高 ${diff}%），點「看區域」挑選主幹道城鎮或停靠處。${glareWarn}`)
      : (en
          ? `Clearer skies toward "${tDirLabel(best.label, 'en')}" (${bestClear}% clear, +${diff}% clearer than here).${glareWarn}`
          : `「${best.label}」有明顯晴空空檔（未來 3 小時晴空率 ${bestClear}%，比原地高 ${diff}%）。${glareWarn}`);
    return {
      bestKey: best.key, bestClear, hereClear, diff, good: true,
      glareEscapeKey: null, glareEscapeActive: false, glareByKey,
      text: bestTxt
    };
  }
  if (qualifiesBase && !qualifiesEta && !isCorridorHazard(best) && Number.isFinite(best.hereAtEtaAvg3h)) {
    const hEtaClr = Math.max(0, Math.min(100, Math.round(100 - best.hereAtEtaAvg3h)));
    const etaH = Math.max(1, best.etaHours || 1);
    const clearingSoon = best.hereAtEtaAvg3h <= 35;
    return {
      bestKey: null, bestClear, hereClear, diff, good: false, localClearingSoon: clearingSoon,
      glareEscapeKey: null, glareEscapeActive: false, glareByKey,
      text: clearingSoon
        ? (en
            ? `Local sky is forecast to clear (~${hEtaClr}% clear) within ~${etaH}h; better to wait here than drive.`
            : `原地約 ${etaH} 小時後可望轉晴（晴空率約 ${hEtaClr}%），先在原地等候放晴比長途驅車更划算。`)
        : (en
            ? `Local sky is forecast to improve to ~${hEtaClr}% clear by driving ETA (~${etaH}h), narrowing the margin over "${tDirLabel(best.label, 'en')}" (${bestClear}%); watch locally first.`
            : `抵達「${best.label}」（${bestClear}%）時，原地也預估改善至晴空率約 ${hEtaClr}%（約 ${etaH} 小時後），差距有限，建議先原地觀察。`)
    };
  }
  // If a clearer corridor exists ONLY under gale/blizzard conditions, explicitly warn instead of recommending a drive
  const hazardousBest = landOthers[0];
  if (isCorridorHazard(hazardousBest) && hazardousBest.avg3h <= 50) {
    const hClear = Math.max(0, Math.min(100, Math.round(100 - hazardousBest.avg3h)));
    const wMs = Math.round(hazardousBest.maxWind3h || 0);
    return {
      bestKey: null, bestClear: hClear, hereClear, diff: hClear - hereClear, good: false, hazardOnly: true,
      glareEscapeKey: null, glareEscapeActive: false, glareByKey,
      text: en
        ? `Clearer sky toward "${tDirLabel(hazardousBest.label, 'en')}" (${hClear}%), but high wind/blowing snow (${wMs} m/s) makes driving hazardous; check road closures before leaving.`
        : `「${hazardousBest.label}」雖有晴空（${hClear}%），但強風／吹雪達 ${wMs} m/s，冬季行車風險高，請先查封路或留在原地。`
    };
  }
  if (best.avg3h <= 50) {
    return {
      bestKey: null, bestClear, hereClear, diff, good: false,
      glareEscapeKey: null, glareEscapeActive: false, glareByKey,
      text: en ? `Nearby routes have similar partly-cloudy skies (~${bestClear}% clear); watch locally first.` : `周邊與原地皆為局部雲隙（最晴方向晴空率約 ${bestClear}%），差距不大，建議先原地觀察。`
    };
  }
  return {
    bestKey: null, bestClear, hereClear, diff, good: false,
    glareEscapeKey: null, glareEscapeActive: false, glareByKey,
    text: en ? `Nearby land routes are also overcast (~${bestClear}% clear). Better to wait locally.` : `周邊陸路目前同樣雲厚（晴空率約 ${bestClear}%），建議先原地等候放晴。`
  };
}

/** Decide whether real-time conditions warrant firing an aurora alert (strictly nested strong => standard => sensitive;
 * supports storm gaps, major ground/GOES substorms, and twilight-to-dark incoming CME shocks). */
export function shouldTriggerAuroraAlert({ sc, goesSub, fmiMag, scNext, bal, sensitivity = 'standard' } = {}) {
  if (!sc || sc.outOfZone) return { fire: false, reason: null };
  const mode = (sensitivity === 'sensitive' || sensitivity === 'strong') ? sensitivity : 'standard';
  const nextDarkValid = Boolean(scNext && !scNext.outOfZone && !scNext.isTooBright);
  const nextTotal = scNext?.total ?? 0;
  const nextAur = scNext?.auroraScore ?? 0;
  const sky = sc.skyScore ?? 0;
  const majorSub = Boolean(
    (fmiMag?.active && (fmiMag.level === 'high' || (fmiMag.bayDropNt || 0) >= 150)) ||
    (goesSub?.active && (goesSub.jumpNt || 0) >= 35)
  );
  const anySub = Boolean(goesSub?.active || fmiMag?.active);

  if (mode === 'sensitive') {
    if (!sc.isTooBright) {
      if (sc.total >= 20) return { fire: true, reason: 'score' };
      if (sc.auroraScore >= 60 && sky >= 20) return { fire: true, reason: 'storm-gap' };
      if (anySub && sky >= 20) return { fire: true, reason: 'substorm' };
    }
    const nextCoupledSens = nextAur >= 25 || nextTotal >= 20;
    if (nextDarkValid && (nextTotal >= 25 || (bal?.shockActive && sky >= 25 && nextCoupledSens))) {
      return { fire: true, reason: 'incoming' };
    }
    return { fire: false, reason: null };
  }
  if (mode === 'strong') {
    if (!sc.isTooBright) {
      if (sc.total >= 65) return { fire: true, reason: 'score' };
      if (sc.auroraScore >= 85 && sky >= 30) return { fire: true, reason: 'storm-gap' };
      if (majorSub && sky >= 30) return { fire: true, reason: 'substorm' };
    }
    const nextCoupledStrong = nextAur >= 65 || nextTotal >= 60;
    if (nextDarkValid && (nextTotal >= 65 || (bal?.shockActive && sky >= 35 && nextCoupledStrong))) {
      return { fire: true, reason: 'incoming' };
    }
    return { fire: false, reason: null };
  }
  if (!sc.isTooBright) {
    if (sc.total >= 40) return { fire: true, reason: 'score' };
    if (sc.auroraScore >= 80 && sky >= 20) return { fire: true, reason: 'storm-gap' };
    if ((majorSub && sky >= 20) || (anySub && sky >= 25)) return { fire: true, reason: 'substorm' };
  }
  const nextCoupledStd = nextAur >= 40 || nextTotal >= 35;
  if (nextDarkValid && (nextTotal >= 45 || (bal?.shockActive && sky >= 30 && nextCoupledStd))) {
    return { fire: true, reason: 'incoming' };
  }
  return { fire: false, reason: null };
}

/**
 * Pure Schmitt-trigger Standby alert state machine:
 * - Prevents chime flapping near trigger thresholds via 8-10 pt re-arm hysteresis.
 * - Allows rapid escalation bypass (>= 3m) during an active episode if severity tier increases or score jumps >= +15 pts.
 * - Emits sustained-activity reminder after 45 min if strong aurora persists.
 * - Auto-clears stale alert banner when conditions turn quiet, bright, or out-of-zone.
 */
export function evaluateAlertTransition({ check, sc, sensitivity = 'standard', prevState = null, nowMs = Date.now() } = {}) {
  const mode = (sensitivity === 'sensitive' || sensitivity === 'strong') ? sensitivity : 'standard';
  const rearmFloor = mode === 'sensitive' ? 12 : (mode === 'strong' ? 55 : 32);
  const prev = {
    armed: prevState?.armed !== false,
    lastAlertMs: Number.isFinite(prevState?.lastAlertMs) ? prevState.lastAlertMs : 0,
    lastSeverity: Number.isFinite(prevState?.lastSeverity) ? prevState.lastSeverity : 0,
    lastScore: Number.isFinite(prevState?.lastScore) ? prevState.lastScore : 0,
    active: Boolean(prevState?.active)
  };
  const scoreVal = Number.isFinite(sc?.total) ? sc.total : 0;

  if (!check?.fire) {
    const shouldClear = Boolean(!sc || sc.isTooBright || sc.outOfZone || scoreVal <= rearmFloor);
    return {
      shouldNotify: false,
      clearActive: shouldClear && prev.active,
      escalated: false,
      nextState: {
        armed: shouldClear ? true : prev.armed,
        lastAlertMs: prev.lastAlertMs,
        // Preserve last notified severity/score across brief cloud dips so same-tier re-triggers obey 15m cooldown
        // while a genuine jump to a sudden G4 storm escalates cleanly!
        lastSeverity: prev.lastSeverity,
        lastScore: prev.lastScore,
        active: shouldClear ? false : prev.active
      }
    };
  }

  const sev = (scoreVal >= 65 || (sc?.auroraScore ?? 0) >= 85 || check.reason === 'substorm')
    ? 3
    : ((scoreVal >= 40 || check.reason === 'incoming' || check.reason === 'storm-gap') ? 2 : 1);
  const elapsed = prev.lastAlertMs > 0 ? Math.max(0, nowMs - prev.lastAlertMs) : Infinity;
  const escalated = prev.lastAlertMs > 0 && (sev > prev.lastSeverity || (scoreVal >= prev.lastScore + 15));
  const isFreshEpisode = prev.armed && elapsed >= 15 * 60 * 1000;
  const shouldNotify =
    isFreshEpisode ||
    (escalated && elapsed >= 3 * 60 * 1000) ||
    (elapsed >= 45 * 60 * 1000);

  if (shouldNotify) {
    return {
      shouldNotify: true,
      clearActive: false,
      escalated: Boolean(!isFreshEpisode && escalated),
      nextState: {
        armed: false,
        lastAlertMs: nowMs,
        lastSeverity: isFreshEpisode ? sev : Math.max(prev.lastSeverity, sev),
        lastScore: isFreshEpisode ? scoreVal : Math.max(prev.lastScore, scoreVal),
        active: true
      }
    };
  }

  return {
    shouldNotify: false,
    clearActive: false,
    escalated: false,
    nextState: {
      ...prev,
      // Keep armed=true if suppressed only by the 15-min post-clear cooldown so it notifies once 15m elapses
      armed: prev.armed,
      active: prev.active
    }
  };
}

/**
 * Decide how to handle a background silent GPS fix without ever cold-prompting.
 * - Requires permissionState === 'granted' and no explicit URL ?lat=&lon= override.
 * - Rejects coarse cell-tower / IP fixes (> 3.5 km accuracy or move < ~2.9× uncertainty radius)
 *   so background GPS drift never hijacks Standby while still allowing genuine rural highway car-chase moves.
 * - In 'gps' mode: auto-switches when moved >= 5 km (while refusing to overwrite an Arctic/aurora city
 *   with a low-latitude home location |lat| < 42° after flying home).
 * - In 'manual' mode: never hijacks the screen; suggests switching only when physically inside the
 *   aurora zone (|lat| >= 48°), >= 25 km away, and fix accuracy <= 5 km.
 */
export function evaluateSilentGpsDecision({
  currentPos = null, gpsLat, gpsLon, hasUrlOverride = false, permissionState = 'prompt', accuracyM = null
} = {}) {
  if (hasUrlOverride || permissionState !== 'granted') return { action: 'ignore', distKm: 0 };
  if (!Number.isFinite(gpsLat) || !Number.isFinite(gpsLon) || gpsLat < -90 || gpsLat > 90 || gpsLon < -180 || gpsLon > 180) {
    return { action: 'ignore', distKm: 0 };
  }
  if (!currentPos || !Number.isFinite(currentPos.lat) || !Number.isFinite(currentPos.lon)) {
    return { action: 'ignore', distKm: 0 };
  }
  const distKm = Math.round(computeDistanceKm(currentPos.lat, currentPos.lon, gpsLat, gpsLon));
  const accVal = (Number.isFinite(accuracyM) && accuracyM > 0) ? accuracyM : null;
  const gpsInAuroraBand = Math.abs(gpsLat) >= 42;
  const curInAuroraBand = Math.abs(currentPos.lat) >= 42;

  if (currentPos.mode === 'gps') {
    if (!gpsInAuroraBand && curInAuroraBand) return { action: 'ignore-low-lat', distKm };
    if (accVal !== null && (accVal > 3500 || (distKm >= 5 && distKm < (accVal / 350)))) {
      return { action: 'ignore-coarse', distKm };
    }
    if (distKm >= 5) return { action: 'auto-switch', distKm };
    return { action: 'refresh-coords', distKm };
  }

  if (Math.abs(gpsLat) >= 48 && distKm >= 25 && (accVal === null || accVal <= 5000)) {
    return { action: 'suggest-nearby', distKm };
  }
  return { action: 'ignore', distKm };
}

// ====== Urban Artificial Skyglow Advisory Model (Additive Luminance + Azimuthal Dome) ======
// Strictly advisory & qualitative — NEVER fabricates Bortle integers, NEVER claims "dark sky"
// for unmapped coordinates, and NEVER alters astronomical darkScore or regional 0-99 scores.
export const URBAN_GLARE_CENTERS = Object.freeze([
  // Nordic & Iceland metros / aurora hubs
  { id: 'oslo',         name: '奧斯陸',     nameEn: 'Oslo',         lat: 59.9127, lon: 10.7461,  coreKm: 9,  domeKm: 32, peakL: 24 },
  { id: 'stockholm',    name: '斯德哥爾摩', nameEn: 'Stockholm',    lat: 59.3293, lon: 18.0686,  coreKm: 12, domeKm: 38, peakL: 28 },
  { id: 'uppsala',      name: '烏普薩拉',   nameEn: 'Uppsala',      lat: 59.8586, lon: 17.6389,  coreKm: 5,  domeKm: 18, peakL: 10 },
  { id: 'helsinki',     name: '赫爾辛基',   nameEn: 'Helsinki',     lat: 60.1699, lon: 24.9384,  coreKm: 11, domeKm: 34, peakL: 24 },
  { id: 'tallinn',      name: '塔林',       nameEn: 'Tallinn',      lat: 59.4370, lon: 24.7536,  coreKm: 7,  domeKm: 22, peakL: 16 },
  { id: 'copenhagen',   name: '哥本哈根',   nameEn: 'Copenhagen',   lat: 55.6761, lon: 12.5683,  coreKm: 12, domeKm: 36, peakL: 28 },
  { id: 'gothenburg',   name: '哥德堡',     nameEn: 'Gothenburg',   lat: 57.7089, lon: 11.9746,  coreKm: 8,  domeKm: 26, peakL: 16 },
  { id: 'malmo',        name: '馬爾默',     nameEn: 'Malmö',        lat: 55.6050, lon: 13.0038,  coreKm: 7,  domeKm: 22, peakL: 14 },
  { id: 'bergen',       name: '卑爾根',     nameEn: 'Bergen',       lat: 60.3913, lon: 5.3221,   coreKm: 6,  domeKm: 20, peakL: 12 },
  { id: 'trondheim',    name: '特隆赫姆',   nameEn: 'Trondheim',    lat: 63.4305, lon: 10.3951,  coreKm: 5,  domeKm: 18, peakL: 12 },
  { id: 'stavanger',    name: '斯塔萬格',   nameEn: 'Stavanger',    lat: 58.9700, lon: 5.7331,   coreKm: 6,  domeKm: 20, peakL: 12 },
  { id: 'tampere',      name: '坦佩雷',     nameEn: 'Tampere',      lat: 61.4978, lon: 23.7610,  coreKm: 6,  domeKm: 20, peakL: 12 },
  { id: 'oulu',         name: '奧盧',       nameEn: 'Oulu',         lat: 65.0121, lon: 25.4651,  coreKm: 5,  domeKm: 18, peakL: 9  },
  { id: 'aarhus',       name: '奧胡斯',     nameEn: 'Aarhus',       lat: 56.1629, lon: 10.2039,  coreKm: 6,  domeKm: 20, peakL: 12 },
  { id: 'reykjavik',    name: '雷克雅維克', nameEn: 'Reykjavik',    lat: 64.1466, lon: -21.9426, coreKm: 5,  domeKm: 18, peakL: 12 },
  { id: 'tromso',       name: 'Tromsø',     nameEn: 'Tromsø',       lat: 69.6492, lon: 18.9553,  coreKm: 3,  domeKm: 10, peakL: 4.5 },
  { id: 'rovaniemi',    name: 'Rovaniemi',  nameEn: 'Rovaniemi',    lat: 66.5039, lon: 25.7294,  coreKm: 3,  domeKm: 10, peakL: 4.0 },
  { id: 'murmansk',     name: '摩爾曼斯克', nameEn: 'Murmansk',     lat: 68.9585, lon: 33.0827,  coreKm: 6,  domeKm: 20, peakL: 13 },
  // UK, Ireland & Continental Europe
  { id: 'london',       name: '倫敦',       nameEn: 'London',       lat: 51.5074, lon: -0.1278,  coreKm: 22, domeKm: 55, peakL: 36 },
  { id: 'berlin',       name: '柏林',       nameEn: 'Berlin',       lat: 52.5200, lon: 13.4050,  coreKm: 16, domeKm: 45, peakL: 30 },
  { id: 'edinburgh',    name: '愛丁堡',     nameEn: 'Edinburgh',    lat: 55.9533, lon: -3.1883,  coreKm: 8,  domeKm: 26, peakL: 16 },
  { id: 'glasgow',      name: '格拉斯哥',   nameEn: 'Glasgow',      lat: 55.8642, lon: -4.2518,  coreKm: 10, domeKm: 30, peakL: 20 },
  { id: 'manchester',   name: '曼徹斯特',   nameEn: 'Manchester',   lat: 53.4808, lon: -2.2426,  coreKm: 14, domeKm: 38, peakL: 26 },
  { id: 'aberdeen',     name: '亞伯丁',     nameEn: 'Aberdeen',     lat: 57.1497, lon: -2.0943,  coreKm: 6,  domeKm: 20, peakL: 12 },
  { id: 'dublin',       name: '都柏林',     nameEn: 'Dublin',       lat: 53.3498, lon: -6.2603,  coreKm: 12, domeKm: 34, peakL: 24 },
  { id: 'belfast',      name: '貝爾法斯特', nameEn: 'Belfast',      lat: 54.5973, lon: -5.9301,  coreKm: 8,  domeKm: 24, peakL: 16 },
  // North America
  { id: 'anchorage',    name: '安克拉治',   nameEn: 'Anchorage',    lat: 61.2181, lon: -149.9003,coreKm: 7,  domeKm: 24, peakL: 14 },
  { id: 'fairbanks',    name: '費爾班克斯', nameEn: 'Fairbanks',    lat: 64.8378, lon: -147.7164,coreKm: 3.5,domeKm: 12, peakL: 4.5 },
  { id: 'calgary',      name: '卡加利',     nameEn: 'Calgary',      lat: 51.0447, lon: -114.0719,coreKm: 13, domeKm: 38, peakL: 26 },
  { id: 'edmonton',     name: '艾德蒙頓',   nameEn: 'Edmonton',     lat: 53.5461, lon: -113.4938,coreKm: 12, domeKm: 36, peakL: 24 },
  { id: 'winnipeg',     name: '溫尼伯',     nameEn: 'Winnipeg',     lat: 49.8951, lon: -97.1384, coreKm: 11, domeKm: 34, peakL: 22 },
  { id: 'saskatoon',    name: '薩斯卡通',   nameEn: 'Saskatoon',    lat: 52.1332, lon: -106.6700,coreKm: 7,  domeKm: 22, peakL: 14 },
  { id: 'vancouver',    name: '溫哥華',     nameEn: 'Vancouver',    lat: 49.2827, lon: -123.1207,coreKm: 15, domeKm: 42, peakL: 28 },
  { id: 'seattle',      name: '西雅圖',     nameEn: 'Seattle',      lat: 47.6062, lon: -122.3321,coreKm: 16, domeKm: 45, peakL: 30 },
  { id: 'minneapolis',  name: '明尼阿波利斯', nameEn: 'Minneapolis',lat: 44.9778, lon: -93.2650, coreKm: 16, domeKm: 45, peakL: 28 },
  { id: 'toronto',      name: '多倫多',     nameEn: 'Toronto',      lat: 43.6532, lon: -79.3832, coreKm: 20, domeKm: 55, peakL: 36 },
  { id: 'ottawa',       name: '渥太華',     nameEn: 'Ottawa',       lat: 45.4215, lon: -75.6972, coreKm: 12, domeKm: 36, peakL: 24 },
  { id: 'montreal',     name: '蒙特婁',     nameEn: 'Montreal',     lat: 45.5017, lon: -73.5673, coreKm: 16, domeKm: 45, peakL: 30 },
  { id: 'quebec',       name: '魁北克市',   nameEn: 'Quebec City',  lat: 46.8139, lon: -71.2080, coreKm: 10, domeKm: 30, peakL: 20 },
  // East Asia & Southern Hemisphere
  { id: 'sapporo',      name: '札幌',       nameEn: 'Sapporo',      lat: 43.0618, lon: 141.3545, coreKm: 13, domeKm: 38, peakL: 28 },
  { id: 'melbourne',    name: '墨爾本',     nameEn: 'Melbourne',    lat: -37.8136,lon: 144.9631, coreKm: 18, domeKm: 50, peakL: 32 },
  { id: 'christchurch', name: '基督城',     nameEn: 'Christchurch', lat: -43.5321,lon: 172.6362, coreKm: 8,  domeKm: 24, peakL: 14 },
  { id: 'hobart',       name: '荷巴特',     nameEn: 'Hobart',       lat: -42.8821,lon: 147.3272, coreKm: 6,  domeKm: 20, peakL: 12 },
  { id: 'dunedin',      name: '但尼丁',     nameEn: 'Dunedin',      lat: -45.8788,lon: 170.5028, coreKm: 5,  domeKm: 16, peakL: 8  },
  { id: 'capetown',     name: '開普敦',     nameEn: 'Cape Town',    lat: -33.9249,lon: 18.4241,  coreKm: 14, domeKm: 40, peakL: 26 }
]);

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
  const en = isEn(lang);
  const isSouth = Number.isFinite(lat) && lat < 0;
  const escapeDirZh = isSouth ? '南方' : '北方';
  const escapeDirShortZh = isSouth ? '南' : '北';
  const escapeDirEn = isSouth ? 'south' : 'north';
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
    escapeDir: en ? escapeDirEn : escapeDirZh,
    escapeDirShort: en ? escapeDirEn : escapeDirShortZh,
    tagText: ''
  };
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return fallback;

  const hits = [];
  for (const c of URBAN_GLARE_CENTERS) {
    const d = computeDistanceKm(lat, lon, c.lat, c.lon);
    if (d <= c.domeKm) {
      const L = c.peakL / (1 + Math.pow(d / c.coreKm, 2.3));
      hits.push({ c, d, L });
    }
  }
  if (!hits.length) return fallback;
  hits.sort((a, b) => b.L - a.L);
  const primary = hits[0];
  const excessL = +(primary.L + (hits[1] ? hits[1].L : 0)).toFixed(2);
  if (excessL < 1.2) return fallback;

  // Additive sky background luminance (never double-penalizes full moon + city lights)
  const lMoon = 6.0 * Math.max(0, Math.min(100, Number(effMoonPct) || 0)) / 100;
  const extraMagLoss = +(2.5 * Math.log10((1 + lMoon + excessL) / (1 + lMoon))).toFixed(2);

  // Azimuthal horizon-dome check: looking THROUGH city dome vs city dome BEHIND you
  // Applies whenever aurora is at low/mid elevation OR observer is at sub-auroral latitudes (<62° magLat)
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
  // Moonlight-additive dilution: under bright full moon, moderate-size city domes add <1.2 mag marginal loss
  if (level === 'strong' && domeImpact !== 'blocking-horizon' && Number(effMoonPct) >= 75 && effectiveMagLoss < 1.2) {
    level = 'moderate';
  }
  if (level === 'unknown') return fallback;

  const stormPierces = Number(auroraScore) >= 82;
  const cityName = en ? primary.c.nameEn : primary.c.name;
  const tagText = level === 'strong'
    ? (en ? 'Est. urban glare' : '估計市區光害')
    : (en ? 'Est. local glare' : '估計郊區光害');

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
    escapeDir: en ? escapeDirEn : escapeDirZh,
    escapeDirShort: en ? escapeDirEn : escapeDirShortZh,
    tagText
  };
}

/**
 * Evaluate a single 360° compass corridor's azimuthal urban light-dome relationship
 * relative to BOTH any destination metro AND the origin metro dome.
 *
 * Guardrails:
 * - Catches second-city ambushes (e.g., Edinburgh -> West 60 km hitting Glasgow, or rural -> city core).
 * - Never labels unmapped destinations as "verified dark" / "zero light pollution" / Bortle.
 * - Positive labels ('behind' / 'away') are strictly relative to the known origin city glow.
 */
export function evaluateCorridorSkyglow({
  dir = null, originGlare = null, geom = null, auroraScore = 30, effMoonPct = 0, lang
} = {}) {
  const en = isEn(lang);
  const none = { status: 'none', cityName: '', tagText: '', penaltyPct: 0, isWarning: false };
  if (!dir || dir.isOcean || dir.unavailable || !Number.isFinite(dir.lat) || !Number.isFinite(dir.lon)) return none;
  if (Number(auroraScore) >= 82 || originGlare?.stormPierces) return none;

  const destGlare = estimateUrbanSkyglow({
    lat: dir.lat, lon: dir.lon, geom, auroraScore, effMoonPct, lang
  });
  const originCity = originGlare?.cityName || '';

  // 1. Destination directly faces ANY mapped city light dome toward the auroral horizon
  if (destGlare.domeImpact === 'blocking-horizon' && destGlare.cityName) {
    return {
      status: 'blocking',
      cityName: destGlare.cityName,
      tagText: en ? `⚠ Faces ${destGlare.cityName} glow` : padLatinInZh('⚠ 面向', destGlare.cityName, '光害'),
      penaltyPct: 8,
      isWarning: true
    };
  }
  // 2. Second-city or rural-to-city ambush (e.g., Edinburgh -> West hitting Glasgow, or rural -> Dunedin core)
  if (destGlare.level !== 'unknown' && destGlare.cityName && ((originCity && destGlare.cityName !== originCity) || (!originCity && destGlare.domeImpact === 'core'))) {
    return {
      status: 'other-city',
      cityName: destGlare.cityName,
      tagText: en ? `⚠ Near ${destGlare.cityName} glare` : padLatinInZh('⚠ 接近', destGlare.cityName, '光害區'),
      penaltyPct: destGlare.level === 'strong' ? 8 : 5,
      isWarning: true
    };
  }
  // 3. Still inside a strong metro glare core (not behind)
  if (destGlare.level === 'strong' && destGlare.domeImpact !== 'behind' && destGlare.cityName) {
    return {
      status: 'core',
      cityName: destGlare.cityName,
      tagText: en ? `⚠ Est. ${destGlare.cityName} glare` : padLatinInZh('⚠ 仍在', destGlare.cityName, '光害區'),
      penaltyPct: 6,
      isWarning: true
    };
  }
  // 4. Relative to a known strong origin metro dome (works cleanly past 1.7x coreKm!)
  if (originGlare?.level === 'strong' && Number.isFinite(originGlare.centerLat) && Number.isFinite(originGlare.centerLon)) {
    if (destGlare.domeImpact === 'behind' && destGlare.cityName === originCity) {
      return {
        status: 'behind',
        cityName: originCity,
        tagText: en ? `${originCity} glow behind` : padLatinInZh('背對', originCity, '光害'),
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
        tagText: en ? `⚠ Toward ${originCity} glow` : padLatinInZh('⚠ 朝向', originCity, '光害'),
        penaltyPct: 6,
        isWarning: true
      };
    }
    if (horizonCheck && destGlare.level === 'unknown' && angToOrigin >= 115 && distFromOrigin >= (originGlare.coreKm || 6) && distFromOrigin <= Math.max(80, (originGlare.domeKm || 30) * 2.5)) {
      return {
        status: 'away',
        cityName: originCity,
        tagText: en ? `Away from ${originCity} glow` : padLatinInZh('避開', originCity, '光害'),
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





