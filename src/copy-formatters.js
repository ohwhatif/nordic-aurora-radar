/**
 * Nordic Aurora Radar — Pure UI Copy Formatters (Single Source of Truth)
 *
 * Keeps all 24h peak-window and scrub-bar copy generation strictly pure and
 * DOM-free so `tests/copy-contract.mjs` can exhaustively verify every single
 * number-to-copy invariant across thousands of weather/latitude/lunar states.
 */

import { escapeHtml, padLatinInZh, computeViewingGeometry, computeGeomagneticLat, requiredKpForMagLat } from './aurora-engine.js';
import { TERMS, term } from './glossary.js';

function fmtNextHr(h) {
  const m = /^(\d{2}):(\d{2})/.exec(String(h?.time || ''));
  if (!m) return '';
  return `${String((Number(m[1]) + 1) % 24).padStart(2, '0')}:${m[2]}`;
}

/** Format the 24h wave card peak headline (#homeBest) */
export function formatWavePeakSummary({
  vis = [], bestInVis = null, outZoneKind = null, isOutOfZone = false,
  bestTimeLbl = '', bestIsNextNight = false, compassGood = true, darkState = null, noaaBlind = false, en = false
} = {}) {
  const hz = vis.length || 24;
  if (isOutOfZone) {
    return outZoneKind === 'need-storm'
      ? (en ? `Activity is too weak for this latitude · needs a stronger storm over the next ${hz}h.` : `目前活動偏弱，此緯度需要更強的地磁暴才會出現極光。`)
      : (en ? `Outside the auroral zone · tap the location above to explore aurora hotspots.` : `此地不在極光帶，點上方地名可切換全球極光熱點。`);
  }
  if (!bestInVis) {
    if (darkState === 'midnight-sun') {
      return en ? 'Midnight sun · sky stays too bright all day.' : '極晝期間，全天過亮難以觀測。';
    }
    return en ? `Sky stays too bright for the next ${hz}h · check back after dark.` : `未來 ${hz} 小時天色偏亮，天黑後再查看。`;
  }
  if (noaaBlind) {
    const clearBest = Math.round(bestInVis.clear ?? 0);
    return en
      ? `NOAA offline · clearest sky ~<strong>${bestTimeLbl}</strong> (${clearBest}% clear)`
      : `NOAA 離線 · <strong>${bestTimeLbl}</strong> 最晴（晴空約 ${clearBest}%）`;
  }
  const bIdx = vis.findIndex(h => (Number.isFinite(bestInVis.dtMs) && Number.isFinite(h?.dtMs)) ? h.dtMs === bestInVis.dtMs : h?.time === bestInVis.time);
  const findContiguous = (pred) => {
    if (bIdx < 0 || !pred(vis[bIdx])) return null;
    let s = bIdx, e = bIdx;
    while (s > 0 && pred(vis[s - 1])) s--;
    while (e < vis.length - 1 && pred(vis[e + 1])) e++;
    const startLbl = escapeHtml(vis[s].time || '');
    const endLbl = fmtNextHr(vis[e]);
    return { s, e, len: e - s + 1, range: (startLbl && endLbl) ? `${startLbl}–${endLbl}` : '' };
  };
  const dayPrefixZh = bestIsNextNight ? '明晚' : '今晚';
  const bestTimeNoPrefixZh = String(bestTimeLbl || '').replace(/^(明晚|今晚)\s+/, '');
  if (bestInVis.score >= 40) {
    const win = findContiguous(h => h && !h.isDay && h.score >= 40);
    const startIdx = win ? win.s : bIdx;
    const tierTagZh = bestInVis.score >= 65 ? '極佳' : '適合';
    if (startIdx >= 4) {
      if (win && win.len >= 2 && win.range) {
        return en
          ? `Trend <strong>${win.range}</strong> · peaks ~<strong>${bestTimeLbl}</strong>`
          : `${dayPrefixZh} <strong>${win.range}</strong> 預估${tierTagZh}`;
      }
      return en
        ? `Possible window ~<strong>${bestTimeLbl}</strong>`
        : `${dayPrefixZh} <strong>${bestTimeNoPrefixZh}</strong> 預估有空檔`;
    }
    if (bIdx >= 4) {
      if (win && win.len >= 2 && win.range) {
        return en
          ? `Best <strong>${win.range}</strong> · peaks ~<strong>${bestTimeLbl}</strong>`
          : `${dayPrefixZh} <strong>${win.range}</strong> ${tierTagZh} · <strong>${bestTimeNoPrefixZh}</strong> 最強`;
      }
      return en
        ? `Possible window ~<strong>${bestTimeLbl}</strong>`
        : `${dayPrefixZh} <strong>${bestTimeNoPrefixZh}</strong> 有望出現空檔`;
    }
    if (win && win.len >= 2 && win.range) {
      return en
        ? `Best <strong>${win.range}</strong> · peaks <strong>${bestTimeLbl}</strong>`
        : `${dayPrefixZh} <strong>${win.range}</strong> ${tierTagZh} · <strong>${bestTimeNoPrefixZh}</strong> 最強`;
    }
    return en
      ? `Brief window ~<strong>${bestTimeLbl}</strong>`
      : `${dayPrefixZh} <strong>${bestTimeNoPrefixZh}</strong> 短暫空檔`;
  }
  if (bestInVis.score >= 18) {
    const win = findContiguous(h => h && !h.isDay && h.score >= 18);
    const startIdx = win ? win.s : bIdx;
    if (bestInVis.clear >= 60) {
      if (win && win.len >= 2 && win.range) {
        return en
          ? `Clear <strong>${win.range}</strong> · faint aurora`
          : `${dayPrefixZh} <strong>${win.range}</strong> 晴朗但極光偏弱`;
      }
      return en
        ? `Clear ~<strong>${bestTimeLbl}</strong> · faint aurora`
        : `${dayPrefixZh} <strong>${bestTimeNoPrefixZh}</strong> 晴朗但極光偏弱`;
    }
    const partialBreaks = (bestInVis.clear ?? 0) >= 45;
    if (startIdx >= 4) {
      if (win && win.len >= 2 && win.range) {
        return en
          ? `Fair trend <strong>${win.range}</strong>`
          : `${dayPrefixZh} <strong>${win.range}</strong> 預估普通`;
      }
      return en
        ? (partialBreaks ? `Partial breaks ~<strong>${bestTimeLbl}</strong>` : `Thinner clouds ~<strong>${bestTimeLbl}</strong>`)
        : `${dayPrefixZh} <strong>${bestTimeNoPrefixZh}</strong> ${partialBreaks ? '多雲間有空檔' : '雲層稍薄'}`;
    }
    if (win && win.len >= 2 && win.range) {
      return en
        ? `Fair <strong>${win.range}</strong> · peaks <strong>${bestTimeLbl}</strong>`
        : `${dayPrefixZh} <strong>${win.range}</strong> 普通 · <strong>${bestTimeNoPrefixZh}</strong> 最佳`;
    }
    return en
      ? (partialBreaks ? `Partial breaks ~<strong>${bestTimeLbl}</strong>` : `Brief break ~<strong>${bestTimeLbl}</strong>`)
      : `<strong>${bestTimeLbl}</strong> ${partialBreaks ? '多雲間有空檔' : '雲層稍薄'}`;
  }
  if (bestInVis.clear >= 55) {
    return en
      ? `Clearest ~<strong>${bestTimeLbl}</strong>, quiet aurora`
      : `<strong>${bestTimeLbl}</strong> 最晴，極光偏弱`;
  }
  if (compassGood === false) {
    return en
      ? `Mostly cloudy next ${hz}h; check back later`
      : `未來 ${hz} 小時偏多雲，建議先休息稍後再看`;
  }
  return en
    ? `Mostly cloudy next ${hz}h`
    : `未來 ${hz} 小時偏多雲，可看「找晴空」`;
}

/** Format a single 24h scrub-bar readout (#hourDetail) */
export function formatHourScrubDetail({
  h, idx = 0, tStr = '', lastScore = null,
  fmtTempFn = (t) => `${Math.round(t)}°C`,
  tierWord = '', scCol = 'var(--text)', noaaBlind = false, localCloudyActive = false, en = false
} = {}) {
  const hasTemp = Number.isFinite(Number(h?.temp));
  const tInt = hasTemp ? (Math.round(Number(h.temp)) || 0) : null;
  const wcInt = Number.isFinite(Number(h?.windChill)) ? (Math.round(Number(h.windChill)) || 0) : tInt;
  const windMs = Number.isFinite(Number(h?.windMs)) ? Math.round(Number(h.windMs)) : 0;
  const isTrend = idx >= 4;
  const isGated = Boolean(h?.isDay || h?.outOfZone);
  const darkPct = Number.isFinite(h?.darkScore)
    ? Math.round(h.darkScore)
    : (h?.isDay ? 0 : (h?.moonUp ? Math.max(20, 100 - Math.round((h.moonPct || 0) * 0.4)) : 100));
  const brightMoonUp = Boolean(h?.moonUp && (h.moonPct || 0) >= 60 && (h.moonAlt || 0) >= 10);
  const lowHorizonMoon = Boolean(brightMoonUp && (h.moonAlt || 0) < 18 && darkPct >= 90);
  const darkPart = h?.isDay
    ? ''
    : (darkPct >= 95 && !brightMoonUp
        ? term(TERMS.darkFull, en)
        : `${term(TERMS.darkShort, en)} ${darkPct}%`);
  const moonPart = (!h?.isDay && brightMoonUp)
    ? (lowHorizonMoon
        ? (en ? `Low moon ${Math.round(h.moonPct)}%` : `低月 ${Math.round(h.moonPct)}%`)
        : (en ? `Moon ${Math.round(h.moonPct)}%` : `月 ${Math.round(h.moonPct)}%`))
    : '';
  const darkTxt = [darkPart, moonPart].filter(Boolean).join(' · ');

  const kpVal = Number.isFinite(h?.kpFc) ? h.kpFc : null;
  const baseKpBadge = kpVal === null
    ? 'Kp --'
    : (isTrend
        ? (en ? `~Kp ${kpVal.toFixed(1)}` : `約 Kp ${kpVal.toFixed(1)}`)
        : `Kp ${kpVal.toFixed(1)}`);
  const hNeededKp = Number.isFinite(h?.neededKp) ? h.neededKp : lastScore?.neededKp;
  const hMagLat = Number.isFinite(h?.magLat) ? h.magLat : lastScore?.magLat;

  let kpBadge = baseKpBadge;
  if (noaaBlind && !h?.outOfZone) {
    kpBadge = en ? 'NOAA offline · clouds only' : 'NOAA 離線 · 僅供雲量參考';
  } else if (h?.outOfZone === 'low-lat') {
    kpBadge = en ? `Mag ${hMagLat ?? '--'}° (too low)` : `地磁 ${hMagLat ?? '--'}°（緯度過低）`;
  } else if (h?.outOfZone === 'need-storm') {
    kpBadge = en
      ? `${baseKpBadge} (need ${hNeededKp ?? '--'}+ here)`
      : `${baseKpBadge}（此地需 ≥ ${hNeededKp ?? '--'}）`;
  } else if (!h?.isDay && (h?.clear ?? 0) >= 50 && (h?.score ?? 0) < 40 && Number.isFinite(h?.auroraScore) && h.auroraScore < 50) {
    if (Number.isFinite(hNeededKp) && hNeededKp >= 2.0) {
      const strongKp = Math.min(9, Math.ceil(hNeededKp + 1.2));
      kpBadge = (kpVal !== null && kpVal >= hNeededKp - 0.3)
        ? (en ? `${baseKpBadge} (low horizon, need ${strongKp}+)` : `${baseKpBadge}（此地低空微弱，需 ${strongKp}+）`)
        : (en ? `${baseKpBadge} (faint here, need ${hNeededKp}+)` : `${baseKpBadge}（此地偏弱，需 ≥ ${hNeededKp}）`);
    } else {
      kpBadge = en ? `${baseKpBadge} (quiet aurora)` : `${baseKpBadge}（極光偏弱）`;
    }
  }

  const scoreNum = h?.score ?? 0;
  const scoreReadout = (noaaBlind && !isGated)
    ? (en ? '-- · NOAA offline' : '-- · NOAA 離線')
    : ((!isTrend || isGated)
        ? `${scoreNum}/99 ${tierWord}`
        : (en ? `~${scoreNum}/99 ${tierWord}` : `約 ${scoreNum}/99 ${tierWord}`));
  const scoreReadoutHtml = (noaaBlind && !isGated)
    ? scoreReadout
    : ((!isTrend || isGated)
        ? `${scoreNum}<span class="sb-max">/99</span> ${tierWord}`
        : (en ? `~${scoreNum}<span class="sb-max">/99</span> ${tierWord}` : `約 ${scoreNum}<span class="sb-max">/99</span> ${tierWord}`));
  const clearSpread = (Number.isFinite(h?.clearLow) && Number.isFinite(h?.clearHigh))
    ? (h.clearHigh - h.clearLow)
    : 0;
  const scoreSpread = (Number.isFinite(h?.scoreLow) && Number.isFinite(h?.scoreHigh))
    ? (h.scoreHigh - h.scoreLow)
    : 0;
  const highSkyUncert = isTrend && !isGated && (clearSpread >= 40 || scoreSpread >= 35);
  const manualTagHtml = (localCloudyActive && idx === 0 && !isGated)
    ? ` <span class="sb-tag sb-tag-warn">${en ? 'Your report' : '手動回報'}</span>`
    : '';
  const trendTagHtml = manualTagHtml || ((isTrend && !isGated && !noaaBlind)
    ? (highSkyUncert
        ? ` <span class="sb-tag sb-tag-warn">${term(TERMS.skyUncertain, en)}</span>`
        : ` <span class="sb-tag">${term(TERMS.trendRef, en)}</span>`)
    : '');
  const clearPart = (isTrend && !h?.isDay)
    ? (en ? `~${h?.clear ?? 0}% clear` : `晴空約 ${h?.clear ?? 0}%`)
    : (en ? `${h?.clear ?? 0}% clear` : `晴空 ${h?.clear ?? 0}%`);
  const tempPart = hasTemp
    ? ((tInt - wcInt >= 3) ? (en ? `Feels ${fmtTempFn(wcInt)}` : `體感 ${fmtTempFn(wcInt)}`) : fmtTempFn(tInt))
    : '';
  const windPart = windMs >= 10 ? (en ? `Wind ${windMs} m/s` : `風速 ${windMs} m/s`) : '';
  const metaParts = [clearPart, darkPart, moonPart, tempPart, windPart, kpBadge].filter(Boolean);
  const rightMeta = metaParts.map(p => `<span class="meta-item nowrap">${p}</span>`).join('');
  const effCol = (noaaBlind && !isGated) ? 'var(--amber)' : scCol;
  const html = `<div class="sb-top"><strong>${tStr}</strong> <strong style="color:${effCol}">${scoreReadoutHtml}</strong>${trendTagHtml}</div><div class="sb-bot">${rightMeta}</div>`;
  return { html, scoreReadout, darkTxt, kpBadge, clearPart, plainText: `${tStr} ${scoreReadout} | ${metaParts.join(' · ')}` };
}

/**
 * Format 3-Night Outlook row metrics with strict Co-Temporal Parity (INV-13 / INV-15):
 * - Tonight (idx === 0) ALWAYS displays the peak hour's clear-sky % and Kp (matching the 24h chart above),
 *   and if another (cloudier) hour reaches a much higher Kp (diff >= 0.8 or G1+ threshold >= 5.0), explicitly splits peak vs night max.
 */
export function formatOutlookRowStats({ n, idx = 0, en = false } = {}) {
  const isMismatch = Boolean(n?.peakCloudMismatch && Number.isFinite(n?.kpPeakClear));
  const hasPeakWindow = Boolean(n?.bestWindow && (n?.bestNightScore ?? 0) >= 18);
  const usePeakHour = Boolean((hasPeakWindow || idx === 0) && Number.isFinite(n?.peakClear));
  const displayClear = isMismatch
    ? n.kpPeakClear
    : (usePeakHour ? n.peakClear : n?.bestClear);
  const clearTxt = isMismatch
    ? (en ? `${n.kpPeakClear}% clear at peak` : `極光強時晴空 ${n.kpPeakClear}%`)
    : (displayClear !== null && displayClear !== undefined
        ? (en ? `${displayClear}% clear` : `${term(TERMS.clearSky, false)} ${displayClear}%`)
        : term(TERMS.status.noDarkSky, en));

  const maxKp = Number(n?.maxKp || 0);
  const peakKp = Number.isFinite(n?.peakKp) ? Number(n.peakKp) : null;
  const gSplit = Boolean(idx === 0 && (n?.gScale || 0) >= 1 && peakKp !== null && peakKp < 5.0 && maxKp >= 5.0);
  const kpSplit = Boolean(((hasPeakWindow || idx === 0) && peakKp !== null && (maxKp - peakKp) >= 0.8) || gSplit);
  const fmtDayKp = (v) => (v >= 4.5 && v < 5.0) ? v.toFixed(1) : String(Math.round(v));
  let kpTxt;
  if (n?.kpAvailable === false) {
    kpTxt = en ? 'Kp pending' : 'Kp 待發布';
  } else if (idx > 0) {
    kpTxt = kpSplit
      ? (en ? `~Kp ${fmtDayKp(peakKp)} (max ${fmtDayKp(maxKp)})` : `約 Kp ${fmtDayKp(peakKp)}（高至 ${fmtDayKp(maxKp)}）`)
      : (en ? `~Kp ${fmtDayKp(maxKp)}` : `約 Kp ${fmtDayKp(maxKp)}`);
  } else {
    kpTxt = kpSplit
      ? (en ? `Kp ${peakKp.toFixed(1)} (max ${maxKp.toFixed(1)})` : `Kp ${peakKp.toFixed(1)}（高至 ${maxKp.toFixed(1)}）`)
      : `Kp ${maxKp.toFixed(1)}`;
  }
  const winTxt = n?.bestWindow ? `${term(TERMS.peak, en)} ${n.bestWindow}` : '';
  return { clearTxt, kpTxt, winTxt, iconClearPct: displayClear, kpSplit };
}

/**
 * Single Source of Truth for NOAA storm priority (shared by Hero storm banner/tag, ambient mood, and Trust Sheet #tsStormNote).
 * Guarantees Hero banner/tag and Trust Sheet storm card always agree 100% on source, G-level, and active vs watch state.
 * When explicit live geomagnetic telemetry (liveKp) is provided, reconciles 3h-lagging NOAA synoptic alerts/scales against
 * real-time solar wind & Kp so quiet Kp 1.3 never collides with a stale "storm active now" banner.
 */
export function resolveStormEvent({
  scales = null, noaaAlert = null, liveKp = null, effKp = null, bal = null, fmiMag = null, goesSub = null
} = {}) {
  const hasAlert = Boolean(noaaAlert && noaaAlert.active);
  const hasScale = Boolean(scales && scales.active);
  if (!hasAlert && !hasScale) return null;
  let useAlert = hasAlert && (noaaAlert.kind === 'cme-shock' || (noaaAlert.gScale || 0) >= (scales?.currentScale || 0));
  let isShock = Boolean(useAlert && noaaAlert.kind === 'cme-shock');
  let level = useAlert
    ? Math.max(1, Math.min(5, Number(noaaAlert.gScale) || 1))
    : Math.max(0, Math.min(5, Number((scales?.currentScale >= 1 ? scales.currentScale : scales?.maxForecastScale) || 0)));
  if (!isShock && level < 1) return null;
  let isWarn = useAlert ? Boolean(noaaAlert.isWarning) : !((scales?.currentScale || 0) >= 1);
  let peakDate = useAlert ? null : (scales?.peakDate || null);
  let shockPendingKp = false;
  let reconciled = null;

  if (Number.isFinite(liveKp)) {
    const effKpVal = Number.isFinite(effKp) ? effKp : liveKp;
    const coupledShock = Boolean(bal?.shockActive && !(Number.isFinite(bal?.nextBz) && bal.nextBz > 1.5 && (bal?.avgNewell60 ?? 0) < 3200));
    const liveActive = Boolean(
      fmiMag?.active || goesSub?.active || coupledShock ||
      (Number.isFinite(bal?.nowBz) && bal.nowBz <= -4) ||
      (Number.isFinite(bal?.nextBz) && bal.nextBz <= -5)
    );
    const liveQuiet = liveKp < 3.0 && effKpVal < 3.5 && !liveActive;

    // 1. Stale 3h synoptic "storm active now" vs clearly quiet live telemetry: demote to upcoming watch or suppress
    if (!isShock && !isWarn && liveQuiet) {
      const fScale = Math.max(0, Math.min(5, Number(scales?.maxForecastScale) || 0));
      if (fScale >= 1) {
        useAlert = false;
        isShock = false;
        level = fScale;
        isWarn = true;
        peakDate = scales?.peakDate || null;
        reconciled = 'subsided-to-watch';
      } else {
        return null;
      }
    }

    // 2. Genuine arrived Sudden Impulse (SUMSUD) while Kp has not yet responded (15-45m magnetospheric lag or northward sheath)
    if (isShock && !isWarn && liveKp < 3.5 && effKpVal < 4.0 && !fmiMag?.active && !goesSub?.active) {
      shockPendingKp = true;
      reconciled = 'shock-pending-kp';
    }
  }

  const isSevere = level >= 3 || isShock;
  return { useAlert, isShock, level, isWarn, isActiveNow: !isWarn, isSevere, peakDate, shockPendingKp, reconciled };
}

/**
 * Format actionable NOAA G1–G5 / CME storm details for #tsStormNote inside #trustSheet.
 * Uses stable nightside geomagnetic latitude baseline so daytime watches NEVER flip-flop
 * against tonight's 24h chart due to dayside MLT contraction.
 */
export function formatStormAlertDetail({
  scales = null, noaaAlert = null, sc = null, lat = 69.97, lon = null, en = false, fmtDateFn = null,
  liveKp = null, effKp = null, bal = null, fmiMag = null, goesSub = null
} = {}) {
  const ev = resolveStormEvent({ scales, noaaAlert, liveKp, effKp, bal, fmiMag, goesSub });
  if (!ev) return null;

  const gNamesZh = { 1: '輕度', 2: '中度', 3: '強烈', 4: '嚴重', 5: '極端' };
  const gNamesEn = { 1: 'Minor', 2: 'Moderate', 3: 'Strong', 4: 'Severe', 5: 'Extreme' };
  const { useAlert, isShock, level: lvl, isWarn, shockPendingKp } = ev;

  const stormKp = Math.min(9, 4 + Math.max(1, lvl));
  const baseMag = (Number.isFinite(lat) && Number.isFinite(lon))
    ? Math.abs(computeGeomagneticLat(lat, lon))
    : (Number.isFinite(sc?.magLat) ? Math.abs(sc.magLat) : null);
  const isPolarCap = baseMag !== null && baseMag >= 74;
  const lookSouth = (lat < 0) !== isPolarCap;
  const dirZh = lookSouth ? '南方' : '北方';
  const dirEn = lookSouth ? 'southern' : 'northern';
  const nightNeedKp = baseMag !== null ? requiredKpForMagLat(baseMag + 1.0) : null;
  const needKp = nightNeedKp !== null ? nightNeedKp : (Number.isFinite(sc?.neededKp) ? sc.neededKp : null);
  let localNote;
  if (sc?.outOfZone === 'low-lat') {
    const ml = Number.isFinite(sc?.magLat) ? sc.magLat : '--';
    localNote = en
      ? `Magnetic latitude (${ml}°) is too low; even a G${lvl} storm rarely reaches here.`
      : `此地磁緯度偏低（地磁 ${ml}°），即使達 G${lvl} 地磁暴通常也看不到。`;
  } else if (needKp !== null && needKp <= 1) {
    localNote = en
      ? `You are right under the auroral oval here; under clear dark skies, aurora can reach overhead and across the ${dirEn} sky.`
      : `此地就在極光帶下方，天黑晴朗時極光常可直接出現在頭頂與${dirZh}天空。`;
  } else if (needKp !== null) {
    if (stormKp >= needKp + 1.5) {
      localNote = en
        ? `Typically needs Kp ${needKp}+ here; this storm is strong enough to bring aurora overhead and across the ${dirEn} sky under clear dark skies.`
        : `此地通常需 Kp ${needKp} 以上，這波強度足夠，天黑晴朗時極光可達頭頂至${dirZh}天空。`;
    } else if (stormKp >= needKp) {
      localNote = en
        ? `Typically needs ~Kp ${needKp} here, so this storm can reach you; look low toward the ${dirEn} horizon or try night mode under clear dark skies.`
        : `此地通常需 Kp ${needKp} 左右，這波剛好達標，天黑晴朗時可望向${dirZh}低空或用手機夜拍。`;
    } else {
      localNote = en
        ? `Typically needs Kp ${needKp}+ here, so G${lvl} (Kp ${stormKp}) is usually still too weak.`
        : `此地通常需 Kp ${needKp} 以上，G${lvl}（Kp ${stormKp}）對當地來說仍偏弱。`;
    }
  } else {
    localNote = en
      ? `Under clear dark skies, aurora can brighten toward the ${dirEn} horizon.`
      : `天黑晴朗時，極光可能明顯增強並向${dirZh}擴展。`;
  }

  const cloudBlockedNow = Boolean(sc && !sc.isTooBright && !sc.outOfZone && Number.isFinite(sc.skyScore) && sc.skyScore < 40);
  const cloudNoteEn = cloudBlockedNow ? ' Local clouds are thick right now, keeping the live index low until skies break.' : '';
  const cloudNoteZh = cloudBlockedNow ? '目前當地雲層較厚，所以即時指數偏低，須待雲縫開啟。' : '';

  let title;
  let body;
  const isActiveNow = !isWarn;
  if (useAlert) {
    if (isShock) {
      title = isWarn
        ? (en ? 'NOAA Solar Storm (CME) Warning' : 'NOAA 太陽風暴（CME）即將抵達')
        : (shockPendingKp
            ? (en ? 'NOAA Solar Wind Shock Detected (Kp Still Low)' : 'NOAA 偵測到太陽風衝擊（目前 Kp 仍低）')
            : (en ? 'NOAA Solar Storm Shock Arrived' : 'NOAA 太陽風暴衝擊已抵達'));
      body = shockPendingKp
        ? (en
            ? `A solar wind shock was detected, though geomagnetic activity is still low (response often lags 15 to 45 min, and bursts only build if incoming wind turns favourable). ${localNote}${cloudNoteEn}`
            : `已測得太陽風衝擊，但目前地磁反應仍偏弱（通常滯後 15–45 分鐘，若後續太陽風條件未配合則不一定爆發）。${localNote}${cloudNoteZh}`)
        : (en
            ? `A CME shock can trigger sudden bursts within 30–60 min. ${localNote}${cloudNoteEn}`
            : `太陽風暴衝擊可能在 30–60 分鐘內引發爆發。${localNote}${cloudNoteZh}`);
    } else {
      const gEn = gNamesEn[lvl] || 'Geomagnetic';
      const gZh = gNamesZh[lvl] || '';
      title = isWarn
        ? (en ? `NOAA G${lvl} (${gEn}) Storm Watch` : `NOAA G${lvl} ${gZh}地磁暴預警`)
        : (en ? `NOAA G${lvl} (${gEn}) Storm Active` : `NOAA G${lvl} ${gZh}地磁暴進行中`);
      const leadStatusEn = isWarn ? `Advance watch (not yet active), up to Kp ${stormKp}.` : `Active now, up to Kp ${stormKp}.`;
      const leadStatusZh = isWarn ? `屬預先警報（尚未抵達），預估強度約 Kp ${stormKp}。` : `目前進行中，強度約達 Kp ${stormKp}。`;
      body = en
        ? `${leadStatusEn} ${localNote}${cloudNoteEn}`
        : `${leadStatusZh}${localNote}${cloudNoteZh}`;
    }
  } else {
    const isNow = isActiveNow;
    const dStr = typeof fmtDateFn === 'function' ? (fmtDateFn(ev.peakDate, en) || '') : '';
    const gEn = gNamesEn[lvl] || 'Geomagnetic';
    const gZh = gNamesZh[lvl] || '';
    title = isNow
      ? (en ? `NOAA G${lvl} (${gEn}) Storm Active` : `NOAA G${lvl} ${gZh}地磁暴進行中`)
      : (en ? `NOAA G${lvl} (${gEn}) Storm Watch${dStr ? ` · ${dStr}` : ''}` : `NOAA ${dStr ? `${dStr} ` : ''}G${lvl} ${gZh}地磁暴預警`);
    const watchTailEn = isNow
      ? 'Check the 24h chart for clear dark hours.'
      : 'Check the 3-night and hourly forecast for clear dark hours.';
    const watchTailZh = isNow
      ? '可搭配 24 小時預報看晴空時段。'
      : '可搭配未來三晚與逐時預報看晴空時段。';
    const leadStatusEn = isNow ? `Active now up to G${lvl} (Kp ${stormKp}).` : `Advance watch (not yet active), forecast up to G${lvl} (Kp ${stormKp}).`;
    const leadStatusZh = isNow ? `目前進行中，最高可達 G${lvl}（Kp ${stormKp}）。` : `屬預先警報（尚未抵達），預估最高達 G${lvl}（Kp ${stormKp}）。`;
    body = en
      ? `${leadStatusEn} ${localNote}${cloudNoteEn} ${watchTailEn}`
      : `${leadStatusZh}${localNote}${cloudNoteZh}${watchTailZh}`;
  }

  return {
    title,
    body,
    level: lvl,
    stormKp,
    isActiveNow,
    shockPendingKp,
    linkUrl: 'https://www.spaceweather.gov/products/alerts-watches-and-warnings',
    linkLabel: en ? 'NOAA Storm Alerts ↗' : 'NOAA 警報原文 ↗'
  };
}

/**
 * Compute an honest clear-sky percentage range (e.g. 20–80%) when weather models diverge sharply
 * or ensemble spread is wide and no nearby ground station overrides it.
 * Always anchors nowHour.clear inside [lo, hi] so the headline clear % never falls outside its own range.
 */
export function computeHeroSkyRange({ cloudConsensus = null, nowHour = null, metarCalibrated = false } = {}) {
  if (metarCalibrated) return null;
  const curClr = Number.isFinite(nowHour?.clear) ? Math.max(0, Math.min(100, Math.round(nowHour.clear))) : null;
  if (cloudConsensus && Number.isFinite(cloudConsensus.metAvg3h) && Number.isFinite(cloudConsensus.omAvg3h) && (cloudConsensus.diffPct ?? 0) >= 25) {
    const c1 = Math.max(0, Math.min(100, Math.round(100 - cloudConsensus.metAvg3h)));
    const c2 = Math.max(0, Math.min(100, Math.round(100 - cloudConsensus.omAvg3h)));
    const lo = curClr !== null ? Math.min(c1, c2, curClr) : Math.min(c1, c2);
    const hi = curClr !== null ? Math.max(c1, c2, curClr) : Math.max(c1, c2);
    if (hi - lo >= 20) return { lo, hi, spread: hi - lo, source: 'models' };
  }
  if (nowHour && Number.isFinite(nowHour.clearLow) && Number.isFinite(nowHour.clearHigh)) {
    const rawLo = Math.max(0, Math.min(100, Math.round(nowHour.clearLow)));
    const rawHi = Math.max(0, Math.min(100, Math.round(nowHour.clearHigh)));
    const lo = curClr !== null ? Math.min(rawLo, curClr) : rawLo;
    const hi = curClr !== null ? Math.max(rawHi, curClr) : rawHi;
    if (hi - lo >= 35) return { lo, hi, spread: hi - lo, source: 'ensemble' };
  }
  return null;
}

/**
 * Pure Hero ViewModel builder (Single Source of Truth for aurSubHtml, heroCue, heroSub,
 * plain-language headline, and Naked Eye vs Phone Night Mode dual-track guidance).
 * Keeps src/app.js thin while letting copy-contract.mjs exhaustively verify Hero copy invariants.
 */
export function buildHeroViewModel({
  pos = { lat: 69.65, lon: 18.96 }, sc = {}, kp = null, mltNow = null, darkWin = null,
  act = {}, activeHrs = [], localizedNights3 = [], refNowMs = Date.now(), urbanGlare = null,
  noaaBlind = false, skyRange = null, localCloudyOverride = false, escapeSummary = null,
  sunAltNow = null, en = false
} = {}) {
  const kpShort = kp !== null && Number.isFinite(Number(kp)) ? Number(kp).toFixed(1) : '--';
  const baseMag = (Number.isFinite(pos?.lat) && Number.isFinite(pos?.lon))
    ? Math.abs(computeGeomagneticLat(pos.lat, pos.lon))
    : (Number.isFinite(sc.magLat) ? Math.abs(sc.magLat) : null);
  const nightNeedKp = baseMag !== null ? requiredKpForMagLat(baseMag + 1.0) : null;
  const displayNeedKp = (sc.isTooBright && nightNeedKp !== null) ? nightNeedKp : sc.neededKp;
  const showNeedKp = sc.outOfZone === 'need-storm' || (Number.isFinite(displayNeedKp) && displayNeedKp >= 2.5 && (sc.auroraScore ?? 0) < 55);
  const aurSubHtml = sc.outOfZone === 'low-lat'
    ? `<span class="nowrap">${en ? `Mag ${sc.magLat}°` : `地磁 ${sc.magLat}°`}</span>`
    : (noaaBlind
        ? `<span class="nowrap">${en ? 'NOAA offline' : 'NOAA 離線'}</span>`
        : (showNeedKp
            ? `<span class="nowrap">Kp ${kpShort} · ${en ? `need ${displayNeedKp}` : `需 ${displayNeedKp}`}</span>`
            : `<span class="nowrap">Kp ${kpShort}${(sc.auroraScore ?? 0) >= 55 ? (en ? ' · Active' : ' · 活躍') : ''}</span>`));

  const resolveViewDir = () => {
    const geom = computeViewingGeometry({
      lat: pos.lat, lon: pos.lon,
      kp: Math.max(kp ?? 0, sc.effKp ?? 0), mlt: mltNow, lang: en ? 'en' : 'zh'
    });
    const lookSouth = (pos.lat < 0) !== (geom.mode === 'overhead-eq');
    const isOverhead = (geom.mode === 'overhead' || geom.mode === 'overhead-eq')
      && !(Math.abs(sc.magLat ?? 65) < 60 && (sc.effKp ?? kp ?? 0) < 5.5);
    return {
      geom,
      lookSouth,
      isOverhead,
      dirZh: lookSouth ? '南方' : '北方',
      dirEn: lookSouth ? 'south' : 'north'
    };
  };

  const total = Number(sc.total) || 0;
  const skyScore = Number(sc.skyScore) || 0;
  const aurScore = Number(sc.auroraScore) || 0;

  if (localCloudyOverride && !sc.isTooBright && sc.outOfZone !== 'low-lat') {
    const hasEscape = Boolean(escapeSummary?.label && Number.isFinite(escapeSummary?.clear3h));
    const escTxtZh = hasEscape
      ? `周邊較晴方向：${escapeSummary.label}（晴空約 ${escapeSummary.clear3h}%）`
      : '周邊同樣雲厚，建議先看實拍鏡頭或稍後再確認';
    const escTxtEn = hasEscape
      ? `Clearer nearby: ${escapeSummary.label} (~${escapeSummary.clear3h}% clear)`
      : 'Nearby areas are also cloudy · check live sky cams or wait';
    return {
      aurSubHtml,
      headline: en ? 'Marked Cloudy Here' : '現場已標記為陰天',
      pillTone: 'amber',
      showDualTrack: true,
      eyeText: en ? 'Blocked by local clouds' : '頭頂雲層遮擋',
      eyeTone: 'muted',
      camText: hasEscape
        ? (en ? 'Try clearer skies nearby' : '改往周邊晴空或看實拍')
        : (en ? 'Check sky cams for breaks' : '看實拍鏡頭等雲縫'),
      camTone: 'amber',
      heroCue: en ? escTxtEn : escTxtZh,
      heroSub: en
        ? 'Local report active for 30 min · tap Reset below to restore forecast'
        : '已暫以現場陰天計算，30 分鐘後自動恢復（或點下方恢復預報）'
    };
  }

  if (noaaBlind && !sc.isTooBright && sc.outOfZone !== 'low-lat') {
    const skyClearNow = skyScore >= 55;
    return {
      aurSubHtml,
      headline: en ? 'NOAA Feed Offline' : 'NOAA 資料暫時離線',
      pillTone: 'amber',
      showDualTrack: true,
      eyeText: en ? 'Space weather unavailable' : '暫缺即時地磁資料',
      eyeTone: 'amber',
      camText: skyClearNow
        ? (en ? 'Clear sky · try a test shot' : '晴空良好，可試拍確認')
        : (en ? 'Check cloud breaks & sky cams' : '先看雲量破口與實拍'),
      camTone: skyClearNow ? 'good' : 'muted',
      heroCue: skyClearNow
        ? (en ? `Sky is ${skyScore}% clear · step outside or check live sky cams` : `目前晴空 ${skyScore}%，請直接抬頭觀察或看實拍鏡頭`)
        : (en ? 'Space weather unavailable · check clear-sky radar & retry shortly' : '暫無法取得地磁資料，可先查看雲量並稍後重試'),
      heroSub: ''
    };
  }

  // 1. Plain-language probabilistic headline + Naked Eye vs Phone Night Mode dual-track cards
  let headline = '';
  let pillTone = 'muted';
  let showDualTrack = true;
  let eyeText = '';
  let eyeTone = 'muted';
  let camText = '';
  let camTone = 'muted';

  if (sc.outOfZone === 'low-lat') {
    headline = en ? 'Outside Auroral Zone' : '不在極光帶';
    pillTone = 'muted';
    showDualTrack = false;
  } else if (sc.outOfZone === 'need-storm') {
    headline = en ? 'Stronger Storm Needed' : '需更強地磁活動';
    pillTone = 'muted';
    showDualTrack = false;
  } else if (sc.isTooBright) {
    const isTwilightBright = Number.isFinite(sunAltNow) && sunAltNow < 0;
    headline = isTwilightBright
      ? (en ? 'Twilight · Too Bright' : '暮光過亮')
      : (en ? 'Daylight · Too Bright' : '白晝過亮');
    pillTone = 'blue';
    eyeText = en ? 'Too bright to see' : '天色過亮無法辨識';
    eyeTone = 'blue';
    if (darkWin?.state === 'twilight-wait' && darkWin.nextDarkHM) {
      camText = en ? `Check after dark (${darkWin.nextDarkHM})` : `待 ${darkWin.nextDarkHM} 入夜後觀測`;
    } else if (darkWin?.state === 'midnight-sun') {
      camText = en ? 'Midnight sun · too bright' : '極晝期間難以觀測';
    } else {
      camText = en ? 'Check after dark' : '待入夜後觀測';
    }
    camTone = 'blue';
  } else if (total >= 65) {
    headline = en ? 'Strong Aurora Likely' : '強極光高機率可見';
    pillTone = 'prime';
    eyeText = en ? 'Bright movement likely' : '高機率見清晰舞動';
    eyeTone = 'prime';
    camText = en ? 'Crisp in 1–2s exposure' : '短曝 1–2 秒即清晰';
    camTone = 'prime';
  } else if (total >= 40) {
    headline = en ? 'Naked-Eye Arc Likely' : '肉眼有機會見光帶';
    pillTone = 'good';
    eyeText = en ? 'Soft to clear green arc' : '可見淡綠至翠綠弧';
    eyeTone = 'good';
    camText = en ? 'Clear colour & structure' : '長曝色彩層次清晰';
    camTone = 'prime';
  } else if (total >= 18) {
    pillTone = 'amber';
    if (skyScore < 45 && aurScore >= 45) {
      headline = en ? 'Possible in Cloud Gaps' : '雲縫間有機會可見';
      eyeText = en ? 'Depends on sky breaks' : '視雲縫開合而定';
      eyeTone = 'amber';
      camText = en ? 'May catch green in gaps' : '雲隙長曝有機會拍到';
      camTone = 'good';
    } else {
      headline = en ? 'Faint Glow Possible' : '有機會拍到微光';
      eyeText = en ? 'Faint, often grey-white' : '偏淡，多似灰白霧';
      eyeTone = 'amber';
      camText = en ? 'Night mode may catch green' : '長曝有機會顯綠';
      camTone = 'good';
    }
  } else {
    pillTone = 'muted';
    const isTwilightDim = !sc.isTooBright && Number.isFinite(sc.twilightFactor) && sc.twilightFactor < 0.75 && aurScore >= 40 && skyScore >= 35;
    if (isTwilightDim) {
      pillTone = 'amber';
      headline = en ? 'Twilight Fading · Wait for Dark' : '暮光漸暗 · 天黑後更佳';
      eyeText = en ? 'Sky still too bright' : '暮光尚強，不易辨識';
      eyeTone = 'amber';
      camText = en ? 'Better as sky darkens' : '待天色更暗後較佳';
      camTone = 'amber';
    } else if (skyScore < 40 && aurScore >= 40) {
      headline = en ? 'Cloud-Blocked · Active' : '雲層遮蔽 · 高空活躍';
      eyeText = en ? 'Blocked by thick cloud' : '厚雲遮擋視線';
      eyeTone = 'muted';
      camText = en ? 'Needs a clear gap' : '需等雲洞開啟';
      camTone = 'amber';
    } else if (skyScore < 45) {
      headline = en ? 'Cloudy · Quiet Activity' : '雲多且活動偏弱';
      eyeText = en ? 'Cloudy & quiet overhead' : '厚雲且活動偏弱';
      eyeTone = 'muted';
      camText = en ? 'Unlikely to register' : '暫不易拍到極光';
      camTone = 'muted';
    } else {
      const vd = resolveViewDir();
      const isLowLatRedCam = skyScore >= 55 && vd.geom?.mode === 'low'
        && Number.isFinite(vd.geom.elevUpperDeg) && vd.geom.elevUpperDeg >= 8
        && Number.isFinite(vd.geom.elevGreenDeg) && vd.geom.elevGreenDeg < 4
        && Math.max(kp ?? 0, sc.effKp ?? 0) >= 6.8;
      if (isLowLatRedCam) {
        pillTone = 'amber';
        headline = en ? 'Low-Horizon Red Glow (Camera)' : '低空紅極光 · 建議長曝試拍';
        eyeText = en ? 'Too faint for naked eye' : '肉眼難見，僅極淡紅暈';
        eyeTone = 'muted';
        camText = en ? `Try 5–10s ${vd.dirEn} horizon` : `${vd.dirZh}低空，長曝試拍紅光`;
        camTone = 'amber';
      } else {
        headline = en ? 'Quiet Geomagnetic Activity' : '極光活動偏弱';
        eyeText = en ? 'Very faint, hard to spot' : '極淡，多難辨識';
        eyeTone = 'muted';
        camText = en ? 'Only faint glow at best' : '長曝僅偶見微光';
        camTone = 'amber';
      }
    }
  }

  // 2. Concise 1-line action / direction cue (#vTitle) — strictly zero em-dashes in EN
  const stripEmDash = (s) => (en ? String(s || '').replace(/\s*—\s*/g, ' · ') : String(s || ''));
  let heroCue = stripEmDash(act.title || '');
  let heroSub = '';
  const inStrongGlare = Boolean(urbanGlare?.level === 'strong' && !urbanGlare.stormPierces);
  const lowLatRedActive = !sc.outOfZone && !sc.isTooBright && total < 18 && skyScore >= 55
    && Math.max(kp ?? 0, sc.effKp ?? 0) >= 6.8
    && (() => {
      const g = resolveViewDir().geom;
      return g?.mode === 'low' && Number.isFinite(g.elevUpperDeg) && g.elevUpperDeg >= 8 && Number.isFinite(g.elevGreenDeg) && g.elevGreenDeg < 4;
    })();
  if (act.actionType === 'drive') {
    heroCue = stripEmDash(act.title || '');
    heroSub = stripEmDash(act.lead || '');
  } else if (act.actionType === 'daylight') {
    heroCue = stripEmDash(act.lead || act.title || '');
  } else if (act.actionType === 'low-lat') {
    heroCue = stripEmDash(act.title || '');
    if (sc.outOfZone === 'need-storm' && act.lead) {
      heroSub = stripEmDash(act.lead);
    }
  } else if (act.actionType === 'go') {
    const { lookSouth, isOverhead, dirZh, dirEn } = resolveViewDir();
    const dirCueZh = total >= 65
      ? (isOverhead && !inStrongGlare
          ? (lookSouth ? '現在適合出門，朝頭頂與南方觀察' : '現在適合出門，朝頭頂與北方觀察')
          : `現在適合出門，避開市區光害，朝${isOverhead ? `頭頂與${dirZh}` : `${dirZh}低空`}觀察`)
      : (total >= 40
          ? (isOverhead && !inStrongGlare
              ? (lookSouth ? '適合出門，留意頭頂與南方天空' : '適合出門，留意頭頂與北方天空')
              : `適合出門，避開光害，留意${isOverhead ? dirZh : `${dirZh}低空`}`)
          : (skyScore >= 55
              ? (inStrongGlare
                  ? `天空偏晴但市區光害會吃掉微光 · 避開路燈朝${dirZh}${isOverhead ? '' : '低空'}觀察`
                  : `天空偏晴，朝${dirZh}${isOverhead ? '' : '低空'}留意微弱極光`)
              : '極光活動轉強，留意雲縫變化'));
    const dirCueEn = total >= 65
      ? (isOverhead && !inStrongGlare
          ? (lookSouth ? 'Go out now · look overhead and south' : 'Go out now · look overhead and north')
          : `Go out now · move away from city lights, look ${dirEn}`)
      : (total >= 40
          ? (isOverhead && !inStrongGlare
              ? (lookSouth ? 'Good time to head out · watch overhead and south' : 'Good time to head out · watch overhead and north')
              : `Good time to head out · look ${dirEn} away from city lights`)
          : (skyScore >= 55
              ? (inStrongGlare
                  ? `Clear sky · step away from city lights, look ${dirEn}${isOverhead ? '' : ' low on horizon'}`
                  : `Clear sky · watch ${dirEn}${isOverhead ? '' : ' low on horizon'} for faint aurora`)
              : 'Aurora active · watch for cloud gaps'));
    heroCue = en ? dirCueEn : dirCueZh;
    if (act.safetyCue) heroSub = stripEmDash(act.safetyCue);
  } else if (act.actionType === 'wait' && act.preserveCue) {
    heroCue = stripEmDash(act.title || '');
    heroSub = stripEmDash(act.lead || '');
  } else if (act.actionType === 'wait' && total >= 18 && total < 40) {
    const { isOverhead, dirZh, dirEn } = resolveViewDir();
    if (act.stayAdvisor) {
      const baseStay = stripEmDash(act.title || '');
      heroCue = (inStrongGlare && act.stayAdvisor === 'loading')
        ? (en ? `${baseStay} · step away from city lights` : `${baseStay} · 避開市區光害`)
        : baseStay;
    } else if (skyScore >= 55) {
      heroCue = inStrongGlare
        ? (en
            ? `Clear sky with quiet activity · step away from city lights, check ${dirEn}${isOverhead ? '' : ' low on horizon'}`
            : `晴空但市區光害會吃掉微光 · 避開路燈朝${dirZh}${isOverhead ? '' : '低空'}留意`)
        : (en
            ? `Clear sky with quiet activity · check ${dirEn}${isOverhead ? '' : ' low on horizon'}`
            : `晴空良好但地磁偏弱，朝${dirZh}${isOverhead ? '' : '低空'}留意`);
    } else {
      heroCue = stripEmDash(act.title || '');
    }
  } else if (act.actionType === 'wait' && total < 18 && skyScore < 45) {
    const upcoming = (activeHrs || []).slice(1, 24).filter(h => !Number.isFinite(h?.dtMs) || h.dtMs > refNowMs + 15 * 60000);
    const firstGood = upcoming.find(h => h && !h.isDay && h.score >= 40)
      || upcoming.find(h => h && !h.isDay && h.clear >= 55);
    const startT = firstGood?.time || '';
    const quietNow = act.auroraWorthDriving === false || aurScore < 30;
    heroCue = startT
      ? (quietNow
          ? (en ? `Quiet & cloudy now · better after ${startT}` : `目前極光偏弱且多雲，預計 ${startT} 後轉佳`)
          : (en ? `Rest for now · skies improve after ${startT}` : `先休息，預計 ${startT} 後有望轉佳`))
      : stripEmDash(act.title || '');
  } else if (act.actionType === 'sleep') {
    const tonightScore = Number(localizedNights3?.[0]?.bestNightScore) || 0;
    if (tonightScore >= 35) {
      heroCue = en ? 'Quiet right now · better chance later tonight' : '目前極光偏弱，今晚稍後仍有機會';
    } else {
      const futureBest = (localizedNights3 || []).slice(1)
        .filter(n => n && (n.tone === 'good' || n.tone === 'warn') && (n.bestNightScore || 0) > tonightScore + 5)
        .sort((a, b) => (b.bestNightScore || 0) - (a.bestNightScore || 0))[0];
      const nextLbl = String(futureBest?.dayLabel || futureBest?.label || '').trim();
      heroCue = futureBest && nextLbl
        ? (en ? `Low chance tonight · ${nextLbl} looks better` : `今晚機率偏低，${nextLbl}機會較佳`)
        : (en ? 'Low chance right now · check back later' : '目前機率偏低，可先休息稍後再看');
    }
  }

  if (lowLatRedActive && act.actionType !== 'drive') {
    const { dirZh, dirEn } = resolveViewDir();
    heroCue = en
      ? `Avoid city lights · try 5–10s camera exposure low on the ${dirEn} horizon`
      : `避開市區光害，朝${dirZh}低空長曝 5–10 秒試拍暗紅極光`;
  }

  // Universal urban-glare safety net: never let a clear-sky strong-glare session slip through unwarned
  if (inStrongGlare && !sc.isTooBright && !sc.outOfZone && skyScore >= 55 && total >= 18) {
    if (!/光害|路燈|glare|city light|streetlamp|暗處|dark spot/i.test(`${heroCue} ${heroSub}`)) {
      heroCue = heroCue
        ? (en ? `${heroCue} · step away from city lights` : `${heroCue} · 避開市區光害`)
        : (en ? 'Step away from city lights' : '請避開市區光害');
    }
  }

  // Honest sub-line cues (single clean line when heroSub is empty):
  // (a) Sharp weather-model split -> warn before heading out
  // (b) Fair clear-sky faint aurora -> prevent the classic "thought it was a grey cloud" mistake
  if (!heroSub && !sc.isTooBright && !sc.outOfZone) {
    if (skyRange && skyRange.spread >= 35 && skyScore >= 30) {
      heroSub = en
        ? 'Weather models disagree widely · check a live sky cam or look up first'
        : '各家預報落差大，出發前先看實拍鏡頭或抬頭確認';
    } else if (total >= 18 && total < 40 && skyScore >= 45) {
      heroSub = en
        ? 'Often looks like a faint grey cloud to the eye · test with a 3s phone photo'
        : '微弱極光肉眼常像不會動的灰雲，先用手機拍 3 秒確認';
    }
  }

  return {
    aurSubHtml, heroCue, heroSub,
    headline, pillTone, showDualTrack,
    eyeText, eyeTone, camText, camTone
  };
}

/**
 * Pure Darkness Pillar sub-label formatter (#fDarkSub).
 * Handles evening twilight darkening vs morning dawn so partial twilight (e.g., 49% dark while sun is descending)
 * NEVER jumps confusingly to tomorrow morning's sunrise time ("09:15 天亮").
 */
export function formatDarkCountdownSub({
  darkWin = null, moon = {}, en = false, sunAltNow = null, sunAltNext30 = null, darkScore = null
} = {}) {
  if (darkWin?.state === 'midnight-sun') return en ? 'Midnight sun' : '極晝偏亮';
  if (darkWin?.state === 'twilight-wait' && darkWin.nextDarkHM) {
    return en ? `Dark ${escapeHtml(darkWin.nextDarkHM)}` : `${escapeHtml(darkWin.nextDarkHM)} 天黑`;
  }
  const moonBright = Boolean(moon?.up && ((moon.effMoonPct ?? 0) >= 40 || ((moon.pct ?? 0) >= 75 && (moon.altDeg ?? 0) >= 15)));
  const moonLbl = (moon?.pct ?? 0) >= 85
    ? (en ? 'Full moon' : '滿月')
    : (en ? 'Moonlit' : '有亮月');
  if (darkWin?.state === 'polar-night') {
    const polarTwilight = Number.isFinite(sunAltNow) && sunAltNow > -10;
    if (polarTwilight) {
      return moonBright
        ? (en ? `Polar twilight · ${moonLbl}` : `極夜微光 · ${moonLbl}`)
        : (en ? 'Polar twilight' : '極夜微光');
    }
    return moonBright
      ? (en ? `Polar night · ${moonLbl}` : `極夜 · ${moonLbl}`)
      : (en ? 'Polar night' : '極夜全暗');
  }
  // Partial twilight (darkScore < 85% and sun still above -10°): show darkening vs dawn honestly!
  const isPartialTwilight = Number.isFinite(sunAltNow) && sunAltNow > -10 && Number.isFinite(darkScore) && darkScore < 85;
  const isDarkening = isPartialTwilight && Number.isFinite(sunAltNext30) && sunAltNext30 < sunAltNow;
  if (isDarkening) {
    return moonBright
      ? (en ? `<span class="meta-item nowrap">Darkening</span><span class="meta-item nowrap">${moonLbl}</span>` : `<span class="meta-item nowrap">暮光轉暗中</span><span class="meta-item nowrap">${moonLbl}</span>`)
      : (en ? '<span class="meta-item nowrap">Darkening</span>' : '<span class="meta-item nowrap">暮光轉暗中</span>');
  }
  if (darkWin?.state === 'dark' && darkWin.darkEndHM) {
    if (moonBright) {
      return en
        ? `<span class="meta-item nowrap">${moonLbl}</span><span class="meta-item nowrap">Light ${escapeHtml(darkWin.darkEndHM)}</span>`
        : `<span class="meta-item nowrap">${moonLbl}</span><span class="meta-item nowrap">${escapeHtml(darkWin.darkEndHM)} 天亮</span>`;
    }
    return en ? `<span class="meta-item nowrap">Light ${escapeHtml(darkWin.darkEndHM)}</span>` : `<span class="meta-item nowrap">${escapeHtml(darkWin.darkEndHM)} 天亮</span>`;
  }
  return moonBright ? moonLbl : term(TERMS.darkFull, en);
}

/**
 * Format the honest astronomical-darkness & urban-glare advisory note (#tsLightNote).
 * Always visible in #trustSheet so users know Darkness = Sun + Moon only, and upgrades with
 * azimuthal light-dome & storm punch-through guidance when inside a known urban glare zone.
 * Never fabricates Bortle integers or claims unmapped coordinates are dark sky.
 */
export function formatLightPollutionNote({
  urbanGlare = null, pos = null, sc = null, en = false
} = {}) {
  const baseZh = '「夜空暗度」僅計太陽暮光與月光，未扣除當地路燈與市區光害；實際觀測建議避開直射路燈並面向開闊地平線。';
  const baseEn = 'Darkness reflects twilight & moonlight only; local streetlights and city glow are not deducted. Move away from direct lamps with an open horizon.';
  if (!urbanGlare || urbanGlare.level === 'unknown' || sc?.outOfZone === 'low-lat') {
    return { text: en ? baseEn : baseZh, isUrban: false };
  }

  const city = urbanGlare.cityName || '';
  const dir = urbanGlare.escapeDir || (en ? 'north' : '北方');
  const dirShort = urbanGlare.escapeDirShort || (dir === '南方' ? '南' : (dir === '北方' ? '北' : dir));
  const isManual = pos?.mode !== 'gps';
  if (urbanGlare.stormPierces) {
    const text = en
      ? `Darkness excludes city glare (near ${city}). Strong storms still pierce urban skyglow; step away from direct streetlights.`
      : `「夜空暗度」未扣市區光害（${padLatinInZh('接近', city, '光害區')}）；強磁暴仍可穿透，避開直射路燈即可。`;
    return { text, isUrban: true };
  }
  if (urbanGlare.domeImpact === 'blocking-horizon') {
    const text = en
      ? `Darkness excludes city glare: ${city}’s city glow lies directly toward the ${dir} auroral horizon here, washing out weak arcs. Move ${dir} of ${city} to put the glow behind you.`
      : `「夜空暗度」未扣除市區光害：此處朝${dir}極光方向${padLatinInZh('正對', city, '市區光害')}，低空微弱極光易被淹沒；建議${padLatinInZh('移至', city, `${dirShort}側`)}把光害留在身後。`;
    return { text, isUrban: true };
  }
  if (urbanGlare.domeImpact === 'behind') {
    const text = en
      ? `Darkness excludes local glare: ${city}’s glow sits behind you here, giving a clearer ${dir} horizon; stay away from nearby streetlamps.`
      : `「夜空暗度」未扣除當地光害：此處${padLatinInZh('位在', city, `${dirShort}側`)}、市區光害在身後，朝${dir}視野較佳，就近避開路燈即可。`;
    return { text, isUrban: false };
  }
  const text = isManual
    ? (en
        ? `Darkness excludes city glare: coordinates are near ${city} center. Weak-to-moderate aurora fades in city light; head toward the ${dir} edge away from city glow.`
        : `「夜空暗度」僅計太陽與月光，未扣除市區光害；目前座標${padLatinInZh('接近', city, '市中心')}，弱至中度極光易被光害吃掉，建議往${dirShort}側郊區避開市區光害。`)
    : (en
        ? `Darkness excludes city glare: you appear near ${city}’s urban glow, so naked-eye visibility will be lower than the regional score. Move ${dir} away from streetlights.`
        : `「夜空暗度」僅計太陽與月光，未扣除市區光害；目前${padLatinInZh('接近', city, '光害區')}，實際肉眼可見度會低於上方指數，建議往${dirShort}側避開路燈。`);
  return { text, isUrban: urbanGlare.level === 'strong' };
}

/**
 * Pure Car / Cabin Standby HUD ViewModel builder (Single Source of Truth for the
 * OLED black-background giant-type live aurora chasing monitor).
 * Strictly zero em-dashes in EN, zero banned ZH words, and graceful worldwide fallback
 * when outside regional FMI / USGS / AuroraWatch UK ground magnetometer boxes.
 */
export function buildStandbyHudViewModel({
  sc = null, bal = null, bz = null, speed = null, kp = null,
  fmiMag = null, goesSub = null, metarObs = null, metarFusion = null,
  tempStr = '', heroVm = null, sensitivity = 'standard',
  activeAlert = null, wakeLockFailed = false, noaaBlind = false, localCloudyOverride = false,
  sunAltNow = null, en = false
} = {}) {
  const sens = (sensitivity === 'sensitive' || sensitivity === 'strong') ? sensitivity : 'standard';
  const score = (sc?.total != null && Number.isFinite(Number(sc.total))) ? Math.round(Number(sc.total)) : null;
  const skyPct = (sc?.skyScore != null && Number.isFinite(Number(sc.skyScore))) ? Math.round(Number(sc.skyScore)) : null;
  const darkPct = (sc?.darkScore != null && Number.isFinite(Number(sc.darkScore))) ? Math.round(Number(sc.darkScore)) : null;
  const isBlind = Boolean(noaaBlind) && !sc?.isTooBright && !sc?.outOfZone;
  const isLocalCloudy = Boolean(localCloudyOverride) && !sc?.isTooBright && !sc?.outOfZone;
  const isTwilightBright = Boolean(sc?.isTooBright && Number.isFinite(sunAltNow) && sunAltNow < 0);

  // Tile 1: Index + concise dual-track summary
  const idxVal = isBlind ? '--' : (score !== null ? String(score) : '--');
  const idxTone = sc?.isTooBright ? 'blue'
    : ((isBlind || isLocalCloudy) ? 'amber'
      : (score === null ? 'muted'
        : (score >= 65 ? 'prime' : (score >= 40 ? 'good' : (score >= 18 ? 'amber' : 'muted')))));
  const idxSub = isBlind
    ? (en ? 'NOAA offline · sky only' : 'NOAA 離線 · 僅供雲量')
    : (heroVm?.headline
        || (sc?.isTooBright
          ? (isTwilightBright
              ? (en ? 'Twilight · too bright' : '暮光過亮')
              : (en ? 'Daylight · too bright' : '白晝過亮'))
          : (en ? 'Syncing…' : '同步中…')));

  // Tile 2: Clear Sky % + local obs / temperature / darkness
  const skyVal = isLocalCloudy ? (en ? 'Cloudy' : '現場陰天') : (skyPct !== null ? `${skyPct}%` : '--');
  const skyTone = isLocalCloudy ? 'amber' : (skyPct === null ? 'muted' : (skyPct >= 65 ? 'prime' : (skyPct >= 35 ? 'amber' : 'muted')));
  const skyParts = [];
  if (isLocalCloudy) {
    skyParts.push(en ? 'Your report · 30m' : '手動回報 · 30 分');
  } else {
    if (tempStr) skyParts.push(tempStr);
    if (metarObs && metarFusion?.applied) {
      skyParts.push(en ? 'Live obs' : '當地實測');
    } else if (sc?.isTooBright) {
      skyParts.push(en ? 'Too bright' : '天色過亮');
    } else if (darkPct !== null) {
      skyParts.push(en ? `Dark ${darkPct}%` : `暗度 ${darkPct}%`);
    }
  }
  const skySub = skyParts.join(' · ') || (en ? 'Cloud cover' : '分層雲量');

  // Tile 3: Solar Wind Bz + Speed + Earth-arrival ETA
  const liveBz = Number.isFinite(bal?.cleanLatestBz) ? bal.cleanLatestBz : (Number.isFinite(bz) ? bz : null);
  const spdInt = Number.isFinite(speed) && speed > 0 ? Math.round(speed) : null;
  const etaMin = Number.isFinite(bal?.etaMin) ? Math.round(bal.etaMin) : null;
  const bzVal = liveBz !== null ? `${liveBz > 0 ? '+' : ''}${liveBz.toFixed(1)} nT` : '--';
  const bzTone = liveBz === null ? 'muted'
    : (liveBz <= -5 ? 'prime' : (liveBz <= -2 ? 'amber' : 'muted'));
  const bzDir = liveBz === null ? ''
    : (liveBz <= -5 ? (en ? 'Strong south' : '強南向')
      : (liveBz <= -2 ? (en ? 'Southward' : '南向有利')
        : (en ? 'Northward' : '北向偏靜')));
  const bzMeta = [
    bzDir,
    spdInt !== null ? `${spdInt} km/s` : '',
    (etaMin !== null && liveBz !== null && liveBz <= -2) ? (en ? `~${etaMin}m` : `約 ${etaMin} 分`) : ''
  ].filter(Boolean);
  const bzSub = bzMeta.join(' · ') || (isBlind ? (en ? 'NOAA offline' : 'NOAA 離線') : (en ? 'L1 upstream wind' : 'L1 上游太陽風'));

  // Tile 4: Local Ground Magnetometer ΔB (FMI / USGS / AWUK) OR graceful Kp / GOES fallback
  let magLbl = en ? 'Local Mag ΔB' : '當地地磁 ΔB';
  let magVal = '--';
  let magTone = 'muted';
  let magSub = '';
  if (fmiMag && Number.isFinite(fmiMag.bayDropNt)) {
    const isUnsigned = Boolean(fmiMag.unsigned);
    const comp = isUnsigned ? '|ΔB|' : (fmiMag.source === 'USGS' ? 'ΔH' : 'ΔBx');
    const srcLbl = fmiMag.source === 'AWUK' ? 'UK' : (fmiMag.code || fmiMag.source || 'MAG');
    magLbl = en ? `Mag ${comp} (${srcLbl})` : `當地地磁 ${comp}`;
    magVal = isUnsigned
      ? `${Math.round(fmiMag.bayDropNt)} nT`
      : (fmiMag.bayDropNt >= 15 ? `-${Math.round(fmiMag.bayDropNt)} nT` : `±${Math.round(fmiMag.amp60Nt || 0)} nT`);
    magTone = fmiMag.active ? 'prime' : (fmiMag.level && fmiMag.level !== 'quiet' ? 'amber' : 'muted');
    const stName = fmiMag.stationName || srcLbl;
    const distPart = Number.isFinite(fmiMag.distKm) ? `${Math.round(fmiMag.distKm)} km` : '';
    const agePart = Number.isFinite(fmiMag.ageMin) ? (en ? `${fmiMag.ageMin}m ago` : `${fmiMag.ageMin} 分前`) : '';
    magSub = [stName, distPart, agePart].filter(Boolean).join(' · ');
  } else {
    magLbl = en ? 'Geomagnetic Kp' : '地磁活動 Kp';
    const hasKp = !isBlind && kp != null && Number.isFinite(Number(kp));
    magVal = hasKp ? `Kp ${Number(kp).toFixed(1)}` : '--';
    const kpNum = hasKp ? Number(kp) : 0;
    magTone = goesSub?.active || kpNum >= 5 ? 'prime' : (kpNum >= 3 ? 'amber' : 'muted');
    magSub = isBlind
      ? (en ? 'NOAA offline' : 'NOAA 離線')
      : (goesSub?.active
          ? (en ? `GOES substorm +${Math.round(goesSub.jumpNt || 0)} nT` : `GOES 副磁暴 +${Math.round(goesSub.jumpNt || 0)} nT`)
          : (en ? 'GOES magnetic field quiet' : 'GOES 衛星磁場平靜'));
  }

  // Status banner text + atomic parts (prevents orphan leading "·" when wrapping on 390px screens)
  const threshMap = {
    sensitive: en ? 'index ≥20 or surge' : '指數 ≥20 或爆發',
    standard:  en ? 'index ≥40 or surge' : '指數 ≥40 或爆發',
    strong:    en ? 'index ≥65 or strong burst' : '指數 ≥65 或強爆發'
  };
  const wakeTag = wakeLockFailed
    ? (en ? 'Keep screen awake' : '請保持螢幕常亮')
    : (en ? 'Screen awake' : '螢幕常亮中');
  const statusParts = activeAlert
    ? [activeAlert.time, activeAlert.msg].filter(Boolean)
    : (en
        ? ['Standby active', `chimes at ${threshMap[sens]}`, wakeTag]
        : ['待機監測中', `達${threshMap[sens]}響鈴`, wakeTag]);
  const statusLine = statusParts.join(' · ');

  return {
    triggered: Boolean(activeAlert),
    statusLine,
    statusParts,
    tiles: {
      index: { val: idxVal, sub: idxSub, tone: idxTone },
      sky:   { val: skyVal, sub: skySub, tone: skyTone },
      bz:    { val: bzVal,  sub: bzSub,  tone: bzTone },
      mag:   { lbl: magLbl, val: magVal, sub: magSub, tone: magTone }
    },
    eyeText: heroVm?.eyeText || '',
    camText: heroVm?.camText || '',
    showDualHint: Boolean(heroVm?.showDualTrack && heroVm?.eyeText && heroVm?.camText)
  };
}



