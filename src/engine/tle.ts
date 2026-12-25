import type { DecodedTle, KeplerianElements, ObjectClass, OrbitalObject, OrbitRegime } from '../types/orbital';
import { EARTH_MU_KM3_S2, EARTH_RADIUS_KM, MS_PER_DAY } from './constants';

const ALPHA5_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // Excludes I and O per Space-Track Alpha-5 spec

/**
 * Decode a 5-character NORAD catalog ID including Alpha-5 extension (100,000–339,999).
 */
export function decodeAlpha5NoradId(raw: string): number {
  const s = raw.trim().toUpperCase();
  if (/^\d+$/.test(s)) return Number(s);
  if (s.length === 5 && /^\d{4}$/.test(s.slice(1))) {
    const idx = ALPHA5_LETTERS.indexOf(s[0]);
    if (idx >= 0) return (10 + idx) * 10000 + Number(s.slice(1));
  }
  const parsed = Number.parseInt(s, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Compute modulo-10 TLE line checksum per NORAD specification.
 * Digits add their numeric value, '-' adds 1, all other chars add 0.
 */
export function computeTleChecksum(line: string): number {
  const body = line.slice(0, 68);
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch >= '0' && ch <= '9') {
      sum += ch.charCodeAt(0) - 48;
    } else if (ch === '-') {
      sum += 1;
    }
  }
  return sum % 10;
}

/**
 * Parse TLE implied-decimal exponential field (e.g. " 12345-4" or "-10234-3").
 */
export function parseTleExp(raw: string): number {
  const s = raw.trim();
  if (!s) return 0;
  const match = s.match(/^([+-]?)(\d+)([+-]\d)$/);
  if (!match) {
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  }
  const sign = match[1] === '-' ? -1 : 1;
  const mantissa = Number('0.' + match[2]);
  const exp = Number(match[3]);
  return sign * mantissa * Math.pow(10, exp);
}

/**
 * Format a floating-point number into an 8-character TLE implied-decimal field (e.g. B*).
 */
export function formatTleExp(value: number): string {
  if (!Number.isFinite(value) || value === 0) return ' 00000-0';
  const sign = value < 0 ? '-' : ' ';
  let abs = Math.abs(value);
  let exp = 0;
  while (abs >= 1) {
    abs /= 10;
    exp++;
  }
  while (abs < 0.1 && exp > -9) {
    abs *= 10;
    exp--;
  }
  const mant = Math.min(99999, Math.round(abs * 100000));
  const expSign = exp < 0 ? '-' : '+';
  const expDigit = Math.min(9, Math.abs(exp));
  if (mant === 0) return ' 00000-0';
  return `${sign}${String(mant).padStart(5, '0')}${expSign}${expDigit}`;
}

export function tleEpochToMs(year2: number, dayOfYear: number): number {
  const year = year2 < 57 ? 2000 + year2 : 1900 + year2;
  const jan1 = Date.UTC(year, 0, 1, 0, 0, 0, 0);
  return jan1 + (dayOfYear - 1) * MS_PER_DAY;
}

export function msToTleEpochString(timeMs: number): string {
  const d = new Date(timeMs);
  const year = d.getUTCFullYear();
  const yy = String(year % 100).padStart(2, '0');
  const jan1 = Date.UTC(year, 0, 1, 0, 0, 0, 0);
  const doy = (timeMs - jan1) / MS_PER_DAY + 1;
  return `${yy}${doy.toFixed(8).padStart(12, '0')}`;
}

export function decodeTleLines(line1Raw: string, line2Raw: string): DecodedTle {
  const line1 = line1Raw.trimEnd();
  const line2 = line2Raw.trimEnd();
  if (line1.length < 69 || line2.length < 69 || !line1.startsWith('1 ') || !line2.startsWith('2 ')) {
    throw new Error('Invalid TLE format: each line must be 69 characters starting with "1 " and "2 ".');
  }

  const line1ExpectedChecksum = computeTleChecksum(line1);
  const line2ExpectedChecksum = computeTleChecksum(line2);
  const line1Actual = Number(line1[68]);
  const line2Actual = Number(line2[68]);

  const year2 = Number(line1.slice(18, 20));
  const doy = Number(line1.slice(20, 32));
  const epochMs = tleEpochToMs(year2, doy);

  const eccStr = line2.slice(26, 33).trim();
  const eccentricity = Number('0.' + eccStr);

  return {
    line1ChecksumValid: line1Actual === line1ExpectedChecksum,
    line2ChecksumValid: line2Actual === line2ExpectedChecksum,
    line1ExpectedChecksum,
    line2ExpectedChecksum,
    noradId: decodeAlpha5NoradId(line1.slice(2, 7)),
    classification: line1[7] || 'U',
    intlDesignator: line1.slice(9, 17).trim(),
    epochIso: new Date(epochMs).toISOString(),
    epochMs,
    meanMotionDot: Number(line1.slice(33, 43).trim()) || 0,
    meanMotionDotDot: parseTleExp(line1.slice(44, 52)),
    bstar: parseTleExp(line1.slice(53, 61)),
    elementSetNum: Number(line1.slice(64, 68).trim()) || 0,
    inclinationDeg: Number(line2.slice(8, 16).trim()),
    raanDeg: Number(line2.slice(17, 25).trim()),
    eccentricity,
    argPerigeeDeg: Number(line2.slice(34, 42).trim()),
    meanAnomalyDeg: Number(line2.slice(43, 51).trim()),
    meanMotionRevPerDay: Number(line2.slice(52, 63).trim()),
    revNumber: Number(line2.slice(63, 68).trim()) || 0,
  };
}

export function deriveElementsFromDecoded(decoded: DecodedTle): KeplerianElements {
  const nRadPerSec = (decoded.meanMotionRevPerDay * 2 * Math.PI) / 86400;
  const smaKm = Math.cbrt(EARTH_MU_KM3_S2 / (nRadPerSec * nRadPerSec));
  const perigeeKm = smaKm * (1 - decoded.eccentricity) - EARTH_RADIUS_KM;
  const apogeeKm = smaKm * (1 + decoded.eccentricity) - EARTH_RADIUS_KM;
  const periodMin = 1440 / decoded.meanMotionRevPerDay;

  return {
    semiMajorAxisKm: smaKm,
    eccentricity: decoded.eccentricity,
    inclinationDeg: decoded.inclinationDeg,
    raanDeg: decoded.raanDeg,
    argPerigeeDeg: decoded.argPerigeeDeg,
    meanAnomalyDeg: decoded.meanAnomalyDeg,
    trueAnomalyDeg: decoded.meanAnomalyDeg, // approximate at TLE epoch; refined when propagating
    perigeeKm,
    apogeeKm,
    periodMin,
    meanMotionRevPerDay: decoded.meanMotionRevPerDay,
  };
}

export function classifyRegime(el: KeplerianElements): OrbitRegime {
  const meanAlt = (el.perigeeKm + el.apogeeKm) / 2;
  if (el.eccentricity > 0.25) return 'HEO';
  if (meanAlt > 34_000 && meanAlt < 37_500) return 'GEO';
  if (meanAlt >= 2000) return 'MEO';
  if (el.inclinationDeg >= 96 && el.inclinationDeg <= 101 && meanAlt >= 450 && meanAlt <= 950) return 'SSO';
  return 'LEO';
}

export interface BuildTleInput {
  noradId: number;
  name?: string;
  intlDesignator?: string;
  epochMs: number;
  inclinationDeg: number;
  raanDeg: number;
  eccentricity: number;
  argPerigeeDeg: number;
  meanAnomalyDeg: number;
  meanMotionRevPerDay: number;
  bstar?: number;
  meanMotionDot?: number;
  revNumber?: number;
}

function wrapDeg(deg: number): number {
  let d = deg % 360;
  if (d < 0) d += 360;
  return d;
}

/**
 * Construct syntactically valid, checksum-verified TLE lines from Keplerian elements.
 * Used both for physics-driven conjunction benchmark generation and robustness perturbation tests.
 */
export function buildTleLines(input: BuildTleInput): { line1: string; line2: string } {
  const id = String(Math.min(99999, Math.max(1, Math.round(input.noradId)))).padStart(5, '0');
  const intl = (input.intlDesignator ?? '26001A  ').padEnd(8, ' ').slice(0, 8);
  const epoch = msToTleEpochString(input.epochMs);
  const ndot = input.meanMotionDot ?? 0;
  const ndotAbs = Math.min(0.99999999, Math.abs(ndot));
  const ndotSign = ndot < 0 ? '-' : ' ';
  const ndotStr = `${ndotSign}.${ndotAbs.toFixed(8).slice(2)}`;
  const nddotStr = ' 00000-0';
  const bstarStr = formatTleExp(input.bstar ?? 0);
  const elSet = ' 999';

  const body1 = `1 ${id}U ${intl} ${epoch} ${ndotStr} ${nddotStr} ${bstarStr} 0${elSet}`;
  const line1Body = body1.padEnd(68, ' ').slice(0, 68);
  const line1 = `${line1Body}${computeTleChecksum(line1Body)}`;

  const inc = wrapDeg(input.inclinationDeg).toFixed(4).padStart(8, ' ');
  const raan = wrapDeg(input.raanDeg).toFixed(4).padStart(8, ' ');
  const eccInt = Math.min(9999999, Math.max(0, Math.round(input.eccentricity * 1e7)));
  const ecc = String(eccInt).padStart(7, '0');
  const argp = wrapDeg(input.argPerigeeDeg).toFixed(4).padStart(8, ' ');
  const ma = wrapDeg(input.meanAnomalyDeg).toFixed(4).padStart(8, ' ');
  const mm = input.meanMotionRevPerDay.toFixed(8).padStart(11, ' ');
  const rev = String(Math.min(99999, Math.max(0, Math.round(input.revNumber ?? 100)))).padStart(5, ' ');

  const line2Body = `2 ${id} ${inc} ${raan} ${ecc} ${argp} ${ma} ${mm}${rev}`.padEnd(68, ' ').slice(0, 68);
  const line2 = `${line2Body}${computeTleChecksum(line2Body)}`;

  return { line1, line2 };
}

export interface CreateObjectInput {
  id?: string;
  noradId?: number;
  name: string;
  objectClass: ObjectClass;
  sourceGroup: string;
  line1: string;
  line2: string;
  hardBodyRadiusKm?: number;
  criticality?: number;
  isSynthetic?: boolean;
  massKg?: number;
  ispSec?: number;
  notes?: string;
}

export function createOrbitalObject(input: CreateObjectInput): OrbitalObject {
  const decoded = decodeTleLines(input.line1, input.line2);
  const elements = deriveElementsFromDecoded(decoded);
  const regime = classifyRegime(elements);
  const noradId = input.noradId ?? decoded.noradId;

  return {
    id: input.id ?? String(noradId),
    noradId,
    name: input.name.trim(),
    objectClass: input.objectClass,
    sourceGroup: input.sourceGroup,
    line1: input.line1.trimEnd(),
    line2: input.line2.trimEnd(),
    hardBodyRadiusKm:
      input.hardBodyRadiusKm ??
      (input.objectClass === 'station' ? 0.05 : input.objectClass === 'rocket-body' ? 0.008 : input.objectClass === 'debris' ? 0.003 : 0.006),
    criticality:
      input.criticality ??
      (input.objectClass === 'station' ? 1.0 : input.objectClass === 'active' ? 0.75 : 0.2),
    isSynthetic: input.isSynthetic,
    massKg: input.massKg ?? (input.objectClass === 'station' ? 420_000 : input.objectClass === 'active' ? 1140 : 250),
    ispSec: input.ispSec ?? 310,
    notes: input.notes,
    regime,
    epochMs: decoded.epochMs,
    decoded,
    elements,
  };
}

/**
 * Parse raw 2-line or 3-line TLE text (e.g. CelesTrak response or user paste).
 */
export function parseMultiTleText(
  text: string,
  sourceGroup = 'custom',
  defaultClass: ObjectClass = 'active'
): { objects: OrbitalObject[]; errors: string[] } {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);
  const objects: OrbitalObject[] = [];
  const errors: string[] = [];

  for (let i = 0; i < lines.length; ) {
    const l = lines[i];
    if (l.startsWith('1 ') && i + 1 < lines.length && lines[i + 1].startsWith('2 ')) {
      try {
        const decoded = decodeTleLines(l, lines[i + 1]);
        objects.push(
          createOrbitalObject({
            name: `NORAD ${decoded.noradId}`,
            objectClass: defaultClass,
            sourceGroup,
            line1: l,
            line2: lines[i + 1],
          })
        );
      } catch (e) {
        errors.push(`Line ${i + 1}: ${(e as Error).message}`);
      }
      i += 2;
    } else if (
      i + 2 < lines.length &&
      lines[i + 1].startsWith('1 ') &&
      lines[i + 2].startsWith('2 ')
    ) {
      const name = l.trim();
      const upper = name.toUpperCase();
      const inferredClass: ObjectClass =
        upper.includes(' DEB') || sourceGroup.includes('debris')
          ? 'debris'
          : upper.includes('R/B') || upper.includes('ROCKET')
            ? 'rocket-body'
            : upper.includes('ISS (') || upper.includes('TIANGONG') || upper.includes('CSS (')
              ? 'station'
              : defaultClass;
      try {
        objects.push(
          createOrbitalObject({
            name,
            objectClass: inferredClass,
            sourceGroup,
            line1: lines[i + 1],
            line2: lines[i + 2],
          })
        );
      } catch (e) {
        errors.push(`${name}: ${(e as Error).message}`);
      }
      i += 3;
    } else {
      errors.push(`Skipped unrecognized line ${i + 1}: "${l.slice(0, 40)}"`);
      i += 1;
    }
  }

  return { objects, errors };
}

export interface CcsdsOmmRecord {
  OBJECT_NAME?: string;
  OBJECT_ID?: string;
  EPOCH?: string;
  MEAN_MOTION?: number | string;
  ECCENTRICITY?: number | string;
  INCLINATION?: number | string;
  RA_OF_ASC_NODE?: number | string;
  ARG_OF_PERICENTER?: number | string;
  MEAN_ANOMALY?: number | string;
  NORAD_CAT_ID?: number | string;
  BSTAR?: number | string;
  MEAN_MOTION_DOT?: number | string;
  REV_AT_EPOCH?: number | string;
}

/**
 * Parse modern CelesTrak / Space-Track CCSDS OMM / GP JSON records into checksum-verified
 * OrbitalObject entries with strict physical sanity filtering.
 */
export function parseOmmJson(
  jsonText: string,
  sourceGroup = 'celestrak-omm',
  defaultClass: ObjectClass = 'active'
): { objects: OrbitalObject[]; errors: string[]; skippedDecayed: number } {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch (e) {
    return { objects: [], errors: [`Invalid JSON: ${(e as Error).message}`], skippedDecayed: 0 };
  }
  const list = Array.isArray(raw) ? raw : [raw];
  const objects: OrbitalObject[] = [];
  const errors: string[] = [];
  let skippedDecayed = 0;

  for (let i = 0; i < list.length; i++) {
    const rec = list[i] as CcsdsOmmRecord;
    if (!rec || typeof rec !== 'object') {
      errors.push(`Record ${i + 1}: expected object.`);
      continue;
    }
    const mm = Number(rec.MEAN_MOTION);
    const ecc = Number(rec.ECCENTRICITY);
    const inc = Number(rec.INCLINATION);
    const raan = Number(rec.RA_OF_ASC_NODE);
    const argp = Number(rec.ARG_OF_PERICENTER);
    const ma = Number(rec.MEAN_ANOMALY);
    const epochMs = rec.EPOCH ? Date.parse(rec.EPOCH.endsWith('Z') ? rec.EPOCH : `${rec.EPOCH}Z`) : NaN;
    const noradId = decodeAlpha5NoradId(String(rec.NORAD_CAT_ID ?? 0));

    if (!Number.isFinite(mm) || mm <= 0 || !Number.isFinite(ecc) || ecc < 0 || ecc >= 0.99 || !Number.isFinite(epochMs)) {
      errors.push(`Record ${i + 1} (${rec.OBJECT_NAME ?? noradId}): invalid orbital parameters.`);
      continue;
    }
    const nRadS = (mm * 2 * Math.PI) / 86400;
    const smaKm = Math.cbrt(EARTH_MU_KM3_S2 / (nRadS * nRadS));
    const perigeeKm = smaKm * (1 - ecc) - EARTH_RADIUS_KM;
    if (perigeeKm < 80) {
      skippedDecayed++;
      continue;
    }

    const name = String(rec.OBJECT_NAME ?? `NORAD ${noradId}`).trim();
    const upper = name.toUpperCase();
    const inferredClass: ObjectClass =
      upper.includes(' DEB') || sourceGroup.includes('debris')
        ? 'debris'
        : upper.includes('R/B') || upper.includes('ROCKET')
          ? 'rocket-body'
          : upper.includes('ISS (') || upper.includes('TIANGONG') || upper.includes('CSS (')
            ? 'station'
            : defaultClass;

    // Format international designator (e.g. "1998-067A" -> "98067A  ")
    let intl = '26001A  ';
    if (rec.OBJECT_ID && /^\d{4}-\d{3}/.test(rec.OBJECT_ID)) {
      intl = (rec.OBJECT_ID.slice(2, 4) + rec.OBJECT_ID.slice(5)).replace(/[^A-Z0-9]/gi, '').padEnd(8, ' ').slice(0, 8);
    }

    try {
      const { line1, line2 } = buildTleLines({
        noradId: noradId || 90000 + i,
        name,
        intlDesignator: intl,
        epochMs,
        inclinationDeg: Number.isFinite(inc) ? inc : 0,
        raanDeg: Number.isFinite(raan) ? raan : 0,
        eccentricity: ecc,
        argPerigeeDeg: Number.isFinite(argp) ? argp : 0,
        meanAnomalyDeg: Number.isFinite(ma) ? ma : 0,
        meanMotionRevPerDay: mm,
        bstar: Number.isFinite(Number(rec.BSTAR)) ? Number(rec.BSTAR) : 0,
        meanMotionDot: Number.isFinite(Number(rec.MEAN_MOTION_DOT)) ? Number(rec.MEAN_MOTION_DOT) : 0,
        revNumber: Number.isFinite(Number(rec.REV_AT_EPOCH)) ? Number(rec.REV_AT_EPOCH) : 1,
      });
      objects.push(
        createOrbitalObject({
          id: String(noradId || 90000 + i),
          noradId: noradId || 90000 + i,
          name,
          objectClass: inferredClass,
          sourceGroup,
          line1,
          line2,
        })
      );
    } catch (e) {
      errors.push(`${name}: ${(e as Error).message}`);
    }
  }

  return { objects, errors, skippedDecayed };
}

/**
 * Auto-detect and parse either CCSDS OMM/GP JSON or classic 2LE/3LE text.
 */
export function parseOrbitalInput(
  text: string,
  sourceGroup = 'custom',
  defaultClass: ObjectClass = 'active'
): { objects: OrbitalObject[]; errors: string[]; format: 'OMM-JSON' | 'TLE'; skippedDecayed: number } {
  const trimmed = text.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const res = parseOmmJson(trimmed, sourceGroup, defaultClass);
    return { ...res, format: 'OMM-JSON' };
  }
  const res = parseMultiTleText(trimmed, sourceGroup, defaultClass);
  return { ...res, format: 'TLE', skippedDecayed: 0 };
}
