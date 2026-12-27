/**
 * Aurora Radar — City Search, 5-City Trip Watchlist, Live Comparison & Share Actions
 *
 * Extracted from app.js to isolate city search autocomplete, multi-city trip comparison,
 * and PNG/link sharing actions from core forecast rendering.
 */

import {
  getLang, isEn, escapeHtml, getZoneParts, matchKnownCity, resolveCityDisplayName,
  buildShareUrl, computeSolarElevation, computeDistanceKm, computeEffectiveCloud,
  parseMetNorwayHourly12
} from './aurora-engine.js';
import { findMatchingOfflineCache, isCityInWatchlist, toggleWatchlistCity } from './storage.js';
import { buildShareCardPayload, exportShareCardPng } from './share-card.js';
import { trackEvent } from './analytics.js';
import { buildShareStatusText } from './copy-formatters.js';
import { fetchMetNorwayPoint, geocodeCityCandidates } from './data-client.js';

export function createTripWatchlistController({
  $, state, tl, haptic, getPosDisplayName, toast, clearLocalCloudyOverride,
  syncBrowserUrl, renderDesktopRailCities, togglePicker, renderLocationHeader,
  fmtTemp, fmtMonthDay, refreshAll, clearGpsSuggestion, resetCityAlertState
}) {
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

  return {
    clearSearchResults, applyPickedCity, searchCity, shareStatus,
    shareForecastCard, renderTripWatchlist, togglePinCurrentCity, compareTripCities
  };
}
