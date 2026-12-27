/**
 * Nordic Aurora Radar — Observatory Registry & Declarative Static i18n
 *
 * Centralizes all static bilingual UI copy and Nordic all-sky observatory
 * metadata so DOM strings never drift between Traditional Chinese and English.
 */

import { TERMS, LOCALE_META, resolveLang } from './glossary.js';
import { tStatic, tLoading, tAria, tSkyCam, tPresetChip, tx } from './locale-runtime.js';
import { isInNordicMetBox, isInFmiNordicBox, findNearestUsgsMagStation, isInUkMagBox, findNearestIntermagnetStation } from './aurora-engine.js';

const pair = (e) => [e.zh, e.en];

export const SKY_CAMS = {
  uit: {
    region: 'nordic',
    lat: 69.35, lon: 20.36, tz: 'Europe/Oslo',
    url: 'https://fox.phys.uit.no/ASC/Latest_ASC01.png',
    page: 'https://fox.phys.uit.no/ASC/',
    capZh: '資料來源：挪威北極大學 UiT 全天空極光相機（Skibotn 天文台，約每分鐘實拍）',
    capEn: 'Source: UiT Tromsø Geophysical Observatory All-Sky Camera (Skibotn, ~1 min live)'
  },
  irf: {
    region: 'nordic',
    lat: 67.84, lon: 20.41, tz: 'Europe/Stockholm',
    url: 'https://www.irf.se/alis/allsky/krn/latest_medium.jpeg',
    page: 'https://www.irf.se/alis/allsky/krn/',
    capZh: '資料來源：瑞典空間物理研究所 IRF Kiruna 全天空相機（約每分鐘實拍）',
    capEn: 'Source: Swedish Institute of Space Physics (IRF Kiruna) Live All-Sky Camera'
  },
  sgo: {
    region: 'nordic',
    lat: 67.37, lon: 26.63, tz: 'Europe/Helsinki',
    url: 'https://www.sgo.fi/Data/RealTime/Kuvat/UCL.jpg',
    page: 'https://www.sgo.fi/Data/RealTime/allsky.php',
    capZh: '資料來源：芬蘭索丹屈萊天文台 SGO 全天空相機（約每分鐘實拍）',
    capEn: 'Source: Sodankylä Geophysical Observatory (SGO Finland) Live All-Sky Camera'
  },
  kho: {
    region: 'nordic',
    lat: 78.15, lon: 16.04, tz: 'Arctic/Longyearbyen',
    url: 'https://kho.unis.no/Quicklooks/kho_sony.jpg',
    page: 'https://kho.unis.no/',
    capZh: '資料來源：挪威斯瓦巴群島 KHO 極地天文台 Sony 全彩極光相機（78°N 即時實拍）',
    capEn: 'Source: Kjell Henriksen Observatory (KHO Svalbard 78°N) Live All-Sky Camera'
  },
  fmi: {
    region: 'nordic',
    isMag: true,
    url: 'https://cdn.fmi.fi/weather-observations/products/magnetic-disturbance-observations/map-latest-en.png',
    page: 'https://en.ilmatieteenlaitos.fi/auroras-and-space-weather',
    capZh: '資料來源：芬蘭氣象局 FMI 北歐地面磁力儀即時擾動圖（橘、紅點＝當地正發生副磁暴）',
    capEn: 'Source: Finnish Meteorological Institute (FMI) Live Nordic Ground Magnetometer Map'
  },
  uaf: {
    region: 'na',
    lat: 65.12, lon: -147.43, tz: 'America/Anchorage',
    url: 'https://optics.gi.alaska.edu/realtime/latest/pkr_latest_rgb.jpg',
    page: 'https://optics.gi.alaska.edu/realtime/latest/',
    capZh: '資料來源：阿拉斯加大學地球物理研究所 UAF Poker Flat 全天空極光相機（Fairbanks 近郊）',
    capEn: 'Source: UAF Geophysical Institute Poker Flat All-Sky Camera (near Fairbanks, AK)'
  },
  amax: {
    region: 'na',
    lat: 62.45, lon: -114.37, tz: 'America/Yellowknife',
    url: 'https://auroramax.phys.ucalgary.ca/recent/recent_480p.jpg',
    page: 'https://auroramax.com/',
    capZh: '資料來源：加拿大太空總署 CSA / 卡加利大學 AuroraMAX 全天空極光相機（Yellowknife）',
    capEn: 'Source: Canadian Space Agency / UCalgary AuroraMAX All-Sky Camera (Yellowknife, NT)'
  },
  na_mag: {
    region: 'na', isMag: true,
    lat: 64.84, lon: -147.72, tz: 'America/Anchorage',
    url: 'https://services.swpc.noaa.gov/images/geospace/geospace_3_hour.png',
    page: 'https://www.spaceweather.gov/products/geospace-geomagnetic-activity-plot',
    capZh: '資料來源：NOAA SWPC Geospace 3 小時即時地磁擾動圖（每分鐘更新）',
    capEn: 'Source: NOAA SWPC Geospace 3-Hour Live Geomagnetic Activity Plot (~1 min live)'
  },
  is_hel: {
    region: 'iceland', isRoadCam: true,
    lat: 64.02, lon: -21.38, tz: 'Atlantic/Reykjavik',
    url: 'https://www.vegagerdin.is/vgdata/vefmyndavelar/hellisheidi_1.jpg',
    page: 'https://umferdin.is/en',
    capZh: '資料來源：冰島公路局 Vegagerðin 官方即時鏡頭（雷克雅維克東側 Hellisheiði，約每 10 分鐘更新）',
    capEn: 'Source: Icelandic Road Administration (Vegagerðin) Live Sky/Road Cam · Hellisheiði (East of Reykjavik)'
  },
  is_thv: {
    region: 'iceland', isRoadCam: true,
    lat: 64.17, lon: -21.30, tz: 'Atlantic/Reykjavik',
    url: 'https://www.vegagerdin.is/vgdata/vefmyndavelar/mosfellsheidi_1.jpg',
    page: 'https://umferdin.is/en',
    capZh: '資料來源：冰島公路局 Vegagerðin 官方即時鏡頭（辛格韋德利 Mosfellsheiði，約每 10 分鐘更新）',
    capEn: 'Source: Icelandic Road Administration (Vegagerðin) Live Sky/Road Cam · Mosfellsheiði (Þingvellir)'
  },
  is_vik: {
    region: 'iceland', isRoadCam: true,
    lat: 63.42, lon: -19.01, tz: 'Atlantic/Reykjavik',
    url: 'https://www.vegagerdin.is/vgdata/vefmyndavelar/vikurvegur_1.jpg',
    page: 'https://umferdin.is/en',
    capZh: '資料來源：冰島公路局 Vegagerðin 官方即時鏡頭（冰島南岸 Vík，約每 10 分鐘更新）',
    capEn: 'Source: Icelandic Road Administration (Vegagerðin) Live Sky/Road Cam · Vík (South Coast)'
  },
  is_hof: {
    region: 'iceland', isRoadCam: true,
    lat: 64.28, lon: -15.05, tz: 'Atlantic/Reykjavik',
    url: 'https://www.vegagerdin.is/vgdata/vefmyndavelar/almannaskard_1.jpg',
    page: 'https://umferdin.is/en',
    capZh: '資料來源：冰島公路局 Vegagerðin 官方即時鏡頭（東南岸 Höfn / 冰河湖區 Almannaskarð，約每 10 分鐘更新）',
    capEn: 'Source: Icelandic Road Administration (Vegagerðin) Live Sky/Road Cam · Almannaskarð (SE Coast, Höfn)'
  },
  is_aku: {
    region: 'iceland', isRoadCam: true,
    lat: 65.47, lon: -18.67, tz: 'Atlantic/Reykjavik',
    url: 'https://www.vegagerdin.is/vgdata/vefmyndavelar/oxnadalsheidi_1.jpg',
    page: 'https://umferdin.is/en',
    capZh: '資料來源：冰島公路局 Vegagerðin 官方即時鏡頭（北部 Akureyri 近郊，約每 10 分鐘更新）',
    capEn: 'Source: Icelandic Road Administration (Vegagerðin) Live Sky/Road Cam · Öxnadalsheiði (near Akureyri)'
  },
  is_myv: {
    region: 'iceland', isRoadCam: true,
    lat: 65.62, lon: -16.58, tz: 'Atlantic/Reykjavik',
    url: 'https://www.vegagerdin.is/vgdata/vefmyndavelar/myvatnsoraefi_1.jpg',
    page: 'https://umferdin.is/en',
    capZh: '資料來源：冰島公路局 Vegagerðin 官方即時鏡頭（北部米湖 Mývatnsöræfi，約每 10 分鐘更新）',
    capEn: 'Source: Icelandic Road Administration (Vegagerðin) Live Sky/Road Cam · Mývatnsöræfi (Lake Mývatn)'
  },
  is_mag: {
    region: 'iceland', isMag: true,
    lat: 64.18, lon: -21.70, tz: 'Atlantic/Reykjavik',
    url: 'https://flux.phys.uit.no/Last24/Last24_lrv1a.gif',
    page: 'https://flux.phys.uit.no/geomag.html',
    capZh: '資料來源：冰島大學 / UiT Leirvogur（LRV）地面磁力儀近 24 小時即時波形（向下驟降＝冰島頭頂副磁暴）',
    capEn: 'Source: University of Iceland / UiT Leirvogur (LRV) Live 24h Ground Magnetometer (sharp H drop = overhead substorm)'
  }
};

/** Declarative [zh, en] text map for every static element ID in index.html */
export const STATIC_TEXT_MAP = {
  langLblTxt: ['語言', 'Language'],
  langValTxt: ['繁體中文', 'English'],
  unitLblTxt: ['溫度單位', 'Temperature'],
  ptrText: ['下拉更新', 'Pull to refresh'],
  lineTipTxt: [
    '若在 App 內建瀏覽器無法使用 GPS，請改用 Safari / Chrome 開啟，或點上方地名切換。',
    'If GPS is blocked in an in-app browser, open in Safari/Chrome or tap the city name above.'
  ],
  gpsSuggestBtn: ['切換到此處', 'Switch here'],
  homeShareCardTxt: ['存成圖卡', 'Save card'],
  homeShareLinkTxt: ['分享連結', 'Share'],
  shareCardBtnTxt: ['存成圖卡', 'Save card'],
  tripLbl: ['我的行程（最多 5 城）', 'My Trip (up to 5 cities)'],
  tripCompareBtn: ['比較今晚晴空', 'Compare tonight'],
  offlineRetryBtn: ['重試', 'Retry'],
  pickerSheetTitle: ['切換觀測地點', 'Choose location'],
  gpsBtnTxt: pair(TERMS.location.useMyLoc),
  refBtnTxt: ['更新', 'Refresh'],
  shareBtnTxt: ['分享', 'Share'],
  pickerGrpNordic: ['北歐極光帶', 'Nordic aurora belt'],
  pickerGrpNa: ['北美與冰島', 'North America & Iceland'],
  pickerGrpAsia: ['亞洲與北亞', 'Asia & Northern Eurasia'],
  pickerGrpSouth: ['南半球極光', 'Southern Hemisphere'],
  searchBtn: ['搜尋', 'Search'],
  ringSubLbl: pair(TERMS.index),
  dtEyeLbl: ['肉眼觀察', 'Naked eye'],
  dtCamLbl: ['手機夜拍', 'Phone Night Mode'],
  standbyOpenBtnTxt: ['待機模式', 'Standby'],
  sbRedBtnTxt: ['紅光', 'Red'],
  sbDimBtnTxt: ['極暗', 'Dim'],
  sbMinBtnTxt: ['收合', 'Hide'],
  sbLblIndex: pair(TERMS.index),
  sbLblSky: pair(TERMS.clearSky),
  sbLblBz: ['太陽風 Bz', 'Solar wind Bz'],
  sbDualEyeLbl: ['肉眼', 'Eye'],
  sbDualCamLbl: ['夜拍', 'Camera'],
  sbSensSensitive: ['微光 ≥20', 'Faint ≥20'],
  sbSensStandard: ['標準 ≥40', 'Normal ≥40'],
  sbSensStrong: ['強爆發 ≥65', 'Strong ≥65'],
  sbTestBtn: ['試聽提示音', 'Test chime'],
  sbSyncBtn: ['更新', 'Refresh'],
  sbStopBtn: ['關閉監測', 'Stop'],
  sbAckBtn: ['知道了', 'Got it'],
  sbDisclaimer: [
    '網頁待機需保持畫面開啟，建議接上車充或床頭電源；達標時每 15 分鐘最多響鈴一次。',
    'Keep screen open in foreground (plug into car or bedside power). Chimes at most once every 15 min when triggered.'
  ],
  redBtnLbl: ['紅光夜視', 'Red light'],
  alertBtnLbl: ['待機模式', 'Standby'],
  trustBtnLbl: ['設定', 'Settings'],
  railSub: ['極光即時觀測站', 'Live Aurora Observatory'],
  railNavHomeTxt: pair(TERMS.nav.overview),
  railNavDirTxt: pair(TERMS.nav.findClearShort),
  railNavSatTxt: pair(TERMS.nav.liveMap),
  railLocLbl: ['觀測地點', 'Locations'],
  railSearchTxt: ['搜尋…', 'Search…'],
  railGpsTxt: pair(TERMS.location.useMyLoc),
  railMoreTxt: ['更多地點與行程…', 'More cities & trip…'],
  railRedTxt: ['紅光夜視', 'Red light'],
  railStandbyTxt: ['待機模式', 'Standby'],
  railLangTxt: ['繁體中文', 'English'],
  railTrustTxt: ['說明', 'Info'],
  hdrShareCardTxt: ['存成圖卡', 'Save card'],
  hdrShareLinkTxt: ['分享連結', 'Share'],
  fSkyLbl: pair(TERMS.clearSky),
  fAurLbl: pair(TERMS.aurora),
  fDarkLbl: pair(TERMS.darkness),
  h2Wave: pair(TERMS.nav.hourlyTrend),
  waveRange: pair(TERMS.nav.range24h),
  h2Energy: pair(TERMS.solarWind.title),
  swToggleTxt: ['查看 2 小時能量曲線', 'View 2h energy chart'],
  h2Outlook: pair(TERMS.nav.next3Nights),
  outlookNote: ['明後天僅供趨勢參考，出發前請再確認。', 'Trend only; recheck before heading out.'],
  seoFootLbl: ['熱門極光地點攻略', 'Aurora destination guides'],
  h2Radar: pair(TERMS.nav.nearbyClear),
  roadLbl: ['冬季即時路況／封路查詢：', 'Winter road & closure status:'],
  roadNo: ['挪威 Vegvesen ↗', 'Norway Vegvesen ↗'],
  roadSe: ['瑞典 Trafikverket ↗', 'Sweden Trafikverket ↗'],
  roadIs: ['冰島 Umferðin ↗', 'Iceland Umferðin ↗'],
  roadFi: ['芬蘭 Fintraffic ↗', 'Finland Fintraffic ↗'],
  h2Cam: ['即時天空實拍', 'Live sky cams'],
  subCam: [
    '切換地點自動顯示最近天空實拍鏡頭',
    'Matched to the nearest live sky camera'
  ],
  camBtnUit: ['Tromsø 近郊', 'Near Tromsø'],
  camBtnIrf: ['Kiruna', 'Kiruna'],
  camBtnSgo: ['Sodankylä', 'Sodankylä'],
  camBtnKho: ['Svalbard', 'Svalbard'],
  camBtnFmi: ['北歐地磁圖', 'Nordic magnetic map'],
  camBtnIsHel: ['雷克雅維克東', 'East of Reykjavik'],
  camBtnIsThv: ['辛格韋德利', 'Þingvellir'],
  camBtnIsVik: ['南岸 Vík', 'South Coast · Vík'],
  camBtnIsHof: ['東南岸 Höfn', 'SE Coast · Höfn'],
  camBtnIsAku: ['北部 Akureyri', 'Near Akureyri'],
  camBtnIsMyv: ['米湖 Mývatn', 'Lake Mývatn'],
  camBtnIsMag: ['冰島地磁圖', 'Iceland magnetic plot'],
  camBtnUaf: ['Fairbanks', 'Fairbanks'],
  camBtnAmax: ['Yellowknife', 'Yellowknife'],
  camBtnNaMag: ['北美地磁圖', 'Geospace magnetic'],
  camBrightBtn: ['日間已調暗 · 點此看原亮度', 'Dimmed in daylight · tap for full'],
  h2Windy: ['動態雲量預報（Windy）', 'Cloud forecast (Windy)'],
  subWindy: ['點左下角 ▶ 可看未來幾小時雲層移動', 'Press ▶ bottom-left to animate cloud movement'],
  subOv: ['未來 30 分鐘極光帶範圍（綠／黃色區）', '30-min aurora oval forecast (green/yellow zone)'],
  windyLayerClouds: ['綜合雲量', 'All clouds'],
  windyLayerLow: ['低層厚雲', 'Low clouds'],
  windyLayerSat: ['衛星雲圖', 'Satellite IR'],
  skyCamLoaderTxt: ['讀取實拍影像中…', 'Loading live sky cam…'],
  windyLoaderTxt: ['讀取 Windy 雲層圖中…', 'Loading Windy cloud map…'],
  ovLoaderTxt: ['讀取 NOAA 極光範圍圖中…', 'Loading NOAA aurora forecast…'],
  navHome: pair(TERMS.nav.overview),
  navDir: pair(TERMS.nav.findClearShort),
  navSat: pair(TERMS.nav.liveMap),
  trustSheetTitle: ['指數說明與設定', 'Score & settings'],
  tsLblSky: ['晴空率', 'Clear sky'],
  tsLblAur: ['極光活動', 'Aurora'],
  tsLblDark: ['夜空暗度', 'Darkness'],
  tsLblOut: ['觀測指數', 'Score'],
  tsProSummary: ['進階觀測資料（分層雲量 · 即時地磁）', 'Pro telemetry (cloud layers · magnetometer)'],
  tsTierTitle: ['觀測指數分級（0–99，越高越好）', 'Score tiers (0–99, higher is better)'],
  tsT1: ['極佳（肉眼清楚可見）', 'Excellent (bright to naked eye)'],
  tsT2: ['適合觀測（肉眼可見、手機更亮）', 'Good (visible · brighter on camera)'],
  tsT3: ['普通（肉眼偏淡、建議手機夜拍）', 'Fair (faint · try phone night mode)'],
  tsT4: ['偏低（雲層過厚、天色過亮或活動偏弱）', 'Low (cloudy, too bright or weak activity)'],
  tsSciTitle: ['官方資料來源與驗證', 'Official data & verification'],
  pNoaa: ['NOAA 極光總覽 ↗', 'NOAA Aurora Map ↗'],
  linkNoaaAlerts: ['NOAA 風暴警報 ↗', 'NOAA Storm Alerts ↗'],
  linkSolarWind: ['NOAA 太陽風 ↗', 'NOAA Solar Wind ↗'],
  linkGfz: ['GFZ 30 分地磁 ↗', 'GFZ 30m Geomag ↗'],
  tsNoaaSyncNote: [
    '太陽風約 1 分鐘更新 · Kp 與警報每 3 小時滾動更新；核對警報請看「NOAA 風暴警報」，今晚範圍請看「NOAA 極光總覽」。',
    '1m solar wind · 3h Kp & alerts; verify G1–G5 watches in "NOAA Storm Alerts" and tonight\'s oval in "NOAA Aurora Map".'
  ],
  tsSealLink: ['GitHub 開源（MIT · 無 Cookie）↗', 'Open source (MIT · cookieless) ↗'],
  tsValReportLink: ['每日實測驗證頁 ↗', 'Live verification ↗'],
  tsFeedbackLink: ['GitHub 現場回報 ↗', 'GitHub field report ↗'],
  tsEmailLink: ['免登入信箱回饋 ↗', 'Email hello@ohwhatif.com ↗'],
  tsStudioLink: ['更多免費工具 · OhWhatIf ↗', 'More free tools · OhWhatIf ↗'],
  tsPwaTip: [
    '離線使用：Safari 點「分享 → 加入主畫面」或 Chrome 點「安裝」，極區無訊號時仍可開啟快取。',
    'Offline tip: Add to Home Screen (Safari Share / Chrome Install) for cached access with no signal.'
  ],
  tsLegalFoot: [
    '氣象：MET Norway / SMHI / FMI / Open-Meteo；太空天氣：NOAA SWPC / FMI 地磁網。僅供觀星參考，冬季行車請以當地路況管制為準。',
    'Weather: MET Norway / SMHI / FMI / Open-Meteo; Space weather: NOAA SWPC / FMI Magnetometers. Reference only; obey winter road closures.'
  ]
};

/** Initial loading placeholders (only applied before first live render) */
export const LOADING_PLACEHOLDER_MAP = {
  vHeadline: ['正在同步最新天空狀況…', 'Syncing live sky & space weather…'],
  vTitle: ['正在同步最新天空狀況…', 'Syncing live sky & space weather…'],
  vLead: ['結合官方分層晴空預報、NOAA 即時衛星與天文暗空倒數。', 'Combining official layered clouds, NOAA solar wind & twilight countdown.'],
  ringGrade: ['計算中', 'Loading'],
  fSkySub: ['讀取中…', 'Loading…'],
  fAurSub: ['讀取中…', 'Loading…'],
  fDarkSub: ['讀取中…', 'Loading…'],
  pMet: ['Yr.no 天氣 ↗', 'Yr.no Weather ↗'],
  syncTime: ['同步中', 'Syncing…'],
  energyBanner: ['正在讀取即時衛星預警…', 'Loading live satellite alert…'],
  etaHint: ['時間軸已換算為到達地球的當地時間', 'Time axis shows estimated Earth arrival'],
  homeBest: ['載入中…', 'Loading…'],
  compassSummary: ['正在掃描周邊晴空…', 'Scanning nearby clear skies…'],
  tsLiveBadge: ['計算中', 'Loading'],
  tsDiagTxt: ['正在分析主要影響因素…', 'Analyzing key factor…'],
  tsConfBadge: ['正在確認氣象與衛星資料…', 'Checking forecast & satellite data…']
};

const ARIA_LABELS = {
  desktopRail: ['觀測站導覽', 'Observatory sidebar', false],
  redBtn: ['紅光夜視模式', 'Red-light night vision', true],
  alertBtn: ['螢幕常亮監測提醒', 'Screen-on aurora monitor', true],
  trustBtn: ['更多設定與指數說明', 'More settings & score guide', true],
  hdrRefBtn: ['立即更新', 'Sync now', true],
  refBtn: ['立即更新', 'Sync now', true],
  gpsBtn: ['使用目前位置', 'Use my location', true],
  shareBtn: ['分享預報連結', 'Share forecast link', true],
  shareCardBtn: ['存成預報圖卡', 'Save forecast card', false],
  standbyOpenBtn: ['開啟待機模式', 'Open standby mode', false],
  sbRedBtn: ['切換紅光夜視', 'Toggle red-light night vision', true],
  sbDimBtn: ['切換極暗畫面', 'Toggle dim screen', true],
  sbMinBtn: ['收合待機畫面（保持背景監測）', 'Minimize standby HUD (keep monitoring)', true],
  ringBtn: ['查看指數說明與資料來源', 'View index details and sources', false],
  trustCloseBtn: ['關閉', 'Close', false],
  pickerCloseBtn: ['關閉', 'Close', false],
  lineTipClose: ['關閉提示', 'Dismiss tip', false],
  gpsSuggestClose: ['關閉位置建議', 'Dismiss location suggestion', false],
  outlookInfoBtn: ['指數說明', 'About this index', false],
  railUnitBtn: ['切換溫度單位', 'Switch temperature unit', true],
  skyWaveChart: ['24 小時觀測指數趨勢圖', '24-hour aurora viewing index trend chart', false],
  bzChart: ['2 小時太陽風能量趨勢圖', '2-hour solar wind energy trend chart', false],
  hrPrevBtn: ['上一小時', 'Previous hour', false],
  hrNextBtn: ['下一小時', 'Next hour', false],
  bzPrevBtn: ['前 5 分鐘', 'Previous 5 minutes', false],
  bzNextBtn: ['後 5 分鐘', 'Next 5 minutes', false]
};

export function renderSkyCamCaption($, key, langOrEn) {
  const L = resolveLang(langOrEn, 'zh');
  const cap = $('skyCamCap');
  const note = $('skyCamNote');
  const cam = SKY_CAMS[key];
  if (!cap || !cam) return;
  const txt = tSkyCam(key, L, cam.capZh, cam.capEn);
  cap.innerHTML = `<a class="src-link" target="_blank" rel="noopener noreferrer" href="${cam.page}">${txt} ↗</a>`;
  if (note) {
    if (cam.isMag) {
      note.style.display = 'none';
      note.textContent = '';
    } else if (cam.isRoadCam) {
      note.style.display = '';
      note.textContent = tx(L, 'i18n.roadCamNote', null,
        '公路鏡頭相距數十公里，局部雲況僅供參考',
        'Road camera sits miles away; local clouds may differ.');
    } else {
      note.style.display = '';
      note.textContent = tx(L, 'i18n.skyCamNote', null,
        '長曝光畫面較肉眼亮；距數十公里外雲況可能不同',
        'Note: multi-second exposures look brighter than naked eye; clouds miles away can differ.');
    }
  }
}

export function renderTrustStatGrid($, pos, langOrEn) {
  const L = resolveLang(langOrEn, 'zh');
  const tsG = $('tsStatGrid');
  if (!tsG) return;
  const lat = typeof pos?.lat === 'number' ? pos.lat : NaN;
  const lon = typeof pos?.lon === 'number' ? pos.lon : NaN;
  const inNordic = isInNordicMetBox(lat, lon);
  const inJapan = Number.isFinite(lat) && Number.isFinite(lon) && lat >= 30 && lat <= 46 && lon >= 128 && lon <= 148;
  const inFmiMag = isInFmiNordicBox(lat, lon);
  const usgsMag = !inFmiMag ? findNearestUsgsMagStation(lat, lon) : null;
  const inAwuk = !inFmiMag && !usgsMag && isInUkMagBox(lat, lon);
  const interMag = (!inFmiMag && !usgsMag && !inAwuk) ? findNearestIntermagnetStation(lat, lon) : null;

  const stat1 = tx(L, 'i18n.statAstro', null,
    '<div class="ts-stat"><strong>太陽 0.006° · 地磁 0.24°</strong><span>JPL 日月曆（月 ≤0.74°）· IGRF-14</span></div>',
    '<div class="ts-stat"><strong>Sun 0.006° · Mag 0.24°</strong><span>JPL DE441 (Moon ≤0.74°) · IGRF-14</span></div>');

  const stat2 = inFmiMag
    ? tx(L, 'i18n.statMagFmi', null,
        '<div class="ts-stat"><strong>NOAA + 北歐 FMI 地磁網</strong><span>1m 太陽風 · GOES · 1h 地磁預報 · 當地磁力儀</span></div>',
        '<div class="ts-stat"><strong>NOAA + FMI Ground Mag</strong><span>L1 Wind · GOES · 1h Geomag · Nordic Bx</span></div>')
    : (usgsMag
        ? tx(L, 'i18n.statMagUsgs', { code: usgsMag.code },
            `<div class="ts-stat"><strong>NOAA + 美國 USGS 地磁</strong><span>1m 太陽風 · GOES · 1h 地磁預報 · ${usgsMag.code} 實測</span></div>`,
            `<div class="ts-stat"><strong>NOAA + USGS Ground Mag</strong><span>L1 Wind · GOES · 1h Geomag · ${usgsMag.code} 1m H</span></div>`)
        : (inAwuk
            ? tx(L, 'i18n.statMagAwuk', null,
                '<div class="ts-stat"><strong>NOAA + 英國 AuroraWatch</strong><span>1m 太陽風 · GOES · 1h 地磁預報 · 英國地磁實測</span></div>',
                '<div class="ts-stat"><strong>NOAA + AuroraWatch UK</strong><span>L1 Wind · GOES · 1h Geomag · UK Ground Mag</span></div>')
            : (interMag
                ? tx(L, 'i18n.statMagInter', { code: interMag.code },
                    `<div class="ts-stat"><strong>NOAA + INTERMAGNET 地磁</strong><span>1m 太陽風 · GOES · 1h 地磁預報 · ${interMag.code} 觀測站</span></div>`,
                    `<div class="ts-stat"><strong>NOAA + INTERMAGNET</strong><span>L1 Wind · GOES · 1h Geomag · ${interMag.code} 1m Mag</span></div>`)
                : tx(L, 'i18n.statMagNoaa', null,
                    '<div class="ts-stat"><strong>15 項 NOAA 太空天氣</strong><span>1m 太陽風 · GOES · OVATION · 1h 地磁預報</span></div>',
                    '<div class="ts-stat"><strong>15 NOAA Space Feeds</strong><span>1m L1 Wind · GOES · OVATION · 1h Geomag</span></div>'))));

  const stat3 = inNordic
    ? tx(L, 'i18n.statObsNordic', null,
        '<div class="ts-stat"><strong>北歐三國地面雲量實測</strong><span>METAR · SMHI · FMI 6h 校正（+0–6h）</span></div>',
        '<div class="ts-stat"><strong>Tri-Nation Sky Sensors</strong><span>METAR · SMHI · FMI ≤55 km (+0–6h)</span></div>')
    : tx(L, 'i18n.statObsGlobal', null,
        '<div class="ts-stat"><strong>當地氣象站即時校正</strong><span>55 km 內 METAR 6h 偏差融合（+0–6h）</span></div>',
        '<div class="ts-stat"><strong>Local Sky Stations</strong><span>Live METAR 6h bias ≤55 km (+0–6h)</span></div>');

  const stat4 = inNordic
    ? tx(L, 'i18n.statModelNordic', null,
        '<div class="ts-stat"><strong>4 氣象中心 · 51 組預報成員</strong><span>Yr.no 2.5 km · ECMWF · UKMO · ICON</span></div>',
        '<div class="ts-stat"><strong>4 Global Weather Models</strong><span>Yr.no 2.5 km · ECMWF · UKMO · ICON (51 runs)</span></div>')
    : (inJapan
        ? tx(L, 'i18n.statModelJapan', null,
            '<div class="ts-stat"><strong>4 氣象中心 · 51 組預報成員</strong><span>JMA 5 km · ECMWF · UKMO · ICON</span></div>',
            '<div class="ts-stat"><strong>4 Global Weather Models</strong><span>JMA 5 km · ECMWF · UKMO · ICON (51 runs)</span></div>')
        : tx(L, 'i18n.statModelGlobal', null,
            '<div class="ts-stat"><strong>4 氣象中心 · 51 組預報成員</strong><span>ECMWF · UKMO · ICON · 51 組動態加權</span></div>',
            '<div class="ts-stat"><strong>4 Global Weather Models</strong><span>ECMWF · UKMO · ICON · 51-run blend</span></div>'));

  tsG.innerHTML = stat1 + stat2 + stat3 + stat4;
}

export function applyStaticI18n({ $, en, lang, currentPos, currentCamKey, hasLiveState, onUpdateCamDayNotice }) {
  const L = resolveLang(lang ?? en, 'zh');
  const meta = LOCALE_META[L] || LOCALE_META.zh;
  document.documentElement.lang = meta.bcp47;
  document.title = tx(L, 'i18n.docTitle', null,
    '極光即時雷達｜全球南北半球即時預報',
    'Aurora Radar · Global Live Aurora Forecast');

  for (const [id, [zh, enT]] of Object.entries(STATIC_TEXT_MAP)) {
    const el = $(id);
    if (el) el.textContent = tStatic(id, L, zh, enT);
  }

  for (const [id, [zh, enT, setTitle]] of Object.entries(ARIA_LABELS)) {
    const el = $(id);
    if (!el) continue;
    const lbl = tAria(id, L, zh, enT);
    if (setTitle) el.title = lbl;
    el.setAttribute('aria-label', lbl);
  }

  const ci = $('cityInput');
  if (ci) ci.placeholder = tx(L, 'i18n.searchPlaceholder', null, '搜尋城市（如特羅姆瑟）', 'Search city (e.g. Tromsø)');

  const rl = $('radarLeg');
  if (rl) {
    rl.innerHTML = tx(L, 'i18n.radarLegend', null,
      `<span>3h 晴空：</span><span><span class="leg-dot" style="background:var(--green);"></span>✓ ≥65%</span><span><span class="leg-dot" style="background:var(--amber);"></span>~ 35–64%</span><span><span class="leg-dot" style="background:var(--muted);"></span>✕ 雲厚</span><span><span class="leg-dot" style="background:var(--red);"></span>⚠ 風雪</span>`,
      `<span>3h clear:</span><span><span class="leg-dot" style="background:var(--green);"></span>✓ ≥65%</span><span><span class="leg-dot" style="background:var(--amber);"></span>~ 35–64%</span><span><span class="leg-dot" style="background:var(--muted);"></span>✕ &lt;35%</span><span><span class="leg-dot" style="background:var(--red);"></span>⚠ Storm</span>`);
  }

  const ovCapEl = $('ovCap');
  if (ovCapEl) {
    const ovTxt = tx(L, 'i18n.ovationCap', null,
      '資料來源：NOAA SWPC OVATION 即時模型（綠色＝有極光，黃紅＝強烈爆發）',
      'Source: NOAA SWPC OVATION Live Model (Green = aurora, Yellow/Red = intense)');
    ovCapEl.innerHTML = `<a class="src-link" target="_blank" rel="noopener noreferrer" href="https://www.spaceweather.gov/products/aurora-30-minute-forecast">${ovTxt} ↗</a>`;
  }

  renderTrustStatGrid($, currentPos, L);

  if (typeof document !== 'undefined') {
    document.querySelectorAll('#presetChips .chip[data-lbl-zh]').forEach(btn => {
      btn.textContent = tPresetChip(btn.dataset.lblEn || btn.textContent, L, btn.dataset.lblZh || btn.textContent);
    });
    document.querySelectorAll('[data-lang-opt]').forEach(btn => {
      const on = btn.dataset.langOpt === L;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  if (!hasLiveState) {
    for (const [id, [zh, enT]] of Object.entries(LOADING_PLACEHOLDER_MAP)) {
      const el = $(id);
      if (el) el.textContent = tLoading(id, L, zh, enT);
    }
    const confSpan = $('fcConfBtn')?.querySelector('span');
    if (confSpan) confSpan.textContent = tx(L, 'i18n.confWhy', null, '說明', 'Why?');
    const hd = $('hourDetail');
    if (hd) {
      hd.innerHTML = tx(L, 'i18n.hourDetailHint', null,
        '<span>滑動或點選任一時段查看晴空率、體感溫度與夜空暗度</span>',
        '<span>Slide or tap any hour on the chart for clear sky %, temp &amp; darkness</span>');
    }
    const bd = $('bzDetail');
    if (bd) {
      bd.innerHTML = tx(L, 'i18n.bzDetailHint', null,
        '<span>滑動或點選曲線查看各時段精確數值</span>',
        '<span>Slide or tap the curve to inspect exact values for any timestamp</span>');
    }
    const tlt = $('tsLiveTitle');
    if (tlt) {
      tlt.innerHTML = tx(L, 'i18n.tsLiveTitleInit', null,
        '為何現在指數是 <strong id="tsLiveTotal">--</strong>？（越高越好）',
        'Why is it <strong id="tsLiveTotal">--</strong> now?');
    }
  }

  renderSkyCamCaption($, currentCamKey, L);
  if (typeof onUpdateCamDayNotice === 'function') onUpdateCamDayNotice(currentCamKey);

  const ovH = $('ovHeading');
  if (ovH) {
    ovH.textContent = currentPos.lat >= 0
      ? tx(L, 'i18n.ovNorth', null, '北半球極光範圍預報（NOAA）', 'Northern aurora forecast (NOAA)')
      : tx(L, 'i18n.ovSouth', null, '南半球極光範圍預報（NOAA）', 'Southern aurora forecast (NOAA)');
  }
}
