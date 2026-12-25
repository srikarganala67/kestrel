import type {
  ConjunctionEvent,
  ManeuverCandidate,
  ManeuverConstraints,
  OrbitalObject,
  Vec3,
} from '../types/orbital';
import { EARTH_MU_KM3_S2, EARTH_RADIUS_KM, STANDARD_GRAVITY_M_S2 } from './constants';
import {
  buildRtnBasis,
  eciToRtn,
  reprojectBPlaneMiss,
  rtnToEci,
  vAdd,
  vDist,
  vDot,
  vNorm,
  vNormalize,
  vScale,
  vSub,
} from './frameMath';
import { computeFosterPc } from './probability';
import { eciToKeplerian, propagateCowellJ2, propagateSgp4 } from './propagator';

/**
 * Tsiolkovsky rocket equation propellant mass consumed (kg):
 *   dm = m0 * (1 - exp(-dv / (Isp * g0)))
 */
export function computePropellantKg(dvMps: number, wetMassKg: number, ispSec: number): number {
  const ve = Math.max(10, ispSec * STANDARD_GRAVITY_M_S2);
  const dm = wetMassKg * (1 - Math.exp(-Math.max(0, dvMps) / ve));
  return Number.isFinite(dm) ? dm : 0;
}

/**
 * Clohessy-Wiltshire (Hill's) relative position displacement (km) at elapsed time `tauSec`
 * resulting from an impulsive RTN velocity change `dvRtnKmS` (km/s) at t = 0.
 *
 * Used to analytically seed optimal burn directions before nonlinear RK4+J2 verification.
 */
export function clohessyWiltshireDisplacement(
  meanMotionRadS: number,
  tauSec: number,
  dvRtnKmS: Vec3
): Vec3 {
  const n = Math.max(1e-6, meanMotionRadS);
  const nt = n * tauSec;
  const s = Math.sin(nt);
  const c = Math.cos(nt);

  const dR = (s / n) * dvRtnKmS.x + ((2 * (1 - c)) / n) * dvRtnKmS.y;
  const dT = ((-2 * (1 - c)) / n) * dvRtnKmS.x + ((4 * s - 3 * nt) / n) * dvRtnKmS.y;
  const dN = (s / n) * dvRtnKmS.z;

  return { x: dR, y: dT, z: dN };
}

/**
 * Evaluate a single candidate impulsive maneuver using delta-Cowell RK4+J2 propagation
 * (eliminating SGP4 mean-element fitting bias) and screen the resulting post-burn
 * trajectory against all OTHER catalog objects to detect secondary conjunctions.
 */
function evaluateCandidate(params: {
  id: string;
  conjunction: ConjunctionEvent;
  primary: OrbitalObject;
  others: OrbitalObject[];
  burnTimeMs: number;
  dvRTNMps: Vec3;
  constraints: ManeuverConstraints;
  periodMin: number;
}): ManeuverCandidate | null {
  const { id, conjunction, primary, others, burnTimeMs, dvRTNMps, constraints, periodMin } = params;

  const burnState = propagateSgp4(primary, burnTimeMs);
  if (!burnState) return null;

  const burnBasis = buildRtnBasis(burnState.position, burnState.velocity);
  const dvRtnKmS: Vec3 = vScale(dvRTNMps, 0.001);
  const dvEciKmS = rtnToEci(dvRtnKmS, burnBasis);
  const dvMagMps = vNorm(dvRTNMps);

  const postBurnVelEci = vAdd(burnState.velocity, dvEciKmS);

  // Delta-Cowell RK4+J2 (+ atmospheric drag) propagation to nominal TCA
  const dragBstar = primary.decoded.bstar > 0 ? primary.decoded.bstar : 0;
  const nomAtTca = propagateCowellJ2(burnState.position, burnState.velocity, burnTimeMs, conjunction.tcaMs, 25, dragBstar);
  const burnAtTca = propagateCowellJ2(burnState.position, postBurnVelEci, burnTimeMs, conjunction.tcaMs, 25, dragBstar);
  const shiftAtTcaEci = vSub(burnAtTca.position, nomAtTca.position);
  const shiftVelEci = vSub(burnAtTca.velocity, nomAtTca.velocity);

  // Refine shifted post-burn TCA via linear relative-velocity closest-approach projection
  const rawNewPrimaryPos = vAdd(conjunction.primaryPosEci, shiftAtTcaEci);
  const rawNewRel = vSub(conjunction.secondaryPosEci, rawNewPrimaryPos);
  const newPrimaryVel = vAdd(conjunction.primaryVelEci, shiftVelEci);
  const newVRel = vSub(conjunction.secondaryVelEci, newPrimaryVel);
  const vRelSq = Math.max(0.01, vDot(newVRel, newVRel));
  const dtShiftSec = Math.max(-30, Math.min(30, -vDot(rawNewRel, newVRel) / vRelSq));
  const newRelEci = vAdd(rawNewRel, vScale(newVRel, dtShiftSec));
  const newMissKm = vNorm(newRelEci);

  const tcaBasis = buildRtnBasis(conjunction.primaryPosEci, conjunction.primaryVelEci);
  const newRtnDeltaKm = eciToRtn(newRelEci, tcaBasis);

  // Re-project onto existing encounter B-plane to evaluate post-burn Foster Pc
  const newMissXiKm = vDot(newRelEci, conjunction.bPlane.xiHat);
  const newMissZetaKm = vDot(newRelEci, conjunction.bPlane.zetaHat);
  const shiftedBPlane = reprojectBPlaneMiss(conjunction.bPlane, newMissXiKm, newMissZetaKm);
  const newPcFoster = computeFosterPc(shiftedBPlane);

  // Post-burn osculating orbital elements (altitude safety & mission impact)
  const postEl = eciToKeplerian(burnState.position, postBurnVelEci);
  const preEl = eciToKeplerian(burnState.position, burnState.velocity);
  const deltaSemiMajorKm = postEl.semiMajorAxisKm - preEl.semiMajorAxisKm;
  // Station-keeping Hohmann restoration delta-v (m/s) to return spacecraft to original semi-major axis
  const rAvg = Math.max(EARTH_RADIUS_KM + 150, preEl.semiMajorAxisKm);
  const vCircMps = Math.sqrt(EARTH_MU_KM3_S2 / rAvg) * 1000;
  const returnToOrbitDvMps = 0.5 * vCircMps * Math.abs(deltaSemiMajorKm) / rAvg;

  const propellantKg = computePropellantKg(dvMagMps, constraints.spacecraftMassKg, constraints.ispSec);
  const leadTimeMin = (conjunction.tcaMs - burnTimeMs) / 60_000;
  const leadRevs = leadTimeMin / Math.max(1, periodMin);

  // Secondary conjunction screening from burnTime -> TCA + 60 min (sampled every 120s)
  const secondaryConflicts: ManeuverCandidate['secondaryConflicts'] = [];
  const screenEndMs = conjunction.tcaMs + 60 * 60_000;
  const sampleCount = Math.min(48, Math.max(10, Math.ceil((screenEndMs - burnTimeMs) / 180_000)));
  const burnedTrack: { t: number; pos: Vec3 }[] = [];
  let runningState = { position: { ...burnState.position }, velocity: { ...postBurnVelEci }, timeMs: burnTimeMs };
  for (let k = 1; k <= sampleCount; k++) {
    const t = burnTimeMs + (k / sampleCount) * (screenEndMs - burnTimeMs);
    runningState = propagateCowellJ2(runningState.position, runningState.velocity, runningState.timeMs, t, 30);
    burnedTrack.push({ t, pos: { ...runningState.position } });
  }

  for (const other of others) {
    if (other.id === conjunction.primaryId || other.id === conjunction.secondaryId) continue;
    // Skip docked / co-moving visiting vehicles attached to the primary station stack
    // (they maneuver together as a rigid body; checking at burnTime excludes false self-hits)
    const otherAtBurn = propagateSgp4(other, burnTimeMs);
    if (otherAtBurn) {
      const burnSep = vDist(burnState.position, otherAtBurn.position);
      const burnRelV = vNorm(vSub(otherAtBurn.velocity, burnState.velocity));
      if (burnSep < 1.5 && burnRelV < 0.05) continue;
    }
    // Fast altitude shell filter
    if (
      other.elements.apogeeKm + 40 < postEl.perigeeKm ||
      postEl.apogeeKm + 40 < other.elements.perigeeKm
    ) {
      continue;
    }
    let minD = Infinity;
    let minT = burnTimeMs;
    for (const pt of burnedTrack) {
      const os = propagateSgp4(other, pt.t);
      if (!os) continue;
      const d = vDist(pt.pos, os.position);
      if (d < minD) {
        minD = d;
        minT = pt.t;
      }
    }
    if (minD < 5.0) {
      // Conservative 2D isotropic secondary Pc proxy for conflict severity sorting
      const sigmaKm = 0.65;
      const hbrKm = Math.max(0.008, primary.hardBodyRadiusKm + other.hardBodyRadiusKm);
      const pcApprox = Math.min(1, ((hbrKm * hbrKm) / (2 * sigmaKm * sigmaKm)) * Math.exp(-(minD * minD) / (2 * sigmaKm * sigmaKm)));
      secondaryConflicts.push({
        objectId: other.id,
        objectName: other.name,
        minDistKm: minD,
        tcaMs: minT,
        pcApprox,
      });
    }
  }

  const secondarySafe = secondaryConflicts.length === 0;
  const feasible =
    dvMagMps <= constraints.maxDeltaVMps &&
    newPcFoster <= constraints.targetPc &&
    postEl.perigeeKm >= constraints.minAltitudeKm &&
    secondarySafe;

  // Post-burn separation samples [-90s .. +90s] around TCA
  const postBurnSamples = conjunction.separationSamples.map((s) => {
    const dNom = s.distKm;
    const dEst = Math.sqrt(
      Math.max(
        0.0025,
        newMissKm * newMissKm + Math.max(0, dNom * dNom - conjunction.missDistanceKm * conjunction.missDistanceKm)
      )
    );
    return { offsetSec: s.offsetSec, distKm: dEst };
  });

  const pcReductionFactor =
    newPcFoster > 1e-14 ? conjunction.pcFoster / newPcFoster : conjunction.pcFoster / 1e-14;

  // Composite utility score balancing fuel efficiency, Pc clearance, mission drift, and lead time
  const fuelScore = Math.max(0, 1 - dvMagMps / Math.max(0.1, constraints.maxDeltaVMps)) * 45;
  const pcScore = Math.min(1, Math.log10(Math.max(1, pcReductionFactor)) / 3) * 30;
  const altScore = Math.max(0, 1 - Math.abs(deltaSemiMajorKm) / 4) * 15;
  const leadScore = Math.max(0, 1 - Math.abs(leadRevs - 1.0) / 2.5) * 10;
  const safetyPenalty = secondarySafe ? 0 : 40;
  const feasibleBonus = feasible ? 12 : 0;

  return {
    id,
    conjunctionId: conjunction.id,
    burnTimeMs,
    burnTimeIso: new Date(burnTimeMs).toISOString(),
    leadTimeMin,
    leadRevs,
    dvRTN: dvRTNMps,
    dvEciKmS,
    dvMagMps,
    propellantKg,
    newMissKm,
    newRtnDeltaKm,
    newMissXiKm,
    newMissZetaKm,
    newPcFoster,
    pcReductionFactor,
    deltaSemiMajorKm,
    newPerigeeKm: postEl.perigeeKm,
    newApogeeKm: postEl.apogeeKm,
    secondaryConflicts,
    returnToOrbitDvMps,
    secondarySafe,
    feasible,
    isPareto: false,
    isRecommended: false,
    compositeScore: Math.round(Math.max(0, Math.min(100, fuelScore + pcScore + altScore + leadScore + feasibleBonus - safetyPenalty)) * 10) / 10,
    postBurnSamples,
    burnPosEci: burnState.position,
    postBurnVelEci,
  };
}

/**
 * Mark non-dominated Pareto frontier candidates minimizing (dvMagMps, newPcFoster).
 */
export function markParetoFrontier(candidates: ManeuverCandidate[]): void {
  const sorted = [...candidates].sort((a, b) => a.dvMagMps - b.dvMagMps);
  let bestPcSoFar = Infinity;
  for (const c of sorted) {
    if (c.newPcFoster < bestPcSoFar * 0.985) {
      c.isPareto = true;
      bestPcSoFar = c.newPcFoster;
    } else {
      c.isPareto = false;
    }
  }
}

/**
 * Optimize impulsive collision-avoidance maneuvers for a given conjunction event.
 *
 * Sweeps candidate burn epochs across [minLeadRevs, maxLeadRevs] prior to TCA,
 * selects optimal unit direction via Clohessy-Wiltshire B-plane sensitivity gradients
 * (for 'optimal', 'tangential', or 'normal' policy), sweeps impulse magnitudes,
 * verifies every candidate with RK4+J2 Cowell integration and secondary screening,
 * and extracts the Pareto-optimal trade space.
 */
export function optimizeAvoidanceManeuvers(
  conjunction: ConjunctionEvent,
  catalog: OrbitalObject[],
  constraints: ManeuverConstraints
): ManeuverCandidate[] {
  const primary = catalog.find((o) => o.id === conjunction.primaryId);
  if (!primary) return [];

  const periodMin = Math.max(85, primary.elements.periodMin);
  const periodSec = periodMin * 60;
  const meanMotionRadS = Math.sqrt(
    EARTH_MU_KM3_S2 / Math.pow(Math.max(EARTH_RADIUS_KM + 150, primary.elements.semiMajorAxisKm), 3)
  );

  // Build candidate burn lead times (in orbital revolutions before TCA)
  const leadSteps = 7;
  const leadRevsList: number[] = [];
  for (let i = 0; i < leadSteps; i++) {
    const frac = i / (leadSteps - 1);
    leadRevsList.push(constraints.minLeadRevs + frac * (constraints.maxLeadRevs - constraints.minLeadRevs));
  }

  // Magnitude grid (m/s), denser at low fuel values for fine LEO trade-offs
  const maxDv = Math.max(0.15, constraints.maxDeltaVMps);
  const magFractions = [0.04, 0.08, 0.14, 0.22, 0.34, 0.50, 0.70, 0.92];
  const candidates: ManeuverCandidate[] = [];

  const tcaBasis = buildRtnBasis(conjunction.primaryPosEci, conjunction.primaryVelEci);

  // Desired B-plane escape direction: move miss vector outward along the covariance MINOR axis
  // (steepest drop in Mahalanobis distance & Pc per kilometer of physical separation!)
  const cosA = Math.cos(conjunction.bPlane.ellipseAngleRad);
  const sinA = Math.sin(conjunction.bPlane.ellipseAngleRad);
  const minorXi = -sinA;
  const minorZeta = cosA;
  const minorEci = vAdd(
    vScale(conjunction.bPlane.xiHat, minorXi),
    vScale(conjunction.bPlane.zetaHat, minorZeta)
  );
  // Also preserve sign so we move AWAY from origin, not across it
  const signHint = conjunction.bPlane.missXiKm * minorXi + conjunction.bPlane.missZetaKm * minorZeta >= 0 ? 1 : -1;
  const targetEscEci = vScale(minorEci, signHint);

  let idx = 0;
  for (const leadRevs of leadRevsList) {
    const tauSec = leadRevs * periodSec;
    const burnTimeMs = conjunction.tcaMs - tauSec * 1000;

    // Choose unit RTN burn directions to evaluate at this lead time
    const dirs: Vec3[] = [];
    if (constraints.burnPolicy === 'tangential' || constraints.burnPolicy === 'optimal') {
      dirs.push({ x: 0, y: 1, z: 0 });
      dirs.push({ x: 0, y: -1, z: 0 });
    }
    if (constraints.burnPolicy === 'normal' || constraints.burnPolicy === 'optimal') {
      dirs.push({ x: 0, y: 0, z: 1 });
      dirs.push({ x: 0, y: 0, z: -1 });
    }

    // Score unit directions using CW sensitivity projected onto target B-plane escape axis
    let bestDir = dirs[0] ?? { x: 0, y: 1, z: 0 };
    let bestGain = -Infinity;
    for (const d of dirs) {
      const dispRtn = clohessyWiltshireDisplacement(meanMotionRadS, tauSec, d);
      // Negate because secondary - primary shifts opposite primary displacement
      const dispEci = vScale(rtnToEci(dispRtn, tcaBasis), -1);
      const gain = vDot(dispEci, targetEscEci);
      if (gain > bestGain) {
        bestGain = gain;
        bestDir = d;
      }
    }

    // In 'optimal' policy also include an analytically blended 3-axis RTN direction
    if (constraints.burnPolicy === 'optimal') {
      const gR = vDot(vScale(rtnToEci(clohessyWiltshireDisplacement(meanMotionRadS, tauSec, { x: 1, y: 0, z: 0 }), tcaBasis), -1), targetEscEci);
      const gT = vDot(vScale(rtnToEci(clohessyWiltshireDisplacement(meanMotionRadS, tauSec, { x: 0, y: 1, z: 0 }), tcaBasis), -1), targetEscEci);
      const gN = vDot(vScale(rtnToEci(clohessyWiltshireDisplacement(meanMotionRadS, tauSec, { x: 0, y: 0, z: 1 }), tcaBasis), -1), targetEscEci);
      const blend = vNormalize({ x: gR * 0.25, y: gT, z: gN * 0.55 });
      if (vNorm(blend) > 0.5) {
        bestDir = blend;
      }
    }

    // Sample magnitude trade curve at this burn epoch
    for (const frac of magFractions) {
      const dvMag = Math.max(0.03, maxDv * frac);
      const dvRTNMps = vScale(bestDir, dvMag);
      const cand = evaluateCandidate({
        id: `burn-${idx++}`,
        conjunction,
        primary,
        others: catalog,
        burnTimeMs,
        dvRTNMps,
        constraints,
        periodMin,
      });
      if (cand) {
        candidates.push(cand);
      }
    }
  }

  markParetoFrontier(candidates);

  // Pick single best recommendation: lowest-dv feasible candidate on Pareto frontier,
  // fallback to highest composite score if constraints cannot all be satisfied simultaneously
  const feasiblePareto = candidates.filter((c) => c.feasible && c.isPareto);
  const feasibleAll = candidates.filter((c) => c.feasible);
  let recommended: ManeuverCandidate | undefined;

  if (feasiblePareto.length > 0) {
    recommended = [...feasiblePareto].sort((a, b) => a.dvMagMps - b.dvMagMps)[0];
  } else if (feasibleAll.length > 0) {
    recommended = [...feasibleAll].sort((a, b) => a.dvMagMps - b.dvMagMps)[0];
  } else if (candidates.length > 0) {
    recommended = [...candidates].sort((a, b) => b.newMissKm - a.newMissKm)[0];
  }

  if (recommended) {
    recommended.isRecommended = true;
  }

  // Sort: recommended first, then feasible by fuel ascending, then infeasible by miss descending
  return candidates.sort((a, b) => {
    if (a.isRecommended !== b.isRecommended) return a.isRecommended ? -1 : 1;
    if (a.feasible !== b.feasible) return a.feasible ? -1 : 1;
    if (a.feasible) return a.dvMagMps - b.dvMagMps;
    return b.compositeScore - a.compositeScore;
  });
}
