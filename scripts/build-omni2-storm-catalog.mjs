/**
 * Reproducible Builder for 30-Year Real NASA GSFC SPDF OMNI2 Historical Storm Catalog (1996–2025)
 *
 * Downloads hourly NASA SPDF OMNI2 archives across 3 full solar cycles:
 *   - Solar Cycle 23 (1996–2008)
 *   - Solar Cycle 24 (2009–2019)
 *   - Solar Cycle 25 (2020–2025)
 *
 * Zero cherry-picking & zero data leakage:
 *   - Integrates strictly causal magnetospheric state forward in time
 *     (pre120, pre360, pre720, O'Brien-McPherron estDstStar) using ONLY L1 solar wind.
 *   - Extracts EVERY physically independent geomagnetic storm (Dst <= -50 nT OR Kp >= 5.0,
 *     separated by >= 36h of non-storm recovery so multi-day storms are counted once).
 *   - Samples 1-to-1 matched quiet & adversarial northward-Bz high-speed-stream controls
 *     (Kp <= 2.3 && Dst > -20 nT) using a deterministic seeded PRNG, balanced per year.
 *
 * Output: tests/fixtures/omni2-historical-storms.json (offline CI benchmark fixture)
 * Usage:  node scripts/build-omni2-storm-catalog.mjs
 */

import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as api from '../src/aurora-engine.js';

try { dns.setDefaultResultOrder('ipv4first'); } catch {}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_PATH = path.join(ROOT, 'tests', 'fixtures', 'omni2-historical-storms.json');
const YEARS = Array.from({ length: 30 }, (_, i) => 1996 + i); // 1996..2025 (30 full years)
const UA = 'NordicAuroraRadar-OMNI2CatalogBuilder/1.0 (https://github.com/ohwhatif/nordic-aurora-radar)';

function makeRng(seed = 20261224) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function fetchYearText(yr) {
  const url = `https://spdf.gsfc.nasa.gov/pub/data/omni/low_res_omni/omni2_${yr}.dat`;
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    try {
      const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.text();
    } catch (e) {
      lastErr = e;
      await new Promise(res => setTimeout(res, 1000 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

function solarCycleOf(yr) {
  if (yr <= 2008) return 'SC23';
  if (yr <= 2019) return 'SC24';
  return 'SC25';
}

function stormClassOf(kp, dst) {
  if (kp >= 9.0 || dst <= -250) return 'G5';
  if (kp >= 8.0 || dst <= -150) return 'G4';
  if (kp >= 7.0 || dst <= -100) return 'G3';
  if (kp >= 6.0 || dst <= -75) return 'G2';
  return 'G1';
}

function parseOmni2Hours(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const f = line.trim().split(/\s+/);
    if (f.length < 42) continue;
    const yr = +f[0], doy = +f[1], hr = +f[2];
    const by = +f[15], bz = +f[16], sigB = +f[18], n = +f[23], v = +f[24], pdyn = +f[28];
    const kp10 = +f[38], dst = +f[40], ae = +f[41];
    if (!Number.isFinite(bz) || bz > 900 || by > 900 || v > 9000 || n > 900 || pdyn > 90 || kp10 > 95 || Math.abs(dst) > 9000) {
      continue;
    }
    const utcMs = Date.UTC(yr, 0, 1, 0, 0, 0) + (doy - 1) * 86400000 + hr * 3600000;
    out.push({
      yr, doy, hr, utcMs,
      hourId: Math.floor(utcMs / 3600000),
      by, bz,
      sigB: (Number.isFinite(sigB) && sigB < 900) ? sigB : 0,
      v, pdyn,
      kp: kp10 / 10,
      dst,
      ae: (Number.isFinite(ae) && ae < 9000) ? ae : null
    });
  }
  return out;
}

async function main() {
  console.log(`Fetching 30 years of NASA SPDF OMNI2 (${YEARS[0]}–${YEARS[YEARS.length - 1]})...`);
  const allRows = [];
  // Fetch in controlled batches of 6 to respect NASA SPDF bandwidth cleanly
  for (let i = 0; i < YEARS.length; i += 6) {
    const batch = YEARS.slice(i, i + 6);
    const texts = await Promise.all(batch.map(fetchYearText));
    for (let j = 0; j < batch.length; j++) {
      const hrs = parseOmni2Hours(texts[j]);
      allRows.push(...hrs);
    }
    process.stdout.write(`  Fetched through ${batch[batch.length - 1]} (${allRows.length.toLocaleString()} valid hours)\n`);
  }

  allRows.sort((a, b) => a.hourId - b.hourId);

  // Strictly causal forward pass computing magnetospheric integrals across the continuous 30-year timeline
  const decay120 = Math.exp(-60 / 60);
  const decay360 = Math.exp(-60 / 180);
  const decay720 = Math.exp(-60 / 420);
  let mem120 = null, mem360 = null, mem720 = null, dstStar = 0;
  let prevHourId = -999;

  const enriched = [];
  for (const r of allRows) {
    const nw = api.computeNewellCoupling(r.v, r.by, r.bz);
    const gap = r.hourId - prevHourId;
    const pre120 = (gap >= 1 && gap <= 2 && mem120 !== null) ? mem120 : nw;
    const pre360 = (gap >= 1 && gap <= 2 && mem360 !== null) ? mem360 : nw;
    const pre720 = (gap >= 1 && gap <= 2 && mem720 !== null) ? mem720 : nw;
    dstStar = (gap === 1 || gap === 2)
      ? api.computeBurtonDstStep(dstStar, r.v, r.bz, gap)
      : api.computeBurtonDstStep(0, r.v, r.bz, 1);

    // Require at least 2h contiguous prior solar wind so preconditioning & Dst* are genuinely spun up
    const spunUp = gap >= 1 && gap <= 2 && mem120 !== null;

    enriched.push({
      ...r,
      nw: Math.round(nw),
      pre120: Math.round(pre120),
      pre360: Math.round(pre360),
      pre720: Math.round(pre720),
      dstStar: +dstStar.toFixed(1),
      spunUp
    });

    if (gap === 1 && mem120 !== null) {
      mem120 = (1 - decay120) * nw + decay120 * mem120;
      mem360 = (1 - decay360) * nw + decay360 * mem360;
      mem720 = (1 - decay720) * nw + decay720 * mem720;
    } else if (gap === 2 && mem120 !== null) {
      const d120 = decay120 * decay120, d360 = decay360 * decay360, d720 = decay720 * decay720;
      mem120 = (1 - d120) * nw + d120 * mem120;
      mem360 = (1 - d360) * nw + d360 * mem360;
      mem720 = (1 - d720) * nw + d720 * mem720;
    } else {
      mem120 = nw; mem360 = nw; mem720 = nw;
    }
    prevHourId = r.hourId;
  }

  // 1. Identify EVERY physically independent geomagnetic storm (Kp >= 5.0 OR Dst <= -50 nT), >= 36h separation
  const stormHours = enriched.filter(r => r.spunUp && (r.kp >= 5.0 || r.dst <= -50));
  const stormEpisodes = [];
  let curEp = null;
  for (const r of stormHours) {
    if (!curEp || (r.hourId - curEp.lastHourId) >= 36) {
      if (curEp) stormEpisodes.push(curEp);
      curEp = { startHourId: r.hourId, lastHourId: r.hourId, rows: [r] };
    } else {
      curEp.lastHourId = r.hourId;
      curEp.rows.push(r);
    }
  }
  if (curEp) stormEpisodes.push(curEp);

  // Representative snapshot for each independent storm:
  // Pick the peak independent geomagnetic response hour (lowest Dst, tie-break highest Kp) —
  // strictly zero selection on our own L1 predictor (zero cherry-picking!).
  const storms = stormEpisodes.map(ep => {
    let peak = ep.rows[0];
    for (const r of ep.rows) {
      if (r.kp > peak.kp || (r.kp === peak.kp && r.dst < peak.dst)) peak = r;
    }
    return {
      utc: new Date(peak.utcMs).toISOString().slice(0, 16) + 'Z',
      yr: peak.yr,
      sc: solarCycleOf(peak.yr),
      cls: stormClassOf(peak.kp, peak.dst),
      y: 1,
      kp: +peak.kp.toFixed(1),
      dst: Math.round(peak.dst),
      ...(peak.ae !== null ? { ae: Math.round(peak.ae) } : {}),
      bz: +peak.bz.toFixed(1),
      by: +peak.by.toFixed(1),
      v: Math.round(peak.v),
      pdyn: +peak.pdyn.toFixed(2),
      sigB: +peak.sigB.toFixed(2),
      nw: peak.nw,
      p120: peak.pre120,
      p360: peak.pre360,
      p720: peak.pre720,
      dstS: peak.dstStar
    };
  });

  // 2. Stratified 1-to-1 matched real quiet & adversarial northward-Bz high-speed-stream controls
  //    Strictly >= 48h away from any storm episode so there is zero recovery contamination!
  const stormRanges = stormEpisodes.map(ep => [ep.startHourId - 48, ep.lastHourId + 48]);
  let srPtr = 0;
  const isNearStorm = (hId) => {
    while (srPtr < stormRanges.length && stormRanges[srPtr][1] < hId) srPtr++;
    return srPtr < stormRanges.length && hId >= stormRanges[srPtr][0] && hId <= stormRanges[srPtr][1];
  };

  const quietByYr = new Map();
  const northTrapByYr = new Map();
  for (const r of enriched) {
    if (!r.spunUp) continue;
    if (isNearStorm(r.hourId)) continue;
    if (r.kp <= 2.3 && r.dst > -20) {
      if (r.v >= 480 && r.bz >= 1.0) {
        if (!northTrapByYr.has(r.yr)) northTrapByYr.set(r.yr, []);
        northTrapByYr.get(r.yr).push(r);
      } else {
        if (!quietByYr.has(r.yr)) quietByYr.set(r.yr, []);
        quietByYr.get(r.yr).push(r);
      }
    }
  }

  const rng = makeRng(20261224);
  const pickDistinct = (pool, count) => {
    if (!pool || !pool.length || count <= 0) return [];
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const picked = [];
    for (const r of shuffled) {
      if (picked.every(p => Math.abs(p.hourId - r.hourId) >= 36)) {
        picked.push(r);
        if (picked.length >= count) break;
      }
    }
    return picked;
  };

  const stormsPerYr = new Map();
  for (const s of storms) stormsPerYr.set(s.yr, (stormsPerYr.get(s.yr) || 0) + 1);

  const controls = [];
  for (const yr of YEARS) {
    const targetN = stormsPerYr.get(yr) || 0;
    if (!targetN) continue;
    const trapN = Math.round(targetN * 0.45);
    const traps = pickDistinct(northTrapByYr.get(yr), trapN);
    const quiets = pickDistinct(quietByYr.get(yr), targetN - traps.length);
    for (const [r, cls] of [...traps.map(x => [x, 'NorthBz-Trap']), ...quiets.map(x => [x, 'Quiet'])]) {
      controls.push({
        utc: new Date(r.utcMs).toISOString().slice(0, 16) + 'Z',
        yr: r.yr,
        sc: solarCycleOf(r.yr),
        cls,
        y: 0,
        kp: +r.kp.toFixed(1),
        dst: Math.round(r.dst),
        ...(r.ae !== null ? { ae: Math.round(r.ae) } : {}),
        bz: +r.bz.toFixed(1),
        by: +r.by.toFixed(1),
        v: Math.round(r.v),
        pdyn: +r.pdyn.toFixed(2),
        sigB: +r.sigB.toFixed(2),
        nw: r.nw,
        p120: r.pre120,
        p360: r.pre360,
        p720: r.pre720,
        dstS: r.dstStar
      });
    }
  }

  const classCounts = {};
  const cycleCounts = {};
  for (const s of storms) {
    classCounts[s.cls] = (classCounts[s.cls] || 0) + 1;
    cycleCounts[s.sc] = (cycleCounts[s.sc] || 0) + 1;
  }
  const trapCount = controls.filter(c => c.cls === 'NorthBz-Trap').length;
  const quietCount = controls.filter(c => c.cls === 'Quiet').length;

  const payload = {
    source: 'NASA GSFC SPDF OMNI2 Hourly Interplanetary Archive (1996–2025, 30 Years, Solar Cycles 23–25)',
    urlTemplate: 'https://spdf.gsfc.nasa.gov/pub/data/omni/low_res_omni/omni2_YYYY.dat',
    generatedAt: new Date().toISOString().slice(0, 10),
    methodology: 'Strictly causal forward-integrated L1 solar-wind inputs (zero Kp/Dst input leakage). Includes EVERY physically independent geomagnetic storm (Kp >= 5.0 OR Dst <= -50 nT, >= 36h separation) selected solely by peak ground geomagnetic response (Kp/Dst), paired 1:1 per year with non-storm controls (>= 48h from any storm; ~45% adversarial high-speed northward-Bz traps with V >= 480 km/s & Bz >= +1 nT).',
    totalArchiveHoursScanned: allRows.length,
    summary: {
      yearsCovered: `${YEARS[0]}-${YEARS[YEARS.length - 1]}`,
      independentStorms: storms.length,
      controls: controls.length,
      northwardBzTraps: trapCount,
      quietControls: quietCount,
      byStormClass: classCounts,
      bySolarCycle: cycleCounts
    },
    events: [...storms, ...controls].sort((a, b) => a.utc.localeCompare(b.utc))
  };

  // Compact JSON (one event per line) keeps file tiny & git-diff friendly
  const header = JSON.stringify({ ...payload, events: undefined }, null, 2).replace(/\}\s*$/, '');
  const lines = payload.events.map(e => '    ' + JSON.stringify(e)).join(',\n');
  const out = `${header},\n  "events": [\n${lines}\n  ]\n}\n`;
  fs.writeFileSync(OUT_PATH, out, 'utf8');

  const kb = (Buffer.byteLength(out) / 1024).toFixed(1);
  console.log(`\nWrote ${OUT_PATH} (${kb} KB)`);
  console.log(`  Scanned hours      : ${allRows.length.toLocaleString()} (1996–2025)`);
  console.log(`  Independent storms : ${storms.length} (${JSON.stringify(classCounts)})`);
  console.log(`  By Solar Cycle     : ${JSON.stringify(cycleCounts)}`);
  console.log(`  Matched controls   : ${controls.length} (${trapCount} NorthBz-Trap + ${quietCount} Quiet)`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
