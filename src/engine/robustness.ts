import type {
  ConjunctionEvent,
  MonteCarloTrial,
  OrbitalObject,
  PerturbationConfig,
  RobustnessResult,
  StalenessPoint,
} from '../types/orbital';
import { buildBPlane, buildRtnBasis, estimateCovarianceRTN, vAdd, vDot, vNorm, vScale, vSub } from './frameMath';
import { computeFosterPc, computePcMax } from './probability';

/**
 * Deterministic seeded PRNG (Mulberry32) so robustness stress tests are reproducible.
 */
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussianPair(rng: () => number): [number, number] {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  const r = Math.sqrt(-2 * Math.log(u1));
  const theta = 2 * Math.PI * u2;
  return [r * Math.cos(theta), r * Math.sin(theta)];
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Run a Monte Carlo robustness stress test against stale, incomplete, and noisy observations.
 *
 * Models:
 *   - TLE epoch staleness (drag-driven quadratic along-track covariance growth & drift)
 *   - Uncorrelated Gaussian observation noise in ECI position (m) and velocity (mm/s)
 *   - Missing B* drag coefficient (inflates drag dispersion & adds along-track bias)
 *   - Truncated orbital element precision (quantization noise on mean motion & angles)
 *
 * Also computes the 0..14 day staleness sweep illustrating the classical aerospace
 * "probability dilution" phenomenon (rising sigma initially spikes Pc, then paradoxically
 * depresses Pc below alert thresholds while Pc_max remains hazardous).
 */
export function runRobustnessAnalysis(
  conjunction: ConjunctionEvent,
  primary: OrbitalObject,
  secondary: OrbitalObject,
  config: PerturbationConfig
): RobustnessResult {
  const rng = createRng(config.seed);
  const posNoiseKm = Math.max(0, config.posNoiseM) / 1000;
  const velNoiseKmS = Math.max(0, config.velNoiseMmS) / 1_000_000;

  // Compute perturbed covariance envelope at TCA
  const pCovPert = estimateCovarianceRTN(primary, conjunction.tcaMs, {
    extraStalenessDays: config.stalenessDays,
    extraPosNoiseKm: posNoiseKm,
    extraVelNoiseKmS: velNoiseKmS,
    dropBstar: config.dropBstar,
  });
  const sCovPert = estimateCovarianceRTN(secondary, conjunction.tcaMs, {
    extraStalenessDays: config.stalenessDays,
    extraPosNoiseKm: posNoiseKm,
    extraVelNoiseKmS: velNoiseKmS,
    dropBstar: config.dropBstar,
  });

  const pBasis = buildRtnBasis(conjunction.primaryPosEci, conjunction.primaryVelEci);
  const sBasis = buildRtnBasis(conjunction.secondaryPosEci, conjunction.secondaryVelEci);
  const rRelNom = vSub(conjunction.secondaryPosEci, conjunction.primaryPosEci);
  const vRelNom = vSub(conjunction.secondaryVelEci, conjunction.primaryVelEci);

  const nominalAlert =
    conjunction.pcFoster >= config.alertThresholdPc ||
    conjunction.missDistanceKm <= config.alertThresholdKm;

  // Truncated TLE precision injects ~0.18 km equivalent cross/in-track quantization error
  const truncSigmaKm = config.truncatePrecision ? 0.22 : 0;
  // Missing B* drag adds systematic secular along-track drift bias proportional to staleness^2
  const bstarBiasKm = config.dropBstar ? 0.045 * config.stalenessDays * config.stalenessDays : 0;

  const trials: MonteCarloTrial[] = [];
  let tp = 0, fp = 0, fn = 0, tn = 0;

  const missValues: number[] = [];
  const missErrors: number[] = [];
  const pcValues: number[] = [];
  const tcaShifts: number[] = [];

  // Scatter dispersion reflects observation error + staleness drift relative to nominal truth
  const baseDispR = Math.hypot(posNoiseKm, truncSigmaKm * 0.5, 0.025 * config.stalenessDays);
  const baseDispT = Math.hypot(posNoiseKm * 1.15, truncSigmaKm, 0.14 * config.stalenessDays + 0.022 * config.stalenessDays * config.stalenessDays);
  const baseDispN = Math.hypot(posNoiseKm, truncSigmaKm * 0.6, 0.03 * config.stalenessDays);

  for (let i = 0; i < config.trials; i++) {
    const [g1, g2] = gaussianPair(rng);
    const [g3, g4] = gaussianPair(rng);
    const [g5, g6] = gaussianPair(rng);

    const relErrRtn = {
      x: g1 * baseDispR,
      y: g2 * baseDispT + bstarBiasKm * (g6 >= 0 ? 1 : -1),
      z: g3 * baseDispN,
    };
    // Rotate RTN error into ECI and add linear velocity-noise drift over 0.5 rev (~2800 s)
    const driftSec = Math.min(43200, 600 + config.stalenessDays * 1800);
    const velErrEci = {
      x: g4 * velNoiseKmS * driftSec,
      y: g5 * velNoiseKmS * driftSec,
      z: g6 * velNoiseKmS * driftSec,
    };

    const rErrEci = vAdd(
      vAdd(vScale(pBasis.rHat, relErrRtn.x), vScale(pBasis.tHat, relErrRtn.y)),
      vAdd(vScale(pBasis.nHat, relErrRtn.z), velErrEci)
    );

    const rPert = vAdd(rRelNom, rErrEci);
    // Project out along-velocity component to estimate closest-approach shift & TCA jitter
    const vRelMag = Math.max(0.1, vNorm(vRelNom));
    const tcaShiftSec = -vDot(rPert, vRelNom) / (vRelMag * vRelMag);
    const rMinPert = vAdd(rPert, vScale(vRelNom, tcaShiftSec));
    const missKm = vNorm(rMinPert);

    const bp = buildBPlane(
      rMinPert,
      vRelNom,
      conjunction.primaryPosEci,
      pCovPert,
      sCovPert,
      pBasis,
      sBasis,
      conjunction.bPlane.hbrKm
    );
    const pcFoster = computeFosterPc(bp);
    const detectedAlert = pcFoster >= config.alertThresholdPc || missKm <= config.alertThresholdKm;

    let classification: MonteCarloTrial['classification'];
    if (nominalAlert && detectedAlert) {
      classification = 'TP';
      tp++;
    } else if (!nominalAlert && detectedAlert) {
      classification = 'FP';
      fp++;
    } else if (nominalAlert && !detectedAlert) {
      classification = 'FN';
      fn++;
    } else {
      classification = 'TN';
      tn++;
    }

    missValues.push(missKm);
    missErrors.push(Math.abs(missKm - conjunction.missDistanceKm));
    pcValues.push(pcFoster);
    tcaShifts.push(tcaShiftSec);

    trials.push({
      trial: i,
      missKm,
      tcaShiftSec,
      pcFoster,
      missXiKm: bp.missXiKm,
      missZetaKm: bp.missZetaKm,
      detectedAlert,
      classification,
    });
  }

  const sortedMiss = [...missValues].sort((a, b) => a - b);
  const sortedErr = [...missErrors].sort((a, b) => a - b);
  const sortedPc = [...pcValues].sort((a, b) => a - b);

  const meanTca = tcaShifts.reduce((a, b) => a + b, 0) / Math.max(1, tcaShifts.length);
  const tcaVar =
    tcaShifts.reduce((acc, s) => acc + (s - meanTca) * (s - meanTca), 0) / Math.max(1, tcaShifts.length);

  // Staleness probability-dilution curve (0..14 days)
  const stalenessCurve: StalenessPoint[] = [];
  for (let d = 0; d <= 14; d += 1) {
    const pcov = estimateCovarianceRTN(primary, conjunction.tcaMs, {
      extraStalenessDays: d,
      extraPosNoiseKm: posNoiseKm,
      extraVelNoiseKmS: velNoiseKmS,
      dropBstar: config.dropBstar,
    });
    const scov = estimateCovarianceRTN(secondary, conjunction.tcaMs, {
      extraStalenessDays: d,
      extraPosNoiseKm: posNoiseKm,
      extraVelNoiseKmS: velNoiseKmS,
      dropBstar: config.dropBstar,
    });
    const bp = buildBPlane(
      rRelNom,
      vRelNom,
      conjunction.primaryPosEci,
      pcov,
      scov,
      pBasis,
      sBasis,
      conjunction.bPlane.hbrKm
    );
    const pcFoster = computeFosterPc(bp);
    const pcMax = computePcMax(bp);
    const sigmaTKm = Math.hypot(pcov.sigmaT, scov.sigmaT);
    const dilutionRegime = bp.sigmaMajorKm > conjunction.missDistanceKm * 1.4 && pcMax > pcFoster * 2.2;
    stalenessCurve.push({ days: d, sigmaTKm, pcFoster, pcMax, dilutionRegime });
  }

  return {
    nominalAlert,
    nominalMissKm: conjunction.missDistanceKm,
    nominalPc: conjunction.pcFoster,
    trials,
    detectionRate: nominalAlert ? tp / Math.max(1, tp + fn) : 1,
    falseAlarmRate: !nominalAlert ? fp / Math.max(1, fp + tn) : 0,
    tp,
    fp,
    fn,
    tn,
    missErrorMedianKm: quantile(sortedErr, 0.5),
    missP10Km: quantile(sortedMiss, 0.1),
    missP50Km: quantile(sortedMiss, 0.5),
    missP90Km: quantile(sortedMiss, 0.9),
    pcP10: quantile(sortedPc, 0.1),
    pcP50: quantile(sortedPc, 0.5),
    pcP90: quantile(sortedPc, 0.9),
    tcaJitterStdSec: Math.sqrt(tcaVar),
    stalenessCurve,
  };
}
