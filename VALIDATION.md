# Scientific Validation, Literature Baselines & Limitations Report (`v85`)｜科學驗證、文獻基線與限制報告

This document records the empirical verification methodology, **untouched multi-solar-cycle benchmarks, true initialized NWP cloud checks, literature baselines, known regressions, class-imbalance caveats, and open limitations** for **Nordic Aurora Radar (`v85`)**.

> **Methodological Honesty & Calibration Disclosure**
> - **Model Class**: [`src/aurora-engine.js`](src/aurora-engine.js) is a **physically constrained, DEV-calibrated semi-empirical operational model** — NOT a purely zero-fitting model. While the geomagnetic coordinates (IGRF-14 `n=1..13` Modified Apex-110), ephemeris (JPL DE441), Newell coupling functional form, O'Brien & McPherron (2000) Ring-Current $Dst^*$ ODE, Burton/Borovsky physical terms, and Daley (1991) OI structure derive from first-principles geophysics and meteorology, several scalar coefficients and time constants (`wInst = 0.50`, `τ = 6.0 h`, `0.75·√Pdyn·V`, `0.80·σ_B·V`, front-gated `0.25/0.50·bias6h`) were manually calibrated on the **2024 OMNI2** and **Days 1–30** DEV splits (and previously inspected on `2025` / `Days 31–60` across `v76–v80`).
> - **True Untouched Holdout Vaults (`scripts/paper-benchmark.mjs`)**: To eliminate adaptive-holdout bias (Dwork et al., *Science* 2015) and Open-Meteo `past_days=60` stitched-analysis leakage, `v85` is evaluated single-shot on:
>   1. **10-Year Untouched NASA SPDF OMNI2 (`2014–2023`, `N = 86,718` continuous hours)** spanning all 4 solar-cycle phases against **5 literature baselines**, with **7-day circular block bootstrap (`B = 2,000`)**, **Diebold-Mariano HAC (`lag = 72h`)**, **PR-AUC, HSS, TSS, CSI, BSS, ECE**, and **Richardson (2000) Cost-Loss Relative Economic Value $V(C/L)$**.
>   2. **True Initialized Operational NWP (`Open-Meteo Previous Runs API`, `previous_day1` 24–48h & `previous_day2` 48–72h runs, `N = 9,711` matched hours across 9 global airports × 45 days)** verified against independent IEM ASOS airport laser ceilometers, stratified by ceilometer scope (`all-sky` vs `CAVOK`/`NSC`/`NCD`), with **5-day circular block bootstrap (`B = 2,000`)**.
> - **Directly Reproducible Zero-Dependency Commands (Node.js 22+)**:
>   - `node --test tests/aurora.test.mjs tests/data-client.test.mjs tests/storage.test.mjs tests/charts-sharecard.test.mjs tests/standby-gps.test.mjs` — `115` automated unit & data-client tests.
>   - `node tests/copy-contract.mjs` — `37,314` number-to-copy & bilingual semantic invariant checks.
>   - `node tests/benchmark.mjs` — **734 real 30-year NASA OMNI2 geomagnetic storms** (1996–2025, 3 Solar Cycles) + `72` curated multi-hazard guardrails + `5,000`-trial physics fuzzer + `22` NASA JPL DE441 ephemeris checkpoints.
>   - `node tests/field-utility-audit.mjs` — deterministic **Decision-Policy, Multi-Step Safety & Real-Earth Ledger Replay CI Gate** (`100,000` synthetic policy sweeps + unique safety/hysteresis journeys + 24-airport live `verification/ledger.json` replay; explicitly a policy/invariant fuzzer, NOT an empirical human-subjects study).
>   - `node tests/mirofish-crowd.test.mjs` & `node tests/governance-guard.mjs` — Gate 10 MiroFish 1,000-agent crowd psychology/trust regression & Gate 11 version-sync, 3-bucket dead-code, LOC ratchet & immutable-judge PR guard.
>   - `node scripts/paper-benchmark.mjs` — reproduces every Track 1, Track 2, and Track 3 table below directly from public scientific archives.

---

## 1. Track 1 — Untouched 10-Year Multi-Solar-Cycle Space-Weather Benchmark (`2014–2023`)

- **Dataset**: Continuous NASA SPDF `OMNI2` hourly archive (`2014–2023`, **`N = 86,718` hours**; **zero overlap** with `2024–2025` DEV/regression years).
- **Strict Zero Target Leakage**: Pure-L1 inputs only (`kp = 0`, `dst = null`, `ovation = null`, exact 1-hour `r.sigB` matching production, plus `v85`'s zero-fitting O'Brien & McPherron 2000 $Dst^*$ ODE integrated causally from L1 `(V, Bz)`). All Platt calibration parameters, HSS decision thresholds, and the **5-Feature Ridge Logistic GLM** ($\lambda = 1.0$) were fitted **strictly on `2024` DEV (`N = 8,570`h)** and frozen before single-shot evaluation on `2014–2023`.
- **Uncertainty**: 7-day (`168h`) circular block bootstrap (`B = 2,000`) + Diebold-Mariano HAC (Newey-West Bartlett lag = `72h`) on calibrated Brier loss.

### 1.1 Side-by-Side Comparison Against 5 Literature Baselines (`N = 86,718` Untouched Hours)

#### A. Auroral Electrojet Substorms — `AE >= 300 nT` (`Base = 17.53%`)
| Model (Pure L1) | ROC-AUC | PR-AUC | HSS | TSS | CSI | Cal. BSS | ECE | $V(0.10)$ | $V(0.20)$ |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Persistence (`Newell t-1h`) | `0.9106` | `0.7736` | `0.649` | `0.640` | `0.550` | `0.4899` | `0.0122` | `0.5527` | `0.6702` |
| Raw Newell (2007) | `0.8689` | `0.6872` | `0.566` | `0.569` | `0.473` | `0.3842` | `0.0145` | `0.4256` | `0.5820` |
| OVATION-4h (Newell 2009) | `0.9348` | `0.7970` | `0.662` | `0.666` | `0.565` | `0.5165` | `0.0177` | `0.6301` | `0.6952` |
| Burton / O'Brien-McPherron (2000) Dst ODE | `0.8333` | `0.5491` | `0.377` | `0.310` | `0.294` | `0.2127` | `0.0606` | `0.3715` | `0.4349` |
| 5-Feature Ridge GLM (`2024`-trained) | `0.9381` | `0.8064` | `0.676` | `0.665` | `0.577` | `0.5338` | `0.0176` | `0.6363` | `0.7155` |
| **Nordic Aurora Radar `v85`** | **`0.9483`** | **`0.8129`** | **`0.683`** | **`0.669`** | **`0.584`** | **`0.5522`** | `0.0151` | **`0.6844`** | **`0.7335`** |

- **`v85` vs OVATION-4h**: $\Delta\text{ROC} = +0.0135$ (`7d-CI [+0.0122, +0.0148]`), $\Delta\text{PR} = +0.0159$ (`[+0.0134, +0.0197]`), `DM(72h) = -15.84`.
- **`v85` vs 5-Feat Ridge GLM**: $\Delta\text{ROC} = +0.0102$ (`[+0.0089, +0.0113]`), $\Delta\text{PR} = +0.0065$ (`[+0.0051, +0.0094]`), `DM(72h) = -12.27`.

#### B. Strong Auroral Substorms — `AE >= 500 nT` (`Base = 6.74%`)
| Model (Pure L1) | ROC-AUC | PR-AUC | HSS | TSS | CSI | Cal. BSS | ECE | $V(0.10)$ | $V(0.20)$ |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Raw Newell (2007) | `0.9063` | `0.5608` | `0.523` | `0.546` | `0.386` | `0.3385` | `0.0097` | `0.6283` | `0.4751` |
| OVATION-4h (Newell 2009) | `0.9545` | `0.6663` | `0.601` | `0.609` | `0.458` | `0.4361` | `0.0120` | `0.7235` | `0.5706` |
| Burton / OBM (2000) Dst ODE | `0.8757` | `0.3825` | `0.363` | `0.333` | `0.251` | `0.1562` | `0.0151` | `0.4315` | `0.1897` |
| 5-Feature Ridge GLM (`2024`-trained) | `0.9543` | **`0.6844`** | `0.622` | `0.649` | `0.480` | **`0.4643`** | **`0.0076`** | `0.7466` | **`0.6214`** |
| **Nordic Aurora Radar `v85`** | **`0.9641`** | `0.6782` | **`0.624`** | **`0.698`** | **`0.484`** | `0.4628` | `0.0117` | **`0.7678`** | `0.6159` |

- **`v85` vs OVATION-4h**: $\Delta\text{ROC} = +0.0096$ (`[+0.0083, +0.0110]`), $\Delta\text{PR} = +0.0119$ (`[+0.0069, +0.0215]`), `DM(72h) = -7.50`.
- **`v85` vs Ridge GLM**: Beats Ridge on ROC (`+0.0098`, `[+0.0079, +0.0117]`), HSS, TSS (`+0.049`), CSI, and $V(0.10)$; statistically tied on PR (`-0.0062`, CI `[-0.0088, +0.0010]`) and Brier (`DM = +0.64`).

#### C. Global Geomagnetic Activity — `Kp >= 4.0` (`Base = 6.23%`)
| Model (Pure L1) | ROC-AUC | PR-AUC | HSS | TSS | CSI | Cal. BSS | ECE | $V(0.10)$ | $V(0.20)$ |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Raw Newell (2007) | `0.8386` | `0.5103` | `0.472` | `0.417` | `0.334` | `0.2906` | `0.0101` | `0.4827` | `0.3771` |
| OVATION-4h (Newell 2009) | `0.9218` | `0.6085` | `0.529` | `0.457` | `0.382` | `0.3777` | `0.0062` | `0.6097` | `0.4673` |
| Burton / OBM (2000) Dst ODE | `0.8498` | `0.4083` | `0.342` | `0.265` | `0.227` | `0.1858` | `0.0158` | `0.4485` | `0.2350` |
| 5-Feature Ridge GLM (`2024`-trained) | **`0.9554`** | `0.6757` | `0.589` | **`0.633`** | `0.446` | `0.4312` | `0.0157` | **`0.7091`** | **`0.5595`** |
| **Nordic Aurora Radar `v85`** | `0.9483` | **`0.6798`** | **`0.604`** | `0.595` | **`0.458`** | **`0.4527`** | **`0.0054`** | `0.6824` | `0.5541` |

- **`v85` beats Raw Newell (`+0.1097` ROC / `+0.1695` PR, `DM = -15.23`), OVATION-4h (`+0.0265` ROC / `+0.0713` PR, `DM = -13.40`), and Burton ODE (`+0.0985` ROC / `+0.2715` PR, `DM = -13.81`) across ALL 4 solar-cycle phases** — including **Deep Solar Minimum (`2018–2020`, `N = 26,238`, Base = `2.69%`)**: `v85` **`0.9665 / 0.5935`** vs OVATION-4h `0.9469 / 0.5211` vs Raw Newell `0.8628 / 0.4193`.
- Achieves **`3×` better probability calibration** than the 2024-trained Ridge GLM (`ECE = 0.0054` vs `0.0157`, `DM = -2.16`) and highest PR-AUC, HSS, CSI, and BSS.

#### D. Mid-Latitude Ring Current — `Dst <= -50 nT` (`Base = 2.44%`) & `Dst <= -100 nT` (`Base = 0.22%`) — **Closed in `v85` via Zero-Fitting OBM (2000) $Dst^*$ ODE**
| Model (Pure L1, Zero Dst Input) | `Dst <= -50` ROC / PR | `Dst <= -50` HSS / TSS / BSS | `Dst <= -100` ROC / PR | `Dst <= -100` HSS / CSI / BSS |
|---|---:|---:|---:|---:|
| Raw Newell (2007) | `0.8132 / 0.2631` | `0.283 / 0.409 / 0.0687` | `0.9094 / 0.2507` | `0.325 / 0.195 / 0.0502` |
| OVATION-4h (Newell 2009) | `0.9085 / 0.4543` | `0.437 / 0.522 / 0.2102` | `0.9837 / 0.5025` | `0.504 / 0.338 / 0.1723` |
| Burton / OBM (2000) Dst ODE | **`0.9781 / 0.6683`** | **`0.598`** / `0.623` / **`0.4491`** | `0.9947` / **`0.7101`** | `0.681 / 0.517` / **`0.4702`** |
| 5-Feature Ridge GLM (`2024`-trained) | `0.9675 / 0.5643` | `0.500` / **`0.706`** / `0.2476` | **`0.9979`** / `0.6048` | `0.461 / 0.301 / 0.3408` |
| Nordic Radar `v83` (Prior, No ODE) | `0.9274 / 0.4449` | `0.436 / 0.579 / 0.1986` | `0.9895 / 0.4359` | `0.476 / 0.312 / 0.1233` |
| **Nordic Radar `v85` (Pure L1 + OBM $Dst^*$)** | **`0.9779 / 0.6627`** | `0.571` / **`0.700`** / `0.4362` | **`0.9979`** / `0.6727` | **`0.692 / 0.530`** / `0.3876` |

- **Gap Closed (`v83 → v85`)**: Integrating the zero-fitting **O'Brien & McPherron (2000) Ring-Current $Dst^*$ ODE** strictly as a mid-latitude (`neededKp >= 2.5`) pure-L1 fallback when observed Kyoto/MHD `Dst` is unavailable boosted untouched 10-year `Dst <= -50` from **`0.9274 / 0.4449 → 0.9779 / 0.6627`** (`+0.0505` ROC, **`+0.2178` PR**, BSS `0.1986 → 0.4362`) and `Dst <= -100` from **`0.9895 / 0.4359 → 0.9979 / 0.6727`** (`+0.2368` PR, **#1 ROC `0.9979`, #1 HSS `0.692`, #1 CSI `0.530`**).
- **Statistical Parity with Specialized Burton ODE & Decisive Lead Over Ridge GLM**: On `Dst <= -50`, `v85` is statistically indistinguishable from the standalone Burton/OBM ODE ($\Delta\text{ROC} = -0.0002$, CI `[-0.0054, +0.0045]`; $\Delta\text{PR} = -0.0056$, CI `[-0.0339, +0.0297]`; `DM(72h) = +0.82`) while decisively beating the 2024-trained 5-Feature Ridge GLM by **`+0.0984` PR** (`[+0.0620, +0.1502]`, `DM = -9.08`) and OVATION-4h by **`+0.2084` PR** (`DM = -10.20`), with **zero regression** on Arctic `AE >= 300/500` and `Kp >= 4.0`.
- **OMNI2 Oracle Caveat**: NASA OMNI2 is already MVA-propagated to Earth's bow-shock nose and gap-cleaned. Production's 1D ballistic `computeBallisticCoupling` (`1.44e6 / V` without stream-overtaking physics) is audited live in Track 3 and on our rolling prospective GFZ `Hp30` ledger.

---

## 2. Track 2 — True Initialized NWP Cloud Benchmark (`Open-Meteo Previous Runs API`)

To eliminate the stitched-analysis (`0–6h` cycle concatenation) leakage present in standard `past_days=60` APIs, `v83` is evaluated against **9 global airport METAR laser ceilometers** (`ENTC, ENAT, ESNQ, EFRO, BIRK, PAFA, CYZF, NZQN, YMHB`, **45 days**, **`N = 9,711` strictly matched hours**) using **Open-Meteo Previous Runs API** (`day0` `0–24h`, `previous_day1` `24–48h`, `previous_day2` `48–72h`).

### 2.1 True Forecast Error Growth Across Initialized Forecast Runs (`N = 9,711` Matched)
| Initialized Forecast Run | Raw Total MAE | Layered MAE ($\Delta$, 5-day 95% CI) | Bias | All-Sky MAE | False-Clear `P(obs>=75\|pred<=35)` | Overcast Miss `P(pred<=25\|obs>=75)` | Clear-Sky ROC / PR |
|---|---:|---:|---:|---:|---:|---:|---:|
| `Day 0` (`0–24h`, layered available) | `27.8%` | **`24.7%`** (`-3.15%`, `[-3.88, -2.47]`) | `+8.9%` | `20.7%` | `19.1%` | `6.2%` | `0.800 / 0.366` |
| `Prev Day 1` (`24–48h`, total only\*) | `29.5%` | `29.4%` (`-0.05%`, `[-0.10, 0.00]`) | `+16.0%` | `21.7%` | `21.5%` | `6.4%` | `0.762 / 0.335` |
| `Prev Day 2` (`48–72h`, total only\*) | `31.9%` | `31.8%` (`-0.08%`, `[-0.15, -0.01]`) | `+19.6%` | `21.9%` | `25.2%` | `5.6%` | `0.759 / 0.322` |

*\*Archive Disclosure*: Open-Meteo's Previous Runs API archives layered `cloud_cover_low/mid/high` on `Day 0` only (`previous_day1/2` return `null` for sub-layers and archive `cloud_cover` total only). Genuine operational error growth (`27.8% → 29.5% → 31.9%`) is clearly observed.

### 2.2 Causal METAR OI + Front-Gated 6h Bias on True Initialized `previous_day1` (`24–48h` NWP Run)
| Lead | Matched `N` | Raw NWP MAE | **Causal OI MAE ($\Delta$, 5d-CI)** | Naive Persist (All Scopes) | **Unbiased `all-sky` MAE: NWP / OI / Persist** | False-Clear Prec. NWP → OI | Richardson $V_{\text{clr}}(0.20)$ NWP → OI |
|---|---:|---:|---:|---:|---:|---:|---:|
| **`+1h`** | `9,692` | `29.4%` | **`17.1%`** (`-12.34%`, `[-13.57, -11.19]`) | `12.0%` | `21.7%` / **`13.1%`** / `13.4%` | `21.6% →` **`7.6%`** | `0.253 →` **`0.604`** |
| **`+2h`** | `9,678` | `29.4%` | **`20.2%`** (`-9.19%`, `[-10.38, -8.13]`) | `15.8%` | `21.7%` / **`15.5%`** / `17.1%` | `21.6% →` **`8.9%`** | `0.252 →` **`0.533`** |
| **`+3h`** | `9,672` | `29.4%` | **`22.1%`** (`-7.26%`, `[-8.45, -6.34]`) | `18.2%` | `21.7%` / **`16.8%`** / `19.4%` | `21.6% →` **`9.8%`** | `0.250 →` **`0.426`** |
| **`+4h`** | `9,671` | `29.4%` | **`23.5%`** (`-5.90%`, `[-6.77, -5.12]`) | `20.2%` | `21.7%` / **`17.6%`** / `21.2%` | `21.6% →` **`11.7%`** | `0.249 →` **`0.383`** |
| **`+6h`** | `9,654` | `29.4%` | **`25.4%`** (`-4.01%`, `[-4.63, -3.48]`) | `23.7%` | `21.7%` / **`18.7%`** / `24.2%` | `21.7% →` **`16.2%`** | `0.247 →` **`0.302`** |

- **Key Result**: Once ceiling-blind `CAVOK`/`NSC`/`NCD` truncation rows (where Naive Persistence scores a tautological `0%` against `obs=0` while OI intentionally preserves mid-level altostratus) are separated out, **Causal METAR OI beats BOTH initialized NWP AND Naive Persistence on unbiased `all-sky` MAE at every single lead from `+1h` through `+6h`**, cuts False-Clear Precision traps by up to **65%** (`21.6% → 7.6%`), and **more than doubles Richardson (2000) Relative Economic Value $V(0.20)$ (`0.253 → 0.604`)**!
- **Distance Decay Caveat**: These numbers reflect co-located airport sites (`d = 2 km`). Spatial skill decays smoothly with distance from the ceilometer (`exp(-d / 40 km)`, cutoff `55 km`).

---

## 3. Live Prospective Scorecard & `v83` Peer-Review Fixes

Our public rolling 30-day prospective scorecard ([`verification/latest.json`](verification/latest.json) / `/verification/`) enforces strict statistical hygiene as of `v83`:
1. **Strictly Matched-Cohort Comparisons**: `summarizeByLead` reports `oiMatchedLayeredMaePct` and `allSkyOiMaePct` evaluated on the **exact same rows** as `oiMaePct` (never comparing partial-cohort OI against full-cohort NWP).
2. **Independent Geomagnetic Episode Guard**: `smallSampleGuard` requires **`>= 10` independent `Hp30 >= 4.0` episodes separated by `>= 12 hours`** (not 5 autocorrelated 30-min bins) and always reports **PR-AUC** alongside ROC-AUC; `l1V79ScoreRocAuc` runs **only on complete-feature bins** (`speed` + `sigmaB` present).
3. **Same-Model Bias Discipline**: Open-Meteo `runningBias6h` is never subtracted cross-model from Nordic MET Norway `2.5 km MEPS` forecasts (neither in `src/data-client.js` nor in `scripts/generate-verification-scorecard.mjs`).
4. **Mid-Cloud Observation Operator Alignment**: `parseMetarSkyCover` uses `low: 1.00, mid: 1.00, high: 0.30`, matching `computeEffectiveCloud` identically (eliminating the prior `0.72` vs `1.00` `+28%` mid-level overcast bias).
5. **INTERMAGNET Geomagnetic Physics (`src/data-client.js` & `src/aurora-engine.js`)**:
   - Requests `yesterdayUTC` with `dataDuration=2` to eliminate the daily `00:00–01:10 UTC` blackout and supply a **24-hour quiet reference baseline**.
   - Parses IAGA-2002 `Reported` (`XYZF` vs `HDZF`) and projects `(X, Y)` onto the local geomagnetic north unit vector `(X0, Y0) / hypot(X0, Y0)` (fixing declination sign inversion at Scott Base `SBA`, `D ≈ +133°`).
   - Excludes low-latitude Kyoto $Dst$ ring-current observatory `KAK` (`29.4°` magLat) and models mid-latitude stations (`EYR`, `CNB`) with high-pass `[-3h, -45m]` pre-event baselines supporting Mid-Latitude Positive Bays (MPB) while rejecting slow 12-hour diurnal $S_q$ tides.

---

## 4. Historical Offline Archives & Ephemeris Summary

- **IGRF-14 (`n=1..13`, 2025.0) Modified Apex-110 (`1.77 KB` Int8 grid)** vs AACGMv2 (`N = 14,122` Aurorasaurus coords, `94.7%` NA/EU): MAE **`2.88° → 0.236°`** (`|lat| ≥ 58°` MAE `0.144°`; low-lat `|lat| < 30°` max `10.98°` near magnetic dip equator).
- **12-Year Aurorasaurus Sightings (`2014–2025`, `N = 20,318`, cloudless `cloudNow = 5%` assumption)**: ROC-AUC **`0.7739 → 0.8074`** (`+0.0335`, UTC-date cluster CI `[+0.0247, +0.0462]`). *Caveats*: `77.1%` positive skew, `31.1%` from 7 superstorm days, cloudless assumption (on a MERRA-2 real-cloud subset `N = 240`, AUC dropped to `0.6217`, confirming local cloud accuracy dominates real-world sightings).
- **10-Year FMI/MIRACLE `557.7 nm` All-Sky Camera Photometry (`N = 44,870` dark hours, `39.9%` base at `≥ 2 kR`)**: Clear-sky (`N = 16,272`) beats Kp-only on bright arcs `≥ 5 kR` (`0.8885 vs 0.8781`); all-weather UI score trails Kp-only (`0.6512 vs 0.8612`) because the UI intentionally cloud-gates and archived METAR airports were `87–102 km` away.
- **NASA JPL Horizons DE441 Ephemeris (`22` checkpoints, `node tests/benchmark.mjs`)**: Solar elevation MAE **`0.004°`** (max `0.006°`), lunar elevation MAE **`0.298°`** (max `0.74°`), lunar illumination MAE **`0.399%`** (max `1.16%`).

---

## 5. Active Hypotheses Rejected & Open Scientific Limitations

| Rejected / Open Item | Empirical Evidence & Status |
|---|---|
| **Geostationary IR cloud overlay** | Missed Arctic low stratus (`BKN008 OVC012`) & misclassified `-13°C` snow as cloud (**Rejected**). |
| **Standalone `gem_seamless` (2.5 km HRDPS) in Canada** | Winter holdout MAE degraded `23.6% → 40.1%`, False-Clear surged `10.4% → 60.7%` (**Rejected**). |
| **3-hour EMA magnetotail loading / 3h-EMA `sigmaB`** | Degraded 11-yr OMNI2 & created train/eval mismatch (**Rejected**). |
| **Open-Meteo `past_days=60` as `+4h/+6h/+12h` proof** | Stitched `0–6h` analyses; **retracted** as initialized lead proof and replaced by Track 2 Previous Runs API + prospective `verification/ledger.json`. |
| **Pure-L1 `Dst` ring-current recovery** | **Resolved in `v85`**: Zero-fitting O'Brien & McPherron (2000) $Dst^*$ ODE integrated causally into `computeBallisticCoupling` & mid-lat fallback, lifting untouched 10-yr `Dst <= -50` PR `0.4449 → 0.6627` (statistical parity with standalone Burton ODE) and `Dst <= -100` to #1 ROC `0.9979` / #1 HSS `0.692` with zero Arctic regression. |
| **Multi-season prospective cloud archive** | `verification/ledger.json` currently spans weeks; full seasonal winter convergence (`>= 1` full winter) and multi-year raw DSCOVR L1 archival validation remain ongoing. |
| **Human-subjects field usability study** | `tests/field-utility-audit.mjs` is a deterministic policy/invariant fuzzer + ledger replay, NOT an empirical human trial (**Open**; in-app 1-click GitHub/email field sky reports tagged `v85` are live in Trust Sheet). |

---

## 6. Reproducible Verification Commands & Release Gates

```bash
# 1. All 9 CI/CD automated gates (syntax, 104 unit tests, 17,844 copy contracts, 72-storm + 5,000-trial benchmark,
#    9D offline monotonicity Gate D, Decision-Policy & Real-Earth Replay Gate, 27-case UI QA, 27-case E2E, Visual RGB Audit)
for f in src/*.js sw.js scripts/*.mjs tests/*.mjs; do node --check "$f"; done
node --test tests/aurora.test.mjs tests/data-client.test.mjs tests/storage.test.mjs tests/charts-sharecard.test.mjs tests/standby-gps.test.mjs
node tests/copy-contract.mjs
node tests/benchmark.mjs
node tests/anti-overfit-protocol.mjs --offline
node tests/field-utility-audit.mjs
node tests/ui-qa.mjs
node tests/e2e-real-app.mjs
node scripts/visual-audit.mjs --out /tmp/visual-audit

# 2. Paper-grade untouched 10-year Solar Cycle (2014–2023) + True Initialized Previous Runs NWP Benchmark
node scripts/paper-benchmark.mjs
```
