/**
 * Single Source of Truth for core 5-locale UI terms (zh-Hant / EN / JA / KO / zh-Hans)
 * and locale normalization helpers.
 * Zero external dependencies — pure ES module safe for browser, Node tests, and Service Worker cache.
 */

export const SUPPORTED_LOCALES = Object.freeze(['zh', 'en', 'ja', 'ko', 'zh-Hans']);

export const LOCALE_META = Object.freeze({
  zh:        Object.freeze({ code: 'zh',      bcp47: 'zh-Hant', nativeName: '繁體中文', shortName: '繁中', intlLocale: 'zh-TW' }),
  en:        Object.freeze({ code: 'en',      bcp47: 'en',      nativeName: 'English',  shortName: 'EN',   intlLocale: 'en-US' }),
  ja:        Object.freeze({ code: 'ja',      bcp47: 'ja',      nativeName: '日本語',   shortName: '日本語', intlLocale: 'ja-JP' }),
  ko:        Object.freeze({ code: 'ko',      bcp47: 'ko',      nativeName: '한국어',   shortName: '한국어', intlLocale: 'ko-KR' }),
  'zh-Hans': Object.freeze({ code: 'zh-Hans', bcp47: 'zh-Hans', nativeName: '简体中文', shortName: '简中', intlLocale: 'zh-CN' })
});

/**
 * Normalize any BCP-47 / navigator / URL language tag to one of SUPPORTED_LOCALES.
 * Preserves legacy `'zh'` as Taiwan Traditional Chinese (`zh-Hant`) for 100% backwards compatibility.
 */
export function normalizeLang(raw, fallback = 'en') {
  if (typeof raw !== 'string') return fallback;
  const s = raw.trim().toLowerCase().replace(/_/g, '-');
  if (!s) return fallback;
  if (s === 'zh-hans' || s === 'zh-cn' || s === 'zh-sg' || s === 'zh-chs' || s === 'chs' || s.startsWith('zh-hans-') || s.startsWith('zh-cn-') || s.startsWith('zh-sg-')) {
    return 'zh-Hans';
  }
  if (s === 'zh' || s === 'zh-hant' || s === 'zh-tw' || s === 'zh-hk' || s === 'zh-mo' || s === 'cht' || s.startsWith('zh-hant-') || s.startsWith('zh-tw-') || s.startsWith('zh-hk-') || s.startsWith('zh-mo-')) {
    return 'zh';
  }
  if (s === 'ja' || s.startsWith('ja-')) return 'ja';
  if (s === 'ko' || s.startsWith('ko-')) return 'ko';
  if (s === 'en' || s.startsWith('en-')) return 'en';
  return fallback;
}

/**
 * Resolve either a boolean `en` flag OR a 5-locale language code into a canonical locale code.
 * Defaults to `'zh'` when null/undefined/false so legacy `(en = false)` callers stay byte-identical.
 */
export function resolveLang(langOrEn, fallback = 'zh') {
  if (typeof langOrEn === 'boolean') return langOrEn ? 'en' : 'zh';
  if (typeof langOrEn === 'string' && langOrEn.trim()) return normalizeLang(langOrEn, fallback);
  return fallback;
}

export const TERMS = Object.freeze({
  // Core Metrics
  score:         Object.freeze({ zh: '觀測指數', en: 'Score',      ja: '観測指数',   ko: '관측 지수', 'zh-Hans': '观测指数' }),
  index:         Object.freeze({ zh: '觀測指數', en: 'Index',      ja: '観測指数',   ko: '관측 지수', 'zh-Hans': '观测指数' }),
  scoreShort:    Object.freeze({ zh: '指數',     en: 'Score',      ja: '指数',       ko: '지수',      'zh-Hans': '指数' }),
  clearSky:      Object.freeze({ zh: '晴空率',   en: 'Clear sky',  ja: '晴天率',     ko: '맑음 확률', 'zh-Hans': '晴空率' }),
  clearShort:    Object.freeze({ zh: '晴空',     en: 'Clear',      ja: '晴天',       ko: '맑음',      'zh-Hans': '晴空' }),
  aurora:        Object.freeze({ zh: '極光活動', en: 'Aurora',     ja: 'オーロラ',   ko: '오로라',    'zh-Hans': '极光活动' }),
  darkness:      Object.freeze({ zh: '夜空暗度', en: 'Darkness',   ja: '夜空の暗さ', ko: '어두움',    'zh-Hans': '夜空暗度' }),
  darkShort:     Object.freeze({ zh: '暗度',     en: 'Dark',       ja: '暗さ',       ko: '어두움',    'zh-Hans': '暗度' }),
  darkFull:      Object.freeze({ zh: '天文暗空', en: 'Astro dark', ja: '完全な暗夜', ko: '완전 암야', 'zh-Hans': '天文暗空' }),

  // Unified 4 Score Tiers (65 / 40 / 18)
  tier: Object.freeze({
    excellent: Object.freeze({ zh: '極佳',     en: 'Excellent', ja: '絶好', ko: '최상', 'zh-Hans': '极佳' }),
    good:      Object.freeze({ zh: '適合觀測', en: 'Good',      ja: '良好', ko: '좋음', 'zh-Hans': '适合观测' }),
    goodShort: Object.freeze({ zh: '適合',     en: 'Good',      ja: '良好', ko: '좋음', 'zh-Hans': '适合' }),
    fair:      Object.freeze({ zh: '普通',     en: 'Fair',      ja: '普通', ko: '보통', 'zh-Hans': '一般' }),
    low:       Object.freeze({ zh: '偏低',     en: 'Low',       ja: '低め', ko: '낮음', 'zh-Hans': '偏低' })
  }),

  // Sky / Environment / Gate Status
  status: Object.freeze({
    tooBright:     Object.freeze({ zh: '天色過亮',   en: 'Too bright',           ja: '明るすぎ',       ko: '하늘 밝음',     'zh-Hans': '天色过亮' }),
    twilight:      Object.freeze({ zh: '暮光',       en: 'Twilight',             ja: '薄明',           ko: '박명',          'zh-Hans': '暮光' }),
    twilightFull:  Object.freeze({ zh: '暮光漸暗',   en: 'Twilight',             ja: '薄明中',         ko: '어두워지는 중', 'zh-Hans': '暮光渐暗' }),
    outOfZone:     Object.freeze({ zh: '不在極光帶', en: 'Out of zone',          ja: 'オーロラ帯外',   ko: '관측권 밖',     'zh-Hans': '不在极光带' }),
    outOfZoneLong: Object.freeze({ zh: '不在極光帶', en: 'Outside auroral zone', ja: 'オーロラ帯の外', ko: '오로라 관측권 밖', 'zh-Hans': '不在极光带' }),
    needsStorm:    Object.freeze({ zh: '需更強活動', en: 'Needs storm',          ja: '強い嵐が必要',   ko: '강한 폭풍 필요', 'zh-Hans': '需更强活动' }),
    cloudGaps:     Object.freeze({ zh: '雲縫極光',   en: 'Cloud gaps',           ja: '雲の切れ間',     ko: '구름 틈',       'zh-Hans': '云缝极光' }),
    lowActivity:   Object.freeze({ zh: '極光偏弱',   en: 'Low activity',         ja: '活動弱め',       ko: '활동 약함',     'zh-Hans': '极光偏弱' }),
    cloudy:        Object.freeze({ zh: '雲層過厚',   en: 'Cloudy',               ja: '厚い雲',         ko: '흐림',          'zh-Hans': '云层过厚' }),
    updating:      Object.freeze({ zh: '更新中',     en: 'Updating',             ja: '更新中',         ko: '업데이트 중',   'zh-Hans': '更新中' }),
    noDarkSky:     Object.freeze({ zh: '無暗空',     en: 'No dark sky',          ja: '暗夜なし',       ko: '암야 없음',     'zh-Hans': '无暗空' }),
    closedWinter:  Object.freeze({ zh: '冬季封閉',   en: 'Closed in winter',     ja: '冬季閉鎖',       ko: '동계 폐쇄',     'zh-Hans': '冬季封闭' }),
    sea:           Object.freeze({ zh: '海面',       en: 'Sea',                  ja: '海上',           ko: '해상',          'zh-Hans': '海面' })
  }),

  // Sky Conditions (single-word)
  sky: Object.freeze({
    clear:        Object.freeze({ zh: '晴朗', en: 'Clear',         ja: '晴れ',   ko: '맑음',     'zh-Hans': '晴朗' }),
    partlyCloudy: Object.freeze({ zh: '多雲', en: 'Partly cloudy', ja: '晴れ間', ko: '구름 조금', 'zh-Hans': '多云' }),
    cloudy:       Object.freeze({ zh: '陰天', en: 'Cloudy',        ja: 'くもり', ko: '흐림',     'zh-Hans': '阴天' })
  }),

  // Moon & Darkness Timing (kept for diagnostic details; Overview uses unified darkness/darkShort/darkFull)
  moon: Object.freeze({
    label: Object.freeze({ zh: '夜空暗度', en: 'Darkness',  ja: '夜空の暗さ', ko: '어두움',    'zh-Hans': '夜空暗度' }),
    down:  Object.freeze({ zh: '全暗',     en: 'Full dark', ja: '月なし',     ko: '완전 어둠', 'zh-Hans': '全暗' })
  }),

  // Solar Wind Early-Warning States (30-60 min L1 upstream radar)
  solarWind: Object.freeze({
    title:      Object.freeze({ zh: '極光即時預警', en: 'Aurora early warning', ja: 'オーロラ速報',       ko: '오로라 조기 경보', 'zh-Hans': '极光实时预警' }),
    axisTitle:  Object.freeze({ zh: '太陽風能量',   en: 'Solar wind energy',    ja: '太陽風エネルギー',   ko: '태양풍 에너지',    'zh-Hans': '太阳风能量' }),
    strong:     Object.freeze({ zh: '可能爆發',     en: 'Burst likely',         ja: '爆発の可能性',       ko: '폭발 가능',        'zh-Hans': '可能爆发' }),
    active:     Object.freeze({ zh: '可能變亮',     en: 'May brighten',         ja: '活発化',             ko: '활발',             'zh-Hans': '可能变亮' }),
    building:   Object.freeze({ zh: '能量累積',     en: 'Building',             ja: '上昇中',             ko: '상승 중',          'zh-Hans': '能量累积' }),
    low:        Object.freeze({ zh: '維持平靜',     en: 'Quiet',                ja: '静穏',               ko: '잠잠',             'zh-Hans': '维持平静' })
  }),

  // Feature & Navigation Titles
  nav: Object.freeze({
    overview:       Object.freeze({ zh: '總覽',     en: 'Overview',           ja: '概要',       ko: '개요',        'zh-Hans': '总览' }),
    findClear:      Object.freeze({ zh: '找晴空',   en: 'Find clear skies',   ja: '晴天を探す', ko: '맑은 곳 찾기', 'zh-Hans': '找晴空' }),
    findClearShort: Object.freeze({ zh: '找晴空',   en: 'Clear skies',        ja: '晴天探し',   ko: '맑은 곳',     'zh-Hans': '找晴空' }),
    nearbyClear:    Object.freeze({ zh: '周邊晴空', en: 'Clear skies nearby', ja: '周辺の晴天', ko: '주변 맑은 곳', 'zh-Hans': '周边晴空' }),
    liveMap:        Object.freeze({ zh: '觀測地圖', en: 'Sky & maps',         ja: '空と地図',   ko: '하늘·지도',   'zh-Hans': '观测地图' }),
    cloudMap:       Object.freeze({ zh: '觀測地圖', en: 'Sky & maps',         ja: '空と地図',   ko: '하늘·지도',   'zh-Hans': '观测地图' }),
    hourlyTrend:    Object.freeze({ zh: '逐時趨勢', en: 'Hourly trend',       ja: '時間別推移', ko: '시간별 추이', 'zh-Hans': '逐时趋势' }),
    next3Nights:    Object.freeze({ zh: '未來三晚', en: 'Next 3 nights',      ja: '今後3晩',    ko: '향후 3일간',  'zh-Hans': '未来三晚' }),
    range24h:       Object.freeze({ zh: '24 小時',  en: '24h',                ja: '24時間',     ko: '24시간',      'zh-Hans': '24 小时' })
  }),

  // Location Source & Freshness
  location: Object.freeze({
    myLocation: Object.freeze({ zh: '目前位置',     en: 'My location',       ja: '現在地',       ko: '현재 위치',      'zh-Hans': '当前位置' }),
    useMyLoc:   Object.freeze({ zh: '使用目前位置', en: 'Use my location',   ja: '現在地を使う', ko: '현재 위치 사용', 'zh-Hans': '使用当前位置' }),
    local:      Object.freeze({ zh: '當地',         en: 'Local',             ja: '現地',         ko: '현지',           'zh-Hans': '当地' }),
    failed:     Object.freeze({ zh: '⚠ 定位失敗',  en: '⚠ Location failed', ja: '⚠ 測位失敗',  ko: '⚠ 위치 실패',   'zh-Hans': '⚠ 定位失败' }),
    justNow:    Object.freeze({ zh: '剛剛更新',     en: 'Just now',          ja: '今更新',       ko: '방금 업데이트',  'zh-Hans': '刚刚更新' })
  }),

  // Outlook & Chart Accents
  best:         Object.freeze({ zh: '最佳',     en: 'Best',          ja: '最良',     ko: '최적',      'zh-Hans': '最佳' }),
  tomorrow:     Object.freeze({ zh: '明天',     en: 'Tomorrow',      ja: '明日',     ko: '내일',      'zh-Hans': '明天' }),
  peak:         Object.freeze({ zh: '約',       en: 'Peak',          ja: '見頃',     ko: '절정',      'zh-Hans': '约' }),
  confidence:   Object.freeze({ zh: '可信度',   en: 'Confidence',    ja: '信頼度',   ko: '신뢰도',    'zh-Hans': '可信度' }),
  nowcastShort: Object.freeze({ zh: '即時',     en: 'Live',          ja: '実況',     ko: '실시간',    'zh-Hans': '实时' }),
  trendShort:   Object.freeze({ zh: '趨勢',     en: 'Trend',         ja: '予報',     ko: '추세',      'zh-Hans': '趋势' }),
  trendRef:     Object.freeze({ zh: '趨勢參考', en: 'Trend',         ja: '予報目安', ko: '추세 참고', 'zh-Hans': '趋势参考' }),
  skyUncertain: Object.freeze({ zh: '雲況變數大', en: 'Uncertain sky', ja: '雲量不確実', ko: '구름 변수 큼', 'zh-Hans': '云况变数大' })
});

/**
 * Resolve a glossary entry by boolean `en` flag OR 5-locale code (`zh` | `en` | `ja` | `ko` | `zh-Hans`).
 * @param {{ zh: string, en: string, ja?: string, ko?: string, 'zh-Hans'?: string }} entry
 * @param {boolean|string} langOrEn
 */
export function term(entry, langOrEn) {
  if (!entry) return '';
  const L = resolveLang(langOrEn, 'zh');
  return entry[L] ?? entry.en ?? entry.zh ?? '';
}

