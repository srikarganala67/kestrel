import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, PanelLeftClose, Search } from 'lucide-react';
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
      className="flex h-full min-h-0 w-full flex-col rounded-[14px] floating-panel overflow-hidden"
    >
      {/* Header + Scenario */}
      <div className="p-4 pb-3">
        <div className="mb-3 flex items-center justify-between gap-1">
          <h2 className="text-[14px] font-medium text-[#eef0f4]">Conjunctions</h2>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => stepSelection(-1)}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[#7d828e] transition-colors hover:bg-[#1e212a] hover:text-[#eef0f4]"
              aria-label="Previous conjunction"
              title="Previous event (K)"
            >
              <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.6} />
            </button>
            <button
              type="button"
              onClick={() => stepSelection(1)}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[#7d828e] transition-colors hover:bg-[#1e212a] hover:text-[#eef0f4]"
              aria-label="Next conjunction"
              title="Next event (J)"
            >
              <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.6} />
            </button>
            {onCollapse && (
              <button
                type="button"
                onClick={onCollapse}
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[#7d828e] transition-colors hover:bg-[#1e212a] hover:text-[#eef0f4]"
                aria-label="Hide conjunction queue"
              >
                <PanelLeftClose className="h-4 w-4" strokeWidth={1.5} />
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
          className="h-9 w-full cursor-pointer rounded-[8px] border border-[rgba(238,240,244,0.1)] bg-[#131418] px-2.5 text-[12.5px] font-medium text-[#eef0f4] transition-colors hover:border-[rgba(238,240,244,0.18)]"
        >
          {scenarios.map((sc) => (
            <option key={sc.id} value={sc.id} className="bg-[#131418]">
              {sc.name}
            </option>
          ))}
        </select>
        {activeScenario && (
          <p className="mt-1.5 text-[11px] leading-snug text-[#7d828e]">
            {activeScenario.id === 'leo-ops-alpha'
              ? '172 real CelesTrak objects + benchmark close passes.'
              : activeScenario.id === 'iss-debris-pass'
              ? 'Station protection corridor around real ISS ephemeris.'
              : 'Unmodified public CelesTrak TLEs screened over 48h.'}
          </p>
        )}

        {/* Search */}
        <div className="relative mt-2.5">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#7d828e]"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            aria-label="Search conjunctions"
            className="h-8 w-full rounded-[8px] border border-[rgba(238,240,244,0.08)] bg-[#131418] pr-2.5 pl-8 text-[12.5px] text-[#eef0f4] placeholder-[#7d828e] focus:border-[rgba(238,240,244,0.28)] focus:outline-none"
          />
        </div>

        {/* Quiet underline/tab filter strip */}
        <div className="mt-3 flex items-center gap-3 border-b border-[rgba(238,240,244,0.08)] pb-2 text-[12px]">
          {(['all', 'critical', 'watch', 'stale'] as FilterMode[]).map((f) => {
            const active = filter === f;
            const label = f[0].toUpperCase() + f.slice(1);
            return (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`cursor-pointer whitespace-nowrap transition-colors ${
                  active ? 'font-medium text-[#eef0f4]' : 'text-[#7d828e] hover:text-[#d2d6df]'
                }`}
              >
                {label} <span className="font-mono text-[11px] tabular-nums opacity-75">{counts[f]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable clean event rows */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {filtered.length === 0 ? (
          <div className="px-4 py-8 text-center text-[12.5px] text-[#7d828e]">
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
                    className={`w-full cursor-pointer rounded-[8px] px-2.5 py-2.5 text-left transition-colors ${
                      selected
                        ? 'bg-[#20232b] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                        : 'hover:bg-[#171920]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: dotColor }}
                          aria-hidden="true"
                        />
                        <span className="truncate text-[12.5px] font-medium text-[#eef0f4]">
                          {c.primaryName}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-[#7d828e] tabular-nums">
                        #{idx + 1}
                      </span>
                    </div>

                    <div className="mt-0.5 flex items-center justify-between gap-2 pl-3.5 text-[11.5px] text-[#a0a5b1]">
                      <span className="truncate">{c.secondaryName}</span>
                      {c.stackMembers && c.stackMembers.length > 0 && (
                        <span
                          className="shrink-0 font-mono text-[10px] text-[#7d828e]"
                          title={`Docked stack modules sharing this pass: ${c.stackMembers.join(', ')}`}
                        >
                          +{c.stackMembers.length} stack
                        </span>
                      )}
                    </div>

                    <div className="mt-2 flex items-center justify-between pl-3.5 font-mono text-[11px] tabular-nums">
                      <span className={burn ? 'text-[#72d8c8]' : 'text-[#d2d6df]'}>
                        {formatPc(pc)}
                      </span>
                      <span className="text-[#a0a5b1]">{miss.toFixed(2)} km</span>
                      <span className="text-[#7d828e]">{formatCountdown(c.tcaMs - simTimeMs)}</span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {screeningStats && (
        <div className="flex items-center justify-between gap-2 whitespace-nowrap border-t border-[rgba(238,240,244,0.08)] px-3.5 py-2 font-mono text-[10.5px] text-[#7d828e] tabular-nums">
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
