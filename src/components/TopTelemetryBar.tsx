import {
  Database,
  Globe,
  Pulse,
  Question,
  SlidersHorizontal,
} from '@phosphor-icons/react';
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

const TABS: { id: WorkspaceTab; label: string; Icon: typeof Globe }[] = [
  { id: 'overview', label: 'Orbit', Icon: Globe },
  { id: 'maneuver', label: 'Maneuvers', Icon: SlidersHorizontal },
  { id: 'robustness', label: 'Robustness', Icon: Pulse },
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
          : 'border-b border-white/10 bg-[#181818]'
      }`}
    >
      {/* Left: Brand mark + wordmark (click to return to welcome showcase) */}
      <button
        type="button"
        onClick={onShowIntro}
        title="Back to welcome screen"
        className={`pointer-events-auto flex cursor-pointer items-center gap-2 whitespace-nowrap transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:opacity-80 ${
          floating ? 'rounded-xl floating-panel px-3 py-1.5' : ''
        }`}
      >
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="4" stroke="#f5f5f5" strokeWidth="1.6" />
          <ellipse
            cx="12"
            cy="12"
            rx="10"
            ry="4"
            transform="rotate(-28 12 12)"
            stroke="#b5b5b5"
            strokeWidth="1.4"
          />
          <circle cx="19.1" cy="8.2" r="1.75" fill="#e55358" />
        </svg>
        <span className="title-4 tracking-tight text-[#f5f5f5] whitespace-nowrap">
          Kestrel
        </span>
      </button>

      {/* Center: Compact floating pill workspace tabs */}
      <nav
        aria-label="Workspace views"
        className={`pointer-events-auto flex items-center gap-1 rounded-xl p-1 ${
          floating
            ? 'floating-panel'
            : 'border border-white/10 bg-[#1f1f1f]'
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
              className={`inline-flex h-8 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg px-3 button-xsm transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] ${
                active
                  ? 'nav-tab-active'
                  : 'text-[#a3a3a3] hover:text-[#f5f5f5]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" weight="regular" aria-hidden="true" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right: Quiet live UTC clock, alert status & shortcuts help */}
      <div className="pointer-events-auto flex items-center gap-2">
        <div
          className={`hidden items-center gap-3 md:flex ${
            floating ? 'rounded-xl floating-panel px-3 py-1.5' : ''
          }`}
        >
          <span className="inline-flex items-center gap-2 caption-4 text-[#b5b5b5] tabular-nums whitespace-nowrap">
            <span
              className={`h-1.5 w-1.5 rounded-full ${criticalCount > 0 ? 'shadow-tint-crit' : 'shadow-tint-safe'}`}
              style={{ backgroundColor: criticalCount > 0 ? '#e55358' : '#4cc38a' }}
              aria-hidden="true"
            />
            {criticalCount} critical · {watchCount} watch
          </span>
          <span className="h-3.5 w-px bg-white/12" aria-hidden="true" />
          <span
            className="font-mono caption-4 text-[#e0e0e0] tabular-nums whitespace-nowrap"
            title={`Source: ${dataSourceLabel}`}
          >
            {formatUtcShort(simTimeMs)}
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenHelp}
          className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-[#b5b5b5] transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:text-[#f5f5f5] active:scale-[0.98] ${
            floating ? 'floating-panel' : 'border border-white/10 bg-[#1f1f1f] hover:bg-[#272727]'
          }`}
          aria-label="Keyboard shortcuts and glossary"
          title="Shortcuts and glossary (?)"
        >
          <Question className="h-4 w-4" weight="regular" />
        </button>
      </div>
    </header>
  );
}
