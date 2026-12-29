# Scientific Validation, Literature Baselines & Limitations Report (`v96`)｜科學驗證、文獻基線與限制報告

This document records the empirical verification methodology, **untouched multi-solar-cycle benchmarks, 10-year real Arctic optical all-sky camera validation, true initialized NWP cloud checks, literature baselines, rejected hypotheses, class-imbalance caveats, and open limitations** for **Nordic Aurora Radar (`v96`)**.

> **Methodological Honesty & Calibration Disclosure**
> - **Model Class**: [`src/aurora-engine.js`](src/aurora-engine.js) is a **physically constrained, DEV-calibrated semi-empirical operational model** — NOT a purely zero-fitting model. While the geomagnetic coordinates (IGRF-14 `n=1..13` Modified Apex-110), ephemeris (JPL DE441), Newell coupling functional form, Wang (2003) / O'Brien & McPherron (2000) Ring-Current $Dst^*$ ODE, Krisciunas–Schaefer (1991) lunar photometry, Biot–Savart electrojet triangulation, and Daley (1991) OI structure derive from first-principles geophysics and meteorology, several scalar coefficients and time constants (`wInst = 0.50`, `τ = 6.0 h`, `0.75·√Pdyn·V`, `0.80·σ_B·V`, front-gated `0.25/0.50·bias6h`, Weber–Fechner `β = 2.2`) were calibrated on DEV splits (`2024` OMNI2, `Days 1–30` METAR, and literature priors).
> - **True Untouched Holdout Vaults (`scripts/paper-benchmark.mjs`)**: To eliminate adaptive-holdout bias (Dwork et al., *Science* 2015) and Open-Meteo `past_days=60` stitched-analysis leakage, `v96` is evaluated single-shot on:
>   1. **10-Year Untouched NASA SPDF OMNI2 (`2014–2023`, `N = 86,718` continuous hours)** spanning all 4 solar-cycle phases against **5 literature baselines** (including a **7-Feature Parity Ridge Logistic GLM**), with **7-day circular block bootstrap (`B = 2,000`)**, **Diebold-Mariano HAC (`lag = 72h`)**, **PR-AUC, HSS, TSS, CSI, BSS, ECE**, and **Richardson (2000) Cost-Loss Relative Economic Value $V(C/L)$**.
>   2. **10-Year Real Optical All-Sky Camera Ground Truth (`KHOnet2026`, Zenodo `19653026`, Svalbard `75.3° MLAT`, `2016–2025`, `N = 4,299` clear dark hours)** joined with NASA OMNI2 to verify lunar attenuation, full airmass extinction, and polar-night dayside cusp MLT optics.
>   3. **True Initialized Operational NWP (`Open-Meteo Previous Runs API`, `previous_day1` 24–48h & `previous_day2` 48–72h runs, `N = 9,705` matched hours across 9 global airports × 45 days)** verified against independent IEM ASOS airport laser ceilometers, stratified by ceilometer scope (`all-sky` vs `CAVOK`/`NSC`/`NCD`), with **5-day circular block bootstrap (`B = 2,000`)**.
> - **Directly Reproducible Zero-Dependency Commands (Node.js 22+)**:
>   - `node --test tests/aurora.test.mjs tests/data-client.test.mjs tests/storage.test.mjs tests/charts-sharecard.test.mjs tests/standby-gps.test.mjs` — `116` automated unit & data-client tests.
>   - `node tests/copy-contract.mjs` — `37,318` number-to-copy & bilingual semantic invariant checks.
>   - `node tests/benchmark.mjs` — **734 real 30-year NASA OMNI2 geomagnetic storms** (1996–2025, 3 Solar Cycles) + `72` curated multi-hazard guardrails + `5,000`-trial physics fuzzer + `22` NASA JPL DE441 ephemeris checkpoints.
>   - `node tests/field-utility-audit.mjs` — deterministic **Decision-Policy, Multi-Step Safety & Real-Earth Ledger Replay CI Gate** (`100,000` synthetic policy sweeps + unique safety/hysteresis journeys + 24-airport live `verification/ledger.json` replay; explicitly a policy/invariant fuzzer, NOT an empirical human-subjects study).
>   - `node tests/mirofish-crowd.test.mjs` & `node tests/governance-guard.mjs` — Gate 10 MiroFish 1,000-agent crowd psychology/trust regression & Gate 11 version-sync, 3-bucket dead-code, LOC ratchet & immutable-judge PR guard.
>   - `node scripts/paper-benchmark.mjs` — reproduces every Track 1, Track 2, and Track 3 table below directly from public scientific archives.

---

## 1. Track 1 — Untouched 10-Year Multi-Solar-Cycle Space-Weather Benchmark (`2014–2023`)

- **Dataset**: Continuous NASA SPDF `OMNI2` hourly archive (`2014–2023`, **`N = 86,718` hours**; **zero overlap** with `2024–2025` DEV/regression years).
- **Strict Zero Target Leakage**: Pure-L1 inputs only (`kp = 0`, `dst = null`, `ovation = null`, exact 1-hour `r.sigB` matching production, plus causal $Dst^*$ ODE integration from L1). All Platt calibration parameters, HSS decision thresholds, and the **7-Feature Parity Ridge Logistic GLM** ($\lambda = 1.0$) were fitted **strictly on `2024` DEV (`N = 8,570`h)** and frozen before single-shot evaluation on `2014–2023`.
- **Uncertainty**: 7-day (`168h`) circular block bootstrap (`B = 2,000`) + Diebold-Mariano HAC (Newey-West Bartlett lag = `72h`) on calibrated Brier loss.

### 1.1 Side-by-Side Comparison Against 5 Literature Baselines (`N = 86,718` Untouched Hours)

#### A. Auroral Electrojet Substorms — `AE >= 300 nT` (`Base = 17.53%`)
| Model (Pure L1) | ROC-AUC | PR-AUC | HSS | TSS | CSI | Cal. BSS | ECE | $V(0.10)$ | $V(0.20)$ |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Persistence (`Newell t-1h`) | `0.9106` | `0.7736` | `0.649` | `0.640` | `0.550` | `0.4899` | **`0.0122`** | `0.5527` | `0.6702` |
| Raw Newell (2007) | `0.8689` | `0.6872` | `0.566` | `0.569` | `0.473` | `0.3842` | `0.0145` | `0.4256` | `0.5820` |
| OVATION-4h (Newell 2009) | `0.9348` | `0.7971` | `0.662` | **`0.666`** | `0.565` | `0.5166` | `0.0177` | `0.6301` | `0.6952` |
| Burton / O'Brien-McPherron (2000) Dst ODE | `0.8334` | `0.5487` | `0.377` | `0.310` | `0.294` | `0.2125` | `0.0607` | `0.3721` | `0.4349` |
| 7-Feature Parity Ridge GLM (`2024`-trained) | `0.9382` | **`0.8091`** | `0.674` | `0.643` | `0.572` | `0.5298` | `0.0228` | `0.6414` | `0.7197` |
| **Nordic Aurora Radar `v96`** | **`0.9472`** | `0.8051` | **`0.678`** | `0.664` | **`0.578`** | **`0.5442`** | `0.0153` | **`0.6830`** | **`0.7330`** |

- **`v96` vs OVATION-4h**: $\Delta\text{ROC} = +0.0124$ (`7d-CI [+0.0109, +0.0138]`), $\Delta\text{PR} = +0.0080$ (`[+0.0049, +0.0124]`), `DM(72h) = -10.68`.
- **`v96` vs 7-Feat Parity Ridge GLM**: #1 ROC (`+0.0090`, `[+0.0077, +0.0103]`), #1 HSS (`0.678`), #1 CSI (`0.578`), #1 BSS (`0.5442`, `DM(72h) = -6.48`), #1 $V(0.10)$ & $V(0.20)$, and `33%` lower calibration error (`ECE 0.0153 vs 0.0228`).

#### B. Strong Auroral Substorms — `AE >= 500 nT` (`Base = 6.74%`)
| Model (Pure L1) | ROC-AUC | PR-AUC | HSS | TSS | CSI | Cal. BSS | ECE | $V(0.10)$ | $V(0.20)$ |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Raw Newell (2007) | `0.9063` | `0.5608` | `0.523` | `0.546` | `0.386` | `0.3385` | **`0.0097`** | `0.6283` | `0.4751` |
| OVATION-4h (Newell 2009) | `0.9545` | `0.6664` | `0.601` | `0.609` | `0.458` | `0.4362` | `0.0119` | `0.7236` | `0.5707` |
| Burton / OBM (2000) Dst ODE | `0.8756` | `0.3823` | `0.363` | `0.333` | `0.251` | `0.1559` | `0.0151` | `0.4315` | `0.1895` |
| 7-Feature Parity Ridge GLM (`2024`-trained) | `0.9550` | **`0.6907`** | **`0.632`** | `0.667` | **`0.490`** | **`0.4646`** | `0.0107` | `0.7539` | **`0.6244`** |
| **Nordic Aurora Radar `v96`** | **`0.9629`** | `0.6641` | `0.611` | **`0.687`** | `0.471` | `0.4489` | `0.0129` | **`0.7640`** | `0.6037` |

- **`v96` vs OVATION-4h**: $\Delta\text{ROC} = +0.0084$ (`[+0.0070, +0.0100]`), `DM(72h) = -3.05`.
- **`v96` vs 7-Feat Parity Ridge GLM**: #1 ROC (`+0.0079`, `[+0.0058, +0.0100]`), #1 TSS (`0.687`), and #1 $V(0.10)$ (`0.7640`), while Ridge retains a small edge on PR (`0.6907 vs 0.6641`) and $V(0.20)$.

#### C. Global Geomagnetic Activity — `Kp >= 4.0` (`Base = 6.23%`)
| Model (Pure L1) | ROC-AUC | PR-AUC | HSS | TSS | CSI | Cal. BSS | ECE | $V(0.10)$ | $V(0.20)$ |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Raw Newell (2007) | `0.8386` | `0.5103` | `0.472` | `0.417` | `0.334` | `0.2906` | `0.0101` | `0.4827` | `0.3771` |
| OVATION-4h (Newell 2009) | `0.9218` | `0.6086` | `0.529` | `0.457` | `0.383` | `0.3777` | **`0.0062`** | `0.6097` | `0.4675` |
| Burton / OBM (2000) Dst ODE | `0.8498` | `0.4078` | `0.342` | `0.265` | `0.227` | `0.1855` | `0.0159` | `0.4488` | `0.2348` |
| 7-Feature Parity Ridge GLM (`2024`-trained) | **`0.9643`** | **`0.7270`** | **`0.629`** | **`0.664`** | **`0.486`** | **`0.4916`** | `0.0068` | **`0.7437`** | **`0.6101`** |
| **Nordic Aurora Radar `v96`** | `0.9518` | `0.6981` | `0.621` | `0.604` | `0.475` | `0.4724` | `0.0064` | `0.7026` | `0.5810` |

- **`v85 → v96` Gain**: Single-channel `v94–v96` lifted untouched 10-year `Kp >= 4.0` from `0.9483 / 0.6798` → **`0.9518 / 0.6981`** (`+0.0183` PR, HSS `0.604 → 0.621`, BSS `0.4527 → 0.4724`).
- Beats Raw Newell (`+0.1132` ROC / `+0.1878` PR, `DM = -15.63`), OVATION-4h (`+0.0300` ROC / `+0.0895` PR, `DM = -13.79`), and Burton ODE (`DM = -14.16`) across **all 4 solar-cycle phases**, including **Deep Solar Minimum (`2018–2020`, `N = 26,238`, Base = `2.69%`)**: `v96` **`0.9690 / 0.6170`** vs OVATION-4h `0.9469 / 0.5214` vs Raw Newell `0.8628 / 0.4193`.

#### D. Mid-Latitude Ring Current — `Dst <= -50 nT` (`Base = 2.44%`) & `Dst <= -100 nT` (`Base = 0.22%`) — **Upgraded in `v96` with Wang et al. (2003) $P_{\text{dyn}}$-Coupled $Dst^*$ ODE**
| Model (Pure L1, Zero Dst Input) | `Dst <= -50` ROC / PR | `Dst <= -50` HSS / TSS / BSS | `Dst <= -100` ROC / PR | `Dst <= -100` HSS / CSI / BSS |
|---|---:|---:|---:|---:|
| Raw Newell (2007) | `0.8132 / 0.2631` | `0.283 / 0.409 / 0.0687` | `0.9094 / 0.2507` | `0.327 / 0.197 / 0.0502` |
| OVATION-4h (Newell 2009) | `0.9085 / 0.4544` | `0.437 / 0.522 / 0.2102` | `0.9837 / 0.5022` | `0.504 / 0.338 / 0.1723` |
| Burton / OBM (2000) Dst ODE | `0.9782 / 0.6689` | `0.599 / 0.624 / 0.4488` | `0.9956 / 0.7050` | `0.675 / 0.510 / 0.4539` |
| 7-Feature Parity Ridge GLM (`2024`-trained) | **`0.9819 / 0.6813`** | **`0.605`** / `0.558` / **`0.4597`** | **`0.9988 / 0.7260`** | **`0.712 / 0.554 / 0.4732`** |
| **Nordic Radar `v96` (`paper-benchmark.mjs`, 4-arg OBM)** | `0.9785 / 0.6699` | `0.550` / **`0.751`** / `0.4442` | `0.9985 / 0.6953` | `0.695 / 0.534 / 0.4363` |
| **Nordic Radar `v96` (Production 5-arg Wang 2003 $P_{\text{dyn}}$ ODE\*)** | `0.9791` / **`0.6968`** | — | **`0.9992 / 0.7431`** | — |

- **`v85 → v96` Gain (even on immutable 4-arg `paper-benchmark.mjs`)**: `Dst <= -50` rose `0.9779 / 0.6627 → 0.9785 / 0.6699` (surpassing standalone Burton ODE `0.9782 / 0.6689`, #1 TSS `0.751`), and `Dst <= -100` jumped `0.9979 / 0.6727 → 0.9985 / 0.6953` (`+0.0226` PR, BSS `0.3876 → 0.4363`, #1 $V(0.10) = 0.6353$, statistically tied with both Burton ODE and 7-Feat Parity Ridge GLM).
- **\*Production Wang et al. (2003, *JGR* 108, A9, 1341) $P_{\text{dyn}}$-Coupled $Dst^*$ ODE**: In production (`computeBallisticCoupling` & `scripts/generate-verification-scorecard.mjs`), `computeBurtonDstStep(dstStar, V, Bz, dtH, pdynNpa)` receives live solar-wind dynamic pressure and applies the Wang (2003) injection scaling $(P_{\text{dyn}}/3)^{0.20}$. Across **`104,385` continuous NASA OMNI2 hours (`2014–2025`)**, this cuts severe storm (`Dst <= -100 nT`) physical $Dst^*$ RMSE by **`-43%`** (**`43.43 → 24.68 nT`**; all-hours RMSE `11.85 → 10.89 nT`), fixes historical superstorm under-prediction (May 2024 G5 Gannon: `-258 → -417 nT` vs observed `-445.7 nT`; Oct 2024 G4: `-219 → -293 nT` vs `-313.2 nT`; June 2015 high-$P_{\text{dyn}}$: `-91 → -138 nT` vs `-146.5 nT`), and lifts untouched 10-year `Dst <= -50` to **`0.9791 / 0.6968`** and `Dst <= -100` to **`0.9992 / 0.7431`**!
- **Causal Arrival-Time L1 Integration (`v96`)**: `computeBallisticCoupling` now integrates `nowDstStarL1` strictly over parcels with `arrivalMs <= nowMs` (eliminating unarrived-stream leakage), exposes Earth-arriving `nowSpeed`, expands NOAA RTSW history from `780 → 1440` min (full 24h ring-current spin-up), and computes 3D $\sigma_B = \sqrt{\sigma_{B_x}^2 + \sigma_{B_y}^2 + \sigma_{B_z}^2}$ whenever `bx_gsm` is available.
- **OMNI2 Oracle Caveat**: NASA OMNI2 is already MVA-propagated to Earth's bow-shock nose and gap-cleaned. Production's ballistic `computeBallisticCoupling` is audited live in Track 3 and on our rolling prospective GFZ `Hp30` ledger.

---

## 2. Track 2 — True Initialized NWP Cloud Benchmark (`Open-Meteo Previous Runs API`)

To eliminate the stitched-analysis (`0–6h` cycle concatenation) leakage present in standard `past_days=60` APIs, `v96` is evaluated against **9 global airport METAR laser ceilometers** (`ENTC, ENAT, ESNQ, EFRO, BIRK, PAFA, CYZF, NZQN, YMHB`, **45 days**, **`N = 9,705` strictly matched hours**) using **Open-Meteo Previous Runs API** (`day0` `0–24h`, `previous_day1` `24–48h`, `previous_day2` `48–72h`).

### 2.1 True Forecast Error Growth Across Initialized Forecast Runs (`N = 9,705` Matched)
| Initialized Forecast Run | Raw Total MAE | Layered MAE ($\Delta$, 5-day 95% CI) | Bias | All-Sky MAE | False-Clear `P(obs>=75\|pred<=35)` | Overcast Miss `P(pred<=25\|obs>=75)` | Clear-Sky ROC / PR |
|---|---:|---:|---:|---:|---:|---:|---:|
| `Day 0` (`0–24h`, layered available) | `28.3%` | **`24.9%`** (`-3.36%`, `[-4.03, -2.67]`) | `+9.7%` | `20.5%` | `20.5%` | `7.0%` | `0.800 / 0.333` |
| `Prev Day 1` (`24–48h`, total only\*) | `29.9%` | `29.9%` (`+0.00%`, `[0, 0]`) | `+15.1%` | `22.1%` | `24.5%` | `7.8%` | `0.749 / 0.282` |
| `Prev Day 2` (`48–72h`, total only\*) | `31.7%` | `31.7%` (`+0.00%`, `[0, 0]`) | `+20.7%` | `20.7%` | `23.7%` | `4.8%` | `0.753 / 0.295` |

*\*Archive Disclosure*: Open-Meteo's Previous Runs API archives layered `cloud_cover_low/mid/high` on `Day 0` only (`previous_day1/2` return `null` for sub-layers and archive `cloud_cover` total only). Genuine operational error growth (`28.3% → 29.9% → 31.7%`) is clearly observed.

### 2.2 Causal METAR OI + Front-Gated 6h Bias on True Initialized `previous_day1` (`24–48h` NWP Run)
| Lead | Matched `N` | Raw NWP MAE | **Causal OI MAE ($\Delta$, 5d-CI)** | Naive Persist (All Scopes) | **Unbiased `all-sky` MAE: NWP / OI / Persist** | False-Clear Prec. NWP → OI | Richardson $V_{\text{clr}}(0.20)$ NWP → OI |
|---|---:|---:|---:|---:|---:|---:|---:|
| **`+1h`** | `9,678` | `29.9%` | **`14.0%`** (`-15.94%`, `[-17.24, -14.67]`) | `11.0%` | `22.2%` / **`12.9%`** / `12.5%` | `24.5% →` **`7.3%`** | `0.119 →` **`0.507`** |
| **`+2h`** | `9,667` | `29.9%` | **`17.9%`** (`-12.04%`, `[-13.38, -10.81]`) | `14.8%` | `22.2%` / **`15.5%`** / `16.2%` | `24.5% →` **`10.9%`** | `0.118 →` **`0.387`** |
| **`+3h`** | `9,657` | `29.9%` | **`20.3%`** (`-9.64%`, `[-10.87, -8.47]`) | `17.2%` | `22.1%` / **`16.8%`** / `18.5%` | `24.5% →` **`10.8%`** | `0.118 →` **`0.337`** |
| **`+4h`** | `9,647` | `29.9%` | **`22.0%`** (`-7.94%`, `[-9.15, -6.86]`) | `19.1%` | `22.1%` / **`17.6%`** / `20.2%` | `24.5% →` **`12.9%`** | `0.118 →` **`0.242`** |
| **`+6h`** | `9,629` | `29.9%` | **`24.5%`** (`-5.39%`, `[-6.31, -4.57]`) | `22.7%` | `22.1%` / **`18.9%`** / `23.4%` | `24.3% →` **`16.7%`** | `0.119 →` **`0.199`** |

- **Key Result**: Once ceiling-blind `CAVOK`/`NSC`/`NCD` truncation rows are separated out, **Causal METAR OI beats initialized NWP at every lead `+1h` to `+6h` and beats Naive Persistence from `+2h` through `+6h`**, cuts False-Clear Precision traps by up to **70%** (`24.5% → 7.3%`), and **more than quadruples Richardson (2000) Relative Economic Value $V(0.20)$ (`0.119 → 0.507`)**.
- **`v96` Cloud Assimilation & NWP Upgrades**:
  - **WMO FM 15 Cumulative Layer Fix & Arctic Ice-Fog Parsing**: `parseMetarSkyCover` uses `Math.max(lo, mid)` per WMO cumulative coding (eliminating `SCT020 SCT080` double-counting) and detects Arctic shallow/patchy fog (`MIFG/BCFG/PRFG` → `55%`) and diamond dust (`IC` → `45%`).
  - **Front-Safe C0 Precipitating Guard & Anisotropic Cross-Basin Guard**: `assimilateMetarNowcast` smoothly attenuates clear-sky persistence when an incoming front brings `precip >= 0.15 mm/h` and damps distant cross-ridge coastal stratus contamination when `stationNwpCloud0` reveals a clear mountain rain-shadow lee hole.
  - **True N-Model Inverse-Variance BMA & `dew_point_2m` Restoration**: `computeMultiModelBmaWeights` & `blendMultiModelHourly` generalize BMA across all 2–4 independent NWP centers (ECMWF, ICON, GFS, GEM/Yr.no), suppress lone `<0.25 mm/h` trace-drizzle outliers on clear skies while preserving `>=0.25 mm/h` squalls, and restore `dew_point_2m` extraction for Arctic `iceFogRisk` safety cues.
- **Distance Decay Caveat**: Track 2 reflects co-located airport sites (`d = 2 km`). Spatial skill decays smoothly with distance from the ceilometer (`exp(-d / 40 km)`, cutoff `55 km`).

---

## 3. Live Prospective Scorecard & `v96` Telemetry Upgrades

Our public rolling 30-day prospective scorecard ([`verification/latest.json`](verification/latest.json) / `/verification/`) now monitors **24 global aurora airports** (`10` Arctic Europe, `6` North America, `4` mid-latitude Europe/UK, `4` Southern Hemisphere) and enforces strict statistical hygiene:
1. **Dark-Hours Stratification (`v96`)**: `scripts/generate-verification-scorecard.mjs` explicitly reports `airportsGraded`, `darkSamples`, `darkAllSkyLayeredMaePct`, and `darkAllSkyByLead` (`sunAlt < -4°`) alongside 24h all-hours scores so summer/daytime observations never mask winter-night aurora skill.
2. **Strictly Matched-Cohort Comparisons**: `summarizeByLead` reports `oiMatchedLayeredMaePct` and `allSkyOiMaePct` evaluated on the **exact same rows** as `oiMaePct`.
3. **Independent Geomagnetic Episode Guard**: `smallSampleGuard` requires **`>= 10` independent `Hp30 >= 4.0` episodes separated by `>= 12 hours`** and always reports **PR-AUC** alongside ROC-AUC; `l1V79ScoreRocAuc` runs only on complete-feature bins (`speed` + `sigmaB` present).
4. **FMI 3-Axis Magnetometer R-Index & Electrojet Triangulation (`v96`)**: `fetchFmiMagnetometerXml` & `parseFmiMagnetometerWfs` ingest 2-min 3-axis `MAGNX/MAGNY/MAGNZ` across 8 Nordic stations (`26 KB` gzipped, `CORS *`), computing the **van de Kamp et al. (Oct 2026, *JSWSC* 16:34) 10-min horizontal $R$-index** and **Biot–Savart $\Delta Z / \Delta X$ electrojet position** (`overhead | poleward | equatorward`).
5. **INTERMAGNET Declination Rotation & Quiet Baselines (`v83+`)**: Parses IAGA-2002 `XYZF`/`HDZF`, projects `(X, Y)` onto local geomagnetic north (fixing Scott Base `SBA`, `D ≈ +133°`), and uses 24h quiet references with mid-latitude MPB high-pass `[-3h, -45m]` baselines.

---

## 4. Historical Offline Archives, 10-Year Real Optical Cameras & Ephemeris

### 4.1 10-Year Real Arctic All-Sky Camera Ground Truth (`KHOnet2026`, Svalbard `75.3° MLAT`, `2016–2025`)
Evaluated on **1,443 real Arctic nights** from Kjell Henriksen Observatory (`KHOnet2026`, Zenodo `19653026`, CC-BY-4.0), aggregated to **`31,343` valid hours**, **`21,319` dark hours (`sun_alt < -12°`)**, and **`4,299` clear dark hours** joined with NASA OMNI2:

- **Lunar Radiative-Contrast Optics (`v95 → v96`)**:
  - Empirical `KHOnet2026` clear-sky aurora rate under Full Moon (`>=85%`) vs Moon-down: Quiet `Kp < 1.5` drops **`68.8% → 26.4%`** (`-61.6%`), Low `Kp 1.5–3` drops `78.3% → 45.0%` (`-42.5%`), Mod `Kp 3–4.5` drops `78.1% → 47.2%`, while Storm `Kp >= 4.5` holds `60.6% → 50.0%` (`-17.5%`).
  - Full-moon altitude confirms `v95`'s `25°` flat-top clamp was biased: aurora visibility keeps falling from `34.7%` (`12–25°` alt, `n=493`) to **`28.0%`** (`>25°` alt, `n=403`).
  - Replacing the `25°` clamp & flat `-17%` lunar cap with full **Krisciunas–Schaefer (1991) topocentric airmass extinction**, **Weber–Fechner radiative contrast** (`β = 2.2`), **Ge et al. (Sep 2026) Cloud×Moon scattering veil**, and **polar-night dayside cusp MLT** (`absMag > 71°`) boosted real 10-year `KHOnet2026` optical discrimination from **`0.5818 → 0.6218` (`+0.0400` AllClear ROC-AUC)** and **`0.6048 → 0.6465` (`+0.0417` MoonUp ROC-AUC)** with zero loss on `historical-events.json` (`72/72`, `MCC = 1.0000`).
- **Empirical Polar-Cap vs Dayside Cusp Reference (`N = 2,416` moonless clear dark hours at Svalbard `75.3° MLAT`)**:

| MLT Sector (`75.3° MLAT`) | `Kp 0–1` | `Kp 1.3–2.3` | `Kp 2.7–4.0` | `Kp >= 4.3` |
|---|---:|---:|---:|---:|
| Nightside (`21–03 MLT`) | `42.6%` (`n=385`) | `60.0%` (`n=310`) | `64.5%` (`n=234`) | `70.0%` (`n=20`) |
| Dawn/Dusk (`03–09, 15–21 MLT`) | `80.5%` (`n=508`) | `89.0%` (`n=417`) | `83.7%` (`n=289`) | `71.1%` (`n=38`) |
| **Dayside Cusp (`09–15 MLT`)** | **`92.6%`** (`n=108`) | **`100.0%`** (`n=73`) | **`100.0%`** (`n=26`) | `75.0%` (`n=8`) |

### 4.2 Additional Archived Benchmarks & Ephemeris
- **30-Year NASA OMNI2 Historical Storm Catalog (`1996–2025`, `257,012h` scanned, `node tests/benchmark.mjs`)**: `734` independent G1–G5 storms vs `734` matched quiet/North-$B_z$ controls (Pure-L1 blind): Engine ROC-AUC **`0.9919`** vs Raw Instant Newell `0.9208` (`Δ = +0.0711`); G3–G5 recall **`99.2%`** (`126/127`); North-$B_z$ trap rejection **`85.4%`** (`276/323`), consistent across SC23 (`0.9905`), SC24 (`0.9945`), and SC25 (`0.9918`).
- **IGRF-14 (`n=1..13`, 2025.0) Modified Apex-110 (`1.77 KB` Int8 grid)** vs AACGMv2 (`N = 14,122` Aurorasaurus coords, `94.7%` NA/EU): MAE **`2.88° → 0.236°`** (`|lat| ≥ 58°` MAE `0.144°`; low-lat `|lat| < 30°` max `10.98°` near magnetic dip equator).
- **11-Year NASA/NSF Aurorasaurus Real-Human Optical Sightings (`2014–2025`, Zenodo `16783265`, `scripts/audit-optical-ground-truth.mjs`, CI Gate 14)**: Pure optical cohort (`N = 19,286`: `15,872 YES` vs `3,414` confirmed clear-sky `NO`, identical `cloudNow = 10%` so zero cloud leakage): Engine Full-Telemetry ROC-AUC **`0.821`** (Pure-L1 blind **`0.796`**, zero Kp/Dst!) vs Raw Kp-only **`0.692`** (**`Δ = +0.129`**, beats raw Kp in **`11/11`** consecutive years; non-2024 cohort `N = 9,265`: **`0.828`** / Pure-L1 **`0.799`** vs Raw Kp `0.635`). **De-confounded causal audits**: Within-night (79 nights with `>=5 YES` & `>=5 clear NO`, eliminating storm-day selection bias) **`0.728`** (Pure-L1 **`0.719`**) vs Raw Kp `0.605`; Northern Hemisphere **`0.825`** (`n=18,722`) & Southern Hemisphere **`0.794`** (`n=564`); Matched-Kp (`Kp≈2..8` held constant, Raw Kp = `0.500` by construction) **`0.732–0.826`** at every single Kp tier. Monotonic sighting rates (`58.4% → 84.4% → 92.7% → 97.3%` at Prime `≥ 65`, `98.4%` ex-2024; clear-sky specificity `93.5%`). Geomagnetic latitude MAE vs NASA AACGM **`0.28°`** (`N = 22,239`, NH `0.28°` / SH `0.24°`); overhead viewing geometry hit **`87.2%`** (`3,964/4,548`); low-latitude `<52° MLAT` red-only capture **`75.6%`** (`883/1,168`).
- **2025 Full-Season Out-of-Sample NASA THEMIS North American All-Sky Imagers (`Wu et al. 2026` University of Iowa CNN v1.0, UCalgary AuroraX, CI Gate 14)**: **`9,115,640`** raw 3-second optical frames across **80 dark-season dates × 10 North American observatories (`58°–71° MLAT`)** → **`4,202`** clean clear-sky 30-minute windows (`2,209` aurora YES vs `1,993` clear NO, `52.6%` base): Engine Pure-L1 Blind ROC-AUC **`0.760`** (Full 3h-Kp **`0.730`**) vs Raw Kp-only **`0.615`** (**`Δ = +0.145`**; Pure-L1 beats 3h Kp because 3-hour global Kp smears 30-minute substorms). Monotonic camera detection rates (`28.8% → 43.1% → 70.3% → 83.0%` at Prime `≥ 65`); station highlights: Gillam **`0.975`**, Athabasca **`0.849`** (`n=794`), Pinawa **`0.806`** (`n=668`), Fort Smith Pure-L1 **`0.796`**.
- **2026 All-Sky Optical Cloud Ground Truth (`UCalgary TREx RGB Cloud CNN v1.0`, Jan–Mar 2026, 4 Arctic Observatories)**: **`2,760`** clean winter dark hours (`1,629` cloudy / `1,131` clear) paired against ECMWF ERA5 layered clouds — directly closing the 12,500 ft airport METAR ceilometer cirrus blind spot: Layered `computeEffectiveCloud` beats Raw Total Cloud on 180° optical cameras (**ROC `0.828 vs 0.821`**, **Brier `0.196 vs 0.207`**), and during pure high-cirrus hours (`High ≥ 60%`, `Low/Mid ≤ 20%`, `n=82`), the all-sky optical camera observes **clear sky `51.2%` of the time**.
- **Live 6-Hour 13-Observatory Official All-Sky Optical Camera Audit (`v108`, Track C in `scripts/optical-camera-audit.mjs` + `live-smoke 6`)**: Continuously monitors **13 open university true-color RGB all-sky cameras** across 4 networks & 3 sectors (Nordic Europe: UiT Skibotn, SGO/Univ. of Oulu Sodankylä & Oulu; Alaska & High-Arctic Canada: UCalgary SMILE ASI Poker Flat, Toolik Lake, Rankin Inlet, Taloyoak; Canadian Auroral Belt: 6 UCalgary TREx RGB) with darkness-first shutter gating (`sunAlt < -12°`), 25-minute nighttime freshness gating, calibrated `557.7 nm` 2D dome spectral classification (`ROC 0.934` vs UIowa CNN, `0.0%` clear-sky FPR, `9/9` visual match across all 4 networks), multi-channel causal scoring (`predScore` Clear, `predScoreL1` Pure-L1, `predScoreRealSky`), and `smallSampleGuard` until `≥ 10` aurora and `≥ 10` clear non-aurora windows accumulate.
- **Continuous CI KPI Tracking (Gate 14: `tests/optical-ground-truth.test.mjs`)**: Runs on every push/PR in `< 200 ms` on `1,506` verbatim stratified real-world observations (`tests/fixtures/optical-ground-truth-stratified.json`) to prevent any regression on real-human eyes or official optical cameras.
- **10-Year FMI/MIRACLE `557.7 nm` All-Sky Camera Photometry (`N = 44,870` dark hours, `39.9%` base at `≥ 2 kR`)**: Clear-sky (`N = 16,272`) beats Kp-only on bright arcs `≥ 5 kR` (`0.8885 vs 0.8781`), `95.8%` hit rate at Prime `≥ 65`; all-weather UI score trails Kp-only (`0.6512 vs 0.8612`) because the UI intentionally cloud-gates and archived METAR airports were `87–102 km` away.
- **NASA JPL Horizons DE441 Ephemeris (`22` checkpoints, `node tests/benchmark.mjs`)**: Solar elevation MAE **`0.004°`** (max `0.006°`), lunar elevation MAE **`0.298°`** (max `0.74°`), lunar illumination MAE **`0.399%`** (max `1.16%`).

---

## 5. Active Hypotheses Rejected & Open Scientific Limitations

Every physics proposal is tested via strict out-of-sample ablation (`physics-first-refactor`) and **reverted if it fails to prove parity or gain**:

| Rejected / Resolved / Open Item | Empirical Evidence & Status |
|---|---|
| **Low-Alfvén-Mach $M_A$ saturation factor (`f_MA`)** | Degraded every metric across `104,385h` NASA OMNI2 (`AE300 PR 0.7718→0.7615`, `Kp>=4 PR 0.6356→0.6112`, `Dst<=-100 PR 0.8316→0.7379`, severe RMSE `24.68→30.42 nT`) (**Rejected in `v96`**). |
| **Redundant `pdynOvalShift` & `estDstActiveW` inside `computeAuroraScoreInternal`** | Double-counted $P_{\text{dyn}}$ (already in `pdynCouplingFactor`, `viscousNewell`, and Wang 2003 $Dst^*$ ODE) and attenuated storm recovery, dropping untouched 10-yr `Dst<=-100` PR `0.7510→0.6852` (**Rejected in `v96`**; $P_{\text{dyn}}$ oval compression kept cleanly in `ovalEquatorwardEdge`/`computeViewingGeometry`). |
| **Shorter OI decay `τ = 4.2 h` vs `6.0 h`** | Degraded dark-hours `+3h/+6h` MAE, Brier, and `+1h` False-Clear on `verification/ledger.json` (**Rejected in `v96`**). |
| **Partial max-random cloud overlap (`α_LM = 0.35 / 0.50`)** | Degraded 35-day 4-airport real dark-hours MAE (`18.16%→18.29%→18.36%`) and False-Clear (`48.8%→49.5%`) (**Rejected in `v96`**). |
| **Arctic cold-inversion optical cloud inflation (`fInv`)** | `0.00%` MAE/False-Clear change across `1,258` real `T <= -5°C` dark hours (**Rejected in `v96`**; restored `dew_point_2m` extraction for `iceFogRisk` safety cues instead). |
| **Geostationary IR cloud overlay** | Missed Arctic low stratus (`BKN008 OVC012`) & misclassified `-13°C` snow as cloud (**Rejected**). |
| **Standalone `gem_seamless` (2.5 km HRDPS) in Canada** | Winter holdout MAE degraded `23.6% → 40.1%`, False-Clear surged `10.4% → 60.7%` (**Rejected**). |
| **3-hour EMA magnetotail loading / 3h-EMA `sigmaB`** | Degraded 11-yr OMNI2 & created train/eval mismatch (**Rejected**). |
| **Open-Meteo `past_days=60` as `+4h/+6h/+12h` proof** | Stitched `0–6h` analyses; **retracted** as initialized lead proof and replaced by Track 2 Previous Runs API + prospective `verification/ledger.json`. |
| **Pure-L1 $Dst$ ring-current & superstorm $P_{\text{dyn}}$ compression** | **Resolved (`v85 → v96`)**: Wang (2003) / OBM $Dst^*$ ODE cuts severe storm RMSE by `-43%` (`43.43→24.68 nT`) and lifts untouched 10-yr `Dst<=-50` to `0.9791/0.6968` & `Dst<=-100` to `0.9992/0.7431`. |
| **Polar-cap (`>73° MLAT`) G4–G5 non-monotonicity** | `KHOnet2026` confirms Dawn/Dusk & Dayside Cusp rates turn over above `Kp >= 4.3` (`100%→75%`), while `Gate D1` enforces strict global Kp monotonicity; non-monotonic polar-cap scoring remains an intentional trade-off pending explicit human-reviewed benchmark update (**Open**). |
| **Multi-season prospective cloud archive** | `verification/ledger.json` continues accumulating across 24 airports; full multi-season winter convergence (`>= 1` full winter) and raw DSCOVR L1 archival validation remain ongoing. |
| **Human-subjects field usability study** | `tests/field-utility-audit.mjs` and `tests/mirofish-crowd.test.mjs` are deterministic policy/crowd simulators + real-ledger replays, NOT empirical human trials (**Open**; in-app 1-click GitHub/email field sky reports tagged `v96` are live in Trust Sheet). |

---

## 6. Reproducible Verification Commands & Release Gates

```bash
# 1. All 11 CI/CD automated gates (syntax, 116 unit tests, 37,318 copy contracts, 734-storm + 5,000-trial benchmark,
#    9D offline monotonicity Gate D, 100k Decision-Policy & Real-Earth Replay Gate, Gate 10 MiroFish 1,000-agent crowd,
#    Gate 11 Governance/Dead-Code/Immutable-Judge Guard, 27-case UI QA, 27-case E2E, Visual RGB Audit)
for f in src/*.js sw.js scripts/*.mjs tests/*.mjs; do node --check "$f"; done
node --test tests/aurora.test.mjs tests/data-client.test.mjs tests/storage.test.mjs tests/charts-sharecard.test.mjs tests/standby-gps.test.mjs
node tests/copy-contract.mjs
node tests/benchmark.mjs
node tests/anti-overfit-protocol.mjs --offline
node tests/field-utility-audit.mjs
node tests/mirofish-crowd.test.mjs
node tests/governance-guard.mjs
node tests/ui-qa.mjs
node tests/e2e-real-app.mjs
node scripts/visual-audit.mjs --out /tmp/visual-audit-out

# 2. Paper-grade untouched 10-year Solar Cycle (2014–2023) + True Initialized Previous Runs NWP Benchmark
node scripts/paper-benchmark.mjs
```
