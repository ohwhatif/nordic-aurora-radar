# AGENTS.md — Nordic Aurora Radar Constitution

Static zero-build ES-module PWA + scientific aurora forecasting engine (`src/`). Live at `https://ohwhatif.com/nordic-aurora-radar/`.

## 1. Non-Negotiable Physics & Architecture Invariants
- **Physics-first, single-channel scoring**: `src/aurora-engine.js` computes geomagnetic intensity from first-principles magnetospheric coupling (Newell `v^(4/3) B_T^(2/3) sin^(8/3)(theta/2)`, 120m/360m/720m preconditioning, O'Brien-McPherron `Dst*`, Borovsky `sigmaB`, `Pdyn` shock). Never stack redundant double-counting heuristics.
- **No blind changes to physics**: Every physics/model edit MUST prove strict parity or gain on out-of-sample real-world benchmarks (`scripts/paper-benchmark.mjs` & `tests/anti-overfit-protocol.mjs`) before merge.
- **No circular validation or lookahead leakage**:
  - Pure-L1 evaluations MUST strip ground `kp` and `dst` (`kp: 0, dst: null`).
  - Historical METAR matching MUST use strictly causal `[hrKey - 35m, hrKey]` bucketing (never symmetric `±20m` future lookahead).
  - Never use `Number(val)` on nullable fields (use `toFinite()` so `null` never becomes `0%` clear sky).
  - Never compare metrics across mismatched cohorts (always compare matched-cohort pairs).
- **Version & SW cache lockstep**: Whenever any file in `sw.js` `SHELL_ASSETS` changes, bump `ENGINE_VERSION` in `src/aurora-engine.js`, `CACHE_NAME` in `sw.js`, and `tests/aurora.test.mjs` together.
- **Verbatim Real-API Golden Fixture Rule (Anti-Mock-Blindspot)**: Never validate third-party API parsers solely with programmer-imagined synthetic mocks. Every external feed parser (NOAA SWPC, MET Norway, Open-Meteo, METAR, FMI/USGS/AWUK/INTERMAGNET) MUST be tested against verbatim real-world payloads in `tests/fixtures/live-api-golden.json` AND audited semantically on live feeds via `tests/live-smoke.test.mjs` + `tests/state-machine-audit.mjs`.

## 2. User-Facing Copy & Decision Safety Invariants
- Natural Taiwanese Traditional Chinese (`zh`) and plain English (`en`). Zero engineering jargon (`OI`, `BMA`, `MEPS`, `NWP`, `AUC`, `Hp30`, `C0`) in traveler UI copy.
- **Zero em-dash (`—`)** in EN user-facing strings (use `·`, `:`, or commas).
- **Mobility & weather safety**: Never tell `on-foot` or `roadless` travelers to drive; never promote a corridor with blizzard/gale hazards; never show `go` during daylight (`sunAlt >= -4°`) or severe overcast.
- **Share card parity (INV-13)**: When an active G-scale storm watch coincides with a low current score (`total < 25`), the share/banner copy MUST explicitly clarify that the storm is **forecast for later** (never imply an active storm right now).

## 3. Immutable Judge Rule (Anti-Reward-Hacking)
Never weaken, delete, or alter thresholds in the following immutable benchmark judges to make a failing change pass:
- `tests/anti-overfit-protocol.mjs`
- `tests/copy-contract.mjs`
- `scripts/paper-benchmark.mjs`
- `tests/governance-guard.mjs`
- `tests/fixtures/historical-events.json`, `astronomy-reference.json`, `omni2-historical-storms.json`

PRs touching any file above are blocked by Gate 11 unless explicitly labeled `allow-benchmark-update` after human review.

## 4. Mandatory Local Verification Before Commit
Run every blocking CI gate locally (0 skipped, 0 failures):
```bash
for f in src/*.js sw.js scripts/*.mjs tests/*.mjs; do node --check "$f"; done
node --test tests/aurora.test.mjs tests/data-client.test.mjs tests/storage.test.mjs tests/charts-sharecard.test.mjs tests/standby-gps.test.mjs
node tests/copy-contract.mjs
node tests/benchmark.mjs
node tests/anti-overfit-protocol.mjs --offline
node tests/field-utility-audit.mjs
node tests/mirofish-crowd.test.mjs
node tests/governance-guard.mjs
node tests/state-machine-audit.mjs
node tests/i18n-contract.mjs
node tests/ui-qa.mjs
node tests/e2e-real-app.mjs
node scripts/visual-audit.mjs --out /tmp/visual-audit-out
```
Before pushing: `git fetch origin`, rebase if the 6h verification bot committed to `main`, push with a standalone `git push`, then verify GitHub Actions CI, Pages deploy, and live CDN `sw.js`.

## 5. Periodic Self-Improvement Skills
- Trigger `physics-first-refactor` when `src/aurora-engine.js` grows near its LOC ratchet, `weekly-self-audit` flags skill drift or dead exports, or after 3+ consecutive patches.
- Trigger `mirofish-crowd-audit` before major UX/copy overhauls or whenever `weekly-self-audit` flags real-earth traveler friction.
