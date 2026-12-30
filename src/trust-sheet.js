/**
 * Aurora Radar — Unified Settings, Score Breakdown, Pro Telemetry & Sources Sheet
 *
 * Extracted from app.js to isolate the Trust/Settings bottom-sheet rendering,
 * verification scorecard lazy-loader, and modal lifecycle from main orchestration.
 */

import {
  ENGINE_VERSION, getLang, isEn, escapeHtml, computeViewingGeometry,
  utcTagToLocalHM, estimateUrbanSkyglow, findNearestMetarStation
} from './aurora-engine.js';
import { TERMS, term } from './glossary.js';
import { buildFmiMagChartSVG } from './charts.js';
import { formatStormAlertDetail, formatLightPollutionNote } from './copy-formatters.js';

export function createTrustSheetController({
  $, state, tl, setText, setHtml, setLangPickerOpen, pushSheetHistory,
  popSheetHistoryIfIdle, syncBodySheetClass, togglePicker, barColor,
  scoreCssColor, fmtMonthDay, SVG_ICO_BOLT,
  haptic, getPosDisplayName, getActiveSkyCamRegion, renderFromState
}) {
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
          ? (tl('app.renderTrustSheetLive_4', null, '有效晴空', 'Eff. sky'))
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
      const skyDeltaNote = (!isLocalCloudy && skyEffPct !== sc.skyScore && sc.skyScore > 0 && !/(?:晴空係數|有效晴空|sky factor|effective clear|晴天係数|実効晴天|맑음 계수|실효 맑음|晴空系数|有效晴空)/i.test(diagBase))
        ? (tl('app.renderTrustSheetLive_10', { skyEffPct }, `薄雲可部分透光，有效晴空約 ${skyEffPct}%。`, ` Thin clouds let some aurora through (~${skyEffPct}% effective clear).`))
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
          const srcB = isMet ? tl('app.srcMulti', null, '多組全球模型', 'Global models') : tl('app.srcSecondary', null, '對照模型', 'Secondary');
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
            ? (tl('app.renderTrustSheetLive_16', null, '分層為原始氣象模型數值，上方晴空率已以附近測站實測校正。', ' Layers show raw forecast model output; headline clear-sky % above is adjusted by nearby weather station readings.'))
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
            ? (tl('app.renderTrustSheetLive_22', null, '曲線向上突破橘黃線（50 nT）代表英國上空地磁活動升溫，高緯區有機會觀測。', 'Hourly disturbance rising above the amber guide (50 nT) signals elevated UK auroral activity.'))
            : (tl('app.renderTrustSheetLive_23', null, '曲線向下跌破橘黃線代表頭頂極光正爆發，短時間內常會明顯變亮。', 'Sharp dip below the amber guide signals an aurora burst overhead.'));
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
      ? (tl('app.renderTrustSheetLive_26', { noaaStampHM }, `太陽風約 1 分鐘更新 · Kp 與警報每 3 小時滾動更新（最新 ${noaaStampHM} 當地時間）；核對警報請看「NOAA 風暴警報」，今晚範圍請看「NOAA 極光總覽」。`, `1-min solar wind · 3h Kp & alerts (updated ${noaaStampHM} local); verify G1–G5 watches in "NOAA Storm Alerts" and tonight's oval in "NOAA Aurora Map".`))
      : (tl('app.renderTrustSheetLive_27', null, '太陽風約 1 分鐘更新 · Kp 與警報每 3 小時滾動更新；核對警報請看「NOAA 風暴警報」，今晚範圍請看「NOAA 極光總覽」。', '1-min solar wind · 3h Kp & alerts; verify G1–G5 watches in "NOAA Storm Alerts" and tonight\'s oval in "NOAA Aurora Map".')));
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
          lines.push(tl('app.renderVerificationCard_9', { name: stRow.name, samples: stRow.samples, layeredMaePct: stRow.layeredMaePct, fcRatio }, `附近氣象站近期準確度（${stRow.name}，${stRow.samples} 筆）：誤差 ${stRow.layeredMaePct}%${fcRatio}`, `Local station (${stRow.name}, ${stRow.samples} checks): avg error ${stRow.layeredMaePct}%${fcRatio}`));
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
    const disc = tl('app.renderVerificationCard_13', { stCount }, `每 6 小時自動比對全球 ${stCount} 座極光帶氣象站與官方地磁觀測；僅供參考，完整驗證紀錄見下方頁面。`, `Checked every 6h against ${stCount} aurora-belt weather stations & official geomagnetic records; not a naked-eye guarantee. Full report below.`);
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

  return { renderTrustSheetLive, openTrustSheet, closeTrustSheet };
}
