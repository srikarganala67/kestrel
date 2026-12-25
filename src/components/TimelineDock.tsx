import { Cloud, Globe2, Map, Pause, Play, Radio, RotateCcw } from 'lucide-react';
import type { ConjunctionEvent, ReferenceFrame, ViewMode } from '../types/orbital';
import { formatUtcShort, riskColorHex } from './ui/format';

interface TimelineDockProps {
  epochStartMs: number;
  horizonHours: number;
  simTimeMs: number;
  isPlaying: boolean;
  speedMultiplier: number;
  onTogglePlay: () => void;
  onSpeedChange: (mult: number) => void;
  onSeek: (timeMs: number) => void;
  onReset: () => void;
  conjunctions: ConjunctionEvent[];
  selectedConjunctionId: string | null;
  onJumpToConjunction: (id: string) => void;
  viewMode: ViewMode;
  onViewModeChange: (v: ViewMode) => void;
  referenceFrame: ReferenceFrame;
  onFrameChange: (f: ReferenceFrame) => void;
  showAllOrbits: boolean;
  onToggleOrbits: () => void;
  showCovariance: boolean;
  onToggleCovariance: () => void;
  showClouds: boolean;
  onToggleClouds: () => void;
  showGroundStations: boolean;
  onToggleGroundStations: () => void;
}

const SPEEDS = [1, 10, 60, 300];

export function TimelineDock({
  epochStartMs,
  horizonHours,
  simTimeMs,
  isPlaying,
  speedMultiplier,
  onTogglePlay,
  onSpeedChange,
  onSeek,
  onReset,
  conjunctions,
  selectedConjunctionId,
  onJumpToConjunction,
  viewMode,
  onViewModeChange,
  referenceFrame,
  onFrameChange,
  showAllOrbits,
  onToggleOrbits,
  showCovariance,
  onToggleCovariance,
  showClouds,
  onToggleClouds,
  showGroundStations,
  onToggleGroundStations,
}: TimelineDockProps) {
  const spanMs = horizonHours * 3_600_000;
  const clamped = Math.max(epochStartMs, Math.min(epochStartMs + spanMs, simTimeMs));
  const pct = ((clamped - epochStartMs) / spanMs) * 100;

  return (
    <div className="pointer-events-auto flex h-12 w-full max-w-[780px] items-center gap-1.5 rounded-[12px] floating-panel px-2 sm:gap-2.5 sm:px-2.5">
      {/* Playback */}
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onTogglePlay}
          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] bg-[#23262e] text-[#eef0f4] transition-colors hover:bg-[#2c303a]"
          aria-label={isPlaying ? 'Pause simulation' : 'Play simulation'}
        >
          {isPlaying ? <Pause className="h-3.5 w-3.5" strokeWidth={1.6} /> : <Play className="h-3.5 w-3.5" strokeWidth={1.6} />}
        </button>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] text-[#a0a5b1] transition-colors hover:bg-[#1e212a] hover:text-[#eef0f4]"
          aria-label="Reset clock"
          title="Reset to epoch"
        >
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
        </button>
        <div className="hidden items-center gap-0.5 rounded-[8px] bg-[#0d0e11]/70 p-0.5 sm:flex">
          {SPEEDS.map((sp) => (
            <button
              key={sp}
              type="button"
              onClick={() => onSpeedChange(sp)}
              className={`cursor-pointer rounded-[6px] px-2 py-1 font-mono text-[11px] tabular-nums transition-colors ${
                speedMultiplier === sp ? 'bg-[#23262e] text-[#eef0f4]' : 'text-[#7d828e] hover:text-[#eef0f4]'
              }`}
            >
              {sp}×
            </button>
          ))}
        </div>
      </div>

      {/* Scrubber with TCA event ticks */}
      <div className="relative flex min-w-0 flex-1 items-center gap-2 pl-1.5 sm:pl-0">
        <div className="relative flex h-7 flex-1 items-center">
          <div className="h-[2px] w-full rounded-full bg-[rgba(238,240,244,0.14)]" />
          <div
            className="pointer-events-none absolute left-0 h-[2px] rounded-full bg-[#eef0f4]/75"
            style={{ width: `${pct}%` }}
          />
          {conjunctions.map((c) => {
            const p = ((c.tcaMs - epochStartMs) / spanMs) * 100;
            if (p < 0 || p > 100) return null;
            const sel = c.id === selectedConjunctionId;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onJumpToConjunction(c.id)}
                className="absolute top-1/2 z-10 h-3 w-1.5 -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full transition-transform hover:scale-125"
                style={{
                  left: `${p}%`,
                  backgroundColor: riskColorHex(c.riskTier),
                  outline: sel ? '1.5px solid #eef0f4' : 'none',
                }}
                title={`${c.primaryName} vs ${c.secondaryName} · ${formatUtcShort(c.tcaMs)}`}
                aria-label={`Jump to TCA for ${c.primaryName}`}
              />
            );
          })}
          <input
            type="range"
            min={epochStartMs}
            max={epochStartMs + spanMs}
            step={1000}
            value={clamped}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="Simulation timeline"
            className="kestrel-range absolute inset-0 z-0 w-full opacity-95"
          />
        </div>
        <span className="hidden font-mono text-[11px] text-[#7d828e] tabular-nums md:inline whitespace-nowrap">
          +{horizonHours}h
        </span>
      </div>

      {/* Mode & Display toggles */}
      <div className="flex shrink-0 items-center gap-1">
        <div className="flex items-center rounded-[8px] bg-[#0d0e11]/70 p-0.5">
          <button
            type="button"
            onClick={() => onViewModeChange('3d')}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-2 py-1 text-[12px] transition-colors ${
              viewMode === '3d' ? 'bg-[#23262e] text-[#eef0f4]' : 'text-[#7d828e] hover:text-[#eef0f4]'
            }`}
            aria-pressed={viewMode === '3d'}
          >
            <Globe2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            <span>3D</span>
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange('2d')}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-2 py-1 text-[12px] transition-colors ${
              viewMode === '2d' ? 'bg-[#23262e] text-[#eef0f4]' : 'text-[#7d828e] hover:text-[#eef0f4]'
            }`}
            aria-pressed={viewMode === '2d'}
          >
            <Map className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            <span>2D</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => onFrameChange(referenceFrame === 'ECI' ? 'ECEF' : 'ECI')}
          className="hidden cursor-pointer rounded-[6px] px-2 py-1 font-mono text-[11px] text-[#a0a5b1] transition-colors hover:bg-[#1e212a] hover:text-[#eef0f4] sm:inline-block"
          title="Switch inertial (ECI) and Earth-fixed (ECEF) frame"
        >
          {referenceFrame}
        </button>

        <button
          type="button"
          onClick={onToggleOrbits}
          className={`hidden cursor-pointer rounded-[6px] px-2 py-1 text-[12px] transition-colors lg:inline-block ${
            showAllOrbits ? 'bg-[#23262e] text-[#eef0f4]' : 'text-[#7d828e] hover:text-[#eef0f4]'
          }`}
          aria-pressed={showAllOrbits}
        >
          Orbits
        </button>
        <button
          type="button"
          onClick={onToggleCovariance}
          className={`hidden cursor-pointer rounded-[6px] px-2 py-1 font-mono text-[11px] transition-colors md:inline-block ${
            showCovariance ? 'bg-[#23262e] text-[#eef0f4]' : 'text-[#7d828e] hover:text-[#eef0f4]'
          }`}
          aria-pressed={showCovariance}
          title="Toggle 3σ covariance ellipsoid"
        >
          3σ
        </button>
        <button
          type="button"
          onClick={onToggleClouds}
          className={`hidden cursor-pointer rounded-[6px] p-1.5 transition-colors sm:inline-flex ${
            showClouds ? 'bg-[#23262e] text-[#eef0f4]' : 'text-[#7d828e] hover:text-[#eef0f4]'
          }`}
          aria-label="Toggle clouds"
          title="Toggle cloud layer"
          aria-pressed={showClouds}
        >
          <Cloud className="h-3.5 w-3.5" strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={onToggleGroundStations}
          className={`hidden cursor-pointer rounded-[6px] p-1.5 transition-colors sm:inline-flex ${
            showGroundStations ? 'bg-[#23262e] text-[#eef0f4]' : 'text-[#7d828e] hover:text-[#eef0f4]'
          }`}
          aria-label="Toggle ground stations"
          title="Toggle ground stations"
          aria-pressed={showGroundStations}
        >
          <Radio className="h-3.5 w-3.5" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}
