/**
 * Nordic Aurora Radar — Self-Contained Shareable PNG Forecast Card Renderer
 *
 * Pure Canvas 2D generator producing a Retina 1080×1350 (4:5 IG / Threads / LINE)
 * dark-OLED forecast card with zero external assets or font dependencies.
 */

import { tGrade, isInNordicMetBox } from './aurora-engine.js';
import { resolveLang } from './glossary.js';
import { tx } from './locale-runtime.js';

const CARD_W = 1080;
const CARD_H = 1350;

const CANVAS_FONT_STACKS = Object.freeze({
  zh:        '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Noto Sans TC", "PingFang TC", "Noto Sans CJK TC", system-ui, sans-serif',
  en:        '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Noto Sans TC", "PingFang TC", system-ui, sans-serif',
  ja:        '-apple-system, BlinkMacSystemFont, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans CJK JP", "Noto Sans JP", system-ui, sans-serif',
  ko:        '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans CJK KR", "Noto Sans KR", system-ui, sans-serif',
  'zh-Hans': '-apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans CJK SC", "Noto Sans SC", system-ui, sans-serif'
});

const TIER_PALETTE = {
  prime: { accent: '#34d399', glow: 'rgba(52, 211, 153, 0.28)', badgeBg: 'rgba(52, 211, 153, 0.16)', badgeBorder: 'rgba(52, 211, 153, 0.45)' },
  good:  { accent: '#6ee7b7', glow: 'rgba(110, 231, 183, 0.22)', badgeBg: 'rgba(110, 231, 183, 0.14)', badgeBorder: 'rgba(110, 231, 183, 0.38)' },
  mid:   { accent: '#fbbf24', glow: 'rgba(251, 191, 36, 0.20)', badgeBg: 'rgba(251, 191, 36, 0.14)', badgeBorder: 'rgba(251, 191, 36, 0.38)' },
  low:   { accent: '#94a3b8', glow: 'rgba(148, 163, 184, 0.14)', badgeBg: 'rgba(148, 163, 184, 0.14)', badgeBorder: 'rgba(148, 163, 184, 0.34)' }
};

function getTierKey(sc) {
  if (!sc || sc.isTooBright || sc.outOfZone) return 'low';
  if (sc.total >= 65) return 'prime';
  if (sc.total >= 40) return 'good';
  if (sc.total >= 18) return 'mid';
  return 'low';
}

function cleanGradeLabel(grade, lang) {
  const L = resolveLang(lang, 'zh');
  return String(tGrade(grade, L) || '').replace(/^[^\p{L}\p{N}]+\s*/u, '').trim() || tx(L, 'card.low', null, '偏低', 'Low');
}

/** Pure normalizer so tests can verify exact card data without a browser Canvas */
export function buildShareCardPayload({
  pos = {}, posName = '', sc = null, skyVal = '--', skySub = '',
  aurVal = '--', aurSub = '', darkVal = '--', darkSub = '',
  heroCue = '', bestAurora = null, bestIsNextNight = false,
  nights3 = [], localTimeStr = '', noaaBlind = false, localCloudyOverride = false, lang = 'zh'
} = {}) {
  const L = resolveLang(lang, 'zh');
  const en = L === 'en';
  const isBlind = Boolean(noaaBlind) && !sc?.isTooBright && !sc?.outOfZone;
  const isLocalCloudy = Boolean(localCloudyOverride) && !sc?.isTooBright && !sc?.outOfZone;
  const total = Number.isFinite(sc?.total) ? Math.round(sc.total) : 0;
  const totalText = isBlind ? '--' : String(total);
  const tier = isBlind ? 'mid' : getTierKey(sc);
  const gradeText = isBlind
    ? tx(L, 'card.noaaOffline', null, 'NOAA 離線', 'NOAA Offline')
    : (isLocalCloudy
        ? tx(L, 'card.cloudyHere', null, '現場陰天', 'Cloudy Here')
        : (sc ? cleanGradeLabel(sc.grade, L) : tx(L, 'card.updating', null, '更新中', 'Updating')));
  const safeName = String(posName || pos.name || 'Tromsø').trim();
  const slugBase = String(pos.nameEn || pos.name || 'aurora')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28) || 'aurora';
  const dateTag = new Date().toISOString().slice(0, 10);
  const hasCoords = Number.isFinite(Number(pos?.lat)) && Number.isFinite(Number(pos?.lon));
  const inNordic = hasCoords ? isInNordicMetBox(Number(pos.lat), Number(pos.lon)) : true;

  const pillars = [
    { label: tx(L, 'card.pillarClear', null, '晴空率', 'Clear Sky'), val: String(skyVal || '--'), sub: String(skySub || '') },
    { label: tx(L, 'card.pillarAurora', null, '極光活動', 'Aurora'), val: String(aurVal || '--'), sub: String(aurSub || '') },
    { label: tx(L, 'card.pillarDark', null, '夜空暗度', 'Darkness'), val: String(darkVal || '--'), sub: String(darkSub || '') }
  ];

  const peakLine = (!isBlind && bestAurora && bestAurora.time && Number.isFinite(bestAurora.score) && bestAurora.score >= 18)
    ? (bestIsNextNight
        ? tx(L, 'card.peakNext24h', { time: bestAurora.time, score: bestAurora.score },
            `24 小時最佳時段：${bestAurora.time}（指數 ${bestAurora.score}/99）`,
            `Best in 24h: ${bestAurora.time} (Score ${bestAurora.score}/99)`)
        : tx(L, 'card.peakTonight', { time: bestAurora.time, score: bestAurora.score },
            `今晚最佳時段：${bestAurora.time}（指數 ${bestAurora.score}/99）`,
            `Best tonight: ${bestAurora.time} (Score ${bestAurora.score}/99)`))
    : '';

  const rawNights = (Array.isArray(nights3) ? nights3 : []).slice(0, 3);
  const pickNightClear = (n) => {
    if (n?.peakCloudMismatch && Number.isFinite(n?.kpPeakClear)) return n.kpPeakClear;
    if (Number.isFinite(n?.peakClear)) return n.peakClear;
    if (Number.isFinite(n?.bestClearPct)) return n.bestClearPct;
    return Number.isFinite(n?.bestClear) ? n.bestClear : null;
  };
  const hasExplicitBest = !isBlind && rawNights.some(n => Boolean(n?.isBest));
  let bestNightIdx = -1;
  if (!isBlind && !hasExplicitBest) {
    let topScore = 17;
    let topClear = -1;
    rawNights.forEach((n, idx) => {
      if (n?.kpAvailable === false) return;
      const s = Number.isFinite(n?.bestNightScore) ? n.bestNightScore : -1;
      const cVal = pickNightClear(n);
      const c = cVal !== null ? cVal : -1;
      if (s > topScore || (s === topScore && s >= 18 && c > topClear)) {
        topScore = s;
        topClear = c;
        bestNightIdx = idx;
      }
    });
  }
  const outlook = rawNights.map((n, idx) => {
    const rowPending = n?.kpAvailable === false;
    const clrVal = pickNightClear(n);
    return {
      day: String(n?.dayLabel || '--'),
      score: (!rowPending && Number.isFinite(n?.bestNightScore)) ? `${n.bestNightScore}` : '--',
      clear: clrVal !== null ? `${clrVal}%` : '--',
      tone: rowPending ? 'muted' : (n?.tone || 'muted'),
      isBest: rowPending ? false : (hasExplicitBest ? Boolean(n?.isBest) : (idx === bestNightIdx))
    };
  });

  const footerMeta = inNordic
    ? tx(L, 'card.footerNordic', null, 'NOAA SWPC · Yr.no · FMI · 免費無廣告', 'NOAA SWPC · Yr.no · FMI · Free & No-Ads')
    : tx(L, 'card.footerGlobal', null, 'NOAA SWPC · Open-Meteo · 免費無廣告', 'NOAA SWPC · Open-Meteo · Free & No-Ads');

  return {
    lang: L,
    en,
    tier,
    total,
    totalText,
    noaaBlind: isBlind,
    gradeText,
    posName: safeName,
    localTimeStr: String(localTimeStr || ''),
    heroCue: String(heroCue || tx(L, 'card.defaultCue', null, '即時極光與分層雲量雷達', 'Live aurora & cloud radar')),
    pillars,
    peakLine,
    outlook,
    fileName: `aurora-${slugBase}-${dateTag}.png`,
    footerUrl: 'OhWhatIf.com/nordic-aurora-radar',
    footerMeta
  };
}

function drawRoundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// Keep Hangul (\uAC00-\uD7AF) OUT of per-char CJK wrapping so Korean wraps naturally on word (eojeol) spaces
const CJK_CHAR_RE = /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/;
// Full CJK + Japanese gyoto-kinsoku (small kana, prolonged sound mark, middle dot, closing brackets/punct)
const CLOSE_PUNCT_RE = /^[，。、：；！？）】」』》〉ー・ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々〜～….,:;!?)\]”’]+$/;
const OPEN_PUNCT_RE = /^[（(【「『《〈\[“‘]+$/;

/** Tokenize mixed CJK/JA + Korean/Latin strings so CJK/JA wraps per character with kinsoku while Korean/Latin words stay intact */
function tokenizeWrapText(s) {
  const raw = [];
  const runs = s.split(/\s+/).filter(Boolean);
  for (let r = 0; r < runs.length; r++) {
    const run = runs[r];
    if (!CJK_CHAR_RE.test(run)) {
      raw.push({ text: run, spaceBefore: r > 0 });
      continue;
    }
    let buf = '';
    let firstInRun = true;
    const flushBuf = () => {
      if (!buf) return;
      raw.push({ text: buf, spaceBefore: r > 0 && firstInRun });
      buf = '';
      firstInRun = false;
    };
    for (const ch of run) {
      if (CJK_CHAR_RE.test(ch)) {
        flushBuf();
        raw.push({ text: ch, spaceBefore: r > 0 && firstInRun });
        firstInRun = false;
      } else {
        buf += ch;
      }
    }
    flushBuf();
  }
  // Kinsoku: keep closing punct & Japanese small kana/prolonged marks attached to preceding token; opening punct attached to following
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const tok = raw[i];
    if (CLOSE_PUNCT_RE.test(tok.text) && out.length > 0 && !tok.spaceBefore) {
      out[out.length - 1].text += tok.text;
    } else if (OPEN_PUNCT_RE.test(tok.text) && i + 1 < raw.length && !raw[i + 1].spaceBefore) {
      out.push({ text: tok.text + raw[i + 1].text, spaceBefore: tok.spaceBefore });
      i++;
    } else {
      out.push({ ...tok });
    }
  }
  return out;
}

export function wrapLines(ctx, text, maxWidth, maxLines = 2) {
  const s = String(text || '').trim();
  const limit = Math.max(1, Math.floor(maxLines));
  if (!s) return [];
  if (ctx.measureText(s).width <= maxWidth) return [s];

  const tokens = tokenizeWrapText(s);
  const lines = [];
  let cur = '';
  let truncated = false;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const sep = (cur && tok.spaceBefore) ? ' ' : '';
    const next = cur ? `${cur}${sep}${tok.text}` : tok.text;
    if (ctx.measureText(next).width <= maxWidth) {
      cur = next;
      continue;
    }
    if (lines.length < limit - 1) {
      if (cur) {
        lines.push(cur);
        cur = tok.text;
      } else {
        // Single token wider than maxWidth on a non-final line: keep it as its own line
        lines.push(tok.text);
        cur = '';
      }
    } else {
      // On the final allowed line: append remaining context so we trim right at maxWidth
      cur = next;
      truncated = true;
      break;
    }
  }
  if (cur && lines.length < limit) lines.push(cur);

  // Trim any single oversized line or overflowed final line with a clean ellipsis
  for (let idx = 0; idx < lines.length; idx++) {
    let line = lines[idx];
    const isFinalOverflow = (idx === limit - 1) && truncated;
    if (ctx.measureText(line).width > maxWidth || isFinalOverflow) {
      let base = line.replace(/[，。、：；·\s…]+$/u, '').trimEnd();
      if (isFinalOverflow && base && ctx.measureText(`${base}…`).width <= maxWidth) {
        lines[idx] = `${base}…`;
        continue;
      }
      base = line.replace(/…+$/, '').trimEnd();
      while (base.length > 1 && ctx.measureText(`${base}…`).width > maxWidth) {
        base = base.slice(0, -1).trimEnd();
      }
      base = base.replace(/[，。、：；·\s]+$/u, '') || base;
      lines[idx] = `${base}…`;
    }
  }
  return lines;
}

/** Render a 1080×1350 dark-OLED forecast card onto a Canvas element */
export function renderShareCardCanvas(payload, canvasOpt = null) {
  const canvas = canvasOpt || document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const L = resolveLang(payload.lang ?? payload.en, 'zh');
  const pal = TIER_PALETTE[payload.tier] || TIER_PALETTE.low;
  const fontStack = CANVAS_FONT_STACKS[L] || CANVAS_FONT_STACKS.zh;

  // 1. Deep Arctic night OLED backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, 0, CARD_H);
  bgGrad.addColorStop(0, '#070b14');
  bgGrad.addColorStop(0.55, '#09101d');
  bgGrad.addColorStop(1, '#06080f');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Atmospheric aurora glow behind centerpiece
  const glow = ctx.createRadialGradient(CARD_W * 0.5, 390, 40, CARD_W * 0.5, 390, 480);
  glow.addColorStop(0, pal.glow);
  glow.addColorStop(1, 'rgba(7, 11, 20, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_W, 920);

  // Subtle decorative stars (deterministic coordinates, zero flicker)
  ctx.fillStyle = 'rgba(226, 232, 240, 0.32)';
  const stars = [[120, 140, 2], [230, 95, 1.5], [880, 120, 2.2], [950, 220, 1.5], [160, 310, 1.6], [920, 360, 1.8], [760, 88, 1.4], [320, 180, 1.2]];
  for (const [sx, sy, sr] of stars) {
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Top Brand & Timestamp Bar
  ctx.fillStyle = '#94a3b8';
  ctx.font = `700 26px ${fontStack}`;
  ctx.textAlign = 'left';
  ctx.fillText('AURORA RADAR', 72, 92);

  if (payload.localTimeStr) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `600 26px ${fontStack}`;
    ctx.fillText(payload.localTimeStr, CARD_W - 72, 92);
  }

  // Location Headline
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f8fafc';
  ctx.font = `800 54px ${fontStack}`;
  const locLines = wrapLines(ctx, payload.posName, CARD_W - 144, 1);
  ctx.fillText(locLines[0] || payload.posName, CARD_W / 2, 186);

  // 3. Center Score Ring & Grade Badge
  const cx = CARD_W / 2;
  const cy = 408;
  const r = 152;
  ctx.lineWidth = 14;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  const frac = payload.noaaBlind ? 0.08 : Math.max(0.03, Math.min(1, payload.total / 99));
  ctx.lineCap = 'round';
  ctx.strokeStyle = pal.accent;
  ctx.beginPath();
  ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
  ctx.stroke();

  const fitFont = (weight, startPx, minPx, text, maxW) => {
    let px = startPx;
    ctx.font = `${weight} ${px}px ${fontStack}`;
    while (px > minPx && ctx.measureText(text).width > maxW) {
      px -= 2;
      ctx.font = `${weight} ${px}px ${fontStack}`;
    }
    return px;
  };

  ctx.fillStyle = '#94a3b8';
  const ringLbl = tx(L, 'card.ringLabel', null, '觀測指數 · 0–99', 'SCORE · 0–99');
  fitFont(700, 21, 15, ringLbl, 196);
  ctx.fillText(ringLbl, cx, cy - 68);

  ctx.fillStyle = '#ffffff';
  ctx.font = `900 124px ${fontStack}`;
  ctx.fillText(String(payload.totalText ?? payload.total), cx, cy + 40);

  // Grade pill inside ring bottom (bounded inside ring chord width across all 5 scripts)
  fitFont(800, 28, 18, payload.gradeText, 224);
  const badgeW = Math.min(268, Math.max(128, ctx.measureText(payload.gradeText).width + 44));
  drawRoundRect(ctx, cx - badgeW / 2, cy + 68, badgeW, 46, 23);
  ctx.fillStyle = pal.badgeBg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = pal.badgeBorder;
  ctx.stroke();
  ctx.fillStyle = pal.accent;
  ctx.fillText(payload.gradeText, cx, cy + 101);

  // 4. Hero Action Cue
  ctx.fillStyle = '#f1f5f9';
  ctx.font = `800 36px ${fontStack}`;
  const cueLines = wrapLines(ctx, payload.heroCue, CARD_W - 144, 2);
  cueLines.forEach((line, i) => {
    ctx.fillText(line, cx, 636 + i * 48);
  });

  // 5. Three-Pillar Metric Cards
  const cardTop = 742;
  const cardGap = 24;
  const cardW = (CARD_W - 144 - cardGap * 2) / 3;
  const cardH = 188;
  payload.pillars.forEach((p, idx) => {
    const x = 72 + idx * (cardW + cardGap);
    drawRoundRect(ctx, x, cardTop, cardW, cardH, 26);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#94a3b8';
    fitFont(700, 24, 17, p.label, cardW - 24);
    ctx.fillText(p.label, x + cardW / 2, cardTop + 48);

    ctx.fillStyle = '#ffffff';
    const valPx = fitFont(800, 48, 28, p.val, cardW - 32);
    const valY = cardTop + 114 - Math.round((48 - valPx) * 0.18);
    ctx.fillText(p.val, x + cardW / 2, valY);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = `600 22px ${fontStack}`;
    const subLine = wrapLines(ctx, p.sub, cardW - 28, 1)[0] || '';
    ctx.fillText(subLine, x + cardW / 2, cardTop + 158);
  });

  // 6. Peak Window Strip + 3-Night Mini Outlook
  let nextY = 964;
  if (payload.peakLine) {
    drawRoundRect(ctx, 72, nextY, CARD_W - 144, 68, 20);
    ctx.fillStyle = pal.badgeBg;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = pal.badgeBorder;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    fitFont(700, 27, 20, payload.peakLine, CARD_W - 144 - 36);
    ctx.fillText(payload.peakLine, cx, nextY + 44);
    nextY += 92;
  }

  if (payload.outlook.length) {
    const outW = (CARD_W - 144 - 24 * (payload.outlook.length - 1)) / payload.outlook.length;
    const outH = 128;
    payload.outlook.forEach((o, i) => {
      const x = 72 + i * (outW + 24);
      drawRoundRect(ctx, x, nextY, outW, outH, 22);
      ctx.fillStyle = o.isBest ? 'rgba(52, 211, 153, 0.11)' : 'rgba(255, 255, 255, 0.035)';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = o.isBest ? 'rgba(52, 211, 153, 0.40)' : 'rgba(255, 255, 255, 0.09)';
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = o.isBest ? '#6ee7b7' : '#94a3b8';
      const dayTxt = o.isBest ? `★ ${o.day}` : o.day;
      fitFont(700, 23, 17, dayTxt, outW - 20);
      ctx.fillText(dayTxt, x + outW / 2, nextY + 38);

      if (o.score !== '--') {
        ctx.font = `800 38px ${fontStack}`;
        const numW = ctx.measureText(o.score).width;
        ctx.font = `600 22px ${fontStack}`;
        const maxW = ctx.measureText('/99').width;
        const startX = x + outW / 2 - (numW + maxW) / 2;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 38px ${fontStack}`;
        ctx.fillText(o.score, startX, nextY + 84);
        ctx.fillStyle = '#94a3b8';
        ctx.font = `600 22px ${fontStack}`;
        ctx.fillText('/99', startX + numW, nextY + 84);
        ctx.textAlign = 'center';
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 38px ${fontStack}`;
        ctx.fillText(o.score, x + outW / 2, nextY + 84);
      }

      ctx.fillStyle = '#94a3b8';
      const clrTxt = tx(L, 'card.outlookClear', { clear: o.clear }, `晴空 ${o.clear}`, `Clear ${o.clear}`);
      fitFont(600, 20, 15, clrTxt, outW - 20);
      ctx.fillText(clrTxt, x + outW / 2, nextY + 112);
    });
  }

  // 7. Stacked Centered 2-Row Footer (zero horizontal collision across all fonts & locales)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(72, CARD_H - 118);
  ctx.lineTo(CARD_W - 72, CARD_H - 118);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#34d399';
  fitFont(800, 26, 20, payload.footerUrl, CARD_W - 144);
  ctx.fillText(payload.footerUrl, cx, CARD_H - 76);

  ctx.fillStyle = '#94a3b8';
  fitFont(600, 21, 17, payload.footerMeta, CARD_W - 144);
  ctx.fillText(payload.footerMeta, cx, CARD_H - 40);

  return canvas;
}

/** Export PNG Blob and invoke native share sheet (or instant PNG download fallback) */
export async function exportShareCardPng(payload, shareUrl = '') {
  const canvas = renderShareCardCanvas(payload);
  if (!canvas) return { ok: false, method: 'unsupported' };
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return { ok: false, method: 'blob-error' };

  const file = typeof File !== 'undefined' ? new File([blob], payload.fileName, { type: 'image/png' }) : null;
  if (file && typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && typeof navigator.share === 'function') {
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `${payload.posName} · ${payload.total}/99`,
          text: `${payload.posName} · ${payload.heroCue}${shareUrl ? `\n${shareUrl}` : ''}`
        });
        return { ok: true, method: 'native-share' };
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return { ok: true, method: 'aborted' };
    }
  }

  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = payload.fileName;
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 4000);
  return { ok: true, method: 'download' };
}
