/**
 * Nordic Aurora Radar — Public Live Verification Page Hydrator (/verification/)
 */
import { trackPageview } from './analytics.js';

export async function hydrateVerificationPage() {
  if (typeof document === 'undefined') return;
  const set = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };
  try {
    const res = await fetch('./latest.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const v = await res.json();
    const genMs = Date.parse(v?.generatedAt || '');
    const ageDays = Number.isFinite(genMs) ? (Date.now() - genMs) / 86400000 : 99;
    const dateStr = Number.isFinite(genMs) ? new Date(genMs).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '--';
    const ca = v.cloudAudit || {};
    const ga = v.geomagAudit || {};
    const pill = document.getElementById('vStatusPill');
    if (pill) {
      if (ageDays <= 2) {
        const eng = v.engineVersion ? ` · ${v.engineVersion}` : '';
        const warm = (ca.samples || 0) < 30 ? ` · Warming up (${ca.samples || 0} samples)` : '';
        pill.textContent = `LIVE${eng} · 6h Audit Active${warm}`;
        pill.className = 'v-pill ok';
      } else if (ageDays <= 7) {
        pill.textContent = `Updated ${Math.round(ageDays)}d ago`;
        pill.className = 'v-pill warn';
      } else {
        pill.textContent = 'Stale (>7d); check GitHub Actions';
        pill.className = 'v-pill warn';
      }
    }
    set('vUpdatedAt', `Updated: ${dateStr}`);

    const diffPts = (Number.isFinite(ca.rawTotalMaePct) && Number.isFinite(ca.layeredMaePct))
      ? +(ca.rawTotalMaePct - ca.layeredMaePct).toFixed(1)
      : null;
    set('vLayeredMae', Number.isFinite(ca.layeredMaePct) ? `${ca.layeredMaePct}%` : '--');
    const baseTxt = Number.isFinite(ca.rawTotalMaePct)
      ? (diffPts !== null && diffPts > 0
          ? `${diffPts} pts less error than raw total (${ca.rawTotalMaePct}%)`
          : `vs raw total ${ca.rawTotalMaePct}%`)
      : 'Raw baseline accumulating';
    const fcTxt = Number.isFinite(ca.falseClearRatePct) ? ` · False-clear ${ca.falseClearRatePct}%` : '';
    set('vCloudBase', `${baseTxt}${fcTxt}`);
    const trkTag = Number.isFinite(ca.airportsTracked) ? `/${ca.airportsTracked}` : '';
    set('vStations', `${ca.samples ?? 0} checks (${ca.airportsCheckedNow ?? '--'}${trkTag} live)`);
    const v79Tag = Number.isFinite(ca.v79ProspectiveSamples)
      ? ` · v79+: ${ca.v79ProspectiveSamples} graded / ${ca.v79PendingSamples ?? 0} locked`
      : '';
    set('vProspCount', `Prospective +1/+3/+6/+12h: ${ca.prospectiveSamples ?? 0} graded · ${ca.pendingProspective ?? 0} locked${v79Tag}`);
    set('vHp30Bins', Number.isFinite(ga.gfzHp30Bins30d) ? `${ga.gfzHp30Bins30d.toLocaleString()}` : '--');
    set('vHp30Events', `Active (≥4): ${ga.activeEvents30d ?? 0} · Storm (≥5): ${ga.stormEvents30d ?? 0}`);
    if (!ga.smallSampleGuard && Number.isFinite(ga.l1RocAuc)) {
      const useCompleteScore = Number.isFinite(ga.l1V79ScoreRocAuc);
      const heroAuc = useCompleteScore
        ? ga.l1V79ScoreRocAuc
        : (Number.isFinite(ga.l1Precond120RocAuc) ? ga.l1Precond120RocAuc : ga.l1RocAuc);
      const heroPr = useCompleteScore
        ? ga.l1V79ScorePrAuc
        : (Number.isFinite(ga.l1Precond120PrAuc) ? ga.l1Precond120PrAuc : ga.l1PrAuc);
      set('vL1Auc', Number.isFinite(heroPr) ? `ROC ${heroAuc} · PR ${heroPr}` : `${heroAuc}`);
      const instRef = (useCompleteScore && Number.isFinite(ga.l1CompleteInstRocAuc)) ? ga.l1CompleteInstRocAuc : ga.l1RocAuc;
      const pre120Ref = (useCompleteScore && Number.isFinite(ga.l1CompletePre120RocAuc)) ? ga.l1CompletePre120RocAuc : ga.l1Precond120RocAuc;
      const pre360Ref = (useCompleteScore && Number.isFinite(ga.l1CompletePre360RocAuc)) ? ga.l1CompletePre360RocAuc : ga.l1Precond360RocAuc;
      const preParts = [`Inst ${instRef}`];
      if (Number.isFinite(pre120Ref)) preParts.push(`120m ${pre120Ref}`);
      else if (Number.isFinite(ga.l1Precond90RocAuc)) preParts.push(`90m ${ga.l1Precond90RocAuc}`);
      else if (Number.isFinite(ga.l1PrecondRocAuc)) preParts.push(`60m ${ga.l1PrecondRocAuc}`);
      if (Number.isFinite(pre360Ref)) preParts.push(`6h ${pre360Ref}`);
      const binsCount = (useCompleteScore && Number.isFinite(ga.l1CompleteFeatureBins)) ? ga.l1CompleteFeatureBins : (ga.l1MatchedBins ?? 0);
      const epCount = (useCompleteScore && Number.isFinite(ga.l1CompleteEpisodes)) ? ga.l1CompleteEpisodes : ga.l1IndependentEpisodes;
      const baseRef = (useCompleteScore && Number.isFinite(ga.l1CompleteBaseRatePct)) ? ga.l1CompleteBaseRatePct : ga.l1BaseRatePct;
      const epStr = Number.isFinite(epCount)
        ? `${epCount} episodes, base ${baseRef ?? '--'}%`
        : `${ga.l1ActiveEvents ?? 0} active`;
      set('vL1Note', `${binsCount} bins (${epStr}) · ${preParts.join(' → ')}`);
    } else {
      set('vL1Auc', 'Accumulating');
      const epProg = Number.isFinite(ga.l1IndependentEpisodes)
        ? `${ga.l1IndependentEpisodes}/10 independent Hp30≥4 episodes`
        : 'unlocks at ≥10 independent Hp30≥4 episodes';
      set('vL1Note', `${ga.l1MatchedBins ?? 0} bins matched (${epProg}) · unlocks at ≥10 episodes`);
    }
    const oa = v.opticalAudit || null;
    if (oa) {
      const optValTxt = (!oa.smallSampleGuard && Number.isFinite(oa.rocAuc))
        ? `ROC ${oa.rocAuc}${Number.isFinite(oa.rocAucL1) ? ` · L1 ${oa.rocAucL1}` : ''}`
        : `${oa.camerasOnlineNow ?? 0}/${oa.camerasTracked ?? 13} dark live (${oa.samples ?? 0} frames)`;
      const optNoteTxt = (!oa.smallSampleGuard && Number.isFinite(oa.rocAuc))
        ? `557.7 nm live optical (${oa.auroraDetectedSamples} aurora / ${oa.clearNoAuroraSamples} clear) · ${oa.camerasDarkNow ?? 0} dark, ${oa.camerasDaylightNow ?? 0} daylight`
        : `Dark: ${oa.camerasDarkNow ?? 0}, Daylight: ${oa.camerasDaylightNow ?? 0} · Logged: ${oa.auroraDetectedSamples ?? 0} aurora, ${oa.clearNoAuroraSamples ?? 0} clear, ${oa.overcastOrMoonlitSamples ?? 0} cloud/moon · unlocks AUC at ≥10 each`;
      set('vOpticalStatus', optValTxt);
      set('vOpticalNote', optNoteTxt);
    }
    set('vDisclaimer', [v.disclaimerEn, v.disclaimerZh].filter(Boolean).join(' / '));

    const optWrap = document.getElementById('vOpticalWrap');
    const optBody = document.getElementById('vOpticalBody');
    const OPT_LABELS = {
      aurora_detected: 'Aurora 557.7nm Detected｜偵測到綠光極光',
      clear_no_aurora: 'Clear Dark · No Aurora｜晴朗暗夜無極光',
      overcast_or_moonlit: 'Cloud / Bright Moon｜雲層或強月光',
      daylight_or_twilight: 'Daylight (Shutter Closed)｜白晝快門關閉',
      stale: 'Night Stream Stale｜夜間影像暫停',
      offline: 'Offline｜離線'
    };
    if (optWrap && optBody && Array.isArray(oa?.latestSnapshots) && oa.latestSnapshots.length) {
      optBody.textContent = '';
      for (const cam of oa.latestSnapshots) {
        const tr = document.createElement('tr');
        const tdName = document.createElement('td');
        const b = document.createElement('strong');
        b.textContent = cam.name || cam.site;
        const sm = document.createElement('div');
        sm.style.fontSize = '0.72rem';
        sm.style.color = 'var(--text-soft)';
        sm.textContent = cam.network || '';
        tdName.append(b, sm);
        const mk = (txt, isNum = true, cls = '') => {
          const td = document.createElement('td');
          if (isNum) td.className = 'num';
          if (cls) td.style.color = cls;
          td.textContent = txt;
          return td;
        };
        const stColor = cam.status === 'aurora_detected' ? 'var(--green-text)' : '';
        const scoreStr = Number.isFinite(cam.predScore)
          ? (Number.isFinite(cam.predScoreL1) ? `${cam.predScore} / ${cam.predScoreL1}` : `${cam.predScore}/99`)
          : '--';
        tr.append(
          tdName,
          mk(Number.isFinite(cam.mlatDeg) ? `${cam.mlatDeg}°` : '--'),
          mk(OPT_LABELS[cam.status] || cam.status || '--', false, stColor),
          mk(Number.isFinite(cam.green5577FracPct) ? `${cam.green5577FracPct}%` : '--'),
          mk(scoreStr)
        );
        optBody.appendChild(tr);
      }
      optWrap.style.display = '';
    }

    const leadRow = document.getElementById('vLeadRow');
    if (leadRow && Array.isArray(ca.byLead) && ca.byLead.length) {
      leadRow.textContent = '';
      for (const item of ca.byLead) {
        const kv = document.createElement('div');
        kv.className = 'v-kv';
        const sp = document.createElement('span');
        sp.textContent = `Lead +${item.leadH}h (n=${item.samples})`;
        const st = document.createElement('strong');
        const hasMatchedOi = Number.isFinite(item.oiMaePct) && Number.isFinite(item.oiMatchedLayeredMaePct);
        const hasFullOi = Number.isFinite(item.oiMaePct) && item.oiSamples === item.samples;
        // Never display partial-cohort OI (e.g. n=9) as if it were full-cohort (n=82); compare strictly matched rows!
        st.textContent = hasFullOi ? `OI ${item.oiMaePct}% MAE` : `${item.layeredMaePct}% MAE`;
        const cmpBase = hasFullOi ? item.oiMatchedRawMaePct : item.rawTotalMaePct;
        const cmpVal = hasFullOi ? item.oiMaePct : item.layeredMaePct;
        if (Number.isFinite(cmpBase) && cmpVal <= cmpBase) st.className = 'ok';
        const sm = document.createElement('small');
        const oiTxt = hasMatchedOi
          ? `Matched OI ${item.oiMaePct}% vs NWP ${item.oiMatchedLayeredMaePct}% (n=${item.oiSamples}) · `
          : (hasFullOi ? `NWP ${item.layeredMaePct}% · ` : '');
        const allSkyTxt = (Number.isFinite(item.allSkyOiMaePct) && Number.isFinite(item.allSkyOiMatchedPersistMaePct))
          ? ` · All-sky OI ${item.allSkyOiMaePct}% vs Persist ${item.allSkyOiMatchedPersistMaePct}%`
          : '';
        const pers = (!allSkyTxt && Number.isFinite(item.persistenceMaePct)) ? ` · Persist ${item.persistenceMaePct}%` : '';
        sm.textContent = `${oiTxt}Raw ${item.rawTotalMaePct}%${allSkyTxt || pers} · Bias ${item.biasPct >= 0 ? '+' : ''}${item.biasPct}%`;
        kv.append(sp, st, sm);
        leadRow.appendChild(kv);
      }
      leadRow.style.display = '';
    }

    const stWrap = document.getElementById('vStationWrap');
    const stBody = document.getElementById('vStationBody');
    if (stWrap && stBody && Array.isArray(ca.byStation) && ca.byStation.length) {
      stBody.textContent = '';
      for (const s of ca.byStation) {
        const tr = document.createElement('tr');
        const tdName = document.createElement('td');
        const b = document.createElement('strong');
        b.textContent = `${s.name} (${s.icao})`;
        tdName.appendChild(b);
        const mkNum = (txt) => {
          const td = document.createElement('td');
          td.className = 'num';
          td.textContent = txt;
          return td;
        };
        const biasStr = Number.isFinite(s.biasPct) ? `${s.biasPct >= 0 ? '+' : ''}${s.biasPct}%` : '--';
        const fcStr = `${s.falseClearCount ?? 0}/${s.clearPredCount ?? 0}`;
        tr.append(
          tdName,
          mkNum(String(s.samples ?? '--')),
          mkNum(Number.isFinite(s.layeredMaePct) ? `${s.layeredMaePct}%` : '--'),
          mkNum(Number.isFinite(s.rawTotalMaePct) ? `${s.rawTotalMaePct}%` : '--'),
          mkNum(biasStr),
          mkNum(fcStr)
        );
        stBody.appendChild(tr);
      }
      stWrap.style.display = '';
    }
  } catch {
    set('vStatusPill', 'Could not load latest.json; view raw file above');
  }
}

if (typeof document !== 'undefined') {
  trackPageview();
  hydrateVerificationPage();
}
