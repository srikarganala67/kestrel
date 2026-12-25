import { Activity, Database, Globe2, HelpCircle, SlidersHorizontal } from 'lucide-react';
import type { WorkspaceTab } from '../types/orbital';
import { formatUtcShort } from './ui/format';

interface TopTelemetryBarProps {
  activeTab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;
  simTimeMs: number;
  criticalCount: number;
  watchCount: number;
  dataSourceLabel: string;
  onOpenHelp: () => void;
  onShowIntro?: () => void;
  floating?: boolean;
}

const TABS: { id: WorkspaceTab; label: string; Icon: typeof Globe2 }[] = [
  { id: 'overview', label: 'Orbit', Icon: Globe2 },
  { id: 'maneuver', label: 'Maneuvers', Icon: SlidersHorizontal },
  { id: 'robustness', label: 'Robustness', Icon: Activity },
  { id: 'catalog', label: 'Catalog', Icon: Database },
];

export function TopTelemetryBar({
  activeTab,
  onTabChange,
  simTimeMs,
  criticalCount,
  watchCount,
  dataSourceLabel,
  onOpenHelp,
  onShowIntro,
  floating = false,
}: TopTelemetryBarProps) {
  return (
    <header
      className={`appear appear--down z-30 flex h-[52px] shrink-0 items-center justify-between gap-3 px-4 ${
        floating
          ? 'pointer-events-none fixed inset-x-0 top-0'
          : 'border-b border-[rgba(238,240,244,0.08)] bg-[#0d0e11]'
      }`}
    >
      {/* Left: Brand mark + wordmark (click to return to Get Started screen) */}
      <button
        type="button"
        onClick={onShowIntro}
        title="Back to welcome screen"
        className={`pointer-events-auto flex cursor-pointer items-center gap-2.5 transition-opacity hover:opacity-85 ${
          floating ? 'rounded-[10px] floating-panel px-3 py-1.5' : ''
        }`}
      >
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="4" stroke="#eef0f4" strokeWidth="1.5" />
          <ellipse
            cx="12"
            cy="12"
            rx="10"
            ry="4"
            transform="rotate(-28 12 12)"
            stroke="#a0a5b1"
            strokeWidth="1.35"
          />
          <circle cx="19.1" cy="8.2" r="1.75" fill="#e55358" />
        </svg>
        <span className="text-[15px] font-medium tracking-[-0.01em] text-[#eef0f4] whitespace-nowrap">
          Kestrel
        </span>
      </button>

      {/* Center: Quiet workspace tabs */}
      <nav
        aria-label="Workspace views"
        className={`pointer-events-auto flex items-center gap-0.5 rounded-[10px] p-1 ${
          floating
            ? 'floating-panel'
            : 'border border-[rgba(238,240,244,0.08)] bg-[#131418]'
        }`}
      >
        {TABS.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange(id)}
              aria-current={active ? 'page' : undefined}
              className={`inline-flex h-8 cursor-pointer items-center gap-2 rounded-[7px] px-3 text-[13px] font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'nav-tab-active'
                  : 'text-[#9a9fac] hover:text-[#eef0f4]'
              }`}
            >
              <Icon className="h-[15px] w-[15px] shrink-0" strokeWidth={1.5} aria-hidden="true" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right: Quiet live UTC clock, alert status & shortcuts help */}
      <div className="pointer-events-auto flex items-center gap-2">
        <div
          className={`hidden items-center gap-3 md:flex ${
            floating ? 'rounded-[10px] floating-panel px-3 py-1.5' : ''
          }`}
        >
          <span className="inline-flex items-center gap-1.5 text-[12px] text-[#a0a5b1] tabular-nums whitespace-nowrap">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: criticalCount > 0 ? '#e55358' : '#4cc38a' }}
              aria-hidden="true"
            />
            {criticalCount} critical · {watchCount} watch
          </span>
          <span className="h-3.5 w-px bg-[rgba(238,240,244,0.12)]" aria-hidden="true" />
          <span
            className="font-mono text-[12px] text-[#d2d6df] tabular-nums whitespace-nowrap"
            title={`Source: ${dataSourceLabel}`}
          >
            {formatUtcShort(simTimeMs)}
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenHelp}
          className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[10px] text-[#a0a5b1] transition-colors hover:text-[#eef0f4] ${
            floating ? 'floating-panel' : 'border border-[rgba(238,240,244,0.08)] bg-[#131418] hover:bg-[#1e212a]'
          }`}
          aria-label="Keyboard shortcuts and glossary"
          title="Shortcuts & glossary (?)"
        >
          <HelpCircle className="h-4 w-4" strokeWidth={1.5} />
        </button>
      </div>
    </header>
  );
}
