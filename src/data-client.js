/**
 * Nordic Aurora Radar — Live Data Transport, LRU Cache & Forecast Assembler
 *
 * Isolates all network I/O (14 NOAA SWPC feeds, MET Norway 2.5km layered clouds,
 * 5-point Open-Meteo backfill, BigDataCloud/Open-Meteo geocoding), AbortController
 * timeout hygiene, bounded MET Norway LRU caching, and pure live snapshot scoring.
 */

import {
  isInNordicMetBox, isInNordicRadarBox, isInFmiNordicBox, isInFinlandCloudBox,
  computeCompassPoints, computeDistanceKm,
  computeSolarElevation, getMoonState, computeGeomagneticLat,
  requiredKpForMagLat, computeMLT, computeDataLagMin, parseUtcMs,
  computeBallisticCoupling, computeAuroraScore,
  parseMagSeries, parseWindSeries, parseKpForecast, lookupForecastKp,
  parseLatestKp, lookupOvationProb, parseHemiPower, parseGoesSubstorm, mergeGoesSubstorm,
  parseGeospacePredKp1h, parseNoaaAlerts, parseNoaaGeomagneticScales,
  parseKyotoDst, parseGeospaceDst1h, resolveEffectiveDst, parsePropagatedSolarWind, parseEnlilForecast,
  parseMetNorwayHourly12, parseMetNorwayMultiDay,
  parseOpenMeteoHourly12, parseOpenMeteoPastHourly, parseOpenMeteoMultiDay, evaluateCloudConsensus, evaluateMultiModelConsensus,
  findNearestMetarStation, parseIemMetarCurrent, parseIemAsosHistoryCsv, parseMetNorwayMetarText,
  findNearestSmhiCloudStation, parseSmhiCloudObs,
  parseFmiMagnetometerWfs, findNearestUsgsMagStation, parseUsgsMagnetometerJson,
  isInUkMagBox, parseAuroraWatchUkXml,
  findNearestIntermagnetStation, parseIntermagnetIaga2002,
  parseFmiCloudObs, computeAdaptiveBmaWeight, computeMultiModelBmaWeights, resolveBmaComparableInputs, computeSubstormPhase,
  matchStationHistory6hToNwp, assimilateMetarNowcast, parseMetNorwayNowcast, parseOpenMeteoCurrent, assimilateLiveGpsNowcast,
  selectOpenMeteoModels, selectNordicSecondaryModels, extractOpenMeteoModelHourly, parseEcmwfCloudEnsemble,
  blendHourlyForecasts, blendMultiModelHourly, blendNordicHourlyForecasts,
  scoreHourlyForecast12, findBestDarkWindow, summarize3NightOutlook,
  normalizeChineseCityQuery, hasCjkChars, matchKnownCity, formatReverseGeo, traditionalRegionName, toTraditionalPlace, toSimplifiedPlace
} from './aurora-engine.js';

const MET_CACHE_MAX = 25;
const MET_STALE_MAX_MS = 90 * 60 * 1000;
const metCache = new Map();
const metInflight = new Map();
const metarCache = new Map();
const METAR_CACHE_TTL_MS = 10 * 60 * 1000;
const smhiCache = new Map();
const SMHI_CACHE_TTL_MS = 15 * 60 * 1000;
const fmiCloudCache = new Map();
const FMI_CLOUD_CACHE_TTL_MS = 10 * 60 * 1000;
let fmiMagCache = null;
const FMI_MAG_CACHE_TTL_MS = 5 * 60 * 1000;
const usgsMagCache = new Map();
const USGS_MAG_CACHE_TTL_MS = 5 * 60 * 1000;
let awukMagCache = null;
const AWUK_MAG_CACHE_TTL_MS = 5 * 60 * 1000;
const interMagCache = new Map();
const INTERMAG_CACHE_TTL_MS = 10 * 60 * 1000;
const ensCache = new Map();
const ENS_CACHE_TTL_MS = 15 * 60 * 1000;
const nowcastCache = new Map();
const NOWCAST_CACHE_TTL_MS = 4 * 60 * 1000;
const OM_CACHE_MAX = 20;
const OM_STALE_MAX_MS = 90 * 60 * 1000;
const omCache = new Map();

/** Deterministic cache reset for unit/fault-injection tests (never called in production runtime) */
export function _resetCachesForTest() {
  metCache.clear();
  metInflight.clear();
  metarCache.clear();
  smhiCache.clear();
  fmiCloudCache.clear();
  fmiMagCache = null;
  usgsMagCache.clear();
  awukMagCache = null;
  interMagCache.clear();
  ensCache.clear();
  nowcastCache.clear();
  omCache.clear();
  noaaRawCache = null;
}

const safeJson = r => (r && r.ok ? r.json().catch(() => null) : Promise.resolve(null));
const safeText = r => (r && r.ok ? r.text().catch(() => null) : Promise.resolve(null));

/** Timeout + parent-AbortSignal protected fetch so a hung TCP socket never freezes the UI */
export async function fetchWithTimeout(url, { timeoutMs = 7500, signal = null, fetchImpl = globalThis.fetch, ...opts } = {}) {
  const ctrl = new AbortController();
  const onParentAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener('abort', onParentAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onParentAbort);
  }
}

function setMetCacheLru(key, entry) {
  if (metCache.has(key)) metCache.delete(key);
  metCache.set(key, entry);
  while (metCache.size > MET_CACHE_MAX) {
    const oldest = metCache.keys().next().value;
    metCache.delete(oldest);
  }
}

/** Bounded LRU + inflight-deduped MET Norway 2.5km point forecast */
export async function fetchMetNorwayPoint(lat, lon, signal) {
  const k = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  const nowMs = Date.now();
  const cached = metCache.get(k);
  if (cached && nowMs < cached.expiresAt) {
    setMetCacheLru(k, cached);
    return cached.data;
  }
  if (metInflight.has(k)) return metInflight.get(k);

  const reqPromise = (async () => {
    try {
      const r = await fetchWithTimeout(
        `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`,
        { timeoutMs: 7000, signal }
      );
      if (!r || !r.ok) {
        return (cached && nowMs - cached.ts < MET_STALE_MAX_MS) ? cached.data : null;
      }
      const data = await r.json().catch(() => null);
      if (!data?.properties?.timeseries?.length) {
        return (cached && nowMs - cached.ts < MET_STALE_MAX_MS) ? cached.data : null;
      }
      const expHdr = Date.parse(r.headers?.get?.('Expires') || '');
      const expiresAt = Number.isFinite(expHdr)
        ? Math.max(nowMs + 5 * 60 * 1000, Math.min(nowMs + 30 * 60 * 1000, expHdr))
        : nowMs + 15 * 60 * 1000;
      setMetCacheLru(k, { ts: nowMs, expiresAt, data });
      return data;
    } catch {
      return (cached && nowMs - cached.ts < MET_STALE_MAX_MS) ? cached.data : null;
    } finally {
      metInflight.delete(k);
    }
  })();

  metInflight.set(k, reqPromise);
  return reqPromise;
}

/** Background 6h-cached WSA-ENLIL CME/HSS forecast (non-blocking) */
export async function fetchEnlilBackground() {
  try {
    const r = await fetchWithTimeout('https://services.swpc.noaa.gov/json/enlil_time_series.json', { timeoutMs: 12000 });
    const json = await safeJson(r);
    return json ? parseEnlilForecast(json, Date.now()) : null;
  } catch {
    return null;
  }
}

// Global planetary NOAA cache (2-min TTL): switching cities reuses the 5.6 MB global telemetry in 0ms / 0KB
const NOAA_GLOBAL_TTL_MS = 2 * 60 * 1000;
let noaaRawCache = null;

/** Fault-isolated FMI Open Data WFS live Nordic magnetometer chain (9-11 stations, 5-min shared cache, CORS *) */
async function fetchFmiMagnetometerXml(nowMs = Date.now(), signal = null) {
  if (fmiMagCache && (nowMs - fmiMagCache.ts) < FMI_MAG_CACHE_TTL_MS) {
    return fmiMagCache.xml;
  }
  try {
    const start = new Date(nowMs - 120 * 60000).toISOString().slice(0, 19) + 'Z';
    const end = new Date(nowMs).toISOString().slice(0, 19) + 'Z';
    const u = `https://opendata.fmi.fi/wfs?service=WFS&version=2.0.0&request=getFeature&storedquery_id=fmi::observations::magnetometer::simple&starttime=${start}&endtime=${end}&parameters=MAGNX_PT1M_AVG,MAGNY_PT1M_AVG,MAGNZ_PT1M_AVG&timestep=2`;
    const r = await fetchWithTimeout(u, { timeoutMs: 4200, signal }).catch(() => null);
    const xml = await safeText(r);
    if (xml && xml.includes('BsWfsElement')) {
      fmiMagCache = { ts: nowMs, xml };
      return xml;
    }
  } catch {}
  if (fmiMagCache && (nowMs - fmiMagCache.ts) <= 20 * 60 * 1000) return fmiMagCache.xml;
  return null;
}

/** Fault-isolated USGS Geomagnetism real-time 1-min magnetometer (Alaska / Rockies / US, CORS *, ~0.8m lag) */
async function fetchUsgsMagnetometerJson(station, nowMs = Date.now(), signal = null) {
  if (!station?.code) return null;
  const cached = usgsMagCache.get(station.code);
  if (cached && (nowMs - cached.ts) < USGS_MAG_CACHE_TTL_MS) {
    return cached.json;
  }
  try {
    const start = new Date(nowMs - 180 * 60000).toISOString().slice(0, 19) + 'Z';
    const end = new Date(nowMs).toISOString().slice(0, 19) + 'Z';
    const u = `https://geomag.usgs.gov/ws/data/?id=${encodeURIComponent(station.code)}&elements=H&sampling_period=60&type=variation&format=json&starttime=${start}&endtime=${end}`;
    const r = await fetchWithTimeout(u, { timeoutMs: 4200, signal }).catch(() => null);
    const json = await safeJson(r);
    if (json && Array.isArray(json.times) && Array.isArray(json.values)) {
      usgsMagCache.set(station.code, { ts: nowMs, json });
      return json;
    }
  } catch {}
  if (cached && (nowMs - cached.ts) <= 20 * 60 * 1000) return cached.json;
  return null;
}

/** Fault-isolated Lancaster University AuroraWatch UK real-time ground magnetometer (UK & Scotland, CORS *, <1m lag) */
async function fetchAuroraWatchUkXml(nowMs = Date.now(), signal = null) {
  if (awukMagCache && (nowMs - awukMagCache.ts) < AWUK_MAG_CACHE_TTL_MS) {
    return awukMagCache.xml;
  }
  try {
    const r = await fetchWithTimeout(
      'https://aurorawatch-api.lancs.ac.uk/0.2/status/alerting-site-activity.xml',
      { timeoutMs: 4200, signal }
    ).catch(() => null);
    const xml = await safeText(r);
    if (xml && xml.includes('<activity')) {
      awukMagCache = { ts: nowMs, xml };
      return xml;
    }
  } catch {}
  if (awukMagCache && (nowMs - awukMagCache.ts) <= 20 * 60 * 1000) return awukMagCache.xml;
  return null;
}

/** Fault-isolated INTERMAGNET / BGS GIN real-time 1-min observatory fetch (NZ, AU, GL, AQ, SE, CORS *) */
export async function fetchIntermagnetIagaText(station, nowMs = Date.now(), signal = null) {
  if (!station?.code) return null;
  const cached = interMagCache.get(station.code);
  if (cached && (nowMs - cached.ts) < INTERMAG_CACHE_TTL_MS) {
    return cached.txt;
  }
  try {
    // Request 2 UTC days starting yesterday so 00:00–01:10 UTC never suffers a midnight blackout
    // and parseIntermagnetIaga2002 receives a full 24h quiet-reference baseline.
    const dStr = new Date(nowMs - 86400000).toISOString().slice(0, 10);
    const u = `https://imag-data.bgs.ac.uk/GIN_V1/GINServices?Request=GetData&format=IAGA2002&observatoryIagaCode=${encodeURIComponent(station.code)}&samplesPerDay=minute&dataStartDate=${dStr}&dataDuration=2`;
    const r = await fetchWithTimeout(u, { timeoutMs: 5500, signal }).catch(() => null);
    const txt = await safeText(r);
    if (txt && txt.includes('DATE')) {
      if (interMagCache.size >= 16) interMagCache.delete(interMagCache.keys().next().value);
      interMagCache.set(station.code, { ts: nowMs, txt });
      return txt;
    }
  } catch {}
  if (cached && (nowMs - cached.ts) <= 25 * 60 * 1000) return cached.txt;
  return null;
}

/** Track 1: 14 parallel fault-isolated NOAA SWPC endpoints + FMI/USGS/AWUK/INTERMAGNET ground magnetometers (+ background WSA-ENLIL) */
export async function fetchNoaaBundle({ pos, now, signal, cachedEnlil = null, force = false, isCurrent = () => true, onProgress = null }) {
  const res = {
    bz: null, speed: null, kp: null, ovation: null, hpiGw: null,
    goesSub: null, fmiMag: null, noaaScales: null, geo1h: null, noaaAlert: null,
    kyotoDst: null, geoDst1h: null, propSw: null, enlilForecast: cachedEnlil,
    noaaOk: false, magSeries: [], windSeries: [], kpForecast: [], noaaLagMin: null
  };
  try {
    const nowMs = now.getTime();
    const inFmi = isInFmiNordicBox(pos?.lat, pos?.lon);
    const usgsStation = !inFmi ? findNearestUsgsMagStation(pos?.lat, pos?.lon) : null;
    const inAwuk = !inFmi && !usgsStation && isInUkMagBox(pos?.lat, pos?.lon);
    const interStation = (!inFmi && !usgsStation && !inAwuk) ? findNearestIntermagnetStation(pos?.lat, pos?.lon) : null;
    const fmiMagPromise = inFmi
      ? fetchFmiMagnetometerXml(nowMs, signal).catch(() => null)
      : Promise.resolve(null);
    const usgsMagPromise = usgsStation
      ? fetchUsgsMagnetometerJson(usgsStation, nowMs, signal).catch(() => null)
      : Promise.resolve(null);
    const awukMagPromise = inAwuk
      ? fetchAuroraWatchUkXml(nowMs, signal).catch(() => null)
      : Promise.resolve(null);
    const interMagPromise = interStation
      ? fetchIntermagnetIagaText(interStation, nowMs, signal).catch(() => null)
      : Promise.resolve(null);
    let raw = null;
    if (!force && noaaRawCache && (nowMs - noaaRawCache.ts) < NOAA_GLOBAL_TTL_MS) {
      raw = noaaRawCache.raw;
    } else {
      const [mR, wR, k1R, oR, hpiR, g1R, g2R, kfcR, scR, geoR, alR, dstR, geoDstR, propR] = await Promise.all([
        fetchWithTimeout('https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json', { timeoutMs: 6500, signal }).catch(() => null),
        fetchWithTimeout('https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json', { timeoutMs: 6500, signal }).catch(() => null),
        fetchWithTimeout('https://services.swpc.noaa.gov/json/planetary_k_index_1m.json', { timeoutMs: 5500, signal }).catch(() => null),
        fetchWithTimeout('https://services.swpc.noaa.gov/json/ovation_aurora_latest.json', { timeoutMs: 6500, signal }).catch(() => null),
        fetchWithTimeout('https://services.swpc.noaa.gov/text/aurora-nowcast-hemi-power.txt', { timeoutMs: 4200, signal }).catch(() => null),
        fetchWithTimeout('https://services.swpc.noaa.gov/json/goes/primary/magnetometers-6-hour.json', { timeoutMs: 4200, signal }).catch(() => null),
        fetchWithTimeout('https://services.swpc.noaa.gov/json/goes/secondary/magnetometers-6-hour.json', { timeoutMs: 4200, signal }).catch(() => null),
        fetchWithTimeout('https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json', { timeoutMs: 5500, signal }).catch(() => null),
        fetchWithTimeout('https://services.swpc.noaa.gov/products/noaa-scales.json', { timeoutMs: 4200, signal }).catch(() => null),
        fetchWithTimeout('https://services.swpc.noaa.gov/json/geospace/geospace_pred_est_kp_1_hour.json', { timeoutMs: 4200, signal }).catch(() => null),
        fetchWithTimeout('https://services.swpc.noaa.gov/products/alerts.json', { timeoutMs: 4200, signal }).catch(() => null),
        fetchWithTimeout('https://services.swpc.noaa.gov/products/kyoto-dst.json', { timeoutMs: 4200, signal }).catch(() => null),
        fetchWithTimeout('https://services.swpc.noaa.gov/json/geospace/geospace_dst_1_hour.json', { timeoutMs: 4200, signal }).catch(() => null),
        fetchWithTimeout('https://services.swpc.noaa.gov/products/geospace/propagated-solar-wind-1-hour.json', { timeoutMs: 4200, signal }).catch(() => null)
      ]);
      const [mJ, wJ, k1J, ovJson, hpiTxt, g1J, g2J, kfcJ, scJ, geoJ, alJ, dstJ, geoDstJ, propJ] = await Promise.all([
        safeJson(mR), safeJson(wR), safeJson(k1R), safeJson(oR), safeText(hpiR),
        safeJson(g1R), safeJson(g2R), safeJson(kfcR), safeJson(scR), safeJson(geoR), safeJson(alR),
        safeJson(dstR), safeJson(geoDstR), safeJson(propR)
      ]);
      if (!isCurrent()) return res;

      let kpObj = k1J ? parseLatestKp(k1J) : null;
      if (!kpObj) {
        const k3R = await fetchWithTimeout('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json', { timeoutMs: 4500, signal }).catch(() => null);
        const k3J = await safeJson(k3R);
        if (!isCurrent()) return res;
        if (k3J) kpObj = parseLatestKp(k3J);
      }

      const prevRaw = (noaaRawCache && (nowMs - noaaRawCache.ts) <= 60 * 60 * 1000) ? noaaRawCache.raw : null;
      const freshMag = mJ ? parseMagSeries(mJ, 1440) : [];
      const freshWind = wJ ? parseWindSeries(wJ, 1440) : [];
      const freshKfc = kfcJ ? parseKpForecast(kfcJ) : [];
      const freshAlert = alJ ? parseNoaaAlerts(alJ, nowMs) : null;
      let fallbackAlert = null;
      if (!freshAlert && prevRaw?.noaaAlert?.active) {
        const alertTs = parseUtcMs(prevRaw.noaaAlert.issueTime);
        const maxFbMin = prevRaw.noaaAlert.kind === 'cme-shock' ? 60 : 120;
        if (Number.isFinite(alertTs) && (nowMs - alertTs) <= maxFbMin * 60000) {
          fallbackAlert = prevRaw.noaaAlert;
        }
      }
      raw = {
        magSeries: freshMag.length ? freshMag : (prevRaw?.magSeries || []),
        windSeries: freshWind.length ? freshWind : (prevRaw?.windSeries || []),
        kpForecast: freshKfc.length ? freshKfc : (prevRaw?.kpForecast || []),
        noaaScales: (scJ ? parseNoaaGeomagneticScales(scJ) : null) || prevRaw?.noaaScales || null,
        geo1h: (geoJ ? parseGeospacePredKp1h(geoJ, nowMs) : null) || prevRaw?.geo1h || null,
        noaaAlert: freshAlert || fallbackAlert || null,
        kyotoDst: (dstJ ? parseKyotoDst(dstJ, nowMs) : null) || prevRaw?.kyotoDst || null,
        geoDst1h: (geoDstJ ? parseGeospaceDst1h(geoDstJ, nowMs) : null) || prevRaw?.geoDst1h || null,
        propSw: (propJ ? parsePropagatedSolarWind(propJ, nowMs) : null) || prevRaw?.propSw || null,
        kpObj: kpObj || prevRaw?.kpObj || null,
        ovJson: ovJson || prevRaw?.ovJson || null,
        hpiTxt: hpiTxt || prevRaw?.hpiTxt || null,
        g1Sub: (g1J ? parseGoesSubstorm(g1J, -75, nowMs) : null) || prevRaw?.g1Sub || null,
        g2Sub: (g2J ? parseGoesSubstorm(g2J, -137, nowMs) : null) || prevRaw?.g2Sub || null
      };
      if (raw.magSeries.length || raw.windSeries.length || raw.kpObj || raw.ovJson || raw.geo1h) {
        noaaRawCache = { ts: nowMs, raw };
      }
    }

    const [fmiMagXml, usgsMagJson, awukXml, interTxt] = await Promise.all([fmiMagPromise, usgsMagPromise, awukMagPromise, interMagPromise]);
    if (!isCurrent()) return res;
    if (fmiMagXml) res.fmiMag = parseFmiMagnetometerWfs(fmiMagXml, pos.lat, pos.lon, nowMs);
    else if (usgsMagJson && usgsStation) res.fmiMag = parseUsgsMagnetometerJson(usgsMagJson, usgsStation, nowMs);
    else if (awukXml) res.fmiMag = parseAuroraWatchUkXml(awukXml, pos.lat, pos.lon, nowMs);
    else if (interTxt && interStation) res.fmiMag = parseIntermagnetIaga2002(interTxt, interStation, nowMs);

    res.magSeries = raw.magSeries;
    res.windSeries = raw.windSeries;
    res.kpForecast = raw.kpForecast;
    res.noaaScales = raw.noaaScales;
    res.geo1h = raw.geo1h;
    res.noaaAlert = raw.noaaAlert;
    res.kyotoDst = raw.kyotoDst;
    res.geoDst1h = raw.geoDst1h;
    res.propSw = raw.propSw;

    const lastMag = res.magSeries.length ? res.magSeries[res.magSeries.length - 1] : null;
    const wind = res.windSeries.length ? res.windSeries[res.windSeries.length - 1] : null;
    const hpiObj = raw.hpiTxt ? parseHemiPower(raw.hpiTxt, pos.lat) : null;
    res.goesSub = mergeGoesSubstorm(raw.g1Sub, raw.g2Sub, pos.lon);

    if (lastMag) { res.bz = lastMag.bz; res.noaaLagMin = computeDataLagMin(lastMag.time_tag, nowMs); }
    if (wind) res.speed = wind.speed;
    if (raw.kpObj) res.kp = raw.kpObj.kp;
    else if (Number.isFinite(res.geo1h?.nowPredKp)) res.kp = res.geo1h.nowPredKp;
    if (raw.ovJson) res.ovation = lookupOvationProb(raw.ovJson, pos.lat, pos.lon);
    if (hpiObj) res.hpiGw = hpiObj.gw;
    if (lastMag || wind || raw.kpObj || res.ovation !== null || res.geo1h) res.noaaOk = true;

    if (isCurrent() && typeof onProgress === 'function') {
      const progBal = computeBallisticCoupling(res.magSeries, res.windSeries.length ? res.windSeries : res.speed, nowMs, res.propSw?.etaMin ?? null);
      onProgress({
        magSeries: res.magSeries, chartSeries: res.magSeries.slice(-120),
        speed: res.speed, bz: res.bz, kp: res.kp, hpiGw: res.hpiGw, goesSub: res.goesSub, fmiMag: res.fmiMag,
        noaaScales: res.noaaScales, noaaAlert: res.noaaAlert, kyotoDst: res.kyotoDst,
        geoDst1h: res.geoDst1h, bal: progBal,
        noaaOk: res.noaaOk, noaaLagMin: res.noaaLagMin, pos
      });
    }
  } catch {}
  return res;
}

/** Fault-isolated live airport METAR laser ceilometer fetch (10-min TTL + 60-min stale-on-error fallback, zero blocking) */
async function fetchLiveMetar(station, nowMs = Date.now(), signal = null) {
  if (!station?.icao) return null;
  const cached = metarCache.get(station.icao);
  if (cached && nowMs - cached.ts < METAR_CACHE_TTL_MS && Number.isFinite(cached.obs?.obsMs)) {
    const liveAge = Math.max(0, Math.round((nowMs - cached.obs.obsMs) / 60000));
    if (liveAge <= 90) return { ...cached.obs, ageMin: liveAge };
  }

  let obs = null;
  try {
    // Norwegian airports: prefer official MET Norway tafmetar (zero extra host), fallback to IEM
    if (station.icao.startsWith('EN')) {
      const r = await fetchWithTimeout(
        `https://api.met.no/weatherapi/tafmetar/1.0/metar.txt?icao=${encodeURIComponent(station.icao)}`,
        { timeoutMs: 3200, signal }
      ).catch(() => null);
      const txt = await safeText(r);
      if (txt) obs = parseMetNorwayMetarText(txt, nowMs);
    }
    if (!obs && station.iemId) {
      const t6 = new Date(nowMs - 6.5 * 3600000);
      const tEnd = new Date(nowMs + 86400000);
      const asosUrl = `https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=${encodeURIComponent(station.iemId)}&data=skyc1,skyc2,skyc3,skyc4,skyl1,skyl2,skyl3,skyl4,wxcodes,metar&year1=${t6.getUTCFullYear()}&month1=${t6.getUTCMonth() + 1}&day1=${t6.getUTCDate()}&year2=${tEnd.getUTCFullYear()}&month2=${tEnd.getUTCMonth() + 1}&day2=${tEnd.getUTCDate()}&tz=UTC&format=onlycomma&latlon=no&elev=no&missing=M&trace=T&direct=no&report_type=3&report_type=4`;
      const [rCur, rHist] = await Promise.all([
        fetchWithTimeout(
          `https://mesonet.agron.iastate.edu/api/1/currents.json?station=${encodeURIComponent(station.iemId)}`,
          { timeoutMs: 3200, signal }
        ).catch(() => null),
        fetchWithTimeout(asosUrl, { timeoutMs: 2400, signal }).catch(() => null)
      ]);
      const [j, histCsv] = await Promise.all([safeJson(rCur), safeText(rHist)]);
      const parsedHist = histCsv ? parseIemAsosHistoryCsv(histCsv, nowMs) : null;
      if (j) {
        obs = parseIemMetarCurrent(j, nowMs);
        if (obs && parsedHist?.history6h?.length) obs = { ...obs, history6h: parsedHist.history6h };
      } else if (parsedHist?.latest) {
        obs = parsedHist.latest;
      }
    }
  } catch {}

  if (obs) {
    if (metarCache.size >= 16) metarCache.delete(metarCache.keys().next().value);
    metarCache.set(station.icao, { ts: nowMs, obs });
    return obs;
  }
  // Stale-on-error fallback: preserve real observation age so Daley OI decays smoothly instead of snapping scores
  if (cached && Number.isFinite(cached.obs?.obsMs)) {
    const liveAge = Math.max(0, Math.round((nowMs - cached.obs.obsMs) / 60000));
    if (liveAge <= 60) return { ...cached.obs, ageMin: liveAge };
  }
  return null;
}

/** Fault-isolated SMHI Open Data automated laser-ceilometer fetch (15-min TTL + 60-min stale-on-error fallback) */
async function fetchSmhiCloudObs(station, nowMs = Date.now(), signal = null) {
  if (!station?.id) return null;
  const cached = smhiCache.get(station.id);
  if (cached && nowMs - cached.ts < SMHI_CACHE_TTL_MS && Number.isFinite(cached.obs?.obsMs)) {
    const liveAge = Math.max(0, Math.round((nowMs - cached.obs.obsMs) / 60000));
    if (liveAge <= 90) return { ...cached.obs, ageMin: liveAge };
  }
  let obs = null;
  try {
    const r = await fetchWithTimeout(
      `https://opendata-download-metobs.smhi.se/api/version/1.0/parameter/16/station/${encodeURIComponent(station.id)}/period/latest-day/data.json`,
      { timeoutMs: 3200, signal }
    ).catch(() => null);
    const j = await safeJson(r);
    if (j) obs = parseSmhiCloudObs(j, nowMs, station.id);
  } catch {}
  if (obs) {
    if (smhiCache.size >= 16) smhiCache.delete(smhiCache.keys().next().value);
    smhiCache.set(station.id, { ts: nowMs, obs });
    return obs;
  }
  if (cached && Number.isFinite(cached.obs?.obsMs)) {
    const liveAge = Math.max(0, Math.round((nowMs - cached.obs.obsMs) / 60000));
    if (liveAge <= 60) return { ...cached.obs, ageMin: liveAge };
  }
  return null;
}

/** Fault-isolated Open-Meteo ECMWF IFS 51-member layered cloud ensemble fetch (center point only, 15-min LRU) */
async function fetchEcmwfEnsemble(lat, lon, nowDate = new Date(), signal = null) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const nowMs = nowDate instanceof Date ? nowDate.getTime() : Date.now();
  const k = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cached = ensCache.get(k);
  if (cached && nowMs - cached.ts < ENS_CACHE_TTL_MS) return cached.hrs;
  try {
    const u = `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high&models=ecmwf_ifs025&timeformat=unixtime&forecast_hours=26`;
    const r = await fetchWithTimeout(u, { timeoutMs: 4500, signal }).catch(() => null);
    const json = await safeJson(r);
    const hrs = json ? parseEcmwfCloudEnsemble(json, nowDate, 24) : [];
    if (hrs.length) {
      if (ensCache.size >= 25) ensCache.delete(ensCache.keys().next().value);
      ensCache.set(k, { ts: nowMs, hrs });
      return hrs;
    }
  } catch {}
  return null;
}

/** Fault-isolated FMI Open Data WFS Finnish Lapland ground cloud sensors (`n_man` oktas, 10-min LRU, CORS *) */
async function fetchFmiCloudObs(lat, lon, nowMs = Date.now(), signal = null) {
  if (!isInFinlandCloudBox(lat, lon)) return null;
  const k = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cached = fmiCloudCache.get(k);
  if (cached && nowMs - cached.ts < FMI_CLOUD_CACHE_TTL_MS && Number.isFinite(cached.obs?.obsMs)) {
    const liveAge = Math.max(0, Math.round((nowMs - cached.obs.obsMs) / 60000));
    if (liveAge <= 60) return { ...cached.obs, ageMin: liveAge };
  }
  try {
    const start = new Date(nowMs - 375 * 60000).toISOString().slice(0, 19) + 'Z';
    const bbox = `${(lon - 0.85).toFixed(3)},${(lat - 0.55).toFixed(3)},${(lon + 0.85).toFixed(3)},${(lat + 0.55).toFixed(3)}`;
    const u = `https://opendata.fmi.fi/wfs?service=WFS&version=2.0.0&request=getFeature&storedquery_id=fmi::observations::weather::simple&bbox=${bbox}&parameters=n_man&timestep=30&starttime=${start}`;
    const r = await fetchWithTimeout(u, { timeoutMs: 3200, signal }).catch(() => null);
    const xml = await safeText(r);
    const obs = xml ? parseFmiCloudObs(xml, lat, lon, nowMs, 75) : null;
    if (obs) {
      if (fmiCloudCache.size >= 16) fmiCloudCache.delete(fmiCloudCache.keys().next().value);
      fmiCloudCache.set(k, { ts: nowMs, obs });
      return obs;
    }
  } catch {}
  if (cached && Number.isFinite(cached.obs?.obsMs)) {
    const liveAge = Math.max(0, Math.round((nowMs - cached.obs.obsMs) / 60000));
    if (liveAge <= 45) return { ...cached.obs, ageMin: liveAge };
  }
  return null;
}

/** Fault-isolated MET Norway Nowcast 2.0 (5-minute live Nordic Doppler radar precipitation + live surface temp/wind) */
async function fetchMetNorwayNowcast(lat, lon, nowMs = Date.now(), signal = null) {
  if (!isInNordicRadarBox(lat, lon)) return null;
  const k = `${lat.toFixed(3)},${lon.toFixed(3)}`;
  const cached = nowcastCache.get(k);
  if (cached && nowMs - cached.ts < NOWCAST_CACHE_TTL_MS) return cached.obs;
  try {
    const r = await fetchWithTimeout(
      `https://api.met.no/weatherapi/nowcast/2.0/complete?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`,
      { timeoutMs: 3000, signal }
    ).catch(() => null);
    const json = await safeJson(r);
    const obs = json ? parseMetNorwayNowcast(json, nowMs) : null;
    if (obs) {
      if (nowcastCache.size >= 16) nowcastCache.delete(nowcastCache.keys().next().value);
      nowcastCache.set(k, { ts: nowMs, obs });
      return obs;
    }
  } catch {}
  return null;
}

/** Track 2: Parallel Elevation + MET Norway 2.5km + 5-min Radar Nowcast + Dual-Model Open-Meteo + 51-member ECMWF Ensemble + Live METAR/SMHI/FMI + BMA */
export async function fetchWeatherBundle({ pos, now, signal, isCurrent = () => true }) {
  const out = {
    metOk: false, hereHrs: [], multiDayPts: [], dirResults: [],
    weatherSourceLabel: '氣象', usedMet: false, cloudConsensus: null, resolvedTz: pos.tz,
    metarObs: null, metarFusion: null, nowcastObs: null, ensMeta: null, bmaWeight2: null
  };
  try {
    const pts = computeCompassPoints(pos.lat, pos.lon, 60);
    const needElev = pts.slice(1).some(p => p.isGeneric || p.label.includes('60 km'));
    const inNordic = isInNordicMetBox(pos.lat, pos.lon);
    const inRadar = isInNordicRadarBox(pos.lat, pos.lon);
    const inFinland = isInFinlandCloudBox(pos.lat, pos.lon);
    const dualModels = selectOpenMeteoModels(pos.lat, pos.lon);
    const nearMetar = findNearestMetarStation(pos.lat, pos.lon, 75);
    const nearSmhi = findNearestSmhiCloudStation(pos.lat, pos.lon, 75);

    // Tri-nation ground station precedence: Airport METAR wins <=25km (layered + wx codes);
    // SMHI / FMI Lapland stations fill non-airport gaps (Abisko, Kilpisjärvi, Levi, Saariselkä, Sodankylä) or win when >=10km closer.
    const preferSmhi = Boolean(nearSmhi && (!nearMetar || (nearMetar.distKm > 25 && nearSmhi.distKm + 10 < nearMetar.distKm)));
    const fetchGroundStation = async () => {
      const nowMs = now.getTime();
      let metarTried = false;
      if (preferSmhi) {
        const smhiObs = await fetchSmhiCloudObs(nearSmhi, nowMs, signal).catch(() => null);
        if (smhiObs) return { obs: smhiObs, station: nearSmhi };
      }
      if (nearMetar && nearMetar.distKm <= 25) {
        metarTried = true;
        const mObs = await fetchLiveMetar(nearMetar, nowMs, signal).catch(() => null);
        if (mObs) return { obs: mObs, station: nearMetar };
      }
      if (inFinland) {
        const fmiObs = await fetchFmiCloudObs(pos.lat, pos.lon, nowMs, signal).catch(() => null);
        if (fmiObs && (!nearMetar || fmiObs.distKm + 10 < nearMetar.distKm || nearMetar.distKm > 25)) {
          return { obs: fmiObs, station: { name: fmiObs.name, lat: fmiObs.lat, lon: fmiObs.lon, distKm: fmiObs.distKm } };
        }
      }
      if (nearMetar && !metarTried) {
        const mObs = await fetchLiveMetar(nearMetar, nowMs, signal).catch(() => null);
        if (mObs) return { obs: mObs, station: nearMetar };
      }
      if (nearSmhi && !preferSmhi) {
        const smhiObs = await fetchSmhiCloudObs(nearSmhi, nowMs, signal).catch(() => null);
        if (smhiObs) return { obs: smhiObs, station: nearSmhi };
      }
      return null;
    };

    // v90 4-Layer Global Weather Resilience:
    //   1) Primary: 4-Center Independent Super-Ensemble (best_match + ECMWF + UKMO + ICON; 3 centers inside Nordics)
    //   2) Rescue:  Fast lightweight single-model best_match (all pts, forecast_days=2, 4.5s), then 1-point center-only rescue if multi-point hits HTTP 429
    //   3) Cache:   90-min stale-on-error in-memory omCache so fjord dead zones never blank the forecast
    //   4) Global MET Norway Fallback: outside Nordics, if Open-Meteo primary + rescue + cache ALL fail (e.g. HTTP 429), fall back to global api.met.no ECMWF
    const omModels = dualModels || (inNordic ? selectNordicSecondaryModels() : null);
    const modelParam = omModels ? `&models=${omModels.join(',')}` : '';
    const omCoordParams = `latitude=${pts.map(p => p.lat).join(',')}&longitude=${pts.map(p => p.lon).join(',')}`;
    const omCenterCoordParams = `latitude=${pts[0].lat}&longitude=${pts[0].lon}`;
    const omHourlyFields = 'temperature_2m,dew_point_2m,wind_speed_10m,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,precipitation,weather_code,visibility';
    const omUrl = `https://api.open-meteo.com/v1/forecast?${omCoordParams}&current=cloud_cover,temperature_2m,wind_speed_10m,precipitation,weather_code&hourly=${omHourlyFields}&timezone=auto&timeformat=unixtime&past_hours=6&forecast_days=4${modelParam}`;
    const omRescueUrl = `https://api.open-meteo.com/v1/forecast?${omCoordParams}&current=cloud_cover,temperature_2m,wind_speed_10m,precipitation,weather_code&hourly=${omHourlyFields}&timezone=auto&timeformat=unixtime&past_hours=6&forecast_days=2`;
    const omSingleRescueUrl = `https://api.open-meteo.com/v1/forecast?${omCenterCoordParams}&current=cloud_cover,temperature_2m,wind_speed_10m,precipitation,weather_code&hourly=${omHourlyFields}&timezone=auto&timeformat=unixtime&past_hours=6&forecast_days=2`;
    const omKey = `${pos.lat.toFixed(2)},${pos.lon.toFixed(2)}`;
    const nowMs = now.getTime();
    const fetchOpenMeteoResilient = async () => {
      const primary = await fetchWithTimeout(omUrl, { timeoutMs: 7500, signal }).then(safeJson).catch(() => null);
      if (primary && (Array.isArray(primary) ? primary[0]?.hourly : primary.hourly)) {
        if (omCache.size >= OM_CACHE_MAX) omCache.delete(omCache.keys().next().value);
        omCache.set(omKey, { ts: nowMs, data: primary, rescue: false });
        return { data: primary, rescue: false };
      }
      if (signal?.aborted) return { data: null, rescue: false };
      // Lightweight fallback if 4-model or 4-day request timed out / errored upstream
      const rescue = await fetchWithTimeout(omRescueUrl, { timeoutMs: 4500, signal }).then(safeJson).catch(() => null);
      if (rescue && (Array.isArray(rescue) ? rescue[0]?.hourly : rescue.hourly)) {
        if (omCache.size >= OM_CACHE_MAX) omCache.delete(omCache.keys().next().value);
        omCache.set(omKey, { ts: nowMs, data: rescue, rescue: true });
        return { data: rescue, rescue: true };
      }
      if (signal?.aborted) return { data: null, rescue: false };
      // Single-point center-only rescue if multi-point batch was rate-limited (HTTP 429)
      if (pts.length > 1) {
        const singleRescue = await fetchWithTimeout(omSingleRescueUrl, { timeoutMs: 4000, signal }).then(safeJson).catch(() => null);
        if (singleRescue && (Array.isArray(singleRescue) ? singleRescue[0]?.hourly : singleRescue.hourly)) {
          if (omCache.size >= OM_CACHE_MAX) omCache.delete(omCache.keys().next().value);
          omCache.set(omKey, { ts: nowMs, data: singleRescue, rescue: true });
          return { data: singleRescue, rescue: true };
        }
      }
      const stale = omCache.get(omKey);
      if (stale && (nowMs - stale.ts) <= OM_STALE_MAX_MS) {
        return { data: stale.data, rescue: stale.rescue, stale: true };
      }
      return { data: null, rescue: false };
    };
    const elevPromise = needElev
      ? fetchWithTimeout(`https://api.open-meteo.com/v1/elevation?${omCoordParams}`, { timeoutMs: 3500, signal }).then(safeJson).catch(() => null)
      : Promise.resolve(null);
    const omPromise = fetchOpenMeteoResilient();
    const metPromise = inNordic
      ? Promise.all(pts.map(p => fetchMetNorwayPoint(p.lat, p.lon, signal)))
      : Promise.resolve(null);
    const stationPromise = (nearMetar || nearSmhi || inFinland) ? fetchGroundStation() : Promise.resolve(null);
    const nowcastPromise = inRadar
      ? fetchMetNorwayNowcast(pos.lat, pos.lon, nowMs, signal).catch(() => null)
      : Promise.resolve(null);
    const ensPromise = fetchEcmwfEnsemble(pos.lat, pos.lon, now, signal).catch(() => null);

    let [elJson, omRes, metList, stationRes, radarNowcast, ensHrs] = await Promise.all([
      elevPromise, omPromise, metPromise, stationPromise, nowcastPromise, ensPromise
    ]);
    if (!isCurrent()) return out;
    const omData = omRes?.data || null;
    const omRescueUsed = Boolean(omRes?.rescue);

    // Layer 4: Global MET Norway Locationforecast 2.0 (ECMWF) rescue when Open-Meteo fails completely outside Nordics (e.g. HTTP 429)
    let usedGlobalMetFallback = false;
    if (!inNordic && !omData && !signal?.aborted) {
      const globalMet = await Promise.all(pts.map(p => fetchMetNorwayPoint(p.lat, p.lon, signal)));
      if (!isCurrent()) return out;
      if (globalMet?.[0]) {
        metList = globalMet;
        usedGlobalMetFallback = true;
      }
    }

    const metarRaw = stationRes?.obs || null;
    const activeStation = stationRes?.station || null;
    if (Array.isArray(ensHrs) && ensHrs.length) {
      out.ensMeta = { members: ensHrs[0].ensMembers || 51, source: 'ECMWF' };
    }

    if (Array.isArray(elJson?.elevation)) {
      pts.forEach((pt, i) => {
        const el = elJson.elevation[i];
        if (i > 0 && typeof el === 'number' && Number.isFinite(el) && el <= 0) pt.isOcean = true;
      });
    }
    const omList = omData ? (Array.isArray(omData) ? omData : [omData]) : [];
    if (omList[0]?.timezone) {
      out.resolvedTz = omList[0].timezone;
    } else if (!out.resolvedTz || out.resolvedTz === 'auto') {
      // Fallback IANA timezone when Open-Meteo is unavailable so local clock stays valid globally
      const knownTz = matchKnownCity(pos.lat, pos.lon, 1.5)?.tz;
      if (knownTz) {
        out.resolvedTz = knownTz;
      } else if (inNordic) {
        out.resolvedTz = pos.lat >= 74.0
          ? 'Arctic/Longyearbyen'
          : ((pos.lon >= 20.6 && pos.lat < 69.15 && pos.lat >= 59.5) ? 'Europe/Helsinki' : 'Europe/Oslo');
      } else if (pos.lat >= 62.5 && pos.lat <= 67.5 && pos.lon >= -26 && pos.lon <= -12) {
        out.resolvedTz = 'Atlantic/Reykjavik';
      } else if (pos.lat >= 49 && pos.lat <= 62 && pos.lon >= -11 && pos.lon <= 3) {
        out.resolvedTz = 'Europe/London';
      } else if (pos.lat >= 59 && pos.lat <= 69 && pos.lon <= -128 && pos.lon >= -141) {
        out.resolvedTz = 'America/Whitehorse';
      } else if (pos.lat >= 54 && pos.lon < -141 && pos.lon >= -170) {
        out.resolvedTz = 'America/Anchorage';
      } else if (pos.lat >= 48 && pos.lat < 59 && pos.lon <= -120 && pos.lon >= -135) {
        out.resolvedTz = 'America/Vancouver';
      } else if (pos.lat >= 48 && pos.lon < -105 && pos.lon > -128) {
        out.resolvedTz = 'America/Yellowknife';
      } else if (pos.lat <= -34 && pos.lon >= 164 && pos.lon <= 180) {
        out.resolvedTz = 'Pacific/Auckland';
      } else if (pos.lat <= -39 && pos.lon >= 140 && pos.lon <= 152) {
        out.resolvedTz = 'Australia/Hobart';
      } else {
        out.resolvedTz = 'UTC';
      }
    }

    const activeOmModels = omRescueUsed ? null : omModels;
    const parseOmPoint = (omObj, lat, lon, ptTz, horizon = 12, pointEnsHrs = null, useObsBma = false) => {
      if (!omObj?.hourly) return { hrs: [], multiDay: [], hrs1: [], hrs2: [], hrsLists: [], bmaW2: null, modelCount: 0 };
      if (activeOmModels && activeOmModels.length >= 2) {
        const extracted = activeOmModels.map(m => extractOpenMeteoModelHourly(omObj.hourly, m)).filter(Boolean);
        const hrsLists = extracted.map(h => parseOpenMeteoHourly12(h, lat, lon, ptTz, now, omObj.utc_offset_seconds, horizon)).filter(a => a.length > 0);
        if (hrsLists.length >= 2) {
          const hrs1 = hrsLists[0];
          const hrs2 = hrsLists[1];
          const bmaIn = (useObsBma && metarRaw && activeStation && hrs1.length && hrs2.length)
            ? resolveBmaComparableInputs(hrs1[0], hrs2[0], metarRaw)
            : null;
          const bmaW2 = bmaIn
            ? computeAdaptiveBmaWeight(bmaIn.m1, bmaIn.m2, bmaIn.obs, activeStation.distKm, metarRaw.ageMin)
            : null;
          const mdLists = extracted.map(h => parseOpenMeteoMultiDay(h, lat, lon, ptTz, now, omObj.utc_offset_seconds)).filter(a => a.length > 0);
          if (hrsLists.length >= 3) {
            // 3–4 independent centers: true N-way inverse-variance BMA across all centers + 51-member ECMWF P10/P90 envelope
            const multiBma = (useObsBma && metarRaw && activeStation)
              ? computeMultiModelBmaWeights(hrsLists.map(l => l[0]), metarRaw, activeStation.distKm, metarRaw.ageMin)
              : null;
            const hrs = blendMultiModelHourly(hrsLists, {
              ...(pointEnsHrs ? { ensHrs: pointEnsHrs } : {}),
              ...(Array.isArray(multiBma) ? { bmaWeights: multiBma } : (Number.isFinite(bmaW2) ? { bmaWeightPrimary: +(1 - bmaW2).toFixed(3) } : {}))
            });
            const multiDay = blendMultiModelHourly(mdLists);
            return { hrs, multiDay, hrs1, hrs2, hrsLists, bmaW2, modelCount: hrsLists.length };
          }
          const blendOpts = {
            ...(pointEnsHrs ? { ensHrs: pointEnsHrs, replaceSecondaryFromIdx: 4 } : {}),
            ...(Number.isFinite(bmaW2) ? { bmaWeight2: bmaW2 } : {})
          };
          return {
            hrs: blendHourlyForecasts(hrs1, hrs2, blendOpts),
            multiDay: blendHourlyForecasts(mdLists[0] || [], mdLists[1] || []),
            hrs1, hrs2, hrsLists, bmaW2, modelCount: hrsLists.length
          };
        }
      }
      const rawHrs = parseOpenMeteoHourly12(omObj.hourly, lat, lon, ptTz, now, omObj.utc_offset_seconds, horizon);
      const blendOpts = pointEnsHrs ? { ensHrs: pointEnsHrs, replaceSecondaryFromIdx: 4 } : {};
      const hrs = pointEnsHrs ? blendHourlyForecasts(rawHrs, [], blendOpts) : rawHrs;
      const multiDay = parseOpenMeteoMultiDay(omObj.hourly, lat, lon, ptTz, now, omObj.utc_offset_seconds);
      return { hrs, multiDay, hrs1: rawHrs, hrs2: [], hrsLists: rawHrs.length ? [rawHrs] : [], bmaW2: null, modelCount: rawHrs.length ? 1 : 0 };
    };

    const summarizePoint = (pt, hrs, hereHrs = null) => {
      const distKm = pt.key === 'here' ? 0 : Math.round(computeDistanceKm(pos.lat, pos.lon, pt.lat, pt.lon));
      if (!hrs.length) {
        return {
          ...pt, distKm, unavailable: true, nowC: null, avg3h: null, min12: null, temp: null,
          maxPrecip3h: 0, maxWind3h: 0, etaHours: 0, arrivalTrend: 'steady', iceFogRisk: false,
          daylightArrival: false, hereAtEtaAvg3h: null
        };
      }
      // ETA-Adjusted Arrival Sky: score the 3-hour window AFTER winter driving ETA (65 km/h) instead of hours spent driving!
      const kmForDrive = Number.isFinite(pt.roadKm) ? pt.roadKm : distKm;
      const driveMin = (pt.key === 'here' || pt.isOcean) ? 0 : Math.round((kmForDrive / 65) * 60);
      const etaHours = (pt.key === 'here' || pt.isOcean) ? 0 : Math.min(3, Math.max(0, Math.round(driveMin / 60)));
      const winStart = Math.min(etaHours, Math.max(0, hrs.length - 1));
      const rawArrWin = hrs.slice(winStart, winStart + 3);
      const baseWin = rawArrWin.length ? rawArrWin : hrs.slice(-Math.min(3, hrs.length));
      // Dawn-arrival guard: if we are currently in darkness (or approaching dark right now) and the entire
      // post-ETA arrival window is already bright daytime, flag daylightArrival so we don't send drivers into sunrise.
      const darkArrWin = baseWin.filter(h => !h.isDay);
      const originDarkNow = Array.isArray(hereHrs) && hereHrs.length ? !hereHrs[0].isDay : !hrs[0].isDay;
      const daylightArrival = Boolean(pt.key !== 'here' && !pt.isOcean && etaHours >= 1 && originDarkNow && baseWin.length > 0 && darkArrWin.length === 0);
      const win = (pt.key !== 'here' && !pt.isOcean && darkArrWin.length > 0 && darkArrWin.length < baseWin.length) ? darkArrWin : baseWin;
      // Same-window origin cloud average at ETA so summarizeCompass advises waiting locally if home clears up by ETA
      let hereAtEtaAvg3h = null;
      if (pt.key !== 'here' && !pt.isOcean && etaHours >= 1 && Array.isArray(hereHrs) && hereHrs.length > winStart) {
        const hRaw = hereHrs.slice(winStart, winStart + 3);
        const hDark = (darkArrWin.length > 0 && darkArrWin.length < baseWin.length) ? hRaw.filter(h => !h.isDay) : hRaw;
        const hUse = hDark.length ? hDark : hRaw;
        if (hUse.length) {
          hereAtEtaAvg3h = Math.round(hUse.reduce((s, h) => s + h.block, 0) / hUse.length);
        }
      }
      const first12 = hrs.slice(0, 12);
      const avg3h = Math.round(win.reduce((s, h) => s + h.block, 0) / win.length);
      const nowC = hrs[0].block;
      const clearDelta = (100 - avg3h) - (100 - nowC);
      const arrivalTrend = etaHours >= 1
        ? (clearDelta >= 15 ? 'clearing' : (clearDelta <= -15 ? 'closing' : 'steady'))
        : 'steady';
      const maxPrecip3h = Math.max(...win.map(h => Number(h.precip || 0)));
      const maxWind3h = Math.max(...win.map(h => Number(h.windMs || 0)));
      const iceFogRisk = win.some(h => Boolean(h.iceFogRisk));
      // Return-trip weather check (+2h..+4h after arrival): warns drivers before heading out if storms build for the drive back
      const retStart = Math.min(hrs.length, winStart + 2);
      const retWin = (pt.key !== 'here' && !pt.isOcean && retStart < hrs.length) ? hrs.slice(retStart, retStart + 3) : [];
      const returnMaxWind = retWin.length ? Math.max(...retWin.map(h => Number(h.windMs || 0))) : 0;
      const returnMaxPrecip = retWin.length ? Math.max(...retWin.map(h => Number(h.precip || 0))) : 0;
      const returnMinTemp = retWin.length ? Math.min(...retWin.map(h => Number.isFinite(h.temp) ? h.temp : 5)) : 5;
      const arrivalHaz = maxWind3h >= 12 || (maxWind3h >= 9 && maxPrecip3h >= 0.2 && (win[0].temp ?? 5) <= 1.5);
      const returnHazard = Boolean(
        pt.key !== 'here' && !pt.isOcean && !arrivalHaz &&
        (returnMaxWind >= 12 || (returnMaxWind >= 9 && returnMaxPrecip >= 0.2 && returnMinTemp <= 1.5))
      );
      return {
        ...pt, distKm, unavailable: false, nowC, avg3h,
        min12: Math.min(...first12.map(h => h.block)), temp: win[0].temp, maxPrecip3h, maxWind3h,
        returnMaxWind, returnMaxPrecip, returnHazard,
        etaHours, arrivalTrend, iceFogRisk, daylightArrival, hereAtEtaAvg3h
      };
    };

    const dirHrsList = [];
    const metHereHrs = metList?.[0] ? parseMetNorwayHourly12(metList[0], pos.lat, pos.lon, out.resolvedTz, now, 24) : [];
    if (metHereHrs.length) {
      out.usedMet = !usedGlobalMetFallback; out.metOk = true;
      out.weatherSourceLabel = usedGlobalMetFallback ? 'Yr.no 全球備援' : 'Yr.no 官方';
      out.hereHrs = metHereHrs;
      let metMulti = parseMetNorwayMultiDay(metList[0], pos.lat, pos.lon, out.resolvedTz, now);
      const omHere = omList[0]?.hourly ? parseOmPoint(omList[0], pos.lat, pos.lon, out.resolvedTz, 24) : { hrs: [], multiDay: [] };
      if (omHere.hrs.length) {
        out.cloudConsensus = evaluateCloudConsensus(metHereHrs.slice(0, 12), omHere.hrs.slice(0, 12));
      }
      let dirMetarConfirmsEcmwf = false;
      let dirBmaWeight2 = null;
      if (omHere.hrs.length || (Array.isArray(ensHrs) && ensHrs.length)) {
        // Inverse-variance Bayesian Model Averaging (BMA) calibrated directly against live ground obs (METAR / SMHI / FMI):
        // smoothly shifts up to 0.85 toward whichever model matches actual overhead sky, relaxing to 50/50 + 51m ENS by +6h.
        const confirmGap = (metarRaw?.source === 'SMHI' || metarRaw?.source === 'FMI') ? 25 : 20;
        const nordicBmaIn = (metarRaw && activeStation && omHere.hrs.length)
          ? resolveBmaComparableInputs(metHereHrs[0], omHere.hrs[0], metarRaw)
          : null;
        dirMetarConfirmsEcmwf = Boolean(
          nordicBmaIn && activeStation.distKm <= 25 && (metarRaw.ageMin ?? 99) <= 60 &&
          (Math.abs(nordicBmaIn.obs - nordicBmaIn.m1) - Math.abs(nordicBmaIn.obs - nordicBmaIn.m2)) >= confirmGap
        );
        dirBmaWeight2 = nordicBmaIn
          ? computeAdaptiveBmaWeight(nordicBmaIn.m1, nordicBmaIn.m2, nordicBmaIn.obs, activeStation.distKm, metarRaw.ageMin)
          : null;
        out.bmaWeight2 = dirBmaWeight2;
        out.hereHrs = blendNordicHourlyForecasts(metHereHrs, omHere.hrs, { metarConfirmsEcmwf: dirMetarConfirmsEcmwf, ensHrs, bmaWeight2: dirBmaWeight2 });
      }
      // Backfill MET Norway's coarse 6h steps after +48h with hourly multi-model points so Night +2 gets true 1h resolution
      if (omHere.multiDay.length && metMulti.some(p => (p.stepHrs || 1) > 1)) {
        const fineMet = metMulti.filter(p => (p.stepHrs || 1) <= 1);
        const lastFineMs = fineMet.length ? fineMet[fineMet.length - 1].dtMs : -Infinity;
        const tailOm = omHere.multiDay.filter(p => Number.isFinite(p?.dtMs) && p.dtMs > lastFineMs + 30 * 60000);
        if (tailOm.length) metMulti = [...fineMet, ...tailOm];
      }
      // Sync all 24h blended cloud/clear values into multiDayPts so Tonight's 3-Night Outlook matches the 24h chart
      if (metMulti.length && out.hereHrs.length) {
        const blendedPts = out.hereHrs.filter(h => Number.isFinite(h?.dtMs));
        metMulti = metMulti.map(p => {
          const m = blendedPts.find(h => Math.abs(h.dtMs - p.dtMs) <= 15 * 60000);
          return m ? { ...p, block: m.block, clear: m.clear } : p;
        });
      }
      out.multiDayPts = metMulti;
      pts.forEach((pt, i) => {
        let hrs = i === 0
          ? out.hereHrs
          : (metList[i] ? parseMetNorwayHourly12(metList[i], pt.lat, pt.lon, out.resolvedTz, now, 12) : []);
        const omPtHrs = (i > 0 && omList[i]?.hourly)
          ? parseOmPoint(omList[i], pt.lat, pt.lon, omList[i].timezone || out.resolvedTz, 12).hrs
          : [];
        if (i > 0 && hrs.length && omPtHrs.length && (dirMetarConfirmsEcmwf || (Number.isFinite(dirBmaWeight2) && dirBmaWeight2 > 0.55))) {
          // Parity guard: when local live obs proved MEPS missed a regional stratus deck, apply ECMWF/UKMO/ICON BMA parity
          // to surrounding corridor points so the radar never sends drivers into the exact same overcast deck.
          const corridorBma = Number.isFinite(dirBmaWeight2) ? Math.min(0.65, dirBmaWeight2) : 0.50;
          hrs = blendNordicHourlyForecasts(hrs, omPtHrs, { metarConfirmsEcmwf: true, bmaWeight2: corridorBma });
        } else if (!hrs.length && omPtHrs.length) {
          hrs = omPtHrs;
        }
        dirHrsList.push(hrs);
        out.dirResults.push(summarizePoint(pt, hrs, out.hereHrs));
      });
    } else if (omList[0]?.hourly) {
      const p0 = parseOmPoint(omList[0], pos.lat, pos.lon, out.resolvedTz, 24, ensHrs, true);
      if (p0.hrs.length) {
        out.metOk = true;
        out.bmaWeight2 = p0.bmaW2;
        out.weatherSourceLabel = p0.modelCount >= 3
          ? 'ECMWF+UKMO+ICON'
          : (p0.hrs1.length && p0.hrs2.length
              ? 'Open-Meteo+ECMWF'
              : (inNordic ? 'ECMWF' : 'Open-Meteo'));
        out.hereHrs = p0.hrs;
        // Sync all 24h ensemble-blended cloud/clear values into multiDayPts for Tonight 3-Night parity
        let gMulti = p0.multiDay;
        if (gMulti.length) {
          const blendedPts = out.hereHrs.filter(h => Number.isFinite(h?.dtMs));
          gMulti = gMulti.map(p => {
            const m = blendedPts.find(h => Math.abs(h.dtMs - p.dtMs) <= 15 * 60000);
            return m ? { ...p, block: m.block, clear: m.clear } : p;
          });
        }
        out.multiDayPts = gMulti;
        if (Array.isArray(p0.hrsLists) && p0.hrsLists.length >= 2) {
          out.cloudConsensus = evaluateMultiModelConsensus(p0.hrsLists.map(l => l.slice(0, 12)));
        } else if (p0.hrs1.length && p0.hrs2.length) {
          out.cloudConsensus = evaluateCloudConsensus(p0.hrs1.slice(0, 12), p0.hrs2.slice(0, 12));
        }
        pts.forEach((pt, i) => {
          const ptTz = omList[i]?.timezone || out.resolvedTz;
          const hrs = i === 0 ? p0.hrs : parseOmPoint(omList[i], pt.lat, pt.lon, ptTz, 12).hrs;
          dirHrsList.push(hrs);
          out.dirResults.push(summarizePoint(pt, hrs, out.hereHrs));
        });
      }
    }

    // Causal Optimal Interpolation + Front-Gated 6h Running Bias with live ground ceilometer (METAR / SMHI / FMI, +0h..+6h + smooth +7/+8h handoff)
    if (metarRaw && activeStation && out.hereHrs.length) {
      let runningBias6h = Number.isFinite(metarRaw.runningBias6h) ? metarRaw.runningBias6h : null;
      // Same-model guard: never subtract Open-Meteo 6h error from MET Norway 2.5km MEPS primary forecasts
      // unless BMA has shifted majority weight (>=0.65) onto Open-Meteo.
      const allowOmRunningBias = !out.usedMet || (Number.isFinite(out.bmaWeight2) && out.bmaWeight2 >= 0.65);
      if (allowOmRunningBias && runningBias6h === null && Array.isArray(metarRaw.history6h) && metarRaw.history6h.length >= 2 && omList[0]?.hourly) {
        let pastNwpHrs = [];
        if (activeOmModels && activeOmModels.length >= 2) {
          const pastLists = activeOmModels
            .map(m => extractOpenMeteoModelHourly(omList[0].hourly, m))
            .filter(Boolean)
            .map(h => parseOpenMeteoPastHourly(h, now, omList[0].utc_offset_seconds, 6))
            .filter(a => a.length > 0);
          if (pastLists.length >= 2) {
            const byBucket = new Map();
            for (const list of pastLists) {
              for (const h of list) {
                const bk = Math.round(h.dtMs / 3600000);
                if (!byBucket.has(bk)) byBucket.set(bk, []);
                byBucket.get(bk).push(h);
              }
            }
            pastNwpHrs = [...byBucket.entries()].sort((a, b) => a[0] - b[0]).map(([, arr]) => {
              const block = Math.round(arr.reduce((s, x) => s + x.block, 0) / arr.length);
              const avgOpt = (k) => {
                const vs = arr.map(x => x[k]).filter(v => Number.isFinite(v));
                return vs.length ? Math.round(vs.reduce((a, b) => a + b, 0) / vs.length) : null;
              };
              return {
                dtMs: arr[0].dtMs, block, clear: 100 - block,
                cloudLow: avgOpt('cloudLow'), cloudMid: avgOpt('cloudMid'), cloudHigh: avgOpt('cloudHigh'),
                precip: Math.max(...arr.map(x => x.precip || 0))
              };
            });
          } else {
            pastNwpHrs = pastLists[0] || [];
          }
        } else {
          pastNwpHrs = parseOpenMeteoPastHourly(omList[0].hourly, now, omList[0].utc_offset_seconds, 6);
        }
        runningBias6h = matchStationHistory6hToNwp(metarRaw.history6h, pastNwpHrs);
      }
      const metarForFusion = Number.isFinite(runningBias6h) ? { ...metarRaw, runningBias6h } : metarRaw;
      const fusion = assimilateMetarNowcast(out.hereHrs, metarForFusion, activeStation.distKm);
      if (fusion.applied) {
        out.hereHrs = fusion.hours;
        out.metarObs = { ...metarForFusion, name: activeStation.name, distKm: activeStation.distKm };
        out.metarFusion = fusion;
        // Keep Tonight's multiDayPts synced with station-fused +0..8h cloud values
        if (out.multiDayPts.length) {
          const fusedHead = out.hereHrs.slice(0, 9).filter(h => Number.isFinite(h?.dtMs));
          out.multiDayPts = out.multiDayPts.map(p => {
            const m = fusedHead.find(h => Math.abs(h.dtMs - p.dtMs) <= 15 * 60000);
            return m ? { ...p, block: m.block, clear: m.clear } : p;
          });
        }
        if (out.dirResults[0]) {
          out.dirResults[0] = summarizePoint(pts[0], out.hereHrs, out.hereHrs);
        }
        // Only apply ground station OI to same-basin corridors (<=20 km); never smear coastal stratus across fjord rain shadows
        for (let i = 1; i < pts.length; i++) {
          if (!dirHrsList[i]?.length || pts[i]?.isOcean) continue;
          const dMetar = computeDistanceKm(pts[i].lat, pts[i].lon, activeStation.lat, activeStation.lon);
          if (Number.isFinite(dMetar) && dMetar <= 20) {
            const cFus = assimilateMetarNowcast(dirHrsList[i], metarForFusion, dMetar);
            if (cFus.applied) {
              dirHrsList[i] = cFus.hours;
              out.dirResults[i] = summarizePoint(pts[i], cFus.hours, out.hereHrs);
              continue;
            }
          }
          // Re-sync hereAtEtaAvg3h against the METAR-updated origin forecast
          out.dirResults[i] = summarizePoint(pts[i], dirHrsList[i], out.hereHrs);
        }
      }
    }

    // Live GPS nowcast refinement: 5-min Nordic Doppler radar (rain/snow squalls + surface temp/wind)
    // and global 15-min Open-Meteo `current` (for remote GPS locations outside fresh local weather-station range)
    if (out.hereHrs.length) {
      const omCurrent = omList[0] ? parseOpenMeteoCurrent(omList[0], now.getTime()) : null;
      const hasFreshMetar = Boolean(out.metarObs && out.metarFusion?.applied && (out.metarObs.distKm ?? 99) <= 25 && (out.metarObs.ageMin ?? 99) <= 60);
      const gpsNow = assimilateLiveGpsNowcast(out.hereHrs, {
        radarNowcast,
        omCurrent,
        hasFreshMetar,
        usedMet: out.usedMet
      });
      if (gpsNow.applied) {
        out.hereHrs = gpsNow.hours;
        out.nowcastObs = {
          source: gpsNow.source,
          radarActive: gpsNow.radarActive,
          precipRate: radarNowcast?.precipRate ?? omCurrent?.precip ?? 0,
          ageMin: radarNowcast?.ageMin ?? omCurrent?.ageMin ?? 0
        };
        if (out.dirResults[0]) {
          out.dirResults[0] = summarizePoint(pts[0], out.hereHrs, out.hereHrs);
        }
        for (let i = 1; i < pts.length; i++) {
          if (dirHrsList[i]?.length && out.dirResults[i]) {
            out.dirResults[i] = summarizePoint(pts[i], dirHrsList[i], out.hereHrs);
          }
        }
        if (out.multiDayPts.length && Number.isFinite(out.hereHrs[0]?.dtMs)) {
          const h0 = out.hereHrs[0];
          out.multiDayPts = out.multiDayPts.map(p => (
            Math.abs(p.dtMs - h0.dtMs) <= 15 * 60000 ? { ...p, block: h0.block, clear: h0.clear } : p
          ));
        }
      }
    }
  } catch {}
  return out;
}

/**
 * Zero-Wipeout Partial-Outage Continuity Merge:
 * When Weather succeeds but NOAA temporarily fails (SWPC 503 or 1-bar cellular timeout),
 * preserves valid recent space-weather telemetry (<= maxAgeMs, default 90m) from memory or SWR cache
 * while honestly keeping noaaOk=false and updating noaaLagMin to elapsed minutes — preventing a fake 0 score mid-storm!
 */
export function mergePartialOutageNoaa(freshNoaa, fallbackState, nowMs = Date.now(), maxAgeMs = 90 * 60 * 1000) {
  if (!freshNoaa || freshNoaa.noaaOk) return freshNoaa;
  if (!fallbackState || typeof fallbackState !== 'object') return freshNoaa;
  const fbTs = fallbackState.fetchedAt instanceof Date
    ? fallbackState.fetchedAt.getTime()
    : (Number.isFinite(fallbackState.ts) ? fallbackState.ts : Number(fallbackState.fetchedAt));
  if (!Number.isFinite(fbTs) || (nowMs - fbTs) > maxAgeMs || (nowMs - fbTs) < -5 * 60 * 1000) {
    return freshNoaa;
  }
  const hasUsableNoaa = Boolean(
    Number.isFinite(fallbackState.kp) ||
    Number.isFinite(fallbackState.bz) ||
    (Array.isArray(fallbackState.magSeries) && fallbackState.magSeries.length > 0) ||
    Number.isFinite(fallbackState.ovation)
  );
  if (!hasUsableNoaa) return freshNoaa;
  const ageMin = Math.max(1, Math.round((nowMs - fbTs) / 60000));
  const baseLag = Number.isFinite(fallbackState.noaaLagMin) ? fallbackState.noaaLagMin : 0;
  return {
    ...freshNoaa,
    magSeries: (freshNoaa.magSeries?.length ? freshNoaa.magSeries : fallbackState.magSeries) || [],
    windSeries: (freshNoaa.windSeries?.length ? freshNoaa.windSeries : fallbackState.windSeries) || [],
    kpForecast: (freshNoaa.kpForecast?.length ? freshNoaa.kpForecast : fallbackState.kpForecast) || [],
    bz: freshNoaa.bz ?? fallbackState.bz ?? null,
    speed: freshNoaa.speed ?? fallbackState.speed ?? null,
    kp: freshNoaa.kp ?? fallbackState.kp ?? null,
    ovation: freshNoaa.ovation ?? fallbackState.ovation ?? null,
    hpiGw: freshNoaa.hpiGw ?? fallbackState.hpiGw ?? null,
    goesSub: freshNoaa.goesSub || fallbackState.goesSub || null,
    fmiMag: freshNoaa.fmiMag || fallbackState.fmiMag || null,
    noaaScales: freshNoaa.noaaScales || fallbackState.noaaScales || null,
    geo1h: freshNoaa.geo1h || fallbackState.geo1h || (Number.isFinite(fallbackState.predKp1h) ? { nowPredKp: fallbackState.predKp1h, predKp1h: fallbackState.predKp1h } : null),
    noaaAlert: freshNoaa.noaaAlert || fallbackState.noaaAlert || null,
    kyotoDst: freshNoaa.kyotoDst || fallbackState.kyotoDst || null,
    geoDst1h: freshNoaa.geoDst1h || fallbackState.geoDst1h || null,
    enlilForecast: freshNoaa.enlilForecast || fallbackState.enlilForecast || null,
    noaaOk: false,
    noaaStaleFallback: true,
    noaaLagMin: Math.max(ageMin, baseLag + ageMin)
  };
}

/**
 * Pure forecast assembler: combines live NOAA telemetry & Weather bundle into
 * NOW score, +ETA forward score, 24h scored hours, and 3-Night Outlook.
 */
export function computeLiveSnapshot({ pos, now, noaa, wx, moon = null }) {
  const {
    magSeries = [], windSeries = [], kpForecast = [], bz = null, speed = null, kp = null,
    ovation = null, hpiGw = null, goesSub = null, fmiMag = null, noaaScales = null, geo1h = null,
    noaaAlert = null, kyotoDst = null, geoDst1h = null, propSw = null, enlilForecast = null,
    noaaOk = false, noaaLagMin = null
  } = noaa || {};
  const {
    hereHrs = [], multiDayPts = [], dirResults = [], weatherSourceLabel = '氣象',
    usedMet = false, cloudConsensus = null, metarObs = null, metarFusion = null,
    nowcastObs = null, ensMeta = null, bmaWeight2 = null
  } = wx || {};
  const nowMs = now.getTime();
  const moonObj = moon || getMoonState(now, pos.lat, pos.lon);
  const bal = computeBallisticCoupling(magSeries, windSeries.length ? windSeries : speed, nowMs, propSw?.etaMin ?? null);
  const c0 = Number.isFinite(hereHrs[0]?.block) ? hereHrs[0].block : 100;
  const sunAltNow = computeSolarElevation(now, pos.lat, pos.lon);
  const mltNow = computeMLT(now, pos.lat, pos.lon);
  const predKp1h = geo1h?.maxNext60Kp ?? null;
  const effectiveDst = resolveEffectiveDst(kyotoDst, geoDst1h);
  const effSubstormJump = Math.max(goesSub ? goesSub.jumpNt : 0, fmiMag?.groundSubstormJumpNt || 0);
  const substormPhase = computeSubstormPhase({ bal, goesSub, fmiMag, geoDst1h, kyotoDst });

  const nowSpeedEff = Number.isFinite(bal.nowSpeed) ? bal.nowSpeed : speed;
  const scored12 = scoreHourlyForecast12(hereHrs, {
    lat: pos.lat, lon: pos.lon,
    kpForecast, fallbackKp: kp ?? 0, ovation, hpiGw,
    bz: bal.nowBz ?? bz, nextBz: bal.nextBz, speed: nowSpeedEff,
    newell: bal.nowNewell, nextNewell: bal.nextNewell,
    predKp1h, preconditionedNewell60: bal.avgNewell60,
    nextPreconditionedNewell60: bal.nextAvgNewell60 ?? bal.avgNewell60,
    preconditionedNewell360: bal.avgNewell360 ?? null,
    nextPreconditionedNewell360: bal.nextAvgNewell360 ?? bal.avgNewell360 ?? null,
    preconditionedNewell720: bal.avgNewell720 ?? null,
    nextPreconditionedNewell720: bal.nextAvgNewell720 ?? bal.avgNewell720 ?? null,
    sigmaB: bal.nowSigmaB ?? 0,
    nextSigmaB: bal.nextSigmaB ?? bal.nowSigmaB ?? 0,
    substormJumpNt: effSubstormJump,
    pdyn: bal.nowPdyn, nextPdyn: bal.pdyn,
    shockJumpNpa: bal.nowShockJumpNpa, nextShockJumpNpa: bal.shockJumpNpa,
    dst: effectiveDst.dstNow, nextDst: effectiveDst.dstNext,
    estDstStar: bal.nowDstStarL1 ?? null,
    nextEstDstStar: bal.nextDstStarL1 ?? bal.nowDstStarL1 ?? null,
    nowOverride: { sunAlt: sunAltNow, moon: moonObj, mlt: mltNow }
  });
  const bestDark = scored12.bestTonight || scored12.bestAurora || findBestDarkWindow(hereHrs);
  const selectedHourIdx = bestDark
    ? Math.max(0, scored12.hours.findIndex(h => (Number.isFinite(bestDark.dtMs) && Number.isFinite(h.dtMs)) ? h.dtMs === bestDark.dtMs : h.time === bestDark.time))
    : 0;

  // NOW score uses Earth-arriving window + overhead FMI/GOES substorm + resolved Kyoto/MHD Dst (with pure-L1 Dst* fallback)
  const sc = computeAuroraScore({
    lat: pos.lat, lon: pos.lon,
    cloudNow: c0, sunAlt: sunAltNow,
    bz: bal.nowBz ?? bz, speed: nowSpeedEff, kp, ovation,
    hpiGw, substormJumpNt: effSubstormJump,
    pdyn: bal.nowPdyn, shockJumpNpa: bal.nowShockJumpNpa,
    newell: bal.nowNewell, preconditionedNewell60: bal.avgNewell60,
    preconditionedNewell360: bal.avgNewell360 ?? null,
    preconditionedNewell720: bal.avgNewell720 ?? null,
    sigmaB: bal.nowSigmaB ?? 0,
    dst: effectiveDst.dstNow,
    estDstStar: bal.nowDstStarL1 ?? null,
    mlt: mltNow, effMoonPct: moonObj.effMoonPct
  });

  // +ETA Forward score uses incoming L1 wind, symmetric Geospace 1h MHD blend, forward MHD Dst, and nearest cloud hour
  const nextDt = new Date(nowMs + bal.etaMin * 60000);
  const nextTargetMs = nextDt.getTime();
  let nextHourIdx = 0;
  let bestDtDiff = Infinity;
  for (let i = 0; i < hereHrs.length; i++) {
    const dtMs = hereHrs[i]?.dtMs;
    if (!Number.isFinite(dtMs)) continue;
    const d = Math.abs(dtMs - nextTargetMs);
    if (d < bestDtDiff) { bestDtDiff = d; nextHourIdx = i; }
  }
  const cNext = hereHrs[nextHourIdx] ? hereHrs[nextHourIdx].block : c0;
  const moonNext = getMoonState(nextDt, pos.lat, pos.lon);
  const mltNext = computeMLT(nextDt, pos.lat, pos.lon);
  const baseKpNext = lookupForecastKp(kpForecast, nextDt, kp ?? 0);
  const surgeNext = (Number.isFinite(bal.nextBz) && bal.nextBz <= -5) || bal.shockActive;
  const kpNext = Number.isFinite(predKp1h)
    ? (surgeNext ? Math.max(baseKpNext, predKp1h) : +(0.70 * predKp1h + 0.30 * baseKpNext).toFixed(2))
    : baseKpNext;
  const absMagNext = Math.abs(computeGeomagneticLat(pos.lat, pos.lon));
  const neededKpNext = requiredKpForMagLat(absMagNext + 2.0 * Math.cos((mltNext - 0.5) * Math.PI / 12));
  const estOvNext = neededKpNext > 1.5
    ? Math.max(0, Math.min(95, (kpNext - neededKpNext + 1.5) * 18))
    : Math.min(95, kpNext * 15);
  const ovNext = ovation !== null ? Math.round(0.65 * ovation + 0.35 * estOvNext) : null;

  const scNext = computeAuroraScore({
    lat: pos.lat, lon: pos.lon,
    cloudNow: cNext, sunAlt: computeSolarElevation(nextDt, pos.lat, pos.lon),
    bz: bal.nextBz ?? bz, speed, kp: kpNext, ovation: ovNext,
    hpiGw, substormJumpNt: Math.round(effSubstormJump * 0.5),
    pdyn: bal.pdyn, shockJumpNpa: bal.shockJumpNpa,
    newell: bal.nextNewell, preconditionedNewell60: bal.nextAvgNewell60 ?? bal.avgNewell60,
    preconditionedNewell360: bal.nextAvgNewell360 ?? bal.avgNewell360 ?? null,
    preconditionedNewell720: bal.nextAvgNewell720 ?? bal.avgNewell720 ?? null,
    sigmaB: bal.nextSigmaB ?? bal.nowSigmaB ?? 0,
    dst: effectiveDst.dstNext,
    estDstStar: bal.nextDstStarL1 ?? bal.nowDstStarL1 ?? null,
    mlt: mltNext, effMoonPct: moonNext.effMoonPct
  });

  const nights3 = summarize3NightOutlook({
    cloudPoints: multiDayPts, kpForecast, currentKp: kp,
    lat: pos.lat, lon: pos.lon, timeZone: pos.tz, nowDate: now,
    enlilForecast, chartHours: scored12.hours
  });

  return {
    scoredHours: scored12.hours,
    bestAurora: scored12.bestAurora,
    selectedHourIdx,
    renderState: {
      pos, magSeries, chartSeries: magSeries.slice(-120), speed, bz, kp, ovation, hpiGw, goesSub, fmiMag, substormPhase,
      noaaScales, noaaAlert, kyotoDst, geoDst1h, effectiveDst, enlilForecast, predKp1h, bal, noaaOk, noaaLagMin,
      hereHrs, dirResults, weatherSourceLabel, usedMet, cloudConsensus, metarObs, metarFusion,
      nowcastObs, ensMeta, bmaWeight2, sunAltNow, mltNow, moon: moonObj, sc, scNext,
      bestDark, nights3, multiDayPts, kpForecast, fetchedAt: now
    }
  };
}

/** Bilingual reverse-geocoding helper (prefers English locality to avoid Simplified Chinese leaks) */
export async function reverseGeocodeBilingual(lat, lon) {
  try {
    const [zhRes, enRes] = await Promise.all([
      fetchWithTimeout(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=zh-Hant`, { timeoutMs: 4500 }).catch(() => null),
      fetchWithTimeout(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`, { timeoutMs: 4500 }).catch(() => null)
    ]);
    const zhJson = await safeJson(zhRes);
    const enJson = await safeJson(enRes);
    const zhName = (zhJson || enJson) ? formatReverseGeo(zhJson || enJson, 'zh', enJson) : null;
    const enName = enJson ? formatReverseGeo(enJson, 'en') : null;
    return { zhName, enName };
  } catch {
    return { zhName: null, enName: null };
  }
}

export async function reverseGeocodeSingle(lat, lon, lang) {
  try {
    const code = (typeof lang === 'string' && lang.trim()) ? lang.trim() : 'zh';
    if (code === 'en') {
      const res = await fetchWithTimeout(
        `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`,
        { timeoutMs: 4000 }
      );
      const enJson = await safeJson(res);
      return enJson ? formatReverseGeo(enJson, 'en') : null;
    }
    if (code === 'ja' || code === 'ko' || code === 'zh-Hans') {
      const bcp = code === 'zh-Hans' ? 'zh-Hans' : code;
      const [locRes, enRes] = await Promise.all([
        fetchWithTimeout(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=${bcp}`, { timeoutMs: 4000 }).catch(() => null),
        fetchWithTimeout(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`, { timeoutMs: 4000 }).catch(() => null)
      ]);
      const locJson = await safeJson(locRes);
      const enJson = await safeJson(enRes);
      return (locJson || enJson) ? formatReverseGeo(locJson || enJson, code, enJson) : null;
    }
    const { zhName } = await reverseGeocodeBilingual(lat, lon);
    return zhName;
  } catch {
    return null;
  }
}

const NON_LATIN_RE = /[\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/;

/** Search up to 5 deduplicated candidate cities by multi-script (ZH/JA/KO) alias or Latin spelling via Open-Meteo geocoding */
export async function geocodeCityCandidates(rawQuery, maxCount = 5) {
  const qNorm = normalizeChineseCityQuery(rawQuery);
  if (!qNorm) return [];
  const count = Math.max(1, Math.min(8, maxCount));
  const queryLang = /[\u3040-\u30FF]/.test(qNorm)
    ? 'ja'
    : (/[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/.test(qNorm)
        ? 'ko'
        : (hasCjkChars(qNorm) ? 'zh' : 'en'));
  let r = await fetchWithTimeout(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(qNorm)}&count=${count}&language=${queryLang}`,
    { timeoutMs: 4500 }
  );
  let d = await safeJson(r);
  if (!d?.results?.length && queryLang === 'zh') {
    const qSimp = toSimplifiedPlace(qNorm);
    if (qSimp && qSimp !== qNorm) {
      r = await fetchWithTimeout(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(qSimp)}&count=${count}&language=zh`,
        { timeoutMs: 4500 }
      );
      d = await safeJson(r);
    }
  }
  if (!d?.results?.length && queryLang !== 'en') {
    r = await fetchWithTimeout(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(qNorm)}&count=${count}&language=en`,
      { timeoutMs: 4500 }
    );
    d = await safeJson(r);
  }
  if (!Array.isArray(d?.results) || !d.results.length) return [];
  const out = [];
  for (const g of d.results) {
    if (!Number.isFinite(g?.latitude) || !Number.isFinite(g?.longitude)) continue;
    // Deduplicate near-identical geocoder hits within 15 km
    if (out.some(p => computeDistanceKm(p.lat, p.lon, g.latitude, g.longitude) < 15)) continue;
    const matched = matchKnownCity(g.latitude, g.longitude);
    const countryZh = traditionalRegionName(g.country_code, g.country || '');
    const placeZh = queryLang === 'zh' ? toTraditionalPlace(g.name) : g.name;
    const fallbackZh = (countryZh && countryZh !== placeZh) ? `${countryZh} · ${placeZh}` : placeZh;
    const fallbackEn = (g.country && g.country !== g.name) ? `${g.country} · ${g.name}` : g.name;
    out.push({
      name: matched ? matched.zh : fallbackZh,
      nameEn: matched ? matched.en : (NON_LATIN_RE.test(fallbackEn) ? `${g.latitude.toFixed(2)}°, ${g.longitude.toFixed(2)}°` : fallbackEn),
      ...(!matched && queryLang === 'ja' ? { nameJa: fallbackEn } : {}),
      ...(!matched && queryLang === 'ko' ? { nameKo: fallbackEn } : {}),
      admin1: g.admin1 || '',
      country: g.country || '',
      countryCode: g.country_code || '',
      countryZh: countryZh || g.country || '',
      lat: g.latitude,
      lon: g.longitude,
      tz: g.timezone || matched?.tz || 'UTC',
      mode: 'manual',
      accuracy: null
    });
    if (out.length >= count) break;
  }
  return out;
}
