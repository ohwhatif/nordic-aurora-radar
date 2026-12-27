/**
 * Aurora Radar — Forecast Scoring Summaries, Traveler Decisions & Compass Guidance
 *
 * Pure deterministic copy/decision synthesizers (score explanation, 24h hourly series,
 * 3-night outlook, tonight action, 8-sector compass summary, silent GPS decision).
 */

import { TERMS, term, resolveLang } from './glossary.js';
import { tx, tWeekday, tDirWord } from './locale-runtime.js';
import {
  getLang, padLatinInZh, tDirLabel, tGrade, getRoadlessRegion, getZoneParts,
  computeSolarElevation, computeDistanceKm, getMoonState, computeGeomagneticLat,
  computeMLT, requiredKpForMagLat, computeViewingGeometry, classifyViewingMode,
  computeL1EtaMin, medianSmooth3, bzToEnergy,
  computeAuroraScoreInternal, computeAuroraScore, evaluateCorridorSkyglow
} from './aurora-physics.js';
import { lookupForecastKp } from './space-weather-parsers.js';

export function explainAuroraScore(params = {}) {
  const {
    scNext = null, noaaOk = true, noaaLagMin = null, usedMet = false,
    cloudConsensus = null, hereHrs = null, cloudSpan3h = null,
    kp = null, ovation = null, moonPct = null, moonAltDeg = null,
    noaaAlert = null, predKp1h = null, metarCalibrated = false, substormSource = 'GOES', lang
  } = params;
  const L = resolveLang(lang ?? getLang(), 'zh');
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
  const moonDetail = (Number.isFinite(moonPct) && Number.isFinite(moonAltDeg))
    ? tx(L, 'eng.expMoonDetail', { pct: Math.round(moonPct), alt: Math.round(moonAltDeg) },
        `（月光 ${Math.round(moonPct)}%、仰角 ${Math.round(moonAltDeg)}°）`,
        ` (${Math.round(moonPct)}% phase, ${Math.round(moonAltDeg)}° alt)`)
    : '';

  const boostParts = [];
  if (bd.activeBoosts.includes('preconditioned')) {
    boostParts.push(tx(L, 'eng.expBoostPrecond', null, '120m 磁尾蓄能', '120m preconditioning'));
  }
  if (bd.substormAdj >= 0.5) {
    const srcLbl = substormSource === 'FMI' ? 'FMI'
      : substormSource === 'USGS' ? 'USGS'
      : substormSource === 'AWUK' ? 'AuroraWatch UK'
      : substormSource === 'INTERMAGNET' ? 'INTERMAGNET' : '';
    boostParts.push(srcLbl
      ? tx(L, 'eng.expBoostGround', { src: srcLbl, adj: bd.substormAdj }, `${srcLbl} 地磁爆發 +${bd.substormAdj}`, `${srcLbl} substorm +${bd.substormAdj}`)
      : tx(L, 'eng.expBoostGoes', { adj: bd.substormAdj }, `GOES 副磁暴 +${bd.substormAdj}`, `GOES substorm +${bd.substormAdj}`));
  }
  if (bd.activeBoosts.includes('pressure-shock')) {
    boostParts.push(tx(L, 'eng.expBoostPdyn', null, '動壓衝擊', 'pressure shock'));
  }
  if (bd.kpFromDst >= 5.0 && bd.dst !== null) {
    boostParts.push(tx(L, 'eng.expBoostDst', { dst: bd.dst }, `環電流 Dst ${bd.dst} nT`, `ring current Dst ${bd.dst} nT`));
  } else if (bd.dst === null && bd.estDstStar !== null && bd.estDstStar <= -40 && (bd.kpFromEstDst ?? 0) >= 3.0) {
    boostParts.push(tx(L, 'eng.expBoostDstStar', { dst: bd.estDstStar }, `L1 環電流估算 Dst* ${bd.estDstStar} nT`, `L1 ring current Dst* ${bd.estDstStar} nT`));
  }
  const boostList = boostParts.join(L === 'zh' || L === 'ja' || L === 'zh-Hans' ? '、' : ', ');
  const boostSuffix = boostParts.length
    ? tx(L, 'eng.expBoostSuffix', { list: boostList }, `（已計入：${boostList}）`, ` (boosts: ${boostList})`)
    : '';

  // 1. Deterministic bottleneck diagnosis
  let statusTier = 'limited', bKey = 'quiet-aurora', limitingPillar = 'aurora';
  let bLabel = '', bHeadline = '', bDetail = '';
  const skyFactorPct = Math.round(bd.skyFactor * 100);
  const darkFactorPct = Math.round(bd.darkFactor * 100);
  const isGoodCond = sc.total >= 40;

  if (sc.outOfZone === 'low-lat') {
    statusTier = 'gated'; bKey = 'gate-low-lat'; limitingPillar = 'gate';
    bLabel = term(TERMS.status.outOfZone, L);
    bHeadline = tx(L, 'eng.expLowLatHl', { mag: bd.magLat },
      `此地地磁緯度僅 ${bd.magLat}°，低於 32° 觀測極限，極光幾乎不會到達這裡。`,
      `Geomagnetic latitude is ${bd.magLat}° here (below the 32° physical floor), so auroras virtually never reach this area.`);
    bDetail = tx(L, 'eng.expLowLatDet', null,
      '極光帶平時位於地磁 60° 以上，低於 32° 幾乎不可能觀測到極光。',
      'Auroras normally occur above 60° geomagnetic; visibility below 32° is effectively zero.');
  } else if (sc.outOfZone === 'need-storm') {
    statusTier = 'gated'; bKey = 'gate-need-storm'; limitingPillar = 'gate';
    bLabel = term(TERMS.status.needsStorm, L);
    bHeadline = tx(L, 'eng.expNeedStormHl', { effKp: bd.effKp, needKp: bd.neededKp },
      `極光帶仍在較高緯度，目前活動（有效 Kp ${bd.effKp}）未達當地門檻（需 Kp ≥ ${bd.neededKp}）。`,
      `The auroral oval is still poleward; current activity (effective Kp ${bd.effKp}) is below the Kp ≥ ${bd.neededKp} reach here.`);
    bDetail = tx(L, 'eng.expNeedStormDet', { mag: bd.magLat, ov: ovStr },
      `地磁 ${bd.magLat}° 即使計入 +1.8 Kp 低空視野範圍，仍距極光帶太遠，且頭頂 OVATION 機率為 ${ovStr}%（< 5%）。`,
      `At ${bd.magLat}° mag lat, even with the +1.8 Kp horizon reach the oval is too far away, and overhead OVATION is ${ovStr}% (< 5%).`);
  } else if (sc.isTooBright) {
    statusTier = 'gated'; bKey = 'gate-daylight'; limitingPillar = 'gate';
    bLabel = term(TERMS.status.tooBright, L);
    bHeadline = tx(L, 'eng.expBrightHl', { sunAlt: sunAltStr },
      `目前太陽仰角 ${sunAltStr}°，天色過亮，需降至 -4° 以下才能觀測極光。`,
      `The Sun is at ${sunAltStr}° elevation (too bright); it must drop below -4° for aurora contrast.`);
    bDetail = tx(L, 'eng.expBrightDet', { aur: bd.auroraScore, sky: bd.skyScore },
      `目前背景極光活動為 ${bd.auroraScore}/100、有效晴空 ${bd.skyScore}%，待暮光低於 -4° 後指數才會啟用。`,
      `Underlying aurora activity is ${bd.auroraScore}/100 with ${bd.skyScore}% clear sky; scoring unlocks below -4°.`);
  } else if (sc.total >= 65) {
    statusTier = 'optimal'; bKey = 'optimal'; limitingPillar = 'none';
    bLabel = tx(L, 'eng.expOptLbl', null, '條件齊備', 'All conditions met');
    bHeadline = tx(L, 'eng.expOptHl', { sky: bd.skyScore, aur: bd.auroraScore, dark: darkPct },
      `晴空（${bd.skyScore}%）、極光活動（${bd.auroraScore}/100）與夜空暗度（${darkPct}%）都已達理想條件。`,
      `Clear sky (${bd.skyScore}%), active aurora (${bd.auroraScore}/100), and dark skies (${darkPct}%) all line up right now.`);
    bDetail = tx(L, 'eng.expOptDet', { skyF: skyFactorPct, aur: bd.auroraScore, darkF: darkFactorPct, total: sc.total, boost: boostSuffix },
      `計算方式：晴空係數 ${skyFactorPct}% × 極光活動 ${bd.auroraScore}/100 × 夜空暗度 ${darkFactorPct}% = ${sc.total}/99${boostSuffix}。`,
      `Formula: sky ${skyFactorPct}% × aurora ${bd.auroraScore}/100 × darkness ${darkFactorPct}% = ${sc.total}/99${boostSuffix}.`);
  } else {
    statusTier = isGoodCond ? 'good' : 'limited';
    if (bd.darkFactor <= bd.skyFactor && bd.darkFactor <= bd.aurFactor) {
      limitingPillar = 'darkness';
      if (bd.rawTw < 0.99) {
        bKey = 'twilight';
        bLabel = tx(L, 'eng.expTwLbl', null, '暮光偏亮', 'Twilight');
        bHeadline = isGoodCond
          ? tx(L, 'eng.expTwHlGood', { sunAlt: sunAltStr, darkF: darkFactorPct },
              `目前條件不錯，但主要受暮光偏亮影響：太陽仰角 ${sunAltStr}°（降至 -12° 才達全暗），夜空暗度目前為 ${darkFactorPct}%。`,
              `Conditions are good, though twilight is limiting visibility: the Sun is at ${sunAltStr}° (full dark at -12°), leaving darkness at ${darkFactorPct}%.`)
          : tx(L, 'eng.expTwHlLow', { sunAlt: sunAltStr, darkF: darkFactorPct },
              `目前主要受暮光偏亮影響：太陽仰角 ${sunAltStr}°（降至 -12° 才達全暗），夜空暗度目前為 ${darkFactorPct}%。`,
              `Twilight is limiting visibility: the Sun is at ${sunAltStr}° (full dark at -12°), leaving darkness at ${darkFactorPct}%.`);
        bDetail = bd.twilightExp < 0.72
          ? tx(L, 'eng.expTwDetStorm', { exp: bd.twilightExp, sky: bd.skyScore, aur: bd.auroraScore },
              `已套用強極光暮光修正（係數 ${bd.twilightExp}，強極光較耐暮光）；晴空 ${bd.skyScore}%、極光活動 ${bd.auroraScore}/100。`,
              `Using storm-softened twilight weighting (${bd.twilightExp}); sky ${bd.skyScore}% clear, aurora ${bd.auroraScore}/100.`)
          : tx(L, 'eng.expTwDetStd', { exp: bd.twilightExp, sky: bd.skyScore, aur: bd.auroraScore },
              `已套用暮光暗度修正（係數 ${bd.twilightExp}）；晴空 ${bd.skyScore}%、極光活動 ${bd.auroraScore}/100。`,
              `Using twilight weighting (${bd.twilightExp}); sky ${bd.skyScore}% clear, aurora ${bd.auroraScore}/100.`);
      } else {
        bKey = 'moonlight';
        bLabel = tx(L, 'eng.expMoonLbl', null, '月光干擾', 'Moonlight');
        bHeadline = isGoodCond
          ? tx(L, 'eng.expMoonHlGood', { effMoon: bd.effMoonPct, detail: moonDetail, darkF: darkFactorPct },
              `目前條件不錯，但主要受月光偏亮影響：有效月光 ${bd.effMoonPct}%${moonDetail}，讓夜空暗度降至 ${darkFactorPct}%。`,
              `Conditions are good, though bright moonlight is limiting contrast: ${bd.effMoonPct}% effective lunar brightness${moonDetail} trims darkness to ${darkFactorPct}%.`)
          : tx(L, 'eng.expMoonHlLow', { effMoon: bd.effMoonPct, detail: moonDetail, darkF: darkFactorPct },
              `目前主要受月光偏亮影響：有效月光 ${bd.effMoonPct}%${moonDetail}，讓夜空暗度降至 ${darkFactorPct}%。`,
              `Bright moonlight is limiting contrast: ${bd.effMoonPct}% effective lunar brightness${moonDetail} trims darkness to ${darkFactorPct}%.`);
        bDetail = tx(L, 'eng.expMoonDet', { wt: moonWtPct },
          `依 Krisciunas–Schaefer 月相亮度模型計算（本次月光權重 ${moonWtPct}%），極光強烈爆發時月光干擾會自動減輕。`,
          `Computed via Krisciunas–Schaefer opposition surge with storm-tapered moon weight (${moonWtPct}%); bright storms reduce moon impact.`);
      }
    } else if (bd.skyFactor <= bd.aurFactor) {
      limitingPillar = 'sky';
      if ((bd.cloudExp < 0.80 && bd.skyScore >= 15 && bd.skyScore <= 42) || sc.grade === '⚡ 雲縫極光') {
        bKey = 'cloud-gaps';
        bLabel = term(TERMS.status.cloudGaps, L);
        bHeadline = tx(L, 'eng.expGapHl', { cloud: bd.cloudNow, aur: bd.auroraScore },
          `目前雲層偏厚（有效雲量 ${bd.cloudNow}%），但極光活動夠強（${bd.auroraScore}/100），雲縫間仍有機會透出綠光。`,
          `Heavy cloud cover (${bd.cloudNow}% effective cloud) caps visibility, yet strong aurora (${bd.auroraScore}/100) can still shine through breaks.`);
        bDetail = tx(L, 'eng.expGapDet', { exp: bd.cloudExp, skyF: skyFactorPct, boost: boostSuffix },
          `強極光爆發時已放寬雲層透光權重（係數 ${bd.cloudExp}，晴空係數 ${skyFactorPct}%）${boostSuffix}。`,
          `Strong aurora softens cloud attenuation to ${bd.cloudExp} (sky factor ${skyFactorPct}%)${boostSuffix}.`);
      } else {
        bKey = 'clouds';
        bLabel = tx(L, 'eng.expCloudLbl', null, '雲層遮蔽', 'Cloudy');
        bHeadline = isGoodCond
          ? tx(L, 'eng.expCloudHlGood', { cloud: bd.cloudNow, sky: bd.skyScore, skyF: skyFactorPct },
              `目前條件不錯，但主要受雲層遮蔽影響：有效雲量 ${bd.cloudNow}%（晴空 ${bd.skyScore}%），讓晴空係數降至 ${skyFactorPct}%。`,
              `Conditions are good, though cloud cover is the main limit: ${bd.cloudNow}% effective cloud (${bd.skyScore}% clear) brings the sky factor to ${skyFactorPct}%.`)
          : tx(L, 'eng.expCloudHlLow', { cloud: bd.cloudNow, sky: bd.skyScore, skyF: skyFactorPct },
              `目前主要受雲層遮蔽影響：有效雲量 ${bd.cloudNow}%（晴空 ${bd.skyScore}%），讓晴空係數降至 ${skyFactorPct}%。`,
              `Cloud cover is the main limit: ${bd.cloudNow}% effective cloud (${bd.skyScore}% clear) brings the sky factor to ${skyFactorPct}%.`);
        bDetail = tx(L, 'eng.expCloudDet', { exp: bd.cloudExp, aur: bd.auroraScore },
          `低／中層雲、霧與降水遮蔽權重最高，薄高雲以 30% 計（上限為總雲量），透光係數 ${bd.cloudExp}；目前極光活動 ${bd.auroraScore}/100。`,
          `Low/mid clouds, fog & precipitation weigh heavily, high cirrus 30% (capped at total cloud), weighting ${bd.cloudExp}; aurora activity is ${bd.auroraScore}/100.`);
      }
    } else {
      limitingPillar = 'aurora';
      if (bd.reachFactor < 0.85) {
        bKey = 'oval-reach';
        bLabel = tx(L, 'eng.expOvalLbl', null, '極光帶距離', 'Aurora too far');
        const pole = tDirWord((params.lat ?? 69.97) < 0, L, L === 'en' ? 'adj' : 'long');
        const strongKp = Math.min(9, Math.ceil(bd.neededKp + 1.2));
        if (bd.effKp >= bd.neededKp) {
          bHeadline = isGoodCond
            ? tx(L, 'eng.expOvalLowHorizGood', { pole, mag: bd.magLat, effKp: bd.effKp, needKp: bd.neededKp, strongKp },
                `目前條件不錯，但極光帶仍在${pole}低空：此地地磁 ${bd.magLat}°，有效 Kp ${bd.effKp} 剛過當地門檻（Kp ${bd.neededKp}），需 Kp ${strongKp}+ 才會高掛明顯。`,
                `Conditions are good, though the auroral oval is still low on the ${pole} horizon: at ${bd.magLat}° mag lat, Kp ${bd.effKp} barely clears the Kp ${bd.neededKp} reach (Kp ${strongKp}+ needed for bright arcs).`)
            : tx(L, 'eng.expOvalLowHorizLow', { pole, mag: bd.magLat, effKp: bd.effKp, needKp: bd.neededKp, strongKp },
                `目前極光帶仍在${pole}低空：此地地磁 ${bd.magLat}°，有效 Kp ${bd.effKp} 剛過當地門檻（Kp ${bd.neededKp}），需 Kp ${strongKp}+ 才會高掛明顯。`,
                `The auroral oval is still low on the ${pole} horizon: at ${bd.magLat}° mag lat, Kp ${bd.effKp} barely clears the Kp ${bd.neededKp} reach (Kp ${strongKp}+ needed for bright arcs).`);
        } else {
          bHeadline = isGoodCond
            ? tx(L, 'eng.expOvalFarGood', { effKp: bd.effKp, needKp: bd.neededKp, reach: reachPct },
                `目前條件不錯，但極光帶仍在較高緯度：有效 Kp ${bd.effKp} 尚未達當地門檻（需 Kp ${bd.neededKp}+），高緯極光訊號僅剩 ${reachPct}%。`,
                `Conditions are good, though the auroral oval is still too far away: effective Kp ${bd.effKp} is below the Kp ${bd.neededKp}+ reach here (activity scaled to ${reachPct}%).`)
            : tx(L, 'eng.expOvalFarLow', { effKp: bd.effKp, needKp: bd.neededKp, reach: reachPct },
                `目前極光帶仍在較高緯度：有效 Kp ${bd.effKp} 尚未達當地門檻（需 Kp ${bd.neededKp}+），高緯極光訊號僅剩 ${reachPct}%。`,
                `The auroral oval is still too far away: effective Kp ${bd.effKp} is below the Kp ${bd.neededKp}+ reach here (activity scaled to ${reachPct}%).`);
        }
        bDetail = tx(L, 'eng.expOvalDet', { mag: bd.magLat, ov: ovStr, sky: bd.skyScore },
          `此地地磁 ${bd.magLat}° 且頭頂 OVATION 為 ${ovStr}%，高緯太陽風訊號會隨距離遞減；晴空 ${bd.skyScore}%。`,
          `At ${bd.magLat}° mag lat with overhead OVATION at ${ovStr}%, poleward storm surges scale smoothly with distance; sky is ${bd.skyScore}% clear.`);
      } else {
        bKey = 'quiet-aurora';
        bLabel = tx(L, 'eng.expQuietLbl', null, '極光活動偏弱', 'Low activity');
        bHeadline = isGoodCond
          ? tx(L, 'eng.expQuietHlGood', { aur: bd.auroraScore, kp: kpStr, ov: ovStr },
              `目前條件不錯，但主要受限於地磁活動偏弱：極光活動僅 ${bd.auroraScore}/100（Kp ${kpStr}、OVATION ${ovStr}%）。`,
              `Conditions are good, though geomagnetic activity is currently quiet (aurora ${bd.auroraScore}/100, Kp ${kpStr}, OVATION ${ovStr}%).`)
          : tx(L, 'eng.expQuietHlLow', { aur: bd.auroraScore, kp: kpStr, ov: ovStr },
              `目前主要受限於地磁活動偏弱：極光活動僅 ${bd.auroraScore}/100（Kp ${kpStr}、OVATION ${ovStr}%）。`,
              `Geomagnetic activity is currently quiet (aurora ${bd.auroraScore}/100, Kp ${kpStr}, OVATION ${ovStr}%).`);
        bDetail = tx(L, 'eng.expQuietDet', { sky: bd.skyScore, darkF: darkFactorPct, boost: boostSuffix },
          `天空與暗度條件相對足夠（晴空 ${bd.skyScore}%、夜空暗度 ${darkFactorPct}%）${boostSuffix}，等待太陽風 Bz 轉南或副磁暴觸發。`,
          `Sky & darkness are comparatively favorable (${bd.skyScore}% clear, darkness ${darkFactorPct}%)${boostSuffix}; waiting for southward Bz or a substorm.`);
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
    'latitude-gate': tx(L, 'eng.confHigh', null, '可信度：高', 'Confidence: high'),
    'obs-calibrated': tx(L, 'eng.confObsCal', null, '可信度：中 · 已參照當地實測', 'Confidence: medium · local obs adjusted'),
    'model-diverge': tx(L, 'eng.confModelDiv', null, '可信度：低 · 雲量預報分歧', 'Confidence: low · models disagree'),
    'noaa-offline': noaaBlind
      ? tx(L, 'eng.confNoaaLow', null, '可信度：低 · NOAA 離線', 'Confidence: low · NOAA offline')
      : tx(L, 'eng.confNoaaMed', null, '可信度：中 · NOAA 離線', 'Confidence: medium · NOAA offline'),
    'sat-lag': tx(L, 'eng.confSatLag', null, '可信度：中 · 衛星資料延遲', 'Confidence: medium · satellite delay'),
    'fast-clouds': tx(L, 'eng.confFastClouds', null, '可信度：中 · 雲層變化快', 'Confidence: medium · fast clouds'),
    'cloud-spread': tx(L, 'eng.confCloudSpread', null, '可信度：中 · 預報略有差異', 'Confidence: medium · models differ'),
    'single-model': tx(L, 'eng.confSingleModel', null, '可信度：中 · 單一氣象模型', 'Confidence: medium · single model'),
    'consensus-high': tx(L, 'eng.confHigh', null, '可信度：高', 'Confidence: high')
  };

  const lagStr = Number.isFinite(noaaLagMin) ? Math.round(noaaLagMin) : '--';
  const spanStr = Number.isFinite(span3h) ? span3h : '--';
  const ccDiff = cloudConsensus ? cloudConsensus.diffPct : null;
  const ccMet = cloudConsensus ? cloudConsensus.metAvg3h : null;
  const ccOm = cloudConsensus ? cloudConsensus.omAvg3h : null;

  const ccN = Number(cloudConsensus?.modelCount) >= 3 ? Number(cloudConsensus.modelCount) : 2;
  const pairLbl = usedMet
    ? tx(L, 'eng.modelPairMet', null, 'MET Norway 2.5 km 與 Open-Meteo', 'MET Norway 2.5 km & Open-Meteo')
    : (ccN >= 3
        ? tx(L, 'eng.modelPairN', { n: ccN }, `${ccN} 個氣象中心`, `${ccN} weather models`)
        : tx(L, 'eng.modelPairDual', null, '雙氣象模型', 'Dual weather models'));
  const m1Lbl = usedMet ? 'MET Norway 2.5 km'
    : (ccN >= 3 ? tx(L, 'eng.modelClearest', null, '最晴模型', 'Clearest model') : tx(L, 'eng.modelPrimary', null, '主氣象模型', 'Primary model'));
  const m2Lbl = usedMet ? 'Open-Meteo'
    : (ccN >= 3 ? tx(L, 'eng.modelCloudiest', null, '最陰模型', 'Cloudiest model') : tx(L, 'eng.modelSecondary', null, '對照模型', 'Secondary model'));

  const reasonDetail = (key) => {
    if (key === 'latitude-gate') {
      return tx(L, 'eng.reasonLatGate', null,
        '可信度高：此地受地磁緯度與極光帶幾何限制，結果具高度確定性。',
        'High confidence: score is governed by deterministic geomagnetic latitude and oval geometry.');
    }
    if (key === 'model-diverge') {
      return metarCalibrated
        ? tx(L, 'eng.reasonDivCal', { m1: m1Lbl, c1: ccMet, m2: m2Lbl, c2: ccOm, diff: ccDiff },
            `${m1Lbl}（3h 均雲 ${ccMet}%）${padLatinInZh('與', m2Lbl)}（${ccOm}%）分歧達 ${ccDiff}%（≥ 35% 門檻），短時雲量已參照鄰近氣象站即時實測修正。`,
            `${m1Lbl} (${ccMet}% 3h avg cloud) and ${m2Lbl} (${ccOm}%) diverge by ${ccDiff}% (≥ 35% threshold); short-term clouds adjusted with nearby live weather-station observations.`)
        : tx(L, 'eng.reasonDivRaw', { m1: m1Lbl, c1: ccMet, m2: m2Lbl, c2: ccOm, diff: ccDiff },
            `${m1Lbl}（3h 均雲 ${ccMet}%）${padLatinInZh('與', m2Lbl)}（${ccOm}%）分歧達 ${ccDiff}%（≥ 35% 門檻），請以實際抬頭或動態雲圖為準。`,
            `${m1Lbl} (${ccMet}% 3h avg cloud) and ${m2Lbl} (${ccOm}%) diverge by ${ccDiff}% (≥ 35% threshold); check the sky or cloud map.`);
    }
    if (key === 'noaa-offline') {
      return tx(L, 'eng.reasonNoaaOff', null,
        'NOAA 太空天氣連線異常，極光指數暫無法取得完整即時衛星觀測。',
        'NOAA space-weather feed is offline; aurora scoring lacks full live satellite telemetry.');
    }
    if (key === 'sat-lag') {
      return tx(L, 'eng.reasonSatLag', { lag: lagStr },
        `NOAA L1 衛星磁場資料延遲 ${lagStr} 分鐘（> 45 分鐘門檻），突發 Bz 轉南或衝擊波可能尚未反映。`,
        `NOAA L1 satellite telemetry lags by ${lagStr} min (> 45 min threshold); sudden southward Bz or shocks may not be reflected yet.`);
    }
    if (key === 'fast-clouds') {
      return tx(L, 'eng.reasonFastClouds', { span: spanStr },
        `未來 3 小時雲量起伏達 ${spanStr}%（≥ 45% 門檻），雲團移動迅速，晴空空檔時間點可能提前或延後。`,
        `3-hour cloud cover swings by ${spanStr}% (≥ 45% threshold); fast-moving cloud decks can shift clear-window timing.`);
    }
    if (key === 'cloud-spread') {
      return tx(L, 'eng.reasonCloudSpread', { m1: m1Lbl, c1: ccMet, m2: m2Lbl, c2: ccOm, diff: ccDiff },
        `${m1Lbl}（${ccMet}%）${padLatinInZh('與', m2Lbl)}（${ccOm}%）3 小時雲量相差 ${ccDiff}%（20–34% 區間），局部雲縫存在不確定性。`,
        `${m1Lbl} (${ccMet}%) and ${m2Lbl} (${ccOm}%) differ by ${ccDiff}% over the next 3h (20–34% spread), adding local cloud uncertainty.`);
    }
    if (key === 'single-model') {
      return tx(L, 'eng.reasonSingleModel', null,
        '目前僅取得單一氣象模型雲量，缺少雙模型交叉驗證。',
        'Single-model cloud forecast without dual-model cross-check.');
    }
    if (cloudConsensus) {
      return tx(L, 'eng.reasonHighConsensus', { lag: lagStr, pair: pairLbl, diff: ccDiff, span: spanStr },
        `可信度高：NOAA 衛星即時同步（延遲 ${lagStr} 分鐘）、${pairLbl} 3h 雲量僅差 ${ccDiff}%（< 20%），且雲層穩定（3h 變幅 ${spanStr}%）。`,
        `High confidence: NOAA telemetry is live (${lagStr} min lag), ${pairLbl} 3h cloud spread is ${ccDiff}% (< 20%), and clouds are steady (${spanStr}% 3h swing).`);
    }
    return tx(L, 'eng.reasonHighMet', { lag: lagStr, span: spanStr },
      `可信度高：NOAA 衛星即時同步（延遲 ${lagStr} 分鐘），採用挪威官方 2.5 km 分層雲量（3h 變幅 ${spanStr}%）。`,
      `High confidence: NOAA telemetry is live (${lagStr} min lag) with MET Norway 2.5 km clouds (${spanStr}% 3h swing).`);
  };

  const confDetails = reasons.map(reasonDetail);
  const confHeadline = confDetails[0];

  const formulaText = statusTier === 'gated'
    ? `${bLabel} → 0`
    : `${skyF} × ${bd.auroraScore} × ${darkF} = ${sc.total}`;

  return {
    score: {
      total: sc.total,
      grade: tGrade(sc.grade, L),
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
      label: confLevel === 'high'
        ? tx(L, 'eng.confLvlHigh', null, '高', 'High')
        : (confLevel === 'low' ? tx(L, 'eng.confLvlLow', null, '低', 'Low') : tx(L, 'eng.confLvlMed', null, '中', 'Medium')),
      badgeText: confBadgeMap[primaryReason] || tx(L, 'eng.confMed', null, '可信度：中', 'Confidence: medium'),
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
      title: tx(L, 'eng.discTitle', null, '預報限制', 'Forecast limits'),
      items: [
        {
          key: 'fjord-clouds',
          text: tx(L, 'eng.discFjord', null,
            '北歐峽灣與沿海地形雲量誤差約 ±15–25%：即使採用 2.5 km 高解析模式，山谷地形雲與海霧仍可能快速生消，雙模型分歧時請搭配實拍雲況。',
            'Nordic fjord & coastal cloud error (±15–25%): even 2.5 km models struggle with steep-terrain stratus and coastal fog; check the sky or nearby webcams when models diverge.')
        },
        {
          key: 'substorm-timing',
          text: tx(L, 'eng.discSubstorm', null,
            '副磁暴爆發具隨機性：磁尾累積能量可在 5–15 分鐘內突然釋放或短暫停歇，即使太陽風條件相近，爆發精準時刻仍無法提前定點預測。',
            'Stochastic substorm timing: stored magnetotail energy can trigger a bright outburst within 5–15 min, or stall, making exact onset timing inherently unpredictable.')
        },
        {
          key: 'local-site',
          text: tx(L, 'eng.discLocalSite', null,
            '未計入當地光害與遮蔽：指數假設開闊暗空地平線；市區路燈、建築、山脈遮擋及低空霧氣均會明顯降低肉眼可見度。',
            'Local light pollution & horizon: the score assumes an unobstructed dark-sky horizon; city lights, mountains, and local mist directly reduce naked-eye visibility.')
        }
      ]
    }
  };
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
  const L = resolveLang(lang ?? getLang(), 'zh');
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
  const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const enlilHours = Array.isArray(enlilForecast?.hourly) ? enlilForecast.hourly : [];

  return [0, 1, 2].map(offset => {
    const key = addDays(startNightIso, offset);
    const [ky, km, kd] = key.split('-').map(Number);
    const wd = new Date(Date.UTC(ky, km - 1, kd)).getUTCDay();
    // Mainstream weather convention: "Tonight", then weekday names; date as a secondary line
    // (ZH/JA/KO/zh-Hans use clean M/D inside the 62px col; EN uses unambiguous "26 Nov")
    const dayLabel = offset === 0 ? tx(L, 'eng.tonight', null, '今晚', 'Tonight') : tWeekday(wd, L);
    const dateLabel = L === 'en' ? `${kd} ${MON_EN[km - 1]}` : `${km}/${kd}`;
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
    if (enlilCme) enlilTag = `CME ~${enlilMaxSpeed} km/s`;
    else if (enlilMaxSpeed >= 550) enlilTag = tx(L, 'eng.enlilFastSw', { spd: enlilMaxSpeed }, `高速風 ${enlilMaxSpeed} km/s`, `Fast SW ${enlilMaxSpeed} km/s`);
    else if (enlilMaxDensity >= 15) enlilTag = tx(L, 'eng.enlilShock', { den: Math.round(enlilMaxDensity) }, `高密度 ${Math.round(enlilMaxDensity)} p/cc`, `Shock ${Math.round(enlilMaxDensity)} p/cc`);

    let bestNightScore = 0;
    let scoreAvailable = false;
    let tone = '', badge = '', badgeColor = 'var(--muted)';
    if (absMag < 32) {
      badge = term(TERMS.status.outOfZone, L); badgeColor = '#8ea6c4';
    } else if (pts.length > 0 && darkPts.length === 0) {
      badge = term(TERMS.status.tooBright, L); badgeColor = '#66bdff';
    } else if (maxKp === null && bestClear === null) {
      badge = term(TERMS.status.updating, L); badgeColor = '#8ea6c4';
    } else if (maxKp !== null && neededKpMidnight >= 2.5 && (effMaxKp + 1.8) < neededKpMidnight) {
      badge = tx(L, 'eng.needsKpBadge', { kp: neededKpMidnight }, `需 Kp ${neededKpMidnight}`, `Needs Kp ${neededKpMidnight}`); badgeColor = '#8ea6c4';
    } else if (maxKp === null && neededKpMidnight >= 2.5) {
      badge = term(TERMS.status.updating, L); badgeColor = '#8ea6c4';
    } else if (bestClear === null) {
      badge = gScale >= 1
        ? tx(L, 'eng.stormGBadge', { g: gScale }, `地磁暴 G${gScale}`, `Storm G${gScale}`)
        : term(TERMS.status.updating, L);
      badgeColor = gScale >= 1 ? '#ffcf5c' : '#8ea6c4';
    } else {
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
      const peakCloudMismatch = Boolean(
        bestNightScore < 18 && bestClear !== null && bestClear >= 45 &&
        effMaxKp >= 3.0 && kpPeakClear !== null && kpPeakClear < 30 && (bestClear - kpPeakClear) >= 25
      );
      if (bestNightScore >= 65) {
        tone = 'good'; badge = term(TERMS.tier.excellent, L); badgeColor = '#34f0b0';
      } else if (bestNightScore >= 40) {
        tone = 'good'; badge = term(TERMS.tier.good, L); badgeColor = '#25b88a';
      } else if (bestNightScore >= 18) {
        tone = 'warn'; badge = term(TERMS.tier.fair, L); badgeColor = '#f4c350';
      } else if (peakCloudMismatch) {
        badge = tx(L, 'eng.cloudyAtPeak', null, '強極光時雲厚', 'Cloudy at peak'); badgeColor = '#8b94a5';
      } else if (bestClear < 35) {
        badge = term(TERMS.status.cloudy, L); badgeColor = '#8b94a5';
      } else {
        badge = term(TERMS.tier.low, L); badgeColor = '#8b94a5';
      }
      scoreAvailable = true;
      return { key, label, dayLabel, dateLabel, bestClear, peakClear, peakKp, kpPeakClear, peakCloudMismatch, clearDarkHrs, bestNightScore, bestWindow, scoreAvailable, maxKp: maxKp ?? 0, kpAvailable: maxKp !== null, gScale, darkCount: darkPts.length, tone, badge, badgeColor, enlilTag, enlilMaxSpeed };
    }
    return { key, label, dayLabel, dateLabel, bestClear, peakClear: null, peakKp: null, kpPeakClear: null, peakCloudMismatch: false, clearDarkHrs, bestNightScore, bestWindow: '', scoreAvailable, maxKp: maxKp ?? 0, kpAvailable: maxKp !== null, gScale, darkCount: darkPts.length, tone, badge, badgeColor, enlilTag, enlilMaxSpeed };
  });
}

export function evaluateVerdict({ lat = 69.97, lon = 23.27, bestDark, kp, mlt = null, effMoonPct = 0, scoreObj, lang } = {}) {
  const L = resolveLang(lang ?? getLang(), 'zh');
  if (!scoreObj || typeof scoreObj !== 'object') {
    return {
      kicker: term(TERMS.status.updating, L),
      title: tx(L, 'eng.verdictLoadingTitle', null, '正在讀取最新天空與太空天氣…', 'Loading live sky and space weather…'),
      lead: tx(L, 'eng.verdictLoadingLead', null, '等待氣象與太空天氣資料。', 'Waiting for forecast data.')
    };
  }
  const geom = computeViewingGeometry({ lat, lon, kp: Math.max(kp ?? 0, scoreObj?.effKp ?? 0), mlt, lang: L });
  const modeInfo = classifyViewingMode({ scoreObj, geom, effMoonPct, lang: L });
  const lookCue = geom.mode !== 'below'
    ? tx(L, 'eng.verdictLookShort', { text: geom.shortText }, `${geom.shortText}。`, `Look: ${geom.shortText}.`)
    : tx(L, 'eng.verdictLookOpen', { dir: geom.direction }, `建議朝${geom.direction}開闊處觀察。`, `Face ${geom.direction} with an open horizon.`);
  const visSuffix = modeInfo.text
    ? tx(L, 'eng.verdictVisSuffix', { text: modeInfo.text }, `${modeInfo.text}。`, ` ${modeInfo.text}.`)
    : '';

  if (scoreObj.outOfZone === 'low-lat') {
    return {
      kicker: term(TERMS.status.outOfZone, L),
      title: tx(L, 'eng.verdictOutZoneTitle', null, '此地不在極光帶內，請切換高緯度地區', 'Outside the auroral zone'),
      lead: tx(L, 'eng.verdictOutZoneLead', { mag: scoreObj.magLat },
        `地磁緯度 ${scoreObj.magLat}°（極光主要出現在 60° 以上），點上方地名可切換北歐或全球極光熱點。`,
        `Geomagnetic latitude here is ${scoreObj.magLat}° (auroras primarily occur above 60°). Tap the location name above to switch.`)
    };
  }
  if (scoreObj.outOfZone === 'need-storm') {
    const isNorth = lat >= 0;
    const kpStr = Number.isFinite(kp) ? kp.toFixed(1) : '--';
    return {
      kicker: term(TERMS.status.needsStorm, L),
      title: isNorth
        ? tx(L, 'eng.verdictOvalNorthTitle', null, '目前極光帶集中在更北邊高緯度', 'Auroral oval is currently further north')
        : tx(L, 'eng.verdictOvalSouthTitle', null, '目前極光帶集中在更南邊高緯度', 'Auroral oval is currently further south'),
      lead: tx(L, 'eng.verdictNeedStormLead', { mag: scoreObj.magLat, need: scoreObj.neededKp, kp: kpStr },
        `此地（地磁 ${scoreObj.magLat}°）通常需較強地磁活動 Kp ≥ ${scoreObj.neededKp} 才有機會觀測，目前全球 Kp 為 ${kpStr}。`,
        `At ${scoreObj.magLat}° mag latitude, stronger activity (Kp ≥ ${scoreObj.neededKp}) is usually needed. Current Kp is ${kpStr}.`)
    };
  }
  if (scoreObj.isTooBright) {
    return {
      kicker: term(TERMS.status.tooBright, L),
      title: tx(L, 'eng.verdictBrightTitle', null, '目前天色過亮，無法觀測極光', 'Sky is too bright for aurora viewing'),
      lead: bestDark
        ? tx(L, 'eng.verdictBrightLeadBest', { time: bestDark.time, clear: bestDark.clear },
            `天黑後最佳時段在 ${bestDark.time}（晴空率 ${bestDark.clear}%），天黑後再查看。`,
            `Best dark-sky window tonight: ${bestDark.time} (${bestDark.clear}% clear). Check back after dark.`)
        : tx(L, 'eng.verdictBrightLeadPlain', null, '天黑後再查看。', 'Check back after dark.')
    };
  }
  if (scoreObj.total >= 65) {
    return {
      kicker: term(TERMS.tier.excellent, L),
      title: tx(L, 'eng.verdictExcTitle', null, '晴空且極光活躍，現在最適合出門', 'Clear skies and active aurora. Head out now'),
      lead: `${lookCue}${visSuffix}`
    };
  }
  if (scoreObj.total >= 40) {
    return {
      kicker: term(TERMS.tier.good, L),
      title: tx(L, 'eng.verdictGoodTitle', null, '條件不錯，建議穿暖前往暗處觀測', 'Favorable viewing conditions, worth heading out'),
      lead: `${lookCue}${visSuffix}`
    };
  }
  if (scoreObj.total >= 18) {
    return {
      kicker: term(TERMS.tier.fair, L),
      title: scoreObj.skyScore >= 55
        ? tx(L, 'eng.verdictFairClearTitle', null, '天空偏晴，可留意極光動態', 'Clear skies, worth keeping watch')
        : tx(L, 'eng.verdictFairGapTitle', null, '雲層出現空檔，可留意天空變化', 'Cloud gaps opening, watch the sky'),
      lead: `${lookCue}${visSuffix}`
    };
  }
  const dirTail = (L === 'zh' && geom.direction.endsWith('°')) ? `${geom.direction} ` : geom.direction;
  if (scoreObj.grade === '🌅 暮光漸暗') {
    return {
      kicker: tx(L, 'eng.verdictTwActiveKick', null, '暮光漸暗 · 極光活躍', 'Twilight · active'),
      title: tx(L, 'eng.verdictTwActiveTitle', null, '極光能量強勁，天色全暗後有望立即現身', 'Strong aurora active; visibility rising as sky darkens'),
      lead: tx(L, 'eng.verdictTwActiveLead', { dir: dirTail, vis: visSuffix },
        `目前處於暮光過渡期，建議提前朝${dirTail}就位等候。${visSuffix}`,
        `Geomagnetic activity is strong now; watch ${geom.direction} as twilight deepens.${visSuffix}`)
    };
  }
  if (scoreObj.grade === '⚡ 雲縫極光') {
    return {
      kicker: term(TERMS.status.cloudGaps, L),
      title: tx(L, 'eng.verdictGapTitle', null, '極光能量強勁，雲縫間有機會閃現綠光', 'Strong aurora; watch cloud gaps or drive to clear skies'),
      lead: tx(L, 'eng.verdictGapLead', { dir: dirTail },
        `可留意${dirTail}雲隙或開啟「找晴空」尋找附近晴朗路段。`,
        `Bright aurora can show through cloud gaps toward ${geom.direction}. Try Find clear skies for clearer roads.`)
    };
  }
  if (scoreObj.auroraScore >= 55 && scoreObj.skyScore < 35) {
    return {
      kicker: tx(L, 'eng.verdictActCloudKick', null, '極光活躍 · 雲厚', 'Active · cloudy'),
      title: tx(L, 'eng.verdictActCloudTitle', null, '極光能量充足，但目前受厚雲遮蔽', 'Strong aurora above, blocked by clouds'),
      lead: tx(L, 'eng.verdictActCloudLead', null,
        '太陽風活躍中，可透過「找晴空」或「觀測地圖」尋找周邊晴朗區域。',
        'Solar wind is active; try Find clear skies or Sky & maps for nearby clear skies.')
    };
  }
  if (scoreObj.skyScore >= 55) {
    return {
      kicker: term(TERMS.status.lowActivity, L),
      title: tx(L, 'eng.verdictQuietTitle', null, '夜空晴朗，目前地磁活動偏弱', 'Clear dark skies, geomagnetic activity is quiet'),
      lead: tx(L, 'eng.verdictQuietLead', { dir: dirTail, vis: visSuffix },
        `朝${dirTail}能見度良好，可開啟「待機模式」等候活動增強。${visSuffix}`,
        `Good visibility toward ${geom.direction}. Keep Standby mode open for sudden bursts.${visSuffix}`)
    };
  }
  return {
    kicker: term(TERMS.status.cloudy, L),
    title: tx(L, 'eng.verdictCloudyTitle', null, '目前雲層偏厚，暫時不易觀測', 'Heavy cloud cover, low chance right now'),
    lead: bestDark && bestDark.block <= 45
      ? tx(L, 'eng.verdictCloudyLeadThin', { time: bestDark.time, clear: bestDark.clear },
          `預計 ${bestDark.time} 雲層較有機會散開（晴空率 ${bestDark.clear}%），屆時再觀察。`,
          `Clouds are expected to thin around ${bestDark.time} (${bestDark.clear}% clear). Check back later.`)
      : tx(L, 'eng.verdictCloudyLeadDense', null,
          '目前雲量偏高，建議先休息或透過「找晴空」查看周邊有沒有晴空空檔。',
          'Dense clouds right now; try Find clear skies or check back later.')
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
  const coupledShock = Boolean(
    bal?.shockActive &&
    !(Number.isFinite(bal?.nextBz) && bal.nextBz > 1.5 && (scNext?.auroraScore ?? sc.auroraScore ?? 0) < 30)
  );
  return Boolean(
    (sc.total ?? 0) >= 40 ||
    (sc.auroraScore ?? 0) >= 30 ||
    (scNext && !scNext.isTooBright && !scNext.outOfZone && (scNext.auroraScore ?? 0) >= 40) ||
    coupledShock || goesSub?.active || fmiMag?.active
  );
}

export function synthesizeTonightAction({
  lat = 69.97, lon = 23.27, sc, scNext = null, bal = null, goesSub = null, fmiMag = null,
  substormPhase = null, bestDark = null, dirResults = null, nights3 = null, darkWin = null,
  kp = null, mlt = null, effMoonPct = 0, compassOpts = null, nowHour = null, travelMode = 'car',
  nowDate = null, timeZone = null, lang
} = {}) {
  const L = resolveLang(lang ?? getLang(), 'zh');
  const base = evaluateVerdict({ lat, lon, bestDark, kp, mlt, effMoonPct, scoreObj: sc, lang: L });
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
    if (sc.outOfZone === 'need-storm' && Array.isArray(nights3) && nights3.length && Number.isFinite(sc.neededKp)) {
      const avail = nights3.filter(n => n && n.kpAvailable && Number.isFinite(n.maxKp));
      const stormHit = avail.find(n => n.maxKp >= sc.neededKp);
      if (stormHit) {
        const extra = tx(L, 'eng.actNeedStormHit', { kp: stormHit.maxKp.toFixed(1), label: stormHit.label, badge: stormHit.badge },
          `預報顯示${stormHit.label}地磁有望達 Kp ${stormHit.maxKp.toFixed(1)}（${stormHit.badge}），屆時值得留意。`,
          ` NOAA forecasts up to Kp ${stormHit.maxKp.toFixed(1)} on ${stormHit.label} (${stormHit.badge}), worth watching then.`);
        lead = `${lead}${extra}`;
      } else if (avail.length >= 2) {
        const peak3Kp = Math.max(...avail.map(n => n.maxKp));
        if (peak3Kp < sc.neededKp) {
          const extra = tx(L, 'eng.actNeedStormNone', { need: sc.neededKp, peak: peak3Kp.toFixed(1) },
            `未來 3 晚預報最高僅 Kp ${peak3Kp.toFixed(1)}，暫無需為極光熬夜。`,
            ` Next 3 nights stay below Kp ${sc.neededKp} (peak Kp ${peak3Kp.toFixed(1)}), so no need to stay up.`);
          lead = `${lead}${extra}`;
        }
      }
    }
    return { ...base, lead, actionType: 'low-lat', auroraWorthDriving: false, ctaView: null, ctaLabel: '' };
  }

  const fmtDur = (mins) => {
    if (!Number.isFinite(mins) || mins <= 0) return '';
    const h = Math.floor(mins / 60), m = mins % 60;
    if (h > 0 && m > 0) return tx(L, 'eng.durHM', { h, m }, `${h} 小時 ${m} 分鐘`, `${h}h ${m}m`);
    if (h > 0) return tx(L, 'eng.durH', { h }, `${h} 小時`, `${h}h`);
    return tx(L, 'eng.durM', { m }, `${m} 分鐘`, `${m}m`);
  };

  // 1. Daylight / Twilight wait with exact dark-window countdown & daytime peak-hour planning cue
  if (sc.isTooBright) {
    let lead = base.lead;
    if (darkWin?.state === 'midnight-sun') {
      lead = lat >= 0
        ? tx(L, 'eng.actMidnightSunN', null,
            '目前處於極晝期間，24 小時天色皆過亮，北極圈約 8 月底起恢復暗夜；此時南半球（如紐西蘭皇后鎮、澳洲荷巴特）正值極光季。',
            'Midnight sun season: skies stay too bright around the clock until late August. Southern Hemisphere hubs (Queenstown, Hobart) are in dark winter season now.')
        : tx(L, 'eng.actMidnightSunS', null,
            '目前處於南極極晝期間，24 小時天色皆過亮；此時北半球極光帶正值觀測旺季。',
            'Antarctic midnight sun: skies stay too bright around the clock. Northern Hemisphere aurora hubs are in winter dark season now.');
    } else if (darkWin?.state === 'twilight-wait' && darkWin.nextDarkHM) {
      const inTxt = fmtDur(darkWin.darkInMin);
      const nowClear = sc.skyScore >= 70;
      const nowPartly = sc.skyScore >= 50;
      const nightClear = Boolean(bestDark && bestDark.clear >= 65);
      const nightPartly = Boolean(bestDark && (bestDark.clear >= 50 || (bestDark.score ?? 0) >= 35));
      const nightWeakAur = Boolean(bestDark && (bestDark.score ?? 0) < 25);
      const peakTag = (bestDark?.time && nightPartly)
        ? tx(L, 'eng.actDayPeakTag', { time: bestDark.time }, `（最佳約 ${bestDark.time}）`, ` (best around ${bestDark.time})`)
        : '';
      let cue;
      if (nowClear && nightClear) {
        cue = nightWeakAur
          ? tx(L, 'eng.actDayClearWeak', { peak: peakTag }, `今晚維持晴朗，極光偏弱${peakTag}`, `clear skies tonight, faint aurora${peakTag}`)
          : tx(L, 'eng.actDayClear', { peak: peakTag }, `今晚預估維持晴朗${peakTag}`, `clear skies expected tonight${peakTag}`);
      } else if (nowPartly && nightPartly) {
        cue = tx(L, 'eng.actDayPartly', { peak: peakTag }, `今晚預估偏晴${peakTag}`, `partly clear tonight${peakTag}`);
      } else if (!nowPartly && nightPartly) {
        cue = tx(L, 'eng.actDayClearing', { peak: peakTag }, `今晚有望放晴${peakTag}`, `clearer skies expected tonight${peakTag}`);
      } else if (bestDark && bestDark.clear < 25) {
        cue = tx(L, 'eng.actDayCloudy', null, '今晚普遍多雲', 'mostly cloudy tonight');
      } else {
        cue = tx(L, 'eng.actDayCheckDusk', null, '入夜後再看雲況', 'check clouds after dusk');
      }
      const inClause = inTxt
        ? tx(L, 'eng.actDayInClause', { dur: inTxt }, `（約 ${inTxt}後）`, ` (in ${inTxt})`)
        : '';
      lead = tx(L, 'eng.actDayLead', { time: darkWin.nextDarkHM, inClause, cue },
        `${darkWin.nextDarkHM} 天黑${inClause}，${cue}。`,
        `Dark at ${darkWin.nextDarkHM}${inClause} · ${cue}.`);
    }
    return { ...base, lead, actionType: 'daylight', auroraWorthDriving: false, ctaView: null, ctaLabel: '' };
  }

  const auroraWorthDriving = isAuroraWorthViewing({ sc, scNext, bal, goesSub, fmiMag });

  // 2. GO NOW + extreme cold / ice-fog practical safety
  if (sc.total >= 40 || ((goesSub?.active || fmiMag?.active) && sc.skyScore >= 25 && sc.total >= 18)) {
    let lead = base.lead;
    let safetyCue = '';
    const wc = Number(nowHour?.windChill);
    if (Number.isFinite(wc) && wc <= -20) {
      safetyCue = tx(L, 'eng.actFrostbite', { wc: Math.round(wc) },
        `體感約 ${Math.round(wc)}°C，注意防凍與手機電池保溫。`,
        `Feels like ${Math.round(wc)}°C: dress for frostbite and keep your phone battery warm.`);
      lead += (L === 'en' || L === 'ko') ? ` ${safetyCue}` : safetyCue;
    } else if (nowHour?.iceFogRisk) {
      safetyCue = tx(L, 'eng.actIceFog', null,
        '留意低溫冰霧可能影響能見度與路面結霜。',
        'Watch for freezing ice fog affecting visibility and icy roads.');
      lead += (L === 'en' || L === 'ko') ? ` ${safetyCue}` : safetyCue;
    }
    return { ...base, lead, safetyCue, actionType: 'go', auroraWorthDriving, ctaView: null, ctaLabel: '' };
  }

  // 3. DRIVE (overcast locally, aurora actually active/incoming, AND 360° Radar finds a safe clear corridor)
  const isFootMode = travelMode === 'foot';
  const comp = Array.isArray(dirResults) && dirResults.length >= 2
    ? summarizeCompass(dirResults, L, isFootMode ? { ...(compassOpts || {}), travelMode: 'car' } : compassOpts)
    : null;
  if (sc.skyScore < 45 && auroraWorthDriving && comp && comp.good && comp.bestKey && comp.bestKey !== 'here') {
    const dest = dirResults.find(d => d && d.key === comp.bestKey);
    const roadKm = (dest && Number.isFinite(dest.roadKm)) ? dest.roadKm : ((dest && Number.isFinite(dest.distKm)) ? dest.distKm : null);
    const distTag = roadKm !== null
      ? (dest?.isGeneric
          ? tx(L, 'eng.distStraight', { km: roadKm }, `（直線約 ${roadKm} km）`, ` (~${roadKm} km straight-line)`)
          : tx(L, 'eng.distRoad', { km: roadKm }, `（公路約 ${roadKm} km）`, ` (~${roadKm} km road)`))
      : '';
    const dirName = tDirLabel(dest || comp.bestKey, L);
    const diffVsNow = Math.max(1, comp.bestClear - Math.round(sc.skyScore));
    const roadlessRegion = getRoadlessRegion(lat, lon);
    if (isFootMode && !roadlessRegion) {
      const kmTxt = roadKm !== null
        ? tx(L, 'eng.kmAway', { km: roadKm }, `約 ${roadKm} km 外`, `~${roadKm} km away`)
        : tx(L, 'eng.outsideWalk', null, '較遠處', 'outside walking distance');
      const footLead = (bestDark && bestDark.clear >= 55 && bestDark.time)
        ? tx(L, 'eng.actFootClearLater', { time: bestDark.time, clear: bestDark.clear },
            `預計 ${bestDark.time} 原地有望轉晴（${bestDark.clear}%），無車建議先在原地等雲縫或洽當地追光團。`,
            `Local skies may clear around ${bestDark.time} (${bestDark.clear}% clear). On foot, stay local for cloud gaps or consider a local guided tour.`)
        : tx(L, 'eng.actFootNearby', { dir: dirName, km: kmTxt, clear: comp.bestClear },
            `周邊晴空在「${dirName}」（${kmTxt}，晴空率 ${comp.bestClear}%）；無車建議就近避開路燈留意雲縫，或洽當地追光團。`,
            `Clearer skies sit around ${dirName} (${kmTxt}, ${comp.bestClear}% clear). On foot, stay local away from streetlights for cloud gaps or join a local tour.`);
      return {
        ...base,
        title: tx(L, 'eng.actFootTitle', null, '高空極光活躍，無車建議原地守雲縫或跟團', 'Aurora active above: stay local or join a tour'),
        lead: footLead,
        preserveCue: true,
        actionType: 'wait', auroraWorthDriving, ctaView: 'dir', ctaLabel: `${term(TERMS.nav.findClear, L)} →`
      };
    }
    const rlVars = { dir: dirName, dist: distTag, clear: comp.bestClear, diff: diffVsNow };
    const roadlessLeadMap = {
      svalbard: tx(L, 'eng.actRoadlessSvalbard', rlVars,
        `「${dirName}」${distTag}晴空率 ${comp.bestClear}%（比原地高 ${diffVsNow}%），斯瓦巴無跨鎮公路且鎮外有北極熊警戒區，請留鎮內或由持槍嚮導陪同。`,
        `${dirName}${distTag} is ${comp.bestClear}% clear (${diffVsNow}% clearer), but Svalbard has no inter-town roads and polar bear boundaries outside town. Stay in town or go with a licensed bear-guard guide.`),
      greenland: tx(L, 'eng.actRoadlessGreenland', rlVars,
        `「${dirName}」${distTag}晴空率 ${comp.bestClear}%（比原地高 ${diffVsNow}%），格陵蘭無跨鎮公路，請留鎮內暗處或由當地船隻／嚮導帶領。`,
        `${dirName}${distTag} is ${comp.bestClear}% clear (${diffVsNow}% clearer), but Greenland has no inter-town roads. Watch from dark spots in town or join a licensed local guide.`),
      churchill: tx(L, 'eng.actRoadlessChurchill', rlVars,
        `「${dirName}」${distTag}晴空率 ${comp.bestClear}%（比原地高 ${diffVsNow}%），邱吉爾無聯外公路且為北極熊活動區，請留鎮內安全處或隨專業極地車嚮導外出。`,
        `${dirName}${distTag} is ${comp.bestClear}% clear (${diffVsNow}% clearer), but Churchill has no highway out and active polar bear zones. Stay in safe town areas or join a licensed tundra guide.`),
      'stewart-island': tx(L, 'eng.actRoadlessStewart', rlVars,
        `「${dirName}」${distTag}晴空率 ${comp.bestClear}%（比原地高 ${diffVsNow}%），史都華島公路範圍有限，建議在歐本鎮周邊暗處海灘或步道守候。`,
        `${dirName}${distTag} is ${comp.bestClear}% clear (${diffVsNow}% clearer), but Stewart Island has limited roads. Watch locally from dark beaches near Oban.`)
    };
    const title = roadlessRegion
      ? tx(L, 'eng.actRoadlessTitle', null, '高空極光活躍，周邊有晴空（當地無跨鎮公路）', 'Aurora active: clearer skies nearby (local guide only)')
      : (sc.auroraScore >= 50
          ? tx(L, 'eng.actDriveStrongTitle', null, '頭頂極光活躍，建議自駕或跟團找雲縫', 'Aurora active above: drive or join a tour to clear skies')
          : tx(L, 'eng.actDriveClearTitle', null, '原地雲層偏厚，周邊有晴空可轉移', 'Cloudy here: clearer skies nearby'));
    const lead = roadlessRegion
      ? roadlessLeadMap[roadlessRegion]
      : tx(L, 'eng.actDriveLead', rlVars,
          `「${dirName}」${distTag}未來 3 小時晴空率 ${comp.bestClear}%（比原地高 ${diffVsNow}%），出發前請先確認路況。`,
          `${dirName}${distTag} is ${comp.bestClear}% clear (${diffVsNow}% clearer than here). Check road conditions first.`);
    return {
      ...base, title, lead,
      ...(roadlessRegion ? { preserveCue: true } : {}),
      actionType: roadlessRegion ? 'wait' : 'drive',
      auroraWorthDriving,
      ctaView: 'dir', ctaLabel: `${term(TERMS.nav.findClear, L)} →`
    };
  }

  // 3b. Active aurora above, but local sky clears by driving ETA, only clear route has gale/blizzard hazard, OR all nearby routes are overcast
  if (sc.skyScore < 45 && auroraWorthDriving && comp?.localClearingSoon) {
    return {
      ...base,
      title: tx(L, 'eng.actClearSoonTitle', null, '頭頂極光活躍，原地即將放晴', 'Aurora active: local sky clearing soon'),
      lead: tx(L, 'eng.actClearSoonLead', null,
        '原地約 1–2 小時內可望轉晴，不必冒險遠行找雲縫，開啟「待機模式」等候即可。',
        'Local skies are forecast to clear within 1 to 2h. Better to wait safely here than drive.'),
      preserveCue: true,
      actionType: 'wait', auroraWorthDriving, ctaView: null, ctaLabel: ''
    };
  }
  if (sc.skyScore < 45 && auroraWorthDriving && comp?.hazardOnly) {
    return {
      ...base,
      title: tx(L, 'eng.actHazardOnlyTitle', null, '高空極光活躍，但周邊風雪強勁', 'Aurora active, but nearby roads face high wind or snow'),
      lead: tx(L, 'eng.actHazardOnlyLead', null,
        '周邊雖有晴空空檔，但強風／吹雪行車風險高，請先查封路或留原地留意雲縫。',
        'Clearer skies nearby have hazardous wind or blowing snow. Check road closures or watch local cloud gaps.'),
      preserveCue: true,
      actionType: 'wait', auroraWorthDriving, ctaView: null, ctaLabel: ''
    };
  }
  if (sc.skyScore < 45 && auroraWorthDriving && comp && !comp.good && !comp.daylightArrivalOnly && Number.isFinite(comp.bestClear) && comp.bestClear < 50) {
    return {
      ...base,
      title: tx(L, 'eng.actAllCloudyTitle', null, '高空極光活躍，但周邊同樣多雲', 'Aurora active above, but nearby areas are also overcast'),
      lead: tx(L, 'eng.actAllCloudyLead', { clear: comp.bestClear },
        `目前原地與周邊陸路皆雲厚（最晴方向僅約 ${comp.bestClear}%），暫不建議盲目開車，可留意頭頂雲縫或稍後再看。`,
        `Both here and nearby routes are mostly cloudy (best ~${comp.bestClear}% clear). Watch local cloud gaps or check back later instead of driving.`),
      actionType: 'wait', auroraWorthDriving, ctaView: null, ctaLabel: ''
    };
  }

  // 4. WAIT (incoming solar wind surge/shock OR twilight darkening OR clouds/activity improving later tonight)
  const coupledShock = Boolean(
    bal?.shockActive &&
    !(Number.isFinite(bal?.nextBz) && bal.nextBz > 1.5 && (scNext?.auroraScore ?? 0) < 30)
  );
  const risingEnough = Boolean(scNext && !scNext.outOfZone && !scNext.isTooBright && scNext.total >= Math.max(20, sc.total + 5));
  const incomingStrong = Boolean(scNext && !scNext.outOfZone && !scNext.isTooBright && (scNext.total >= 35 || (coupledShock && risingEnough)));
  if (incomingStrong && bal?.etaMin) {
    const arrHM = fmtClockOffset(bal.etaMin);
    const holdHM = fmtClockOffset(bal.etaMin + 20);
    const title = arrHM && holdHM
      ? tx(L, 'eng.actSwArriveClock', { arr: arrHM, hold: holdHM }, `約 ${arrHM} 太陽風抵達，建議等到 ${holdHM}`, `Solar wind arrives ~${arrHM}; worth waiting until ${holdHM}`)
      : tx(L, 'eng.actSwArriveMin', { min: bal.etaMin }, `約 ${bal.etaMin} 分鐘後有機會增強`, `Activity may rise in about ${bal.etaMin} min`);
    const lead = tx(L, 'eng.actSwArriveLead', { score: scNext.total },
      `太陽風正在增強（指數預估升到 ${scNext.total}/99），建議原地稍等並開啟「待機模式」。`,
      `Incoming solar wind is strengthening (score may reach ${scNext.total}/99). Stay ready with Standby mode.`);
    return { ...base, title, lead, preserveCue: true, actionType: 'wait', auroraWorthDriving, ctaView: null, ctaLabel: '' };
  }
  if (coupledShock && bal?.etaMin && scNext && !scNext.outOfZone && !scNext.isTooBright && sc.skyScore < 45) {
    const arrHM = fmtClockOffset(bal.etaMin);
    const title = arrHM
      ? tx(L, 'eng.actShockClock', { arr: arrHM }, `太陽風暴預計約 ${arrHM} 抵達`, `Solar storm arrives around ${arrHM}`)
      : tx(L, 'eng.actShockMin', { min: bal.etaMin }, `太陽風暴約 ${bal.etaMin} 分鐘後抵達`, `Solar storm arrives in about ${bal.etaMin} min`);
    const noDrive = isFootMode || Boolean(getRoadlessRegion(lat, lon));
    if (noDrive) {
      const lead = tx(L, 'eng.actShockNoDriveLead', { score: scNext.total },
        `但原地雲層偏厚（指數預估僅 ${scNext.total}/99），建議就近留意雲縫或洽當地追光團。`,
        `Heavy clouds here (score may reach only ${scNext.total}/99). Stay local for cloud gaps or check guided tours.`);
      return { ...base, title, lead, preserveCue: true, actionType: 'wait', auroraWorthDriving: true, ctaView: null, ctaLabel: '' };
    }
    const lead = tx(L, 'eng.actShockDriveLead', { score: scNext.total },
      `但原地雲層偏厚（指數預估僅 ${scNext.total}/99），建議先用「找晴空」看看周邊雲縫。`,
      `Heavy clouds here (score may reach only ${scNext.total}/99); try Find clear skies for nearby gaps.`);
    return {
      ...base, title, lead, actionType: 'drive', auroraWorthDriving: true,
      ctaView: 'dir', ctaLabel: `${term(TERMS.nav.findClear, L)} →`
    };
  }
  if (sc.total < 18 && !sc.isTooBright && Number.isFinite(sc.twilightFactor) && sc.twilightFactor < 0.75 && sc.auroraScore >= 40 && sc.skyScore >= 35) {
    const title = bestDark?.time
      ? tx(L, 'eng.actTwWaitClock', { time: bestDark.time }, `暮光尚未全暗，預計 ${bestDark.time} 後更清晰`, `Twilight still brightening sky · better after ${bestDark.time}`)
      : tx(L, 'eng.actTwWaitPlain', null, '目前仍有暮光干擾，天色更暗後更易看見', 'Twilight still brightening sky · wait for deeper darkness');
    const lead = bestDark?.time
      ? tx(L, 'eng.actTwWaitLeadClock', { time: bestDark.time, score: bestDark.score },
          `高空極光其實已達活躍程度，但暮光偏亮影響對比，預計 ${bestDark.time} 後轉佳（指數 ${bestDark.score}/99）。`,
          `Aurora is already active overhead, but twilight washes out contrast (est. ${bestDark.score}/99 around ${bestDark.time}).`)
      : tx(L, 'eng.actTwWaitLeadPlain', null,
          '高空極光已具活性，等天色再暗 20–40 分鐘會更容易辨識。',
          'Aurora is already active overhead; give the sky 20 to 40 min to darken further.');
    return { ...base, title, lead, preserveCue: true, actionType: 'wait', auroraWorthDriving, ctaView: null, ctaLabel: '' };
  }
  if (sc.total < 18 && sc.skyScore < 45 && bestDark && (bestDark.clear >= 55 || (bestDark.score ?? 0) >= 40)) {
    const quietNow = !auroraWorthDriving;
    const title = quietNow
      ? tx(L, 'eng.actQuietCloudLater', { time: bestDark.time }, `目前極光偏弱且多雲，預計 ${bestDark.time} 後轉佳`, `Quiet & cloudy now; better around ${bestDark.time}`)
      : tx(L, 'eng.actCloudLater', { time: bestDark.time }, `現在雲厚，預計 ${bestDark.time} 轉晴`, `Cloudy now; clears around ${bestDark.time}`);
    const lead = tx(L, 'eng.actLaterImproveLead', { time: bestDark.time, clear: bestDark.clear, score: bestDark.score },
      `預計 ${bestDark.time} 晴空率 ${bestDark.clear}%（指數 ${bestDark.score}/99），可先休息稍後再出發。`,
      `Forecast improves around ${bestDark.time} (${bestDark.clear}% clear, score ${bestDark.score}/99). Rest until then.`);
    return { ...base, title, lead, actionType: 'wait', auroraWorthDriving, ctaView: null, ctaLabel: '' };
  }
  if (sc.total < 18 && sc.skyScore >= 45 && bestDark && (bestDark.score ?? 0) >= 35) {
    const title = tx(L, 'eng.actClearQuietPeak', { time: bestDark.time },
      `天空晴朗但目前極光偏弱，預計 ${bestDark.time} 後轉佳`,
      `Clear & quiet now; peaks around ${bestDark.time}`);
    const lead = tx(L, 'eng.actClearQuietPeakLead', { time: bestDark.time, clear: bestDark.clear, score: bestDark.score },
      `預計 ${bestDark.time} 晴空率 ${bestDark.clear}%（指數 ${bestDark.score}/99），今晚稍後仍有機會。`,
      `Forecast peaks around ${bestDark.time} (${bestDark.clear}% clear, score ${bestDark.score}/99). Check back later tonight.`);
    return { ...base, title, lead, actionType: 'wait', auroraWorthDriving, ctaView: null, ctaLabel: '' };
  }

  // 4b. Midnight Stay-or-Sleep Advisor
  if (sc.skyScore >= 45 && sc.total < 40 && substormPhase && typeof substormPhase === 'object') {
    const freshSouthWave = Boolean((Number.isFinite(bal?.nextBz) && bal.nextBz <= -4) || bal?.shockActive);
    if (substormPhase.phase === 'loading') {
      const waitUntilHM = fmtClockOffset(40);
      return {
        ...base,
        title: waitUntilHM
          ? tx(L, 'eng.actLoadClock', { time: waitUntilHM }, `地磁正在蓄能，建議等到 ${waitUntilHM} 再決定`, `Geomagnetic energy building: worth staying 30 to 45 min (until ~${waitUntilHM})`)
          : tx(L, 'eng.actLoadPlain', null, '地磁正在蓄能，建議多留守 30–45 分鐘', 'Geomagnetic energy building: worth staying 30 to 45 min'),
        lead: tx(L, 'eng.actLoadLead', null,
          '磁尾能量累積中，這類蓄能常在 30–45 分鐘內觸發突然爆發，天空條件不錯值得再等等。',
          'Magnetotail energy is loading; substorm bursts often erupt within 30 to 45 min under clear skies.'),
        actionType: 'wait', stayAdvisor: 'loading', auroraWorthDriving: true, ctaView: null, ctaLabel: ''
      };
    }
    if (substormPhase.phase === 'recovery' && sc.total < 40 && !freshSouthWave) {
      const quietUntilHM = fmtClockOffset(bal?.etaMin || 45);
      const title = quietUntilHM
        ? (isFootMode
            ? tx(L, 'eng.actRecClockFoot', { time: quietUntilHM }, `這波爆發已轉弱，${quietUntilHM} 前暫無新訊號，先回室內暖身`, `This burst is fading: no fresh surge before ~${quietUntilHM}, warm up indoors or rest`)
            : tx(L, 'eng.actRecClockCar', { time: quietUntilHM }, `這波爆發已轉弱，${quietUntilHM} 前暫無新訊號，先回車暖身`, `This burst is fading: no fresh surge before ~${quietUntilHM}, warm up or rest`))
        : (isFootMode
            ? tx(L, 'eng.actRecPlainFoot', null, '這波爆發已進尾聲，可先回暖或休息', 'This burst is fading: good time to warm up indoors or rest')
            : tx(L, 'eng.actRecPlainCar', null, '這波爆發已進尾聲，可先回暖或休息', 'This burst is fading: good time to warm up or rest'));
      const lead = isFootMode
        ? tx(L, 'eng.actRecLeadFoot', null,
            '地磁擾動正在衰退，且上游暫無新一波南向太陽風；建議先回室內保暖或開啟「待機模式」等候下一波。',
            'Substorm activity is tapering off with no fresh southward surge upstream. Head indoors to warm up and let alerts watch for the next wave.')
        : tx(L, 'eng.actRecLeadCar', null,
            '地磁擾動正在衰退，且上游暫無新一波南向太陽風；建議先回車內保暖或開啟「待機模式」等候下一波。',
            'Substorm activity is tapering off with no fresh southward surge upstream. Warm up and let alerts watch for the next wave.');
      return {
        ...base, title, lead,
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
      ? tx(L, 'eng.actSleepFuture', { label: bestFuture.label, badge: bestFuture.badge },
          `目前多雲且極光偏弱，建議先休息養足體力，${bestFuture.label}（${bestFuture.badge}）機會較佳。`,
          `Overcast with weak activity right now; save your energy for ${bestFuture.label} (${bestFuture.badge}).`)
      : tx(L, 'eng.actSleepPlain', null,
          '目前多雲且太陽風偏弱，建議先休息，稍後或明晚再看。',
          'Overcast with weak solar wind right now; good time to rest and check back later.');
    return {
      ...base,
      title: tx(L, 'eng.actSleepTitle', null, '目前機率偏低，建議先休息', 'Low chance right now, save your energy'),
      lead, actionType: 'sleep', auroraWorthDriving, ctaView: null, ctaLabel: ''
    };
  }

  return { ...base, actionType: sc.total >= 18 ? 'wait' : 'sleep', auroraWorthDriving, ctaView: null, ctaLabel: '' };
}

export function summarizeEnergyTrend(series, speed, langOrBal, maybeLang) {
  const hasBal = langOrBal && typeof langOrBal === 'object';
  const balOpt = hasBal ? langOrBal : null;
  const L = resolveLang((hasBal ? maybeLang : langOrBal) ?? getLang(), 'zh');
  if (!Array.isArray(series) || !series.length) {
    return {
      good: false,
      text: tx(L, 'eng.swNoData', null, '暫時無法讀取太陽風衛星資料，稍後自動重試。', 'Temporarily unable to read solar wind satellite data; retrying soon.'),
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
    return {
      good: true,
      text: tx(L, 'eng.swActive', { eta: etaMin },
        `太陽風進入「活躍區」，預計約 ${etaMin} 分鐘後有機會觸發極光增強。`,
        `Solar wind entered the Active zone; aurora may brighten in ~${etaMin} min.`),
      raw, etaMin
    };
  }
  if ((maxE30 >= 62 || minBzRecent <= -4) && lastE >= 25) {
    return {
      good: true,
      text: tx(L, 'eng.swSpiked', { eta: etaMin },
        `過去 30 分鐘曾出現能量高峰，接下來約 ${etaMin} 分鐘值得留意。`,
        `Energy spiked in the past 30 min; keep watching for the next ${etaMin} min.`),
      raw, etaMin
    };
  }
  if (lastE >= 25 || lastBz < -0.5) {
    return {
      good: false,
      text: tx(L, 'eng.swBuilding', null,
        '太陽風能量正在增強，可留意是否進入「活躍」區。',
        'Solar wind energy is building gently; watch whether it reaches Active.'),
      raw, etaMin
    };
  }
  return {
    good: false,
    text: tx(L, 'eng.swQuiet', null,
      '目前太陽風偏平靜，可開啟「待機模式」，有活動增強再出門觀測。',
      'Solar wind is currently quiet; keep Standby mode open for sudden bursts.'),
    raw, etaMin
  };
}

/** Unified Clear-Sky % compass summary (higher % = clearer = better; never promotes gale/blizzard routes;
 * guards against dawn-arrival & unnecessary drives when local sky clears by ETA; optionally uses
 * azimuthal urban skyglow as a bounded <=12% tie-breaker and clear-night metro escape advisor). */
export function summarizeCompass(dirResults, lang, opts = null) {
  if (!Array.isArray(dirResults) || dirResults.length < 2) return null;
  const L = resolveLang(lang ?? getLang(), 'zh');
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
        auroraScore: opts.auroraScore ?? 30, effMoonPct: opts.effMoonPct ?? 0, lang: L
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

    let clearText;
    if (glareEscapeActive && glareEscapeDir) {
      const escKm = Number.isFinite(glareEscapeDir.roadKm) ? glareEscapeDir.roadKm : glareEscapeDir.distKm;
      const escClr = Math.max(0, Math.min(100, Math.round(100 - glareEscapeDir.avg3h)));
      const kmInfo = Number.isFinite(escKm)
        ? tx(L, 'eng.compEscKm', { km: escKm, clr: escClr }, `（~${escKm} km，晴空 ${escClr}%）`, ` (~${escKm} km, ${escClr}% clear)`)
        : tx(L, 'eng.compEscNoKm', { clr: escClr }, `（晴空 ${escClr}%）`, ` (${escClr}% clear)`);
      const targetLbl = L === 'zh' ? glareEscapeDir.label.replace(/^往[東西南北]+\s*/, '') : tDirLabel(glareEscapeDir, L);
      clearText = tx(L, 'eng.compClearGlareTarget', { hereClear, city: originGlare.cityName, target: targetLbl, kmInfo },
        `目前所在地已晴空（未來 3 小時晴空率 ${hereClear}%），無需為找雲縫遠行；${padLatinInZh('', originGlare.cityName, '市區光害偏強')}，原地避開路燈仍有機會，想更清楚可考慮前往「${targetLbl}」${kmInfo}把市區光害留在身後。`,
        `Already clear right here (${hereClear}% clear over the next 3h), no need to drive for cloud breaks. ${originGlare.cityName} city glare is strong; step away from streetlamps locally, or consider "${targetLbl}"${kmInfo} to put the city glow behind you.`);
    } else if (glareEscapeActive) {
      const hasPolewardLand = landOthers.some(d => {
        const g = glareByKey[d.key];
        return g && (g.status === 'behind' || g.status === 'away');
      });
      const dirShort = originGlare.escapeDirShort || (originGlare.escapeDir === '南方' ? '南' : '北');
      const dirLong = originGlare.escapeDir || tDirWord(false, L, 'long');
      clearText = hasPolewardLand
        ? tx(L, 'eng.compClearGlareDir', { hereClear, city: originGlare.cityName, dir: dirLong, dirShort },
            `目前所在地已晴空（未來 3 小時晴空率 ${hereClear}%），無需為找雲縫遠行；${padLatinInZh('', originGlare.cityName, '市區光害偏強')}，建議移往${dirShort}側避開市區光害。`,
            `Already clear right here (${hereClear}% clear over the next 3h), no need to drive for cloud breaks, though ${originGlare.cityName} glare is strong; move ${dirLong} to put the city glow behind you.`)
        : tx(L, 'eng.compClearGlareLocal', { hereClear, city: originGlare.cityName },
            `目前所在地已晴空（未來 3 小時晴空率 ${hereClear}%），無需為找雲縫遠行；${padLatinInZh('', originGlare.cityName, '市區光害偏強')}，建議就近前往暗處並避開直射路燈。`,
            `Already clear right here (${hereClear}% clear over the next 3h), no need to drive for cloud breaks, though ${originGlare.cityName} glare is strong; find a locally dark spot away from direct streetlights.`);
    } else {
      clearText = hereClear >= 85
        ? tx(L, 'eng.compClearVery', { hereClear },
            `目前所在地已晴空（未來 3 小時晴空率 ${hereClear}%），無需驅車遠行；若市區光害明顯，就近避開路燈即可。`,
            `Already clear right here (${hereClear}% clear over the next 3h), no need to drive. Step away from city lights if needed.`)
        : tx(L, 'eng.compClearMostly', { hereClear },
            `原地未來 3 小時偏晴（晴空率 ${hereClear}%），無需遠行；若在市區建議就近避開路燈並朝開闊處觀察。`,
            `Mostly clear right here for the next 3h (${hereClear}% clear), no need to drive; step away from city lights if needed.`);
    }
    return {
      bestKey: 'here', bestClear: hereClear, hereClear, diff: 0, good: true,
      glareEscapeKey, glareEscapeActive, glareByKey,
      text: clearText
    };
  }
  if (!landOthers.length) {
    if (allLandOthers.some(d => d.daylightArrival)) {
      return {
        bestKey: null, bestClear: null, hereClear, diff: 0, good: false, daylightArrivalOnly: true,
        glareEscapeKey: null, glareEscapeActive: false, glareByKey,
        text: tx(L, 'eng.compDawnEta', null,
          '周邊路線抵達時天色已亮，建議留在當地把握剩餘暗空時段觀察。',
          'Dawn arrives before driving ETA on nearby routes; stay local and use the remaining dark window.')
      };
    }
    return {
      bestKey: null, bestClear: null, hereClear, diff: 0, good: false,
      glareEscapeKey: null, glareEscapeActive: false, glareByKey,
      text: tx(L, 'eng.compSeaOnly', null,
        '周邊多為海面或暫無資料，建議留在當地或透過「觀測地圖」查看內陸路線。',
        'Surrounding points are open sea or unavailable. Stay local or check Sky & maps for inland roads.')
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
  const bestDirLbl = tDirLabel(best, L);
  if (qualifiesBase && qualifiesEta && !isCorridorHazard(best)) {
    if (opts?.travelMode === 'foot') {
      const roadKm = Number.isFinite(best.roadKm) ? best.roadKm : (Number.isFinite(best.distKm) ? best.distKm : null);
      const kmTxt = roadKm !== null
        ? tx(L, 'eng.kmAway', { km: roadKm }, `約 ${roadKm} km 外`, `~${roadKm} km away`)
        : tx(L, 'eng.outsideWalk', null, '較遠處', 'outside walking distance');
      return {
        bestKey: null, bestClear, hereClear, diff, good: false, footMode: true,
        glareEscapeKey: null, glareEscapeActive: false, glareByKey,
        text: tx(L, 'eng.compFoot', { dir: bestDirLbl, km: kmTxt, clear: bestClear },
          `較晴空位在「${bestDirLbl}」（${kmTxt}，晴空率 ${bestClear}%）；目前為無車步行模式，建議就近避開路燈守雲縫或洽當地追光團。`,
          `Clearer skies sit toward "${bestDirLbl}" (${kmTxt}, ${bestClear}% clear). In On-foot mode, stay local away from streetlights for cloud gaps or join a guided tour.`)
      };
    }
    const bestGlare = glareByKey[best.key];
    const glareWarn = bestGlare && (bestGlare.status === 'blocking' || bestGlare.status === 'blocking-far' || bestGlare.status === 'other-city')
      ? tx(L, 'eng.compGlareNote', { tag: bestGlare.tagText.replace(/^⚠\s*/, '') },
          `留意：${bestGlare.tagText.replace(/^⚠\s*/, '')}。`,
          ` Note: ${bestGlare.tagText.replace(/^⚠\s*/, '')}.`)
      : '';
    const bestTxt = best.isGeneric
      ? tx(L, 'eng.compBestGeneric', { dir: bestDirLbl, clear: bestClear, diff, glare: glareWarn },
          `${bestDirLbl} 方向有明顯晴空區（未來 3 小時晴空率 ${bestClear}%，比原地高 ${diff}%），點「看區域」挑選主幹道城鎮或停靠處。${glareWarn}`,
          `Clearer skies around ${bestDirLbl} (${bestClear}% clear, +${diff}% clearer than here); tap View area to pick a safe road or town.${glareWarn}`)
      : tx(L, 'eng.compBestCurated', { dir: bestDirLbl, clear: bestClear, diff, glare: glareWarn },
          `「${bestDirLbl}」有明顯晴空空檔（未來 3 小時晴空率 ${bestClear}%，比原地高 ${diff}%）。${glareWarn}`,
          `Clearer skies toward "${bestDirLbl}" (${bestClear}% clear, +${diff}% clearer than here).${glareWarn}`);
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
        ? tx(L, 'eng.compLocalClearSoon', { etaH, clr: hEtaClr },
            `原地約 ${etaH} 小時後可望轉晴（晴空率約 ${hEtaClr}%），先在原地等候放晴比長途驅車更划算。`,
            `Local sky is forecast to clear (~${hEtaClr}% clear) within ~${etaH}h; better to wait here than drive.`)
        : tx(L, 'eng.compLocalImproveEta', { dir: bestDirLbl, bestClear, clr: hEtaClr, etaH },
            `抵達「${bestDirLbl}」（${bestClear}%）時，原地也預估改善至晴空率約 ${hEtaClr}%（約 ${etaH} 小時後），差距有限，建議先原地觀察。`,
            `Local sky is forecast to improve to ~${hEtaClr}% clear by driving ETA (~${etaH}h), narrowing the margin over "${bestDirLbl}" (${bestClear}%); watch locally first.`)
    };
  }
  const hazardousBest = landOthers[0];
  if (isCorridorHazard(hazardousBest) && hazardousBest.avg3h <= 50) {
    const hClear = Math.max(0, Math.min(100, Math.round(100 - hazardousBest.avg3h)));
    const wMs = Math.round(hazardousBest.maxWind3h || 0);
    const hazDirLbl = tDirLabel(hazardousBest, L);
    return {
      bestKey: null, bestClear: hClear, hereClear, diff: hClear - hereClear, good: false, hazardOnly: true,
      glareEscapeKey: null, glareEscapeActive: false, glareByKey,
      text: tx(L, 'eng.compHazard', { dir: hazDirLbl, clear: hClear, wind: wMs },
        `「${hazDirLbl}」雖有晴空（${hClear}%），但強風／吹雪達 ${wMs} m/s，冬季行車風險高，請先查封路或留在原地。`,
        `Clearer sky toward "${hazDirLbl}" (${hClear}%), but high wind/blowing snow (${wMs} m/s) makes driving hazardous; check road closures before leaving.`)
    };
  }
  if (best.avg3h <= 50) {
    return {
      bestKey: null, bestClear, hereClear, diff, good: false,
      glareEscapeKey: null, glareEscapeActive: false, glareByKey,
      text: tx(L, 'eng.compSimilarPartly', { clear: bestClear },
        `周邊與原地皆為局部雲隙（最晴方向晴空率約 ${bestClear}%），差距不大，建議先原地觀察。`,
        `Nearby routes have similar partly-cloudy skies (~${bestClear}% clear); watch locally first.`)
    };
  }
  return {
    bestKey: null, bestClear, hereClear, diff, good: false,
    glareEscapeKey: null, glareEscapeActive: false, glareByKey,
    text: tx(L, 'eng.compAllOvercast', { clear: bestClear },
      `周邊陸路目前同樣雲厚（晴空率約 ${bestClear}%），建議先原地等候放晴。`,
      `Nearby land routes are also overcast (~${bestClear}% clear). Better to wait locally.`)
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
