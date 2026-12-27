/**
 * Aurora Radar — Pure-OLED Standby HUD, Web Audio Chime, Wake Lock & Alert Monitor
 *
 * Extracted from app.js to keep standby monitoring & audio/wake-lock orchestration
 * cleanly isolated from core forecast rendering.
 */

import { getLang, isEn, escapeHtml, shouldTriggerAuroraAlert, evaluateAlertTransition } from './aurora-engine.js';
import { saveAlertPrefs } from './storage.js';
import { trackEvent } from './analytics.js';
import { buildStandbyHudViewModel } from './copy-formatters.js';

export function createStandbyController({
  $, state, tl, setText, setHtml, syncBannerBudget, haptic, getPosDisplayName,
  toast, applyRedModeUI, pushSheetHistory, popSheetHistoryIfIdle, syncBodySheetClass,
  togglePicker, fmtTemp, closeTrustSheet
}) {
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

  return {
    renderMonitorBar, renderStandbyHud, openStandbyHud, minimizeStandbyHud,
    stopMonitorAndStandby, setAlertSensitivity, toggleStandbyMute, toggleStandbyDim,
    testStandbyChime, acquireWakeLock, toggleAlertMode, maybeTriggerAlert
  };
}
