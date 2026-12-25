import type { BPlaneGeometry, CovarianceRTN, OrbitalObject, Vec3 } from '../types/orbital';
import { MS_PER_DAY } from './constants';

export const vAdd = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const vSub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const vScale = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const vDot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const vCross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const vNormSq = (a: Vec3): number => a.x * a.x + a.y * a.y + a.z * a.z;
export const vNorm = (a: Vec3): number => Math.sqrt(vNormSq(a));
export const vDist = (a: Vec3, b: Vec3): number => vNorm(vSub(a, b));
export const vNormalize = (a: Vec3): Vec3 => {
  const n = vNorm(a);
  if (n < 1e-15) return { x: 1, y: 0, z: 0 };
  return { x: a.x / n, y: a.y / n, z: a.z / n };
};

export interface RtnBasis {
  rHat: Vec3; // Radial outward
  tHat: Vec3; // Transverse / in-track
  nHat: Vec3; // Normal / cross-track (orbit angular momentum direction)
}

export function buildRtnBasis(position: Vec3, velocity: Vec3): RtnBasis {
  const rHat = vNormalize(position);
  const h = vCross(position, velocity);
  const nHat = vNorm(h) < 1e-12 ? { x: 0, y: 0, z: 1 } : vNormalize(h);
  const tHat = vNormalize(vCross(nHat, rHat));
  return { rHat, tHat, nHat };
}

export function eciToRtn(vec: Vec3, basis: RtnBasis): Vec3 {
  return {
    x: vDot(vec, basis.rHat),
    y: vDot(vec, basis.tHat),
    z: vDot(vec, basis.nHat),
  };
}

export function rtnToEci(rtn: Vec3, basis: RtnBasis): Vec3 {
  return {
    x: basis.rHat.x * rtn.x + basis.tHat.x * rtn.y + basis.nHat.x * rtn.z,
    y: basis.rHat.y * rtn.x + basis.tHat.y * rtn.y + basis.nHat.y * rtn.z,
    z: basis.rHat.z * rtn.x + basis.tHat.z * rtn.y + basis.nHat.z * rtn.z,
  };
}

/**
 * 3x3 symmetric covariance matrix in row-major order.
 */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

/**
 * Rotate diagonal RTN variances (sigmaR^2, sigmaT^2, sigmaN^2) into ECI frame:
 * C_ECI = R * diag(varR, varT, varN) * R^T
 */
export function rtnDiagCovToEci(cov: CovarianceRTN, basis: RtnBasis): Mat3 {
  const vr = cov.sigmaR * cov.sigmaR;
  const vt = cov.sigmaT * cov.sigmaT;
  const vn = cov.sigmaN * cov.sigmaN;
  const { rHat: r, tHat: t, nHat: n } = basis;
  return [
    vr * r.x * r.x + vt * t.x * t.x + vn * n.x * n.x,
    vr * r.x * r.y + vt * t.x * t.y + vn * n.x * n.y,
    vr * r.x * r.z + vt * t.x * t.z + vn * n.x * n.z,
    vr * r.y * r.x + vt * t.y * t.x + vn * n.y * n.x,
    vr * r.y * r.y + vt * t.y * t.y + vn * n.y * n.y,
    vr * r.y * r.z + vt * t.y * t.z + vn * n.y * n.z,
    vr * r.z * r.x + vt * t.z * t.x + vn * n.z * n.x,
    vr * r.z * r.y + vt * t.z * t.y + vn * n.z * n.y,
    vr * r.z * r.z + vt * t.z * t.z + vn * n.z * n.z,
  ];
}

export function addMat3(a: Mat3, b: Mat3): Mat3 {
  return [
    a[0] + b[0], a[1] + b[1], a[2] + b[2],
    a[3] + b[3], a[4] + b[4], a[5] + b[5],
    a[6] + b[6], a[7] + b[7], a[8] + b[8],
  ];
}

function quadForm(u: Vec3, m: Mat3, v: Vec3): number {
  const mvx = m[0] * v.x + m[1] * v.y + m[2] * v.z;
  const mvy = m[3] * v.x + m[4] * v.y + m[5] * v.z;
  const mvz = m[6] * v.x + m[7] * v.y + m[8] * v.z;
  return u.x * mvx + u.y * mvy + u.z * mvz;
}

/**
 * Empirical GP/TLE RTN position & velocity 1-sigma covariance growth model.
 * Reflects published NASA CARA / Vallado / Kelso SGP4 uncertainty envelopes:
 * - Active spacecraft with frequent tracking have tighter baseline covariance.
 * - Uncooperative debris grows faster in-track due to atmospheric drag & B* uncertainty.
 * - Lower-altitude orbits experience stronger drag-driven along-track secular growth (~t^2).
 */
export function estimateCovarianceRTN(
  obj: OrbitalObject,
  evalTimeMs: number,
  options?: {
    extraStalenessDays?: number;
    extraPosNoiseKm?: number;
    extraVelNoiseKmS?: number;
    dropBstar?: boolean;
  }
): CovarianceRTN {
  const rawAgeDays = Math.abs(evalTimeMs - obj.epochMs) / MS_PER_DAY;
  const epochAgeDays = Math.max(0, rawAgeDays + (options?.extraStalenessDays ?? 0));

  const meanAlt = Math.max(180, (obj.elements.perigeeKm + obj.elements.apogeeKm) / 2);
  // Drag sensitivity factor (stronger below 600 km, negligible above 1200 km)
  const dragFactor =
    meanAlt < 480 ? 2.4 : meanAlt < 680 ? 1.35 : meanAlt < 1000 ? 0.85 : 0.25;
  const classFactor =
    obj.objectClass === 'debris'
      ? 1.55
      : obj.objectClass === 'rocket-body'
        ? 1.25
        : obj.objectClass === 'station'
          ? 0.9
          : 0.72;
  const bstarPenalty = options?.dropBstar ? 1.65 : 1.0;

  // Baseline 1-sigma at epoch (km)
  const sR0 = 0.045 * classFactor;
  const sT0 = 0.16 * classFactor;
  const sN0 = 0.055 * classFactor;

  // Growth over epoch age (km)
  const sR = Math.hypot(sR0, 0.018 * classFactor * epochAgeDays);
  const sTLinear = 0.26 * classFactor * dragFactor * epochAgeDays;
  const sTQuad = 0.065 * classFactor * dragFactor * bstarPenalty * epochAgeDays * epochAgeDays;
  const sT = Math.sqrt(sT0 * sT0 + sTLinear * sTLinear + sTQuad * sTQuad);
  const sN = Math.hypot(sN0, 0.028 * classFactor * epochAgeDays);

  const posNoise = options?.extraPosNoiseKm ?? 0;
  const velNoise = options?.extraVelNoiseKmS ?? 0;

  const sigmaR = Math.hypot(sR, posNoise);
  const sigmaT = Math.hypot(sT, posNoise * 1.15);
  const sigmaN = Math.hypot(sN, posNoise);

  // Velocity 1-sigma approximations (km/s), roughly proportional to orbital mean motion
  const nRadS = (obj.elements.meanMotionRevPerDay * 2 * Math.PI) / 86400;
  const sigmaVr = Math.hypot(sigmaT * nRadS * 0.45, velNoise);
  const sigmaVt = Math.hypot(sigmaR * nRadS * 1.4, velNoise * 1.1);
  const sigmaVn = Math.hypot(sigmaN * nRadS * 0.7, velNoise);

  return { sigmaR, sigmaT, sigmaN, sigmaVr, sigmaVt, sigmaVn, epochAgeDays };
}

/**
 * Construct the 2D encounter B-plane frame and project the combined 3D position covariance
 * and relative miss vector onto it.
 *
 * Frame convention:
 * - bHat    = unit(v_sec - v_pri)   (relative encounter velocity axis)
 * - xiHat   = unit(v_rel x r_pri)   (cross-track / out-of-track B-plane axis)
 * - zetaHat = bHat x xiHat          (in-plane B-plane axis)
 */
export function buildBPlane(
  rRelEci: Vec3, // r_sec - r_pri (km)
  vRelEci: Vec3, // v_sec - v_pri (km/s)
  primaryPosEci: Vec3,
  primaryCov: CovarianceRTN,
  secondaryCov: CovarianceRTN,
  primaryBasis: RtnBasis,
  secondaryBasis: RtnBasis,
  hbrKm: number
): BPlaneGeometry {
  const bHat = vNormalize(vRelEci);
  let rawXi = vCross(bHat, primaryPosEci);
  if (vNorm(rawXi) < 1e-6) {
    rawXi = vCross(bHat, { x: 0, y: 0, z: 1 });
  }
  const xiHat = vNormalize(rawXi);
  const zetaHat = vNormalize(vCross(bHat, xiHat));

  // Combined 3D covariance in ECI
  const c1 = rtnDiagCovToEci(primaryCov, primaryBasis);
  const c2 = rtnDiagCovToEci(secondaryCov, secondaryBasis);
  const cComb = addMat3(c1, c2);

  // Project onto 2D B-plane (xi, zeta)
  const cXX = Math.max(1e-10, quadForm(xiHat, cComb, xiHat));
  const cXZ = quadForm(xiHat, cComb, zetaHat);
  const cZZ = Math.max(1e-10, quadForm(zetaHat, cComb, zetaHat));

  // Exact symmetric 2x2 eigendecomposition
  const trace = cXX + cZZ;
  const diff = cXX - cZZ;
  const disc = Math.sqrt(diff * diff + 4 * cXZ * cXZ);
  const lam1 = Math.max(1e-10, 0.5 * (trace + disc));
  const lam2 = Math.max(1e-10, 0.5 * (trace - disc));
  const ellipseAngleRad = 0.5 * Math.atan2(2 * cXZ, diff);

  const sigmaMajorKm = Math.sqrt(lam1);
  const sigmaMinorKm = Math.sqrt(lam2);

  const missXiKm = vDot(rRelEci, xiHat);
  const missZetaKm = vDot(rRelEci, zetaHat);

  // 2D Mahalanobis distance: d_M = sqrt(r^T * Sigma^-1 * r)
  const det = Math.max(1e-20, cXX * cZZ - cXZ * cXZ);
  const mSq =
    (cZZ * missXiKm * missXiKm - 2 * cXZ * missXiKm * missZetaKm + cXX * missZetaKm * missZetaKm) / det;
  const mahalanobis2D = Math.sqrt(Math.max(0, mSq));

  return {
    sigmaMajorKm,
    sigmaMinorKm,
    ellipseAngleRad,
    missXiKm,
    missZetaKm,
    mahalanobis2D,
    area1SigmaKm2: Math.PI * sigmaMajorKm * sigmaMinorKm,
    hbrKm: Math.max(1e-4, hbrKm),
    bHat,
    xiHat,
    zetaHat,
    cXX,
    cXZ,
    cZZ,
  };
}

/**
 * Re-project a shifted miss vector (e.g. post-maneuver) onto an existing BPlaneGeometry
 * without recomputing the covariance matrix.
 */
export function reprojectBPlaneMiss(
  base: BPlaneGeometry,
  newMissXiKm: number,
  newMissZetaKm: number
): BPlaneGeometry {
  const det = Math.max(1e-20, base.cXX * base.cZZ - base.cXZ * base.cXZ);
  const mSq =
    (base.cZZ * newMissXiKm * newMissXiKm -
      2 * base.cXZ * newMissXiKm * newMissZetaKm +
      base.cXX * newMissZetaKm * newMissZetaKm) /
    det;
  return {
    ...base,
    missXiKm: newMissXiKm,
    missZetaKm: newMissZetaKm,
    mahalanobis2D: Math.sqrt(Math.max(0, mSq)),
  };
}
