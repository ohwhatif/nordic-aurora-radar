/**
 * Aurora Radar — Static Global Geographic & Observatory Catalog
 * Pure frozen lookup tables (zero side effects, zero runtime I/O):
 *   1. Bidirectional Simplified <-> Traditional Chinese place-name character maps & travel aliases
 *   2. 120 verified live global aurora-capable METAR/ASOS laser ceilometer airports (both hemispheres)
 *   3. 67 global aurora-capable metro artificial-skyglow centers
 */

export const SIMP_TO_TRAD_GEO = Object.freeze({
  '萨': '薩', '兰': '蘭', '岛': '島', '国': '國', '尔': '爾', '亚': '亞', '罗': '羅', '苏': '蘇',
  '伦': '倫', '纳': '納', '维': '維', '达': '達', '东': '東', '湾': '灣', '区': '區', '县': '縣',
  '镇': '鎮', '马': '馬', '圣': '聖', '约': '約', '汉': '漢', '奥': '奧', '乌': '烏', '库': '庫',
  '莱': '萊', '凯': '凱', '卢': '盧', '麦': '麥', '温': '溫', '华': '華', '纽': '紐', '爱': '愛',
  '诺': '諾', '泽': '澤', '图': '圖', '宁': '寧', '龙': '龍', '门': '門', '头': '頭', '长': '長',
  '广': '廣', '阳': '陽', '阴': '陰', '岭': '嶺', '峡': '峽', '边': '邊', '铁': '鐵', '银': '銀',
  '铜': '銅', '锡': '錫', '万': '萬', '与': '與', '丰': '豐', '临': '臨', '义': '義', '乐': '樂',
  '乔': '喬', '云': '雲', '兴': '興', '关': '關', '内': '內', '冈': '岡', '别': '別', '剑': '劍',
  '劳': '勞', '勋': '勳', '双': '雙', '发': '發', '叶': '葉', '吴': '吳', '启': '啟', '坝': '壩',
  '寿': '壽', '岗': '崗', '庄': '莊', '庆': '慶', '开': '開', '张': '張', '归': '歸', '当': '當',
  '录': '錄', '怀': '懷', '态': '態', '恒': '恆', '扬': '揚', '无': '無', '时': '時', '晋': '晉',
  '晓': '曉', '术': '術', '机': '機', '来': '來', '杨': '楊', '桥': '橋', '梦': '夢', '欧': '歐',
  '汇': '匯', '汤': '湯', '沟': '溝', '沧': '滄', '济': '濟', '润': '潤', '淀': '澱', '渔': '漁',
  '滨': '濱', '滩': '灘', '灵': '靈', '灿': '燦', '环': '環', '现': '現', '玛': '瑪', '瑶': '瑤',
  '电': '電', '畅': '暢', '盐': '鹽', '盘': '盤', '离': '離', '积': '積', '红': '紅', '纬': '緯',
  '纯': '純', '纲': '綱', '绿': '綠', '联': '聯', '肃': '肅', '胜': '勝', '腾': '騰', '荣': '榮',
  '莲': '蓮', '蓝': '藍', '观': '觀', '贝': '貝', '贵': '貴', '费': '費', '贺': '賀', '赞': '贊',
  '车': '車', '轮': '輪', '软': '軟', '辉': '輝', '辽': '遼', '迈': '邁', '运': '運', '连': '連',
  '邓': '鄧', '郑': '鄭', '镜': '鏡', '闪': '閃', '闽': '閩', '阁': '閣', '陆': '陸', '陈': '陳',
  '险': '險', '陕': '陝', '随': '隨', '雾': '霧', '静': '靜', '韩': '韓', '风': '風', '飞': '飛',
  '驰': '馳', '鲁': '魯', '黄': '黃', '齐': '齊',
  // Extended global/East-Asian place-name characters (airports, Northeast China, Xinjiang, Eurasia)
  '沈': '瀋', '际': '際', '场': '場', '满': '滿', '鸡': '雞', '鹤': '鶴', '抚': '撫', '锦': '錦',
  '绥': '綏', '营': '營', '园': '園', '宝': '寶', '实': '實', '宾': '賓', '厦': '廈', '楼': '樓',
  '极': '極', '气': '氣', '洁': '潔', '独': '獨', '矿': '礦', '码': '碼', '筑': '築', '经': '經',
  '统': '統', '绵': '綿', '艺': '藝', '节': '節', '苍': '蒼', '萧': '蕭', '卫': '衛', '补': '補',
  '规': '規', '证': '證', '调': '調', '财': '財', '资': '資', '赛': '賽', '赵': '趙', '转': '轉',
  '轻': '輕', '迁': '遷', '进': '進', '远': '遠', '邮': '郵', '邻': '鄰', '钟': '鐘', '钢': '鋼',
  '钱': '錢', '锋': '鋒', '闭': '閉', '间': '間', '闻': '聞', '阶': '階', '顺': '順', '顿': '頓',
  '领': '領', '馆': '館', '驻': '駐', '验': '驗', '鱼': '魚', '鲜': '鮮', '鸟': '鳥', '鸣': '鳴',
  '鸭': '鴨', '鸿': '鴻', '鹅': '鵝', '鹰': '鷹', '丽': '麗', '乡': '鄉', '产': '產', '会': '會',
  '伟': '偉', '传': '傳', '体': '體', '军': '軍', '农': '農', '凉': '涼', '净': '淨', '华': '華',
  '单': '單', '历': '歷', '号': '號', '响': '響', '围': '圍', '坚': '堅', '坛': '壇', '声': '聲',
  '复': '復', '导': '導', '岁': '歲', '岚': '嵐', '带': '帶', '庙': '廟', '强': '強', '总': '總',
  '户': '戶', '护': '護', '报': '報', '旧': '舊', '条': '條', '树': '樹', '枫': '楓', '樱': '櫻',
  '浑': '渾', '灯': '燈', '烟': '煙', '热': '熱', '琼': '瓊', '礼': '禮', '线': '線', '结': '結',
  '缓': '緩', '网': '網', '芦': '蘆', '装': '裝', '视': '視', '觉': '覺', '计': '計', '诚': '誠',
  '语': '語', '赣': '贛', '跃': '躍', '轨': '軌', '载': '載', '输': '輸', '过': '過', '还': '還',
  '遥': '遙', '邹': '鄒', '钦': '欽', '铃': '鈴', '铭': '銘', '铺': '鋪', '链': '鏈', '锁': '鎖',
  '键': '鍵', '闸': '閘', '闹': '鬧', '阅': '閱', '队': '隊', '隐': '隱', '顾': '顧', '驱': '驅',
  '驾': '駕', '驿': '驛', '骏': '駿', '骑': '騎', '龟': '龜', '臺': '臺'
});

export const TRAD_TO_SIMP_GEO = Object.freeze(
  Object.fromEntries([
    ...Object.entries(SIMP_TO_TRAD_GEO)
      .filter(([s, t]) => s !== t)
      .map(([s, t]) => [t, s]),
    ['臺', '台']
  ])
);

export const CN_TO_TW_PLACES = Object.freeze([
  ['雷克雅未克', '雷克雅維克'],
  ['霍巴特', '荷巴特'],
  ['安克雷奇', '安克拉治'],
  ['卡尔加里', '卡加利'],
  ['卡爾加里', '卡加利'],
  ['埃德蒙顿', '艾德蒙頓'],
  ['埃德蒙頓', '艾德蒙頓'],
  ['特罗姆瑟', '特羅姆瑟'],
  ['罗瓦涅米', '羅瓦涅米'],
  ['费尔班克斯', '費爾班克斯'],
  ['阿克雷里', '阿克雷里'],
  ['基律纳', '基律納'],
  ['阿比斯库', '阿比斯庫'],
  ['纳尔维克', '納爾維克'],
  ['斯德哥尔摩', '斯德哥爾摩'],
  ['赫尔辛基', '赫爾辛基'],
  ['奥斯陆', '奧斯陸'],
  ['温哥华', '溫哥華']
]);

export const ZH_CITY_ALIASES = Object.freeze([
  // Nordic & Iceland
  [/冰島|冰岛|雷克雅維克|雷克雅未克|アイスランド|レイキャビク|レイキャヴィク|아이슬란드|레이캬비크|레이캬비크/, 'Reykjavik'],
  [/阿克雷里|阿庫雷里|阿库雷里|アークレイリ|아쿠레이리/, 'Akureyri'],
  [/維克|维克|黑沙灘|黑沙滩|ヴィーク|비크/, 'Vik'],
  [/米湖|米瓦頓|米瓦顿|ミーヴァトン|미바튼/, 'Myvatn'],
  [/赫本|冰河湖|傑古沙龍|杰古沙龙|ヘプン|호픈/, 'Hofn'],
  [/特羅姆瑟|特罗姆瑟|特龍索|トロムソ|트롬쇠|트롬소/, 'Tromso'],
  [/阿爾塔|阿尔塔|アルタ|알타/, 'Alta'],
  [/羅浮敦|罗浮敦|羅弗敦|斯沃爾韋爾|ロフォーテン|スヴォルヴェル|로포텐|스볼베르/, 'Svolvaer'],
  [/塞尼亞|塞尼亚|セニャ|세냐/, 'Senja'],
  [/納爾維克|纳尔维克|ナルヴィク|ナルビク|나르비크/, 'Narvik'],
  [/博德|博徳|ボードー|보되/, 'Bodo'],
  [/阿比斯庫|阿比斯库|アビスコ|아비스코/, 'Abisko'],
  [/基律納|基律纳|キルナ|키루나/, 'Kiruna'],
  [/希爾克內斯|希尔克内斯|基爾克內斯|キルケネス|시르케네스|키르케네스/, 'Kirkenes'],
  [/羅瓦涅米|罗瓦涅米|聖誕老人村|圣诞老人村|ロヴァニエミ|ロバニエミ|サンタクロース村|로바니에미/, 'Rovaniemi'],
  [/萊維|莱维|レヴィ|레비/, 'Levi'],
  [/薩利色爾卡|萨利色尔卡|玻璃屋|サーリセルカ|사리셀카/, 'Saariselka'],
  [/伊納里|伊纳里|イナリ|이나리/, 'Inari'],
  [/斯瓦巴|斯瓦爾巴|朗伊爾城|朗伊尔城|スヴァールバル|ロングイェールビーン|스발바르|롱이어비엔/, 'Longyearbyen'],
  [/奧斯陸|奥斯陆|オスロ|오슬로/, 'Oslo'],
  [/卑爾根|卑尔根|ベルゲン|베르겐/, 'Bergen'],
  [/斯德哥爾摩|斯德哥尔摩|ストックホルム|스톡홀름/, 'Stockholm'],
  [/赫爾辛基|赫尔辛基|ヘルシンキ|헬싱키/, 'Helsinki'],
  [/哥本哈根|コペンハーゲン|코펜하겐/, 'Copenhagen'],
  // UK, Ireland & Northern Europe
  [/愛丁堡|爱丁堡|蘇格蘭|苏格兰|エディンバラ|スコットランド|에든버러|에딘버러|스코틀랜드/, 'Edinburgh'],
  [/格拉斯哥|グラスゴー|글래스고/, 'Glasgow'],
  [/倫敦|伦敦|ロンドン|런던/, 'London'],
  [/都柏林|ダブリン|더블린/, 'Dublin'],
  [/柏林|ベルリン|베를린/, 'Berlin'],
  [/漢堡|汉堡|ハンブルク|함부르크/, 'Hamburg'],
  [/阿姆斯特丹|アムステルダム|암스테르담/, 'Amsterdam'],
  [/塔林|タリン|탈린/, 'Tallinn'],
  [/里加|リガ|리가/, 'Riga'],
  // Arctic Russia & Siberia
  [/摩爾曼斯克|摩尔曼斯克|捷里別爾卡|捷里别尔卡|ムルマンスク|テリベルカ|무르만스크|테리베르카/, 'Murmansk'],
  [/雅庫茨克|雅库茨克|ヤクーツク|야쿠츠크/, 'Yakutsk'],
  [/諾里爾斯克|诺里尔斯克|ノリリスク|노릴스크/, 'Norilsk'],
  [/薩列哈爾德|萨列哈尔德|サレハルド|살레하르트/, 'Salekhard'],
  [/伊爾庫茨克|伊尔库茨克|貝加爾湖|贝加尔湖|イルクーツク|バイカル湖|이르쿠츠크|바이칼/, 'Irkutsk'],
  [/聖彼得堡|圣彼得堡|サンクトペテルブルク|상트페테르부르크/, 'Saint Petersburg'],
  [/新西伯利亞|新西伯利亚|ノヴォシビルスク|노보시비르스크/, 'Novosibirsk'],
  [/葉卡捷琳堡|叶卡捷琳堡|エカテリンブルク|예카테린부르크/, 'Yekaterinburg'],
  [/海參崴|海参崴|符拉迪沃斯托克|ウラジオストク|블라디보스토크/, 'Vladivostok'],
  [/堪察加|カムチャツカ|캄차카/, 'Petropavlovsk-Kamchatsky'],
  // North America
  [/安克拉治|安克雷奇|アンカレッジ|앵커리지/, 'Anchorage'],
  [/費爾班克斯|费尔班克斯|阿拉斯加|フェアバンクス|アラスカ|페어뱅크스|알래스카/, 'Fairbanks'],
  [/黃刀|黄刀|イエローナイフ|옐로나이프/, 'Yellowknife'],
  [/白馬市|白马市|ホワイトホース|화이트호스/, 'Whitehorse'],
  [/班夫|班芙|バンフ|밴프/, 'Banff'],
  [/卡加利|卡爾加里|卡尔加里|カルガリー|캘거리/, 'Calgary'],
  [/艾德蒙頓|愛民頓|埃德蒙顿|エドモントン|에드먼턴/, 'Edmonton'],
  [/溫哥華|温哥华|バンクーバー|밴쿠버/, 'Vancouver'],
  [/溫尼伯|温尼伯|ウィニペグ|위니펙/, 'Winnipeg'],
  [/多倫多|多伦多|トロント|토론토/, 'Toronto'],
  [/渥太華|渥太华|オタワ|오타와/, 'Ottawa'],
  [/蒙特婁|蒙特利爾|蒙特利尔|モントリオール|몬트리올/, 'Montreal'],
  [/魁北克|ケベック|퀘벡/, 'Quebec City'],
  [/西雅圖|西雅图|シアトル|시애틀/, 'Seattle'],
  [/芝加哥|シカゴ|시카고/, 'Chicago'],
  [/波士頓|波士顿|ボストン|보스턴/, 'Boston'],
  // East Asia (Northern China, Xinjiang, Mongolia, Hokkaido & major portals)
  [/哈爾濱|哈尔滨|ハルビン|하얼빈/, 'Harbin'],
  [/漠河|北極村|北极村|北紅村|北红村|モホ|모허/, 'Mohe'],
  [/呼倫貝爾|呼伦贝尔|海拉爾|海拉尔|フルンボイル|ハイラル|후룬베이얼|하이라얼/, 'Hailar'],
  [/根河|건허/, 'Genhe'],
  [/滿洲里|满洲里|満洲里|만저우리/, 'Manzhouli'],
  [/阿勒泰|喀納斯|喀纳斯|禾木|アルタイ|カナス|알타이|카나스/, 'Altay'],
  [/烏魯木齊|乌鲁木齐|ウルムチ|우루무치/, 'Urumqi'],
  [/烏蘭巴托|乌兰巴托|ウランバートル|울란바토르/, 'Ulaanbaatar'],
  [/長春|长春|長春|창춘/, 'Changchun'],
  [/瀋陽|沈阳|沈陽|선양/, 'Shenyang'],
  [/大連|大连|다롄/, 'Dalian'],
  [/黑河|黒河|헤이허/, 'Heihe'],
  [/齊齊哈爾|齐齐哈尔|チチハル|치치하얼/, 'Qiqihar'],
  [/北京|ペキン|베이징/, 'Beijing'],
  [/札幌|北海道|さっぽろ|サッポロ|삿포로|홋카이도/, 'Sapporo'],
  [/旭川|あさひかわ|アサヒカワ|아사히카와/, 'Asahikawa'],
  [/稚內|稚内|わっかない|ワッカナイ|왓카나이/, 'Wakkanai'],
  [/名寄|なよろ|ナヨロ|나요로/, 'Nayoro'],
  [/陸別|陆别|りくべつ|リクベツ|리쿠베쓰|리쿠베츠/, 'Rikubetsu'],
  [/紋別|纹别|もんべつ|モンベツ|몬베쓰/, 'Monbetsu'],
  [/中標津|中标津|知床|なかしべつ|しれとこ|나카시베쓰|시레토코/, 'Nakashibetsu'],
  [/函館|函馆|はこだて|ハコダテ|하코다테/, 'Hakodate'],
  [/釧路|钏路|くしろ|クシロ|구시로/, 'Kushiro'],
  [/帶廣|带广|帯広|おびひろ|オビヒロ|오비히로/, 'Obihiro'],
  [/網走|网走|女滿別|女满别|女満別|あばしり|アバシリ|めまんべつ|아바시리|메만베쓰/, 'Abashiri'],
  [/青森|あおもり|アオモリ|아오모리/, 'Aomori'],
  [/首爾|首尔|ソウル|서울/, 'Seoul'],
  [/台北|臺北|たいぺい|타이베이/, 'Taipei'],
  [/東京|东京|とうきょう|トウキョウ|도쿄/, 'Tokyo'],
  // Southern Hemisphere (NZ, Tasmania, Australia, Patagonia)
  [/皇后鎮|皇后镇|クイーンズタウン|퀸스타운|퀸즈타운/, 'Queenstown'],
  [/蒂卡波|特卡波|提卡波|テカポ|테카포/, 'Lake Tekapo'],
  [/但尼丁|達尼丁|达尼丁|ダニーデン|더니든/, 'Dunedin'],
  [/基督城|クライストチャーチ|크라이스트처치/, 'Christchurch'],
  [/奧克蘭|奥克兰|オークランド|오클랜드/, 'Auckland'],
  [/威靈頓|威灵顿|ウェリントン|웰링턴/, 'Wellington'],
  [/荷巴特|霍巴特|塔斯馬尼亞|塔斯马尼亚|ホバート|タスマニア|호바트|태즈메이니아/, 'Hobart'],
  [/墨爾本|墨尔本|メルボルン|멜버른/, 'Melbourne'],
  [/烏斯懷亞|乌斯怀亚|ウシュアイア|우수아이아/, 'Ushuaia'],
  [/蓬塔阿雷納斯|蓬塔阿雷纳斯|プンタアレナス|푼타아레나스/, 'Punta Arenas']
]);

/**
 * Curated global aurora-capable airport laser ceilometer registry (METAR/ASOS).
 * Every station verified live via MET Norway tafmetar (EN*) or CORS-enabled IEM currents.json.
 * iemId uses 3-letter FAA ID for CONUS US stations on IEM and 4-letter ICAO elsewhere.
 */
export const METAR_STATIONS = [
  // Norway (dual-source: MET Norway tafmetar + IEM)
  { icao: 'ENTC', iemId: 'ENTC', name: 'Tromsø',             lat: 69.683,  lon: 18.919 },
  { icao: 'ENAT', iemId: 'ENAT', name: 'Alta',               lat: 69.976,  lon: 23.372 },
  { icao: 'ENEV', iemId: 'ENEV', name: 'Narvik/Evenes',      lat: 68.491,  lon: 16.678 },
  { icao: 'ENSH', iemId: 'ENSH', name: 'Svolvær',            lat: 68.243,  lon: 14.669 },
  { icao: 'ENLK', iemId: 'ENLK', name: 'Leknes',             lat: 68.153,  lon: 13.609 },
  { icao: 'ENBO', iemId: 'ENBO', name: 'Bodø',               lat: 67.269,  lon: 14.365 },
  { icao: 'ENDU', iemId: 'ENDU', name: 'Bardufoss',          lat: 69.056,  lon: 18.540 },
  { icao: 'ENKR', iemId: 'ENKR', name: 'Kirkenes',           lat: 69.726,  lon: 29.891 },
  { icao: 'ENSB', iemId: 'ENSB', name: 'Svalbard',           lat: 78.246,  lon: 15.466 },
  { icao: 'ENGM', iemId: 'ENGM', name: 'Oslo',               lat: 60.194,  lon: 11.100 },
  { icao: 'ENBR', iemId: 'ENBR', name: 'Bergen',             lat: 60.293,  lon: 5.218 },
  { icao: 'ENVA', iemId: 'ENVA', name: 'Trondheim',          lat: 63.458,  lon: 10.924 },
  // Sweden
  { icao: 'ESNQ', iemId: 'ESNQ', name: 'Kiruna',             lat: 67.822,  lon: 20.337 },
  { icao: 'ESPA', iemId: 'ESPA', name: 'Luleå',              lat: 65.544,  lon: 22.122 },
  { icao: 'ESNU', iemId: 'ESNU', name: 'Umeå',               lat: 63.792,  lon: 20.283 },
  { icao: 'ESNZ', iemId: 'ESNZ', name: 'Östersund',          lat: 63.194,  lon: 14.502 },
  { icao: 'ESSA', iemId: 'ESSA', name: 'Stockholm',          lat: 59.652,  lon: 17.919 },
  // Finland
  { icao: 'EFRO', iemId: 'EFRO', name: 'Rovaniemi',          lat: 66.565,  lon: 25.830 },
  { icao: 'EFIV', iemId: 'EFIV', name: 'Ivalo',              lat: 68.607,  lon: 27.405 },
  { icao: 'EFKT', iemId: 'EFKT', name: 'Kittilä',            lat: 67.701,  lon: 24.847 },
  { icao: 'EFKS', iemId: 'EFKS', name: 'Kuusamo',            lat: 65.988,  lon: 29.239 },
  { icao: 'EFOU', iemId: 'EFOU', name: 'Oulu',               lat: 64.930,  lon: 25.355 },
  { icao: 'EFHK', iemId: 'EFHK', name: 'Helsinki',           lat: 60.317,  lon: 24.963 },
  // Iceland & Greenland
  { icao: 'BIRK', iemId: 'BIRK', name: 'Reykjavik',          lat: 64.130,  lon: -21.941 },
  { icao: 'BIKF', iemId: 'BIKF', name: 'Keflavik',           lat: 63.985,  lon: -22.606 },
  { icao: 'BIAR', iemId: 'BIAR', name: 'Akureyri',           lat: 65.660,  lon: -18.073 },
  { icao: 'BIEG', iemId: 'BIEG', name: 'Egilsstaðir',        lat: 65.283,  lon: -14.401 },
  { icao: 'BIVM', iemId: 'BIVM', name: 'Vestmannaeyjar',     lat: 63.424,  lon: -20.279 },
  { icao: 'BIHN', iemId: 'BIHN', name: 'Höfn',               lat: 64.296,  lon: -15.227 },
  { icao: 'BIIS', iemId: 'BIIS', name: 'Ísafjörður',         lat: 66.058,  lon: -23.135 },
  { icao: 'BGGH', iemId: 'BGGH', name: 'Nuuk',               lat: 64.191,  lon: -51.678 },
  { icao: 'BGSF', iemId: 'BGSF', name: 'Kangerlussuaq',      lat: 67.012,  lon: -50.712 },
  // Alaska & Canada
  { icao: 'PAFA', iemId: 'PAFA', name: 'Fairbanks',          lat: 64.815,  lon: -147.856 },
  { icao: 'PAFB', iemId: 'PAFB', name: 'Fort Wainwright',    lat: 64.838,  lon: -147.614 },
  { icao: 'PAEI', iemId: 'PAEI', name: 'Eielson',            lat: 64.666,  lon: -147.102 },
  { icao: 'PABI', iemId: 'PABI', name: 'Delta Junction',     lat: 63.995,  lon: -145.718 },
  { icao: 'PATK', iemId: 'PATK', name: 'Talkeetna',          lat: 62.320,  lon: -150.095 },
  { icao: 'PANC', iemId: 'PANC', name: 'Anchorage',          lat: 61.174,  lon: -149.996 },
  { icao: 'PAEN', iemId: 'PAEN', name: 'Kenai',              lat: 60.580,  lon: -151.239 },
  { icao: 'PAWD', iemId: 'PAWD', name: 'Seward',             lat: 60.127,  lon: -149.419 },
  { icao: 'PAJN', iemId: 'PAJN', name: 'Juneau',             lat: 58.355,  lon: -134.576 },
  { icao: 'PAOM', iemId: 'PAOM', name: 'Nome',               lat: 64.512,  lon: -165.445 },
  { icao: 'PABR', iemId: 'PABR', name: 'Utqiaġvik',          lat: 71.283,  lon: -156.792 },
  { icao: 'PASC', iemId: 'PASC', name: 'Deadhorse',          lat: 70.195,  lon: -148.465 },
  { icao: 'PAOR', iemId: 'PAOR', name: 'Northway',           lat: 62.961,  lon: -141.929 },
  { icao: 'CYZF', iemId: 'CYZF', name: 'Yellowknife',        lat: 62.463,  lon: -114.440 },
  { icao: 'CYHY', iemId: 'CYHY', name: 'Hay River',          lat: 60.840,  lon: -115.783 },
  { icao: 'CYSM', iemId: 'CYSM', name: 'Fort Smith',         lat: 60.026,  lon: -111.929 },
  { icao: 'CYFS', iemId: 'CYFS', name: 'Fort Simpson',       lat: 61.760,  lon: -121.237 },
  { icao: 'CYEV', iemId: 'CYEV', name: 'Inuvik',             lat: 68.304,  lon: -133.483 },
  { icao: 'CYDA', iemId: 'CYDA', name: 'Dawson City',        lat: 64.043,  lon: -139.128 },
  { icao: 'CYXY', iemId: 'CYXY', name: 'Whitehorse',         lat: 60.710,  lon: -135.067 },
  { icao: 'CYQH', iemId: 'CYQH', name: 'Watson Lake',        lat: 60.116,  lon: -128.823 },
  { icao: 'CYMM', iemId: 'CYMM', name: 'Fort McMurray',      lat: 56.653,  lon: -111.222 },
  { icao: 'CYQU', iemId: 'CYQU', name: 'Grande Prairie',     lat: 55.180,  lon: -118.885 },
  { icao: 'CYYQ', iemId: 'CYYQ', name: 'Churchill',          lat: 58.739,  lon: -94.065 },
  { icao: 'CYRT', iemId: 'CYRT', name: 'Rankin Inlet',       lat: 62.811,  lon: -92.116 },
  { icao: 'CYFB', iemId: 'CYFB', name: 'Iqaluit',            lat: 63.756,  lon: -68.556 },
  { icao: 'CYWG', iemId: 'CYWG', name: 'Winnipeg',           lat: 49.910,  lon: -97.240 },
  { icao: 'CYEG', iemId: 'CYEG', name: 'Edmonton',           lat: 53.310,  lon: -113.580 },
  { icao: 'CYBW', iemId: 'CYBW', name: 'Springbank',         lat: 51.103,  lon: -114.374 },
  { icao: 'CYYC', iemId: 'CYYC', name: 'Calgary',            lat: 51.114,  lon: -114.020 },
  { icao: 'CYXE', iemId: 'CYXE', name: 'Saskatoon',          lat: 52.170,  lon: -106.691 },
  { icao: 'CYVR', iemId: 'CYVR', name: 'Vancouver',          lat: 49.183,  lon: -123.168 },
  { icao: 'CYQT', iemId: 'CYQT', name: 'Thunder Bay',        lat: 48.372,  lon: -89.324 },
  { icao: 'CYYZ', iemId: 'CYYZ', name: 'Toronto',            lat: 43.677,  lon: -79.631 },
  { icao: 'CYOW', iemId: 'CYOW', name: 'Ottawa',             lat: 45.322,  lon: -75.669 },
  { icao: 'CYUL', iemId: 'CYUL', name: 'Montreal',           lat: 45.468,  lon: -73.741 },
  { icao: 'CYQB', iemId: 'CYQB', name: 'Quebec City',        lat: 46.791,  lon: -71.393 },
  // Northern CONUS US (IEM 3-letter FAA IDs)
  { icao: 'KDLH', iemId: 'DLH',  name: 'Duluth',             lat: 46.842,  lon: -92.194 },
  { icao: 'KMSP', iemId: 'MSP',  name: 'Minneapolis',        lat: 44.882,  lon: -93.222 },
  { icao: 'KGFK', iemId: 'GFK',  name: 'Grand Forks',        lat: 47.949,  lon: -97.176 },
  { icao: 'KFAR', iemId: 'FAR',  name: 'Fargo',              lat: 46.925,  lon: -96.811 },
  { icao: 'KGTF', iemId: 'GTF',  name: 'Great Falls',        lat: 47.482,  lon: -111.371 },
  { icao: 'KMSO', iemId: 'MSO',  name: 'Missoula',           lat: 46.921,  lon: -114.093 },
  { icao: 'KBIL', iemId: 'BIL',  name: 'Billings',           lat: 45.807,  lon: -108.542 },
  { icao: 'KBOI', iemId: 'BOI',  name: 'Boise',              lat: 43.567,  lon: -116.241 },
  { icao: 'KSEA', iemId: 'SEA',  name: 'Seattle',            lat: 47.449,  lon: -122.309 },
  { icao: 'KORD', iemId: 'ORD',  name: 'Chicago',            lat: 41.960,  lon: -87.932 },
  { icao: 'KDTW', iemId: 'DTW',  name: 'Detroit',            lat: 42.230,  lon: -83.330 },
  { icao: 'KBUF', iemId: 'BUF',  name: 'Buffalo',            lat: 42.941,  lon: -78.736 },
  { icao: 'KBTV', iemId: 'BTV',  name: 'Burlington',         lat: 44.472,  lon: -73.153 },
  { icao: 'KBOS', iemId: 'BOS',  name: 'Boston',             lat: 42.361,  lon: -71.010 },
  // UK, Ireland, Baltics & Northern Europe
  { icao: 'EGPH', iemId: 'EGPH', name: 'Edinburgh',          lat: 55.950,  lon: -3.373 },
  { icao: 'EGPF', iemId: 'EGPF', name: 'Glasgow',            lat: 55.872,  lon: -4.433 },
  { icao: 'EGPE', iemId: 'EGPE', name: 'Inverness',          lat: 57.543,  lon: -4.048 },
  { icao: 'EGPD', iemId: 'EGPD', name: 'Aberdeen',           lat: 57.202,  lon: -2.198 },
  { icao: 'EGPB', iemId: 'EGPB', name: 'Shetland',           lat: 59.879,  lon: -1.296 },
  { icao: 'EGAA', iemId: 'EGAA', name: 'Belfast',            lat: 54.658,  lon: -6.216 },
  { icao: 'EIDW', iemId: 'EIDW', name: 'Dublin',             lat: 53.421,  lon: -6.298 },
  { icao: 'EGCC', iemId: 'EGCC', name: 'Manchester',         lat: 53.354,  lon: -2.275 },
  { icao: 'EGLL', iemId: 'EGLL', name: 'London',             lat: 51.479,  lon: -0.461 },
  { icao: 'EKCH', iemId: 'EKCH', name: 'Copenhagen',         lat: 55.618,  lon: 12.656 },
  { icao: 'EHAM', iemId: 'EHAM', name: 'Amsterdam',          lat: 52.315,  lon: 4.790 },
  { icao: 'EDDH', iemId: 'EDDH', name: 'Hamburg',            lat: 53.635,  lon: 9.990 },
  { icao: 'EDDB', iemId: 'EDDB', name: 'Berlin',             lat: 52.382,  lon: 13.533 },
  { icao: 'EETN', iemId: 'EETN', name: 'Tallinn',            lat: 59.413,  lon: 24.833 },
  { icao: 'EVRA', iemId: 'EVRA', name: 'Riga',               lat: 56.924,  lon: 23.971 },
  { icao: 'EYVI', iemId: 'EYVI', name: 'Vilnius',            lat: 54.633,  lon: 25.283 },
  // Arctic Russia, Urals, Siberia & Russian Far East
  { icao: 'ULMM', iemId: 'ULMM', name: 'Murmansk',           lat: 68.783,  lon: 32.750 },
  { icao: 'ULAA', iemId: 'ULAA', name: 'Arkhangelsk',        lat: 64.504,  lon: 40.728 },
  { icao: 'ULLI', iemId: 'ULLI', name: 'Saint Petersburg',   lat: 59.967,  lon: 30.300 },
  { icao: 'USSS', iemId: 'USSS', name: 'Yekaterinburg',      lat: 56.745,  lon: 60.792 },
  { icao: 'USDD', iemId: 'USDD', name: 'Salekhard',          lat: 66.591,  lon: 66.611 },
  { icao: 'USRR', iemId: 'USRR', name: 'Surgut',             lat: 61.342,  lon: 73.422 },
  { icao: 'UNOO', iemId: 'UNOO', name: 'Omsk',               lat: 54.964,  lon: 73.320 },
  { icao: 'UNNT', iemId: 'UNNT', name: 'Novosibirsk',        lat: 55.013,  lon: 82.651 },
  { icao: 'UOOO', iemId: 'UOOO', name: 'Norilsk',            lat: 69.308,  lon: 87.322 },
  { icao: 'UNKL', iemId: 'UNKL', name: 'Krasnoyarsk',        lat: 56.033,  lon: 92.750 },
  { icao: 'UIII', iemId: 'UIII', name: 'Irkutsk',            lat: 52.267,  lon: 104.317 },
  { icao: 'UIUU', iemId: 'UIUU', name: 'Ulan-Ude',           lat: 51.808,  lon: 107.443 },
  { icao: 'UIAA', iemId: 'UIAA', name: 'Chita',              lat: 52.026,  lon: 113.310 },
  { icao: 'UHBB', iemId: 'UHBB', name: 'Blagoveshchensk',    lat: 50.425,  lon: 127.412 },
  { icao: 'UEEE', iemId: 'UEEE', name: 'Yakutsk',            lat: 62.017,  lon: 129.717 },
  { icao: 'UHHH', iemId: 'UHHH', name: 'Khabarovsk',         lat: 48.527,  lon: 135.184 },
  { icao: 'UHSS', iemId: 'UHSS', name: 'Yuzhno-Sakhalinsk',  lat: 46.887,  lon: 142.719 },
  { icao: 'UHMM', iemId: 'UHMM', name: 'Magadan',            lat: 59.911,  lon: 150.720 },
  { icao: 'UHPP', iemId: 'UHPP', name: 'Kamchatka',          lat: 53.175,  lon: 158.444 },
  // Central & East Asia (Kazakhstan, Mongolia, Northern China, Korea & Hokkaido/Tohoku)
  { icao: 'UACC', iemId: 'UACC', name: 'Astana',             lat: 51.024,  lon: 71.468 },
  { icao: 'UASK', iemId: 'UASK', name: 'Oskemen',            lat: 50.027,  lon: 82.500 },
  { icao: 'ZMCK', iemId: 'ZMCK', name: 'Ulaanbaatar',        lat: 47.651,  lon: 106.822 },
  { icao: 'ZYHB', iemId: 'ZYHB', name: 'Harbin',             lat: 45.623,  lon: 126.250 },
  { icao: 'ZYCC', iemId: 'ZYCC', name: 'Changchun',          lat: 43.996,  lon: 125.685 },
  { icao: 'ZYTX', iemId: 'ZYTX', name: 'Shenyang',           lat: 41.640,  lon: 123.483 },
  { icao: 'ZYTL', iemId: 'ZYTL', name: 'Dalian',             lat: 38.961,  lon: 121.556 },
  { icao: 'ZWWW', iemId: 'ZWWW', name: 'Urumqi',             lat: 43.907,  lon: 87.474 },
  { icao: 'ZBAA', iemId: 'ZBAA', name: 'Beijing',            lat: 40.080,  lon: 116.585 },
  { icao: 'RKNY', iemId: 'RKNY', name: 'Yangyang',           lat: 38.061,  lon: 128.669 },
  { icao: 'RJCW', iemId: 'RJCW', name: 'Wakkanai',           lat: 45.404,  lon: 141.802 },
  { icao: 'RJEB', iemId: 'RJEB', name: 'Monbetsu',           lat: 44.304,  lon: 143.404 },
  { icao: 'RJCN', iemId: 'RJCN', name: 'Nakashibetsu',       lat: 43.578,  lon: 144.960 },
  { icao: 'RJCC', iemId: 'RJCC', name: 'Sapporo',            lat: 42.775,  lon: 141.692 },
  { icao: 'RJEC', iemId: 'RJEC', name: 'Asahikawa',          lat: 43.671,  lon: 142.448 },
  { icao: 'RJCH', iemId: 'RJCH', name: 'Hakodate',           lat: 41.770,  lon: 140.822 },
  { icao: 'RJCK', iemId: 'RJCK', name: 'Kushiro',            lat: 43.041,  lon: 144.193 },
  { icao: 'RJCB', iemId: 'RJCB', name: 'Obihiro',            lat: 42.733,  lon: 143.217 },
  { icao: 'RJCM', iemId: 'RJCM', name: 'Memanbetsu',         lat: 43.881,  lon: 144.164 },
  { icao: 'RJSA', iemId: 'RJSA', name: 'Aomori',             lat: 40.733,  lon: 140.689 },
  // Southern Hemisphere (New Zealand, Tasmania, Victoria & Patagonia)
  { icao: 'NZQN', iemId: 'NZQN', name: 'Queenstown',         lat: -45.021, lon: 168.739 },
  { icao: 'NZDN', iemId: 'NZDN', name: 'Dunedin',            lat: -45.928, lon: 170.198 },
  { icao: 'NZNV', iemId: 'NZNV', name: 'Invercargill',       lat: -46.412, lon: 168.313 },
  { icao: 'NZCH', iemId: 'NZCH', name: 'Christchurch',       lat: -43.489, lon: 172.532 },
  { icao: 'NZWN', iemId: 'NZWN', name: 'Wellington',         lat: -41.327, lon: 174.805 },
  { icao: 'NZAA', iemId: 'NZAA', name: 'Auckland',           lat: -37.008, lon: 174.792 },
  { icao: 'YMHB', iemId: 'YMHB', name: 'Hobart',             lat: -42.836, lon: 147.510 },
  { icao: 'YMLT', iemId: 'YMLT', name: 'Launceston',         lat: -41.545, lon: 147.214 },
  { icao: 'YMML', iemId: 'YMML', name: 'Melbourne',          lat: -37.666, lon: 144.832 },
  { icao: 'SAWH', iemId: 'SAWH', name: 'Ushuaia',            lat: -54.843, lon: -68.296 },
  { icao: 'SCCI', iemId: 'SCCI', name: 'Punta Arenas',       lat: -53.003, lon: -70.855 },
  { icao: 'SAWC', iemId: 'SAWC', name: 'El Calafate',        lat: -50.280, lon: -72.053 },
  { icao: 'SAWG', iemId: 'SAWG', name: 'Río Gallegos',       lat: -51.617, lon: -69.283 },
  { icao: 'SAVC', iemId: 'SAVC', name: 'Comodoro Rivadavia', lat: -45.783, lon: -67.500 },
  // Greenland, Faroes, Scottish Highlands/Islands, Northern US/Canada & Great Ocean Rd (all verified live IEM CORS)
  { icao: 'BGJN', iemId: 'BGJN', name: 'Ilulissat',          lat: 69.240,  lon: -51.066 },
  { icao: 'EKVG', iemId: 'EKVG', name: 'Vágar (Faroes)',     lat: 62.066,  lon: -7.285 },
  { icao: 'EGPC', iemId: 'EGPC', name: 'Wick',               lat: 58.459,  lon: -3.093 },
  { icao: 'EGPA', iemId: 'EGPA', name: 'Kirkwall (Orkney)',  lat: 58.954,  lon: -2.901 },
  { icao: 'EGPO', iemId: 'EGPO', name: 'Stornoway',          lat: 58.216,  lon: -6.331 },
  { icao: 'KINL', iemId: 'INL',  name: 'Intl Falls / Voyageurs', lat: 48.559, lon: -93.396 },
  { icao: 'KBGR', iemId: 'BGR',  name: 'Bangor',             lat: 44.807,  lon: -68.828 },
  { icao: 'KBHB', iemId: 'BHB',  name: 'Bar Harbor / Acadia',lat: 44.450,  lon: -68.361 },
  { icao: 'KCIU', iemId: 'CIU',  name: 'Sault Ste. Marie',   lat: 46.250,  lon: -84.470 },
  { icao: 'KGPI', iemId: 'GPI',  name: 'Kalispell / Glacier',lat: 48.304,  lon: -114.264 },
  { icao: 'CYVP', iemId: 'CYVP', name: 'Kuujjuaq',           lat: 58.096,  lon: -68.427 },
  { icao: 'YMAV', iemId: 'YMAV', name: 'Avalon / Great Ocean Rd', lat: -38.029, lon: 144.478 }
];

/**
 * Global aurora-capable urban artificial-skyglow catalog (Falchi et al. 2016 radiance proxy).
 * Used strictly as an observational visibility/glare advisory (never alters astronomical darkScore).
 */
export const URBAN_GLARE_CENTERS = Object.freeze([
  // Nordic & Iceland metros / aurora hubs
  { id: 'oslo',         name: '奧斯陸',       nameEn: 'Oslo',             lat: 59.9127,  lon: 10.7461,   coreKm: 9,   domeKm: 32, peakL: 24 },
  { id: 'stockholm',    name: '斯德哥爾摩',   nameEn: 'Stockholm',        lat: 59.3293,  lon: 18.0686,   coreKm: 12,  domeKm: 38, peakL: 28 },
  { id: 'uppsala',      name: '烏普薩拉',     nameEn: 'Uppsala',          lat: 59.8586,  lon: 17.6389,   coreKm: 5,   domeKm: 18, peakL: 10 },
  { id: 'helsinki',     name: '赫爾辛基',     nameEn: 'Helsinki',         lat: 60.1699,  lon: 24.9384,   coreKm: 11,  domeKm: 34, peakL: 24 },
  { id: 'tallinn',      name: '塔林',         nameEn: 'Tallinn',          lat: 59.4370,  lon: 24.7536,   coreKm: 7,   domeKm: 22, peakL: 16 },
  { id: 'riga',         name: '里加',         nameEn: 'Riga',             lat: 56.9496,  lon: 24.1052,   coreKm: 8,   domeKm: 26, peakL: 18 },
  { id: 'copenhagen',   name: '哥本哈根',     nameEn: 'Copenhagen',       lat: 55.6761,  lon: 12.5683,   coreKm: 12,  domeKm: 36, peakL: 28 },
  { id: 'gothenburg',   name: '哥德堡',       nameEn: 'Gothenburg',       lat: 57.7089,  lon: 11.9746,   coreKm: 8,   domeKm: 26, peakL: 16 },
  { id: 'malmo',        name: '馬爾默',       nameEn: 'Malmö',            lat: 55.6050,  lon: 13.0038,   coreKm: 7,   domeKm: 22, peakL: 14 },
  { id: 'bergen',       name: '卑爾根',       nameEn: 'Bergen',           lat: 60.3913,  lon: 5.3221,    coreKm: 6,   domeKm: 20, peakL: 12 },
  { id: 'trondheim',    name: '特隆赫姆',     nameEn: 'Trondheim',        lat: 63.4305,  lon: 10.3951,   coreKm: 5,   domeKm: 18, peakL: 12 },
  { id: 'stavanger',    name: '斯塔萬格',     nameEn: 'Stavanger',        lat: 58.9700,  lon: 5.7331,    coreKm: 6,   domeKm: 20, peakL: 12 },
  { id: 'tampere',      name: '坦佩雷',       nameEn: 'Tampere',          lat: 61.4978,  lon: 23.7610,   coreKm: 6,   domeKm: 20, peakL: 12 },
  { id: 'oulu',         name: '奧盧',         nameEn: 'Oulu',             lat: 65.0121,  lon: 25.4651,   coreKm: 5,   domeKm: 18, peakL: 9 },
  { id: 'aarhus',       name: '奧胡斯',       nameEn: 'Aarhus',           lat: 56.1629,  lon: 10.2039,   coreKm: 6,   domeKm: 20, peakL: 12 },
  { id: 'reykjavik',    name: '雷克雅維克',   nameEn: 'Reykjavik',        lat: 64.1466,  lon: -21.9426,  coreKm: 5,   domeKm: 18, peakL: 12 },
  { id: 'tromso',       name: 'Tromsø',       nameEn: 'Tromsø',           lat: 69.6492,  lon: 18.9553,   coreKm: 3,   domeKm: 10, peakL: 4.5 },
  { id: 'rovaniemi',    name: 'Rovaniemi',    nameEn: 'Rovaniemi',        lat: 66.5039,  lon: 25.7294,   coreKm: 3,   domeKm: 10, peakL: 4.0 },
  // Arctic Russia, Urals, Siberia & Far East
  { id: 'murmansk',     name: '摩爾曼斯克',   nameEn: 'Murmansk',         lat: 68.9585,  lon: 33.0827,   coreKm: 6,   domeKm: 20, peakL: 13 },
  { id: 'stpetersburg', name: '聖彼得堡',     nameEn: 'Saint Petersburg', lat: 59.9343,  lon: 30.3351,   coreKm: 18,  domeKm: 52, peakL: 36 },
  { id: 'yekaterinburg',name: '葉卡捷琳堡',   nameEn: 'Yekaterinburg',    lat: 56.8389,  lon: 60.6057,   coreKm: 13,  domeKm: 38, peakL: 26 },
  { id: 'omsk',         name: '鄂木斯克',     nameEn: 'Omsk',             lat: 54.9885,  lon: 73.3242,   coreKm: 11,  domeKm: 32, peakL: 22 },
  { id: 'novosibirsk',  name: '新西伯利亞',   nameEn: 'Novosibirsk',      lat: 55.0084,  lon: 82.9357,   coreKm: 12,  domeKm: 36, peakL: 24 },
  { id: 'norilsk',      name: '諾里爾斯克',   nameEn: 'Norilsk',          lat: 69.3558,  lon: 88.1893,   coreKm: 5,   domeKm: 16, peakL: 10 },
  { id: 'krasnoyarsk',  name: '克拉斯諾亞爾斯克', nameEn: 'Krasnoyarsk',  lat: 56.0153,  lon: 92.8932,   coreKm: 11,  domeKm: 34, peakL: 22 },
  { id: 'irkutsk',      name: '伊爾庫茨克',   nameEn: 'Irkutsk',          lat: 52.2869,  lon: 104.3050,  coreKm: 8,   domeKm: 26, peakL: 16 },
  { id: 'yakutsk',      name: '雅庫茨克',     nameEn: 'Yakutsk',          lat: 62.0355,  lon: 129.6755,  coreKm: 6,   domeKm: 20, peakL: 13 },
  { id: 'khabarovsk',   name: '伯力',         nameEn: 'Khabarovsk',       lat: 48.4827,  lon: 135.0838,  coreKm: 9,   domeKm: 28, peakL: 18 },
  { id: 'vladivostok',  name: '海參崴',       nameEn: 'Vladivostok',      lat: 43.1155,  lon: 131.8855,  coreKm: 9,   domeKm: 28, peakL: 18 },
  // UK, Ireland & Continental Europe
  { id: 'london',       name: '倫敦',         nameEn: 'London',           lat: 51.5074,  lon: -0.1278,   coreKm: 22,  domeKm: 55, peakL: 36 },
  { id: 'berlin',       name: '柏林',         nameEn: 'Berlin',           lat: 52.5200,  lon: 13.4050,   coreKm: 16,  domeKm: 45, peakL: 30 },
  { id: 'hamburg',      name: '漢堡',         nameEn: 'Hamburg',          lat: 53.5511,  lon: 9.9937,    coreKm: 12,  domeKm: 36, peakL: 26 },
  { id: 'amsterdam',    name: '阿姆斯特丹',   nameEn: 'Amsterdam',        lat: 52.3676,  lon: 4.9041,    coreKm: 15,  domeKm: 45, peakL: 32 },
  { id: 'edinburgh',    name: '愛丁堡',       nameEn: 'Edinburgh',        lat: 55.9533,  lon: -3.1883,   coreKm: 8,   domeKm: 26, peakL: 16 },
  { id: 'glasgow',      name: '格拉斯哥',     nameEn: 'Glasgow',          lat: 55.8642,  lon: -4.2518,   coreKm: 10,  domeKm: 30, peakL: 20 },
  { id: 'manchester',   name: '曼徹斯特',     nameEn: 'Manchester',       lat: 53.4808,  lon: -2.2426,   coreKm: 14,  domeKm: 38, peakL: 26 },
  { id: 'aberdeen',     name: '亞伯丁',       nameEn: 'Aberdeen',         lat: 57.1497,  lon: -2.0943,   coreKm: 6,   domeKm: 20, peakL: 12 },
  { id: 'dublin',       name: '都柏林',       nameEn: 'Dublin',           lat: 53.3498,  lon: -6.2603,   coreKm: 12,  domeKm: 34, peakL: 24 },
  { id: 'belfast',      name: '貝爾法斯特',   nameEn: 'Belfast',          lat: 54.5973,  lon: -5.9301,   coreKm: 8,   domeKm: 24, peakL: 16 },
  // North America
  { id: 'anchorage',    name: '安克拉治',     nameEn: 'Anchorage',        lat: 61.2181,  lon: -149.9003, coreKm: 7,   domeKm: 24, peakL: 14 },
  { id: 'fairbanks',    name: '費爾班克斯',   nameEn: 'Fairbanks',        lat: 64.8378,  lon: -147.7164, coreKm: 3.5, domeKm: 12, peakL: 4.5 },
  { id: 'calgary',      name: '卡加利',       nameEn: 'Calgary',          lat: 51.0447,  lon: -114.0719, coreKm: 13,  domeKm: 38, peakL: 26 },
  { id: 'edmonton',     name: '艾德蒙頓',     nameEn: 'Edmonton',         lat: 53.5461,  lon: -113.4938, coreKm: 12,  domeKm: 36, peakL: 24 },
  { id: 'winnipeg',     name: '溫尼伯',       nameEn: 'Winnipeg',         lat: 49.8951,  lon: -97.1384,  coreKm: 11,  domeKm: 34, peakL: 22 },
  { id: 'saskatoon',    name: '薩斯卡通',     nameEn: 'Saskatoon',        lat: 52.1332,  lon: -106.6700, coreKm: 7,   domeKm: 22, peakL: 14 },
  { id: 'vancouver',    name: '溫哥華',       nameEn: 'Vancouver',        lat: 49.2827,  lon: -123.1207, coreKm: 15,  domeKm: 42, peakL: 28 },
  { id: 'seattle',      name: '西雅圖',       nameEn: 'Seattle',          lat: 47.6062,  lon: -122.3321, coreKm: 16,  domeKm: 45, peakL: 30 },
  { id: 'minneapolis',  name: '明尼阿波利斯', nameEn: 'Minneapolis',      lat: 44.9778,  lon: -93.2650,  coreKm: 16,  domeKm: 45, peakL: 28 },
  { id: 'chicago',      name: '芝加哥',       nameEn: 'Chicago',          lat: 41.8781,  lon: -87.6298,  coreKm: 22,  domeKm: 58, peakL: 40 },
  { id: 'detroit',      name: '底特律',       nameEn: 'Detroit',          lat: 42.3314,  lon: -83.0458,  coreKm: 16,  domeKm: 45, peakL: 30 },
  { id: 'toronto',      name: '多倫多',       nameEn: 'Toronto',          lat: 43.6532,  lon: -79.3832,  coreKm: 20,  domeKm: 55, peakL: 36 },
  { id: 'ottawa',       name: '渥太華',       nameEn: 'Ottawa',           lat: 45.4215,  lon: -75.6972,  coreKm: 12,  domeKm: 36, peakL: 24 },
  { id: 'montreal',     name: '蒙特婁',       nameEn: 'Montreal',         lat: 45.5017,  lon: -73.5673,  coreKm: 16,  domeKm: 45, peakL: 30 },
  { id: 'quebec',       name: '魁北克市',     nameEn: 'Quebec City',      lat: 46.8139,  lon: -71.2080,  coreKm: 10,  domeKm: 30, peakL: 20 },
  { id: 'boston',       name: '波士頓',       nameEn: 'Boston',           lat: 42.3601,  lon: -71.0589,  coreKm: 16,  domeKm: 46, peakL: 32 },
  // East Asia (Northern China, Mongolia, Xinjiang, Korea & Hokkaido/Tohoku)
  { id: 'harbin',       name: '哈爾濱',       nameEn: 'Harbin',           lat: 45.7567,  lon: 126.6424,  coreKm: 18,  domeKm: 52, peakL: 42 },
  { id: 'changchun',    name: '長春',         nameEn: 'Changchun',        lat: 43.8868,  lon: 125.3245,  coreKm: 15,  domeKm: 44, peakL: 34 },
  { id: 'shenyang',     name: '瀋陽',         nameEn: 'Shenyang',         lat: 41.8057,  lon: 123.4315,  coreKm: 16,  domeKm: 48, peakL: 36 },
  { id: 'dalian',       name: '大連',         nameEn: 'Dalian',           lat: 38.9140,  lon: 121.6147,  coreKm: 14,  domeKm: 40, peakL: 30 },
  { id: 'beijing',      name: '北京',         nameEn: 'Beijing',          lat: 39.9042,  lon: 116.4074,  coreKm: 24,  domeKm: 65, peakL: 48 },
  { id: 'urumqi',       name: '烏魯木齊',     nameEn: 'Urumqi',           lat: 43.8256,  lon: 87.6168,   coreKm: 13,  domeKm: 38, peakL: 28 },
  { id: 'ulaanbaatar',  name: '烏蘭巴托',     nameEn: 'Ulaanbaatar',      lat: 47.9189,  lon: 106.9176,  coreKm: 10,  domeKm: 30, peakL: 20 },
  { id: 'seoul',        name: '首爾',         nameEn: 'Seoul',            lat: 37.5665,  lon: 126.9780,  coreKm: 24,  domeKm: 64, peakL: 46 },
  { id: 'sapporo',      name: '札幌',         nameEn: 'Sapporo',          lat: 43.0618,  lon: 141.3545,  coreKm: 13,  domeKm: 38, peakL: 28 },
  { id: 'asahikawa',    name: '旭川',         nameEn: 'Asahikawa',        lat: 43.7706,  lon: 142.3650,  coreKm: 6,   domeKm: 20, peakL: 13 },
  { id: 'hakodate',     name: '函館',         nameEn: 'Hakodate',         lat: 41.7687,  lon: 140.7288,  coreKm: 6,   domeKm: 18, peakL: 12 },
  { id: 'aomori',       name: '青森',         nameEn: 'Aomori',           lat: 40.8222,  lon: 140.7474,  coreKm: 6,   domeKm: 18, peakL: 12 },
  // Southern Hemisphere (Australia, New Zealand & South Africa)
  { id: 'melbourne',    name: '墨爾本',       nameEn: 'Melbourne',        lat: -37.8136, lon: 144.9631,  coreKm: 18,  domeKm: 50, peakL: 32 },
  { id: 'hobart',       name: '荷巴特',       nameEn: 'Hobart',           lat: -42.8821, lon: 147.3272,  coreKm: 6,   domeKm: 20, peakL: 12 },
  { id: 'auckland',     name: '奧克蘭',       nameEn: 'Auckland',         lat: -36.8485, lon: 174.7633,  coreKm: 14,  domeKm: 40, peakL: 26 },
  { id: 'wellington',   name: '威靈頓',       nameEn: 'Wellington',       lat: -41.2865, lon: 174.7762,  coreKm: 8,   domeKm: 24, peakL: 16 },
  { id: 'christchurch', name: '基督城',       nameEn: 'Christchurch',     lat: -43.5321, lon: 172.6362,  coreKm: 8,   domeKm: 24, peakL: 14 },
  { id: 'dunedin',      name: '但尼丁',       nameEn: 'Dunedin',          lat: -45.8788, lon: 170.5028,  coreKm: 5,   domeKm: 16, peakL: 8 },
  { id: 'capetown',     name: '開普敦',       nameEn: 'Cape Town',        lat: -33.9249, lon: 18.4241,   coreKm: 14,  domeKm: 40, peakL: 26 }
]);

/**
 * Curated border-safe & winter-verified Asian & Eurasian aurora chase corridors.
 * Prevents generic 60 km spokes from crossing international borders (CN/RU Amur river,
 * Xinjiang/KZ/MN passes) or routing onto frozen straits / closed winter mountain roads.
 */
export const ASIA_CORRIDORS = [
  { match: [45.42, 141.67], pts: [ // Wakkanai (Northernmost Hokkaido — Soya Strait to north)
    { key: 'E', label: '往東 宗谷岬', labelEn: 'East Cape Soya', lat: 45.5228, lon: 141.9367, roadKm: 31, roadNote: '國道 238 號海岸·北向無遮蔽', roadNoteEn: 'Hwy 238 coast · open northern horizon', isOcean: false },
    { key: 'S', label: '往南 豐富佐呂別', labelEn: 'South Sarobetsu', lat: 45.1025, lon: 141.7736, roadKm: 43, roadNote: '國道 40 號·原野暗空留意吹雪', roadNoteEn: 'Hwy 40 · dark plain, watch drifting snow', isOcean: false },
    { key: 'W', label: '往西南 拔海海岸', labelEn: 'SW · Bakkai Coast', lat: 45.3119, lon: 141.6186, roadKm: 17, roadNote: '道道 106 號沿海·強側風注意', roadNoteEn: 'Coastal Rt 106 · strong crosswinds', isOcean: false }
  ]},
  { match: [44.36, 142.46], pts: [ // Nayoro (Northern Hokkaido observatory hub)
    { key: 'N', label: '往北 美深', labelEn: 'North Bifuka', lat: 44.4810, lon: 142.3530, roadKm: 24, roadNote: '國道 40 號主幹道·暗空開闊', roadNoteEn: 'Hwy 40 main road · open dark sky', isOcean: false },
    { key: 'E', label: '往東 紋別', labelEn: 'East Monbetsu', lat: 44.3563, lon: 143.3544, roadKm: 82, roadNote: '國道 239 號越嶺·鄂霍次克晴空區', roadNoteEn: 'Hwy 239 pass · Okhotsk dry zone', isOcean: false },
    { key: 'S', label: '往南 士別', labelEn: 'South Shibetsu', lat: 44.1786, lon: 142.3999, roadKm: 23, roadNote: '國道 40 號主幹道', roadNoteEn: 'Main highway Hwy 40', isOcean: false },
    { key: 'W', label: '往西北 初山別', labelEn: 'NW · Shosanbetsu', lat: 44.5256, lon: 141.7664, roadKm: 74, roadNote: '日本海沿岸暗空區·留意強側風', roadNoteEn: 'Sea of Japan dark coast · crosswinds', isOcean: false }
  ]},
  { match: [43.46, 143.77], pts: [ // Rikubetsu (Eastern Hokkaido dark-sky observatory town)
    { key: 'N', label: '往東北 網走海岸', labelEn: 'NE · Abashiri Coast', lat: 44.0206, lon: 144.2735, roadKm: 79, roadNote: '鄂霍次克海開闊北向視野', roadNoteEn: 'Okhotsk coast · open northern view', isOcean: false },
    { key: 'E', label: '往東 屈斜路湖', labelEn: 'East Lake Kussharo', lat: 43.6272, lon: 144.3315, roadKm: 63, roadNote: '國道 243 號山嶺·暗空留意蝦夷鹿', roadNoteEn: 'Hwy 243 pass · dark lake, watch deer', isOcean: false },
    { key: 'S', label: '往南 足寄十勝', labelEn: 'South Ashoro', lat: 43.2414, lon: 143.5514, roadKm: 32, roadNote: '國道 242 號·十勝背風晴空率高', roadNoteEn: 'Hwy 242 · Tokachi rain-shadow clear sky', isOcean: false },
    { key: 'W', label: '往西北 置戶', labelEn: 'NW · Oketo', lat: 43.6756, lon: 143.5889, roadKm: 33, roadNote: '國道 242 號內陸·極寒防黑冰', roadNoteEn: 'Hwy 242 inland · watch black ice', isOcean: false }
  ]},
  { match: [43.06, 141.35], pts: [ // Sapporo (Western Hokkaido — clears urban glare)
    { key: 'N', label: '往北 石狩厚田', labelEn: 'North Atsuta Coast', lat: 43.3944, lon: 141.4342, roadKm: 43, roadNote: '國道 231 號海濱·北向無光害', roadNoteEn: 'Hwy 231 coast · dark northern sky', isOcean: false },
    { key: 'E', label: '往東北 新篠津', labelEn: 'NE · Shinshinotsu', lat: 43.2267, lon: 141.6486, roadKm: 38, roadNote: '開闊農地·冬季留意吹雪能見度', roadNoteEn: 'Open farmland · watch blowing snow', isOcean: false },
    { key: 'W', label: '往西 余市海岸', labelEn: 'West Yoichi Coast', lat: 43.1950, lon: 140.7790, roadKm: 59, roadNote: '後志自動車道·海灣北向視野', roadNoteEn: 'Shiribeshi Expwy · open north bay', isOcean: false },
    { key: 'S', label: '往南 支笏湖', labelEn: 'South Lake Shikotsu', lat: 42.7717, lon: 141.4047, roadKm: 46, roadNote: '國道 453 號山路結冰·留意蝦夷鹿', roadNoteEn: 'Hwy 453 icy road · watch deer', isOcean: false }
  ]},
  { match: [52.97, 122.53], pts: [ // Mohe (Northernmost China — strictly south of Amur/RU border)
    { key: 'N', label: '往北 北極村', labelEn: 'North Beiji Village', lat: 53.4795, lon: 122.3568, roadKm: 78, roadNote: '漠北公路·暗空區留意 -35°C 極寒', roadNoteEn: 'Mobei Hwy · dark village, -35°C cold', isOcean: false },
    { key: 'E', label: '往東北 北紅村', labelEn: 'NE · Beihong Village', lat: 53.5050, lon: 123.1645, roadKm: 135, roadNote: '原始林區雪路·極暗先加滿油', roadNoteEn: 'Forest snow road · ultra-dark, fuel first', isOcean: false },
    { key: 'S', label: '往南 圖強', labelEn: 'South Tuqiang', lat: 52.9410, lon: 122.7900, roadKm: 28, roadNote: 'G331 主幹道·清雪路況較佳', roadNoteEn: 'Main Hwy G331 · well-plowed', isOcean: false },
    { key: 'W', label: '往西 洛古河村', labelEn: 'West Luoguhe', lat: 53.2683, lon: 121.5647, roadKm: 95, roadNote: '黑龍江源頭暗空·邊境檢查帶證件', roadNoteEn: 'Border dark-sky village · carry ID', isOcean: false }
  ]},
  { match: [48.57, 87.44], pts: [ // Altay / Hemu (Northern Xinjiang — strictly inside CN border)
    { key: 'N', label: '往西北 喀納斯湖口', labelEn: 'NW · Kanas Gate', lat: 48.7170, lon: 87.0190, roadKm: 58, roadNote: '山區盤山雪路·須四驅雪胎', roadNoteEn: 'Mountain snow pass · 4WD snow tires', isOcean: false },
    { key: 'S', label: '往南 布爾津', labelEn: 'South Burqin', lat: 47.7040, lon: 86.8620, roadKm: 112, roadNote: 'S232 幹道·河谷晴空率高', roadNoteEn: 'S232 highway · drier river valley', isOcean: false },
    { key: 'E', label: '往東南 阿勒泰郊區', labelEn: 'SE · Altay Outskirts', lat: 47.8450, lon: 88.1410, roadKm: 96, roadNote: '山路冬季可能封閉·行前查路況', roadNoteEn: 'Winter pass closures · check roads first', isOcean: false }
  ]},
  { match: [45.76, 126.64], pts: [ // Harbin (Northeast China — clears urban glare dome)
    { key: 'N', label: '往北 呼蘭北岸', labelEn: 'North Hulan Shore', lat: 46.0850, lon: 126.6100, roadKm: 42, roadNote: '避開市區光害·北方視野開闊', roadNoteEn: 'Clears city glow · open northern sky', isOcean: false },
    { key: 'E', label: '往東 賓縣二龍山', labelEn: 'East Erlongshan', lat: 45.7240, lon: 127.3920, roadKm: 68, roadNote: '哈同高速主幹道·低光害湖區', roadNoteEn: 'Hatong Expwy · low-glare lakeside', isOcean: false },
    { key: 'W', label: '往西北 肇東郊區', labelEn: 'NW · Zhaodong', lat: 46.0680, lon: 125.9860, roadKm: 65, roadNote: '綏滿高速·平原地平線無遮蔽', roadNoteEn: 'Suiman Expwy · flat open horizon', isOcean: false },
    { key: 'S', label: '往東南 金龍山', labelEn: 'SE · Jinlongshan', lat: 45.4750, lon: 127.2720, roadKm: 58, roadNote: '低光害山麓·留意夜間路面結冰', roadNoteEn: 'Low-glare hills · watch night ice', isOcean: false }
  ]},
  { match: [68.96, 33.08], pts: [ // Murmansk (Arctic Russia — Kola Peninsula)
    { key: 'E', label: '往東北 捷里別爾卡', labelEn: 'NE · Teriberka', lat: 69.1645, lon: 35.1430, roadKm: 128, roadNote: '極地苔原路·暴風雪極易封路', roadNoteEn: 'Arctic tundra road · blizzard closures', isOcean: false },
    { key: 'N', label: '往西北 烏拉古巴', labelEn: 'NW · Ura-Guba', lat: 69.2950, lon: 32.8350, roadKm: 45, roadNote: '巴倫支峽灣暗空·避開市區光害', roadNoteEn: 'Dark fjord · clears city light dome', isOcean: false },
    { key: 'S', label: '往南 洛沃澤羅', labelEn: 'South Lovozero', lat: 68.0060, lon: 35.0160, roadKm: 165, roadNote: 'R21 內陸主幹道·背風晴空率高', roadNoteEn: 'R21 inland road · higher clear-sky odds', isOcean: false },
    { key: 'W', label: '往西 托洛馬河谷', labelEn: 'West Tuloma', lat: 68.7820, lon: 32.2200, roadKm: 44, roadNote: '西向主幹道·低光害開闊林區', roadNoteEn: 'West highway · low-glare open forest', isOcean: false }
  ]},
  { match: [62.03, 129.73], pts: [ // Yakutsk (Siberia — Lena Valley)
    { key: 'N', label: '往北 納姆齊', labelEn: 'North Namtsy', lat: 62.7180, lon: 129.6650, roadKm: 84, roadNote: '納姆公路·勒拿河谷開闊暗空', roadNoteEn: 'Namtsy Rd · wide dark Lena valley', isOcean: false },
    { key: 'S', label: '往南 波克羅夫斯克', labelEn: 'South Pokrovsk', lat: 61.4830, lon: 129.1460, roadKm: 78, roadNote: '勒拿河西岸幹道·極寒防結冰', roadNoteEn: 'West Lena road · extreme cold warning', isOcean: false },
    { key: 'W', label: '往西 維柳伊公路', labelEn: 'West Vilyuy Hwy', lat: 62.1050, lon: 128.5900, roadKm: 64, roadNote: 'A331 主幹道·遠離市區冰霧', roadNoteEn: 'A331 highway · clears urban ice fog', isOcean: false }
  ]},
  { match: [44.02, 144.27], pts: [ // Abashiri (Okhotsk Hokkaido — open sea to north/NE, all spokes strictly on land)
    { key: 'N', label: '往西北 佐呂間湖', labelEn: 'NW · Lake Saroma', lat: 44.1225, lon: 144.0736, roadKm: 28, roadNote: '國道 238 號湖畔·極低光害北向開闊', roadNoteEn: 'Hwy 238 lagoon · dark northern horizon', isOcean: false },
    { key: 'W', label: '往西 能取岬', labelEn: 'West Cape Notoro', lat: 44.1114, lon: 144.2442, roadKm: 13, roadNote: '海角暗空·鄂霍次克海北向視野', roadNoteEn: 'Cape dark sky · open Okhotsk north view', isOcean: false },
    { key: 'E', label: '往東 斜里海岸', labelEn: 'East Shari Coast', lat: 43.9122, lon: 144.6615, roadKm: 38, roadNote: '國道 244 號海濱·低光害開闊視野', roadNoteEn: 'Hwy 244 coast · low-glare open horizon', isOcean: false },
    { key: 'S', label: '往西南 美幌峠', labelEn: 'SW · Bihoro Pass', lat: 43.6531, lon: 144.2469, roadKm: 52, roadNote: '國道 243 號山嶺·留意結冰與強風', roadNoteEn: 'Hwy 243 pass · watch ice and gusts', isOcean: false }
  ]},
  { match: [49.21, 119.77], pts: [ // Hulunbuir / Hailar (Inner Mongolia — strictly inside CN border)
    { key: 'N', label: '往北 額爾古納濕地', labelEn: 'North Erguna', lat: 50.2422, lon: 120.1780, roadKm: 122, roadNote: 'G332 草原幹道·極寒防吹雪', roadNoteEn: 'G332 steppe road · watch blowing snow', isOcean: false },
    { key: 'E', label: '往東 牙克石', labelEn: 'East Yakeshi', lat: 49.2860, lon: 120.7280, roadKm: 78, roadNote: 'G10 綏滿高速主幹道·清雪較佳', roadNoteEn: 'G10 Suiman Expwy · main plowed highway', isOcean: false },
    { key: 'W', label: '往西 陳巴爾虎草原', labelEn: 'West Chen Barag', lat: 49.3270, lon: 119.4290, roadKm: 34, roadNote: '避開市區光害·草原視野無遮蔽', roadNoteEn: 'Clears city glow · open steppe horizon', isOcean: false },
    { key: 'S', label: '往南 鄂溫克紅花爾基', labelEn: 'South Honghuaerji', lat: 48.2730, lon: 119.9920, roadKm: 108, roadNote: 'S202 林區幹道·極寒夜間少補給', roadNoteEn: 'S202 forest road · extreme cold, low services', isOcean: false }
  ]}
];

// ====== Verified Winter-Open Paved Dark-Sky Chase Corridors (Global Hubs) ======
// All Nordic points verified winter-plowed, land-safe, and west of Norwegian/Russian border (lon <= 30.85)
export const NORDIC_CORRIDORS = [
  { match: [69.97, 23.27], pts: [
    { key: 'N', label: '往東北 Skaidi', lat: 70.4325, lon: 24.5020, roadKm: 85, roadNote: '高海拔山口易封路', roadNoteEn: 'Mountain pass closures', isOcean: false },
    { key: 'E', label: '往東 Lakselv', lat: 70.0513, lon: 24.9718, roadKm: 165, roadNote: '繞山口遠程', roadNoteEn: 'Long via pass', isOcean: false },
    { key: 'S', label: '往南 Kautokeino', lat: 69.0125, lon: 23.0412, roadKm: 130, roadNote: '極寒高原·訊號弱', roadNoteEn: 'Cold plateau · low cell', isOcean: false },
    { key: 'W', label: '往西 Burfjord', lat: 69.9360, lon: 22.0528, roadKm: 95, roadNote: 'Kvænangsfjellet 山口風雪', roadNoteEn: 'Wind/snow mountain pass', isOcean: false }
  ]},
  { match: [69.65, 18.96], pts: [
    { key: 'N', label: '往西北 Grøtfjord', lat: 69.7760, lon: 18.5450, roadKm: 42, roadNote: '島內窄路結冰注意', roadNoteEn: 'Narrow icy coastal road', isOcean: false },
    { key: 'E', label: '往東南 Skibotn', lat: 69.3910, lon: 20.2680, roadKm: 118, roadNote: '背風晴空區', roadNoteEn: 'Rain-shadow dry zone', isOcean: false },
    { key: 'S', label: '往南 Balsfjord', lat: 69.2400, lon: 19.2250, roadKm: 70, isOcean: false },
    { key: 'W', label: '往西 Sommarøy', lat: 69.6340, lon: 18.0090, roadKm: 58, roadNote: '島內窄路結冰注意', roadNoteEn: 'Narrow icy coastal road', isOcean: false }
  ]},
  { match: [68.23, 14.57], pts: [
    { key: 'N', label: '往北 Gimsøy', lat: 68.3340, lon: 14.1220, roadKm: 35, roadNote: '跨海橋強風·除雪海灘停車', roadNoteEn: 'Windy bridge · plowed beach lot', isOcean: false },
    { key: 'E', label: '往東 Lødingen', lat: 68.4140, lon: 15.9940, roadKm: 102, roadNote: '跨海橋梁強風', roadNoteEn: 'Exposed sea bridges', isOcean: false },
    { key: 'S', label: '往南 Henningsvær', lat: 68.1539, lon: 14.2014, roadKm: 24, roadNote: '單線窄橋·冬季車位少', roadNoteEn: 'Narrow bridge · limited parking', isOcean: false },
    { key: 'W', label: '往西 Ramberg', lat: 68.0900, lon: 13.2490, roadKm: 98, roadNote: '沿海窄路強風', roadNoteEn: 'Narrow coastal road · crosswinds', isOcean: false }
  ]},
  { match: [69.35, 17.48], pts: [
    { key: 'N', label: '往北 Ersfjord', lat: 69.4860, lon: 17.3920, roadKm: 28, roadNote: '單線隧道·海邊窄路', roadNoteEn: 'Single-lane tunnels · icy curves', isOcean: false },
    { key: 'E', label: '往東 Finnsnes', lat: 69.2300, lon: 17.9810, roadKm: 45, isOcean: false },
    { key: 'S', label: '往南 Bardufoss', lat: 69.0640, lon: 18.5140, roadKm: 86, isOcean: false },
    { key: 'W', label: '往西 Hamn i Senja', lat: 69.4170, lon: 17.1590, roadKm: 24, roadNote: '沿海窄路結冰注意', roadNoteEn: 'Icy coastal curves', isOcean: false }
  ]},
  { match: [68.44, 17.43], pts: [
    { key: 'N', label: '往北 Gratangen', lat: 68.6930, lon: 17.5320, roadKm: 55, isOcean: false },
    { key: 'E', label: '往東 Abisko', lat: 68.3495, lon: 18.8312, roadKm: 75, roadNote: '跨挪瑞邊境·山口易封', roadNoteEn: 'Crosses NO/SE border · pass closures', isOcean: false },
    { key: 'S', label: '往南 Ballangen', lat: 68.3430, lon: 16.8320, roadKm: 42, isOcean: false },
    { key: 'W', label: '往西 Evenes', lat: 68.4910, lon: 16.6780, roadKm: 58, isOcean: false }
  ]},
  { match: [68.35, 18.83], pts: [
    { key: 'E', label: '往東 Torneträsk', lat: 68.2150, lon: 19.7200, roadKm: 45, isOcean: false },
    { key: 'S', label: '往東南 Kiruna', lat: 67.8558, lon: 20.2253, roadKm: 95, roadNote: '主要幹道', roadNoteEn: 'Main highway', isOcean: false },
    { key: 'W', label: '往西 Narvik', lat: 68.4385, lon: 17.4273, roadKm: 75, roadNote: '跨瑞挪邊境·山口易封', roadNoteEn: 'Crosses SE/NO border · pass closures', isOcean: false }
  ]},
  { match: [69.73, 30.05], pts: [
    { key: 'N', label: '往北 Vadsø', lat: 70.0740, lon: 29.7490, roadKm: 170, roadNote: '繞峽灣約 2.5h', roadNoteEn: '~2.5h around fjord', isOcean: false },
    { key: 'E', label: '往東 Jarfjord', lat: 69.7100, lon: 30.4200, roadKm: 28, roadNote: '鄰近俄國邊境·勿越線', roadNoteEn: 'Near Russian border · obey signs', isOcean: false },
    { key: 'S', label: '往南 Svanvik', lat: 69.4538, lon: 30.0496, roadKm: 42, roadNote: '鄰近邊境·極寒防麋鹿', roadNoteEn: 'Border zone · extreme cold', isOcean: false },
    { key: 'W', label: '往西 Neiden', lat: 69.7010, lon: 29.3830, roadKm: 45, isOcean: false }
  ]},
  { match: [66.50, 25.73], pts: [
    { key: 'N', label: '往北 Luosto', lat: 67.1410, lon: 26.9040, roadKm: 112, roadNote: '林區留意馴鹿', roadNoteEn: 'Watch reindeer on road', isOcean: false },
    { key: 'E', label: '往東 Kemijärvi', lat: 66.7130, lon: 27.4310, roadKm: 86, roadNote: '留意馴鹿', roadNoteEn: 'Watch reindeer', isOcean: false },
    { key: 'S', label: '往南 Ranua', lat: 65.9280, lon: 26.5180, roadKm: 81, isOcean: false },
    { key: 'W', label: '往西 Pello', lat: 66.7750, lon: 23.9630, roadKm: 100, isOcean: false }
  ]},
  { match: [68.91, 27.03], pts: [
    { key: 'N', label: '往北 Kaamanen', lat: 69.1394, lon: 27.2097, roadKm: 28, isOcean: false },
    { key: 'E', label: '往東 Ivalo', lat: 68.6592, lon: 27.5389, roadKm: 40, isOcean: false },
    { key: 'S', label: '往南 Saariselkä', lat: 68.4193, lon: 27.4106, roadKm: 72, isOcean: false },
    { key: 'W', label: '往西北 Karigasniemi', lat: 69.3992, lon: 25.8472, roadKm: 102, roadNote: '偏遠幹道·訊號弱', roadNoteEn: 'Remote road · low cell', isOcean: false }
  ]},
  { match: [67.86, 20.23], pts: [
    { key: 'N', label: '往西北 Abisko', lat: 68.3495, lon: 18.8312, roadKm: 95, roadNote: '山口注意風雪', roadNoteEn: 'Mountain pass wind/snow', isOcean: false },
    { key: 'E', label: '往東 Vittangi', lat: 67.6808, lon: 21.6486, roadKm: 73, isOcean: false },
    { key: 'S', label: '往南 Svappavaara', lat: 67.6480, lon: 21.0500, roadKm: 46, isOcean: false },
    { key: 'W', label: '往西 Nikkaluokta', lat: 67.8505, lon: 19.0144, roadKm: 66, roadNote: '極寒山谷·無補給', roadNoteEn: 'Cold valley · no services', isOcean: false }
  ]}
];

// Global aurora hotspot winter-open paved corridors (no winter-closed F-roads, no seasonal ice roads, no locked gates)
export const GLOBAL_CORRIDORS = [
  { match: [64.15, -21.94], pts: [
    { key: 'N', label: '往北 Borgarnes', lat: 64.5383, lon: -21.9206, roadKm: 75, roadNote: '沿海強側風路段', roadNoteEn: 'Strong coastal crosswinds', isOcean: false },
    { key: 'E', label: '往東 Þingvellir', lat: 64.2559, lon: -21.1295, roadKm: 48, roadNote: '高原路段易起風雪', roadNoteEn: 'Highland wind/snow risk', isOcean: false },
    { key: 'S', label: '往南 Selfoss', lat: 63.9331, lon: -21.0023, roadKm: 58, roadNote: 'Hellisheiði 山口易封', roadNoteEn: 'Hellisheiði pass closures', isOcean: false },
    { key: 'W', label: '往西 Garður', lat: 64.0650, lon: -22.6464, roadKm: 55, isOcean: false }
  ]},
  { match: [65.69, -18.13], closedDirs: ['S'], pts: [
    { key: 'N', label: '往北 Dalvík', lat: 65.9702, lon: -18.5286, roadKm: 43, isOcean: false },
    { key: 'E', label: '往東 Goðafoss', lat: 65.6828, lon: -17.5502, roadKm: 35, roadNote: '收費隧道／山口', roadNoteEn: 'Toll tunnel / pass', isOcean: false },
    { key: 'W', label: '往西 Varmahlíð', lat: 65.5529, lon: -19.4452, roadKm: 94, roadNote: '高海拔山口易封', roadNoteEn: 'High pass closure risk', isOcean: false }
  ]},
  { match: [64.84, -147.72], pts: [
    { key: 'N', label: '往北 Cleary Summit', lat: 65.0736, lon: -147.4197, roadKm: 34, isOcean: false },
    { key: 'E', label: '往東 Chena Springs', lat: 65.0528, lon: -146.0558, roadKm: 96, roadNote: '無訊號·留意麋鹿', roadNoteEn: 'No cell · watch moose', isOcean: false },
    { key: 'S', label: '往南 Salcha', lat: 64.5270, lon: -146.9790, roadKm: 55, isOcean: false },
    { key: 'W', label: '往西 Murphy Dome', lat: 64.9522, lon: -148.3536, roadKm: 34, roadNote: '陡坡結冰·建議四驅', roadNoteEn: 'Steep icy climb · AWD advised', isOcean: false }
  ]},
  { match: [62.45, -114.37], pts: [
    { key: 'N', label: '往東北 Prelude Lake', lat: 62.5564, lon: -113.9169, roadKm: 30, isOcean: false },
    { key: 'E', label: '往東 Tibbitt Lake', lat: 62.5365, lon: -113.3620, roadKm: 68, roadNote: '公路終點·無訊號·礦區大車', roadNoteEn: 'Road end · no cell · mine trucks', isOcean: false },
    { key: 'W', label: '往西 Behchokǫ̀', lat: 62.8025, lon: -116.0461, roadKm: 105, roadNote: '遠程偏遠·無訊號', roadNoteEn: 'Remote road · no cell', isOcean: false }
  ]},
  { match: [60.72, -135.06], pts: [
    { key: 'N', label: '往北 Lake Laberge', lat: 60.9540, lon: -135.1880, roadKm: 36, roadNote: '主幹道停靠·出城無訊號', roadNoteEn: 'Hwy pullout · no cell', isOcean: false },
    { key: 'E', label: '往東 Marsh Lake', lat: 60.5450, lon: -134.3150, roadKm: 48, roadNote: '阿拉斯加公路·訊號弱', roadNoteEn: 'Alaska Hwy · low cell', isOcean: false },
    { key: 'S', label: '往南 Carcross', lat: 60.1686, lon: -134.7064, roadKm: 72, roadNote: '勿越邊境關口', roadNoteEn: 'Stop before border', isOcean: false },
    { key: 'W', label: '往西 Takhini', lat: 60.8750, lon: -135.3600, roadKm: 28, isOcean: false }
  ]},
  { match: [-45.03, 168.66], pts: [
    { key: 'N', label: '往北 Wanaka', lat: -44.7032, lon: 169.1321, roadKm: 68, roadNote: '高山路段·冬季需雪鏈', roadNoteEn: 'Alpine pass · winter chains', isOcean: false },
    { key: 'E', label: '往東 Cromwell', lat: -45.0384, lon: 169.2007, roadKm: 60, roadNote: '峽谷彎道·留意黑冰', roadNoteEn: 'Gorge curves · watch black ice', isOcean: false },
    { key: 'S', label: '往南 Kingston', lat: -45.3327, lon: 168.7167, roadKm: 47, roadNote: '湖岸窄路·留意黑冰', roadNoteEn: 'Lakeside curves · black ice', isOcean: false },
    { key: 'W', label: '往西 Glenorchy', lat: -44.8505, lon: 168.3879, roadKm: 46, roadNote: '湖岸窄彎·訊號弱', roadNoteEn: 'Winding lakeside · low cell', isOcean: false }
  ]},
  { match: [-44.00, 170.48], pts: [
    { key: 'E', label: '往東 Fairlie', lat: -44.1003, lon: 170.8294, roadKm: 42, roadNote: '山口路段·冬季需雪鏈', roadNoteEn: 'Mountain pass · winter chains', isOcean: false },
    { key: 'S', label: '往南 Twizel', lat: -44.2564, lon: 170.0972, roadKm: 58, roadNote: '主要幹道', roadNoteEn: 'Main highway', isOcean: false },
    { key: 'W', label: '往西南 Lake Pukaki', lat: -44.1806, lon: 170.1194, roadKm: 45, roadNote: '暗空保護區', roadNoteEn: 'Dark Sky Reserve', isOcean: false }
  ]},
  { match: [-42.88, 147.33], pts: [
    { key: 'N', label: '往北 Kempton', lat: -42.5333, lon: 147.2000, roadKm: 52, isOcean: false },
    { key: 'E', label: '往東 Sorell', lat: -42.7858, lon: 147.5594, roadKm: 26, isOcean: false },
    { key: 'S', label: '往南 South Arm', lat: -43.0258, lon: 147.4169, roadKm: 40, isOcean: false },
    { key: 'W', label: '往西 New Norfolk', lat: -42.7828, lon: 147.0600, roadKm: 35, isOcean: false }
  ]}
];

// Additional verified high-demand winter-maintained aurora self-drive hubs (zero Svalbard/off-road pins)
export const EXTENDED_CORRIDORS = [
  { match: [67.28, 14.40], pts: [ // Bodø (Norway)
    { key: 'N', label: '往北 Mjelle', lat: 67.4160, lon: 14.6330, roadKm: 24, roadNote: '沿海柏油路·熱門觀星海灘', roadNoteEn: 'Paved coastal road · dark sky beach', isOcean: false },
    { key: 'E', label: '往東 Fauske', lat: 67.2588, lon: 15.3917, roadKm: 62, roadNote: 'Rv80/E6 主要幹道', roadNoteEn: 'Main highway Rv80/E6', isOcean: false },
    { key: 'S', label: '往東南 Rognan', lat: 67.0953, lon: 15.3878, roadKm: 88, roadNote: '內陸雨影晴空區·E6 幹道', roadNoteEn: 'Inland rain shadow · E6 highway', isOcean: false }
  ]},
  { match: [67.80, 24.81], pts: [ // Levi / Kittilä (Finland)
    { key: 'N', label: '往東北 Pokka', lat: 68.1650, lon: 25.7850, roadKm: 66, roadNote: '極寒無光害·留意馴鹿', roadNoteEn: 'Dark sky · extreme cold', isOcean: false },
    { key: 'S', label: '往南 Kittilä', lat: 67.6547, lon: 24.9078, roadKm: 19, roadNote: '主要幹道', roadNoteEn: 'Main highway', isOcean: false },
    { key: 'W', label: '往西 Muonio', lat: 67.9597, lon: 23.6778, roadKm: 60, roadNote: '林區留意馴鹿', roadNoteEn: 'Watch reindeer on road', isOcean: false },
    { key: 'E', label: '往西南 Äkäslompolo', lat: 67.6061, lon: 24.1614, roadKm: 52, roadNote: 'Ylläs 暗空區', roadNoteEn: 'Ylläs dark sky area', isOcean: false }
  ]},
  { match: [68.42, 27.41], pts: [ // Saariselkä (Finland)
    { key: 'N', label: '往北 Ivalo', lat: 68.6592, lon: 27.5389, roadKm: 31, roadNote: 'E75 主要幹道', roadNoteEn: 'Main highway E75', isOcean: false },
    { key: 'S', label: '往南 Vuotso', lat: 68.0861, lon: 27.1856, roadKm: 43, roadNote: 'E75 暗空區·留意馴鹿', roadNoteEn: 'E75 dark sky · watch reindeer', isOcean: false }
  ]},
  { match: [63.42, -19.01], pts: [ // Vík (South Iceland)
    { key: 'E', label: '往東 Klaustur', lat: 63.7908, lon: -18.0628, roadKm: 71, roadNote: '1 號環島公路·空曠強側風', roadNoteEn: 'Ring Road 1 · strong crosswinds', isOcean: false },
    { key: 'W', label: '往西 Skógar', lat: 63.5269, lon: -19.5117, roadKm: 34, roadNote: '1 號環島公路', roadNoteEn: 'Main highway Ring Road 1', isOcean: false }
  ]},
  { match: [61.22, -149.90], pts: [ // Anchorage (Alaska)
    { key: 'N', label: '往東北 Palmer', lat: 61.5997, lon: -149.1128, roadKm: 68, roadNote: 'Glenn Hwy 幹道·留意麋鹿', roadNoteEn: 'Glenn Hwy · watch moose', isOcean: false },
    { key: 'E', label: '往東北 Eagle River', lat: 61.3214, lon: -149.5678, roadKm: 23, roadNote: '主要幹道', roadNoteEn: 'Main highway', isOcean: false },
    { key: 'S', label: '往東南 Girdwood', lat: 60.9425, lon: -149.1664, roadKm: 62, roadNote: 'Seward Hwy 沿海強風', roadNoteEn: 'Seward Hwy · coastal wind', isOcean: false }
  ]},
  { match: [51.18, -115.57], closedDirs: ['S'], pts: [ // Banff (Canadian Rockies — Hwy 40 Highwood Pass closed Dec-Jun)
    { key: 'N', label: '往北 Minnewanka', lat: 51.2485, lon: -115.4979, roadKm: 13, roadNote: '冬季除雪環路·暗空湖岸', roadNoteEn: 'Plowed dark-sky lakeside loop', isOcean: false },
    { key: 'E', label: '往東 Canmore', lat: 51.0890, lon: -115.3580, roadKm: 24, roadNote: '1 號國道主幹道', roadNoteEn: 'Trans-Canada Hwy 1', isOcean: false },
    { key: 'W', label: '往西北 Lake Louise', lat: 51.4254, lon: -116.1773, roadKm: 57, roadNote: '1 號國道·需冬季雪胎', roadNoteEn: 'Hwy 1 · winter tires required', isOcean: false }
  ]},
  { match: [-45.87, 170.50], pts: [ // Dunedin (NZ South Island)
    { key: 'N', label: '往北 Palmerston', lat: -45.4839, lon: 170.7158, roadKm: 55, roadNote: 'SH1 主要幹道', roadNoteEn: 'Main highway SH1', isOcean: false },
    { key: 'S', label: '往西南 Balclutha', lat: -46.2414, lon: 169.7347, roadKm: 79, roadNote: 'SH1 幹道·南向視野開闊', roadNoteEn: 'SH1 · open southern horizon', isOcean: false },
    { key: 'W', label: '往西北 Middlemarch', lat: -45.5067, lon: 170.1197, roadKm: 79, roadNote: '內陸晴空暗區·留意黑冰', roadNoteEn: 'Inland dark sky · watch black ice', isOcean: false }
  ]},
  { match: [59.91, 10.75], pts: [ // Oslo (Norway — balanced N/NE/NW northern lookouts + S reference)
    { key: 'N', label: '往北 Maridalen', lat: 60.0050, lon: 10.7680, roadKm: 12, roadNote: '市區北緣湖畔·北方視野開闊', roadNoteEn: 'North edge lakeside · open northern sky', isOcean: false },
    { key: 'E', label: '往東北 Ask', lat: 60.0640, lon: 11.0360, roadKm: 32, roadNote: '鄉間低光害·北方視野開闊', roadNoteEn: 'Rural low glare · open northern sky', isOcean: false },
    { key: 'W', label: '往西北 Sundvollen', lat: 60.0620, lon: 10.3100, roadKm: 42, roadNote: 'E16 主幹道·高地開闊區', roadNoteEn: 'E16 main road · elevated open sky', isOcean: false },
    { key: 'S', label: '往南 Ski', lat: 59.7195, lon: 10.8358, roadKm: 24, roadNote: 'E6/Rv152 南側·北望奧斯陸市區', roadNoteEn: 'South of Oslo · north view faces city glow', isOcean: false }
  ]},
  { match: [57.48, -4.22], pts: [ // Inverness (Scottish Highlands)
    { key: 'N', label: '往北 Dornoch', labelEn: 'North Dornoch', lat: 57.8810, lon: -4.0290, roadKm: 71, roadNote: 'A9 幹道·開闊北向暗空海灣', roadNoteEn: 'A9 highway · open northern firth', isOcean: false },
    { key: 'E', label: '往東 Nairn', labelEn: 'East Nairn', lat: 57.5860, lon: -3.8690, roadKm: 26, roadNote: 'A96 沿海·莫雷灣雨影晴空率高', roadNoteEn: 'A96 coast · Moray Firth dry rain shadow', isOcean: false },
    { key: 'S', label: '往南 Aviemore', labelEn: 'South Aviemore', lat: 57.1940, lon: -3.8290, roadKm: 50, roadNote: 'A9 幹道·凱恩戈姆暗空公園', roadNoteEn: 'A9 highway · Cairngorms dark sky', isOcean: false },
    { key: 'W', label: '往西北 Ullapool', labelEn: 'NW · Ullapool', lat: 57.8950, lon: -5.1610, roadKm: 92, roadNote: 'A835 高地山路·留意結冰與強風', roadNoteEn: 'A835 highland road · watch ice and gusts', isOcean: false }
  ]},
  { match: [55.95, -3.19], pts: [ // Edinburgh (Scotland)
    { key: 'E', label: '往東 Gullane', labelEn: 'East Gullane', lat: 56.0360, lon: -2.8320, roadKm: 31, roadNote: '東洛錫安海岸·避開市區光害', roadNoteEn: 'East Lothian coast · clears city glare', isOcean: false },
    { key: 'S', label: '往東南 Lammermuir', labelEn: 'SE · Lammermuir', lat: 55.8400, lon: -2.6700, roadKm: 42, roadNote: '暗空丘陵·夜間霧氣與結冰注意', roadNoteEn: 'Dark sky hills · watch mist and ice', isOcean: false },
    { key: 'W', label: '往南 Pentlands', labelEn: 'South Pentlands', lat: 55.8430, lon: -3.2260, roadKm: 16, roadNote: 'A702 幹道·近郊快速觀星點', roadNoteEn: 'A702 road · quick dark sky lookout', isOcean: false },
    { key: 'N', label: '往北 Fife Coast', labelEn: 'North Fife Coast', lat: 56.0710, lon: -3.1740, roadKm: 39, roadNote: '過福斯橋向北·北向視野開闊', roadNoteEn: 'North of Forth bridges · open north sky', isOcean: false }
  ]},
  { match: [48.48, -92.83], pts: [ // Voyageurs National Park (Northern Minnesota — strictly inside US border)
    { key: 'W', label: '往西 Rainy Lake', labelEn: 'West Rainy Lake', lat: 48.6000, lon: -93.4000, roadKm: 48, roadNote: 'Hwy 11 主幹道·暗空湖岸視野佳', roadNoteEn: 'Hwy 11 main road · dark lake horizon', isOcean: false },
    { key: 'S', label: '往南 Orr', labelEn: 'South Orr', lat: 48.0550, lon: -92.8300, roadKm: 55, roadNote: 'US-53 幹道·留意冬季積雪結冰', roadNoteEn: 'US-53 highway · watch winter snowpack', isOcean: false },
    { key: 'E', label: '往西 Kabetogama', labelEn: 'West Kabetogama', lat: 48.4450, lon: -93.0250, roadKm: 24, roadNote: '國家公園暗空區·北方無遮蔽', roadNoteEn: 'Dark Sky Park shore · open north view', isOcean: false }
  ]},
  { match: [44.39, -68.20], pts: [ // Acadia / Bar Harbor (Maine)
    { key: 'E', label: '往東 Schoodic', labelEn: 'East Schoodic', lat: 44.3330, lon: -68.0610, roadKm: 72, roadNote: '阿卡迪亞極暗海岸·冬季無封路', roadNoteEn: 'Dark Acadia peninsula · open in winter', isOcean: false },
    { key: 'N', label: '往西北 Ellsworth', labelEn: 'NW · Ellsworth', lat: 44.5430, lon: -68.4200, roadKm: 33, roadNote: 'ME-3 主幹道·內陸避海霧', roadNoteEn: 'ME-3 highway · inland away from sea fog', isOcean: false },
    { key: 'W', label: '往西 Blue Hill', labelEn: 'West Blue Hill', lat: 44.4130, lon: -68.5870, roadKm: 52, roadNote: '低光害海岸丘陵·留意黑冰', roadNoteEn: 'Low-glare coastal hills · watch ice', isOcean: false }
  ]},
  { match: [-54.80, -68.30], pts: [ // Ushuaia (Tierra del Fuego, Patagonia — strictly inside AR border)
    { key: 'E', label: '往東 Playa Larga', labelEn: 'East Playa Larga', lat: -54.8190, lon: -68.2210, roadKm: 8, roadNote: '比格爾海峽南向視野開闊·近郊暗空', roadNoteEn: 'Open southern Beagle Channel view', isOcean: false },
    { key: 'N', label: '往東北 Garibaldi', labelEn: 'NE · Garibaldi', lat: -54.6880, lon: -67.8350, roadKm: 54, roadNote: 'RN3 山口·冬季結冰必備雪鏈', roadNoteEn: 'RN3 pass · winter snow chains required', isOcean: false },
    { key: 'W', label: '往西 Lapataia', labelEn: 'West Lapataia', lat: -54.8550, lon: -68.5670, roadKm: 20, roadNote: 'RN3 國家公園入口·極低光害', roadNoteEn: 'RN3 park entrance · very low skyglow', isOcean: false },
    { key: 'S', label: '往東北 Tolhuin', labelEn: 'NE · Tolhuin', lat: -54.5110, lon: -67.1960, roadKm: 105, roadNote: '法尼亞諾湖背風區·較少山谷雲', roadNoteEn: 'Lago Fagnano lee side · fewer valley clouds', isOcean: false }
  ]},
  { match: [-38.35, 144.32], pts: [ // Great Ocean Road / Torquay (Victoria, Australia — south horizon open to Bass Strait)
    { key: 'W', label: '往西南 Aireys', labelEn: 'SW · Aireys', lat: -38.4630, lon: 144.1030, roadKm: 28, roadNote: '大洋路暗空海岸·南方海面無遮蔽', roadNoteEn: 'Great Ocean Rd · open southern sea view', isOcean: false },
    { key: 'S', label: '往西南 Cape Otway', labelEn: 'SW · Cape Otway', lat: -38.8560, lon: 143.5120, roadKm: 110, roadNote: '維多利亞極暗角·夜間留意袋鼠', roadNoteEn: 'Ultra-dark cape · watch wildlife at night', isOcean: false },
    { key: 'E', label: '往東 Cape Schanck', labelEn: 'East Cape Schanck', lat: -38.4920, lon: 144.8880, roadKm: 85, roadNote: '莫寧頓半島暗空南岸', roadNoteEn: 'Mornington Peninsula dark south coast', isOcean: false },
    { key: 'N', label: '往北 You Yangs', labelEn: 'North You Yangs', lat: -37.9480, lon: 144.4150, roadKm: 52, roadNote: '內陸開闊地·避開沿海低雲', roadNoteEn: 'Inland clearing · avoids coastal stratus', isOcean: false }
  ]}
];

export const KNOWN_CITIES = [
  { zh: '挪威 · Alta', en: 'Norway · Alta', lat: 69.9689, lon: 23.2716, tz: 'Europe/Oslo' },
  { zh: '挪威 · Tromsø', en: 'Norway · Tromsø', lat: 69.6492, lon: 18.9553, tz: 'Europe/Oslo' },
  { zh: '挪威 · Lofoten', en: 'Norway · Lofoten', lat: 68.2342, lon: 14.5683, tz: 'Europe/Oslo' },
  { zh: '挪威 · Senja', en: 'Norway · Senja', lat: 69.3470, lon: 17.4820, tz: 'Europe/Oslo' },
  { zh: '挪威 · Narvik', en: 'Norway · Narvik', lat: 68.4385, lon: 17.4273, tz: 'Europe/Oslo' },
  { zh: '瑞典 · Abisko', en: 'Sweden · Abisko', lat: 68.3495, lon: 18.8312, tz: 'Europe/Stockholm' },
  { zh: '瑞典 · Kiruna', en: 'Sweden · Kiruna', lat: 67.8558, lon: 20.2253, tz: 'Europe/Stockholm' },
  { zh: '挪威 · Kirkenes', en: 'Norway · Kirkenes', lat: 69.7271, lon: 30.0458, tz: 'Europe/Oslo' },
  { zh: '芬蘭 · Rovaniemi', en: 'Finland · Rovaniemi', lat: 66.5039, lon: 25.7294, tz: 'Europe/Helsinki' },
  { zh: '芬蘭 · Inari', en: 'Finland · Inari', lat: 68.9060, lon: 27.0275, tz: 'Europe/Helsinki' },
  { zh: '冰島 · Reykjavik', en: 'Iceland · Reykjavik', lat: 64.1466, lon: -21.9426, tz: 'Atlantic/Reykjavik' },
  { zh: '冰島 · Akureyri', en: 'Iceland · Akureyri', lat: 65.6885, lon: -18.1262, tz: 'Atlantic/Reykjavik' },
  { zh: '美國 · Fairbanks', en: 'USA · Fairbanks', lat: 64.8378, lon: -147.7164, tz: 'America/Anchorage' },
  { zh: '加拿大 · Yellowknife', en: 'Canada · Yellowknife', lat: 62.4540, lon: -114.3718, tz: 'America/Yellowknife' },
  { zh: '加拿大 · Whitehorse', en: 'Canada · Whitehorse', lat: 60.7212, lon: -135.0568, tz: 'America/Whitehorse' },
  { zh: '紐西蘭 · Queenstown', en: 'New Zealand · Queenstown', lat: -45.0312, lon: 168.6626, tz: 'Pacific/Auckland' },
  { zh: '紐西蘭 · Lake Tekapo', en: 'New Zealand · Lake Tekapo', lat: -44.0047, lon: 170.4771, tz: 'Pacific/Auckland' },
  { zh: '澳洲 · Hobart', en: 'Australia · Hobart', lat: -42.8821, lon: 147.3272, tz: 'Australia/Hobart' },
  { zh: '日本 · 北海道稚內', en: 'Japan · Wakkanai', lat: 45.4156, lon: 141.6731, tz: 'Asia/Tokyo' },
  { zh: '日本 · 北海道陸別', en: 'Japan · Rikubetsu', lat: 43.4622, lon: 143.7736, tz: 'Asia/Tokyo' },
  { zh: '日本 · 北海道網走', en: 'Japan · Abashiri', lat: 44.0206, lon: 144.2735, tz: 'Asia/Tokyo' },
  { zh: '日本 · 北海道札幌', en: 'Japan · Sapporo', lat: 43.0618, lon: 141.3545, tz: 'Asia/Tokyo' },
  { zh: '中國 · 漠河', en: 'China · Mohe', lat: 52.9718, lon: 122.5362, tz: 'Asia/Shanghai' },
  { zh: '中國 · 阿勒泰禾木', en: 'China · Altay / Hemu', lat: 48.5720, lon: 87.4410, tz: 'Asia/Shanghai' },
  { zh: '中國 · 哈爾濱', en: 'China · Harbin', lat: 45.7567, lon: 126.6424, tz: 'Asia/Shanghai' },
  { zh: '俄羅斯 · 摩爾曼斯克', en: 'Russia · Murmansk', lat: 68.9585, lon: 33.0827, tz: 'Europe/Moscow' },
  { zh: '英國 · 愛丁堡', en: 'UK · Edinburgh', lat: 55.9533, lon: -3.1883, tz: 'Europe/London' }
];

// Active SMHI Open Data automated laser-ceilometer cloud stations (parameter 16) in Swedish Lapland
export const SMHI_CLOUD_STATIONS = [
  { id: '188790', name: 'Abisko',               lat: 68.3538, lon: 18.8164 },
  { id: '179960', name: 'Nikkaluokta',          lat: 67.8527, lon: 19.0212 },
  { id: '191910', name: 'Naimakka',             lat: 68.6762, lon: 21.5229 },
  { id: '183750', name: 'Pajala',               lat: 67.2036, lon: 23.3899 },
  { id: '167990', name: 'Kvikkjokk-Årrenjarka', lat: 66.8874, lon: 18.0198 },
  { id: '167710', name: 'Arjeplog',             lat: 66.0513, lon: 17.8396 },
  { id: '171790', name: 'Lakaträsk',            lat: 66.2789, lon: 21.1285 },
  { id: '170930', name: 'Nattavaara',           lat: 66.7516, lon: 20.9238 },
  { id: '182910', name: 'Parkalompolo',         lat: 67.7301, lon: 22.8219 },
  { id: '173900', name: 'Ylinenjärvi',          lat: 66.6223, lon: 23.4635 },
  { id: '172770', name: 'Överkalix-Svartbyn',   lat: 66.2618, lon: 22.8427 }
];

// Official Finnish Meteorological Institute (FMI) / IMAGE Nordic ground magnetometer chain (1-min live WFS)
export const FMI_MAG_STATIONS = [
  { code: 'KEV', name: 'Kevo',         lat: 69.7564, lon: 27.0068, low: 55, high: 165 },
  { code: 'KIL', name: 'Kilpisjärvi',  lat: 69.0580, lon: 20.7747, low: 61, high: 210 },
  { code: 'IVA', name: 'Ivalo',        lat: 68.5590, lon: 27.2890, low: 72, high: 275 },
  { code: 'MUO', name: 'Muonio',       lat: 68.0224, lon: 23.5201, low: 75, high: 300 },
  { code: 'PEL', name: 'Pello',        lat: 66.9042, lon: 24.0798, low: 73, high: 285 },
  { code: 'RAN', name: 'Ranua',        lat: 65.8957, lon: 26.4092, low: 70, high: 240 },
  { code: 'OUJ', name: 'Oulujärvi',    lat: 64.5107, lon: 27.2267, low: 68, high: 200 },
  { code: 'MEK', name: 'Mekrijärvi',   lat: 62.7740, lon: 30.9680, low: 64, high: 150 },
  { code: 'HAN', name: 'Hankasalmi',   lat: 62.2540, lon: 26.5965, low: 63, high: 140 },
  { code: 'NUR', name: 'Nurmijärvi',   lat: 60.5000, lon: 24.6500, low: 60, high: 120 },
  { code: 'TAR', name: 'Tartu',        lat: 58.2600, lon: 26.4600, low: 55, high: 100 }
];

// Official USGS Geomagnetism Program real-time 1-min ground observatories (CORS *, free, no key)
export const USGS_MAG_STATIONS = [
  { code: 'CMO', name: 'College (Fairbanks)', lat: 64.8742, lon: -147.8597, low: 70, high: 240 },
  { code: 'BRW', name: 'Barrow (Utqiaġvik)',  lat: 71.3225, lon: -156.6231, low: 65, high: 210 },
  { code: 'DED', name: 'Deadhorse',           lat: 70.3552, lon: -148.7928, low: 65, high: 210 },
  { code: 'SIT', name: 'Sitka',               lat: 57.0576, lon: -135.3273, low: 60, high: 180 },
  { code: 'SHU', name: 'Shumagin',            lat: 55.3478, lon: -160.4618, low: 60, high: 180 },
  { code: 'NEW', name: 'Newport (Rockies)',   lat: 48.2649, lon: -117.1231, low: 55, high: 150 },
  { code: 'BOU', name: 'Boulder',             lat: 40.1375, lon: -105.2372, low: 50, high: 140 },
  { code: 'FRD', name: 'Fredericksburg',      lat: 38.2047, lon: -77.3729,  low: 50, high: 140 }
];

/**
 * Official INTERMAGNET / British Geological Survey GIN real-time 1-min observatories (`CORS *`, free, no key).
 * All 17 observatories verified live on imag-data.bgs.ac.uk (Svalbard, Greenland, Europe/Ireland,
 * Hokkaido/East Asia, Urals/Siberia, New Zealand, Australia/Tasmania, Antarctica & Sweden fallback).
 * Low-latitude ring-current observatories (e.g. KAK 29.4° magLat, an official Kyoto Dst station)
 * are intentionally excluded so Kyoto Dst is never double-counted as an overhead auroral substorm.
 */
export const INTERMAGNET_MAG_STATIONS = [
  { code: 'HRN', name: 'Hornsund (Svalbard)', lat:  77.000, lon:  15.550, low: 65, high: 200, regime: 'auroral' },
  { code: 'GDH', name: 'Qeqertarsuaq (GL)',   lat:  69.250, lon: -53.530, low: 65, high: 210, regime: 'auroral' },
  { code: 'NAQ', name: 'Narsarsuaq (GL)',     lat:  61.160, lon: -45.440, low: 70, high: 220, regime: 'auroral' },
  { code: 'THL', name: 'Qaanaaq (GL)',        lat:  77.470, lon: -69.230, low: 65, high: 200, regime: 'auroral' },
  { code: 'WNG', name: 'Wingst (DE)',         lat:  53.743, lon:   9.073, low: 55, high: 150, regime: 'midlat-mpb' },
  { code: 'VAL', name: 'Valentia (IE)',       lat:  51.933, lon: -10.250, low: 55, high: 150, regime: 'midlat-mpb' },
  { code: 'HLP', name: 'Hel (PL)',            lat:  54.608, lon:  18.815, low: 55, high: 150, regime: 'midlat-mpb' },
  { code: 'MMB', name: 'Memambetsu (JP)',     lat:  43.910, lon: 144.189, low: 60, high: 160, regime: 'midlat-mpb' },
  { code: 'ARS', name: 'Arti (RU)',           lat:  56.433, lon:  58.567, low: 65, high: 180, regime: 'auroral' },
  { code: 'EYR', name: 'Eyrewell (NZ)',       lat: -43.474, lon: 172.393, low: 70, high: 170, regime: 'midlat-mpb' },
  { code: 'CNB', name: 'Canberra (AU)',       lat: -35.315, lon: 149.363, low: 75, high: 180, regime: 'midlat-mpb' },
  { code: 'SBA', name: 'Scott Base (AQ)',     lat: -77.850, lon: 166.780, low: 65, high: 200, regime: 'auroral' },
  { code: 'MAW', name: 'Mawson (AQ)',         lat: -67.604, lon:  62.879, low: 65, high: 200, regime: 'auroral' },
  { code: 'CSY', name: 'Casey (AQ)',          lat: -66.283, lon: 110.528, low: 65, high: 200, regime: 'auroral' },
  { code: 'ABK', name: 'Abisko (SE)',         lat:  68.358, lon:  18.823, low: 65, high: 210, regime: 'auroral' },
  { code: 'LYC', name: 'Lycksele (SE)',       lat:  64.612, lon:  18.748, low: 60, high: 180, regime: 'auroral' },
  { code: 'UPS', name: 'Uppsala (SE)',        lat:  59.903, lon:  17.353, low: 55, high: 150, regime: 'auroral' }
];


