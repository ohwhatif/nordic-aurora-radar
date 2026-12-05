import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../src/aurora-engine.js';

test('standby-gps 1: 3-tier alert nesting invariant (strong => standard => sensitive) holds across 1,000+ scenarios', () => {
  const totals = [0, 15, 20, 35, 40, 60, 65, 85];
  const aurs = [10, 45, 60, 80, 85, 95];
  const skies = [0, 20, 25, 30, 35, 70];
  const brightFlags = [false, true];
  const subs = [
    null,
    { active: true, level: 'moderate', bayDropNt: 60 },
    { active: true, level: 'high', bayDropNt: 180 }
  ];
  const shocks = [false, true];
  let trials = 0;

  for (const total of totals) {
    for (const aur of aurs) {
      for (const sky of skies) {
        for (const isTooBright of brightFlags) {
          for (const fmiMag of subs) {
            for (const shockActive of shocks) {
              trials++;
              const sc = { total, auroraScore: aur, skyScore: sky, isTooBright, outOfZone: null };
              const scNext = { total: Math.min(99, total + 10), auroraScore: Math.min(100, aur + 5), isTooBright: false, outOfZone: null };
              const bal = { shockActive, etaMin: 35 };

              const rStrong = api.shouldTriggerAuroraAlert({ sc, fmiMag, scNext, bal, sensitivity: 'strong' });
              const rStd = api.shouldTriggerAuroraAlert({ sc, fmiMag, scNext, bal, sensitivity: 'standard' });
              const rSens = api.shouldTriggerAuroraAlert({ sc, fmiMag, scNext, bal, sensitivity: 'sensitive' });

              if (rStrong.fire) {
                assert.equal(rStd.fire, true, `Nesting violated: strong fired (${rStrong.reason}) but standard did not for total=${total}, aur=${aur}, sky=${sky}, bright=${isTooBright}`);
              }
              if (rStd.fire) {
                assert.equal(rSens.fire, true, `Nesting violated: standard fired (${rStd.reason}) but sensitive did not for total=${total}, aur=${aur}, sky=${sky}, bright=${isTooBright}`);
              }
            }
          }
        }
      }
    }
  }
  assert.ok(trials >= 1000);

  // Twilight-to-dark incoming CME fires even while sc.isTooBright === true
  const twIncoming = api.shouldTriggerAuroraAlert({
    sc: { total: 0, auroraScore: 80, skyScore: 85, isTooBright: true, outOfZone: null },
    scNext: { total: 72, auroraScore: 82, isTooBright: false, outOfZone: null },
    bal: { shockActive: true, etaMin: 30 },
    sensitivity: 'strong'
  });
  assert.equal(twIncoming.fire, true);
  assert.equal(twIncoming.reason, 'incoming');

  // Out-of-zone always blocked across all tiers
  for (const sensitivity of ['sensitive', 'standard', 'strong']) {
    const oob = api.shouldTriggerAuroraAlert({
      sc: { total: 80, auroraScore: 90, skyScore: 90, isTooBright: false, outOfZone: 'need-storm' },
      scNext: { total: 85, auroraScore: 90, isTooBright: false, outOfZone: null },
      bal: { shockActive: true },
      sensitivity
    });
    assert.equal(oob.fire, false);
  }
});

test('standby-gps 2: Schmitt-trigger hysteresis, rapid escalation bypass, 45m sustained reminder & dawn auto-clear', () => {
  const t0 = Date.parse('2026-11-24T21:00:00Z');
  const min = (m) => t0 + m * 60000;

  // Step 1: First trigger at standard score 42 -> notifies
  const s1 = api.evaluateAlertTransition({
    check: { fire: true, reason: 'score' },
    sc: { total: 42, auroraScore: 55, skyScore: 80, isTooBright: false, outOfZone: null },
    sensitivity: 'standard', prevState: null, nowMs: min(0)
  });
  assert.equal(s1.shouldNotify, true);
  assert.equal(s1.nextState.active, true);
  assert.equal(s1.nextState.armed, false);

  // Step 2: Score dips into deadband (35, between rearmFloor=32 and trigger=40) -> stays active, stays disarmed
  const s2 = api.evaluateAlertTransition({
    check: { fire: false, reason: null },
    sc: { total: 35, auroraScore: 48, skyScore: 80, isTooBright: false, outOfZone: null },
    sensitivity: 'standard', prevState: s1.nextState, nowMs: min(10)
  });
  assert.equal(s2.shouldNotify, false);
  assert.equal(s2.clearActive, false);
  assert.equal(s2.nextState.armed, false);

  // Step 3: Score oscillates back to 43 at +16m (without dropping below 32) -> suppressed by hysteresis!
  const s3 = api.evaluateAlertTransition({
    check: { fire: true, reason: 'score' },
    sc: { total: 43, auroraScore: 56, skyScore: 80, isTooBright: false, outOfZone: null },
    sensitivity: 'standard', prevState: s2.nextState, nowMs: min(16)
  });
  assert.equal(s3.shouldNotify, false, 'Must not flap inside hysteresis deadband');

  // Step 4: Rapid G4 escalation (+39 pts jump to 82) at +20m -> escalation bypass fires immediately!
  const s4 = api.evaluateAlertTransition({
    check: { fire: true, reason: 'score' },
    sc: { total: 82, auroraScore: 92, skyScore: 90, isTooBright: false, outOfZone: null },
    sensitivity: 'standard', prevState: s3.nextState, nowMs: min(20)
  });
  assert.equal(s4.shouldNotify, true, 'Sudden G4 jump (+15 pts / higher severity) must bypass cooldown');
  assert.equal(s4.escalated, true);

  // Step 5: Sustained strong aurora 45m later (+65m) -> emits gentle sustained reminder
  const s5 = api.evaluateAlertTransition({
    check: { fire: true, reason: 'score' },
    sc: { total: 80, auroraScore: 90, skyScore: 88, isTooBright: false, outOfZone: null },
    sensitivity: 'standard', prevState: s4.nextState, nowMs: min(65)
  });
  assert.equal(s5.shouldNotify, true, 'Expected 45m sustained-activity reminder');

  // Step 6: Dawn arrives (isTooBright: true) -> auto-clears stale alert banner and re-arms
  const s6 = api.evaluateAlertTransition({
    check: { fire: false, reason: null },
    sc: { total: 0, auroraScore: 60, skyScore: 90, isTooBright: true, outOfZone: null },
    sensitivity: 'standard', prevState: s5.nextState, nowMs: min(90)
  });
  assert.equal(s6.clearActive, true);
  assert.equal(s6.nextState.active, false);
  assert.equal(s6.nextState.armed, true);

  // Step 7 (P1 regression lock): Post-clear re-trigger at +5m MUST respect 15m re-arm cooldown (NOT false-escalate at 3m!)
  const r0 = api.evaluateAlertTransition({
    check: { fire: true, reason: 'score' },
    sc: { total: 42, auroraScore: 55, skyScore: 80, isTooBright: false, outOfZone: null },
    sensitivity: 'standard', prevState: null, nowMs: min(0)
  });
  const rClear = api.evaluateAlertTransition({
    check: { fire: false, reason: null },
    sc: { total: 30, auroraScore: 42, skyScore: 70, isTooBright: false, outOfZone: null },
    sensitivity: 'standard', prevState: r0.nextState, nowMs: min(2)
  });
  assert.equal(rClear.clearActive, true);
  assert.equal(rClear.nextState.armed, true);
  const rTooSoon = api.evaluateAlertTransition({
    check: { fire: true, reason: 'score' },
    sc: { total: 41, auroraScore: 54, skyScore: 80, isTooBright: false, outOfZone: null },
    sensitivity: 'standard', prevState: rClear.nextState, nowMs: min(5)
  });
  assert.equal(rTooSoon.shouldNotify, false, 'Post-clear re-trigger at 5m must obey 15m cooldown');
  assert.equal(rTooSoon.escalated, false, 'Post-clear re-trigger must NOT false-escalate');
  const rAfter15 = api.evaluateAlertTransition({
    check: { fire: true, reason: 'score' },
    sc: { total: 41, auroraScore: 54, skyScore: 80, isTooBright: false, outOfZone: null },
    sensitivity: 'standard', prevState: rClear.nextState, nowMs: min(16)
  });
  assert.equal(rAfter15.shouldNotify, true, 'Re-armed alert should notify cleanly after >=15m');

  // Step 8 (2-year replay catch): Post-clear sudden G4 storm (82) at +6m MUST escalate immediately!
  const rSuddenG4 = api.evaluateAlertTransition({
    check: { fire: true, reason: 'score' },
    sc: { total: 82, auroraScore: 95, skyScore: 88, isTooBright: false, outOfZone: null },
    sensitivity: 'standard', prevState: rClear.nextState, nowMs: min(6)
  });
  assert.equal(rSuddenG4.shouldNotify, true, 'Sudden G4 storm (+40 pts) after brief cloud dip must escalate immediately');
  assert.equal(rSuddenG4.escalated, true);
});

test('standby-gps 3: evaluateSilentGpsDecision blocks coarse cell-tower drift while allowing clean car-chase relocation', () => {
  const curGps = { lat: 69.6492, lon: 18.9553, mode: 'gps' };
  // Clean GPS move 12 km east with 18 m accuracy -> auto-switch
  const cleanMove = api.evaluateSilentGpsDecision({
    currentPos: curGps, gpsLat: 69.6492, gpsLon: 19.2650, permissionState: 'granted', accuracyM: 18
  });
  assert.equal(cleanMove.action, 'auto-switch');
  assert.ok(cleanMove.distKm >= 10);

  // Coarse 4.5 km cell-tower jump (12 km apparent move) -> ignore-coarse
  const coarseCell = api.evaluateSilentGpsDecision({
    currentPos: curGps, gpsLat: 69.6492, gpsLon: 19.2650, permissionState: 'granted', accuracyM: 4500
  });
  assert.equal(coarseCell.action, 'ignore-coarse');

  // 3 km accuracy radius with 5 km move (< 3000/350 = 8.6 km) -> ignore-coarse
  const coarseBorder = api.evaluateSilentGpsDecision({
    currentPos: curGps, gpsLat: 69.6492, gpsLon: 19.0950, permissionState: 'granted', accuracyM: 3000
  });
  assert.equal(coarseBorder.action, 'ignore-coarse');

  // Genuine rural Arctic highway car-chase (25 km move, 2.2 km cell-tower accuracy) -> auto-switch allowed!
  const ruralChase = api.evaluateSilentGpsDecision({
    currentPos: curGps, gpsLat: 69.6492, gpsLon: 19.6000, permissionState: 'granted', accuracyM: 2200
  });
  assert.equal(ruralChase.action, 'auto-switch');

  // Manual mode coarse IP bounce (12 km accuracy) must NOT pop up nearby banner
  const curManual = { lat: 69.6492, lon: 18.9553, mode: 'manual' };
  const badIp = api.evaluateSilentGpsDecision({
    currentPos: curManual, gpsLat: 69.97, gpsLon: 23.27, permissionState: 'granted', accuracyM: 12000
  });
  assert.equal(badIp.action, 'ignore');

  // Manual mode accurate fix inside Arctic 40+ km away -> suggest-nearby
  const goodManual = api.evaluateSilentGpsDecision({
    currentPos: curManual, gpsLat: 69.97, gpsLon: 23.27, permissionState: 'granted', accuracyM: 120
  });
  assert.equal(goodManual.action, 'suggest-nearby');
});

test('standby-gps 4: summarizeCompass blocks dawn-arrival drives and advises waiting locally when home clears by ETA', () => {
  // 1. All land corridors arrive after dawn -> daylightArrivalOnly
  const dawnSum = api.summarizeCompass([
    { key: 'here', label: '目前位置', avg3h: 80, isOcean: false },
    { key: 'E', label: '往東 Skibotn', avg3h: 10, isOcean: false, etaHours: 2, daylightArrival: true },
    { key: 'S', label: '往南 Narvik', avg3h: 15, isOcean: false, etaHours: 3, daylightArrival: true }
  ], 'en');
  assert.equal(dawnSum.good, false);
  assert.equal(dawnSum.bestKey, null);
  assert.equal(dawnSum.daylightArrivalOnly, true);
  assert.match(dawnSum.text, /Dawn arrives/i);

  // 2. Origin is cloudy now (75%), but clears to 20% cloud by the corridor's 2h ETA -> advise waiting locally!
  const waitHome = api.summarizeCompass([
    { key: 'here', label: '目前位置', avg3h: 75, isOcean: false },
    { key: 'E', label: '往東 Skibotn', avg3h: 15, isOcean: false, etaHours: 2, hereAtEtaAvg3h: 20 }
  ], 'zh');
  assert.equal(waitHome.good, false);
  assert.equal(waitHome.bestKey, null);
  assert.equal(waitHome.localClearingSoon, true);
  assert.ok(waitHome.text.includes('等候放晴'));

  // 3. Origin stays overcast at ETA (80% cloud) while Skibotn is 15% cloud -> recommend driving!
  const goDrive = api.summarizeCompass([
    { key: 'here', label: '目前位置', avg3h: 85, isOcean: false },
    { key: 'E', label: '往東 Skibotn', avg3h: 15, isOcean: false, etaHours: 2, hereAtEtaAvg3h: 80 }
  ], 'en');
  assert.equal(goDrive.good, true);
  assert.equal(goDrive.bestKey, 'E');
});
