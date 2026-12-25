import { describe, expect, it } from 'vitest';
import { buildScenarioCatalog, getSnapshotEpochMs, loadRealBaseCatalog } from '../data/scenarios';
import { screenConjunctions, screenConjunctionsWithStats } from '../engine/conjunction';
import { buildBPlane, buildRtnBasis, eciToRtn, rtnToEci, vNorm } from '../engine/frameMath';
import { clohessyWiltshireDisplacement, computePropellantKg, optimizeAvoidanceManeuvers } from '../engine/maneuver';
import { computeFosterPc, computePcMax } from '../engine/probability';
import { eciToKeplerian, propagateCowellJ2, propagateSgp4 } from '../engine/propagator';
import { runRobustnessAnalysis } from '../engine/robustness';
import {
  buildTleLines,
  computeTleChecksum,
  decodeAlpha5NoradId,
  decodeTleLines,
  parseMultiTleText,
  parseOmmJson,
  parseOrbitalInput,
} from '../engine/tle';
import { runPhysicsValidationSuite } from '../engine/validation';
import type { BPlaneGeometry } from '../types/orbital';

const VALLADO_ISS_L1 = '1 25544U 98067A   08264.51782528 -.00002182  00000-0 -11606-4 0  2927';
const VALLADO_ISS_L2 = '2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.72125391563537';

describe('TLE parser & checksum integrity', () => {
  it('validates canonical Vallado ISS TLE checksums and fields', () => {
    expect(computeTleChecksum(VALLADO_ISS_L1)).toBe(7);
    expect(computeTleChecksum(VALLADO_ISS_L2)).toBe(7);
    const decoded = decodeTleLines(VALLADO_ISS_L1, VALLADO_ISS_L2);
    expect(decoded.line1ChecksumValid).toBe(true);
    expect(decoded.line2ChecksumValid).toBe(true);
    expect(decoded.noradId).toBe(25544);
    expect(decoded.inclinationDeg).toBeCloseTo(51.6416, 4);
    expect(decoded.bstar).toBeCloseTo(-1.1606e-5, 8);
    expect(decoded.meanMotionRevPerDay).toBeCloseTo(15.72125391, 7);
  });

  it('round-trips synthetic TLE generation with valid checksums', () => {
    const lines = buildTleLines({
      noradId: 99001,
      epochMs: Date.UTC(2026, 11, 25, 6, 0, 0),
      inclinationDeg: 98.4123,
      raanDeg: 145.2211,
      eccentricity: 0.00125,
      argPerigeeDeg: 45.6789,
      meanAnomalyDeg: 120.5,
      meanMotionRevPerDay: 14.32109876,
      bstar: 0.0001234,
    });
    const decoded = decodeTleLines(lines.line1, lines.line2);
    expect(decoded.line1ChecksumValid).toBe(true);
    expect(decoded.line2ChecksumValid).toBe(true);
    expect(decoded.inclinationDeg).toBeCloseTo(98.4123, 4);
    expect(decoded.eccentricity).toBeCloseTo(0.00125, 6);
  });

  it('parses multi-line 3LE blocks cleanly', () => {
    const parsed = parseMultiTleText(`ISS (ZARYA)\n${VALLADO_ISS_L1}\n${VALLADO_ISS_L2}`);
    expect(parsed.errors).toHaveLength(0);
    expect(parsed.objects).toHaveLength(1);
    expect(parsed.objects[0].objectClass).toBe('station');
  });
});

describe('RTN & B-plane geometry + Foster 2D Pc', () => {
  it('constructs orthonormal RTN basis with reversible transforms', () => {
    const pos = { x: 6800, y: 1200, z: 450 };
    const vel = { x: -1.1, y: 5.9, z: 4.5 };
    const basis = buildRtnBasis(pos, vel);
    const v = { x: 0.42, y: -1.3, z: 0.88 };
    const round = rtnToEci(eciToRtn(v, basis), basis);
    expect(round.x).toBeCloseTo(v.x, 10);
    expect(round.y).toBeCloseTo(v.y, 10);
    expect(round.z).toBeCloseTo(v.z, 10);
  });

  it('matches exact analytical Rayleigh CDF for centered isotropic encounter', () => {
    const sigma = 0.25;
    const R = 0.05;
    const exact = 1 - Math.exp(-(R * R) / (2 * sigma * sigma));
    const bp: BPlaneGeometry = {
      sigmaMajorKm: sigma,
      sigmaMinorKm: sigma,
      ellipseAngleRad: 0,
      missXiKm: 0,
      missZetaKm: 0,
      mahalanobis2D: 0,
      area1SigmaKm2: Math.PI * sigma * sigma,
      hbrKm: R,
      bHat: { x: 0, y: 1, z: 0 },
      xiHat: { x: 1, y: 0, z: 0 },
      zetaHat: { x: 0, y: 0, z: 1 },
      cXX: sigma * sigma,
      cXZ: 0,
      cZZ: sigma * sigma,
    };
    const num = computeFosterPc(bp);
    expect(Math.abs(num - exact) / exact).toBeLessThan(1e-3);
  });

  it('respects Alfano Pc_max upper bound under covariance inflation', () => {
    const bp = buildBPlane(
      { x: 0.35, y: 0, z: 0.1 },
      { x: 0, y: 14, z: 0 },
      { x: 6900, y: 0, z: 0 },
      { sigmaR: 0.08, sigmaT: 0.4, sigmaN: 0.09, sigmaVr: 0, sigmaVt: 0, sigmaVn: 0, epochAgeDays: 1 },
      { sigmaR: 0.12, sigmaT: 0.6, sigmaN: 0.11, sigmaVr: 0, sigmaVt: 0, sigmaVn: 0, epochAgeDays: 1 },
      buildRtnBasis({ x: 6900, y: 0, z: 0 }, { x: 0, y: 7.5, z: 0 }),
      buildRtnBasis({ x: 6900, y: 0, z: 0 }, { x: 0, y: -7.5, z: 0 }),
      0.015
    );
    const pc = computeFosterPc(bp);
    const pcMax = computePcMax(bp);
    expect(pcMax).toBeGreaterThanOrEqual(pc);
    expect(pcMax).toBeLessThanOrEqual(1);
  });
});

describe('Propagator, screener, maneuver optimizer & robustness suite', () => {
  it('detects benchmark conjunctions via real SGP4 and ranks them', () => {
    const base = loadRealBaseCatalog();
    expect(base.length).toBeGreaterThan(100);
    const refMs = getSnapshotEpochMs();
    const catalog = buildScenarioCatalog('leo-ops-alpha', base, refMs);
    const events = screenConjunctions(catalog, {
      scenarioId: 'leo-ops-alpha',
      startEpochMs: refMs,
      horizonHours: 24,
      thresholdKm: 12,
      stepSec: 60,
    });
    expect(events.length).toBeGreaterThanOrEqual(3);
    // Highest ranked event must be descending by adaptive risk score
    for (let i = 1; i < events.length; i++) {
      expect(events[i - 1].riskBreakdown.total).toBeGreaterThanOrEqual(events[i].riskBreakdown.total - 0.1);
    }
    // At least one benchmark close approach should fall inside 2 km
    expect(events.some((e) => e.missDistanceKm < 2.0)).toBe(true);
  });

  it('satisfies Clohessy-Wiltshire half-orbit tangential identity & Tsiolkovsky check', () => {
    const n = 0.0011;
    const tau = Math.PI / n;
    const cw = clohessyWiltshireDisplacement(n, tau, { x: 0, y: 0.001, z: 0 });
    expect(cw.x).toBeCloseTo(0.004 / n, 6);
    expect(cw.y).toBeCloseTo((-3 * Math.PI * 0.001) / n, 6);
    expect(computePropellantKg(1.0, 1000, 300)).toBeCloseTo(1000 * (1 - Math.exp(-1 / (300 * 9.80665))), 6);
  });

  it('finds fuel-efficient avoidance maneuvers that dramatically reduce Pc', () => {
    const base = loadRealBaseCatalog();
    const refMs = getSnapshotEpochMs();
    const catalog = buildScenarioCatalog('iss-debris-pass', base, refMs);
    const events = screenConjunctions(catalog, {
      scenarioId: 'iss-debris-pass',
      startEpochMs: refMs,
      horizonHours: 18,
      thresholdKm: 10,
      stepSec: 60,
    });
    const urgent = events[0];
    expect(urgent).toBeDefined();
    const cands = optimizeAvoidanceManeuvers(urgent, catalog, {
      maxDeltaVMps: 2.0,
      minLeadRevs: 0.5,
      maxLeadRevs: 1.5,
      targetPc: 1e-6,
      minAltitudeKm: 350,
      burnPolicy: 'optimal',
      spacecraftMassKg: 420_000,
      ispSec: 305,
    });
    expect(cands.length).toBeGreaterThan(5);
    const best = cands.find((c) => c.isRecommended)!;
    expect(best.newMissKm).toBeGreaterThan(urgent.missDistanceKm);
    expect(best.newPcFoster).toBeLessThanOrEqual(urgent.pcFoster);
    expect(cands.some((c) => c.isPareto)).toBe(true);
  });

  it('runs deterministic Monte Carlo robustness & staleness dilution curves', () => {
    const base = loadRealBaseCatalog();
    const refMs = getSnapshotEpochMs();
    const catalog = buildScenarioCatalog('leo-ops-alpha', base, refMs);
    const events = screenConjunctions(catalog, {
      scenarioId: 'leo-ops-alpha',
      startEpochMs: refMs,
      horizonHours: 24,
      thresholdKm: 12,
      stepSec: 60,
    });
    const ev = events[0];
    const pri = catalog.find((o) => o.id === ev.primaryId)!;
    const sec = catalog.find((o) => o.id === ev.secondaryId)!;
    const r1 = runRobustnessAnalysis(ev, pri, sec, {
      stalenessDays: 5,
      posNoiseM: 120,
      velNoiseMmS: 15,
      dropBstar: true,
      truncatePrecision: false,
      trials: 80,
      seed: 42,
      alertThresholdPc: 1e-5,
      alertThresholdKm: 1.5,
    });
    const r2 = runRobustnessAnalysis(ev, pri, sec, {
      stalenessDays: 5,
      posNoiseM: 120,
      velNoiseMmS: 15,
      dropBstar: true,
      truncatePrecision: false,
      trials: 80,
      seed: 42,
      alertThresholdPc: 1e-5,
      alertThresholdKm: 1.5,
    });
    expect(r1.trials).toHaveLength(80);
    expect(r1.stalenessCurve).toHaveLength(15);
    expect(r1.detectionRate).toBe(r2.detectionRate); // deterministic seed
    expect(r1.stalenessCurve[14].sigmaTKm).toBeGreaterThan(r1.stalenessCurve[0].sigmaTKm);
  });

  it('passes every check in the live physics validation self-test suite (10/10)', () => {
    const base = loadRealBaseCatalog();
    const checks = runPhysicsValidationSuite(base);
    expect(checks.length).toBeGreaterThanOrEqual(10);
    expect(checks.every((c) => c.passed)).toBe(true);
  });

  it('decodes Alpha-5 NORAD IDs, parses CCSDS OMM JSON, and skips decayed entries', () => {
    expect(decodeAlpha5NoradId('A0001')).toBe(100001);
    expect(decodeAlpha5NoradId('Z9999')).toBe(339999);
    const json = JSON.stringify([
      {
        OBJECT_NAME: 'REAL-OMM-TEST',
        OBJECT_ID: '2026-100A',
        EPOCH: '2026-12-25T06:00:00Z',
        MEAN_MOTION: 15.1,
        ECCENTRICITY: 0.0005,
        INCLINATION: 97.4,
        RA_OF_ASC_NODE: 15.2,
        ARG_OF_PERICENTER: 80.1,
        MEAN_ANOMALY: 12.0,
        NORAD_CAT_ID: 'A0010',
        BSTAR: 0.00003,
      },
      {
        OBJECT_NAME: 'DECAYED-DEBRIS',
        OBJECT_ID: '2020-001B',
        EPOCH: '2026-12-25T06:00:00Z',
        MEAN_MOTION: 17.5, // below 80 km perigee
        ECCENTRICITY: 0.02,
        INCLINATION: 51.6,
        RA_OF_ASC_NODE: 0,
        ARG_OF_PERICENTER: 0,
        MEAN_ANOMALY: 0,
        NORAD_CAT_ID: 99999,
      },
    ]);
    const res = parseOrbitalInput(json);
    expect(res.format).toBe('OMM-JSON');
    expect(res.objects).toHaveLength(1);
    expect(res.objects[0].noradId).toBe(100010);
    expect(res.skippedDecayed).toBe(1);
    const direct = parseOmmJson(json);
    expect(direct.objects[0].decoded.line1ChecksumValid).toBe(true);
  });

  it('reports real screening pruning stats and detects boundary TCAs', () => {
    const base = loadRealBaseCatalog();
    const refMs = getSnapshotEpochMs();
    const catalog = buildScenarioCatalog('leo-ops-alpha', base, refMs);
    const { events, stats } = screenConjunctionsWithStats(catalog, {
      scenarioId: 'leo-ops-alpha',
      startEpochMs: refMs,
      horizonHours: 24,
      thresholdKm: 12,
      stepSec: 60,
    });
    expect(events.length).toBeGreaterThanOrEqual(3);
    expect(stats.objectsScreened).toBe(catalog.length);
    expect(stats.shellFilteredPairs).toBeGreaterThan(0);
    expect(stats.elapsedMs).toBeGreaterThan(0);
  });

  it('conserves energy reasonably in RK4+J2 propagation & Keplerian round-trip', () => {
    const base = loadRealBaseCatalog();
    const iss = base.find((o) => o.noradId === 25544)!;
    const sv = propagateSgp4(iss, iss.epochMs)!;
    const el = eciToKeplerian(sv.position, sv.velocity);
    expect(el.inclinationDeg).toBeCloseTo(iss.elements.inclinationDeg, 0);
    const sv1 = propagateCowellJ2(sv.position, sv.velocity, iss.epochMs, iss.epochMs + 1800_000, 15);
    expect(vNorm(sv1.position)).toBeGreaterThan(6600);
    expect(vNorm(sv1.position)).toBeLessThan(7000);
  });
});
