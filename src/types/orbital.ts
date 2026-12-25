export type ObjectClass = 'station' | 'active' | 'rocket-body' | 'debris';
export type OrbitRegime = 'LEO' | 'SSO' | 'MEO' | 'GEO' | 'HEO';
export type RiskTier = 'EMERGENCY' | 'ACTION' | 'WATCH' | 'NOMINAL';
export type WorkspaceTab = 'overview' | 'maneuver' | 'robustness' | 'catalog';
export type ViewMode = '3d' | '2d';
export type ReferenceFrame = 'ECI' | 'ECEF';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface StateVector {
  position: Vec3; // km (ECI TEME)
  velocity: Vec3; // km/s (ECI TEME)
  timeMs: number;
}

export interface GeodeticPoint {
  latDeg: number;
  lonDeg: number;
  altKm: number;
}

export interface KeplerianElements {
  semiMajorAxisKm: number;
  eccentricity: number;
  inclinationDeg: number;
  raanDeg: number;
  argPerigeeDeg: number;
  meanAnomalyDeg: number;
  trueAnomalyDeg: number;
  perigeeKm: number;
  apogeeKm: number;
  periodMin: number;
  meanMotionRevPerDay: number;
}

export interface DecodedTle {
  line1ChecksumValid: boolean;
  line2ChecksumValid: boolean;
  line1ExpectedChecksum: number;
  line2ExpectedChecksum: number;
  noradId: number;
  classification: string;
  intlDesignator: string;
  epochIso: string;
  epochMs: number;
  meanMotionDot: number;
  meanMotionDotDot: number;
  bstar: number;
  elementSetNum: number;
  inclinationDeg: number;
  raanDeg: number;
  eccentricity: number;
  argPerigeeDeg: number;
  meanAnomalyDeg: number;
  meanMotionRevPerDay: number;
  revNumber: number;
}

export interface OrbitalObject {
  id: string;
  noradId: number;
  name: string;
  objectClass: ObjectClass;
  sourceGroup: string;
  line1: string;
  line2: string;
  hardBodyRadiusKm: number;
  criticality: number; // 0..1 mission importance
  isSynthetic?: boolean;
  massKg?: number;
  ispSec?: number;
  notes?: string;
  regime: OrbitRegime;
  epochMs: number;
  decoded: DecodedTle;
  elements: KeplerianElements;
}

export interface CovarianceRTN {
  sigmaR: number; // km (1-sigma Radial)
  sigmaT: number; // km (1-sigma In-track / Transverse)
  sigmaN: number; // km (1-sigma Cross-track / Normal)
  sigmaVr: number; // km/s
  sigmaVt: number; // km/s
  sigmaVn: number; // km/s
  epochAgeDays: number;
}

export interface BPlaneGeometry {
  // Combined 2D B-plane covariance eigenvalues (km^2) & orientation (rad)
  sigmaMajorKm: number;
  sigmaMinorKm: number;
  ellipseAngleRad: number;
  // Nominal relative miss vector projected onto B-plane (km)
  missXiKm: number;
  missZetaKm: number;
  // 2D Mahalanobis distance in B-plane
  mahalanobis2D: number;
  // Covariance determinant & ratio for uncertainty realism
  area1SigmaKm2: number;
  // Hard body combined radius (km)
  hbrKm: number;
  // Unit basis vectors in ECI
  bHat: Vec3; // encounter axis (relative velocity unit vec)
  xiHat: Vec3;
  zetaHat: Vec3;
  // Full 2x2 covariance entries in (xi, zeta) km^2
  cXX: number;
  cXZ: number;
  cZZ: number;
}

export interface RiskBreakdown {
  total: number; // 0..100 adaptive risk score
  pcScore: number; // 0..100
  missScore: number; // 0..100
  urgencyScore: number; // 0..100
  energyScore: number; // 0..100
  uncertaintyScore: number; // 0..100
  assetScore: number; // 0..100
  weights: {
    pc: number;
    miss: number;
    urgency: number;
    energy: number;
    uncertainty: number;
    asset: number;
  };
}

export interface ConjunctionEvent {
  id: string;
  scenarioId: string;
  primaryId: string;
  secondaryId: string;
  primaryName: string;
  secondaryName: string;
  primaryClass: ObjectClass;
  secondaryClass: ObjectClass;
  tcaMs: number;
  tcaIso: string;
  timeToTcaHours: number;
  missDistanceKm: number;
  relativeSpeedKmS: number;
  // Primary minus secondary or secondary minus primary in primary RTN frame
  rtnDeltaKm: Vec3; // R, T, N (km)
  primaryPosEci: Vec3;
  secondaryPosEci: Vec3;
  primaryVelEci: Vec3;
  secondaryVelEci: Vec3;
  primaryCov: CovarianceRTN;
  secondaryCov: CovarianceRTN;
  combinedCovRTN: Vec3; // sigma R, T, N combined (km)
  bPlane: BPlaneGeometry;
  pcFoster: number; // 2D B-plane numerical quadrature
  pcAlfano: number; // analytical upper-bound / ellipse approximation cross-check
  pcMax: number; // worst-case scaled covariance Pc
  riskTier: RiskTier;
  riskBreakdown: RiskBreakdown;
  maxEpochAgeDays: number;
  staleWarning: boolean;
  // Time-series samples around TCA for separation chart
  separationSamples: { offsetSec: number; distKm: number }[];
  // Approach angle in degrees (0 = co-moving, 180 = head-on)
  approachAngleDeg: number;
  screeningNote?: string;
  stackMembers?: string[];
}

export type BurnPolicy = 'optimal' | 'tangential' | 'normal';

export interface ManeuverConstraints {
  maxDeltaVMps: number; // m/s
  minLeadRevs: number;
  maxLeadRevs: number;
  targetPc: number;
  minAltitudeKm: number;
  burnPolicy: BurnPolicy;
  spacecraftMassKg: number;
  ispSec: number;
}

export interface ManeuverCandidate {
  id: string;
  conjunctionId: string;
  burnTimeMs: number;
  burnTimeIso: string;
  leadTimeMin: number;
  leadRevs: number;
  dvRTN: Vec3; // m/s in RTN at burn epoch
  dvEciKmS: Vec3; // km/s in ECI
  dvMagMps: number;
  propellantKg: number;
  newMissKm: number;
  newRtnDeltaKm: Vec3;
  newMissXiKm: number;
  newMissZetaKm: number;
  newPcFoster: number;
  pcReductionFactor: number;
  deltaSemiMajorKm: number;
  newPerigeeKm: number;
  newApogeeKm: number;
  // Secondary conjunction screening across all OTHER catalog objects
  secondaryConflicts: {
    objectId: string;
    objectName: string;
    minDistKm: number;
    tcaMs: number;
    pcApprox?: number;
  }[];
  returnToOrbitDvMps?: number;
  secondarySafe: boolean;
  feasible: boolean;
  isPareto: boolean;
  isRecommended: boolean;
  compositeScore: number; // 0..100
  postBurnSamples: { offsetSec: number; distKm: number }[];
  // Precomputed post-burn ECI state at burn epoch for 3D/2D ghost orbit rendering
  burnPosEci: Vec3;
  postBurnVelEci: Vec3;
}

export interface PerturbationConfig {
  stalenessDays: number;
  posNoiseM: number;
  velNoiseMmS: number;
  dropBstar: boolean;
  truncatePrecision: boolean;
  trials: number;
  seed: number;
  alertThresholdPc: number;
  alertThresholdKm: number;
}

export interface MonteCarloTrial {
  trial: number;
  missKm: number;
  tcaShiftSec: number;
  pcFoster: number;
  missXiKm: number;
  missZetaKm: number;
  detectedAlert: boolean;
  classification: 'TP' | 'FP' | 'FN' | 'TN';
}

export interface StalenessPoint {
  days: number;
  sigmaTKm: number;
  pcFoster: number;
  pcMax: number;
  dilutionRegime: boolean;
}

export interface RobustnessResult {
  nominalAlert: boolean;
  nominalMissKm: number;
  nominalPc: number;
  trials: MonteCarloTrial[];
  detectionRate: number; // recall (0..1)
  falseAlarmRate: number; // (0..1)
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  missErrorMedianKm: number;
  missP10Km: number;
  missP50Km: number;
  missP90Km: number;
  pcP10: number;
  pcP50: number;
  pcP90: number;
  tcaJitterStdSec: number;
  stalenessCurve: StalenessPoint[];
}

export interface GroundStation {
  id: string;
  name: string;
  agency: string;
  sensorType: 'Radar' | 'Optical' | 'Telemetry';
  latDeg: number;
  lonDeg: number;
  footprintDeg: number; // simplified horizon ring deg for LEO visualization
}

export interface ScenarioDefinition {
  id: string;
  name: string;
  shortCode: string;
  description: string;
  badge: string;
  mode: 'benchmark' | 'live';
  epochIso?: string;
  horizonHours: number;
  screenThresholdKm: number;
  defaultFocusId?: string;
}

export interface ScreeningStats {
  objectsScreened: number;
  skippedPropagations: number;
  totalPairs: number;
  shellFilteredPairs: number;
  refinedPairs: number;
  elapsedMs: number;
}

export interface ValidationCheck {
  id: string;
  name: string;
  category: 'Propagator' | 'Parser' | 'Probability' | 'Maneuver' | 'Screening';
  passed: boolean;
  measured: string;
  expected: string;
  detail: string;
}
