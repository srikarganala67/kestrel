import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Download, RotateCcw, ShieldCheck } from 'lucide-react';
import type {
  BurnPolicy,
  ConjunctionEvent,
  ManeuverCandidate,
  ManeuverConstraints,
  OrbitalObject,
} from '../types/orbital';
import { optimizeAvoidanceManeuvers } from '../engine/maneuver';
import { formatPc } from '../engine/probability';
import { BPlanePlot } from './BPlanePlot';
import { SeparationChart } from './SeparationChart';
import { RiskBadge } from './ui/Badge';
import { downloadTextFile, formatUtcFull, formatUtcShort } from './ui/format';

interface ManeuverStudioProps {
  conjunctions: ConjunctionEvent[];
  selectedConjunction: ConjunctionEvent | null;
  onSelectConjunction: (id: string) => void;
  catalog: OrbitalObject[];
  committedManeuver: ManeuverCandidate | null;
  onCommitManeuver: (conjunctionId: string, candidate: ManeuverCandidate | null) => void;
  onViewOnGlobe: () => void;
}

export function ManeuverStudio({
  conjunctions,
  selectedConjunction,
  onSelectConjunction,
  catalog,
  committedManeuver,
  onCommitManeuver,
  onViewOnGlobe,
}: ManeuverStudioProps) {
  const primaryObj = selectedConjunction
    ? catalog.find((o) => o.id === selectedConjunction.primaryId)
    : undefined;

  const [constraints, setConstraints] = useState<ManeuverConstraints>({
    maxDeltaVMps: 2.0,
    minLeadRevs: 0.5,
    maxLeadRevs: 2.0,
    targetPc: 1e-6,
    minAltitudeKm: 320,
    burnPolicy: 'optimal',
    spacecraftMassKg: primaryObj?.massKg ?? 1140,
    ispSec: primaryObj?.ispSec ?? 310,
  });

  const [previewId, setPreviewId] = useState<string | null>(null);
  const [hoveredCandidate, setHoveredCandidate] = useState<ManeuverCandidate | null>(null);
  const [showAllRows, setShowAllRows] = useState(false);

  useEffect(() => {
    if (!primaryObj) return;
    setConstraints((prev) => ({
      ...prev,
      spacecraftMassKg: primaryObj.massKg ?? (primaryObj.objectClass === 'station' ? 420_000 : 1140),
      ispSec: primaryObj.ispSec ?? 310,
    }));
    setPreviewId(null);
  }, [primaryObj?.id, primaryObj?.massKg, primaryObj?.ispSec, primaryObj?.objectClass]);

  const candidates = useMemo(() => {
    if (!selectedConjunction) return [];
    return optimizeAvoidanceManeuvers(selectedConjunction, catalog, constraints);
  }, [selectedConjunction, catalog, constraints]);

  const activeCandidate = useMemo(() => {
    if (previewId) {
      const hit = candidates.find((c) => c.id === previewId);
      if (hit) return hit;
    }
    return candidates.find((c) => c.isRecommended) ?? candidates[0] ?? null;
  }, [candidates, previewId]);

  const paretoSvg = useMemo(() => {
    const W = 600, H = 260, pL = 58, pR = 20, pT = 18, pB = 38;
    const pw = W - pL - pR;
    const ph = H - pT - pB;
    const maxDv = Math.max(0.5, Math.ceil(constraints.maxDeltaVMps * 2) / 2);
    const dvStep = maxDv <= 1 ? 0.25 : maxDv <= 2.5 ? 0.5 : 1.0;
    const xTicks: number[] = [];
    for (let v = 0; v <= maxDv + 0.001; v += dvStep) xTicks.push(Number(v.toFixed(2)));
    const minLog = -10;
    const maxLog = -2;
    const xOf = (dv: number) => pL + (dv / maxDv) * pw;
    const yOf = (pc: number) => {
      const lp = Math.max(minLog, Math.min(maxLog, Math.log10(Math.max(1e-12, pc))));
      return pT + ph - ((lp - minLog) / (maxLog - minLog)) * ph;
    };
    const frontier = candidates.filter((c) => c.isPareto).sort((a, b) => a.dvMagMps - b.dvMagMps);
    const frontierPath = frontier
      .map((c, i) => `${i === 0 ? 'M' : 'L'} ${xOf(c.dvMagMps).toFixed(1)} ${yOf(c.newPcFoster).toFixed(1)}`)
      .join(' ');
    return { W, H, pL, pR, pT, pB, pw, ph, maxDv, xTicks, xOf, yOf, frontierPath };
  }, [candidates, constraints.maxDeltaVMps]);

  const handleExportPlan = () => {
    if (!selectedConjunction || !activeCandidate) return;
    downloadTextFile(
      `BURN_PLAN_${selectedConjunction.primaryId}_${selectedConjunction.secondaryId}.json`,
      JSON.stringify({ conjunctionId: selectedConjunction.id, constraints, recommendedBurn: activeCandidate }, null, 2)
    );
  };

  if (!selectedConjunction) {
    return (
      <div className="flex h-full items-center justify-center bg-[#090a0d] p-8 text-[14px] text-[#a0a5b1]">
        Select a conjunction event in Orbit first.
      </div>
    );
  }

  const feasibleCount = candidates.filter((c) => c.feasible).length;
  const isCommitted = committedManeuver?.id === activeCandidate?.id;

  return (
    <div className="grid h-full min-h-0 grid-cols-1 overflow-y-auto bg-[#090a0d] lg:grid-cols-[288px_1fr] lg:overflow-hidden">
      {/* Quiet left controls rail */}
      <aside className="border-b border-[rgba(238,240,244,0.08)] bg-[#0d0e11] p-5 lg:overflow-y-auto lg:border-r lg:border-b-0">
        <div className="mb-5">
          <label htmlFor="ms-event" className="field-label mb-1.5 block">
            Target conjunction
          </label>
          <select
            id="ms-event"
            value={selectedConjunction.id}
            onChange={(e) => {
              onSelectConjunction(e.target.value);
              setPreviewId(null);
            }}
            className="h-9 w-full cursor-pointer rounded-[8px] border border-[rgba(238,240,244,0.1)] bg-[#131418] px-2.5 text-[12.5px] font-medium text-[#eef0f4]"
          >
            {conjunctions.map((ev) => (
              <option key={ev.id} value={ev.id} className="bg-[#131418]">
                {ev.primaryName} vs {ev.secondaryName}
              </option>
            ))}
          </select>
          <div className="mt-2.5 flex items-center justify-between">
            <RiskBadge tier={selectedConjunction.riskTier} mitigated={isCommitted} />
            <span className="font-mono text-[11.5px] text-[#a0a5b1] tabular-nums">
              Pc {formatPc(selectedConjunction.pcFoster)}
            </span>
          </div>
        </div>

        <div className="space-y-4 border-t border-[rgba(238,240,244,0.08)] pt-5">
          <div className="flex items-center justify-between">
            <div className="text-[13px] font-medium text-[#eef0f4]">Constraints</div>
            <button
              type="button"
              onClick={() => {
                setConstraints({
                  maxDeltaVMps: 2.0,
                  minLeadRevs: 0.5,
                  maxLeadRevs: 2.0,
                  targetPc: 1e-6,
                  minAltitudeKm: 320,
                  burnPolicy: 'optimal',
                  spacecraftMassKg: primaryObj?.massKg ?? (primaryObj?.objectClass === 'station' ? 420_000 : 1140),
                  ispSec: primaryObj?.ispSec ?? 310,
                });
                setPreviewId(null);
              }}
              className="cursor-pointer text-[11.5px] text-[#7d828e] underline decoration-[rgba(238,240,244,0.18)] underline-offset-2 transition-colors hover:text-[#eef0f4]"
            >
              Reset
            </button>
          </div>

          <div>
            <div className="field-label mb-1.5">Burn policy</div>
            <div className="grid grid-cols-3 gap-1 rounded-[8px] bg-[#131418] p-1">
              {(['optimal', 'tangential', 'normal'] as BurnPolicy[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    setConstraints((prev) => ({ ...prev, burnPolicy: p }));
                    setPreviewId(null);
                  }}
                  className={`cursor-pointer rounded-[6px] py-1.5 text-[11.5px] font-medium transition-colors ${
                    constraints.burnPolicy === p ? 'bg-[#23262e] text-[#eef0f4]' : 'text-[#7d828e] hover:text-[#eef0f4]'
                  }`}
                >
                  {p === 'optimal' ? '3-axis' : p === 'tangential' ? 'In-track' : 'Normal'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex justify-between text-[12px]">
              <span className="text-[#a0a5b1]">Max Δv budget</span>
              <span className="font-mono text-[#eef0f4] tabular-nums">{constraints.maxDeltaVMps.toFixed(1)} m/s</span>
            </div>
            <input
              type="range"
              min={0.3}
              max={6.0}
              step={0.1}
              value={constraints.maxDeltaVMps}
              onChange={(e) => {
                setConstraints((p) => ({ ...p, maxDeltaVMps: Number(e.target.value) }));
                setPreviewId(null);
              }}
              className="kestrel-range w-full"
            />
          </div>

          <div>
            <div className="mb-1.5 flex justify-between text-[12px]">
              <span className="text-[#a0a5b1]">Lead window</span>
              <span className="font-mono text-[#eef0f4] tabular-nums">
                {constraints.minLeadRevs.toFixed(1)}–{constraints.maxLeadRevs.toFixed(1)} rev
              </span>
            </div>
            <input
              type="range"
              min={0.8}
              max={3.5}
              step={0.1}
              value={constraints.maxLeadRevs}
              onChange={(e) => {
                setConstraints((p) => ({ ...p, maxLeadRevs: Number(e.target.value) }));
                setPreviewId(null);
              }}
              className="kestrel-range w-full"
            />
          </div>

          <div>
            <label htmlFor="target-pc" className="field-label mb-1.5 block">
              Target Pc ceiling
            </label>
            <select
              id="target-pc"
              value={constraints.targetPc}
              onChange={(e) => {
                setConstraints((p) => ({ ...p, targetPc: Number(e.target.value) }));
                setPreviewId(null);
              }}
              className="h-9 w-full cursor-pointer rounded-[8px] border border-[rgba(238,240,244,0.1)] bg-[#131418] px-2.5 font-mono text-[12px] text-[#eef0f4]"
            >
              <option value={1e-5}>1.0e-5 (Yellow)</option>
              <option value={1e-6}>1.0e-6 (Standard)</option>
              <option value={1e-7}>1.0e-7 (Crewed)</option>
            </select>
          </div>

          <div>
            <div className="mb-1.5 flex justify-between text-[12px]">
              <span className="text-[#a0a5b1]">Min perigee</span>
              <span className="font-mono text-[#eef0f4] tabular-nums">{constraints.minAltitudeKm} km</span>
            </div>
            <input
              type="range"
              min={200}
              max={750}
              step={10}
              value={constraints.minAltitudeKm}
              onChange={(e) => {
                setConstraints((p) => ({ ...p, minAltitudeKm: Number(e.target.value) }));
                setPreviewId(null);
              }}
              className="kestrel-range w-full"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label htmlFor="sat-mass" className="field-label mb-1 block">
                Mass (kg)
              </label>
              <input
                id="sat-mass"
                type="number"
                min={10}
                max={600000}
                step={50}
                value={constraints.spacecraftMassKg}
                onChange={(e) =>
                  setConstraints((p) => ({ ...p, spacecraftMassKg: Math.max(10, Number(e.target.value) || 500) }))
                }
                className="h-8 w-full rounded-[8px] border border-[rgba(238,240,244,0.1)] bg-[#131418] px-2.5 font-mono text-[12px] text-[#eef0f4] tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="sat-isp" className="field-label mb-1 block">
                Isp (s)
              </label>
              <input
                id="sat-isp"
                type="number"
                min={40}
                max={4000}
                step={10}
                value={constraints.ispSec}
                onChange={(e) =>
                  setConstraints((p) => ({ ...p, ispSec: Math.max(40, Number(e.target.value) || 300) }))
                }
                className="h-8 w-full rounded-[8px] border border-[rgba(238,240,244,0.1)] bg-[#131418] px-2.5 font-mono text-[12px] text-[#eef0f4] tabular-nums"
              />
            </div>
          </div>

          <p className="border-t border-[rgba(238,240,244,0.08)] pt-4 text-[12px] leading-relaxed text-[#7d828e]">
            Impulses are seeded via Clohessy-Wiltshire equations along the B-plane minor covariance axis, verified with RK4 + J2 integration, and screened against the remaining catalog.
          </p>
        </div>
      </aside>

      {/* Main Content */}
      <section className="animate-enter min-h-0 min-w-0 space-y-5 p-6 lg:overflow-y-auto">
        {/* Page title row + actions */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[26px] font-medium tracking-[-0.02em] text-[#eef0f4]">
              Maneuver optimizer
            </h1>
            <p className="mt-1 text-[13px] text-[#a0a5b1]">
              {activeCandidate
                ? `Cheapest safe burn: ${activeCandidate.dvMagMps.toFixed(3)} m/s (${(activeCandidate.propellantKg * 1000).toFixed(0)} g propellant) cuts risk ${activeCandidate.pcReductionFactor >= 1000 ? '>1,000×' : `${activeCandidate.pcReductionFactor.toFixed(0)}×`} with ${activeCandidate.secondarySafe ? 'zero new conflicts' : `${activeCandidate.secondaryConflicts.length} secondary conflict(s)`}.`
                : `${selectedConjunction.primaryName} vs ${selectedConjunction.secondaryName} · ${feasibleCount} of ${candidates.length} feasible solutions`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportPlan}
              disabled={!activeCandidate}
              className="btn-secondary-quiet inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] px-3.5 text-[12.5px]"
            >
              <Download className="h-3.5 w-3.5 text-[#a0a5b1]" strokeWidth={1.5} aria-hidden="true" />
              Export plan
            </button>
            <button
              type="button"
              disabled={!activeCandidate}
              onClick={() => {
                if (!activeCandidate) return;
                onCommitManeuver(selectedConjunction.id, isCommitted ? null : activeCandidate);
                if (!isCommitted) onViewOnGlobe();
              }}
              className="btn-primary-light inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] px-4 text-[13px] font-medium disabled:opacity-40"
            >
              {isCommitted && <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />}
              {isCommitted ? 'Revert burn' : 'Apply burn to orbit'}
            </button>
          </div>
        </div>

        {/* Clean numeric stats strip (numbers only, no filler icons/sparklines) */}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <div className="surface-card rounded-[12px] p-4">
            <div className="field-label">Recommended Δv</div>
            <div className="mt-2 font-mono text-[26px] font-medium leading-none tracking-[-0.02em] text-[#eef0f4] tabular-nums">
              {activeCandidate ? activeCandidate.dvMagMps.toFixed(3) : '—'}
              <span className="ml-1 text-[13px] font-normal text-[#7d828e]">m/s</span>
            </div>
            <div className="mt-2 font-mono text-[11.5px] text-[#7d828e] tabular-nums">
              {activeCandidate ? `${activeCandidate.propellantKg.toFixed(3)} kg propellant` : '—'}
            </div>
          </div>

          <div className="surface-card rounded-[12px] p-4">
            <div className="field-label">Post-burn miss</div>
            <div className="mt-2 font-mono text-[26px] font-medium leading-none tracking-[-0.02em] text-[#eef0f4] tabular-nums">
              {activeCandidate ? activeCandidate.newMissKm.toFixed(2) : '—'}
              <span className="ml-1 text-[13px] font-normal text-[#7d828e]">km</span>
            </div>
            <div className="mt-2 font-mono text-[11.5px] text-[#7d828e] tabular-nums">
              from {selectedConjunction.missDistanceKm.toFixed(2)} km nominal
            </div>
          </div>

          <div className="surface-card rounded-[12px] p-4">
            <div className="field-label">Post-burn Pc</div>
            <div className="mt-2 font-mono text-[26px] font-medium leading-none tracking-[-0.02em] text-[#4cc38a] tabular-nums">
              {activeCandidate ? formatPc(activeCandidate.newPcFoster) : '—'}
            </div>
            <div className="mt-2 font-mono text-[11.5px] text-[#7d828e] tabular-nums">
              {activeCandidate && activeCandidate.pcReductionFactor > 1
                ? `${activeCandidate.pcReductionFactor >= 1000 ? '>1,000' : activeCandidate.pcReductionFactor.toFixed(0)}× reduction`
                : 'No reduction'}
            </div>
          </div>

          <div className="surface-card rounded-[12px] p-4">
            <div className="field-label">Secondary screening</div>
            <div className="mt-2 flex items-center gap-2 text-[20px] font-medium leading-none tracking-[-0.01em]">
              {activeCandidate?.secondarySafe ? (
                <>
                  <ShieldCheck className="h-5 w-5 text-[#4cc38a]" strokeWidth={1.6} aria-hidden="true" />
                  <span className="text-[#eef0f4]">Clear</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="h-5 w-5 text-[#e55358]" strokeWidth={1.6} aria-hidden="true" />
                  <span className="text-[#f08689]">Conflict</span>
                </>
              )}
            </div>
            <div className="mt-2 font-mono text-[11.5px] text-[#7d828e] tabular-nums">
              {catalog.length - 2} objects screened
            </div>
          </div>
        </div>

        {/* Dominant Pareto chart + supporting geometry pair (unslop hierarchy: 1 big chart, 2 compact companions) */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.55fr_1fr]">
          <div className="surface-card rounded-[12px] p-5">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[14px] font-medium text-[#eef0f4]">
                Pareto trade frontier
              </h2>
              <span className="text-[12px] text-[#7d828e]">Δv vs post-burn Pc · Hover or click a point</span>
            </div>
            <div className="relative">
              <svg
                viewBox={`0 0 ${paretoSvg.W} ${paretoSvg.H}`}
                className="block h-auto w-full"
                role="img"
                aria-label="Pareto frontier between delta-v and collision probability"
                onMouseLeave={() => setHoveredCandidate(null)}
              >
                {[-2, -4, -6, -8, -10].map((exp) => {
                  const y = paretoSvg.yOf(Math.pow(10, exp));
                  return (
                    <g key={exp}>
                      <line x1={paretoSvg.pL} y1={y} x2={paretoSvg.W - paretoSvg.pR} y2={y} stroke="rgba(238,240,244,0.06)" strokeWidth={1} />
                      <text x={paretoSvg.pL - 8} y={y + 3.5} textAnchor="end" fill="#a0a5b1" fontSize="10.5" fontFamily="IBM Plex Mono, monospace">
                        {exp === -10 ? '≤1e-10' : `1e${exp}`}
                      </text>
                    </g>
                  );
                })}
                {paretoSvg.xTicks.map((dv) => (
                  <g key={dv}>
                    <line x1={paretoSvg.xOf(dv)} y1={paretoSvg.pT} x2={paretoSvg.xOf(dv)} y2={paretoSvg.pT + paretoSvg.ph} stroke="rgba(238,240,244,0.035)" strokeWidth={1} />
                    <text x={paretoSvg.xOf(dv)} y={paretoSvg.pT + paretoSvg.ph + 18} textAnchor="middle" fill="#a0a5b1" fontSize="10.5" fontFamily="IBM Plex Mono, monospace">
                      {Number(dv.toFixed(2)).toString()}
                    </text>
                  </g>
                ))}
                <text x={paretoSvg.pL + paretoSvg.pw / 2} y={paretoSvg.H - 4} textAnchor="middle" fill="#7d828e" fontSize="11" fontFamily="IBM Plex Sans, sans-serif">
                  Impulse magnitude Δv (m/s)
                </text>
                <line x1={paretoSvg.pL} y1={paretoSvg.yOf(constraints.targetPc)} x2={paretoSvg.W - paretoSvg.pR} y2={paretoSvg.yOf(constraints.targetPc)} stroke="#4cc38a" strokeWidth={1} strokeDasharray="4 4" opacity={0.7} />
                {paretoSvg.frontierPath && <path d={paretoSvg.frontierPath} fill="none" stroke="rgba(238,240,244,0.4)" strokeWidth={1.4} />}
                {hoveredCandidate && (
                  <g pointerEvents="none">
                    <line
                      x1={paretoSvg.xOf(hoveredCandidate.dvMagMps)}
                      y1={paretoSvg.pT}
                      x2={paretoSvg.xOf(hoveredCandidate.dvMagMps)}
                      y2={paretoSvg.pT + paretoSvg.ph}
                      stroke="rgba(238,240,244,0.22)"
                      strokeWidth={1}
                      strokeDasharray="3 3"
                    />
                    <line
                      x1={paretoSvg.pL}
                      y1={paretoSvg.yOf(hoveredCandidate.newPcFoster)}
                      x2={paretoSvg.W - paretoSvg.pR}
                      y2={paretoSvg.yOf(hoveredCandidate.newPcFoster)}
                      stroke="rgba(238,240,244,0.18)"
                      strokeWidth={1}
                      strokeDasharray="3 3"
                    />
                  </g>
                )}
                {candidates.map((c) => {
                  const sel = activeCandidate?.id === c.id;
                  const hov = hoveredCandidate?.id === c.id;
                  const fill = c.isRecommended ? '#42c5b1' : c.feasible ? '#eef0f4' : c.secondarySafe ? '#5a606c' : '#e55358';
                  return (
                    <circle
                      key={c.id}
                      cx={paretoSvg.xOf(c.dvMagMps)}
                      cy={paretoSvg.yOf(c.newPcFoster)}
                      r={hov ? 7 : sel ? 6 : c.isPareto ? 3.8 : 2.8}
                      fill={fill}
                      fillOpacity={hov || sel ? 1 : c.feasible ? 0.72 : 0.42}
                      stroke={hov ? '#eef0f4' : sel ? '#42c5b1' : 'none'}
                      strokeWidth={hov || sel ? 2 : 0}
                      className="cursor-pointer transition-[r]"
                      onMouseEnter={() => setHoveredCandidate(c)}
                      onFocus={() => setHoveredCandidate(c)}
                      onBlur={() => setHoveredCandidate(null)}
                      onClick={() => setPreviewId(c.id)}
                    />
                  );
                })}
              </svg>
              {hoveredCandidate && (
                <div
                  className="pointer-events-none absolute top-2 right-2 min-w-[186px] rounded-[8px] border border-[rgba(238,240,244,0.14)] bg-[#14161b]/95 px-3 py-2 font-mono text-[11px] tabular-nums shadow-xl backdrop-blur-md"
                >
                  <div className="mb-1 flex items-center justify-between font-sans text-[11.5px] font-medium text-[#eef0f4]">
                    <span>{hoveredCandidate.isRecommended ? 'Recommended' : hoveredCandidate.feasible ? 'Feasible' : 'Infeasible'}</span>
                    <span className={hoveredCandidate.secondarySafe ? 'text-[#7bd3a7]' : 'text-[#f08689]'}>
                      {hoveredCandidate.secondarySafe ? 'Clear' : `${hoveredCandidate.secondaryConflicts.length} hit`}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[#a0a5b1]">
                    <span>Δv</span><span className="text-right text-[#eef0f4]">{hoveredCandidate.dvMagMps.toFixed(3)} m/s</span>
                    <span>Prop</span><span className="text-right text-[#d2d6df]">{hoveredCandidate.propellantKg.toFixed(3)} kg</span>
                    <span>Lead</span><span className="text-right text-[#d2d6df]">{hoveredCandidate.leadRevs.toFixed(2)} rev</span>
                    <span>New miss</span><span className="text-right text-[#eef0f4]">{hoveredCandidate.newMissKm.toFixed(2)} km</span>
                    <span>New Pc</span><span className="text-right text-[#7bd3a7]">{formatPc(hoveredCandidate.newPcFoster)}</span>
                  </div>
                </div>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-4 text-[11.5px] text-[#a0a5b1]">
              <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#42c5b1]" aria-hidden="true" /> Recommended</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#eef0f4]/80" aria-hidden="true" /> Feasible</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#e55358]" aria-hidden="true" /> Secondary conflict</span>
              <span className="inline-flex items-center gap-1.5 text-[#7bd3a7]"><span className="h-0.5 w-3 border-t border-dashed border-[#4cc38a]" aria-hidden="true" /> Target Pc</span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-1">
            <BPlanePlot
              bPlane={selectedConjunction.bPlane}
              postBurnMiss={activeCandidate ? { xiKm: activeCandidate.newMissXiKm, zetaKm: activeCandidate.newMissZetaKm } : null}
              height={165}
              title="Before and after B-plane"
            />
            <SeparationChart
              nominalSamples={selectedConjunction.separationSamples}
              postBurnSamples={activeCandidate?.postBurnSamples}
              safetyThresholdKm={Math.max(1.0, selectedConjunction.bPlane.sigmaMajorKm * 2)}
              height={150}
            />
          </div>
        </div>

        {/* Candidate table */}
        {activeCandidate && activeCandidate.secondaryConflicts.length > 0 && (
          <div className="flex items-start gap-2.5 rounded-[10px] border border-[#e55358]/30 bg-[#e55358]/10 px-4 py-3 text-[12px] leading-snug text-[#f5b4b6]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#e55358]" strokeWidth={1.6} aria-hidden="true" />
            <div>
              <span className="font-medium text-[#ffd4d5]">
                Secondary conjunction warning ({activeCandidate.secondaryConflicts.length}):
              </span>{' '}
              {activeCandidate.secondaryConflicts
                .slice(0, 3)
                .map(
                  (sc) =>
                    `${sc.objectName} (${sc.minDistKm.toFixed(2)} km at ${formatUtcShort(sc.tcaMs)}${sc.pcApprox ? `, Pc~${formatPc(sc.pcApprox)}` : ''})`
                )
                .join(' · ')}
            </div>
          </div>
        )}

        <div className="surface-card overflow-hidden rounded-[12px]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(238,240,244,0.08)] px-5 py-3.5">
            <h2 className="text-[14px] font-medium text-[#eef0f4]">Candidate maneuvers</h2>
            <div className="flex flex-wrap items-center gap-3">
              {activeCandidate && (
                <span className="font-mono text-[11.5px] text-[#7d828e] tabular-nums">
                  Selected: {formatUtcFull(activeCandidate.burnTimeMs)} · Δa {activeCandidate.deltaSemiMajorKm >= 0 ? '+' : ''}
                  {activeCandidate.deltaSemiMajorKm.toFixed(3)} km
                  {typeof activeCandidate.returnToOrbitDvMps === 'number' &&
                    ` · Return Δv ${activeCandidate.returnToOrbitDvMps.toFixed(3)} m/s`}
                </span>
              )}
              {candidates.length > 12 && (
                <button
                  type="button"
                  onClick={() => setShowAllRows((v) => !v)}
                  className="btn-secondary-quiet cursor-pointer rounded-[6px] px-2.5 py-1 text-[11.5px]"
                >
                  {showAllRows ? 'Top 12' : `Show all (${candidates.length})`}
                </button>
              )}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left font-mono text-[12px] tabular-nums">
              <thead className="border-b border-[rgba(238,240,244,0.08)] bg-[#101114] font-sans text-[12px] text-[#7d828e]">
                <tr>
                  <th className="px-5 py-2.5 font-normal">Status</th>
                  <th className="px-3 py-2.5 font-normal">Burn UTC</th>
                  <th className="px-3 py-2.5 text-right font-normal">Lead</th>
                  <th className="px-3 py-2.5 text-right font-normal">Δv (R, T, N) m/s</th>
                  <th className="px-3 py-2.5 text-right font-normal">|Δv| m/s</th>
                  <th className="px-3 py-2.5 text-right font-normal">Prop (kg)</th>
                  <th className="px-3 py-2.5 text-right font-normal">New miss</th>
                  <th className="px-3 py-2.5 text-right font-normal">New Pc</th>
                  <th className="px-3 py-2.5 text-right font-normal">Δa (km)</th>
                  <th className="px-5 py-2.5 text-right font-normal">Screening</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(238,240,244,0.05)]">
                {(showAllRows ? candidates : candidates.slice(0, 12)).map((c) => {
                  const selected = activeCandidate?.id === c.id;
                  return (
                    <tr
                      key={c.id}
                      onClick={() => setPreviewId(c.id)}
                      className={`cursor-pointer transition-colors ${selected ? 'bg-[#1e212a]' : 'hover:bg-[#171920]'}`}
                    >
                      <td className="px-5 py-2.5 font-sans">
                        <span className="inline-flex items-center gap-1.5 text-[12px]">
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: c.isRecommended ? '#42c5b1' : c.feasible ? '#eef0f4' : '#7d828e' }}
                            aria-hidden="true"
                          />
                          <span className={c.isRecommended ? 'text-[#72d8c8]' : c.feasible ? 'text-[#d2d6df]' : 'text-[#7d828e]'}>
                            {c.isRecommended ? 'Recommended' : c.feasible ? 'Feasible' : 'Infeasible'}
                          </span>
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-[#d2d6df]">{formatUtcShort(c.burnTimeMs).replace(' UTC', 'Z')}</td>
                      <td className="px-3 py-2.5 text-right text-[#a0a5b1]">{c.leadRevs.toFixed(2)} rev</td>
                      <td className="px-3 py-2.5 text-right text-[#a0a5b1]">
                        {c.dvRTN.x.toFixed(2)}, {c.dvRTN.y.toFixed(2)}, {c.dvRTN.z.toFixed(2)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[#eef0f4]">{c.dvMagMps.toFixed(3)}</td>
                      <td className="px-3 py-2.5 text-right text-[#a0a5b1]">{c.propellantKg.toFixed(3)}</td>
                      <td className="px-3 py-2.5 text-right text-[#eef0f4]">{c.newMissKm.toFixed(2)} km</td>
                      <td className="px-3 py-2.5 text-right text-[#7bd3a7]">{formatPc(c.newPcFoster)}</td>
                      <td className="px-3 py-2.5 text-right text-[#a0a5b1]">
                        {c.deltaSemiMajorKm >= 0 ? '+' : ''}
                        {c.deltaSemiMajorKm.toFixed(2)}
                      </td>
                      <td className="px-5 py-2.5 text-right font-sans text-[12px]">
                        <span className={c.secondarySafe ? 'text-[#7bd3a7]' : 'text-[#f08689]'}>
                          {c.secondarySafe ? 'Clear' : `${c.secondaryConflicts.length} hit`}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
