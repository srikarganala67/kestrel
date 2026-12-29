# Kestrel SSA — Intelligent Space Debris Collision Prediction & Autonomous Avoidance System

[![CI](https://github.com/srikarganala67/kestrel/actions/workflows/ci.yml/badge.svg)](https://github.com/srikarganala67/kestrel/actions/workflows/ci.yml)

**Live Demo:** **[kestrel-iota-gules.vercel.app](https://kestrel-iota-gules.vercel.app)** · **Backend API:** [kestrel-baiz.onrender.com](https://kestrel-baiz.onrender.com) · **Health Check:** [`/api/health`](https://kestrel-baiz.onrender.com/api/health)

A full-stack mission-control prototype for **Space Situational Awareness (SSA)**, orbital conjunction screening, probabilistic collision assessment, autonomous avoidance maneuver optimization, and observation-uncertainty robustness testing. **100% free, open-source, and offline-capable** with real public orbital-element data and locally bundled planetary textures.

## Screenshots

![Kestrel SSA Get Started launch screen over live 3D Earth](docs/screenshots/get-started.png)

| Live 3D Conjunction Console | Close-Up 3D Replay Pass (`T−44s`) |
| :---: | :---: |
| ![Orbit 3D console](docs/screenshots/orbit-3d-console.png) | ![Replay pass close-up](docs/screenshots/replay-pass.png) |

| Post-Burn `Δv` Orbit & Before/After Card | Full-Width 2D Day/Night Ground Track |
| :---: | :---: |
| ![Post-burn 3D orbit](docs/screenshots/post-burn.png) | ![2D photographic ground track](docs/screenshots/ground-track-2d.png) |

| Avoidance Maneuver Optimizer (Pareto & B-Plane) | Observation Robustness & Dilution Lab |
| :---: | :---: |
| ![Maneuver optimizer](docs/screenshots/maneuver-studio.png) | ![Robustness lab](docs/screenshots/robustness-lab.png) |

| Catalog & `10/10` Live Physics Validation | Mobile Responsive (`390 × 844`) |
| :---: | :---: |
| ![Catalog and validation](docs/screenshots/catalog-validation.png) | <img src="docs/screenshots/mobile-get-started.png" width="240" alt="Mobile Get Started screen" /> <img src="docs/screenshots/mobile-orbit.png" width="240" alt="Mobile 3D Orbit console" /> |

## System Architecture

```mermaid
flowchart LR
    U["Browser User"] --> V["Vercel (Frontend)\nReact 19 · Vite · Three.js"]
    V -- "VITE_API_BASE_URL\nGET /api/snapshot" --> R["Render (Backend)\nNode.js 20+ · Zero-Dep API"]
    R -- "15m TTL Cache\nOMM JSON -> TLE fallback" --> C["CelesTrak Public\nGP / OMM Feeds"]
    V -. "Graceful offline fallback\n(172 bundled objects)" .-> S["src/data/realTleSnapshot.ts"]
```

- **Frontend (`/` → Vercel):** Full astrodynamics computation runs locally in the browser (`satellite.js` SGP4/SDP4, RK4+$J_2$+drag, Foster 2D `Pc`, Clohessy-Wiltshire optimizer, seeded Monte Carlo robustness) alongside the 4K photorealistic Three.js 3D globe and 4K 2D photographic ground-track map.
- **Backend (`/server` → Render):** Zero-dependency Node.js HTTP API solving browser CORS, rate-limiting, and CelesTrak caching (`15 min` TTL + stale-if-error fallback), plus a server-side TLE/OMM validation endpoint.

---

## Core Capabilities

1. **Scrollable Showcase & Real-Time Visualization**
   - Full-viewport **Get Started** landing page floating over the live sunlit 4K 3D Earth with floating pill navigation, animated mobile drawer, single primary CTA, capability cards, word-by-word scroll tagline reveal, method steps, live `10/10` physics proof, FAQ, and minimal footer. Click the **Kestrel** logo from any tab to return.
   - **3D Globe (`Three.js`):** Local 4K (`4096×2048`) Solar System Scope/NASA day, cloud, and night maps, normal-mapped terrain relief, drifting cloud drop shadows, dual-lobe Schlick Fresnel ocean glint, dual-layer ISS atmospheric limb (bright inner Rayleigh band + outer cobalt exosphere), thresholded golden city lights with cloud-base urban glow, Earthshine ambient lift, cratered Moon (`moon_1k.jpg`), distant solar disc, tilted 3,000-star Milky Way field, sculpted spacecraft + nadir drop-line, tumbling debris shard, 3D teal `Δv` direction arrow, `Focus` / `Follow` / `Polar` cameras, panel-occluded 3D labels, WebGL context-loss recovery, and hover/click raycasting.
   - **2D Ground Track:** Full-width photographic day/night map with exact spherical solar terminator, night-only masked city lights, Natural Earth borders, ground-station visibility footprints (`ISTRAC Bengaluru`, `SvalSat`, `Goldstone`, `Kwajalein`, `Robledo`, `Tidbinbilla`, `Kourou`, `Poker Flat`, `Kiwi Space Radar`), anti-meridian-split tracks, and top-center legend pill.

2. **Real TLE, Alpha-5 & CCSDS OMM / GP JSON Ingestion**
   - Strict modulo-10 checksum verification, implied-decimal $B^*$ drag parsing, **Alpha-5 NORAD IDs (`100,000`–`339,999`)**, **CCSDS OMM / GP JSON** parsing, and decayed-object filtering (`perigee < 80 km`).
   - Bundled offline snapshot of **172 real public CelesTrak objects**, one-click live refresh (**Render API proxy → direct CelesTrak OMM/TLE fallback → offline snapshot**), and **paste / upload / drag-and-drop (`.tle`, `.txt`, `.json`)** ingestion.

3. **Multi-Stage Conjunction Screening & Adaptive Risk Ranking**
   - Perigee/apogee radial shell filter → vectorized SGP4 grid (including **epoch & horizon boundary minima**) → golden-section **TCA** refinement → docked-module filter (`<50 m/s & <1 km`) & station-stack deduplication (`+N stack`).
   - Combined 3D RTN covariance projected onto the **2D encounter B-plane** ($\xi, \zeta$), eigenvalue decomposition, Mahalanobis distance $d_M$, **Foster (1992) $16\times 32$ Gauss-Legendre polar quadrature**, Chan cross-check, and **Alfano $P_{c,\max}$** probability-dilution bound.
   - Live screening pruning stats (`pairs · % pruned · time`) and exportable **CCSDS 508.0-B-1 CDM** in both **JSON** and **KVN (`REF_FRAME = TEME`)**.

4. **Autonomous Avoidance Maneuver Optimizer**
   - **Clohessy-Wiltshire (Hill's)** burn direction seeding aligned with the B-plane covariance minor axis across `3-axis`, `In-track`, and `Normal` policies.
   - Verified via independent **delta-Cowell RK4+$J_2$ propagation with optional USSA-76 exponential atmospheric drag**, **true shifted post-burn TCA refinement**, **Tsiolkovsky** propellant mass, Hohmann **`Return Δv`** mission-restoration cost, and **full-catalog secondary conjunction screening**.
   - Interactive **Pareto trade frontier** (hover crosshair + readout), before/after **B-plane plot**, zoomed hyperbolic **separation curve**, expandable full candidate table, secondary-conflict warnings, and dashed 3D post-burn orbit + `Δv` arrow.

5. **Observation Robustness & Stress-Test Lab**
   - Deterministic seeded Monte Carlo simulation (`Mulberry32` + Box-Muller Gaussian) testing TLE staleness, position/velocity sensor noise, dropped $B^*$ drag, optical precision rounding, and **editable alert gates (`Pc` & `km`)**.
   - Interactive **0–14 day staleness & probability-dilution curve** with hover crosshair, confusion matrix, miss percentiles (`p10`/`p50`/`p90`), and perturbed B-plane scatter.

---

## Backend API (`server/index.mjs` on Render)

Zero third-party dependencies (`node >= 20`, `<40 MB` RAM, per-IP rate limit `60 req/min`, strict CORS allowlist).

| Endpoint | Method | Description |
| --- | --- | --- |
| `/` | `GET` | Service metadata and endpoint catalog |
| `/api/health` | `GET` | Render health check (`status`, `uptimeSec`, `cachedGroups`, `node`) |
| `/api/groups` | `GET` | Supported CelesTrak groups and cache timestamps |
| `/api/catalog?group=stations&limit=25` | `GET` | Cached CORS-safe proxy to CelesTrak GP JSON (with TLE fallback) |
| `/api/snapshot` | `GET` | Merged 5-group live catalog in one round-trip |
| `/api/validate-tle` | `POST` | Validates 2LE/3LE checksums or CCSDS OMM JSON (`<= 256 KB`) |

---

## Deployment (Vercel Frontend + Render Backend)

### 1. Deploy Backend to **Render** (Free Tier)
1. Go to [Render Dashboard](https://dashboard.render.com) → **New +** → **Blueprint** (or **Web Service**).
2. Connect GitHub repo **`https://github.com/srikarganala67/kestrel`**.
3. Render reads [`render.yaml`](render.yaml) automatically:
   - **Root Directory:** `server`
   - **Build Command:** *(empty — zero dependencies)*
   - **Start Command:** `node index.mjs`
   - **Health Check Path:** `/api/health`
4. After deploy completes, copy your backend URL (e.g. `https://kestrel-ssa-api.onrender.com`) and verify `/api/health` returns `{ "status": "ok" }`.

### 2. Deploy Frontend to **Vercel** (Hobby Free Tier)
1. Go to [Vercel Dashboard](https://vercel.com/new) → import **`srikarganala67/kestrel`**.
2. Vercel detects [`vercel.json`](vercel.json) automatically (`npm ci` → `npm run build` → `dist/`).
3. Under **Environment Variables**, add:
   - `VITE_API_BASE_URL` = `https://<your-render-service>.onrender.com` *(no trailing slash)*
4. Click **Deploy** and copy your live Vercel URL (e.g. `https://kestrel-xyz.vercel.app`).

### 3. Lock Down CORS on Render
1. In Render → your `kestrel-ssa-api` service → **Environment**, set:
   - `ALLOWED_ORIGINS` = `https://kestrel-iota-gules.vercel.app,http://localhost:5173`
2. Save (Render auto-restarts). Note: Render Free tier spins down after inactivity and wakes in ~20–40s; Kestrel's frontend automatically falls back to direct CelesTrak or its 172-object offline bundle during cold starts.

---

## Environment Variables

| Service | Variable | Example / Default | Purpose |
| --- | --- | --- | --- |
| Vercel (Frontend) | `VITE_API_BASE_URL` | `https://kestrel-baiz.onrender.com` | Points live catalog refresh to Render proxy (optional; blank uses fallback) |
| Render (Backend) | `PORT` | `8787` *(auto-injected by Render)* | Listening HTTP port |
| Render (Backend) | `CACHE_TTL_SEC` | `900` | In-memory cache TTL per CelesTrak group (seconds) |
| Render (Backend) | `ALLOWED_ORIGINS` | `https://your-app.vercel.app` | Comma-separated CORS allowlist (defaults to `localhost`, `127.0.0.1`, `*.vercel.app`) |

---

## Local Development

```bash
# 1. Frontend
npm install
npm test           # Run Vitest suite (14 tests)
npm run typecheck  # Strict TypeScript check
npm run build      # Production bundle
npm run dev        # http://localhost:5173

# 2. Backend API (optional — separate terminal)
node server/index.mjs   # http://localhost:8787/api/health
```

To test frontend → local backend locally, create `.env.local` with:

```env
VITE_API_BASE_URL=http://localhost:8787
```

---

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

---

## Verification & Validation Suite (`10 / 10` Live Checks in `Catalog`)

1. TLE Modulo-10 Checksum Integrity
2. SGP4 Vis-Viva Orbital Speed Check
3. RK4 + J2 Specific Energy Stability
4. Foster 2D B-Plane Analytical Benchmark (vs exact Rayleigh CDF)
5. Alfano $P_{c,\max}$ Upper-Bound Invariant
6. Clohessy-Wiltshire Half-Orbit Identity
7. Tsiolkovsky Propellant Equation Check
8. Vallado Reference ISS TLE Decode
9. SGP4 vs RK4+J2 1-Orbit Cross-Check
10. CCSDS OMM JSON & Alpha-5 ID Decode

---

## Credits & Physical Realism

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, `@fontsource/geist-sans`, `@fontsource/geist-mono`, `@phosphor-icons/react`, React `ErrorBoundary`
- **Backend:** Native Node.js ESM HTTP API (`server/index.mjs`, zero runtime dependencies)
- **3D & Mapping:** `three`, `world-atlas`, `topojson-client`
- **Astrodynamics:** `satellite.js` plus custom RTN/B-plane, Foster 2D quadrature, Alfano $P_{c,\max}$, RK4+$J_2$+drag Cowell integrator, and Clohessy-Wiltshire optimizer
- **Orbital Data:** CelesTrak public GP/TLE & OMM feeds
- **Planetary Textures (`public/textures/`):**
  - `earth_day_4k.jpg`, `earth_clouds_4k.jpg`, `earth_night_4k.jpg`, `moon_1k.jpg` — Solar System Scope / NASA Blue Marble & Black Marble (**CC BY 4.0**)
  - `earth_normal_2k.jpg`, `earth_specular_2k.jpg` — NASA Blue Marble via Three.js (MIT)
- **Limitations:** Benchmark scenarios (`OPS-ALPHA · Benchmark`, `ISS-04 · Station corridor`) pair the real 172-object CelesTrak catalog with physics-synthesized interceptor TLEs inverted onto real spacecraft SGP4 states so every TCA, $P_c$, $\Delta v$, and secondary check is computed live. Public GP catalogs omit full $6\times 6$ covariance matrices; RTN $1\sigma$ uncertainty is modeled empirically. Exported CDM `.kvn` vectors are truthfully tagged `REF_FRAME = TEME`.
