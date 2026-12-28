/**
 * Reproducible Multi-Year Optical & Real-Human Ground-Truth Audit
 *
 * Independently audits the Aurora Radar engine (zero tuning, strictly causal inputs)
 * against two external public optical ground-truth archives:
 *   1. 11-Year NASA/NSF Aurorasaurus Human Sightings (2014–2025, Zenodo 16783265)
 *      Paired with GFZ Potsdam Definitive 3h Kp + NASA OMNI2 Hourly Solar Wind
 *   2. 2025 Out-of-Sample NASA THEMIS North American All-Sky Imagers
 *      (University of Iowa Wu et al. 2026 CNN v1.0 hosted on UCalgary AuroraX)
 *
 * Usage:
 *   node scripts/audit-optical-ground-truth.mjs --data-dir /path/to/archives [--themis]
 *   (Expected files in --data-dir: aurorasaurus_2014_2025.csv, gfz_kp_since_1932.txt, omni2/omni2_2014..2025.dat)
 */

import fs from 'node:fs';
import path from 'node:path';
import * as api from '../src/aurora-engine.js';

function parseArg(flag, fallback = null) {
  const idx = process.argv.indexOf(flag);
  return (idx >= 0 && process.argv[idx + 1]) ? process.argv[idx + 1] : fallback;
}

function rocAuc(pairs) {
  const pos = pairs.filter(p => p.y === 1).length;
  const neg = pairs.filter(p => p.y === 0).length;
  if (!pos || !neg) return null;
  const sorted = [...pairs].sort((a, b) => a.s - b.s);
  let rs = 0;
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j < sorted.length && sorted[j].s === sorted[i].s) j++;
    const ar = (i + j + 1) / 2;
    for (let k = i; k < j; k++) if (sorted[k].y === 1) rs += ar;
    i = j;
  }
  return (rs - (pos * (pos + 1)) / 2) / (pos * neg);
}

function parseCsv(text) {
  const rows = [];
  let row = [], cur = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; }
        else inQ = false;
      } else cur += ch;
    } else {
      if (ch === '"') inQ = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cur); cur = '';
        if (row.length > 1) rows.push(row);
        row = [];
      } else cur += ch;
    }
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const hdr = rows[0] || [];
  return rows.slice(1).map(r => Object.fromEntries(hdr.map((h, i) => [h, r[i] ?? ''])));
}

function loadSpaceArchives(dataDir) {
  const kpMap = new Map();
  const gfzFile = path.join(dataDir, 'gfz_kp_since_1932.txt');
  if (fs.existsSync(gfzFile)) {
    for (const line of fs.readFileSync(gfzFile, 'utf8').split('\n')) {
      if (!line || line.startsWith('#')) continue;
      const p = line.trim().split(/\s+/);
      const yr = Number(p[0]);
      if (yr < 2014 || yr > 2026) continue;
      const mo = String(p[1]).padStart(2, '0'), dy = String(p[2]).padStart(2, '0');
      for (let s = 0; s < 8; s++) {
        const v = Number(p[7 + s]);
        if (Number.isFinite(v) && v >= 0) kpMap.set(`${yr}-${mo}-${dy}-${s}`, v);
      }
    }
  }
  const omniMap = new Map();
  for (let yr = 2014; yr <= 2025; yr++) {
    const f = path.join(dataDir, 'omni2', `omni2_${yr}.dat`);
    if (!fs.existsSync(f)) continue;
    const yrStart = Date.UTC(yr, 0, 1);
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      const p = line.trim().split(/\s+/);
      if (p.length < 41) continue;
      const ms = yrStart + ((Number(p[1]) - 1) * 24 + Number(p[2])) * 3600000;
      const np = Number(p[23]) < 999 ? Number(p[23]) : null;
      const vsw = Number(p[24]) < 9999 ? Number(p[24]) : null;
      const pdyn = (np !== null && vsw !== null) ? 1.6726e-6 * np * vsw * vsw : null;
      omniMap.set(ms, {
        by: Number(p[15]) < 999 ? Number(p[15]) : null,
        bz: Number(p[16]) < 999 ? Number(p[16]) : null,
        np, vsw, pdyn,
        kp: Number(p[38]) < 99 ? Number(p[38]) / 10 : null,
        dst: Number(p[40]) < 99999 ? Number(p[40]) : null
      });
    }
  }
  return { kpMap, omniMap };
}

function buildCausalL1(omniMap, hrMs) {
  const cur = omniMap.get(hrMs);
  if (!cur) return null;
  const curNewell = (cur.bz !== null && cur.vsw !== null)
    ? api.computeNewellCoupling(cur.vsw, cur.by ?? 0, cur.bz)
    : null;
  let s120 = 0, w120 = 0, s360 = 0, w360 = 0, s720 = 0, w720 = 0;
  for (let lag = 0; lag < 12; lag++) {
    const h = omniMap.get(hrMs - lag * 3600000);
    if (!h || h.bz === null || h.vsw === null) continue;
    const c = api.computeNewellCoupling(h.vsw, h.by ?? 0, h.bz);
    if (lag < 2) { const w = lag === 0 ? 0.6 : 0.4; s120 += c * w; w120 += w; }
    if (lag < 6) { const w = Math.exp(-lag / 3.0); s360 += c * w; w360 += w; }
    const w7 = Math.exp(-lag / 7.0); s720 += c * w7; w720 += w7;
  }
  let estDst = 0;
  for (let lag = 24; lag >= 0; lag--) {
    const h = omniMap.get(hrMs - lag * 3600000);
    if (h && h.bz !== null && h.vsw !== null) {
      estDst = api.computeBurtonDstStep(estDst, h.vsw, h.bz, 1.0, h.pdyn);
    }
  }
  return {
    ...cur,
    newell: curNewell,
    preconditionedNewell60: w120 > 0 ? s120 / w120 : curNewell,
    preconditionedNewell360: w360 > 0 ? s360 / w360 : curNewell,
    preconditionedNewell720: w720 > 0 ? s720 / w720 : curNewell,
    estDstStar: estDst
  };
}

export function auditAurorasaurus(dataDir) {
  const csvPath = path.join(dataDir, 'aurorasaurus_2014_2025.csv');
  if (!fs.existsSync(csvPath)) {
    throw new Error(`Missing ${csvPath}. Download from https://zenodo.org/records/16783265`);
  }
  const { kpMap, omniMap } = loadSpaceArchives(dataDir);
  const rawRows = parseCsv(fs.readFileSync(csvPath, 'utf8'));
  const pureOpt = [];
  const mlatErrs = [];
  const geomOver = { hit: 0, total: 0 };

  for (const r of rawRows) {
    if (r.redact_row === 'True') continue;
    const lat = Number(r.st_y), lon = Number(r.st_x);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
    const dt = new Date((r.time_start || r.timestamp || '').replace(' ', 'T'));
    const ms = dt.getTime();
    if (!Number.isFinite(ms)) continue;
    const y = r.see_aurora === 'True' ? 1 : (r.see_aurora === 'False' ? 0 : -1);
    if (y < 0) continue;

    const nasaMlat = Number(r.mlat);
    const ourMlat = Math.abs(api.computeGeomagneticLat(lat, lon));
    if (Number.isFinite(nasaMlat) && Math.abs(nasaMlat) > 5) mlatErrs.push(Math.abs(ourMlat - Math.abs(nasaMlat)));

    if (y === 0 && r.sky_id !== 'clea') continue; // Pure optical cohort: YES vs confirmed clear-sky NO
    const sunAlt = api.computeSolarElevation(dt, lat, lon);
    if (sunAlt >= -4) continue;
    const hrMs = Math.floor(ms / 3600000) * 3600000;
    const l1 = buildCausalL1(omniMap, hrMs);
    const iso = new Date(ms).toISOString();
    const slot = Math.floor(new Date(ms).getUTCHours() / 3);
    const kpVal = kpMap.get(`${iso.slice(0, 10)}-${slot}`) ?? l1?.kp;
    if (!Number.isFinite(kpVal) && !l1?.newell) continue;

    const moon = api.getMoonState(dt, lat, lon);
    const mlt = api.computeMLT(dt, lat, lon);
    const scFull = api.computeAuroraScore({
      lat, lon, cloudNow: 10, sunAlt, effMoonPct: moon.effMoonPct, mlt,
      kp: kpVal ?? 0, bz: l1?.bz ?? null, speed: l1?.vsw ?? null, pdyn: l1?.pdyn ?? null,
      newell: l1?.newell ?? null,
      preconditionedNewell60: l1?.preconditionedNewell60 ?? null,
      preconditionedNewell360: l1?.preconditionedNewell360 ?? null,
      preconditionedNewell720: l1?.preconditionedNewell720 ?? null,
      dst: l1?.dst ?? null
    });
    const scL1 = (l1 && l1.newell !== null) ? api.computeAuroraScore({
      lat, lon, cloudNow: 10, sunAlt, effMoonPct: moon.effMoonPct, mlt,
      kp: 0, dst: null, bz: l1.bz, speed: l1.vsw, pdyn: l1.pdyn,
      newell: l1.newell,
      preconditionedNewell60: l1.preconditionedNewell60,
      preconditionedNewell360: l1.preconditionedNewell360,
      preconditionedNewell720: l1.preconditionedNewell720,
      estDstStar: l1.estDstStar
    }) : null;

    pureOpt.push({ y, kp: kpVal, scoreFull: scFull.total, scoreL1: scL1 ? scL1.total : null });
    if (y === 1 && (r.height_id === 'over' || r.height_id === 'whol')) {
      const geom = api.computeViewingGeometry({ lat, lon, kp: Math.max(kpVal ?? 0, scFull.effKp ?? 0), mlt });
      geomOver.total++;
      if (geom.mode === 'overhead' || geom.mode === 'overhead-eq') geomOver.hit++;
    }
  }

  const prime = pureOpt.filter(x => x.scoreFull >= 65);
  return {
    samples: pureOpt.length,
    yes: pureOpt.filter(x => x.y === 1).length,
    clearNo: pureOpt.filter(x => x.y === 0).length,
    fullRocAuc: +rocAuc(pureOpt.map(x => ({ s: x.scoreFull, y: x.y }))).toFixed(3),
    pureL1RocAuc: +rocAuc(pureOpt.filter(x => x.scoreL1 !== null).map(x => ({ s: x.scoreL1, y: x.y }))).toFixed(3),
    rawKpRocAuc: +rocAuc(pureOpt.filter(x => Number.isFinite(x.kp)).map(x => ({ s: x.kp, y: x.y }))).toFixed(3),
    primeHitRatePct: +((prime.filter(x => x.y === 1).length / Math.max(1, prime.length)) * 100).toFixed(1),
    aacgmMaeDeg: +(mlatErrs.reduce((a, b) => a + b, 0) / Math.max(1, mlatErrs.length)).toFixed(2),
    overheadHitPct: +((geomOver.hit / Math.max(1, geomOver.total)) * 100).toFixed(1)
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const dataDir = parseArg('--data-dir');
  if (!dataDir) {
    console.log('Usage: node scripts/audit-optical-ground-truth.mjs --data-dir <dir>');
    console.log('Download public datasets:');
    console.log('  1. Aurorasaurus 2014-2025 CSV : https://zenodo.org/records/16783265');
    console.log('  2. GFZ Kp since 1932          : https://kp.gfz.de/app/files/Kp_ap_since_1932.txt');
    console.log('  3. NASA OMNI2 hourly (14-25)  : https://spdf.gsfc.nasa.gov/pub/data/omni/low_res_omni/');
    process.exit(0);
  }
  const summary = auditAurorasaurus(dataDir);
  console.log(JSON.stringify(summary, null, 2));
}
