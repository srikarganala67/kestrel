import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanelLeftOpen, PanelRightOpen, PlayCircle, X } from 'lucide-react';
import type {
  ManeuverCandidate,
  OrbitalObject,
  ReferenceFrame,
  ViewMode,
  WorkspaceTab,
} from './types/orbital';
import {
  buildScenarioCatalog,
  getSnapshotEpochMs,
  loadRealBaseCatalog,
  SCENARIOS,
} from './data/scenarios';
import { screenConjunctionsWithStats } from './engine/conjunction';
import { parseMultiTleText, parseOmmJson } from './engine/tle';
import { runPhysicsValidationSuite } from './engine/validation';
import { CatalogManager } from './components/CatalogManager';
import { ConjunctionInspector } from './components/ConjunctionInspector';
import { ConjunctionQueue } from './components/ConjunctionQueue';
import { GetStartedScreen } from './components/GetStartedScreen';
import { GroundTrack2D } from './components/GroundTrack2D';
import { ManeuverStudio } from './components/ManeuverStudio';
import { OrbitGlobe3D } from './components/OrbitGlobe3D';
import { RobustnessLab } from './components/RobustnessLab';
import { TimelineDock } from './components/TimelineDock';
import { TopTelemetryBar } from './components/TopTelemetryBar';

export function App() {
  const [showIntro, setShowIntro] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [activeScenarioId, setActiveScenarioId] = useState<string>(SCENARIOS[0].id);
  const [customObjects, setCustomObjects] = useState<OrbitalObject[]>([]);
  const [liveBaseOverride, setLiveBaseOverride] = useState<OrbitalObject[] | null>(null);
  const [dataSourceLabel, setDataSourceLabel] = useState<string>('CelesTrak Snapshot');
  const [refreshStatus, setRefreshStatus] = useState<{
    loading: boolean;
    message: string | null;
    ok: boolean | null;
  }>({ loading: false, message: null, ok: null });

  const baseCatalog = useMemo(() => {
    const core = liveBaseOverride ?? loadRealBaseCatalog();
    if (customObjects.length === 0) return core;
    const seen = new Set(core.map((o) => o.id));
    return [...core, ...customObjects.filter((o) => !seen.has(o.id))];
  }, [liveBaseOverride, customObjects]);

  const refEpochMs = useMemo(
    () => (liveBaseOverride && liveBaseOverride.length > 0 ? Date.now() : getSnapshotEpochMs()),
    [liveBaseOverride]
  );

  const activeScenario = useMemo(
    () => SCENARIOS.find((s) => s.id === activeScenarioId) ?? SCENARIOS[0],
    [activeScenarioId]
  );

  const catalog = useMemo(
    () => buildScenarioCatalog(activeScenario.id, baseCatalog, refEpochMs),
    [activeScenario.id, baseCatalog, refEpochMs]
  );

  const { events: conjunctions, stats: screeningStats } = useMemo(
    () =>
      screenConjunctionsWithStats(catalog, {
        scenarioId: activeScenario.id,
        startEpochMs: refEpochMs,
        horizonHours: activeScenario.horizonHours,
        thresholdKm: activeScenario.screenThresholdKm,
        stepSec: activeScenario.mode === 'live' ? 75 : 60,
        maxEvents: 24,
      }),
    [catalog, activeScenario, refEpochMs]
  );

  const validationChecks = useMemo(() => runPhysicsValidationSuite(catalog), [catalog]);

  const [selectedConjunctionId, setSelectedConjunctionId] = useState<string | null>(null);
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [committedManeuvers, setCommittedManeuvers] = useState<Record<string, ManeuverCandidate>>({});

  const selectedConjunction = useMemo(() => {
    if (selectedConjunctionId) {
      const hit = conjunctions.find((c) => c.id === selectedConjunctionId);
      if (hit) return hit;
    }
    return conjunctions[0] ?? null;
  }, [conjunctions, selectedConjunctionId]);

  const activeManeuver = selectedConjunction ? committedManeuvers[selectedConjunction.id] ?? null : null;

  const prefersReduced =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [isPlaying, setIsPlaying] = useState<boolean>(!prefersReduced);
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(60);
  const [simTimeMs, setSimTimeMs] = useState<number>(refEpochMs);
  const simTimeRef = useRef<number>(refEpochMs);

  useEffect(() => {
    simTimeRef.current = refEpochMs;
    setSimTimeMs(refEpochMs);
  }, [activeScenarioId, refEpochMs]);

  useEffect(() => {
    if (!isPlaying) return;
    let raf = 0;
    let lastWall = performance.now();
    let lastUi = lastWall;
    const spanMs = activeScenario.horizonHours * 3_600_000;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(100, now - lastWall);
      lastWall = now;
      let next = simTimeRef.current + dt * speedMultiplier;
      if (next > refEpochMs + spanMs) next = refEpochMs;
      simTimeRef.current = next;
      if (now - lastUi >= 250) {
        lastUi = now;
        setSimTimeMs(next);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, speedMultiplier, refEpochMs, activeScenario.horizonHours]);

  // Display state & collapsible floating sidebars
  const [viewMode, setViewMode] = useState<ViewMode>('3d');
  const [referenceFrame, setReferenceFrame] = useState<ReferenceFrame>('ECI');
  const [showAllOrbits, setShowAllOrbits] = useState<boolean>(false);
  const [showCovariance, setShowCovariance] = useState<boolean>(true);
  const [showClouds, setShowClouds] = useState<boolean>(true);
  const [showGroundStations, setShowGroundStations] = useState<boolean>(true);
  const [leftOpen, setLeftOpen] = useState<boolean>(true);
  const [rightOpen, setRightOpen] = useState<boolean>(true);
  const [mobileDrawer, setMobileDrawer] = useState<'none' | 'queue' | 'details'>('none');
  const [helpOpen, setHelpOpen] = useState<boolean>(false);
  const [focusTrigger, setFocusTrigger] = useState<number>(0);
  const [resetTrigger, setResetTrigger] = useState<number>(0);
  const [followTrigger, setFollowTrigger] = useState<number>(0);
  const [replayingTcaMs, setReplayingTcaMs] = useState<number | null>(null);
  const [showGuide, setShowGuide] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('kestrel_hide_guide') !== '1';
    } catch {
      return true;
    }
  });

  // Fail-safe MotionSites entrance release so hover transforms always remain active
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>('.appear'));
    const listeners: Array<() => void> = [];
    els.forEach((el) => {
      const onEnd = (ev: AnimationEvent) => {
        if (ev.target === el) el.classList.add('is-in');
      };
      el.addEventListener('animationend', onEnd);
      listeners.push(() => el.removeEventListener('animationend', onEnd));
    });
    const t = window.setTimeout(() => {
      els.forEach((el) => el.classList.add('is-in'));
    }, 1200);
    return () => {
      window.clearTimeout(t);
      listeners.forEach((fn) => fn());
    };
  }, []);

  const dismissGuide = useCallback(() => {
    setShowGuide(false);
    try {
      window.localStorage.setItem('kestrel_hide_guide', '1');
    } catch {}
  }, []);

  const handleSeek = useCallback((ms: number) => {
    simTimeRef.current = ms;
    setSimTimeMs(ms);
  }, []);

  const handleJumpToTca = useCallback(
    (tcaMs: number) => {
      const t = Math.max(refEpochMs, tcaMs - 20_000);
      simTimeRef.current = t;
      setSimTimeMs(t);
    },
    [refEpochMs]
  );

  const handleReplayPass = useCallback(
    (tcaMs: number) => {
      setShowIntro(false);
      setActiveTab('overview');
      setViewMode('3d');
      setMobileDrawer('none');
      setReplayingTcaMs(tcaMs);
      const start = Math.max(refEpochMs, tcaMs - 55_000);
      simTimeRef.current = start;
      setSimTimeMs(start);
      setSpeedMultiplier(10);
      setIsPlaying(true);
      setFocusTrigger((n) => n + 1);
    },
    [refEpochMs]
  );

  // Global keyboard shortcuts (ignored while typing inside form controls or on Get Started screen)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showIntro) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'Escape') {
        if (helpOpen) setHelpOpen(false);
        else if (mobileDrawer !== 'none') setMobileDrawer('none');
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        setHelpOpen((v) => !v);
        return;
      }
      if (helpOpen) return;

      const k = e.key.toLowerCase();
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (k === '1') {
        setActiveTab('overview');
      } else if (k === '2') {
        setActiveTab('maneuver');
      } else if (k === '3') {
        setActiveTab('robustness');
      } else if (k === '4') {
        setActiveTab('catalog');
      } else if (k === 'm' && activeTab === 'overview') {
        setViewMode((v) => (v === '3d' ? '2d' : '3d'));
      } else if (k === 'j' && conjunctions.length > 0) {
        const idx = conjunctions.findIndex((c) => c.id === selectedConjunction?.id);
        const next = conjunctions[(idx + 1) % conjunctions.length];
        setSelectedConjunctionId(next.id);
        setSelectedObjectId(next.primaryId);
      } else if (k === 'k' && conjunctions.length > 0) {
        const idx = conjunctions.findIndex((c) => c.id === selectedConjunction?.id);
        const prev = conjunctions[(idx - 1 + conjunctions.length) % conjunctions.length];
        setSelectedConjunctionId(prev.id);
        setSelectedObjectId(prev.primaryId);
      } else if (k === 'f' && activeTab === 'overview' && viewMode === '3d') {
        setFocusTrigger((n) => n + 1);
      } else if (k === 'v' && activeTab === 'overview' && viewMode === '3d') {
        setFollowTrigger((n) => n + 1);
      } else if (k === 'r' && activeTab === 'overview' && viewMode === '3d') {
        setResetTrigger((n) => n + 1);
      } else if (k === 'c' && activeTab === 'overview') {
        const nextOpen = !(leftOpen || rightOpen);
        setLeftOpen(nextOpen);
        setRightOpen(nextOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showIntro, activeTab, viewMode, conjunctions, selectedConjunction, leftOpen, rightOpen, helpOpen, mobileDrawer]);

  const handleSelectConjunction = useCallback(
    (id: string) => {
      setSelectedConjunctionId(id);
      const ev = conjunctions.find((c) => c.id === id);
      if (ev) setSelectedObjectId(ev.primaryId);
    },
    [conjunctions]
  );

  const handleSelectObjectFromViewport = useCallback(
    (id: string) => {
      setSelectedObjectId(id);
      const related = conjunctions.find((c) => c.primaryId === id || c.secondaryId === id);
      if (related) setSelectedConjunctionId(related.id);
    },
    [conjunctions]
  );

  const handleCommitManeuver = useCallback(
    (conjunctionId: string, candidate: ManeuverCandidate | null) => {
      setCommittedManeuvers((prev) => {
        const next = { ...prev };
        if (candidate) next[conjunctionId] = candidate;
        else delete next[conjunctionId];
        return next;
      });
    },
    []
  );

  const handleRefreshLive = useCallback(async () => {
    const apiBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
    setRefreshStatus({
      loading: true,
      message: apiBase
        ? 'Fetching cached CelesTrak feeds via Render backend API…'
        : 'Fetching modern CCSDS OMM / GP JSON feeds from CelesTrak…',
      ok: null,
    });
    try {
      // 1. Prefer Render backend proxy when VITE_API_BASE_URL is configured (CORS-safe + TTL cached)
      if (apiBase) {
        try {
          const resp = await fetch(`${apiBase}/api/snapshot`, { signal: AbortSignal.timeout(12000) });
          if (resp.ok) {
            const payload = (await resp.json()) as {
              groups?: Array<{
                group: string;
                format: 'OMM-JSON' | 'TLE';
                defaultClass: OrbitalObject['objectClass'];
                cached?: boolean;
                records?: unknown[];
                tleText?: string;
              }>;
            };
            const mergedMap = new Map<string, OrbitalObject>();
            for (const g of payload.groups ?? []) {
              const objs =
                g.format === 'OMM-JSON' && Array.isArray(g.records)
                  ? parseOmmJson(JSON.stringify(g.records), g.group, g.defaultClass).objects
                  : typeof g.tleText === 'string'
                    ? parseMultiTleText(g.tleText, g.group, g.defaultClass).objects
                    : [];
              for (const o of objs) {
                if (!mergedMap.has(o.id)) mergedMap.set(o.id, o);
              }
            }
            const mergedApi = Array.from(mergedMap.values());
            if (mergedApi.length >= 10) {
              setLiveBaseOverride(mergedApi);
              setDataSourceLabel('Live CelesTrak (API)');
              setRefreshStatus({
                loading: false,
                ok: true,
                message: `Refreshed ${mergedApi.length} live objects via Render API proxy.`,
              });
              return;
            }
          }
        } catch {
          // Graceful fallback to direct CelesTrak fetch if backend is cold-starting/offline
        }
      }

      // 2. Direct browser fetch fallback (OMM JSON -> TLE)
      const groups = [
        { g: 'stations', lim: 18 },
        { g: 'visual', lim: 30 },
        { g: 'fengyun-1c-debris', lim: 40 },
        { g: 'iridium-33-debris', lim: 25 },
        { g: 'cosmos-2251-debris', lim: 25 },
      ];
      let usedFormat = 'OMM JSON';
      const results = await Promise.all(
        groups.map(async ({ g, lim }) => {
          const jsonUrl = `https://celestrak.org/NORAD/elements/gp.php?GROUP=${g}&FORMAT=json`;
          try {
            const r = await fetch(jsonUrl, { signal: AbortSignal.timeout(9000) });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const txt = await r.text();
            const parsed = parseOmmJson(txt, g, g.includes('debris') ? 'debris' : 'active');
            if (parsed.objects.length > 0) return parsed.objects.slice(0, lim);
            throw new Error('empty OMM response');
          } catch {
            usedFormat = 'TLE fallback';
            const tleUrl = `https://celestrak.org/NORAD/elements/gp.php?GROUP=${g}&FORMAT=tle`;
            const r = await fetch(tleUrl, { signal: AbortSignal.timeout(9000) });
            if (!r.ok) throw new Error(`HTTP ${r.status} from ${g}`);
            return parseMultiTleText(await r.text(), g, g.includes('debris') ? 'debris' : 'active').objects.slice(0, lim);
          }
        })
      );
      const dedup = new Map<string, OrbitalObject>();
      results.flat().forEach((o) => {
        if (!dedup.has(o.id)) dedup.set(o.id, o);
      });
      const merged = Array.from(dedup.values());
      if (merged.length < 10) throw new Error('Insufficient records.');
      setLiveBaseOverride(merged);
      setDataSourceLabel(`Live CelesTrak (${usedFormat})`);
      setRefreshStatus({
        loading: false,
        ok: true,
        message: `Refreshed ${merged.length} live objects from CelesTrak via ${usedFormat}.`,
      });
    } catch (err) {
      setRefreshStatus({
        loading: false,
        ok: false,
        message: `Live refresh unavailable (${(err as Error).message}). Keeping bundled snapshot.`,
      });
    }
  }, []);

  const criticalCount = conjunctions.filter(
    (c) => !committedManeuvers[c.id] && (c.riskTier === 'EMERGENCY' || c.riskTier === 'ACTION')
  ).length;
  const watchCount = conjunctions.filter(
    (c) => !committedManeuvers[c.id] && c.riskTier === 'WATCH'
  ).length;

  const validationPassed = validationChecks.filter((v) => v.passed).length;

  const isOverview = activeTab === 'overview';

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#07080a] text-[#eef0f4]">
      <div className="kestrel-grain" aria-hidden="true" />
      {!showIntro && (
        <TopTelemetryBar
          activeTab={activeTab}
          onTabChange={setActiveTab}
          simTimeMs={simTimeMs}
          criticalCount={criticalCount}
          watchCount={watchCount}
          dataSourceLabel={customObjects.length > 0 ? `${dataSourceLabel} +${customObjects.length}` : dataSourceLabel}
          onOpenHelp={() => setHelpOpen(true)}
          onShowIntro={() => {
            setActiveTab('overview');
            setViewMode('3d');
            setMobileDrawer('none');
            setShowIntro(true);
          }}
          floating={isOverview}
        />
      )}

      <main className="relative min-h-0 flex-1 overflow-hidden">
        {isOverview && (
          <div className="relative h-full w-full">
            {/* Full-bleed photographic 3D Earth / 2D Ground Track */}
            <div className="absolute inset-0">
              {viewMode === '3d' ? (
                <OrbitGlobe3D
                  catalog={catalog}
                  simTimeMs={simTimeMs}
                  simTimeRef={simTimeRef}
                  referenceFrame={referenceFrame}
                  selectedConjunction={selectedConjunction}
                  selectedObjectId={selectedObjectId}
                  stagedManeuver={activeManeuver}
                  showAllOrbits={showAllOrbits}
                  showCovariance={showCovariance}
                  showTerminator={true}
                  showClouds={showClouds}
                  showGroundStations={showGroundStations}
                  focusTrigger={focusTrigger}
                  resetTrigger={resetTrigger}
                  followTrigger={followTrigger}
                  ambientMode={showIntro}
                  leftPanelOpen={leftOpen}
                  rightPanelOpen={rightOpen}
                  onSelectObject={handleSelectObjectFromViewport}
                />
              ) : (
                <GroundTrack2D
                  catalog={catalog}
                  simTimeMs={simTimeMs}
                  selectedConjunction={selectedConjunction}
                  selectedObjectId={selectedObjectId}
                  stagedManeuver={activeManeuver}
                  showTerminator={true}
                  showGroundStations={showGroundStations}
                  leftPanelOpen={leftOpen}
                  rightPanelOpen={rightOpen}
                  onSelectObject={handleSelectObjectFromViewport}
                />
              )}
            </div>

            {/* Floating Left Conjunction Queue */}
            {!showIntro && (leftOpen ? (
              <div className="appear appear--left pointer-events-auto absolute top-[64px] bottom-[76px] left-4 z-20 hidden w-[280px] lg:block" style={{ ['--d' as string]: '60ms' }}>
                <ConjunctionQueue
                  scenarios={SCENARIOS}
                  activeScenarioId={activeScenarioId}
                  onScenarioChange={(id) => {
                    setActiveScenarioId(id);
                    setSelectedConjunctionId(null);
                    setReplayingTcaMs(null);
                  }}
                  conjunctions={conjunctions}
                  selectedConjunctionId={selectedConjunction?.id ?? null}
                  onSelectConjunction={handleSelectConjunction}
                  committedManeuvers={committedManeuvers}
                  simTimeMs={simTimeMs}
                  screeningStats={screeningStats}
                  onCollapse={() => setLeftOpen(false)}
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setLeftOpen(true)}
                className="pointer-events-auto absolute top-[64px] left-4 z-20 hidden h-9 cursor-pointer items-center gap-1.5 rounded-[10px] floating-panel px-3 text-[12px] text-[#eef0f4] lg:inline-flex"
              >
                <PanelLeftOpen className="h-4 w-4 text-[#a0a5b1]" strokeWidth={1.5} aria-hidden="true" />
                Queue
              </button>
            ))}

            {/* Floating Right Event Inspector */}
            {!showIntro && (rightOpen ? (
              <div className="appear appear--right pointer-events-auto absolute top-[64px] bottom-[76px] right-4 z-20 hidden w-[320px] lg:block" style={{ ['--d' as string]: '100ms' }}>
                <ConjunctionInspector
                  conjunction={selectedConjunction}
                  committedManeuver={activeManeuver}
                  onOpenManeuverStudio={() => setActiveTab('maneuver')}
                  onJumpToTca={handleJumpToTca}
                  onReplayPass={handleReplayPass}
                  onCollapse={() => setRightOpen(false)}
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setRightOpen(true)}
                className="pointer-events-auto absolute top-[64px] right-4 z-20 hidden h-9 cursor-pointer items-center gap-1.5 rounded-[10px] floating-panel px-3 text-[12px] text-[#eef0f4] lg:inline-flex"
              >
                Details
                <PanelRightOpen className="h-4 w-4 text-[#a0a5b1]" strokeWidth={1.5} aria-hidden="true" />
              </button>
            ))}

            {/* Mobile / Tablet drawer toggles (<1024px) */}
            {!showIntro && (
            <div className="pointer-events-none fixed inset-x-3 top-[60px] z-20 flex items-center justify-between lg:hidden">
              <button
                type="button"
                onClick={() => setMobileDrawer((d) => (d === 'queue' ? 'none' : 'queue'))}
                className="pointer-events-auto inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[9px] floating-panel px-2.5 text-[12px] text-[#eef0f4]"
              >
                <PanelLeftOpen className="h-3.5 w-3.5 text-[#a0a5b1]" strokeWidth={1.5} aria-hidden="true" />
                Queue
              </button>
              <button
                type="button"
                onClick={() => setMobileDrawer((d) => (d === 'details' ? 'none' : 'details'))}
                className="pointer-events-auto inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[9px] floating-panel px-2.5 text-[12px] text-[#eef0f4]"
              >
                Details
                <PanelRightOpen className="h-3.5 w-3.5 text-[#a0a5b1]" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
            )}

            {!showIntro && mobileDrawer !== 'none' && (
              <div
                className="fixed inset-0 z-40 flex bg-black/50 backdrop-blur-[2px] lg:hidden"
                onClick={() => setMobileDrawer('none')}
              >
                <div
                  className={`animate-enter h-full w-[min(320px,88vw)] p-3 pt-[60px] pb-[76px] ${
                    mobileDrawer === 'details' ? 'ml-auto' : ''
                  }`}
                  onClick={(e) => e.stopPropagation()}
                >
                  {mobileDrawer === 'queue' ? (
                    <ConjunctionQueue
                      scenarios={SCENARIOS}
                      activeScenarioId={activeScenarioId}
                      onScenarioChange={(id) => {
                        setActiveScenarioId(id);
                        setSelectedConjunctionId(null);
                        setReplayingTcaMs(null);
                      }}
                      conjunctions={conjunctions}
                      selectedConjunctionId={selectedConjunction?.id ?? null}
                      onSelectConjunction={(id) => {
                        handleSelectConjunction(id);
                        setMobileDrawer('none');
                      }}
                      committedManeuvers={committedManeuvers}
                      simTimeMs={simTimeMs}
                      screeningStats={screeningStats}
                      onCollapse={() => setMobileDrawer('none')}
                    />
                  ) : (
                    <ConjunctionInspector
                      conjunction={selectedConjunction}
                      committedManeuver={activeManeuver}
                      onOpenManeuverStudio={() => {
                        setMobileDrawer('none');
                        setActiveTab('maneuver');
                      }}
                      onJumpToTca={(ms) => {
                        handleJumpToTca(ms);
                        setMobileDrawer('none');
                      }}
                      onReplayPass={handleReplayPass}
                      onCollapse={() => setMobileDrawer('none')}
                    />
                  )}
                </div>
              </div>
            )}

            {/* Replay pass countdown pill */}
            {!showIntro && replayingTcaMs !== null && viewMode === '3d' && (
              <div className="pointer-events-auto fixed top-[148px] left-1/2 z-30 flex -translate-x-1/2 items-center gap-2.5 rounded-full liquid-pill px-3.5 py-1.5 text-[12px] text-[#eef0f4] lg:top-[108px]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#e55358]" aria-hidden="true" />
                <span className="font-medium">Replay pass</span>
                <span className="font-mono text-[11.5px] text-[#d2d6df] tabular-nums">
                  {simTimeMs < replayingTcaMs
                    ? `T−${Math.ceil((replayingTcaMs - simTimeMs) / 1000)}s`
                    : `T+${Math.floor((simTimeMs - replayingTcaMs) / 1000)}s`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setReplayingTcaMs(null);
                    setSpeedMultiplier(60);
                    setResetTrigger((n) => n + 1);
                  }}
                  className="ml-0.5 inline-flex cursor-pointer items-center gap-1 rounded-full bg-[rgba(238,240,244,0.1)] px-2 py-0.5 text-[11px] text-[#d2d6df] transition-colors hover:bg-[rgba(238,240,244,0.18)] hover:text-white"
                >
                  Exit
                </button>
              </div>
            )}

            {/* Non-blocking skippable quick-start bar (user freedom — persists dismissal) */}
            {!showIntro && showGuide && replayingTcaMs === null && selectedConjunction && !helpOpen && mobileDrawer === 'none' && (
              <div className="appear appear--soft pointer-events-auto fixed bottom-[76px] left-1/2 z-20 hidden -translate-x-1/2 items-center gap-2 rounded-full liquid-pill px-3 py-1.5 text-[12px] sm:flex" style={{ ['--d' as string]: '220ms' }}>
                <span className="pl-1 text-[#a0a5b1]">Quick tour</span>
                <button
                  type="button"
                  onClick={() => {
                    handleReplayPass(selectedConjunction.tcaMs);
                    dismissGuide();
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[rgba(238,240,244,0.09)] px-2.5 py-1 text-[11.5px] font-medium text-[#eef0f4] transition-colors hover:bg-[rgba(238,240,244,0.16)] whitespace-nowrap"
                >
                  <PlayCircle className="h-3 w-3 text-[#78bce6]" strokeWidth={1.8} aria-hidden="true" />
                  1. Watch pass
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('maneuver');
                    dismissGuide();
                  }}
                  className="cursor-pointer rounded-full bg-[rgba(238,240,244,0.09)] px-2.5 py-1 text-[11.5px] font-medium text-[#eef0f4] transition-colors hover:bg-[rgba(238,240,244,0.16)] whitespace-nowrap"
                >
                  2. Plan burn
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('robustness');
                    dismissGuide();
                  }}
                  className="cursor-pointer rounded-full bg-[rgba(238,240,244,0.09)] px-2.5 py-1 text-[11.5px] font-medium text-[#eef0f4] transition-colors hover:bg-[rgba(238,240,244,0.16)] whitespace-nowrap"
                >
                  3. Stress-test
                </button>
                <button
                  type="button"
                  onClick={dismissGuide}
                  aria-label="Dismiss quick tour"
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[#7d828e] transition-colors hover:bg-[rgba(238,240,244,0.1)] hover:text-[#eef0f4]"
                >
                  <X className="h-3 w-3" strokeWidth={1.8} />
                </button>
              </div>
            )}

            {/* Centered Floating Bottom Timeline Dock */}
            {!showIntro && (
            <div className="appear appear--soft pointer-events-none absolute inset-x-4 bottom-4 z-20 flex justify-center" style={{ ['--d' as string]: '140ms' }}>
              <TimelineDock
                epochStartMs={refEpochMs}
                horizonHours={activeScenario.horizonHours}
                simTimeMs={simTimeMs}
                isPlaying={isPlaying}
                speedMultiplier={speedMultiplier}
                onTogglePlay={() => setIsPlaying((p) => !p)}
                onSpeedChange={setSpeedMultiplier}
                onSeek={handleSeek}
                onReset={() => {
                  setReplayingTcaMs(null);
                  handleSeek(refEpochMs);
                }}
                conjunctions={conjunctions}
                selectedConjunctionId={selectedConjunction?.id ?? null}
                onJumpToConjunction={(id) => {
                  const ev = conjunctions.find((c) => c.id === id);
                  if (ev) {
                    setSelectedConjunctionId(id);
                    handleJumpToTca(ev.tcaMs);
                  }
                }}
                viewMode={viewMode}
                onViewModeChange={setViewMode}
                referenceFrame={referenceFrame}
                onFrameChange={setReferenceFrame}
                showAllOrbits={showAllOrbits}
                onToggleOrbits={() => setShowAllOrbits((v) => !v)}
                showCovariance={showCovariance}
                onToggleCovariance={() => setShowCovariance((v) => !v)}
                showClouds={showClouds}
                onToggleClouds={() => setShowClouds((v) => !v)}
                showGroundStations={showGroundStations}
                onToggleGroundStations={() => setShowGroundStations((v) => !v)}
              />
            </div>
            )}

            {/* Cinematic MotionSites Get Started screen floating over the living 3D Earth */}
            {showIntro && (
              <GetStartedScreen
                catalogCount={catalog.length}
                criticalCount={criticalCount}
                validationPassed={validationPassed}
                validationTotal={validationChecks.length}
                screeningStats={screeningStats}
                dataSourceLabel={dataSourceLabel}
                onLaunch={() => {
                  setShowIntro(false);
                  setActiveTab('overview');
                  setViewMode('3d');
                }}
                onReplayDemo={() => {
                  if (selectedConjunction) handleReplayPass(selectedConjunction.tcaMs);
                  else setShowIntro(false);
                }}
              />
            )}
          </div>
        )}

        {activeTab === 'maneuver' && (
          <ManeuverStudio
            conjunctions={conjunctions}
            selectedConjunction={selectedConjunction}
            onSelectConjunction={handleSelectConjunction}
            catalog={catalog}
            committedManeuver={activeManeuver}
            onCommitManeuver={handleCommitManeuver}
            onViewOnGlobe={() => setActiveTab('overview')}
          />
        )}

        {activeTab === 'robustness' && (
          <RobustnessLab
            conjunctions={conjunctions}
            selectedConjunction={selectedConjunction}
            onSelectConjunction={handleSelectConjunction}
            catalog={catalog}
          />
        )}

        {activeTab === 'catalog' && (
          <CatalogManager
            catalog={catalog}
            selectedObjectId={selectedObjectId}
            onSelectObject={setSelectedObjectId}
            onTrackOnGlobe={(id) => {
              setSelectedObjectId(id);
              setActiveTab('overview');
            }}
            onAddObjects={(objs) => {
              setCustomObjects((prev) => [...prev, ...objs]);
              setSelectedObjectId(objs[0]?.id ?? null);
            }}
            onRefreshLive={handleRefreshLive}
            refreshStatus={refreshStatus}
            validationChecks={validationChecks}
            refEpochMs={refEpochMs}
          />
        )}
      </main>

      {/* Keyboard shortcuts & aerospace glossary modal */}
      {helpOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="kestrel-help-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={() => setHelpOpen(false)}
        >
          <div
            className="animate-enter max-h-[85vh] w-full max-w-[660px] overflow-y-auto rounded-[14px] floating-panel p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[rgba(238,240,244,0.08)] pb-4">
              <div>
                <h2 id="kestrel-help-title" className="text-[18px] font-medium tracking-[-0.01em] text-[#eef0f4]">
                  Shortcuts &amp; glossary
                </h2>
                <p className="mt-1 text-[12.5px] text-[#a0a5b1]">
                  Keyboard navigation and plain-English reference for orbital conjunction metrics.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                aria-label="Close help modal"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] text-[#a0a5b1] transition-colors hover:bg-[#23262e] hover:text-[#eef0f4]"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-2">
              <div>
                <h3 className="mb-2.5 text-[12.5px] font-medium text-[#eef0f4]">Keyboard shortcuts</h3>
                <dl className="space-y-1.5 text-[12px]">
                  {[
                    ['Space', 'Play / pause simulation'],
                    ['J / K', 'Next / previous conjunction'],
                    ['F', 'Focus camera on TCA pair'],
                    ['V', 'Toggle orbital chase camera'],
                    ['R', 'Reset hero globe camera'],
                    ['M', 'Toggle 3D globe / 2D map (Orbit)'],
                    ['C', 'Toggle floating panels'],
                    ['1–4', 'Switch workspace tabs'],
                    ['?', 'Open or close this guide'],
                  ].map(([key, desc]) => (
                    <div key={key} className="flex items-center justify-between gap-3">
                      <dt className="text-[#a0a5b1]">{desc}</dt>
                      <dd className="shrink-0 rounded-[5px] border border-[rgba(238,240,244,0.12)] bg-[#1a1c22] px-1.5 py-0.5 font-mono text-[10.5px] text-[#eef0f4]">
                        {key}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>

              <div>
                <h3 className="mb-2.5 text-[12.5px] font-medium text-[#eef0f4]">Aerospace terms</h3>
                <dl className="space-y-2.5 text-[12px] leading-snug">
                  <div>
                    <dt className="font-medium text-[#d2d6df]">TLE &amp; SGP4</dt>
                    <dd className="text-[#a0a5b1]">Standard NORAD two-line mean orbital elements propagated with SGP4/SDP4 perturbations.</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-[#d2d6df]">TCA &amp; B-plane (ξ, ζ)</dt>
                    <dd className="text-[#a0a5b1]">Time of Closest Approach projected onto the 2D encounter plane perpendicular to relative velocity.</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-[#d2d6df]">Foster Pc &amp; Alfano Pc_max</dt>
                    <dd className="text-[#a0a5b1]">2D numerical collision probability and worst-case upper bound under scaled uncertainty.</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-[#d2d6df]">Probability dilution</dt>
                    <dd className="text-[#a0a5b1]">Stale TLEs inflate error ellipses, lowering nominal Pc while real risk stays elevated.</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-[#d2d6df]">CW + RK4/J2</dt>
                    <dd className="text-[#a0a5b1]">Clohessy-Wiltshire seeding refined with numerical J2 Cowell integration and catalog secondary screening.</dd>
                  </div>
                </dl>
              </div>
            </div>

            <div className="mt-6 border-t border-[rgba(238,240,244,0.08)] pt-3.5 text-[11.5px] text-[#7d828e]">
              Orbital catalog: CelesTrak public GP/TLE snapshot (offline bundle). Textures: NASA Blue Marble (MIT) &amp; Solar System Scope Black Marble / MODIS clouds (CC BY 4.0).
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
