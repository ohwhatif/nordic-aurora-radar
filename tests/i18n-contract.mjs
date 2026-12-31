#!/usr/bin/env node
/**
 * Gate 13 — 5-Locale i18n Contract, Script Purity, Width Budget & Cross-Locale Physics Parity
 *
 * Locales: zh (zh-Hant Taiwan), en, ja, ko, zh-Hans (Mainland Simplified Chinese)
 * Invariants:
 *   I18N-01: 100% static key parity across all 10 sections in ja / ko / zh-Hans (zero missing, zero orphan)
 *   I18N-02: Zero untranslated English fallback prose inside ja / ko / zh-Hans
 *   I18N-03: Strict script purity & TC↔SC lexical separation (zero Taiwan-only terms or 「」 in zh-Hans)
 *   I18N-04: Placeholder ({var}) & required HTML ID/tag integrity
 *   I18N-05: 5-locale engineering jargon ban in traveler UI copy
 *   I18N-06: Punctuation & Korean batchim-unsafe particle safety (zero em-dash in en/ja/ko)
 *   I18N-07: Script-aware visualEm width budgets on tight 375–390px UI slots
 *   I18N-08: 8-city × 5-locale bit-exact physics & decision equivalence
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as Engine from '../src/aurora-engine.js';
import { TERMS, SUPPORTED_LOCALES, LOCALE_META } from '../src/glossary.js';
import { STATIC_TEXT_MAP, LOADING_PLACEHOLDER_MAP, SKY_CAMS } from '../src/i18n.js';
import { KNOWN_CITIES, URBAN_GLARE_CENTERS, NORDIC_CORRIDORS, GLOBAL_CORRIDORS, EXTENDED_CORRIDORS, ASIA_CORRIDORS } from '../src/geo-catalog.js';
import { LOCALE_PACKS } from '../src/locale-runtime.js';
import { buildHeroViewModel, formatStormBannerViewModel, formatStormAlertDetail, buildShareStatusText, buildStandbyHudViewModel } from '../src/copy-formatters.js';
import { buildShareCardPayload } from '../src/share-card.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACK_LOCALES = ['ja', 'ko', 'zh-Hans'];

// ---------------------------------------------------------------------------
// Static source scanner (self-contained, zero scratch dependencies)
// ---------------------------------------------------------------------------
function skipWs(s, i) { while (i < s.length && /\s/.test(s[i])) i++; return i; }
function parseArg(s, i) {
  i = skipWs(s, i);
  const start = i;
  let dp = 0, db = 0, dk = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "'" || c === '"') {
      const q = c; i++;
      while (i < s.length && s[i] !== q) { if (s[i] === '\\') i++; i++; }
      i++; continue;
    }
    if (c === '`') {
      i++;
      while (i < s.length && s[i] !== '`') {
        if (s[i] === '\\') { i += 2; continue; }
        if (s[i] === '$' && s[i + 1] === '{') {
          i += 2; let d = 1;
          while (i < s.length && d > 0) {
            const ch = s[i];
            if (ch === "'" || ch === '"') { const q2 = ch; i++; while (i < s.length && s[i] !== q2) { if (s[i] === '\\') i++; i++; } i++; continue; }
            if (ch === '`') { i++; while (i < s.length && s[i] !== '`') { if (s[i] === '\\') i++; i++; } i++; continue; }
            if (ch === '{') d++; else if (ch === '}') d--;
            i++;
          }
          continue;
        }
        i++;
      }
      i++; continue;
    }
    if (c === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (c === '(') dp++;
    else if (c === ')') { if (dp === 0 && db === 0 && dk === 0) break; dp--; }
    else if (c === '{') db++;
    else if (c === '}') db--;
    else if (c === '[') dk++;
    else if (c === ']') dk--;
    else if (c === ',' && dp === 0 && db === 0 && dk === 0) break;
    i++;
  }
  return { raw: s.slice(start, i).trim(), end: i };
}

function topLevelKeys(objLit) {
  const s = String(objLit || '').trim();
  if (!s.startsWith('{') || !s.endsWith('}')) return null;
  const inner = s.slice(1, -1);
  const keys = [];
  let i = 0, dp = 0, db = 0, dk = 0, expectingKey = true;
  while (i < inner.length) {
    while (i < inner.length && /\s/.test(inner[i])) i++;
    if (expectingKey) {
      const m = /^([A-Za-z_$][A-Za-z0-9_$]*)\s*(?::|,|$)/.exec(inner.slice(i));
      if (m) { keys.push(m[1]); expectingKey = false; }
      else if (inner.slice(i).startsWith('...')) { expectingKey = false; }
    }
    const c = inner[i];
    if (c === "'" || c === '"') { const q = c; i++; while (i < inner.length && inner[i] !== q) { if (inner[i] === '\\') i++; i++; } i++; continue; }
    if (c === '`') { i++; while (i < inner.length && inner[i] !== '`') { if (inner[i] === '\\') i += 2; else if (inner[i] === '$' && inner[i + 1] === '{') { i += 2; let d = 1; while (i < inner.length && d > 0) { if (inner[i] === '{') d++; else if (inner[i] === '}') d--; i++; } } else i++; } i++; continue; }
    if (c === '(') dp++; else if (c === ')') dp--;
    else if (c === '{') db++; else if (c === '}') db--;
    else if (c === '[') dk++; else if (c === ']') dk--;
    else if (c === ',' && dp === 0 && db === 0 && dk === 0) expectingKey = true;
    i++;
  }
  return keys;
}

function unquote(raw) {
  const s = String(raw || '').trim();
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
    try { return Function(`return ${s};`)(); } catch { return s; }
  }
  return s.startsWith('`') && s.endsWith('`') ? s.slice(1, -1) : s;
}

function collectInventory() {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src/i18n.js'), 'utf8');
  const ariaMatch = i18nSrc.match(/const ARIA_LABELS\s*=\s*\{([\s\S]*?)\n\};/);
  const ARIA_LABELS = Function(`return ({${ariaMatch[1]}});`)();

  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const presetChips = {};
  const chipRe = /class="chip[^"]*"[^>]*data-lbl-zh="([^"]*)"[^>]*data-lbl-en="([^"]*)"/g;
  let cm;
  while ((cm = chipRe.exec(html))) presetChips[cm[2]] = { zh: cm[1], en: cm[2] };

  const allCorridors = [...NORDIC_CORRIDORS, ...GLOBAL_CORRIDORS, ...EXTENDED_CORRIDORS, ...ASIA_CORRIDORS];
  const corridorPlaces = {};
  const roadNotes = {};
  for (const c of allCorridors) {
    for (const pt of c.pts) {
      const rawZh = String(pt.label || '').replace(/^[⬆️⬇️➡️⬅️]+\s*/, '');
      const pm = /^(往東北|往西北|往東南|往西南|往北|往南|往東|往西)\s*(.*)$/.exec(rawZh);
      if (pm) {
        const placeZh = pm[2].trim();
        const placeEn = pt.labelEn
          ? String(pt.labelEn).replace(/^(?:NE|NW|SE|SW|N|S|E|W)\s*·\s*|^(?:North|South|East|West)\s+/i, '').trim()
          : placeZh;
        if (placeZh && !/^\d+\s*km$/i.test(placeZh)) corridorPlaces[placeZh] = { zh: placeZh, en: placeEn };
      } else if (rawZh && rawZh !== '目前位置') {
        corridorPlaces[rawZh] = { zh: rawZh, en: pt.labelEn || rawZh };
      }
      if (pt.roadNoteEn) roadNotes[pt.roadNoteEn] = { zh: pt.roadNote || '', en: pt.roadNoteEn };
    }
  }

  const msg = {};
  const srcFiles = fs.readdirSync(path.join(ROOT, 'src')).filter(f => f.endsWith('.js') && !f.startsWith('locale-'));
  for (const file of srcFiles.sort()) {
    const code = fs.readFileSync(path.join(ROOT, 'src', file), 'utf8');
    const re = /\b(tx|tl)\s*\(/g;
    let mm;
    while ((mm = re.exec(code))) {
      const before = code.slice(Math.max(0, mm.index - 15), mm.index);
      if (/function\s+$/.test(before)) continue;
      const fn = mm[1];
      let i = mm.index + mm[0].length;
      const args = [];
      while (i < code.length) {
        const a = parseArg(code, i);
        args.push(a.raw);
        i = a.end;
        if (code[i] === ',') { i++; continue; }
        if (code[i] === ')') break;
      }
      const keyIdx = fn === 'tx' ? 1 : 0;
      const keyRaw = args[keyIdx] || '';
      if (!/^['"][A-Za-z0-9_.$-]+['"]$/.test(keyRaw)) continue;
      const key = keyRaw.slice(1, -1);
      const varsRaw = args[keyIdx + 1] || 'null';
      msg[key] = {
        file,
        varsRaw,
        varKeys: topLevelKeys(varsRaw), // null means variable reference or literal null
        zh: unquote(args[keyIdx + 2] || ''),
        en: unquote(args[keyIdx + 3] || '')
      };
    }
  }
  // Dynamic road portal IDs inside renderRoadLinks
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
  const roadBlock = appSrc.match(/function renderRoadLinks[\s\S]*?\n\}/)[0];
  const roadRe = /\{\s*id:\s*'([^']+)',\s*url:\s*'[^']+',\s*zh:\s*'([^']+)',\s*en:\s*'([^']+)'\s*\}/g;
  let rm;
  while ((rm = roadRe.exec(roadBlock))) {
    msg[`app.road_${rm[1]}`] = { file: 'app.js', varsRaw: 'null', varKeys: [], zh: rm[2], en: rm[3] };
  }

  return {
    staticText: Object.fromEntries(Object.entries(STATIC_TEXT_MAP).map(([k, [zh, en]]) => [k, { zh, en }])),
    loadingText: Object.fromEntries(Object.entries(LOADING_PLACEHOLDER_MAP).map(([k, [zh, en]]) => [k, { zh, en }])),
    aria: Object.fromEntries(Object.entries(ARIA_LABELS).map(([k, [zh, en]]) => [k, { zh, en }])),
    skyCams: Object.fromEntries(Object.entries(SKY_CAMS).map(([k, c]) => [k, { zh: c.capZh || '', en: c.capEn || '' }])),
    presetChips,
    knownCities: Object.fromEntries(KNOWN_CITIES.map(c => [c.en, { zh: c.zh, en: c.en }])),
    glareCities: Object.fromEntries(URBAN_GLARE_CENTERS.map(g => [g.id, { zh: g.name, en: g.nameEn }])),
    corridorPlaces,
    roadNotes,
    msg
  };
}

// Script-aware visualEm estimate (matching charts.js & CJK/Hangul advance widths)
function visualEm(str) {
  let w = 0;
  for (const ch of String(str || '')) {
    if (/[\u3000-\u9FFF\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F\uFF00-\uFFEF]/.test(ch)) w += 1.0;
    else if (ch === ' ') w += 0.28;
    else if (/[ilI1.,:;!|·']/.test(ch)) w += 0.30;
    else if (/[MWm@]/.test(ch)) w += 0.85;
    else if (/[A-Z]/.test(ch)) w += 0.66;
    else w += 0.56;
  }
  return w;
}

const HAN_RE = /[\u3400-\u4DBF\u4E00-\u9FFF]/;
const KANA_RE = /[\u3040-\u30FF]/;
const HANGUL_RE = /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/;
const ANY_CJK_KANA_HANGUL_RE = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/;

// Allowed identical-to-EN tokens (proper nouns, acronyms, codes, numeric templates)
const ALLOW_SAME_AS_EN = new Set([
  'NOAA', 'NOAA G{lvl}', 'Kp', 'Bz', 'GOES', 'SMHI', 'FMI', 'METAR', 'Yr.no', 'Windy',
  'UTC', 'GPS', '°C / °F', '°C/°F', 'GFZ', 'OVATION', 'IGRF-14', '511', 'ECMWF · UKMO · ICON',
  'Aurora Radar', 'Tromsø', 'Lofoten', 'Abisko', 'Kiruna', 'Alta', 'Senja', 'Narvik', 'Kirkenes', 'Inari',
  'Rovaniemi', 'Reykjavik', 'Akureyri', 'Fairbanks', 'Yellowknife', 'Whitehorse', 'Queenstown', 'Hobart',
  'DriveBC ↗', '511 Alberta ↗', 'Montana 511 ↗', 'Minnesota 511 ↗', 'Manitoba 511 ↗', 'Ontario 511 ↗',
  'Alaska 511 ↗', 'Yukon 511 ↗', 'New England 511 ↗', 'OK', 'G{lvl}', 'Kp {kp}', 'Bz {bz}', '{val}'
]);

const TW_ONLY_IN_SC = [
  '資訊', '機率', '螢幕', '預設', '紐西蘭', '荷巴特', '羅浮敦', '特羅姆瑟',
  '雷克雅維克', '「', '」', '快取', '設定', '繁體', '觀測', '極光', '預報',
  '雲量', '切換', '關閉', '搜尋', '說明', '載入', '顯示', '太陽風', '網路',
  '費爾班克斯', '阿爾塔', '基律納', '伊納里', '希爾克內斯', '黃刀鎮', '哈爾濱', '陸別', '網走', '摩爾曼斯克',
  '光害', '图卡', '位在', '门槛', '副磁暴', '点选', '暖身', '琥珀线', '实绩'
];

// Technical jargon forbidden in traveler-facing UI copy across all 5 locales
const JARGON_RE = /\b(?:OI|BMA|MEPS|NWP|AUC|Hp30|C0)\b|卡爾曼|卡尔曼|カルマン|칼만|同化誤差|同化误差|同化誤差/;

// Batchim-sensitive Korean particles attached directly after dynamic city/place/name placeholders
const KO_BATCHIM_RE = /\{(?:city|pos|label|escCity|stName|wName|dir|name)\}(?:은|는|이|가|을|를|과|와)(?=[\s.,!?·:)\]'"]|$)/;

// Locale-specific naturalness & factual regression guards (v109-v110)
const JA_BUG_RE = /月齢[^日]*%|ますため|なり中|雲況|光帯|試撮影|晴れかつ|曇りかつ|確認してみて(?![くだ])|見えるかも/;
const KO_BUG_RE = /관측 지도|빛공해 등짐|맑음 확률|북 쪽|북쪽 쪽|약 \{[^}]+\}쯤|자차/;
const EN_BUG_RE = /\b(?:colour|grey|favourable)\b|miles away/i;
const HOME_BURST_JARGON_RE = /磁場驟降|磁场骤降|overhead drop|\{bayDropNt\}\s*nT|\{amp60Nt\}\s*nT/i;

const failures = [];
const counts = {};
const fail = (inv, msg) => failures.push(`[${inv}] ${msg}`);

const inv = collectInventory();
const sections = ['staticText', 'loadingText', 'aria', 'skyCams', 'presetChips', 'knownCities', 'glareCities', 'corridorPlaces', 'roadNotes', 'msg'];

// ---------------------------------------------------------------------------
// I18N-01: 100% Static Key Parity
// ---------------------------------------------------------------------------
let i18n01Count = 0;
for (const L of PACK_LOCALES) {
  const pack = LOCALE_PACKS[L];
  if (!pack) { fail('I18N-01', `Missing LOCALE_PACKS['${L}']`); continue; }
  for (const sec of sections) {
    const expected = Object.keys(inv[sec]);
    const actualObj = pack[sec] || {};
    const actual = Object.keys(actualObj);
    const actualSet = new Set(actual);
    const expectedSet = new Set(expected);
    for (const k of expected) {
      i18n01Count++;
      if (!actualSet.has(k)) fail('I18N-01', `${L}.${sec} MISSING key: "${k}"`);
      else if (actualObj[k] === undefined || actualObj[k] === null || actualObj[k] === '') {
        fail('I18N-01', `${L}.${sec} EMPTY value: "${k}"`);
      }
    }
    for (const k of actual) {
      if (!expectedSet.has(k)) fail('I18N-01', `${L}.${sec} ORPHAN/EXTRA key: "${k}"`);
    }
  }
}
counts['I18N-01'] = i18n01Count;

// ---------------------------------------------------------------------------
// I18N-02: Zero Untranslated Fallback
// ---------------------------------------------------------------------------
let i18n02Count = 0;
for (const L of PACK_LOCALES) {
  const pack = LOCALE_PACKS[L];
  for (const sec of sections) {
    for (const [k, meta] of Object.entries(inv[sec])) {
      const val = pack?.[sec]?.[k];
      if (typeof val !== 'string') continue;
      const enVal = String(meta.en || '').trim();
      if (!enVal) continue;
      i18n02Count++;
      const valTrim = val.trim();
      if (valTrim === enVal && !ALLOW_SAME_AS_EN.has(valTrim)) {
        // Allow pure ASCII symbols/codes/numbers/single place names <= 18 chars in geo sections, or short HTML-only/metric tokens
        const isPureCode = /^[\d\s.%°/+\-:·↗~()–—A-Za-z0-9#]+$/.test(enVal.replace(/\{[^}]+\}/g, ''));
        const isShortGeo = (sec === 'glareCities' || sec === 'corridorPlaces') && !/\s{2,}/.test(enVal) && enVal.split(/\s+/).length <= 3;
        const isPortalLink = /^app\.road_/.test(k);
        const hasProse = /[a-z]{3,}\s+[a-z]{3,}/i.test(enVal.replace(/<[^>]+>/g, '').replace(/\{[^}]+\}/g, ''));
        if (!isShortGeo && !isPortalLink && hasProse && !isPureCode) {
          fail('I18N-02', `${L}.${sec}.${k} identical to EN prose: "${valTrim.slice(0, 70)}"`);
        } else if (hasProse && !isShortGeo && !isPortalLink && !/NOAA|ECMWF|UKMO|ICON|JMA|USGS|GFZ|IGRF|METAR|SMHI|FMI/.test(enVal)) {
          fail('I18N-02', `${L}.${sec}.${k} untranslated EN: "${valTrim.slice(0, 70)}"`);
        } else if (sec === 'staticText' || sec === 'loadingText' || sec === 'aria') {
          if (/[a-z]{2,}/.test(enVal.replace(/NOAA|GPS|Kp|Bz|Yr\.no|Windy|GitHub|MIT|Safari|Chrome|GFZ|OVATION|Cookie|OhWhatIf|Aurora|Radar|English|°C|°F/g, ''))) {
            fail('I18N-02', `${L}.${sec}.${k} untranslated UI label: "${valTrim.slice(0, 70)}"`);
          }
        }
      }
    }
  }
}
counts['I18N-02'] = i18n02Count;

// ---------------------------------------------------------------------------
// I18N-03: Script Purity & TC↔SC Lexical Separation
// ---------------------------------------------------------------------------
let i18n03Count = 0;
function checkScript(L, label, str) {
  if (typeof str !== 'string') return;
  const isNativeLangName = label.endsWith('.langValTxt') || label.endsWith('.railLangTxt');
  const plain = str.replace(/<[^>]+>/g, '');
  i18n03Count++;
  if (L === 'en' && !isNativeLangName && ANY_CJK_KANA_HANGUL_RE.test(plain)) {
    fail('I18N-03', `EN leaked CJK/Kana/Hangul in ${label}: "${plain.slice(0, 80)}"`);
  }
  if (L === 'ja' && !isNativeLangName && HANGUL_RE.test(plain)) {
    fail('I18N-03', `JA leaked Hangul in ${label}: "${plain.slice(0, 80)}"`);
  }
  if (L === 'ko' && !isNativeLangName && (HAN_RE.test(plain) || KANA_RE.test(plain))) {
    fail('I18N-03', `KO leaked Han/Kana in ${label}: "${plain.slice(0, 80)}"`);
  }
  if (L === 'zh-Hans') {
    if (HANGUL_RE.test(plain) || KANA_RE.test(plain)) {
      fail('I18N-03', `zh-Hans leaked Kana/Hangul in ${label}: "${plain.slice(0, 80)}"`);
    }
    for (const tw of TW_ONLY_IN_SC) {
      if (plain.includes(tw)) {
        fail('I18N-03', `zh-Hans leaked Taiwan term/glyph "${tw}" in ${label}: "${plain.slice(0, 80)}"`);
      }
    }
  }
}

for (const L of PACK_LOCALES) {
  const pack = LOCALE_PACKS[L];
  for (const sec of sections) {
    for (const [k, val] of Object.entries(pack[sec] || {})) {
      if (typeof val === 'string') checkScript(L, `${sec}.${k}`, val);
    }
  }
}
for (const [k, [, en]] of Object.entries(STATIC_TEXT_MAP)) checkScript('en', `STATIC_TEXT_MAP.${k}`, en);
for (const [k, [, en]] of Object.entries(LOADING_PLACEHOLDER_MAP)) checkScript('en', `LOADING_PLACEHOLDER_MAP.${k}`, en);
function walkTerms(obj, pfx = 'TERMS') {
  if (!obj || typeof obj !== 'object') return;
  if ('zh' in obj && 'en' in obj && 'ja' in obj && 'ko' in obj && 'zh-Hans' in obj) {
    for (const L of SUPPORTED_LOCALES) checkScript(L, pfx, obj[L]);
    return;
  }
  for (const [k, v] of Object.entries(obj)) walkTerms(v, `${pfx}.${k}`);
}
walkTerms(TERMS);
counts['I18N-03'] = i18n03Count;

// ---------------------------------------------------------------------------
// I18N-04: Placeholder ({var}) & HTML Integrity
// ---------------------------------------------------------------------------
let i18n04Count = 0;
const KNOWN_ID_CHECK = [
  ['staticText', 'tsLiveTitle', 'id="tsLiveTotal"'],
  ['msg', 'i18n.tsLiveTitleInit', 'id="tsLiveTotal"'],
  ['msg', 'app.renderTrustSheetLive_2', 'id="tsLiveTotal"']
];
for (const L of PACK_LOCALES) {
  const pack = LOCALE_PACKS[L];
  for (const [k, meta] of Object.entries(inv.msg)) {
    const val = pack?.msg?.[k];
    if (typeof val === 'string') {
      i18n04Count++;
      const usedVars = [...val.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map(m => m[1]);
      if (usedVars.length && Array.isArray(meta.varKeys)) {
        const allowed = new Set(meta.varKeys);
        // Special rlVars in aurora-engine.js are passed by variable name (varKeys === null)
        for (const uv of usedVars) {
          if (!allowed.has(uv)) {
            fail('I18N-04', `${L}.msg.${k} uses unknown placeholder {${uv}}; call site provides [${meta.varKeys.join(',')}]`);
          }
        }
      }
      if (val.includes('${')) {
        fail('I18N-04', `${L}.msg.${k} contains raw JS template "\${" instead of "{var}": "${val.slice(0, 70)}"`);
      }
    } else if (typeof val === 'function') {
      i18n04Count++;
      try {
        const sample = val({
          h: 1, m: 25, stAgeMin: 5, ceil: 1200, stLabel: 'ENTC', stDistInt: 12,
          clearPct: 70, drv: '~45m', kmVal: 45, retWarn: '', hasCam: true, v2: ' (45m)'
        });
        if (typeof sample !== 'string' || !sample.length || /undefined|NaN/.test(sample)) {
          fail('I18N-04', `${L}.msg.${k} function returned bad sample: "${sample}"`);
        }
        checkScript(L, `msg.${k}()`, sample);
      } catch (err) {
        fail('I18N-04', `${L}.msg.${k} function threw: ${err.message}`);
      }
    }
  }
  for (const [sec, k, needle] of KNOWN_ID_CHECK) {
    const v = pack?.[sec]?.[k];
    if (typeof v === 'string' && !v.includes(needle)) {
      fail('I18N-04', `${L}.${sec}.${k} missing required HTML fragment ${needle}`);
    }
  }
}
counts['I18N-04'] = i18n04Count;

// ---------------------------------------------------------------------------
// I18N-05: 5-Locale Jargon Ban
// ---------------------------------------------------------------------------
let i18n05Count = 0;
function checkJargon(L, label, str) {
  if (typeof str !== 'string') return;
  const plain = str.replace(/<[^>]+>/g, '');
  i18n05Count++;
  const jm = JARGON_RE.exec(plain);
  if (jm) fail('I18N-05', `${L}.${label} leaked jargon "${jm[0]}": "${plain.slice(0, 80)}"`);
  if (label.startsWith('msg.app.renderNoaaSection_')) {
    const bm = HOME_BURST_JARGON_RE.exec(plain);
    if (bm) fail('I18N-05', `${L}.${label} leaked home burst nT/drop jargon "${bm[0]}": "${plain.slice(0, 80)}"`);
  }
}
for (const L of PACK_LOCALES) {
  const pack = LOCALE_PACKS[L];
  for (const sec of sections) {
    for (const [k, v] of Object.entries(pack[sec] || {})) {
      if (typeof v === 'string') checkJargon(L, `${sec}.${k}`, v);
    }
  }
}
for (const [k, [zh, en]] of Object.entries(STATIC_TEXT_MAP)) { checkJargon('zh', `staticText.${k}`, zh); checkJargon('en', `staticText.${k}`, en); }
for (const [k, m] of Object.entries(inv.msg)) { checkJargon('zh', `msg.${k}`, m.zh); checkJargon('en', `msg.${k}`, m.en); }
counts['I18N-05'] = i18n05Count;

// ---------------------------------------------------------------------------
// I18N-06: Punctuation (Zero Em-Dash in en/ja/ko) & Korean Particle Safety
// ---------------------------------------------------------------------------
let i18n06Count = 0;
for (const L of ['en', 'ja', 'ko']) {
  if (L === 'en') {
    for (const [k, [, en]] of Object.entries(STATIC_TEXT_MAP)) {
      i18n06Count++;
      if (en.includes('—')) fail('I18N-06', `en.staticText.${k} has em-dash`);
      if (EN_BUG_RE.test(en)) fail('I18N-06', `en.staticText.${k} has spelling/unit drift: "${en.slice(0, 60)}"`);
    }
    for (const [k, m] of Object.entries(inv.msg)) {
      i18n06Count++;
      if (m.en.includes('—')) fail('I18N-06', `en.msg.${k} has em-dash: "${m.en.slice(0, 60)}"`);
      if (EN_BUG_RE.test(m.en)) fail('I18N-06', `en.msg.${k} has spelling/unit drift: "${m.en.slice(0, 60)}"`);
    }
  } else {
    const pack = LOCALE_PACKS[L];
    for (const sec of sections) {
      for (const [k, v] of Object.entries(pack[sec] || {})) {
        if (typeof v !== 'string') continue;
        i18n06Count++;
        if (v.includes('—')) fail('I18N-06', `${L}.${sec}.${k} has forbidden em-dash: "${v.slice(0, 60)}"`);
        if (L === 'ja' && JA_BUG_RE.test(v)) {
          fail('I18N-06', `ja.${sec}.${k} has grammar/astronomy regression: "${v.slice(0, 80)}"`);
        }
        if (L === 'ko' && KO_BUG_RE.test(v)) {
          fail('I18N-06', `ko.${sec}.${k} has mistranslation/tab/spacing regression: "${v.slice(0, 80)}"`);
        }
        if (L === 'ko' && sec === 'msg' && KO_BATCHIM_RE.test(v)) {
          fail('I18N-06', `ko.msg.${k} has batchim-unsafe particle attached to placeholder: "${v.slice(0, 80)}"`);
        }
      }
    }
  }
}
counts['I18N-06'] = i18n06Count;

// ---------------------------------------------------------------------------
// I18N-07: Script-Aware visualEm Width Budgets
// ---------------------------------------------------------------------------
const WIDTH_BUDGETS = [
  ['staticText', 'navHome', 5.8],
  ['staticText', 'navDir', 6.8],
  ['staticText', 'navSat', 7.2],
  ['staticText', 'fSkyLbl', 6.0],
  ['staticText', 'fAurLbl', 6.0],
  ['staticText', 'fDarkLbl', 6.2],
  ['staticText', 'tsLblSky', 6.0],
  ['staticText', 'tsLblAur', 6.0],
  ['staticText', 'tsLblDark', 6.2],
  ['staticText', 'tsLblOut', 6.2],
  ['staticText', 'homeShareCardTxt', 7.0],
  ['staticText', 'homeShareLinkTxt', 6.5]
];
let i18n07Count = 0;
for (const [sec, k, maxEm] of WIDTH_BUDGETS) {
  const vals = {
    zh: STATIC_TEXT_MAP[k]?.[0],
    en: STATIC_TEXT_MAP[k]?.[1],
    ja: LOCALE_PACKS.ja?.[sec]?.[k],
    ko: LOCALE_PACKS.ko?.[sec]?.[k],
    'zh-Hans': LOCALE_PACKS['zh-Hans']?.[sec]?.[k]
  };
  for (const L of SUPPORTED_LOCALES) {
    const v = vals[L];
    if (!v) continue;
    i18n07Count++;
    const em = visualEm(v);
    if (em > maxEm) fail('I18N-07', `${L}.${sec}.${k} "${v}" visualEm=${em.toFixed(2)} exceeds budget ${maxEm}`);
  }
}
for (const [sub, maxEm] of [['excellent', 6.0], ['goodShort', 5.2], ['fair', 5.2], ['low', 5.2]]) {
  for (const L of SUPPORTED_LOCALES) {
    const v = TERMS.tier[sub][L];
    i18n07Count++;
    const em = visualEm(v);
    if (em > maxEm) fail('I18N-07', `${L}.TERMS.tier.${sub} "${v}" visualEm=${em.toFixed(2)} exceeds budget ${maxEm}`);
  }
}
for (const [sub, maxEm] of [['strong', 6.2], ['active', 6.6], ['building', 6.2], ['low', 5.5]]) {
  for (const L of SUPPORTED_LOCALES) {
    const v = TERMS.solarWind[sub][L];
    i18n07Count++;
    const em = visualEm(v);
    if (em > maxEm) fail('I18N-07', `${L}.TERMS.solarWind.${sub} "${v}" visualEm=${em.toFixed(2)} exceeds budget ${maxEm}`);
  }
}
counts['I18N-07'] = i18n07Count;

// ---------------------------------------------------------------------------
// I18N-08: 8-City × 5-Locale Bit-Exact Physics & Decision Equivalence
// ---------------------------------------------------------------------------
const CITIES = [
  { name: '挪威 · Tromsø', nameEn: 'Norway · Tromsø', lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo' },
  { name: '芬蘭 · Rovaniemi', nameEn: 'Finland · Rovaniemi', lat: 66.5039, lon: 25.7294, tz: 'Europe/Helsinki' },
  { name: '冰島 · Reykjavik', nameEn: 'Iceland · Reykjavik', lat: 64.1466, lon: -21.9426, tz: 'Atlantic/Reykjavik' },
  { name: '美國 · Fairbanks', nameEn: 'USA · Fairbanks', lat: 64.8378, lon: -147.7164, tz: 'America/Anchorage' },
  { name: '日本 · 北海道陸別', nameEn: 'Japan · Rikubetsu', lat: 43.4622, lon: 143.7736, tz: 'Asia/Tokyo' },
  { name: '中國 · 哈爾濱', nameEn: 'China · Harbin', lat: 45.7567, lon: 126.6424, tz: 'Asia/Shanghai' },
  { name: '俄羅斯 · 摩爾曼斯克', nameEn: 'Russia · Murmansk', lat: 68.9585, lon: 33.0827, tz: 'Europe/Moscow' },
  { name: '紐西蘭 · Queenstown', nameEn: 'New Zealand · Queenstown', lat: -45.0312, lon: 168.6626, tz: 'Pacific/Auckland' }
];

const testDate = new Date('2026-01-15T22:00:00Z');
const mkHrs = (tz, lat, lon) => Array.from({ length: 24 }, (_, i) => {
  const dtMs = testDate.getTime() + i * 3600000;
  const zp = Engine.getZoneParts(new Date(dtMs), tz);
  const sunAlt = Engine.computeSolarElevation(new Date(dtMs), lat, lon);
  return {
    time: `${zp.hourStr}:00`, dtMs, localDate: zp.dateStr,
    nightKey: Engine.getZoneParts(new Date(dtMs - 12 * 3600000), tz).dateStr,
    score: sunAlt > -4 ? 0 : 48, clear: 72, cloud: 28,
    temp: -8, wind: 4, isDay: sunAlt > -4, sunAlt, dark: 92, block: 0
  };
});
const mkDirs = (city) => [
  { key: 'here', label: '目前位置', labelEn: 'Current Spot', lat: city.lat, lon: city.lon, nowC: 70, avg3h: 65, temp: -8, maxWind3h: 4, maxPrecip3h: 0 },
  { key: 'north', label: '往北 開闊區', labelEn: 'North · Open sky', lat: city.lat + 0.5, lon: city.lon, nowC: 15, avg3h: 20, temp: -10, maxWind3h: 5, maxPrecip3h: 0, roadKm: 55 },
  { key: 'south', label: '往南 開闊區', labelEn: 'South · Open sky', lat: city.lat - 0.5, lon: city.lon, nowC: 85, avg3h: 82, temp: -7, maxWind3h: 4, maxPrecip3h: 0, roadKm: 55 }
];
const mkCloudPts = () => Array.from({ length: 72 }, (_, i) => ({
  time: new Date(testDate.getTime() + i * 3600000).toISOString().slice(0, 16) + ':00Z',
  dtMs: testDate.getTime() + i * 3600000,
  cloud: 28, low: 18, mid: 10, high: 12, temp: -8, wind: 4, precip: 0
}));
const kpFc = Array.from({ length: 24 }, (_, i) => ({
  dtMs: testDate.getTime() + i * 3 * 3600000, kp: 4.3, tag: ''
}));

let i18n08Count = 0;
for (const city of CITIES) {
  const hrs = mkHrs(city.tz, city.lat, city.lon);
  const dirs = mkDirs(city);
  const pts = mkCloudPts();
  const baseResults = {};
  for (const L of SUPPORTED_LOCALES) {
    i18n08Count++;
    Engine.setLang(L);
    const moon = Engine.getMoonState(testDate, city.lat, city.lon, L);
    const sc = Engine.computeAuroraScore({
      lat: city.lat, lon: city.lon, cloud: 28, sunAlt: hrs[0].sunAlt,
      bz: -5.5, speed: 520, kp: 4.3, ovation: 35, effMoonPct: moon.effMoonPct
    });
    const geom = Engine.computeViewingGeometry({ lat: city.lat, lon: city.lon, kp: 4.3, mlt: 23.0, lang: L });
    const glare = Engine.estimateUrbanSkyglow({ lat: city.lat, lon: city.lon, geom, auroraScore: sc.auroraScore, effMoonPct: moon.effMoonPct, lang: L });
    const cOpts = { originGlare: glare, geom, auroraWorthViewing: true, isTooBright: sc.isTooBright, outOfZone: Boolean(sc.outOfZone), auroraScore: sc.auroraScore, travelMode: 'car' };
    const comp = Engine.summarizeCompass(dirs, L, cOpts);
    const nights3 = Engine.summarize3NightOutlook({ cloudPoints: pts, kpForecast: kpFc, currentKp: 4.3, lat: city.lat, lon: city.lon, timeZone: city.tz, nowDate: testDate, lang: L });
    const v = Engine.evaluateVerdict({ lat: city.lat, lon: city.lon, bestDark: hrs[0], kp: 4.3, mlt: 23.0, effMoonPct: moon.effMoonPct, scoreObj: sc, lang: L });
    const act = Engine.synthesizeTonightAction({
      lat: city.lat, lon: city.lon, sc, dirResults: dirs, nights3, kp: 4.3, mlt: 23.0,
      effMoonPct: moon.effMoonPct, compassOpts: cOpts, nowHour: hrs[0], travelMode: 'car', nowDate: testDate, timeZone: city.tz, lang: L
    });
    const vm = buildHeroViewModel({ pos: city, sc, kp: 4.3, mltNow: 23.0, act, activeHrs: hrs, localizedNights3: nights3, refNowMs: testDate.getTime(), urbanGlare: glare, sunAltNow: hrs[0].sunAlt, lang: L });
    const sb = buildStandbyHudViewModel({ sc, bz: -5.5, speed: 520, kp: 4.3, heroVm: vm, sunAltNow: hrs[0].sunAlt, lang: L });
    const card = buildShareCardPayload({ pos: city, posName: Engine.resolveCityDisplayName(city, L), sc, skyVal: `${sc.skyScore}%`, aurVal: `${sc.auroraScore}`, darkVal: `${sc.darkScore}%`, heroCue: vm.heroCue, nights3, lang: L });
    const banner = formatStormBannerViewModel({ ev: { useAlert: false, isShock: false, level: 2, isWarn: true, isActiveNow: false, isSevere: true, peakDate: '2026-01-16', shockPendingKp: false }, dateStr: L === 'en' ? '16 Jan' : '1/16', lang: L });
    const share = buildShareStatusText({ posName: Engine.resolveCityDisplayName(city, L), sc, skyVal: `${sc.skyScore}%`, cueText: vm.heroCue, lang: L });

    const renderedText = [vm.headline, vm.heroCue, act.title, act.lead, v.title, sb.statusLine, card.headline, banner.txt, share.body].join(' ');
    if (/undefined|NaN/.test(renderedText)) fail('I18N-08', `${city.nameEn} [${L}] leaked undefined/NaN`);
    checkScript(L, `I18N-08.${city.nameEn}`, [vm.headline, vm.heroCue, act.title, banner.txt].join(' '));
    if (L === 'en' && /\u2014/.test(renderedText)) fail('I18N-08', `${city.nameEn} [en] em-dash in runtime output`);
    if ((L === 'ja' || L === 'ko') && /\u2014/.test(renderedText)) fail('I18N-08', `${city.nameEn} [${L}] em-dash in runtime output`);

    baseResults[L] = {
      total: sc.total, sky: sc.skyScore, aur: sc.auroraScore, dark: sc.darkScore,
      actionType: act.actionType, bestKey: comp?.bestKey || null,
      nightScores: nights3.map(n => n.bestNightScore),
      pillTone: vm.pillTone, cardTier: card.tier, bcp47: LOCALE_META[L].bcp47
    };
  }
  const ref = baseResults.zh;
  for (const L of SUPPORTED_LOCALES) {
    if (L === 'zh') continue;
    const cur = baseResults[L];
    if (JSON.stringify({ ...cur, bcp47: '' }) !== JSON.stringify({ ...ref, bcp47: '' })) {
      fail('I18N-08', `${city.nameEn} [${L}] physics/decision drift vs zh: ${JSON.stringify(cur)} vs ${JSON.stringify(ref)}`);
    }
  }
}

// v109 Cross-locale G3 storm localization & Hokkaido red-aurora honesty guard
{
  const hokSc = Engine.computeAuroraScore({
    lat: 43.4622, lon: 143.7736, cloudNow: 10, sunAlt: -22, kp: 7.0, bz: -12, speed: 600, mlt: 23, effMoonPct: 0
  });
  for (const L of SUPPORTED_LOCALES) {
    i18n08Count += 2;
    const vHok = Engine.evaluateVerdict({ lat: 43.4622, lon: 143.7736, kp: 7.0, mlt: 23, effMoonPct: 0, scoreObj: hokSc, lang: L });
    if (/地磁活動偏弱|地磁活动偏弱|geomagnetic activity is quiet|地磁気活動が穏やか|지자기 활동이 조용/i.test(vHok.title)) {
      fail('I18N-08', `Hokkaido G3 (Kp 7.0) [${L}] verdict falsely claimed quiet geomagnetic activity: "${vHok.title}"`);
    }
    const g3Det = formatStormAlertDetail({
      scales: { active: true, currentScale: 3, maxForecastScale: 3, peakDate: '2026-01-15' },
      sc: hokSc, lat: 43.4622, lon: 143.7736, lang: L
    });
    if (L !== 'en' && /\b(?:Minor|Moderate|Strong|Severe|Extreme)\b/.test(g3Det?.title || '')) {
      fail('I18N-08', `G3 storm alert title [${L}] leaked raw English scale word: "${g3Det?.title}"`);
    }
  }
}
counts['I18N-08'] = i18n08Count;
Engine.setLang('zh');

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
console.log('=== Gate 13: 5-Locale i18n Contract Audit ===');
for (const [k, v] of Object.entries(counts)) {
  const f = failures.filter(x => x.startsWith(`[${k}]`)).length;
  console.log(`  ${f === 0 ? 'PASS' : 'FAIL'} ${k}: ${v} checks (${f} failures)`);
}
if (failures.length) {
  console.error(`\nFAILED with ${failures.length} violation(s):`);
  for (const f of failures.slice(0, 60)) console.error('  ' + f);
  if (failures.length > 60) console.error(`  ... and ${failures.length - 60} more`);
  process.exit(1);
}
console.log(`\nALL 8 i18n invariants PASSED (0 failures across ${Object.values(counts).reduce((a, b) => a + b, 0)} checks).`);
