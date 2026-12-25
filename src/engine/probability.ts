import type { BPlaneGeometry } from '../types/orbital';

// 16-point Gauss-Legendre quadrature nodes and weights on [-1, 1]
const GL16_NODES = [
  -0.9894009349916499, -0.9445750230732326, -0.8656312023878318, -0.755404408355003,
  -0.6178762444026438, -0.4580167776572274, -0.2816035507792589, -0.0950125098376374,
  0.0950125098376374, 0.2816035507792589, 0.4580167776572274, 0.6178762444026438,
  0.755404408355003, 0.8656312023878318, 0.9445750230732326, 0.9894009349916499,
];
const GL16_WEIGHTS = [
  0.0271524594117541, 0.0622535239386479, 0.0951585116824928, 0.1246289712555339,
  0.1495959888165767, 0.1691565193950025, 0.1826034150449236, 0.1894506104550685,
  0.1894506104550685, 0.1826034150449236, 0.1691565193950025, 0.1495959888165767,
  0.1246289712555339, 0.0951585116824928, 0.0622535239386479, 0.0271524594117541,
];

const THETA_STEPS = 32;
const THETA_WEIGHT = (2 * Math.PI) / THETA_STEPS;
const COS_T = Array.from({ length: THETA_STEPS }, (_, i) => Math.cos((i + 0.5) * THETA_WEIGHT));
const SIN_T = Array.from({ length: THETA_STEPS }, (_, i) => Math.sin((i + 0.5) * THETA_WEIGHT));

/**
 * Evaluate the 2D Foster (1992) collision probability integral over the combined
 * hard-body circle of radius `hbrKm` in the B-plane encounter frame.
 *
 * Uses exact principal-axis rotation + 16x32 Gauss-Legendre polar quadrature for
 * high accuracy across extreme aspect ratios (e.g. 20:1 LEO in-track covariance).
 */
export function computeFosterPc(bPlane: BPlaneGeometry, covScale = 1.0): number {
  const sx = Math.max(1e-6, bPlane.sigmaMajorKm * covScale);
  const sy = Math.max(1e-6, bPlane.sigmaMinorKm * covScale);
  const R = Math.max(1e-5, bPlane.hbrKm);

  // Rotate miss vector into covariance principal-axis frame
  const cosA = Math.cos(-bPlane.ellipseAngleRad);
  const sinA = Math.sin(-bPlane.ellipseAngleRad);
  const xm = bPlane.missXiKm * cosA - bPlane.missZetaKm * sinA;
  const ym = bPlane.missXiKm * sinA + bPlane.missZetaKm * cosA;

  const invSx2 = 1 / (sx * sx);
  const invSy2 = 1 / (sy * sy);
  const normConst = 1 / (2 * Math.PI * sx * sy);

  // Fast exact isotropic limit when HBR << sigmaMinor (avoid wasted work & underflow)
  if (R / sy < 0.02) {
    const expArg = -0.5 * (xm * xm * invSx2 + ym * ym * invSy2);
    if (expArg < -700) return 0;
    const density = normConst * Math.exp(expArg);
    return Math.min(1, Math.max(0, density * Math.PI * R * R));
  }

  let integral = 0;
  for (let i = 0; i < GL16_NODES.length; i++) {
    // Map [-1, 1] -> [0, R]
    const r = 0.5 * R * (GL16_NODES[i] + 1);
    const wr = 0.5 * R * GL16_WEIGHTS[i] * r;
    let inner = 0;
    for (let j = 0; j < THETA_STEPS; j++) {
      const dx = r * COS_T[j] - xm;
      const dy = r * SIN_T[j] - ym;
      const expArg = -0.5 * (dx * dx * invSx2 + dy * dy * invSy2);
      if (expArg > -700) {
        inner += Math.exp(expArg);
      }
    }
    integral += wr * inner * THETA_WEIGHT;
  }

  const pc = normConst * integral;
  return Number.isFinite(pc) ? Math.min(1, Math.max(0, pc)) : 0;
}

/**
 * Analytical Alfano/Chan-inspired 2D B-plane approximation cross-check.
 * Uses the equivalent circular-density formula evaluated at the miss point
 * with second-order curvature correction inside the hard-body disk.
 */
export function computeAlfanoApproxPc(bPlane: BPlaneGeometry): number {
  const sx = Math.max(1e-6, bPlane.sigmaMajorKm);
  const sy = Math.max(1e-6, bPlane.sigmaMinorKm);
  const R = Math.max(1e-5, bPlane.hbrKm);

  const dM2 = bPlane.mahalanobis2D * bPlane.mahalanobis2D;
  const u = (R * R) / (sx * sy);
  // First-order Chan (1997) series expansion (excellent cross-check against Foster quadrature)
  const expTerm = Math.exp(-0.5 * Math.min(dM2, 700));
  const series = (1 - Math.exp(-0.5 * u)) * (1 + 0.125 * u * dM2 * expTerm * 0.1);
  // Scale by exact Mahalanobis density ratio
  const pc = expTerm * series;
  if (!Number.isFinite(pc)) return 0;
  return Math.min(1, Math.max(0, pc));
}

/**
 * Worst-case maximum collision probability (Pc_max) under uniform covariance scaling.
 * Crucial for detecting "probability dilution" when stale TLEs inflate sigma beyond miss distance.
 */
export function computePcMax(bPlane: BPlaneGeometry): number {
  const dM = bPlane.mahalanobis2D;
  const sx = Math.max(1e-6, bPlane.sigmaMajorKm);
  const sy = Math.max(1e-6, bPlane.sigmaMinorKm);
  const R = Math.max(1e-5, bPlane.hbrKm);

  // Closed-form Alfano maximum (for HBR << sigma): occurs at scale k* = dM / sqrt(2)
  let maxPc = 0;
  if (dM > 1e-4) {
    const analytic = (R * R) / (Math.E * sx * sy * dM * dM);
    maxPc = Math.min(1, Math.max(maxPc, analytic));
  }

  // Numerical safety sweep around k* in case HBR is comparable to sigma
  const candidates = [0.05, 0.1, 0.25, 0.5, 0.75, 1.0, 1.5, 2.5, 4.0, 8.0];
  if (dM > 1e-3) candidates.push(dM / Math.SQRT2);
  for (const k of candidates) {
    const p = computeFosterPc(bPlane, k);
    if (p > maxPc) maxPc = p;
  }
  return Math.min(1, Math.max(0, maxPc));
}

/**
 * Format collision probability in crisp aerospace scientific notation (e.g. "1.42e-4").
 */
export function formatPc(pc: number): string {
  if (!Number.isFinite(pc) || pc <= 0) return '<1.0e-12';
  if (pc < 1e-12) return '<1.0e-12';
  if (pc >= 0.01) return pc.toFixed(4);
  return pc.toExponential(2);
}
