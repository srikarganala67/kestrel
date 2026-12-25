import {
  degreesLat,
  degreesLong,
  eciToEcf,
  eciToGeodetic,
  gstime,
  propagate,
  twoline2satrec,
  type SatRec,
} from 'satellite.js';
import type { GeodeticPoint, KeplerianElements, OrbitalObject, StateVector, Vec3 } from '../types/orbital';
import { DEG2RAD, EARTH_J2, EARTH_MU_KM3_S2, EARTH_RADIUS_KM, RAD2DEG } from './constants';
import { vCross, vDot, vNorm } from './frameMath';

const satrecCache = new Map<string, SatRec>();

export function getSatRec(obj: Pick<OrbitalObject, 'line1' | 'line2'>): SatRec {
  const key = `${obj.line1}|${obj.line2}`;
  const cached = satrecCache.get(key);
  if (cached) return cached;
  const satrec = twoline2satrec(obj.line1, obj.line2);
  if (satrecCache.size > 2000) {
    satrecCache.clear();
  }
  satrecCache.set(key, satrec);
  return satrec;
}

/**
 * Propagate an object to a UTC millisecond timestamp using validated SGP4/SDP4.
 * Returns null if the object decayed or SGP4 reported a numerical error.
 */
export function propagateSgp4(
  obj: Pick<OrbitalObject, 'line1' | 'line2'>,
  timeMs: number
): StateVector | null {
  const satrec = getSatRec(obj);
  const res = propagate(satrec, new Date(timeMs));
  if (!res || !res.position || !res.velocity) return null;
  if (typeof res.position === 'boolean' || typeof res.velocity === 'boolean') return null;
  const p = res.position;
  const v = res.velocity;
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return null;
  if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) return null;
  return {
    position: { x: p.x, y: p.y, z: p.z },
    velocity: { x: v.x, y: v.y, z: v.z },
    timeMs,
  };
}

export function eciToGeodeticPoint(posEci: Vec3, timeMs: number): GeodeticPoint {
  const gmst = gstime(new Date(timeMs));
  const gd = eciToGeodetic(posEci, gmst);
  return {
    latDeg: degreesLat(gd.latitude),
    lonDeg: degreesLong(gd.longitude),
    altKm: gd.height,
  };
}

export function eciToEcfVec(posEci: Vec3, timeMs: number): Vec3 {
  const gmst = gstime(new Date(timeMs));
  const ecf = eciToEcf(posEci, gmst);
  return { x: ecf.x, y: ecf.y, z: ecf.z };
}

export function getGmstRad(timeMs: number): number {
  return gstime(new Date(timeMs));
}

/**
 * Convert ECI position & velocity (km, km/s) to classical osculating Keplerian elements.
 */
export function eciToKeplerian(pos: Vec3, vel: Vec3): KeplerianElements {
  const r = vNorm(pos);
  const v2 = vDot(vel, vel);
  const h = vCross(pos, vel);
  const hMag = vNorm(h);

  const kHat: Vec3 = { x: 0, y: 0, z: 1 };
  const n = vCross(kHat, h);
  const nMag = vNorm(n);

  const rDotV = vDot(pos, vel);
  const c1 = (v2 - EARTH_MU_KM3_S2 / r) / EARTH_MU_KM3_S2;
  const c2 = rDotV / EARTH_MU_KM3_S2;
  const eVec: Vec3 = {
    x: c1 * pos.x - c2 * vel.x,
    y: c1 * pos.y - c2 * vel.y,
    z: c1 * pos.z - c2 * vel.z,
  };
  const e = vNorm(eVec);

  const energy = 0.5 * v2 - EARTH_MU_KM3_S2 / r;
  const smaKm = Math.abs(energy) > 1e-10 ? -EARTH_MU_KM3_S2 / (2 * energy) : r;

  const incRad = Math.acos(Math.max(-1, Math.min(1, h.z / Math.max(1e-12, hMag))));
  const incDeg = incRad * RAD2DEG;

  let raanRad = 0;
  if (nMag > 1e-8) {
    raanRad = Math.acos(Math.max(-1, Math.min(1, n.x / nMag)));
    if (n.y < 0) raanRad = 2 * Math.PI - raanRad;
  }

  let argPRad = 0;
  if (nMag > 1e-8 && e > 1e-6) {
    argPRad = Math.acos(Math.max(-1, Math.min(1, vDot(n, eVec) / (nMag * e))));
    if (eVec.z < 0) argPRad = 2 * Math.PI - argPRad;
  }

  let nuRad = 0;
  if (e > 1e-6) {
    nuRad = Math.acos(Math.max(-1, Math.min(1, vDot(eVec, pos) / (e * r))));
    if (rDotV < 0) nuRad = 2 * Math.PI - nuRad;
  } else if (nMag > 1e-8) {
    nuRad = Math.acos(Math.max(-1, Math.min(1, vDot(n, pos) / (nMag * r))));
    if (pos.z < 0) nuRad = 2 * Math.PI - nuRad;
  } else {
    nuRad = Math.atan2(pos.y, pos.x);
    if (nuRad < 0) nuRad += 2 * Math.PI;
  }

  // True anomaly -> Eccentric anomaly -> Mean anomaly
  let M = nuRad;
  if (e < 0.9999) {
    const sinE = (Math.sqrt(1 - e * e) * Math.sin(nuRad)) / (1 + e * Math.cos(nuRad));
    const cosE = (e + Math.cos(nuRad)) / (1 + e * Math.cos(nuRad));
    const E = Math.atan2(sinE, cosE);
    M = E - e * Math.sin(E);
    if (M < 0) M += 2 * Math.PI;
  }

  const perigeeKm = smaKm * (1 - e) - EARTH_RADIUS_KM;
  const apogeeKm = smaKm * (1 + e) - EARTH_RADIUS_KM;
  const nRadS = Math.sqrt(EARTH_MU_KM3_S2 / Math.pow(Math.max(EARTH_RADIUS_KM + 100, smaKm), 3));
  const periodMin = (2 * Math.PI) / nRadS / 60;
  const meanMotionRevPerDay = 1440 / periodMin;

  return {
    semiMajorAxisKm: smaKm,
    eccentricity: e,
    inclinationDeg: incDeg,
    raanDeg: raanRad * RAD2DEG,
    argPerigeeDeg: argPRad * RAD2DEG,
    meanAnomalyDeg: M * RAD2DEG,
    trueAnomalyDeg: nuRad * RAD2DEG,
    perigeeKm,
    apogeeKm,
    periodMin,
    meanMotionRevPerDay,
  };
}

/**
 * Simplified exponential atmospheric density (kg/m^3) anchored to Vallado/USSA-76 tables
 * for realistic LEO drag perturbation during multi-orbit maneuver verification.
 */
function atmosphericDensityKgM3(altKm: number): number {
  if (altKm > 1000) return 0;
  if (altKm < 150) return 2.0e-9 * Math.exp(-(altKm - 150) / 27);
  if (altKm < 250) return 2.789e-10 * Math.exp(-(altKm - 200) / 37.1);
  if (altKm < 350) return 7.248e-11 * Math.exp(-(altKm - 250) / 45.5);
  if (altKm < 450) return 9.518e-12 * Math.exp(-(altKm - 350) / 58.2);
  if (altKm < 600) return 6.967e-13 * Math.exp(-(altKm - 450) / 69.5);
  if (altKm < 800) return 1.454e-13 * Math.exp(-(altKm - 600) / 76.5);
  return 1.074e-14 * Math.exp(-(altKm - 800) / 89.2);
}

/**
 * Numerical Cowell acceleration: two-body gravity + J2 oblateness (+ optional drag) in km/s^2.
 */
function accelTwoBodyJ2(p: Vec3, v?: Vec3, bstar = 0): Vec3 {
  const r2 = p.x * p.x + p.y * p.y + p.z * p.z;
  const r = Math.sqrt(r2);
  const r3 = r2 * r;
  const muOverR3 = -EARTH_MU_KM3_S2 / r3;

  // J2 zonal harmonic perturbation
  const z2OverR2 = (p.z * p.z) / r2;
  const re2OverR2 = (EARTH_RADIUS_KM * EARTH_RADIUS_KM) / r2;
  const j2Factor = 1.5 * EARTH_J2 * re2OverR2 * muOverR3;

  let ax = p.x * (muOverR3 + j2Factor * (1 - 5 * z2OverR2));
  let ay = p.y * (muOverR3 + j2Factor * (1 - 5 * z2OverR2));
  let az = p.z * (muOverR3 + j2Factor * (3 - 5 * z2OverR2));

  // Optional exponential atmospheric drag proportional to ballistic proxy B*
  if (v && bstar > 0) {
    const altKm = r - EARTH_RADIUS_KM;
    if (altKm < 1000) {
      const rho = atmosphericDensityKgM3(altKm); // kg/m^3
      // Atmosphere co-rotates with Earth: v_rel = v - omega_E x r
      const omegaE = 7.2921159e-5; // rad/s
      const vrx = v.x + omegaE * p.y;
      const vry = v.y - omegaE * p.x;
      const vrz = v.z;
      const vRel = Math.sqrt(vrx * vrx + vry * vry + vrz * vrz);
      // Approximate CD*A/m conversion from SGP4 B* (earth-radii^-1) with reference rho0 = 2.461e-5 kg/m^2/ER
      const dragCoeff = Math.min(2e-4, Math.abs(bstar) * 1.2) * rho * 1e6;
      const dragMag = -0.5 * dragCoeff * vRel;
      ax += dragMag * vrx;
      ay += dragMag * vry;
      az += dragMag * vrz;
    }
  }

  return { x: ax, y: ay, z: az };
}

/**
 * High-accuracy 4th-order Runge-Kutta (RK4) numerical propagator with J2 oblateness
 * and optional exponential atmospheric drag (`bstar > 0`).
 * Used to propagate post-maneuver states independently of SGP4 mean elements.
 */
export function propagateCowellJ2(
  pos0: Vec3,
  vel0: Vec3,
  t0Ms: number,
  targetTimeMs: number,
  maxStepSec = 20,
  bstar = 0
): StateVector {
  const totalSec = (targetTimeMs - t0Ms) / 1000;
  if (Math.abs(totalSec) < 1e-6) {
    return { position: { ...pos0 }, velocity: { ...vel0 }, timeMs: targetTimeMs };
  }

  const steps = Math.max(1, Math.ceil(Math.abs(totalSec) / maxStepSec));
  const h = totalSec / steps;
  const h2 = h * 0.5;
  const h6 = h / 6;

  let px = pos0.x, py = pos0.y, pz = pos0.z;
  let vx = vel0.x, vy = vel0.y, vz = vel0.z;

  for (let i = 0; i < steps; i++) {
    const a1 = accelTwoBodyJ2({ x: px, y: py, z: pz }, { x: vx, y: vy, z: vz }, bstar);
    const k1px = vx, k1py = vy, k1pz = vz;
    const k1vx = a1.x, k1vy = a1.y, k1vz = a1.z;

    const p2 = { x: px + h2 * k1px, y: py + h2 * k1py, z: pz + h2 * k1pz };
    const v2 = { x: vx + h2 * k1vx, y: vy + h2 * k1vy, z: vz + h2 * k1vz };
    const a2 = accelTwoBodyJ2(p2, v2, bstar);
    const k2px = v2.x, k2py = v2.y, k2pz = v2.z;
    const k2vx = a2.x, k2vy = a2.y, k2vz = a2.z;

    const p3 = { x: px + h2 * k2px, y: py + h2 * k2py, z: pz + h2 * k2pz };
    const v3 = { x: vx + h2 * k2vx, y: vy + h2 * k2vy, z: vz + h2 * k2vz };
    const a3 = accelTwoBodyJ2(p3, v3, bstar);
    const k3px = v3.x, k3py = v3.y, k3pz = v3.z;
    const k3vx = a3.x, k3vy = a3.y, k3vz = a3.z;

    const p4 = { x: px + h * k3px, y: py + h * k3py, z: pz + h * k3pz };
    const v4 = { x: vx + h * k3vx, y: vy + h * k3vy, z: vz + h * k3vz };
    const a4 = accelTwoBodyJ2(p4, v4, bstar);
    const k4px = v4.x, k4py = v4.y, k4pz = v4.z;
    const k4vx = a4.x, k4vy = a4.y, k4vz = a4.z;

    px += h6 * (k1px + 2 * k2px + 2 * k3px + k4px);
    py += h6 * (k1py + 2 * k2py + 2 * k3py + k4py);
    pz += h6 * (k1pz + 2 * k2pz + 2 * k3pz + k4pz);

    vx += h6 * (k1vx + 2 * k2vx + 2 * k3vx + k4vx);
    vy += h6 * (k1vy + 2 * k2vy + 2 * k3vy + k4vy);
    vz += h6 * (k1vz + 2 * k2vz + 2 * k3vz + k4vz);
  }

  return {
    position: { x: px, y: py, z: pz },
    velocity: { x: vx, y: vy, z: vz },
    timeMs: targetTimeMs,
  };
}

/**
 * Sample a full orbit arc for 3D/2D rendering using SGP4.
 */
export function sampleOrbitTrack(
  obj: OrbitalObject,
  centerTimeMs: number,
  segments = 128,
  revFraction = 1.05
): { timeMs: number; position: Vec3; velocity: Vec3 }[] {
  const periodMs = Math.min(obj.elements.periodMin, 240) * 60_000;
  const halfSpanMs = (periodMs * revFraction) / 2;
  const points: { timeMs: number; position: Vec3; velocity: Vec3 }[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = centerTimeMs - halfSpanMs + (i / segments) * (2 * halfSpanMs);
    const sv = propagateSgp4(obj, t);
    if (sv) {
      points.push({ timeMs: t, position: sv.position, velocity: sv.velocity });
    }
  }
  return points;
}

/**
 * Sample a post-maneuver ghost orbit arc from the burn epoch forward using RK4+J2.
 */
export function samplePostBurnTrack(
  burnPosEci: Vec3,
  postBurnVelEci: Vec3,
  burnTimeMs: number,
  durationMs: number,
  segments = 128
): { timeMs: number; position: Vec3 }[] {
  const pts: { timeMs: number; position: Vec3 }[] = [];
  let state: StateVector = { position: { ...burnPosEci }, velocity: { ...postBurnVelEci }, timeMs: burnTimeMs };
  pts.push({ timeMs: burnTimeMs, position: { ...burnPosEci } });

  for (let i = 1; i <= segments; i++) {
    const t = burnTimeMs + (i / segments) * durationMs;
    state = propagateCowellJ2(state.position, state.velocity, state.timeMs, t, 20);
    pts.push({ timeMs: t, position: { ...state.position } });
  }
  return pts;
}

/**
 * Approximate astronomical sub-solar unit vector in ECI and geodetic (lat, lon)
 * for accurate day/night solar terminator shading on both 3D globe and 2D map.
 */
export function getSunDirection(timeMs: number): { eciUnit: Vec3; latDeg: number; lonDeg: number } {
  const jd = timeMs / 86_400_000 + 2440587.5;
  const d = jd - 2451545.0; // days since J2000.0
  const g = ((357.529 + 0.98560028 * d) % 360) * DEG2RAD;
  const q = (280.459 + 0.98564736 * d) % 360;
  const L = ((q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) % 360) * DEG2RAD;
  const e = (23.439 - 0.00000036 * d) * DEG2RAD;

  const x = Math.cos(L);
  const y = Math.cos(e) * Math.sin(L);
  const z = Math.sin(e) * Math.sin(L);

  const gmst = gstime(new Date(timeMs));
  const ra = Math.atan2(y, x);
  const dec = Math.asin(Math.max(-1, Math.min(1, z)));
  let lonDeg = (ra - gmst) * RAD2DEG;
  lonDeg = ((lonDeg + 540) % 360) - 180;

  return {
    eciUnit: { x, y, z },
    latDeg: dec * RAD2DEG,
    lonDeg,
  };
}
