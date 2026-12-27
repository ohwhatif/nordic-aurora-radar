/**
 * Nordic Aurora Radar — Browser UI Controller
 *
 * Thin UI orchestrator connecting the pure scientific engine (aurora-engine.js),
 * SVG builders (charts.js), live data transport (data-client.js), safe offline
 * storage (storage.js), and declarative bilingual strings (i18n.js) to the DOM.
 */

import * as Engine from './aurora-engine.js';
import { TERMS, term } from './glossary.js';
import * as Charts from './charts.js';
import {
  loadSavedPos, savePos, loadRedMode, saveRedMode, saveLangPref,
  loadAlertPrefs, saveAlertPrefs,
  readCachedEnlil, writeCachedEnlil, writeSwrCacheEntry,
  findMatchingOfflineCache, buildSwrPayload, hydrateOfflineState,
  loadWatchlist, saveWatchlist, isCityInWatchlist, toggleWatchlistCity,
  loadTravelMode, saveTravelMode
} from './storage.js';
import { buildShareCardPayload, exportShareCardPng } from './share-card.js';
import { trackPageview, trackEvent, normalizeCitySlug } from './analytics.js';
import {
  formatWavePeakSummary, formatHourScrubDetail, formatOutlookRowStats,
  resolveStormEvent, formatStormAlertDetail, computeHeroSkyRange, buildHeroViewModel,
  formatDarkCountdownSub, formatLightPollutionNote, buildStandbyHudViewModel,
  formatStormBannerViewModel, buildShareStatusText
} from './copy-formatters.js';
import { SKY_CAMS, renderSkyCamCaption, renderTrustStatGrid, applyStaticI18n as applyStaticI18nDom } from './i18n.js';
import {
  fetchEnlilBackground, fetchNoaaBundle, fetchWeatherBundle, fetchMetNorwayPoint,
  computeLiveSnapshot, mergePartialOutageNoaa, reverseGeocodeBilingual, reverseGeocodeSingle, geocodeCityCandidates
} from './data-client.js';
import { tx, tRoadNote } from './locale-runtime.js';

/** UI-bound localized string: zh / en stay inline (byte-identical); ja / ko / zh-Hans resolve from native packs */
const tl = (key, vars, zhStr, enStr) => tx(getLang(), key, vars, zhStr, enStr);

const {
  ENGINE_VERSION, SUPPORTED_LOCALES, LOCALE_META, normalizeLang, padLatinInZh, parseMetNorwayHourly12,
  detectDefaultLang, getLang, setLang, isEn, escapeHtml, tSky, tDirLabel, tGrade,
  isInNordicMetBox, getZoneParts, matchKnownCity, hasCjkChars, resolveCityDisplayName,
  parseUrlLocation, buildShareUrl, computeSolarElevation, computeDistanceKm, computeEffectiveCloud,
  computeDarkWindow, getMoonState, computeViewingGeometry, computeAuroraScore,
  computeMLT, explainAuroraScore, summarize3NightOutlook, evaluateVerdict,
  isCorridorHazard, isAuroraWorthViewing, synthesizeTonightAction, summarizeEnergyTrend, summarizeCompass,
  shouldTriggerAuroraAlert, evaluateAlertTransition, evaluateSilentGpsDecision, utcTagToLocalHM, estimateUrbanSkyglow,
  lookupCorridorHorizon, computeWindChill, findNearestMetarStation
} = Engine;

const {
  buildSkySceneSVG, buildBzChartSVG, buildSkyWaveSVG, buildCompassRadarSVG,
  buildSkyFactorIcon, buildAuroraFactorIcon, buildMoonPhaseIcon,
  buildOutlookSkyIcon, buildSolarWindMeterHtml, buildFmiMagChartSVG
} = Charts;

// Expose pure modules on window for automated VLM / browser console inspection
window.__AURORA_SCI_TEST__ = { ...Engine, ...Charts };

const AUTO_REFRESH_MS = 5 * 60 * 1000;
const SILENT_GPS_INTERVAL_MS = 10 * 60 * 1000;

// ====== Consolidated Application State ======
const state = {
  pos: {
    name: '挪威 · Tromsø', nameEn: 'Norway · Tromsø',
    lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo',
    mode: 'manual', accuracy: null
  },
  urlHasExplicitPos: false,
  lastGpsCheckMs: 0,
  gpsSuggestion: null,
  watchlist: [],
  tripCompareMap: {},
  isComparingTrip: false,
  lastScore: null,
  lastSyncMs: 0,
  syncedAtMs: 0,
  syncPartial: false,
  lastAttemptMs: 0,
  isRefreshing: false,
  scoredHours: [],
  bestAurora: null,
  selectedHourIdx: 0,
  renderState: null,
  localizedNights3: null,
  explainState: null,
  alertEnabled: false,
  standbyOpen: false,
  standbyShiftIdx: 0,
  alertPrefs: { sensitivity: 'standard', muted: false, dim: false },
  travelMode: 'car',
  localCloudyOverride: null,
  lastHeroVm: null,
  wakeLockFailed: false,
  activeAlert: null,
  alertTransition: null,
  redModeEnabled: false,
  lastAlertMs: 0,
  wakeLockObj: null,
  audioCtx: null,
  refreshSeq: 0,
  locationSeq: 0,
  activeRefreshCtrl: null,
  camKey: 'uit',
  camUserPicked: false,
  camFullBright: false,
  windyOverlay: 'clouds',
  skyCamReqSeq: 0,
  skyCamSlowTimer: null,
  skyCamFailedKeys: new Set(),
  ovReqSeq: 0,
  ovSlowTimer: null,
  ovFailed: false,
  windyReqSeq: 0,
  windyGuardTimer: null,
  lastBestDirKey: null,
  lastBestDirPosKey: '',
  searchCandidates: [],
  activeView: 'home',
  tabScrollY: { home: 0, dir: 0, sat: 0 },
  trustTriggerEl: null,
  pickerTriggerEl: null,
  sheetHistoryPushed: false,
  toastTimer: null,
  swExpanded: false,
  swTelemetryTag: '',
  bzChartState: null,
  selectedBzIdx: -1,
  tempUnit: 'C',
  displayedScore: null,
  gpsGrantedSession: false,
  scoreAnimFrame: 0,
  bannerState: { offline: false, stormSevere: false, stormMinorTag: '', lineTip: false, gpsSuggest: false }
};

const $ = (id) => document.getElementById(id);
const setText = (id, txt) => { const el = $(id); if (el) el.textContent = txt; };
const setHtml = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };

/** Strict Banner Budget = 1 above Hero: P0 Alert > P1 Offline > P2 Severe Storm > P3 Monitor > P4 Tip/Suggest */
function syncBannerBudget() {
  const monEl = $('monitorBar');
  const offEl = $('offlineBanner');
  const stormEl = $('stormBanner');
  const lineEl = $('lineTip');
  const gpsEl = $('gpsSuggestBanner');
  let winner = null;
  if (state.activeAlert) winner = 'alert';
  else if (state.bannerState.offline) winner = 'offline';
  else if (state.bannerState.stormSevere) winner = 'storm';
  else if (state.alertEnabled) winner = 'monitor';
  else if (state.bannerState.lineTip) winner = 'line';
  else if (state.bannerState.gpsSuggest) winner = 'gps';

  if (monEl) monEl.classList.toggle('on', winner === 'alert' || winner === 'monitor');
  if (offEl) offEl.style.display = winner === 'offline' ? 'flex' : 'none';
  if (stormEl) stormEl.style.display = winner === 'storm' ? 'flex' : 'none';
  if (lineEl) lineEl.style.display = winner === 'line' ? 'flex' : 'none';
  if (gpsEl) gpsEl.style.display = winner === 'gps' ? 'flex' : 'none';
}

/** Pause background aurora GPU animation when hidden, bright, low-score, red-mode, off-tab, Wake-Lock monitor, or scrolled past Hero */
function syncAnimBatteryGuard() {
  const sc = state.lastScore;
  const pastHero = (typeof window !== 'undefined' ? (window.scrollY || 0) : 0) > 220;
  const shouldPause = Boolean(
    document.hidden ||
    !sc ||
    sc.isTooBright ||
    sc.total < 18 ||
    state.redModeEnabled ||
    state.activeView !== 'home' ||
    state.alertEnabled ||
    state.standbyOpen ||
    pastHero
  );
  document.body.classList.toggle('anim-paused', shouldPause);
}

function syncSwToggleUI() {
  const card = $('solarWindCard');
  const btn = $('swToggleBtn');
  const panel = $('swCurvePanel');
  const en = isEn();
  if (!card || !btn || !panel) return;
  card.classList.toggle('sw-expanded', state.swExpanded);
  btn.setAttribute('aria-expanded', String(state.swExpanded));
  panel.setAttribute('aria-hidden', String(!state.swExpanded));
  const collapsedTxt = tl('app.syncSwToggleUI_1', null, '查看 2 小時能量曲線', 'View 2h energy chart');
  const expandedTxt = tl('app.syncSwToggleUI_2', null, '收起 2 小時能量曲線', 'Hide 2h energy chart');
  setText('swToggleTxt', state.swExpanded ? expandedTxt : collapsedTxt);
}

function animateScoreNumber(targetVal, numEl) {
  if (!numEl) return;
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const fromVal = Number.isFinite(state.displayedScore) ? state.displayedScore : targetVal;
  if (state.scoreAnimFrame) { cancelAnimationFrame(state.scoreAnimFrame); state.scoreAnimFrame = 0; }
  if (reduceMotion || fromVal === targetVal) {
    state.displayedScore = targetVal;
    numEl.textContent = targetVal;
    return;
  }
  const startT = performance.now();
  const dur = 320;
  const step = (nowT) => {
    const p = Math.min(1, (nowT - startT) / dur);
    const eased = 1 - Math.pow(1 - p, 3);
    const cur = Math.round(fromVal + (targetVal - fromVal) * eased);
    numEl.textContent = cur;
    if (p < 1) {
      state.scoreAnimFrame = requestAnimationFrame(step);
    } else {
      state.displayedScore = targetVal;
      state.scoreAnimFrame = 0;
    }
  };
  state.scoreAnimFrame = requestAnimationFrame(step);
}

function haptic(pattern = 8) {
  try {
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    navigator.vibrate?.(pattern);
  } catch {}
}

function getPosDisplayName(pos = state.pos) {
  return resolveCityDisplayName(pos, getLang());
}

const TOAST_DURATIONS = { info: 2800, success: 3000, warn: 4800, error: 5000, alert: 6500 };

function hideToast() {
  clearTimeout(state.toastTimer);
  $('toast')?.classList.remove('show');
}

function toast(msg, type = 'info') {
  const el = $('toast');
  if (!el) return;
  const t = TOAST_DURATIONS[type] ? type : 'info';
  el.textContent = msg;
  el.className = `toast show t-${t}`;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => el.classList.remove('show'), TOAST_DURATIONS[t]);
}

const LOCAL_CLOUDY_KEY = 'aurora_local_cloudy_v1';
const LOCAL_CLOUDY_TTL_MS = 30 * 60 * 1000;

function loadLocalCloudyOverride() {
  try {
    const raw = sessionStorage.getItem(LOCAL_CLOUDY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.posKey === 'string' && Number.isFinite(parsed.ts) && (Date.now() - parsed.ts) < LOCAL_CLOUDY_TTL_MS) {
      return { posKey: parsed.posKey, ts: parsed.ts };
    }
    sessionStorage.removeItem(LOCAL_CLOUDY_KEY);
  } catch {}
  return null;
}

function saveLocalCloudyOverride(val) {
  try {
    if (val && typeof val.posKey === 'string' && Number.isFinite(val.ts)) {
      sessionStorage.setItem(LOCAL_CLOUDY_KEY, JSON.stringify({ posKey: val.posKey, ts: val.ts }));
    } else {
      sessionStorage.removeItem(LOCAL_CLOUDY_KEY);
    }
  } catch {}
}

function clearLocalCloudyOverride() {
  state.localCloudyOverride = null;
  saveLocalCloudyOverride(null);
}

/** Keep address bar synchronized with selected city & language so copying URL always works */
function syncBrowserUrl() {
  try {
    if (typeof history !== 'undefined' && location.protocol.startsWith('http')) {
      const nextUrl = buildShareUrl(location.href, state.pos, getLang());
      if (nextUrl !== location.href) history.replaceState(history.state, '', nextUrl);
    }
  } catch {}
}

/** Repair single-language cached/GPS city names when language changes */
async function refreshLocalizedPlaceName() {
  const { lat, lon, name, nameEn, mode } = state.pos;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
  const matched = matchKnownCity(lat, lon);
  if (matched) {
    state.pos.name = matched.zh;
    state.pos.nameEn = matched.en;
    return;
  }
  const L = getLang();
  const en = L === 'en';
  const isOther = L === 'ja' || L === 'ko' || L === 'zh-Hans';
  const locKey = L === 'ja' ? 'nameJa' : (L === 'ko' ? 'nameKo' : 'nameZhHans');
  const needsEn = en && (!nameEn || hasCjkChars(nameEn));
  const needsZh = L === 'zh' && mode === 'gps' && (!name || !hasCjkChars(name));
  const needsOther = isOther && mode === 'gps' && !state.pos[locKey];
  if (!needsEn && !needsZh && !needsOther) return;
  const myLocSeq = state.locationSeq;
  const resolved = await reverseGeocodeSingle(lat, lon, L);
  if (!resolved || myLocSeq !== state.locationSeq || state.pos.lat !== lat || state.pos.lon !== lon) return;
  if (en) state.pos.nameEn = resolved;
  else if (isOther) state.pos[locKey] = resolved;
  else state.pos.name = resolved;
  renderLocationHeader();
  syncBrowserUrl();
}

// ====== Red-Light Night-Vision Mode & Language ======
function applyRedModeUI() {
  document.body.classList.toggle('red-mode', state.redModeEnabled);
  const btn = $('redBtn');
  btn?.classList.toggle('red-on', state.redModeEnabled);
  btn?.setAttribute('aria-pressed', String(state.redModeEnabled));
  const sbRed = $('sbRedBtn');
  sbRed?.setAttribute('aria-pressed', String(state.redModeEnabled));
  const railRed = $('railRedBtn');
  railRed?.classList.toggle('on', state.redModeEnabled);
  railRed?.setAttribute('aria-pressed', String(state.redModeEnabled));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', state.redModeEnabled ? '#050000' : (state.standbyOpen ? '#000000' : '#08101c'));
  syncAnimBatteryGuard();
}

function toggleRedMode() {
  state.redModeEnabled = !state.redModeEnabled;
  saveRedMode(state.redModeEnabled);
  applyRedModeUI();
  haptic(10);
  toast(state.redModeEnabled
    ? (tl('app.toggleRedMode_1', null, '已開啟紅光夜視（保護暗視力，再點一次紅光按鈕即可恢復）', 'Red night vision ON (tap Red light again to restore)'))
    : (tl('app.toggleRedMode_2', null, '已關閉紅光夜視', 'Red night vision OFF')), 'info');
}

function syncTravelModeUI() {
  const btn = $('travelModeBtn');
  if (!btn) return;
  const en = isEn();
  const isFoot = state.travelMode === 'foot';
  btn.textContent = isFoot ? (tl('app.syncTravelModeUI_1', null, '無車步行', 'On foot')) : (tl('app.syncTravelModeUI_2', null, '自駕', 'Driving'));
  btn.setAttribute('aria-pressed', isFoot ? 'true' : 'false');
  btn.title = tl('app.syncTravelModeUI_3', null, '切換自駕／無車步行建議', 'Switch between Driving and On-foot suggestions');
}

function applyStaticI18n() {
  state.tempUnit = detectTempUnit();
  syncTempUnitBtn();
  syncTravelModeUI();
  applyStaticI18nDom({
    $, en: isEn(), lang: getLang(), currentPos: state.pos, currentCamKey: state.camKey,
    hasLiveState: Boolean(state.renderState),
    onUpdateCamDayNotice: updateSkyCamDayNotice
  });
  syncNavSatLabel();
  renderDesktopRailCities();
}

const LANG_SWITCH_TOAST = {
  zh: '已切換為繁體中文', en: 'Switched to English', ja: '日本語に切り替えました',
  ko: '한국어로 전환했습니다', 'zh-Hans': '已切换为简体中文'
};

function setLangPickerOpen(which, open) {
  const pairs = which === 'rail' ? [['railLangMenu', 'railLangBtn']] : [['langPickerBar', 'langBtn']];
  for (const [menuId, btnId] of pairs) {
    const menu = $(menuId);
    if (menu) menu.hidden = !open;
    $(btnId)?.setAttribute('aria-expanded', String(Boolean(open)));
  }
}

function selectLang(code) {
  const next = normalizeLang(code, null);
  setLangPickerOpen('sheet', false);
  setLangPickerOpen('rail', false);
  if (!next || !SUPPORTED_LOCALES.includes(next)) return;
  if (next === getLang()) return;
  setLang(next);
  saveLangPref(getLang());
  applyStaticI18n();
  syncSwToggleUI();
  renderLocationHeader();
  renderMonitorBar();
  renderStandbyHud();
  renderGpsSuggestBanner();
  renderTripWatchlist();
  updateClockAndPhoto();
  if (state.renderState) renderFromState(state.renderState);
  syncBrowserUrl();
  refreshLocalizedPlaceName();
  haptic(6);
  toast(LANG_SWITCH_TOAST[getLang()] || LANG_SWITCH_TOAST.en, 'info');
}

// ====== Alerts, Persistent Monitor Bar & Audio ======
function playAuroraChime() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!state.audioCtx || state.audioCtx.state === 'closed') state.audioCtx = new AC();
    if (state.audioCtx.state === 'suspended') state.audioCtx.resume().catch(() => {});
    const ctx = state.audioCtx;
    const nowT = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, nowT + i * 0.16);
      gain.gain.setValueAtTime(0.001, nowT + i * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.16, nowT + i * 0.16 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, nowT + i * 0.16 + 0.45);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(nowT + i * 0.16);
      osc.stop(nowT + i * 0.16 + 0.5);
    });
  } catch {}
}

function renderMonitorBar() {
  const bar = $('monitorBar');
  const btn = $('alertBtn');
  if (btn) {
    btn.classList.toggle('alert-on', state.alertEnabled);
    btn.setAttribute('aria-pressed', String(state.alertEnabled));
  }
  const railBtn = $('railStandbyBtn');
  if (railBtn) {
    railBtn.classList.toggle('alert-on', state.alertEnabled);
    railBtn.setAttribute('aria-pressed', String(state.alertEnabled));
  }
  if (!bar) return;
  const en = isEn();
  if (state.activeAlert) {
    bar.className = 'monitor-bar triggered';
    bar.innerHTML = `<span class="monitor-main"><span class="monitor-pulse"></span><span>${escapeHtml(state.activeAlert.time)} · ${escapeHtml(state.activeAlert.msg)}</span></span><span class="monitor-acts"><button class="monitor-act monitor-act-hud" type="button" data-mon-act="hud">${tl('app.renderMonitorBar_1', null, '待機畫面', 'Standby')}</button><button class="monitor-act" type="button" data-mon-act="ack">${tl('app.renderMonitorBar_2', null, '知道了', 'Got it')}</button></span>`;
    syncBannerBudget();
    return;
  }
  if (state.alertEnabled) {
    bar.className = 'monitor-bar';
    const sens = state.alertPrefs?.sensitivity || 'standard';
    const thrTxt = sens === 'sensitive' ? '≥20' : (sens === 'strong' ? '≥65' : '≥40');
    const wlTag = state.wakeLockFailed
      ? (tl('app.renderMonitorBar_3', null, '（請保持螢幕常亮）', ' (keep screen awake)'))
      : '';
    const txt = tl('app.renderMonitorBar_4', { thrTxt, wlTag }, `常亮監測中 · 指數 ${thrTxt} 或爆發將響鈴${wlTag}`, `Monitor active · alerts at index ${thrTxt} or surge${wlTag}`);
    bar.innerHTML = `<span class="monitor-main"><span class="monitor-pulse"></span><span>${escapeHtml(txt)}</span></span><span class="monitor-acts"><button class="monitor-act monitor-act-hud" type="button" data-mon-act="hud">${tl('app.renderMonitorBar_5', null, '待機畫面', 'Standby')}</button><button class="monitor-act" type="button" data-mon-act="off">${tl('app.renderMonitorBar_6', null, '關閉', 'Off')}</button></span>`;
    syncBannerBudget();
    return;
  }
  bar.className = 'monitor-bar';
  bar.innerHTML = '';
  syncBannerBudget();
}

const OLED_SHIFTS = [[0, 0], [2, 1], [-1, 2], [-2, -1], [1, -2]];

function renderStandbyHud(shiftPixel = false) {
  const hud = $('standbyHud');
  if (!hud) return;
  const en = isEn();
  hud.classList.toggle('is-dim', Boolean(state.alertPrefs?.dim));
  const inner = $('standbyInner');
  if (inner && shiftPixel && state.standbyOpen) {
    state.standbyShiftIdx = (state.standbyShiftIdx + 1) % OLED_SHIFTS.length;
    const [dx, dy] = OLED_SHIFTS[state.standbyShiftIdx];
    inner.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
  }

  setText('sbLocName', getPosDisplayName(state.pos));
  const clkTxt = $('clk')?.textContent?.trim();
  if (clkTxt) setText('sbClock', clkTxt);
  const syncTxt = $('syncTime')?.textContent?.trim();
  if (syncTxt) setText('sbSyncMeta', syncTxt);

  const dimBtn = $('sbDimBtn');
  dimBtn?.setAttribute('aria-pressed', String(Boolean(state.alertPrefs?.dim)));
  const muteBtn = $('sbMuteBtn');
  if (muteBtn) {
    const isMuted = Boolean(state.alertPrefs?.muted);
    muteBtn.setAttribute('aria-pressed', String(isMuted));
    muteBtn.textContent = isMuted
      ? (tl('app.renderStandbyHud_1', null, '已靜音', 'Muted'))
      : (tl('app.renderStandbyHud_2', null, '提示音：開', 'Sound: ON'));
  }
  const activeSens = state.alertPrefs?.sensitivity || 'standard';
  document.querySelectorAll('.sb-sens-btn[data-sb-sens]').forEach(b => {
    const on = b.dataset.sbSens === activeSens;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });

  const st = state.renderState;
  const sc = st?.effSc || state.lastScore || st?.sc || null;
  const tempRaw = st?.hereHrs?.[0]?.temp;
  const tempStr = Number.isFinite(Number(tempRaw)) ? fmtTemp(Number(tempRaw)) : '';
  const vm = buildStandbyHudViewModel({
    sc,
    bal: st?.bal || null,
    bz: st?.bz ?? null,
    speed: st?.speed ?? null,
    kp: st?.kp ?? null,
    fmiMag: st?.fmiMag || null,
    goesSub: st?.goesSub || null,
    metarObs: st?.metarObs || null,
    metarFusion: st?.metarFusion || null,
    tempStr,
    heroVm: state.lastHeroVm,
    sensitivity: activeSens,
    activeAlert: state.activeAlert,
    wakeLockFailed: state.wakeLockFailed,
    noaaBlind: Boolean(st?.noaaBlind),
    localCloudyOverride: Boolean(st?.localCloudyActive),
    sunAltNow: st?.sunAltNow ?? st?.hereHrs?.[0]?.sunAlt ?? null,
    en, lang: getLang()
  });

  const statusBar = $('sbStatusBar');
  statusBar?.classList.toggle('triggered', vm.triggered);
  const statusParts = Array.isArray(vm.statusParts) && vm.statusParts.length ? vm.statusParts : [vm.statusLine];
  setHtml('sbStatusTxt', statusParts.map(seg => {
    const cls = seg.length <= 18 ? 'sb-status-seg nowrap' : 'sb-status-seg';
    return `<span class="${cls}">${escapeHtml(seg)}</span>`;
  }).join(''));
  const ackBtn = $('sbAckBtn');
  if (ackBtn) ackBtn.style.display = vm.triggered ? '' : 'none';

  const setTile = (valId, subId, tile, suffixHtml = '') => {
    const ve = $(valId);
    if (ve) {
      if (suffixHtml && tile.val && tile.val !== '--') {
        ve.innerHTML = `${escapeHtml(tile.val)}${suffixHtml}`;
      } else {
        ve.textContent = tile.val;
      }
      ve.className = `sb-tile-val sb-${tile.tone || 'muted'}`;
    }
    setText(subId, tile.sub);
  };
  setTile('sbValIndex', 'sbSubIndex', vm.tiles.index, '<span class="sb-max">/99</span>');
  setTile('sbValSky', 'sbSubSky', vm.tiles.sky);
  setTile('sbValBz', 'sbSubBz', vm.tiles.bz);
  setText('sbLblMag', vm.tiles.mag.lbl);
  setTile('sbValMag', 'sbSubMag', vm.tiles.mag);

  const dualStrip = $('sbDualStrip');
  if (dualStrip) {
    dualStrip.style.display = vm.showDualHint ? '' : 'none';
    if (vm.showDualHint) {
      setText('sbDualEyeVal', vm.eyeText);
      setText('sbDualCamVal', vm.camText);
    }
  }
}

async function openStandbyHud(triggerEl) {
  const hud = $('standbyHud');
  if (!hud) return;
  state.standbyTriggerEl = triggerEl || document.activeElement;
  closeTrustSheet('switch');
  togglePicker('switch');
  const wasOff = !state.alertEnabled;
  if (wasOff) {
    state.alertEnabled = true;
    state.wakeLockFailed = false;
    if (!state.alertPrefs?.muted) playAuroraChime();
    haptic([80, 50, 80]);
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  }
  state.standbyOpen = true;
  hud.style.display = '';
  hud.setAttribute('aria-hidden', 'false');
  document.body.classList.add('standby-open');
  pushSheetHistory();
  syncBodySheetClass();
  applyRedModeUI();
  renderMonitorBar();
  renderStandbyHud(false);
  hud.focus({ preventScroll: true });
  trackEvent('standby-hud', 'Open Standby HUD');
  if (wasOff) {
    await acquireWakeLock();
    renderMonitorBar();
    renderStandbyHud(false);
  }
}

function minimizeStandbyHud(mode) {
  const hud = $('standbyHud');
  if (!hud || !state.standbyOpen) return;
  state.standbyOpen = false;
  hud.style.display = 'none';
  hud.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('standby-open');
  syncBodySheetClass();
  applyRedModeUI();
  renderMonitorBar();
  if (mode !== 'pop') {
    popSheetHistoryIfIdle();
    state.standbyTriggerEl?.focus?.();
  }
  haptic(6);
}

async function stopMonitorAndStandby() {
  const wasHudOpen = state.standbyOpen;
  state.alertEnabled = false;
  state.wakeLockFailed = false;
  state.activeAlert = null;
  state.alertTransition = null;
  state.lastAlertMs = 0;
  if (wasHudOpen) {
    const hud = $('standbyHud');
    state.standbyOpen = false;
    if (hud) { hud.style.display = 'none'; hud.setAttribute('aria-hidden', 'true'); }
    document.body.classList.remove('standby-open');
    syncBodySheetClass();
  }
  try { if (state.wakeLockObj && !state.wakeLockObj.released) { await state.wakeLockObj.release(); } } catch {}
  state.wakeLockObj = null;
  applyRedModeUI();
  renderMonitorBar();
  if (wasHudOpen) {
    popSheetHistoryIfIdle();
    state.standbyTriggerEl?.focus?.();
  }
  haptic(8);
  toast(tl('app.stopMonitorAndStandby_1', null, '已關閉待機監測', 'Standby monitor turned off'), 'info');
}

function setAlertSensitivity(level) {
  const clean = (level === 'sensitive' || level === 'strong') ? level : 'standard';
  state.alertPrefs = { ...state.alertPrefs, sensitivity: clean };
  saveAlertPrefs(state.alertPrefs);
  if (state.activeAlert && state.renderState) {
    const st = state.renderState;
    const sc = st.effSc || state.lastScore || st.sc;
    const check = shouldTriggerAuroraAlert({ sc, goesSub: st.goesSub, fmiMag: st.fmiMag, scNext: st.scNext, bal: st.bal, sensitivity: clean });
    if (!check.fire) {
      state.activeAlert = null;
      state.alertTransition = {
        armed: true,
        lastAlertMs: state.alertTransition?.lastAlertMs || 0,
        lastSeverity: 0,
        lastScore: 0,
        active: false
      };
    }
  }
  renderMonitorBar();
  renderStandbyHud(false);
  haptic(6);
}

function toggleStandbyMute() {
  state.alertPrefs = { ...state.alertPrefs, muted: !state.alertPrefs.muted };
  saveAlertPrefs(state.alertPrefs);
  renderStandbyHud(false);
  haptic(6);
}

function toggleStandbyDim() {
  state.alertPrefs = { ...state.alertPrefs, dim: !state.alertPrefs.dim };
  saveAlertPrefs(state.alertPrefs);
  renderStandbyHud(false);
  haptic(6);
}

function testStandbyChime() {
  playAuroraChime();
  haptic([120, 70, 120]);
  toast(tl('app.testStandbyChime_1', null, '已播放測試提示音與震動', 'Test chime played'), 'info');
}

async function acquireWakeLock() {
  if (!state.alertEnabled) return;
  if (!navigator.wakeLock) {
    state.wakeLockFailed = true;
    renderMonitorBar();
    renderStandbyHud(false);
    return;
  }
  if (state.wakeLockObj && !state.wakeLockObj.released) return;
  try {
    const wl = await navigator.wakeLock.request('screen');
    state.wakeLockObj = wl;
    state.wakeLockFailed = false;
    wl.addEventListener?.('release', () => {
      if (state.wakeLockObj === wl) {
        state.wakeLockObj = null;
        if (state.alertEnabled && !document.hidden) {
          state.wakeLockFailed = true;
          renderMonitorBar();
          renderStandbyHud(false);
        }
      }
    });
  } catch {
    state.wakeLockObj = null;
    state.wakeLockFailed = true;
  }
  renderMonitorBar();
  renderStandbyHud(false);
}

async function toggleAlertMode(triggerEl) {
  const el = triggerEl && triggerEl.nodeType === 1 ? triggerEl : undefined;
  if (!state.alertEnabled) {
    await openStandbyHud(el);
    return;
  }
  if (!state.standbyOpen) {
    await openStandbyHud(el);
    return;
  }
  await stopMonitorAndStandby();
}

function maybeTriggerAlert(sc, goesSub, scNext, bal, pos = state.pos, fmiMag = null) {
  if (!state.alertEnabled) return;
  if (state.renderState?.noaaBlind && !fmiMag?.active && state.activeAlert && (!sc || sc.isTooBright || sc.outOfZone)) {
    state.activeAlert = null;
    state.alertTransition = { ...(state.alertTransition || {}), armed: true, active: false };
    renderMonitorBar();
    renderStandbyHud(false);
    syncBannerBudget();
  }
  if (state.renderState?.noaaBlind && !fmiMag?.active) return;
  const sensitivity = state.alertPrefs?.sensitivity || 'standard';
  const check = shouldTriggerAuroraAlert({ sc, goesSub, fmiMag, scNext, bal, sensitivity });
  const nowMs = Date.now();
  const prevState = state.alertTransition || {
    armed: true,
    lastAlertMs: state.lastAlertMs || 0,
    lastSeverity: 0,
    lastScore: 0,
    active: Boolean(state.activeAlert)
  };
  const tr = evaluateAlertTransition({ check, sc, sensitivity, prevState, nowMs });
  state.alertTransition = tr.nextState;
  if (tr.clearActive) {
    state.activeAlert = null;
    renderMonitorBar();
    renderStandbyHud(false);
    syncBannerBudget();
    return;
  }
  if (!tr.shouldNotify) return;
  state.lastAlertMs = nowMs;
  if (!state.alertPrefs?.muted) playAuroraChime();
  haptic([250, 120, 250, 120, 350]);
  const en = isEn();
  const cityLabel = getPosDisplayName(pos);
  const msgMap = {
    score: tl('app.maybeTriggerAlert_1', { cityLabel, total: sc.total }, `${cityLabel} 觀測指數 ${sc.total}/99，建議外出確認天空。`, `${cityLabel}: index ${sc.total}/99 · good time to check outside.`),
    'storm-gap': tl('app.maybeTriggerAlert_2', { auroraScore: sc.auroraScore }, `極光活動強（${sc.auroraScore}），留意雲縫。`, `Strong aurora (activity ${sc.auroraScore}) · watch for cloud gaps.`),
    substorm: tl('app.maybeTriggerAlert_3', null, '極光正在爆發，天空也有晴空空檔。', 'Aurora burst starting and the sky is opening up.'),
    incoming: tl('app.maybeTriggerAlert_4', { total: scNext?.total, v: bal?.etaMin || 45 }, `約 ${bal?.etaMin || 45} 分鐘後指數可能升到 ${scNext?.total}/99。`, `Index may rise to ${scNext?.total}/99 in about ${bal?.etaMin || 45} min.`)
  };
  const msg = msgMap[check.reason] || msgMap.score;
  const timeStr = $('clk')?.textContent || new Date().toTimeString().slice(0, 5);
  state.activeAlert = { time: timeStr, msg };
  renderMonitorBar();
  renderStandbyHud(false);
  toast(msg, 'alert');
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(tl('app.maybeTriggerAlert_5', null, '極光即時雷達提醒', 'Aurora Radar Alert'), { body: msg });
    }
  } catch {}
}

// ====== Location, Native Sheets, Tabs & All-Sky Cams ======
function loadSavedPrefs() {
  state.locationSeq++;
  setLang(detectDefaultLang());
  state.redModeEnabled = loadRedMode();
  state.alertPrefs = loadAlertPrefs();
  state.travelMode = loadTravelMode();
  state.watchlist = loadWatchlist();
  state.localCloudyOverride = loadLocalCloudyOverride();
  applyRedModeUI();
  syncTravelModeUI();
  const urlPos = parseUrlLocation(location.search);
  state.urlHasExplicitPos = Boolean(urlPos);
  if (urlPos) {
    state.pos = { ...state.pos, ...urlPos };
  } else {
    const saved = loadSavedPos();
    if (saved) state.pos = saved;
  }
  refreshLocalizedPlaceName();
  let dismissedTip = false;
  try { dismissedTip = sessionStorage.getItem('aurora_line_tip_dismissed') === '1'; } catch {}
  state.bannerState.lineTip = Boolean(!dismissedTip && /Line\/|FBAN|FBAV|Instagram|MicroMessenger/i.test(navigator.userAgent || ''));
  syncBannerBudget();
}

function syncPresetChipHighlight() {
  document.querySelectorAll('#presetChips .chip').forEach(c => {
    const plat = parseFloat(c.dataset.lat);
    const plon = parseFloat(c.dataset.lon);
    const match = Number.isFinite(plat) && Number.isFinite(plon)
      && Math.abs(plat - state.pos.lat) < 0.03 && Math.abs(plon - state.pos.lon) < 0.03;
    c.classList.toggle('on', match);
  });
  renderDesktopRailCities();
}

const RAIL_HUB_ORDER = ['Tromsø', 'Abisko', 'Rovaniemi', 'Lofoten', 'Alta', 'Reykjavik', 'Fairbanks', 'Yellowknife', 'Queenstown'];

function renderDesktopRailCities() {
  const host = $('railCities');
  if (!host) return;
  const en = isEn();
  const L = getLang();
  const locName = (p) => (en ? (p.nameEn || p.name) : (L === 'zh' ? p.name : resolveCityDisplayName(p, L)));
  const items = [];
  const seen = new Set();
  const addItem = (nameZh, nameEn, lbl, sub, lat, lon, pinned = false) => {
    const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ nameZh, nameEn, lbl, sub, lat, lon, pinned });
  };
  for (const w of (state.watchlist || [])) {
    if (!Number.isFinite(w?.lat) || !Number.isFinite(w?.lon)) continue;
    const raw = locName(w);
    const parts = String(raw).split(/\s*·\s*/);
    addItem(w.name, w.nameEn || w.name, parts.length > 1 ? parts[1] : raw, parts.length > 1 ? parts[0] : (tl('app.renderDesktopRailCities_1', null, '行程', 'Pinned')), w.lat, w.lon, true);
  }
  const chips = Array.from(document.querySelectorAll('#presetChips .chip'));
  for (const hub of RAIL_HUB_ORDER) {
    const c = chips.find(ch => (ch.dataset.lblEn || '').includes(hub));
    if (!c) continue;
    const lat = parseFloat(c.dataset.lat);
    const lon = parseFloat(c.dataset.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const full = en ? (c.dataset.en || c.dataset.lblEn) : (L === 'zh' ? (c.dataset.zh || c.dataset.lblZh) : resolveCityDisplayName({ lat, lon, name: c.dataset.zh, nameEn: c.dataset.en }, L));
    const region = String(full).split(/\s*·\s*/)[0] || '';
    const chipLbl = en ? c.dataset.lblEn : (L === 'zh' ? c.dataset.lblZh : (c.textContent || c.dataset.lblEn || '').trim());
    addItem(c.dataset.zh, c.dataset.en, chipLbl, region, lat, lon, false);
  }
  // If user selected a searched city or non-hub preset (e.g. Oslo, Kiruna, Senja), keep it visible & active at top
  const hasActive = items.some(it => Math.abs(it.lat - state.pos.lat) < 0.03 && Math.abs(it.lon - state.pos.lon) < 0.03);
  if (!hasActive && Number.isFinite(state.pos?.lat) && Number.isFinite(state.pos?.lon)) {
    const raw = locName(state.pos);
    const parts = String(raw || '').split(/\s*·\s*/);
    items.unshift({
      nameZh: state.pos.name,
      nameEn: state.pos.nameEn || state.pos.name,
      lbl: parts.length > 1 ? parts[1] : raw,
      sub: parts.length > 1 ? parts[0] : (tl('app.renderDesktopRailCities_2', null, '目前', 'Current')),
      lat: state.pos.lat,
      lon: state.pos.lon,
      pinned: false
    });
  }
  host.innerHTML = items.map((it, idx) => {
    const on = Math.abs(it.lat - state.pos.lat) < 0.03 && Math.abs(it.lon - state.pos.lon) < 0.03;
    const safeLbl = escapeHtml(it.lbl);
    const safeSub = escapeHtml(it.sub);
    return `<button class="rail-city${on ? ' on' : ''}" type="button" data-rail-idx="${idx}" data-zh="${escapeHtml(it.nameZh)}" data-en="${escapeHtml(it.nameEn)}" data-lat="${it.lat}" data-lon="${it.lon}"${on ? ' aria-current="true"' : ''}>`
      + `<span class="rail-city-name">${it.pinned ? '<span class="rail-pin" aria-hidden="true">★</span>' : ''}${safeLbl}</span>`
      + `<span class="rail-city-sub">${safeSub}</span>`
      + `</button>`;
  }).join('');
  $('railGpsBtn')?.classList.toggle('on', state.pos.mode === 'gps');
}

function pushSheetHistory() {
  try {
    if (!state.sheetHistoryPushed && typeof history !== 'undefined' && location.protocol.startsWith('http')) {
      history.pushState({ auroraSheet: true }, '', location.href);
      state.sheetHistoryPushed = true;
    }
  } catch {}
}

function popSheetHistoryIfIdle() {
  const anyOpen = $('picker')?.classList.contains('open') || $('trustSheet')?.classList.contains('open') || state.standbyOpen;
  if (!anyOpen && state.sheetHistoryPushed) {
    state.sheetHistoryPushed = false;
    try {
      if (typeof history !== 'undefined' && history.state?.auroraSheet) history.back();
    } catch {}
  }
}

function syncBodySheetClass() {
  const sheetOpen = Boolean($('picker')?.classList.contains('open') || $('trustSheet')?.classList.contains('open'));
  const modalOpen = Boolean(sheetOpen || state.standbyOpen);
  document.body.classList.toggle('sheet-open', sheetOpen);
  // Lock background landmarks with native HTML inert when any dialog or Standby HUD is open
  for (const el of [$('desktopRail'), $('appWrap'), document.querySelector('.bottom-nav')]) {
    if (el) el.inert = modalOpen;
  }
}

function togglePicker(forceClose, triggerEl, opts) {
  const p = $('picker');
  const btn = $('pickBtn');
  if (!p || !btn) return;
  const wasOpen = p.classList.contains('open');
  const open = forceClose ? false : !wasOpen;
  if (open) {
    closeTrustSheet('switch');
    state.pickerTriggerEl = triggerEl || document.activeElement;
    p.classList.add('open');
    p.setAttribute('aria-hidden', 'false');
    btn.classList.add('open');
    btn.setAttribute('aria-expanded', 'true');
    pushSheetHistory();
    syncBodySheetClass();
    haptic(6);
    if (opts?.focusSearch) {
      const inp = $('cityInput');
      inp?.focus();
      inp?.select?.();
    } else {
      p.querySelector('.sheet-panel')?.focus({ preventScroll: true });
    }
  } else if (wasOpen) {
    p.classList.remove('open');
    p.setAttribute('aria-hidden', 'true');
    btn.classList.remove('open');
    btn.setAttribute('aria-expanded', 'false');
    syncBodySheetClass();
    if (forceClose !== 'pop' && forceClose !== 'switch') {
      popSheetHistoryIfIdle();
      state.pickerTriggerEl?.focus?.();
    }
  }
}

function findNearestCamInRegion(lat, lon, region) {
  let bestKey = null;
  let minKm = Infinity;
  for (const [k, cam] of Object.entries(SKY_CAMS)) {
    if (cam.region !== region || cam.isMag || !Number.isFinite(cam.lat)) continue;
    const d = computeDistanceKm(lat, lon, cam.lat, cam.lon);
    if (Number.isFinite(d) && d < minKm) { minKm = d; bestKey = k; }
  }
  return { key: bestKey, distKm: minKm };
}

function syncSkyCamGlareUI(isDaylight) {
  const wrap = $('skyCamWrap');
  const btn = $('camBrightBtn');
  const en = isEn();
  if (!wrap || !btn) return;
  if (!isDaylight) {
    wrap.classList.remove('daylight');
    btn.style.display = 'none';
    return;
  }
  wrap.classList.toggle('daylight', !state.camFullBright);
  btn.style.display = 'inline-flex';
  btn.textContent = state.camFullBright
    ? (tl('app.syncSkyCamGlareUI_1', null, '恢復降亮', 'Dim glare'))
    : (tl('app.syncSkyCamGlareUI_2', null, '日間已調暗 · 點此看原亮度', 'Dimmed in daylight · tap for full'));
}

function updateSkyCamDayNotice(key) {
  const notice = $('camDayNotice');
  const cam = SKY_CAMS[key];
  const en = isEn();
  if (cam && Number.isFinite(cam.lat)) {
    const nowCam = new Date();
    const zCam = getZoneParts(nowCam, cam.tz || 'UTC');
    const localHM = `${zCam.hourStr}:${zCam.minStr}`;
    const camDistKm = (!cam.isMag && Number.isFinite(state.pos?.lat) && Number.isFinite(state.pos?.lon))
      ? Math.round(computeDistanceKm(state.pos.lat, state.pos.lon, cam.lat, cam.lon))
      : 0;
    const distNote = camDistKm > 50
      ? (tl('app.updateSkyCamDayNotice_1', { camDistKm }, ` · 距 ${camDistKm} km`, ` · ~${camDistKm} km`))
      : '';
    if (cam.isMag) {
      const magLbl = cam.region === 'iceland'
        ? (tl('app.updateSkyCamDayNotice_2', null, '冰島 LRV 即時地磁', 'Iceland LRV 24h magnetometer'))
        : (cam.region === 'na'
            ? (tl('app.updateSkyCamDayNotice_3', null, 'NOAA 3 小時地磁圖', 'NOAA Geospace 3h plot'))
            : (tl('app.updateSkyCamDayNotice_4', null, '北歐即時地磁圖', 'Nordic magnetometer map')));
      setText('subCam', tl('app.updateSkyCamDayNotice_5', { magLbl, localHM }, `${magLbl} · 當地 ${localHM}`, `${magLbl} · ${localHM}`));
    } else if (cam.isRoadCam) {
      const sunCam = computeSolarElevation(nowCam, cam.lat, cam.lon);
      const skyState = sunCam <= -6
        ? (tl('app.updateSkyCamDayNotice_6', null, '夜間', 'Night'))
        : (sunCam <= 0 ? (tl('app.updateSkyCamDayNotice_7', null, '暮光', 'Twilight')) : (tl('app.updateSkyCamDayNotice_8', null, '白天', 'Daylight')));
      setText('subCam', tl('app.updateSkyCamDayNotice_9', { localHM, skyState, distNote }, `當地 ${localHM} · ${skyState}公路實拍${distNote}`, `Local ${localHM} · ${skyState} road cam${distNote}`));
    } else {
      const sunCam = computeSolarElevation(nowCam, cam.lat, cam.lon);
      const skyState = sunCam <= -6
        ? (tl('app.updateSkyCamDayNotice_10', null, '黑夜', 'Dark sky'))
        : (sunCam <= 0 ? (tl('app.updateSkyCamDayNotice_11', null, '暮光', 'Twilight')) : (tl('app.updateSkyCamDayNotice_12', null, '白天', 'Daylight')));
      setText('subCam', tl('app.updateSkyCamDayNotice_13', { localHM, skyState, distNote }, `當地 ${localHM} · ${skyState}${distNote}`, `Local ${localHM} · ${skyState}${distNote}`));
    }
  }
  if (!notice) return;
  if (!cam || cam.isMag || cam.isRoadCam || !Number.isFinite(cam.lat)) {
    notice.style.display = 'none';
    syncSkyCamGlareUI(false);
    return;
  }
  const now = new Date();
  const sunAlt = computeSolarElevation(now, cam.lat, cam.lon);
  if (sunAlt <= -6) {
    notice.style.display = 'none';
    syncSkyCamGlareUI(false);
    return;
  }
  const sunStr = `${sunAlt > 0 ? '+' : ''}${sunAlt.toFixed(0)}°`;
  const dw = computeDarkWindow(now, cam.lat, cam.lon, cam.tz || 'UTC');
  const phaseZh = sunAlt < 0 ? '暮光過曝' : '白天過曝';
  const phaseEn = sunAlt < 0 ? 'Twilight glare' : 'Daylight glare';
  const nextStr = dw.state === 'twilight-wait' && dw.nextDarkHM
    ? (tl('app.updateSkyCamDayNotice_14', { nextDarkHM: dw.nextDarkHM }, `，約 ${dw.nextDarkHM} 恢復夜拍`, `; clears around ${dw.nextDarkHM}`))
    : (dw.state === 'midnight-sun'
        ? (tl('app.updateSkyCamDayNotice_15', null, '（極晝期間）', '; midnight sun'))
        : '');
  notice.style.display = 'block';
  notice.textContent = tl('app.updateSkyCamDayNotice_16', { phaseEn, sunStr, nextStr, phaseZh, phase: sunAlt < 0 ? tl('app.camGlareTwilight', null, '暮光過曝', 'Twilight glare') : tl('app.camGlareDay', null, '白天過曝', 'Daylight glare') }, `目前${phaseZh}（太陽 ${sunStr}）${nextStr}`, `${phaseEn} (sun ${sunStr})${nextStr}`);
  syncSkyCamGlareUI(true);
}

function clearSkyCamLoading() {
  if (state.skyCamSlowTimer) {
    clearTimeout(state.skyCamSlowTimer);
    state.skyCamSlowTimer = null;
  }
  $('skyCamWrap')?.classList.remove('is-loading');
}

function clearOvLoading() {
  if (state.ovSlowTimer) {
    clearTimeout(state.ovSlowTimer);
    state.ovSlowTimer = null;
  }
  $('ovationWrap')?.classList.remove('is-loading');
}

function clearWindyLoading() {
  if (state.windyGuardTimer) {
    clearTimeout(state.windyGuardTimer);
    state.windyGuardTimer = null;
  }
  $('windyWrap')?.classList.remove('is-loading');
}

function getSkyCamLabel(key, btn) {
  const chip = btn || document.querySelector(`#camChips .chip[data-cam="${key}"]`);
  const lbl = chip?.textContent?.trim();
  return lbl || key.toUpperCase();
}

function selectSkyCam(key, btn, isUser = false) {
  const cam = SKY_CAMS[key];
  if (!cam) return;
  const sameCam = state.camKey === key;
  if (isUser) {
    state.camUserPicked = true;
    haptic(6);
  }
  state.camKey = key;
  state.camFullBright = false;
  document.querySelectorAll('#camChips .chip').forEach(c => {
    c.classList.toggle('on', btn ? c === btn : c.dataset.cam === key);
  });
  const img = $('skyCamImg');
  const wrap = $('skyCamWrap');
  const en = isEn();
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const hadFailed = state.skyCamFailedKeys.has(key);
  if (img && hadFailed && sameCam && !isUser && img.style.display === 'none') {
    updateSkyCamDayNotice(key);
    return;
  }
  renderSkyCamCaption($, key, getLang());
  updateSkyCamDayNotice(key);
  if (img) {
    if (!offline) {
      const retryFailed = hadFailed;
      const bucket = retryFailed ? Date.now() : Math.floor(Date.now() / 120000);
      const nextSrc = `${cam.url}?t=${bucket}`;
      const alreadyLoaded = !retryFailed && img.complete && img.naturalWidth > 0 && img.currentSrc === nextSrc;
      const label = getSkyCamLabel(key, btn);
      const loadingTxt = cam.isMag
        ? tl('app.camLoadingMag', { label }, padLatinInZh('讀取', label, '中…'), `Loading ${label}…`)
        : tl('app.camLoadingCam', { label }, padLatinInZh('讀取', label, '實拍中…'), `Loading ${label} live cam…`);
      wrap?.classList.remove('is-unavailable');
      const prevOff = $('skyCamOfflineBox');
      if (prevOff) prevOff.style.display = 'none';
      img.style.display = '';
      if (alreadyLoaded) {
        clearSkyCamLoading();
      } else if (!retryFailed && img.src === nextSrc && wrap?.classList.contains('is-loading')) {
        setText('skyCamLoaderTxt', loadingTxt);
      } else {
        const reqSeq = ++state.skyCamReqSeq;
        state.skyCamFailedKeys.delete(key);
        if (state.skyCamSlowTimer) {
          clearTimeout(state.skyCamSlowTimer);
          state.skyCamSlowTimer = null;
        }
        setText('skyCamLoaderTxt', loadingTxt);
        wrap?.classList.add('is-loading');
        const targetSrc = img.src !== nextSrc ? nextSrc : `${cam.url}?t=${Date.now()}`;
        let autoRetried = false;
        img.onload = (e) => {
          if (state.skyCamReqSeq !== reqSeq) return;
          if (e?.isTrusted && !img.naturalWidth) return;
          state.skyCamFailedKeys.delete(key);
          clearSkyCamLoading();
          wrap?.classList.remove('is-unavailable');
          const offBox = $('skyCamOfflineBox');
          if (offBox) offBox.style.display = 'none';
          renderSkyCamCaption($, key, getLang());
          img.style.display = '';
        };
        img.onerror = () => {
          if (state.skyCamReqSeq !== reqSeq) return;
          // Silent single retry after 1.2s absorbs transient 1-min in-place PNG overwrites (e.g. UiT Skibotn)
          if (!autoRetried) {
            autoRetried = true;
            setTimeout(() => {
              if (state.skyCamReqSeq !== reqSeq) return;
              img.src = `${cam.url}?t=${Date.now()}`;
            }, 1200);
            return;
          }
          state.skyCamFailedKeys.add(key);
          clearSkyCamLoading();
          img.style.display = 'none';
          wrap?.classList.add('is-unavailable');
          const brightBtn = $('camBrightBtn');
          if (brightBtn) brightBtn.style.display = 'none';
          const noteEl = $('skyCamNote');
          if (noteEl) noteEl.style.display = 'none';
          const curEn = isEn();
          const linkHtml = cam.page
            ? ` <a class="src-link" href="${escapeHtml(cam.page)}" target="_blank" rel="noopener noreferrer">${tl('app.selectSkyCam_1', null, '開啟官方頁面 ↗', 'Official site ↗')}</a>`
            : '';
          let offBox = $('skyCamOfflineBox');
          if (!offBox && wrap) {
            offBox = document.createElement('div');
            offBox.id = 'skyCamOfflineBox';
            offBox.className = 'sat-offline-box';
            wrap.insertBefore(offBox, img);
          }
          if (offBox) {
            offBox.style.display = 'flex';
            offBox.innerHTML = `<span>${tl('app.selectSkyCam_2', null, '鏡頭暫時無畫面，可切換上方其他站點。', 'Camera feed unavailable right now; try another station above.')}</span>${linkHtml}`;
          }
          setHtml('skyCamCap', '');
        };
        img.src = targetSrc;
        state.skyCamSlowTimer = setTimeout(() => {
          if (state.skyCamReqSeq !== reqSeq || !wrap?.classList.contains('is-loading')) return;
          const curEn = isEn();
          const linkHtml = cam.page
            ? `<br><a class="src-link" href="${escapeHtml(cam.page)}" target="_blank" rel="noopener noreferrer">${tl('app.selectSkyCam_3', null, '前往天文台原頁 ↗', 'Open observatory page ↗')}</a>`
            : '';
          setHtml('skyCamLoaderTxt', tl('app.camSlow', { label: escapeHtml(label) },
            padLatinInZh('', escapeHtml(label), '回應較慢，仍在讀取中…'),
            `${escapeHtml(label)} is responding slowly, still loading…`) + linkHtml);
        }, 10000);
      }
    } else {
      clearSkyCamLoading();
      if (!img.complete || img.naturalWidth === 0) {
        img.style.display = 'none';
        wrap?.classList.add('is-unavailable');
        let offBox = $('skyCamOfflineBox');
        if (!offBox && wrap) {
          offBox = document.createElement('div');
          offBox.id = 'skyCamOfflineBox';
          offBox.className = 'sat-offline-box';
          wrap.insertBefore(offBox, img);
        }
        if (offBox) {
          offBox.style.display = 'flex';
          offBox.textContent = tl('app.selectSkyCam_4', null, '目前無網路訊號：天文台實拍鏡頭需連線載入，可先回到「總覽」查看快取預報。', 'Offline: live observatory sky cameras require a signal. Cached forecasts remain on Overview.');
        }
      }
    }
  }
}

function getActiveSkyCamRegion(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < 0) return null;
  const nearNordic = findNearestCamInRegion(lat, lon, 'nordic');
  if (nearNordic.distKm <= 650) return { region: 'nordic', key: nearNordic.key };
  const nearIceland = findNearestCamInRegion(lat, lon, 'iceland');
  if (nearIceland.distKm <= 500) return { region: 'iceland', key: nearIceland.key };
  const nearNa = findNearestCamInRegion(lat, lon, 'na');
  if (nearNa.distKm <= 1800) return { region: 'na', key: nearNa.key };
  return null;
}

function syncNavSatLabel() {
  setText('navSat', term(TERMS.nav.liveMap, getLang()));
  const hasCam = Boolean(getActiveSkyCamRegion(state.pos.lat, state.pos.lon));
  const camCard = $('skyCamCard');
  if (camCard) camCard.style.display = hasCam ? 'block' : 'none';
  const satView = $('v-sat');
  if (satView) {
    satView.classList.toggle('has-skycam', hasCam);
    satView.classList.toggle('no-skycam', !hasCam);
  }
}

function syncWindyFrame() {
  const wf = $('windyFrame');
  if (!wf) return;
  const en = isEn();
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const wfWrap = $('windyWrap') || wf.parentElement;
  let offBox = $('windyOfflineBox');
  if (offline) {
    clearWindyLoading();
    wf.style.display = 'none';
    wfWrap?.classList.add('is-offline');
    if (!offBox && wfWrap) {
      offBox = document.createElement('div');
      offBox.id = 'windyOfflineBox';
      offBox.className = 'windy-offline';
      wfWrap.appendChild(offBox);
    }
    if (offBox) {
      offBox.style.display = 'flex';
      offBox.textContent = tl('app.syncWindyFrame_1', null, '目前無網路訊號，動態雲量預報需連線載入，可先回到「總覽」查看快取預報。', 'Offline: Windy cloud forecast map requires signal. Your cached 24h forecast remains available on Overview.');
    }
  } else {
    wfWrap?.classList.remove('is-offline');
    if (offBox) offBox.style.display = 'none';
    wf.style.display = '';
    const ov = state.windyOverlay || 'clouds';
    const target = `https://embed.windy.com/embed.html?type=map&location=coordinates&metricRain=mm&metricTemp=%C2%B0C&overlay=${ov}&lat=${state.pos.lat.toFixed(3)}&lon=${state.pos.lon.toFixed(3)}&zoom=7`;
    if (wf.src !== target) {
      const reqSeq = ++state.windyReqSeq;
      if (state.windyGuardTimer) {
        clearTimeout(state.windyGuardTimer);
        state.windyGuardTimer = null;
      }
      const layerBtn = document.querySelector(`#windyLayerChips .chip[data-overlay="${ov}"]`);
      const layerLbl = layerBtn?.textContent?.trim() || 'Windy';
      setText('windyLoaderTxt', tl('app.syncWindyFrame_2', { layerLbl }, `讀取 Windy ${layerLbl}中…`, `Loading Windy ${layerLbl}…`));
      wfWrap?.classList.add('is-loading');
      wf.onload = () => {
        if (state.windyReqSeq !== reqSeq) return;
        clearWindyLoading();
      };
      wf.onerror = () => {
        if (state.windyReqSeq !== reqSeq) return;
        clearWindyLoading();
      };
      wf.src = target;
      state.windyGuardTimer = setTimeout(() => {
        if (state.windyReqSeq !== reqSeq) return;
        clearWindyLoading();
      }, 6000);
    }
  }
  document.querySelectorAll('#windyLayerChips .chip').forEach(c => {
    c.classList.toggle('on', c.dataset.overlay === (state.windyOverlay || 'clouds'));
  });
}

function selectWindyOverlay(overlay, btn) {
  const valid = ['clouds', 'lclouds', 'satellite'];
  if (!valid.includes(overlay)) return;
  state.windyOverlay = overlay;
  document.querySelectorAll('#windyLayerChips .chip').forEach(c => {
    c.classList.toggle('on', btn ? c === btn : c.dataset.overlay === overlay);
  });
  const we = $('windyExtLink');
  if (we) {
    we.href = `https://www.windy.com/${state.pos.lat.toFixed(3)}/${state.pos.lon.toFixed(3)}?${overlay},${state.pos.lat.toFixed(3)},${state.pos.lon.toFixed(3)},8`;
  }
  if ($('v-sat')?.classList.contains('on')) syncWindyFrame();
  haptic(5);
}

function syncSatTab() {
  syncNavSatLabel();
  syncWindyFrame();
  const en = isEn();
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const hemi = state.pos.lat >= 0 ? 'north' : 'south';
  const ovPageUrl = 'https://www.spaceweather.gov/products/aurora-30-minute-forecast';
  setText('ovHeading', state.pos.lat >= 0
    ? (tl('app.syncSatTab_1', null, '北半球極光範圍預報（NOAA）', 'Northern aurora forecast (NOAA)'))
    : (tl('app.syncSatTab_2', null, '南半球極光範圍預報（NOAA）', 'Southern aurora forecast (NOAA)')));
  setHtml('ovCap', `<a class="src-link" target="_blank" rel="noopener noreferrer" href="${ovPageUrl}">${tl('app.syncSatTab_3', null, '資料來源：NOAA SWPC OVATION 30 分鐘預報模型（綠色＝有極光、黃紅＝強爆發）↗', 'Source: NOAA SWPC OVATION 30-min forecast model (Green = aurora, Yellow/Red = strong) ↗')}</a>`);
  const ovImg = $('ovationImg');
  const ovWrap = $('ovationWrap');
  if (ovImg && !offline) {
    const bucket = state.ovFailed ? Date.now() : Math.floor(Date.now() / 180000);
    const nextOv = `https://services.swpc.noaa.gov/images/animations/ovation/${hemi}/latest.jpg?t=${bucket}`;
    const alreadyLoaded = !state.ovFailed && ovImg.complete && ovImg.naturalWidth > 0 && ovImg.currentSrc === nextOv;
    const ovLoadingTxt = hemi === 'north'
      ? (tl('app.syncSatTab_4', null, '讀取北半球極光範圍圖中…', 'Loading Northern aurora forecast (NOAA)…'))
      : (tl('app.syncSatTab_5', null, '讀取南半球極光範圍圖中…', 'Loading Southern aurora forecast (NOAA)…'));
    ovWrap?.classList.remove('is-unavailable');
    const prevOvOff = $('ovOfflineBox');
    if (prevOvOff) prevOvOff.style.display = 'none';
    ovImg.style.display = '';
    if (alreadyLoaded) {
      clearOvLoading();
    } else if (!state.ovFailed && ovImg.src === nextOv && ovWrap?.classList.contains('is-loading')) {
      setText('ovLoaderTxt', ovLoadingTxt);
    } else {
      const reqSeq = ++state.ovReqSeq;
      state.ovFailed = false;
      if (state.ovSlowTimer) {
        clearTimeout(state.ovSlowTimer);
        state.ovSlowTimer = null;
      }
      setText('ovLoaderTxt', ovLoadingTxt);
      ovWrap?.classList.add('is-loading');
      const targetOv = ovImg.src !== nextOv
        ? nextOv
        : `https://services.swpc.noaa.gov/images/animations/ovation/${hemi}/latest.jpg?t=${Date.now()}`;
      ovImg.onload = (e) => {
        if (state.ovReqSeq !== reqSeq) return;
        if (e?.isTrusted && !ovImg.naturalWidth) return;
        state.ovFailed = false;
        clearOvLoading();
        ovWrap?.classList.remove('is-unavailable');
        const ovOff = $('ovOfflineBox');
        if (ovOff) ovOff.style.display = 'none';
        const curEn = isEn();
        setHtml('ovCap', `<a class="src-link" target="_blank" rel="noopener noreferrer" href="${ovPageUrl}">${tl('app.syncSatTab_6', null, '資料來源：NOAA SWPC OVATION 30 分鐘預報模型（綠色＝有極光、黃紅＝強爆發）↗', 'Source: NOAA SWPC OVATION 30-min forecast model (Green = aurora, Yellow/Red = strong) ↗')}</a>`);
        ovImg.style.display = '';
      };
      ovImg.onerror = () => {
        if (state.ovReqSeq !== reqSeq) return;
        state.ovFailed = true;
        clearOvLoading();
        ovImg.style.display = 'none';
        ovWrap?.classList.add('is-unavailable');
        const curEn = isEn();
        const linkHtml = `<a class="src-link" href="${ovPageUrl}" target="_blank" rel="noopener noreferrer">${tl('app.syncSatTab_7', null, '查看 NOAA 原圖 ↗', 'NOAA OVATION ↗')}</a>`;
        let ovOff = $('ovOfflineBox');
        if (!ovOff && ovWrap) {
          ovOff = document.createElement('div');
          ovOff.id = 'ovOfflineBox';
          ovOff.className = 'sat-offline-box';
          ovWrap.insertBefore(ovOff, ovImg);
        }
        if (ovOff) {
          ovOff.style.display = 'flex';
          ovOff.innerHTML = `<span>${tl('app.syncSatTab_8', null, 'NOAA 極光範圍預報圖暫時無法載入，請稍後重試。', 'NOAA OVATION map temporarily unavailable · refresh shortly to retry.')}</span> ${linkHtml}`;
        }
        setHtml('ovCap', (tl('app.syncSatTab_9', null, 'NOAA 極光範圍預報圖暫時無法載入，請稍後重新整理。', 'NOAA OVATION forecast map temporarily unavailable; refresh shortly to retry.'))
          + ` ${linkHtml}`);
      };
      ovImg.src = targetOv;
      state.ovSlowTimer = setTimeout(() => {
        if (state.ovReqSeq !== reqSeq || !ovWrap?.classList.contains('is-loading')) return;
        const curEn = isEn();
        const linkHtml = `<br><a class="src-link" href="${ovPageUrl}" target="_blank" rel="noopener noreferrer">${tl('app.syncSatTab_10', null, '前往 NOAA 原頁 ↗', 'Open NOAA OVATION page ↗')}</a>`;
        setHtml('ovLoaderTxt', (tl('app.syncSatTab_11', null, 'NOAA 極光圖回應較慢，仍在讀取中…', 'NOAA OVATION is responding slowly, still loading…')) + linkHtml);
      }, 10000);
    }
  } else if (ovImg && offline) {
    clearOvLoading();
    if (!ovImg.complete || ovImg.naturalWidth === 0) {
      ovImg.style.display = 'none';
      ovWrap?.classList.add('is-unavailable');
      let ovOff = $('ovOfflineBox');
      if (!ovOff && ovWrap) {
        ovOff = document.createElement('div');
        ovOff.id = 'ovOfflineBox';
        ovOff.className = 'sat-offline-box';
        ovWrap.insertBefore(ovOff, ovImg);
      }
      if (ovOff) {
        ovOff.style.display = 'flex';
        ovOff.textContent = tl('app.syncSatTab_12', null, '目前無網路訊號：NOAA 極光範圍預報圖需連線載入。', 'Offline: NOAA OVATION forecast map requires a signal.');
      }
    }
  }

  const camCard = $('skyCamCard');
  const activeCam = getActiveSkyCamRegion(state.pos.lat, state.pos.lon);
  const activeRegion = activeCam?.region || null;
  const nearestKey = activeCam?.key || null;

  if (camCard) camCard.style.display = activeRegion ? 'block' : 'none';
  if (activeRegion) {
    setText('h2Cam', activeRegion === 'na'
      ? (tl('app.syncSatTab_13', null, '北美即時天空實拍', 'North America live sky cams'))
      : (activeRegion === 'iceland'
          ? (tl('app.syncSatTab_14', null, '冰島即時天空實拍', 'Iceland live sky cams'))
          : (tl('app.syncSatTab_15', null, '北歐即時天空實拍', 'Nordic live sky cams'))));
    document.querySelectorAll('#camChips .chip').forEach(c => {
      c.style.display = c.dataset.region === activeRegion ? '' : 'none';
    });
    if (!state.camUserPicked || SKY_CAMS[state.camKey]?.region !== activeRegion) {
      state.camKey = nearestKey;
      state.camUserPicked = false;
    }
    selectSkyCam(state.camKey);
  }
}

function switchView(name, btn) {
  if (!name || !$('v-' + name)) return;
  if (state.activeView === name) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  state.tabScrollY[state.activeView] = window.scrollY || 0;
  state.activeView = name;
  document.querySelectorAll('.view').forEach(v => v.classList.remove('on'));
  document.querySelectorAll('.nav-btn, .rail-nav-btn').forEach(b => {
    b.classList.remove('on');
    b.removeAttribute('aria-current');
  });
  $('v-' + name)?.classList.add('on');
  const navBtn = document.querySelector(`.bottom-nav .nav-btn[data-view="${name}"]`);
  navBtn?.classList.add('on');
  navBtn?.setAttribute('aria-current', 'page');
  const railBtn = document.querySelector(`#desktopRail .rail-nav-btn[data-view="${name}"]`);
  railBtn?.classList.add('on');
  railBtn?.setAttribute('aria-current', 'page');
  if (name === 'sat') syncSatTab();
  if (name === 'dir' || name === 'sat') trackEvent(`tab/${name}`, `Tab: ${name}`, { once: true });
  haptic(6);
  const targetY = state.tabScrollY[name] || 0;
  window.scrollTo({ top: targetY, behavior: 'auto' });
  syncAnimBatteryGuard();
}

function renderLocationHeader() {
  const en = isEn();
  setText('locName', getPosDisplayName());
  // Location source uses the universal "my location" arrow (Apple Weather / Google Maps convention) instead of a
  // colour-only dot: arrow + "My location" = GPS, no arrow = picked city, explicit text when GPS failed.
  const isGps = state.pos.mode === 'gps';
  const isGpsErr = state.pos.mode === 'gps-err';
  const arrow = $('gpsDot');
  if (arrow) arrow.hidden = !isGps;
  $('gpsBtn')?.classList.toggle('gps-live', isGps);
  const tzResolved = Boolean(state.pos.tz && state.pos.tz !== 'auto' && state.pos.tz !== 'UTC');
  const clkLbl = $('clkLbl');
  if (clkLbl) {
    clkLbl.textContent = isGps
      ? ''
      : (isGpsErr ? (tl('app.renderLocationHeader_1', null, '⚠ 定位失敗', '⚠ Location failed')) : (tzResolved ? (tl('app.renderLocationHeader_2', null, '當地', 'Local')) : 'UTC'));
    clkLbl.style.display = clkLbl.textContent ? '' : 'none';
    clkLbl.classList.toggle('loc-err', isGpsErr);
  }
  const pick = $('pickBtn');
  if (pick) {
    const src = isGps ? (tl('app.renderLocationHeader_3', null, '目前位置', 'My location')) : (isGpsErr ? (tl('app.renderLocationHeader_4', null, '定位失敗，目前顯示', 'Location failed, showing')) : (tl('app.renderLocationHeader_5', null, '手動選擇地點', 'Selected place')));
    pick.setAttribute('aria-label', `${src}: ${getPosDisplayName()}. ${tl('app.renderLocationHeader_6', null, '點選切換地點', 'Tap to change')}`);
  }

  syncPresetChipHighlight();
  renderTripWatchlist();
  syncNavSatLabel();
  renderTrustStatGrid($, state.pos, getLang());
  const windyUrl = `https://www.windy.com/${state.pos.lat.toFixed(3)}/${state.pos.lon.toFixed(3)}?clouds,${state.pos.lat.toFixed(3)},${state.pos.lon.toFixed(3)},8`;
  const yrUrl = `https://www.yr.no/en/forecast/daily-table/${state.pos.lat.toFixed(3)},${state.pos.lon.toFixed(3)}`;
  const we = $('windyExtLink');
  if (we) we.href = windyUrl;
  const pm = $('pMet');
  if (pm) pm.href = isInNordicMetBox(state.pos.lat, state.pos.lon) ? yrUrl : windyUrl;
  if ($('v-sat')?.classList.contains('on')) syncSatTab();
  savePos(state.pos);
}

// Relative freshness ("Updated 6 min ago") instead of repeating the clock time next to the clock
function renderSyncAge() {
  const el = $('syncTime');
  if (!el || !state.syncedAtMs) return;
  const en = isEn();
  const mins = Math.max(0, Math.floor((Date.now() - state.syncedAtMs) / 60000));
  const fresh = mins < 1
    ? (tl('app.renderSyncAge_1', null, '剛剛更新', 'Updated just now'))
    : (mins < 60
        ? (tl('app.renderSyncAge_2', { mins }, `${mins} 分鐘前更新`, `Updated ${mins} min ago`))
        : (tl('app.renderSyncAge_3', { v: Math.floor(mins / 60) }, `${Math.floor(mins / 60)} 小時前更新`, `Updated ${Math.floor(mins / 60)} h ago`)));
  el.textContent = state.syncPartial ? (tl('app.renderSyncAge_4', { fresh }, `${fresh}（部分資料）`, `${fresh} (partial)`)) : fresh;
  el.style.color = mins >= 25 ? 'var(--amber)' : '';
}

function updateClockAndPhoto() {
  const now = new Date();
  try {
    const z = getZoneParts(now, state.pos.tz);
    const hm = `${z.hourStr}:${z.minStr}`;
    setText('clk', hm);
    if (state.standbyOpen) setText('sbClock', hm);
  } catch {}
  renderSyncAge();
  if (state.standbyOpen) {
    const syncTxt = $('syncTime')?.textContent?.trim();
    if (syncTxt) setText('sbSyncMeta', syncTxt);
  }
  return getMoonState(now, state.pos.lat, state.pos.lon);
}

// ====== Gauges, Charts & State Rendering ======
// Unified color semantics: Green (Excellent ≥65), Emerald (Good 40–64), Amber (Fair 18–39), Muted (Low/Cloudy), Red (Danger/Hazard ONLY), Blue (Daylight/Env ONLY)
const barColor = (pct) => (pct >= 65 ? 'var(--green)' : pct >= 35 ? 'var(--amber)' : 'var(--muted)');
const tierColor = (score) => (score >= 65 ? 'var(--green)' : score >= 40 ? 'var(--good)' : score >= 18 ? 'var(--amber)' : 'var(--muted)');
function scoreTierWord(score, isDay, en) {
  if (isDay) return term(TERMS.status.tooBright, getLang());
  if (score >= 65) return term(TERMS.tier.excellent, getLang());
  if (score >= 40) return term(TERMS.tier.good, getLang());
  if (score >= 18) return term(TERMS.tier.fair, getLang());
  return term(TERMS.tier.low, getLang());
}
function scoreCssColor(hex) {
  if (hex === '#34f0b0' || hex === '#2ed39e') return 'var(--green)';
  if (hex === '#25b88a') return 'var(--good)';
  if (hex === '#ffcf5c' || hex === '#f4c350') return 'var(--amber)';
  if (hex === '#66bdff' || hex === '#64b2ff') return 'var(--blue)';
  if (hex === '#8b94a5') return 'var(--muted)';
  return 'var(--red)';
}
// Temperature unit: auto °F for Fahrenheit regions (US, Liberia, Bahamas, Belize, Cayman, Palau, Micronesia, Marshall Is.), else °C; user override persisted
const TEMP_UNIT_KEY = 'aurora_temp_unit';
const F_REGION_RE = /-(US|LR|BS|BZ|KY|PW|FM|MH)\b/i;
function detectTempUnit() {
  try {
    const saved = localStorage.getItem(TEMP_UNIT_KEY);
    if (saved === 'C' || saved === 'F') return saved;
  } catch {}
  if (!isEn()) return 'C';
  const nav = (typeof navigator !== 'undefined' && navigator.language) || '';
  return F_REGION_RE.test(nav) ? 'F' : 'C';
}
const fmtTemp = (t) => {
  if (t === null || t === undefined || !Number.isFinite(Number(t))) return '--';
  if (state.tempUnit === 'F') return `${Math.round(Number(t) * 9 / 5 + 32) || 0}°F`;
  const n = Math.round(Number(t)) || 0;
  return `${n}°C`;
};
function syncTempUnitBtn() {
  const isF = state.tempUnit === 'F';
  const lbl = tl('app.syncTempUnitBtn_1', { v: isF ? 'Fahrenheit' : 'Celsius', v2: isF ? '華氏 °F' : '攝氏 °C', unit: isF ? tl('app.unitF', null, '華氏 °F', 'Fahrenheit') : tl('app.unitC', null, '攝氏 °C', 'Celsius') }, `溫度單位：${isF ? '華氏 °F' : '攝氏 °C'}`, `Temperature unit: ${isF ? 'Fahrenheit' : 'Celsius'}`);
  const unitBtn = $('unitBtn');
  if (unitBtn) {
    unitBtn.querySelector('[data-unit="C"]')?.classList.toggle('u-on', !isF);
    unitBtn.querySelector('[data-unit="F"]')?.classList.toggle('u-on', isF);
    unitBtn.setAttribute('aria-label', lbl);
    unitBtn.title = lbl;
  }
  const railUnitBtn = $('railUnitBtn');
  if (railUnitBtn) {
    railUnitBtn.innerHTML = `<span class="${isF ? '' : 'u-on'}">°C</span><span class="u-sep">/</span><span class="${isF ? 'u-on' : ''}">°F</span>`;
    railUnitBtn.setAttribute('aria-label', lbl);
    railUnitBtn.title = lbl;
  }
}
function toggleTempUnit() {
  state.tempUnit = state.tempUnit === 'F' ? 'C' : 'F';
  try { localStorage.setItem(TEMP_UNIT_KEY, state.tempUnit); } catch {}
  syncTempUnitBtn();
  haptic(6);
  if (state.renderState) renderFromState(state.renderState);
}

function auroraStrengthWord(auroraScore, en) {
  const a = Number(auroraScore) || 0;
  if (a >= 75) return tl('app.auroraStrengthWord_1', null, '極強', 'Very strong');
  if (a >= 50) return tl('app.auroraStrengthWord_2', null, '強', 'Strong');
  if (a >= 25) return tl('app.auroraStrengthWord_3', null, '中等', 'Moderate');
  return tl('app.auroraStrengthWord_4', null, '偏弱', 'Quiet');
}

function renderGauge(sc, details) {
  state.lastScore = sc;
  syncAnimBatteryGuard();
  const en = isEn();
  const noaaBlind = Boolean(details?.noaaBlind) && !sc.isTooBright && !sc.outOfZone;
  const localCloudy = Boolean(details?.localCloudyOverride) && !sc.isTooBright && !sc.outOfZone;
  const ringCol = sc.isTooBright
    ? 'var(--blue)'
    : (sc.outOfZone ? 'var(--muted)' : ((noaaBlind || localCloudy) ? 'var(--amber)' : tierColor(sc.total)));
  const numEl = $('ringNum');
  if (numEl) {
    if (noaaBlind) {
      if (state.scoreAnimFrame) { cancelAnimationFrame(state.scoreAnimFrame); state.scoreAnimFrame = 0; }
      state.displayedScore = null;
      numEl.textContent = '--';
      numEl.style.color = 'var(--amber)';
    } else if (localCloudy) {
      if (state.scoreAnimFrame) { cancelAnimationFrame(state.scoreAnimFrame); state.scoreAnimFrame = 0; }
      state.displayedScore = sc.total;
      numEl.textContent = sc.total;
      numEl.style.color = 'var(--amber)';
    } else {
      animateScoreNumber(sc.total, numEl);
      numEl.style.color = '';
    }
  }
  const maxEl = $('ringMax');
  if (maxEl) maxEl.style.display = noaaBlind ? 'none' : '';
  const tierEl = $('ringTier');
  if (tierEl) {
    let tierTxt = '';
    if (noaaBlind) {
      tierTxt = tl('app.renderGauge_1', null, '· 離線', '· Offline');
    } else if (sc.isTooBright) {
      const isTw = Number.isFinite(details?.sunAltNow) && details.sunAltNow < 0;
      tierTxt = isTw ? (tl('app.renderGauge_2', null, '· 暮光', '· Twilight')) : (tl('app.renderGauge_3', null, '· 天亮', '· Bright'));
    } else if (sc.outOfZone === 'low-lat') {
      tierTxt = tl('app.renderGauge_4', null, '· 低緯', '· Low lat');
    } else if (localCloudy) {
      tierTxt = tl('app.renderGauge_5', null, '· 陰天', '· Cloudy');
    } else if (sc.total >= 65) {
      tierTxt = `· ${term(TERMS.tier.excellent, getLang())}`;
    } else if (sc.total >= 40) {
      tierTxt = `· ${term(TERMS.tier.goodShort, getLang())}`;
    } else if (sc.total >= 18) {
      tierTxt = `· ${term(TERMS.tier.fair, getLang())}`;
    } else {
      tierTxt = `· ${term(TERMS.tier.low, getLang())}`;
    }
    tierEl.textContent = tierTxt;
  }
  const grEl = $('ringGrade');
  if (grEl) {
    grEl.textContent = noaaBlind
      ? (tl('app.renderGauge_6', null, 'NOAA 離線', 'NOAA Offline'))
      : (localCloudy ? (tl('app.renderGauge_7', null, '現場陰天', 'Cloudy Here')) : tGrade(sc.grade).replace(/^[^\p{L}\p{N}]+\s*/u, ''));
    grEl.style.color = ringCol;
  }

  const valCol = (pct, forceC) => forceC || (pct >= 65 ? 'var(--text)' : (pct >= 35 ? 'var(--amber)' : 'var(--muted)'));
  const setFactor = (vid, sid, pct, valHtml, subHtml, forceC) => {
    const ve = $(vid);
    if (ve) { ve.innerHTML = valHtml; ve.style.color = valCol(pct, forceC); }
    setHtml(sid, subHtml);
  };
  const skyRange = (!localCloudy && !sc.isTooBright && !sc.outOfZone && details?.skyRange) ? details.skyRange : null;
  const skyEl = $('fSkyVal');
  if (skyEl) skyEl.classList.toggle('is-range', Boolean(skyRange));
  const skyValHtml = localCloudy
    ? escapeHtml(tl('app.renderGauge_8', null, '現場陰天', 'Cloudy'))
    : (skyRange
        ? `${skyRange.lo}–${skyRange.hi}<span class="f-unit">%</span>`
        : `${sc.skyScore}<span class="f-unit">%</span>`);
  const skyForceCol = localCloudy ? 'var(--amber)' : (skyRange ? 'var(--amber)' : null);
  setFactor('fSkyVal', 'fSkySub', sc.skyScore, skyValHtml, details.skySubHtml ?? escapeHtml(details.skySub || ''), skyForceCol);
  setFactor(
    'fAurVal', 'fAurSub', sc.auroraScore,
    noaaBlind ? escapeHtml(tl('app.renderGauge_9', null, '離線', 'Offline')) : escapeHtml(auroraStrengthWord(sc.auroraScore, en)),
    details.aurSubHtml ?? escapeHtml(details.aurSub || ''),
    noaaBlind ? 'var(--amber)' : null
  );
  const isTwilightBright = Boolean(details.isTooBright && Number.isFinite(details.sunAltNow) && details.sunAltNow < 0);
  const darkValHtml = details.isTooBright
    ? escapeHtml(isTwilightBright ? (tl('app.renderGauge_10', null, '暮光過亮', 'Twilight')) : term(TERMS.status.tooBright, getLang()))
    : `${sc.darkScore}<span class="f-unit">%</span>`;
  setFactor('fDarkVal', 'fDarkSub', sc.darkScore, darkValHtml, details.darkSubHtml ?? escapeHtml(details.darkSub || ''), details.isTooBright ? 'var(--blue)' : null);

  setHtml('fSkyIco', buildSkyFactorIcon(localCloudy ? 8 : sc.skyScore, details.isTooBright));
  setHtml('fAurIco', buildAuroraFactorIcon(sc.auroraScore));
  setHtml('fDarkIco', buildMoonPhaseIcon({
    pct: details.moon?.pct ?? 0,
    up: Boolean(details.moon?.up),
    waxing: details.moon?.waxing !== false,
    isTooBright: Boolean(details.isTooBright)
  }));
}

function getVisibleHours() {
  if (!state.scoredHours.length) return [];
  // Fixed 24h horizon: always covers the whole upcoming night regardless of when the app is opened
  return state.scoredHours.slice(0, 24);
}

function pickBestInSlice(slice) {
  let best = null;
  for (const h of slice) {
    if (!h || h.isDay) continue;
    if (!best || h.score > best.score || (h.score === best.score && h.block < best.block)) best = h;
  }
  return best;
}

function isNextNightHour(h) {
  if (!h || !state.scoredHours.length) return false;
  const firstHrNum = parseInt(String(state.scoredHours[0]?.time || '12'), 10);
  const activeNightKey = (Number.isFinite(firstHrNum) && firstHrNum >= 6 && state.scoredHours[0]?.localDate)
    ? state.scoredHours[0].localDate
    : (state.scoredHours.find(x => x && !x.isDay)?.nightKey || state.scoredHours[0]?.nightKey || null);
  return Boolean(h.nightKey && activeNightKey && h.nightKey > activeNightKey);
}

function isNextCalendarDayHour(h) {
  const firstDate = state.scoredHours[0]?.localDate;
  return Boolean(firstDate && h?.localDate && h.localDate !== firstDate);
}

function formatHourLabel(h, en) {
  const t = escapeHtml(h?.time || '');
  if (!h) return t;
  if (!h.isDay && isNextNightHour(h)) return tl('app.formatHourLabel_1', { t }, `明晚 ${t}`, `Tomorrow night ${t}`);
  if (h.isDay && isNextCalendarDayHour(h)) return tl('app.formatHourLabel_2', { t }, `明天 ${t}`, `Tomorrow ${t}`);
  return t;
}

function renderWaveCard(focusBest = false) {
  const en = isEn();
  const vis = getVisibleHours();
  if (!vis.length) return;
  const chartBox = $('skyWaveChart')?.parentElement;
  if (chartBox) chartBox.style.display = '';
  const steppers = $('hrPrevBtn')?.parentElement;
  if (steppers) steppers.style.display = '';
  const outZoneKind = state.lastScore?.outOfZone || null;
  const isOutOfZone = Boolean(outZoneKind) && vis.every(h => !h || h.isDay || h.outOfZone || h.score === 0);
  const bestInVis = isOutOfZone ? null : pickBestInSlice(vis);
  const bestTimeLbl = bestInVis ? formatHourLabel(bestInVis, en) : '';
  const bestIsNextNight = bestInVis ? isNextNightHour(bestInVis) : false;
  const dirs = state.renderState?.effDirResults || state.renderState?.dirResults;
  const worthChase = state.renderState?.compassOpts ? Boolean(state.renderState.compassOpts.auroraWorthViewing) : true;
  const compassGood = worthChase && (!Array.isArray(dirs) || dirs.length < 2 || Boolean(summarizeCompass(dirs, getLang(), state.renderState?.compassOpts)?.good));
  const bestText = formatWavePeakSummary({
    vis, bestInVis, outZoneKind, isOutOfZone, bestTimeLbl, bestIsNextNight, compassGood,
    darkState: state.renderState?.darkWinState || null,
    noaaBlind: Boolean(state.renderState?.noaaBlind),
    en, lang: getLang()
  });
  const hb = $('homeBest');
  if (hb) {
    hb.className = 'wave-peak';
    hb.innerHTML = bestText;
  }
  let targetIdx = state.selectedHourIdx;
  if (focusBest || targetIdx < 0 || targetIdx >= vis.length) {
    const bIdx = bestInVis
      ? vis.findIndex(h => (Number.isFinite(bestInVis.dtMs) && Number.isFinite(h.dtMs)) ? h.dtMs === bestInVis.dtMs : h.time === bestInVis.time)
      : 0;
    targetIdx = bIdx >= 0 ? bIdx : 0;
  }
  selectForecastHour(targetIdx);
}

function selectForecastHour(idx) {
  const vis = getVisibleHours();
  if (!vis.length || idx < 0 || idx >= vis.length) return;
  state.selectedHourIdx = idx;
  const en = isEn();
  const h = vis[idx];
  const isOutOfZone = Boolean(state.lastScore?.outOfZone) && vis.every(x => !x || x.isDay || x.outOfZone || x.score === 0);
  const bestInVis = isOutOfZone ? null : pickBestInSlice(vis);
  setHtml('skyWaveChart', buildSkyWaveSVG(vis, bestInVis, idx, getLang()));
  const det = formatHourScrubDetail({
    h, idx,
    tStr: formatHourLabel(h, en),
    lastScore: state.lastScore,
    fmtTempFn: fmtTemp,
    tierWord: scoreTierWord(h.score, h.isDay, en),
    scCol: h.isDay ? 'var(--blue)' : tierColor(h.score),
    noaaBlind: Boolean(state.renderState?.noaaBlind),
    localCloudyActive: Boolean(state.renderState?.localCloudyActive),
    en, lang: getLang()
  });
  setHtml('hourDetail', det.html);
  const prevBtn = $('hrPrevBtn'), nextBtn = $('hrNextBtn');
  if (prevBtn) prevBtn.disabled = idx <= 0;
  if (nextBtn) nextBtn.disabled = idx >= vis.length - 1;
}

const MON_SHORT_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// zh / ja / ko / zh-Hans: compact numeric M/D (avoids ko-KR "11. 26." trailing dot); en follows reader locale (never US-only 11/26)
function fmtMonthDay(iso, langOrEn) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return '';
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const isEnLocale = langOrEn === true || langOrEn === 'en';
  if (!isEnLocale) return `${mo}/${d}`;
  const nav = (typeof navigator !== 'undefined' && navigator.language) || '';
  const loc = /^en/i.test(nav) ? nav : 'en-GB';
  try {
    return new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y, mo - 1, d)));
  } catch { return `${d} ${MON_SHORT_EN[mo - 1]}`; }
}

function renderStormBanner(scales, noaaAlert, outOfZone = null, liveCtx = null) {
  const el = $('stormBanner');
  state.bannerState.stormSevere = false;
  state.bannerState.stormMinorTag = '';
  if (!el) return null;
  if (outOfZone === 'low-lat') {
    syncBannerBudget();
    return null;
  }
  const ev = resolveStormEvent({
    scales,
    noaaAlert,
    liveKp: liveCtx?.liveKp ?? null,
    effKp: liveCtx?.effKp ?? null,
    bal: liveCtx?.bal ?? null,
    fmiMag: liveCtx?.fmiMag ?? null,
    goesSub: liveCtx?.goesSub ?? null
  });
  if (!ev) {
    syncBannerBudget();
    return null;
  }
  const vm = formatStormBannerViewModel({ ev, dateStr: fmtMonthDay(ev.peakDate, isEn()), lang: getLang() });
  if (!vm.isSevere) {
    state.bannerState.stormMinorTag = vm.minorTag;
    syncBannerBudget();
    return ev;
  }
  el.className = 'storm-banner severe';
  el.innerHTML = `<span class="storm-pill">${escapeHtml(vm.pill)}</span><span class="storm-txt">${escapeHtml(vm.txt)}</span><span class="storm-arr">↗</span>`;
  state.bannerState.stormSevere = true;
  syncBannerBudget();
  return ev;
}

function fmtNightDate(n, langOrEn) {
  const isEnLocale = langOrEn === true || langOrEn === 'en';
  if (!isEnLocale || !n?.key) return n?.dateLabel || '';
  const nav = (typeof navigator !== 'undefined' && navigator.language) || '';
  const loc = /^en/i.test(nav) ? nav : 'en-GB';
  try {
    const [y, m, d] = n.key.split('-').map(Number);
    return new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
  } catch {
    return n.dateLabel || '';
  }
}

function render3NightOutlook(nights) {
  const grid = $('outlookGrid');
  if (!grid || !Array.isArray(nights)) return;
  const en = isEn();
  const isNoaaBlind = Boolean(state.renderState?.noaaBlind);
  const hasAnyForecastKp = Array.isArray(state.renderState?.kpForecast) && state.renderState.kpForecast.length > 0;
  // ★ Best is an explicit label (never a mystery fill): only the top-scoring night that reaches the unified Good tier (>=40)
  let bestIdx = -1;
  nights.forEach((n, i) => {
    if (!n || !n.scoreAvailable || n.kpAvailable === false || (isNoaaBlind && !hasAnyForecastKp) || (n.bestNightScore ?? 0) < 40) return;
    const cur = bestIdx >= 0 ? nights[bestIdx] : null;
    if (!cur || n.bestNightScore > cur.bestNightScore
      || (n.bestNightScore === cur.bestNightScore && (n.clearDarkHrs || 0) > (cur.clearDarkHrs || 0))) bestIdx = i;
  });
  grid.innerHTML = nights.map((n, i) => {
    const rowNoaaBlind = isNoaaBlind && (n.kpAvailable === false || !hasAnyForecastKp);
    const rowKpPending = !rowNoaaBlind && n.kpAvailable === false;
    const bCol = rowNoaaBlind ? 'var(--amber)' : (rowKpPending ? 'var(--muted)' : (n.badgeColor?.startsWith('#') ? scoreCssColor(n.badgeColor) : (n.badgeColor || 'var(--muted)')));
    const hasScore = Boolean(n.scoreAvailable) && !rowNoaaBlind && !rowKpPending;
    const scoreVal = Math.round(n.bestNightScore || 0);
    const dayTxt = n.dayLabel || n.label || '';
    const dateTxt = fmtNightDate(n, en);
    const { clearTxt, kpTxt: rawKpTxt, winTxt, iconClearPct } = formatOutlookRowStats({ n, idx: i, en, lang: getLang() });
    const kpTxt = rowNoaaBlind ? (tl('app.render3NightOutlook_1', null, 'NOAA 離線', 'NOAA offline')) : (rowKpPending ? (tl('app.render3NightOutlook_2', null, 'Kp 待發布', 'Kp pending')) : rawKpTxt);
    const badgeTxt = rowNoaaBlind ? (tl('app.render3NightOutlook_3', null, '僅供雲量參考', 'Clouds only')) : (rowKpPending ? (tl('app.render3NightOutlook_4', null, '待更新', 'Pending')) : n.badge);
    const gTag = n.kpAvailable !== false && n.gScale >= 1 ? ` <span class="od-g">G${n.gScale}</span>` : '';
    const isBest = i === bestIdx;
    const skyIco = buildOutlookSkyIcon({ score: scoreVal, clearPct: iconClearPct, scoreAvailable: hasScore });
    const barPct = hasScore ? Math.max(8, Math.min(100, scoreVal)) : 0;
    const barBg = hasScore && scoreVal >= 65
      ? 'linear-gradient(90deg, var(--good), var(--green))'
      : (hasScore ? bCol : 'var(--muted)');
    const rightParts = [
      (!rowNoaaBlind && !rowKpPending && winTxt) ? `<span class="nowrap">${escapeHtml(winTxt)}</span>` : '',
      `<span class="nowrap">${escapeHtml(clearTxt)}</span>`,
      `<span class="nowrap">${escapeHtml(kpTxt)}${gTag}</span>`
    ].filter(Boolean).join(' · ');
    const aria = hasScore
      ? (tl('app.render3NightOutlook_5', { dayTxt, dateTxt, scoreVal, badgeTxt, v: winTxt ? `, ${winTxt}` : '', v2: winTxt ? `，${winTxt}` : '' }, `${dayTxt} ${dateTxt}：預估觀測指數 ${scoreVal}/99，${badgeTxt}${winTxt ? `，${winTxt}` : ''}`, `${dayTxt} ${dateTxt}: forecast score ${scoreVal}/99, ${badgeTxt}${winTxt ? `, ${winTxt}` : ''}`))
      : `${dayTxt} ${dateTxt}: ${badgeTxt}`;
    return `<div class="outlook-row${isBest ? ' od-best' : ''}" role="group" aria-label="${escapeHtml(aria)}${isBest ? (tl('app.render3NightOutlook_6', null, '（最佳）', ' (best night)')) : ''}">
      <div class="od-row-top">
        <div class="od-head">
          <div class="od-day">${escapeHtml(dayTxt)}</div>
          <div class="od-date">${escapeHtml(dateTxt)}</div>
        </div>
        <div class="od-ico" aria-hidden="true">${skyIco}</div>
        <div class="od-bar" aria-hidden="true"><div class="od-bar-fill" style="width:${barPct}%;background:${barBg};"></div></div>
        <div class="od-score${hasScore ? '' : ' od-na'}" style="${hasScore ? `color:${bCol};` : ''}">${hasScore ? `${scoreVal}<span class="od-max">/99</span>` : '--'}</div>
      </div>
      <div class="od-row-sub">
        <span class="od-sub-l">${isBest ? `<span class="od-best-tag od-flag-pill">★ ${term(TERMS.best, getLang())}</span> · ` : ''}<span class="od-badge" style="color:${hasScore || rowNoaaBlind ? bCol : 'var(--muted)'};">${escapeHtml(badgeTxt)}</span></span>
        <span class="od-stat">${rightParts}</span>
      </div>
    </div>`;
  }).join('');
}

function selectBzPoint(idx) {
  const st = state.bzChartState;
  if (!st || !Array.isArray(st.series) || st.series.length < 2) return;
  const clampedIdx = Math.max(0, Math.min(st.series.length - 1, idx));
  state.selectedBzIdx = clampedIdx;
  const { series, tz, speed, bal } = st;
  const en = isEn();
  setHtml('bzChart', buildBzChartSVG(series, tz, speed, bal, getLang(), clampedIdx));

  const pt = series[clampedIdx];
  const etaMin = Number.isFinite(bal?.etaMin) ? Math.round(bal.etaMin) : Engine.computeL1EtaMin(speed);
  const tStr = utcTagToLocalHM(pt?.time_tag, tz, etaMin);
  const rawE = (bal && Array.isArray(bal.energy120) && bal.energy120.length === series.length)
    ? bal.energy120[clampedIdx]
    : Engine.bzToEnergy(pt?.bz, speed);
  const eVal = Math.max(0, Math.min(100, Math.round(Number.isFinite(rawE) ? rawE : 4)));
  const eCol = eVal >= 62 ? 'var(--green)' : eVal >= 25 ? 'var(--amber)' : 'var(--muted)';
  const eWord = eVal >= 62 ? term(TERMS.solarWind.active, getLang()) : eVal >= 25 ? term(TERMS.solarWind.building, getLang()) : term(TERMS.solarWind.low, getLang());

  const ptMs = Engine.parseUtcMs(pt?.time_tag);
  const ptArrMs = Number.isFinite(ptMs) ? ptMs + etaMin * 60000 : NaN;
  let refArrMs = Date.now();
  if (bal && Number.isInteger(bal.arrivingIdx) && bal.arrivingIdx >= 0 && bal.arrivingIdx < series.length) {
    const aMs = Engine.parseUtcMs(series[bal.arrivingIdx]?.time_tag);
    if (Number.isFinite(aMs)) refArrMs = aMs + etaMin * 60000;
  }
  const diffMin = Number.isFinite(ptArrMs) && Number.isFinite(refArrMs) ? Math.round((ptArrMs - refArrMs) / 60000) : null;
  let phaseTxt = '';
  if (diffMin !== null) {
    if (diffMin > 2) phaseTxt = tl('app.selectBzPoint_1', { diffMin }, `約 ${diffMin} 分後抵達`, `In ~${diffMin}m`);
    else if (diffMin >= -2) phaseTxt = tl('app.selectBzPoint_2', null, '正抵達地球', 'Arriving now');
    else phaseTxt = tl('app.selectBzPoint_3', null, '已抵達', 'Arrived');
  }
  const bzVal = (typeof pt?.bz === 'number' && Number.isFinite(pt.bz)) ? pt.bz : NaN;
  const bzTxt = Number.isFinite(bzVal) ? `Bz ${bzVal > 0 ? `+${bzVal.toFixed(1)}` : bzVal.toFixed(1)} nT` : '';
  const spdInt = (typeof speed === 'number' && Number.isFinite(speed)) ? Math.round(speed) : null;
  const spdTxt = spdInt !== null ? `${spdInt} km/s` : '';
  const metaTxt = [phaseTxt, bzTxt, spdTxt].filter(Boolean).join(' · ');

  setHtml('bzDetail',
    `<div class="sb-top"><strong>${escapeHtml(tStr)}</strong> <strong style="color:${eCol}">${escapeHtml(eWord)} · ${eVal}<span class="sb-unit">/100</span></strong></div><div class="sb-bot">${escapeHtml(metaTxt)}</div>`);
  const prevBtn = $('bzPrevBtn'), nextBtn = $('bzNextBtn');
  if (prevBtn) prevBtn.disabled = clampedIdx <= 0;
  if (nextBtn) nextBtn.disabled = clampedIdx >= series.length - 1;
}

function renderNoaaSection({ magSeries, chartSeries, speed, kp = null, effKp = null, goesSub, fmiMag, substormPhase, noaaScales, noaaAlert, bal, noaaOk, noaaLagMin, pos, outOfZone = null }) {
  const en = isEn();
  const tz = pos?.tz || state.pos.tz;
  const effOutOfZone = outOfZone || (
    Number.isFinite(pos?.lat) && Number.isFinite(pos?.lon) && Math.abs(Engine.computeGeomagneticLat(pos.lat, pos.lon)) < 32
      ? 'low-lat'
      : null
  );
  renderStormBanner(noaaScales, noaaAlert, effOutOfZone, { liveKp: kp, effKp, bal, fmiMag, goesSub });

  const enSum = summarizeEnergyTrend(chartSeries, speed, bal);
  const liveBz = Number.isFinite(bal?.cleanLatestBz)
    ? bal.cleanLatestBz
    : (chartSeries?.length && Number.isFinite(chartSeries[chartSeries.length - 1]?.bz) ? chartSeries[chartSeries.length - 1].bz : null);
  const etaMin = Number.isFinite(bal?.etaMin) ? Math.round(bal.etaMin) : 45;
  const spdInt = Number.isFinite(Number(speed)) ? Math.round(Number(speed)) : null;

  // Single source of truth for incoming aurora coupling energy (0..100) across badge, summary, meter & 2h curve
  const latestEnergy = (bal && Array.isArray(bal.energy120) && bal.energy120.length)
    ? bal.energy120[bal.energy120.length - 1]
    : (liveBz !== null ? Engine.bzToEnergy(liveBz, speed) : null);

  const groundBurst = Boolean(fmiMag?.active);
  const groundRecovery = Boolean(!groundBurst && substormPhase?.phase === 'recovery' && substormPhase?.groundTriggered);
  const coupledShock = Boolean(bal?.shockActive && !(liveBz !== null && liveBz > 1.5 && (latestEnergy ?? 0) < 20));
  const isBurst = Boolean(groundBurst || goesSub?.active || coupledShock);
  const isBrighten = Boolean(enSum.good || (latestEnergy !== null && latestEnergy >= 62));
  const isBuilding = Boolean(!isBrighten && latestEnergy !== null && latestEnergy >= 25);

  const bzBadge = $('bzBadge');
  if (bzBadge) {
    const leadTag = tl('app.renderNoaaSection_1', { etaMin }, `約 ${etaMin} 分後`, `~${etaMin}m`);
    if (groundBurst) {
      bzBadge.innerHTML = `${tl('app.renderNoaaSection_2', null, '即時', 'Now')} · <strong style="color:var(--green);">${tl('app.renderNoaaSection_3', null, '頭頂爆發中', 'Substorm active')}</strong>`;
      bzBadge.className = 'sw-badge sw-good';
    } else if (isBurst) {
      bzBadge.innerHTML = `${leadTag} · <strong style="color:var(--green);">${escapeHtml(term(TERMS.solarWind.strong, getLang()))}</strong>`;
      bzBadge.className = 'sw-badge sw-good';
    } else if (isBrighten) {
      bzBadge.innerHTML = `${leadTag} · <strong style="color:var(--green);">${escapeHtml(term(TERMS.solarWind.active, getLang()))}</strong>`;
      bzBadge.className = 'sw-badge sw-good';
    } else if (isBuilding) {
      bzBadge.innerHTML = `${leadTag} · <strong style="color:var(--amber);">${escapeHtml(term(TERMS.solarWind.building, getLang()))}</strong>`;
      bzBadge.className = 'sw-badge sw-warn';
    } else if (groundRecovery) {
      bzBadge.innerHTML = `${tl('app.renderNoaaSection_4', null, '即時', 'Now')} · <strong style="color:var(--amber);">${tl('app.renderNoaaSection_5', null, '餘韻持續', 'Recovery glow')}</strong>`;
      bzBadge.className = 'sw-badge sw-warn';
    } else if (enSum.raw || liveBz !== null) {
      bzBadge.innerHTML = `${leadTag} · <strong>${escapeHtml(term(TERMS.solarWind.low, getLang()))}</strong>`;
      bzBadge.className = 'sw-badge';
    } else {
      bzBadge.textContent = '';
      bzBadge.className = 'sw-badge';
    }
  }
  const eb = $('energyBanner');
  if (eb) {
    eb.className = 'sw-summary' + (isBurst || isBrighten ? ' sw-sum-good' : ((isBuilding || groundRecovery) ? ' sw-sum-warn' : ''));
    if (groundBurst) {
      eb.textContent = fmiMag?.unsigned
        ? (tl('app.renderNoaaSection_6', { stationName: fmiMag.stationName, bayDropNt: fmiMag.bayDropNt }, `英國地磁站（${fmiMag.stationName}）測得地磁擾動 ${fmiMag.bayDropNt} nT，極光活動正明顯轉強。`, `UK ground magnetometer (${fmiMag.stationName}) recorded ${fmiMag.bayDropNt} nT disturbance · geomagnetic activity elevated now.`))
        : (tl('app.renderNoaaSection_7', { stationName: fmiMag.stationName, bayDropNt: fmiMag.bayDropNt }, `當地地磁站（${fmiMag.stationName}）測得頭頂磁場驟降 ${fmiMag.bayDropNt} nT，極光正處於爆發期。`, `Local magnetometer (${fmiMag.stationName}) recorded a ${fmiMag.bayDropNt} nT overhead drop, substorm active now.`));
    } else if (goesSub?.active) {
      eb.textContent = tl('app.renderNoaaSection_8', null, '衛星偵測到磁尾能量釋放，極光可能短時間內突然變亮。', 'Sudden magnetic energy release detected; aurora may brighten quickly.');
    } else if (coupledShock) {
      eb.textContent = tl('app.renderNoaaSection_9', { etaMin }, `偵測到強太陽風波動，約 ${etaMin} 分鐘後極光可能明顯增強。`, `Strong solar wind shock arriving; aurora may burst in ~${etaMin} min.`);
    } else if (isBrighten) {
      eb.textContent = tl('app.renderNoaaSection_10', { etaMin }, `上游衛星測得強極光能量，約 ${etaMin} 分鐘內可能變亮，建議留意天空。`, `Incoming solar wind is strong; aurora may brighten in ~${etaMin} min.`);
    } else if (isBuilding) {
      eb.textContent = tl('app.renderNoaaSection_11', { etaMin }, `極光能量正在累積，未來 ${etaMin} 分鐘內有機會轉強。`, `Solar wind energy is building; aurora may strengthen within ~${etaMin} min.`);
    } else if (groundRecovery) {
      eb.textContent = tl('app.renderNoaaSection_12', { stationName: fmiMag.stationName, amp60Nt: fmiMag.amp60Nt }, `當地地磁剛有擾動（${fmiMag.stationName}），高空仍可能有餘韻極光。`, `Recent magnetic activity (${fmiMag.stationName}, ${fmiMag.amp60Nt} nT/h); faint recovery glow may persist.`);
    } else if (liveBz !== null) {
      eb.textContent = tl('app.renderNoaaSection_13', { etaMin }, `未來約 ${etaMin} 分鐘暫無極光爆發訊號，目前維持平靜。`, `No burst signal from upstream satellites for the next ~${etaMin} min.`);
    } else {
      eb.textContent = enSum.text;
    }
  }
  const swMeter = $('swMeter');
  if (swMeter) {
    const meterHtml = buildSolarWindMeterHtml({ bz: liveBz, speed, energy: latestEnergy, en, lang: getLang() });
    swMeter.innerHTML = meterHtml;
    swMeter.style.display = meterHtml ? '' : 'none';
  }
  const bzStr = liveBz !== null ? `Bz ${liveBz > 0 ? `+${liveBz.toFixed(1)}` : liveBz.toFixed(1)}` : '';
  const spdStr = spdInt !== null ? `${spdInt} km/s` : '';
  state.swTelemetryTag = [bzStr, spdStr].filter(Boolean).join(' · ');
  syncSwToggleUI();

  const lastM = magSeries.length ? magSeries[magSeries.length - 1] : null;
  const lastArrMs = lastM ? Engine.parseUtcMs(lastM.time_tag) + etaMin * 60000 : NaN;
  const isFutureEta = Number.isFinite(lastArrMs) && lastArrMs >= Date.now() - 2 * 60000;
  const etaClock = isFutureEta ? utcTagToLocalHM(lastM.time_tag, tz, etaMin) : '';
  const hasNowMarker = Boolean(bal && Number.isInteger(bal.arrivingIdx) && bal.arrivingIdx > 4 && bal.arrivingIdx < (chartSeries?.length || 0) - 4);
  const nowClock = hasNowMarker ? utcTagToLocalHM(chartSeries[bal.arrivingIdx]?.time_tag, tz, etaMin) : '';
  setHtml('bzHtmlHead', hasNowMarker && nowClock
    ? (tl('app.renderNoaaSection_14', { v: escapeHtml(term(TERMS.solarWind.axisTitle, true)), v2: escapeHtml(nowClock), v3: escapeHtml(term(TERMS.solarWind.axisTitle, false)), axis: escapeHtml(term(TERMS.solarWind.axisTitle, getLang())), now: escapeHtml(nowClock) }, `<span>${escapeHtml(term(TERMS.solarWind.axisTitle, false))}</span><span>現在 <strong>${escapeHtml(nowClock)}</strong> · 右側陸續抵達</span>`, `<span>${escapeHtml(term(TERMS.solarWind.axisTitle, true))}</span><span>Now <strong>${escapeHtml(nowClock)}</strong> · Incoming right</span>`))
    : (tl('app.renderNoaaSection_15', { v: escapeHtml(term(TERMS.solarWind.axisTitle, true)), v2: escapeHtml(term(TERMS.solarWind.axisTitle, false)), axis: escapeHtml(term(TERMS.solarWind.axisTitle, getLang())) }, `<span>${escapeHtml(term(TERMS.solarWind.axisTitle, false))}</span><span>已換算為到達地球當地時間</span>`, `<span>${escapeHtml(term(TERMS.solarWind.axisTitle, true))}</span><span>Estimated Earth arrival</span>`)));
  setText('etaHint', hasNowMarker && etaClock
    ? tl('app.etaHintNow', { etaClock }, `「現在」標記右側＝已測得太陽風，預估於 ${etaClock} 前陸續到達`, `Right of Now marker = measured wind arriving by ${etaClock}`)
    : (etaClock
        ? tl('app.etaHintClock', { etaClock }, `時間軸為到達地球當地時間（已測得太陽風約 ${etaClock} 前抵達）`, `Earth-arrival local time (incoming wind arriving by ${etaClock})`)
        : tl('app.etaHintAxis', null, '時間軸已換算為到達地球的當地時間', 'Time axis shows estimated Earth arrival')));

  if (Array.isArray(chartSeries) && chartSeries.length >= 2) {
    state.bzChartState = { series: chartSeries, tz, speed, bal };
    const defaultIdx = (state.selectedBzIdx >= 0 && state.selectedBzIdx < chartSeries.length)
      ? state.selectedBzIdx
      : chartSeries.length - 1;
    selectBzPoint(defaultIdx);
  } else {
    state.bzChartState = null;
    state.selectedBzIdx = -1;
    setHtml('bzChart', buildBzChartSVG(chartSeries, tz, speed, bal, getLang()));
    setHtml('bzDetail', tl('app.renderNoaaSection_16', null, '<span>暫無即時衛星數值</span>', '<span>No live satellite samples available</span>'));
  }

  const pNoaa = $('pNoaa');
  if (pNoaa) {
    if (noaaOk) {
      const stale = noaaLagMin !== null && noaaLagMin > 45;
      pNoaa.textContent = stale
        ? (tl('app.renderNoaaSection_17', { noaaLagMin }, `NOAA 極光總覽（延遲 ${noaaLagMin} 分鐘）↗`, `NOAA Aurora Map (${noaaLagMin}m lag) ↗`))
        : (tl('app.renderNoaaSection_18', null, 'NOAA 極光總覽 ↗', 'NOAA Aurora Map ↗'));
    } else {
      pNoaa.textContent = tl('app.renderNoaaSection_19', null, 'NOAA 極光總覽（離線）↗', 'NOAA Aurora Map (offline) ↗');
    }
  }
  return etaClock;
}

function fmtWinterDrive(km, en) {
  if (!Number.isFinite(km) || km <= 0) return '';
  const mins = Math.max(15, Math.round(((km / 65) * 60) / 5) * 5);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const durEn = h > 0 ? `${h}h${m ? ` ${String(m).padStart(2, '0')}m` : ''}` : `${m}m`;
  const durZh = h > 0 ? `${h} 小時${m ? ` ${m} 分` : ''}` : `${m} 分`;
  return tl('app.winterDrive', { h, m }, `單程約 ${durZh}`, `~${durEn} each way`);
}

function renderRoadLinks(pos, en) {
  const wrap = $('roadLinks');
  if (!wrap || !pos) return;
  let links = [];
  if (pos.lat >= 55 && pos.lat <= 72 && pos.lon >= -26 && pos.lon <= 35) {
    if (pos.lon <= -10) {
      links.push({ id: 'roadIs', url: 'https://umferdin.is/en', zh: '冰島 Umferðin ↗', en: 'Iceland Umferðin ↗' });
      links.push({ id: 'roadIsSafe', url: 'https://safetravel.is/', zh: '冰島 SafeTravel ↗', en: 'SafeTravel.is ↗' });
    } else if (pos.lon >= 4 && pos.lon <= 31.2) {
      // Nordic box stops at the Finland/Norway–Russia border (Kirkenes 30.0°E ok; Murmansk 33.1°E never gets Fintraffic)
      if (pos.lon < 26 || pos.lat >= 69.0) links.push({ id: 'roadNo', url: 'https://www.vegvesen.no/trafikk', zh: '挪威 Vegvesen ↗', en: 'Norway Vegvesen ↗' });
      if (pos.lon >= 11 && pos.lon <= 25) links.push({ id: 'roadSe', url: 'https://www.trafikverket.se/trafikinformation/vag/', zh: '瑞典 Trafikverket ↗', en: 'Sweden Trafikverket ↗' });
      if (pos.lon >= 20) links.push({ id: 'roadFi', url: 'https://liikennetilanne.fintraffic.fi/', zh: '芬蘭 Fintraffic ↗', en: 'Finland Roads ↗' });
    }
  } else if (pos.lat >= 55 && pos.lat <= 61.2 && pos.lon >= -8.5 && pos.lon <= -0.5) {
    links.push({ id: 'roadScot', url: 'https://www.traffic.gov.scot/', zh: '蘇格蘭路況 ↗', en: 'Traffic Scotland ↗' });
  } else if (pos.lat >= 54 && pos.lon <= -100) {
    if (pos.lon <= -130) links.push({ id: 'roadAk', url: 'https://511.alaska.gov/', zh: '阿拉斯加 511 ↗', en: 'Alaska 511 ↗' });
    if (pos.lat >= 59 && pos.lon >= -142 && pos.lon <= -123) links.push({ id: 'roadYk', url: 'https://511yukon.ca/', zh: '育空 511 ↗', en: 'Yukon 511 ↗' });
    if (pos.lat >= 59 && pos.lon >= -126 && pos.lon <= -102) links.push({ id: 'roadNwt', url: 'https://www.inf.gov.nt.ca/en/services/highways/highway-conditions', zh: '黃刀公路路況 ↗', en: 'NWT Highways ↗' });
  } else if (pos.lat >= 49 && pos.lat < 54 && pos.lon >= -120 && pos.lon <= -110) {
    links.push({ id: 'roadAb', url: 'https://511.alberta.ca/', zh: '亞伯達 511 路況 ↗', en: '511 Alberta ↗' });
    if (pos.lon <= -115.0) links.push({ id: 'roadBc', url: 'https://www.drivebc.ca/', zh: '卑詩 DriveBC ↗', en: 'DriveBC ↗' });
  } else if (pos.lat >= 45 && pos.lat <= 49.4 && pos.lon >= -116.5 && pos.lon <= -104.0) {
    links.push({ id: 'roadMt', url: 'https://www.511mt.net/', zh: '蒙大拿 511 路況 ↗', en: 'Montana 511 ↗' });
  } else if (pos.lat >= 45.9 && pos.lat <= 49.0 && pos.lon >= -104.05 && pos.lon < -97.2) {
    links.push({ id: 'roadNd', url: 'https://travel.dot.nd.gov/', zh: '北達科他路況 ↗', en: 'North Dakota Roads ↗' });
  } else if (pos.lat >= 43.5 && pos.lat <= 49.4 && pos.lon >= -97.5 && pos.lon <= -89.4) {
    links.push({ id: 'roadMn', url: 'https://511mn.org/', zh: '明尼蘇達 511 路況 ↗', en: 'Minnesota 511 ↗' });
  } else if (pos.lat > 49.0 && pos.lat <= 60 && pos.lon >= -102 && pos.lon < -95.2) {
    links.push({ id: 'roadMb', url: 'https://www.manitoba511.ca/', zh: '曼尼托巴 511 ↗', en: 'Manitoba 511 ↗' });
  } else if (pos.lat >= 46.0 && pos.lat <= 56.9 && pos.lon >= -95.2 && pos.lon <= -79.5 && !(pos.lat < 48.3 && pos.lon < -84.5)) {
    links.push({ id: 'roadOn', url: 'https://511on.ca/', zh: '安大略 511 ↗', en: 'Ontario 511 ↗' });
  } else if ((pos.lat >= 42.7 && pos.lat <= 45.0 && pos.lon >= -73.5 && pos.lon <= -70.6) || (pos.lat >= 43.0 && pos.lat <= 47.46 && pos.lon > -71.1 && pos.lon <= -66.9)) {
    links.push({ id: 'roadNe', url: 'https://newengland511.org/', zh: '新英格蘭 511 ↗', en: 'New England 511 ↗' });
  } else if (pos.lat >= 41.3 && pos.lat <= 45.8 && pos.lon >= 139.3 && pos.lon <= 146.0) {
    links.push({ id: 'roadJpHkd', url: 'https://northern-road.ceri.go.jp/navi/', zh: '北海道北之道 ↗', en: 'Hokkaido Northern Road ↗' });
    links.push({ id: 'roadJpMlit', url: 'https://info-road.hdb.hkd.mlit.go.jp/RoadInfo/index.htm', zh: '國土交通省路況 ↗', en: 'MLIT Hokkaido Roads ↗' });
  } else if (pos.lat <= -34 && pos.lon >= 140) {
    if (pos.lon >= 165) links.push({ id: 'roadNz', url: 'https://www.journeys.nzta.govt.nz/', zh: '紐西蘭 NZTA 路況 ↗', en: 'NZTA Journeys ↗' });
    else if (pos.lat <= -40 && pos.lon <= 149) links.push({ id: 'roadTas', url: 'https://www.police.tas.gov.au/community-alerts/', zh: '塔斯馬尼亞路況 ↗', en: 'Tasmania Alerts ↗' });
    else if (pos.lat <= -36.5 && pos.lat > -40 && pos.lon <= 150) links.push({ id: 'roadVic', url: 'https://traffic.transport.vic.gov.au/', zh: '維多利亞路況 ↗', en: 'VicTraffic ↗' });
  } else if (pos.lat <= -45 && pos.lon >= -76 && pos.lon <= -64) {
    links.push({ id: 'roadAr', url: 'https://www.argentina.gob.ar/obras-publicas/vialidad-nacional/estado-de-las-rutas', zh: '阿根廷國道路況 ↗', en: 'Argentina Vialidad ↗' });
  }
  if (!links.length) {
    wrap.style.display = 'none';
    return;
  }
  wrap.style.display = 'flex';
  const lbl = tl('app.renderRoadLinks_1', null, '即時路況與封路：', 'Road conditions:');
  wrap.innerHTML = `<span id="roadLbl" class="road-lbl">${lbl}</span>` +
    links.map(l => `<a id="${l.id}" class="tpill tpill-link" target="_blank" rel="noopener noreferrer" href="${l.url}">${escapeHtml(tl(`app.road_${l.id}`, null, l.zh, l.en))}</a>`).join('');
}

function renderCompassPanel(dirResults, pos, en, compassOpts = null) {
  renderRoadLinks(pos, en);
  const sum = summarizeCompass(dirResults, getLang(), compassOpts);
  const cs = $('compassSummary');
  if (cs) {
    cs.className = 'callout ' + (sum?.good ? 'good' : 'warn');
    const offAge = Number.isFinite(compassOpts?.offlineAgeMin) ? Math.max(1, Math.round(compassOpts.offlineAgeMin)) : null;
    const offPrefix = offAge
      ? (tl('app.renderCompassPanel_1', { offAge }, `離線快取（${offAge} 分鐘前）· `, `Offline cache (${offAge}m ago) · `))
      : '';
    cs.textContent = sum ? `${offPrefix}${sum.text}` : (tl('app.renderCompassPanel_2', null, '無資料', 'No data'));
  }
  setHtml('radarSvg', buildCompassRadarSVG(dirResults, pos, getLang()));

  const cBox = $('compassBox');
  if (!cBox || !Array.isArray(dirResults)) return;
  const hereIsClear = sum?.bestKey === 'here';
  const hereClear = Number.isFinite(sum?.hereClear) ? sum.hereClear : 0;
  const landDirs = dirResults.slice(1).filter(d => d && !d.isOcean && !d.unavailable && Number.isFinite(d.avg3h));
  const allCloudyNearby = !hereIsClear && !sum?.good && landDirs.length > 0 && landDirs.every(d => Math.round(100 - d.avg3h) < 30);
  const escCity = compassOpts?.originGlare?.cityName || '';
  const escDirShort = compassOpts?.originGlare?.escapeDirShort || (tl('app.renderCompassPanel_3', null, '北', 'north'));
  const refHeader = hereIsClear
    ? (sum?.glareEscapeKey && escCity
        ? `<div class="dir-ref-hd">${escapeHtml(tl('app.renderCompassPanel_4', { escDirShort, escCity, v: padLatinInZh('想避開', escCity, '市區光害') }, `周邊參考 · 原地已晴空，${padLatinInZh('想避開', escCity, '市區光害')}可看${escDirShort}側地點`, `Nearby reference · clear here; check ${escDirShort}-side spots to avoid ${escCity} glow`))}</div>`
        : `<div class="dir-ref-hd">${tl('app.renderCompassPanel_5', null, '周邊晴空參考 · 目前無需遠行', 'Nearby skies for reference · no need to drive')}</div>`)
    : (allCloudyNearby
        ? `<div class="dir-ref-hd">${tl('app.renderCompassPanel_6', null, '周邊同樣多雲 · 目前不建議遠行', 'Nearby skies are also cloudy · no need to drive')}</div>`
        : '');
  cBox.innerHTML = refHeader + dirResults.slice(1).map(d => {
    const isBest = Boolean(sum && sum.bestKey === d.key);
    const isGlareEscape = Boolean(hereIsClear && sum && sum.glareEscapeKey === d.key);
    const isGeneric = Boolean(d.isGeneric);
    const unavail = Boolean(d.unavailable) || !Number.isFinite(d.avg3h);
    const hazard = isCorridorHazard(d);
    const clear3h = unavail ? null : Math.max(0, Math.min(100, Math.round(100 - d.avg3h)));
    const clearNow = unavail ? null : Math.max(0, Math.min(100, Math.round(100 - d.nowC)));
    const col = unavail ? '' : (d.isOcean ? 'c-blue' : (hazard ? 'c-red' : (clear3h >= 65 ? 'c-green' : clear3h >= 35 ? 'c-amber' : 'c-muted')));
    const kmVal = Number.isFinite(d.roadKm) ? d.roadKm : (Number.isFinite(d.distKm) ? d.distKm : Math.round(computeDistanceKm(pos.lat, pos.lon, d.lat, d.lon)));
    const driveEst = (!d.isOcean && !isGeneric && Number.isFinite(kmVal) && kmVal > 0) ? fmtWinterDrive(kmVal, en) : '';
    const distTag = isGeneric
      ? (tl('app.renderCompassPanel_7', null, '區域參考', 'Area reference'))
      : (Number.isFinite(kmVal) && kmVal > 0
          ? (tl('app.renderCompassPanel_8', { kmVal, v: driveEst ? ` (${driveEst})` : '', v2: driveEst ? `（${driveEst}）` : '' }, `~${kmVal} km${driveEst ? `（${driveEst}）` : ''}`, `~${kmVal} km${driveEst ? ` (${driveEst})` : ''}`))
          : '');
    const windMs = Number(d.maxWind3h) || 0;
    const precipMm = Number(d.maxPrecip3h) || 0;
    const hazards = [];
    if (!d.isOcean && !unavail && windMs >= 12) {
      hazards.push(tl('app.renderCompassPanel_9', { v: Math.round(windMs) }, `⚠ 強風 ${Math.round(windMs)} m/s`, `⚠ Gale ${Math.round(windMs)} m/s`));
    } else if (!d.isOcean && !unavail && windMs >= 9 && (d.temp ?? 5) <= 1.5) {
      hazards.push(tl('app.renderCompassPanel_10', { v: Math.round(windMs) }, `⚠ 吹雪強風 ${Math.round(windMs)} m/s`, `⚠ Drifting snow ${Math.round(windMs)} m/s`));
    }
    if (!d.isOcean && !unavail && precipMm >= 0.2 && d.temp <= 1.5) {
      hazards.push(tl('app.renderCompassPanel_11', null, '降雪／結冰風險', 'Snow/Ice risk'));
    }
    const dirWc = (Number.isFinite(d.temp) && Number.isFinite(windMs)) ? computeWindChill(d.temp, windMs) : d.temp;
    if (!d.isOcean && !unavail && ((Number.isFinite(d.temp) && d.temp <= -25) || (Number.isFinite(dirWc) && dirWc <= -30))) {
      hazards.push(tl('app.renderCompassPanel_12', null, '⚠ 極寒凍傷風險', '⚠ Extreme cold'));
    }
    if (!d.isOcean && !unavail && d.iceFogRisk) {
      hazards.push(tl('app.renderCompassPanel_13', null, '局部凍霧／低霧', 'Local fog / ice mist'));
    }
    const returnWarnHtml = (!d.isOcean && !unavail && !hazard && d.returnHazard)
      ? `<div class="dir-note">${escapeHtml(tl('app.renderCompassPanel_14', { v: Math.round(d.returnMaxWind || 0) }, `⚠ 去程尚可，但 2–3 小時後回程恐轉強風雪（${Math.round(d.returnMaxWind || 0)} m/s），請先查封路`, `⚠ Return trip in 2–3h may turn windy/snowy (${Math.round(d.returnMaxWind || 0)} m/s) · check road closures`))}</div>`
      : '';
    const hasRain = (!d.isOcean && !unavail && precipMm >= 0.2 && d.temp > 1.5);
    const hazardHtml = (hazards.length ? `<div class="dir-hazards">${escapeHtml(hazards.join(' · '))}</div>` : '') + returnWarnHtml;
    const baseNote = tRoadNote(d, getLang());
    const noteText = baseNote || (isGeneric && isBest && !hereIsClear
      ? (tl('app.renderCompassPanel_15', null, '直線氣象採樣點，點「看區域」挑選主幹道城鎮或停靠處', 'Weather sample point; tap View area to pick a main-road town or pullout'))
      : '');
    const glare = sum?.glareByKey?.[d.key] || null;
    const glareHtml = (glare && glare.tagText && !noteText.includes(glare.tagText))
      ? `<div class="${glare.isWarning ? 'dir-note' : 'dir-tip'}">${escapeHtml(glare.tagText)}</div>`
      : '';
    const hor = (!d.isOcean && !isGeneric && Number.isFinite(d.lat) && Number.isFinite(d.lon))
      ? lookupCorridorHorizon({ lat: d.lat, lon: d.lon, azimuthDeg: compassOpts?.geom?.azimuthDeg ?? null })
      : null;
    const horHtml = (hor && hor.matched && hor.blocksLow)
      ? `<div class="dir-note">${escapeHtml(tl('app.renderCompassPanel_16', { minDeg: hor.minDeg }, `⛰ 極光方位遠山至少遮蔽約 ${hor.minDeg}°（不含近處樹林與建物）`, `⛰ Distant ridges block ≥${hor.minDeg}° toward aurora (excl. local trees/buildings)`))}</div>`
      : '';
    // Tone is judged on the canonical zh/en source note so every locale gets the same tip-vs-warning styling
    const isPositiveNote = Boolean(baseNote) && /雨影|晴空|暗空|主幹道|視野開闊|開闊區|rain[- ]shadow|dark sky|main highway|paved|open northern|open southern|open sky/i.test(`${d.roadNote || ''} ${d.roadNoteEn || ''}`);
    const noteHtml = noteText ? `<div class="${isPositiveNote ? 'dir-tip' : 'dir-note'}">${escapeHtml(noteText)}</div>` : '';
    const areaHref = `https://www.google.com/maps/search/?api=1&query=${d.lat},${d.lon}`;
    const driveHref = `https://www.google.com/maps/dir/?api=1&origin=${pos.lat},${pos.lon}&destination=${d.lat},${d.lon}&travelmode=driving`;
    const isOnFoot = compassOpts?.travelMode === 'foot';
    const worthDriving = !isOnFoot && !hereIsClear && !allCloudyNearby && (isBest || (clear3h !== null && clear3h >= 65 && (clear3h - hereClear) >= 15));
    const demoteToMap = isOnFoot || hereIsClear || allCloudyNearby || (clear3h !== null && clear3h < 25);
    let nav;
    if (d.isOcean || unavail) {
      nav = d.isOcean
        ? `<span class="dir-ref c-blue">${tl('app.renderCompassPanel_17', null, '海域參考', 'Open Sea')}</span>`
        : `<span class="dir-ref c-muted">${tl('app.renderCompassPanel_18', null, '暫無資料', 'Unavailable')}</span>`;
    } else if (isGeneric) {
      const cls = hazard ? 'btn-hazard' : (isBest && !hereIsClear && !isOnFoot ? 'btn-blue' : 'btn-area');
      const lbl = hazard ? tl('app.viewAreaHazard', null, '看區域 ⚠', 'View area ⚠') : tl('app.viewArea', null, '看區域', 'View area');
      nav = `<a class="btn ${cls}" target="_blank" rel="noopener noreferrer" href="${areaHref}">${lbl}</a>`;
    } else if (demoteToMap) {
      nav = `<a class="btn btn-area" target="_blank" rel="noopener noreferrer" href="${areaHref}">${tl('app.renderCompassPanel_19', null, '看地圖', 'Map')}</a>`;
    } else {
      const cls = hazard ? 'btn-hazard' : (worthDriving ? 'btn-blue' : 'btn-area');
      const lbl = hazard ? tl('app.driveAnyway', null, '仍要導航', 'Drive anyway') : tl('app.drive', null, '導航', 'Drive');
      nav = `<a class="btn ${cls}" target="_blank" rel="noopener noreferrer" href="${driveHref}">${lbl}</a>`;
    }
    const isEtaShifted = !d.isOcean && Number.isFinite(d.etaHours) && d.etaHours >= 1;
    const trendArrow = isEtaShifted && d.arrivalTrend === 'clearing'
      ? ' ↗'
      : (isEtaShifted && d.arrivalTrend === 'closing' ? ' ↘' : '');
    const winLbl = isEtaShifted
      ? (tl('app.renderCompassPanel_20', null, '抵達後 3h 晴空', '3h clear on arrival'))
      : (tl('app.renderCompassPanel_21', null, '3h 晴空', '3h clear'));
    const statParts = unavail
      ? [`<span class="dir-stat-seg">${tl('app.renderCompassPanel_22', null, '此方向氣象暫時無法取得', 'Forecast temporarily unavailable')}</span>`]
      : [
          `<span class="dir-stat-seg">${winLbl} <strong class="${col}">${clear3h}%${trendArrow}</strong></span>`,
          `<span class="dir-stat-seg">${tl('app.renderCompassPanel_23', null, '目前', 'now')} ${clearNow}%</span>`,
          `<span class="dir-stat-seg">${fmtTemp(d.temp)}</span>`,
          ...(hasRain ? [`<span class="dir-stat-seg">${tl('app.renderCompassPanel_24', null, '降雨', 'Rain')}</span>`] : [])
        ];
    const statLine = statParts.join('');
    const badgeHtml = isBest
      ? ` <span class="dir-best-tag">${tl('app.renderCompassPanel_25', null, '最佳', 'Best')}</span>`
      : (isGlareEscape ? ` <span class="dir-best-tag">${tl('app.renderCompassPanel_26', null, '避光害參考', 'Avoids glare')}</span>` : '');
    return `<div class="dir ${isBest ? 'best' : ''} ${hazard ? 'hazard' : ''} ${d.isOcean ? 'sea' : ''} ${demoteToMap ? 'ref-only' : ''}" data-dir-card="${escapeHtml(d.key)}">
      <div class="dir-main"><div class="dir-title">${escapeHtml(tDirLabel(d, getLang()))}${badgeHtml}${distTag ? `<span class="dir-dist">${distTag}</span>` : ''}</div>
      <div class="dir-stat">${statLine}</div>${hazardHtml}${glareHtml}${horHtml}${noteHtml}</div>
      ${nav}
    </div>`;
  }).join('');
}

const SVG_ICO_BOLT = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.2 1.8L3.8 9h4.1l-1.1 5.2L12.2 7H8.1l1.1-5.2z"/></svg>`;
const SVG_ICO_WARN = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.2L14.2 13H1.8L8 2.2z"/><path d="M8 6.4v3.2"/><circle cx="8" cy="11.4" r="0.65" fill="currentColor" stroke="none"/></svg>`;
const SVG_ICO_CHEV_R = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5"/></svg>`;
const SVG_ICO_ARR_R = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8h9M9 4.5L12.5 8 9 11.5"/></svg>`;

function renderFromState(st) {
  if (!st) return;
  state.renderState = st;
  const en = isEn();
  const {
    pos: stPos, magSeries, chartSeries, speed, bz, kp, ovation, hpiGw, goesSub, fmiMag, substormPhase,
    noaaScales, noaaAlert, kyotoDst, enlilForecast, predKp1h, bal,
    noaaOk, noaaLagMin, hereHrs, dirResults, weatherSourceLabel, usedMet, cloudConsensus, metarObs, metarFusion, nowcastObs,
    bmaWeight2, sunAltNow, mltNow, moon, sc, scNext, bestDark, nights3, multiDayPts, kpForecast, fetchedAt
  } = st;
  const pos = stPos || state.pos;
  const refNow = fetchedAt instanceof Date ? fetchedAt : (fetchedAt ? new Date(fetchedAt) : new Date());
  const safeBal = bal || { etaMin: 45, nowBz: bz, nextBz: bz, cleanLatestBz: bz, nowPdyn: null, nowShockJumpNpa: 0, pdyn: null, shockActive: false, energy120: [], arrivingIdx: -1 };

  const etaClock = renderNoaaSection({
    magSeries: magSeries || [], chartSeries: chartSeries || [], speed, kp, effKp: sc?.effKp ?? null,
    goesSub, fmiMag, substormPhase,
    noaaScales, noaaAlert, bal: safeBal, noaaOk, noaaLagMin, pos, outOfZone: sc?.outOfZone || null
  });
  if (!hereHrs || !hereHrs.length) return;
  const c0 = hereHrs[0].block;

  const posBucketKey = `${Math.round(pos.lat * 2) / 2},${Math.round(pos.lon * 2) / 2}`;
  const noaaBlind = !noaaOk && !Number.isFinite(kp) && !Number.isFinite(bz) && !Number.isFinite(ovation) && !Number.isFinite(hpiGw);
  if (state.localCloudyOverride && (Date.now() - state.localCloudyOverride.ts) >= LOCAL_CLOUDY_TTL_MS) {
    clearLocalCloudyOverride();
  }
  const localCloudyActive = Boolean(
    state.localCloudyOverride &&
    state.localCloudyOverride.posKey === posBucketKey &&
    (Date.now() - state.localCloudyOverride.ts) < LOCAL_CLOUDY_TTL_MS &&
    !sc.isTooBright && !sc.outOfZone
  );

  const metarCalibrated = Boolean(
    metarObs && metarFusion?.applied && (metarObs.distKm ?? 99) <= 25 && (metarObs.ageMin ?? 99) <= 60
  );
  const effSubstormJump = Math.max(goesSub ? goesSub.jumpNt : 0, fmiMag?.groundSubstormJumpNt || 0);
  const substormSource = (fmiMag?.groundSubstormJumpNt || 0) > (goesSub ? goesSub.jumpNt : 0) ? (fmiMag?.source || 'FMI') : 'GOES';
  const effC0 = localCloudyActive ? 92 : c0;
  const effSc = localCloudyActive
    ? computeAuroraScore({
        lat: pos.lat, lon: pos.lon, cloudNow: 92, sunAlt: sunAltNow,
        bz: safeBal.nowBz ?? bz, speed, kp, ovation, hpiGw,
        substormJumpNt: effSubstormJump, pdyn: safeBal.nowPdyn, shockJumpNpa: safeBal.nowShockJumpNpa,
        newell: safeBal.nowNewell, preconditionedNewell60: safeBal.avgNewell60,
        preconditionedNewell360: safeBal.avgNewell360 ?? null,
        preconditionedNewell720: safeBal.avgNewell720 ?? null,
        sigmaB: safeBal.nowSigmaB ?? 0,
        dst: st.effectiveDst?.dstNow ?? kyotoDst?.dst ?? null,
        estDstStar: safeBal.nowDstStarL1 ?? null,
        mlt: mltNow, effMoonPct: moon.effMoonPct
      })
    : sc;
  const effDirResults = (localCloudyActive && Array.isArray(dirResults))
    ? dirResults.map(d => {
        if (!d) return d;
        if (d.key === 'here') return { ...d, avg3h: 92, nowC: 92 };
        return (d.etaHours || 0) >= 2 ? d : { ...d, hereAtEtaAvg3h: null };
      })
    : dirResults;

  st.noaaBlind = noaaBlind;
  st.localCloudyActive = localCloudyActive;
  st.effSc = effSc;
  st.effDirResults = effDirResults;

  // Dynamic ambient sky mood (Single Source of Truth reconciled with live geomagnetic state; never storm-glow in daylight or Taipei)
  const stormEv = resolveStormEvent({
    scales: noaaScales, noaaAlert, liveKp: kp, effKp: effSc?.effKp ?? null,
    bal: safeBal, fmiMag, goesSub
  });
  const severeStorm = Boolean(
    stormEv && stormEv.isSevere && stormEv.isActiveNow && !stormEv.shockPendingKp &&
    effSc.outOfZone !== 'low-lat' && !effSc.isTooBright
  );
  document.body.dataset.mood = severeStorm ? 'storm' : (noaaBlind ? 'quiet' : (effSc.total >= 65 ? 'prime' : (effSc.total >= 35 ? 'active' : 'quiet')));

  const expNow = explainAuroraScore({
    lat: pos.lat, lon: pos.lon,
    cloudNow: effC0, sunAlt: sunAltNow,
    bz: safeBal.nowBz ?? bz, speed, kp, ovation, hpiGw,
    substormJumpNt: effSubstormJump, substormSource,
    pdyn: safeBal.nowPdyn, shockJumpNpa: safeBal.nowShockJumpNpa,
    newell: safeBal.nowNewell, preconditionedNewell60: safeBal.avgNewell60,
    preconditionedNewell360: safeBal.avgNewell360 ?? null,
    preconditionedNewell720: safeBal.avgNewell720 ?? null,
    sigmaB: safeBal.nowSigmaB ?? 0,
    dst: st.effectiveDst?.dstNow ?? kyotoDst?.dst ?? null,
    estDstStar: safeBal.nowDstStarL1 ?? null,
    mlt: mltNow, effMoonPct: moon.effMoonPct,
    moonPct: moon.pct, moonAltDeg: moon.altDeg,
    scNext, noaaOk, noaaLagMin, usedMet, cloudConsensus, hereHrs,
    noaaAlert: stormEv?.useAlert ? noaaAlert : null, predKp1h, metarCalibrated
  });

  const confBtn = $('fcConfBtn');
  if (confBtn) {
    const degraded = expNow.confidence.level === 'low' || !noaaOk || (noaaLagMin !== null && noaaLagMin > 45) || cloudConsensus?.level === 'low';
    confBtn.classList.toggle('warn', degraded && expNow.confidence.primaryReason !== 'obs-calibrated');
    const lbl = degraded ? escapeHtml(expNow.confidence.badgeText) : (tl('app.renderFromState_1', null, '說明', 'Why?'));
    confBtn.innerHTML = `<span>${lbl}</span>${SVG_ICO_CHEV_R}`;
  }

  // Live raw telemetry & dedicated local weather-station calibration note inside Trust Sheet
  const displayBz = Number.isFinite(safeBal.cleanLatestBz) ? safeBal.cleanLatestBz : bz;
  const rawParts = [
    `Bz ${displayBz !== null && Number.isFinite(displayBz) ? (displayBz >= 0 ? '+' : '') + displayBz.toFixed(1) + ' nT' : '--'}`,
    `${speed && Number.isFinite(speed) ? Math.round(speed) + ' km/s' : '-- km/s'}`,
    `Kp ${kp !== null && Number.isFinite(kp) ? kp.toFixed(2) : '--'}`
  ];
  if (hpiGw !== null && Number.isFinite(hpiGw)) rawParts.push(`HPI ${Math.round(hpiGw)} GW`);
  if (safeBal.pdyn !== null && Number.isFinite(safeBal.pdyn)) rawParts.push(`${safeBal.pdyn} nPa`);
  const effDstNow = st.effectiveDst?.dstNow ?? kyotoDst?.dst ?? null;
  if (effDstNow !== null && Number.isFinite(effDstNow)) {
    rawParts.push(`${st.effectiveDst?.usedMhd ? 'MHD Dst' : 'Dst'} ${effDstNow} nT`);
  } else if (Number.isFinite(safeBal.nowDstStarL1) && safeBal.nowDstStarL1 <= -20) {
    rawParts.push(`L1 Dst* ${Math.round(safeBal.nowDstStarL1)} nT`);
  }
  if (fmiMag && Number.isFinite(fmiMag.bayDropNt)) {
    const magMetric = fmiMag.unsigned
      ? `${Math.round(fmiMag.bayDropNt)} nT`
      : (fmiMag.bayDropNt >= 15 ? `-${fmiMag.bayDropNt} nT` : `${fmiMag.amp60Nt} nT/h`);
    rawParts.push(`${fmiMag.source || 'FMI'} ${fmiMag.code} ${magMetric} (${fmiMag.ageMin}m)`);
  }
  if (metarObs && metarFusion?.applied) {
    if (metarObs.source === 'SMHI') {
      rawParts.push(`SMHI ${metarObs.stationId || metarObs.icao} ${metarObs.clearPct}% clr (${metarObs.ageMin}m)`);
    } else if (metarObs.source === 'FMI') {
      rawParts.push(`FMI ${metarObs.clearPct}% clr (${metarObs.ageMin}m)`);
    } else {
      const ceilStr = metarObs.ceilingM ? ` ${metarObs.ceilingM} m` : '';
      rawParts.push(`METAR ${metarObs.icao} ${metarObs.skyCode}${ceilStr} (${metarObs.ageMin}m)`);
    }
  }
  if (nowcastObs?.source === 'radar-5m') {
    rawParts.push(nowcastObs.radarActive ? `Radar 5m (${nowcastObs.precipRate} mm/h)` : 'Radar 5m');
  } else if (nowcastObs?.source === 'gps-15m') {
    rawParts.push('GPS 15m');
  }
  if (Number.isFinite(bmaWeight2)) {
    rawParts.push(`BMA ${Math.round(bmaWeight2 * 100)}%`);
  }
  if (st.ensMeta?.members >= 15) {
    rawParts.push(`ENS ${st.ensMeta.members}m`);
  }
  const showMetarNote = Boolean(metarObs && metarFusion?.applied && (metarFusion.discrepancyFlag || cloudConsensus?.level === 'low'));
  let metarNote = '';
  if (showMetarNote) {
    const cleanStName = metarObs.name ? String(metarObs.name).replace(/\s+(Aut|A|Flygplats)$/i, '').trim() : '';
    const stLabel = cleanStName || metarObs.icao || '';
    const stDistInt = Math.max(1, Math.round(Number(metarObs.distKm) || 1));
    const stAgeMin = Math.max(0, Math.round(Number(metarObs.ageMin) || 0));
    const stAgeZh = stAgeMin <= 1 ? '剛剛' : `${stAgeMin} 分鐘前`;
    const stAgeEn = stAgeMin <= 1 ? 'just now' : `${stAgeMin} min ago`;
    metarNote = tl('app.renderFromState_2', { stAgeMin, ceil: metarObs.ceilingM || '', stLabel, stDistInt, clearPct: metarObs.clearPct, stAgeEn, v: metarObs.ceilingM ? ` (cloud base ${metarObs.ceilingM} m)` : '', stAgeZh, v2: metarObs.ceilingM ? `（雲底 ${metarObs.ceilingM} m）` : '' }, `當地氣象站（${stLabel}，距 ${stDistInt} km）${stAgeZh}實測晴空率 ${metarObs.clearPct}%${metarObs.ceilingM ? `（雲底 ${metarObs.ceilingM} m）` : ''}，已用於修正短時雲量預報。`, `Local weather station (${stLabel}, ${stDistInt} km) observed ${metarObs.clearPct}% clear ${stAgeEn}${metarObs.ceilingM ? ` (cloud base ${metarObs.ceilingM} m)` : ''}; short-term clouds adjusted.`);
  }
  renderTrustSheetLive(expNow, effSc, rawParts.join(' · '), metarNote, st);

  setHtml('skySvg', buildSkySceneSVG({
    cloudPct: effC0, auroraScore: effSc.auroraScore, moonUp: moon.up, moonPct: moon.pct, isTooBright: effSc.isTooBright
  }));

  const t0Int = Math.round(hereHrs[0].temp) || 0;
  const wc0Int = Math.round(hereHrs[0].windChill ?? hereHrs[0].temp) || 0;
  const wind0 = Number(hereHrs[0].windMs) || 0;
  const precip0 = Number(hereHrs[0].precip) || 0;
  const isExtremeCold = (t0Int <= -25 || wc0Int <= -32);
  const isColdAdvisory = !isExtremeCold && (t0Int <= -18 || wc0Int <= -20);
  const isBlowingSnow = (wind0 >= 9 && t0Int <= 1 && precip0 >= 0.2);

  const skyRange = (!localCloudyActive && !noaaBlind && !sc.isTooBright && !sc.outOfZone)
    ? computeHeroSkyRange({ cloudConsensus, nowHour: hereHrs[0], metarCalibrated })
    : null;

  // Flex-wrapped atomic sub-metrics (zero awkward floating dot wrap at 19px-21px)
  const skyParts = localCloudyActive
    ? [`<span class="nowrap">${tl('app.renderFromState_3', null, '手動回報 · 30 分', 'Your report · 30m')}</span>`]
    : [`<span class="nowrap">${fmtTemp(t0Int)}</span>`];
  if (!localCloudyActive) {
    if (t0Int - wc0Int >= 3) {
      skyParts.push(`<span class="nowrap">${tl('app.renderFromState_4', { v: fmtTemp(wc0Int) }, `體感 ${fmtTemp(wc0Int)}`, `Feels ${fmtTemp(wc0Int)}`)}</span>`);
    } else if (!isBlowingSnow && precip0 >= 0.2) {
      skyParts.push(`<span class="nowrap">${t0Int <= 1 ? (tl('app.renderFromState_5', null, '降雪', 'Snow')) : (tl('app.renderFromState_6', null, '降雨', 'Rain'))}</span>`);
    }
    if (metarCalibrated) {
      skyParts.push(`<span class="nowrap">${tl('app.renderFromState_7', null, '附近實測', 'Station obs')}</span>`);
    } else if (nowcastObs?.source === 'radar-5m') {
      skyParts.push(`<span class="nowrap">${tl('app.renderFromState_8', null, '雷達實測', 'Live radar')}</span>`);
    } else if (!sc.isTooBright && !sc.outOfZone && (skyRange || (sc.skyScore >= 25 && sc.skyScore <= 75))) {
      const hasDistantObs = Boolean(metarObs && metarFusion?.applied && (metarObs.distKm ?? 99) > 25);
      skyParts.push(`<span class="nowrap">${hasDistantObs ? (tl('app.renderFromState_9', null, '遠距測站', 'Distant obs')) : (tl('app.renderFromState_10', null, '模式預估', 'Model est.'))}</span>`);
    }
  }

  const geomNow = computeViewingGeometry({
    lat: pos.lat, lon: pos.lon,
    kp: Math.max(kp ?? 0, effSc.effKp ?? 0), mlt: mltNow, pdyn: safeBal.nowPdyn ?? null, lang: getLang()
  });
  const urbanGlare = estimateUrbanSkyglow({
    lat: pos.lat, lon: pos.lon, geom: geomNow,
    auroraScore: effSc.auroraScore, effMoonPct: moon.effMoonPct, lang: getLang()
  });
  const prevBestKey = (posBucketKey === state.lastBestDirPosKey) ? state.lastBestDirKey : null;
  const compassOpts = {
    originGlare: urbanGlare,
    geom: geomNow,
    auroraWorthViewing: isAuroraWorthViewing({ sc: effSc, scNext, bal: safeBal, goesSub, fmiMag }),
    glareEscapeWorth: !effSc.isTooBright && !effSc.outOfZone && ((effSc.total ?? 0) >= 18 || (effSc.auroraScore ?? 0) >= 20),
    isTooBright: Boolean(effSc.isTooBright),
    outOfZone: Boolean(effSc.outOfZone),
    auroraScore: effSc.auroraScore,
    effMoonPct: moon.effMoonPct,
    prevBestKey,
    travelMode: state.travelMode,
    offlineAgeMin: Number.isFinite(st.offlineAgeMin) ? st.offlineAgeMin : null
  };
  st.compassOpts = compassOpts;

  const darkWin = computeDarkWindow(refNow, pos.lat, pos.lon, pos.tz);
  st.darkWinState = darkWin?.state || null;
  const sunAltNext30 = computeSolarElevation(new Date(refNow.getTime() + 30 * 60000), pos.lat, pos.lon);

  if ((!Array.isArray(st.scoredHours) || !st.scoredHours.length) && Array.isArray(state.scoredHours) && state.scoredHours.length) {
    st.scoredHours = state.scoredHours;
  }
  const baseHrs = Array.isArray(st.scoredHours) && st.scoredHours.length ? st.scoredHours : state.scoredHours;
  const activeHrs = (localCloudyActive && Array.isArray(baseHrs) && baseHrs.length)
    ? [{ ...baseHrs[0], clear: 8, block: 92, score: effSc.total, scoreLow: effSc.total, scoreHigh: effSc.total }, ...baseHrs.slice(1)]
    : baseHrs;
  if (Array.isArray(activeHrs) && activeHrs.length) {
    state.scoredHours = activeHrs;
    state.bestAurora = pickBestInSlice(activeHrs.slice(0, 24));
  }

  // Frameless monochrome 1.5px SVG footnote items (traveler-relevant alerts + 1-tap local cloudy override)
  const heroTags = [];
  if (localCloudyActive) {
    heroTags.push(`<button type="button" class="meta-item meta-btn t-amber" data-local-cloudy="reset"><span>${tl('app.renderFromState_11', null, '恢復模型預報', 'Reset to forecast')}</span></button>`);
  }
  if (isExtremeCold) {
    heroTags.push(`<span class="meta-item t-red">${SVG_ICO_WARN}<span>${tl('app.renderFromState_12', { v: fmtTemp(wc0Int) }, `極寒 ${fmtTemp(wc0Int)}`, `Extreme cold (${fmtTemp(wc0Int)})`)}</span></span>`);
  } else if (isColdAdvisory) {
    heroTags.push(`<span class="meta-item t-amber">${SVG_ICO_WARN}<span>${tl('app.renderFromState_13', { v: fmtTemp(wc0Int) }, `嚴寒防凍 ${fmtTemp(wc0Int)}`, `Freezing (${fmtTemp(wc0Int)})`)}</span></span>`);
  }
  if (isBlowingSnow) {
    heroTags.push(`<span class="meta-item t-amber">${SVG_ICO_WARN}<span>${tl('app.renderFromState_14', null, '吹雪強風', 'Blowing snow')}</span></span>`);
  }
  if (state.bannerState.stormMinorTag && effSc.outOfZone !== 'low-lat') {
    heroTags.push(`<button type="button" class="meta-item meta-btn t-amber" data-open-trust="storm" aria-haspopup="dialog" aria-controls="trustSheet">${SVG_ICO_BOLT}<span>${escapeHtml(state.bannerState.stormMinorTag)}</span>${SVG_ICO_CHEV_R}</button>`);
  }
  if (urbanGlare.level === 'strong' && !effSc.isTooBright && !effSc.outOfZone && !urbanGlare.stormPierces) {
    heroTags.push(`<button type="button" class="meta-item meta-btn t-muted" data-open-trust="light" aria-haspopup="dialog" aria-controls="trustSheet">${SVG_ICO_WARN}<span>${escapeHtml(urbanGlare.tagText)}</span>${SVG_ICO_CHEV_R}</button>`);
  }
  if (!localCloudyActive && !effSc.isTooBright && !effSc.outOfZone && !noaaBlind && sc.skyScore >= 45) {
    heroTags.push(`<button type="button" class="meta-item meta-btn t-muted" data-local-cloudy="set"><span>${tl('app.renderFromState_15', null, '現場其實陰天？', 'Cloudy here?')}</span></button>`);
  }
  if (effSc.isTooBright && !effSc.outOfZone && !noaaBlind) {
    const b = state.bestAurora;
    if (b && b.time && Number.isFinite(b.score) && b.score >= 18) {
      const bCol = b.score >= 40 ? 't-green' : 't-amber';
      heroTags.push(`<span class="meta-item ${bCol}"><span>${tl('app.renderFromState_16', { v: escapeHtml(b.time), v2: Math.round(b.score) }, `今晚 ${escapeHtml(b.time)} 最佳 · 預估 ${Math.round(b.score)}/99`, `Best tonight ${escapeHtml(b.time)} · est. ${Math.round(b.score)}/99`)}</span></span>`);
    }
  }
  if (!heroTags.length && scNext && !effSc.outOfZone) {
    if (noaaBlind) {
      heroTags.push(`<span class="meta-item t-muted"><span>${tl('app.renderFromState_17', null, '僅晴空預報可用', 'Sky forecast only')}</span></span>`);
    } else if (!effSc.isTooBright) {
      const diff = scNext.total - effSc.total;
      const trendTxt = diff >= 6 ? (tl('app.renderFromState_18', null, '未來 1 小時趨勢上升', 'Rising next hour')) : (diff <= -6 ? (tl('app.renderFromState_19', null, '未來 1 小時趨勢轉弱', 'Fading next hour')) : (tl('app.renderFromState_20', null, '未來 1 小時變化不大', 'Steady next hour')));
      heroTags.push(`<span class="meta-item t-muted"><span>${trendTxt}</span></span>`);
    }
  }
  setHtml('heroTags', heroTags.join(''));

  const localizedNights3 = multiDayPts
    ? summarize3NightOutlook({
        cloudPoints: multiDayPts, kpForecast: kpForecast || [], currentKp: kp,
        lat: pos.lat, lon: pos.lon, timeZone: pos.tz, nowDate: refNow,
        enlilForecast: enlilForecast || null,
        chartHours: activeHrs
      })
    : nights3;
  state.localizedNights3 = localizedNights3;

  const compassSum = summarizeCompass(effDirResults, getLang(), compassOpts);
  const bestDir = (compassSum?.good && compassSum.bestKey && compassSum.bestKey !== 'here' && Array.isArray(effDirResults))
    ? effDirResults.find(d => d && d.key === compassSum.bestKey)
    : null;
  const escapeSummary = (localCloudyActive && bestDir)
    ? { label: tDirLabel(bestDir, getLang()), clear3h: Math.max(0, Math.min(100, Math.round(100 - bestDir.avg3h))) }
    : null;

  const act = synthesizeTonightAction({
    lat: pos.lat, lon: pos.lon, sc: effSc, scNext, bal: safeBal, goesSub, fmiMag, substormPhase,
    bestDark, dirResults: effDirResults, nights3: localizedNights3, darkWin,
    kp, mlt: mltNow ?? null, effMoonPct: moon.effMoonPct, compassOpts,
    nowHour: Array.isArray(hereHrs) && hereHrs.length ? hereHrs[0] : null,
    travelMode: state.travelMode, nowDate: refNow, timeZone: pos.tz
  });
  const heroVm = buildHeroViewModel({
    pos, sc: effSc, kp, mltNow, darkWin, act, activeHrs, localizedNights3,
    refNowMs: refNow.getTime(), urbanGlare, noaaBlind,
    skyRange, localCloudyOverride: localCloudyActive, escapeSummary, sunAltNow, en, lang: getLang()
  });
  state.lastHeroVm = heroVm;
  const {
    aurSubHtml, heroCue, heroSub,
    headline, pillTone, showDualTrack,
    eyeText, eyeTone, camText, camTone
  } = heroVm;

  document.body.classList.remove('is-loading');
  renderGauge(effSc, {
    isTooBright: effSc.isTooBright,
    sunAltNow,
    noaaBlind,
    skyRange,
    localCloudyOverride: localCloudyActive,
    moon,
    skySubHtml: skyParts.map(p => `<span class="meta-item nowrap">${p}</span>`).join(''),
    aurSubHtml,
    darkSubHtml: formatDarkCountdownSub({ darkWin, moon, en, lang: getLang(), sunAltNow, sunAltNext30, darkScore: effSc.darkScore })
  });

  const ringBtn = $('ringBtn');
  if (ringBtn) ringBtn.dataset.tone = pillTone || 'muted';
  setText('vHeadline', headline || heroCue);
  const titleEl = $('vTitle');
  if (titleEl) {
    titleEl.textContent = heroCue;
    titleEl.style.display = heroCue ? '' : 'none';
  }
  const leadEl = $('vLead');
  if (leadEl) {
    leadEl.textContent = heroSub;
    leadEl.style.display = heroSub ? '' : 'none';
  }
  const dtWrap = $('dualTrack');
  if (dtWrap) {
    dtWrap.style.display = showDualTrack ? '' : 'none';
    const eyeEl = $('dtEyeVal');
    const camEl = $('dtCamVal');
    if (eyeEl) { eyeEl.textContent = eyeText; eyeEl.className = `dt-val dt-${eyeTone || 'muted'}`; }
    if (camEl) { camEl.textContent = camText; camEl.className = `dt-val dt-${camTone || 'muted'}`; }
  }
  renderStandbyHud(true);
  const actBtn = $('vActionBtn');
  if (actBtn) {
    state.lastBestDirPosKey = posBucketKey;
    state.lastBestDirKey = (compassSum?.good && compassSum.bestKey && compassSum.bestKey !== 'here') ? compassSum.bestKey : null;
    const isCloudyNight = !effSc.isTooBright && !effSc.outOfZone && effSc.skyScore < 45;
    const worthDriveNow = Boolean(localCloudyActive || act.auroraWorthDriving || act.actionType === 'drive');
    const hasCamRegion = Boolean(getActiveSkyCamRegion(pos.lat, pos.lon));
    if (bestDir && isCloudyNight && worthDriveNow) {
      const clear3h = Math.max(0, Math.min(100, Math.round(100 - bestDir.avg3h)));
      const kmVal = Number.isFinite(bestDir.roadKm) ? bestDir.roadKm : (Number.isFinite(bestDir.distKm) ? bestDir.distKm : Math.round(computeDistanceKm(pos.lat, pos.lon, bestDir.lat, bestDir.lon)));
      const drv = bestDir.isGeneric ? '' : fmtWinterDrive(kmVal, en);
      const bestDirLbl = tDirLabel(bestDir, getLang());
      const mainT = tl('app.renderFromState_21', { v: escapeHtml(bestDirLbl), clear3h, v2: padLatinInZh('', escapeHtml(bestDirLbl), '找晴空') }, `${padLatinInZh('', escapeHtml(bestDirLbl), '找晴空')}（晴空 ${clear3h}%）`, `Clear skies ${escapeHtml(bestDirLbl)} (${clear3h}% clear)`);
      const retWarn = bestDir.returnHazard
        ? (tl('app.renderFromState_22', null, ' · ⚠ 回程恐轉強風雪', ' · ⚠ return trip windy/snowy'))
        : '';
      const subT = bestDir.isGeneric
        ? (tl('app.renderFromState_23', { kmVal, retWarn }, `直線 ~${kmVal} km · 出發前請確認路況${retWarn}`, `~${kmVal} km straight-line · verify road${retWarn}`))
        : (tl('app.renderFromState_24', { drv, kmVal, v: drv || 'check winter roads', retWarn, v2: drv ? ` · 冬季車程${drv}` : '' }, `公路 ~${kmVal} km${drv ? ` · 冬季車程${drv}` : ''}${retWarn}`, `~${kmVal} km · ${drv || 'check winter roads'}${retWarn}`));
      actBtn.innerHTML = `<span class="cta-txt"><strong>${mainT}</strong><span class="cta-sub">${escapeHtml(subT)}</span></span>${SVG_ICO_ARR_R}`;
      actBtn.dataset.targetView = 'dir';
      actBtn.style.display = 'flex';
    } else if (localCloudyActive && hasCamRegion) {
      actBtn.innerHTML = `<span class="cta-txt"><strong>${tl('app.renderFromState_25', null, '查看即時天空實拍', 'Check live sky cams')}</strong></span>${SVG_ICO_ARR_R}`;
      actBtn.dataset.targetView = 'sat';
      actBtn.style.display = 'flex';
    } else if (act.ctaView && act.ctaLabel) {
      actBtn.innerHTML = `<span class="cta-txt"><strong>${escapeHtml(act.ctaLabel)}</strong></span>${SVG_ICO_ARR_R}`;
      actBtn.dataset.targetView = act.ctaView;
      actBtn.style.display = 'flex';
    } else if (isCloudyNight && worthDriveNow && compassSum?.good) {
      const fallbackLbl = tl('app.renderFromState_26', null, '查看 360° 周邊晴空', 'Check 360° clear skies');
      actBtn.innerHTML = `<span class="cta-txt"><strong>${fallbackLbl}</strong></span>${SVG_ICO_ARR_R}`;
      actBtn.dataset.targetView = 'dir';
      actBtn.style.display = 'flex';
    } else if (skyRange && skyRange.spread >= 35 && hasCamRegion && !effSc.isTooBright && !effSc.outOfZone) {
      actBtn.innerHTML = `<span class="cta-txt"><strong>${tl('app.renderFromState_27', null, '先看即時天空實拍確認', 'Verify with live sky cams')}</strong></span>${SVG_ICO_ARR_R}`;
      actBtn.dataset.targetView = 'sat';
      actBtn.style.display = 'flex';
    } else {
      actBtn.style.display = 'none';
    }
  }

  renderWaveCard(false);
  render3NightOutlook(localizedNights3);
  renderCompassPanel(effDirResults, pos, en, compassOpts);
  renderTrustStatGrid($, pos, getLang());

  const pMet = $('pMet');
  if (pMet) {
    const isYr = weatherSourceLabel === 'Yr.no 官方' || weatherSourceLabel === 'Yr.no官方' || weatherSourceLabel === 'Yr.no 全球備援';
    const srcLbl = isYr
      ? (tl('app.renderFromState_28', null, 'Yr.no 天氣', 'Yr.no Weather'))
      : (tl('app.renderFromState_29', null, 'Windy 雲圖', 'Windy Clouds'));
    pMet.textContent = `${srcLbl} ↗`;
    pMet.href = (usedMet || isYr)
      ? `https://www.yr.no/en/forecast/daily-table/${pos.lat.toFixed(3)},${pos.lon.toFixed(3)}`
      : `https://www.windy.com/${pos.lat.toFixed(3)}/${pos.lon.toFixed(3)}?clouds,${pos.lat.toFixed(3)},${pos.lon.toFixed(3)},8`;
  }
  state.syncedAtMs = refNow.getTime();
  state.syncPartial = !(noaaOk && hereHrs.length);
  renderSyncAge();
}

// ====== Live Data Orchestration & Offline Recovery ======
async function refreshAll(manual, { forceNoaa = false, bypassThrottle = false } = {}) {
  const nowMs = Date.now();
  if (!manual && state.isRefreshing) return;
  if (!manual && !bypassThrottle && nowMs - state.lastAttemptMs < 15000) return;

  try { state.activeRefreshCtrl?.abort(); } catch {}
  const ctrl = new AbortController();
  state.activeRefreshCtrl = ctrl;
  const mySeq = ++state.refreshSeq;
  const isCurrent = () => mySeq === state.refreshSeq;

  state.isRefreshing = true;
  state.lastAttemptMs = nowMs;
  document.body.classList.add('is-syncing');
  const pos = { ...state.pos };
  const en = isEn();
  const refBtns = [$('refBtn'), $('hdrRefBtn')].filter(Boolean);
  refBtns.forEach(b => { b.disabled = true; b.classList.add('spinning'); });

  const now = new Date();
  let moon = updateClockAndPhoto();

  // Instant Stale-While-Revalidate (SWR) paint: only hydrate offline cache on initial load or city switch,
  // never overwrite live on-screen data during a 5-min background auto-refresh for the same location.
  const prevPos = state.renderState?.pos;
  const sameCityRendered = Boolean(
    prevPos &&
    Math.abs(prevPos.lat - pos.lat) < 0.02 &&
    Math.abs(prevPos.lon - pos.lon) < 0.02
  );
  if (!forceNoaa && !sameCityRendered) {
    const swrHit = findMatchingOfflineCache(pos, nowMs);
    if (swrHit && (nowMs - swrHit.ts) < 20 * 60 * 1000) {
      const hydrated = hydrateOfflineState(swrHit, pos, nowMs);
      if (hydrated) {
        state.scoredHours = hydrated.scoredHours;
        state.bestAurora = hydrated.bestAurora;
        state.selectedHourIdx = hydrated.selectedHourIdx;
        state.renderState = hydrated.renderState;
        state.bannerState.offline = false;
        renderFromState(state.renderState);
        setText('syncTime', tl('app.refreshAll_1', null, '更新中…', 'Updating…'));
      }
    }
  }

  const cachedEnlil = readCachedEnlil(now.getTime());
  if (!cachedEnlil) {
    fetchEnlilBackground().then(parsed => {
      if (!parsed) return;
      writeCachedEnlil(parsed);
      if (state.renderState?.multiDayPts) {
        state.renderState.enlilForecast = parsed;
        state.renderState.nights3 = summarize3NightOutlook({
          cloudPoints: state.renderState.multiDayPts, kpForecast: state.renderState.kpForecast || [],
          currentKp: state.renderState.kp, lat: state.renderState.pos.lat, lon: state.renderState.pos.lon,
          timeZone: state.renderState.pos.tz, nowDate: state.renderState.fetchedAt || new Date(),
          enlilForecast: parsed, chartHours: state.renderState.scoredHours
        });
        render3NightOutlook(state.renderState.nights3);
      }
    });
  }

  let noaaOk = false, metOk = false;
  try {
    const [noaaRaw, wx] = await Promise.all([
      fetchNoaaBundle({ pos, now, signal: ctrl.signal, cachedEnlil, force: Boolean(forceNoaa), isCurrent, onProgress: renderNoaaSection }),
      fetchWeatherBundle({ pos, now, signal: ctrl.signal, isCurrent })
    ]);
    if (!isCurrent()) return;

    noaaOk = noaaRaw.noaaOk;
    metOk = wx.metOk;
    if (wx.resolvedTz && wx.resolvedTz !== 'auto') {
      pos.tz = wx.resolvedTz;
      if (state.pos.lat === pos.lat && state.pos.lon === pos.lon) state.pos.tz = wx.resolvedTz;
    }

    if (metOk && wx.hereHrs.length) {
      // Zero-Wipeout Continuity: if NOAA temporarily hiccuped (503 / 1-bar timeout), keep valid <=90m space-weather telemetry
      // instead of zeroing out auroraScore mid-storm, while honestly leaving noaaOk=false for the confidence badge.
      const swrNoaaFb = !noaaOk ? findMatchingOfflineCache(pos, nowMs, null, { maxFallbackKm: 150 }) : null;
      const noaa = !noaaOk
        ? mergePartialOutageNoaa(noaaRaw, state.renderState?.noaaOk ? state.renderState : (state.renderState?.kp != null ? state.renderState : swrNoaaFb), nowMs)
        : noaaRaw;

      state.bannerState.offline = false;
      syncBannerBudget();
      renderLocationHeader();
      moon = updateClockAndPhoto();

      const snap = computeLiveSnapshot({ pos, now, noaa, wx, moon });
      state.scoredHours = snap.scoredHours;
      state.bestAurora = snap.bestAurora;
      state.selectedHourIdx = snap.selectedHourIdx;
      state.renderState = snap.renderState;

      renderFromState(state.renderState);
      updateClockAndPhoto();
      maybeTriggerAlert(state.renderState?.effSc || state.lastScore || snap.renderState.sc, snap.renderState.goesSub, snap.renderState.scNext, snap.renderState.bal, pos, snap.renderState.fmiMag);

      // Only persist SWR cache when NOAA is live OR no valid cached NOAA exists (never overwrite good cached NOAA with empty nulls)
      if (noaaOk || noaa.noaaStaleFallback || !swrNoaaFb) {
        const verdict = evaluateVerdict({
          lat: pos.lat, lon: pos.lon, bestDark: snap.renderState.bestDark, kp: snap.renderState.kp,
          mlt: snap.renderState.mltNow, effMoonPct: moon.effMoonPct, scoreObj: snap.renderState.sc
        });
        writeSwrCacheEntry(pos, buildSwrPayload({
          pos, lang: getLang(), posName: getPosDisplayName(pos),
          snapshot: snap.renderState, verdict,
          skySub: $('fSkySub')?.textContent || '',
          aurSub: $('fAurSub')?.textContent || '',
          darkSub: $('fDarkSub')?.textContent || ''
        }));
      }
    } else if (noaaOk) {
      // Weather API down, but NOAA LIVE! Fuse brand-new live space weather onto cached/in-memory clouds so live storms still alert.
      const cached = findMatchingOfflineCache(pos, nowMs, null, { maxFallbackKm: 150 });
      const hydrated = cached ? hydrateOfflineState(cached, pos, nowMs) : null;
      const rescuedHere = (sameCityRendered && state.renderState?.hereHrs?.length)
        ? state.renderState.hereHrs
        : (hydrated?.renderState?.hereHrs || []);
      if (rescuedHere.length) {
        const rescuedWx = {
          metOk: false,
          hereHrs: rescuedHere,
          multiDayPts: (sameCityRendered && state.renderState?.multiDayPts?.length) ? state.renderState.multiDayPts : (hydrated?.renderState?.multiDayPts || []),
          dirResults: (sameCityRendered && state.renderState?.dirResults?.length) ? state.renderState.dirResults : (hydrated?.renderState?.dirResults || []),
          weatherSourceLabel: tl('app.refreshAll_2', null, '快取雲量', 'Cached sky'),
          usedMet: Boolean(sameCityRendered ? state.renderState?.usedMet : hydrated?.renderState?.usedMet),
          cloudConsensus: sameCityRendered ? state.renderState?.cloudConsensus : (hydrated?.renderState?.cloudConsensus || null),
          metarObs: sameCityRendered ? state.renderState?.metarObs : null,
          metarFusion: sameCityRendered ? state.renderState?.metarFusion : null,
          nowcastObs: null,
          ensMeta: sameCityRendered ? state.renderState?.ensMeta : null,
          bmaWeight2: null
        };
        const snap = computeLiveSnapshot({ pos, now, noaa: noaaRaw, wx: rescuedWx, moon });
        state.scoredHours = snap.scoredHours;
        state.bestAurora = snap.bestAurora;
        state.selectedHourIdx = snap.selectedHourIdx;
        state.renderState = snap.renderState;
        state.bannerState.offline = true;
        setText('pMet', tl('app.refreshAll_3', null, '雲量快取', 'Weather Cached'));
        setText('offlineTxt', tl('app.refreshAll_4', null, '氣象連線中斷：已套用快取雲量並結合最新即時 NOAA 太空天氣。', 'Weather feed offline: showing cached clouds with live NOAA space weather.'));
        syncBannerBudget();
        renderFromState(state.renderState);
        updateClockAndPhoto();
        maybeTriggerAlert(state.renderState?.effSc || state.lastScore || snap.renderState.sc, snap.renderState.goesSub, snap.renderState.scNext, snap.renderState.bal, pos, snap.renderState.fmiMag);
      } else {
        handleOfflineFallback(pos, { sameCityRendered });
      }
    } else {
      handleOfflineFallback(pos, { sameCityRendered });
    }
  } catch {
    if (isCurrent()) {
      document.body.classList.remove('is-loading');
      setText('pMet', tl('app.refreshAll_5', null, '氣象離線', 'Weather Offline'));
      if (!noaaOk) setText('pNoaa', tl('app.refreshAll_6', null, 'NOAA 離線 ↗', 'NOAA Offline ↗'));
    }
  } finally {
    if (isCurrent()) {
      state.isRefreshing = false;
      document.body.classList.remove('is-syncing');
      if (noaaOk || metOk) state.lastSyncMs = Date.now();
      if (manual) {
        toast(
          noaaOk && metOk
            ? (tl('app.refreshAll_7', null, '已更新最新官方預報', 'Forecast updated'))
            : (tl('app.refreshAll_8', null, '部分資料連線失敗', 'Partial connection error')),
          noaaOk && metOk ? 'success' : 'warn'
        );
      }
      refBtns.forEach(b => { b.disabled = false; b.classList.remove('spinning'); });
    }
  }
}

function handleOfflineFallback(pos, { sameCityRendered = false } = {}) {
  const en = isEn();
  document.body.classList.remove('is-loading');
  setText('pMet', tl('app.handleOfflineFallback_1', null, '氣象離線', 'Weather Offline'));
  state.bannerState.offline = true;

  // Tunnel / brief dead-zone continuity: if the user ALREADY has richer live data for this exact city on screen
  // (including live METAR, FMI/INTERMAGNET, radar nowcast), keep it intact instead of downgrading to stripped localStorage!
  if (sameCityRendered && state.renderState?.hereHrs?.length && state.syncedAtMs) {
    const minsAgo = Math.max(1, Math.round((Date.now() - state.syncedAtMs) / 60000));
    setText('offlineTxt', tl('app.handleOfflineFallback_2', { minsAgo, v: getPosDisplayName(pos) }, `訊號暫時中斷：保留 ${minsAgo} 分鐘前（${getPosDisplayName(pos)}）即時資料。`, `Offline: keeping ${minsAgo}m old live data (${getPosDisplayName(pos)}).`));
    syncBannerBudget();
    renderSyncAge();
    return;
  }

  const cached = findMatchingOfflineCache(pos, Date.now(), null, { maxFallbackKm: 150 });
  if (!cached) {
    document.body.classList.remove('is-loading');
    setText('offlineTxt', tl('app.handleOfflineFallback_3', { v: getPosDisplayName(pos) }, `網路訊號中斷：尚無「${getPosDisplayName(pos)}」的快取資料。`, `Offline: no cached forecast for ${getPosDisplayName(pos)} yet.`));
    const rb = $('ringBtn');
    if (rb) rb.dataset.tone = 'muted';
    const numEl = $('ringNum');
    if (numEl) { numEl.textContent = '--'; numEl.style.color = 'var(--muted)'; }
    const maxEl = $('ringMax');
    if (maxEl) maxEl.style.display = 'none';
    const tierEl = $('ringTier');
    if (tierEl) tierEl.textContent = tl('app.handleOfflineFallback_4', null, '· 離線', '· Offline');
    const grEl = $('ringGrade');
    if (grEl) { grEl.textContent = tl('app.handleOfflineFallback_5', null, '離線', 'Offline'); grEl.style.color = 'var(--muted)'; }
    setText('vHeadline', tl('app.handleOfflineFallback_6', null, '目前無網路且尚無快取', 'No Signal & No Cached Data'));
    const vt = $('vTitle');
    if (vt) {
      vt.textContent = tl('app.handleOfflineFallback_7', null, '請於有訊號處點上方「重試」同步，之後即可離線瀏覽', 'Connect briefly to sync forecast, or tap Retry above');
      vt.style.display = '';
    }
    const vl = $('vLead');
    if (vl) { vl.textContent = ''; vl.style.display = 'none'; }
    const dt = $('dualTrack');
    if (dt) dt.style.display = 'none';
    const offLbl = tl('app.handleOfflineFallback_8', null, '離線', 'Offline');
    for (const [vid, sid] of [['fSkyVal', 'fSkySub'], ['fAurVal', 'fAurSub'], ['fDarkVal', 'fDarkSub']]) {
      const ve = $(vid);
      if (ve) { ve.textContent = '--'; ve.style.color = 'var(--muted)'; }
      setText(sid, offLbl);
    }
    const confBtn = $('fcConfBtn');
    if (confBtn) {
      confBtn.classList.remove('warn');
      confBtn.innerHTML = `<span>${tl('app.handleOfflineFallback_9', null, '說明', 'Why?')}</span>${SVG_ICO_CHEV_R}`;
    }
    const syncEl = $('syncTime');
    if (syncEl) { syncEl.textContent = tl('app.handleOfflineFallback_10', null, '離線', 'Offline'); syncEl.style.color = 'var(--amber)'; }
    setText('homeBest', tl('app.handleOfflineFallback_11', null, '離線且尚無逐時快取', 'Hourly forecast unavailable offline'));
    setHtml('skyWaveChart', '');
    const chartBox = $('skyWaveChart')?.parentElement;
    if (chartBox) chartBox.style.display = 'none';
    const steppers = $('hrPrevBtn')?.parentElement;
    if (steppers) steppers.style.display = 'none';
    setText('hourDetail', tl('app.handleOfflineFallback_12', null, '恢復連線後將自動載入 24 小時雲量與極光趨勢。', 'Reconnect briefly to load 24h cloud and aurora trends.'));
    setHtml('outlookGrid', `<div class="muted" style="font-size:13px;padding:8px 2px;">${tl('app.handleOfflineFallback_13', null, '未來三晚預報需先完成一次連線同步後才可離線瀏覽。', '3-night outlook requires an initial sync before offline viewing.')}</div>`);
    setText('compassSummary', tl('app.handleOfflineFallback_14', null, '周邊晴空掃描需連線載入。', '360° clear-sky scan requires a signal.'));
    syncBannerBudget();
    return;
  }

  const minsAgo = Math.max(1, Math.round((Date.now() - cached.ts) / 60000));
  const fbDist = Number.isFinite(cached._fallbackDistKm) && cached._fallbackDistKm > 20 ? cached._fallbackDistKm : 0;
  const cachedPosLabel = fbDist
    ? (cached.posName || getPosDisplayName(pos) || '')
    : (getPosDisplayName(pos) || cached.posName || '');
  setText('offlineTxt', fbDist
    ? (tl('app.handleOfflineFallback_15', { minsAgo, cachedPosLabel, fbDist }, `離線模式：顯示約 ${fbDist} km 外（${cachedPosLabel}）${minsAgo} 分鐘前快取。`, `Offline: ${minsAgo}m old cache from ${cachedPosLabel} (~${fbDist} km away).`))
    : (tl('app.handleOfflineFallback_16', { minsAgo, cachedPosLabel }, `離線模式：顯示 ${minsAgo} 分鐘前（${cachedPosLabel}）快取資料。`, `Offline: ${minsAgo}m old cache (${cachedPosLabel}).`)));
  syncBannerBudget();

  const hydrated = hydrateOfflineState(cached, pos);
  if (hydrated) {
    state.scoredHours = hydrated.scoredHours;
    state.bestAurora = hydrated.bestAurora;
    state.selectedHourIdx = hydrated.selectedHourIdx;
    state.renderState = hydrated.renderState;
    renderFromState(state.renderState);
    return;
  }

  // Minimal legacy cache fallback (score + verdict only)
  const sameLang = cached.lang === getLang();
  const vCached = (sameLang && cached.v)
    ? cached.v
    : evaluateVerdict({
        lat: cached.lat, lon: cached.lon,
        bestDark: cached.bestDark || null, kp: cached.kp ?? null,
        mlt: cached.mlt ?? null, effMoonPct: cached.effMoonPct ?? 0, scoreObj: cached.score
      });
  renderGauge(cached.score, {
    isTooBright: cached.score.isTooBright,
    skySub: sameLang ? cached.skySub : (tl('app.handleOfflineFallback_17', null, '快取晴空', 'Cached sky')),
    aurSub: sameLang ? cached.aurSub : (tl('app.handleOfflineFallback_18', null, '快取極光', 'Cached aurora')),
    darkSub: sameLang ? cached.darkSub : (tl('app.handleOfflineFallback_19', null, '快取暗度', 'Cached sky'))
  });
  const vmCached = buildHeroViewModel({
    pos: { lat: cached.lat, lon: cached.lon }, sc: cached.score, kp: cached.kp ?? null,
    mltNow: cached.mlt ?? null, act: { title: vCached.title, lead: vCached.lead }, en, lang: getLang()
  });
  const rbC = $('ringBtn');
  if (rbC) rbC.dataset.tone = vmCached.pillTone || 'muted';
  setText('vHeadline', vmCached.headline || vCached.title);
  const vtC = $('vTitle');
  if (vtC) { vtC.textContent = vCached.title; vtC.style.display = vCached.title ? '' : 'none'; }
  const vlC = $('vLead');
  if (vlC) { vlC.textContent = vCached.lead || ''; vlC.style.display = vCached.lead ? '' : 'none'; }
  const dtC = $('dualTrack');
  if (dtC) {
    dtC.style.display = vmCached.showDualTrack ? '' : 'none';
    const eC = $('dtEyeVal'), cC = $('dtCamVal');
    if (eC) { eC.textContent = vmCached.eyeText; eC.className = `dt-val dt-${vmCached.eyeTone || 'muted'}`; }
    if (cC) { cC.textContent = vmCached.camText; cC.className = `dt-val dt-${vmCached.camTone || 'muted'}`; }
  }
}

// ====== User Actions ======
function clearGpsSuggestion() {
  state.gpsSuggestion = null;
  if (state.bannerState.gpsSuggest) {
    state.bannerState.gpsSuggest = false;
    syncBannerBudget();
  }
}

function renderGpsSuggestBanner() {
  const sug = state.gpsSuggestion;
  if (!sug || !state.bannerState.gpsSuggest) return;
  const en = isEn();
  const label = resolveCityDisplayName(sug, getLang());
  setText('gpsSuggestTxt', tl('app.renderGpsSuggestBanner_1', { label }, `偵測到目前在「${label}」附近，要切換到此處嗎？`, `Near ${label}: switch to live GPS?`));
  setText('gpsSuggestBtn', tl('app.renderGpsSuggestBanner_2', null, '切換到此處', 'Switch here'));
}

function resetCityAlertState() {
  state.activeAlert = null;
  state.alertTransition = null;
  state.lastAlertMs = 0;
  state.bannerState.stormSevere = false;
  state.bannerState.stormMinorTag = '';
  renderMonitorBar();
  syncBannerBudget();
}

function applyGpsPosition(lat, lon, accuracy, { closeSheet = true, autoFollow = false } = {}) {
  const myLocSeq = ++state.locationSeq;
  state.camUserPicked = false;
  state.urlHasExplicitPos = false;
  clearLocalCloudyOverride();
  if (!autoFollow) resetCityAlertState();
  clearGpsSuggestion();
  document.querySelectorAll('#presetChips .chip').forEach(c => c.classList.remove('on'));
  const matched = matchKnownCity(lat, lon);
  const fallback = `GPS (${lat.toFixed(2)}, ${lon.toFixed(2)})`;
  state.pos = {
    name: matched ? matched.zh : fallback,
    nameEn: matched ? matched.en : fallback,
    lat: +lat.toFixed(4), lon: +lon.toFixed(4),
    tz: matched ? matched.tz : 'auto',
    mode: 'gps', accuracy: Number.isFinite(accuracy) ? accuracy : null
  };
  renderLocationHeader();
  syncBrowserUrl();
  if (closeSheet) togglePicker(true);
  if (!autoFollow) haptic(10);
  const en = isEn();
  if (!(autoFollow && state.standbyOpen)) {
    toast(autoFollow
      ? (tl('app.applyGpsPosition_1', { v: getPosDisplayName() }, `已自動更新目前位置：${getPosDisplayName()}`, `Location updated: ${getPosDisplayName()}`))
      : (tl('app.applyGpsPosition_2', { v: getPosDisplayName() }, `已定位：${getPosDisplayName()}`, `Located: ${getPosDisplayName()}`)), 'success');
  }
  if (state.standbyOpen) renderStandbyHud(false);
  refreshAll(true);

  if (!matched) {
    reverseGeocodeBilingual(lat, lon).then(({ zhName, enName }) => {
      if (myLocSeq !== state.locationSeq) return;
      if (zhName || enName) {
        state.pos.name = zhName || enName || fallback;
        state.pos.nameEn = enName || (hasCjkChars(zhName) ? fallback : zhName) || fallback;
        renderLocationHeader();
        if (state.standbyOpen) renderStandbyHud(false);
        syncBrowserUrl();
        savePos(state.pos);
      }
    });
  }
}

async function checkSilentGpsUpdate(force = false) {
  if (state.urlHasExplicitPos) return;
  if (typeof navigator === 'undefined' || !navigator.geolocation) return;
  const nowMs = Date.now();
  if (!force && state.lastGpsCheckMs && (nowMs - state.lastGpsCheckMs < SILENT_GPS_INTERVAL_MS)) return;
  state.lastGpsCheckMs = nowMs;
  let permState = 'prompt';
  if (navigator.permissions?.query) {
    try {
      const status = await navigator.permissions.query({ name: 'geolocation' });
      permState = status?.state || 'prompt';
    } catch {}
  }
  // iOS Safari / Standalone PWA often reports 'prompt' (or lacks Permissions API) even after user tapped GPS in this session.
  // Allow silent car-chase relocation when user already granted GPS in this session and remains in live GPS mode.
  if (permState === 'granted') state.gpsGrantedSession = true;
  else if (state.gpsGrantedSession && state.pos.mode === 'gps' && permState !== 'denied') permState = 'granted';
  if (permState !== 'granted') return;

  const snapLocSeq = state.locationSeq;
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      if (snapLocSeq !== state.locationSeq) return;
      const { latitude: lat, longitude: lon, accuracy } = pos.coords;
      const decision = evaluateSilentGpsDecision({
        currentPos: state.pos, gpsLat: lat, gpsLon: lon,
        hasUrlOverride: state.urlHasExplicitPos, permissionState: permState,
        accuracyM: accuracy
      });
      if (decision.action === 'auto-switch') {
        applyGpsPosition(lat, lon, accuracy, { closeSheet: false, autoFollow: true });
      } else if (decision.action === 'refresh-coords') {
        state.pos.accuracy = Number.isFinite(accuracy) ? accuracy : state.pos.accuracy;
        savePos(state.pos);
      } else if (decision.action === 'suggest-nearby') {
        let dismissed = false;
        try { dismissed = sessionStorage.getItem('aurora_gps_suggest_dismissed') === '1'; } catch {}
        if (dismissed) return;
        const matched = matchKnownCity(lat, lon);
        const fallback = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;
        state.gpsSuggestion = {
          lat: +lat.toFixed(4), lon: +lon.toFixed(4),
          accuracy: Number.isFinite(accuracy) ? accuracy : null,
          name: matched ? matched.zh : fallback,
          nameEn: matched ? matched.en : fallback,
          tz: matched ? matched.tz : 'auto'
        };
        state.bannerState.gpsSuggest = true;
        renderGpsSuggestBanner();
        syncBannerBudget();
        if (!matched) {
          reverseGeocodeBilingual(lat, lon).then(({ zhName, enName }) => {
            if (!state.gpsSuggestion || snapLocSeq !== state.locationSeq) return;
            if (zhName || enName) {
              state.gpsSuggestion.name = zhName || enName || fallback;
              state.gpsSuggestion.nameEn = enName || (hasCjkChars(zhName) ? fallback : zhName) || fallback;
              renderGpsSuggestBanner();
            }
          });
        }
      }
    },
    () => {},
    { enableHighAccuracy: state.pos.mode === 'gps', timeout: 8000, maximumAge: 180000 }
  );
}

function pickPreset(nameZh, nameEn, lat, lon, btn) {
  state.locationSeq++;
  state.camUserPicked = false;
  state.urlHasExplicitPos = false;
  clearLocalCloudyOverride();
  resetCityAlertState();
  clearGpsSuggestion();
  document.querySelectorAll('#presetChips .chip').forEach(c => c.classList.remove('on'));
  btn?.classList.add('on');
  const tz = btn?.dataset?.tz || matchKnownCity(lat, lon)?.tz || 'auto';
  state.pos = { name: nameZh, nameEn, lat, lon, tz, mode: 'manual', accuracy: null };
  renderLocationHeader();
  syncBrowserUrl();
  haptic(8);
  togglePicker(true);
  const slug = normalizeCitySlug(state.pos);
  trackEvent(`city/${slug}`, `City: ${slug}`);
  refreshAll(true);
}

function useGPS() {
  const en = isEn();
  if (!navigator.geolocation) {
    state.pos.mode = 'gps-err'; renderLocationHeader();
    toast(tl('app.useGPS_1', null, '此瀏覽器不支援 GPS', 'GPS not supported'), 'error');
    return;
  }
  const gpsBtns = [$('gpsBtn'), $('railGpsBtn')].filter(Boolean);
  gpsBtns.forEach(b => { b.disabled = true; b.classList.add('spinning'); });
  const stopSpin = () => { gpsBtns.forEach(b => { b.disabled = false; b.classList.remove('spinning'); }); };
  const myLocSeq = ++state.locationSeq;
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      stopSpin();
      if (myLocSeq !== state.locationSeq) return;
      state.gpsGrantedSession = true;
      const { latitude: lat, longitude: lon, accuracy } = pos.coords;
      applyGpsPosition(lat, lon, accuracy, { closeSheet: true, autoFollow: false });
    },
    () => {
      stopSpin();
      if (myLocSeq !== state.locationSeq) return;
      state.pos.mode = 'gps-err'; renderLocationHeader();
      toast(tl('app.useGPS_2', null, 'GPS 權限被拒，請點地名手動切換', 'GPS permission denied; pick a city manually'), 'error');
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
  );
}

function clearSearchResults() {
  state.searchCandidates = [];
  const box = $('searchResults');
  if (box) { box.innerHTML = ''; box.style.display = 'none'; }
}

function applyPickedCity(found) {
  if (!found) return;
  clearSearchResults();
  state.camUserPicked = false;
  state.urlHasExplicitPos = false;
  clearLocalCloudyOverride();
  resetCityAlertState();
  clearGpsSuggestion();
  document.querySelectorAll('#presetChips .chip').forEach(c => c.classList.remove('on'));
  state.pos = {
    name: found.name, nameEn: found.nameEn,
    ...(found.nameJa ? { nameJa: found.nameJa } : {}),
    ...(found.nameKo ? { nameKo: found.nameKo } : {}),
    lat: found.lat, lon: found.lon, tz: found.tz,
    mode: 'manual', accuracy: null
  };
  renderLocationHeader(); syncBrowserUrl();
  const input = $('cityInput');
  if (input) input.value = '';
  haptic(8);
  togglePicker(true);
  refreshAll(true);
}

function renderSearchResults(candidates) {
  const box = $('searchResults');
  if (!box) return;
  const en = isEn();
  state.searchCandidates = candidates;
  if (!candidates.length) {
    box.innerHTML = '';
    box.style.display = 'none';
    return;
  }
  box.innerHTML = candidates.map((c, idx) => {
    const title = en ? (c.nameEn || c.name) : (getLang() === 'zh' ? c.name : resolveCityDisplayName(c, getLang()));
    const subParts = [];
    if (c.admin1 && !title.includes(c.admin1)) subParts.push(c.admin1);
    subParts.push(`${Math.abs(c.lat).toFixed(1)}°${c.lat >= 0 ? 'N' : 'S'}`);
    return `<button type="button" class="search-res-item" role="option" data-search-idx="${idx}"><span>${escapeHtml(title)}</span><span class="search-res-sub">${escapeHtml(subParts.join(' · '))}</span></button>`;
  }).join('');
  box.style.display = 'flex';
}

async function searchCity(e) {
  e.preventDefault();
  const input = $('cityInput');
  const btn = $('searchBtn');
  const rawQ = input?.value.trim() || '';
  if (!rawQ) return;
  const en = isEn();
  const myLocSeq = ++state.locationSeq;
  trackEvent('city-search', 'City Search');
  if (btn) { btn.disabled = true; btn.textContent = tl('app.searchCity_1', null, '搜尋中…', 'Searching…'); }
  try {
    const candidates = await geocodeCityCandidates(rawQ, 5);
    if (myLocSeq !== state.locationSeq) return;
    if (candidates.length === 1) {
      applyPickedCity(candidates[0]);
      return;
    }
    if (candidates.length > 1) {
      renderSearchResults(candidates);
      return;
    }
    clearSearchResults();
    toast(tl('app.searchCity_2', null, '找不到地名，可試英文拼法（如 Reykjavik）', 'City not found; try another spelling'), 'warn');
  } catch {
    clearSearchResults();
    toast(tl('app.searchCity_3', null, '搜尋連線失敗，請檢查網路', 'Search failed; check connection'), 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = tl('app.searchCity_4', null, '搜尋', 'Search'); }
  }
}

async function shareStatus() {
  const en = isEn();
  trackEvent('share-link', 'Share Link');
  const shareUrl = buildShareUrl(location.href, state.pos, getLang());
  const sc = state.renderState?.effSc || state.lastScore || state.renderState?.sc || null;
  const isBlind = Boolean(state.renderState?.noaaBlind) && !sc?.isTooBright && !sc?.outOfZone;
  const isLocalCloudy = Boolean(state.renderState?.localCloudyActive) && !sc?.isTooBright && !sc?.outOfZone;
  const best = state.bestAurora;
  let bestIsNextNight = false;
  if (best && Number.isFinite(best.dtMs)) {
    const tz = state.pos.tz || 'UTC';
    const refMs = Date.now();
    bestIsNextNight = getZoneParts(new Date(best.dtMs - 12 * 3600000), tz).dateStr
      !== getZoneParts(new Date(refMs - 12 * 3600000), tz).dateStr;
  }
  const { title, body } = buildShareStatusText({
    posName: getPosDisplayName(), sc, isBlind, isLocalCloudy,
    skyVal: $('fSkyVal')?.textContent || '', skySub: $('fSkySub')?.textContent || '',
    aurSub: $('fAurSub')?.textContent || '', cueText: $('vTitle')?.textContent || '',
    best, bestIsNextNight, lang: getLang()
  });
  const txt = `${body}\n${shareUrl}`;
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try { await navigator.share({ title, text: body, url: shareUrl }); return; }
    catch (err) { if (err && err.name === 'AbortError') return; }
  }
  if (navigator.clipboard) {
    navigator.clipboard.writeText(txt)
      .then(() => toast(tl('app.shareStatus_1', null, '已複製分享摘要與連結', 'Summary copied to clipboard'), 'success'))
      .catch(() => toast(tl('app.shareStatus_2', null, '請直接複製網址分享', 'Please copy the URL directly'), 'info'));
  } else {
    toast(tl('app.shareStatus_3', null, '請直接複製網址分享', 'Please copy the URL directly'), 'info');
  }
}

async function shareForecastCard() {
  const en = isEn();
  trackEvent('share-card', 'Share PNG Card');
  const btns = [$('homeShareCardBtn'), $('shareCardBtn'), $('hdrShareCardBtn')].filter(Boolean);
  btns.forEach(b => { b.disabled = true; });
  try {
    const shareUrl = buildShareUrl(location.href, state.pos, getLang());
    const sc = state.renderState?.effSc || state.lastScore || state.renderState?.sc || null;
    const best = state.bestAurora;
    const tz = state.pos.tz || 'UTC';
    const nowCard = new Date();
    let bestIsNextNight = false;
    if (best && Number.isFinite(best.dtMs)) {
      const refMs = nowCard.getTime();
      bestIsNextNight = getZoneParts(new Date(best.dtMs - 12 * 3600000), tz).dateStr
        !== getZoneParts(new Date(refMs - 12 * 3600000), tz).dateStr;
    }
    const clkRaw = $('clk')?.textContent?.trim() || '';
    const zpNow = getZoneParts(nowCard, tz);
    const mdStr = zpNow?.dateStr ? fmtMonthDay(zpNow.dateStr, en) : '';
    const hmStr = clkRaw || ((zpNow?.hourStr && zpNow?.minStr) ? `${zpNow.hourStr}:${zpNow.minStr}` : '');
    const localTimeStr = hmStr
      ? (tl('app.shareForecastCard_1', { v: mdStr ? `${mdStr} · ` : '', hmStr, v2: mdStr ? `${mdStr} ` : '' }, `${mdStr ? `${mdStr} ` : ''}${hmStr} 當地`, `${mdStr ? `${mdStr} · ` : ''}${hmStr} Local`))
      : '';
    const readPillarSub = (id) => {
      const el = $(id);
      if (!el) return '';
      const items = el.querySelectorAll('.meta-item');
      if (items.length > 1) return [...items].map(n => n.textContent.trim()).filter(Boolean).join(' · ');
      return (el.textContent || '').trim();
    };
    const payload = buildShareCardPayload({
      pos: state.pos,
      posName: getPosDisplayName(),
      sc,
      skyVal: $('fSkyVal')?.textContent || '--',
      skySub: readPillarSub('fSkySub'),
      aurVal: $('fAurVal')?.textContent || '--',
      aurSub: readPillarSub('fAurSub'),
      darkVal: $('fDarkVal')?.textContent || '--',
      darkSub: readPillarSub('fDarkSub'),
      heroCue: $('vTitle')?.textContent?.trim() || $('vHeadline')?.textContent?.trim() || '',
      bestAurora: best,
      bestIsNextNight,
      nights3: state.localizedNights3 || state.renderState?.nights3 || [],
      localTimeStr,
      noaaBlind: Boolean(state.renderState?.noaaBlind),
      localCloudyOverride: Boolean(state.renderState?.localCloudyActive),
      lang: getLang()
    });
    haptic(8);
    const res = await exportShareCardPng(payload, shareUrl);
    if (res.ok && res.method === 'download') {
      toast(tl('app.shareForecastCard_2', null, '已存下預報圖卡', 'Forecast card saved'), 'success');
    } else if (res.ok && res.method === 'native-share') {
      toast(tl('app.shareForecastCard_3', null, '已開啟圖卡分享選單', 'Forecast card ready to share'), 'success');
    } else if (!res.ok) {
      toast(tl('app.shareForecastCard_4', null, '無法產生圖卡，請改用分享連結', 'Could not create card; try Share link instead'), 'warn');
    }
  } catch {
    toast(tl('app.shareForecastCard_5', null, '無法產生圖卡，請改用分享連結', 'Could not create card; try Share link instead'), 'warn');
  } finally {
    btns.forEach(b => { b.disabled = false; });
  }
}

function tripKey(city) {
  return `${Number(city.lat).toFixed(2)},${Number(city.lon).toFixed(2)}`;
}

function renderTripWatchlist() {
  const listEl = $('tripList');
  const pinBtn = $('tripPinBtn');
  const cmpBtn = $('tripCompareBtn');
  if (!listEl) return;
  const en = isEn();
  const pinnedNow = isCityInWatchlist(state.watchlist, state.pos);
  if (pinBtn) {
    pinBtn.classList.toggle('on', pinnedNow);
    pinBtn.textContent = pinnedNow
      ? (tl('app.renderTripWatchlist_1', null, '★ 已釘選', '★ Pinned'))
      : (tl('app.renderTripWatchlist_2', null, '☆ 釘選目前地點', '☆ Pin current'));
  }
  if (cmpBtn) {
    cmpBtn.style.display = state.watchlist.length >= 2 ? '' : 'none';
    cmpBtn.disabled = state.isComparingTrip;
    cmpBtn.textContent = state.isComparingTrip
      ? (tl('app.renderTripWatchlist_3', null, '比較中…', 'Comparing…'))
      : (tl('app.renderTripWatchlist_4', null, '比較今晚晴空', 'Compare tonight'));
  }
  if (!state.watchlist.length) {
    listEl.innerHTML = `<div class="trip-empty">${tl('app.renderTripWatchlist_5', null, '釘選 2–5 個行程城市，隨時一鍵比較今晚哪裡晴空率最高。', 'Pin 2–5 cities from your trip to compare tonight’s clearest sky in one tap.')}</div>`;
    renderDesktopRailCities();
    return;
  }

  const nowMs = Date.now();
  let bestKey = null;
  let bestClear = -1;
  let comparedCount = 0;
  for (const c of state.watchlist) {
    const info = state.tripCompareMap[tripKey(c)];
    if (info && Number.isFinite(info.clearPct) && (nowMs - info.ts < 30 * 60000)) {
      comparedCount++;
      if (info.clearPct > bestClear) { bestClear = info.clearPct; bestKey = tripKey(c); }
    }
  }

  listEl.innerHTML = state.watchlist.map((c, idx) => {
    const k = tripKey(c);
    const isActive = computeDistanceKm(c.lat, c.lon, state.pos.lat, state.pos.lon) < 15;
    const isBest = comparedCount >= 2 && k === bestKey && bestClear >= 40;
    const cmp = state.tripCompareMap[k];
    let statTxt = '';
    if (cmp && Number.isFinite(cmp.clearPct) && (nowMs - cmp.ts < 30 * 60000)) {
      const tempPart = Number.isFinite(cmp.temp) ? ` · ${fmtTemp(cmp.temp)}` : '';
      const timePart = cmp.bestTime ? ` ${cmp.bestTime}` : '';
      statTxt = isBest
        ? (tl('app.renderTripWatchlist_6', { clearPct: cmp.clearPct, timePart }, `★ 最晴 ${cmp.clearPct}%${timePart}`, `★ Clearest ${cmp.clearPct}%${timePart}`))
        : (tl('app.renderTripWatchlist_7', { clearPct: cmp.clearPct, tempPart }, `晴空 ${cmp.clearPct}%${tempPart}`, `${cmp.clearPct}% clear${tempPart}`));
    } else {
      const swr = findMatchingOfflineCache(c);
      if (swr && Number.isFinite(swr.score?.skyScore)) {
        statTxt = tl('app.renderTripWatchlist_8', { skyScore: swr.score.skyScore }, `快取晴空 ${swr.score.skyScore}%`, `Cached ${swr.score.skyScore}%`);
      } else {
        statTxt = tl('app.renderTripWatchlist_9', null, '點此查看', 'Tap to view');
      }
    }
    const label = resolveCityDisplayName(c, getLang());
    return `<div class="trip-row">
      <button type="button" class="trip-item${isActive ? ' active' : ''}${isBest ? ' best' : ''}" data-trip-idx="${idx}">
        <span class="trip-name">${escapeHtml(label)}</span>
        <span class="trip-stat">${escapeHtml(statTxt)}</span>
      </button>
      <button type="button" class="trip-del" data-trip-del="${idx}" aria-label="${tl('app.renderTripWatchlist_10', null, '移除', 'Remove')} ${escapeHtml(label)}">✕</button>
    </div>`;
  }).join('');
  renderDesktopRailCities();
}

function togglePinCurrentCity() {
  const en = isEn();
  const res = toggleWatchlistCity(state.watchlist, state.pos);
  state.watchlist = res.list;
  haptic(8);
  if (res.full) {
    toast(tl('app.togglePinCurrentCity_1', null, '行程清單已達上限（最多 5 個城市）', 'Trip watchlist is full (max 5 cities)'), 'warn');
  } else if (res.pinned) {
    trackEvent('trip-pin', 'Trip Pin City');
    toast(tl('app.togglePinCurrentCity_2', { v: getPosDisplayName() }, `已加入我的行程：${getPosDisplayName()}`, `Pinned to My Trip: ${getPosDisplayName()}`), 'success');
  } else {
    toast(tl('app.togglePinCurrentCity_3', { v: getPosDisplayName() }, `已移出我的行程：${getPosDisplayName()}`, `Removed from My Trip: ${getPosDisplayName()}`), 'info');
  }
  renderTripWatchlist();
}

async function compareTripCities() {
  const en = isEn();
  if (state.isComparingTrip || state.watchlist.length < 2) return;
  trackEvent('trip-compare', 'Trip Compare Tonight');
  state.isComparingTrip = true;
  renderTripWatchlist();
  const nowDate = new Date();
  const nowSec = Math.floor(nowDate.getTime() / 1000);
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 7500) : null;
  try {
    // Single batched Open-Meteo multi-coordinate call (1 HTTP request instead of up to 5)
    const lats = state.watchlist.map(c => c.lat.toFixed(4)).join(',');
    const lons = state.watchlist.map(c => c.lon.toFixed(4)).join(',');
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,temperature_2m&forecast_days=2&timeformat=unixtime&timezone=auto`;
    const res = await fetch(url, { signal: ctrl?.signal });
    let populated = 0;
    if (res.ok) {
      const raw = await res.json();
      const list = Array.isArray(raw) ? raw : [raw];
      state.watchlist.forEach((c, idx) => {
        const data = list[idx];
        const h = data?.hourly;
        if (!h?.time?.length) return;
        let bestClear = -1;
        let bestTime = '';
        let bestTemp = null;
        let fallbackClear = null;
        let fallbackTemp = null;
        const tz = data.timezone || c.tz || 'UTC';
        for (let i = 0; i < h.time.length; i++) {
          const ts = h.time[i];
          if (ts < nowSec - 1800 || ts > nowSec + 18 * 3600) continue;
          const low = h.cloud_cover_low?.[i];
          const mid = h.cloud_cover_mid?.[i];
          const high = h.cloud_cover_high?.[i];
          const tot = h.cloud_cover?.[i];
          const block = (Number.isFinite(low) && Number.isFinite(mid) && Number.isFinite(high))
            ? computeEffectiveCloud(low, mid, high, 0, Number.isFinite(tot) ? tot : null)
            : (Number.isFinite(tot) ? Math.round(tot) : 50);
          const clear = Math.max(0, Math.min(100, 100 - block));
          const temp = Number.isFinite(h.temperature_2m?.[i]) ? Math.round(h.temperature_2m[i]) : null;
          if (fallbackClear === null) { fallbackClear = clear; fallbackTemp = temp; }
          const sunAlt = computeSolarElevation(new Date(ts * 1000), c.lat, c.lon);
          if (sunAlt < -4 && clear > bestClear) {
            bestClear = clear;
            bestTemp = temp;
            const zp = getZoneParts(new Date(ts * 1000), tz);
            bestTime = `${zp.hourStr}:00`;
          }
        }
        const finalClear = bestClear >= 0 ? bestClear : (fallbackClear ?? 0);
        const finalTemp = bestClear >= 0 ? bestTemp : fallbackTemp;
        state.tripCompareMap[tripKey(c)] = { clearPct: finalClear, bestTime, temp: finalTemp, ts: Date.now() };
        populated++;
      });
    }
    if (populated === 0) {
      // Resilient fallback: global MET Norway Locationforecast 2.0 when Open-Meteo is rate-limited (HTTP 429)
      const metList = await Promise.all(state.watchlist.map(c => fetchMetNorwayPoint(c.lat, c.lon, ctrl?.signal).catch(() => null)));
      state.watchlist.forEach((c, idx) => {
        const met = metList[idx];
        if (!met) return;
        const tz = c.tz || matchKnownCity(c.lat, c.lon, 1.5)?.tz || 'UTC';
        const hrs = parseMetNorwayHourly12(met, c.lat, c.lon, tz, nowDate, 18);
        if (!hrs.length) return;
        let bestClear = -1;
        let bestTime = '';
        let bestTemp = null;
        let fallbackClear = null;
        let fallbackTemp = null;
        for (const hr of hrs) {
          const clear = Math.max(0, Math.min(100, Math.round(100 - hr.block)));
          const temp = Number.isFinite(hr.temp) ? Math.round(hr.temp) : null;
          if (fallbackClear === null) { fallbackClear = clear; fallbackTemp = temp; }
          if (hr.sunAlt < -4 && clear > bestClear) {
            bestClear = clear;
            bestTemp = temp;
            bestTime = hr.time || '';
          }
        }
        const finalClear = bestClear >= 0 ? bestClear : (fallbackClear ?? 0);
        const finalTemp = bestClear >= 0 ? bestTemp : fallbackTemp;
        state.tripCompareMap[tripKey(c)] = { clearPct: finalClear, bestTime, temp: finalTemp, ts: Date.now() };
      });
    }
    let winner = null;
    let maxClr = -1;
    for (const c of state.watchlist) {
      const info = state.tripCompareMap[tripKey(c)];
      if (info && info.clearPct > maxClr) { maxClr = info.clearPct; winner = c; }
    }
    if (winner && maxClr >= 0) {
      const wName = resolveCityDisplayName(winner, getLang());
      toast(tl('app.compareTripCities_1', { wName, maxClr }, `今晚最晴：${wName}（晴空 ${maxClr}%）`, `Clearest tonight: ${wName} (${maxClr}%)`), 'success');
    } else {
      toast(tl('app.compareTripCities_2', null, '暫時無法比較，請檢查網路連線', 'Could not fetch comparison; check network'), 'warn');
    }
  } catch {
    toast(tl('app.compareTripCities_3', null, '暫時無法比較，請檢查網路連線', 'Could not fetch comparison; check network'), 'warn');
  } finally {
    if (timer) clearTimeout(timer);
    state.isComparingTrip = false;
    renderTripWatchlist();
  }
}

// ====== Trust, Telemetry & Sources Bottom-Sheet ======
function renderTrustSheetLive(expOpt = null, scOpt = null, rawTelemetry = null, metarNote = null, stOpt = null) {
  const stLive = stOpt || state.renderState;
  const exp = expOpt || state.explainState;
  const sc = scOpt || stLive?.effSc || state.lastScore || stLive?.sc;
  if (!exp || !sc) return;
  state.explainState = exp;
  if (rawTelemetry !== null) state.lastRawTelemetry = rawTelemetry;
  if (metarNote !== null) state.lastMetarNote = metarNote;
  const effTelemetry = rawTelemetry !== null ? rawTelemetry : (state.lastRawTelemetry || '');
  const effMetarNote = metarNote !== null ? metarNote : (state.lastMetarNote || '');
  const en = isEn();
  const colOut = scoreCssColor(sc.color);
  const isBlind = Boolean(stLive?.noaaBlind) && !sc.isTooBright && !sc.outOfZone;
  const isLocalCloudy = Boolean(stLive?.localCloudyActive) && !sc.isTooBright && !sc.outOfZone;

  setHtml('tsLiveTitle', isBlind
    ? (tl('app.renderTrustSheetLive_1', null, 'NOAA 資料暫時離線 <strong id="tsLiveTotal" style="color:var(--amber)">（僅顯示雲量與暗度）</strong>', 'NOAA feed is offline <strong id="tsLiveTotal" style="color:var(--amber)">(sky &amp; darkness only)</strong>'))
    : (tl('app.renderTrustSheetLive_2', { colOut, total: sc.total }, `為何現在指數是 <strong id="tsLiveTotal" style="color:${colOut}">${sc.total}/99</strong>？`, `Why is the score <strong id="tsLiveTotal" style="color:${colOut}">${sc.total}/99</strong> now?`)));
  const setCell = (id, html, col) => { const el = $(id); if (el) { el.innerHTML = html; el.style.color = col; } };
  const skyEffPct = Number.isFinite(exp.breakdown?.skyFactor)
    ? Math.round(exp.breakdown.skyFactor * 100)
    : sc.skyScore;
  const darkEffPct = sc.isTooBright
    ? 0
    : (Number.isFinite(exp.breakdown?.darkFactor) ? Math.round(exp.breakdown.darkFactor * 100) : sc.darkScore);
  setText('tsLblSky', isLocalCloudy
    ? (tl('app.renderTrustSheetLive_3', null, '現場回報晴空', 'Local report'))
    : (skyEffPct !== sc.skyScore
        ? (tl('app.renderTrustSheetLive_4', null, '晴空係數', 'Sky factor'))
        : term(TERMS.clearSky, getLang())));
  setCell('tsValSky', `${skyEffPct}<span class="ts-unit">%</span>`, isLocalCloudy ? 'var(--amber)' : barColor(sc.skyScore));
  setCell('tsValAur', isBlind ? (tl('app.renderTrustSheetLive_5', null, '離線', 'Offline')) : `${sc.auroraScore}<span class="ts-unit">/100</span>`, isBlind ? 'var(--amber)' : barColor(sc.auroraScore));
  setCell('tsValDark', `${darkEffPct}<span class="ts-unit">%</span>`, sc.isTooBright ? 'var(--blue)' : barColor(sc.darkScore));
  setCell('tsValOut', isBlind ? '--' : `${sc.total}<span class="ts-unit">/99</span>`, isBlind ? 'var(--amber)' : colOut);

  const badge = $('tsLiveBadge');
  if (badge) {
    if (isBlind) {
      badge.textContent = tl('app.renderTrustSheetLive_6', null, 'NOAA 離線', 'NOAA offline');
      badge.className = 'ts-badge warn';
    } else if (isLocalCloudy) {
      badge.textContent = tl('app.renderTrustSheetLive_7', null, '現場陰天', 'Cloudy here');
      badge.className = 'ts-badge block';
    } else {
      const bCls = exp.score.statusTier === 'optimal'
        ? 'ok'
        : (exp.bottleneck.key === 'gate-low-lat' || exp.bottleneck.key === 'clouds' ? 'block' : (exp.bottleneck.key === 'gate-daylight' || exp.bottleneck.key === 'quiet-aurora' ? 'info' : 'warn'));
      badge.textContent = exp.bottleneck.label;
      badge.className = `ts-badge ${bCls}`;
    }
  }
  if (isBlind) {
    setText('tsDiagTxt', tl('app.renderTrustSheetLive_8', null, '目前無法取得 NOAA 即時太陽風與極光資料，以下先提供當地雲量與夜空暗度，待連線恢復後將自動更新完整指數。', 'NOAA live space-weather feeds are offline right now. Showing local sky and darkness only until feeds reconnect.'));
  } else {
    const localNote = isLocalCloudy
      ? (tl('app.renderTrustSheetLive_9', null, '已依你回報的「現場陰天」暫將目前晴空設為 8%（30 分鐘後自動恢復）。', 'Using your local cloudy report (clear sky set to 8% for 30 min). '))
      : '';
    const diagBase = exp.bottleneck.headline || '';
    const skyDeltaNote = (!isLocalCloudy && skyEffPct !== sc.skyScore && sc.skyScore > 0 && !/(?:晴空係數|sky factor|晴天係数|맑음 계수|晴空系数)/i.test(diagBase))
      ? (tl('app.renderTrustSheetLive_10', { skyEffPct }, `晴空係數 ${skyEffPct}% 已計入薄雲透光。`, ` Sky factor ${skyEffPct}% reflects thin-cloud transmittance.`))
      : '';
    setText('tsDiagTxt', `${localNote}${diagBase}${skyDeltaNote}`);
  }
  const mn = $('tsMetarNote');
  if (mn) {
    if (effMetarNote) {
      mn.style.display = 'block';
      mn.textContent = `◎ ${effMetarNote}`;
    } else {
      mn.style.display = 'none';
      mn.textContent = '';
    }
  }
  const ln = $('tsLightNote');
  if (ln) {
    const posLive = stLive?.pos || state.pos;
    const geomLive = computeViewingGeometry({
      lat: posLive.lat, lon: posLive.lon,
      kp: Math.max(stLive?.kp ?? 0, sc.effKp ?? 0), mlt: stLive?.mltNow ?? null, pdyn: stLive?.bal?.nowPdyn ?? null, lang: getLang()
    });
    const glareLive = estimateUrbanSkyglow({
      lat: posLive.lat, lon: posLive.lon, geom: geomLive,
      auroraScore: sc.auroraScore, effMoonPct: stLive?.moon?.effMoonPct ?? 0, lang: getLang()
    });
    const lightNote = formatLightPollutionNote({ urbanGlare: glareLive, pos: posLive, sc, en, lang: getLang() });
    ln.style.display = 'block';
    ln.className = `ts-light-note${lightNote.isUrban ? ' is-urban' : ''}`;
    ln.textContent = lightNote.text;
  }
  setText('tsConfBadge', exp.confidence.badgeText);
  setText('tsConfRow', `${exp.confidence.badgeText}${effTelemetry ? ` · ${effTelemetry}` : ''}`);
  const sn = $('tsStormNote');
  if (sn) {
    const stormInfo = formatStormAlertDetail({
      scales: stLive?.noaaScales,
      noaaAlert: stLive?.noaaAlert,
      sc,
      liveKp: stLive?.kp ?? null,
      effKp: sc?.effKp ?? null,
      bal: stLive?.bal ?? null,
      fmiMag: stLive?.fmiMag ?? null,
      goesSub: stLive?.goesSub ?? null,
      lat: stLive?.pos?.lat ?? state.pos.lat,
      lon: stLive?.pos?.lon ?? state.pos.lon,
      en,
      lang: getLang(),
      fmtDateFn: fmtMonthDay
    });
    if (stormInfo) {
      sn.style.display = 'block';
      sn.innerHTML =
        `<div class="ts-storm-note-hd">${SVG_ICO_BOLT}<span>${escapeHtml(stormInfo.title)}</span></div>` +
        `<div>${escapeHtml(stormInfo.body)}</div>` +
        `<a class="ts-storm-note-link" href="${escapeHtml(stormInfo.linkUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(stormInfo.linkLabel)}</a>`;
    } else {
      sn.style.display = 'none';
      sn.innerHTML = '';
    }
  }
  const cd = $('tsConfDetail');
  if (cd) {
    let detailTxt = '';
    if (exp.confidence.level !== 'high') {
      const pr = exp.confidence.primaryReason;
      const cc = stLive?.cloudConsensus;
      const isMet = Boolean(stLive?.usedMet);
      const hasCam = Boolean(getActiveSkyCamRegion(state.pos.lat, state.pos.lon));
      if ((pr === 'model-diverge' || pr === 'obs-calibrated' || pr === 'cloud-spread') && cc && Number.isFinite(cc.metAvg3h) && Number.isFinite(cc.omAvg3h)) {
        const c1 = Math.max(0, Math.min(100, Math.round(100 - cc.metAvg3h)));
        const c2 = Math.max(0, Math.min(100, Math.round(100 - cc.omAvg3h)));
        const multiN = !isMet && Number(cc.modelCount) >= 3 ? Number(cc.modelCount) : 0;
        const hiClr = Math.max(c1, c2);
        const loClr = Math.min(c1, c2);
        const srcA = isMet ? tl('app.srcMetNo', null, '挪威官方', 'MET Norway') : tl('app.srcPrimary', null, '主模型', 'Primary');
        const srcB = isMet ? tl('app.srcMulti', null, '多中心全球模型', 'ECMWF/UKMO/ICON') : tl('app.srcSecondary', null, '對照模型', 'Secondary');
        const camRef = hasCam ? tl('app.camRefLive', null, '即時天空實拍', 'Sky & maps live cams') : tl('app.camRefCloud', null, '動態雲量預報', 'Sky & maps cloud forecast');
        const dv = { multiN, loClr, hiClr, c1, c2, srcA, srcB, camRef };
        detailTxt = pr === 'obs-calibrated'
          ? (multiN
              ? tl('app.divergeCalibMulti', dv, `${multiN} 個氣象中心預報晴空率有分歧（最晴 ${hiClr}%～最陰 ${loClr}%），已優先參照當地即時實測修正。`, `${multiN} weather models differed (${loClr}% to ${hiClr}% clear); short-term clouds adjusted using local live observations.`)
              : tl('app.divergeCalibPair', dv, `兩組預報晴空率有分歧（${srcA} ${c1}%、${srcB} ${c2}%），已優先參照當地即時實測修正。`, `Models differed (${srcA} ${c1}% vs ${srcB} ${c2}% clear); short-term clouds adjusted using local live observations.`))
          : (multiN
              ? tl('app.divergeMulti', dv, `${multiN} 個氣象中心晴空預報分歧（最晴 ${hiClr}%～最陰 ${loClr}%），建議查看「觀測地圖」${camRef}或抬頭確認。`, `${multiN} weather models disagree (${loClr}% to ${hiClr}% clear); check ${camRef} or the sky.`)
              : tl('app.divergePair', dv, `兩組晴空預報分歧（${srcA} ${c1}%、${srcB} ${c2}%），建議查看「觀測地圖」${camRef}或抬頭確認。`, `Clear-sky models disagree (${srcA} ${c1}% vs ${srcB} ${c2}%); check ${camRef} or the sky.`));
      } else if (pr === 'cloud-spread') {
        detailTxt = tl('app.renderTrustSheetLive_11', { hasCam, v: hasCam ? 'Sky & maps live cams' : 'Sky & maps', v2: hasCam ? '即時天空實拍' : '動態雲量預報' }, `未來幾小時雲量變動區間較大，建議搭配「觀測地圖」${hasCam ? '即時天空實拍' : '動態雲量預報'}或抬頭確認。`, `Cloud cover is uncertain over the next few hours; check ${hasCam ? 'Sky & maps live cams' : 'Sky & maps'} or the sky.`);
      } else if (pr === 'fast-clouds') {
        detailTxt = tl('app.renderTrustSheetLive_12', null, '未來 3 小時雲層移動很快，晴空空檔可能提前或延後。', 'Fast-moving clouds over the next 3h; clear windows may shift.');
      } else if (pr === 'sat-lag') {
        const lag = Number.isFinite(stLive?.noaaLagMin) ? Math.round(stLive.noaaLagMin) : '--';
        detailTxt = tl('app.renderTrustSheetLive_13', { lag }, `NOAA 衛星延遲 ${lag} 分鐘，突發極光增強可能尚未顯示。`, `NOAA satellite is ${lag} min behind; sudden surges may not show yet.`);
      } else if (pr === 'noaa-offline') {
        detailTxt = tl('app.renderTrustSheetLive_14', null, 'NOAA 太空天氣暫時斷線，極光指數僅供參考。', 'NOAA space-weather feed is offline; aurora score is approximate.');
      } else if (pr === 'single-model') {
        detailTxt = hasCam
          ? tl('app.singleModelCam', null, '目前僅有單一氣象模型，出發前建議抬頭或看「觀測地圖」即時實拍確認。', 'Single weather model only; double-check the sky or Sky & maps live cams.')
          : tl('app.singleModel', null, '目前僅有單一氣象模型，出發前建議抬頭或看「觀測地圖」確認。', 'Single weather model only; double-check Sky & maps or the sky.');
      }
    }
    if (detailTxt) {
      cd.style.display = 'block';
      cd.textContent = detailTxt;
    } else {
      cd.style.display = 'none';
      cd.textContent = '';
    }
  }
  const tzLive = stLive?.pos?.tz || state.pos.tz;
  const proWrap = $('tsProDetails');
  const proBody = $('tsProBody');
  if (proWrap && proBody) {
    const h0 = stLive?.hereHrs?.[0];
    const hasLayers = h0 && [h0.cloudLow, h0.cloudMid, h0.cloudHigh].some(v => Number.isFinite(v));
    const fmiMag = stLive?.fmiMag;
    const magSvg = fmiMag?.series?.length >= 4 ? buildFmiMagChartSVG(fmiMag, tzLive, getLang()) : '';
    if (hasLayers || magSvg) {
      const blocks = [];
      if (hasLayers) {
        const lo = Number.isFinite(h0.cloudLow) ? Math.round(h0.cloudLow) : null;
        const mi = Number.isFinite(h0.cloudMid) ? Math.round(h0.cloudMid) : null;
        const hi = Number.isFinite(h0.cloudHigh) ? Math.round(h0.cloudHigh) : null;
        const fog = Number.isFinite(h0.cloudFog) ? Math.round(h0.cloudFog) : 0;
        const layerCol = (pct, isHigh) => {
          if (pct === null) return 'var(--muted)';
          if (isHigh) return pct >= 70 ? 'var(--amber)' : 'var(--text)';
          return pct >= 55 ? 'var(--red)' : (pct >= 25 ? 'var(--amber)' : 'var(--green)');
        };
        const fogNote = fog >= 20
          ? (tl('app.renderTrustSheetLive_15', { fog }, `目前有地面霧約 ${fog}%，視野可能受限。`, ` Ground fog (~${fog}%) may limit visibility.`))
          : '';
        const metarLayerNote = (stLive?.metarFusion?.applied && stLive?.metarFusion?.discrepancyFlag)
          ? (tl('app.renderTrustSheetLive_16', null, '分層為原始氣象模型數值，上方晴空率已以附近測站實測校正。', ' Layers show raw forecast model output; headline clear-sky % above is adjusted by nearby station obs.'))
          : '';
        const noteTxt = (lo !== null && lo < 25 && hi !== null && hi >= 45)
          ? (tl('app.renderTrustSheetLive_17', { fogNote, metarLayerNote }, `以薄高雲為主，極光強時仍可穿透拍攝。${fogNote}${metarLayerNote}`, `Mostly thin high cirrus; bright aurora can still shine through.${fogNote}${metarLayerNote}`))
          : (tl('app.renderTrustSheetLive_18', { fogNote, metarLayerNote }, `低層厚雲最遮擋極光；薄高雲仍可穿透拍攝。${fogNote}${metarLayerNote}`, `Low clouds block aurora most; thin high clouds remain semi-transparent.${fogNote}${metarLayerNote}`));
        blocks.push(
          `<div class="ts-pro-layers">` +
            `<div class="ts-pro-cell"><span>${tl('app.renderTrustSheetLive_19', null, '低層厚雲', 'Low (thick)')}</span><strong style="color:${layerCol(lo, false)}">${lo !== null ? `${lo}%` : '--'}</strong></div>` +
            `<div class="ts-pro-cell"><span>${tl('app.renderTrustSheetLive_20', null, '中層雲', 'Mid layer')}</span><strong style="color:${layerCol(mi, false)}">${mi !== null ? `${mi}%` : '--'}</strong></div>` +
            `<div class="ts-pro-cell"><span>${tl('app.renderTrustSheetLive_21', null, '薄高雲', 'High (thin)')}</span><strong style="color:${layerCol(hi, true)}">${hi !== null ? `${hi}%` : '--'}</strong></div>` +
          `</div>` +
          `<div class="ts-pro-note">${escapeHtml(noteTxt)}</div>`
        );
      }
      if (magSvg) {
        const stName = escapeHtml(fmiMag.stationName || fmiMag.code || 'FMI');
        const distTxt = Number.isFinite(fmiMag.distKm) ? `${Math.round(fmiMag.distKm)} km` : '';
        const isUnsigned = Boolean(fmiMag.unsigned);
        const compLbl = isUnsigned ? '|ΔB|' : (fmiMag.source === 'USGS' ? 'ΔH' : 'ΔBx');
        const dropVal = isUnsigned
          ? `${compLbl} ${Math.round(fmiMag.bayDropNt || 0)} nT`
          : (Number.isFinite(fmiMag.bayDropNt) && fmiMag.bayDropNt >= 15
              ? `${compLbl} -${Math.round(fmiMag.bayDropNt)} nT`
              : `±${Math.round(fmiMag.amp60Nt || 0)} nT/h`);
        const srcTag = fmiMag.source === 'AWUK' ? 'AuroraWatch UK' : (fmiMag.source || 'FMI');
        const magNote = isUnsigned
          ? (tl('app.renderTrustSheetLive_22', null, '曲線向上突破琥珀線（50 nT）代表英國上空地磁擾動升溫，高緯區有機會觀測。', 'Hourly disturbance rising above the amber guide (50 nT) signals elevated UK auroral activity.'))
          : (tl('app.renderTrustSheetLive_23', null, '曲線向下跌破琥珀線代表上空副磁暴增強，極光常在短時間內變亮。', 'Sharp negative dip below the amber guide signals an overhead auroral substorm.'));
        blocks.push(
          `<div class="ts-pro-mag-hd"><span>${tl('app.renderTrustSheetLive_24', { srcTag, stName, v: distTxt ? ` (${distTxt})` : '', v2: distTxt ? `（${distTxt}）` : '' }, `當地地磁實測（${srcTag}）· ${stName}${distTxt ? `（${distTxt}）` : ''}`, `${srcTag} Magnetometer · ${stName}${distTxt ? ` (${distTxt})` : ''}`)}</span><strong>${escapeHtml(dropVal)}</strong></div>` +
          `<svg class="ts-pro-mag-svg" viewBox="0 0 380 96" role="img" aria-label="${tl('app.renderTrustSheetLive_25', { srcTag }, `${srcTag} 地面磁力儀波形圖`, `${srcTag} ground magnetometer chart`)}">${magSvg}</svg>` +
          `<div class="ts-pro-note">${magNote}</div>`
        );
      }
      proBody.innerHTML = blocks.join('');
      proWrap.style.display = '';
    } else {
      proBody.innerHTML = '';
      proWrap.style.display = 'none';
    }
  }
  const noaaStampRaw = stLive?.noaaAlert?.issueTime || stLive?.noaaScales?.updatedUtc || null;
  const noaaStampHM = noaaStampRaw ? utcTagToLocalHM(noaaStampRaw, tzLive) : '';
  setText('tsNoaaSyncNote', noaaStampHM
    ? (tl('app.renderTrustSheetLive_26', { noaaStampHM }, `太陽風約 1 分鐘更新 · Kp 與警報每 3 小時滾動更新（最新 ${noaaStampHM} 當地時間）；核對警報請看「NOAA 風暴警報」，今晚範圍請看「NOAA 極光總覽」。`, `1m solar wind · 3h Kp & alerts (updated ${noaaStampHM} local); verify G1–G5 watches in "NOAA Storm Alerts" and tonight's oval in "NOAA Aurora Map".`))
    : (tl('app.renderTrustSheetLive_27', null, '太陽風約 1 分鐘更新 · Kp 與警報每 3 小時滾動更新；核對警報請看「NOAA 風暴警報」，今晚範圍請看「NOAA 極光總覽」。', '1m solar wind · 3h Kp & alerts; verify G1–G5 watches in "NOAA Storm Alerts" and tonight\'s oval in "NOAA Aurora Map".')));
  const fbLink = $('tsFeedbackLink');
  const emailLink = $('tsEmailLink');
  if (fbLink || emailLink) {
    const cityLabel = getPosDisplayName(stLive?.pos || state.pos);
    const clkTxt = $('clk')?.textContent?.trim() || '';
    const locStr = `${cityLabel}${clkTxt ? ` · ${clkTxt}` : ''} (${Number(state.pos.lat).toFixed(2)}, ${Number(state.pos.lon).toFixed(2)})`;
    const dstTag = Number.isFinite(stLive?.effectiveDst?.dstNow)
      ? ` | Dst ${Math.round(stLive.effectiveDst.dstNow)} nT`
      : (Number.isFinite(stLive?.bal?.nowDstStarL1) && stLive.bal.nowDstStarL1 <= -20 ? ` | Dst* ${Math.round(stLive.bal.nowDstStarL1)} nT` : '');
    const snapStr = `${ENGINE_VERSION} | Score ${sc?.total ?? '--'}/99 | Clear ${sc?.skyScore ?? '--'}% | Kp ${Number.isFinite(stLive?.kp) ? stLive.kp.toFixed(1) : '--'} | Bz ${Number.isFinite(stLive?.bz) ? stLive.bz.toFixed(1) : '--'} nT${dstTag}`;
    if (fbLink) {
      fbLink.href = `https://github.com/ohwhatif/nordic-aurora-radar/issues/new?template=field-sky-report.yml&location=${encodeURIComponent(locStr)}&telemetry=${encodeURIComponent(snapStr)}`;
    }
    if (emailLink) {
      const subj = tl('app.renderTrustSheetLive_28', { cityLabel }, `[極光雷達] 現場回報／建議：${cityLabel}`, `[Aurora Radar] Field report: ${cityLabel}`);
      const body = tl('app.renderTrustSheetLive_29', { locStr, snapStr }, `地點：${locStr}\n當下讀數：${snapStr}\n\n現場實際天空狀況或使用建議：\n`, `Location: ${locStr}\nSnapshot: ${snapStr}\n\nWhat did you actually see in the sky or notice in the app?\n`);
      emailLink.href = `mailto:hello@ohwhatif.com?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}`;
    }
  }
  renderVerificationCard();
}

let verifCache = null;
let verifFetched = false;

function renderVerificationCard() {
  const el = $('tsVerifCard');
  if (!el) return;
  const v = verifCache;
  if (!v || !v.generatedAt) { el.style.display = 'none'; return; }
  const genMs = Date.parse(v.generatedAt);
  // Strict 7-day staleness guard: never pretend stale verification data is live
  if (!Number.isFinite(genMs) || (Date.now() - genMs) > 7 * 86400000) {
    el.style.display = 'none';
    return;
  }
  const en = isEn();
  const dateStr = new Date(genMs).toISOString().slice(0, 10);
  const ca = v.cloudAudit || {};
  const ga = v.geomagAudit || {};
  const lines = [];
  if (Number.isFinite(ca.layeredMaePct) && (ca.samples || 0) >= 3) {
    const scopeTxt = ca.mode === 'prospective-lead'
      ? (tl('app.renderVerificationCard_1', { samples: ca.samples }, `${ca.samples} 筆實測比對`, `${ca.samples} live checks`))
      : (tl('app.renderVerificationCard_2', { samples: ca.samples }, `${ca.samples} 筆測站比對`, `${ca.samples} station checks`));
    const basePart = Number.isFinite(ca.rawTotalMaePct)
      ? (tl('app.renderVerificationCard_3', { rawTotalMaePct: ca.rawTotalMaePct }, `，優於總雲量 ${ca.rawTotalMaePct}%`, ` vs raw total ${ca.rawTotalMaePct}%`))
      : '';
    lines.push(tl('app.renderVerificationCard_4', { layeredMaePct: ca.layeredMaePct, basePart, scopeTxt }, `近 30 天雲量平均誤差：${ca.layeredMaePct}%${basePart} · ${scopeTxt}`, `30d cloud avg error: ${ca.layeredMaePct}%${basePart} · ${scopeTxt}`));
    const lead1 = Array.isArray(ca.byLead) ? ca.byLead.find(r => r && r.leadH === 1) : null;
    if (lead1 && Number.isFinite(lead1.oiMaePct) && (lead1.oiSamples || 0) >= 20) {
      const fcTxt = Number.isFinite(lead1.oiFalseClearPct)
        ? (tl('app.renderVerificationCard_5', { oiFalseClearPct: lead1.oiFalseClearPct }, ` · 假晴空率 ${lead1.oiFalseClearPct}%`, ` · false-clear ${lead1.oiFalseClearPct}%`))
        : '';
      lines.push(tl('app.renderVerificationCard_6', { oiMaePct: lead1.oiMaePct, fcTxt }, `+1 小時氣象站校正誤差：${lead1.oiMaePct}%${fcTxt}`, `+1h live station-corrected error: ${lead1.oiMaePct}%${fcTxt}`));
    } else if (Number.isFinite(ca.falseClearRatePct)) {
      lines.push(tl('app.renderVerificationCard_7', { falseClearRatePct: ca.falseClearRatePct }, `假晴空率：${ca.falseClearRatePct}%`, `False-clear rate: ${ca.falseClearRatePct}%`));
    }
    if (Array.isArray(ca.byStation) && Number.isFinite(state.pos?.lat) && Number.isFinite(state.pos?.lon)) {
      const nearSt = findNearestMetarStation(state.pos.lat, state.pos.lon, 100);
      const stRow = nearSt ? ca.byStation.find(s => s && s.icao === nearSt.icao && (s.samples || 0) >= 20) : null;
      if (stRow && Number.isFinite(stRow.layeredMaePct)) {
        const fcRatio = (Number.isFinite(stRow.falseClearCount) && Number.isFinite(stRow.clearPredCount) && stRow.clearPredCount > 0)
          ? (tl('app.renderVerificationCard_8', { falseClearCount: stRow.falseClearCount, clearPredCount: stRow.clearPredCount }, ` · 假晴空 ${stRow.falseClearCount}/${stRow.clearPredCount}`, ` · false-clear ${stRow.falseClearCount}/${stRow.clearPredCount}`))
          : '';
        lines.push(tl('app.renderVerificationCard_9', { name: stRow.name, samples: stRow.samples, layeredMaePct: stRow.layeredMaePct, fcRatio }, `本地測站實績（${stRow.name}，${stRow.samples} 筆）：誤差 ${stRow.layeredMaePct}%${fcRatio}`, `Local station (${stRow.name}, ${stRow.samples} checks): avg error ${stRow.layeredMaePct}%${fcRatio}`));
      }
    }
  }
  if ((ga.gfzHp30Bins30d || 0) >= 200) {
    const scoreTxt = (!ga.smallSampleGuard && Number.isFinite(ga.l1RocAuc))
      ? (tl('app.renderVerificationCard_10', { v: Math.round(ga.l1RocAuc * 100) }, ` · 太陽風辨識度 ${Math.round(ga.l1RocAuc * 100)}%`, ` · solar-wind skill ${Math.round(ga.l1RocAuc * 100)}%`))
      : (tl('app.renderVerificationCard_11', null, ' · 活躍事件累積中', ' · storm sample accumulating'));
    lines.push(tl('app.renderVerificationCard_12', { gfzHp30Bins30d: ga.gfzHp30Bins30d, v: ga.activeEvents30d || 0, v2: ga.stormEvents30d || 0, scoreTxt }, `近 30 天地磁實測：${ga.gfzHp30Bins30d} 筆 · 活躍 ${ga.activeEvents30d || 0}、風暴 ${ga.stormEvents30d || 0}${scoreTxt}`, `30d geomagnetic audit: ${ga.gfzHp30Bins30d} checks · ${ga.activeEvents30d || 0} active, ${ga.stormEvents30d || 0} storm${scoreTxt}`));
  }
  if (!lines.length) { el.style.display = 'none'; return; }
  const stCount = Number.isFinite(ca.airportsTracked) ? ca.airportsTracked : 24;
  const disc = tl('app.renderVerificationCard_13', { stCount }, `每 6 小時自動比對全球 ${stCount} 座極光帶氣象站與官方地磁觀測；僅供參考，完整科學數據見下方驗證頁。`, `Checked every 6h against ${stCount} aurora-belt weather stations & official geomagnetic records; not a naked-eye guarantee. Full report below.`);
  el.innerHTML =
    `<div class="ts-verif-hd"><span>${tl('app.renderVerificationCard_14', null, '近 30 天獨立儀器自動驗證', 'Rolling 30d Instrument Verification')}</span><span class="ts-verif-date">${escapeHtml(dateStr)}</span></div>` +
    lines.map(l => `<div>${escapeHtml(l)}</div>`).join('') +
    `<div class="ts-verif-disc">${escapeHtml(disc)}</div>`;
  el.style.display = 'block';
}

function loadVerificationScorecard() {
  if (verifFetched) { renderVerificationCard(); return; }
  verifFetched = true;
  if (typeof fetch !== 'function') return;
  fetch('./verification/latest.json', { cache: 'no-cache' })
    .then(r => (r && r.ok ? r.json() : null))
    .then(j => {
      if (j && j.generatedAt) {
        verifCache = j;
        renderVerificationCard();
      }
    })
    .catch(() => {});
}

function openTrustSheet(triggerEl) {
  togglePicker('switch');
  state.trustTriggerEl = triggerEl || document.activeElement;
  if (state.explainState && state.renderState?.sc) {
    renderTrustSheetLive();
  } else if (state.renderState) {
    renderFromState(state.renderState);
  }
  loadVerificationScorecard();
  const sheet = $('trustSheet');
  if (!sheet) return;
  const railEl = $('desktopRail');
  const railVisible = Boolean(railEl && getComputedStyle(railEl).display !== 'none');
  const trigId = triggerEl?.id || '';
  const isExplainCtx = railVisible || trigId === 'ringBtn' || trigId === 'fcConfBtn' || trigId === 'outlookInfoBtn' || trigId === 'railTrustBtn' || Boolean(triggerEl?.dataset?.openTrust);
  sheet.classList.toggle('ctx-explain', isExplainCtx);
  const titleEl = $('trustSheetTitle');
  if (titleEl) {
    const en = isEn();
    titleEl.textContent = isExplainCtx
      ? (tl('app.openTrustSheet_1', null, '指數說明與資料來源', 'Score Breakdown & Sources'))
      : (tl('app.openTrustSheet_2', null, '設定與指數說明', 'Settings & Score Guide'));
  }
  const body = sheet.querySelector('.sheet-body');
  if (body) body.scrollTop = 0;
  sheet.classList.add('open');
  sheet.setAttribute('aria-hidden', 'false');
  pushSheetHistory();
  syncBodySheetClass();
  haptic(6);
  sheet.querySelector('.sheet-panel')?.focus({ preventScroll: true });
}

function closeTrustSheet(mode) {
  const sheet = $('trustSheet');
  if (!sheet?.classList.contains('open')) return;
  setLangPickerOpen('sheet', false);
  sheet.classList.remove('open');
  sheet.setAttribute('aria-hidden', 'true');
  syncBodySheetClass();
  if (mode !== 'pop' && mode !== 'switch') {
    popSheetHistoryIfIdle();
    state.trustTriggerEl?.focus?.();
  }
}

// Expose test helpers for automated visual verification scripts
window.__AURORA_APP__ = {
  getState: () => state.renderState,
  renderFromState,
  selectForecastHour,
  toggleRedMode,
  toggleAlertMode,
  openStandbyHud,
  minimizeStandbyHud,
  stopMonitorAndStandby,
  togglePicker,
  switchView,
  openTrustSheet,
  closeTrustSheet,
  selectLang,
  toast,
  syncBannerBudget,
  toggleTempUnit,
  toggleSolarWind: (force) => {
    state.swExpanded = typeof force === 'boolean' ? force : !state.swExpanded;
    syncSwToggleUI();
  },
  setOfflineDemo: (on, text) => {
    state.bannerState.offline = Boolean(on);
    if (text) setText('offlineTxt', text);
    syncBannerBudget();
  },
  triggerDemoAlert: (msg) => {
    state.alertEnabled = true;
    state.activeAlert = { time: $('clk')?.textContent || '22:30', msg };
    renderMonitorBar();
    toast(msg, 'alert');
  }
};

// ====== Reusable Native Sheet Swipe-Down (Velocity-Aware) & Chart Scrubbing Helpers ======
function bindSheetSwipe(sheetId, onClose) {
  const hdr = document.querySelector(`#${sheetId} .sheet-hdr`);
  const panel = document.querySelector(`#${sheetId} .sheet-panel`);
  if (!hdr || !panel) return;
  let startY = 0, startT = 0, dy = 0, active = false;
  let rafId = 0;
  const isCenteredDialog = () => window.innerWidth >= 720 || (window.innerHeight <= 500 && window.innerWidth >= 568);
  const reset = (shouldClose) => {
    if (!active) return;
    active = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    panel.style.transition = '';
    panel.style.transform = '';
    const moved = dy;
    const elapsed = Math.max(16, performance.now() - startT);
    const velocity = moved / elapsed; // px per ms
    dy = 0;
    if (shouldClose && (moved > 65 || (moved > 24 && velocity > 0.45))) onClose();
  };
  hdr.addEventListener('touchstart', (e) => {
    if (isCenteredDialog() || e.touches.length !== 1) { reset(false); return; }
    startY = e.touches[0].clientY;
    startT = performance.now();
    dy = 0;
    active = true;
    panel.style.transition = 'none';
  }, { passive: true });
  hdr.addEventListener('touchmove', (e) => {
    if (!active || e.touches.length !== 1) { reset(false); return; }
    dy = Math.max(0, e.touches[0].clientY - startY);
    if (!rafId) {
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (active) panel.style.transform = `translate3d(0, ${dy}px, 0)`;
      });
    }
  }, { passive: true });
  hdr.addEventListener('touchend', () => reset(true));
  hdr.addEventListener('touchcancel', () => reset(false));
}

function bindWaveScrubbing() {
  const svg = $('skyWaveChart');
  if (!svg) return;
  let tracking = false, scrubbing = false, startX = 0, startY = 0, activePointerId = null;
  let cachedRect = null, pendingX = 0, rafId = 0;
  const pickFromClientX = (clientX) => {
    const vis = getVisibleHours();
    if (vis.length < 2) return;
    const rect = cachedRect || svg.getBoundingClientRect();
    if (!rect.width) return;
    const svgX = ((clientX - rect.left) / rect.width) * 420;
    const padL = 56, plotW = 420 - 56 - 10;
    const ratio = Math.max(0, Math.min(1, (svgX - padL) / plotW));
    const idx = Math.round(ratio * (vis.length - 1));
    if (idx !== state.selectedHourIdx) {
      selectForecastHour(idx);
      haptic(5);
    }
  };
  const schedulePick = (clientX) => {
    pendingX = clientX;
    if (!rafId) {
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (scrubbing) pickFromClientX(pendingX);
      });
    }
  };
  const reset = () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (scrubbing && activePointerId !== null) {
      try { svg.releasePointerCapture(activePointerId); } catch {}
    }
    tracking = false;
    scrubbing = false;
    activePointerId = null;
    cachedRect = null;
  };
  svg.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    if (e.isPrimary === false) return;
    tracking = true;
    scrubbing = false;
    startX = e.clientX;
    startY = e.clientY;
    activePointerId = e.pointerId;
    cachedRect = svg.getBoundingClientRect();
  });
  svg.addEventListener('pointermove', (e) => {
    if (!tracking || e.pointerId !== activePointerId) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!scrubbing) {
      // Yield immediately to vertical page scrolling on mobile touchscreens
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        reset();
        return;
      }
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        scrubbing = true;
        try { svg.setPointerCapture(e.pointerId); } catch {}
        schedulePick(e.clientX);
      }
      return;
    }
    schedulePick(e.clientX);
  });
  svg.addEventListener('pointerup', (e) => {
    if (!tracking || e.pointerId !== activePointerId) return;
    const isCleanTap = !scrubbing && Math.hypot(e.clientX - startX, e.clientY - startY) <= 10;
    const tapRect = cachedRect;
    reset();
    if (isCleanTap) { cachedRect = tapRect; pickFromClientX(e.clientX); cachedRect = null; }
  });
  svg.addEventListener('pointercancel', reset);
}

function bindBzScrubbing() {
  const svg = $('bzChart');
  if (!svg) return;
  let tracking = false, scrubbing = false, startX = 0, startY = 0, activePointerId = null;
  let cachedRect = null, pendingX = 0, rafId = 0;
  const pickFromClientX = (clientX) => {
    const st = state.bzChartState;
    if (!st || !Array.isArray(st.series) || st.series.length < 2) return;
    const rect = cachedRect || svg.getBoundingClientRect();
    if (!rect.width) return;
    const svgX = ((clientX - rect.left) / rect.width) * 420;
    const padL = 56, plotW = 420 - 56 - 14;
    const ratio = Math.max(0, Math.min(1, (svgX - padL) / plotW));
    const { series } = st;
    const t0 = Engine.parseUtcMs(series[0]?.time_tag);
    const t1 = Engine.parseUtcMs(series[series.length - 1]?.time_tag);
    let bestIdx = Math.round(ratio * (series.length - 1));
    if (Number.isFinite(t0) && Number.isFinite(t1) && t1 > t0 && (t1 - t0) <= 24 * 3600000) {
      const targetMs = t0 + ratio * (t1 - t0);
      let bestDiff = Infinity;
      for (let i = 0; i < series.length; i++) {
        const ms = Engine.parseUtcMs(series[i]?.time_tag);
        if (!Number.isFinite(ms)) continue;
        const d = Math.abs(ms - targetMs);
        if (d < bestDiff) { bestDiff = d; bestIdx = i; }
      }
    }
    if (bestIdx !== state.selectedBzIdx) {
      selectBzPoint(bestIdx);
      haptic(4);
    }
  };
  const schedulePick = (clientX) => {
    pendingX = clientX;
    if (!rafId) {
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (scrubbing) pickFromClientX(pendingX);
      });
    }
  };
  const reset = () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (scrubbing && activePointerId !== null) {
      try { svg.releasePointerCapture(activePointerId); } catch {}
    }
    tracking = false;
    scrubbing = false;
    activePointerId = null;
    cachedRect = null;
  };
  svg.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    if (e.isPrimary === false) return;
    tracking = true;
    scrubbing = false;
    startX = e.clientX;
    startY = e.clientY;
    activePointerId = e.pointerId;
    cachedRect = svg.getBoundingClientRect();
  });
  svg.addEventListener('pointermove', (e) => {
    if (!tracking || e.pointerId !== activePointerId) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!scrubbing) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        reset();
        return;
      }
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        scrubbing = true;
        try { svg.setPointerCapture(e.pointerId); } catch {}
        schedulePick(e.clientX);
      }
      return;
    }
    schedulePick(e.clientX);
  });
  svg.addEventListener('pointerup', (e) => {
    if (!tracking || e.pointerId !== activePointerId) return;
    const isCleanTap = !scrubbing && Math.hypot(e.clientX - startX, e.clientY - startY) <= 10;
    const tapRect = cachedRect;
    reset();
    if (isCleanTap) { cachedRect = tapRect; pickFromClientX(e.clientX); cachedRect = null; }
  });
  svg.addEventListener('pointercancel', reset);
}

/** Zero-reflow 1P floating GPU pull-to-refresh (pure translate3d + opacity, ZERO height layout shift) */
function bindPullToRefresh() {
  const ptr = $('ptrIndicator');
  const txt = $('ptrText');
  if (!ptr) return;
  let startX = 0, startY = 0, pullY = 0, tracking = false, wasReady = false, rafId = 0;
  const applyVisual = () => {
    rafId = 0;
    if (!tracking || pullY <= 0) return;
    const p = Math.min(1, pullY / 46);
    const yOff = Math.round(-18 + pullY * 0.42);
    const sc = (0.92 + 0.08 * p).toFixed(3);
    ptr.classList.add('pulling');
    ptr.style.transform = `translate3d(-50%, ${yOff}px, 0) scale(${sc})`;
    ptr.style.opacity = String(p.toFixed(2));
    const ready = pullY >= 46;
    if (ready !== wasReady) {
      wasReady = ready;
      ptr.classList.toggle('ready', ready);
      if (txt) txt.textContent = ready
        ? (tl('app.bindPullToRefresh_1', null, '放開立即更新', 'Release to refresh'))
        : (tl('app.bindPullToRefresh_2', null, '下拉更新', 'Pull to refresh'));
    }
  };
  const finish = (allowRefresh) => {
    if (!tracking) return;
    tracking = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    const shouldRefresh = allowRefresh && pullY >= 46;
    wasReady = false;
    pullY = 0;
    ptr.classList.remove('pulling', 'ready');
    ptr.style.transform = '';
    ptr.style.opacity = '';
    if (shouldRefresh) {
      haptic(10);
      refreshAll(true, { forceNoaa: true });
    }
  };
  document.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) { finish(false); return; }
    if (window.scrollY > 2 || document.body.classList.contains('sheet-open') || document.body.classList.contains('standby-open') || state.isRefreshing) return;
    if (e.target.closest?.('.chart-box, .sheet-panel, .standby-hud, .desk-rail, iframe')) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    pullY = 0;
    wasReady = false;
    tracking = true;
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!tracking) return;
    if (e.touches.length !== 1) { finish(false); return; }
    const dx = Math.abs(e.touches[0].clientX - startX);
    const dy = e.touches[0].clientY - startY;
    if (dx > dy && dy < 20) { finish(false); return; }
    if (dy <= 10 || window.scrollY > 2) {
      if (pullY > 0) {
        pullY = 0;
        ptr.style.transform = '';
        ptr.style.opacity = '';
      }
      return;
    }
    pullY = Math.min(72, Math.round((dy - 10) * 0.45));
    if (!rafId) rafId = requestAnimationFrame(applyVisual);
  }, { passive: true });
  document.addEventListener('touchend', () => finish(true));
  document.addEventListener('touchcancel', () => finish(false));
}

// ====== Event Binding & Bootstrap ======
function bindEvents() {
  $('redBtn')?.addEventListener('click', toggleRedMode);
  $('railRedBtn')?.addEventListener('click', toggleRedMode);
  $('railStandbyBtn')?.addEventListener('click', (e) => toggleAlertMode(e.currentTarget));
  $('railLangBtn')?.addEventListener('click', (e) => { e.stopPropagation(); setLangPickerOpen('rail', $('railLangMenu')?.hidden !== false); });
  document.querySelectorAll('[data-lang-opt]').forEach(btn => {
    btn.addEventListener('click', (e) => { e.stopPropagation(); selectLang(btn.dataset.langOpt); });
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest?.('#railLangMenu, #railLangBtn')) setLangPickerOpen('rail', false);
  });
  $('railUnitBtn')?.addEventListener('click', toggleTempUnit);
  $('railTrustBtn')?.addEventListener('click', (e) => openTrustSheet(e.currentTarget));
  $('railSearchBtn')?.addEventListener('click', (e) => togglePicker(false, e.currentTarget, { focusSearch: true }));
  $('railMoreBtn')?.addEventListener('click', (e) => togglePicker(false, e.currentTarget));
  $('railGpsBtn')?.addEventListener('click', useGPS);
  $('skyWaveChart')?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (state.selectedHourIdx > 0) selectForecastHour(state.selectedHourIdx - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const vis = getVisibleHours();
      if (state.selectedHourIdx < vis.length - 1) selectForecastHour(state.selectedHourIdx + 1);
    }
  });
  $('bzChart')?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (state.selectedBzIdx > 0) selectBzPoint(Math.max(0, state.selectedBzIdx - 5));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const len = state.bzChartState?.series?.length || 0;
      if (len > 1 && state.selectedBzIdx < len - 1) selectBzPoint(Math.min(len - 1, state.selectedBzIdx + 5));
    }
  });
  document.querySelectorAll('#desktopRail .rail-nav-btn').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view, btn));
  });
  $('railCities')?.addEventListener('click', (e) => {
    const item = e.target.closest?.('.rail-city');
    if (!item) return;
    const lat = parseFloat(item.dataset.lat);
    const lon = parseFloat(item.dataset.lon);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      pickPreset(item.dataset.zh, item.dataset.en, lat, lon, null);
    }
  });
  $('outlookInfoBtn')?.addEventListener('click', (e) => openTrustSheet(e.currentTarget));
  $('langBtn')?.addEventListener('click', () => setLangPickerOpen('sheet', $('langPickerBar')?.hidden !== false));
  $('unitBtn')?.addEventListener('click', (e) => {
    const picked = e.target.closest?.('[data-unit]')?.dataset.unit;
    if (picked && picked === state.tempUnit) return;
    toggleTempUnit();
  });
  $('alertBtn')?.addEventListener('click', (e) => toggleAlertMode(e.currentTarget));
  $('refBtn')?.addEventListener('click', () => { haptic(8); if (!applyWaitingSwUpdate()) refreshAll(true, { forceNoaa: true }); });
  $('hdrRefBtn')?.addEventListener('click', () => { haptic(8); if (!applyWaitingSwUpdate()) refreshAll(true, { forceNoaa: true }); });
  $('pickBtn')?.addEventListener('click', (e) => togglePicker(false, e.currentTarget));
  $('pickerCloseBtn')?.addEventListener('click', () => togglePicker(true));
  $('picker')?.addEventListener('click', (e) => { if (e.target === e.currentTarget) togglePicker(true); });
  $('gpsBtn')?.addEventListener('click', useGPS);
  $('shareBtn')?.addEventListener('click', shareStatus);
  $('homeShareLinkBtn')?.addEventListener('click', shareStatus);
  $('hdrShareLinkBtn')?.addEventListener('click', shareStatus);
  $('shareCardBtn')?.addEventListener('click', shareForecastCard);
  $('homeShareCardBtn')?.addEventListener('click', shareForecastCard);
  $('hdrShareCardBtn')?.addEventListener('click', shareForecastCard);
  $('tripPinBtn')?.addEventListener('click', togglePinCurrentCity);
  $('tripCompareBtn')?.addEventListener('click', compareTripCities);
  $('tripList')?.addEventListener('click', (e) => {
    const del = e.target.closest?.('[data-trip-del]');
    if (del) {
      const idx = parseInt(del.dataset.tripDel, 10);
      if (Number.isInteger(idx) && state.watchlist[idx]) {
        state.watchlist.splice(idx, 1);
        saveWatchlist(state.watchlist);
        haptic(6);
        renderTripWatchlist();
      }
      return;
    }
    const item = e.target.closest?.('[data-trip-idx]');
    if (item) {
      const idx = parseInt(item.dataset.tripIdx, 10);
      const city = Number.isInteger(idx) ? state.watchlist[idx] : null;
      if (city) pickPreset(city.name, city.nameEn || city.name, city.lat, city.lon, null);
    }
  });
  $('cityForm')?.addEventListener('submit', searchCity);
  $('cityInput')?.addEventListener('input', (e) => { if (!e.target?.value?.trim()) clearSearchResults(); });
  $('searchResults')?.addEventListener('click', (e) => {
    const item = e.target.closest?.('[data-search-idx]');
    if (!item) return;
    const idx = parseInt(item.dataset.searchIdx, 10);
    if (Number.isInteger(idx) && state.searchCandidates[idx]) {
      applyPickedCity(state.searchCandidates[idx]);
    }
  });
  $('windyLayerChips')?.addEventListener('click', (e) => {
    const btn = e.target.closest?.('button[data-overlay]');
    if (btn) selectWindyOverlay(btn.dataset.overlay, btn);
  });
  $('ringBtn')?.addEventListener('click', (e) => openTrustSheet(e.currentTarget));
  $('trustBtn')?.addEventListener('click', (e) => openTrustSheet(e.currentTarget));
  $('fcConfBtn')?.addEventListener('click', (e) => openTrustSheet(e.currentTarget));
  $('heroTags')?.addEventListener('click', (e) => {
    const lcBtn = e.target.closest?.('[data-local-cloudy]');
    if (lcBtn) {
      const actMode = lcBtn.dataset.localCloudy;
      if (actMode === 'reset') {
        clearLocalCloudyOverride();
      } else {
        const p = state.renderState?.pos || state.pos;
        const posKey = `${Math.round(p.lat * 2) / 2},${Math.round(p.lon * 2) / 2}`;
        state.localCloudyOverride = { posKey, ts: Date.now() };
        saveLocalCloudyOverride(state.localCloudyOverride);
      }
      haptic(8);
      if (state.renderState) renderFromState(state.renderState);
      return;
    }
    const btn = e.target.closest?.('[data-open-trust]');
    if (btn) openTrustSheet(btn);
  });
  $('vActionBtn')?.addEventListener('click', (e) => switchView(e.currentTarget?.dataset?.targetView || 'dir'));
  $('trustCloseBtn')?.addEventListener('click', () => closeTrustSheet());
  $('trustSheet')?.addEventListener('click', (e) => { if (e.target === e.currentTarget) closeTrustSheet(); });


  $('swToggleBtn')?.addEventListener('click', () => {
    state.swExpanded = !state.swExpanded;
    syncSwToggleUI();
    haptic(6);
  });
  $('travelModeBtn')?.addEventListener('click', () => {
    state.travelMode = state.travelMode === 'foot' ? 'car' : 'foot';
    saveTravelMode(state.travelMode);
    syncTravelModeUI();
    if (state.renderState) renderFromState(state.renderState);
    haptic(6);
    toast(
      state.travelMode === 'foot'
        ? (tl('app.bindEvents_1', null, '已切換無車步行模式：優先原地雲縫與當地跟團建議', 'On-foot mode: local sky & tour suggestions'))
        : (tl('app.bindEvents_2', null, '已切換自駕模式：啟用 360° 公路找晴空建議', 'Driving mode: 360° road corridors enabled')),
      'info'
    );
  });

  $('hrPrevBtn')?.addEventListener('click', () => {
    if (state.selectedHourIdx > 0) { selectForecastHour(state.selectedHourIdx - 1); haptic(5); }
  });
  $('hrNextBtn')?.addEventListener('click', () => {
    const vis = getVisibleHours();
    if (state.selectedHourIdx < vis.length - 1) { selectForecastHour(state.selectedHourIdx + 1); haptic(5); }
  });
  $('bzPrevBtn')?.addEventListener('click', () => {
    if (state.selectedBzIdx > 0) { selectBzPoint(Math.max(0, state.selectedBzIdx - 5)); haptic(5); }
  });
  $('bzNextBtn')?.addEventListener('click', () => {
    const len = state.bzChartState?.series?.length || 0;
    if (len > 1 && state.selectedBzIdx < len - 1) { selectBzPoint(Math.min(len - 1, state.selectedBzIdx + 5)); haptic(5); }
  });
  $('radarSvg')?.addEventListener('click', (e) => {
    const sec = e.target.closest?.('.radar-sector[data-dir-key]');
    if (!sec) return;
    const key = sec.getAttribute('data-dir-key');
    const card = key ? document.querySelector(`#compassBox .dir[data-dir-card="${CSS.escape(key)}"]`) : null;
    if (!card) return;
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.remove('dir-pulse');
    void card.offsetWidth;
    card.classList.add('dir-pulse');
    haptic(6);
  });

  $('monitorBar')?.addEventListener('click', (e) => {
    const act = e.target.closest?.('[data-mon-act]')?.dataset?.monAct;
    if (act === 'off') stopMonitorAndStandby();
    else if (act === 'hud') openStandbyHud(e.target);
    else if (act === 'ack') {
      state.activeAlert = null;
      if (state.alertTransition) state.alertTransition = { ...state.alertTransition, active: false };
      renderMonitorBar();
      renderStandbyHud(false);
      haptic(6);
    }
  });
  $('standbyOpenBtn')?.addEventListener('click', (e) => { openStandbyHud(e.currentTarget); });
  $('sbRedBtn')?.addEventListener('click', toggleRedMode);
  $('sbDimBtn')?.addEventListener('click', toggleStandbyDim);
  $('sbMinBtn')?.addEventListener('click', () => minimizeStandbyHud());
  $('sbStopBtn')?.addEventListener('click', stopMonitorAndStandby);
  $('sbMuteBtn')?.addEventListener('click', toggleStandbyMute);
  $('sbTestBtn')?.addEventListener('click', testStandbyChime);
  $('sbSyncBtn')?.addEventListener('click', () => { haptic(8); refreshAll(true, { forceNoaa: true }); });
  $('sbAckBtn')?.addEventListener('click', () => {
    state.activeAlert = null;
    if (state.alertTransition) state.alertTransition = { ...state.alertTransition, active: false };
    renderMonitorBar();
    renderStandbyHud(false);
    haptic(6);
  });
  document.querySelectorAll('.sb-sens-btn[data-sb-sens]').forEach(btn => {
    btn.addEventListener('click', () => setAlertSensitivity(btn.dataset.sbSens));
  });

  $('lineTipClose')?.addEventListener('click', () => {
    state.bannerState.lineTip = false;
    syncBannerBudget();
    try { sessionStorage.setItem('aurora_line_tip_dismissed', '1'); } catch {}
  });
  $('gpsSuggestBtn')?.addEventListener('click', () => {
    const sug = state.gpsSuggestion;
    if (!sug) return;
    applyGpsPosition(sug.lat, sug.lon, sug.accuracy, { closeSheet: false, autoFollow: false });
  });
  $('gpsSuggestClose')?.addEventListener('click', () => {
    clearGpsSuggestion();
    try { sessionStorage.setItem('aurora_gps_suggest_dismissed', '1'); } catch {}
  });
  $('offlineRetryBtn')?.addEventListener('click', () => { haptic(8); refreshAll(true, { forceNoaa: true }); });

  $('camBrightBtn')?.addEventListener('click', () => {
    state.camFullBright = !state.camFullBright;
    syncSkyCamGlareUI(true);
    haptic(6);
  });

  // Scroll-reactive frosted glass sticky header + off-screen Hero battery guard
  let wasScrolled = null;
  let wasPastHero = false;
  const syncScrollHdr = () => {
    const y = window.scrollY || 0;
    const scrolled = y > 4;
    if (scrolled !== wasScrolled) {
      wasScrolled = scrolled;
      document.body.classList.toggle('is-scrolled', scrolled);
    }
    const pastHero = y > 260;
    if (pastHero !== wasPastHero) {
      wasPastHero = pastHero;
      syncAnimBatteryGuard();
    }
  };
  window.addEventListener('scroll', syncScrollHdr, { passive: true });
  syncScrollHdr();

  const syncFontScaleClass = () => {
    const rootPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const vw = Math.min(window.innerWidth, document.documentElement.clientWidth || window.innerWidth);
    const vh = window.innerHeight || 800;
    const isPhoneLand = vw >= 568 && vw < 1024 && vh <= 500;
    const effWidth = isPhoneLand ? (vw * 0.56) : vw;
    const effEm = effWidth / rootPx;
    document.body.classList.toggle('a11y-large', effEm <= 19.6);
    document.body.classList.toggle('a11y-xlarge', effEm <= 15.2);
  };
  window.addEventListener('resize', syncFontScaleClass, { passive: true });
  syncFontScaleClass();

  // Tap or swipe-up to dismiss floating notification pill
  const toastEl = $('toast');
  if (toastEl) {
    let tStartY = 0;
    toastEl.addEventListener('click', hideToast);
    toastEl.addEventListener('touchstart', (e) => { tStartY = e.touches[0].clientY; }, { passive: true });
    toastEl.addEventListener('touchend', (e) => {
      const endY = e.changedTouches?.[0]?.clientY ?? tStartY;
      if (tStartY - endY > 20) hideToast();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      setLangPickerOpen('sheet', false);
      setLangPickerOpen('rail', false);
      if (state.standbyOpen) minimizeStandbyHud();
      closeTrustSheet();
      togglePicker(true);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if ($('picker')?.classList.contains('open')) togglePicker(true);
      else togglePicker(false, e.target, { focusSearch: true });
      return;
    }
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (state.standbyOpen || $('picker')?.classList.contains('open') || $('trustSheet')?.classList.contains('open')) return;
    if (e.key === '/') {
      e.preventDefault();
      togglePicker(false, e.target, { focusSearch: true });
    } else if (e.key === '1') {
      switchView('home');
    } else if (e.key === '2') {
      switchView('dir');
    } else if (e.key === '3') {
      switchView('sat');
    }
  });
  window.addEventListener('popstate', () => {
    state.sheetHistoryPushed = false;
    if (state.standbyOpen) minimizeStandbyHud('pop');
    if ($('trustSheet')?.classList.contains('open')) closeTrustSheet('pop');
    if ($('picker')?.classList.contains('open')) togglePicker('pop');
    syncBrowserUrl();
  });

  bindSheetSwipe('trustSheet', () => closeTrustSheet());
  bindSheetSwipe('picker', () => togglePicker(true));
  bindWaveScrubbing();
  bindBzScrubbing();
  bindPullToRefresh();

  document.querySelectorAll('#presetChips .chip').forEach(btn => {
    btn.addEventListener('click', () => pickPreset(btn.dataset.zh, btn.dataset.en, parseFloat(btn.dataset.lat), parseFloat(btn.dataset.lon), btn));
  });
  document.querySelectorAll('#camChips .chip').forEach(btn => {
    btn.addEventListener('click', () => selectSkyCam(btn.dataset.cam, btn, true));
  });
  document.querySelectorAll('.bottom-nav .nav-btn').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view, btn));
  });
}

let pendingSwWorker = null;
let swUpdateToastShown = false;

function applyWaitingSwUpdate() {
  if (!pendingSwWorker || state.standbyOpen) return false;
  try {
    pendingSwWorker.postMessage({ type: 'SKIP_WAITING' });
    pendingSwWorker = null;
    return true;
  } catch {
    return false;
  }
}

function registerServiceWorker() {
  try {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      let swReloading = false;
      const notifyWaiting = (worker) => {
        if (!worker || !navigator.serviceWorker.controller) return;
        pendingSwWorker = worker;
        if (!swUpdateToastShown && !state.standbyOpen && !state.alertEnabled) {
          swUpdateToastShown = true;
          toast(
            tl('app.registerServiceWorker_1', null, '新版本已就緒，點擊「立即更新」或下次開啟即可套用', 'Update ready; tap Sync now or reopen to apply'),
            'info'
          );
        }
      };
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
        const sheetOpen = document.body.classList.contains('sheet-open');
        if (!hadController || swReloading || state.standbyOpen || state.alertEnabled || sheetOpen || offline) return;
        swReloading = true;
        location.reload();
      });
      navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).then(reg => {
        if (reg.waiting) notifyWaiting(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              notifyWaiting(reg.waiting || nw);
            }
          });
        });
      }).catch(() => {});
    }
  } catch {}
}

state.tempUnit = detectTempUnit();
loadSavedPrefs();
applyStaticI18n();
syncSwToggleUI();
bindEvents();
renderLocationHeader();
renderMonitorBar();
updateClockAndPhoto();
try {
  const initView = new URLSearchParams(location.search).get('view');
  if (initView === 'dir' || initView === 'sat') switchView(initView);
} catch {}
registerServiceWorker();
trackPageview();
refreshAll(false);
checkSilentGpsUpdate(false);

setInterval(updateClockAndPhoto, 30000);
setInterval(() => {
  if (!document.hidden || state.alertEnabled) {
    refreshAll(false);
    if (state.pos.mode === 'gps') checkSilentGpsUpdate(false);
  }
}, AUTO_REFRESH_MS);
document.addEventListener('visibilitychange', () => {
  syncAnimBatteryGuard();
  if (!document.hidden) {
    updateClockAndPhoto();
    if (state.alertEnabled) acquireWakeLock();
    if (Date.now() - state.lastSyncMs > 3 * 60 * 1000) refreshAll(false);
    checkSilentGpsUpdate(false);
  }
});
window.addEventListener('online', () => {
  if (!document.hidden || state.alertEnabled) refreshAll(false, { bypassThrottle: true });
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) {
    updateClockAndPhoto();
    if (Date.now() - state.lastSyncMs > 3 * 60 * 1000) refreshAll(false);
    checkSilentGpsUpdate(false);
  }
});
