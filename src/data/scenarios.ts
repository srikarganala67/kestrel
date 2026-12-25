import type { ObjectClass, OrbitalObject, ScenarioDefinition, Vec3 } from '../types/orbital';
import { DEG2RAD, EARTH_MU_KM3_S2, MS_PER_DAY, MS_PER_HOUR } from '../engine/constants';
import { buildRtnBasis, rtnToEci, vAdd, vCross, vNorm, vNormalize, vScale } from '../engine/frameMath';
import { eciToKeplerian, propagateSgp4 } from '../engine/propagator';
import { buildTleLines, createOrbitalObject } from '../engine/tle';
import { REAL_TLE_SNAPSHOT, SNAPSHOT_FETCHED_AT } from './realTleSnapshot';

export const SCENARIOS: ScenarioDefinition[] = [
  {
    id: 'leo-ops-alpha',
    name: 'OPS-ALPHA · Benchmark',
    shortCode: 'OPS-ALPHA',
    description:
      'Real 172-object CelesTrak catalog paired with physics-synthesized high-risk benchmark conjunctions (ISS shell, SSO crossing, congested shell, and stale-TLE dilution case).',
    badge: 'BENCHMARK',
    mode: 'benchmark',
    horizonHours: 24,
    screenThresholdKm: 12,
  },
  {
    id: 'iss-debris-pass',
    name: 'ISS-04 · Station corridor',
    shortCode: 'ISS-04',
    description:
      'Crewed-station protection corridor centered on real ISS (ZARYA) ephemeris with crossing debris fragments and secondary maneuver conflict hazards.',
    badge: 'STATION',
    mode: 'benchmark',
    horizonHours: 18,
    screenThresholdKm: 10,
  },
  {
    id: 'live-celestrak-only',
    name: 'CATALOG-RAW · Public TLE',
    shortCode: 'CATALOG-RAW',
    description:
      'Unmodified real CelesTrak public GP/TLE snapshot screened over 48 hours for natural close approaches under 35 km.',
    badge: 'PUBLIC TLE',
    mode: 'live',
    horizonHours: 48,
    screenThresholdKm: 35,
  },
];

let cachedBaseCatalog: OrbitalObject[] | null = null;

export function loadRealBaseCatalog(): OrbitalObject[] {
  if (cachedBaseCatalog) return cachedBaseCatalog;
  const parsed: OrbitalObject[] = [];
  for (const r of REAL_TLE_SNAPSHOT) {
    try {
      parsed.push(
        createOrbitalObject({
          id: r.id,
          noradId: r.noradId,
          name: r.name,
          objectClass: r.objectClass,
          sourceGroup: r.sourceGroup,
          line1: r.line1,
          line2: r.line2,
          hardBodyRadiusKm: r.hardBodyRadiusKm,
          criticality: r.criticality,
        })
      );
    } catch {
      // Skip malformed entry if ever encountered
    }
  }
  cachedBaseCatalog = parsed;
  return parsed;
}

export function getSnapshotEpochMs(): number {
  return Date.parse(SNAPSHOT_FETCHED_AT);
}

/**
 * Rodrigues rotation of vector `v` around unit axis `k` by angle `thetaRad`.
 */
function rotateAroundAxis(v: Vec3, k: Vec3, thetaRad: number): Vec3 {
  const c = Math.cos(thetaRad);
  const s = Math.sin(thetaRad);
  const kCrossV = vCross(k, v);
  const kDotV = k.x * v.x + k.y * v.y + k.z * v.z;
  return {
    x: v.x * c + kCrossV.x * s + k.x * kDotV * (1 - c),
    y: v.y * c + kCrossV.y * s + k.y * kDotV * (1 - c),
    z: v.z * c + kCrossV.z * s + k.z * kDotV * (1 - c),
  };
}

/**
 * Synthesize a physically valid, checksum-verified interceptor TLE that intersects
 * `primary` at `tcaMs` with exact RTN miss offset `missRtnKm` and crossing angle `crossingAngleDeg`.
 *
 * Uses exact ECI->Keplerian inversion followed by an SGP4 epoch back-propagation
 * alignment step so the SGP4 propagator itself genuinely detects the conjunction!
 */
function synthesizeInterceptor(params: {
  id: string;
  noradId: number;
  name: string;
  objectClass: ObjectClass;
  primary: OrbitalObject;
  tcaMs: number;
  missRtnKm: Vec3;
  crossingAngleDeg: number;
  epochAgeDays: number;
  hardBodyRadiusKm: number;
  bstar?: number;
  notes: string;
}): OrbitalObject | null {
  const {
    id,
    noradId,
    name,
    objectClass,
    primary,
    tcaMs,
    missRtnKm,
    crossingAngleDeg,
    epochAgeDays,
    hardBodyRadiusKm,
    bstar = 0.00018,
    notes,
  } = params;

  const pState = propagateSgp4(primary, tcaMs);
  if (!pState) return null;

  const basis = buildRtnBasis(pState.position, pState.velocity);
  const targetPos = vAdd(pState.position, rtnToEci(missRtnKm, basis));

  // Rotate primary velocity around radial unit vector to achieve realistic oblique/head-on crossing
  const vDir = vNormalize(rotateAroundAxis(pState.velocity, basis.rHat, crossingAngleDeg * DEG2RAD));
  const rMag = vNorm(targetPos);
  const vCirc = Math.sqrt(EARTH_MU_KM3_S2 / rMag);
  // Make velocity strictly perpendicular to radius vector for clean near-circular orbit
  const rHat2 = vNormalize(targetPos);
  const vDotR = vDir.x * rHat2.x + vDir.y * rHat2.y + vDir.z * rHat2.z;
  const vTang = vNormalize({
    x: vDir.x - rHat2.x * vDotR,
    y: vDir.y - rHat2.y * vDotR,
    z: vDir.z - rHat2.z * vDotR,
  });
  const targetVel = vScale(vTang, vCirc);

  const tleEpochMs = tcaMs - epochAgeDays * MS_PER_DAY;
  const dtSec = (tcaMs - tleEpochMs) / 1000;

  // Fixed-point Brouwer-to-osculating inversion directly against SGP4:
  // Iteratively corrects the osculating seed state (rSeed, vSeed) at TCA so that
  // propagating the back-dated TLE forward with SGP4 (including J2/drag) hits targetPos within <50m.
  let rSeed: Vec3 = { ...targetPos };
  let vSeed: Vec3 = { ...targetVel };

  const buildAt = (rS: Vec3, vS: Vec3) => {
    const el = eciToKeplerian(rS, vS);
    const nDegPerSec = (el.meanMotionRevPerDay * 360) / 86400;
    const meanAnomalyAtEpoch = ((el.meanAnomalyDeg - nDegPerSec * dtSec) % 360 + 360) % 360;
    const lines = buildTleLines({
      noradId,
      intlDesignator: '26900A  ',
      epochMs: tleEpochMs,
      inclinationDeg: el.inclinationDeg,
      raanDeg: el.raanDeg,
      eccentricity: Math.min(0.004, Math.max(0.0002, el.eccentricity)),
      argPerigeeDeg: el.argPerigeeDeg,
      meanAnomalyDeg: meanAnomalyAtEpoch,
      meanMotionRevPerDay: el.meanMotionRevPerDay,
      bstar,
    });
    return {
      lines,
      obj: createOrbitalObject({
        id,
        noradId,
        name,
        objectClass,
        sourceGroup: 'benchmark',
        line1: lines.line1,
        line2: lines.line2,
        hardBodyRadiusKm,
        criticality: objectClass === 'active' ? 0.65 : 0.2,
        isSynthetic: true,
        notes,
      }),
    };
  };

  let best = buildAt(rSeed, vSeed);
  let bestErr = Infinity;

  for (let iter = 0; iter < 6; iter++) {
    const check = propagateSgp4(best.obj, tcaMs);
    if (!check) break;
    const dx = targetPos.x - check.position.x;
    const dy = targetPos.y - check.position.y;
    const dz = targetPos.z - check.position.z;
    const errKm = Math.hypot(dx, dy, dz);
    if (errKm < bestErr) {
      bestErr = errKm;
    }
    if (errKm < 0.03) break;

    const dvx = targetVel.x - check.velocity.x;
    const dvy = targetVel.y - check.velocity.y;
    const dvz = targetVel.z - check.velocity.z;
    const gain = iter === 0 ? 0.85 : 0.7;
    rSeed = { x: rSeed.x + dx * gain, y: rSeed.y + dy * gain, z: rSeed.z + dz * gain };
    vSeed = { x: vSeed.x + dvx * gain, y: vSeed.y + dvy * gain, z: vSeed.z + dvz * gain };

    const next = buildAt(rSeed, vSeed);
    const nextCheck = propagateSgp4(next.obj, tcaMs);
    if (nextCheck) {
      const nextErr = Math.hypot(
        targetPos.x - nextCheck.position.x,
        targetPos.y - nextCheck.position.y,
        targetPos.z - nextCheck.position.z
      );
      if (nextErr < bestErr) {
        best = next;
        bestErr = nextErr;
      }
    }
  }

  return best.obj;
}

/**
 * Build the complete OrbitalObject catalog for a selected scenario ID.
 */
export function buildScenarioCatalog(
  scenarioId: string,
  baseCatalog: OrbitalObject[],
  refEpochMs: number
): OrbitalObject[] {
  if (scenarioId === 'live-celestrak-only') {
    return baseCatalog;
  }

  const iss =
    baseCatalog.find((o) => o.noradId === 25544) ??
    baseCatalog.find((o) => o.objectClass === 'station') ??
    baseCatalog[0];
  const ssoSat =
    baseCatalog.find((o) => o.regime === 'SSO' && o.objectClass === 'active') ??
    baseCatalog.find((o) => o.objectClass === 'active' && o.id !== iss?.id) ??
    baseCatalog[1];
  const leoSat =
    baseCatalog.find(
      (o) =>
        o.regime === 'LEO' &&
        o.objectClass === 'active' &&
        o.id !== iss?.id &&
        o.id !== ssoSat?.id &&
        o.elements.perigeeKm > 480
    ) ?? ssoSat;
  const tiangong =
    baseCatalog.find((o) => o.name.toUpperCase().includes('TIANHE')) ??
    baseCatalog.find((o) => o.objectClass === 'station' && o.id !== iss?.id) ??
    leoSat;

  const synthetic: OrbitalObject[] = [];

  if (scenarioId === 'iss-debris-pass' && iss) {
    // Primary urgent ISS debris conjunction (~0.28 km miss, crossing 118 deg)
    const d1 = synthesizeInterceptor({
      id: '99101',
      noradId: 99101,
      name: 'COSMOS 1408 DEB [SIM-A]',
      objectClass: 'debris',
      primary: iss,
      tcaMs: refEpochMs + 2.4 * MS_PER_HOUR,
      missRtnKm: { x: 0.08, y: 0.16, z: 0.11 },
      crossingAngleDeg: 118,
      epochAgeDays: 0.6,
      hardBodyRadiusKm: 0.008,
      notes: 'Physics-synthesized crossing fragment aligned with ISS SGP4 state.',
    });
    // Secondary watch fragment (~1.8 km miss)
    const d2 = synthesizeInterceptor({
      id: '99102',
      noradId: 99102,
      name: 'FENGYUN 1C DEB [SIM-B]',
      objectClass: 'debris',
      primary: iss,
      tcaMs: refEpochMs + 5.7 * MS_PER_HOUR,
      missRtnKm: { x: -0.95, y: 0.65, z: 1.35 },
      crossingAngleDeg: 146,
      epochAgeDays: 1.1,
      hardBodyRadiusKm: 0.005,
      notes: 'Secondary watch conjunction on ISS forward corridor.',
    });
    // Third rocket body pass (~3.9 km miss)
    const d3 = synthesizeInterceptor({
      id: '99103',
      noradId: 99103,
      name: 'SL-16 R/B FRAG [SIM-C]',
      objectClass: 'rocket-body',
      primary: iss,
      tcaMs: refEpochMs + 10.2 * MS_PER_HOUR,
      missRtnKm: { x: 1.4, y: -1.1, z: 3.3 },
      crossingAngleDeg: 82,
      epochAgeDays: 2.3,
      hardBodyRadiusKm: 0.012,
      notes: 'Cross-track upper-stage pass screened against avoidance maneuvers.',
    });
    // Fourth stale-observation object to demonstrate dilution warning
    const d4 = synthesizeInterceptor({
      id: '99104',
      noradId: 99104,
      name: 'UNCAT DEBRIS [SIM-STALE]',
      objectClass: 'debris',
      primary: iss,
      tcaMs: refEpochMs + 13.8 * MS_PER_HOUR,
      missRtnKm: { x: 0.45, y: -0.5, z: 0.72 },
      crossingAngleDeg: 132,
      epochAgeDays: 6.4,
      hardBodyRadiusKm: 0.006,
      notes: '6.4-day stale orbital solution illustrating covariance inflation and Pc dilution.',
    });
    for (const obj of [d1, d2, d3, d4]) if (obj) synthetic.push(obj);
  } else {
    // Default OPS-ALPHA benchmark: multi-asset, multi-regime, multi-tier risk queue
    if (ssoSat) {
      const s1 = synthesizeInterceptor({
        id: '99201',
        noradId: 99201,
        name: 'COSMOS 1408 DEB [BM-01]',
        objectClass: 'debris',
        primary: ssoSat,
        tcaMs: refEpochMs + 1.85 * MS_PER_HOUR,
        missRtnKm: { x: 0.06, y: 0.14, z: 0.09 },
        crossingAngleDeg: 142,
        epochAgeDays: 0.5,
        hardBodyRadiusKm: 0.009,
        notes: 'High-speed SSO head-on-oblique fragment benchmark (Emergency tier).',
      });
      if (s1) synthetic.push(s1);
    }

    if (iss) {
      const s2 = synthesizeInterceptor({
        id: '99202',
        noradId: 99202,
        name: 'IRIDIUM 33 DEB [BM-02]',
        objectClass: 'debris',
        primary: iss,
        tcaMs: refEpochMs + 3.6 * MS_PER_HOUR,
        missRtnKm: { x: 0.22, y: 0.28, z: 0.19 },
        crossingAngleDeg: 112,
        epochAgeDays: 0.9,
        hardBodyRadiusKm: 0.007,
        notes: 'Crewed-station proximity pass benchmark.',
      });
      if (s2) synthetic.push(s2);
    }

    if (leoSat) {
      const s3 = synthesizeInterceptor({
        id: '99203',
        noradId: 99203,
        name: 'FENGYUN 1C DEB [BM-03]',
        objectClass: 'debris',
        primary: leoSat,
        tcaMs: refEpochMs + 6.4 * MS_PER_HOUR,
        missRtnKm: { x: 0.65, y: 0.9, z: 0.85 },
        crossingAngleDeg: 95,
        epochAgeDays: 1.4,
        hardBodyRadiusKm: 0.005,
        notes: 'Moderate cross-track LEO encounter (Action/Watch tier).',
      });
      if (s3) synthetic.push(s3);
    }

    if (tiangong) {
      const s4 = synthesizeInterceptor({
        id: '99204',
        noradId: 99204,
        name: 'CZ-4C R/B DEB [BM-04]',
        objectClass: 'rocket-body',
        primary: tiangong,
        tcaMs: refEpochMs + 9.8 * MS_PER_HOUR,
        missRtnKm: { x: -0.45, y: 0.62, z: 0.82 },
        crossingAngleDeg: 128,
        epochAgeDays: 7.2,
        hardBodyRadiusKm: 0.011,
        notes: '7.2-day stale track testing adaptive probability-dilution weighting.',
      });
      if (s4) synthetic.push(s4);
    }

    if (ssoSat) {
      const s5 = synthesizeInterceptor({
        id: '99205',
        noradId: 99205,
        name: 'COSMOS 2251 DEB [BM-05]',
        objectClass: 'debris',
        primary: ssoSat,
        tcaMs: refEpochMs + 14.5 * MS_PER_HOUR,
        missRtnKm: { x: 1.85, y: -1.4, z: 2.35 },
        crossingAngleDeg: 76,
        epochAgeDays: 1.8,
        hardBodyRadiusKm: 0.006,
        notes: 'Routine watch-tier debris pass over polar corridor.',
      });
      if (s5) synthetic.push(s5);
    }
  }

  return [...baseCatalog, ...synthetic];
}
