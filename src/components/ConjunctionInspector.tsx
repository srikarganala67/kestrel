import { AlertTriangle, ArrowRight, Download, PanelRightClose, PlayCircle, ShieldCheck } from 'lucide-react';
import type { ConjunctionEvent, ManeuverCandidate } from '../types/orbital';
import { reprojectBPlaneMiss } from '../engine/frameMath';
import { computePcMax, formatPc } from '../engine/probability';
import { BPlanePlot } from './BPlanePlot';
import { ClassTag, RiskBadge } from './ui/Badge';
import { InfoTip } from './ui/InfoTip';
import { downloadTextFile, formatSignedKm, formatUtcFull } from './ui/format';

interface ConjunctionInspectorProps {
  conjunction: ConjunctionEvent | null;
  committedManeuver: ManeuverCandidate | null;
  onOpenManeuverStudio: () => void;
  onJumpToTca: (tcaMs: number) => void;
  onReplayPass?: (tcaMs: number) => void;
  onCollapse?: () => void;
}

export function ConjunctionInspector({
  conjunction,
  committedManeuver,
  onOpenManeuverStudio,
  onJumpToTca,
  onReplayPass,
  onCollapse,
}: ConjunctionInspectorProps) {
  if (!conjunction) return null;

  const c = conjunction;
  const rb = c.riskBreakdown;
  const dilutionAlert = c.staleWarning && c.pcMax > c.pcFoster * 5;
  const shownPc = committedManeuver ? committedManeuver.newPcFoster : c.pcFoster;
  const shownPcMax = committedManeuver
    ? computePcMax(reprojectBPlaneMiss(c.bPlane, committedManeuver.newMissXiKm, committedManeuver.newMissZetaKm))
    : c.pcMax;
  const shownMiss = committedManeuver ? committedManeuver.newMissKm : c.missDistanceKm;
  const shownScore = committedManeuver ? Math.max(2, rb.total * 0.12) : rb.total;
  const formatOdds = (pc: number): string => {
    if (pc >= 0.01) return `~1 in ${Math.max(1, Math.round(1 / pc))}`;
    if (pc >= 1e-6) return `~1 in ${Math.round(1 / pc).toLocaleString()}`;
    if (pc >= 1e-9) return `~1 in ${(1 / pc / 1e6).toFixed(0)}M`;
    return 'negligible odds';
  };
  const plainSummary = committedManeuver
    ? `Cleared: burn raises separation to ${committedManeuver.newMissKm.toFixed(2)} km (${formatOdds(committedManeuver.newPcFoster)}) using ${(committedManeuver.propellantKg * 1000).toFixed(0)} g propellant.`
    : c.riskTier === 'EMERGENCY' || c.riskTier === 'ACTION'
    ? `Close approach of ${Math.round(c.missDistanceKm * 1000)} m at ${c.relativeSpeedKmS.toFixed(1)} km/s (${formatOdds(c.pcFoster)} collision chance). Plan a small burn to clear.`
    : `Monitored pass at ${c.missDistanceKm.toFixed(2)} km (${formatOdds(c.pcFoster)}). No burn required unless uncertainty grows.`;

  const handleExportCdm = () => {
    const cdm = {
      CCSDS_CDM_VERS: '1.0',
      CREATION_DATE: new Date().toISOString(),
      MESSAGE_ID: c.id,
      TCA: c.tcaIso,
      MISS_DISTANCE_KM: Number(c.missDistanceKm.toFixed(4)),
      RELATIVE_SPEED_KM_S: Number(c.relativeSpeedKmS.toFixed(4)),
      APPROACH_ANGLE_DEG: Number(c.approachAngleDeg.toFixed(2)),
      COLLISION_PROBABILITY_FOSTER: c.pcFoster,
      COLLISION_PROBABILITY_MAX_ALFANO: c.pcMax,
      MAHALANOBIS_2D_SIGMA: Number(c.bPlane.mahalanobis2D.toFixed(3)),
      RISK_TIER: c.riskTier,
      ADAPTIVE_RISK_SCORE: rb.total,
      RELATIVE_POSITION_RTN_KM: c.rtnDeltaKm,
      COMBINED_1SIGMA_RTN_KM: c.combinedCovRTN,
      MITIGATION: committedManeuver ?? null,
    };
    downloadTextFile(`CDM_${c.primaryId}_${c.secondaryId}.json`, JSON.stringify(cdm, null, 2));
  };

  // Authentic CCSDS 508.0-B-1 Conjunction Data Message (Key-Value Notation)
  const handleExportKvn = () => {
    const kvn = [
      'CCSDS_CDM_VERS = 1.0',
      `CREATION_DATE = ${new Date().toISOString()}`,
      'ORIGINATOR = KESTREL-SSA',
      `MESSAGE_ID = ${c.id}`,
      `TCA = ${c.tcaIso}`,
      `MISS_DISTANCE = ${(c.missDistanceKm * 1000).toFixed(2)} [m]`,
      `RELATIVE_SPEED = ${(c.relativeSpeedKmS * 1000).toFixed(2)} [m/s]`,
      `COLLISION_PROBABILITY = ${c.pcFoster.toExponential(6)}`,
      'COLLISION_PROBABILITY_METHOD = FOSTER-1992',
      `COLLISION_PROBABILITY_MAX = ${c.pcMax.toExponential(6)}`,
      `RELATIVE_POSITION_R = ${(c.rtnDeltaKm.x * 1000).toFixed(2)} [m]`,
      `RELATIVE_POSITION_T = ${(c.rtnDeltaKm.y * 1000).toFixed(2)} [m]`,
      `RELATIVE_POSITION_N = ${(c.rtnDeltaKm.z * 1000).toFixed(2)} [m]`,
      `COMBINED_1SIGMA_R = ${(c.combinedCovRTN.x * 1000).toFixed(2)} [m]`,
      `COMBINED_1SIGMA_T = ${(c.combinedCovRTN.y * 1000).toFixed(2)} [m]`,
      `COMBINED_1SIGMA_N = ${(c.combinedCovRTN.z * 1000).toFixed(2)} [m]`,
      'META_START',
      'OBJECT = OBJECT1',
      `OBJECT_DESIGNATOR = ${c.primaryId}`,
      `OBJECT_NAME = ${c.primaryName}`,
      // SGP4/SDP4 ephemerides are expressed natively in True Equator Mean Equinox (TEME)
      'REF_FRAME = TEME',
      'META_STOP',
      'DATA_START',
      `X = ${c.primaryPosEci.x.toFixed(6)} [km]`,
      `Y = ${c.primaryPosEci.y.toFixed(6)} [km]`,
      `Z = ${c.primaryPosEci.z.toFixed(6)} [km]`,
      `X_DOT = ${c.primaryVelEci.x.toFixed(6)} [km/s]`,
      `Y_DOT = ${c.primaryVelEci.y.toFixed(6)} [km/s]`,
      `Z_DOT = ${c.primaryVelEci.z.toFixed(6)} [km/s]`,
      'DATA_STOP',
      'META_START',
      'OBJECT = OBJECT2',
      `OBJECT_DESIGNATOR = ${c.secondaryId}`,
      `OBJECT_NAME = ${c.secondaryName}`,
      'REF_FRAME = TEME',
      'META_STOP',
      'DATA_START',
      `X = ${c.secondaryPosEci.x.toFixed(6)} [km]`,
      `Y = ${c.secondaryPosEci.y.toFixed(6)} [km]`,
      `Z = ${c.secondaryPosEci.z.toFixed(6)} [km]`,
      `X_DOT = ${c.secondaryVelEci.x.toFixed(6)} [km/s]`,
      `Y_DOT = ${c.secondaryVelEci.y.toFixed(6)} [km/s]`,
      `Z_DOT = ${c.secondaryVelEci.z.toFixed(6)} [km/s]`,
      'DATA_STOP',
    ].join('\n');
    downloadTextFile(`CDM_${c.primaryId}_${c.secondaryId}.kvn`, kvn);
  };

  const factors = [
    { label: 'Collision probability', score: rb.pcScore, weight: rb.weights.pc },
    { label: 'Miss geometry', score: rb.missScore, weight: rb.weights.miss },
    { label: 'Time urgency', score: rb.urgencyScore, weight: rb.weights.urgency },
    { label: 'Closing speed', score: rb.energyScore, weight: rb.weights.energy },
    { label: 'Uncertainty & age', score: rb.uncertaintyScore, weight: rb.weights.uncertainty },
    { label: 'Asset priority', score: rb.assetScore, weight: rb.weights.asset },
  ];

  return (
    <aside
      aria-label="Conjunction details"
      className="flex h-full min-h-0 w-full flex-col rounded-[14px] floating-panel overflow-hidden"
    >
      {/* Header */}
      <div className="border-b border-[rgba(238,240,244,0.08)] p-4 pb-3">
        <div className="flex items-center justify-between gap-2">
          <RiskBadge tier={c.riskTier} mitigated={Boolean(committedManeuver)} />
          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[#7d828e] transition-colors hover:bg-[#1e212a] hover:text-[#eef0f4]"
              aria-label="Hide event details"
            >
              <PanelRightClose className="h-4 w-4" strokeWidth={1.5} />
            </button>
          )}
        </div>
        <h2 className="mt-2 truncate text-[16px] font-medium tracking-[-0.01em] text-[#eef0f4]">
          {c.primaryName}
        </h2>
        <div className="mt-0.5 flex items-center gap-2 text-[12.5px] text-[#a0a5b1]">
          <span className="truncate">vs {c.secondaryName}</span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <ClassTag objectClass={c.primaryClass} />
          <ClassTag objectClass={c.secondaryClass} />
          <button
            type="button"
            onClick={() => onJumpToTca(c.tcaMs)}
            className="ml-auto cursor-pointer font-mono text-[11px] text-[#a0a5b1] underline decoration-[rgba(238,240,244,0.22)] underline-offset-2 transition-colors hover:text-[#eef0f4]"
            title="Jump clock to TCA"
          >
            {formatUtcFull(c.tcaMs).slice(13)}
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <p className="text-[12px] leading-relaxed text-[#b2b7c2]">{plainSummary}</p>

        {c.stackMembers && c.stackMembers.length > 0 && (
          <div className="rounded-[10px] border border-[rgba(238,240,244,0.08)] bg-[#131418] px-3 py-2 text-[11.5px] leading-snug text-[#a0a5b1]">
            <span className="font-medium text-[#d2d6df]">
              Docked station stack ({c.stackMembers.length} additional module{c.stackMembers.length === 1 ? '' : 's'}):
            </span>{' '}
            {c.stackMembers.join(', ')}
          </div>
        )}

        {committedManeuver && (
          <div className="rounded-[10px] border border-[#42c5b1]/30 bg-[#42c5b1]/8 px-3 py-2.5 text-[12px] leading-snug">
            <div className="flex items-center justify-between font-medium text-[#72d8c8]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                Burn committed
              </span>
              <span className="font-mono text-[11px] tabular-nums">
                Δv {committedManeuver.dvMagMps.toFixed(3)} m/s
              </span>
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-x-2 gap-y-0.5 font-mono text-[11px] text-[#d2d6df] tabular-nums">
              <span className="text-[#a0a5b1]">Miss</span>
              <span className="text-right">
                {c.missDistanceKm.toFixed(2)} → <span className="text-[#72d8c8]">{committedManeuver.newMissKm.toFixed(2)} km</span>
              </span>
              <span className="text-[#a0a5b1]">Pc</span>
              <span className="text-right">
                {formatPc(c.pcFoster)} → <span className="text-[#72d8c8]">{formatPc(committedManeuver.newPcFoster)}</span>
              </span>
              <span className="text-[#a0a5b1]">Propellant</span>
              <span className="text-right">{committedManeuver.propellantKg.toFixed(3)} kg</span>
              <span className="text-[#a0a5b1]">Secondary</span>
              <span className="text-right text-[#7bd3a7]">
                {committedManeuver.secondarySafe ? 'Clear' : `${committedManeuver.secondaryConflicts.length} hit`}
              </span>
            </div>
          </div>
        )}

        {dilutionAlert && (
          <div className="flex items-start gap-2 rounded-[10px] border border-[#dfa13d]/30 bg-[#dfa13d]/8 px-3 py-2.5 text-[12px] leading-snug text-[#f2cf8d]">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#dfa13d]" strokeWidth={1.6} aria-hidden="true" />
            <span>
              Stale TLE ({c.maxEpochAgeDays.toFixed(1)}d) triggered probability dilution. Worst-case{' '}
              <span className="font-mono">Pc_max {formatPc(c.pcMax)}</span> weighted higher.
            </span>
          </div>
        )}

        {/* Quiet 2x2 numeric figures (no noisy sparklines or icon clutter) */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="field-label inline-flex items-center">
              Collision probability
              <InfoTip
                label="Collision probability (Pc)"
                body="Computed via Foster (1992) 2D polar quadrature on the encounter B-plane. Pc_max is Alfano's worst-case bound under scaled uncertainty."
              />
            </div>
            <div
              className="mt-1 font-mono text-[20px] font-medium tracking-[-0.02em] tabular-nums"
              style={{ color: committedManeuver ? '#72d8c8' : c.riskTier === 'EMERGENCY' ? '#f08689' : '#eef0f4' }}
            >
              {formatPc(shownPc)}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-[#7d828e] tabular-nums">
              Max {formatPc(shownPcMax)}
            </div>
          </div>
          <div>
            <div className="field-label inline-flex items-center">
              Miss distance
              <InfoTip
                label="Miss distance & HBR"
                body="Minimum 3D separation at Time of Closest Approach (TCA). HBR is the combined hard-body radius of both objects."
              />
            </div>
            <div className="mt-1 font-mono text-[20px] font-medium tracking-[-0.02em] text-[#eef0f4] tabular-nums">
              {shownMiss.toFixed(3)} <span className="text-[12px] font-normal text-[#7d828e]">km</span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-[#7d828e] tabular-nums">
              HBR {(c.bPlane.hbrKm * 1000).toFixed(0)} m
            </div>
          </div>
          <div>
            <div className="field-label">Relative speed</div>
            <div className="mt-1 font-mono text-[16px] font-medium text-[#eef0f4] tabular-nums">
              {c.relativeSpeedKmS.toFixed(2)} <span className="text-[12px] font-normal text-[#7d828e]">km/s</span>
            </div>
          </div>
          <div>
            <div className="field-label inline-flex items-center">
              Adaptive risk score
              <InfoTip
                label="Adaptive risk score"
                body="0–100 composite ranking combining Pc, miss geometry, time urgency, energy, uncertainty age, and asset priority. Reweights automatically when stale TLEs dilute nominal Pc."
              />
            </div>
            <div
              className="mt-1 font-mono text-[16px] font-medium tabular-nums"
              style={{ color: committedManeuver ? '#72d8c8' : '#eef0f4' }}
            >
              {shownScore.toFixed(1)} <span className="text-[12px] font-normal text-[#7d828e]">/ 100</span>
            </div>
          </div>
        </div>

        {/* Encounter B-plane */}
        <BPlanePlot
          bPlane={c.bPlane}
          postBurnMiss={
            committedManeuver
              ? { xiKm: committedManeuver.newMissXiKm, zetaKm: committedManeuver.newMissZetaKm }
              : null
          }
          height={186}
          headerTip={
            <InfoTip
              label="Encounter B-plane (ξ, ζ)"
              body="2D plane perpendicular to relative velocity at TCA. Shows the primary hard-body circle at origin and the secondary 1σ/2σ/3σ combined covariance ellipses."
            />
          }
        />

        {/* RTN State */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[12.5px] font-medium text-[#eef0f4]">Relative state (RTN)</span>
            <span className="font-mono text-[11px] text-[#7d828e]">Primary frame</span>
          </div>
          <table className="w-full font-mono text-[11.5px] tabular-nums">
            <thead>
              <tr className="border-b border-[rgba(238,240,244,0.08)] text-[#7d828e]">
                <th className="py-1.5 text-left font-normal">Axis</th>
                <th className="py-1.5 text-right font-normal">ΔPos (km)</th>
                <th className="py-1.5 text-right font-normal">σ_comb (km)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(238,240,244,0.05)] text-[#d2d6df]">
              <tr>
                <td className="py-1.5 font-sans text-[#a0a5b1]">Radial</td>
                <td className="py-1.5 text-right">{formatSignedKm(c.rtnDeltaKm.x)}</td>
                <td className="py-1.5 text-right">±{c.combinedCovRTN.x.toFixed(3)}</td>
              </tr>
              <tr>
                <td className="py-1.5 font-sans text-[#a0a5b1]">In-track</td>
                <td className="py-1.5 text-right">{formatSignedKm(c.rtnDeltaKm.y)}</td>
                <td className="py-1.5 text-right">±{c.combinedCovRTN.y.toFixed(3)}</td>
              </tr>
              <tr>
                <td className="py-1.5 font-sans text-[#a0a5b1]">Cross-track</td>
                <td className="py-1.5 text-right">{formatSignedKm(c.rtnDeltaKm.z)}</td>
                <td className="py-1.5 text-right">±{c.combinedCovRTN.z.toFixed(3)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Adaptive risk bars */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[12.5px] font-medium text-[#eef0f4]">Risk factors</span>
            <span className="text-[11px] text-[#7d828e]">
              {dilutionAlert ? 'Stale-adapted' : 'Nominal weights'}
            </span>
          </div>
          <div className="space-y-2">
            {factors.map((f) => (
              <div key={f.label}>
                <div className="mb-1 flex items-center justify-between text-[11.5px]">
                  <span className="text-[#a0a5b1]">{f.label}</span>
                  <span className="font-mono text-[#d2d6df] tabular-nums">
                    {f.score} <span className="text-[#7d828e]">· {Math.round(f.weight * 100)}%</span>
                  </span>
                </div>
                <div className="h-[3px] w-full overflow-hidden rounded-full bg-[rgba(238,240,244,0.08)]">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${f.score}%`,
                      backgroundColor: f.score >= 78 ? '#e55358' : 'rgba(238,240,244,0.52)',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Actions */}
      <div className="flex flex-col gap-2 border-t border-[rgba(238,240,244,0.08)] p-4 pt-3">
        <button
          type="button"
          onClick={onOpenManeuverStudio}
          className="btn-primary-light inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[8px] px-4 text-[13px] font-medium"
        >
          {committedManeuver ? 'Adjust avoidance burn' : 'Plan avoidance burn'}
          <ArrowRight className="cta-arrow h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
        </button>
        <div className="flex items-center gap-1.5">
          {onReplayPass && (
            <button
              type="button"
              onClick={() => onReplayPass(c.tcaMs)}
              className="btn-secondary-quiet inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[8px] px-2 text-[11.5px]"
              title="Jump to TCA − 55 s, focus camera, and play at 10×"
            >
              <PlayCircle className="h-3.5 w-3.5 text-[#a0a5b1]" strokeWidth={1.5} aria-hidden="true" />
              Replay
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCdm}
            className="btn-secondary-quiet inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1 rounded-[8px] px-2 text-[11.5px]"
            title="Export CDM JSON"
          >
            <Download className="h-3.5 w-3.5 text-[#a0a5b1]" strokeWidth={1.5} aria-hidden="true" />
            CDM
          </button>
          <button
            type="button"
            onClick={handleExportKvn}
            className="btn-secondary-quiet inline-flex h-8 cursor-pointer items-center justify-center rounded-[8px] px-2.5 font-mono text-[11px] text-[#d2d6df]"
            title="Export CCSDS 508.0-B-1 CDM in KVN format"
          >
            KVN
          </button>
        </div>
      </div>
    </aside>
  );
}
