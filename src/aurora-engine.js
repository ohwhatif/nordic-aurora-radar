/**
 * Aurora Radar — Pure Scientific, Astronomical & Space-Weather Engine Facade
 *
 * Zero DOM dependencies, zero side effects. Re-exports the complete deterministic
 * public API from four strictly acyclic domain modules:
 *   1. aurora-physics.js        — Astronomy, cloud optics, magnetospheric coupling, skyglow & scorer
 *   2. space-weather-parsers.js — NOAA SWPC L1/Kp/OVATION/scales/alerts/ENLIL parsers
 *   3. weather-assimilation.js  — Multi-model NWP, METAR OI/BMA & FMI/USGS/AWUK/INTERMAGNET mags
 *   4. verdict-copy.js          — Score explanations, 24h/3-night summaries & compass decisions
 */

export const ENGINE_VERSION = 'v109';

export {
  TERMS, term, SUPPORTED_LOCALES, LOCALE_META, normalizeLang, resolveLang
} from './glossary.js';
export { HORIZON_LOWER_BOUNDS } from './horizon-data.js';
export {
  METAR_STATIONS, URBAN_GLARE_CENTERS,
  NORDIC_CORRIDORS, GLOBAL_CORRIDORS, EXTENDED_CORRIDORS, KNOWN_CITIES, INTERMAGNET_MAG_STATIONS
} from './geo-catalog.js';

export * from './aurora-physics.js';
export * from './space-weather-parsers.js';
export * from './weather-assimilation.js';
export * from './verdict-copy.js';
