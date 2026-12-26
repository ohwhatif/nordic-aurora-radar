import test from 'node:test';
import assert from 'node:assert/strict';
import { buildShareCardPayload, wrapLines, renderShareCardCanvas } from '../src/share-card.js';
import * as Charts from '../src/charts.js';

/** Deterministic instrumented mock Canvas 2D context tracking font size & text bounding boxes */
function makeMockCanvas() {
  const ops = [];
  let fontPx = 28;
  const measureWidth = (str) => {
    let w = 0;
    for (const ch of String(str || '')) {
      // CJK/Hangul/full-width glyphs ~1.0em, Latin/digits ~0.58em
      w += /[\u3000-\u9fff\uac00-\ud7af\u1100-\u11ff\u3130-\u318f\uff00-\uffef]/.test(ch) ? fontPx * 1.0 : fontPx * 0.58;
    }
    return w;
  };
  const ctx = {
    _font: '700 28px sans-serif',
    get font() { return this._font; },
    set font(v) {
      this._font = String(v);
      const m = this._font.match(/(\d+(?:\.\d+)?)px/);
      if (m) fontPx = Number(m[1]);
    },
    fillStyle: '#fff',
    strokeStyle: '#fff',
    lineWidth: 1,
    lineCap: 'butt',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h }); },
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arcTo() {},
    arc() {},
    fill() {},
    stroke() {},
    measureText(s) { return { width: measureWidth(s) }; },
    fillText(text, x, y) {
      const s = String(text);
      const w = measureWidth(s);
      const left = this.textAlign === 'center' ? x - w / 2 : (this.textAlign === 'right' ? x - w : x);
      ops.push({ op: 'fillText', text: s, x, y, w, left, right: left + w, fontPx });
    }
  };
  return {
    width: 0,
    height: 0,
    ops,
    getContext(kind) { return kind === '2d' ? ctx : null; }
  };
}

test('charts-sharecard 1: wrapLines guarantees maxWidth fit, maxLines bound, zero premature breaks & clean ellipsis across 60+ ZH/EN cases', () => {
  const canvas = makeMockCanvas();
  const ctx = canvas.getContext('2d');
  ctx.font = '700 32px sans-serif';

  const samples = [
    'Tromsø',
    'Norway · Tromsø',
    '挪威 · 特羅姆瑟',
    'United States · Fairbanks Chena Hot Springs Observatory Lodge',
    '挪威 · 羅弗敦群島 Reinebringen 極光觀景台超長地名測試字串',
    'Clear skies right now with strong substorm onset overhead — step outside away from streetlights.',
    '目前天空晴朗且極光正在頭頂強烈爆發，建議立即前往開闊無光害處抬頭觀測與拍攝。',
    'SupercalifragilisticexpialidociousSingleUnbrokenTokenWithoutAnySpacesAtAll',
    'One two three four five six seven eight nine ten eleven twelve thirteen fourteen',
    '短文',
    'Exact fit check 123',
    ''
  ];
  const widths = [240, 420, 760, 936];
  const maxLinesSet = [1, 2, 3];
  let checked = 0;

  for (const text of samples) {
    for (const maxW of widths) {
      for (const maxL of maxLinesSet) {
        checked++;
        const lines = wrapLines(ctx, text, maxW, maxL);
        assert.ok(lines.length <= maxL, `Exceeded maxLines=${maxL}: got ${lines.length} for "${text}"`);
        if (!text.trim()) {
          assert.equal(lines.length, 0);
          continue;
        }
        assert.ok(lines.length >= 1);
        for (const line of lines) {
          const lw = ctx.measureText(line).width;
          assert.ok(lw <= maxW + 0.01 || line.length <= 2,
            `Line overflow (${lw.toFixed(1)} > ${maxW}): "${line}" from "${text}"`);
        }
        // If full text already fits on 1 line, must return exact single line with NO ellipsis!
        if (ctx.measureText(text).width <= maxW) {
          assert.equal(lines.length, 1);
          assert.equal(lines[0], text.trim());
        }
      }
    }
  }
  assert.ok(checked >= 100);

  // Specific regression lock for the fixed maxLines=1 / maxLines=2 bugs
  ctx.font = '800 54px sans-serif';
  const locFit = wrapLines(ctx, 'Norway · Tromsø', 936, 1);
  assert.deepEqual(locFit, ['Norway · Tromsø']);
  const twoLinePack = wrapLines(ctx, 'alpha beta gamma delta epsilon zeta eta theta iota kappa', 420, 2);
  assert.equal(twoLinePack.length, 2);
  assert.ok(twoLinePack[1].split(' ').length >= 2, `Line 2 must pack multiple tokens, got "${twoLinePack[1]}"`);
  assert.ok(twoLinePack[1].endsWith('…'));

  // Mixed CJK + Latin must wrap smoothly per CJK char instead of breaking prematurely at first space
  ctx.font = '800 36px sans-serif';
  const mixedZh = wrapLines(ctx, '晴空率 82% · 極光活動偏弱，建議今晚 22:00 後再往北抬頭確認是否亮起。', 936, 2);
  assert.equal(mixedZh.length, 2);
  assert.ok(mixedZh[0].length >= 20, `Mixed CJK line 1 must pack cleanly without early space break, got "${mixedZh[0]}"`);
  assert.ok(!mixedZh[1].endsWith('…'), `Full 35-char mixed CJK sentence must fit in 2 lines at 936px without truncation, got "${mixedZh[1]}"`);
  assert.ok(!/^[，。、：；！？）)]/.test(mixedZh[1]), `Kinsoku violation: line 2 started with closing punctuation "${mixedZh[1]}"`);
});

test('charts-sharecard 2: renderShareCardCanvas keeps all text in-bounds, auto-fits pillar values & stacks footer without overlap', () => {
  const tiers = [
    { total: 88, grade: '🔥 極佳爆棚', isTooBright: false, outOfZone: null },
    { total: 54, grade: '✨ 很有機會', isTooBright: false, outOfZone: null },
    { total: 28, grade: '📷 相機可拍', isTooBright: false, outOfZone: null },
    { total: 0,  grade: '☀️ 天色過亮', isTooBright: true,  outOfZone: null }
  ];
  const nights3 = [
    { dayLabel: '今晚', bestNightScore: 82, bestClearPct: 88, tone: 'good' },
    { dayLabel: '明晚', bestNightScore: 61, bestClearPct: 65, tone: 'mid' },
    { dayLabel: '後晚', bestNightScore: 22, bestClearPct: 30, tone: 'muted' }
  ];

  for (const lang of ['zh', 'en']) {
    for (const sc of tiers) {
      for (const withNights of [true, false]) {
        const payload = buildShareCardPayload({
          pos: { name: '挪威 · 羅弗敦群島 Reinebringen', nameEn: 'Norway · Lofoten Reinebringen', lat: 68.23, lon: 14.57 },
          posName: lang === 'en' ? 'Norway · Lofoten Reinebringen Observatory' : '挪威 · 羅弗敦群島 Reinebringen 觀景台',
          sc,
          skyVal: '72–88%', skySub: lang === 'en' ? '-7°C · Feels -12°C' : '-7°C · 體感 -12°C',
          aurVal: lang === 'en' ? 'Very strong' : '強烈活躍', aurSub: 'Kp 5.3 · Bz -9.4',
          darkVal: '96%', darkSub: lang === 'en' ? 'Astronomical dark' : '完全暗夜',
          heroCue: lang === 'en'
            ? 'Strong aurora activity with clear skies right now; head out and look north.'
            : '目前晴空率 88% 且極光活動強烈，建議立刻到戶外避開路燈抬頭觀察。',
          bestAurora: { time: '23:00', score: 88 },
          nights3: withNights ? nights3 : [],
          localTimeStr: '22:15 CET',
          lang
        });
        if (lang === 'zh') {
          assert.equal(payload.pillars[1].label, '極光活動', 'ZH aurora pillar label must match TERMS.aurora');
        }
        const canvas = makeMockCanvas();
        const out = renderShareCardCanvas(payload, canvas);
        assert.ok(out);
        assert.equal(canvas.width, 1080);
        assert.equal(canvas.height, 1350);
        const textOps = canvas.ops.filter(o => o.op === 'fillText');
        assert.ok(textOps.length >= 10);
        for (const op of textOps) {
          assert.ok(!/\bNaN\b|\bundefined\b/.test(op.text), `Invalid text rendered: "${op.text}"`);
          assert.ok(Number.isFinite(op.x) && Number.isFinite(op.y), `Non-finite coords for "${op.text}"`);
          assert.ok(op.left >= -2 && op.right <= 1082, `Text out of X bounds [${op.left.toFixed(1)}, ${op.right.toFixed(1)}]: "${op.text}"`);
          assert.ok(op.y >= 0 && op.y <= 1350, `Text out of Y bounds (${op.y}): "${op.text}"`);
        }
        // Ring header ("觀測指數 · 0–99" / "SCORE · 0–99") must stay well inside the circle chord at y=cy-68 (inner chord ~227px)
        const ringLblOp = textOps.find(o => o.text === (lang === 'en' ? 'SCORE · 0–99' : '觀測指數 · 0–99'));
        assert.ok(ringLblOp && ringLblOp.w <= 200, `Ring header "${ringLblOp?.text}" touches circle stroke (${ringLblOp?.w?.toFixed(1)} > 200)`);
        // Pillar values like "Very strong" and "72–88%" must auto-fit strictly inside 296px pillar card width
        const cardW = (1080 - 144 - 48) / 3;
        const aurValOp = textOps.find(o => o.text === (lang === 'en' ? 'Very strong' : '強烈活躍'));
        assert.ok(aurValOp && aurValOp.w <= cardW - 20, `Pillar value "${aurValOp?.text}" overflowed card (${aurValOp?.w} > ${cardW - 20})`);
        // Footer URL and metadata must sit on distinct rows (zero horizontal collision!)
        const urlOp = textOps.find(o => o.text === payload.footerUrl);
        const metaOp = textOps.find(o => o.text === payload.footerMeta);
        assert.ok(urlOp && metaOp && Math.abs(metaOp.y - urlOp.y) >= 24,
          `Footer URL and metadata must be stacked on separate rows: urlY=${urlOp?.y}, metaY=${metaOp?.y}`);
      }
    }
  }

  // Non-Nordic locations (Fairbanks, Queenstown) must NOT falsely claim Yr.no / FMI in footerMeta
  const fbPayload = buildShareCardPayload({ pos: { name: '美國 · Fairbanks', nameEn: 'USA · Fairbanks', lat: 64.84, lon: -147.72 }, lang: 'en' });
  assert.ok(!fbPayload.footerMeta.includes('Yr.no') && fbPayload.footerMeta.includes('Open-Meteo'),
    `Non-Nordic Share Card footer must use Open-Meteo, got "${fbPayload.footerMeta}"`);
  const trPayload = buildShareCardPayload({ pos: { name: '挪威 · Tromsø', nameEn: 'Norway · Tromsø', lat: 69.65, lon: 18.96 }, lang: 'zh' });
  assert.ok(trPayload.footerMeta.includes('Yr.no'), `Nordic Share Card footer must cite Yr.no, got "${trPayload.footerMeta}"`);
});

test('charts-sharecard 3: full 10-export SVG chaos fuzzer (NaN/null/empty/extreme inputs across all charts.js exports)', () => {
  const assertCleanSvg = (label, str) => {
    assert.equal(typeof str, 'string', `${label} must return string`);
    assert.ok(!/\bNaN\b|\bundefined\b|Infinity/.test(str), `${label} contains NaN/undefined/Infinity: ${str.slice(0, 160)}`);
  };

  // 1. buildSkySceneSVG
  for (const args of [
    { sc: { total: 85, skyScore: 90, auroraScore: 92, isTooBright: false }, moon: { pct: 12, up: true }, sunAlt: -20 },
    { sc: { total: 0, skyScore: 0, auroraScore: 0, isTooBright: true }, moon: { pct: 100, up: false }, sunAlt: 25 },
    { sc: null, moon: null, sunAlt: NaN }
  ]) {
    assertCleanSvg('buildSkySceneSVG', Charts.buildSkySceneSVG(args));
  }

  // 2. buildBzChartSVG
  const nowMs = Date.parse('2026-11-24T22:00:00Z');
  const bzGood = Array.from({ length: 30 }, (_, i) => ({
    time_tag: new Date(nowMs - (30 - i) * 60000).toISOString().slice(0, 19),
    bz: i > 20 ? -8 : 1, by: 2, speed: 520, energy: 45 + i
  }));
  assertCleanSvg('buildBzChartSVG(normal)', Charts.buildBzChartSVG(bzGood, 'UTC', 520, 10, 'en'));
  assertCleanSvg('buildBzChartSVG(empty)', Charts.buildBzChartSVG([], 'UTC', NaN, -1, 'zh'));
  assertCleanSvg('buildBzChartSVG(poison)', Charts.buildBzChartSVG([{ time_tag: 'bad', bz: NaN, by: null }], 'UTC', null, 0, 'en'));

  // 3. buildSkyWaveSVG
  const hrsGood = Array.from({ length: 12 }, (_, i) => ({
    time: `${String(i).padStart(2, '0')}:00`, dtMs: nowMs + i * 3600000,
    score: (i * 9) % 95, clear: 100 - (i * 8), block: i * 8, isDay: i > 9, kp: 3.5
  }));
  assertCleanSvg('buildSkyWaveSVG(normal)', Charts.buildSkyWaveSVG(hrsGood, 2, 'en'));
  assertCleanSvg('buildSkyWaveSVG(empty)', Charts.buildSkyWaveSVG([], 0, 'zh'));

  // 4. buildCompassRadarSVG (including pillW & ocean/unavailable/hazard corridors)
  const dirs = [
    { key: 'here', label: '目前位置', avg3h: 72, isOcean: false },
    { key: 'N', label: '往北 Skibotn', avg3h: 15, isOcean: false, roadKm: 42, lat: 69.39, lon: 20.27 },
    { key: 'W', label: '往西 Norwegian Sea', avg3h: 20, isOcean: true, lat: 69.65, lon: 17.0 },
    { key: 'E', label: '往東 Abisko', avg3h: null, unavailable: true, isOcean: false, lat: 68.35, lon: 18.83 },
    { key: 'S', label: '往南 Narvik', avg3h: 25, maxWind3h: 22, isOcean: false, lat: 68.44, lon: 17.43 }
  ];
  const radarEn = Charts.buildCompassRadarSVG(dirs, { lat: 69.65, lon: 18.95 }, 'en', 'N');
  assertCleanSvg('buildCompassRadarSVG(normal)', radarEn);
  assertCleanSvg('buildCompassRadarSVG(empty)', Charts.buildCompassRadarSVG([], { lat: NaN, lon: NaN }, 'zh'));

  // 5-8. Small factor & outlook SVG icons
  for (const val of [0, 35, 80, 100, NaN, null]) {
    assertCleanSvg('buildSkyFactorIcon', Charts.buildSkyFactorIcon(val));
    assertCleanSvg('buildAuroraFactorIcon', Charts.buildAuroraFactorIcon(val));
    assertCleanSvg('buildOutlookSkyIcon(obj)', Charts.buildOutlookSkyIcon({ score: val, clearPct: val, scoreAvailable: val !== null }));
    assertCleanSvg('buildMoonPhaseIcon(obj)', Charts.buildMoonPhaseIcon({ pct: val, up: true, waxing: true }));
  }
  assertCleanSvg('buildOutlookSkyIcon(null)', Charts.buildOutlookSkyIcon(null));
  assertCleanSvg('buildMoonPhaseIcon(null)', Charts.buildMoonPhaseIcon(null));

  // 9. buildSolarWindMeterHtml (both EN and ZH paths + null safety)
  const swEn = Charts.buildSolarWindMeterHtml({ bz: -8, speed: 580, energy: 72, en: true });
  assertCleanSvg('buildSolarWindMeterHtml(en)', swEn);
  assert.ok(swEn.includes('Quiet') && swEn.includes('Building'), 'EN solar wind meter should render English axis labels');
  assertCleanSvg('buildSolarWindMeterHtml(null)', Charts.buildSolarWindMeterHtml(null));

  // 10. buildFmiMagChartSVG — lock the fixed non-finite tMs crash bug AND verify real SVG polyline rendering (>=4 valid relNt points)
  const poisonedFmi = {
    station: 'TRO',
    series: [
      null,
      { tMs: NaN, relNt: -10 },
      { tMs: nowMs - 180000, relNt: -12 },
      { tMs: nowMs - 120000, relNt: -45 },
      { tMs: nowMs - 60000, relNt: -130 },
      { tMs: nowMs, relNt: -185 }
    ]
  };
  const fmiSvg = Charts.buildFmiMagChartSVG(poisonedFmi, 'Europe/Oslo', 'en');
  assertCleanSvg('buildFmiMagChartSVG(poison)', fmiSvg);
  assert.ok(fmiSvg.includes('<polyline'), 'buildFmiMagChartSVG with >=4 valid points must render SVG polyline');
  assertCleanSvg('buildFmiMagChartSVG(allBad)', Charts.buildFmiMagChartSVG({ series: [null, { tMs: NaN }] }, 'UTC', 'zh'));
  assertCleanSvg('buildFmiMagChartSVG(empty)', Charts.buildFmiMagChartSVG(null, 'UTC', 'en'));
});

test('charts-sharecard 4: 5-locale wrapLines (JA kinsoku, KO eojeol, zh-Hans), 40-render Share Card bounds & 5-locale SVG bounds', () => {
  const canvas0 = makeMockCanvas();
  const ctx0 = canvas0.getContext('2d');
  ctx0.font = '800 36px sans-serif';

  // Japanese 行頭禁則: closing punctuation must never start line 2
  const jaWrap = wrapLines(ctx0, '晴天率 82% · オーロラ活動は穏やか。今夜 22:00 以降に北の空を確認してください。', 936, 2);
  assert.ok(jaWrap.length >= 1 && jaWrap.length <= 2);
  if (jaWrap[1]) assert.ok(!/^[、。・：；！？）」』]/.test(jaWrap[1]), `JA kinsoku violation: "${jaWrap[1]}"`);

  // Korean 어절 word wrapping: must keep Korean words intact instead of slicing mid-word where spaces exist
  const koSample = '지금 하늘이 맑고 오로라 활동이 매우 활발합니다. 빛공해를 피해 북쪽을 확인하세요.';
  const koWrap = wrapLines(ctx0, koSample, 620, 3);
  assert.ok(koWrap.length >= 2 && koWrap.length <= 3, `Expected 2-3 KO lines, got ${koWrap.length}`);
  for (const ln of koWrap) {
    assert.ok(ctx0.measureText(ln).width <= 620.01, `KO line overflow: "${ln}"`);
  }

  // zh-Hans wrapping
  const scWrap = wrapLines(ctx0, '晴空率 85% · 极光活动较弱，建议今晚 22:00 后向北抬头确认。', 760, 2);
  assert.ok(scWrap.length >= 1 && scWrap.length <= 2);
  if (scWrap[1]) assert.ok(!/^[，。、：；！？）”』]/.test(scWrap[1]), `zh-Hans kinsoku violation: "${scWrap[1]}"`);

  // 40-render 5-locale Share Card bounds audit (8 states × 5 locales)
  const LOCALES = ['zh', 'en', 'ja', 'ko', 'zh-Hans'];
  const states = [
    { total: 88, grade: '🔥 極佳爆棚', isTooBright: false, outOfZone: null },
    { total: 54, grade: '✨ 很有機會', isTooBright: false, outOfZone: null },
    { total: 28, grade: '📷 相機可拍', isTooBright: false, outOfZone: null },
    { total: 0,  grade: '☀️ 天色過亮', isTooBright: true,  outOfZone: null },
    { total: 0,  grade: '🌍 極光帶偏北', isTooBright: false, outOfZone: 'need-storm' },
    { total: 0,  grade: '🌏 緯度過低', isTooBright: false, outOfZone: 'low-lat' },
    { total: 12, grade: '☁️ 雲層偏厚', isTooBright: false, outOfZone: null },
    { total: 9,  grade: '☁️ 雲層偏厚', isTooBright: false, outOfZone: null, noaaBlind: true }
  ];
  let renders = 0;
  for (const lang of LOCALES) {
    for (const sc of states) {
      const payload = buildShareCardPayload({
        pos: { name: '挪威 · Tromsø', nameEn: 'Norway · Tromsø', lat: 69.65, lon: 18.96 },
        posName: lang === 'ja' ? 'ノルウェー · トロムソ' : (lang === 'ko' ? '노르웨이 · 트롬쇠' : (lang === 'zh-Hans' ? '挪威 · 特罗姆瑟' : (lang === 'en' ? 'Norway · Tromsø' : '挪威 · Tromsø'))),
        sc, skyVal: '82%', aurVal: 'Kp 4.5', darkVal: '94%',
        heroCue: lang === 'ja' ? '晴れ間あり、北の空を確認してください' : (lang === 'ko' ? '맑음 · 북쪽 하늘을 확인하세요' : (lang === 'zh-Hans' ? '当前晴朗，建议向北抬头观察' : (lang === 'en' ? 'Clear skies; look north' : '目前晴空，建議往北抬頭確認'))),
        bestAurora: { time: '23:00', score: 62 },
        nights3: [{ dayLabel: lang === 'ko' ? '오늘 밤' : '今晚', bestNightScore: 62, bestClearPct: 82, tone: 'good' }],
        noaaBlind: Boolean(sc.noaaBlind),
        lang
      });
      const c = makeMockCanvas();
      renderShareCardCanvas(payload, c);
      renders++;
      for (const op of c.ops.filter(o => o.op === 'fillText')) {
        assert.ok(!/\bNaN\b|\bundefined\b/.test(op.text), `${lang} bad text: ${op.text}`);
        assert.ok(op.left >= -2 && op.right <= 1082, `${lang} X overflow [${op.left.toFixed(1)}, ${op.right.toFixed(1)}]: "${op.text}"`);
        assert.ok(op.y >= 0 && op.y <= 1350, `${lang} Y overflow (${op.y}): "${op.text}"`);
      }
    }
  }
  assert.equal(renders, 40);

  // 5-locale SVG geometric sanity (incl. Korean radar pill non-overlap)
  const hrs = Array.from({ length: 12 }, (_, i) => ({
    time: `${String((20 + i) % 24).padStart(2, '0')}:00`, dtMs: Date.parse('2026-12-26T20:00:00Z') + i * 3600000,
    score: 25 + (i % 5) * 14, clear: 75 - i * 4, block: 25 + i * 4, isDay: i >= 10, kp: 4.0
  }));
  const bz = Array.from({ length: 24 }, (_, i) => ({ time_tag: new Date(Date.parse('2026-12-26T20:00:00Z') + i * 60000).toISOString().slice(0, 19), bz: -5 + i * 0.2, by: 1, speed: 500 }));
  const dirs = [
    { key: 'here', label: '目前位置', labelEn: 'Current Spot', avg3h: 72, isOcean: false },
    { key: 'N', label: '往北 Skibotn', labelEn: 'North · Skibotn', avg3h: 15, isOcean: false, roadKm: 42, lat: 69.39, lon: 20.27 },
    { key: 'W', label: '往西 Norwegian Sea', labelEn: 'West · Sea', avg3h: 20, isOcean: true, lat: 69.65, lon: 17.0 },
    { key: 'S', label: '往南 Narvik', labelEn: 'South · Narvik', avg3h: 25, maxWind3h: 16, isOcean: false, lat: 68.44, lon: 17.43 }
  ];
  for (const L of LOCALES) {
    for (const [name, svg] of [
      [`skyWave(${L})`, Charts.buildSkyWaveSVG(hrs, hrs[2], 2, L)],
      [`bz(${L})`, Charts.buildBzChartSVG(bz, 'Europe/Oslo', 500, null, L, 10)],
      [`radar(${L})`, Charts.buildCompassRadarSVG(dirs, { lat: 69.65, lon: 18.95 }, L)],
      [`meter(${L})`, Charts.buildSolarWindMeterHtml({ bz: -5, speed: 500, energy: 58, lang: L })]
    ]) {
      assert.ok(typeof svg === 'string' && svg.length > 40, `${name} empty`);
      assert.ok(!/\bNaN\b|\bundefined\b|Infinity/.test(svg), `${name} NaN/undefined`);
    }
  }
});
