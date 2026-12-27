/**
 * Aurora Radar — Upstream Space-Weather & Synoptic Feed Parsers
 *
 * Pure parsers for NOAA SWPC plasma/IMF/Kp/OVATION/scales/alerts/ENLIL feeds
 * and solar-wind preconditioning series. Depends only on aurora-physics.js.
 */

import {
  toFinite, parseUtcMs, getZoneParts, computeSolarElevation,
  computeEffectiveCloud, medianSmooth3, computeWindChill
} from './aurora-physics.js';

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

/** Parse SWPC "Synoptic Period: 1800-2100" end timestamp anchored to Threshold Reached or issueTime (with UTC midnight wrap) */
function parseSwpcSynopticEndMs(msg, issueTs) {
  if (typeof msg !== 'string') return NaN;
  const sm = msg.match(/Synoptic\s+Period\s*:\s*(\d{2})(\d{2})\s*[-–]\s*(\d{2})(\d{2})/i);
  if (!sm) return NaN;
  const startMin = parseInt(sm[1], 10) * 60 + parseInt(sm[2], 10);
  const endMin = parseInt(sm[3], 10) * 60 + parseInt(sm[4], 10);
  if (startMin > 1440 || endMin > 1440) return NaN;
  const months = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  let anchorMs = issueTs;
  const tm = msg.match(/Threshold\s+Reached\s*:\s*(\d{4})\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{2})(\d{2})\s*UTC/i);
  if (tm) {
    const mo = months[tm[2].toLowerCase()];
    if (mo !== undefined) {
      anchorMs = Date.UTC(parseInt(tm[1], 10), mo, parseInt(tm[3], 10), parseInt(tm[4], 10), parseInt(tm[5], 10));
    }
  }
  if (!Number.isFinite(anchorMs)) return NaN;
  const d = new Date(anchorMs);
  const dayStartMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0);
  let startMs = dayStartMs + startMin * 60000;
  let endMs = dayStartMs + (endMin <= startMin ? endMin + 1440 : endMin) * 60000;
  if (startMs > anchorMs + 2 * 3600000) {
    startMs -= 86400000;
    endMs -= 86400000;
  }
  return endMs;
}

/**
 * Parse official NOAA SWPC geomagnetic warnings/alerts (Sudden Impulse CME shocks & K4-K9 alerts).
 * Respects CANCEL WARNING/WATCH messages, Valid To expiration, and Synoptic Period end times.
 * Strictly ignores non-geomagnetic SWPC products (e.g. EF3A 2 MeV radiation-belt electron flux, TIIA/TIVA radio bursts).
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
  let bestTs = -Infinity;
  for (const { r, ts } of validRows) {
    const pid = String(r.product_id || '').toUpperCase();
    const msg = String(r.message || '');
    if (/\bCANCEL\s+(WARNING|WATCH|ALERT)\b/i.test(msg)) continue;
    const cancelTs = cancelledPids.get(pid);
    if (cancelTs !== undefined && cancelTs >= ts) continue;

    // Never misclassify radiation-belt electron flux (EF3A/ALTEF3), proton (PX*), X-ray (X*), or Type II/IV radio bursts as CME shocks
    const isNonGeomagPid = /^(?:EF\d|PX\d|T[IV]+A|X\d|A20)/i.test(pid) || /\bELECTRON\s+2\s*MEV\b|\bTYPE\s+(?:II|IV)\s+RADIO\b|\bPROTON\s+\d+\s*MEV\b/i.test(msg);
    const isSuddenImpulse = !isNonGeomagPid && (/\bSUDDEN\s+IMPULSE\b/i.test(msg) || /^(?:WAR|SUM)?SUD[WS]?$/i.test(pid));

    let kind = null, kLevel = 0, gScale = 0, isWarning = false;
    if (isSuddenImpulse) {
      kind = 'cme-shock'; kLevel = 6; gScale = 2;
      isWarning = /\bWARNING\b/i.test(msg) || pid.startsWith('WAR') || pid.endsWith('W');
      const validToMs = parseSwpcValidToMs(msg);
      if (isWarning && Number.isFinite(validToMs)) {
        if (nowMs > validToMs || ts < nowMs - 120 * 60000) continue;
      } else {
        const capMin = isWarning ? 90 : 60;
        if (ts < nowMs - capMin * 60000) continue;
      }
    } else if (!isNonGeomagPid) {
      const m = pid.match(/^K0([4-9])([AW])$/);
      if (m) {
        kLevel = parseInt(m[1], 10);
        gScale = Math.max(0, kLevel - 4);
        isWarning = m[2] === 'W';
        kind = kLevel >= 5 ? 'k-storm' : 'k4-active';
        const validToMs = parseSwpcValidToMs(msg);
        const synopticEndMs = !isWarning ? parseSwpcSynopticEndMs(msg, ts) : NaN;
        if (Number.isFinite(validToMs)) {
          if (nowMs > validToMs) continue;
        } else if (Number.isFinite(synopticEndMs)) {
          // Allow 20m synoptic-reporting grace past period end, still bounded by maxAgeHours
          if (nowMs > synopticEndMs + 20 * 60000 || ts < cutoffMs) continue;
        } else if (ts < cutoffMs) {
          continue;
        }
      }
    }
    if (!kind) continue;
    const rank = kLevel + (kind === 'cme-shock' ? 0.5 : (isWarning ? -0.1 : 0));
    const bestRank = best.kLevel + (best.kind === 'cme-shock' ? 0.5 : (best.isWarning ? -0.1 : 0));
    if (rank > bestRank || (rank === bestRank && ts > bestTs)) {
      best = { active: kLevel >= 5 || kind === 'cme-shock', kind, kLevel, gScale, isWarning, code: pid, issueTime: String(r.issue_datetime) };
      bestTs = ts;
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
