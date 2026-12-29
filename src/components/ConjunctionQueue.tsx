import { useMemo, useState } from 'react';
import {
  CaretLeft,
  CaretRight,
  MagnifyingGlass,
  SidebarSimple,
} from '@phosphor-icons/react';
import type { ConjunctionEvent, ManeuverCandidate, ScenarioDefinition, ScreeningStats } from '../types/orbital';
import { formatPc } from '../engine/probability';
import { riskDotColor } from './ui/Badge';
import { formatCountdown } from './ui/format';

interface ConjunctionQueueProps {
  scenarios: ScenarioDefinition[];
  activeScenarioId: string;
  onScenarioChange: (id: string) => void;
  conjunctions: ConjunctionEvent[];
  selectedConjunctionId: string | null;
  onSelectConjunction: (id: string) => void;
  committedManeuvers: Record<string, ManeuverCandidate>;
  simTimeMs: number;
  screeningStats?: ScreeningStats;
  onCollapse?: () => void;
}

type FilterMode = 'all' | 'critical' | 'watch' | 'stale';

export function ConjunctionQueue({
  scenarios,
  activeScenarioId,
  onScenarioChange,
  conjunctions,
  selectedConjunctionId,
  onSelectConjunction,
  committedManeuvers,
  simTimeMs,
  screeningStats,
  onCollapse,
}: ConjunctionQueueProps) {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conjunctions.filter((c) => {
      const mitigated = Boolean(committedManeuvers[c.id]);
      if (filter === 'critical' && (mitigated || (c.riskTier !== 'EMERGENCY' && c.riskTier !== 'ACTION'))) return false;
      if (filter === 'watch' && (mitigated || c.riskTier !== 'WATCH')) return false;
      if (filter === 'stale' && !c.staleWarning) return false;
      if (q) {
        const hay = `${c.primaryName} ${c.secondaryName} ${c.primaryId} ${c.secondaryId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [conjunctions, filter, query, committedManeuvers]);

  const counts = useMemo(
    () => ({
      all: conjunctions.length,
      critical: conjunctions.filter((c) => !committedManeuvers[c.id] && (c.riskTier === 'EMERGENCY' || c.riskTier === 'ACTION')).length,
      watch: conjunctions.filter((c) => !committedManeuvers[c.id] && c.riskTier === 'WATCH').length,
      stale: conjunctions.filter((c) => c.staleWarning).length,
    }),
    [conjunctions, committedManeuvers]
  );

  const activeScenario = useMemo(
    () => scenarios.find((s) => s.id === activeScenarioId) ?? scenarios[0],
    [scenarios, activeScenarioId]
  );

  const stepSelection = (dir: -1 | 1) => {
    const list = filtered.length > 0 ? filtered : conjunctions;
    if (list.length === 0) return;
    const idx = list.findIndex((c) => c.id === selectedConjunctionId);
    const nextIdx = idx < 0 ? 0 : (idx + dir + list.length) % list.length;
    onSelectConjunction(list[nextIdx].id);
  };

  return (
    <aside
      aria-label="Conjunction queue"
      className="flex h-full min-h-0 w-full flex-col overflow-hidden rounded-2xl floating-panel"
    >
      {/* Header + Scenario */}
      <div className="p-4 pb-3">
        <div className="mb-3 flex items-center justify-between gap-1">
          <h2 className="title-4 text-[#f5f5f5]">Conjunctions</h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => stepSelection(-1)}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[#949494] transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-[#272727] hover:text-[#f5f5f5]"
              aria-label="Previous conjunction"
              title="Previous event (K)"
            >
              <CaretLeft className="h-3.5 w-3.5" weight="bold" />
            </button>
            <button
              type="button"
              onClick={() => stepSelection(1)}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[#949494] transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-[#272727] hover:text-[#f5f5f5]"
              aria-label="Next conjunction"
              title="Next event (J)"
            >
              <CaretRight className="h-3.5 w-3.5" weight="bold" />
            </button>
            {onCollapse && (
              <button
                type="button"
                onClick={onCollapse}
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[#949494] transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-[#272727] hover:text-[#f5f5f5]"
                aria-label="Hide conjunction queue"
              >
                <SidebarSimple className="h-4 w-4" weight="regular" />
              </button>
            )}
          </div>
        </div>

        <label htmlFor="scenario-select" className="field-label mb-1 block">
          Scenario
        </label>
        <select
          id="scenario-select"
          value={activeScenarioId}
          onChange={(e) => onScenarioChange(e.target.value)}
          className="h-9 w-full cursor-pointer rounded-lg border border-white/10 bg-[#1f1f1f] px-3 caption-1 text-[#f5f5f5] transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-white/20"
        >
          {scenarios.map((sc) => (
            <option key={sc.id} value={sc.id} className="bg-[#181818]">
              {sc.name}
            </option>
          ))}
        </select>
        {activeScenario && (
          <p className="mt-2 caption-5 leading-snug text-[#949494]">
            {activeScenario.id === 'leo-ops-alpha'
              ? '172 real CelesTrak objects plus benchmark close passes.'
              : activeScenario.id === 'iss-debris-pass'
              ? 'Station protection corridor around real ISS ephemeris.'
              : 'Unmodified public CelesTrak TLEs screened over 48h.'}
          </p>
        )}

        {/* Search */}
        <div className="relative mt-3">
          <MagnifyingGlass
            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#949494]"
            weight="regular"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            aria-label="Search conjunctions"
            className="h-8 w-full rounded-lg border border-white/10 bg-[#1f1f1f] pr-3 pl-8 caption-2 text-[#f5f5f5] placeholder-[#949494] focus:border-white/30 focus:outline-none"
          />
        </div>

        {/* Quiet filter strip */}
        <div className="mt-3 flex items-center gap-3 border-b border-white/10 pb-2 caption-4">
          {(['all', 'critical', 'watch', 'stale'] as FilterMode[]).map((f) => {
            const active = filter === f;
            const label = f[0].toUpperCase() + f.slice(1);
            return (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`cursor-pointer whitespace-nowrap transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  active ? 'font-semibold text-[#f5f5f5]' : 'text-[#949494] hover:text-[#e0e0e0]'
                }`}
              >
                {label} <span className="font-mono caption-5 tabular-nums opacity-80">{counts[f]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable event rows */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {filtered.length === 0 ? (
          <div className="px-4 py-8 text-center caption-2 text-[#949494]">
            No events match this filter.
          </div>
        ) : (
          <ul className="space-y-1">
            {filtered.map((c, idx) => {
              const selected = c.id === selectedConjunctionId;
              const burn = committedManeuvers[c.id];
              const dotColor = burn ? '#42c5b1' : riskDotColor(c.riskTier);
              const miss = burn ? burn.newMissKm : c.missDistanceKm;
              const pc = burn ? burn.newPcFoster : c.pcFoster;

              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onSelectConjunction(c.id)}
                    className={`w-full cursor-pointer rounded-lg p-3 text-left transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      selected
                        ? 'bg-[#272727] border border-white/12'
                        : 'border border-transparent hover:bg-[#1f1f1f]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: dotColor }}
                          aria-hidden="true"
                        />
                        <span className="truncate title-5 text-[#f5f5f5]">
                          {c.primaryName}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono caption-5 text-[#949494] tabular-nums">
                        #{idx + 1}
                      </span>
                    </div>

                    <div className="mt-1 flex items-center justify-between gap-2 pl-3.5 caption-5 text-[#b5b5b5]">
                      <span className="truncate">{c.secondaryName}</span>
                      {c.stackMembers && c.stackMembers.length > 0 && (
                        <span
                          className="shrink-0 font-mono caption-5 text-[#949494]"
                          title={`Docked stack modules sharing this pass: ${c.stackMembers.join(', ')}`}
                        >
                          +{c.stackMembers.length} stack
                        </span>
                      )}
                    </div>

                    <div className="mt-2 flex items-center justify-between pl-3.5 font-mono caption-5 tabular-nums">
                      <span className={burn ? 'text-[#72d8c8]' : 'text-[#e0e0e0]'}>
                        {formatPc(pc)}
                      </span>
                      <span className="text-[#b5b5b5]">{miss.toFixed(2)} km</span>
                      <span className="text-[#949494]">{formatCountdown(c.tcaMs - simTimeMs)}</span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {screeningStats && (
        <div className="flex items-center justify-between gap-2 whitespace-nowrap border-t border-white/10 px-4 py-2 font-mono caption-5 text-[#949494] tabular-nums">
          <span>{screeningStats.totalPairs.toLocaleString()} pairs</span>
          <span>
            {screeningStats.totalPairs > 0
              ? `${Math.round((screeningStats.shellFilteredPairs / screeningStats.totalPairs) * 100)}% pruned`
              : '0% pruned'}
            {' · '}
            {screeningStats.elapsedMs >= 1000
              ? `${(screeningStats.elapsedMs / 1000).toFixed(1)}s`
              : `${screeningStats.elapsedMs}ms`}
          </span>
        </div>
      )}
    </aside>
  );
}
