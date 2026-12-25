# Kestrel SSA — Intelligent Space Debris Collision Prediction & Autonomous Avoidance System

A mission-control web prototype for **Space Situational Awareness (SSA)**, orbital conjunction screening, probabilistic collision assessment, autonomous avoidance maneuver optimization, and observation-uncertainty robustness testing. **100% free, open-source, and offline-capable** with real public orbital-element data and locally bundled planetary textures.

## Core Capabilities

1. **Cinematic Launch Screen & Real-Time Orbital Monitoring**
   - Full-viewport **Get Started** screen floating directly over the live auto-rotating 2K Blue/Black Marble 3D Earth with a cursor-stirred orbital particle field, live UTC clock, and live-computed telemetry strip. Click the **Kestrel** logo anytime to return.
   - **3D Globe (`Three.js`):** Local 2K NASA Blue Marble, normal map, oceanic specular glint, Solar System Scope Black Marble night lights, drifting MODIS clouds, tight twilight terminator, outer Rayleigh atmosphere, distant solar disc, orbiting Moon, tilted 3,000-star Milky Way field, sculpted spacecraft + nadir drop-line, tumbling debris shard, 3D teal `Δv` direction arrow, `Focus` / `Follow` / `Polar` camera modes, panel-occluded 3D labels, WebGL context-loss recovery, and hover/click raycasting.
   - **2D Ground Track:** Full-width photographic day/night map with spherical solar terminator, **night-only masked city lights**, Natural Earth borders, ground-station visibility footprints (`ISTRAC Bengaluru`, `SvalSat`, `Goldstone`, `Kwajalein`, `Robledo`, `Tidbinbilla`, `Kourou`, `Poker Flat`, `Kiwi Space Radar`), anti-meridian-split tracks, and compact object legend.

2. **Real TLE, Alpha-5 & CCSDS OMM / GP JSON Ingestion**
   - Strict modulo-10 checksum verification, implied-decimal $B^*$ drag parsing, **Alpha-5 NORAD ID decoding (`100,000`–`339,999`)**, **CCSDS OMM / GP JSON** parsing, and decayed-object filtering (`perigee < 80 km`).
   - Bundled offline snapshot of **172 real public CelesTrak objects**, one-click live CelesTrak refresh (**OMM JSON → TLE fallback**), and **paste / upload / drag-and-drop (`.tle`, `.txt`, `.json`)** ingestion.

3. **Multi-Stage Conjunction Screening & Adaptive Risk Ranking**
   - Perigee/apogee radial shell filter → vectorized SGP4 trajectory grid (including **epoch & horizon boundary minima**) → golden-section **TCA** refinement → docked-module filter (`<50 m/s & <1 km`) & station-stack deduplication (`+N stack`).
   - Combined 3D RTN covariance projected onto the **2D encounter B-plane** ($\xi, \zeta$), eigenvalue decomposition, Mahalanobis distance $d_M$, **Foster (1992) $16\times 32$ Gauss-Legendre polar quadrature**, Chan cross-check, and **Alfano $P_{c,\max}$** probability-dilution bound.
   - Live screening pruning stats (`pairs · % pruned · ms`) and exportable **CCSDS 508.0-B-1 CDM** in both **JSON** and **KVN (`REF_FRAME = TEME`)**.

4. **Autonomous Avoidance Maneuver Optimizer**
   - **Clohessy-Wiltshire (Hill's)** burn direction seeding aligned with the B-plane covariance minor axis across `3-axis`, `In-track`, and `Normal` policies.
   - Verified via independent **delta-Cowell RK4+$J_2$ propagation with optional USSA-76 exponential atmospheric drag**, **true shifted post-burn TCA refinement**, **Tsiolkovsky** propellant mass, Hohmann **`Return Δv`** mission-restoration cost, and **full-catalog secondary conjunction screening** (with conflict `Pc` warnings).
   - Interactive **Pareto trade frontier** (hover crosshair + readout), before/after **B-plane plot**, zoomed hyperbolic **separation curve**, expandable full candidate table, and dashed 3D post-burn orbit + `Δv` arrow.

5. **Observation Robustness & Stress-Test Lab**
   - Deterministic seeded Monte Carlo simulation (`Mulberry32` + Box-Muller Gaussian) testing TLE staleness, position/velocity sensor noise, missing $B^*$ drag, optical precision rounding, and **editable alert gates (`Pc` & `km`)**.
   - Interactive **0–14 day staleness & probability-dilution curve** with hover crosshair, confusion matrix, miss percentiles (`p10`/`p50`/`p90`), and perturbed B-plane scatter.

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play / pause simulation |
| `J` / `K` | Next / previous conjunction |
| `F` | Focus camera on TCA pair |
| `V` | Toggle orbital chase (`Follow`) camera |
| `R` | Reset hero globe camera |
| `M` | Toggle 3D globe / 2D map (Orbit) |
| `C` | Collapse / restore floating panels |
| `1`–`4` | Switch tabs (`Orbit`, `Maneuvers`, `Robustness`, `Catalog`) |
| `?` | Open / close shortcuts & aerospace glossary |
| `Esc` | Close modal or mobile drawer |

## Quick Start

```bash
npm install
npm test           # Run Vitest suite (14 tests)
npm run typecheck  # Strict TypeScript check
npm run build      # Production bundle
npm run dev        # Start local dev server
```

## Validation Suite (`10 / 10` Live Checks in `Catalog`)

1. TLE Modulo-10 Checksum Integrity
2. SGP4 Vis-Viva Orbital Speed Check
3. RK4 + J2 Specific Energy Stability
4. Foster 2D B-Plane Analytical Benchmark (vs exact Rayleigh CDF)
5. Alfano $P_{c,\max}$ Upper-Bound Invariant
6. Clohessy-Wiltshire Half-Orbit Identity
7. Tsiolkovsky Propellant Equation Check
8. Vallado Reference ISS TLE Decode
9. **SGP4 vs RK4+J2 1-Orbit Cross-Check**
10. **CCSDS OMM JSON & Alpha-5 ID Decode**

## Architecture & Credits

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, `@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono`, `lucide-react`, React `ErrorBoundary`
- **3D & Mapping:** `three`, `world-atlas`, `topojson-client`
- **Astrodynamics:** `satellite.js` plus custom RTN/B-plane, Foster 2D quadrature, Alfano $P_{c,\max}$, RK4+$J_2$+drag Cowell integrator, and Clohessy-Wiltshire optimizer
- **Orbital Data:** CelesTrak public GP/TLE & OMM feeds (bundled offline snapshot + live refresh)
- **Planetary Textures (local `public/textures/`):**
  - `earth_day_2k.jpg`, `earth_normal_2k.jpg`, `earth_specular_2k.jpg` — NASA Blue Marble via Three.js (MIT)
  - `sss_night_2k.jpg`, `sss_clouds_2k.jpg` — Solar System Scope Earth Black Marble & MODIS Clouds (**CC BY 4.0**)

## Physical Realism & Limitations

- Benchmark scenarios (`OPS-ALPHA · Benchmark`, `ISS-04 · Station corridor`) combine the real 172-object CelesTrak catalog with physics-synthesized interceptor TLEs inverted onto real spacecraft SGP4 states via fixed-point Brouwer-to-osculating iteration so every TCA, $P_c$, $\Delta v$, and secondary conflict is genuinely computed. Switch to `CATALOG-RAW · Public TLE` to screen only unmodified public TLEs.
- Public GP/TLE catalogs omit full $6\times 6$ covariance matrices; Kestrel models RTN $1\sigma$ uncertainty using an empirical altitude- and class-aware drag-growth envelope inspired by NASA CARA / Vallado studies.
- SGP4 state vectors exported in CDM `.kvn` are faithfully labeled `REF_FRAME = TEME`. On the 3D globe, $3\sigma$ covariance ellipsoids are visually scaled so sub-kilometer volumes remain legible relative to Earth's radius; the B-plane plot displays exact unscaled metric geometry.
