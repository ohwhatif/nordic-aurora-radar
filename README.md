# Nordic Aurora Radar｜極光即時雷達

[![Live App (EN)](https://img.shields.io/badge/Live%20App-English-34f0b0?style=flat-square)](https://ohwhatif.com/nordic-aurora-radar/?lang=en)
[![Live App (繁體中文)](https://img.shields.io/badge/線上版-繁體中文-66bdff?style=flat-square)](https://ohwhatif.com/nordic-aurora-radar/?lang=zh)
[![Live 30d Verification](https://img.shields.io/badge/Daily%20Verification-METAR%20%2B%20GFZ%20Hp30-fbbf24?style=flat-square)](https://ohwhatif.com/nordic-aurora-radar/verification/)
[![License: MIT](https://img.shields.io/badge/License-MIT-a855f7?style=flat-square)](LICENSE)

Real-time Nordic & global aurora radar fusing **MET Norway (Yr.no)** 2.5 km layered clouds, **14 live NOAA SWPC** space-weather feeds, **FMI Nordic & USGS North America** real-time ground magnetometers, **Copernicus GLO-30** satellite mountain-ridge horizon lower bounds, daily automated **METAR laser-ceilometer + GFZ Hp30** verification, and an **ETA arrival-time 360° winter-road clear-sky radar** — zero build step, zero cookies, 100% client-side.

整合挪威官方 **Yr.no** 2.5 km 分層雲量、**14 項美國 NOAA 即時太空天氣衛星**、**北歐 FMI 與北美 USGS 即時地面磁力儀**、歐洲太空總署 **Copernicus GLO-30** 衛星遠山遮蔽下界、每日自動 **9 站 METAR 雷射測雲儀＋GFZ Hp30 驗證頁**，以及計算**抵達時（ETA）晴空率**的 360° 冬季實路雷達；零後端、零廣告、零 Cookie，支援紅光夜視與無訊號峽灣離線求生。

- **English**: https://ohwhatif.com/nordic-aurora-radar/?lang=en
- **繁體中文**: https://ohwhatif.com/nordic-aurora-radar/?lang=zh
- **Live Daily 30-Day Verification**: https://ohwhatif.com/nordic-aurora-radar/verification/
- **More Free Tools (OhWhatIf Studio)**: https://ohwhatif.com/
- **Field Report / Feedback**: hello@ohwhatif.com · https://github.com/ohwhatif/nordic-aurora-radar/issues/new/choose

## Key Features｜主要功能

- **0–99 Viewing Score & Pure IGRF-14 Apex-110 Physics**：Fuses layered low/mid/high cloud optics, MET Norway `2.5 km` primary clouds + ECMWF 51-member ensemble + Adaptive BMA calibrated against live ground sky sensors (**METAR / SMHI / FMI** `≤ 55 km`), pure **IGRF-14 (n=1..13) Modified Apex-110** geomagnetic latitude, and NASA JPL DE441-verified (`0.004°` MAE) twilight/moonlight physics.
- **Live Solar Wind + Dual-Continent Ground Magnetometers**：14 NOAA SWPC feeds (1-min L1 magnetometer/plasma, ballistic Earth-arrival timeline, Newell coupling, 60-min magnetotail preconditioning, Geospace 1h MHD Kp/Dst, GOES-18/19, Kyoto Dst, WSA-ENLIL) plus live **FMI Nordic** and **USGS North America** (`0.8m` lag) ground magnetometer substorm detection.
- **ETA Arrival-Time 360° Clear-Sky Radar & Satellite Ridge Masks**：Scores the **3-hour window AFTER winter driving ETA** (preventing closing-cloud traps), includes mid-drive anti-whiplash stability, flags local ice-fog/gale/snow hazards, checks azimuthal city light-dome escape, and shows precomputed **Copernicus GLO-30** mountain-ridge horizon lower bounds across **26 global hubs (112 curated points)**.
- **Sky & Maps (觀測地圖)**：Region-aware live cameras (**Nordic**: UiT, IRF, SGO, KHO, FMI mag; **Iceland**: 3 official Vegagerðin road/sky cams; **North America**: UAF Poker Flat, AuroraMAX), Windy 3-layer switcher (`All clouds / Low clouds / Satellite IR`), and NOAA OVATION 30-min forecast.
- **Field-Ready PWA, Fjord Offline Survival & Daily Self-Verification**：18h offline cache with `150 km` dead-zone fallback & live hour-pointer advance, zero-leak scotopic red-light mode, shareable PNG forecast cards, 5-city batched Trip Compare, 15 live bilingual SEO destination pages (`/spots/`), and a transparent daily GitHub Actions verification scorecard (`/verification/`).

## Architecture｜專案結構

Zero build tools, zero npm runtime dependencies (native ES modules):

- `index.html` / `styles.css` / `sw.js` — Atomic versioned PWA shell, strict CSP & scotopic red-light theme
- `src/aurora-engine.js` / `src/horizon-data.js` — Pure physics (IGRF-14 Apex-110, JPL DE441, Newell coupling, layered clouds, FMI/USGS magnetometers, Copernicus GLO-30 horizon lower bounds)
- `src/charts.js` / `src/share-card.js` — Pure SVG visualizations & Retina 4:5 PNG forecast card generator
- `src/data-client.js` / `src/storage.js` / `src/i18n.js` / `src/copy-formatters.js` / `src/app.js` — Live transport, 150 km offline fjord recovery, bilingual copy contract & UI controller
- `verification/` & `spots/` — Public live 30-day instrument verification scorecard (**24 global aurora-belt airports** + 30d GFZ Hp30) + 15 live bilingual destination pages
- `tests/` — `115` automated unit/integration tests, `20` copy/semantic invariants (`37,314` checks), **734 real independent 30-year NASA OMNI2 geomagnetic storms** (1996–2025, 3 Solar Cycles) + `72` multi-hazard traps + `22` JPL DE441 benchmark, **100,000**-sweep demand-weighted field utility & `3,151`-step safety journey/ledger replay gate, **Gate 10 MiroFish** 1,000-agent crowd regression, **Gate 11 Governance/Dead-Code/Immutable-Judge Guard**, `27` multi-font UI QA cases, `27` real-app headless Chrome E2E scenarios, and pixel-level Red-Mode RGB guards

## Independent Multi-Year Validation & Known Caveats｜跨太陽週期盲測驗證與限制

Nordic Aurora Radar uses a **physically constrained, DEV-calibrated operational model** evaluated single-shot on an **untouched 10-year solar-cycle vault (`2014–2023`, `N = 86,718`h)** and **true initialized NWP runs (`N = 9,711`h)**. Full methodology, literature baselines (OVATION-4h, Burton/OBM ODE, 5-Feature Ridge GLM), **7-day block bootstrap CIs, Diebold–Mariano tests, PR-AUC under class imbalance, known regressions, and rejected hypotheses** are published transparently in **[VALIDATION.md](VALIDATION.md)** and live at **[/verification/](https://ohwhatif.com/nordic-aurora-radar/verification/)**:

- **Astronomy (JPL Horizons DE441, 22 checkpoints)**: Solar elevation max error **`0.006°`** (`MAE 0.004°`); lunar elevation max **`0.74°`** (`MAE 0.298°`); lunar illumination max **`1.16%`** (`MAE 0.399%`).
- **Geomagnetic Coordinates (`computeGeomagneticLat` vs AACGMv2, N=14,122 Aurorasaurus coords, 94.7% NA/EU)**: MAE reduced `2.88° → 0.236°` (`NA 0.250°`, `EU 0.212°`, `Nordics 0.151°`, `SH 0.222°`; `|lat| ≥ 58°` MAE `0.144°`). *Caveat*: low-latitude `|lat| < 30°` max error reaches `10.98°`.
- **Space Weather — Untouched 10-Year NASA OMNI2 (`2014–2023`, `N = 86,718`h, Pure-L1 Inputs Only, Zero Kp/Dst)**:
  - `AE ≥ 300 nT`: **ROC `0.9483`** / **PR `0.8129`** / HSS `0.683` (beats OVATION-4h `+0.0135` ROC and 5-Feature Ridge GLM `+0.0102` ROC).
  - `AE ≥ 500 nT`: **ROC `0.9641`** / **PR `0.6782`** / HSS `0.624`.
  - `Kp ≥ 4.0`: **ROC `0.9483`** / **PR `0.6798`** (leads OVATION-4h across all 4 solar-cycle phases, including `2018–2020` deep solar minimum).
  - Mid-Lat Ring Current (`v85` zero-fitting O'Brien–McPherron 2000 $Dst^*$ ODE): `Dst ≤ -50 nT` **ROC `0.9779` / PR `0.6627`**; `Dst ≤ -100 nT` **#1 ROC `0.9979` / #1 HSS `0.692`**.
- **Sightings & Optical All-Sky Cameras**:
  - 12-year Aurorasaurus (`N=20,318`, **cloudless `cloudNow = 5%` assumed**): IGRF-14 lifts global ROC-AUC `0.774 → 0.807` (`+0.034`, cluster 95% CI `[+0.025, +0.046]`). Real-cloud MERRA-2 subset (`N=240`) drops to AUC `0.622`; weather dominates real viewing.
  - 10-year Nordic `557.7 nm` All-Sky Cameras (`N=44,870` dark hours): Clear-sky (`N=16,272`) ROC `0.871` (`≥2 kR`) / `0.889` (`≥5 kR`, `+0.010` vs Kp); **all-weather ROC is `0.651` vs Kp `0.861`** due to cloud gating and `87–102 km` archive METAR distance.
- **True Initialized Cloud Nowcasting (Open-Meteo Previous Runs, 9 Global Hubs, `N = 9,692`h)**:
  - Causal `+1h` METAR OI cuts raw 24–48h NWP **all-sky MAE `21.7% → 13.1%`**, **False-Clear `-65%` (`21.6% → 7.6%`)**, and lifts Richardson Economic Value $V(0.20)$ **`0.253 → 0.604`**. *Caveat*: at the airport runway (`d = 0 km`), naive persistence (`METAR[t-1h]`) remains strong, and spatial lift decays at `36–45 km`.

## Local Run & Tests｜本機執行與測試

```bash
git clone https://github.com/ohwhatif/nordic-aurora-radar.git
cd nordic-aurora-radar
python3 -m http.server 8000

# Run tests & benchmarks (Node.js 20+, zero dependencies)
node --test tests/aurora.test.mjs
node tests/benchmark.mjs
node tests/realworld-validation.mjs
```

## Data Sources & Disclaimer｜資料來源與聲明

Weather: [MET Norway (Yr.no)](https://api.met.no/) (CC BY 4.0), [Open-Meteo](https://open-meteo.com/) (CC BY 4.0) & Airport METAR/ASOS ([MET Norway](https://api.met.no/) / [IEM](https://mesonet.agron.iastate.edu/)). Space weather: [NOAA SWPC](https://www.spaceweather.gov/) (Public Domain) & [GFZ Potsdam](https://kp.gfz.de/). All-sky cams: UiT, IRF, SGO, KHO, FMI, UAF Poker Flat, CSA/UCalgary AuroraMAX. Cloud map: [Windy.com](https://www.windy.com/).

For informational stargazing reference only — not an official weather or road-safety warning. Always check local road authorities before winter night driving. Released under the [MIT License](LICENSE).
