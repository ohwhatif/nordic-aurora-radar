#!/usr/bin/env node
/**
 * Nordic Aurora Radar — Deterministic Visual Audit Pack & Pixel-Level RGB Guard
 *
 * Serves the REAL production index.html + styles.css + src/*.js in headless Chrome
 * to generate 3 VLM-ready composite review sheets (13 real-app states across Mobile,
 * Tablet, Desktop 1024/1280, Tab 1/2/3, Centered Modals, Pure-OLED Standby HUD & Red Mode)
 * AND performs deterministic PNG pixel-level RGB verification:
 *   1. Red-Mode Night Vision Zero-Blue-Light Pixel Gate (1280x800 full-frame RGB audit)
 *   2. Pure-OLED Standby HUD True #000000 Canvas Pixel Gate (1280x800 OLED margin audit)
 *
 * Zero external dependencies — pure Node 22 built-ins + headless Chrome.
 * Usage: node scripts/visual-audit.mjs [--out /path/to/output]
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const outFlagIdx = process.argv.indexOf('--out');
const OUT_DIR = path.resolve(
  outFlagIdx >= 0 && process.argv[outFlagIdx + 1]
    ? process.argv[outFlagIdx + 1]
    : '/tmp/aurora-visual-audit'
);
fs.mkdirSync(OUT_DIR, { recursive: true });

const chrome = ['google-chrome', 'chromium', 'chromium-browser'].find(b => {
  try { execFileSync('which', [b], { stdio: 'pipe' }); return true; } catch { return false; }
});
if (!chrome) {
  console.error('ERROR: No Chrome/Chromium binary available for visual audit.');
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

/** Minimal zero-dep PNG 8-bit RGB/RGBA decoder for deterministic pixel-level assertions */
function decodePngRgb(filePath) {
  const buf = fs.readFileSync(filePath);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!buf.subarray(0, 8).equals(sig)) throw new Error(`Invalid PNG signature: ${filePath}`);
  let off = 8;
  let width = 0, height = 0, bitDepth = 0, colorType = 0;
  const idatChunks = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString('ascii');
    const data = buf.subarray(off + 8, off + 8 + len);
    off += 12 + len;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported PNG format: depth=${bitDepth} colorType=${colorType}`);
  }
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const pixels = new Uint8Array(width * height * bpp);
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
  };
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const rowStart = y * (stride + 1) + 1;
    const outStart = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[rowStart + x];
      const a = x >= bpp ? pixels[outStart + x - bpp] : 0;
      const b = y > 0 ? pixels[outStart - stride + x] : 0;
      const c = (x >= bpp && y > 0) ? pixels[outStart - stride + x - bpp] : 0;
      let recon = val;
      if (filter === 1) recon = (val + a) & 0xff;
      else if (filter === 2) recon = (val + b) & 0xff;
      else if (filter === 3) recon = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) recon = (val + paeth(a, b, c)) & 0xff;
      pixels[outStart + x] = recon;
    }
  }
  return { width, height, bpp, pixels };
}

const SKY_CAM_SVG = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 380">
  <defs>
    <radialGradient id="sky" cx="50%" cy="62%" r="65%">
      <stop offset="0%" stop-color="#194e42"/><stop offset="45%" stop-color="#0b2234"/><stop offset="100%" stop-color="#040a14"/>
    </radialGradient>
    <linearGradient id="ribbon" x1="0" y1="0" x2="1" y2="0.3">
      <stop offset="0%" stop-color="#58dba4" stop-opacity="0.1"/>
      <stop offset="35%" stop-color="#58dba4" stop-opacity="0.72"/>
      <stop offset="68%" stop-color="#69f0b8" stop-opacity="0.88"/>
      <stop offset="100%" stop-color="#9e6cff" stop-opacity="0.2"/>
    </linearGradient>
  </defs>
  <rect width="640" height="380" fill="url(#sky)"/>
  <circle cx="320" cy="190" r="172" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="1"/>
  <path d="M120,210 Q240,95 365,155 T535,140 L520,195 Q380,220 265,175 T135,245 Z" fill="url(#ribbon)" opacity="0.85"/>
  <path d="M165,165 Q295,70 430,130 T520,115" fill="none" stroke="#98ffd2" stroke-width="10" stroke-linecap="round" opacity="0.5"/>
  <circle cx="215" cy="95" r="1.5" fill="#fff" opacity="0.8"/><circle cx="420" cy="82" r="1.8" fill="#fff" opacity="0.9"/>
  <text x="20" y="32" fill="#cfe9ff" font-family="system-ui,sans-serif" font-size="13" font-weight="600">Tromsø Ramfjordmoen All-Sky · LIVE</text>
  <text x="20" y="362" fill="#89a0ba" font-family="system-ui,sans-serif" font-size="11">All-Sky 6s exposure · UiT / TGO</text>
</svg>`)}`;

const OVATION_SVG = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">
  <rect width="640" height="360" fill="#050b16"/>
  <circle cx="320" cy="180" r="148" fill="#091527" stroke="rgba(255,255,255,0.12)" stroke-width="1"/>
  <ellipse cx="320" cy="185" rx="108" ry="86" fill="none" stroke="#58dba4" stroke-width="22" opacity="0.45"/>
  <ellipse cx="320" cy="185" rx="108" ry="86" fill="none" stroke="#85f7c2" stroke-width="8" opacity="0.8"/>
  <circle cx="332" cy="108" r="5" fill="#ffbe55"/>
  <text x="342" y="112" fill="#f3f6fc" font-family="system-ui,sans-serif" font-size="12" font-weight="600">Tromsø 69.6°N</text>
  <text x="20" y="28" fill="#cfe9ff" font-family="system-ui,sans-serif" font-size="13" font-weight="600">NOAA SWPC OVATION Prime — Northern Hemisphere</text>
</svg>`)}`;

const WINDY_HTML = `<!doctype html><html><body style="margin:0;background:#081629;color:#cfe4fa;font-family:system-ui,sans-serif;display:flex;flex-direction:column;justify-content:space-between;height:100vh;padding:16px;box-sizing:border-box;background-image:radial-gradient(circle at 28% 36%,rgba(88,219,164,.16),transparent 42%),radial-gradient(circle at 72% 58%,rgba(126,184,255,.22),transparent 48%),linear-gradient(135deg,#071324 0%,#0d223c 100%);">
  <div style="display:flex;justify-content:space-between;align-items:center;">
    <span style="background:rgba(6,13,24,.78);border:1px solid rgba(255,255,255,.15);padding:5px 10px;border-radius:99px;font-size:12px;font-weight:600;">Windy · ECMWF Clouds · Tromsø 69.65°N</span>
    <span style="font-size:11px;color:#8ea6c2;">Low / Mid / High Cloud Layer</span>
  </div>
  <div style="position:relative;flex:1;display:flex;align-items:center;justify-content:center;">
    <div style="width:16px;height:16px;border-radius:50%;background:#58dba4;box-shadow:0 0 0 8px rgba(88,219,164,.22),0 0 24px rgba(88,219,164,.65);"></div>
    <span style="margin-left:10px;font-size:13px;font-weight:600;color:#f3f6fc;">Tromsø (8% cloud)</span>
  </div>
  <div style="display:flex;justify-content:space-between;font-size:11px;color:#8ea6c2;">
    <span>Skibotn 12% · Kilpisjärvi 18% · Senja 64%</span><span>ECMWF HRES 9km</span>
  </div>
</body></html>`;

function buildInterceptor({ lang = 'zh', tab = 'now', modal = '', standby = false, red = false, rootPx = 16, langMenu = false }) {
  const FIXED_MS = Date.UTC(2026, 10, 25, 20, 5, 0);
  return `<script>
(() => {
  const origSetInterval = window.setInterval.bind(window);
  const origClearInterval = window.clearInterval.bind(window);
  window.setInterval = () => 0;
  const FIXED_MS = ${FIXED_MS};
  const OrigDate = Date;
  class MockDate extends OrigDate {
    constructor(...args) { if (args.length === 0) super(FIXED_MS); else super(...args); }
    static now() { return FIXED_MS; }
  }
  MockDate.UTC = OrigDate.UTC;
  MockDate.parse = OrigDate.parse;
  window.Date = MockDate;

  document.documentElement.style.fontSize = '${rootPx}px';
  const _memStore = new Map([
    ['aurora_lang_v4', ${JSON.stringify(lang)}],
    ['aurora_red_v1', ${JSON.stringify(red ? '1' : '0')}]
  ]);
  try {
    Object.defineProperty(window, 'localStorage', {
      value: {
        getItem: (k) => (_memStore.has(k) ? _memStore.get(k) : null),
        setItem: (k, v) => _memStore.set(String(k), String(v)),
        removeItem: (k) => _memStore.delete(String(k)),
        clear: () => _memStore.clear()
      }, configurable: true
    });
  } catch {}
  if (navigator.serviceWorker) Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });

  const baseMs = Math.floor(FIXED_MS / 3600000) * 3600000;
  function makeMetSeries(cloudArr, tempC = -5.0) {
    const out = [];
    for (let h = 0; h < 72; h++) {
      const ts = baseMs + h * 3600000;
      const cld = cloudArr[h % cloudArr.length];
      out.push({
        time: new OrigDate(ts).toISOString().replace(/\\.000Z$/, 'Z'),
        data: {
          instant: { details: { air_temperature: tempC, wind_speed: 3.1, cloud_area_fraction: cld, cloud_area_fraction_low: Math.round(cld * 0.7), cloud_area_fraction_medium: Math.round(cld * 0.2), cloud_area_fraction_high: Math.round(cld * 0.1), fog_area_fraction: 0 } },
          next_1_hours: { details: { precipitation_amount: 0 } }
        }
      });
    }
    return { properties: { meta: { updated_at: new OrigDate(FIXED_MS - 180000).toISOString() }, timeseries: out } };
  }
  function makeOmPoint(cloudArr, tempC = -5.0) {
    const time = [], cloud = [], low = [], mid = [], high = [], temp = [], wind = [], precip = [], wc = [], vis = [];
    for (let h = 0; h < 72; h++) {
      const ts = baseMs + h * 3600000;
      const cld = cloudArr[h % cloudArr.length];
      time.push(Math.floor(ts / 1000));
      cloud.push(cld); low.push(Math.round(cld * 0.7)); mid.push(Math.round(cld * 0.2)); high.push(Math.round(cld * 0.1));
      temp.push(tempC); wind.push(11); precip.push(0); wc.push(cld > 75 ? 3 : 1); vis.push(18000);
    }
    return {
      timezone: 'Europe/Oslo', utc_offset_seconds: 3600,
      current: { time: Math.floor((FIXED_MS - 300000) / 1000), interval: 900, cloud_cover: cloud[0], temperature_2m: tempC, wind_speed_10m: 11, precipitation: 0, weather_code: 1 },
      hourly: { time, temperature_2m: temp, wind_speed_10m: wind, cloud_cover: cloud, cloud_cover_low: low, cloud_cover_mid: mid, cloud_cover_high: high, precipitation: precip, weather_code: wc, visibility: vis, cloud_cover_best_match: cloud, cloud_cover_low_best_match: low, cloud_cover_mid_best_match: mid, cloud_cover_high_best_match: high, cloud_cover_ecmwf_ifs025: cloud, cloud_cover_low_ecmwf_ifs025: low, cloud_cover_mid_ecmwf_ifs025: mid, cloud_cover_high_ecmwf_ifs025: high }
    };
  }

  const kp1mRows = [{ time_tag: new OrigDate(FIXED_MS - 120000).toISOString().slice(0, 19), estimated_kp: 5.0, kp_index: 5 }];
  const kpFcRows = [
    ['time_tag', 'kp', 'observed', 'noaa_scale'],
    ['2026-11-25 18:00:00', '5.00', 'estimated', 'G1'],
    ['2026-11-25 21:00:00', '5.00', 'predicted', 'G1'],
    ['2026-11-26 00:00:00', '4.33', 'predicted', null],
    ['2026-11-26 03:00:00', '3.67', 'predicted', null],
    ['2026-11-26 18:00:00', '4.67', 'predicted', null],
    ['2026-11-26 21:00:00', '5.00', 'predicted', 'G1'],
    ['2026-11-27 00:00:00', '4.00', 'predicted', null],
    ['2026-11-27 18:00:00', '3.00', 'predicted', null],
    ['2026-11-27 21:00:00', '3.33', 'predicted', null]
  ];
  const magRows = Array.from({ length: 120 }, (_, i) => ({
    time_tag: new OrigDate(FIXED_MS - (120 - i) * 60000).toISOString().slice(0, 19),
    active: true, bz_gsm: i > 85 ? -8.4 : -4.2, bt: 11.2
  }));
  const windRows = Array.from({ length: 120 }, (_, i) => ({
    time_tag: new OrigDate(FIXED_MS - (120 - i) * 60000).toISOString().slice(0, 19),
    active: true, proton_speed: 560, proton_density: 8.5
  }));
  const ovCoords = [];
  for (let la = 50; la <= 85; la += 2) ovCoords.push([19, la, 68]);

  const mkResp = (body, ct = 'application/json') =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200, headers: { 'Content-Type': ct } });

  const origFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : (input?.url || '');
    if (url.startsWith(location.origin) || url.startsWith('/') || url.startsWith('./')) return origFetch(input, init);
    if (url.includes('rtsw_mag_1m.json')) return mkResp(magRows);
    if (url.includes('rtsw_wind_1m.json')) return mkResp(windRows);
    if (url.includes('planetary_k_index_1m.json')) return mkResp(kp1mRows);
    if (url.includes('ovation_aurora_latest.json')) return mkResp({ coordinates: ovCoords });
    if (url.includes('aurora-nowcast-hemi-power.txt')) return mkResp('2026-11-25_20:00  2026-11-25_20:00   68   68', 'text/plain');
    if (url.includes('noaa-planetary-k-index-forecast.json')) return mkResp(kpFcRows);
    if (url.includes('noaa-scales.json')) return mkResp({ '0': { DateStamp: '2026-11-25', G: { Scale: '1' } }, '1': { DateStamp: '2026-11-26', G: { Scale: '1' } }, '2': { DateStamp: '2026-11-27', G: { Scale: '0' } } });
    if (url.includes('geospace_pred_est_kp_1_hour.json')) return mkResp([{ model_prediction_time: new OrigDate(FIXED_MS + 3600000).toISOString(), k: 5.0 }]);
    if (url.includes('kyoto-dst.json')) return mkResp([['time_tag', 'dst'], ['2026-11-25 19:00:00', '-48']]);
    if (url.includes('api.met.no/weatherapi/locationforecast')) return mkResp(makeMetSeries([8, 10, 12, 16, 22, 30, 35, 25, 18, 14, 10, 12]));
    if (url.includes('api.met.no/weatherapi/nowcast')) return new Response('', { status: 422 });
    if (url.includes('open-meteo.com')) {
      const u = new URL(url);
      const lats = (u.searchParams.get('latitude') || '69.65').split(',');
      if (lats.length > 1) {
        const clouds = [12, 18, 26, 44, 68, 76, 35, 20, 15, 22, 58, 62, 16, 28, 40, 50];
        return mkResp(lats.map((_, idx) => makeOmPoint([clouds[idx % clouds.length], clouds[(idx + 1) % clouds.length]], -6.5 + (idx % 4))));
      }
      return mkResp(makeOmPoint([8, 10, 14, 18, 24, 32, 30, 22, 18, 16, 20, 22]));
    }
    if (url.includes('mesonet.agron.iastate.edu')) {
      return mkResp({ data: [{ valid: '2026-11-25 19:50', station: 'ENTC', tmpf: 23, sknt: 6, skyc1: 'FEW', skyl1: 4500, vsby: 10 }] });
    }
    if (url.includes('space.fmi.fi')) {
      const rows = Array.from({ length: 30 }, (_, i) => {
        const t = new OrigDate(FIXED_MS - (30 - i) * 60000).toISOString().slice(0, 19) + 'Z';
        const v = i > 20 ? -145 - (i - 20) * 6 : -35 - i * 3;
        return \`\${t}  \${v}\`;
      }).join('\\n');
      return mkResp(rows, 'text/plain');
    }
    return mkResp([]);
  };

  window.addEventListener('load', () => {
    const check = origSetInterval(() => {
      const busy = document.body.classList.contains('is-loading') || document.body.classList.contains('is-syncing');
      const hl = document.getElementById('vHeadline');
      if (busy || !hl || !hl.textContent || hl.textContent === '—' || hl.textContent.includes('同步') || hl.textContent.includes('Syncing')) return;
      origClearInterval(check);
      setTimeout(() => {
        const tab = ${JSON.stringify(tab)};
        const modal = ${JSON.stringify(modal)};
        const isDesk = window.innerWidth >= 1024;
        if (tab === 'dir') (isDesk ? document.getElementById('railNavDir') : document.getElementById('navDir'))?.click();
        if (tab === 'sat') {
          (isDesk ? document.getElementById('railNavSat') : document.getElementById('navSat'))?.click();
          setTimeout(() => {
            const cam = document.getElementById('skyCamImg');
            if (cam) {
              cam.style.display = 'block'; cam.style.opacity = '1';
              cam.src = ${JSON.stringify(SKY_CAM_SVG)};
              cam.closest('.sat-img-wrap')?.classList.remove('is-loading');
              const err = document.getElementById('skyCamErr'); if (err) err.style.display = 'none';
            }
            const ov = document.getElementById('ovationImg');
            if (ov) {
              ov.style.display = 'block'; ov.style.opacity = '1';
              ov.src = ${JSON.stringify(OVATION_SVG)};
              ov.closest('.sat-img-wrap')?.classList.remove('is-loading');
              const err = document.getElementById('ovationErr'); if (err) err.style.display = 'none';
            }
            const wf = document.getElementById('windyFrame');
            if (wf) { wf.src = '/mock-windy'; wf.closest('.sat-img-wrap')?.classList.remove('is-loading'); }
          }, 300);
        }
        if (modal === 'city') document.getElementById('pickBtn')?.click();
        if (modal === 'trust') (isDesk ? document.getElementById('railTrustBtn') : document.getElementById('trustBtn'))?.click();
        if (${JSON.stringify(langMenu)}) {
          if (isDesk) document.getElementById('railLangBtn')?.click();
          else { document.getElementById('trustBtn')?.click(); document.getElementById('langBtn')?.click(); }
        }
        if (${JSON.stringify(standby)}) (isDesk ? document.getElementById('railStandbyBtn') : document.getElementById('alertBtn'))?.click();
      }, 180);
    }, 80);
  });
})();
</script>`;
}

const indexHtmlRaw = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  if (u.pathname === '/mock-windy') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(WINDY_HTML);
    return;
  }
  if (u.pathname === '/sheet-1') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><meta charset="utf-8"><style>
      body { margin:0; padding:26px; background:#040812; color:#f4f7fc; font-family:-apple-system,"PingFang TC","Noto Sans TC",sans-serif; }
      h1 { margin:0 0 18px; font-size:26px; font-weight:700; }
      .grid { display:grid; grid-template-columns:1280px 1280px; gap:26px; }
      .lbl { font-size:16px; font-weight:600; color:#58dba4; margin-bottom:8px; }
      iframe { border:1.5px solid rgba(255,255,255,.2); border-radius:18px; display:block; background:#08101c; }
    </style></head><body>
      <h1>Visual Audit Sheet 1 — macOS Desktop Observatory (1280×800 · Vibrancy Sidebar · Panoramic Bento · Mission-Control Wall · OLED HUD)</h1>
      <div class="grid">
        <div><div class="lbl">1. Tab 1 總覽 (1280×800 · 左側 macOS 毛玻璃側邊欄 ＋ 全景 Hero ＋ 等高 Bento)</div><iframe src="/render?lang=zh&tab=now&rootPx=16" width="1280" height="800" scrolling="no"></iframe></div>
        <div><div class="lbl">2. Tab 2 找晴空 (1280×800 · 側邊欄 ＋ 左欄固定 360° 雷達 ＋ 右欄晴空路線)</div><iframe src="/render?lang=zh&tab=dir&rootPx=16" width="1280" height="800" scrolling="no"></iframe></div>
        <div><div class="lbl">3. Tab 3 觀測地圖 (1280×980 · 左雙監控天球＋OVATION ＋ 右側全高 Windy 雲圖牆)</div><iframe src="/render?lang=zh&tab=sat&rootPx=16" width="1280" height="980" scrolling="no"></iframe></div>
        <div><div class="lbl">4. 純黑 OLED 待機模式 HUD (1280×800 · #000000 全屏四欄巨字看板)</div><iframe src="/render?lang=zh&tab=now&standby=1&rootPx=16" width="1280" height="800" scrolling="no"></iframe></div>
      </div>
    </body></html>`);
    return;
  }
  if (u.pathname === '/sheet-2') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><meta charset="utf-8"><style>
      body { margin:0; padding:26px; background:#040812; color:#f4f7fc; font-family:-apple-system,"PingFang TC","Noto Sans TC",sans-serif; }
      h1 { margin:0 0 18px; font-size:26px; font-weight:700; }
      .grid { display:grid; grid-template-columns:1280px 1280px; gap:26px; }
      .lbl { font-size:16px; font-weight:600; color:#7cc0f0; margin-bottom:8px; }
      iframe { border:1.5px solid rgba(255,255,255,.2); border-radius:18px; display:block; background:#08101c; }
    </style></head><body>
      <h1>Visual Audit Sheet 2 — Tight 1024 EN · Centered Modals (z-index Above Sidebar) · Desktop Red Mode</h1>
      <div class="grid">
        <div><div class="lbl">1. Desktop Tight 1024×768 EN (macOS 側邊欄 ＋ 全景 Bento ＋ 自然分號英文)</div><iframe src="/render?lang=en&tab=now&rootPx=16" width="1024" height="768" scrolling="no"></iframe></div>
        <div><div class="lbl" style="color:#ff867c">2. Desktop 1280×800 紅光夜視 (側邊欄＋主畫布全畫面零藍光像素驗證)</div><iframe src="/render?lang=zh&tab=now&red=1&rootPx=16" width="1280" height="800" scrolling="no"></iframe></div>
        <div><div class="lbl">3. Desktop 1280×800 切換地點彈窗 (#picker 置中覆蓋側邊欄)</div><iframe src="/render?lang=zh&tab=now&modal=city&rootPx=16" width="1280" height="800" scrolling="no"></iframe></div>
        <div><div class="lbl">4. Desktop 1280×800 設定與指數說明彈窗 (#trustSheet 置中對話框)</div><iframe src="/render?lang=zh&tab=now&modal=trust&rootPx=16" width="1280" height="800" scrolling="no"></iframe></div>
      </div>
    </body></html>`);
    return;
  }
  if (u.pathname === '/sheet-3') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><meta charset="utf-8"><style>
      body { margin:0; padding:26px; background:#040812; color:#f4f7fc; font-family:-apple-system,"PingFang TC","Noto Sans TC",sans-serif; }
      h1 { margin:0 0 18px; font-size:26px; font-weight:700; }
      .row { display:flex; gap:24px; align-items:flex-start; }
      .lbl { font-size:15px; font-weight:600; color:#58dba4; margin-bottom:8px; }
      iframe { border:1.5px solid rgba(255,255,255,.2); border-radius:26px; display:block; background:#08101c; }
    </style></head><body>
      <h1>Visual Audit Sheet 3 — Specialized iPadOS Bento (768×1024) + Real Mobile App (390×844)</h1>
      <div class="row">
        <div><div class="lbl">iPad 768×1024 專屬 Bento (全景分欄 Hero ＋ 下排等高雙欄)</div><iframe src="/render?lang=zh&tab=now&rootPx=17" width="768" height="1024" scrolling="no"></iframe></div>
        <div><div class="lbl">iPad 768×1024 設定彈窗 (置中對話框)</div><iframe src="/render?lang=zh&tab=now&modal=trust&rootPx=17" width="768" height="1024" scrolling="no"></iframe></div>
        <div><div class="lbl">Mobile 390×844 總覽 (極簡圓鈕)</div><iframe src="/render?lang=zh&tab=now&rootPx=17" width="390" height="844" scrolling="no"></iframe></div>
        <div><div class="lbl">Mobile 390×844 純黑 OLED 待機</div><iframe src="/render?lang=zh&tab=now&standby=1&rootPx=17" width="390" height="844" scrolling="no"></iframe></div>
        <div><div class="lbl" style="color:#ff867c">Mobile 390×844 紅光夜視</div><iframe src="/render?lang=zh&tab=now&red=1&rootPx=17" width="390" height="844" scrolling="no"></iframe></div>
      </div>
    </body></html>`);
    return;
  }
  if (u.pathname === '/sheet-5') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><meta charset="utf-8"><style>
      body { margin:0; padding:26px; background:#040812; color:#f4f7fc; font-family:-apple-system,"Noto Sans CJK JP","Noto Sans CJK KR","Noto Sans CJK SC","Noto Sans CJK TC",sans-serif; }
      h1 { margin:0 0 18px; font-size:26px; font-weight:700; }
      .grid-top { display:flex; gap:24px; align-items:flex-start; margin-bottom:24px; }
      .grid-bot { display:flex; gap:24px; align-items:flex-start; }
      .lbl { font-size:15px; font-weight:600; color:#58dba4; margin-bottom:8px; }
      iframe { border:1.5px solid rgba(255,255,255,.22); border-radius:24px; display:block; background:#08101c; }
    </style></head><body>
      <h1>Visual Audit Sheet 5 — v103 5-Locale Global Expansion (JA / KO / zh-Hans + Custom Pickers + Red Mode)</h1>
      <div class="grid-top">
        <div><div class="lbl">1. JA Mobile (390×844 · 日本語 17px)</div><iframe src="/render?lang=ja&tab=now&rootPx=17" width="390" height="844" scrolling="no"></iframe></div>
        <div><div class="lbl">2. KO Mobile (390×844 · 한국어 17px)</div><iframe src="/render?lang=ko&tab=now&rootPx=17" width="390" height="844" scrolling="no"></iframe></div>
        <div><div class="lbl">3. zh-Hans Mobile (390×844 · 简体中文 17px)</div><iframe src="/render?lang=zh-Hans&tab=now&rootPx=17" width="390" height="844" scrolling="no"></iframe></div>
        <div><div class="lbl" style="color:#ff867c">4. Red-Mode #langPickerBar (390×844 · JA)</div><iframe src="/render?lang=ja&tab=now&red=1&langMenu=1&rootPx=17" width="390" height="844" scrolling="no"></iframe></div>
      </div>
      <div class="grid-bot">
        <div><div class="lbl">5. JA Desktop + #railLangMenu Popover (1280×800)</div><iframe src="/render?lang=ja&tab=now&langMenu=1&rootPx=16" width="1280" height="800" scrolling="no"></iframe></div>
        <div><div class="lbl">6. KO Desktop (1280×800 · 한국어)</div><iframe src="/render?lang=ko&tab=now&rootPx=16" width="1280" height="800" scrolling="no"></iframe></div>
      </div>
    </body></html>`);
    return;
  }
  if (u.pathname === '/sheet-4') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><meta charset="utf-8"><style>
      body { margin:0; padding:26px; background:#040812; color:#f4f7fc; font-family:-apple-system,"PingFang TC","Noto Sans TC",sans-serif; }
      h1 { margin:0 0 18px; font-size:26px; font-weight:700; }
      .grid-top { display:flex; gap:24px; align-items:flex-start; margin-bottom:24px; }
      .grid-bot { display:flex; gap:24px; align-items:flex-start; }
      .lbl { font-size:15px; font-weight:600; color:#58dba4; margin-bottom:8px; }
      iframe { border:1.5px solid rgba(255,255,255,.22); border-radius:24px; display:block; background:#08101c; }
    </style></head><body>
      <h1>Visual Audit Sheet 4 — Dedicated iPhone Landscape Cockpit (844×390 / 667×375) &amp; iPad Air Landscape (1180×820)</h1>
      <div class="grid-top">
        <div><div class="lbl">1. iPhone 15 Landscape (844×390 · Tab 1 精簡 50/50 駕駛艙 ＋ 橫向膠囊導覽)</div><iframe src="/render?lang=zh&tab=now&rootPx=17" width="844" height="390" scrolling="no"></iframe></div>
        <div><div class="lbl">2. iPhone 15 Landscape (844×390 · Tab 2 找晴空雙欄雷達)</div><iframe src="/render?lang=zh&tab=dir&rootPx=17" width="844" height="390" scrolling="no"></iframe></div>
        <div><div class="lbl">3. iPhone 15 Landscape (844×390 · 純黑 OLED 零捲動待機 HUD)</div><iframe src="/render?lang=zh&tab=now&standby=1&rootPx=17" width="844" height="390" scrolling="no"></iframe></div>
      </div>
      <div class="grid-bot">
        <div style="display:flex;flex-direction:column;gap:20px;">
          <div><div class="lbl">4. iPhone 15 Landscape (844×390 · Tab 3 觀測地圖雙欄)</div><iframe src="/render?lang=zh&tab=sat&rootPx=17" width="844" height="390" scrolling="no"></iframe></div>
          <div><div class="lbl" style="color:#ff867c">5. iPhone SE Landscape (667×375 · 紅光夜視 50/50 駕駛艙)</div><iframe src="/render?lang=zh&tab=now&red=1&rootPx=16" width="667" height="375" scrolling="no"></iframe></div>
        </div>
        <div><div class="lbl">6. iPad Air Landscape (1180×820 · 專屬側邊欄 ＋ 嚴格 50/50 Bento 觀測台)</div><iframe src="/render?lang=zh&tab=now&rootPx=17" width="1180" height="820" scrolling="no"></iframe></div>
      </div>
    </body></html>`);
    return;
  }
  if (u.pathname === '/render') {
    const lang = u.searchParams.get('lang') || 'zh';
    const tab = u.searchParams.get('tab') || 'now';
    const modal = u.searchParams.get('modal') || '';
    const standby = u.searchParams.get('standby') === '1';
    const red = u.searchParams.get('red') === '1';
    const rootPx = Number(u.searchParams.get('rootPx') || '16');
    const localCsp = `<meta http-equiv="Content-Security-Policy" content="default-src 'self' 'unsafe-inline' data:; img-src 'self' data:; frame-src 'self'; connect-src 'self';"><style>*,*::before,*::after{animation:none!important;transition:none!important;}</style>`;
    const html = indexHtmlRaw
      .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/i, localCsp)
      .replace('<script type="module" src="src/app.js"></script>', `${buildInterceptor({ lang, tab, modal, standby, red, rootPx, langMenu: u.searchParams.get('langMenu') === '1' })}\n<script type="module" src="src/app.js"></script>`);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }
  const rel = u.pathname === '/' ? 'index.html' : u.pathname.replace(/^\/+/, '');
  const full = path.resolve(ROOT, rel);
  if (!full.startsWith(ROOT) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'public, max-age=300' });
  fs.createReadStream(full).pipe(res);
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();

async function capture(urlPath, outFile, w, h, budget = 7500) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const b = attempt === 0 ? budget : budget + 4500;
    try {
      await execFileAsync(chrome, [
        '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--hide-scrollbars',
        `--window-size=${w},${h}`, '--force-device-scale-factor=1', `--virtual-time-budget=${b}`,
        `--screenshot=${outFile}`, `http://127.0.0.1:${port}${urlPath}`
      ], { timeout: 60000 });
    } catch (err) {
      if (attempt === 1) throw err;
    }
    if (fs.existsSync(outFile) && fs.statSync(outFile).size >= 15000) return;
  }
  throw new Error(`Chrome did not produce valid PNG for ${urlPath}: ${outFile}`);
}

function auditRedPixels(filePath, label) {
  const img = decodePngRgb(filePath);
  const { width: w, height: h, bpp, pixels } = img;
  const totalPx = w * h;
  let brightBluePx = 0;
  let greenDomPx = 0;
  const navyMask = new Uint8Array(totalPx);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * bpp;
      const r = pixels[idx], g = pixels[idx + 1], b = pixels[idx + 2];
      if (b > 55 && b >= r * 0.75) brightBluePx++;
      if (g > r + 12 && g > 40) greenDomPx++;
      if (b > r + 6 && b > 14) navyMask[y * w + x] = 1;
    }
  }
  // 2x2 morphological erosion catches any real un-overridden dark-navy surface (#08101c, #0a0f18, #06090f)
  // down to 2x2px with 0% tolerance while ignoring 1px FreeType LCD RGB subpixel font antialiasing fringes.
  let navySurface2x2 = 0;
  for (let y = 0; y < h - 1; y++) {
    const row0 = y * w, row1 = (y + 1) * w;
    for (let x = 0; x < w - 1; x++) {
      if (navyMask[row0 + x] && navyMask[row0 + x + 1] && navyMask[row1 + x] && navyMask[row1 + x + 1]) {
        navySurface2x2++;
      }
    }
  }
  const brightPct = (brightBluePx / totalPx) * 100;
  const greenPct = (greenDomPx / totalPx) * 100;
  if (navySurface2x2 > 0 || brightPct > 0.06 || greenPct > 0.01) {
    console.log(`[FAIL] Red-Mode Dark-Navy-Aware Pixel Guard (${label}): navySurface2x2=${navySurface2x2}px brightBlue=${brightPct.toFixed(4)}% greenDom=${greenPct.toFixed(4)}%`);
    return 1;
  }
  console.log(`[PASS] Red-Mode Dark-Navy-Aware Pixel Guard (${label}, ${totalPx.toLocaleString()} px): navySurface2x2=0px, brightBlue=${brightPct.toFixed(4)}%, greenDom=${greenPct.toFixed(4)}%`);
  return 0;
}

let failures = 0;
console.log('=== NORDIC AURORA RADAR — VISUAL AUDIT PACK & PIXEL-LEVEL RGB GUARD ===');
try {
  // 1. Render 4 VLM-ready composite visual audit sheets (19 real-app states) sequentially to avoid software-compositor OOM/timeouts
  const s1 = path.join(OUT_DIR, 'sheet_1_desktop_4screens.png');
  const s2 = path.join(OUT_DIR, 'sheet_2_desktop_modals_edges.png');
  const s3 = path.join(OUT_DIR, 'sheet_3_tablet_mobile_modals.png');
  const s4 = path.join(OUT_DIR, 'sheet_4_landscape_iphone_ipad.png');
  await capture('/sheet-1', s1, 2660, 1990, 11000);
  await capture('/sheet-2', s2, 2660, 1780, 11000);
  await capture('/sheet-3', s3, 2860, 1140, 11000);
  await capture('/sheet-4', s4, 2640, 1410, 13000);
  const s5 = path.join(OUT_DIR, 'sheet_5_multilocale.png');
  await capture('/sheet-5', s5, 2640, 1820, 13000);
  console.log(`[PASS] Generated 5 composite VLM visual audit sheets (incl. 6 multi-locale states) in ${OUT_DIR}`);

  // 2. Render standalone pixel-audit PNGs for 3-viewport dark-navy-aware Red Mode + Pure-OLED verification
  const redDeskPng = path.join(OUT_DIR, 'pixel_red_1280.png');
  const redPhoneLandPng = path.join(OUT_DIR, 'pixel_red_844x390.png');
  const redStandbyPng = path.join(OUT_DIR, 'pixel_red_standby_844x390.png');
  const oledPng = path.join(OUT_DIR, 'pixel_standby_1280.png');
  await Promise.all([
    capture('/render?lang=zh&tab=now&red=1&rootPx=16', redDeskPng, 1280, 800, 7000),
    capture('/render?lang=zh&tab=now&red=1&rootPx=17', redPhoneLandPng, 844, 390, 7000)
  ]);
  await Promise.all([
    capture('/render?lang=zh&tab=now&red=1&standby=1&rootPx=17', redStandbyPng, 844, 390, 7000),
    capture('/render?lang=zh&tab=now&standby=1&rootPx=16', oledPng, 1280, 800, 7000)
  ]);

  // Pixel Guard A: 3-Viewport Dark-Navy-Aware Red-Mode Zero-Blue-Light Audit
  failures += auditRedPixels(redDeskPng, 'Desktop 1280×800');
  failures += auditRedPixels(redPhoneLandPng, 'iPhone 15 Landscape 844×390');
  failures += auditRedPixels(redStandbyPng, 'Standby HUD Red 844×390');

  // Pixel Guard B: Pure-OLED Standby HUD #000000 canvas margin audit (top/bottom 40px + left/right 40px)
  const oledImg = decodePngRgb(oledPng);
  let borderPx = 0, pureBlackPx = 0;
  for (let y = 0; y < oledImg.height; y++) {
    for (let x = 0; x < oledImg.width; x++) {
      if (y < 40 || y >= oledImg.height - 40 || x < 40 || x >= oledImg.width - 40) {
        borderPx++;
        const idx = (y * oledImg.width + x) * oledImg.bpp;
        if (oledImg.pixels[idx] === 0 && oledImg.pixels[idx + 1] === 0 && oledImg.pixels[idx + 2] === 0) {
          pureBlackPx++;
        }
      }
    }
  }
  const blackPct = (pureBlackPx / borderPx) * 100;
  if (blackPct < 99.0) {
    failures++;
    console.log(`[FAIL] Pure-OLED Standby HUD Pixel Guard: outer canvas #000000 = ${blackPct.toFixed(2)}% (expected >=99%)`);
  } else {
    console.log(`[PASS] Pure-OLED Standby HUD Pixel Guard: outer canvas exact RGB(0,0,0) = ${blackPct.toFixed(2)}%`);
  }
} finally {
  server.close();
}

if (failures > 0) process.exit(1);
