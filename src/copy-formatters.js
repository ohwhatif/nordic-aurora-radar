/**
 * Nordic Aurora Radar — Pure UI Copy Formatters (Single Source of Truth)
 *
 * Keeps all 24h peak-window and scrub-bar copy generation strictly pure and
 * DOM-free so `tests/copy-contract.mjs` can exhaustively verify every single
 * number-to-copy invariant across thousands of weather/latitude/lunar states.
 */

import { escapeHtml, padLatinInZh, computeViewingGeometry, computeGeomagneticLat, requiredKpForMagLat, tGrade } from './aurora-engine.js';
import { TERMS, term, resolveLang } from './glossary.js';
import { tx, tDirWord } from './locale-runtime.js';

function fmtNextHr(h) {
  const m = /^(\d{2}):(\d{2})/.exec(String(h?.time || ''));
  if (!m) return '';
  return `${String((Number(m[1]) + 1) % 24).padStart(2, '0')}:${m[2]}`;
}

/** Format the 24h wave card peak headline (#homeBest) */
export function formatWavePeakSummary({
  vis = [], bestInVis = null, outZoneKind = null, isOutOfZone = false,
  bestTimeLbl = '', bestIsNextNight = false, compassGood = true, darkState = null, noaaBlind = false, en = false, lang = null
} = {}) {
  const L = resolveLang(lang ?? en, 'zh');
  const hz = vis.length || 24;
  if (isOutOfZone) {
    return outZoneKind === 'need-storm'
      ? tx(L, 'fmt.waveNeedStorm', { hz },
          '目前活動偏弱，此緯度需要更強的地磁暴才會出現極光。',
          `Activity is too weak for this latitude · needs a stronger storm over the next ${hz}h.`)
      : tx(L, 'fmt.waveOutZone', null,
          '此地不在極光帶，點上方地名可切換全球極光熱點。',
          'Outside the auroral zone · tap the location above to explore aurora hotspots.');
  }
  if (!bestInVis) {
    if (darkState === 'midnight-sun') {
      return tx(L, 'fmt.waveMidnightSun', null, '極晝期間，全天過亮難以觀測。', 'Midnight sun · sky stays too bright all day.');
    }
    return tx(L, 'fmt.waveTooBright', { hz },
      `未來 ${hz} 小時天色偏亮，天黑後再查看。`,
      `Sky stays too bright for the next ${hz}h · check back after dark.`);
  }
  if (noaaBlind) {
    const clearBest = Math.round(bestInVis.clear ?? 0);
    return tx(L, 'fmt.waveNoaaBlind', { time: bestTimeLbl, clear: clearBest },
      `NOAA 離線 · <strong>${bestTimeLbl}</strong> 最晴（晴空約 ${clearBest}%）`,
      `NOAA offline · clearest sky ~<strong>${bestTimeLbl}</strong> (${clearBest}% clear)`);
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
  const dayPrefix = bestIsNextNight
    ? tx(L, 'fmt.dayTomorrowNight', null, '明晚', 'Tomorrow night')
    : tx(L, 'fmt.dayTonight', null, '今晚', 'Tonight');
  const bestTimeNoPrefix = String(bestTimeLbl || '').replace(/^(?:明晚|今晚|明晩|今夜|내일 밤|오늘 밤)\s*/u, '');
  if (bestInVis.score >= 40) {
    const win = findContiguous(h => h && !h.isDay && h.score >= 40);
    const startIdx = win ? win.s : bIdx;
    const tierTag = bestInVis.score >= 65 ? term(TERMS.tier.excellent, L) : term(TERMS.tier.goodShort, L);
    if (startIdx >= 4) {
      if (win && win.len >= 2 && win.range) {
        return tx(L, 'fmt.waveGoodTrendWin', { day: dayPrefix, range: win.range, tier: tierTag, peak: bestTimeLbl },
          `${dayPrefix} <strong>${win.range}</strong> 預估${tierTag}`,
          `Trend <strong>${win.range}</strong> · peaks ~<strong>${bestTimeLbl}</strong>`);
      }
      return tx(L, 'fmt.waveGoodTrendSingle', { day: dayPrefix, time: bestTimeNoPrefix, timeFull: bestTimeLbl },
        `${dayPrefix} <strong>${bestTimeNoPrefix}</strong> 預估有空檔`,
        `Possible window ~<strong>${bestTimeLbl}</strong>`);
    }
    if (bIdx >= 4) {
      if (win && win.len >= 2 && win.range) {
        return tx(L, 'fmt.waveGoodSoonWin', { day: dayPrefix, range: win.range, tier: tierTag, peak: bestTimeNoPrefix, peakFull: bestTimeLbl },
          `${dayPrefix} <strong>${win.range}</strong> ${tierTag} · <strong>${bestTimeNoPrefix}</strong> 最強`,
          `Best <strong>${win.range}</strong> · peaks ~<strong>${bestTimeLbl}</strong>`);
      }
      return tx(L, 'fmt.waveGoodSoonSingle', { day: dayPrefix, time: bestTimeNoPrefix, timeFull: bestTimeLbl },
        `${dayPrefix} <strong>${bestTimeNoPrefix}</strong> 有望出現空檔`,
        `Possible window ~<strong>${bestTimeLbl}</strong>`);
    }
    if (win && win.len >= 2 && win.range) {
      return tx(L, 'fmt.waveGoodNowWin', { day: dayPrefix, range: win.range, tier: tierTag, peak: bestTimeNoPrefix, peakFull: bestTimeLbl },
        `${dayPrefix} <strong>${win.range}</strong> ${tierTag} · <strong>${bestTimeNoPrefix}</strong> 最強`,
        `Best <strong>${win.range}</strong> · peaks <strong>${bestTimeLbl}</strong>`);
    }
    return tx(L, 'fmt.waveGoodBrief', { day: dayPrefix, time: bestTimeNoPrefix, timeFull: bestTimeLbl },
      `${dayPrefix} <strong>${bestTimeNoPrefix}</strong> 短暫空檔`,
      `Brief window ~<strong>${bestTimeLbl}</strong>`);
  }
  if (bestInVis.score >= 18) {
    const win = findContiguous(h => h && !h.isDay && h.score >= 18);
    const startIdx = win ? win.s : bIdx;
    if (bestInVis.clear >= 60) {
      if (win && win.len >= 2 && win.range) {
        return tx(L, 'fmt.waveClearFaintWin', { day: dayPrefix, range: win.range },
          `${dayPrefix} <strong>${win.range}</strong> 晴朗但極光偏弱`,
          `Clear <strong>${win.range}</strong> · faint aurora`);
      }
      return tx(L, 'fmt.waveClearFaintSingle', { day: dayPrefix, time: bestTimeNoPrefix, timeFull: bestTimeLbl },
        `${dayPrefix} <strong>${bestTimeNoPrefix}</strong> 晴朗但極光偏弱`,
        `Clear ~<strong>${bestTimeLbl}</strong> · faint aurora`);
    }
    const partialBreaks = (bestInVis.clear ?? 0) >= 45;
    if (startIdx >= 4) {
      if (win && win.len >= 2 && win.range) {
        return tx(L, 'fmt.waveFairTrendWin', { day: dayPrefix, range: win.range },
          `${dayPrefix} <strong>${win.range}</strong> 預估普通`,
          `Fair trend <strong>${win.range}</strong>`);
      }
      return partialBreaks
        ? tx(L, 'fmt.wavePartialTrend', { day: dayPrefix, time: bestTimeNoPrefix, timeFull: bestTimeLbl },
            `${dayPrefix} <strong>${bestTimeNoPrefix}</strong> 多雲間有空檔`,
            `Partial breaks ~<strong>${bestTimeLbl}</strong>`)
        : tx(L, 'fmt.waveThinnerTrend', { day: dayPrefix, time: bestTimeNoPrefix, timeFull: bestTimeLbl },
            `${dayPrefix} <strong>${bestTimeNoPrefix}</strong> 雲層稍薄`,
            `Thinner clouds ~<strong>${bestTimeLbl}</strong>`);
    }
    if (win && win.len >= 2 && win.range) {
      return tx(L, 'fmt.waveFairWin', { day: dayPrefix, range: win.range, peak: bestTimeNoPrefix, peakFull: bestTimeLbl },
        `${dayPrefix} <strong>${win.range}</strong> 普通 · <strong>${bestTimeNoPrefix}</strong> 最佳`,
        `Fair <strong>${win.range}</strong> · peaks <strong>${bestTimeLbl}</strong>`);
    }
    return partialBreaks
      ? tx(L, 'fmt.wavePartialNow', { timeFull: bestTimeLbl },
          `<strong>${bestTimeLbl}</strong> 多雲間有空檔`,
          `Partial breaks ~<strong>${bestTimeLbl}</strong>`)
      : tx(L, 'fmt.waveBriefBreak', { timeFull: bestTimeLbl },
          `<strong>${bestTimeLbl}</strong> 雲層稍薄`,
          `Brief break ~<strong>${bestTimeLbl}</strong>`);
  }
  if (bestInVis.clear >= 55) {
    return tx(L, 'fmt.waveClearQuiet', { timeFull: bestTimeLbl },
      `<strong>${bestTimeLbl}</strong> 最晴，極光偏弱`,
      `Clearest ~<strong>${bestTimeLbl}</strong>, quiet aurora`);
  }
  if (compassGood === false) {
    return tx(L, 'fmt.waveCloudyRest', { hz },
      `未來 ${hz} 小時多雲偏厚，暫無明顯晴空`,
      `Mostly cloudy next ${hz}h · no clear window`);
  }
  return tx(L, 'fmt.waveCloudyCheck', { hz },
    `未來 ${hz} 小時偏多雲，可看「找晴空」`,
    `Mostly cloudy next ${hz}h`);
}

/** Format a single 24h scrub-bar readout (#hourDetail) */
export function formatHourScrubDetail({
  h, idx = 0, tStr = '', lastScore = null,
  fmtTempFn = (t) => `${Math.round(t)}°C`,
  tierWord = '', scCol = 'var(--text)', noaaBlind = false, localCloudyActive = false, en = false, lang = null
} = {}) {
  const L = resolveLang(lang ?? en, 'zh');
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
        ? term(TERMS.darkFull, L)
        : `${term(TERMS.darkShort, L)} ${darkPct}%`);
  const moonPart = (!h?.isDay && brightMoonUp)
    ? (lowHorizonMoon
        ? tx(L, 'fmt.lowMoonPct', { pct: Math.round(h.moonPct) }, `低月 ${Math.round(h.moonPct)}%`, `Low moon ${Math.round(h.moonPct)}%`)
        : tx(L, 'fmt.moonPct', { pct: Math.round(h.moonPct) }, `月 ${Math.round(h.moonPct)}%`, `Moon ${Math.round(h.moonPct)}%`))
    : '';
  const darkTxt = [darkPart, moonPart].filter(Boolean).join(' · ');

  const kpVal = Number.isFinite(h?.kpFc) ? h.kpFc : null;
  const baseKpBadge = kpVal === null
    ? 'Kp --'
    : (isTrend
        ? tx(L, 'fmt.approxKp', { kp: kpVal.toFixed(1) }, `約 Kp ${kpVal.toFixed(1)}`, `~Kp ${kpVal.toFixed(1)}`)
        : `Kp ${kpVal.toFixed(1)}`);
  const hNeededKp = Number.isFinite(h?.neededKp) ? h.neededKp : lastScore?.neededKp;
  const hMagLat = Number.isFinite(h?.magLat) ? h.magLat : lastScore?.magLat;

  let kpBadge = baseKpBadge;
  if (noaaBlind && !h?.outOfZone) {
    kpBadge = tx(L, 'fmt.noaaOfflineCloudsOnly', null, 'NOAA 離線 · 僅供雲量參考', 'NOAA offline · clouds only');
  } else if (h?.outOfZone === 'low-lat') {
    kpBadge = tx(L, 'fmt.magTooLow', { mag: hMagLat ?? '--' }, `地磁 ${hMagLat ?? '--'}°（緯度過低）`, `Mag ${hMagLat ?? '--'}° (too low)`);
  } else if (h?.outOfZone === 'need-storm') {
    kpBadge = tx(L, 'fmt.needKpHere', { base: baseKpBadge, kp: hNeededKp ?? '--' },
      `${baseKpBadge}（此地需 ≥ ${hNeededKp ?? '--'}）`,
      `${baseKpBadge} (need ${hNeededKp ?? '--'}+ here)`);
  } else if (!h?.isDay && (h?.clear ?? 0) >= 50 && (h?.score ?? 0) < 40 && Number.isFinite(h?.auroraScore) && h.auroraScore < 50) {
    if (Number.isFinite(hNeededKp) && hNeededKp >= 2.0) {
      const strongKp = Math.min(9, Math.ceil(hNeededKp + 1.2));
      kpBadge = (kpVal !== null && kpVal >= hNeededKp - 0.3)
        ? tx(L, 'fmt.lowHorizonNeedStrong', { base: baseKpBadge, kp: strongKp },
            `${baseKpBadge}（此地低空微弱，需 ${strongKp}+）`,
            `${baseKpBadge} (low horizon, need ${strongKp}+)`)
        : tx(L, 'fmt.faintNeedKp', { base: baseKpBadge, kp: hNeededKp },
            `${baseKpBadge}（此地偏弱，需 ≥ ${hNeededKp}）`,
            `${baseKpBadge} (faint here, need ${hNeededKp}+)`);
    } else {
      kpBadge = tx(L, 'fmt.quietAuroraBadge', { base: baseKpBadge },
        `${baseKpBadge}（極光偏弱）`,
        `${baseKpBadge} (quiet aurora)`);
    }
  }

  const scoreNum = h?.score ?? 0;
  const scoreReadout = (noaaBlind && !isGated)
    ? tx(L, 'fmt.scoreNoaaOffline', null, '-- · NOAA 離線', '-- · NOAA offline')
    : ((!isTrend || isGated)
        ? `${scoreNum}/99 ${tierWord}`
        : tx(L, 'fmt.approxScore', { score: scoreNum, tier: tierWord }, `約 ${scoreNum}/99 ${tierWord}`, `~${scoreNum}/99 ${tierWord}`));
  const scoreReadoutHtml = (noaaBlind && !isGated)
    ? scoreReadout
    : ((!isTrend || isGated)
        ? `${scoreNum}<span class="sb-max">/99</span> ${tierWord}`
        : tx(L, 'fmt.approxScoreHtml', { score: scoreNum, tier: tierWord },
            `約 ${scoreNum}<span class="sb-max">/99</span> ${tierWord}`,
            `~${scoreNum}<span class="sb-max">/99</span> ${tierWord}`));
  const clearSpread = (Number.isFinite(h?.clearLow) && Number.isFinite(h?.clearHigh))
    ? (h.clearHigh - h.clearLow)
    : 0;
  const scoreSpread = (Number.isFinite(h?.scoreLow) && Number.isFinite(h?.scoreHigh))
    ? (h.scoreHigh - h.scoreLow)
    : 0;
  const highSkyUncert = isTrend && !isGated && (clearSpread >= 40 || scoreSpread >= 35);
  const manualTagHtml = (localCloudyActive && idx === 0 && !isGated)
    ? ` <span class="sb-tag sb-tag-warn">${tx(L, 'fmt.yourReport', null, '手動回報', 'Your report')}</span>`
    : '';
  const trendTagHtml = manualTagHtml || ((isTrend && !isGated && !noaaBlind)
    ? (highSkyUncert
        ? ` <span class="sb-tag sb-tag-warn">${term(TERMS.skyUncertain, L)}</span>`
        : ` <span class="sb-tag">${term(TERMS.trendRef, L)}</span>`)
    : '');
  const clearPart = (isTrend && !h?.isDay)
    ? tx(L, 'fmt.approxClearPct', { pct: h?.clear ?? 0 }, `晴空約 ${h?.clear ?? 0}%`, `~${h?.clear ?? 0}% clear`)
    : tx(L, 'fmt.clearPct', { pct: h?.clear ?? 0 }, `晴空 ${h?.clear ?? 0}%`, `${h?.clear ?? 0}% clear`);
  const tempPart = hasTemp
    ? ((tInt - wcInt >= 3)
        ? tx(L, 'fmt.feelsTemp', { temp: fmtTempFn(wcInt) }, `體感 ${fmtTempFn(wcInt)}`, `Feels ${fmtTempFn(wcInt)}`)
        : fmtTempFn(tInt))
    : '';
  const windKmh = Math.round(windMs * 3.6);
  const windPart = windMs >= 10 ? tx(L, 'fmt.windMs', { wind: windMs, kmh: windKmh }, `風速 ${windMs} m/s`, `Wind ${windKmh} km/h`) : '';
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
export function formatOutlookRowStats({ n, idx = 0, en = false, lang = null } = {}) {
  const L = resolveLang(lang ?? en, 'zh');
  const isMismatch = Boolean(n?.peakCloudMismatch && Number.isFinite(n?.kpPeakClear));
  const hasPeakWindow = Boolean(n?.bestWindow && (n?.bestNightScore ?? 0) >= 18);
  const usePeakHour = Boolean((hasPeakWindow || idx === 0) && Number.isFinite(n?.peakClear));
  const displayClear = isMismatch
    ? n.kpPeakClear
    : (usePeakHour ? n.peakClear : n?.bestClear);
  const clearTxt = isMismatch
    ? tx(L, 'fmt.clearAtPeak', { pct: n.kpPeakClear }, `極光強時晴空 ${n.kpPeakClear}%`, `${n.kpPeakClear}% clear at peak`)
    : (displayClear !== null && displayClear !== undefined
        ? tx(L, 'fmt.outlookClearSky', { label: term(TERMS.clearSky, L), pct: displayClear }, `${term(TERMS.clearSky, false)} ${displayClear}%`, `${displayClear}% clear`)
        : term(TERMS.status.noDarkSky, L));

  const maxKp = Number(n?.maxKp || 0);
  const peakKp = Number.isFinite(n?.peakKp) ? Number(n.peakKp) : null;
  const gSplit = Boolean(idx === 0 && (n?.gScale || 0) >= 1 && peakKp !== null && peakKp < 5.0 && maxKp >= 5.0);
  const kpSplit = Boolean(((hasPeakWindow || idx === 0) && peakKp !== null && (maxKp - peakKp) >= 0.8) || gSplit);
  const fmtDayKp = (v) => (v >= 4.5 && v < 5.0) ? v.toFixed(1) : String(Math.round(v));
  let kpTxt;
  if (n?.kpAvailable === false) {
    kpTxt = tx(L, 'fmt.kpPending', null, 'Kp 待發布', 'Kp pending');
  } else if (idx > 0) {
    kpTxt = kpSplit
      ? tx(L, 'fmt.approxKpSplit', { peak: fmtDayKp(peakKp), max: fmtDayKp(maxKp) },
          `約 Kp ${fmtDayKp(peakKp)}（高至 ${fmtDayKp(maxKp)}）`,
          `~Kp ${fmtDayKp(peakKp)} (max ${fmtDayKp(maxKp)})`)
      : tx(L, 'fmt.approxKp', { kp: fmtDayKp(maxKp) }, `約 Kp ${fmtDayKp(maxKp)}`, `~Kp ${fmtDayKp(maxKp)}`);
  } else {
    kpTxt = kpSplit
      ? tx(L, 'fmt.exactKpSplit', { peak: peakKp.toFixed(1), max: maxKp.toFixed(1) },
          `Kp ${peakKp.toFixed(1)}（高至 ${maxKp.toFixed(1)}）`,
          `Kp ${peakKp.toFixed(1)} (max ${maxKp.toFixed(1)})`)
      : `Kp ${maxKp.toFixed(1)}`;
  }
  const winTxt = n?.bestWindow ? `${term(TERMS.peak, L)} ${n.bestWindow}` : '';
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

function gScaleName(lvl, L) {
  if (lvl === 1) return tx(L, 'fmt.gScale1', null, '輕度', 'Minor');
  if (lvl === 2) return tx(L, 'fmt.gScale2', null, '中度', 'Moderate');
  if (lvl === 3) return tx(L, 'fmt.gScale3', null, '強烈', 'Strong');
  if (lvl === 4) return tx(L, 'fmt.gScale4', null, '嚴重', 'Severe');
  if (lvl === 5) return tx(L, 'fmt.gScale5', null, '極端', 'Extreme');
  return L === 'en' ? 'Geomagnetic' : '';
}

/**
 * Format actionable NOAA G1–G5 / CME storm details for #tsStormNote inside #trustSheet.
 * Uses stable nightside geomagnetic latitude baseline so daytime watches NEVER flip-flop
 * against tonight's 24h chart due to dayside MLT contraction.
 */
export function formatStormAlertDetail({
  scales = null, noaaAlert = null, sc = null, lat = 69.97, lon = null, en = false, lang = null, fmtDateFn = null,
  liveKp = null, effKp = null, bal = null, fmiMag = null, goesSub = null
} = {}) {
  const L = resolveLang(lang ?? en, 'zh');
  const ev = resolveStormEvent({ scales, noaaAlert, liveKp, effKp, bal, fmiMag, goesSub });
  if (!ev) return null;

  const { useAlert, isShock, level: lvl, isWarn, shockPendingKp } = ev;
  const gName = gScaleName(lvl, L);

  const stormKp = Math.min(9, 4 + Math.max(1, lvl));
  const baseMag = (Number.isFinite(lat) && Number.isFinite(lon))
    ? Math.abs(computeGeomagneticLat(lat, lon))
    : (Number.isFinite(sc?.magLat) ? Math.abs(sc.magLat) : null);
  const isPolarCap = baseMag !== null && baseMag >= 74;
  const lookSouth = (lat < 0) !== isPolarCap;
  const dirWord = tDirWord(lookSouth, L, L === 'en' ? 'adj' : 'long');
  const nightNeedKp = baseMag !== null ? requiredKpForMagLat(baseMag + 1.0) : null;
  const needKp = nightNeedKp !== null ? nightNeedKp : (Number.isFinite(sc?.neededKp) ? sc.neededKp : null);
  let localNote;
  if (sc?.outOfZone === 'low-lat') {
    const ml = Number.isFinite(sc?.magLat) ? sc.magLat : '--';
    localNote = tx(L, 'fmt.stormLocalLowLat', { ml, lvl },
      `此地磁緯度偏低（地磁 ${ml}°），即使達 G${lvl} 地磁暴通常也看不到。`,
      `Magnetic latitude (${ml}°) is too low; even a G${lvl} storm rarely reaches here.`);
  } else if (needKp !== null && needKp <= 1) {
    localNote = tx(L, 'fmt.stormLocalOval', { dir: dirWord },
      `此地就在極光帶下方，天黑晴朗時極光常可直接出現在頭頂與${dirWord}天空。`,
      `You are right under the auroral oval here; under clear dark skies, aurora can reach overhead and across the ${dirWord} sky.`);
  } else if (needKp !== null) {
    if (stormKp >= needKp + 1.5) {
      localNote = tx(L, 'fmt.stormLocalStrong', { needKp, dir: dirWord },
        `此地通常需 Kp ${needKp} 以上，這波強度足夠，天黑晴朗時極光可達頭頂至${dirWord}天空。`,
        `Typically needs Kp ${needKp}+ here; this storm is strong enough to bring aurora overhead and across the ${dirWord} sky under clear dark skies.`);
    } else if (stormKp >= needKp) {
      localNote = tx(L, 'fmt.stormLocalReach', { needKp, dir: dirWord },
        `此地通常需 Kp ${needKp} 左右，這波剛好達標，天黑晴朗時可望向${dirWord}低空或用手機夜拍。`,
        `Typically needs ~Kp ${needKp} here, so this storm can reach you; look low toward the ${dirWord} horizon or try night mode under clear dark skies.`);
    } else {
      localNote = tx(L, 'fmt.stormLocalWeak', { needKp, lvl, stormKp },
        `此地通常需 Kp ${needKp} 以上，G${lvl}（Kp ${stormKp}）對當地來說仍偏弱。`,
        `Typically needs Kp ${needKp}+ here, so G${lvl} (Kp ${stormKp}) is usually still too weak.`);
    }
  } else {
    localNote = tx(L, 'fmt.stormLocalFallback', { dir: dirWord },
      `天黑晴朗時，極光可能明顯增強並向${dirWord}擴展。`,
      `Under clear dark skies, aurora can brighten toward the ${dirWord} horizon.`);
  }

  const cloudBlockedNow = Boolean(sc && !sc.isTooBright && !sc.outOfZone && Number.isFinite(sc.skyScore) && sc.skyScore < 40);
  const cloudNote = cloudBlockedNow
    ? tx(L, 'fmt.stormCloudBlocked', null,
        '目前當地雲層較厚，所以即時指數偏低，須待雲縫開啟。',
        ' Local clouds are thick right now, keeping the live index low until skies break.')
    : '';

  let title;
  let body;
  const isActiveNow = !isWarn;
  if (useAlert) {
    if (isShock) {
      title = isWarn
        ? tx(L, 'fmt.stormShockWarnTitle', null, 'NOAA 太陽風暴（CME）即將抵達', 'NOAA Solar Storm (CME) Warning')
        : (shockPendingKp
            ? tx(L, 'fmt.stormShockPendingTitle', null, 'NOAA 偵測到太陽風衝擊（目前 Kp 仍低）', 'NOAA Solar Wind Shock Detected (Kp Still Low)')
            : tx(L, 'fmt.stormShockArrivedTitle', null, 'NOAA 太陽風暴衝擊已抵達', 'NOAA Solar Storm Shock Arrived'));
      body = shockPendingKp
        ? tx(L, 'fmt.stormShockPendingBody', { localNote, cloudNote },
            `已測得太陽風衝擊，但目前地磁反應仍偏弱（通常滯後 15–45 分鐘，若後續太陽風條件未配合則不一定爆發）。${localNote}${cloudNote}`,
            `A solar wind shock was detected, though geomagnetic activity is still low (response often lags 15 to 45 min, and bursts only build if incoming wind turns favorable). ${localNote}${cloudNote}`)
        : tx(L, 'fmt.stormShockBody', { localNote, cloudNote },
            `太陽風暴衝擊可能在 30–60 分鐘內引發爆發。${localNote}${cloudNote}`,
            `A solar storm shock can trigger sudden bursts within 30–60 min. ${localNote}${cloudNote}`);
    } else {
      title = isWarn
        ? tx(L, 'fmt.stormWatchTitle', { lvl, gName }, `NOAA G${lvl} ${gName}地磁暴預警`, `NOAA G${lvl} (${gName}) Storm Watch`)
        : tx(L, 'fmt.stormActiveTitle', { lvl, gName }, `NOAA G${lvl} ${gName}地磁暴進行中`, `NOAA G${lvl} (${gName}) Storm Active`);
      body = isWarn
        ? tx(L, 'fmt.stormWatchAlertBody', { stormKp, localNote, cloudNote },
            `這是提前預警（還沒抵達），預估強度約 Kp ${stormKp}。${localNote}${cloudNote}`,
            `Advance watch (not yet active), up to Kp ${stormKp}. ${localNote}${cloudNote}`)
        : tx(L, 'fmt.stormActiveAlertBody', { stormKp, localNote, cloudNote },
            `目前進行中，強度約達 Kp ${stormKp}。${localNote}${cloudNote}`,
            `Active now, up to Kp ${stormKp}. ${localNote}${cloudNote}`);
    }
  } else {
    const isNow = isActiveNow;
    const dStr = typeof fmtDateFn === 'function' ? (fmtDateFn(ev.peakDate, lang != null ? L : en) || '') : '';
    title = isNow
      ? tx(L, 'fmt.stormActiveTitle', { lvl, gName }, `NOAA G${lvl} ${gName}地磁暴進行中`, `NOAA G${lvl} (${gName}) Storm Active`)
      : (dStr
          ? tx(L, 'fmt.stormWatchDateTitle', { lvl, gName, date: dStr }, `NOAA ${dStr} G${lvl} ${gName}地磁暴預警`, `NOAA G${lvl} (${gName}) Storm Watch · ${dStr}`)
          : tx(L, 'fmt.stormWatchTitle', { lvl, gName }, `NOAA G${lvl} ${gName}地磁暴預警`, `NOAA G${lvl} (${gName}) Storm Watch`));
    body = isNow
      ? tx(L, 'fmt.stormActiveScaleBody', { lvl, stormKp, localNote, cloudNote },
          `目前進行中，最高可達 G${lvl}（Kp ${stormKp}）。${localNote}${cloudNote}可搭配 24 小時預報看晴空時段。`,
          `Active now up to G${lvl} (Kp ${stormKp}). ${localNote}${cloudNote} Check the 24h chart for clear dark hours.`)
      : tx(L, 'fmt.stormWatchScaleBody', { lvl, stormKp, localNote, cloudNote },
          `這是提前預警（還沒抵達），預估最高達 G${lvl}（Kp ${stormKp}）。${localNote}${cloudNote}可搭配未來三晚與逐時預報看晴空時段。`,
          `Advance watch (not yet active), forecast up to G${lvl} (Kp ${stormKp}). ${localNote}${cloudNote} Check the 3-night and hourly forecast for clear dark hours.`);
  }

  return {
    title,
    body,
    level: lvl,
    stormKp,
    isActiveNow,
    shockPendingKp,
    linkUrl: 'https://www.spaceweather.gov/products/alerts-watches-and-warnings',
    linkLabel: tx(L, 'fmt.stormLinkLabel', null, 'NOAA 警報原文 ↗', 'NOAA Storm Alerts ↗')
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
  sunAltNow = null, en = false, lang = null
} = {}) {
  const L = resolveLang(lang ?? en, 'zh');
  const kpShort = kp !== null && Number.isFinite(Number(kp)) ? Number(kp).toFixed(1) : '--';
  const baseMag = (Number.isFinite(pos?.lat) && Number.isFinite(pos?.lon))
    ? Math.abs(computeGeomagneticLat(pos.lat, pos.lon))
    : (Number.isFinite(sc.magLat) ? Math.abs(sc.magLat) : null);
  const nightNeedKp = baseMag !== null ? requiredKpForMagLat(baseMag + 1.0) : null;
  const displayNeedKp = (sc.isTooBright && nightNeedKp !== null) ? nightNeedKp : sc.neededKp;
  const showNeedKp = sc.outOfZone === 'need-storm' || (Number.isFinite(displayNeedKp) && displayNeedKp >= 2.5 && (sc.auroraScore ?? 0) < 55);
  const aurSubHtml = sc.outOfZone === 'low-lat'
    ? `<span class="nowrap">${tx(L, 'fmt.magLatShort', { mag: sc.magLat }, `地磁 ${sc.magLat}°`, `Mag lat ${sc.magLat}°`)}</span>`
    : (noaaBlind
        ? `<span class="nowrap">${tx(L, 'fmt.noaaOfflineShort', null, 'NOAA 離線', 'NOAA offline')}</span>`
        : (showNeedKp
            ? `<span class="nowrap">${tx(L, 'fmt.kpNeedShort', { kp: kpShort, need: displayNeedKp }, `Kp ${kpShort} · 需 ${displayNeedKp}`, `Kp ${kpShort} · need ${displayNeedKp}`)}</span>`
            : `<span class="nowrap">Kp ${kpShort}${(sc.auroraScore ?? 0) >= 55 ? tx(L, 'fmt.kpActiveSuffix', null, ' · 活躍', ' · Active') : ''}</span>`));

  const resolveViewDir = () => {
    const geom = computeViewingGeometry({
      lat: pos.lat, lon: pos.lon,
      kp: Math.max(kp ?? 0, sc.effKp ?? 0), mlt: mltNow, lang: L
    });
    const lookSouth = (pos.lat < 0) !== (geom.mode === 'overhead-eq');
    const isOverhead = (geom.mode === 'overhead' || geom.mode === 'overhead-eq')
      && !(Math.abs(sc.magLat ?? 65) < 60 && (sc.effKp ?? kp ?? 0) < 5.5);
    return {
      geom,
      lookSouth,
      isOverhead,
      dirWord: tDirWord(lookSouth, L, 'long'),
      dirAdj: tDirWord(lookSouth, L, L === 'en' ? 'adj' : 'long')
    };
  };

  const total = Number(sc.total) || 0;
  const skyScore = Number(sc.skyScore) || 0;
  const aurScore = Number(sc.auroraScore) || 0;

  if (localCloudyOverride && !sc.isTooBright && sc.outOfZone !== 'low-lat') {
    const hasEscape = Boolean(escapeSummary?.label && Number.isFinite(escapeSummary?.clear3h));
    const escTxt = hasEscape
      ? tx(L, 'fmt.localCloudyEscape', { label: escapeSummary.label, pct: escapeSummary.clear3h },
          `周邊較晴方向：${escapeSummary.label}（晴空約 ${escapeSummary.clear3h}%）`,
          `Clearer nearby: ${escapeSummary.label} (~${escapeSummary.clear3h}% clear)`)
      : tx(L, 'fmt.localCloudyNoEscape', null,
          '周邊同樣雲厚，建議先看實拍鏡頭或稍後再確認',
          'Nearby areas are also cloudy · check live sky cams or wait');
    return {
      aurSubHtml,
      headline: tx(L, 'fmt.hlLocalCloudy', null, '現場已標記為陰天', 'Marked Cloudy Here'),
      pillTone: 'amber',
      showDualTrack: true,
      eyeText: tx(L, 'fmt.eyeLocalCloudy', null, '頭頂雲層遮擋', 'Blocked by local clouds'),
      eyeTone: 'muted',
      camText: hasEscape
        ? tx(L, 'fmt.camLocalCloudyEscape', null, '改往周邊晴空或看實拍', 'Try clearer skies nearby')
        : tx(L, 'fmt.camLocalCloudyWait', null, '看實拍鏡頭等雲縫', 'Check sky cams for breaks'),
      camTone: 'amber',
      heroCue: escTxt,
      heroSub: tx(L, 'fmt.subLocalCloudy', null,
        '已暫以現場陰天計算，30 分鐘後自動恢復（或點下方恢復預報）',
        'Local report active for 30 min · tap Reset below to restore forecast')
    };
  }

  if (noaaBlind && !sc.isTooBright && sc.outOfZone !== 'low-lat') {
    const skyClearNow = skyScore >= 55;
    return {
      aurSubHtml,
      headline: tx(L, 'fmt.hlNoaaOffline', null, 'NOAA 資料暫時離線', 'NOAA Feed Offline'),
      pillTone: 'amber',
      showDualTrack: true,
      eyeText: tx(L, 'fmt.eyeNoaaOffline', null, '暫缺即時地磁資料', 'Space weather unavailable'),
      eyeTone: 'amber',
      camText: skyClearNow
        ? tx(L, 'fmt.camNoaaOfflineClear', null, '晴空良好，可試拍確認', 'Clear sky · try a test shot')
        : tx(L, 'fmt.camNoaaOfflineCloudy', null, '先看雲量破口與實拍', 'Check cloud breaks & sky cams'),
      camTone: skyClearNow ? 'good' : 'muted',
      heroCue: skyClearNow
        ? tx(L, 'fmt.cueNoaaOfflineClear', { pct: skyScore },
            `目前晴空 ${skyScore}%，請直接抬頭觀察或看實拍鏡頭`,
            `Sky is ${skyScore}% clear · step outside or check live sky cams`)
        : tx(L, 'fmt.cueNoaaOfflineCloudy', null,
            '暫無法取得地磁資料，可先查看雲量並稍後重試',
            'Space weather unavailable · check clear-sky radar & retry shortly'),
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
    headline = tx(L, 'fmt.hlOutZone', null, '不在極光帶', 'Outside Auroral Zone');
    pillTone = 'muted';
    showDualTrack = false;
  } else if (sc.outOfZone === 'need-storm') {
    headline = tx(L, 'fmt.hlNeedStorm', null, '需更強地磁活動', 'Stronger Storm Needed');
    pillTone = 'muted';
    showDualTrack = false;
  } else if (sc.isTooBright) {
    const isTwilightBright = Number.isFinite(sunAltNow) && sunAltNow < 0;
    headline = isTwilightBright
      ? tx(L, 'fmt.hlTwilightBright', null, '暮光過亮', 'Twilight · Too Bright')
      : tx(L, 'fmt.hlDaylightBright', null, '白晝過亮', 'Daylight · Too Bright');
    pillTone = 'blue';
    eyeText = tx(L, 'fmt.eyeTooBright', null, '天色過亮無法辨識', 'Too bright to see');
    eyeTone = 'blue';
    if (darkWin?.state === 'twilight-wait' && darkWin.nextDarkHM) {
      camText = tx(L, 'fmt.camAfterDarkAt', { time: darkWin.nextDarkHM },
        `待 ${darkWin.nextDarkHM} 入夜後觀測`,
        `Check after dark (${darkWin.nextDarkHM})`);
    } else if (darkWin?.state === 'midnight-sun') {
      camText = tx(L, 'fmt.camMidnightSun', null, '極晝期間難以觀測', 'Midnight sun · too bright');
    } else {
      camText = tx(L, 'fmt.camAfterDark', null, '待入夜後觀測', 'Check after dark');
    }
    camTone = 'blue';
  } else if (total >= 65) {
    headline = tx(L, 'fmt.hlStrong', null, '強極光高機率可見', 'Strong Aurora Likely');
    pillTone = 'prime';
    eyeText = tx(L, 'fmt.eyeStrong', null, '高機率見清晰舞動', 'Bright movement likely');
    eyeTone = 'prime';
    camText = tx(L, 'fmt.camStrong', null, '短曝 1–2 秒即清晰', 'Crisp in 1–2s exposure');
    camTone = 'prime';
  } else if (total >= 40) {
    headline = tx(L, 'fmt.hlGood', null, '肉眼有機會見極光', 'Likely Visible to Eye');
    pillTone = 'good';
    eyeText = tx(L, 'fmt.eyeGood', null, '可見淡綠到明顯綠光', 'Soft to clear green glow');
    eyeTone = 'good';
    camText = tx(L, 'fmt.camGood', null, '長曝色彩層次清晰', 'Clear color & structure');
    camTone = 'prime';
  } else if (total >= 18) {
    pillTone = 'amber';
    if (skyScore < 45 && aurScore >= 45) {
      headline = tx(L, 'fmt.hlCloudGaps', null, '雲縫間有機會可見', 'Possible in Cloud Gaps');
      eyeText = tx(L, 'fmt.eyeCloudGaps', null, '視雲縫開合而定', 'Depends on sky breaks');
      eyeTone = 'amber';
      camText = tx(L, 'fmt.camCloudGaps', null, '雲隙長曝有機會拍到', 'May catch green in gaps');
      camTone = 'good';
    } else {
      headline = tx(L, 'fmt.hlFaintGlow', null, '有機會拍到微光', 'Faint Glow Possible');
      eyeText = tx(L, 'fmt.eyeFaintGlow', null, '偏淡，多似灰白霧', 'Faint, often gray-white');
      eyeTone = 'amber';
      camText = tx(L, 'fmt.camFaintGlow', null, '長曝有機會顯綠', 'Night mode may catch green');
      camTone = 'good';
    }
  } else {
    pillTone = 'muted';
    const isTwilightDim = !sc.isTooBright && Number.isFinite(sc.twilightFactor) && sc.twilightFactor < 0.75 && aurScore >= 40 && skyScore >= 35;
    if (isTwilightDim) {
      pillTone = 'amber';
      headline = tx(L, 'fmt.hlTwilightDim', null, '暮光漸暗 · 天黑後更佳', 'Twilight Fading · Wait for Dark');
      eyeText = tx(L, 'fmt.eyeTwilightDim', null, '暮光尚強，不易辨識', 'Sky still too bright');
      eyeTone = 'amber';
      camText = tx(L, 'fmt.camTwilightDim', null, '待天色更暗後較佳', 'Better as sky darkens');
      camTone = 'amber';
    } else if (skyScore < 40 && aurScore >= 40) {
      headline = tx(L, 'fmt.hlCloudBlocked', null, '雲層遮蔽 · 高空活躍', 'Cloud-Blocked · Active');
      eyeText = tx(L, 'fmt.eyeCloudBlocked', null, '厚雲遮擋視線', 'Blocked by thick cloud');
      eyeTone = 'muted';
      camText = tx(L, 'fmt.camCloudBlocked', null, '需等雲洞開啟', 'Needs a clear gap');
      camTone = 'amber';
    } else if (skyScore < 45) {
      headline = tx(L, 'fmt.hlCloudyQuiet', null, '多雲、極光偏弱', 'Cloudy · Quiet Activity');
      eyeText = tx(L, 'fmt.eyeCloudyQuiet', null, '雲層太厚，看不到', 'Blocked by thick cloud');
      eyeTone = 'muted';
      camText = tx(L, 'fmt.camCloudyQuiet', null, '厚雲遮擋，暫拍不到', 'Blocked by cloud');
      camTone = 'muted';
    } else {
      const vd = resolveViewDir();
      const isLowLatRedCam = skyScore >= 55 && vd.geom?.mode === 'low'
        && Number.isFinite(vd.geom.elevUpperDeg) && vd.geom.elevUpperDeg >= 8
        && Number.isFinite(vd.geom.elevGreenDeg) && vd.geom.elevGreenDeg < 4
        && Math.max(kp ?? 0, sc.effKp ?? 0) >= 6.8;
      if (isLowLatRedCam) {
        pillTone = 'amber';
        headline = tx(L, 'fmt.hlLowLatRed', null, '低空紅極光 · 建議長曝試拍', 'Low-Horizon Red Glow (Camera)');
        eyeText = tx(L, 'fmt.eyeLowLatRed', null, '肉眼難見，僅極淡紅暈', 'Too faint for naked eye');
        eyeTone = 'muted';
        camText = tx(L, 'fmt.camLowLatRed', { dir: vd.dirAdj },
          `${vd.dirWord}低空，長曝試拍紅光`,
          `Try 5–10s ${vd.dirAdj} horizon`);
        camTone = 'amber';
      } else {
        headline = tx(L, 'fmt.hlQuiet', null, '極光活動偏弱', 'Quiet Geomagnetic Activity');
        eyeText = tx(L, 'fmt.eyeQuiet', null, '極淡，多難辨識', 'Very faint, hard to spot');
        eyeTone = 'muted';
        camText = tx(L, 'fmt.camQuiet', null, '長曝僅偶見微光', 'Only faint glow at best');
        camTone = 'amber';
      }
    }
  }

  // 2. Concise 1-line action / direction cue (#vTitle) — strictly zero em-dashes in EN/JA/KO
  const stripEmDash = (s) => ((L === 'en' || L === 'ja' || L === 'ko') ? String(s || '').replace(/\s*—\s*/g, ' · ') : String(s || ''));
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
    const { isOverhead, dirWord } = resolveViewDir();
    if (total >= 65) {
      heroCue = (isOverhead && !inStrongGlare)
        ? tx(L, 'fmt.cueGoStrongOverhead', { dir: dirWord },
            `現在適合出門，朝頭頂與${dirWord}觀察`,
            `Go out now · look overhead and ${dirWord}`)
        : (isOverhead
            ? tx(L, 'fmt.cueGoStrongGlareOverhead', { dir: dirWord },
                `現在適合出門，避開市區光害，朝頭頂與${dirWord}觀察`,
                `Go out now · step away from city lights, look overhead and ${dirWord}`)
            : tx(L, 'fmt.cueGoStrongLow', { dir: dirWord },
                `現在適合出門，避開市區光害，朝${dirWord}低空觀察`,
                `Go out now · step away from city lights, look ${dirWord}`));
    } else if (total >= 40) {
      heroCue = (isOverhead && !inStrongGlare)
        ? tx(L, 'fmt.cueGoGoodOverhead', { dir: dirWord },
            `適合出門，留意頭頂與${dirWord}天空`,
            `Good time to head out · watch overhead and ${dirWord}`)
        : (isOverhead
            ? tx(L, 'fmt.cueGoGoodGlareOverhead', { dir: dirWord },
                `適合出門，避開光害，留意頭頂與${dirWord}`,
                `Good time to head out · step away from city lights, watch overhead and ${dirWord}`)
            : tx(L, 'fmt.cueGoGoodLow', { dir: dirWord },
                `適合出門，避開光害，留意${dirWord}低空`,
                `Good time to head out · look ${dirWord} away from city lights`));
    } else if (skyScore >= 55) {
      heroCue = inStrongGlare
        ? (isOverhead
            ? tx(L, 'fmt.cueGoFaintGlareOver', { dir: dirWord },
                `天空偏晴但市區光害會吃掉微光 · 避開路燈朝${dirWord}觀察`,
                `Clear sky · step away from city lights, look ${dirWord}`)
            : tx(L, 'fmt.cueGoFaintGlareLow', { dir: dirWord },
                `天空偏晴但市區光害會吃掉微光 · 避開路燈朝${dirWord}低空觀察`,
                `Clear sky · step away from city lights, look ${dirWord} low on horizon`))
        : (isOverhead
            ? tx(L, 'fmt.cueGoFaintOver', { dir: dirWord },
                `天空偏晴，朝${dirWord}留意微弱極光`,
                `Clear sky · watch ${dirWord} for faint aurora`)
            : tx(L, 'fmt.cueGoFaintLow', { dir: dirWord },
                `天空偏晴，朝${dirWord}低空留意微弱極光`,
                `Clear sky · watch ${dirWord} low on horizon for faint aurora`));
    } else {
      heroCue = tx(L, 'fmt.cueGoCloudGaps', null, '極光活動轉強，留意雲縫變化', 'Aurora active · watch for cloud gaps');
    }
    if (act.safetyCue) heroSub = stripEmDash(act.safetyCue);
  } else if (act.actionType === 'wait' && act.preserveCue) {
    heroCue = stripEmDash(act.title || '');
    heroSub = stripEmDash(act.lead || '');
  } else if (act.actionType === 'wait' && total >= 18 && total < 40) {
    const { isOverhead, dirWord } = resolveViewDir();
    if (act.stayAdvisor) {
      const baseStay = stripEmDash(act.title || '');
      heroCue = (inStrongGlare && act.stayAdvisor === 'loading')
        ? tx(L, 'fmt.cueAvoidGlareAppend', { base: baseStay }, `${baseStay} · 避開市區光害`, `${baseStay} · step away from city lights`)
        : baseStay;
    } else if (skyScore >= 55) {
      heroCue = inStrongGlare
        ? (isOverhead
            ? tx(L, 'fmt.cueWaitFaintGlareOver', { dir: dirWord },
                `晴空但市區光害會吃掉微光 · 避開路燈朝${dirWord}留意`,
                `Clear sky with quiet activity · step away from city lights, check ${dirWord}`)
            : tx(L, 'fmt.cueWaitFaintGlareLow', { dir: dirWord },
                `晴空但市區光害會吃掉微光 · 避開路燈朝${dirWord}低空留意`,
                `Clear sky with quiet activity · step away from city lights, check ${dirWord} low on horizon`))
        : (isOverhead
            ? tx(L, 'fmt.cueWaitFaintOver', { dir: dirWord },
                `晴空良好但地磁偏弱，朝${dirWord}留意`,
                `Clear sky with quiet activity · check ${dirWord}`)
            : tx(L, 'fmt.cueWaitFaintLow', { dir: dirWord },
                `晴空良好但地磁偏弱，朝${dirWord}低空留意`,
                `Clear sky with quiet activity · check ${dirWord} low on horizon`));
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
          ? tx(L, 'fmt.cueWaitQuietUntil', { time: startT },
              `目前多雲、極光偏弱，預計 ${startT} 後好轉`,
              `Quiet & cloudy now · better after ${startT}`)
          : tx(L, 'fmt.cueWaitRestUntil', { time: startT },
              `先休息，預計 ${startT} 後有望轉佳`,
              `Rest for now · skies improve after ${startT}`))
      : stripEmDash(act.title || '');
  } else if (act.actionType === 'sleep') {
    const tonightScore = Number(localizedNights3?.[0]?.bestNightScore) || 0;
    if (tonightScore >= 35) {
      heroCue = tx(L, 'fmt.cueSleepLaterTonight', null,
        '目前極光偏弱，今晚稍後仍有機會',
        'Quiet right now · better chance later tonight');
    } else {
      const futureBest = (localizedNights3 || []).slice(1)
        .filter(n => n && (n.tone === 'good' || n.tone === 'warn') && (n.bestNightScore || 0) > tonightScore + 5)
        .sort((a, b) => (b.bestNightScore || 0) - (a.bestNightScore || 0))[0];
      const nextLbl = String(futureBest?.dayLabel || futureBest?.label || '').trim();
      heroCue = futureBest && nextLbl
        ? tx(L, 'fmt.cueSleepFutureBest', { day: nextLbl },
            `今晚機率偏低，${nextLbl}機會較佳`,
            `Low chance tonight · ${nextLbl} looks better`)
        : tx(L, 'fmt.cueSleepLow', null,
            '先休息養足體力，晚點或明晚再看',
            'Save your energy · check back later');
    }
  }

  if (lowLatRedActive && act.actionType !== 'drive') {
    const { dirWord, dirAdj } = resolveViewDir();
    heroCue = tx(L, 'fmt.cueLowLatRed', { dir: dirAdj },
      `避開市區光害，朝${dirWord}低空長曝 5–10 秒試拍暗紅極光`,
      `Avoid city lights · try 5–10s exposure low on the ${dirAdj} horizon`);
  }

  // Universal urban-glare safety net across all 5 locales: never let a clear-sky strong-glare session slip through unwarned
  if (inStrongGlare && !sc.isTooBright && !sc.outOfZone && skyScore >= 55 && total >= 18) {
    if (!/光害|光污染|城市灯光|路燈|路灯|glare|city light|streetlamp|暗處|暗处|dark spot|街灯|明かり|빛공해|가로등|불빛|빛 공해/i.test(`${heroCue} ${heroSub}`)) {
      heroCue = heroCue
        ? tx(L, 'fmt.cueAvoidGlareAppend', { base: heroCue }, `${heroCue} · 避開市區光害`, `${heroCue} · step away from city lights`)
        : tx(L, 'fmt.cueAvoidGlareOnly', null, '請避開市區光害', 'Step away from city lights');
    }
  }

  // Honest sub-line cues (single clean line when heroSub is empty):
  if (!heroSub && !sc.isTooBright && !sc.outOfZone) {
    if (skyRange && skyRange.spread >= 35 && skyScore >= 30) {
      heroSub = tx(L, 'fmt.subModelSplit', null,
        '各家預報落差大，出發前先看實拍鏡頭或抬頭確認',
        'Weather models disagree widely · check a live sky cam or look up first');
    } else if (total >= 18 && total < 40 && skyScore >= 45) {
      heroSub = tx(L, 'fmt.subFaintGreyCloud', null,
        '微弱極光肉眼常像不會動的灰雲，先用手機拍 3 秒確認',
        'Often looks like a faint gray cloud to the eye · test with a 3s phone photo');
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
  darkWin = null, moon = {}, en = false, lang = null, sunAltNow = null, sunAltNext30 = null, darkScore = null
} = {}) {
  const L = resolveLang(lang ?? en, 'zh');
  if (darkWin?.state === 'midnight-sun') return tx(L, 'fmt.darkMidnightSun', null, '極晝偏亮', 'Midnight sun');
  if (darkWin?.state === 'twilight-wait' && darkWin.nextDarkHM) {
    const t = escapeHtml(darkWin.nextDarkHM);
    return tx(L, 'fmt.darkAt', { time: t }, `${t} 天黑`, `Dark ${t}`);
  }
  const moonBright = Boolean(moon?.up && ((moon.effMoonPct ?? 0) >= 40 || ((moon.pct ?? 0) >= 75 && (moon.altDeg ?? 0) >= 15)));
  const moonLbl = (moon?.pct ?? 0) >= 85
    ? tx(L, 'fmt.fullMoon', null, '滿月', 'Full moon')
    : tx(L, 'fmt.moonlit', null, '有亮月', 'Moonlit');
  if (darkWin?.state === 'polar-night') {
    const polarTwilight = Number.isFinite(sunAltNow) && sunAltNow > -10;
    if (polarTwilight) {
      return moonBright
        ? tx(L, 'fmt.polarTwilightMoon', { moon: moonLbl }, `極夜微光 · ${moonLbl}`, `Polar twilight · ${moonLbl}`)
        : tx(L, 'fmt.polarTwilight', null, '極夜微光', 'Polar twilight');
    }
    return moonBright
      ? tx(L, 'fmt.polarNightMoon', { moon: moonLbl }, `極夜 · ${moonLbl}`, `Polar night · ${moonLbl}`)
      : tx(L, 'fmt.polarNight', null, '極夜全暗', 'Polar night');
  }
  // Partial twilight (darkScore < 85% and sun still above -10°): show darkening vs dawn honestly!
  const isPartialTwilight = Number.isFinite(sunAltNow) && sunAltNow > -10 && Number.isFinite(darkScore) && darkScore < 85;
  const isDarkening = isPartialTwilight && Number.isFinite(sunAltNext30) && sunAltNext30 < sunAltNow;
  if (isDarkening) {
    const darking = tx(L, 'fmt.darkening', null, '暮光轉暗中', 'Darkening');
    return moonBright
      ? `<span class="meta-item nowrap">${darking}</span><span class="sub-dot" aria-hidden="true">·</span><span class="meta-item nowrap">${moonLbl}</span>`
      : `<span class="meta-item nowrap">${darking}</span>`;
  }
  if (darkWin?.state === 'dark' && darkWin.darkEndHM) {
    const t = escapeHtml(darkWin.darkEndHM);
    const lightTxt = tx(L, 'fmt.lightAt', { time: t }, `${t} 天亮`, `Light ${t}`);
    if (moonBright) {
      return `<span class="meta-item nowrap">${moonLbl}</span><span class="sub-dot" aria-hidden="true">·</span><span class="meta-item nowrap">${lightTxt}</span>`;
    }
    return `<span class="meta-item nowrap">${lightTxt}</span>`;
  }
  return moonBright ? moonLbl : term(TERMS.darkFull, L);
}

/**
 * Format the honest astronomical-darkness & urban-glare advisory note (#tsLightNote).
 * Always visible in #trustSheet so users know Darkness = Sun + Moon only, and upgrades with
 * azimuthal light-dome & storm punch-through guidance when inside a known urban glare zone.
 * Never fabricates Bortle integers or claims unmapped coordinates are dark sky.
 */
export function formatLightPollutionNote({
  urbanGlare = null, pos = null, sc = null, en = false, lang = null
} = {}) {
  const L = resolveLang(lang ?? en, 'zh');
  const baseTxt = tx(L, 'fmt.lightBase', null,
    '「夜空暗度」僅計太陽暮光與月光，未扣除當地路燈與市區光害；實際觀測建議避開直射路燈並面向開闊地平線。',
    'Darkness reflects twilight & moonlight only; local streetlights and city glow are not deducted. Move away from direct lamps with an open horizon.');
  if (!urbanGlare || urbanGlare.level === 'unknown' || sc?.outOfZone === 'low-lat') {
    return { text: baseTxt, isUrban: false };
  }

  const city = urbanGlare.cityName || '';
  const dir = urbanGlare.escapeDir || tDirWord(false, L, 'long');
  const dirShort = urbanGlare.escapeDirShort || (dir === '南方' ? '南' : (dir === '北方' ? '北' : dir));
  const isManual = pos?.mode !== 'gps';
  if (urbanGlare.stormPierces) {
    const text = tx(L, 'fmt.lightStormPierces', { city },
      `「夜空暗度」未扣市區光害（${padLatinInZh('接近', city, '光害區')}）；強磁暴仍可穿透，避開直射路燈即可。`,
      `Darkness excludes city glare (near ${city}). Strong storms still pierce urban skyglow; step away from direct streetlights.`);
    return { text, isUrban: true };
  }
  if (urbanGlare.domeImpact === 'blocking-horizon') {
    const text = tx(L, 'fmt.lightBlocking', { city, dir, dirShort },
      `「夜空暗度」未扣除市區光害：此處朝${dir}極光方向${padLatinInZh('正對', city, '市區光害')}，低空微弱極光易被淹沒；建議${padLatinInZh('移至', city, `${dirShort}側`)}把光害留在身後。`,
      `Darkness excludes city glare: ${city}’s city glow lies directly toward the ${dir} auroral horizon here, washing out weak arcs. Move ${dir} of ${city} to put the glow behind you.`);
    return { text, isUrban: true };
  }
  if (urbanGlare.domeImpact === 'behind') {
    const text = tx(L, 'fmt.lightBehind', { city, dir, dirShort },
      `「夜空暗度」未扣除當地光害：此處${padLatinInZh('位在', city, `${dirShort}側`)}、市區光害在身後，朝${dir}視野較佳，就近避開路燈即可。`,
      `Darkness excludes local glare: ${city}’s glow sits behind you here, giving a clearer ${dir} horizon; stay away from nearby streetlamps.`);
    return { text, isUrban: false };
  }
  const text = isManual
    ? tx(L, 'fmt.lightManualUrban', { city, dir, dirShort },
        `「夜空暗度」僅計太陽與月光，未扣除市區光害；目前座標${padLatinInZh('接近', city, '市中心')}，弱至中度極光易被光害吃掉，建議往${dirShort}側郊區避開市區光害。`,
        `Darkness excludes city glare: coordinates are near ${city} center. Weak-to-moderate aurora fades in city light; head toward the ${dir} edge away from city glow.`)
    : tx(L, 'fmt.lightGpsUrban', { city, dir, dirShort },
        `「夜空暗度」僅計太陽與月光，未扣除市區光害；目前${padLatinInZh('接近', city, '光害區')}，實際肉眼可見度會低於上方指數，建議往${dirShort}側避開路燈。`,
        `Darkness excludes city glare: you appear near ${city}’s urban glow, so naked-eye visibility will be lower than the regional score. Move ${dir} away from streetlights.`);
  return { text, isUrban: urbanGlare.level === 'strong' };
}

/**
 * Pure Car / Cabin Standby HUD ViewModel builder (Single Source of Truth for the
 * OLED black-background giant-type live aurora chasing monitor).
 * Strictly zero em-dashes in EN/JA/KO, zero banned ZH words, and graceful worldwide fallback
 * when outside regional FMI / USGS / AuroraWatch UK ground magnetometer boxes.
 */
export function buildStandbyHudViewModel({
  sc = null, bal = null, bz = null, speed = null, kp = null,
  fmiMag = null, goesSub = null, metarObs = null, metarFusion = null,
  tempStr = '', heroVm = null, sensitivity = 'standard',
  activeAlert = null, wakeLockFailed = false, noaaBlind = false, localCloudyOverride = false,
  sunAltNow = null, en = false, lang = null
} = {}) {
  const L = resolveLang(lang ?? en, 'zh');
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
    ? tx(L, 'fmt.sbNoaaSkyOnly', null, 'NOAA 離線 · 僅供雲量', 'NOAA offline · sky only')
    : (heroVm?.headline
        || (sc?.isTooBright
          ? (isTwilightBright
              ? tx(L, 'fmt.sbTwilightBright', null, '暮光過亮', 'Twilight · too bright')
              : tx(L, 'fmt.sbDaylightBright', null, '白晝過亮', 'Daylight · too bright'))
          : tx(L, 'fmt.sbSyncing', null, '同步中…', 'Syncing…')));

  // Tile 2: Clear Sky % + temperature / darkness
  const skyVal = isLocalCloudy ? tx(L, 'fmt.sbCloudyHere', null, '現場陰天', 'Cloudy') : (skyPct !== null ? `${skyPct}%` : '--');
  const skyTone = isLocalCloudy ? 'amber' : (skyPct === null ? 'muted' : (skyPct >= 65 ? 'prime' : (skyPct >= 35 ? 'amber' : 'muted')));
  const skyParts = [];
  if (isLocalCloudy) {
    skyParts.push(tx(L, 'fmt.sbYourReport30m', null, '手動回報 · 30 分鐘', 'Your report · 30m'));
  } else {
    if (tempStr) skyParts.push(tempStr);
    if (sc?.isTooBright) {
      skyParts.push(term(TERMS.status.tooBright, L));
    } else if (darkPct !== null) {
      skyParts.push(`${term(TERMS.darkShort, L)} ${darkPct}%`);
    }
  }
  const skySub = skyParts.join(' · ') || tx(L, 'fmt.sbCloudCover', null, '分層雲量', 'Cloud cover');

  // Tile 3: Solar Wind Bz + Speed + Earth-arrival ETA (plain status first, exact nT kept in val)
  const liveBz = Number.isFinite(bal?.cleanLatestBz) ? bal.cleanLatestBz : (Number.isFinite(bz) ? bz : null);
  const spdInt = Number.isFinite(speed) && speed > 0 ? Math.round(speed) : null;
  const etaMin = Number.isFinite(bal?.etaMin) ? Math.round(bal.etaMin) : null;
  const bzVal = liveBz !== null ? `${liveBz > 0 ? '+' : ''}${liveBz.toFixed(1)} nT` : '--';
  const bzTone = liveBz === null ? 'muted'
    : (liveBz <= -5 ? 'prime' : (liveBz <= -2 ? 'amber' : 'muted'));
  const bzDir = liveBz === null ? ''
    : (liveBz <= -5 ? tx(L, 'fmt.sbBzStrongSouth', null, '有利增強', 'Favorable')
      : (liveBz <= -2 ? tx(L, 'fmt.sbBzSouth', null, '略有利', 'Helpful')
        : tx(L, 'fmt.sbBzNorth', null, '偏平靜', 'Quiet')));
  const bzMeta = [
    bzDir,
    spdInt !== null ? `${spdInt} km/s` : '',
    (etaMin !== null && liveBz !== null && liveBz <= -2) ? tx(L, 'fmt.sbEtaMin', { min: etaMin }, `約 ${etaMin} 分鐘`, `~${etaMin}m`) : ''
  ].filter(Boolean);
  const bzSub = bzMeta.join(' · ') || (isBlind ? tx(L, 'fmt.noaaOfflineShort', null, 'NOAA 離線', 'NOAA offline') : tx(L, 'fmt.sbL1Wind', null, '即時太陽風', 'Live solar wind'));

  // Tile 4: Local Ground Magnetometer ΔB (FMI / USGS / AWUK) OR graceful Kp / GOES fallback
  let magLbl = tx(L, 'fmt.sbLocalMag', null, '頭頂地磁', 'Overhead mag');
  let magVal = '--';
  let magTone = 'muted';
  let magSub = '';
  if (fmiMag && Number.isFinite(fmiMag.bayDropNt)) {
    const isUnsigned = Boolean(fmiMag.unsigned);
    const comp = isUnsigned ? '|ΔB|' : (fmiMag.source === 'USGS' ? 'ΔH' : 'ΔBx');
    const srcLbl = fmiMag.source === 'AWUK' ? 'UK' : (fmiMag.code || fmiMag.source || 'MAG');
    magLbl = tx(L, 'fmt.sbMagComp', { comp, src: srcLbl }, `頭頂地磁 (${srcLbl})`, `Overhead (${srcLbl})`);
    magVal = isUnsigned
      ? `${Math.round(fmiMag.bayDropNt)} nT`
      : (fmiMag.bayDropNt >= 15 ? `-${Math.round(fmiMag.bayDropNt)} nT` : `±${Math.round(fmiMag.amp60Nt || 0)} nT`);
    magTone = fmiMag.active ? 'prime' : (fmiMag.level && fmiMag.level !== 'quiet' ? 'amber' : 'muted');
    const stName = fmiMag.stationName || srcLbl;
    const distPart = Number.isFinite(fmiMag.distKm) ? `${Math.round(fmiMag.distKm)} km` : '';
    const agePart = Number.isFinite(fmiMag.ageMin) ? tx(L, 'fmt.sbMinAgo', { min: fmiMag.ageMin }, `${fmiMag.ageMin} 分鐘前`, `${fmiMag.ageMin}m ago`) : '';
    magSub = [stName, distPart, agePart].filter(Boolean).join(' · ');
  } else {
    magLbl = tx(L, 'fmt.sbGeomagKp', null, '地磁活動 Kp', 'Activity Kp');
    const hasKp = !isBlind && kp != null && Number.isFinite(Number(kp));
    magVal = hasKp ? `Kp ${Number(kp).toFixed(1)}` : '--';
    const kpNum = hasKp ? Number(kp) : 0;
    magTone = goesSub?.active || kpNum >= 5 ? 'prime' : (kpNum >= 3 ? 'amber' : 'muted');
    magSub = isBlind
      ? tx(L, 'fmt.noaaOfflineShort', null, 'NOAA 離線', 'NOAA offline')
      : (goesSub?.active
          ? tx(L, 'fmt.sbGoesSubstorm', { nt: Math.round(goesSub.jumpNt || 0) }, `衛星偵測爆發 +${Math.round(goesSub.jumpNt || 0)} nT`, `Satellite surge +${Math.round(goesSub.jumpNt || 0)} nT`)
          : tx(L, 'fmt.sbGoesQuiet', null, '高空磁場平靜', 'Magnetic field quiet'));
  }

  // Status banner text + atomic parts (3 short segments for crisp single-line 375px OLED layout)
  const threshMap = {
    sensitive: tx(L, 'fmt.sbThrSens', null, '≥20 或爆發', '≥20 or surge'),
    standard:  tx(L, 'fmt.sbThrStd', null, '≥40 或爆發', '≥40 or surge'),
    strong:    tx(L, 'fmt.sbThrStrong', null, '≥65 或強爆發', '≥65 or burst')
  };
  const wakeTag = wakeLockFailed
    ? tx(L, 'fmt.sbKeepAwake', null, '請保持螢幕常亮', 'Keep screen awake')
    : tx(L, 'fmt.sbScreenAwake', null, '常亮中', 'Awake');
  const statusParts = activeAlert
    ? [activeAlert.time, activeAlert.msg].filter(Boolean)
    : [
        tx(L, 'fmt.sbActive', null, '監測中', 'Monitoring'),
        tx(L, 'fmt.sbChimesAt', { thr: threshMap[sens] }, `${threshMap[sens]}響鈴`, `chimes ${threshMap[sens]}`),
        wakeTag
      ];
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

/**
 * Pure Storm Banner / Minor Tag ViewModel builder (extracted from src/app.js so all 5 locales
 * are verified statically & coherently across Hero banner, minor tag, and Trust Sheet).
 */
export function formatStormBannerViewModel({
  ev = null, dateStr = '', en = false, lang = null
} = {}) {
  if (!ev) return null;
  const L = resolveLang(lang ?? en, 'zh');
  const { useAlert, isShock, level: lvl, isWarn, isActiveNow: isNow, isSevere, shockPendingKp } = ev;
  const dStr = String(dateStr || '');

  if (!isSevere) {
    let minorTag;
    if (useAlert) {
      minorTag = isWarn
        ? tx(L, 'fmt.bannerMinorWatch', { lvl }, `G${lvl} 預警（尚未抵達）`, `G${lvl} watch (upcoming)`)
        : tx(L, 'fmt.bannerMinorNow', { lvl }, `G${lvl} 地磁暴進行中`, `G${lvl} storm now`);
    } else {
      minorTag = isNow
        ? tx(L, 'fmt.bannerMinorNow', { lvl }, `G${lvl} 地磁暴進行中`, `G${lvl} storm now`)
        : (dStr
            ? tx(L, 'fmt.bannerMinorWatchDate', { lvl, date: dStr }, `${dStr} G${lvl} 預警`, `G${lvl} watch · ${dStr}`)
            : tx(L, 'fmt.bannerMinorWatch', { lvl }, `G${lvl} 預警（尚未抵達）`, `G${lvl} watch (upcoming)`));
    }
    return { isSevere: false, minorTag, pill: '', txt: '' };
  }

  const desc = gScaleName(lvl, L);
  const pill = isShock
    ? (isWarn
        ? tx(L, 'fmt.bannerPillSolarStorm', null, '太陽風暴', 'Solar storm')
        : (shockPendingKp
            ? tx(L, 'fmt.bannerPillShockHit', null, '衝擊初抵', 'Shock hit')
            : tx(L, 'fmt.bannerPillShockArrived', null, '衝擊抵達', 'Shock arrived')))
    : (isWarn
        ? tx(L, 'fmt.bannerPillGWatch', { lvl }, `預計 G${lvl}`, `G${lvl} watch`)
        : `NOAA G${lvl}`);

  let txt;
  if (isShock) {
    txt = isWarn
      ? tx(L, 'fmt.bannerShockWarn', null, '太陽風暴即將抵達，極光可能突然增強', 'Solar storm on the way; aurora may brighten suddenly')
      : (shockPendingKp
          ? tx(L, 'fmt.bannerShockPending', null, '太陽風衝擊剛到，目前 Kp 仍低 · 留意後續是否轉強', 'Solar wind impact just hit; Kp still low, watch for a sudden jump')
          : tx(L, 'fmt.bannerShockArrived', null, '太陽風暴剛抵達地球，極光可能突然增強', 'Solar storm arrived; aurora may brighten suddenly'));
  } else if (useAlert) {
    txt = isWarn
      ? tx(L, 'fmt.bannerAlertWatch', { desc, lvl }, `可能發生${desc}地磁暴（G${lvl}）`, `${desc} geomagnetic storm (G${lvl}) likely`)
      : tx(L, 'fmt.bannerAlertNow', { desc, lvl }, `${desc}地磁暴（G${lvl}）進行中`, `${desc} geomagnetic storm (G${lvl}) now`);
  } else {
    txt = isNow
      ? tx(L, 'fmt.bannerScaleNow', { desc }, `${desc}地磁暴進行中 · 極光範圍擴大`, `${desc} geomagnetic storm now; aurora reaching further`)
      : (dStr
          ? tx(L, 'fmt.bannerScaleWatchDate', { desc, date: dStr }, `${dStr} 可能發生${desc}地磁暴`, `${desc} geomagnetic storm likely · ${dStr}`)
          : tx(L, 'fmt.bannerScaleWatch', { desc }, `可能發生${desc}地磁暴`, `${desc} geomagnetic storm likely`));
  }
  return { isSevere: true, minorTag: '', pill, txt };
}

/**
 * Pure Share-Link Summary Builder (extracted from src/app.js for 5-locale consistency & LOC hygiene).
 */
export function buildShareStatusText({
  posName = '', sc = null, isBlind = false, isLocalCloudy = false,
  skyVal = '', skySub = '', aurSub = '', cueText = '',
  best = null, bestIsNextNight = false, lang = 'zh'
} = {}) {
  const L = resolveLang(lang, 'zh');
  const gradeClean = sc ? String(tGrade(sc.grade, L) || '').replace(/^[^\p{L}\p{N}]+\s*/u, '') : '';
  const scStr = isBlind
    ? tx(L, 'fmt.shareNoaaOffline', null, '--（NOAA 離線）', '-- (NOAA Offline)')
    : (isLocalCloudy && sc
        ? tx(L, 'fmt.shareCloudyHere', { total: sc.total }, `${sc.total}/99（現場陰天）`, `${sc.total}/99 (Cloudy here)`)
        : (sc
            ? tx(L, 'fmt.shareScoreGrade', { total: sc.total, grade: gradeClean }, `${sc.total}/99（${gradeClean}）`, `${sc.total}/99 (${gradeClean})`)
            : term(TERMS.status.updating, L)));
  const visHint = !sc || sc.isTooBright || isBlind || isLocalCloudy
    ? ''
    : (sc.total >= 65
        ? tx(L, 'fmt.shareVisStrong', null, ' · 肉眼清楚可見', ' · Bright to naked eye')
        : (sc.total >= 40
            ? tx(L, 'fmt.shareVisGood', null, ' · 肉眼可見、手機更亮', ' · Visible to eye, brighter on camera')
            : (sc.total >= 18
                ? tx(L, 'fmt.shareVisFair', null, ' · 建議手機夜拍', ' · Faint, try phone night mode')
                : '')));
  const title = tx(L, 'fmt.shareTitle', { pos: posName, score: scStr, hint: visHint },
    `【${posName}】極光指數 ${scStr}${visHint}`,
    `[${posName}] Aurora ${scStr}${visHint}`);
  const skyLine = isLocalCloudy
    ? tx(L, 'fmt.shareSkyCloudy', null, '現場手動標記為陰天', 'Marked cloudy here (your report)')
    : (skyVal && skyVal !== '--'
        ? tx(L, 'fmt.shareSkyClear', { val: skyVal, sub: skySub ? ` · ${skySub}` : '' },
            `晴空率 ${skyVal}${skySub ? ` · ${skySub}` : ''}`,
            `${skyVal} clear${skySub ? ` · ${skySub}` : ''}`)
        : skySub);
  const bestLine = (!isBlind && best && best.time && Number.isFinite(best.score) && best.score >= 18)
    ? (bestIsNextNight
        ? tx(L, 'fmt.shareBest24h', { time: best.time, score: best.score },
            `\n• 24 小時最佳：${best.time}（指數 ${best.score}/99）`,
            `\n• Best in 24h: ${best.time} (score ${best.score}/99)`)
        : tx(L, 'fmt.shareBestTonight', { time: best.time, score: best.score },
            `\n• 今晚最佳：${best.time}（指數 ${best.score}/99）`,
            `\n• Best tonight: ${best.time} (score ${best.score}/99)`))
    : '';
  const body = tx(L, 'fmt.shareBody', { title, cue: cueText, sky: skyLine, aur: aurSub, best: bestLine },
    `${title}\n${cueText}\n• 天空：${skyLine}\n• 極光：${aurSub}${bestLine}\n點開看即時雲層與 NOAA 極光雷達：`,
    `${title}\n${cueText}\n• Sky: ${skyLine}\n• Aurora: ${aurSub}${bestLine}\nLive clouds & NOAA aurora radar:`);
  return { title, body };
}



