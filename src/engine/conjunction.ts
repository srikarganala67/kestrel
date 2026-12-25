import type {
  ConjunctionEvent,
  OrbitalObject,
  RiskBreakdown,
  RiskTier,
  ScreeningStats,
  Vec3,
} from '../types/orbital';
import {
  MISS_ACTION_KM,
  MISS_EMERGENCY_KM,
  MISS_WATCH_KM,
  MS_PER_HOUR,
  PC_ACTION,
  PC_EMERGENCY,
  PC_WATCH,
  RAD2DEG,
} from './constants';
import {
  buildBPlane,
  buildRtnBasis,
  eciToRtn,
  estimateCovarianceRTN,
  vDist,
  vDot,
  vNorm,
  vSub,
} from './frameMath';
import { computeAlfanoApproxPc, computeFosterPc, computePcMax } from './probability';
import { propagateSgp4 } from './propagator';

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Determine operational risk tier using NASA CARA / CCSDS-aligned Pc & miss bands,
 * elevated when covariance realism indicates stale data dilution.
 */
export function classifyRiskTier(
  pcFoster: number,
  missKm: number,
  pcMax: number,
  staleWarning: boolean
): RiskTier {
  if (pcFoster >= PC_EMERGENCY || (missKm <= MISS_EMERGENCY_KM && pcMax >= PC_EMERGENCY)) {
    return 'EMERGENCY';
  }
  if (
    pcFoster >= PC_ACTION ||
    missKm <= MISS_ACTION_KM ||
    (staleWarning && pcMax >= PC_EMERGENCY && missKm <= 3.5)
  ) {
    return 'ACTION';
  }
  if (pcFoster >= PC_WATCH || missKm <= MISS_WATCH_KM) {
    return 'WATCH';
  }
  return 'NOMINAL';
}

/**
 * Adaptive multi-factor risk ranking score (0..100).
 * Dynamically adapts weights when data is stale (shifts weight from nominal Pc
 * toward Pc_max / uncertainty realism & geometric miss distance to avoid
 * probability-dilution blind spots!).
 */
export function computeAdaptiveRiskBreakdown(params: {
  pcFoster: number;
  pcMax: number;
  missKm: number;
  timeToTcaHours: number;
  relativeSpeedKmS: number;
  maxEpochAgeDays: number;
  assetCriticality: number;
}): RiskBreakdown {
  const {
    pcFoster,
    pcMax,
    missKm,
    timeToTcaHours,
    relativeSpeedKmS,
    maxEpochAgeDays,
    assetCriticality,
  } = params;

  const isDiluted = maxEpochAgeDays > 4 && pcMax > pcFoster * 5;
  const weights = isDiluted
    ? { pc: 0.28, miss: 0.22, urgency: 0.16, energy: 0.08, uncertainty: 0.16, asset: 0.10 }
    : { pc: 0.40, miss: 0.18, urgency: 0.16, energy: 0.08, uncertainty: 0.08, asset: 0.10 };

  // Log-scaled Pc score: 1e-9 -> 0, 1e-3 -> 100 (uses blended Pc_max if diluted)
  const effectivePc = isDiluted ? Math.sqrt(Math.max(1e-12, pcFoster * pcMax)) : pcFoster;
  const pcScore = clamp01((Math.log10(Math.max(1e-10, effectivePc)) + 9) / 6) * 100;

  // Miss distance score: 15 km -> 0, <= 0.1 km -> 100
  const missScore = clamp01(1 - Math.log10(Math.max(0.1, missKm) / 0.1) / Math.log10(150)) * 100;

  // Time-to-TCA urgency: <= 0.5h -> 100, >= 72h -> 10
  const hours = Math.max(0, timeToTcaHours);
  const urgencyScore = clamp01(Math.exp(-hours / 16)) * 90 + 10;

  // Kinetic encounter energy proxy (relative speed 0..16 km/s -> 0..100)
  const energyScore = clamp01(relativeSpeedKmS / 15.5) * 100;

  // Uncertainty / staleness risk (0 days -> 12, 10+ days -> 100)
  const uncertaintyScore = clamp01(0.12 + 0.88 * Math.min(1, maxEpochAgeDays / 10)) * 100;

  // Primary spacecraft criticality (station=100, EO=90, active=70, debris=20)
  const assetScore = clamp01(assetCriticality) * 100;

  const total = Math.round(
    (pcScore * weights.pc +
      missScore * weights.miss +
      urgencyScore * weights.urgency +
      energyScore * weights.energy +
      uncertaintyScore * weights.uncertainty +
      assetScore * weights.asset) *
      10
  ) / 10;

  return {
    total: Math.min(100, Math.max(0, total)),
    pcScore: Math.round(pcScore),
    missScore: Math.round(missScore),
    urgencyScore: Math.round(urgencyScore),
    energyScore: Math.round(energyScore),
    uncertaintyScore: Math.round(uncertaintyScore),
    assetScore: Math.round(assetScore),
    weights,
  };
}

/**
 * Refine time of closest approach (TCA) inside [tLeft, tRight] via Golden-Section Search.
 */
function refineTca(
  primary: OrbitalObject,
  secondary: OrbitalObject,
  tLeft: number,
  tRight: number,
  iterations = 24
): { tcaMs: number; distKm: number; r1: Vec3; v1: Vec3; r2: Vec3; v2: Vec3 } | null {
  const phi = 0.6180339887498949;
  let a = tLeft;
  let b = tRight;
  let c = b - phi * (b - a);
  let d = a + phi * (b - a);

  const evalAt = (t: number) => {
    const s1 = propagateSgp4(primary, t);
    const s2 = propagateSgp4(secondary, t);
    if (!s1 || !s2) return null;
    return { dist: vDist(s1.position, s2.position), s1, s2, t };
  };

  let ec = evalAt(c);
  let ed = evalAt(d);
  if (!ec || !ed) return null;

  for (let i = 0; i < iterations && b - a > 15; i++) {
    if (ec.dist < ed.dist) {
      b = d;
      d = c;
      ed = ec;
      c = b - phi * (b - a);
      const next = evalAt(c);
      if (!next) break;
      ec = next;
    } else {
      a = c;
      c = d;
      ec = ed;
      d = a + phi * (b - a);
      const next = evalAt(d);
      if (!next) break;
      ed = next;
    }
  }

  const best = ec.dist <= ed.dist ? ec : ed;
  return {
    tcaMs: best.t,
    distKm: best.dist,
    r1: best.s1.position,
    v1: best.s1.velocity,
    r2: best.s2.position,
    v2: best.s2.velocity,
  };
}

/**
 * Evaluate full ConjunctionEvent geometry, B-plane covariance, Pc, and adaptive risk score
 * for a given pair and refined TCA.
 */
export function buildConjunctionEvent(params: {
  id: string;
  scenarioId: string;
  primary: OrbitalObject;
  secondary: OrbitalObject;
  tcaMs: number;
  refEpochMs: number;
  primaryPosEci: Vec3;
  primaryVelEci: Vec3;
  secondaryPosEci: Vec3;
  secondaryVelEci: Vec3;
  screeningNote?: string;
}): ConjunctionEvent {
  const {
    id,
    scenarioId,
    primary,
    secondary,
    tcaMs,
    refEpochMs,
    primaryPosEci,
    primaryVelEci,
    secondaryPosEci,
    secondaryVelEci,
    screeningNote,
  } = params;

  const rRelEci = vSub(secondaryPosEci, primaryPosEci);
  const vRelEci = vSub(secondaryVelEci, primaryVelEci);
  const missDistanceKm = vNorm(rRelEci);
  const relativeSpeedKmS = vNorm(vRelEci);

  const primaryBasis = buildRtnBasis(primaryPosEci, primaryVelEci);
  const secondaryBasis = buildRtnBasis(secondaryPosEci, secondaryVelEci);
  const rtnDeltaKm = eciToRtn(rRelEci, primaryBasis);

  const primaryCov = estimateCovarianceRTN(primary, tcaMs);
  const secondaryCov = estimateCovarianceRTN(secondary, tcaMs);

  const combinedCovRTN: Vec3 = {
    x: Math.hypot(primaryCov.sigmaR, secondaryCov.sigmaR),
    y: Math.hypot(primaryCov.sigmaT, secondaryCov.sigmaT),
    z: Math.hypot(primaryCov.sigmaN, secondaryCov.sigmaN),
  };

  const hbrKm = Math.max(0.004, primary.hardBodyRadiusKm + secondary.hardBodyRadiusKm);
  const bPlane = buildBPlane(
    rRelEci,
    vRelEci,
    primaryPosEci,
    primaryCov,
    secondaryCov,
    primaryBasis,
    secondaryBasis,
    hbrKm
  );

  const pcFoster = computeFosterPc(bPlane);
  const pcAlfano = computeAlfanoApproxPc(bPlane);
  const pcMax = computePcMax(bPlane);

  const maxEpochAgeDays = Math.max(primaryCov.epochAgeDays, secondaryCov.epochAgeDays);
  const staleWarning = maxEpochAgeDays > 4.0;
  const timeToTcaHours = (tcaMs - refEpochMs) / MS_PER_HOUR;

  const v1n = vNorm(primaryVelEci);
  const v2n = vNorm(secondaryVelEci);
  const cosAng = Math.max(-1, Math.min(1, vDot(primaryVelEci, secondaryVelEci) / Math.max(1e-9, v1n * v2n)));
  const approachAngleDeg = Math.acos(cosAng) * RAD2DEG;

  const riskTier = classifyRiskTier(pcFoster, missDistanceKm, pcMax, staleWarning);
  const riskBreakdown = computeAdaptiveRiskBreakdown({
    pcFoster,
    pcMax,
    missKm: missDistanceKm,
    timeToTcaHours,
    relativeSpeedKmS,
    maxEpochAgeDays,
    assetCriticality: Math.max(primary.criticality, secondary.criticality),
  });

  // Sample high-resolution separation curve [-8s .. +8s] around TCA (33 points, 0.5s step)
  // At typical 10-14 km/s LEO closing speeds, +-8s spans ~100 km and cleanly resolves the hyperbolic TCA dip.
  const separationSamples: { offsetSec: number; distKm: number }[] = [];
  for (let i = -16; i <= 16; i++) {
    const offsetSec = i * 0.5;
    const s1 = propagateSgp4(primary, tcaMs + offsetSec * 1000);
    const s2 = propagateSgp4(secondary, tcaMs + offsetSec * 1000);
    if (s1 && s2) {
      separationSamples.push({ offsetSec, distKm: vDist(s1.position, s2.position) });
    }
  }

  return {
    id,
    scenarioId,
    primaryId: primary.id,
    secondaryId: secondary.id,
    primaryName: primary.name,
    secondaryName: secondary.name,
    primaryClass: primary.objectClass,
    secondaryClass: secondary.objectClass,
    tcaMs,
    tcaIso: new Date(tcaMs).toISOString(),
    timeToTcaHours,
    missDistanceKm,
    relativeSpeedKmS,
    rtnDeltaKm,
    primaryPosEci,
    secondaryPosEci,
    primaryVelEci,
    secondaryVelEci,
    primaryCov,
    secondaryCov,
    combinedCovRTN,
    bPlane,
    pcFoster,
    pcAlfano,
    pcMax,
    riskTier,
    riskBreakdown,
    maxEpochAgeDays,
    staleWarning,
    separationSamples,
    approachAngleDeg,
    screeningNote,
  };
}

export interface ScreenOptions {
  scenarioId: string;
  startEpochMs: number;
  horizonHours: number;
  thresholdKm: number;
  stepSec?: number;
  maxEvents?: number;
  onlyPrimaryActive?: boolean;
}

/**
 * Multi-stage all-vs-all (or active-vs-catalog) conjunction screener:
 *   Stage 1: Apogee/perigee altitude overlap filter (eliminates non-overlapping orbital shells)
 *   Stage 2: Coarse vectorized SGP4 time-grid propagation
 *   Stage 3: Local minimum detection + Golden-Section TCA refinement (<= 15 ms precision)
 *   Stage 4: B-plane covariance projection, Foster Pc, adaptive risk ranking
 */
export function screenConjunctionsWithStats(
  catalog: OrbitalObject[],
  options: ScreenOptions
): { events: ConjunctionEvent[]; stats: ScreeningStats } {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const {
    scenarioId,
    startEpochMs,
    horizonHours,
    thresholdKm,
    stepSec = 60,
    maxEvents = 25,
    onlyPrimaryActive = true,
  } = options;

  const numSteps = Math.max(2, Math.floor((horizonHours * 3600) / stepSec) + 1);
  const stepMs = stepSec * 1000;

  // Stage 1: Filter primaries & pre-propagate trajectories once (O(N * T) instead of O(N^2 * T))
  let skippedPropagations = 0;
  const posGrid: (Float64Array | null)[] = catalog.map((obj) => {
    const arr = new Float64Array(numSteps * 3);
    let valid = true;
    for (let k = 0; k < numSteps; k++) {
      const sv = propagateSgp4(obj, startEpochMs + k * stepMs);
      if (!sv) {
        valid = false;
        skippedPropagations++;
        break;
      }
      arr[k * 3] = sv.position.x;
      arr[k * 3 + 1] = sv.position.y;
      arr[k * 3 + 2] = sv.position.z;
    }
    return valid ? arr : null;
  });

  // Generous coarse gate so high-speed LEO crossings (~14 km/s => 420 km in 30s) are never missed
  const coarseGateKm = Math.max(thresholdKm, Math.min(950, 15.5 * stepSec + thresholdKm * 1.5));
  const coarseGateSq = coarseGateKm * coarseGateKm;
  const altBufferKm = Math.max(thresholdKm, 60);

  let totalPairs = 0;
  let shellFilteredPairs = 0;
  let refinedPairs = 0;
  const events: ConjunctionEvent[] = [];
  const pairSeen = new Set<string>();

  for (let i = 0; i < catalog.length; i++) {
    const a = catalog[i];
    const ga = posGrid[i];
    if (!ga) continue;
    if (onlyPrimaryActive && a.objectClass !== 'station' && a.objectClass !== 'active') continue;

    for (let j = 0; j < catalog.length; j++) {
      if (i === j) continue;
      const b = catalog[j];
      const gb = posGrid[j];
      if (!gb) continue;

      // Canonical ordering for active-vs-active pairs so we don't duplicate
      const bIsProtected = b.objectClass === 'station' || b.objectClass === 'active';
      if (onlyPrimaryActive && bIsProtected && j < i) continue;

      const pairKey = i < j ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
      if (pairSeen.has(pairKey)) continue;
      totalPairs++;

      // Stage 1: Perigee / apogee radial shell overlap test
      if (
        a.elements.apogeeKm + altBufferKm < b.elements.perigeeKm ||
        b.elements.apogeeKm + altBufferKm < a.elements.perigeeKm
      ) {
        shellFilteredPairs++;
        continue;
      }

      // Stage 2: Scan coarse distance grid for local minima (including epoch & horizon boundaries!)
      const localMinIndices: number[] = [];
      let prevD2 = Infinity;
      let currD2 = Infinity;
      let firstD2 = Infinity;
      let secondD2 = Infinity;

      for (let k = 0; k < numSteps; k++) {
        const dx = ga[k * 3] - gb[k * 3];
        const dy = ga[k * 3 + 1] - gb[k * 3 + 1];
        const dz = ga[k * 3 + 2] - gb[k * 3 + 2];
        const nextD2 = dx * dx + dy * dy + dz * dz;

        if (k === 0) firstD2 = nextD2;
        if (k === 1) {
          secondD2 = nextD2;
          if (firstD2 <= secondD2 && firstD2 < coarseGateSq) {
            localMinIndices.push(0);
          }
        }
        if (k >= 2 && currD2 <= prevD2 && currD2 <= nextD2 && currD2 < coarseGateSq) {
          localMinIndices.push(k - 1);
        }
        prevD2 = currD2;
        currD2 = nextD2;
      }
      if (numSteps >= 2 && currD2 <= prevD2 && currD2 < coarseGateSq) {
        localMinIndices.push(numSteps - 1);
      }

      if (localMinIndices.length === 0) continue;
      refinedPairs++;

      // Keep the single closest conjunction per pair (avoid flooding UI with duplicate revs)
      let bestRefined: ReturnType<typeof refineTca> = null;
      for (const k of localMinIndices) {
        const tL = startEpochMs + Math.max(0, k - 1) * stepMs;
        const tR = startEpochMs + Math.min(numSteps - 1, k + 1) * stepMs;
        const ref = refineTca(a, b, tL, tR);
        if (ref && (!bestRefined || ref.distKm < bestRefined.distKm)) {
          bestRefined = ref;
        }
      }

      if (!bestRefined || bestRefined.distKm > thresholdKm) continue;

      // Operational SSA filter: exclude docked / co-moving station-stack modules
      // (e.g. ISS Zarya/Poisk/Nauka/Progress or CSS Tianhe/Wentian/Mengtian/Tianzhou)
      // that share near-identical ephemerides (relative velocity < 50 m/s & static proximity < 1 km).
      const relSpeedKmS = Math.hypot(
        bestRefined.v2.x - bestRefined.v1.x,
        bestRefined.v2.y - bestRefined.v1.y,
        bestRefined.v2.z - bestRefined.v1.z
      );
      if (relSpeedKmS < 0.05 && bestRefined.distKm < 1.0) continue;

      pairSeen.add(pairKey);

      // Ensure primary is always the higher-criticality protected asset
      const swap = b.criticality > a.criticality;
      const primary = swap ? b : a;
      const secondary = swap ? a : b;

      events.push(
        buildConjunctionEvent({
          id: `${scenarioId}-${primary.id}-${secondary.id}`,
          scenarioId,
          primary,
          secondary,
          tcaMs: bestRefined.tcaMs,
          refEpochMs: startEpochMs,
          primaryPosEci: swap ? bestRefined.r2 : bestRefined.r1,
          primaryVelEci: swap ? bestRefined.v2 : bestRefined.v1,
          secondaryPosEci: swap ? bestRefined.r1 : bestRefined.r2,
          secondaryVelEci: swap ? bestRefined.v1 : bestRefined.v2,
        })
      );
    }
  }

  // Adaptive risk ranking: highest score first, tie-break by lower miss distance
  events.sort((x, y) => {
    const scoreDiff = y.riskBreakdown.total - x.riskBreakdown.total;
    if (Math.abs(scoreDiff) > 0.05) return scoreDiff;
    return x.missDistanceKm - y.missDistanceKm;
  });

  // Deduplicate co-located docked station-stack passes (e.g. ISS Zarya / Poisk / Nauka / Progress
  // sharing the same crossing secondary within 45s & <1.5 km primary proximity) so the queue shows
  // one clean operational event per physical encounter.
  const deduped: ConjunctionEvent[] = [];
  for (const ev of events) {
    const existing = deduped.find(
      (d) =>
        d.secondaryId === ev.secondaryId &&
        Math.abs(d.tcaMs - ev.tcaMs) < 45_000 &&
        vDist(d.primaryPosEci, ev.primaryPosEci) < 2.0
    );
    if (existing) {
      if (!existing.stackMembers) existing.stackMembers = [];
      if (!existing.stackMembers.includes(ev.primaryName)) {
        existing.stackMembers.push(ev.primaryName);
      }
      continue;
    }
    deduped.push(ev);
  }

  const tEnd = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    events: deduped.slice(0, maxEvents),
    stats: {
      objectsScreened: catalog.length,
      skippedPropagations,
      totalPairs,
      shellFilteredPairs,
      refinedPairs,
      elapsedMs: Math.max(1, Math.round(tEnd - tStart)),
    },
  };
}

export function screenConjunctions(
  catalog: OrbitalObject[],
  options: ScreenOptions
): ConjunctionEvent[] {
  return screenConjunctionsWithStats(catalog, options).events;
}
