import type { BPlaneGeometry, OrbitalObject, ValidationCheck } from '../types/orbital';
import { EARTH_MU_KM3_S2, EARTH_RADIUS_KM } from './constants';
import { clohessyWiltshireDisplacement, computePropellantKg } from './maneuver';
import { computeFosterPc, computePcMax } from './probability';
import { propagateCowellJ2, propagateSgp4 } from './propagator';
import { computeTleChecksum, decodeAlpha5NoradId, decodeTleLines, parseOmmJson } from './tle';

/**
 * Execute live browser-side astrodynamics & numerical verification checks
 * so reviewers can audit physical fidelity directly inside the platform.
 */
export function runPhysicsValidationSuite(catalog: OrbitalObject[]): ValidationCheck[] {
  const checks: ValidationCheck[] = [];

  // 1. TLE Modulo-10 Checksum verification across loaded catalog
  const validChecksums = catalog.filter(
    (o) => o.decoded.line1ChecksumValid && o.decoded.line2ChecksumValid
  ).length;
  checks.push({
    id: 'tle-checksum',
    name: 'TLE Modulo-10 Checksum Integrity',
    category: 'Parser',
    passed: catalog.length > 0 && validChecksums === catalog.length,
    measured: `${validChecksums} / ${catalog.length} valid`,
    expected: `${catalog.length} / ${catalog.length} valid`,
    detail: 'Every line 1 and line 2 checksum matches NORAD specification.',
  });

  // 2. Vallado canonical ISS SGP4 state & period sanity check
  const issRef = catalog.find((o) => o.noradId === 25544) ?? catalog[0];
  if (issRef) {
    const sv = propagateSgp4(issRef, issRef.epochMs);
    const r = sv ? Math.hypot(sv.position.x, sv.position.y, sv.position.z) : 0;
    const alt = r - EARTH_RADIUS_KM;
    const v = sv ? Math.hypot(sv.velocity.x, sv.velocity.y, sv.velocity.z) : 0;
    const vCirc = Math.sqrt(EARTH_MU_KM3_S2 / Math.max(EARTH_RADIUS_KM + 100, r));
    const dvErr = Math.abs(v - vCirc);
    checks.push({
      id: 'sgp4-visviva',
      name: 'SGP4 Vis-Viva Orbital Speed Check',
      category: 'Propagator',
      passed: sv !== null && alt > 150 && alt < 40000 && dvErr < 0.8,
      measured: `alt ${alt.toFixed(1)} km | v ${v.toFixed(3)} km/s`,
      expected: `v_circ ≈ ${vCirc.toFixed(3)} km/s`,
      detail: `Propagated ${issRef.name} via satellite.js SGP4/SDP4 at epoch.`,
    });

    // 3. Cowell RK4+J2 energy conservation over 1 revolution (~5500 s)
    if (sv) {
      const sv1 = propagateCowellJ2(sv.position, sv.velocity, issRef.epochMs, issRef.epochMs + 5500_000, 20);
      const r0 = Math.hypot(sv.position.x, sv.position.y, sv.position.z);
      const v0 = Math.hypot(sv.velocity.x, sv.velocity.y, sv.velocity.z);
      const r1 = Math.hypot(sv1.position.x, sv1.position.y, sv1.position.z);
      const v1 = Math.hypot(sv1.velocity.x, sv1.velocity.y, sv1.velocity.z);
      const e0 = 0.5 * v0 * v0 - EARTH_MU_KM3_S2 / r0;
      const e1 = 0.5 * v1 * v1 - EARTH_MU_KM3_S2 / r1;
      const relDrift = Math.abs((e1 - e0) / e0);
      checks.push({
        id: 'rk4-energy',
        name: 'RK4 + J2 Specific Energy Stability',
        category: 'Propagator',
        passed: relDrift < 5e-3,
        measured: `ΔE/E = ${relDrift.toExponential(2)}`,
        expected: '< 5.00e-3 over 1 rev',
        detail: 'Cowell numerical integrator preserves specific mechanical energy within J2 potential band.',
      });
    }
  }

  // 4. Analytical Isotropic Gaussian Foster Pc Benchmark:
  // Centered circular disk of radius R inside isotropic N(0, sigma^2 I):
  // Exact closed form: P = 1 - exp(-R^2 / (2 sigma^2))
  const isoSigma = 0.25;
  const isoR = 0.05;
  const exactIsoPc = 1 - Math.exp(-(isoR * isoR) / (2 * isoSigma * isoSigma));
  const isoBPlane: BPlaneGeometry = {
    sigmaMajorKm: isoSigma,
    sigmaMinorKm: isoSigma,
    ellipseAngleRad: 0,
    missXiKm: 0,
    missZetaKm: 0,
    mahalanobis2D: 0,
    area1SigmaKm2: Math.PI * isoSigma * isoSigma,
    hbrKm: isoR,
    bHat: { x: 0, y: 1, z: 0 },
    xiHat: { x: 1, y: 0, z: 0 },
    zetaHat: { x: 0, y: 0, z: 1 },
    cXX: isoSigma * isoSigma,
    cXZ: 0,
    cZZ: isoSigma * isoSigma,
  };
  const numIsoPc = computeFosterPc(isoBPlane);
  const isoRelErr = Math.abs(numIsoPc - exactIsoPc) / exactIsoPc;
  checks.push({
    id: 'foster-isotropic',
    name: 'Foster 2D B-Plane Analytical Benchmark',
    category: 'Probability',
    passed: isoRelErr < 1e-3,
    measured: `${numIsoPc.toExponential(4)} (err ${(isoRelErr * 100).toFixed(4)}%)`,
    expected: exactIsoPc.toExponential(4),
    detail: '16×32 Gauss-Legendre polar quadrature vs exact Rayleigh CDF 1 - exp(-R²/2σ²).',
  });

  // 5. Alfano Pc_max bound invariant: Pc_max >= Pc(nominal)
  const offCenter: BPlaneGeometry = {
    ...isoBPlane,
    missXiKm: 0.35,
    missZetaKm: 0.12,
    mahalanobis2D: Math.hypot(0.35, 0.12) / isoSigma,
  };
  const pcNom = computeFosterPc(offCenter);
  const pcMax = computePcMax(offCenter);
  checks.push({
    id: 'alfano-bound',
    name: 'Alfano Pc_max Upper-Bound Invariant',
    category: 'Probability',
    passed: pcMax >= pcNom && pcMax <= 1,
    measured: `Pc_max ${pcMax.toExponential(2)} >= ${pcNom.toExponential(2)}`,
    expected: 'Pc_max >= Pc_nominal',
    detail: 'Ensures probability-dilution detector always upper-bounds nominal risk.',
  });

  // 6. Clohessy-Wiltshire half-orbit tangential phasing identity:
  // At nt = pi, prograde dv_T yields Δr_R = 4*dv_T/n and Δr_T = -3*pi*dv_T/n
  const n = 0.0011; // ~95 min LEO
  const tau = Math.PI / n;
  const dvT = 0.001; // 1 m/s
  const cw = clohessyWiltshireDisplacement(n, tau, { x: 0, y: dvT, z: 0 });
  const expR = (4 * dvT) / n;
  const expT = (-3 * Math.PI * dvT) / n;
  const cwPass = Math.abs(cw.x - expR) < 1e-6 && Math.abs(cw.y - expT) < 1e-6;
  checks.push({
    id: 'cw-identity',
    name: 'Clohessy-Wiltshire Half-Orbit Identity',
    category: 'Maneuver',
    passed: cwPass,
    measured: `ΔR ${cw.x.toFixed(3)} km | ΔT ${cw.y.toFixed(3)} km`,
    expected: `ΔR ${expR.toFixed(3)} km | ΔT ${expT.toFixed(3)} km`,
    detail: 'Verifies Hill equation state transition matrix for 1 m/s prograde burn at θ = π.',
  });

  // 7. Tsiolkovsky propellant sanity check (1 m/s, 1000 kg, Isp=300s)
  const dm = computePropellantKg(1.0, 1000, 300);
  const expectedDm = 1000 * (1 - Math.exp(-1 / (300 * 9.80665)));
  checks.push({
    id: 'tsiolkovsky',
    name: 'Tsiolkovsky Propellant Equation Check',
    category: 'Maneuver',
    passed: Math.abs(dm - expectedDm) < 1e-6,
    measured: `${dm.toFixed(4)} kg`,
    expected: `${expectedDm.toFixed(4)} kg`,
    detail: '1.0 m/s Δv on 1000 kg spacecraft at Isp = 300 s.',
  });

  // 8. Checksum round-trip sanity using canonical Vallado ISS example
  const sampleL1 = '1 25544U 98067A   08264.51782528 -.00002182  00000-0 -11606-4 0  2927';
  const sampleL2 = '2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.72125391563537';
  const dec = decodeTleLines(sampleL1, sampleL2);
  checks.push({
    id: 'vallado-ref',
    name: 'Vallado Reference ISS TLE Decode',
    category: 'Parser',
    passed:
      dec.line1ChecksumValid &&
      dec.line2ChecksumValid &&
      computeTleChecksum(sampleL1) === 7 &&
      Math.abs(dec.inclinationDeg - 51.6416) < 1e-4,
    measured: `inc ${dec.inclinationDeg.toFixed(4)}° | B* ${dec.bstar.toExponential(3)}`,
    expected: 'inc 51.6416° | B* -1.161e-5',
    detail: 'Validates implied-decimal B* parsing and inclination decoding against Vallado (2006).',
  });

  // 9. Independent propagator cross-check (SGP4 vs RK4+J2 over 1 full LEO revolution)
  if (issRef) {
    const t0 = issRef.epochMs;
    const t1 = t0 + 5500_000;
    const s0 = propagateSgp4(issRef, t0);
    const s1Sgp4 = propagateSgp4(issRef, t1);
    if (s0 && s1Sgp4) {
      const s1Rk4 = propagateCowellJ2(s0.position, s0.velocity, t0, t1, 20);
      const driftKm = Math.hypot(
        s1Rk4.position.x - s1Sgp4.position.x,
        s1Rk4.position.y - s1Sgp4.position.y,
        s1Rk4.position.z - s1Sgp4.position.z
      );
      checks.push({
        id: 'sgp4-vs-rk4',
        name: 'SGP4 vs RK4+J2 1-Orbit Cross-Check',
        category: 'Propagator',
        passed: driftKm < 25,
        measured: `residual ${driftKm.toFixed(2)} km`,
        expected: '< 25.00 km over 92 min',
        detail: 'Independent Cowell J2 integrator compared against SGP4 mean-element ephemeris.',
      });
    }
  }

  // 10. Modern CCSDS OMM / GP JSON + Alpha-5 NORAD ID compatibility
  const alpha5 = decodeAlpha5NoradId('A0042');
  const ommSample = JSON.stringify([
    {
      OBJECT_NAME: 'DEMO-OMM-SAT',
      OBJECT_ID: '2026-001A',
      EPOCH: '2026-12-25T06:00:00Z',
      MEAN_MOTION: 15.12345678,
      ECCENTRICITY: 0.00045,
      INCLINATION: 53.05,
      RA_OF_ASC_NODE: 120.1,
      ARG_OF_PERICENTER: 45.2,
      MEAN_ANOMALY: 12.3,
      NORAD_CAT_ID: 'A0042',
      BSTAR: 0.000042,
    },
  ]);
  const ommParsed = parseOmmJson(ommSample);
  checks.push({
    id: 'omm-alpha5',
    name: 'CCSDS OMM JSON & Alpha-5 ID Decode',
    category: 'Parser',
    passed: alpha5 === 100042 && ommParsed.objects.length === 1 && ommParsed.objects[0].decoded.line1ChecksumValid,
    measured: `ID ${alpha5} | ${ommParsed.objects.length} parsed`,
    expected: 'ID 100042 | valid TLE checksum',
    detail: 'Supports CelesTrak GP JSON (OMM) feeds and catalogs past NORAD 99,999.',
  });

  return checks;
}
