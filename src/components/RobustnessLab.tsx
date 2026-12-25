import { useMemo, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import type { ConjunctionEvent, OrbitalObject, PerturbationConfig } from '../types/orbital';
import { formatPc } from '../engine/probability';
import { runRobustnessAnalysis } from '../engine/robustness';
import { BPlanePlot } from './BPlanePlot';

interface RobustnessLabProps {
  conjunctions: ConjunctionEvent[];
  selectedConjunction: ConjunctionEvent | null;
  onSelectConjunction: (id: string) => void;
  catalog: OrbitalObject[];
}

const PRESETS: { id: string; label: string; config: Partial<PerturbationConfig> }[] = [
  { id: 'fresh', label: 'Fresh radar', config: { stalenessDays: 0.5, posNoiseM: 35, velNoiseMmS: 6, dropBstar: false, truncatePrecision: false } },
  { id: 'stale7', label: '7-day stale', config: { stalenessDays: 7, posNoiseM: 120, velNoiseMmS: 14, dropBstar: false, truncatePrecision: false } },
  { id: 'solar', label: 'Solar storm', config: { stalenessDays: 4, posNoiseM: 220, velNoiseMmS: 38, dropBstar: true, truncatePrecision: false } },
  { id: 'missing', label: 'No B* drag', config: { stalenessDays: 5, posNoiseM: 90, velNoiseMmS: 12, dropBstar: true, truncatePrecision: false } },
  { id: 'sparse', label: 'Sparse optical', config: { stalenessDays: 3, posNoiseM: 380, velNoiseMmS: 45, dropBstar: false, truncatePrecision: true } },
];

export function RobustnessLab({
  conjunctions,
  selectedConjunction,
  onSelectConjunction,
  catalog,
}: RobustnessLabProps) {
  const [config, setConfig] = useState<PerturbationConfig>({
    stalenessDays: 4,
    posNoiseM: 120,
    velNoiseMmS: 18,
    dropBstar: false,
    truncatePrecision: false,
    trials: 160,
    seed: 2026,
    alertThresholdPc: 1e-5,
    alertThresholdKm: 1.5,
  });

  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const primaryObj = selectedConjunction ? catalog.find((o) => o.id === selectedConjunction.primaryId) : undefined;
  const secondaryObj = selectedConjunction ? catalog.find((o) => o.id === selectedConjunction.secondaryId) : undefined;

  const result = useMemo(() => {
    if (!selectedConjunction || !primaryObj || !secondaryObj) return null;
    return runRobustnessAnalysis(selectedConjunction, primaryObj, secondaryObj, config);
  }, [selectedConjunction, primaryObj, secondaryObj, config]);

  if (!selectedConjunction || !result) {
    return (
      <div className="flex h-full items-center justify-center bg-[#090a0d] p-8 text-[14px] text-[#a0a5b1]">
        Select a conjunction event first.
      </div>
    );
  }

  const dW = 540, dH = 240, dpL = 54, dpR = 18, dpT = 16, dpB = 34;
  const dpw = dW - dpL - dpR;
  const dph = dH - dpT - dpB;
  const dx = (days: number) => dpL + (days / 14) * dpw;
  const dy = (pc: number) => dpT + dph - ((Math.max(-9, Math.min(-1, Math.log10(Math.max(1e-10, pc)))) + 9) / 8) * dph;
  const pcLine = result.stalenessCurve.map((p, i) => `${i === 0 ? 'M' : 'L'} ${dx(p.days).toFixed(1)} ${dy(p.pcFoster).toFixed(1)}`).join(' ');
  const maxLine = result.stalenessCurve.map((p, i) => `${i === 0 ? 'M' : 'L'} ${dx(p.days).toFixed(1)} ${dy(p.pcMax).toFixed(1)}`).join(' ');

  const sW = 460, sH = 220, spL = 52, spR = 16, spT = 16, spB = 32;
  const spw = sW - spL - spR;
  const sph = sH - spT - spB;
  const maxMissPlot = Math.max(config.alertThresholdKm * 2.2, result.missP90Km * 1.25, 2.5);
  const sx = (km: number) => spL + (Math.min(maxMissPlot, km) / maxMissPlot) * spw;
  const sy = (pc: number) => spT + sph - ((Math.max(-10, Math.min(-1, Math.log10(Math.max(1e-11, pc)))) + 10) / 9) * sph;

  const activeDilution = result.stalenessCurve.find((s) => s.dilutionRegime);
  const hoverPoint = hoverIdx !== null ? result.stalenessCurve[hoverIdx] ?? null : null;

  const handleDilutionMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xSvg = ((e.clientX - rect.left) / rect.width) * dW;
    const clampedX = Math.max(dpL, Math.min(dW - dpR, xSvg));
    const targetDay = ((clampedX - dpL) / dpw) * 14;
    let best = 0;
    let bestDist = Infinity;
    result.stalenessCurve.forEach((pt, idx) => {
      const dist = Math.abs(pt.days - targetDay);
      if (dist < bestDist) {
        bestDist = dist;
        best = idx;
      }
    });
    setHoverIdx(best);
  };

  return (
    <div className="grid h-full min-h-0 grid-cols-1 overflow-y-auto bg-[#090a0d] lg:grid-cols-[288px_1fr] lg:overflow-hidden">
      <aside className="border-b border-[rgba(238,240,244,0.08)] bg-[#0d0e11] p-5 lg:overflow-y-auto lg:border-r lg:border-b-0">
        <div className="mb-5">
          <label htmlFor="rl-event" className="field-label mb-1.5 block">
            Benchmark event
          </label>
          <select
            id="rl-event"
            value={selectedConjunction.id}
            onChange={(e) => onSelectConjunction(e.target.value)}
            className="h-9 w-full cursor-pointer rounded-[8px] border border-[rgba(238,240,244,0.1)] bg-[#131418] px-2.5 text-[12.5px] font-medium text-[#eef0f4]"
          >
            {conjunctions.map((ev) => (
              <option key={ev.id} value={ev.id} className="bg-[#131418]">
                {ev.primaryName} vs {ev.secondaryName}
              </option>
            ))}
          </select>
        </div>

        <div className="mb-5 border-t border-[rgba(238,240,244,0.08)] pt-4">
          <div className="field-label mb-2">Presets</div>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setConfig((prev) => ({ ...prev, ...p.config }))}
                className="btn-secondary-quiet cursor-pointer rounded-[7px] px-2.5 py-1.5 text-[12px]"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4 border-t border-[rgba(238,240,244,0.08)] pt-4">
          <div className="flex items-center justify-between">
            <div className="text-[13px] font-medium text-[#eef0f4]">Observation noise</div>
            <button
              type="button"
              onClick={() =>
                setConfig({
                  stalenessDays: 4,
                  posNoiseM: 120,
                  velNoiseMmS: 18,
                  dropBstar: false,
                  truncatePrecision: false,
                  trials: 160,
                  seed: 2026,
                  alertThresholdPc: 1e-5,
                  alertThresholdKm: 1.5,
                })
              }
              className="cursor-pointer text-[11.5px] text-[#7d828e] underline decoration-[rgba(238,240,244,0.18)] underline-offset-2 transition-colors hover:text-[#eef0f4]"
            >
              Reset
            </button>
          </div>

          <div>
            <div className="mb-1.5 flex justify-between text-[12px]">
              <span className="text-[#a0a5b1]">Added TLE age</span>
              <span className="font-mono text-[#eef0f4] tabular-nums">+{config.stalenessDays.toFixed(1)} d</span>
            </div>
            <input type="range" min={0} max={14} step={0.5} value={config.stalenessDays} onChange={(e) => setConfig((p) => ({ ...p, stalenessDays: Number(e.target.value) }))} className="kestrel-range w-full" />
          </div>

          <div>
            <div className="mb-1.5 flex justify-between text-[12px]">
              <span className="text-[#a0a5b1]">Position noise (1σ)</span>
              <span className="font-mono text-[#eef0f4] tabular-nums">{config.posNoiseM} m</span>
            </div>
            <input type="range" min={0} max={600} step={10} value={config.posNoiseM} onChange={(e) => setConfig((p) => ({ ...p, posNoiseM: Number(e.target.value) }))} className="kestrel-range w-full" />
          </div>

          <div>
            <div className="mb-1.5 flex justify-between text-[12px]">
              <span className="text-[#a0a5b1]">Velocity noise (1σ)</span>
              <span className="font-mono text-[#eef0f4] tabular-nums">{config.velNoiseMmS} mm/s</span>
            </div>
            <input type="range" min={0} max={80} step={2} value={config.velNoiseMmS} onChange={(e) => setConfig((p) => ({ ...p, velNoiseMmS: Number(e.target.value) }))} className="kestrel-range w-full" />
          </div>

          <div className="space-y-2 pt-1 text-[12.5px] text-[#d2d6df]">
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={config.dropBstar} onChange={(e) => setConfig((p) => ({ ...p, dropBstar: e.target.checked }))} className="accent-[#eef0f4]" />
              <span>Drop B* drag coefficient</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={config.truncatePrecision} onChange={(e) => setConfig((p) => ({ ...p, truncatePrecision: e.target.checked }))} className="accent-[#eef0f4]" />
              <span>Optical precision rounding</span>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label htmlFor="rl-pc-gate" className="field-label mb-1 block">Alert Pc</label>
              <select
                id="rl-pc-gate"
                value={config.alertThresholdPc}
                onChange={(e) => setConfig((p) => ({ ...p, alertThresholdPc: Number(e.target.value) }))}
                className="h-8 w-full cursor-pointer rounded-[8px] border border-[rgba(238,240,244,0.1)] bg-[#131418] px-2 font-mono text-[11.5px] text-[#eef0f4]"
              >
                <option value={1e-4}>1e-4</option>
                <option value={1e-5}>1e-5</option>
                <option value={1e-6}>1e-6</option>
              </select>
            </div>
            <div>
              <label htmlFor="rl-km-gate" className="field-label mb-1 block">Gate (km)</label>
              <input
                id="rl-km-gate"
                type="number"
                min={0.2}
                max={10}
                step={0.1}
                value={config.alertThresholdKm}
                onChange={(e) => setConfig((p) => ({ ...p, alertThresholdKm: Math.max(0.2, Number(e.target.value) || 1.5) }))}
                className="h-8 w-full rounded-[8px] border border-[rgba(238,240,244,0.1)] bg-[#131418] px-2 font-mono text-[11.5px] text-[#eef0f4] tabular-nums"
              />
            </div>
          </div>

          <div className="flex items-end justify-between gap-2 pt-1">
            <div>
              <label htmlFor="mc-trials" className="field-label mb-1 block">Trials</label>
              <select
                id="mc-trials"
                value={config.trials}
                onChange={(e) => setConfig((p) => ({ ...p, trials: Number(e.target.value) }))}
                className="h-8 cursor-pointer rounded-[8px] border border-[rgba(238,240,244,0.1)] bg-[#131418] px-2 font-mono text-[12px] text-[#eef0f4]"
              >
                <option value={80}>80</option>
                <option value={160}>160</option>
                <option value={320}>320</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => setConfig((p) => ({ ...p, seed: p.seed + 17 }))}
              className="btn-secondary-quiet inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-[12px]"
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              Reseed
            </button>
          </div>
        </div>
      </aside>

      <section className="animate-enter min-h-0 min-w-0 space-y-5 p-6 lg:overflow-y-auto">
        <div>
          <h1 className="text-[26px] font-medium tracking-[-0.02em] text-[#eef0f4]">
            Robustness stress test
          </h1>
          <p className="mt-1 text-[13px] text-[#a0a5b1]">
            Pick a preset on the left to see how older orbital data, missing drag, or sensor noise affect warning reliability.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <div className="surface-card rounded-[12px] p-4">
            <div className="field-label">Alert recall</div>
            <div
              className="mt-2 font-mono text-[26px] font-medium leading-none tabular-nums"
              style={{ color: result.detectionRate >= 0.85 ? '#4cc38a' : result.detectionRate >= 0.6 ? '#dfa13d' : '#e55358' }}
            >
              {(result.detectionRate * 100).toFixed(1)}%
            </div>
            <div className="mt-2 font-mono text-[11.5px] text-[#7d828e] tabular-nums">
              {result.tp} detected · {result.fn} missed
            </div>
          </div>

          <div className="surface-card rounded-[12px] p-4">
            <div className="field-label">Median miss error</div>
            <div className="mt-2 font-mono text-[26px] font-medium leading-none text-[#eef0f4] tabular-nums">
              ±{result.missErrorMedianKm.toFixed(2)}
              <span className="ml-1 text-[13px] font-normal text-[#7d828e]">km</span>
            </div>
            <div className="mt-2 font-mono text-[11.5px] text-[#7d828e] tabular-nums">
              p10–p90 {result.missP10Km.toFixed(2)}–{result.missP90Km.toFixed(2)}
            </div>
          </div>

          <div className="surface-card rounded-[12px] p-4">
            <div className="field-label">Perturbed Pc (p50)</div>
            <div className="mt-2 font-mono text-[26px] font-medium leading-none text-[#eef0f4] tabular-nums">
              {formatPc(result.pcP50)}
            </div>
            <div className="mt-2 font-mono text-[11.5px] text-[#7d828e] tabular-nums">
              nominal {formatPc(result.nominalPc)}
            </div>
          </div>

          <div className="surface-card rounded-[12px] p-4">
            <div className="field-label">TCA timing jitter</div>
            <div className="mt-2 font-mono text-[26px] font-medium leading-none text-[#eef0f4] tabular-nums">
              {result.tcaJitterStdSec.toFixed(2)}
              <span className="ml-1 text-[13px] font-normal text-[#7d828e]">s</span>
            </div>
            <div className="mt-2 font-mono text-[11.5px] text-[#7d828e] tabular-nums">
              seed {config.seed} · {config.trials} runs
            </div>
          </div>
        </div>

        {activeDilution && (
          <div className="flex items-start gap-2.5 rounded-[10px] border border-[#dfa13d]/30 bg-[#dfa13d]/8 px-4 py-3 text-[12.5px] leading-relaxed text-[#f2cf8d]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#dfa13d]" strokeWidth={1.6} aria-hidden="true" />
            <span>
              <strong className="font-medium text-[#fae0a8]">Probability dilution detected.</strong>{' '}
              {activeDilution.days === 0
                ? 'Active from current epoch (0d):'
                : `Beyond ~${activeDilution.days} day${activeDilution.days === 1 ? '' : 's'} of TLE age:`}{' '}
              along-track covariance growth spreads probability density out, depressing nominal <span className="font-mono">Pc</span> while worst-case <span className="font-mono">Pc_max</span> stays elevated.
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.4fr_1fr]">
          <div className="surface-card rounded-[12px] p-5">
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-[14px] font-medium text-[#eef0f4]">Staleness &amp; probability dilution</h2>
              <span className="text-[12px] text-[#7d828e]">0–14 days · Hover curve</span>
            </div>
            <div className="relative">
              <svg
                viewBox={`0 0 ${dW} ${dH}`}
                className="block h-auto w-full cursor-crosshair"
                role="img"
                aria-label="Probability dilution curve over 14 days"
                onMouseMove={handleDilutionMove}
                onMouseLeave={() => setHoverIdx(null)}
              >
                {[-2, -4, -6, -8].map((exp) => (
                  <g key={exp}>
                    <line x1={dpL} y1={dy(Math.pow(10, exp))} x2={dW - dpR} y2={dy(Math.pow(10, exp))} stroke="rgba(238,240,244,0.06)" strokeWidth={1} />
                    <text x={dpL - 8} y={dy(Math.pow(10, exp)) + 3.5} textAnchor="end" fill="#a0a5b1" fontSize="10.5" fontFamily="IBM Plex Mono, monospace">1e{exp}</text>
                  </g>
                ))}
                {[0, 3, 7, 10, 14].map((d) => (
                  <text key={d} x={dx(d)} y={dpT + dph + 18} textAnchor="middle" fill="#a0a5b1" fontSize="10.5" fontFamily="IBM Plex Mono, monospace">{d}d</text>
                ))}
                <line x1={dx(config.stalenessDays)} y1={dpT} x2={dx(config.stalenessDays)} y2={dpT + dph} stroke="rgba(238,240,244,0.45)" strokeWidth={1} strokeDasharray="3 3" />
                <line x1={dpL} y1={dy(config.alertThresholdPc)} x2={dW - dpR} y2={dy(config.alertThresholdPc)} stroke="#e55358" strokeWidth={1} strokeDasharray="4 4" opacity={0.65} />
                <path d={maxLine} fill="none" stroke="#dfa13d" strokeWidth={1.7} strokeDasharray="4 3" />
                <path d={pcLine} fill="none" stroke="#eef0f4" strokeWidth={2} />
                {hoverPoint && (
                  <g pointerEvents="none">
                    <line x1={dx(hoverPoint.days)} y1={dpT} x2={dx(hoverPoint.days)} y2={dpT + dph} stroke="rgba(238,240,244,0.3)" strokeWidth={1} />
                    <circle cx={dx(hoverPoint.days)} cy={dy(hoverPoint.pcMax)} r={4} fill="#dfa13d" stroke="#0d0e11" strokeWidth={1.5} />
                    <circle cx={dx(hoverPoint.days)} cy={dy(hoverPoint.pcFoster)} r={4} fill="#eef0f4" stroke="#0d0e11" strokeWidth={1.5} />
                  </g>
                )}
                <text x={dpL + dpw / 2} y={dH - 4} textAnchor="middle" fill="#7d828e" fontSize="11" fontFamily="IBM Plex Sans, sans-serif">
                  Added TLE epoch age (days)
                </text>
              </svg>
              {hoverPoint && (
                <div className="pointer-events-none absolute top-2 right-2 min-w-[178px] rounded-[8px] border border-[rgba(238,240,244,0.14)] bg-[#14161b]/95 px-3 py-2 font-mono text-[11px] tabular-nums shadow-xl backdrop-blur-md">
                  <div className="mb-1 flex items-center justify-between font-sans text-[11.5px] font-medium text-[#eef0f4]">
                    <span>Day {hoverPoint.days.toFixed(1)}</span>
                    <span className={hoverPoint.dilutionRegime ? 'text-[#e9c47e]' : 'text-[#7bd3a7]'}>
                      {hoverPoint.dilutionRegime ? 'Diluted' : 'Nominal'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[#a0a5b1]">
                    <span>σ_T</span><span className="text-right text-[#d2d6df]">{hoverPoint.sigmaTKm.toFixed(2)} km</span>
                    <span>Pc</span><span className="text-right text-[#eef0f4]">{formatPc(hoverPoint.pcFoster)}</span>
                    <span>Pc_max</span><span className="text-right text-[#e9c47e]">{formatPc(hoverPoint.pcMax)}</span>
                  </div>
                </div>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-4 text-[11.5px] text-[#a0a5b1]">
              <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-3 bg-[#eef0f4]" aria-hidden="true" /> Nominal Pc</span>
              <span className="inline-flex items-center gap-1.5 text-[#e9c47e]"><span className="h-0.5 w-3 border-t border-dashed border-[#dfa13d]" aria-hidden="true" /> Alfano Pc_max</span>
              <span className="inline-flex items-center gap-1.5 text-[#f08689]"><span className="h-0.5 w-3 border-t border-dashed border-[#e55358]" aria-hidden="true" /> Alert gate</span>
            </div>
          </div>

          <BPlanePlot bPlane={selectedConjunction.bPlane} monteCarloCloud={result.trials} height={225} title="Perturbed B-plane cloud" />
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.4fr_1fr]">
          <div className="surface-card rounded-[12px] p-5">
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-[14px] font-medium text-[#eef0f4]">Monte Carlo miss vs Pc</h2>
              <span className="text-[12px] text-[#7d828e]">{config.trials} draws</span>
            </div>
            <svg viewBox={`0 0 ${sW} ${sH}`} className="block h-auto w-full" role="img" aria-label="Monte Carlo scatter of miss distance versus collision probability">
              {[-2, -4, -6, -8, -10].map((exp) => (
                <g key={exp}>
                  <line x1={spL} y1={sy(Math.pow(10, exp))} x2={sW - spR} y2={sy(Math.pow(10, exp))} stroke="rgba(238,240,244,0.06)" strokeWidth={1} />
                  <text x={spL - 8} y={sy(Math.pow(10, exp)) + 3.5} textAnchor="end" fill="#a0a5b1" fontSize="10.5" fontFamily="IBM Plex Mono, monospace">1e{exp}</text>
                </g>
              ))}
              <line x1={sx(config.alertThresholdKm)} y1={spT} x2={sx(config.alertThresholdKm)} y2={spT + sph} stroke="#dfa13d" strokeWidth={1} strokeDasharray="3 3" opacity={0.75} />
              <text x={sx(config.alertThresholdKm) + 4} y={spT + 10} fill="#e9c47e" fontSize="9.5" fontFamily="IBM Plex Mono, monospace">
                {config.alertThresholdKm.toFixed(1)} km gate
              </text>
              <line x1={spL} y1={sy(config.alertThresholdPc)} x2={sW - spR} y2={sy(config.alertThresholdPc)} stroke="#dfa13d" strokeWidth={1} strokeDasharray="3 3" opacity={0.65} />
              {result.trials.map((t) => (
                <circle
                  key={t.trial}
                  cx={sx(t.missKm)}
                  cy={sy(t.pcFoster)}
                  r={2.8}
                  fill={t.classification === 'TP' ? '#4cc38a' : t.classification === 'FN' ? '#e55358' : t.classification === 'FP' ? '#dfa13d' : '#7d828e'}
                  opacity={0.72}
                />
              ))}
              <text x={spL + spw / 2} y={sH - 4} textAnchor="middle" fill="#7d828e" fontSize="11" fontFamily="IBM Plex Sans, sans-serif">
                Perturbed miss distance (km)
              </text>
              <text x={spL} y={spT + sph + 16} fill="#a0a5b1" fontSize="10.5" fontFamily="IBM Plex Mono, monospace">0</text>
              <text x={sW - spR} y={spT + sph + 16} textAnchor="end" fill="#a0a5b1" fontSize="10.5" fontFamily="IBM Plex Mono, monospace">{maxMissPlot.toFixed(1)} km</text>
            </svg>
          </div>

          <div className="surface-card flex flex-col justify-between rounded-[12px] p-5">
            <div>
              <h2 className="mb-3 text-[14px] font-medium text-[#eef0f4]">Confusion matrix</h2>
              <div className="grid grid-cols-2 gap-2.5 font-mono tabular-nums">
                <div className="rounded-[8px] border border-[rgba(238,240,244,0.08)] bg-[#101114] p-3">
                  <div className="font-sans text-[11.5px] text-[#7bd3a7]">True positive</div>
                  <div className="mt-1 text-[22px] font-medium text-[#eef0f4]">{result.tp}</div>
                </div>
                <div className="rounded-[8px] border border-[rgba(238,240,244,0.08)] bg-[#101114] p-3">
                  <div className="font-sans text-[11.5px] text-[#e9c47e]">False positive</div>
                  <div className="mt-1 text-[22px] font-medium text-[#eef0f4]">{result.fp}</div>
                </div>
                <div className="rounded-[8px] border border-[rgba(238,240,244,0.08)] bg-[#101114] p-3">
                  <div className="font-sans text-[11.5px] text-[#f08689]">Missed (FN)</div>
                  <div className="mt-1 text-[22px] font-medium text-[#eef0f4]">{result.fn}</div>
                </div>
                <div className="rounded-[8px] border border-[rgba(238,240,244,0.08)] bg-[#101114] p-3">
                  <div className="font-sans text-[11.5px] text-[#a0a5b1]">True negative</div>
                  <div className="mt-1 text-[22px] font-medium text-[#eef0f4]">{result.tn}</div>
                </div>
              </div>
            </div>
            <div className="mt-4 space-y-2 border-t border-[rgba(238,240,244,0.08)] pt-3">
              <div className="flex justify-between font-mono text-[11.5px] text-[#a0a5b1] tabular-nums">
                <span>Pc p10 {formatPc(result.pcP10)}</span>
                <span>p90 {formatPc(result.pcP90)}</span>
              </div>
              {result.fn === 0 && (
                <p className="text-[11px] leading-snug text-[#7d828e]">
                  No missed alerts at this noise level. Try <strong className="font-medium text-[#a0a5b1]">7-day stale</strong> or <strong className="font-medium text-[#a0a5b1]">Sparse optical</strong> to induce dilution misses.
                </p>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
